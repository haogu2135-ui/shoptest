package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Positive;
import javax.validation.constraints.Size;
import java.util.List;

@Data
public class AdminProductBatchStockRequest {
    public static final int MAX_BATCH_SIZE = 100;
    public static final int MAX_AMOUNT = 1_000_000;

    @NotEmpty(message = "productIds must not be empty")
    @Size(min = 1, max = MAX_BATCH_SIZE, message = "too many productIds")
    private List<@NotNull(message = "productId must not be null") @Positive(message = "productId must be positive") Long> productIds;

    @NotBlank(message = "mode is required")
    @Size(max = 20, message = "mode is invalid")
    private String mode;

    @NotNull(message = "amount is required")
    @Min(value = 0, message = "amount must be at least 0")
    @Max(value = MAX_AMOUNT, message = "amount must not exceed 1000000")
    private Integer amount;
}
