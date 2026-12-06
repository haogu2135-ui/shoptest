package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class ProductFacetsResponse {
    private long totalMatching;
    private BigDecimal minPrice;
    private BigDecimal maxPrice;
    private long inStockCount;
    private long discountCount;
    private List<BrandFacetItem> brands = List.of();
    private List<ValueFacetItem> petSizes = List.of();
    private List<ValueFacetItem> materials = List.of();
    private List<ValueFacetItem> colors = List.of();
    private Map<String, Long> ratingThresholds = defaultRatingThresholds();
    private List<ValueFacetItem> petTypes = List.of();
    private List<ValueFacetItem> lifeStages = List.of();

    public ProductFacetsResponse(long totalMatching,
                                 BigDecimal minPrice,
                                 BigDecimal maxPrice,
                                 long inStockCount,
                                 long discountCount,
                                 List<BrandFacetItem> brands,
                                 List<ValueFacetItem> petSizes,
                                 List<ValueFacetItem> materials,
                                 List<ValueFacetItem> colors,
                                 Map<String, Long> ratingThresholds) {
        this(totalMatching, minPrice, maxPrice, inStockCount, discountCount,
                brands, petSizes, materials, colors, ratingThresholds, List.of(), List.of());
    }

    public static ProductFacetsResponse empty() {
        return new ProductFacetsResponse(
                0L,
                null,
                null,
                0L,
                0L,
                List.of(),
                List.of(),
                List.of(),
                List.of(),
                defaultRatingThresholds(),
                List.of(),
                List.of());
    }

    public static Map<String, Long> defaultRatingThresholds() {
        Map<String, Long> map = new LinkedHashMap<>();
        map.put("4", 0L);
        map.put("3", 0L);
        return map;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class BrandFacetItem {
        private String name;
        private long count;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ValueFacetItem {
        private String value;
        private long count;
    }
}
