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
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.io.Serializable;
import java.time.LocalDateTime;

@Data
@Entity
@Table(
        name = "inventory_stock_ledger",
        indexes = @Index(
                name = "idx_inventory_stock_ledger_prod_created",
                columnList = "product_id,created_at,id"
        )
)
public class InventoryStockLedger implements Serializable {
    private static final long serialVersionUID = 1L;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "product_id", nullable = false)
    @NotNull
    private Long productId;

    @Column(name = "event_type", nullable = false, length = 40)
    @NotBlank
    @Size(max = 40)
    private String eventType;

    @Column(name = "delta", nullable = false)
    @NotNull
    private Integer delta;

    @Column(name = "stock_before", nullable = false)
    @NotNull
    private Integer stockBefore;

    @Column(name = "stock_after", nullable = false)
    @NotNull
    private Integer stockAfter;

    @Column(name = "reference_type", length = 40)
    @Size(max = 40)
    private String referenceType;

    @Column(name = "reference_id", length = 80)
    @Size(max = 80)
    private String referenceId;

    @Column(name = "actor_name", length = 120)
    @Size(max = 120)
    private String actorName;

    @Column(name = "reason", length = 255)
    @Size(max = 255)
    private String reason;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        if (createdAt == null) {
            createdAt = LocalDateTime.now();
        }
    }
}
