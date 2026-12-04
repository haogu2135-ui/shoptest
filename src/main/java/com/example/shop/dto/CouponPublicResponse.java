package com.example.shop.dto;

import com.example.shop.entity.Coupon;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

public class CouponPublicResponse {
    private Long id;
    private String name;
    private String code;
    private String couponType;
    private BigDecimal thresholdAmount;
    private BigDecimal reductionAmount;
    private Integer discountPercent;
    private BigDecimal maxDiscountAmount;
    private Integer remainingQuantity;
    private LocalDateTime startAt;
    private LocalDateTime endAt;
    private String description;
    private String applicableScope;
    private List<Long> applicableCategoryIds;
    private List<Long> applicableProductIds;
    private Integer maxClaimsPerUser;
    private Integer userClaimedCount;
    private Boolean claimedByCurrentUser;
    private Boolean canClaim;

    public static CouponPublicResponse from(Coupon coupon) {
        if (coupon == null) {
            return null;
        }
        CouponPublicResponse response = new CouponPublicResponse();
        response.setId(coupon.getId());
        response.setName(coupon.getName());
        response.setCode(coupon.getCode());
        response.setCouponType(coupon.getCouponType());
        response.setThresholdAmount(coupon.getThresholdAmount());
        response.setReductionAmount(coupon.getReductionAmount());
        response.setDiscountPercent(coupon.getDiscountPercent());
        response.setMaxDiscountAmount(coupon.getMaxDiscountAmount());
        response.setRemainingQuantity(remainingQuantity(coupon));
        response.setStartAt(coupon.getStartAt());
        response.setEndAt(coupon.getEndAt());
        response.setDescription(coupon.getDescription());
        response.setApplicableScope(coupon.getApplicableScope() == null || coupon.getApplicableScope().isBlank()
                ? "ALL" : coupon.getApplicableScope());
        response.setApplicableCategoryIds(Coupon.parseIdList(coupon.getApplicableCategoryIds()));
        response.setApplicableProductIds(Coupon.parseIdList(coupon.getApplicableProductIds()));
        response.setMaxClaimsPerUser(coupon.getMaxClaimsPerUser() == null || coupon.getMaxClaimsPerUser() < 1
                ? 1 : coupon.getMaxClaimsPerUser());
        response.applyUserClaimCount(0);
        return response;
    }

    public void applyUserClaimCount(int claimedCount) {
        int safeClaimed = Math.max(0, claimedCount);
        int maxAllowed = maxClaimsPerUser == null || maxClaimsPerUser < 1 ? 1 : maxClaimsPerUser;
        boolean hasRemainingStock = remainingQuantity == null || remainingQuantity > 0;
        this.userClaimedCount = safeClaimed;
        this.claimedByCurrentUser = safeClaimed > 0;
        this.canClaim = hasRemainingStock && safeClaimed < maxAllowed;
    }

    private static Integer remainingQuantity(Coupon coupon) {
        Integer totalQuantity = coupon.getTotalQuantity();
        if (totalQuantity == null) {
            return null;
        }
        int claimedQuantity = coupon.getClaimedQuantity() == null ? 0 : Math.max(0, coupon.getClaimedQuantity());
        return Math.max(0, totalQuantity - claimedQuantity);
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getCode() {
        return code;
    }

    public void setCode(String code) {
        this.code = code;
    }

    public String getCouponType() {
        return couponType;
    }

    public void setCouponType(String couponType) {
        this.couponType = couponType;
    }

    public BigDecimal getThresholdAmount() {
        return thresholdAmount;
    }

    public void setThresholdAmount(BigDecimal thresholdAmount) {
        this.thresholdAmount = thresholdAmount;
    }

    public BigDecimal getReductionAmount() {
        return reductionAmount;
    }

    public void setReductionAmount(BigDecimal reductionAmount) {
        this.reductionAmount = reductionAmount;
    }

    public Integer getDiscountPercent() {
        return discountPercent;
    }

    public void setDiscountPercent(Integer discountPercent) {
        this.discountPercent = discountPercent;
    }

    public BigDecimal getMaxDiscountAmount() {
        return maxDiscountAmount;
    }

    public void setMaxDiscountAmount(BigDecimal maxDiscountAmount) {
        this.maxDiscountAmount = maxDiscountAmount;
    }

    public Integer getRemainingQuantity() {
        return remainingQuantity;
    }

    public void setRemainingQuantity(Integer remainingQuantity) {
        this.remainingQuantity = remainingQuantity;
    }

    public LocalDateTime getStartAt() {
        return startAt;
    }

    public void setStartAt(LocalDateTime startAt) {
        this.startAt = startAt;
    }

    public LocalDateTime getEndAt() {
        return endAt;
    }

    public void setEndAt(LocalDateTime endAt) {
        this.endAt = endAt;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public String getApplicableScope() {
        return applicableScope;
    }

    public void setApplicableScope(String applicableScope) {
        this.applicableScope = applicableScope;
    }

    public List<Long> getApplicableCategoryIds() {
        return applicableCategoryIds;
    }

    public void setApplicableCategoryIds(List<Long> applicableCategoryIds) {
        this.applicableCategoryIds = applicableCategoryIds;
    }

    public List<Long> getApplicableProductIds() {
        return applicableProductIds;
    }

    public void setApplicableProductIds(List<Long> applicableProductIds) {
        this.applicableProductIds = applicableProductIds;
    }

    public Integer getMaxClaimsPerUser() {
        return maxClaimsPerUser;
    }

    public void setMaxClaimsPerUser(Integer maxClaimsPerUser) {
        this.maxClaimsPerUser = maxClaimsPerUser;
    }

    public Integer getUserClaimedCount() {
        return userClaimedCount;
    }

    public void setUserClaimedCount(Integer userClaimedCount) {
        this.userClaimedCount = userClaimedCount;
    }

    public Boolean getClaimedByCurrentUser() {
        return claimedByCurrentUser;
    }

    public void setClaimedByCurrentUser(Boolean claimedByCurrentUser) {
        this.claimedByCurrentUser = claimedByCurrentUser;
    }

    public Boolean getCanClaim() {
        return canClaim;
    }

    public void setCanClaim(Boolean canClaim) {
        this.canClaim = canClaim;
    }
}
