package com.example.shop.service;

import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.sql.Timestamp;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class CheckoutIdempotencyCleanupTest {
    private JdbcTemplate jdbcTemplate;
    private CheckoutIdempotencyService service;

    @BeforeEach
    void setUp() {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:checkoutIdempotencyCleanup;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");
        jdbcTemplate = new JdbcTemplate(dataSource);
        jdbcTemplate.execute("DROP TABLE IF EXISTS checkout_idempotency_keys");
        jdbcTemplate.execute("CREATE TABLE checkout_idempotency_keys ("
                + "id BIGINT PRIMARY KEY AUTO_INCREMENT,"
                + "checkout_scope VARCHAR(20) NOT NULL,"
                + "principal VARCHAR(180) NOT NULL,"
                + "idempotency_key VARCHAR(120) NOT NULL,"
                + "request_fingerprint CHAR(64) NOT NULL,"
                + "order_id BIGINT NULL,"
                + "status VARCHAR(20) NOT NULL DEFAULT 'PROCESSING',"
                + "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,"
                + "updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
        service = new CheckoutIdempotencyService(jdbcTemplate);
    }

    @Test
    void cleanupExpiredKeysDeletesOldCompletedAndStaleProcessingRowsWhileKeepingRecentRows() {
        LocalDateTime now = LocalDateTime.now();
        insertRow("USER", "1", "old-completed", "COMPLETED", 101L, now.minusDays(10));
        insertRow("GUEST", "a@example.com", "old-stale-processing", "PROCESSING", null, now.minusDays(8));
        insertRow("USER", "2", "recent-completed", "COMPLETED", 102L, now.minusDays(2));
        insertRow("USER", "3", "recent-processing", "PROCESSING", null, now.minusHours(1));

        int deleted = service.cleanupExpiredKeys();

        assertEquals(2, deleted);
        assertEquals(2, countRows());
    }

    @Test
    void cleanupExpiredKeysDeletesInBoundedBatchesAndRespectsMaxBatchCap() {
        LocalDateTime expiredAt = LocalDateTime.now().minusDays(14);
        for (int i = 0; i < 7; i++) {
            insertRow("USER", "u" + i, "key-" + i, "COMPLETED", 200L + i, expiredAt.minusMinutes(i));
        }
        ReflectionTestUtils.setField(service, "cleanupBatchSize", 2);
        ReflectionTestUtils.setField(service, "cleanupMaxBatches", 2);

        int firstRunDeleted = service.cleanupExpiredKeys();
        assertEquals(4, firstRunDeleted);
        assertEquals(3, countRows());

        int secondRunDeleted = service.cleanupExpiredKeys();
        assertEquals(3, secondRunDeleted);
        assertEquals(0, countRows());
    }

    @Test
    void cleanupExpiredKeysClampsNonPositiveRetentionDaysToAtLeastOneDay() {
        LocalDateTime now = LocalDateTime.now();
        insertRow("USER", "1", "recent-row", "COMPLETED", 101L, now.minusHours(2));
        insertRow("USER", "2", "older-than-one-day", "COMPLETED", 102L, now.minusDays(2));
        ReflectionTestUtils.setField(service, "retentionDays", 0);

        int deleted = service.cleanupExpiredKeys();

        assertEquals(1, deleted);
        assertEquals(1, countRows());
    }

    @Test
    @SuppressWarnings("unchecked")
    void cleanupExpiredKeysCatchesDatabaseErrorsWithoutCrashingScheduler() {
        JdbcTemplate failingJdbc = mock(JdbcTemplate.class);
        when(failingJdbc.query(anyString(), any(org.springframework.jdbc.core.RowMapper.class), any(), any()))
                .thenThrow(new RuntimeException("db connection lost"));
        CheckoutIdempotencyService failingService = new CheckoutIdempotencyService(failingJdbc);

        int deleted = failingService.cleanupExpiredKeys();

        assertEquals(0, deleted);
    }

    @Test
    void cleanupJobHasScheduledAndConfigurableRetentionAnnotations() throws Exception {
        Method method = CheckoutIdempotencyService.class.getMethod("cleanupExpiredKeys");
        assertNotNull(method.getAnnotation(Scheduled.class));

        Field retentionField = CheckoutIdempotencyService.class.getDeclaredField("retentionDays");
        Value valueAnnotation = retentionField.getAnnotation(Value.class);
        assertNotNull(valueAnnotation);
        assertEquals("${shop.checkout.idempotency-retention-days:7}", valueAnnotation.value());
    }

    private void insertRow(String scope,
                           String principal,
                           String key,
                           String status,
                           Long orderId,
                           LocalDateTime updatedAt) {
        jdbcTemplate.update(
                "INSERT INTO checkout_idempotency_keys "
                        + "(checkout_scope, principal, idempotency_key, request_fingerprint, order_id, status, created_at, updated_at) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                scope,
                principal,
                key,
                "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
                orderId,
                status,
                Timestamp.valueOf(updatedAt),
                Timestamp.valueOf(updatedAt));
    }

    private int countRows() {
        Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM checkout_idempotency_keys", Integer.class);
        return count == null ? 0 : count;
    }
}
