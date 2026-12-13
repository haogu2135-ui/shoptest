package com.example.shop.controller;

import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminAnalyticsService;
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
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminControllerDashboardAndRefundTest {
    private UserService userService;
    private OrderService orderService;
    private OrderItemService orderItemService;
    private ProductService productService;
    private SecurityAuditLogService auditLogService;
    private AdminRoleService adminRoleService;
    private AdminAnalyticsService adminAnalyticsService;
    private AdminController controller;
    private Authentication adminAuth;

    @BeforeEach
    void setUp() {
        userService = mock(UserService.class);
        orderService = mock(OrderService.class);
        orderItemService = mock(OrderItemService.class);
        productService = mock(ProductService.class);
        auditLogService = mock(SecurityAuditLogService.class);
        adminRoleService = mock(AdminRoleService.class);
        adminAnalyticsService = mock(AdminAnalyticsService.class);
        controller = new AdminController(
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
                mock(RuntimeConfigService.class));
        ReflectionTestUtils.setField(controller, "adminAnalyticsService", adminAnalyticsService);

        UserDetailsImpl principal = new UserDetailsImpl(
                1L, "admin", "admin@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_SUPER_ADMIN"), new SimpleGrantedAuthority("ROLE_ADMIN")));
        adminAuth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_REFUND_PERMISSION)).thenReturn(true);
    }

    @Test
    void dashboardSupportsCustomDateRangeAndMergesAnalyticsDepthFields() {
        AdminAnalyticsService.DateRange range = new AdminAnalyticsService.DateRange(
                LocalDate.of(2026, 5, 1), LocalDate.of(2026, 6, 15), 46);
        when(adminAnalyticsService.resolveDateRange(null, "2026-05-01", "2026-06-15")).thenReturn(range);
        when(productService.countDashboardProductSummary()).thenReturn(Map.of("totalProducts", 12L));
        when(orderService.getDashboardOrderStats(null, 31, 5)).thenReturn(new LinkedHashMap<>(Map.of("totalOrders", 25L)));
        when(orderService.dashboardRevenueStatuses()).thenReturn(List.of("COMPLETED"));
        when(orderItemService.getTopProductsByPaidStatuses(List.of("COMPLETED"), 8)).thenReturn(List.of());
        when(productService.findLowStockProducts(8)).thenReturn(List.of());
        when(userService.count()).thenReturn(99L);

        Map<String, Object> analytics = new LinkedHashMap<>();
        analytics.put("dateRange", range.toMap());
        analytics.put("periodComparison", Map.of("current", Map.of("paidOrders", 10L)));
        analytics.put("categoryRevenueBreakdown", List.of(Map.of("categoryName", "Treats")));
        analytics.put("brandRevenueBreakdown", List.of(Map.of("brand", "PawPure")));
        analytics.put("repeatBuyerStats", Map.of("uniqueBuyers", 8L, "repeatBuyers", 3L, "repeatBuyerRate", new BigDecimal("37.50")));
        analytics.put("orderFunnel", Map.of("created", 15L, "paid", 10L, "shipped", 8L, "completed", 6L, "cancelled", 2L, "refunded", 1L, "avgHoursToShip", new BigDecimal("11.50")));
        analytics.put("couponRoi", List.of(Map.of("couponId", 4L, "name", "Welcome 10%", "code", "WELCOME10", "claimed", 20L, "redeemed", 8L)));
        analytics.put("topStockAlertDemand", List.of(Map.of("productId", 18L, "productName", "Salmon Treats", "stock", 0L, "activeAlerts", 14L)));
        analytics.put("abandonedCartInsights", Map.of(
                "staleHours", 24,
                "abandonedCartCount", 5L,
                "abandonedItemCount", 12L,
                "abandonedValue", new BigDecimal("1490.00"),
                "topProducts", List.of(Map.of("productId", 18L, "productName", "Salmon Treats", "cartUsers", 3L))
        ));
        analytics.put("salesTrend", List.of(Map.of("date", "2026-05-01", "orders", 2L)));
        when(adminAnalyticsService.buildDashboardAnalytics(range)).thenReturn(analytics);

        ResponseEntity<Map<String, Object>> response = controller.getDashboard(null, "2026-05-01", "2026-06-15");

        assertEquals(HttpStatus.OK, response.getStatusCode());
        Map<String, Object> body = response.getBody();
        assertEquals(46, body.get("days"));
        assertEquals(range.toMap(), body.get("dateRange"));
        assertEquals(analytics.get("periodComparison"), body.get("periodComparison"));
        assertEquals(analytics.get("categoryRevenueBreakdown"), body.get("categoryRevenueBreakdown"));
        assertEquals(analytics.get("brandRevenueBreakdown"), body.get("brandRevenueBreakdown"));
        assertEquals(analytics.get("repeatBuyerStats"), body.get("repeatBuyerStats"));
        assertEquals(analytics.get("orderFunnel"), body.get("orderFunnel"));
        assertEquals(analytics.get("couponRoi"), body.get("couponRoi"));
        assertEquals(analytics.get("topStockAlertDemand"), body.get("topStockAlertDemand"));
        assertEquals(analytics.get("abandonedCartInsights"), body.get("abandonedCartInsights"));
        assertEquals(analytics.get("salesTrend"), body.get("salesTrend"));
    }

    @Test
    void abandonedCartsEndpointDelegatesToAnalyticsService() {
        Map<String, Object> expected = Map.of(
                "staleHours", 48,
                "abandonedCartCount", 4L,
                "abandonedItemCount", 9L,
                "abandonedValue", new BigDecimal("980.00"),
                "topProducts", List.of()
        );
        when(adminAnalyticsService.getAbandonedCartInsights(48, 15)).thenReturn(expected);

        ResponseEntity<Map<String, Object>> response = controller.getAbandonedCartInsights(48, 15);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(expected, response.getBody());
        verify(adminAnalyticsService).getAbandonedCartInsights(48, 15);
    }

    @Test
    void dashboardRejectsInvalidDateRangeWithBadRequest() {
        when(adminAnalyticsService.resolveDateRange(null, "2026-06-15", "2026-06-01"))
                .thenThrow(new IllegalArgumentException("endDate must be on or after startDate"));

        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> controller.getDashboard(null, "2026-06-15", "2026-06-01"));

        assertEquals(HttpStatus.BAD_REQUEST, error.getStatus());
        verify(orderService, never()).getDashboardOrderStats(any(), anyInt(), anyInt());
    }

    @Test
    void requestedReturnDetailsRequireRefundPermission() {
        var request = new MockHttpServletRequest("GET", "/admin/orders/55/return-preview");
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_REFUND_PERMISSION)).thenReturn(false, true);
        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                () -> controller.previewRequestedReturn(55L, adminAuth, request));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());
        verify(orderService, never()).previewRequestedReturn(55L);
        var preview = new com.example.shop.dto.ReturnPreviewResponse(BigDecimal.TEN, BigDecimal.TEN,
                true, true, null, false, 0, List.of());
        when(orderService.previewRequestedReturn(55L)).thenReturn(preview);
        assertEquals(preview, controller.previewRequestedReturn(55L, adminAuth, request).getBody());
        assertEquals(HttpStatus.NOT_FOUND, controller.previewRequestedReturn(56L, adminAuth, request).getStatusCode());
    }

    @Test
    void refundOrderDelegatesPartialAmountToFiveArgOrderServiceOverload() {
        Order order = new Order();
        order.setId(55L);
        Payment payment = new Payment();
        payment.setId(77L);
        payment.setChannel("STRIPE");
        payment.setRefundReference("re_123");
        when(orderService.getOrderById(55L)).thenReturn(order);
        when(orderService.shouldRestockRefund(order, true)).thenReturn(true);
        when(orderService.refundOrder(55L, "damaged item", true, null, new BigDecimal("25.50")))
                .thenReturn(payment);

        ResponseEntity<?> response = controller.refundOrder(
                55L,
                Map.of("reason", "damaged item", "restock", true, "amount", "25.50"),
                adminAuth,
                new MockHttpServletRequest("POST", "/admin/orders/55/refund"));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        verify(orderService).refundOrder(55L, "damaged item", true, null, new BigDecimal("25.50"));
    }

    @Test
    void refundOrderRejectsInvalidExplicitAmountsWithoutFallingBackToFullRefund() {
        for (Object amount : new Object[]{null, " ", "0", -1, "25.555", "1e3"}) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("reason", "partial");
            body.put("amount", amount);
            ResponseEntity<?> response = controller.refundOrder(55L, body, adminAuth,
                    new MockHttpServletRequest("POST", "/admin/orders/55/refund"));
            assertEquals(HttpStatus.BAD_REQUEST, response.getStatusCode());
        }
        verify(orderService, never()).getOrderById(55L);
        verify(orderService, never()).refundOrder(eq(55L), any(), any(Boolean.class), any(), any());
    }

    @Test
    void remindAbandonedCartsEnforcesDashboardPermissionAndAuditsResult() {
        when(adminRoleService.hasPermission(1L, "dashboard")).thenReturn(true);
        Map<String, Object> serviceResult = new LinkedHashMap<>();
        serviceResult.put("staleHours", 48);
        serviceResult.put("limit", 15);
        serviceResult.put("dryRun", true);
        serviceResult.put("candidates", 4);
        serviceResult.put("eligibleCount", 3);
        serviceResult.put("sent", 0);
        serviceResult.put("skippedCooldown", 1);
        serviceResult.put("failed", 0);
        serviceResult.put("cooldownHours", 24L);
        when(adminAnalyticsService.remindAbandonedCarts(48, 15, true)).thenReturn(serviceResult);

        ResponseEntity<?> response = controller.remindAbandonedCarts(
                Map.of("staleHours", 48, "limit", 15, "dryRun", true),
                adminAuth,
                new MockHttpServletRequest("POST", "/admin/analytics/abandoned-carts/remind"));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(serviceResult, response.getBody());
        verify(auditLogService).record(
                eq("ABANDONED_CART_REMIND"),
                eq("SUCCESS"),
                eq(adminAuth),
                eq("ANALYTICS"),
                org.mockito.ArgumentMatchers.isNull(),
                any(),
                eq("Abandoned cart reminder dry run completed"),
                org.mockito.ArgumentMatchers.contains("eligible=3"));

        when(adminRoleService.hasPermission(1L, "dashboard")).thenReturn(false);
        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class, () ->
                controller.remindAbandonedCarts(
                        Map.of("staleHours", 24),
                        adminAuth,
                        new MockHttpServletRequest("POST", "/admin/analytics/abandoned-carts/remind")));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());
    }
}
