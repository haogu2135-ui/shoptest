package com.example.shop.controller;

import com.example.shop.entity.Order;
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
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminControllerReturnRejectTest {
    private OrderService orderService;
    private AdminRoleService adminRoleService;
    private AdminController controller;
    private Authentication adminAuth;

    @BeforeEach
    void setUp() {
        orderService = mock(OrderService.class);
        adminRoleService = mock(AdminRoleService.class);
        controller = new AdminController(
                mock(UserService.class),
                orderService,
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
                mock(SecurityAuditLogService.class),
                adminRoleService,
                mock(PaymentRepository.class),
                mock(RuntimeConfigService.class));
        UserDetailsImpl principal = new UserDetailsImpl(
                1L,
                "cs_admin",
                "cs@example.com",
                "ACTIVE",
                "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        adminAuth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);
    }

    @Test
    void updateOrderStatusForwardsRejectionReasonWhenRejectingReturn() {
        Order order = new Order();
        order.setId(88L);
        order.setOrderNo("SO202612010088");
        order.setStatus("RETURN_REQUESTED");
        when(orderService.getOrderById(88L)).thenReturn(order);
        when(orderService.rejectReturn(88L, "Item opened and used")).thenReturn(true);

        ResponseEntity<?> response = controller.updateOrderStatus(
                88L,
                Map.of("status", "COMPLETED", "rejectionReason", "Item opened and used"),
                adminAuth,
                new MockHttpServletRequest("PUT", "/admin/orders/88/status"));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        verify(orderService).rejectReturn(88L, "Item opened and used");
    }

    @Test
    void updateOrderStatusFallsBackToReasonFieldWhenRejectingReturn() {
        Order order = new Order();
        order.setId(89L);
        order.setOrderNo("SO202612010089");
        order.setStatus("RETURN_REQUESTED");
        when(orderService.getOrderById(89L)).thenReturn(order);
        when(orderService.rejectReturn(89L, "Outside return window")).thenReturn(true);

        ResponseEntity<?> response = controller.updateOrderStatus(
                89L,
                Map.of("status", "COMPLETED", "reason", "Outside return window"),
                adminAuth,
                new MockHttpServletRequest("PUT", "/admin/orders/89/status"));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        verify(orderService).rejectReturn(89L, "Outside return window");
    }
}
