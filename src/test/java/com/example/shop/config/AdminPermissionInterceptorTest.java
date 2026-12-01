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
}
