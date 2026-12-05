package com.example.shop.service;

import com.example.shop.dto.SavedCartItemResponse;
import com.example.shop.entity.Product;
import com.example.shop.entity.SavedCartItem;
import com.example.shop.module.cart.CartModule;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SavedCartItemRepository;
import com.example.shop.util.ProductStatusUtils;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;

@Service
@Slf4j
public class SavedCartItemService {
    public static final int DEFAULT_MAX_SAVED_ITEMS_PER_USER = 50;
    public static final int HARD_MAX_SAVED_ITEMS_PER_USER = 200;
    public static final int MAX_SYNC_ITEMS = 50;
    private static final int DEFAULT_MAX_QUANTITY_PER_LINE = 99;
    private static final int HARD_MAX_QUANTITY_PER_LINE = 999;
    private static final int DEFAULT_SELECTED_SPECS_MAX_CHARS = 2000;
    private static final int HARD_SELECTED_SPECS_MAX_CHARS = 8000;
    private static final char[] HEX_DIGITS = "0123456789abcdef".toCharArray();

    private final SavedCartItemRepository savedCartItemRepository;
    private final ProductRepository productRepository;
    private final ProductVariantService productVariantService;
    private final CartModule cartService;
    private final RuntimeConfigService runtimeConfig;
    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;

    @Autowired
    public SavedCartItemService(SavedCartItemRepository savedCartItemRepository,
                                ProductRepository productRepository,
                                ProductVariantService productVariantService,
                                CartModule cartService,
                                @Autowired(required = false) RuntimeConfigService runtimeConfig) {
        this.savedCartItemRepository = savedCartItemRepository;
        this.productRepository = productRepository;
        this.productVariantService = productVariantService;
        this.cartService = cartService;
        this.runtimeConfig = runtimeConfig;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<SavedCartItemResponse> getSavedItems(Long userId) {
        requirePositiveId(userId, "User");
        List<SavedCartItem> items = savedCartItemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(userId);
        return toResponses(items);
    }

    public SavedCartItemResponse saveItem(Long userId, Long productId, Integer quantity, String selectedSpecs) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        int normalizedQuantity = normalizeQuantity(quantity == null ? 1 : quantity);
        try {
            return executeInNewTransaction(() -> saveItemInTx(userId, productId, normalizedQuantity, selectedSpecs));
        } catch (DataIntegrityViolationException ex) {
            log.debug("Recovering concurrent duplicate saved cart insert for userId={}, productId={}", userId, productId, ex);
            return executeInNewTransaction(() -> mergeRacedSavedItemInTx(userId, productId, normalizedQuantity, selectedSpecs, ex));
        }
    }

