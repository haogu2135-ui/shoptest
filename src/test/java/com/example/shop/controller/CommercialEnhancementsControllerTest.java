package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.dto.ProductReviewSummaryResponse;
import com.example.shop.dto.PublicReviewResponse;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.SearchSuggestResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.UserCoupon;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.BrandService;
import com.example.shop.service.CategoryService;
import com.example.shop.service.CouponService;
import com.example.shop.service.GuestAccessRateLimitService;
import com.example.shop.service.IpBlacklistService;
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
import com.example.shop.service.ReviewImageService;
import com.example.shop.service.ReviewService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SystemAlertService;
import com.example.shop.service.UserService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class CommercialEnhancementsControllerTest {

    private final GlobalApiExceptionHandler advice = new GlobalApiExceptionHandler(
            new ApiErrorResponseFactory(),
            mock(SystemAlertService.class));

    private UsernamePasswordAuthenticationToken customerAuth(Long userId) {
        UserDetailsImpl user = new UserDetailsImpl(
                userId, "petlover", "petlover@example.com", "ACTIVE", "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities());
    }

    @Test
    void searchSuggestReturnsEmptyForBlankQueryAndClampsLimit() throws Exception {
        ProductService productService = mock(ProductService.class);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new SearchController(productService))
                .setControllerAdvice(advice)
                .build();

        mvc.perform(get("/search/suggest").param("q", "   "))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.keywords").isEmpty())
                .andExpect(jsonPath("$.categories").isEmpty())
                .andExpect(jsonPath("$.products").isEmpty());
        verify(productService, never()).suggest(any(), anyInt());

        SearchSuggestResponse response = new SearchSuggestResponse(
                List.of("Feeder", "Smart Feeder"),
                List.of(new SearchSuggestResponse.CategorySuggestion(3L, "Feeders", "/cat.png", 12)),
                List.of(new SearchSuggestResponse.ProductSuggestion(
                        11L, "Smart Feeder", new BigDecimal("899.00"), new BigDecimal("1099.00"),
                        new BigDecimal("899.00"), "/p.png", "PetTech", new BigDecimal("4.8"), new BigDecimal("4.8"), 15))
        );
        when(productService.suggest("feeder", 20)).thenReturn(response);

        mvc.perform(get("/search/suggest").param("q", "feeder").param("limit", "99"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.keywords[0]").value("Feeder"))
                .andExpect(jsonPath("$.categories[0].id").value(3))
                .andExpect(jsonPath("$.categories[0].productCount").value(12))
                .andExpect(jsonPath("$.products[0].id").value(11))
                .andExpect(jsonPath("$.products[0].rating").value(4.8))
                .andExpect(jsonPath("$.products[0].stock").value(15));
    }

    @Test
    void searchAndProductsForwardNewCatalogFiltersAndRejectInvalidMinRating() throws Exception {
        ProductService productService = mock(ProductService.class);
        when(productService.findPublicProductPage(any(ProductListQuery.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 24), 0));

        ProductController productController = new ProductController();
        ReflectionTestUtils.setField(productController, "productService", productService);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new SearchController(productService), productController)
                .setControllerAdvice(advice)
                .build();

        mvc.perform(get("/search")
                        .param("q", "")
                        .param("brand", "PetTech")
                        .param("inStockOnly", "true")
                        .param("minRating", "4.5"))
                .andExpect(status().isOk());

        ArgumentCaptor<ProductListQuery> captor = ArgumentCaptor.forClass(ProductListQuery.class);
        verify(productService).findPublicProductPage(captor.capture());
        assertEquals("PetTech", captor.getValue().getBrand());
        assertEquals(Boolean.TRUE, captor.getValue().getInStockOnly());
        assertEquals(new BigDecimal("4.5"), captor.getValue().getMinRating());

        mvc.perform(get("/products").param("minRating", "5.5"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("minRating must be between 0 and 5"));
    }

    @Test
    void reviewEndpointsSupportFiltersSummaryAndHelpfulToggle() throws Exception {
        ReviewService reviewService = mock(ReviewService.class);
        ReviewController reviewController = new ReviewController(reviewService, mock(ReviewImageService.class));
        ProductReviewAliasController aliasController = new ProductReviewAliasController(reviewService);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(reviewController, aliasController)
                .setControllerAdvice(advice)
                .build();

        PublicReviewResponse item = new PublicReviewResponse();
        item.setId(50L);
        item.setProductId(7L);
        item.setRating(5);
        item.setHelpfulCount(4);
        item.setUserHasVoted(true);

        when(reviewService.getPublicReviewsByProductId(7L, 9L, 0, 20, 5, true, "helpful"))
                .thenReturn(List.of(item));
        when(reviewService.countPublicReviewsByProductId(7L, 9L, 5, true)).thenReturn(1L);
        when(reviewService.getAverageRating(7L)).thenReturn(new BigDecimal("4.7"));

        mvc.perform(get("/reviews/product/7")
                        .principal(customerAuth(9L))
                        .param("rating", "5")
                        .param("withPhotos", "true")
                        .param("sort", "helpful"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reviews[0].helpfulCount").value(4))
                .andExpect(jsonPath("$.reviews[0].userHasVoted").value(true))
                .andExpect(jsonPath("$.total").value(1));

        mvc.perform(get("/reviews/product/7").param("rating", "6"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/reviews/product/7").param("sort", "bogus"))
                .andExpect(status().isBadRequest());

        ProductReviewSummaryResponse summary = new ProductReviewSummaryResponse(
                7L, 10L, new BigDecimal("4.6"), 4L,
                Map.of("5", 7L, "4", 2L, "3", 1L));
        when(reviewService.getProductReviewSummary(7L)).thenReturn(summary);

        mvc.perform(get("/reviews/product/7/summary"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalCount").value(10))
                .andExpect(jsonPath("$.averageRating").value(4.6))
                .andExpect(jsonPath("$.withPhotosCount").value(4))
                .andExpect(jsonPath("$.distribution.5").value(7))
                .andExpect(jsonPath("$.distribution.1").value(0));

        mvc.perform(get("/products/7/reviews/summary"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalCount").value(10));

        when(reviewService.toggleHelpful(50L, 9L)).thenReturn(new ReviewHelpfulResponse(50L, 5, true));
        mvc.perform(post("/reviews/50/helpful").principal(customerAuth(9L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reviewId").value(50))
                .andExpect(jsonPath("$.helpfulCount").value(5))
                .andExpect(jsonPath("$.voted").value(true));

        when(reviewService.toggleHelpful(999L, 9L))
                .thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found"));
        mvc.perform(post("/reviews/999/helpful").principal(customerAuth(9L)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Review not found"));
    }

    @Test
    void couponRedeemCodeEndpointReturnsClaimedCouponAndMapsErrors() throws Exception {
        CouponService couponService = mock(CouponService.class);
        OrderService orderService = mock(OrderService.class);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new CouponController(couponService, orderService))
                .setControllerAdvice(advice)
                .build();

        UserCoupon claimed = new UserCoupon();
        claimed.setId(88L);
        claimed.setCouponId(12L);
        claimed.setCouponName("Welcome 10%");
        claimed.setCode("WELCOME10");
        claimed.setStatus("UNUSED");
        when(couponService.redeemByCode("welcome10", 9L)).thenReturn(claimed);

        mvc.perform(post("/coupons/me/redeem-code")
                        .principal(customerAuth(9L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"welcome10\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(88))
                .andExpect(jsonPath("$.code").value("WELCOME10"))
                .andExpect(jsonPath("$.couponName").value("Welcome 10%"));

        when(couponService.redeemByCode("NOPE", 9L))
                .thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found"));
        mvc.perform(post("/coupons/me/redeem-code")
                        .principal(customerAuth(9L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"NOPE\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Coupon code not found"));

        when(couponService.redeemByCode("DUP", 9L))
                .thenThrow(new ResponseStatusException(HttpStatus.CONFLICT, "Coupon has already been claimed"));
        mvc.perform(post("/coupons/me/redeem-code")
                        .principal(customerAuth(9L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"DUP\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Coupon has already been claimed"));
    }

    @Test
    void checkoutAndGuestCheckoutAcceptCustomerNoteAndRejectTooLong() throws Exception {
        OrderService orderService = mock(OrderService.class);
        OrderController orderController = new OrderController(
                orderService,
                mock(OrderItemService.class),
                mock(SecurityAuditLogService.class),
                mock(IpBlacklistService.class));
        ReflectionTestUtils.setField(orderController, "guestAccessRateLimitService", mock(GuestAccessRateLimitService.class));

        MockMvc mvc = MockMvcBuilders.standaloneSetup(orderController)
                .setControllerAdvice(advice)
                .build();

        Order created = new Order();
        created.setId(77L);
        created.setOrderNo("ORD000000000077");
        created.setCustomerNote("Leave with security guard");
        when(orderService.checkout(any(CheckoutRequest.class), isNull())).thenReturn(created);
        when(orderService.guestCheckout(any(GuestCheckoutRequest.class), isNull())).thenReturn(created);

        mvc.perform(post("/orders/checkout/me")
                        .principal(customerAuth(9L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"cartItemIds\":[1],\"shippingAddress\":\"Av Reforma 123\",\"recipientName\":\"Ana\",\"recipientPhone\":\"+525512345678\",\"paymentMethod\":\"STRIPE\",\"customerNote\":\"Leave with security guard\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.customerNote").value("Leave with security guard"));

        String oversizedNote = "a".repeat(501);
        mvc.perform(post("/orders/checkout/guest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"guestEmail\":\"ana@example.com\",\"guestName\":\"Ana\",\"guestPhone\":\"+525512345678\",\"shippingAddress\":\"Av Reforma 123\",\"paymentMethod\":\"STRIPE\",\"items\":[{\"productId\":1,\"quantity\":1}],\"customerNote\":\"" + oversizedNote + "\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void adminDashboardSupportsDaysRangeParamAndClampsCleanly() throws Exception {
        UserService userService = mock(UserService.class);
        OrderService orderService = mock(OrderService.class);
        OrderItemService orderItemService = mock(OrderItemService.class);
        ProductService productService = mock(ProductService.class);
        AdminController adminController = new AdminController(
                userService, orderService, orderItemService, mock(BrandService.class), mock(CategoryService.class),
                productService, mock(ProductQuestionService.class), mock(ProductUrlImportService.class),
                mock(ReviewService.class), mock(CouponService.class), mock(NotificationService.class),
                mock(PetBirthdayCouponService.class), mock(PetGalleryService.class), mock(PaymentService.class),
                mock(LogisticsCarrierService.class), mock(SecurityAuditLogService.class), mock(AdminRoleService.class),
                mock(PaymentRepository.class), mock(RuntimeConfigService.class));

        when(productService.countDashboardProductSummary()).thenReturn(Map.of("totalProducts", 5L));
        when(orderService.getDashboardOrderStats(isNull(), eq(30), eq(5)))
                .thenReturn(Map.of("totalOrders", 20L, "salesTrend", List.of()));
        when(orderService.getDashboardOrderStats(isNull(), eq(31), eq(5)))
                .thenReturn(Map.of("totalOrders", 20L, "salesTrend", List.of()));
        when(orderService.dashboardRevenueStatuses()).thenReturn(List.of("COMPLETED"));
        when(orderItemService.getTopProductsByPaidStatuses(any(), eq(8))).thenReturn(List.of());
        when(productService.findLowStockProducts(8)).thenReturn(List.of());
        when(userService.count()).thenReturn(12L);

        MockMvc mvc = MockMvcBuilders.standaloneSetup(adminController)
                .setControllerAdvice(advice)
                .build();

        mvc.perform(get("/admin/dashboard").param("days", "30"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days").value(30))
                .andExpect(jsonPath("$.totalOrders").value(20));

        mvc.perform(get("/admin/dashboard").param("days", "999"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days").value(365));

        verify(orderService).getDashboardOrderStats(isNull(), eq(30), eq(5));
        verify(orderService).getDashboardOrderStats(isNull(), eq(31), eq(5));
        assertTrue(true);
    }
}
