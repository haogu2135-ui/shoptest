package com.example.shop.service;

import lombok.extern.slf4j.Slf4j;

import com.example.shop.config.HttpClientConfig;
import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.util.GatewayUrlValidator;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stripe.exception.ApiConnectionException;
import com.stripe.exception.StripeException;
import com.stripe.model.Refund;
import com.stripe.model.checkout.Session;
import com.stripe.net.RequestOptions;
import com.stripe.param.RefundCreateParams;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.Currency;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

@Service
@Slf4j
public class RefundService {
    private static final String STATUS_PAID = "PAID";
    private static final String STATUS_RECONCILE_REQUIRED = "RECONCILE_REQUIRED";
    private static final String STATUS_REFUNDED = "REFUNDED";
    private static final String STATUS_REFUNDING = "REFUNDING";
    private static final Set<String> RECONCILE_ORDER_STATUSES = Set.of("CANCELLED", "PENDING_PAYMENT");
    private static final long DEFAULT_REFUND_IN_FLIGHT_GUARD_SECONDS = 120L;

    @Autowired
    private PaymentRepository paymentRepository;
    @Autowired
    private PaymentChannelConfig paymentChannelConfig;
    @Autowired
    private RuntimeConfigService runtimeConfig;
    @Autowired
    private CircuitBreakerService circuitBreakerService;
    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;
    @Autowired(required = false)
    private SystemAlertService systemAlertService;

    private RestTemplate restTemplate = HttpClientConfig.defaultRestTemplate();
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Set<Long> inFlightRefundPaymentIds = ConcurrentHashMap.newKeySet();

    @Autowired
    public void setRestTemplate(RestTemplate restTemplate) {
        if (restTemplate != null) {
            this.restTemplate = restTemplate;
        }
    }

    public boolean isAutoRefundable(Payment payment) {
        if (payment == null) {
            return false;
        }
        PaymentChannelConfig.Channel channel = paymentChannelConfig == null
                ? null
                : paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
        if (shouldRefundViaStripe(payment, channel)) {
            return !isBlank(stripeSecretKey());
        }
        if (shouldRefundViaGenericApi(channel)) {
            return true;
        }
        if (shouldRefundViaMercadoPago(payment, channel)) {
            return !isBlank(mercadoPagoAccessToken());
        }
        return false;
    }

    public Payment refundPaidPayment(Order order, String reason) {
        return refundPaidPayment(order, reason, null, null);
    }

    public Payment refundPaidPayment(Order order, String reason, String manualRefundReference) {
        return refundPaidPayment(order, reason, manualRefundReference, null);
    }

    public Payment refundPaidPayment(Order order, String reason, String manualRefundReference, BigDecimal requestedAmount) {
        String normalizedReason = normalizeReason(reason);
        String normalizedManualReference = normalizeManualRefundReference(manualRefundReference);
        BigDecimal normalizedRequestedAmount = normalizeRequestedRefundAmount(requestedAmount);
        // Commit the REFUNDING crash-recovery transition in a short transaction
        // before issuing external provider HTTP calls so DB locks are never held
        // across network I/O and a downstream rollback cannot erase in-flight state.
        RefundClaim claim = executeInNewTransaction(() -> claimPaymentForRefund(order, normalizedRequestedAmount));
        if (claim.alreadyRefunded) {
            return claim.payment;
        }
        return completeRefundingPayment(
                order,
                claim.payment,
                normalizedReason,
                normalizedManualReference,
                claim.effectiveRefundAmount,
                claim.alreadyRefundedAmount,
                claim.partialRefund,
                claim.newlyClaimed,
                claim.claimedStatus);
    }

    static BigDecimal normalizeRequestedRefundAmount(BigDecimal requestedAmount) {
        if (requestedAmount == null) {
            return null;
        }
        if (requestedAmount.signum() <= 0) {
            throw new IllegalArgumentException("Refund amount must be greater than zero");
        }
        try {
            return requestedAmount.setScale(2, RoundingMode.UNNECESSARY);
        } catch (ArithmeticException ex) {
            throw new IllegalArgumentException("Refund amount must have at most two decimal places", ex);
        }
    }