    private SavedCartItemResponse saveItemInTx(Long userId, Long productId, int normalizedQuantity, String selectedSpecs) {
        Product product = productRepository.findById(productId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        if (!ProductStatusUtils.isPublicProduct(product)) {
            throw new IllegalStateException("Product is not available");
        }
        String normalizedSpecs = normalizeSelectedSpecs(selectedSpecs);
        productVariantService.validateSelection(product, normalizedSpecs);
        String specsHash = hashSelectedSpecs(normalizedSpecs);

        LocalDateTime now = LocalDateTime.now();
        Optional<SavedCartItem> existingOpt = savedCartItemRepository
                .findByUserIdAndProductIdAndSelectedSpecsHash(userId, productId, specsHash);
        if (existingOpt.isPresent()) {
            SavedCartItem existing = existingOpt.get();
            int currentQuantity = existing.getQuantity() == null ? 0 : existing.getQuantity();
            existing.setQuantity(Math.min(maxQuantityPerLine(), Math.max(1, currentQuantity + normalizedQuantity)));
            existing.setSelectedSpecs(normalizedSpecs);
            existing.setUpdatedAt(now);
            SavedCartItem saved = savedCartItemRepository.save(existing);
            savedCartItemRepository.flush();
            return hydrate(saved, product);
        }

        if (savedCartItemRepository.countByUserId(userId) >= maxSavedItemsPerUser()) {
            throw new IllegalStateException("Saved items limit reached");
        }

        SavedCartItem entity = new SavedCartItem();
        entity.setUserId(userId);
        entity.setProductId(productId);
        entity.setQuantity(normalizedQuantity);
        entity.setSelectedSpecs(normalizedSpecs);
        entity.setSelectedSpecsHash(specsHash);
        entity.setCreatedAt(now);
        entity.setUpdatedAt(now);

        SavedCartItem saved = savedCartItemRepository.save(entity);
        savedCartItemRepository.flush();
        return hydrate(saved, product);
    }

    private SavedCartItemResponse mergeRacedSavedItemInTx(Long userId,
                                                          Long productId,
                                                          int normalizedQuantity,
                                                          String selectedSpecs,
                                                          DataIntegrityViolationException cause) {
        Product product = productRepository.findById(productId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        String normalizedSpecs = normalizeSelectedSpecs(selectedSpecs);
        String specsHash = hashSelectedSpecs(normalizedSpecs);
        SavedCartItem raced = savedCartItemRepository
                .findByUserIdAndProductIdAndSelectedSpecsHash(userId, productId, specsHash)
                .orElseThrow(() -> new IllegalStateException("Unable to save item for later", cause));
        int currentQuantity = raced.getQuantity() == null ? 0 : raced.getQuantity();
        raced.setQuantity(Math.min(maxQuantityPerLine(), Math.max(1, currentQuantity + normalizedQuantity)));
        raced.setSelectedSpecs(normalizedSpecs);
        raced.setUpdatedAt(LocalDateTime.now());
        SavedCartItem saved = savedCartItemRepository.save(raced);
        savedCartItemRepository.flush();
        return hydrate(saved, product);
    }

    public List<SavedCartItemResponse> syncItems(Long userId, List<SavedItemInput> items) {
        requirePositiveId(userId, "User");
        if (items == null) {
            throw new IllegalArgumentException("Saved items payload is required");
        }
        if (items.size() > MAX_SYNC_ITEMS) {
            throw new IllegalArgumentException("Cannot sync more than " + MAX_SYNC_ITEMS + " saved items at once");
        }
        if (items.isEmpty()) {
            return getSavedItems(userId);
        }

        Set<Long> productIds = new LinkedHashSet<>(items.size());
        for (SavedItemInput input : items) {
            if (input != null && input.getProductId() != null && input.getProductId() > 0) {
                productIds.add(input.getProductId());
            }
        }
        if (productIds.isEmpty()) {
            return getSavedItems(userId);
        }

        Map<Long, Product> productsById = loadProductsById(productIds);
        List<SavedCartItem> existingItems = savedCartItemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(userId);
        Map<String, SavedCartItem> existingByKey = new HashMap<>(existingItems.size());
        for (SavedCartItem existing : existingItems) {
            if (existing != null && existing.getProductId() != null) {
                String hash = existing.getSelectedSpecsHash() == null ? "" : existing.getSelectedSpecsHash();
                existingByKey.putIfAbsent(itemKey(existing.getProductId(), hash), existing);
            }
        }

        int maxItems = maxSavedItemsPerUser();
        int maxQty = maxQuantityPerLine();
        int remainingSlots = Math.max(0, maxItems - existingItems.size());
        LocalDateTime now = LocalDateTime.now();

        for (SavedItemInput input : items) {
            if (input == null || input.getProductId() == null || input.getProductId() <= 0) {
                continue;
            }
            Product product = productsById.get(input.getProductId());
            if (product == null || !ProductStatusUtils.isPublicProduct(product)) {
                log.debug("Skipping unavailable productId={} during saved-items sync for userId={}",
                        input.getProductId(), userId);
                continue;
            }
            String normalizedSpecs;
            try {
                normalizedSpecs = normalizeSelectedSpecs(input.getSelectedSpecs());
                productVariantService.validateSelection(product, normalizedSpecs);
            } catch (IllegalArgumentException | IllegalStateException ex) {
                log.debug("Skipping invalid selectedSpecs for productId={} during saved-items sync: {}",
                        input.getProductId(), ex.getMessage());
                continue;
            }

            int clampedQty = clampQuantity(input.getQuantity(), maxQty);
            String specsHash = hashSelectedSpecs(normalizedSpecs);
            String key = itemKey(input.getProductId(), specsHash);
            SavedCartItem existing = existingByKey.get(key);
            if (existing != null) {
                int existingQty = existing.getQuantity() == null ? 1 : existing.getQuantity();
                int nextQty = Math.min(maxQty, Math.max(existingQty, clampedQty));
                if (nextQty != existingQty) {
                    SavedCartItem updated = executeInNewTransaction(() -> {
                        existing.setQuantity(nextQty);
                        existing.setUpdatedAt(now);
                        SavedCartItem persisted = savedCartItemRepository.save(existing);
                        savedCartItemRepository.flush();
                        return persisted;
                    });
                    existingByKey.put(key, updated);
                }
                continue;
            }

            if (remainingSlots <= 0) {
                break;
            }
            SavedCartItem created = new SavedCartItem();
            created.setUserId(userId);
            created.setProductId(input.getProductId());
            created.setQuantity(clampedQty);
            created.setSelectedSpecs(normalizedSpecs);
            created.setSelectedSpecsHash(specsHash);
            created.setCreatedAt(now);
            created.setUpdatedAt(now);
            try {
                SavedCartItem saved = executeInNewTransaction(() -> {
                    SavedCartItem persisted = savedCartItemRepository.save(created);
                    savedCartItemRepository.flush();
                    return persisted;
                });
                existingByKey.put(key, saved);
                remainingSlots--;
            } catch (DataIntegrityViolationException ex) {
                log.debug("Skipping concurrent duplicate saved item during sync for userId={}, productId={}",
                        userId, input.getProductId(), ex);
            }
        }

        return getSavedItems(userId);
    }

    private <T> T executeInNewTransaction(Supplier<T> action) {
        if (transactionManager == null) {
            return action.get();
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template.execute(status -> action.get());
    }

    @Transactional(rollbackFor = Exception.class)
    public List<SavedCartItemResponse> moveToCart(Long userId, Long savedItemId) {
        requirePositiveId(userId, "User");
        requirePositiveId(savedItemId, "Saved item");

        SavedCartItem savedItem = savedCartItemRepository.findByIdAndUserId(savedItemId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Saved item not found"));

        int quantity = savedItem.getQuantity() == null || savedItem.getQuantity() < 1 ? 1 : savedItem.getQuantity();
        // Atomic move: cartService.addToCart validates live product status, variant selection,
        // live stock (including existing cart quantity), and cart line limits before deleting.
        cartService.addToCart(userId, savedItem.getProductId(), quantity, savedItem.getSelectedSpecs());
        savedCartItemRepository.delete(savedItem);
        savedCartItemRepository.flush();
        log.info("Moved savedCartItemId={} (productId={}, qty={}) to cart for userId={}",
                savedItemId, savedItem.getProductId(), quantity, userId);
        return getSavedItems(userId);
    }

    @Transactional(rollbackFor = Exception.class)
    public void removeSavedItem(Long userId, Long savedItemId) {
        requirePositiveId(userId, "User");
        requirePositiveId(savedItemId, "Saved item");
        savedCartItemRepository.deleteByIdAndUserId(savedItemId, userId);
    }

    @Transactional(rollbackFor = Exception.class)
    public int clearSavedItems(Long userId) {
        requirePositiveId(userId, "User");
        return savedCartItemRepository.deleteByUserId(userId);
    }

    public Map<String, Object> moveAllToCart(Long userId) {
        requirePositiveId(userId, "User");
        List<SavedCartItem> saved = savedCartItemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(userId);
        int movedCount = 0;
        List<Map<String, Object>> skippedItems = new ArrayList<>();
        if (saved != null && !saved.isEmpty()) {
            Set<Long> productIds = new LinkedHashSet<>(saved.size());
            for (SavedCartItem item : saved) {
                if (item != null && item.getProductId() != null && item.getProductId() > 0) {
                    productIds.add(item.getProductId());
                }
            }
            Map<Long, Product> productsById = loadProductsById(productIds);
            for (SavedCartItem item : saved) {
                if (item == null || item.getId() == null) {
                    continue;
                }
                int quantity = item.getQuantity() == null || item.getQuantity() < 1 ? 1 : item.getQuantity();
                try {
                    executeInNewTransaction(() -> {
                        cartService.addToCart(userId, item.getProductId(), quantity, item.getSelectedSpecs());
                        savedCartItemRepository.deleteByIdAndUserId(item.getId(), userId);
                        savedCartItemRepository.flush();
                        return Boolean.TRUE;
                    });
                    movedCount++;
                } catch (IllegalArgumentException | IllegalStateException | ResponseStatusException ex) {
                    String reason = ex instanceof ResponseStatusException
                            ? (((ResponseStatusException) ex).getReason() != null
                                ? ((ResponseStatusException) ex).getReason()
                                : ex.getMessage())
                            : ex.getMessage();
                    String resolvedReason = reason == null || reason.isBlank() ? "Unable to move to cart" : reason;
                    log.debug("Skipped moving savedCartItemId={} (productId={}) for userId={}: {}",
                            item.getId(), item.getProductId(), userId, resolvedReason);
                    Product product = productsById.get(item.getProductId());
                    Map<String, Object> skipped = new java.util.LinkedHashMap<>();
                    skipped.put("id", item.getId());
                    skipped.put("productId", item.getProductId());
                    skipped.put("productName", product != null ? product.getName() : "Unavailable product");
                    skipped.put("reason", resolvedReason);
                    skippedItems.add(skipped);
                }
            }
        }
        List<SavedCartItemResponse> remaining = getSavedItems(userId);
        Map<String, Object> result = new java.util.LinkedHashMap<>();
        result.put("message", "Moved " + movedCount + " saved item(s) to cart");
        result.put("movedCount", movedCount);
        result.put("skippedCount", skippedItems.size());
        result.put("skippedItems", skippedItems);
        result.put("savedItems", remaining);
        return result;
    }

    static String hashSelectedSpecs(String normalizedSpecs) {
        if (normalizedSpecs == null || normalizedSpecs.isEmpty()) {
            return "";
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(normalizedSpecs.getBytes(StandardCharsets.UTF_8));
            char[] hex = new char[hash.length * 2];
            for (int i = 0; i < hash.length; i++) {
                int value = hash[i] & 0xFF;
                hex[i * 2] = HEX_DIGITS[value >>> 4];
                hex[i * 2 + 1] = HEX_DIGITS[value & 0x0F];
            }
            return new String(hex);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 digest unavailable", ex);
        }
    }

    private List<SavedCartItemResponse> toResponses(List<SavedCartItem> items) {
        if (items == null || items.isEmpty()) {
            return List.of();
        }
        Set<Long> productIds = new LinkedHashSet<>(items.size());
        for (SavedCartItem item : items) {
            if (item != null && item.getProductId() != null && item.getProductId() > 0) {
                productIds.add(item.getProductId());
            }
        }
        Map<Long, Product> productsById = loadProductsById(productIds);
        List<SavedCartItemResponse> responses = new ArrayList<>(items.size());
        for (SavedCartItem item : items) {
            if (item == null) {
                continue;
            }
            responses.add(hydrate(item, productsById.get(item.getProductId())));
        }
        return responses;
    }

    private SavedCartItemResponse hydrate(SavedCartItem item, Product product) {
        if (product == null) {
            return SavedCartItemResponse.from(
                    item,
                    "Unavailable product",
                    null,
                    BigDecimal.ZERO,
                    0,
                    "INACTIVE",
                    Boolean.FALSE,
                    null);
        }
        String productName = product.getName();
        String imageUrl = resolveProductImageUrl(product, item.getSelectedSpecs());
        String productStatus = product.getStatus();
        BigDecimal effectivePrice = product.getEffectivePrice() != null ? product.getEffectivePrice() : product.getPrice();
        Integer stock = product.getStock();
        try {
            productVariantService.validateSelection(product, item.getSelectedSpecs());
            BigDecimal resolvedPrice = productVariantService.resolvePrice(product, item.getSelectedSpecs());
            if (resolvedPrice != null) {
                effectivePrice = resolvedPrice;
            }
            Integer resolvedStock = productVariantService.resolveStock(product, item.getSelectedSpecs());
            if (resolvedStock != null) {
                stock = resolvedStock;
            }
        } catch (RuntimeException ex) {
            log.debug("Saved item id={} has invalid selection for productId={}: {}",
                    item.getId(), item.getProductId(), ex.getMessage());
            productStatus = "INACTIVE";
            stock = 0;
        }
        return SavedCartItemResponse.from(
                item,
                productName,
                imageUrl,
                effectivePrice,
                stock == null ? 0 : stock,
                productStatus,
                product.getFreeShipping(),
                product.getFreeShippingThreshold());
    }

    private String resolveProductImageUrl(Product product, String selectedSpecs) {
        Optional<Map<String, Object>> selectedVariant = productVariantService.findSelectedVariant(product, selectedSpecs);
        if (selectedVariant != null && selectedVariant.isPresent()) {
            Object variantImage = selectedVariant.get().get("imageUrl");
            if (variantImage != null) {
                String trimmed = String.valueOf(variantImage).trim();
                if (!trimmed.isEmpty()) {
                    return trimmed;
                }
            }
        }
        String primaryImage = product.getImageUrl();
        if (primaryImage != null && !primaryImage.trim().isEmpty()) {
            return primaryImage.trim();
        }
        for (String image : product.getImagesList()) {
            if (image != null && !image.trim().isEmpty()) {
                return image.trim();
            }
        }
        return null;
    }

    private Map<Long, Product> loadProductsById(Collection<Long> productIds) {
        if (productIds == null || productIds.isEmpty()) {
            return Collections.emptyMap();
        }
        Iterable<Product> products = productRepository.findAllById(productIds);
        if (products == null) {
            return Collections.emptyMap();
        }
        Map<Long, Product> map = new HashMap<>(productIds.size());
        for (Product product : products) {
            if (product != null && product.getId() != null) {
                map.putIfAbsent(product.getId(), product);
            }
        }
        return map;
    }

    private String normalizeSelectedSpecs(String selectedSpecs) {
        if (selectedSpecs != null && selectedSpecs.length() > maxSelectedSpecsChars()) {
            throw new IllegalArgumentException("Selected options are too large");
        }
        return productVariantService.normalizeSpecs(selectedSpecs);
    }

    private int normalizeQuantity(Integer quantity) {
        int normalized = quantity == null ? 0 : quantity;
        if (normalized <= 0 || normalized > maxQuantityPerLine()) {
            throw new IllegalArgumentException("Invalid quantity");
        }
        return normalized;
    }

    private int clampQuantity(Integer quantity, int maxQty) {
        if (quantity == null || quantity < 1) {
            return 1;
        }
        return Math.min(quantity, maxQty);
    }

    private int maxSavedItemsPerUser() {
        int configured = runtimeConfig == null
                ? DEFAULT_MAX_SAVED_ITEMS_PER_USER
                : runtimeConfig.getInt("cart.saved.max-items-per-user", DEFAULT_MAX_SAVED_ITEMS_PER_USER);
        return clamp(configured, 1, HARD_MAX_SAVED_ITEMS_PER_USER);
    }

    private int maxQuantityPerLine() {
        int configured = runtimeConfig == null
                ? DEFAULT_MAX_QUANTITY_PER_LINE
                : runtimeConfig.getInt("cart.max-quantity-per-line", DEFAULT_MAX_QUANTITY_PER_LINE);
        return clamp(configured, 1, HARD_MAX_QUANTITY_PER_LINE);
    }

    private int maxSelectedSpecsChars() {
        int configured = runtimeConfig == null
                ? DEFAULT_SELECTED_SPECS_MAX_CHARS
                : runtimeConfig.getInt("cart.selected-specs-max-chars", DEFAULT_SELECTED_SPECS_MAX_CHARS);
        return clamp(configured, 100, HARD_SELECTED_SPECS_MAX_CHARS);
    }

    private int clamp(int value, int minimum, int maximum) {
        return Math.max(minimum, Math.min(value, maximum));
    }

    private String itemKey(Long productId, String specsHash) {
        return productId + "::" + (specsHash == null ? "" : specsHash);
    }

    private void requirePositiveId(Long id, String label) {
        if (id == null || id <= 0) {
            throw new IllegalArgumentException(label + " ID must be positive");
        }
    }

    @Data
    public static class SavedItemInput {
        private Long productId;
        private Integer quantity;
        private String selectedSpecs;
    }
}
