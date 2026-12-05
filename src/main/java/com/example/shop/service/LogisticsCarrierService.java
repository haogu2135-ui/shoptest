package com.example.shop.service;

import lombok.extern.slf4j.Slf4j;

import com.example.shop.entity.LogisticsCarrier;
import com.example.shop.repository.LogisticsCarrierRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

@Service
@Slf4j
public class LogisticsCarrierService {
    private static final Set<String> ALLOWED_STATUSES = Set.of("ACTIVE", "INACTIVE");
    private static final int DEFAULT_LEGACY_CARRIER_LIST_LIMIT = 500;
    private static final int HARD_CARRIER_REFERENCE_LIST_LIMIT = 1_000;

    private final LogisticsCarrierRepository logisticsCarrierRepository;

    public LogisticsCarrierService(LogisticsCarrierRepository logisticsCarrierRepository) {
        this.logisticsCarrierRepository = logisticsCarrierRepository;
    }

    public List<LogisticsCarrier> findAll(boolean activeOnly) {
        return findAll(activeOnly, DEFAULT_LEGACY_CARRIER_LIST_LIMIT);
    }

    public List<LogisticsCarrier> findAll(boolean activeOnly, int maxRows) {
        int boundedMaxRows = Math.max(1, Math.min(maxRows, HARD_CARRIER_REFERENCE_LIST_LIMIT));
        Pageable page = PageRequest.of(0, boundedMaxRows);
        if (activeOnly) {
            return logisticsCarrierRepository.findByStatusOrderBySortOrderAscNameAsc("ACTIVE", page);
        }
        return logisticsCarrierRepository.findAllByOrderBySortOrderAscNameAsc(page);
    }

    public Optional<LogisticsCarrier> findById(Long id) {
        return logisticsCarrierRepository.findById(id);
    }

    public Optional<LogisticsCarrier> findByTrackingCode(String trackingCode) {
        if (trackingCode == null || trackingCode.isBlank()) {
            return Optional.empty();
        }
        return logisticsCarrierRepository.findByTrackingCodeIgnoreCase(trackingCode.trim());
    }

    @Transactional(rollbackFor = Exception.class)
    public LogisticsCarrier save(LogisticsCarrier carrier) {
        String name = carrier.getName() == null ? "" : carrier.getName().trim();
        String trackingCode = carrier.getTrackingCode() == null ? "" : carrier.getTrackingCode().trim();
        if (name.isEmpty()) {
            throw new IllegalArgumentException("Carrier name is required");
        }
        if (trackingCode.isEmpty()) {
            throw new IllegalArgumentException("17TRACK carrier code is required");
        }
        Long currentId = carrier.getId();
        logisticsCarrierRepository.findByNameIgnoreCase(name)
                .filter(existing -> currentId == null || !existing.getId().equals(currentId))
                .ifPresent(existing -> {
                    throw new IllegalArgumentException("Carrier name already exists");
                });
        logisticsCarrierRepository.findByTrackingCodeIgnoreCase(trackingCode)
                .filter(existing -> currentId == null || !existing.getId().equals(currentId))
                .ifPresent(existing -> {
                    throw new IllegalArgumentException("17TRACK carrier code already exists");
                });
        carrier.setName(name);
        carrier.setTrackingCode(trackingCode);
        carrier.setStatus(normalizeStatus(carrier.getStatus()));
        if (carrier.getSortOrder() == null) {
            carrier.setSortOrder(0);
        }
        return logisticsCarrierRepository.save(carrier);
    }

    @Transactional(rollbackFor = Exception.class)
    public void deleteById(Long id) {
        logisticsCarrierRepository.deleteById(id);
    }

    @Transactional(rollbackFor = Exception.class)
    public LogisticsCarrier updateStatus(Long id, String status) {
        if (id == null || id <= 0) {
            throw new IllegalArgumentException("Carrier ID must be positive");
        }
        String normalized = status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
        if (!ALLOWED_STATUSES.contains(normalized)) {
            throw new IllegalArgumentException("Carrier status must be ACTIVE or INACTIVE");
        }
        LogisticsCarrier existing = logisticsCarrierRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Logistics carrier not found"));
        existing.setStatus(normalized);
        return logisticsCarrierRepository.save(existing);
    }

    private String normalizeStatus(String status) {
        if (status == null || status.isBlank()) {
            return "ACTIVE";
        }
        String normalized = status.trim().toUpperCase(Locale.ROOT);
        if (!ALLOWED_STATUSES.contains(normalized)) {
            throw new IllegalArgumentException("Carrier status must be ACTIVE or INACTIVE");
        }
        return normalized;
    }
}
