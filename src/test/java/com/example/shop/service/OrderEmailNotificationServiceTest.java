package com.example.shop.service;

import com.example.shop.config.EmailAsyncConfig;
import com.example.shop.config.MailAccountProperties;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicInteger;

import javax.mail.Session;
import javax.mail.internet.MimeMessage;

import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSenderImpl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OrderEmailNotificationServiceTest {
    @Test
    void trySendOrderStatusEmailReturnsFalseWhenNoMailAccountsAreConfigured() {
        MailAccountProperties properties = new MailAccountProperties();
        properties.setAccounts(List.of());
        OrderEmailNotificationService service = new OrderEmailNotificationService(properties);

        assertEquals(false, service.trySendOrderStatusEmail("customer@example.com", "Order shipped", "Your order shipped."));
    }

    @Test
    void trySendOrderStatusEmailRejectsMalformedEmailBeforeUsingMailAccount() {
        MailAccountProperties properties = new MailAccountProperties();
        MailAccountProperties.Account account = new MailAccountProperties.Account();
        account.setHost("smtp.example.com");
        account.setPort(465);
        account.setUsername("no-reply@example.com");
        account.setPassword("mail-password");
        account.setFrom("no-reply@example.com");
        properties.setAccounts(List.of(account));
        OrderEmailNotificationService service = new OrderEmailNotificationService(properties);

        assertEquals(false, service.trySendOrderStatusEmail("not-an-email", "Order shipped", "Your order shipped."));
    }

    @Test
    void renderHtmlBuildsCommercialTemplateWithEscapedContentAndStorefrontCtas() {
        MailAccountProperties properties = new MailAccountProperties();
        properties.setBrandName("ShopMX");
        OrderEmailNotificationService service = new OrderEmailNotificationService(properties);
        ReflectionTestUtils.setField(service, "storefrontBaseUrlConfig", "https://shop.example.com/");

        String html = service.renderHtml(
                "ShopMX",
                "Order <shipped>",
                "Tracking for order A&B is ready.\nOpen your account.");

        assertTrue(html.contains("<!doctype html>"));
        assertTrue(html.contains("UTF-8"));
        assertTrue(html.contains("viewport"));
        assertTrue(html.contains("ShopMX"));
        assertTrue(html.contains("Order &lt;shipped&gt;"));
        assertTrue(html.contains("A&amp;B"));
        assertTrue(html.contains("<br/>"));
        assertTrue(html.contains("https://shop.example.com/profile?tab=orders"));
        assertTrue(html.contains("https://shop.example.com/track-order"));
        assertTrue(html.contains("View my orders"));
        assertTrue(html.contains("Track order"));
        assertFalse(html.contains("Order <shipped>"));
        assertFalse(html.contains("A&B is ready"));
    }

    @Test
    void sourceUsesMultipartMimeMessageHelperForHtmlAlternativeBodies() throws Exception {
        String source = Files.readString(
                Path.of("src/main/java/com/example/shop/service/OrderEmailNotificationService.java"),
                StandardCharsets.UTF_8);
        String loginSource = Files.readString(
                Path.of("src/main/java/com/example/shop/service/EmailLoginService.java"),
                StandardCharsets.UTF_8);
        assertTrue(source.contains("new MimeMessageHelper(message, true, \"UTF-8\")"));
        assertTrue(loginSource.contains("new MimeMessageHelper(message, true, \"UTF-8\")"));
        assertFalse(source.contains("new MimeMessageHelper(message, \"UTF-8\")"));
    }

    @Test
    void renderHtmlLocalizesCtasForChineseAndSpanishBodies() {
        OrderEmailNotificationService service = new OrderEmailNotificationService(new MailAccountProperties());
        ReflectionTestUtils.setField(service, "storefrontBaseUrlConfig", "https://shop.example.com");

        String zh = service.renderHtml("ShopMX", "订单已发货", "订单 SO1 已发货。");
        assertTrue(zh.contains("查看我的订单"));
        assertTrue(zh.contains("物流查询"));
        assertTrue(zh.contains("lang=\"zh-CN\""));

        String es = service.renderHtml("ShopMX", "Pedido enviado", "El pedido SO1 ha sido enviado.");
        assertTrue(es.contains("Ver mis pedidos"));
        assertTrue(es.contains("Rastrear pedido"));
        assertTrue(es.contains("lang=\"es-MX\""));
    }

    @Test
    void renderHtmlWithOrderEmailContextRendersItemsTotalsTrackingAndDeepLinkInEnZhEs() {
        OrderEmailNotificationService service = new OrderEmailNotificationService(new MailAccountProperties());
        ReflectionTestUtils.setField(service, "storefrontBaseUrlConfig", "https://shop.example.com/");

        Order order = new Order();
        order.setOrderNo("SO-2026-888");
        order.setStatus("SHIPPED");
        order.setOriginalAmount(new BigDecimal("450.00"));
        order.setDiscountAmount(new BigDecimal("50.00"));
        order.setShippingFee(new BigDecimal("35.00"));
        order.setTotalAmount(new BigDecimal("435.00"));
        order.setTrackingCarrierName("DHL Express");
        order.setTrackingCarrierCode("DHL");
        order.setTrackingNumber("TRK-888-XYZ");

        OrderItem item = new OrderItem();
        item.setProductId(10L);
        item.setProductNameSnapshot("Salmon <Kibble> 2kg");
        item.setSelectedSpecs("{\"Size\":\"2kg\"}");
        item.setQuantity(2);
        item.setPrice(new BigDecimal("225.00"));

        OrderEmailNotificationService.OrderEmailContext ctx =
                OrderEmailNotificationService.OrderEmailContext.from(order, List.of(item));

        String enHtml = service.renderHtml("ShopMX", "Order shipped", "Your order is on the way.", ctx);
        assertTrue(enHtml.contains("https://shop.example.com/track-order?orderNo=SO-2026-888"));
        assertTrue(enHtml.contains("Order #SO-2026-888"));
        assertTrue(enHtml.contains("Shipment Tracking"));
        assertTrue(enHtml.contains("DHL Express"));
        assertTrue(enHtml.contains("TRK-888-XYZ"));
        assertTrue(enHtml.contains("Salmon &lt;Kibble&gt; 2kg"));
        assertTrue(enHtml.contains("$450.00 MXN"));
        assertTrue(enHtml.contains("-$50.00 MXN"));
        assertTrue(enHtml.contains("$35.00 MXN"));
        assertTrue(enHtml.contains("$435.00 MXN"));
        assertFalse(enHtml.contains("Salmon <Kibble> 2kg"));

        String zhHtml = service.renderHtml("ShopMX", "订单已发货", "您的订单已发出。", ctx);
        assertTrue(zhHtml.contains("物流追踪信息"));
        assertTrue(zhHtml.contains("商品小计"));
        assertTrue(zhHtml.contains("优惠减免"));
        assertTrue(zhHtml.contains("订单总计"));
        assertTrue(zhHtml.contains("https://shop.example.com/track-order?orderNo=SO-2026-888"));

        String esHtml = service.renderHtml("ShopMX", "Pedido enviado", "Tu pedido va en camino.", ctx);
        assertTrue(esHtml.contains("Seguimiento del envío"));
        assertTrue(esHtml.contains("Paquetería"));
        assertTrue(esHtml.contains("Descuento"));
        assertTrue(esHtml.contains("https://shop.example.com/track-order?orderNo=SO-2026-888"));
    }

    @Test
    void renderBackInStockHtmlSupportsEnZhEsAndBackwardsCompatibleSignature() {
        OrderEmailNotificationService service = new OrderEmailNotificationService(new MailAccountProperties());

        String defaultEn = service.renderBackInStockHtml(
                "ShopMX",
                "Back in stock: Cat Tree",
                "Cat Tree",
                "https://shop.example.com/products/42");
        assertTrue(defaultEn.contains("lang=\"en\""));
        assertTrue(defaultEn.contains("BACK IN STOCK"));
        assertTrue(defaultEn.contains("View product"));

        String zh = service.renderBackInStockHtml(
                "ShopMX",
                "商品已补货：猫爬架",
                "猫爬架",
                "https://shop.example.com/products/42",
                Locale.SIMPLIFIED_CHINESE);
        assertTrue(zh.contains("lang=\"zh-CN\""));
        assertTrue(zh.contains("补货通知"));
        assertTrue(zh.contains("立即查看商品"));

        String es = service.renderBackInStockHtml(
                "ShopMX",
                "De vuelta en stock: Rascador",
                "Rascador",
                "https://shop.example.com/products/42",
                Locale.forLanguageTag("es-MX"));
        assertTrue(es.contains("lang=\"es-MX\""));
        assertTrue(es.contains("DE VUELTA EN STOCK"));
        assertTrue(es.contains("Ver producto"));

        assertFalse(service.trySendOrderStatusEmail("customer@example.com", "Order shipped", "Shipped", null));
        assertFalse(service.trySendBackInStockEmail("customer@example.com", "Cat Tree", 42L, Locale.SIMPLIFIED_CHINESE));
    }

    @Test
    void asyncExecutorOffloadsEmailDispatchAndHandlesQueueRejectionSafely() {
        MailAccountProperties properties = new MailAccountProperties();
        MailAccountProperties.Account account = new MailAccountProperties.Account();
        account.setHost("smtp.example.com");
        account.setPort(465);
        account.setUsername("no-reply@example.com");
        account.setPassword("mail-password");
        account.setFrom("no-reply@example.com");
        properties.setAccounts(List.of(account));

        List<Runnable> queued = new ArrayList<>();
        Executor capturingExecutor = queued::add;
        OrderEmailNotificationService asyncService = new OrderEmailNotificationService(properties, capturingExecutor);

        assertTrue(asyncService.trySendOrderStatusEmail("buyer@example.com", "Order shipped", "Your package is on the way."));
        assertTrue(asyncService.trySendBackInStockEmail("buyer@example.com", "Cat Tree", 42L));
        assertTrue(asyncService.trySendAbandonedCartReminderEmail(
                "buyer@example.com", "Alex", 2, new BigDecimal("320.00"), "Cat Tree"));
        assertEquals(3, queued.size());

        Executor rejectingExecutor = task -> {
            throw new RejectedExecutionException("queue full");
        };
        OrderEmailNotificationService saturatedService = new OrderEmailNotificationService(properties, rejectingExecutor);
        assertFalse(saturatedService.trySendOrderStatusEmail("buyer@example.com", "Order shipped", "Your package is on the way."));
        assertFalse(saturatedService.trySendBackInStockEmail("buyer@example.com", "Cat Tree", 42L));
        assertFalse(saturatedService.trySendAbandonedCartReminderEmail(
                "buyer@example.com", "Alex", 2, new BigDecimal("320.00"), "Cat Tree"));

        EmailAsyncConfig config = new EmailAsyncConfig(2, 4, 200, 10);
        ThreadPoolTaskExecutor executor = config.emailNotificationExecutor();
        try {
            assertEquals(2, executor.getCorePoolSize());
            assertEquals(4, executor.getMaxPoolSize());
            assertEquals("email-notify-", executor.getThreadNamePrefix());
        } finally {
            executor.shutdown();
        }
    }

    @Test
    void renderAbandonedCartReminderHtmlEscapesContentAndLocalizesCta() {
        OrderEmailNotificationService service = new OrderEmailNotificationService(new MailAccountProperties());
        ReflectionTestUtils.setField(service, "storefrontBaseUrlConfig", "https://shop.example.com/");

        String enHtml = service.renderAbandonedCartReminderHtml(
                "ShopMX",
                "Items waiting in your cart",
                "Alex <Dog>",
                3,
                new BigDecimal("499.50"),
                "Salmon & Rice",
                "https://shop.example.com/cart",
                Locale.ENGLISH);
        assertTrue(enHtml.contains("CART REMINDER"));
        assertTrue(enHtml.contains("Alex &lt;Dog&gt;"));
        assertTrue(enHtml.contains("Salmon &amp; Rice"));
        assertTrue(enHtml.contains("$499.50 MXN"));
        assertTrue(enHtml.contains("https://shop.example.com/cart"));

        String esHtml = service.renderAbandonedCartReminderHtml(
                "ShopMX",
                "Tienes artículos esperando en tu carrito",
                "Sofia",
                1,
                new BigDecimal("199.00"),
                "Rascador",
                "https://shop.example.com/cart",
                Locale.forLanguageTag("es-MX"));
        assertTrue(esHtml.contains("lang=\"es-MX\""));
        assertTrue(esHtml.contains("Completar mi pedido"));
    }

    @Test
    void abandonedCartReminderInvokesOnFailureCallbackOnAsyncSmtpFailureAndSkipsOnSuccess() {
        MailAccountProperties properties = new MailAccountProperties();
        MailAccountProperties.Account account = new MailAccountProperties.Account();
        account.setHost("smtp.example.com");
        account.setPort(465);
        account.setUsername("no-reply@example.com");
        account.setPassword("mail-password");
        account.setFrom("no-reply@example.com");
        properties.setAccounts(List.of(account));

        List<Runnable> queued = new ArrayList<>();
        OrderEmailNotificationService failingService = new OrderEmailNotificationService(properties, queued::add) {
            @Override
            JavaMailSenderImpl createMailSender(MailAccountProperties.Account ignored) {
                return new JavaMailSenderImpl() {
                    @Override
                    public MimeMessage createMimeMessage() {
                        return new MimeMessage((Session) null);
                    }

                    @Override
                    public void send(MimeMessage mimeMessage) {
                        throw new MailSendException("SMTP timeout");
                    }
                };
            }
        };

        AtomicInteger failureCalls = new AtomicInteger(0);
        boolean queuedResult = failingService.trySendAbandonedCartReminderEmail(
                "buyer@example.com", "Alex", 2, new BigDecimal("320.00"), "Cat Tree",
                failureCalls::incrementAndGet);
        assertTrue(queuedResult);
        assertEquals(0, failureCalls.get());
        assertEquals(1, queued.size());

        queued.get(0).run();
        assertEquals(1, failureCalls.get());

        // Callback exception must be contained and not crash worker thread
        boolean queuedWithThrowingCallback = failingService.trySendAbandonedCartReminderEmail(
                "buyer@example.com", "Alex", 2, new BigDecimal("320.00"), "Cat Tree",
                Locale.ENGLISH,
                () -> {
                    failureCalls.incrementAndGet();
                    throw new IllegalStateException("callback boom");
                });
        assertTrue(queuedWithThrowingCallback);
        queued.get(1).run();
        assertEquals(2, failureCalls.get());

        // Successful async SMTP delivery must NOT invoke onFailure
        List<Runnable> successQueue = new ArrayList<>();
        OrderEmailNotificationService succeedingService = new OrderEmailNotificationService(properties, successQueue::add) {
            @Override
            JavaMailSenderImpl createMailSender(MailAccountProperties.Account ignored) {
                return new JavaMailSenderImpl() {
                    @Override
                    public MimeMessage createMimeMessage() {
                        return new MimeMessage((Session) null);
                    }

                    @Override
                    public void send(MimeMessage mimeMessage) {
                        // no-op simulated SMTP success
                    }
                };
            }
        };
        AtomicInteger successFailureCalls = new AtomicInteger(0);
        assertTrue(succeedingService.trySendAbandonedCartReminderEmail(
                "buyer@example.com", "Alex", 2, new BigDecimal("320.00"), "Cat Tree",
                successFailureCalls::incrementAndGet));
        assertEquals(1, successQueue.size());
        successQueue.get(0).run();
        assertEquals(0, successFailureCalls.get());

        // RejectedExecutionException invokes onFailure and returns false
        Executor rejectingExecutor = task -> {
            throw new RejectedExecutionException("queue full");
        };
        OrderEmailNotificationService saturatedService = new OrderEmailNotificationService(properties, rejectingExecutor);
        AtomicInteger rejectedFailureCalls = new AtomicInteger(0);
        assertFalse(saturatedService.trySendAbandonedCartReminderEmail(
                "buyer@example.com", "Alex", 2, new BigDecimal("320.00"), "Cat Tree",
                rejectedFailureCalls::incrementAndGet));
        assertEquals(1, rejectedFailureCalls.get());
    }

    @Test
    void recordsOutboxFailuresOnSmtpFailureAndExecutorRejectionAndSupportsSyncReplay() {
        MailAccountProperties properties = new MailAccountProperties();
        MailAccountProperties.Account account = new MailAccountProperties.Account();
        account.setHost("smtp.example.com");
        account.setPort(465);
        account.setUsername("no-reply@example.com");
        account.setPassword("mail-password");
        account.setFrom("no-reply@example.com");
        properties.setAccounts(List.of(account));

        EmailDeliveryOutboxService outbox = org.mockito.Mockito.mock(EmailDeliveryOutboxService.class);
        OrderEmailNotificationService syncFailing = new OrderEmailNotificationService(properties) {
            @Override
            JavaMailSenderImpl createMailSender(MailAccountProperties.Account ignored) {
                return new JavaMailSenderImpl() {
                    @Override
                    public MimeMessage createMimeMessage() {
                        return new MimeMessage((Session) null);
                    }

                    @Override
                    public void send(MimeMessage mimeMessage) {
                        throw new MailSendException("SMTP down");
                    }
                };
            }
        };
        syncFailing.setEmailDeliveryOutboxService(outbox);

        OrderEmailNotificationService.OrderEmailContext ctx = new OrderEmailNotificationService.OrderEmailContext();
        ctx.setOrderNo("SO-2026-999");
        assertFalse(syncFailing.trySendOrderStatusEmail("buyer@example.com", "Order paid", "Thanks!", ctx));
        org.mockito.Mockito.verify(outbox).recordFailure(
                org.mockito.ArgumentMatchers.eq("ORDER_STATUS"),
                org.mockito.ArgumentMatchers.eq("buyer@example.com"),
                org.mockito.ArgumentMatchers.contains("Order paid"),
                org.mockito.ArgumentMatchers.contains("Thanks!"),
                org.mockito.ArgumentMatchers.contains("<!doctype html>"),
                org.mockito.ArgumentMatchers.eq("ORDER"),
                org.mockito.ArgumentMatchers.eq("SO-2026-999"),
                org.mockito.ArgumentMatchers.contains("SMTP down"));

        // RejectedExecutionException records outbox failure too
        Executor rejectingExecutor = task -> {
            throw new RejectedExecutionException("queue saturated");
        };
        OrderEmailNotificationService rejectedService = new OrderEmailNotificationService(properties, rejectingExecutor);
        rejectedService.setEmailDeliveryOutboxService(outbox);
        assertFalse(rejectedService.trySendBackInStockEmail("buyer@example.com", "Cat Tree", 42L));
        org.mockito.Mockito.verify(outbox).recordFailure(
                org.mockito.ArgumentMatchers.eq("BACK_IN_STOCK"),
                org.mockito.ArgumentMatchers.eq("buyer@example.com"),
                org.mockito.ArgumentMatchers.contains("Cat Tree"),
                org.mockito.ArgumentMatchers.contains("Cat Tree"),
                org.mockito.ArgumentMatchers.contains("<!doctype html>"),
                org.mockito.ArgumentMatchers.eq("PRODUCT"),
                org.mockito.ArgumentMatchers.eq("42"),
                org.mockito.ArgumentMatchers.contains("queue saturated"));

        // Replay succeeds synchronously using stored text/html
        AtomicInteger sentCount = new AtomicInteger(0);
        OrderEmailNotificationService replayService = new OrderEmailNotificationService(properties) {
            @Override
            JavaMailSenderImpl createMailSender(MailAccountProperties.Account ignored) {
                return new JavaMailSenderImpl() {
                    @Override
                    public MimeMessage createMimeMessage() {
                        return new MimeMessage((Session) null);
                    }

                    @Override
                    public void send(MimeMessage mimeMessage) {
                        sentCount.incrementAndGet();
                    }
                };
            }
        };
        com.example.shop.entity.EmailDeliveryLog logEntry = new com.example.shop.entity.EmailDeliveryLog();
        logEntry.setId(7L);
        logEntry.setTemplateType("ORDER_STATUS");
        logEntry.setRecipientEmail("buyer@example.com");
        logEntry.setSubject("ShopMX - Order paid");
        logEntry.setBodyText("Thanks!");
        logEntry.setBodyHtml("<html><body>Thanks!</body></html>");
        OrderEmailNotificationService.EmailReplayResult okResult = replayService.replayEmailDelivery(logEntry);
        assertTrue(okResult.isSucceeded());
        assertNull(okResult.getErrorMessage());
        assertEquals(1, sentCount.get());

        // Replay with failing SMTP returns failed result containing real SMTP error message
        OrderEmailNotificationService.EmailReplayResult failResult = syncFailing.replayEmailDelivery(logEntry);
        assertFalse(failResult.isSucceeded());
        assertNotNull(failResult.getErrorMessage());
        assertTrue(failResult.getErrorMessage().contains("SMTP down"));
    }
}
