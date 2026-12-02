package com.example.shop.service;

import com.example.shop.config.EmailAsyncConfig;
import com.example.shop.config.MailAccountProperties;
import com.example.shop.entity.EmailDeliveryLog;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailPreparationException;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import javax.mail.MessagingException;
import javax.mail.internet.MimeMessage;
import java.io.UnsupportedEncodingException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.regex.Pattern;

@Service
@Slf4j
public class OrderEmailNotificationService {
    private static final String DEFAULT_STOREFRONT_BASE_URL = "https://petsanything.com";
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    static final String OUTBOX_RETRY_LEASE_KEY = "email-delivery-outbox-retry";
    private final MailAccountProperties mailAccountProperties;
    private final Executor emailTaskExecutor;
    private final Map<String, JavaMailSenderImpl> mailSenderCache = new ConcurrentHashMap<>();

    @Autowired(required = false)
    private EmailDeliveryOutboxService emailDeliveryOutboxService;

    @Autowired(required = false)
    private SchedulerLeaseService schedulerLeaseService;

    @Value("${app.storefront-base-url:https://petsanything.com}")
    private String storefrontBaseUrlConfig = "https://petsanything.com";

    @Value("${app.mail.outbox-retry-enabled:true}")
    private boolean outboxRetryEnabled = true;

    @Value("${app.mail.outbox-retry-batch-size:20}")
    private int outboxRetryBatchSize = 20;

    @Value("${app.mail.outbox-retry-lease-seconds:90}")
    private long outboxRetryLeaseSeconds = 90L;

    @Value("${app.mail.outbox-retry-stale-minutes:10}")
    private long outboxRetryStaleMinutes = 10L;

    public OrderEmailNotificationService(MailAccountProperties mailAccountProperties) {
        this(mailAccountProperties, null);
    }

    @Autowired
    public OrderEmailNotificationService(
            MailAccountProperties mailAccountProperties,
            @Qualifier(EmailAsyncConfig.EMAIL_NOTIFICATION_EXECUTOR) @Autowired(required = false) Executor emailTaskExecutor) {
        this.mailAccountProperties = mailAccountProperties;
        this.emailTaskExecutor = emailTaskExecutor;
    }

    void setEmailDeliveryOutboxService(EmailDeliveryOutboxService emailDeliveryOutboxService) {
        this.emailDeliveryOutboxService = emailDeliveryOutboxService;
    }

    void setSchedulerLeaseService(SchedulerLeaseService schedulerLeaseService) {
        this.schedulerLeaseService = schedulerLeaseService;
    }

    @Data
    @AllArgsConstructor
    public static class EmailReplayResult {
        private final boolean succeeded;
        private final String errorMessage;

        public static EmailReplayResult ok() {
            return new EmailReplayResult(true, null);
        }

