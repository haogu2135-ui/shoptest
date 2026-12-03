package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class ClaimableGuestOrdersResponse {
    private int count;
    private BigDecimal totalEligibleSpend;
    private int estimatedLoyaltyPoints;
    private List<ClaimableOrderItem> orders;

    public static ClaimableGuestOrdersResponse empty() {
        return new ClaimableGuestOrdersResponse(
                0,
                BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP),
                0,
                List.of()
        );
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ClaimableOrderItem {
        private Long id;
        private String orderNo;
        private String status;
        private BigDecimal totalAmount;
        private BigDecimal refundedAmount;
        private LocalDateTime createdAt;
        private int itemCount;
        private boolean eligibleForLoyalty;
        private int estimatedPoints;
    }
}
