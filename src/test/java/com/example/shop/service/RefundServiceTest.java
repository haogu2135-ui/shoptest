package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import com.example.shop.repository.PaymentRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class RefundServiceTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/service/RefundService.java");

    @Test
    void refundServiceKeepsAtomicClaimAndIdempotentCompletionContract() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("TransactionDefinition.PROPAGATION_REQUIRES_NEW"));
        assertTrue(source.contains("executeInNewTransaction(() -> claimPaymentForRefund(order, normalizedRequestedAmount))"));
        assertTrue(source.contains("executeInNewTransaction(() -> finalizeRefundedPayment(payment.getId(), finalizedRefundReference))"));
        assertTrue(source.contains("Payment payment = findLatestRefundablePayment(order.getId());"));
        assertTrue(source.contains("paymentRepository.findLatestPaidByOrderId(orderId)"));
        assertTrue(source.contains("paymentRepository.findLatestReconcileRequiredByOrderId(orderId)"));
        assertTrue(source.contains("int claimed = paymentRepository.markRefunding(payment.getId());"));
        assertTrue(source.contains("if (STATUS_REFUNDED.equals(latestStatus))"));
        assertTrue(source.contains("if (STATUS_REFUNDING.equals(latestStatus))"));
        assertTrue(source.contains("paymentRepository.revertRefunding(payment.getId(), claimedStatus);"));
        assertTrue(source.contains("paymentRepository.markRefunded(paymentId, refundReference);"));
    }

    @Test
    void refundServiceKeepsGatewayRefundValidationAndIdempotencyContract() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("GatewayUrlValidator.requireOutboundHttpUrl(refundUrl"));
        assertTrue(source.contains("payload.put(\"idempotencyKey\", idempotencyKey);"));
        assertTrue(source.contains("headers.set(\"Idempotency-Key\", idempotencyKey);"));
        assertTrue(source.contains("circuitBreakerService.execute(\"payment-refund-\" + channel.getCode()"));
        assertTrue(source.contains("validateGatewayRefundAmount(root, expectedAmount, channel);"));
        assertTrue(source.contains("Gateway refund response is missing refund reference"));
        assertTrue(source.contains("Gateway refund response amount mismatch"));
        assertTrue(source.contains("Gateway refund response currency mismatch"));
        assertTrue(source.contains("validateStripeRefund(refund, payment, refundAmount);"));
        assertTrue(source.contains("Stripe refund is not completed"));
        assertTrue(source.contains("Stripe refund currency mismatch"));
        assertTrue(source.contains("Stripe refund amount mismatch"));
        assertTrue(source.contains("String base = \"return-refund-\" + order.getId() + \"-\" + payment.getId();"));
        assertTrue(source.contains("Manual refund reference must be 128 characters or less"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void mercadoPagoRefundCallsLiveApiWhenAccessTokenIsConfigured() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MANUAL");

        Order order = order(101L);
        Payment paid = mercadoPagoPayment(201L, order.getId(), new BigDecimal("199.90"), "123456789");
        Payment refunded = mercadoPagoPayment(201L, order.getId(), new BigDecimal("199.90"), "123456789");
        refunded.setStatus("REFUNDED");
        refunded.setRefundReference("987654321");

        when(paymentRepository.findLatestPaidByOrderId(101L)).thenReturn(paid);
        when(paymentRepository.markRefunding(201L)).thenReturn(1);
        when(paymentRepository.markRefunded(201L, "987654321")).thenReturn(1);
        when(paymentRepository.findById(201L)).thenReturn(refunded);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR-live-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);
        when(restTemplate.exchange(
                eq("http://127.0.0.1:9999/v1/payments/123456789/refunds"),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(String.class)))
                .thenReturn(ResponseEntity.ok("{\"id\":987654321,\"amount\":199.90,\"status\":\"approved\"}"));

        Payment result = service.refundPaidPayment(order, "Customer return");

        assertEquals("REFUNDED", result.getStatus());
        assertEquals("987654321", result.getRefundReference());
        ArgumentCaptor<HttpEntity<?>> entityCaptor = ArgumentCaptor.forClass(HttpEntity.class);
        verify(restTemplate).exchange(
                eq("http://127.0.0.1:9999/v1/payments/123456789/refunds"),
                eq(HttpMethod.POST),
                entityCaptor.capture(),
                eq(String.class));
        assertEquals("Bearer APP_USR-live-token", entityCaptor.getValue().getHeaders().getFirst("Authorization"));
        assertEquals("return-refund-101-201", entityCaptor.getValue().getHeaders().getFirst("X-Idempotency-Key"));
        verify(paymentRepository).markRefunded(201L, "987654321");
    }

    @Test
    void mercadoPagoRefundFallsBackToManualWhenUnconfiguredInManualMode() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MANUAL");

        Order order = order(102L);
        Payment paid = mercadoPagoPayment(202L, order.getId(), new BigDecimal("88.00"), "123456789");
        when(paymentRepository.findLatestPaidByOrderId(102L)).thenReturn(paid);
        when(paymentRepository.markRefunding(202L)).thenReturn(1);
        when(paymentRepository.markRefunded(202L, "MANUAL-REF-102")).thenReturn(1);
        when(paymentRepository.findById(202L)).thenReturn(paid);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");

        service.refundPaidPayment(order, "Customer return", "MANUAL-REF-102");

        verify(paymentRepository).markRefunded(202L, "MANUAL-REF-102");
        verifyNoInteractions(restTemplate);
    }

    @Test
    void mercadoPagoRefundFailsClosedWhenExplicitModeHasNoAccessToken() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MERCADO_PAGO");

        Order order = order(103L);
        Payment paid = mercadoPagoPayment(203L, order.getId(), new BigDecimal("50.00"), "123456789");
        when(paymentRepository.findLatestPaidByOrderId(103L)).thenReturn(paid);
        when(paymentRepository.markRefunding(203L)).thenReturn(1);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("");
        when(runtimeConfig.getString("mercadopago.access-token", "")).thenReturn("");

        IllegalStateException error = assertThrows(IllegalStateException.class,
                () -> service.refundPaidPayment(order, "Customer return"));

        assertEquals("Mercado Pago access token is not configured", error.getMessage());
        verify(paymentRepository).revertRefunding(203L, "PAID");
        verifyNoInteractions(restTemplate);
    }

    @Test
    void mercadoPagoRefundBlocksPrivateBaseUrlViaGatewayUrlValidator() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MERCADO_PAGO");

        Order order = order(104L);
        Payment paid = mercadoPagoPayment(204L, order.getId(), new BigDecimal("50.00"), "123456789");
        when(paymentRepository.findLatestPaidByOrderId(104L)).thenReturn(paid);
        when(paymentRepository.markRefunding(204L)).thenReturn(1);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR-live-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://169.254.169.254");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(false);

        assertThrows(IllegalStateException.class, () -> service.refundPaidPayment(order, "Customer return"));
        verify(paymentRepository).revertRefunding(204L, "PAID");
        verifyNoInteractions(restTemplate);
    }

    @Test
    void mercadoPagoRefundRejectsAmountMismatchAndKeepsRefundingForReconciliation() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        SystemAlertService systemAlertService = mock(SystemAlertService.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MERCADO_PAGO");
        ReflectionTestUtils.setField(service, "systemAlertService", systemAlertService);

        Order order = order(105L);
        Payment paid = mercadoPagoPayment(205L, order.getId(), new BigDecimal("199.90"), "123456789");
        when(paymentRepository.findLatestPaidByOrderId(105L)).thenReturn(paid);
        when(paymentRepository.markRefunding(205L)).thenReturn(1);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR-live-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(String.class)))
                .thenReturn(ResponseEntity.ok("{\"id\":987654321,\"amount\":100.00,\"status\":\"approved\"}"));

        IllegalStateException error = assertThrows(IllegalStateException.class,
                () -> service.refundPaidPayment(order, "Customer return"));

        assertEquals("Mercado Pago refund amount mismatch", error.getMessage());
        verify(paymentRepository, never()).revertRefunding(eq(205L), any());
        verify(systemAlertService).recordSecurityEvent(
                eq("ERROR"), eq("PAYMENT_RECONCILIATION"), anyString(), anyString(), eq("refund:ambiguous:payment:205"), anyString());
    }

    @Test
    void mercadoPagoRefundTimeoutKeepsRefundingAndRaisesAlertWhileDeterministic4xxReverts() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        SystemAlertService systemAlertService = mock(SystemAlertService.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MERCADO_PAGO");
        ReflectionTestUtils.setField(service, "systemAlertService", systemAlertService);

        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR-live-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);

        // Read timeout (ResourceAccessException) -> keep REFUNDING, raise admin alert
        Order timeoutOrder = order(107L);
        Payment timeoutPayment = mercadoPagoPayment(207L, timeoutOrder.getId(), new BigDecimal("120.00"), "123456789");
        when(paymentRepository.findLatestPaidByOrderId(107L)).thenReturn(timeoutPayment);
        when(paymentRepository.markRefunding(207L)).thenReturn(1);
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(String.class)))
                .thenThrow(new org.springframework.web.client.ResourceAccessException("Read timed out"));

        assertThrows(IllegalStateException.class, () -> service.refundPaidPayment(timeoutOrder, "Timeout case"));
        verify(paymentRepository, never()).revertRefunding(eq(207L), any());
        verify(systemAlertService).recordSecurityEvent(
                eq("ERROR"), eq("PAYMENT_RECONCILIATION"), anyString(), anyString(), eq("refund:ambiguous:payment:207"), anyString());

        // Deterministic 400 Bad Request -> safe to revert REFUNDING -> PAID
        Order badReqOrder = order(108L);
        Payment badReqPayment = mercadoPagoPayment(208L, badReqOrder.getId(), new BigDecimal("120.00"), "123456789");
        when(paymentRepository.findLatestPaidByOrderId(108L)).thenReturn(badReqPayment);
        when(paymentRepository.markRefunding(208L)).thenReturn(1);
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(String.class)))
                .thenThrow(org.springframework.web.client.HttpClientErrorException.create(
                        org.springframework.http.HttpStatus.BAD_REQUEST,
                        "Bad Request",
                        org.springframework.http.HttpHeaders.EMPTY,
                        new byte[0],
                        StandardCharsets.UTF_8));

        assertThrows(IllegalStateException.class, () -> service.refundPaidPayment(badReqOrder, "Bad request case"));
        verify(paymentRepository).revertRefunding(208L, "PAID");
    }

    @Test
    void concurrentRefundingRecentlyClaimedRejectsDuplicateProviderCall() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MERCADO_PAGO");

        Order order = order(106L);
        Payment refunding = mercadoPagoPayment(206L, order.getId(), new BigDecimal("199.90"), "123456789");
        refunding.setStatus("REFUNDING");
        refunding.setUpdatedAt(LocalDateTime.now().minusSeconds(10));

        when(paymentRepository.findLatestPaidByOrderId(106L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(106L)).thenReturn(null);
        when(paymentRepository.findLatestRefundedByOrderId(106L)).thenReturn(null);
        when(paymentRepository.findLatestByOrderId(106L)).thenReturn(refunding);
        when(runtimeConfig.getLong("refund.in-flight-guard-seconds", 120L)).thenReturn(120L);

        IllegalStateException error = assertThrows(IllegalStateException.class,
                () -> service.refundPaidPayment(order, "Duplicate retry"));

        assertEquals("Refund is already in progress for this payment", error.getMessage());
        verifyNoInteractions(restTemplate);
    }

    @Test
    @SuppressWarnings("unchecked")
    void activeInFlightRefundBlocksConcurrentCallerOnSamePayment() throws Exception {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MERCADO_PAGO");

        Order order = order(107L);
        Payment paid = mercadoPagoPayment(207L, order.getId(), new BigDecimal("199.90"), "123456789");
        Payment refunding = mercadoPagoPayment(207L, order.getId(), new BigDecimal("199.90"), "123456789");
        refunding.setStatus("REFUNDING");
        Payment refunded = mercadoPagoPayment(207L, order.getId(), new BigDecimal("199.90"), "123456789");
        refunded.setStatus("REFUNDED");
        refunded.setRefundReference("987654321");

        CountDownLatch providerEntered = new CountDownLatch(1);
        CountDownLatch releaseProvider = new CountDownLatch(1);

        when(paymentRepository.findLatestPaidByOrderId(107L)).thenReturn(paid);
        when(paymentRepository.markRefunding(207L)).thenReturn(1, 0);
        when(paymentRepository.findById(207L)).thenReturn(refunding, refunding, refunded);
        when(paymentRepository.markRefunded(207L, "987654321")).thenReturn(1);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR-live-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(String.class)))
                .thenAnswer(invocation -> {
                    providerEntered.countDown();
                    assertTrue(releaseProvider.await(5, TimeUnit.SECONDS));
                    return ResponseEntity.ok("{\"id\":987654321,\"amount\":199.90,\"status\":\"approved\"}");
                });

        ExecutorService executor = Executors.newSingleThreadExecutor();
        try {
            Future<Payment> firstCall = executor.submit(() -> service.refundPaidPayment(order, "First caller"));
            assertTrue(providerEntered.await(5, TimeUnit.SECONDS));

            IllegalStateException concurrentError = assertThrows(IllegalStateException.class,
                    () -> service.refundPaidPayment(order, "Second concurrent caller"));
            assertEquals("Refund is already in progress for this payment", concurrentError.getMessage());

            releaseProvider.countDown();
            Payment completed = firstCall.get(5, TimeUnit.SECONDS);
            assertEquals("REFUNDED", completed.getStatus());
        } finally {
            releaseProvider.countDown();
            executor.shutdownNow();
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void staleRefundingPaymentOlderThanGuardWindowCanStillRecover() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RefundService service = createRefundService(paymentRepository, runtimeConfig, restTemplate, "MERCADO_PAGO");

        Order order = order(108L);
        Payment staleRefunding = mercadoPagoPayment(208L, order.getId(), new BigDecimal("199.90"), "123456789");
        staleRefunding.setStatus("REFUNDING");
        staleRefunding.setUpdatedAt(LocalDateTime.now().minusMinutes(10));
        Payment refunded = mercadoPagoPayment(208L, order.getId(), new BigDecimal("199.90"), "123456789");
        refunded.setStatus("REFUNDED");
        refunded.setRefundReference("987654322");

        when(paymentRepository.findLatestPaidByOrderId(108L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(108L)).thenReturn(null);
        when(paymentRepository.findLatestRefundedByOrderId(108L)).thenReturn(null);
        when(paymentRepository.findLatestByOrderId(108L)).thenReturn(staleRefunding);
        when(paymentRepository.claimExpiredRefundingPayment(eq(208L), any(LocalDateTime.class))).thenReturn(1);
        when(paymentRepository.markRefunded(208L, "987654322")).thenReturn(1);
        when(paymentRepository.findById(208L)).thenReturn(refunded);
        when(runtimeConfig.getLong("refund.in-flight-guard-seconds", 120L)).thenReturn(120L);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR-live-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(String.class)))
                .thenReturn(ResponseEntity.ok("{\"id\":987654322,\"amount\":199.90,\"status\":\"approved\"}"));

        Payment result = service.refundPaidPayment(order, "Recover stuck refund");

        assertEquals("REFUNDED", result.getStatus());
        assertEquals("987654322", result.getRefundReference());
    }

    private RefundService createRefundService(PaymentRepository paymentRepository,
                                              RuntimeConfigService runtimeConfig,
                                              RestTemplate restTemplate,
                                              String refundMode) {
        RefundService service = new RefundService();
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel mp = new PaymentChannelConfig.Channel();
        mp.setCode("MERCADO_PAGO");
        mp.setProvider("GENERIC_REDIRECT");
        mp.setRefundMode(refundMode);
        mp.setCurrency("MXN");
        mp.setEnabled(true);
        channelConfig.setChannels(List.of(mp));
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        service.setRestTemplate(restTemplate);
        return service;
    }

    private Order order(Long id) {
        Order order = new Order();
        order.setId(id);
        order.setOrderNo("SO2026112700" + id);
        return order;
    }

    private Payment mercadoPagoPayment(Long id, Long orderId, BigDecimal amount, String providerReference) {
        Payment payment = new Payment();
        payment.setId(id);
        payment.setOrderId(orderId);
        payment.setOrderNo("SO2026112700" + orderId);
        payment.setChannel("MERCADO_PAGO");
        payment.setStatus("PAID");
        payment.setAmount(amount);
        payment.setProviderReference(providerReference);
        return payment;
    }
}
