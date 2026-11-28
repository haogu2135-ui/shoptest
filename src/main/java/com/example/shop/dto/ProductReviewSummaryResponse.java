package com.example.shop.dto;

import lombok.Data;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.LinkedHashMap;
import java.util.Map;

@Data
public class ProductReviewSummaryResponse {
    private Long productId;
    private long totalCount;
    private BigDecimal averageRating;
    private long withPhotosCount;
    private Map<String, Long> distribution;

    public ProductReviewSummaryResponse(Long productId,
                                        long totalCount,
                                        BigDecimal averageRating,
                                        long withPhotosCount,
                                        Map<String, Long> distribution) {
        this.productId = productId;
        this.totalCount = Math.max(0L, totalCount);
        this.averageRating = averageRating == null
                ? BigDecimal.ZERO.setScale(1, RoundingMode.HALF_UP)
                : averageRating.setScale(1, RoundingMode.HALF_UP);
        this.withPhotosCount = Math.max(0L, withPhotosCount);
        Map<String, Long> normalized = new LinkedHashMap<>();
        for (int star = 5; star >= 1; star--) {
            String key = String.valueOf(star);
            long count = distribution == null ? 0L : distribution.getOrDefault(key, 0L);
            normalized.put(key, Math.max(0L, count));
        }
        this.distribution = normalized;
    }
}
