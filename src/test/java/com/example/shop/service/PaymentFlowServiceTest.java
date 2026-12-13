package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.CouponQuoteRequest;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.GuestCheckoutItemRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.PaymentCallbackRequest;
import com.example.shop.dto.PaymentCreateRequest;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.LogisticsCarrier;
import com.example.shop.entity.Product;
import com.example.shop.repository.ProductRepository;
import com.example.shop.entity.User;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.UserRepository;
import com.stripe.Stripe;
import com.stripe.param.checkout.SessionCreateParams;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.client.RestTemplate;
import org.junit.jupiter.api.extension.ExtendWith;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import org.mockito.ArgumentCaptor;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

@ExtendWith(OutputCaptureExtension.class)
class PaymentFlowServiceTest {
    @Test
    void productionPaymentSimulationCannotBeEnabledByRuntimeFlags() {
        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        String previous = System.getProperty("PAYMENT_SIMULATION_ALLOW_PRODUCTION");
        try {
            System.setProperty("PAYMENT_SIMULATION_ALLOW_PRODUCTION", "true");

            assertFalse(service.isPaymentSimulationEnabled());
            verify(runtimeConfig, never()).getBoolean("payment.simulation-allow-production", false);
            verify(runtimeConfig, never()).getString("payment.simulation-enabled", "");
        } finally {
            if (previous == null) {
                System.clearProperty("PAYMENT_SIMULATION_ALLOW_PRODUCTION");
            } else {
                System.setProperty("PAYMENT_SIMULATION_ALLOW_PRODUCTION", previous);
            }
        }
    }

    @Test
    void productionRedirectCannotSendCustomersBackToPaymentInstructions() {
        PaymentChannelConfig config = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setEnabled(true);
        channel.setProvider("GENERIC_REDIRECT");
        RuntimeConfigService runtime = mock(RuntimeConfigService.class);
        when(runtime.getString("app.runtime-mode", "production")).thenReturn("production");
        when(runtime.getString("app.storefront-base-url", "https://petsanything.com"))
                .thenReturn("https://shop.example.com/store/");
        PaymentChannelAvailabilityService availability = availabilityService(config, runtime);

        assertFalse(availability.isChannelAvailableForCheckout(channel));
        config.setCheckoutBaseUrl("https://SHOP.example.com:443/store/payment/");
        assertFalse(availability.isChannelAvailableForCheckout(channel));
        channel.setCheckoutUrl("https://shop.example.com/payment");
        assertFalse(availability.isChannelAvailableForCheckout(channel));
        channel.setCheckoutUrl("https://gateway.example.com/payment");
        assertTrue(availability.isChannelAvailableForCheckout(channel));
        channel.setCheckoutUrl("https://shop.example.com/gateway/checkout");
        assertTrue(availability.isChannelAvailableForCheckout(channel));
    }

    @Test
    void productionCheckoutRejectsPlaceholderOrUnsafeRedirectChannels() {
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("OXXO");
        channel.setProvider("GENERIC_REDIRECT");
        channel.setEnabled(true);

        PaymentService service = paymentServiceForChannelAvailability(channelConfig);

        channelConfig.setCheckoutBaseUrl("https://pay.example.local/checkout");
        assertFalse(service.isChannelAvailableForCheckout(channel));

        channelConfig.setCheckoutBaseUrl("http://payments.example.com/checkout");
        assertFalse(service.isChannelAvailableForCheckout(channel));

        channelConfig.setCheckoutBaseUrl("https://127.0.0.1/checkout");
        assertFalse(service.isChannelAvailableForCheckout(channel));

        channelConfig.setCheckoutBaseUrl("https://payments.example.com/checkout");
        assertTrue(service.isChannelAvailableForCheckout(channel));
    }

