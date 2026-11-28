package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

@Data
public class CouponRedeemCodeRequest {
    @NotBlank
    @Size(max = 64)
    private String code;
}
