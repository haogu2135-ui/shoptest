package com.example.shop.service;

import com.example.shop.controller.AdminController;
import com.example.shop.controller.ProductQuestionController;
import com.example.shop.entity.Brand;
import com.example.shop.entity.Category;
import com.example.shop.entity.LogisticsCarrier;
import com.example.shop.entity.Product;
import com.example.shop.entity.ProductQuestion;
import com.example.shop.entity.User;
import com.example.shop.repository.BrandRepository;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.LogisticsCarrierRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductQuestionHelpfulVoteRepository;
import com.example.shop.repository.ProductQuestionRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.impl.CategoryServiceImpl;
import com.example.shop.service.impl.ProductQuestionServiceImpl;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round9BackendFeaturesTest {

    @Test
    void brandSummaryAndStatusToggleEnforcePermissionsAndReturnSummary() {
        BrandRepository brandRepo = mock(BrandRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.BRANDS_WRITE_PERMISSION)).thenReturn(true);

        Brand b1 = new Brand();
        b1.setId(1L);
        b1.setName("NutriTail");
        b1.setStatus("ACTIVE");

        Brand b2 = new Brand();
        b2.setId(2L);
        b2.setName("CloudNap");
        b2.setStatus("INACTIVE");

        when(brandRepo.findAllByOrderBySortOrderAscNameAsc(any())).thenReturn(List.of(b1, b2));
        when(productRepo.countPublicProductsGroupedByBrand())
                .thenReturn(List.<Object[]>of(new Object[]{"nutritail", 4L}));
        when(brandRepo.findById(1L)).thenReturn(Optional.of(b1));
        when(brandRepo.findById(999L)).thenReturn(Optional.empty());
        when(brandRepo.save(any(Brand.class))).thenAnswer(inv -> inv.getArgument(0));

        BrandService brandService = new BrandService(brandRepo);
        ReflectionTestUtils.setField(brandService, "productRepository", productRepo);

        AdminController adminController = createAdminController(
                brandService, mock(CategoryService.class), mock(LogisticsCarrierService.class), auditLogService, adminRoleService);

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/admin/brands/summary");
        ResponseEntity<Map<String, Long>> summaryResp = adminController.getBrandsSummary(adminAuth(1L), req);
        assertEquals(200, summaryResp.getStatusCodeValue());
        Map<String, Long> summary = summaryResp.getBody();
        assertNotNull(summary);
        assertEquals(2L, summary.get("totalBrands"));
        assertEquals(1L, summary.get("activeBrands"));
        assertEquals(1L, summary.get("inactiveBrands"));
        assertEquals(1L, summary.get("brandsWithProducts"));

        assertEquals(404, adminController.updateBrandStatus(999L, Map.of("status", "INACTIVE"), adminAuth(1L), req).getStatusCodeValue());
        assertEquals(400, adminController.updateBrandStatus(1L, Map.of("status", "BOGUS"), adminAuth(1L), req).getStatusCodeValue());

        ResponseEntity<?> updatedResp = adminController.updateBrandStatus(1L, Map.of("status", "inactive"), adminAuth(1L), req);
        assertEquals(200, updatedResp.getStatusCodeValue());
        Brand updated = assertInstanceOf(Brand.class, updatedResp.getBody());
        assertEquals("INACTIVE", updated.getStatus());
        verify(auditLogService).record(
                eq("BRAND_STATUS_UPDATE"), eq("SUCCESS"), any(), eq("BRAND"), eq(1L), any(), any(), any());
    }

    @Test
    void categorySummaryComputesHierarchyAndDepthCounts() {
        CategoryRepository categoryRepo = mock(CategoryRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.CATEGORIES_WRITE_PERMISSION)).thenReturn(true);

        Category root = new Category();
        root.setId(1L);
        root.setName("Food");
        root.setLevel(1);

        Category child = new Category();
        child.setId(2L);
        child.setName("Dry Food");
        child.setParentId(1L);
        child.setLevel(2);

        when(categoryRepo.findAllByOrderByLevelAscParentIdAscNameAscIdAsc(any())).thenReturn(List.of(root, child));
        when(categoryRepo.findByParentIdIn(any())).thenAnswer(inv -> {
            List<Long> parentIds = inv.getArgument(0);
            return parentIds != null && parentIds.contains(1L) ? List.of(child) : List.of();
        });
        when(productRepo.countPublicProductsByCategoryIds(any()))
                .thenReturn(List.<Object[]>of(new Object[]{2L, 6L}));

        CategoryServiceImpl categoryService = new CategoryServiceImpl();
        ReflectionTestUtils.setField(categoryService, "categoryRepository", categoryRepo);
        ReflectionTestUtils.setField(categoryService, "productRepository", productRepo);

        AdminController adminController = createAdminController(
                mock(BrandService.class), categoryService, mock(LogisticsCarrierService.class), auditLogService, adminRoleService);

        ResponseEntity<Map<String, Long>> resp = adminController.getCategoriesSummary(
                adminAuth(1L), new MockHttpServletRequest("GET", "/admin/categories/summary"));
        assertEquals(200, resp.getStatusCodeValue());
        Map<String, Long> summary = resp.getBody();
        assertNotNull(summary);
        assertEquals(2L, summary.get("totalCategories"));
        assertEquals(1L, summary.get("rootCategories"));
        assertEquals(1L, summary.get("childCategories"));
        assertEquals(2L, summary.get("maxDepth"));
        assertEquals(2L, summary.get("categoriesWithProducts"));
    }

    @Test
    void logisticsCarrierStatusToggleUpdatesStatusAndAudits() {
        LogisticsCarrierRepository repo = mock(LogisticsCarrierRepository.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.LOGISTICS_CARRIERS_WRITE_PERMISSION)).thenReturn(true);

        LogisticsCarrier dhl = new LogisticsCarrier();
        dhl.setId(3L);
        dhl.setName("DHL");
        dhl.setTrackingCode("100001");
        dhl.setStatus("ACTIVE");

        when(repo.findById(3L)).thenReturn(Optional.of(dhl));
        when(repo.findById(999L)).thenReturn(Optional.empty());
        when(repo.save(any(LogisticsCarrier.class))).thenAnswer(inv -> inv.getArgument(0));

        LogisticsCarrierService service = new LogisticsCarrierService(repo);
        AdminController adminController = createAdminController(
                mock(BrandService.class), mock(CategoryService.class), service, auditLogService, adminRoleService);

        MockHttpServletRequest req = new MockHttpServletRequest("PUT", "/admin/logistics-carriers/3/status");
        assertEquals(404, adminController.updateLogisticsCarrierStatus(999L, Map.of("status", "INACTIVE"), adminAuth(1L), req).getStatusCodeValue());
        assertEquals(400, adminController.updateLogisticsCarrierStatus(3L, Map.of("status", "INVALID"), adminAuth(1L), req).getStatusCodeValue());

        ResponseEntity<?> ok = adminController.updateLogisticsCarrierStatus(3L, Map.of("status", "inactive"), adminAuth(1L), req);
        assertEquals(200, ok.getStatusCodeValue());
        LogisticsCarrier saved = assertInstanceOf(LogisticsCarrier.class, ok.getBody());
        assertEquals("INACTIVE", saved.getStatus());
        verify(auditLogService).record(
                eq("LOGISTICS_CARRIER_STATUS_UPDATE"), eq("SUCCESS"), any(), eq("LOGISTICS_CARRIER"), eq(3L), any(), any(), any());
    }

    @Test
    void productQuestionDeleteOwnQuestionEnforcesOwnershipAndDeletesVotes() {
        ProductQuestionRepository questionRepo = mock(ProductQuestionRepository.class);
        ProductQuestionHelpfulVoteRepository voteRepo = mock(ProductQuestionHelpfulVoteRepository.class);

        Product product = new Product();
        product.setId(101L);
        User owner = new User();
        owner.setId(7L);

        ProductQuestion own = new ProductQuestion();
        own.setId(12L);
        own.setProduct(product);
        own.setUser(owner);
        own.setQuestion("Does this fit a medium corgi?");

        when(questionRepo.findById(12L)).thenReturn(Optional.of(own));
        when(questionRepo.findById(999L)).thenReturn(Optional.empty());

        ProductQuestionServiceImpl service = new ProductQuestionServiceImpl(
                questionRepo,
                mock(ProductRepository.class),
                mock(UserRepository.class),
                mock(RuntimeConfigService.class));
        ReflectionTestUtils.setField(service, "helpfulVoteRepository", voteRepo);

        ProductQuestionController controller = new ProductQuestionController(service);

        ResponseStatusException notFound = assertThrows(
                ResponseStatusException.class,
                () -> controller.deleteMyQuestion(999L, userAuth(7L)));
        assertEquals(HttpStatus.NOT_FOUND, notFound.getStatus());

        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> controller.deleteMyQuestion(12L, userAuth(99L)));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());

        ResponseEntity<Map<String, Object>> ok = controller.deleteMyQuestion(12L, userAuth(7L));
        assertEquals(200, ok.getStatusCodeValue());
        assertEquals(12L, ok.getBody().get("questionId"));
        verify(voteRepo).deleteByQuestionId(12L);
        verify(questionRepo).delete(own);
    }

    @Test
    void adminRolePermissionCatalogRequiresSuperAdminAndListsRegistry() {
        AdminRoleService adminRoleService = new AdminRoleService(
                mock(JdbcTemplate.class), mock(UserMapper.class));
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);

        AdminController adminController = createAdminController(
                mock(BrandService.class), mock(CategoryService.class), mock(LogisticsCarrierService.class), auditLogService, adminRoleService);

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/admin/roles/permissions");
        ResponseStatusException denied = assertThrows(
                ResponseStatusException.class,
                () -> adminController.getRolePermissionCatalog(adminAuth(1L), req));
        assertEquals(HttpStatus.FORBIDDEN, denied.getStatus());

        ResponseEntity<Map<String, List<String>>> ok = adminController.getRolePermissionCatalog(superAdminAuth(1L), req);
        assertEquals(200, ok.getStatusCodeValue());
        Map<String, List<String>> catalog = ok.getBody();
        assertNotNull(catalog);
        assertTrue(catalog.get("pagePermissions").contains("brands"));
        assertTrue(catalog.get("actionPermissions").contains(AdminRoleService.BRANDS_WRITE_PERMISSION));
        assertTrue(catalog.get("superAdminOnlyPermissions").contains("permissions"));
    }

    private AdminController createAdminController(BrandService brandService,
                                                  CategoryService categoryService,
                                                  LogisticsCarrierService carrierService,
                                                  SecurityAuditLogService auditLogService,
                                                  AdminRoleService adminRoleService) {
        return new AdminController(
                mock(UserService.class),
                mock(OrderService.class),
                mock(OrderItemService.class),
                brandService,
                categoryService,
                mock(ProductService.class),
                mock(ProductQuestionService.class),
                mock(ProductUrlImportService.class),
                mock(ReviewService.class),
                mock(CouponService.class),
                mock(NotificationService.class),
                mock(PetBirthdayCouponService.class),
                mock(PetGalleryService.class),
                mock(PaymentService.class),
                carrierService,
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                mock(RuntimeConfigService.class));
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

    private Authentication superAdminAuth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId, "superadmin", "superadmin@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN"), new SimpleGrantedAuthority("ROLE_SUPER_ADMIN")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
