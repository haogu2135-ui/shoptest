package com.example.shop.service;

import com.example.shop.entity.InventoryStockLedger;
import com.example.shop.repository.InventoryStockLedgerRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
@Slf4j
public class InventoryStockLedgerService {
    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_EVENT_TYPE_LENGTH = 40;
    private static final int MAX_REFERENCE_TYPE_LENGTH = 40;
    private static final int MAX_REFERENCE_ID_LENGTH = 80;
    private static final int MAX_ACTOR_NAME_LENGTH = 120;
    private static final int MAX_REASON_LENGTH = 255;

    @Autowired
    private InventoryStockLedgerRepository inventoryStockLedgerRepository;

    @Transactional(rollbackFor = Exception.class)
    public void recordMovement(Long productId,
                               String eventType,
                               int delta,
                               int stockBefore,
                               int stockAfter,
                               String referenceType,
                               String referenceId,
                               String actorName,
                               String reason) {
        if (productId == null || productId <= 0 || inventoryStockLedgerRepository == null) {
            log.debug("Skipping stock ledger movement recording for invalid productId={}", productId);
            return;
        }
        InventoryStockLedger entry = new InventoryStockLedger();
        entry.setProductId(productId);
        entry.setEventType(truncate(defaultIfBlank(eventType, "ADJUSTMENT"), MAX_EVENT_TYPE_LENGTH));
        entry.setDelta(delta);
        entry.setStockBefore(stockBefore);
        entry.setStockAfter(stockAfter);
        entry.setReferenceType(truncateNullable(referenceType, MAX_REFERENCE_TYPE_LENGTH));
        entry.setReferenceId(truncateNullable(referenceId, MAX_REFERENCE_ID_LENGTH));
        entry.setActorName(truncateNullable(actorName, MAX_ACTOR_NAME_LENGTH));
        entry.setReason(truncateNullable(reason, MAX_REASON_LENGTH));
        entry.setCreatedAt(LocalDateTime.now());
        inventoryStockLedgerRepository.save(entry);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> getProductLedgerPage(Long productId, int page, int size) {
        if (productId == null || productId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid product ID");
        }
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size, MAX_PAGE_SIZE));
        Page<InventoryStockLedger> ledgerPage = inventoryStockLedgerRepository
                .findByProductIdOrderByCreatedAtDescIdDesc(productId, PageRequest.of(safePage, safeSize));
        List<Map<String, Object>> items = ledgerPage.getContent().stream()
                .map(this::toLedgerItem)
                .collect(Collectors.toList());

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", items);
        response.put("page", safePage);
        response.put("size", safeSize);
        response.put("total", ledgerPage.getTotalElements());
        response.put("totalPages", ledgerPage.getTotalPages());
        return response;
    }

    private Map<String, Object> toLedgerItem(InventoryStockLedger entry) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", entry.getId());
        item.put("productId", entry.getProductId());
        item.put("eventType", entry.getEventType());
        item.put("delta", entry.getDelta());
        item.put("stockBefore", entry.getStockBefore());
        item.put("stockAfter", entry.getStockAfter());
        item.put("referenceType", entry.getReferenceType());
        item.put("referenceId", entry.getReferenceId());
        item.put("actorName", entry.getActorName());
        item.put("reason", entry.getReason());
        item.put("createdAt", entry.getCreatedAt());
        return item;
    }

    private static String defaultIfBlank(String value, String fallback) {
        if (value == null || value.trim().isEmpty()) {
            return fallback;
        }
        return value.trim();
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
