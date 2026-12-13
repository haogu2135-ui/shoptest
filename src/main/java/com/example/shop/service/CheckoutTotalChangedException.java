package com.example.shop.service;

import java.math.BigDecimal;

public final class CheckoutTotalChangedException extends RuntimeException {
    private final BigDecimal currentTotalAmount;

    public CheckoutTotalChangedException(BigDecimal currentTotalAmount) {
        super("Checkout total changed");
        this.currentTotalAmount = currentTotalAmount;
    }

    public BigDecimal getCurrentTotalAmount() {
        return currentTotalAmount;
    }
}
