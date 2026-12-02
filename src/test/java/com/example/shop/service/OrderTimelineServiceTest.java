package com.example.shop.service;

import com.example.shop.entity.Order;
import com.example.shop.entity.OrderInternalNote;
import com.example.shop.entity.Payment;
import com.example.shop.entity.SecurityAuditLog;
import com.example.shop.repository.OrderInternalNoteRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.SecurityAuditLogMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OrderTimelineServiceTest {
    private OrderRepository orderRepository;
    private OrderInternalNoteRepository noteRepository;
    private PaymentRepository paymentRepository;
    private SecurityAuditLogMapper auditLogMapper;
    private OrderTimelineService service;

    @BeforeEach
    void setUp() {
        orderRepository = mock(OrderRepository.class);
        noteRepository = mock(OrderInternalNoteRepository.class);
        paymentRepository = mock(PaymentRepository.class);
        auditLogMapper = mock(SecurityAuditLogMapper.class);

        service = new OrderTimelineService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderInternalNoteRepository", noteRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "securityAuditLogMapper", auditLogMapper);
    }

    @Test
    void addNoteValidatesOrderExistsAndContentBounds() {
        when(orderRepository.findById(404L)).thenReturn(null);
        ResponseStatusException notFound = assertThrows(ResponseStatusException.class,
                () -> service.addNote(404L, 1L, "ops", "Checking package"));
        assertEquals(HttpStatus.NOT_FOUND, notFound.getStatus());

        Order order = new Order();
        order.setId(10L);
        when(orderRepository.findById(10L)).thenReturn(order);

        ResponseStatusException blank = assertThrows(ResponseStatusException.class,
                () -> service.addNote(10L, 1L, "ops", "   "));
        assertEquals(HttpStatus.BAD_REQUEST, blank.getStatus());

        ResponseStatusException tooLong = assertThrows(ResponseStatusException.class,
                () -> service.addNote(10L, 1L, "ops", "x".repeat(1001)));
        assertEquals(HttpStatus.BAD_REQUEST, tooLong.getStatus());
    }

    @Test
    void addNoteAndListNotesPersistAndSerializeFields() {
        Order order = new Order();
        order.setId(22L);
        when(orderRepository.findById(22L)).thenReturn(order);
        when(noteRepository.save(any(OrderInternalNote.class))).thenAnswer(inv -> {
            OrderInternalNote note = inv.getArgument(0);
            note.setId(501L);
            return note;
        });

        Map<String, Object> created = service.addNote(22L, 7L, "  Maria Ops  ", "  Confirmed carrier handoff  ");
        assertEquals(501L, created.get("id"));
        assertEquals(22L, created.get("orderId"));
        assertEquals(7L, created.get("authorId"));
        assertEquals("Maria Ops", created.get("authorName"));
        assertEquals("Confirmed carrier handoff", created.get("content"));

        OrderInternalNote persisted = new OrderInternalNote();
        persisted.setId(501L);
        persisted.setOrderId(22L);
        persisted.setAuthorId(7L);
        persisted.setAuthorName("Maria Ops");
        persisted.setContent("Confirmed carrier handoff");
        persisted.setCreatedAt(LocalDateTime.of(2026, 12, 1, 10, 0));
        when(noteRepository.findByOrderIdOrderByCreatedAtAscIdAsc(22L)).thenReturn(List.of(persisted));

        List<Map<String, Object>> listed = service.listNotes(22L);
        assertEquals(1, listed.size());
        assertEquals("Confirmed carrier handoff", listed.get(0).get("content"));
        verify(noteRepository).findByOrderIdOrderByCreatedAtAscIdAsc(22L);
    }

    @Test
    void getTimelineAggregatesOrderPaymentsNotesAndAuditLogsChronologically() {
        LocalDateTime t1 = LocalDateTime.of(2026, 12, 1, 9, 0);
        LocalDateTime t2 = LocalDateTime.of(2026, 12, 1, 9, 5);
        LocalDateTime t3 = LocalDateTime.of(2026, 12, 1, 9, 30);
        LocalDateTime t4 = LocalDateTime.of(2026, 12, 1, 10, 0);
        LocalDateTime t5 = LocalDateTime.of(2026, 12, 1, 11, 0);

        Order order = new Order();
        order.setId(33L);
        order.setOrderNo("SO-33");
        order.setStatus("SHIPPED");
        order.setTotalAmount(new BigDecimal("299.00"));
        order.setTrackingNumber("TRK-33");
        order.setCreatedAt(t1);
        order.setShippedAt(t4);

        Payment payment = new Payment();
        payment.setId(701L);
        payment.setOrderId(33L);
        payment.setChannel("STRIPE");
        payment.setStatus("PAID");
        payment.setAmount(new BigDecimal("299.00"));
        payment.setCreatedAt(t1.plusMinutes(1));
        payment.setPaidAt(t2);

        OrderInternalNote note = new OrderInternalNote();
        note.setId(801L);
        note.setOrderId(33L);
        note.setAuthorName("Carlos CS");
        note.setContent("Customer requested morning delivery");
        note.setCreatedAt(t3);

        SecurityAuditLog matchingAudit = new SecurityAuditLog();
        matchingAudit.setId(901L);
        matchingAudit.setAction("ORDER_SHIP");
        matchingAudit.setResult("SUCCESS");
        matchingAudit.setActorUsername("warehouse_admin");
        matchingAudit.setResourceType("ORDER");
        matchingAudit.setResourceId("33");
        matchingAudit.setMessage("Shipped via DHL");
        matchingAudit.setCreatedAt(t5);

        SecurityAuditLog duplicateNoteAudit = new SecurityAuditLog();
        duplicateNoteAudit.setId(902L);
        duplicateNoteAudit.setAction("ORDER_INTERNAL_NOTE_ADD");
        duplicateNoteAudit.setResult("SUCCESS");
        duplicateNoteAudit.setResourceType("ORDER");
        duplicateNoteAudit.setResourceId("33");
        duplicateNoteAudit.setMessage("Added internal note");
        duplicateNoteAudit.setCreatedAt(t3);

        SecurityAuditLog readOnlyViewAudit = new SecurityAuditLog();
        readOnlyViewAudit.setId(903L);
        readOnlyViewAudit.setAction("ORDER_TIMELINE_VIEW");
        readOnlyViewAudit.setResult("SUCCESS");
        readOnlyViewAudit.setResourceType("ORDER");
        readOnlyViewAudit.setResourceId("33");
        readOnlyViewAudit.setCreatedAt(t5);

        SecurityAuditLog otherOrderAudit = new SecurityAuditLog();
        otherOrderAudit.setId(904L);
        otherOrderAudit.setAction("ORDER_SHIP");
        otherOrderAudit.setResult("SUCCESS");
        otherOrderAudit.setResourceType("ORDER");
        otherOrderAudit.setResourceId("999");
        otherOrderAudit.setCreatedAt(t5);

        when(orderRepository.findById(33L)).thenReturn(order);
        when(paymentRepository.findByOrderId(33L)).thenReturn(List.of(payment));
        when(noteRepository.findByOrderIdOrderByCreatedAtAscIdAsc(33L)).thenReturn(List.of(note));
        when(auditLogMapper.findByResource(eq("ORDER"), eq("33"), eq(200)))
                .thenReturn(List.of(matchingAudit, duplicateNoteAudit, readOnlyViewAudit, otherOrderAudit));

        List<Map<String, Object>> timeline = service.getTimeline(33L);
        assertEquals(6, timeline.size());
        assertEquals("ORDER_CREATED", timeline.get(0).get("type"));
        assertEquals("PAYMENT_CREATED", timeline.get(1).get("type"));
        assertEquals("PAYMENT_PAID", timeline.get(2).get("type"));
        assertEquals("INTERNAL_NOTE", timeline.get(3).get("type"));
        assertEquals("ORDER_SHIPPED", timeline.get(4).get("type"));
        assertEquals("ORDER_SHIP", timeline.get(5).get("type"));
        assertTrue(timeline.stream().noneMatch(e -> "ORDER_INTERNAL_NOTE_ADD".equals(e.get("type"))));
        assertTrue(timeline.stream().noneMatch(e -> "ORDER_TIMELINE_VIEW".equals(e.get("type"))));
        assertTrue(timeline.stream().noneMatch(e -> "999".equals(String.valueOf(e.get("detail")))));
        verify(auditLogMapper).findByResource("ORDER", "33", 200);
    }

    @Test
    void getTimelineRespectsRbacVisibilityFlagsForPaymentsAndAuditLogs() {
        LocalDateTime t1 = LocalDateTime.of(2026, 12, 1, 9, 0);
        Order order = new Order();
        order.setId(44L);
        order.setOrderNo("SO-44");
        order.setStatus("PENDING_SHIPMENT");
        order.setCreatedAt(t1);

        Payment payment = new Payment();
        payment.setId(744L);
        payment.setOrderId(44L);
        payment.setChannel("STRIPE");
        payment.setStatus("PAID");
        payment.setProviderReference("cs_secret_44");
        payment.setCreatedAt(t1.plusMinutes(1));
        payment.setPaidAt(t1.plusMinutes(2));

        OrderInternalNote note = new OrderInternalNote();
        note.setId(844L);
        note.setOrderId(44L);
        note.setAuthorName("Ops");
        note.setContent("VIP customer");
        note.setCreatedAt(t1.plusMinutes(3));

        SecurityAuditLog audit = new SecurityAuditLog();
        audit.setId(944L);
        audit.setAction("ORDER_REFUND");
        audit.setResourceType("ORDER");
        audit.setResourceId("44");
        audit.setActorUsername("finance_admin");
        audit.setCreatedAt(t1.plusMinutes(4));

        when(orderRepository.findById(44L)).thenReturn(order);
        when(paymentRepository.findByOrderId(44L)).thenReturn(List.of(payment));
        when(noteRepository.findByOrderIdOrderByCreatedAtAscIdAsc(44L)).thenReturn(List.of(note));
        when(auditLogMapper.findByResource("ORDER", "44", 200)).thenReturn(List.of(audit));

        List<Map<String, Object>> minimal = service.getTimeline(44L, false, false);
        assertEquals(2, minimal.size());
        assertTrue(minimal.stream().noneMatch(e -> "PAYMENT".equals(e.get("source"))));
        assertTrue(minimal.stream().noneMatch(e -> "AUDIT".equals(e.get("source"))));

        List<Map<String, Object>> withPaymentsOnly = service.getTimeline(44L, true, false);
        assertEquals(4, withPaymentsOnly.size());
        assertTrue(withPaymentsOnly.stream().anyMatch(e -> "PAYMENT".equals(e.get("source"))));
        assertTrue(withPaymentsOnly.stream().noneMatch(e -> "AUDIT".equals(e.get("source"))));

        List<Map<String, Object>> withAuditOnly = service.getTimeline(44L, false, true);
        assertEquals(3, withAuditOnly.size());
        assertTrue(withAuditOnly.stream().noneMatch(e -> "PAYMENT".equals(e.get("source"))));
        assertTrue(withAuditOnly.stream().anyMatch(e -> "AUDIT".equals(e.get("source"))));
    }
}
