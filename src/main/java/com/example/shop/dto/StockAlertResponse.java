package com.example.shop.dto;

import com.example.shop.entity.Product;
import com.example.shop.entity.StockAlert;
import com.example.shop.service.ProductVariantService;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Data
public class StockAlertResponse {
    private Long id;
    private Long productId;
    private String productName;
    private String imageUrl;
    private BigDecimal price;
    private Integer stock;
    private String productStatus;
    private String status;
    private String email;
    private boolean inStock;
    private LocalDateTime createdAt;
    private LocalDateTime notifiedAt;

    public static StockAlertResponse from(StockAlert alert, Product product) {
        StockAlertResponse response = new StockAlertResponse();
        if (alert == null) {
            return response;
        }
        response.setId(alert.getId());
        response.setProductId(alert.getProductId());
        response.setStatus(alert.getStatus());
        response.setEmail(alert.getEmail());
        response.setCreatedAt(alert.getCreatedAt());
        response.setNotifiedAt(alert.getNotifiedAt());
        if (product != null) {
            response.setProductName(product.getName());
            response.setImageUrl(product.getImageUrl());
            response.setPrice(product.getEffectivePrice() != null ? product.getEffectivePrice() : product.getPrice());
            Integer effectiveStock = ProductVariantService.resolveTotalSellableStock(product);
            response.setStock(effectiveStock);
            response.setProductStatus(product.getStatus());
            response.setInStock(effectiveStock != null && effectiveStock > 0);
        }
        return response;
    }
}
