package com.example.shop.controller;

import com.example.shop.dto.AdminLoyaltyAdjustRequest;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.LoyaltyService;
import com.example.shop.service.SecurityAuditLogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AdminLoyaltyControllerTest {
    private LoyaltyService loyaltyService;
    private AdminRoleService adminRoleService;
    private SecurityAuditLogService auditLogService;
    private AdminLoyaltyController controller;

    @BeforeEach
    void setUp() {
        loyaltyService = mock(LoyaltyService.class);
        adminRoleService = mock(AdminRoleService.class);
        auditLogService = mock(SecurityAuditLogService.class);
        controller = new AdminLoyaltyController(loyaltyService, adminRoleService, auditLogService);
    }

    @Test
    void getSummaryReturnsProgramTotals() {
        Map<String, Object> summary = Map.of(
                "totalAccounts", 42L,
                "activePointsTotal", 12500L,
                "lifetimeIssuedPoints", 18000L,
                "lifetimeRedeemedPoints", 5500L,
                "tierCounts", Map.of("BRONZE", 30L, "SILVER", 8L, "GOLD", 3L, "PAW_VIP", 1L)
        );
        when(loyaltyService.getAdminLoyaltySummary()).thenReturn(summary);

        ResponseEntity<Map<String, Object>> response = controller.getSummary();

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(42L, response.getBody().get("totalAccounts"));
        assertEquals(12500L, response.getBody().get("activePointsTotal"));
    }

    @Test
    void listAccountsReturnsPaginatedAccountsAndHandlesBadTier() {
        Map<String, Object> pagePayload = Map.of(
                "items", List.of(Map.of("userId", 5L, "username", "alice", "tier", "GOLD", "pointsBalance", 1500)),
                "page", 0,
                "size", 20,
                "total", 1L,
                "totalPages", 1
        );
        when(loyaltyService.searchAdminAccounts(0, 20, "GOLD", "alice")).thenReturn(pagePayload);

        ResponseEntity<?> ok = controller.listAccounts(0, 20, "GOLD", "alice");
        assertEquals(HttpStatus.OK, ok.getStatusCode());
        assertNotNull(ok.getBody());

        when(loyaltyService.searchAdminAccounts(0, 20, "PLATINUM", null))
                .thenThrow(new IllegalArgumentException("Unsupported loyalty tier: PLATINUM"));
        ResponseEntity<?> bad = controller.listAccounts(0, 20, "PLATINUM", null);
        assertEquals(HttpStatus.BAD_REQUEST, bad.getStatusCode());
    }

    @Test
    void getUserLoyaltyReturnsDetailsOr404() {
        Map<String, Object> detail = Map.of(
                "user", Map.of("id", 7L, "username", "bob"),
                "account", Map.of("userId", 7L, "pointsBalance", 300, "tier", "BRONZE"),
                "ledger", Map.of("items", List.of(), "page", 0, "size", 20, "total", 0L, "totalPages", 0)
        );
        when(loyaltyService.getAdminUserLoyalty(7L, 0, 20)).thenReturn(detail);
        when(loyaltyService.getAdminUserLoyalty(999L, 0, 20)).thenReturn(null);

        assertEquals(HttpStatus.OK, controller.getUserLoyalty(7L, 0, 20).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, controller.getUserLoyalty(999L, 0, 20).getStatusCode());
    }

    @Test
    void adjustUserLoyaltyEnforcesPermissionRecordsAuditAndRejectsInvalidDelta() {
        Authentication adminAuth = adminAuth(1L, "ops-admin");
        MockHttpServletRequest httpRequest = new MockHttpServletRequest("POST", "/admin/users/7/loyalty/adjust");

        AdminLoyaltyAdjustRequest req = new AdminLoyaltyAdjustRequest();
        req.setPointsDelta(250);
        req.setReason("Goodwill credit for shipping delay");
        req.setIdempotencyKey("ticket-1001");

        // Missing permission -> 403 + DENIED audit log
        when(adminRoleService.hasPermission(1L, AdminLoyaltyController.LOYALTY_ADJUST_PERMISSION)).thenReturn(false);
        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> controller.adjustUserLoyalty(7L, req, adminAuth, httpRequest)
        );
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());
        verify(auditLogService).record(
                eq(AdminLoyaltyController.AUDIT_ACTION_ADJUST),
                eq("DENIED"),
                eq(adminAuth),
                eq("LOYALTY_ACCOUNT"),
                eq(7L),
                eq(httpRequest),
                eq("Missing admin action permission"),
                contains("permission=loyalty:adjust")
        );
        verifyNoInteractions(loyaltyService);

        // Granted permission -> 200 + SUCCESS audit log
        when(adminRoleService.hasPermission(1L, AdminLoyaltyController.LOYALTY_ADJUST_PERMISSION)).thenReturn(true);
        Map<String, Object> adjustResult = Map.of(
                "account", Map.of("userId", 7L, "pointsBalance", 550, "lifetimeSpend", new BigDecimal("100.00")),
                "ledgerEntry", Map.of("eventType", "ADMIN_ADJUST", "deltaPoints", 250, "balanceAfter", 550),
                "idempotentReplay", false
        );
        when(loyaltyService.adjustUserPoints(7L, 250, "Goodwill credit for shipping delay", "ticket-1001", "ops-admin"))
                .thenReturn(adjustResult);

        ResponseEntity<?> ok = controller.adjustUserLoyalty(7L, req, adminAuth, httpRequest);
        assertEquals(HttpStatus.OK, ok.getStatusCode());
        verify(auditLogService).record(
                eq(AdminLoyaltyController.AUDIT_ACTION_ADJUST),
                eq("SUCCESS"),
                eq(adminAuth),
                eq("LOYALTY_ACCOUNT"),
                eq(7L),
                eq(httpRequest),
                eq("Loyalty points adjusted"),
                contains("idempotentReplay=false")
        );

        // Negative balance rejection -> 400 + FAILURE audit log
        AdminLoyaltyAdjustRequest negativeReq = new AdminLoyaltyAdjustRequest();
        negativeReq.setPointsDelta(-9999);
        negativeReq.setReason("Correction");
        when(loyaltyService.adjustUserPoints(7L, -9999, "Correction", null, "ops-admin"))
                .thenThrow(new IllegalArgumentException("Adjustment would result in a negative points balance"));

        ResponseEntity<?> bad = controller.adjustUserLoyalty(7L, negativeReq, adminAuth, httpRequest);
        assertEquals(HttpStatus.BAD_REQUEST, bad.getStatusCode());
        verify(auditLogService).record(
                eq(AdminLoyaltyController.AUDIT_ACTION_ADJUST),
                eq("FAILURE"),
                eq(adminAuth),
                eq("LOYALTY_ACCOUNT"),
                eq(7L),
                eq(httpRequest),
                contains("negative points balance"),
                any()
        );
    }

    @Test
    void exportAccountsStreamsFormulaSafeBomCsvEnforcesPermissionAndAudits() throws Exception {
        Authentication adminAuth = adminAuth(1L, "ops-admin");
        MockHttpServletRequest httpRequest = new MockHttpServletRequest("GET", "/admin/loyalty/accounts/export");

        when(adminRoleService.hasPermission(1L, AdminRoleService.LOYALTY_PAGE_PERMISSION)).thenReturn(false);
        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> controller.exportAccounts("GOLD", "alice", adminAuth, httpRequest)
        );
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());

        when(adminRoleService.hasPermission(1L, AdminRoleService.LOYALTY_PAGE_PERMISSION)).thenReturn(true);
        Map<String, Object> row = new java.util.LinkedHashMap<>();
        row.put("userId", 5L);
        row.put("username", "=cmdAlice");
        row.put("email", "alice@example.com");
        row.put("phone", "555-0100");
        row.put("userStatus", "ACTIVE");
        row.put("tier", "GOLD");
        row.put("tierMultiplier", new BigDecimal("1.50"));
        row.put("pointsBalance", 1500);
        row.put("lifetimePoints", 2500);
        row.put("lifetimeSpend", new BigDecimal("3200.00"));
        row.put("updatedAt", "2026-07-01T10:00:00");
        when(loyaltyService.searchAdminAccounts(0, 100, "GOLD", "alice")).thenReturn(Map.of(
                "items", List.of(row),
                "page", 0,
                "size", 100,
                "total", 1L,
                "totalPages", 1
        ));

        ResponseEntity<org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody> response =
                controller.exportAccounts("GOLD", "alice", adminAuth, httpRequest);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals("1", response.getHeaders().getFirst("X-Export-Row-Count"));
        assertEquals("false", response.getHeaders().getFirst("X-Export-Truncated"));

        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        response.getBody().writeTo(out);
        String csv = out.toString(java.nio.charset.StandardCharsets.UTF_8);
        org.junit.jupiter.api.Assertions.assertTrue(csv.startsWith("\uFEFFuserId,username,email,phone,userStatus,tier,"));
        org.junit.jupiter.api.Assertions.assertTrue(csv.contains("5,'=cmdAlice,alice@example.com,555-0100,ACTIVE,GOLD,1.50,1500,2500,3200.00"));
        verify(auditLogService).record(
                eq(AdminLoyaltyController.AUDIT_ACTION_ACCOUNTS_EXPORT),
                eq("SUCCESS"),
                eq(adminAuth),
                eq("LOYALTY_ACCOUNT"),
                org.mockito.ArgumentMatchers.isNull(),
                eq(httpRequest),
                eq("Loyalty accounts exported"),
                contains("count=1")
        );

        when(loyaltyService.searchAdminAccounts(0, 100, "INVALID", null))
                .thenThrow(new IllegalArgumentException("Unsupported loyalty tier"));
        ResponseStatusException badTier = assertThrows(
                ResponseStatusException.class,
                () -> controller.exportAccounts("INVALID", null, adminAuth, httpRequest)
        );
        assertEquals(HttpStatus.BAD_REQUEST, badTier.getStatus());
    }

    private Authentication adminAuth(Long userId, String username) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId,
                username,
                username + "@example.com",
                "ACTIVE",
                "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))
        );
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
