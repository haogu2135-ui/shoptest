package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.entity.Category;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.CategoryService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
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

class CategoryControllerTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/controller/CategoryController.java");

    @Test
    void categoryControllerKeepsPublicTreeAndAdminAuditContracts() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("@RequestMapping(\"/categories\")"));
        assertTrue(source.contains("categoryService.findByParentId(parentId)"));
        assertTrue(source.contains("categoryService.findByLevel(level)"));
        assertTrue(source.contains("categoryService.findTopLevel()"));
        assertTrue(source.contains("findByIdWithProductCount(id)"));
        assertTrue(source.contains("CategoryPublicResponse::from"));
        assertTrue(source.contains("AdminRoleService.CATEGORIES_WRITE_PERMISSION"));
        assertTrue(source.contains("AdminRoleService.CATEGORIES_DELETE_PERMISSION"));
        assertTrue(source.contains("auditLogService.record(\"CATEGORY_CREATE\", \"SUCCESS\""));
        assertTrue(source.contains("auditLogService.record(\"CATEGORY_UPDATE\", \"SUCCESS\""));
        assertTrue(source.contains("auditLogService.record(\"CATEGORY_DELETE\", \"SUCCESS\""));
    }

    @Test
    void createStripsClientSuppliedIdBeforeSaving() throws Exception {
        CategoryService categoryService = mock(CategoryService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.CATEGORIES_WRITE_PERMISSION)).thenReturn(true);
        Category saved = new Category();
        saved.setId(77L);
        saved.setName("Treats");
        when(categoryService.save(any(Category.class))).thenReturn(saved);

        MockMvc mockMvc = standaloneMockMvc(categoryService, auditLogService, adminRoleService);
        mockMvc.perform(post("/categories")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"id\":999,\"name\":\"Treats\",\"level\":1}"))
                .andExpect(status().isOk());

        ArgumentCaptor<Category> captor = ArgumentCaptor.forClass(Category.class);
        verify(categoryService).save(captor.capture());
        assertNull(captor.getValue().getId());
    }

    @Test
    void createAndUpdateValidateCategoryConstraints() throws Exception {
        CategoryService categoryService = mock(CategoryService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.CATEGORIES_WRITE_PERMISSION)).thenReturn(true);

        MockMvc mockMvc = standaloneMockMvc(categoryService, auditLogService, adminRoleService);
        mockMvc.perform(post("/categories")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"   \",\"level\":1}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(put("/categories/5")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"   \",\"level\":1}"))
                .andExpect(status().isBadRequest());

        verify(categoryService, never()).save(any());
    }

    private MockMvc standaloneMockMvc(CategoryService categoryService,
                                      SecurityAuditLogService auditLogService,
                                      AdminRoleService adminRoleService) {
        CategoryController controller = new CategoryController();
        ReflectionTestUtils.setField(controller, "categoryService", categoryService);
        ReflectionTestUtils.setField(controller, "auditLogService", auditLogService);
        ReflectionTestUtils.setField(controller, "adminRoleService", adminRoleService);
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
