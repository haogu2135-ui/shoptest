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
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.io.Serializable;
import java.time.LocalDateTime;

@Data
@Entity
@Table(
        name = "email_delivery_logs",
        indexes = @Index(
                name = "idx_email_delivery_status_retry",
                columnList = "status,next_retry_at"
        )
)
public class EmailDeliveryLog implements Serializable {
    private static final long serialVersionUID = 1L;

    public static final String STATUS_PENDING_RETRY = "PENDING_RETRY";
    public static final String STATUS_RETRYING = "RETRYING";
    public static final String STATUS_FAILED = "FAILED";
    public static final String STATUS_SENT = "SENT";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "template_type", nullable = false, length = 40)
    @NotBlank
    @Size(max = 40)
    private String templateType;

    @Column(name = "recipient_email", nullable = false, length = 255)
    @NotBlank
    @Size(max = 255)
    private String recipientEmail;

    @Column(name = "subject", nullable = false, length = 255)
    @NotBlank
    @Size(max = 255)
    private String subject;

    @Column(name = "body_text", columnDefinition = "TEXT")
    private String bodyText;

    @Column(name = "body_html", columnDefinition = "MEDIUMTEXT")
    private String bodyHtml;

    @Column(name = "status", nullable = false, length = 24)
    @NotBlank
    @Size(max = 24)
    private String status;

    @Column(name = "attempt_count", nullable = false)
    @NotNull
    private Integer attemptCount = 0;

    @Column(name = "max_attempts", nullable = false)
    @NotNull
    private Integer maxAttempts = 3;

    @Column(name = "next_retry_at")
    private LocalDateTime nextRetryAt;

    @Column(name = "reference_type", length = 40)
    @Size(max = 40)
    private String referenceType;

    @Column(name = "reference_id", length = 80)
    @Size(max = 80)
    private String referenceId;

    @Column(name = "last_error", length = 500)
    @Size(max = 500)
    private String lastError;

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
        if (attemptCount == null) {
            attemptCount = 0;
        }
        if (maxAttempts == null || maxAttempts <= 0) {
            maxAttempts = 3;
        }
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
    }
}
