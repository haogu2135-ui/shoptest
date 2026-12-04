package com.example.shop.service;

import com.example.shop.controller.AdminController;
import com.example.shop.controller.BrowsingHistoryController;
import com.example.shop.controller.CartController;
import com.example.shop.controller.WishlistController;
import com.example.shop.dto.BrowsingHistoryResponse;
import com.example.shop.dto.BrowsingHistorySyncRequest;
import com.example.shop.dto.CartSummaryResponse;
import com.example.shop.dto.WishlistItemResponse;
import com.example.shop.dto.WishlistSummaryResponse;
import com.example.shop.entity.BrowsingHistory;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.Wishlist;
import com.example.shop.repository.BrowsingHistoryRepository;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.WishlistMapper;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.impl.ProductServiceImpl;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round6BackendFeaturesTest {

    @Test
    void browsingHistoryRecordsSyncsFiltersAndEnforcesBounds() {
        BrowsingHistoryRepository historyRepo = mock(BrowsingHistoryRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);

        Product dogFood = new Product();
        dogFood.setId(11L);
        dogFood.setName("Salmon Dog Food");
        dogFood.setBrand("NutriTail");
        dogFood.setCategoryId(2L);
        dogFood.setPrice(new BigDecimal("49.90"));
        dogFood.setOriginalPrice(new BigDecimal("59.90"));
        dogFood.setStock(10);
        dogFood.setStatus("ACTIVE");

        Product oosToy = new Product();
        oosToy.setId(12L);
        oosToy.setName("Squeaky Duck");
        oosToy.setBrand("BrightBite");
        oosToy.setCategoryId(5L);
        oosToy.setPrice(new BigDecimal("19.90"));
        oosToy.setStock(0);
        oosToy.setStatus("ACTIVE");

        BrowsingHistory h1 = new BrowsingHistory();
        h1.setId(101L);
        h1.setUserId(7L);
        h1.setProductId(11L);
        h1.setViewCount(2);
        h1.setLastViewedAt(LocalDateTime.now());

        BrowsingHistory h2 = new BrowsingHistory();
        h2.setId(102L);
        h2.setUserId(7L);
        h2.setProductId(12L);
        h2.setViewCount(1);
        h2.setLastViewedAt(LocalDateTime.now().minusMinutes(5));

        when(productRepo.findById(11L)).thenReturn(Optional.of(dogFood));
        when(historyRepo.findByUserIdAndProductId(7L, 11L)).thenReturn(Optional.of(h1));
        when(historyRepo.save(any(BrowsingHistory.class))).thenAnswer(inv -> inv.getArgument(0));
        when(historyRepo.findByUserIdOrderByLastViewedAtDescIdDesc(7L)).thenReturn(List.of(h1, h2));
        when(productRepo.findAllById(any())).thenReturn(List.of(dogFood, oosToy));
        when(historyRepo.deleteByUserId(7L)).thenReturn(2);

        BrowsingHistoryService service = new BrowsingHistoryService(historyRepo, productRepo);
        BrowsingHistoryController controller = new BrowsingHistoryController(service);

        assertThrows(ResponseStatusException.class, () -> controller.getMyHistory(null, null, null, null, null));

        BrowsingHistoryResponse bumped = controller.recordView(11L, userAuth(7L)).getBody();
        assertNotNull(bumped);
        assertEquals(3, bumped.getViewCount());
        assertTrue(bumped.isInStock());
        assertEquals(17, bumped.getDiscount());

        List<BrowsingHistoryResponse> filtered = controller.getMyHistory(2L, true, "salmon", 10, userAuth(7L)).getBody();
        assertNotNull(filtered);
        assertEquals(1, filtered.size());
        assertEquals(11L, filtered.get(0).getProductId());

        BrowsingHistorySyncRequest syncReq = new BrowsingHistorySyncRequest();
        syncReq.setProductIds(List.of(11L, 12L));
        List<BrowsingHistoryResponse> synced = controller.syncHistory(syncReq, userAuth(7L)).getBody();
        assertNotNull(synced);
        assertEquals(2, synced.size());

        assertEquals(200, controller.removeProduct(11L, userAuth(7L)).getStatusCodeValue());
        verify(historyRepo).deleteByUserIdAndProductId(7L, 11L);

        ResponseEntity<Map<String, Object>> cleared = controller.clearHistory(userAuth(7L));
        assertEquals(2, cleared.getBody().get("deleted"));
    }

    @Test
    void cartSummaryCalculatesTotalsSavingsAndFreeShippingThreshold() {
        CartItemMapper cartMapper = mock(CartItemMapper.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        ProductVariantService variantService = new ProductVariantService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("cart.max-lines-per-user", 200)).thenReturn(200);
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(new BigDecimal("899.00"));

        Product p1 = new Product();
        p1.setId(21L);
        p1.setName("Feeder Pro");
        p1.setPrice(new BigDecimal("200.00"));
        p1.setOriginalPrice(new BigDecimal("250.00"));
        p1.setStock(5);
        p1.setStatus("ACTIVE");
        p1.setFreeShipping(false);

        Product p2 = new Product();
        p2.setId(22L);
        p2.setName("OOS Toy");
        p2.setPrice(new BigDecimal("50.00"));
        p2.setStock(0);
        p2.setStatus("ACTIVE");

        CartItem c1 = new CartItem();
        c1.setId(1L);
        c1.setUserId(7L);
        c1.setProductId(21L);
        c1.setQuantity(2);

        CartItem c2 = new CartItem();
        c2.setId(2L);
        c2.setUserId(7L);
        c2.setProductId(22L);
        c2.setQuantity(1);

        when(cartMapper.findByUserIdLimited(eq(7L), anyInt())).thenReturn(List.of(c1, c2));
        when(productRepo.findAllById(any())).thenReturn(List.of(p1, p2));

        CartService cartService = new CartService(cartMapper, productRepo, variantService, runtimeConfig);
        CartController controller = new CartController(cartService, null);

        CartSummaryResponse summary = controller.getMyCartSummary(userAuth(7L)).getBody();
        assertNotNull(summary);
        assertEquals(2, summary.getItemCount());
        assertEquals(2, summary.getLineCount());
        assertEquals(1, summary.getInStockLineCount());
        assertEquals(1, summary.getUnavailableLineCount());
        assertEquals(0, new BigDecimal("400.00").compareTo(summary.getSubtotal()));
        assertEquals(0, new BigDecimal("500.00").compareTo(summary.getOriginalSubtotal()));
        assertEquals(0, new BigDecimal("100.00").compareTo(summary.getProductSavings()));
        assertFalse(summary.isFreeShippingQualified());
        assertEquals(0, new BigDecimal("499.00").compareTo(summary.getAmountToFreeShipping()));
    }

    @Test
    void wishlistFilteringSummaryAndClearAllWorkCleanly() {
        WishlistMapper wishlistMapper = mock(WishlistMapper.class);
        ProductRepository productRepo = mock(ProductRepository.class);

        Wishlist w1 = new Wishlist();
        w1.setId(1L);
        w1.setUserId(7L);
        w1.setProductId(31L);

        Wishlist w2 = new Wishlist();
        w2.setId(2L);
        w2.setUserId(7L);
        w2.setProductId(32L);

        Product salmon = new Product();
        salmon.setId(31L);
        salmon.setName("Salmon Kibble");
        salmon.setPrice(new BigDecimal("40.00"));
        salmon.setOriginalPrice(new BigDecimal("50.00"));
        salmon.setStock(8);
        salmon.setStatus("ACTIVE");

        Product bed = new Product();
        bed.setId(32L);
        bed.setName("Plush Bed");
        bed.setPrice(new BigDecimal("60.00"));
        bed.setStock(0);
        bed.setStatus("ACTIVE");

        when(wishlistMapper.findByUserId(eq(7L), anyInt())).thenReturn(List.of(w1, w2));
        when(productRepo.findAllById(any())).thenReturn(List.of(salmon, bed));
        when(wishlistMapper.deleteByUserId(7L)).thenReturn(2);

        WishlistService wishlistService = new WishlistService(wishlistMapper, productRepo, null);
        WishlistController controller = new WishlistController(wishlistService);

        List<WishlistItemResponse> filtered = controller.getMyWishlist(true, true, "salmon", userAuth(7L));
        assertEquals(1, filtered.size());
        assertEquals(31L, filtered.get(0).getProductId());

        WishlistSummaryResponse summary = controller.getMyWishlistSummary(userAuth(7L));
        assertEquals(2, summary.getTotalCount());
        assertEquals(1, summary.getInStockCount());
        assertEquals(1, summary.getOutOfStockCount());
        assertEquals(1, summary.getOnSaleCount());
        assertEquals(0, new BigDecimal("10.00").compareTo(summary.getTotalSavings()));

        Map<String, Object> cleared = controller.clearMine(userAuth(7L));
        assertEquals(2, cleared.get("deleted"));
    }

    @Test
    void adminProductFeaturedToggleCatalogSummaryAndOnSaleBatchStatusWorkCleanly() {
        ProductService productService = mock(ProductService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_WRITE_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_STATUS_PERMISSION)).thenReturn(true);
        when(runtimeConfig.getInt("admin.products.batch-status-max-size", 100)).thenReturn(100);

        Product p = new Product();
        p.setId(55L);
        p.setName("Feeder");
        p.setStock(5);
        p.setIsFeatured(true);
        p.setStatus("ACTIVE");

        when(productService.findById(55L)).thenReturn(Optional.of(p));
        when(productService.findById(999L)).thenReturn(Optional.empty());
        when(productService.batchUpdateProducts(List.of(55L), "SET_FEATURED", Boolean.TRUE, 1))
                .thenReturn(Map.of("mode", "SET_FEATURED", "updatedCount", 1));
        when(productService.updateStatusByIds(List.of(55L), "ACTIVE")).thenReturn(1);
        when(productService.getCatalogSummary()).thenReturn(Map.of(
                "totalProducts", 10L,
                "featuredProducts", 3L,
                "outOfStockProducts", 1L
        ));

        AdminController adminController = new AdminController(
                mock(UserService.class),
                mock(OrderService.class),
                mock(OrderItemService.class),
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
                runtimeConfig);

        MockHttpServletRequest req = new MockHttpServletRequest("PUT", "/admin/products/55/featured");
        assertEquals(404, adminController.adjustProductFeatured(999L, Map.of("featured", true), adminAuth(1L), req).getStatusCodeValue());
        assertEquals(400, adminController.adjustProductFeatured(55L, Map.of("featured", "maybe"), adminAuth(1L), req).getStatusCodeValue());

        ResponseEntity<?> featuredOk = adminController.adjustProductFeatured(55L, Map.of("featured", true), adminAuth(1L), req);
        assertEquals(200, featuredOk.getStatusCodeValue());
        Map<?, ?> body = assertInstanceOf(Map.class, featuredOk.getBody());
        assertEquals(Boolean.TRUE, body.get("featured"));
        verify(auditLogService).record(
                eq("PRODUCT_FEATURED_UPDATE"), eq("SUCCESS"), any(), eq("PRODUCT"), eq(55L), any(), any(), any());

        ResponseEntity<Map<String, Long>> summary = adminController.getProductCatalogSummary(adminAuth(1L), req);
        assertEquals(200, summary.getStatusCodeValue());
        assertEquals(3L, summary.getBody().get("featuredProducts"));

        ResponseEntity<?> onSaleBatch = adminController.batchUpdateProductStatus(
                Map.of("productIds", List.of(55L), "status", "ON_SALE"),
                adminAuth(1L),
                new MockHttpServletRequest("POST", "/admin/products/batch-status"));
        assertEquals(200, onSaleBatch.getStatusCodeValue());
        verify(productService).updateStatusByIds(List.of(55L), "ACTIVE");

        ProductRepository repo = mock(ProductRepository.class);
        Product mutable = new Product();
        mutable.setId(55L);
        mutable.setName("Feeder");
        mutable.setStatus("ACTIVE");
        when(repo.findAllByIdForUpdate(List.of(55L))).thenReturn(List.of(mutable));
        ProductServiceImpl realProductService = new ProductServiceImpl();
        ReflectionTestUtils.setField(realProductService, "productRepository", repo);
        Map<String, Object> setStatusRes = realProductService.batchUpdateProducts(List.of(55L), "SET_STATUS", "OFF_SALE", 10);
        assertEquals(1, setStatusRes.get("updatedCount"));
        assertEquals("INACTIVE", mutable.getStatus());
    }

    @Test
    void adminAnalyticsExportProducesFormulaSafeCsvForAllReports() throws Exception {
        AdminAnalyticsService analyticsService = mock(AdminAnalyticsService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, "dashboard")).thenReturn(true);

        when(analyticsService.buildDashboardAnalytics(30, null, null)).thenReturn(Map.of(
                "periodComparison", Map.of("currentOrders", 12),
                "orderFunnel", Map.of("paidOrders", 10),
                "salesTrend", List.of(Map.of("date", "2026-12-01", "orders", 3, "netSales", "150.00")),
                "categoryRevenueBreakdown", List.of(Map.of("categoryName", "=CMD()", "orders", 2, "revenue", "90.00")),
                "brandRevenueBreakdown", List.of(Map.of("brand", "NutriTail", "orders", 3, "revenue", "150.00"))
        ));
        when(analyticsService.getReturnAnalytics(30, null, null, null)).thenReturn(Map.of(
                "totalOrders", 20L,
                "returnRequestedCount", 2L,
                "returnApprovedCount", 1L,
                "returnRejectedCount", 0L,
                "completedReturnCount", 1L,
                "returnRatePct", new BigDecimal("10.00"),
                "totalRefundedAmount", new BigDecimal("35.00"),
                "topReasons", List.of(Map.of("reason", "Wrong size", "count", 2, "sharePct", "100.00")),
                "topReturnedProducts", List.of(Map.of("productName", "Harness", "returnCount", 2, "refundedAmount", "35.00"))
        ));
        when(analyticsService.getCustomerSegments(90, null, null)).thenReturn(Map.of(
                "segments", List.of(Map.of("segment", "CHAMPIONS", "userCount", 4L, "totalNetSpend", "500.00", "avgOrders", "3.00")),
                "customers", List.of(Map.of("segment", "CHAMPIONS", "userId", 7L, "username", "mia", "email", "mia@example.com", "tier", "GOLD", "orderCount", 3L, "netSpend", "120.00", "daysSinceLastOrder", 2L, "pointsBalance", 400L))
        ));

        AdminController adminController = new AdminController(
                mock(UserService.class),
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
        ReflectionTestUtils.setField(adminController, "adminAnalyticsService", analyticsService);

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/admin/analytics/export");
        assertEquals(400, adminController.exportAnalytics("bogus", 30, null, null, null, null, adminAuth(1L), req).getStatusCodeValue());

        ResponseEntity<?> overview = adminController.exportAnalytics("overview", 30, null, null, null, null, adminAuth(1L), req);
        assertEquals(200, overview.getStatusCodeValue());
        assertTrue(String.valueOf(overview.getHeaders().getFirst("Content-Disposition")).contains("analytics-overview.csv"));
        StreamingResponseBody body = assertInstanceOf(StreamingResponseBody.class, overview.getBody());
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        body.writeTo(out);
        String csv = out.toString(StandardCharsets.UTF_8);
        assertTrue(csv.contains("categoryRevenue"));
        assertTrue(csv.contains("'=CMD()"));

        ResponseEntity<?> returns = adminController.exportAnalytics("returns", 30, null, null, null, null, adminAuth(1L), req);
        assertEquals(200, returns.getStatusCodeValue());
        assertTrue(String.valueOf(returns.getHeaders().getFirst("Content-Disposition")).contains("analytics-returns.csv"));

        ResponseEntity<?> segments = adminController.exportAnalytics("customer-segments", 90, null, null, null, null, adminAuth(1L), req);
        assertEquals(200, segments.getStatusCodeValue());
        assertTrue(String.valueOf(segments.getHeaders().getFirst("Content-Disposition")).contains("analytics-customer-segments.csv"));

        verify(auditLogService, org.mockito.Mockito.times(3)).record(
                eq("ANALYTICS_EXPORT"), eq("SUCCESS"), any(), eq("ANALYTICS"), eq(null), any(), any(), any());
    }

    private Authentication userAuth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId, "mia", "mia@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }

    private Authentication adminAuth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId, "admin", "admin@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
