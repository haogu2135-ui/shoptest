package com.example.shop.service;

import com.example.shop.entity.Order;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class OrderCancelStatusGuardTest {
    private OrderRepository orderRepository;
    private OrderItemRepository orderItemRepository;
    private PaymentRepository paymentRepository;
    private CouponService couponService;
    private SeckillService seckillService;
    private OrderService orderService;

    @BeforeEach
    void setUp() {
        orderRepository = mock(OrderRepository.class);
        orderItemRepository = mock(OrderItemRepository.class);
        paymentRepository = mock(PaymentRepository.class);
        couponService = mock(CouponService.class);
        seckillService = mock(SeckillService.class);
        orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "seckillService", seckillService);
    }

    @Test
    void cancelOrderReturnsFalseForMissingOrder() {
        when(orderRepository.findById(42L)).thenReturn(null);

        assertFalse(orderService.cancelOrder(42L));

        verify(orderRepository, never()).updateStatusIfCurrent(42L, "PENDING_PAYMENT", "CANCELLED");
        verify(orderItemRepository, never()).findByOrderId(42L);
        verify(paymentRepository, never()).markPendingCancelledByOrderId(42L);
    }

    @Test
    void cancelOrderRejectsFulfilledOrNonPendingPaymentStatuses() {
        for (String status : List.of(
                "PENDING_SHIPMENT",
                "SHIPPED",
                "DELIVERED",
                "COMPLETED",
                "RETURN_REQUESTED",
                "RETURN_APPROVED",
                "RETURN_SHIPPED",
                "RETURNED",
                "REFUNDED",
                "CANCELLED")) {
            Order order = orderWithStatus(status);
            when(orderRepository.findById(42L)).thenReturn(order);

            assertThrows(IllegalStateException.class, () -> orderService.cancelOrder(42L),
                    "Expected direct cancellation to reject status " + status);

            verify(orderRepository, never()).updateStatusIfCurrent(42L, status, "CANCELLED");
            verify(orderItemRepository, never()).findByOrderId(42L);
            verify(paymentRepository, never()).markPendingCancelledByOrderId(42L);
        }
    }

    @Test
    void paymentConflictBlocksDirectCancellationAndBothExpiryPaths() {
        Order order = orderWithStatus("PENDING_PAYMENT");
        order.setCreatedAt(LocalDateTime.now().minusDays(1));
        when(orderRepository.findByIdForUpdate(42L)).thenReturn(order);
        when(paymentRepository.findCancellationBlockerForUpdate(42L)).thenReturn("PAID");

        assertFalse(orderService.cancelOrder(42L));
        assertFalse(orderService.cancelOrderForPaymentExpiry(42L));
        assertEquals(OrderService.ExpiredOrderCancellationStatus.SKIPPED, orderService.cancelSingleExpiredOrder(42L));
        verify(orderRepository, never()).updateStatusIfCurrent(42L, "PENDING_PAYMENT", "CANCELLED");
        verify(paymentRepository, never()).markPendingCancelledByOrderId(42L);
        verifyNoInteractions(orderItemRepository, couponService, seckillService);
    }

    @Test
    void zeroPayableCancellationRequiresConfirmedZeroAndRechecksPaymentUnderLock() {
        Order initial = orderWithStatus("PENDING_SHIPMENT");
        Order locked = orderWithStatus("PENDING_SHIPMENT");
        when(orderRepository.findById(42L)).thenReturn(initial);
        when(orderRepository.findByIdForUpdate(42L)).thenReturn(locked);
        assertCancellationConflict();
        verify(orderRepository, never()).findByIdForUpdate(42L);
        initial.setTotalAmount(BigDecimal.ZERO);
        assertCancellationConflict();
        locked.setTotalAmount(BigDecimal.ONE.negate());
        assertCancellationConflict();
        locked.setTotalAmount(BigDecimal.ZERO);
        when(paymentRepository.findCancellationBlockerForUpdate(42L)).thenReturn("RECONCILE_REQUIRED");
        assertCancellationConflict();
        verify(orderRepository, never()).updateStatusIfCurrent(42L, "PENDING_SHIPMENT", "CANCELLED");
        verifyNoInteractions(orderItemRepository, couponService, seckillService);
    }

    private void assertCancellationConflict() {
        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> orderService.cancelOrderByCustomer(42L, "cancel"));
        assertEquals(409, error.getStatus().value());
    }

    @Test
    void cancelOrderReleasesSeckillClaimAfterStatusIsCancelled() {
        Order order = orderWithStatus("PENDING_PAYMENT");
        when(orderRepository.findById(42L)).thenReturn(order);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "CANCELLED")).thenReturn(1);

        orderService.cancelOrder(42L);

        verify(seckillService).releaseClaimForOrder(42L);
    }

    private Order orderWithStatus(String status) {
        Order order = new Order();
        order.setId(42L);
        order.setStatus(status);
        return order;
    }
}