        public static EmailReplayResult failed(String errorMessage) {
            String normalized = errorMessage == null || errorMessage.trim().isEmpty()
                    ? "SMTP delivery replay failed"
                    : errorMessage.trim();
            return new EmailReplayResult(false, normalized);
        }
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class OrderEmailLineItem {
        private String productName;
        private String selectedSpecs;
        private int quantity;
        private BigDecimal unitPrice;
        private BigDecimal lineTotal;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class OrderEmailContext {
        private String orderNo;
        private String status;
        private BigDecimal originalAmount;
        private BigDecimal discountAmount;
        private BigDecimal shippingFee;
        private BigDecimal totalAmount;
        private String trackingCarrierName;
        private String trackingCarrierCode;
        private String trackingNumber;
        private List<OrderEmailLineItem> items;

        public static OrderEmailContext from(Order order, List<OrderItem> orderItems) {
            if (order == null) {
                return null;
            }
            List<OrderEmailLineItem> lineItems = new ArrayList<>();
            if (orderItems != null) {
                for (OrderItem item : orderItems) {
                    if (item == null) {
                        continue;
                    }
                    String name = item.getProductNameSnapshot();
                    if (name == null || name.isBlank()) {
                        name = item.getProductName();
                    }
                    if (name == null || name.isBlank()) {
                        name = item.getProductId() != null ? "Product #" + item.getProductId() : "Item";
                    }
                    int qty = item.getQuantity() == null || item.getQuantity() < 1 ? 1 : item.getQuantity();
                    BigDecimal unitPrice = item.getPrice() == null
                            ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                            : item.getPrice().setScale(2, RoundingMode.HALF_UP);
                    BigDecimal lineTotal = unitPrice.multiply(BigDecimal.valueOf(qty)).setScale(2, RoundingMode.HALF_UP);
                    lineItems.add(new OrderEmailLineItem(
                            name.trim(),
                            item.getSelectedSpecs(),
                            qty,
                            unitPrice,
                            lineTotal
                    ));
                }
            }
            return new OrderEmailContext(
                    order.getOrderNo(),
                    order.getStatus(),
                    order.getOriginalAmount(),
                    order.getDiscountAmount(),
                    order.getShippingFee(),
                    order.getTotalAmount(),
                    order.getTrackingCarrierName(),
                    order.getTrackingCarrierCode(),
                    order.getTrackingNumber(),
                    lineItems
            );
        }
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public boolean trySendOrderStatusEmail(String email, String title, String message) {
        return trySendOrderStatusEmail(email, title, message, null);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public boolean trySendOrderStatusEmail(String email, String title, String message, OrderEmailContext context) {
        String normalizedEmail = normalizeEmail(email);
        String normalizedTitle = title == null ? "" : title.trim();
        String normalizedMessage = message == null ? "" : message.trim();
        if (normalizedEmail == null || normalizedTitle.isEmpty() || normalizedMessage.isEmpty()) {
            return false;
        }
        List<MailAccountProperties.Account> accounts = randomizedConfiguredAccounts();
        if (accounts.isEmpty()) {
            return false;
        }
        OrderEmailContext snapshot = copyContext(context);
        String brandName = brandName();
        String fullSubject = brandName + " - " + normalizedTitle;
        String plainText = buildPlainText(normalizedMessage, snapshot);
        String htmlBody = renderHtml(brandName, normalizedTitle, normalizedMessage, snapshot);
        String orderNo = snapshot == null ? null : trimmedOrNull(snapshot.getOrderNo());
        EmailDeliveryPayload payload = new EmailDeliveryPayload(
                "ORDER_STATUS",
                normalizedEmail,
                fullSubject,
                plainText,
                htmlBody,
                orderNo == null ? null : "ORDER",
                orderNo);
        return dispatchEmailTask("order-status", accounts, payload, null);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public boolean trySendBackInStockEmail(String email, String productName, Long productId) {
        return trySendBackInStockEmail(email, productName, productId, Locale.ENGLISH);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public boolean trySendBackInStockEmail(String email, String productName, Long productId, Locale locale) {
        String normalizedEmail = normalizeEmail(email);
        String safeProductName = trimmedOrNull(productName);
        if (normalizedEmail == null || safeProductName == null || productId == null || productId <= 0) {
            return false;
        }
        List<MailAccountProperties.Account> accounts = randomizedConfiguredAccounts();
        if (accounts.isEmpty()) {
            return false;
        }
        String language = resolveLocaleLanguage(locale, null, null);
        String productUrl = storefrontBaseUrl() + "/products/" + productId;
        String title = emailCopy(
                language,
                "Back in stock: " + safeProductName,
                "商品已补货：" + safeProductName,
                "De vuelta en stock: " + safeProductName
        );
        String plainText = emailCopy(
                language,
                safeProductName + " is back in stock and ready to order.\n\nView product: " + productUrl,
                safeProductName + " 已重新补货，现可下单购买。\n\n查看商品：" + productUrl,
                safeProductName + " vuelve a estar disponible y listo para ordenar.\n\nVer producto: " + productUrl
        );
        String brandName = brandName();
        String fullSubject = brandName + " - " + title;
        String htmlBody = renderBackInStockHtml(brandName, title, safeProductName, productUrl, locale);
        EmailDeliveryPayload payload = new EmailDeliveryPayload(
                "BACK_IN_STOCK",
                normalizedEmail,
                fullSubject,
                plainText,
                htmlBody,
                "PRODUCT",
                String.valueOf(productId));
        return dispatchEmailTask("back-in-stock", accounts, payload, null);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public boolean trySendAbandonedCartReminderEmail(
            String email,
            String customerName,
            int itemCount,
            BigDecimal estimatedValue,
            String topProductName
    ) {
        return trySendAbandonedCartReminderEmail(
                email, customerName, itemCount, estimatedValue, topProductName, Locale.ENGLISH, null);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public boolean trySendAbandonedCartReminderEmail(
            String email,
            String customerName,
            int itemCount,
            BigDecimal estimatedValue,
            String topProductName,
            Runnable onFailure
    ) {
        return trySendAbandonedCartReminderEmail(
                email, customerName, itemCount, estimatedValue, topProductName, Locale.ENGLISH, onFailure);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public boolean trySendAbandonedCartReminderEmail(
            String email,
            String customerName,
            int itemCount,
            BigDecimal estimatedValue,
            String topProductName,
            Locale locale
    ) {
        return trySendAbandonedCartReminderEmail(
                email, customerName, itemCount, estimatedValue, topProductName, locale, null);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public boolean trySendAbandonedCartReminderEmail(
            String email,
            String customerName,
            int itemCount,
            BigDecimal estimatedValue,
            String topProductName,
            Locale locale,
            Runnable onFailure
    ) {
        String normalizedEmail = normalizeEmail(email);
        if (normalizedEmail == null || itemCount <= 0) {
            return false;
        }
        List<MailAccountProperties.Account> accounts = randomizedConfiguredAccounts();
        if (accounts.isEmpty()) {
            return false;
        }
        String language = resolveLocaleLanguage(locale, topProductName, customerName);
        String cartUrl = storefrontBaseUrl() + "/cart";
        String safeName = trimmedOrNull(customerName);
        String safeProductName = trimmedOrNull(topProductName);
        BigDecimal safeValue = normalizeMoney(estimatedValue);
        String title = emailCopy(
                language,
                "Items waiting in your cart",
                "您的购物车还有心仪商品待结算",
                "Tienes artículos esperando en tu carrito"
        );
        String plainText = buildAbandonedCartPlainText(language, safeName, itemCount, safeValue, safeProductName, cartUrl);
        String brandName = brandName();
        String fullSubject = brandName + " - " + title;
        String htmlBody = renderAbandonedCartReminderHtml(
                brandName, title, safeName, itemCount, safeValue, safeProductName, cartUrl, locale);
        EmailDeliveryPayload payload = new EmailDeliveryPayload(
                "ABANDONED_CART",
                normalizedEmail,
                fullSubject,
                plainText,
                htmlBody,
                "CART",
                null);
        return dispatchEmailTask("abandoned-cart-reminder", accounts, payload, onFailure);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.NOT_SUPPORTED)
    public EmailReplayResult replayEmailDelivery(EmailDeliveryLog entry) {
        if (entry == null) {
            return EmailReplayResult.failed("Email delivery log entry is required");
        }
        String normalizedEmail = normalizeEmail(entry.getRecipientEmail());
        if (normalizedEmail == null) {
            return EmailReplayResult.failed("Invalid recipient email address");
        }
        String subject = trimmedOrNull(entry.getSubject());
        if (subject == null) {
            return EmailReplayResult.failed("Email subject is required");
        }
        List<MailAccountProperties.Account> accounts = randomizedConfiguredAccounts();
        if (accounts.isEmpty()) {
            return EmailReplayResult.failed("No configured SMTP accounts available");
        }
        EmailDeliveryPayload payload = new EmailDeliveryPayload(
                entry.getTemplateType(),
                normalizedEmail,
                subject,
                entry.getBodyText() == null ? "" : entry.getBodyText(),
                trimmedOrNull(entry.getBodyHtml()),
                entry.getReferenceType(),
                entry.getReferenceId());
        try {
            String failure = sendRenderedPayloadWithAccounts("email-replay", accounts, payload);
            return failure == null ? EmailReplayResult.ok() : EmailReplayResult.failed(failure);
        } catch (RuntimeException ex) {
            log.warn("Unexpected error replaying email delivery id={} to {}", entry.getId(), maskEmail(normalizedEmail), ex);
            return EmailReplayResult.failed(formatFailureMessage(ex));
        }
    }

    @Scheduled(
            fixedDelayString = "${app.mail.outbox-retry-interval-ms:120000}",
            initialDelayString = "${app.mail.outbox-retry-initial-delay-ms:60000}")
    public void scheduledRetryDueEmailDeliveries() {
        if (!outboxRetryEnabled || emailDeliveryOutboxService == null) {
            return;
        }
        Runnable task = this::processDueEmailDeliveries;
        if (schedulerLeaseService != null) {
            schedulerLeaseService.runWithLease(
                    OUTBOX_RETRY_LEASE_KEY,
                    Duration.ofSeconds(Math.max(10L, outboxRetryLeaseSeconds)),
                    task);
            return;
        }
        task.run();
    }

    public int processDueEmailDeliveries() {
        return processDueEmailDeliveries(outboxRetryBatchSize);
    }

    public int processDueEmailDeliveries(int batchLimit) {
        if (emailDeliveryOutboxService == null) {
            return 0;
        }
        if (randomizedConfiguredAccounts().isEmpty()) {
            return 0;
        }
        emailDeliveryOutboxService.recoverStaleRetrying(Duration.ofMinutes(Math.max(1L, outboxRetryStaleMinutes)));
        List<EmailDeliveryLog> dueRows = emailDeliveryOutboxService.findDueRetries(batchLimit);
        if (dueRows == null || dueRows.isEmpty()) {
            return 0;
        }
        int processed = 0;
        int sent = 0;
        int failed = 0;
        for (EmailDeliveryLog entry : dueRows) {
            if (entry == null || entry.getId() == null) {
                continue;
            }
            if (!emailDeliveryOutboxService.claimForAutoRetry(entry.getId())) {
                continue;
            }
            EmailReplayResult result;
            try {
                result = replayEmailDelivery(entry);
            } catch (RuntimeException ex) {
                result = EmailReplayResult.failed(formatFailureMessage(ex));
            }
            boolean succeeded = result != null && result.isSucceeded();
            String errorMessage = succeeded ? null : (result == null ? "SMTP delivery replay failed" : result.getErrorMessage());
            emailDeliveryOutboxService.markReplayed(entry.getId(), succeeded, errorMessage);
            processed++;
            if (succeeded) {
                sent++;
            } else {
                failed++;
            }
        }
        if (processed > 0) {
            log.info("Email delivery outbox retry batch finished: processed={}, sent={}, failed={}",
                    processed, sent, failed);
        }
        return processed;
    }

    private String buildAbandonedCartPlainText(
            String language,
            String customerName,
            int itemCount,
            BigDecimal estimatedValue,
            String topProductName,
            String cartUrl
    ) {
        String greeting = customerName == null
                ? emailCopy(language, "Hello,", "您好，", "Hola,")
                : emailCopy(language, "Hi " + customerName + ",", customerName + " 您好，", "Hola " + customerName + ",");
        String detail = topProductName == null
                ? emailCopy(
                        language,
                        "You still have " + itemCount + " item(s) waiting in your cart (est. " + formatMxn(estimatedValue) + ").",
                        "您的购物车中还有 " + itemCount + " 件商品等待结算（约 " + formatMxn(estimatedValue) + "）。",
                        "Aún tienes " + itemCount + " artículo(s) esperando en tu carrito (aprox. " + formatMxn(estimatedValue) + ").")
                : emailCopy(
                        language,
                        "You still have " + itemCount + " item(s) in your cart including " + topProductName + " (est. " + formatMxn(estimatedValue) + ").",
                        "您的购物车中还有包括 " + topProductName + " 在内的 " + itemCount + " 件商品待结算（约 " + formatMxn(estimatedValue) + "）。",
                        "Aún tienes " + itemCount + " artículo(s) en tu carrito, incluido " + topProductName + " (aprox. " + formatMxn(estimatedValue) + ").");
        String cta = emailCopy(language, "Return to cart: ", "返回购物车：", "Volver al carrito: ");
        return greeting + "\n\n" + detail + "\n\n" + cta + cartUrl;
    }

    String renderAbandonedCartReminderHtml(
            String brandName,
            String title,
            String customerName,
            int itemCount,
            BigDecimal estimatedValue,
            String topProductName,
            String cartUrl,
            Locale locale
    ) {
        String language = resolveLocaleLanguage(locale, title, topProductName);
        String langAttr = htmlLangAttr(language);
        String safeBrand = escapeHtml(brandName);
        String safeTitle = escapeHtml(title);
        String safeCartUrl = escapeHtml(cartUrl);
        String eyebrow = emailCopy(language, "CART REMINDER", "购物车提醒", "RECORDATORIO DE CARRITO");
        String greeting = trimmedOrNull(customerName) == null
                ? emailCopy(language, "Your pet essentials are still waiting", "您的宠物品还在购物车中等待结算", "Los productos de tu mascota siguen esperando")
                : emailCopy(
                        language,
                        "Hi " + escapeHtml(customerName.trim()) + ", your cart is still ready",
                        escapeHtml(customerName.trim()) + "，您的购物车已为您保留",
                        "Hola " + escapeHtml(customerName.trim()) + ", tu carrito sigue listo");
        String itemCopy = trimmedOrNull(topProductName) == null
                ? emailCopy(
                        language,
                        "You left <strong>" + itemCount + "</strong> item(s) worth <strong>" + formatMxn(estimatedValue) + "</strong> in your cart.",
                        "您的购物车中还留有 <strong>" + itemCount + "</strong> 件商品，预计金额 <strong>" + formatMxn(estimatedValue) + "</strong>。",
                        "Dejaste <strong>" + itemCount + "</strong> artículo(s) por <strong>" + formatMxn(estimatedValue) + "</strong> en tu carrito.")
                : emailCopy(
                        language,
                        "You left <strong>" + itemCount + "</strong> item(s) including <strong>" + escapeHtml(topProductName.trim()) + "</strong> (est. <strong>" + formatMxn(estimatedValue) + "</strong>) in your cart.",
                        "您的购物车中还留有包含 <strong>" + escapeHtml(topProductName.trim()) + "</strong> 在内的 <strong>" + itemCount + "</strong> 件商品（预计 <strong>" + formatMxn(estimatedValue) + "</strong>）。",
                        "Dejaste <strong>" + itemCount + "</strong> artículo(s), incluido <strong>" + escapeHtml(topProductName.trim()) + "</strong> (aprox. <strong>" + formatMxn(estimatedValue) + "</strong>), en tu carrito.");
        String ctaLabel = emailCopy(language, "Complete your order", "去购物车结算", "Completar mi pedido");
        String footer = emailCopy(
                language,
                "You are receiving this reminder because you have items saved in your " + brandName + " shopping cart.",
                "您收到此提醒是因为您在 " + brandName + " 的购物车中有待结算商品。",
                "Recibiste este recordatorio porque tienes artículos guardados en tu carrito de " + brandName + ".");
        return "<!doctype html>"
                + "<html lang=\"" + langAttr + "\"><head><meta charset=\"UTF-8\"/>"
                + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"/>"
                + "<title>" + safeTitle + "</title></head>"
                + "<body style=\"margin:0;background:#f6f8f6;font-family:Arial,Helvetica,sans-serif;color:#173f2b;\">"
                + "<div style=\"display:none;max-height:0;overflow:hidden;opacity:0;\">" + safeTitle + " — " + safeBrand + "</div>"
                + "<div style=\"max-width:560px;margin:0 auto;padding:28px 16px;\">"
                + "<div style=\"background:#ffffff;border:1px solid #e4ebe4;border-radius:10px;padding:28px 24px;\">"
                + "<div style=\"font-size:22px;font-weight:800;color:#ee4d2d;margin-bottom:6px;\">" + safeBrand + "</div>"
                + "<div style=\"font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#7a8a80;margin-bottom:16px;\">"
                + eyebrow + "</div>"
                + "<div style=\"font-size:18px;font-weight:700;margin-bottom:12px;color:#173f2b;\">" + greeting + "</div>"
                + "<div style=\"font-size:15px;line-height:1.65;color:#3d4f44;margin-bottom:22px;\">"
                + itemCopy + "</div>"
                + "<div style=\"margin:0 0 18px 0;\">"
                + "<a href=\"" + safeCartUrl + "\" style=\"display:inline-block;background:#ee4d2d;color:#ffffff;"
                + "text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:8px;\">"
                + ctaLabel + "</a></div>"
                + "<div style=\"font-size:12px;line-height:1.55;color:#7a8a80;border-top:1px solid #eef3ef;padding-top:14px;\">"
                + escapeHtml(footer) + "</div>"
                + "</div>"
                + "<div style=\"text-align:center;font-size:11px;color:#9aa79f;margin-top:14px;\">&copy; " + safeBrand + "</div>"
                + "</div></body></html>";
    }

    private boolean dispatchEmailTask(
            String category,
            List<MailAccountProperties.Account> accounts,
            EmailDeliveryPayload payload,
            Runnable onFailure
    ) {
        if (emailTaskExecutor == null) {
            String failure = null;
            try {
                failure = sendRenderedPayloadWithAccounts(category, accounts, payload);
            } catch (RuntimeException ex) {
                failure = formatFailureMessage(ex);
                log.warn("Unexpected failure during {} email delivery to {}", category, maskEmail(payload.recipientEmail), ex);
            }
            if (failure != null) {
                boolean queuedForRetry = recordOutboxFailure(payload, failure);
                if (!queuedForRetry) {
                    invokeFailureCallback(category, payload.recipientEmail, onFailure);
                }
                return false;
            }
            return true;
        }
        try {
            emailTaskExecutor.execute(() -> {
                String failure = null;
                try {
                    failure = sendRenderedPayloadWithAccounts(category, accounts, payload);
                } catch (RuntimeException ex) {
                    failure = formatFailureMessage(ex);
                    log.warn("Unexpected failure during async {} email delivery to {}", category, maskEmail(payload.recipientEmail), ex);
                }
                if (failure != null) {
                    boolean queuedForRetry = recordOutboxFailure(payload, failure);
                    if (!queuedForRetry) {
                        invokeFailureCallback(category, payload.recipientEmail, onFailure);
                    }
                }
            });
            return true;
        } catch (RejectedExecutionException ex) {
            log.warn("Async email executor saturated; recording {} email failure for {}", category, maskEmail(payload.recipientEmail), ex);
            boolean queuedForRetry = recordOutboxFailure(payload, "Async email executor rejected task: " + formatFailureMessage(ex));
            if (!queuedForRetry) {
                invokeFailureCallback(category, payload.recipientEmail, onFailure);
            }
            return false;
        }
    }

    private String sendRenderedPayloadWithAccounts(
            String category,
            List<MailAccountProperties.Account> accounts,
            EmailDeliveryPayload payload
    ) {
        Exception lastFailure = null;
        for (MailAccountProperties.Account account : accounts) {
            try {
                sendRenderedMailWithAccount(account, payload.recipientEmail, payload.subject, payload.bodyText, payload.bodyHtml);
                return null;
            } catch (Exception e) {
                lastFailure = e;
                log.warn("{} email send failed through SMTP account {}", category, maskEmail(account.getUsername()), e);
            }
        }
        if (lastFailure != null) {
            log.warn("{} email was not delivered to {}", category, maskEmail(payload.recipientEmail), lastFailure);
            return formatFailureMessage(lastFailure);
        }
        return "No configured SMTP accounts succeeded";
    }

    private void sendRenderedMailWithAccount(
            MailAccountProperties.Account account,
            String to,
            String subject,
            String plainText,
            String htmlBody
    ) {
        try {
            JavaMailSenderImpl sender = mailSenderFor(account);
            MimeMessage message = sender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
            String brandName = brandName();
            String from = account.getFrom().trim();
            helper.setFrom(from, brandName);
            helper.setTo(to);
            helper.setSubject(subject);
            String safePlainText = plainText == null ? "" : plainText;
            if (htmlBody != null && !htmlBody.isBlank()) {
                helper.setText(safePlainText, htmlBody);
            } else {
                helper.setText(safePlainText, false);
            }
            sender.send(message);
        } catch (MessagingException | UnsupportedEncodingException e) {
            throw new MailPreparationException("Unable to prepare email delivery", e);
        }
    }

    private boolean recordOutboxFailure(EmailDeliveryPayload payload, String errorMessage) {
        if (emailDeliveryOutboxService == null || payload == null) {
            return false;
        }
        try {
            EmailDeliveryLog saved = emailDeliveryOutboxService.recordFailure(
                    payload.templateType,
                    payload.recipientEmail,
                    payload.subject,
                    payload.bodyText,
                    payload.bodyHtml,
                    payload.referenceType,
                    payload.referenceId,
                    errorMessage);
            return saved != null && EmailDeliveryLog.STATUS_PENDING_RETRY.equalsIgnoreCase(saved.getStatus());
        } catch (RuntimeException ex) {
            log.warn("Unable to persist email delivery failure outbox entry for templateType={}, recipient={}",
                    payload.templateType, maskEmail(payload.recipientEmail), ex);
            return false;
        }
    }

    private String formatFailureMessage(Throwable throwable) {
        if (throwable == null) {
            return "Email delivery failed";
        }
        String message = trimmedOrNull(throwable.getMessage());
        if (message == null) {
            return throwable.getClass().getSimpleName();
        }
        return throwable.getClass().getSimpleName() + ": " + message;
    }

    private static final class EmailDeliveryPayload {
        private final String templateType;
        private final String recipientEmail;
        private final String subject;
        private final String bodyText;
        private final String bodyHtml;
        private final String referenceType;
        private final String referenceId;

        private EmailDeliveryPayload(
                String templateType,
                String recipientEmail,
                String subject,
                String bodyText,
                String bodyHtml,
                String referenceType,
                String referenceId
        ) {
            this.templateType = templateType;
            this.recipientEmail = recipientEmail;
            this.subject = subject;
            this.bodyText = bodyText;
            this.bodyHtml = bodyHtml;
            this.referenceType = referenceType;
            this.referenceId = referenceId;
        }
    }

    private void invokeFailureCallback(String category, String normalizedEmail, Runnable onFailure) {
        if (onFailure == null) {
            return;
        }
        try {
            onFailure.run();
        } catch (RuntimeException callbackEx) {
            log.warn("Failure callback failed for {} email to {}", category, maskEmail(normalizedEmail), callbackEx);
        }
    }

    private OrderEmailContext copyContext(OrderEmailContext source) {
        if (source == null) {
            return null;
        }
        List<OrderEmailLineItem> copiedItems = null;
        if (source.getItems() != null) {
            copiedItems = new ArrayList<>(source.getItems().size());
            for (OrderEmailLineItem item : source.getItems()) {
                if (item != null) {
                    copiedItems.add(new OrderEmailLineItem(
                            item.getProductName(),
                            item.getSelectedSpecs(),
                            item.getQuantity(),
                            item.getUnitPrice(),
                            item.getLineTotal()));
                }
            }
        }
        return new OrderEmailContext(
                source.getOrderNo(),
                source.getStatus(),
                source.getOriginalAmount(),
                source.getDiscountAmount(),
                source.getShippingFee(),
                source.getTotalAmount(),
                source.getTrackingCarrierName(),
                source.getTrackingCarrierCode(),
                source.getTrackingNumber(),
                copiedItems);
    }

    String renderBackInStockHtml(String brandName, String title, String productName, String productUrl) {
        return renderBackInStockHtml(brandName, title, productName, productUrl, null);
    }

    String renderBackInStockHtml(String brandName, String title, String productName, String productUrl, Locale locale) {
        String language = resolveLocaleLanguage(locale, title, productName);
        String langAttr = htmlLangAttr(language);
        String safeBrand = escapeHtml(brandName);
        String safeTitle = escapeHtml(title);
        String safeProductName = escapeHtml(productName);
        String safeProductUrl = escapeHtml(productUrl);
        String eyebrow = emailCopy(language, "BACK IN STOCK", "补货通知", "DE VUELTA EN STOCK");
        String headline = emailCopy(
                language,
                safeProductName + " is available again",
                safeProductName + " 现已恢复有货",
                safeProductName + " vuelve a estar disponible"
        );
        String bodyCopy = emailCopy(
                language,
                "Good news! <strong>" + safeProductName + "</strong> is back in stock. Order now while supplies last.",
                "好消息！<strong>" + safeProductName + "</strong> 已重新补货，库存有限，欢迎立即选购。",
                "¡Buenas noticias! <strong>" + safeProductName + "</strong> volvió a estar disponible. Haz tu pedido antes de que se agote."
        );
        String ctaLabel = emailCopy(language, "View product", "立即查看商品", "Ver producto");
        String footer = emailCopy(
                language,
                "You are receiving this email because you subscribed to a restock alert at " + brandName + ".",
                "您收到此邮件是因为您在 " + brandName + " 订阅了该商品的到货提醒。",
                "Recibiste este correo porque te suscribiste a una alerta de reposición en " + brandName + "."
        );
        return "<!doctype html>"
                + "<html lang=\"" + langAttr + "\"><head><meta charset=\"UTF-8\"/>"
                + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"/>"
                + "<title>" + safeTitle + "</title></head>"
                + "<body style=\"margin:0;background:#f6f8f6;font-family:Arial,Helvetica,sans-serif;color:#173f2b;\">"
                + "<div style=\"display:none;max-height:0;overflow:hidden;opacity:0;\">" + safeTitle + " — " + safeBrand + "</div>"
                + "<div style=\"max-width:560px;margin:0 auto;padding:28px 16px;\">"
                + "<div style=\"background:#ffffff;border:1px solid #e4ebe4;border-radius:10px;padding:28px 24px;\">"
                + "<div style=\"font-size:22px;font-weight:800;color:#ee4d2d;margin-bottom:6px;\">" + safeBrand + "</div>"
                + "<div style=\"font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#7a8a80;margin-bottom:16px;\">"
                + eyebrow + "</div>"
                + "<div style=\"font-size:18px;font-weight:700;margin-bottom:12px;color:#173f2b;\">" + headline + "</div>"
                + "<div style=\"font-size:15px;line-height:1.65;color:#3d4f44;margin-bottom:22px;\">"
                + bodyCopy
                + "</div>"
                + "<div style=\"margin:0 0 18px 0;\">"
                + "<a href=\"" + safeProductUrl + "\" style=\"display:inline-block;background:#ee4d2d;color:#ffffff;"
                + "text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:8px;\">"
                + ctaLabel + "</a>"
                + "</div>"
                + "<div style=\"font-size:12px;line-height:1.55;color:#7a8a80;border-top:1px solid #eef3ef;padding-top:14px;\">"
                + escapeHtml(footer)
                + "</div>"
                + "</div>"
                + "<div style=\"text-align:center;font-size:11px;color:#9aa79f;margin-top:14px;\">&copy; " + safeBrand + "</div>"
                + "</div></body></html>";
    }

    String renderHtml(String brandName, String title, String messageText) {
        return renderHtml(brandName, title, messageText, null);
    }

    String renderHtml(String brandName, String title, String messageText, OrderEmailContext context) {
        String language = detectEmailLanguage(title, messageText);
        String safeBrand = escapeHtml(brandName);
        String safeTitle = escapeHtml(title);
        String safeMessage = escapeHtml(messageText).replace("\n", "<br/>");
        String storefrontBaseUrl = storefrontBaseUrl();
        String ordersUrl = escapeHtml(storefrontBaseUrl + "/profile?tab=orders");
        String orderNo = context == null ? null : trimmedOrNull(context.getOrderNo());
        String trackUrlRaw = orderNo == null
                ? storefrontBaseUrl + "/track-order"
                : storefrontBaseUrl + "/track-order?orderNo=" + URLEncoder.encode(orderNo, StandardCharsets.UTF_8);
        String trackUrl = escapeHtml(trackUrlRaw);
        String eyebrow = emailCopy(language, "ORDER_UPDATE", "订单动态", "Actualización del pedido");
        String ordersCta = emailCopy(language, "View my orders", "查看我的订单", "Ver mis pedidos");
        String trackCta = emailCopy(language, "Track order", "物流查询", "Rastrear pedido");
        String footer = emailCopy(
                language,
                "You are receiving this email because there was an update on your " + brandName + " order. If you did not place this order, contact support from your account.",
                "您收到此邮件是因为您在 " + brandName + " 的订单状态有更新。如非本人操作，请通过账户联系客服。",
                "Recibiste este correo porque hubo una actualización en tu pedido de " + brandName + ". Si no realizaste este pedido, contacta a soporte desde tu cuenta."
        );
        String langAttr = htmlLangAttr(language);

        StringBuilder sections = new StringBuilder();
        if (orderNo != null) {
            String orderNoLabel = emailCopy(language, "Order", "订单号", "Pedido");
            sections.append("<div style=\"display:inline-block;background:#f3f7f4;border:1px solid #d5e0d7;border-radius:6px;"
                    + "padding:6px 10px;font-size:12px;font-weight:700;color:#173f2b;margin-bottom:16px;\">")
                    .append(orderNoLabel).append(" #").append(escapeHtml(orderNo))
                    .append("</div>");
        }

        if (context != null) {
            appendTrackingCard(sections, context, language);
            appendLineItemsTable(sections, context, language);
            appendTotalsBreakdown(sections, context, language);
        }

        return "<!doctype html>"
                + "<html lang=\"" + langAttr + "\"><head><meta charset=\"UTF-8\"/>"
                + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"/>"
                + "<title>" + safeTitle + "</title></head>"
                + "<body style=\"margin:0;background:#f6f8f6;font-family:Arial,Helvetica,sans-serif;color:#173f2b;\">"
                + "<div style=\"display:none;max-height:0;overflow:hidden;opacity:0;\">" + safeTitle + " — " + safeBrand + "</div>"
                + "<div style=\"max-width:600px;margin:0 auto;padding:28px 16px;\">"
                + "<div style=\"background:#ffffff;border:1px solid #e4ebe4;border-radius:10px;padding:28px 24px;\">"
                + "<div style=\"font-size:22px;font-weight:800;color:#ee4d2d;margin-bottom:6px;\">" + safeBrand + "</div>"
                + "<div style=\"font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#7a8a80;margin-bottom:16px;\">"
                + eyebrow + "</div>"
                + "<div style=\"font-size:18px;font-weight:700;margin-bottom:12px;color:#173f2b;\">" + safeTitle + "</div>"
                + "<div style=\"font-size:15px;line-height:1.65;color:#3d4f44;margin-bottom:20px;\">" + safeMessage + "</div>"
                + sections
                + "<div style=\"margin:0 0 18px 0;\">"
                + "<a href=\"" + ordersUrl + "\" style=\"display:inline-block;background:#ee4d2d;color:#ffffff;"
                + "text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:8px;margin-bottom:8px;\">"
                + ordersCta + "</a>"
                + "<a href=\"" + trackUrl + "\" style=\"display:inline-block;margin-left:10px;background:#ffffff;color:#173f2b;"
                + "text-decoration:none;font-weight:700;font-size:14px;padding:11px 16px;border-radius:8px;"
                + "border:1px solid #d5e0d7;margin-bottom:8px;\">" + trackCta + "</a>"
                + "</div>"
                + "<div style=\"font-size:12px;line-height:1.55;color:#7a8a80;border-top:1px solid #eef3ef;padding-top:14px;\">"
                + escapeHtml(footer)
                + "</div>"
                + "</div>"
                + "<div style=\"text-align:center;font-size:11px;color:#9aa79f;margin-top:14px;\">&copy; " + safeBrand + "</div>"
                + "</div></body></html>";
    }

    private void appendTrackingCard(StringBuilder out, OrderEmailContext context, String language) {
        String trackingNumber = trimmedOrNull(context.getTrackingNumber());
        String carrier = trimmedOrNull(context.getTrackingCarrierName());
        if (carrier == null) {
            carrier = trimmedOrNull(context.getTrackingCarrierCode());
        }
        if (trackingNumber == null && carrier == null) {
            return;
        }
        String heading = emailCopy(language, "Shipment Tracking", "物流追踪信息", "Seguimiento del envío");
        String carrierLabel = emailCopy(language, "Carrier", "承运商", "Paquetería");
        String numberLabel = emailCopy(language, "Tracking Number", "运单号", "Número de guía");
        out.append("<div style=\"background:#f4f9f5;border:1px solid #cfe2d4;border-radius:8px;padding:14px 16px;margin-bottom:20px;\">")
                .append("<div style=\"font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#124734;margin-bottom:8px;\">")
                .append(heading)
                .append("</div>");
        if (carrier != null) {
            out.append("<div style=\"font-size:13px;color:#2c4235;margin-bottom:4px;\"><strong>")
                    .append(carrierLabel).append(":</strong> ")
                    .append(escapeHtml(carrier))
                    .append("</div>");
        }
        if (trackingNumber != null) {
            out.append("<div style=\"font-size:13px;color:#2c4235;\"><strong>")
                    .append(numberLabel).append(":</strong> <span style=\"font-family:monospace;font-weight:700;\">")
                    .append(escapeHtml(trackingNumber))
                    .append("</span></div>");
        }
        out.append("</div>");
    }

    private void appendLineItemsTable(StringBuilder out, OrderEmailContext context, String language) {
        List<OrderEmailLineItem> items = context.getItems();
        if (items == null || items.isEmpty()) {
            return;
        }
        String itemHeader = emailCopy(language, "Item", "商品", "Producto");
        String qtyHeader = emailCopy(language, "Qty", "数量", "Cant.");
        String priceHeader = emailCopy(language, "Amount", "金额", "Importe");

        out.append("<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" width=\"100%\" "
                + "style=\"border-collapse:collapse;margin-bottom:18px;font-size:13px;\">")
                .append("<thead><tr>")
                .append("<th align=\"left\" style=\"padding:8px 6px;border-bottom:2px solid #e4ebe4;color:#5c6f63;font-weight:700;\">")
                .append(itemHeader).append("</th>")
                .append("<th align=\"center\" style=\"padding:8px 6px;border-bottom:2px solid #e4ebe4;color:#5c6f63;font-weight:700;width:54px;\">")
                .append(qtyHeader).append("</th>")
                .append("<th align=\"right\" style=\"padding:8px 6px;border-bottom:2px solid #e4ebe4;color:#5c6f63;font-weight:700;width:110px;\">")
                .append(priceHeader).append("</th>")
                .append("</tr></thead><tbody>");

        for (OrderEmailLineItem item : items) {
            if (item == null) {
                continue;
            }
            String safeName = escapeHtml(trimmedOrNull(item.getProductName()) == null ? "Item" : item.getProductName().trim());
            String safeSpecs = trimmedOrNull(item.getSelectedSpecs());
            BigDecimal lineTotal = item.getLineTotal();
            if (lineTotal == null && item.getUnitPrice() != null) {
                lineTotal = item.getUnitPrice().multiply(BigDecimal.valueOf(Math.max(1, item.getQuantity())));
            }
            out.append("<tr>")
                    .append("<td style=\"padding:10px 6px;border-bottom:1px solid #eef3ef;color:#173f2b;vertical-align:top;\">")
                    .append("<div style=\"font-weight:600;\">").append(safeName).append("</div>");
            if (safeSpecs != null) {
                out.append("<div style=\"font-size:12px;color:#7a8a80;margin-top:2px;\">")
                        .append(escapeHtml(safeSpecs))
                        .append("</div>");
            }
            out.append("</td>")
                    .append("<td align=\"center\" style=\"padding:10px 6px;border-bottom:1px solid #eef3ef;color:#3d4f44;vertical-align:top;\">")
                    .append(Math.max(1, item.getQuantity()))
                    .append("</td>")
                    .append("<td align=\"right\" style=\"padding:10px 6px;border-bottom:1px solid #eef3ef;color:#173f2b;font-weight:600;vertical-align:top;white-space:nowrap;\">")
                    .append(formatMxn(lineTotal))
                    .append("</td>")
                    .append("</tr>");
        }
        out.append("</tbody></table>");
    }

    private void appendTotalsBreakdown(StringBuilder out, OrderEmailContext context, String language) {
        if (context.getTotalAmount() == null && context.getOriginalAmount() == null) {
            return;
        }
        BigDecimal total = normalizeMoney(context.getTotalAmount() != null ? context.getTotalAmount() : context.getOriginalAmount());
        BigDecimal discount = normalizeMoney(context.getDiscountAmount());
        BigDecimal shipping = normalizeMoney(context.getShippingFee());
        BigDecimal subtotal = context.getOriginalAmount() != null
                ? normalizeMoney(context.getOriginalAmount())
                : total.subtract(shipping).add(discount).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);

        String subtotalLabel = emailCopy(language, "Subtotal", "商品小计", "Subtotal");
        String discountLabel = emailCopy(language, "Discount", "优惠减免", "Descuento");
        String shippingLabel = emailCopy(language, "Shipping", "运费", "Envío");
        String freeShipping = emailCopy(language, "Free", "免运费", "Gratis");
        String totalLabel = emailCopy(language, "Total", "订单总计", "Total");

        out.append("<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" width=\"100%\" "
                + "style=\"border-collapse:collapse;background:#fafcfa;border:1px solid #eef3ef;border-radius:8px;margin-bottom:20px;font-size:13px;\">")
                .append("<tbody>")
                .append("<tr><td style=\"padding:8px 12px;color:#5c6f63;\">").append(subtotalLabel)
                .append("</td><td align=\"right\" style=\"padding:8px 12px;color:#173f2b;white-space:nowrap;\">")
                .append(formatMxn(subtotal)).append("</td></tr>");

        if (discount.compareTo(BigDecimal.ZERO) > 0) {
            out.append("<tr><td style=\"padding:6px 12px;color:#5c6f63;\">").append(discountLabel)
                    .append("</td><td align=\"right\" style=\"padding:6px 12px;color:#15803d;font-weight:600;white-space:nowrap;\">-")
                    .append(formatMxn(discount)).append("</td></tr>");
        }

        out.append("<tr><td style=\"padding:6px 12px;color:#5c6f63;\">").append(shippingLabel)
                .append("</td><td align=\"right\" style=\"padding:6px 12px;color:#173f2b;white-space:nowrap;\">")
                .append(shipping.compareTo(BigDecimal.ZERO) == 0 ? freeShipping : formatMxn(shipping))
                .append("</td></tr>")
                .append("<tr><td style=\"padding:10px 12px;border-top:1px solid #e4ebe4;font-weight:700;font-size:14px;color:#173f2b;\">")
                .append(totalLabel)
                .append("</td><td align=\"right\" style=\"padding:10px 12px;border-top:1px solid #e4ebe4;font-weight:800;font-size:15px;color:#ee4d2d;white-space:nowrap;\">")
                .append(formatMxn(total)).append("</td></tr>")
                .append("</tbody></table>");
    }

    private String buildPlainText(String messageText, OrderEmailContext context) {
        if (context == null) {
            return messageText;
        }
        StringBuilder sb = new StringBuilder(messageText);
        String orderNo = trimmedOrNull(context.getOrderNo());
        if (orderNo != null) {
            sb.append("\n\nOrder: #").append(orderNo);
        }
        String trackingNumber = trimmedOrNull(context.getTrackingNumber());
        String carrier = trimmedOrNull(context.getTrackingCarrierName());
        if (carrier == null) {
            carrier = trimmedOrNull(context.getTrackingCarrierCode());
        }
        if (carrier != null || trackingNumber != null) {
            sb.append("\nTracking: ");
            if (carrier != null) {
                sb.append(carrier);
            }
            if (trackingNumber != null) {
                if (carrier != null) {
                    sb.append(" - ");
                }
                sb.append(trackingNumber);
            }
        }
        if (context.getTotalAmount() != null) {
            sb.append("\nTotal: ").append(formatMxn(context.getTotalAmount()));
        }
        if (orderNo != null) {
            sb.append("\nTrack order: ")
                    .append(storefrontBaseUrl())
                    .append("/track-order?orderNo=")
                    .append(URLEncoder.encode(orderNo, StandardCharsets.UTF_8));
        }
        return sb.toString();
    }

    private String resolveLocaleLanguage(Locale locale, String title, String fallbackSample) {
        if (locale != null && locale.getLanguage() != null && !locale.getLanguage().isBlank()) {
            String lang = locale.getLanguage().toLowerCase(Locale.ROOT);
            if ("zh".equals(lang)) {
                return "zh";
            }
            if ("es".equals(lang)) {
                return "es";
            }
            return "en";
        }
        return detectEmailLanguage(title, fallbackSample);
    }

    private String htmlLangAttr(String language) {
        return "zh".equals(language) ? "zh-CN" : ("es".equals(language) ? "es-MX" : "en");
    }

    private String formatMxn(BigDecimal amount) {
        BigDecimal normalized = normalizeMoney(amount);
        return "$" + normalized.toPlainString() + " MXN";
    }

    private BigDecimal normalizeMoney(BigDecimal value) {
        if (value == null || value.compareTo(BigDecimal.ZERO) < 0) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private String detectEmailLanguage(String title, String messageText) {
        String sample = ((title == null ? "" : title) + " " + (messageText == null ? "" : messageText)).trim();
        if (sample.isEmpty()) {
            return "en";
        }
        for (int i = 0; i < sample.length(); i++) {
            char ch = sample.charAt(i);
            if (Character.UnicodeScript.of(ch) == Character.UnicodeScript.HAN) {
                return "zh";
            }
        }
        String lower = sample.toLowerCase(Locale.ROOT);
        if (lower.contains("pedido")
                || lower.contains("pago")
                || lower.contains("envío")
                || lower.contains("envio")
                || lower.contains("reembolso")
                || lower.contains("guía")
                || lower.contains("guia")
                || lower.contains("stock") && lower.contains("vuelta")) {
            return "es";
        }
        return "en";
    }

    private String emailCopy(String language, String en, String zh, String es) {
        if ("zh".equals(language)) {
            return zh;
        }
        if ("es".equals(language)) {
            return es;
        }
        return en;
    }

    private String storefrontOrdersUrl() {
        return storefrontBaseUrl() + "/profile?tab=orders";
    }

    private String storefrontTrackUrl() {
        return storefrontBaseUrl() + "/track-order";
    }

    private String storefrontBaseUrl() {
        String configured = trimmedOrNull(storefrontBaseUrlConfig);
        if (configured == null) {
            configured = trimmedOrNull(System.getProperty("app.storefront-base-url"));
        }
        if (configured == null) {
            configured = trimmedOrNull(System.getenv("STOREFRONT_BASE_URL"));
        }
        if (configured == null) {
            configured = DEFAULT_STOREFRONT_BASE_URL;
        }
        int end = configured.length();
        while (end > 0 && configured.charAt(end - 1) == '/') {
            end--;
        }
        return end == configured.length() ? configured : configured.substring(0, end);
    }

    private List<MailAccountProperties.Account> randomizedConfiguredAccounts() {
        List<MailAccountProperties.Account> accounts = configuredAccounts();
        if (accounts.isEmpty()) {
            return accounts;
        }
        Collections.shuffle(accounts);
        return accounts;
    }

    private List<MailAccountProperties.Account> configuredAccounts() {
        if (mailAccountProperties.getAccounts() == null) {
            return Collections.emptyList();
        }
        List<MailAccountProperties.Account> configured = mailAccountProperties.getAccounts();
        List<MailAccountProperties.Account> valid = new ArrayList<>(configured.size());
        for (MailAccountProperties.Account account : configured) {
            if (!isBlank(account.getHost())
                    && account.getPort() != null && account.getPort() > 0
                    && !isBlank(account.getUsername())
                    && !isBlank(account.getPassword())
                    && !isBlank(account.getFrom())) {
                valid.add(account);
            }
        }
        return valid;
    }

    private JavaMailSenderImpl mailSenderFor(MailAccountProperties.Account account) {
        return mailSenderCache.computeIfAbsent(accountCacheKey(account), ignored -> createMailSender(account));
    }

    JavaMailSenderImpl createMailSender(MailAccountProperties.Account account) {
        JavaMailSenderImpl sender = new JavaMailSenderImpl();
        sender.setHost(account.getHost().trim());
        sender.setPort(account.getPort());
        sender.setUsername(account.getUsername().trim());
        sender.setPassword(account.getPassword().trim());
        sender.setProtocol("smtp");
        sender.setDefaultEncoding("UTF-8");

        Properties properties = sender.getJavaMailProperties();
        properties.put("mail.smtp.auth", "true");
        properties.put("mail.smtp.ssl.enable", Boolean.toString(account.isSsl()));
        properties.put("mail.smtp.starttls.enable", Boolean.toString(account.isStarttls()));
        properties.put("mail.smtp.connectiontimeout", "8000");
        properties.put("mail.smtp.timeout", "8000");
        properties.put("mail.smtp.writetimeout", "8000");
        return sender;
    }

    private String accountCacheKey(MailAccountProperties.Account account) {
        return normalizeForKey(account.getHost())
                + "|" + account.getPort()
                + "|" + normalizeForKey(account.getUsername())
                + "|" + normalizeForKey(account.getFrom())
                + "|" + account.isSsl()
                + "|" + account.isStarttls()
                + "|" + Integer.toHexString(account.getPassword().trim().hashCode());
    }

    private String normalizeEmail(String email) {
        if (email == null) {
            return null;
        }
        String trimmed = email.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        String normalized = trimmed.toLowerCase(Locale.ROOT);
        return EMAIL_PATTERN.matcher(normalized).matches() ? normalized : null;
    }

    private String normalizeForKey(String value) {
        return value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    }

    private String brandName() {
        String configuredBrand = mailAccountProperties.getBrandName();
        if (configuredBrand == null) {
            return "ShopMX";
        }
        String normalizedBrand = configuredBrand.trim();
        return normalizedBrand.isEmpty() ? "ShopMX" : normalizedBrand;
    }

    private String maskEmail(String value) {
        String email = normalizeEmail(value);
        if (email == null) {
            return "";
        }
        int at = email.indexOf('@');
        if (at <= 1) {
            return "***" + email.substring(at);
        }
        return email.charAt(0) + "***" + email.substring(at);
    }

    private String escapeHtml(String value) {
        if (value == null) {
            return "";
        }
        boolean requiresEscaping = false;
        for (int i = 0; i < value.length(); i++) {
            char character = value.charAt(i);
            if (character == '&' || character == '<' || character == '>'
                    || character == '"' || character == '\'') {
                requiresEscaping = true;
                break;
            }
        }
        if (!requiresEscaping) {
            return value;
        }
        return value
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    private String trimmedOrNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
