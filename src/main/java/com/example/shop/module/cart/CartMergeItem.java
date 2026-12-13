package com.example.shop.module.cart;

/** A guest cart line accepted by the cart merge use case. */
public class CartMergeItem {
    private Long sourceLineId;
    private Long productId;
    private Integer quantity;
    private String selectedSpecs;
    private String variantKey;
    private String sku;

    public Long getSourceLineId() {
        return sourceLineId;
    }

    public void setSourceLineId(Long sourceLineId) {
        this.sourceLineId = sourceLineId;
    }

    public Long getProductId() {
        return productId;
    }

    public void setProductId(Long productId) {
        this.productId = productId;
    }

    public Integer getQuantity() {
        return quantity;
    }

    public void setQuantity(Integer quantity) {
        this.quantity = quantity;
    }

    public String getSelectedSpecs() {
        return selectedSpecs;
    }

    public void setSelectedSpecs(String selectedSpecs) {
        this.selectedSpecs = selectedSpecs;
    }

    public String getVariantKey() {
        return variantKey;
    }

    public void setVariantKey(String variantKey) {
        this.variantKey = variantKey;
    }

    public String getSku() {
        return sku;
    }

    public void setSku(String sku) {
        this.sku = sku;
    }
}
