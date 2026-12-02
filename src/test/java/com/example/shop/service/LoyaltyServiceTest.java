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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataIntegrityViolationException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LoyaltyServiceTest {
    private LoyaltyAccountRepository loyaltyAccountRepository;
    private LoyaltyLedgerRepository loyaltyLedgerRepository;
    private CouponRepository couponRepository;
    private UserCouponMapper userCouponMapper;
    private UserRepository userRepository;
    private LoyaltyService loyaltyService;

    @BeforeEach
    void setUp() {
        loyaltyAccountRepository = mock(LoyaltyAccountRepository.class);
        loyaltyLedgerRepository = mock(LoyaltyLedgerRepository.class);
        couponRepository = mock(CouponRepository.class);
        userCouponMapper = mock(UserCouponMapper.class);
        userRepository = mock(UserRepository.class);
        loyaltyService = new LoyaltyService(
                loyaltyAccountRepository,
                loyaltyLedgerRepository,
                couponRepository,
                userCouponMapper,
                userRepository
        );
    }

    @Test
    void getMyLoyaltySummaryReturnsBronzeDefaultForNewMember() {
        when(loyaltyAccountRepository.findById(10L)).thenReturn(Optional.empty());
        when(loyaltyLedgerRepository.findTop30ByUserIdOrderByCreatedAtDescIdDesc(10L)).thenReturn(List.of());

        LoyaltySummaryResponse summary = loyaltyService.getMyLoyaltySummary(10L);

        assertEquals(0, summary.getPointsBalance());
        assertEquals(0, summary.getLifetimePoints());
        assertEquals(new BigDecimal("0.00"), summary.getLifetimeSpend());
        assertEquals("BRONZE", summary.getTier());
        assertEquals(new BigDecimal("1.00"), summary.getTierMultiplier());
        assertEquals("SILVER", summary.getNextTier());
        assertEquals(new BigDecimal("2000.00"), summary.getSpendToNextTier());
        assertEquals(3, summary.getRewardCatalog().size());
        assertEquals("REWARD_50", summary.getRewardCatalog().get(0).getCode());
        assertEquals("REWARD_120", summary.getRewardCatalog().get(1).getCode());
        assertEquals("REWARD_300", summary.getRewardCatalog().get(2).getCode());
        assertTrue(summary.getRecentLedger().isEmpty());
    }

    @Test
    void getMyLoyaltySummaryComputesTierThresholdsAndPawVipCap() {
        LoyaltyAccount goldAccount = new LoyaltyAccount();
        goldAccount.setUserId(11L);
        goldAccount.setPointsBalance(1450);
        goldAccount.setLifetimePoints(3200);
        goldAccount.setLifetimeSpend(new BigDecimal("6500.00"));
        goldAccount.setTier("GOLD");
        when(loyaltyAccountRepository.findById(11L)).thenReturn(Optional.of(goldAccount));
        when(loyaltyLedgerRepository.findTop30ByUserIdOrderByCreatedAtDescIdDesc(11L)).thenReturn(List.of());

        LoyaltySummaryResponse goldSummary = loyaltyService.getMyLoyaltySummary(11L);
        assertEquals("GOLD", goldSummary.getTier());
        assertEquals(new BigDecimal("1.50"), goldSummary.getTierMultiplier());
        assertEquals("PAW_VIP", goldSummary.getNextTier());
        assertEquals(new BigDecimal("8500.00"), goldSummary.getSpendToNextTier());

        LoyaltyAccount vipAccount = new LoyaltyAccount();
        vipAccount.setUserId(12L);
        vipAccount.setPointsBalance(5000);
        vipAccount.setLifetimePoints(18000);
        vipAccount.setLifetimeSpend(new BigDecimal("16500.00"));
        vipAccount.setTier("PAW_VIP");
        when(loyaltyAccountRepository.findById(12L)).thenReturn(Optional.of(vipAccount));
        when(loyaltyLedgerRepository.findTop30ByUserIdOrderByCreatedAtDescIdDesc(12L)).thenReturn(List.of());

        LoyaltySummaryResponse vipSummary = loyaltyService.getMyLoyaltySummary(12L);
        assertEquals("PAW_VIP", vipSummary.getTier());
        assertEquals(new BigDecimal("2.00"), vipSummary.getTierMultiplier());
        assertNull(vipSummary.getNextTier());
        assertEquals(new BigDecimal("0.00"), vipSummary.getSpendToNextTier());
    }

    @Test
    void redeemRewardLocksAccountDeductsPointsIssuesPrivateCouponAndLogsLedger() {
        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(25L);
        account.setPointsBalance(1200);
        account.setLifetimePoints(1500);
        account.setLifetimeSpend(new BigDecimal("2500.00"));
        account.setTier("SILVER");

        when(loyaltyAccountRepository.findByUserIdForUpdate(25L)).thenReturn(Optional.of(account));
        when(loyaltyAccountRepository.save(any(LoyaltyAccount.class))).thenAnswer(inv -> inv.getArgument(0));
        when(couponRepository.save(any(Coupon.class))).thenAnswer(inv -> {
            Coupon saved = inv.getArgument(0);
            saved.setId(901L);
            return saved;
        });
        doAnswer(inv -> {
            UserCoupon uc = inv.getArgument(0);
            uc.setId(701L);
            return 1;
        }).when(userCouponMapper).insert(any(UserCoupon.class));
        when(loyaltyLedgerRepository.save(any(LoyaltyLedger.class))).thenAnswer(inv -> inv.getArgument(0));

        LoyaltyRedeemResponse response = loyaltyService.redeemReward(25L, "reward_120");

        assertEquals(200, response.getPointsBalance());
        assertNotNull(response.getCoupon());
        assertEquals(901L, response.getCoupon().getId());
        assertEquals("PRIVATE", response.getCoupon().getScope());
        assertEquals("FULL_REDUCTION", response.getCoupon().getCouponType());
        assertEquals("ACTIVE", response.getCoupon().getStatus());
        assertEquals(new BigDecimal("120.00"), response.getCoupon().getReductionAmount());
        assertEquals(new BigDecimal("600.00"), response.getCoupon().getThresholdAmount());
        assertEquals(1, response.getCoupon().getTotalQuantity());
        assertEquals(1, response.getCoupon().getClaimedQuantity());
        assertTrue(response.getCoupon().getCode().startsWith("LOY-25-"));

        assertNotNull(response.getUserCoupon());
        assertEquals(701L, response.getUserCoupon().getId());
        assertEquals(25L, response.getUserCoupon().getUserId());
        assertEquals(901L, response.getUserCoupon().getCouponId());
        assertEquals("UNUSED", response.getUserCoupon().getStatus());
        assertEquals(response.getCoupon().getCode(), response.getUserCoupon().getCode());

        ArgumentCaptor<LoyaltyLedger> ledgerCaptor = ArgumentCaptor.forClass(LoyaltyLedger.class);
        verify(loyaltyLedgerRepository).save(ledgerCaptor.capture());
        assertEquals(-1000, ledgerCaptor.getValue().getDeltaPoints());
        assertEquals(200, ledgerCaptor.getValue().getBalanceAfter());
        assertEquals(LoyaltyService.EVENT_REDEEM_COUPON, ledgerCaptor.getValue().getEventType());
        assertEquals(LoyaltyService.REF_COUPON, ledgerCaptor.getValue().getReferenceType());
        assertEquals(901L, ledgerCaptor.getValue().getReferenceId());
    }

    @Test
    void redeemRewardRejectsInvalidCodeAndInsufficientBalance() {
        assertThrows(IllegalArgumentException.class, () -> loyaltyService.redeemReward(25L, "UNKNOWN"));

        LoyaltyAccount lowBalance = new LoyaltyAccount();
        lowBalance.setUserId(25L);
        lowBalance.setPointsBalance(300);
        when(loyaltyAccountRepository.findByUserIdForUpdate(25L)).thenReturn(Optional.of(lowBalance));

        IllegalArgumentException ex = assertThrows(
                IllegalArgumentException.class,
                () -> loyaltyService.redeemReward(25L, "REWARD_50")
        );
        assertTrue(ex.getMessage().contains("Insufficient"));
        verify(couponRepository, never()).save(any());
    }

    @Test
    void awardPointsForCompletedOrderAppliesTierMultiplierUpgradesTierAndIsIdempotent() {
        User member = new User();
        member.setId(30L);
        member.setStatus("ACTIVE");
        when(userRepository.findById(30L)).thenReturn(Optional.of(member));

        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(30L);
        account.setPointsBalance(500);
        account.setLifetimePoints(500);
        account.setLifetimeSpend(new BigDecimal("2100.00")); // SILVER (1.25x)
        account.setTier("SILVER");

        Order order = new Order();
        order.setId(500L);
        order.setOrderNo("SO-500");
        order.setUserId(30L);
        order.setTotalAmount(new BigDecimal("4000.00")); // 4000 * 1.25 = 5000 pts, spend -> 6100 (GOLD)

        when(loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                LoyaltyService.EVENT_ORDER_EARN, LoyaltyService.REF_ORDER, 500L))
                .thenReturn(false, false, true);
        when(loyaltyAccountRepository.findByUserIdForUpdate(30L)).thenReturn(Optional.of(account));
        when(loyaltyAccountRepository.save(any(LoyaltyAccount.class))).thenAnswer(inv -> inv.getArgument(0));
        when(loyaltyLedgerRepository.save(any(LoyaltyLedger.class))).thenAnswer(inv -> inv.getArgument(0));

        int earned = loyaltyService.awardPointsForCompletedOrder(order);

        assertEquals(5000, earned);
        assertEquals(5500, account.getPointsBalance());
        assertEquals(5500, account.getLifetimePoints());
        assertEquals(new BigDecimal("6100.00"), account.getLifetimeSpend());
        assertEquals("GOLD", account.getTier());

        // Second call is idempotent
        assertEquals(0, loyaltyService.awardPointsForCompletedOrder(order));
    }

    @Test
    void awardPointsForCompletedOrderSkipsGuestUsersAndHandlesDuplicateKeyRace() {
        User guest = new User();
        guest.setId(40L);
        guest.setStatus("GUEST");
        when(userRepository.findById(40L)).thenReturn(Optional.of(guest));

        Order guestOrder = new Order();
        guestOrder.setId(501L);
        guestOrder.setUserId(40L);
        guestOrder.setTotalAmount(new BigDecimal("500.00"));
        assertEquals(0, loyaltyService.awardPointsForCompletedOrder(guestOrder));
        verify(loyaltyAccountRepository, never()).findByUserIdForUpdate(any());

        User member = new User();
        member.setId(41L);
        member.setStatus("ACTIVE");
        when(userRepository.findById(41L)).thenReturn(Optional.of(member));
        Order raceOrder = new Order();
        raceOrder.setId(502L);
        raceOrder.setUserId(41L);
        raceOrder.setTotalAmount(new BigDecimal("200.00"));
        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(41L);
        when(loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                LoyaltyService.EVENT_ORDER_EARN, LoyaltyService.REF_ORDER, 502L)).thenReturn(false);
        when(loyaltyAccountRepository.findByUserIdForUpdate(41L)).thenReturn(Optional.of(account));
        when(loyaltyLedgerRepository.save(any(LoyaltyLedger.class)))
                .thenThrow(new DataIntegrityViolationException("Duplicate uk_loyalty_event_ref"));

        assertEquals(0, loyaltyService.awardPointsForCompletedOrder(raceOrder));
        // Account must NOT be mutated or saved when ledger insert hits DataIntegrityViolationException
        assertEquals(0, account.getPointsBalance());
        assertEquals(0, account.getLifetimePoints());
        verify(loyaltyAccountRepository, never()).save(account);
    }

    @Test
    void clawbackPointsForRefundOrReturnSupportsProportionalClawbackAndFloorsAtZero() {
        User member = new User();
        member.setId(50L);
        member.setStatus("ACTIVE");
        when(userRepository.findById(50L)).thenReturn(Optional.of(member));

        Order order = new Order();
        order.setId(600L);
        order.setOrderNo("SO-600");
        order.setUserId(50L);
        order.setTotalAmount(new BigDecimal("1000.00"));

        LoyaltyLedger earnLedger = new LoyaltyLedger();
        earnLedger.setId(1L);
        earnLedger.setUserId(50L);
        earnLedger.setDeltaPoints(1250);
        earnLedger.setEventType(LoyaltyService.EVENT_ORDER_EARN);
        earnLedger.setReferenceType(LoyaltyService.REF_ORDER);
        earnLedger.setReferenceId(600L);
        earnLedger.setCreatedAt(LocalDateTime.now());

        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(50L);
        account.setPointsBalance(400); // User already redeemed most points; must clamp at 0
        account.setLifetimePoints(1250);
        account.setLifetimeSpend(new BigDecimal("2200.00"));
        account.setTier("SILVER");

        when(loyaltyLedgerRepository.findByEventTypeAndReferenceTypeAndReferenceId(
                LoyaltyService.EVENT_ORDER_EARN, LoyaltyService.REF_ORDER, 600L))
                .thenReturn(Optional.of(earnLedger));
        when(loyaltyLedgerRepository.existsByEventTypeAndReferenceTypeAndReferenceId(
                LoyaltyService.EVENT_ORDER_CLAWBACK, LoyaltyService.REF_ORDER, 600L))
                .thenReturn(false);
        when(loyaltyAccountRepository.findByUserIdForUpdate(50L)).thenReturn(Optional.of(account));
        when(loyaltyAccountRepository.save(any(LoyaltyAccount.class))).thenAnswer(inv -> inv.getArgument(0));
        when(loyaltyLedgerRepository.save(any(LoyaltyLedger.class))).thenAnswer(inv -> inv.getArgument(0));

        // 50% partial refund -> target 625 pts, clamped to available 400 pts; spend 2200 - 500 = 1700 -> BRONZE
        int clawedBack = loyaltyService.clawbackPointsForRefundOrReturn(order, new BigDecimal("500.00"));

        assertEquals(400, clawedBack);
        assertEquals(0, account.getPointsBalance());
        assertEquals(new BigDecimal("1700.00"), account.getLifetimeSpend());
        assertEquals("BRONZE", account.getTier());

        ArgumentCaptor<LoyaltyLedger> ledgerCaptor = ArgumentCaptor.forClass(LoyaltyLedger.class);
        verify(loyaltyLedgerRepository).save(ledgerCaptor.capture());
        assertEquals(-400, ledgerCaptor.getValue().getDeltaPoints());
        assertEquals(0, ledgerCaptor.getValue().getBalanceAfter());
        assertEquals(LoyaltyService.EVENT_ORDER_CLAWBACK, ledgerCaptor.getValue().getEventType());
    }

    @Test
    void multiStepPartialAndFinalFullRefundClawsBackCumulativelyAgainstQualifyingSpend() {
        User member = new User();
        member.setId(60L);
        member.setStatus("ACTIVE");
        when(userRepository.findById(60L)).thenReturn(Optional.of(member));

        // Order total $1000, had $200 pre-completion partial refund -> earned 800 pts on $800 qualifyingSpend
        Order order = new Order();
        order.setId(610L);
        order.setOrderNo("SO-610");
        order.setUserId(60L);
        order.setTotalAmount(new BigDecimal("1000.00"));
        order.setRefundedAmount(new BigDecimal("200.00"));

        LoyaltyLedger earnLedger = new LoyaltyLedger();
        earnLedger.setId(10L);
        earnLedger.setUserId(60L);
        earnLedger.setDeltaPoints(800);
        earnLedger.setSpendDelta(new BigDecimal("800.00"));
        earnLedger.setEventType(LoyaltyService.EVENT_ORDER_EARN);
        earnLedger.setReferenceType(LoyaltyService.REF_ORDER);
        earnLedger.setReferenceId(610L);
        earnLedger.setReferenceKey("ORDER:610");

        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(60L);
        account.setPointsBalance(1000);
        account.setLifetimePoints(1000);
        account.setLifetimeSpend(new BigDecimal("2400.00")); // SILVER
        account.setTier("SILVER");

        List<LoyaltyLedger> clawbackHistory = new java.util.ArrayList<>();
        when(loyaltyLedgerRepository.findByEventTypeAndReferenceTypeAndReferenceId(
                LoyaltyService.EVENT_ORDER_EARN, LoyaltyService.REF_ORDER, 610L))
                .thenReturn(Optional.of(earnLedger));
        when(loyaltyAccountRepository.findByUserIdForUpdate(60L)).thenReturn(Optional.of(account));
        when(loyaltyAccountRepository.save(any(LoyaltyAccount.class))).thenAnswer(inv -> inv.getArgument(0));
        when(loyaltyLedgerRepository.findAllByEventTypeAndReferenceTypeAndReferenceIdOrderByIdAsc(
                LoyaltyService.EVENT_ORDER_CLAWBACK, LoyaltyService.REF_ORDER, 610L))
                .thenAnswer(inv -> new java.util.ArrayList<>(clawbackHistory));
        when(loyaltyLedgerRepository.existsByEventTypeAndReferenceKey(
                org.mockito.ArgumentMatchers.eq(LoyaltyService.EVENT_ORDER_CLAWBACK), any()))
                .thenAnswer(inv -> {
                    String key = inv.getArgument(1);
                    return clawbackHistory.stream().anyMatch(l -> key.equals(l.getReferenceKey()));
                });
        when(loyaltyLedgerRepository.save(any(LoyaltyLedger.class))).thenAnswer(inv -> {
            LoyaltyLedger saved = inv.getArgument(0);
            if (LoyaltyService.EVENT_ORDER_CLAWBACK.equals(saved.getEventType())) {
                clawbackHistory.add(saved);
            }
            return saved;
        });

        // Pre-completion refund alone ($200 cumulative) never earned points -> 0 clawback
        assertEquals(0, loyaltyService.clawbackPointsForRefundOrReturn(order, new BigDecimal("200.00"), "refund-pre"));

        // Step 1: $300 post-completion partial refund ($200 pre + $300 post = $500 cumulative) -> 300 pts & $300 spend
        int step1 = loyaltyService.clawbackPointsForRefundOrReturn(order, new BigDecimal("500.00"), "refund-1");
        assertEquals(300, step1);
        assertEquals(700, account.getPointsBalance());
        assertEquals(new BigDecimal("2100.00"), account.getLifetimeSpend());
        assertEquals("SILVER", account.getTier());

        // Duplicate retry of step 1 -> idempotent 0
        assertEquals(0, loyaltyService.clawbackPointsForRefundOrReturn(order, new BigDecimal("500.00"), "refund-1"));

        // Overlapping webhook/return path with DIFFERENT stepKey for the same $500 cumulative refund -> idempotent 0!
        assertEquals(0, loyaltyService.clawbackPointsForRefundOrReturn(order, new BigDecimal("500.00"), "ext-re_1"));

        // Step 2: another $200 post-completion refund ($700 cumulative = $500 post-earn) -> +200 pts & +$200 spend (spend -> 1900 -> BRONZE)
        int step2 = loyaltyService.clawbackPointsForRefundOrReturn(order, new BigDecimal("700.00"), "refund-2");
        assertEquals(200, step2);
        assertEquals(500, account.getPointsBalance());
        assertEquals(new BigDecimal("1900.00"), account.getLifetimeSpend());
        assertEquals("BRONZE", account.getTier());

        // Step 3: final full refund -> claws back EXACT remaining 300 pts & $300 spend (never full $1000 orderTotal!)
        int step3 = loyaltyService.clawbackPointsForRefundOrReturn(order, null, "refund-full");
        assertEquals(300, step3);
        assertEquals(200, account.getPointsBalance());
        assertEquals(new BigDecimal("1600.00"), account.getLifetimeSpend());
        assertEquals(3, clawbackHistory.size());

        // Step 4: subsequent call after full clawback -> 0
        assertEquals(0, loyaltyService.clawbackPointsForRefundOrReturn(order, null, "refund-extra"));
    }

    @Test
    void adminAdjustPointsSupportsIdempotencyAndRejectsNegativeBalance() {
        User member = new User();
        member.setId(70L);
        member.setUsername("alice");
        member.setStatus("ACTIVE");
        when(userRepository.findById(70L)).thenReturn(Optional.of(member));

        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(70L);
        account.setPointsBalance(100);
        account.setLifetimePoints(100);
        account.setLifetimeSpend(new BigDecimal("100.00"));
        account.setTier("BRONZE");

        when(loyaltyAccountRepository.findByUserIdForUpdate(70L)).thenReturn(Optional.of(account));
        when(loyaltyAccountRepository.findById(70L)).thenReturn(Optional.of(account));
        when(loyaltyAccountRepository.save(any(LoyaltyAccount.class))).thenAnswer(inv -> inv.getArgument(0));
        when(loyaltyLedgerRepository.save(any(LoyaltyLedger.class))).thenAnswer(inv -> inv.getArgument(0));
        when(loyaltyLedgerRepository.findByEventTypeAndReferenceKey(LoyaltyService.EVENT_ADMIN_ADJUST, "ADMIN_ADJUST:70:key-1"))
                .thenReturn(Optional.empty());

        java.util.Map<String, Object> result = loyaltyService.adjustUserPoints(70L, 150, "CS goodwill", "key-1", "admin");
        assertEquals(false, result.get("idempotentReplay"));
        assertEquals(250, account.getPointsBalance());
        assertEquals(250, account.getLifetimePoints());

        // Negative balance rejected
        assertThrows(IllegalArgumentException.class,
                () -> loyaltyService.adjustUserPoints(70L, -300, "Over-deduct", null, "admin"));
        assertEquals(250, account.getPointsBalance());

        // Blank reason rejected
        assertThrows(IllegalArgumentException.class,
                () -> loyaltyService.adjustUserPoints(70L, 10, "   ", null, "admin"));
    }
}
