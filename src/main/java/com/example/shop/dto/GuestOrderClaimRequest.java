package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import javax.validation.constraints.Size;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class GuestOrderClaimRequest {
    @Size(max = 32, message = "Order number must be 32 characters or fewer")
    private String orderNo;

    private Boolean claimAll;
}
