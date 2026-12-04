package com.example.shop.controller;

import com.example.shop.dto.AdminReviewResponse;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.BrandService;
import com.example.shop.service.CategoryService;
import com.example.shop.service.CouponService;
import com.example.shop.service.LogisticsCarrierService;
import com.example.shop.service.NotificationService;
import com.example.shop.service.OrderItemService;
import com.example.shop.service.OrderService;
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

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminControllerReviewPageTest {
    private final ReviewService reviewService = mock(ReviewService.class);
    private final SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
    private final AdminRoleService adminRoleService = mock(AdminRoleService.class);
    private final RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
    private final AdminController controller = new AdminController(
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
            runtimeConfig
    );

    @Test
    void reviewPageUsesBoundedPagedSearch() {
        AdminReviewResponse row = new AdminReviewResponse();
        row.setId(7L);
        when(runtimeConfig.getInt("admin.reviews.page-max-size", 20)).thenReturn(30);
        when(reviewService.countAdminReviews("PENDING", "needle")).thenReturn(35L);
        when(reviewService.searchAdminReviewResponses("PENDING", "needle", 2, 30)).thenReturn(List.of(row));
        when(reviewService.summarizeAdminReviews("PENDING", "needle")).thenReturn(Map.of("PENDING", 35L));

        ResponseEntity<Map<String, Object>> response = controller.getAllReviews("PENDING", "needle", 99, 500);

        assertEquals(200, response.getStatusCodeValue());
        Map<String, Object> body = assertInstanceOf(Map.class, response.getBody());
        assertEquals(List.of(row), body.get("items"));
        assertEquals(35L, body.get("total"));
        assertEquals(2, body.get("page"));
        assertEquals(30, body.get("size"));
        assertEquals(2, body.get("totalPages"));
        verify(reviewService).countAdminReviews("PENDING", "needle");
        verify(reviewService).searchAdminReviewResponses("PENDING", "needle", 2, 30);
        verify(reviewService).summarizeAdminReviews("PENDING", "needle");
    }

    @Test
    void reviewPageForwardsServerSideQuickFilter() {
        AdminReviewResponse row = new AdminReviewResponse();
        row.setId(9L);
        when(runtimeConfig.getInt("admin.reviews.page-max-size", 20)).thenReturn(20);
        when(reviewService.countAdminReviews(null, null, "LOW_RATING")).thenReturn(1L);
        when(reviewService.searchAdminReviewResponses(null, null, "LOW_RATING", 1, 20)).thenReturn(List.of(row));
        when(reviewService.summarizeAdminReviews(null, null)).thenReturn(Map.of("LOW_RATING", 1L));

        ResponseEntity<Map<String, Object>> response = controller.getAllReviews(null, null, "LOW_RATING", 1, 20);

        assertEquals(200, response.getStatusCodeValue());
        Map<String, Object> body = assertInstanceOf(Map.class, response.getBody());
        assertEquals(List.of(row), body.get("items"));
        assertEquals(1L, body.get("total"));
        verify(reviewService).countAdminReviews(null, null, "LOW_RATING");
        verify(reviewService).searchAdminReviewResponses(null, null, "LOW_RATING", 1, 20);
    }

    @Test
    void batchReviewStatusEnforcesPermissionMaxLimitAndAudits() {
        com.example.shop.entity.User user = new com.example.shop.entity.User();
        user.setId(5L);
        user.setUsername("mod-admin");
        user.setPassword("secret");
        user.setRole("ADMIN");
        org.springframework.security.core.Authentication auth =
                new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                        com.example.shop.security.UserDetailsImpl.build(user),
                        null,
                        com.example.shop.security.UserDetailsImpl.build(user).getAuthorities());
        org.springframework.mock.web.MockHttpServletRequest request =
                new org.springframework.mock.web.MockHttpServletRequest("POST", "/admin/reviews/batch-status");

        when(adminRoleService.hasPermission(5L, AdminRoleService.REVIEWS_MODERATE_PERMISSION)).thenReturn(false);
        org.junit.jupiter.api.Assertions.assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> controller.batchUpdateReviewStatus(Map.of("reviewIds", List.of(1, 2), "status", "APPROVED"), auth, request));

        when(adminRoleService.hasPermission(5L, AdminRoleService.REVIEWS_MODERATE_PERMISSION)).thenReturn(true);
        java.util.List<Integer> tooMany = java.util.stream.IntStream.rangeClosed(1, 101).boxed().collect(java.util.stream.Collectors.toList());
        assertEquals(400, controller.batchUpdateReviewStatus(Map.of("reviewIds", tooMany, "status", "APPROVED"), auth, request).getStatusCodeValue());

        when(reviewService.batchUpdateReviewStatus(List.of(10L, 11L), "APPROVED"))
                .thenReturn(Map.of("status", "APPROVED", "updatedCount", 2, "requestedCount", 2));
        ResponseEntity<?> ok = controller.batchUpdateReviewStatus(Map.of("reviewIds", List.of(10, 11), "status", "APPROVED"), auth, request);
        assertEquals(200, ok.getStatusCodeValue());
        Map<?, ?> body = assertInstanceOf(Map.class, ok.getBody());
        assertEquals("APPROVED", body.get("status"));
        assertEquals(2, body.get("updatedCount"));
        assertEquals(2, body.get("requestedCount"));
        verify(auditLogService).record(
                org.mockito.ArgumentMatchers.eq("REVIEW_BATCH_STATUS"),
                org.mockito.ArgumentMatchers.eq("SUCCESS"),
                org.mockito.ArgumentMatchers.eq(auth),
                org.mockito.ArgumentMatchers.eq("REVIEW"),
                org.mockito.ArgumentMatchers.isNull(),
                org.mockito.ArgumentMatchers.eq(request),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.contains("updated=2"));
    }

    @Test
    void reviewPageForwardsReportedQuickFilter() {
        AdminReviewResponse row = new AdminReviewResponse();
        row.setId(15L);
        when(runtimeConfig.getInt("admin.reviews.page-max-size", 20)).thenReturn(20);
        when(reviewService.countAdminReviews(null, null, "REPORTED")).thenReturn(1L);
        when(reviewService.searchAdminReviewResponses(null, null, "REPORTED", 1, 20)).thenReturn(List.of(row));
        when(reviewService.summarizeAdminReviews(null, null)).thenReturn(Map.of("REPORTED", 1L));

        ResponseEntity<Map<String, Object>> response = controller.getAllReviews(null, null, "REPORTED", 1, 20);

        assertEquals(200, response.getStatusCodeValue());
        Map<String, Object> body = assertInstanceOf(Map.class, response.getBody());
        assertEquals(List.of(row), body.get("items"));
        verify(reviewService).countAdminReviews(null, null, "REPORTED");
        verify(reviewService).searchAdminReviewResponses(null, null, "REPORTED", 1, 20);
    }
}
