package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.entity.SiteAnnouncement;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SiteAnnouncementService;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.Test;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class SiteAnnouncementControllerTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/controller/SiteAnnouncementController.java");

    @Test
    void siteAnnouncementControllerKeepsPublicActiveAndAdminAuditContracts() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("@GetMapping(\"/announcements/active\")"));
        assertTrue(source.contains("announcementService.findActive(limit)"));
        assertTrue(source.contains("@GetMapping(\"/admin/announcements\")"));
        assertTrue(source.contains("announcementService.findAdminPage(page, size, status, keyword)"));
        assertTrue(source.contains("@GetMapping(\"/admin/announcements/summary\")"));
        assertTrue(source.contains("AdminRoleService.ANNOUNCEMENTS_WRITE_PERMISSION"));
        assertTrue(source.contains("AdminRoleService.ANNOUNCEMENTS_DELETE_PERMISSION"));
        assertTrue(source.contains("announcement.setId(null);"));
        assertTrue(source.contains("auditLogService.record(\"ANNOUNCEMENT_CREATE\", \"SUCCESS\""));
        assertTrue(source.contains("auditLogService.record(\"ANNOUNCEMENT_UPDATE\", \"SUCCESS\""));
        assertTrue(source.contains("auditLogService.record(\"ANNOUNCEMENT_DELETE\", \"SUCCESS\""));
    }

    @Test
    void updateAndDeleteReturn404JsonErrorWhenAnnouncementMissing() throws Exception {
        SiteAnnouncementService service = mock(SiteAnnouncementService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ANNOUNCEMENTS_WRITE_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ANNOUNCEMENTS_DELETE_PERMISSION)).thenReturn(true);
        when(service.update(eq(99L), any(SiteAnnouncement.class)))
                .thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND, "Announcement not found"));
        doThrow(new ResponseStatusException(HttpStatus.NOT_FOUND, "Announcement not found"))
                .when(service).deleteById(99L);
        doThrow(new EmptyResultDataAccessException(1))
                .when(service).deleteById(100L);

        SiteAnnouncementController controller = new SiteAnnouncementController(service, auditLogService, adminRoleService);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();

        mockMvc.perform(put("/admin/announcements/99")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Spring Deal\",\"content\":\"Free treats on orders over 500\",\"status\":\"ACTIVE\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("Announcement not found"));

        mockMvc.perform(delete("/admin/announcements/99")
                        .principal(adminAuth()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("Announcement not found"));

        mockMvc.perform(delete("/admin/announcements/100")
                        .principal(adminAuth()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("Announcement not found"));
    }

    private Authentication adminAuth() {
        UserDetailsImpl admin = new UserDetailsImpl(
                1L, "admin", "admin@example.com", "ACTIVE", "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        return new UsernamePasswordAuthenticationToken(admin, null, admin.getAuthorities());
    }
}
