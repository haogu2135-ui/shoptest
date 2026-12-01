package com.example.shop.entity;

import lombok.Data;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.GeneratedValue;
import javax.persistence.GenerationType;
import javax.persistence.Id;
import javax.persistence.Index;
import javax.persistence.PrePersist;
import javax.persistence.PreUpdate;
import javax.persistence.Table;
import javax.persistence.UniqueConstraint;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.io.Serializable;
import java.time.LocalDateTime;

@Data
@Entity
@Table(
        name = "saved_cart_items",
        uniqueConstraints = @UniqueConstraint(
                name = "uk_saved_cart_user_product_specs",
                columnNames = {"user_id", "product_id", "selected_specs_hash"}
        ),
        indexes = @Index(name = "idx_saved_cart_user_updated", columnList = "user_id,updated_at")
)
public class SavedCartItem implements Serializable {
    private static final long serialVersionUID = 1L;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    @NotNull
    private Long userId;

    @Column(name = "product_id", nullable = false)
    @NotNull
    private Long productId;

    @Column(name = "quantity", nullable = false)
    @NotNull
    @Min(1)
    private Integer quantity = 1;

    @Column(name = "selected_specs", columnDefinition = "TEXT")
    @Size(max = 2000)
    private String selectedSpecs;

    @Column(name = "selected_specs_hash", nullable = false, length = 64)
    @NotNull
    @Size(max = 64)
    private String selectedSpecsHash = "";

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        LocalDateTime now = LocalDateTime.now();
        if (createdAt == null) {
            createdAt = now;
        }
        if (updatedAt == null) {
            updatedAt = now;
        }
        if (quantity == null || quantity < 1) {
            quantity = 1;
        }
        if (selectedSpecsHash == null) {
            selectedSpecsHash = "";
        }
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
        if (quantity == null || quantity < 1) {
            quantity = 1;
        }
        if (selectedSpecsHash == null) {
            selectedSpecsHash = "";
        }
    }
}
