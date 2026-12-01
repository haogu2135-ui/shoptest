package com.example.shop.dto;

import lombok.Data;

import javax.validation.Valid;
import javax.validation.constraints.DecimalMin;
import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

@Data
public class GuestCouponQuoteRequest {
    @Size(max = 64)
    private String code;

    @DecimalMin("0.00")
    private BigDecimal subtotal;

    @DecimalMin("0.00")
    private BigDecimal shippingFee;

    @Valid
    private List<GuestQuoteItem> items;

    @Data
    public static class GuestQuoteItem {
        @NotNull
        @Min(1)
        private Long productId;

        @NotNull
        @Min(1)
        @Max(999)
        private Integer quantity;

        @DecimalMin("0.00")
        private BigDecimal unitPrice;

        @Size(max = 2000)
        private String selectedSpecs;
    }
}
