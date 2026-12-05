package com.example.shop.service;

import com.example.shop.controller.AdminController;
import com.example.shop.controller.AdminSeckillController;
import com.example.shop.controller.CartController;
import com.example.shop.controller.ProductQuestionController;
import com.example.shop.dto.AdminNotificationSendRequest;
import com.example.shop.dto.CouponBatchStatusRequest;
import com.example.shop.dto.MyProductQuestionResponse;
import com.example.shop.dto.ProductQuestionCreateRequest;
import com.example.shop.dto.SeckillCampaignResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Notification;
import com.example.shop.entity.Product;
import com.example.shop.entity.ProductQuestion;
import com.example.shop.entity.SavedCartItem;
import com.example.shop.entity.SeckillCampaign;
import com.example.shop.entity.SeckillItem;
import com.example.shop.entity.User;
import com.example.shop.module.cart.CartModule;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.NotificationMapper;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductQuestionHelpfulVoteRepository;
import com.example.shop.repository.ProductQuestionRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SavedCartItemRepository;
import com.example.shop.repository.SeckillCampaignRepository;
import com.example.shop.repository.SeckillItemRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.impl.ProductQuestionServiceImpl;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round10BackendFeaturesTest {

    @Test
    void seckillAdminSummaryAndSingleLookupCoverStatusesStockAndNotFound() {
        SeckillCampaignRepository campaignRepo = mock(SeckillCampaignRepository.class);
        SeckillItemRepository itemRepo = mock(SeckillItemRepository.class);
        ProductService productService = mock(ProductService.class);
        ProductVariantService variantService = mock(ProductVariantService.class);

        LocalDateTime now = LocalDateTime.now();

        SeckillCampaign ongoing = new SeckillCampaign();
        ongoing.setId(1L);
        ongoing.setTitle("Live Flash");
        ongoing.setStatus("PUBLISHED");
        ongoing.setStartAt(now.minusHours(1));
        ongoing.setEndAt(now.plusHours(1));

        SeckillCampaign upcoming = new SeckillCampaign();
        upcoming.setId(2L);
        upcoming.setTitle("Tomorrow Flash");
        upcoming.setStatus("PUBLISHED");
        upcoming.setStartAt(now.plusDays(1));
        upcoming.setEndAt(now.plusDays(2));

        SeckillCampaign ended = new SeckillCampaign();
        ended.setId(3L);
        ended.setTitle("Past Flash");
        ended.setStatus("PUBLISHED");
        ended.setStartAt(now.minusDays(2));
        ended.setEndAt(now.minusDays(1));

        SeckillCampaign paused = new SeckillCampaign();
        paused.setId(4L);
        paused.setTitle("Paused Flash");
        paused.setStatus("PAUSED");
        paused.setStartAt(now.minusHours(2));
        paused.setEndAt(now.plusHours(2));

        SeckillCampaign draft = new SeckillCampaign();
        draft.setId(5L);
        draft.setTitle("Draft Flash");
        draft.setStatus("DRAFT");
        draft.setStartAt(now.plusDays(3));
        draft.setEndAt(now.plusDays(4));

        SeckillItem item1 = new SeckillItem();
        item1.setId(10L);
        item1.setCampaignId(1L);
        item1.setProductId(101L);
        item1.setSeckillPrice(new BigDecimal("19.99"));
        item1.setQuota(50);
        item1.setSold(12);
        item1.setLimitPerUser(2);

        SeckillItem item2 = new SeckillItem();
        item2.setId(11L);
        item2.setCampaignId(2L);
        item2.setProductId(101L);
        item2.setSeckillPrice(new BigDecimal("24.99"));
        item2.setQuota(30);
        item2.setSold(0);
        item2.setLimitPerUser(1);

        Product product = new Product();
        product.setId(101L);
        product.setName("Catnip Toy");
        product.setPrice(new BigDecimal("39.99"));
        product.setStock(100);
        product.setStatus("ACTIVE");

        when(campaignRepo.findAll(any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(ongoing, upcoming, ended, paused, draft)));
        when(campaignRepo.findById(1L)).thenReturn(Optional.of(ongoing));
        when(campaignRepo.findById(999L)).thenReturn(Optional.empty());
        when(itemRepo.findByCampaignIdInOrderByCampaignIdAscIdAsc(any())).thenAnswer(inv -> {
            List<Long> ids = inv.getArgument(0);
            if (ids != null && ids.size() == 1 && ids.contains(1L)) {
                return List.of(item1);
            }
            return List.of(item1, item2);
        });
        when(productService.findByIds(any())).thenReturn(List.of(product));
        when(variantService.findSelectedVariant(any(), any())).thenReturn(Optional.empty());

        SeckillService seckillService = new SeckillService();
        ReflectionTestUtils.setField(seckillService, "campaignRepository", campaignRepo);
        ReflectionTestUtils.setField(seckillService, "itemRepository", itemRepo);
        ReflectionTestUtils.setField(seckillService, "productService", productService);
        ReflectionTestUtils.setField(seckillService, "productVariantService", variantService);

        AdminSeckillController controller = new AdminSeckillController(
                seckillService, mock(AdminRoleService.class), mock(SecurityAuditLogService.class));

        ResponseEntity<Map<String, Long>> summaryResp = controller.summary();
        assertEquals(200, summaryResp.getStatusCodeValue());
        Map<String, Long> summary = summaryResp.getBody();
        assertNotNull(summary);
        assertEquals(5L, summary.get("totalCampaigns"));
        assertEquals(1L, summary.get("draftCampaigns"));
        assertEquals(3L, summary.get("publishedCampaigns"));
        assertEquals(1L, summary.get("pausedCampaigns"));
        assertEquals(1L, summary.get("activeNowCampaigns"));
        assertEquals(1L, summary.get("upcomingCampaigns"));
        assertEquals(1L, summary.get("endedCampaigns"));
        assertEquals(12L, summary.get("totalReservedStock"));
        assertEquals(68L, summary.get("totalRemainingStock"));

        ResponseEntity<?> singleOk = controller.getById(1L);
        assertEquals(200, singleOk.getStatusCodeValue());
        SeckillCampaignResponse campaignDto = assertInstanceOf(SeckillCampaignResponse.class, singleOk.getBody());
        assertEquals(1L, campaignDto.getId());
        assertEquals("ONGOING", campaignDto.getState());

        assertEquals(404, controller.getById(999L).getStatusCodeValue());
        assertEquals(400, controller.getById(0L).getStatusCodeValue());
    }

    @Test
    @SuppressWarnings("unchecked")
    void adminNotificationsSummaryTargetedSendAndCleanupEnforcePermissionsAndSanitize() {
        NotificationMapper notificationMapper = mock(NotificationMapper.class);
        UserMapper userMapper = mock(UserMapper.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.NOTIFICATIONS_BROADCAST_PERMISSION)).thenReturn(true);

        when(notificationMapper.summarizePlatform()).thenReturn(List.of(
                Map.of("notificationType", "ORDER", "totalCount", 12L, "unreadCount", 4L),
                Map.of("notificationType", "PROMOTION", "totalCount", 8L, "unreadCount", 3L)));
        when(userMapper.findExistingIds(List.of(7L, 8L, 99L))).thenReturn(List.of(7L, 8L));
        when(notificationMapper.insertBatch(any())).thenAnswer(inv -> ((List<?>) inv.getArgument(0)).size());
        when(notificationMapper.deleteReadOlderThan(any(LocalDateTime.class))).thenReturn(15);

        NotificationService notificationService = new NotificationService(notificationMapper, userMapper, null);
        AdminController adminController = createAdminController(
                mock(CouponService.class), notificationService, auditLogService, adminRoleService);

        ResponseEntity<Map<String, Object>> summaryResp = adminController.getNotificationSummary();
        assertEquals(200, summaryResp.getStatusCodeValue());
        Map<String, Object> summary = summaryResp.getBody();
        assertNotNull(summary);
        assertEquals(20L, summary.get("totalNotifications"));
        assertEquals(7L, summary.get("unreadNotifications"));
        assertEquals(13L, summary.get("readNotifications"));
        Map<String, Long> byType = (Map<String, Long>) summary.get("byType");
        assertEquals(12L, byType.get("ORDER"));
        assertEquals(8L, byType.get("PROMOTION"));
        assertEquals(0L, byType.get("SYSTEM"));

        AdminNotificationSendRequest sendReq = new AdminNotificationSendRequest();
        sendReq.setUserIds(List.of(7L, 7L, 8L, 99L));
        sendReq.setType("SYSTEM");
        sendReq.setTitle("  Account Notice ");
        sendReq.setMessage("<script>alert(1)</script>Order check complete");
        sendReq.setContentFormat("TEXT");

        MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/admin/notifications/send");
        ResponseEntity<?> sendResp = adminController.sendTargetedNotification(sendReq, adminAuth(1L), httpReq);
        assertEquals(200, sendResp.getStatusCodeValue());
        Map<String, Object> sendBody = (Map<String, Object>) sendResp.getBody();
        assertEquals(3, sendBody.get("requested"));
        assertEquals(2, sendBody.get("sent"));
        assertEquals(List.of(99L), sendBody.get("skippedUserIds"));

        ArgumentCaptor<List<Notification>> batchCaptor = ArgumentCaptor.forClass(List.class);
        verify(notificationMapper).insertBatch(batchCaptor.capture());
        assertEquals(2, batchCaptor.getValue().size());
        assertEquals("Order check complete", batchCaptor.getValue().get(0).getMessage());
        verify(auditLogService).record(
                eq("NOTIFICATION_SEND"), eq("SUCCESS"), any(), eq("NOTIFICATION"), eq(null), any(), any(), any());

        assertEquals(400, adminController.cleanupOldReadNotifications(0, adminAuth(1L), httpReq).getStatusCodeValue());
        ResponseEntity<?> cleanupResp = adminController.cleanupOldReadNotifications(30, adminAuth(1L), httpReq);
        assertEquals(200, cleanupResp.getStatusCodeValue());
        Map<String, Object> cleanupBody = (Map<String, Object>) cleanupResp.getBody();
        assertEquals(15, cleanupBody.get("deleted"));
        assertEquals(30, cleanupBody.get("olderThanDays"));
        verify(auditLogService).record(
                eq("NOTIFICATION_CLEANUP"), eq("SUCCESS"), any(), eq("NOTIFICATION"), eq(null), any(), any(), any());
    }

    @Test
    @SuppressWarnings("unchecked")
    void cartSavedItemsClearAndMoveAllToCartSkipUnavailableCleanly() {
        SavedCartItemRepository savedRepo = mock(SavedCartItemRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        ProductVariantService variantService = mock(ProductVariantService.class);
        CartModule cartModule = mock(CartModule.class);

        SavedCartItem okSaved = new SavedCartItem();
        okSaved.setId(1L);
        okSaved.setUserId(7L);
        okSaved.setProductId(101L);
        okSaved.setQuantity(2);

        SavedCartItem failedSaved = new SavedCartItem();
        failedSaved.setId(2L);
        failedSaved.setUserId(7L);
        failedSaved.setProductId(102L);
        failedSaved.setQuantity(1);

        Product okProduct = new Product();
        okProduct.setId(101L);
        okProduct.setName("Chew Bone");
        okProduct.setPrice(new BigDecimal("12.50"));
        okProduct.setStock(10);
        okProduct.setStatus("ACTIVE");

        Product oosProduct = new Product();
        oosProduct.setId(102L);
        oosProduct.setName("Cat Tower");
        oosProduct.setPrice(new BigDecimal("89.00"));
        oosProduct.setStock(0);
        oosProduct.setStatus("ACTIVE");

        when(savedRepo.findByUserIdOrderByUpdatedAtDescIdDesc(7L))
                .thenReturn(List.of(okSaved, failedSaved))
                .thenReturn(List.of(failedSaved));
        when(productRepo.findAllById(any())).thenReturn(List.of(okProduct, oosProduct));
        when(variantService.findSelectedVariant(any(), any())).thenReturn(Optional.empty());
        doThrow(new IllegalStateException("Insufficient stock"))
                .when(cartModule).addToCart(7L, 102L, 1, null);
        when(cartModule.getCartItems(7L)).thenReturn(List.of());
        when(savedRepo.deleteByUserId(7L)).thenReturn(2);

        SavedCartItemService savedService = new SavedCartItemService(
                savedRepo, productRepo, variantService, cartModule, null);
        CartController controller = new CartController(cartModule, savedService);

        ResponseEntity<Map<String, Object>> moveAllResp = controller.moveAllSavedItemsToCart(userAuth(7L));
        assertEquals(200, moveAllResp.getStatusCodeValue());
        Map<String, Object> moveBody = moveAllResp.getBody();
        assertNotNull(moveBody);
        assertEquals(1, moveBody.get("movedCount"));
        assertEquals(1, moveBody.get("skippedCount"));
        List<Map<String, Object>> skippedItems = (List<Map<String, Object>>) moveBody.get("skippedItems");
        assertEquals(1, skippedItems.size());
        assertEquals(2L, skippedItems.get(0).get("id"));
        assertEquals("Cat Tower", skippedItems.get(0).get("productName"));
        assertEquals("Insufficient stock", skippedItems.get(0).get("reason"));
        verify(savedRepo).deleteByIdAndUserId(1L, 7L);
        verify(savedRepo, never()).deleteByIdAndUserId(2L, 7L);

        ResponseEntity<Map<String, Object>> clearResp = controller.clearMySavedItems(userAuth(7L));
        assertEquals(200, clearResp.getStatusCodeValue());
        assertEquals(2, clearResp.getBody().get("deletedCount"));
        assertEquals(List.of(), clearResp.getBody().get("savedItems"));
        verify(savedRepo).deleteByUserId(7L);
    }

    @Test
    @SuppressWarnings("unchecked")
    void adminCouponBatchStatusEnforcesPermissionAuditsAndReportsMissingIds() {
        CouponRepository couponRepo = mock(CouponRepository.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.COUPONS_WRITE_PERMISSION)).thenReturn(true);

        Coupon c1 = new Coupon();
        c1.setId(10L);
        c1.setStatus("ACTIVE");
        Coupon c2 = new Coupon();
        c2.setId(11L);
        c2.setStatus("ACTIVE");

        when(couponRepo.findAllById(List.of(10L, 11L, 999L))).thenReturn(List.of(c1, c2));

        CouponService couponService = new CouponService(
                couponRepo,
                mock(UserCouponMapper.class),
                mock(UserMapper.class),
                mock(PetBirthdayCouponService.class),
                mock(RuntimeConfigService.class));
        AdminController adminController = createAdminController(
                couponService, mock(NotificationService.class), auditLogService, adminRoleService);

        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/admin/coupons/batch-status");
        CouponBatchStatusRequest invalid = new CouponBatchStatusRequest();
        invalid.setIds(List.of(10L));
        invalid.setStatus("BOGUS");
        assertEquals(400, adminController.batchUpdateCouponStatus(invalid, adminAuth(1L), req).getStatusCodeValue());

        CouponBatchStatusRequest valid = new CouponBatchStatusRequest();
        valid.setIds(List.of(10L, 10L, 11L, 999L));
        valid.setStatus("inactive");
        ResponseEntity<?> resp = adminController.batchUpdateCouponStatus(valid, adminAuth(1L), req);
        assertEquals(200, resp.getStatusCodeValue());
        Map<String, Object> body = (Map<String, Object>) resp.getBody();
        assertEquals(3, body.get("requested"));
        assertEquals(2, body.get("updated"));
        assertEquals(List.of(999L), body.get("missingIds"));
        assertEquals("INACTIVE", body.get("status"));
        assertEquals("INACTIVE", c1.getStatus());
        assertEquals("INACTIVE", c2.getStatus());
        verify(couponRepo).saveAll(any());
        verify(auditLogService).record(
                eq("COUPON_BATCH_STATUS"), eq("SUCCESS"), any(), eq("COUPON"), eq(null), any(), any(), any());
    }

    @Test
    void productQuestionEditOwnEnforcesOwnershipPendingStateAndSanitization() {
        ProductQuestionRepository questionRepo = mock(ProductQuestionRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(eq("product-question.max-question-chars"), anyInt())).thenReturn(500);

        Product product = new Product();
        product.setId(101L);
        product.setName("Paws Feeder");
        User owner = new User();
        owner.setId(7L);

        ProductQuestion pending = new ProductQuestion();
        pending.setId(12L);
        pending.setProduct(product);
        pending.setUser(owner);
        pending.setQuestion("Initial question");

        ProductQuestion answered = new ProductQuestion();
        answered.setId(13L);
        answered.setProduct(product);
        answered.setUser(owner);
        answered.setQuestion("Already answered?");
        answered.setAnswer("Yes, dishwasher safe.");

        when(questionRepo.findById(12L)).thenReturn(Optional.of(pending));
        when(questionRepo.findById(13L)).thenReturn(Optional.of(answered));
        when(questionRepo.findById(999L)).thenReturn(Optional.empty());
        when(questionRepo.save(any(ProductQuestion.class))).thenAnswer(inv -> inv.getArgument(0));

        ProductQuestionServiceImpl service = new ProductQuestionServiceImpl(
                questionRepo,
                mock(ProductRepository.class),
                mock(UserRepository.class),
                runtimeConfig);
        ReflectionTestUtils.setField(service, "helpfulVoteRepository", mock(ProductQuestionHelpfulVoteRepository.class));

        ProductQuestionController controller = new ProductQuestionController(service);

        ProductQuestionCreateRequest body = new ProductQuestionCreateRequest();
        body.setQuestion("<b>Does this</b> fit a medium corgi?");

        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> controller.updateMyQuestion(999L, body, userAuth(7L))).getStatus());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> controller.updateMyQuestion(12L, body, userAuth(99L))).getStatus());
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> controller.updateMyQuestion(13L, body, userAuth(7L))).getStatus());

        ProductQuestionCreateRequest blankAfterStrip = new ProductQuestionCreateRequest();
        blankAfterStrip.setQuestion("<script>alert(1)</script>   ");
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> controller.updateMyQuestion(12L, blankAfterStrip, userAuth(7L))).getStatus());

        ResponseEntity<MyProductQuestionResponse> ok = controller.updateMyQuestion(12L, body, userAuth(7L));
        assertEquals(200, ok.getStatusCodeValue());
        MyProductQuestionResponse dto = ok.getBody();
        assertNotNull(dto);
        assertEquals(12L, dto.getId());
        assertEquals("Does this fit a medium corgi?", dto.getQuestion());
        assertEquals("Paws Feeder", dto.getProductName());
    }

    private AdminController createAdminController(CouponService couponService,
                                                  NotificationService notificationService,
                                                  SecurityAuditLogService auditLogService,
                                                  AdminRoleService adminRoleService) {
        return new AdminController(
                mock(UserService.class),
                mock(OrderService.class),
                mock(OrderItemService.class),
                mock(BrandService.class),
                mock(CategoryService.class),
                mock(ProductService.class),
                mock(ProductQuestionService.class),
                mock(ProductUrlImportService.class),
                mock(ReviewService.class),
                couponService,
                notificationService,
                mock(PetBirthdayCouponService.class),
                mock(PetGalleryService.class),
                mock(PaymentService.class),
                mock(LogisticsCarrierService.class),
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
}
