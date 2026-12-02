package com.example.shop.repository;

import com.example.shop.entity.EmailDeliveryLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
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

    @Query("SELECT e.status, COUNT(e) FROM EmailDeliveryLog e GROUP BY e.status")
    List<Object[]> countByStatus();
}
