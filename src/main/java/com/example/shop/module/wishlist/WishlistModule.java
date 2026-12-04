package com.example.shop.module.wishlist;

import com.example.shop.dto.WishlistMoveToCartResponse;
import com.example.shop.dto.WishlistSummaryResponse;
import com.example.shop.entity.Wishlist;

import java.util.List;

/** Storefront wishlist boundary used by customer-facing endpoints. */
public interface WishlistModule {
    List<Wishlist> getWishlist(Long userId);

    boolean isWishlisted(Long userId, Long productId);

    boolean addToWishlist(Long userId, Long productId);

    boolean toggleWishlist(Long userId, Long productId);

    void removeFromWishlist(Long userId, Long productId);

    int getCount(Long userId);

    default WishlistMoveToCartResponse moveToCart(Long userId, List<Long> productIds) {
        return WishlistMoveToCartResponse.empty();
    }

    default List<Wishlist> getWishlist(Long userId, Boolean inStockOnly, Boolean onSaleOnly, String keyword) {
        return getWishlist(userId);
    }

    default WishlistSummaryResponse getSummary(Long userId) {
        return WishlistSummaryResponse.empty();
    }

    default int clearWishlist(Long userId) {
        return 0;
    }
}
