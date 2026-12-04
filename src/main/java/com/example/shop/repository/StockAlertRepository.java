package com.example.shop.repository;

import com.example.shop.entity.StockAlert;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface StockAlertRepository extends JpaRepository<StockAlert, Long> {
    List<StockAlert> findByUserIdOrderByCreatedAtDesc(Long userId);

    Optional<StockAlert> findByUserIdAndProductId(Long userId, Long productId);

    long countByUserId(Long userId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM StockAlert a WHERE a.userId = :userId AND a.status = :status")
    int deleteByUserIdAndStatus(@Param("userId") Long userId, @Param("status") String status);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM StockAlert a WHERE a.userId = :userId AND a.productId = :productId")
    int deleteByUserIdAndProductId(@Param("userId") Long userId, @Param("productId") Long productId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM StockAlert a WHERE a.userId = :userId")
    int deleteByUserId(@Param("userId") Long userId);

    List<StockAlert> findByProductIdInAndStatus(Collection<Long> productIds, String status);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE StockAlert a SET a.status = 'NOTIFIED', a.notifiedAt = :notifiedAt "
            + "WHERE a.id = :id AND a.status = 'ACTIVE'")
    int markNotifiedIfActive(@Param("id") Long id, @Param("notifiedAt") LocalDateTime notifiedAt);
}
