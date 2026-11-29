package com.example.shop.service;

import lombok.extern.slf4j.Slf4j;

import com.example.shop.entity.Brand;
import com.example.shop.module.catalog.BrandModule;
import com.example.shop.repository.BrandRepository;
import com.example.shop.util.ImageUrlValidator;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

@Service
@Slf4j
public class BrandService implements BrandModule {
    private static final Set<String> ALLOWED_STATUSES = Set.of("ACTIVE", "INACTIVE");
    private static final int DEFAULT_LEGACY_BRAND_LIST_LIMIT = 500;
    private static final int HARD_BRAND_REFERENCE_LIST_LIMIT = 1_000;
    private static final Pageable DEFAULT_BRAND_PAGE = PageRequest.of(0, DEFAULT_LEGACY_BRAND_LIST_LIMIT);

    private final BrandRepository brandRepository;

    public BrandService(BrandRepository brandRepository) {
        this.brandRepository = brandRepository;
    }

    @Cacheable(cacheNames = "brandReferenceData", key = "'all:active=' + #activeOnly")
    public List<Brand> findAll(boolean activeOnly) {
        return findAll(activeOnly, DEFAULT_LEGACY_BRAND_LIST_LIMIT);
    }

    @Cacheable(cacheNames = "brandReferenceData", key = "'all:active=' + #activeOnly + ':max=' + #maxRows")
    public List<Brand> findAll(boolean activeOnly, int maxRows) {
        int boundedMaxRows = Math.max(1, Math.min(maxRows, HARD_BRAND_REFERENCE_LIST_LIMIT));
        Pageable page = boundedMaxRows == DEFAULT_LEGACY_BRAND_LIST_LIMIT
                ? DEFAULT_BRAND_PAGE
                : PageRequest.of(0, boundedMaxRows);
        if (activeOnly) {
            return brandRepository.findByStatusOrderBySortOrderAscNameAsc("ACTIVE", page);
        }
        return brandRepository.findAllByOrderBySortOrderAscNameAsc(page);
    }

    public Optional<Brand> findById(Long id) {
        return brandRepository.findById(id);
    }

    @Transactional(rollbackFor = Exception.class)
    @CacheEvict(cacheNames = "brandReferenceData", allEntries = true)
    public Brand save(Brand brand) {
        String name = brand.getName() == null ? "" : brand.getName().trim();
        if (name.isEmpty()) {
            throw new IllegalArgumentException("Brand name is required");
        }
        Long currentId = brand.getId();
        Optional<Brand> existing = brandRepository.findByNameIgnoreCase(name);
        if (existing.isPresent() && (currentId == null || !existing.get().getId().equals(currentId))) {
            throw new IllegalArgumentException("Brand name already exists");
        }
        brand.setName(name);
        brand.setLogoUrl(ImageUrlValidator.normalizePersistentImageUrl(brand.getLogoUrl(), "logoUrl"));
        brand.setStatus(normalizeStatus(brand.getStatus()));
        if (brand.getSortOrder() == null) {
            brand.setSortOrder(0);
        }
        return brandRepository.save(brand);
    }

    @Transactional(rollbackFor = Exception.class)
    @CacheEvict(cacheNames = "brandReferenceData", allEntries = true)
    public void deleteById(Long id) {
        brandRepository.deleteById(id);
    }

    private String normalizeStatus(String status) {
        String trimmed = status == null ? "" : status.trim();
        if (trimmed.isEmpty()) {
            return "ACTIVE";
        }
        String normalized = trimmed.toUpperCase(Locale.ROOT);
        if (!ALLOWED_STATUSES.contains(normalized)) {
            throw new IllegalArgumentException("Brand status must be ACTIVE or INACTIVE");
        }
        return normalized;
    }
}
