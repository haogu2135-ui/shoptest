package com.example.shop.service;

import com.example.shop.entity.InventoryStockLedger;
import com.example.shop.repository.InventoryStockLedgerRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class InventoryStockLedgerServiceTest {
    private InventoryStockLedgerRepository ledgerRepository;
    private InventoryStockLedgerService service;

    @BeforeEach
    void setUp() {
        ledgerRepository = mock(InventoryStockLedgerRepository.class);
        service = new InventoryStockLedgerService();
        ReflectionTestUtils.setField(service, "inventoryStockLedgerRepository", ledgerRepository);
    }

    @Test
    void recordMovementPersistsSanitizedEntryAndSkipsInvalidProductId() {
        service.recordMovement(null, "ORDER_RESERVE", -2, 10, 8, "ORDER", "100", "CHECKOUT", "Reserved");
        verify(ledgerRepository, never()).saveAndFlush(any());
        verify(ledgerRepository, never()).save(any());

        service.recordMovement(42L, "ORDER_RESERVE", -2, 10, 8, "ORDER", "100", "CHECKOUT", "Reserved");
        ArgumentCaptor<InventoryStockLedger> captor = ArgumentCaptor.forClass(InventoryStockLedger.class);
        verify(ledgerRepository).saveAndFlush(captor.capture());

        InventoryStockLedger saved = captor.getValue();
        assertEquals(42L, saved.getProductId());
        assertEquals("ORDER_RESERVE", saved.getEventType());
        assertEquals(-2, saved.getDelta());
        assertEquals(10, saved.getStockBefore());
        assertEquals(8, saved.getStockAfter());
        assertEquals("ORDER", saved.getReferenceType());
        assertEquals("100", saved.getReferenceId());
        assertEquals("CHECKOUT", saved.getActorName());
        assertEquals("Reserved", saved.getReason());
    }

    @Test
    @SuppressWarnings("unchecked")
    void getProductLedgerPageReturnsBoundedEnvelopeAndRejectsInvalidProductId() {
        ResponseStatusException badId = assertThrows(ResponseStatusException.class,
                () -> service.getProductLedgerPage(0L, 0, 20));
        assertEquals(HttpStatus.BAD_REQUEST, badId.getStatus());

        InventoryStockLedger row = new InventoryStockLedger();
        row.setId(9L);
        row.setProductId(42L);
        row.setEventType("BATCH_ADJUST");
        row.setDelta(15);
        row.setStockBefore(5);
        row.setStockAfter(20);
        row.setReferenceType("ADMIN");
        row.setReferenceId("batch-1");
        row.setActorName("admin");
        row.setReason("Restock shipment");
        row.setCreatedAt(LocalDateTime.of(2026, 12, 1, 12, 0));

        when(ledgerRepository.findByProductIdOrderByCreatedAtDescIdDesc(eq(42L), eq(PageRequest.of(0, 100))))
                .thenReturn(new PageImpl<>(List.of(row), PageRequest.of(0, 100), 1));

        Map<String, Object> page = service.getProductLedgerPage(42L, -2, 500);
        assertEquals(0, page.get("page"));
        assertEquals(100, page.get("size"));
        assertEquals(1L, page.get("total"));
        assertEquals(1, page.get("totalPages"));
        List<Map<String, Object>> items = (List<Map<String, Object>>) page.get("items");
        assertEquals(1, items.size());
        assertEquals(9L, items.get(0).get("id"));
        assertEquals(15, items.get(0).get("delta"));
        assertEquals("BATCH_ADJUST", items.get(0).get("eventType"));
    }
}
