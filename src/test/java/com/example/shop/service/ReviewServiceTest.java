package com.example.shop.service;

import com.example.shop.dto.MyReviewItemResponse;
import com.example.shop.dto.ProductPublicListItemResponse;
import com.example.shop.dto.ProductPublicResponse;
import com.example.shop.dto.ProductReviewsResponse;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.ReviewReportResponse;
import com.example.shop.dto.ReviewableOrderResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.Review;
import com.example.shop.entity.ReviewHelpfulVote;
import com.example.shop.entity.ReviewReport;
import com.example.shop.entity.User;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.ReviewHelpfulVoteRepository;
import com.example.shop.repository.ReviewReportRepository;
import com.example.shop.repository.ReviewRepository;
import com.example.shop.repository.UserRepository;
import com.example.shop.service.impl.ReviewServiceImpl;
import com.example.shop.util.ReviewImageUrlCodec;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import javax.persistence.Column;
import javax.persistence.Transient;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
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
        when(runtimeConfig.getInt("review.edit-window-days", 30)).thenReturn(30);
        when(runtimeConfig.getBoolean("review.edit-requires-remoderation", true)).thenReturn(true);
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
    void productRatingStatsArePersistedAndSyncedOnReviewMutations() throws Exception {
        String reviewServiceSource = Files.readString(
                Path.of("src/main/java/com/example/shop/service/impl/ReviewServiceImpl.java"));
        String productServiceSource = Files.readString(
                Path.of("src/main/java/com/example/shop/service/impl/ProductServiceImpl.java"));

        String updateStatusBody = sourceSlice(
                reviewServiceSource,
                "public Review updateReviewStatus(",
                "private void evictProductCache");

        assertTrue(updateStatusBody.contains("syncProductRatingStats("));
        assertTrue(reviewServiceSource.contains("productRepository.syncRatingStatsByProductId(productId)"));
        assertPersistedReviewStatField("positiveRate", "positive_rate");
        assertPersistedReviewStatField("averageRating", "average_rating");
        assertPersistedReviewStatField("reviewCount", "review_count");
        assertFalse(productServiceSource.contains("approvedAverageRatingExpression"));
        assertFalse(productServiceSource.contains("approvedReviewCountExpression"));
        assertFalse(productServiceSource.contains("approvedPositiveRateExpression"));
        assertTrue(productServiceSource.contains("root.<BigDecimal>get(\"averageRating\")"));
        assertTrue(productServiceSource.contains("root.<Integer>get(\"reviewCount\")"));
        assertTrue(productServiceSource.contains("root.<BigDecimal>get(\"positiveRate\")"));
    }

    @Test
    void updateOwnReviewUpdatesFieldsRemoderatesAndSyncsProductRatingStats() {
        ProductService productService = mock(ProductService.class);
        ReflectionTestUtils.setField(service, "productService", productService);

        Product product = new Product();
        product.setId(7L);
        User user = new User();
        user.setId(3L);
        Review review = new Review();
        review.setId(44L);
        review.setProduct(product);
        review.setUser(user);
        review.setRating(5);
        review.setComment("Original");
        review.setImageUrls("[\"/uploads/reviews/123e4567-e89b-12d3-a456-426614174000.jpg\"]");
        review.setStatus("APPROVED");
        review.setCreatedAt(LocalDateTime.now().minusDays(5));

        when(reviewRepository.findById(44L)).thenReturn(Optional.of(review));

        Review updated = service.updateOwnReview(44L, 3L, 4, "  Updated comment  ", null);

        assertEquals(4, updated.getRating());
        assertEquals("Updated comment", updated.getComment());
        assertEquals("PENDING", updated.getStatus());
        assertNotNull(updated.getUpdatedAt());
        assertEquals("[\"/uploads/reviews/123e4567-e89b-12d3-a456-426614174000.jpg\"]", updated.getImageUrls());
        verify(productRepository).syncRatingStatsByProductId(7L);
        verify(productService).evictProductCache(7L);

        when(runtimeConfig.getBoolean("review.edit-requires-remoderation", true)).thenReturn(false);
        review.setStatus("APPROVED");
        Review keptApproved = service.updateOwnReview(44L, 3L, 5, "Second edit", List.of());
        assertEquals("APPROVED", keptApproved.getStatus());
        assertTrue(ReviewImageUrlCodec.parse(keptApproved.getImageUrls()).isEmpty());
    }

    @Test
    void updateOwnReviewEnforcesOwnershipHiddenStateAndEditWindow() {
        Product product = new Product();
        product.setId(7L);
        User owner = new User();
        owner.setId(3L);

        Review review = new Review();
        review.setId(45L);
        review.setProduct(product);
        review.setUser(owner);
        review.setStatus("APPROVED");
        review.setCreatedAt(LocalDateTime.now().minusDays(2));
        when(reviewRepository.findById(45L)).thenReturn(Optional.of(review));

        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> service.updateOwnReview(45L, 99L, 4, "Hijack", List.of()));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());

        review.setStatus("HIDDEN");
        ResponseStatusException hidden = assertThrows(
                ResponseStatusException.class,
                () -> service.updateOwnReview(45L, 3L, 4, "Edit hidden", List.of()));
        assertEquals(HttpStatus.CONFLICT, hidden.getStatus());

        review.setStatus("APPROVED");
        review.setCreatedAt(LocalDateTime.now().minusDays(31));
        ResponseStatusException expired = assertThrows(
                ResponseStatusException.class,
                () -> service.updateOwnReview(45L, 3L, 4, "Too late", List.of()));
        assertEquals(HttpStatus.CONFLICT, expired.getStatus());
    }

    @Test
    void deleteOwnReviewRemovesVotesAndReviewAndSyncsStats() {
        ReviewHelpfulVoteRepository voteRepository = mock(ReviewHelpfulVoteRepository.class);
        ProductService productService = mock(ProductService.class);
        ReflectionTestUtils.setField(service, "reviewHelpfulVoteRepository", voteRepository);
        ReflectionTestUtils.setField(service, "productService", productService);

        Product product = new Product();
        product.setId(7L);
        User owner = new User();
        owner.setId(3L);
        Review review = new Review();
        review.setId(46L);
        review.setProduct(product);
        review.setUser(owner);
        review.setStatus("APPROVED");

        when(reviewRepository.findById(46L)).thenReturn(Optional.of(review));

        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> service.deleteOwnReview(46L, 99L));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());

        service.deleteOwnReview(46L, 3L);

        verify(voteRepository).deleteByReviewId(46L);
        verify(reviewRepository).delete(review);
        verify(productRepository).syncRatingStatsByProductId(7L);
        verify(productService).evictProductCache(7L);
    }

    @Test
    void updateReviewStatusSyncsDenormalizedProductRatingStats() {
        ProductService productService = mock(ProductService.class);
        ReflectionTestUtils.setField(service, "productService", productService);

        Product product = new Product();
        product.setId(7L);
        Review review = new Review();
        review.setId(47L);
        review.setProduct(product);
        review.setStatus("PENDING");
        when(reviewRepository.findById(47L)).thenReturn(Optional.of(review));

        service.updateReviewStatus(47L, "APPROVED");

        verify(productRepository).syncRatingStatsByProductId(7L);
        verify(productService).evictProductCache(7L);
    }

    @Test
    void publicReviewsExposeStatusAndComputeEditableByWindowAndHiddenState() {
        Product product = new Product();
        product.setId(7L);
        User owner = new User();
        owner.setId(3L);
        owner.setUsername("alex");
        User other = new User();
        other.setId(9L);
        other.setUsername("maria");

        Review editableOwned = new Review();
        editableOwned.setId(101L);
        editableOwned.setProduct(product);
        editableOwned.setUser(owner);
        editableOwned.setRating(5);
        editableOwned.setComment("Fresh review");
        editableOwned.setStatus("PENDING");
        editableOwned.setCreatedAt(LocalDateTime.now().minusDays(2));

        Review expiredOwned = new Review();
        expiredOwned.setId(102L);
        expiredOwned.setProduct(product);
        expiredOwned.setUser(owner);
        expiredOwned.setRating(4);
        expiredOwned.setComment("Old review");
        expiredOwned.setStatus("APPROVED");
        expiredOwned.setCreatedAt(LocalDateTime.now().minusDays(45));

        Review hiddenOwned = new Review();
        hiddenOwned.setId(103L);
        hiddenOwned.setProduct(product);
        hiddenOwned.setUser(owner);
        hiddenOwned.setRating(1);
        hiddenOwned.setComment("Hidden review");
        hiddenOwned.setStatus("HIDDEN");
        hiddenOwned.setCreatedAt(LocalDateTime.now().minusDays(1));

        Review otherUserReview = new Review();
        otherUserReview.setId(104L);
        otherUserReview.setProduct(product);
        otherUserReview.setUser(other);
        otherUserReview.setRating(5);
        otherUserReview.setComment("Other review");
        otherUserReview.setStatus("APPROVED");
        otherUserReview.setCreatedAt(LocalDateTime.now().minusDays(1));

        when(reviewRepository.findPublicByProductIdIncludingUserPending(eq(7L), eq(3L), any()))
                .thenReturn(List.of(editableOwned, expiredOwned, hiddenOwned, otherUserReview));

        List<com.example.shop.dto.PublicReviewResponse> responses = service.getPublicReviewsByProductId(7L, 3L, 0, 20);

        assertEquals(4, responses.size());
        assertEquals("PENDING", responses.get(0).getStatus());
        assertTrue(responses.get(0).isEditableByCurrentUser());
        assertEquals("APPROVED", responses.get(1).getStatus());
        assertFalse(responses.get(1).isEditableByCurrentUser());
        assertEquals("HIDDEN", responses.get(2).getStatus());
        assertFalse(responses.get(2).isEditableByCurrentUser());
        assertEquals("APPROVED", responses.get(3).getStatus());
        assertFalse(responses.get(3).isEditableByCurrentUser());

        when(runtimeConfig.getInt("review.edit-window-days", 30)).thenReturn(0);
        List<com.example.shop.dto.PublicReviewResponse> disabledWindowResponses = service.getPublicReviewsByProductId(7L, 3L, 0, 20);
        assertFalse(disabledWindowResponses.get(0).isEditableByCurrentUser());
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

    @Test
    void searchAndCountAdminReviewsSupportQuickFiltersLowRatingAndNeedsReply() {
        ReviewServiceImpl service = new ReviewServiceImpl();
        ReviewRepository reviewRepository = mock(ReviewRepository.class);
        ReflectionTestUtils.setField(service, "reviewRepository", reviewRepository);

        when(reviewRepository.countAdminReviewsByQuick(eq("APPROVED"), org.mockito.ArgumentMatchers.isNull(), org.mockito.ArgumentMatchers.isNull(), eq("LOW_RATING")))
                .thenReturn(4L);
        when(reviewRepository.searchAdminReviewsByQuick(eq("APPROVED"), org.mockito.ArgumentMatchers.isNull(), org.mockito.ArgumentMatchers.isNull(), eq("LOW_RATING"), any()))
                .thenReturn(List.of());
        when(reviewRepository.countAdminReviewsByQuick(org.mockito.ArgumentMatchers.isNull(), org.mockito.ArgumentMatchers.isNull(), org.mockito.ArgumentMatchers.isNull(), eq("NEEDS_REPLY")))
                .thenReturn(6L);

        assertEquals(4L, service.countAdminReviews("APPROVED", null, "low_rating"));
        assertEquals(List.of(), service.searchAdminReviews("APPROVED", null, "LOW_RATING", 1, 20));
        assertEquals(6L, service.countAdminReviews(null, null, "NEEDS_REPLY"));

        verify(reviewRepository).countAdminReviewsByQuick("APPROVED", null, null, "LOW_RATING");
        verify(reviewRepository).searchAdminReviewsByQuick(eq("APPROVED"), org.mockito.ArgumentMatchers.isNull(), org.mockito.ArgumentMatchers.isNull(), eq("LOW_RATING"), any());
        verify(reviewRepository).countAdminReviewsByQuick(null, null, null, "NEEDS_REPLY");
    }

    @Test
    void publicReviewsIncludePurchasedOrderItemSelectedSpecsAndSummaryIncludesRecentPhotos() {
        Product product = new Product();
        product.setId(7L);
        User user = new User();
        user.setId(9L);
        user.setUsername("alexandra");

        Review r1 = new Review();
        r1.setId(101L);
        r1.setProduct(product);
        r1.setUser(user);
        r1.setOrderId(501L);
        r1.setRating(5);
        r1.setComment("Fits my golden retriever perfectly and super soft fabric!");
        r1.setImageUrls("[\"/uploads/reviews/a.jpg\",\"/uploads/reviews/b.jpg\"]");
        r1.setStatus("APPROVED");
        r1.setCreatedAt(LocalDateTime.now().minusDays(1));

        Review r2 = new Review();
        r2.setId(102L);
        r2.setProduct(product);
        r2.setUser(user);
        r2.setOrderId(502L);
        r2.setRating(4);
        r2.setComment("Nice quality");
        r2.setStatus("APPROVED");
        r2.setCreatedAt(LocalDateTime.now().minusDays(2));

        OrderItem item1 = new OrderItem();
        item1.setOrderId(501L);
        item1.setProductId(7L);
        item1.setSelectedSpecs("{\"Size\":\"Large\",\"Color\":\"Black\"}");

        when(reviewRepository.findApprovedPublicByProductId(eq(7L), any())).thenReturn(List.of(r1, r2));
        when(orderItemRepository.findByOrderIds(List.of(501L, 502L))).thenReturn(List.of(item1));

        List<com.example.shop.dto.PublicReviewResponse> responses = service.getPublicReviewsByProductId(7L, null, 0, 10);
        assertEquals(2, responses.size());
        assertEquals("{\"Size\":\"Large\",\"Color\":\"Black\"}", responses.get(0).getSelectedSpecs());
        assertNull(responses.get(1).getSelectedSpecs());

        when(reviewRepository.countApprovedRatingDistributionByProductId(7L))
                .thenReturn(List.of(new Object[]{5, 1L}, new Object[]{4, 1L}));
        when(reviewRepository.countApprovedWithPhotosByProductId(7L)).thenReturn(1L);
        when(reviewRepository.findApprovedPublicFilteredByProductId(eq(7L), isNull(), eq(true), any()))
                .thenReturn(List.of(r1));

        com.example.shop.dto.ProductReviewSummaryResponse summary = service.getProductReviewSummary(7L);
        assertEquals(2, summary.getRecentPhotos().size());
        assertEquals("/uploads/reviews/a.jpg", summary.getRecentPhotos().get(0).getUrl());
        assertEquals(101L, summary.getRecentPhotos().get(0).getReviewId());
        assertEquals("a***a", summary.getRecentPhotos().get(0).getUsername());
        assertEquals(5, summary.getRecentPhotos().get(0).getRating());
        assertTrue(summary.getRecentPhotos().get(0).getCommentSnippet().contains("golden retriever"));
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

    private static void assertPersistedReviewStatField(String fieldName, String expectedColumnName) throws NoSuchFieldException {
        java.lang.reflect.Field field = Product.class.getDeclaredField(fieldName);
        assertNull(field.getAnnotation(Transient.class), fieldName + " should be persisted, not @Transient");
        Column column = field.getAnnotation(Column.class);
        assertNotNull(column, fieldName + " must declare @Column");
        assertEquals(expectedColumnName, column.name());
    }

    @Test
    void batchUpdateReviewStatusUpdatesAtomicallySyncsProductsAndEnforcesMaxLimit() {
        ReviewServiceImpl service = new ReviewServiceImpl();
        ReviewRepository reviewRepository = mock(ReviewRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        ProductService productService = mock(ProductService.class);
        ReflectionTestUtils.setField(service, "reviewRepository", reviewRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "productService", productService);

        Product p1 = new Product();
        p1.setId(101L);
        Product p2 = new Product();
        p2.setId(102L);
        Review r1 = new Review();
        r1.setId(1L);
        r1.setProduct(p1);
        r1.setStatus("PENDING");
        Review r2 = new Review();
        r2.setId(2L);
        r2.setProduct(p2);
        r2.setStatus("PENDING");

        when(reviewRepository.findAllById(List.of(1L, 2L))).thenReturn(List.of(r1, r2));

        java.util.Map<String, Object> result = service.batchUpdateReviewStatus(List.of(1L, 2L, 1L), "approved");
        assertEquals("APPROVED", result.get("status"));
        assertEquals(2, result.get("updatedCount"));
        assertEquals(2, result.get("requestedCount"));
        assertEquals("APPROVED", r1.getStatus());
        assertEquals("APPROVED", r2.getStatus());
        verify(reviewRepository).saveAll(List.of(r1, r2));
        verify(reviewRepository).flush();
        verify(productRepository).syncRatingStatsByProductId(101L);
        verify(productRepository).syncRatingStatsByProductId(102L);
        verify(productService).evictProductCaches(org.mockito.ArgumentMatchers.argThat(
                ids -> ids != null && ids.size() == 2 && ids.contains(101L) && ids.contains(102L)));

        assertThrows(IllegalArgumentException.class, () -> service.batchUpdateReviewStatus(List.of(), "APPROVED"));
        assertThrows(IllegalArgumentException.class, () -> service.batchUpdateReviewStatus(List.of(1L), "INVALID"));
        assertThrows(IllegalArgumentException.class, () -> service.batchUpdateReviewStatus(List.of(0L), "APPROVED"));
        List<Long> tooMany = java.util.stream.LongStream.rangeClosed(1, 101).boxed().collect(java.util.stream.Collectors.toList());
        assertThrows(IllegalArgumentException.class, () -> service.batchUpdateReviewStatus(tooMany, "APPROVED"));
    }

    @Test
    void reportReviewIsIdempotentAndMyReviewsAndReportedSummaryWork() {
        ReviewReportRepository reportRepository = mock(ReviewReportRepository.class);
        ReflectionTestUtils.setField(service, "reviewReportRepository", reportRepository);

        Product product = new Product();
        product.setId(7L);
        product.setName("Kibble Bowl");
        product.setImageUrl("/uploads/bowl.png");
        User author = new User();
        author.setId(3L);
        author.setUsername("mia");

        Review review = new Review();
        review.setId(55L);
        review.setProduct(product);
        review.setUser(author);
        review.setStatus("APPROVED");
        review.setRating(2);
        review.setComment("Arrived chipped");
        review.setHelpfulCount(1);
        review.setReportedCount(0);

        when(reviewRepository.findById(55L)).thenReturn(Optional.of(review));
        when(reportRepository.existsByReviewIdAndUserId(55L, 9L)).thenReturn(false);
        when(reviewRepository.incrementReportedCount(55L)).thenAnswer(inv -> {
            review.setReportedCount(1);
            return 1;
        });

        ReviewReportResponse first = service.reportReview(55L, 9L, "Spam link");
        assertEquals(55L, first.getReviewId());
        assertEquals(1, first.getReportedCount());
        assertFalse(first.isAlreadyReported());
        verify(reportRepository).saveAndFlush(any(ReviewReport.class));

        when(reportRepository.existsByReviewIdAndUserId(55L, 9L)).thenReturn(true);
        ReviewReportResponse second = service.reportReview(55L, 9L, "Spam link");
        assertEquals(1, second.getReportedCount());
        assertTrue(second.isAlreadyReported());

        when(reviewRepository.findByUserIdOrderByCreatedAtDescIdDesc(eq(3L), any()))
                .thenReturn(List.of(review));
        when(reviewRepository.countByUser_Id(3L)).thenReturn(1L);
        List<MyReviewItemResponse> myItems = service.getMyReviews(3L, 0, 20);
        assertEquals(1, myItems.size());
        assertEquals(7L, myItems.get(0).getProductId());
        assertEquals("Kibble Bowl", myItems.get(0).getProductName());
        assertEquals(1L, service.countMyReviews(3L));

        when(reviewRepository.summarizeAdminReviewMetrics(isNull(), isNull(), isNull()))
                .thenReturn(java.util.Collections.singletonList(new Object[]{1L, 2L, 0L, 1L, 2L, 4.0, 3L}));
        java.util.Map<String, Number> summary = service.summarizeAdminReviews(null, null);
        assertEquals(3L, summary.get("REPORTED"));
    }
}
