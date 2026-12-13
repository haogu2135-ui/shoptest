package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.math.RoundingMode;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CartSummaryResponse {
    private int itemCount;
    private int lineCount;
    private int inStockLineCount;
    private int unavailableLineCount;
    private BigDecimal subtotal;
    private BigDecimal originalSubtotal;
    private BigDecimal productSavings;
    private BigDecimal freeShippingThreshold;
    private boolean freeShippingQualified;
    private BigDecimal amountToFreeShipping;

    public static CartSummaryResponse empty(BigDecimal threshold) {
        BigDecimal safeThreshold = (threshold == null ? new BigDecimal("899.00") : threshold)
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal zero = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        return new CartSummaryResponse(0, 0, 0, 0, zero, zero, zero, safeThreshold, false, safeThreshold.max(zero));
    }
}
