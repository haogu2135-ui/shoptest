package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import com.example.shop.repository.PaymentRepository;
import java.math.BigDecimal;
import java.time.LocalDateTime;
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

    @Test
    void matchingPaidEvidencePreservesBothIdentifiers() {
        respond(ResponseEntity.ok("{\"paymentStatus\":\"approved\",\"orderNo\":\"SO8\",\"reference\":\"ref\",\"paidAmount\":75,\"currency\":\"mxn\"}"));
        Order order = new Order();
        order.setId(8L);
        order.setOrderNo("SO8");
        order.setTotalAmount(payment.getAmount());
        order.setStatus("PENDING_PAYMENT");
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
