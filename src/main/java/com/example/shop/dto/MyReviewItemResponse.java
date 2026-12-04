package com.example.shop.dto;

import com.example.shop.entity.Product;
import com.example.shop.entity.Review;
import com.example.shop.util.ReviewImageUrlCodec;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

@Data
public class MyReviewItemResponse {
    private Long id;
    private Long productId;
    private String productName;
    private String productImageUrl;
    private Long orderId;
    private int rating;
    private String comment;
    private List<String> imageUrls;
    private String status;
    private String adminReply;
    private LocalDateTime repliedAt;
    private int helpfulCount;
    private boolean editableByCurrentUser;
    private String selectedSpecs;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static MyReviewItemResponse from(Review review, boolean editableByCurrentUser, String selectedSpecs) {
        MyReviewItemResponse response = new MyReviewItemResponse();
        if (review == null) {
            return response;
        }
        Product product = review.getProduct();
        response.setId(review.getId());
        response.setProductId(review.getProductId());
        response.setProductName(product != null && product.getName() != null ? product.getName() : null);
        response.setProductImageUrl(resolveProductImage(product));
        response.setOrderId(review.getOrderId());
        response.setRating(review.getRating());
        response.setComment(review.getComment());
        response.setImageUrls(ReviewImageUrlCodec.parse(review.getImageUrls()));
        response.setStatus(review.getStatus());
        response.setAdminReply(review.getAdminReply());
        response.setRepliedAt(review.getRepliedAt());
        response.setHelpfulCount(Math.max(0, review.getHelpfulCount()));
        response.setEditableByCurrentUser(editableByCurrentUser);
        String trimmedSpecs = selectedSpecs == null ? null : selectedSpecs.trim();
        response.setSelectedSpecs(trimmedSpecs == null || trimmedSpecs.isEmpty() ? null : trimmedSpecs);
        response.setCreatedAt(review.getCreatedAt());
        response.setUpdatedAt(review.getUpdatedAt());
        return response;
    }

    private static String resolveProductImage(Product product) {
        if (product == null) {
            return null;
        }
        if (product.getImageUrl() != null && !product.getImageUrl().isBlank()) {
            return product.getImageUrl().trim();
        }
        for (String image : product.getImagesList()) {
            if (image != null && !image.isBlank()) {
                return image.trim();
            }
        }
        return null;
    }
}
