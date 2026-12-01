package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;

@Data
public class AdminLoyaltyAdjustRequest {
    @NotNull(message = "pointsDelta is required")
    private Integer pointsDelta;

    @NotBlank(message = "reason is required")
    @Size(max = 200, message = "reason must be 200 characters or fewer")
    private String reason;

    @Size(max = 80, message = "idempotencyKey must be 80 characters or fewer")
    private String idempotencyKey;
}
