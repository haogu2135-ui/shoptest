package com.example.shop.dto;

import com.example.shop.entity.Category;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class SearchTrendingResponse {
    private List<String> keywords;
    private List<CategoryTrendItem> categories;

    public static SearchTrendingResponse empty() {
        return new SearchTrendingResponse(List.of(), List.of());
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CategoryTrendItem {
        private Long id;
        private String name;
        private String imageUrl;
        private long productCount;

        public static CategoryTrendItem from(Category category, long productCount) {
            return new CategoryTrendItem(
                    category.getId(),
                    category.getName(),
                    category.getImageUrl(),
                    Math.max(0L, productCount)
            );
        }
    }
}
