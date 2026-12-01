package com.example.shop.repository;

import com.example.shop.entity.LoyaltyLedger;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface LoyaltyLedgerRepository extends JpaRepository<LoyaltyLedger, Long> {

    List<LoyaltyLedger> findTop30ByUserIdOrderByCreatedAtDescIdDesc(Long userId);

    Optional<LoyaltyLedger> findByEventTypeAndReferenceTypeAndReferenceId(
            String eventType,
            String referenceType,
            Long referenceId
    );

    boolean existsByEventTypeAndReferenceTypeAndReferenceId(
            String eventType,
            String referenceType,
            Long referenceId
    );
}
