package com.example.shop.controller;

import com.example.shop.config.MailAccountProperties;
import com.example.shop.dto.SeckillCampaignResponse;
import com.example.shop.dto.SeckillCampaignWriteRequest;
import com.example.shop.dto.SeckillItemWriteRequest;
import com.example.shop.entity.EmailDeliveryLog;
import com.example.shop.entity.InventoryStockLedger;
import com.example.shop.entity.Product;
import com.example.shop.entity.SeckillCampaign;
import com.example.shop.entity.User;
import com.example.shop.repository.EmailDeliveryLogRepository;
import com.example.shop.repository.InventoryStockLedgerRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SeckillCampaignRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.BrandService;
import com.example.shop.service.CategoryService;
import com.example.shop.service.CouponService;
import com.example.shop.service.EmailDeliveryOutboxService;
import com.example.shop.service.InventoryStockLedgerService;
import com.example.shop.service.LogisticsCarrierService;
import com.example.shop.service.NotificationService;
import com.example.shop.service.OrderEmailNotificationService;
import com.example.shop.service.OrderItemService;
import com.example.shop.service.OrderService;
import com.example.shop.service.PaymentService;
import com.example.shop.service.PetBirthdayCouponService;
import com.example.shop.service.PetGalleryService;
import com.example.shop.service.ProductQuestionService;
import com.example.shop.service.ProductService;
import com.example.shop.service.ProductUrlImportService;
import com.example.shop.service.ReviewService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SchedulerLeaseService;
import com.example.shop.service.SeckillService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import javax.mail.Session;
import javax.mail.internet.MimeMessage;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round9OpsAdminHardeningTest {

    private AdminRoleService adminRoleService;
    private SecurityAuditLogService auditLogService;
    private RuntimeConfigService runtimeConfig;
    private AdminController adminController;

    @BeforeEach
    void setUp() {
        adminRoleService = mock(AdminRoleService.class);
        auditLogService = mock(SecurityAuditLogService.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        adminController = new AdminController(
                mock(UserService.class),
                mock(OrderService.class),
                mock(OrderItemService.class),
                mock(BrandService.class),
                mock(CategoryService.class),
                mock(ProductService.class),
                mock(ProductQuestionService.class),
                mock(ProductUrlImportService.class),
                mock(ReviewService.class),
                mock(CouponService.class),
                mock(NotificationService.class),
                mock(PetBirthdayCouponService.class),
                mock(PetGalleryService.class),
                mock(PaymentService.class),
                mock(LogisticsCarrierService.class),
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                runtimeConfig
        );
    }

    @Test
    void scheduledRetryWorkerRespectsLeaseClaimsAtomicallyAndPersistsRealSmtpErrors() {
        EmailDeliveryLogRepository repo = mock(EmailDeliveryLogRepository.class);
        EmailDeliveryOutboxService outboxService = new EmailDeliveryOutboxService();
        ReflectionTestUtils.setField(outboxService, "emailDeliveryLogRepository", repo);

        EmailDeliveryLog rowOk = emailLog(1L, EmailDeliveryLog.STATUS_PENDING_RETRY, 1, 3, "ok@example.com");
        EmailDeliveryLog rowFail = emailLog(2L, EmailDeliveryLog.STATUS_PENDING_RETRY, 2, 3, "fail@example.com");
        EmailDeliveryLog rowContended = emailLog(3L, EmailDeliveryLog.STATUS_PENDING_RETRY, 1, 3, "contended@example.com");

        when(repo.findDueRetries(eq(EmailDeliveryLog.STATUS_PENDING_RETRY), any(LocalDateTime.class), any(Pageable.class)))
                .thenReturn(List.of(rowOk, rowFail, rowContended));
        when(repo.claimForAutoRetry(eq(1L), eq(EmailDeliveryLog.STATUS_PENDING_RETRY), eq(EmailDeliveryLog.STATUS_RETRYING), any()))
                .thenReturn(1);
        when(repo.claimForAutoRetry(eq(2L), eq(EmailDeliveryLog.STATUS_PENDING_RETRY), eq(EmailDeliveryLog.STATUS_RETRYING), any()))
                .thenReturn(1);
        when(repo.claimForAutoRetry(eq(3L), eq(EmailDeliveryLog.STATUS_PENDING_RETRY), eq(EmailDeliveryLog.STATUS_RETRYING), any()))
                .thenReturn(0);
        when(repo.findById(1L)).thenReturn(Optional.of(rowOk));
        when(repo.findById(2L)).thenReturn(Optional.of(rowFail));
        when(repo.save(any(EmailDeliveryLog.class))).thenAnswer(inv -> inv.getArgument(0));

        MailAccountProperties properties = singleMailAccount();
        AtomicInteger attempts = new AtomicInteger(0);
        OrderEmailNotificationService emailService = new OrderEmailNotificationService(properties) {
            @Override
            public EmailReplayResult replayEmailDelivery(EmailDeliveryLog entry) {
                attempts.incrementAndGet();
                if (Long.valueOf(1L).equals(entry.getId())) {
                    return EmailReplayResult.ok();
                }
                return EmailReplayResult.failed("MailSendException: 451 4.3.0 Temporary SMTP greylisting");
            }
        };
        ReflectionTestUtils.setField(emailService, "emailDeliveryOutboxService", outboxService);

        SchedulerLeaseService leaseService = new SchedulerLeaseService();
        ReflectionTestUtils.setField(emailService, "schedulerLeaseService", leaseService);

        // First scheduled invocation acquires lease and processes row 1 (SENT) & row 2 (FAILED at attempt 3), skips contended row 3
        emailService.scheduledRetryDueEmailDeliveries();
        assertEquals(2, attempts.get());
        assertEquals(EmailDeliveryLog.STATUS_SENT, rowOk.getStatus());
        assertNull(rowOk.getLastError());
        assertEquals(2, rowOk.getAttemptCount());

        assertEquals(EmailDeliveryLog.STATUS_FAILED, rowFail.getStatus());
        assertEquals(3, rowFail.getAttemptCount());
        assertNull(rowFail.getNextRetryAt());
        assertEquals("MailSendException: 451 4.3.0 Temporary SMTP greylisting", rowFail.getLastError());
        verify(repo).recoverStaleRetryingToPending(
                eq(EmailDeliveryLog.STATUS_RETRYING), eq(EmailDeliveryLog.STATUS_PENDING_RETRY), any(), any());

        // Immediate second scheduled invocation is skipped because local lease is still active
        emailService.scheduledRetryDueEmailDeliveries();
        assertEquals(2, attempts.get());
    }

    @Test
    void abandonedCartAsyncFailureSkipsOnFailureCallbackWhenDurablyQueuedInOutbox() {
        MailAccountProperties properties = singleMailAccount();
        List<Runnable> queue = new ArrayList<>();
        OrderEmailNotificationService failingService = new OrderEmailNotificationService(properties, queue::add) {
            @Override
            protected Object clone() throws CloneNotSupportedException {
                return super.clone();
            }
        };
        // Use subclass overriding createMailSender? Package-private createMailSender is in service package,
        // so construct via reflection or real failing SMTP account? Use invalid host + mock outbox!
        // Instead, test with an executor and mocked outbox where send fails due to MailSendException from unreachable port
        // Better: inject a failing JavaMailSenderImpl directly into mailSenderCache!
        JavaMailSenderImpl failingSender = new JavaMailSenderImpl() {
            @Override
            public MimeMessage createMimeMessage() {
                return new MimeMessage((Session) null);
            }

            @Override
            public void send(MimeMessage mimeMessage) {
                throw new MailSendException("SMTP 421 Service temporarily unavailable");
            }
        };
        @SuppressWarnings("unchecked")
        Map<String, JavaMailSenderImpl> cache =
                (Map<String, JavaMailSenderImpl>) ReflectionTestUtils.getField(failingService, "mailSenderCache");
        assertNotNull(cache);
        MailAccountProperties.Account account = properties.getAccounts().get(0);
        String cacheKey = ReflectionTestUtils.invokeMethod(failingService, "accountCacheKey", account);
        assertNotNull(cacheKey);
        cache.put(cacheKey, failingSender);

        EmailDeliveryOutboxService outbox = mock(EmailDeliveryOutboxService.class);
        ReflectionTestUtils.setField(failingService, "emailDeliveryOutboxService", outbox);

        // Case 1: outbox persists PENDING_RETRY -> onFailure MUST NOT run
        EmailDeliveryLog queuedLog = emailLog(10L, EmailDeliveryLog.STATUS_PENDING_RETRY, 1, 3, "buyer@example.com");
        when(outbox.recordFailure(eq("ABANDONED_CART"), eq("buyer@example.com"), anyString(), anyString(),
                anyString(), eq("CART"), isNull(), contains("SMTP 421")))
                .thenReturn(queuedLog);

        AtomicBoolean cooldownReleased = new AtomicBoolean(false);
        assertTrue(failingService.trySendAbandonedCartReminderEmail(
                "buyer@example.com", "Alex", 2, new BigDecimal("250.00"), "Cat Bed",
                () -> cooldownReleased.set(true)));
        assertEquals(1, queue.size());
        queue.get(0).run();
        assertFalse(cooldownReleased.get(), "onFailure must not run when email is durably persisted to outbox as PENDING_RETRY");

        // Case 2: outbox persistence fails (throws / returns null) -> onFailure MUST run
        when(outbox.recordFailure(eq("ABANDONED_CART"), eq("buyer2@example.com"), anyString(), anyString(),
                anyString(), eq("CART"), isNull(), contains("SMTP 421")))
                .thenThrow(new RuntimeException("DB unavailable"));

        AtomicBoolean fallbackReleased = new AtomicBoolean(false);
        assertTrue(failingService.trySendAbandonedCartReminderEmail(
                "buyer2@example.com", "Sam", 1, new BigDecimal("99.00"), "Dog Toy",
                () -> fallbackReleased.set(true)));
        assertEquals(2, queue.size());
        queue.get(1).run();
        assertTrue(fallbackReleased.get(), "onFailure must run when outbox persistence did not occur");
    }

    @Test
    void emailDeliveryDetailReplayBatchReplayAndPurgeEnforceRbacConflictAndAudit() {
        EmailDeliveryOutboxService outboxService = mock(EmailDeliveryOutboxService.class);
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);
        adminController.setEmailDeliveryOutboxService(outboxService);
        adminController.setOrderEmailNotificationService(emailService);

        Authentication auth = adminAuth(7L, "ops-admin");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/admin/email-deliveries/batch-replay");

        // 1. GET /admin/email-deliveries/{id} requires alerts permission and returns safe detail
        when(adminRoleService.hasPermission(7L, AdminRoleService.ALERTS_PAGE_PERMISSION)).thenReturn(true);
        EmailDeliveryLog failedEntry = emailLog(11L, EmailDeliveryLog.STATUS_FAILED, 2, 3, "buyer@example.com");
        failedEntry.setBodyText("Order confirmed text");
        failedEntry.setBodyHtml("<p>Order confirmed html</p>");
        when(outboxService.findById(11L)).thenReturn(Optional.of(failedEntry));
        when(outboxService.toDeliveryDetail(failedEntry)).thenReturn(Map.of(
                "id", 11L, "bodyText", "Order confirmed text", "bodyHtml", "<p>Order confirmed html</p>",
                "hasText", true, "hasHtml", true));
        ResponseEntity<?> detailResp = adminController.getEmailDeliveryDetail(11L, auth, request);
        assertEquals(200, detailResp.getStatusCodeValue());
        Map<?, ?> detailBody = assertInstanceOf(Map.class, detailResp.getBody());
        assertEquals("Order confirmed text", detailBody.get("bodyText"));

        // 2. POST /admin/email-deliveries/{id}/replay requires alerts:resolve (NOT read-only alerts)
        when(adminRoleService.hasPermission(7L, AdminRoleService.ALERTS_RESOLVE_PERMISSION)).thenReturn(false);
        ResponseStatusException forbiddenReplay = assertThrows(ResponseStatusException.class,
                () -> adminController.replayEmailDelivery(11L, auth, request));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenReplay.getStatus());

        when(adminRoleService.hasPermission(7L, AdminRoleService.ALERTS_RESOLVE_PERMISSION)).thenReturn(true);

        // Rejects SENT and RETRYING with 409 Conflict
        EmailDeliveryLog sentEntry = emailLog(12L, EmailDeliveryLog.STATUS_SENT, 1, 3, "sent@example.com");
        EmailDeliveryLog retryingEntry = emailLog(13L, EmailDeliveryLog.STATUS_RETRYING, 1, 3, "retrying@example.com");
        when(outboxService.findById(12L)).thenReturn(Optional.of(sentEntry));
        when(outboxService.findById(13L)).thenReturn(Optional.of(retryingEntry));

        assertEquals(409, adminController.replayEmailDelivery(12L, auth, request).getStatusCodeValue());
        assertEquals(409, adminController.replayEmailDelivery(13L, auth, request).getStatusCodeValue());
        verify(emailService, never()).replayEmailDelivery(sentEntry);
        verify(emailService, never()).replayEmailDelivery(retryingEntry);

        // Records REAL SMTP error on replay failure
        when(outboxService.claimForManualReplay(11L)).thenReturn(true);
        when(emailService.replayEmailDelivery(failedEntry))
                .thenReturn(OrderEmailNotificationService.EmailReplayResult.failed("MailSendException: 550 5.1.1 User unknown"));
        EmailDeliveryLog updatedFailed = emailLog(11L, EmailDeliveryLog.STATUS_FAILED, 3, 3, "buyer@example.com");
        updatedFailed.setLastError("MailSendException: 550 5.1.1 User unknown");
        when(outboxService.markReplayed(11L, false, "MailSendException: 550 5.1.1 User unknown"))
                .thenReturn(updatedFailed);
        when(outboxService.toDeliveryItem(updatedFailed)).thenReturn(Map.of(
                "id", 11L, "status", "FAILED", "lastError", "MailSendException: 550 5.1.1 User unknown"));

        ResponseEntity<?> failedReplayResp = adminController.replayEmailDelivery(11L, auth, request);
        assertEquals(200, failedReplayResp.getStatusCodeValue());
        Map<?, ?> failedReplayBody = assertInstanceOf(Map.class, failedReplayResp.getBody());
        assertEquals(Boolean.FALSE, failedReplayBody.get("replayed"));
        assertEquals("MailSendException: 550 5.1.1 User unknown", failedReplayBody.get("lastError"));

        // 3. POST /admin/email-deliveries/batch-replay enforces max 50 IDs, skips SENT/RETRYING, audits EMAIL_DELIVERY_BATCH_REPLAY
        List<Long> fiftyOneIds = LongStream.rangeClosed(1, 51).boxed().collect(Collectors.toList());
        assertEquals(400, adminController.batchReplayEmailDeliveries(Map.of("ids", fiftyOneIds), auth, request).getStatusCodeValue());

        EmailDeliveryLog okEntry = emailLog(14L, EmailDeliveryLog.STATUS_PENDING_RETRY, 1, 3, "retry@example.com");
        EmailDeliveryLog okUpdated = emailLog(14L, EmailDeliveryLog.STATUS_SENT, 2, 3, "retry@example.com");
        when(outboxService.findById(14L)).thenReturn(Optional.of(okEntry));
        when(outboxService.claimForManualReplay(14L)).thenReturn(true);
        when(emailService.replayEmailDelivery(okEntry))
                .thenReturn(OrderEmailNotificationService.EmailReplayResult.ok());
        when(outboxService.markReplayed(14L, true, null)).thenReturn(okUpdated);

        ResponseEntity<?> batchResp = adminController.batchReplayEmailDeliveries(
                Map.of("ids", List.of(12, 13, 14, 11)), auth, request);
        assertEquals(200, batchResp.getStatusCodeValue());
        Map<?, ?> batchBody = assertInstanceOf(Map.class, batchResp.getBody());
        assertEquals(4, batchBody.get("requested"));
        assertEquals(1, batchBody.get("replayed"));
        assertEquals(2, batchBody.get("skipped"));
        assertEquals(1, batchBody.get("failed"));
        List<?> batchResults = assertInstanceOf(List.class, batchBody.get("results"));
        assertEquals(4, batchResults.size());
        verify(auditLogService).record(eq("EMAIL_DELIVERY_BATCH_REPLAY"), eq("SUCCESS"), eq(auth),
                eq("EMAIL_DELIVERY"), isNull(), eq(request), anyString(),
                eq("requested=4,replayed=1,skipped=2,failed=1"));

        // 4. DELETE /admin/email-deliveries/purge requires alerts:purge, validates params, audits EMAIL_DELIVERY_PURGE
        when(adminRoleService.hasPermission(7L, AdminRoleService.ALERTS_PURGE_PERMISSION)).thenReturn(false);
        assertThrows(ResponseStatusException.class,
                () -> adminController.purgeEmailDeliveries(30, "SENT", auth, request));

        when(adminRoleService.hasPermission(7L, AdminRoleService.ALERTS_PURGE_PERMISSION)).thenReturn(true);
        assertEquals(400, adminController.purgeEmailDeliveries(0, "SENT", auth, request).getStatusCodeValue());
        assertEquals(400, adminController.purgeEmailDeliveries(30, "PENDING_RETRY", auth, request).getStatusCodeValue());

        when(outboxService.purgeDeliveries(30, "SENT")).thenReturn(9);
        ResponseEntity<?> purgeResp = adminController.purgeEmailDeliveries(30, "sent", auth, request);
        assertEquals(200, purgeResp.getStatusCodeValue());
        Map<?, ?> purgeBody = assertInstanceOf(Map.class, purgeResp.getBody());
        assertEquals(9, purgeBody.get("deleted"));
        assertEquals(30, purgeBody.get("olderThanDays"));
        assertEquals("SENT", purgeBody.get("status"));
        verify(auditLogService).record(eq("EMAIL_DELIVERY_PURGE"), eq("SUCCESS"), eq(auth),
                eq("EMAIL_DELIVERY"), isNull(), eq(request), anyString(),
                eq("olderThanDays=30,status=SENT,deleted=9"));
    }

    @Test
    void seckillCreateAndUpdateEnforceSeckillStatusPermissionViaRepositoryLookup() {
        SeckillService seckillService = mock(SeckillService.class);
        SeckillCampaignRepository campaignRepository = mock(SeckillCampaignRepository.class);
        AdminSeckillController seckillController = new AdminSeckillController(
                seckillService, adminRoleService, auditLogService);
        seckillController.setSeckillCampaignRepository(campaignRepository);

        Authentication auth = adminAuth(8L, "merch-ops");
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/admin/seckill/campaigns/40");

        when(adminRoleService.hasPermission(8L, AdminRoleService.SECKILL_WRITE_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(8L, AdminRoleService.SECKILL_STATUS_PERMISSION)).thenReturn(false);

        SeckillCampaignWriteRequest publishReq = sampleSeckillWriteRequest("PUBLISHED");
        ResponseStatusException forbiddenCreate = assertThrows(ResponseStatusException.class,
                () -> seckillController.create(publishReq, auth, request));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenCreate.getStatus());
        verify(seckillService, never()).createCampaign(any());

        // Existing PUBLISHED campaign: keeping status=PUBLISHED succeeds with seckill:write only
        SeckillCampaign existingPublished = new SeckillCampaign();
        existingPublished.setId(40L);
        existingPublished.setStatus("PUBLISHED");
        when(campaignRepository.findById(40L)).thenReturn(Optional.of(existingPublished));

        SeckillCampaignResponse updatedResp = new SeckillCampaignResponse();
        updatedResp.setId(40L);
        updatedResp.setTitle("Flash");
        updatedResp.setStatus("PUBLISHED");
        when(seckillService.updateCampaign(40L, publishReq)).thenReturn(updatedResp);

        ResponseEntity<?> sameStatusUpdate = seckillController.update(40L, publishReq, auth, request);
        assertEquals(200, sameStatusUpdate.getStatusCodeValue());

        // Changing status PUBLISHED -> PAUSED or PUBLISHED -> null without seckill:status is forbidden
        assertThrows(ResponseStatusException.class,
                () -> seckillController.update(40L, sampleSeckillWriteRequest("PAUSED"), auth, request));
        assertThrows(ResponseStatusException.class,
                () -> seckillController.update(40L, sampleSeckillWriteRequest(null), auth, request));
        verify(seckillService, times(1)).updateCampaign(eq(40L), any());

        // Granting seckill:status allows the transition
        when(adminRoleService.hasPermission(8L, AdminRoleService.SECKILL_STATUS_PERMISSION)).thenReturn(true);
        SeckillCampaignWriteRequest pauseReq = sampleSeckillWriteRequest("PAUSED");
        SeckillCampaignResponse pausedResp = new SeckillCampaignResponse();
        pausedResp.setId(40L);
        pausedResp.setStatus("PAUSED");
        when(seckillService.updateCampaign(40L, pauseReq)).thenReturn(pausedResp);

        ResponseEntity<?> pauseResult = seckillController.update(40L, pauseReq, auth, request);
        assertEquals(200, pauseResult.getStatusCodeValue());
    }

    @Test
    @SuppressWarnings("unchecked")
    void crossSkuInventoryLedgerAndStreamingCsvExportEnrichProductMetadataCapAt5000AndAudit() throws Exception {
        InventoryStockLedgerRepository ledgerRepo = mock(InventoryStockLedgerRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        InventoryStockLedgerService ledgerService = new InventoryStockLedgerService();
        ReflectionTestUtils.setField(ledgerService, "inventoryStockLedgerRepository", ledgerRepo);
        ReflectionTestUtils.setField(ledgerService, "productRepository", productRepo);
        adminController.setInventoryStockLedgerService(ledgerService);

        Authentication auth = adminAuth(9L, "inv-ops");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/admin/inventory/ledger");

        when(adminRoleService.hasPermission(9L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(false);
        assertThrows(ResponseStatusException.class,
                () -> adminController.getInventoryStockLedger("ORDER_RESERVE", null, null, null, 0, 20, auth, request));
        assertThrows(ResponseStatusException.class,
                () -> adminController.exportInventoryStockLedger("ORDER_RESERVE", null, null, null, auth, request));

        when(adminRoleService.hasPermission(9L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);
        when(runtimeConfig.getInt("admin.inventory.ledger-export-max-rows", 5000)).thenReturn(5000);

        // Validation guards
        assertThrows(ResponseStatusException.class,
                () -> adminController.getInventoryStockLedger(null, 0L, null, null, 0, 20, auth, request));
        assertThrows(ResponseStatusException.class,
                () -> adminController.getInventoryStockLedger(null, null, "2026-12-10", "2026-12-01", 0, 20, auth, request));

        InventoryStockLedger m1 = new InventoryStockLedger();
        m1.setId(101L);
        m1.setProductId(50L);
        m1.setEventType("ORDER_RESERVE");
        m1.setDelta(-2);
        m1.setStockBefore(20);
        m1.setStockAfter(18);
        m1.setReferenceType("ORDER");
        m1.setReferenceId("SO-9001");
        m1.setActorName("CHECKOUT");
        m1.setReason("Order checkout");
        m1.setCreatedAt(LocalDateTime.of(2026, 12, 2, 10, 30));

        InventoryStockLedger m2 = new InventoryStockLedger();
        m2.setId(102L);
        m2.setProductId(51L);
        m2.setEventType("BATCH_ADJUST");
        m2.setDelta(10);
        m2.setStockBefore(5);
        m2.setStockAfter(15);
        m2.setReferenceType("ADMIN");
        m2.setReferenceId("batch-7");
        m2.setActorName("ops");
        m2.setReason("=CMD|restock");
        m2.setCreatedAt(LocalDateTime.of(2026, 12, 2, 11, 0));

        Product p50 = new Product();
        p50.setId(50L);
        p50.setName("Deluxe Cat Tower");
        p50.setVariantsList(List.of(Map.of("sku", "CAT-TOWER-XL", "price", "899.00")));

        Product p51 = new Product();
        p51.setId(51L);
        p51.setName("Organic Dog Treats");

        when(productRepo.findAllById(any())).thenReturn(List.of(p50, p51));
        when(ledgerRepo.findAll(any(Specification.class), eq(PageRequest.of(0, 100,
                org.springframework.data.domain.Sort.by(
                        org.springframework.data.domain.Sort.Order.desc("createdAt"),
                        org.springframework.data.domain.Sort.Order.desc("id"))))))
                .thenReturn(new PageImpl<>(List.of(m2, m1), PageRequest.of(0, 100), 2));

        // 1. Paginated endpoint caps size at 100 and enriches productName + sku
        ResponseEntity<Map<String, Object>> pageResp = adminController.getInventoryStockLedger(
                "order_reserve", null, "2026-12-01", "2026-12-02", 0, 500, auth, request);
        assertEquals(200, pageResp.getStatusCodeValue());
        Map<String, Object> pageBody = pageResp.getBody();
        assertNotNull(pageBody);
        assertEquals(100, pageBody.get("size"));
        assertEquals(2L, pageBody.get("total"));
        assertEquals(1, pageBody.get("totalPages"));
        List<Map<String, Object>> items = (List<Map<String, Object>>) pageBody.get("items");
        assertEquals(2, items.size());
        assertEquals("Organic Dog Treats", items.get(0).get("productName"));
        assertEquals("SKU-51", items.get(0).get("sku"));
        assertEquals("Deluxe Cat Tower", items.get(1).get("productName"));
        assertEquals("CAT-TOWER-XL", items.get(1).get("sku"));

        // 2. Streaming CSV export sets headers, caps at 5,000 rows (X-Export-Truncated=true), escapes CSV formula, audits INVENTORY
        Page<InventoryStockLedger> exportFirstPage = new PageImpl<>(
                List.of(m2, m1), PageRequest.of(0, 500), 5_200L);
        when(ledgerRepo.findAll(any(Specification.class), any(Pageable.class)))
                .thenAnswer(inv -> {
                    Pageable pageable = inv.getArgument(1);
                    if (pageable.getPageNumber() == 0) {
                        return exportFirstPage;
                    }
                    return Page.empty(pageable);
                });

        ResponseEntity<StreamingResponseBody> exportResp = adminController.exportInventoryStockLedger(
                null, null, "2026-12-01T00:00:00", "2026-12-02T23:59:59", auth, request);
        assertEquals(200, exportResp.getStatusCodeValue());
        assertEquals("attachment; filename=\"inventory-ledger-export.csv\"",
                exportResp.getHeaders().getFirst(HttpHeaders.CONTENT_DISPOSITION));
        assertEquals("true", exportResp.getHeaders().getFirst("X-Export-Truncated"));
        assertEquals("5000", exportResp.getHeaders().getFirst("X-Export-Row-Count"));
        verify(auditLogService).record(eq("INVENTORY_LEDGER_EXPORT"), eq("SUCCESS"), eq(auth),
                eq("INVENTORY"), isNull(), eq(request), eq("Inventory stock ledger exported"),
                contains("truncated=true"));

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        assertNotNull(exportResp.getBody());
        exportResp.getBody().writeTo(out);
        String csv = out.toString(StandardCharsets.UTF_8);
        assertTrue(csv.startsWith("\uFEFFID,CreatedAt,ProductId,ProductName,SKU,EventType,Delta,StockBefore,StockAfter"));
        assertTrue(csv.contains("Deluxe Cat Tower"));
        assertTrue(csv.contains("CAT-TOWER-XL"));
        assertTrue(csv.contains("SKU-51"));
        assertTrue(csv.contains("'=CMD|restock"));
    }

    private static MailAccountProperties singleMailAccount() {
        MailAccountProperties properties = new MailAccountProperties();
        MailAccountProperties.Account account = new MailAccountProperties.Account();
        account.setHost("smtp.example.com");
        account.setPort(465);
        account.setUsername("no-reply@example.com");
        account.setPassword("secret");
        account.setFrom("no-reply@example.com");
        properties.setAccounts(List.of(account));
        return properties;
    }

    private static EmailDeliveryLog emailLog(Long id, String status, int attempts, int maxAttempts, String recipient) {
        EmailDeliveryLog log = new EmailDeliveryLog();
        log.setId(id);
        log.setTemplateType("ORDER_STATUS");
        log.setRecipientEmail(recipient);
        log.setSubject("ShopMX - Update #" + id);
        log.setBodyText("Update text");
        log.setStatus(status);
        log.setAttemptCount(attempts);
        log.setMaxAttempts(maxAttempts);
        log.setCreatedAt(LocalDateTime.now().minusHours(1));
        log.setUpdatedAt(LocalDateTime.now().minusMinutes(10));
        return log;
    }

    private static SeckillCampaignWriteRequest sampleSeckillWriteRequest(String status) {
        SeckillCampaignWriteRequest req = new SeckillCampaignWriteRequest();
        req.setTitle("Flash Sale");
        req.setStatus(status);
        req.setStartAt(LocalDateTime.of(2026, 12, 10, 10, 0));
        req.setEndAt(LocalDateTime.of(2026, 12, 10, 12, 0));
        SeckillItemWriteRequest item = new SeckillItemWriteRequest();
        item.setProductId(10L);
        item.setSeckillPrice(new BigDecimal("19.90"));
        item.setQuota(10);
        item.setLimitPerUser(1);
        req.setItems(List.of(item));
        return req;
    }

    private static Authentication adminAuth(Long id, String username) {
        User user = new User();
        user.setId(id);
        user.setUsername(username);
        user.setPassword("encoded");
        user.setRole("ADMIN");
        UserDetailsImpl principal = UserDetailsImpl.build(user);
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
