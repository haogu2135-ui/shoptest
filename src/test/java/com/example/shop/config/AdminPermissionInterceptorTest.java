package com.example.shop.config;

import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

import javax.servlet.DispatcherType;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AdminPermissionInterceptorTest {

    private final AdminRoleService adminRoleService = mock(AdminRoleService.class);
    private final AdminPermissionInterceptor interceptor = new AdminPermissionInterceptor(adminRoleService);

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void asyncDispatchSkipsReAuthenticationForStreamingExports() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/admin/orders/export");
        request.setServletPath("/admin/orders/export");
        request.setDispatcherType(DispatcherType.ASYNC);
        MockHttpServletResponse response = new MockHttpServletResponse();

        boolean allowed = interceptor.preHandle(request, response, new Object());

        assertTrue(allowed);
        verifyNoInteractions(adminRoleService);
    }

    @Test
    void requestDispatchStillRequiresAuthenticationOnAdminEndpoints() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/admin/orders/export");
        request.setServletPath("/admin/orders/export");
        request.setDispatcherType(DispatcherType.REQUEST);
        MockHttpServletResponse response = new MockHttpServletResponse();

        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(request, response, new Object()));

        assertEquals(HttpStatus.UNAUTHORIZED, exception.getStatus());
    }

    @Test
    void requestDispatchAllowsReadOnlyLogisticsCarriersForOrderFulfillmentAndBlocksWrites() {
        UserDetailsImpl csUser = new UserDetailsImpl(
                15L,
                "cs_agent",
                "cs@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(csUser, null, csUser.getAuthorities()));
        when(adminRoleService.canAccess(15L, "/admin/logistics-carriers")).thenReturn(false);
        when(adminRoleService.hasPermission(15L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);

        MockHttpServletRequest getRequest = new MockHttpServletRequest("GET", "/admin/logistics-carriers");
        getRequest.setServletPath("/admin/logistics-carriers");
        assertTrue(interceptor.preHandle(getRequest, new MockHttpServletResponse(), new Object()));

        MockHttpServletRequest postRequest = new MockHttpServletRequest("POST", "/admin/logistics-carriers");
        postRequest.setServletPath("/admin/logistics-carriers");
        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(postRequest, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, exception.getStatus());
    }

    @Test
    void paymentWebhookEvidenceRequiresOrderPaymentPermission() {
        UserDetailsImpl csUser = new UserDetailsImpl(
                16L,
                "cs_agent",
                "cs@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(csUser, null, csUser.getAuthorities()));
        when(adminRoleService.hasPermission(16L, AdminRoleService.ORDER_PAYMENT_PERMISSION)).thenReturn(false);

        for (String path : List.of("/payments/webhook-evidence", "/payment/webhook-evidence")) {
            MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
            request.setServletPath(path);
            ResponseStatusException forbidden = assertThrows(
                    ResponseStatusException.class,
                    () -> interceptor.preHandle(request, new MockHttpServletResponse(), new Object()));
            assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());
        }

        when(adminRoleService.hasPermission(16L, AdminRoleService.ORDER_PAYMENT_PERMISSION)).thenReturn(true);
        for (String path : List.of("/payments/webhook-evidence", "/payment/webhook-evidence")) {
            MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
            request.setServletPath(path);
            assertTrue(interceptor.preHandle(request, new MockHttpServletResponse(), new Object()));
        }
    }

    @Test
    void webMvcConfigRegistersPaymentWebhookEvidencePathsWithAdminPermissionInterceptor() throws Exception {
        String source = java.nio.file.Files.readString(
                java.nio.file.Path.of("src/main/java/com/example/shop/config/WebMvcConfig.java"));
        assertTrue(source.contains("\"/payment/webhook-evidence\""));
        assertTrue(source.contains("\"/payments/webhook-evidence\""));
    }

    @Test
    void readOnlyPickerEndpointsAllowScopedMarketingAndLoyaltyRolesWhileBlockingWrites() {
        UserDetailsImpl marketingUser = new UserDetailsImpl(
                21L,
                "promo_ops",
                "promo@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(marketingUser, null, marketingUser.getAuthorities()));

        when(adminRoleService.canAccess(21L, "/admin/products")).thenReturn(false);
        when(adminRoleService.canAccess(21L, "/admin/products/categories/options")).thenReturn(false);
        when(adminRoleService.canAccess(21L, "/admin/users")).thenReturn(false);
        when(adminRoleService.hasPermission(21L, "coupons")).thenReturn(true);

        MockHttpServletRequest getProducts = new MockHttpServletRequest("GET", "/admin/products");
        getProducts.setServletPath("/admin/products");
        assertTrue(interceptor.preHandle(getProducts, new MockHttpServletResponse(), new Object()));

        MockHttpServletRequest getCategoryOptions = new MockHttpServletRequest("GET", "/admin/products/categories/options");
        getCategoryOptions.setServletPath("/admin/products/categories/options");
        assertTrue(interceptor.preHandle(getCategoryOptions, new MockHttpServletResponse(), new Object()));

        MockHttpServletRequest getUsers = new MockHttpServletRequest("GET", "/admin/users");
        getUsers.setServletPath("/admin/users");
        assertTrue(interceptor.preHandle(getUsers, new MockHttpServletResponse(), new Object()));

        MockHttpServletRequest postProducts = new MockHttpServletRequest("POST", "/admin/products");
        postProducts.setServletPath("/admin/products");
        ResponseStatusException blockedProductWrite = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(postProducts, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, blockedProductWrite.getStatus());

        MockHttpServletRequest deleteUser = new MockHttpServletRequest("DELETE", "/admin/users/9");
        deleteUser.setServletPath("/admin/users/9");
        ResponseStatusException blockedUserDelete = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(deleteUser, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, blockedUserDelete.getStatus());
    }

    @Test
    void userLoyaltyReadAllowsUsersOrLoyaltyAndAdjustRequiresLoyaltyAdjustPermission() {
        UserDetailsImpl opsUser = new UserDetailsImpl(
                22L,
                "user_ops",
                "ops@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(opsUser, null, opsUser.getAuthorities()));

        when(adminRoleService.hasPermission(22L, "users")).thenReturn(true);
        when(adminRoleService.hasPermission(22L, AdminRoleService.LOYALTY_PAGE_PERMISSION)).thenReturn(false);
        when(adminRoleService.hasPermission(22L, AdminRoleService.LOYALTY_ADJUST_PERMISSION)).thenReturn(false);

        MockHttpServletRequest getLoyalty = new MockHttpServletRequest("GET", "/admin/users/42/loyalty");
        getLoyalty.setServletPath("/admin/users/42/loyalty");
        assertTrue(interceptor.preHandle(getLoyalty, new MockHttpServletResponse(), new Object()));

        MockHttpServletRequest adjustLoyalty = new MockHttpServletRequest("POST", "/admin/users/42/loyalty/adjust");
        adjustLoyalty.setServletPath("/admin/users/42/loyalty/adjust");
        ResponseStatusException forbiddenAdjust = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(adjustLoyalty, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenAdjust.getStatus());

        when(adminRoleService.hasPermission(22L, AdminRoleService.LOYALTY_ADJUST_PERMISSION)).thenReturn(true);
        assertTrue(interceptor.preHandle(adjustLoyalty, new MockHttpServletResponse(), new Object()));
    }

    @Test
    void trailingSlashesCannotBypassWebhookEvidenceOrLoyaltyAdjustPermissions() {
        UserDetailsImpl csUser = new UserDetailsImpl(
                25L,
                "cs_agent",
                "cs@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(csUser, null, csUser.getAuthorities()));
        when(adminRoleService.hasPermission(25L, AdminRoleService.ORDER_PAYMENT_PERMISSION)).thenReturn(false);
        when(adminRoleService.hasPermission(25L, AdminRoleService.LOYALTY_ADJUST_PERMISSION)).thenReturn(false);

        for (String path : List.of(
                "/payments/webhook-evidence/",
                "/payments/webhook-evidence///",
                "/payment/webhook-evidence/")) {
            MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
            request.setServletPath(path);
            ResponseStatusException forbidden = assertThrows(
                    ResponseStatusException.class,
                    () -> interceptor.preHandle(request, new MockHttpServletResponse(), new Object()));
            assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());
        }

        MockHttpServletRequest adjustTrailingSlash = new MockHttpServletRequest("POST", "/admin/users/42/loyalty/adjust/");
        adjustTrailingSlash.setServletPath("/admin/users/42/loyalty/adjust/");
        ResponseStatusException forbiddenAdjust = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(adjustTrailingSlash, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenAdjust.getStatus());

        when(adminRoleService.hasPermission(25L, AdminRoleService.ORDER_PAYMENT_PERMISSION)).thenReturn(true);
        MockHttpServletRequest allowedWebhookEvidence = new MockHttpServletRequest("GET", "/payments/webhook-evidence/");
        allowedWebhookEvidence.setServletPath("/payments/webhook-evidence/");
        assertTrue(interceptor.preHandle(allowedWebhookEvidence, new MockHttpServletResponse(), new Object()));

        MockHttpServletRequest rootGet = new MockHttpServletRequest("GET", "/");
        rootGet.setServletPath("/");
        assertTrue(interceptor.preHandle(rootGet, new MockHttpServletResponse(), new Object()));
    }

    @Test
    void readOnlyLoyaltySummaryAllowsUsersOrLoyaltyAndRejectsUnauthorizedOrMutations() {
        UserDetailsImpl userOps = new UserDetailsImpl(
                26L,
                "user_ops",
                "user-ops@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(userOps, null, userOps.getAuthorities()));

        when(adminRoleService.hasPermission(26L, "users")).thenReturn(true);
        when(adminRoleService.hasPermission(26L, AdminRoleService.LOYALTY_PAGE_PERMISSION)).thenReturn(false);
        when(adminRoleService.canAccess(26L, "/admin/loyalty/summary")).thenReturn(false);

        for (String path : List.of("/admin/loyalty/summary", "/admin/loyalty/summary/")) {
            MockHttpServletRequest getSummary = new MockHttpServletRequest("GET", path);
            getSummary.setServletPath(path);
            assertTrue(interceptor.preHandle(getSummary, new MockHttpServletResponse(), new Object()));
        }

        MockHttpServletRequest postSummary = new MockHttpServletRequest("POST", "/admin/loyalty/summary");
        postSummary.setServletPath("/admin/loyalty/summary");
        ResponseStatusException blockedPost = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(postSummary, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, blockedPost.getStatus());

        when(adminRoleService.hasPermission(26L, "users")).thenReturn(false);
        when(adminRoleService.hasPermission(26L, AdminRoleService.LOYALTY_PAGE_PERMISSION)).thenReturn(true);
        MockHttpServletRequest loyaltyRoleGet = new MockHttpServletRequest("GET", "/admin/loyalty/summary");
        loyaltyRoleGet.setServletPath("/admin/loyalty/summary");
        assertTrue(interceptor.preHandle(loyaltyRoleGet, new MockHttpServletResponse(), new Object()));

        when(adminRoleService.hasPermission(26L, AdminRoleService.LOYALTY_PAGE_PERMISSION)).thenReturn(false);
        MockHttpServletRequest unauthorizedGet = new MockHttpServletRequest("GET", "/admin/loyalty/summary");
        unauthorizedGet.setServletPath("/admin/loyalty/summary");
        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(unauthorizedGet, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());
    }

    @Test
    void supportRoleCanReadCustomer360UserLoyaltyWithoutGlobalLoyaltyOrAdjustAccess() {
        UserDetailsImpl csAgent = new UserDetailsImpl(
                29L,
                "support_agent",
                "support@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(csAgent, null, csAgent.getAuthorities()));

        when(adminRoleService.hasPermission(29L, "support")).thenReturn(true);
        when(adminRoleService.hasPermission(29L, "users")).thenReturn(false);
        when(adminRoleService.hasPermission(29L, AdminRoleService.LOYALTY_PAGE_PERMISSION)).thenReturn(false);
        when(adminRoleService.hasPermission(29L, AdminRoleService.LOYALTY_ADJUST_PERMISSION)).thenReturn(false);
        when(adminRoleService.canAccess(29L, "/admin/users/42/loyalty")).thenReturn(false);
        when(adminRoleService.canAccess(29L, "/admin/loyalty/summary")).thenReturn(false);
        when(adminRoleService.canAccess(29L, "/admin/loyalty/accounts/export")).thenReturn(false);

        MockHttpServletRequest getCustomerLoyalty = new MockHttpServletRequest("GET", "/admin/users/42/loyalty");
        getCustomerLoyalty.setServletPath("/admin/users/42/loyalty");
        assertTrue(interceptor.preHandle(getCustomerLoyalty, new MockHttpServletResponse(), new Object()));

        MockHttpServletRequest getCustomerLedger = new MockHttpServletRequest("GET", "/admin/users/42/loyalty/ledger");
        getCustomerLedger.setServletPath("/admin/users/42/loyalty/ledger");
        assertTrue(interceptor.preHandle(getCustomerLedger, new MockHttpServletResponse(), new Object()));

        MockHttpServletRequest getSummary = new MockHttpServletRequest("GET", "/admin/loyalty/summary");
        getSummary.setServletPath("/admin/loyalty/summary");
        ResponseStatusException forbiddenSummary = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(getSummary, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenSummary.getStatus());

        MockHttpServletRequest adjustLoyalty = new MockHttpServletRequest("POST", "/admin/users/42/loyalty/adjust");
        adjustLoyalty.setServletPath("/admin/users/42/loyalty/adjust");
        ResponseStatusException forbiddenAdjust = assertThrows(
                ResponseStatusException.class,
                () -> interceptor.preHandle(adjustLoyalty, new MockHttpServletResponse(), new Object()));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenAdjust.getStatus());
    }
}
