package com.example.shop.entity;

import lombok.Data;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.Id;
import javax.persistence.PrePersist;
import javax.persistence.PreUpdate;
import javax.persistence.Table;
import javax.validation.constraints.DecimalMin;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.io.Serializable;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;

@Data
@Entity
@Table(name = "loyalty_accounts")
public class LoyaltyAccount implements Serializable {
    private static final long serialVersionUID = 1L;

    @Id
    @Column(name = "user_id", nullable = false)
    @NotNull
    private Long userId;

    @Column(name = "points_balance", nullable = false)
    @NotNull
    @Min(0)
    private Integer pointsBalance = 0;

    @Column(name = "lifetime_points", nullable = false)
    @NotNull
    @Min(0)
    private Integer lifetimePoints = 0;

    @Column(name = "lifetime_spend", nullable = false, precision = 12, scale = 2)
    @NotNull
    @DecimalMin("0.00")
    private BigDecimal lifetimeSpend = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

    @Column(name = "tier", nullable = false, length = 20)
    @NotBlank
    @Size(max = 20)
    private String tier = "BRONZE";

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        normalizeDefaults();
    }

    @PreUpdate
    protected void onUpdate() {
        normalizeDefaults();
    }

    private void normalizeDefaults() {
        if (pointsBalance == null || pointsBalance < 0) {
            pointsBalance = 0;
        }
        if (lifetimePoints == null || lifetimePoints < 0) {
            lifetimePoints = 0;
        }
        if (lifetimeSpend == null || lifetimeSpend.compareTo(BigDecimal.ZERO) < 0) {
            lifetimeSpend = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        } else {
            lifetimeSpend = lifetimeSpend.setScale(2, RoundingMode.HALF_UP);
        }
        if (tier == null || tier.isBlank()) {
            tier = "BRONZE";
        }
        updatedAt = LocalDateTime.now();
    }
}
