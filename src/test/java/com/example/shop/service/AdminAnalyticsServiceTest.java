package com.example.shop.service;

import com.example.shop.repository.AdminAnalyticsRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AdminAnalyticsServiceTest {
    private AdminAnalyticsRepository analyticsRepository;
    private AdminAnalyticsService service;

    @BeforeEach
    void setUp() {
        analyticsRepository = mock(AdminAnalyticsRepository.class);
        service = new AdminAnalyticsService(analyticsRepository);
        service.setClock(Clock.fixed(Instant.parse("2026-06-15T12:00:00Z"), ZoneOffset.UTC));
    }

    @Test
    void resolveDateRangeSupportsDefaultUpTo365DaysAndCustomRangeValidation() {
        AdminAnalyticsService.DateRange defaultRange = service.resolveDateRange(null, null, null);
        assertEquals(LocalDate.of(2026, 6, 9), defaultRange.getStartDate());
        assertEquals(LocalDate.of(2026, 6, 15), defaultRange.getEndDate());
        assertEquals(7, defaultRange.getDays());

        AdminAnalyticsService.DateRange clampedDays = service.resolveDateRange(500, null, null);
        assertEquals(365, clampedDays.getDays());

        AdminAnalyticsService.DateRange customRange = service.resolveDateRange(null, "2026-06-01", "2026-06-10");
        assertEquals(LocalDate.of(2026, 6, 1), customRange.getStartDate());
        assertEquals(LocalDate.of(2026, 6, 10), customRange.getEndDate());
        assertEquals(10, customRange.getDays());

        assertThrows(IllegalArgumentException.class, () -> service.resolveDateRange(null, "2026-06-10", "2026-06-01"));
        assertThrows(IllegalArgumentException.class, () -> service.resolveDateRange(null, "2025-01-01", "2026-06-01"));
        assertThrows(IllegalArgumentException.class, () -> service.resolveDateRange(null, "bad-date", "2026-06-01"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void buildDashboardAnalyticsComputesComparisonBreakdownsRepeatBuyersAndFilledTrend() {
        LocalDateTime currentStart = LocalDate.of(2026, 6, 13).atStartOfDay();
        LocalDateTime currentEnd = LocalDate.of(2026, 6, 16).atStartOfDay();
        LocalDateTime prevStart = LocalDate.of(2026, 6, 10).atStartOfDay();
        LocalDateTime prevEnd = currentStart;

        when(analyticsRepository.periodMetrics(eq(currentStart), eq(currentEnd))).thenReturn(Map.of(
                "paidOrders", 4L,
                "netRevenue", new BigDecimal("600.00"),
                "refundedAmount", new BigDecimal("50.00")
        ));
        when(analyticsRepository.periodMetrics(eq(prevStart), eq(prevEnd))).thenReturn(Map.of(
                "paidOrders", 2L,
                "netRevenue", new BigDecimal("400.00"),
                "refundedAmount", BigDecimal.ZERO
        ));
        when(analyticsRepository.categoryRevenueBreakdown(eq(currentStart), eq(currentEnd), eq(10))).thenReturn(List.of(
                Map.of("categoryId", 11L, "categoryName", "Dog Food", "orders", 3L, "quantity", 5L, "revenue", new BigDecimal("450.00"))
        ));
        when(analyticsRepository.brandRevenueBreakdown(eq(currentStart), eq(currentEnd), eq(10))).thenReturn(List.of(
                Map.of("brand", "PawPure", "orders", 4L, "quantity", 6L, "revenue", new BigDecimal("600.00"))
        ));
        when(analyticsRepository.repeatBuyerStats(eq(currentStart), eq(currentEnd))).thenReturn(Map.of(
                "uniqueBuyers", 4L,
                "repeatBuyers", 1L
        ));
        when(analyticsRepository.orderFunnel(eq(currentStart), eq(currentEnd))).thenReturn(Map.of(
                "createdCount", 6L,
                "paidCount", 4L,
                "shippedCount", 3L,
                "completedCount", 2L,
                "cancelledCount", 1L,
                "refundedCount", 1L,
                "avgHoursToShip", new BigDecimal("14.25")
        ));
        when(analyticsRepository.couponRoi(eq(currentStart), eq(currentEnd), eq(10))).thenReturn(List.of(
                Map.of(
                        "couponId", 5L,
                        "name", "Summer 20%",
                        "code", "SUMMER20",
                        "claimed", 10L,
                        "redeemed", 4L,
                        "attributedRevenue", new BigDecimal("500.00"),
                        "discountCost", new BigDecimal("100.00"),
                        "netRevenue", new BigDecimal("400.00")
                )
        ));
        when(analyticsRepository.topStockAlertDemand(eq(10))).thenReturn(List.of(
                Map.of("productId", 88L, "productName", "Grain-Free Kibble", "stock", 0, "activeAlerts", 7L)
        ));
        LocalDateTime expectedCutoff = LocalDateTime.of(2026, 6, 14, 12, 0);
        when(analyticsRepository.abandonedCartOverview(eq(expectedCutoff))).thenReturn(Map.of(
                "abandonedCartCount", 3L,
                "abandonedItemCount", 7L,
                "abandonedValue", new BigDecimal("845.50")
        ));
        when(analyticsRepository.topAbandonedCartProducts(eq(expectedCutoff), eq(10))).thenReturn(List.of(
                Map.of(
                        "productId", 88L,
                        "productName", "Grain-Free Kibble",
                        "brand", "PawPure",
                        "stock", 12,
                        "price", new BigDecimal("120.50"),
                        "cartUsers", 2L,
                        "totalQuantity", 5L,
                        "potentialRevenue", new BigDecimal("602.50")
                )
        ));
        when(analyticsRepository.salesTrend(eq(currentStart), eq(currentEnd))).thenReturn(List.of(
                Map.of("trendDate", "2026-06-14", "orderCount", 2L, "revenue", new BigDecimal("350.00"))
        ));

        Map<String, Object> analytics = service.buildDashboardAnalytics(null, "2026-06-13", "2026-06-15");

        Map<String, Object> dateRange = (Map<String, Object>) analytics.get("dateRange");
        assertEquals("2026-06-13", dateRange.get("startDate"));
        assertEquals("2026-06-15", dateRange.get("endDate"));
        assertEquals(3, dateRange.get("days"));

        Map<String, Object> comparison = (Map<String, Object>) analytics.get("periodComparison");
        Map<String, Object> current = (Map<String, Object>) comparison.get("current");
        Map<String, Object> delta = (Map<String, Object>) comparison.get("deltaPercent");
        assertEquals(new BigDecimal("150.00"), current.get("averageOrderValue"));
        assertEquals(new BigDecimal("50.00"), delta.get("netRevenue"));
        assertEquals(new BigDecimal("100.00"), delta.get("paidOrders"));
        assertEquals(new BigDecimal("-25.00"), delta.get("averageOrderValue"));
        assertNull(delta.get("refundedAmount"));

        List<Map<String, Object>> categories = (List<Map<String, Object>>) analytics.get("categoryRevenueBreakdown");
        assertEquals(1, categories.size());
        assertEquals("Dog Food", categories.get(0).get("categoryName"));
        assertEquals(new BigDecimal("450.00"), categories.get(0).get("revenue"));

        List<Map<String, Object>> brands = (List<Map<String, Object>>) analytics.get("brandRevenueBreakdown");
        assertEquals(1, brands.size());
        assertEquals("PawPure", brands.get(0).get("brand"));

        Map<String, Object> repeatBuyers = (Map<String, Object>) analytics.get("repeatBuyerStats");
        assertEquals(4L, repeatBuyers.get("uniqueBuyers"));
        assertEquals(1L, repeatBuyers.get("repeatBuyers"));
        assertEquals(new BigDecimal("25.00"), repeatBuyers.get("repeatBuyerRate"));

        Map<String, Object> orderFunnel = (Map<String, Object>) analytics.get("orderFunnel");
        assertEquals(6L, orderFunnel.get("created"));
        assertEquals(4L, orderFunnel.get("paid"));
        assertEquals(3L, orderFunnel.get("shipped"));
        assertEquals(2L, orderFunnel.get("completed"));
        assertEquals(1L, orderFunnel.get("cancelled"));
        assertEquals(1L, orderFunnel.get("refunded"));
        assertEquals(new BigDecimal("14.25"), orderFunnel.get("avgHoursToShip"));

        List<Map<String, Object>> couponRoi = (List<Map<String, Object>>) analytics.get("couponRoi");
        assertEquals(1, couponRoi.size());
        assertEquals(5L, couponRoi.get(0).get("couponId"));
        assertEquals("SUMMER20", couponRoi.get(0).get("code"));
        assertEquals(new BigDecimal("40.00"), couponRoi.get(0).get("redemptionRate"));
        assertEquals(new BigDecimal("400.00"), couponRoi.get(0).get("netRevenue"));

        List<Map<String, Object>> stockAlertDemand = (List<Map<String, Object>>) analytics.get("topStockAlertDemand");
        assertEquals(1, stockAlertDemand.size());
        assertEquals(88L, stockAlertDemand.get(0).get("productId"));
        assertEquals("Grain-Free Kibble", stockAlertDemand.get(0).get("productName"));
        assertEquals(0L, stockAlertDemand.get(0).get("stock"));
        assertEquals(7L, stockAlertDemand.get(0).get("activeAlerts"));

        List<Map<String, Object>> trend = (List<Map<String, Object>>) analytics.get("salesTrend");
        assertEquals(3, trend.size());
        assertEquals("2026-06-13", trend.get(0).get("date"));
        assertEquals(0L, trend.get(0).get("orders"));
        assertEquals("2026-06-14", trend.get(1).get("date"));
        assertEquals(2L, trend.get(1).get("orders"));
        assertEquals(new BigDecimal("350.00"), trend.get(1).get("revenue"));
        assertEquals("2026-06-15", trend.get(2).get("date"));
        assertEquals(0L, trend.get(2).get("orders"));

        Map<String, Object> abandoned = (Map<String, Object>) analytics.get("abandonedCartInsights");
        assertEquals(24, abandoned.get("staleHours"));
        assertEquals(3L, abandoned.get("abandonedCartCount"));
        assertEquals(7L, abandoned.get("abandonedItemCount"));
        assertEquals(new BigDecimal("845.50"), abandoned.get("abandonedValue"));
        List<Map<String, Object>> abandonedProducts = (List<Map<String, Object>>) abandoned.get("topProducts");
        assertEquals(1, abandonedProducts.size());
        assertEquals(88L, abandonedProducts.get(0).get("productId"));
        assertEquals("Grain-Free Kibble", abandonedProducts.get(0).get("productName"));
        assertNull(abandonedProducts.get(0).get("sku"));
        assertEquals("PawPure", abandonedProducts.get(0).get("brand"));
        assertEquals(12L, abandonedProducts.get(0).get("stock"));
        assertEquals(new BigDecimal("120.50"), abandonedProducts.get(0).get("price"));
        assertEquals(2L, abandonedProducts.get(0).get("cartUsers"));
        assertEquals(5L, abandonedProducts.get(0).get("totalQuantity"));
        assertEquals(new BigDecimal("602.50"), abandonedProducts.get(0).get("potentialRevenue"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void getAbandonedCartInsightsClampsStaleHoursAndLimit() {
        LocalDateTime minCutoff = LocalDateTime.of(2026, 6, 15, 11, 0);
        LocalDateTime maxCutoff = LocalDateTime.of(2026, 6, 15, 12, 0).minusHours(720);
        LocalDateTime defaultCutoff = LocalDateTime.of(2026, 6, 14, 12, 0);

        when(analyticsRepository.abandonedCartOverview(eq(minCutoff))).thenReturn(Map.of(
                "abandonedCartCount", 1L, "abandonedItemCount", 2L, "abandonedValue", new BigDecimal("99.00")));
        when(analyticsRepository.topAbandonedCartProducts(eq(minCutoff), eq(1))).thenReturn(List.of());
        when(analyticsRepository.abandonedCartOverview(eq(maxCutoff))).thenReturn(Map.of());
        when(analyticsRepository.topAbandonedCartProducts(eq(maxCutoff), eq(50))).thenReturn(List.of());
        when(analyticsRepository.abandonedCartOverview(eq(defaultCutoff))).thenReturn(Map.of());
        when(analyticsRepository.topAbandonedCartProducts(eq(defaultCutoff), eq(10))).thenReturn(List.of());

        Map<String, Object> lowClamped = service.getAbandonedCartInsights(0, 0);
        assertEquals(1, lowClamped.get("staleHours"));
        assertEquals(1L, lowClamped.get("abandonedCartCount"));

        Map<String, Object> highClamped = service.getAbandonedCartInsights(9999, 500);
        assertEquals(720, highClamped.get("staleHours"));
        assertEquals(0L, highClamped.get("abandonedCartCount"));
        assertEquals(new BigDecimal("0.00"), highClamped.get("abandonedValue"));

        Map<String, Object> defaults = service.getAbandonedCartInsights((Integer) null, (Integer) null);
        assertEquals(24, defaults.get("staleHours"));
        assertEquals(List.of(), (List<Map<String, Object>>) defaults.get("topProducts"));
    }

    @Test
    void buildDashboardAnalyticsCachesResultsWithinShortTtlAndRefreshesAfterExpiry() {
        LocalDateTime currentStart = LocalDate.of(2026, 6, 13).atStartOfDay();
        LocalDateTime currentEnd = LocalDate.of(2026, 6, 16).atStartOfDay();
        when(analyticsRepository.periodMetrics(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
                .thenReturn(Map.of("paidOrders", 2L, "netRevenue", new BigDecimal("200.00"), "refundedAmount", BigDecimal.ZERO));
        when(analyticsRepository.categoryRevenueBreakdown(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any(), eq(10)))
                .thenReturn(List.of());
        when(analyticsRepository.brandRevenueBreakdown(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any(), eq(10)))
                .thenReturn(List.of());
        when(analyticsRepository.repeatBuyerStats(eq(currentStart), eq(currentEnd))).thenReturn(Map.of());
        when(analyticsRepository.orderFunnel(eq(currentStart), eq(currentEnd))).thenReturn(Map.of());
        when(analyticsRepository.couponRoi(eq(currentStart), eq(currentEnd), eq(10))).thenReturn(List.of());
        when(analyticsRepository.topStockAlertDemand(eq(10))).thenReturn(List.of());
        when(analyticsRepository.abandonedCartOverview(org.mockito.ArgumentMatchers.any())).thenReturn(Map.of());
        when(analyticsRepository.topAbandonedCartProducts(org.mockito.ArgumentMatchers.any(), eq(10))).thenReturn(List.of());
        when(analyticsRepository.salesTrend(eq(currentStart), eq(currentEnd))).thenReturn(List.of());

        service.buildDashboardAnalytics(null, "2026-06-13", "2026-06-15");
        service.buildDashboardAnalytics(null, "2026-06-13", "2026-06-15");

        org.mockito.Mockito.verify(analyticsRepository, org.mockito.Mockito.times(1))
                .orderFunnel(eq(currentStart), eq(currentEnd));

        service.setClock(Clock.fixed(Instant.parse("2026-06-15T12:01:00Z"), ZoneOffset.UTC));
        service.buildDashboardAnalytics(null, "2026-06-13", "2026-06-15");

        org.mockito.Mockito.verify(analyticsRepository, org.mockito.Mockito.times(2))
                .orderFunnel(eq(currentStart), eq(currentEnd));
    }

    @Test
    void remindAbandonedCartsSupportsDryRunEmailDispatchAnd24HourCooldown() {
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);
        AdminAnalyticsService remindService = new AdminAnalyticsService(analyticsRepository, emailService, null);
        remindService.setClock(Clock.fixed(Instant.parse("2026-06-15T12:00:00Z"), ZoneOffset.UTC));

        LocalDateTime cutoff = LocalDateTime.of(2026, 6, 14, 12, 0);
        List<Map<String, Object>> candidates = List.of(
                Map.of("userId", 10L, "username", "alice", "email", "alice@example.com",
                        "itemCount", 2L, "cartValue", new BigDecimal("250.00"), "topProductName", "Kibble"),
                Map.of("userId", 11L, "username", "bob", "email", "bob@example.com",
                        "itemCount", 1L, "cartValue", new BigDecimal("99.00"), "topProductName", "Catnip")
        );
        when(analyticsRepository.findStaleAbandonedCartUsers(eq(cutoff), org.mockito.ArgumentMatchers.anyInt()))
                .thenReturn(candidates);
        when(emailService.trySendAbandonedCartReminderEmail(
                anyString(),
                anyString(),
                anyInt(),
                any(BigDecimal.class),
                anyString(),
                any(Runnable.class)))
                .thenReturn(true);

        Map<String, Object> dryRun = remindService.remindAbandonedCarts(24, 10, true);
        assertEquals(true, dryRun.get("dryRun"));
        assertEquals(2, dryRun.get("eligibleCount"));
        assertEquals(0, dryRun.get("sent"));
        verifyNoInteractions(emailService);

        Map<String, Object> firstRun = remindService.remindAbandonedCarts(24, 10, false);
        assertEquals(false, firstRun.get("dryRun"));
        assertEquals(2, firstRun.get("eligibleCount"));
        assertEquals(2, firstRun.get("sent"));
        assertEquals(0, firstRun.get("skippedCooldown"));

        Map<String, Object> secondRun = remindService.remindAbandonedCarts(24, 10, false);
        assertEquals(0, secondRun.get("eligibleCount"));
        assertEquals(0, secondRun.get("sent"));
        assertEquals(2, secondRun.get("skippedCooldown"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void remindAbandonedCartsReleasesLocalAndRedisCooldownWhenAsyncEmailFails() {
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);
        StringRedisTemplate redisTemplate = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOps = mock(ValueOperations.class);
        ObjectProvider<StringRedisTemplate> redisProvider = mock(ObjectProvider.class);
        when(redisProvider.getIfAvailable()).thenReturn(redisTemplate);
        when(redisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.setIfAbsent(eq("shop:abandoned-cart:remind:user:10"), eq("1"), eq(Duration.ofHours(24))))
                .thenReturn(Boolean.TRUE, Boolean.TRUE);

        AdminAnalyticsService remindService = new AdminAnalyticsService(analyticsRepository, emailService, redisProvider);
        remindService.setClock(Clock.fixed(Instant.parse("2026-06-15T12:00:00Z"), ZoneOffset.UTC));

        LocalDateTime cutoff = LocalDateTime.of(2026, 6, 14, 12, 0);
        when(analyticsRepository.findStaleAbandonedCartUsers(eq(cutoff), anyInt())).thenReturn(List.of(
                Map.of("userId", 10L, "username", "alice", "email", "alice@example.com",
                        "itemCount", 2L, "cartValue", new BigDecimal("250.00"), "topProductName", "Kibble")
        ));

        ArgumentCaptor<Runnable> onFailureCaptor = ArgumentCaptor.forClass(Runnable.class);
        when(emailService.trySendAbandonedCartReminderEmail(
                eq("alice@example.com"), eq("alice"), eq(2), eq(new BigDecimal("250.00")), eq("Kibble"),
                onFailureCaptor.capture()))
                .thenReturn(true);

        Map<String, Object> firstRun = remindService.remindAbandonedCarts(24, 10, false);
        assertEquals(1, firstRun.get("sent"));

        // Simulate async SMTP failure firing the callback
        onFailureCaptor.getValue().run();
        verify(redisTemplate).delete("shop:abandoned-cart:remind:user:10");

        // User is eligible again immediately after async failure released the cooldown
        Map<String, Object> retryRun = remindService.remindAbandonedCarts(24, 10, false);
        assertEquals(1, retryRun.get("eligibleCount"));
        assertEquals(1, retryRun.get("sent"));
        assertEquals(0, retryRun.get("skippedCooldown"));
    }

    @Test
    void scheduledAbandonedCartRemindersIsConfigGatedAndUsesSchedulerLease() {
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        SchedulerLeaseService leaseService = mock(SchedulerLeaseService.class);

        when(runtimeConfig.getBoolean(AdminAnalyticsService.AUTO_REMIND_ENABLED_KEY, false)).thenReturn(false);
        AdminAnalyticsService scheduledService = new AdminAnalyticsService(
                analyticsRepository, emailService, null, runtimeConfig, leaseService);
        scheduledService.setClock(Clock.fixed(Instant.parse("2026-06-15T12:00:00Z"), ZoneOffset.UTC));

        // Disabled by default -> no lease, no repository query, no emails
        scheduledService.scheduledAbandonedCartReminders();
        verifyNoInteractions(leaseService);
        verifyNoInteractions(analyticsRepository);
        verifyNoInteractions(emailService);

        // Enable auto-remind, but lease is held by another pod -> skips reminder query
        when(runtimeConfig.getBoolean(AdminAnalyticsService.AUTO_REMIND_ENABLED_KEY, false)).thenReturn(true);
        when(runtimeConfig.getInt(AdminAnalyticsService.AUTO_REMIND_STALE_HOURS_KEY, 24)).thenReturn(24);
        when(runtimeConfig.getInt(AdminAnalyticsService.AUTO_REMIND_LIMIT_KEY, 20)).thenReturn(15);
        when(leaseService.runWithLease(eq(AdminAnalyticsService.AUTO_REMIND_LEASE_KEY), any(Duration.class), any(Runnable.class)))
                .thenReturn(false);
        scheduledService.scheduledAbandonedCartReminders();
        verify(leaseService).runWithLease(eq(AdminAnalyticsService.AUTO_REMIND_LEASE_KEY), any(Duration.class), any(Runnable.class));
        verify(analyticsRepository, never()).findStaleAbandonedCartUsers(any(), anyInt());

        // Lease acquired -> executes abandoned cart reminders
        LocalDateTime cutoff = LocalDateTime.of(2026, 6, 14, 12, 0);
        when(analyticsRepository.findStaleAbandonedCartUsers(eq(cutoff), anyInt())).thenReturn(List.of(
                Map.of("userId", 10L, "username", "alice", "email", "alice@example.com",
                        "itemCount", 2L, "cartValue", new BigDecimal("250.00"), "topProductName", "Kibble")
        ));
        when(emailService.trySendAbandonedCartReminderEmail(
                eq("alice@example.com"), eq("alice"), eq(2), eq(new BigDecimal("250.00")), eq("Kibble"), any(Runnable.class)))
                .thenReturn(true);
        when(leaseService.runWithLease(eq(AdminAnalyticsService.AUTO_REMIND_LEASE_KEY), any(Duration.class), any(Runnable.class)))
                .thenAnswer(invocation -> {
                    Runnable task = invocation.getArgument(2);
                    task.run();
                    return true;
                });

        scheduledService.scheduledAbandonedCartReminders();
        verify(emailService).trySendAbandonedCartReminderEmail(
                eq("alice@example.com"), eq("alice"), eq(2), eq(new BigDecimal("250.00")), eq("Kibble"), any(Runnable.class));
    }
}
