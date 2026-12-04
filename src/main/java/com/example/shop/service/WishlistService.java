package com.example.shop.service;

import com.example.shop.dto.WishlistMoveToCartResponse;
import com.example.shop.dto.WishlistSummaryResponse;
import com.example.shop.entity.Wishlist;
import com.example.shop.entity.Product;
import com.example.shop.module.cart.CartModule;
import com.example.shop.module.wishlist.WishlistModule;
import com.example.shop.repository.WishlistMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.util.ProductStatusUtils;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Service
@Slf4j
public class WishlistService implements WishlistModule {
    private static final int DEFAULT_MAX_ITEMS_PER_USER = 500;
    private static final int HARD_MAX_ITEMS_PER_USER = 1000;

    private final WishlistMapper wishlistMapper;
    private final ProductRepository productRepository;
    private final RuntimeConfigService runtimeConfig;
    @Autowired(required = false)
    private CartModule cartService;

    @Autowired
    public WishlistService(WishlistMapper wishlistMapper,
                           ProductRepository productRepository,
                           RuntimeConfigService runtimeConfig) {
        this.wishlistMapper = wishlistMapper;
        this.productRepository = productRepository;
        this.runtimeConfig = runtimeConfig;
    }

    WishlistService(WishlistMapper wishlistMapper, ProductRepository productRepository) {
        this(wishlistMapper, productRepository, null);
    }

    public List<Wishlist> getWishlist(Long userId) {
        requirePositiveId(userId, "User");
        List<Wishlist> items = wishlistMapper.findByUserId(userId, maxItemsPerUser());
        attachSelectionRequirements(items);
        return items;
    }

    @Override
    public List<Wishlist> getWishlist(Long userId, Boolean inStockOnly, Boolean onSaleOnly, String keyword) {
        List<Wishlist> items = getWishlist(userId);
        String loweredKeyword = keyword == null || keyword.trim().isEmpty()
                ? null
                : keyword.trim().toLowerCase(Locale.ROOT);
        if (!Boolean.TRUE.equals(inStockOnly) && !Boolean.TRUE.equals(onSaleOnly) && loweredKeyword == null) {
            return items;
        }
        List<Wishlist> filtered = new ArrayList<>(items.size());
        for (Wishlist item : items) {
            if (item == null) {
                continue;
            }
            if (Boolean.TRUE.equals(inStockOnly) && !Boolean.TRUE.equals(item.getInStock())) {
                continue;
            }
            if (Boolean.TRUE.equals(onSaleOnly) && !isWishlistItemOnSale(item)) {
                continue;
            }
            if (loweredKeyword != null) {
                String name = item.getProductName() == null ? "" : item.getProductName().toLowerCase(Locale.ROOT);
                if (!name.contains(loweredKeyword)) {
                    continue;
                }
            }
            filtered.add(item);
        }
        return filtered;
    }

