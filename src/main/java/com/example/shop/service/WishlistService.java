package com.example.shop.service;

import com.example.shop.entity.Wishlist;
import com.example.shop.entity.Product;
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
import java.time.LocalDateTime;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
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
            return;
        }
        item.setProductName(product.getName());
        item.setImageUrl(resolveProductImageUrl(product));
        item.setProductPrice(product.getEffectivePrice() != null ? product.getEffectivePrice() : product.getPrice());
        item.setStock(product.getStock());
        item.setProductStatus(product.getStatus());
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