    private RefundClaim claimPaymentForRefund(Order order, BigDecimal requestedAmount) {
        Payment payment = findLatestRefundablePayment(order.getId());
        if (payment != null && transactionManager != null) {
            Payment current = paymentRepository.findByIdForUpdate(payment.getId());
            if (current == null || !payment.getStatus().equals(current.getStatus())
                    || !order.getId().equals(current.getOrderId())) {
                throw new IllegalStateException("Payment changed during refund claim; refresh before retrying");
            }
            payment = current;
        }
        if (payment == null) {
            Payment refunded = paymentRepository.findLatestRefundedByOrderId(order.getId());
            if (refunded != null) {
                if (requestedAmount != null) {
                    throw new DeterministicRefundRejectionException("Payment has already been fully refunded");
                }
                return RefundClaim.alreadyRefunded(refunded);
            }
            Payment latest = paymentRepository.findLatestByOrderId(order.getId());
            if (latest != null && STATUS_REFUNDING.equals(latest.getStatus())) {
                claimExpiredRefundingPaymentOrThrow(latest);
                BigDecimal already = safeRefundedAmount(latest);
                BigDecimal effective = resolveEffectiveRefundAmount(latest, already, requestedAmount);
                boolean partial = already.add(effective).compareTo(latest.getAmount()) < 0;
                String inferredStatus = inferExistingRefundingStatus(order, latest);
                return RefundClaim.existingRefunding(latest, inferredStatus, effective, already, partial);
            }
            throw new DeterministicRefundRejectionException("No paid payment found for refund");
        }
        BigDecimal alreadyRefunded = safeRefundedAmount(payment);
        BigDecimal effectiveAmount = resolveEffectiveRefundAmount(payment, alreadyRefunded, requestedAmount);
        boolean partialRefund = alreadyRefunded.add(effectiveAmount).compareTo(payment.getAmount()) < 0;
        String claimedStatus = refundClaimRevertStatus(payment);
        int claimed = paymentRepository.markRefunding(payment.getId());
        if (claimed == 0) {
            String latestStatus = resolveLatestPaymentStatus(payment.getId());
            if (STATUS_REFUNDED.equals(latestStatus)) {
                if (requestedAmount != null) {
                    throw new DeterministicRefundRejectionException("Payment has already been fully refunded");
                }
                return RefundClaim.alreadyRefunded(paymentRepository.findById(payment.getId()));
            }
            if (STATUS_REFUNDING.equals(latestStatus)) {
                Payment latest = paymentRepository.findById(payment.getId());
                Payment target = latest == null ? payment : latest;
                claimExpiredRefundingPaymentOrThrow(target);
                BigDecimal latestAlready = safeRefundedAmount(target);
                BigDecimal latestEffective = resolveEffectiveRefundAmount(target, latestAlready, requestedAmount);
                boolean latestPartial = latestAlready.add(latestEffective).compareTo(target.getAmount()) < 0;
                String inferredStatus = STATUS_RECONCILE_REQUIRED.equals(claimedStatus)
                        ? STATUS_RECONCILE_REQUIRED
                        : inferExistingRefundingStatus(order, target);
                return RefundClaim.existingRefunding(target, inferredStatus, latestEffective, latestAlready, latestPartial);
            }
            throw new DeterministicRefundRejectionException("Refund state claim failed");
        }
        return RefundClaim.newlyClaimed(payment, claimedStatus, effectiveAmount, alreadyRefunded, partialRefund);
    }

