package com.example.shop.service;

import com.example.shop.dto.CartSummaryResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Product;
import com.example.shop.module.cart.CartMergeItem;
import com.example.shop.module.cart.CartModule;
import com.example.shop.module.cart.CartSpecsUpdateResult;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.security.SecurityUtils;
import com.example.shop.util.ProductStatusUtils;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

@Service
@RequiredArgsConstructor
@Slf4j
public class CartService implements CartModule {
    public static final int MAX_MERGE_ITEMS = 50;
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final int DEFAULT_MAX_QUANTITY_PER_LINE = 99;
    private static final int HARD_MAX_QUANTITY_PER_LINE = 999;
    private static final int DEFAULT_MAX_LINES_PER_USER = 200;
    private static final int HARD_MAX_LINES_PER_USER = 500;
    private static final int DEFAULT_BATCH_DELETE_MAX_SIZE = 100;
    private static final int HARD_BATCH_DELETE_MAX_SIZE = 500;
    private static final int DEFAULT_SELECTED_SPECS_MAX_CHARS = 2000;
    private static final int HARD_SELECTED_SPECS_MAX_CHARS = 8000;

    private final CartItemMapper cartItemMapper;
    private final ProductRepository productRepository;
    private final ProductVariantService productVariantService;
    private final RuntimeConfigService runtimeConfig;

    public List<CartItem> getCartItems(Long userId) {
        List<CartItem> items = cartItemMapper.findByUserIdLimited(userId, maxLinesPerUser());
        refreshCartItemSnapshots(items);
        return items;
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public CartSummaryResponse getCartSummary(Long userId) {
        BigDecimal threshold = (runtimeConfig == null
                ? new BigDecimal("899.00")
                : runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        List<CartItem> items = cartItemMapper.findByUserIdLimited(userId, maxLinesPerUser());
        if (items == null || items.isEmpty()) {
            return CartSummaryResponse.empty(threshold);
        }
        Set<Long> productIds = new LinkedHashSet<>(items.size());
        for (CartItem item : items) {
            if (item != null && item.getProductId() != null && item.getProductId() > 0) {
                productIds.add(item.getProductId());
            }
        }
        Map<Long, Product> productById = new HashMap<>(productIds.size());
        if (!productIds.isEmpty()) {
            for (Product product : productRepository.findAllById(productIds)) {
                if (product != null && product.getId() != null) {
                    productById.put(product.getId(), product);
                }
            }
        }
        int itemCount = 0;
        int lineCount = items.size();
        int inStockLineCount = 0;
        int unavailableLineCount = 0;
        BigDecimal subtotal = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        BigDecimal originalSubtotal = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        boolean allInStockFreeShipping = true;

        for (CartItem item : items) {
            if (item == null) {
                continue;
            }
            Product product = productById.get(item.getProductId());
            refreshCartItemSnapshot(item, product);
            int qty = item.getQuantity() == null ? 0 : Math.max(0, item.getQuantity());
            boolean lineAvailable = product != null
                    && ProductStatusUtils.isPublicProduct(product)
                    && qty > 0
                    && item.getStock() != null
                    && item.getStock() >= qty
                    && item.getPrice() != null;
            if (!lineAvailable) {
                unavailableLineCount++;
                continue;
            }
            inStockLineCount++;
            itemCount += qty;
            BigDecimal lineSubtotal = item.getPrice().multiply(BigDecimal.valueOf(qty)).setScale(2, RoundingMode.HALF_UP);
            BigDecimal unitOriginal = product.getOriginalPrice() != null && product.getOriginalPrice().compareTo(item.getPrice()) > 0
                    ? product.getOriginalPrice()
                    : item.getPrice();
            BigDecimal lineOriginal = unitOriginal.multiply(BigDecimal.valueOf(qty)).setScale(2, RoundingMode.HALF_UP);
            subtotal = subtotal.add(lineSubtotal);
            originalSubtotal = originalSubtotal.add(lineOriginal);

            boolean itemFreeShipping = Boolean.TRUE.equals(product.getFreeShipping())
                    || (product.getFreeShippingThreshold() != null
                    && product.getFreeShippingThreshold().compareTo(BigDecimal.ZERO) > 0
                    && lineSubtotal.compareTo(product.getFreeShippingThreshold()) >= 0);
            if (!itemFreeShipping) {
                allInStockFreeShipping = false;
            }
        }

        BigDecimal productSavings = originalSubtotal.subtract(subtotal).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
        boolean freeShippingQualified = inStockLineCount > 0
                && (subtotal.compareTo(threshold) >= 0 || allInStockFreeShipping);
        BigDecimal amountToFreeShipping = freeShippingQualified
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : threshold.subtract(subtotal).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);

        return new CartSummaryResponse(
                itemCount,
                lineCount,
                inStockLineCount,
                unavailableLineCount,
                subtotal,
                originalSubtotal,
                productSavings,
                threshold,
                freeShippingQualified,
                amountToFreeShipping
        );
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> clearUnavailable(Long userId) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User ID must be positive");
        }
        List<CartItem> items = cartItemMapper.findByUserIdLimited(userId, maxLinesPerUser());
        if (items == null || items.isEmpty()) {
            return Map.of("removedCount", 0, "removedProductIds", List.of());
        }
        Set<Long> productIds = new LinkedHashSet<>(items.size());
        for (CartItem item : items) {
            if (item != null && item.getProductId() != null && item.getProductId() > 0) {
                productIds.add(item.getProductId());
            }
        }
        Map<Long, Product> productById = new HashMap<>(productIds.size());
        if (!productIds.isEmpty()) {
            for (Product product : productRepository.findAllById(productIds)) {
                if (product != null && product.getId() != null) {
                    productById.put(product.getId(), product);
                }
            }
        }
        List<Long> unavailableCartIds = new ArrayList<>();
        Set<Long> removedProductIds = new LinkedHashSet<>();
        for (CartItem item : items) {
            if (item == null || item.getId() == null) {
                continue;
            }
            Product product = productById.get(item.getProductId());
            refreshCartItemSnapshot(item, product);
            boolean unavailable = product == null
                    || !ProductStatusUtils.isPublicProduct(product)
                    || item.getStock() == null
                    || item.getStock() <= 0
                    || item.getPrice() == null;
            if (unavailable) {
                unavailableCartIds.add(item.getId());
                if (item.getProductId() != null && item.getProductId() > 0) {
                    removedProductIds.add(item.getProductId());
                }
            }
        }
        int deleted = unavailableCartIds.isEmpty() ? 0 : cartItemMapper.deleteByIds(unavailableCartIds);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("removedCount", deleted > 0 ? deleted : unavailableCartIds.size());
        result.put("removedProductIds", new ArrayList<>(removedProductIds));
        return result;
    }

