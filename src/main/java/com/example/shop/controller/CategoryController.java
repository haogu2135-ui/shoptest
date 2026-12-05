package com.example.shop.controller;

import com.example.shop.dto.CategoryPublicResponse;
import com.example.shop.dto.CategoryTreeNodeResponse;
import com.example.shop.entity.Category;
import com.example.shop.module.catalog.CategoryModule;
import com.example.shop.security.SecurityUtils;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.SecurityAuditLogService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.bind.annotation.*;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/categories")
@Slf4j
public class CategoryController {

    @Autowired
    private CategoryModule categoryService;

    @Autowired
    private SecurityAuditLogService auditLogService;

    @Autowired
    private AdminRoleService adminRoleService;

    @GetMapping
    public ResponseEntity<List<CategoryPublicResponse>> getAll(
            @RequestParam(required = false) Long parentId,
            @RequestParam(required = false) Integer level) {
        if (parentId != null) {
            return ResponseEntity.ok(publicCategories(categoryService.findByParentId(parentId)));
        }
        if (level != null) {
            return ResponseEntity.ok(publicCategories(categoryService.findByLevel(level)));
        }
        return ResponseEntity.ok(publicCategories(categoryService.findTopLevel()));
    }

    @GetMapping("/tree")
    public ResponseEntity<List<CategoryTreeNodeResponse>> getTree() {
        return ResponseEntity.ok(categoryService.findTree());
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> getById(@PathVariable Long id) {
        return categoryService.findByIdWithProductCount(id)
                .map(CategoryPublicResponse::from)
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("error", "Category not found")));
    }

    @PostMapping
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> create(@Valid @RequestBody(required = false) Category category,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.CATEGORIES_WRITE_PERMISSION,
                "CATEGORY_CREATE", "CATEGORY", null, request, categoryAuditMetadata(category));
        if (category == null) {
            auditLogService.record("CATEGORY_CREATE", "FAILURE", authentication, "CATEGORY", null, request,
                    "Category payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Category payload is required"));
        }
        try {
            category.setId(null);
            Category savedCategory = categoryService.save(category);
            auditLogService.record("CATEGORY_CREATE", "SUCCESS", authentication, "CATEGORY", savedCategory.getId(), request,
                    "Category created", categoryAuditMetadata(savedCategory));
            return ResponseEntity.ok(savedCategory);
        } catch (IllegalArgumentException e) {
            auditLogService.record("CATEGORY_CREATE", "FAILURE", authentication, "CATEGORY", null, request,
                    e.getMessage(), categoryAuditMetadata(category));
            return ResponseEntity.badRequest().body(Map.of("error", safeErrorMessage(e.getMessage(), "Invalid category")));
        }
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> update(@PathVariable Long id,
                                    @Valid @RequestBody(required = false) Category category,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.CATEGORIES_WRITE_PERMISSION,
                "CATEGORY_UPDATE", "CATEGORY", id, request, categoryAuditMetadata(category));
        if (category == null) {
            auditLogService.record("CATEGORY_UPDATE", "FAILURE", authentication, "CATEGORY", id, request,
                    "Category payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Category payload is required"));
        }
        return categoryService.findById(id)
                .<ResponseEntity<?>>map(existing -> {
                    category.setId(id);
                    try {
                        Category savedCategory = categoryService.save(category);
                        auditLogService.record("CATEGORY_UPDATE", "SUCCESS", authentication, "CATEGORY", id, request,
                                "Category updated", categoryAuditMetadata(savedCategory));
                        return ResponseEntity.ok(savedCategory);
                    } catch (IllegalArgumentException e) {
                        auditLogService.record("CATEGORY_UPDATE", "FAILURE", authentication, "CATEGORY", id, request,
                                e.getMessage(), categoryAuditMetadata(category));
                        return ResponseEntity.badRequest().body(Map.of("error", safeErrorMessage(e.getMessage(), "Invalid category")));
                    }
                })
                .orElseGet(() -> {
                    auditLogService.record("CATEGORY_UPDATE", "FAILURE", authentication, "CATEGORY", id, request,
                            "Category not found", categoryAuditMetadata(category));
                    return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Category not found"));
                });
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> delete(@PathVariable Long id,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.CATEGORIES_DELETE_PERMISSION,
                "CATEGORY_DELETE", "CATEGORY", id, request, null);
        try {
            Category category = categoryService.findById(id).orElse(null);
            if (category == null) {
                auditLogService.record("CATEGORY_DELETE", "FAILURE", authentication, "CATEGORY", id, request,
                        "Category not found", null);
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Category not found"));
            }
            categoryService.deleteById(id);
            auditLogService.record("CATEGORY_DELETE", "SUCCESS", authentication, "CATEGORY", id, request,
                    "Category deleted", categoryAuditMetadata(category));
            return ResponseEntity.ok(Map.of("message", "Category deleted"));
        } catch (IllegalArgumentException e) {
            auditLogService.record("CATEGORY_DELETE", "FAILURE", authentication, "CATEGORY", id, request,
                    e.getMessage(), null);
            if ("Category not found".equalsIgnoreCase(e.getMessage())) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Category not found"));
            }
            return ResponseEntity.badRequest().body(Map.of("error", safeErrorMessage(e.getMessage(), "Category cannot be deleted")));
        }
    }

    private String safeErrorMessage(String message, String fallback) {
        return message == null || message.isBlank() ? fallback : message;
    }

    private void requireAdminActionPermission(Authentication authentication,
                                              String permission,
                                              String auditAction,
                                              String resourceType,
                                              Long resourceId,
                                              HttpServletRequest request,
                                              String metadata) {
        if (adminRoleService.hasPermission(SecurityUtils.requireUser(authentication).getId(), permission)) {
            return;
        }
        String auditMetadata = metadata == null || metadata.isBlank()
                ? "permission=" + permission
                : metadata + ",permission=" + permission;
        auditLogService.record(auditAction, "FAILURE", authentication, resourceType, resourceId, request,
                "Missing admin action permission", auditMetadata);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Missing admin action permission");
    }

    private String categoryAuditMetadata(Category category) {
        if (category == null) {
            return null;
        }
        return "name=" + category.getName()
                + ",parentId=" + category.getParentId()
                + ",level=" + category.getLevel();
    }

    private List<CategoryPublicResponse> publicCategories(List<Category> categories) {
        if (categories == null || categories.isEmpty()) {
            return List.of();
        }
        List<CategoryPublicResponse> responses = new ArrayList<>(categories.size());
        for (Category category : categories) {
            responses.add(CategoryPublicResponse.from(category));
        }
        return responses;
    }
}
