package com.example.shop.dto;

import com.example.shop.entity.Coupon;
import com.example.shop.entity.UserCoupon;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class LoyaltyRedeemResponse {
    private int pointsBalance;
    private Coupon coupon;
    private UserCoupon userCoupon;
}
