package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.controller.AdminController;
import com.example.shop.controller.CouponController;
import com.example.shop.controller.OrderController;
import com.example.shop.controller.SearchController;
import com.example.shop.controller.StockAlertController;
import com.example.shop.dto.AdminProductBatchStockResponse;
import com.example.shop.dto.AdminProductStockUpdateRequest;
import com.example.shop.dto.CouponPublicResponse;
import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.dto.SearchTrendingResponse;
import com.example.shop.dto.StockAlertSummaryResponse;
import com.example.shop.entity.Category;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Order;
import com.example.shop.entity.Product;
import com.example.shop.entity.StockAlert;
import com.example.shop.module.catalog.CatalogModule;
import com.example.shop.module.order.CheckoutModule;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserRepository;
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

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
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
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class Round5BackendFeaturesTest {

    @Test
    void searchTrendingBuildsCachedCatalogKeywordsAndCategoriesAndClampsLimit() throws Exception {
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getLong("product.search-cache-ttl-ms", 30000)).thenReturn(30000L);
        when(runtimeConfig.getInt("product.search-cache-max-entries", 80)).thenReturn(80);

        Category dogs = new Category();
        dogs.setId(10L);
        dogs.setName("Dog Food");
        dogs.setImageUrl("https://cdn.example.com/dog-food.png");
        dogs.setLevel(1);

        Category cats = new Category();
        cats.setId(20L);
        cats.setName("Cat Litter");
        cats.setImageUrl("https://cdn.example.com/cat-litter.png");
        cats.setLevel(1);

        Product p1 = new Product();
        p1.setId(101L);
        p1.setName("Salmon Kibble");
        p1.setBrand("NutriPaws");
        p1.setTag("Grain Free, High Protein");
        p1.setCategoryId(10L);
        p1.setPrice(new BigDecimal("29.99"));
        p1.setStock(15);
        p1.setStatus("ACTIVE");

        Product p2 = new Product();
        p2.setId(102L);
        p2.setName("Tofu Clumping Litter");
        p2.setBrand("NutriPaws");
        p2.setTag("Odor Control");
        p2.setCategoryId(20L);
        p2.setPrice(new BigDecimal("18.50"));
        p2.setStock(9);
        p2.setStatus("ACTIVE");

        when(productRepository.findPublicSellableCandidateWindow(any())).thenReturn(List.of(p1, p2));
        when(categoryRepository.findAllByOrderByLevelAscParentIdAscNameAscIdAsc(any())).thenReturn(List.of(dogs, cats));
        when(productRepository.countPublicProductsByCategoryIds(anyList()))
                .thenReturn(List.of(new Object[]{20L, 12L}, new Object[]{10L, 5L}));

        ProductServiceImpl productService = new ProductServiceImpl();
        ReflectionTestUtils.setField(productService, "productRepository", productRepository);
        ReflectionTestUtils.setField(productService, "categoryRepository", categoryRepository);
        ReflectionTestUtils.setField(productService, "runtimeConfig", runtimeConfig);

        SearchTrendingResponse first = productService.getTrendingSearch(8);
        SearchTrendingResponse second = productService.getTrendingSearch(8);

        assertEquals(2, first.getCategories().size());
        assertEquals(20L, first.getCategories().get(0).getId());
        assertEquals(12L, first.getCategories().get(0).getProductCount());
        assertTrue(first.getKeywords().contains("Cat Litter"));
        assertTrue(first.getKeywords().contains("Dog Food"));
        assertTrue(first.getKeywords().contains("NutriPaws"));
        assertTrue(first.getKeywords().contains("Grain Free"));
        assertEquals(first, second);
        verify(productRepository, times(1)).findPublicSellableCandidateWindow(any());

        CatalogModule catalogModule = mock(CatalogModule.class);
        when(catalogModule.getTrendingSearch(12)).thenReturn(first);
        when(catalogModule.getTrendingSearch(8)).thenReturn(first);
        SearchController controller = new SearchController(catalogModule);
        assertEquals(200, controller.trendingSearch(99).getStatusCodeValue());
        verify(catalogModule).getTrendingSearch(12);
        assertEquals(200, controller.trendingSearch(null).getStatusCodeValue());
        verify(catalogModule).getTrendingSearch(8);

        String securityConfig = Files.readString(
                Path.of("src/main/java/com/example/shop/config/SecurityConfig.java"),
                StandardCharsets.UTF_8);
        assertTrue(securityConfig.contains("\"/search/trending\""));
    }

    @Test
    void publicCouponsEnrichesPerUserClaimStateWhenAuthenticated() {
        CouponRepository couponRepository = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);

        Coupon multi = new Coupon();
        multi.setId(1L);
        multi.setName("VIP 10%");
        multi.setCode("VIP10");
        multi.setCouponType("PERCENT");
        multi.setScope("PUBLIC");
        multi.setStatus("ACTIVE");
        multi.setTotalQuantity(100);
        multi.setClaimedQuantity(10);
        multi.setMaxClaimsPerUser(3);

        Coupon maxed = new Coupon();
        maxed.setId(2L);
        maxed.setName("Welcome $5");
        maxed.setCode("WEL5");
        maxed.setCouponType("REDUCTION");
        maxed.setScope("PUBLIC");
        maxed.setStatus("ACTIVE");
        maxed.setTotalQuantity(50);
        maxed.setClaimedQuantity(12);
        maxed.setMaxClaimsPerUser(1);

        Coupon soldOut = new Coupon();
        soldOut.setId(3L);
        soldOut.setName("Flash $20");
        soldOut.setCode("FL20");
        soldOut.setCouponType("REDUCTION");
        soldOut.setScope("PUBLIC");
        soldOut.setStatus("ACTIVE");
        soldOut.setTotalQuantity(10);
        soldOut.setClaimedQuantity(10);
        soldOut.setMaxClaimsPerUser(1);

        when(couponRepository.findClaimableByScopeAndStatus(eq("PUBLIC"), eq("ACTIVE"), any(), any()))
                .thenReturn(List.of(multi, maxed, soldOut));
        when(userCouponMapper.countClaimsByCouponIdsAndUserId(anyList(), eq(42L)))
                .thenReturn(List.of(
                        Map.of("couponId", 1L, "claimCount", 1L),
                        Map.of("couponId", 2L, "claimCount", 1L)
                ));

        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("coupon.public-list-max-rows", 100)).thenReturn(100);
        CouponService couponService = new CouponService(couponRepository, userCouponMapper, null, null, runtimeConfig);

        List<CouponPublicResponse> guestView = couponService.findPublicActiveResponses(null);
        assertEquals(3, guestView.size());
        assertEquals(0, guestView.get(0).getUserClaimedCount());
        assertFalse(guestView.get(0).getClaimedByCurrentUser());
        assertTrue(guestView.get(0).getCanClaim());
        assertFalse(guestView.get(2).getCanClaim());
        verifyNoInteractions(userCouponMapper);

        CouponController controller = new CouponController(couponService, mock(CheckoutModule.class));
        ResponseEntity<List<CouponPublicResponse>> authResp = controller.publicCoupons(userAuth(42L));
        assertEquals(200, authResp.getStatusCodeValue());
        List<CouponPublicResponse> authItems = authResp.getBody();
        assertNotNull(authItems);
        assertEquals(1, authItems.get(0).getUserClaimedCount());
        assertTrue(authItems.get(0).getClaimedByCurrentUser());
        assertTrue(authItems.get(0).getCanClaim());
        assertEquals(1, authItems.get(1).getUserClaimedCount());
        assertTrue(authItems.get(1).getClaimedByCurrentUser());
        assertFalse(authItems.get(1).getCanClaim());
        assertEquals(0, authItems.get(2).getUserClaimedCount());
        assertFalse(authItems.get(2).getCanClaim());

        assertEquals(200, controller.publicCoupons().getStatusCodeValue());
    }

    @Test
    void stockAlertSummaryAndClearNotifiedWorkCleanly() {
        StockAlertRepository stockAlertRepository = mock(StockAlertRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);

        StockAlert activeAlert = new StockAlert();
        activeAlert.setId(1L);
        activeAlert.setUserId(7L);
        activeAlert.setProductId(501L);
        activeAlert.setStatus(StockAlert.STATUS_ACTIVE);

        StockAlert notifiedAlert = new StockAlert();
        notifiedAlert.setId(2L);
        notifiedAlert.setUserId(7L);
        notifiedAlert.setProductId(502L);
        notifiedAlert.setStatus(StockAlert.STATUS_NOTIFIED);

        Product oos = new Product();
        oos.setId(501L);
        oos.setStock(0);
        oos.setStatus("ACTIVE");

        Product backInStock = new Product();
        backInStock.setId(502L);
        backInStock.setStock(6);
        backInStock.setStatus("ACTIVE");

        when(stockAlertRepository.findByUserIdOrderByCreatedAtDesc(7L))
                .thenReturn(List.of(activeAlert, notifiedAlert));
        when(productRepository.findAllById(any())).thenReturn(List.of(oos, backInStock));
        when(stockAlertRepository.deleteByUserIdAndStatus(7L, StockAlert.STATUS_NOTIFIED)).thenReturn(1);

        StockAlertService service = new StockAlertService(
                stockAlertRepository, productRepository, userRepository, null, null, null);
        StockAlertController controller = new StockAlertController(service);

        assertThrows(ResponseStatusException.class, () -> controller.getMyStockAlertsSummary(null));
        StockAlertSummaryResponse summary = controller.getMyStockAlertsSummary(userAuth(7L)).getBody();
        assertNotNull(summary);
        assertEquals(2L, summary.getTotal());
        assertEquals(1L, summary.getActiveCount());
        assertEquals(1L, summary.getNotifiedCount());
        assertEquals(1L, summary.getInStockCount());
        assertEquals(StockAlertService.MAX_ALERTS_PER_USER, summary.getMaxAlerts());

        ResponseEntity<Map<String, Object>> cleared = controller.clearNotifiedStockAlerts(userAuth(7L));
        assertEquals(200, cleared.getStatusCodeValue());
        assertEquals(1, cleared.getBody().get("deleted"));
        verify(stockAlertRepository).deleteByUserIdAndStatus(7L, StockAlert.STATUS_NOTIFIED);
    }

    @Test
    void orderPaymentMethodSwitchSupportsAuthAndGuestPendingOrders() throws Exception {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("order.payment-method-max-chars", 40)).thenReturn(40);

        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        channelConfig.setDefaultCurrency("USD");
        PaymentChannelConfig.Channel stripe = new PaymentChannelConfig.Channel();
        stripe.setCode("STRIPE");
        stripe.setEnabled(true);
        stripe.setProvider("GENERIC_REDIRECT");
        stripe.setCurrency("USD");
        PaymentChannelConfig.Channel oxxo = new PaymentChannelConfig.Channel();
        oxxo.setCode("OXXO");
        oxxo.setEnabled(true);
        oxxo.setProvider("GENERIC_REDIRECT");
        oxxo.setCurrency("MXN");
        channelConfig.setChannels(List.of(stripe, oxxo));

        PaymentChannelAvailabilityService availabilityService = new PaymentChannelAvailabilityService(channelConfig, runtimeConfig);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("development");
        when(runtimeConfig.getString("stripe.secret-key", "")).thenReturn("sk_test_123");

        Order authOrder = new Order();
        authOrder.setId(301L);
        authOrder.setOrderNo("ORD-301");
        authOrder.setUserId(7L);
        authOrder.setStatus("PENDING_PAYMENT");
        authOrder.setPaymentMethod("STRIPE");
        authOrder.setTotalAmount(new BigDecimal("45.00"));

        Order updatedAuthOrder = new Order();
        updatedAuthOrder.setId(301L);
        updatedAuthOrder.setOrderNo("ORD-301");
        updatedAuthOrder.setUserId(7L);
        updatedAuthOrder.setStatus("PENDING_PAYMENT");
        updatedAuthOrder.setPaymentMethod("OXXO");
        updatedAuthOrder.setTotalAmount(new BigDecimal("45.00"));

        Order paidOrder = new Order();
        paidOrder.setId(302L);
        paidOrder.setOrderNo("ORD-302");
        paidOrder.setUserId(7L);
        paidOrder.setStatus("PAID");
        paidOrder.setPaymentMethod("STRIPE");

        when(orderRepository.findById(301L)).thenReturn(authOrder, authOrder, updatedAuthOrder);
        when(orderRepository.findById(302L)).thenReturn(paidOrder);
        when(orderRepository.updatePaymentMethodIfCurrent(301L, "PENDING_PAYMENT", "OXXO")).thenReturn(1);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(orderService, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(orderService, "paymentChannelAvailabilityService", availabilityService);

        assertThrows(IllegalStateException.class, () -> orderService.switchOrderPaymentMethod(302L, "OXXO"));

        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        OrderController controller = new OrderController(
                orderService,
                mock(OrderItemService.class),
                auditLogService,
                mock(IpBlacklistService.class));
        ReflectionTestUtils.setField(controller, "paymentChannelConfig", channelConfig);

        MockHttpServletRequest req = new MockHttpServletRequest("PUT", "/orders/301/payment-method");
        ResponseEntity<OrderCustomerResponse> res = controller.updatePaymentMethod(
                301L, Map.of("paymentMethod", "oxxo"), userAuth(7L), req);
        assertEquals(200, res.getStatusCodeValue());
        assertNotNull(res.getBody());
        assertEquals("OXXO", res.getBody().getPaymentMethod());
        assertEquals("MXN", res.getBody().getCurrency());
        verify(auditLogService).record(
                eq("ORDER_PAYMENT_METHOD_UPDATE"), eq("SUCCESS"), any(), eq("ORDER"), eq(301L), any(), any(), any());

        Order guestOrder = new Order();
        guestOrder.setId(401L);
        guestOrder.setOrderNo("ORD-GUEST-401");
        guestOrder.setGuestOrder(true);
        guestOrder.setCustomerType("GUEST");
        guestOrder.setContactEmail("guest@example.com");
        guestOrder.setStatus("PENDING_PAYMENT");
        guestOrder.setPaymentMethod("OXXO");
        Order updatedGuestOrder = new Order();
        updatedGuestOrder.setId(401L);
        updatedGuestOrder.setOrderNo("ORD-GUEST-401");
        updatedGuestOrder.setGuestOrder(true);
        updatedGuestOrder.setCustomerType("GUEST");
        updatedGuestOrder.setContactEmail("guest@example.com");
        updatedGuestOrder.setStatus("PENDING_PAYMENT");
        updatedGuestOrder.setPaymentMethod("STRIPE");

        when(orderRepository.findById(401L)).thenReturn(guestOrder, guestOrder, updatedGuestOrder);
        when(orderRepository.updatePaymentMethodIfCurrent(401L, "PENDING_PAYMENT", "STRIPE")).thenReturn(1);

        ResponseEntity<OrderCustomerResponse> guestRes = controller.updateGuestPaymentMethod(
                401L,
                Map.of(
                        "paymentMethod", "stripe",
                        "orderNo", "ORD-GUEST-401",
                        "guestEmail", "guest@example.com"
                ),
                new MockHttpServletRequest("POST", "/orders/guest/401/payment-method"));
        assertEquals(200, guestRes.getStatusCodeValue());
        assertNotNull(guestRes.getBody());
        assertEquals("STRIPE", guestRes.getBody().getPaymentMethod());
        assertEquals("USD", guestRes.getBody().getCurrency());

        String securityConfig = Files.readString(
                Path.of("src/main/java/com/example/shop/config/SecurityConfig.java"),
                StandardCharsets.UTF_8);
        assertTrue(securityConfig.contains("\"/orders/guest/*/payment-method\""));
    }

    @Test
    void adminSingleProductStockUpdateEnforcesPermissionValidatesAndAudits() {
        ProductService productService = mock(ProductService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_WRITE_PERMISSION)).thenReturn(true);

        Product before = new Product();
        before.setId(91L);
        before.setName("Kibble");
        before.setStock(4);
        before.setStatus("ACTIVE");

        Product after = new Product();
        after.setId(91L);
        after.setName("Kibble");
        after.setStock(20);
        after.setStatus("ACTIVE");

        when(productService.findById(999L)).thenReturn(Optional.empty());
        when(productService.findById(91L)).thenReturn(Optional.of(before), Optional.of(after));
        when(productService.batchAdjustStock(List.of(91L), "SET", 20, 1))
                .thenReturn(AdminProductBatchStockResponse.of(List.of(91L), List.of(), 1));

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
                mock(RuntimeConfigService.class));

        MockHttpServletRequest req = new MockHttpServletRequest("PUT", "/admin/products/91/stock");
        AdminProductStockUpdateRequest badMode = new AdminProductStockUpdateRequest();
        badMode.setMode("MULTIPLY");
        badMode.setAmount(5);
        assertEquals(400, adminController.updateProductStock(91L, badMode, adminAuth(1L), req).getStatusCodeValue());

        AdminProductStockUpdateRequest valid = new AdminProductStockUpdateRequest();
        valid.setMode("set");
        valid.setAmount(20);
        assertEquals(404, adminController.updateProductStock(999L, valid, adminAuth(1L), req).getStatusCodeValue());

        ResponseEntity<?> ok = adminController.updateProductStock(91L, valid, adminAuth(1L), req);
        assertEquals(200, ok.getStatusCodeValue());
        Map<?, ?> payload = assertInstanceOf(Map.class, ok.getBody());
        assertEquals(91L, payload.get("id"));
        assertEquals("SET", payload.get("mode"));
        assertEquals(20, payload.get("amount"));
        assertEquals(20, payload.get("stock"));
        assertEquals("ACTIVE", payload.get("status"));
        verify(auditLogService).record(
                eq("PRODUCT_STOCK_UPDATE"), eq("SUCCESS"), any(), eq("PRODUCT"), eq(91L), any(), any(), any());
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
