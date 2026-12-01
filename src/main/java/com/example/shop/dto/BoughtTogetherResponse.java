package com.example.shop.dto;

import java.util.List;

public class BoughtTogetherResponse {
    private Long productId;
    private List<BoughtTogetherProductResponse> items;

    public BoughtTogetherResponse() {
    }

    public BoughtTogetherResponse(Long productId, List<BoughtTogetherProductResponse> items) {
        this.productId = productId;
        this.items = items == null ? List.of() : items;
    }

    public static BoughtTogetherResponse of(Long productId, List<BoughtTogetherProductResponse> items) {
        return new BoughtTogetherResponse(productId, items);
    }

    public Long getProductId() {
        return productId;
    }

    public void setProductId(Long productId) {
        this.productId = productId;
    }

    public List<BoughtTogetherProductResponse> getItems() {
        return items;
    }

    public void setItems(List<BoughtTogetherProductResponse> items) {
        this.items = items == null ? List.of() : items;
    }
}
