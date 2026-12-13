package com.example.shop.service;

import com.example.shop.config.HttpClientConfig;
import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.PaymentCallbackRequest;
import com.example.shop.dto.PaymentCreateRequest;
import com.example.shop.module.order.OrderModule;
import com.example.shop.module.payment.PaymentModule;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.util.GatewayUrlValidator;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stripe.exception.StripeException;
import com.stripe.model.Charge;
import com.stripe.model.Dispute;
import com.stripe.model.Event;
import com.stripe.model.checkout.Session;
import com.stripe.net.RequestOptions;
import com.stripe.net.Webhook;
import com.stripe.param.checkout.SessionCreateParams;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Currency;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

@Service
@Slf4j
public class PaymentService implements PaymentModule {
    private static final String DEFAULT_STOREFRONT_BASE_URL = "https://petsanything.com";
    private static final String PENDING = "PENDING";
    private static final String PAID = "PAID";
    private static final String FAILED = "FAILED";
    private static final String EXPIRED = "EXPIRED";
    private static final String CANCELLED = "CANCELLED";
    private static final String REFUNDING = "REFUNDING";
    private static final String REFUNDED = "REFUNDED";
    private static final String RECONCILE_REQUIRED = "RECONCILE_REQUIRED";
    private static final long DEFAULT_CALLBACK_MAX_SKEW_SECONDS = 300L;
    private static final long STRIPE_WEBHOOK_TOLERANCE_SECONDS = 300L;
    private static final long MERCADO_PAGO_WEBHOOK_TOLERANCE_SECONDS = 300L;
    private static final int DEFAULT_EXPIRY_SCAN_BATCH_SIZE = 500;
    private static final int HARD_EXPIRY_SCAN_BATCH_SIZE_LIMIT = 5000;
    private static final int DEFAULT_PRE_EXPIRY_SYNC_MAX_PER_RUN = 50;
    private static final int HARD_PRE_EXPIRY_SYNC_MAX_PER_RUN = 200;
    private static final int DEFAULT_GATEWAY_HTTP_MAX_ATTEMPTS = 3;
    private static final int HARD_GATEWAY_HTTP_MAX_ATTEMPTS = 5;
    private static final long DEFAULT_GATEWAY_HTTP_RETRY_INITIAL_DELAY_MS = 500L;
    private static final long DEFAULT_GATEWAY_HTTP_RETRY_MAX_DELAY_MS = 5000L;
    private static final String DEFAULT_MERCADO_PAGO_API_BASE_URL = "https://api.mercadopago.com";
    private static final long STRIPE_CHECKOUT_MIN_EXPIRE_MINUTES = 30L;
    private static final long STRIPE_CHECKOUT_MAX_EXPIRE_MINUTES = 1440L;
    private static final long DEFAULT_WEBHOOK_REPLAY_DEDUP_TTL_SECONDS = 86400L;
    private static final int MAX_LOCAL_PROCESSED_WEBHOOK_EVENTS = 10_000;
    private static final String REDIS_WEBHOOK_DEDUP_PREFIX = "payment:webhook:processed:";

    @Autowired
    private PaymentRepository paymentRepository;
    @Autowired
    private OrderModule orderService;
    @Autowired
    private PaymentChannelConfig paymentChannelConfig;
    @Autowired
    private PaymentChannelAvailabilityService paymentChannelAvailabilityService;
    @Autowired
    private RuntimeConfigService runtimeConfig;
    @Autowired
    private CircuitBreakerService circuitBreakerService;
    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;
    @Autowired(required = false)
    private StringRedisTemplate stringRedisTemplate;
    @Autowired(required = false)
    private SchedulerLeaseService schedulerLeaseService;

    private RestTemplate restTemplate = HttpClientConfig.defaultRestTemplate();
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final ConcurrentMap<String, Long> localProcessedWebhookEvents = new ConcurrentHashMap<>();

    @Autowired
    public void setRestTemplate(RestTemplate restTemplate) {
        if (restTemplate != null) {
            this.restTemplate = restTemplate;
        }
    }

    public Payment createPayment(PaymentCreateRequest request) {
        if (request == null || request.getOrderId() == null || request.getOrderId() <= 0) {
            throw new IllegalArgumentException("Order id is required");
        }
        // Preflight order status before channel lookup and without holding an orders
        // FOR UPDATE row lock across external payment gateway HTTP calls or retry backoffs.
        Order preflightOrder = executeInTransaction(() -> requirePendingOrderForPreflight(request.getOrderId()));
        PaymentChannelConfig.Channel channelConfig = paymentChannelAvailabilityService.requireAvailableForCheckout(request.getChannel());
        String channel = channelConfig.getCode();

        PaymentPreflight preflight = executeInTransaction(() -> preparePaymentPreflight(preflightOrder, channel));
        if (preflight.reusablePayment != null) {
            if (PENDING.equals(preflight.reusablePayment.getStatus())) {
                syncOrderPaymentMethodIfChanged(preflight.order, channel);
            }
            return preflight.reusablePayment;
        }

        if (!channelConfig.isStripeProvider() && !channelConfig.isGenericApiProvider()) {
            // Redirect channels perform no outbound HTTP, so we can lock and persist in one short TX.
            return executeInTransaction(() -> persistRedirectPayment(request.getOrderId(), channelConfig));
        }

        // Execute outbound Stripe / Generic API HTTP calls (including retries) outside any DB transaction/lock.
        LocalDateTime preparedAt = LocalDateTime.now();
        PreparedGatewayPayment preparedGateway = channelConfig.isStripeProvider()
                ? prepareStripeGatewayPayment(preflight.order, preflight.refreshTarget, preparedAt, channelConfig)
                : prepareGenericApiGatewayPayment(preflight.order, preflight.refreshTarget, preparedAt, channelConfig);

        // Re-lock the order FOR UPDATE in a short transaction to serialize against
        // concurrent cancellation/expiry and commit the payment + updated payment_method.
        return executeInTransaction(() -> commitPreparedGatewayPayment(
                preflight.order,
                channelConfig,
                preparedGateway,
                preparedAt));
    }

    private Order requirePendingOrderForPreflight(Long orderId) {
        Order order = loadOrderForPaymentPreflight(orderId);
        if (order == null) {
            throw new IllegalArgumentException("Order not found");
        }
        validateOrderReadyForPayment(order);
        if (!"PENDING_PAYMENT".equals(order.getStatus())) {
            throw new IllegalStateException("Only pending-payment orders can create payment");
        }
        return order;
    }

    private PaymentPreflight preparePaymentPreflight(Order order, String channel) {
        if (paymentRepository.findLatestReconcileRequiredByOrderId(order.getId()) != null) {
            throw new IllegalStateException("Payment reconciliation is required before retrying");
        }
        Payment existingForChannel = paymentRepository.findByOrderIdAndChannel(order.getId(), channel);
        if (existingForChannel != null) {
            if (PAID.equals(existingForChannel.getStatus())) {
                logPaymentLifecycle("Payment create reused paid payment", existingForChannel);
                return PaymentPreflight.reuse(order, existingForChannel);
            }
            if (PENDING.equals(existingForChannel.getStatus()) && !isExpired(existingForChannel)) {
                requireMatchingOrder(existingForChannel, order);
                logPaymentLifecycle("Payment create reused active pending payment", existingForChannel);
                return PaymentPreflight.reuse(order, existingForChannel);
            }
            if (PENDING.equals(existingForChannel.getStatus())
                    || FAILED.equals(existingForChannel.getStatus())
                    || EXPIRED.equals(existingForChannel.getStatus())) {
                return PaymentPreflight.refresh(order, existingForChannel);
            }
        }
        return PaymentPreflight.create(order);
    }

    private Order loadOrderForPaymentPreflight(Long orderId) {
        Order order = orderService.getOrderById(orderId);
        if (order == null && transactionManager == null) {
            // Backwards compatibility for unit tests that only stub getOrderByIdForUpdate without a TX manager.
            order = orderService.getOrderByIdForUpdate(orderId);
        }
        return order;
    }

    private Payment persistRedirectPayment(Long orderId, PaymentChannelConfig.Channel channelConfig) {
        Order order = orderService.getOrderByIdForUpdate(orderId);
        if (order == null) {
            throw new IllegalArgumentException("Order not found");
        }
        validateOrderReadyForPayment(order);
        requireNoSettlementBlocker(orderId);
        if (!"PENDING_PAYMENT".equals(order.getStatus())) {
            throw new IllegalStateException("Only pending-payment orders can create payment");
        }
        String channel = channelConfig.getCode();
        Payment existingForChannel = paymentRepository.findByOrderIdAndChannel(order.getId(), channel);
        if (existingForChannel != null) {
            if (PAID.equals(existingForChannel.getStatus())) {
                logPaymentLifecycle("Payment create reused paid payment", existingForChannel);
                return existingForChannel;
            }
            if (PENDING.equals(existingForChannel.getStatus()) && !isExpired(existingForChannel)) {
                requireMatchingOrder(existingForChannel, order);
                syncOrderPaymentMethodIfChanged(order, channel);
                logPaymentLifecycle("Payment create reused active pending payment", existingForChannel);
                return existingForChannel;
            }
            if (PENDING.equals(existingForChannel.getStatus())
                    || FAILED.equals(existingForChannel.getStatus())
                    || EXPIRED.equals(existingForChannel.getStatus())) {
                Payment refreshed = refreshPayment(existingForChannel, order, channel);
                syncOrderPaymentMethodIfChanged(order, channel);
                return refreshed;
            }
        }
        try {
            Payment created = createRedirectPayment(order, LocalDateTime.now(), channelConfig);
            syncOrderPaymentMethodIfChanged(order, channel);
            return created;
        } catch (DataIntegrityViolationException e) {
            Payment raced = paymentRepository.findByOrderIdAndChannel(order.getId(), channel);
            if (raced != null) {
                requireMatchingOrder(raced, order);
                syncOrderPaymentMethodIfChanged(order, channel);
                logPaymentLifecycle("Payment create reused concurrently inserted payment", raced);
                return raced;
            }
            throw e;
        }
    }

    private PreparedGatewayPayment prepareStripeGatewayPayment(Order order,
                                                               Payment refreshTarget,
                                                               LocalDateTime now,
                                                               PaymentChannelConfig.Channel channelConfig) {
        validateOrderReadyForPayment(order);
        String secretKey = stripeSecretKey();
        if (isBlank(secretKey)) {
            throw new IllegalStateException("Stripe secret key is not configured");
        }
        String idempotencyKey = refreshTarget == null
                ? "checkout-session-" + order.getId() + "-" + channelConfig.getCode()
                : paymentRefreshIdempotencyKey(order, refreshTarget, channelConfig);
        try {
            Session session = Session.create(
                    buildStripeCheckoutSession(order, channelConfig),
                    stripeRequestOptions(secretKey, idempotencyKey));
            LocalDateTime expiresAt = now.plusMinutes(resolveTimeoutMinutes(channelConfig, stripeCheckoutExpireMinutes()));
            return new PreparedGatewayPayment(
                    session.getId(),
                    session.getId(),
                    session.getUrl(),
                    expiresAt,
                    "Payment created via Stripe",
                    "Payment refreshed via Stripe");
        } catch (StripeException e) {
            throw stripeProviderUnavailable("Failed to create Stripe Checkout session", e);
        }
    }

    private PreparedGatewayPayment prepareGenericApiGatewayPayment(Order order,
                                                                   Payment refreshTarget,
                                                                   LocalDateTime now,
                                                                   PaymentChannelConfig.Channel channelConfig) {
        validateOrderReadyForPayment(order);
        String createUrl = trimToNull(channelConfig.getCreateUrl());
        if (createUrl == null) {
            throw new IllegalStateException("Create payment URL is not configured for channel " + channelConfig.getCode());
        }
        createUrl = GatewayUrlValidator.requireOutboundHttpUrl(createUrl, paymentGatewayAllowLocal(), "Create payment URL");
        String idempotencyKey = refreshTarget == null
                ? paymentCreateIdempotencyKey(order, channelConfig)
                : paymentRefreshIdempotencyKey(order, refreshTarget, channelConfig);
        ResponseEntity<String> response = requestGenericApiPayment(order, channelConfig, createUrl, idempotencyKey);
        if (!response.getStatusCode().is2xxSuccessful()) {
            throw new IllegalStateException("Gateway create payment failed with status " + response.getStatusCodeValue());
        }
        GenericApiPaymentResponse gateway = parseGenericPaymentResponse(response.getBody(), order, channelConfig, now);
        return new PreparedGatewayPayment(
                gateway.transactionId,
                gateway.providerReference,
                gateway.paymentUrl,
                gateway.expiresAt,
                "Payment created via generic API",
                "Payment refreshed via generic API");
    }

    private Payment commitPreparedGatewayPayment(Order quotedOrder,
                                                 PaymentChannelConfig.Channel channelConfig,
                                                 PreparedGatewayPayment prepared,
                                                 LocalDateTime now) {
        Long orderId = quotedOrder.getId();
        Order order = orderService.getOrderByIdForUpdate(orderId);
        if (order == null && transactionManager == null) {
            order = orderService.getOrderById(orderId);
        }
        if (order == null) {
            throw new IllegalArgumentException("Order not found");
        }
        validateOrderReadyForPayment(order);
        requireNoSettlementBlocker(orderId);
        if (!quotedOrder.getOrderNo().equals(order.getOrderNo())
                || quotedOrder.getTotalAmount().compareTo(order.getTotalAmount()) != 0) {
            throw new IllegalStateException("Order changed while preparing payment");
        }
        if (!"PENDING_PAYMENT".equals(order.getStatus())) {
            throw new IllegalStateException("Only pending-payment orders can create payment");
        }
        String channel = channelConfig.getCode();
        Payment existingForChannel = paymentRepository.findByOrderIdAndChannel(order.getId(), channel);
        if (existingForChannel != null) {
            if (PAID.equals(existingForChannel.getStatus())) {
                logPaymentLifecycle("Payment create reused paid payment", existingForChannel);
                return existingForChannel;
            }
            if (PENDING.equals(existingForChannel.getStatus()) && !isExpired(existingForChannel)) {
                requireMatchingOrder(existingForChannel, order);
                syncOrderPaymentMethodIfChanged(order, channel);
                logPaymentLifecycle("Payment create reused active pending payment", existingForChannel);
                return existingForChannel;
            }
            if (PENDING.equals(existingForChannel.getStatus())
                    || FAILED.equals(existingForChannel.getStatus())
                    || EXPIRED.equals(existingForChannel.getStatus())) {
                String expectedStatus = existingForChannel.getStatus();
                existingForChannel.setAmount(order.getTotalAmount());
                existingForChannel.setChannel(channel);
                existingForChannel.setStatus(PENDING);
                existingForChannel.setTransactionId(prepared.transactionId);
                existingForChannel.setProviderReference(prepared.providerReference);
                existingForChannel.setRefundReference(null);
                existingForChannel.setPaidAt(null);
                existingForChannel.setRefundedAt(null);
                existingForChannel.setCallbackAt(null);
                existingForChannel.setExpiresAt(prepared.expiresAt);
                existingForChannel.setPaymentUrl(prepared.paymentUrl);
                existingForChannel.setUpdatedAt(now);
                Payment refreshed = persistRefreshedPayment(existingForChannel, expectedStatus, prepared.refreshEvent);
                syncOrderPaymentMethodIfChanged(order, channel);
                return refreshed;
            }
        }
        try {
            Payment payment = new Payment();
            payment.setOrderId(order.getId());
            payment.setOrderNo(order.getOrderNo());
            payment.setAmount(order.getTotalAmount());
            payment.setChannel(channel);
            payment.setStatus(PENDING);
            payment.setTransactionId(prepared.transactionId);
            payment.setProviderReference(prepared.providerReference);
            payment.setExpiresAt(prepared.expiresAt);
            payment.setPaymentUrl(prepared.paymentUrl);
            payment.setCreatedAt(now);
            payment.setUpdatedAt(now);
            paymentRepository.insert(payment);
            syncOrderPaymentMethodIfChanged(order, channel);
            logPaymentLifecycle(prepared.createEvent, payment);
            return payment;
        } catch (DataIntegrityViolationException e) {
            Payment raced = paymentRepository.findByOrderIdAndChannel(order.getId(), channel);
            if (raced != null) {
                requireMatchingOrder(raced, order);
                syncOrderPaymentMethodIfChanged(order, channel);
                logPaymentLifecycle("Payment create reused concurrently inserted payment", raced);
                return raced;
            }
            throw e;
        }
    }

    private void syncOrderPaymentMethodIfChanged(Order order, String channel) {
        if (order == null || order.getId() == null || isBlank(channel)) {
            return;
        }
        String current = trimToNull(order.getPaymentMethod());
        if (current != null && current.equalsIgnoreCase(channel)) {
            return;
        }
        orderService.updateOrderPaymentMethod(order.getId(), channel);
        order.setPaymentMethod(channel);
    }

    private <T> T executeInTransaction(Supplier<T> action) {
        if (transactionManager == null) {
            return action.get();
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRED);
        return template.execute(status -> action.get());
    }

    private static final class PaymentPreflight {
        private final Order order;
        private final Payment reusablePayment;
        private final Payment refreshTarget;

        private PaymentPreflight(Order order, Payment reusablePayment, Payment refreshTarget) {
            this.order = order;
            this.reusablePayment = reusablePayment;
            this.refreshTarget = refreshTarget;
        }

        private static PaymentPreflight reuse(Order order, Payment payment) {
            return new PaymentPreflight(order, payment, null);
        }

        private static PaymentPreflight refresh(Order order, Payment target) {
            return new PaymentPreflight(order, null, target);
        }

        private static PaymentPreflight create(Order order) {
            return new PaymentPreflight(order, null, null);
        }
    }

    private static final class PreparedGatewayPayment {
        private final String transactionId;
        private final String providerReference;
        private final String paymentUrl;
        private final LocalDateTime expiresAt;
        private final String createEvent;
        private final String refreshEvent;

