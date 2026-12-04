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
import javax.validation.constraints.NotNull;
import java.io.Serializable;
import java.time.LocalDateTime;

@Data
@Entity
@Table(
        name = "user_browsing_history",
        uniqueConstraints = @UniqueConstraint(name = "uk_user_browsing_history_user_product", columnNames = {"user_id", "product_id"}),
        indexes = @Index(name = "idx_user_browsing_history_user_viewed", columnList = "user_id,last_viewed_at")
)
public class BrowsingHistory implements Serializable {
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

    @Column(name = "view_count", nullable = false)
    private Integer viewCount = 1;

    @Column(name = "last_viewed_at", nullable = false)
    private LocalDateTime lastViewedAt;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        LocalDateTime now = LocalDateTime.now();
        if (viewCount == null || viewCount < 1) {
            viewCount = 1;
        }
        if (lastViewedAt == null) {
            lastViewedAt = now;
        }
        if (createdAt == null) {
            createdAt = now;
        }
    }
}
