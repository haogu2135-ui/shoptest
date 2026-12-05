package com.example.shop.repository;

import com.example.shop.entity.SeckillClaim;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import javax.persistence.LockModeType;
import java.util.List;
import java.util.Optional;

@Repository
public interface SeckillClaimRepository extends JpaRepository<SeckillClaim, Long> {
    Optional<SeckillClaim> findByCampaignIdAndUserId(Long campaignId, Long userId);

    Optional<SeckillClaim> findByCampaignIdAndUserIdAndIdempotencyKey(Long campaignId, Long userId, String idempotencyKey);

    List<SeckillClaim> findByCampaignIdAndItemIdAndUserId(Long campaignId, Long itemId, Long userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from SeckillClaim c where c.orderId = :orderId")
    Optional<SeckillClaim> findByOrderIdForUpdate(@Param("orderId") Long orderId);

    boolean existsByCampaignId(Long campaignId);

    @Query("select c.itemId, coalesce(sum(c.quantity), 0) from SeckillClaim c"
            + " where c.userId = :userId and c.campaignId in :campaignIds group by c.itemId")
    List<Object[]> sumClaimedQuantitiesByUserAndCampaignIds(@Param("userId") Long userId,
                                                            @Param("campaignIds") List<Long> campaignIds);
}
