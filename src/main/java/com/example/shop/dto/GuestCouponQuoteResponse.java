package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;

@Data
@AllArgsConstructor
@NoArgsConstructor
public class GuestCouponQuoteResponse {
    public static final String REASON_CODE_REQUIRED = "CODE_REQUIRED";
    public static final String REASON_INVALID_CODE = "INVALID_CODE";
    public static final String REASON_COUPON_NOT_FOUND = "COUPON_NOT_FOUND";
    public static final String REASON_COUPON_INACTIVE = "COUPON_INACTIVE";
    public static final String REASON_COUPON_NOT_STARTED = "COUPON_NOT_STARTED";
    public static final String REASON_COUPON_EXPIRED = "COUPON_EXPIRED";
    public static final String REASON_COUPON_OUT_OF_STOCK = "COUPON_OUT_OF_STOCK";
    public static final String REASON_EMPTY_CART = "EMPTY_CART";
    public static final String REASON_SCOPE_NOT_APPLICABLE = "SCOPE_NOT_APPLICABLE";
    public static final String REASON_MIN_SPEND_NOT_MET = "MIN_SPEND_NOT_MET";
    public static final String REASON_COUPON_NOT_APPLICABLE = "COUPON_NOT_APPLICABLE";

    private boolean valid;
    private String code;
    private String couponName;
    private BigDecimal subtotal;
    private BigDecimal discountAmount;
    private BigDecimal finalAmount;
    private String reason;
    private String reasonCode;

    public GuestCouponQuoteResponse(boolean valid,
                                    String code,
                                    String couponName,
                                    BigDecimal subtotal,
                                    BigDecimal discountAmount,
                                    BigDecimal finalAmount,
                                    String reason) {
        this(valid, code, couponName, subtotal, discountAmount, finalAmount, reason, null);
    }
}
