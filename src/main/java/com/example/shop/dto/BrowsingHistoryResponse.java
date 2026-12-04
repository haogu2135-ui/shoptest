package com.example.shop.dto;

import com.example.shop.entity.BrowsingHistory;
import com.example.shop.entity.Product;
import com.example.shop.service.ProductVariantService;
import com.example.shop.util.ProductStatusUtils;
import lombok.Data;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Data
public class BrowsingHistoryResponse {
    private Long id;
    private Long productId;
    private String productName;
    private String imageUrl;
    private BigDecimal price;
    private BigDecimal effectivePrice;
    private BigDecimal originalPrice;
    private Integer discount;
    private Long categoryId;
    private String brand;
    private Integer stock;
    private boolean inStock;
    private boolean requiresSelection;
    private String status;
    private int viewCount;
    private LocalDateTime lastViewedAt;

    public static BrowsingHistoryResponse from(BrowsingHistory entry, Product product) {
        BrowsingHistoryResponse response = new BrowsingHistoryResponse();
        if (entry == null) {
            return response;
        }
        response.setId(entry.getId());
        response.setProductId(entry.getProductId());
        response.setViewCount(entry.getViewCount() == null || entry.getViewCount() < 1 ? 1 : entry.getViewCount());
        response.setLastViewedAt(entry.getLastViewedAt() != null ? entry.getLastViewedAt() : entry.getCreatedAt());
        if (product != null) {
            BigDecimal resolvedPrice = product.getEffectivePrice() != null ? product.getEffectivePrice() : product.getPrice();
            response.setProductName(product.getName());
            response.setImageUrl(resolveImageUrl(product));
            response.setPrice(product.getPrice());
            response.setEffectivePrice(resolvedPrice);
            BigDecimal original = product.getOriginalPrice();
            if (original != null && resolvedPrice != null && original.compareTo(resolvedPrice) > 0) {
                response.setOriginalPrice(original);
            }
            response.setDiscount(resolveDiscount(product, response.getOriginalPrice(), resolvedPrice));
            response.setCategoryId(product.getCategoryId());
            response.setBrand(product.getBrand());
            Integer totalStock = ProductVariantService.resolveTotalSellableStock(product);
            response.setStock(totalStock);
            response.setStatus(product.getStatus());
            response.setInStock(totalStock != null && totalStock > 0 && ProductStatusUtils.isPublicProduct(product));
            response.setRequiresSelection(resolveRequiresSelection(product));
        }
        return response;
    }

    private static String resolveImageUrl(Product product) {
        if (product.getImageUrl() != null && !product.getImageUrl().trim().isEmpty()) {
            return product.getImageUrl().trim();
        }
        for (String image : product.getImagesList()) {
            if (image != null && !image.trim().isEmpty()) {
                return image.trim();
            }
        }
        return null;
    }

    private static Integer resolveDiscount(Product product, BigDecimal original, BigDecimal effective) {
        Integer effectiveDiscount = product.getEffectiveDiscountPercent();
        if ((effectiveDiscount == null || effectiveDiscount <= 0) && product.getDiscount() != null && product.getDiscount() > 0) {
            effectiveDiscount = product.getDiscount();
        } else if ((effectiveDiscount == null || effectiveDiscount <= 0)
                && original != null
                && effective != null
                && original.compareTo(BigDecimal.ZERO) > 0) {
            effectiveDiscount = original.subtract(effective)
                    .multiply(BigDecimal.valueOf(100))
                    .divide(original, 0, RoundingMode.HALF_UP)
                    .intValue();
        }
        return effectiveDiscount != null && effectiveDiscount > 0 ? effectiveDiscount : null;
    }

    private static boolean resolveRequiresSelection(Product product) {
        Map<String, String> specs = product.getSpecificationsMap();
        if (specs != null) {
            if ("true".equalsIgnoreCase(specs.get("bundle.enabled"))) {
                return true;
            }
            for (Map.Entry<String, String> entry : specs.entrySet()) {
                if (entry.getKey() != null
                        && entry.getKey().startsWith("options.")
                        && entry.getValue() != null
                        && !entry.getValue().trim().isEmpty()) {
                    return true;
                }
            }
        }
        List<?> variants = product.getVariantsList();
        return variants != null && !variants.isEmpty();
    }
}
