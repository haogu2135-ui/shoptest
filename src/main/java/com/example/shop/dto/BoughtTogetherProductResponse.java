package com.example.shop.dto;

import com.example.shop.entity.Product;

public class BoughtTogetherProductResponse extends ProductPublicListItemResponse {
    private long coPurchaseCount;
    private String source;

    public static BoughtTogetherProductResponse from(Product product, long coPurchaseCount, String source) {
        if (product == null) {
            return null;
        }
        BoughtTogetherProductResponse response = new BoughtTogetherProductResponse();
        ProductPublicListItemResponse base = ProductPublicListItemResponse.from(product);
        response.setId(base.getId());
        response.setName(base.getName());
        response.setDescription(base.getDescription());
        response.setPrice(base.getPrice());
        response.setStock(base.getStock());
        response.setCategoryId(base.getCategoryId());
        response.setImageUrl(base.getImageUrl());
        response.setIsFeatured(base.getIsFeatured());
        response.setImages(base.getImages());
        response.setBrand(base.getBrand());
        response.setOriginalPrice(base.getOriginalPrice());
        response.setDiscount(base.getDiscount());
        response.setLimitedTimePrice(base.getLimitedTimePrice());
        response.setLimitedTimeStartAt(base.getLimitedTimeStartAt());
        response.setLimitedTimeEndAt(base.getLimitedTimeEndAt());
        response.setActiveLimitedTimeDiscount(base.getActiveLimitedTimeDiscount());
        response.setEffectivePrice(base.getEffectivePrice());
        response.setEffectiveDiscountPercent(base.getEffectiveDiscountPercent());
        response.setFreeShipping(base.getFreeShipping());
        response.setFreeShippingThreshold(base.getFreeShippingThreshold());
        response.setTag(base.getTag());
        response.setAverageRating(base.getAverageRating());
        response.setPositiveRate(base.getPositiveRate());
        response.setReviewCount(base.getReviewCount());
        response.setSpecifications(base.getSpecifications());
        response.setVariants(base.getVariants());
        response.setOptionGroups(base.getOptionGroups());
        response.setBundle(base.getBundle());
        response.setCoPurchaseCount(Math.max(0L, coPurchaseCount));
        response.setSource(source);
        return response;
    }

    public long getCoPurchaseCount() {
        return coPurchaseCount;
    }

    public void setCoPurchaseCount(long coPurchaseCount) {
        this.coPurchaseCount = coPurchaseCount;
    }

    public String getSource() {
        return source;
    }

    public void setSource(String source) {
        this.source = source;
    }
}
