package com.example.shop.dto;

import com.example.shop.entity.Review;
import com.example.shop.util.ReviewImageUrlCodec;

import java.time.LocalDateTime;
import java.util.List;

public class PublicReviewResponse {
    private Long id;
    private Long productId;
    private int rating;
    private String comment;
    private List<String> imageUrls;
    private String username;
    private String adminReply;
    private LocalDateTime repliedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private String status;
    private boolean editableByCurrentUser;
    private int helpfulCount;
    private boolean userHasVoted;
    private boolean userHasReported;
    private String selectedSpecs;

    public static PublicReviewResponse from(Review review, Long currentUserId) {
        return from(review, currentUserId, false);
    }

    public static PublicReviewResponse from(Review review, Long currentUserId, boolean userHasVoted) {
        boolean editable = review != null
                && currentUserId != null
                && currentUserId.equals(review.getUserId())
                && !"HIDDEN".equalsIgnoreCase(review.getStatus());
        return from(review, currentUserId, userHasVoted, editable);
    }

    public static PublicReviewResponse from(Review review,
                                            Long currentUserId,
                                            boolean userHasVoted,
                                            boolean editableByCurrentUser) {
        return from(review, currentUserId, userHasVoted, editableByCurrentUser, null);
    }

    public static PublicReviewResponse from(Review review,
                                            Long currentUserId,
                                            boolean userHasVoted,
                                            boolean editableByCurrentUser,
                                            String selectedSpecs) {
        return from(review, currentUserId, userHasVoted, false, editableByCurrentUser, selectedSpecs);
    }

    public static PublicReviewResponse from(Review review,
                                            Long currentUserId,
                                            boolean userHasVoted,
                                            boolean userHasReported,
                                            boolean editableByCurrentUser,
                                            String selectedSpecs) {
        PublicReviewResponse response = new PublicReviewResponse();
        if (review == null) {
            return response;
        }
        response.setId(review.getId());
        response.setProductId(review.getProductId());
        response.setRating(review.getRating());
        response.setComment(review.getComment());
        response.setImageUrls(ReviewImageUrlCodec.parse(review.getImageUrls()));
        response.setUsername(maskUsername(review.getUsername()));
        response.setAdminReply(review.getAdminReply());
        response.setRepliedAt(review.getRepliedAt());
        response.setCreatedAt(review.getCreatedAt());
        response.setUpdatedAt(review.getUpdatedAt());
        response.setStatus(review.getStatus());
        response.setEditableByCurrentUser(editableByCurrentUser);
        response.setHelpfulCount(Math.max(0, review.getHelpfulCount()));
        response.setUserHasVoted(userHasVoted);
        response.setUserHasReported(userHasReported);
        String trimmedSpecs = selectedSpecs == null ? null : selectedSpecs.trim();
        response.setSelectedSpecs(trimmedSpecs == null || trimmedSpecs.isEmpty() ? null : trimmedSpecs);
        return response;
    }

    public static String maskUsername(String username) {
        String value = username == null ? "" : username.trim();
        if (value.isEmpty()) {
            return "Pet parent";
        }
        if (value.length() <= 2) {
            return value.charAt(0) + "***";
        }
        return value.charAt(0) + "***" + value.charAt(value.length() - 1);
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public Long getProductId() {
        return productId;
    }

    public void setProductId(Long productId) {
        this.productId = productId;
    }

    public int getRating() {
        return rating;
    }

    public void setRating(int rating) {
        this.rating = rating;
    }

    public String getComment() {
        return comment;
    }

    public void setComment(String comment) {
        this.comment = comment;
    }

    public List<String> getImageUrls() {
        return imageUrls;
    }

    public void setImageUrls(List<String> imageUrls) {
        this.imageUrls = imageUrls;
    }

    public String getUsername() {
        return username;
    }

    public void setUsername(String username) {
        this.username = username;
    }

    public String getAdminReply() {
        return adminReply;
    }

    public void setAdminReply(String adminReply) {
        this.adminReply = adminReply;
    }

    public LocalDateTime getRepliedAt() {
        return repliedAt;
    }

    public void setRepliedAt(LocalDateTime repliedAt) {
        this.repliedAt = repliedAt;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public boolean isEditableByCurrentUser() {
        return editableByCurrentUser;
    }

    public void setEditableByCurrentUser(boolean editableByCurrentUser) {
        this.editableByCurrentUser = editableByCurrentUser;
    }

    public int getHelpfulCount() {
        return helpfulCount;
    }

    public void setHelpfulCount(int helpfulCount) {
        this.helpfulCount = helpfulCount;
    }

    public boolean isUserHasVoted() {
        return userHasVoted;
    }

    public void setUserHasVoted(boolean userHasVoted) {
        this.userHasVoted = userHasVoted;
    }

    public boolean isUserHasReported() {
        return userHasReported;
    }

    public void setUserHasReported(boolean userHasReported) {
        this.userHasReported = userHasReported;
    }

    public String getSelectedSpecs() {
        return selectedSpecs;
    }

    public void setSelectedSpecs(String selectedSpecs) {
        this.selectedSpecs = selectedSpecs;
    }
}
