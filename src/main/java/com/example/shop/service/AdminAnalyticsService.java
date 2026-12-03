package com.example.shop.service;

import com.example.shop.repository.AdminAnalyticsRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

@Service
@Slf4j
public class AdminAnalyticsService {
    public static final int DEFAULT_DAYS = 7;
    public static final int MAX_DAYS = 365;
    public static final int TOP_BREAKDOWN_LIMIT = 10;
    public static final int DEFAULT_ABANDONED_CART_STALE_HOURS = 24;
    public static final int MIN_ABANDONED_CART_STALE_HOURS = 1;
    public static final int MAX_ABANDONED_CART_STALE_HOURS = 720;
    public static final int DEFAULT_ABANDONED_CART_LIMIT = 10;
    public static final int MAX_ABANDONED_CART_LIMIT = 50;
    public static final int DEFAULT_REMIND_LIMIT = 20;
    public static final int MAX_REMIND_LIMIT = 100;
    public static final long REMINDER_COOLDOWN_HOURS = 24L;
    public static final int DEFAULT_VELOCITY_WINDOW_DAYS = 30;
    public static final int MIN_VELOCITY_WINDOW_DAYS = 7;
    public static final int MAX_VELOCITY_WINDOW_DAYS = 90;
    public static final int DEFAULT_TARGET_COVER_DAYS = 30;
    public static final int MIN_TARGET_COVER_DAYS = 7;
    public static final int MAX_TARGET_COVER_DAYS = 120;
    public static final int DEFAULT_FORECAST_PAGE_SIZE = 20;
    public static final int MAX_FORECAST_PAGE_SIZE = 100;
    public static final int INVENTORY_VELOCITY_EXPORT_MAX_ROWS = 5000;
    public static final int DEFAULT_RETURN_ANALYTICS_DAYS = 30;
    public static final int DEFAULT_RETURN_ANALYTICS_LIMIT = 10;
    public static final int MAX_RETURN_ANALYTICS_LIMIT = 50;
    public static final int DEFAULT_CUSTOMER_SEGMENTS_DAYS = 90;
    public static final int MIN_CUSTOMER_SEGMENTS_DAYS = 7;
    public static final int MAX_CUSTOMER_SEGMENTS_DAYS = 365;
    public static final int DEFAULT_CUSTOMER_SEGMENTS_LIMIT = 20;
    public static final int MAX_CUSTOMER_SEGMENTS_LIMIT = 100;
    public static final List<String> RISK_TIERS = List.of(
            "OUT_OF_STOCK", "CRITICAL", "LOW", "HEALTHY", "OVERSTOCK");
    public static final List<String> RFM_SEGMENTS = List.of(
            "CHAMPIONS", "LOYAL", "AT_RISK", "NEW_CUSTOMERS", "HIBERNATING");
    private static final BigDecimal CRITICAL_SUPPLY_DAYS = BigDecimal.valueOf(7L);
    private static final BigDecimal LOW_SUPPLY_DAYS = BigDecimal.valueOf(14L);
    private static final BigDecimal OVERSTOCK_SUPPLY_DAYS = BigDecimal.valueOf(90L);
    private static final long MIN_OOS_REORDER_UNITS = 10L;
    private static final BigDecimal CHAMPION_MIN_SPEND_3_ORDERS = new BigDecimal("200.00");
    private static final BigDecimal CHAMPION_MIN_SPEND_2_ORDERS = new BigDecimal("500.00");
    private static final DateTimeFormatter SQL_TIMESTAMP_FORMATTER =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    public static final String AUTO_REMIND_ENABLED_KEY = "analytics.abandoned-cart.auto-remind-enabled";
    public static final String AUTO_REMIND_STALE_HOURS_KEY = "analytics.abandoned-cart.auto-remind-stale-hours";
    public static final String AUTO_REMIND_LIMIT_KEY = "analytics.abandoned-cart.auto-remind-limit";
    static final String AUTO_REMIND_LEASE_KEY = "abandoned-cart-auto-remind";
    private static final Duration AUTO_REMIND_LEASE_TTL = Duration.ofMinutes(55);
    private static final long DASHBOARD_CACHE_TTL_MS = 45_000L;
    private static final int MAX_DASHBOARD_CACHE_ENTRIES = 64;
    private static final int MAX_LOCAL_COOLDOWN_ENTRIES = 10_000;
    private static final String REMINDER_COOLDOWN_KEY_PREFIX = "shop:abandoned-cart:remind:user:";

    private final AdminAnalyticsRepository analyticsRepository;
    private final OrderEmailNotificationService orderEmailNotificationService;
    private final ObjectProvider<StringRedisTemplate> redisTemplateProvider;
    private final RuntimeConfigService runtimeConfigService;
    private final SchedulerLeaseService schedulerLeaseService;
    private final ConcurrentMap<String, CachedAnalyticsEntry> dashboardAnalyticsCache = new ConcurrentHashMap<>();
    private final ConcurrentMap<Long, Long> localReminderCooldowns = new ConcurrentHashMap<>();
    private Clock clock = Clock.systemDefaultZone();

    public AdminAnalyticsService(AdminAnalyticsRepository analyticsRepository) {
        this(analyticsRepository, null, null, null, null);
    }

    public AdminAnalyticsService(
            AdminAnalyticsRepository analyticsRepository,
            OrderEmailNotificationService orderEmailNotificationService,
            ObjectProvider<StringRedisTemplate> redisTemplateProvider) {
        this(analyticsRepository, orderEmailNotificationService, redisTemplateProvider, null, null);
    }

    @Autowired
    public AdminAnalyticsService(
            AdminAnalyticsRepository analyticsRepository,
            @Autowired(required = false) OrderEmailNotificationService orderEmailNotificationService,
            @Autowired(required = false) ObjectProvider<StringRedisTemplate> redisTemplateProvider,
            @Autowired(required = false) RuntimeConfigService runtimeConfigService,
            @Autowired(required = false) SchedulerLeaseService schedulerLeaseService) {
        this.analyticsRepository = analyticsRepository;
        this.orderEmailNotificationService = orderEmailNotificationService;
        this.redisTemplateProvider = redisTemplateProvider;
        this.runtimeConfigService = runtimeConfigService;
        this.schedulerLeaseService = schedulerLeaseService;
    }

    void setClock(Clock clock) {
        this.clock = clock == null ? Clock.systemDefaultZone() : clock;
    }

    public void clearDashboardAnalyticsCache() {
        dashboardAnalyticsCache.clear();
    }

    public DateRange resolveDateRange(Integer days, String startDateText, String endDateText) {
        LocalDate today = LocalDate.now(clock);
        boolean hasStart = startDateText != null && !startDateText.isBlank();
        boolean hasEnd = endDateText != null && !endDateText.isBlank();

        if (!hasStart && !hasEnd) {
            int safeDays = (days == null || days <= 0) ? DEFAULT_DAYS : Math.min(days, MAX_DAYS);
            LocalDate start = today.minusDays(safeDays - 1L);
            return new DateRange(start, today, safeDays);
        }

        LocalDate start = hasStart ? parseDate(startDateText, "startDate") : null;
        LocalDate end = hasEnd ? parseDate(endDateText, "endDate") : null;
        if (start == null) {
            int safeDays = (days == null || days <= 0) ? DEFAULT_DAYS : Math.min(days, MAX_DAYS);
            start = end.minusDays(safeDays - 1L);
        } else if (end == null) {
            end = today.isBefore(start) ? start : today;
        }
        if (end.isBefore(start)) {
            throw new IllegalArgumentException("endDate must be on or after startDate");
        }
        long span = ChronoUnit.DAYS.between(start, end) + 1L;
        if (span > MAX_DAYS) {
            throw new IllegalArgumentException("Date range cannot exceed " + MAX_DAYS + " days");
        }
        return new DateRange(start, end, (int) span);
    }

