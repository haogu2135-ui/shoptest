package com.example.shop.service;

import com.example.shop.dto.LoyaltyRedeemResponse;
import com.example.shop.dto.LoyaltySummaryResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.LoyaltyAccount;
import com.example.shop.entity.LoyaltyLedger;
import com.example.shop.entity.Order;
import com.example.shop.entity.User;
import com.example.shop.entity.UserCoupon;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.LoyaltyAccountRepository;
import com.example.shop.repository.LoyaltyLedgerRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class LoyaltyService {
    public static final String EVENT_ORDER_EARN = "ORDER_EARN";
    public static final String EVENT_ORDER_CLAWBACK = "ORDER_CLAWBACK";
    public static final String EVENT_REDEEM_COUPON = "REDEEM_COUPON";

    public static final String REF_ORDER = "ORDER";
    public static final String REF_COUPON = "COUPON";

    public static final String REWARD_50 = "REWARD_50";
    public static final String REWARD_120 = "REWARD_120";
    public static final String REWARD_300 = "REWARD_300";

    private static final String COUPON_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private static final List<LoyaltySummaryResponse.RewardOption> REWARD_CATALOG = List.of(
            new LoyaltySummaryResponse.RewardOption(
                    REWARD_50,
                    500,
                    new BigDecimal("50.00"),
                    new BigDecimal("300.00"),
                    30
            ),
            new LoyaltySummaryResponse.RewardOption(
                    REWARD_120,
                    1000,
                    new BigDecimal("120.00"),
                    new BigDecimal("600.00"),
                    30
            ),
            new LoyaltySummaryResponse.RewardOption(
                    REWARD_300,
                    2200,
                    new BigDecimal("300.00"),
                    new BigDecimal("1200.00"),
                    30
            )
    );

    private static final Map<String, LoyaltySummaryResponse.RewardOption> REWARDS_BY_CODE = REWARD_CATALOG.stream()
            .collect(Collectors.toUnmodifiableMap(LoyaltySummaryResponse.RewardOption::getCode, Function.identity()));

    public enum Tier {
        BRONZE(new BigDecimal("0.00"), new BigDecimal("1.00")),
        SILVER(new BigDecimal("2000.00"), new BigDecimal("1.25")),
        GOLD(new BigDecimal("6000.00"), new BigDecimal("1.50")),
        PAW_VIP(new BigDecimal("15000.00"), new BigDecimal("2.00"));

        private final BigDecimal minSpend;
        private final BigDecimal multiplier;

        Tier(BigDecimal minSpend, BigDecimal multiplier) {
            this.minSpend = minSpend;
            this.multiplier = multiplier;
        }

        public BigDecimal getMinSpend() {
            return minSpend;
        }

        public BigDecimal getMultiplier() {
            return multiplier;
        }

        public Tier nextTier() {
            Tier[] all = values();
            int nextIndex = ordinal() + 1;
            return nextIndex < all.length ? all[nextIndex] : null;
        }
    }

    private final LoyaltyAccountRepository loyaltyAccountRepository;
    private final LoyaltyLedgerRepository loyaltyLedgerRepository;
    private final CouponRepository couponRepository;
    private final UserCouponMapper userCouponMapper;
    private final UserRepository userRepository;

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public LoyaltySummaryResponse getMyLoyaltySummary(Long userId) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        LoyaltyAccount account = loyaltyAccountRepository.findById(userId)
                .orElseGet(() -> defaultTransientAccount(userId));
        BigDecimal lifetimeSpend = normalizeMoney(account.getLifetimeSpend());
        Tier currentTier = resolveTier(lifetimeSpend);
        Tier nextTier = currentTier.nextTier();
        BigDecimal spendToNextTier = nextTier == null
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : nextTier.getMinSpend().subtract(lifetimeSpend).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);

        List<LoyaltyLedger> ledgerRows = loyaltyLedgerRepository.findTop30ByUserIdOrderByCreatedAtDescIdDesc(userId);
        List<LoyaltySummaryResponse.LedgerItem> recentLedger = ledgerRows == null
                ? List.of()
                : ledgerRows.stream()
                .map(LoyaltySummaryResponse.LedgerItem::from)
                .collect(Collectors.toList());

        return new LoyaltySummaryResponse(
                safeNonNegative(account.getPointsBalance()),
                safeNonNegative(account.getLifetimePoints()),
                lifetimeSpend,
                currentTier.name(),
                currentTier.getMultiplier(),
                nextTier == null ? null : nextTier.name(),
                spendToNextTier,
                REWARD_CATALOG,
                recentLedger
        );
    }

    @Transactional(rollbackFor = Exception.class)
    public LoyaltyRedeemResponse redeemReward(Long userId, String rewardCode) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        String normalizedCode = rewardCode == null ? "" : rewardCode.trim().toUpperCase(Locale.ROOT);
        LoyaltySummaryResponse.RewardOption reward = REWARDS_BY_CODE.get(normalizedCode);
        if (reward == null) {
            throw new IllegalArgumentException("Unsupported reward code");
        }

        LoyaltyAccount account = loyaltyAccountRepository.findByUserIdForUpdate(userId)
                .orElseThrow(() -> new IllegalArgumentException("Insufficient loyalty points balance"));

        int currentBalance = safeNonNegative(account.getPointsBalance());
        if (currentBalance < reward.getPointsCost()) {
            throw new IllegalArgumentException("Insufficient loyalty points balance");
        }

        int updatedBalance = currentBalance - reward.getPointsCost();
        account.setPointsBalance(updatedBalance);
        account.setUpdatedAt(LocalDateTime.now());
        loyaltyAccountRepository.save(account);

        LocalDateTime now = LocalDateTime.now();
        Coupon coupon = new Coupon();
        coupon.setName("Loyalty Reward $" + reward.getReductionAmount().stripTrailingZeros().toPlainString() + " MXN");
        coupon.setCode(generatePersonalCouponCode(userId));
        coupon.setCouponType("FULL_REDUCTION");
        coupon.setScope("PRIVATE");
        coupon.setStatus("ACTIVE");
        coupon.setThresholdAmount(reward.getThresholdAmount());
        coupon.setReductionAmount(reward.getReductionAmount());
        coupon.setTotalQuantity(1);
        coupon.setClaimedQuantity(1);
        coupon.setUsedCount(0);
        coupon.setMaxClaimsPerUser(1);
        coupon.setApplicableScope("ALL");
        coupon.setStartAt(now);
        coupon.setEndAt(now.plusDays(reward.getValidDays()));
        coupon.setDescription("Personal loyalty reward voucher (" + reward.getCode() + ") redeemed for " + reward.getPointsCost() + " pts.");
        coupon.setCreatedAt(now);
        coupon.setUpdatedAt(now);
        Coupon savedCoupon = couponRepository.save(coupon);

        UserCoupon userCoupon = new UserCoupon();
        userCoupon.setUserId(userId);
        userCoupon.setCouponId(savedCoupon.getId());
        userCoupon.setStatus("UNUSED");
        userCoupon.setClaimedAt(now);
        userCouponMapper.insert(userCoupon);
        hydrateUserCouponMetadata(userCoupon, savedCoupon);

        LoyaltyLedger ledger = new LoyaltyLedger();
        ledger.setUserId(userId);
        ledger.setDeltaPoints(-reward.getPointsCost());
        ledger.setBalanceAfter(updatedBalance);
        ledger.setEventType(EVENT_REDEEM_COUPON);
        ledger.setReferenceType(REF_COUPON);
        ledger.setReferenceId(savedCoupon.getId());
        ledger.setDescription("Redeemed " + reward.getCode() + " (" + savedCoupon.getCode() + ")");
        ledger.setCreatedAt(now);
        loyaltyLedgerRepository.save(ledger);

        log.info("Redeemed loyalty reward: userId={}, rewardCode={}, pointsCost={}, balanceAfter={}, couponId={}",
                userId, reward.getCode(), reward.getPointsCost(), updatedBalance, savedCoupon.getId());
        return new LoyaltyRedeemResponse(updatedBalance, savedCoupon, userCoupon);
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public int awardPointsForCompletedOrder(Order order) {
        if (order == null || order.getId() == null || order.getUserId() == null || order.getUserId() <= 0) {
            return 0;
        }
        if (Boolean.TRUE.equals(order.getGuestOrder()) || isGuestUser(order.getUserId())) {
            return 0;
        }
        BigDecimal totalAmount = normalizeMoney(order.getTotalAmount());
        BigDecimal alreadyRefunded = normalizeMoney(order.getRefundedAmount());
        BigDecimal qualifyingSpend = totalAmount.subtract(alreadyRefunded).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
        if (qualifyingSpend.compareTo(BigDecimal.ZERO) <= 0) {
            return 0;
        }
        if (loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                EVENT_ORDER_EARN, REF_ORDER, order.getId())) {
            return 0;
        }

        LoyaltyAccount account = ensureAndLockAccount(order.getUserId());
        if (loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                EVENT_ORDER_EARN, REF_ORDER, order.getId())) {
            return 0;
        }

        BigDecimal currentSpend = normalizeMoney(account.getLifetimeSpend());
        Tier currentTier = resolveTier(currentSpend);
        int earnedPoints = qualifyingSpend.multiply(currentTier.getMultiplier())
                .setScale(0, RoundingMode.FLOOR)
                .intValue();
        if (earnedPoints <= 0) {
            return 0;
        }

        BigDecimal updatedSpend = currentSpend.add(qualifyingSpend).setScale(2, RoundingMode.HALF_UP);
        Tier updatedTier = resolveTier(updatedSpend);
        int updatedBalance = safeNonNegative(account.getPointsBalance()) + earnedPoints;
        int updatedLifetimePoints = safeNonNegative(account.getLifetimePoints()) + earnedPoints;

        account.setPointsBalance(updatedBalance);
        account.setLifetimePoints(updatedLifetimePoints);
        account.setLifetimeSpend(updatedSpend);
        account.setTier(updatedTier.name());
        account.setUpdatedAt(LocalDateTime.now());

        LoyaltyLedger ledger = new LoyaltyLedger();
        ledger.setUserId(order.getUserId());
        ledger.setDeltaPoints(earnedPoints);
        ledger.setBalanceAfter(updatedBalance);
        ledger.setEventType(EVENT_ORDER_EARN);
        ledger.setReferenceType(REF_ORDER);
        ledger.setReferenceId(order.getId());
        ledger.setDescription(buildOrderEarnDescription(order, currentTier));
        ledger.setCreatedAt(LocalDateTime.now());

        try {
            loyaltyAccountRepository.save(account);
            loyaltyLedgerRepository.save(ledger);
        } catch (DataIntegrityViolationException ex) {
            log.info("Skipping duplicate loyalty earn for orderId={}: {}", order.getId(), ex.getMessage());
            return 0;
        }

        log.info("Awarded loyalty points: userId={}, orderId={}, earnedPoints={}, balanceAfter={}, tier={}",
                order.getUserId(), order.getId(), earnedPoints, updatedBalance, updatedTier.name());
        return earnedPoints;
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public int clawbackPointsForRefundOrReturn(Order order, BigDecimal refundedAmount) {
        if (order == null || order.getId() == null || order.getUserId() == null || order.getUserId() <= 0) {
            return 0;
        }
        if (Boolean.TRUE.equals(order.getGuestOrder()) || isGuestUser(order.getUserId())) {
            return 0;
        }
        Optional<LoyaltyLedger> earnLedgerOpt = loyaltyLedgerRepository.findByEventTypeAndReferenceTypeAndReferenceId(
                EVENT_ORDER_EARN, REF_ORDER, order.getId());
        if (earnLedgerOpt.isEmpty()) {
            return 0;
        }
        int earnedPoints = earnLedgerOpt.get().getDeltaPoints() == null ? 0 : Math.max(0, earnLedgerOpt.get().getDeltaPoints());
        if (earnedPoints <= 0) {
            return 0;
        }
        if (loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                EVENT_ORDER_CLAWBACK, REF_ORDER, order.getId())) {
            return 0;
        }

        Optional<LoyaltyAccount> accountOpt = loyaltyAccountRepository.findByUserIdForUpdate(order.getUserId());
        if (accountOpt.isEmpty()) {
            return 0;
        }
        if (loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                EVENT_ORDER_CLAWBACK, REF_ORDER, order.getId())) {
            return 0;
        }

        LoyaltyAccount account = accountOpt.get();
        BigDecimal orderTotal = normalizeMoney(order.getTotalAmount());
        int targetClawback;
        BigDecimal spendReduction;
        if (refundedAmount == null || orderTotal.compareTo(BigDecimal.ZERO) <= 0
                || refundedAmount.compareTo(orderTotal) >= 0) {
            targetClawback = earnedPoints;
            spendReduction = orderTotal;
        } else {
            BigDecimal normalizedRefund = normalizeMoney(refundedAmount);
            if (normalizedRefund.compareTo(BigDecimal.ZERO) <= 0) {
                return 0;
            }
            targetClawback = Math.min(
                    earnedPoints,
                    BigDecimal.valueOf(earnedPoints)
                            .multiply(normalizedRefund)
                            .divide(orderTotal, 0, RoundingMode.HALF_UP)
                            .intValue()
            );
            spendReduction = normalizedRefund;
        }

        int currentBalance = safeNonNegative(account.getPointsBalance());
        int actualClawback = Math.min(currentBalance, Math.max(0, targetClawback));
        int updatedBalance = currentBalance - actualClawback;
        BigDecimal currentSpend = normalizeMoney(account.getLifetimeSpend());
        BigDecimal updatedSpend = currentSpend.subtract(spendReduction).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
        Tier updatedTier = resolveTier(updatedSpend);

        account.setPointsBalance(updatedBalance);
        account.setLifetimeSpend(updatedSpend);
        account.setTier(updatedTier.name());
        account.setUpdatedAt(LocalDateTime.now());

        LoyaltyLedger clawbackLedger = new LoyaltyLedger();
        clawbackLedger.setUserId(order.getUserId());
        clawbackLedger.setDeltaPoints(-actualClawback);
        clawbackLedger.setBalanceAfter(updatedBalance);
        clawbackLedger.setEventType(EVENT_ORDER_CLAWBACK);
        clawbackLedger.setReferenceType(REF_ORDER);
        clawbackLedger.setReferenceId(order.getId());
        clawbackLedger.setDescription(buildOrderClawbackDescription(order));
        clawbackLedger.setCreatedAt(LocalDateTime.now());

        try {
            loyaltyAccountRepository.save(account);
            loyaltyLedgerRepository.save(clawbackLedger);
        } catch (DataIntegrityViolationException ex) {
            log.info("Skipping duplicate loyalty clawback for orderId={}: {}", order.getId(), ex.getMessage());
            return 0;
        }

        log.info("Clawed back loyalty points: userId={}, orderId={}, clawbackPoints={}, balanceAfter={}, tier={}",
                order.getUserId(), order.getId(), actualClawback, updatedBalance, updatedTier.name());
        return actualClawback;
    }

    public static Tier resolveTier(BigDecimal lifetimeSpend) {
        BigDecimal spend = normalizeMoney(lifetimeSpend);
        if (spend.compareTo(Tier.PAW_VIP.getMinSpend()) >= 0) {
            return Tier.PAW_VIP;
        }
        if (spend.compareTo(Tier.GOLD.getMinSpend()) >= 0) {
            return Tier.GOLD;
        }
        if (spend.compareTo(Tier.SILVER.getMinSpend()) >= 0) {
            return Tier.SILVER;
        }
        return Tier.BRONZE;
    }

    public static List<LoyaltySummaryResponse.RewardOption> rewardCatalog() {
        return REWARD_CATALOG;
    }

    private LoyaltyAccount ensureAndLockAccount(Long userId) {
        Optional<LoyaltyAccount> existing = loyaltyAccountRepository.findByUserIdForUpdate(userId);
        if (existing.isPresent()) {
            return existing.get();
        }
        loyaltyAccountRepository.insertIgnoreAccount(userId);
        return loyaltyAccountRepository.findByUserIdForUpdate(userId)
                .orElseGet(() -> loyaltyAccountRepository.save(defaultTransientAccount(userId)));
    }

    private LoyaltyAccount defaultTransientAccount(Long userId) {
        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(userId);
        account.setPointsBalance(0);
        account.setLifetimePoints(0);
        account.setLifetimeSpend(BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));
        account.setTier(Tier.BRONZE.name());
        account.setUpdatedAt(LocalDateTime.now());
        return account;
    }

    private boolean isGuestUser(Long userId) {
        if (userRepository == null || userId == null) {
            return false;
        }
        try {
            return userRepository.findById(userId)
                    .map(User::getStatus)
                    .map(status -> status != null && "GUEST".equalsIgnoreCase(status.trim()))
                    .orElse(false);
        } catch (RuntimeException ex) {
            log.warn("Failed to resolve user guest flag for loyalty check: userId={}", userId, ex);
            return false;
        }
    }

    private void hydrateUserCouponMetadata(UserCoupon userCoupon, Coupon coupon) {
        userCoupon.setCouponName(coupon.getName());
        userCoupon.setCode(coupon.getCode());
        userCoupon.setCouponType(coupon.getCouponType());
        userCoupon.setCouponScope(coupon.getScope());
        userCoupon.setCouponStatus(coupon.getStatus());
        userCoupon.setThresholdAmount(coupon.getThresholdAmount());
        userCoupon.setReductionAmount(coupon.getReductionAmount());
        userCoupon.setDiscountPercent(coupon.getDiscountPercent());
        userCoupon.setMaxDiscountAmount(coupon.getMaxDiscountAmount());
        userCoupon.setStartAt(coupon.getStartAt());
        userCoupon.setEndAt(coupon.getEndAt());
        userCoupon.setDescription(coupon.getDescription());
        userCoupon.setApplicableScope(coupon.getApplicableScope());
        userCoupon.setMaxClaimsPerUser(coupon.getMaxClaimsPerUser());
    }

    private String generatePersonalCouponCode(Long userId) {
        StringBuilder suffix = new StringBuilder(8);
        for (int i = 0; i < 8; i++) {
            suffix.append(COUPON_CODE_ALPHABET.charAt(SECURE_RANDOM.nextInt(COUPON_CODE_ALPHABET.length())));
        }
        String code = "LOY-" + userId + "-" + suffix;
        return code.length() > 64 ? code.substring(0, 64) : code;
    }

    private String buildOrderEarnDescription(Order order, Tier tier) {
        String orderLabel = order.getOrderNo() != null && !order.getOrderNo().isBlank()
                ? order.getOrderNo().trim()
                : "#" + order.getId();
        return "Earned points for completed order " + orderLabel + " (" + tier.name() + " " + tier.getMultiplier().stripTrailingZeros().toPlainString() + "x)";
    }

    private String buildOrderClawbackDescription(Order order) {
        String orderLabel = order.getOrderNo() != null && !order.getOrderNo().isBlank()
                ? order.getOrderNo().trim()
                : "#" + order.getId();
        return "Points adjustment for refunded/returned order " + orderLabel;
    }

    private static BigDecimal normalizeMoney(BigDecimal value) {
        if (value == null || value.compareTo(BigDecimal.ZERO) < 0) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private static int safeNonNegative(Integer value) {
        return value == null || value < 0 ? 0 : value;
    }
}
