package com.example.shop.module.coupon;

import com.example.shop.dto.CouponPublicResponse;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.GuestCouponQuoteRequest;
import com.example.shop.dto.GuestCouponQuoteResponse;
import com.example.shop.dto.UserCouponResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.UserCoupon;

import java.util.List;
import java.util.Map;

/** Customer coupon-wallet boundary used by the storefront coupon center. */
public interface CouponModule {
    List<CouponPublicResponse> findPublicActiveResponses();

    default List<CouponPublicResponse> findPublicActiveResponses(Long userId) {
        return findPublicActiveResponses();
    }

    UserCoupon claim(Long couponId, Long userId);

    UserCoupon redeemByCode(String code, Long userId);

    List<UserCouponResponse> findUserCouponResponses(Long userId);

    List<UserCouponResponse> findAvailableUserCouponResponses(Long userId);

    default GuestCouponQuoteResponse quoteGuestPromoCode(GuestCouponQuoteRequest request) {
        throw new UnsupportedOperationException("Guest coupon quote is not supported");
    }

    default CouponQuoteResponse quoteByCode(Long userId,
                                            List<CartItem> cartItems,
                                            Map<Long, Product> productById,
                                            String couponCode) {
        throw new UnsupportedOperationException("Promo code quote is not supported");
    }
}
