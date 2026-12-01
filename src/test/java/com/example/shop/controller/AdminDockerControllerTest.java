package com.example.shop.controller;

import com.example.shop.dto.AdminDockerActionResponse;
import com.example.shop.dto.AdminDockerStatusResponse;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminDockerService;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.SecurityAuditLogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AdminDockerControllerTest {
    private AdminDockerService dockerService;
    private AdminRoleService adminRoleService;
    private SecurityAuditLogService auditLogService;
    private AdminDockerController controller;
    private Authentication adminAuth;

    @BeforeEach
    void setUp() {
        dockerService = mock(AdminDockerService.class);
        adminRoleService = mock(AdminRoleService.class);
        auditLogService = mock(SecurityAuditLogService.class);
        controller = new AdminDockerController(dockerService, adminRoleService, auditLogService);
        UserDetailsImpl principal = new UserDetailsImpl(
                10L,
                "ops_admin",
                "ops@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        adminAuth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }

    @Test
    void containersRequiresDockerReadPermission() {
        when(adminRoleService.hasPermission(10L, AdminRoleService.DOCKER_READ_PERMISSION)).thenReturn(false);

        ResponseStatusException error = assertThrows(
                ResponseStatusException.class,
                () -> controller.containers(adminAuth));

        assertEquals(HttpStatus.FORBIDDEN, error.getStatus());
        verifyNoInteractions(dockerService);
    }

    @Test
    void containersDelegatesWhenPermitted() {
        AdminDockerStatusResponse expected = new AdminDockerStatusResponse();
        expected.setAvailable(true);
        when(adminRoleService.hasPermission(10L, AdminRoleService.DOCKER_READ_PERMISSION)).thenReturn(true);
        when(dockerService.listContainers()).thenReturn(expected);

        AdminDockerStatusResponse actual = controller.containers(adminAuth);

        assertSame(expected, actual);
        verify(dockerService).listContainers();
    }

    @Test
    void actionRequiresDockerActionPermission() {
        when(adminRoleService.hasPermission(10L, AdminRoleService.DOCKER_ACTION_PERMISSION)).thenReturn(false);
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/admin/docker/containers/shop-api/restart");

        ResponseStatusException error = assertThrows(
                ResponseStatusException.class,
                () -> controller.action("shop-api", "restart", adminAuth, request));

        assertEquals(HttpStatus.FORBIDDEN, error.getStatus());
        verifyNoInteractions(dockerService);
    }

    @Test
    void actionRecordsAuditLogOnSuccessAndMapsInvalidInputToBadRequest() {
        when(adminRoleService.hasPermission(10L, AdminRoleService.DOCKER_ACTION_PERMISSION)).thenReturn(true);
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/admin/docker/containers/shop-api/restart");

        AdminDockerActionResponse successResponse = new AdminDockerActionResponse();
        successResponse.setSuccess(true);
        successResponse.setContainer("shop-api");
        successResponse.setAction("restart");
        successResponse.setMessage("Docker action completed");
        when(dockerService.executeAction("shop-api", "restart")).thenReturn(successResponse);

        AdminDockerActionResponse actual = controller.action("shop-api", "restart", adminAuth, request);

        assertSame(successResponse, actual);
        verify(auditLogService).record("DOCKER_RESTART", "SUCCESS", adminAuth, "DOCKER_CONTAINER", "shop-api",
                request, "Docker action completed", "action=restart");

        when(dockerService.executeAction("bad!", "rm")).thenThrow(new IllegalArgumentException("Invalid container name"));
        ResponseStatusException badRequest = assertThrows(
                ResponseStatusException.class,
                () -> controller.action("bad!", "rm", adminAuth, request));

        assertEquals(HttpStatus.BAD_REQUEST, badRequest.getStatus());
        verify(auditLogService).record("DOCKER_ACTION", "FAILURE", adminAuth, "DOCKER_CONTAINER", "bad!",
                request, "Invalid container name", "action=rm");
    }
}
