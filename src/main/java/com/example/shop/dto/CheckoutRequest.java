package com.example.shop.dto;

import lombok.Data;
import java.math.BigDecimal;
import javax.validation.constraints.DecimalMin;
import javax.validation.constraints.Digits;

import javax.validation.constraints.Email;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;
import java.util.List;

@Data
public class CheckoutRequest {
    @DecimalMin("0.00")
    @Digits(integer = 16, fraction = 2)
    private BigDecimal expectedTotalAmount;

    private Long userId;

    @NotEmpty
    @Size(max = 80)
    private List<@NotNull @Min(1) Long> cartItemIds;

    @NotEmpty
    @Size(max = 500)
    private String shippingAddress;

    @NotBlank
    @Size(max = 120)
    private String recipientName;

    @NotBlank
    @Size(max = 40)
    @Pattern(regexp = "^(?=(?:.*\\d){6,20})\\+?[\\d\\s().-]{6,40}$")
    private String recipientPhone;

    @Email
    @Size(max = 160)
    private String contactEmail;

    @NotEmpty
    @Size(max = 50)
    private String paymentMethod;

    private Long userCouponId;

    @Size(max = 64)
    private String couponCode;

    private Boolean autoSelectCoupon;

    @Size(max = 500)
    private String customerNote;

    private Boolean invoiceRequested;

    @Size(max = 13)
    private String taxRfc;

    @Size(max = 200)
    private String taxLegalName;

    @Size(max = 10)
    private String taxCfdiUse;

    @Size(max = 10)
    private String taxPostalCode;

    @Size(max = 10)
    private String taxRegime;
}
