package com.example.shop.controller;

import com.example.shop.dto.MyReviewItemResponse;
import com.example.shop.dto.ProductReviewSummaryResponse;
import com.example.shop.dto.ProductReviewsResponse;
import com.example.shop.dto.ReviewCreateRequest;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.ReviewReportRequest;
import com.example.shop.dto.ReviewReportResponse;
import com.example.shop.dto.ReviewableOrderResponse;
import com.example.shop.dto.ReviewImageUploadResponse;
import com.example.shop.dto.PublicReviewResponse;
import com.example.shop.module.review.ReviewModule;
import com.example.shop.service.ReviewImageService;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.bind.annotation.*;

import javax.validation.Valid;
import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Positive;
import javax.validation.constraints.Size;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/reviews")
@RequiredArgsConstructor
@Validated
public class ReviewController {

    private final ReviewModule reviewService;
    private final ReviewImageService reviewImageService;

    @GetMapping("/product/{productId}")
    public ResponseEntity<ProductReviewsResponse> getProductReviews(@Positive @PathVariable Long productId,
                                                                    @RequestParam(required = false) Integer page,
                                                                    @RequestParam(required = false) Integer size,
                                                                    @RequestParam(required = false) Integer rating,
                                                                    @RequestParam(required = false) Boolean withPhotos,
                                                                    @RequestParam(required = false) String sort,
                                                                    Authentication authentication) {
        Long currentUserId = null;
        if (authentication != null && authentication.getPrincipal() instanceof UserDetailsImpl) {
            currentUserId = ((UserDetailsImpl) authentication.getPrincipal()).getId();
        }
        int safePage = safePublicReviewPage(page);
        int safeSize = safePublicReviewSize(size);
        validateRatingFilter(rating);
        String normalizedSort = normalizeReviewSort(sort);
        boolean isDefaultQuery = rating == null && !Boolean.TRUE.equals(withPhotos) && "newest".equals(normalizedSort);
        List<PublicReviewResponse> reviews = isDefaultQuery
                ? reviewService.getPublicReviewsByProductId(productId, currentUserId, safePage, safeSize)
                : reviewService.getPublicReviewsByProductId(productId, currentUserId, safePage, safeSize, rating, withPhotos, normalizedSort);
        long total = isDefaultQuery
                ? reviewService.countPublicReviewsByProductId(productId, currentUserId)
                : reviewService.countPublicReviewsByProductId(productId, currentUserId, rating, withPhotos);
        return ResponseEntity.ok(new ProductReviewsResponse(
            reviews,
            reviewService.getAverageRating(productId),
            total,
            safePage,
            safeSize
        ));
    }

    @GetMapping("/product/{productId}/reviewable-orders")
    public ResponseEntity<List<ReviewableOrderResponse>> getReviewableOrders(@Positive @PathVariable Long productId, Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        List<ReviewableOrderResponse> orders = reviewService.getReviewableOrders(productId, userDetails.getId());
        return ResponseEntity.ok(orders);
    }

