package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

@Data
public class CouponUpsertRequest {
    @NotBlank
    private String name;

    @Size(max = 64)
    private String code;

    @NotBlank
    private String couponType;

    private String scope;
    private String status;
    private BigDecimal thresholdAmount;
    private BigDecimal reductionAmount;
    private Integer discountPercent;
    private BigDecimal maxDiscountAmount;
    private Integer totalQuantity;
    private LocalDateTime startAt;
    private LocalDateTime endAt;
    private String description;

    @Size(max = 20)
    private String applicableScope;

    private List<Long> applicableCategoryIds;
    private List<Long> applicableProductIds;

    @Min(1)
    @Max(100)
    private Integer maxClaimsPerUser;
}
