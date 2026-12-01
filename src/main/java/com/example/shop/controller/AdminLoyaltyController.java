package com.example.shop.controller;

import com.example.shop.dto.AdminLoyaltyAdjustRequest;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.LoyaltyService;
import com.example.shop.service.SecurityAuditLogService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.util.Map;

@RestController
@RequestMapping("/admin")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
@Validated
@Slf4j
public class AdminLoyaltyController {
    public static final String LOYALTY_ADJUST_PERMISSION = "loyalty:adjust";
    public static final String AUDIT_ACTION_ADJUST = "LOYALTY_POINTS_ADJUST";

    private final LoyaltyService loyaltyService;
    private final AdminRoleService adminRoleService;
    private final SecurityAuditLogService auditLogService;

    @GetMapping("/loyalty/summary")
    public ResponseEntity<Map<String, Object>> getSummary() {
        return ResponseEntity.ok(loyaltyService.getAdminLoyaltySummary());
    }

    @GetMapping("/loyalty/accounts")
    public ResponseEntity<?> listAccounts(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String tier,
            @RequestParam(required = false) String keyword) {
        try {
            return ResponseEntity.ok(loyaltyService.searchAdminAccounts(page, size, tier, keyword));
        } catch (IllegalArgumentException ex) {
            log.warn("Admin loyalty account search rejected: tier={}, message={}", tier, ex.getMessage());
            return ResponseEntity.badRequest().body(Map.of("error", safeMessage(ex)));
        }
    }

    @GetMapping("/users/{userId}/loyalty")
    public ResponseEntity<?> getUserLoyalty(
            @PathVariable Long userId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        try {
            Map<String, Object> result = loyaltyService.getAdminUserLoyalty(userId, page, size);
            if (result == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "User not found"));
            }
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException ex) {
            log.warn("Admin loyalty user lookup rejected: userId={}, message={}", userId, ex.getMessage());
            return ResponseEntity.badRequest().body(Map.of("error", safeMessage(ex)));
        }
    }

    @PostMapping("/users/{userId}/loyalty/adjust")
    public ResponseEntity<?> adjustUserLoyalty(
            @PathVariable Long userId,
            @Valid @RequestBody(required = false) AdminLoyaltyAdjustRequest request,
            Authentication authentication,
            HttpServletRequest httpRequest) {
        String metadata = buildAdjustMetadata(userId, request);
        requireAdjustPermission(authentication, userId, httpRequest, metadata);
        if (request == null) {
            auditLogService.record(AUDIT_ACTION_ADJUST, "FAILURE", authentication, "LOYALTY_ACCOUNT", userId,
                    httpRequest, "Adjustment payload is required", metadata);
            return ResponseEntity.badRequest().body(Map.of("error", "Adjustment payload is required"));
        }
        UserDetailsImpl actor = SecurityUtils.requireUser(authentication);
        try {
            Map<String, Object> result = loyaltyService.adjustUserPoints(
                    userId,
                    request.getPointsDelta(),
                    request.getReason(),
                    request.getIdempotencyKey(),
                    actor.getUsername());
            if (result == null) {
                auditLogService.record(AUDIT_ACTION_ADJUST, "FAILURE", authentication, "LOYALTY_ACCOUNT", userId,
                        httpRequest, "User not found", metadata);
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "User not found"));
            }
            auditLogService.record(AUDIT_ACTION_ADJUST, "SUCCESS", authentication, "LOYALTY_ACCOUNT", userId,
                    httpRequest, "Loyalty points adjusted",
                    metadata + ",idempotentReplay=" + Boolean.TRUE.equals(result.get("idempotentReplay")));
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException | IllegalStateException ex) {
            String message = safeMessage(ex);
            log.warn("Admin loyalty points adjustment rejected: userId={}, actor={}, message={}",
                    userId, actor.getUsername(), message);
            auditLogService.record(AUDIT_ACTION_ADJUST, "FAILURE", authentication, "LOYALTY_ACCOUNT", userId,
                    httpRequest, message, metadata);
            return ResponseEntity.badRequest().body(Map.of("error", message));
        }
    }

    private void requireAdjustPermission(Authentication authentication,
                                         Long userId,
                                         HttpServletRequest request,
                                         String metadata) {
        Long actorId = SecurityUtils.requireUser(authentication).getId();
        if (adminRoleService.hasPermission(actorId, LOYALTY_ADJUST_PERMISSION)) {
            return;
        }
        String auditMetadata = metadata + ",permission=" + LOYALTY_ADJUST_PERMISSION;
        auditLogService.record(AUDIT_ACTION_ADJUST, "DENIED", authentication, "LOYALTY_ACCOUNT", userId,
                request, "Missing admin action permission", auditMetadata);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Missing permission: " + LOYALTY_ADJUST_PERMISSION);
    }

    private String buildAdjustMetadata(Long userId, AdminLoyaltyAdjustRequest request) {
        if (request == null) {
            return "userId=" + userId;
        }
        String key = request.getIdempotencyKey() == null ? "" : request.getIdempotencyKey().trim();
        return "userId=" + userId
                + ",pointsDelta=" + request.getPointsDelta()
                + (key.isEmpty() ? "" : ",idempotencyKey=" + key);
    }

    private String safeMessage(Exception ex) {
        String message = ex.getMessage();
        return message == null || message.isBlank() ? "Invalid loyalty adjustment request" : message;
    }
}
