package com.example.shop.module.order;

import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.CouponQuoteRequest;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.entity.Order;

/**
 * Checkout-only boundary shared by storefront checkout and coupon quoting.
 * Implementations may remain in the order module while the monolith is being
 * split; callers do not need order administration or fulfillment operations.
 */
public interface CheckoutModule {
    Order checkout(CheckoutRequest request, String idempotencyKey);

    Order guestCheckout(GuestCheckoutRequest request, String idempotencyKey);

    CouponQuoteResponse quoteCheckout(CouponQuoteRequest request);
}
