package com.example.shop.dto;

import java.math.BigDecimal;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

import lombok.AllArgsConstructor;
import lombok.Data;

@Data
@AllArgsConstructor
public class AppConfigResponse {
    public static final String DEFAULT_BASE_CURRENCY = "MXN";

    private boolean emailCodeEnabled;
    private BigDecimal defaultShippingFee;
    private BigDecimal freeShippingThreshold;
    private int returnWindowDays;
    private String baseCurrency;
    private Map<String, BigDecimal> fxRates;
    private String fxUpdatedAt;

    public AppConfigResponse(boolean emailCodeEnabled,
                             BigDecimal defaultShippingFee,
                             BigDecimal freeShippingThreshold) {
        this(emailCodeEnabled, defaultShippingFee, freeShippingThreshold, 7);
    }

    public AppConfigResponse(boolean emailCodeEnabled,
                             BigDecimal defaultShippingFee,
                             BigDecimal freeShippingThreshold,
                             int returnWindowDays) {
        this(emailCodeEnabled, defaultShippingFee, freeShippingThreshold, returnWindowDays,
                DEFAULT_BASE_CURRENCY, defaultFxRates(), null);
    }

    public static Map<String, BigDecimal> defaultFxRates() {
        Map<String, BigDecimal> rates = new LinkedHashMap<>(5);
        rates.put("MXN", BigDecimal.ONE);
        rates.put("USD", new BigDecimal("0.055"));
        rates.put("EUR", new BigDecimal("0.051"));
        rates.put("GBP", new BigDecimal("0.044"));
        rates.put("CAD", new BigDecimal("0.075"));
        return Collections.unmodifiableMap(rates);
    }
}
