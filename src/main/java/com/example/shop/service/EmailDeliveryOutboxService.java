package com.example.shop.service;

import com.example.shop.entity.EmailDeliveryLog;
import com.example.shop.repository.EmailDeliveryLogRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@Slf4j
public class EmailDeliveryOutboxService {
    private static final int DEFAULT_MAX_ATTEMPTS = 3;
    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_DUE_RETRIES_LIMIT = 200;
    private static final int MAX_TEMPLATE_TYPE_LENGTH = 40;
    private static final int MAX_RECIPIENT_EMAIL_LENGTH = 255;
    private static final int MAX_SUBJECT_LENGTH = 255;
    private static final int MAX_REFERENCE_TYPE_LENGTH = 40;
    private static final int MAX_REFERENCE_ID_LENGTH = 80;
    private static final int MAX_ERROR_LENGTH = 500;
    private static final int MAX_DETAIL_BODY_PREVIEW_LENGTH = 65_536;
    private static final int MAX_PURGE_DAYS = 36_500;
    private static final List<String> MANUAL_REPLAY_CLAIMABLE_STATUSES = List.of(
            EmailDeliveryLog.STATUS_PENDING_RETRY,
            EmailDeliveryLog.STATUS_FAILED);
    private static final Set<String> PURGEABLE_STATUSES = Set.of(
            EmailDeliveryLog.STATUS_SENT,
            EmailDeliveryLog.STATUS_FAILED);

    @Autowired
    private EmailDeliveryLogRepository emailDeliveryLogRepository;

    @Transactional(rollbackFor = Exception.class)
    public EmailDeliveryLog recordFailure(String templateType,
                                          String recipientEmail,
                                          String subject,
                                          String bodyText,
                                          String bodyHtml,
                                          String referenceType,
                                          String referenceId,
                                          String errorMessage) {
        if (emailDeliveryLogRepository == null) {
            log.warn("EmailDeliveryLogRepository unavailable; skipping email delivery failure persistence");
            return null;
        }
        String normalizedRecipient = truncateNullable(recipientEmail, MAX_RECIPIENT_EMAIL_LENGTH);
        if (normalizedRecipient == null) {
            log.debug("Skipping email delivery failure persistence for blank recipientEmail");
            return null;
        }
        LocalDateTime now = LocalDateTime.now();
        String normalizedTemplate = normalizeUpperToken(templateType, "GENERAL", MAX_TEMPLATE_TYPE_LENGTH);
        String normalizedSubject = truncate(defaultIfBlank(subject, "(No subject)"), MAX_SUBJECT_LENGTH);
        String normalizedError = truncateNullable(errorMessage, MAX_ERROR_LENGTH);
        if (normalizedError == null) {
            normalizedError = "Email delivery failed";
        }

        EmailDeliveryLog entry = new EmailDeliveryLog();
        entry.setTemplateType(normalizedTemplate);
        entry.setRecipientEmail(normalizedRecipient);
        entry.setSubject(normalizedSubject);
        entry.setBodyText(bodyText);
        entry.setBodyHtml(bodyHtml);
        entry.setAttemptCount(1);
        entry.setMaxAttempts(DEFAULT_MAX_ATTEMPTS);
        if (entry.getAttemptCount() < entry.getMaxAttempts()) {
            entry.setStatus(EmailDeliveryLog.STATUS_PENDING_RETRY);
            entry.setNextRetryAt(computeNextRetryAt(now, entry.getAttemptCount()));
        } else {
            entry.setStatus(EmailDeliveryLog.STATUS_FAILED);
            entry.setNextRetryAt(null);
        }
        entry.setReferenceType(truncateNullable(referenceType, MAX_REFERENCE_TYPE_LENGTH));
        entry.setReferenceId(truncateNullable(referenceId, MAX_REFERENCE_ID_LENGTH));
        entry.setLastError(normalizedError);
        entry.setCreatedAt(now);
        entry.setUpdatedAt(now);

        EmailDeliveryLog saved = emailDeliveryLogRepository.save(entry);
        log.warn("Recorded email delivery failure id={}, templateType={}, referenceType={}, referenceId={}, status={}",
                saved.getId(), saved.getTemplateType(), saved.getReferenceType(), saved.getReferenceId(), saved.getStatus());
        return saved;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> listDeliveries(String status, String templateType, int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size <= 0 ? 20 : size, MAX_PAGE_SIZE));
        String normalizedStatus = normalizeUpperNullable(status, 24);
        String normalizedTemplateType = normalizeUpperNullable(templateType, MAX_TEMPLATE_TYPE_LENGTH);

