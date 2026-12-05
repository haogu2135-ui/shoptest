package com.example.shop.module.catalog;

import com.example.shop.entity.Brand;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/** Catalog brand boundary used by the public and administration facade. */
public interface BrandModule {
    List<Brand> findAll(boolean activeOnly, int maxRows);

    Optional<Brand> findById(Long id);

    Brand save(Brand brand);

    void deleteById(Long id);

    default Map<String, Long> findPublicProductCountsByBrand() {
        return Map.of();
    }

    default Brand updateStatus(Long id, String status) {
        throw new UnsupportedOperationException("Brand status update is not supported");
    }

    default Map<String, Long> adminSummary() {
        return Map.of();
    }
}
