package com.example.shop.service;

import com.example.shop.dto.IpBlacklistBatchReleaseResponse;
import com.example.shop.dto.IpBlacklistStatusResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class IpBlacklistServiceTest {
    private JdbcTemplate jdbcTemplate;
    private RuntimeConfigService runtimeConfig;
    private ClientIpResolver clientIpResolver;
    private TokenBlacklistService tokenBlacklistService;
    private IpBlacklistService service;

    @BeforeEach
    void setUp() {
        jdbcTemplate = mock(JdbcTemplate.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        clientIpResolver = mock(ClientIpResolver.class);
        tokenBlacklistService = mock(TokenBlacklistService.class);
        service = new IpBlacklistService(
                jdbcTemplate,
                runtimeConfig,
                mock(SystemAlertService.class),
                clientIpResolver,
                tokenBlacklistService);
        when(runtimeConfig.getBoolean("security.ip-blacklist.enabled", true)).thenReturn(true);
        when(tokenBlacklistService.findLoginIpFailures()).thenReturn(List.of());
    }

    @Test
    void manualBlockRejectsInvalidIpBeforeDatabaseWrite() {
        when(clientIpResolver.normalizeIpAddress("not-an-ip")).thenReturn("");

        assertThrows(IllegalArgumentException.class,
                () -> service.block("not-an-ip", IpBlacklistService.SOURCE_MANUAL, 30, "manual", "admin"));

        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void recordFailureIgnoresInvalidIpBeforeDatabaseWrite() {
        when(clientIpResolver.normalizeIpAddress("bad\r\nip")).thenReturn("");

        service.recordFailure(IpBlacklistService.SOURCE_LOGIN, "bad\r\nip", "failed login");

        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void manualBlockRejectsTrustedIpBeforeDatabaseWrite() {
        when(clientIpResolver.normalizeIpAddress("127.0.0.1")).thenReturn("127.0.0.1");
        when(runtimeConfig.getString("security.ip-blacklist.trusted-ips", "127.0.0.1,::1,0:0:0:0:0:0:0:1"))
                .thenReturn("127.0.0.1,10.0.0.0/8");
        when(clientIpResolver.matchesAny("127.0.0.1", "127.0.0.1,10.0.0.0/8")).thenReturn(true);

        assertThrows(IllegalArgumentException.class,
                () -> service.block("127.0.0.1", IpBlacklistService.SOURCE_MANUAL, 30, "manual", "admin"));

        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void trustedIpMatchingSupportsConfiguredCidr() {
        when(clientIpResolver.normalizeIpAddress("10.2.3.4")).thenReturn("10.2.3.4");
        when(runtimeConfig.getString("security.ip-blacklist.trusted-ips", "127.0.0.1,::1,0:0:0:0:0:0:0:1"))
                .thenReturn("127.0.0.1,10.0.0.0/8");
        when(clientIpResolver.matchesAny("10.2.3.4", "127.0.0.1,10.0.0.0/8")).thenReturn(true);

        service.recordFailure(IpBlacklistService.SOURCE_LOGIN, "10.2.3.4", "failed login");

        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void batchReleaseNormalizesIdsAndMasksActorBeforeWriting() {
        when(runtimeConfig.getInt("security.ip-blacklist.admin.batch-release-max-size", 100)).thenReturn(3);
        when(jdbcTemplate.update(
                startsWith("UPDATE ip_blacklist_entries SET status = ?"),
                any(),
                any(),
                any(),
                any(),
                any(),
                any())).thenReturn(2);

        IpBlacklistBatchReleaseResponse response =
                service.releaseBatch(List.of(3L, 2L, 2L, -1L, 1L), "admin password=secret");

        assertEquals(5, response.getRequestedCount());
        assertEquals(2, response.getReleasedCount());
        assertEquals(2, response.getIgnoredCount());
        assertEquals(3, response.getMaxBatchSize());
        assertEquals(List.of(3L, 2L, 1L), response.getIds());
        verify(jdbcTemplate).update(
                startsWith("UPDATE ip_blacklist_entries SET status = ?"),
                eq(IpBlacklistService.STATUS_RELEASED),
                eq("admin password=******"),
                eq(3L),
                eq(2L),
                eq(1L),
                eq(IpBlacklistService.STATUS_RELEASED));
    }

    @Test
    void batchReleaseRejectsOversizedIdSetsBeforeWriting() {
        when(runtimeConfig.getInt("security.ip-blacklist.admin.batch-release-max-size", 100)).thenReturn(3);

        assertThrows(IllegalArgumentException.class,
                () -> service.releaseBatch(List.of(3L, 2L, 2L, -1L, 1L, 4L), "admin"));

        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void searchDoesNotReleaseExpiredRowsDuringRead() {
        service.search(null, null, null, 200);

        verify(jdbcTemplate, never()).update(
                startsWith("UPDATE ip_blacklist_entries SET status = ?, released_at"),
                any(),
                any());
    }

    @Test
    void statusDoesNotReleaseExpiredRowsDuringRead() {
        service.status();

        verify(jdbcTemplate, never()).update(
                startsWith("UPDATE ip_blacklist_entries SET status = ?, released_at"),
                any(),
                any());
    }

    @Test
    void statusUsesOneConditionalAggregateForDatabaseCounts() {
        when(jdbcTemplate.queryForMap(
                startsWith("SELECT COUNT(*) AS total_count"),
                eq(IpBlacklistService.STATUS_BLOCKED),
                eq(IpBlacklistService.STATUS_MONITORING),
                eq(IpBlacklistService.STATUS_RELEASED)))
                .thenReturn(Map.of(
                        "TOTAL_COUNT", 9L,
                        "BLOCKED_COUNT", 2L,
                        "MONITORING_COUNT", 3L,
                        "RELEASED_COUNT", 4L));

        IpBlacklistStatusResponse response = service.status();

        assertEquals(2L, response.getBlockedCount());
        assertEquals(3L, response.getMonitoringCount());
        assertEquals(4L, response.getReleasedCount());
        assertEquals(9L, response.getTotalCount());
        verify(jdbcTemplate).queryForMap(
                startsWith("SELECT COUNT(*) AS total_count"),
                eq(IpBlacklistService.STATUS_BLOCKED),
                eq(IpBlacklistService.STATUS_MONITORING),
                eq(IpBlacklistService.STATUS_RELEASED));
        verify(jdbcTemplate, never()).queryForObject(
                startsWith("SELECT COUNT(*) FROM ip_blacklist_entries"),
                any(Object[].class),
                eq(Long.class));
    }

    @Test
    void blockingEntryLookupUsesDatabaseAndDoesNotDependOnLegacyRedisSnapshots() {
        when(clientIpResolver.normalizeIpAddress("203.0.113.44")).thenReturn("203.0.113.44");
        when(jdbcTemplate.query(
                startsWith("SELECT * FROM ip_blacklist_entries WHERE ip_address = ?"),
                any(org.springframework.jdbc.core.RowMapper.class),
                eq("203.0.113.44"),
                eq(IpBlacklistService.STATUS_BLOCKED))).thenReturn(List.of());
        when(tokenBlacklistService.findLoginIpFailures()).thenThrow(new RuntimeException("redis unavailable"));

        assertTrue(service.findBlockingEntry("203.0.113.44").isEmpty());

        verify(tokenBlacklistService, never()).findLoginIpFailures();
        verify(jdbcTemplate, never()).update(
                startsWith("UPDATE ip_blacklist_entries SET status = ?, released_at"),
                any(),
                any());
    }

    @Test
    void blockClampsOversizedMinutesToMaxAndScheduledReleaseRunsCleanup() {
        when(clientIpResolver.normalizeIpAddress("203.0.113.55")).thenReturn("203.0.113.55");
        when(runtimeConfig.getString("security.ip-blacklist.trusted-ips", "127.0.0.1,::1,0:0:0:0:0:0:0:1"))
                .thenReturn("127.0.0.1");
        when(clientIpResolver.matchesAny("203.0.113.55", "127.0.0.1")).thenReturn(false);

        com.example.shop.entity.IpBlacklistEntry existing = new com.example.shop.entity.IpBlacklistEntry();
        existing.setId(9L);
        existing.setIpAddress("203.0.113.55");
        existing.setStatus(IpBlacklistService.STATUS_BLOCKED);
        existing.setSource(IpBlacklistService.SOURCE_MANUAL);

        when(jdbcTemplate.query(
                startsWith("SELECT * FROM ip_blacklist_entries WHERE ip_address = ? AND source = ?"),
                any(org.springframework.jdbc.core.RowMapper.class),
                eq("203.0.113.55"),
                eq(IpBlacklistService.SOURCE_MANUAL),
                eq(IpBlacklistService.STATUS_MONITORING),
                eq(IpBlacklistService.STATUS_BLOCKED))).thenReturn(List.of(existing));
        when(jdbcTemplate.query(
                eq("SELECT * FROM ip_blacklist_entries WHERE id = ?"),
                any(org.springframework.jdbc.core.RowMapper.class),
                eq(9L))).thenReturn(List.of(existing));

        service.block("203.0.113.55", IpBlacklistService.SOURCE_MANUAL, 99_999_999, "manual", "admin");

        verify(jdbcTemplate).update(
                startsWith("UPDATE ip_blacklist_entries SET status = ?, reason = ?, blocked_at = NOW()"),
                eq(IpBlacklistService.STATUS_BLOCKED),
                eq("manual"),
                eq(IpBlacklistService.MAX_BLOCK_MINUTES),
                eq("admin"),
                eq(9L));

        service.releaseExpiredEntries();
        verify(jdbcTemplate).update(
                startsWith("UPDATE ip_blacklist_entries SET status = ?, released_at"),
                eq(IpBlacklistService.STATUS_RELEASED),
                eq(IpBlacklistService.STATUS_BLOCKED));
    }

    @Test
    void recordFailureIsTransactionalAndAvoidsDuplicateInsertRace() throws Exception {
        java.lang.reflect.Method method = IpBlacklistService.class.getMethod(
                "recordFailure", String.class, String.class, String.class);
        assertTrue(method.isAnnotationPresent(org.springframework.transaction.annotation.Transactional.class));

        when(clientIpResolver.normalizeIpAddress("203.0.113.66")).thenReturn("203.0.113.66");
        when(runtimeConfig.getString("security.ip-blacklist.trusted-ips", "127.0.0.1,::1,0:0:0:0:0:0:0:1"))
                .thenReturn("127.0.0.1");
        when(clientIpResolver.matchesAny("203.0.113.66", "127.0.0.1")).thenReturn(false);
        when(runtimeConfig.getInt("security.ip-blacklist.login-failure-threshold", 5)).thenReturn(5);
        when(runtimeConfig.getInt("security.ip-blacklist.window-minutes", 15)).thenReturn(15);
        when(runtimeConfig.getInt("security.ip-blacklist.block-minutes", 60)).thenReturn(60);

        com.example.shop.entity.IpBlacklistEntry racedRow = new com.example.shop.entity.IpBlacklistEntry();
        racedRow.setId(44L);
        racedRow.setIpAddress("203.0.113.66");
        racedRow.setStatus(IpBlacklistService.STATUS_MONITORING);
        racedRow.setSource(IpBlacklistService.SOURCE_LOGIN);
        racedRow.setFailureCount(1);
        racedRow.setLastSeenAt(java.time.LocalDateTime.now());

        when(jdbcTemplate.query(
                startsWith("SELECT * FROM ip_blacklist_entries WHERE ip_address = ? AND source = ?"),
                any(org.springframework.jdbc.core.RowMapper.class),
                eq("203.0.113.66"),
                eq(IpBlacklistService.SOURCE_LOGIN),
                eq(IpBlacklistService.STATUS_MONITORING),
                eq(IpBlacklistService.STATUS_BLOCKED)))
                .thenReturn(List.of())
                .thenReturn(List.of(racedRow));
        when(jdbcTemplate.update(
                startsWith("INSERT INTO ip_blacklist_entries"),
                any(), any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(0);

        service.recordFailure(IpBlacklistService.SOURCE_LOGIN, "203.0.113.66", "bad password");

        verify(jdbcTemplate).update(
                startsWith("UPDATE ip_blacklist_entries SET status = ?, reason = ?, failure_count = ?"),
                eq(IpBlacklistService.STATUS_MONITORING),
                eq("bad password"),
                eq(2),
                eq(false),
                eq(false),
                eq(false),
                eq(60),
                eq(44L));
    }

    @Test
    void adminIpBlacklistControllerDoesNotContainLegacyBrokenReportLogic() throws Exception {
        String source = Files.readString(
                Path.of("src/main/java/com/example/shop/controller/AdminIpBlacklistController.java"),
                StandardCharsets.UTF_8);

        assertEquals(4, countOccurrences(source, "@PostMapping"));
        assertTrue(source.contains("@PostMapping(\"/batch/release\")"));
        assertTrue(source.contains("ipBlacklistService.releaseBatch"));
        assertTrue(source.contains("AdminRoleService.IP_BLACKLIST_RELEASE_PERMISSION"));
        assertTrue(source.contains("SensitiveDataMasker.mask"));
        assertTrue(source.contains("response.getReleasedCount()"));
        assertTrue(source.contains("response.getRequestedCount()"));
        assertTrue(source.contains("body == null || body.getIds() == null ? 0 : body.getIds().size()"));

        List<String> staleTokens = List.of(
                "countEntries",
                "UnsupportedOperationException",
                ".clear()",
                "piiEntries",
                "PII",
                "yesterday",
                "twoMonthsAgo",
                "xor",
                "XOR");
        for (String token : staleTokens) {
            assertTrue(!source.contains(token), () -> "AdminIpBlacklistController still contains stale F3496 token: " + token);
        }
    }

    private int countOccurrences(String source, String token) {
        int count = 0;
        int index = source.indexOf(token);
        while (index >= 0) {
            count++;
            index = source.indexOf(token, index + token.length());
        }
        return count;
    }
}
