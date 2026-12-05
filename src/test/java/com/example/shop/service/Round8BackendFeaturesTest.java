package com.example.shop.service;

import com.example.shop.controller.AdminController;
import com.example.shop.controller.CartController;
import com.example.shop.controller.SiteAnnouncementController;
import com.example.shop.controller.StockAlertController;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.PetGalleryPhoto;
import com.example.shop.entity.Product;
import com.example.shop.entity.SiteAnnouncement;
import com.example.shop.entity.StockAlert;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.PetGalleryPhotoLikeRepository;
import com.example.shop.repository.PetGalleryPhotoRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SiteAnnouncementRepository;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserDetailsImpl;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round8BackendFeaturesTest {

    @Test
    void siteAnnouncementStatusToggleAndBatchStatusEnforcePlaceholderGuardAndAudit() {
        SiteAnnouncementRepository repo = mock(SiteAnnouncementRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ANNOUNCEMENTS_WRITE_PERMISSION)).thenReturn(true);

        SiteAnnouncement valid = new SiteAnnouncement();
        valid.setId(5L);
        valid.setTitle("Spring Free Shipping");
        valid.setContent("Enjoy free express delivery on orders over 899 MXN this weekend.");
        valid.setStatus("INACTIVE");

        SiteAnnouncement placeholder = new SiteAnnouncement();
        placeholder.setId(6L);
        placeholder.setTitle("Test banner");
        placeholder.setContent("Lorem ipsum placeholder announcement.");
        placeholder.setStatus("INACTIVE");

        when(repo.findById(5L)).thenReturn(Optional.of(valid));
        when(repo.findById(6L)).thenReturn(Optional.of(placeholder));
        when(repo.findById(999L)).thenReturn(Optional.empty());
        when(repo.save(any(SiteAnnouncement.class))).thenAnswer(inv -> inv.getArgument(0));
        when(repo.findAllById(any())).thenReturn(List.of(valid, placeholder));
        when(repo.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        SiteAnnouncementService service = new SiteAnnouncementService(repo, runtimeConfig);
        SiteAnnouncementController controller = new SiteAnnouncementController(service, auditLogService, adminRoleService);
        MockHttpServletRequest req = new MockHttpServletRequest("PUT", "/admin/announcements/5/status");

        assertEquals(404, controller.updateStatus(999L, Map.of("status", "ACTIVE"), adminAuth(1L), req).getStatusCodeValue());
        assertEquals(400, controller.updateStatus(6L, Map.of("status", "ACTIVE"), adminAuth(1L), req).getStatusCodeValue());

        ResponseEntity<?> ok = controller.updateStatus(5L, Map.of("status", "active"), adminAuth(1L), req);
        assertEquals(200, ok.getStatusCodeValue());
        SiteAnnouncement updated = assertInstanceOf(SiteAnnouncement.class, ok.getBody());
        assertEquals("ACTIVE", updated.getStatus());
        verify(auditLogService).record(
                eq("ANNOUNCEMENT_STATUS_UPDATE"), eq("SUCCESS"), any(), eq("SITE_ANNOUNCEMENT"), eq(5L), any(), any(), any());

        ResponseEntity<?> batchRes = controller.batchUpdateStatus(
                Map.of("ids", List.of(5L, 6L), "status", "ACTIVE"),
                adminAuth(1L),
                new MockHttpServletRequest("POST", "/admin/announcements/batch-status"));
        assertEquals(200, batchRes.getStatusCodeValue());
        Map<?, ?> batchBody = assertInstanceOf(Map.class, batchRes.getBody());
        assertEquals(1, batchBody.get("updated"));
        assertEquals(1, batchBody.get("failed"));
    }

    @Test
    void petGalleryAdminStatusToggleHidesAndRestoresActivePhotosWithoutDeleting() {
        PetGalleryPhotoRepository photoRepo = mock(PetGalleryPhotoRepository.class);
        PetGalleryPhotoLikeRepository likeRepo = mock(PetGalleryPhotoLikeRepository.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.PET_GALLERY_DELETE_PERMISSION)).thenReturn(true);

        PetGalleryPhoto active = new PetGalleryPhoto();
        active.setId(15L);
        active.setStatus("ACTIVE");

        PetGalleryPhoto deleted = new PetGalleryPhoto();
        deleted.setId(16L);
        deleted.setStatus("DELETED");

        when(photoRepo.findById(15L)).thenReturn(Optional.of(active));
        when(photoRepo.findById(16L)).thenReturn(Optional.of(deleted));
        when(photoRepo.findById(999L)).thenReturn(Optional.empty());
        when(photoRepo.save(any(PetGalleryPhoto.class))).thenAnswer(inv -> inv.getArgument(0));

        PetGalleryService galleryService = new PetGalleryService(
                photoRepo, likeRepo, null, "/tmp/pet-gallery-test", 5_000_000L, 10, 20, null);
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
                galleryService,
                mock(PaymentService.class),
                mock(LogisticsCarrierService.class),
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                mock(RuntimeConfigService.class));

        MockHttpServletRequest req = new MockHttpServletRequest("PUT", "/admin/pet-gallery/15/status");
        assertEquals(404, adminController.updateGalleryPhotoStatus(999L, Map.of("status", "HIDDEN"), adminAuth(1L), req).getStatusCodeValue());
        assertEquals(400, adminController.updateGalleryPhotoStatus(16L, Map.of("status", "ACTIVE"), adminAuth(1L), req).getStatusCodeValue());
        assertEquals(400, adminController.updateGalleryPhotoStatus(15L, Map.of("status", "BOGUS"), adminAuth(1L), req).getStatusCodeValue());

        ResponseEntity<?> hiddenResp = adminController.updateGalleryPhotoStatus(15L, Map.of("status", "hidden"), adminAuth(1L), req);
        assertEquals(200, hiddenResp.getStatusCodeValue());
        PetGalleryPhoto hiddenPhoto = assertInstanceOf(PetGalleryPhoto.class, hiddenResp.getBody());
        assertEquals("HIDDEN", hiddenPhoto.getStatus());
        verify(auditLogService).record(
                eq("PET_GALLERY_PHOTO_STATUS_UPDATE"), eq("SUCCESS"), any(), eq("PET_GALLERY"), eq(15L), any(), any(), any());
    }

    @Test
    void cartClearUnavailableRemovesOnlyOutOfStockAndInactiveLines() {
        CartItemMapper cartMapper = mock(CartItemMapper.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        ProductVariantService variantService = new ProductVariantService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("cart.max-lines-per-user", 200)).thenReturn(200);

        Product ok = new Product();
        ok.setId(101L);
        ok.setName("Healthy Kibble");
        ok.setPrice(new BigDecimal("40.00"));
        ok.setStock(10);
        ok.setStatus("ACTIVE");

        Product oos = new Product();
        oos.setId(102L);
        oos.setName("Out Of Stock Toy");
        oos.setPrice(new BigDecimal("15.00"));
        oos.setStock(0);
        oos.setStatus("ACTIVE");

        Product inactive = new Product();
        inactive.setId(103L);
        inactive.setName("Retired Bed");
        inactive.setPrice(new BigDecimal("60.00"));
        inactive.setStock(5);
        inactive.setStatus("INACTIVE");

        CartItem c1 = new CartItem();
        c1.setId(1L);
        c1.setUserId(7L);
        c1.setProductId(101L);
        c1.setQuantity(1);

        CartItem c2 = new CartItem();
        c2.setId(2L);
        c2.setUserId(7L);
        c2.setProductId(102L);
        c2.setQuantity(1);

        CartItem c3 = new CartItem();
        c3.setId(3L);
        c3.setUserId(7L);
        c3.setProductId(103L);
        c3.setQuantity(1);

        when(cartMapper.findByUserIdLimited(eq(7L), anyInt())).thenReturn(List.of(c1, c2, c3));
        when(productRepo.findAllById(any())).thenReturn(List.of(ok, oos, inactive));
        when(cartMapper.deleteByIds(List.of(2L, 3L))).thenReturn(2);

        CartService cartService = new CartService(cartMapper, productRepo, variantService, runtimeConfig);
        CartController controller = new CartController(cartService, null);

        ResponseEntity<Map<String, Object>> resp = controller.clearUnavailableItems(userAuth(7L));
        assertEquals(200, resp.getStatusCodeValue());
        Map<String, Object> body = resp.getBody();
        assertNotNull(body);
        assertEquals(2, body.get("removedCount"));
        assertEquals(List.of(102L, 103L), body.get("removedProductIds"));
        verify(cartMapper).deleteByIds(List.of(2L, 3L));
    }

    @Test
    void stockAlertCheckReturnsSubscriptionStateInSingleLookup() {
        StockAlertRepository stockAlertRepo = mock(StockAlertRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        UserRepository userRepo = mock(UserRepository.class);

        StockAlert alert = new StockAlert();
        alert.setId(1L);
        alert.setUserId(7L);
        alert.setProductId(501L);
        alert.setStatus(StockAlert.STATUS_ACTIVE);

        when(stockAlertRepo.findByUserIdAndProductId(7L, 501L)).thenReturn(Optional.of(alert));
        when(stockAlertRepo.findByUserIdAndProductId(7L, 502L)).thenReturn(Optional.empty());

        StockAlertService service = new StockAlertService(
                stockAlertRepo, productRepo, userRepo, null, null, null);
        StockAlertController controller = new StockAlertController(service);

        Map<String, Object> subscribed = controller.checkMyStockAlert(501L, userAuth(7L)).getBody();
        assertNotNull(subscribed);
        assertEquals(501L, subscribed.get("productId"));
        assertEquals(Boolean.TRUE, subscribed.get("subscribed"));
        assertEquals("ACTIVE", subscribed.get("status"));

        Map<String, Object> missing = controller.checkMyStockAlert(502L, userAuth(7L)).getBody();
        assertNotNull(missing);
        assertEquals(502L, missing.get("productId"));
        assertEquals(Boolean.FALSE, missing.get("subscribed"));
        assertNull(missing.get("status"));
        verify(productRepo, never()).findAllById(any());
    }

    @Test
    void adminOrdersSummaryExposesStandaloneQueueCountersWithPermission() {
        OrderService orderService = mock(OrderService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_STATUS_PERMISSION)).thenReturn(true);
        when(orderService.countAdminOrderSummary("ORD")).thenReturn(Map.of(
                "ALL", 12L,
                "PENDING_PAYMENT", 3L,
                "RETURN_REQUESTED", 2L
        ));

        AdminController adminController = new AdminController(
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
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                mock(RuntimeConfigService.class));

        ResponseEntity<Map<String, Object>> resp = adminController.getOrdersSummary(
                "ORD", adminAuth(1L), new MockHttpServletRequest("GET", "/admin/orders/summary"));
        assertEquals(200, resp.getStatusCodeValue());
        Map<String, Object> summary = resp.getBody();
        assertNotNull(summary);
        assertEquals(12L, summary.get("ALL"));
        assertEquals(3L, summary.get("PENDING_PAYMENT"));
        assertEquals(2L, summary.get("RETURN_REQUESTED"));
        assertEquals(0L, summary.get("AFTER_SALES"));
        assertEquals(0L, summary.get("MISSING_TRACKING"));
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
