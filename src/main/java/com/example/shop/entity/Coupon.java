package com.example.shop.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.GeneratedValue;
import javax.persistence.GenerationType;
import javax.persistence.Id;
import javax.persistence.Index;
import javax.persistence.Table;
import java.io.Serializable;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import javax.validation.constraints.DecimalMin;
import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

@Data
@Entity
@Table(name = "coupons", indexes = {
        @Index(name = "idx_coupons_public_claimable", columnList = "scope,status,start_at,end_at,total_quantity,claimed_quantity,id")
})
public class Coupon implements Serializable {
    private static final long serialVersionUID = 1L;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    @NotBlank
    @Size(max = 100)
    private String name;

    @Column(name = "code", length = 64, unique = true)
    @Size(max = 64)
    private String code;

    @Column(name = "coupon_type", nullable = false)
    @NotBlank
    @Size(max = 30)
    private String couponType;

    @Column(nullable = false)
    @NotBlank
    @Size(max = 30)
    private String scope = "PUBLIC";

    @Column(nullable = false)
    @NotBlank
    @Size(max = 20)
    private String status = "ACTIVE";

    @Column(name = "threshold_amount")
    @DecimalMin("0.00")
    private BigDecimal thresholdAmount;

    @Column(name = "reduction_amount")
    @DecimalMin("0.00")
    private BigDecimal reductionAmount;

    @Column(name = "discount_percent")
    @Min(1)
    @Max(99)
    private Integer discountPercent;

    @Column(name = "max_discount_amount")
    @DecimalMin("0.00")
    private BigDecimal maxDiscountAmount;

    @Column(name = "total_quantity")
    @Min(0)
    private Integer totalQuantity;

    @Column(name = "claimed_quantity")
    @Min(0)
    private Integer claimedQuantity = 0;

    @Column(name = "used_count")
    @Min(0)
    private Integer usedCount = 0;

    @Column(name = "start_at")
    private LocalDateTime startAt;

    @Column(name = "end_at")
    private LocalDateTime endAt;

    @Column(columnDefinition = "TEXT")
    @Size(max = 2000)
    private String description;

    @Column(name = "applicable_scope", nullable = false, length = 20)
    @NotBlank
    @Size(max = 20)
    private String applicableScope = "ALL";

    @Column(name = "applicable_category_ids", columnDefinition = "TEXT")
    @JsonIgnore
    private String applicableCategoryIds;

    @Column(name = "applicable_product_ids", columnDefinition = "TEXT")
    @JsonIgnore
    private String applicableProductIds;

    @Column(name = "max_claims_per_user", nullable = false)
    @Min(1)
    private Integer maxClaimsPerUser = 1;

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @JsonProperty("applicableCategoryIds")
    public List<Long> getApplicableCategoryIdList() {
        return parseIdList(applicableCategoryIds);
    }

    @JsonProperty("applicableCategoryIds")
    public void setApplicableCategoryIdList(List<Long> ids) {
        this.applicableCategoryIds = formatIdList(ids);
    }

    @JsonProperty("applicableProductIds")
    public List<Long> getApplicableProductIdList() {
        return parseIdList(applicableProductIds);
    }

    @JsonProperty("applicableProductIds")
    public void setApplicableProductIdList(List<Long> ids) {
        this.applicableProductIds = formatIdList(ids);
    }

    public static List<Long> parseIdList(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        String cleaned = raw.trim();
        if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
            cleaned = cleaned.substring(1, cleaned.length() - 1).trim();
        }
        if (cleaned.isEmpty()) {
            return List.of();
        }
        Set<Long> unique = new LinkedHashSet<>();
        for (String token : cleaned.split(",")) {
            String trimmed = token == null ? "" : token.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            if (trimmed.startsWith("\"") && trimmed.endsWith("\"") && trimmed.length() >= 2) {
                trimmed = trimmed.substring(1, trimmed.length() - 1).trim();
            }
            if (trimmed.matches("\\d+")) {
                try {
                    long parsed = Long.parseLong(trimmed);
                    if (parsed > 0) {
                        unique.add(parsed);
                    }
                } catch (NumberFormatException ignored) {
                    continue;
                }
            }
        }
        return unique.isEmpty() ? List.of() : new ArrayList<>(unique);
    }

    public static String formatIdList(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return null;
        }
        Set<Long> unique = new LinkedHashSet<>();
        for (Long id : ids) {
            if (id != null && id > 0) {
                unique.add(id);
            }
        }
        if (unique.isEmpty()) {
            return null;
        }
        StringBuilder builder = new StringBuilder("[");
        boolean first = true;
        for (Long id : unique) {
            if (!first) {
                builder.append(',');
            }
            builder.append(id);
            first = false;
        }
        builder.append(']');
        return builder.toString();
    }
}