    public Map<String, Object> buildDashboardAnalytics(Integer days, String startDateText, String endDateText) {
        DateRange range = resolveDateRange(days, startDateText, endDateText);
        return buildDashboardAnalytics(range);
    }

    public Map<String, Object> buildDashboardAnalytics(DateRange range) {
        String cacheKey = range.getStartDate() + "|" + range.getEndDate() + "|" + range.getDays();
        long nowMs = clock.millis();
        CachedAnalyticsEntry cached = dashboardAnalyticsCache.get(cacheKey);
        if (cached != null && cached.expiresAtMs > nowMs) {
            return new LinkedHashMap<>(cached.payload);
        }

        LocalDateTime currentStart = range.getStartDate().atStartOfDay();
        LocalDateTime currentEndExclusive = range.getEndDate().plusDays(1L).atStartOfDay();
        LocalDateTime previousStart = range.getStartDate().minusDays(range.getDays()).atStartOfDay();
        LocalDateTime previousEndExclusive = currentStart;

        PeriodMetrics currentMetrics = toPeriodMetrics(analyticsRepository.periodMetrics(currentStart, currentEndExclusive));
        PeriodMetrics previousMetrics = toPeriodMetrics(analyticsRepository.periodMetrics(previousStart, previousEndExclusive));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("dateRange", range.toMap());
        result.put("periodComparison", buildPeriodComparison(currentMetrics, previousMetrics));
        result.put("categoryRevenueBreakdown", normalizeCategoryBreakdown(
                analyticsRepository.categoryRevenueBreakdown(currentStart, currentEndExclusive, TOP_BREAKDOWN_LIMIT)));
        result.put("brandRevenueBreakdown", normalizeBrandBreakdown(
                analyticsRepository.brandRevenueBreakdown(currentStart, currentEndExclusive, TOP_BREAKDOWN_LIMIT)));
        result.put("repeatBuyerStats", buildRepeatBuyerStats(
                analyticsRepository.repeatBuyerStats(currentStart, currentEndExclusive)));
        result.put("orderFunnel", buildOrderFunnel(
                analyticsRepository.orderFunnel(currentStart, currentEndExclusive)));
        result.put("couponRoi", normalizeCouponRoi(
                analyticsRepository.couponRoi(currentStart, currentEndExclusive, TOP_BREAKDOWN_LIMIT)));
        result.put("topStockAlertDemand", normalizeStockAlertDemand(
                analyticsRepository.topStockAlertDemand(TOP_BREAKDOWN_LIMIT)));
        result.put("abandonedCartInsights", getAbandonedCartInsights(
                DEFAULT_ABANDONED_CART_STALE_HOURS, DEFAULT_ABANDONED_CART_LIMIT));
        result.put("salesTrend", buildSalesTrend(range,
                analyticsRepository.salesTrend(currentStart, currentEndExclusive)));
        cacheDashboardAnalytics(cacheKey, result, nowMs);
        log.debug("Computed admin dashboard analytics for {}..{} ({} days)",
                range.getStartDate(), range.getEndDate(), range.getDays());
        return new LinkedHashMap<>(result);
    }

