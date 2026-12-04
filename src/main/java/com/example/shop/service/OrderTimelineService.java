package com.example.shop.service;

import com.example.shop.entity.Order;
import com.example.shop.entity.OrderInternalNote;
import com.example.shop.entity.Payment;
import com.example.shop.entity.SecurityAuditLog;
import com.example.shop.repository.OrderInternalNoteRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.SecurityAuditLogMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
@Slf4j
public class OrderTimelineService {
    private static final int MAX_NOTE_LENGTH = 1000;
    private static final int MAX_AUTHOR_NAME_LENGTH = 120;
    private static final int AUDIT_LOG_FETCH_LIMIT = 200;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private OrderInternalNoteRepository orderInternalNoteRepository;

    @Autowired(required = false)
    private PaymentRepository paymentRepository;

    @Autowired(required = false)
    private SecurityAuditLogMapper securityAuditLogMapper;

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Map<String, Object>> listNotes(Long orderId) {
        requireExistingOrder(orderId);
        List<OrderInternalNote> notes = orderInternalNoteRepository.findByOrderIdOrderByCreatedAtAscIdAsc(orderId);
        if (notes == null || notes.isEmpty()) {
            return List.of();
        }
        return notes.stream()
                .map(this::toNoteMap)
                .collect(Collectors.toList());
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> addNote(Long orderId, Long authorId, String authorName, String content) {
        requireExistingOrder(orderId);
        String trimmedContent = content == null ? "" : content.trim();
        if (trimmedContent.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Note content is required");
        }
        if (trimmedContent.length() > MAX_NOTE_LENGTH) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Note content must be at most " + MAX_NOTE_LENGTH + " characters");
        }

        String normalizedAuthor = authorName == null ? "" : authorName.trim();
        if (normalizedAuthor.isEmpty()) {
            normalizedAuthor = "Admin";
        } else if (normalizedAuthor.length() > MAX_AUTHOR_NAME_LENGTH) {
            normalizedAuthor = normalizedAuthor.substring(0, MAX_AUTHOR_NAME_LENGTH);
        }

        OrderInternalNote note = new OrderInternalNote();
        note.setOrderId(orderId);
        note.setAuthorId(authorId);
        note.setAuthorName(normalizedAuthor);
        note.setContent(trimmedContent);
        note.setCreatedAt(LocalDateTime.now());

        OrderInternalNote saved = orderInternalNoteRepository.save(note);
        log.info("Added internal note id={} on orderId={} by author={}", saved.getId(), orderId, normalizedAuthor);
        return toNoteMap(saved);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Map<String, Object>> getTimeline(Long orderId) {
        return getTimeline(orderId, true, true);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Map<String, Object>> getTimeline(Long orderId, boolean includePayments, boolean includeAuditLogs) {
        Order order = requireExistingOrder(orderId);
        List<TimelineEntry> entries = new ArrayList<>();
        int sequence = 0;

        sequence = appendOrderMilestones(order, entries, sequence, true);
        if (includePayments) {
            sequence = appendPaymentEvents(orderId, entries, sequence);
        }
        sequence = appendInternalNotes(orderId, entries, sequence);
        if (includeAuditLogs) {
            appendAuditLogs(orderId, entries, sequence);
        }

        entries.sort(Comparator
                .comparing((TimelineEntry entry) -> entry.timestamp, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparingInt(entry -> entry.sequence));

        return entries.stream()
                .map(entry -> entry.payload)
                .collect(Collectors.toList());
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Map<String, Object>> getCustomerTimeline(Long orderId) {
        Order order = requireExistingOrder(orderId);
        List<TimelineEntry> entries = new ArrayList<>();
        appendOrderMilestones(order, entries, 0, false);
        entries.sort(Comparator
                .comparing((TimelineEntry entry) -> entry.timestamp, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparingInt(entry -> entry.sequence));
        return entries.stream()
                .map(entry -> entry.payload)
                .collect(Collectors.toList());
    }

    private Order requireExistingOrder(Long orderId) {
        if (orderId == null || orderId <= 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        Order order = orderRepository.findById(orderId);
        if (order == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        return order;
    }

    private int appendOrderMilestones(Order order, List<TimelineEntry> entries, int sequence, boolean includeRawCustomerIdentity) {
        String customerActor = includeRawCustomerIdentity
                ? firstNonBlank(order.getCustomerDisplayName(), order.getCustomerUsername(), "CUSTOMER")
                : "CUSTOMER";
        if (order.getCreatedAt() != null) {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("orderNo", order.getOrderNo());
            meta.put("totalAmount", order.getTotalAmount());
            meta.put("paymentMethod", order.getPaymentMethod());
            entries.add(buildEntry(
                    "ORDER_CREATED",
                    "ORDER",
                    "Order created",
                    "Order " + safeString(order.getOrderNo()) + " placed",
                    customerActor,
                    order.getCreatedAt(),
                    meta,
                    sequence++));
        }
        if (order.getShippedAt() != null) {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("trackingCarrierCode", order.getTrackingCarrierCode());
            meta.put("trackingCarrierName", order.getTrackingCarrierName());
            meta.put("trackingNumber", order.getTrackingNumber());
            String detail = order.getTrackingNumber() != null && !order.getTrackingNumber().isBlank()
                    ? "Shipped with tracking " + order.getTrackingNumber()
                    : "Order shipped";
            entries.add(buildEntry(
                    "ORDER_SHIPPED",
                    "ORDER",
                    "Order shipped",
                    detail,
                    "OPERATIONS",
                    order.getShippedAt(),
                    meta,
                    sequence++));
        }
        if (order.getCompletedAt() != null) {
            entries.add(buildEntry(
                    "ORDER_COMPLETED",
                    "ORDER",
                    "Order completed",
                    "Order marked completed",
                    "SYSTEM",
                    order.getCompletedAt(),
                    Map.of("status", "COMPLETED"),
                    sequence++));
        }
        if (order.getReturnRequestedAt() != null) {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("returnReason", order.getReturnReason());
            entries.add(buildEntry(
                    "RETURN_REQUESTED",
                    "ORDER",
                    "Return requested",
                    firstNonBlank(order.getReturnReason(), "Customer requested return"),
                    customerActor,
                    order.getReturnRequestedAt(),
                    meta,
                    sequence++));
        }
        if (order.getReturnApprovedAt() != null) {
            entries.add(buildEntry(
                    "RETURN_APPROVED",
                    "ORDER",
                    "Return approved",
                    "Return request approved",
                    "OPERATIONS",
                    order.getReturnApprovedAt(),
                    Map.of("status", "RETURN_APPROVED"),
                    sequence++));
        }
        if (order.getReturnRejectedAt() != null) {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("returnRejectionReason", order.getReturnRejectionReason());
            entries.add(buildEntry(
                    "RETURN_REJECTED",
                    "ORDER",
                    "Return rejected",
                    firstNonBlank(order.getReturnRejectionReason(), "Return request rejected"),
                    "OPERATIONS",
                    order.getReturnRejectedAt(),
                    meta,
                    sequence++));
        }
        if (order.getReturnShippedAt() != null) {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("returnTrackingNumber", order.getReturnTrackingNumber());
            String detail = order.getReturnTrackingNumber() != null && !order.getReturnTrackingNumber().isBlank()
                    ? "Return tracking: " + order.getReturnTrackingNumber()
                    : "Customer shipped return parcel";
            entries.add(buildEntry(
                    "RETURN_SHIPPED",
                    "ORDER",
                    "Return shipped",
                    detail,
                    customerActor,
                    order.getReturnShippedAt(),
                    meta,
                    sequence++));
        }
        if (order.getReturnedAt() != null) {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("refundedAmount", order.getRefundedAmount());
            entries.add(buildEntry(
                    "ORDER_RETURNED",
                    "ORDER",
                    "Return completed",
                    "Return completed and settled",
                    "OPERATIONS",
                    order.getReturnedAt(),
                    meta,
                    sequence++));
        }
        if (order.getRefundedAt() != null) {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("refundedAmount", order.getRefundedAmount());
            meta.put("status", order.getStatus());
            entries.add(buildEntry(
                    "ORDER_REFUNDED",
                    "ORDER",
                    "Order refunded",
                    order.getRefundedAmount() != null
                            ? "Refunded amount: " + order.getRefundedAmount().toPlainString()
                            : "Order refund recorded",
                    "FINANCE",
                    order.getRefundedAt(),
                    meta,
                    sequence++));
        }
        if ("CANCELLED".equalsIgnoreCase(order.getStatus()) && order.getUpdatedAt() != null) {
            entries.add(buildEntry(
                    "ORDER_CANCELLED",
                    "ORDER",
                    "Order cancelled",
                    "Order status changed to CANCELLED",
                    "SYSTEM",
                    order.getUpdatedAt(),
                    Map.of("status", "CANCELLED"),
                    sequence++));
        }
        return sequence;
    }

    private int appendPaymentEvents(Long orderId, List<TimelineEntry> entries, int sequence) {
        if (paymentRepository == null) {
            return sequence;
        }
        List<Payment> payments = paymentRepository.findByOrderId(orderId);
        if (payments == null || payments.isEmpty()) {
            return sequence;
        }
        for (Payment payment : payments) {
            if (payment == null) {
                continue;
            }
            String channel = firstNonBlank(payment.getChannel(), "UNKNOWN");
            if (payment.getCreatedAt() != null) {
                Map<String, Object> meta = new LinkedHashMap<>();
                meta.put("paymentId", payment.getId());
                meta.put("channel", channel);
                meta.put("amount", payment.getAmount());
                meta.put("status", payment.getStatus());
                entries.add(buildEntry(
                        "PAYMENT_CREATED",
                        "PAYMENT",
                        "Payment initiated (" + channel + ")",
                        "Channel " + channel + " for " + (payment.getAmount() != null ? payment.getAmount().toPlainString() : "0.00"),
                        "PAYMENT",
                        payment.getCreatedAt(),
                        meta,
                        sequence++));
            }
            if (payment.getPaidAt() != null) {
                Map<String, Object> meta = new LinkedHashMap<>();
                meta.put("paymentId", payment.getId());
                meta.put("channel", channel);
                meta.put("amount", payment.getAmount());
                meta.put("transactionId", payment.getTransactionId());
                meta.put("providerReference", payment.getProviderReference());
                entries.add(buildEntry(
                        "PAYMENT_PAID",
                        "PAYMENT",
                        "Payment confirmed (" + channel + ")",
                        "Payment confirmed via " + channel,
                        "PAYMENT",
                        payment.getPaidAt(),
                        meta,
                        sequence++));
            }
            if (payment.getRefundedAt() != null) {
                Map<String, Object> meta = new LinkedHashMap<>();
                meta.put("paymentId", payment.getId());
                meta.put("channel", channel);
                meta.put("refundedAmount", payment.getRefundedAmount());
                meta.put("refundReference", payment.getRefundReference());
                meta.put("status", payment.getStatus());
                entries.add(buildEntry(
                        "PAYMENT_REFUNDED",
                        "PAYMENT",
                        "Payment refunded (" + channel + ")",
                        payment.getRefundedAmount() != null
                                ? "Refunded " + payment.getRefundedAmount().toPlainString() + " via " + channel
                                : "Refund recorded via " + channel,
                        "PAYMENT",
                        payment.getRefundedAt(),
                        meta,
                        sequence++));
            }
            String status = payment.getStatus();
            if (("FAILED".equalsIgnoreCase(status)
                    || "EXPIRED".equalsIgnoreCase(status)
                    || "RECONCILE_REQUIRED".equalsIgnoreCase(status)
                    || "REFUNDING".equalsIgnoreCase(status))
                    && (payment.getUpdatedAt() != null || payment.getCallbackAt() != null)) {
                LocalDateTime eventTime = payment.getUpdatedAt() != null ? payment.getUpdatedAt() : payment.getCallbackAt();
                Map<String, Object> meta = new LinkedHashMap<>();
                meta.put("paymentId", payment.getId());
                meta.put("channel", channel);
                meta.put("status", status);
                meta.put("providerReference", payment.getProviderReference());
                entries.add(buildEntry(
                        "PAYMENT_" + status.toUpperCase(),
                        "PAYMENT",
                        "Payment " + status.toLowerCase() + " (" + channel + ")",
                        "Payment status is " + status,
                        "PAYMENT",
                        eventTime,
                        meta,
                        sequence++));
            }
        }
        return sequence;
    }

    private int appendInternalNotes(Long orderId, List<TimelineEntry> entries, int sequence) {
        List<OrderInternalNote> notes = orderInternalNoteRepository.findByOrderIdOrderByCreatedAtAscIdAsc(orderId);
        if (notes == null || notes.isEmpty()) {
            return sequence;
        }
        for (OrderInternalNote note : notes) {
            if (note == null) {
                continue;
            }
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("noteId", note.getId());
            meta.put("authorId", note.getAuthorId());
            entries.add(buildEntry(
                    "INTERNAL_NOTE",
                    "NOTE",
                    "Internal note",
                    note.getContent(),
                    firstNonBlank(note.getAuthorName(), "Admin"),
                    note.getCreatedAt(),
                    meta,
                    sequence++));
        }
        return sequence;
    }

    private int appendAuditLogs(Long orderId, List<TimelineEntry> entries, int sequence) {
        if (securityAuditLogMapper == null) {
            return sequence;
        }
        try {
            String targetResourceId = String.valueOf(orderId);
            List<SecurityAuditLog> logs = securityAuditLogMapper.findByResource(
                    "ORDER", targetResourceId, AUDIT_LOG_FETCH_LIMIT);
            if (logs == null || logs.isEmpty()) {
                return sequence;
            }
            for (SecurityAuditLog audit : logs) {
                if (audit == null || !targetResourceId.equals(audit.getResourceId())) {
                    continue;
                }
                if (isExcludedTimelineAuditAction(audit.getAction())) {
                    continue;
                }
                Map<String, Object> meta = new LinkedHashMap<>();
                meta.put("auditId", audit.getId());
                meta.put("action", audit.getAction());
                meta.put("result", audit.getResult());
                meta.put("actorRole", audit.getActorRole());
                if (audit.getMetadata() != null) {
                    meta.put("rawMetadata", audit.getMetadata());
                }
                entries.add(buildEntry(
                        firstNonBlank(audit.getAction(), "AUDIT_LOG"),
                        "AUDIT",
                        firstNonBlank(audit.getAction(), "Audit event"),
                        firstNonBlank(audit.getMessage(), audit.getAction()),
                        firstNonBlank(audit.getActorUsername(), "SYSTEM"),
                        audit.getCreatedAt(),
                        meta,
                        sequence++));
            }
        } catch (RuntimeException ex) {
            log.warn("Failed to load security audit logs for orderId={} timeline: {}", orderId, ex.getMessage());
        }
        return sequence;
    }

    private static boolean isExcludedTimelineAuditAction(String action) {
        if (action == null) {
            return false;
        }
        String normalized = action.trim().toUpperCase(java.util.Locale.ROOT);
        return "ORDER_INTERNAL_NOTE_ADD".equals(normalized) || normalized.endsWith("_VIEW");
    }

    private Map<String, Object> toNoteMap(OrderInternalNote note) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", note.getId());
        map.put("orderId", note.getOrderId());
        map.put("authorId", note.getAuthorId());
        map.put("authorName", note.getAuthorName());
        map.put("content", note.getContent());
        map.put("createdAt", note.getCreatedAt());
        return map;
    }

    private TimelineEntry buildEntry(String type,
                                     String source,
                                     String title,
                                     String detail,
                                     String actor,
                                     LocalDateTime timestamp,
                                     Map<String, Object> metadata,
                                     int sequence) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("type", type);
        map.put("source", source);
        map.put("title", title);
        map.put("detail", detail);
        map.put("actor", actor);
        map.put("timestamp", timestamp);
        map.put("metadata", metadata);
        return new TimelineEntry(timestamp, sequence, map);
    }

    private static String firstNonBlank(String... candidates) {
        for (String candidate : candidates) {
            if (candidate != null && !candidate.trim().isEmpty()) {
                return candidate.trim();
            }
        }
        return "";
    }

    private static String safeString(String value) {
        return value == null ? "" : value;
    }

    private static final class TimelineEntry {
        private final LocalDateTime timestamp;
        private final int sequence;
        private final Map<String, Object> payload;

        private TimelineEntry(LocalDateTime timestamp, int sequence, Map<String, Object> payload) {
            this.timestamp = timestamp;
            this.sequence = sequence;
            this.payload = payload;
        }
    }
}
