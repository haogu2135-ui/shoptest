package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.Min;
import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.util.List;

@Data
public class CouponGrantRequest {
    @NotEmpty
    @Size(max = 1000)
    private List<@NotNull @Min(1) Long> userIds;
}
