package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.math.RoundingMode;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class WishlistSummaryResponse {
    private int totalCount;
    private int inStockCount;
    private int outOfStockCount;
    private int onSaleCount;
    private BigDecimal totalSavings;

    public static WishlistSummaryResponse empty() {
        return new WishlistSummaryResponse(0, 0, 0, 0, BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));
    }
}
