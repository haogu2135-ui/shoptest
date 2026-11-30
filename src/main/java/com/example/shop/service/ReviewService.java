package com.example.shop.service;

import com.example.shop.dto.AdminReviewResponse;
import com.example.shop.dto.ProductReviewSummaryResponse;
import com.example.shop.dto.PublicReviewResponse;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.ReviewableOrderResponse;
import com.example.shop.entity.Review;
import com.example.shop.module.review.ReviewModule;
import java.math.BigDecimal;
import java.util.Map;
import java.util.List;

public interface ReviewService extends ReviewModule {
    List<PublicReviewResponse> getPublicReviewsByProductId(Long productId, Long currentUserId);
    List<PublicReviewResponse> getPublicReviewsByProductId(Long productId, Long currentUserId, int page, int size);
    List<PublicReviewResponse> getPublicReviewsByProductId(Long productId, Long currentUserId, int page, int size, Integer rating, Boolean withPhotos, String sort);
    long countPublicReviewsByProductId(Long productId, Long currentUserId);
    long countPublicReviewsByProductId(Long productId, Long currentUserId, Integer rating, Boolean withPhotos);
    ProductReviewSummaryResponse getProductReviewSummary(Long productId);
    ReviewHelpfulResponse toggleHelpful(Long reviewId, Long userId);
    BigDecimal getAverageRating(Long productId);
    Review addReview(Long productId, Long userId, Long orderId, int rating, String comment, List<String> imageUrls);
    Review replyReview(Long id, String reply);
    Review updateReviewStatus(Long id, String status);
    List<Review> searchAdminReviews(String status, String search, int page, int size);
    List<AdminReviewResponse> searchAdminReviewResponses(String status, String search, int page, int size);
    long countAdminReviews(String status, String search);
    Map<String, Number> summarizeAdminReviews(String status, String search);
    void deleteReview(Long id);
    AdminReviewResponse replyReviewForAdmin(Long id, String reply);
    AdminReviewResponse updateReviewStatusForAdmin(Long id, String status);
    List<ReviewableOrderResponse> getReviewableOrders(Long productId, Long userId);
}
