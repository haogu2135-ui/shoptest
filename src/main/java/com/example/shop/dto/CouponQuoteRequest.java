package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.Size;
import java.util.List;

@Data
public class CouponQuoteRequest {
    private Long userId;

    @NotEmpty
    private List<Long> cartItemIds;

    private Long userCouponId;

    @Size(max = 64)
    private String couponCode;

    private Boolean autoSelectCoupon;
}
