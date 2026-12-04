package com.example.shop.repository;

import com.example.shop.entity.Order;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Mapper
public interface OrderRepository {
    long countAll();
    LocalDateTime currentDatabaseTime();
    java.math.BigDecimal sumTotalAmount();
    List<Map<String, Object>> countByStatusGroup();
    Map<String, Object> dashboardOrderStats(@Param("now") LocalDateTime now);
    List<Map<String, Object>> dashboardSalesTrend(@Param("start") LocalDateTime start,
                                                  @Param("endExclusive") LocalDateTime endExclusive);
    List<Map<String, Object>> dashboardPaymentMethodBreakdown();
    List<Order> findRecentAdminOrders(@Param("limit") int limit);
    List<Order> searchAdminOrders(@Param("status") String status,
                                  @Param("search") String search,
                                  @Param("quick") String quick,
                                  @Param("offset") int offset,
                                  @Param("limit") int limit);
    List<Order> searchAdminOrdersWithInvoiceFilter(@Param("status") String status,
                                                   @Param("search") String search,
                                                   @Param("quick") String quick,
                                                   @Param("invoiceRequested") Boolean invoiceRequested,
                                                   @Param("offset") int offset,
                                                   @Param("limit") int limit);
    List<Order> searchAdminOrdersWithFilters(@Param("status") String status,
                                             @Param("search") String search,
                                             @Param("quick") String quick,
                                             @Param("invoiceRequested") Boolean invoiceRequested,
                                             @Param("userId") Long userId,
                                             @Param("offset") int offset,
                                             @Param("limit") int limit);
    int countAdminOrders(@Param("status") String status,
                         @Param("search") String search,
                         @Param("quick") String quick);
    int countAdminOrdersWithInvoiceFilter(@Param("status") String status,
                                          @Param("search") String search,
                                          @Param("quick") String quick,
                                          @Param("invoiceRequested") Boolean invoiceRequested);
    int countAdminOrdersWithFilters(@Param("status") String status,
                                    @Param("search") String search,
                                    @Param("quick") String quick,
                                    @Param("invoiceRequested") Boolean invoiceRequested,
                                    @Param("userId") Long userId);
    Map<String, Object> countAdminOrderSummary(@Param("search") String search);
    Order findById(Long id);
    Order findByIdForUpdate(@Param("id") Long id);
    Order findByOrderNo(String orderNo);
    Order findByOrderNoAndEmail(@Param("orderNo") String orderNo,
                                @Param("email") String email,
                                @Param("emailLike") String emailLike);
    List<Order> findClaimableGuestOrdersByEmail(@Param("email") String email,
                                                @Param("emailLike") String emailLike,
                                                @Param("orderNo") String orderNo,
                                                @Param("limit") int limit);
    int clearGuestFlagsForUser(@Param("userId") Long userId);
    int claimGuestOrderToUser(@Param("id") Long id,
                              @Param("targetUserId") Long targetUserId,
                              @Param("shippingAddress") String shippingAddress);
    List<Order> findByUserIdPage(@Param("userId") Long userId,
                                 @Param("offset") int offset,
                                 @Param("limit") int limit);
    int countByUserId(@Param("userId") Long userId);
    List<Order> findByUserIdFilteredPage(@Param("userId") Long userId,
                                         @Param("status") String status,
                                         @Param("afterSalesOnly") boolean afterSalesOnly,
                                         @Param("keyword") String keyword,
                                         @Param("offset") int offset,
                                         @Param("limit") int limit);
    int countByUserIdFiltered(@Param("userId") Long userId,
                              @Param("status") String status,
                              @Param("afterSalesOnly") boolean afterSalesOnly,
                              @Param("keyword") String keyword);
    Map<String, Object> summarizeByUserId(@Param("userId") Long userId);
    List<Order> findReviewableOrdersByUserAndProduct(@Param("userId") Long userId,
                                                     @Param("productId") Long productId,
                                                     @Param("cutoff") LocalDateTime cutoff,
                                                     @Param("limit") int limit);
    List<Order> findPendingPaymentBefore(@Param("cutoff") LocalDateTime cutoff,
                                         @Param("afterId") Long afterId,
                                         @Param("limit") int limit);
    List<Order> findShippedBefore(@Param("cutoff") LocalDateTime cutoff,
                                  @Param("afterId") Long afterId,
                                  @Param("limit") int limit);
    int insert(Order order);
    int update(Order order);
    int updateShippingAddressIfEditable(@Param("id") Long id,
                                        @Param("shippingAddress") String shippingAddress,
                                        @Param("recipientName") String recipientName,
                                        @Param("recipientPhone") String recipientPhone,
                                        @Param("customerNote") String customerNote);
    int updateInvoiceIfEditable(@Param("id") Long id,
                                @Param("invoiceRequested") boolean invoiceRequested,
                                @Param("taxRfc") String taxRfc,
                                @Param("taxLegalName") String taxLegalName,
                                @Param("taxCfdiUse") String taxCfdiUse,
                                @Param("taxPostalCode") String taxPostalCode,
                                @Param("taxRegime") String taxRegime);
    int updateReturnImageUrls(@Param("id") Long id,
                              @Param("returnImageUrls") String returnImageUrls);
    int updateStatus(@Param("id") Long id, @Param("status") String status);
    int updateStatusIfCurrent(@Param("id") Long id, @Param("currentStatus") String currentStatus, @Param("status") String status);
    int requestReturnIfCurrent(@Param("id") Long id,
                               @Param("currentStatus") String currentStatus,
                               @Param("reason") String reason);
    int approveReturnIfCurrent(@Param("id") Long id, @Param("currentStatus") String currentStatus);
    int rejectReturnIfCurrent(@Param("id") Long id,
                              @Param("currentStatus") String currentStatus,
                              @Param("rejectionReason") String rejectionReason);
    int cancelReturnIfCurrent(@Param("id") Long id,
                              @Param("currentStatus") String currentStatus);
    int updateShipping(@Param("id") Long id,
                       @Param("currentStatus") String currentStatus,
                       @Param("status") String status,
                       @Param("trackingNumber") String trackingNumber,
                       @Param("trackingCarrierCode") String trackingCarrierCode,
                       @Param("trackingCarrierName") String trackingCarrierName);
    int updateReturnTrackingIfCurrent(@Param("id") Long id,
                                      @Param("currentStatus") String currentStatus,
                                      @Param("status") String status,
                                      @Param("returnTrackingNumber") String returnTrackingNumber);
    int markReturnRefundingIfCurrent(@Param("id") Long id, @Param("currentStatus") String currentStatus, @Param("status") String status);
    int completeReturnAndRefundIfCurrent(@Param("id") Long id, @Param("currentStatus") String currentStatus);
    int markRefunded(@Param("id") Long id, @Param("currentStatus") String currentStatus, @Param("reason") String reason);
    int recordPartialRefund(@Param("id") Long id,
                            @Param("currentStatus") String currentStatus,
                            @Param("nextStatus") String nextStatus,
                            @Param("reason") String reason,
                            @Param("refundedAmount") java.math.BigDecimal refundedAmount);
    int updatePaymentMethodIfCurrent(@Param("id") Long id,
                                     @Param("currentStatus") String currentStatus,
                                     @Param("paymentMethod") String paymentMethod);
    int deleteById(Long id);
}
