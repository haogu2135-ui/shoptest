package com.example.shop.service;

import com.example.shop.entity.EmailDeliveryLog;
import com.example.shop.repository.EmailDeliveryLogRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class EmailDeliveryOutboxServiceTest {
    private EmailDeliveryLogRepository repository;
    private EmailDeliveryOutboxService service;

    @BeforeEach
    void setUp() {
        repository = mock(EmailDeliveryLogRepository.class);
        service = new EmailDeliveryOutboxService();
        ReflectionTestUtils.setField(service, "emailDeliveryLogRepository", repository);
    }

    @Test
    void recordFailurePersistsPendingRetryWithNormalizedFieldsAndBackoff() {
        when(repository.save(any(EmailDeliveryLog.class))).thenAnswer(inv -> {
            EmailDeliveryLog saved = inv.getArgument(0);
            saved.setId(101L);
            return saved;
        });

        EmailDeliveryLog entry = service.recordFailure(
                " order_status ",
                "buyer@example.com",
                "Order SO-101 shipped",
                "Your parcel is on the way",
                "<p>Your parcel is on the way</p>",
                "ORDER",
                "101",
                "SMTP timeout: " + "x".repeat(600));

        assertNotNull(entry);
        assertEquals(101L, entry.getId());
        assertEquals("ORDER_STATUS", entry.getTemplateType());
        assertEquals("buyer@example.com", entry.getRecipientEmail());
        assertEquals(EmailDeliveryLog.STATUS_PENDING_RETRY, entry.getStatus());
        assertEquals(1, entry.getAttemptCount());
        assertEquals(3, entry.getMaxAttempts());
        assertNotNull(entry.getNextRetryAt());
        assertTrue(entry.getNextRetryAt().isAfter(entry.getCreatedAt()));
        assertEquals(500, entry.getLastError().length());

        // Blank recipient is skipped safely
        assertNull(service.recordFailure("ORDER_STATUS", "   ", "Sub", "Txt", null, "ORDER", "1", "err"));
        verify(repository).save(any(EmailDeliveryLog.class));
    }

    @Test
    void listDeliveriesReturnsPaginatedItemsAndStatusSummary() {
        EmailDeliveryLog row = new EmailDeliveryLog();
        row.setId(55L);
        row.setTemplateType("STOCK_ALERT");
        row.setRecipientEmail("pet@example.com");
        row.setSubject("Back in stock");
        row.setBodyHtml("<h1>Back!</h1>");
        row.setStatus(EmailDeliveryLog.STATUS_PENDING_RETRY);
        row.setAttemptCount(1);
        row.setMaxAttempts(3);
        row.setReferenceType("PRODUCT");
        row.setReferenceId("900");
        row.setLastError("Connection refused");
        row.setCreatedAt(LocalDateTime.of(2026, 12, 2, 10, 0));
        row.setUpdatedAt(LocalDateTime.of(2026, 12, 2, 10, 0));

        when(repository.searchDeliveries(eq("PENDING_RETRY"), eq("STOCK_ALERT"), eq(PageRequest.of(0, 20))))
                .thenReturn(new PageImpl<>(List.of(row), PageRequest.of(0, 20), 1));
        when(repository.countByStatus()).thenReturn(List.of(
                new Object[]{"PENDING_RETRY", 2L},
                new Object[]{"FAILED", 1L},
                new Object[]{"SENT", 5L}
        ));

        Map<String, Object> result = service.listDeliveries("pending_retry", "stock_alert", -1, 0);
        assertEquals(0, result.get("page"));
        assertEquals(20, result.get("size"));
        assertEquals(1L, result.get("total"));
        assertEquals(1, result.get("totalPages"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) result.get("items");
        assertEquals(1, items.size());
        assertEquals(55L, items.get(0).get("id"));
        assertEquals(true, items.get(0).get("hasHtml"));
        assertFalse(items.get(0).containsKey("bodyHtml"));

        @SuppressWarnings("unchecked")
        Map<String, Long> summary = (Map<String, Long>) result.get("summary");
        assertEquals(8L, summary.get("total"));
        assertEquals(2L, summary.get("pendingRetry"));
        assertEquals(1L, summary.get("failed"));
        assertEquals(5L, summary.get("sent"));
    }

    @Test
    void markReplayedTransitionsBetweenPendingRetryFailedAndSent() {
        EmailDeliveryLog entry = new EmailDeliveryLog();
        entry.setId(77L);
        entry.setStatus(EmailDeliveryLog.STATUS_PENDING_RETRY);
        entry.setAttemptCount(1);
        entry.setMaxAttempts(3);
        entry.setLastError("Initial SMTP 421");

        when(repository.findById(77L)).thenReturn(Optional.of(entry));
        when(repository.save(any(EmailDeliveryLog.class))).thenAnswer(inv -> inv.getArgument(0));

        // Attempt 2 fails -> still PENDING_RETRY with nextRetryAt
        EmailDeliveryLog afterSecondFail = service.markReplayed(77L, false, "SMTP 451 temporary error");
        assertEquals(2, afterSecondFail.getAttemptCount());
        assertEquals(EmailDeliveryLog.STATUS_PENDING_RETRY, afterSecondFail.getStatus());
        assertNotNull(afterSecondFail.getNextRetryAt());
        assertEquals("SMTP 451 temporary error", afterSecondFail.getLastError());

        // Attempt 3 fails -> terminal FAILED with nextRetryAt cleared
        EmailDeliveryLog afterThirdFail = service.markReplayed(77L, false, "Mailbox unavailable");
        assertEquals(3, afterThirdFail.getAttemptCount());
        assertEquals(EmailDeliveryLog.STATUS_FAILED, afterThirdFail.getStatus());
        assertNull(afterThirdFail.getNextRetryAt());
        assertEquals("Mailbox unavailable", afterThirdFail.getLastError());

        // Explicit admin replay succeeds -> SENT clearing error & retry timestamp
        EmailDeliveryLog afterSuccess = service.markReplayed(77L, true, null);
        assertEquals(4, afterSuccess.getAttemptCount());
        assertEquals(EmailDeliveryLog.STATUS_SENT, afterSuccess.getStatus());
        assertNull(afterSuccess.getLastError());
        assertNull(afterSuccess.getNextRetryAt());

        when(repository.findById(999L)).thenReturn(Optional.empty());
        ResponseStatusException missing = assertThrows(ResponseStatusException.class,
                () -> service.markReplayed(999L, true, null));
        assertEquals(HttpStatus.NOT_FOUND, missing.getStatus());
    }

    @Test
    void findByIdAndFindDueRetriesClampBoundsSafely() {
        assertTrue(service.findById(null).isEmpty());
        assertTrue(service.findById(0L).isEmpty());
        verify(repository, never()).findById(any());

        EmailDeliveryLog due = new EmailDeliveryLog();
        due.setId(88L);
        when(repository.findDueRetries(eq(EmailDeliveryLog.STATUS_PENDING_RETRY), any(LocalDateTime.class), any(Pageable.class)))
                .thenReturn(List.of(due));

        List<EmailDeliveryLog> result = service.findDueRetries(500);
        assertEquals(1, result.size());
        assertEquals(88L, result.get(0).getId());
        verify(repository).findDueRetries(
                eq(EmailDeliveryLog.STATUS_PENDING_RETRY),
                any(LocalDateTime.class),
                eq(PageRequest.of(0, 200)));
    }
}
