package com.example.shop.service;

import com.example.shop.dto.BrowsingHistoryResponse;
import com.example.shop.entity.BrowsingHistory;
import com.example.shop.entity.Product;
import com.example.shop.repository.BrowsingHistoryRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.util.ProductStatusUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class BrowsingHistoryService {
    public static final int DEFAULT_HISTORY_LIMIT = 50;
    public static final int MAX_HISTORY_PER_USER = 100;

    private final BrowsingHistoryRepository browsingHistoryRepository;
    private final ProductRepository productRepository;

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<BrowsingHistoryResponse> getHistory(Long userId,
                                                    Long categoryId,
                                                    Boolean inStockOnly,
                                                    String keyword,
                                                    Integer limit) {
        requirePositiveId(userId, "User");
        int safeLimit = limit == null ? DEFAULT_HISTORY_LIMIT : Math.max(1, Math.min(limit, MAX_HISTORY_PER_USER));
        List<BrowsingHistory> entries = browsingHistoryRepository.findByUserIdOrderByLastViewedAtDescIdDesc(userId);
        if (entries == null || entries.isEmpty()) {
            return List.of();
        }
        Set<Long> productIds = entries.stream()
                .map(BrowsingHistory::getProductId)
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toSet());
        Map<Long, Product> productsById = loadProductsById(productIds);
        String loweredKeyword = keyword == null || keyword.trim().isEmpty()
                ? null
                : keyword.trim().toLowerCase(Locale.ROOT);

        List<BrowsingHistoryResponse> results = new ArrayList<>(Math.min(entries.size(), safeLimit));
        for (BrowsingHistory entry : entries) {
            if (entry == null) {
                continue;
            }
            Product product = productsById.get(entry.getProductId());
            if (product == null || !ProductStatusUtils.isPublicProduct(product)) {
                continue;
            }
            if (categoryId != null && categoryId > 0 && !categoryId.equals(product.getCategoryId())) {
                continue;
            }
            BrowsingHistoryResponse response = BrowsingHistoryResponse.from(entry, product);
            if (Boolean.TRUE.equals(inStockOnly) && !response.isInStock()) {
                continue;
            }
            if (loweredKeyword != null && !matchesKeyword(response, loweredKeyword)) {
                continue;
            }
            results.add(response);
            if (results.size() >= safeLimit) {
                break;
            }
        }
        return results;
    }

    @Transactional(rollbackFor = Exception.class)
    public BrowsingHistoryResponse recordView(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        Product product = productRepository.findById(productId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        if (!ProductStatusUtils.isPublicProduct(product)) {
            throw new IllegalStateException("Product is not available");
        }
        LocalDateTime now = LocalDateTime.now();
        Optional<BrowsingHistory> existingOpt = browsingHistoryRepository.findByUserIdAndProductId(userId, productId);
        if (existingOpt.isPresent()) {
            BrowsingHistory existing = existingOpt.get();
            int nextCount = existing.getViewCount() == null || existing.getViewCount() < 1
                    ? 1
                    : existing.getViewCount() + 1;
            existing.setViewCount(nextCount);
            existing.setLastViewedAt(now);
            BrowsingHistory saved = browsingHistoryRepository.save(existing);
            return BrowsingHistoryResponse.from(saved, product);
        }
        BrowsingHistory created = new BrowsingHistory();
        created.setUserId(userId);
        created.setProductId(productId);
        created.setViewCount(1);
        created.setLastViewedAt(now);
        created.setCreatedAt(now);
        try {
            BrowsingHistory saved = browsingHistoryRepository.save(created);
            trimOverflow(userId);
            return BrowsingHistoryResponse.from(saved, product);
        } catch (DataIntegrityViolationException ex) {
            log.debug("Concurrent browsing history insert for user {} and product {}, reloading", userId, productId, ex);
            BrowsingHistory raced = browsingHistoryRepository.findByUserIdAndProductId(userId, productId)
                    .orElseThrow(() -> ex);
            raced.setViewCount((raced.getViewCount() == null ? 0 : raced.getViewCount()) + 1);
            raced.setLastViewedAt(now);
            return BrowsingHistoryResponse.from(browsingHistoryRepository.save(raced), product);
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public List<BrowsingHistoryResponse> syncHistory(Long userId, List<Long> productIds) {
        requirePositiveId(userId, "User");
        List<Long> candidateIds = normalizeProductIds(productIds);
        if (!candidateIds.isEmpty()) {
            Map<Long, Product> productsById = loadProductsById(candidateIds);
            List<BrowsingHistory> existing = browsingHistoryRepository.findByUserIdOrderByLastViewedAtDescIdDesc(userId);
            Map<Long, BrowsingHistory> existingByProductId = new HashMap<>(existing.size());
            for (BrowsingHistory item : existing) {
                if (item != null && item.getProductId() != null) {
                    existingByProductId.putIfAbsent(item.getProductId(), item);
                }
            }
            LocalDateTime baseTime = LocalDateTime.now();
            List<BrowsingHistory> toSave = new ArrayList<>();
            int offset = 0;
            for (Long productId : candidateIds) {
                Product product = productsById.get(productId);
                if (product == null || !ProductStatusUtils.isPublicProduct(product)) {
                    continue;
                }
                if (existingByProductId.containsKey(productId)) {
                    continue;
                }
                BrowsingHistory entry = new BrowsingHistory();
                entry.setUserId(userId);
                entry.setProductId(productId);
                entry.setViewCount(1);
                LocalDateTime stamped = baseTime.minusSeconds(offset++);
                entry.setLastViewedAt(stamped);
                entry.setCreatedAt(stamped);
                toSave.add(entry);
                existingByProductId.put(productId, entry);
            }
            if (!toSave.isEmpty()) {
                browsingHistoryRepository.saveAll(toSave);
                trimOverflow(userId);
            }
        }
        return getHistory(userId, null, null, null, MAX_HISTORY_PER_USER);
    }

    @Transactional(rollbackFor = Exception.class)
    public void removeProduct(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        browsingHistoryRepository.deleteByUserIdAndProductId(userId, productId);
    }

    @Transactional(rollbackFor = Exception.class)
    public int clearAll(Long userId) {
        requirePositiveId(userId, "User");
        return browsingHistoryRepository.deleteByUserId(userId);
    }

    private void trimOverflow(Long userId) {
        List<BrowsingHistory> entries = browsingHistoryRepository.findByUserIdOrderByLastViewedAtDescIdDesc(userId);
        if (entries == null || entries.size() <= MAX_HISTORY_PER_USER) {
            return;
        }
        List<Long> overflowIds = entries.subList(MAX_HISTORY_PER_USER, entries.size()).stream()
                .map(BrowsingHistory::getId)
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toList());
        if (!overflowIds.isEmpty()) {
            browsingHistoryRepository.deleteByIdIn(overflowIds);
        }
    }

    private Map<Long, Product> loadProductsById(Collection<Long> productIds) {
        if (productIds == null || productIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<Product> products = productRepository.findAllById(productIds);
        if (products == null || products.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, Product> map = new HashMap<>(products.size());
        for (Product product : products) {
            if (product != null && product.getId() != null) {
                map.putIfAbsent(product.getId(), product);
            }
        }
        return map;
    }

    private List<Long> normalizeProductIds(List<Long> rawIds) {
        if (rawIds == null || rawIds.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<Long> unique = new LinkedHashSet<>();
        for (Long id : rawIds) {
            if (id != null && id > 0) {
                unique.add(id);
                if (unique.size() >= MAX_HISTORY_PER_USER) {
                    break;
                }
            }
        }
        return new ArrayList<>(unique);
    }

    private boolean matchesKeyword(BrowsingHistoryResponse response, String loweredKeyword) {
        String name = response.getProductName() == null ? "" : response.getProductName().toLowerCase(Locale.ROOT);
        String brand = response.getBrand() == null ? "" : response.getBrand().toLowerCase(Locale.ROOT);
        return name.contains(loweredKeyword) || brand.contains(loweredKeyword);
    }

    private void requirePositiveId(Long id, String label) {
        if (id == null || id <= 0) {
            throw new IllegalArgumentException(label + " ID must be positive");
        }
    }
}
