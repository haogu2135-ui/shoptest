package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class LoyaltyRedeemRequest {
    @NotBlank(message = "rewardCode is required")
    @Size(max = 40)
    private String rewardCode;

    @Size(max = 80)
    private String idempotencyKey;

    public LoyaltyRedeemRequest(String rewardCode) {
        this.rewardCode = rewardCode;
    }
}
