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

        // Read-only orders viewer can read notes and timeline (without payment/audit details) but cannot add notes
        when(adminRoleService.hasPermission(1L, "orders")).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_PAYMENT_PERMISSION)).thenReturn(false);
        when(adminRoleService.hasPermission(1L, AdminRoleService.AUDIT_LOGS_PAGE_PERMISSION)).thenReturn(false);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_STATUS_PERMISSION)).thenReturn(false);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(false);
        when(timelineService.listNotes(42L)).thenReturn(List.of(Map.of("id", 1L, "content", "VIP customer")));
        when(timelineService.getTimeline(42L, false, false)).thenReturn(List.of(Map.of("type", "ORDER_CREATED")));

        assertEquals(1, controller.getOrderInternalNotes(42L, auth, request).getBody().size());
        assertEquals(1, controller.getOrderTimeline(42L, auth, request).getBody().size());
        verify(timelineService).getTimeline(42L, false, false);
        ResponseStatusException forbiddenNote = assertThrows(ResponseStatusException.class,
                () -> controller.addOrderInternalNote(42L, Map.of("content", "Unauthorized note"), auth, request));
        assertEquals(403, forbiddenNote.getRawStatusCode());

        // Write permission (orders:status or orders:fulfillment) allows adding notes; payment+audit permissions forwarded to timeline
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_PAYMENT_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.AUDIT_LOGS_PAGE_PERMISSION)).thenReturn(true);
        when(timelineService.addNote(42L, 1L, "ops-admin", "Packed with ice pack"))
                .thenReturn(Map.of("id", 2L, "orderId", 42L, "content", "Packed with ice pack"));
        when(timelineService.getTimeline(42L, true, true)).thenReturn(List.of(Map.of("type", "ORDER_CREATED"), Map.of("type", "PAYMENT")));

        ResponseEntity<?> added = controller.addOrderInternalNote(42L, Map.of("content", "Packed with ice pack"), auth, request);
        assertEquals(200, added.getStatusCodeValue());
        verify(auditLogService).record(eq("ORDER_INTERNAL_NOTE_ADD"), eq("SUCCESS"), eq(auth), eq("ORDER"), eq(42L),
                eq(request), any(), any());
        assertEquals(2, controller.getOrderTimeline(42L, auth, request).getBody().size());
        verify(timelineService).getTimeline(42L, true, true);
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

        // Stock ledger enforces canonical PRODUCTS_PAGE_PERMISSION (not non-existent "inventory")
        when(adminRoleService.hasPermission(2L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(false);
        ResponseStatusException deniedLedger = assertThrows(ResponseStatusException.class,
                () -> controller.getProductStockLedger(10L, 0, 20, auth, request));
        assertEquals(403, deniedLedger.getRawStatusCode());

        when(adminRoleService.hasPermission(2L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);
        Product product = new Product();
        product.setId(10L);
        when(productService.findById(10L)).thenReturn(Optional.of(product));
        when(ledgerService.getProductLedgerPage(10L, 0, 20))
                .thenReturn(Map.of("items", List.of(), "page", 0, "size", 20, "total", 0L, "totalPages", 0));

        ResponseEntity<?> ledgerResp = controller.getProductStockLedger(10L, 0, 20, auth, request);
        assertEquals(200, ledgerResp.getStatusCodeValue());
        verify(ledgerService).getProductLedgerPage(10L, 0, 20);
    }

    @Test
    void emailDeliveriesListAndReplayEnforceAlertsPermissionAndAudit() {
        com.example.shop.service.EmailDeliveryOutboxService outboxService =
                mock(com.example.shop.service.EmailDeliveryOutboxService.class);
        com.example.shop.service.OrderEmailNotificationService emailService =
                mock(com.example.shop.service.OrderEmailNotificationService.class);
        controller.setEmailDeliveryOutboxService(outboxService);
        controller.setOrderEmailNotificationService(emailService);
        Authentication auth = adminAuth(3L, "ops-alerts");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/admin/email-deliveries/11/replay");

        when(adminRoleService.hasPermission(3L, AdminRoleService.ALERTS_PAGE_PERMISSION)).thenReturn(false);
        when(adminRoleService.hasPermission(3L, AdminRoleService.ALERTS_RESOLVE_PERMISSION)).thenReturn(false);
        assertThrows(ResponseStatusException.class,
                () -> controller.listEmailDeliveries("FAILED", "ORDER_STATUS", 0, 20, auth, request));
        assertThrows(ResponseStatusException.class,
                () -> controller.replayEmailDelivery(11L, auth, request));

        when(adminRoleService.hasPermission(3L, AdminRoleService.ALERTS_PAGE_PERMISSION)).thenReturn(true);
        when(outboxService.listDeliveries("FAILED", "ORDER_STATUS", 0, 20))
                .thenReturn(Map.of("items", List.of(), "page", 0, "size", 20, "total", 0L, "totalPages", 0));
        ResponseEntity<Map<String, Object>> listResp =
                controller.listEmailDeliveries("FAILED", "ORDER_STATUS", 0, 20, auth, request);
        assertEquals(200, listResp.getStatusCodeValue());
        verify(outboxService).listDeliveries("FAILED", "ORDER_STATUS", 0, 20);

        // Read-only alerts permission is NOT enough for replay; requires alerts:resolve
        assertThrows(ResponseStatusException.class,
                () -> controller.replayEmailDelivery(11L, auth, request));

        when(adminRoleService.hasPermission(3L, AdminRoleService.ALERTS_RESOLVE_PERMISSION)).thenReturn(true);
        when(outboxService.findById(99L)).thenReturn(Optional.empty());
        assertEquals(404, controller.replayEmailDelivery(99L, auth, request).getStatusCodeValue());

        com.example.shop.entity.EmailDeliveryLog entry = new com.example.shop.entity.EmailDeliveryLog();
        entry.setId(11L);
        entry.setTemplateType("ORDER_STATUS");
        entry.setRecipientEmail("buyer@example.com");
        entry.setSubject("ShopMX - Order shipped");
        entry.setStatus(com.example.shop.entity.EmailDeliveryLog.STATUS_FAILED);
        entry.setAttemptCount(1);

        com.example.shop.entity.EmailDeliveryLog updated = new com.example.shop.entity.EmailDeliveryLog();
        updated.setId(11L);
        updated.setTemplateType("ORDER_STATUS");
        updated.setRecipientEmail("buyer@example.com");
        updated.setSubject("ShopMX - Order shipped");
        updated.setStatus(com.example.shop.entity.EmailDeliveryLog.STATUS_SENT);
        updated.setAttemptCount(2);

        when(outboxService.findById(11L)).thenReturn(Optional.of(entry));
        when(outboxService.claimForManualReplay(11L)).thenReturn(true);
        when(emailService.replayEmailDelivery(entry))
                .thenReturn(com.example.shop.service.OrderEmailNotificationService.EmailReplayResult.ok());
        when(outboxService.markReplayed(11L, true, null)).thenReturn(updated);
        when(outboxService.toDeliveryItem(updated)).thenReturn(Map.of(
                "id", 11L, "status", "SENT", "attemptCount", 2));

        ResponseEntity<?> replayResp = controller.replayEmailDelivery(11L, auth, request);
        assertEquals(200, replayResp.getStatusCodeValue());
        Map<?, ?> body = assertInstanceOf(Map.class, replayResp.getBody());
        assertEquals(Boolean.TRUE, body.get("replayed"));
        assertEquals("SENT", body.get("status"));
        verify(auditLogService).record(eq("EMAIL_DELIVERY_REPLAY"), eq("SUCCESS"), eq(auth),
                eq("EMAIL_DELIVERY"), eq(11L), eq(request), any(), any());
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