        Page<EmailDeliveryLog> resultPage = emailDeliveryLogRepository.searchDeliveries(
                normalizedStatus, normalizedTemplateType, PageRequest.of(safePage, safeSize));
        List<Map<String, Object>> items = resultPage == null || !resultPage.hasContent()
                ? List.of()
                : resultPage.getContent().stream()
                .map(this::toDeliveryItem)
                .collect(Collectors.toList());

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", items);
        response.put("page", safePage);
        response.put("size", safeSize);
        response.put("total", resultPage == null ? 0L : resultPage.getTotalElements());
        response.put("totalPages", resultPage == null ? 0 : resultPage.getTotalPages());
        response.put("summary", buildSummary());
        return response;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Optional<EmailDeliveryLog> findById(Long id) {
        if (id == null || id <= 0 || emailDeliveryLogRepository == null) {
            return Optional.empty();
        }
        return emailDeliveryLogRepository.findById(id);
    }

    @Transactional(rollbackFor = Exception.class)
    public EmailDeliveryLog markReplayed(Long id, boolean succeeded, String errorMessage) {
        if (id == null || id <= 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Email delivery log not found");
        }
        EmailDeliveryLog entry = emailDeliveryLogRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Email delivery log not found"));
        LocalDateTime now = LocalDateTime.now();
        int currentAttempts = entry.getAttemptCount() == null ? 0 : Math.max(0, entry.getAttemptCount());
        int maxAttempts = entry.getMaxAttempts() == null || entry.getMaxAttempts() <= 0
                ? DEFAULT_MAX_ATTEMPTS
                : entry.getMaxAttempts();
        int nextAttempts = currentAttempts + 1;
        entry.setAttemptCount(nextAttempts);
        entry.setMaxAttempts(maxAttempts);
        entry.setUpdatedAt(now);

        if (succeeded) {
            entry.setStatus(EmailDeliveryLog.STATUS_SENT);
            entry.setLastError(null);
            entry.setNextRetryAt(null);
        } else {
            String normalizedError = truncateNullable(errorMessage, MAX_ERROR_LENGTH);
            entry.setLastError(normalizedError == null ? "Email delivery replay failed" : normalizedError);
            if (nextAttempts < maxAttempts) {
                entry.setStatus(EmailDeliveryLog.STATUS_PENDING_RETRY);
                entry.setNextRetryAt(computeNextRetryAt(now, nextAttempts));
            } else {
                entry.setStatus(EmailDeliveryLog.STATUS_FAILED);
                entry.setNextRetryAt(null);
            }
        }
        EmailDeliveryLog saved = emailDeliveryLogRepository.save(entry);
        log.info("Updated email delivery log id={} after replay: succeeded={}, attemptCount={}, status={}",
                saved.getId(), succeeded, saved.getAttemptCount(), saved.getStatus());
        return saved;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean claimForAutoRetry(Long id) {
        if (id == null || id <= 0 || emailDeliveryLogRepository == null) {
            return false;
        }
        int updated = emailDeliveryLogRepository.claimForAutoRetry(
                id,
                EmailDeliveryLog.STATUS_PENDING_RETRY,
                EmailDeliveryLog.STATUS_RETRYING,
                LocalDateTime.now());
        return updated > 0;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean claimForManualReplay(Long id) {
        if (id == null || id <= 0 || emailDeliveryLogRepository == null) {
            return false;
        }
        int updated = emailDeliveryLogRepository.claimForManualReplay(
                id,
                MANUAL_REPLAY_CLAIMABLE_STATUSES,
                EmailDeliveryLog.STATUS_RETRYING,
                LocalDateTime.now());
        return updated > 0;
    }

    @Transactional(rollbackFor = Exception.class)
    public int recoverStaleRetrying(Duration staleThreshold) {
        if (emailDeliveryLogRepository == null) {
            return 0;
        }
        Duration effectiveThreshold = staleThreshold == null || staleThreshold.isNegative() || staleThreshold.isZero()
                ? Duration.ofMinutes(10)
                : staleThreshold;
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime staleBefore = now.minus(effectiveThreshold);
        int toPending = emailDeliveryLogRepository.recoverStaleRetryingToPending(
                EmailDeliveryLog.STATUS_RETRYING,
                EmailDeliveryLog.STATUS_PENDING_RETRY,
                staleBefore,
                now);
        int toFailed = emailDeliveryLogRepository.recoverStaleRetryingToFailed(
                EmailDeliveryLog.STATUS_RETRYING,
                EmailDeliveryLog.STATUS_FAILED,
                staleBefore,
                now);
        int totalRecovered = Math.max(0, toPending) + Math.max(0, toFailed);
        if (totalRecovered > 0) {
            log.warn("Recovered {} stale RETRYING email delivery log(s) (toPending={}, toFailed={})",
                    totalRecovered, toPending, toFailed);
        }
        return totalRecovered;
    }

    @Transactional(rollbackFor = Exception.class)
    public int purgeDeliveries(int olderThanDays, String status) {
        if (olderThanDays < 1) {
            throw new IllegalArgumentException("olderThanDays must be at least 1");
        }
        int safeDays = Math.min(olderThanDays, MAX_PURGE_DAYS);
        String normalizedStatus = normalizeUpperNullable(status, 24);
        List<String> targetStatuses;
        if (normalizedStatus == null) {
            targetStatuses = List.of(EmailDeliveryLog.STATUS_SENT, EmailDeliveryLog.STATUS_FAILED);
        } else if (PURGEABLE_STATUSES.contains(normalizedStatus)) {
            targetStatuses = List.of(normalizedStatus);
        } else {
            throw new IllegalArgumentException("status must be SENT or FAILED");
        }
        if (emailDeliveryLogRepository == null) {
            return 0;
        }
        LocalDateTime cutoff = LocalDateTime.now().minusDays(safeDays);
        int deleted = emailDeliveryLogRepository.deleteByStatusInAndUpdatedAtBefore(targetStatuses, cutoff);
        log.info("Purged {} email delivery log(s) olderThanDays={}, statuses={}, cutoff={}",
                deleted, safeDays, targetStatuses, cutoff);
        return Math.max(0, deleted);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<EmailDeliveryLog> findDueRetries(int limit) {
        if (emailDeliveryLogRepository == null) {
            return List.of();
        }
        int safeLimit = Math.max(1, Math.min(limit <= 0 ? 20 : limit, MAX_DUE_RETRIES_LIMIT));
        List<EmailDeliveryLog> due = emailDeliveryLogRepository.findDueRetries(
                EmailDeliveryLog.STATUS_PENDING_RETRY, LocalDateTime.now(), PageRequest.of(0, safeLimit));
        return due == null ? List.of() : due;
    }

    public Map<String, Object> toDeliveryItem(EmailDeliveryLog entry) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", entry.getId());
        item.put("templateType", entry.getTemplateType());
        item.put("recipientEmail", entry.getRecipientEmail());
        item.put("subject", entry.getSubject());
        item.put("status", entry.getStatus());
        item.put("attemptCount", entry.getAttemptCount());
        item.put("maxAttempts", entry.getMaxAttempts());
        item.put("nextRetryAt", entry.getNextRetryAt());
        item.put("referenceType", entry.getReferenceType());
        item.put("referenceId", entry.getReferenceId());
        item.put("lastError", entry.getLastError());
        item.put("hasHtml", entry.getBodyHtml() != null && !entry.getBodyHtml().isBlank());
        item.put("createdAt", entry.getCreatedAt());
        item.put("updatedAt", entry.getUpdatedAt());
        return item;
    }

    public Map<String, Object> toDeliveryDetail(EmailDeliveryLog entry) {
        Map<String, Object> detail = toDeliveryItem(entry);
        String rawText = entry.getBodyText();
        String rawHtml = entry.getBodyHtml();
        int textLength = rawText == null ? 0 : rawText.length();
        int htmlLength = rawHtml == null ? 0 : rawHtml.length();
        boolean textTruncated = textLength > MAX_DETAIL_BODY_PREVIEW_LENGTH;
        boolean htmlTruncated = htmlLength > MAX_DETAIL_BODY_PREVIEW_LENGTH;
        detail.put("hasText", rawText != null && !rawText.isBlank());
        detail.put("bodyTextLength", textLength);
        detail.put("bodyHtmlLength", htmlLength);
        detail.put("bodyTruncated", textTruncated || htmlTruncated);
        detail.put("bodyText", truncate(rawText, MAX_DETAIL_BODY_PREVIEW_LENGTH));
        detail.put("bodyHtml", truncate(rawHtml, MAX_DETAIL_BODY_PREVIEW_LENGTH));
        return detail;
    }

    private Map<String, Long> buildSummary() {
        long pendingRetry = 0L;
        long retrying = 0L;
        long failed = 0L;
        long sent = 0L;
        long total = 0L;
        List<Object[]> rows = emailDeliveryLogRepository.countByStatus();
        if (rows != null) {
            for (Object[] row : rows) {
                if (row == null || row.length < 2 || row[0] == null) {
                    continue;
                }
                String key = String.valueOf(row[0]).trim().toUpperCase(Locale.ROOT);
                long count = row[1] instanceof Number ? ((Number) row[1]).longValue() : 0L;
                total += count;
                if (EmailDeliveryLog.STATUS_PENDING_RETRY.equals(key)) {
                    pendingRetry += count;
                } else if (EmailDeliveryLog.STATUS_RETRYING.equals(key)) {
                    retrying += count;
                } else if (EmailDeliveryLog.STATUS_FAILED.equals(key)) {
                    failed += count;
                } else if (EmailDeliveryLog.STATUS_SENT.equals(key)) {
                    sent += count;
                }
            }
        }
        Map<String, Long> summary = new LinkedHashMap<>();
        summary.put("total", total);
        summary.put("pendingRetry", pendingRetry);
        summary.put("retrying", retrying);
        summary.put("failed", failed);
        summary.put("sent", sent);
        return summary;
    }

    private static LocalDateTime computeNextRetryAt(LocalDateTime now, int attemptCount) {
        long delayMinutes;
        if (attemptCount <= 1) {
            delayMinutes = 5L;
        } else if (attemptCount == 2) {
            delayMinutes = 15L;
        } else {
            delayMinutes = 60L;
        }
        return now.plusMinutes(delayMinutes);
    }

    private static String defaultIfBlank(String value, String fallback) {
        if (value == null || value.trim().isEmpty()) {
            return fallback;
        }
        return value.trim();
    }

    private static String normalizeUpperToken(String value, String fallback, int maxLength) {
        String resolved = defaultIfBlank(value, fallback).toUpperCase(Locale.ROOT);
        return truncate(resolved, maxLength);
    }

    private static String normalizeUpperNullable(String value, int maxLength) {
        String trimmed = truncateNullable(value, maxLength);
        return trimmed == null ? null : trimmed.toUpperCase(Locale.ROOT);
    }

    private static String truncate(String value, int maxLength) {
        if (value == null) {
            return null;
        }
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }

    private static String truncateNullable(String value, int maxLength) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() <= maxLength ? trimmed : trimmed.substring(0, maxLength);
    }
}
