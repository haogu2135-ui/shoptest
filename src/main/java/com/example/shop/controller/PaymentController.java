package com.example.shop.controller;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.GuestOrderAccessRequest;
import com.example.shop.dto.PaymentCallbackRequest;
import com.example.shop.dto.PaymentChannelResponse;
import com.example.shop.dto.PaymentCreateRequest;
import com.example.shop.dto.PaymentCustomerResponse;
import com.example.shop.dto.PaymentResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.ClientIpResolver;
import com.example.shop.service.GuestAccessRateLimitService;
import com.example.shop.service.GuestAccessTokenService;
import com.example.shop.service.IpBlacklistService;
import com.example.shop.module.order.OrderModule;
import com.example.shop.service.PaymentChannelRecommendationService;
import com.example.shop.module.payment.PaymentModule;
import com.example.shop.service.PaymentWebhookEvidenceService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import javax.validation.Valid;
import javax.servlet.http.HttpServletRequest;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@RestController
@RequestMapping({"/payments", "/payment"})
@RequiredArgsConstructor
public class PaymentController {
    private final PaymentModule paymentService;
    private final PaymentWebhookEvidenceService webhookEvidenceService;
    private final OrderModule orderService;
    private final SecurityAuditLogService auditLogService;
    private final PaymentChannelConfig paymentChannelConfig;
    private final PaymentChannelRecommendationService paymentChannelRecommendationService;
    private final IpBlacklistService ipBlacklistService;
    private final AdminRoleService adminRoleService;
    @Autowired
    private GuestAccessRateLimitService guestAccessRateLimitService;
    @Autowired(required = false)
    private GuestAccessTokenService guestAccessTokenService;
    @Autowired(required = false)
    private RuntimeConfigService runtimeConfigService;
    @Autowired(required = false)
    private ClientIpResolver clientIpResolver;

    @GetMapping("/channels")
    public List<PaymentChannelResponse> channels(HttpServletRequest request) {
        List<PaymentChannelConfig.Channel> enabledChannels = paymentChannelConfig.enabledChannels();
        if (enabledChannels.isEmpty()) {
            return List.of();
        }
        List<PaymentChannelConfig.Channel> channels = new ArrayList<>(enabledChannels.size());
        for (PaymentChannelConfig.Channel channel : enabledChannels) {
            if (paymentService.isChannelAvailableForCheckout(channel)) {
                channels.add(channel);
            }
        }
        return paymentChannelRecommendationService.buildChannelResponses(channels, request);
    }

    @GetMapping({"", "/"})
    public Map<String, Object> paymentInfo(HttpServletRequest request) {
        return Map.of(
                "status", "available",
                "channels", channels(request),
                "endpoints", Map.of(
                        "create", "/payments",
                        "channels", "/payments/channels",
                        "order", "/payments/order/{orderId}",
                        "syncOrder", "/payments/order/{orderId}/sync",
                        "syncGuestOrder", "/payments/guest/order/{orderId}/sync"));
    }

