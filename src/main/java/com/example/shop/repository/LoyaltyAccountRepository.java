package com.example.shop.repository;

import com.example.shop.entity.LoyaltyAccount;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import javax.persistence.LockModeType;
import java.util.List;
import java.util.Optional;

@Repository
public interface LoyaltyAccountRepository extends JpaRepository<LoyaltyAccount, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT a FROM LoyaltyAccount a WHERE a.userId = :userId")
    Optional<LoyaltyAccount> findByUserIdForUpdate(@Param("userId") Long userId);

    @Modifying
    @Query(
            value = "INSERT IGNORE INTO loyalty_accounts (user_id, points_balance, lifetime_points, lifetime_spend, tier, updated_at) "
                    + "VALUES (:userId, 0, 0, 0.00, 'BRONZE', CURRENT_TIMESTAMP)",
            nativeQuery = true
    )
    int insertIgnoreAccount(@Param("userId") Long userId);

    @Query("SELECT COUNT(a), COALESCE(SUM(a.pointsBalance), 0), COALESCE(SUM(a.lifetimePoints), 0), "
            + "COALESCE(SUM(a.lifetimeSpend), 0) FROM LoyaltyAccount a")
    List<Object[]> summarizeAccountMetrics();

    @Query("SELECT a.tier, COUNT(a) FROM LoyaltyAccount a GROUP BY a.tier")
    List<Object[]> countAccountsByTier();

    @Query(
            value = "SELECT a, u FROM LoyaltyAccount a JOIN User u ON u.id = a.userId "
                    + "WHERE (:tier IS NULL OR a.tier = :tier) "
                    + "AND (:keyword IS NULL "
                    + "     OR LOWER(u.username) LIKE LOWER(CONCAT('%', :keyword, '%')) ESCAPE '!' "
                    + "     OR LOWER(COALESCE(u.email, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) ESCAPE '!' "
                    + "     OR LOWER(COALESCE(u.phone, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) ESCAPE '!' "
                    + "     OR (:keywordId IS NOT NULL AND u.id = :keywordId)) "
                    + "ORDER BY a.pointsBalance DESC, a.lifetimeSpend DESC, a.userId DESC",
            countQuery = "SELECT COUNT(a) FROM LoyaltyAccount a JOIN User u ON u.id = a.userId "
                    + "WHERE (:tier IS NULL OR a.tier = :tier) "
                    + "AND (:keyword IS NULL "
                    + "     OR LOWER(u.username) LIKE LOWER(CONCAT('%', :keyword, '%')) ESCAPE '!' "
                    + "     OR LOWER(COALESCE(u.email, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) ESCAPE '!' "
                    + "     OR LOWER(COALESCE(u.phone, '')) LIKE LOWER(CONCAT('%', :keyword, '%')) ESCAPE '!' "
                    + "     OR (:keywordId IS NOT NULL AND u.id = :keywordId))"
    )
    Page<Object[]> searchAccountsWithUser(
            @Param("tier") String tier,
            @Param("keyword") String keyword,
            @Param("keywordId") Long keywordId,
            Pageable pageable
    );
}