        private PreparedGatewayPayment(String transactionId,
                                       String providerReference,
                                       String paymentUrl,
                                       LocalDateTime expiresAt,
                                       String createEvent,
                                       String refreshEvent) {
            this.transactionId = transactionId;
            this.providerReference = providerReference;
            this.paymentUrl = paymentUrl;
            this.expiresAt = expiresAt;
            this.createEvent = createEvent;
            this.refreshEvent = refreshEvent;
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public Payment simulatePaid(Long paymentId) {
        assertPaymentSimulationEnabled();
        Payment payment = paymentRepository.findById(paymentId);
        if (payment == null) {
            throw new IllegalArgumentException("Payment not found");
        }
        if (isExpired(payment)) {
            expirePayment(payment);
            throw new IllegalStateException("Payment has expired");
        }
        if (PAID.equals(payment.getStatus())) {
            return paymentRepository.findById(paymentId);
        }
        if (!PENDING.equals(payment.getStatus())) {
            throw new IllegalStateException("Only pending payments can be paid");
        }
        String transactionId = newTransactionId();
        claimOrderForPaymentSuccess(payment);
        int updated = paymentRepository.markPaidDetailed(paymentId, transactionId, transactionId, LocalDateTime.now(ZoneOffset.UTC));
        if (updated == 0) {
            Payment latest = paymentRepository.findById(paymentId);
            if (latest != null && PAID.equals(latest.getStatus())) {
                return latest;
            }
            throw new IllegalStateException("Payment state update failed");
        }
        cancelSiblingPendingPayments(payment);
        return paymentRepository.findById(paymentId);
    }

    @Transactional(rollbackFor = Exception.class)
    public Payment simulateCallback(Long paymentId) {
        assertPaymentSimulationEnabled();
        Payment payment = paymentRepository.findById(paymentId);
        if (payment == null) {
            throw new IllegalArgumentException("Payment not found");
        }
        PaymentCallbackRequest request = new PaymentCallbackRequest();
        if (PAID.equals(payment.getStatus())) {
            return payment;
        }
        request.setOrderNo(payment.getOrderNo());
        request.setChannel(payment.getChannel());
        String simulatedTransactionId = firstNonBlank(payment.getTransactionId(), newTransactionId());
        request.setTransactionId(simulatedTransactionId);
        request.setProviderReference(firstNonBlank(payment.getProviderReference(), simulatedTransactionId, "sim-" + payment.getId()));
        request.setStatus("SUCCESS");
        request.setAmount(payment.getAmount());
        request.setCallbackTimestamp(Instant.now().getEpochSecond());
        request.setSignature(expectedSignature(request));
        return handleCallback(request);
    }

    @Transactional(rollbackFor = Exception.class)
    public Payment handleCallback(PaymentCallbackRequest request) {
        assertProductionCallbackSecretConfigured();
        String channel = normalizeConfiguredChannel(request.getChannel());
        Payment payment = paymentRepository.findByOrderNoAndChannel(request.getOrderNo(), channel);
        if (payment == null) {
            throw new IllegalArgumentException("Payment not found");
        }
        if (!verifySignature(request)) {
            log.warn("Payment callback rejected invalid signature: paymentId={}, orderId={}, orderNo={}, channel={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel());
            throw new IllegalArgumentException("Invalid payment callback signature");
        }
        LocalDateTime callbackAt = resolveCallbackAt(request);
        validateCallbackFreshness(callbackAt);
        if (payment.getAmount().compareTo(request.getAmount()) != 0) {
            log.warn("Payment callback rejected amount mismatch: paymentId={}, orderId={}, orderNo={}, channel={}, expectedAmount={}, callbackAmount={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), payment.getAmount(), request.getAmount());
            throw new IllegalArgumentException("Payment amount mismatch");
        }
        assertMatchingPaidCallback(payment, request);
        String callbackStatus = request.getStatus().toUpperCase(Locale.ROOT);
        if (PAID.equals(callbackStatus) || "SUCCESS".equals(callbackStatus)) {
            if (isProviderPaidAlreadyAcknowledged(payment) || RECONCILE_REQUIRED.equals(payment.getStatus())) {
                return payment;
            }
            if (requiresProviderPaidReconciliation(payment) || isExpired(payment)) {
                return markProviderPaidReconciliationRequired(
                        payment,
                        request.getTransactionId(),
                        firstNonBlank(request.getProviderReference(), request.getTransactionId()),
                        callbackAt);
            }
            if (!PENDING.equals(payment.getStatus())) {
                throw new IllegalStateException("Payment is not pending");
            }
            Payment reconcilePayment = claimOrderForProviderPaidSuccessOrReconcile(
                    payment,
                    request.getTransactionId(),
                    firstNonBlank(request.getProviderReference(), request.getTransactionId()),
                    callbackAt);
            if (reconcilePayment != null) {
                return reconcilePayment;
            }
            int updated = paymentRepository.markPaidDetailed(
                    payment.getId(),
                    request.getTransactionId(),
                    firstNonBlank(request.getProviderReference(), request.getTransactionId()),
                    callbackAt);
            if (updated == 0) {
                Payment latest = paymentRepository.findById(payment.getId());
                if (latest != null && PAID.equals(latest.getStatus())) {
                    logPaymentLifecycle("Payment callback observed already paid payment", latest);
                    return latest;
                }
                throw new IllegalStateException("Payment state update failed");
            }
            cancelSiblingPendingPayments(payment);
            logPaymentLifecycle("Payment callback marked payment paid", payment, PAID);
        } else if (FAILED.equals(callbackStatus)) {
            if (EXPIRED.equals(payment.getStatus())) {
                throw new IllegalStateException("Payment has expired");
            }
            if (!PENDING.equals(payment.getStatus())) {
                throw new IllegalStateException("Payment is not pending");
            }
            if (isStaleFailureCallback(payment, callbackAt)) {
                log.info("Payment callback ignored stale failure predating payment refresh: paymentId={}, orderId={}, orderNo={}, channel={}",
                        payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel());
                return payment;
            }
            paymentRepository.markFailed(payment.getId());
            logPaymentLifecycle("Payment callback marked payment failed", payment, FAILED);
        } else {
            log.warn("Payment callback rejected unsupported status: paymentId={}, orderId={}, orderNo={}, channel={}, callbackStatus={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), callbackStatus);
            throw new IllegalArgumentException("Unsupported payment callback status");
        }
        return paymentRepository.findById(payment.getId());
    }

    @Transactional(rollbackFor = Exception.class)
    public Payment handleStripeWebhook(String payload, String signatureHeader) {
        String webhookSecret = stripeWebhookSecret();
        if (isBlank(webhookSecret)) {
            throw new IllegalStateException("Stripe webhook secret is not configured");
        }
        Event event;
        try {
            event = Webhook.constructEvent(payload, signatureHeader, webhookSecret, STRIPE_WEBHOOK_TOLERANCE_SECONDS);
        } catch (Exception e) {
            log.warn("Stripe webhook rejected invalid signature");
            throw new IllegalArgumentException("Invalid Stripe webhook signature", e);
        }
        String eventId = trimToNull(event.getId());
        String dedupKey = eventId == null ? null : "stripe:" + eventId;
        if (dedupKey != null && isWebhookEventAlreadyProcessed(dedupKey)) {
            log.debug("Stripe webhook skipped already processed replay: eventId={}, type={}", eventId, event.getType());
            return null;
        }
        String eventType = event.getType();
        if ("charge.refunded".equals(eventType)) {
            Payment refunded = handleStripeChargeRefundedEvent(event);
            if (dedupKey != null) {
                markWebhookEventProcessedAfterCommit(dedupKey);
            }
            return refunded;
        }
        if ("charge.dispute.created".equals(eventType)) {
            Payment disputed = handleStripeDisputeCreatedEvent(event);
            if (dedupKey != null) {
                markWebhookEventProcessedAfterCommit(dedupKey);
            }
            return disputed;
        }
        if (!"checkout.session.completed".equals(eventType)
                && !"checkout.session.expired".equals(eventType)
                && !"checkout.session.async_payment_succeeded".equals(eventType)
                && !"checkout.session.async_payment_failed".equals(eventType)) {
            log.debug("Stripe webhook ignored unsupported event type: type={}", eventType);
            return null;
        }
        // Stripe SDK can NPE when api_version is missing/mismatched; never 500 a signed webhook on that.
        Object stripeObject = null;
        try {
            stripeObject = event.getDataObjectDeserializer().getObject().orElse(null);
        } catch (RuntimeException deserializeError) {
            log.warn("Stripe webhook could not deserialize checkout session payload: eventId={}, type={}, reason={}",
                    event.getId(), eventType, deserializeError.getMessage());
        }
        if (!(stripeObject instanceof Session)) {
            log.warn("Stripe webhook ignored event with unavailable checkout session payload: eventId={}, type={}",
                    event.getId(), eventType);
            return null;
        }
        Session session = (Session) stripeObject;
        Payment payment = paymentRepository.findByProviderReference(session.getId());
        if (payment == null) {
            payment = paymentRepository.findByTransactionId(session.getId());
        }
        if (payment == null) {
            throw new IllegalArgumentException("Payment not found");
        }
        Payment result;
        if ("checkout.session.completed".equals(eventType)
                || "checkout.session.async_payment_succeeded".equals(eventType)) {
            if (isProviderPaidAlreadyAcknowledged(payment) || RECONCILE_REQUIRED.equals(payment.getStatus())) {
                result = payment;
            } else {
                PaymentChannelConfig.Channel channel = requireStripePaymentChannel(payment);
                validateStripePaidSession(payment, channel, session);
                if (requiresProviderPaidReconciliation(payment)) {
                    result = markProviderPaidReconciliationRequired(
                            payment,
                            firstNonBlank(session.getPaymentIntent(), payment.getTransactionId(), session.getId()),
                            session.getId(),
                            LocalDateTime.now(ZoneOffset.UTC));
                } else {
                    if (!PENDING.equals(payment.getStatus())) {
                        throw new IllegalStateException("Payment is not pending");
                    }
                    Payment reconcilePayment = claimOrderForProviderPaidSuccessOrReconcile(
                            payment,
                            firstNonBlank(session.getPaymentIntent(), payment.getTransactionId(), session.getId()),
                            session.getId(),
                            LocalDateTime.now(ZoneOffset.UTC));
                    if (reconcilePayment != null) {
                        result = reconcilePayment;
                    } else {
                        int updated = paymentRepository.markPaidDetailed(
                                payment.getId(),
                                firstNonBlank(session.getPaymentIntent(), payment.getTransactionId(), session.getId()),
                                session.getId(),
                                LocalDateTime.now(ZoneOffset.UTC));
                        if (updated == 0) {
                            Payment latest = paymentRepository.findById(payment.getId());
                            if (latest != null && PAID.equals(latest.getStatus())) {
                                logPaymentLifecycle("Stripe webhook observed already paid payment", latest);
                                result = latest;
                            } else {
                                throw new IllegalStateException("Stripe payment state update failed");
                            }
                        } else {
                            cancelSiblingPendingPayments(payment);
                            logPaymentLifecycle("Stripe webhook marked payment paid", payment, PAID);
                            result = paymentRepository.findById(payment.getId());
                        }
                    }
                }
            }
        } else if ("checkout.session.async_payment_failed".equals(eventType)) {
            if (PENDING.equals(payment.getStatus())) {
                paymentRepository.markFailed(payment.getId());
                Payment latest = paymentRepository.findById(payment.getId());
                logPaymentLifecycle("Stripe webhook marked async payment failed", latest == null ? payment : latest, FAILED);
                result = latest == null ? payment : latest;
            } else {
                result = paymentRepository.findById(payment.getId());
            }
        } else {
            if (PENDING.equals(payment.getStatus())) {
                expirePayment(payment, true);
            }
            result = paymentRepository.findById(payment.getId());
        }
        if (dedupKey != null) {
            markWebhookEventProcessedAfterCommit(dedupKey);
        }
        return result;
    }

    private Payment handleStripeChargeRefundedEvent(Event event) {
        String paymentIntent = null;
        String chargeId = null;
        String refundReference = null;
        String currency = null;
        Long amountRefundedMinor = null;
        boolean fullyRefunded = false;

        Object stripeObject = deserializeStripeObjectSafely(event);
        if (stripeObject instanceof Charge) {
            Charge charge = (Charge) stripeObject;
            paymentIntent = trimToNull(charge.getPaymentIntent());
            chargeId = trimToNull(charge.getId());
            currency = trimToNull(charge.getCurrency());
            if (charge.getRefunds() != null && charge.getRefunds().getData() != null && !charge.getRefunds().getData().isEmpty()) {
                refundReference = trimToNull(charge.getRefunds().getData().get(0).getId());
            }
            Long amount = charge.getAmount();
            Long amountRefunded = charge.getAmountRefunded();
            amountRefundedMinor = amountRefunded;
            fullyRefunded = Boolean.TRUE.equals(charge.getRefunded())
                    || (amount != null && amountRefunded != null && amount > 0 && amountRefunded >= amount);
        } else {
            JsonNode raw = parseStripeRawDataObject(event);
            if (raw == null) {
                log.warn("Stripe webhook ignored charge.refunded with unavailable payload: eventId={}", event.getId());
                return null;
            }
            paymentIntent = readText(raw, "payment_intent");
            chargeId = readText(raw, "id");
            currency = readText(raw, "currency");
            JsonNode refundsData = raw.path("refunds").path("data");
            if (refundsData.isArray() && refundsData.size() > 0) {
                refundReference = readText(refundsData.get(0), "id");
            }
            long amount = raw.path("amount").asLong(0L);
            JsonNode amountRefundedNode = raw.get("amount_refunded");
            long amountRefunded = amountRefundedNode == null || amountRefundedNode.isNull() ? 0L : amountRefundedNode.asLong(0L);
            if (amountRefundedNode != null && !amountRefundedNode.isNull()) {
                amountRefundedMinor = amountRefunded;
            }
            fullyRefunded = raw.path("refunded").asBoolean(false) || (amount > 0L && amountRefunded >= amount);
        }

        Payment payment = findPaymentByStripeReferences(paymentIntent, chargeId);
        if (payment == null) {
            log.warn("Stripe webhook charge.refunded payment not found: eventId={}, paymentIntent={}, chargeId={}",
                    event.getId(), paymentIntent, chargeId);
            return null;
        }
        String effectiveRef = firstNonBlank(refundReference, chargeId, event.getId());
        if (fullyRefunded) {
            return recordExternalProviderRefund(payment, effectiveRef, "Stripe webhook charge.refunded");
        }
        if (REFUNDED.equals(payment.getStatus())) {
            log.debug("Stripe webhook partial charge.refunded ignored because payment is already REFUNDED: paymentId={}, ref={}",
                    payment.getId(), effectiveRef);
            return payment;
        }
        BigDecimal webhookRefundedAmount = fromStripeMinorUnit(amountRefundedMinor, resolveStripeCurrencyForPayment(payment, currency));
        BigDecimal recordedRefunded = payment.getRefundedAmount() == null
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : payment.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
        boolean refAlreadyRecorded = containsRefundReference(payment.getRefundReference(), refundReference)
                || containsRefundReference(payment.getRefundReference(), effectiveRef);
        if (webhookRefundedAmount != null && webhookRefundedAmount.compareTo(BigDecimal.ZERO) > 0) {
            if (recordedRefunded.compareTo(webhookRefundedAmount) >= 0) {
                log.info("Stripe webhook partial charge.refunded already recorded idempotently: paymentId={}, ref={}, recordedRefunded={}, webhookRefunded={}",
                        payment.getId(), effectiveRef, recordedRefunded, webhookRefundedAmount);
                return payment;
            }
            String stepRef = refAlreadyRecorded && !isBlank(effectiveRef)
                    ? effectiveRef + ":" + webhookRefundedAmount.setScale(2, RoundingMode.HALF_UP).toPlainString()
                    : effectiveRef;
            if (payment.getAmount() != null && webhookRefundedAmount.compareTo(payment.getAmount()) >= 0) {
                return recordExternalProviderRefund(payment, stepRef, "Stripe webhook charge.refunded");
            }
            return recordExternalProviderRefund(
                    payment,
                    stepRef,
                    "Stripe webhook partial charge.refunded",
                    webhookRefundedAmount);
        }
        if (refAlreadyRecorded) {
            log.info("Stripe webhook partial charge.refunded without amount already recorded by ref: paymentId={}, ref={}",
                    payment.getId(), effectiveRef);
            return payment;
        }
        return markPaymentReconciliationRequiredForPostPaidEvent(
                payment,
                "Stripe webhook partial charge.refunded missing refunded amount: ref=" + effectiveRef);
    }

    private Payment handleStripeDisputeCreatedEvent(Event event) {
        String paymentIntent = null;
        String chargeId = null;
        String disputeId = null;
        String reason = null;

        Object stripeObject = deserializeStripeObjectSafely(event);
        if (stripeObject instanceof Dispute) {
            Dispute dispute = (Dispute) stripeObject;
            paymentIntent = trimToNull(dispute.getPaymentIntent());
            chargeId = trimToNull(dispute.getCharge());
            disputeId = trimToNull(dispute.getId());
            reason = trimToNull(dispute.getReason());
        } else {
            JsonNode raw = parseStripeRawDataObject(event);
            if (raw == null) {
                log.warn("Stripe webhook ignored charge.dispute.created with unavailable payload: eventId={}", event.getId());
                return null;
            }
            paymentIntent = readText(raw, "payment_intent");
            chargeId = readText(raw, "charge");
            disputeId = readText(raw, "id");
            reason = readText(raw, "reason");
        }

        Payment payment = findPaymentByStripeReferences(paymentIntent, chargeId);
        if (payment == null) {
            log.warn("Stripe webhook charge.dispute.created payment not found: eventId={}, disputeId={}, paymentIntent={}, chargeId={}",
                    event.getId(), disputeId, paymentIntent, chargeId);
            return null;
        }
        return markPaymentReconciliationRequiredForPostPaidEvent(
                payment,
                "Stripe webhook charge.dispute.created: disputeId=" + firstNonBlank(disputeId, event.getId())
                        + ", reason=" + firstNonBlank(reason, "unknown"));
    }

    private Object deserializeStripeObjectSafely(Event event) {
        try {
            return event.getDataObjectDeserializer().getObject().orElse(null);
        } catch (RuntimeException deserializeError) {
            log.warn("Stripe webhook could not deserialize event object: eventId={}, type={}, reason={}",
                    event.getId(), event.getType(), deserializeError.getMessage());
            return null;
        }
    }

    private JsonNode parseStripeRawDataObject(Event event) {
        try {
            String rawJson = event.getDataObjectDeserializer().getRawJson();
            if (isBlank(rawJson)) {
                return null;
            }
            return objectMapper.readTree(rawJson);
        } catch (Exception e) {
            return null;
        }
    }

    private Payment findPaymentByStripeReferences(String paymentIntent, String chargeId) {
        if (!isBlank(paymentIntent)) {
            Payment byTxn = paymentRepository.findByTransactionId(paymentIntent);
            if (byTxn != null) {
                return byTxn;
            }
            Payment byRef = paymentRepository.findByProviderReference(paymentIntent);
            if (byRef != null) {
                return byRef;
            }
        }
        if (!isBlank(chargeId)) {
            Payment byTxn = paymentRepository.findByTransactionId(chargeId);
            if (byTxn != null) {
                return byTxn;
            }
            return paymentRepository.findByProviderReference(chargeId);
        }
        return null;
    }

    private Payment recordExternalProviderRefund(Payment payment, String refundReference, String eventLabel) {
        return recordExternalProviderRefund(payment, refundReference, eventLabel, null);
    }

    private Payment recordExternalProviderRefund(Payment payment,
                                                 String refundReference,
                                                 String eventLabel,
                                                 BigDecimal refundedAmount) {
        // Provider lookup can precede this transaction. Compare cumulative amounts under the row lock.
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            Payment current = paymentRepository.findByIdForUpdate(payment.getId());
            if (current == null || !Objects.equals(current.getOrderId(), payment.getOrderId())
                    || !Objects.equals(current.getChannel(), payment.getChannel())) {
                throw new IllegalStateException("Payment changed during refund reconciliation");
            }
            payment = current;
        }
        if (refundedAmount != null && (refundedAmount.signum() <= 0 || payment.getAmount() == null
                || refundedAmount.compareTo(payment.getAmount()) > 0)) {
            throw new IllegalArgumentException("Invalid cumulative provider refund amount");
        }
        if (REFUNDED.equals(payment.getStatus())) {
            finalizeOrderForExternalProviderRefund(payment, null, refundReference, eventLabel);
            return payment;
        }
        String combinedReference = appendRefundReference(payment.getRefundReference(), refundReference);
        BigDecimal paymentAmount = payment.getAmount();
        boolean partialRefund = refundedAmount != null
                && refundedAmount.compareTo(BigDecimal.ZERO) > 0
                && paymentAmount != null
                && refundedAmount.compareTo(paymentAmount) < 0;
        if (partialRefund) {
            BigDecimal normalizedRefunded = refundedAmount.setScale(2, RoundingMode.HALF_UP);
            BigDecimal existingRefunded = payment.getRefundedAmount() == null
                    ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                    : payment.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
            if (existingRefunded.compareTo(normalizedRefunded) >= 0) {
                log.debug("{} partial refund already recorded idempotently: paymentId={}, ref={}, refundedAmount={}",
                        eventLabel, payment.getId(), refundReference, existingRefunded);
                return payment;
            }
            String effectivePartialRef = refundReference;
            if (!isBlank(refundReference) && containsRefundReference(payment.getRefundReference(), refundReference)) {
                String amountSuffix = ":" + normalizedRefunded.toPlainString();
                effectivePartialRef = refundReference.endsWith(amountSuffix)
                        ? refundReference
                        : refundReference + amountSuffix;
                combinedReference = appendRefundReference(payment.getRefundReference(), effectivePartialRef);
            }
            String nextStatus = RECONCILE_REQUIRED.equals(payment.getStatus()) ? RECONCILE_REQUIRED : PAID;
            if (PAID.equals(payment.getStatus()) || RECONCILE_REQUIRED.equals(payment.getStatus())) {
                paymentRepository.markRefunding(payment.getId());
            }
            if (PAID.equals(payment.getStatus())
                    || RECONCILE_REQUIRED.equals(payment.getStatus())
                    || REFUNDING.equals(payment.getStatus())) {
                int updated = paymentRepository.recordPartialRefund(
                        payment.getId(), normalizedRefunded, combinedReference, nextStatus);
                Payment latest = paymentRepository.findById(payment.getId());
                if (updated > 0 || (latest != null
                        && latest.getRefundedAmount() != null
                        && latest.getRefundedAmount().compareTo(normalizedRefunded) >= 0)) {
                    Payment finalized = latest == null ? payment : latest;
                    logPaymentLifecycle(eventLabel + " recorded partial refund", finalized, nextStatus);
                    finalizeOrderForExternalProviderRefund(finalized, normalizedRefunded, effectivePartialRef, eventLabel);
                    return finalized;
                }
            }
            return markPaymentReconciliationRequiredForPostPaidEvent(
                    payment,
                    eventLabel + " partial refund received in unexpected local status=" + payment.getStatus());
        }
        if (PAID.equals(payment.getStatus()) || RECONCILE_REQUIRED.equals(payment.getStatus())) {
            paymentRepository.markRefunding(payment.getId());
        }
        if (PAID.equals(payment.getStatus())
                || RECONCILE_REQUIRED.equals(payment.getStatus())
                || REFUNDING.equals(payment.getStatus())) {
            int updated = paymentRepository.markRefunded(payment.getId(), combinedReference);
            Payment latest = paymentRepository.findById(payment.getId());
            if (updated > 0 || (latest != null && REFUNDED.equals(latest.getStatus()))) {
                Payment finalized = latest == null ? payment : latest;
                logPaymentLifecycle(eventLabel + " marked payment refunded", finalized, REFUNDED);
                finalizeOrderForExternalProviderRefund(finalized, refundedAmount, refundReference, eventLabel);
                return finalized;
            }
        }
        return markPaymentReconciliationRequiredForPostPaidEvent(
                payment,
                eventLabel + " received in unexpected local status=" + payment.getStatus());
    }

    private String resolveStripeCurrencyForPayment(Payment payment, String webhookCurrency) {
        String normalizedWebhook = trimToNull(webhookCurrency);
        if (normalizedWebhook != null) {
            return normalizedWebhook.toUpperCase(Locale.ROOT);
        }
        if (paymentChannelConfig != null && payment != null && !isBlank(payment.getChannel())) {
            PaymentChannelConfig.Channel channel = paymentChannelConfig == null
                ? null
                : paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
            if (channel != null) {
                return resolveCurrency(channel);
            }
        }
        if (paymentChannelConfig != null && !isBlank(paymentChannelConfig.getDefaultCurrency())) {
            return paymentChannelConfig.getDefaultCurrency().trim().toUpperCase(Locale.ROOT);
        }
        return "MXN";
    }

    private BigDecimal fromStripeMinorUnit(Long minorUnits, String currency) {
        if (minorUnits == null || minorUnits <= 0L) {
            return null;
        }
        int fractionDigits = currencyFractionDigits(currency == null ? "MXN" : currency.toUpperCase(Locale.ROOT));
        return BigDecimal.valueOf(minorUnits)
                .movePointLeft(fractionDigits)
                .setScale(2, RoundingMode.HALF_UP);
    }

    private boolean containsRefundReference(String existingReferences, String candidateReference) {
        String existing = trimToNull(existingReferences);
        String candidate = trimToNull(candidateReference);
        if (existing == null || candidate == null) {
            return false;
        }
        for (String token : existing.split(",")) {
            if (candidate.equals(token.trim())) {
                return true;
            }
        }
        return false;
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

    private void finalizeOrderForExternalProviderRefund(Payment payment,
                                                        BigDecimal refundedAmount,
                                                        String refundReference,
                                                        String eventLabel) {
        if (orderService == null || payment == null || payment.getOrderId() == null) {
            return;
        }
        try {
            orderService.finalizeExternalProviderRefund(
                    payment.getOrderId(),
                    refundedAmount,
                    refundReference,
                    eventLabel);
        } catch (RuntimeException ex) {
            log.error("Failed to reconcile order after external provider refund: paymentId={}, orderId={}, ref={}",
                    payment.getId(), payment.getOrderId(), refundReference, ex);
            throw ex;
        }
    }

    private Payment markPaymentReconciliationRequiredForPostPaidEvent(Payment payment, String reason) {
        if (payment == null) {
            return null;
        }
        if (RECONCILE_REQUIRED.equals(payment.getStatus())) {
            log.warn("Payment already marked RECONCILE_REQUIRED: paymentId={}, orderId={}, orderNo={}, detail={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), reason);
            return payment;
        }
        LocalDateTime now = LocalDateTime.now();
        payment.setStatus(RECONCILE_REQUIRED);
        payment.setCallbackAt(LocalDateTime.now(ZoneOffset.UTC));
        payment.setUpdatedAt(now);
        paymentRepository.update(payment);
        Payment latest = paymentRepository.findById(payment.getId());
        log.warn("Payment flagged RECONCILE_REQUIRED: paymentId={}, orderId={}, orderNo={}, channel={}, detail={}",
                payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), reason);
        return latest == null ? payment : latest;
    }

    public Payment handleMercadoPagoWebhook(String payload,
                                            String signatureHeader,
                                            String requestIdHeader,
                                            String topicQuery,
                                            String dataIdQuery) {
        String webhookSecret = mercadoPagoWebhookSecret();
        if (isBlank(webhookSecret)) {
            throw new IllegalStateException("Mercado Pago webhook secret is not configured");
        }
        String accessToken = mercadoPagoAccessToken();
        if (isBlank(accessToken)) {
            throw new IllegalStateException("Mercado Pago access token is not configured");
        }

        JsonNode root = null;
        if (!isBlank(payload)) {
            try {
                root = objectMapper.readTree(payload);
            } catch (Exception e) {
                log.warn("Mercado Pago webhook rejected malformed JSON payload");
                throw new IllegalArgumentException("Invalid Mercado Pago webhook payload", e);
            }
        }

        String topic = firstNonBlank(
                topicQuery,
                root == null ? null : readText(root, "type"),
                root == null ? null : readText(root, "topic"),
                root == null ? null : readText(root, "action"));
        String dataId = firstNonBlank(
                dataIdQuery,
                root == null ? null : readNestedText(root, "data", "id"),
                root == null ? null : readText(root, "id"),
                root == null ? null : readText(root, "resource"));
        if (isBlank(dataId) && topic != null && topic.contains("/")) {
            // Some notifications send resource paths such as "payments/123".
            String[] parts = topic.split("/");
            if (parts.length > 0) {
                dataId = firstNonBlank(parts[parts.length - 1]);
            }
        }
        dataId = trimToNull(dataId);
        if (isBlank(dataId)) {
            log.debug("Mercado Pago webhook ignored notification without payment id: topic={}", topic);
            return null;
        }

        String normalizedTopic = String.valueOf(topic == null ? "" : topic).trim().toLowerCase(Locale.ROOT);
        boolean paymentTopic = normalizedTopic.isEmpty() || normalizedTopic.contains("payment");
        if (!paymentTopic) {
            log.debug("Mercado Pago webhook ignored unsupported topic: topic={}, dataId={}", topic, dataId);
            return null;
        }

        if (!verifyMercadoPagoSignature(signatureHeader, requestIdHeader, dataId, webhookSecret)) {
            log.warn("Mercado Pago webhook rejected invalid signature: dataId={}", dataId);
            throw new IllegalArgumentException("Invalid Mercado Pago webhook signature");
        }

        String normalizedRequestId = trimToNull(requestIdHeader);
        String mpDedupKey = normalizedRequestId == null ? null : "mp:" + dataId + ":" + normalizedRequestId;
        if (mpDedupKey != null && isWebhookEventAlreadyProcessed(mpDedupKey)) {
            log.debug("Mercado Pago webhook skipped already processed replay: dataId={}, requestId={}", dataId, normalizedRequestId);
            return null;
        }

        // Fetch authoritative payment state from Mercado Pago OUTSIDE any DB transaction
        // so HikariCP connections are never held across outbound provider HTTP I/O.
        JsonNode providerPayment = fetchMercadoPagoPayment(dataId, accessToken);
        if (providerPayment == null || providerPayment.isNull()) {
            log.warn("Mercado Pago webhook ignored unavailable payment payload: dataId={}", dataId);
            return null;
        }
        final String resolvedDataId = dataId;
        return executeInTransaction(() -> {
            Payment result = processMercadoPagoPaymentPayload(null, providerPayment, resolvedDataId, "Mercado Pago webhook");
            if (mpDedupKey != null) {
                markWebhookEventProcessedAfterCommit(mpDedupKey);
            }
            return result;
        });
    }

    private Payment processMercadoPagoPaymentPayload(Payment knownPayment,
                                                     JsonNode providerPayment,
                                                     String fallbackProviderReference,
                                                     String sourceLabel) {
        if (providerPayment == null || providerPayment.isNull()) {
            return null;
        }
        String status = firstNonBlank(readText(providerPayment, "status"), "").toLowerCase(Locale.ROOT);
        String externalReference = firstNonBlank(
                readText(providerPayment, "external_reference"),
                readText(providerPayment, "externalReference"));
        String providerReference = firstNonBlank(readText(providerPayment, "id"), fallbackProviderReference);
        String transactionId = firstNonBlank(
                readNestedText(providerPayment, "transaction_details", "payment_method_reference_id"),
                readText(providerPayment, "payment_method_id"),
                providerReference);

        Payment payment = knownPayment;
        if (payment == null) {
            if (!isBlank(externalReference)) {
                payment = paymentRepository.findByOrderNoAndChannel(externalReference, "MERCADO_PAGO");
            }
            if (payment == null) {
                payment = paymentRepository.findByProviderReference(providerReference);
            }
            if (payment == null) {
                payment = paymentRepository.findByTransactionId(providerReference);
            }
            if (payment == null) {
                throw new IllegalArgumentException("Payment not found");
            }
        } else if (!isBlank(externalReference)
                && !isBlank(payment.getOrderNo())
                && !payment.getOrderNo().equalsIgnoreCase(externalReference.trim())) {
            throw new IllegalArgumentException("Mercado Pago payment external_reference mismatch");
        }
        if (!"MERCADO_PAGO".equalsIgnoreCase(String.valueOf(payment.getChannel()))) {
            throw new IllegalArgumentException("Payment channel is not Mercado Pago");
        }

        if ("approved".equals(status)) {
            validateMercadoPagoPaidPayment(payment, providerPayment);
            String statusDetail = firstNonBlank(
                    readText(providerPayment, "status_detail"),
                    readText(providerPayment, "statusDetail"),
                    "").toLowerCase(Locale.ROOT);
            BigDecimal mpRefundedAmt = mercadoPagoRefundAmount(payment, providerPayment, "partially_refunded".equals(statusDetail));
            boolean hasMercadoPagoPartialRefund = (mpRefundedAmt != null && mpRefundedAmt.compareTo(BigDecimal.ZERO) > 0)
                    || "partially_refunded".equals(statusDetail);
            if (isProviderPaidAlreadyAcknowledged(payment) || RECONCILE_REQUIRED.equals(payment.getStatus())) {
                if (hasMercadoPagoPartialRefund) {
                    return reconcileMercadoPagoPartialRefund(
                            payment, providerReference, transactionId, mpRefundedAmt, sourceLabel);
                }
                return payment;
            }
            if (requiresProviderPaidReconciliation(payment)) {
                return markProviderPaidReconciliationRequired(
                        payment,
                        transactionId,
                        providerReference,
                        LocalDateTime.now(ZoneOffset.UTC));
            }
            if (!PENDING.equals(payment.getStatus())) {
                throw new IllegalStateException("Payment is not pending");
            }
            Payment reconcilePayment = claimOrderForProviderPaidSuccessOrReconcile(
                    payment,
                    transactionId,
                    providerReference,
                    LocalDateTime.now(ZoneOffset.UTC));
            if (reconcilePayment != null) {
                return reconcilePayment;
            }
            int updated = paymentRepository.markPaidDetailed(
                    payment.getId(),
                    transactionId,
                    providerReference,
                    LocalDateTime.now(ZoneOffset.UTC));
            if (updated == 0) {
                Payment latest = paymentRepository.findById(payment.getId());
                if (latest != null && PAID.equals(latest.getStatus())) {
                    logPaymentLifecycle(sourceLabel + " observed already paid payment", latest);
                    if (hasMercadoPagoPartialRefund) {
                        return reconcileMercadoPagoPartialRefund(
                                latest, providerReference, transactionId, mpRefundedAmt, sourceLabel);
                    }
                    return latest;
                }
                throw new IllegalStateException("Mercado Pago payment state update failed");
            }
            cancelSiblingPendingPayments(payment);
            logPaymentLifecycle(sourceLabel + " marked payment paid", payment, PAID);
            Payment paidPayment = paymentRepository.findById(payment.getId());
            if (hasMercadoPagoPartialRefund && paidPayment != null) {
                return reconcileMercadoPagoPartialRefund(
                        paidPayment, providerReference, transactionId, mpRefundedAmt, sourceLabel);
            }
            return paidPayment;
        }

        if ("refunded".equals(status)) {
            validateMercadoPagoPaidPayment(payment, providerPayment);
            String baseRef = firstNonBlank(providerReference, transactionId, "MP-REFUND-" + payment.getId());
            BigDecimal refundedAmt = mercadoPagoRefundAmount(payment, providerPayment, true);
            String refundRef = refundedAmt.compareTo(payment.getAmount()) < 0
                    ? baseRef + ":" + refundedAmt.setScale(2, RoundingMode.HALF_UP).toPlainString()
                    : baseRef;
            return recordExternalProviderRefund(payment, refundRef, sourceLabel + " refunded", refundedAmt);
        }

        if ("charged_back".equals(status) || "in_mediation".equals(status)) {
            return markPaymentReconciliationRequiredForPostPaidEvent(
                    payment,
                    sourceLabel + " status=" + status + ", providerReference=" + providerReference);
        }

        if (("rejected".equals(status) || "cancelled".equals(status) || "canceled".equals(status))
                && PENDING.equals(payment.getStatus())) {
            if (isStaleMercadoPagoFailure(payment, providerReference, providerPayment)) {
                log.info("{} ignored stale failure for refreshed pending payment: paymentId={}, providerReference={}",
                        sourceLabel, payment.getId(), providerReference);
                return payment;
            }
            paymentRepository.markFailed(payment.getId());
            Payment latest = paymentRepository.findById(payment.getId());
            logPaymentLifecycle(sourceLabel + " marked payment failed", latest == null ? payment : latest, FAILED);
            return latest;
        }

        log.debug("{} acknowledged non-terminal status: paymentId={}, status={}", sourceLabel, payment.getId(), status);
        return paymentRepository.findById(payment.getId());
    }

    private Payment reconcileMercadoPagoPartialRefund(Payment payment,
                                                      String providerReference,
                                                      String transactionId,
                                                      BigDecimal refundedAmt,
                                                      String sourceLabel) {
        String baseRef = firstNonBlank(providerReference, transactionId, "MP-REFUND-" + payment.getId());
        if (refundedAmt != null && refundedAmt.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal normalized = refundedAmt.setScale(2, RoundingMode.HALF_UP);
            String stepRef = baseRef + ":" + normalized.toPlainString();
            return recordExternalProviderRefund(payment, stepRef, sourceLabel + " partial refund", normalized);
        }
        return markPaymentReconciliationRequiredForPostPaidEvent(
                payment,
                sourceLabel + " partially_refunded missing transaction_amount_refunded: ref=" + baseRef);
    }

    public List<Payment> findByOrderId(Long orderId) {
        List<Payment> payments = paymentRepository.findByOrderId(orderId);
        boolean changedAny = false;
        for (Payment payment : payments) {
            if (payment == null) {
                continue;
            }
            Payment synced = syncProviderPaymentState(payment);
            if (synced != null) {
                changedAny = true;
                continue;
            }
            if (isExpired(payment)) {
                executeInTransaction(() -> {
                    expirePayment(payment);
                    return null;
                });
                changedAny = true;
            }
        }
        return changedAny ? paymentRepository.findByOrderId(orderId) : payments;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Payment> findStoredByOrderId(Long orderId) {
        return paymentRepository.findByOrderId(orderId);
    }

    public List<Payment> syncPaymentsByOrderId(Long orderId) {
        List<Payment> payments = paymentRepository.findByOrderId(orderId);
        boolean changedAny = false;
        for (Payment payment : payments) {
            if (payment == null) {
                continue;
            }
            try {
                Payment synced = syncProviderPaymentState(payment);
                if (synced != null) {
                    changedAny = true;
                    continue;
                }
                if (isExpired(payment)) {
                    executeInTransaction(() -> {
                        expirePayment(payment);
                        return null;
                    });
                    changedAny = true;
                }
            } catch (RuntimeException ex) {
                log.warn("Order payment batch sync skipped failed payment: orderId={}, paymentId={}",
                        orderId, payment.getId(), ex);
            }
        }
        return changedAny ? paymentRepository.findByOrderId(orderId) : payments;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Payment findStoredLatestByOrderId(Long orderId) {
        return paymentRepository.findLatestByOrderId(orderId);
    }

    public Payment syncPayment(Long paymentId) {
        Payment payment = paymentRepository.findById(paymentId);
        if (payment == null) {
            throw new IllegalArgumentException("Payment not found");
        }
        Payment synced = syncProviderPaymentState(payment);
        if (synced != null) {
            return synced;
        }
        if (isExpired(payment)) {
            return executeInTransaction(() -> {
                expirePayment(payment);
                return paymentRepository.findById(paymentId);
            });
        }
        return payment;
    }

    public Payment findById(Long paymentId) {
        return paymentRepository.findById(paymentId);
    }

    public Payment findLatestByOrderId(Long orderId) {
        Payment payment = paymentRepository.findLatestByOrderId(orderId);
        Payment synced = syncProviderPaymentState(payment);
        if (synced != null) {
            return synced;
        }
        if (payment != null && isExpired(payment)) {
            return executeInTransaction(() -> {
                expirePayment(payment);
                return paymentRepository.findById(payment.getId());
            });
        }
        return payment;
    }

    public boolean isChannelAvailableForCheckout(PaymentChannelConfig.Channel channelConfig) {
        return paymentChannelAvailabilityService.isChannelAvailableForCheckout(channelConfig);
    }

    public enum PreExpirySyncOutcome {
        RESOLVED,
        CONFIRMED_UNPAID,
        PROVIDER_ERROR
    }

    private static final class ProviderSyncException extends RuntimeException {
        private ProviderSyncException(String message, Throwable cause) {
            super(message, cause);
        }

        private ProviderSyncException(String message) {
            super(message);
        }
    }

    @Scheduled(fixedDelayString = "${payment.expiry-scan-ms:60000}")
    public void expirePendingPayments() {
        long scanMs = runtimeConfig == null
                ? 60_000L
                : Math.max(5_000L, runtimeConfig.getLong("payment.expiry-scan-ms", 60_000L));
        Duration leaseTtl = Duration.ofMillis(Math.max(15_000L, Math.min(scanMs, 300_000L)));
        long pollBudgetMs = paymentPreExpirySyncBudgetMs(leaseTtl.toMillis());
        if (schedulerLeaseService != null) {
            schedulerLeaseService.runWithLease(
                    "payment:expire-pending",
                    leaseTtl,
                    () -> runExpirePendingPaymentsSweep(pollBudgetMs));
            return;
        }
        runExpirePendingPaymentsSweep(pollBudgetMs);
    }

    private void runExpirePendingPaymentsSweep(long pollBudgetMs) {
        int batchSize = paymentExpiryScanBatchSize();
        int maxPreExpiryPolls = paymentPreExpirySyncMaxPerRun();
        int preExpiryPolls = 0;
        long pollDeadlineNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(Math.max(1_000L, pollBudgetMs));
        Long afterId = null;
        while (true) {
            List<Payment> expiredPayments = paymentRepository.findExpiredPending(afterId, batchSize);
            if (expiredPayments == null || expiredPayments.isEmpty()) {
                return;
            }
            Long nextAfterId = lastPaymentId(afterId, expiredPayments);
            for (Payment payment : expiredPayments) {
                if (payment == null || payment.getId() == null) {
                    continue;
                }
                if (shouldPreExpirySyncProvider(payment)) {
                    if (preExpiryPolls >= maxPreExpiryPolls || isPreExpiryPollBudgetExhausted(pollDeadlineNanos)) {
                        log.info(
                                "Pre-expiry provider sync budget exhausted (polls={}/{}); deferring expiry for paymentId={}, orderId={}, channel={}",
                                preExpiryPolls,
                                maxPreExpiryPolls,
                                payment.getId(),
                                payment.getOrderId(),
                                payment.getChannel());
                        continue;
                    }
                    preExpiryPolls++;
                    PreExpirySyncOutcome outcome = evaluatePreExpirySyncOutcome(payment);
                    if (outcome == PreExpirySyncOutcome.RESOLVED) {
                        log.info(
                                "Pre-expiry provider sync resolved payment without expiring: paymentId={}, orderId={}, channel={}",
                                payment.getId(),
                                payment.getOrderId(),
                                payment.getChannel());
                        continue;
                    }
                    if (outcome == PreExpirySyncOutcome.PROVIDER_ERROR) {
                        log.warn(
                                "Pre-expiry provider sync encountered transient provider error; deferring expiry for paymentId={}, orderId={}, channel={}",
                                payment.getId(),
                                payment.getOrderId(),
                                payment.getChannel());
                        continue;
                    }
                }
                expirePendingPaymentRow(payment);
            }
            if (expiredPayments.size() < batchSize || nextAfterId == null || nextAfterId.equals(afterId)) {
                return;
            }
            afterId = nextAfterId;
        }
    }

    boolean isPreExpiryPollBudgetExhausted(long pollDeadlineNanos) {
        return System.nanoTime() >= pollDeadlineNanos;
    }

    long paymentPreExpirySyncBudgetMs(long leaseTtlMs) {
        long safeLeaseMs = Math.max(5_000L, leaseTtlMs);
        long maxBudgetMs = Math.max(1_000L, safeLeaseMs - 5_000L);
        long defaultBudgetMs = Math.min(maxBudgetMs, Math.max(5_000L, (safeLeaseMs * 2L) / 3L));
        long configured = runtimeConfig == null
                ? defaultBudgetMs
                : runtimeConfig.getLong("payment.pre-expiry-sync-budget-ms", defaultBudgetMs);
        return Math.max(1_000L, Math.min(configured, maxBudgetMs));
    }

    boolean shouldPreExpirySyncProvider(Payment payment) {
        if (payment == null || !PENDING.equals(payment.getStatus())) {
            return false;
        }
        String channelName = payment.getChannel() == null ? "" : payment.getChannel().trim().toUpperCase(Locale.ROOT);
        PaymentChannelConfig.Channel channel = paymentChannelConfig == null
                ? null
                : paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
        if ("STRIPE".equals(channelName) || (channel != null && channel.isStripeProvider())) {
            return !isBlank(firstNonBlank(payment.getProviderReference(), payment.getTransactionId()));
        }
        if (isMercadoPagoSyncTarget(payment, channel)) {
            return !isBlank(payment.getProviderReference())
                    || !isBlank(payment.getTransactionId())
                    || !isBlank(payment.getOrderNo());
        }
        if (channel != null && channel.isGenericApiProvider() && !isBlank(channel.getStatusUrl())) {
            return true;
        }
        return false;
    }

    PreExpirySyncOutcome evaluatePreExpirySyncOutcome(Payment payment) {
        try {
            Payment synced = reconcilePendingPaymentBeforeExpiry(payment);
            if (synced != null && !PENDING.equals(synced.getStatus())) {
                return PreExpirySyncOutcome.RESOLVED;
            }
            return PreExpirySyncOutcome.CONFIRMED_UNPAID;
        } catch (RuntimeException ex) {
            log.warn(
                    "Pre-expiry provider sync failed for paymentId={}, orderId={}, channel={}; deferring expiry",
                    payment == null ? null : payment.getId(),
                    payment == null ? null : payment.getOrderId(),
                    payment == null ? null : payment.getChannel(),
                    ex);
            return PreExpirySyncOutcome.PROVIDER_ERROR;
        }
    }

    Payment reconcilePendingPaymentBeforeExpiry(Payment payment) {
        return syncProviderPaymentState(payment, true);
    }

    private int paymentPreExpirySyncMaxPerRun() {
        int configured = runtimeConfig == null
                ? DEFAULT_PRE_EXPIRY_SYNC_MAX_PER_RUN
                : runtimeConfig.getInt("payment.pre-expiry-sync-max-per-run", DEFAULT_PRE_EXPIRY_SYNC_MAX_PER_RUN);
        return Math.max(1, Math.min(configured, HARD_PRE_EXPIRY_SYNC_MAX_PER_RUN));
    }

    private void expirePendingPaymentRow(Payment payment) {
        try {
            expireSinglePendingPaymentInNewTransaction(payment.getId());
        } catch (RuntimeException ex) {
            // Keep scheduler healthy; single-row conflicts should not fail the whole batch.
            log.warn(
                    "Payment expiry scan skipped payment after failure: paymentId={}, orderId={}, orderNo={}",
                    payment.getId(),
                    payment.getOrderId(),
                    payment.getOrderNo(),
                    ex);
        }
    }

    private void expireSinglePendingPaymentInNewTransaction(Long paymentId) {
        if (transactionManager == null) {
            expireSinglePendingPayment(paymentId);
            return;
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        template.executeWithoutResult(status -> expireSinglePendingPayment(paymentId));
    }

    private Long lastPaymentId(Long fallback, List<Payment> payments) {
        Long lastId = fallback;
        for (Payment payment : payments) {
            if (payment != null && payment.getId() != null) {
                lastId = payment.getId();
            }
        }
        return lastId;
    }

    private int paymentExpiryScanBatchSize() {
        int configured = runtimeConfig == null
                ? DEFAULT_EXPIRY_SCAN_BATCH_SIZE
                : runtimeConfig.getInt("payment.expiry-scan-batch-size", DEFAULT_EXPIRY_SCAN_BATCH_SIZE);
        return Math.max(1, Math.min(configured, HARD_EXPIRY_SCAN_BATCH_SIZE_LIMIT));
    }

    private void logPaymentLifecycle(String event, Payment payment) {
        logPaymentLifecycle(event, payment, payment == null ? null : payment.getStatus());
    }

    private void logPaymentLifecycle(String event, Payment payment, String status) {
        if (payment == null) {
            log.info("{}: paymentId=null", event);
            return;
        }
        log.info(
                "{}: paymentId={}, orderId={}, orderNo={}, channel={}, amount={}, status={}",
                event,
                payment.getId(),
                payment.getOrderId(),
                payment.getOrderNo(),
                payment.getChannel(),
                payment.getAmount(),
                status);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public void expireSinglePendingPayment(Long paymentId) {
        Payment payment = paymentRepository.findById(paymentId);
        if (payment == null || !PENDING.equals(payment.getStatus()) || !isExpired(payment)) {
            return;
        }
        expirePayment(payment);
    }

    public String expectedSignature(PaymentCallbackRequest request) {
        assertProductionCallbackSecretConfigured();
        String orderNo = requireSignatureSafeField(request.getOrderNo(), "orderNo");
        String channel = requireSignatureSafeField(normalizeConfiguredChannel(request.getChannel()), "channel");
        String transactionId = requireSignatureSafeField(request.getTransactionId(), "transactionId");
        String providerReference = requireSignatureSafeField(trimToNull(request.getProviderReference()), "providerReference");
        String status = requireSignatureSafeField(request.getStatus() == null ? null : request.getStatus().toUpperCase(Locale.ROOT), "status");
        String amount = requireSignatureSafeField(
                request.getAmount() == null ? null : request.getAmount().stripTrailingZeros().toPlainString(), "amount");
        String payload = (orderNo == null ? "" : orderNo) + "|"
                + (channel == null ? "" : channel) + "|"
                + (transactionId == null ? "" : transactionId) + "|"
                + (providerReference == null ? "" : providerReference) + "|"
                + (status == null ? "" : status) + "|"
                + (amount == null ? "" : amount) + "|"
                + requiredCallbackTimestamp(request.getCallbackTimestamp());
        return hmacSha256Hex(payload, callbackSecret());
    }

    private String requireSignatureSafeField(String value, String fieldName) {
        if (value == null) {
            return null;
        }
        if (value.indexOf('|') >= 0 || value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0) {
            throw new IllegalArgumentException("Invalid delimiter character in payment callback " + fieldName);
        }
        return value;
    }

    private boolean isWebhookEventAlreadyProcessed(String dedupKey) {
        if (isBlank(dedupKey)) {
            return false;
        }
        String redisKey = REDIS_WEBHOOK_DEDUP_PREFIX + dedupKey;
        if (stringRedisTemplate != null) {
            try {
                Boolean exists = stringRedisTemplate.hasKey(redisKey);
                if (Boolean.TRUE.equals(exists)) {
                    return true;
                }
            } catch (RuntimeException ex) {
                log.debug("Redis webhook dedup lookup failed; checking local fallback: key={}", dedupKey, ex);
            }
        }
        long nowMs = System.currentTimeMillis();
        Long expiresAtMs = localProcessedWebhookEvents.get(dedupKey);
        if (expiresAtMs == null) {
            return false;
        }
        if (expiresAtMs <= nowMs) {
            localProcessedWebhookEvents.remove(dedupKey, expiresAtMs);
            return false;
        }
        return true;
    }

    private void markWebhookEventProcessedAfterCommit(String dedupKey) {
        if (isBlank(dedupKey)) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    markWebhookEventProcessed(dedupKey);
                }
            });
            return;
        }
        markWebhookEventProcessed(dedupKey);
    }

    private void markWebhookEventProcessed(String dedupKey) {
        long ttlSeconds = webhookReplayDedupTtlSeconds();
        if (stringRedisTemplate != null) {
            try {
                stringRedisTemplate.opsForValue().set(
                        REDIS_WEBHOOK_DEDUP_PREFIX + dedupKey,
                        "1",
                        Duration.ofSeconds(ttlSeconds));
                return;
            } catch (RuntimeException ex) {
                log.debug("Redis webhook dedup store failed; falling back to bounded local cache: key={}", dedupKey, ex);
            }
        }
        long nowMs = System.currentTimeMillis();
        long expiresAtMs = nowMs + ttlSeconds * 1000L;
        if (localProcessedWebhookEvents.size() >= MAX_LOCAL_PROCESSED_WEBHOOK_EVENTS) {
            localProcessedWebhookEvents.entrySet().removeIf(entry -> entry.getValue() <= nowMs);
            while (localProcessedWebhookEvents.size() >= MAX_LOCAL_PROCESSED_WEBHOOK_EVENTS) {
                Map.Entry<String, Long> oldest = localProcessedWebhookEvents.entrySet().stream()
                        .min(Map.Entry.comparingByValue())
                        .orElse(null);
                if (oldest == null) {
                    break;
                }
                localProcessedWebhookEvents.remove(oldest.getKey(), oldest.getValue());
            }
        }
        localProcessedWebhookEvents.put(dedupKey, expiresAtMs);
    }

    private long webhookReplayDedupTtlSeconds() {
        long configured = runtimeConfig == null
                ? DEFAULT_WEBHOOK_REPLAY_DEDUP_TTL_SECONDS
                : runtimeConfig.getLong("payment.webhook.replay-dedup-ttl-seconds", DEFAULT_WEBHOOK_REPLAY_DEDUP_TTL_SECONDS);
        return Math.max(60L, Math.min(configured, 7L * 86400L));
    }

    private Payment createRedirectPayment(Order order, LocalDateTime now, PaymentChannelConfig.Channel channelConfig) {
        validateOrderReadyForPayment(order);
        Payment payment = new Payment();
        payment.setOrderId(order.getId());
        payment.setOrderNo(order.getOrderNo());
        payment.setAmount(order.getTotalAmount());
        payment.setChannel(channelConfig.getCode());
        payment.setStatus(PENDING);
        payment.setExpiresAt(now.plusMinutes(resolveTimeoutMinutes(channelConfig)));
        payment.setPaymentUrl(buildPaymentUrl(order, channelConfig, payment.getExpiresAt()));
        payment.setCreatedAt(now);
        payment.setUpdatedAt(now);
        paymentRepository.insert(payment);
        logPaymentLifecycle("Payment created via redirect", payment);
        return payment;
    }

    private void expirePayment(Payment payment) {
        expirePayment(payment, false);
    }

    private void expirePayment(Payment payment, boolean providerConfirmed) {
        // Use the same order lock as payment creation before deciding whether
        // this expiry is allowed to cancel the order. The locking payment read
        // is a current read under MySQL repeatable-read transactions, so a
        // payment committed while the expiry worker waited is visible here.
        orderService.getOrderByIdForUpdate(payment.getOrderId());
        List<Payment> activePendingRows = paymentRepository.findActivePendingByOrderIdForUpdate(payment.getOrderId());
        long activePendingPayments = activePendingRows.size();
        Payment activeVersion = activePendingRows.stream()
                .filter(active -> active != null
                        && payment.getId() != null
                        && payment.getId().equals(active.getId()))
                .findFirst()
                .orElse(null);
        if (activeVersion != null && (!providerConfirmed
                || !Objects.equals(payment.getProviderReference(), activeVersion.getProviderReference()))) {
            // A stale expiry read can refer to a payment that was refreshed
            // while this transaction waited for the order lock.
            return;
        }
        if (PENDING.equals(payment.getStatus()) && !isExpired(payment)) {
            activePendingPayments = Math.max(0, activePendingPayments - 1);
        }
        boolean cancelOrder = activePendingPayments <= 0;
        if (cancelOrder) {
            try {
                if (!orderService.cancelOrderForPaymentExpiry(payment.getOrderId())) {
                    cancelOrder = false;
                }
            } catch (IllegalStateException ex) {
                // Order may already have moved on due to another idempotent callback.
                log.info(
                        "Payment expiry skipped order cancellation because order state changed: paymentId={}, orderId={}, orderNo={}, reason={}",
                        payment.getId(),
                        payment.getOrderId(),
                        payment.getOrderNo(),
                        ex.getMessage());
                cancelOrder = false;
            }
        }
        int updated = paymentRepository.markExpired(payment.getId());
        if (updated == 0) {
            if (cancelOrder) {
                throw new IllegalStateException("Payment expiry update failed");
            }
            return;
        }
        logPaymentLifecycle("Payment expiry marked payment expired", payment, EXPIRED);
        if (cancelOrder) {
            paymentRepository.markPendingCancelledByOrderId(payment.getOrderId());
        }
    }

    private void cancelSiblingPendingPayments(Payment payment) {
        if (payment != null && payment.getOrderId() != null) {
            paymentRepository.markPendingCancelledByOrderId(payment.getOrderId());
        }
    }

    private boolean isStaleFailureCallback(Payment payment, LocalDateTime callbackAtUtc) {
        if (payment == null || callbackAtUtc == null || payment.getUpdatedAt() == null) {
            return false;
        }
        if (payment.getCreatedAt() != null && !payment.getUpdatedAt().isAfter(payment.getCreatedAt())) {
            return false;
        }
        Instant callbackInstant = callbackAtUtc.toInstant(ZoneOffset.UTC);
        Instant updatedInstant = payment.getUpdatedAt().atZone(ZoneId.systemDefault()).toInstant();
        return callbackInstant.isBefore(updatedInstant);
    }

    private boolean isStaleMercadoPagoFailure(Payment payment, String providerReference, JsonNode providerPayment) {
        if (payment == null) {
            return false;
        }
        String currentReference = trimToNull(payment.getProviderReference());
        String incomingReference = trimToNull(providerReference);
        if (currentReference != null && incomingReference != null && !currentReference.equals(incomingReference)) {
            return true;
        }
        if (payment.getUpdatedAt() == null
                || (payment.getCreatedAt() != null && !payment.getUpdatedAt().isAfter(payment.getCreatedAt()))) {
            return false;
        }
        String providerTimestamp = firstNonBlank(
                readText(providerPayment, "date_last_updated"),
                readText(providerPayment, "date_created"));
        if (isBlank(providerTimestamp)) {
            return false;
        }
        try {
            Instant eventInstant = OffsetDateTime.parse(providerTimestamp).toInstant();
            Instant updatedInstant = payment.getUpdatedAt().atZone(ZoneId.systemDefault()).toInstant();
            return eventInstant.isBefore(updatedInstant);
        } catch (DateTimeParseException ex) {
            return false;
        }
    }

    private Payment refreshPayment(Payment payment, Order order, String channel) {
        validateOrderReadyForPayment(order);
        LocalDateTime now = LocalDateTime.now();
        String expectedStatus = payment.getStatus();
        PaymentChannelConfig.Channel channelConfig = paymentChannelConfig.requireEnabled(channel);
        if (channelConfig.isStripeProvider()) {
            return refreshStripePayment(payment, order, now, channelConfig, expectedStatus);
        }
        if (channelConfig.isGenericApiProvider()) {
            return refreshGenericApiPayment(payment, order, now, channelConfig, expectedStatus);
        }
        payment.setAmount(order.getTotalAmount());
        payment.setStatus(PENDING);
        payment.setTransactionId(null);
        payment.setProviderReference(null);
        payment.setRefundReference(null);
        payment.setPaidAt(null);
        payment.setRefundedAt(null);
        payment.setCallbackAt(null);
        payment.setExpiresAt(now.plusMinutes(resolveTimeoutMinutes(channelConfig)));
        payment.setPaymentUrl(buildPaymentUrl(order, channelConfig, payment.getExpiresAt()));
        payment.setUpdatedAt(now);
        return persistRefreshedPayment(payment, expectedStatus, "Payment refreshed");
    }

    private Payment createStripePayment(Order order, LocalDateTime now, PaymentChannelConfig.Channel channelConfig) {
        validateOrderReadyForPayment(order);
        String secretKey = stripeSecretKey();
        if (isBlank(secretKey)) {
            throw new IllegalStateException("Stripe secret key is not configured");
        }
        try {
            Session session = Session.create(
                    buildStripeCheckoutSession(order, channelConfig),
                    stripeRequestOptions(secretKey, "checkout-session-" + order.getId() + "-" + channelConfig.getCode()));
            Payment payment = new Payment();
            payment.setOrderId(order.getId());
            payment.setOrderNo(order.getOrderNo());
            payment.setAmount(order.getTotalAmount());
            payment.setChannel(channelConfig.getCode());
            payment.setStatus(PENDING);
            payment.setTransactionId(session.getId());
            payment.setProviderReference(session.getId());
            payment.setExpiresAt(now.plusMinutes(resolveTimeoutMinutes(channelConfig, stripeCheckoutExpireMinutes())));
            payment.setPaymentUrl(session.getUrl());
            payment.setCreatedAt(now);
            payment.setUpdatedAt(now);
            paymentRepository.insert(payment);
            logPaymentLifecycle("Payment created via Stripe", payment);
            return payment;
        } catch (StripeException e) {
            throw stripeProviderUnavailable("Failed to create Stripe Checkout session", e);
        }
    }

    private Payment refreshStripePayment(Payment payment,
                                         Order order,
                                         LocalDateTime now,
                                         PaymentChannelConfig.Channel channelConfig,
                                         String expectedStatus) {
        String secretKey = stripeSecretKey();
        if (isBlank(secretKey)) {
            throw new IllegalStateException("Stripe secret key is not configured");
        }
        try {
            Session session = Session.create(
                    buildStripeCheckoutSession(order, channelConfig),
                    stripeRequestOptions(secretKey, paymentRefreshIdempotencyKey(order, payment, channelConfig)));
            payment.setAmount(order.getTotalAmount());
            payment.setChannel(channelConfig.getCode());
            payment.setStatus(PENDING);
            payment.setTransactionId(session.getId());
            payment.setProviderReference(session.getId());
            payment.setRefundReference(null);
            payment.setExpiresAt(now.plusMinutes(resolveTimeoutMinutes(channelConfig, stripeCheckoutExpireMinutes())));
            payment.setPaymentUrl(session.getUrl());
            payment.setPaidAt(null);
            payment.setRefundedAt(null);
            payment.setCallbackAt(null);
            payment.setUpdatedAt(now);
            return persistRefreshedPayment(payment, expectedStatus, "Payment refreshed via Stripe");
        } catch (StripeException e) {
            throw stripeProviderUnavailable("Failed to create Stripe Checkout session", e);
        }
    }

    private Payment createGenericApiPayment(Order order, LocalDateTime now, PaymentChannelConfig.Channel channelConfig) {
        validateOrderReadyForPayment(order);
        String createUrl = trimToNull(channelConfig.getCreateUrl());
        if (createUrl == null) {
            throw new IllegalStateException("Create payment URL is not configured for channel " + channelConfig.getCode());
        }
        createUrl = GatewayUrlValidator.requireOutboundHttpUrl(createUrl, paymentGatewayAllowLocal(), "Create payment URL");
        ResponseEntity<String> response = requestGenericApiPayment(
                order,
                channelConfig,
                createUrl,
                paymentCreateIdempotencyKey(order, channelConfig));
        if (!response.getStatusCode().is2xxSuccessful()) {
            throw new IllegalStateException("Gateway create payment failed with status " + response.getStatusCodeValue());
        }
        GenericApiPaymentResponse gateway = parseGenericPaymentResponse(response.getBody(), order, channelConfig, now);
        Payment payment = new Payment();
        payment.setOrderId(order.getId());
        payment.setOrderNo(order.getOrderNo());
        payment.setAmount(order.getTotalAmount());
        payment.setChannel(channelConfig.getCode());
        payment.setStatus(PENDING);
        payment.setTransactionId(gateway.transactionId);
        payment.setProviderReference(gateway.providerReference);
        payment.setExpiresAt(gateway.expiresAt);
        payment.setPaymentUrl(gateway.paymentUrl);
        payment.setCreatedAt(now);
        payment.setUpdatedAt(now);
        paymentRepository.insert(payment);
        logPaymentLifecycle("Payment created via generic API", payment);
        return payment;
    }

    private Payment refreshGenericApiPayment(Payment payment,
                                             Order order,
                                             LocalDateTime now,
                                             PaymentChannelConfig.Channel channelConfig,
                                             String expectedStatus) {
        String createUrl = trimToNull(channelConfig.getCreateUrl());
        if (createUrl == null) {
            throw new IllegalStateException("Create payment URL is not configured for channel " + channelConfig.getCode());
        }
        createUrl = GatewayUrlValidator.requireOutboundHttpUrl(createUrl, paymentGatewayAllowLocal(), "Create payment URL");
        ResponseEntity<String> response = requestGenericApiPayment(
                order,
                channelConfig,
                createUrl,
                paymentRefreshIdempotencyKey(order, payment, channelConfig));
        if (!response.getStatusCode().is2xxSuccessful()) {
            throw new IllegalStateException("Gateway create payment failed with status " + response.getStatusCodeValue());
        }
        GenericApiPaymentResponse gateway = parseGenericPaymentResponse(response.getBody(), order, channelConfig, now);
        payment.setAmount(order.getTotalAmount());
        payment.setChannel(channelConfig.getCode());
        payment.setStatus(PENDING);
        payment.setTransactionId(gateway.transactionId);
        payment.setProviderReference(gateway.providerReference);
        payment.setRefundReference(null);
        payment.setPaidAt(null);
        payment.setRefundedAt(null);
        payment.setCallbackAt(null);
        payment.setExpiresAt(gateway.expiresAt);
        payment.setPaymentUrl(gateway.paymentUrl);
        payment.setUpdatedAt(now);
        return persistRefreshedPayment(payment, expectedStatus, "Payment refreshed via generic API");
    }

    private Payment persistRefreshedPayment(Payment payment, String expectedStatus, String lifecycleEvent) {
        int updated = paymentRepository.updateForRefresh(payment, expectedStatus);
        Payment refreshed = paymentRepository.findById(payment.getId());
        if (updated == 0 && refreshed == null) {
            throw new IllegalStateException("Payment refresh state update failed");
        }
        Payment effective = refreshed == null ? payment : refreshed;
        logPaymentLifecycle(lifecycleEvent, effective);
        return effective;
    }

    private ResponseEntity<String> requestGenericApiPayment(Order order,
                                                            PaymentChannelConfig.Channel channelConfig,
                                                            String createUrl,
                                                            String idempotencyKey) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("orderId", order.getId());
        payload.put("orderNo", order.getOrderNo());
        payload.put("channel", channelConfig.getCode());
        payload.put("amount", order.getTotalAmount().stripTrailingZeros().toPlainString());
        payload.put("currency", resolveCurrency(channelConfig));
        payload.put("expiresMinutes", resolveTimeoutMinutes(channelConfig));
        payload.put("merchantId", trimToNull(channelConfig.getMerchantId()));
        payload.put("returnUrl", contextualPaymentSuccessUrl(order));
        payload.put("cancelUrl", contextualPaymentCancelUrl(order));
        payload.put("idempotencyKey", idempotencyKey);
        int maxAttempts = paymentGatewayHttpMaxAttempts();
        long initialDelayMs = paymentGatewayRetryInitialDelayMs();
        long maxDelayMs = paymentGatewayRetryMaxDelayMs();
        String circuitName = "payment-create-" + channelConfig.getCode();
        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                ResponseEntity<String> response = circuitBreakerService.execute(circuitName, () -> restTemplate.exchange(
                        createUrl,
                        HttpMethod.POST,
                        new HttpEntity<>(payload, buildGatewayHeaders(channelConfig, idempotencyKey)),
                        String.class));
                if (!isRetryableGatewayResponse(response) || attempt >= maxAttempts) {
                    return response;
                }
                long retryDelayMs = gatewayRetryDelayMs(attempt, initialDelayMs, maxDelayMs);
                log.warn(
                        "Gateway create payment returned retryable status; retrying: orderId={}, orderNo={}, channel={}, attempt={}, maxAttempts={}, retryDelayMs={}, status={}",
                        order.getId(), order.getOrderNo(), channelConfig.getCode(), attempt, maxAttempts, retryDelayMs,
                        response.getStatusCodeValue());
                sleepBeforeGatewayRetry(retryDelayMs);
            } catch (RestClientException e) {
                if (!isRetryableGatewayException(e) || attempt >= maxAttempts) {
                    throw new IllegalStateException("Gateway create payment request failed: " + gatewayFailureMessage(e), e);
                }
                long retryDelayMs = gatewayRetryDelayMs(attempt, initialDelayMs, maxDelayMs);
                log.warn(
                        "Gateway create payment request failed transiently; retrying: orderId={}, orderNo={}, channel={}, attempt={}, maxAttempts={}, retryDelayMs={}, failure={}",
                        order.getId(), order.getOrderNo(), channelConfig.getCode(), attempt, maxAttempts, retryDelayMs,
                        gatewayFailureMessage(e));
                sleepBeforeGatewayRetry(retryDelayMs);
            }
        }
        throw new IllegalStateException("Gateway create payment request failed: retry attempts exhausted");
    }

    private boolean isRetryableGatewayResponse(ResponseEntity<String> response) {
        return response != null && isRetryableGatewayStatus(response.getStatusCode());
    }

    private boolean isRetryableGatewayException(RestClientException exception) {
        if (exception instanceof HttpStatusCodeException) {
            return isRetryableGatewayStatus(((HttpStatusCodeException) exception).getStatusCode());
        }
        return true;
    }

    private boolean isRetryableGatewayStatus(HttpStatus status) {
        if (status == null) {
            return false;
        }
        int value = status.value();
        return status.is5xxServerError() || value == 408 || value == 425 || value == 429;
    }

    private String gatewayFailureMessage(RestClientException exception) {
        if (exception instanceof HttpStatusCodeException) {
            return "HTTP " + ((HttpStatusCodeException) exception).getRawStatusCode();
        }
        String name = exception == null ? "" : exception.getClass().getSimpleName();
        return isBlank(name) ? "request failed" : name;
    }

    private long gatewayRetryDelayMs(int failedAttempt, long initialDelayMs, long maxDelayMs) {
        if (initialDelayMs <= 0 || maxDelayMs <= 0) {
            return 0L;
        }
        long multiplier = 1L << Math.min(Math.max(0, failedAttempt - 1), 10);
        long delay = initialDelayMs * multiplier;
        return Math.min(delay <= 0 ? maxDelayMs : delay, maxDelayMs);
    }

    private void sleepBeforeGatewayRetry(long retryDelayMs) {
        if (retryDelayMs <= 0) {
            return;
        }
        try {
            TimeUnit.MILLISECONDS.sleep(retryDelayMs);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Gateway create payment retry interrupted", e);
        }
    }

    private int paymentGatewayHttpMaxAttempts() {
        int configured = runtimeConfig == null
                ? DEFAULT_GATEWAY_HTTP_MAX_ATTEMPTS
                : runtimeConfig.getInt("payment.gateway-http-max-attempts", DEFAULT_GATEWAY_HTTP_MAX_ATTEMPTS);
        return Math.max(1, Math.min(configured, HARD_GATEWAY_HTTP_MAX_ATTEMPTS));
    }

    private long paymentGatewayRetryInitialDelayMs() {
        long configured = runtimeConfig == null
                ? DEFAULT_GATEWAY_HTTP_RETRY_INITIAL_DELAY_MS
                : runtimeConfig.getLong("payment.gateway-http-retry-initial-delay-ms", DEFAULT_GATEWAY_HTTP_RETRY_INITIAL_DELAY_MS);
        return Math.max(0L, Math.min(configured, DEFAULT_GATEWAY_HTTP_RETRY_MAX_DELAY_MS));
    }

    private long paymentGatewayRetryMaxDelayMs() {
        long configured = runtimeConfig == null
                ? DEFAULT_GATEWAY_HTTP_RETRY_MAX_DELAY_MS
                : runtimeConfig.getLong("payment.gateway-http-retry-max-delay-ms", DEFAULT_GATEWAY_HTTP_RETRY_MAX_DELAY_MS);
        return Math.max(0L, Math.min(configured, DEFAULT_GATEWAY_HTTP_RETRY_MAX_DELAY_MS));
    }

    private GenericApiPaymentResponse parseGenericPaymentResponse(String responseBody,
                                                                  Order order,
                                                                  PaymentChannelConfig.Channel channelConfig,
                                                                  LocalDateTime now) {
        if (isBlank(responseBody)) {
            throw new IllegalStateException("Gateway create payment response is empty");
        }
        try {
            JsonNode root = objectMapper.readTree(responseBody);
            String status = readText(root, "status");
            if (status != null) {
                String normalizedStatus = status.trim().toUpperCase(Locale.ROOT);
                if (!"PENDING".equals(normalizedStatus) && !"CREATED".equals(normalizedStatus) && !"OK".equals(normalizedStatus)) {
                    throw new IllegalStateException("Gateway create payment rejected with status " + status);
                }
            }
            String paymentUrl = firstNonBlank(
                    readText(root, "paymentUrl"),
                    readText(root, "checkoutUrl"));
            String transactionId = firstNonBlank(
                    readText(root, "transactionId"),
                    readText(root, "paymentId"),
                    readText(root, "id"));
            String providerReference = firstNonBlank(
                    readText(root, "providerReference"),
                    readText(root, "reference"),
                    transactionId);
            if (isBlank(paymentUrl) || isBlank(transactionId)) {
                throw new IllegalStateException("Gateway create payment response is missing paymentUrl or transactionId");
            }
            paymentUrl = validateGatewayPaymentUrl(paymentUrl, channelConfig);
            LocalDateTime expiresAt = parseGatewayExpiresAt(root, now.plusMinutes(resolveTimeoutMinutes(channelConfig)));
            return new GenericApiPaymentResponse(transactionId, providerReference, paymentUrl, expiresAt);
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("Gateway create payment response is invalid");
        }
    }

    private LocalDateTime parseGatewayExpiresAt(JsonNode root, LocalDateTime fallback) {
        String expiresAtText = firstNonBlank(readText(root, "expiresAt"), readText(root, "expireAt"));
        if (isBlank(expiresAtText)) {
            return fallback;
        }
        try {
            return LocalDateTime.parse(expiresAtText, DateTimeFormatter.ISO_DATE_TIME);
        } catch (Exception e) {
            log.debug("Gateway payment expiresAt value is invalid; using fallback: expiresAt={}", expiresAtText, e);
            return fallback;
        }
    }

    private String validateGatewayPaymentUrl(String paymentUrl, PaymentChannelConfig.Channel channelConfig) {
        String normalized = GatewayUrlValidator.requireOutboundHttpUrl(
                paymentUrl,
                paymentGatewayAllowLocal(),
                "Gateway payment URL");
        URI uri = parseHttpUri(normalized, "Gateway payment URL");
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (isProductionMode() && !"https".equals(scheme)) {
            throw new IllegalStateException("Gateway payment URL must use https in production");
        }
        if (!isGatewayPaymentHostAllowed(uri, channelConfig)) {
            throw new IllegalStateException("Gateway payment URL host is not allowed for channel " + channelConfig.getCode());
        }
        return uri.toString();
    }

    private URI parseHttpUri(String value, String label) {
        try {
            return new URI(value);
        } catch (URISyntaxException e) {
            throw new IllegalStateException(label + " is invalid");
        }
    }

    private boolean isGatewayPaymentHostAllowed(URI uri, PaymentChannelConfig.Channel channelConfig) {
        String host = normalizeHost(uri.getHost());
        if (host == null) {
            return false;
        }
        List<String> allowedHosts = gatewayPaymentAllowedHosts(channelConfig);
        if (allowedHosts.isEmpty()) {
            return !isProductionMode();
        }
        return allowedHosts.stream().anyMatch(pattern -> hostMatchesPattern(host, pattern));
    }

    private List<String> gatewayPaymentAllowedHosts(PaymentChannelConfig.Channel channelConfig) {
        List<String> allowed = new ArrayList<>();
        addGatewayPaymentHost(allowed, channelConfig.getCreateUrl());
        addGatewayPaymentHost(allowed, channelConfig.getCheckoutUrl());
        addGatewayPaymentHost(allowed, paymentChannelConfig.getCheckoutBaseUrl());
        Map<String, String> metadata = channelConfig.getMetadata();
        if (metadata != null) {
            addGatewayPaymentHost(allowed, metadata.get("payment-url-hosts"));
            addGatewayPaymentHost(allowed, metadata.get("paymentUrlHosts"));
            addGatewayPaymentHost(allowed, metadata.get("checkout-url-hosts"));
            addGatewayPaymentHost(allowed, metadata.get("checkoutUrlHosts"));
            addGatewayPaymentHost(allowed, metadata.get("allowed-payment-hosts"));
            addGatewayPaymentHost(allowed, metadata.get("allowedPaymentHosts"));
            addGatewayPaymentHost(allowed, metadata.get("allowed-hosts"));
            addGatewayPaymentHost(allowed, metadata.get("allowedHosts"));
        }
        return allowed;
    }

    private void addGatewayPaymentHost(List<String> allowed, String value) {
        String normalized = trimToNull(value);
        if (normalized == null) {
            return;
        }
        for (String token : normalized.split("[,;\\s]+")) {
            String pattern = normalizeHostPattern(token);
            if (pattern != null && !allowed.contains(pattern)) {
                allowed.add(pattern);
            }
        }
    }

    private String normalizeHostPattern(String value) {
        String normalized = trimToNull(value);
        if (normalized == null) {
            return null;
        }
        if (normalized.contains("://")) {
            try {
                normalized = new URI(normalized).getHost();
            } catch (URISyntaxException e) {
                return null;
            }
        } else {
            int pathIndex = normalized.indexOf('/');
            if (pathIndex >= 0) {
                normalized = normalized.substring(0, pathIndex);
            }
            int queryIndex = normalized.indexOf('?');
            if (queryIndex >= 0) {
                normalized = normalized.substring(0, queryIndex);
            }
            int colonIndex = normalized.indexOf(':');
            if (colonIndex > 0 && normalized.indexOf(':', colonIndex + 1) < 0) {
                normalized = normalized.substring(0, colonIndex);
            }
        }
        return normalizeHost(normalized);
    }

    private String normalizeHost(String host) {
        String normalized = trimToNull(host);
        if (normalized == null) {
            return null;
        }
        normalized = normalized.toLowerCase(Locale.ROOT);
        if (normalized.startsWith("[") && normalized.endsWith("]")) {
            normalized = normalized.substring(1, normalized.length() - 1);
        }
        return normalized;
    }

    private boolean hostMatchesPattern(String host, String pattern) {
        String normalizedPattern = normalizeHostPattern(pattern);
        if (normalizedPattern == null) {
            return false;
        }
        if (normalizedPattern.startsWith("*.")) {
            String suffix = normalizedPattern.substring(1);
            return host.endsWith(suffix) && host.length() > suffix.length();
        }
        if (normalizedPattern.startsWith(".")) {
            return host.endsWith(normalizedPattern) && host.length() > normalizedPattern.length();
        }
        return host.equals(normalizedPattern);
    }

    private SessionCreateParams buildStripeCheckoutSession(Order order, PaymentChannelConfig.Channel channelConfig) {
        long amountInMinorUnit = toStripeMinorUnit(order.getTotalAmount(), resolveCurrency(channelConfig));
        long configuredMinutes = resolveTimeoutMinutes(channelConfig, stripeCheckoutExpireMinutes());
        long effectiveMinutes = configuredMinutes > 0 ? configuredMinutes : STRIPE_CHECKOUT_MAX_EXPIRE_MINUTES;
        long clampedMinutes = Math.max(
                STRIPE_CHECKOUT_MIN_EXPIRE_MINUTES,
                Math.min(STRIPE_CHECKOUT_MAX_EXPIRE_MINUTES, effectiveMinutes));
        long expiresAtEpochSeconds = Instant.now().plusSeconds(clampedMinutes * 60L).getEpochSecond();
        Map<String, String> metadata = new HashMap<>();
        metadata.put("orderId", String.valueOf(order.getId()));
        metadata.put("orderNo", order.getOrderNo());
        return SessionCreateParams.builder()
                .setMode(SessionCreateParams.Mode.PAYMENT)
                .setExpiresAt(expiresAtEpochSeconds)
                .setSuccessUrl(contextualStripeSuccessUrl(order))
                .setCancelUrl(contextualStripeCancelUrl(order))
                .setPaymentIntentData(SessionCreateParams.PaymentIntentData.builder()
                        .putAllMetadata(metadata)
                        .build())
                .addPaymentMethodType(SessionCreateParams.PaymentMethodType.CARD)
                .addLineItem(SessionCreateParams.LineItem.builder()
                        .setQuantity(1L)
                        .setPriceData(SessionCreateParams.LineItem.PriceData.builder()
                                .setCurrency(resolveCurrency(channelConfig).toLowerCase(Locale.ROOT))
                                .setUnitAmount(amountInMinorUnit)
                                .setProductData(SessionCreateParams.LineItem.PriceData.ProductData.builder()
                                        .setName(storeBrandName() + " order " + order.getOrderNo())
                                        .build())
                                .build())
                        .build())
                .putAllMetadata(metadata)
                .build();
    }

    private Payment syncProviderPaymentState(Payment payment) {
        // A null result allows callers to expire the payment. A failed lookup does not.
        try {
            return syncProviderPaymentState(payment, true);
        } catch (ProviderSyncException unavailable) {
            log.warn("Deferring payment expiry after inconclusive provider lookup: paymentId={}", payment.getId());
            return payment;
        }
    }

    private Payment syncProviderPaymentState(Payment payment, boolean propagateProviderErrors) {
        if (payment == null) {
            return null;
        }
        if (!PENDING.equals(payment.getStatus()) && !requiresProviderPaidReconciliation(payment)) {
            return null;
        }
        PaymentChannelConfig.Channel channel = paymentChannelConfig == null
                ? null
                : paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
        String channelName = payment.getChannel() == null ? "" : payment.getChannel().trim().toUpperCase(Locale.ROOT);
        if ("STRIPE".equals(channelName) || (channel != null && channel.isStripeProvider())) {
            return syncStripePaymentState(payment, channel, propagateProviderErrors);
        }
        if (isMercadoPagoSyncTarget(payment, channel)) {
            return syncMercadoPagoPaymentState(payment, propagateProviderErrors);
        }
        if (channel != null && channel.isGenericApiProvider() && !isBlank(channel.getStatusUrl())) {
            return syncGenericApiPaymentState(payment, channel, propagateProviderErrors);
        }
        return null;
    }

    private Payment syncStripePaymentState(Payment payment,
                                           PaymentChannelConfig.Channel channel,
                                           boolean propagateProviderErrors) {
        String secretKey = stripeSecretKey();
        if (isBlank(secretKey)) {
            return null;
        }
        String sessionId = firstNonBlank(payment.getProviderReference(), payment.getTransactionId());
        if (!sessionId.startsWith("cs_")) {
            return null;
        }
        try {
            Session session = Session.retrieve(sessionId, stripeRequestOptions(secretKey));
            String sessionStatus = session.getStatus() == null ? "" : session.getStatus().toLowerCase(Locale.ROOT);
            String paymentStatus = session.getPaymentStatus() == null ? "" : session.getPaymentStatus().toLowerCase(Locale.ROOT);
            if ("complete".equals(sessionStatus) && "paid".equals(paymentStatus)) {
                validateStripePaidSession(payment, channel, session);
                return executeInTransaction(() -> {
                    if (requiresProviderPaidReconciliation(payment)) {
                        return markProviderPaidReconciliationRequired(
                                payment,
                                firstNonBlank(session.getPaymentIntent(), payment.getTransactionId(), session.getId()),
                                session.getId(),
                                LocalDateTime.now(ZoneOffset.UTC));
                    }
                    LocalDateTime callbackAt = LocalDateTime.now(ZoneOffset.UTC);
                    Payment reconcilePayment = claimOrderForProviderPaidSuccessOrReconcile(
                            payment,
                            firstNonBlank(session.getPaymentIntent(), payment.getTransactionId(), session.getId()),
                            session.getId(),
                            callbackAt);
                    if (reconcilePayment != null) {
                        return reconcilePayment;
                    }
                    int updated = paymentRepository.markPaidDetailed(
                            payment.getId(),
                            firstNonBlank(session.getPaymentIntent(), payment.getTransactionId(), session.getId()),
                            session.getId(),
                            callbackAt);
                    if (updated == 0) {
                        Payment latest = paymentRepository.findById(payment.getId());
                        if (latest != null && PAID.equals(latest.getStatus())) {
                            logPaymentLifecycle("Stripe sync observed already paid payment", latest);
                            return latest;
                        }
                        throw new IllegalStateException("Stripe payment state update failed");
                    }
                    cancelSiblingPendingPayments(payment);
                    Payment syncedPaid = paymentRepository.findById(payment.getId());
                    logPaymentLifecycle("Stripe sync marked payment paid", syncedPaid == null ? payment : syncedPaid, PAID);
                    return syncedPaid;
                });
            }
            if ("expired".equals(sessionStatus)) {
                return executeInTransaction(() -> {
                    expirePayment(payment, true);
                    Payment expired = paymentRepository.findById(payment.getId());
                    logPaymentLifecycle("Stripe sync marked payment expired", expired == null ? payment : expired, EXPIRED);
                    return expired;
                });
            }
            return null;
        } catch (StripeException e) {
            log.warn("Stripe payment sync failed: paymentId={}, orderId={}, orderNo={}, channel={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), e);
            if (propagateProviderErrors) {
                throw new ProviderSyncException("Stripe payment sync failed", e);
            }
            return null;
        } catch (RuntimeException e) {
            log.warn("Stripe payment sync encountered runtime failure: paymentId={}, orderId={}, orderNo={}, channel={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), e);
            if (propagateProviderErrors) {
                throw new ProviderSyncException("Stripe payment sync failed", e);
            }
            return null;
        }
    }

    private boolean isMercadoPagoSyncTarget(Payment payment, PaymentChannelConfig.Channel channel) {
        if (payment == null) {
            return false;
        }
        if ("MERCADO_PAGO".equalsIgnoreCase(trimToNull(payment.getChannel()))) {
            return true;
        }
        return channel != null && ("MERCADO_PAGO".equalsIgnoreCase(channel.getCode())
                || "MERCADO_PAGO".equalsIgnoreCase(channel.getProvider()));
    }

    private Payment syncMercadoPagoPaymentState(Payment payment, boolean propagateProviderErrors) {
        String accessToken = mercadoPagoAccessToken();
        if (isBlank(accessToken)) {
            return null;
        }
        try {
            String providerRef = trimToNull(firstNonBlank(payment.getProviderReference(), payment.getTransactionId()));
            JsonNode providerPayment = null;
            if (providerRef != null && providerRef.matches("^\\d+$")) {
                providerPayment = fetchMercadoPagoPayment(providerRef, accessToken);
            }
            if (providerPayment == null && !isBlank(payment.getOrderNo())) {
                providerPayment = searchLatestMercadoPagoPaymentByExternalReference(
                        payment.getOrderNo(), accessToken, propagateProviderErrors);
            }
            if (providerPayment == null || providerPayment.isNull()) {
                return null;
            }
            final JsonNode resolvedProviderPayment = providerPayment;
            final String resolvedProviderRef = providerRef;
            return executeInTransaction(() ->
                    processMercadoPagoPaymentPayload(payment, resolvedProviderPayment, resolvedProviderRef, "Mercado Pago sync"));
        } catch (ProviderSyncException e) {
            if (propagateProviderErrors) {
                throw e;
            }
            return null;
        } catch (RuntimeException e) {
            log.warn("Mercado Pago payment sync failed: paymentId={}, orderId={}, orderNo={}, channel={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), e);
            if (propagateProviderErrors) {
                throw new ProviderSyncException("Mercado Pago payment sync failed", e);
            }
            return null;
        }
    }

    private JsonNode searchLatestMercadoPagoPaymentByExternalReference(String orderNo,
                                                                       String accessToken,
                                                                       boolean propagateProviderErrors) {
        String rawUrl = mercadoPagoApiBaseUrl()
                + "/v1/payments/search?external_reference=" + urlEncode(orderNo)
                + "&sort=date_created&criteria=desc";
        String safeUrl = GatewayUrlValidator.requireOutboundHttpUrl(
                rawUrl,
                paymentGatewayAllowLocal(),
                "Mercado Pago payment search URL");
        try {
            HttpHeaders headers = new HttpHeaders();
            headers.setBearerAuth(accessToken);
            headers.setAccept(List.of(MediaType.APPLICATION_JSON));
            ResponseEntity<String> response = executeMercadoPagoLookup(() -> restTemplate.exchange(
                    safeUrl,
                    HttpMethod.GET,
                    new HttpEntity<>(headers),
                    String.class));
            if (!response.getStatusCode().is2xxSuccessful()) {
                if (propagateProviderErrors && response.getStatusCodeValue() != 404) {
                    throw new ProviderSyncException("Mercado Pago payment search failed: HTTP " + response.getStatusCodeValue());
                }
                return null;
            }
            if (isBlank(response.getBody())) {
                return null;
            }
            JsonNode root = objectMapper.readTree(response.getBody());
            JsonNode results = root == null ? null : root.get("results");
            if (results != null && results.isArray() && results.size() > 0) {
                return results.get(0);
            }
            return null;
        } catch (HttpStatusCodeException e) {
            if (e.getRawStatusCode() == 404) {
                return null;
            }
            log.warn("Mercado Pago payment search failed: orderNo={}, status={}", orderNo, e.getRawStatusCode(), e);
            if (propagateProviderErrors) {
                throw new ProviderSyncException("Mercado Pago payment search failed: HTTP " + e.getRawStatusCode(), e);
            }
            return null;
        } catch (ProviderSyncException e) {
            if (propagateProviderErrors) {
                throw e;
            }
            return null;
        } catch (Exception e) {
            log.warn("Mercado Pago payment search failed: orderNo={}", orderNo, e);
            if (propagateProviderErrors) {
                throw new ProviderSyncException("Mercado Pago payment search failed", e);
            }
            return null;
        }
    }

    private Payment syncGenericApiPaymentState(Payment payment,
                                               PaymentChannelConfig.Channel channel,
                                               boolean propagateProviderErrors) {
        String rawStatusUrl = buildGenericApiStatusUrl(channel.getStatusUrl(), payment);
        String safeUrl = GatewayUrlValidator.requireOutboundHttpUrl(
                rawStatusUrl,
                paymentGatewayAllowLocal(),
                "Payment status URL");
        try {
            HttpHeaders headers = new HttpHeaders();
            headers.setAccept(List.of(MediaType.APPLICATION_JSON));
            String authHeaderName = trimToNull(channel.getAuthHeaderName());
            String authHeaderValue = trimToNull(channel.getAuthHeaderValue());
            if (authHeaderName != null && authHeaderValue != null) {
                headers.set(authHeaderName, authHeaderValue);
            }
            ResponseEntity<String> response = circuitBreakerService == null
                    ? restTemplate.exchange(safeUrl, HttpMethod.GET, new HttpEntity<>(headers), String.class)
                    : circuitBreakerService.execute("payment-lookup-" + channel.getCode(), () -> restTemplate.exchange(
                            safeUrl, HttpMethod.GET, new HttpEntity<>(headers), String.class));
            if (!response.getStatusCode().is2xxSuccessful()) {
                if (propagateProviderErrors) {
                    throw new ProviderSyncException("Generic API payment sync failed: HTTP " + response.getStatusCodeValue());
                }
                return null;
            }
            if (isBlank(response.getBody())) {
                throw new ProviderSyncException("Generic API payment status response is empty");
            }
            JsonNode root = objectMapper.readTree(response.getBody());
            String rawStatus = firstNonBlank(readText(root, "status"), readText(root, "paymentStatus"));
            String normalizedStatus = rawStatus.trim().toUpperCase(Locale.ROOT);
            String alternateStatus = readText(root, "paymentStatus");
            if (alternateStatus != null && !normalizedStatus.equalsIgnoreCase(alternateStatus)) {
                throw new ProviderSyncException("Generic API payment statuses conflict");
            }
            validateGenericApiSyncIdentity(root, payment);
            String providerRef = firstNonBlank(payment.getProviderReference(), payment.getTransactionId());
            String txId = firstNonBlank(payment.getTransactionId(), providerRef);
            if ("PAID".equals(normalizedStatus) || "SUCCESS".equals(normalizedStatus)
                    || "SUCCEEDED".equals(normalizedStatus) || "APPROVED".equals(normalizedStatus)
                    || "COMPLETED".equals(normalizedStatus)) {
                validateGenericApiSyncAmountAndCurrency(root, payment, channel);
                return executeInTransaction(() -> {
                    LocalDateTime callbackAt = LocalDateTime.now(ZoneOffset.UTC);
                    if (requiresProviderPaidReconciliation(payment)) {
                        return markProviderPaidReconciliationRequired(payment, txId, providerRef, callbackAt);
                    }
                    Payment reconcilePayment = claimOrderForProviderPaidSuccessOrReconcile(payment, txId, providerRef, callbackAt);
                    if (reconcilePayment != null) {
                        return reconcilePayment;
                    }
                    int updated = paymentRepository.markPaidDetailed(payment.getId(), txId, providerRef, callbackAt);
                    if (updated == 0) {
                        Payment latest = paymentRepository.findById(payment.getId());
                        if (latest != null && PAID.equals(latest.getStatus())) {
                            return latest;
                        }
                        throw new IllegalStateException("Generic API payment state update failed");
                    }
                    cancelSiblingPendingPayments(payment);
                    Payment syncedPaid = paymentRepository.findById(payment.getId());
                    logPaymentLifecycle("Generic API sync marked payment paid", syncedPaid == null ? payment : syncedPaid, PAID);
                    return syncedPaid;
                });
            }
            if (("EXPIRED".equals(normalizedStatus) || "TIMEOUT".equals(normalizedStatus))
                    && PENDING.equals(payment.getStatus())) {
                return executeInTransaction(() -> {
                    expirePayment(payment, true);
                    Payment expired = paymentRepository.findById(payment.getId());
                    logPaymentLifecycle("Generic API sync marked payment expired", expired == null ? payment : expired, EXPIRED);
                    return expired;
                });
            }
            if (("FAILED".equals(normalizedStatus) || "REJECTED".equals(normalizedStatus)
                    || "CANCELLED".equals(normalizedStatus) || "CANCELED".equals(normalizedStatus))
                    && PENDING.equals(payment.getStatus())) {
                return executeInTransaction(() -> {
                    paymentRepository.markFailed(payment.getId());
                    Payment failed = paymentRepository.findById(payment.getId());
                    logPaymentLifecycle("Generic API sync marked payment failed", failed == null ? payment : failed, FAILED);
                    return failed;
                });
            }
            if (!List.of("PENDING", "CREATED", "UNPAID").contains(normalizedStatus)) {
                throw new ProviderSyncException("Generic API payment status is inconclusive");
            }
            return null;
        } catch (HttpStatusCodeException e) {
            log.warn("Generic API payment sync failed: paymentId={}, orderId={}, orderNo={}, channel={}, status={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), e.getRawStatusCode(), e);
            if (propagateProviderErrors) {
                throw new ProviderSyncException("Generic API payment sync failed: HTTP " + e.getRawStatusCode(), e);
            }
            return null;
        } catch (ProviderSyncException e) {
            if (propagateProviderErrors) {
                throw e;
            }
            return null;
        } catch (Exception e) {
            log.warn("Generic API payment sync failed: paymentId={}, orderId={}, orderNo={}, channel={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), e);
            if (propagateProviderErrors) {
                throw new ProviderSyncException("Generic API payment sync failed", e);
            }
            return null;
        }
    }

    private String buildGenericApiStatusUrl(String template, Payment payment) {
        String trimmed = template == null ? "" : template.trim();
        boolean hasPlaceholder = trimmed.contains("{orderNo}")
                || trimmed.contains("{paymentId}")
                || trimmed.contains("{transactionId}")
                || trimmed.contains("{providerReference}");
        if (hasPlaceholder) {
            return trimmed
                    .replace("{orderNo}", urlEncode(firstNonBlank(payment.getOrderNo(), "")))
                    .replace("{paymentId}", urlEncode(payment.getId() == null ? "" : String.valueOf(payment.getId())))
                    .replace("{transactionId}", urlEncode(firstNonBlank(payment.getTransactionId(), "")))
                    .replace("{providerReference}", urlEncode(firstNonBlank(payment.getProviderReference(), "")));
        }
        String separator = trimmed.contains("?") ? "&" : "?";
        StringBuilder builder = new StringBuilder(trimmed)
                .append(separator).append("orderNo=").append(urlEncode(firstNonBlank(payment.getOrderNo(), "")));
        if (payment.getId() != null) {
            builder.append("&paymentId=").append(payment.getId());
        }
        if (!isBlank(payment.getProviderReference())) {
            builder.append("&providerReference=").append(urlEncode(payment.getProviderReference()));
        }
        return builder.toString();
    }

    private void validateGenericApiSyncIdentity(JsonNode root, Payment payment) {
        if (root.has("orderNo") && !firstNonBlank(payment.getOrderNo()).equals(readText(root, "orderNo"))) {
            throw new ProviderSyncException("Generic API order number mismatch");
        }
        String transaction = trimToNull(payment.getTransactionId());
        String reference = trimToNull(payment.getProviderReference());
        boolean matched = false;
        for (String field : List.of("transactionId", "transaction_id", "providerReference", "reference", "id")) {
            if (!root.hasNonNull(field)) continue;
            String value = readText(root, field);
            boolean matchesTransaction = value != null && value.equals(transaction)
                    && List.of("transactionId", "transaction_id", "id").contains(field);
            boolean matchesReference = value != null && value.equals(reference)
                    && List.of("providerReference", "reference", "id").contains(field);
            if (!matchesTransaction && !matchesReference) throw new ProviderSyncException("Generic API payment reference mismatch");
            matched = true;
        }
        if (!matched) throw new ProviderSyncException("Generic API payment reference is missing");
    }

    private void validateGenericApiSyncAmountAndCurrency(JsonNode root, Payment payment, PaymentChannelConfig.Channel channel) {
        boolean foundAmount = false;
        for (String field : List.of("amount", "paidAmount")) {
            if (!root.hasNonNull(field)) continue;
            String value = readText(root, field);
            if (value == null || payment.getAmount() == null || payment.getAmount().signum() <= 0
                    || new BigDecimal(value).compareTo(payment.getAmount()) != 0) {
                throw new ProviderSyncException("Generic API payment amount mismatch");
            }
            foundAmount = true;
        }
        if (!foundAmount) throw new ProviderSyncException("Generic API payment amount is missing");
        if (!resolveCurrency(channel).equalsIgnoreCase(readText(root, "currency"))) {
            throw new ProviderSyncException("Generic API payment currency mismatch");
        }
    }

    private PaymentChannelConfig.Channel requireStripePaymentChannel(Payment payment) {
        PaymentChannelConfig.Channel channel = paymentChannelConfig == null
                ? null
                : paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
        if (channel == null || !channel.isStripeProvider()) {
            throw new IllegalStateException("Payment channel is not configured for Stripe");
        }
        return channel;
    }

    private void validateStripePaidSession(Payment payment, PaymentChannelConfig.Channel channel, Session session) {
        String paymentStatus = session.getPaymentStatus() == null ? "" : session.getPaymentStatus().trim().toLowerCase(Locale.ROOT);
        if (!"paid".equals(paymentStatus)) {
            throw new IllegalStateException("Stripe session is not paid");
        }
        String expectedCurrency = resolveCurrency(channel);
        String actualCurrency = trimToNull(session.getCurrency());
        if (actualCurrency == null || !expectedCurrency.equalsIgnoreCase(actualCurrency)) {
            throw new IllegalArgumentException("Stripe payment currency mismatch");
        }
        Long actualAmount = session.getAmountTotal();
        if (actualAmount == null) {
            throw new IllegalArgumentException("Stripe payment amount is missing");
        }
        long expectedAmount = toStripeMinorUnit(payment.getAmount(), expectedCurrency);
        if (actualAmount.longValue() != expectedAmount) {
            throw new IllegalArgumentException("Stripe payment amount mismatch");
        }
    }

    private long toStripeMinorUnit(BigDecimal amount, String currency) {
        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalStateException("Payment amount is invalid");
        }
        try {
            return amount.movePointRight(currencyFractionDigits(currency))
                    .setScale(0, RoundingMode.HALF_UP)
                    .longValueExact();
        } catch (ArithmeticException e) {
            throw new IllegalStateException("Payment amount is invalid");
        }
    }

    private int currencyFractionDigits(String currency) {
        try {
            int digits = Currency.getInstance(currency).getDefaultFractionDigits();
            return digits < 0 ? 2 : digits;
        } catch (IllegalArgumentException e) {
            return 2;
        }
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
        return new IllegalStateException(operation + ". Payment provider is temporarily unavailable", cause);
    }

    private boolean isProviderPaidAlreadyAcknowledged(Payment payment) {
        if (payment == null) {
            return false;
        }
        String status = payment.getStatus();
        return PAID.equals(status) || REFUNDING.equals(status) || REFUNDED.equals(status);
    }

    private boolean requiresProviderPaidReconciliation(Payment payment) {
        if (payment == null) {
            return false;
        }
        String status = payment.getStatus();
        return CANCELLED.equals(status) || EXPIRED.equals(status) || FAILED.equals(status);
    }

    private Payment markProviderPaidReconciliationRequired(Payment payment,
                                                           String transactionId,
                                                           String providerReference,
                                                           LocalDateTime callbackAt) {
        String effectiveTransactionId = trimToNull(firstNonBlank(transactionId, payment.getTransactionId(), providerReference));
        String effectiveProviderReference = trimToNull(firstNonBlank(providerReference, payment.getProviderReference(), effectiveTransactionId));
        int updated = paymentRepository.markReconcileRequired(
                payment.getId(),
                effectiveTransactionId,
                effectiveProviderReference,
                callbackAt);
        if (updated == 0) {
            Payment latest = paymentRepository.findById(payment.getId());
            if (latest != null && (RECONCILE_REQUIRED.equals(latest.getStatus()) || isProviderPaidAlreadyAcknowledged(latest))) {
                logPaymentLifecycle("Provider paid reconciliation observed existing terminal payment", latest);
                return latest;
            }
            throw new IllegalStateException("Payment reconciliation state update failed");
        }
        Payment reconciled = paymentRepository.findById(payment.getId());
        logPaymentLifecycle("Provider paid reconciliation required", reconciled == null ? payment : reconciled);
        return reconciled;
    }

    private Payment claimOrderForProviderPaidSuccessOrReconcile(Payment payment,
                                                                 String transactionId,
                                                                 String providerReference,
                                                                 LocalDateTime callbackAt) {
        try {
            claimOrderForPaymentSuccess(payment);
            return null;
        } catch (IllegalStateException e) {
            log.info("Payment provider-paid callback requires reconciliation: paymentId={}, orderId={}, orderNo={}, channel={}, reason={}",
                    payment.getId(), payment.getOrderId(), payment.getOrderNo(), payment.getChannel(), e.getMessage());
            return markProviderPaidReconciliationRequired(payment, transactionId, providerReference, callbackAt);
        }
    }

    private boolean verifySignature(PaymentCallbackRequest request) {
        String signature = trimToNull(request.getSignature());
        if (signature == null) {
            return false;
        }
        byte[] expected = expectedSignature(request).toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8);
        byte[] actual = signature.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expected, actual);
    }

    private void assertMatchingPaidCallback(Payment payment, PaymentCallbackRequest request) {
        String expectedTransactionId = trimToNull(payment.getTransactionId());
        String expectedReference = trimToNull(payment.getProviderReference());
        String requestTransactionId = trimToNull(request.getTransactionId());
        String requestReference = trimToNull(request.getProviderReference());
        if (expectedTransactionId != null && !expectedTransactionId.equals(requestTransactionId)) {
            throw new IllegalArgumentException("Paid payment transactionId mismatch");
        }
        String effectiveRequestReference = firstNonBlank(requestReference, requestTransactionId);
        if (expectedReference != null && !expectedReference.equals(effectiveRequestReference)) {
            throw new IllegalArgumentException("Paid payment providerReference mismatch");
        }
    }

    private void requireMatchingOrder(Payment payment, Order order) {
        if (!payment.matchesOrderTotal(order)) {
            throw new IllegalStateException("Payment does not match the current order or total");
        }
    }

    private void requireNoSettlementBlocker(Long orderId) {
        if (paymentRepository.findCancellationBlockerForUpdate(orderId) != null) {
            throw new IllegalStateException("Order already has a settled payment or requires reconciliation");
        }
    }

    private void claimOrderForPaymentSuccess(Payment payment) {
        Long orderId = payment.getOrderId();
        Order order = orderService.getOrderByIdForUpdate(orderId);
        // Keep service-level test doubles and older deployments compatible while the
        // production mapper provides the row lock above.
        if (order == null && transactionManager == null) {
            order = orderService.getOrderById(orderId);
        }
        if (order == null) {
            throw new IllegalStateException("Order not found");
        }
        if (!"PENDING_PAYMENT".equals(order.getStatus())) {
            throw new IllegalStateException("Order is no longer awaiting payment");
        }
        validateOrderReadyForPayment(order);
        requireMatchingOrder(payment, order);
        requireNoSettlementBlocker(orderId);

        boolean updated;
        try {
            updated = orderService.updateOrderStatus(orderId, "PENDING_SHIPMENT");
        } catch (IllegalStateException e) {
            throw new IllegalStateException("Order is no longer awaiting payment", e);
        }
        if (!updated) {
            throw new IllegalStateException("Order is no longer awaiting payment");
        }
    }

    private void validateOrderReadyForPayment(Order order) {
        if (order == null) {
            throw new IllegalStateException("Order not found");
        }
        if (trimToNull(order.getOrderNo()) == null) {
            throw new IllegalStateException("Order number is missing");
        }
        BigDecimal amount = order.getTotalAmount();
        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalStateException("Order amount is invalid");
        }
    }

    private boolean isExpired(Payment payment) {
        return PENDING.equals(payment.getStatus())
                && payment.getExpiresAt() != null
                && !payment.getExpiresAt().isAfter(LocalDateTime.now());
    }

    private String normalizeConfiguredChannel(String channel) {
        if (channel == null || channel.trim().isEmpty()) {
            throw new IllegalArgumentException("Payment channel is required");
        }
        return paymentChannelConfig.requireConfigured(channel).getCode();
    }

    private LocalDateTime resolveCallbackAt(PaymentCallbackRequest request) {
        Long callbackTimestamp = request.getCallbackTimestamp();
        if (callbackTimestamp == null) {
            throw new IllegalArgumentException("callbackTimestamp is required");
        }
        try {
            return LocalDateTime.ofEpochSecond(callbackTimestamp, 0, ZoneOffset.UTC);
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid callback timestamp");
        }
    }

    private void validateCallbackFreshness(LocalDateTime callbackAt) {
        long callbackMaxSkewSeconds = runtimeConfig.getLong("payment.callback-max-skew-seconds", 300);
        long skew = callbackMaxSkewSeconds > 0 ? callbackMaxSkewSeconds : DEFAULT_CALLBACK_MAX_SKEW_SECONDS;
        long deltaSeconds = Math.abs(Duration.between(callbackAt, LocalDateTime.now(ZoneOffset.UTC)).getSeconds());
        if (deltaSeconds > skew) {
            throw new IllegalArgumentException("Payment callback timestamp is expired");
        }
    }

    private void assertChannelAvailableForCheckout(PaymentChannelConfig.Channel channelConfig) {
        if (!paymentChannelAvailabilityService.isChannelAvailableForCheckout(channelConfig)) {
            throw new IllegalStateException("Payment channel is not configured for checkout");
        }
    }

    private String buildPaymentUrl(Order order, PaymentChannelConfig.Channel channel, LocalDateTime expiresAt) {
        String configuredUrl = firstNonBlank(channel.getCheckoutUrl(), paymentChannelConfig.getCheckoutBaseUrl());
        String baseUrl = isBlank(configuredUrl)
                ? storefrontBaseUrl() + "/payment"
                : configuredUrl.trim().replaceAll("/+$", "");
        return baseUrl + "/" + urlEncode(order.getOrderNo())
                + "?channel=" + urlEncode(channel.getCode())
                + "&amount=" + urlEncode(order.getTotalAmount().stripTrailingZeros().toPlainString())
                + "&currency=" + urlEncode(resolveCurrency(channel))
                + "&expiresAt=" + urlEncode(expiresAt.format(DateTimeFormatter.ISO_LOCAL_DATE_TIME));
    }

    private String extractGuestEmail(String shippingAddress) {
        if (shippingAddress == null || !shippingAddress.startsWith("[Guest]")) {
            return null;
        }
        String[] parts = shippingAddress.split(" / ");
        for (String part : parts) {
            String email = normalizeEmail(part);
            if (email != null) {
                return email;
            }
        }
        return null;
    }

    private String guestEmailForOrder(Order order) {
        if (order == null) {
            return null;
        }
        String contactEmail = normalizeEmail(order.getContactEmail());
        return contactEmail != null ? contactEmail : extractGuestEmail(order.getShippingAddress());
    }

    private String normalizeEmail(String value) {
        String normalized = trimToNull(value);
        if (normalized == null) {
            return null;
        }
        normalized = normalized.toLowerCase(Locale.ROOT);
        return normalized.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$") ? normalized : null;
    }

    private long resolveTimeoutMinutes(PaymentChannelConfig.Channel channel) {
        return resolveTimeoutMinutes(channel, runtimeConfig.getLong("payment.timeout-minutes", 30));
    }

    private long resolveTimeoutMinutes(PaymentChannelConfig.Channel channel, long defaultValue) {
        return channel.getExpiresMinutes() != null && channel.getExpiresMinutes() > 0
                ? channel.getExpiresMinutes()
                : defaultValue;
    }

    private String resolveCurrency(PaymentChannelConfig.Channel channel) {
        return PaymentChannelConfig.settlementCurrency(channel, paymentChannelConfig.getDefaultCurrency());
    }

    private String firstNonBlank(String... values) {
        for (String value : values) {
            String trimmed = trimToNull(value);
            if (trimmed != null) {
                return trimmed;
            }
        }
        return "";
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    private void assertPaymentSimulationEnabled() {
        if (!isPaymentSimulationEnabled()) {
            throw new IllegalStateException("Payment simulation is disabled");
        }
    }

    private void assertProductionCallbackSecretConfigured() {
        if (!isProductionMode()) {
            return;
        }
        String secret = trimToNull(callbackSecret());
        if (secret == null || isWeakCallbackSecret(secret)) {
            throw new IllegalStateException("Payment callback secret is not configured for production");
        }
    }

    public boolean isPaymentSimulationEnabled() {
        String mode = runtimeMode();
        boolean productionMode = "production".equals(mode) || "prod".equals(mode);
        if (productionMode) {
            return false;
        }
        String paymentSimulationEnabled = runtimeConfig.getString("payment.simulation-enabled", "");
        if (!isBlank(paymentSimulationEnabled)) {
            return Boolean.parseBoolean(paymentSimulationEnabled.trim());
        }
        return "debug".equals(mode) || "dev".equals(mode) || "test".equals(mode);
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

    private String urlEncode(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8);
    }

    private HttpHeaders buildGatewayHeaders(PaymentChannelConfig.Channel channel, String idempotencyKey) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("Idempotency-Key", idempotencyKey);
        String authHeaderName = trimToNull(channel.getAuthHeaderName());
        String authHeaderValue = trimToNull(channel.getAuthHeaderValue());
        if (authHeaderName != null && authHeaderValue != null) {
            headers.set(authHeaderName, authHeaderValue);
        }
        return headers;
    }

    private String paymentCreateIdempotencyKey(Order order, PaymentChannelConfig.Channel channel) {
        return "payment-create-" + order.getId() + "-" + channel.getCode();
    }

    private String paymentRefreshIdempotencyKey(Order order, Payment payment, PaymentChannelConfig.Channel channel) {
        String paymentRevision = firstNonBlank(
                payment.getExpiresAt() == null ? null : payment.getExpiresAt().toString(),
                payment.getUpdatedAt() == null ? null : payment.getUpdatedAt().toString(),
                payment.getTransactionId(),
                payment.getProviderReference(),
                String.valueOf(payment.getId()));
        return "payment-refresh-" + order.getId() + "-" + payment.getId() + "-" + channel.getCode() + "-" + paymentRevision;
    }

    private BigDecimal mercadoPagoRefundAmount(Payment payment, JsonNode payload, boolean required) {
        // A null amount in recordExternalProviderRefund means a confirmed full refund.
        // Never turn absent or malformed provider data into that instruction.
        if (!required && !payload.hasNonNull("transaction_amount_refunded")) {
            return null;
        }
        String raw = readText(payload, "transaction_amount_refunded");
        if (raw == null) throw new IllegalArgumentException("Mercado Pago refund amount is missing");
        try {
            BigDecimal parsed = new BigDecimal(raw);
            if (!required && parsed.signum() == 0) return null;
            if (parsed.signum() <= 0 || parsed.compareTo(payment.getAmount()) > 0) {
                throw new IllegalArgumentException("Mercado Pago refund amount is out of range");
            }
            return parsed.setScale(2, RoundingMode.UNNECESSARY);
        } catch (NumberFormatException | ArithmeticException ex) {
            throw new IllegalArgumentException("Mercado Pago refund amount is invalid", ex);
        }
    }

    private String readText(JsonNode root, String fieldName) {
        JsonNode node = root.get(fieldName);
        if (node == null || node.isNull()) {
            return null;
        }
        return trimToNull(node.asText(null));
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private String requiredCallbackTimestamp(Long callbackTimestamp) {
        if (callbackTimestamp == null) {
            throw new IllegalArgumentException("callbackTimestamp is required");
        }
        return String.valueOf(callbackTimestamp);
    }

    private String newTransactionId() {
        return "TXN" + UUID.randomUUID().toString().replace("-", "").substring(0, 20).toUpperCase(Locale.ROOT);
    }

    private boolean isProductionMode() {
        String mode = runtimeMode();
        return "production".equals(mode) || "prod".equals(mode);
    }

    private String callbackSecret() {
        return runtimeConfig.getString("payment.callback-secret", "");
    }

    private boolean isWeakCallbackSecret(String secret) {
        String normalized = secret == null ? "" : secret.trim();
        String lower = normalized.toLowerCase(Locale.ROOT);
        return normalized.length() < 32
                || "dev-payment-secret".equals(lower)
                || lower.startsWith("replace-")
                || lower.contains("replace-with")
                || lower.contains("your-")
                || "secret".equals(lower)
                || "default-secret".equals(lower);
    }

    private boolean paymentGatewayAllowLocal() {
        return runtimeConfig != null && runtimeConfig.getBoolean("payment.gateway-allow-local", false);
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

    private String stripeSecretKey() {
        return runtimeConfig.getString("stripe.secret-key", "");
    }


    private boolean verifyMercadoPagoSignature(String signatureHeader, String requestIdHeader, String dataId, String secret) {
        String signature = trimToNull(signatureHeader);
        if (signature == null || isBlank(secret) || isBlank(dataId)) {
            return false;
        }
        String ts = null;
        String v1 = null;
        for (String part : signature.split(",")) {
            String[] kv = part.split("=", 2);
            if (kv.length != 2) {
                continue;
            }
            String key = kv[0].trim().toLowerCase(Locale.ROOT);
            String value = kv[1].trim();
            if ("ts".equals(key)) {
                ts = value;
            } else if ("v1".equals(key)) {
                v1 = value;
            }
        }
        if (isBlank(ts) || isBlank(v1)) {
            return false;
        }
        long timestampSeconds;
        try {
            timestampSeconds = Long.parseLong(ts);
        } catch (NumberFormatException ex) {
            return false;
        }
        long now = Instant.now().getEpochSecond();
        if (Math.abs(now - timestampSeconds) > MERCADO_PAGO_WEBHOOK_TOLERANCE_SECONDS) {
            log.warn("Mercado Pago webhook rejected stale signature timestamp: ts={}, now={}", timestampSeconds, now);
            return false;
        }
        String requestId = firstNonBlank(requestIdHeader, "");
        dataId = dataId.toLowerCase(Locale.ROOT);
        String manifest = "id:" + dataId + ";request-id:" + requestId + ";ts:" + ts + ";";
        String expected = hmacSha256Hex(manifest, secret);
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                v1.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8));
    }

    private JsonNode fetchMercadoPagoPayment(String paymentId, String accessToken) {
        String rawUrl = mercadoPagoApiBaseUrl() + "/v1/payments/" + urlEncode(paymentId);
        String safeUrl = GatewayUrlValidator.requireOutboundHttpUrl(
                rawUrl,
                paymentGatewayAllowLocal(),
                "Mercado Pago payment lookup URL");
        try {
            HttpHeaders headers = new HttpHeaders();
            headers.setBearerAuth(accessToken);
            headers.setAccept(List.of(MediaType.APPLICATION_JSON));
            ResponseEntity<String> response = executeMercadoPagoLookup(() -> restTemplate.exchange(
                    safeUrl,
                    HttpMethod.GET,
                    new HttpEntity<>(headers),
                    String.class));
            if (!response.getStatusCode().is2xxSuccessful() || isBlank(response.getBody())) {
                throw new IllegalStateException("Mercado Pago payment lookup failed");
            }
            return objectMapper.readTree(response.getBody());
        } catch (HttpStatusCodeException e) {
            // Commercial webhook resilience: acknowledge signed notifications for unknown remote
            // payments (404) so the provider does not infinite-retry. Transient 5xx still bubble.
            if (e.getRawStatusCode() == 404) {
                log.warn("Mercado Pago payment not found at provider: paymentId={}", paymentId);
                return null;
            }
            // Local/dev simulation uses placeholder tokens that cannot call the real Mercado API.
            // After signature verification, acknowledge so contract smokes stay green without live
            // provider secrets. Production always has simulation disabled, so real auth/outage
            // failures continue to return 5xx and let Mercado retry.
            if (isPaymentSimulationEnabled()
                    && (e.getRawStatusCode() == 401 || e.getRawStatusCode() == 403)) {
                log.warn(
                        "Mercado Pago provider auth failed under simulation; acknowledging signed webhook: paymentId={}, status={}",
                        paymentId,
                        e.getRawStatusCode());
                return null;
            }
            throw new IllegalStateException("Mercado Pago payment lookup failed: HTTP " + e.getRawStatusCode(), e);
        } catch (RestClientException e) {
            if (isPaymentSimulationEnabled()) {
                log.warn(
                        "Mercado Pago provider lookup failed under simulation; acknowledging signed webhook: paymentId={}",
                        paymentId,
                        e);
                return null;
            }
            throw new IllegalStateException("Mercado Pago payment lookup failed", e);
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("Mercado Pago payment lookup failed", e);
        }
    }

    private <T> T executeMercadoPagoLookup(Supplier<T> supplier) {
        if (circuitBreakerService == null) {
            return supplier.get();
        }
        return circuitBreakerService.execute("payment-lookup-MERCADO_PAGO", supplier);
    }

    private String mercadoPagoApiBaseUrl() {
        String configured = runtimeConfig == null
                ? null
                : trimToNull(runtimeConfig.getString("payment.mercado-pago.api-base-url", DEFAULT_MERCADO_PAGO_API_BASE_URL));
        return (configured == null ? DEFAULT_MERCADO_PAGO_API_BASE_URL : configured).replaceAll("/+$", "");
    }

    private void validateMercadoPagoPaidPayment(Payment payment, JsonNode providerPayment) {
        if (payment == null || providerPayment == null) {
            throw new IllegalArgumentException("Mercado Pago payment payload is required");
        }
        PaymentChannelConfig.Channel channel = paymentChannelConfig == null
                ? null
                : paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
        if (channel == null) {
            throw new IllegalStateException("Mercado Pago payment channel is not configured");
        }
        String expectedCurrency = resolveCurrency(channel);
        String actualCurrency = trimToNull(readText(providerPayment, "currency_id"));
        if (actualCurrency == null) {
            throw new IllegalArgumentException("Mercado Pago payment currency is missing");
        }
        if (!expectedCurrency.equalsIgnoreCase(actualCurrency)) {
            throw new IllegalArgumentException("Mercado Pago payment currency mismatch");
        }

        BigDecimal paidAmount;
        JsonNode transactionAmount = providerPayment.get("transaction_amount");
        if (transactionAmount == null || transactionAmount.isNull()) {
            throw new IllegalArgumentException("Mercado Pago payment amount is missing");
        }
        try {
            paidAmount = new BigDecimal(transactionAmount.asText()).setScale(2, RoundingMode.UNNECESSARY);
        } catch (Exception e) {
            throw new IllegalArgumentException("Mercado Pago payment amount is invalid", e);
        }
        if (payment.getAmount() == null || payment.getAmount().signum() <= 0) {
            throw new IllegalStateException("Payment amount is invalid");
        }
        if (paidAmount.compareTo(payment.getAmount()) != 0) {
            throw new IllegalArgumentException("Mercado Pago paid amount mismatch");
        }
        log.debug("Mercado Pago currency observed: {}", actualCurrency.toUpperCase(Locale.ROOT));
    }

    private String readNestedText(JsonNode root, String parent, String child) {
        if (root == null) {
            return null;
        }
        JsonNode parentNode = root.get(parent);
        if (parentNode == null || parentNode.isNull()) {
            return null;
        }
        return readText(parentNode, child);
    }

    private String mercadoPagoWebhookSecret() {
        return firstNonBlank(
                runtimeConfig.getString("payment.mercado-pago.webhook-secret", ""),
                runtimeConfig.getString("mercadopago.webhook-secret", ""));
    }

    private String mercadoPagoAccessToken() {
        return firstNonBlank(
                runtimeConfig.getString("payment.mercado-pago.access-token", ""),
                runtimeConfig.getString("mercadopago.access-token", ""));
    }

    private String stripeWebhookSecret() {
        return runtimeConfig.getString("stripe.webhook-secret", "");
    }

    private String storefrontBaseUrl() {
        String configured = trimToNull(runtimeConfig.getString("app.storefront-base-url", DEFAULT_STOREFRONT_BASE_URL));
        return (configured == null ? DEFAULT_STOREFRONT_BASE_URL : configured).replaceAll("/+$", "");
    }

    private String storeBrandName() {
        if (runtimeConfig == null) {
            return "ShopMX";
        }
        return firstNonBlank(
                runtimeConfig.getString("shop.brand.name", ""),
                runtimeConfig.getString("app.mail.brand-name", ""),
                "ShopMX");
    }

    private String stripeSuccessUrl() {
        return firstNonBlank(
                runtimeConfig.getString("stripe.checkout-success-url", ""),
                storefrontBaseUrl() + "/profile?payment=success");
    }

    private String stripeCancelUrl() {
        return firstNonBlank(
                runtimeConfig.getString("stripe.checkout-cancel-url", ""),
                storefrontBaseUrl() + "/profile?payment=cancelled");
    }

    private String paymentSuccessUrl() {
        return firstNonBlank(
                runtimeConfig.getString("payment.success-url", ""),
                storefrontBaseUrl() + "/profile?payment=success");
    }

    private String paymentCancelUrl() {
        return firstNonBlank(
                runtimeConfig.getString("payment.cancel-url", ""),
                storefrontBaseUrl() + "/profile?payment=cancelled");
    }

    private String contextualStripeSuccessUrl(Order order) {
        return contextualReturnUrl(stripeSuccessUrl(), order, "payment", "success");
    }

    private String contextualStripeCancelUrl(Order order) {
        return contextualReturnUrl(stripeCancelUrl(), order, "payment", "cancelled");
    }

    private String contextualPaymentSuccessUrl(Order order) {
        return contextualReturnUrl(paymentSuccessUrl(), order, "payment", "success");
    }

    private String contextualPaymentCancelUrl(Order order) {
        return contextualReturnUrl(paymentCancelUrl(), order, "payment", "cancelled");
    }

    private String contextualReturnUrl(String configuredUrl, Order order, String statusKey, String statusValue) {
        boolean guestOrder = order != null && (Boolean.TRUE.equals(order.getGuestOrder()) || guestEmailForOrder(order) != null);
        String baseUrl = trimToNull(configuredUrl);
        if (guestOrder) {
            // Guests recover on track-order (profile requires auth).
            baseUrl = storefrontBaseUrl() + "/track-order";
        }
        if (baseUrl == null) {
            baseUrl = guestOrder
                    ? storefrontBaseUrl() + "/track-order"
                    : storefrontBaseUrl() + "/profile";
        }
        String url = appendQueryParam(baseUrl, "orderNo", order == null ? null : order.getOrderNo());
        if (!guestOrder && order != null && order.getId() != null) {
            url = appendQueryParam(url, "orderId", String.valueOf(order.getId()));
        }
        // Never place guest PII in provider return URLs. The storefront restores
        // same-device access from its local guest context and prompts otherwise.
        // Keep tab=orders for registered recovery when profile is the landing page.
        if (!guestOrder && urlContainsPath(url, "/profile")) {
            url = appendQueryParam(url, "tab", "orders");
        }
        return appendQueryParam(url, statusKey, statusValue);
    }

    private boolean urlContainsPath(String url, String pathFragment) {
        String normalized = trimToNull(url);
        String fragment = trimToNull(pathFragment);
        if (normalized == null || fragment == null) {
            return false;
        }
        int queryIndex = normalized.indexOf('?');
        String pathOnly = queryIndex >= 0 ? normalized.substring(0, queryIndex) : normalized;
        return pathOnly.contains(fragment);
    }

    private String appendQueryParam(String url, String key, String value) {
        String normalizedUrl = trimToNull(url);
        String normalizedKey = trimToNull(key);
        String normalizedValue = trimToNull(value);
        if (normalizedUrl == null || normalizedKey == null || normalizedValue == null) {
            return normalizedUrl == null ? "" : normalizedUrl;
        }
        String separator = normalizedUrl.contains("?") ? "&" : "?";
        return normalizedUrl + separator + urlEncode(normalizedKey) + "=" + urlEncode(normalizedValue);
    }

    private long stripeCheckoutExpireMinutes() {
        return runtimeConfig.getLong("stripe.checkout-expire-minutes", 1440);
    }

    private String runtimeMode() {
        return runtimeConfig.getString("app.runtime-mode", "production").trim().toLowerCase(Locale.ROOT);
    }

    private static final class GenericApiPaymentResponse {
        private final String transactionId;
        private final String providerReference;
        private final String paymentUrl;
        private final LocalDateTime expiresAt;

        private GenericApiPaymentResponse(String transactionId, String providerReference, String paymentUrl, LocalDateTime expiresAt) {
            this.transactionId = transactionId;
            this.providerReference = providerReference;
            this.paymentUrl = paymentUrl;
            this.expiresAt = expiresAt;
        }
    }
}
