package com.example.shop.entity;

import lombok.Data;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.GeneratedValue;
import javax.persistence.GenerationType;
import javax.persistence.Id;
import javax.persistence.Index;
import javax.persistence.PrePersist;
import javax.persistence.Table;
import javax.persistence.UniqueConstraint;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.io.Serializable;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Data
@Entity
@Table(
        name = "loyalty_ledger",
        uniqueConstraints = @UniqueConstraint(
                name = "uk_loyalty_event_ref_key",
                columnNames = {"event_type", "reference_key"}
        ),
        indexes = {
                @Index(
                        name = "idx_loyalty_ledger_user_created",
                        columnList = "user_id,created_at,id"
                ),
                @Index(
                        name = "idx_loyalty_ledger_event_ref",
                        columnList = "event_type,reference_type,reference_id"
                )
        }
)
public class LoyaltyLedger implements Serializable {
    private static final long serialVersionUID = 1L;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    @NotNull
    private Long userId;

    @Column(name = "delta_points", nullable = false)
    @NotNull
    private Integer deltaPoints;

    @Column(name = "balance_after", nullable = false)
    @NotNull
    private Integer balanceAfter;

    @Column(name = "event_type", nullable = false, length = 30)
    @NotBlank
    @Size(max = 30)
    private String eventType;

    @Column(name = "reference_type", length = 30)
    @Size(max = 30)
    private String referenceType;

    @Column(name = "reference_id")
    private Long referenceId;

    @Column(name = "reference_key", length = 120)
    @Size(max = 120)
    private String referenceKey;

    @Column(name = "spend_delta", precision = 12, scale = 2)
    private BigDecimal spendDelta;

    @Column(name = "description", length = 255)
    @Size(max = 255)
    private String description;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        if (createdAt == null) {
            createdAt = LocalDateTime.now();
        }
    }
}
