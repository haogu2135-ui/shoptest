package com.example.shop.service;

import com.example.shop.repository.AdminAnalyticsRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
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

        List<Map<String, Object>> trend = (List<Map<String, Object>>) analytics.get("salesTrend");
        assertEquals(3, trend.size());
        assertEquals("2026-06-13", trend.get(0).get("date"));
        assertEquals(0L, trend.get(0).get("orders"));
        assertEquals("2026-06-14", trend.get(1).get("date"));
        assertEquals(2L, trend.get(1).get("orders"));
        assertEquals(new BigDecimal("350.00"), trend.get(1).get("revenue"));
        assertEquals("2026-06-15", trend.get(2).get("date"));
        assertEquals(0L, trend.get(2).get("orders"));
    }
}
