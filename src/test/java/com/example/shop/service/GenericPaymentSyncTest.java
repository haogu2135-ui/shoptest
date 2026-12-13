package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.PaymentCallbackRequest;
import com.example.shop.dto.PaymentCreateRequest;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.OrderRepository;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class GenericPaymentSyncTest {
    private final PaymentService service = new PaymentService();
    private final PaymentRepository repository = mock(PaymentRepository.class);
    private final OrderService orders = mock(OrderService.class);
    private final RestTemplate client = mock(RestTemplate.class);
    private final Payment payment = new Payment();

    @BeforeEach
    void setup() {
        PaymentChannelConfig config = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("SPEI");
        channel.setProvider("GENERIC_API");
        channel.setStatusUrl("https://93.184.216.34/status/{orderNo}");
        config.setChannels(List.of(channel));
        ReflectionTestUtils.setField(service, "paymentChannelConfig", config);
        ReflectionTestUtils.setField(service, "paymentRepository", repository);
        ReflectionTestUtils.setField(service, "orderService", orders);
        service.setRestTemplate(client);
        payment.setId(5L);
        payment.setOrderId(8L);
        payment.setOrderNo("SO8");
        payment.setChannel("SPEI");
        payment.setTransactionId("tx");
        payment.setProviderReference("ref");
        payment.setStatus("PENDING");
        payment.setAmount(new BigDecimal("75.00"));
        payment.setExpiresAt(LocalDateTime.now().minusMinutes(1));
        when(repository.findById(5L)).thenReturn(payment);
    }

    private void respond(ResponseEntity<String> response) {
        when(client.exchange(eq("https://93.184.216.34/status/SO8"), eq(HttpMethod.GET),
                any(HttpEntity.class), eq(String.class))).thenReturn(response);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "", "{}", "{\"status\":\"FAILED\"}", "{\"status\":\"EXPIRED\",\"id\":\"other\"}",
        "{\"status\":\"PROCESSING\",\"id\":\"tx\"}",
        "{\"status\":\"PAID\",\"currency\":\"MXN\",\"amount\":75}",
        "{\"status\":\"PAID\",\"id\":\"ref\",\"amount\":75}",
        "{\"status\":\"PAID\",\"id\":\"tx\",\"currency\":\"MXN\"}",
        "{\"status\":\"PAID\",\"id\":\"ref\",\"currency\":\"USD\",\"amount\":75}",
        "{\"status\":\"PAID\",\"id\":\"tx\",\"currency\":\"MXN\",\"amount\":75,\"paidAmount\":74}",
        "{\"status\":\"PAID\",\"id\":\"tx\",\"currency\":\"MXN\",\"amount\":75,\"orderNo\":\"SO7\"}",
        "{\"status\":\"PAID\",\"id\":\"tx\",\"currency\":\"MXN\",\"amount\":75,\"reference\":\"other\"}",
        "{\"status\":\"PAID\",\"id\":\"tx\",\"currency\":\"MXN\",\"amount\":75,\"paymentStatus\":\"FAILED\"}"
    })
    void incompleteEvidenceDoesNotShipOrExpire(String body) {
        respond(ResponseEntity.ok(body));
        assertDeferred();
    }

    @ParameterizedTest
    @ValueSource(ints = {404, 504})
    void providerFailureDoesNotExpire(int status) {
        respond(ResponseEntity.status(status).build());
        assertDeferred();
    }

    private void assertDeferred() {
        assertEquals(PaymentService.PreExpirySyncOutcome.PROVIDER_ERROR, service.evaluatePreExpirySyncOutcome(payment));
        assertEquals("PENDING", service.syncPayment(5L).getStatus());
        verify(repository).findById(5L);
        verifyNoMoreInteractions(repository);
        verifyNoInteractions(orders);
    }

    @Test
    void matchingPendingEvidenceAllowsNormalExpiry() {
        respond(ResponseEntity.ok("{\"status\":\"PENDING\",\"transactionId\":\"tx\"}"));
        assertEquals(PaymentService.PreExpirySyncOutcome.CONFIRMED_UNPAID, service.evaluatePreExpirySyncOutcome(payment));
    }

    private Order pendingOrder() {
        Order order = new Order();
        order.setId(8L);
        order.setOrderNo("SO8");
        order.setTotalAmount(new BigDecimal("75"));
        order.setStatus("PENDING_PAYMENT");
        return order;
    }

    @ParameterizedTest
    @ValueSource(strings = {"higher", "lower", "orderNo", "otherSettlement"})
    void verifiedPaymentMustMatchLockedOrderBeforeShipment(String change) {
        respond(ResponseEntity.ok("{\"status\":\"PAID\",\"reference\":\"ref\",\"amount\":75,\"currency\":\"MXN\"}"));
        Order order = pendingOrder();
        if (change.equals("higher")) order.setTotalAmount(new BigDecimal("76"));
        if (change.equals("lower")) order.setTotalAmount(new BigDecimal("74"));
        if (change.equals("orderNo")) order.setOrderNo("SO9");
        if (change.equals("otherSettlement")) when(repository.findCancellationBlockerForUpdate(8L)).thenReturn("RECONCILE_REQUIRED");
        when(orders.getOrderByIdForUpdate(8L)).thenReturn(order);
        Payment review = new Payment();
        review.setStatus("RECONCILE_REQUIRED");
        when(repository.findById(5L)).thenReturn(payment, review);
        when(repository.markReconcileRequired(eq(5L), eq("tx"), eq("ref"), any())).thenReturn(1);
        assertEquals("RECONCILE_REQUIRED", service.syncPayment(5L).getStatus());
        verify(orders, never()).updateOrderStatus(any(), any());
        verify(repository, never()).markPaidDetailed(any(), any(), any(), any());
        verify(repository).markReconcileRequired(eq(5L), eq("tx"), eq("ref"), any());
    }

    @Test
    void lateSignedSuccessRetainsEvidenceOnceInsteadOfCancellingOrder() {
        RuntimeConfigService runtime = mock(RuntimeConfigService.class);
        when(runtime.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtime.getString("payment.callback-secret", "")).thenReturn("test-callback-secret-1234567890");
        when(runtime.getLong("payment.callback-max-skew-seconds", 300)).thenReturn(300L);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtime);
        PaymentCallbackRequest request = new PaymentCallbackRequest();
        request.setOrderNo("SO8");
        request.setChannel("SPEI");
        request.setTransactionId("tx");
        request.setProviderReference("ref");
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(service.expectedSignature(request));
        when(repository.findByOrderNoAndChannel("SO8", "SPEI")).thenReturn(payment);
        when(repository.markReconcileRequired(eq(5L), eq("tx"), eq("ref"), any())).thenAnswer(call -> {
            payment.setStatus("RECONCILE_REQUIRED");
            return 1;
        });
        assertEquals("RECONCILE_REQUIRED", service.handleCallback(request).getStatus());
        assertEquals("RECONCILE_REQUIRED", service.handleCallback(request).getStatus());
        verify(repository).markReconcileRequired(eq(5L), eq("tx"), eq("ref"), any());
        verify(repository, never()).markExpired(any());
        verifyNoInteractions(orders);
    }

    @Test
    void unresolvedSettlementBlocksAnotherChannelAndManualConfirmation() {
        Order order = pendingOrder();
        when(orders.getOrderById(8L)).thenReturn(order);
        payment.setStatus("RECONCILE_REQUIRED");
        when(repository.findLatestReconcileRequiredByOrderId(8L)).thenReturn(payment);
        RuntimeConfigService runtime = mock(RuntimeConfigService.class);
        when(runtime.getString("app.runtime-mode", "production")).thenReturn("dev");
        ReflectionTestUtils.setField(service, "paymentChannelAvailabilityService",
                new PaymentChannelAvailabilityService(new PaymentChannelConfig(), runtime));
        PaymentCreateRequest request = new PaymentCreateRequest();
        request.setOrderId(8L);
        request.setChannel("OXXO");
        assertThrows(IllegalStateException.class, () -> service.createPayment(request));
        verifyNoInteractions(client);
        verify(repository, never()).insert(any());

        OrderService manual = new OrderService();
        OrderRepository orderRepository = mock(OrderRepository.class);
        when(orderRepository.findByIdForUpdate(8L)).thenReturn(order);
        ReflectionTestUtils.setField(manual, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(manual, "paymentRepository", repository);
        assertThrows(IllegalStateException.class, () -> manual.confirmPayment(8L, "manual"));
        verify(orderRepository, never()).updateStatusIfCurrent(any(), any(), any());
    }

    @Test
    void matchingPaidEvidencePreservesBothIdentifiers() {
        respond(ResponseEntity.ok("{\"paymentStatus\":\"approved\",\"orderNo\":\"SO8\",\"reference\":\"ref\",\"paidAmount\":75,\"currency\":\"mxn\"}"));
        Order order = pendingOrder();
        when(orders.getOrderByIdForUpdate(8L)).thenReturn(order);
        when(orders.updateOrderStatus(8L, "PENDING_SHIPMENT")).thenReturn(true);
        when(repository.markPaidDetailed(eq(5L), eq("tx"), eq("ref"), any())).thenReturn(1);
        Payment paid = new Payment();
        paid.setStatus("PAID");
        when(repository.findById(5L)).thenReturn(payment, paid);
        assertEquals("PAID", service.syncPayment(5L).getStatus());
        verify(repository).markPaidDetailed(eq(5L), eq("tx"), eq("ref"), any());
        verify(orders).updateOrderStatus(8L, "PENDING_SHIPMENT");
    }
}
