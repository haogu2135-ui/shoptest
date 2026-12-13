package com.example.shop.service;

import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.UserCoupon;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

class OrderServiceR2FixesTest {

    @Test
    void orderOneRefundRetryDoesNotReleaseCouponReusedOnOrderTwo() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        CouponRepository couponRepository = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        CouponService realCouponService = new CouponService(
                couponRepository,
                userCouponMapper,
                mock(UserMapper.class),
                mock(PetBirthdayCouponService.class),
                defaultRuntimeConfig()
        );

        Order orderOne = new Order();
        orderOne.setId(101L);
        orderOne.setOrderNo("SO-ORDER-1");
        orderOne.setStatus("REFUNDED");
        orderOne.setUserCouponId(6L);

        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(101L);
        refundedPayment.setStatus("REFUNDED");

        UserCoupon reusedOnOrderTwo = new UserCoupon();
        reusedOnOrderTwo.setId(6L);
        reusedOnOrderTwo.setCouponId(5L);
        reusedOnOrderTwo.setStatus("USED");
        reusedOnOrderTwo.setOrderId(202L);

        when(orderRepository.findById(101L)).thenReturn(orderOne);
        when(paymentRepository.findLatestRefundedByOrderId(101L)).thenReturn(refundedPayment);
        when(userCouponMapper.findById(6L)).thenReturn(reusedOnOrderTwo);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "couponService", realCouponService);

        Payment result = orderService.refundOrder(101L, "duplicate retry", false);

        assertEquals(9L, result.getId());
        verify(userCouponMapper, never()).releaseUsed(any(), any());
        verify(couponRepository, never()).decrementUsedCount(any());
    }

    @Test
    void orderOneCompleteReturnRetryDoesNotReleaseCouponReusedOnOrderTwo() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponRepository couponRepository = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        CouponService realCouponService = new CouponService(
                couponRepository,
                userCouponMapper,
                mock(UserMapper.class),
                mock(PetBirthdayCouponService.class),
                defaultRuntimeConfig()
        );

        Order orderOneRefunding = new Order();
        orderOneRefunding.setId(101L);
        orderOneRefunding.setOrderNo("SO-ORDER-1");
        orderOneRefunding.setStatus("RETURN_REFUNDING");
        orderOneRefunding.setUserCouponId(6L);

        Order orderOneReturned = new Order();
        orderOneReturned.setId(101L);
        orderOneReturned.setOrderNo("SO-ORDER-1");
        orderOneReturned.setStatus("RETURNED");
        orderOneReturned.setUserCouponId(6L);

        UserCoupon reusedOnOrderTwo = new UserCoupon();
        reusedOnOrderTwo.setId(6L);
        reusedOnOrderTwo.setCouponId(5L);
        reusedOnOrderTwo.setStatus("USED");
        reusedOnOrderTwo.setOrderId(202L);

        when(orderRepository.findByIdForUpdate(101L)).thenReturn(orderOneRefunding);
        when(orderRepository.completeReturnAndRefundIfCurrent(101L, "RETURN_REFUNDING")).thenReturn(0);
        when(orderRepository.findById(101L)).thenReturn(orderOneReturned);
        when(userCouponMapper.findById(6L)).thenReturn(reusedOnOrderTwo);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "couponService", realCouponService);

        assertTrue(orderService.completeReturn(101L));
        verify(userCouponMapper, never()).releaseUsed(any(), any());
        verify(couponRepository, never()).decrementUsedCount(any());
    }

    @Test
    void refundOrderRecoversStuckReturnRefundingOrderOnceWithoutDoubleRestock() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);

        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO-RETURN-42");
        order.setStatus("RETURN_REFUNDING");
        order.setUserCouponId(6L);

        OrderItem item = new OrderItem();
        item.setId(11L);
        item.setOrderId(42L);
        item.setProductId(10L);
        item.setQuantity(2);

        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setStatus("REFUNDED");

        when(orderRepository.findByIdForUpdate(42L)).thenReturn(order);
        when(orderRepository.markRefunded(42L, "RETURN_REFUNDING", "manual recovery")).thenAnswer(invocation -> {
            order.setStatus("REFUNDED");
            return 1;
        });
        when(refundService.refundPaidPayment(order, "manual recovery", "MAN-REF-42")).thenReturn(refundedPayment);
        when(orderItemRepository.findByOrderId(42L)).thenReturn(List.of(item));
        when(productRepository.increaseStock(10L, 2)).thenReturn(1);
        when(paymentRepository.findLatestRefundedByOrderId(42L)).thenReturn(refundedPayment);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", defaultRuntimeConfig());

        Payment first = orderService.refundOrder(42L, "manual recovery", true, "MAN-REF-42");
        Payment retry = orderService.refundOrder(42L, "manual recovery", true, "MAN-REF-42");

        assertEquals(9L, first.getId());
        assertEquals(9L, retry.getId());
        verify(orderRepository, times(1)).markRefunded(42L, "RETURN_REFUNDING", "manual recovery");
        verify(refundService, times(1)).refundPaidPayment(order, "manual recovery", "MAN-REF-42");
        verify(productRepository, times(1)).increaseStock(10L, 2);
        verify(couponService, times(2)).releaseUsedCoupon(6L, 42L);
    }

    @Test
    void refundOrderFromReturnRefundingDoesNotRestockWhenConcurrentTransitionAlreadyCompleted() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);

        Order stuck = new Order();
        stuck.setId(42L);
        stuck.setOrderNo("SO-RETURN-42");
        stuck.setStatus("RETURN_REFUNDING");
        stuck.setUserCouponId(6L);

        Order alreadyReturned = new Order();
        alreadyReturned.setId(42L);
        alreadyReturned.setStatus("RETURNED");

        Payment refundedPayment = new Payment();
        refundedPayment.setId(9L);
        refundedPayment.setOrderId(42L);
        refundedPayment.setStatus("REFUNDED");

        when(orderRepository.findByIdForUpdate(42L)).thenReturn(stuck);
        when(refundService.refundPaidPayment(stuck, "recovery", null)).thenReturn(refundedPayment);
        when(orderRepository.markRefunded(42L, "RETURN_REFUNDING", "recovery")).thenReturn(0);
        when(orderRepository.findById(42L)).thenReturn(alreadyReturned);
        when(paymentRepository.findLatestRefundedByOrderId(42L)).thenReturn(refundedPayment);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", defaultRuntimeConfig());

        Payment result = orderService.refundOrder(42L, "recovery", true, null);

        assertEquals(9L, result.getId());
        verify(orderItemRepository).findByOrderId(42L);
        verifyNoMoreInteractions(orderItemRepository);
        verifyNoInteractions(productRepository);
        verify(couponService).releaseUsedCoupon(6L, 42L);
    }

    @Test
    void refundOrderFromReturnRefundingDoesNotRestockOrReleaseCouponWhenProviderRefundFails() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);

        Order stuck = new Order();
        stuck.setId(42L);
        stuck.setOrderNo("SO-RETURN-42");
        stuck.setStatus("RETURN_REFUNDING");
        stuck.setUserCouponId(6L);

        when(orderRepository.findByIdForUpdate(42L)).thenReturn(stuck);
        when(orderRepository.markRefunded(42L, "RETURN_REFUNDING", "recovery")).thenReturn(1);
        when(refundService.refundPaidPayment(stuck, "recovery", null))
                .thenThrow(new IllegalStateException("Refund is already in progress"));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", defaultRuntimeConfig());

        assertThrows(IllegalStateException.class, () -> orderService.refundOrder(42L, "recovery", true, null));

        verify(orderItemRepository).findByOrderId(42L);
        verifyNoMoreInteractions(orderItemRepository);
        verifyNoInteractions(productRepository, couponService);
    }

    @Test
    void shouldRestockRefundAndAssertNextStatusSupportReturnRefunding() {
        OrderService orderService = new OrderService();
        Order order = new Order();
        order.setStatus("RETURN_REFUNDING");

        assertFalse(orderService.shouldRestockRefund(order, false));
        assertTrue(orderService.shouldRestockRefund(order, true));
        orderService.assertNextStatus("RETURN_REFUNDING", "REFUNDED");
    }

    @Test
    void confirmPaymentCancelsSiblingPendingPaymentsForSameOrder() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);

        Order order = new Order();
        order.setId(42L);
        order.setOrderNo("SO-PAY-42");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("88.00"));

        Payment pending = new Payment();
        pending.setId(9L);
        pending.setOrderId(42L);
        pending.setStatus("PENDING");
        pending.setChannel("STRIPE");

        when(orderRepository.findByIdForUpdate(42L)).thenReturn(order);
        when(paymentRepository.findPendingByOrderId(42L)).thenReturn(pending);
        when(orderRepository.updateStatusIfCurrent(42L, "PENDING_PAYMENT", "PENDING_SHIPMENT")).thenReturn(1);
        when(paymentRepository.markManuallyPaid(eq(9L), eq(new BigDecimal("88.00")), eq("STRIPE"), eq("TXN-42"), any(LocalDateTime.class)))
                .thenReturn(1);
        when(paymentRepository.findById(9L)).thenReturn(pending);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);

        orderService.confirmPayment(42L, "TXN-42");

        verify(paymentRepository).markPendingCancelledByOrderId(42L);
    }

    private RuntimeConfigService defaultRuntimeConfig() {
        RuntimeConfigService config = mock(RuntimeConfigService.class);
        when(config.getInt(anyString(), anyInt())).thenAnswer(invocation -> invocation.getArgument(1));
        return config;
    }
}
