package com.example.shop.module.order;

import com.example.shop.dto.ClaimableGuestOrdersResponse;
import com.example.shop.dto.CustomerOrderSummaryResponse;
import com.example.shop.dto.GuestOrderClaimResponse;
import com.example.shop.dto.OrderReceiptResponse;
import com.example.shop.dto.OrderTrackResponse;
import com.example.shop.dto.ReturnPreviewResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * Storefront order boundary.
 *
 * Controllers depend on this use-case contract instead of the persistence
 * and administration methods exposed by {@code OrderService}. The current
 * implementation remains in the modular monolith, while this boundary keeps
 * the HTTP layer ready for an independently deployed order module later.
 */
public interface OrderModule extends CheckoutModule {

    OrderTrackResponse trackOrder(String orderNo, String email);

    Order getOrderById(Long id);

    /** Reads and locks an order row for payment state transitions. */
    Order getOrderByIdForUpdate(Long id);

    Order getOrderByOrderNoForUser(Long userId, String orderNo);

    Order getTrackableGuestOrderByOrderNo(String orderNo);

    Order getTrackableOrderForInternalUse(String orderNo, String email);

    List<Order> getOrdersByUserId(Long userId, int page, int size);

    int countOrdersByUserId(Long userId);

    default List<Order> getOrdersByUserId(Long userId, String status, String keyword, int page, int size) {
        return getOrdersByUserId(userId, page, size);
    }

    default int countOrdersByUserId(Long userId, String status, String keyword) {
        return countOrdersByUserId(userId);
    }

    default CustomerOrderSummaryResponse getCustomerOrderSummary(Long userId) {
        return new CustomerOrderSummaryResponse();
    }

    List<Order> searchAdminOrders(String status, String search, String quick, int page, int size);

    int countAdminOrders(String status, String search, String quick);

    boolean cancelOrder(Long id);

    default OrderCancelResult cancelOrderByCustomer(Long id, String reason) {
        boolean cancelled = cancelOrder(id);
        return cancelled ? OrderCancelResult.cancelled() : null;
    }

    /** Cancels an expired unpaid order without closing a concurrently refreshed payment. */
    boolean cancelOrderForPaymentExpiry(Long id);

    default Order updateShippingAddress(Long id,
                                        String shippingAddress,
                                        String recipientName,
                                        String recipientPhone,
                                        String customerNote,
                                        boolean updateCustomerNote) {
        throw new UnsupportedOperationException("Shipping address update is not supported");
    }

    default Order updateInvoice(Long id,
                                Boolean invoiceRequested,
                                String taxRfc,
                                String taxLegalName,
                                String taxCfdiUse,
                                String taxPostalCode,
                                String taxRegime) {
        throw new UnsupportedOperationException("Invoice update is not supported");
    }

    Payment confirmPayment(Long id, String transactionId);

    boolean shipOrder(Long id, String trackingNumber, String trackingCarrierCode);

    boolean updateOrderStatus(Long id, String status);

    boolean requestReturn(Long id, Long userId, String reason);

    default boolean requestReturn(Long id, Long userId, String reason, List<String> imageUrls, List<ReturnItemSelection> items) {
        return requestReturn(id, userId, reason);
    }

    default ReturnPreviewResponse previewReturn(Long id, List<ReturnItemSelection> items) {
        throw new UnsupportedOperationException("Return preview is not supported");
    }

    default boolean cancelReturn(Long id, Long userId) {
        throw new UnsupportedOperationException("Return cancellation is not supported");
    }

    default List<Map<String, Object>> getCustomerTimeline(Long orderId) {
        return List.of();
    }

    default OrderReceiptResponse getOrderReceipt(Long orderId) {
        return null;
    }

    boolean submitReturnShipment(Long id, Long userId, String returnTrackingNumber);

    /** Adds all purchasable items from a prior order owned by the user back into their cart. */
    default Map<String, Object> reorderOrder(Long orderId, Long userId) {
        throw new UnsupportedOperationException("Reorder is not supported");
    }

    /** Evaluates stock/price availability for reordering a prior order without mutating the cart. */
    default Map<String, Object> previewReorderOrder(Long orderId, Long userId) {
        throw new UnsupportedOperationException("Reorder preview is not supported");
    }

    /** Updates the selected payment channel while an order is still awaiting payment. */
    default boolean updateOrderPaymentMethod(Long id, String paymentMethod) {
        return false;
    }

    /** Switches the selected payment channel for a PENDING_PAYMENT order after validating checkout channel availability. */
    default String switchOrderPaymentMethod(Long id, String paymentMethod) {
        throw new UnsupportedOperationException("Payment method switch is not supported");
    }

    /** Reconciles an order after an external payment provider refund webhook or sync. */
    default boolean finalizeExternalProviderRefund(Long orderId,
                                                   BigDecimal refundedAmount,
                                                   String refundReference,
                                                   String eventLabel) {
        return false;
    }

    boolean guestOrderAccessMatches(Order order, String email, String orderNo);

    boolean isGuestOrder(Order order);

    String guestOrderEmailFingerprintValue(Order order);

    /** Lists unclaimed guest orders matching the authenticated member's verified email. */
    default ClaimableGuestOrdersResponse getClaimableGuestOrders(Long userId) {
        throw new UnsupportedOperationException("Claimable guest orders lookup is not supported");
    }

    /** Atomically claims one or all matching guest orders for the authenticated member. */
    default GuestOrderClaimResponse claimGuestOrders(Long userId, String orderNo, boolean claimAll) {
        throw new UnsupportedOperationException("Guest order claim is not supported");
    }

    final class OrderCancelResult {
        private final String status;
        private final boolean refunded;
        private final String message;

        public OrderCancelResult(String status, boolean refunded, String message) {
            this.status = status;
            this.refunded = refunded;
            this.message = message;
        }

        public static OrderCancelResult cancelled() {
            return new OrderCancelResult("CANCELLED", false, "Order cancelled");
        }

        public static OrderCancelResult refunded() {
            return new OrderCancelResult("REFUNDED", true, "Order cancelled and refunded");
        }

        public String getStatus() {
            return status;
        }

        public boolean isRefunded() {
            return refunded;
        }

        public String getMessage() {
            return message;
        }
    }

    final class ReturnItemSelection {
        private final Long orderItemId;
        private final int quantity;

        public ReturnItemSelection(Long orderItemId, int quantity) {
            this.orderItemId = orderItemId;
            this.quantity = quantity;
        }

        public Long getOrderItemId() {
            return orderItemId;
        }

        public int getQuantity() {
            return quantity;
        }
    }
}
