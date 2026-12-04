package com.example.shop.repository;

import com.example.shop.entity.LoyaltyLedger;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface LoyaltyLedgerRepository extends JpaRepository<LoyaltyLedger, Long> {

    List<LoyaltyLedger> findTop30ByUserIdOrderByCreatedAtDescIdDesc(Long userId);

    Page<LoyaltyLedger> findByUserIdOrderByCreatedAtDescIdDesc(Long userId, Pageable pageable);

    Page<LoyaltyLedger> findByUserIdAndEventTypeOrderByCreatedAtDescIdDesc(Long userId, String eventType, Pageable pageable);

    Optional<LoyaltyLedger> findByEventTypeAndReferenceTypeAndReferenceId(
            String eventType,
            String referenceType,
            Long referenceId
    );

    List<LoyaltyLedger> findAllByEventTypeAndReferenceTypeAndReferenceIdOrderByIdAsc(
            String eventType,
            String referenceType,
            Long referenceId
    );

    Optional<LoyaltyLedger> findByEventTypeAndReferenceKey(
            String eventType,
            String referenceKey
    );

    boolean existsByEventTypeAndReferenceTypeAndReferenceId(
            String eventType,
            String referenceType,
            Long referenceId
    );

    boolean existsByEventTypeAndReferenceKey(
            String eventType,
            String referenceKey
    );

    @Query("SELECT COALESCE(SUM(CASE WHEN l.deltaPoints > 0 THEN l.deltaPoints ELSE 0 END), 0), "
            + "COALESCE(SUM(CASE WHEN l.eventType = 'REDEEM_COUPON' AND l.deltaPoints < 0 THEN -l.deltaPoints ELSE 0 END), 0) "
            + "FROM LoyaltyLedger l")
    List<Object[]> summarizeIssuedAndRedeemedPoints();
}
