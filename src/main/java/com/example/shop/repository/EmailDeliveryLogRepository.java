package com.example.shop.repository;

import com.example.shop.entity.EmailDeliveryLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

@Repository
public interface EmailDeliveryLogRepository extends JpaRepository<EmailDeliveryLog, Long> {

    @Query("SELECT e FROM EmailDeliveryLog e "
            + "WHERE (:status IS NULL OR UPPER(e.status) = :status) "
            + "AND (:templateType IS NULL OR UPPER(e.templateType) = :templateType) "
            + "ORDER BY e.createdAt DESC, e.id DESC")
    Page<EmailDeliveryLog> searchDeliveries(@Param("status") String status,
                                            @Param("templateType") String templateType,
                                            Pageable pageable);

    @Query("SELECT e FROM EmailDeliveryLog e "
            + "WHERE e.status = :status "
            + "AND e.attemptCount < e.maxAttempts "
            + "AND (e.nextRetryAt IS NULL OR e.nextRetryAt <= :now) "
            + "ORDER BY e.nextRetryAt ASC, e.id ASC")
    List<EmailDeliveryLog> findDueRetries(@Param("status") String status,
                                          @Param("now") LocalDateTime now,
                                          Pageable pageable);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE EmailDeliveryLog e "
            + "SET e.status = :retryingStatus, e.updatedAt = :now "
            + "WHERE e.id = :id "
            + "AND e.status = :expectedStatus "
            + "AND e.attemptCount < e.maxAttempts "
            + "AND (e.nextRetryAt IS NULL OR e.nextRetryAt <= :now)")
    int claimForAutoRetry(@Param("id") Long id,
                          @Param("expectedStatus") String expectedStatus,
                          @Param("retryingStatus") String retryingStatus,
                          @Param("now") LocalDateTime now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE EmailDeliveryLog e "
            + "SET e.status = :retryingStatus, e.updatedAt = :now "
            + "WHERE e.id = :id "
            + "AND e.status IN :claimableStatuses")
    int claimForManualReplay(@Param("id") Long id,
                             @Param("claimableStatuses") Collection<String> claimableStatuses,
                             @Param("retryingStatus") String retryingStatus,
                             @Param("now") LocalDateTime now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE EmailDeliveryLog e "
            + "SET e.status = :pendingStatus, e.nextRetryAt = :now, e.updatedAt = :now "
            + "WHERE e.status = :retryingStatus "
            + "AND e.updatedAt <= :staleBefore "
            + "AND e.attemptCount < e.maxAttempts")
    int recoverStaleRetryingToPending(@Param("retryingStatus") String retryingStatus,
                                      @Param("pendingStatus") String pendingStatus,
                                      @Param("staleBefore") LocalDateTime staleBefore,
                                      @Param("now") LocalDateTime now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE EmailDeliveryLog e "
            + "SET e.status = :failedStatus, e.nextRetryAt = NULL, e.updatedAt = :now "
            + "WHERE e.status = :retryingStatus "
            + "AND e.updatedAt <= :staleBefore "
            + "AND e.attemptCount >= e.maxAttempts")
    int recoverStaleRetryingToFailed(@Param("retryingStatus") String retryingStatus,
                                     @Param("failedStatus") String failedStatus,
                                     @Param("staleBefore") LocalDateTime staleBefore,
                                     @Param("now") LocalDateTime now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM EmailDeliveryLog e "
            + "WHERE e.status IN :statuses "
            + "AND e.updatedAt < :cutoff")
    int deleteByStatusInAndUpdatedAtBefore(@Param("statuses") Collection<String> statuses,
                                           @Param("cutoff") LocalDateTime cutoff);

    @Query("SELECT e.status, COUNT(e) FROM EmailDeliveryLog e GROUP BY e.status")
    List<Object[]> countByStatus();
}
