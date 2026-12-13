package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.controller.LoyaltyController;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.LoyaltyRedeemRequest;
import com.example.shop.dto.LoyaltyRedeemResponse;
import com.example.shop.dto.SeckillItemResponse;
import com.example.shop.dto.SeckillPurchaseRequest;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.LoyaltyAccount;
import com.example.shop.entity.LoyaltyLedger;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.Product;
import com.example.shop.entity.SeckillCampaign;
import com.example.shop.entity.SeckillClaim;
import com.example.shop.entity.SeckillItem;
import com.example.shop.entity.SecurityAuditLog;
import com.example.shop.entity.UserCoupon;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.LoyaltyAccountRepository;
import com.example.shop.repository.LoyaltyLedgerRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SeckillCampaignRepository;
import com.example.shop.repository.SeckillClaimRepository;
import com.example.shop.repository.SeckillItemRepository;
import com.example.shop.repository.SecurityAuditLogMapper;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserDetailsImpl;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.InputStream;
import java.io.StringWriter;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round8CommerceCoreHardeningTest {

    // --- #328.1: Payment pre-expiry tri-state sync, provider coverage, poll budget & order expiry guard ---

    @Test
    void paymentPreExpirySyncDefersOnTransientProviderErrorAndSupportsMpAndGenericApi() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel genericApi = new PaymentChannelConfig.Channel();
        genericApi.setCode("WALLET_API");
        genericApi.setProvider("GENERIC_API");
        genericApi.setStatusUrl("https://pay.example.com/status/{orderNo}");
        genericApi.setEnabled(true);
        PaymentChannelConfig.Channel stripe = new PaymentChannelConfig.Channel();
        stripe.setCode("STRIPE");
        stripe.setProvider("STRIPE");
        stripe.setEnabled(true);
        PaymentChannelConfig.Channel mp = new PaymentChannelConfig.Channel();
        mp.setCode("MERCADO_PAGO");
        mp.setProvider("GENERIC_REDIRECT");
        mp.setEnabled(true);
        channelConfig.setChannels(List.of(stripe, mp, genericApi));

        PaymentService paymentService = spy(new PaymentService());
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(paymentService, "orderService", mock(OrderModule.class));

        // Mercado Pago without providerReference still qualifies via orderNo
        Payment mpRedirect = new Payment();
        mpRedirect.setId(801L);
        mpRedirect.setOrderId(901L);
        mpRedirect.setOrderNo("SO-R8-901");
        mpRedirect.setChannel("MERCADO_PAGO");
        mpRedirect.setStatus("PENDING");
        mpRedirect.setProviderReference(null);
        mpRedirect.setExpiresAt(LocalDateTime.now().minusMinutes(5));
        assertTrue(paymentService.shouldPreExpirySyncProvider(mpRedirect));

        // GENERIC_API with statusUrl qualifies even without providerReference
        Payment genericPayment = new Payment();
        genericPayment.setId(802L);
        genericPayment.setOrderId(902L);
        genericPayment.setOrderNo("SO-R8-902");
        genericPayment.setChannel("WALLET_API");
        genericPayment.setStatus("PENDING");
        genericPayment.setExpiresAt(LocalDateTime.now().minusMinutes(5));
        assertTrue(paymentService.shouldPreExpirySyncProvider(genericPayment));

        // Transient provider outage -> PROVIDER_ERROR -> expiry deferred (no markExpired!)
        doThrow(new IllegalStateException("Provider 503 timeout"))
                .when(paymentService).reconcilePendingPaymentBeforeExpiry(mpRedirect);
        assertEquals(PaymentService.PreExpirySyncOutcome.PROVIDER_ERROR,
                paymentService.evaluatePreExpirySyncOutcome(mpRedirect));

        // Confirmed unpaid -> CONFIRMED_UNPAID -> expires payment
        doReturn(null).when(paymentService).reconcilePendingPaymentBeforeExpiry(genericPayment);
        assertEquals(PaymentService.PreExpirySyncOutcome.CONFIRMED_UNPAID,
                paymentService.evaluatePreExpirySyncOutcome(genericPayment));

        when(paymentRepository.findExpiredPending(null, 500)).thenReturn(List.of(mpRedirect, genericPayment));
        when(paymentRepository.findById(802L)).thenReturn(genericPayment);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(902L)).thenReturn(List.of(new Payment()));
        when(paymentRepository.countActivePendingByOrderId(902L)).thenReturn(1L);
        when(paymentRepository.markExpired(802L)).thenReturn(1);

        paymentService.expirePendingPayments();

        verify(paymentRepository, never()).markExpired(801L);
        verify(paymentRepository).markExpired(802L);
    }

    @Test
    void paymentPreExpiryPollBudgetStaysInsideLeaseAndDefersWhenExhausted() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentService paymentService = spy(new PaymentService());
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);

        long budgetFor60s = paymentService.paymentPreExpirySyncBudgetMs(60_000L);
        assertTrue(budgetFor60s > 0 && budgetFor60s < 60_000L);

        Payment stripePending = new Payment();
        stripePending.setId(810L);
        stripePending.setOrderId(910L);
        stripePending.setOrderNo("SO-R8-910");
        stripePending.setChannel("STRIPE");
        stripePending.setStatus("PENDING");
        stripePending.setProviderReference("cs_live_910");
        stripePending.setExpiresAt(LocalDateTime.now().minusMinutes(5));

        when(paymentRepository.findExpiredPending(null, 500)).thenReturn(List.of(stripePending));
        doReturn(true).when(paymentService).isPreExpiryPollBudgetExhausted(anyLong());

        paymentService.expirePendingPayments();

        verify(paymentService, never()).reconcilePendingPaymentBeforeExpiry(any());
        verify(paymentRepository, never()).markExpired(810L);
    }

    @Test
    void orderExpirySkipsOrderWithUnreconciledSyncCapablePendingPayment() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel genericApi = new PaymentChannelConfig.Channel();
        genericApi.setCode("WALLET_API");
        genericApi.setProvider("GENERIC_API");
        genericApi.setStatusUrl("https://pay.example.com/status/{orderNo}");
        channelConfig.setChannels(List.of(genericApi));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(orderService, "paymentChannelConfig", channelConfig);

        Order order = new Order();
        order.setId(920L);
        order.setOrderNo("SO-R8-920");
        order.setStatus("PENDING_PAYMENT");
        order.setCreatedAt(LocalDateTime.now().minusMinutes(45));

        Payment expiredStripe = new Payment();
        expiredStripe.setId(820L);
        expiredStripe.setOrderId(920L);
        expiredStripe.setOrderNo("SO-R8-920");
        expiredStripe.setChannel("STRIPE");
        expiredStripe.setStatus("PENDING");
        expiredStripe.setProviderReference("cs_live_920");
        expiredStripe.setExpiresAt(LocalDateTime.now().minusMinutes(10));

        when(orderRepository.findByIdForUpdate(920L)).thenReturn(order);
        when(runtimeConfig.getLong("order.unpaid-timeout-minutes", 30)).thenReturn(30L);
        when(paymentRepository.countActivePendingByOrderId(920L)).thenReturn(0L);
        when(paymentRepository.findPendingByOrderId(920L)).thenReturn(expiredStripe);

        assertEquals(OrderService.ExpiredOrderCancellationStatus.SKIPPED,
                orderService.cancelSingleExpiredOrder(920L));
        verify(orderRepository, never()).updateStatusIfCurrent(eq(920L), anyString(), eq("CANCELLED"));

        // Same for GENERIC_API with statusUrl
        Payment expiredGeneric = new Payment();
        expiredGeneric.setId(821L);
        expiredGeneric.setOrderId(920L);
        expiredGeneric.setChannel("WALLET_API");
        expiredGeneric.setStatus("PENDING");
        expiredGeneric.setExpiresAt(LocalDateTime.now().minusMinutes(10));
        when(paymentRepository.findPendingByOrderId(920L)).thenReturn(expiredGeneric);

        assertEquals(OrderService.ExpiredOrderCancellationStatus.SKIPPED,
                orderService.cancelSingleExpiredOrder(920L));
        verify(orderRepository, never()).updateStatusIfCurrent(eq(920L), anyString(), eq("CANCELLED"));
    }

    // --- #328.2: Partial item return (RETURNED) subsequent refunds & external webhooks ---

    @Test
    void partialReturnedOrderAllowsSubsequentAdminRefundAndExternalWebhookFinalization() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);
        LoyaltyService loyaltyService = mock(LoyaltyService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "loyaltyService", loyaltyService);

        Order partiallyReturned = new Order();
        partiallyReturned.setId(930L);
        partiallyReturned.setOrderNo("SO-R8-930");
        partiallyReturned.setUserId(15L);
        partiallyReturned.setStatus("RETURNED");
        partiallyReturned.setTotalAmount(new BigDecimal("200.00"));
        partiallyReturned.setRefundedAmount(new BigDecimal("50.00"));
        partiallyReturned.setUserCouponId(77L);

        Payment refundedPayment = new Payment();
        refundedPayment.setId(830L);
        refundedPayment.setOrderId(930L);
        refundedPayment.setStatus("REFUNDED");
        refundedPayment.setRefundedAmount(new BigDecimal("200.00"));

        when(orderRepository.findByIdForUpdate(930L)).thenReturn(partiallyReturned);
        when(paymentRepository.findLatestRefundedByOrderId(930L)).thenReturn(null);
        when(orderRepository.markReturnRefundingIfCurrent(930L, "RETURNED", "RETURN_REFUNDING")).thenReturn(1);
        when(refundService.refundPaidPayment(partiallyReturned, "Remaining balance", null, new BigDecimal("150.00")))
                .thenReturn(refundedPayment);
        when(orderRepository.markRefunded(930L, "RETURN_REFUNDING", "Remaining balance")).thenReturn(1);
        when(orderItemRepository.findByOrderId(930L)).thenReturn(List.of());

        Payment result = orderService.refundOrder(930L, "Remaining balance", false, null, new BigDecimal("150.00"));
        assertEquals("REFUNDED", result.getStatus());
        verify(orderRepository).markReturnRefundingIfCurrent(930L, "RETURNED", "RETURN_REFUNDING");
        verify(orderRepository).markRefunded(930L, "RETURN_REFUNDING", "Remaining balance");
        verify(couponService).releaseUsedCoupon(77L, 930L);
        verify(loyaltyService).clawbackPointsForRefundOrReturn(
                argThat(o -> o != null && Long.valueOf(930L).equals(o.getId())), isNull(), anyString());

        // External provider webhook completing remaining balance on RETURNED order
        Order extReturned = new Order();
        extReturned.setId(931L);
        extReturned.setOrderNo("SO-R8-931");
        extReturned.setUserId(15L);
        extReturned.setStatus("RETURNED");
        extReturned.setTotalAmount(new BigDecimal("200.00"));
        extReturned.setRefundedAmount(new BigDecimal("50.00"));
        extReturned.setUserCouponId(88L);

        when(orderRepository.findByIdForUpdate(931L)).thenReturn(extReturned);
        when(orderRepository.markRefunded(eq(931L), eq("RETURNED"), anyString())).thenReturn(1);

        assertTrue(orderService.finalizeExternalProviderRefund(
                931L, new BigDecimal("200.00"), "re_ext_931", "Stripe webhook"));
        assertEquals("REFUNDED", extReturned.getStatus());
        assertEquals(new BigDecimal("200.00"), extReturned.getRefundedAmount());
        verify(orderRepository).markRefunded(eq(931L), eq("RETURNED"), anyString());
        verify(couponService).releaseUsedCoupon(88L, 931L);
        verify(loyaltyService).clawbackPointsForRefundOrReturn(
                argThat(o -> o != null && Long.valueOf(931L).equals(o.getId())), isNull(), eq("ext-re_ext_931"));
    }

    @Test
    void variantBundleLedgerBalancesPhysicalUnitsAcrossReservationAndRestock() {
        ProductRepository products = mock(ProductRepository.class);
        InventoryStockLedgerService ledger = mock(InventoryStockLedgerService.class);
        StockAlertService alerts = mock(StockAlertService.class);
        OrderService orders = new OrderService();
        ReflectionTestUtils.setField(orders, "productRepository", products);
        ReflectionTestUtils.setField(orders, "productVariantService", new ProductVariantService());
        ReflectionTestUtils.setField(orders, "inventoryStockLedgerService", ledger);
        ReflectionTestUtils.setField(orders, "stockAlertService", alerts);
        Product product = new Product();
        product.setId(602L);
        product.setStock(null);
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.stockUnits", "3"));
        product.setVariantsList(List.of(
                Map.of("options", Map.of("Size", "M"), "stock", 7),
                Map.of("options", Map.of("Size", "L"), "stock", 2)));
        when(products.findByIdForUpdate(602L)).thenReturn(product);
        String specs = "{\"Size\":\"M\",\"_purchaseMode\":\"bundle\"}";
        ReflectionTestUtils.invokeMethod(orders, "reserveProductStock", product, specs, 2);
        assertEquals(3, ProductVariantService.resolveTotalSellableStock(product));
        verify(ledger).recordMovement(eq(602L), eq("ORDER_RESERVE"), eq(-6), eq(9), eq(3),
                eq("ORDER"), isNull(), eq("CHECKOUT"), anyString());

        OrderItem item = new OrderItem();
        item.setOrderId(7777L);
        item.setProductId(602L);
        item.setQuantity(2);
        item.setSelectedSpecs(specs);
        ReflectionTestUtils.invokeMethod(orders, "restoreStock", List.of(item));
        assertEquals(9, ProductVariantService.resolveTotalSellableStock(product));
        verify(ledger).recordMovement(eq(602L), eq("ORDER_RESTOCK"), eq(6), eq(3), eq(9),
                eq("ORDER"), eq("7777"), eq("SYSTEM"), anyString());
        verify(alerts, never()).notifyRestockedProducts(any());
    }

    // --- #328.4 / #329.3 / #330.3: Buffered ORDER_RESERVE with orderId, findStockById + stockAlertService, SECKILL ledger & inline variants ---

    @Test
    void checkoutRecordsOrderReserveWithOrderIdAndRestockUsesFindStockByIdAndNotifiesAlerts() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        CartItemMapper cartItemMapper = mock(CartItemMapper.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        ProductVariantService variantService = mock(ProductVariantService.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        InventoryStockLedgerService ledgerService = mock(InventoryStockLedgerService.class);
        StockAlertService stockAlertService = mock(StockAlertService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "cartItemMapper", cartItemMapper);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "productVariantService", variantService);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(orderService, "inventoryStockLedgerService", ledgerService);
        ReflectionTestUtils.setField(orderService, "stockAlertService", stockAlertService);

        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getBigDecimal(anyString(), any())).thenAnswer(inv -> inv.getArgument(1));

        Product scalarProduct = new Product();
        scalarProduct.setId(601L);
        scalarProduct.setName("Cat Food");
        scalarProduct.setStatus("ACTIVE");
        scalarProduct.setStock(5);
        scalarProduct.setPrice(new BigDecimal("100.00"));

        Product variantOnlyProduct = new Product();
        variantOnlyProduct.setId(602L);
        variantOnlyProduct.setName("Collar");
        variantOnlyProduct.setStatus("ACTIVE");
        variantOnlyProduct.setStock(null);
        variantOnlyProduct.setVariantsList(List.of(Map.of("options", Map.of("Size", "M"), "stock", 4)));
        variantOnlyProduct.setPrice(new BigDecimal("80.00"));

        CartItem item1 = new CartItem();
        item1.setId(1L);
        item1.setUserId(10L);
        item1.setProductId(601L);
        item1.setQuantity(2);

        CartItem item2 = new CartItem();
        item2.setId(2L);
        item2.setUserId(10L);
        item2.setProductId(602L);
        item2.setQuantity(1);
        item2.setSelectedSpecs("{\"Size\":\"M\"}");

        when(cartItemMapper.findByIds(List.of(1L, 2L))).thenReturn(List.of(item1, item2));
        when(cartItemMapper.findByIdsForUpdate(List.of(1L, 2L))).thenReturn(List.of(item1, item2));
        when(productRepository.findAllByIdForUpdate(List.of(601L, 602L)))
                .thenReturn(List.of(scalarProduct, variantOnlyProduct));
        when(variantService.resolveStock(scalarProduct, null)).thenReturn(5);
        when(variantService.resolvePrice(scalarProduct, null)).thenReturn(new BigDecimal("100.00"));
        when(variantService.resolveStockUnitsPerQuantity(scalarProduct, null)).thenReturn(1);
        when(variantService.decreaseVariantStock(scalarProduct, null, 2)).thenReturn(false);
        when(productRepository.decreaseStock(601L, 2)).thenReturn(1);

        when(variantService.resolveStock(variantOnlyProduct, "{\"Size\":\"M\"}")).thenReturn(4);
        when(variantService.resolvePrice(variantOnlyProduct, "{\"Size\":\"M\"}")).thenReturn(new BigDecimal("80.00"));
        when(variantService.resolveStockUnitsPerQuantity(variantOnlyProduct, "{\"Size\":\"M\"}")).thenReturn(1);
        when(variantService.decreaseVariantStock(variantOnlyProduct, "{\"Size\":\"M\"}", 1)).thenReturn(true);

        CouponQuoteResponse quote = new CouponQuoteResponse(
                new BigDecimal("280.00"), BigDecimal.ZERO, new BigDecimal("280.00"), null, List.of());
        when(couponService.quote(eq(10L), anyList(), any(), isNull(), eq(true))).thenReturn(quote);
        when(orderRepository.insert(any(Order.class))).thenAnswer(inv -> {
            Order o = inv.getArgument(0);
            o.setId(7777L);
            return 1;
        });

        CheckoutRequest req = new CheckoutRequest();
        req.setUserId(10L);
        req.setCartItemIds(List.of(1L, 2L));
        req.setShippingAddress("123 Main St");
        req.setRecipientName("Ana");
        req.setRecipientPhone("+5215512345678");
        req.setContactEmail("ana@example.com");
        req.setPaymentMethod("STRIPE");

        Order created = orderService.checkout(req);
        assertEquals(7777L, created.getId());

        verify(ledgerService).recordMovement(
                eq(601L), eq("ORDER_RESERVE"), eq(-2), eq(5), eq(3),
                eq("ORDER"), eq("7777"), eq("CHECKOUT"), anyString());
        verify(ledgerService).recordMovement(
                eq(602L), eq("ORDER_RESERVE"), eq(-1), eq(4), eq(3),
                eq("ORDER"), eq("7777"), eq("CHECKOUT"), anyString());

        // Restock from OOS (0 -> 2) uses findStockById (not findById) and triggers StockAlertService
        OrderItem oosRestockItem = new OrderItem();
        oosRestockItem.setOrderId(7777L);
        oosRestockItem.setProductId(601L);
        oosRestockItem.setQuantity(2);

        when(productRepository.increaseStock(601L, 2)).thenReturn(1);
        when(productRepository.findStockById(601L)).thenReturn(Optional.of(2));

        ReflectionTestUtils.invokeMethod(orderService, "restoreStock", List.of(oosRestockItem));

        verify(productRepository).findStockById(601L);
        verify(productRepository, never()).findById(601L);
        verify(ledgerService).recordMovement(
                eq(601L), eq("ORDER_RESTOCK"), eq(2), eq(0), eq(2),
                eq("ORDER"), eq("7777"), eq("SYSTEM"), anyString());
        verify(stockAlertService).notifyRestockedProducts(List.of(601L));
    }

    @Test
    void seckillRecordsStockLedgerAndExposesInlineVariants() {
        Product product = new Product();
        product.setId(701L);
        product.setName("Flash Harness");
        product.setStatus("ACTIVE");
        product.setPrice(new BigDecimal("350.00"));
        product.setStock(10);
        product.setVariants("[{\"sku\":\"HRN-M\",\"options\":{\"Size\":\"M\"},\"stock\":4,\"price\":350}]");

        SeckillItem item = new SeckillItem();
        item.setId(31L);
        item.setCampaignId(11L);
        item.setProductId(701L);
        item.setSeckillPrice(new BigDecimal("199.00"));
        item.setQuota(5);
        item.setSold(0);
        item.setLimitPerUser(2);

        SeckillItemResponse dto = SeckillItemResponse.from(item, product);
        assertNotNull(dto.getVariants());
        assertEquals(1, dto.getVariants().size());
        assertEquals("HRN-M", dto.getVariants().get(0).get("sku"));

        SeckillCampaign campaign = new SeckillCampaign();
        campaign.setId(11L);
        campaign.setStatus("PUBLISHED");
        campaign.setStartAt(LocalDateTime.now().minusMinutes(5));
        campaign.setEndAt(LocalDateTime.now().plusHours(1));

        SeckillCampaignRepository campaignRepo = mock(SeckillCampaignRepository.class);
        SeckillItemRepository itemRepo = mock(SeckillItemRepository.class);
        SeckillClaimRepository claimRepo = mock(SeckillClaimRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        ProductVariantService variantService = mock(ProductVariantService.class);
        OrderRepository orderRepo = mock(OrderRepository.class);
        OrderItemRepository orderItemRepo = mock(OrderItemRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        InventoryStockLedgerService ledgerService = mock(InventoryStockLedgerService.class);

        SeckillService seckillService = new SeckillService();
        ReflectionTestUtils.setField(seckillService, "campaignRepository", campaignRepo);
        ReflectionTestUtils.setField(seckillService, "itemRepository", itemRepo);
        ReflectionTestUtils.setField(seckillService, "claimRepository", claimRepo);
        ReflectionTestUtils.setField(seckillService, "productRepository", productRepo);
        ReflectionTestUtils.setField(seckillService, "productVariantService", variantService);
        ReflectionTestUtils.setField(seckillService, "orderRepository", orderRepo);
        ReflectionTestUtils.setField(seckillService, "orderItemRepository", orderItemRepo);
        ReflectionTestUtils.setField(seckillService, "userRepository", userRepo);
        ReflectionTestUtils.setField(seckillService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(seckillService, "inventoryStockLedgerService", ledgerService);

        when(campaignRepo.findById(11L)).thenReturn(Optional.of(campaign));
        when(itemRepo.findByIdAndCampaignIdForUpdate(31L, 11L)).thenReturn(item);
        when(claimRepo.findByCampaignIdAndUserIdAndIdempotencyKey(eq(11L), eq(50L), anyString()))
                .thenReturn(Optional.empty());
        when(claimRepo.findByCampaignIdAndItemIdAndUserId(11L, 31L, 50L)).thenReturn(List.of());
        when(productRepo.findByIdForUpdate(701L)).thenReturn(product);
        when(variantService.normalizeSpecs(any())).thenReturn(null);
        when(variantService.resolveStock(product, null)).thenReturn(10);
        when(variantService.resolveStockUnitsPerQuantity(product, null)).thenReturn(1);
        when(productRepo.decreaseStock(701L, 2)).thenReturn(1);
        when(variantService.decreaseVariantStock(product, null, 2)).thenReturn(false);
        when(runtimeConfig.getBigDecimal(anyString(), any())).thenAnswer(inv -> inv.getArgument(1));
        when(orderRepo.insert(any(Order.class))).thenAnswer(inv -> {
            Order o = inv.getArgument(0);
            o.setId(8888L);
            return 1;
        });
        when(claimRepo.save(any(SeckillClaim.class))).thenAnswer(inv -> inv.getArgument(0));

        SeckillPurchaseRequest req = new SeckillPurchaseRequest();
        req.setItemId(31L);
        req.setQuantity(2);
        req.setShippingAddress("456 Reforma Ave");
        req.setRecipientName("Luis");
        req.setRecipientPhone("+5215599998888");
        req.setContactEmail("luis@example.com");
        req.setPaymentMethod("STRIPE");

        Order order = seckillService.purchase(50L, 11L, req, "seckill-key-1");
        assertEquals(8888L, order.getId());
        verify(orderItemRepo).insert(org.mockito.ArgumentMatchers.argThat(line -> Integer.valueOf(1).equals(line.getStockUnitsPerQuantity())));
        verify(ledgerService).recordMovement(
                eq(701L), eq("SECKILL"), eq(-2), eq(10), eq(8),
                eq("ORDER"), eq("8888"), eq("SECKILL"), anyString());
    }

    // --- #328.5: Order export userId overload & consolidated OrderMapper.xml + SecurityAuditLogMapper.findByResource ---

    @Test
    void exportAdminOrdersCsvForwardsUserIdFilter() throws Exception {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getLong(anyString(), anyLong())).thenAnswer(inv -> inv.getArgument(1));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        Order userOrder = new Order();
        userOrder.setId(501L);
        userOrder.setOrderNo("SO-USER-501");
        userOrder.setUserId(42L);
        userOrder.setStatus("COMPLETED");
        userOrder.setTotalAmount(new BigDecimal("120.00"));

        when(orderRepository.searchAdminOrdersWithFilters(
                eq("COMPLETED"), isNull(), isNull(), eq(Boolean.TRUE), eq(42L), eq(0), eq(100)))
                .thenReturn(List.of(userOrder));
        when(orderItemRepository.findByOrderIds(List.of(501L))).thenReturn(List.of());

        StringWriter writer = new StringWriter();
        orderService.exportAdminOrdersCsv(writer, "COMPLETED", null, null, 500, 100, Boolean.TRUE, 42L);

        String csv = writer.toString();
        assertTrue(csv.contains("SO-USER-501"));
        verify(orderRepository).searchAdminOrdersWithFilters("COMPLETED", null, null, Boolean.TRUE, 42L, 0, 100);
    }

    @Test
    void consolidatedOrderMapperAndAuditFindByResourceExecuteCleanlyOnH2() throws Exception {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:r8_mappers_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1");
        ds.setUser("sa");
        ds.setPassword("");

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("CREATE ALIAS IF NOT EXISTS SUBSTRING_INDEX AS $$ "
                    + "String subIdx(String str, String delim, int count) { "
                    + "if (str == null || delim == null) return str; "
                    + "int idx = str.indexOf(delim); return idx >= 0 ? str.substring(0, idx) : str; } $$");
            stmt.execute("DROP TABLE IF EXISTS orders");
            stmt.execute("DROP TABLE IF EXISTS users");
            stmt.execute("DROP TABLE IF EXISTS security_audit_logs");
            stmt.execute("CREATE TABLE users ("
                    + "id BIGINT PRIMARY KEY, username VARCHAR(100), email VARCHAR(120), phone VARCHAR(50), status VARCHAR(20))");
            stmt.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, order_no VARCHAR(32), user_id BIGINT NOT NULL, "
                    + "original_amount DECIMAL(10,2), discount_amount DECIMAL(10,2), shipping_fee DECIMAL(10,2), "
                    + "total_amount DECIMAL(10,2), refunded_amount DECIMAL(10,2), coupon_id BIGINT, user_coupon_id BIGINT, "
                    + "coupon_name VARCHAR(120), status VARCHAR(32), shipping_address VARCHAR(255), recipient_name VARCHAR(120), "
                    + "recipient_phone VARCHAR(40), contact_email VARCHAR(160), customer_note VARCHAR(500), "
                    + "guest_order BOOLEAN, payment_method VARCHAR(40), tracking_carrier_code VARCHAR(40), "
                    + "tracking_carrier_name VARCHAR(80), tracking_number VARCHAR(80), return_tracking_number VARCHAR(80), "
                    + "return_reason VARCHAR(500), return_image_urls TEXT, return_rejection_reason VARCHAR(500), "
                    + "invoice_requested BOOLEAN, tax_rfc VARCHAR(13), tax_legal_name VARCHAR(200), tax_cfdi_use VARCHAR(10), "
                    + "tax_postal_code VARCHAR(10), tax_regime VARCHAR(10), shipped_at TIMESTAMP, completed_at TIMESTAMP, "
                    + "return_requested_at TIMESTAMP, return_approved_at TIMESTAMP, return_rejected_at TIMESTAMP, "
                    + "return_shipped_at TIMESTAMP, returned_at TIMESTAMP, refunded_at TIMESTAMP, "
                    + "created_at TIMESTAMP, updated_at TIMESTAMP)");
            stmt.execute("CREATE TABLE security_audit_logs ("
                    + "id BIGINT AUTO_INCREMENT PRIMARY KEY, action VARCHAR(80), result VARCHAR(40), "
                    + "actor_user_id BIGINT, actor_username VARCHAR(120), actor_role VARCHAR(40), "
                    + "resource_type VARCHAR(80), resource_id VARCHAR(120), ip_address VARCHAR(64), "
                    + "user_agent VARCHAR(255), message VARCHAR(500), metadata TEXT, created_at TIMESTAMP)");

            stmt.execute("INSERT INTO users VALUES (1, 'alice', 'alice@example.com', '111', 'ACTIVE')");
            stmt.execute("INSERT INTO users VALUES (2, 'bob', 'bob@example.com', '222', 'ACTIVE')");
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, invoice_requested, created_at, updated_at) "
                    + "VALUES (10, 'SO-10', 1, 100.00, 'COMPLETED', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, invoice_requested, created_at, updated_at) "
                    + "VALUES (11, 'SO-11', 2, 200.00, 'COMPLETED', FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");

            stmt.execute("INSERT INTO security_audit_logs (action, result, actor_username, resource_type, resource_id, message, created_at) "
                    + "VALUES ('ORDER_SHIP', 'SUCCESS', 'ops', 'ORDER', '10', 'Old order shipped', TIMESTAMP '2026-01-01 10:00:00')");
            for (int i = 0; i < 205; i++) {
                stmt.execute("INSERT INTO security_audit_logs (action, result, actor_username, resource_type, resource_id, message, created_at) "
                        + "VALUES ('ORDER_SHIP', 'SUCCESS', 'ops', 'ORDER', '999', 'Other order', TIMESTAMP '2026-12-01 10:00:00')");
            }
        }

        Configuration configuration = new Configuration(new Environment("test", new JdbcTransactionFactory(), ds));
        for (String path : List.of("mapper/OrderMapper.xml", "mapper/SecurityAuditLogMapper.xml")) {
            try (InputStream is = new ClassPathResource(path).getInputStream()) {
                new XMLMapperBuilder(is, configuration, path, configuration.getSqlFragments()).parse();
            }
        }
        SqlSessionFactory factory = new SqlSessionFactoryBuilder().build(configuration);

        try (SqlSession session = factory.openSession()) {
            OrderRepository orderRepo = session.getMapper(OrderRepository.class);
            assertEquals(2, orderRepo.countAdminOrders("COMPLETED", null, null));
            assertEquals(2, orderRepo.searchAdminOrders("COMPLETED", null, null, 0, 20).size());
            assertEquals(1, orderRepo.countAdminOrdersWithInvoiceFilter("COMPLETED", null, null, Boolean.TRUE));
            assertEquals(1, orderRepo.searchAdminOrdersWithInvoiceFilter("COMPLETED", null, null, Boolean.TRUE, 0, 20).size());
            assertEquals(1, orderRepo.countAdminOrdersWithFilters("COMPLETED", null, null, null, 2L));
            List<Order> bobOrders = orderRepo.searchAdminOrdersWithFilters("COMPLETED", null, null, null, 2L, 0, 20);
            assertEquals(1, bobOrders.size());
            assertEquals("SO-11", bobOrders.get(0).getOrderNo());

            SecurityAuditLogMapper auditMapper = session.getMapper(SecurityAuditLogMapper.class);
            List<SecurityAuditLog> order10Logs = auditMapper.findByResource("ORDER", "10", 50);
            assertEquals(1, order10Logs.size());
            assertEquals("ORDER_SHIP", order10Logs.get(0).getAction());
            assertEquals("10", order10Logs.get(0).getResourceId());
        }
    }

    // --- #330.2: Loyalty redeem idempotency ---

    @Test
    void loyaltyRedeemSupportsIdempotencyHeaderBodyAndConcurrentReplay() {
        LoyaltyAccountRepository accountRepo = mock(LoyaltyAccountRepository.class);
        LoyaltyLedgerRepository ledgerRepo = mock(LoyaltyLedgerRepository.class);
        CouponRepository couponRepo = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        UserRepository userRepo = mock(UserRepository.class);

        LoyaltyService loyaltyService = new LoyaltyService(
                accountRepo, ledgerRepo, couponRepo, userCouponMapper, userRepo);

        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(25L);
        account.setPointsBalance(1200);
        account.setLifetimePoints(1200);
        account.setLifetimeSpend(new BigDecimal("1200.00"));
        account.setTier("BRONZE");

        Coupon existingCoupon = new Coupon();
        existingCoupon.setId(555L);
        existingCoupon.setCode("LOY25-ABCD");
        existingCoupon.setReductionAmount(new BigDecimal("50.00"));

        UserCoupon existingUserCoupon = new UserCoupon();
        existingUserCoupon.setId(666L);
        existingUserCoupon.setUserId(25L);
        existingUserCoupon.setCouponId(555L);
        existingUserCoupon.setStatus("UNUSED");

        LoyaltyLedger existingLedger = new LoyaltyLedger();
        existingLedger.setId(777L);
        existingLedger.setUserId(25L);
        existingLedger.setEventType(LoyaltyService.EVENT_REDEEM_COUPON);
        existingLedger.setReferenceType(LoyaltyService.REF_COUPON);
        existingLedger.setReferenceId(555L);
        existingLedger.setReferenceKey("REDEEM:25:click-key-1");
        existingLedger.setBalanceAfter(700);

        // 1. Sequential retry with same idempotency key replays existing voucher without deducting points again
        when(ledgerRepo.findByEventTypeAndReferenceKey(LoyaltyService.EVENT_REDEEM_COUPON, "REDEEM:25:click-key-1"))
                .thenReturn(Optional.of(existingLedger));
        when(accountRepo.findById(25L)).thenReturn(Optional.of(account));
        when(couponRepo.findById(555L)).thenReturn(Optional.of(existingCoupon));
        when(userCouponMapper.findByCouponIdAndUserId(555L, 25L)).thenReturn(existingUserCoupon);

        LoyaltyRedeemResponse replayed = loyaltyService.redeemReward(25L, "REWARD_50", "click-key-1");
        assertEquals(555L, replayed.getCoupon().getId());
        assertEquals(666L, replayed.getUserCoupon().getId());
        verify(accountRepo, never()).findByUserIdForUpdate(anyLong());
        verify(couponRepo, never()).save(any());

        // 2. Concurrent unique-constraint race recovers cleanly via replay
        when(ledgerRepo.findByEventTypeAndReferenceKey(LoyaltyService.EVENT_REDEEM_COUPON, "REDEEM:25:race-key-2"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(existingLedger));
        when(accountRepo.findByUserIdForUpdate(25L)).thenReturn(Optional.of(account));
        when(couponRepo.save(any(Coupon.class))).thenAnswer(inv -> {
            Coupon c = inv.getArgument(0);
            c.setId(999L);
            return c;
        });
        when(ledgerRepo.save(any(LoyaltyLedger.class))).thenThrow(new DataIntegrityViolationException("duplicate key"));

        LoyaltyRedeemResponse raceReplayed = loyaltyService.redeemReward(25L, "REWARD_50", "race-key-2");
        assertEquals(555L, raceReplayed.getCoupon().getId());
        assertFalse(raceReplayed.getUserCoupon() == null);

        // 3. LoyaltyController prefers Idempotency-Key header over body key, and falls back to body key
        LoyaltyService mockService = mock(LoyaltyService.class);
        LoyaltyController controller = new LoyaltyController(mockService);
        UserDetailsImpl principal = new UserDetailsImpl(25L, "user25", "pw", "USER", "ACTIVE", List.of());
        Authentication auth = new UsernamePasswordAuthenticationToken(principal, null, List.of());
        LoyaltyRedeemResponse stubResp = new LoyaltyRedeemResponse(700, existingCoupon, existingUserCoupon);

        when(mockService.redeemReward(25L, "REWARD_50", "hdr-key")).thenReturn(stubResp);
        ResponseEntity<LoyaltyRedeemResponse> fromHeader = controller.redeemReward(
                new LoyaltyRedeemRequest("REWARD_50", "body-key"), "hdr-key", auth);
        assertEquals(200, fromHeader.getStatusCodeValue());
        verify(mockService).redeemReward(25L, "REWARD_50", "hdr-key");

        when(mockService.redeemReward(25L, "REWARD_50", "body-key")).thenReturn(stubResp);
        ResponseEntity<LoyaltyRedeemResponse> fromBody = controller.redeemReward(
                new LoyaltyRedeemRequest("REWARD_50", "body-key"), "   ", auth);
        assertEquals(200, fromBody.getStatusCodeValue());
        verify(mockService).redeemReward(25L, "REWARD_50", "body-key");
    }
}