    public Map<String, Object> remindAbandonedCarts(Integer staleHours, Integer limit, Boolean dryRun) {
        int resolvedStaleHours = staleHours == null ? DEFAULT_ABANDONED_CART_STALE_HOURS : staleHours;
        int safeStaleHours = Math.max(MIN_ABANDONED_CART_STALE_HOURS,
                Math.min(resolvedStaleHours, MAX_ABANDONED_CART_STALE_HOURS));
        int resolvedLimit = limit == null ? DEFAULT_REMIND_LIMIT : limit;
        int safeLimit = Math.max(1, Math.min(resolvedLimit, MAX_REMIND_LIMIT));
        boolean isDryRun = Boolean.TRUE.equals(dryRun);
        LocalDateTime cutoff = LocalDateTime.now(clock).minusHours(safeStaleHours);
        int queryLimit = Math.min(MAX_REMIND_LIMIT * 3, Math.max(safeLimit * 2, safeLimit));
        List<Map<String, Object>> candidates = analyticsRepository.findStaleAbandonedCartUsers(cutoff, queryLimit);
        List<Map<String, Object>> safeCandidates = candidates == null ? List.of() : candidates;

        int eligibleCount = 0;
        int sent = 0;
        int skippedCooldown = 0;
        int failed = 0;

        for (Map<String, Object> row : safeCandidates) {
            if (row == null) {
                continue;
            }
            Long userId = mapNullableLong(row, "userId");
            String email = mapString(row, "email");
            if (userId == null || userId <= 0 || email == null || email.isBlank()) {
                continue;
            }
            if (isDryRun) {
                if (isReminderOnCooldown(userId)) {
                    skippedCooldown++;
                } else if (eligibleCount < safeLimit) {
                    eligibleCount++;
                }
                continue;
            }
            if (eligibleCount >= safeLimit) {
                break;
            }
            if (!tryAcquireReminderCooldown(userId)) {
                skippedCooldown++;
                continue;
            }
            eligibleCount++;
            String username = mapString(row, "username");
            int itemCount = (int) Math.max(1L, Math.min(Integer.MAX_VALUE, mapLong(row, "itemCount")));
            BigDecimal cartValue = mapMoney(row, "cartValue");
            String topProductName = mapString(row, "topProductName");
            boolean dispatched = orderEmailNotificationService != null
                    && orderEmailNotificationService.trySendAbandonedCartReminderEmail(
                    email, username, itemCount, cartValue, topProductName, () -> releaseReminderCooldown(userId));
            if (dispatched) {
                sent++;
            } else {
                releaseReminderCooldown(userId);
                failed++;
            }
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("staleHours", safeStaleHours);
        summary.put("limit", safeLimit);
        summary.put("dryRun", isDryRun);
        summary.put("candidates", safeCandidates.size());
        summary.put("eligibleCount", eligibleCount);
        summary.put("sent", sent);
        summary.put("skippedCooldown", skippedCooldown);
        summary.put("failed", failed);
        summary.put("cooldownHours", REMINDER_COOLDOWN_HOURS);
        log.info("Abandoned cart reminder run completed: staleHours={}, limit={}, dryRun={}, eligible={}, sent={}, skippedCooldown={}, failed={}",
                safeStaleHours, safeLimit, isDryRun, eligibleCount, sent, skippedCooldown, failed);
        return summary;
    }

    @Scheduled(
            fixedDelayString = "${analytics.abandoned-cart.auto-remind-interval-ms:3600000}",
            initialDelayString = "${analytics.abandoned-cart.auto-remind-initial-delay-ms:300000}")
    public void scheduledAbandonedCartReminders() {
        if (runtimeConfigService == null
                || !runtimeConfigService.getBoolean(AUTO_REMIND_ENABLED_KEY, false)) {
            return;
        }
        int configuredStaleHours = runtimeConfigService.getInt(
                AUTO_REMIND_STALE_HOURS_KEY, DEFAULT_ABANDONED_CART_STALE_HOURS);
        int staleHours = configuredStaleHours > 0 ? configuredStaleHours : DEFAULT_ABANDONED_CART_STALE_HOURS;
        int configuredLimit = runtimeConfigService.getInt(AUTO_REMIND_LIMIT_KEY, DEFAULT_REMIND_LIMIT);
        int limit = configuredLimit > 0 ? configuredLimit : DEFAULT_REMIND_LIMIT;
        Runnable task = () -> {
            Map<String, Object> summary = remindAbandonedCarts(staleHours, limit, false);
            log.info("Scheduled abandoned cart reminder sweep completed: eligible={}, sent={}, skippedCooldown={}, failed={}",
                    summary.get("eligibleCount"), summary.get("sent"), summary.get("skippedCooldown"), summary.get("failed"));
        };
        if (schedulerLeaseService != null) {
            schedulerLeaseService.runWithLease(AUTO_REMIND_LEASE_KEY, AUTO_REMIND_LEASE_TTL, task);
            return;
        }
        task.run();
    }

    private void cacheDashboardAnalytics(String cacheKey, Map<String, Object> payload, long nowMs) {
        if (dashboardAnalyticsCache.size() >= MAX_DASHBOARD_CACHE_ENTRIES) {
            dashboardAnalyticsCache.entrySet().removeIf(entry -> entry.getValue().expiresAtMs <= nowMs);
            if (dashboardAnalyticsCache.size() >= MAX_DASHBOARD_CACHE_ENTRIES) {
                dashboardAnalyticsCache.entrySet().stream()
                        .min(Comparator.comparingLong(entry -> entry.getValue().expiresAtMs))
                        .map(Map.Entry::getKey)
                        .ifPresent(dashboardAnalyticsCache::remove);
            }
        }
        dashboardAnalyticsCache.put(cacheKey, new CachedAnalyticsEntry(new LinkedHashMap<>(payload), nowMs + DASHBOARD_CACHE_TTL_MS));
    }

    private boolean isReminderOnCooldown(Long userId) {
        long nowMs = clock.millis();
        Long localExpiry = localReminderCooldowns.get(userId);
        if (localExpiry != null) {
            if (localExpiry > nowMs) {
                return true;
            }
            localReminderCooldowns.remove(userId, localExpiry);
        }
        StringRedisTemplate redis = redisTemplate();
        if (redis != null) {
            try {
                return Boolean.TRUE.equals(redis.hasKey(REMINDER_COOLDOWN_KEY_PREFIX + userId));
            } catch (RuntimeException ex) {
                log.warn("Redis cooldown lookup failed for abandoned cart userId={}", userId, ex);
            }
        }
        return false;
    }

    private boolean tryAcquireReminderCooldown(Long userId) {
        long nowMs = clock.millis();
        long expiresAtMs = nowMs + Duration.ofHours(REMINDER_COOLDOWN_HOURS).toMillis();
        StringRedisTemplate redis = redisTemplate();
        if (redis != null) {
            try {
                Boolean acquired = redis.opsForValue().setIfAbsent(
                        REMINDER_COOLDOWN_KEY_PREFIX + userId,
                        "1",
                        Duration.ofHours(REMINDER_COOLDOWN_HOURS));
                if (!Boolean.TRUE.equals(acquired)) {
                    return false;
                }
                pruneLocalCooldownsIfNeeded(nowMs);
                localReminderCooldowns.put(userId, expiresAtMs);
                return true;
            } catch (RuntimeException ex) {
                log.warn("Redis cooldown acquire failed for abandoned cart userId={}; using local fallback", userId, ex);
            }
        }
        pruneLocalCooldownsIfNeeded(nowMs);
        boolean[] acquired = new boolean[1];
        localReminderCooldowns.compute(userId, (ignored, currentExpiry) -> {
            if (currentExpiry != null && currentExpiry > nowMs) {
                acquired[0] = false;
                return currentExpiry;
            }
            acquired[0] = true;
            return expiresAtMs;
        });
        return acquired[0];
    }

    private void releaseReminderCooldown(Long userId) {
        localReminderCooldowns.remove(userId);
        StringRedisTemplate redis = redisTemplate();
        if (redis != null) {
            try {
                redis.delete(REMINDER_COOLDOWN_KEY_PREFIX + userId);
            } catch (RuntimeException ex) {
                log.warn("Redis cooldown release failed for abandoned cart userId={}", userId, ex);
            }
        }
    }

    private void pruneLocalCooldownsIfNeeded(long nowMs) {
        if (localReminderCooldowns.size() < MAX_LOCAL_COOLDOWN_ENTRIES) {
            return;
        }
        localReminderCooldowns.entrySet().removeIf(entry -> entry.getValue() <= nowMs);
    }

    private StringRedisTemplate redisTemplate() {
        return redisTemplateProvider == null ? null : redisTemplateProvider.getIfAvailable();
    }

    public Map<String, Object> getAbandonedCartInsights(Integer staleHours, Integer limit) {
        int resolvedStaleHours = staleHours == null ? DEFAULT_ABANDONED_CART_STALE_HOURS : staleHours;
        int resolvedLimit = limit == null ? DEFAULT_ABANDONED_CART_LIMIT : limit;
        return getAbandonedCartInsights(resolvedStaleHours, resolvedLimit);
    }

    public Map<String, Object> getAbandonedCartInsights(int staleHours, int limit) {
        int safeStaleHours = Math.max(MIN_ABANDONED_CART_STALE_HOURS,
                Math.min(staleHours, MAX_ABANDONED_CART_STALE_HOURS));
        int safeLimit = Math.max(1, Math.min(limit, MAX_ABANDONED_CART_LIMIT));
        LocalDateTime cutoff = LocalDateTime.now(clock).minusHours(safeStaleHours);
        Map<String, Object> overview = analyticsRepository.abandonedCartOverview(cutoff);
        List<Map<String, Object>> topProducts = normalizeAbandonedCartProducts(
                analyticsRepository.topAbandonedCartProducts(cutoff, safeLimit));

        Map<String, Object> insights = new LinkedHashMap<>();
        insights.put("staleHours", safeStaleHours);
        insights.put("abandonedCartCount", mapLong(overview, "abandonedCartCount"));
        insights.put("abandonedItemCount", mapLong(overview, "abandonedItemCount"));
        insights.put("abandonedValue", mapMoney(overview, "abandonedValue"));
        insights.put("topProducts", topProducts);
        log.debug("Computed abandoned cart insights (staleHours={}, limit={}, carts={})",
                safeStaleHours, safeLimit, insights.get("abandonedCartCount"));
        return insights;
    }

    public String normalizeRiskTier(String riskTier) {
        if (riskTier == null || riskTier.isBlank()) {
            return "ALL";
        }
        String normalized = riskTier.trim().toUpperCase(Locale.ROOT);
        if ("ALL".equals(normalized) || RISK_TIERS.contains(normalized)) {
            return normalized;
        }
        throw new IllegalArgumentException(
                "riskTier must be one of ALL, OUT_OF_STOCK, CRITICAL, LOW, HEALTHY, OVERSTOCK");
    }

    public String normalizeCustomerSegment(String segment) {
        if (segment == null || segment.isBlank()) {
            return null;
        }
        String normalized = segment.trim().toUpperCase(Locale.ROOT);
        if ("ALL".equals(normalized)) {
            return null;
        }
        if (RFM_SEGMENTS.contains(normalized)) {
            return normalized;
        }
        throw new IllegalArgumentException(
                "segment must be one of ALL, CHAMPIONS, LOYAL, AT_RISK, NEW_CUSTOMERS, HIBERNATING");
    }

    public Map<String, Object> getInventoryVelocityForecast(Integer windowDays,
                                                            Integer targetCoverDays,
                                                            String riskTier,
                                                            Long categoryId,
                                                            String keyword,
                                                            Integer page,
                                                            Integer size) {
        int safeWindowDays = clampVelocityWindowDays(windowDays);
        int safeTargetCoverDays = clampTargetCoverDays(targetCoverDays);
        String normalizedRiskTier = normalizeRiskTier(riskTier);
        int safePage = page == null ? 0 : Math.max(0, page);
        int safeSize = size == null
                ? DEFAULT_FORECAST_PAGE_SIZE
                : Math.max(1, Math.min(size, MAX_FORECAST_PAGE_SIZE));

        VelocityForecastComputation computed = computeInventoryVelocityForecast(
                safeWindowDays, safeTargetCoverDays, normalizedRiskTier, categoryId, keyword);
        List<Map<String, Object>> filtered = computed.filteredItems;
        long totalElements = filtered.size();
        int totalPages = totalElements == 0 ? 0 : (int) ((totalElements + safeSize - 1L) / safeSize);
        int fromIndex = (int) Math.min((long) safePage * safeSize, totalElements);
        int toIndex = (int) Math.min((long) fromIndex + safeSize, totalElements);
        List<Map<String, Object>> content = fromIndex >= toIndex
                ? List.of()
                : new ArrayList<>(filtered.subList(fromIndex, toIndex));

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("windowDays", safeWindowDays);
        response.put("targetCoverDays", safeTargetCoverDays);
        response.put("summary", computed.summary);
        response.put("content", content);
        response.put("totalElements", totalElements);
        response.put("totalPages", totalPages);
        response.put("page", safePage);
        response.put("size", safeSize);
        log.debug("Computed inventory velocity forecast (windowDays={}, targetCoverDays={}, riskTier={}, total={})",
                safeWindowDays, safeTargetCoverDays, normalizedRiskTier, totalElements);
        return response;
    }

    public VelocityForecastExportData getInventoryVelocityForecastForExport(Integer windowDays,
                                                                            Integer targetCoverDays,
                                                                            String riskTier,
                                                                            Long categoryId,
                                                                            String keyword,
                                                                            int maxRows) {
        int safeWindowDays = clampVelocityWindowDays(windowDays);
        int safeTargetCoverDays = clampTargetCoverDays(targetCoverDays);
        String normalizedRiskTier = normalizeRiskTier(riskTier);
        int safeLimit = maxRows <= 0
                ? INVENTORY_VELOCITY_EXPORT_MAX_ROWS
                : Math.min(maxRows, INVENTORY_VELOCITY_EXPORT_MAX_ROWS);

        VelocityForecastComputation computed = computeInventoryVelocityForecast(
                safeWindowDays, safeTargetCoverDays, normalizedRiskTier, categoryId, keyword);
        List<Map<String, Object>> filtered = computed.filteredItems;
        long total = filtered.size();
        int returned = (int) Math.min(total, safeLimit);
        boolean truncated = total > returned;
        List<Map<String, Object>> rows = returned == 0
                ? List.of()
                : new ArrayList<>(filtered.subList(0, returned));
        return new VelocityForecastExportData(
                safeWindowDays, safeTargetCoverDays, total, returned, safeLimit, truncated, rows);
    }

    public Map<String, Object> getReturnAnalytics(Integer days,
                                                  String startDateText,
                                                  String endDateText,
                                                  Integer limit) {
        boolean hasCustomRange = (startDateText != null && !startDateText.isBlank())
                || (endDateText != null && !endDateText.isBlank());
        Integer effectiveDays = days;
        if (!hasCustomRange && (effectiveDays == null || effectiveDays <= 0)) {
            effectiveDays = DEFAULT_RETURN_ANALYTICS_DAYS;
        }
        DateRange range = resolveDateRange(effectiveDays, startDateText, endDateText);
        int safeLimit = limit == null
                ? DEFAULT_RETURN_ANALYTICS_LIMIT
                : Math.max(1, Math.min(limit, MAX_RETURN_ANALYTICS_LIMIT));

        LocalDateTime start = range.getStartDate().atStartOfDay();
        LocalDateTime endExclusive = range.getEndDate().plusDays(1L).atStartOfDay();

        Map<String, Object> summary = analyticsRepository.returnAnalyticsSummary(start, endExclusive);
        long totalOrders = Math.max(0L, mapLong(summary, "totalOrders"));
        long returnRequestedCount = Math.max(0L, mapLong(summary, "returnRequestedCount"));
        long returnApprovedCount = Math.max(0L, mapLong(summary, "returnApprovedCount"));
        long returnRejectedCount = Math.max(0L, mapLong(summary, "returnRejectedCount"));
        long completedReturnCount = Math.max(0L, mapLong(summary, "completedReturnCount"));
        BigDecimal totalRefundedAmount = mapMoney(summary, "totalRefundedAmount");
        BigDecimal avgHoursToApprove = mapNullableDecimal(summary, "avgHoursToApprove");
        BigDecimal avgHoursToRefund = mapNullableDecimal(summary, "avgHoursToRefund");
        BigDecimal returnRatePct = computeCappedPercent(returnRequestedCount, totalOrders);

        List<Map<String, Object>> topReasons = normalizeReturnReasons(
                analyticsRepository.topReturnReasons(start, endExclusive, safeLimit),
                returnRequestedCount);
        List<Map<String, Object>> topReturnedProducts = normalizeReturnedProducts(
                analyticsRepository.topReturnedProducts(start, endExclusive, safeLimit));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("rangeDays", range.getDays());
        result.put("dateRange", range.toMap());
        result.put("totalOrders", totalOrders);
        result.put("returnRequestedCount", returnRequestedCount);
        result.put("returnApprovedCount", returnApprovedCount);
        result.put("returnRejectedCount", returnRejectedCount);
        result.put("completedReturnCount", completedReturnCount);
        result.put("returnRatePct", returnRatePct);
        result.put("totalRefundedAmount", totalRefundedAmount);
        result.put("avgHoursToApprove", avgHoursToApprove);
        result.put("avgHoursToRefund", avgHoursToRefund);
        result.put("topReasons", topReasons);
        result.put("topReturnedProducts", topReturnedProducts);
        log.debug("Computed return analytics for {}..{} ({} days, returns={})",
                range.getStartDate(), range.getEndDate(), range.getDays(), returnRequestedCount);
        return result;
    }

    public Map<String, Object> getCustomerSegments(Integer days, String segment, Integer limit) {
        int safeWindowDays = days == null
                ? DEFAULT_CUSTOMER_SEGMENTS_DAYS
                : Math.max(MIN_CUSTOMER_SEGMENTS_DAYS, Math.min(days, MAX_CUSTOMER_SEGMENTS_DAYS));
        String normalizedSegment = normalizeCustomerSegment(segment);
        int safeLimit = limit == null
                ? DEFAULT_CUSTOMER_SEGMENTS_LIMIT
                : Math.max(1, Math.min(limit, MAX_CUSTOMER_SEGMENTS_LIMIT));

        LocalDate today = LocalDate.now(clock);
        LocalDateTime start = today.minusDays(safeWindowDays - 1L).atStartOfDay();
        LocalDateTime endExclusive = today.plusDays(1L).atStartOfDay();
        long recentCutoff = Math.max(7L, Math.min(30L, safeWindowDays / 3L));
        long atRiskCutoff = Math.max(recentCutoff + 7L, Math.min(60L, (safeWindowDays * 2L) / 3L));

        List<Map<String, Object>> rows = analyticsRepository.customerRfmMetrics(start, endExclusive);
        List<Map<String, Object>> safeRows = rows == null ? List.of() : rows;

        Map<String, SegmentAccumulator> accumulators = new LinkedHashMap<>();
        for (String tierName : RFM_SEGMENTS) {
            accumulators.put(tierName, new SegmentAccumulator(tierName));
        }

        List<Map<String, Object>> allCustomers = new ArrayList<>(safeRows.size());
        for (Map<String, Object> row : safeRows) {
            if (row == null) {
                continue;
            }
            Long userId = mapNullableLong(row, "userId");
            if (userId == null || userId <= 0) {
                continue;
            }
            String username = mapString(row, "username");
            String email = mapString(row, "email");
            String tier = mapString(row, "tier");
            if (tier == null || tier.isBlank()) {
                tier = "BRONZE";
            } else {
                tier = tier.toUpperCase(Locale.ROOT);
            }
            long pointsBalance = Math.max(0L, mapLong(row, "pointsBalance"));
            long orderCount = Math.max(0L, mapLong(row, "orderCount"));
            BigDecimal netSpend = mapMoney(row, "netSpend");
            LocalDateTime lastOrderAt = mapLocalDateTime(row, "lastOrderAt");
            long daysSinceLastOrder = lastOrderAt == null
                    ? safeWindowDays
                    : Math.max(0L, ChronoUnit.DAYS.between(lastOrderAt.toLocalDate(), today));
            String rfmSegment = classifyRfmSegment(
                    orderCount, netSpend, daysSinceLastOrder, recentCutoff, atRiskCutoff);

            SegmentAccumulator bucket = accumulators.get(rfmSegment);
            bucket.userCount++;
            bucket.totalOrders += orderCount;
            bucket.totalNetSpend = bucket.totalNetSpend.add(netSpend);

            Map<String, Object> customer = new LinkedHashMap<>();
            customer.put("userId", userId);
            customer.put("username", username == null ? "" : username);
            customer.put("email", email == null ? "" : email);
            customer.put("tier", tier);
            customer.put("pointsBalance", pointsBalance);
            customer.put("orderCount", orderCount);
            customer.put("netSpend", netSpend);
            customer.put("lastOrderAt", lastOrderAt);
            customer.put("daysSinceLastOrder", daysSinceLastOrder);
            customer.put("segment", rfmSegment);
            allCustomers.add(customer);
        }

        long totalCustomers = allCustomers.size();
        List<Map<String, Object>> segments = new ArrayList<>(RFM_SEGMENTS.size());
        for (SegmentAccumulator bucket : accumulators.values()) {
            BigDecimal sharePct = computeCappedPercent(bucket.userCount, totalCustomers);
            BigDecimal avgOrderValue = bucket.totalOrders <= 0
                    ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                    : bucket.totalNetSpend.divide(BigDecimal.valueOf(bucket.totalOrders), 2, RoundingMode.HALF_UP);
            BigDecimal avgOrders = bucket.userCount <= 0
                    ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                    : BigDecimal.valueOf(bucket.totalOrders)
                            .divide(BigDecimal.valueOf(bucket.userCount), 2, RoundingMode.HALF_UP);

            Map<String, Object> segmentItem = new LinkedHashMap<>();
            segmentItem.put("segment", bucket.segment);
            segmentItem.put("userCount", bucket.userCount);
            segmentItem.put("sharePct", sharePct);
            segmentItem.put("totalNetSpend", bucket.totalNetSpend.setScale(2, RoundingMode.HALF_UP));
            segmentItem.put("avgOrderValue", avgOrderValue);
            segmentItem.put("avgOrders", avgOrders);
            segments.add(segmentItem);
        }

        allCustomers.sort(Comparator
                .comparing((Map<String, Object> c) -> (BigDecimal) c.get("netSpend"), Comparator.reverseOrder())
                .thenComparing((Map<String, Object> c) -> (Long) c.get("orderCount"), Comparator.reverseOrder())
                .thenComparing((Map<String, Object> c) -> (Long) c.get("daysSinceLastOrder"))
                .thenComparing((Map<String, Object> c) -> (Long) c.get("userId")));

        List<Map<String, Object>> customers = new ArrayList<>(Math.min(safeLimit, allCustomers.size()));
        for (Map<String, Object> customer : allCustomers) {
            if (normalizedSegment != null && !normalizedSegment.equals(customer.get("segment"))) {
                continue;
            }
            customers.add(customer);
            if (customers.size() >= safeLimit) {
                break;
            }
        }

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("windowDays", safeWindowDays);
        response.put("totalCustomers", totalCustomers);
        response.put("segments", segments);
        response.put("customers", customers);
        log.debug("Computed customer RFM segments (windowDays={}, totalCustomers={}, filter={})",
                safeWindowDays, totalCustomers, normalizedSegment);
        return response;
    }

    private VelocityForecastComputation computeInventoryVelocityForecast(int safeWindowDays,
                                                                         int safeTargetCoverDays,
                                                                         String normalizedRiskTier,
                                                                         Long categoryId,
                                                                         String keyword) {
        LocalDate today = LocalDate.now(clock);
        LocalDateTime start = today.minusDays(safeWindowDays - 1L).atStartOfDay();
        LocalDateTime endExclusive = today.plusDays(1L).atStartOfDay();
        String escapedKeyword = escapeLikeKeyword(keyword);

        List<Map<String, Object>> rawRows = analyticsRepository.inventoryVelocityCatalog(
                start, endExclusive, categoryId, escapedKeyword);
        List<Map<String, Object>> safeRows = rawRows == null ? List.of() : rawRows;

        long outOfStockCount = 0L;
        long criticalCount = 0L;
        long lowCount = 0L;
        long healthyCount = 0L;
        long overstockCount = 0L;
        long totalRecommendedUnits = 0L;
        BigDecimal totalRecommendedCostEstimate = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

        List<Map<String, Object>> filteredItems = new ArrayList<>();
        for (Map<String, Object> row : safeRows) {
            if (row == null) {
                continue;
            }
            Long productId = mapNullableLong(row, "productId");
            if (productId == null) {
                continue;
            }
            String productName = mapString(row, "productName");
            if (productName == null || productName.isBlank()) {
                productName = "#" + productId;
            }
            String brand = mapString(row, "brand");
            Long rowCategoryId = mapNullableLong(row, "categoryId");
            String categoryName = mapString(row, "categoryName");
            if (categoryName == null || categoryName.isBlank()) {
                categoryName = rowCategoryId == null ? "Uncategorized" : "#" + rowCategoryId;
            }
            BigDecimal price = mapMoney(row, "price");
            long rawStock = mapLong(row, "stock");
            int stock = (int) Math.max(0L, Math.min(Integer.MAX_VALUE, rawStock));
            String status = mapString(row, "status");
            if (status == null || status.isBlank()) {
                status = "ACTIVE";
            }
            long unitsSoldWindow = Math.max(0L, mapLong(row, "unitsSoldWindow"));
            long activeStockAlerts = Math.max(0L, mapLong(row, "activeStockAlerts"));

            BigDecimal dailyVelocity = unitsSoldWindow == 0L
                    ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                    : BigDecimal.valueOf(unitsSoldWindow)
                            .divide(BigDecimal.valueOf(safeWindowDays), 2, RoundingMode.HALF_UP);
            BigDecimal daysOfSupply;
            if (rawStock <= 0L) {
                daysOfSupply = BigDecimal.ZERO.setScale(1, RoundingMode.HALF_UP);
            } else if (unitsSoldWindow == 0L) {
                daysOfSupply = null;
            } else {
                daysOfSupply = BigDecimal.valueOf(stock)
                        .multiply(BigDecimal.valueOf(safeWindowDays))
                        .divide(BigDecimal.valueOf(unitsSoldWindow), 1, RoundingMode.HALF_UP);
            }

            String itemRiskTier = classifyInventoryRiskTier(rawStock, unitsSoldWindow, daysOfSupply);
            switch (itemRiskTier) {
                case "OUT_OF_STOCK":
                    outOfStockCount++;
                    break;
                case "CRITICAL":
                    criticalCount++;
                    break;
                case "LOW":
                    lowCount++;
                    break;
                case "OVERSTOCK":
                    overstockCount++;
                    break;
                default:
                    healthyCount++;
                    break;
            }

            long targetUnits = unitsSoldWindow == 0L
                    ? 0L
                    : (long) Math.ceil(((double) unitsSoldWindow * (double) safeTargetCoverDays) / (double) safeWindowDays);
            long recommendedReorderQty = Math.max(0L, targetUnits - stock + activeStockAlerts);
            if (rawStock <= 0L && (unitsSoldWindow > 0L || activeStockAlerts > 0L)) {
                recommendedReorderQty = Math.max(
                        recommendedReorderQty,
                        Math.max(activeStockAlerts, MIN_OOS_REORDER_UNITS));
            }
            BigDecimal estimatedRestockValue = price
                    .multiply(BigDecimal.valueOf(recommendedReorderQty))
                    .setScale(2, RoundingMode.HALF_UP);

            totalRecommendedUnits += recommendedReorderQty;
            totalRecommendedCostEstimate = totalRecommendedCostEstimate.add(estimatedRestockValue);

            if ("ALL".equals(normalizedRiskTier) || normalizedRiskTier.equals(itemRiskTier)) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("productId", productId);
                item.put("productName", productName);
                item.put("brand", brand == null ? "" : brand);
                item.put("categoryId", rowCategoryId);
                item.put("categoryName", categoryName);
                item.put("price", price);
                item.put("stock", stock);
                item.put("status", status);
                item.put("unitsSoldWindow", unitsSoldWindow);
                item.put("dailyVelocity", dailyVelocity);
                item.put("daysOfSupply", daysOfSupply);
                item.put("activeStockAlerts", activeStockAlerts);
                item.put("riskTier", itemRiskTier);
                item.put("recommendedReorderQty", recommendedReorderQty);
                item.put("estimatedRestockValue", estimatedRestockValue);
                filteredItems.add(item);
            }
        }

        filteredItems.sort(Comparator
                .comparingInt((Map<String, Object> item) -> riskTierSortRank((String) item.get("riskTier")))
                .thenComparing((Map<String, Object> item) -> (Long) item.get("recommendedReorderQty"), Comparator.reverseOrder())
                .thenComparing((Map<String, Object> item) -> (BigDecimal) item.get("dailyVelocity"), Comparator.reverseOrder())
                .thenComparing((Map<String, Object> item) -> (Long) item.get("activeStockAlerts"), Comparator.reverseOrder())
                .thenComparing((Map<String, Object> item) -> (Long) item.get("productId")));

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("outOfStockCount", outOfStockCount);
        summary.put("criticalCount", criticalCount);
        summary.put("lowCount", lowCount);
        summary.put("healthyCount", healthyCount);
        summary.put("overstockCount", overstockCount);
        summary.put("totalRecommendedUnits", totalRecommendedUnits);
        summary.put("totalRecommendedCostEstimate", totalRecommendedCostEstimate.setScale(2, RoundingMode.HALF_UP));

        return new VelocityForecastComputation(summary, filteredItems);
    }

