package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.entity.Brand;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.BrandService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class BrandControllerTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/controller/BrandController.java");

    @Test
    void brandControllerKeepsPublicLimitAndAdminAuditContracts() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("@RequestMapping(\"/brands\")"));
        assertTrue(source.contains("private static final int DEFAULT_PUBLIC_BRAND_LIMIT = 120;"));
        assertTrue(source.contains("private static final int HARD_PUBLIC_BRAND_LIMIT = 500;"));
        assertTrue(source.contains("brandService.findAll(true, publicBrandLimit())"));
        assertTrue(source.contains("Math.max(1, Math.min(configured, HARD_PUBLIC_BRAND_LIMIT))"));
        assertTrue(source.contains("AdminRoleService.BRANDS_WRITE_PERMISSION"));
        assertTrue(source.contains("AdminRoleService.BRANDS_DELETE_PERMISSION"));
        assertTrue(source.contains("auditLogService.record(\"BRAND_CREATE\", \"SUCCESS\""));
        assertTrue(source.contains("auditLogService.record(\"BRAND_UPDATE\", \"SUCCESS\""));
        assertTrue(source.contains("auditLogService.record(\"BRAND_DELETE\", \"SUCCESS\""));
        assertTrue(source.contains("throw new ResponseStatusException(HttpStatus.FORBIDDEN, \"Missing admin action permission\")"));
    }

    @Test
    void createStripsClientSuppliedIdBeforeSaving() throws Exception {
        BrandService brandService = mock(BrandService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.BRANDS_WRITE_PERMISSION)).thenReturn(true);
        Brand saved = new Brand();
        saved.setId(88L);
        saved.setName("Paws");
        when(brandService.save(any(Brand.class))).thenReturn(saved);

        MockMvc mockMvc = standaloneMockMvc(brandService, auditLogService, adminRoleService, runtimeConfig);
        mockMvc.perform(post("/brands")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"id\":999,\"name\":\"Paws\",\"status\":\"ACTIVE\"}"))
                .andExpect(status().isOk());

        ArgumentCaptor<Brand> captor = ArgumentCaptor.forClass(Brand.class);
        verify(brandService).save(captor.capture());
        assertNull(captor.getValue().getId());
    }

    @Test
    void createAndUpdateValidateBrandConstraints() throws Exception {
        BrandService brandService = mock(BrandService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.BRANDS_WRITE_PERMISSION)).thenReturn(true);

        MockMvc mockMvc = standaloneMockMvc(brandService, auditLogService, adminRoleService, runtimeConfig);
        mockMvc.perform(post("/brands")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"   \",\"status\":\"ACTIVE\"}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(put("/brands/5")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"   \",\"status\":\"ACTIVE\"}"))
                .andExpect(status().isBadRequest());

        verify(brandService, never()).save(any());
    }

    private MockMvc standaloneMockMvc(BrandService brandService,
                                      SecurityAuditLogService auditLogService,
                                      AdminRoleService adminRoleService,
                                      RuntimeConfigService runtimeConfig) {
        BrandController controller = new BrandController(brandService, auditLogService, adminRoleService, runtimeConfig);
        return MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();
    }

    private Authentication adminAuth() {
        UserDetailsImpl admin = new UserDetailsImpl(
                1L, "admin", "admin@example.com", "ACTIVE", "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        return new UsernamePasswordAuthenticationToken(admin, null, admin.getAuthorities());
    }
}
