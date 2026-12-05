package com.example.shop.service;

import com.example.shop.controller.AdminController;
import com.example.shop.controller.BrandController;
import com.example.shop.controller.CategoryController;
import com.example.shop.controller.OrderController;
import com.example.shop.controller.SeckillController;
import com.example.shop.dto.AdminReviewResponse;
import com.example.shop.dto.BrandPublicResponse;
import com.example.shop.dto.CategoryTreeNodeResponse;
import com.example.shop.dto.SeckillCampaignResponse;
import com.example.shop.entity.Brand;
import com.example.shop.entity.Category;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.SeckillCampaign;
import com.example.shop.entity.SeckillItem;
import com.example.shop.module.cart.CartModule;
import com.example.shop.repository.BrandRepository;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SeckillCampaignRepository;
import com.example.shop.repository.SeckillClaimRepository;
import com.example.shop.repository.SeckillItemRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.impl.CategoryServiceImpl;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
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
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class Round7BackendFeaturesTest {

    @Test
    void categoryTreeBuildsNestedHierarchyWithRolledUpCounts() {
        CategoryRepository categoryRepo = mock(CategoryRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);

        Category root = new Category();
        root.setId(1L);
        root.setName("Pet Food");
        root.setLevel(1);

        Category child = new Category();
        child.setId(2L);
        child.setName("Dog Food");
        child.setParentId(1L);
        child.setLevel(2);

        when(categoryRepo.findAllByOrderByLevelAscParentIdAscNameAscIdAsc(any())).thenReturn(List.of(root, child));
        when(productRepo.countPublicProductsByCategoryIds(List.of(1L, 2L)))
                .thenReturn(List.of(new Object[]{1L, 2L}, new Object[]{2L, 5L}));

        CategoryServiceImpl service = new CategoryServiceImpl();
        ReflectionTestUtils.setField(service, "categoryRepository", categoryRepo);
        ReflectionTestUtils.setField(service, "productRepository", productRepo);

        CategoryController controller = new CategoryController();
        ReflectionTestUtils.setField(controller, "categoryService", service);

        ResponseEntity<List<CategoryTreeNodeResponse>> resp = controller.getTree();
        assertEquals(200, resp.getStatusCodeValue());
        List<CategoryTreeNodeResponse> roots = resp.getBody();
        assertNotNull(roots);
        assertEquals(1, roots.size());
        assertEquals(7L, roots.get(0).getProductCount());
        assertEquals(1, roots.get(0).getChildren().size());
        assertEquals(5L, roots.get(0).getChildren().get(0).getProductCount());
    }

    @Test
    void brandsListAndDetailIncludeActiveProductCounts() {
        BrandRepository brandRepo = mock(BrandRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("brand.public-list-max-rows", 120)).thenReturn(120);

        Brand active = new Brand();
        active.setId(10L);
        active.setName("NutriTail");
        active.setStatus("ACTIVE");

        Brand inactive = new Brand();
        inactive.setId(11L);
        inactive.setName("RetiredBrand");
        inactive.setStatus("INACTIVE");

        when(brandRepo.findByStatusOrderBySortOrderAscNameAsc(eq("ACTIVE"), any())).thenReturn(List.of(active));
        when(brandRepo.findById(10L)).thenReturn(Optional.of(active));
        when(brandRepo.findById(11L)).thenReturn(Optional.of(inactive));
        when(brandRepo.findById(999L)).thenReturn(Optional.empty());
        when(productRepo.countPublicProductsGroupedByBrand())
                .thenReturn(List.<Object[]>of(new Object[]{"nutritail", 8L}));

        BrandService brandService = new BrandService(brandRepo);
        ReflectionTestUtils.setField(brandService, "productRepository", productRepo);
        BrandController controller = new BrandController(
                brandService, mock(SecurityAuditLogService.class), mock(AdminRoleService.class), runtimeConfig);

        List<BrandPublicResponse> list = controller.getAll().getBody();
        assertNotNull(list);
        assertEquals(1, list.size());
        assertEquals(8L, list.get(0).getProductCount());

        ResponseEntity<?> detailOk = controller.getById(10L);
        assertEquals(200, detailOk.getStatusCodeValue());
        BrandPublicResponse dto = assertInstanceOf(BrandPublicResponse.class, detailOk.getBody());
        assertEquals(8L, dto.getProductCount());

        assertEquals(404, controller.getById(11L).getStatusCodeValue());
        assertEquals(404, controller.getById(999L).getStatusCodeValue());
    }

    @Test
    void seckillPublicCampaignsEnrichUserClaimedQuotaWhenAuthenticated() {
        SeckillCampaignRepository campaignRepo = mock(SeckillCampaignRepository.class);
        SeckillItemRepository itemRepo = mock(SeckillItemRepository.class);
        SeckillClaimRepository claimRepo = mock(SeckillClaimRepository.class);
        ProductService productService = mock(ProductService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("seckill.public-campaign-max-rows", 100)).thenReturn(100);

        SeckillCampaign campaign = new SeckillCampaign();
        campaign.setId(5L);
        campaign.setTitle("Flash Deal");
        campaign.setStatus("PUBLISHED");
        campaign.setStartAt(LocalDateTime.now().minusHours(1));
        campaign.setEndAt(LocalDateTime.now().plusHours(2));

        SeckillItem item = new SeckillItem();
        item.setId(50L);
        item.setCampaignId(5L);
        item.setProductId(101L);
        item.setSeckillPrice(new BigDecimal("19.90"));
        item.setQuota(20);
        item.setSold(5);
        item.setLimitPerUser(2);

        Product product = new Product();
        product.setId(101L);
        product.setName("Flash Bowl");
        product.setPrice(new BigDecimal("39.90"));
        product.setStock(50);
        product.setStatus("ACTIVE");

        when(campaignRepo.findByStatus(eq("PUBLISHED"), any())).thenReturn(List.of(campaign));
        when(campaignRepo.findById(5L)).thenReturn(Optional.of(campaign));
        when(itemRepo.findByCampaignIdInOrderByCampaignIdAscIdAsc(List.of(5L))).thenReturn(List.of(item));
        when(productService.findPublicByIds(List.of(101L))).thenReturn(List.of(product));
        when(claimRepo.sumClaimedQuantitiesByUserAndCampaignIds(42L, List.of(5L)))
                .thenReturn(List.<Object[]>of(new Object[]{50L, 2L}));

        SeckillService seckillService = new SeckillService();
        ReflectionTestUtils.setField(seckillService, "campaignRepository", campaignRepo);
        ReflectionTestUtils.setField(seckillService, "itemRepository", itemRepo);
        ReflectionTestUtils.setField(seckillService, "claimRepository", claimRepo);
        ReflectionTestUtils.setField(seckillService, "productService", productService);
        ReflectionTestUtils.setField(seckillService, "runtimeConfig", runtimeConfig);

        SeckillController controller = new SeckillController(seckillService);

        List<SeckillCampaignResponse> guestCampaigns = controller.campaigns().getBody();
        assertNotNull(guestCampaigns);
        assertEquals(0, guestCampaigns.get(0).getItems().get(0).getUserClaimedQuantity());
        assertEquals(2, guestCampaigns.get(0).getItems().get(0).getRemainingUserQuota());
        assertTrue(guestCampaigns.get(0).getItems().get(0).getCanPurchase());

        SeckillCampaignResponse authSingle = controller.campaign(5L, userAuth(42L)).getBody();
        assertNotNull(authSingle);
        assertEquals(2, authSingle.getItems().get(0).getUserClaimedQuantity());
        assertEquals(0, authSingle.getItems().get(0).getRemainingUserQuota());
        assertFalse(authSingle.getItems().get(0).getCanPurchase());
    }

    @Test
    void orderReorderPreviewEvaluatesAvailabilityAndPricesWithoutMutatingCart() {
        OrderRepository orderRepo = mock(OrderRepository.class);
        OrderItemRepository itemRepo = mock(OrderItemRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        CartModule cartModule = mock(CartModule.class);

        Order order = new Order();
        order.setId(80L);
        order.setOrderNo("ORD-80");
        order.setUserId(7L);

        OrderItem availableItem = new OrderItem();
        availableItem.setId(1L);
        availableItem.setOrderId(80L);
        availableItem.setProductId(10L);
        availableItem.setProductName("Salmon Kibble");
        availableItem.setQuantity(3);
        availableItem.setPrice(new BigDecimal("30.00"));

        OrderItem inactiveItem = new OrderItem();
        inactiveItem.setId(2L);
        inactiveItem.setOrderId(80L);
        inactiveItem.setProductId(20L);
        inactiveItem.setProductName("Old Toy");
        inactiveItem.setQuantity(1);
        inactiveItem.setPrice(new BigDecimal("15.00"));

        Product p1 = new Product();
        p1.setId(10L);
        p1.setName("Salmon Kibble");
        p1.setPrice(new BigDecimal("35.00"));
        p1.setStock(2);
        p1.setStatus("ACTIVE");

        Product p2 = new Product();
        p2.setId(20L);
        p2.setName("Old Toy");
        p2.setPrice(new BigDecimal("15.00"));
        p2.setStock(5);
        p2.setStatus("INACTIVE");

        when(orderRepo.findById(80L)).thenReturn(order);
        when(itemRepo.findByOrderId(80L)).thenReturn(List.of(availableItem, inactiveItem));
        when(productRepo.findAllById(any())).thenReturn(List.of(p1, p2));
        when(cartModule.getCartItems(7L)).thenReturn(List.of());

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepo);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", itemRepo);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepo);
        ReflectionTestUtils.setField(orderService, "cartService", cartModule);

        OrderController controller = new OrderController(
                orderService,
                mock(OrderItemService.class),
                mock(SecurityAuditLogService.class),
                mock(IpBlacklistService.class));

        ResponseEntity<Map<String, Object>> resp = controller.previewReorderOrder(80L, userAuth(7L));
        assertEquals(200, resp.getStatusCodeValue());
        Map<String, Object> body = resp.getBody();
        assertNotNull(body);
        assertEquals(2, body.get("totalItems"));
        assertEquals(1, body.get("purchasableCount"));
        assertEquals(Boolean.TRUE, body.get("canReorder"));
        assertEquals(0, new BigDecimal("70.00").compareTo((BigDecimal) body.get("currentSubtotal")));
        assertEquals(1, ((List<?>) body.get("adjustedItems")).size());
        assertEquals(1, ((List<?>) body.get("unavailableItems")).size());
        assertEquals(1, ((List<?>) body.get("priceChanges")).size());
        verify(cartModule).getCartItems(7L);
        verify(cartModule, org.mockito.Mockito.never()).addToCart(any(), any(), any(), any());
    }

    @Test
    void adminReviewsExportStreamsFormulaSafeCsvWithHeadersAndAudit() throws Exception {
        ReviewService reviewService = mock(ReviewService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.REVIEWS_MODERATE_PERMISSION)).thenReturn(true);
        when(runtimeConfig.getInt("admin.reviews.export-max-rows", 5000)).thenReturn(5000);

        AdminReviewResponse r = new AdminReviewResponse();
        r.setId(9L);
        r.setProductId(101L);
        r.setProductName("Feeder");
        r.setUserId(7L);
        r.setUsername("mia");
        r.setRating(5);
        r.setStatus("APPROVED");
        r.setHelpfulCount(3);
        r.setComment("=HYPERLINK(\"http://evil\")");

        when(reviewService.countAdminReviews(null, null)).thenReturn(1L);
        when(reviewService.searchAdminReviewResponses(eq(null), eq(null), eq(1), anyInt())).thenReturn(List.of(r));

        AdminController adminController = new AdminController(
                mock(UserService.class),
                mock(OrderService.class),
                mock(OrderItemService.class),
                mock(BrandService.class),
                mock(CategoryService.class),
                mock(ProductService.class),
                mock(ProductQuestionService.class),
                mock(ProductUrlImportService.class),
                reviewService,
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

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/admin/reviews/export");
        ResponseEntity<StreamingResponseBody> resp = adminController.exportReviews(null, null, null, adminAuth(1L), req);
        assertEquals(200, resp.getStatusCodeValue());
        assertTrue(String.valueOf(resp.getHeaders().getFirst("Content-Disposition")).contains("reviews-export.csv"));
        assertEquals("1", resp.getHeaders().getFirst("X-Export-Row-Count"));

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        resp.getBody().writeTo(out);
        String csv = out.toString(StandardCharsets.UTF_8);
        assertTrue(csv.contains("productName"));
        assertTrue(csv.contains("'=HYPERLINK("));
        verify(auditLogService).record(
                eq("REVIEW_EXPORT"), eq("SUCCESS"), any(), eq("REVIEW"), eq(null), any(), any(), any());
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
