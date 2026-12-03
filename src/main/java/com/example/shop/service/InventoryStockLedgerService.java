package com.example.shop.service;

import com.example.shop.entity.InventoryStockLedger;
import com.example.shop.entity.Product;
import com.example.shop.repository.InventoryStockLedgerRepository;
import com.example.shop.repository.ProductRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import javax.persistence.criteria.Predicate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@Slf4j
public class InventoryStockLedgerService {
    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_EXPORT_BATCH_SIZE = 500;
    private static final int MAX_EVENT_TYPE_LENGTH = 40;
    private static final int MAX_REFERENCE_TYPE_LENGTH = 40;
    private static final int MAX_REFERENCE_ID_LENGTH = 80;
    private static final int MAX_ACTOR_NAME_LENGTH = 120;
    private static final int MAX_REASON_LENGTH = 255;
    private static final Sort LEDGER_SORT = Sort.by(
            Sort.Order.desc("createdAt"),
            Sort.Order.desc("id"));

    @Autowired
    private InventoryStockLedgerRepository inventoryStockLedgerRepository;

    @Autowired(required = false)
    private ProductRepository productRepository;

    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;

    void setProductRepository(ProductRepository productRepository) {
        this.productRepository = productRepository;
    }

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
        entry.setEventType(truncate(defaultIfBlank(eventType, "ADJUSTMENT").toUpperCase(Locale.ROOT), MAX_EVENT_TYPE_LENGTH));
        entry.setDelta(delta);
        entry.setStockBefore(stockBefore);
        entry.setStockAfter(stockAfter);
        entry.setReferenceType(truncateNullable(referenceType, MAX_REFERENCE_TYPE_LENGTH));
        entry.setReferenceId(truncateNullable(referenceId, MAX_REFERENCE_ID_LENGTH));
        entry.setActorName(truncateNullable(actorName, MAX_ACTOR_NAME_LENGTH));
        entry.setReason(truncateNullable(reason, MAX_REASON_LENGTH));
        entry.setCreatedAt(LocalDateTime.now());

        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    try {
                        persistMovementInNewTransaction(entry);
                    } catch (RuntimeException ex) {
                        log.warn("Post-commit stock ledger persistence failed for productId={}, eventType={}: {}",
                                entry.getProductId(), entry.getEventType(), ex.getMessage(), ex);
                    }
                }
            });
            return;
        }
        persistMovementInNewTransaction(entry);
    }

    private void persistMovementInNewTransaction(InventoryStockLedger entry) {
        if (transactionManager == null) {
            inventoryStockLedgerRepository.saveAndFlush(entry);
            return;
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        template.executeWithoutResult(status -> inventoryStockLedgerRepository.saveAndFlush(entry));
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

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> searchLedgerPage(String eventType,
                                                Long productId,
                                                LocalDateTime startAt,
                                                LocalDateTime endAt,
                                                int page,
                                                int size) {
        validateCrossSkuFilters(productId, startAt, endAt);
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size <= 0 ? DEFAULT_PAGE_SIZE : size, MAX_PAGE_SIZE));
        if (inventoryStockLedgerRepository == null) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("items", List.of());
            empty.put("total", 0L);
            empty.put("page", safePage);
            empty.put("size", safeSize);
            empty.put("totalPages", 0);
            return empty;
        }
        String normalizedEventType = normalizeEventTypeFilter(eventType);
        Page<InventoryStockLedger> ledgerPage = inventoryStockLedgerRepository.findAll(
                buildMovementSpecification(normalizedEventType, productId, startAt, endAt),
                PageRequest.of(safePage, safeSize, LEDGER_SORT));
        List<InventoryStockLedger> content = ledgerPage == null || !ledgerPage.hasContent()
                ? List.of()
                : ledgerPage.getContent();
        List<Map<String, Object>> items = enrichLedgerItems(content);

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", items);
        response.put("total", ledgerPage == null ? 0L : ledgerPage.getTotalElements());
        response.put("page", safePage);
        response.put("size", safeSize);
        response.put("totalPages", ledgerPage == null ? 0 : ledgerPage.getTotalPages());
        return response;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Page<InventoryStockLedger> queryLedgerExportPage(String eventType,
                                                            Long productId,
                                                            LocalDateTime startAt,
                                                            LocalDateTime endAt,
                                                            int page,
                                                            int batchSize) {
        validateCrossSkuFilters(productId, startAt, endAt);
        if (inventoryStockLedgerRepository == null) {
            return Page.empty();
        }
        int safePage = Math.max(0, page);
        int safeBatchSize = Math.max(1, Math.min(batchSize <= 0 ? MAX_EXPORT_BATCH_SIZE : batchSize, MAX_EXPORT_BATCH_SIZE));
        String normalizedEventType = normalizeEventTypeFilter(eventType);
        Page<InventoryStockLedger> result = inventoryStockLedgerRepository.findAll(
                buildMovementSpecification(normalizedEventType, productId, startAt, endAt),
                PageRequest.of(safePage, safeBatchSize, LEDGER_SORT));
        return result == null ? Page.empty() : result;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Map<String, Object>> enrichLedgerItems(List<InventoryStockLedger> entries) {
        if (entries == null || entries.isEmpty()) {
            return List.of();
        }
        Map<Long, Product> productsById = loadProductsById(entries);
        List<Map<String, Object>> items = new ArrayList<>(entries.size());
        for (InventoryStockLedger entry : entries) {
            if (entry == null) {
                continue;
            }
            Product product = entry.getProductId() == null ? null : productsById.get(entry.getProductId());
            Map<String, Object> item = toLedgerItem(entry);
            item.put("productName", resolveProductName(product, entry.getProductId()));
            item.put("sku", resolveProductSku(product, entry.getProductId()));
            items.add(item);
        }
        return items;
    }

    private void validateCrossSkuFilters(Long productId, LocalDateTime startAt, LocalDateTime endAt) {
        if (productId != null && productId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "productId must be greater than 0");
        }
        if (startAt != null && endAt != null && startAt.isAfter(endAt)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "startAt must not be after endAt");
        }
    }

    private Specification<InventoryStockLedger> buildMovementSpecification(String normalizedEventType,
                                                                           Long productId,
                                                                           LocalDateTime startAt,
                                                                           LocalDateTime endAt) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (productId != null) {
                predicates.add(cb.equal(root.get("productId"), productId));
            }
            if (startAt != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("createdAt"), startAt));
            }
            if (endAt != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("createdAt"), endAt));
            }
            if (normalizedEventType != null) {
                predicates.add(cb.equal(root.get("eventType"), normalizedEventType));
            }
            return predicates.isEmpty() ? cb.conjunction() : cb.and(predicates.toArray(new Predicate[0]));
        };
    }

    private Map<Long, Product> loadProductsById(Collection<InventoryStockLedger> entries) {
        if (productRepository == null || entries == null || entries.isEmpty()) {
            return Collections.emptyMap();
        }
        Set<Long> productIds = new LinkedHashSet<>();
        for (InventoryStockLedger entry : entries) {
            if (entry != null && entry.getProductId() != null && entry.getProductId() > 0) {
                productIds.add(entry.getProductId());
            }
        }
        if (productIds.isEmpty()) {
            return Collections.emptyMap();
        }
        Iterable<Product> products = productRepository.findAllById(productIds);
        if (products == null) {
            return Collections.emptyMap();
        }
        Map<Long, Product> map = new LinkedHashMap<>();
        for (Product product : products) {
            if (product != null && product.getId() != null) {
                map.put(product.getId(), product);
            }
        }
        return map;
    }

    private static String resolveProductName(Product product, Long productId) {
        if (product != null && product.getName() != null && !product.getName().trim().isEmpty()) {
            return product.getName().trim();
        }
        return productId == null ? "" : "#" + productId;
    }

    private static String resolveProductSku(Product product, Long productId) {
        if (product != null) {
            List<Map<String, Object>> variants = product.getVariantsList();
            if (variants != null) {
                for (Map<String, Object> variant : variants) {
                    if (variant == null) {
                        continue;
                    }
                    Object rawSku = variant.get("sku");
                    if (rawSku != null) {
                        String sku = String.valueOf(rawSku).trim();
                        if (!sku.isEmpty() && !"null".equalsIgnoreCase(sku)) {
                            return sku;
                        }
                    }
                }
            }
        }
        return productId == null ? "" : "SKU-" + productId;
    }

    private static String normalizeEventTypeFilter(String eventType) {
        String trimmed = truncateNullable(eventType, MAX_EVENT_TYPE_LENGTH);
        return trimmed == null ? null : trimmed.toUpperCase(Locale.ROOT);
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
