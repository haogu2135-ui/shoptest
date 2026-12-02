package com.example.shop.repository;

import com.example.shop.entity.EmailDeliveryLog;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.test.context.TestPropertySource;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DataJpaTest(showSql = false)
@Import(EmailDeliveryLogRepositoryTest.TestApplication.class)
@TestPropertySource(properties = {
        "app.runtime-mode=test",
        "spring.flyway.enabled=false",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
        "spring.datasource.url=jdbc:h2:mem:emaildeliverylogs;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.sql.init.mode=never"
})
class EmailDeliveryLogRepositoryTest {

    @Autowired
    private EmailDeliveryLogRepository repository;

    @Test
    void persistsAndQueriesEmailDeliveryLogsIncludingDueRetriesAndStatusSummary() {
        LocalDateTime now = LocalDateTime.now();

        EmailDeliveryLog due = new EmailDeliveryLog();
        due.setTemplateType("ORDER_STATUS");
        due.setRecipientEmail("buyer@example.com");
        due.setSubject("Order confirmed");
        due.setBodyText("Plain text");
        due.setBodyHtml("<html><body>HTML body</body></html>");
        due.setStatus(EmailDeliveryLog.STATUS_PENDING_RETRY);
        due.setAttemptCount(1);
        due.setMaxAttempts(3);
        due.setNextRetryAt(now.minusMinutes(1));
        due.setReferenceType("ORDER");
        due.setReferenceId("1001");
        due.setLastError("SMTP 421");
        repository.save(due);

        EmailDeliveryLog future = new EmailDeliveryLog();
        future.setTemplateType("STOCK_ALERT");
        future.setRecipientEmail("pet@example.com");
        future.setSubject("Back in stock");
        future.setStatus(EmailDeliveryLog.STATUS_PENDING_RETRY);
        future.setAttemptCount(1);
        future.setMaxAttempts(3);
        future.setNextRetryAt(now.plusMinutes(15));
        repository.save(future);

        EmailDeliveryLog sent = new EmailDeliveryLog();
        sent.setTemplateType("ORDER_STATUS");
        sent.setRecipientEmail("ok@example.com");
        sent.setSubject("Order delivered");
        sent.setStatus(EmailDeliveryLog.STATUS_SENT);
        sent.setAttemptCount(2);
        sent.setMaxAttempts(3);
        repository.save(sent);

        Page<EmailDeliveryLog> filtered = repository.searchDeliveries(
                "PENDING_RETRY", "ORDER_STATUS", PageRequest.of(0, 10));
        assertEquals(1, filtered.getTotalElements());
        assertEquals("buyer@example.com", filtered.getContent().get(0).getRecipientEmail());

        List<EmailDeliveryLog> dueRows = repository.findDueRetries(
                EmailDeliveryLog.STATUS_PENDING_RETRY, now, PageRequest.of(0, 10));
        assertEquals(1, dueRows.size());
        assertEquals("1001", dueRows.get(0).getReferenceId());

        List<Object[]> counts = repository.countByStatus();
        assertTrue(counts.size() >= 2);

        // Atomic claim transitions PENDING_RETRY -> RETRYING once and blocks concurrent second claim
        int firstClaim = repository.claimForAutoRetry(
                due.getId(),
                EmailDeliveryLog.STATUS_PENDING_RETRY,
                EmailDeliveryLog.STATUS_RETRYING,
                now);
        assertEquals(1, firstClaim);
        int secondClaim = repository.claimForAutoRetry(
                due.getId(),
                EmailDeliveryLog.STATUS_PENDING_RETRY,
                EmailDeliveryLog.STATUS_RETRYING,
                now);
        assertEquals(0, secondClaim);

        // Manual replay claim refuses SENT and RETRYING rows
        assertEquals(0, repository.claimForManualReplay(
                sent.getId(),
                List.of(EmailDeliveryLog.STATUS_PENDING_RETRY, EmailDeliveryLog.STATUS_FAILED),
                EmailDeliveryLog.STATUS_RETRYING,
                now));
        assertEquals(0, repository.claimForManualReplay(
                due.getId(),
                List.of(EmailDeliveryLog.STATUS_PENDING_RETRY, EmailDeliveryLog.STATUS_FAILED),
                EmailDeliveryLog.STATUS_RETRYING,
                now));

        // Stale RETRYING recovery resets crashed rows back to PENDING_RETRY
        int recovered = repository.recoverStaleRetryingToPending(
                EmailDeliveryLog.STATUS_RETRYING,
                EmailDeliveryLog.STATUS_PENDING_RETRY,
                now.plusMinutes(1),
                now.plusMinutes(2));
        assertEquals(1, recovered);
        assertEquals(EmailDeliveryLog.STATUS_PENDING_RETRY, repository.findById(due.getId()).orElseThrow().getStatus());

        // Purge deletes only matching terminal statuses older than cutoff
        int deleted = repository.deleteByStatusInAndUpdatedAtBefore(
                List.of(EmailDeliveryLog.STATUS_SENT),
                now.plusDays(1));
        assertEquals(1, deleted);
        assertTrue(repository.findById(sent.getId()).isEmpty());
        assertTrue(repository.findById(due.getId()).isPresent());
    }

    @SpringBootApplication
    @EntityScan(basePackageClasses = EmailDeliveryLog.class)
    @EnableJpaRepositories(basePackageClasses = EmailDeliveryLogRepository.class)
    static class TestApplication {
    }
}