    @PostMapping
    public ResponseEntity<?> createPayment(@Valid @RequestBody(required = false) PaymentCreateRequest request, Authentication authentication, HttpServletRequest httpRequest) {
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment request is required");
        }
        try {
            requireSecurePaymentTransport(httpRequest);
            assertGuestAccessAllowed("payment-create", request.getOrderNo(), request.getGuestEmail(), httpRequest);
            assertCanCreatePayment(request, authentication, httpRequest);
            Payment payment = paymentService.createPayment(request);
            auditLogService.record("PAYMENT_CREATE", "SUCCESS", authentication, "PAYMENT", payment.getId(), httpRequest,
                    "Payment created",
                    "orderId=" + request.getOrderId() + ",channel=" + payment.getChannel() + ",amount=" + payment.getAmount());
            return noStore(customerPaymentResponse(payment));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_CREATE", "FAILURE", authentication, "ORDER", request.getOrderId(), httpRequest,
                    e.getMessage(), "channel=" + request.getChannel());
            recordPaymentBlacklistFailureIfSuspicious(httpRequest, e);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("PAYMENT_CREATE", "FAILURE", authentication, "ORDER", request.getOrderId(), httpRequest,
                    reasonOf(e), "channel=" + request.getChannel());
            recordPaymentBlacklistFailureIfSuspicious(httpRequest, e);
            recordGuestAccessFailureIfCredentialRejection("payment-create", request.getOrderNo(), request.getGuestEmail(), httpRequest, e);
            throw e;
        }
    }

    @PostMapping("/{id}/simulate-paid")
    public ResponseEntity<?> simulatePaid(@PathVariable Long id,
                                          @RequestBody(required = false) Map<String, String> body,
                                          Authentication authentication,
                                          HttpServletRequest request) {
        try {
            assertAdminPaymentSimulation(authentication);
            Payment payment = paymentService.simulatePaid(id);
            auditLogService.record("PAYMENT_SIMULATE_PAID", "SUCCESS", authentication, "PAYMENT", id, request,
                    "Payment simulated as paid", payment.getOrderNo());
            return noStore(paymentResponse(payment));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_SIMULATE_PAID", "FAILURE", authentication, "PAYMENT", id, request,
                    e.getMessage(), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("PAYMENT_SIMULATE_PAID", "FAILURE", authentication, "PAYMENT", id, request,
                    reasonOf(e), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        }
    }

    @PostMapping("/{id}/simulate-callback")
    public ResponseEntity<?> simulateCallback(@PathVariable Long id,
                                              @RequestBody(required = false) Map<String, String> body,
                                              Authentication authentication,
                                              HttpServletRequest request) {
        try {
            assertAdminPaymentSimulation(authentication);
            Payment payment = paymentService.simulateCallback(id);
            auditLogService.record("PAYMENT_SIMULATE_CALLBACK", "SUCCESS", authentication, "PAYMENT", id, request,
                    "Payment callback simulated", payment.getOrderNo());
            return noStore(paymentResponse(payment));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_SIMULATE_CALLBACK", "FAILURE", authentication, "PAYMENT", id, request,
                    e.getMessage(), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("PAYMENT_SIMULATE_CALLBACK", "FAILURE", authentication, "PAYMENT", id, request,
                    reasonOf(e), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        }
    }

    @PostMapping("/{id}/sync")
    public ResponseEntity<?> syncPayment(@PathVariable Long id,
                                         @RequestBody(required = false) Map<String, String> body,
                                         Authentication authentication,
                                         HttpServletRequest request) {
        try {
            requireSecurePaymentTransport(request);
            String guestEmail = body != null ? body.get("guestEmail") : null;
            String orderNo = body != null ? body.get("orderNo") : null;
            String guestAccessToken = body != null ? body.get("guestAccessToken") : null;
            assertGuestAccessAllowed("payment-sync", orderNo, guestEmail, request);
            assertCanOperatePayment(id, authentication, guestEmail, orderNo, guestAccessToken, request);
            Payment payment = paymentService.syncPayment(id);
            auditLogService.record("PAYMENT_SYNC", "SUCCESS", authentication, "PAYMENT", id, request,
                    "Payment state synced", payment.getOrderNo());
            return noStore(customerPaymentResponse(payment));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_SYNC", "FAILURE", authentication, "PAYMENT", id, request,
                    e.getMessage(), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("PAYMENT_SYNC", "FAILURE", authentication, "PAYMENT", id, request,
                    reasonOf(e), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            recordGuestAccessFailureIfCredentialRejection("payment-sync",
                    body != null ? body.get("orderNo") : null,
                    body != null ? body.get("guestEmail") : null,
                    request, e);
            throw e;
        }
    }

    @PostMapping("/order/{orderId}/sync")
    public ResponseEntity<List<PaymentCustomerResponse>> syncOrderPayments(@PathVariable Long orderId,
                                                                           Authentication authentication,
                                                                           HttpServletRequest request) {
        try {
            requireSecurePaymentTransport(request);
            assertCanSeeOrder(orderId, authentication);
            List<Payment> payments = paymentService.syncPaymentsByOrderId(orderId);
            auditLogService.record("PAYMENT_SYNC_ORDER", "SUCCESS", authentication, "ORDER", orderId, request,
                    "Order payment states synced", "count=" + payments.size());
            return noStore(customerPaymentResponses(payments));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_SYNC_ORDER", "FAILURE", authentication, "ORDER", orderId, request,
                    e.getMessage(), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("PAYMENT_SYNC_ORDER", "FAILURE", authentication, "ORDER", orderId, request,
                    reasonOf(e), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        }
    }

    @PostMapping("/guest/order/{orderId}/sync")
    public ResponseEntity<List<PaymentCustomerResponse>> syncGuestOrderPayments(@PathVariable Long orderId,
                                                                                @Valid @RequestBody(required = false) GuestOrderAccessRequest body,
                                                                                HttpServletRequest request) {
        try {
            requireSecurePaymentTransport(request);
            GuestOrderAccessRequest access = requireGuestAccessRequest(body);
            assertCanSeeGuestOrder(orderId, access.getGuestEmail(), access.getOrderNo(), access.getGuestAccessToken(), request);
            List<Payment> payments = paymentService.syncPaymentsByOrderId(orderId);
            auditLogService.record("PAYMENT_SYNC_ORDER", "SUCCESS", null, "ORDER", orderId, request,
                    "Guest order payment states synced", "count=" + payments.size());
            return noStore(customerPaymentResponses(payments));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_SYNC_ORDER", "FAILURE", null, "ORDER", orderId, request,
                    e.getMessage(), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("PAYMENT_SYNC_ORDER", "FAILURE", null, "ORDER", orderId, request,
                    reasonOf(e), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        }
    }

    @PostMapping("/callback")
    public ResponseEntity<?> callback(@Valid @RequestBody(required = false) PaymentCallbackRequest request, HttpServletRequest httpRequest) {
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment callback payload is required");
        }
        try {
            requireSecurePaymentTransport(httpRequest);
            Payment payment = paymentService.handleCallback(request);
            auditLogService.record("PAYMENT_CALLBACK", "SUCCESS", null, null, null, "PAYMENT", payment.getId(), httpRequest,
                    "Payment callback accepted",
                    "orderNo=" + request.getOrderNo() + ",channel=" + request.getChannel() + ",status=" + request.getStatus());
            return noStore(Map.of("received", true));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_CALLBACK", "FAILURE", null, null, null, "ORDER", request.getOrderNo(), httpRequest,
                    e.getMessage(), "channel=" + request.getChannel());
            recordPaymentBlacklistFailureIfSuspicious(httpRequest, e);
            throw e;
        }
    }

    @PostMapping("/stripe/webhook")
    public ResponseEntity<?> stripeWebhook(
            @RequestBody(required = false) String payload,
            @RequestHeader(value = "Stripe-Signature", required = false) String signatureHeader,
            HttpServletRequest request) {
        if (payload == null || payload.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Stripe webhook payload is required");
        }
        try {
            requireSecurePaymentTransport(request);
            Payment payment = paymentService.handleStripeWebhook(payload, signatureHeader);
            String evidenceMetadata = webhookEvidenceService.sourceMetadata(request);
            auditLogService.record("STRIPE_WEBHOOK", "SUCCESS", null, null, null,
                    "PAYMENT", payment != null ? payment.getId() : null, request,
                    "Stripe webhook accepted", evidenceMetadata);
            return noStore(Map.of("received", true));
        } catch (IllegalArgumentException e) {
            auditLogService.record("STRIPE_WEBHOOK", "FAILURE", null, null, null, "PAYMENT", null, request, e.getMessage(), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        } catch (IllegalStateException e) {
            auditLogService.record("STRIPE_WEBHOOK", "FAILURE", null, null, null, "PAYMENT", null, request, e.getMessage(), null);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Payment provider is temporarily unavailable", e);
        }
    }

    @PostMapping({"/mercado-pago/webhook", "/mercadopago/webhook"})
    public ResponseEntity<?> mercadoPagoWebhook(
            @RequestBody(required = false) String payload,
            @RequestHeader(value = "x-signature", required = false) String signatureHeader,
            @RequestHeader(value = "x-request-id", required = false) String requestIdHeader,
            @RequestParam(value = "topic", required = false) String topic,
            @RequestParam(value = "type", required = false) String type,
            @RequestParam(value = "id", required = false) String dataId,
            @RequestParam(value = "data.id", required = false) String dataIdAlt,
            HttpServletRequest request) {
        try {
            requireSecurePaymentTransport(request);
            Payment payment = paymentService.handleMercadoPagoWebhook(
                    payload,
                    signatureHeader,
                    requestIdHeader,
                    firstNonBlank(topic, type),
                    firstNonBlank(dataId, dataIdAlt));
            String evidenceMetadata = webhookEvidenceService.sourceMetadata(request);
            auditLogService.record("MERCADO_PAGO_WEBHOOK", "SUCCESS", null, null, null,
                    "PAYMENT", payment != null ? payment.getId() : null, request,
                    "Mercado Pago webhook accepted", evidenceMetadata);
            return noStore(Map.of("received", true));
        } catch (IllegalArgumentException e) {
            auditLogService.record("MERCADO_PAGO_WEBHOOK", "FAILURE", null, null, null, "PAYMENT", null, request, e.getMessage(), null);
            recordPaymentBlacklistFailureIfSuspicious(request, e);
            throw e;
        } catch (IllegalStateException e) {
            auditLogService.record("MERCADO_PAGO_WEBHOOK", "FAILURE", null, null, null, "PAYMENT", null, request, e.getMessage(), null);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Payment provider is temporarily unavailable", e);
        }
    }

    @GetMapping("/order/{orderId}")
    public ResponseEntity<List<PaymentCustomerResponse>> findByOrderId(@PathVariable Long orderId,
                                                                       Authentication authentication,
                                                                       HttpServletRequest request) {
        requireSecurePaymentTransport(request);
        assertCanSeeOrder(orderId, authentication);
        List<Payment> payments = paymentService.findStoredByOrderId(orderId);
        return noStore(customerPaymentResponses(payments));
    }

    @PostMapping("/guest/order/{orderId}")
    public ResponseEntity<List<PaymentCustomerResponse>> findGuestByOrderId(@PathVariable Long orderId,
                                                                            @Valid @RequestBody(required = false) GuestOrderAccessRequest body,
                                                                            HttpServletRequest request) {
        requireSecurePaymentTransport(request);
        GuestOrderAccessRequest access = requireGuestAccessRequest(body);
        assertCanSeeGuestOrder(orderId, access.getGuestEmail(), access.getOrderNo(), access.getGuestAccessToken(), request);
        return noStore(customerPaymentResponses(paymentService.findStoredByOrderId(orderId)));
    }

    @GetMapping("/order/{orderId}/latest")
    public ResponseEntity<PaymentCustomerResponse> findLatestByOrderId(@PathVariable Long orderId,
                                                                       Authentication authentication,
                                                                       HttpServletRequest request) {
        requireSecurePaymentTransport(request);
        assertCanSeeOrder(orderId, authentication);
        Payment payment = paymentService.findStoredLatestByOrderId(orderId);
        return payment != null ? noStore(customerPaymentResponse(payment)) : notFoundNoStore();
    }

    @PostMapping("/guest/order/{orderId}/latest")
    public ResponseEntity<PaymentCustomerResponse> findLatestGuestByOrderId(@PathVariable Long orderId,
                                                                            @Valid @RequestBody(required = false) GuestOrderAccessRequest body,
                                                                            HttpServletRequest request) {
        requireSecurePaymentTransport(request);
        GuestOrderAccessRequest access = requireGuestAccessRequest(body);
        assertCanSeeGuestOrder(orderId, access.getGuestEmail(), access.getOrderNo(), access.getGuestAccessToken(), request);
        Payment payment = paymentService.findStoredLatestByOrderId(orderId);
        return payment != null ? noStore(customerPaymentResponse(payment)) : notFoundNoStore();
    }

    private GuestOrderAccessRequest requireGuestAccessRequest(GuestOrderAccessRequest body) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Guest payment access payload is required");
        }
        return body;
    }

    private void assertCanSeeOrder(Long orderId, Authentication authentication) {
        assertCanSeeOrder(orderId, authentication, null, null);
    }

    private void assertCanSeeOrder(Long orderId, Authentication authentication, String guestEmail, String orderNo) {
        Order order = orderService.getOrderById(orderId);
        if (order == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        assertCanOperateOrder(order, authentication, guestEmail, orderNo, null,
                "Payment is not available for this order", null);
    }

    private void assertCanSeeGuestOrder(Long orderId, String guestEmail, String orderNo,
                                        String bodyToken, HttpServletRequest request) {
        assertGuestAccessAllowed("payment-read", orderNo, guestEmail, request);
        Order order = orderService.getOrderById(orderId);
        if (order == null) {
            recordGuestAccessFailure("payment-read", orderNo, guestEmail, request);
            ipBlacklistService.recordPaymentFailure(request, "guest-payment order not found");
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        if (!guestOrderAccessMatches(order, guestEmail, orderNo, bodyToken, request)) {
            recordGuestAccessFailure("payment-read", orderNo, guestEmail, request);
            ipBlacklistService.recordPaymentFailure(request, "guest-payment credentials failed");
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Guest payment access is not available for this order");
        }
    }

    private void assertCanCreatePayment(PaymentCreateRequest request, Authentication authentication, HttpServletRequest httpRequest) {
        if (request == null || request.getOrderId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Order is required");
        }
        Order order = orderService.getOrderById(request.getOrderId());
        if (order == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        assertCanOperateOrder(order, authentication, request.getGuestEmail(), request.getOrderNo(),
                request.getGuestAccessToken(), "Payment is not available for this order", httpRequest);
    }

    private void assertCanOperatePayment(Long paymentId, Authentication authentication, String guestEmail, String orderNo,
                                         String guestAccessToken, HttpServletRequest httpRequest) {
        Payment payment = paymentService.findById(paymentId);
        if (payment == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment not found");
        }
        Order order = orderService.getOrderById(payment.getOrderId());
        if (order == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        assertCanOperateOrder(order, authentication, guestEmail, orderNo, guestAccessToken,
                "Payment operation is not available for this order", httpRequest);
    }

    private void assertAdminPaymentSimulation(Authentication authentication) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        if (SecurityUtils.isAdmin(user)
                && adminRoleService.canAccess(user.getId(), "/admin/orders")
                && adminRoleService.hasPermission(user.getId(), AdminRoleService.ORDER_PAYMENT_PERMISSION)) {
            return;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Payment simulation permission required");
    }

    private void assertCanOperateOrder(Order order, Authentication authentication, String guestEmail, String orderNo,
                                       String bodyToken, String forbiddenMessage, HttpServletRequest request) {
        if (guestOrderAccessMatches(order, guestEmail, orderNo, bodyToken, request)) {
            return;
        }
        if (authentication != null && authentication.getPrincipal() instanceof UserDetailsImpl) {
            UserDetailsImpl user = (UserDetailsImpl) authentication.getPrincipal();
            if (Objects.equals(user.getId(), order.getUserId())) {
                return;
            }
            if (SecurityUtils.isAdmin(user)) {
                assertAdminOrderPaymentAccess(user, forbiddenMessage);
                return;
            }
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, forbiddenMessage);
    }

    private boolean guestOrderAccessMatches(Order order, String email, String orderNo,
                                            String bodyToken, HttpServletRequest request) {
        String token = bodyToken != null && !bodyToken.trim().isEmpty()
                ? bodyToken
                : request == null ? null : request.getHeader(GuestAccessTokenService.HEADER_NAME);
        if (token != null && !token.trim().isEmpty() && guestAccessTokenService != null) {
            String orderEmail = orderService.guestOrderEmailFingerprintValue(order);
            return order != null && orderService.isGuestOrder(order)
                    && guestAccessTokenService.matchesFingerprint(token, order.getOrderNo(),
                    guestAccessTokenService.fingerprint(orderEmail));
        }
        return guestOrderAccessMatches(order, email, orderNo);
    }

    private void assertAdminOrderPaymentAccess(UserDetailsImpl user, String forbiddenMessage) {
        if (adminRoleService.canAccess(user.getId(), "/admin/orders")
                && adminRoleService.hasPermission(user.getId(), AdminRoleService.ORDER_PAYMENT_PERMISSION)) {
            return;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, forbiddenMessage);
    }

    private boolean guestOrderAccessMatches(Order order, String email, String orderNo) {
        return orderService.guestOrderAccessMatches(order, email, orderNo);
    }

    private void assertGuestAccessAllowed(String scope, String orderNo, String email, HttpServletRequest request) {
        if (guestAccessRateLimitService != null) {
            guestAccessRateLimitService.assertAllowed(scope, orderNo, email, request);
        }
    }

    private void requireSecurePaymentTransport(HttpServletRequest request) {
        if (!isProductionRuntime() || request == null) {
            return;
        }
        if (request.isSecure()) {
            return;
        }
        String forwardedProto = request.getHeader("X-Forwarded-Proto");
        if (forwardedProto != null
                && "https".equalsIgnoreCase(forwardedProto.split(",", 2)[0].trim())
                && isTrustedForwardingProxy(request)) {
            return;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Secure payment transport is required");
    }

    private boolean isTrustedForwardingProxy(HttpServletRequest request) {
        if (request == null) {
            return false;
        }
        if (clientIpResolver != null) {
            return clientIpResolver.shouldTrustForwardedHeaders(request);
        }
        String remoteAddress = request.getRemoteAddr();
        if (remoteAddress == null || remoteAddress.trim().isEmpty()) {
            return false;
        }
        try {
            InetAddress address = InetAddress.getByName(remoteAddress.trim());
            return address.isLoopbackAddress();
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isProductionRuntime() {
        if (runtimeConfigService == null) {
            return false;
        }
        String mode = runtimeConfigService.getString("app.runtime-mode", "production");
        return "production".equalsIgnoreCase(mode) || "prod".equalsIgnoreCase(mode);
    }

    private void recordGuestAccessFailure(String scope, String orderNo, String email, HttpServletRequest request) {
        if (guestAccessRateLimitService != null) {
            guestAccessRateLimitService.recordFailure(scope, orderNo, email, request);
        }
    }

    private void recordGuestAccessFailureIfCredentialRejection(String scope,
                                                                String orderNo,
                                                                String email,
                                                                HttpServletRequest request,
                                                                ResponseStatusException exception) {
        if (exception != null && (exception.getStatus() == HttpStatus.FORBIDDEN
                || exception.getStatus() == HttpStatus.NOT_FOUND)) {
            recordGuestAccessFailure(scope, orderNo, email, request);
        }
    }

    private PaymentResponse paymentResponse(Payment payment) {
        return PaymentResponse.from(payment, resolvePaymentCurrency(payment));
    }

    private <T> ResponseEntity<T> noStore(T body) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(body);
    }

    private <T> ResponseEntity<T> notFoundNoStore() {
        return ResponseEntity.notFound()
                .cacheControl(CacheControl.noStore())
                .build();
    }

    private PaymentCustomerResponse customerPaymentResponse(Payment payment) {
        return PaymentCustomerResponse.from(payment, resolvePaymentCurrency(payment));
    }

    private List<PaymentCustomerResponse> customerPaymentResponses(List<Payment> payments) {
        if (payments == null || payments.isEmpty()) {
            return List.of();
        }
        List<PaymentCustomerResponse> responses = new ArrayList<>(payments.size());
        for (Payment payment : payments) {
            responses.add(customerPaymentResponse(payment));
        }
        return responses;
    }

    private String resolvePaymentCurrency(Payment payment) {
        if (payment == null) {
            return paymentChannelConfig.getDefaultCurrency();
        }
        PaymentChannelConfig.Channel channel = paymentChannelConfig.findConfigured(payment.getChannel()).orElse(null);
        if (channel == null) {
            return paymentChannelConfig.getDefaultCurrency();
        }
        String currency = channel.getCurrency();
        if (currency == null) {
            return paymentChannelConfig.getDefaultCurrency();
        }
        String normalizedCurrency = currency.trim();
        return normalizedCurrency.isEmpty() ? paymentChannelConfig.getDefaultCurrency() : normalizedCurrency;
    }

    private String reasonOf(ResponseStatusException e) {
        return e.getReason() != null ? e.getReason() : e.getMessage();
    }

    private void recordPaymentBlacklistFailureIfSuspicious(HttpServletRequest request, RuntimeException e) {
        if (!shouldRecordPaymentBlacklistFailure(e)) {
            return;
        }
        String reason = e instanceof ResponseStatusException
                ? reasonOf((ResponseStatusException) e)
                : e.getMessage();
        ipBlacklistService.recordPaymentFailure(request, reason);
    }

    private boolean shouldRecordPaymentBlacklistFailure(RuntimeException e) {
        if (e instanceof IllegalArgumentException) {
            return true;
        }
        if (e instanceof ResponseStatusException) {
            HttpStatus status = ((ResponseStatusException) e).getStatus();
            return status != null && status.is4xxClientError();
        }
        return false;
    }

    private String firstNonBlank(String... values) {
        if (values == null) {
            return null;
        }
        for (String value : values) {
            if (value != null) {
                String trimmed = value.trim();
                if (!trimmed.isEmpty()) {
                    return trimmed;
                }
            }
        }
        return null;
    }

    @GetMapping("/webhook-evidence")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> webhookEvidence(Authentication authentication) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        if (adminRoleService == null
                || !adminRoleService.hasPermission(user.getId(), AdminRoleService.ORDER_PAYMENT_PERMISSION)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No permission for this admin page");
        }
        if (webhookEvidenceService == null) {
            return noStore(Map.of(
                    "stripe", Map.of("successCount", 0),
                    "mercadoPago", Map.of("successCount", 0),
                    "anyProviderLikeSuccess", false
            ));
        }
        return noStore(webhookEvidenceService.snapshot());
    }

}