    public CartItem getCartItem(Long cartItemId) {
        return cartItemMapper.findById(cartItemId);
    }

    @Transactional(rollbackFor = Exception.class)
    public void addToCart(Long userId, Long productId, Integer quantity, String selectedSpecs) {
        int normalizedQuantity = normalizeQuantity(quantity);
        Product product = requirePurchasableProduct(productId, normalizedQuantity);
        addToCartWithResolvedProduct(userId, product, normalizedQuantity, selectedSpecs);
    }

    private void addToCartWithResolvedProduct(Long userId, Product product, int normalizedQuantity, String selectedSpecs) {
        Long productId = product.getId();
        String normalizedSpecs = normalizeSelectedSpecs(selectedSpecs);
        productVariantService.validateSelection(product, normalizedSpecs);
        String canonicalSpecs = productVariantService.canonicalizeSelection(product, normalizedSpecs);
        if (canonicalSpecs != null) normalizedSpecs = canonicalSpecs;
        BigDecimal resolvedPrice = productVariantService.resolvePrice(product, normalizedSpecs);
        if (resolvedPrice == null) {
            throw new IllegalStateException("Invalid product price");
        }
        CartItem existingItem = cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(userId, productId, normalizedSpecs);
        int existingQuantity = existingItem != null && existingItem.getQuantity() != null ? existingItem.getQuantity() : 0;
        int requestedQuantity = normalizeQuantity(existingQuantity + normalizedQuantity);
        Integer availableStock = productVariantService.resolveStock(product, normalizedSpecs);
        if (availableStock == null || availableStock < requestedQuantity) {
            throw new IllegalStateException("Insufficient stock for product: " + product.getName());
        }
        if (existingItem != null) {
            existingItem.setQuantity(requestedQuantity);
            existingItem.setPrice(resolvedPrice);
            existingItem.setUpdatedAt(LocalDateTime.now());
            cartItemMapper.update(existingItem);
            return;
        }
        enforceCartLineLimit(userId);

        CartItem cartItem = new CartItem();
        cartItem.setUserId(userId);
        cartItem.setProductId(productId);
        cartItem.setQuantity(normalizedQuantity);
        cartItem.setPrice(resolvedPrice);
        cartItem.setSelectedSpecs(normalizedSpecs);
        LocalDateTime now = LocalDateTime.now();
        cartItem.setCreatedAt(now);
        cartItem.setUpdatedAt(now);
        try {
            cartItemMapper.insert(cartItem);
        } catch (DuplicateKeyException duplicateKeyException) {
            CartItem racedItem = cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(
                    userId, productId, normalizedSpecs);
            if (racedItem == null) {
                throw duplicateKeyException;
            }
            int racedExistingQuantity = racedItem.getQuantity() == null ? 0 : racedItem.getQuantity();
            int combinedQuantity = normalizeQuantity(racedExistingQuantity + normalizedQuantity);
            if (availableStock < combinedQuantity) {
                throw new IllegalStateException("Insufficient stock for product: " + product.getName());
            }
            racedItem.setQuantity(combinedQuantity);
            racedItem.setPrice(resolvedPrice);
            racedItem.setUpdatedAt(LocalDateTime.now());
            cartItemMapper.update(racedItem);
            log.debug("Recovered concurrent duplicate cart insert for user={}, product={}, quantity={}",
                    userId, productId, combinedQuantity);
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public CartMergeResult mergeGuestCart(Long userId, List<? extends CartMergeItem> items) {
        if (items == null) {
            throw new IllegalArgumentException("Cart merge items are required");
        }
        if (items.size() > MAX_MERGE_ITEMS) {
            throw new IllegalArgumentException("Cannot merge more than " + MAX_MERGE_ITEMS + " cart items at once");
        }
        if (items.isEmpty()) {
            return new CartMergeResult(0, 0, 0, List.of());
        }
        Set<Long> productIds = new LinkedHashSet<>(items.size());
        for (CartMergeItem item : items) {
            if (item != null && item.getProductId() != null && item.getProductId() >= 1) {
                productIds.add(item.getProductId());
            }
        }
        // Serialize first-time receipts as well as retries, even when the cart has no rows yet.
        if (items.stream().anyMatch(item -> item != null && item.getSourceLineId() != null)
                && cartItemMapper.lockMergeUser(userId) == null) {
            throw new IllegalStateException("Cart account unavailable");
        }
        Map<Long, Product> productsById = loadProductsById(productIds);
        int mergedCount = 0;
        int addedQuantity = 0;
        List<CartMergeFailure> failures = new ArrayList<>();
        for (int index = 0; index < items.size(); index++) {
            CartMergeItem item = items.get(index);
            if (item == null || item.getProductId() == null || item.getProductId() < 1) {
                failures.add(new CartMergeFailure(
                        index,
                        item == null ? null : item.getProductId(),
                        item == null ? null : item.getSelectedSpecs(),
                        "Invalid productId"));
                continue;
            }
            String resolvedSpecs = item.getSelectedSpecs();
            Long source = item.getSourceLineId();
            byte[] hash;
            int normalizedQuantity;
            int delta;
            try {
                Product product = productsById.get(item.getProductId());
                resolvedSpecs = resolveMergeSelectedSpecs(item, product);
                normalizedQuantity = normalizeQuantity(item.getQuantity());
                hash = source == null ? null : mergeSelectionHash(resolvedSpecs);
                Integer prior = source == null ? null : cartItemMapper.mergedQuantityForUpdate(
                        userId, source, item.getProductId(), hash);
                delta = Math.max(0, normalizedQuantity - (prior == null ? 0 : prior));
                if (delta > 0) {
                    Product purchasableProduct = validatePurchasableProduct(product);
                    addToCartWithResolvedProduct(userId, purchasableProduct, delta, resolvedSpecs);
                }
            } catch (IllegalArgumentException | IllegalStateException ex) {
                failures.add(new CartMergeFailure(
                        index,
                        item.getProductId(),
                        resolvedSpecs,
                        ex.getMessage() == null || ex.getMessage().isBlank() ? "Failed to merge cart item" : ex.getMessage()));
                continue;
            }
            // A receipt failure must roll back the cart write, never become a retryable line failure.
            if (delta > 0 && source != null && cartItemMapper.saveMergedQuantity(
                    userId, source, item.getProductId(), hash, normalizedQuantity) <= 0) {
                throw new DataIntegrityViolationException("Cart merge receipt was not saved");
            }
            addedQuantity += delta;
            mergedCount++;
        }
        return new CartMergeResult(items.size(), mergedCount, failures.size(), failures, addedQuantity);
    }

    private byte[] mergeSelectionHash(String specs) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(Objects.toString(specs, "").getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException unavailable) {
            throw new IllegalStateException("Selection digest unavailable", unavailable);
        }
    }

    private Map<Long, Product> loadProductsById(Set<Long> productIds) {
        if (productIds == null || productIds.isEmpty()) {
            return Collections.emptyMap();
        }
        Iterable<Product> products = productRepository.findAllById(productIds);
        if (products == null) {
            return Collections.emptyMap();
        }
        Map<Long, Product> productById = new HashMap<>(productIds.size());
        for (Product product : products) {
            if (product != null && product.getId() != null) {
                productById.put(product.getId(), product);
            }
        }
        return productById;
    }

    private String resolveMergeSelectedSpecs(CartMergeItem item, Product product) {
        if (item.getSelectedSpecs() != null && !item.getSelectedSpecs().isBlank()) {
            return item.getSelectedSpecs();
        }
        String variantKey = item.getVariantKey() == null ? null : item.getVariantKey().trim();
        if (variantKey != null && !variantKey.isEmpty() && variantKey.startsWith("{")) {
            return variantKey;
        }
        String sku = item.getSku() == null ? null : item.getSku().trim();
        String lookupSku = sku != null && !sku.isEmpty() ? sku : variantKey;
        if (lookupSku == null || lookupSku.isEmpty()) {
            return item.getSelectedSpecs();
        }
        if (product == null) {
            throw new IllegalArgumentException("Product not found");
        }
        List<Map<String, Object>> variants = product.getVariantsList();
        if (variants != null) {
            for (Map<String, Object> variant : variants) {
                if (variant == null) {
                    continue;
                }
                Object rawSku = variant.get("sku");
                if (rawSku == null || !lookupSku.equalsIgnoreCase(String.valueOf(rawSku).trim())) {
                    continue;
                }
                Map<String, String> specs = new LinkedHashMap<>();
                Object rawOptions = variant.get("options");
                if (rawOptions instanceof Map<?, ?>) {
                    for (Map.Entry<?, ?> entry : ((Map<?, ?>) rawOptions).entrySet()) {
                        if (entry.getKey() != null && entry.getValue() != null) {
                            String key = String.valueOf(entry.getKey()).trim();
                            String value = String.valueOf(entry.getValue()).trim();
                            if (!key.isEmpty() && !value.isEmpty()) {
                                specs.put(key, value);
                            }
                        }
                    }
                }
                specs.put("_variantSku", String.valueOf(rawSku).trim());
                try {
                    return OBJECT_MAPPER.writeValueAsString(specs);
                } catch (Exception ex) {
                    throw new IllegalArgumentException("Selected product variant is unavailable");
                }
            }
        }
        throw new IllegalArgumentException("Selected product variant is unavailable");
    }

    /** @deprecated use {@link CartMergeItem} through {@link CartModule}. */
    @Deprecated
    public static class MergeItem extends CartMergeItem {
    }

    /** @deprecated use {@link CartMergeFailure} through {@link CartModule}. */
    @Deprecated
    public static final class CartMergeFailure extends com.example.shop.module.cart.CartMergeFailure {
        public CartMergeFailure(int index, Long productId, String selectedSpecs, String error) {
            super(index, productId, selectedSpecs, error);
        }
    }

    /** @deprecated use {@link CartMergeResult} through {@link CartModule}. */
    @Deprecated
    public static final class CartMergeResult extends com.example.shop.module.cart.CartMergeResult {
        private CartMergeResult(int requested, int merged, int failed,
                                List<? extends com.example.shop.module.cart.CartMergeFailure> failures, int addedQuantity) {
            super(requested, merged, failed, failures, addedQuantity);
        }

        public CartMergeResult(int requested,
                               int merged,
                               int failed,
                               List<? extends com.example.shop.module.cart.CartMergeFailure> failures) {
            super(requested, merged, failed, failures);
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean updateQuantity(Long cartItemId, Integer quantity) {
        CartItem cartItemSnapshot = cartItemMapper.findById(cartItemId);
        if (cartItemSnapshot == null) {
            return false;
        }
        Product product = requirePurchasableProduct(cartItemSnapshot.getProductId(), quantity);
        CartItem cartItem = cartItemMapper.findByIdForUpdate(cartItemId);
        if (cartItem == null) {
            return false;
        }
        int normalizedQuantity = normalizeQuantity(quantity);
        if (!cartItemSnapshot.getProductId().equals(cartItem.getProductId())) {
            throw new IllegalStateException("Cart item changed while updating");
        }
        String selectedSpecs = cartItem.getSelectedSpecs();
        productVariantService.validateSelection(product, selectedSpecs);
        Integer availableStock = productVariantService.resolveStock(product, selectedSpecs);
        if (availableStock == null || availableStock < normalizedQuantity) {
            throw new IllegalStateException("Insufficient stock for product: " + product.getName());
        }
        cartItem.setQuantity(normalizedQuantity);
        cartItem.setPrice(productVariantService.resolvePrice(product, selectedSpecs));
        cartItem.setUpdatedAt(LocalDateTime.now());
        cartItemMapper.update(cartItem);
        return true;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public CartSpecsUpdateResult updateSelectedSpecs(Long userId, Long cartItemId, String selectedSpecs, Integer quantity) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        if (cartItemId == null || cartItemId <= 0) {
            throw new IllegalArgumentException("Cart item is required");
        }
        CartItem sourceItem = cartItemMapper.findByIdForUpdate(cartItemId);
        if (sourceItem == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cart item not found");
        }
        if (!userId.equals(sourceItem.getUserId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Forbidden");
        }
        int currentQuantity = sourceItem.getQuantity() == null ? 1 : sourceItem.getQuantity();
        int targetQuantity = quantity == null ? normalizeQuantity(currentQuantity) : normalizeQuantity(quantity);
        Product product = requirePurchasableProduct(sourceItem.getProductId(), targetQuantity);

        String normalizedSpecs = normalizeSelectedSpecs(selectedSpecs);
        productVariantService.validateSelection(product, normalizedSpecs);
        String canonicalSpecs = productVariantService.canonicalizeSelection(product, normalizedSpecs);
        if (canonicalSpecs != null) {
            normalizedSpecs = canonicalSpecs;
        }
        BigDecimal resolvedPrice = productVariantService.resolvePrice(product, normalizedSpecs);
        if (resolvedPrice == null) {
            throw new IllegalStateException("Invalid product price");
        }
        Integer availableStock = productVariantService.resolveStock(product, normalizedSpecs);

        if (Objects.equals(sourceItem.getSelectedSpecs(), normalizedSpecs)) {
            if (availableStock == null || availableStock < targetQuantity) {
                throw new IllegalStateException("Insufficient stock for product: " + product.getName());
            }
            sourceItem.setQuantity(targetQuantity);
            sourceItem.setPrice(resolvedPrice);
            sourceItem.setUpdatedAt(LocalDateTime.now());
            cartItemMapper.update(sourceItem);
            return new CartSpecsUpdateResult(sourceItem.getId(), false);
        }

        CartItem targetItem = cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(
                userId, sourceItem.getProductId(), normalizedSpecs);
        if (targetItem != null && !Objects.equals(targetItem.getId(), sourceItem.getId())) {
            return mergeCartItemSelectionIntoTarget(sourceItem, targetItem, product, targetQuantity, resolvedPrice, availableStock);
        }

        if (availableStock == null || availableStock < targetQuantity) {
            throw new IllegalStateException("Insufficient stock for product: " + product.getName());
        }
        sourceItem.setSelectedSpecs(normalizedSpecs);
        sourceItem.setQuantity(targetQuantity);
        sourceItem.setPrice(resolvedPrice);
        sourceItem.setUpdatedAt(LocalDateTime.now());
        try {
            cartItemMapper.updateSelection(sourceItem);
            return new CartSpecsUpdateResult(sourceItem.getId(), false);
        } catch (DuplicateKeyException duplicateKeyException) {
            CartItem racedTarget = cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(
                    userId, sourceItem.getProductId(), normalizedSpecs);
            if (racedTarget == null || Objects.equals(racedTarget.getId(), sourceItem.getId())) {
                throw duplicateKeyException;
            }
            return mergeCartItemSelectionIntoTarget(sourceItem, racedTarget, product, targetQuantity, resolvedPrice, availableStock);
        }
    }

    private CartSpecsUpdateResult mergeCartItemSelectionIntoTarget(CartItem sourceItem,
                                                                   CartItem targetItem,
                                                                   Product product,
                                                                   int sourceQuantity,
                                                                   BigDecimal resolvedPrice,
                                                                   Integer availableStock) {
        int existingTargetQuantity = targetItem.getQuantity() == null ? 0 : targetItem.getQuantity();
        int combinedQuantity = normalizeQuantity(existingTargetQuantity + sourceQuantity);
        if (availableStock == null || availableStock < combinedQuantity) {
            throw new IllegalStateException("Insufficient stock for product: " + product.getName());
        }
        targetItem.setQuantity(combinedQuantity);
        targetItem.setPrice(resolvedPrice);
        targetItem.setUpdatedAt(LocalDateTime.now());
        cartItemMapper.update(targetItem);
        cartItemMapper.deleteById(sourceItem.getId());
        return new CartSpecsUpdateResult(targetItem.getId(), true);
    }

    @Transactional(rollbackFor = Exception.class)
    public void removeFromCart(Long cartItemId) {
        cartItemMapper.deleteById(cartItemId);
    }

    @Transactional(rollbackFor = Exception.class)
    public void removeFromCart(List<Long> cartItemIds, Authentication authentication) {
        int maxBatchSize = maxBatchDeleteSize();
        List<Long> normalizedIds = new ArrayList<>(Math.min(cartItemIds.size(), maxBatchSize));
        Set<Long> seenIds = new LinkedHashSet<>(Math.min(cartItemIds.size(), maxBatchSize));
        for (Long id : cartItemIds) {
            if (id == null || id <= 0 || !seenIds.add(id)) {
                continue;
            }
            normalizedIds.add(id);
            if (normalizedIds.size() > maxBatchSize) {
                throw new IllegalArgumentException("Too many cart items selected");
            }
        }
        if (normalizedIds.isEmpty()) {
            throw new IllegalArgumentException("No cart items selected");
        }
        List<CartItem> items = cartItemMapper.findByIds(normalizedIds);
        if (items.size() != normalizedIds.size()) {
            throw new IllegalStateException("Some cart items were not found");
        }
        Set<Long> ownerIds = new LinkedHashSet<>(Math.min(items.size(), 2));
        for (CartItem item : items) {
            ownerIds.add(item.getUserId());
            if (ownerIds.size() > 1) {
                break;
            }
        }
        if (ownerIds.size() != 1) {
            throw new IllegalStateException("Cart items must belong to one user");
        }
        SecurityUtils.assertSelf(authentication, ownerIds.iterator().next());
        cartItemMapper.deleteByIds(normalizedIds);
    }

    @Transactional(rollbackFor = Exception.class)
    public void clearCart(Long userId) {
        cartItemMapper.deleteByUserId(userId);
    }

    public BigDecimal calculateTotal(Long userId) {
        return calculateTotalAmount(userId);
    }

    public BigDecimal calculateTotalAmount(Long userId) {
        List<CartItem> items = getCartItems(userId);
        BigDecimal total = BigDecimal.ZERO;
        for (CartItem item : items) {
            total = total.add(calculateLineAmount(item));
        }
        return total.setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal calculateLineAmount(CartItem item) {
        if (item == null || item.getPrice() == null || item.getQuantity() == null || item.getQuantity() <= 0) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return item.getPrice()
                .multiply(BigDecimal.valueOf(item.getQuantity()))
                .setScale(2, RoundingMode.HALF_UP);
    }

    private void refreshCartItemSnapshots(List<CartItem> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        Set<Long> productIds = new LinkedHashSet<>(items.size());
        for (CartItem item : items) {
            Long productId = item.getProductId();
            if (productId != null && productId > 0) {
                productIds.add(productId);
            }
        }
        Map<Long, Product> productById = new HashMap<>(productIds.size());
        for (Product product : productRepository.findAllById(productIds)) {
            productById.put(product.getId(), product);
        }
        for (CartItem item : items) {
            refreshCartItemSnapshot(item, productById.get(item.getProductId()));
        }
    }

    private void refreshCartItemSnapshot(CartItem item, Product product) {
        if (product == null) {
            item.setProductStatus("INACTIVE");
            item.setProductName("Unavailable product");
            item.setImageUrl(null);
            item.setStock(0);
            return;
        }
        item.setProductName(product.getName());
        item.setImageUrl(resolveProductImageUrl(product, item.getSelectedSpecs()));
        item.setProductStatus(product.getStatus());
        try {
            productVariantService.validateSelection(product, item.getSelectedSpecs());
            item.setPrice(productVariantService.resolvePrice(product, item.getSelectedSpecs()));
            item.setStock(productVariantService.resolveStock(product, item.getSelectedSpecs()));
        } catch (RuntimeException ex) {
            item.setProductStatus("INACTIVE");
            item.setStock(0);
        }
    }

    private String resolveProductImageUrl(Product product, String selectedSpecs) {
        if (product == null) {
            return null;
        }
        Optional<Map<String, Object>> selectedVariant = productVariantService.findSelectedVariant(product, selectedSpecs);
        if (selectedVariant != null && selectedVariant.isPresent()) {
            Object variantImage = selectedVariant.get().get("imageUrl");
            if (variantImage != null) {
                String normalizedVariantImage = String.valueOf(variantImage).trim();
                if (!normalizedVariantImage.isEmpty()) {
                    return normalizedVariantImage;
                }
            }
        }
        return resolveProductImageUrl(product);
    }

    private String resolveProductImageUrl(Product product) {
        if (product == null) {
            return null;
        }
        String primaryImage = product.getImageUrl();
        if (primaryImage != null) {
            String normalizedPrimaryImage = primaryImage.trim();
            if (!normalizedPrimaryImage.isEmpty()) {
                return normalizedPrimaryImage;
            }
        }
        for (String image : product.getImagesList()) {
            if (image != null) {
                String normalizedImage = image.trim();
                if (!normalizedImage.isEmpty()) {
                    return normalizedImage;
                }
            }
        }
        return null;
    }

    private Product requirePurchasableProduct(Long productId, Integer quantity) {
        normalizeQuantity(quantity);
        Product product = productRepository.findById(productId).orElse(null);
        return validatePurchasableProduct(product);
    }

    private Product validatePurchasableProduct(Product product) {
        if (product == null) {
            throw new IllegalArgumentException("Product not found");
        }
        if (product.getStatus() != null && !"ACTIVE".equalsIgnoreCase(product.getStatus())) {
            throw new IllegalStateException("Product is not available");
        }
        return product;
    }

    private int normalizeQuantity(Integer quantity) {
        int normalized = quantity == null ? 0 : quantity;
        if (normalized <= 0 || normalized > maxQuantityPerLine()) {
            throw new IllegalArgumentException("Invalid quantity");
        }
        return normalized;
    }

    private String normalizeSelectedSpecs(String selectedSpecs) {
        if (selectedSpecs != null && selectedSpecs.length() > maxSelectedSpecsChars()) {
            throw new IllegalArgumentException("Selected options are too large");
        }
        return productVariantService.normalizeSpecs(selectedSpecs);
    }

    private void enforceCartLineLimit(Long userId) {
        if (cartItemMapper.countByUserId(userId) >= maxLinesPerUser()) {
            throw new IllegalStateException("Cart item limit reached");
        }
    }

    private int maxQuantityPerLine() {
        return clamp(runtimeConfig.getInt("cart.max-quantity-per-line", DEFAULT_MAX_QUANTITY_PER_LINE),
                1,
                HARD_MAX_QUANTITY_PER_LINE);
    }

    private int maxLinesPerUser() {
        return clamp(runtimeConfig.getInt("cart.max-lines-per-user", DEFAULT_MAX_LINES_PER_USER),
                1,
                HARD_MAX_LINES_PER_USER);
    }

    private int maxBatchDeleteSize() {
        return clamp(runtimeConfig.getInt("cart.batch-delete-max-size", DEFAULT_BATCH_DELETE_MAX_SIZE),
                1,
                HARD_BATCH_DELETE_MAX_SIZE);
    }

    private int maxSelectedSpecsChars() {
        return clamp(runtimeConfig.getInt("cart.selected-specs-max-chars", DEFAULT_SELECTED_SPECS_MAX_CHARS),
                100,
                HARD_SELECTED_SPECS_MAX_CHARS);
    }

    private int clamp(int value, int minimum, int maximum) {
        return Math.max(minimum, Math.min(value, maximum));
    }

}
