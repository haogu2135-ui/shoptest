package com.example.shop.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

public class ReturnPreviewResponse {
    private final BigDecimal estimatedRefundAmount;
    private final BigDecimal remainingRefundable;
    private final boolean isFullReturn;
    private final boolean withinReturnWindow;
    private final LocalDateTime returnDeadline;
    private final boolean willReleaseCoupon;
    private final int estimatedLoyaltyClawbackPoints;
    private final List<LineBreakdown> lineBreakdown;

    public ReturnPreviewResponse(BigDecimal estimatedRefundAmount,
                                 BigDecimal remainingRefundable,
                                 boolean isFullReturn,
                                 boolean withinReturnWindow,
                                 LocalDateTime returnDeadline,
                                 boolean willReleaseCoupon,
                                 int estimatedLoyaltyClawbackPoints,
                                 List<LineBreakdown> lineBreakdown) {
        this.estimatedRefundAmount = estimatedRefundAmount;
        this.remainingRefundable = remainingRefundable;
        this.isFullReturn = isFullReturn;
        this.withinReturnWindow = withinReturnWindow;
        this.returnDeadline = returnDeadline;
        this.willReleaseCoupon = willReleaseCoupon;
        this.estimatedLoyaltyClawbackPoints = estimatedLoyaltyClawbackPoints;
        this.lineBreakdown = lineBreakdown == null ? List.of() : List.copyOf(lineBreakdown);
    }

    public BigDecimal getEstimatedRefundAmount() {
        return estimatedRefundAmount;
    }

    public BigDecimal getRemainingRefundable() {
        return remainingRefundable;
    }

    @JsonProperty("isFullReturn")
    public boolean isFullReturn() {
        return isFullReturn;
    }

    public boolean isWithinReturnWindow() {
        return withinReturnWindow;
    }

    public LocalDateTime getReturnDeadline() {
        return returnDeadline;
    }

    public boolean isWillReleaseCoupon() {
        return willReleaseCoupon;
    }

    public int getEstimatedLoyaltyClawbackPoints() {
        return estimatedLoyaltyClawbackPoints;
    }

    public List<LineBreakdown> getLineBreakdown() {
        return lineBreakdown;
    }

    public static class LineBreakdown {
        private final Long orderItemId;
        private final String productName;
        private final int maxReturnableQty;
        private final int requestedQty;
        private final BigDecimal estimatedLineRefund;

        public LineBreakdown(Long orderItemId,
                             String productName,
                             int maxReturnableQty,
                             int requestedQty,
                             BigDecimal estimatedLineRefund) {
            this.orderItemId = orderItemId;
            this.productName = productName;
            this.maxReturnableQty = maxReturnableQty;
            this.requestedQty = requestedQty;
            this.estimatedLineRefund = estimatedLineRefund;
        }

        public Long getOrderItemId() {
            return orderItemId;
        }

        public String getProductName() {
            return productName;
        }

        public int getMaxReturnableQty() {
            return maxReturnableQty;
        }

        public int getRequestedQty() {
            return requestedQty;
        }

        public BigDecimal getEstimatedLineRefund() {
            return estimatedLineRefund;
        }
    }
}
