package com.example.shop.controller;

import com.example.shop.dto.WishlistItemResponse;
import com.example.shop.dto.WishlistMoveToCartRequest;
import com.example.shop.dto.WishlistMoveToCartResponse;
import com.example.shop.dto.WishlistSummaryResponse;
import com.example.shop.entity.Wishlist;
import com.example.shop.module.wishlist.WishlistModule;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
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
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/wishlist")
@RequiredArgsConstructor
public class WishlistController {
    private final WishlistModule wishlistService;

    @GetMapping
    public List<WishlistItemResponse> getWishlist(@RequestParam(required = false) Long userId, Authentication authentication) {
        return toResponses(wishlistService.getWishlist(resolveWishlistUserId(userId, authentication)));
    }

    @GetMapping("/me")
    public List<WishlistItemResponse> getMyWishlist(
            @RequestParam(required = false) Boolean inStockOnly,
            @RequestParam(required = false) Boolean onSaleOnly,
            @RequestParam(required = false) String keyword,
            Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        boolean hasFilters = Boolean.TRUE.equals(inStockOnly)
                || Boolean.TRUE.equals(onSaleOnly)
                || (keyword != null && !keyword.trim().isEmpty());
        List<Wishlist> items = hasFilters
                ? wishlistService.getWishlist(userId, inStockOnly, onSaleOnly, keyword)
                : wishlistService.getWishlist(userId);
        return toResponses(items);
    }

    @GetMapping("/me/summary")
    public WishlistSummaryResponse getMyWishlistSummary(Authentication authentication) {
        return wishlistService.getSummary(SecurityUtils.requireUser(authentication).getId());
    }

    @GetMapping("/check")
    public Map<String, Boolean> check(@RequestParam(required = false) Long userId, @RequestParam Long productId, Authentication authentication) {
        return Map.of("wishlisted", wishlistService.isWishlisted(resolveWishlistUserId(userId, authentication), productId));
    }

    @GetMapping("/me/check")
    public Map<String, Boolean> checkMine(@RequestParam Long productId, Authentication authentication) {
        return Map.of("wishlisted", wishlistService.isWishlisted(SecurityUtils.requireUser(authentication).getId(), productId));
    }

    @GetMapping("/count")
    public Map<String, Integer> getCount(@RequestParam(required = false) Long userId, Authentication authentication) {
        return Map.of("count", wishlistService.getCount(resolveWishlistUserId(userId, authentication)));
    }

    @GetMapping("/me/count")
    public Map<String, Integer> getMyCount(Authentication authentication) {
        return Map.of("count", wishlistService.getCount(SecurityUtils.requireUser(authentication).getId()));
    }

    @PostMapping("/toggle")
    public Map<String, Object> toggle(@RequestParam(required = false) Long userId, @RequestParam Long productId, Authentication authentication) {
        Long effectiveUserId = resolveWishlistUserId(userId, authentication);
        return Map.of("wishlisted", wishlistService.toggleWishlist(effectiveUserId, productId));
    }

    @PostMapping("/me/toggle")
    public Map<String, Object> toggleMine(@RequestParam Long productId, Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        return Map.of("wishlisted", wishlistService.toggleWishlist(userId, productId));
    }

    @DeleteMapping
    public Map<String, String> remove(@RequestParam(required = false) Long userId, @RequestParam Long productId, Authentication authentication) {
        wishlistService.removeFromWishlist(resolveWishlistUserId(userId, authentication), productId);
        return Map.of("message", "Removed from wishlist");
    }

    @DeleteMapping("/me")
    public Map<String, String> removeMine(@RequestParam Long productId, Authentication authentication) {
        wishlistService.removeFromWishlist(SecurityUtils.requireUser(authentication).getId(), productId);
        return Map.of("message", "Removed from wishlist");
    }

    @DeleteMapping("/me/clear")
    public Map<String, Object> clearMine(Authentication authentication) {
        int deleted = wishlistService.clearWishlist(SecurityUtils.requireUser(authentication).getId());
        return Map.of("message", "Wishlist cleared", "deleted", deleted);
    }

    @PostMapping("/me/move-to-cart")
    public WishlistMoveToCartResponse moveToCart(
            @Valid @RequestBody(required = false) WishlistMoveToCartRequest body,
            Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        return wishlistService.moveToCart(userId, body == null ? null : body.getProductIds());
    }

    private Long resolveWishlistUserId(Long requestedUserId, Authentication authentication) {
        UserDetailsImpl currentUser = SecurityUtils.requireUser(authentication);
        if (requestedUserId == null) {
            return currentUser.getId();
        }
        SecurityUtils.assertSelf(authentication, requestedUserId);
        return requestedUserId;
    }

    private List<WishlistItemResponse> toResponses(List<Wishlist> items) {
        return items.stream()
                .map(WishlistItemResponse::from)
                .collect(Collectors.toList());
    }
}
