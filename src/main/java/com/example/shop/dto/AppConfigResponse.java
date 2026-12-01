package com.example.shop.dto;

import java.math.BigDecimal;

import lombok.AllArgsConstructor;
import lombok.Data;

@Data
@AllArgsConstructor
public class AppConfigResponse {
    private boolean emailCodeEnabled;
    private BigDecimal defaultShippingFee;
    private BigDecimal freeShippingThreshold;
    private int returnWindowDays;

    public AppConfigResponse(boolean emailCodeEnabled,
                             BigDecimal defaultShippingFee,
                             BigDecimal freeShippingThreshold) {
        this(emailCodeEnabled, defaultShippingFee, freeShippingThreshold, 7);
    }
}
