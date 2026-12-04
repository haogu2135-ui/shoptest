package com.example.shop.service;

import com.example.shop.dto.CouponAdminSummaryResponse;
import com.example.shop.dto.CouponPublicResponse;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.CouponUpsertRequest;
import com.example.shop.dto.UserCouponResponse;
import com.example.shop.entity.Category;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.UserCoupon;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.PageImpl;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class CouponServiceTest {
    private CouponRepository couponRepository;
    private UserCouponMapper userCouponMapper;
    private UserMapper userMapper;
    private PetBirthdayCouponService petBirthdayCouponService;
    private RuntimeConfigService runtimeConfig;
    private CouponService service;

    @BeforeEach
    void setUp() {
        couponRepository = mock(CouponRepository.class);
        userCouponMapper = mock(UserCouponMapper.class);
        userMapper = mock(UserMapper.class);
        petBirthdayCouponService = mock(PetBirthdayCouponService.class);
        runtimeConfig = runtimeConfig();
        service = new CouponService(
                couponRepository,
                userCouponMapper,
                userMapper,
                petBirthdayCouponService,
                runtimeConfig
        );
    }

    @Test
    void publicCouponListOnlyReturnsCurrentlyClaimableCoupons() {
        Coupon expected = new Coupon();
        expected.setId(8L);
        when(couponRepository.findClaimableByScopeAndStatus(eq("PUBLIC"), eq("ACTIVE"), any(), any(Pageable.class)))
                .thenReturn(Collections.singletonList(expected));

        assertEquals(Collections.singletonList(expected), service.findPublicActive());

        ArgumentCaptor<java.time.LocalDateTime> nowCaptor = ArgumentCaptor.forClass(java.time.LocalDateTime.class);
        ArgumentCaptor<Pageable> pageableCaptor = ArgumentCaptor.forClass(Pageable.class);
        verify(couponRepository).findClaimableByScopeAndStatus(eq("PUBLIC"), eq("ACTIVE"), nowCaptor.capture(), pageableCaptor.capture());
        org.junit.jupiter.api.Assertions.assertNotNull(nowCaptor.getValue());
        assertEquals(100, pageableCaptor.getValue().getPageSize());
    }

    @Test
    void adminSummaryUsesRepositoryAggregatesAndRuntimeLimits() {
        when(runtimeConfig.getInt("admin.coupons.search-max-rows", 500)).thenReturn(750);
        when(runtimeConfig.getInt("admin.coupons.grant-max-users", 200)).thenReturn(50);
        when(runtimeConfig.getInt("coupon.public-list-max-rows", 100)).thenReturn(80);
        when(runtimeConfig.getInt("coupon.wallet-max-rows", 300)).thenReturn(250);
        when(runtimeConfig.getInt("coupon.available-max-rows", 100)).thenReturn(70);
        when(runtimeConfig.getInt("admin.coupons.name-max-chars", 120)).thenReturn(140);
        when(runtimeConfig.getInt("admin.coupons.description-max-chars", 1000)).thenReturn(900);
        when(runtimeConfig.getInt("admin.coupons.total-quantity-max", 100_000)).thenReturn(200_000);
        when(runtimeConfig.getInt("admin.coupons.expiring-soon-days", 7)).thenReturn(14);
        when(runtimeConfig.getInt("admin.coupons.low-remaining-threshold", 10)).thenReturn(25);
        when(couponRepository.summarizeAdminMetrics(
                isNull(), isNull(), isNull(), isNull(), any(LocalDateTime.class), any(LocalDateTime.class), eq(25)))
                .thenReturn(Collections.singletonList(new Object[]{11L, 7L, 4L, 5L, 2L, 3L}));

        CouponAdminSummaryResponse summary = service.adminSummary();

        assertEquals(11L, summary.getTotalCoupons());
        assertEquals(7L, summary.getActiveCoupons());
        assertEquals(4L, summary.getInactiveCoupons());
        assertEquals(5L, summary.getPublicActiveCoupons());
        assertEquals(2L, summary.getExpiringSoonCoupons());
        assertEquals(3L, summary.getLowRemainingCoupons());
        assertEquals(750, summary.getMaxSearchRows());
        assertEquals(50, summary.getMaxGrantUsers());
        assertEquals(80, summary.getMaxPublicRows());
        assertEquals(250, summary.getWalletMaxRows());
        assertEquals(70, summary.getAvailableMaxRows());
        assertEquals(140, summary.getNameMaxChars());
        assertEquals(900, summary.getDescriptionMaxChars());
        assertEquals(200_000, summary.getTotalQuantityMax());
        assertEquals(14, summary.getExpiringSoonDays());
        assertEquals(25, summary.getLowRemainingThreshold());
        org.junit.jupiter.api.Assertions.assertNotNull(summary.getCheckedAt());

        ArgumentCaptor<LocalDateTime> startCaptor = ArgumentCaptor.forClass(LocalDateTime.class);
        ArgumentCaptor<LocalDateTime> endCaptor = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(couponRepository).summarizeAdminMetrics(
                isNull(), isNull(), isNull(), isNull(), startCaptor.capture(), endCaptor.capture(), eq(25));
        assertEquals(14, java.time.Duration.between(startCaptor.getValue(), endCaptor.getValue()).toDays());
    }

    @Test
    void adminCouponSearchEscapesLikeWildcardsBeforeRepositoryQuery() {
        String escapedKeyword = "100!%!_!!promo";
        when(couponRepository.searchAdminCoupons(
                eq(escapedKeyword), isNull(), isNull(), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of()));

        service.searchAdminCoupons("100%_!promo", null, null, 0, 20);

        verify(couponRepository).searchAdminCoupons(
                eq(escapedKeyword), isNull(), isNull(), isNull(), any(Pageable.class));
    }

    @Test
    void discountPercentRepresentsPayablePercentInQuotes() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setStatus("UNUSED");
        coupon.setCouponStatus("ACTIVE");
        coupon.setCouponType("DISCOUNT");
        coupon.setThresholdAmount(BigDecimal.ZERO);
        coupon.setDiscountPercent(80);

        when(userCouponMapper.findUnusedByUserIdLimited(eq(3L), eq(100))).thenReturn(Collections.singletonList(coupon));
        when(userCouponMapper.findByIdAndUserId(6L, 3L)).thenReturn(coupon);

        CartItem item = new CartItem();
        item.setPrice(new BigDecimal("100.00"));
        item.setQuantity(1);

        assertEquals(new BigDecimal("20.00"), service.quote(3L, List.of(item), 6L).getDiscountAmount());
    }

    @Test
    void quoteSubtotalRoundsEachCartLineBeforeSumming() {
        when(userCouponMapper.findUnusedByUserIdLimited(eq(3L), eq(100))).thenReturn(Collections.emptyList());

        CartItem first = new CartItem();
        first.setPrice(new BigDecimal("10.005"));
        first.setQuantity(1);
        CartItem second = new CartItem();
        second.setPrice(new BigDecimal("10.005"));
        second.setQuantity(1);

        assertEquals(new BigDecimal("20.02"), service.quote(3L, List.of(first, second), null).getSubtotal());
    }

    @Test
    void discountPercentRepresentsPayablePercentWhenUsingCoupon() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setCouponId(5L);
        coupon.setCouponName("Pay 80 percent");
        coupon.setStatus("UNUSED");
        coupon.setCouponStatus("ACTIVE");
        coupon.setCouponType("DISCOUNT");
        coupon.setThresholdAmount(BigDecimal.ZERO);
        coupon.setDiscountPercent(80);
        when(userCouponMapper.findByIdAndUserId(6L, 3L)).thenReturn(coupon);
        when(userCouponMapper.markUsed(6L, 42L)).thenReturn(1);
        when(couponRepository.incrementUsedCount(5L)).thenReturn(1);

        CouponService.AppliedCoupon applied = service.useCoupon(3L, 6L, new BigDecimal("100.00"), 42L);

        assertEquals(6L, applied.getUserCouponId());
        assertEquals(5L, applied.getCouponId());
        assertEquals("Pay 80 percent", applied.getCouponName());
        assertEquals(new BigDecimal("20.00"), applied.getDiscountAmount());
        verify(userCouponMapper).markUsed(6L, 42L);
        verify(couponRepository).incrementUsedCount(5L);
    }

    @Test
    void useCouponDoesNotIncrementUsageWhenCouponWasAlreadyUsed() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setCouponId(5L);
        coupon.setStatus("UNUSED");
        coupon.setCouponStatus("ACTIVE");
        coupon.setCouponType("FULL_REDUCTION");
        coupon.setThresholdAmount(BigDecimal.ZERO);
        coupon.setReductionAmount(new BigDecimal("10.00"));
        when(userCouponMapper.findByIdAndUserId(6L, 3L)).thenReturn(coupon);
        when(userCouponMapper.markUsed(6L, 42L)).thenReturn(0);

        assertThrows(IllegalStateException.class,
                () -> service.useCoupon(3L, 6L, new BigDecimal("100.00"), 42L));

        verify(couponRepository, never()).incrementUsedCount(5L);
    }

    @Test
    void releaseUsedCouponDecrementsUsageWhenStatusChangesBackToUnused() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setCouponId(5L);
        coupon.setStatus("USED");
        coupon.setOrderId(42L);
        when(userCouponMapper.findById(6L)).thenReturn(coupon);
        when(userCouponMapper.releaseUsed(6L, 42L)).thenReturn(1);

        service.releaseUsedCoupon(6L, 42L);

        verify(userCouponMapper).releaseUsed(6L, 42L);
        verify(couponRepository).decrementUsedCount(5L);
    }

    @Test
    void releaseUsedCouponDoesNotDecrementUsageWhenCouponIsNotUsed() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setCouponId(5L);
        coupon.setStatus("UNUSED");
        when(userCouponMapper.findById(6L)).thenReturn(coupon);

        service.releaseUsedCoupon(6L, 42L);

        verify(userCouponMapper, never()).releaseUsed(any(), any());
        verify(couponRepository, never()).decrementUsedCount(5L);
    }

    @Test
    void releaseUsedCouponDoesNotReleaseCouponReusedOnAnotherOrder() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setCouponId(5L);
        coupon.setStatus("USED");
        coupon.setOrderId(202L);
        when(userCouponMapper.findById(6L)).thenReturn(coupon);

        service.releaseUsedCoupon(6L, 101L);

        verify(userCouponMapper, never()).releaseUsed(any(), any());
        verify(couponRepository, never()).decrementUsedCount(5L);
    }

    @Test
    void releaseUsedCouponDoesNotDecrementUsageWhenMapperGuardRejectsOrderMismatch() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setCouponId(5L);
        coupon.setStatus("USED");
        coupon.setOrderId(101L);
        when(userCouponMapper.findById(6L)).thenReturn(coupon);
        when(userCouponMapper.releaseUsed(6L, 101L)).thenReturn(0);

        service.releaseUsedCoupon(6L, 101L);

        verify(userCouponMapper).releaseUsed(6L, 101L);
        verify(couponRepository, never()).decrementUsedCount(5L);
    }

    @Test
    void saveNormalizesDiscountCouponAndAllowsUnlimitedMaxDiscount() {
        com.example.shop.dto.CouponUpsertRequest request = new com.example.shop.dto.CouponUpsertRequest();
        request.setName("  Spring\nSale  ");
        request.setCouponType(" discount ");
        request.setStatus("active");
        request.setScope("assigned");
        request.setThresholdAmount(new BigDecimal("99.995"));
        request.setReductionAmount(new BigDecimal("30.00"));
        request.setDiscountPercent(80);
        request.setMaxDiscountAmount(BigDecimal.ZERO);
        request.setTotalQuantity(50);
        request.setDescription("  VIP\tretention\ncoupon  ");
        when(couponRepository.save(any(Coupon.class))).thenAnswer(invocation -> invocation.getArgument(0));

        Coupon saved = service.save(request, null);

        assertEquals("Spring Sale", saved.getName());
        assertEquals("DISCOUNT", saved.getCouponType());
        assertEquals("ACTIVE", saved.getStatus());
        assertEquals("ASSIGNED", saved.getScope());
        assertEquals(new BigDecimal("100.00"), saved.getThresholdAmount());
        assertEquals(new BigDecimal("0.00"), saved.getReductionAmount());
        assertEquals(80, saved.getDiscountPercent());
        assertEquals(new BigDecimal("0.00"), saved.getMaxDiscountAmount());
        assertEquals(50, saved.getTotalQuantity());
        assertEquals("VIP retention coupon", saved.getDescription());
    }

    @Test
    void saveRejectsInvalidCouponBoundaries() {
        com.example.shop.dto.CouponUpsertRequest request = new com.example.shop.dto.CouponUpsertRequest();
        request.setName("Too Much");
        request.setCouponType("FULL_REDUCTION");
        request.setReductionAmount(new BigDecimal("10.00"));
        request.setTotalQuantity(100_001);

        assertThrows(IllegalArgumentException.class, () -> service.save(request, null));
        verify(couponRepository, never()).save(any(Coupon.class));
    }

    @Test
    void saveRejectsInvalidDiscountCouponPercentagesBeforePersisting() {
        for (Integer discountPercent : Arrays.asList(null, -10, 0, 100, 150)) {
            com.example.shop.dto.CouponUpsertRequest request = new com.example.shop.dto.CouponUpsertRequest();
            request.setName("Invalid discount " + discountPercent);
            request.setCouponType("DISCOUNT");
            request.setDiscountPercent(discountPercent);

            IllegalArgumentException error = assertThrows(IllegalArgumentException.class,
                    () -> service.save(request, null),
                    "discountPercent=" + discountPercent);

            assertEquals("Discount percent must be between 1 and 99", error.getMessage());
        }
        verify(couponRepository, never()).save(any(Coupon.class));
    }

    @Test
    void deleteCleansUnusedAssignmentsBeforeDeletingCoupon() {
        when(couponRepository.existsById(5L)).thenReturn(true);
        when(userCouponMapper.countUsedByCouponId(5L)).thenReturn(0);

        service.delete(5L);

        verify(petBirthdayCouponService).deleteBirthdayCouponRecords(5L);
        verify(couponRepository).deleteById(5L);
    }

    @Test
    void deleteRejectsCouponsWithUsedAssignmentsBeforeCleanup() {
        when(couponRepository.existsById(5L)).thenReturn(true);
        when(userCouponMapper.countUsedByCouponId(5L)).thenReturn(1);

        IllegalStateException error = assertThrows(IllegalStateException.class, () -> service.delete(5L));

        assertEquals("Cannot delete coupon that has been used in orders", error.getMessage());
        verify(petBirthdayCouponService, never()).deleteBirthdayCouponRecords(5L);
        verify(couponRepository, never()).deleteById(5L);
    }

    @Test
    void grantDeduplicatesPositiveUserIdsBeforeIssuing() {
        Coupon coupon = activePublicCoupon();
        when(couponRepository.findById(5L)).thenReturn(Optional.of(coupon));
        when(couponRepository.findByIdForUpdate(5L)).thenReturn(Optional.of(coupon));
        when(userMapper.findExistingIds(List.of(2L, 3L))).thenReturn(List.of(2L, 3L));
        when(couponRepository.incrementClaimedQuantity(5L)).thenReturn(1);

        int granted = service.grant(5L, Arrays.asList(2L, 2L, null, -1L, 3L));

        assertEquals(2, granted);
        verify(userCouponMapper).findUserIdsByCouponIdAndUserIdIn(5L, List.of(2L, 3L));
        ArgumentCaptor<UserCoupon> userCouponCaptor = ArgumentCaptor.forClass(UserCoupon.class);
        verify(userCouponMapper, org.mockito.Mockito.times(2)).insert(userCouponCaptor.capture());
        assertEquals(List.of(2L, 3L), userCouponCaptor.getAllValues().stream()
                .map(UserCoupon::getUserId)
                .collect(Collectors.toList()));
    }

    @Test
    void grantRejectsUnknownRecipientsBeforeQuantityIncrement() {
        Coupon coupon = activePublicCoupon();
        when(couponRepository.findById(5L)).thenReturn(Optional.of(coupon));
        when(userMapper.findExistingIds(List.of(2L, 99L))).thenReturn(List.of(2L));

        IllegalArgumentException error = assertThrows(IllegalArgumentException.class,
                () -> service.grant(5L, List.of(2L, 99L)));

        assertEquals("Unknown coupon recipient user IDs: 99", error.getMessage());
        verify(couponRepository, never()).incrementClaimedQuantity(5L);
        verify(userCouponMapper, never()).insert(any(UserCoupon.class));
    }

    @Test
    void grantRejectsOversizedRecipientListsBeforeRepositoryLookup() {
        List<Long> ids = LongStream.rangeClosed(1, 201).boxed().collect(Collectors.toList());

        assertThrows(IllegalArgumentException.class, () -> service.grant(5L, ids));

        verifyNoInteractions(couponRepository);
    }

    @Test
    void quoteRejectsInactiveJoinedCouponWhenSelected() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setStatus("UNUSED");
        coupon.setCouponStatus("INACTIVE");
        coupon.setCouponType("FULL_REDUCTION");
        coupon.setThresholdAmount(BigDecimal.ZERO);
        coupon.setReductionAmount(new BigDecimal("10.00"));
        when(userCouponMapper.findUnusedByUserIdLimited(eq(3L), eq(100))).thenReturn(Collections.emptyList());
        when(userCouponMapper.findByIdAndUserId(6L, 3L)).thenReturn(coupon);

        CartItem item = new CartItem();
        item.setPrice(new BigDecimal("100.00"));
        item.setQuantity(1);

        assertThrows(IllegalStateException.class, () -> service.quote(3L, List.of(item), 6L));
    }

    @Test
    void quoteAutoSelectsBestCouponByDefaultAndSkipsAutoSelectWhenOptedOut() {
        UserCoupon coupon = new UserCoupon();
        coupon.setId(6L);
        coupon.setCouponId(5L);
        coupon.setCouponName("Save 15");
        coupon.setStatus("UNUSED");
        coupon.setCouponStatus("ACTIVE");
        coupon.setCouponType("FULL_REDUCTION");
        coupon.setThresholdAmount(new BigDecimal("50.00"));
        coupon.setReductionAmount(new BigDecimal("15.00"));
        when(userCouponMapper.findUnusedByUserIdLimited(eq(3L), eq(100))).thenReturn(Collections.singletonList(coupon));

        CartItem item = new CartItem();
        item.setPrice(new BigDecimal("100.00"));
        item.setQuantity(1);

        com.example.shop.dto.CouponQuoteResponse defaultQuote = service.quote(3L, List.of(item), null);
        assertEquals(6L, defaultQuote.getSelectedUserCouponId());
        assertEquals(new BigDecimal("15.00"), defaultQuote.getDiscountAmount());
        assertEquals(new BigDecimal("85.00"), defaultQuote.getPayableAmount());
        assertEquals(1, defaultQuote.getAvailableCoupons().size());

        com.example.shop.dto.CouponQuoteResponse optedOutQuote = service.quote(3L, List.of(item), null, false);
        org.junit.jupiter.api.Assertions.assertNull(optedOutQuote.getSelectedUserCouponId());
        assertEquals(0, optedOutQuote.getDiscountAmount().compareTo(BigDecimal.ZERO));
        assertEquals(new BigDecimal("100.00"), optedOutQuote.getPayableAmount());
        assertEquals(1, optedOutQuote.getAvailableCoupons().size());
    }

    @Test
    void couponGrantRequestValidatesNonEmptyBoundedPositiveUserIds() throws Exception {
        javax.validation.Validator validator = javax.validation.Validation.buildDefaultValidatorFactory().getValidator();
        com.example.shop.dto.CouponGrantRequest emptyRequest = new com.example.shop.dto.CouponGrantRequest();
        emptyRequest.setUserIds(List.of());
        org.junit.jupiter.api.Assertions.assertFalse(validator.validate(emptyRequest).isEmpty());

        com.example.shop.dto.CouponGrantRequest invalidIdRequest = new com.example.shop.dto.CouponGrantRequest();
        invalidIdRequest.setUserIds(List.of(0L));
        org.junit.jupiter.api.Assertions.assertFalse(validator.validate(invalidIdRequest).isEmpty());

        com.example.shop.dto.CouponGrantRequest validRequest = new com.example.shop.dto.CouponGrantRequest();
        validRequest.setUserIds(List.of(1L, 2L));
        org.junit.jupiter.api.Assertions.assertTrue(validator.validate(validRequest).isEmpty());

        String adminController = java.nio.file.Files.readString(
                java.nio.file.Path.of("src/main/java/com/example/shop/controller/AdminController.java"));
        org.junit.jupiter.api.Assertions.assertTrue(
                adminController.contains("@Valid @RequestBody(required = false) CouponGrantRequest request"));
    }

    @Test
    void saveValidatesAndPersistsApplicableScopeAndMaxClaimsPerUser() {
        CouponUpsertRequest categoryReq = new CouponUpsertRequest();
        categoryReq.setName("Cat Food Promo");
        categoryReq.setCouponType("FULL_REDUCTION");
        categoryReq.setReductionAmount(new BigDecimal("15.00"));
        categoryReq.setApplicableScope("category");
        categoryReq.setApplicableCategoryIds(Arrays.asList(10L, 10L, 20L, -1L));
        categoryReq.setApplicableProductIds(List.of(99L));
        categoryReq.setMaxClaimsPerUser(3);
        when(couponRepository.save(any(Coupon.class))).thenAnswer(inv -> inv.getArgument(0));

        Coupon saved = service.save(categoryReq, null);

        assertEquals("CATEGORY", saved.getApplicableScope());
        assertEquals(List.of(10L, 20L), saved.getApplicableCategoryIdList());
        assertEquals(List.of(), saved.getApplicableProductIdList());
        assertEquals(3, saved.getMaxClaimsPerUser());

        CouponPublicResponse pub = CouponPublicResponse.from(saved);
        assertEquals("CATEGORY", pub.getApplicableScope());
        assertEquals(List.of(10L, 20L), pub.getApplicableCategoryIds());
        assertEquals(3, pub.getMaxClaimsPerUser());

        CouponUpsertRequest missingCategories = new CouponUpsertRequest();
        missingCategories.setName("Broken Scope");
        missingCategories.setCouponType("FULL_REDUCTION");
        missingCategories.setReductionAmount(new BigDecimal("5.00"));
        missingCategories.setApplicableScope("CATEGORY");
        assertThrows(IllegalArgumentException.class, () -> service.save(missingCategories, null));

        CouponUpsertRequest invalidClaims = new CouponUpsertRequest();
        invalidClaims.setName("Bad Claims");
        invalidClaims.setCouponType("FULL_REDUCTION");
        invalidClaims.setReductionAmount(new BigDecimal("5.00"));
        invalidClaims.setMaxClaimsPerUser(0);
        assertThrows(IllegalArgumentException.class, () -> service.save(invalidClaims, null));
    }

    @Test
    void claimAndRedeemByCodeEnforceMaxClaimsPerUserUnderRowLock() {
        Coupon coupon = activePublicCoupon();
        coupon.setId(5L);
        coupon.setCode("MULTI3");
        coupon.setMaxClaimsPerUser(2);
        when(couponRepository.findByIdForUpdate(5L)).thenReturn(Optional.of(coupon));
        when(couponRepository.findByCodeIgnoreCase("MULTI3")).thenReturn(Optional.of(coupon));
        when(couponRepository.incrementClaimedQuantity(5L)).thenReturn(1);
        when(userCouponMapper.insert(any(UserCoupon.class))).thenAnswer(inv -> {
            UserCoupon uc = inv.getArgument(0);
            uc.setId(91L);
            return 1;
        });
        UserCoupon loaded = new UserCoupon();
        loaded.setId(91L);
        loaded.setCouponId(5L);
        loaded.setUserId(9L);
        loaded.setStatus("UNUSED");
        loaded.setMaxClaimsPerUser(2);
        when(userCouponMapper.findById(91L)).thenReturn(loaded);

        when(userCouponMapper.countByCouponIdAndUserId(5L, 9L)).thenReturn(1);
        UserCoupon secondClaim = service.claim(5L, 9L);
        assertEquals(91L, secondClaim.getId());
        assertEquals(2, UserCouponResponse.from(secondClaim).getMaxClaimsPerUser());

        when(userCouponMapper.countByCouponIdAndUserId(5L, 9L)).thenReturn(2);
        IllegalStateException claimLimitError = assertThrows(IllegalStateException.class, () -> service.claim(5L, 9L));
        assertEquals("Coupon claim limit reached", claimLimitError.getMessage());

        ResponseStatusException redeemLimitError = assertThrows(ResponseStatusException.class,
                () -> service.redeemByCode("MULTI3", 9L));
        assertEquals(HttpStatus.CONFLICT, redeemLimitError.getStatus());
    }

    @Test
    void quoteAndUseCouponRespectProductScopeAndCategoryTreeExpansion() {
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "categoryRepository", categoryRepository);

        Category childCat = new Category();
        childCat.setId(101L);
        childCat.setParentId(10L);
        when(categoryRepository.findByParentIdIn(List.of(10L))).thenReturn(List.of(childCat));
        when(categoryRepository.findByParentIdIn(List.of(101L))).thenReturn(List.of());

        Product eligibleProduct = new Product();
        eligibleProduct.setId(1L);
        eligibleProduct.setCategoryId(101L);
        Product otherProduct = new Product();
        otherProduct.setId(2L);
        otherProduct.setCategoryId(20L);
        Map<Long, Product> productById = Map.of(1L, eligibleProduct, 2L, otherProduct);

        CartItem eligibleItem = new CartItem();
        eligibleItem.setProductId(1L);
        eligibleItem.setPrice(new BigDecimal("40.00"));
        eligibleItem.setQuantity(1);
        CartItem otherItem = new CartItem();
        otherItem.setProductId(2L);
        otherItem.setPrice(new BigDecimal("100.00"));
        otherItem.setQuantity(1);

        UserCoupon categoryCoupon = new UserCoupon();
        categoryCoupon.setId(50L);
        categoryCoupon.setCouponId(5L);
        categoryCoupon.setCouponName("Cat 10 Off");
        categoryCoupon.setStatus("UNUSED");
        categoryCoupon.setCouponStatus("ACTIVE");
        categoryCoupon.setCouponType("FULL_REDUCTION");
        categoryCoupon.setThresholdAmount(new BigDecimal("30.00"));
        categoryCoupon.setReductionAmount(new BigDecimal("50.00"));
        categoryCoupon.setApplicableScope("CATEGORY");
        categoryCoupon.setApplicableCategoryIds("[10]");

        when(userCouponMapper.findUnusedByUserIdLimited(eq(3L), eq(100))).thenReturn(List.of(categoryCoupon));
        when(userCouponMapper.findByIdAndUserId(50L, 3L)).thenReturn(categoryCoupon);
        when(userCouponMapper.markUsed(50L, 700L)).thenReturn(1);
        when(couponRepository.incrementUsedCount(5L)).thenReturn(1);

        CouponQuoteResponse quote = service.quote(3L, List.of(eligibleItem, otherItem), productById, 50L, false);
        assertEquals(new BigDecimal("140.00"), quote.getSubtotal());
        // Discount capped at eligibleSubtotal (40.00), not full cart subtotal (140.00)
        assertEquals(new BigDecimal("40.00"), quote.getDiscountAmount());
        assertEquals(new BigDecimal("100.00"), quote.getPayableAmount());

        CouponService.AppliedCoupon applied = service.useCoupon(
                3L, 50L, List.of(eligibleItem, otherItem), productById, new BigDecimal("140.00"), 700L);
        assertEquals(new BigDecimal("40.00"), applied.getDiscountAmount());

        // Product-scoped coupon rejects cart with no matching product
        UserCoupon productCoupon = new UserCoupon();
        productCoupon.setId(51L);
        productCoupon.setCouponId(6L);
        productCoupon.setStatus("UNUSED");
        productCoupon.setCouponStatus("ACTIVE");
        productCoupon.setCouponType("FULL_REDUCTION");
        productCoupon.setThresholdAmount(BigDecimal.ZERO);
        productCoupon.setReductionAmount(new BigDecimal("10.00"));
        productCoupon.setApplicableScope("PRODUCT");
        productCoupon.setApplicableProductIds("[999]");
        when(userCouponMapper.findByIdAndUserId(51L, 3L)).thenReturn(productCoupon);

        IllegalStateException mismatch = assertThrows(IllegalStateException.class,
                () -> service.quote(3L, List.of(eligibleItem, otherItem), productById, 51L, false));
        assertEquals("Coupon is not applicable to selected items", mismatch.getMessage());
    }

    @Test
    void couponNameConstraintAllowsUpTo120Characters() throws NoSuchFieldException {
        javax.validation.constraints.Size sizeAnnotation = Coupon.class
                .getDeclaredField("name")
                .getAnnotation(javax.validation.constraints.Size.class);
        assertEquals(120, sizeAnnotation.max());
    }

    private Coupon activePublicCoupon() {
        Coupon coupon = new Coupon();
        coupon.setId(5L);
        coupon.setName("Retention");
        coupon.setCouponType("FULL_REDUCTION");
        coupon.setScope("PUBLIC");
        coupon.setStatus("ACTIVE");
        coupon.setReductionAmount(new BigDecimal("10.00"));
        coupon.setThresholdAmount(BigDecimal.ZERO);
        coupon.setClaimedQuantity(0);
        return coupon;
    }

    private RuntimeConfigService runtimeConfig() {
        RuntimeConfigService config = mock(RuntimeConfigService.class);
        when(config.getInt(anyString(), anyInt())).thenAnswer(invocation -> invocation.getArgument(1));
        when(config.getInt("admin.coupons.total-quantity-max", 100_000)).thenReturn(100_000);
        return config;
    }
}
