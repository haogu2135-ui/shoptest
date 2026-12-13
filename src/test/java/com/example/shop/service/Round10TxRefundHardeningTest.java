package com.example.shop.service;

import com.example.shop.controller.OrderController;
import com.example.shop.dto.ReturnPreviewResponse;
import com.example.shop.entity.InventoryStockLedger;
import com.example.shop.entity.LoyaltyAccount;
import com.example.shop.entity.LoyaltyLedger;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.User;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.InventoryStockLedgerRepository;
import com.example.shop.repository.LoyaltyAccountRepository;
import com.example.shop.repository.LoyaltyLedgerRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserDetailsImpl;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class Round10TxRefundHardeningTest {

    // --- #419.1: Zero-payable 100%-coupon return completion & deterministic claim rejection revert ---

    @Test
    void completeReturnOnZeroPayableCouponOrderSkipsPaymentRefundRestoresStockAndReleasesCoupon() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);
        CouponService couponService = mock(CouponService.class);

        Order order = new Order();
        order.setId(1001L);
        order.setOrderNo("SO-R10-ZERO");
        order.setStatus("RETURN_SHIPPED");
        order.setTotalAmount(BigDecimal.ZERO.setScale(2));
        order.setUserCouponId(88L);
        order.setReturnReason("Wrong size");

        OrderItem item = orderItem(11L, 1001L, 50L, "Dog Sweater", 2, "100.00", 2);

        when(orderRepository.findById(1001L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(1001L, "RETURN_SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(paymentRepository.findLatestPaidByOrderId(1001L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(1001L)).thenReturn(null);
        when(orderRepository.completeReturnAndRefundIfCurrent(1001L, "RETURN_REFUNDING")).thenReturn(1);
        when(orderItemRepository.findByOrderId(1001L)).thenReturn(List.of(item));
        when(productRepository.increaseStock(50L, 2)).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);
        ReflectionTestUtils.setField(service, "couponService", couponService);

        assertTrue(service.completeReturn(1001L));

        verifyNoInteractions(refundService);
        verify(orderRepository).completeReturnAndRefundIfCurrent(1001L, "RETURN_REFUNDING");
        verify(productRepository).increaseStock(50L, 2);
        verify(couponService).releaseUsedCoupon(88L, 1001L);
        assertEquals("RETURNED", order.getStatus());
    }

    @Test
    void completeReturnAndRefundOrderRevertReturnRefundingOnDeterministicClaimRejections() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);

        RefundService realRefundService = new RefundService();
        ReflectionTestUtils.setField(realRefundService, "paymentRepository", paymentRepository);

        Order returnOrder = new Order();
        returnOrder.setId(1002L);
        returnOrder.setOrderNo("SO-R10-NOPAY");
        returnOrder.setStatus("RETURN_SHIPPED");
        returnOrder.setTotalAmount(new BigDecimal("150.00"));

        when(orderRepository.findById(1002L)).thenReturn(returnOrder);
        when(orderRepository.markReturnRefundingIfCurrent(1002L, "RETURN_SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(orderItemRepository.findByOrderId(1002L)).thenReturn(List.of());
        when(paymentRepository.findLatestPaidByOrderId(1002L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(1002L)).thenReturn(null);
        when(paymentRepository.findLatestRefundedByOrderId(1002L)).thenReturn(null);
        when(paymentRepository.findLatestByOrderId(1002L)).thenReturn(null);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "refundService", realRefundService);

        IllegalStateException returnEx = assertThrows(IllegalStateException.class,
                () -> orderService.completeReturn(1002L));
        assertEquals("No paid payment found for refund", returnEx.getMessage());
        assertTrue(realRefundService.isDeterministicRefundRejection(returnEx));
        verify(orderRepository).markReturnRefundingIfCurrent(1002L, "RETURN_REFUNDING", "RETURN_SHIPPED");

        // Also verify direct refundOrder reverts RETURN_REFUNDING -> COMPLETED on deterministic claim rejection
        Order directOrder = new Order();
        directOrder.setId(1003L);
        directOrder.setOrderNo("SO-R10-DIRECT-NOPAY");
        directOrder.setStatus("COMPLETED");
        directOrder.setTotalAmount(new BigDecimal("150.00"));

        when(orderRepository.findById(1003L)).thenReturn(directOrder);
        when(orderRepository.markReturnRefundingIfCurrent(1003L, "COMPLETED", "RETURN_REFUNDING")).thenReturn(1);
        when(paymentRepository.findLatestPaidByOrderId(1003L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(1003L)).thenReturn(null);
        when(paymentRepository.findLatestRefundedByOrderId(1003L)).thenReturn(null);
        when(paymentRepository.findLatestByOrderId(1003L)).thenReturn(null);

        IllegalStateException directEx = assertThrows(IllegalStateException.class,
                () -> orderService.refundOrder(1003L, "Customer request", false, null, new BigDecimal("50.00")));
        assertEquals("No paid payment found for refund", directEx.getMessage());
        assertTrue(realRefundService.isDeterministicRefundRejection(directEx));
        verify(orderRepository).markReturnRefundingIfCurrent(1003L, "RETURN_REFUNDING", "COMPLETED");
    }

    @Test
    void refundServiceClaimRejectionsAreDeterministicIncludingAlreadyRefundedConcurrentRace() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = new RefundService();
        ReflectionTestUtils.setField(refundService, "paymentRepository", paymentRepository);

        // Case 1: Already refunded payment with partial requestedAmount -> deterministic rejection
        Order order1 = new Order();
        order1.setId(1010L);
        Payment alreadyRefunded = new Payment();
        alreadyRefunded.setId(710L);
        alreadyRefunded.setStatus("REFUNDED");
        alreadyRefunded.setAmount(new BigDecimal("100.00"));
        when(paymentRepository.findLatestPaidByOrderId(1010L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(1010L)).thenReturn(null);
        when(paymentRepository.findLatestRefundedByOrderId(1010L)).thenReturn(alreadyRefunded);

        IllegalStateException ex1 = assertThrows(IllegalStateException.class,
                () -> refundService.refundPaidPayment(order1, "partial", null, new BigDecimal("20.00")));
        assertEquals("Payment has already been fully refunded", ex1.getMessage());
        assertTrue(refundService.isDeterministicRefundRejection(ex1));

        // Case 2 (#419.2): markRefunding == 0 concurrent race where status became REFUNDED
        Order order2 = new Order();
        order2.setId(1011L);
        Payment paidBeforeRace = new Payment();
        paidBeforeRace.setId(711L);
        paidBeforeRace.setStatus("PAID");
        paidBeforeRace.setAmount(new BigDecimal("100.00"));
        paidBeforeRace.setRefundedAmount(BigDecimal.ZERO);

        Payment refundedAfterRace = new Payment();
        refundedAfterRace.setId(711L);
        refundedAfterRace.setStatus("REFUNDED");
        refundedAfterRace.setAmount(new BigDecimal("100.00"));
        refundedAfterRace.setRefundedAmount(new BigDecimal("100.00"));

        when(paymentRepository.findLatestPaidByOrderId(1011L)).thenReturn(paidBeforeRace);
        when(paymentRepository.markRefunding(711L)).thenReturn(0);
        when(paymentRepository.findById(711L)).thenReturn(refundedAfterRace);

        IllegalStateException raceEx = assertThrows(IllegalStateException.class,
                () -> refundService.refundPaidPayment(order2, "partial race", null, new BigDecimal("25.00")));
        assertEquals("Payment has already been fully refunded", raceEx.getMessage());
        assertTrue(refundService.isDeterministicRefundRejection(raceEx));

        // Full refund (requestedAmount == null) on the same race remains idempotent
        Payment idempotent = refundService.refundPaidPayment(order2, "full race", null, null);
        assertEquals("REFUNDED", idempotent.getStatus());

        // Case 3: Invalid payment amount (<= 0) and zero remaining balance are deterministic rejections
        Order order3 = new Order();
        order3.setId(1012L);
        Payment zeroAmountPayment = new Payment();
        zeroAmountPayment.setId(712L);
        zeroAmountPayment.setStatus("PAID");
        zeroAmountPayment.setAmount(BigDecimal.ZERO);
        when(paymentRepository.findLatestPaidByOrderId(1012L)).thenReturn(zeroAmountPayment);
        IllegalStateException invalidAmtEx = assertThrows(IllegalStateException.class,
                () -> refundService.refundPaidPayment(order3, "invalid"));
        assertTrue(refundService.isDeterministicRefundRejection(invalidAmtEx));

        Order order4 = new Order();
        order4.setId(1013L);
        Payment exhaustedPayment = new Payment();
        exhaustedPayment.setId(713L);
        exhaustedPayment.setStatus("PAID");
        exhaustedPayment.setAmount(new BigDecimal("100.00"));
        exhaustedPayment.setRefundedAmount(new BigDecimal("100.00"));
        when(paymentRepository.findLatestPaidByOrderId(1013L)).thenReturn(exhaustedPayment);
        IllegalStateException exhaustedEx = assertThrows(IllegalStateException.class,
                () -> refundService.refundPaidPayment(order4, "exhausted"));
        assertTrue(refundService.isDeterministicRefundRejection(exhaustedEx));
    }

    // --- #419.2: Direct partial refund crash-recovery double-refund prevention ---

    @Test
    void refundOrderRetrySkipsDuplicateProviderRefundWhenLivePaymentAlreadyCoversTarget() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);

        Order order = new Order();
        order.setId(1020L);
        order.setOrderNo("SO-R10-DIRECT-REC");
        order.setStatus("RETURN_REFUNDING");
        order.setCompletedAt(LocalDateTime.of(2026, 12, 1, 10, 0));
        order.setTotalAmount(new BigDecimal("1000.00"));
        order.setRefundedAmount(BigDecimal.ZERO);

        Payment livePayment = new Payment();
        livePayment.setId(820L);
        livePayment.setOrderId(1020L);
        livePayment.setAmount(new BigDecimal("1000.00"));
        livePayment.setRefundedAmount(new BigDecimal("200.00"));
        livePayment.setStatus("PAID");

        when(orderRepository.findById(1020L)).thenReturn(order);
        when(paymentRepository.findLatestPaidByOrderId(1020L)).thenReturn(livePayment);
        when(orderRepository.recordPartialRefund(
                1020L, "RETURN_REFUNDING", "COMPLETED", "Partial goodwill", new BigDecimal("200.00")))
                .thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);

        Payment result = service.refundOrder(1020L, "Partial goodwill", false, null, new BigDecimal("200.00"));

        assertEquals(820L, result.getId());
        verifyNoInteractions(refundService);
        verify(orderRepository).recordPartialRefund(
                1020L, "RETURN_REFUNDING", "COMPLETED", "Partial goodwill", new BigDecimal("200.00"));
        assertEquals("COMPLETED", order.getStatus());
        assertEquals(new BigDecimal("200.00"), order.getRefundedAmount());
    }

    @Test
    void refundOrderRetryRefundsOnlyRemainingDeltaWhenLivePaymentPartiallyCoveredTarget() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);

        Order order = new Order();
        order.setId(1021L);
        order.setOrderNo("SO-R10-DIRECT-DELTA");
        order.setStatus("RETURN_REFUNDING");
        order.setCompletedAt(LocalDateTime.of(2026, 12, 1, 10, 0));
        order.setTotalAmount(new BigDecimal("1000.00"));
        order.setRefundedAmount(BigDecimal.ZERO);

        Payment livePayment = new Payment();
        livePayment.setId(821L);
        livePayment.setOrderId(1021L);
        livePayment.setAmount(new BigDecimal("1000.00"));
        livePayment.setRefundedAmount(new BigDecimal("50.00"));
        livePayment.setStatus("PAID");

        Payment afterDelta = new Payment();
        afterDelta.setId(821L);
        afterDelta.setOrderId(1021L);
        afterDelta.setAmount(new BigDecimal("1000.00"));
        afterDelta.setRefundedAmount(new BigDecimal("200.00"));
        afterDelta.setStatus("PAID");

        when(orderRepository.findById(1021L)).thenReturn(order);
        when(paymentRepository.findLatestPaidByOrderId(1021L)).thenReturn(livePayment);
        when(refundService.refundPaidPayment(order, "Partial delta", null, new BigDecimal("150.00")))
                .thenReturn(afterDelta);
        when(orderRepository.recordPartialRefund(
                1021L, "RETURN_REFUNDING", "COMPLETED", "Partial delta", new BigDecimal("200.00")))
                .thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);

        Payment result = service.refundOrder(1021L, "Partial delta", false, null, new BigDecimal("200.00"));

        assertEquals(new BigDecimal("200.00"), result.getRefundedAmount());
        verify(refundService).refundPaidPayment(order, "Partial delta", null, new BigDecimal("150.00"));
        verify(orderRepository).recordPartialRefund(
                1021L, "RETURN_REFUNDING", "COMPLETED", "Partial delta", new BigDecimal("200.00"));
    }

    // --- #419.4: InventoryStockLedgerService.recordMovement REQUIRES_NEW + saveAndFlush ---

    @Test
    void inventoryStockLedgerRecordMovementUsesRequiresNewPropagationAndSaveAndFlush() throws Exception {
        Method method = InventoryStockLedgerService.class.getMethod(
                "recordMovement",
                Long.class, String.class, int.class, int.class, int.class,
                String.class, String.class, String.class, String.class);
        // Round 11 (#453.2): recordMovement must NOT suspend the outer tx via method-level REQUIRES_NEW
        // so active transactions defer persistence to afterCommit(), while still executing saveAndFlush
        // inside a REQUIRES_NEW TransactionTemplate.
        assertEquals(null, method.getAnnotation(Transactional.class),
                "recordMovement must defer inside caller synchronization rather than suspending outer tx upfront");

        InventoryStockLedgerRepository repo = mock(InventoryStockLedgerRepository.class);
        org.springframework.transaction.PlatformTransactionManager txManager =
                mock(org.springframework.transaction.PlatformTransactionManager.class);
        org.springframework.transaction.TransactionStatus txStatus =
                mock(org.springframework.transaction.TransactionStatus.class);
        List<Integer> propagations = new ArrayList<>();
        when(txManager.getTransaction(any())).thenAnswer(inv -> {
            org.springframework.transaction.TransactionDefinition def = inv.getArgument(0);
            propagations.add(def.getPropagationBehavior());
            return txStatus;
        });

        InventoryStockLedgerService ledgerService = new InventoryStockLedgerService();
        ReflectionTestUtils.setField(ledgerService, "inventoryStockLedgerRepository", repo);
        ReflectionTestUtils.setField(ledgerService, "transactionManager", txManager);

        ledgerService.recordMovement(55L, "ORDER_RESERVE", -3, 20, 17, "ORDER", "999", "CHECKOUT", "Reserved");

        assertEquals(List.of(org.springframework.transaction.TransactionDefinition.PROPAGATION_REQUIRES_NEW), propagations);
        verify(repo).saveAndFlush(any(InventoryStockLedger.class));
        verify(repo, never()).save(any(InventoryStockLedger.class));
    }

    // --- #419.6: Loyalty clawback pre-earn + post-earn partial refund math ---

    @Test
    void loyaltyClawbackDoesNotOverDeductPreCompletionPartialRefunds() {
        LoyaltyAccountRepository accountRepo = mock(LoyaltyAccountRepository.class);
        LoyaltyLedgerRepository ledgerRepo = mock(LoyaltyLedgerRepository.class);
        CouponRepository couponRepo = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        UserRepository userRepo = mock(UserRepository.class);

        LoyaltyService loyaltyService = new LoyaltyService(
                accountRepo, ledgerRepo, couponRepo, userCouponMapper, userRepo);

        User member = new User();
        member.setId(77L);
        member.setStatus("ACTIVE");
        when(userRepo.findById(77L)).thenReturn(Optional.of(member));

        // $1000 order with $200 pre-completion partial refund -> earned 1000 pts (SILVER 1.25x) on $800 qualifyingSpend
        Order order = new Order();
        order.setId(1060L);
        order.setOrderNo("SO-R10-LOY");
        order.setUserId(77L);
        order.setTotalAmount(new BigDecimal("1000.00"));
        order.setRefundedAmount(new BigDecimal("500.00")); // $200 pre + $300 post

        LoyaltyLedger earnLedger = new LoyaltyLedger();
        earnLedger.setId(1L);
        earnLedger.setUserId(77L);
        earnLedger.setDeltaPoints(1000);
        earnLedger.setSpendDelta(new BigDecimal("800.00"));
        earnLedger.setEventType(LoyaltyService.EVENT_ORDER_EARN);
        earnLedger.setReferenceType(LoyaltyService.REF_ORDER);
        earnLedger.setReferenceId(1060L);

        LoyaltyAccount account = new LoyaltyAccount();
        account.setUserId(77L);
        account.setPointsBalance(1500);
        account.setLifetimePoints(1500);
        account.setLifetimeSpend(new BigDecimal("2800.00"));
        account.setTier("SILVER");

        List<LoyaltyLedger> clawbacks = new ArrayList<>();
        when(ledgerRepo.findByEventTypeAndReferenceTypeAndReferenceId(
                LoyaltyService.EVENT_ORDER_EARN, LoyaltyService.REF_ORDER, 1060L))
                .thenReturn(Optional.of(earnLedger));
        when(accountRepo.findById(77L)).thenReturn(Optional.of(account));
        when(accountRepo.findByUserIdForUpdate(77L)).thenReturn(Optional.of(account));
        when(accountRepo.save(any(LoyaltyAccount.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ledgerRepo.findAllByEventTypeAndReferenceTypeAndReferenceIdOrderByIdAsc(
                LoyaltyService.EVENT_ORDER_CLAWBACK, LoyaltyService.REF_ORDER, 1060L))
                .thenAnswer(inv -> new ArrayList<>(clawbacks));
        when(ledgerRepo.existsByEventTypeAndReferenceKey(eq(LoyaltyService.EVENT_ORDER_CLAWBACK), any()))
                .thenAnswer(inv -> {
                    String key = inv.getArgument(1);
                    return clawbacks.stream().anyMatch(l -> key.equals(l.getReferenceKey()));
                });
        when(ledgerRepo.save(any(LoyaltyLedger.class))).thenAnswer(inv -> {
            LoyaltyLedger saved = inv.getArgument(0);
            if (LoyaltyService.EVENT_ORDER_CLAWBACK.equals(saved.getEventType())) {
                clawbacks.add(saved);
            }
            return saved;
        });

        // Estimate matches actual clawback: postEarnRefunded = 500 - 200 = 300 -> 1000 * 300 / 800 = 375 pts!
        assertEquals(375, loyaltyService.estimateClawbackPointsForRefundOrReturn(order, new BigDecimal("500.00")));

        // Actual clawback on $500 cumulative ($200 pre + $300 post) deducts 375 pts & $300 spend (NOT 625 pts / $500 spend)
        int clawed = loyaltyService.clawbackPointsForRefundOrReturn(order, new BigDecimal("500.00"), "refund-post-1");
        assertEquals(375, clawed);
        assertEquals(1125, account.getPointsBalance());
        assertEquals(new BigDecimal("2500.00"), account.getLifetimeSpend());

        // Remaining $500 post-completion refund ($1000 total cumulative) claws back exact remaining 625 pts & $500 spend
        assertEquals(625, loyaltyService.estimateClawbackPointsForRefundOrReturn(order, new BigDecimal("1000.00")));
        int finalClawed = loyaltyService.clawbackPointsForRefundOrReturn(order, new BigDecimal("1000.00"), "refund-post-2");
        assertEquals(625, finalClawed);
        assertEquals(500, account.getPointsBalance());
        assertEquals(new BigDecimal("2000.00"), account.getLifetimeSpend());
    }

    @Test
    void adminRefundRespectsStoredReturnSelectionEvenWhenItExhaustsTheBalance() {
        OrderRepository orders = mock(OrderRepository.class);
        OrderItemRepository lines = mock(OrderItemRepository.class);
        RefundService refunds = mock(RefundService.class);
        ProductRepository products = mock(ProductRepository.class);
        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orders);
        ReflectionTestUtils.setField(service, "orderItemRepository", lines);
        ReflectionTestUtils.setField(service, "refundService", refunds);
        ReflectionTestUtils.setField(service, "productRepository", products);
        Order order = new Order();
        order.setId(42L);
        order.setStatus("RETURN_SHIPPED");
        order.setTotalAmount(new BigDecimal("400.00"));
        when(orders.findById(42L)).thenReturn(order);
        when(orders.findByIdForUpdate(42L)).thenReturn(order);
        when(lines.findByOrderId(42L)).thenReturn(List.of(
                orderItem(101L, 42L, 10L, "Travel kit", 2, "100.00", 1),
                orderItem(102L, 42L, 11L, "Carrier", 1, "300.00", 0)));
        ReturnPreviewResponse preview = service.previewRequestedReturn(42L);
        assertFalse(preview.isFullReturn());
        assertEquals(new BigDecimal("80.00"), preview.getEstimatedRefundAmount());
        assertEquals(1, preview.getLineBreakdown().get(0).getRequestedQty());
        assertEquals(0, preview.getLineBreakdown().get(1).getRequestedQty());
        assertThrows(IllegalArgumentException.class, () -> service.refundOrder(42L, "test", true, null));
        assertThrows(IllegalArgumentException.class, () -> service.refundOrder(42L, "test", true, null, new BigDecimal("80.01")));
        order.setRefundedAmount(new BigDecimal("350.00"));
        BigDecimal balance = new BigDecimal("50.00");
        assertEquals(balance, service.previewRequestedReturn(42L).getEstimatedRefundAmount());
        assertThrows(IllegalArgumentException.class, () -> service.refundOrder(42L, "test", true, null, new BigDecimal("80.00")));
        verifyNoInteractions(refunds, products);
        verify(orders, never()).markReturnRefundingIfCurrent(any(), any(), any());
        Payment payment = new Payment();
        payment.setStatus("REFUNDED");
        when(orders.markReturnRefundingIfCurrent(42L, "RETURN_SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(refunds.refundPaidPayment(order, "test", null, balance)).thenReturn(payment);
        when(orders.markRefunded(42L, "RETURN_REFUNDING", "test")).thenReturn(1);
        when(products.increaseStock(10L, 1)).thenReturn(1);
        assertEquals(payment, service.refundOrder(42L, "test", true, null, balance));
        verify(products).increaseStock(10L, 1);
        verify(products, never()).increaseStock(11L, 1);
        verify(lines).updateRestockedQuantity(101L, 1);
    }

    // --- #419 U1: Interactive Return & Proportional Refund Preview Calculator ---

    @Test
    void orderServicePreviewReturnComputesProportionalRefundCouponReleaseWindowAndLoyaltyClawback() throws Exception {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        LoyaltyService loyaltyService = mock(LoyaltyService.class);

        LocalDateTime completedAt = LocalDateTime.now().minusDays(2).withNano(0);
        Order order = new Order();
        order.setId(2001L);
        order.setOrderNo("SO-R10-PREV");
        order.setUserId(42L);
        order.setStatus("COMPLETED");
        order.setOriginalAmount(new BigDecimal("500.00"));
        order.setDiscountAmount(new BigDecimal("100.00"));
        order.setTotalAmount(new BigDecimal("400.00"));
        order.setRefundedAmount(BigDecimal.ZERO);
        order.setUserCouponId(99L);
        order.setCompletedAt(completedAt);

        OrderItem item1 = orderItem(101L, 2001L, 10L, "Premium Kibble", 2, "100.00", 0);
        OrderItem item2 = orderItem(102L, 2001L, 11L, "Cat Tree", 1, "300.00", 0);

        when(orderRepository.findById(2001L)).thenReturn(order);
        when(orderItemRepository.findByOrderId(2001L)).thenReturn(List.of(item1, item2));
        when(runtimeConfig.getLong("order.return-window-days", 7)).thenReturn(7L);
        when(loyaltyService.estimateClawbackPointsForRefundOrReturn(order, new BigDecimal("80.00"))).thenReturn(80);
        when(loyaltyService.estimateClawbackPointsForRefundOrReturn(order, null)).thenReturn(400);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(orderService, "loyaltyService", loyaltyService);

        // Partial preview: 1 unit of item1 ($100 out of $500 gross -> $400 * 100 / 500 = $80.00)
        ReturnPreviewResponse partial = orderService.previewReturn(
                2001L, List.of(new OrderModule.ReturnItemSelection(101L, 1)));

        assertEquals(new BigDecimal("80.00"), partial.getEstimatedRefundAmount());
        assertEquals(new BigDecimal("400.00"), partial.getRemainingRefundable());
        assertFalse(partial.isFullReturn());
        assertTrue(partial.isWithinReturnWindow());
        assertEquals(completedAt.plusDays(7), partial.getReturnDeadline());
        assertFalse(partial.isWillReleaseCoupon());
        assertEquals(80, partial.getEstimatedLoyaltyClawbackPoints());
        assertEquals(2, partial.getLineBreakdown().size());
        assertEquals(101L, partial.getLineBreakdown().get(0).getOrderItemId());
        assertEquals("Premium Kibble", partial.getLineBreakdown().get(0).getProductName());
        assertEquals(2, partial.getLineBreakdown().get(0).getMaxReturnableQty());
        assertEquals(1, partial.getLineBreakdown().get(0).getRequestedQty());
        assertEquals(new BigDecimal("80.00"), partial.getLineBreakdown().get(0).getEstimatedLineRefund());
        assertEquals(0, partial.getLineBreakdown().get(1).getRequestedQty());
        assertEquals(new BigDecimal("0.00"), partial.getLineBreakdown().get(1).getEstimatedLineRefund());

        // Verify exact Jackson JSON wire key "isFullReturn"
        ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        JsonNode json = mapper.readTree(mapper.writeValueAsString(partial));
        assertTrue(json.has("isFullReturn"), "JSON must serialize exact key isFullReturn");
        assertFalse(json.get("isFullReturn").asBoolean());
        assertTrue(json.has("estimatedRefundAmount"));
        assertTrue(json.has("remainingRefundable"));
        assertTrue(json.has("withinReturnWindow"));
        assertTrue(json.has("returnDeadline"));
        assertTrue(json.has("willReleaseCoupon"));
        assertTrue(json.has("estimatedLoyaltyClawbackPoints"));
        assertTrue(json.has("lineBreakdown"));

        // Full return preview (empty selection)
        ReturnPreviewResponse full = orderService.previewReturn(2001L, List.of());
        assertEquals(new BigDecimal("400.00"), full.getEstimatedRefundAmount());
        assertEquals(new BigDecimal("400.00"), full.getRemainingRefundable());
        assertTrue(full.isFullReturn());
        assertTrue(full.isWillReleaseCoupon());
        assertEquals(400, full.getEstimatedLoyaltyClawbackPoints());
        // Line breakdown sums exactly to 400.00: 160.00 + 240.00
        assertEquals(new BigDecimal("160.00"), full.getLineBreakdown().get(0).getEstimatedLineRefund());
        assertEquals(new BigDecimal("240.00"), full.getLineBreakdown().get(1).getEstimatedLineRefund());

        // Expired return window check
        order.setCompletedAt(LocalDateTime.now().minusDays(10));
        ReturnPreviewResponse expired = orderService.previewReturn(2001L, null);
        assertFalse(expired.isWithinReturnWindow());

        // Invalid item selection throws IllegalArgumentException
        assertThrows(IllegalArgumentException.class,
                () -> orderService.previewReturn(2001L, List.of(new OrderModule.ReturnItemSelection(101L, 5))));
        assertThrows(IllegalArgumentException.class,
                () -> orderService.previewReturn(2001L, List.of(new OrderModule.ReturnItemSelection(999L, 1))));
    }

    @Test
    void orderControllerReturnPreviewEnforcesOwnerAdminAndGuestAuthorization() {
        OrderModule orderModule = mock(OrderModule.class);
        OrderItemService orderItemService = mock(OrderItemService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        IpBlacklistService ipBlacklistService = mock(IpBlacklistService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        GuestAccessRateLimitService guestRateLimitService = mock(GuestAccessRateLimitService.class);

        OrderController controller = new OrderController(
                orderModule, orderItemService, auditLogService, ipBlacklistService);
        ReflectionTestUtils.setField(controller, "adminRoleService", adminRoleService);
        ReflectionTestUtils.setField(controller, "guestAccessRateLimitService", guestRateLimitService);

        Order memberOrder = new Order();
        memberOrder.setId(3001L);
        memberOrder.setUserId(10L);
        memberOrder.setOrderNo("SO-MEM-3001");

        Order guestOrder = new Order();
        guestOrder.setId(3002L);
        guestOrder.setUserId(999L);
        guestOrder.setGuestOrder(true);
        guestOrder.setOrderNo("SO-GUEST-3002");
        guestOrder.setContactEmail("guest@example.com");

        ReturnPreviewResponse stubPreview = new ReturnPreviewResponse(
                new BigDecimal("100.00"),
                new BigDecimal("200.00"),
                false,
                true,
                LocalDateTime.now().plusDays(5),
                false,
                100,
                List.of()
        );

        when(orderModule.getOrderById(3001L)).thenReturn(memberOrder);
        when(orderModule.getOrderById(3002L)).thenReturn(guestOrder);
        when(orderModule.previewReturn(eq(3001L), any())).thenReturn(stubPreview);
        when(orderModule.previewReturn(eq(3002L), any())).thenReturn(stubPreview);
        when(orderModule.guestOrderAccessMatches(guestOrder, "guest@example.com", "SO-GUEST-3002")).thenReturn(true);
        when(orderModule.guestOrderAccessMatches(guestOrder, "wrong@example.com", "SO-GUEST-3002")).thenReturn(false);

        // 1. Owner succeeds
        Authentication ownerAuth = auth(10L, "alice", "USER");
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("items", List.of(Map.of("orderItemId", 101L, "quantity", 1)));
        ResponseEntity<ReturnPreviewResponse> ownerResp = controller.previewReturn(3001L, body, ownerAuth);
        assertEquals(HttpStatus.OK, ownerResp.getStatusCode());
        assertEquals(new BigDecimal("100.00"), ownerResp.getBody().getEstimatedRefundAmount());
        for (Object invalid : new Object[]{null, List.of(), List.of(Map.of("orderItemId", 101.5, "quantity", 1)),
                List.of(Map.of("orderItemId", 101L, "quantity", 1.5)),
                List.of(Map.of("orderItemId", 101L, "quantity", 4294967297L))}) {
            Map<String, Object> invalidBody = new LinkedHashMap<>();
            invalidBody.put("items", invalid);
            assertThrows(IllegalArgumentException.class, () -> controller.previewReturn(3001L, invalidBody, ownerAuth));
        }

        // 2. Other non-admin user rejected 403
        Authentication otherAuth = auth(11L, "bob", "USER");
        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                () -> controller.previewReturn(3001L, body, otherAuth));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());

        // 3. Admin with /admin/orders permission succeeds
        Authentication adminAuth = auth(1L, "admin", "ADMIN");
        when(adminRoleService.canAccess(1L, "/admin/orders")).thenReturn(true);
        ResponseEntity<ReturnPreviewResponse> adminResp = controller.previewReturn(3001L, null, adminAuth);
        assertEquals(HttpStatus.OK, adminResp.getStatusCode());

        // 4. Guest with valid credentials succeeds
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/orders/guest/3002/return-preview");
        Map<String, Object> guestBody = new LinkedHashMap<>();
        guestBody.put("guestEmail", "guest@example.com");
        guestBody.put("orderNo", "SO-GUEST-3002");
        guestBody.put("items", List.of(Map.of("orderItemId", 201L, "quantity", 1)));
        ResponseEntity<ReturnPreviewResponse> guestResp = controller.previewGuestReturn(3002L, guestBody, request);
        assertEquals(HttpStatus.OK, guestResp.getStatusCode());
        verify(guestRateLimitService).assertAllowed("order-read", "SO-GUEST-3002", "guest@example.com", request);

        // 5. Guest with invalid credentials rejected 403 & failure recorded
        Map<String, Object> badGuestBody = Map.of("guestEmail", "wrong@example.com", "orderNo", "SO-GUEST-3002");
        ResponseStatusException guestForbidden = assertThrows(ResponseStatusException.class,
                () -> controller.previewGuestReturn(3002L, badGuestBody, request));
        assertEquals(HttpStatus.FORBIDDEN, guestForbidden.getStatus());
        verify(guestRateLimitService).recordFailure("order-read", "SO-GUEST-3002", "wrong@example.com", request);
    }

    private static OrderItem orderItem(Long id,
                                       Long orderId,
                                       Long productId,
                                       String name,
                                       int quantity,
                                       String price,
                                       int returnedQuantity) {
        OrderItem item = new OrderItem();
        item.setId(id);
        item.setOrderId(orderId);
        item.setProductId(productId);
        item.setProductNameSnapshot(name);
        item.setQuantity(quantity);
        item.setPrice(new BigDecimal(price));
        item.setReturnedQuantity(returnedQuantity);
        return item;
    }

    private static Authentication auth(Long id, String username, String role) {
        User user = new User();
        user.setId(id);
        user.setUsername(username);
        user.setRole(role);
        user.setStatus("ACTIVE");
        UserDetailsImpl details = UserDetailsImpl.build(user);
        return new UsernamePasswordAuthenticationToken(details, null, details.getAuthorities());
    }
}
