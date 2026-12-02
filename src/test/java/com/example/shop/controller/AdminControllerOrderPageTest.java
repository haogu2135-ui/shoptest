package com.example.shop.controller;

import com.example.shop.dto.AdminOrderResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.Product;
import com.example.shop.entity.User;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.BrandService;
import com.example.shop.service.CategoryService;
import com.example.shop.service.CouponService;
import com.example.shop.service.InventoryStockLedgerService;
import com.example.shop.service.LogisticsCarrierService;
import com.example.shop.service.NotificationService;
import com.example.shop.service.OrderItemService;
import com.example.shop.service.OrderService;
import com.example.shop.service.OrderTimelineService;
import com.example.shop.service.PetBirthdayCouponService;
import com.example.shop.service.PetGalleryService;
import com.example.shop.service.PaymentService;
import com.example.shop.service.ProductQuestionService;
import com.example.shop.service.ProductService;
import com.example.shop.service.ProductUrlImportService;
import com.example.shop.service.ReviewService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.UserService;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminControllerOrderPageTest {
    private final UserService userService = mock(UserService.class);
    private final OrderService orderService = mock(OrderService.class);
    private final OrderItemService orderItemService = mock(OrderItemService.class);
    private final RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
    private final ProductService productService = mock(ProductService.class);
    private final SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
    private final AdminRoleService adminRoleService = mock(AdminRoleService.class);
    private final AdminController controller = new AdminController(
            userService,
            orderService,
            orderItemService,
            mock(BrandService.class),
            mock(CategoryService.class),
            productService,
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
            runtimeConfig
    );

    @Test
    void orderPageSummaryIncludesMissingTrackingQuickFilter() {
        when(runtimeConfig.getInt("admin.orders.page-max-size", 20)).thenReturn(100);
        when(orderService.countAdminOrders(null, null, null)).thenReturn(2);
        when(orderService.searchAdminOrders(null, null, null, 1, 20)).thenReturn(List.of(new Order()));
        when(orderService.countAdminOrderSummary(null)).thenReturn(Map.of("MISSING_TRACKING", 3L));

        ResponseEntity<Map<String, Object>> response = controller.getOrdersPage(null, null, null, 1, 20);

        assertEquals(200, response.getStatusCodeValue());
        Map<String, Object> body = assertInstanceOf(Map.class, response.getBody());
        assertEquals(body.get("items"), body.get("content"));
        assertEquals(2, body.get("total"));
        assertEquals(2, body.get("totalElements"));
        assertEquals(1, body.get("page"));
        assertEquals(0, body.get("number"));
        assertEquals(20, body.get("size"));
        assertEquals(1, body.get("totalPages"));
        assertEquals(false, body.get("hasNext"));
        Map<?, ?> summary = assertInstanceOf(Map.class, body.get("summary"));
        assertEquals(3L, summary.get("MISSING_TRACKING"));
        verify(orderService, never()).countAdminOrders(null, null, "MISSING_TRACKING");
    }

    @Test
    void dashboardUsesOrderAggregateForRefundingPayments() {
        when(productService.countDashboardProductSummary()).thenReturn(Map.of(
                "totalProducts", 12L,
                "activeProducts", 10L,
                "inactiveProducts", 1L,
                "pendingProducts", 1L,
                "lowStockProducts", 2L
        ));
        when(orderService.getDashboardOrderStats(null, 7, 5)).thenReturn(Map.of(
                "totalOrders", 9L,
                "refundingPayments", 4L
        ));
        when(userService.count()).thenReturn(11L);
        when(orderService.dashboardRevenueStatuses()).thenReturn(List.of("PAID"));
        when(orderItemService.getTopProductsByPaidStatuses(List.of("PAID"), 8)).thenReturn(List.of());
        when(productService.findLowStockProducts(8)).thenReturn(List.of());

        ResponseEntity<Map<String, Object>> response = controller.getDashboard();

        Map<String, Object> body = assertInstanceOf(Map.class, response.getBody());
        assertEquals(200, response.getStatusCodeValue());
        assertEquals(4L, body.get("refundingPayments"));
        assertEquals(12L, body.get("totalProducts"));
        assertEquals(11L, body.get("totalUsers"));
        verify(orderService, never()).countAdminOrderSummary(null);
    }

    @Test
    void getOrderReturnsAdminOrderResponseDtoOrNotFound() {
        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("ORD000000000042");
        order.setStatus("PAID");
        order.setCustomerNote("Leave at front desk");
        when(orderService.getOrderById(42L)).thenReturn(order);
        when(orderService.getOrderById(999L)).thenReturn(null);

        ResponseEntity<AdminOrderResponse> found = controller.getOrder(42L);
        assertEquals(200, found.getStatusCodeValue());
        AdminOrderResponse dto = assertInstanceOf(AdminOrderResponse.class, found.getBody());
        assertEquals(42L, dto.getId());
        assertEquals("ORD000000000042", dto.getOrderNo());
        assertEquals("PAID", dto.getStatus());
        assertEquals("Leave at front desk", dto.getCustomerNote());

        ResponseEntity<AdminOrderResponse> missing = controller.getOrder(999L);
        assertEquals(404, missing.getStatusCodeValue());
    }

    @Test
    void ordersPageAndListBindInvoiceRequestedAndUserIdFilters() {
        when(runtimeConfig.getInt("admin.orders.page-max-size", 20)).thenReturn(100);
        Order order = new Order();
        order.setId(77L);
        order.setUserId(99L);
        order.setInvoiceRequested(true);
        when(orderService.countAdminOrders("PAID", null, null, true, 99L)).thenReturn(1);
        when(orderService.searchAdminOrders("PAID", null, null, true, 99L, 1, 5)).thenReturn(List.of(order));
        when(orderService.countAdminOrderSummary(null)).thenReturn(Map.of());

        ResponseEntity<Map<String, Object>> pageResp = controller.getOrdersPage("PAID", null, null, true, 99L, 1, 5);
        assertEquals(200, pageResp.getStatusCodeValue());
        assertEquals(1, pageResp.getBody().get("total"));

        ResponseEntity<Map<String, Object>> listResp = controller.getAllOrders("PAID", null, null, true, 99L, 1, 5);
        assertEquals(200, listResp.getStatusCodeValue());
        assertEquals(1, listResp.getBody().get("total"));

        ResponseStatusException badUserId = assertThrows(ResponseStatusException.class,
                () -> controller.getOrdersPage(null, null, null, null, 0L, 1, 5));
        assertEquals(400, badUserId.getRawStatusCode());
    }

    @Test
    void orderNotesAndTimelineEnforceOrdersPermissionAndAuditNoteAdditions() {
        OrderTimelineService timelineService = mock(OrderTimelineService.class);
        controller.setOrderTimelineService(timelineService);
        Authentication auth = adminAuth(1L, "ops-admin");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/admin/orders/42/notes");

        when(adminRoleService.hasPermission(1L, "orders")).thenReturn(false);
        assertThrows(ResponseStatusException.class, () -> controller.getOrderTimeline(42L, auth, request));

        when(adminRoleService.hasPermission(1L, "orders")).thenReturn(true);
        when(timelineService.listNotes(42L)).thenReturn(List.of(Map.of("id", 1L, "content", "VIP customer")));
        when(timelineService.addNote(42L, 1L, "ops-admin", "Packed with ice pack"))
                .thenReturn(Map.of("id", 2L, "orderId", 42L, "content", "Packed with ice pack"));
        when(timelineService.getTimeline(42L)).thenReturn(List.of(Map.of("type", "ORDER_CREATED")));

        assertEquals(1, controller.getOrderInternalNotes(42L, auth, request).getBody().size());
        ResponseEntity<?> added = controller.addOrderInternalNote(42L, Map.of("content", "Packed with ice pack"), auth, request);
        assertEquals(200, added.getStatusCodeValue());
        verify(auditLogService).record(eq("ORDER_INTERNAL_NOTE_ADD"), eq("SUCCESS"), eq(auth), eq("ORDER"), eq(42L),
                eq(request), any(), any());
        assertEquals(1, controller.getOrderTimeline(42L, auth, request).getBody().size());
    }

    @Test
    void batchUpdateProductsAndStockLedgerEnforcePermissionsAndAudit() {
        InventoryStockLedgerService ledgerService = mock(InventoryStockLedgerService.class);
        controller.setInventoryStockLedgerService(ledgerService);
        Authentication auth = adminAuth(2L, "merch-admin");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/admin/products/batch-update");

        when(adminRoleService.hasPermission(2L, AdminRoleService.PRODUCTS_WRITE_PERMISSION)).thenReturn(true);
        when(runtimeConfig.getInt("admin.products.batch-update-max-size", 100)).thenReturn(100);
        when(productService.batchUpdateProducts(eq(List.of(1L, 2L)), eq("SET_PRICE"), eq(199.5), eq(100)))
                .thenReturn(Map.of("mode", "SET_PRICE", "updatedCount", 2, "requestedCount", 2, "max", 100));

        ResponseEntity<?> batchResp = controller.batchUpdateProducts(
                Map.of("productIds", List.of(1, 2), "mode", "SET_PRICE", "value", 199.5),
                auth,
                request);
        assertEquals(200, batchResp.getStatusCodeValue());
        verify(auditLogService).record(eq("PRODUCT_BATCH_UPDATE"), eq("SUCCESS"), eq(auth), eq("PRODUCT"), isNull(),
                eq(request), any(), any());

        // Stock ledger allows either inventory or products permission
        when(adminRoleService.hasPermission(2L, "inventory")).thenReturn(true);
        Product product = new Product();
        product.setId(10L);
        when(productService.findById(10L)).thenReturn(Optional.of(product));
        when(ledgerService.getProductLedgerPage(10L, 0, 20))
                .thenReturn(Map.of("items", List.of(), "page", 0, "size", 20, "total", 0L, "totalPages", 0));

        ResponseEntity<?> ledgerResp = controller.getProductStockLedger(10L, 0, 20, auth, request);
        assertEquals(200, ledgerResp.getStatusCodeValue());
        verify(ledgerService).getProductLedgerPage(10L, 0, 20);
    }

    private Authentication adminAuth(Long id, String username) {
        User user = new User();
        user.setId(id);
        user.setUsername(username);
        user.setPassword("secret");
        user.setRole("ADMIN");
        UserDetailsImpl principal = UserDetailsImpl.build(user);
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
