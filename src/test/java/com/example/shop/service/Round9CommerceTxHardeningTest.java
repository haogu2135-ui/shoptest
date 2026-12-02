package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.GuestCheckoutItemRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.SavedCartItemResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.Product;
import com.example.shop.entity.SavedCartItem;
import com.example.shop.entity.StockAlert;
import com.example.shop.entity.User;
import com.example.shop.entity.UserCoupon;
import com.example.shop.module.cart.CartModule;
import com.example.shop.repository.AdminAnalyticsRepository;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.NotificationMapper;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SavedCartItemRepository;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserRepository;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.InputStream;
import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.Statement;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class Round9CommerceTxHardeningTest {

    // --- #376.1: Partial-return crash/retry double-refund prevention & orders.refunded_amount sync ---

    @Test
    void completeReturnRetrySkipsDuplicateProviderRefundWhenLivePaymentAlreadyCoversTarget() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);

        Order order = new Order();
        order.setId(901L);
        order.setOrderNo("SO-R9-901");
        order.setStatus("RETURN_REFUNDING");
        order.setTotalAmount(new BigDecimal("100.00"));
        order.setRefundedAmount(BigDecimal.ZERO);
        order.setReturnReason("Damaged item");

        OrderItem item1 = orderItem(1L, 901L, 10L, 1, "40.00", 1);
        OrderItem item2 = orderItem(2L, 901L, 11L, 1, "60.00", 0);

        Payment livePayment = new Payment();
        livePayment.setId(501L);
        livePayment.setOrderId(901L);
        livePayment.setAmount(new BigDecimal("100.00"));
        livePayment.setRefundedAmount(new BigDecimal("40.00"));
        livePayment.setStatus("PAID");

        when(orderRepository.findById(901L)).thenReturn(order);
        when(orderItemRepository.findByOrderId(901L)).thenReturn(List.of(item1, item2));
        when(paymentRepository.findLatestPaidByOrderId(901L)).thenReturn(livePayment);
        when(orderRepository.recordPartialRefund(
                901L, "RETURN_REFUNDING", "RETURNED", "Damaged item", new BigDecimal("40.00")))
                .thenReturn(1);
        when(productRepository.increaseStock(10L, 1)).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);

        assertTrue(service.completeReturn(901L));

        verifyNoInteractions(refundService);
        verify(orderRepository).recordPartialRefund(
                901L, "RETURN_REFUNDING", "RETURNED", "Damaged item", new BigDecimal("40.00"));
        assertEquals("RETURNED", order.getStatus());
        assertEquals(new BigDecimal("40.00"), order.getRefundedAmount());
    }

    @Test
    void completeReturnSyncsOrderRefundedAmountFromReturnedPaymentAndCapsAtOrderTotal() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);

        Order order = new Order();
        order.setId(902L);
        order.setOrderNo("SO-R9-902");
        order.setStatus("RETURN_SHIPPED");
        order.setTotalAmount(new BigDecimal("100.00"));
        order.setRefundedAmount(BigDecimal.ZERO);
        order.setReturnReason("Partial return");

        OrderItem item1 = orderItem(1L, 902L, 10L, 1, "40.00", 1);
        OrderItem item2 = orderItem(2L, 902L, 11L, 1, "60.00", 0);

        // Concurrent webhook already refunded $20 before this $40 return -> payment total refunded is $60
        Payment returnedPayment = new Payment();
        returnedPayment.setId(502L);
        returnedPayment.setOrderId(902L);
        returnedPayment.setAmount(new BigDecimal("100.00"));
        returnedPayment.setRefundedAmount(new BigDecimal("60.00"));
        returnedPayment.setStatus("PAID");

        when(orderRepository.findById(902L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(902L, "RETURN_SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(orderItemRepository.findByOrderId(902L)).thenReturn(List.of(item1, item2));
        when(refundService.refundPaidPayment(order, "Partial return", null, new BigDecimal("40.00")))
                .thenReturn(returnedPayment);
        when(orderRepository.recordPartialRefund(
                902L, "RETURN_REFUNDING", "RETURNED", "Partial return", new BigDecimal("60.00")))
                .thenReturn(1);
        when(productRepository.increaseStock(10L, 1)).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);

        assertTrue(service.completeReturn(902L));

        verify(refundService).refundPaidPayment(order, "Partial return", null, new BigDecimal("40.00"));
        verify(orderRepository).recordPartialRefund(
                902L, "RETURN_REFUNDING", "RETURNED", "Partial return", new BigDecimal("60.00"));
        assertEquals(new BigDecimal("60.00"), order.getRefundedAmount());
    }

    @Test
    void completeReturnRetryRefundsOnlyRemainingDeltaWhenLivePaymentPartiallyCoveredTarget() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);

        Order order = new Order();
        order.setId(903L);
        order.setOrderNo("SO-R9-903");
        order.setStatus("RETURN_REFUNDING");
        order.setTotalAmount(new BigDecimal("100.00"));
        order.setRefundedAmount(BigDecimal.ZERO);
        order.setReturnReason("Partial return delta");

        OrderItem item1 = orderItem(1L, 903L, 10L, 1, "40.00", 1);
        OrderItem item2 = orderItem(2L, 903L, 11L, 1, "60.00", 0);

        Payment livePayment = new Payment();
        livePayment.setId(503L);
        livePayment.setOrderId(903L);
        livePayment.setAmount(new BigDecimal("100.00"));
        livePayment.setRefundedAmount(new BigDecimal("15.00"));
        livePayment.setStatus("PAID");

        Payment afterDeltaRefund = new Payment();
        afterDeltaRefund.setId(503L);
        afterDeltaRefund.setOrderId(903L);
        afterDeltaRefund.setAmount(new BigDecimal("100.00"));
        afterDeltaRefund.setRefundedAmount(new BigDecimal("40.00"));
        afterDeltaRefund.setStatus("PAID");

        when(orderRepository.findById(903L)).thenReturn(order);
        when(orderItemRepository.findByOrderId(903L)).thenReturn(List.of(item1, item2));
        when(paymentRepository.findLatestPaidByOrderId(903L)).thenReturn(livePayment);
        when(refundService.refundPaidPayment(order, "Partial return delta", null, new BigDecimal("25.00")))
                .thenReturn(afterDeltaRefund);
        when(orderRepository.recordPartialRefund(
                903L, "RETURN_REFUNDING", "RETURNED", "Partial return delta", new BigDecimal("40.00")))
                .thenReturn(1);
        when(productRepository.increaseStock(10L, 1)).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);

        assertTrue(service.completeReturn(903L));

        verify(refundService).refundPaidPayment(order, "Partial return delta", null, new BigDecimal("25.00"));
        verify(orderRepository).recordPartialRefund(
                903L, "RETURN_REFUNDING", "RETURNED", "Partial return delta", new BigDecimal("40.00"));
    }

    // --- #376.9: Preserve RECONCILE_REQUIRED on partial refund retry ---

    @Test
    void retryPartialRefundOnStuckRefundingPaymentPreservesReconcileRequiredForCancelledAndPendingOrders() {
        for (String orderStatus : List.of("CANCELLED", "PENDING_PAYMENT")) {
            PaymentRepository paymentRepository = mock(PaymentRepository.class);
            PaymentChannelConfig channelConfig = mock(PaymentChannelConfig.class);
            RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
            when(channelConfig.findConfigured("OXXO")).thenReturn(Optional.empty());
            when(runtimeConfig.getLong("refund.in-flight-guard-seconds", 120L)).thenReturn(120L);

            Order order = new Order();
            order.setId(910L);
            order.setOrderNo("SO-REC-910");
            order.setStatus(orderStatus);

            Payment stuckRefunding = new Payment();
            stuckRefunding.setId(610L);
            stuckRefunding.setOrderId(910L);
            stuckRefunding.setChannel("OXXO");
            stuckRefunding.setAmount(new BigDecimal("100.00"));
            stuckRefunding.setRefundedAmount(BigDecimal.ZERO);
            stuckRefunding.setStatus("REFUNDING");
            stuckRefunding.setUpdatedAt(LocalDateTime.now().minusMinutes(10));

            Payment updated = new Payment();
            updated.setId(610L);
            updated.setOrderId(910L);
            updated.setAmount(new BigDecimal("100.00"));
            updated.setRefundedAmount(new BigDecimal("30.00"));
            updated.setStatus("RECONCILE_REQUIRED");

            when(paymentRepository.findLatestPaidByOrderId(910L)).thenReturn(null);
            when(paymentRepository.findLatestReconcileRequiredByOrderId(910L)).thenReturn(null);
            when(paymentRepository.findLatestRefundedByOrderId(910L)).thenReturn(null);
            when(paymentRepository.findLatestByOrderId(910L)).thenReturn(stuckRefunding);
            when(paymentRepository.claimExpiredRefundingPayment(eq(610L), any(LocalDateTime.class))).thenReturn(1);
            when(paymentRepository.recordPartialRefund(610L, new BigDecimal("30.00"), "MAN-REF-1", "RECONCILE_REQUIRED"))
                    .thenReturn(1);
            when(paymentRepository.findById(610L)).thenReturn(updated);

            RefundService refundService = new RefundService();
            ReflectionTestUtils.setField(refundService, "paymentRepository", paymentRepository);
            ReflectionTestUtils.setField(refundService, "paymentChannelConfig", channelConfig);
            ReflectionTestUtils.setField(refundService, "runtimeConfig", runtimeConfig);

            Payment result = refundService.refundPaidPayment(order, "Reconcile partial", "MAN-REF-1", new BigDecimal("30.00"));

            assertEquals("RECONCILE_REQUIRED", result.getStatus());
            verify(paymentRepository).recordPartialRefund(610L, new BigDecimal("30.00"), "MAN-REF-1", "RECONCILE_REQUIRED");
            verify(paymentRepository, never()).recordPartialRefund(eq(610L), any(), any(), eq("PAID"));
        }
    }

    @Test
    void concurrentReconcileRequiredClaimRacePreservesReconcileRequiredOnPartialRefund() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = mock(PaymentChannelConfig.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(channelConfig.findConfigured("OXXO")).thenReturn(Optional.empty());
        when(runtimeConfig.getLong("refund.in-flight-guard-seconds", 120L)).thenReturn(120L);

        Order order = new Order();
        order.setId(911L);
        order.setOrderNo("SO-REC-911");
        order.setStatus("COMPLETED");

        Payment reconcilePayment = new Payment();
        reconcilePayment.setId(611L);
        reconcilePayment.setOrderId(911L);
        reconcilePayment.setChannel("OXXO");
        reconcilePayment.setAmount(new BigDecimal("100.00"));
        reconcilePayment.setRefundedAmount(BigDecimal.ZERO);
        reconcilePayment.setStatus("RECONCILE_REQUIRED");

        Payment racedRefunding = new Payment();
        racedRefunding.setId(611L);
        racedRefunding.setOrderId(911L);
        racedRefunding.setChannel("OXXO");
        racedRefunding.setAmount(new BigDecimal("100.00"));
        racedRefunding.setRefundedAmount(BigDecimal.ZERO);
        racedRefunding.setStatus("REFUNDING");
        racedRefunding.setUpdatedAt(LocalDateTime.now().minusMinutes(10));

        Payment finalized = new Payment();
        finalized.setId(611L);
        finalized.setStatus("RECONCILE_REQUIRED");
        finalized.setRefundedAmount(new BigDecimal("25.00"));

        when(paymentRepository.findLatestPaidByOrderId(911L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(911L)).thenReturn(reconcilePayment);
        when(paymentRepository.markRefunding(611L)).thenReturn(0);
        when(paymentRepository.findById(611L)).thenReturn(racedRefunding, racedRefunding, finalized);
        when(paymentRepository.claimExpiredRefundingPayment(eq(611L), any(LocalDateTime.class))).thenReturn(1);
        when(paymentRepository.recordPartialRefund(611L, new BigDecimal("25.00"), "MAN-REF-2", "RECONCILE_REQUIRED"))
                .thenReturn(1);

        RefundService refundService = new RefundService();
        ReflectionTestUtils.setField(refundService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(refundService, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(refundService, "runtimeConfig", runtimeConfig);

        Payment result = refundService.refundPaidPayment(order, "Reconcile partial race", "MAN-REF-2", new BigDecimal("25.00"));

        assertEquals("RECONCILE_REQUIRED", result.getStatus());
        verify(paymentRepository).recordPartialRefund(611L, new BigDecimal("25.00"), "MAN-REF-2", "RECONCILE_REQUIRED");
    }

    // --- #376.2: Guest checkout PUBLIC-only coupon scope ---

    @Test
    void guestCheckoutCouponResolutionEnforcesPublicOnlyScopeAndPreventsEnumeration() {
        CouponRepository couponRepository = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        CouponService couponService = new CouponService(couponRepository, userCouponMapper, null, null, null);

        Coupon privateVip = new Coupon();
        privateVip.setId(701L);
        privateVip.setCode("VIP50");
        privateVip.setScope("PRIVATE");
        privateVip.setStatus("ACTIVE");
        privateVip.setTotalQuantity(100);
        privateVip.setClaimedQuantity(1);

        Coupon privateLoyaltyOos = new Coupon();
        privateLoyaltyOos.setId(702L);
        privateLoyaltyOos.setCode("LOYALTY_USED");
        privateLoyaltyOos.setScope("PRIVATE");
        privateLoyaltyOos.setStatus("ACTIVE");
        privateLoyaltyOos.setTotalQuantity(1);
        privateLoyaltyOos.setClaimedQuantity(1);

        Coupon assigned = new Coupon();
        assigned.setId(703L);
        assigned.setCode("ASSIGNED10");
        assigned.setScope("ASSIGNED");
        assigned.setStatus("ACTIVE");

        Coupon publicPromo = new Coupon();
        publicPromo.setId(704L);
        publicPromo.setName("Public 15");
        publicPromo.setCode("PUBLIC15");
        publicPromo.setScope("PUBLIC");
        publicPromo.setStatus("ACTIVE");
        publicPromo.setTotalQuantity(100);
        publicPromo.setClaimedQuantity(0);

        when(couponRepository.findByCodeIgnoreCase("VIP50")).thenReturn(Optional.of(privateVip));
        when(couponRepository.findByCodeIgnoreCase("LOYALTY_USED")).thenReturn(Optional.of(privateLoyaltyOos));
        when(couponRepository.findByCodeIgnoreCase("ASSIGNED10")).thenReturn(Optional.of(assigned));
        when(couponRepository.findByCodeIgnoreCase("PUBLIC15")).thenReturn(Optional.of(publicPromo));
        when(couponRepository.findByIdForUpdate(704L)).thenReturn(Optional.of(publicPromo));
        when(couponRepository.incrementClaimedQuantity(704L)).thenReturn(1);
        when(userCouponMapper.countByCouponIdAndUserId(704L, 88L)).thenReturn(0);
        when(userCouponMapper.findUnusedByCouponIdAndUserId(704L, 88L)).thenReturn(null);
        when(userCouponMapper.findByCouponIdAndUserId(704L, 88L)).thenReturn(null);

        for (String forbiddenCode : List.of("VIP50", "LOYALTY_USED", "ASSIGNED10")) {
            ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                    () -> couponService.resolveOrRedeemCodeForCheckout(forbiddenCode, 88L, true));
            assertEquals(HttpStatus.NOT_FOUND, ex.getStatus());
            assertEquals("Coupon code not found", ex.getReason());

            ResponseStatusException helperEx = assertThrows(ResponseStatusException.class,
                    () -> couponService.resolveOrRedeemPublicCodeForGuestCheckout(forbiddenCode, 88L));
            assertEquals(HttpStatus.NOT_FOUND, helperEx.getStatus());
            assertEquals("Coupon code not found", helperEx.getReason());
        }
        verify(couponRepository, never()).findByIdForUpdate(701L);
        verify(couponRepository, never()).findByIdForUpdate(702L);
        verify(couponRepository, never()).findByIdForUpdate(703L);

        // PUBLIC coupon succeeds for guest checkout
        UserCoupon redeemed = couponService.resolveOrRedeemPublicCodeForGuestCheckout("PUBLIC15", 88L);
        assertNotNull(redeemed);
        assertEquals(704L, redeemed.getCouponId());
        assertEquals(88L, redeemed.getUserId());

        // End-to-end through OrderService.guestCheckout rejects PRIVATE VIP coupon with 404 before order insert
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        ProductVariantService variantService = new ProductVariantService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getBoolean(anyString(), eq(false))).thenReturn(false);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getBigDecimal(eq("order.free-shipping-threshold"), any())).thenReturn(new BigDecimal("500.00"));
        when(runtimeConfig.getBigDecimal(eq("order.default-shipping-fee"), any())).thenReturn(new BigDecimal("30.00"));

        User guest = new User();
        guest.setId(88L);
        guest.setEmail("guest88@example.com");
        guest.setStatus("GUEST");
        when(userRepository.findByEmail("guest88@example.com")).thenReturn(Optional.of(guest));
        when(userRepository.findById(88L)).thenReturn(Optional.of(guest));

        Product product = new Product();
        product.setId(20L);
        product.setName("Cat Bed");
        product.setPrice(new BigDecimal("100.00"));
        product.setStock(10);
        product.setStatus("ACTIVE");
        when(productRepository.findAllByIdForUpdate(List.of(20L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(20L, 1)).thenReturn(1);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "userRepository", userRepository);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "productVariantService", variantService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        GuestCheckoutItemRequest itemReq = new GuestCheckoutItemRequest();
        itemReq.setProductId(20L);
        itemReq.setQuantity(1);
        GuestCheckoutRequest request = new GuestCheckoutRequest();
        request.setGuestEmail("guest88@example.com");
        request.setGuestName("Guest User");
        request.setGuestPhone("+52 55 1111 2222");
        request.setShippingAddress("Av Reforma 200");
        request.setPaymentMethod("OXXO");
        request.setCouponCode("VIP50");
        request.setItems(List.of(itemReq));

        ResponseStatusException guestEx = assertThrows(ResponseStatusException.class,
                () -> orderService.guestCheckout(request));
        assertEquals(HttpStatus.NOT_FOUND, guestEx.getStatus());
        verify(orderRepository, never()).insert(any(Order.class));
    }

    // --- #376.4 & #376.6: Partially-refunded RETURNED analytics & sargable invoice_requested filter ---

    @Test
    void partiallyRefundedReturnedOrdersIncludedInDashboardAndAnalyticsNetRevenueAndInvoiceFilterIsSargable() throws Exception {
        String orderMapperXml = Files.readString(Path.of("src/main/resources/mapper/OrderMapper.xml"), StandardCharsets.UTF_8);
        assertTrue(orderMapperXml.contains("AND orders.invoice_requested = #{invoiceRequested}"),
                "invoice_requested filter must be sargable for idx_orders_invoice_status_created");
        assertFalse(orderMapperXml.contains("COALESCE(orders.invoice_requested"),
                "COALESCE(orders.invoice_requested, ...) defeats MySQL index usage");

        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:r9_analytics_revenue;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1");
        ds.setUser("sa");

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP TABLE IF EXISTS payments");
            stmt.execute("DROP TABLE IF EXISTS user_coupons");
            stmt.execute("DROP TABLE IF EXISTS order_items");
            stmt.execute("DROP TABLE IF EXISTS orders");
            stmt.execute("DROP TABLE IF EXISTS coupons");
            stmt.execute("DROP TABLE IF EXISTS products");
            stmt.execute("DROP TABLE IF EXISTS categories");
            stmt.execute("DROP TABLE IF EXISTS users");

            stmt.execute("CREATE TABLE users (id BIGINT PRIMARY KEY, username VARCHAR(80), email VARCHAR(120), phone VARCHAR(40), status VARCHAR(20))");
            stmt.execute("CREATE TABLE categories (id BIGINT PRIMARY KEY, name VARCHAR(100))");
            stmt.execute("CREATE TABLE products (id BIGINT PRIMARY KEY, name VARCHAR(200), brand VARCHAR(100), category_id BIGINT, stock INT, price DECIMAL(10,2), status VARCHAR(20))");
            stmt.execute("CREATE TABLE coupons (id BIGINT PRIMARY KEY, name VARCHAR(120), code VARCHAR(64))");
            stmt.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, order_no VARCHAR(32), user_id BIGINT, coupon_id BIGINT NULL, "
                    + "status VARCHAR(30), original_amount DECIMAL(10,2), total_amount DECIMAL(10,2), "
                    + "discount_amount DECIMAL(10,2) DEFAULT 0.00, refunded_amount DECIMAL(10,2) DEFAULT 0.00, "
                    + "payment_method VARCHAR(40), invoice_requested BOOLEAN NOT NULL DEFAULT FALSE, "
                    + "tracking_number VARCHAR(80), shipped_at TIMESTAMP NULL, completed_at TIMESTAMP NULL, "
                    + "return_approved_at TIMESTAMP NULL, return_shipped_at TIMESTAMP NULL, "
                    + "refunded_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL, updated_at TIMESTAMP NOT NULL)");
            stmt.execute("CREATE TABLE order_items (id BIGINT PRIMARY KEY, order_id BIGINT, product_id BIGINT, quantity INT, returned_quantity INT DEFAULT 0, price DECIMAL(10,2))");
            stmt.execute("CREATE TABLE user_coupons (id BIGINT PRIMARY KEY, user_id BIGINT, coupon_id BIGINT, status VARCHAR(20), claimed_at TIMESTAMP NOT NULL)");
            stmt.execute("CREATE TABLE payments (id BIGINT PRIMARY KEY, order_id BIGINT, status VARCHAR(30))");

            stmt.execute("INSERT INTO users VALUES (1, 'alice', 'alice@example.com', '111', 'ACTIVE')");
            stmt.execute("INSERT INTO users VALUES (2, 'bob', 'bob@example.com', '222', 'ACTIVE')");
            stmt.execute("INSERT INTO categories VALUES (1, 'Premium Food')");
            stmt.execute("INSERT INTO products VALUES (10, 'Kibble', 'PawGold', 1, 50, 500.00, 'ACTIVE')");
            stmt.execute("INSERT INTO coupons VALUES (50, 'Promo 50', 'PROMO50')");
            stmt.execute("INSERT INTO user_coupons VALUES (1, 1, 50, 'USED', CURRENT_TIMESTAMP)");

            // Order 1: Partially-refunded RETURNED ($1000 total, $400 refunded -> $600 retained netRevenue!)
            stmt.execute("INSERT INTO orders (id, order_no, user_id, coupon_id, status, original_amount, total_amount, discount_amount, refunded_amount, payment_method, invoice_requested, refunded_at, created_at, updated_at) VALUES "
                    + "(1, 'SO-1', 1, 50, 'RETURNED', 1050.00, 1000.00, 50.00, 400.00, 'STRIPE', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            // Order 2: Completed ($300 total, $0 refunded -> $300 netRevenue, same user 1 -> repeat buyer!)
            stmt.execute("INSERT INTO orders (id, order_no, user_id, coupon_id, status, original_amount, total_amount, discount_amount, refunded_amount, payment_method, invoice_requested, created_at, updated_at) VALUES "
                    + "(2, 'SO-2', 1, NULL, 'COMPLETED', 300.00, 300.00, 0.00, 0.00, 'STRIPE', FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            // Order 3: Fully-refunded RETURNED ($200 total, $200 refunded -> $0 netRevenue, excluded from paidOrders)
            stmt.execute("INSERT INTO orders (id, order_no, user_id, coupon_id, status, original_amount, total_amount, discount_amount, refunded_amount, payment_method, invoice_requested, refunded_at, created_at, updated_at) VALUES "
                    + "(3, 'SO-3', 2, NULL, 'RETURNED', 200.00, 200.00, 0.00, 200.00, 'OXXO', FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            // Order 4: Legacy full RETURNED ($150 total, $0.00 refunded_amount -> $0 netRevenue, $150 refundedAmount, excluded from paidOrders)
            stmt.execute("INSERT INTO orders (id, order_no, user_id, coupon_id, status, original_amount, total_amount, discount_amount, refunded_amount, payment_method, invoice_requested, refunded_at, created_at, updated_at) VALUES "
                    + "(4, 'SO-4', 2, NULL, 'RETURNED', 150.00, 150.00, 0.00, 0.00, 'OXXO', FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");

            stmt.execute("INSERT INTO order_items (id, order_id, product_id, quantity, price) VALUES "
                    + "(1, 1, 10, 2, 500.00), "
                    + "(2, 2, 10, 1, 300.00), "
                    + "(3, 3, 10, 1, 200.00), "
                    + "(4, 4, 10, 1, 150.00)");
        }

        Configuration config = new Configuration(new Environment("test", new JdbcTransactionFactory(), ds));
        for (String mapper : List.of("mapper/OrderMapper.xml", "mapper/AdminAnalyticsMapper.xml")) {
            try (InputStream in = Resources.getResourceAsStream(mapper)) {
                new XMLMapperBuilder(in, config, mapper, config.getSqlFragments()).parse();
            }
        }
        SqlSessionFactory factory = new SqlSessionFactoryBuilder().build(config);

        LocalDateTime start = LocalDate.now().atStartOfDay();
        LocalDateTime endExclusive = start.plusDays(1);

        try (SqlSession session = factory.openSession(true)) {
            OrderRepository orderRepo = session.getMapper(OrderRepository.class);
            AdminAnalyticsRepository analyticsRepo = session.getMapper(AdminAnalyticsRepository.class);

            // OrderMapper checks
            assertEquals(0, new BigDecimal("900.00").compareTo(orderRepo.sumTotalAmount()));
            Map<String, Object> dashStats = orderRepo.dashboardOrderStats(LocalDateTime.now());
            assertEquals(2L, number(dashStats, "paidOrders"));
            assertEquals(0, new BigDecimal("900.00").compareTo(decimal(dashStats, "netRevenue")));
            assertEquals(0, new BigDecimal("750.00").compareTo(decimal(dashStats, "refundedAmount")));

            List<Map<String, Object>> dashTrend = orderRepo.dashboardSalesTrend(start, endExclusive);
            assertEquals(1, dashTrend.size());
            assertEquals(0, new BigDecimal("900.00").compareTo(decimal(dashTrend.get(0), "revenue")));

            List<Map<String, Object>> pmBreakdown = orderRepo.dashboardPaymentMethodBreakdown();
            assertEquals(1, pmBreakdown.size());
            assertEquals("STRIPE", lookup(pmBreakdown.get(0), "paymentMethod"));
            assertEquals(2L, number(pmBreakdown.get(0), "orderCount"));

            // Sargable invoice_requested filter
            assertEquals(1, orderRepo.countAdminOrdersWithInvoiceFilter(null, null, null, Boolean.TRUE));
            assertEquals(3, orderRepo.countAdminOrdersWithInvoiceFilter(null, null, null, Boolean.FALSE));

            // AdminAnalyticsMapper checks
            Map<String, Object> period = analyticsRepo.periodMetrics(start, endExclusive);
            assertEquals(2L, number(period, "paidOrders"));
            assertEquals(0, new BigDecimal("900.00").compareTo(decimal(period, "netRevenue")));
            assertEquals(0, new BigDecimal("750.00").compareTo(decimal(period, "refundedAmount")));

            List<Map<String, Object>> salesTrend = analyticsRepo.salesTrend(start, endExclusive);
            assertEquals(1, salesTrend.size());
            assertEquals(0, new BigDecimal("900.00").compareTo(decimal(salesTrend.get(0), "revenue")));

            List<Map<String, Object>> catBreakdown = analyticsRepo.categoryRevenueBreakdown(start, endExclusive, 10);
            assertEquals(1, catBreakdown.size());
            assertEquals(2L, number(catBreakdown.get(0), "orders"));

            List<Map<String, Object>> brandBreakdown = analyticsRepo.brandRevenueBreakdown(start, endExclusive, 10);
            assertEquals(1, brandBreakdown.size());
            assertEquals(2L, number(brandBreakdown.get(0), "orders"));

            Map<String, Object> repeatStats = analyticsRepo.repeatBuyerStats(start, endExclusive);
            assertEquals(1L, number(repeatStats, "uniqueBuyers"));
            assertEquals(1L, number(repeatStats, "repeatBuyers"));

            List<Map<String, Object>> couponRoi = analyticsRepo.couponRoi(start, endExclusive, 10);
            assertEquals(1, couponRoi.size());
            assertEquals(1L, number(couponRoi.get(0), "redeemed"));
            assertEquals(0, new BigDecimal("600.00").compareTo(decimal(couponRoi.get(0), "netRevenue")));
            assertEquals(0, new BigDecimal("650.00").compareTo(decimal(couponRoi.get(0), "attributedRevenue")));
        }
    }

    // --- #376.5: SavedCartItemService REQUIRES_NEW insert isolation ---

    @Test
    void savedCartItemServiceIsolatesWritesInRequiresNewAndFlushesOutsideOuterTransaction() throws Exception {
        Method saveItemMethod = SavedCartItemService.class.getMethod(
                "saveItem", Long.class, Long.class, Integer.class, String.class);
        Method syncItemsMethod = SavedCartItemService.class.getMethod(
                "syncItems", Long.class, List.class);
        assertNull(saveItemMethod.getAnnotation(Transactional.class),
                "saveItem must not hold an outer @Transactional while catching DataIntegrityViolationException");
        assertNull(syncItemsMethod.getAnnotation(Transactional.class),
                "syncItems must not hold an outer @Transactional while catching DataIntegrityViolationException");

        SavedCartItemRepository savedRepo = mock(SavedCartItemRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        ProductVariantService variantService = mock(ProductVariantService.class);
        CartModule cartModule = mock(CartModule.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("cart.saved.max-items-per-user", 50)).thenReturn(50);
        when(runtimeConfig.getInt("cart.max-quantity-per-line", 99)).thenReturn(99);
        when(runtimeConfig.getInt("cart.selected-specs-max-chars", 2000)).thenReturn(2000);

        List<Integer> propagations = new ArrayList<>();
        List<String> txOutcomes = new ArrayList<>();
        PlatformTransactionManager txManager = new PlatformTransactionManager() {
            @Override
            public TransactionStatus getTransaction(TransactionDefinition definition) {
                propagations.add(definition.getPropagationBehavior());
                return new SimpleTransactionStatus();
            }

            @Override
            public void commit(TransactionStatus status) {
                txOutcomes.add("COMMIT");
            }

            @Override
            public void rollback(TransactionStatus status) {
                txOutcomes.add("ROLLBACK");
            }
        };

        SavedCartItemService service = new SavedCartItemService(
                savedRepo, productRepo, variantService, cartModule, runtimeConfig);
        ReflectionTestUtils.setField(service, "transactionManager", txManager);

        Product product = new Product();
        product.setId(10L);
        product.setName("Bowl");
        product.setStatus("ACTIVE");
        product.setPrice(new BigDecimal("49.00"));
        product.setStock(5);

        SavedCartItem raced = new SavedCartItem();
        raced.setId(77L);
        raced.setUserId(7L);
        raced.setProductId(10L);
        raced.setQuantity(1);
        raced.setSelectedSpecsHash("");

        when(productRepo.findById(10L)).thenReturn(Optional.of(product));
        when(variantService.normalizeSpecs(null)).thenReturn(null);
        when(variantService.resolvePrice(product, null)).thenReturn(new BigDecimal("49.00"));
        when(variantService.resolveStock(product, null)).thenReturn(5);
        when(savedRepo.findByUserIdAndProductIdAndSelectedSpecsHash(7L, 10L, ""))
                .thenReturn(Optional.empty(), Optional.of(raced));
        when(savedRepo.countByUserId(7L)).thenReturn(0L);
        when(savedRepo.save(any(SavedCartItem.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate"))
                .thenAnswer(inv -> inv.getArgument(0));

        SavedCartItemResponse saved = service.saveItem(7L, 10L, 2, null);

        assertEquals(3, saved.getQuantity());
        assertEquals(List.of(TransactionDefinition.PROPAGATION_REQUIRES_NEW, TransactionDefinition.PROPAGATION_REQUIRES_NEW), propagations);
        assertEquals(List.of("ROLLBACK", "COMMIT"), txOutcomes);
        verify(savedRepo, times(1)).flush();

        // Now verify syncItems also isolates each insert in REQUIRES_NEW and continues cleanly after duplicate race
        propagations.clear();
        txOutcomes.clear();
        Product p2 = new Product();
        p2.setId(11L);
        p2.setName("Toy");
        p2.setStatus("ACTIVE");
        p2.setPrice(new BigDecimal("25.00"));
        p2.setStock(8);
        when(productRepo.findAllById(anyCollection())).thenReturn(List.of(product, p2));
        when(savedRepo.findByUserIdOrderByUpdatedAtDescIdDesc(7L)).thenReturn(List.of(), List.of());
        when(savedRepo.save(any(SavedCartItem.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate"))
                .thenAnswer(inv -> inv.getArgument(0));

        SavedCartItemService.SavedItemInput in1 = new SavedCartItemService.SavedItemInput();
        in1.setProductId(10L);
        in1.setQuantity(1);
        SavedCartItemService.SavedItemInput in2 = new SavedCartItemService.SavedItemInput();
        in2.setProductId(11L);
        in2.setQuantity(2);

        service.syncItems(7L, List.of(in1, in2));

        assertEquals(List.of(TransactionDefinition.PROPAGATION_REQUIRES_NEW, TransactionDefinition.PROPAGATION_REQUIRES_NEW), propagations);
        assertEquals(List.of("ROLLBACK", "COMMIT"), txOutcomes);
    }

    // --- #376.8: StockAlertService public & positive-stock guard ---

    @Test
    void notifyRestockedProductsSkipsInactiveZeroStockAndMissingProductsBeforeClaimingAlerts() {
        StockAlertRepository alertRepo = mock(StockAlertRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        NotificationMapper notificationMapper = mock(NotificationMapper.class);
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);

        StockAlertService service = new StockAlertService(
                alertRepo, productRepo, userRepo, notificationMapper, emailService, null);

        Product activeInStock = new Product();
        activeInStock.setId(10L);
        activeInStock.setName("Active Bowl");
        activeInStock.setStatus("ACTIVE");
        activeInStock.setStock(5);

        Product inactiveInStock = new Product();
        inactiveInStock.setId(11L);
        inactiveInStock.setName("Hidden Bowl");
        inactiveInStock.setStatus("INACTIVE");
        inactiveInStock.setStock(5);

        Product activeZeroStock = new Product();
        activeZeroStock.setId(12L);
        activeZeroStock.setName("Still OOS");
        activeZeroStock.setStatus("ACTIVE");
        activeZeroStock.setStock(0);

        StockAlert eligibleAlert = new StockAlert();
        eligibleAlert.setId(301L);
        eligibleAlert.setUserId(5L);
        eligibleAlert.setProductId(10L);
        eligibleAlert.setEmail("buyer@example.com");
        eligibleAlert.setStatus(StockAlert.STATUS_ACTIVE);

        User activeUser = new User();
        activeUser.setId(5L);
        activeUser.setEmail("buyer@example.com");
        activeUser.setStatus("ACTIVE");

        when(productRepo.findAllById(List.of(10L, 11L, 12L, 13L)))
                .thenReturn(List.of(activeInStock, inactiveInStock, activeZeroStock));
        when(alertRepo.findByProductIdInAndStatus(List.of(10L), StockAlert.STATUS_ACTIVE))
                .thenReturn(List.of(eligibleAlert));
        when(alertRepo.markNotifiedIfActive(eq(301L), any(LocalDateTime.class))).thenReturn(1);
        when(userRepo.findAllById(anyCollection())).thenReturn(List.of(activeUser));

        int notified = service.notifyRestockedProducts(List.of(10L, 11L, 12L, 13L));

        assertEquals(1, notified);
        verify(alertRepo).findByProductIdInAndStatus(List.of(10L), StockAlert.STATUS_ACTIVE);
        verify(emailService).trySendBackInStockEmail("buyer@example.com", "Active Bowl", 10L);

        // When all candidate products are inactive or out of stock, do not query or claim any stock alerts
        StockAlertRepository alertRepo2 = mock(StockAlertRepository.class);
        ProductRepository productRepo2 = mock(ProductRepository.class);
        when(productRepo2.findAllById(List.of(11L, 12L))).thenReturn(List.of(inactiveInStock, activeZeroStock));
        StockAlertService service2 = new StockAlertService(
                alertRepo2, productRepo2, userRepo, notificationMapper, emailService, null);

        assertEquals(0, service2.notifyRestockedProducts(List.of(11L, 12L)));
        verifyNoInteractions(alertRepo2);
    }

    private static OrderItem orderItem(Long id, Long orderId, Long productId, int qty, String price, int returnedQty) {
        OrderItem item = new OrderItem();
        item.setId(id);
        item.setOrderId(orderId);
        item.setProductId(productId);
        item.setQuantity(qty);
        item.setPrice(new BigDecimal(price));
        item.setReturnedQuantity(returnedQty);
        return item;
    }

    private static long number(Map<String, Object> row, String key) {
        return ((Number) lookup(row, key)).longValue();
    }

    private static BigDecimal decimal(Map<String, Object> row, String key) {
        Object val = lookup(row, key);
        if (val instanceof BigDecimal) {
            return ((BigDecimal) val).setScale(2);
        }
        return new BigDecimal(String.valueOf(val)).setScale(2);
    }

    private static Object lookup(Map<String, Object> row, String key) {
        Object val = row.get(key);
        if (val == null) {
            val = row.get(key.toLowerCase());
        }
        if (val == null) {
            val = row.get(key.toUpperCase());
        }
        return val;
    }
}
