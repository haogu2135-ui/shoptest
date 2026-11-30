package com.example.shop.controller;

import com.example.shop.dto.WishlistItemResponse;
import com.example.shop.entity.Wishlist;
import com.example.shop.security.SecurityUtils;
import com.example.shop.module.wishlist.WishlistModule;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import javax.validation.constraints.Min;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/favorites")
@RequiredArgsConstructor
@Deprecated(since = "2026-06-13", forRemoval = false)
public class FavoritesController {
    private final WishlistModule wishlistService;

    @GetMapping
    public List<WishlistItemResponse> getFavorites(Authentication authentication) {
        return toResponses(wishlistService.getWishlist(currentUserId(authentication)));
    }

    @PostMapping
    public Map<String, Object> addFavorite(@Valid @RequestBody(required = false) FavoriteRequest body,
                                           @RequestParam(required = false) Long productId,
                                           Authentication authentication) {
        Long effectiveProductId = productId == null ? body == null ? null : body.getProductId() : productId;
        if (effectiveProductId == null || effectiveProductId <= 0) {
            throw new IllegalArgumentException("productId is required");
        }
        Long userId = currentUserId(authentication);
        return Map.of("wishlisted", wishlistService.addToWishlist(userId, effectiveProductId));
    }

    @DeleteMapping
    public Map<String, String> removeFavorite(@RequestParam Long productId, Authentication authentication) {
        wishlistService.removeFromWishlist(currentUserId(authentication), productId);
        return Map.of("message", "Removed from favorites");
    }

    private Long currentUserId(Authentication authentication) {
        return SecurityUtils.requireUser(authentication).getId();
    }

    private List<WishlistItemResponse> toResponses(List<Wishlist> items) {
        if (items.isEmpty()) {
            return List.of();
        }
        List<WishlistItemResponse> responses = new ArrayList<>(items.size());
        for (Wishlist item : items) {
            responses.add(WishlistItemResponse.from(item));
        }
        return responses;
    }

    public static class FavoriteRequest {
        @Min(1)
        private Long productId;

        public Long getProductId() {
            return productId;
        }

        public void setProductId(Long productId) {
            this.productId = productId;
        }
    }
}
