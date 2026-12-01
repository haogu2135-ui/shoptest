package com.example.shop.dto;

import com.example.shop.entity.SavedCartItem;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Data
public class SavedCartItemResponse {
    private Long id;
    private Long productId;
    private Integer quantity;
    private String selectedSpecs;
    private String productName;
    private String imageUrl;
    private BigDecimal price;
    private BigDecimal effectivePrice;
    private Integer stock;
    private String productStatus;
    private Boolean freeShipping;
    private BigDecimal freeShippingThreshold;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static SavedCartItemResponse from(SavedCartItem item,
                                             String productName,
                                             String imageUrl,
                                             BigDecimal effectivePrice,
                                             Integer stock,
                                             String productStatus,
                                             Boolean freeShipping,
                                             BigDecimal freeShippingThreshold) {
        SavedCartItemResponse response = new SavedCartItemResponse();
        if (item == null) {
            return response;
        }
        response.setId(item.getId());
        response.setProductId(item.getProductId());
        response.setQuantity(item.getQuantity());
        response.setSelectedSpecs(item.getSelectedSpecs());
        response.setProductName(productName);
        response.setImageUrl(imageUrl);
        response.setPrice(effectivePrice);
        response.setEffectivePrice(effectivePrice);
        response.setStock(stock);
        response.setProductStatus(productStatus);
        response.setFreeShipping(freeShipping);
        response.setFreeShippingThreshold(freeShippingThreshold);
        response.setCreatedAt(item.getCreatedAt());
        response.setUpdatedAt(item.getUpdatedAt());
        return response;
    }
}
