package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.DecimalMax;
import javax.validation.constraints.DecimalMin;
import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

@Data
public class ProductListQuery {
    @Size(max = 120)
    private String keyword;
    @Min(1)
    private Long categoryId;
    private Boolean includeChildren;
    private Boolean discount;
    private Boolean featured;
    @Size(max = 120)
    private String brand;
    private Boolean inStockOnly;
    @DecimalMin("0.0")
    @DecimalMax("5.0")
    private BigDecimal minRating;
    @DecimalMin("0.00")
    private BigDecimal minPrice;
    @DecimalMin("0.00")
    private BigDecimal maxPrice;
    @Size(max = 32)
    private List<@Size(max = 64) String> petSizes;
    @Size(max = 32)
    private List<@Size(max = 64) String> materials;
    @Size(max = 32)
    private List<@Size(max = 64) String> colors;
    @Size(max = 40)
    private String petType;
    @Size(max = 40)
    private String lifeStage;
    @Size(max = 80)
    private String collection;
    @Size(max = 40)
    private String status;
    @Size(max = 40)
    private String level;
    @Min(0)
    private Integer page;
    @Min(1)
    @Max(500)
    private Integer size;
    @Size(max = 80)
    private String sort;
}
