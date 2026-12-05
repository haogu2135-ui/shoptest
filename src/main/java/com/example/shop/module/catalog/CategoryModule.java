package com.example.shop.module.catalog;

import com.example.shop.dto.CategoryTreeNodeResponse;
import com.example.shop.entity.Category;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/** Catalog category boundary used by the category HTTP facade. */
public interface CategoryModule {
    List<Category> findByParentId(Long parentId);

    List<Category> findByLevel(Integer level);

    List<Category> findTopLevel();

    Optional<Category> findById(Long id);

    Optional<Category> findByIdWithProductCount(Long id);

    Category save(Category category);

    void deleteById(Long id);

    default List<CategoryTreeNodeResponse> findTree() {
        return List.of();
    }

    default Map<String, Long> adminSummary() {
        return Map.of();
    }
}
