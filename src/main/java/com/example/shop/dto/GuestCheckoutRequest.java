package com.example.shop.dto;

import lombok.Data;
import java.math.BigDecimal;
import javax.validation.constraints.DecimalMin;
import javax.validation.constraints.Digits;

import javax.validation.Valid;
import javax.validation.constraints.Email;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;
import java.util.List;

@Data
public class GuestCheckoutRequest {
    @DecimalMin("0.00")
    @Digits(integer = 16, fraction = 2)
    private BigDecimal expectedTotalAmount;

    @NotBlank
    @Email
    @Size(max = 160)
    private String guestEmail;

    @NotBlank
    @Size(max = 120)
    private String guestName;

    @NotBlank
    @Size(max = 40)
    @Pattern(regexp = "^(?=(?:.*\\d){6,20})\\+?[\\d\\s().-]{6,40}$")
    private String guestPhone;

    @NotBlank
    @Size(max = 500)
    private String shippingAddress;

    @NotBlank
    @Size(max = 50)
    private String paymentMethod;

    @Valid
    @NotEmpty
    @Size(max = 80)
    private List<GuestCheckoutItemRequest> items;

    @Size(max = 500)
    private String customerNote;

    @Size(max = 64)
    private String couponCode;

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