    @PostMapping("/product/{productId}")
    public ResponseEntity<PublicReviewResponse> addReview(
            @Positive @PathVariable Long productId,
            @Valid @RequestBody(required = false) ReviewCreateRequest request,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Review payload is required");
        }
        return ResponseEntity.ok(PublicReviewResponse.from(reviewService.addReview(
            productId,
            userDetails.getId(),
            request.getOrderId(),
            request.getRating(),
            request.getComment(),
            request.getImageUrls()
        ), userDetails.getId()));
    }

    @PostMapping(value = "/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ReviewImageUploadResponse> uploadReviewImage(
            @RequestParam(value = "file", required = false) MultipartFile file,
            Authentication authentication) {
        SecurityUtils.requireUser(authentication);
        reviewImageService.validateUploadRequest(file);
        return ResponseEntity.ok(new ReviewImageUploadResponse(reviewImageService.upload(file)));
    }

    @GetMapping("/product/{productId}/summary")
    public ResponseEntity<ProductReviewSummaryResponse> getProductReviewSummary(@Positive @PathVariable Long productId) {
        return ResponseEntity.ok(reviewService.getProductReviewSummary(productId));
    }

    @GetMapping("/me")
    public ResponseEntity<Map<String, Object>> getMyReviews(
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        int safePage = safePublicReviewPage(page);
        int safeSize = safePublicReviewSize(size);
        List<MyReviewItemResponse> items = reviewService.getMyReviews(userDetails.getId(), safePage, safeSize);
        long total = reviewService.countMyReviews(userDetails.getId());
        int totalPages = total <= 0 ? 0 : (int) Math.ceil((double) total / safeSize);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("items", items);
        body.put("content", items);
        body.put("total", total);
        body.put("totalElements", total);
        body.put("page", safePage + 1);
        body.put("number", safePage);
        body.put("size", safeSize);
        body.put("totalPages", totalPages);
        body.put("hasNext", safePage + 1 < totalPages);
        return ResponseEntity.ok(body);
    }

    @PostMapping("/{id}/helpful")
    public ResponseEntity<ReviewHelpfulResponse> toggleHelpful(@Positive @PathVariable Long id,
                                                               Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(reviewService.toggleHelpful(id, userDetails.getId()));
    }

    @PostMapping("/{id}/report")
    public ResponseEntity<ReviewReportResponse> reportReview(
            @Positive @PathVariable Long id,
            @Valid @RequestBody(required = false) ReviewReportRequest request,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(reviewService.reportReview(
                id,
                userDetails.getId(),
                request == null ? null : request.getReason()));
    }

    @PutMapping("/{id}")
    public ResponseEntity<PublicReviewResponse> updateReview(
            @Positive @PathVariable Long id,
            @Valid @RequestBody(required = false) ReviewUpdateRequest request,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Review payload is required");
        }
        return ResponseEntity.ok(PublicReviewResponse.from(reviewService.updateOwnReview(
                id,
                userDetails.getId(),
                request.getRating(),
                request.getComment(),
                request.getImageUrls()
        ), userDetails.getId()));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Map<String, String>> deleteReview(
            @Positive @PathVariable Long id,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        reviewService.deleteOwnReview(id, userDetails.getId());
        return ResponseEntity.ok(Map.of("message", "Review deleted"));
    }

    @Data
    public static class ReviewUpdateRequest {
        @NotNull
        @Min(1)
        @Max(5)
        private Integer rating;

        @NotBlank
        @Size(max = 1000)
        private String comment;

        @Size(max = 8)
        private List<@Size(max = 2048) String> imageUrls;
    }

    public ResponseEntity<ProductReviewsResponse> getProductReviews(Long productId,
                                                                    Integer page,
                                                                    Integer size,
                                                                    Authentication authentication) {
        return getProductReviews(productId, page, size, null, null, null, authentication);
    }

    private void validateRatingFilter(Integer rating) {
        if (rating != null && (rating < 1 || rating > 5)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "rating must be between 1 and 5");
        }
    }

    private String normalizeReviewSort(String sort) {
        if (sort == null || sort.isBlank()) {
            return "newest";
        }
        String normalized = sort.trim().toLowerCase(Locale.ROOT);
        if ("newest".equals(normalized) || "highest".equals(normalized)
                || "lowest".equals(normalized) || "helpful".equals(normalized)) {
            return normalized;
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported review sort");
    }

    private int safePublicReviewPage(Integer page) {
        if (page != null && page < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "page must be greater than or equal to 0");
        }
        return page == null ? 0 : page;
    }

    private int safePublicReviewSize(Integer size) {
        if (size != null && size < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "size must be greater than or equal to 1");
        }
        if (size != null && size > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "size must be less than or equal to 100");
        }
        return size == null ? 20 : size;
    }
}