    private BigDecimal safeRefundedAmount(Payment payment) {
        if (payment == null || payment.getRefundedAmount() == null) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return payment.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal resolveEffectiveRefundAmount(Payment payment, BigDecimal alreadyRefunded, BigDecimal requestedAmount) {
        BigDecimal paymentAmount = payment == null ? null : payment.getAmount();
        if (paymentAmount == null || paymentAmount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new DeterministicRefundRejectionException("Payment amount is invalid");
        }
        BigDecimal remaining = paymentAmount.subtract(alreadyRefunded).setScale(2, RoundingMode.HALF_UP);
        if (remaining.compareTo(BigDecimal.ZERO) <= 0) {
            throw new DeterministicRefundRejectionException("No refundable balance remains for this payment");
        }
        if (requestedAmount == null) {
            return remaining;
        }
        if (requestedAmount.compareTo(remaining) > 0) {
            throw new IllegalArgumentException("Refund amount exceeds remaining refundable balance of " + remaining.toPlainString());
        }
        return requestedAmount;
    }

    private Payment completeRefundingPayment(Order order,
                                             Payment payment,
                                             String normalizedReason,
                                             String normalizedManualReference,
                                             BigDecimal effectiveRefundAmount,
                                             BigDecimal alreadyRefundedAmount,
                                             boolean partialRefund,
                                             boolean newlyClaimed,
                                             String claimedStatus) {
        Long paymentId = payment.getId();
        if (paymentId != null && !inFlightRefundPaymentIds.add(paymentId)) {
            throw new IllegalStateException("Refund is already in progress for this payment");
        }
        try {
            PaymentChannelConfig.Channel channel = paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
            String idempotencyKey = refundIdempotencyKey(order, payment, alreadyRefundedAmount, effectiveRefundAmount, partialRefund);
            String refundReference;
            try {
                if (shouldRefundViaStripe(payment, channel)) {
                    boolean explicitAmount = partialRefund || alreadyRefundedAmount.compareTo(BigDecimal.ZERO) > 0;
                    refundReference = refundStripePayment(order, payment, effectiveRefundAmount, explicitAmount, idempotencyKey);
                } else if (shouldRefundViaGenericApi(channel)) {
                    refundReference = refundGenericApiPayment(order, payment, channel, normalizedReason, effectiveRefundAmount, idempotencyKey);
                } else if (shouldRefundViaMercadoPago(payment, channel)) {
                    refundReference = refundMercadoPagoPayment(order, payment, effectiveRefundAmount, idempotencyKey);
                } else {
                    if (isBlank(normalizedManualReference)) {
                        throw new IllegalArgumentException(
                                "Manual refund reference is required for non-integrated payment channel: " + payment.getChannel());
                    }
                    String previous = trimToNull(payment.getRefundReference());
                    if (normalizedManualReference.contains(",")) {
                        throw new IllegalArgumentException("Manual refund reference must not contain commas");
                    }
                    if (previous != null && containsRefundReference(previous, normalizedManualReference)) {
                        throw new IllegalArgumentException("Manual refund reference already recorded for this payment");
                    }
                    // Dropping earlier bank references would make a later replay look like a new refund.
                    if (previous != null && previous.length() + 1 + normalizedManualReference.length() > 128) {
                        throw new IllegalArgumentException("Manual refund reference history exceeds 128 characters");
                    }
                    refundReference = normalizedManualReference;
                }
            } catch (RuntimeException e) {
                if (isDeterministicRefundRejection(e)) {
                    if (newlyClaimed) {
                        executeInNewTransaction(() -> {
                            paymentRepository.revertRefunding(payment.getId(), claimedStatus);
                            return null;
                        });
                    }
                } else {
                    log.error("Keeping payment in REFUNDING after ambiguous provider refund failure to prevent double-refund: paymentId={}, orderId={}, channel={}, newlyClaimed={}, reason={}",
                            payment.getId(), order == null ? null : order.getId(), payment.getChannel(), newlyClaimed, e.getMessage());
                    raiseAmbiguousRefundAlert(order, payment, effectiveRefundAmount, e);
                }
                throw e;
            }
            final String finalizedRefundReference = appendRefundReference(payment.getRefundReference(), refundReference);
            if (partialRefund) {
                BigDecimal cumulativeRefunded = alreadyRefundedAmount.add(effectiveRefundAmount).setScale(2, RoundingMode.HALF_UP);
                return executeInNewTransaction(() -> finalizePartialRefundedPayment(
                        payment.getId(), cumulativeRefunded, finalizedRefundReference, claimedStatus));
            }
            return executeInNewTransaction(() -> finalizeRefundedPayment(payment.getId(), finalizedRefundReference));
        } finally {
            if (paymentId != null) {
                inFlightRefundPaymentIds.remove(paymentId);
            }
        }
    }

    private Payment finalizePartialRefundedPayment(Long paymentId,
                                                   BigDecimal cumulativeRefunded,
                                                   String combinedReference,
                                                   String nextStatus) {
        int updated = paymentRepository.recordPartialRefund(paymentId, cumulativeRefunded, combinedReference, nextStatus);
        if (updated == 0) {
            Payment latest = paymentRepository.findById(paymentId);
            if (latest != null && (STATUS_REFUNDED.equals(latest.getStatus())
                    || (latest.getRefundedAmount() != null
                            && cumulativeRefunded != null
                            && latest.getRefundedAmount().compareTo(cumulativeRefunded) >= 0))) {
                log.info("Partial refund state already finalized concurrently: paymentId={}, status={}, refundedAmount={}, target={}",
                        paymentId, latest.getStatus(), latest.getRefundedAmount(), cumulativeRefunded);
                return latest;
            }
            throw new IllegalStateException("Partial refund state update failed");
        }
        return paymentRepository.findById(paymentId);
    }

    private String appendRefundReference(String existingReference, String newReference) {
        String existing = trimToNull(existingReference);
        String next = trimToNull(newReference);
        if (existing == null) {
            return next;
        }
        if (next == null || containsRefundReference(existing, next)) {
            return existing;
        }
        String combined = existing + "," + next;
        if (combined.length() <= 128) {
            return combined;
        }
        return next.length() <= 128 ? next : next.substring(0, 128);
    }

    private boolean containsRefundReference(String existingReferences, String candidate) {
        for (String token : existingReferences.split(",")) {
            if (candidate.equals(token.trim())) {
                return true;
            }
        }
        return false;
    }

    private Payment finalizeRefundedPayment(Long paymentId, String refundReference) {
        int updated = paymentRepository.markRefunded(paymentId, refundReference);
        if (updated == 0 && !STATUS_REFUNDED.equals(resolveLatestPaymentStatus(paymentId))) {
            throw new IllegalStateException("Refund state update failed");
        }
        return paymentRepository.findById(paymentId);
    }

    private <T> T executeInNewTransaction(Supplier<T> action) {
        if (transactionManager == null) {
            return action.get();
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template.execute(status -> action.get());
    }

    private static final class RefundClaim {
        private final Payment payment;
        private final boolean alreadyRefunded;
        private final boolean newlyClaimed;
        private final String claimedStatus;
        private final BigDecimal effectiveRefundAmount;
        private final BigDecimal alreadyRefundedAmount;
        private final boolean partialRefund;

        private RefundClaim(Payment payment,
                            boolean alreadyRefunded,
                            boolean newlyClaimed,
                            String claimedStatus,
                            BigDecimal effectiveRefundAmount,
                            BigDecimal alreadyRefundedAmount,
                            boolean partialRefund) {
            this.payment = payment;
            this.alreadyRefunded = alreadyRefunded;
            this.newlyClaimed = newlyClaimed;
            this.claimedStatus = claimedStatus;
            this.effectiveRefundAmount = effectiveRefundAmount;
            this.alreadyRefundedAmount = alreadyRefundedAmount;
            this.partialRefund = partialRefund;
        }

        private static RefundClaim alreadyRefunded(Payment payment) {
            return new RefundClaim(payment, true, false, STATUS_PAID, BigDecimal.ZERO, BigDecimal.ZERO, false);
        }

        private static RefundClaim existingRefunding(Payment payment,
                                                     String claimedStatus,
                                                     BigDecimal effectiveRefundAmount,
                                                     BigDecimal alreadyRefundedAmount,
                                                     boolean partialRefund) {
            String normalizedStatus = STATUS_RECONCILE_REQUIRED.equals(claimedStatus)
                    ? STATUS_RECONCILE_REQUIRED
                    : STATUS_PAID;
            return new RefundClaim(payment, false, false, normalizedStatus, effectiveRefundAmount, alreadyRefundedAmount, partialRefund);
        }

        private static RefundClaim newlyClaimed(Payment payment,
                                                String claimedStatus,
                                                BigDecimal effectiveRefundAmount,
                                                BigDecimal alreadyRefundedAmount,
                                                boolean partialRefund) {
            return new RefundClaim(payment, false, true, claimedStatus, effectiveRefundAmount, alreadyRefundedAmount, partialRefund);
        }
    }

    private void claimExpiredRefundingPaymentOrThrow(Payment payment) {
        if (payment == null) {
            return;
        }
        Long paymentId = payment.getId();
        if ((paymentId != null && inFlightRefundPaymentIds.contains(paymentId)) || isRecentlyClaimedRefunding(payment)) {
            throw new IllegalStateException("Refund is already in progress for this payment");
        }
        if (paymentId != null) {
            long guardSeconds = refundInFlightGuardSeconds();
            LocalDateTime cutoff = guardSeconds > 0
                    ? LocalDateTime.now().minusSeconds(guardSeconds)
                    : LocalDateTime.now().plusSeconds(1);
            int claimed = paymentRepository.claimExpiredRefundingPayment(paymentId, cutoff);
            if (claimed == 0) {
                throw new IllegalStateException("Refund is already in progress for this payment");
            }
        }
    }

    private boolean isRecentlyClaimedRefunding(Payment payment) {
        LocalDateTime updatedAt = payment.getUpdatedAt();
        if (updatedAt == null) {
            return false;
        }
        long guardSeconds = refundInFlightGuardSeconds();
        if (guardSeconds <= 0) {
            return false;
        }
        return !updatedAt.isBefore(LocalDateTime.now().minusSeconds(guardSeconds));
    }

    private long refundInFlightGuardSeconds() {
        if (runtimeConfig == null) {
            return DEFAULT_REFUND_IN_FLIGHT_GUARD_SECONDS;
        }
        long configured = runtimeConfig.getLong("refund.in-flight-guard-seconds", DEFAULT_REFUND_IN_FLIGHT_GUARD_SECONDS);
        return configured > 0 ? configured : DEFAULT_REFUND_IN_FLIGHT_GUARD_SECONDS;
    }

    private Payment findLatestRefundablePayment(Long orderId) {
        Payment payment = paymentRepository.findLatestPaidByOrderId(orderId);
        if (payment != null) {
            return payment;
        }
        return paymentRepository.findLatestReconcileRequiredByOrderId(orderId);
    }

    private String refundClaimRevertStatus(Payment payment) {
        return STATUS_RECONCILE_REQUIRED.equals(payment.getStatus()) ? STATUS_RECONCILE_REQUIRED : STATUS_PAID;
    }

    private String inferExistingRefundingStatus(Order order, Payment payment) {
        if (payment != null && STATUS_RECONCILE_REQUIRED.equals(payment.getStatus())) {
            return STATUS_RECONCILE_REQUIRED;
        }
        if (order != null && order.getStatus() != null && RECONCILE_ORDER_STATUSES.contains(order.getStatus())) {
            return STATUS_RECONCILE_REQUIRED;
        }
        return STATUS_PAID;
    }

    private boolean shouldRefundViaStripe(Payment payment, PaymentChannelConfig.Channel channel) {
        if (channel == null) {
            return "STRIPE".equals(payment.getChannel());
        }
        return "STRIPE".equals(channel.getCode())
                || "STRIPE".equalsIgnoreCase(channel.getProvider())
                || "STRIPE".equalsIgnoreCase(channel.getRefundMode());
    }

    private boolean shouldRefundViaGenericApi(PaymentChannelConfig.Channel channel) {
        return channel != null
                && "GENERIC_API".equalsIgnoreCase(channel.getRefundMode())
                && !isBlank(channel.getRefundUrl());
    }

    private boolean isMercadoPagoChannel(Payment payment, PaymentChannelConfig.Channel channel) {
        if (channel != null) {
            return "MERCADO_PAGO".equals(channel.getCode())
                    || "MERCADO_PAGO".equalsIgnoreCase(channel.getProvider())
                    || "MERCADO_PAGO".equalsIgnoreCase(channel.getRefundMode());
        }
        return payment != null && "MERCADO_PAGO".equalsIgnoreCase(trimToNull(payment.getChannel()));
    }

    private boolean requiresMercadoPagoApiRefund(PaymentChannelConfig.Channel channel) {
        return channel != null
                && ("MERCADO_PAGO".equalsIgnoreCase(channel.getRefundMode())
                || "MERCADO_PAGO".equalsIgnoreCase(channel.getProvider()));
    }

    private boolean shouldRefundViaMercadoPago(Payment payment, PaymentChannelConfig.Channel channel) {
        if (!isMercadoPagoChannel(payment, channel) || shouldRefundViaGenericApi(channel)) {
            return false;
        }
        if (requiresMercadoPagoApiRefund(channel)) {
            return true;
        }
        return !isBlank(mercadoPagoAccessToken());
    }

    private String refundMercadoPagoPayment(Order order, Payment payment, BigDecimal refundAmount, String idempotencyKey) {
        String accessToken = mercadoPagoAccessToken();
        if (isBlank(accessToken)) {
            throw new DeterministicRefundRejectionException("Mercado Pago access token is not configured");
        }
        String providerPaymentId = firstNonBlank(payment.getProviderReference(), payment.getTransactionId());
        if (isBlank(providerPaymentId)) {
            throw new DeterministicRefundRejectionException("Mercado Pago payment reference is missing");
        }
        if (refundAmount == null || refundAmount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new DeterministicRefundRejectionException("Payment amount is invalid");
        }
        String baseUrl = mercadoPagoApiBaseUrl().replaceAll("/+$", "");
        String rawRefundUrl = baseUrl + "/v1/payments/"
                + URLEncoder.encode(providerPaymentId, StandardCharsets.UTF_8)
                + "/refunds";
        boolean allowLocal = runtimeConfig != null && runtimeConfig.getBoolean("payment.gateway-allow-local", false);
        String safeRefundUrl = requireSafeOutboundUrl(rawRefundUrl, allowLocal, "Mercado Pago refund URL");

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setAccept(List.of(MediaType.APPLICATION_JSON));
        headers.setBearerAuth(accessToken);
        headers.set("X-Idempotency-Key", idempotencyKey);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("amount", refundAmount.setScale(2, RoundingMode.HALF_UP));

        ResponseEntity<String> response;
        try {
            response = circuitBreakerService.execute("payment-refund-MERCADO_PAGO", () -> restTemplate.exchange(
                    safeRefundUrl,
                    HttpMethod.POST,
                    new HttpEntity<>(payload, headers),
                    String.class));
        } catch (HttpClientErrorException e) {
            log.warn("Mercado Pago refund rejected by provider: orderId={}, paymentId={}, status={}",
                    order.getId(), payment.getId(), e.getRawStatusCode(), e);
            if (isDeterministic4xx(e.getRawStatusCode())) {
                throw new DeterministicRefundRejectionException(
                        "Mercado Pago refund rejected with status " + e.getRawStatusCode(), e);
            }
            throw new IllegalStateException("Mercado Pago refund failed. Payment provider is temporarily unavailable", e);
        } catch (RestClientException e) {
            log.warn("Mercado Pago refund request failed: orderId={}, paymentId={}", order.getId(), payment.getId(), e);
            throw new IllegalStateException("Mercado Pago refund failed. Payment provider is temporarily unavailable", e);
        }
        if (!response.getStatusCode().is2xxSuccessful()) {
            if (isDeterministic4xx(response.getStatusCodeValue())) {
                throw new DeterministicRefundRejectionException(
                        "Mercado Pago refund failed with status " + response.getStatusCodeValue());
            }
            throw new IllegalStateException("Mercado Pago refund failed with status " + response.getStatusCodeValue());
        }
        return parseMercadoPagoRefundReference(response.getBody(), refundAmount);
    }

    private String parseMercadoPagoRefundReference(String responseBody, BigDecimal expectedAmount) {
        if (isBlank(responseBody)) {
            throw new IllegalStateException("Mercado Pago refund response is empty");
        }
        try {
            JsonNode root = objectMapper.readTree(responseBody);
            String status = readText(root, "status");
            if (status == null || !"approved".equalsIgnoreCase(status.trim())) {
                throw new IllegalStateException("Mercado Pago refund is not completed");
            }
            String amountText = readText(root, "amount");
            if (amountText == null) {
                throw new IllegalStateException("Mercado Pago refund response is missing refunded amount");
            }
            BigDecimal refundedAmount;
            try {
                refundedAmount = new BigDecimal(amountText);
            } catch (NumberFormatException e) {
                throw new IllegalStateException("Mercado Pago refund response amount is invalid");
            }
            if (expectedAmount == null || refundedAmount.compareTo(expectedAmount) != 0) {
                throw new IllegalStateException("Mercado Pago refund amount mismatch");
            }
            String reference = readText(root, "id");
            if (reference == null) {
                throw new IllegalStateException("Mercado Pago refund response is missing refund reference");
            }
            return reference;
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("Mercado Pago refund response is invalid");
        }
    }

    private String mercadoPagoAccessToken() {
        if (runtimeConfig == null) {
            return "";
        }
        String token = firstNonBlank(
                runtimeConfig.getString("payment.mercado-pago.access-token", ""),
                runtimeConfig.getString("mercadopago.access-token", ""));
        return token == null ? "" : token;
    }

    private String mercadoPagoApiBaseUrl() {
        if (runtimeConfig == null) {
            return "https://api.mercadopago.com";
        }
        String configured = trimToNull(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"));
        return configured == null ? "https://api.mercadopago.com" : configured;
    }

    private String refundStripePayment(Order order, Payment payment, BigDecimal refundAmount, boolean explicitAmount, String idempotencyKey) {
        String secretKey = stripeSecretKey();
        if (isBlank(secretKey)) {
            throw new DeterministicRefundRejectionException("Stripe secret key is not configured");
        }
        String paymentIntent = resolveStripePaymentIntent(payment);
        if (isBlank(paymentIntent)) {
            throw new DeterministicRefundRejectionException("Stripe payment intent is missing");
        }
        PaymentChannelConfig.Channel channel = paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
        if (channel == null) {
            throw new DeterministicRefundRejectionException("Stripe payment channel is not configured");
        }
        String expectedCurrency = resolveCurrency(channel);
        try {
            RefundCreateParams.Builder paramsBuilder = RefundCreateParams.builder()
                    .setPaymentIntent(paymentIntent);
            if (explicitAmount) {
                paramsBuilder.setAmount(toStripeMinorUnit(refundAmount, expectedCurrency));
            }
            Refund refund = Refund.create(
                    paramsBuilder.build(),
                    stripeRequestOptions(secretKey, idempotencyKey));
            validateStripeRefund(refund, payment, refundAmount);
            return refund.getId();
        } catch (StripeException e) {
            throw stripeProviderUnavailable("Stripe refund failed", e);
        }
    }

    private void validateStripeRefund(Refund refund, Payment payment, BigDecimal expectedRefundAmount) {
        if (refund == null || isBlank(refund.getId())) {
            throw new IllegalStateException("Stripe refund response is missing refund reference");
        }
        if (!"succeeded".equalsIgnoreCase(trimToNull(refund.getStatus()))) {
            throw new IllegalStateException("Stripe refund is not completed");
        }
        PaymentChannelConfig.Channel channel = paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
        if (channel == null) {
            throw new IllegalStateException("Stripe payment channel is not configured");
        }
        String expectedCurrency = resolveCurrency(channel);
        String actualCurrency = trimToNull(refund.getCurrency());
        if (actualCurrency == null || !expectedCurrency.equalsIgnoreCase(actualCurrency)) {
            throw new IllegalStateException("Stripe refund currency mismatch");
        }
        long expectedAmount = toStripeMinorUnit(expectedRefundAmount, expectedCurrency);
        if (refund.getAmount() == null || refund.getAmount().longValue() != expectedAmount) {
            throw new IllegalStateException("Stripe refund amount mismatch");
        }
    }

    private long toStripeMinorUnit(BigDecimal amount, String currency) {
        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalStateException("Payment amount is invalid");
        }
        return amount.movePointRight(currencyFractionDigits(currency))
                .setScale(0, RoundingMode.HALF_UP)
                .longValueExact();
    }

    private int currencyFractionDigits(String currency) {
        try {
            int digits = Currency.getInstance(currency).getDefaultFractionDigits();
            return digits < 0 ? 2 : digits;
        } catch (IllegalArgumentException e) {
            return 2;
        }
    }

    private String resolveStripePaymentIntent(Payment payment) {
        String transactionId = trimToNull(payment.getTransactionId());
        if (transactionId != null && transactionId.startsWith("pi_")) {
            return transactionId;
        }
        String providerReference = trimToNull(payment.getProviderReference());
        String sessionId = firstNonBlank(
                providerReference != null && providerReference.startsWith("cs_") ? providerReference : null,
                transactionId != null && transactionId.startsWith("cs_") ? transactionId : null);
        if (sessionId == null) {
            return null;
        }
        try {
            Session session = Session.retrieve(sessionId, stripeRequestOptions(stripeSecretKey()));
            return trimToNull(session.getPaymentIntent());
        } catch (StripeException e) {
            throw stripeProviderUnavailable("Stripe payment lookup failed", e);
        }
    }

    private String refundGenericApiPayment(Order order,
                                           Payment payment,
                                           PaymentChannelConfig.Channel channel,
                                           String reason,
                                           BigDecimal refundAmount,
                                           String idempotencyKey) {
        String refundUrl = trimToNull(channel.getRefundUrl());
        if (refundUrl == null) {
            throw new DeterministicRefundRejectionException("Refund URL is not configured for channel " + channel.getCode());
        }
        String safeRefundUrl;
        try {
            safeRefundUrl = GatewayUrlValidator.requireOutboundHttpUrl(refundUrl, runtimeConfig.getBoolean("payment.gateway-allow-local", false), "Refund URL");
        } catch (IllegalStateException ex) {
            throw new DeterministicRefundRejectionException(ex.getMessage(), ex);
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("orderId", order.getId());
        payload.put("orderNo", order.getOrderNo());
        payload.put("paymentId", payment.getId());
        payload.put("transactionId", payment.getTransactionId());
        payload.put("providerReference", payment.getProviderReference());
        payload.put("channel", payment.getChannel());
        payload.put("amount", normalizeAmount(refundAmount));
        payload.put("currency", resolveCurrency(channel));
        payload.put("reason", firstNonBlank(reason, "RETURN_COMPLETED"));
        payload.put("merchantId", trimToNull(channel.getMerchantId()));
        payload.put("idempotencyKey", idempotencyKey);
        ResponseEntity<String> response;
        try {
            response = circuitBreakerService.execute("payment-refund-" + channel.getCode(), () -> restTemplate.exchange(
                    safeRefundUrl,
                    HttpMethod.POST,
                    new HttpEntity<>(payload, buildHeaders(channel, idempotencyKey)),
                    String.class));
        } catch (HttpClientErrorException e) {
            if (isDeterministic4xx(e.getRawStatusCode())) {
                throw new DeterministicRefundRejectionException("Gateway refund request rejected: " + e.getMessage(), e);
            }
            throw new IllegalStateException("Gateway refund request failed: " + e.getMessage(), e);
        } catch (RestClientException e) {
            throw new IllegalStateException("Gateway refund request failed: " + e.getMessage(), e);
        }
        if (!response.getStatusCode().is2xxSuccessful()) {
            if (isDeterministic4xx(response.getStatusCodeValue())) {
                throw new DeterministicRefundRejectionException(
                        "Gateway refund request failed with status " + response.getStatusCodeValue());
            }
            throw new IllegalStateException("Gateway refund request failed with status " + response.getStatusCodeValue());
        }
        return parseRefundReference(response.getBody(), refundAmount, channel);
    }

    private HttpHeaders buildHeaders(PaymentChannelConfig.Channel channel, String idempotencyKey) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        String authHeaderName = trimToNull(channel.getAuthHeaderName());
        String authHeaderValue = trimToNull(channel.getAuthHeaderValue());
        if (authHeaderName != null && authHeaderValue != null) {
            headers.set(authHeaderName, authHeaderValue);
        }
        headers.set("Idempotency-Key", idempotencyKey);
        return headers;
    }

    private String parseRefundReference(String responseBody, BigDecimal expectedAmount, PaymentChannelConfig.Channel channel) {
        if (isBlank(responseBody)) {
            throw new IllegalStateException("Gateway refund response is empty");
        }
        try {
            JsonNode root = objectMapper.readTree(responseBody);
            String status = readText(root, "status");
            if (status != null) {
                String normalized = status.trim().toUpperCase(Locale.ROOT);
                if (!"SUCCESS".equals(normalized) && !"REFUNDED".equals(normalized) && !"OK".equals(normalized)) {
                    throw new IllegalStateException("Gateway refund rejected with status " + status);
                }
            }
            validateGatewayRefundAmount(root, expectedAmount, channel);
            String reference = firstNonBlank(
                    readText(root, "refundReference"),
                    readText(root, "refundId"),
                    readText(root, "reference"),
                    readText(root, "id"));
            if (reference == null) {
                throw new IllegalStateException("Gateway refund response is missing refund reference");
            }
            return reference;
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("Gateway refund response is invalid");
        }
    }

    private void validateGatewayRefundAmount(JsonNode root, BigDecimal expectedAmount, PaymentChannelConfig.Channel channel) {
        String amountText = firstNonBlank(
                readText(root, "amount"),
                readText(root, "refundAmount"),
                readText(root, "refundedAmount"),
                readText(root, "amountRefunded"));
        if (amountText == null) {
            throw new IllegalStateException("Gateway refund response is missing refunded amount");
        }
        BigDecimal refundedAmount;
        try {
            refundedAmount = new BigDecimal(amountText);
        } catch (NumberFormatException e) {
            throw new IllegalStateException("Gateway refund response amount is invalid");
        }
        if (expectedAmount == null || refundedAmount.compareTo(expectedAmount) != 0) {
            throw new IllegalStateException("Gateway refund response amount mismatch");
        }
        String expectedCurrency = resolveCurrency(channel);
        String actualCurrency = firstNonBlank(
                readText(root, "currency"),
                readText(root, "refundCurrency"),
                readText(root, "refundedCurrency"));
        if (actualCurrency == null) {
            throw new IllegalStateException("Gateway refund response is missing currency");
        }
        if (!expectedCurrency.equalsIgnoreCase(actualCurrency)) {
            throw new IllegalStateException("Gateway refund response currency mismatch");
        }
    }

    private String resolveLatestPaymentStatus(Long paymentId) {
        Payment latest = paymentRepository.findById(paymentId);
        return latest == null ? null : latest.getStatus();
    }

    private String resolveCurrency(PaymentChannelConfig.Channel channel) {
        String currency = channel.getCurrency();
        if (currency == null || currency.trim().isEmpty()) {
            currency = paymentChannelConfig.getDefaultCurrency();
        }
        return currency == null ? "MXN" : currency.trim().toUpperCase(Locale.ROOT);
    }

    private String normalizeAmount(BigDecimal amount) {
        return amount == null ? "0" : amount.stripTrailingZeros().toPlainString();
    }

    private String refundIdempotencyKey(Order order,
                                        Payment payment,
                                        BigDecimal alreadyRefundedAmount,
                                        BigDecimal effectiveRefundAmount,
                                        boolean partialRefund) {
        String base = "return-refund-" + order.getId() + "-" + payment.getId();
        if (!partialRefund && (alreadyRefundedAmount == null || alreadyRefundedAmount.compareTo(BigDecimal.ZERO) == 0)) {
            return base;
        }
        return base + "-" + normalizeAmount(alreadyRefundedAmount) + "-" + normalizeAmount(effectiveRefundAmount);
    }

    private String normalizeReason(String reason) {
        String normalized = trimToNull(reason);
        if (normalized == null) {
            return null;
        }
        return normalized.length() > 500 ? normalized.substring(0, 500) : normalized;
    }

    private String normalizeManualRefundReference(String reference) {
        String normalized = trimToNull(reference);
        if (normalized == null) {
            return null;
        }
        if (normalized.length() > 128) {
            throw new IllegalArgumentException("Manual refund reference must be 128 characters or less");
        }
        return normalized;
    }

    private String firstNonBlank(String... values) {
        for (String value : values) {
            String trimmed = trimToNull(value);
            if (trimmed != null) {
                return trimmed;
            }
        }
        return null;
    }

    private String readText(JsonNode root, String fieldName) {
        JsonNode node = root.get(fieldName);
        if (node == null || node.isNull()) {
            return null;
        }
        String text = node.asText(null);
        return trimToNull(text);
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    private String stripeSecretKey() {
        return runtimeConfig.getString("stripe.secret-key", "");
    }

    private RequestOptions stripeRequestOptions(String apiKey) {
        return stripeRequestOptionsBuilder(apiKey).build();
    }

    private RequestOptions stripeRequestOptions(String apiKey, String idempotencyKey) {
        return stripeRequestOptionsBuilder(apiKey)
                .setIdempotencyKey(idempotencyKey)
                .build();
    }

    private RequestOptions.RequestOptionsBuilder stripeRequestOptionsBuilder(String apiKey) {
        return RequestOptions.builder()
                .setApiKey(apiKey)
                .setConnectTimeout(paymentHttpConnectTimeoutMs())
                .setReadTimeout(paymentHttpReadTimeoutMs());
    }

    private IllegalStateException stripeProviderUnavailable(String operation, StripeException cause) {
        if (cause != null
                && !(cause instanceof ApiConnectionException)
                && cause.getStatusCode() != null
                && isDeterministic4xx(cause.getStatusCode())) {
            return new DeterministicRefundRejectionException(
                    operation + ". Payment provider rejected the request", cause);
        }
        return new IllegalStateException(operation + ". Payment provider is temporarily unavailable", cause);
    }

    private String requireSafeOutboundUrl(String rawUrl, boolean allowLocal, String label) {
        try {
            return GatewayUrlValidator.requireOutboundHttpUrl(rawUrl, allowLocal, label);
        } catch (IllegalStateException ex) {
            throw new DeterministicRefundRejectionException(ex.getMessage(), ex);
        }
    }

    public boolean isDeterministicRefundRejection(Throwable ex) {
        if (ex == null) {
            return false;
        }
        if (ex instanceof IllegalArgumentException || ex instanceof DeterministicRefundRejectionException) {
            return true;
        }
        if (ex instanceof HttpClientErrorException) {
            return isDeterministic4xx(((HttpClientErrorException) ex).getRawStatusCode());
        }
        return false;
    }

    private boolean isDeterministic4xx(int statusCode) {
        return statusCode >= 400 && statusCode < 500 && statusCode != 408;
    }

    private void raiseAmbiguousRefundAlert(Order order,
                                           Payment payment,
                                           BigDecimal refundAmount,
                                           RuntimeException error) {
        if (systemAlertService == null || payment == null) {
            return;
        }
        String orderNo = order == null || isBlank(order.getOrderNo())
                ? (order == null ? "unknown" : "#" + order.getId())
                : order.getOrderNo().trim();
        String title = "Refund kept in REFUNDING after ambiguous provider failure";
        String message = "Payment #" + payment.getId() + " for order " + orderNo
                + " (" + payment.getChannel() + ", amount=" + refundAmount
                + ") encountered an ambiguous failure (" + firstNonBlank(error.getMessage(), error.getClass().getSimpleName())
                + "). Payment remains in REFUNDING to prevent double-refund; reconcile with provider before retrying.";
        String fingerprint = "refund:ambiguous:payment:" + payment.getId();
        String metadata = "paymentId=" + payment.getId()
                + ",orderId=" + (order == null ? "" : order.getId())
                + ",orderNo=" + orderNo
                + ",channel=" + payment.getChannel()
                + ",amount=" + refundAmount;
        systemAlertService.recordSecurityEvent("ERROR", "PAYMENT_RECONCILIATION", title, message, fingerprint, metadata);
    }

    private static final class DeterministicRefundRejectionException extends IllegalStateException {
        private DeterministicRefundRejectionException(String message) {
            super(message);
        }

        private DeterministicRefundRejectionException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    private int paymentHttpConnectTimeoutMs() {
        return HttpClientConfig.normalizeTimeout(
                runtimeConfig == null ? 0 : runtimeConfig.getInt("payment.http.connect-timeout-ms", HttpClientConfig.DEFAULT_CONNECT_TIMEOUT_MS),
                HttpClientConfig.DEFAULT_CONNECT_TIMEOUT_MS);
    }

    private int paymentHttpReadTimeoutMs() {
        return HttpClientConfig.normalizeTimeout(
                runtimeConfig == null ? 0 : runtimeConfig.getInt("payment.http.read-timeout-ms", HttpClientConfig.DEFAULT_READ_TIMEOUT_MS),
                HttpClientConfig.DEFAULT_READ_TIMEOUT_MS);
    }
}
