package com.example.shop.service;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ShippingPolicyTest {
    private final RuntimeConfigService config = mock(RuntimeConfigService.class);

    @Test
    void thresholdOnlyUnlocksAtTheFirstQualifyingCent() {
        when(config.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(null, new BigDecimal("-0.001"), BigDecimal.ZERO, new BigDecimal("10.001"));
        assertEquals(new BigDecimal("899.00"), ShippingPolicy.threshold(config));
        assertEquals(new BigDecimal("-1.00"), ShippingPolicy.threshold(config));
        assertEquals(new BigDecimal("0.00"), ShippingPolicy.threshold(config));
        assertEquals(new BigDecimal("10.01"), ShippingPolicy.threshold(config));
    }

    @Test
    void invalidFeeCannotDiscountTheOrderAndFractionalCentsRoundOnce() {
        when(config.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00")))
                .thenReturn(null, new BigDecimal("-1"), new BigDecimal("15.005"));
        assertEquals(new BigDecimal("30.00"), ShippingPolicy.fee(config));
        assertEquals(new BigDecimal("0.00"), ShippingPolicy.fee(config));
        assertEquals(new BigDecimal("15.01"), ShippingPolicy.fee(config));
    }
}
