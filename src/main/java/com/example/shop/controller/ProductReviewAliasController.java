package com.example.shop.controller;

import com.example.shop.dto.ProductReviewSummaryResponse;
import com.example.shop.dto.ProductReviewsResponse;
import com.example.shop.dto.PublicReviewResponse;
import com.example.shop.module.review.ReviewModule;
import com.example.shop.security.UserDetailsImpl;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import javax.validation.constraints.Positive;
import java.util.List;
import java.util.Locale;

@RestController
@Validated
@RequiredArgsConstructor
public class ProductReviewAliasController {
    private final ReviewModule reviewService;

    @GetMapping("/products/{productId}/reviews")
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

    @GetMapping("/products/{productId}/reviews/summary")
    public ResponseEntity<ProductReviewSummaryResponse> getProductReviewSummary(@Positive @PathVariable Long productId) {
        return ResponseEntity.ok(reviewService.getProductReviewSummary(productId));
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
