package com.example.shop.service;

import com.example.shop.dto.ProductPublicListItemResponse;
import com.example.shop.dto.ProductPublicResponse;
import com.example.shop.dto.ProductReviewsResponse;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.ReviewableOrderResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.Review;
import com.example.shop.entity.ReviewHelpfulVote;
import com.example.shop.entity.User;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.ReviewHelpfulVoteRepository;
import com.example.shop.repository.ReviewRepository;
import com.example.shop.repository.UserRepository;
import com.example.shop.service.impl.ReviewServiceImpl;
import com.example.shop.util.ReviewImageUrlCodec;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import javax.persistence.Transient;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;

class ReviewServiceTest {
    private ReviewRepository reviewRepository;
    private ProductRepository productRepository;
    private OrderRepository orderRepository;
    private OrderItemRepository orderItemRepository;
    private ReviewServiceImpl service;
    private RuntimeConfigService runtimeConfig;

    @BeforeEach
    void setUp() {
        reviewRepository = mock(ReviewRepository.class);
        productRepository = mock(ProductRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        orderRepository = mock(OrderRepository.class);
        orderItemRepository = mock(OrderItemRepository.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        service = new ReviewServiceImpl();
        ReflectionTestUtils.setField(service, "reviewRepository", reviewRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        when(runtimeConfig.getInt("review.max-comment-chars", 1000)).thenReturn(80);
        when(runtimeConfig.getInt("review.max-reply-chars", 1000)).thenReturn(80);
        when(runtimeConfig.getInt("review.max-images", 4)).thenReturn(4);
        when(runtimeConfig.getString("review.image.public-path", "/uploads/reviews")).thenReturn("/uploads/reviews");

        Product product = new Product();
        product.setId(7L);
        product.setStatus("ACTIVE");
        User user = new User();
        user.setId(3L);
        Order order = new Order();
        order.setId(11L);
        order.setUserId(3L);
        order.setStatus("COMPLETED");
        order.setCreatedAt(LocalDateTime.now());

        when(productRepository.findById(7L)).thenReturn(Optional.of(product));
        when(userRepository.findById(3L)).thenReturn(Optional.of(user));
        when(orderRepository.findById(11L)).thenReturn(order);
        when(orderItemRepository.findByOrderIdAndProductId(11L, 7L)).thenReturn(new OrderItem());
        when(reviewRepository.save(any(Review.class))).thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    void normalizesReviewCommentBeforeSaving() {
        Review saved = service.addReview(7L, 3L, 11L, 5, "  Great\tfit\nfor\u0000my dog.  ", List.of());

        assertEquals("Great fit for my dog.", saved.getComment());
        assertEquals("PENDING", saved.getStatus());
        verify(reviewRepository).save(any(Review.class));
    }

    @Test
    void rejectsOverlongReviewCommentBeforeSaving() {
        assertThrows(IllegalArgumentException.class, () -> service.addReview(7L, 3L, 11L, 5, "x".repeat(81), List.of()));
    }

    @Test
    void storesUploadedReviewImageUrls() {
        Review saved = service.addReview(
                7L,
                3L,
                11L,
                5,
                "Great fit",
                List.of("/uploads/reviews/123e4567-e89b-12d3-a456-426614174000.jpg"));

        assertEquals(List.of("/uploads/reviews/123e4567-e89b-12d3-a456-426614174000.jpg"),
                ReviewImageUrlCodec.parse(saved.getImageUrls()));
    }

    @Test
    void averageRatingUsesRepeatableReadReadonlyTransaction() throws NoSuchMethodException {
        Transactional transactional = ReviewServiceImpl.class
                .getMethod("getAverageRating", Long.class)
                .getAnnotation(Transactional.class);

        assertNotNull(transactional);
        assertEquals(true, transactional.readOnly());
        assertEquals(Isolation.REPEATABLE_READ, transactional.isolation());
    }

    @Test
    void publicReviewRatingSurfacesUseBigDecimal() throws Exception {
        assertEquals(BigDecimal.class, ReviewService.class.getMethod("getAverageRating", Long.class).getReturnType());
        assertEquals(BigDecimal.class, Product.class.getDeclaredField("averageRating").getType());
        assertEquals(BigDecimal.class, Product.class.getDeclaredField("positiveRate").getType());
        assertEquals(BigDecimal.class, ProductReviewsResponse.class.getDeclaredField("averageRating").getType());
        assertEquals(BigDecimal.class, ProductPublicResponse.class.getDeclaredField("averageRating").getType());
        assertEquals(BigDecimal.class, ProductPublicResponse.class.getDeclaredField("positiveRate").getType());
        assertEquals(BigDecimal.class, ProductPublicListItemResponse.class.getDeclaredField("averageRating").getType());
        assertEquals(BigDecimal.class, ProductPublicListItemResponse.class.getDeclaredField("positiveRate").getType());
        ProductReviewsResponse response = new ProductReviewsResponse(List.of(), new BigDecimal("4.26"));
        assertEquals(new BigDecimal("4.3"), response.getAverageRating());
    }

    @Test
    void publicReviewReadsDelegateProductVisibilityToReviewQueries() {
        when(reviewRepository.findApprovedPublicByProductId(eq(7L), any()))
                .thenReturn(List.of());
        when(reviewRepository.findPublicByProductIdIncludingUserPending(eq(7L), eq(3L), any()))
                .thenReturn(List.of());
        when(reviewRepository.countApprovedPublicByProductId(7L)).thenReturn(2L);
        when(reviewRepository.countPublicByProductIdIncludingUserPending(7L, 3L)).thenReturn(3L);
        when(reviewRepository.findAverageRatingByProductId(7L)).thenReturn(4.26D);

        assertTrue(service.getPublicReviewsByProductId(7L, null, 0, 10).isEmpty());
        assertTrue(service.getPublicReviewsByProductId(7L, 3L, 0, 10).isEmpty());
        assertEquals(2L, service.countPublicReviewsByProductId(7L, null));
        assertEquals(3L, service.countPublicReviewsByProductId(7L, 3L));
        assertEquals(new BigDecimal("4.3"), service.getAverageRating(7L));

        verify(productRepository, never()).findById(7L);
        verify(reviewRepository).countApprovedPublicByProductId(7L);
        verify(reviewRepository).findAverageRatingByProductId(7L);
    }

    @Test
    void reviewAggregateStatsRemainReadTimeTransientProductFields() throws Exception {
        String reviewServiceSource = Files.readString(
                Path.of("src/main/java/com/example/shop/service/impl/ReviewServiceImpl.java"));
        String productServiceSource = Files.readString(
                Path.of("src/main/java/com/example/shop/service/impl/ProductServiceImpl.java"));

        String addReviewBody = sourceSlice(
                reviewServiceSource,
                "public Review addReview(",
                "private boolean isDuplicateReviewConstraintViolation");
        String updateStatusBody = sourceSlice(
                reviewServiceSource,
                "public Review updateReviewStatus(",
                "public AdminReviewResponse updateReviewStatusForAdmin");

        assertFalse(addReviewBody.contains("findAverageRatingByProductId"));
        assertFalse(addReviewBody.contains("productRepository.save"));
        assertFalse(addReviewBody.contains("updateProductReviewStats"));
        assertFalse(addReviewBody.contains("updateProductScore"));
        assertFalse(updateStatusBody.contains("findAverageRatingByProductId"));
        assertFalse(updateStatusBody.contains("productRepository.save"));
        assertFalse(updateStatusBody.contains("updateProductReviewStats"));
        assertFalse(updateStatusBody.contains("updateProductScore"));
        assertTransientReviewStatField("positiveRate");
        assertTransientReviewStatField("averageRating");
        assertTransientReviewStatField("reviewCount");
        assertTrue(productServiceSource.contains("reviewRepository.summarizeApprovedReviewsByProductIds(productIds)"));
        assertTrue(productServiceSource.contains("product.setAverageRating"));
        assertTrue(productServiceSource.contains("product.setReviewCount"));
    }

    @Test
    void adminReviewSummaryUsesOneAggregateQuery() {
        when(reviewRepository.summarizeAdminReviewMetrics(null, "needle", null))
                .thenReturn(List.<Object[]>of(new Object[] {2L, 3L, 1L, 2L, 4L, 4.25D}));

        java.util.Map<String, Number> summary = service.summarizeAdminReviews(null, "needle");

        assertEquals(2L, summary.get("PENDING"));
        assertEquals(3L, summary.get("APPROVED"));
        assertEquals(1L, summary.get("HIDDEN"));
        assertEquals(2L, summary.get("LOW_RATING"));
        assertEquals(4L, summary.get("NEEDS_REPLY"));
        assertEquals(4.25D, summary.get("AVERAGE_RATING"));
        verify(reviewRepository).summarizeAdminReviewMetrics(null, "needle", null);
        verify(reviewRepository, never()).countAdminReviews(any(), any(), any());
    }

    @Test
    void adminReviewSummaryKeepsSingleStatusFilterSemantics() {
        when(reviewRepository.summarizeAdminReviewMetrics("APPROVED", null, null))
                .thenReturn(List.<Object[]>of(new Object[] {0L, 3L, 0L, 1L, 2L, 4.5D}));

        java.util.Map<String, Number> summary = service.summarizeAdminReviews("approved", null);

        assertEquals(0L, summary.get("PENDING"));
        assertEquals(3L, summary.get("APPROVED"));
        assertEquals(0L, summary.get("HIDDEN"));
        assertEquals(1L, summary.get("LOW_RATING"));
        assertEquals(2L, summary.get("NEEDS_REPLY"));
        assertEquals(4.5D, summary.get("AVERAGE_RATING"));
        verify(reviewRepository).summarizeAdminReviewMetrics("APPROVED", null, null);
    }

    @Test
    void adminReviewSearchEscapesLikeWildcardsBeforeRepositoryQuery() {
        String escapedSearch = "vip!% review!_!!";
        when(reviewRepository.searchAdminReviews(eq("APPROVED"), eq(escapedSearch), isNull(), any()))
                .thenReturn(List.of());

        service.searchAdminReviews("approved", " vip% review_! ", 1, 20);

        verify(reviewRepository).searchAdminReviews(eq("APPROVED"), eq(escapedSearch), isNull(), any());
    }

    @Test
    void duplicateReviewInsertRaceReturnsAlreadyReviewedError() {
        when(reviewRepository.save(any(Review.class)))
                .thenThrow(new DataIntegrityViolationException("Duplicate entry for key 'uk_reviews_product_user_order'"));

        IllegalStateException error = assertThrows(IllegalStateException.class, () -> service.addReview(
                7L,
                3L,
                11L,
                5,
                "Great fit",
                List.of()));

        assertEquals("This product has already been reviewed for this order", error.getMessage());
    }

    @Test
    void rejectsReviewImageUrlsThatWereNotUploaded() {
        assertThrows(IllegalArgumentException.class, () -> service.addReview(
                7L,
                3L,
                11L,
                5,
                "Great fit",
                List.of("/uploads/pet-gallery/123e4567-e89b-12d3-a456-426614174000.jpg")));
    }

    @Test
    void normalizesAdminReplyBeforeSaving() {
        Review review = new Review();
        review.setId(21L);
        when(reviewRepository.findById(21L)).thenReturn(Optional.of(review));

        Review saved = service.replyReview(21L, "  Thanks\nfor\tyour feedback\u0000. ");

        assertEquals("Thanks for your feedback .", saved.getAdminReply());
    }

    @Test
    void rejectsOverlongAdminReplyBeforeSaving() {
        Review review = new Review();
        review.setId(21L);
        when(reviewRepository.findById(21L)).thenReturn(Optional.of(review));

        assertThrows(IllegalArgumentException.class, () -> service.replyReview(21L, "x".repeat(81)));
    }

    @Test
    void queriesReviewableOrdersWithBoundedRepositoryPath() {
        Order eligibleOrder = completedOrder(101L);
        when(runtimeConfig.getInt("review.reviewable-order-max-rows", 50)).thenReturn(50);
        when(orderRepository.findReviewableOrdersByUserAndProduct(any(), any(), any(), any(Integer.class)))
                .thenReturn(List.of(eligibleOrder));

        List<ReviewableOrderResponse> result = service.getReviewableOrders(7L, 3L);

        assertEquals(1, result.size());
        assertEquals(eligibleOrder.getId(), result.get(0).getId());
        verify(orderRepository).findReviewableOrdersByUserAndProduct(any(), any(), any(), any(Integer.class));
        verify(orderItemRepository, never()).findByOrderIds(any());
        verify(orderItemRepository, never()).findByOrderIdAndProductId(any(), any());
        verify(reviewRepository, never()).existsByProduct_IdAndUser_IdAndOrderId(any(), any(), any());
    }

    @Test
    void toggleHelpfulUsesAtomicIncrementDecrementAndSaveAndFlush() {
        ReviewHelpfulVoteRepository voteRepository = mock(ReviewHelpfulVoteRepository.class);
        ReflectionTestUtils.setField(service, "reviewHelpfulVoteRepository", voteRepository);

        Review initial = new Review();
        initial.setId(55L);
        initial.setStatus("APPROVED");
        initial.setHelpfulCount(3);
        Review incremented = new Review();
        incremented.setId(55L);
        incremented.setStatus("APPROVED");
        incremented.setHelpfulCount(4);

        when(reviewRepository.findById(55L)).thenReturn(Optional.of(initial), Optional.of(incremented));
        when(voteRepository.findByReviewIdAndUserId(55L, 9L)).thenReturn(Optional.empty());
        when(reviewRepository.incrementHelpfulCount(55L)).thenReturn(1);

        ReviewHelpfulResponse voted = service.toggleHelpful(55L, 9L);
        assertTrue(voted.isVoted());
        assertEquals(4, voted.getHelpfulCount());
        verify(voteRepository).saveAndFlush(any(ReviewHelpfulVote.class));
        verify(reviewRepository).incrementHelpfulCount(55L);
        verify(reviewRepository, never()).save(any(Review.class));

        // Duplicate insert race must not increment helpful_count
        ReviewHelpfulVoteRepository racedVoteRepo = mock(ReviewHelpfulVoteRepository.class);
        ReflectionTestUtils.setField(service, "reviewHelpfulVoteRepository", racedVoteRepo);
        when(reviewRepository.findById(56L)).thenReturn(Optional.of(initial));
        when(racedVoteRepo.findByReviewIdAndUserId(56L, 9L)).thenReturn(Optional.empty());
        when(racedVoteRepo.saveAndFlush(any(ReviewHelpfulVote.class)))
                .thenThrow(new DataIntegrityViolationException("uk_review_helpful_votes_review_user"));

        ReviewHelpfulResponse raced = service.toggleHelpful(56L, 9L);
        assertTrue(raced.isVoted());
        assertEquals(3, raced.getHelpfulCount());
        verify(reviewRepository, never()).incrementHelpfulCount(56L);

        // Unvote deletes atomically and decrements via atomic SQL query
        ReviewHelpfulVote existingVote = new ReviewHelpfulVote();
        existingVote.setReviewId(55L);
        existingVote.setUserId(9L);
        ReflectionTestUtils.setField(service, "reviewHelpfulVoteRepository", voteRepository);
        when(reviewRepository.findById(55L)).thenReturn(Optional.of(incremented), Optional.of(initial));
        when(voteRepository.findByReviewIdAndUserId(55L, 9L)).thenReturn(Optional.of(existingVote));
        when(voteRepository.deleteByReviewIdAndUserId(55L, 9L)).thenReturn(1);
        when(reviewRepository.decrementHelpfulCount(55L)).thenReturn(1);

        ReviewHelpfulResponse unvoted = service.toggleHelpful(55L, 9L);
        assertFalse(unvoted.isVoted());
        assertEquals(3, unvoted.getHelpfulCount());
        verify(voteRepository).deleteByReviewIdAndUserId(55L, 9L);
        verify(voteRepository).flush();
        verify(reviewRepository).decrementHelpfulCount(55L);
        verify(reviewRepository, never()).save(any(Review.class));
    }

    private Order completedOrder(Long id) {
        Order order = new Order();
        order.setId(id);
        order.setUserId(3L);
        order.setStatus("COMPLETED");
        order.setCreatedAt(LocalDateTime.now());
        return order;
    }

    private static String sourceSlice(String source, String startToken, String endToken) {
        int start = source.indexOf(startToken);
        int end = source.indexOf(endToken, start);
        assertTrue(start >= 0, "Missing source start token: " + startToken);
        assertTrue(end > start, "Missing source end token: " + endToken);
        return source.substring(start, end);
    }

    private static void assertTransientReviewStatField(String fieldName) throws NoSuchFieldException {
        assertNotNull(Product.class.getDeclaredField(fieldName).getAnnotation(Transient.class));
    }
}
