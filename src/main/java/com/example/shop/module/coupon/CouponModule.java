package com.example.shop.module.coupon;

import com.example.shop.dto.CouponPublicResponse;
import com.example.shop.dto.GuestCouponQuoteRequest;
import com.example.shop.dto.GuestCouponQuoteResponse;
import com.example.shop.dto.UserCouponResponse;
import com.example.shop.entity.UserCoupon;

import java.util.List;

/** Customer coupon-wallet boundary used by the storefront coupon center. */
public interface CouponModule {
    List<CouponPublicResponse> findPublicActiveResponses();

    UserCoupon claim(Long couponId, Long userId);

    UserCoupon redeemByCode(String code, Long userId);

    List<UserCouponResponse> findUserCouponResponses(Long userId);

    List<UserCouponResponse> findAvailableUserCouponResponses(Long userId);

    default GuestCouponQuoteResponse quoteGuestPromoCode(GuestCouponQuoteRequest request) {
        throw new UnsupportedOperationException("Guest coupon quote is not supported");
    }
}