    @Test
    void nonProductionCheckoutHidesStripeWithoutSecretKey() {
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("STRIPE");
        channel.setProvider("STRIPE");
        channel.setEnabled(true);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("stripe.secret-key", "")).thenReturn("");

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService(channelConfig, runtimeConfig));

        assertFalse(service.isChannelAvailableForCheckout(channel));

        when(runtimeConfig.getString("stripe.secret-key", "")).thenReturn("sk_test_1234567890");
        assertTrue(service.isChannelAvailableForCheckout(channel));
    }

    @Test
    void productionCheckoutRequiresSafeStripeRuntimeConfig() {
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("STRIPE");
        channel.setProvider("STRIPE");
        channel.setEnabled(true);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService(channelConfig, runtimeConfig));

        when(runtimeConfig.getString("stripe.secret-key", "")).thenReturn("sk_live_123");
        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("stripe.checkout-success-url", "http://localhost:3000/profile?payment=success")).thenReturn("https://shop.example.com/profile?payment=success");
        when(runtimeConfig.getString("stripe.checkout-cancel-url", "http://localhost:3000/cart?payment=cancelled")).thenReturn("https://shop.example.com/cart?payment=cancelled");
        assertFalse(service.isChannelAvailableForCheckout(channel));

        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn("whsec_live_123");
        assertTrue(service.isChannelAvailableForCheckout(channel));
    }

    @Test
    void productionCheckoutRequiresSafeGenericApiUrls() {
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("SPEI");
        channel.setProvider("GENERIC_API");
        channel.setRefundMode("GENERIC_API");
        channel.setCreateUrl("https://payments.example.com/create");
        channel.setRefundUrl("http://payments.example.com/refund");
        channel.setEnabled(true);

        PaymentService service = paymentServiceForChannelAvailability(channelConfig);

        assertFalse(service.isChannelAvailableForCheckout(channel));

        channel.setRefundUrl("https://payments.example.com/refund");
        assertTrue(service.isChannelAvailableForCheckout(channel));
    }

    @Test
    void genericApiPaymentCreateSendsIdempotencyKey() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("SPEI");
        channel.setProvider("GENERIC_API");
        channel.setCreateUrl("https://93.184.216.34/create");
        channel.setEnabled(true);
        channelConfig.setChannels(List.of(channel));

        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605270001");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));

        when(orderService.getOrderByIdForUpdate(42L)).thenReturn(order);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(false);
        when(runtimeConfig.getLong("payment.timeout-minutes", 30)).thenReturn(30L);
        when(runtimeConfig.getString("payment.success-url", "http://localhost:3000/profile?payment=success")).thenReturn("https://shop.example.com/profile?payment=success");
        when(runtimeConfig.getString("payment.cancel-url", "http://localhost:3000/cart?payment=cancelled")).thenReturn("https://shop.example.com/cart?payment=cancelled");
        when(runtimeConfig.getBoolean("traffic.circuit-breaker.enabled", true)).thenReturn(false);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService(channelConfig, runtimeConfig));
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        RestTemplate restTemplate = (RestTemplate) ReflectionTestUtils.getField(service, "restTemplate");
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        server.expect(requestTo("https://93.184.216.34/create"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Idempotency-Key", "payment-create-42-SPEI"))
                .andExpect(jsonPath("$.idempotencyKey").value("payment-create-42-SPEI"))
                .andRespond(withSuccess(
                        "{\"status\":\"CREATED\",\"paymentUrl\":\"https://93.184.216.34/pay/abc\",\"transactionId\":\"gw-txn-42\"}",
                        MediaType.APPLICATION_JSON));

        PaymentCreateRequest request = new PaymentCreateRequest();
        request.setOrderId(42L);
        request.setChannel("SPEI");

        Payment payment = service.createPayment(request);

        assertEquals("gw-txn-42", payment.getTransactionId());
        server.verify();
        verify(paymentRepository).insert(any(Payment.class));
    }

    @Test
    void genericApiPaymentCreateRetriesTransientGatewayFailureWithSameIdempotencyKey() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("SPEI");
        channel.setProvider("GENERIC_API");
        channel.setCreateUrl("https://93.184.216.34/create");
        channel.setEnabled(true);
        channelConfig.setChannels(List.of(channel));

        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605270001");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));

        when(orderService.getOrderByIdForUpdate(42L)).thenReturn(order);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(false);
        when(runtimeConfig.getLong("payment.timeout-minutes", 30)).thenReturn(30L);
        when(runtimeConfig.getString("payment.success-url", "http://localhost:3000/profile?payment=success")).thenReturn("https://shop.example.com/profile?payment=success");
        when(runtimeConfig.getString("payment.cancel-url", "http://localhost:3000/cart?payment=cancelled")).thenReturn("https://shop.example.com/cart?payment=cancelled");
        when(runtimeConfig.getBoolean("traffic.circuit-breaker.enabled", true)).thenReturn(false);
        when(runtimeConfig.getInt("payment.gateway-http-max-attempts", 3)).thenReturn(2);
        when(runtimeConfig.getLong("payment.gateway-http-retry-initial-delay-ms", 500L)).thenReturn(0L);
        when(runtimeConfig.getLong("payment.gateway-http-retry-max-delay-ms", 5000L)).thenReturn(0L);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService(channelConfig, runtimeConfig));
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        RestTemplate restTemplate = (RestTemplate) ReflectionTestUtils.getField(service, "restTemplate");
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        server.expect(requestTo("https://93.184.216.34/create"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Idempotency-Key", "payment-create-42-SPEI"))
                .andExpect(jsonPath("$.idempotencyKey").value("payment-create-42-SPEI"))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR));
        server.expect(requestTo("https://93.184.216.34/create"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Idempotency-Key", "payment-create-42-SPEI"))
                .andExpect(jsonPath("$.idempotencyKey").value("payment-create-42-SPEI"))
                .andRespond(withSuccess(
                        "{\"status\":\"CREATED\",\"paymentUrl\":\"https://93.184.216.34/pay/retry\",\"transactionId\":\"gw-txn-retry\"}",
                        MediaType.APPLICATION_JSON));

        PaymentCreateRequest request = new PaymentCreateRequest();
        request.setOrderId(42L);
        request.setChannel("SPEI");

        Payment payment = service.createPayment(request);

        assertEquals("gw-txn-retry", payment.getTransactionId());
        server.verify();
        verify(paymentRepository).insert(any(Payment.class));
    }

    @Test
    void genericApiPaymentCreateDoesNotRetryNonTransientGatewayClientError() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("SPEI");
        channel.setProvider("GENERIC_API");
        channel.setCreateUrl("https://93.184.216.34/create");
        channel.setEnabled(true);
        channelConfig.setChannels(List.of(channel));

        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605270001");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));

        when(orderService.getOrderByIdForUpdate(42L)).thenReturn(order);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(false);
        when(runtimeConfig.getLong("payment.timeout-minutes", 30)).thenReturn(30L);
        when(runtimeConfig.getString("payment.success-url", "http://localhost:3000/profile?payment=success")).thenReturn("https://shop.example.com/profile?payment=success");
        when(runtimeConfig.getString("payment.cancel-url", "http://localhost:3000/cart?payment=cancelled")).thenReturn("https://shop.example.com/cart?payment=cancelled");
        when(runtimeConfig.getBoolean("traffic.circuit-breaker.enabled", true)).thenReturn(false);
        when(runtimeConfig.getInt("payment.gateway-http-max-attempts", 3)).thenReturn(3);
        when(runtimeConfig.getLong("payment.gateway-http-retry-initial-delay-ms", 500L)).thenReturn(0L);
        when(runtimeConfig.getLong("payment.gateway-http-retry-max-delay-ms", 5000L)).thenReturn(0L);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService(channelConfig, runtimeConfig));
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        RestTemplate restTemplate = (RestTemplate) ReflectionTestUtils.getField(service, "restTemplate");
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        server.expect(requestTo("https://93.184.216.34/create"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Idempotency-Key", "payment-create-42-SPEI"))
                .andRespond(withStatus(HttpStatus.BAD_REQUEST)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":\"invalid merchant secret=raw-provider-detail\"}"));

        PaymentCreateRequest request = new PaymentCreateRequest();
        request.setOrderId(42L);
        request.setChannel("SPEI");

        IllegalStateException ex = assertThrows(IllegalStateException.class, () -> service.createPayment(request));

        assertEquals("Gateway create payment request failed: HTTP 400", ex.getMessage());
        assertFalse(ex.getMessage().contains("93.184.216.34"));
        assertFalse(ex.getMessage().contains("raw-provider-detail"));
        server.verify();
        verify(paymentRepository, never()).insert(any(Payment.class));
    }

    @Test
    void duplicatePaymentCreateRaceReturnsExistingPayment() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("OXXO");
        channel.setProvider("REDIRECT");
        channel.setEnabled(true);
        channelConfig.setChannels(List.of(channel));
        channelConfig.setCheckoutBaseUrl("https://93.184.216.34/checkout");
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605270001");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));
        Payment racedPayment = new Payment();
        racedPayment.setId(9L);
        racedPayment.setOrderId(42L);
        racedPayment.setOrderNo(order.getOrderNo());
        racedPayment.setAmount(order.getTotalAmount());
        racedPayment.setChannel("OXXO");
        racedPayment.setStatus("PENDING");

        when(orderService.getOrderByIdForUpdate(42L)).thenReturn(order);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(false);
        when(runtimeConfig.getString("payment.success-url", "http://localhost:3000/profile?payment=success")).thenReturn("https://shop.example.com/profile?payment=success");
        when(runtimeConfig.getString("payment.cancel-url", "http://localhost:3000/cart?payment=cancelled")).thenReturn("https://shop.example.com/cart?payment=cancelled");
        when(runtimeConfig.getLong("payment.timeout-minutes", 30)).thenReturn(30L);
        doThrow(new DataIntegrityViolationException("duplicate order channel")).when(paymentRepository).insert(any(Payment.class));
        when(paymentRepository.findByOrderIdAndChannel(42L, "OXXO")).thenReturn(null, racedPayment);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService(channelConfig, runtimeConfig));
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        PaymentCreateRequest request = new PaymentCreateRequest();
        request.setOrderId(42L);
        request.setChannel("OXXO");

        Payment result = service.createPayment(request);

        assertEquals(9L, result.getId());
    }

    @Test
    void cancellingPendingPaymentOrderClosesPendingPaymentRecords() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        Order order = new Order();
        order.setId(42L);
        order.setStatus("PENDING_PAYMENT");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "CANCELLED")).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "cartItemMapper", mock(CartItemMapper.class));
        ReflectionTestUtils.setField(service, "couponService", mock(CouponService.class));

        service.cancelOrder(42L);

        verify(paymentRepository).markPendingCancelledByOrderId(42L);
    }

    @Test
    void cancellingPendingPaymentOrderReleasesCouponFromPreUpdateStatus() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        CouponService couponService = mock(CouponService.class);
        Order order = new Order();
        order.setId(42L);
        order.setStatus("PENDING_PAYMENT");
        order.setUserCouponId(6L);

        when(orderRepository.findById(42L)).thenReturn(order);
        org.mockito.Mockito.doAnswer(invocation -> {
            order.setStatus("CANCELLED");
            return 1;
        }).when(orderRepository).updateStatusIfCurrent(42L, "PENDING_PAYMENT", "CANCELLED");

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "cartItemMapper", mock(CartItemMapper.class));
        ReflectionTestUtils.setField(service, "couponService", couponService);

        service.cancelOrder(42L);

        verify(couponService).releaseUsedCoupon(6L, 42L);
    }

    @Test
    void expiringOlderPaymentDoesNotCancelOrderWhenAnotherPaymentIsStillActive() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setStatus("PENDING");
        payment.setExpiresAt(LocalDateTime.now().minusMinutes(1));

        when(paymentRepository.findById(9L)).thenReturn(payment);
        when(paymentRepository.markExpired(9L)).thenReturn(1);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(42L)).thenReturn(List.of(new Payment()));
        when(paymentRepository.countActivePendingByOrderId(42L)).thenReturn(1L);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);

        service.expireSinglePendingPayment(9L);

        InOrder locks = inOrder(orderService, paymentRepository);
        locks.verify(orderService).getOrderByIdForUpdate(42L);
        locks.verify(paymentRepository).findActivePendingByOrderIdForUpdate(42L);
        verify(paymentRepository).markExpired(9L);
        verify(orderService, never()).cancelOrder(42L);
        verify(orderService, never()).cancelOrderForPaymentExpiry(42L);
    }

    @Test
    void staleExpiryDoesNotExpireTheSamePaymentAfterItWasRefreshed() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        Payment stale = expiredPendingPayment(9L, 42L, "SO-42");
        Payment refreshed = new Payment();
        refreshed.setId(9L);
        refreshed.setOrderId(42L);
        refreshed.setStatus("PENDING");
        refreshed.setExpiresAt(LocalDateTime.now().plusMinutes(20));
        when(paymentRepository.findById(9L)).thenReturn(stale);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(42L)).thenReturn(List.of(refreshed));

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        service.expireSinglePendingPayment(9L);

        verify(paymentRepository, never()).markExpired(9L);
        verify(orderService, never()).cancelOrderForPaymentExpiry(42L);
    }

    @Test
    void staleProviderExpiryDoesNotExpireARefreshedPaymentSession() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        Payment stale = expiredPendingPayment(9L, 42L, "SO-42");
        stale.setProviderReference("old-session");
        Payment refreshed = new Payment();
        refreshed.setId(9L);
        refreshed.setOrderId(42L);
        refreshed.setStatus("PENDING");
        refreshed.setProviderReference("new-session");
        refreshed.setExpiresAt(LocalDateTime.now().plusMinutes(20));
        when(paymentRepository.findActivePendingByOrderIdForUpdate(42L)).thenReturn(List.of(refreshed));

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.invokeMethod(service, "expirePayment", stale, true);

        verify(paymentRepository, never()).markExpired(9L);
        verify(orderService, never()).cancelOrderForPaymentExpiry(42L);
    }

    @Test
    void providerExpiryStillExpiresTheCurrentActiveSession() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setStatus("PENDING");
        payment.setProviderReference("current-session");
        payment.setExpiresAt(LocalDateTime.now().plusMinutes(20));
        when(paymentRepository.findActivePendingByOrderIdForUpdate(42L)).thenReturn(List.of(payment));
        when(paymentRepository.markExpired(9L)).thenReturn(1);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.invokeMethod(service, "expirePayment", payment, true);

        verify(orderService).cancelOrderForPaymentExpiry(42L);
        verify(paymentRepository).markExpired(9L);
    }

    @Test
    void expiringLastPendingPaymentClaimsOrderBeforeMarkingPaymentExpired() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        CouponService couponService = mock(CouponService.class);
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setStatus("PENDING");
        payment.setExpiresAt(LocalDateTime.now().minusMinutes(1));
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        order.setStatus("PENDING_PAYMENT");

        when(paymentRepository.findById(9L)).thenReturn(payment);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(42L)).thenReturn(List.of());
        when(paymentRepository.countActivePendingByOrderId(42L)).thenReturn(0L);
        when(orderRepository.findById(42L)).thenReturn(order);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "CANCELLED")).thenReturn(1);
        when(paymentRepository.markExpired(9L)).thenReturn(1);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);

        service.expireSinglePendingPayment(9L);

        InOrder inOrder = inOrder(orderRepository, paymentRepository);
        inOrder.verify(paymentRepository).findCancellationBlockerForUpdate(42L);
        inOrder.verify(orderRepository).updateStatusIfCurrent(42L, "PENDING_PAYMENT", "CANCELLED");
        inOrder.verify(paymentRepository).markExpired(9L);
        inOrder.verify(paymentRepository).markPendingCancelledByOrderId(42L);
    }

    @Test
    void expirePendingPaymentsLogsRowFailuresAndContinues(CapturedOutput output) {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        Payment failedPayment = new Payment();
        failedPayment.setId(9L);
        failedPayment.setOrderId(42L);
        failedPayment.setOrderNo("SO202605180001");
        failedPayment.setStatus("PENDING");
        failedPayment.setExpiresAt(LocalDateTime.now().minusMinutes(2));
        Payment nextPayment = new Payment();
        nextPayment.setId(10L);
        nextPayment.setOrderId(43L);
        nextPayment.setOrderNo("SO202605180002");
        nextPayment.setStatus("PENDING");
        nextPayment.setExpiresAt(LocalDateTime.now().minusMinutes(2));

        when(paymentRepository.findExpiredPending(isNull(), eq(500))).thenReturn(List.of(failedPayment, nextPayment));
        when(paymentRepository.findById(9L)).thenReturn(failedPayment);
        when(paymentRepository.findById(10L)).thenReturn(nextPayment);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(42L)).thenThrow(new IllegalStateException("database unavailable"));
        when(paymentRepository.countActivePendingByOrderId(42L)).thenThrow(new IllegalStateException("database unavailable"));
        when(paymentRepository.findActivePendingByOrderIdForUpdate(43L)).thenReturn(List.of(new Payment()));
        when(paymentRepository.countActivePendingByOrderId(43L)).thenReturn(1L);
        when(paymentRepository.markExpired(10L)).thenReturn(1);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);

        service.expirePendingPayments();

        verify(paymentRepository).markExpired(10L);
        String logs = capturedLogs(output);
        assertTrue(logs.contains("Payment expiry scan skipped payment after failure"));
        assertTrue(logs.contains("paymentId=9"));
        assertTrue(logs.contains("orderNo=SO202605180001"));
    }

    @Test
    void expirePendingPaymentsPagesByLastSeenPaymentId() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Payment firstPayment = expiredPendingPayment(1L, 101L, "SO202605180101");
        Payment secondPayment = expiredPendingPayment(2L, 102L, "SO202605180102");
        Payment thirdPayment = expiredPendingPayment(3L, 103L, "SO202605180103");

        when(runtimeConfig.getInt("payment.expiry-scan-batch-size", 500)).thenReturn(2);
        when(paymentRepository.findExpiredPending(isNull(), eq(2))).thenReturn(List.of(firstPayment, secondPayment));
        when(paymentRepository.findExpiredPending(eq(2L), eq(2))).thenReturn(List.of(thirdPayment));
        when(paymentRepository.findById(1L)).thenReturn(firstPayment);
        when(paymentRepository.findById(2L)).thenReturn(secondPayment);
        when(paymentRepository.findById(3L)).thenReturn(thirdPayment);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(101L)).thenReturn(List.of(new Payment()));
        when(paymentRepository.countActivePendingByOrderId(101L)).thenReturn(1L);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(102L)).thenReturn(List.of(new Payment()));
        when(paymentRepository.countActivePendingByOrderId(102L)).thenReturn(1L);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(103L)).thenReturn(List.of(new Payment()));
        when(paymentRepository.countActivePendingByOrderId(103L)).thenReturn(1L);
        when(paymentRepository.markExpired(1L)).thenReturn(1);
        when(paymentRepository.markExpired(2L)).thenReturn(1);
        when(paymentRepository.markExpired(3L)).thenReturn(1);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        service.expirePendingPayments();

        verify(paymentRepository).findExpiredPending(isNull(), eq(2));
        verify(paymentRepository).findExpiredPending(eq(2L), eq(2));
        verify(paymentRepository, never()).findExpiredPending(eq(3L), eq(2));
        verify(paymentRepository).markExpired(1L);
        verify(paymentRepository).markExpired(2L);
        verify(paymentRepository).markExpired(3L);
    }

    @Test
    void expiringPaymentLogsOrderCancellationRace(CapturedOutput output) {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setStatus("PENDING");
        payment.setExpiresAt(LocalDateTime.now().minusMinutes(2));

        when(paymentRepository.findById(9L)).thenReturn(payment);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(42L)).thenReturn(List.of());
        when(paymentRepository.countActivePendingByOrderId(42L)).thenReturn(0L);
        when(paymentRepository.markExpired(9L)).thenReturn(1);
        doThrow(new IllegalStateException("Order is not pending payment"))
                .when(orderService).cancelOrderForPaymentExpiry(42L);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);

        service.expireSinglePendingPayment(9L);

        verify(paymentRepository).markExpired(9L);
        verify(paymentRepository, never()).markPendingCancelledByOrderId(42L);
        String logs = capturedLogs(output);
        assertTrue(logs.contains("Payment expiry skipped order cancellation because order state changed"));
        assertTrue(logs.contains("paymentId=9"));
        assertTrue(logs.contains("Order is not pending payment"));
    }

    @Test
    void unpaidOrderExpirySkipsCancellationWhenANewPendingPaymentIsActive() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Order order = new Order();
        order.setId(42L);
        order.setStatus("PENDING_PAYMENT");
        order.setCreatedAt(LocalDateTime.now().minusMinutes(40));

        when(orderRepository.findByIdForUpdate(42L)).thenReturn(order);
        when(runtimeConfig.getLong("order.unpaid-timeout-minutes", 30)).thenReturn(30L);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(42L)).thenReturn(List.of(new Payment()));
        when(paymentRepository.countActivePendingByOrderId(42L)).thenReturn(1L);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        service.cancelSingleExpiredOrder(42L);

        InOrder checks = inOrder(orderRepository, paymentRepository);
        checks.verify(orderRepository).findByIdForUpdate(42L);
        checks.verify(paymentRepository).countActivePendingByOrderId(42L);
        verify(orderRepository, never()).updateStatusIfCurrent(eq(42L), eq("PENDING_PAYMENT"), eq("CANCELLED"));
        verify(paymentRepository, never()).findPendingByOrderId(42L);
    }

    @Test
    void paymentCreationRejectsAnOrderCancelledBeforeItsLockIsAcquired() {
        OrderService orderService = mock(OrderService.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        Order cancelled = new Order();
        cancelled.setId(42L);
        cancelled.setOrderNo("SO-CANCELLED-42");
        cancelled.setTotalAmount(new BigDecimal("88.00"));
        cancelled.setStatus("CANCELLED");
        when(orderService.getOrderByIdForUpdate(42L)).thenReturn(cancelled);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        PaymentCreateRequest request = new PaymentCreateRequest();
        request.setOrderId(42L);

        IllegalStateException error = assertThrows(IllegalStateException.class, () -> service.createPayment(request));
        assertEquals("Only pending-payment orders can create payment", error.getMessage());
        verifyNoInteractions(paymentRepository);
    }

    @Test
    void checkoutRejectsUnavailablePaymentChannelBeforeCreatingOrder() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        CartItemMapper cartItemMapper = mock(CartItemMapper.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelAvailabilityService availabilityService = mock(PaymentChannelAvailabilityService.class);
        when(runtimeConfig.getInt("order.max-checkout-lines", 80)).thenReturn(80);
        when(runtimeConfig.getInt("order.shipping-address-max-chars", 500)).thenReturn(500);
        when(runtimeConfig.getInt("order.payment-method-max-chars", 40)).thenReturn(40);
        when(availabilityService.requireAvailableForCheckout("STRIPE"))
                .thenThrow(new IllegalStateException("Payment channel is not configured for checkout"));

        CheckoutRequest request = new CheckoutRequest();
        request.setUserId(7L);
        request.setCartItemIds(List.of(1L));
        request.setShippingAddress("100 Pet Commerce St");
        request.setPaymentMethod("STRIPE");

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "cartItemMapper", cartItemMapper);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "couponService", couponService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService);

        assertThrows(IllegalStateException.class, () -> service.checkout(request));

        verify(availabilityService).requireAvailableForCheckout("STRIPE");
        verifyNoInteractions(orderRepository, orderItemRepository, cartItemMapper, productRepository, couponService);
    }

    @Test
    void guestCheckoutRejectsUnavailablePaymentChannelBeforeCreatingOrder() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelAvailabilityService availabilityService = mock(PaymentChannelAvailabilityService.class);
        ProductVariantService productVariantService = mock(ProductVariantService.class);
        when(runtimeConfig.getInt("order.max-checkout-lines", 80)).thenReturn(80);
        when(runtimeConfig.getInt("order.guest-name-max-chars", 80)).thenReturn(80);
        when(runtimeConfig.getInt("order.guest-phone-max-chars", 40)).thenReturn(40);
        when(runtimeConfig.getInt("order.shipping-address-max-chars", 500)).thenReturn(500);
        when(runtimeConfig.getInt("order.payment-method-max-chars", 40)).thenReturn(40);
        when(runtimeConfig.getInt("order.max-quantity-per-line", 99)).thenReturn(99);
        when(productVariantService.normalizeSpecs(null)).thenReturn(null);
        when(availabilityService.requireAvailableForCheckout("STRIPE"))
                .thenThrow(new IllegalStateException("Payment channel is not configured for checkout"));

        GuestCheckoutItemRequest item = new GuestCheckoutItemRequest();
        item.setProductId(3L);
        item.setQuantity(1);
        GuestCheckoutRequest request = new GuestCheckoutRequest();
        request.setGuestEmail("buyer@example.com");
        request.setGuestName("Buyer");
        request.setGuestPhone("555-0100");
        request.setShippingAddress("100 Pet Commerce St");
        request.setPaymentMethod("STRIPE");
        request.setItems(List.of(item));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService);
        ReflectionTestUtils.setField(service, "productVariantService", productVariantService);

        assertThrows(IllegalStateException.class, () -> service.guestCheckout(request));

        verify(availabilityService).requireAvailableForCheckout("STRIPE");
        verifyNoInteractions(orderRepository, orderItemRepository, productRepository, userRepository);
    }

    @Test
    void checkoutPersistsDiscountedTotalBeforeCouponIsMarkedUsed() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        CartItemMapper cartItemMapper = mock(CartItemMapper.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelAvailabilityService availabilityService = mock(PaymentChannelAvailabilityService.class);

        when(runtimeConfig.getInt("order.max-checkout-lines", 80)).thenReturn(80);
        when(runtimeConfig.getInt("order.shipping-address-max-chars", 500)).thenReturn(500);
        when(runtimeConfig.getInt("order.recipient-name-max-chars", 120)).thenReturn(120);
        when(runtimeConfig.getInt("order.recipient-phone-max-chars", 60)).thenReturn(60);
        when(runtimeConfig.getInt("order.contact-email-max-chars", 160)).thenReturn(160);
        when(runtimeConfig.getInt("order.payment-method-max-chars", 40)).thenReturn(40);
        when(runtimeConfig.getInt("order.max-quantity-per-line", 99)).thenReturn(99);
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00"))).thenReturn(new BigDecimal("9999.00"));
        when(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00"))).thenReturn(new BigDecimal("30.00"));

        CartItem item = new CartItem();
        item.setId(1L);
        item.setUserId(7L);
        item.setProductId(3L);
        item.setQuantity(2);
        item.setPrice(new BigDecimal("50.00"));
        Product product = new Product();
        product.setId(3L);
        product.setName("Harness");
        product.setPrice(new BigDecimal("50.00"));
        product.setStock(10);
        product.setStatus("ACTIVE");
        product.setFreeShipping(false);

        when(cartItemMapper.findByIds(List.of(1L))).thenReturn(List.of(item));
        when(cartItemMapper.findByIdsForUpdate(List.of(1L))).thenReturn(List.of(item));
        when(productRepository.findAllByIdForUpdate(List.of(3L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(3L, 2)).thenReturn(1);
        when(couponService.quote(eq(7L), any(), any(), eq(6L), eq(true))).thenReturn(
                new com.example.shop.dto.CouponQuoteResponse(
                        new BigDecimal("100.00"),
                        new BigDecimal("20.00"),
                        new BigDecimal("80.00"),
                        6L,
                        List.of()));
        when(couponService.useCoupon(eq(7L), eq(6L), any(), any(), eq(new BigDecimal("100.00")), eq(42L)))
                .thenReturn(new CouponService.AppliedCoupon(6L, 5L, "Spring coupon", new BigDecimal("20.00")));
        org.mockito.Mockito.doAnswer(invocation -> {
            Order order = invocation.getArgument(0);
            order.setId(42L);
            return null;
        }).when(orderRepository).insert(any(Order.class));

        CheckoutRequest request = new CheckoutRequest();
        request.setUserId(7L);
        request.setCartItemIds(List.of(1L));
        request.setUserCouponId(6L);
        request.setShippingAddress("100 Pet Commerce St");
        request.setPaymentMethod("STRIPE");

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "cartItemMapper", cartItemMapper);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "couponService", couponService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService);
        ReflectionTestUtils.setField(service, "productVariantService", new ProductVariantService());

        service.checkout(request);

        ArgumentCaptor<Order> insertedOrder = ArgumentCaptor.forClass(Order.class);
        verify(orderRepository).insert(insertedOrder.capture());
        assertEquals(new BigDecimal("100.00"), insertedOrder.getValue().getOriginalAmount());
        assertEquals(new BigDecimal("20.00"), insertedOrder.getValue().getDiscountAmount());
        assertEquals(new BigDecimal("30.00"), insertedOrder.getValue().getShippingFee());
        assertEquals(new BigDecimal("110.00"), insertedOrder.getValue().getTotalAmount());
        verify(couponService).useCoupon(eq(7L), eq(6L), any(), any(), eq(new BigDecimal("100.00")), eq(42L));
        verify(orderRepository).update(any(Order.class));
        verify(productRepository, never()).findAllById(List.of(3L));
    }

    @Test
    void checkoutQuoteWaivesShippingForProductFreeShippingBelowGlobalThreshold() {
        CartItemMapper cartItemMapper = mock(CartItemMapper.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);

        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(new BigDecimal("899.00"));
        when(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00")))
                .thenReturn(new BigDecimal("30.00"));

        CartItem item = new CartItem();
        item.setId(10L);
        item.setUserId(7L);
        item.setProductId(3L);
        item.setQuantity(1);
        item.setPrice(new BigDecimal("129.90"));

        Product product = new Product();
        product.setId(3L);
        product.setName("PawPilot Smart Pet Feeder 4L");
        product.setPrice(new BigDecimal("129.90"));
        product.setStock(10);
        product.setStatus("ACTIVE");
        product.setFreeShipping(true);
        product.setFreeShippingThreshold(new BigDecimal("899.00"));

        when(cartItemMapper.findByIds(List.of(10L))).thenReturn(List.of(item));
        when(productRepository.findAllById(List.of(3L))).thenReturn(List.of(product));
        when(couponService.quote(eq(7L), any(), any(), eq(null), eq(true))).thenReturn(
                new CouponQuoteResponse(
                        new BigDecimal("129.90"),
                        BigDecimal.ZERO,
                        new BigDecimal("129.90"),
                        null,
                        List.of()));

        CouponQuoteRequest request = new CouponQuoteRequest();
        request.setUserId(7L);
        request.setCartItemIds(List.of(10L));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "cartItemMapper", cartItemMapper);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "couponService", couponService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "productVariantService", new ProductVariantService());

        CouponQuoteResponse quote = service.quoteCheckout(request);

        assertEquals(0, quote.getShippingFee().compareTo(BigDecimal.ZERO));
        assertEquals(new BigDecimal("129.90"), quote.getPayableAmount());
    }

    @Test
    void checkoutUsesAuthoritativeProductPriceInsteadOfCartSnapshotPrice() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        CartItemMapper cartItemMapper = mock(CartItemMapper.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelAvailabilityService availabilityService = mock(PaymentChannelAvailabilityService.class);

        when(runtimeConfig.getInt("order.max-checkout-lines", 80)).thenReturn(80);
        when(runtimeConfig.getInt("order.shipping-address-max-chars", 500)).thenReturn(500);
        when(runtimeConfig.getInt("order.recipient-name-max-chars", 120)).thenReturn(120);
        when(runtimeConfig.getInt("order.recipient-phone-max-chars", 60)).thenReturn(60);
        when(runtimeConfig.getInt("order.contact-email-max-chars", 160)).thenReturn(160);
        when(runtimeConfig.getInt("order.payment-method-max-chars", 40)).thenReturn(40);
        when(runtimeConfig.getInt("order.max-quantity-per-line", 99)).thenReturn(99);
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00"))).thenReturn(new BigDecimal("9999.00"));
        when(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00"))).thenReturn(new BigDecimal("30.00"));

        CartItem item = new CartItem();
        item.setId(1L);
        item.setUserId(7L);
        item.setProductId(3L);
        item.setQuantity(2);
        item.setPrice(new BigDecimal("0.01"));
        Product product = new Product();
        product.setId(3L);
        product.setName("Harness");
        product.setPrice(new BigDecimal("50.00"));
        product.setStock(10);
        product.setStatus("ACTIVE");
        product.setFreeShipping(false);

        when(cartItemMapper.findByIds(List.of(1L))).thenReturn(List.of(item));
        when(cartItemMapper.findByIdsForUpdate(List.of(1L))).thenReturn(List.of(item));
        when(productRepository.findAllByIdForUpdate(List.of(3L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(3L, 2)).thenReturn(1);
        when(couponService.quote(eq(7L), any(), any(), eq(null), eq(true))).thenAnswer(invocation -> {
            @SuppressWarnings("unchecked")
            List<CartItem> quotedItems = invocation.getArgument(1, List.class);
            BigDecimal subtotal = quotedItems.stream()
                    .map(quotedItem -> quotedItem.getPrice().multiply(BigDecimal.valueOf(quotedItem.getQuantity())))
                    .reduce(BigDecimal.ZERO, BigDecimal::add)
                    .setScale(2);
            return new com.example.shop.dto.CouponQuoteResponse(
                    subtotal,
                    BigDecimal.ZERO,
                    subtotal,
                    null,
                    List.of());
        });
        org.mockito.Mockito.doAnswer(invocation -> {
            Order order = invocation.getArgument(0);
            order.setId(42L);
            return null;
        }).when(orderRepository).insert(any(Order.class));

        CheckoutRequest request = new CheckoutRequest();
        request.setUserId(7L);
        request.setCartItemIds(List.of(1L));
        request.setShippingAddress("100 Pet Commerce St");
        request.setPaymentMethod("STRIPE");

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "cartItemMapper", cartItemMapper);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "couponService", couponService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService);
        ReflectionTestUtils.setField(service, "productVariantService", new ProductVariantService());

        service.checkout(request);

        ArgumentCaptor<Order> insertedOrder = ArgumentCaptor.forClass(Order.class);
        verify(orderRepository).insert(insertedOrder.capture());
        assertEquals(new BigDecimal("100.00"), insertedOrder.getValue().getOriginalAmount());
        assertEquals(new BigDecimal("130.00"), insertedOrder.getValue().getTotalAmount());

        ArgumentCaptor<List<OrderItem>> insertedItems = ArgumentCaptor.forClass(List.class);
        verify(orderItemRepository).insertBatch(insertedItems.capture());
        assertEquals(new BigDecimal("50.00"), insertedItems.getValue().get(0).getPrice());
        verify(cartItemMapper).deleteByIds(List.of(1L));
    }

    @Test
    void guestCheckoutReusesLockedProductsForShippingFee() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelAvailabilityService availabilityService = mock(PaymentChannelAvailabilityService.class);
        ProductVariantService productVariantService = mock(ProductVariantService.class);

        when(runtimeConfig.getInt("order.max-checkout-lines", 80)).thenReturn(80);
        when(runtimeConfig.getInt("order.guest-name-max-chars", 80)).thenReturn(80);
        when(runtimeConfig.getInt("order.guest-phone-max-chars", 40)).thenReturn(40);
        when(runtimeConfig.getInt("order.shipping-address-max-chars", 500)).thenReturn(500);
        when(runtimeConfig.getInt("order.payment-method-max-chars", 40)).thenReturn(40);
        when(runtimeConfig.getInt("order.max-quantity-per-line", 99)).thenReturn(99);
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00"))).thenReturn(new BigDecimal("9999.00"));
        when(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00"))).thenReturn(new BigDecimal("30.00"));

        Product product = new Product();
        product.setId(3L);
        product.setName("Harness");
        product.setPrice(new BigDecimal("50.00"));
        product.setStock(10);
        product.setStatus("ACTIVE");
        product.setFreeShipping(false);

        when(userRepository.findByEmail("buyer@example.com")).thenReturn(Optional.empty());
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(invocation -> {
            User user = invocation.getArgument(0);
            user.setId(77L);
            return user;
        });
        when(productRepository.findAllByIdForUpdate(List.of(3L))).thenReturn(List.of(product));
        when(productRepository.decreaseStock(3L, 2)).thenReturn(1);
        when(productVariantService.normalizeSpecs(null)).thenReturn(null);
        when(productVariantService.resolveStock(product, null)).thenReturn(10);
        when(productVariantService.resolvePrice(product, null)).thenReturn(new BigDecimal("50.00"));
        org.mockito.Mockito.doAnswer(invocation -> {
            Order order = invocation.getArgument(0);
            order.setId(42L);
            return null;
        }).when(orderRepository).insert(any(Order.class));

        GuestCheckoutItemRequest item = new GuestCheckoutItemRequest();
        item.setProductId(3L);
        item.setQuantity(2);
        GuestCheckoutRequest request = new GuestCheckoutRequest();
        request.setGuestEmail("buyer@example.com");
        request.setGuestName("Buyer");
        request.setGuestPhone("555-0100");
        request.setShippingAddress("100 Pet Commerce St");
        request.setPaymentMethod("STRIPE");
        request.setItems(List.of(item));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService);
        ReflectionTestUtils.setField(service, "productVariantService", productVariantService);

        service.guestCheckout(request);

        ArgumentCaptor<Order> insertedOrder = ArgumentCaptor.forClass(Order.class);
        verify(orderRepository).insert(insertedOrder.capture());
        assertEquals(new BigDecimal("100.00"), insertedOrder.getValue().getOriginalAmount());
        assertEquals(new BigDecimal("30.00"), insertedOrder.getValue().getShippingFee());
        assertEquals(new BigDecimal("130.00"), insertedOrder.getValue().getTotalAmount());
        verify(productRepository).findAllByIdForUpdate(List.of(3L));
        verify(productRepository, never()).findAllById(List.of(3L));
    }

    private PaymentService paymentServiceForChannelAvailability(PaymentChannelConfig channelConfig) {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");
        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService", availabilityService(channelConfig, runtimeConfig));
        return service;
    }

    private PaymentChannelAvailabilityService availabilityService(PaymentChannelConfig channelConfig, RuntimeConfigService runtimeConfig) {
        return new PaymentChannelAvailabilityService(channelConfig, runtimeConfig);
    }

    private String stripeCheckoutSessionCompletedPayload(String sessionId,
                                                         String paymentIntentId,
                                                         long amountTotal,
                                                         String currency) {
        return "{"
                + "\"id\":\"evt_test_checkout_completed\","
                + "\"object\":\"event\","
                + "\"api_version\":\"" + Stripe.API_VERSION + "\","
                + "\"created\":1770000000,"
                + "\"livemode\":false,"
                + "\"pending_webhooks\":1,"
                + "\"type\":\"checkout.session.completed\","
                + "\"data\":{\"object\":{"
                + "\"id\":\"" + sessionId + "\","
                + "\"object\":\"checkout.session\","
                + "\"amount_total\":" + amountTotal + ","
                + "\"currency\":\"" + currency + "\","
                + "\"mode\":\"payment\","
                + "\"payment_intent\":\"" + paymentIntentId + "\","
                + "\"payment_status\":\"paid\","
                + "\"status\":\"complete\""
                + "}}"
                + "}";
    }

    private String stripeSignatureHeader(String payload, String secret) {
        return stripeSignatureHeader(payload, secret, Instant.now().getEpochSecond());
    }

    private String stripeSignatureHeader(String payload, String secret, long timestamp) {
        String signedPayload = timestamp + "." + payload;
        return "t=" + timestamp + ",v1=" + hmacSha256Hex(signedPayload, secret);
    }

    private String mercadoPagoSignatureHeader(String dataId, String requestId, String secret) {
        return mercadoPagoSignatureHeader(dataId, requestId, secret, Instant.now().getEpochSecond());
    }

    private String mercadoPagoSignatureHeader(String dataId, String requestId, String secret, long timestamp) {
        String manifest = "id:" + dataId + ";request-id:" + requestId + ";ts:" + timestamp + ";";
        return "ts=" + timestamp + ",v1=" + hmacSha256Hex(manifest, secret);
    }

    private String hmacSha256Hex(String value, String secret) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] hash = mac.doFinal(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder builder = new StringBuilder();
            for (byte b : hash) {
                builder.append(String.format("%02x", b));
            }
            return builder.toString();
        } catch (Exception e) {
            throw new IllegalStateException("HmacSHA256 is not available", e);
        }
    }

    @Test
    void successfulCallbackCannotPayCancelledOrder() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        Order cancelledOrder = new Order();
        cancelledOrder.setId(42L);
        cancelledOrder.setStatus("CANCELLED");

        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("provider-txn-1");
        request.setProviderReference("provider-ref-1");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(service.expectedSignature(request));

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);
        when(orderService.getOrderById(42L)).thenReturn(cancelledOrder);
        when(orderService.updateOrderStatus(42L, "PENDING_SHIPMENT")).thenReturn(false);

        assertThrows(IllegalStateException.class, () -> service.handleCallback(request));
        verify(paymentRepository, never()).markPaidDetailed(eq(9L), any(), any(), any());
    }

    @Test
    void successfulCallbackAfterLocalPaymentCancellationRequiresReconciliation() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("CANCELLED");
        payment.setAmount(new BigDecimal("88.00"));
        Payment reconcilePayment = new Payment();
        reconcilePayment.setId(9L);
        reconcilePayment.setOrderId(42L);
        reconcilePayment.setOrderNo(payment.getOrderNo());
        reconcilePayment.setChannel(payment.getChannel());
        reconcilePayment.setStatus("RECONCILE_REQUIRED");
        reconcilePayment.setAmount(payment.getAmount());
        reconcilePayment.setTransactionId("provider-txn-1");

        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("provider-txn-1");
        request.setProviderReference("provider-ref-1");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(service.expectedSignature(request));

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);
        when(paymentRepository.markReconcileRequired(eq(9L), eq("provider-txn-1"), eq("provider-ref-1"), any())).thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(reconcilePayment);

        Payment result = service.handleCallback(request);

        assertEquals("RECONCILE_REQUIRED", result.getStatus());
        verify(orderService, never()).updateOrderStatus(42L, "PENDING_SHIPMENT");
        verify(paymentRepository, never()).markPaidDetailed(eq(9L), any(), any(), any());
    }

    @Test
    void genericPaymentCallbackRequiresValidHmacSignatureBeforeStateChanges() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));

        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("provider-txn-1");
        request.setProviderReference("provider-ref-1");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature("forged-internal-call-signature");

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, () -> service.handleCallback(request));

        assertEquals("Invalid payment callback signature", ex.getMessage());
        verify(paymentRepository, never()).markPaidDetailed(eq(9L), any(), any(), any());
        verify(paymentRepository, never()).markReconcileRequired(eq(9L), any(), any(), any());
        verify(orderService, never()).updateOrderStatus(42L, "PENDING_SHIPMENT");
    }

    @Test
    void successfulCallbackAfterOrderCancellationWithPendingPaymentRequiresReconciliation() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("CANCELLED");
        order.setTotalAmount(payment.getAmount());
        Payment reconcilePayment = new Payment();
        reconcilePayment.setId(9L);
        reconcilePayment.setOrderId(42L);
        reconcilePayment.setOrderNo(payment.getOrderNo());
        reconcilePayment.setChannel(payment.getChannel());
        reconcilePayment.setStatus("RECONCILE_REQUIRED");
        reconcilePayment.setAmount(payment.getAmount());
        reconcilePayment.setTransactionId("provider-txn-1");

        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("provider-txn-1");
        request.setProviderReference("provider-ref-1");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(service.expectedSignature(request));

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);
        when(orderService.getOrderById(42L)).thenReturn(order);
        when(paymentRepository.markReconcileRequired(eq(9L), eq("provider-txn-1"), eq("provider-ref-1"), any())).thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(reconcilePayment);

        Payment result = service.handleCallback(request);

        assertEquals("RECONCILE_REQUIRED", result.getStatus());
        verify(orderService, never()).updateOrderStatus(42L, "PENDING_SHIPMENT");
        verify(paymentRepository, never()).markPaidDetailed(eq(9L), any(), any(), any());
    }

    @Test
    void successfulCallbackClaimsOrderBeforeMarkingPaymentPaid() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(payment.getAmount());
        Payment paidPayment = new Payment();
        paidPayment.setId(9L);
        paidPayment.setOrderId(42L);
        paidPayment.setOrderNo(payment.getOrderNo());
        paidPayment.setChannel(payment.getChannel());
        paidPayment.setStatus("PAID");
        paidPayment.setAmount(payment.getAmount());

        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("provider-txn-1");
        request.setProviderReference("provider-ref-1");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(service.expectedSignature(request));

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);
        when(orderService.getOrderById(42L)).thenReturn(order);
        when(orderService.updateOrderStatus(42L, "PENDING_SHIPMENT")).thenReturn(true);
        when(paymentRepository.markPaidDetailed(eq(9L), eq("provider-txn-1"), eq("provider-ref-1"), any())).thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(paidPayment);

        Payment result = service.handleCallback(request);

        assertEquals("PAID", result.getStatus());
        InOrder inOrder = inOrder(orderService, paymentRepository);
        inOrder.verify(orderService).updateOrderStatus(42L, "PENDING_SHIPMENT");
        inOrder.verify(paymentRepository).markPaidDetailed(eq(9L), eq("provider-txn-1"), eq("provider-ref-1"), any());
    }

    @Test
    void successfulCallbackDoesNotMarkPaymentWhenPendingOrderClaimFails() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(payment.getAmount());

        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("provider-txn-1");
        request.setProviderReference("provider-ref-1");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(service.expectedSignature(request));

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);
        when(orderService.getOrderById(42L)).thenReturn(order);
        when(orderService.updateOrderStatus(42L, "PENDING_SHIPMENT")).thenReturn(false);

        assertThrows(IllegalStateException.class, () -> service.handleCallback(request));
        verify(paymentRepository, never()).markPaidDetailed(eq(9L), any(), any(), any());
    }

    @Test
    void successfulCallbackUsesOrderRepositoryCasBeforeMarkingPaymentPaid() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService orderRuntimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        Payment paidPayment = new Payment();
        paidPayment.setId(9L);
        paidPayment.setOrderId(42L);
        paidPayment.setOrderNo(payment.getOrderNo());
        paidPayment.setChannel(payment.getChannel());
        paidPayment.setStatus("PAID");
        paidPayment.setAmount(payment.getAmount());
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(payment.getAmount());

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", orderRuntimeConfig);

        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);
        when(orderRuntimeConfig.getLong("order.return-window-days", 7)).thenReturn(7L);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("provider-txn-1");
        request.setProviderReference("provider-ref-1");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(service.expectedSignature(request));

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);
        when(orderRepository.findByIdForUpdate(42L)).thenReturn(order);
        when(orderRepository.findById(42L)).thenReturn(order);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT")).thenReturn(1);
        when(paymentRepository.markPaidDetailed(eq(9L), eq("provider-txn-1"), eq("provider-ref-1"), any())).thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(paidPayment);

        Payment result = service.handleCallback(request);

        assertEquals("PAID", result.getStatus());
        InOrder inOrder = inOrder(orderRepository, paymentRepository);
        inOrder.verify(orderRepository).findByIdForUpdate(42L);
        inOrder.verify(orderRepository).updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT");
        inOrder.verify(paymentRepository).markPaidDetailed(eq(9L), eq("provider-txn-1"), eq("provider-ref-1"), any());
    }

    @Test
    void stripeWebhookCompletedSessionRequiresStripeSignatureNotInternalCallbackSignature() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn("whsec_test_stripe_webhook_secret_123");

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest internalCallback = new PaymentCallbackRequest();
        internalCallback.setOrderNo("SO202605180001");
        internalCallback.setChannel("STRIPE");
        internalCallback.setTransactionId("pi_test_42");
        internalCallback.setProviderReference("cs_test_42");
        internalCallback.setStatus("SUCCESS");
        internalCallback.setAmount(new BigDecimal("88.00"));
        internalCallback.setCallbackTimestamp(Instant.now().getEpochSecond());
        String internalCallbackSignature = service.expectedSignature(internalCallback);
        String payload = stripeCheckoutSessionCompletedPayload("cs_test_42", "pi_test_42", 8800L, "mxn");

        IllegalArgumentException ex = assertThrows(
                IllegalArgumentException.class,
                () -> service.handleStripeWebhook(payload, internalCallbackSignature)
        );
        assertEquals("Invalid Stripe webhook signature", ex.getMessage());
        assertNotNull(ex.getCause());
        verifyNoInteractions(paymentRepository, orderService);
    }

    @Test
    void stripeWebhookRejectsExpiredTimestampEvenWhenSignatureMatches() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        String webhookSecret = "whsec_test_stripe_webhook_secret_123";

        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn(webhookSecret);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        String payload = stripeCheckoutSessionCompletedPayload("cs_test_42", "pi_test_42", 8800L, "mxn");
        long expiredTimestamp = Instant.now().minusSeconds(600).getEpochSecond();

        IllegalArgumentException ex = assertThrows(
                IllegalArgumentException.class,
                () -> service.handleStripeWebhook(payload, stripeSignatureHeader(payload, webhookSecret, expiredTimestamp))
        );
        assertEquals("Invalid Stripe webhook signature", ex.getMessage());
        assertNotNull(ex.getCause());
        verifyNoInteractions(paymentRepository, orderService);
    }

    @Test
    void stripeWebhookCompletedSessionClaimsOrderBeforeMarkingPaymentPaid() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        String webhookSecret = "whsec_test_stripe_webhook_secret_123";
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("STRIPE");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        payment.setTransactionId("cs_test_42");
        payment.setProviderReference("cs_test_42");
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(payment.getAmount());
        Payment paidPayment = new Payment();
        paidPayment.setId(9L);
        paidPayment.setOrderId(42L);
        paidPayment.setOrderNo(payment.getOrderNo());
        paidPayment.setChannel(payment.getChannel());
        paidPayment.setStatus("PAID");
        paidPayment.setAmount(payment.getAmount());

        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn(webhookSecret);
        when(paymentRepository.findByProviderReference("cs_test_42")).thenReturn(payment);
        when(orderService.getOrderById(42L)).thenReturn(order);
        when(orderService.updateOrderStatus(42L, "PENDING_SHIPMENT")).thenReturn(true);
        when(paymentRepository.markPaidDetailed(eq(9L), eq("pi_test_42"), eq("cs_test_42"), any())).thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(paidPayment);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        String payload = stripeCheckoutSessionCompletedPayload("cs_test_42", "pi_test_42", 8800L, "mxn");

        Payment result = service.handleStripeWebhook(payload, stripeSignatureHeader(payload, webhookSecret));

        assertEquals("PAID", result.getStatus());
        InOrder inOrder = inOrder(orderService, paymentRepository);
        inOrder.verify(orderService).updateOrderStatus(42L, "PENDING_SHIPMENT");
        inOrder.verify(paymentRepository).markPaidDetailed(eq(9L), eq("pi_test_42"), eq("cs_test_42"), any());
    }

    @Test
    void mercadoPagoWebhookRejectsInvalidSignatureWithoutProviderLookup() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn("mp-webhook-secret-32chars-min-ok");
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("TEST-MP-ACCESS-TOKEN");
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        String payload = "{\"type\":\"payment\",\"data\":{\"id\":\"mp_pay_1\"}}";
        IllegalArgumentException ex = assertThrows(
                IllegalArgumentException.class,
                () -> service.handleMercadoPagoWebhook(payload, "ts=1,v1=deadbeef", "req-1", null, null)
        );
        assertEquals("Invalid Mercado Pago webhook signature", ex.getMessage());
        verifyNoInteractions(paymentRepository, orderService);
    }

    @Test
    void mercadoPagoWebhookRejectsExpiredSignatureEvenWhenHmacMatches() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        String webhookSecret = "mp-webhook-secret-32chars-min-ok";
        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn(webhookSecret);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("TEST-MP-ACCESS-TOKEN");
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        String payload = "{\"type\":\"payment\",\"data\":{\"id\":\"mp_pay_1\"}}";
        long expired = Instant.now().minusSeconds(600).getEpochSecond();
        String signature = mercadoPagoSignatureHeader("mp_pay_1", "req-expired", webhookSecret, expired);
        IllegalArgumentException ex = assertThrows(
                IllegalArgumentException.class,
                () -> service.handleMercadoPagoWebhook(payload, signature, "req-expired", null, null)
        );
        assertEquals("Invalid Mercado Pago webhook signature", ex.getMessage());
        verifyNoInteractions(paymentRepository, orderService);
    }

    @Test
    void mercadoPagoWebhookApprovedPaymentMarksPaidAfterProviderLookup() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        String webhookSecret = "mp-webhook-secret-32chars-min-ok";
        String accessToken = "TEST-MP-ACCESS-TOKEN";

        Payment payment = new Payment();
        payment.setId(11L);
        payment.setOrderId(77L);
        payment.setOrderNo("SO202607200001");
        payment.setChannel("MERCADO_PAGO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("49.90"));

        Payment paidPayment = new Payment();
        paidPayment.setId(11L);
        paidPayment.setOrderId(77L);
        paidPayment.setOrderNo(payment.getOrderNo());
        paidPayment.setChannel("MERCADO_PAGO");
        paidPayment.setStatus("PAID");
        paidPayment.setAmount(payment.getAmount());

        Order order = new Order();
        order.setId(77L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(payment.getAmount());

        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn(webhookSecret);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn(accessToken);
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");
        when(paymentRepository.findByOrderNoAndChannel("SO202607200001", "MERCADO_PAGO")).thenReturn(payment);
        when(orderService.getOrderById(77L)).thenReturn(order);
        when(orderService.updateOrderStatus(77L, "PENDING_SHIPMENT")).thenReturn(true);
        when(paymentRepository.markPaidDetailed(eq(11L), any(), eq("mp_pay_1"), any())).thenReturn(1);
        when(paymentRepository.findById(11L)).thenReturn(paidPayment);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        RestTemplate restTemplate = (RestTemplate) ReflectionTestUtils.getField(service, "restTemplate");
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
                server.expect(requestTo("https://api.mercadopago.com/v1/payments/mp_pay_1"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess(
                        "{\"id\":\"mp_pay_1\",\"status\":\"approved\",\"transaction_amount\":49.90,\"currency_id\":\"MXN\",\"external_reference\":\"SO202607200001\"}",
                        MediaType.APPLICATION_JSON));

        String payload = "{\"type\":\"payment\",\"data\":{\"id\":\"mp_pay_1\"}}";
        String signature = mercadoPagoSignatureHeader("mp_pay_1", "req-ok", webhookSecret);
        Payment result = service.handleMercadoPagoWebhook(payload, signature, "req-ok", null, null);

        assertEquals("PAID", result.getStatus());
        server.verify();
        InOrder inOrder = inOrder(orderService, paymentRepository);
        inOrder.verify(orderService).updateOrderStatus(77L, "PENDING_SHIPMENT");
        inOrder.verify(paymentRepository).markPaidDetailed(eq(11L), any(), eq("mp_pay_1"), any());
    }

    @Test
    void mercadoPagoWebhookRejectsCurrencyMismatchBeforeOrderMutation() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        String webhookSecret = "mp-webhook-secret-32chars-min-ok";

        Payment payment = new Payment();
        payment.setId(12L);
        payment.setOrderId(78L);
        payment.setOrderNo("SO202607200002");
        payment.setChannel("MERCADO_PAGO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("49.90"));

        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn(webhookSecret);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("TEST-MP-ACCESS-TOKEN");
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");
        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        RestTemplate restTemplate = (RestTemplate) ReflectionTestUtils.getField(service, "restTemplate");
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        server.expect(requestTo("https://api.mercadopago.com/v1/payments/mp_pay_2"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess(
                        "{\"id\":\"mp_pay_2\",\"status\":\"approved\",\"transaction_amount\":49.90,\"currency_id\":\"USD\",\"external_reference\":\"SO202607200002\"}",
                        MediaType.APPLICATION_JSON));

        String payload = "{\"type\":\"payment\",\"data\":{\"id\":\"mp_pay_2\"}}";
        String signature = mercadoPagoSignatureHeader("mp_pay_2", "req-currency", webhookSecret);
        IllegalArgumentException error = assertThrows(IllegalArgumentException.class,
                () -> service.handleMercadoPagoWebhook(payload, signature, "req-currency", null, null));

        assertEquals("Mercado Pago payment currency mismatch", error.getMessage());
        verify(orderService, never()).getOrderByIdForUpdate(78L);
        verify(orderService, never()).updateOrderStatus(78L, "PENDING_SHIPMENT");
        verify(paymentRepository, never()).markPaidDetailed(eq(12L), any(), any(), any());
        server.verify();
    }

    @Test
    void simulateCallbackDoesNotMarkPaymentWhenOrderClaimFails() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(payment.getAmount());

        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.simulation-enabled", "")).thenReturn("");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);
        when(paymentRepository.findById(9L)).thenReturn(payment);
        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);
        when(orderService.getOrderById(42L)).thenReturn(order);
        when(orderService.updateOrderStatus(42L, "PENDING_SHIPMENT")).thenReturn(false);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);

        assertThrows(IllegalStateException.class, () -> service.simulateCallback(9L));
        verify(paymentRepository, never()).markPaidDetailed(eq(9L), any(), any(), any());
    }

    @Test
    void simulatePaidClaimsOrderBeforeMarkingPaymentPaid() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(payment.getAmount());
        Payment paidPayment = new Payment();
        paidPayment.setId(9L);
        paidPayment.setOrderId(42L);
        paidPayment.setOrderNo(payment.getOrderNo());
        paidPayment.setChannel(payment.getChannel());
        paidPayment.setStatus("PAID");
        paidPayment.setAmount(payment.getAmount());

        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.simulation-enabled", "")).thenReturn("");
        when(paymentRepository.findById(9L)).thenReturn(payment, paidPayment);
        when(orderService.getOrderById(42L)).thenReturn(order);
        when(orderService.updateOrderStatus(42L, "PENDING_SHIPMENT")).thenReturn(true);
        when(paymentRepository.markPaidDetailed(eq(9L), any(), any(), any())).thenReturn(1);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Payment result = service.simulatePaid(9L);

        assertEquals("PAID", result.getStatus());
        InOrder inOrder = inOrder(orderService, paymentRepository);
        inOrder.verify(orderService).updateOrderStatus(42L, "PENDING_SHIPMENT");
        inOrder.verify(paymentRepository).markPaidDetailed(eq(9L), any(), any(), any());
    }

    @Test
    void simulatePaidDoesNotMarkPaymentWhenOrderClaimFails() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo("SO202605180001");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo(payment.getOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(payment.getAmount());

        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.simulation-enabled", "")).thenReturn("");
        when(paymentRepository.findById(9L)).thenReturn(payment);
        when(orderService.getOrderById(42L)).thenReturn(order);
        when(orderService.updateOrderStatus(42L, "PENDING_SHIPMENT")).thenReturn(false);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        assertThrows(IllegalStateException.class, () -> service.simulatePaid(9L));
        verify(paymentRepository, never()).markPaidDetailed(eq(9L), any(), any(), any());
    }

    @Test
    void manualRefundUsesProvidedReference() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo(order.getOrderNo());
        payment.setChannel("OXXO");
        payment.setStatus("PAID");
        payment.setAmount(new BigDecimal("88.00"));

        when(paymentRepository.findLatestPaidByOrderId(42L)).thenReturn(payment);
        when(paymentRepository.markRefunding(9L)).thenReturn(1);
        when(paymentRepository.markRefunded(9L, "BANK-REF-20260518")).thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(payment);

        RefundService service = new RefundService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);

        service.refundPaidPayment(order, "customer return", "BANK-REF-20260518");

        verify(paymentRepository).markRefunded(9L, "BANK-REF-20260518");
    }

    @Test
    void reconcileRequiredPaymentCanBeRefundedWithManualReference() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo(order.getOrderNo());
        payment.setChannel("OXXO");
        payment.setStatus("RECONCILE_REQUIRED");
        payment.setAmount(new BigDecimal("88.00"));
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setOrderNo(order.getOrderNo());
        refundedPayment.setChannel("OXXO");
        refundedPayment.setStatus("REFUNDED");
        refundedPayment.setAmount(new BigDecimal("88.00"));

        when(paymentRepository.findLatestPaidByOrderId(42L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(42L)).thenReturn(payment);
        when(paymentRepository.markRefunding(9L)).thenReturn(1);
        when(paymentRepository.markRefunded(9L, "BANK-REF-20260518")).thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(refundedPayment);

        RefundService service = new RefundService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);

        Payment result = service.refundPaidPayment(order, "provider paid after local cancellation", "BANK-REF-20260518");

        assertEquals("REFUNDED", result.getStatus());
        verify(paymentRepository).markRefunding(9L);
        verify(paymentRepository).markRefunded(9L, "BANK-REF-20260518");
    }

    @Test
    void reconcileRequiredRefundFailureRestoresReviewStatus() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo(order.getOrderNo());
        payment.setChannel("STRIPE");
        payment.setStatus("RECONCILE_REQUIRED");
        payment.setTransactionId("pi_paid_after_cancel");
        payment.setAmount(new BigDecimal("88.00"));

        when(paymentRepository.findLatestPaidByOrderId(42L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(42L)).thenReturn(payment);
        when(paymentRepository.markRefunding(9L)).thenReturn(1);
        when(runtimeConfig.getString("stripe.secret-key", "")).thenReturn("");

        RefundService service = new RefundService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        assertThrows(
                IllegalStateException.class,
                () -> service.refundPaidPayment(order, "provider paid after local cancellation", "BANK-REF-20260518")
        );
        verify(paymentRepository).revertRefunding(9L, "RECONCILE_REQUIRED");
        verify(paymentRepository, never()).markRefunded(eq(9L), any());
    }

    @Test
    void manualRefundRejectsTooLongReference() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Order order = new Order();
        order.setId(42L);
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setChannel("OXXO");
        payment.setStatus("PAID");
        payment.setAmount(new BigDecimal("88.00"));

        when(paymentRepository.findLatestPaidByOrderId(42L)).thenReturn(payment);
        when(paymentRepository.markRefunding(9L)).thenReturn(1);

        RefundService service = new RefundService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);

        assertThrows(
                IllegalArgumentException.class,
                () -> service.refundPaidPayment(order, "customer return", "x".repeat(129))
        );
        verify(paymentRepository, never()).markRefunding(9L);
        verify(paymentRepository, never()).markRefunded(eq(9L), any());
    }

    @Test
    void refundingPaymentCanBeRecoveredWithSameManualReference() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        Payment refundingPayment = new Payment();
        refundingPayment.setId(9L);
        refundingPayment.setOrderId(42L);
        refundingPayment.setOrderNo(order.getOrderNo());
        refundingPayment.setChannel("OXXO");
        refundingPayment.setStatus("REFUNDING");
        refundingPayment.setAmount(new BigDecimal("88.00"));
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setOrderNo(order.getOrderNo());
        refundedPayment.setChannel("OXXO");
        refundedPayment.setStatus("REFUNDED");
        refundedPayment.setAmount(new BigDecimal("88.00"));

        when(paymentRepository.findLatestPaidByOrderId(42L)).thenReturn(null);
        when(paymentRepository.findLatestRefundedByOrderId(42L)).thenReturn(null);
        when(paymentRepository.findLatestByOrderId(42L)).thenReturn(refundingPayment);
        when(paymentRepository.claimExpiredRefundingPayment(eq(9L), any(LocalDateTime.class))).thenReturn(1);
        when(paymentRepository.markRefunded(9L, "BANK-REF-20260518")).thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(refundedPayment);

        RefundService service = new RefundService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);

        Payment result = service.refundPaidPayment(order, "customer return", "BANK-REF-20260518");

        assertEquals("REFUNDED", result.getStatus());
        verify(paymentRepository, never()).markRefunding(9L);
        verify(paymentRepository).markRefunded(9L, "BANK-REF-20260518");
    }

    @Test
    void concurrentRefundClaimCanRecoverRefundingPayment() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo(order.getOrderNo());
        payment.setChannel("OXXO");
        payment.setStatus("PAID");
        payment.setAmount(new BigDecimal("88.00"));
        Payment refundingPayment = new Payment();
        refundingPayment.setId(9L);
        refundingPayment.setOrderId(42L);
        refundingPayment.setOrderNo(order.getOrderNo());
        refundingPayment.setChannel("OXXO");
        refundingPayment.setStatus("REFUNDING");
        refundingPayment.setAmount(new BigDecimal("88.00"));
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setOrderNo(order.getOrderNo());
        refundedPayment.setChannel("OXXO");
        refundedPayment.setStatus("REFUNDED");
        refundedPayment.setAmount(new BigDecimal("88.00"));

        when(paymentRepository.findLatestPaidByOrderId(42L)).thenReturn(payment);
        when(paymentRepository.markRefunding(9L)).thenReturn(0);
        when(paymentRepository.findById(9L)).thenReturn(refundingPayment, refundingPayment, refundedPayment);
        when(paymentRepository.claimExpiredRefundingPayment(eq(9L), any(LocalDateTime.class))).thenReturn(1);
        when(paymentRepository.markRefunded(9L, "OXXO-MANUAL-42")).thenReturn(1);

        RefundService service = new RefundService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);

        Payment result = service.refundPaidPayment(order, "customer return", "OXXO-MANUAL-42");

        assertEquals("REFUNDED", result.getStatus());
        verify(paymentRepository).markRefunded(9L, "OXXO-MANUAL-42");
    }

    @Test
    void directRefundClaimsOrderBeforeCallingExternalRefund() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        order.setStatus("SHIPPED");
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setOrderNo(order.getOrderNo());
        refundedPayment.setChannel("STRIPE");
        refundedPayment.setStatus("REFUNDED");
        refundedPayment.setAmount(new BigDecimal("88.00"));

        when(runtimeConfig.getInt("order.return-reason-max-chars", 500)).thenReturn(500);
        when(orderRepository.findById(42L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(42L, "SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(orderRepository.markRefunded(42L, "RETURN_REFUNDING", "customer return")).thenReturn(1);
        when(refundService.refundPaidPayment(order, "customer return", "BANK-REF-20260518")).thenReturn(refundedPayment);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);
        ReflectionTestUtils.setField(service, "couponService", couponService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Payment result = service.refundOrder(42L, "customer return", false, "BANK-REF-20260518");

        assertEquals("REFUNDED", result.getStatus());
        InOrder inOrder = inOrder(orderRepository, refundService);
        inOrder.verify(orderRepository).markReturnRefundingIfCurrent(42L, "SHIPPED", "RETURN_REFUNDING");
        inOrder.verify(refundService).refundPaidPayment(order, "customer return", "BANK-REF-20260518");
        inOrder.verify(orderRepository).markRefunded(42L, "RETURN_REFUNDING", "customer return");
    }

    @Test
    void returnedOrderRefundReturnsExistingRefundWithoutCallingProviderAgain() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        order.setStatus("RETURNED");
        order.setUserCouponId(6L);
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setOrderNo(order.getOrderNo());
        refundedPayment.setChannel("STRIPE");
        refundedPayment.setStatus("REFUNDED");
        refundedPayment.setAmount(new BigDecimal("88.00"));

        when(orderRepository.findById(42L)).thenReturn(order);
        when(paymentRepository.findLatestRefundedByOrderId(42L)).thenReturn(refundedPayment);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);
        ReflectionTestUtils.setField(service, "couponService", couponService);

        Payment result = service.refundOrder(42L, "customer return", false, "BANK-REF-20260518");

        assertEquals("REFUNDED", result.getStatus());
        assertEquals(9L, result.getId());
        verify(orderRepository, never()).markRefunded(eq(42L), any(), any());
        verifyNoInteractions(refundService);
        verify(couponService).releaseUsedCoupon(6L, 42L);
    }

    @Test
    void completedRefundRespectsExplicitRestockFalse() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        order.setStatus("COMPLETED");
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setOrderNo(order.getOrderNo());
        refundedPayment.setChannel("STRIPE");
        refundedPayment.setStatus("REFUNDED");

        when(runtimeConfig.getInt("order.return-reason-max-chars", 500)).thenReturn(500);
        when(orderRepository.findById(42L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(42L, "COMPLETED", "RETURN_REFUNDING")).thenReturn(1);
        when(orderRepository.markRefunded(42L, "RETURN_REFUNDING", "customer return")).thenReturn(1);
        when(refundService.refundPaidPayment(order, "customer return", "BANK-REF-20260518")).thenReturn(refundedPayment);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);
        ReflectionTestUtils.setField(service, "couponService", couponService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Payment result = service.refundOrder(42L, "customer return", false, "BANK-REF-20260518");

        assertEquals("REFUNDED", result.getStatus());
        verify(orderItemRepository, never()).findByOrderId(42L);
        verify(productRepository, never()).increaseStock(any(), any());
    }

    @Test
    void shippedRefundWithoutRestockLogsAuditTrail(CapturedOutput output) {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        order.setStatus("SHIPPED");
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setOrderNo(order.getOrderNo());
        refundedPayment.setChannel("STRIPE");
        refundedPayment.setStatus("REFUNDED");

        when(runtimeConfig.getInt("order.return-reason-max-chars", 500)).thenReturn(500);
        when(orderRepository.findById(42L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(42L, "SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(orderRepository.markRefunded(42L, "RETURN_REFUNDING", "customer return")).thenReturn(1);
        when(refundService.refundPaidPayment(order, "customer return", "BANK-REF-20260518")).thenReturn(refundedPayment);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);
        ReflectionTestUtils.setField(service, "couponService", couponService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Payment result = service.refundOrder(42L, "customer return", false, "BANK-REF-20260518");

        assertEquals("REFUNDED", result.getStatus());
        verify(orderItemRepository, never()).findByOrderId(42L);
        org.assertj.core.api.Assertions.assertThat(output.getOut())
                .contains("Refund completed without stock restoration")
                .contains("orderId=42")
                .contains("orderNo=SO202605180001")
                .contains("status=SHIPPED");
    }

    @Test
    void cancelledOrderWithReconcileRequiredPaymentCanBeRefunded() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        order.setStatus("CANCELLED");
        order.setTotalAmount(new BigDecimal("95.00"));
        Payment reconcilePayment = new Payment();
        reconcilePayment.setId(9L);
        reconcilePayment.setOrderId(42L);
        reconcilePayment.setOrderNo(order.getOrderNo());
        reconcilePayment.setChannel("STRIPE");
        reconcilePayment.setStatus("RECONCILE_REQUIRED");
        reconcilePayment.setAmount(new BigDecimal("88.00"));
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setOrderNo(order.getOrderNo());
        refundedPayment.setChannel("STRIPE");
        refundedPayment.setStatus("REFUNDED");
        refundedPayment.setAmount(new BigDecimal("88.00"));

        when(runtimeConfig.getInt("order.return-reason-max-chars", 500)).thenReturn(500);
        when(orderRepository.findById(42L)).thenReturn(order);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(42L)).thenReturn(reconcilePayment);
        when(orderRepository.recordPartialRefund(42L, "CANCELLED", "REFUNDED", "provider paid after local cancellation", new BigDecimal("88.00"))).thenReturn(1);
        when(refundService.refundPaidPayment(order, "provider paid after local cancellation", "BANK-REF-20260518")).thenReturn(refundedPayment);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);
        ReflectionTestUtils.setField(service, "couponService", couponService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Payment result = service.refundOrder(42L, "provider paid after local cancellation", false, "BANK-REF-20260518");

        assertEquals("REFUNDED", result.getStatus());
        InOrder inOrder = inOrder(orderRepository, refundService);
        inOrder.verify(refundService).refundPaidPayment(order, "provider paid after local cancellation", "BANK-REF-20260518");
        inOrder.verify(orderRepository).recordPartialRefund(42L, "CANCELLED", "REFUNDED", "provider paid after local cancellation", new BigDecimal("88.00"));
    }

    @Test
    void cancelledOrderWithoutReconcileRequiredPaymentIsNotRefundable() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605180001");
        order.setStatus("CANCELLED");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(42L)).thenReturn(null);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        assertThrows(IllegalStateException.class, () -> service.refundOrder(42L, "customer return", false));
        verify(orderRepository, never()).markRefunded(eq(42L), any(), any());
        verifyNoInteractions(refundService);
    }

    @Test
    void completeReturnCanRecoverOrderAlreadyMarkedRefunding() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        RefundService refundService = mock(RefundService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setStatus("RETURN_REFUNDING");
        order.setReturnReason("customer return");
        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setStatus("REFUNDED");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(refundService.refundPaidPayment(order, "customer return")).thenReturn(refundedPayment);
        when(orderRepository.completeReturnAndRefundIfCurrent(42L, "RETURN_REFUNDING")).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);
        ReflectionTestUtils.setField(service, "couponService", mock(CouponService.class));

        service.completeReturn(42L);

        verify(orderRepository, never()).markReturnRefundingIfCurrent(eq(42L), any(), any());
        verify(refundService).refundPaidPayment(order, "customer return");
        verify(orderRepository).completeReturnAndRefundIfCurrent(42L, "RETURN_REFUNDING");
    }

    @Test
    void returnedOrderCanTransitionToRefundedForLegacyRecovery() {
        OrderService service = new OrderService();

        service.assertNextStatus("RETURNED", "REFUNDED");
    }

    @Test
    void manualPaymentConfirmationCreatesCustomerNotification() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        NotificationService notificationService = mock(NotificationService.class);
        OrderEmailNotificationService orderEmailNotificationService = mock(OrderEmailNotificationService.class);
        UserRepository userRepository = mock(UserRepository.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setUserId(7L);
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo(order.getOrderNo());
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));

        when(orderRepository.findById(42L)).thenReturn(order);
        when(paymentRepository.findPendingByOrderId(42L)).thenReturn(payment);
        when(paymentRepository.findById(9L)).thenReturn(payment);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT")).thenReturn(1);
        when(paymentRepository.markManuallyPaid(
                eq(9L),
                eq(new BigDecimal("88.00")),
                anyString(),
                eq("MANUAL-TXN"),
                any(LocalDateTime.class))).thenReturn(1);
        User user = new User();
        user.setId(7L);
        user.setEmail("Mia@Example.com");
        user.setStatus("ACTIVE");
        when(userRepository.findById(7L)).thenReturn(Optional.of(user));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);
        ReflectionTestUtils.setField(service, "orderEmailNotificationService", orderEmailNotificationService);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);

        service.confirmPayment(42L, "MANUAL-TXN");

        InOrder inOrder = inOrder(orderRepository, paymentRepository);
        inOrder.verify(orderRepository).updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT");
        inOrder.verify(paymentRepository).markManuallyPaid(
                eq(9L),
                eq(new BigDecimal("88.00")),
                anyString(),
                eq("MANUAL-TXN"),
                any(LocalDateTime.class));
        verify(notificationService).tryCreateNotification(
                eq(7L),
                eq("ORDER"),
                eq("Payment received"),
                contains("SO202605260001")
        );
        verify(orderEmailNotificationService).trySendOrderStatusEmail(
                eq("mia@example.com"),
                eq("Payment received"),
                contains("SO202605260001"),
                any(OrderEmailNotificationService.OrderEmailContext.class)
        );
    }

    @Test
    void manualPaymentConfirmationDoesNotWritePaymentWhenOrderClaimFails() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setOrderNo(order.getOrderNo());
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("88.00"));

        when(orderRepository.findById(42L)).thenReturn(order);
        when(paymentRepository.findPendingByOrderId(42L)).thenReturn(payment);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT")).thenReturn(0);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);

        assertThrows(IllegalStateException.class, () -> service.confirmPayment(42L, "MANUAL-TXN"));
        verify(paymentRepository, never()).update(any(Payment.class));
        verify(paymentRepository, never()).insert(any(Payment.class));
    }

    @Test
    void manualPaymentConfirmationDoesNotResurrectRefundingPayment() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));
        Payment payment = new Payment();
        payment.setId(9L);
        payment.setOrderId(42L);
        payment.setStatus("REFUNDING");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(paymentRepository.findLatestByOrderId(42L)).thenReturn(payment);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT")).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);

        assertThrows(IllegalStateException.class, () -> service.confirmPayment(42L, "MANUAL-TXN"));
        verify(paymentRepository, never()).markManuallyPaid(any(), any(), anyString(), anyString(), any(LocalDateTime.class));
        verify(paymentRepository, never()).update(any(Payment.class));
    }

    @Test
    void manualPaymentConfirmationInsertsPaymentAfterOrderClaim() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));

        when(orderRepository.findById(42L)).thenReturn(order);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT")).thenReturn(1);
        when(paymentRepository.insert(any(Payment.class))).thenAnswer(invocation -> {
            Payment inserted = invocation.getArgument(0);
            inserted.setId(10L);
            return 1;
        });

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);

        Payment result = service.confirmPayment(42L, "MANUAL-TXN");

        assertEquals("PAID", result.getStatus());
        InOrder inOrder = inOrder(orderRepository, paymentRepository);
        inOrder.verify(orderRepository).updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT");
        inOrder.verify(paymentRepository).insert(any(Payment.class));
    }

    @Test
    void guestOrderStatusNotificationUsesEmailInsteadOfStationNotification() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        OrderEmailNotificationService orderEmailNotificationService = mock(OrderEmailNotificationService.class);
        UserRepository userRepository = mock(UserRepository.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setUserId(7L);
        order.setStatus("SHIPPED");
        order.setShippingAddress("[Guest] Mia / 555-0100 / Mia@Example.com / 123 Calle Uno");
        User guest = new User();
        guest.setId(7L);
        guest.setEmail("Mia@Example.com");
        guest.setStatus("GUEST");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(runtimeConfig.getLong("order.return-window-days", 7)).thenReturn(7L);
        when(orderRepository.updateStatusIfCurrent(42L, "SHIPPED", "COMPLETED")).thenReturn(1);
        when(userRepository.findById(7L)).thenReturn(Optional.of(guest));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);
        ReflectionTestUtils.setField(service, "orderEmailNotificationService", orderEmailNotificationService);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);

        service.updateOrderStatus(42L, "COMPLETED");

        verify(notificationService, never()).tryCreateNotification(any(), any(), any(), any());
        verify(orderEmailNotificationService).trySendOrderStatusEmail(
                eq("mia@example.com"),
                eq("Order completed"),
                contains("SO202605260001"),
                any(OrderEmailNotificationService.OrderEmailContext.class)
        );
    }

    @Test
    void guestOrderStatusEmailFallsBackToShippingAddressWhenGuestUserLookupMisses() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        OrderEmailNotificationService orderEmailNotificationService = mock(OrderEmailNotificationService.class);
        UserRepository userRepository = mock(UserRepository.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setUserId(7L);
        order.setStatus("SHIPPED");
        order.setShippingAddress("[Guest] Mia / 555-0100 / Mia@Example.com / 123 Calle Uno");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(runtimeConfig.getLong("order.return-window-days", 7)).thenReturn(7L);
        when(orderRepository.updateStatusIfCurrent(42L, "SHIPPED", "COMPLETED")).thenReturn(1);
        when(userRepository.findById(7L)).thenReturn(Optional.empty());

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);
        ReflectionTestUtils.setField(service, "orderEmailNotificationService", orderEmailNotificationService);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);

        service.updateOrderStatus(42L, "COMPLETED");

        verify(notificationService, never()).tryCreateNotification(any(), any(), any(), any());
        verify(orderEmailNotificationService).trySendOrderStatusEmail(
                eq("mia@example.com"),
                eq("Order completed"),
                contains("SO202605260001"),
                any(OrderEmailNotificationService.OrderEmailContext.class)
        );
    }

    @Test
    void guestOrderStatusNotificationIsSkipped() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setStatus("SHIPPED");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(runtimeConfig.getLong("order.return-window-days", 7)).thenReturn(7L);
        when(orderRepository.updateStatusIfCurrent(42L, "SHIPPED", "COMPLETED")).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);

        service.updateOrderStatus(42L, "COMPLETED");

        verify(notificationService, never()).tryCreateNotification(any(), any(), any(), any());
    }

    @Test
    void notificationFailureDoesNotBlockShipmentUpdate() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setUserId(7L);
        order.setStatus("PENDING_SHIPMENT");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(runtimeConfig.getInt("order.tracking-number-max-chars", 120)).thenReturn(120);
        when(orderRepository.updateShipping(42L, "PENDING_SHIPMENT", "SHIPPED", "TRACK123", null, null)).thenReturn(1);
        when(notificationService.tryCreateNotification(any(), any(), any(), any())).thenReturn(false);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);

        service.shipOrder(42L, "TRACK123");

        verify(orderRepository).updateShipping(42L, "PENDING_SHIPMENT", "SHIPPED", "TRACK123", null, null);
        verify(notificationService).tryCreateNotification(eq(7L), eq("DELIVERY"), eq("Order shipped"), contains("TRACK123"));
    }

    @Test
    void shipOrderDoesNotOverwriteOrderWhenStatusChangedConcurrently() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setUserId(7L);
        order.setStatus("PENDING_SHIPMENT");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(runtimeConfig.getInt("order.tracking-number-max-chars", 120)).thenReturn(120);
        when(orderRepository.updateShipping(42L, "PENDING_SHIPMENT", "SHIPPED", "TRACK123", null, null)).thenReturn(0);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);

        assertFalse(service.shipOrder(42L, "TRACK123"));

        verify(orderRepository).updateShipping(42L, "PENDING_SHIPMENT", "SHIPPED", "TRACK123", null, null);
        verify(notificationService, never()).tryCreateNotification(any(), any(), any(), any());
    }

    @Test
    void shipOrderLooksUpConfiguredCarrierByTrackingCodeWithoutLoadingAllCarriers() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        LogisticsCarrierService logisticsCarrierService = mock(LogisticsCarrierService.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setUserId(7L);
        order.setStatus("PENDING_SHIPMENT");
        LogisticsCarrier carrier = new LogisticsCarrier();
        carrier.setName("DHL Express");
        carrier.setTrackingCode("DHL");
        carrier.setStatus("ACTIVE");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(runtimeConfig.getInt("order.tracking-number-max-chars", 120)).thenReturn(120);
        when(logisticsCarrierService.findByTrackingCode("dhl")).thenReturn(Optional.of(carrier));
        when(orderRepository.updateShipping(42L, "PENDING_SHIPMENT", "SHIPPED", "TRACK123", "DHL", "DHL Express")).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);
        ReflectionTestUtils.setField(service, "logisticsCarrierService", logisticsCarrierService);

        assertTrue(service.shipOrder(42L, "TRACK123", " dhl "));

        verify(logisticsCarrierService).findByTrackingCode("dhl");
        verify(logisticsCarrierService, never()).findAll(false);
        verify(orderRepository).updateShipping(42L, "PENDING_SHIPMENT", "SHIPPED", "TRACK123", "DHL", "DHL Express");
        verify(notificationService).tryCreateNotification(eq(7L), eq("DELIVERY"), eq("Order shipped"), contains("via DHL Express"));
    }

    @Test
    void customerNotificationRunsAfterCommit() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        NotificationService notificationService = mock(NotificationService.class);
        OrderEmailNotificationService orderEmailNotificationService = mock(OrderEmailNotificationService.class);
        UserRepository userRepository = mock(UserRepository.class);
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO202605260001");
        order.setUserId(7L);
        order.setStatus("PENDING_SHIPMENT");
        User user = new User();
        user.setId(7L);
        user.setEmail("mia@example.com");
        user.setStatus("ACTIVE");

        when(orderRepository.findById(42L)).thenReturn(order);
        when(runtimeConfig.getInt("order.tracking-number-max-chars", 120)).thenReturn(120);
        when(orderRepository.updateShipping(42L, "PENDING_SHIPMENT", "SHIPPED", "TRACK123", null, null)).thenReturn(1);
        when(userRepository.findById(7L)).thenReturn(Optional.of(user));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "notificationService", notificationService);
        ReflectionTestUtils.setField(service, "orderEmailNotificationService", orderEmailNotificationService);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);

        TransactionSynchronizationManager.initSynchronization();
        try {
            service.shipOrder(42L, "TRACK123");

            verify(notificationService, never()).tryCreateNotification(any(), any(), any(), any());
            verify(orderEmailNotificationService, never()).trySendOrderStatusEmail(any(), any(), any(), any());

            List<TransactionSynchronization> synchronizations = TransactionSynchronizationManager.getSynchronizations();
            synchronizations.forEach(TransactionSynchronization::afterCommit);
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }

        verify(notificationService).tryCreateNotification(eq(7L), eq("DELIVERY"), eq("Order shipped"), contains("TRACK123"));
        verify(orderEmailNotificationService).trySendOrderStatusEmail(
                eq("mia@example.com"),
                eq("Order shipped"),
                contains("TRACK123"),
                any(OrderEmailNotificationService.OrderEmailContext.class)
        );
    }

    @Test
    void expirePendingPaymentsExecutesEachRowInRequiresNewTransaction() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        SimpleTransactionStatus tx1 = new SimpleTransactionStatus();
        SimpleTransactionStatus tx2 = new SimpleTransactionStatus();

        Payment first = expiredPendingPayment(21L, 301L, "SO202611270301");
        Payment second = expiredPendingPayment(22L, 302L, "SO202611270302");

        when(paymentRepository.findExpiredPending(isNull(), eq(500))).thenReturn(List.of(first, second));
        when(txManager.getTransaction(any(TransactionDefinition.class))).thenReturn(tx1, tx2);
        when(paymentRepository.findById(21L)).thenReturn(first);
        when(paymentRepository.findById(22L)).thenReturn(second);
        when(paymentRepository.findActivePendingByOrderIdForUpdate(301L)).thenThrow(new IllegalStateException("transient row lock"));
        when(paymentRepository.countActivePendingByOrderId(301L)).thenThrow(new IllegalStateException("transient row lock"));
        when(paymentRepository.findActivePendingByOrderIdForUpdate(302L)).thenReturn(List.of(new Payment()));
        when(paymentRepository.countActivePendingByOrderId(302L)).thenReturn(1L);
        when(paymentRepository.markExpired(22L)).thenReturn(1);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "transactionManager", txManager);

        service.expirePendingPayments();

        ArgumentCaptor<TransactionDefinition> defCaptor = ArgumentCaptor.forClass(TransactionDefinition.class);
        verify(txManager, org.mockito.Mockito.times(2)).getTransaction(defCaptor.capture());
        for (TransactionDefinition def : defCaptor.getAllValues()) {
            assertEquals(TransactionDefinition.PROPAGATION_REQUIRES_NEW, def.getPropagationBehavior());
        }
        verify(txManager).rollback(tx1);
        verify(txManager).commit(tx2);
        verify(paymentRepository).markExpired(22L);
    }

    @Test
    void successfulCallbackCancelsSiblingPendingPaymentsForOrder() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);

        Payment payment = new Payment();
        payment.setId(31L);
        payment.setOrderId(310L);
        payment.setOrderNo("SO202611270310");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("120.00"));
        Payment paid = new Payment();
        paid.setId(31L);
        paid.setOrderId(310L);
        paid.setOrderNo("SO202611270310");
        paid.setChannel("OXXO");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("120.00"));
        Order order = new Order();
        order.setId(310L);
        order.setOrderNo("SO202611270310");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("120.00"));

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("txn-sibling-1");
        request.setProviderReference("ref-sibling-1");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(service.expectedSignature(request));

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);
        when(orderService.getOrderById(310L)).thenReturn(order);
        when(orderService.updateOrderStatus(310L, "PENDING_SHIPMENT")).thenReturn(true);
        when(paymentRepository.markPaidDetailed(eq(31L), eq("txn-sibling-1"), eq("ref-sibling-1"), any())).thenReturn(1);
        when(paymentRepository.findById(31L)).thenReturn(paid);

        Payment result = service.handleCallback(request);

        assertEquals("PAID", result.getStatus());
        verify(paymentRepository).markPendingCancelledByOrderId(310L);
    }

    @Test
    void staleFailedCallbackPredatingRefreshDoesNotCancelRefreshedPendingPayment() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("payment.callback-secret", "")).thenReturn("local-callback-secret-1234567890");
        when(runtimeConfig.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);

        Payment payment = new Payment();
        payment.setId(32L);
        payment.setOrderId(312L);
        payment.setOrderNo("SO202611270312");
        payment.setChannel("OXXO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("95.00"));
        payment.setCreatedAt(LocalDateTime.now().minusMinutes(5));
        payment.setUpdatedAt(LocalDateTime.now().minusSeconds(10));

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        request.setTransactionId("old-failed-txn");
        request.setProviderReference("old-failed-ref");
        request.setStatus("FAILED");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().minusSeconds(90).getEpochSecond());
        request.setSignature(service.expectedSignature(request));

        when(paymentRepository.findByOrderNoAndChannel(payment.getOrderNo(), payment.getChannel())).thenReturn(payment);

        Payment result = service.handleCallback(request);

        assertEquals("PENDING", result.getStatus());
        verify(paymentRepository, never()).markFailed(32L);
    }

    @Test
    void mercadoPagoWebhookIgnoresMerchantOrderTopicWithoutCallingPaymentsApi() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn("mp-webhook-secret-32chars-min-ok");
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("TEST-MP-ACCESS-TOKEN");
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Payment result = service.handleMercadoPagoWebhook(
                "{\"topic\":\"merchant_order\",\"resource\":\"999999\"}",
                "ts=1,v1=unused",
                "req-mo",
                "merchant_order",
                "999999");

        assertTrue(result == null);
        verifyNoInteractions(paymentRepository, orderService);
    }

    @Test
    void mercadoPagoWebhookLowercasesAlphanumericDataIdUsesConfigurableBaseUrlAndCancelsSiblings() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        CircuitBreakerService circuitBreakerService = new CircuitBreakerService(runtimeConfig);
        String webhookSecret = "mp-webhook-secret-32chars-min-ok";

        Payment payment = new Payment();
        payment.setId(33L);
        payment.setOrderId(313L);
        payment.setOrderNo("SO202611270313");
        payment.setChannel("MERCADO_PAGO");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("60.00"));
        Payment paid = new Payment();
        paid.setId(33L);
        paid.setOrderId(313L);
        paid.setOrderNo("SO202611270313");
        paid.setChannel("MERCADO_PAGO");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("60.00"));
        Order order = new Order();
        order.setId(313L);
        order.setOrderNo("SO202611270313");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("60.00"));

        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn(webhookSecret);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("TEST-MP-ACCESS-TOKEN");
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);
        when(runtimeConfig.getBoolean("traffic.circuit-breaker.enabled", true)).thenReturn(true);
        when(runtimeConfig.getInt("traffic.circuit-breaker.failure-threshold", 5)).thenReturn(5);
        when(runtimeConfig.getInt("traffic.circuit-breaker.open-seconds", 30)).thenReturn(30);
        when(runtimeConfig.getInt("traffic.circuit-breaker.half-open-success-threshold", 2)).thenReturn(2);
        when(runtimeConfig.getInt("traffic.circuit-breaker.max-circuits", 200)).thenReturn(200);
        when(paymentRepository.findByOrderNoAndChannel("SO202611270313", "MERCADO_PAGO")).thenReturn(payment);
        when(orderService.getOrderById(313L)).thenReturn(order);
        when(orderService.updateOrderStatus(313L, "PENDING_SHIPMENT")).thenReturn(true);
        when(paymentRepository.markPaidDetailed(eq(33L), any(), eq("MP_PAY_ABC123"), any())).thenReturn(1);
        when(paymentRepository.findById(33L)).thenReturn(paid);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", circuitBreakerService);

        RestTemplate restTemplate = (RestTemplate) ReflectionTestUtils.getField(service, "restTemplate");
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        server.expect(requestTo("http://127.0.0.1:9999/v1/payments/MP_PAY_ABC123"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess(
                        "{\"id\":\"MP_PAY_ABC123\",\"status\":\"approved\",\"transaction_amount\":60.00,\"currency_id\":\"MXN\",\"external_reference\":\"SO202611270313\"}",
                        MediaType.APPLICATION_JSON));

        String payload = "{\"type\":\"payment\",\"data\":{\"id\":\"MP_PAY_ABC123\"}}";
        String signature = mercadoPagoSignatureHeader("mp_pay_abc123", "req-upper", webhookSecret);
        Payment result = service.handleMercadoPagoWebhook(payload, signature, "req-upper", null, null);

        assertEquals("PAID", result.getStatus());
        verify(paymentRepository).markPendingCancelledByOrderId(313L);
        server.verify();
    }

    @Test
    void mercadoPagoWebhookIgnoresStaleRejectedAttemptForRefreshedPendingPayment() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        String webhookSecret = "mp-webhook-secret-32chars-min-ok";

        Payment payment = new Payment();
        payment.setId(34L);
        payment.setOrderId(314L);
        payment.setOrderNo("SO202611270314");
        payment.setChannel("MERCADO_PAGO");
        payment.setStatus("PENDING");
        payment.setProviderReference("mp_pay_new_attempt");
        payment.setAmount(new BigDecimal("60.00"));

        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn(webhookSecret);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("TEST-MP-ACCESS-TOKEN");
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);
        when(paymentRepository.findByOrderNoAndChannel("SO202611270314", "MERCADO_PAGO")).thenReturn(payment);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        RestTemplate restTemplate = (RestTemplate) ReflectionTestUtils.getField(service, "restTemplate");
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        server.expect(requestTo("http://127.0.0.1:9999/v1/payments/mp_pay_old_attempt"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess(
                        "{\"id\":\"mp_pay_old_attempt\",\"status\":\"rejected\",\"transaction_amount\":60.00,\"currency_id\":\"MXN\",\"external_reference\":\"SO202611270314\"}",
                        MediaType.APPLICATION_JSON));

        String payload = "{\"type\":\"payment\",\"data\":{\"id\":\"mp_pay_old_attempt\"}}";
        String signature = mercadoPagoSignatureHeader("mp_pay_old_attempt", "req-stale", webhookSecret);
        Payment result = service.handleMercadoPagoWebhook(payload, signature, "req-stale", null, null);

        assertEquals("PENDING", result.getStatus());
        verify(paymentRepository, never()).markFailed(34L);
        server.verify();
    }

    @Test
    void mercadoPagoWebhookBlocksPrivateApiBaseUrlViaGatewayUrlValidator() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderService orderService = mock(OrderService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        String webhookSecret = "mp-webhook-secret-32chars-min-ok";

        when(runtimeConfig.getString("payment.mercado-pago.webhook-secret", "")).thenReturn(webhookSecret);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("TEST-MP-ACCESS-TOKEN");
        when(runtimeConfig.getString("mercadopago.webhook-secret", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://169.254.169.254");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(false);

        PaymentService service = new PaymentService();
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        String payload = "{\"type\":\"payment\",\"data\":{\"id\":\"mp_pay_ssrf\"}}";
        String signature = mercadoPagoSignatureHeader("mp_pay_ssrf", "req-ssrf", webhookSecret);

        assertThrows(IllegalStateException.class,
                () -> service.handleMercadoPagoWebhook(payload, signature, "req-ssrf", null, null));
        verifyNoInteractions(paymentRepository, orderService);
    }

    @Test
    void stripeCheckoutSessionSetsClampedExpiresAtWithinStripeLimits() {
        PaymentService service = new PaymentService();
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.storefront-base-url", "https://petsanything.com"))
                .thenReturn("https://petsanything.com");
        when(runtimeConfig.getString("stripe.checkout-success-url", "")).thenReturn("");
        when(runtimeConfig.getString("stripe.checkout-cancel-url", "")).thenReturn("");
        when(runtimeConfig.getString("shop.brand.name", "")).thenReturn("ShopMX");
        when(runtimeConfig.getLong("stripe.checkout-expire-minutes", 1440)).thenReturn(1440L);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Order order = new Order();
        order.setId(501L);
        order.setOrderNo("SO202611270501");
        order.setTotalAmount(new BigDecimal("149.00"));

        PaymentChannelConfig.Channel shortChannel = new PaymentChannelConfig.Channel();
        shortChannel.setCode("STRIPE");
        shortChannel.setProvider("STRIPE");
        shortChannel.setCurrency("MXN");
        shortChannel.setExpiresMinutes(10L);

        long before = Instant.now().getEpochSecond();
        SessionCreateParams shortParams = ReflectionTestUtils.invokeMethod(service, "buildStripeCheckoutSession", order, shortChannel);
        assertNotNull(shortParams);
        assertNotNull(shortParams.getExpiresAt());
        assertTrue(shortParams.getExpiresAt() >= before + 29L * 60L);
        assertTrue(shortParams.getExpiresAt() <= before + 31L * 60L);

        PaymentChannelConfig.Channel longChannel = new PaymentChannelConfig.Channel();
        longChannel.setCode("STRIPE");
        longChannel.setProvider("STRIPE");
        longChannel.setCurrency("MXN");
        longChannel.setExpiresMinutes(5000L);

        SessionCreateParams longParams = ReflectionTestUtils.invokeMethod(service, "buildStripeCheckoutSession", order, longChannel);
        assertNotNull(longParams);
        assertNotNull(longParams.getExpiresAt());
        assertTrue(longParams.getExpiresAt() <= Instant.now().getEpochSecond() + 1441L * 60L);
    }

    private String capturedLogs(CapturedOutput output) {
        return output.getOut() + output.getErr();
    }

    private Payment expiredPendingPayment(Long id, Long orderId, String orderNo) {
        Payment payment = new Payment();
        payment.setId(id);
        payment.setOrderId(orderId);
        payment.setOrderNo(orderNo);
        payment.setStatus("PENDING");
        payment.setExpiresAt(LocalDateTime.now().minusMinutes(2));
        return payment;
    }
}
