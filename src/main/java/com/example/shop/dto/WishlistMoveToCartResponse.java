package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class WishlistMoveToCartResponse {
    private int addedCount;
    private List<SkippedItem> skippedItems = List.of();

    public static WishlistMoveToCartResponse empty() {
        return new WishlistMoveToCartResponse(0, List.of());
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SkippedItem {
        private Long productId;
        private String productName;
        private String reason;
    }
}