    private int clampVelocityWindowDays(Integer windowDays) {
        int resolved = windowDays == null ? DEFAULT_VELOCITY_WINDOW_DAYS : windowDays;
        return Math.max(MIN_VELOCITY_WINDOW_DAYS, Math.min(resolved, MAX_VELOCITY_WINDOW_DAYS));
    }

    private int clampTargetCoverDays(Integer targetCoverDays) {
        int resolved = targetCoverDays == null ? DEFAULT_TARGET_COVER_DAYS : targetCoverDays;
        return Math.max(MIN_TARGET_COVER_DAYS, Math.min(resolved, MAX_TARGET_COVER_DAYS));
    }

    private String classifyInventoryRiskTier(long rawStock, long unitsSoldWindow, BigDecimal daysOfSupply) {
        if (rawStock <= 0L) {
            return "OUT_OF_STOCK";
        }
        if (unitsSoldWindow == 0L || daysOfSupply == null) {
            return "OVERSTOCK";
        }
        if (daysOfSupply.compareTo(CRITICAL_SUPPLY_DAYS) < 0) {
            return "CRITICAL";
        }
        if (daysOfSupply.compareTo(LOW_SUPPLY_DAYS) < 0) {
            return "LOW";
        }
        if (daysOfSupply.compareTo(OVERSTOCK_SUPPLY_DAYS) > 0) {
            return "OVERSTOCK";
        }
        return "HEALTHY";
    }

