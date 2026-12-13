package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.GuestCheckoutItemRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.PaymentCallbackRequest;
import com.example.shop.dto.PaymentCreateRequest;
import com.example.shop.dto.SeckillPurchaseRequest;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.PetBirthdayCouponConfig;
import com.example.shop.entity.PetProfile;
import com.example.shop.entity.Product;
import com.example.shop.entity.ProductQuestion;
import com.example.shop.entity.Review;
import com.example.shop.entity.SeckillCampaign;
import com.example.shop.entity.SeckillClaim;
import com.example.shop.entity.SeckillItem;
import com.example.shop.entity.User;
import com.example.shop.entity.UserCoupon;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.PetBirthdayCouponConfigRepository;
import com.example.shop.repository.PetBirthdayCouponGrantMapper;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.ProductQuestionRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.ReviewRepository;
import com.example.shop.repository.SeckillCampaignRepository;
import com.example.shop.repository.SeckillClaimRepository;
import com.example.shop.repository.SeckillItemRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.service.impl.ProductQuestionServiceImpl;
import com.example.shop.service.impl.ProductServiceImpl;
import com.example.shop.service.impl.ReviewServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.web.client.RestTemplate;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CommerceCommercialFixesTest {

    // -------------------------------------------------------------------------
    // Task 1: Refund & Payment Transaction / Lock Safety
    // -------------------------------------------------------------------------

    @Test
    void refundServiceCommitsRefundingBeforeExternalHttpAndFinalizesInSecondTransaction() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RecordingTransactionManager txManager = new RecordingTransactionManager();

        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel mp = new PaymentChannelConfig.Channel();
        mp.setCode("MERCADO_PAGO");
        mp.setProvider("GENERIC_REDIRECT");
        mp.setRefundMode("MERCADO_PAGO");
        mp.setCurrency("MXN");
        mp.setEnabled(true);
        channelConfig.setChannels(List.of(mp));

        RefundService service = new RefundService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        ReflectionTestUtils.setField(service, "transactionManager", txManager);
        service.setRestTemplate(restTemplate);

        Order order = new Order();
        order.setId(501L);
        order.setOrderNo("SO-TX-501");

        Payment paid = new Payment();
        paid.setId(601L);
        paid.setOrderId(501L);
        paid.setChannel("MERCADO_PAGO");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("120.00"));
        paid.setProviderReference("mp-pay-601");

        Payment refunded = new Payment();
        refunded.setId(601L);
        refunded.setOrderId(501L);
        refunded.setStatus("REFUNDED");
        refunded.setRefundReference("mp-ref-999");

        when(paymentRepository.findLatestPaidByOrderId(501L)).thenReturn(paid);
        when(paymentRepository.findByIdForUpdate(601L)).thenAnswer(invocation -> {
            assertTrue(txManager.inTransaction);
            return paid;
        });
        when(paymentRepository.markRefunding(601L)).thenAnswer(invocation -> {
            txManager.events.add("MARK_REFUNDING");
            return 1;
        });
        when(paymentRepository.markRefunded(601L, "mp-ref-999")).thenAnswer(invocation -> {
            txManager.events.add("MARK_REFUNDED");
            return 1;
        });
        when(paymentRepository.findById(601L)).thenReturn(refunded);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR-test");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(String.class)))
                .thenAnswer(invocation -> {
                    assertFalse(txManager.inTransaction, "External provider HTTP must execute outside DB transaction");
                    txManager.events.add("HTTP_REFUND");
                    return ResponseEntity.ok("{\"id\":\"mp-ref-999\",\"amount\":120.00,\"status\":\"approved\"}");
                });

        Payment result = service.refundPaidPayment(order, "return");

        assertEquals("REFUNDED", result.getStatus());
        assertEquals(List.of(
                "TX_BEGIN:REQUIRES_NEW",
                "MARK_REFUNDING",
                "TX_COMMIT",
                "HTTP_REFUND",
                "TX_BEGIN:REQUIRES_NEW",
                "MARK_REFUNDED",
                "TX_COMMIT"
        ), txManager.events);
    }

    @Test
    void refundServiceRejectsMissingManualReferenceInsteadOfFabricatingReference() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel oxxo = new PaymentChannelConfig.Channel();
        oxxo.setCode("OXXO");
        oxxo.setProvider("GENERIC_REDIRECT");
        oxxo.setRefundMode("MANUAL");
        oxxo.setEnabled(true);
        channelConfig.setChannels(List.of(oxxo));

        Order order = new Order();
        order.setId(502L);
        order.setOrderNo("SO-OXXO-502");

        Payment paid = new Payment();
        paid.setId(602L);
        paid.setOrderId(502L);
        paid.setChannel("OXXO");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("50.00"));

        when(paymentRepository.findLatestPaidByOrderId(502L)).thenReturn(paid);
        when(paymentRepository.markRefunding(602L)).thenReturn(1);

        RefundService service = new RefundService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);

        IllegalArgumentException err = assertThrows(IllegalArgumentException.class,
                () -> service.refundPaidPayment(order, "manual refund", null));

        assertTrue(err.getMessage().contains("Manual refund reference is required"));
        verify(paymentRepository).revertRefunding(602L, "PAID");
        verify(paymentRepository, never()).markRefunded(anyLong(), anyString());
    }

    @Test
    void orderServiceCompleteReturnCommitsReturnRefundingBeforeExternalProviderRefund() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);
        RecordingTransactionManager txManager = new RecordingTransactionManager();

        Order order = new Order();
        order.setId(503L);
        order.setOrderNo("SO-RET-503");
        order.setStatus("RETURN_SHIPPED");
        order.setReturnReason("wrong size");

        when(orderRepository.findByIdForUpdate(503L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(503L, "RETURN_SHIPPED", "RETURN_REFUNDING"))
                .thenAnswer(invocation -> {
                    txManager.events.add("ORDER_RETURN_REFUNDING");
                    return 1;
                });
        when(refundService.refundPaidPayment(order, "wrong size")).thenAnswer(invocation -> {
            assertFalse(txManager.inTransaction, "External refund must run outside OrderService DB transaction");
            txManager.events.add("EXTERNAL_REFUND");
            return new Payment();
        });
        when(orderRepository.completeReturnAndRefundIfCurrent(503L, "RETURN_REFUNDING")).thenAnswer(invocation -> {
            txManager.events.add("ORDER_RETURNED");
            return 1;
        });
        when(orderItemRepository.findByOrderId(503L)).thenReturn(List.of());

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "transactionManager", txManager);

        assertTrue(orderService.completeReturn(503L));
        assertEquals(List.of(
                "TX_BEGIN:REQUIRES_NEW",
                "ORDER_RETURN_REFUNDING",
                "TX_COMMIT",
                "EXTERNAL_REFUND",
                "TX_BEGIN:REQUIRES_NEW",
                "ORDER_RETURNED",
                "TX_COMMIT"
        ), txManager.events);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void paymentCreateRunsGenericApiHttpOutsideOrderLockAndUpdatesOrderPaymentMethod(boolean repriced) {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderModule orderService = mock(OrderModule.class);
        PaymentChannelAvailabilityService availabilityService = mock(PaymentChannelAvailabilityService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RecordingTransactionManager txManager = new RecordingTransactionManager();

        PaymentChannelConfig.Channel spei = new PaymentChannelConfig.Channel();
        spei.setCode("SPEI");
        spei.setProvider("GENERIC_API");
        spei.setCreateUrl("http://127.0.0.1:9999/pay/create");
        spei.setCurrency("MXN");
        spei.setEnabled(true);

        Order order = new Order();
        order.setId(504L);
        order.setOrderNo("SO-PAY-504");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("199.00"));
        order.setPaymentMethod("OXXO");

        when(orderService.getOrderById(504L)).thenReturn(order);
        when(orderService.getOrderByIdForUpdate(504L)).thenAnswer(invocation -> {
            assertTrue(txManager.inTransaction, "FOR UPDATE must happen inside Phase 3 commit TX");
            txManager.events.add("LOCK_ORDER_FOR_UPDATE");
            if (repriced) {
                Order changed = new Order();
                changed.setId(order.getId());
                changed.setOrderNo(order.getOrderNo());
                changed.setStatus(order.getStatus());
                changed.setTotalAmount(new BigDecimal("200.00"));
                return changed;
            }
            return order;
        });
        when(availabilityService.requireAvailableForCheckout("SPEI")).thenReturn(spei);
        when(paymentRepository.findByOrderIdAndChannel(504L, "SPEI")).thenReturn(null);
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);
        when(runtimeConfig.getInt("payment.gateway-http-max-attempts", 3)).thenReturn(1);
        when(runtimeConfig.getLong("payment.gateway-http-retry-initial-delay-ms", 500L)).thenReturn(0L);
        when(runtimeConfig.getLong("payment.gateway-http-retry-max-delay-ms", 5000L)).thenReturn(0L);
        when(runtimeConfig.getString(anyString(), anyString())).thenAnswer(invocation -> invocation.getArgument(1));
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(String.class)))
                .thenAnswer(invocation -> {
                    assertFalse(txManager.inTransaction, "External gateway HTTP must execute outside DB transaction/lock");
                    txManager.events.add("HTTP_CREATE_PAYMENT");
                    return ResponseEntity.ok("{\"status\":\"PENDING\",\"transactionId\":\"gw-504\",\"paymentUrl\":\"http://127.0.0.1:9999/checkout/504\"}");
                });

        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        channelConfig.setChannels(List.of(spei));
        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "orderService", orderService);
        ReflectionTestUtils.setField(paymentService, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(paymentService, "paymentChannelAvailabilityService", availabilityService);
        ReflectionTestUtils.setField(paymentService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(paymentService, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        ReflectionTestUtils.setField(paymentService, "transactionManager", txManager);
        paymentService.setRestTemplate(restTemplate);

        PaymentCreateRequest request = new PaymentCreateRequest();
        request.setOrderId(504L);
        request.setChannel("SPEI");

        if (repriced) {
            IllegalStateException error = assertThrows(IllegalStateException.class, () -> paymentService.createPayment(request));
            assertEquals("Order changed while preparing payment", error.getMessage());
            assertTrue(txManager.events.contains("HTTP_CREATE_PAYMENT"));
            verify(paymentRepository, never()).insert(any());
            verify(orderService, never()).updateOrderPaymentMethod(anyLong(), anyString());
            return;
        }
        Payment created = paymentService.createPayment(request);

        assertEquals("SPEI", created.getChannel());
        assertEquals("PENDING", created.getStatus());
        int httpIdx = txManager.events.indexOf("HTTP_CREATE_PAYMENT");
        int lockIdx = txManager.events.indexOf("LOCK_ORDER_FOR_UPDATE");
        assertTrue(httpIdx >= 0 && lockIdx > httpIdx, "Order FOR UPDATE lock must only be acquired AFTER external HTTP");
        verify(orderService).updateOrderPaymentMethod(504L, "SPEI");
    }

    // -------------------------------------------------------------------------
    // Task 2: 100%-coverage coupon zero-payable & guest checkout coupon code
    // -------------------------------------------------------------------------

    @Test
    void checkoutAllowsZeroPayableOrderCovered100PercentByCouponAndAutoConfirms() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        CartItemMapper cartItemMapper = mock(CartItemMapper.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CouponService couponService = mock(CouponService.class);
        ProductVariantService variantService = new ProductVariantService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);
        ProductService productService = mock(ProductService.class);

        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(invocation -> invocation.getArgument(1));
        when(runtimeConfig.getBigDecimal(eq("order.free-shipping-threshold"), any())).thenReturn(new BigDecimal("100.00"));
        when(runtimeConfig.getBigDecimal(eq("order.default-shipping-fee"), any())).thenReturn(new BigDecimal("30.00"));

        Product product = new Product();
        product.setId(10L);
        product.setName("Cat Bed");
        product.setPrice(new BigDecimal("150.00"));
        product.setStock(5);
        product.setStatus("ACTIVE");
        product.setFreeShipping(true);

        CartItem cartItem = new CartItem();
        cartItem.setId(100L);
        cartItem.setUserId(7L);
        cartItem.setProductId(10L);
        cartItem.setQuantity(1);

        when(cartItemMapper.findByIds(List.of(100L))).thenReturn(List.of(cartItem));
        when(cartItemMapper.findByIdsForUpdate(List.of(100L))).thenReturn(List.of(cartItem));
        when(productRepository.findAllByIdForUpdate(List.of(10L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(10L, 1)).thenReturn(1);
        when(couponService.quote(eq(7L), any(), any(), eq(null), eq(true)))
                .thenReturn(new CouponQuoteResponse(
                        new BigDecimal("150.00"),
                        new BigDecimal("150.00"),
                        BigDecimal.ZERO.setScale(2),
                        55L,
                        List.of()));
        doAnswer(invocation -> {
            invocation.getArgument(0, Order.class).setId(900L);
            return 1;
        }).when(orderRepository).insert(any(Order.class));
        when(couponService.useCoupon(eq(7L), eq(55L), any(), any(), eq(new BigDecimal("150.00")), eq(900L)))
                .thenReturn(new CouponService.AppliedCoupon(55L, 5L, "FULL150", new BigDecimal("150.00")));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "cartItemMapper", cartItemMapper);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "productVariantService", variantService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(orderService, "notificationService", notificationService);
        ReflectionTestUtils.setField(orderService, "orderEmailNotificationService", emailService);
        ReflectionTestUtils.setField(orderService, "productService", productService);

        CheckoutRequest request = new CheckoutRequest();
        request.setUserId(7L);
        request.setCartItemIds(List.of(100L));
        request.setShippingAddress("123 Pet Street");
        request.setContactEmail("buyer@example.com");
        request.setPaymentMethod("STRIPE");

        Order order = orderService.checkout(request);

        assertEquals("PENDING_SHIPMENT", order.getStatus());
        assertEquals(0, BigDecimal.ZERO.compareTo(order.getTotalAmount()));
        assertEquals(new BigDecimal("150.00"), order.getDiscountAmount());
        verify(productRepository).decreaseStock(10L, 1);
        verify(couponService).useCoupon(eq(7L), eq(55L), any(), any(), eq(new BigDecimal("150.00")), eq(900L));
        verify(orderRepository).update(order);
        verify(cartItemMapper).deleteByIds(List.of(100L));
        verify(productService).evictProductCaches(List.of(10L));
        verify(notificationService).tryCreateNotification(eq(7L), eq("ORDER"), contains("Order confirmed"), contains(order.getOrderNo()));
        verify(emailService).trySendOrderStatusEmail(
                eq("buyer@example.com"),
                contains("Order confirmed"),
                contains(order.getOrderNo()),
                any(OrderEmailNotificationService.OrderEmailContext.class));
    }

    @Test
    void guestCheckoutAppliesCouponCodeAndSendsOfflinePaymentInstructionsEmail() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        CouponService couponService = mock(CouponService.class);
        ProductVariantService variantService = new ProductVariantService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);

        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(invocation -> invocation.getArgument(1));
        when(runtimeConfig.getBigDecimal(eq("order.free-shipping-threshold"), any())).thenReturn(new BigDecimal("500.00"));
        when(runtimeConfig.getBigDecimal(eq("order.default-shipping-fee"), any())).thenReturn(new BigDecimal("30.00"));

        User guest = new User();
        guest.setId(77L);
        guest.setEmail("guest@example.com");
        guest.setStatus("GUEST");
        when(userRepository.findByEmail("guest@example.com")).thenReturn(Optional.of(guest));
        when(userRepository.findById(77L)).thenReturn(Optional.of(guest));

        Product product = new Product();
        product.setId(20L);
        product.setName("Dog Toy");
        product.setPrice(new BigDecimal("100.00"));
        product.setStock(10);
        product.setStatus("ACTIVE");
        when(productRepository.findAllByIdForUpdate(List.of(20L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(20L, 1)).thenReturn(1);

        UserCoupon guestCoupon = new UserCoupon();
        guestCoupon.setId(88L);
        guestCoupon.setCouponId(8L);
        when(couponService.resolveOrRedeemCodeForCheckout("WELCOME20", 77L, true)).thenReturn(guestCoupon);
        doAnswer(invocation -> {
            invocation.getArgument(0, Order.class).setId(901L);
            return 1;
        }).when(orderRepository).insert(any(Order.class));
        when(couponService.useCoupon(eq(77L), eq(88L), any(), any(), eq(new BigDecimal("100.00")), eq(901L)))
                .thenReturn(new CouponService.AppliedCoupon(88L, 8L, "Welcome 20", new BigDecimal("20.00")));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "userRepository", userRepository);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "productVariantService", variantService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(orderService, "orderEmailNotificationService", emailService);

        GuestCheckoutItemRequest itemReq = new GuestCheckoutItemRequest();
        itemReq.setProductId(20L);
        itemReq.setQuantity(1);
        GuestCheckoutRequest request = new GuestCheckoutRequest();
        request.setGuestEmail("guest@example.com");
        request.setGuestName("Maria Lopez");
        request.setGuestPhone("+52 55 1234 5678");
        request.setShippingAddress("Av Reforma 100");
        request.setPaymentMethod("OXXO");
        request.setCouponCode("welcome20");
        request.setItems(List.of(itemReq));

        Order order = orderService.guestCheckout(request);

        assertEquals("PENDING_PAYMENT", order.getStatus());
        assertEquals(new BigDecimal("20.00"), order.getDiscountAmount());
        assertEquals(new BigDecimal("110.00"), order.getTotalAmount());
        verify(couponService).resolveOrRedeemCodeForCheckout("WELCOME20", 77L, true);
        verify(emailService).trySendOrderStatusEmail(
                eq("guest@example.com"),
                contains("Order created"),
                contains("OXXO"),
                any(OrderEmailNotificationService.OrderEmailContext.class));
    }

    // -------------------------------------------------------------------------
    // Task 3: Variants/Bundle Validation, Nullable Clearing, Lock-Free Cache
    // -------------------------------------------------------------------------

    @Test
    void variantServiceValidatesOptionValuesAndBundleMetadataAndMultiUnitStock() {
        ProductVariantService service = new ProductVariantService();

        Product product = new Product();
        product.setName("Walking Starter Kit");
        product.setPrice(new BigDecimal("25.00"));
        product.setStock(5);
        product.setSpecificationsMap(Map.of(
                "options.Size", "Small,Medium",
                "options.Color", "Black,Blue",
                "bundle.enabled", "true",
                "bundle.title", "Leash + Collar",
                "bundle.price", "39.90",
                "bundle.items", "[{\"name\":\"Leash\",\"quantity\":1},{\"name\":\"Collar\",\"quantity\":2}]"
        ));

        // Reject arbitrary option values when options.* are defined without variants JSON
        assertThrows(IllegalArgumentException.class,
                () -> service.validateSelection(product, "{\"Size\":\"Small\",\"Color\":\"NeonPink\"}"));

        // Reject spoofed bundle metadata
        assertThrows(IllegalArgumentException.class,
                () -> service.validateSelection(product,
                        "{\"Size\":\"Small\",\"Color\":\"Black\",\"_purchaseMode\":\"bundle\",\"_bundleTitle\":\"Free 10x Kit\"}"));
        assertThrows(IllegalArgumentException.class,
                () -> service.validateSelection(product,
                        "{\"Size\":\"Small\",\"Color\":\"Black\",\"_purchaseMode\":\"bundle\",\"_bundleItems\":\"[{\\\"name\\\":\\\"Gold\\\",\\\"quantity\\\":99}]\"}"));
        // Reject bundle metadata outside bundle mode
        assertThrows(IllegalArgumentException.class,
                () -> service.validateSelection(product,
                        "{\"Size\":\"Small\",\"Color\":\"Black\",\"_bundleTitle\":\"Leash + Collar\"}"));

        String validBundle = "{\"Size\":\"Small\",\"Color\":\"Black\",\"_purchaseMode\":\"bundle\"}";
        service.validateSelection(product, validBundle);
        assertEquals(3, service.resolveStockUnitsPerQuantity(product, validBundle));
        assertEquals(1, service.resolveStock(product, validBundle)); // 5 stock / 3 units = 1 bundle
        String canonical = service.canonicalizeSelection(product, validBundle);
        assertTrue(canonical.contains("\"_bundleTitle\":\"Leash + Collar\""));
        assertTrue(canonical.contains("Leash"));
    }

    @Test
    void mergeProductClearsExplicitlyNullPromotionalAndBadgeFieldsWhilePreservingOmittedFields() throws Exception {
        ProductServiceImpl service = new ProductServiceImpl();
        Product existing = new Product();
        existing.setName("Bowl");
        existing.setPrice(new BigDecimal("50.00"));
        existing.setStock(10);
        existing.setOriginalPrice(new BigDecimal("70.00"));
        existing.setLimitedTimePrice(new BigDecimal("40.00"));
        existing.setLimitedTimeStartAt(LocalDateTime.now().minusDays(1));
        existing.setLimitedTimeEndAt(LocalDateTime.now().plusDays(1));
        existing.setFreeShippingThreshold(new BigDecimal("200.00"));
        existing.setBestSellerRank(3);
        existing.setTag("hot");
        existing.setVariants("[{\"sku\":\"SKU-1\",\"price\":50,\"stock\":10,\"options\":{\"Size\":\"S\"}}]");

        ObjectMapper mapper = new ObjectMapper();
        mapper.registerModule(new JavaTimeModule());
        Product jsonUpdate = mapper.readValue(
                "{\"name\":\"Bowl Updated\",\"limitedTimePrice\":null,\"limitedTimeStartAt\":null,\"limitedTimeEndAt\":null,"
                        + "\"originalPrice\":null,\"freeShippingThreshold\":null,\"bestSellerRank\":null,\"tag\":\"\",\"variants\":[]}",
                Product.class);

        Product merged = service.mergeProduct(existing, jsonUpdate);

        assertEquals("Bowl Updated", merged.getName());
        assertEquals(new BigDecimal("50.00"), merged.getPrice()); // omitted field preserved
        assertNull(merged.getLimitedTimePrice());
        assertNull(merged.getLimitedTimeStartAt());
        assertNull(merged.getLimitedTimeEndAt());
        assertNull(merged.getOriginalPrice());
        assertNull(merged.getFreeShippingThreshold());
        assertEquals(0, merged.getBestSellerRank());
        assertNull(merged.getTag());
        assertNull(merged.getVariants());
    }

    @Test
    @SuppressWarnings("unchecked")
    void productSearchCacheDoesNotHoldGlobalLockAcrossConcurrentDbLoads() throws Exception {
        ProductServiceImpl service = new ProductServiceImpl();
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);
        ReviewRepository reviewRepository = mock(ReviewRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "categoryRepository", categoryRepository);
        ReflectionTestUtils.setField(service, "reviewRepository", reviewRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        when(runtimeConfig.getLong("product.search-cache-ttl-ms", 30000L)).thenReturn(30000L);
        when(runtimeConfig.getInt("product.search-cache-max-entries", 80)).thenReturn(80);
        when(runtimeConfig.getInt("product.search-legacy-max-results", 100)).thenReturn(100);
        when(categoryRepository.findAll()).thenReturn(List.of());

        CountDownLatch bothEntered = new CountDownLatch(2);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger dbCalls = new AtomicInteger();

        when(productRepository.findAll(any(Specification.class), any(Pageable.class))).thenAnswer(invocation -> {
            dbCalls.incrementAndGet();
            bothEntered.countDown();
            assertTrue(release.await(3, TimeUnit.SECONDS), "Concurrent DB loads should not block each other on a global lock");
            return new PageImpl<>(List.of());
        });

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<List<Product>> f1 = pool.submit(() -> service.search("cat", null));
            Future<List<Product>> f2 = pool.submit(() -> service.search("dog", null));
            assertTrue(bothEntered.await(3, TimeUnit.SECONDS), "Both cache-miss DB queries must execute concurrently");
            release.countDown();
            assertNotNull(f1.get(3, TimeUnit.SECONDS));
            assertNotNull(f2.get(3, TimeUnit.SECONDS));
            assertEquals(2, dbCalls.get());
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }

    // -------------------------------------------------------------------------
    // Task 4: Order Reject Return Reason, Restock=false & Webhooks
    // -------------------------------------------------------------------------

    @Test
    void rejectReturnIncludesOptionalReasonInCustomerNotification() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        NotificationService notificationService = mock(NotificationService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("order.return-reason-max-chars", 500)).thenReturn(500);

        Order order = new Order();
        order.setId(401L);
        order.setOrderNo("SO-RR-401");
        order.setUserId(15L);
        order.setStatus("RETURN_REQUESTED");

        when(orderRepository.findById(401L)).thenReturn(order);
        when(orderRepository.rejectReturnIfCurrent(401L, "RETURN_REQUESTED", "Opened perishable bag")).thenReturn(1);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "notificationService", notificationService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        assertTrue(orderService.rejectReturn(401L, "Opened perishable bag"));
        verify(orderRepository).rejectReturnIfCurrent(401L, "RETURN_REQUESTED", "Opened perishable bag");
        verify(notificationService).tryCreateNotification(
                eq(15L),
                eq("ORDER"),
                anyString(),
                contains("Opened perishable bag"));
    }

    @Test
    void shouldRestockRefundRespectsExplicitFalseForPostShipmentAndReturnStatuses() {
        OrderService orderService = new OrderService();
        for (String status : List.of("SHIPPED", "COMPLETED", "RETURN_REQUESTED", "RETURN_APPROVED", "RETURN_SHIPPED", "RETURN_REFUNDING")) {
            Order order = new Order();
            order.setStatus(status);
            assertFalse(orderService.shouldRestockRefund(order, false), "restock=false must be respected for " + status);
            assertTrue(orderService.shouldRestockRefund(order, true), "restock=true must restock for " + status);
        }
        Order cancelled = new Order();
        cancelled.setStatus("CANCELLED");
        assertFalse(orderService.shouldRestockRefund(cancelled, true));
    }

    @Test
    void stripeAndMercadoPagoWebhooksHandleRefundDisputeAndAsyncFailureEvents() throws Exception {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn("whsec_test_123");
        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn("mp_secret_123");
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR_123");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);

        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(paymentService, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        paymentService.setRestTemplate(restTemplate);

        // 1) Stripe charge.refunded (full refund)
        Payment stripePaid = new Payment();
        stripePaid.setId(701L);
        stripePaid.setOrderId(801L);
        stripePaid.setOrderNo("SO-ST-801");
        stripePaid.setChannel("STRIPE");
        stripePaid.setStatus("PAID");
        Payment stripeRefunded = new Payment();
        stripeRefunded.setId(701L);
        stripeRefunded.setStatus("REFUNDED");
        when(paymentRepository.findByTransactionId("pi_801")).thenReturn(stripePaid);
        when(paymentRepository.markRefunding(701L)).thenReturn(1);
        when(paymentRepository.markRefunded(701L, "re_801")).thenReturn(1);
        when(paymentRepository.findById(701L)).thenReturn(stripeRefunded);

        String refundPayload = "{\"id\":\"evt_ref_1\",\"object\":\"event\",\"type\":\"charge.refunded\","
                + "\"data\":{\"object\":{\"id\":\"ch_801\",\"object\":\"charge\",\"payment_intent\":\"pi_801\","
                + "\"amount\":5000,\"amount_refunded\":5000,\"refunded\":true,\"refunds\":{\"data\":[{\"id\":\"re_801\"}]}}}}";
        Payment res1 = paymentService.handleStripeWebhook(refundPayload, stripeSignature(refundPayload, "whsec_test_123"));
        assertEquals("REFUNDED", res1.getStatus());
        verify(paymentRepository).markRefunded(701L, "re_801");

        // 2) Stripe charge.dispute.created -> RECONCILE_REQUIRED
        Payment stripeDisputed = new Payment();
        stripeDisputed.setId(702L);
        stripeDisputed.setOrderId(802L);
        stripeDisputed.setOrderNo("SO-ST-802");
        stripeDisputed.setChannel("STRIPE");
        stripeDisputed.setStatus("PAID");
        when(paymentRepository.findByTransactionId("pi_802")).thenReturn(stripeDisputed);
        when(paymentRepository.findById(702L)).thenReturn(stripeDisputed);

        String disputePayload = "{\"id\":\"evt_disp_1\",\"object\":\"event\",\"type\":\"charge.dispute.created\","
                + "\"data\":{\"object\":{\"id\":\"dp_802\",\"object\":\"dispute\",\"payment_intent\":\"pi_802\",\"charge\":\"ch_802\",\"reason\":\"fraudulent\"}}}";
        Payment res2 = paymentService.handleStripeWebhook(disputePayload, stripeSignature(disputePayload, "whsec_test_123"));
        assertEquals("RECONCILE_REQUIRED", res2.getStatus());
        verify(paymentRepository).update(stripeDisputed);

        // 3) Mercado Pago charged_back -> RECONCILE_REQUIRED
        Payment mpPaid = new Payment();
        mpPaid.setId(703L);
        mpPaid.setOrderId(803L);
        mpPaid.setOrderNo("SO-MP-803");
        mpPaid.setChannel("MERCADO_PAGO");
        mpPaid.setStatus("PAID");
        when(paymentRepository.findByOrderNoAndChannel("SO-MP-803", "MERCADO_PAGO")).thenReturn(mpPaid);
        when(paymentRepository.findById(703L)).thenReturn(mpPaid);
        when(restTemplate.exchange(eq("http://127.0.0.1:9999/v1/payments/999001"), eq(HttpMethod.GET), any(HttpEntity.class), eq(String.class)))
                .thenReturn(ResponseEntity.ok("{\"id\":999001,\"status\":\"charged_back\",\"external_reference\":\"SO-MP-803\"}"));

        String ts = String.valueOf(Instant.now().getEpochSecond());
        String mpSig = "ts=" + ts + ",v1=" + hmacSha256Hex("id:999001;request-id:req-1;ts:" + ts + ";", "mp_secret_123");
        Payment res3 = paymentService.handleMercadoPagoWebhook(
                "{\"type\":\"payment\",\"data\":{\"id\":\"999001\"}}", mpSig, "req-1", "payment", "999001");
        assertEquals("RECONCILE_REQUIRED", res3.getStatus());
        verify(paymentRepository).update(mpPaid);

        // 4) Replay dedup: identical Stripe eventId and MP (dataId + x-request-id) are short-circuited
        assertNull(paymentService.handleStripeWebhook(refundPayload, stripeSignature(refundPayload, "whsec_test_123")));
        assertNull(paymentService.handleMercadoPagoWebhook(
                "{\"type\":\"payment\",\"data\":{\"id\":\"999001\"}}", mpSig, "req-1", "payment", "999001"));
    }

    @Test
    void paymentCallbackSignatureCoversProviderReferenceAndRejectsPipeDelimiterInjection() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel oxxo = new PaymentChannelConfig.Channel();
        oxxo.setCode("OXXO");
        oxxo.setEnabled(true);
        channelConfig.setChannels(List.of(oxxo));
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("cb-secret-1234567890123456");
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");

        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(paymentService, "paymentChannelConfig", channelConfig);

        PaymentCallbackRequest req1 = new PaymentCallbackRequest();
        req1.setOrderNo("SO-100");
        req1.setChannel("OXXO");
        req1.setTransactionId("TXN-1");
        req1.setProviderReference("PROV-A");
        req1.setStatus("SUCCESS");
        req1.setAmount(new BigDecimal("50.00"));
        req1.setCallbackTimestamp(Instant.now().getEpochSecond());

        PaymentCallbackRequest req2 = new PaymentCallbackRequest();
        req2.setOrderNo("SO-100");
        req2.setChannel("OXXO");
        req2.setTransactionId("TXN-1");
        req2.setProviderReference("PROV-TAMPERED");
        req2.setStatus("SUCCESS");
        req2.setAmount(new BigDecimal("50.00"));
        req2.setCallbackTimestamp(req1.getCallbackTimestamp());

        String sig1 = paymentService.expectedSignature(req1);
        String sig2 = paymentService.expectedSignature(req2);
        assertFalse(sig1.equals(sig2), "Tampering with providerReference must invalidate HMAC signature");

        PaymentCallbackRequest injected = new PaymentCallbackRequest();
        injected.setOrderNo("SO-100|OXXO");
        injected.setChannel("OXXO");
        injected.setTransactionId("TXN-1");
        injected.setProviderReference("PROV-A");
        injected.setStatus("SUCCESS");
        injected.setAmount(new BigDecimal("50.00"));
        injected.setCallbackTimestamp(req1.getCallbackTimestamp());
        assertThrows(IllegalArgumentException.class, () -> paymentService.expectedSignature(injected));
    }

    // -------------------------------------------------------------------------
    // Task 5: Review Window on completedAt, Notifications & Multi-Item Seckill
    // -------------------------------------------------------------------------

    @Test
    void reviewEligibilityUsesCompletedAtAndReplyNotifiesAuthorAndEvictsCache() throws Exception {
        ReviewRepository reviewRepository = mock(ReviewRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        ProductService productService = mock(ProductService.class);
        NotificationService notificationService = mock(NotificationService.class);

        when(runtimeConfig.getInt("review.max-comment-chars", 1000)).thenReturn(1000);
        when(runtimeConfig.getInt("review.max-reply-chars", 1000)).thenReturn(1000);
        when(runtimeConfig.getInt("review.max-images", 4)).thenReturn(4);

        Product product = new Product();
        product.setId(7L);
        product.setName("Orthopedic Bed");
        product.setStatus("ACTIVE");
        User user = new User();
        user.setId(3L);

        // Created 45 days ago (slow delivery), completed 5 days ago -> MUST be reviewable!
        Order slowDelivered = new Order();
        slowDelivered.setId(11L);
        slowDelivered.setUserId(3L);
        slowDelivered.setStatus("COMPLETED");
        slowDelivered.setCreatedAt(LocalDateTime.now().minusDays(45));
        slowDelivered.setCompletedAt(LocalDateTime.now().minusDays(5));

        when(productRepository.findById(7L)).thenReturn(Optional.of(product));
        when(userRepository.findById(3L)).thenReturn(Optional.of(user));
        when(orderRepository.findById(11L)).thenReturn(slowDelivered);
        when(orderItemRepository.findByOrderIdAndProductId(11L, 7L)).thenReturn(new OrderItem());
        when(reviewRepository.save(any(Review.class))).thenAnswer(invocation -> invocation.getArgument(0));

        ReviewServiceImpl service = new ReviewServiceImpl();
        ReflectionTestUtils.setField(service, "reviewRepository", reviewRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "productService", productService);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);

        Review created = service.addReview(7L, 3L, 11L, 5, "Worth the wait!", List.of());
        assertEquals("PENDING", created.getStatus());

        // Reply notifies user & evicts product cache
        created.setId(99L);
        when(reviewRepository.findById(99L)).thenReturn(Optional.of(created));
        service.replyReview(99L, "Thanks for your feedback!");
        verify(productService).evictProductCache(7L);
        verify(notificationService).tryCreateNotification(eq(3L), eq("SYSTEM"), contains("replied"), contains("Thanks for your feedback!"));

        // Verify OrderMapper.xml uses COALESCE(completed_at, updated_at, created_at)
        String mapperXml = Files.readString(Path.of("src/main/resources/mapper/OrderMapper.xml"), StandardCharsets.UTF_8);
        assertTrue(mapperXml.contains("COALESCE(o.completed_at, o.updated_at, o.created_at)"));
    }

    @Test
    void qaAnswerAndPetBirthdayCouponGrantSendUserNotifications() {
        // 1) Q&A answer notification
        ProductQuestionRepository questionRepo = mock(ProductQuestionRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        when(runtimeConfig.getInt("qa.max-answer-chars", 1000)).thenReturn(1000);

        Product product = new Product();
        product.setId(5L);
        product.setName("Cat Fountain");
        User asker = new User();
        asker.setId(42L);
        ProductQuestion q = new ProductQuestion();
        q.setId(10L);
        q.setProduct(product);
        q.setUser(asker);
        q.setQuestion("Is the pump quiet?");
        when(questionRepo.findById(10L)).thenReturn(Optional.of(q));
        when(questionRepo.save(any(ProductQuestion.class))).thenAnswer(invocation -> invocation.getArgument(0));

        ProductQuestionServiceImpl qaService = new ProductQuestionServiceImpl(questionRepo, productRepo, userRepo, runtimeConfig);
        ReflectionTestUtils.setField(qaService, "notificationService", notificationService);

        qaService.answer(10L, 1L, "Yes, under 30dB.");
        verify(notificationService).tryCreateNotification(eq(42L), eq("SYSTEM"), contains("question was answered"), contains("Under 30dB".toLowerCase().substring(0, 0) + "Yes, under 30dB."));

        // 2) Pet birthday coupon grant notification
        PetProfileMapper petProfileMapper = mock(PetProfileMapper.class);
        CouponRepository couponRepository = mock(CouponRepository.class);
        PetBirthdayCouponConfigRepository configRepository = mock(PetBirthdayCouponConfigRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        PetBirthdayCouponGrantMapper grantMapper = mock(PetBirthdayCouponGrantMapper.class);
        NotificationService bdayNotify = mock(NotificationService.class);

        PetBirthdayCouponConfig cfg = new PetBirthdayCouponConfig();
        cfg.setId(1L);
        cfg.setEnabled(true);
        cfg.setNamePrefix("Birthday Gift");
        cfg.setCouponType("FULL_REDUCTION");
        cfg.setThresholdAmount(BigDecimal.ZERO);
        cfg.setReductionAmount(new BigDecimal("25.00"));
        cfg.setValidDays(14);
        cfg.setMaxBenefitsPerUser(2);

        PetProfile pet = new PetProfile();
        pet.setId(8L);
        pet.setUserId(42L);
        pet.setName("Mochi");

        Coupon savedCoupon = new Coupon();
        savedCoupon.setId(300L);
        savedCoupon.setName("Birthday Gift - Mochi");

        when(configRepository.findById(1L)).thenReturn(Optional.of(cfg));
        when(runtimeConfig.getInt("pet.birthday-coupon-scan-batch-size", 500)).thenReturn(500);
        when(petProfileMapper.findBirthdayPetsAfterId(12, 1, 0L, 500)).thenReturn(List.of(pet));
        when(grantMapper.countByUserIdsAndBirthdayYear(List.of(42L), 2026)).thenReturn(List.of());
        when(couponRepository.save(any(Coupon.class))).thenReturn(savedCoupon);
        when(grantMapper.insertIgnore(8L, 42L, 300L, 2026)).thenReturn(1);

        PetBirthdayCouponService bdayService = new PetBirthdayCouponService(
                petProfileMapper, couponRepository, configRepository, userCouponMapper, grantMapper, runtimeConfig);
        ReflectionTestUtils.setField(bdayService, "notificationService", bdayNotify);

        int granted = bdayService.grantBirthdayCoupons(LocalDate.of(2026, 12, 1));
        assertEquals(1, granted);
        verify(bdayNotify).tryCreateNotification(eq(42L), eq("PROMOTION"), contains("Mochi"), contains("Birthday Gift"));
    }

    @Test
    void seckillAllowsDistinctItemsInSameCampaignUpToPerItemLimitAndNotifiesAndEvictsCache() throws Exception {
        SeckillCampaignRepository campaignRepository = mock(SeckillCampaignRepository.class);
        SeckillItemRepository itemRepository = mock(SeckillItemRepository.class);
        SeckillClaimRepository claimRepository = mock(SeckillClaimRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        ProductService productService = mock(ProductService.class);
        ProductVariantService variantService = mock(ProductVariantService.class);
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);

        SeckillService service = new SeckillService();
        ReflectionTestUtils.setField(service, "campaignRepository", campaignRepository);
        ReflectionTestUtils.setField(service, "itemRepository", itemRepository);
        ReflectionTestUtils.setField(service, "claimRepository", claimRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "productService", productService);
        ReflectionTestUtils.setField(service, "productVariantService", variantService);
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);
        ReflectionTestUtils.setField(service, "orderEmailNotificationService", emailService);

        when(runtimeConfig.getBigDecimal(anyString(), any(BigDecimal.class)))
                .thenAnswer(invocation -> invocation.getArgument(1));

        SeckillCampaign campaign = new SeckillCampaign();
        campaign.setId(4L);
        campaign.setStatus("PUBLISHED");
        campaign.setStartAt(LocalDateTime.now().minusMinutes(5));
        campaign.setEndAt(LocalDateTime.now().plusMinutes(30));

        SeckillItem itemA = new SeckillItem();
        itemA.setId(101L);
        itemA.setCampaignId(4L);
        itemA.setProductId(11L);
        itemA.setSeckillPrice(new BigDecimal("19.90"));
        itemA.setQuota(10);
        itemA.setSold(0);
        itemA.setLimitPerUser(1);

        SeckillItem itemB = new SeckillItem();
        itemB.setId(102L);
        itemB.setCampaignId(4L);
        itemB.setProductId(12L);
        itemB.setSeckillPrice(new BigDecimal("29.90"));
        itemB.setQuota(10);
        itemB.setSold(0);
        itemB.setLimitPerUser(2);

        Product prodA = new Product();
        prodA.setId(11L);
        prodA.setName("Flash Toy A");
        prodA.setStock(5);
        prodA.setStatus("ACTIVE");
        Product prodB = new Product();
        prodB.setId(12L);
        prodB.setName("Flash Bed B");
        prodB.setStock(5);
        prodB.setStatus("ACTIVE");

        when(campaignRepository.findById(4L)).thenReturn(Optional.of(campaign));
        when(itemRepository.findByIdAndCampaignIdForUpdate(101L, 4L)).thenReturn(itemA);
        when(itemRepository.findByIdAndCampaignIdForUpdate(102L, 4L)).thenReturn(itemB);
        when(claimRepository.findByCampaignIdAndUserIdAndIdempotencyKey(anyLong(), anyLong(), anyString())).thenReturn(Optional.empty());
        // User already claimed itemA (1/1), has 0 claims on itemB
        SeckillClaim claimA = new SeckillClaim();
        claimA.setCampaignId(4L);
        claimA.setItemId(101L);
        claimA.setUserId(7L);
        claimA.setQuantity(1);
        claimA.setIdempotencyKey("key-a-1");
        when(claimRepository.findByCampaignIdAndItemIdAndUserId(4L, 101L, 7L)).thenReturn(List.of(claimA));
        when(claimRepository.findByCampaignIdAndItemIdAndUserId(4L, 102L, 7L)).thenReturn(List.of());
        when(productRepository.findByIdForUpdate(12L)).thenReturn(prodB);
        when(variantService.resolveStock(prodB, null)).thenReturn(5);
        when(productRepository.decreaseStock(12L, 2)).thenReturn(1);
        when(userRepository.findById(7L)).thenReturn(Optional.empty());
        doAnswer(invocation -> {
            invocation.getArgument(0, Order.class).setId(777L);
            return 1;
        }).when(orderRepository).insert(any(Order.class));

        // Buying itemA again exceeds itemA's limitPerUser (1)
        SeckillPurchaseRequest reqA = seckillReq(101L, 1);
        assertThrows(IllegalStateException.class, () -> service.purchase(7L, 4L, reqA, "key-a-2"));

        // Buying distinct itemB in the SAME campaign succeeds up to itemB's limitPerUser (2)
        SeckillPurchaseRequest reqB = seckillReq(102L, 2);
        Order orderB = service.purchase(7L, 4L, reqB, "key-b-1");
        assertNotNull(orderB);
        assertEquals(2, itemB.getSold());
        verify(productService).evictProductCache(12L);
        verify(notificationService).tryCreateNotification(eq(7L), eq("ORDER"), contains("Order created"), contains(orderB.getOrderNo()));
        verify(emailService).trySendOrderStatusEmail(eq("buyer@example.com"), contains("Order created"), contains(orderB.getOrderNo()));

        // Verify V13 migration drops uk_seckill_claim_campaign_user idempotently
        String v13 = Files.readString(Path.of("src/main/resources/db/migration/V13__seckill_claim_per_item.sql"), StandardCharsets.UTF_8);
        assertTrue(v13.contains("idx_seckill_claim_campaign_item_user"));
        assertTrue(v13.contains("DROP INDEX uk_seckill_claim_campaign_user"));
    }

    private static SeckillPurchaseRequest seckillReq(Long itemId, int qty) {
        SeckillPurchaseRequest req = new SeckillPurchaseRequest();
        req.setItemId(itemId);
        req.setQuantity(qty);
        req.setRecipientName("Ana");
        req.setRecipientPhone("+52 55 1111 2222");
        req.setShippingAddress("Calle 1");
        req.setContactEmail("buyer@example.com");
        req.setPaymentMethod("SPEI");
        return req;
    }

    private static String stripeSignature(String payload, String secret) throws Exception {
        long ts = Instant.now().getEpochSecond();
        String sig = hmacSha256Hex(ts + "." + payload, secret);
        return "t=" + ts + ",v1=" + sig;
    }

    private static String hmacSha256Hex(String data, String secret) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] bytes = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    private static final class RecordingTransactionManager implements PlatformTransactionManager {
        final List<String> events = new ArrayList<>();
        volatile boolean inTransaction;

        @Override
        public TransactionStatus getTransaction(TransactionDefinition definition) {
            inTransaction = true;
            String prop = definition != null && definition.getPropagationBehavior() == TransactionDefinition.PROPAGATION_REQUIRES_NEW
                    ? "REQUIRES_NEW"
                    : "REQUIRED";
            events.add("TX_BEGIN:" + prop);
            return new SimpleTransactionStatus();
        }

        @Override
        public void commit(TransactionStatus status) {
            events.add("TX_COMMIT");
            inTransaction = false;
        }

        @Override
        public void rollback(TransactionStatus status) {
            events.add("TX_ROLLBACK");
            inTransaction = false;
        }
    }
}
