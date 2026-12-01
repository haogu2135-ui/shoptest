package com.example.shop.controller;

import com.example.shop.entity.User;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.BrandService;
import com.example.shop.service.CategoryService;
import com.example.shop.service.CouponService;
import com.example.shop.service.LogisticsCarrierService;
import com.example.shop.service.NotificationService;
import com.example.shop.service.OrderItemService;
import com.example.shop.service.OrderService;
import com.example.shop.service.PaymentService;
import com.example.shop.service.PetBirthdayCouponService;
import com.example.shop.service.PetGalleryService;
import com.example.shop.service.ProductQuestionService;
import com.example.shop.service.ProductService;
import com.example.shop.service.ProductUrlImportService;
import com.example.shop.service.ReviewService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminControllerUserDeleteTest {
    private UserService userService;
    private SecurityAuditLogService auditLogService;
    private AdminRoleService adminRoleService;
    private AdminController controller;
    private Authentication adminAuth;

    @BeforeEach
    void setUp() {
        userService = mock(UserService.class);
        auditLogService = mock(SecurityAuditLogService.class);
        adminRoleService = mock(AdminRoleService.class);
        controller = new AdminController(
                userService,
                mock(OrderService.class),
                mock(OrderItemService.class),
                mock(BrandService.class),
                mock(CategoryService.class),
                mock(ProductService.class),
                mock(ProductQuestionService.class),
                mock(ProductUrlImportService.class),
                mock(ReviewService.class),
                mock(CouponService.class),
                mock(NotificationService.class),
                mock(PetBirthdayCouponService.class),
                mock(PetGalleryService.class),
                mock(PaymentService.class),
                mock(LogisticsCarrierService.class),
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                mock(RuntimeConfigService.class));
        UserDetailsImpl principal = new UserDetailsImpl(
                1L,
                "super_admin",
                "admin@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_SUPER_ADMIN"), new SimpleGrantedAuthority("ROLE_ADMIN")));
        adminAuth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
        when(adminRoleService.hasPermission(1L, AdminRoleService.USERS_DELETE_PERMISSION)).thenReturn(true);
    }

    @Test
    void deleteUserSoftDeletesAndAnonymizesWhenForeignKeyConstraintsExist() {
        User customer = new User();
        customer.setId(42L);
        customer.setUsername("buyer42");
        customer.setEmail("buyer42@example.com");
        customer.setRole("USER");
        customer.setStatus("ACTIVE");
        when(userService.findById(42L)).thenReturn(customer);
        doThrow(new DataIntegrityViolationException("FK_ORDERS_USER")).when(userService).deleteById(42L);
        MockHttpServletRequest request = new MockHttpServletRequest("DELETE", "/admin/users/42");

        ResponseEntity<?> response = controller.deleteUser(42L, adminAuth, request);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        Map<?, ?> body = (Map<?, ?>) response.getBody();
        assertEquals(true, body.get("anonymized"));
        verify(userService).deleteById(42L);
        verify(userService).anonymizeDeletedUser(42L);
        verify(auditLogService).record(
                eq("USER_DELETE"),
                eq("SUCCESS"),
                eq(adminAuth),
                eq("USER"),
                eq(42L),
                eq(request),
                eq("User anonymized and deactivated"),
                contains("mode=anonymized"));
    }

    @Test
    void deleteUserHardDeletesWhenNoForeignKeyReferencesExist() {
        User customer = new User();
        customer.setId(43L);
        customer.setUsername("buyer43");
        customer.setEmail("buyer43@example.com");
        customer.setRole("USER");
        customer.setStatus("ACTIVE");
        when(userService.findById(43L)).thenReturn(customer);
        MockHttpServletRequest request = new MockHttpServletRequest("DELETE", "/admin/users/43");

        ResponseEntity<?> response = controller.deleteUser(43L, adminAuth, request);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        Map<?, ?> body = (Map<?, ?>) response.getBody();
        assertEquals(false, body.get("anonymized"));
        verify(userService).deleteById(43L);
        verify(userService, never()).anonymizeDeletedUser(43L);
    }
}
