package com.example.shop.controller;

import com.example.shop.dto.StockAlertResponse;
import com.example.shop.dto.StockAlertSummaryResponse;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.StockAlertService;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import javax.validation.Valid;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Positive;
import javax.validation.constraints.Size;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/stock-alerts")
@RequiredArgsConstructor
@Validated
@Slf4j
public class StockAlertController {
    private final StockAlertService stockAlertService;

    @GetMapping("/me")
    public ResponseEntity<List<StockAlertResponse>> getMyStockAlerts(Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(stockAlertService.getMyAlerts(userDetails.getId()));
    }

    @GetMapping("/me/summary")
    public ResponseEntity<StockAlertSummaryResponse> getMyStockAlertsSummary(Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(stockAlertService.getSummary(userDetails.getId()));
    }

    @GetMapping("/me/check")
    public ResponseEntity<Map<String, Object>> checkMyStockAlert(
            @org.springframework.web.bind.annotation.RequestParam @Positive(message = "productId must be positive") Long productId,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(stockAlertService.checkSubscription(userDetails.getId(), productId));
    }

    @DeleteMapping("/me/notified")
    public ResponseEntity<Map<String, Object>> clearNotifiedStockAlerts(Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        int deleted = stockAlertService.clearNotified(userDetails.getId());
        return ResponseEntity.ok(Map.of(
                "message", "Notified stock alerts cleared",
                "deleted", deleted
        ));
    }

    @PostMapping("/me")
    public ResponseEntity<StockAlertResponse> createStockAlert(
            @Valid @RequestBody(required = false) CreateStockAlertRequest request,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        if (request == null || request.getProductId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "productId is required");
        }
        return ResponseEntity.ok(stockAlertService.subscribe(userDetails.getId(), request.getProductId()));
    }

    @DeleteMapping("/me/{productId}")
    public ResponseEntity<Map<String, String>> deleteStockAlert(
            @Positive @PathVariable Long productId,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        stockAlertService.remove(userDetails.getId(), productId);
        return ResponseEntity.ok(Map.of("message", "Stock alert removed"));
    }

    @PostMapping("/me/sync")
    public ResponseEntity<List<StockAlertResponse>> syncStockAlerts(
            @Valid @RequestBody(required = false) SyncStockAlertsRequest request,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        List<Long> productIds = request == null ? List.of() : request.getProductIds();
        return ResponseEntity.ok(stockAlertService.syncAlerts(userDetails.getId(), productIds));
    }

    @Data
    public static class CreateStockAlertRequest {
        @NotNull
        @Positive
        private Long productId;
    }

    @Data
    public static class SyncStockAlertsRequest {
        @Size(max = StockAlertService.MAX_ALERTS_PER_USER)
        private List<@Positive Long> productIds;
    }
}
