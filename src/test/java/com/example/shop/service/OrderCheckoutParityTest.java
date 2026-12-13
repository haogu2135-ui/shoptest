package com.example.shop.service;

import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.CouponQuoteRequest;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.GuestCheckoutItemRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.OrderItemCustomerResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.Product;
import com.example.shop.entity.User;
import com.example.shop.entity.UserCoupon;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OrderCheckoutParityTest {
    private OrderRepository orderRepository;
    private OrderItemRepository orderItemRepository;
    private CartItemMapper cartItemMapper;
    private ProductRepository productRepository;
    private UserRepository userRepository;
    private CouponRepository couponRepository;
    private UserCouponMapper userCouponMapper;
    private RuntimeConfigService runtimeConfig;
    private PaymentChannelAvailabilityService availabilityService;
    private CouponService couponService;
    private OrderService orderService;

    @BeforeEach
    void setUp() {
        orderRepository = mock(OrderRepository.class);
        orderItemRepository = mock(OrderItemRepository.class);
        cartItemMapper = mock(CartItemMapper.class);
        productRepository = mock(ProductRepository.class);
        userRepository = mock(UserRepository.class);
        couponRepository = mock(CouponRepository.class);
        userCouponMapper = mock(UserCouponMapper.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        availabilityService = mock(PaymentChannelAvailabilityService.class);

        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(invocation -> invocation.getArgument(1));
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(new BigDecimal("9999.00"));
        when(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00")))
                .thenReturn(new BigDecimal("30.00"));

        couponService = new CouponService(
                couponRepository,
                userCouponMapper,
                mock(UserMapper.class),
                mock(PetBirthdayCouponService.class),
                runtimeConfig
        );

        orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "cartItemMapper", cartItemMapper);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "userRepository", userRepository);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(orderService, "paymentChannelAvailabilityService", availabilityService);
        ReflectionTestUtils.setField(orderService, "productVariantService", new ProductVariantService());

        doAnswer(invocation -> {
            Order order = invocation.getArgument(0);
            order.setId(42L);
            return 1;
        }).when(orderRepository).insert(any(Order.class));
    }

    @Test
    void memberRejectsChangedShippingBeforeInsertingOrderOrRemovingCart() {
        Product product = simpleProduct(3L, new BigDecimal("100.00"), null);
        CartItem line = cartItem(1L, 7L, 3L, 1, null);
        when(cartItemMapper.findByIds(List.of(1L))).thenReturn(List.of(line));
        when(cartItemMapper.findByIdsForUpdate(List.of(1L))).thenReturn(List.of(line));
        when(productRepository.findAllByIdForUpdate(List.of(3L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(3L, 1)).thenReturn(1);
        CheckoutRequest request = checkoutRequest(7L, List.of(1L));
        request.setExpectedTotalAmount(new BigDecimal("100.00"));
        CheckoutTotalChangedException conflict = assertThrows(CheckoutTotalChangedException.class,
                () -> orderService.checkout(request));
        assertEquals(new BigDecimal("130.00"), conflict.getCurrentTotalAmount());
        verify(orderRepository, never()).insert(any());
        verify(cartItemMapper, never()).deleteByIds(any());
    }

    @Test
    void guestDiscountChangeRollsBackStockOrderAndCouponBeforeRetry() {
        org.h2.jdbcx.JdbcDataSource db = new org.h2.jdbcx.JdbcDataSource();
        db.setURL("jdbc:h2:mem:quote_rollback;MODE=MySQL;DB_CLOSE_DELAY=-1");
        var jdbc = new org.springframework.jdbc.core.JdbcTemplate(db);
        jdbc.execute("CREATE TABLE checkout_effects (effect VARCHAR(30))");
        var proxy = new org.springframework.aop.framework.ProxyFactory(orderService);
        proxy.setProxyTargetClass(true);
        var tx = new org.springframework.transaction.interceptor.TransactionInterceptor();
        tx.setTransactionManager(new org.springframework.jdbc.datasource.DataSourceTransactionManager(db));
        tx.setTransactionAttributeSource(new org.springframework.transaction.annotation.AnnotationTransactionAttributeSource());
        proxy.addAdvice(tx);
        OrderService transactional = (OrderService) proxy.getProxy();
        User guest = new User();
        guest.setId(99L);
        guest.setEmail("guest@example.com");
        guest.setStatus("GUEST");
        when(userRepository.findByEmail(guest.getEmail())).thenReturn(Optional.of(guest));
        when(productRepository.findAllByIdForUpdate(List.of(3L))).thenAnswer(inv ->
                List.of(simpleProduct(3L, new BigDecimal("100.00"), null)));
        when(productRepository.decreaseStock(3L, 1)).thenAnswer(inv -> jdbc.update("INSERT INTO checkout_effects VALUES ('stock')"));
        doAnswer(inv -> {
            ((Order) inv.getArgument(0)).setId(42L);
            return jdbc.update("INSERT INTO checkout_effects VALUES ('order')");
        }).when(orderRepository).insert(any(Order.class));
        CouponService coupons = mock(CouponService.class);
        ReflectionTestUtils.setField(orderService, "couponService", coupons);
        when(coupons.resolveOrRedeemCodeForCheckout("SAVE", 99L, true))
                .thenReturn(activeFullReductionCoupon(6L, 5L, BigDecimal.TEN));
        when(coupons.useCoupon(any(), any(), any(), any(), any(), any())).thenAnswer(inv -> {
            jdbc.update("INSERT INTO checkout_effects VALUES ('coupon')");
            return new CouponService.AppliedCoupon(6L, 5L, "SAVE", BigDecimal.TEN);
        });
        GuestCheckoutItemRequest item = new GuestCheckoutItemRequest();
        item.setProductId(3L);
        item.setQuantity(1);
        GuestCheckoutRequest request = new GuestCheckoutRequest();
        request.setGuestEmail(guest.getEmail());
        request.setGuestName("Guest Shopper");
        request.setGuestPhone("5550102020");
        request.setShippingAddress("100 Commerce St");
        request.setPaymentMethod("STRIPE");
        request.setItems(List.of(item));
        request.setCouponCode("SAVE");
        request.setExpectedTotalAmount(BigDecimal.ZERO);
        CheckoutTotalChangedException conflict = assertThrows(CheckoutTotalChangedException.class,
                () -> transactional.guestCheckout(request));
        assertEquals(new BigDecimal("120.00"), conflict.getCurrentTotalAmount());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM checkout_effects", Integer.class));
        verify(orderItemRepository, never()).insertBatch(any());
        request.setExpectedTotalAmount(new BigDecimal("120"));
        assertEquals(new BigDecimal("120.00"), transactional.guestCheckout(request).getTotalAmount());
        assertEquals(3, jdbc.queryForObject("SELECT COUNT(DISTINCT effect) FROM checkout_effects", Integer.class));
        jdbc.execute("DROP TABLE checkout_effects");
    }

    @Test
    void quoteAndCheckoutRespectCouponOptOutWhileKeepingLegacyDefaultAutoSelect() {
        Product product = simpleProduct(3L, new BigDecimal("100.00"), "https://cdn.example.com/parent.jpg");
        CartItem cartItem = cartItem(1L, 7L, 3L, 1, null);
        UserCoupon availableCoupon = activeFullReductionCoupon(6L, 5L, new BigDecimal("15.00"));

        when(cartItemMapper.findByIds(List.of(1L))).thenReturn(List.of(cartItem));
        when(cartItemMapper.findByIdsForUpdate(List.of(1L))).thenReturn(List.of(cartItem));
        when(productRepository.findAllById(List.of(3L))).thenReturn(List.of(product));
        when(productRepository.findAllByIdForUpdate(List.of(3L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(3L, 1)).thenReturn(1);
        when(userCouponMapper.findUnusedByUserIdLimited(7L, 100)).thenReturn(List.of(availableCoupon));
        when(userCouponMapper.findByIdAndUserId(6L, 7L)).thenReturn(availableCoupon);
        when(userCouponMapper.markUsed(6L, 42L)).thenReturn(1);
        when(couponRepository.incrementUsedCount(5L)).thenReturn(1);

        CouponQuoteRequest optOutQuoteRequest = new CouponQuoteRequest();
        optOutQuoteRequest.setUserId(7L);
        optOutQuoteRequest.setCartItemIds(List.of(1L));
        optOutQuoteRequest.setUserCouponId(null);
        optOutQuoteRequest.setAutoSelectCoupon(false);

        CouponQuoteResponse optOutQuote = orderService.quoteCheckout(optOutQuoteRequest);
        assertNull(optOutQuote.getSelectedUserCouponId());
        assertEquals(0, optOutQuote.getDiscountAmount().compareTo(BigDecimal.ZERO));
        assertEquals(1, optOutQuote.getAvailableCoupons().size());
        assertEquals(new BigDecimal("130.00"), optOutQuote.getPayableAmount());

        CheckoutRequest optOutCheckout = checkoutRequest(7L, List.of(1L));
        optOutCheckout.setUserCouponId(null);
        optOutCheckout.setAutoSelectCoupon(false);

        Order optOutOrder = orderService.checkout(optOutCheckout);
        assertNull(optOutOrder.getUserCouponId());
        assertEquals(new BigDecimal("0.00"), optOutOrder.getDiscountAmount());
        assertEquals(new BigDecimal("130.00"), optOutOrder.getTotalAmount());
        verify(userCouponMapper, never()).markUsed(any(), any());

        CheckoutRequest legacyDefaultCheckout = checkoutRequest(7L, List.of(1L));
        legacyDefaultCheckout.setUserCouponId(null);
        legacyDefaultCheckout.setAutoSelectCoupon(null);

        Order defaultOrder = orderService.checkout(legacyDefaultCheckout);
        assertEquals(6L, defaultOrder.getUserCouponId());
        assertEquals(new BigDecimal("15.00"), defaultOrder.getDiscountAmount());
        assertEquals(new BigDecimal("115.00"), defaultOrder.getTotalAmount());
        verify(userCouponMapper).markUsed(6L, 42L);
    }

    @Test
    void checkoutAndGuestCheckoutSnapshotLocalizedNamesAndVariantImages() {
        Product product = variantProduct(10L, "https://cdn.example.com/parent.jpg");
        String longName = "A".repeat(199) + "\uD840\uDC00";
        product.setSpecificationsMap(Map.of("options.Color", "Red,Blue", "i18n.es.name", longName + "extra"));
        CartItem redItem = cartItem(11L, 7L, 10L, 1, "{\"Color\":\"Red\"}");
        CartItem blueItem = cartItem(12L, 7L, 10L, 1, "{\"Color\":\"Blue\"}");

        when(cartItemMapper.findByIds(List.of(11L, 12L))).thenReturn(List.of(redItem, blueItem));
        when(cartItemMapper.findByIdsForUpdate(List.of(11L, 12L))).thenReturn(List.of(redItem, blueItem));
        when(productRepository.findAllByIdForUpdate(List.of(10L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(10L, 1)).thenReturn(1);
        when(userCouponMapper.findUnusedByUserIdLimited(7L, 100)).thenReturn(List.of());

        CheckoutRequest checkoutRequest = checkoutRequest(7L, List.of(11L, 12L));
        var previousLocale = LocaleContextHolder.getLocaleContext();
        try {
            LocaleContextHolder.setLocale(Locale.forLanguageTag("es-MX"));
            orderService.checkout(checkoutRequest);
        } finally {
            LocaleContextHolder.setLocaleContext(previousLocale);
        }

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<OrderItem>> memberItemsCaptor = ArgumentCaptor.forClass(List.class);
        verify(orderItemRepository).insertBatch(memberItemsCaptor.capture());
        List<OrderItem> memberOrderItems = memberItemsCaptor.getValue();
        assertEquals(longName, memberOrderItems.get(0).getProductNameSnapshot());
        assertEquals("https://cdn.example.com/red-variant.jpg", memberOrderItems.get(0).getImageUrlSnapshot());
        assertEquals("https://cdn.example.com/parent.jpg", memberOrderItems.get(1).getImageUrlSnapshot());

        User guest = new User();
        guest.setId(99L);
        guest.setEmail("guest@example.com");
        guest.setStatus("GUEST");
        when(userRepository.findByEmail("guest@example.com")).thenReturn(Optional.of(guest));
        Product guestProduct = variantProduct(10L, "https://cdn.example.com/parent.jpg");
        guestProduct.setSpecificationsMap(Map.of("options.Color", "Red,Blue", "i18n.zh.name", "\u80f8\u80cc\u5e26"));
        when(productRepository.findAllByIdForUpdate(List.of(10L))).thenReturn(List.of(guestProduct));

        GuestCheckoutItemRequest guestRed = new GuestCheckoutItemRequest();
        guestRed.setProductId(10L);
        guestRed.setQuantity(1);
        guestRed.setSelectedSpecs("{\"Color\":\"Red\"}");
        GuestCheckoutItemRequest guestBlue = new GuestCheckoutItemRequest();
        guestBlue.setProductId(10L);
        guestBlue.setQuantity(1);
        guestBlue.setSelectedSpecs("{\"Color\":\"Blue\"}");

        GuestCheckoutRequest guestRequest = new GuestCheckoutRequest();
        guestRequest.setGuestEmail("guest@example.com");
        guestRequest.setGuestName("Guest Shopper");
        guestRequest.setGuestPhone("+1 555 010 2020");
        guestRequest.setShippingAddress("100 Pet Commerce St");
        guestRequest.setPaymentMethod("STRIPE");
        guestRequest.setItems(List.of(guestRed, guestBlue));

        try {
            LocaleContextHolder.setLocale(Locale.SIMPLIFIED_CHINESE);
            orderService.guestCheckout(guestRequest);
        } finally {
            LocaleContextHolder.setLocaleContext(previousLocale);
        }

        verify(orderItemRepository, org.mockito.Mockito.times(2)).insertBatch(memberItemsCaptor.capture());
        List<OrderItem> guestOrderItems = memberItemsCaptor.getValue();
        OrderItem saved = guestOrderItems.get(0);
        saved.setProductName("Renamed harness");
        assertEquals("\u80f8\u80cc\u5e26", OrderItemCustomerResponse.from(saved).getProductName());
        saved.setProductNameSnapshot(null);
        assertEquals("Renamed harness", OrderItemCustomerResponse.from(saved).getProductName());
        assertEquals("https://cdn.example.com/red-variant.jpg", guestOrderItems.get(0).getImageUrlSnapshot());
        assertEquals("https://cdn.example.com/parent.jpg", guestOrderItems.get(1).getImageUrlSnapshot());
    }

    @Test
    void publicConfigCartAndCheckoutAgreeWhenGlobalShippingPromotionIsDisabled() {
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(new BigDecimal("-0.001"));
        Product product = simpleProduct(3L, new BigDecimal("1100.00"), null);
        CartItem item = cartItem(1L, 7L, 3L, 1, null);
        when(cartItemMapper.findByUserIdLimited(7L, 200)).thenReturn(List.of(item));
        when(cartItemMapper.findByIds(List.of(1L))).thenReturn(List.of(item));
        when(productRepository.findAllById(any())).thenReturn(List.of(product));
        var config = new com.example.shop.controller.AppConfigController(runtimeConfig,
                new com.example.shop.config.MailAccountProperties());
        var cart = new CartService(cartItemMapper, productRepository, new ProductVariantService(), runtimeConfig);
        CouponQuoteRequest request = new CouponQuoteRequest();
        request.setUserId(7L);
        request.setCartItemIds(List.of(1L));
        var summary = cart.getCartSummary(7L);
        assertEquals(1, summary.getInStockLineCount());
        assertEquals(new BigDecimal("-1.00"), config.config().getFreeShippingThreshold());
        assertEquals(config.config().getFreeShippingThreshold(), summary.getFreeShippingThreshold());
        assertEquals(false, summary.isFreeShippingQualified());
        assertEquals(new BigDecimal("0.00"), summary.getAmountToFreeShipping());
        assertEquals(new BigDecimal("30.00"), orderService.quoteCheckout(request).getShippingFee());
        product.setFreeShipping(true);
        assertEquals(true, cart.getCartSummary(7L).isFreeShippingQualified());
        assertEquals(0, orderService.quoteCheckout(request).getShippingFee().signum());
        product.setFreeShipping(false);
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00"))).thenReturn(BigDecimal.ZERO);
        assertEquals(0, config.config().getFreeShippingThreshold().signum());
        assertEquals(true, cart.getCartSummary(7L).isFreeShippingQualified());
        assertEquals(0, orderService.quoteCheckout(request).getShippingFee().signum());
    }

    @Test
    void zeroFreeShippingThresholdWaivesShippingWhileNegativeDisablesThreshold() {
        Product product = simpleProduct(3L, new BigDecimal("50.00"), "https://cdn.example.com/parent.jpg");
        CartItem cartItem = cartItem(1L, 7L, 3L, 1, null);
        when(cartItemMapper.findByIds(List.of(1L))).thenReturn(List.of(cartItem));
        when(productRepository.findAllById(List.of(3L))).thenReturn(List.of(product));
        when(userCouponMapper.findUnusedByUserIdLimited(7L, 100)).thenReturn(List.of());

        CouponQuoteRequest quoteRequest = new CouponQuoteRequest();
        quoteRequest.setUserId(7L);
        quoteRequest.setCartItemIds(List.of(1L));

        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(BigDecimal.ZERO);
        CouponQuoteResponse freeQuote = orderService.quoteCheckout(quoteRequest);
        assertEquals(0, freeQuote.getShippingFee().compareTo(BigDecimal.ZERO));
        assertEquals(new BigDecimal("50.00"), freeQuote.getPayableAmount());

        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(new BigDecimal("-1.00"));
        CouponQuoteResponse paidQuote = orderService.quoteCheckout(quoteRequest);
        assertEquals(new BigDecimal("30.00"), paidQuote.getShippingFee());
        assertEquals(new BigDecimal("80.00"), paidQuote.getPayableAmount());
    }

    @Test
    void getOrderByOrderNoForUserEnforcesOwnership() {
        Order ownedOrder = new Order();
        ownedOrder.setId(55L);
        ownedOrder.setUserId(7L);
        ownedOrder.setOrderNo("ORD-2026-0001");
        when(orderRepository.findByOrderNo("ORD-2026-0001")).thenReturn(ownedOrder);

        Order found = orderService.getOrderByOrderNoForUser(7L, " ORD-2026-0001 ");
        assertNotNull(found);
        assertEquals(55L, found.getId());

        assertNull(orderService.getOrderByOrderNoForUser(8L, "ORD-2026-0001"));
        assertNull(orderService.getOrderByOrderNoForUser(7L, "   "));
    }

    @Test
    void reconciliationRefundNeverDoubleRestocksCancelledOrderEvenWhenRestockRequested() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);
        SeckillService seckillService = mock(SeckillService.class);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "seckillService", seckillService);

        Order cancelledOrder = new Order();
        cancelledOrder.setId(42L);
        cancelledOrder.setOrderNo("SO202611250042");
        cancelledOrder.setStatus("CANCELLED");

        Payment reconcilePayment = new Payment();
        reconcilePayment.setId(9L);
        reconcilePayment.setOrderId(42L);
        reconcilePayment.setStatus("RECONCILE_REQUIRED");

        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setStatus("REFUNDED");

        when(orderRepository.findByIdForUpdate(42L)).thenReturn(cancelledOrder);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(42L)).thenReturn(reconcilePayment);
        when(orderRepository.markRefunded(42L, "CANCELLED", "late webhook")).thenReturn(1);
        when(refundService.refundPaidPayment(cancelledOrder, "late webhook", "REF-1")).thenReturn(refundedPayment);

        assertFalse(orderService.shouldRestockRefund(cancelledOrder, true));
        Payment result = orderService.refundOrder(42L, "late webhook", true, "REF-1");

        assertEquals("REFUNDED", result.getStatus());
        verify(orderRepository).findByIdForUpdate(42L);
        verify(orderItemRepository, never()).findByOrderId(42L);
        verify(seckillService, never()).releaseClaimForOrder(any());
    }

    @Test
    void reconciliationRefundOnPendingPaymentAutoRestocksAndReleasesSeckillClaim() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);
        SeckillService seckillService = mock(SeckillService.class);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "seckillService", seckillService);

        Order pendingOrder = new Order();
        pendingOrder.setId(43L);
        pendingOrder.setOrderNo("SO202611250043");
        pendingOrder.setStatus("PENDING_PAYMENT");

        OrderItem item = new OrderItem();
        item.setProductId(3L);
        item.setQuantity(2);

        Payment reconcilePayment = new Payment();
        reconcilePayment.setId(10L);
        reconcilePayment.setOrderId(43L);
        reconcilePayment.setStatus("RECONCILE_REQUIRED");

        Payment refundedPayment = new Payment();
        refundedPayment.setId(10L);
        refundedPayment.setOrderId(43L);
        refundedPayment.setStatus("REFUNDED");

        when(orderRepository.findByIdForUpdate(43L)).thenReturn(pendingOrder);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(43L)).thenReturn(reconcilePayment);
        when(orderRepository.markRefunded(43L, "PENDING_PAYMENT", "reconcile unpaid")).thenReturn(1);
        when(refundService.refundPaidPayment(pendingOrder, "reconcile unpaid", "REF-2")).thenReturn(refundedPayment);
        when(orderItemRepository.findByOrderId(43L)).thenReturn(List.of(item));
        when(productRepository.increaseStock(3L, 2)).thenReturn(1);

        assertTrue(orderService.shouldRestockRefund(pendingOrder, false));
        Payment result = orderService.refundOrder(43L, "reconcile unpaid", false, "REF-2");

        assertEquals("REFUNDED", result.getStatus());
        verify(orderRepository).findByIdForUpdate(43L);
        verify(orderItemRepository).findByOrderId(43L);
        verify(productRepository).increaseStock(3L, 2);
        verify(seckillService).releaseClaimForOrder(43L);
    }

    @Test
    void completeReturnLocksOrderRowForUpdate() {
        RefundService refundService = mock(RefundService.class);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);

        Order returning = new Order();
        returning.setId(44L);
        returning.setOrderNo("SO202611250044");
        returning.setStatus("RETURN_SHIPPED");
        returning.setReturnReason("damaged");

        when(orderRepository.findByIdForUpdate(44L)).thenReturn(returning);
        when(orderRepository.markReturnRefundingIfCurrent(44L, "RETURN_SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(orderRepository.completeReturnAndRefundIfCurrent(44L, "RETURN_REFUNDING")).thenReturn(1);
        when(orderItemRepository.findByOrderId(44L)).thenReturn(List.of());

        assertTrue(orderService.completeReturn(44L));
        verify(orderRepository).findByIdForUpdate(44L);
    }

    @Test
    void orderPaginationPreventsIntegerOffsetOverflow() {
        when(orderRepository.findByUserIdPage(7L, Integer.MAX_VALUE, 50)).thenReturn(List.of());
        when(orderRepository.searchAdminOrders(null, null, null, Integer.MAX_VALUE, 50)).thenReturn(List.of());

        orderService.getOrdersByUserId(7L, Integer.MAX_VALUE, 50);
        orderService.searchAdminOrders(null, null, null, Integer.MAX_VALUE, 50);

        verify(orderRepository).findByUserIdPage(7L, Integer.MAX_VALUE, 50);
        verify(orderRepository).searchAdminOrders(null, null, null, Integer.MAX_VALUE, 50);
    }

    private Product simpleProduct(Long id, BigDecimal price, String imageUrl) {
        Product product = new Product();
        product.setId(id);
        product.setName("Harness");
        product.setPrice(price);
        product.setStock(20);
        product.setStatus("ACTIVE");
        product.setFreeShipping(false);
        product.setImageUrl(imageUrl);
        return product;
    }

    private Product variantProduct(Long id, String parentImageUrl) {
        Product product = simpleProduct(id, new BigDecimal("40.00"), parentImageUrl);
        product.setSpecificationsMap(Map.of("options.Color", "Red,Blue"));
        product.setVariantsList(List.of(
                Map.of(
                        "sku", "SKU-RED",
                        "price", "42.00",
                        "stock", 10,
                        "imageUrl", " https://cdn.example.com/red-variant.jpg ",
                        "options", Map.of("Color", "Red")
                ),
                Map.of(
                        "sku", "SKU-BLUE",
                        "price", "40.00",
                        "stock", 10,
                        "imageUrl", "   ",
                        "options", Map.of("Color", "Blue")
                )
        ));
        return product;
    }

    private CartItem cartItem(Long id, Long userId, Long productId, int quantity, String selectedSpecs) {
        CartItem item = new CartItem();
        item.setId(id);
        item.setUserId(userId);
        item.setProductId(productId);
        item.setQuantity(quantity);
        item.setPrice(new BigDecimal("100.00"));
        item.setSelectedSpecs(selectedSpecs);
        return item;
    }

    private UserCoupon activeFullReductionCoupon(Long userCouponId, Long couponId, BigDecimal reduction) {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(userCouponId);
        coupon.setCouponId(couponId);
        coupon.setCouponName("Spring Save");
        coupon.setStatus("UNUSED");
        coupon.setCouponStatus("ACTIVE");
        coupon.setCouponType("FULL_REDUCTION");
        coupon.setThresholdAmount(new BigDecimal("50.00"));
        coupon.setReductionAmount(reduction);
        return coupon;
    }

    private CheckoutRequest checkoutRequest(Long userId, List<Long> cartItemIds) {
        CheckoutRequest request = new CheckoutRequest();
        request.setUserId(userId);
        request.setCartItemIds(cartItemIds);
        request.setShippingAddress("100 Pet Commerce St");
        request.setRecipientName("Mia Chen");
        request.setRecipientPhone("+1 555 010 2020");
        request.setPaymentMethod("STRIPE");
        return request;
    }

    @Test
    void authenticatedQuoteAndCheckoutSupportDirectCouponCode() {
        User user = new User();
        user.setId(7L);
        user.setUsername("mia");
        user.setStatus("ACTIVE");
        when(userRepository.findById(7L)).thenReturn(Optional.of(user));

        Product itemProduct = simpleProduct(50L, new BigDecimal("100.00"), "https://cdn.example.com/p.jpg");
        CartItem cartItem = cartItem(1L, 7L, 50L, 1, null);
        when(cartItemMapper.findByIds(List.of(1L))).thenReturn(List.of(cartItem));
        when(cartItemMapper.findByIdsForUpdate(List.of(1L))).thenReturn(List.of(cartItem));
        when(productRepository.findAllById(List.of(50L))).thenReturn(List.of(itemProduct));
        when(productRepository.findAllByIdForUpdate(List.of(50L))).thenReturn(List.of(itemProduct));
        when(productRepository.decreaseStock(50L, 1)).thenReturn(1);

        Coupon promoCoupon = new Coupon();
        promoCoupon.setId(88L);
        promoCoupon.setName("SAVE20 Code");
        promoCoupon.setCode("SAVE20");
        promoCoupon.setScope("PUBLIC");
        promoCoupon.setStatus("ACTIVE");
        promoCoupon.setCouponType("FULL_REDUCTION");
        promoCoupon.setThresholdAmount(new BigDecimal("50.00"));
        promoCoupon.setReductionAmount(new BigDecimal("20.00"));
        promoCoupon.setTotalQuantity(100);
        promoCoupon.setClaimedQuantity(0);
        promoCoupon.setMaxClaimsPerUser(1);

        when(couponRepository.findByCodeIgnoreCase("SAVE20")).thenReturn(Optional.of(promoCoupon));
        when(userCouponMapper.findUnusedByCouponIdAndUserId(88L, 7L)).thenReturn(null);
        when(userCouponMapper.countByCouponIdAndUserId(88L, 7L)).thenReturn(0);
        when(userCouponMapper.findUnusedByUserIdLimited(7L, 100)).thenReturn(List.of());

        CouponQuoteRequest quoteReq = new CouponQuoteRequest();
        quoteReq.setUserId(7L);
        quoteReq.setCartItemIds(List.of(1L));
        quoteReq.setCouponCode(" save20 ");

        CouponQuoteResponse quoteResp = orderService.quoteCheckout(quoteReq);
        assertEquals("SAVE20", quoteResp.getAppliedCouponCode());
        assertEquals("SAVE20 Code", quoteResp.getAppliedCouponName());
        assertEquals(0, new BigDecimal("20.00").compareTo(quoteResp.getDiscountAmount()));

        UserCoupon claimedCoupon = activeFullReductionCoupon(901L, 88L, new BigDecimal("20.00"));
        when(userCouponMapper.findUnusedByCouponIdAndUserId(88L, 7L)).thenReturn(claimedCoupon);
        when(userCouponMapper.findByIdAndUserId(901L, 7L)).thenReturn(claimedCoupon);
        when(userCouponMapper.markUsed(901L, 42L)).thenReturn(1);
        when(couponRepository.incrementUsedCount(88L)).thenReturn(1);

        CheckoutRequest checkoutReq = checkoutRequest(7L, List.of(1L));
        checkoutReq.setCouponCode("SAVE20");
        checkoutReq.setExpectedTotalAmount(new BigDecimal("110"));
        Order created = orderService.checkout(checkoutReq);

        assertEquals(901L, created.getUserCouponId());
        assertEquals(0, new BigDecimal("20.00").compareTo(created.getDiscountAmount()));
        verify(userCouponMapper).markUsed(901L, 42L);
    }
}
