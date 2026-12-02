package com.example.shop.controller;

import com.example.shop.dto.AdminLoyaltyAdjustRequest;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.LoyaltyService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.util.CsvUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.io.BufferedWriter;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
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
    public static final String AUDIT_ACTION_ACCOUNTS_EXPORT = "LOYALTY_ACCOUNTS_EXPORT";
    private static final int MAX_ACCOUNTS_EXPORT_ROWS = 5000;
    private static final int ACCOUNTS_EXPORT_BATCH_SIZE = 100;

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

    @GetMapping("/loyalty/accounts/export")
    public ResponseEntity<StreamingResponseBody> exportAccounts(
            @RequestParam(required = false) String tier,
            @RequestParam(required = false) String keyword,
            Authentication authentication,
            HttpServletRequest httpRequest) {
        String metadata = "tier=" + (tier == null ? "" : tier.trim())
                + ",keyword=" + (keyword == null ? "" : keyword.trim());
        requireLoyaltyPagePermission(authentication, httpRequest, metadata);
        try {
            Map<String, Object> firstPage = loyaltyService.searchAdminAccounts(0, ACCOUNTS_EXPORT_BATCH_SIZE, tier, keyword);
            long total = extractLong(firstPage == null ? null : firstPage.get("total"));
            int expectedReturned = (int) Math.min(Math.max(0L, total), MAX_ACCOUNTS_EXPORT_ROWS);
            boolean truncated = total > MAX_ACCOUNTS_EXPORT_ROWS;
            auditLogService.record(AUDIT_ACTION_ACCOUNTS_EXPORT, "SUCCESS", authentication, "LOYALTY_ACCOUNT", null,
                    httpRequest, "Loyalty accounts exported",
                    metadata + ",count=" + expectedReturned + ",total=" + total + ",truncated=" + truncated);

            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(Arrays.asList(
                        "userId", "username", "email", "phone", "userStatus",
                        "tier", "tierMultiplier", "pointsBalance", "lifetimePoints", "lifetimeSpend", "updatedAt"
                )));
                writer.write("\r\n");

                int remaining = expectedReturned;
                Map<String, Object> currentPage = firstPage;
                for (int page = 0; remaining > 0; page++) {
                    if (page > 0) {
                        currentPage = loyaltyService.searchAdminAccounts(page, ACCOUNTS_EXPORT_BATCH_SIZE, tier, keyword);
                    }
                    List<Map<String, Object>> items = extractItems(currentPage);
                    if (items.isEmpty()) {
                        break;
                    }
                    for (Map<String, Object> item : items) {
                        writer.write(CsvUtils.row(Arrays.asList(
                                item.get("userId"),
                                item.get("username"),
                                item.get("email"),
                                item.get("phone"),
                                item.get("userStatus"),
                                item.get("tier"),
                                item.get("tierMultiplier"),
                                item.get("pointsBalance"),
                                item.get("lifetimePoints"),
                                item.get("lifetimeSpend"),
                                item.get("updatedAt")
                        )));
                        writer.write("\r\n");
                        remaining--;
                        if (remaining <= 0) {
                            break;
                        }
                    }
                    writer.flush();
                    if (items.size() < ACCOUNTS_EXPORT_BATCH_SIZE) {
                        break;
                    }
                }
                writer.flush();
            };

            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"loyalty-accounts-export.csv\"")
                    .header("X-Export-Row-Count", String.valueOf(expectedReturned))
                    .header("X-Export-Truncated", String.valueOf(truncated))
                    .header("X-Export-Total", String.valueOf(total))
                    .header("X-Export-Returned", String.valueOf(expectedReturned))
                    .header("X-Export-Limit", String.valueOf(MAX_ACCOUNTS_EXPORT_ROWS))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Row-Count,X-Export-Truncated,X-Export-Total,X-Export-Returned,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (IllegalArgumentException ex) {
            String message = safeMessage(ex);
            log.warn("Admin loyalty account export rejected: tier={}, message={}", tier, message);
            auditLogService.record(AUDIT_ACTION_ACCOUNTS_EXPORT, "FAILURE", authentication, "LOYALTY_ACCOUNT", null,
                    httpRequest, message, metadata);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        } catch (RuntimeException ex) {
            auditLogService.record(AUDIT_ACTION_ACCOUNTS_EXPORT, "FAILURE", authentication, "LOYALTY_ACCOUNT", null,
                    httpRequest, ex.getMessage(), metadata);
            throw ex;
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

    private void requireLoyaltyPagePermission(Authentication authentication,
                                              HttpServletRequest request,
                                              String metadata) {
        Long actorId = SecurityUtils.requireUser(authentication).getId();
        if (adminRoleService.hasPermission(actorId, AdminRoleService.LOYALTY_PAGE_PERMISSION)) {
            return;
        }
        String auditMetadata = metadata + ",permission=" + AdminRoleService.LOYALTY_PAGE_PERMISSION;
        auditLogService.record(AUDIT_ACTION_ACCOUNTS_EXPORT, "DENIED", authentication, "LOYALTY_ACCOUNT", null,
                request, "Missing admin action permission", auditMetadata);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Missing permission: " + AdminRoleService.LOYALTY_PAGE_PERMISSION);
    }

    private long extractLong(Object value) {
        if (value instanceof Number) {
            return ((Number) value).longValue();
        }
        return 0L;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> extractItems(Map<String, Object> page) {
        if (page == null) {
            return List.of();
        }
        Object rawItems = page.get("items");
        if (rawItems instanceof List<?>) {
            return (List<Map<String, Object>>) rawItems;
        }
        return List.of();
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
