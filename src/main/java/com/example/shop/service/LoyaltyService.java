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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class LoyaltyService {
    public static final String EVENT_ORDER_EARN = "ORDER_EARN";
    public static final String EVENT_ORDER_CLAWBACK = "ORDER_CLAWBACK";
    public static final String EVENT_REDEEM_COUPON = "REDEEM_COUPON";
    public static final String EVENT_ADMIN_ADJUST = "ADMIN_ADJUST";

    public static final String REF_ORDER = "ORDER";
    public static final String REF_COUPON = "COUPON";
    public static final String REF_ADMIN_ADJUST = "ADMIN_ADJUST";

    public static final String REWARD_50 = "REWARD_50";
    public static final String REWARD_120 = "REWARD_120";
    public static final String REWARD_300 = "REWARD_300";

    private static final int MAX_ADMIN_ADJUST_DELTA = 1_000_000;
    private static final int MAX_ADMIN_REASON_CHARS = 200;
    private static final int MAX_IDEMPOTENCY_KEY_CHARS = 80;
    private static final int MAX_REFERENCE_KEY_CHARS = 120;
    private static final int MAX_ADMIN_PAGE_SIZE = 100;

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

    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;

    public void setTransactionManager(PlatformTransactionManager transactionManager) {
        this.transactionManager = transactionManager;
    }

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

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> getMyLoyaltyLedgerPage(Long userId, Integer page, Integer size, String eventType) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        int safePage = page == null || page < 0 ? 0 : page;
        int safeSize = size == null ? 20 : Math.max(1, Math.min(size, MAX_ADMIN_PAGE_SIZE));
        String normalizedEventType = normalizeCustomerLedgerEventType(eventType);
        Page<LoyaltyLedger> ledgerPage = normalizedEventType == null
                ? loyaltyLedgerRepository.findByUserIdOrderByCreatedAtDescIdDesc(userId, PageRequest.of(safePage, safeSize))
                : loyaltyLedgerRepository.findByUserIdAndEventTypeOrderByCreatedAtDescIdDesc(
                        userId, normalizedEventType, PageRequest.of(safePage, safeSize));
        List<LoyaltySummaryResponse.LedgerItem> items = ledgerPage == null || ledgerPage.getContent() == null
                ? List.of()
                : ledgerPage.getContent().stream()
                .map(LoyaltySummaryResponse.LedgerItem::from)
                .collect(Collectors.toList());
        long total = ledgerPage == null ? 0L : ledgerPage.getTotalElements();
        int totalPages = ledgerPage == null ? 0 : ledgerPage.getTotalPages();
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", items);
        response.put("page", safePage);
        response.put("size", safeSize);
        response.put("total", total);
        response.put("totalPages", totalPages);
        response.put("hasNext", ledgerPage != null && ledgerPage.hasNext());
        return response;
    }

    private String normalizeCustomerLedgerEventType(String eventType) {
        String normalized = trimToNull(eventType);
        if (normalized == null || "ALL".equalsIgnoreCase(normalized)) {
            return null;
        }
        String upper = normalized.toUpperCase(Locale.ROOT);
        if (EVENT_ORDER_EARN.equals(upper)
                || EVENT_ORDER_CLAWBACK.equals(upper)
                || EVENT_REDEEM_COUPON.equals(upper)
                || EVENT_ADMIN_ADJUST.equals(upper)) {
            return upper;
        }
        throw new IllegalArgumentException("Unsupported loyalty eventType: " + normalized);
    }

    @Transactional(rollbackFor = Exception.class)
    public LoyaltyRedeemResponse redeemReward(Long userId, String rewardCode) {
        return redeemRewardInTx(userId, rewardCode, null);
    }

    public LoyaltyRedeemResponse redeemReward(Long userId, String rewardCode, String idempotencyKey) {
        String normalizedIdempotencyKey = trimToNull(idempotencyKey);
        if (normalizedIdempotencyKey == null) {
            return executeInNewTransaction(() -> redeemRewardInTx(userId, rewardCode, null));
        }
        if (normalizedIdempotencyKey.length() > MAX_IDEMPOTENCY_KEY_CHARS) {
            throw new IllegalArgumentException("idempotencyKey must be " + MAX_IDEMPOTENCY_KEY_CHARS + " characters or fewer");
        }
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        String redeemRefKey = truncateKey("REDEEM:" + userId + ":" + normalizedIdempotencyKey);
        try {
            return executeInNewTransaction(() -> redeemRewardInTx(userId, rewardCode, redeemRefKey));
        } catch (DataIntegrityViolationException ex) {
            Optional<LoyaltyLedger> existingLedger = loyaltyLedgerRepository
                    .findByEventTypeAndReferenceKey(EVENT_REDEEM_COUPON, redeemRefKey);
            if (existingLedger.isPresent()) {
                log.info("Idempotent replay of loyalty reward redemption: userId={}, refKey={}", userId, redeemRefKey);
                return buildIdempotentRedeemReplayResponse(userId, existingLedger.get());
            }
            throw ex;
        }
    }

    private LoyaltyRedeemResponse redeemRewardInTx(Long userId, String rewardCode, String redeemRefKey) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        String normalizedCode = rewardCode == null ? "" : rewardCode.trim().toUpperCase(Locale.ROOT);
        LoyaltySummaryResponse.RewardOption reward = REWARDS_BY_CODE.get(normalizedCode);
        if (reward == null) {
            throw new IllegalArgumentException("Unsupported reward code");
        }

        if (redeemRefKey != null) {
            Optional<LoyaltyLedger> existingLedger = loyaltyLedgerRepository
                    .findByEventTypeAndReferenceKey(EVENT_REDEEM_COUPON, redeemRefKey);
            if (existingLedger.isPresent()) {
                log.info("Returning cached idempotent loyalty redemption: userId={}, refKey={}", userId, redeemRefKey);
                return buildIdempotentRedeemReplayResponse(userId, existingLedger.get());
            }
        }

        LoyaltyAccount account = loyaltyAccountRepository.findByUserIdForUpdate(userId)
                .orElseThrow(() -> new IllegalArgumentException("Insufficient loyalty points balance"));

        if (redeemRefKey != null) {
            Optional<LoyaltyLedger> existingLedger = loyaltyLedgerRepository
                    .findByEventTypeAndReferenceKey(EVENT_REDEEM_COUPON, redeemRefKey);
            if (existingLedger.isPresent()) {
                log.info("Returning locked idempotent loyalty redemption: userId={}, refKey={}", userId, redeemRefKey);
                return buildIdempotentRedeemReplayResponse(userId, existingLedger.get(), account);
            }
        }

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
        ledger.setReferenceKey(redeemRefKey != null ? redeemRefKey : REF_COUPON + ":" + savedCoupon.getId());
        ledger.setDescription("Redeemed " + reward.getCode() + " (" + savedCoupon.getCode() + ")");
        ledger.setCreatedAt(now);
        loyaltyLedgerRepository.save(ledger);
        if (redeemRefKey != null) {
            loyaltyLedgerRepository.flush();
        }

        log.info("Redeemed loyalty reward: userId={}, rewardCode={}, pointsCost={}, balanceAfter={}, couponId={}",
                userId, reward.getCode(), reward.getPointsCost(), updatedBalance, savedCoupon.getId());
        return new LoyaltyRedeemResponse(updatedBalance, savedCoupon, userCoupon);
    }

    private LoyaltyRedeemResponse buildIdempotentRedeemReplayResponse(Long userId, LoyaltyLedger existingLedger) {
        LoyaltyAccount account = loyaltyAccountRepository.findById(userId)
                .orElseGet(() -> defaultTransientAccount(userId));
        return buildIdempotentRedeemReplayResponse(userId, existingLedger, account);
    }

    private LoyaltyRedeemResponse buildIdempotentRedeemReplayResponse(Long userId,
                                                                      LoyaltyLedger existingLedger,
                                                                      LoyaltyAccount account) {
        int balance = account != null && account.getPointsBalance() != null
                ? safeNonNegative(account.getPointsBalance())
                : safeNonNegative(existingLedger.getBalanceAfter());
        Long couponId = existingLedger.getReferenceId();
        Coupon coupon = couponId == null ? null : couponRepository.findById(couponId).orElse(null);
        UserCoupon userCoupon = couponId == null ? null : userCouponMapper.findByCouponIdAndUserId(couponId, userId);
        if (userCoupon != null && coupon != null) {
            hydrateUserCouponMetadata(userCoupon, coupon);
        }
        return new LoyaltyRedeemResponse(balance, coupon, userCoupon);
    }

    /**
     * Awards loyalty points for a completed order in a dedicated REQUIRES_NEW transaction.
     * Catching {@link DataIntegrityViolationException} happens outside the transaction boundary
     * so duplicate-key races roll back cleanly without flushing dirty account balances.
     */
    public int awardPointsForCompletedOrder(Order order) {
        if (order == null || order.getId() == null || order.getUserId() == null || order.getUserId() <= 0) {
            return 0;
        }
        try {
            Integer result = executeInNewTransaction(() -> awardPointsForCompletedOrderInTx(order));
            return result == null ? 0 : result;
        } catch (DataIntegrityViolationException ex) {
            log.info("Skipping duplicate loyalty earn for orderId={}: {}", order.getId(), ex.getMessage());
            return 0;
        }
    }

    private int awardPointsForCompletedOrderInTx(Order order) {
        if (Boolean.TRUE.equals(order.getGuestOrder()) || isGuestUser(order.getUserId())) {
            return 0;
        }
        BigDecimal totalAmount = normalizeMoney(order.getTotalAmount());
        BigDecimal alreadyRefunded = normalizeMoney(order.getRefundedAmount());
        BigDecimal qualifyingSpend = totalAmount.subtract(alreadyRefunded).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
        if (qualifyingSpend.compareTo(BigDecimal.ZERO) <= 0) {
            return 0;
        }
        String earnRefKey = orderEarnReferenceKey(order.getId());
        if (isOrderEarnRecorded(order.getId(), earnRefKey)) {
            return 0;
        }

        LoyaltyAccount account = ensureAndLockAccount(order.getUserId());
        if (isOrderEarnRecorded(order.getId(), earnRefKey)) {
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
        LocalDateTime now = LocalDateTime.now();

        LoyaltyLedger ledger = new LoyaltyLedger();
        ledger.setUserId(order.getUserId());
        ledger.setDeltaPoints(earnedPoints);
        ledger.setBalanceAfter(updatedBalance);
        ledger.setEventType(EVENT_ORDER_EARN);
        ledger.setReferenceType(REF_ORDER);
        ledger.setReferenceId(order.getId());
        ledger.setReferenceKey(earnRefKey);
        ledger.setSpendDelta(qualifyingSpend);
        ledger.setDescription(buildOrderEarnDescription(order, currentTier));
        ledger.setCreatedAt(now);

        // Persist and flush the unique ledger row BEFORE mutating the managed account entity.
        // If a concurrent thread won the unique constraint, DataIntegrityViolationException aborts
        // and rolls back the entire REQUIRES_NEW transaction before account state is touched.
        loyaltyLedgerRepository.save(ledger);
        loyaltyLedgerRepository.flush();

        account.setPointsBalance(updatedBalance);
        account.setLifetimePoints(updatedLifetimePoints);
        account.setLifetimeSpend(updatedSpend);
        account.setTier(updatedTier.name());
        account.setUpdatedAt(now);
        loyaltyAccountRepository.save(account);

        log.info("Awarded loyalty points: userId={}, orderId={}, earnedPoints={}, qualifyingSpend={}, balanceAfter={}, tier={}",
                order.getUserId(), order.getId(), earnedPoints, qualifyingSpend, updatedBalance, updatedTier.name());
        return earnedPoints;
    }

    public int clawbackPointsForRefundOrReturn(Order order, BigDecimal refundedAmount) {
        return clawbackPointsForRefundOrReturn(order, refundedAmount, null);
    }

    /**
     * Cumulatively claws back loyalty points and lifetime spend against the order's earned
     * {@code qualifyingSpend} basis, keyed idempotently per refund step.
     */
    public int clawbackPointsForRefundOrReturn(Order order, BigDecimal refundedAmount, String stepKey) {
        if (order == null || order.getId() == null || order.getUserId() == null || order.getUserId() <= 0) {
            return 0;
        }
        try {
            Integer result = executeInNewTransaction(() -> clawbackPointsInTx(order, refundedAmount, stepKey));
            return result == null ? 0 : result;
        } catch (DataIntegrityViolationException ex) {
            log.info("Skipping duplicate loyalty clawback for orderId={}, stepKey={}: {}",
                    order.getId(), stepKey, ex.getMessage());
            return 0;
        }
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public int estimateClawbackPointsForRefundOrReturn(Order order, BigDecimal projectedCumulativeRefunded) {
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
        LoyaltyLedger earnLedger = earnLedgerOpt.get();
        int earnedPoints = earnLedger.getDeltaPoints() == null ? 0 : Math.max(0, earnLedger.getDeltaPoints());
        if (earnedPoints <= 0) {
            return 0;
        }
        List<LoyaltyLedger> priorClawbacks = loyaltyLedgerRepository
                .findAllByEventTypeAndReferenceTypeAndReferenceIdOrderByIdAsc(
                        EVENT_ORDER_CLAWBACK, REF_ORDER, order.getId());
        ClawbackCalculation calc = calculateClawbackDelta(
                order,
                earnLedger,
                priorClawbacks == null ? List.of() : priorClawbacks,
                projectedCumulativeRefunded);
        if (calc.targetDeltaPoints <= 0) {
            return 0;
        }
        Optional<LoyaltyAccount> accountOpt = loyaltyAccountRepository.findById(order.getUserId());
        if (accountOpt.isEmpty()) {
            return 0;
        }
        int currentBalance = safeNonNegative(accountOpt.get().getPointsBalance());
        return Math.min(currentBalance, calc.targetDeltaPoints);
    }

    private int clawbackPointsInTx(Order order, BigDecimal refundedAmount, String stepKey) {
        if (Boolean.TRUE.equals(order.getGuestOrder()) || isGuestUser(order.getUserId())) {
            return 0;
        }
        Optional<LoyaltyLedger> earnLedgerOpt = loyaltyLedgerRepository.findByEventTypeAndReferenceTypeAndReferenceId(
                EVENT_ORDER_EARN, REF_ORDER, order.getId());
        if (earnLedgerOpt.isEmpty()) {
            return 0;
        }
        LoyaltyLedger earnLedger = earnLedgerOpt.get();
        int earnedPoints = earnLedger.getDeltaPoints() == null ? 0 : Math.max(0, earnLedger.getDeltaPoints());
        if (earnedPoints <= 0) {
            return 0;
        }

        Optional<LoyaltyAccount> accountOpt = loyaltyAccountRepository.findByUserIdForUpdate(order.getUserId());
        if (accountOpt.isEmpty()) {
            return 0;
        }

        List<LoyaltyLedger> priorClawbacks = loyaltyLedgerRepository
                .findAllByEventTypeAndReferenceTypeAndReferenceIdOrderByIdAsc(
                        EVENT_ORDER_CLAWBACK, REF_ORDER, order.getId());
        if (priorClawbacks == null) {
            priorClawbacks = List.of();
        }

        String normalizedStepKey = normalizeClawbackStepKey(stepKey, refundedAmount, priorClawbacks.size());
        String clawbackRefKey = orderClawbackReferenceKey(order.getId(), normalizedStepKey);
        if (loyaltyLedgerRepository.existsByEventTypeAndReferenceKey(EVENT_ORDER_CLAWBACK, clawbackRefKey)) {
            return 0;
        }
        if (stepKey == null && priorClawbacks.isEmpty()
                && loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                        EVENT_ORDER_CLAWBACK, REF_ORDER, order.getId())) {
            return 0;
        }

        ClawbackCalculation calc = calculateClawbackDelta(order, earnLedger, priorClawbacks, refundedAmount);
        int targetDeltaPoints = calc.targetDeltaPoints;
        BigDecimal spendReduction = calc.spendReduction;

        if (targetDeltaPoints <= 0 && spendReduction.compareTo(BigDecimal.ZERO) <= 0) {
            return 0;
        }

        LoyaltyAccount account = accountOpt.get();
        int currentBalance = safeNonNegative(account.getPointsBalance());
        int actualClawback = Math.min(currentBalance, targetDeltaPoints);
        int updatedBalance = currentBalance - actualClawback;
        BigDecimal currentSpend = normalizeMoney(account.getLifetimeSpend());
        BigDecimal updatedSpend = currentSpend.subtract(spendReduction).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
        Tier updatedTier = resolveTier(updatedSpend);
        LocalDateTime now = LocalDateTime.now();

        LoyaltyLedger clawbackLedger = new LoyaltyLedger();
        clawbackLedger.setUserId(order.getUserId());
        clawbackLedger.setDeltaPoints(-actualClawback);
        clawbackLedger.setBalanceAfter(updatedBalance);
        clawbackLedger.setEventType(EVENT_ORDER_CLAWBACK);
        clawbackLedger.setReferenceType(REF_ORDER);
        clawbackLedger.setReferenceId(order.getId());
        clawbackLedger.setReferenceKey(clawbackRefKey);
        clawbackLedger.setSpendDelta(spendReduction.negate());
        clawbackLedger.setDescription(buildOrderClawbackDescription(order, spendReduction));
        clawbackLedger.setCreatedAt(now);

        // Insert and flush ledger row BEFORE mutating managed account state.
        loyaltyLedgerRepository.save(clawbackLedger);
        loyaltyLedgerRepository.flush();

        account.setPointsBalance(updatedBalance);
        account.setLifetimeSpend(updatedSpend);
        account.setTier(updatedTier.name());
        account.setUpdatedAt(now);
        loyaltyAccountRepository.save(account);

        log.info("Clawed back loyalty points: userId={}, orderId={}, stepKey={}, clawbackPoints={}, spendReduction={}, balanceAfter={}, tier={}",
                order.getUserId(), order.getId(), normalizedStepKey, actualClawback, spendReduction, updatedBalance, updatedTier.name());
        return actualClawback;
    }

    private ClawbackCalculation calculateClawbackDelta(Order order,
                                                       LoyaltyLedger earnLedger,
                                                       List<LoyaltyLedger> priorClawbacks,
                                                       BigDecimal refundedAmount) {
        int earnedPoints = earnLedger.getDeltaPoints() == null ? 0 : Math.max(0, earnLedger.getDeltaPoints());
        BigDecimal qualifyingSpend = resolveEarnedQualifyingSpend(earnLedger, order);
        int priorClawedPoints = 0;
        BigDecimal priorClawedSpend = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        for (LoyaltyLedger prior : priorClawbacks) {
            if (prior == null) {
                continue;
            }
            int priorPts = prior.getDeltaPoints() == null ? 0 : Math.max(0, -prior.getDeltaPoints());
            priorClawedPoints += priorPts;
            if (prior.getSpendDelta() != null) {
                priorClawedSpend = priorClawedSpend.add(prior.getSpendDelta().abs());
            } else if (earnedPoints > 0 && qualifyingSpend.compareTo(BigDecimal.ZERO) > 0 && priorPts > 0) {
                priorClawedSpend = priorClawedSpend.add(
                        qualifyingSpend.multiply(BigDecimal.valueOf(priorPts))
                                .divide(BigDecimal.valueOf(earnedPoints), 2, RoundingMode.HALF_UP)
                );
            }
        }
        priorClawedPoints = Math.min(earnedPoints, priorClawedPoints);
        priorClawedSpend = priorClawedSpend.min(qualifyingSpend).setScale(2, RoundingMode.HALF_UP);

        int remainingPoints = Math.max(0, earnedPoints - priorClawedPoints);
        BigDecimal remainingSpend = qualifyingSpend.subtract(priorClawedSpend)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        if (remainingPoints <= 0 && remainingSpend.compareTo(BigDecimal.ZERO) <= 0) {
            return ClawbackCalculation.ZERO;
        }

        if (refundedAmount == null || qualifyingSpend.compareTo(BigDecimal.ZERO) <= 0) {
            return new ClawbackCalculation(remainingPoints, remainingSpend);
        }

        BigDecimal cumulativeRefunded = normalizeMoney(refundedAmount);
        if (cumulativeRefunded.compareTo(BigDecimal.ZERO) <= 0) {
            return ClawbackCalculation.ZERO;
        }
        BigDecimal orderTotal = normalizeMoney(order.getTotalAmount());
        BigDecimal preEarnRefunded = orderTotal.subtract(qualifyingSpend)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal postEarnRefunded = cumulativeRefunded.subtract(preEarnRefunded)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        if (postEarnRefunded.compareTo(BigDecimal.ZERO) <= 0) {
            return ClawbackCalculation.ZERO;
        }

        BigDecimal targetCumulativeSpend = qualifyingSpend.min(postEarnRefunded)
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal spendReduction = targetCumulativeSpend.subtract(priorClawedSpend)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        int targetCumulativePoints = targetCumulativeSpend.compareTo(qualifyingSpend) >= 0
                ? earnedPoints
                : Math.min(
                        earnedPoints,
                        BigDecimal.valueOf(earnedPoints)
                                .multiply(targetCumulativeSpend)
                                .divide(qualifyingSpend, 0, RoundingMode.HALF_UP)
                                .intValue()
                );
        int targetDeltaPoints = Math.max(0, targetCumulativePoints - priorClawedPoints);
        return new ClawbackCalculation(targetDeltaPoints, spendReduction);
    }

    private static final class ClawbackCalculation {
        private static final ClawbackCalculation ZERO = new ClawbackCalculation(
                0, BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));

        private final int targetDeltaPoints;
        private final BigDecimal spendReduction;

        private ClawbackCalculation(int targetDeltaPoints, BigDecimal spendReduction) {
            this.targetDeltaPoints = targetDeltaPoints;
            this.spendReduction = spendReduction;
        }
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> getAdminLoyaltySummary() {
        long totalAccounts = 0L;
        long activePointsTotal = 0L;
        long lifetimePointsTotal = 0L;
        BigDecimal lifetimeSpendTotal = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

        List<Object[]> accountRows = loyaltyAccountRepository.summarizeAccountMetrics();
        if (accountRows != null && !accountRows.isEmpty() && accountRows.get(0) != null) {
            Object[] row = accountRows.get(0);
            totalAccounts = toLong(row.length > 0 ? row[0] : null);
            activePointsTotal = toLong(row.length > 1 ? row[1] : null);
            lifetimePointsTotal = toLong(row.length > 2 ? row[2] : null);
            lifetimeSpendTotal = toMoney(row.length > 3 ? row[3] : null);
        }

        Map<String, Long> tierCounts = new LinkedHashMap<>();
        for (Tier tier : Tier.values()) {
            tierCounts.put(tier.name(), 0L);
        }
        List<Object[]> tierRows = loyaltyAccountRepository.countAccountsByTier();
        if (tierRows != null) {
            for (Object[] row : tierRows) {
                if (row == null || row.length < 2 || row[0] == null) {
                    continue;
                }
                String tierName = String.valueOf(row[0]).trim().toUpperCase(Locale.ROOT);
                tierCounts.put(tierName, toLong(row[1]));
            }
        }

        long lifetimeIssuedPoints = lifetimePointsTotal;
        long lifetimeRedeemedPoints = 0L;
        List<Object[]> ledgerRows = loyaltyLedgerRepository.summarizeIssuedAndRedeemedPoints();
        if (ledgerRows != null && !ledgerRows.isEmpty() && ledgerRows.get(0) != null) {
            Object[] row = ledgerRows.get(0);
            lifetimeIssuedPoints = Math.max(lifetimePointsTotal, toLong(row.length > 0 ? row[0] : null));
            lifetimeRedeemedPoints = toLong(row.length > 1 ? row[1] : null);
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalAccounts", totalAccounts);
        summary.put("tierCounts", tierCounts);
        summary.put("activePointsTotal", activePointsTotal);
        summary.put("lifetimePointsTotal", lifetimePointsTotal);
        summary.put("lifetimeIssuedPoints", lifetimeIssuedPoints);
        summary.put("lifetimeRedeemedPoints", lifetimeRedeemedPoints);
        summary.put("lifetimeSpendTotal", lifetimeSpendTotal);
        return summary;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> searchAdminAccounts(int page, int size, String tier, String keyword) {
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size <= 0 ? 20 : size, MAX_ADMIN_PAGE_SIZE));
        String normalizedTier = normalizeTierFilter(tier);
        String trimmedKeyword = trimToNull(keyword);
        String escapedKeyword = escapeLikeKeyword(trimmedKeyword);
        Long keywordId = parsePositiveLong(trimmedKeyword);

        Page<Object[]> resultPage = loyaltyAccountRepository.searchAccountsWithUser(
                normalizedTier, escapedKeyword, keywordId, PageRequest.of(safePage, safeSize));
        List<Map<String, Object>> items = new ArrayList<>();
        if (resultPage != null && resultPage.hasContent()) {
            for (Object[] row : resultPage.getContent()) {
                if (row == null || row.length < 2 || !(row[0] instanceof LoyaltyAccount)) {
                    continue;
                }
                LoyaltyAccount account = (LoyaltyAccount) row[0];
                User user = row[1] instanceof User ? (User) row[1] : null;
                BigDecimal spend = normalizeMoney(account.getLifetimeSpend());
                Tier resolvedTier = resolveTier(spend);

                Map<String, Object> entry = new LinkedHashMap<>();
                entry.put("userId", account.getUserId());
                entry.put("username", user == null ? null : user.getUsername());
                entry.put("email", user == null ? null : user.getEmail());
                entry.put("phone", user == null ? null : user.getPhone());
                entry.put("userStatus", user == null ? null : user.getStatus());
                entry.put("pointsBalance", safeNonNegative(account.getPointsBalance()));
                entry.put("lifetimePoints", safeNonNegative(account.getLifetimePoints()));
                entry.put("lifetimeSpend", spend);
                entry.put("tier", resolvedTier.name());
                entry.put("tierMultiplier", resolvedTier.getMultiplier());
                entry.put("updatedAt", account.getUpdatedAt());
                items.add(entry);
            }
        }

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", items);
        response.put("page", safePage);
        response.put("size", safeSize);
        response.put("total", resultPage == null ? 0L : resultPage.getTotalElements());
        response.put("totalPages", resultPage == null ? 0 : resultPage.getTotalPages());
        return response;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> getAdminUserLoyalty(Long userId, int page, int size) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return null;
        }
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size <= 0 ? 20 : size, MAX_ADMIN_PAGE_SIZE));

        LoyaltyAccount account = loyaltyAccountRepository.findById(userId)
                .orElseGet(() -> defaultTransientAccount(userId));
        BigDecimal spend = normalizeMoney(account.getLifetimeSpend());
        Tier currentTier = resolveTier(spend);
        Tier nextTier = currentTier.nextTier();
        BigDecimal spendToNextTier = nextTier == null
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : nextTier.getMinSpend().subtract(spend).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);

        Page<LoyaltyLedger> ledgerPage = loyaltyLedgerRepository.findByUserIdOrderByCreatedAtDescIdDesc(
                userId, PageRequest.of(safePage, safeSize));
        List<Map<String, Object>> ledgerItems = new ArrayList<>();
        if (ledgerPage != null && ledgerPage.hasContent()) {
            for (LoyaltyLedger row : ledgerPage.getContent()) {
                ledgerItems.add(toLedgerMap(row));
            }
        }

        Map<String, Object> userInfo = new LinkedHashMap<>();
        userInfo.put("id", user.getId());
        userInfo.put("username", user.getUsername());
        userInfo.put("email", user.getEmail());
        userInfo.put("phone", user.getPhone());
        userInfo.put("status", user.getStatus());

        Map<String, Object> accountInfo = toAccountMap(account, currentTier, nextTier, spendToNextTier);

        Map<String, Object> ledgerInfo = new LinkedHashMap<>();
        ledgerInfo.put("items", ledgerItems);
        ledgerInfo.put("page", safePage);
        ledgerInfo.put("size", safeSize);
        ledgerInfo.put("total", ledgerPage == null ? 0L : ledgerPage.getTotalElements());
        ledgerInfo.put("totalPages", ledgerPage == null ? 0 : ledgerPage.getTotalPages());

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("user", userInfo);
        payload.put("account", accountInfo);
        payload.put("ledger", ledgerInfo);
        return payload;
    }

    public Map<String, Object> adjustUserPoints(Long userId,
                                                Integer pointsDelta,
                                                String reason,
                                                String idempotencyKey,
                                                String actorUsername) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        if (pointsDelta == null || pointsDelta == 0) {
            throw new IllegalArgumentException("pointsDelta must be a non-zero integer");
        }
        if (Math.abs(pointsDelta) > MAX_ADMIN_ADJUST_DELTA) {
            throw new IllegalArgumentException("pointsDelta exceeds maximum allowed adjustment of " + MAX_ADMIN_ADJUST_DELTA);
        }
        String normalizedReason = trimToNull(reason);
        if (normalizedReason == null) {
            throw new IllegalArgumentException("Adjustment reason is required");
        }
        if (normalizedReason.length() > MAX_ADMIN_REASON_CHARS) {
            throw new IllegalArgumentException("Adjustment reason must be " + MAX_ADMIN_REASON_CHARS + " characters or fewer");
        }
        String normalizedIdempotencyKey = trimToNull(idempotencyKey);
        if (normalizedIdempotencyKey != null && normalizedIdempotencyKey.length() > MAX_IDEMPOTENCY_KEY_CHARS) {
            throw new IllegalArgumentException("idempotencyKey must be " + MAX_IDEMPOTENCY_KEY_CHARS + " characters or fewer");
        }
        String adjustRefKey = normalizedIdempotencyKey == null
                ? null
                : truncateKey(REF_ADMIN_ADJUST + ":" + userId + ":" + normalizedIdempotencyKey);

        try {
            return executeInNewTransaction(() -> adjustUserPointsInTx(
                    userId, pointsDelta, normalizedReason, adjustRefKey, actorUsername));
        } catch (DataIntegrityViolationException ex) {
            if (adjustRefKey != null) {
                Optional<LoyaltyLedger> existingLedger = loyaltyLedgerRepository
                        .findByEventTypeAndReferenceKey(EVENT_ADMIN_ADJUST, adjustRefKey);
                if (existingLedger.isPresent()) {
                    LoyaltyAccount account = loyaltyAccountRepository.findById(userId)
                            .orElseGet(() -> defaultTransientAccount(userId));
                    log.info("Idempotent replay of admin loyalty adjustment: userId={}, refKey={}", userId, adjustRefKey);
                    return buildAdjustResponse(account, existingLedger.get(), true);
                }
            }
            throw ex;
        }
    }

    private Map<String, Object> adjustUserPointsInTx(Long userId,
                                                     int pointsDelta,
                                                     String normalizedReason,
                                                     String adjustRefKey,
                                                     String actorUsername) {
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return null;
        }
        if (user.getStatus() != null && "GUEST".equalsIgnoreCase(user.getStatus().trim())) {
            throw new IllegalArgumentException("Guest users are not eligible for loyalty adjustments");
        }

        if (adjustRefKey != null) {
            Optional<LoyaltyLedger> existingLedger = loyaltyLedgerRepository
                    .findByEventTypeAndReferenceKey(EVENT_ADMIN_ADJUST, adjustRefKey);
            if (existingLedger.isPresent()) {
                LoyaltyAccount account = loyaltyAccountRepository.findById(userId)
                        .orElseGet(() -> defaultTransientAccount(userId));
                return buildAdjustResponse(account, existingLedger.get(), true);
            }
        }

        LoyaltyAccount account = ensureAndLockAccount(userId);
        if (adjustRefKey != null) {
            Optional<LoyaltyLedger> existingLedger = loyaltyLedgerRepository
                    .findByEventTypeAndReferenceKey(EVENT_ADMIN_ADJUST, adjustRefKey);
            if (existingLedger.isPresent()) {
                return buildAdjustResponse(account, existingLedger.get(), true);
            }
        }

        int currentBalance = safeNonNegative(account.getPointsBalance());
        long candidateBalance = (long) currentBalance + pointsDelta;
        if (candidateBalance < 0L) {
            throw new IllegalArgumentException(
                    "Adjustment would result in a negative points balance (current=" + currentBalance + ", delta=" + pointsDelta + ")");
        }
        int updatedBalance = (int) Math.min(Integer.MAX_VALUE, candidateBalance);
        int updatedLifetimePoints = pointsDelta > 0
                ? (int) Math.min(Integer.MAX_VALUE, (long) safeNonNegative(account.getLifetimePoints()) + pointsDelta)
                : safeNonNegative(account.getLifetimePoints());
        LocalDateTime now = LocalDateTime.now();

        String actorTag = trimToNull(actorUsername);
        String description = actorTag == null
                ? "Admin adjustment: " + normalizedReason
                : "Admin adjustment (" + actorTag + "): " + normalizedReason;
        if (description.length() > 255) {
            description = description.substring(0, 255);
        }

        LoyaltyLedger ledger = new LoyaltyLedger();
        ledger.setUserId(userId);
        ledger.setDeltaPoints(pointsDelta);
        ledger.setBalanceAfter(updatedBalance);
        ledger.setEventType(EVENT_ADMIN_ADJUST);
        ledger.setReferenceType(REF_ADMIN_ADJUST);
        ledger.setReferenceId(userId);
        ledger.setReferenceKey(adjustRefKey);
        ledger.setDescription(description);
        ledger.setCreatedAt(now);

        LoyaltyLedger savedLedger = loyaltyLedgerRepository.save(ledger);
        loyaltyLedgerRepository.flush();

        account.setPointsBalance(updatedBalance);
        account.setLifetimePoints(updatedLifetimePoints);
        account.setUpdatedAt(now);
        LoyaltyAccount savedAccount = loyaltyAccountRepository.save(account);

        log.info("Admin adjusted loyalty points: userId={}, delta={}, balanceAfter={}, actor={}, refKey={}",
                userId, pointsDelta, updatedBalance, actorTag, adjustRefKey);
        return buildAdjustResponse(savedAccount, savedLedger, false);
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

    private Map<String, Object> buildAdjustResponse(LoyaltyAccount account,
                                                    LoyaltyLedger ledger,
                                                    boolean idempotentReplay) {
        BigDecimal spend = normalizeMoney(account.getLifetimeSpend());
        Tier currentTier = resolveTier(spend);
        Tier nextTier = currentTier.nextTier();
        BigDecimal spendToNextTier = nextTier == null
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : nextTier.getMinSpend().subtract(spend).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("account", toAccountMap(account, currentTier, nextTier, spendToNextTier));
        result.put("ledgerEntry", toLedgerMap(ledger));
        result.put("idempotentReplay", idempotentReplay);
        return result;
    }

    private Map<String, Object> toAccountMap(LoyaltyAccount account,
                                             Tier currentTier,
                                             Tier nextTier,
                                             BigDecimal spendToNextTier) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("userId", account.getUserId());
        map.put("pointsBalance", safeNonNegative(account.getPointsBalance()));
        map.put("lifetimePoints", safeNonNegative(account.getLifetimePoints()));
        map.put("lifetimeSpend", normalizeMoney(account.getLifetimeSpend()));
        map.put("tier", currentTier.name());
        map.put("tierMultiplier", currentTier.getMultiplier());
        map.put("nextTier", nextTier == null ? null : nextTier.name());
        map.put("spendToNextTier", spendToNextTier);
        map.put("updatedAt", account.getUpdatedAt());
        return map;
    }

    private Map<String, Object> toLedgerMap(LoyaltyLedger ledger) {
        Map<String, Object> map = new LinkedHashMap<>();
        if (ledger == null) {
            return map;
        }
        map.put("id", ledger.getId());
        map.put("userId", ledger.getUserId());
        map.put("deltaPoints", ledger.getDeltaPoints());
        map.put("balanceAfter", ledger.getBalanceAfter());
        map.put("eventType", ledger.getEventType());
        map.put("referenceType", ledger.getReferenceType());
        map.put("referenceId", ledger.getReferenceId());
        map.put("referenceKey", ledger.getReferenceKey());
        map.put("spendDelta", ledger.getSpendDelta());
        map.put("description", ledger.getDescription());
        map.put("createdAt", ledger.getCreatedAt());
        return map;
    }

    private boolean isOrderEarnRecorded(Long orderId, String earnRefKey) {
        return loyaltyLedgerRepository.existsByEventTypeAndReferenceKey(EVENT_ORDER_EARN, earnRefKey)
                || loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                        EVENT_ORDER_EARN, REF_ORDER, orderId);
    }

    private BigDecimal resolveEarnedQualifyingSpend(LoyaltyLedger earnLedger, Order order) {
        if (earnLedger != null && earnLedger.getSpendDelta() != null
                && earnLedger.getSpendDelta().compareTo(BigDecimal.ZERO) > 0) {
            return normalizeMoney(earnLedger.getSpendDelta());
        }
        return normalizeMoney(order.getTotalAmount());
    }

    private String orderEarnReferenceKey(Long orderId) {
        return REF_ORDER + ":" + orderId;
    }

    private String orderClawbackReferenceKey(Long orderId, String normalizedStepKey) {
        return truncateKey(REF_ORDER + ":" + orderId + ":" + normalizedStepKey);
    }

    private String normalizeClawbackStepKey(String stepKey, BigDecimal refundedAmount, int priorCount) {
        String trimmed = trimToNull(stepKey);
        if (trimmed != null) {
            return trimmed;
        }
        if (refundedAmount == null) {
            return "full";
        }
        return "step-" + (priorCount + 1) + "-" + normalizeMoney(refundedAmount).toPlainString();
    }

    private String truncateKey(String key) {
        if (key == null || key.length() <= MAX_REFERENCE_KEY_CHARS) {
            return key;
        }
        return key.substring(0, MAX_REFERENCE_KEY_CHARS);
    }

    private <T> T executeInNewTransaction(Supplier<T> action) {
        if (transactionManager == null) {
            return action.get();
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template.execute(status -> action.get());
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

    private String buildOrderClawbackDescription(Order order, BigDecimal spendReduction) {
        String orderLabel = order.getOrderNo() != null && !order.getOrderNo().isBlank()
                ? order.getOrderNo().trim()
                : "#" + order.getId();
        if (spendReduction != null && spendReduction.compareTo(BigDecimal.ZERO) > 0) {
            return "Points adjustment for refunded/returned order " + orderLabel + " (-$" + spendReduction.toPlainString() + ")";
        }
        return "Points adjustment for refunded/returned order " + orderLabel;
    }

    private String normalizeTierFilter(String tier) {
        String trimmed = trimToNull(tier);
        if (trimmed == null || "ALL".equalsIgnoreCase(trimmed)) {
            return null;
        }
        String upper = trimmed.toUpperCase(Locale.ROOT);
        for (Tier value : Tier.values()) {
            if (value.name().equals(upper)) {
                return value.name();
            }
        }
        throw new IllegalArgumentException("Unsupported loyalty tier: " + trimmed);
    }

    private String escapeLikeKeyword(String keyword) {
        if (keyword == null) {
            return null;
        }
        return keyword
                .replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
    }

    private Long parsePositiveLong(String raw) {
        if (raw == null || !raw.matches("^\\d{1,19}$")) {
            return null;
        }
        try {
            long value = Long.parseLong(raw);
            return value > 0 ? value : null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static long toLong(Object value) {
        return value instanceof Number ? ((Number) value).longValue() : 0L;
    }

    private static BigDecimal toMoney(Object value) {
        if (value instanceof BigDecimal) {
            return normalizeMoney((BigDecimal) value);
        }
        if (value instanceof Number) {
            return normalizeMoney(BigDecimal.valueOf(((Number) value).doubleValue()));
        }
        return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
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
