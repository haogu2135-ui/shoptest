package com.example.shop.repository;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Mapper
public interface AdminAnalyticsRepository {
    Map<String, Object> periodMetrics(@Param("start") LocalDateTime start,
                                      @Param("endExclusive") LocalDateTime endExclusive);

    List<Map<String, Object>> salesTrend(@Param("start") LocalDateTime start,
                                         @Param("endExclusive") LocalDateTime endExclusive);

    List<Map<String, Object>> categoryRevenueBreakdown(@Param("start") LocalDateTime start,
                                                       @Param("endExclusive") LocalDateTime endExclusive,
                                                       @Param("limit") int limit);

    List<Map<String, Object>> brandRevenueBreakdown(@Param("start") LocalDateTime start,
                                                    @Param("endExclusive") LocalDateTime endExclusive,
                                                    @Param("limit") int limit);

    Map<String, Object> repeatBuyerStats(@Param("start") LocalDateTime start,
                                         @Param("endExclusive") LocalDateTime endExclusive);

    Map<String, Object> orderFunnel(@Param("start") LocalDateTime start,
                                    @Param("endExclusive") LocalDateTime endExclusive);

    List<Map<String, Object>> couponRoi(@Param("start") LocalDateTime start,
                                        @Param("endExclusive") LocalDateTime endExclusive,
                                        @Param("limit") int limit);

    List<Map<String, Object>> topStockAlertDemand(@Param("limit") int limit);

    Map<String, Object> abandonedCartOverview(@Param("cutoff") LocalDateTime cutoff);

    List<Map<String, Object>> topAbandonedCartProducts(@Param("cutoff") LocalDateTime cutoff,
                                                       @Param("limit") int limit);

    List<Map<String, Object>> findStaleAbandonedCartUsers(@Param("cutoff") LocalDateTime cutoff,
                                                          @Param("limit") int limit);

    Map<String, Object> highDemandLowStockSummary(@Param("criticalStockThreshold") int criticalStockThreshold);

    Map<String, Object> stuckPaymentsSummary(@Param("refundingCutoff") LocalDateTime refundingCutoff,
                                             @Param("reconcileCutoff") LocalDateTime reconcileCutoff);

    long countOverduePendingShipmentOrders(@Param("cutoff") LocalDateTime cutoff);

    List<Map<String, Object>> inventoryVelocityCatalog(@Param("start") LocalDateTime start,
                                                       @Param("endExclusive") LocalDateTime endExclusive,
                                                       @Param("categoryId") Long categoryId,
                                                       @Param("keyword") String keyword);

    Map<String, Object> returnAnalyticsSummary(@Param("start") LocalDateTime start,
                                               @Param("endExclusive") LocalDateTime endExclusive);

    List<Map<String, Object>> topReturnReasons(@Param("start") LocalDateTime start,
                                               @Param("endExclusive") LocalDateTime endExclusive,
                                               @Param("limit") int limit);

    List<Map<String, Object>> topReturnedProducts(@Param("start") LocalDateTime start,
                                                  @Param("endExclusive") LocalDateTime endExclusive,
                                                  @Param("limit") int limit);

    List<Map<String, Object>> customerRfmMetrics(@Param("start") LocalDateTime start,
                                                 @Param("endExclusive") LocalDateTime endExclusive);
}
