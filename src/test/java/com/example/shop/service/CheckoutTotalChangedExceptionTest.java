package com.example.shop.service;

import com.example.shop.controller.OrderController;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import org.junit.jupiter.api.Test;

import javax.validation.Validation;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CheckoutTotalChangedExceptionTest {
    @Test
    void conflictReturnsOnlyTheTrustedTotalAndPublicErrorFieldsEvenForFreeOrders() {
        var controller = new OrderController(null, null, null, null);
        var response = controller.checkoutTotalChanged(new CheckoutTotalChangedException(BigDecimal.ZERO));
        assertEquals(409, response.getStatusCodeValue());
        assertEquals("no-store", response.getHeaders().getCacheControl());
        assertEquals(Map.of("code", "CHECKOUT_TOTAL_CHANGED", "error", "Checkout total changed",
                "currentTotalAmount", BigDecimal.ZERO), response.getBody());
    }

    @Test
    void bothCheckoutPayloadsAllowLegacyOrZeroButRejectNegativeAndFractionalCents() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            for (Class<?> type : List.of(CheckoutRequest.class, GuestCheckoutRequest.class)) {
                assertTrue(validator.validateValue(type, "expectedTotalAmount", null).isEmpty());
                assertTrue(validator.validateValue(type, "expectedTotalAmount", BigDecimal.ZERO).isEmpty());
                assertFalse(validator.validateValue(type, "expectedTotalAmount", new BigDecimal("-0.01")).isEmpty());
                assertFalse(validator.validateValue(type, "expectedTotalAmount", new BigDecimal("1.001")).isEmpty());
            }
        }
    }
}
