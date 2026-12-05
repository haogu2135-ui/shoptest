package com.example.shop.controller;

import com.example.shop.dto.BrandPublicResponse;
import com.example.shop.entity.Brand;
import com.example.shop.module.catalog.BrandModule;
import com.example.shop.security.SecurityUtils;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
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
import java.util.Optional;

@RestController
@RequestMapping("/brands")
public class BrandController {
    private static final int DEFAULT_PUBLIC_BRAND_LIMIT = 120;
    private static final int HARD_PUBLIC_BRAND_LIMIT = 500;
    private static final String PUBLIC_BRAND_LIMIT_KEY = "brand.public-list-max-rows";

    private final BrandModule brandService;
    private final SecurityAuditLogService auditLogService;
    private final AdminRoleService adminRoleService;
    private final RuntimeConfigService runtimeConfig;

    public BrandController(BrandModule brandService,
                           SecurityAuditLogService auditLogService,
                           AdminRoleService adminRoleService,
                           RuntimeConfigService runtimeConfig) {
        this.brandService = brandService;
        this.auditLogService = auditLogService;
        this.adminRoleService = adminRoleService;
        this.runtimeConfig = runtimeConfig;
    }

    @GetMapping
    public ResponseEntity<List<BrandPublicResponse>> getAll() {
        List<Brand> brands = brandService.findAll(true, publicBrandLimit());
        if (brands.isEmpty()) {
            return ResponseEntity.ok(List.of());
        }
        Map<String, Long> productCounts = brandService.findPublicProductCountsByBrand();
        List<BrandPublicResponse> responses = new ArrayList<>(brands.size());
        for (Brand brand : brands) {
            long count = resolveBrandProductCount(brand, productCounts);
            responses.add(BrandPublicResponse.from(brand, count));
        }
        return ResponseEntity.ok(responses);
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> getById(@PathVariable Long id) {
        Optional<Brand> brandOpt = brandService.findById(id);
        if (brandOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Brand not found"));
        }
        Brand brand = brandOpt.get();
        if (brand.getStatus() != null && !"ACTIVE".equalsIgnoreCase(brand.getStatus())) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Brand not found"));
        }
        Map<String, Long> productCounts = brandService.findPublicProductCountsByBrand();
        return ResponseEntity.ok(BrandPublicResponse.from(brand, resolveBrandProductCount(brand, productCounts)));
    }

    private long resolveBrandProductCount(Brand brand, Map<String, Long> productCounts) {
        if (brand == null || brand.getName() == null || productCounts == null || productCounts.isEmpty()) {
            return 0L;
        }
        String key = brand.getName().trim().toLowerCase(java.util.Locale.ROOT);
        return Math.max(0L, productCounts.getOrDefault(key, 0L));
    }

    @PostMapping
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> create(@Valid @RequestBody(required = false) Brand brand,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.BRANDS_WRITE_PERMISSION,
                "BRAND_CREATE", "BRAND", null, request, brandAuditMetadata(brand));
        if (brand == null) {
            auditLogService.record("BRAND_CREATE", "FAILURE", authentication, "BRAND", null, request,
                    "Brand payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Brand payload is required"));
        }
        try {
            brand.setId(null);
            Brand savedBrand = brandService.save(brand);
            auditLogService.record("BRAND_CREATE", "SUCCESS", authentication, "BRAND", savedBrand.getId(), request,
                    "Brand created", brandAuditMetadata(savedBrand));
            return ResponseEntity.ok(savedBrand);
        } catch (IllegalArgumentException e) {
            auditLogService.record("BRAND_CREATE", "FAILURE", authentication, "BRAND", null, request,
                    e.getMessage(), brandAuditMetadata(brand));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> update(@PathVariable Long id,
                                    @Valid @RequestBody(required = false) Brand brand,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.BRANDS_WRITE_PERMISSION,
                "BRAND_UPDATE", "BRAND", id, request, brandAuditMetadata(brand));
        if (brand == null) {
            auditLogService.record("BRAND_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                    "Brand payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Brand payload is required"));
        }
        return brandService.findById(id)
                .map(existing -> {
                    brand.setId(id);
                    try {
                        Brand savedBrand = brandService.save(brand);
                        auditLogService.record("BRAND_UPDATE", "SUCCESS", authentication, "BRAND", id, request,
                                "Brand updated", brandAuditMetadata(savedBrand));
                        return ResponseEntity.ok(savedBrand);
                    } catch (IllegalArgumentException e) {
                        auditLogService.record("BRAND_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                                e.getMessage(), brandAuditMetadata(brand));
                        return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
                    }
                })
                .orElseGet(() -> {
                    auditLogService.record("BRAND_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                            "Brand not found", brandAuditMetadata(brand));
                    return ResponseEntity.notFound().build();
                });
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> delete(@PathVariable Long id,
                                       Authentication authentication,
                                       HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.BRANDS_DELETE_PERMISSION,
                "BRAND_DELETE", "BRAND", id, request, null);
        Optional<Brand> brand = brandService.findById(id);
        if (brand.isEmpty()) {
            auditLogService.record("BRAND_DELETE", "FAILURE", authentication, "BRAND", id, request,
                    "Brand not found", null);
            return ResponseEntity.notFound().build();
        }
        brandService.deleteById(id);
        auditLogService.record("BRAND_DELETE", "SUCCESS", authentication, "BRAND", id, request,
                "Brand deleted", brandAuditMetadata(brand.get()));
        return ResponseEntity.ok().build();
    }

    private void requireAdminActionPermission(Authentication authentication,
                                              String permission,
                                              String auditAction,
                                              String resourceType,
                                              Long resourceId,
                                              HttpServletRequest request,
                                              String metadata) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        if (adminRoleService.hasPermission(userId, permission)) {
            return;
        }
        String auditMetadata = metadata == null || metadata.isBlank()
                ? "permission=" + permission
                : metadata + ",permission=" + permission;
        auditLogService.record(auditAction, "FAILURE", authentication, resourceType, resourceId, request,
                "Missing admin action permission", auditMetadata);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Missing admin action permission");
    }

    private String brandAuditMetadata(Brand brand) {
        if (brand == null) {
            return null;
        }
        String name = brand.getName();
        String status = brand.getStatus();
        return "name=" + name + ",status=" + status;
    }

    private int publicBrandLimit() {
        int configured = runtimeConfig.getInt(PUBLIC_BRAND_LIMIT_KEY, DEFAULT_PUBLIC_BRAND_LIMIT);
        return Math.max(1, Math.min(configured, HARD_PUBLIC_BRAND_LIMIT));
    }
}
