package com.example.shop.module.order;

import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.CouponQuoteRequest;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.OrderTrackResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;

import java.util.List;

/**
 * Storefront order boundary.
 *
 * Controllers depend on this use-case contract instead of the persistence
 * and administration methods exposed by {@code OrderService}. The current
 * implementation remains in the modular monolith, while this boundary keeps
 * the HTTP layer ready for an independently deployed order module later.
 */
public interface OrderModule {
    Order checkout(CheckoutRequest request, String idempotencyKey);

    Order guestCheckout(GuestCheckoutRequest request, String idempotencyKey);

    CouponQuoteResponse quoteCheckout(CouponQuoteRequest request);

    OrderTrackResponse trackOrder(String orderNo, String email);

    Order getOrderById(Long id);

    /** Reads and locks an order row for payment state transitions. */
    Order getOrderByIdForUpdate(Long id);

    Order getOrderByOrderNoForUser(Long userId, String orderNo);

    Order getTrackableGuestOrderByOrderNo(String orderNo);

    Order getTrackableOrderForInternalUse(String orderNo, String email);

    List<Order> getOrdersByUserId(Long userId, int page, int size);

    int countOrdersByUserId(Long userId);

    List<Order> searchAdminOrders(String status, String search, String quick, int page, int size);

    int countAdminOrders(String status, String search, String quick);

    boolean cancelOrder(Long id);

    /** Cancels an expired unpaid order without closing a concurrently refreshed payment. */
    boolean cancelOrderForPaymentExpiry(Long id);

    Payment confirmPayment(Long id, String transactionId);

    boolean shipOrder(Long id, String trackingNumber, String trackingCarrierCode);

    boolean updateOrderStatus(Long id, String status);

    boolean requestReturn(Long id, Long userId, String reason);

    boolean submitReturnShipment(Long id, Long userId, String returnTrackingNumber);

    boolean guestOrderAccessMatches(Order order, String email, String orderNo);

    boolean isGuestOrder(Order order);

    String guestOrderEmailFingerprintValue(Order order);
}
