package com.example.shop.dto;

import com.example.shop.entity.Category;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Data
public class CategoryTreeNodeResponse {
    private Long id;
    private String name;
    private String description;
    private Long parentId;
    private Integer level;
    private String imageUrl;
    private Long productCount;
    private Map<String, Map<String, String>> localizedContent;
    private List<CategoryTreeNodeResponse> children = new ArrayList<>();

    public static CategoryTreeNodeResponse from(Category category, long directProductCount) {
        CategoryTreeNodeResponse node = new CategoryTreeNodeResponse();
        if (category == null) {
            node.setProductCount(0L);
            return node;
        }
        node.setId(category.getId());
        node.setName(category.getName());
        node.setDescription(category.getDescription());
        node.setParentId(category.getParentId());
        node.setLevel(category.getLevel());
        node.setImageUrl(category.getImageUrl());
        node.setProductCount(Math.max(0L, directProductCount));
        node.setLocalizedContent(category.getLocalizedContentMap());
        return node;
    }
}
