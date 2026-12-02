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
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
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
