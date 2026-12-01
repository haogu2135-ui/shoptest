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
import java.time.LocalDateTime;

@Data
@Entity
@Table(
        name = "stock_alerts",
        uniqueConstraints = @UniqueConstraint(name = "uk_stock_alerts_user_product", columnNames = {"user_id", "product_id"}),
        indexes = @Index(name = "idx_stock_alerts_product_status", columnList = "product_id,status")
)
public class StockAlert implements Serializable {
    private static final long serialVersionUID = 1L;

    public static final String STATUS_ACTIVE = "ACTIVE";
    public static final String STATUS_NOTIFIED = "NOTIFIED";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    @NotNull
    private Long userId;

    @Column(name = "product_id", nullable = false)
    @NotNull
    private Long productId;

    @Column(name = "email", length = 160)
    @Size(max = 160)
    private String email;

    @Column(name = "status", nullable = false, length = 20)
    @NotBlank
    @Size(max = 20)
    private String status = STATUS_ACTIVE;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "notified_at")
    private LocalDateTime notifiedAt;

    @PrePersist
    protected void onCreate() {
        if (createdAt == null) {
            createdAt = LocalDateTime.now();
        }
        if (status == null || status.isBlank()) {
            status = STATUS_ACTIVE;
        }
    }
}
