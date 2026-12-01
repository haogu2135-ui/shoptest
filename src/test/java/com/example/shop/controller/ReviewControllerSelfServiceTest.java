package com.example.shop.controller;

import com.example.shop.dto.PublicReviewResponse;
import com.example.shop.entity.Product;
import com.example.shop.entity.Review;
import com.example.shop.entity.User;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.ReviewImageService;
import com.example.shop.service.ReviewService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ReviewControllerSelfServiceTest {
    private final ReviewService reviewService = mock(ReviewService.class);
    private final ReviewController controller = new ReviewController(reviewService, mock(ReviewImageService.class));

    @Test
    void updateReviewDelegatesToOwnerUpdateAndExposesUpdatedAt() {
        Product product = new Product();
        product.setId(7L);
        User user = new User();
        user.setId(3L);
        user.setUsername("alex");
        LocalDateTime now = LocalDateTime.now();

        Review updated = new Review();
        updated.setId(22L);
        updated.setProduct(product);
        updated.setUser(user);
        updated.setRating(4);
        updated.setComment("Updated review text");
        updated.setStatus("PENDING");
        updated.setCreatedAt(now.minusDays(2));
        updated.setUpdatedAt(now);

        ReviewController.ReviewUpdateRequest request = new ReviewController.ReviewUpdateRequest();
        request.setRating(4);
        request.setComment("Updated review text");
        request.setImageUrls(List.of());

        when(reviewService.updateOwnReview(22L, 3L, 4, "Updated review text", List.of())).thenReturn(updated);

        ResponseEntity<PublicReviewResponse> response = controller.updateReview(22L, request, auth(3L));

        assertEquals(200, response.getStatusCodeValue());
        assertNotNull(response.getBody());
        assertEquals(22L, response.getBody().getId());
        assertEquals(4, response.getBody().getRating());
        assertEquals("Updated review text", response.getBody().getComment());
        assertEquals("PENDING", response.getBody().getStatus());
        assertEquals(now, response.getBody().getUpdatedAt());
        assertTrue(response.getBody().isEditableByCurrentUser());
        verify(reviewService).updateOwnReview(22L, 3L, 4, "Updated review text", List.of());
    }

    @Test
    void updateReviewRejectsMissingPayload() {
        ResponseStatusException ex = assertThrows(
                ResponseStatusException.class,
                () -> controller.updateReview(22L, null, auth(3L)));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatus());
    }

    @Test
    void deleteReviewDelegatesToOwnerDelete() {
        ResponseEntity<Map<String, String>> response = controller.deleteReview(22L, auth(3L));

        assertEquals(200, response.getStatusCodeValue());
        assertEquals("Review deleted", response.getBody().get("message"));
        verify(reviewService).deleteOwnReview(22L, 3L);
    }

    private Authentication auth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(userId, "alex", "alex@example.com", "pw", "ACTIVE", List.of());
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
