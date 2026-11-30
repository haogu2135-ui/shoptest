package com.example.shop.controller;

import com.example.shop.dto.AdminDockerActionResponse;
import com.example.shop.dto.AdminDockerStatusResponse;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminDockerService;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.SecurityAuditLogService;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import javax.servlet.http.HttpServletRequest;

@RestController
@RequestMapping("/admin/docker")
@PreAuthorize("hasRole('ADMIN')")
public class AdminDockerController {
    private final AdminDockerService dockerService;
    private final AdminRoleService adminRoleService;
    private final SecurityAuditLogService auditLogService;

    public AdminDockerController(AdminDockerService dockerService,
                                 AdminRoleService adminRoleService,
                                 SecurityAuditLogService auditLogService) {
        this.dockerService = dockerService;
        this.adminRoleService = adminRoleService;
        this.auditLogService = auditLogService;
    }

    @GetMapping("/containers")
    public AdminDockerStatusResponse containers(Authentication authentication) {
        requirePermission(authentication, AdminRoleService.DOCKER_READ_PERMISSION);
        return dockerService.listContainers();
    }

    @PostMapping("/containers/{container}/{action}")
    public AdminDockerActionResponse action(@PathVariable String container,
                                            @PathVariable String action,
                                            Authentication authentication,
                                            HttpServletRequest request) {
        requirePermission(authentication, AdminRoleService.DOCKER_ACTION_PERMISSION);
        try {
            AdminDockerActionResponse response = dockerService.executeAction(container, action);
            auditLogService.record("DOCKER_" + action.toUpperCase(), response.isSuccess() ? "SUCCESS" : "FAILURE",
                    authentication, "DOCKER_CONTAINER", container, request, response.getMessage(), "action=" + action);
            return response;
        } catch (IllegalArgumentException e) {
            auditLogService.record("DOCKER_ACTION", "FAILURE", authentication, "DOCKER_CONTAINER", container, request,
                    e.getMessage(), "action=" + action);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        }
    }

    private void requirePermission(Authentication authentication, String permission) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        if (!adminRoleService.hasPermission(user.getId(), permission)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Missing Docker management permission");
        }
    }
}
