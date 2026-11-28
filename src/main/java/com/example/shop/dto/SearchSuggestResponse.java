package com.example.shop.dto;

import com.example.shop.entity.Category;
import com.example.shop.entity.Product;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class SearchSuggestResponse {
    private List<String> keywords;
    private List<CategorySuggestion> categories;
    private List<ProductSuggestion> products;

    public static SearchSuggestResponse empty() {
        return new SearchSuggestResponse(List.of(), List.of(), List.of());
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CategorySuggestion {
        private Long id;
        private String name;
        private String iconUrl;
        private long productCount;

        public static CategorySuggestion from(Category category, long productCount) {
            return new CategorySuggestion(
                    category.getId(),
                    category.getName(),
                    category.getImageUrl(),
                    Math.max(0L, productCount)
            );
        }
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ProductSuggestion {
        private Long id;
        private String name;
        private BigDecimal price;
        private BigDecimal originalPrice;
        private BigDecimal effectivePrice;
        private String imageUrl;
        private String brand;
        private BigDecimal rating;
        private BigDecimal averageRating;
        private Integer stock;

        public static ProductSuggestion from(Product product) {
            BigDecimal ratingValue = product.getAverageRating() == null
                    ? BigDecimal.ZERO.setScale(1, RoundingMode.HALF_UP)
                    : product.getAverageRating().setScale(1, RoundingMode.HALF_UP);
            return new ProductSuggestion(
                    product.getId(),
                    product.getName(),
                    product.getPrice(),
                    product.getOriginalPrice(),
                    product.getEffectivePrice(),
                    product.getImageUrl(),
                    product.getBrand(),
                    ratingValue,
                    ratingValue,
                    product.getStock()
            );
        }
    }
}