    private int riskTierSortRank(String riskTier) {
        if ("OUT_OF_STOCK".equals(riskTier)) {
            return 0;
        }
        if ("CRITICAL".equals(riskTier)) {
            return 1;
        }
        if ("LOW".equals(riskTier)) {
            return 2;
        }
        if ("HEALTHY".equals(riskTier)) {
            return 3;
        }
        return 4;
    }

    private String classifyRfmSegment(long orderCount,
                                      BigDecimal netSpend,
                                      long daysSinceLastOrder,
                                      long recentCutoff,
                                      long atRiskCutoff) {
        BigDecimal safeSpend = netSpend == null ? BigDecimal.ZERO : netSpend;
        if (daysSinceLastOrder <= recentCutoff
                && ((orderCount >= 3L && safeSpend.compareTo(CHAMPION_MIN_SPEND_3_ORDERS) >= 0)
                || (orderCount >= 2L && safeSpend.compareTo(CHAMPION_MIN_SPEND_2_ORDERS) >= 0))) {
            return "CHAMPIONS";
        }
        if (orderCount >= 2L && daysSinceLastOrder <= atRiskCutoff) {
            return "LOYAL";
        }
        if (orderCount == 1L && daysSinceLastOrder <= recentCutoff) {
            return "NEW_CUSTOMERS";
        }
        if ((orderCount >= 2L && daysSinceLastOrder > atRiskCutoff)
                || (orderCount == 1L && daysSinceLastOrder > recentCutoff && daysSinceLastOrder <= atRiskCutoff)) {
            return "AT_RISK";
        }
        return "HIBERNATING";
    }

