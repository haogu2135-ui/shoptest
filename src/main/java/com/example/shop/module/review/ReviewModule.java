package com.example.shop.module.review;

import com.example.shop.dto.ProductReviewSummaryResponse;
import com.example.shop.dto.PublicReviewResponse;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.ReviewableOrderResponse;
import com.example.shop.entity.Review;

import java.math.BigDecimal;
import java.util.List;

/** Customer review boundary used by product detail and review endpoints. */
public interface ReviewModule {
    List<PublicReviewResponse> getPublicReviewsByProductId(Long productId, Long currentUserId, int page, int size);

    List<PublicReviewResponse> getPublicReviewsByProductId(Long productId,
                                                            Long currentUserId,
                                                            int page,
                                                            int size,
                                                            Integer rating,
                                                            Boolean withPhotos,
                                                            String sort);

    long countPublicReviewsByProductId(Long productId, Long currentUserId);

    long countPublicReviewsByProductId(Long productId, Long currentUserId, Integer rating, Boolean withPhotos);

    ProductReviewSummaryResponse getProductReviewSummary(Long productId);

    ReviewHelpfulResponse toggleHelpful(Long reviewId, Long userId);

    BigDecimal getAverageRating(Long productId);

    Review addReview(Long productId, Long userId, Long orderId, int rating, String comment, List<String> imageUrls);

    Review updateOwnReview(Long reviewId, Long userId, int rating, String comment, List<String> imageUrls);

    void deleteOwnReview(Long reviewId, Long userId);

    List<ReviewableOrderResponse> getReviewableOrders(Long productId, Long userId);
}
