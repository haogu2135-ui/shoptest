package com.example.shop.dto;

import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

@Data
public class OrderReceiptResponse {
    private Long id;
    private String orderNo;
    private String status;
    private boolean guestOrder;
    private String customerName;
    private String contactEmail;
    private String recipientName;
    private String recipientPhone;
    private String shippingAddress;
    private String paymentMethod;
    private String paymentChannel;
    private String paymentStatus;
    private String transactionId;
    private LocalDateTime paidAt;
    private BigDecimal originalAmount;
    private BigDecimal discountAmount;
    private BigDecimal shippingFee;
    private BigDecimal refundedAmount;
    private BigDecimal totalAmount;
    private String couponName;
    private String currency;
    private boolean invoiceRequested;
    private String taxRfc;
    private String taxLegalName;
    private String taxCfdiUse;
    private String taxPostalCode;
    private String taxRegime;
    private String trackingNumber;
    private String trackingCarrierName;
    private LocalDateTime shippedAt;
    private LocalDateTime completedAt;
    private LocalDateTime createdAt;
    private List<OrderItemCustomerResponse> items = List.of();

    public static OrderReceiptResponse from(Order order,
                                            Payment latestPayment,
                                            List<OrderItemCustomerResponse> items,
                                            String currency) {
        OrderReceiptResponse dto = new OrderReceiptResponse();
        if (order == null) {
            return dto;
        }
        dto.setId(order.getId());
        dto.setOrderNo(order.getOrderNo());
        dto.setStatus(order.getStatus());
        dto.setGuestOrder(Boolean.TRUE.equals(order.getGuestOrder()));
        String fallbackCustomerName = order.getCustomerDisplayName() != null && !order.getCustomerDisplayName().isBlank()
                ? order.getCustomerDisplayName().trim()
                : order.getRecipientName();
        dto.setCustomerName(fallbackCustomerName);
        dto.setContactEmail(order.getContactEmail());
        dto.setRecipientName(order.getRecipientName());
        dto.setRecipientPhone(order.getRecipientPhone());
        dto.setShippingAddress(OrderCustomerResponse.from(order, currency).getShippingAddress());
        dto.setPaymentMethod(order.getPaymentMethod());
        if (latestPayment != null) {
            dto.setPaymentChannel(latestPayment.getChannel());
            dto.setPaymentStatus(latestPayment.getStatus());
            dto.setTransactionId(latestPayment.getTransactionId());
            dto.setPaidAt(latestPayment.getPaidAt());
        }
        dto.setOriginalAmount(order.getOriginalAmount() == null ? order.getTotalAmount() : order.getOriginalAmount());
        dto.setDiscountAmount(order.getDiscountAmount() == null ? BigDecimal.ZERO.setScale(2) : order.getDiscountAmount());
        dto.setShippingFee(order.getShippingFee() == null ? BigDecimal.ZERO.setScale(2) : order.getShippingFee());
        dto.setRefundedAmount(order.getRefundedAmount() == null ? BigDecimal.ZERO.setScale(2) : order.getRefundedAmount());
        dto.setTotalAmount(order.getTotalAmount());
        dto.setCouponName(order.getCouponName());
        dto.setCurrency(currency);
        dto.setInvoiceRequested(Boolean.TRUE.equals(order.getInvoiceRequested()));
        dto.setTaxRfc(order.getTaxRfc());
        dto.setTaxLegalName(order.getTaxLegalName());
        dto.setTaxCfdiUse(order.getTaxCfdiUse());
        dto.setTaxPostalCode(order.getTaxPostalCode());
        dto.setTaxRegime(order.getTaxRegime());
        dto.setTrackingNumber(order.getTrackingNumber());
        dto.setTrackingCarrierName(order.getTrackingCarrierName());
        dto.setShippedAt(order.getShippedAt());
        dto.setCompletedAt(order.getCompletedAt());
        dto.setCreatedAt(order.getCreatedAt());
        dto.setItems(items == null ? List.of() : items);
        return dto;
    }
}
