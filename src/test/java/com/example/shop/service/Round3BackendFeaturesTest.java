package com.example.shop.service;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.controller.AdminController;
import com.example.shop.controller.LoyaltyController;
import com.example.shop.controller.NotificationController;
import com.example.shop.controller.OrderController;
import com.example.shop.controller.ProductQuestionController;
import com.example.shop.dto.NotificationSummaryResponse;
import com.example.shop.dto.ProductQuestionHelpfulResponse;
import com.example.shop.dto.ProductQuestionPublicResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.LoyaltyLedger;
import com.example.shop.entity.Notification;
import com.example.shop.entity.Order;
import com.example.shop.entity.Product;
import com.example.shop.entity.ProductQuestion;
import com.example.shop.entity.ProductQuestionHelpfulVote;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.LoyaltyAccountRepository;
import com.example.shop.repository.LoyaltyLedgerRepository;
import com.example.shop.repository.NotificationMapper;
import com.example.shop.repository.OrderInternalNoteRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductQuestionHelpfulVoteRepository;
import com.example.shop.repository.ProductQuestionRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SecurityAuditLogMapper;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.impl.ProductQuestionServiceImpl;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class Round3BackendFeaturesTest {

    @Test
    void orderCancelReturnAndCustomerTimelineWorkWithoutLeakingInternalNotes() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        OrderInternalNoteRepository noteRepository = mock(OrderInternalNoteRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        SecurityAuditLogMapper auditLogMapper = mock(SecurityAuditLogMapper.class);

        OrderTimelineService timelineService = new OrderTimelineService();
        ReflectionTestUtils.setField(timelineService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(timelineService, "orderInternalNoteRepository", noteRepository);
        ReflectionTestUtils.setField(timelineService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(timelineService, "securityAuditLogMapper", auditLogMapper);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "orderTimelineService", timelineService);

        Order order = new Order();
        order.setId(51L);
        order.setOrderNo("ORD-51");
        order.setUserId(7L);
        order.setCustomerUsername("mia_hidden");
        order.setStatus("RETURN_REQUESTED");
        order.setReturnReason("Size too small");
        order.setCreatedAt(LocalDateTime.of(2026, 5, 1, 9, 0));
        order.setReturnRequestedAt(LocalDateTime.of(2026, 5, 3, 14, 0));

        when(orderRepository.findById(51L)).thenReturn(order);
        when(orderRepository.cancelReturnIfCurrent(51L, "RETURN_REQUESTED")).thenReturn(1);

        assertThrows(IllegalStateException.class, () -> orderService.cancelReturn(51L, 999L));
        assertTrue(orderService.cancelReturn(51L, 7L));
        verify(orderRepository).cancelReturnIfCurrent(51L, "RETURN_REQUESTED");
        verify(orderItemRepository).resetReturnedQuantitiesByOrderId(51L);

        List<Map<String, Object>> timeline = orderService.getCustomerTimeline(51L);
        assertEquals(2, timeline.size());
        assertEquals("ORDER_CREATED", timeline.get(0).get("type"));
        assertEquals("ORDER", timeline.get(0).get("source"));
        assertEquals("CUSTOMER", timeline.get(0).get("actor"));
        assertEquals("RETURN_REQUESTED", timeline.get(1).get("type"));
        assertEquals("CUSTOMER", timeline.get(1).get("actor"));
        verify(noteRepository, never()).findByOrderIdOrderByCreatedAtAscIdAsc(any());
        verifyNoInteractions(auditLogMapper);
    }

    @Test
    void orderControllerExposesReturnCancelAndCustomerTimeline() throws Exception {
        OrderModule orderModule = mock(OrderModule.class);
        OrderItemService orderItemService = mock(OrderItemService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        IpBlacklistService ipBlacklistService = mock(IpBlacklistService.class);
        OrderController controller = new OrderController(orderModule, orderItemService, auditLogService, ipBlacklistService);
        ReflectionTestUtils.setField(controller, "guestAccessRateLimitService", mock(GuestAccessRateLimitService.class));

        Order before = new Order();
        before.setId(51L);
        before.setUserId(7L);
        before.setStatus("RETURN_REQUESTED");
        Order after = new Order();
        after.setId(51L);
        after.setUserId(7L);
        after.setStatus("COMPLETED");

        when(orderModule.getOrderById(51L)).thenReturn(before, after);
        when(orderModule.cancelReturn(51L, 7L)).thenReturn(true);
        when(orderModule.getCustomerTimeline(51L)).thenReturn(List.of(
                Map.of("type", "ORDER_CREATED", "source", "ORDER", "title", "Order created", "actor", "CUSTOMER")));

        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(new ApiErrorResponseFactory(), mock(SystemAlertService.class)))
                .build();

        mockMvc.perform(post("/orders/51/return-cancel").principal(userAuth(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("COMPLETED"));

        when(orderModule.getOrderById(51L)).thenReturn(after);
        mockMvc.perform(get("/orders/51/timeline").principal(userAuth(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].type").value("ORDER_CREATED"))
                .andExpect(jsonPath("$[0].source").value("ORDER"));

        String securityConfig = Files.readString(Path.of("src/main/java/com/example/shop/config/SecurityConfig.java"), StandardCharsets.UTF_8);
        assertTrue(securityConfig.contains("/orders/guest/*/return-cancel"));
        assertTrue(securityConfig.contains("/orders/guest/*/timeline"));
    }

    @Test
    void productQuestionHelpfulVoteToggleAndSortSearchWork() throws Exception {
        ProductQuestionRepository questionRepo = mock(ProductQuestionRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        ProductQuestionHelpfulVoteRepository voteRepo = mock(ProductQuestionHelpfulVoteRepository.class);

        when(runtimeConfig.getInt("product-question.public-max-rows", 20)).thenReturn(20);

        ProductQuestionServiceImpl service = new ProductQuestionServiceImpl(questionRepo, productRepo, userRepo, runtimeConfig);
        ReflectionTestUtils.setField(service, "helpfulVoteRepository", voteRepo);

        Product p = new Product();
        p.setId(7L);
        p.setStatus("ACTIVE");
        ProductQuestion q = new ProductQuestion();
        q.setId(31L);
        q.setProduct(p);
        q.setQuestion("Is the cushion washable?");
        q.setAnswer("Yes, cold wash.");
        q.setHelpfulCount(2);

        when(questionRepo.findAnsweredByProductIdHelpfulOrder(eq(7L), eq("washable"), any(Pageable.class)))
                .thenReturn(List.of(q));
        ProductQuestionHelpfulVote existingVote = new ProductQuestionHelpfulVote();
        existingVote.setQuestionId(31L);
        existingVote.setUserId(9L);
        when(voteRepo.findByUserIdAndQuestionIdIn(eq(9L), eq(List.of(31L)))).thenReturn(List.of(existingVote));

        List<ProductQuestionPublicResponse> sorted = service.getPublicByProductId(7L, 9L, "helpful", "washable");
        assertEquals(1, sorted.size());
        assertEquals(2, sorted.get(0).getHelpfulCount());
        assertTrue(sorted.get(0).isUserHasVotedHelpful());

        when(questionRepo.findById(31L)).thenReturn(Optional.of(q));
        when(voteRepo.findByQuestionIdAndUserId(31L, 12L)).thenReturn(Optional.empty());
        when(questionRepo.incrementHelpfulCount(31L)).thenReturn(1);
        q.setHelpfulCount(3);
        ProductQuestionHelpfulResponse voted = service.toggleHelpful(31L, 12L);
        assertTrue(voted.isHelpful());
        assertEquals(3, voted.getHelpfulCount());
        verify(voteRepo).saveAndFlush(any(ProductQuestionHelpfulVote.class));

        when(voteRepo.findByQuestionIdAndUserId(31L, 9L)).thenReturn(Optional.of(existingVote));
        when(voteRepo.deleteByQuestionIdAndUserId(31L, 9L)).thenReturn(1);
        when(questionRepo.decrementHelpfulCount(31L)).thenReturn(1);
        q.setHelpfulCount(2);
        ProductQuestionHelpfulResponse unvoted = service.toggleHelpful(31L, 9L);
        assertFalse(unvoted.isHelpful());
        assertEquals(2, unvoted.getHelpfulCount());

        ProductQuestionController controller = new ProductQuestionController(service);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(new ApiErrorResponseFactory(), mock(SystemAlertService.class)))
                .build();
        mockMvc.perform(get("/product-questions/product/7")
                        .param("sort", "helpful")
                        .param("search", "washable")
                        .principal(userAuth(9L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(31))
                .andExpect(jsonPath("$[0].userHasVotedHelpful").value(true));
    }

    @Test
    void notificationsFilterSummaryAndClearReadWork() throws Exception {
        NotificationMapper mapper = mock(NotificationMapper.class);
        NotificationService service = new NotificationService(mapper, mock(UserMapper.class), null);

        Notification orderNotice = new Notification();
        orderNotice.setId(81L);
        orderNotice.setUserId(7L);
        orderNotice.setType("ORDER");
        orderNotice.setTitle("Shipped");
        orderNotice.setMessage("On the way");
        orderNotice.setIsRead(false);

        when(mapper.findByUserIdFilteredPage(7L, "ORDER", true, 20, 0)).thenReturn(List.of(orderNotice));
        when(mapper.summarizeByUserId(7L)).thenReturn(List.of(
                Map.of("notificationType", "ORDER", "totalCount", 4L, "unreadCount", 2L),
                Map.of("notificationType", "PROMOTION", "totalCount", 1L, "unreadCount", 0L)));
        when(mapper.deleteReadByUserId(7L)).thenReturn(3);

        NotificationSummaryResponse summary = service.getNotificationSummary(7L);
        assertEquals(5L, summary.getTotal());
        assertEquals(2L, summary.getUnread());
        assertEquals(4L, summary.getByType().get("ORDER"));
        assertEquals(2L, summary.getUnreadByType().get("ORDER"));
        assertEquals(0L, summary.getUnreadByType().get("PROMOTION"));

        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new NotificationController(service))
                .setControllerAdvice(new GlobalApiExceptionHandler(new ApiErrorResponseFactory(), mock(SystemAlertService.class)))
                .build();

        mockMvc.perform(get("/notifications/me")
                        .param("type", "order")
                        .param("unreadOnly", "true")
                        .principal(userAuth(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(81))
                .andExpect(jsonPath("$[0].type").value("ORDER"));

        mockMvc.perform(get("/notifications/me/summary").principal(userAuth(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(5))
                .andExpect(jsonPath("$.unread").value(2))
                .andExpect(jsonPath("$.byType.ORDER").value(4));

        mockMvc.perform(delete("/notifications/me/read").principal(userAuth(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.deletedCount").value(3));
    }

    @Test
    void loyaltyLedgerSupportsPaginationAndEventFiltering() {
        LoyaltyLedgerRepository ledgerRepo = mock(LoyaltyLedgerRepository.class);
        LoyaltyService loyaltyService = new LoyaltyService(
                mock(LoyaltyAccountRepository.class),
                ledgerRepo,
                mock(CouponRepository.class),
                mock(UserCouponMapper.class),
                mock(UserRepository.class));

        LoyaltyLedger row = new LoyaltyLedger();
        row.setId(9L);
        row.setUserId(18L);
        row.setEventType(LoyaltyService.EVENT_ORDER_EARN);
        row.setDeltaPoints(150);
        row.setBalanceAfter(900);
        row.setDescription("Earned from ORD-1");
        row.setCreatedAt(LocalDateTime.of(2026, 5, 2, 11, 0));

        when(ledgerRepo.findByUserIdAndEventTypeOrderByCreatedAtDescIdDesc(
                eq(18L), eq(LoyaltyService.EVENT_ORDER_EARN), eq(PageRequest.of(0, 10))))
                .thenReturn(new PageImpl<>(List.of(row), PageRequest.of(0, 10), 1));

        LoyaltyController controller = new LoyaltyController(loyaltyService);
        ResponseEntity<Map<String, Object>> response = controller.getMyLoyaltyLedger(0, 10, "order_earn", userAuth(18L));
        assertEquals(200, response.getStatusCodeValue());
        Map<String, Object> body = assertInstanceOf(Map.class, response.getBody());
        assertEquals(1L, body.get("total"));
        assertEquals(false, body.get("hasNext"));

        ResponseStatusException badType = assertThrows(
                ResponseStatusException.class,
                () -> controller.getMyLoyaltyLedger(0, 10, "BOGUS_EVENT", userAuth(18L)));
        assertEquals(HttpStatus.BAD_REQUEST, badType.getStatus());
    }

    @Test
    void adminCouponStatusToggleAndAfterSalesSummaryWork() {
        CouponRepository couponRepo = mock(CouponRepository.class);
        CouponService couponService = new CouponService(
                couponRepo,
                mock(UserCouponMapper.class),
                mock(UserMapper.class),
                mock(PetBirthdayCouponService.class),
                mock(RuntimeConfigService.class));

        Coupon existing = new Coupon();
        existing.setId(44L);
        existing.setName("Spring 15%");
        existing.setStatus("ACTIVE");
        when(couponRepo.findById(44L)).thenReturn(Optional.of(existing));
        when(couponRepo.save(any(Coupon.class))).thenAnswer(inv -> inv.getArgument(0));

        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.COUPONS_WRITE_PERMISSION)).thenReturn(true);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        OrderService orderService = mock(OrderService.class);
        when(orderService.countAdminOrderSummary(null)).thenReturn(Map.of("NEEDS_ACTION", 2L));
        when(orderService.countAdminOrders(null, null, "AFTER_SALES")).thenReturn(0);
        when(orderService.searchAdminOrders(null, null, "AFTER_SALES", 1, 20)).thenReturn(List.of());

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
                couponService,
                mock(NotificationService.class),
                mock(PetBirthdayCouponService.class),
                mock(PetGalleryService.class),
                mock(PaymentService.class),
                mock(LogisticsCarrierService.class),
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                mock(RuntimeConfigService.class));

        ResponseEntity<?> toggled = adminController.updateCouponStatus(
                44L,
                Map.of("status", "inactive"),
                adminAuth(1L),
                new MockHttpServletRequest("PUT", "/admin/coupons/44/status"));
        assertEquals(200, toggled.getStatusCodeValue());
        Coupon updated = assertInstanceOf(Coupon.class, toggled.getBody());
        assertEquals("INACTIVE", updated.getStatus());
        verify(auditLogService).record(
                eq("COUPON_STATUS"), eq("SUCCESS"), any(), eq("COUPON"), eq(44L), any(), any(), any());

        ResponseEntity<Map<String, Object>> ordersPage = adminController.getOrdersPage(
                null, null, "AFTER_SALES", null, null, 1, 20);
        assertEquals(200, ordersPage.getStatusCodeValue());
        Map<?, ?> summary = assertInstanceOf(Map.class, ordersPage.getBody().get("summary"));
        assertEquals(0L, summary.get("AFTER_SALES"));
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
