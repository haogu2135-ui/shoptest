package com.example.shop.module.cart;

import com.example.shop.dto.CartSummaryResponse;
import com.example.shop.entity.CartItem;
import org.springframework.security.core.Authentication;

import java.util.List;
import java.util.Map;

/** Storefront cart boundary independent of the cart persistence service. */
public interface CartModule {
    List<CartItem> getCartItems(Long userId);

    CartItem getCartItem(Long cartItemId);

    void addToCart(Long userId, Long productId, Integer quantity, String selectedSpecs);

    CartMergeResult mergeGuestCart(Long userId, List<? extends CartMergeItem> items);

    boolean updateQuantity(Long cartItemId, Integer quantity);

    CartSpecsUpdateResult updateSelectedSpecs(Long userId, Long cartItemId, String selectedSpecs, Integer quantity);

    void removeFromCart(Long cartItemId);

    void removeFromCart(List<Long> cartItemIds, Authentication authentication);

    void clearCart(Long userId);

    default CartSummaryResponse getCartSummary(Long userId) {
        return CartSummaryResponse.empty(null);
    }

    default Map<String, Object> clearUnavailable(Long userId) {
        return Map.of("removedCount", 0, "removedProductIds", List.of());
    }
}
