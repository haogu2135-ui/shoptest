package com.example.shop.service;

import com.example.shop.dto.GuestCouponQuoteRequest;
import com.example.shop.dto.GuestCouponQuoteResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.LoyaltyAccount;
import com.example.shop.entity.LoyaltyLedger;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.Product;
import com.example.shop.entity.SavedCartItem;
import com.example.shop.entity.User;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.LoyaltyAccountRepository;
import com.example.shop.repository.LoyaltyLedgerRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SavedCartItemRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.Transactional;

import java.io.StringWriter;
import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round5CommercialIntegrityTest {

    @Test
    void externalRefundFinalizerRefundsPreShipmentOrderRestocksReleasesCouponAndClawsBackLoyalty() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CouponService couponService = mock(CouponService.class);
        LoyaltyService loyaltyService = mock(LoyaltyService.class);
        SeckillService seckillService = mock(SeckillService.class);
        SystemAlertService systemAlertService = mock(SystemAlertService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "loyaltyService", loyaltyService);
        ReflectionTestUtils.setField(orderService, "seckillService", seckillService);
        ReflectionTestUtils.setField(orderService, "systemAlertService", systemAlertService);

        Order order = new Order();
        order.setId(801L);
        order.setOrderNo("SO-EXT-801");
        order.setUserId(15L);
        order.setUserCouponId(90L);
        order.setTotalAmount(new BigDecimal("350.00"));
        order.setStatus("PENDING_SHIPMENT");

        OrderItem item = new OrderItem();
        item.setId(8001L);
        item.setOrderId(801L);
        item.setProductId(55L);
        item.setQuantity(2);
        item.setRestockedQuantity(0);

        when(orderRepository.findByIdForUpdate(801L)).thenReturn(order);
        when(orderRepository.markRefunded(eq(801L), eq("PENDING_SHIPMENT"), anyString())).thenReturn(1);
        when(orderItemRepository.findByOrderId(801L)).thenReturn(List.of(item));
        when(productRepository.increaseStock(55L, 2)).thenReturn(1);

        boolean finalized = orderService.finalizeExternalProviderRefund(801L, null, "re_ext_801", "Stripe webhook charge.refunded");

        assertTrue(finalized);
        verify(orderRepository).markRefunded(eq(801L), eq("PENDING_SHIPMENT"), anyString());
        verify(productRepository).increaseStock(55L, 2);
        verify(orderItemRepository).updateRestockedQuantity(8001L, 2);
        verify(seckillService).releaseClaimForOrder(801L);
        verify(couponService).releaseUsedCoupon(90L, 801L);
        verify(loyaltyService).clawbackPointsForRefundOrReturn(any(Order.class), eq(null), eq("ext-re_ext_801"));
        verify(systemAlertService, never()).recordSecurityEvent(anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void externalRefundFinalizerRecordsPostShipmentRefundClawsBackLoyaltyAndRaisesAdminAlert() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        LoyaltyService loyaltyService = mock(LoyaltyService.class);
        SystemAlertService systemAlertService = mock(SystemAlertService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "loyaltyService", loyaltyService);
        ReflectionTestUtils.setField(orderService, "systemAlertService", systemAlertService);

        Order order = new Order();
        order.setId(802L);
        order.setOrderNo("SO-EXT-802");
        order.setUserId(16L);
        order.setTotalAmount(new BigDecimal("500.00"));
        order.setRefundedAmount(BigDecimal.ZERO);
        order.setStatus("SHIPPED");

        when(orderRepository.findByIdForUpdate(802L)).thenReturn(order);
        when(orderRepository.recordPartialRefund(
                eq(802L), eq("SHIPPED"), eq("SHIPPED"), anyString(), eq(new BigDecimal("200.00")))).thenReturn(1);

        boolean finalized = orderService.finalizeExternalProviderRefund(
                802L, new BigDecimal("200.00"), "mp_ref_802", "Mercado Pago webhook refunded");

        assertTrue(finalized);
        verify(orderRepository).recordPartialRefund(
                eq(802L), eq("SHIPPED"), eq("SHIPPED"), anyString(), eq(new BigDecimal("200.00")));
        verify(loyaltyService).clawbackPointsForRefundOrReturn(
                any(Order.class), eq(new BigDecimal("200.00")), eq("ext-mp_ref_802"));
        verify(systemAlertService).recordSecurityEvent(
                eq("ERROR"), eq("PAYMENT_RECONCILIATION"), anyString(), anyString(),
                eq("external-refund:reconcile:order:802"), anyString());
    }

    @Test
    void paymentServiceRecordExternalProviderRefundInvokesOrderModuleFinalizer() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderModule orderModule = mock(OrderModule.class);
        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "orderService", orderModule);

        Payment paid = new Payment();
        paid.setId(900L);
        paid.setOrderId(803L);
        paid.setOrderNo("SO-803");
        paid.setChannel("STRIPE");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("250.00"));

        Payment refunded = new Payment();
        refunded.setId(900L);
        refunded.setOrderId(803L);
        refunded.setOrderNo("SO-803");
        refunded.setChannel("STRIPE");
        refunded.setStatus("REFUNDED");
        refunded.setAmount(new BigDecimal("250.00"));

        when(paymentRepository.markRefunding(900L)).thenReturn(1);
        when(paymentRepository.markRefunded(900L, "re_900")).thenReturn(1);
        when(paymentRepository.findById(900L)).thenReturn(refunded);

        Payment result = ReflectionTestUtils.invokeMethod(
                paymentService, "recordExternalProviderRefund", paid, "re_900", "Stripe webhook charge.refunded");

        assertNotNull(result);
        assertEquals("REFUNDED", result.getStatus());
        verify(orderModule).finalizeExternalProviderRefund(803L, null, "re_900", "Stripe webhook charge.refunded");
    }

    @Test
    void partialThenRepeatedPartialThenFullRefundNeverDoubleRestocks() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);

        Order order = new Order();
        order.setId(810L);
        order.setOrderNo("SO-810");
        order.setUserId(20L);
        order.setTotalAmount(new BigDecimal("300.00"));
        order.setRefundedAmount(BigDecimal.ZERO);
        order.setStatus("COMPLETED");

        OrderItem item = new OrderItem();
        item.setId(8101L);
        item.setOrderId(810L);
        item.setProductId(77L);
        item.setQuantity(3);
        item.setReturnedQuantity(1);
        item.setRestockedQuantity(0);

        when(orderRepository.findByIdForUpdate(810L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(810L, "COMPLETED", "RETURN_REFUNDING")).thenReturn(1);
        when(orderItemRepository.findByOrderId(810L)).thenReturn(List.of(item));
        when(productRepository.increaseStock(eq(77L), anyInt())).thenReturn(1);

        // Partial refund #1 -> restocks 1 returned unit and updates restocked_quantity=1
        Payment p1 = new Payment();
        p1.setId(910L);
        p1.setStatus("PAID");
        p1.setRefundedAmount(new BigDecimal("100.00"));
        when(refundService.refundPaidPayment(order, "Partial 1", null, new BigDecimal("100.00"))).thenReturn(p1);
        when(orderRepository.recordPartialRefund(810L, "RETURN_REFUNDING", "COMPLETED", "Partial 1", new BigDecimal("100.00"))).thenReturn(1);

        orderService.refundOrder(810L, "Partial 1", true, null, new BigDecimal("100.00"));
        assertEquals(1, item.getRestockedQuantity());
        verify(productRepository, times(1)).increaseStock(77L, 1);
        verify(orderItemRepository).updateRestockedQuantity(8101L, 1);

        // Partial refund #2 -> returnedQuantity is still 1, restockedQuantity is 1 -> 0 units restocked!
        Payment p2 = new Payment();
        p2.setId(910L);
        p2.setStatus("PAID");
        p2.setRefundedAmount(new BigDecimal("150.00"));
        when(refundService.refundPaidPayment(order, "Partial 2", null, new BigDecimal("50.00"))).thenReturn(p2);
        when(orderRepository.recordPartialRefund(810L, "RETURN_REFUNDING", "COMPLETED", "Partial 2", new BigDecimal("150.00"))).thenReturn(1);

        orderService.refundOrder(810L, "Partial 2", true, null, new BigDecimal("50.00"));
        assertEquals(1, item.getRestockedQuantity());
        verify(productRepository, times(1)).increaseStock(77L, 1);

        // Terminal full refund -> only the remaining 2 un-restocked units are restored (total 3, never 4!)
        Payment pFull = new Payment();
        pFull.setId(910L);
        pFull.setStatus("REFUNDED");
        pFull.setRefundedAmount(new BigDecimal("300.00"));
        when(refundService.refundPaidPayment(order, "Final full", null)).thenReturn(pFull);
        when(orderRepository.markRefunded(810L, "RETURN_REFUNDING", "Final full")).thenReturn(1);

        orderService.refundOrder(810L, "Final full", true, null, null);
        assertEquals(3, item.getRestockedQuantity());
        verify(productRepository, times(1)).increaseStock(77L, 2);
        verify(orderItemRepository).updateRestockedQuantity(8101L, 3);
    }

    @Test
    void paymentServiceHttpSyncAndWebhookMethodsAreNotWrappedInMethodLevelTransactional() throws Exception {
        for (Method method : PaymentService.class.getDeclaredMethods()) {
            if (List.of(
                    "handleMercadoPagoWebhook",
                    "findByOrderId",
                    "syncPaymentsByOrderId",
                    "syncPayment",
                    "findLatestByOrderId").contains(method.getName())) {
                assertNull(method.getAnnotation(Transactional.class),
                        "PaymentService." + method.getName() + " must not hold a DB transaction across provider HTTP calls");
            }
        }
    }

    @Test
    void seckillReserveProductStockMultipliesScalarDeductionByPackUnits() {
        ProductRepository productRepository = mock(ProductRepository.class);
        ProductVariantService productVariantService = mock(ProductVariantService.class);
        SeckillService seckillService = new SeckillService();
        ReflectionTestUtils.setField(seckillService, "productRepository", productRepository);
        ReflectionTestUtils.setField(seckillService, "productVariantService", productVariantService);

        Product product = new Product();
        product.setId(44L);
        product.setName("Cat Food 3-Pack");
        product.setStock(20);

        String bundleSpecs = "{\"_purchaseMode\":\"bundle\"}";
        when(productVariantService.resolveStockUnitsPerQuantity(product, bundleSpecs)).thenReturn(3);
        when(productRepository.decreaseStock(44L, 6)).thenReturn(1);
        when(productVariantService.decreaseVariantStock(product, bundleSpecs, 2)).thenReturn(false);

        ReflectionTestUtils.invokeMethod(seckillService, "reserveProductStock", product, bundleSpecs, 2);

        verify(productRepository).decreaseStock(44L, 6);
        assertEquals(14, product.getStock());
    }

    @Test
    void guestPromoCodeQuoteValidatesWindowScopeMinSpendAndHidesPrivateCodes() {
        CouponRepository couponRepository = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        UserMapper userMapper = mock(UserMapper.class);
        PetBirthdayCouponService petBirthdayCouponService = mock(PetBirthdayCouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);

        CouponService couponService = new CouponService(
                couponRepository, userCouponMapper, userMapper, petBirthdayCouponService, runtimeConfig);
        ReflectionTestUtils.setField(couponService, "productRepository", productRepository);
        ReflectionTestUtils.setField(couponService, "categoryRepository", categoryRepository);

        LocalDateTime now = LocalDateTime.now();

        // 1. Valid PUBLIC category-scoped percent coupon
        Coupon publicCoupon = new Coupon();
        publicCoupon.setId(1L);
        publicCoupon.setName("Pets 10% Off");
        publicCoupon.setCode("SAVE10");
        publicCoupon.setCouponType("DISCOUNT");
        publicCoupon.setScope("PUBLIC");
        publicCoupon.setStatus("ACTIVE");
        publicCoupon.setDiscountPercent(90); // 90% pay = 10% off ($24 off $240)
        publicCoupon.setThresholdAmount(new BigDecimal("100.00"));
        publicCoupon.setApplicableScope("CATEGORY");
        publicCoupon.setApplicableCategoryIds("5");
        publicCoupon.setStartAt(now.minusDays(1));
        publicCoupon.setEndAt(now.plusDays(7));
        when(couponRepository.findByCodeIgnoreCase("SAVE10")).thenReturn(Optional.of(publicCoupon));

        Product catFood = new Product();
        catFood.setId(101L);
        catFood.setCategoryId(5L);
        catFood.setPrice(new BigDecimal("120.00"));
        when(productRepository.findAllById(any())).thenReturn(List.of(catFood));
        when(categoryRepository.findByParentIdIn(any())).thenReturn(List.of());

        GuestCouponQuoteRequest req = new GuestCouponQuoteRequest();
        req.setCode(" save10 ");
        GuestCouponQuoteRequest.GuestQuoteItem item = new GuestCouponQuoteRequest.GuestQuoteItem();
        item.setProductId(101L);
        item.setQuantity(2);
        req.setItems(List.of(item));

        GuestCouponQuoteResponse validResp = couponService.quoteGuestPromoCode(req);
        assertTrue(validResp.isValid());
        assertEquals("SAVE10", validResp.getCode());
        assertEquals("Pets 10% Off", validResp.getCouponName());
        assertEquals(new BigDecimal("24.00"), validResp.getDiscountAmount());
        assertEquals(new BigDecimal("216.00"), validResp.getFinalAmount());
        assertNull(validResp.getReason());
        verify(couponRepository, never()).incrementClaimedQuantity(any());
        verify(userCouponMapper, never()).insert(any());

        // 2. PRIVATE loyalty voucher must NOT leak couponName or discount
        Coupon privateVoucher = new Coupon();
        privateVoucher.setId(2L);
        privateVoucher.setName("Secret VIP Voucher");
        privateVoucher.setCode("LOY-5-XYZ");
        privateVoucher.setScope("PRIVATE");
        privateVoucher.setStatus("ACTIVE");
        when(couponRepository.findByCodeIgnoreCase("LOY-5-XYZ")).thenReturn(Optional.of(privateVoucher));

        GuestCouponQuoteRequest privReq = new GuestCouponQuoteRequest();
        privReq.setCode("LOY-5-XYZ");
        privReq.setSubtotal(new BigDecimal("500.00"));

        GuestCouponQuoteResponse privResp = couponService.quoteGuestPromoCode(privReq);
        assertFalse(privResp.isValid());
        assertNull(privResp.getCouponName());
        assertEquals(new BigDecimal("0.00"), privResp.getDiscountAmount());
        assertEquals("Promo code is not valid for guest checkout", privResp.getReason());

        // 3. Expired public coupon -> invalid with expiry reason
        Coupon expired = new Coupon();
        expired.setId(3L);
        expired.setName("Old Sale");
        expired.setCode("OLD20");
        expired.setScope("PUBLIC");
        expired.setStatus("ACTIVE");
        expired.setEndAt(now.minusHours(1));
        when(couponRepository.findByCodeIgnoreCase("OLD20")).thenReturn(Optional.of(expired));

        GuestCouponQuoteRequest expReq = new GuestCouponQuoteRequest();
        expReq.setCode("OLD20");
        expReq.setSubtotal(new BigDecimal("500.00"));
        GuestCouponQuoteResponse expResp = couponService.quoteGuestPromoCode(expReq);
        assertFalse(expResp.isValid());
        assertEquals("Promo code has expired", expResp.getReason());
    }

    @Test
    void orderExportIncludesFinancialBreakdownAndSatCfdiColumnsAndInvoiceFilter() throws Exception {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getLong(anyString(), eq(7L))).thenReturn(7L);
        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        Order order = new Order();
        order.setId(701L);
        order.setOrderNo("SO-CFDI-701");
        order.setUserId(9L);
        order.setOriginalAmount(new BigDecimal("500.00"));
        order.setDiscountAmount(new BigDecimal("50.00"));
        order.setShippingFee(new BigDecimal("30.00"));
        order.setTotalAmount(new BigDecimal("480.00"));
        order.setRefundedAmount(new BigDecimal("0.00"));
        order.setCouponName("SPRING50");
        order.setTrackingCarrierCode("ESTAFETA");
        order.setInvoiceRequested(true);
        order.setTaxRfc("XAXX010101000");
        order.setTaxLegalName("Mascotas SA de CV");
        order.setTaxCfdiUse("G03");
        order.setTaxPostalCode("06600");
        order.setTaxRegime("601");
        order.setStatus("COMPLETED");

        when(orderRepository.searchAdminOrdersWithInvoiceFilter(null, null, null, Boolean.TRUE, 0, 500))
                .thenReturn(List.of(order));
        when(orderRepository.countAdminOrdersWithInvoiceFilter(null, null, null, Boolean.TRUE)).thenReturn(1);
        when(orderItemRepository.findByOrderIds(List.of(701L))).thenReturn(List.of());

        assertEquals(1, orderService.countAdminOrders(null, null, null, Boolean.TRUE));
        StringWriter writer = new StringWriter();
        orderService.exportAdminOrdersCsv(writer, null, null, null, 10, 500, Boolean.TRUE);
        String csv = writer.toString();

        assertTrue(csv.contains("originalAmount,discountAmount,shippingFee,totalAmount,refundedAmount,couponName"));
        assertTrue(csv.contains("trackingCarrierCode"));
        assertTrue(csv.contains("invoiceRequested,taxRfc,taxLegalName,taxCfdiUse,taxPostalCode,taxRegime"));
        assertTrue(csv.contains("XAXX010101000"));
        assertTrue(csv.contains("Mascotas SA de CV"));
        assertTrue(csv.contains("ESTAFETA"));
        assertTrue(csv.contains("SPRING50"));
    }

    @Test
    void gdprExportIncludesLoyaltyAccountLedgerAndSavedCartItems() {
        UserMapper userMapper = mock(UserMapper.class);
        PasswordEncoder passwordEncoder = mock(PasswordEncoder.class);
        LoyaltyAccountRepository loyaltyAccountRepository = mock(LoyaltyAccountRepository.class);
        LoyaltyLedgerRepository loyaltyLedgerRepository = mock(LoyaltyLedgerRepository.class);
        SavedCartItemRepository savedCartItemRepository = mock(SavedCartItemRepository.class);

        UserService userService = new UserService(userMapper, passwordEncoder);
        ReflectionTestUtils.setField(userService, "loyaltyAccountRepository", loyaltyAccountRepository);
        ReflectionTestUtils.setField(userService, "loyaltyLedgerRepository", loyaltyLedgerRepository);
        ReflectionTestUtils.setField(userService, "savedCartItemRepository", savedCartItemRepository);

        User user = new User();
        user.setId(33L);
        user.setUsername("maria");
        user.setEmail("maria@example.com");
        user.setRole("USER");
        user.setStatus("ACTIVE");
        when(userMapper.findById(33L)).thenReturn(user);

        LoyaltyAccount loyaltyAccount = new LoyaltyAccount();
        loyaltyAccount.setUserId(33L);
        loyaltyAccount.setPointsBalance(640);
        loyaltyAccount.setLifetimePoints(900);
        loyaltyAccount.setLifetimeSpend(new BigDecimal("2100.00"));
        loyaltyAccount.setTier("SILVER");
        when(loyaltyAccountRepository.findById(33L)).thenReturn(Optional.of(loyaltyAccount));

        LoyaltyLedger ledgerRow = new LoyaltyLedger();
        ledgerRow.setId(501L);
        ledgerRow.setUserId(33L);
        ledgerRow.setDeltaPoints(640);
        ledgerRow.setBalanceAfter(640);
        ledgerRow.setEventType(LoyaltyService.EVENT_ORDER_EARN);
        when(loyaltyLedgerRepository.findByUserIdOrderByCreatedAtDescIdDesc(eq(33L), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(ledgerRow)));

        SavedCartItem savedItem = new SavedCartItem();
        savedItem.setId(901L);
        savedItem.setUserId(33L);
        savedItem.setProductId(12L);
        savedItem.setQuantity(2);
        savedItem.setSelectedSpecs("{\"size\":\"L\"}");
        when(savedCartItemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(33L))
                .thenReturn(List.of(savedItem));

        Map<String, Object> export = userService.exportUserData(33L);

        assertTrue(export.containsKey("loyalty"));
        assertTrue(export.containsKey("savedCartItems"));
        @SuppressWarnings("unchecked")
        Map<String, Object> loyalty = (Map<String, Object>) export.get("loyalty");
        @SuppressWarnings("unchecked")
        Map<String, Object> accountMap = (Map<String, Object>) loyalty.get("account");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> ledgerList = (List<Map<String, Object>>) loyalty.get("ledger");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> savedList = (List<Map<String, Object>>) export.get("savedCartItems");

        assertEquals(640, accountMap.get("pointsBalance"));
        assertEquals("SILVER", accountMap.get("tier"));
        assertEquals(1, ledgerList.size());
        assertEquals(501L, ledgerList.get(0).get("id"));
        assertEquals(1, savedList.size());
        assertEquals(12L, savedList.get(0).get("productId"));
    }
}