    private List<Map<String, Object>> normalizeReturnReasons(List<Map<String, Object>> rows,
                                                             long totalReturnRequests) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> result = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            if (row == null) {
                continue;
            }
            String reason = mapString(row, "reason");
            if (reason == null || reason.isBlank()) {
                reason = "Unspecified";
            }
            long count = Math.max(0L, mapLong(row, "count"));
            BigDecimal sharePct = computeCappedPercent(count, totalReturnRequests);
            BigDecimal refundedAmount = mapMoney(row, "refundedAmount");
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("reason", reason);
            item.put("count", count);
            item.put("sharePct", sharePct);
            item.put("refundedAmount", refundedAmount);
            result.add(item);
        }
        return result;
    }

    private List<Map<String, Object>> normalizeReturnedProducts(List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> result = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            if (row == null) {
                continue;
            }
            Long productId = mapNullableLong(row, "productId");
            String productName = mapString(row, "productName");
            if (productName == null || productName.isBlank()) {
                productName = "#" + productId;
            }
            String brand = mapString(row, "brand");
            if (brand == null || brand.isBlank()) {
                brand = "Unbranded";
            }
            String categoryName = mapString(row, "categoryName");
            if (categoryName == null || categoryName.isBlank()) {
                categoryName = "Uncategorized";
            }
            long returnedUnits = Math.max(0L, mapLong(row, "returnedUnits"));
            long soldUnits = Math.max(0L, mapLong(row, "soldUnits"));
            BigDecimal returnRatePct = computeCappedPercent(returnedUnits, soldUnits);
            BigDecimal refundedValue = mapMoney(row, "refundedValue");

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("productId", productId);
            item.put("productName", productName);
            item.put("brand", brand);
            item.put("categoryName", categoryName);
            item.put("returnedUnits", returnedUnits);
            item.put("soldUnits", soldUnits);
            item.put("returnRatePct", returnRatePct);
            item.put("refundedValue", refundedValue);
            result.add(item);
        }
        return result;
    }

    private BigDecimal computeCappedPercent(long numerator, long denominator) {
        if (denominator <= 0L || numerator <= 0L) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        BigDecimal hundred = BigDecimal.valueOf(100L).setScale(2, RoundingMode.HALF_UP);
        BigDecimal computed = BigDecimal.valueOf(numerator)
                .multiply(BigDecimal.valueOf(100L))
                .divide(BigDecimal.valueOf(denominator), 2, RoundingMode.HALF_UP);
        return computed.compareTo(hundred) > 0 ? hundred : computed;
    }

    private String escapeLikeKeyword(String keyword) {
        if (keyword == null) {
            return null;
        }
        String trimmed = keyword.trim().toLowerCase(Locale.ROOT);
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed
                .replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
    }

    private Map<String, Object> buildPeriodComparison(PeriodMetrics current, PeriodMetrics previous) {
        Map<String, Object> deltaPercent = new LinkedHashMap<>();
        deltaPercent.put("netRevenue", computeDeltaPercent(current.netRevenue, previous.netRevenue));
        deltaPercent.put("paidOrders", computeDeltaPercent(BigDecimal.valueOf(current.paidOrders), BigDecimal.valueOf(previous.paidOrders)));
        deltaPercent.put("averageOrderValue", computeDeltaPercent(current.averageOrderValue, previous.averageOrderValue));
        deltaPercent.put("refundedAmount", computeDeltaPercent(current.refundedAmount, previous.refundedAmount));

        Map<String, Object> comparison = new LinkedHashMap<>();
        comparison.put("current", current.toMap());
        comparison.put("previous", previous.toMap());
        comparison.put("deltaPercent", deltaPercent);
        return comparison;
    }

    private BigDecimal computeDeltaPercent(BigDecimal current, BigDecimal previous) {
        if (previous == null || previous.compareTo(BigDecimal.ZERO) == 0) {
            return null;
        }
        BigDecimal safeCurrent = current == null ? BigDecimal.ZERO : current;
        return safeCurrent.subtract(previous)
                .multiply(BigDecimal.valueOf(100L))
                .divide(previous, 2, RoundingMode.HALF_UP);
    }

    private PeriodMetrics toPeriodMetrics(Map<String, Object> row) {
        long paidOrders = mapLong(row, "paidOrders");
        BigDecimal netRevenue = mapMoney(row, "netRevenue");
        BigDecimal refundedAmount = mapMoney(row, "refundedAmount");
        BigDecimal averageOrderValue = paidOrders <= 0
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : netRevenue.divide(BigDecimal.valueOf(paidOrders), 2, RoundingMode.HALF_UP);
        return new PeriodMetrics(netRevenue, paidOrders, averageOrderValue, refundedAmount);
    }

    private List<Map<String, Object>> normalizeCategoryBreakdown(List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> list = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            if (row == null) {
                continue;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("categoryId", mapNullableLong(row, "categoryId"));
            String categoryName = mapString(row, "categoryName");
            item.put("categoryName", categoryName == null || categoryName.isBlank() ? "Uncategorized" : categoryName);
            item.put("orders", mapLong(row, "orders"));
            item.put("quantity", mapLong(row, "quantity"));
            item.put("revenue", mapMoney(row, "revenue"));
            list.add(item);
        }
        return list;
    }

    private List<Map<String, Object>> normalizeBrandBreakdown(List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> list = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            if (row == null) {
                continue;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            String brand = mapString(row, "brand");
            item.put("brand", brand == null || brand.isBlank() ? "Unbranded" : brand);
            item.put("orders", mapLong(row, "orders"));
            item.put("quantity", mapLong(row, "quantity"));
            item.put("revenue", mapMoney(row, "revenue"));
            list.add(item);
        }
        return list;
    }

    private Map<String, Object> buildRepeatBuyerStats(Map<String, Object> row) {
        long uniqueBuyers = mapLong(row, "uniqueBuyers");
        long repeatBuyers = mapLong(row, "repeatBuyers");
        BigDecimal repeatBuyerRate = uniqueBuyers <= 0
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : BigDecimal.valueOf(repeatBuyers * 100L)
                        .divide(BigDecimal.valueOf(uniqueBuyers), 2, RoundingMode.HALF_UP);
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("uniqueBuyers", uniqueBuyers);
        stats.put("repeatBuyers", repeatBuyers);
        stats.put("repeatBuyerRate", repeatBuyerRate);
        return stats;
    }

    private Map<String, Object> buildOrderFunnel(Map<String, Object> row) {
        Map<String, Object> funnel = new LinkedHashMap<>();
        funnel.put("created", mapLong(row, "createdCount"));
        funnel.put("paid", mapLong(row, "paidCount"));
        funnel.put("shipped", mapLong(row, "shippedCount"));
        funnel.put("completed", mapLong(row, "completedCount"));
        funnel.put("cancelled", mapLong(row, "cancelledCount"));
        funnel.put("refunded", mapLong(row, "refundedCount"));
        funnel.put("avgHoursToShip", mapNullableDecimal(row, "avgHoursToShip"));
        return funnel;
    }

    private List<Map<String, Object>> normalizeCouponRoi(List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        BigDecimal hundred = BigDecimal.valueOf(100L).setScale(2, RoundingMode.HALF_UP);
        List<Map<String, Object>> list = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            if (row == null) {
                continue;
            }
            long claimed = mapLong(row, "claimed");
            long redeemed = mapLong(row, "redeemed");
            BigDecimal redemptionRate;
            if (claimed <= 0) {
                redemptionRate = redeemed > 0
                        ? hundred
                        : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
            } else {
                BigDecimal computed = BigDecimal.valueOf(redeemed * 100L)
                        .divide(BigDecimal.valueOf(claimed), 2, RoundingMode.HALF_UP);
                redemptionRate = computed.compareTo(hundred) > 0 ? hundred : computed;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("couponId", mapNullableLong(row, "couponId"));
            String name = mapString(row, "name");
            item.put("name", name == null || name.isBlank() ? "#" + item.get("couponId") : name);
            String code = mapString(row, "code");
            item.put("code", code == null || code.isBlank() ? null : code);
            item.put("claimed", claimed);
            item.put("redeemed", redeemed);
            item.put("redemptionRate", redemptionRate);
            item.put("attributedRevenue", mapMoney(row, "attributedRevenue"));
            item.put("discountCost", mapMoney(row, "discountCost"));
            item.put("netRevenue", mapMoney(row, "netRevenue"));
            list.add(item);
        }
        return list;
    }

    private List<Map<String, Object>> normalizeStockAlertDemand(List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> list = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            if (row == null) {
                continue;
            }
            Long productId = mapNullableLong(row, "productId");
            String productName = mapString(row, "productName");
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("productId", productId);
            item.put("productName", productName == null || productName.isBlank() ? "#" + productId : productName);
            item.put("stock", Math.max(0L, mapLong(row, "stock")));
            item.put("activeAlerts", mapLong(row, "activeAlerts"));
            list.add(item);
        }
        return list;
    }

    private List<Map<String, Object>> normalizeAbandonedCartProducts(List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> list = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            if (row == null) {
                continue;
            }
            Long productId = mapNullableLong(row, "productId");
            String productName = mapString(row, "productName");
            String sku = mapString(row, "sku");
            String brand = mapString(row, "brand");
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("productId", productId);
            item.put("productName", productName == null || productName.isBlank() ? "#" + productId : productName);
            item.put("sku", sku == null || sku.isBlank() ? null : sku);
            item.put("brand", brand == null || brand.isBlank() ? null : brand);
            item.put("stock", Math.max(0L, mapLong(row, "stock")));
            item.put("price", mapMoney(row, "price"));
            item.put("cartUsers", mapLong(row, "cartUsers"));
            item.put("totalQuantity", mapLong(row, "totalQuantity"));
            item.put("potentialRevenue", mapMoney(row, "potentialRevenue"));
            list.add(item);
        }
        return list;
    }

    private List<Map<String, Object>> buildSalesTrend(DateRange range, List<Map<String, Object>> rows) {
        Map<String, Map<String, Object>> byDate = new LinkedHashMap<>();
        if (rows != null) {
            for (Map<String, Object> row : rows) {
                if (row == null) {
                    continue;
                }
                String dateKey = normalizeDateKey(mapValue(row, "trendDate"));
                if (dateKey != null) {
                    byDate.put(dateKey, row);
                }
            }
        }
        List<Map<String, Object>> trend = new ArrayList<>(range.getDays());
        for (int offset = 0; offset < range.getDays(); offset++) {
            String dateKey = range.getStartDate().plusDays(offset).toString();
            Map<String, Object> row = byDate.get(dateKey);
            Map<String, Object> point = new LinkedHashMap<>();
            point.put("date", dateKey);
            point.put("orders", row == null ? 0L : mapLong(row, "orderCount"));
            point.put("revenue", row == null ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP) : mapMoney(row, "revenue"));
            trend.add(point);
        }
        return trend;
    }

    private LocalDate parseDate(String text, String fieldName) {
        try {
            return LocalDate.parse(text.trim());
        } catch (DateTimeParseException ex) {
            throw new IllegalArgumentException(fieldName + " must use YYYY-MM-DD format", ex);
        }
    }

    private String normalizeDateKey(Object value) {
        if (value == null) {
            return null;
        }
        String raw = String.valueOf(value).trim();
        if (raw.length() >= 10) {
            return raw.substring(0, 10);
        }
        return raw.isEmpty() ? null : raw;
    }

    private Object mapValue(Map<String, Object> row, String key) {
        if (row == null || row.isEmpty()) {
            return null;
        }
        if (row.containsKey(key)) {
            return row.get(key);
        }
        String lower = key.toLowerCase(Locale.ROOT);
        if (row.containsKey(lower)) {
            return row.get(lower);
        }
        String upper = key.toUpperCase(Locale.ROOT);
        if (row.containsKey(upper)) {
            return row.get(upper);
        }
        for (Map.Entry<String, Object> entry : row.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase(key)) {
                return entry.getValue();
            }
        }
        return null;
    }

    private long mapLong(Map<String, Object> row, String key) {
        Object value = mapValue(row, key);
        if (value instanceof Number) {
            return ((Number) value).longValue();
        }
        if (value instanceof String && !((String) value).isBlank()) {
            try {
                return Long.parseLong(((String) value).trim());
            } catch (NumberFormatException ignored) {
                return 0L;
            }
        }
        return 0L;
    }

    private Long mapNullableLong(Map<String, Object> row, String key) {
        Object value = mapValue(row, key);
        if (value == null) {
            return null;
        }
        if (value instanceof Number) {
            return ((Number) value).longValue();
        }
        String raw = String.valueOf(value).trim();
        if (raw.isEmpty()) {
            return null;
        }
        try {
            return Long.parseLong(raw);
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    private BigDecimal mapMoney(Map<String, Object> row, String key) {
        Object value = mapValue(row, key);
        if (value instanceof BigDecimal) {
            return ((BigDecimal) value).setScale(2, RoundingMode.HALF_UP);
        }
        if (value instanceof Number) {
            return BigDecimal.valueOf(((Number) value).doubleValue()).setScale(2, RoundingMode.HALF_UP);
        }
        if (value instanceof String && !((String) value).isBlank()) {
            try {
                return new BigDecimal(((String) value).trim()).setScale(2, RoundingMode.HALF_UP);
            } catch (NumberFormatException ignored) {
                return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
            }
        }
        return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal mapNullableDecimal(Map<String, Object> row, String key) {
        Object value = mapValue(row, key);
        if (value == null) {
            return null;
        }
        if (value instanceof BigDecimal) {
            return ((BigDecimal) value).setScale(2, RoundingMode.HALF_UP);
        }
        if (value instanceof Number) {
            return BigDecimal.valueOf(((Number) value).doubleValue()).setScale(2, RoundingMode.HALF_UP);
        }
        String raw = String.valueOf(value).trim();
        if (raw.isEmpty()) {
            return null;
        }
        try {
            return new BigDecimal(raw).setScale(2, RoundingMode.HALF_UP);
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    private String mapString(Map<String, Object> row, String key) {
        Object value = mapValue(row, key);
        return value == null ? null : String.valueOf(value).trim();
    }

    private LocalDateTime mapLocalDateTime(Map<String, Object> row, String key) {
        Object value = mapValue(row, key);
        if (value == null) {
            return null;
        }
        if (value instanceof LocalDateTime) {
            return (LocalDateTime) value;
        }
        if (value instanceof Timestamp) {
            return ((Timestamp) value).toLocalDateTime();
        }
        if (value instanceof OffsetDateTime) {
            return ((OffsetDateTime) value).toLocalDateTime();
        }
        if (value instanceof java.util.Date) {
            return new Timestamp(((java.util.Date) value).getTime()).toLocalDateTime();
        }
        String raw = String.valueOf(value).trim();
        if (raw.isEmpty()) {
            return null;
        }
        try {
            return LocalDateTime.parse(raw);
        } catch (DateTimeParseException firstEx) {
            log.debug("Analytics timestamp '{}' is not ISO LocalDateTime; trying fallback formats", raw);
        }
        try {
            return OffsetDateTime.parse(raw).toLocalDateTime();
        } catch (DateTimeParseException secondEx) {
            log.debug("Analytics timestamp '{}' is not OffsetDateTime; trying SQL timestamp format", raw);
        }
        try {
            String trimmedFraction = raw.contains(".") ? raw.substring(0, raw.indexOf('.')) : raw;
            return LocalDateTime.parse(trimmedFraction, SQL_TIMESTAMP_FORMATTER);
        } catch (DateTimeParseException thirdEx) {
            log.debug("Unable to parse analytics timestamp '{}': {}", raw, thirdEx.getMessage());
            return null;
        }
    }

    public static final class VelocityForecastExportData {
        private final int windowDays;
        private final int targetCoverDays;
        private final long total;
        private final int returned;
        private final int limit;
        private final boolean truncated;
        private final List<Map<String, Object>> rows;

        public VelocityForecastExportData(int windowDays,
                                          int targetCoverDays,
                                          long total,
                                          int returned,
                                          int limit,
                                          boolean truncated,
                                          List<Map<String, Object>> rows) {
            this.windowDays = windowDays;
            this.targetCoverDays = targetCoverDays;
            this.total = total;
            this.returned = returned;
            this.limit = limit;
            this.truncated = truncated;
            this.rows = rows == null ? List.of() : rows;
        }

        public int getWindowDays() {
            return windowDays;
        }

        public int getTargetCoverDays() {
            return targetCoverDays;
        }

        public long getTotal() {
            return total;
        }

        public int getReturned() {
            return returned;
        }

        public int getLimit() {
            return limit;
        }

        public boolean isTruncated() {
            return truncated;
        }

        public List<Map<String, Object>> getRows() {
            return rows;
        }
    }

    private static final class VelocityForecastComputation {
        private final Map<String, Object> summary;
        private final List<Map<String, Object>> filteredItems;

        private VelocityForecastComputation(Map<String, Object> summary,
                                            List<Map<String, Object>> filteredItems) {
            this.summary = summary;
            this.filteredItems = filteredItems;
        }
    }

    private static final class SegmentAccumulator {
        private final String segment;
        private long userCount = 0L;
        private long totalOrders = 0L;
        private BigDecimal totalNetSpend = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

        private SegmentAccumulator(String segment) {
            this.segment = segment;
        }
    }

    public static final class DateRange {
        private final LocalDate startDate;
        private final LocalDate endDate;
        private final int days;

        public DateRange(LocalDate startDate, LocalDate endDate, int days) {
            this.startDate = startDate;
            this.endDate = endDate;
            this.days = days;
        }

        public LocalDate getStartDate() {
            return startDate;
        }

        public LocalDate getEndDate() {
            return endDate;
        }

        public int getDays() {
            return days;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("startDate", startDate.toString());
            map.put("endDate", endDate.toString());
            map.put("days", days);
            return map;
        }
    }

    private static final class PeriodMetrics {
        private final BigDecimal netRevenue;
        private final long paidOrders;
        private final BigDecimal averageOrderValue;
        private final BigDecimal refundedAmount;

        private PeriodMetrics(BigDecimal netRevenue,
                              long paidOrders,
                              BigDecimal averageOrderValue,
                              BigDecimal refundedAmount) {
            this.netRevenue = netRevenue;
            this.paidOrders = paidOrders;
            this.averageOrderValue = averageOrderValue;
            this.refundedAmount = refundedAmount;
        }

        private Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("netRevenue", netRevenue);
            map.put("paidOrders", paidOrders);
            map.put("averageOrderValue", averageOrderValue);
            map.put("refundedAmount", refundedAmount);
            return map;
        }
    }

    private static final class CachedAnalyticsEntry {
        private final Map<String, Object> payload;
        private final long expiresAtMs;

        private CachedAnalyticsEntry(Map<String, Object> payload, long expiresAtMs) {
            this.payload = payload;
            this.expiresAtMs = expiresAtMs;
        }
    }
}
