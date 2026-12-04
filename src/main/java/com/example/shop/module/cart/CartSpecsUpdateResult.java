package com.example.shop.module.cart;

/** Result of an atomic cart item option/spec update (with optional merge into an existing matching line). */
public class CartSpecsUpdateResult {
    private final Long itemId;
    private final boolean merged;

    public CartSpecsUpdateResult(Long itemId, boolean merged) {
        this.itemId = itemId;
        this.merged = merged;
    }

    public Long getItemId() {
        return itemId;
    }

    public boolean isMerged() {
        return merged;
    }
}