    @Override
    public WishlistSummaryResponse getSummary(Long userId) {
        List<Wishlist> items = getWishlist(userId);
        if (items.isEmpty()) {
            return WishlistSummaryResponse.empty();
        }
        int totalCount = items.size();
        int inStockCount = 0;
        int outOfStockCount = 0;
        int onSaleCount = 0;
        BigDecimal totalSavings = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        for (Wishlist item : items) {
            if (item == null) {
                continue;
            }
            if (Boolean.TRUE.equals(item.getInStock())) {
                inStockCount++;
            } else {
                outOfStockCount++;
            }
            if (isWishlistItemOnSale(item)) {
                onSaleCount++;
            }
            BigDecimal original = item.getOriginalPrice();
            BigDecimal effective = item.getEffectivePrice() != null ? item.getEffectivePrice() : item.getProductPrice();
            if (original != null && effective != null && original.compareTo(effective) > 0) {
                totalSavings = totalSavings.add(original.subtract(effective));
            }
        }
        return new WishlistSummaryResponse(
                totalCount,
                inStockCount,
                outOfStockCount,
                onSaleCount,
                totalSavings.setScale(2, RoundingMode.HALF_UP)
        );
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public int clearWishlist(Long userId) {
        requirePositiveId(userId, "User");
        return wishlistMapper.deleteByUserId(userId);
    }

    private boolean isWishlistItemOnSale(Wishlist item) {
        if (item.getDiscount() != null && item.getDiscount() > 0) {
            return true;
        }
        BigDecimal original = item.getOriginalPrice();
        BigDecimal effective = item.getEffectivePrice() != null ? item.getEffectivePrice() : item.getProductPrice();
        return original != null && effective != null && original.compareTo(effective) > 0;
    }

    public boolean isWishlisted(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        return wishlistMapper.findByUserAndProduct(userId, productId) != null;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean addToWishlist(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        if (wishlistMapper.findByUserAndProduct(userId, productId) != null) return true;
        insertWishlist(userId, productId);
        return true;
    }

    private void insertWishlist(Long userId, Long productId) {
        requireWishlistEligibleProduct(productId);
        enforceWishlistItemLimit(userId);
        Wishlist w = new Wishlist();
        w.setUserId(userId);
        w.setProductId(productId);
        LocalDateTime now = LocalDateTime.now();
        w.setCreatedAt(now);
        w.setUpdatedAt(now);
        try {
            wishlistMapper.insert(w);
        } catch (DuplicateKeyException e) {
            log.debug("Treating duplicate wishlist add as idempotent success for user {} and product {}; reason={}",
                    userId, productId, e.getMessage());
        } catch (DataIntegrityViolationException e) {
            throw new IllegalArgumentException("Product is no longer available for wishlist", e);
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public void removeFromWishlist(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        wishlistMapper.deleteByUserAndProduct(userId, productId);
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean toggleWishlist(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        if (wishlistMapper.findByUserAndProduct(userId, productId) != null) {
            wishlistMapper.deleteByUserAndProduct(userId, productId);
            return false;
        } else {
            insertWishlist(userId, productId);
            return true;
        }
    }

    public int getCount(Long userId) {
        requirePositiveId(userId, "User");
        return wishlistMapper.countByUserId(userId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public WishlistMoveToCartResponse moveToCart(Long userId, List<Long> requestedProductIds) {
        requirePositiveId(userId, "User");
        if (cartService == null) {
            throw new IllegalStateException("Cart service is unavailable");
        }
        Set<Long> targetFilter = null;
        if (requestedProductIds != null && !requestedProductIds.isEmpty()) {
            targetFilter = new LinkedHashSet<>();
            for (Long productId : requestedProductIds) {
                if (productId != null && productId > 0) {
                    targetFilter.add(productId);
                    if (targetFilter.size() >= 100) {
                        break;
                    }
                }
            }
        }
        List<Wishlist> items = getWishlist(userId);
        if (items == null || items.isEmpty()) {
            return WishlistMoveToCartResponse.empty();
        }
        int addedCount = 0;
        List<WishlistMoveToCartResponse.SkippedItem> skippedItems = new ArrayList<>();
        for (Wishlist item : items) {
            if (item == null || item.getProductId() == null) {
                continue;
            }
            if (targetFilter != null && !targetFilter.contains(item.getProductId())) {
                continue;
            }
            String productName = item.getProductName() == null ? "" : item.getProductName();
            String status = item.getProductStatus();
            if (status != null && !"ACTIVE".equalsIgnoreCase(status)) {
                skippedItems.add(new WishlistMoveToCartResponse.SkippedItem(item.getProductId(), productName, "UNAVAILABLE"));
                continue;
            }
            if (Boolean.TRUE.equals(item.getRequiresSelection())) {
                skippedItems.add(new WishlistMoveToCartResponse.SkippedItem(item.getProductId(), productName, "REQUIRES_SELECTION"));
                continue;
            }
            if (!Boolean.TRUE.equals(item.getInStock())) {
                skippedItems.add(new WishlistMoveToCartResponse.SkippedItem(item.getProductId(), productName, "OUT_OF_STOCK"));
                continue;
            }
            try {
                cartService.addToCart(userId, item.getProductId(), 1, null);
                wishlistMapper.deleteByUserAndProduct(userId, item.getProductId());
                addedCount++;
            } catch (IllegalArgumentException | IllegalStateException ex) {
                skippedItems.add(new WishlistMoveToCartResponse.SkippedItem(
                        item.getProductId(), productName, classifyMoveFailureReason(ex.getMessage())));
            }
        }
        return new WishlistMoveToCartResponse(addedCount, skippedItems);
    }

    private String classifyMoveFailureReason(String message) {
        String lower = message == null ? "" : message.toLowerCase(Locale.ROOT);
        if (lower.contains("stock") || lower.contains("inventory")) {
            return "OUT_OF_STOCK";
        }
        if (lower.contains("option") || lower.contains("variant") || lower.contains("select")) {
            return "REQUIRES_SELECTION";
        }
        return "UNAVAILABLE";
    }

    private void requireWishlistEligibleProduct(Long productId) {
        Product product = productRepository.findById(productId)
                .orElseThrow(() -> new IllegalArgumentException("Product not found"));
        if (!ProductStatusUtils.isPublicProduct(product)) {
            throw new IllegalStateException("Product is not available for wishlist");
        }
    }

    private void requirePositiveId(Long id, String fieldName) {
        if (id == null || id <= 0) {
            throw new IllegalArgumentException(fieldName + " is required");
        }
    }

    private void enforceWishlistItemLimit(Long userId) {
        if (wishlistMapper.countByUserId(userId) >= maxItemsPerUser()) {
            throw new IllegalStateException("Wishlist item limit reached");
        }
    }

    private int maxItemsPerUser() {
        int configured = runtimeConfig == null
                ? DEFAULT_MAX_ITEMS_PER_USER
                : runtimeConfig.getInt("wishlist.max-items-per-user", DEFAULT_MAX_ITEMS_PER_USER);
        return Math.max(1, Math.min(configured, HARD_MAX_ITEMS_PER_USER));
    }

    private void attachSelectionRequirements(List<Wishlist> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        Set<Long> productIds = new HashSet<>(items.size());
        for (Wishlist item : items) {
            Long productId = item.getProductId();
            if (productId != null) {
                productIds.add(productId);
            }
        }
        Map<Long, Product> productsById;
        if (productIds.isEmpty()) {
            productsById = Collections.emptyMap();
        } else {
            productsById = new HashMap<>(productIds.size());
            for (Product product : productRepository.findAllById(productIds)) {
                if (product.getId() != null) {
                    productsById.putIfAbsent(product.getId(), product);
                }
            }
        }
        for (Wishlist item : items) {
            attachSelectionRequirement(item, productsById.get(item.getProductId()));
        }
    }

    private void attachSelectionRequirement(Wishlist item, Product product) {
        if (product == null) {
            item.setRequiresSelection(false);
            item.setInStock(false);
            return;
        }
        BigDecimal effectivePrice = product.getEffectivePrice() != null ? product.getEffectivePrice() : product.getPrice();
        item.setProductName(product.getName());
        item.setImageUrl(resolveProductImageUrl(product));
        item.setProductPrice(effectivePrice);
        item.setEffectivePrice(effectivePrice);
        BigDecimal originalPrice = product.getOriginalPrice();
        if (originalPrice != null && effectivePrice != null && originalPrice.compareTo(effectivePrice) > 0) {
            item.setOriginalPrice(originalPrice);
        } else {
            item.setOriginalPrice(null);
        }
        Integer effectiveDiscount = product.getEffectiveDiscountPercent();
        if ((effectiveDiscount == null || effectiveDiscount <= 0) && product.getDiscount() != null && product.getDiscount() > 0) {
            effectiveDiscount = product.getDiscount();
        } else if ((effectiveDiscount == null || effectiveDiscount <= 0)
                && item.getOriginalPrice() != null
                && effectivePrice != null
                && item.getOriginalPrice().compareTo(BigDecimal.ZERO) > 0) {
            effectiveDiscount = item.getOriginalPrice().subtract(effectivePrice)
                    .multiply(BigDecimal.valueOf(100))
                    .divide(item.getOriginalPrice(), 0, RoundingMode.HALF_UP)
                    .intValue();
        }
        item.setDiscount(effectiveDiscount != null && effectiveDiscount > 0 ? effectiveDiscount : null);
        Integer sellableStock = ProductVariantService.resolveTotalSellableStock(product);
        item.setStock(sellableStock);
        item.setProductStatus(product.getStatus());
        item.setInStock(sellableStock != null && sellableStock > 0 && ProductStatusUtils.isPublicProduct(product));
        Map<String, String> specs = product.getSpecificationsMap();
        boolean hasOptions = false;
        if (specs != null) {
            for (Map.Entry<String, String> entry : specs.entrySet()) {
                String key = entry.getKey();
                String value = entry.getValue();
                if (key != null && key.startsWith("options.") && value != null && !value.trim().isEmpty()) {
                    hasOptions = true;
                    break;
                }
            }
        }
        List<?> variants = product.getVariantsList();
        boolean hasVariants = variants != null && !variants.isEmpty();
        boolean hasBundle = specs != null && "true".equalsIgnoreCase(specs.get("bundle.enabled"));
        item.setRequiresSelection(hasOptions || hasVariants || hasBundle);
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
}
