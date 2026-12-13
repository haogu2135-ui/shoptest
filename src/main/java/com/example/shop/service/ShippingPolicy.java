package com.example.shop.service;

import java.math.BigDecimal;
import java.math.RoundingMode;

public final class ShippingPolicy {
    private static final BigDecimal DEFAULT_THRESHOLD = new BigDecimal("899.00");
    private static final BigDecimal DEFAULT_FEE = new BigDecimal("30.00");

    private ShippingPolicy() {}

    // Negative disables the global promotion; zero waives shipping for every order.
    public static BigDecimal threshold(RuntimeConfigService config) {
        BigDecimal value = config == null ? null : config.getBigDecimal("order.free-shipping-threshold", DEFAULT_THRESHOLD);
        if (value == null) return DEFAULT_THRESHOLD;
        if (value.signum() < 0) return new BigDecimal("-1.00");
        return value.setScale(2, RoundingMode.CEILING);
    }

    public static BigDecimal fee(RuntimeConfigService config) {
        BigDecimal value = config == null ? null : config.getBigDecimal("order.default-shipping-fee", DEFAULT_FEE);
        return (value == null ? DEFAULT_FEE : value.max(BigDecimal.ZERO)).setScale(2, RoundingMode.HALF_UP);
    }
}
