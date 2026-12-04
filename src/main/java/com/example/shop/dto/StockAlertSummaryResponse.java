package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class StockAlertSummaryResponse {
    private long total;
    private long activeCount;
    private long notifiedCount;
    private long inStockCount;
    private int maxAlerts;
}
