package com.example.shop.service;

import com.example.shop.dto.CouponAdminSummaryResponse;
import com.example.shop.dto.CouponPublicResponse;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.CouponUpsertRequest;
import com.example.shop.dto.GuestCouponQuoteRequest;
import com.example.shop.dto.GuestCouponQuoteResponse;
import com.example.shop.dto.UserCouponResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Category;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Product;
import com.example.shop.entity.UserCoupon;
import com.example.shop.module.coupon.CouponModule;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import lombok.extern.slf4j.Slf4j;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class CouponService implements CouponModule {
    private static final String UNUSED = "UNUSED";
    private static final String FULL_REDUCTION = "FULL_REDUCTION";
    private static final String DISCOUNT = "DISCOUNT";
    private static final String PUBLIC = "PUBLIC";
    private static final String PRIVATE = "PRIVATE";
    private static final String ASSIGNED = "ASSIGNED";
    private static final String APPLICABLE_SCOPE_ALL = "ALL";
    private static final String APPLICABLE_SCOPE_CATEGORY = "CATEGORY";
    private static final String APPLICABLE_SCOPE_PRODUCT = "PRODUCT";
    private static final Set<String> APPLICABLE_SCOPES = Set.of(
            APPLICABLE_SCOPE_ALL, APPLICABLE_SCOPE_CATEGORY, APPLICABLE_SCOPE_PRODUCT);
    private static final Set<String> COUPON_STATUSES = Set.of("ACTIVE", "INACTIVE");
    private static final int HARD_MAX_COUPON_ROWS = 5_000;
    private static final int HARD_MAX_PUBLIC_COUPON_ROWS = 1_000;
    private static final int HARD_MAX_GRANT_USERS = 1_000;
    private static final int DEFAULT_GRANT_TRANSACTION_BATCH_SIZE = 100;
    private static final int HARD_MAX_GRANT_TRANSACTION_BATCH_SIZE = 200;
    private static final int HARD_MAX_TEXT_LENGTH = 4_000;
    private static final int HARD_MAX_TOTAL_QUANTITY = 1_000_000;
    private static final int HARD_MAX_SUMMARY_DAYS = 90;
    private static final int HARD_MAX_LOW_REMAINING = 1_000;
    private static final int INVALID_GRANT_USER_ID_MESSAGE_LIMIT = 20;
    private static final int HARD_MAX_CLAIMS_PER_USER = 100;
    private static final int MAX_APPLICABLE_SCOPE_IDS = 500;
    private static final int MAX_CATEGORY_TREE_DEPTH = 10;

    private final CouponRepository couponRepository;
    private final UserCouponMapper userCouponMapper;
    private final UserMapper userMapper;
    private final PetBirthdayCouponService petBirthdayCouponService;
    private final RuntimeConfigService runtimeConfig;

    @Autowired(required = false)
    private TransactionTemplate transactionTemplate;

    @Autowired(required = false)
    private ProductRepository productRepository;

    @Autowired(required = false)
    private CategoryRepository categoryRepository;

    @Autowired(required = false)
    private ProductVariantService productVariantService;

    public List<Coupon> findAll() {
        int limit = resolveLimit("admin.coupons.search-max-rows", 500, HARD_MAX_COUPON_ROWS);
        return couponRepository.findAll(PageRequest.of(0, limit, Sort.by(Sort.Direction.DESC, "id"))).getContent();
    }

    public Page<Coupon> searchAdminCoupons(String keyword, String status, String scope, int page, int size) {
        int maxSize = resolveLimit("admin.coupons.search-max-rows", 500, HARD_MAX_COUPON_ROWS);
        int safeSize = Math.max(1, Math.min(size <= 0 ? 20 : size, maxSize));
        int safePage = Math.max(0, page);
        String safeKeyword = searchLikeTerm(keyword);
        String safeStatus = normalizeAdminStatusFilter(status);
        String safeScope = normalizeAdminScopeFilter(scope);
        return couponRepository.searchAdminCoupons(
                safeKeyword,
                parseKeywordId(safeKeyword),
                safeStatus,
                safeScope,
                PageRequest.of(safePage, safeSize, Sort.by(Sort.Direction.DESC, "id")));
    }

    public List<Coupon> findPublicActive() {
        int limit = resolveLimit("coupon.public-list-max-rows", 100, HARD_MAX_PUBLIC_COUPON_ROWS);
        return couponRepository.findClaimableByScopeAndStatus(PUBLIC, "ACTIVE", LocalDateTime.now(), PageRequest.of(0, limit));
    }

    public List<CouponPublicResponse> findPublicActiveResponses() {
        return findPublicActiveResponses(null);
    }

    @Override
    public List<CouponPublicResponse> findPublicActiveResponses(Long userId) {
        List<Coupon> coupons = findPublicActive();
        if (coupons == null || coupons.isEmpty()) {
            return List.of();
        }
        Map<Long, Integer> claimedCountByCouponId = new HashMap<>();
        if (userId != null && userId > 0) {
            List<Long> couponIds = coupons.stream()
                    .map(Coupon::getId)
                    .filter(id -> id != null && id > 0)
                    .distinct()
                    .collect(Collectors.toList());
            if (!couponIds.isEmpty()) {
                List<Map<String, Object>> rows = userCouponMapper.countClaimsByCouponIdsAndUserId(couponIds, userId);
                if (rows != null) {
                    for (Map<String, Object> row : rows) {
                        if (row == null) {
                            continue;
                        }
                        Object rawId = row.get("couponId") != null ? row.get("couponId") : row.get("COUPONID");
                        Object rawCount = row.get("claimCount") != null ? row.get("claimCount") : row.get("CLAIMCOUNT");
                        if (rawId instanceof Number && rawCount instanceof Number) {
                            claimedCountByCouponId.put(((Number) rawId).longValue(), ((Number) rawCount).intValue());
                        }
                    }
                }
            }
        }
        List<CouponPublicResponse> responses = new ArrayList<>(coupons.size());
        for (Coupon coupon : coupons) {
            CouponPublicResponse response = CouponPublicResponse.from(coupon);
            if (response != null) {
                response.applyUserClaimCount(claimedCountByCouponId.getOrDefault(coupon.getId(), 0));
                responses.add(response);
            }
        }
        return responses;
    }

    public CouponAdminSummaryResponse adminSummary() {
        return adminSummary(null, null, null);
    }

    public CouponAdminSummaryResponse adminSummary(String keyword, String status, String scope) {
        LocalDateTime now = LocalDateTime.now();
        int expiringSoonDays = resolveLimit("admin.coupons.expiring-soon-days", 7, HARD_MAX_SUMMARY_DAYS);
        int lowRemainingThreshold = resolveLimit("admin.coupons.low-remaining-threshold", 10, HARD_MAX_LOW_REMAINING);
        String safeKeyword = searchLikeTerm(keyword);
        Long keywordId = parseKeywordId(safeKeyword);
        String safeStatus = normalizeAdminStatusFilter(status);
        String safeScope = normalizeAdminScopeFilter(scope);

        CouponAdminSummaryResponse response = new CouponAdminSummaryResponse();
        List<Object[]> metricRows = couponRepository.summarizeAdminMetrics(
                safeKeyword, keywordId, safeStatus, safeScope,
                now, now.plusDays(expiringSoonDays), lowRemainingThreshold);
        Object[] metrics = metricRows == null || metricRows.isEmpty() ? null : metricRows.get(0);
        response.setTotalCoupons(metricValue(metrics, 0));
        response.setActiveCoupons(metricValue(metrics, 1));
        response.setInactiveCoupons(metricValue(metrics, 2));
        response.setPublicActiveCoupons(metricValue(metrics, 3));
        response.setExpiringSoonCoupons(metricValue(metrics, 4));
        response.setLowRemainingCoupons(metricValue(metrics, 5));
        response.setMaxSearchRows(resolveLimit("admin.coupons.search-max-rows", 500, HARD_MAX_COUPON_ROWS));
        response.setMaxGrantUsers(resolveLimit("admin.coupons.grant-max-users", 200, HARD_MAX_GRANT_USERS));
        response.setMaxPublicRows(resolveLimit("coupon.public-list-max-rows", 100, HARD_MAX_PUBLIC_COUPON_ROWS));
        response.setWalletMaxRows(resolveLimit("coupon.wallet-max-rows", 300, HARD_MAX_COUPON_ROWS));
        response.setAvailableMaxRows(resolveLimit("coupon.available-max-rows", 100, HARD_MAX_PUBLIC_COUPON_ROWS));
        response.setNameMaxChars(resolveLimit("admin.coupons.name-max-chars", 120, HARD_MAX_TEXT_LENGTH));
        response.setDescriptionMaxChars(resolveLimit("admin.coupons.description-max-chars", 1000, HARD_MAX_TEXT_LENGTH));
        response.setTotalQuantityMax(resolveLimit("admin.coupons.total-quantity-max", 100_000, HARD_MAX_TOTAL_QUANTITY));
        response.setExpiringSoonDays(expiringSoonDays);
        response.setLowRemainingThreshold(lowRemainingThreshold);
        response.setCheckedAt(now.toString());
        return response;
    }

    private long metricValue(Object[] metrics, int index) {
        if (metrics == null || index < 0 || index >= metrics.length || !(metrics[index] instanceof Number)) {
            return 0L;
        }
        return ((Number) metrics[index]).longValue();
    }

    public List<UserCoupon> findUserCoupons(Long userId) {
        requirePositiveId(userId, "User");
        int limit = resolveLimit("coupon.wallet-max-rows", 300, HARD_MAX_COUPON_ROWS);
        return userCouponMapper.findByUserIdLimited(userId, limit);
    }

    public List<UserCouponResponse> findUserCouponResponses(Long userId) {
        List<UserCoupon> coupons = findUserCoupons(userId);
        if (coupons == null || coupons.isEmpty()) {
            return List.of();
        }
        List<UserCouponResponse> responses = new ArrayList<>(coupons.size());
        for (UserCoupon coupon : coupons) {
            responses.add(UserCouponResponse.from(coupon));
        }
        return responses;
    }

    public List<UserCoupon> findAvailableUserCoupons(Long userId) {
        requirePositiveId(userId, "User");
        int limit = resolveLimit("coupon.available-max-rows", 100, HARD_MAX_PUBLIC_COUPON_ROWS);
        List<UserCoupon> coupons = userCouponMapper.findUnusedByUserIdLimited(userId, limit);
        return coupons == null ? List.of() : coupons;
    }

    public List<UserCouponResponse> findAvailableUserCouponResponses(Long userId) {
        List<UserCoupon> coupons = findAvailableUserCoupons(userId);
        if (coupons == null || coupons.isEmpty()) {
            return List.of();
        }
        List<UserCouponResponse> responses = new ArrayList<>(coupons.size());
        for (UserCoupon coupon : coupons) {
            responses.add(UserCouponResponse.from(coupon));
        }
        return responses;
    }

    @Transactional(rollbackFor = Exception.class)
    public Coupon save(CouponUpsertRequest request, Long id) {
        if (request == null) {
            throw new IllegalArgumentException("Coupon payload is required");
        }
        Coupon coupon = id == null ? new Coupon() : couponRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Coupon not found"));
        coupon.setName(normalizeText(request.getName(), "Coupon name", resolveLimit("admin.coupons.name-max-chars", 120, HARD_MAX_TEXT_LENGTH)));
        String normalizedCode = normalizeCouponCode(request.getCode());
        if (normalizedCode != null) {
            boolean duplicate = id == null
                    ? couponRepository.existsByCodeIgnoreCase(normalizedCode)
                    : couponRepository.existsByCodeIgnoreCaseAndIdNot(normalizedCode, id);
            if (duplicate) {
                throw new IllegalArgumentException("Coupon code already exists");
            }
        }
        coupon.setCode(normalizedCode);
        String couponType = normalizeType(request.getCouponType());
        coupon.setCouponType(couponType);
        coupon.setScope(normalizeScope(request.getScope()));
        coupon.setStatus(normalizeStatus(request.getStatus()));
        coupon.setThresholdAmount(nonNegativeMoney(request.getThresholdAmount(), "Threshold amount"));
        if (FULL_REDUCTION.equals(couponType)) {
            coupon.setReductionAmount(nonNegativeMoney(request.getReductionAmount(), "Reduction amount"));
            coupon.setDiscountPercent(null);
            coupon.setMaxDiscountAmount(null);
        } else {
            coupon.setReductionAmount(BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));
            coupon.setDiscountPercent(request.getDiscountPercent());
            coupon.setMaxDiscountAmount(nonNegativeNullableMoney(request.getMaxDiscountAmount(), "Max discount amount"));
        }
        coupon.setTotalQuantity(normalizeTotalQuantity(request.getTotalQuantity()));
        coupon.setStartAt(request.getStartAt());
        coupon.setEndAt(request.getEndAt());
        coupon.setDescription(normalizeOptionalText(request.getDescription(), resolveLimit("admin.coupons.description-max-chars", 1000, HARD_MAX_TEXT_LENGTH)));
        String applicableScope = normalizeApplicableScope(request.getApplicableScope());
        coupon.setApplicableScope(applicableScope);
        if (APPLICABLE_SCOPE_CATEGORY.equals(applicableScope)) {
            List<Long> categoryIds = normalizeApplicableIds(request.getApplicableCategoryIds(), "Applicable categories");
            coupon.setApplicableCategoryIds(Coupon.formatIdList(categoryIds));
            coupon.setApplicableProductIds(null);
        } else if (APPLICABLE_SCOPE_PRODUCT.equals(applicableScope)) {
            List<Long> productIds = normalizeApplicableIds(request.getApplicableProductIds(), "Applicable products");
            coupon.setApplicableProductIds(Coupon.formatIdList(productIds));
            coupon.setApplicableCategoryIds(null);
        } else {
            coupon.setApplicableCategoryIds(null);
            coupon.setApplicableProductIds(null);
        }
        coupon.setMaxClaimsPerUser(normalizeMaxClaimsPerUser(request.getMaxClaimsPerUser()));
        validateCoupon(coupon);
        LocalDateTime now = LocalDateTime.now();
        if (coupon.getCreatedAt() == null) {
            coupon.setCreatedAt(now);
        }
        coupon.setUpdatedAt(now);
        if (coupon.getClaimedQuantity() == null) {
            coupon.setClaimedQuantity(0);
        }
        if (coupon.getUsedCount() == null) {
            coupon.setUsedCount(0);
        }
        return couponRepository.save(coupon);
    }

    @Transactional(rollbackFor = Exception.class)
    public Coupon updateStatus(Long id, String status) {
        requirePositiveId(id, "Coupon");
        if (status == null || status.isBlank()) {
            throw new IllegalArgumentException("status is required");
        }
        String normalizedStatus = normalizeStatus(status);
        Coupon coupon = couponRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon not found"));
        coupon.setStatus(normalizedStatus);
        coupon.setUpdatedAt(LocalDateTime.now());
        return couponRepository.save(coupon);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> batchUpdateStatus(List<Long> ids, String status) {
        if (ids == null || ids.isEmpty()) {
            throw new IllegalArgumentException("ids must not be empty");
        }
        if (status == null || status.isBlank()) {
            throw new IllegalArgumentException("status is required");
        }
        String normalizedStatus = normalizeStatus(status);
        Set<Long> dedupedIds = new LinkedHashSet<>(ids.size());
        for (Long id : ids) {
            if (id == null || id <= 0) {
                throw new IllegalArgumentException("ids must contain positive numbers");
            }
            dedupedIds.add(id);
        }
        if (dedupedIds.size() > 200) {
            throw new IllegalArgumentException("At most 200 coupons can be updated at once");
        }
        List<Long> requestedIds = new ArrayList<>(dedupedIds);
        List<Coupon> found = couponRepository.findAllById(requestedIds);
        Set<Long> foundIds = new LinkedHashSet<>();
        LocalDateTime now = LocalDateTime.now();
        if (found != null && !found.isEmpty()) {
            for (Coupon coupon : found) {
                if (coupon == null || coupon.getId() == null) {
                    continue;
                }
                coupon.setStatus(normalizedStatus);
                coupon.setUpdatedAt(now);
                foundIds.add(coupon.getId());
            }
            couponRepository.saveAll(found);
        }
        List<Long> missingIds = new ArrayList<>();
        for (Long id : requestedIds) {
            if (!foundIds.contains(id)) {
                missingIds.add(id);
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("requested", requestedIds.size());
        result.put("updated", foundIds.size());
        result.put("missingIds", missingIds);
        result.put("status", normalizedStatus);
        return result;
    }

    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        requirePositiveId(id, "Coupon");
        if (!couponRepository.existsById(id)) {
            throw new IllegalArgumentException("Coupon not found");
        }
        if (userCouponMapper.countUsedByCouponId(id) > 0) {
            throw new IllegalStateException("Cannot delete coupon that has been used in orders");
        }
        petBirthdayCouponService.deleteBirthdayCouponRecords(id);
        couponRepository.deleteById(id);
    }

    @Transactional(rollbackFor = Exception.class)
    public UserCoupon claim(Long couponId, Long userId) {
        requirePositiveId(couponId, "Coupon");
        requirePositiveId(userId, "User");
        Coupon coupon = couponRepository.findByIdForUpdate(couponId)
                .orElseThrow(() -> new IllegalArgumentException("Coupon not found"));
        if (!PUBLIC.equals(coupon.getScope())) {
            throw new IllegalStateException("Coupon is not available for public claim");
        }
        ensureClaimable(coupon);
        int maxClaims = effectiveMaxClaimsPerUser(coupon);
        int existingCount = userCouponMapper.countByCouponIdAndUserId(couponId, userId);
        if (existingCount >= maxClaims) {
            if (maxClaims <= 1) {
                UserCoupon existing = userCouponMapper.findByCouponIdAndUserId(couponId, userId);
                if (existing != null) {
                    return existing;
                }
            }
            throw new IllegalStateException("Coupon claim limit reached");
        }
        if (couponRepository.incrementClaimedQuantity(couponId) == 0) {
            throw new IllegalStateException("Coupon is out of stock");
        }
        UserCoupon userCoupon = new UserCoupon();
        userCoupon.setUserId(userId);
        userCoupon.setCouponId(couponId);
        userCoupon.setStatus(UNUSED);
        userCoupon.setClaimedAt(LocalDateTime.now());
        try {
            userCouponMapper.insert(userCoupon);
        } catch (DuplicateKeyException e) {
            couponRepository.decrementClaimedQuantity(couponId, 1);
            return userCouponMapper.findByCouponIdAndUserId(couponId, userId);
        }
        return userCouponMapper.findById(userCoupon.getId());
    }

    @Transactional(rollbackFor = Exception.class)
    public UserCoupon redeemByCode(String rawCode, Long userId) {
        return redeemByCodeInternal(rawCode, userId, false);
    }

    private UserCoupon redeemByCodeInternal(String rawCode, Long userId, boolean publicOnly) {
        requirePositiveId(userId, "User");
        String code = rawCode == null ? "" : rawCode.trim().toUpperCase(Locale.ROOT);
        if (code.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Coupon code is required");
        }
        if (code.length() > 64) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Coupon code is too long");
        }
        Coupon found = couponRepository.findByCodeIgnoreCase(code)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found"));
        if (!isAllowedCodeScope(found.getScope(), publicOnly)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found");
        }
        Coupon coupon = couponRepository.findByIdForUpdate(found.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found"));
        if (!isAllowedCodeScope(coupon.getScope(), publicOnly)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found");
        }
        if (!"ACTIVE".equals(coupon.getStatus())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Coupon is inactive");
        }
        LocalDateTime now = LocalDateTime.now();
        if (coupon.getStartAt() != null && now.isBefore(coupon.getStartAt())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Coupon is not active yet");
        }
        if (coupon.getEndAt() != null && now.isAfter(coupon.getEndAt())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Coupon has expired");
        }
        int maxClaims = effectiveMaxClaimsPerUser(coupon);
        int claimedCount = userCouponMapper.countByCouponIdAndUserId(coupon.getId(), userId);
        if (claimedCount >= maxClaims) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    maxClaims <= 1 ? "Coupon has already been claimed" : "Coupon claim limit reached");
        }
        if (coupon.getTotalQuantity() != null
                && (coupon.getTotalQuantity() <= 0 || Math.max(0, coupon.getClaimedQuantity() == null ? 0 : coupon.getClaimedQuantity()) >= coupon.getTotalQuantity())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Coupon is out of stock");
        }
        if (couponRepository.incrementClaimedQuantity(coupon.getId()) == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Coupon is out of stock");
        }
        UserCoupon userCoupon = new UserCoupon();
        userCoupon.setUserId(userId);
        userCoupon.setCouponId(coupon.getId());
        userCoupon.setStatus(UNUSED);
        userCoupon.setClaimedAt(now);
        try {
            userCouponMapper.insert(userCoupon);
        } catch (DuplicateKeyException e) {
            couponRepository.decrementClaimedQuantity(coupon.getId(), 1);
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Coupon has already been claimed");
        }
        UserCoupon loaded = userCoupon.getId() == null ? null : userCouponMapper.findById(userCoupon.getId());
        if (loaded != null) {
            return loaded;
        }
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
        userCoupon.setApplicableCategoryIds(coupon.getApplicableCategoryIds());
        userCoupon.setApplicableProductIds(coupon.getApplicableProductIds());
        userCoupon.setMaxClaimsPerUser(coupon.getMaxClaimsPerUser());
        return userCoupon;
    }

    @Transactional(rollbackFor = Exception.class)
    public UserCoupon resolveOrRedeemCodeForCheckout(String rawCode, Long userId) {
        return resolveOrRedeemCodeForCheckout(rawCode, userId, false);
    }

    @Transactional(rollbackFor = Exception.class)
    public UserCoupon resolveOrRedeemPublicCodeForGuestCheckout(String rawCode, Long userId) {
        return resolveOrRedeemCodeForCheckout(rawCode, userId, true);
    }

    @Transactional(rollbackFor = Exception.class)
    public UserCoupon resolveOrRedeemCodeForCheckout(String rawCode, Long userId, boolean publicOnly) {
        requirePositiveId(userId, "User");
        String code = rawCode == null ? "" : rawCode.trim().toUpperCase(Locale.ROOT);
        if (code.isEmpty()) {
            throw new IllegalArgumentException("Coupon code is required");
        }
        if (code.length() > 64) {
            throw new IllegalArgumentException("Coupon code is too long");
        }
        Coupon coupon = couponRepository.findByCodeIgnoreCase(code)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found"));
        if (!isAllowedCodeScope(coupon.getScope(), publicOnly)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found");
        }
        UserCoupon unused = userCouponMapper.findUnusedByCouponIdAndUserId(coupon.getId(), userId);
        if (unused != null) {
            return unused;
        }
        int maxClaims = effectiveMaxClaimsPerUser(coupon);
        int claimedCount = userCouponMapper.countByCouponIdAndUserId(coupon.getId(), userId);
        if (claimedCount >= maxClaims) {
            throw new IllegalStateException("Coupon code has already been used");
        }
        UserCoupon existing = userCouponMapper.findByCouponIdAndUserId(coupon.getId(), userId);
        if (existing != null) {
            if (UNUSED.equals(existing.getStatus())) {
                return existing;
            }
            if (maxClaims <= 1) {
                throw new IllegalStateException("Coupon code has already been used");
            }
        }
        try {
            return redeemByCodeInternal(code, userId, publicOnly);
        } catch (ResponseStatusException e) {
            if (e.getStatus() == HttpStatus.NOT_FOUND) {
                throw e;
            }
            String message = e.getReason() != null ? e.getReason() : "Coupon code is unavailable";
            if (e.getStatus() == HttpStatus.BAD_REQUEST) {
                throw new IllegalArgumentException(message, e);
            }
            throw new IllegalStateException(message, e);
        }
    }

    private String normalizeCouponCode(String rawCode) {
        if (rawCode == null) {
            return null;
        }
        String normalized = rawCode.trim().toUpperCase(Locale.ROOT);
        if (normalized.isEmpty()) {
            return null;
        }
        if (normalized.length() > 64) {
            throw new IllegalArgumentException("Coupon code must be 64 characters or fewer");
        }
        if (!normalized.matches("^[A-Z0-9_-]+$")) {
            throw new IllegalArgumentException("Coupon code may only contain letters, numbers, hyphens, and underscores");
        }
        return normalized;
    }

    public int grant(Long couponId, List<Long> userIds) {
        requirePositiveId(couponId, "Coupon");
        List<Long> normalizedUserIds = normalizeGrantUserIds(userIds);
        Coupon coupon = couponRepository.findById(couponId)
                .orElseThrow(() -> new IllegalArgumentException("Coupon not found"));
        ensureClaimable(coupon);
        validateGrantRecipientsExist(normalizedUserIds);
        int batchSize = grantTransactionBatchSize();
        int granted = 0;
        for (int start = 0; start < normalizedUserIds.size(); start += batchSize) {
            List<Long> batch = normalizedUserIds.subList(start, Math.min(start + batchSize, normalizedUserIds.size()));
            GrantBatchResult result = executeGrantBatchInTransaction(couponId, batch);
            granted += result.granted;
            if (result.soldOut) {
                break;
            }
        }
        return granted;
    }

    private GrantBatchResult executeGrantBatchInTransaction(Long couponId, List<Long> userIds) {
        if (transactionTemplate == null) {
            return grantBatch(couponId, userIds);
        }
        GrantBatchResult result = transactionTemplate.execute(status -> grantBatch(couponId, userIds));
        return result == null ? new GrantBatchResult(0, false) : result;
    }

    private GrantBatchResult grantBatch(Long couponId, List<Long> userIds) {
        Coupon lockedCoupon = couponRepository.findByIdForUpdate(couponId)
                .orElseThrow(() -> new IllegalArgumentException("Coupon not found"));
        ensureClaimable(lockedCoupon);
        int granted = 0;
        List<Long> existingUserIds = userCouponMapper.findUserIdsByCouponIdAndUserIdIn(couponId, userIds);
        Set<Long> existingUserIdSet = existingUserIds == null
                ? new LinkedHashSet<>()
                : new LinkedHashSet<>(existingUserIds);
        for (Long userId : userIds) {
            if (existingUserIdSet.contains(userId)) {
                continue;
            }
            if (couponRepository.incrementClaimedQuantity(couponId) == 0) {
                return new GrantBatchResult(granted, true);
            }
            UserCoupon userCoupon = new UserCoupon();
            userCoupon.setUserId(userId);
            userCoupon.setCouponId(couponId);
            userCoupon.setStatus(UNUSED);
            userCoupon.setClaimedAt(LocalDateTime.now());
            try {
                userCouponMapper.insert(userCoupon);
                existingUserIdSet.add(userId);
                granted++;
            } catch (DuplicateKeyException e) {
                couponRepository.decrementClaimedQuantity(couponId, 1);
            }
        }
        return new GrantBatchResult(granted, false);
    }

    public CouponQuoteResponse quote(Long userId, List<CartItem> cartItems, Long userCouponId) {
        requirePositiveId(userId, "User");
        List<UserCoupon> available = findAvailableUserCoupons(userId).stream()
                .collect(Collectors.toCollection(ArrayList::new));
        return quoteWithAvailable(userId, cartItems, null, userCouponId, true, available);
    }

    public CouponQuoteResponse quote(Long userId, List<CartItem> cartItems, Long userCouponId, boolean autoSelectCoupon) {
        requirePositiveId(userId, "User");
        List<UserCoupon> available = findAvailableUserCoupons(userId).stream()
                .collect(Collectors.toCollection(ArrayList::new));
        return quoteWithAvailable(userId, cartItems, null, userCouponId, autoSelectCoupon, available);
    }

    public CouponQuoteResponse quote(Long userId,
                                     List<CartItem> cartItems,
                                     Map<Long, Product> productById,
                                     Long userCouponId,
                                     boolean autoSelectCoupon) {
        requirePositiveId(userId, "User");
        List<UserCoupon> available = findAvailableUserCoupons(userId).stream()
                .collect(Collectors.toCollection(ArrayList::new));
        return quoteWithAvailable(userId, cartItems, productById, userCouponId, autoSelectCoupon, available);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public CouponQuoteResponse quoteByCode(Long userId,
                                           List<CartItem> cartItems,
                                           Map<Long, Product> productById,
                                           String couponCode) {
        requirePositiveId(userId, "User");
        String code = couponCode == null ? "" : couponCode.trim().toUpperCase(Locale.ROOT);
        if (code.isEmpty()) {
            throw new IllegalArgumentException("Coupon code is required");
        }
        if (code.length() > 64) {
            throw new IllegalArgumentException("Coupon code is too long");
        }
        Coupon coupon = couponRepository.findByCodeIgnoreCase(code)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found"));
        if (!isAllowedCodeScope(coupon.getScope(), false)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon code not found");
        }
        UserCoupon existingUnused = userCouponMapper.findUnusedByCouponIdAndUserId(coupon.getId(), userId);
        if (existingUnused == null) {
            int maxClaims = effectiveMaxClaimsPerUser(coupon);
            int claimedCount = userCouponMapper.countByCouponIdAndUserId(coupon.getId(), userId);
            if (claimedCount >= maxClaims) {
                throw new IllegalStateException("Coupon code has already been used");
            }
            ensureClaimable(coupon);
        }
        List<UserCoupon> available = findAvailableUserCoupons(userId).stream()
                .collect(Collectors.toCollection(ArrayList::new));
        UserCoupon quoteCandidate = existingUnused != null ? existingUnused : toTransientUserCoupon(coupon);
        List<CartItem> safeItems = cartItems == null ? List.of() : cartItems;
        BigDecimal subtotal = BigDecimal.ZERO;
        for (CartItem item : safeItems) {
            subtotal = subtotal.add(calculateLineAmount(item));
        }
        BigDecimal quoteSubtotal = subtotal.setScale(2, RoundingMode.HALF_UP);
        boolean needsCategoryResolution = requiresCategoryResolution(available, quoteCandidate);
        Map<Long, Product> resolvedProducts = needsCategoryResolution
                ? resolveProductsForItems(safeItems, productById)
                : (productById == null ? Map.of() : productById);
        Map<String, Set<Long>> expandedCategoryCache = new HashMap<>();

        available.sort(Comparator
                .comparing((UserCoupon userCoupon) -> calculateDiscountForItems(
                        userCoupon, safeItems, resolvedProducts, quoteSubtotal, expandedCategoryCache)).reversed()
                .thenComparing(UserCoupon::getEndAt, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(UserCoupon::getId, Comparator.nullsLast(Comparator.reverseOrder())));

        BigDecimal eligibleSubtotal = calculateEligibleSubtotal(
                quoteCandidate, safeItems, resolvedProducts, quoteSubtotal, expandedCategoryCache);
        validateUsableForEligibleSubtotal(quoteCandidate, eligibleSubtotal);
        BigDecimal discount = calculateDiscount(quoteCandidate, eligibleSubtotal);
        List<UserCouponResponse> availableResponses = new ArrayList<>(available.size());
        for (UserCoupon item : available) {
            availableResponses.add(UserCouponResponse.from(item));
        }
        CouponQuoteResponse response = new CouponQuoteResponse(
                quoteSubtotal,
                discount,
                quoteSubtotal.subtract(discount).max(BigDecimal.ZERO),
                existingUnused != null ? existingUnused.getId() : null,
                availableResponses);
        response.setAppliedCouponCode(coupon.getCode());
        response.setAppliedCouponName(coupon.getName());
        return response;
    }

    private CouponQuoteResponse quoteWithAvailable(Long userId,
                                                   List<CartItem> cartItems,
                                                   Map<Long, Product> productById,
                                                   Long userCouponId,
                                                   boolean autoSelectCoupon,
                                                   List<UserCoupon> available) {
        List<CartItem> safeItems = cartItems == null ? List.of() : cartItems;
        BigDecimal subtotal = BigDecimal.ZERO;
        for (CartItem item : safeItems) {
            subtotal = subtotal.add(calculateLineAmount(item));
        }
        BigDecimal quoteSubtotal = subtotal.setScale(2, RoundingMode.HALF_UP);

        UserCoupon selected = userCouponId == null ? null : userCouponMapper.findByIdAndUserId(userCouponId, userId);
        boolean needsCategoryResolution = requiresCategoryResolution(available, selected);
        Map<Long, Product> resolvedProducts = needsCategoryResolution
                ? resolveProductsForItems(safeItems, productById)
                : (productById == null ? Map.of() : productById);
        Map<String, Set<Long>> expandedCategoryCache = new HashMap<>();

        available.sort(Comparator
                .comparing((UserCoupon userCoupon) -> calculateDiscountForItems(
                        userCoupon, safeItems, resolvedProducts, quoteSubtotal, expandedCategoryCache)).reversed()
                .thenComparing(UserCoupon::getEndAt, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(UserCoupon::getId, Comparator.nullsLast(Comparator.reverseOrder())));
        BigDecimal discount = BigDecimal.ZERO;
        Long selectedUserCouponId = userCouponId;
        if (userCouponId != null) {
            BigDecimal eligibleSubtotal = calculateEligibleSubtotal(
                    selected, safeItems, resolvedProducts, quoteSubtotal, expandedCategoryCache);
            validateUsableForEligibleSubtotal(selected, eligibleSubtotal);
            discount = calculateDiscount(selected, eligibleSubtotal);
        } else if (autoSelectCoupon && !available.isEmpty()) {
            UserCoupon bestCoupon = null;
            BigDecimal bestDiscount = BigDecimal.ZERO;
            for (UserCoupon candidate : available) {
                BigDecimal candidateDiscount = calculateDiscountForItems(
                        candidate, safeItems, resolvedProducts, quoteSubtotal, expandedCategoryCache);
                if (candidateDiscount.compareTo(BigDecimal.ZERO) > 0) {
                    bestCoupon = candidate;
                    bestDiscount = candidateDiscount;
                    break;
                }
            }
            if (bestCoupon != null) {
                selectedUserCouponId = bestCoupon.getId();
                discount = bestDiscount;
            }
        }
        List<UserCouponResponse> availableResponses = new ArrayList<>(available.size());
        for (UserCoupon coupon : available) {
            availableResponses.add(UserCouponResponse.from(coupon));
        }
        return new CouponQuoteResponse(quoteSubtotal, discount, quoteSubtotal.subtract(discount).max(BigDecimal.ZERO), selectedUserCouponId, availableResponses);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public GuestCouponQuoteResponse quoteGuestPromoCode(GuestCouponQuoteRequest request) {
        BigDecimal zero = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        if (request == null || request.getCode() == null || request.getCode().isBlank()) {
            BigDecimal baseSubtotal = resolveGuestQuoteSubtotal(request, Map.of());
            return new GuestCouponQuoteResponse(
                    false, "", null, baseSubtotal, zero, baseSubtotal,
                    "Promo code is required", GuestCouponQuoteResponse.REASON_CODE_REQUIRED);
        }
        String normalizedCode = request.getCode().trim().toUpperCase(Locale.ROOT);
        Map<Long, Product> resolvedProducts = loadProductsForGuestQuote(request.getItems());
        List<CartItem> cartItems = buildGuestQuoteCartItems(request.getItems(), resolvedProducts);
        BigDecimal subtotal = !cartItems.isEmpty()
                ? cartItems.stream()
                        .map(this::calculateLineAmount)
                        .reduce(BigDecimal.ZERO, BigDecimal::add)
                        .setScale(2, RoundingMode.HALF_UP)
                : resolveGuestQuoteSubtotal(request, resolvedProducts);

        if (normalizedCode.length() > 64) {
            return new GuestCouponQuoteResponse(
                    false, normalizedCode, null, subtotal, zero, subtotal,
                    "Promo code is invalid", GuestCouponQuoteResponse.REASON_INVALID_CODE);
        }

        Coupon coupon = couponRepository.findByCodeIgnoreCase(normalizedCode).orElse(null);
        // Never leak PRIVATE/ASSIGNED codes to unauthenticated guests.
        if (coupon == null || !PUBLIC.equalsIgnoreCase(coupon.getScope())) {
            return new GuestCouponQuoteResponse(
                    false, normalizedCode, null, subtotal, zero, subtotal,
                    "Promo code is not valid for guest checkout", GuestCouponQuoteResponse.REASON_COUPON_NOT_FOUND);
        }
        if (!"ACTIVE".equals(coupon.getStatus())) {
            return new GuestCouponQuoteResponse(
                    false, coupon.getCode(), null, subtotal, zero, subtotal,
                    "Promo code is inactive", GuestCouponQuoteResponse.REASON_COUPON_INACTIVE);
        }
        LocalDateTime now = LocalDateTime.now();
        if (coupon.getStartAt() != null && now.isBefore(coupon.getStartAt())) {
            return new GuestCouponQuoteResponse(
                    false, coupon.getCode(), null, subtotal, zero, subtotal,
                    "Promo code is not active yet", GuestCouponQuoteResponse.REASON_COUPON_NOT_STARTED);
        }
        if (coupon.getEndAt() != null && now.isAfter(coupon.getEndAt())) {
            return new GuestCouponQuoteResponse(
                    false, coupon.getCode(), null, subtotal, zero, subtotal,
                    "Promo code has expired", GuestCouponQuoteResponse.REASON_COUPON_EXPIRED);
        }
        int claimed = coupon.getClaimedQuantity() == null ? 0 : Math.max(0, coupon.getClaimedQuantity());
        if (coupon.getTotalQuantity() != null && (coupon.getTotalQuantity() <= 0 || claimed >= coupon.getTotalQuantity())) {
            return new GuestCouponQuoteResponse(
                    false, coupon.getCode(), null, subtotal, zero, subtotal,
                    "Promo code is out of stock", GuestCouponQuoteResponse.REASON_COUPON_OUT_OF_STOCK);
        }
        if (subtotal.compareTo(BigDecimal.ZERO) <= 0) {
            return new GuestCouponQuoteResponse(
                    false, coupon.getCode(), coupon.getName(), subtotal, zero, subtotal,
                    "Cart subtotal must be greater than zero", GuestCouponQuoteResponse.REASON_EMPTY_CART);
        }

        UserCoupon couponView = toTransientUserCoupon(coupon);
        BigDecimal eligibleSubtotal = calculateEligibleSubtotal(
                couponView, cartItems, resolvedProducts, subtotal, new HashMap<>());
        String applicableScope = normalizeApplicableScopeOrAll(coupon.getApplicableScope());
        if (!APPLICABLE_SCOPE_ALL.equals(applicableScope) && eligibleSubtotal.compareTo(BigDecimal.ZERO) <= 0) {
            return new GuestCouponQuoteResponse(
                    false, coupon.getCode(), coupon.getName(), subtotal, zero, subtotal,
                    "Promo code is not applicable to selected items", GuestCouponQuoteResponse.REASON_SCOPE_NOT_APPLICABLE);
        }
        BigDecimal minSpend = defaultMoney(coupon.getThresholdAmount());
        if (eligibleSubtotal.compareTo(minSpend) < 0) {
            return new GuestCouponQuoteResponse(
                    false, coupon.getCode(), coupon.getName(), subtotal, zero, subtotal,
                    "Order amount does not meet minimum spend of " + minSpend.toPlainString(),
                    GuestCouponQuoteResponse.REASON_MIN_SPEND_NOT_MET);
        }
        BigDecimal discount = calculateDiscount(couponView, eligibleSubtotal);
        if (discount.compareTo(BigDecimal.ZERO) <= 0) {
            return new GuestCouponQuoteResponse(
                    false, coupon.getCode(), coupon.getName(), subtotal, zero, subtotal,
                    "Promo code cannot be applied to this order", GuestCouponQuoteResponse.REASON_COUPON_NOT_APPLICABLE);
        }
        BigDecimal finalAmount = subtotal.subtract(discount).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
        return new GuestCouponQuoteResponse(
                true, coupon.getCode(), coupon.getName(), subtotal, discount, finalAmount, null, null);
    }

    private Map<Long, Product> loadProductsForGuestQuote(List<GuestCouponQuoteRequest.GuestQuoteItem> items) {
        Map<Long, Product> resolved = new LinkedHashMap<>();
        if (items == null || items.isEmpty() || productRepository == null) {
            return resolved;
        }
        Set<Long> productIds = new LinkedHashSet<>();
        for (GuestCouponQuoteRequest.GuestQuoteItem item : items) {
            if (item != null && item.getProductId() != null && item.getProductId() > 0) {
                productIds.add(item.getProductId());
            }
        }
        if (productIds.isEmpty()) {
            return resolved;
        }
        for (Product product : productRepository.findAllById(productIds)) {
            if (product != null && product.getId() != null) {
                resolved.put(product.getId(), product);
            }
        }
        return resolved;
    }

    private List<CartItem> buildGuestQuoteCartItems(List<GuestCouponQuoteRequest.GuestQuoteItem> items,
                                                    Map<Long, Product> productsById) {
        if (items == null || items.isEmpty()) {
            return List.of();
        }
        List<CartItem> cartItems = new ArrayList<>(items.size());
        for (GuestCouponQuoteRequest.GuestQuoteItem item : items) {
            if (item == null || item.getProductId() == null || item.getQuantity() == null || item.getQuantity() <= 0) {
                continue;
            }
            Product product = productsById.get(item.getProductId());
            BigDecimal resolvedPrice = null;
            if (product != null) {
                if (productVariantService != null && item.getSelectedSpecs() != null && !item.getSelectedSpecs().isBlank()) {
                    try {
                        resolvedPrice = productVariantService.resolvePrice(product, item.getSelectedSpecs());
                    } catch (RuntimeException ex) {
                        log.debug("Falling back to product base price for guest promo quote: productId={}", item.getProductId());
                    }
                }
                if (resolvedPrice == null) {
                    resolvedPrice = product.getEffectivePrice() != null ? product.getEffectivePrice() : product.getPrice();
                }
            }
            if (resolvedPrice == null) {
                resolvedPrice = item.getUnitPrice();
            }
            if (resolvedPrice == null || resolvedPrice.compareTo(BigDecimal.ZERO) < 0) {
                resolvedPrice = BigDecimal.ZERO;
            }
            CartItem cartItem = new CartItem();
            cartItem.setProductId(item.getProductId());
            cartItem.setQuantity(item.getQuantity());
            cartItem.setPrice(resolvedPrice.setScale(2, RoundingMode.HALF_UP));
            cartItem.setSelectedSpecs(item.getSelectedSpecs());
            cartItems.add(cartItem);
        }
        return cartItems;
    }

    private BigDecimal resolveGuestQuoteSubtotal(GuestCouponQuoteRequest request, Map<Long, Product> productsById) {
        if (request == null || request.getSubtotal() == null || request.getSubtotal().compareTo(BigDecimal.ZERO) < 0) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return request.getSubtotal().setScale(2, RoundingMode.HALF_UP);
    }

    private UserCoupon toTransientUserCoupon(Coupon coupon) {
        UserCoupon view = new UserCoupon();
        view.setCouponId(coupon.getId());
        view.setCouponName(coupon.getName());
        view.setCode(coupon.getCode());
        view.setCouponType(coupon.getCouponType());
        view.setCouponScope(coupon.getScope());
        view.setCouponStatus(coupon.getStatus());
        view.setStatus(UNUSED);
        view.setThresholdAmount(coupon.getThresholdAmount());
        view.setReductionAmount(coupon.getReductionAmount());
        view.setDiscountPercent(coupon.getDiscountPercent());
        view.setMaxDiscountAmount(coupon.getMaxDiscountAmount());
        view.setStartAt(coupon.getStartAt());
        view.setEndAt(coupon.getEndAt());
        view.setApplicableScope(coupon.getApplicableScope());
        view.setApplicableCategoryIds(coupon.getApplicableCategoryIds());
        view.setApplicableProductIds(coupon.getApplicableProductIds());
        return view;
    }

    @Transactional(rollbackFor = Exception.class)
    public AppliedCoupon useCoupon(Long userId, Long userCouponId, BigDecimal subtotal, Long orderId) {
        if (userCouponId == null) {
            return new AppliedCoupon(null, null, null, BigDecimal.ZERO);
        }
        UserCoupon userCoupon = userCouponMapper.findByIdAndUserId(userCouponId, userId);
        validateUsable(userCoupon, subtotal);
        BigDecimal discount = calculateDiscount(userCoupon, subtotal);
        if (discount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalStateException("Coupon cannot be used for this order");
        }
        if (userCouponMapper.markUsed(userCouponId, orderId) == 0) {
            throw new IllegalStateException("Coupon has already been used");
        }
        if (couponRepository.incrementUsedCount(userCoupon.getCouponId()) == 0) {
            throw new IllegalStateException("Coupon usage counter is unavailable");
        }
        return new AppliedCoupon(userCoupon.getId(), userCoupon.getCouponId(), userCoupon.getCouponName(), discount);
    }

    @Transactional(rollbackFor = Exception.class)
    public AppliedCoupon useCoupon(Long userId,
                                   Long userCouponId,
                                   List<CartItem> items,
                                   Map<Long, Product> productById,
                                   BigDecimal subtotal,
                                   Long orderId) {
        if (userCouponId == null) {
            return new AppliedCoupon(null, null, null, BigDecimal.ZERO);
        }
        UserCoupon userCoupon = userCouponMapper.findByIdAndUserId(userCouponId, userId);
        List<CartItem> safeItems = items == null ? List.of() : items;
        BigDecimal fullSubtotal = defaultMoney(subtotal);
        Map<Long, Product> resolvedProducts = isCategoryScoped(userCoupon)
                ? resolveProductsForItems(safeItems, productById)
                : (productById == null ? Map.of() : productById);
        BigDecimal eligibleSubtotal = calculateEligibleSubtotal(
                userCoupon, safeItems, resolvedProducts, fullSubtotal, new HashMap<>());
        validateUsableForEligibleSubtotal(userCoupon, eligibleSubtotal);
        BigDecimal discount = calculateDiscount(userCoupon, eligibleSubtotal);
        if (discount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalStateException("Coupon cannot be used for this order");
        }
        if (userCouponMapper.markUsed(userCouponId, orderId) == 0) {
            throw new IllegalStateException("Coupon has already been used");
        }
        if (couponRepository.incrementUsedCount(userCoupon.getCouponId()) == 0) {
            throw new IllegalStateException("Coupon usage counter is unavailable");
        }
        return new AppliedCoupon(userCoupon.getId(), userCoupon.getCouponId(), userCoupon.getCouponName(), discount);
    }

    @Transactional(rollbackFor = Exception.class)
    public void releaseUsedCoupon(Long userCouponId, Long orderId) {
        if (userCouponId != null && orderId != null) {
            UserCoupon userCoupon = userCouponMapper.findById(userCouponId);
            if (userCoupon != null
                    && "USED".equals(userCoupon.getStatus())
                    && orderId.equals(userCoupon.getOrderId())
                    && userCouponMapper.releaseUsed(userCouponId, orderId) > 0) {
                couponRepository.decrementUsedCount(userCoupon.getCouponId());
            }
        }
    }

    private void validateUsable(UserCoupon userCoupon, BigDecimal subtotal) {
        if (userCoupon == null) {
            throw new IllegalArgumentException("Coupon not found");
        }
        if (!UNUSED.equals(userCoupon.getStatus())) {
            throw new IllegalStateException("Coupon is not available");
        }
        if (userCoupon.getCouponStatus() != null && !"ACTIVE".equals(userCoupon.getCouponStatus())) {
            throw new IllegalStateException("Coupon is inactive");
        }
        LocalDateTime now = LocalDateTime.now();
        if (userCoupon.getStartAt() != null && now.isBefore(userCoupon.getStartAt())) {
            throw new IllegalStateException("Coupon is not active yet");
        }
        if (userCoupon.getEndAt() != null && now.isAfter(userCoupon.getEndAt())) {
            throw new IllegalStateException("Coupon has expired");
        }
        if (subtotal.compareTo(defaultMoney(userCoupon.getThresholdAmount())) < 0) {
            throw new IllegalStateException("Order amount does not meet coupon threshold");
        }
    }

    private void validateUsableForEligibleSubtotal(UserCoupon userCoupon, BigDecimal eligibleSubtotal) {
        if (userCoupon == null) {
            throw new IllegalArgumentException("Coupon not found");
        }
        if (!UNUSED.equals(userCoupon.getStatus())) {
            throw new IllegalStateException("Coupon is not available");
        }
        if (userCoupon.getCouponStatus() != null && !"ACTIVE".equals(userCoupon.getCouponStatus())) {
            throw new IllegalStateException("Coupon is inactive");
        }
        LocalDateTime now = LocalDateTime.now();
        if (userCoupon.getStartAt() != null && now.isBefore(userCoupon.getStartAt())) {
            throw new IllegalStateException("Coupon is not active yet");
        }
        if (userCoupon.getEndAt() != null && now.isAfter(userCoupon.getEndAt())) {
            throw new IllegalStateException("Coupon has expired");
        }
        String applicableScope = normalizeApplicableScopeOrAll(userCoupon.getApplicableScope());
        if (!APPLICABLE_SCOPE_ALL.equals(applicableScope)
                && (eligibleSubtotal == null || eligibleSubtotal.compareTo(BigDecimal.ZERO) <= 0)) {
            throw new IllegalStateException("Coupon is not applicable to selected items");
        }
        if (defaultMoney(eligibleSubtotal).compareTo(defaultMoney(userCoupon.getThresholdAmount())) < 0) {
            throw new IllegalStateException("Order amount does not meet coupon threshold");
        }
    }

    private BigDecimal calculateDiscountForItems(UserCoupon coupon,
                                                 List<CartItem> items,
                                                 Map<Long, Product> productById,
                                                 BigDecimal fullSubtotal,
                                                 Map<String, Set<Long>> expandedCategoryCache) {
        BigDecimal eligibleSubtotal = calculateEligibleSubtotal(
                coupon, items, productById, fullSubtotal, expandedCategoryCache);
        return calculateDiscount(coupon, eligibleSubtotal);
    }

    private BigDecimal calculateEligibleSubtotal(UserCoupon coupon,
                                                 List<CartItem> items,
                                                 Map<Long, Product> productById,
                                                 BigDecimal fullSubtotal,
                                                 Map<String, Set<Long>> expandedCategoryCache) {
        if (coupon == null) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        String scope = normalizeApplicableScopeOrAll(coupon.getApplicableScope());
        if (APPLICABLE_SCOPE_ALL.equals(scope)) {
            return defaultMoney(fullSubtotal);
        }
        if (items == null || items.isEmpty()) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        if (APPLICABLE_SCOPE_PRODUCT.equals(scope)) {
            Set<Long> allowedProductIds = new LinkedHashSet<>(Coupon.parseIdList(coupon.getApplicableProductIds()));
            if (allowedProductIds.isEmpty()) {
                return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
            }
            BigDecimal matched = BigDecimal.ZERO;
            for (CartItem item : items) {
                if (item != null && item.getProductId() != null && allowedProductIds.contains(item.getProductId())) {
                    matched = matched.add(calculateLineAmount(item));
                }
            }
            return matched.setScale(2, RoundingMode.HALF_UP);
        }
        if (APPLICABLE_SCOPE_CATEGORY.equals(scope)) {
            Set<Long> allowedCategoryIds = expandCategoryIds(coupon.getApplicableCategoryIds(), expandedCategoryCache);
            if (allowedCategoryIds.isEmpty()) {
                return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
            }
            BigDecimal matched = BigDecimal.ZERO;
            for (CartItem item : items) {
                if (item == null || item.getProductId() == null) {
                    continue;
                }
                Product product = productById == null ? null : productById.get(item.getProductId());
                if (product != null && product.getCategoryId() != null && allowedCategoryIds.contains(product.getCategoryId())) {
                    matched = matched.add(calculateLineAmount(item));
                }
            }
            return matched.setScale(2, RoundingMode.HALF_UP);
        }
        return defaultMoney(fullSubtotal);
    }

    private boolean requiresCategoryResolution(List<UserCoupon> available, UserCoupon selected) {
        if (isCategoryScoped(selected)) {
            return true;
        }
        if (available == null || available.isEmpty()) {
            return false;
        }
        for (UserCoupon candidate : available) {
            if (isCategoryScoped(candidate)) {
                return true;
            }
        }
        return false;
    }

    private boolean isCategoryScoped(UserCoupon coupon) {
        return coupon != null && APPLICABLE_SCOPE_CATEGORY.equals(normalizeApplicableScopeOrAll(coupon.getApplicableScope()));
    }

    private Map<Long, Product> resolveProductsForItems(List<CartItem> items, Map<Long, Product> providedProducts) {
        Map<Long, Product> resolved = new LinkedHashMap<>();
        if (providedProducts != null && !providedProducts.isEmpty()) {
            resolved.putAll(providedProducts);
        }
        if (items == null || items.isEmpty() || productRepository == null) {
            return resolved;
        }
        Set<Long> missingProductIds = new LinkedHashSet<>();
        for (CartItem item : items) {
            if (item != null && item.getProductId() != null && !resolved.containsKey(item.getProductId())) {
                missingProductIds.add(item.getProductId());
            }
        }
        if (missingProductIds.isEmpty()) {
            return resolved;
        }
        for (Product product : productRepository.findAllById(missingProductIds)) {
            if (product != null && product.getId() != null) {
                resolved.put(product.getId(), product);
            }
        }
        return resolved;
    }

    private Set<Long> expandCategoryIds(String rawCategoryIds, Map<String, Set<Long>> cache) {
        String cacheKey = rawCategoryIds == null ? "" : rawCategoryIds.trim();
        if (cache != null && cache.containsKey(cacheKey)) {
            return cache.get(cacheKey);
        }
        List<Long> roots = Coupon.parseIdList(cacheKey);
        if (roots.isEmpty()) {
            Set<Long> empty = Set.of();
            if (cache != null) {
                cache.put(cacheKey, empty);
            }
            return empty;
        }
        Set<Long> expanded = new LinkedHashSet<>(roots);
        if (categoryRepository != null) {
            List<Long> frontier = new ArrayList<>(roots);
            for (int depth = 0; depth < MAX_CATEGORY_TREE_DEPTH && !frontier.isEmpty(); depth++) {
                List<Category> children = categoryRepository.findByParentIdIn(frontier);
                if (children == null || children.isEmpty()) {
                    break;
                }
                List<Long> nextFrontier = new ArrayList<>();
                for (Category child : children) {
                    if (child != null && child.getId() != null && expanded.add(child.getId())) {
                        nextFrontier.add(child.getId());
                    }
                }
                frontier = nextFrontier;
            }
        }
        if (cache != null) {
            cache.put(cacheKey, expanded);
        }
        return expanded;
    }

    private String normalizeApplicableScope(String value) {
        if (value == null || value.isBlank()) {
            return APPLICABLE_SCOPE_ALL;
        }
        String normalized = value.trim().toUpperCase(Locale.ROOT);
        if (!APPLICABLE_SCOPES.contains(normalized)) {
            throw new IllegalArgumentException("Unsupported applicable scope");
        }
        return normalized;
    }

    private String normalizeApplicableScopeOrAll(String value) {
        if (value == null || value.isBlank()) {
            return APPLICABLE_SCOPE_ALL;
        }
        String normalized = value.trim().toUpperCase(Locale.ROOT);
        return APPLICABLE_SCOPES.contains(normalized) ? normalized : APPLICABLE_SCOPE_ALL;
    }

    private List<Long> normalizeApplicableIds(List<Long> rawIds, String fieldName) {
        if (rawIds == null || rawIds.isEmpty()) {
            throw new IllegalArgumentException(fieldName + " are required for this scope");
        }
        LinkedHashSet<Long> unique = new LinkedHashSet<>();
        for (Long id : rawIds) {
            if (id != null && id > 0) {
                unique.add(id);
            }
        }
        if (unique.isEmpty()) {
            throw new IllegalArgumentException(fieldName + " are required for this scope");
        }
        if (unique.size() > MAX_APPLICABLE_SCOPE_IDS) {
            throw new IllegalArgumentException(fieldName + " exceeds maximum allowed count of " + MAX_APPLICABLE_SCOPE_IDS);
        }
        return new ArrayList<>(unique);
    }

    private int normalizeMaxClaimsPerUser(Integer value) {
        if (value == null) {
            return 1;
        }
        if (value < 1 || value > HARD_MAX_CLAIMS_PER_USER) {
            throw new IllegalArgumentException("Max claims per user must be between 1 and " + HARD_MAX_CLAIMS_PER_USER);
        }
        return value;
    }

    private int effectiveMaxClaimsPerUser(Coupon coupon) {
        if (coupon == null || coupon.getMaxClaimsPerUser() == null || coupon.getMaxClaimsPerUser() < 1) {
            return 1;
        }
        return coupon.getMaxClaimsPerUser();
    }

    private BigDecimal calculateDiscount(UserCoupon coupon, BigDecimal subtotal) {
        if (coupon == null || subtotal == null || subtotal.compareTo(BigDecimal.ZERO) <= 0) {
            return BigDecimal.ZERO;
        }
        if (subtotal.compareTo(defaultMoney(coupon.getThresholdAmount())) < 0) {
            return BigDecimal.ZERO;
        }
        BigDecimal discount;
        if (FULL_REDUCTION.equals(coupon.getCouponType())) {
            discount = defaultMoney(coupon.getReductionAmount());
        } else if (DISCOUNT.equals(coupon.getCouponType())) {
            int percent = coupon.getDiscountPercent() == null ? 0 : coupon.getDiscountPercent();
            discount = subtotal.multiply(BigDecimal.valueOf(100L - percent))
                    .divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
            if (coupon.getMaxDiscountAmount() != null && coupon.getMaxDiscountAmount().compareTo(BigDecimal.ZERO) > 0) {
                discount = discount.min(coupon.getMaxDiscountAmount());
            }
        } else {
            discount = BigDecimal.ZERO;
        }
        return discount.max(BigDecimal.ZERO).min(subtotal).setScale(2, RoundingMode.HALF_UP);
    }

    private void ensureClaimable(Coupon coupon) {
        if (!"ACTIVE".equals(coupon.getStatus())) {
            throw new IllegalStateException("Coupon is inactive");
        }
        LocalDateTime now = LocalDateTime.now();
        if (coupon.getStartAt() != null && now.isBefore(coupon.getStartAt())) {
            throw new IllegalStateException("Coupon is not active yet");
        }
        if (coupon.getEndAt() != null && now.isAfter(coupon.getEndAt())) {
            throw new IllegalStateException("Coupon has expired");
        }
        if (coupon.getTotalQuantity() != null
                && (coupon.getTotalQuantity() <= 0 || Math.max(0, coupon.getClaimedQuantity() == null ? 0 : coupon.getClaimedQuantity()) >= coupon.getTotalQuantity())) {
            throw new IllegalStateException("Coupon is out of stock");
        }
    }

    private void validateCoupon(Coupon coupon) {
        if (coupon.getName() == null || coupon.getName().isBlank()) {
            throw new IllegalArgumentException("Coupon name is required");
        }
        if (!COUPON_STATUSES.contains(coupon.getStatus())) {
            throw new IllegalArgumentException("Unsupported coupon status");
        }
        if (FULL_REDUCTION.equals(coupon.getCouponType()) && defaultMoney(coupon.getReductionAmount()).compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("Reduction amount is required");
        }
        if (DISCOUNT.equals(coupon.getCouponType())
                && (coupon.getDiscountPercent() == null || coupon.getDiscountPercent() <= 0 || coupon.getDiscountPercent() >= 100)) {
            throw new IllegalArgumentException("Discount percent must be between 1 and 99");
        }
        if (coupon.getTotalQuantity() != null && coupon.getClaimedQuantity() != null
                && coupon.getTotalQuantity() < coupon.getClaimedQuantity()) {
            throw new IllegalArgumentException("Coupon quantity cannot be lower than claimed quantity");
        }
        if (coupon.getEndAt() != null && coupon.getStartAt() != null && coupon.getEndAt().isBefore(coupon.getStartAt())) {
            throw new IllegalArgumentException("End time must be after start time");
        }
    }

    private String normalizeType(String value) {
        String normalized = value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
        if (!FULL_REDUCTION.equals(normalized) && !DISCOUNT.equals(normalized)) {
            throw new IllegalArgumentException("Unsupported coupon type");
        }
        return normalized;
    }

    private String normalizeScope(String value) {
        String normalized = value == null || value.isBlank() ? PUBLIC : value.trim().toUpperCase(Locale.ROOT);
        if (ASSIGNED.equals(normalized)) {
            return ASSIGNED;
        }
        if (PRIVATE.equals(normalized)) {
            return PRIVATE;
        }
        return PUBLIC;
    }

    private boolean isRedeemableByCodeScope(String scope) {
        return PUBLIC.equalsIgnoreCase(scope) || PRIVATE.equalsIgnoreCase(scope);
    }

    private boolean isAllowedCodeScope(String scope, boolean publicOnly) {
        if (publicOnly) {
            return PUBLIC.equalsIgnoreCase(scope);
        }
        return isRedeemableByCodeScope(scope);
    }

    private String normalizeStatus(String value) {
        String normalized = value == null || value.isBlank() ? "ACTIVE" : value.trim().toUpperCase(Locale.ROOT);
        if (!COUPON_STATUSES.contains(normalized)) {
            throw new IllegalArgumentException("Unsupported coupon status");
        }
        return normalized;
    }

    private String normalizeAdminStatusFilter(String value) {
        String normalized = value == null ? null : value.trim().toUpperCase(Locale.ROOT);
        return normalized != null && COUPON_STATUSES.contains(normalized) ? normalized : null;
    }

    private String normalizeAdminScopeFilter(String value) {
        String normalized = value == null ? null : value.trim().toUpperCase(Locale.ROOT);
        if (PUBLIC.equals(normalized) || PRIVATE.equals(normalized) || ASSIGNED.equals(normalized)) {
            return normalized;
        }
        return null;
    }

    private String normalizeText(String value, String fieldName, int maxLength) {
        String normalized = normalizeOptionalText(value, maxLength);
        if (normalized == null) {
            throw new IllegalArgumentException(fieldName + " is required");
        }
        return normalized;
    }

    private String normalizeOptionalText(String value, int maxLength) {
        if (value == null) {
            return null;
        }
        String normalized = value.replaceAll("\\p{Cntrl}", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (normalized.isEmpty()) {
            return null;
        }
        return normalized.length() <= maxLength ? normalized : normalized.substring(0, maxLength);
    }

    private Integer normalizeTotalQuantity(Integer value) {
        if (value == null) {
            return null;
        }
        int maxQuantity = resolveLimit("admin.coupons.total-quantity-max", 100_000, HARD_MAX_TOTAL_QUANTITY);
        if (value < 1) {
            throw new IllegalArgumentException("Coupon quantity must be positive");
        }
        if (value > maxQuantity) {
            throw new IllegalArgumentException("Coupon quantity is too large");
        }
        return value;
    }

    private Long parseKeywordId(String keyword) {
        if (keyword == null || !keyword.matches("\\d+")) {
            return null;
        }
        try {
            long value = Long.parseLong(keyword);
            return value > 0 ? value : null;
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    private List<Long> normalizeGrantUserIds(List<Long> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            throw new IllegalArgumentException("User ids are required");
        }
        int maxUsers = resolveLimit("admin.coupons.grant-max-users", 200, HARD_MAX_GRANT_USERS);
        if (userIds.size() > maxUsers) {
            throw new IllegalArgumentException("Too many coupon recipients");
        }
        LinkedHashSet<Long> uniqueIds = new LinkedHashSet<>(userIds.size());
        for (Long userId : userIds) {
            if (userId != null && userId > 0) {
                uniqueIds.add(userId);
            }
        }
        if (uniqueIds.isEmpty()) {
            throw new IllegalArgumentException("User ids are required");
        }
        return List.copyOf(uniqueIds);
    }

    private void validateGrantRecipientsExist(List<Long> userIds) {
        Set<Long> existingIds = new LinkedHashSet<>(userMapper.findExistingIds(userIds));
        List<Long> invalidUserIds = new ArrayList<>();
        for (Long userId : userIds) {
            if (!existingIds.contains(userId)) {
                invalidUserIds.add(userId);
            }
        }
        if (invalidUserIds.isEmpty()) {
            return;
        }
        StringBuilder invalidSummaryBuilder = new StringBuilder();
        int invalidLimit = Math.min(INVALID_GRANT_USER_ID_MESSAGE_LIMIT, invalidUserIds.size());
        for (int index = 0; index < invalidLimit; index++) {
            if (index > 0) {
                invalidSummaryBuilder.append(", ");
            }
            invalidSummaryBuilder.append(invalidUserIds.get(index));
        }
        String invalidSummary = invalidSummaryBuilder.toString();
        if (invalidUserIds.size() > INVALID_GRANT_USER_ID_MESSAGE_LIMIT) {
            invalidSummary += ", ...";
        }
        throw new IllegalArgumentException("Unknown coupon recipient user IDs: " + invalidSummary);
    }

    private int grantTransactionBatchSize() {
        return resolveLimit(
                "admin.coupons.grant-transaction-batch-size",
                DEFAULT_GRANT_TRANSACTION_BATCH_SIZE,
                HARD_MAX_GRANT_TRANSACTION_BATCH_SIZE);
    }

    private void requirePositiveId(Long id, String name) {
        if (id == null || id <= 0) {
            throw new IllegalArgumentException(name + " is required");
        }
    }

    private BigDecimal calculateLineAmount(CartItem item) {
        if (item == null || item.getPrice() == null || item.getQuantity() == null || item.getQuantity() <= 0) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return item.getPrice()
                .multiply(BigDecimal.valueOf(item.getQuantity()))
                .setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal nonNegativeMoney(BigDecimal value, String fieldName) {
        BigDecimal money = defaultMoney(value);
        if (money.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException(fieldName + " cannot be negative");
        }
        return money;
    }

    private BigDecimal nonNegativeNullableMoney(BigDecimal value, String fieldName) {
        if (value == null) {
            return null;
        }
        BigDecimal money = defaultMoney(value);
        if (money.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException(fieldName + " cannot be negative");
        }
        return money;
    }

    private int resolveLimit(String key, int defaultValue, int hardMax) {
        return Math.max(1, Math.min(runtimeConfig.getInt(key, defaultValue), hardMax));
    }

    private String searchLikeTerm(String value) {
        String normalized = normalizeOptionalText(value, 120);
        return normalized == null ? null : normalized.replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
    }

    private BigDecimal defaultMoney(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value.setScale(2, RoundingMode.HALF_UP);
    }

    @lombok.Value
    public static class AppliedCoupon {
        Long userCouponId;
        Long couponId;
        String couponName;
        BigDecimal discountAmount;
    }

    @lombok.Value
    private static class GrantBatchResult {
        int granted;
        boolean soldOut;
    }
}
