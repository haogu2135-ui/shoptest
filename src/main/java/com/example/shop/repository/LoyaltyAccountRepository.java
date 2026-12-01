package com.example.shop.repository;

import com.example.shop.entity.LoyaltyAccount;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import javax.persistence.LockModeType;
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
}
