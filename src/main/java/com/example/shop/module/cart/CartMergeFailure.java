package com.example.shop.module.cart;

/** A single cart line that could not be merged into the account cart. */
public class CartMergeFailure {
    private final int index;
    private final Long productId;
    private final String selectedSpecs;
    private final String error;

    public CartMergeFailure(int index, Long productId, String selectedSpecs, String error) {
        this.index = index;
        this.productId = productId;
        this.selectedSpecs = selectedSpecs;
        this.error = error;
    }

    public int getIndex() {
        return index;
    }

    public Long getProductId() {
        return productId;
    }

    public String getSelectedSpecs() {
        return selectedSpecs;
    }

    public String getError() {
        return error;
    }
}
