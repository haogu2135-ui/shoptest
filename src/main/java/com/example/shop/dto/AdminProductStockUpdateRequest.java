package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;

@Data
public class AdminProductStockUpdateRequest {
    @NotBlank(message = "mode is required")
    @Size(max = 20, message = "mode is invalid")
    private String mode;

    @NotNull(message = "amount is required")
    @Min(value = 0, message = "amount must be at least 0")
    @Max(value = AdminProductBatchStockRequest.MAX_AMOUNT, message = "amount must not exceed 1000000")
    private Integer amount;
}
