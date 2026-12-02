package com.example.shop.service;

import com.example.shop.config.RequestCorrelationFilter;
import com.example.shop.dto.ClientErrorReportRequest;
import com.example.shop.dto.SystemAlertBatchActionResponse;
import com.example.shop.dto.SystemAlertPurgeResponse;
import com.example.shop.repository.AdminAnalyticsRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;

import javax.sql.DataSource;
import java.sql.Connection;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SystemAlertServiceTest {

    @Test
    void masksSensitiveValuesAndNormalizesFingerprintBeforeWriting() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        SystemAlertService service = service(jdbcTemplate, runtimeConfig);

        service.recordSecurityEvent(
                "ERROR",
                "payment/webhook",
                "Stripe webhook failed",
                "Webhook rejected token=raw-token-12345 password=raw-password",
                "payment:SO20260524123456789:" + "abcdef0123456789abcdef0123456789",
                "Authorization Bearer abcdefghijklmnop; callback-secret=raw-callback-secret");

        verify(jdbcTemplate).update(
                startsWith("INSERT INTO system_alerts"),
                eq("ERROR"),
                eq(SystemAlertService.STATUS_OPEN),
                eq("SECURITY"),
                eq("PAYMENT_WEBHOOK"),
                eq("Stripe webhook failed"),
                eq("Webhook rejected token=****** password=******"),
                eq("payment:{orderno}:{id}"),
                eq("Authorization Bearer ******; callback-secret=******"));
    }

    @Test
    void clientErrorReportsAreSanitizedAndRecordedAsFrontendAlerts() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        SystemAlertService service = service(jdbcTemplate, runtimeConfig);
        ClientErrorReportRequest report = new ClientErrorReportRequest();
        report.setContext("Checkout.submit");
        report.setName("TypeError");
        report.setMessage("TypeError: payment token=raw-token-12345 password=raw-password");
        report.setPath("/checkout/123?email=buyer@example.com&token=raw");
        report.setUserAgent("Mozilla/5.0 email=owner@example.com");
        report.setSource("frontend");
        report.setOccurredAt("2026-06-10T05:30:00.000Z");
        report.setComponentStack("at Checkout email=owner@example.com");
        report.setStack("TypeError: failed Authorization Bearer abcdefghijklmnop");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/errors");
        request.setAttribute(RequestCorrelationFilter.REQUEST_ID_ATTRIBUTE, "req-client-1");

        service.recordClientError(report, request);

        ArgumentCaptor<String> fingerprint = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> metadata = ArgumentCaptor.forClass(String.class);
        verify(jdbcTemplate).update(
                startsWith("INSERT INTO system_alerts"),
                eq("WARNING"),
                eq(SystemAlertService.STATUS_OPEN),
                eq("CLIENT"),
                eq("FRONTEND"),
                eq("Client error: Checkout.submit"),
                eq("TypeError: payment token=****** password=******"),
                fingerprint.capture(),
                metadata.capture());
        assertTrue(fingerprint.getValue().contains("client-error:checkout.submit"));
        assertTrue(fingerprint.getValue().contains("path=/checkout/{id}"));
        assertFalse(fingerprint.getValue().contains("raw-token"));
        assertTrue(metadata.getValue().contains("path=/checkout/{id}"));
        assertTrue(metadata.getValue().contains("requestId=req-client-1"));
        assertTrue(metadata.getValue().contains("email=******"));
        assertTrue(metadata.getValue().contains("Authorization Bearer ******"));
        assertFalse(metadata.getValue().contains("owner@example.com"));
        assertFalse(metadata.getValue().contains("raw-token"));
    }

    @Test
    void disabledClientErrorAlertsSkipDatabaseWrites() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        when(runtimeConfig.getBoolean("alerts.client-error.enabled", true)).thenReturn(false);
        SystemAlertService service = service(jdbcTemplate, runtimeConfig);
        ClientErrorReportRequest report = new ClientErrorReportRequest();
        report.setContext("Cart.load");
        report.setMessage("Failed");

        service.recordClientError(report, new MockHttpServletRequest("POST", "/errors"));

        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void batchActionsNormalizeIdsAndMaskActorBeforeWriting() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        SystemAlertService service = service(jdbcTemplate, runtimeConfig);
        when(jdbcTemplate.update(
                startsWith("UPDATE system_alerts SET status = ?, resolved_at"),
                any(),
                any(),
                any(),
                any(),
                any(),
                any())).thenReturn(2);

        SystemAlertBatchActionResponse response = service.resolveBatch(List.of(3L, 2L, 2L, -1L, 1L), "admin password=secret");

        assertEquals("RESOLVE", response.getAction());
        assertEquals(5, response.getRequestedCount());
        assertEquals(2, response.getIgnoredCount());
        assertEquals(3, response.getMaxBatchSize());
        assertEquals(List.of(3L, 2L, 1L), response.getIds());
        assertEquals(2, response.getUpdatedCount());
        verify(jdbcTemplate).update(
                startsWith("UPDATE system_alerts SET status = ?, resolved_at"),
                eq(SystemAlertService.STATUS_RESOLVED),
                eq("admin password=******"),
                eq(3L),
                eq(2L),
                eq(1L),
                eq(SystemAlertService.STATUS_RESOLVED));
    }

    @Test
    void batchActionsRejectOversizedIdSetsBeforeWriting() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        SystemAlertService service = service(jdbcTemplate, runtimeConfig);

        assertThrows(IllegalArgumentException.class,
                () -> service.resolveBatch(List.of(3L, 2L, 2L, -1L, 1L, 4L), "admin"));

        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void searchAndPurgeRespectConfiguredLimits() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        SystemAlertService service = service(jdbcTemplate, runtimeConfig);
        when(jdbcTemplate.update(anyString(), eq(SystemAlertService.STATUS_RESOLVED), any(LocalDateTime.class)))
                .thenReturn(7);

        service.search("open", "critical", "database", 99);
        SystemAlertPurgeResponse purge = service.purgeResolved(999);

        verify(jdbcTemplate).query(
                anyString(),
                any(org.springframework.jdbc.core.RowMapper.class),
                eq(SystemAlertService.STATUS_OPEN),
                eq(SystemAlertService.STATUS_OPEN),
                eq("CRITICAL"),
                eq("CRITICAL"),
                eq("DATABASE"),
                eq("DATABASE"),
                eq(5));
        assertEquals(10, purge.getRetentionDays());
        assertEquals(7, purge.getDeletedCount());
        assertTrue(purge.getPurgedBefore().contains("T"));
    }

    @Test
    void searchTreatsBlankSeverityAndCategoryAsUnfiltered() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        SystemAlertService service = service(jdbcTemplate, runtimeConfig);

        service.search("open", " ", "", 25);

        verify(jdbcTemplate).query(
                anyString(),
                any(org.springframework.jdbc.core.RowMapper.class),
                eq(SystemAlertService.STATUS_OPEN),
                eq(SystemAlertService.STATUS_OPEN),
                eq(null),
                eq(null),
                eq(null),
                eq(null),
                eq(5));
    }

    @Test
    void summaryUsesOneStatusAndSeverityAggregateQuery() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        when(jdbcTemplate.queryForList(startsWith("SELECT status, severity, COUNT(*)")))
                .thenReturn(List.of(
                        Map.of("status", SystemAlertService.STATUS_OPEN, "severity", "HIGH", "total", 2L),
                        Map.of("status", SystemAlertService.STATUS_OPEN, "severity", "WARNING", "total", 1L),
                        Map.of("status", SystemAlertService.STATUS_ACKNOWLEDGED, "severity", "HIGH", "total", 3L),
                        Map.of("status", SystemAlertService.STATUS_RESOLVED, "severity", "ERROR", "total", 4L)));
        SystemAlertService service = service(jdbcTemplate, runtimeConfig);

        var response = service.summary();

        assertEquals(3L, response.getOpenCount());
        assertEquals(3L, response.getAcknowledgedCount());
        assertEquals(4L, response.getResolvedCount());
        assertEquals(Map.of("HIGH", 2L, "WARNING", 1L), response.getOpenBySeverity());
        verify(jdbcTemplate).queryForList(startsWith("SELECT status, severity, COUNT(*)"));
        verify(jdbcTemplate, never()).queryForObject(startsWith("SELECT COUNT(*)"), eq(Long.class), org.mockito.ArgumentMatchers.any());
    }

    private RuntimeConfigService runtimeConfig() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getBoolean("alerts.security.enabled", true)).thenReturn(true);
        when(runtimeConfig.getBoolean("alerts.exception.enabled", true)).thenReturn(true);
        when(runtimeConfig.getBoolean("alerts.client-error.enabled", true)).thenReturn(true);
        when(runtimeConfig.getInt("alerts.admin.search-max-rows", 1000)).thenReturn(5);
        when(runtimeConfig.getInt("alerts.admin.batch-action-max-size", 200)).thenReturn(3);
        when(runtimeConfig.getInt("alerts.admin.retention-max-days", 3650)).thenReturn(10);
        return runtimeConfig;
    }

    @SuppressWarnings("unchecked")
    private SystemAlertService service(JdbcTemplate jdbcTemplate, RuntimeConfigService runtimeConfig) {
        return new SystemAlertService(
                jdbcTemplate,
                runtimeConfig,
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void runSelfCheckRecordsFingerprintedProactiveCommerceHealthAlerts() throws Exception {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        when(runtimeConfig.getInt("alerts.self-check.memory-used-percent", 90)).thenReturn(101);
        when(runtimeConfig.getInt("alerts.self-check.disk-used-percent", 90)).thenReturn(101);
        when(runtimeConfig.getInt("alerts.self-check.commerce.critical-stock-threshold", 5)).thenReturn(5);
        when(runtimeConfig.getInt("alerts.self-check.commerce.refunding-stuck-minutes", 10)).thenReturn(10);
        when(runtimeConfig.getInt("alerts.self-check.commerce.reconcile-stuck-minutes", 60)).thenReturn(60);
        when(runtimeConfig.getInt("alerts.self-check.commerce.shipment-sla-hours", 48)).thenReturn(48);

        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.isValid(2)).thenReturn(true);
        ObjectProvider<DataSource> dsProvider = mock(ObjectProvider.class);
        when(dsProvider.getIfAvailable()).thenReturn(dataSource);

        AdminAnalyticsRepository analyticsRepository = mock(AdminAnalyticsRepository.class);
        ObjectProvider<AdminAnalyticsRepository> analyticsProvider = mock(ObjectProvider.class);
        when(analyticsProvider.getIfAvailable()).thenReturn(analyticsRepository);

        Instant fixedNow = Instant.parse("2026-06-15T12:00:00Z");
        LocalDateTime now = LocalDateTime.of(2026, 6, 15, 12, 0);
        when(analyticsRepository.highDemandLowStockSummary(5)).thenReturn(Map.of(
                "affectedSkuCount", 3L,
                "oosSkuCount", 2L,
                "activeAlertCount", 9L));
        when(analyticsRepository.stuckPaymentsSummary(now.minusMinutes(10), now.minusMinutes(60))).thenReturn(Map.of(
                "stuckRefundingCount", 1L,
                "stuckReconcileCount", 2L));
        when(analyticsRepository.countOverduePendingShipmentOrders(now.minusHours(48))).thenReturn(4L);

        SystemAlertService service = new SystemAlertService(
                jdbcTemplate,
                runtimeConfig,
                dsProvider,
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                analyticsProvider,
                mock(ObjectProvider.class));
        service.setClock(Clock.fixed(fixedNow, ZoneOffset.UTC));

        service.runSelfCheck();

        verify(jdbcTemplate).update(
                startsWith("INSERT INTO system_alerts"),
                eq("WARNING"),
                eq(SystemAlertService.STATUS_OPEN),
                eq("SELF_CHECK"),
                eq(SystemAlertService.CATEGORY_COMMERCE_OOS_HIGH_DEMAND),
                eq("High-demand SKUs are out of stock or critical"),
                anyString(),
                eq("self-check:commerce:oos-high-demand"),
                eq("affectedSkus=3, oosSkus=2, activeAlerts=9, stockThreshold=5"));

        verify(jdbcTemplate).update(
                startsWith("INSERT INTO system_alerts"),
                eq("ERROR"),
                eq(SystemAlertService.STATUS_OPEN),
                eq("SELF_CHECK"),
                eq(SystemAlertService.CATEGORY_COMMERCE_PAYMENT_STUCK),
                eq("Payments stuck in REFUNDING or RECONCILE_REQUIRED"),
                anyString(),
                eq("self-check:commerce:payment-stuck"),
                eq("stuckRefunding=1, stuckReconcile=2, refundingMinutes=10, reconcileMinutes=60"));

        verify(jdbcTemplate).update(
                startsWith("INSERT INTO system_alerts"),
                eq("WARNING"),
                eq(SystemAlertService.STATUS_OPEN),
                eq("SELF_CHECK"),
                eq(SystemAlertService.CATEGORY_COMMERCE_SHIPMENT_SLA_OVERDUE),
                eq("Pending shipments exceeded fulfillment SLA"),
                anyString(),
                eq("self-check:commerce:shipment-sla-overdue"),
                eq("overdueOrders=4, slaHours=48"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void scheduledSelfCheckUsesDistributedSchedulerLeaseAndHandlesAbsentAnalyticsRepository() throws Exception {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        when(runtimeConfig.getBoolean("alerts.self-check.enabled", true)).thenReturn(true);
        when(runtimeConfig.getLong("alerts.self-check.lease-seconds", 55L)).thenReturn(55L);
        when(runtimeConfig.getInt("alerts.self-check.memory-used-percent", 90)).thenReturn(101);
        when(runtimeConfig.getInt("alerts.self-check.disk-used-percent", 90)).thenReturn(101);

        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.isValid(2)).thenReturn(true);
        ObjectProvider<DataSource> dsProvider = mock(ObjectProvider.class);
        when(dsProvider.getIfAvailable()).thenReturn(dataSource);

        SchedulerLeaseService leaseService = mock(SchedulerLeaseService.class);
        ObjectProvider<SchedulerLeaseService> leaseProvider = mock(ObjectProvider.class);
        when(leaseProvider.getIfAvailable()).thenReturn(leaseService);

        SystemAlertService service = new SystemAlertService(
                jdbcTemplate,
                runtimeConfig,
                dsProvider,
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                null,
                leaseProvider);

        // Lease held elsewhere -> skips runSelfCheck
        when(leaseService.runWithLease(eq(SystemAlertService.SELF_CHECK_LEASE_KEY), eq(Duration.ofSeconds(55)), any(Runnable.class)))
                .thenReturn(false);
        service.scheduledSelfCheck();
        verify(leaseService).runWithLease(eq(SystemAlertService.SELF_CHECK_LEASE_KEY), eq(Duration.ofSeconds(55)), any(Runnable.class));
        verifyNoInteractions(dataSource);

        // Lease acquired -> runs self-check cleanly even with null analytics repository
        when(leaseService.runWithLease(eq(SystemAlertService.SELF_CHECK_LEASE_KEY), eq(Duration.ofSeconds(55)), any(Runnable.class)))
                .thenAnswer(invocation -> {
                    Runnable task = invocation.getArgument(2);
                    task.run();
                    return true;
                });
        service.scheduledSelfCheck();
        verify(dataSource).getConnection();
        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    @SuppressWarnings("unchecked")
    void scheduledSelfCheckRunsNodeLocalChecksUnconditionallyEvenWithoutClusterLease() throws Exception {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        when(runtimeConfig.getBoolean("alerts.self-check.enabled", true)).thenReturn(true);
        when(runtimeConfig.getLong("alerts.self-check.lease-seconds", 55L)).thenReturn(55L);
        when(runtimeConfig.getInt("alerts.self-check.memory-used-percent", 90)).thenReturn(0);
        when(runtimeConfig.getInt("alerts.self-check.disk-used-percent", 90)).thenReturn(101);

        DataSource dataSource = mock(DataSource.class);
        ObjectProvider<DataSource> dsProvider = mock(ObjectProvider.class);
        when(dsProvider.getIfAvailable()).thenReturn(dataSource);

        AdminAnalyticsRepository analyticsRepository = mock(AdminAnalyticsRepository.class);
        ObjectProvider<AdminAnalyticsRepository> analyticsProvider = mock(ObjectProvider.class);
        when(analyticsProvider.getIfAvailable()).thenReturn(analyticsRepository);

        SchedulerLeaseService leaseService = mock(SchedulerLeaseService.class);
        ObjectProvider<SchedulerLeaseService> leaseProvider = mock(ObjectProvider.class);
        when(leaseProvider.getIfAvailable()).thenReturn(leaseService);
        when(leaseService.runWithLease(eq(SystemAlertService.SELF_CHECK_LEASE_KEY), eq(Duration.ofSeconds(55)), any(Runnable.class)))
                .thenReturn(false);

        SystemAlertService service = new SystemAlertService(
                jdbcTemplate,
                runtimeConfig,
                dsProvider,
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                mock(ObjectProvider.class),
                analyticsProvider,
                leaseProvider);

        service.setNodeIdentifier("app-node-1");

        service.scheduledSelfCheck();

        verify(jdbcTemplate).update(
                startsWith("INSERT INTO system_alerts"),
                eq("WARNING"),
                eq(SystemAlertService.STATUS_OPEN),
                eq("SELF_CHECK"),
                eq("JVM"),
                eq("JVM memory usage is high"),
                anyString(),
                eq("self-check:jvm:memory:node_app-node-1"),
                anyString());
        verifyNoInteractions(dataSource);
        verifyNoInteractions(analyticsRepository);

        String analyticsMapper = java.nio.file.Files.readString(
                java.nio.file.Path.of("src/main/resources/mapper/AdminAnalyticsMapper.xml"),
                java.nio.charset.StandardCharsets.UTF_8);
        assertTrue(analyticsMapper.contains("(p.status IS NULL OR p.status = 'ACTIVE')"));
        assertFalse(analyticsMapper.contains("UPPER(COALESCE(p.status, 'ACTIVE')) = 'ACTIVE'"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void nodeLocalSelfChecksIncludeDistinctNodeIdentifierForMultiNodeIsolation() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        RuntimeConfigService runtimeConfig = runtimeConfig();
        when(runtimeConfig.getInt("alerts.self-check.memory-used-percent", 90)).thenReturn(0);
        when(runtimeConfig.getInt("alerts.self-check.disk-used-percent", 90)).thenReturn(0);
        when(runtimeConfig.getLong("alerts.self-check.log-max-bytes", 1024L * 1024L * 1024L)).thenReturn(1L);
        when(runtimeConfig.getLong("alerts.self-check.rate-limit-rejections", 100)).thenReturn(1L);

        CircuitBreakerService circuitBreakerService = mock(CircuitBreakerService.class);
        com.example.shop.dto.TrafficControlStatusResponse.CircuitStatus openCircuit =
                new com.example.shop.dto.TrafficControlStatusResponse.CircuitStatus();
        openCircuit.setName("stripe-api");
        openCircuit.setState("OPEN");
        openCircuit.setFailureCount(5);
        when(circuitBreakerService.status()).thenReturn(List.of(openCircuit));
        ObjectProvider<CircuitBreakerService> cbProvider = mock(ObjectProvider.class);
        when(cbProvider.getIfAvailable()).thenReturn(circuitBreakerService);

        RateLimitService rateLimitService = mock(RateLimitService.class);
        com.example.shop.dto.TrafficControlStatusResponse.RateLimitStatus rlStatus =
                new com.example.shop.dto.TrafficControlStatusResponse.RateLimitStatus();
        rlStatus.setRejectedRequests(12L);
        when(rateLimitService.status()).thenReturn(rlStatus);
        ObjectProvider<RateLimitService> rlProvider = mock(ObjectProvider.class);
        when(rlProvider.getIfAvailable()).thenReturn(rateLimitService);

        LogManagementService logService = mock(LogManagementService.class);
        com.example.shop.dto.LogManagementStatusResponse logStatus =
                new com.example.shop.dto.LogManagementStatusResponse();
        logStatus.setTotalLogBytes(2048L);
        when(logService.status(null)).thenReturn(logStatus);
        ObjectProvider<LogManagementService> logProvider = mock(ObjectProvider.class);
        when(logProvider.getIfAvailable()).thenReturn(logService);

        SystemAlertService nodeA = new SystemAlertService(
                jdbcTemplate, runtimeConfig, mock(ObjectProvider.class), cbProvider, rlProvider, logProvider, mock(ObjectProvider.class));
        nodeA.setNodeIdentifier("a1b2c3d4e5f67890abcd");
        SystemAlertService nodeB = new SystemAlertService(
                jdbcTemplate, runtimeConfig, mock(ObjectProvider.class), cbProvider, rlProvider, logProvider, mock(ObjectProvider.class));
        nodeB.setNodeIdentifier("web-node-2.internal");

        nodeA.runSelfCheck();
        nodeB.runSelfCheck();

        ArgumentCaptor<String> fingerprintCaptor = ArgumentCaptor.forClass(String.class);
        verify(jdbcTemplate, org.mockito.Mockito.atLeast(10)).update(
                startsWith("INSERT INTO system_alerts"),
                anyString(), anyString(), eq("SELF_CHECK"), anyString(), anyString(), anyString(),
                fingerprintCaptor.capture(), anyString());

        List<String> fps = fingerprintCaptor.getAllValues();
        assertTrue(fps.contains("self-check:jvm:memory:node_a1b2c3d4e5f67890abcd"));
        assertTrue(fps.contains("self-check:jvm:memory:node_web-node-2"));
        assertTrue(fps.contains("self-check:logging:size:node_a1b2c3d4e5f67890abcd"));
        assertTrue(fps.contains("self-check:logging:size:node_web-node-2"));
        assertTrue(fps.contains("self-check:circuit:node_a1b2c3d4e5f67890abcd:stripe-api"));
        assertTrue(fps.contains("self-check:circuit:node_web-node-2:stripe-api"));
        assertTrue(fps.contains("self-check:rate-limit:rejections:node_a1b2c3d4e5f67890abcd"));
        assertTrue(fps.contains("self-check:rate-limit:rejections:node_web-node-2"));
        assertTrue(fps.stream().anyMatch(fp -> fp.startsWith("self-check:disk:node_a1b2c3d4e5f67890abcd:")));
        assertTrue(fps.stream().anyMatch(fp -> fp.startsWith("self-check:disk:node_web-node-2:")));
    }
}
