package com.example.shop.dto;

import com.example.shop.entity.LoyaltyLedger;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class LoyaltySummaryResponse {
    private int pointsBalance;
    private int lifetimePoints;
    private BigDecimal lifetimeSpend;
    private String tier;
    private BigDecimal tierMultiplier;
    private String nextTier;
    private BigDecimal spendToNextTier;
    private List<RewardOption> rewardCatalog;
    private List<LedgerItem> recentLedger;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RewardOption {
        private String code;
        private int pointsCost;
        private BigDecimal reductionAmount;
        private BigDecimal thresholdAmount;
        private int validDays;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class LedgerItem {
        private Long id;
        private int deltaPoints;
        private int balanceAfter;
        private String eventType;
        private String referenceType;
        private Long referenceId;
        private String description;
        private LocalDateTime createdAt;

        public static LedgerItem from(LoyaltyLedger ledger) {
            return new LedgerItem(
                    ledger.getId(),
                    ledger.getDeltaPoints() == null ? 0 : ledger.getDeltaPoints(),
                    ledger.getBalanceAfter() == null ? 0 : ledger.getBalanceAfter(),
                    ledger.getEventType(),
                    ledger.getReferenceType(),
                    ledger.getReferenceId(),
                    ledger.getDescription(),
                    ledger.getCreatedAt()
            );
        }
    }
}
