package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CustomerOrderSummaryResponse {
    private long all;
    private long pendingPayment;
    private long pendingShipment;
    private long shipped;
    private long completed;
    private long afterSales;
    private long cancelled;
}
