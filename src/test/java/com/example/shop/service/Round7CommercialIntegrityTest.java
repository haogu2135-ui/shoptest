package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.CouponUpsertRequest;
import com.example.shop.dto.GuestCouponQuoteRequest;
import com.example.shop.dto.GuestCouponQuoteResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.Product;
import com.example.shop.entity.UserCoupon;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class Round7CommercialIntegrityTest {
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    @Test
    void couponServicePreservesPrivateScopeOnCreateFilterAndAuthenticatedCodeRedemptionOnly() {
        CouponRepository couponRepository = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        CouponService couponService = new CouponService(
                couponRepository, userCouponMapper, mock(UserMapper.class),
                mock(PetBirthdayCouponService.class), runtimeConfig);

        CouponUpsertRequest draft = new CouponUpsertRequest();
        draft.setName("VIP Influencer 20%");
        draft.setCode("VIP20");
        draft.setCouponType("DISCOUNT");
        draft.setScope("PRIVATE");
        draft.setStatus("ACTIVE");
        draft.setDiscountPercent(20);
        draft.setTotalQuantity(50);

        when(couponRepository.findByCodeIgnoreCase("VIP20")).thenReturn(Optional.empty());
        when(couponRepository.save(any(Coupon.class))).thenAnswer(inv -> {
            Coupon c = inv.getArgument(0);
            c.setId(701L);
            return c;
        });

        Coupon saved = couponService.save(draft, null);
        assertEquals("PRIVATE", saved.getScope());

        // Admin scope filter preserves PRIVATE instead of coercing to null
        when(couponRepository.searchAdminCoupons(isNull(), isNull(), isNull(), eq("PRIVATE"), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(saved)));
        Page<Coupon> filtered = couponService.searchAdminCoupons(null, null, "PRIVATE", 0, 20);
        assertEquals(1, filtered.getTotalElements());
        verify(couponRepository).searchAdminCoupons(isNull(), isNull(), isNull(), eq("PRIVATE"), any(Pageable.class));

        // Authenticated redeemByCode succeeds for PRIVATE
        when(couponRepository.findByCodeIgnoreCase("VIP20")).thenReturn(Optional.of(saved));
        when(couponRepository.findByIdForUpdate(701L)).thenReturn(Optional.of(saved));
        when(userCouponMapper.countByCouponIdAndUserId(701L, 88L)).thenReturn(0);
        when(couponRepository.incrementClaimedQuantity(701L)).thenReturn(1);
        UserCoupon redeemed = couponService.redeemByCode("vip20", 88L);
        assertNotNull(redeemed);
        assertEquals("PRIVATE", redeemed.getCouponScope());

        // Public claim endpoint still rejects PRIVATE
        IllegalStateException claimEx = assertThrows(IllegalStateException.class,
                () -> couponService.claim(701L, 88L));
        assertEquals("Coupon is not available for public claim", claimEx.getMessage());

        // Guest promo quote still rejects PRIVATE uniformly
        GuestCouponQuoteRequest guestReq = new GuestCouponQuoteRequest();
        guestReq.setCode("VIP20");
        guestReq.setSubtotal(new BigDecimal("500.00"));
        GuestCouponQuoteResponse guestQuote = couponService.quoteGuestPromoCode(guestReq);
        assertFalse(guestQuote.isValid());
        assertEquals(GuestCouponQuoteResponse.REASON_COUPON_NOT_FOUND, guestQuote.getReasonCode());

        // ASSIGNED remains 404 on redeemByCode
        Coupon assigned = new Coupon();
        assigned.setId(702L);
        assigned.setCode("ONLYME");
        assigned.setScope("ASSIGNED");
        assigned.setStatus("ACTIVE");
        when(couponRepository.findByCodeIgnoreCase("ONLYME")).thenReturn(Optional.of(assigned));
        ResponseStatusException assignedEx = assertThrows(ResponseStatusException.class,
                () -> couponService.redeemByCode("ONLYME", 88L));
        assertEquals(HttpStatus.NOT_FOUND, assignedEx.getStatus());
    }

    @Test
    void stripeSecondPartialRefundReconcilesEvenWhenRefundReferenceRepeatsChargeId() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderModule orderModule = mock(OrderModule.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn("whsec_r7_test");

        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "orderService", orderModule);
        ReflectionTestUtils.setField(paymentService, "runtimeConfig", runtimeConfig);

        Payment afterFirstPartial = new Payment();
        afterFirstPartial.setId(710L);
        afterFirstPartial.setOrderId(910L);
        afterFirstPartial.setOrderNo("SO-R7-910");
        afterFirstPartial.setChannel("STRIPE");
        afterFirstPartial.setStatus("PAID");
        afterFirstPartial.setAmount(new BigDecimal("100.00"));
        afterFirstPartial.setRefundedAmount(new BigDecimal("30.00"));
        afterFirstPartial.setRefundReference("ch_910"); // fell back to chargeId on 1st partial refund

        Payment afterSecondPartial = new Payment();
        afterSecondPartial.setId(710L);
        afterSecondPartial.setOrderId(910L);
        afterSecondPartial.setOrderNo("SO-R7-910");
        afterSecondPartial.setChannel("STRIPE");
        afterSecondPartial.setStatus("PAID");
        afterSecondPartial.setAmount(new BigDecimal("100.00"));
        afterSecondPartial.setRefundedAmount(new BigDecimal("70.00"));
        afterSecondPartial.setRefundReference("ch_910,ch_910:70.00");

        when(paymentRepository.findByTransactionId("pi_r7_910")).thenReturn(afterFirstPartial);
        when(paymentRepository.markRefunding(710L)).thenReturn(1);
        when(paymentRepository.recordPartialRefund(710L, new BigDecimal("70.00"), "ch_910,ch_910:70.00", "PAID"))
                .thenReturn(1);
        when(paymentRepository.findById(710L)).thenReturn(afterSecondPartial);

        // No refunds.data expanded -> effectiveRef falls back to ch_910, yet cumulative amount_refunded increased 30 -> 70
        String payload = "{\"id\":\"evt_r7_partial_2\",\"object\":\"event\",\"type\":\"charge.refunded\","
                + "\"data\":{\"object\":{\"id\":\"ch_910\",\"object\":\"charge\",\"payment_intent\":\"pi_r7_910\","
                + "\"currency\":\"mxn\",\"amount\":10000,\"amount_refunded\":7000,\"refunded\":false}}}";

        Payment result = paymentService.handleStripeWebhook(payload, stripeSignature(payload, "whsec_r7_test"));
        assertNotNull(result);
        assertEquals(new BigDecimal("70.00"), result.getRefundedAmount());
        verify(paymentRepository).recordPartialRefund(710L, new BigDecimal("70.00"), "ch_910,ch_910:70.00", "PAID");
        verify(orderModule).finalizeExternalProviderRefund(
                910L, new BigDecimal("70.00"), "ch_910:70.00", "Stripe webhook partial charge.refunded");
    }

    @Test
    void mercadoPagoApprovedPartiallyRefundedReconcilesFirstAndSecondPartialRefunds() throws Exception {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderModule orderModule = mock(OrderModule.class);
        PaymentChannelConfig mpChannelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel mpChannel = new PaymentChannelConfig.Channel();
        mpChannel.setCode("MERCADO_PAGO");
        mpChannel.setEnabled(true);
        mpChannel.setProvider("MERCADO_PAGO");
        mpChannel.setCurrency("MXN");
        mpChannelConfig.setChannels(List.of(mpChannel));

        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "orderService", orderModule);
        ReflectionTestUtils.setField(paymentService, "paymentChannelConfig", mpChannelConfig);

        Payment paid = new Payment();
        paid.setId(720L);
        paid.setOrderId(920L);
        paid.setOrderNo("SO-R7-920");
        paid.setChannel("MERCADO_PAGO");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("200.00"));
        paid.setRefundedAmount(BigDecimal.ZERO);
        paid.setProviderReference("mp_pay_920");

        Payment afterFirst = new Payment();
        afterFirst.setId(720L);
        afterFirst.setOrderId(920L);
        afterFirst.setOrderNo("SO-R7-920");
        afterFirst.setChannel("MERCADO_PAGO");
        afterFirst.setStatus("PAID");
        afterFirst.setAmount(new BigDecimal("200.00"));
        afterFirst.setRefundedAmount(new BigDecimal("50.00"));
        afterFirst.setRefundReference("mp_pay_920:50.00");

        Payment afterSecond = new Payment();
        afterSecond.setId(720L);
        afterSecond.setOrderId(920L);
        afterSecond.setOrderNo("SO-R7-920");
        afterSecond.setChannel("MERCADO_PAGO");
        afterSecond.setStatus("PAID");
        afterSecond.setAmount(new BigDecimal("200.00"));
        afterSecond.setRefundedAmount(new BigDecimal("120.00"));
        afterSecond.setRefundReference("mp_pay_920:50.00,mp_pay_920:120.00");

        when(paymentRepository.markRefunding(720L)).thenReturn(1);
        when(paymentRepository.recordPartialRefund(720L, new BigDecimal("50.00"), "mp_pay_920:50.00", "PAID"))
                .thenReturn(1);
        when(paymentRepository.recordPartialRefund(720L, new BigDecimal("120.00"), "mp_pay_920:50.00,mp_pay_920:120.00", "PAID"))
                .thenReturn(1);
        when(paymentRepository.findById(720L)).thenReturn(afterFirst, afterSecond);

        java.lang.reflect.Method processMpMethod = PaymentService.class.getDeclaredMethod(
                "processMercadoPagoPaymentPayload", Payment.class, JsonNode.class, String.class, String.class);
        processMpMethod.setAccessible(true);

        JsonNode mpPayload1 = OBJECT_MAPPER.readTree(
                "{\"id\":\"mp_pay_920\",\"status\":\"approved\",\"status_detail\":\"partially_refunded\","
                        + "\"external_reference\":\"SO-R7-920\",\"currency_id\":\"MXN\","
                        + "\"transaction_amount\":200.00,\"transaction_amount_refunded\":50.00}");
        Payment res1 = (Payment) processMpMethod.invoke(
                paymentService, paid, mpPayload1, "mp_pay_920", "Mercado Pago webhook");
        assertNotNull(res1);
        assertEquals(new BigDecimal("50.00"), res1.getRefundedAmount());
        verify(orderModule).finalizeExternalProviderRefund(
                920L, new BigDecimal("50.00"), "mp_pay_920:50.00", "Mercado Pago webhook partial refund");

        JsonNode mpPayload2 = OBJECT_MAPPER.readTree(
                "{\"id\":\"mp_pay_920\",\"status\":\"approved\",\"status_detail\":\"partially_refunded\","
                        + "\"external_reference\":\"SO-R7-920\",\"currency_id\":\"MXN\","
                        + "\"transaction_amount\":200.00,\"transaction_amount_refunded\":120.00}");
        Payment res2 = (Payment) processMpMethod.invoke(
                paymentService, afterFirst, mpPayload2, "mp_pay_920", "Mercado Pago webhook");
        assertNotNull(res2);
        assertEquals(new BigDecimal("120.00"), res2.getRefundedAmount());
        verify(orderModule).finalizeExternalProviderRefund(
                920L, new BigDecimal("120.00"), "mp_pay_920:120.00", "Mercado Pago webhook partial refund");
    }

    @Test
    void refundServicePartialFinalizeIsIdempotentOnConcurrentWebhookAndAlertsOnStaleRetryFailure() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        SystemAlertService systemAlertService = mock(SystemAlertService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getBoolean(eq("payment.gateway-allow-local"), eq(false))).thenReturn(true);
        when(runtimeConfig.getBoolean(anyString(), eq(true))).thenReturn(true);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getLong(anyString(), org.mockito.ArgumentMatchers.anyLong())).thenAnswer(inv -> inv.getArgument(1));
        CircuitBreakerService circuitBreakerService = new CircuitBreakerService(runtimeConfig);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();

        RefundService refundService = new RefundService();
        ReflectionTestUtils.setField(refundService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(refundService, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(refundService, "systemAlertService", systemAlertService);
        ReflectionTestUtils.setField(refundService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(refundService, "circuitBreakerService", circuitBreakerService);

        // 1. finalizePartialRefundedPayment treats updated==0 as idempotent when latest.refundedAmount >= target
        Payment alreadyFinalizedByWebhook = new Payment();
        alreadyFinalizedByWebhook.setId(730L);
        alreadyFinalizedByWebhook.setStatus("PAID");
        alreadyFinalizedByWebhook.setRefundedAmount(new BigDecimal("40.00"));
        when(paymentRepository.recordPartialRefund(730L, new BigDecimal("40.00"), "re_730", "PAID")).thenReturn(0);
        when(paymentRepository.findById(730L)).thenReturn(alreadyFinalizedByWebhook);

        Payment finalized = ReflectionTestUtils.invokeMethod(
                refundService, "finalizePartialRefundedPayment",
                730L, new BigDecimal("40.00"), "re_730", "PAID");
        assertNotNull(finalized);
        assertEquals(new BigDecimal("40.00"), finalized.getRefundedAmount());

        // 2. Ambiguous provider failure raises alert even when !newlyClaimed (stale REFUNDING retry)
        Order order = new Order();
        order.setId(931L);
        order.setOrderNo("SO-R7-931");
        Payment staleRefunding = new Payment();
        staleRefunding.setId(731L);
        staleRefunding.setOrderId(931L);
        staleRefunding.setChannel("CUSTOM_API");
        staleRefunding.setStatus("REFUNDING");
        staleRefunding.setAmount(new BigDecimal("150.00"));
        staleRefunding.setUpdatedAt(LocalDateTime.now().minusMinutes(10));

        PaymentChannelConfig.Channel genericChannel = new PaymentChannelConfig.Channel();
        genericChannel.setCode("CUSTOM_API");
        genericChannel.setEnabled(true);
        genericChannel.setProvider("GENERIC_API");
        genericChannel.setRefundMode("GENERIC_API");
        genericChannel.setRefundUrl("http://127.0.0.1:9999/refund");
        channelConfig.setChannels(List.of(genericChannel));

        when(paymentRepository.findLatestPaidByOrderId(931L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(931L)).thenReturn(null);
        when(paymentRepository.findLatestByOrderId(931L)).thenReturn(staleRefunding);
        when(paymentRepository.claimExpiredRefundingPayment(eq(731L), any(LocalDateTime.class))).thenReturn(1);

        // RestTemplate throws timeout/5xx -> non-deterministic failure while newlyClaimed==false
        org.springframework.web.client.RestTemplate restTemplate = mock(org.springframework.web.client.RestTemplate.class);
        when(restTemplate.exchange(
                anyString(),
                eq(org.springframework.http.HttpMethod.POST),
                any(org.springframework.http.HttpEntity.class),
                eq(String.class)))
                .thenThrow(new org.springframework.web.client.ResourceAccessException("Read timed out"));
        ReflectionTestUtils.setField(refundService, "restTemplate", restTemplate);

        assertThrows(IllegalStateException.class, () -> refundService.refundPaidPayment(order, "Retry after timeout"));
        verify(systemAlertService).recordSecurityEvent(
                eq("ERROR"), eq("PAYMENT_RECONCILIATION"), anyString(), anyString(),
                eq("refund:ambiguous:payment:731"), anyString());
    }

    @Test
    void externalRefundOnInFlightReturnRefundingDoesNotAutoRestockOrOverwriteStatus() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        LoyaltyService loyaltyService = mock(LoyaltyService.class);
        SystemAlertService systemAlertService = mock(SystemAlertService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "loyaltyService", loyaltyService);
        ReflectionTestUtils.setField(orderService, "systemAlertService", systemAlertService);

        Order inFlightReturn = new Order();
        inFlightReturn.setId(940L);
        inFlightReturn.setOrderNo("SO-R7-940");
        inFlightReturn.setUserId(40L);
        inFlightReturn.setTotalAmount(new BigDecimal("300.00"));
        inFlightReturn.setRefundedAmount(BigDecimal.ZERO);
        inFlightReturn.setStatus("RETURN_REFUNDING");
        inFlightReturn.setShippedAt(LocalDateTime.now().minusDays(3));

        when(orderRepository.findByIdForUpdate(940L)).thenReturn(inFlightReturn);
        when(orderRepository.recordPartialRefund(
                eq(940L), eq("RETURN_REFUNDING"), eq("RETURN_REFUNDING"), anyString(), eq(new BigDecimal("300.00"))))
                .thenReturn(1);

        boolean ok = orderService.finalizeExternalProviderRefund(
                940L, new BigDecimal("300.00"), "re_race_940", "Stripe webhook charge.refunded");
        assertTrue(ok);
        verify(orderRepository, never()).markRefunded(any(), any(), any());
        verify(orderRepository).recordPartialRefund(
                eq(940L), eq("RETURN_REFUNDING"), eq("RETURN_REFUNDING"), anyString(), eq(new BigDecimal("300.00")));
        verifyNoInteractions(productRepository);
        verify(systemAlertService).recordSecurityEvent(
                eq("WARNING"), eq("PAYMENT_RECONCILIATION"), anyString(), anyString(),
                eq("external-refund:reconcile:order:940"), anyString());
    }

    @Test
    void completeReturnRollsBackToReturnShippedOnDeterministic4xxRejection() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        RefundService refundService = spy(new RefundService());

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);

        Order returnShipped = new Order();
        returnShipped.setId(950L);
        returnShipped.setOrderNo("SO-R7-950");
        returnShipped.setStatus("RETURN_SHIPPED");
        returnShipped.setReturnReason("Damaged box");
        returnShipped.setTotalAmount(new BigDecimal("180.00"));

        when(orderRepository.findByIdForUpdate(950L)).thenReturn(returnShipped);
        when(orderRepository.markReturnRefundingIfCurrent(950L, "RETURN_SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(orderItemRepository.findByOrderId(950L)).thenReturn(List.of());
        doThrow(new IllegalArgumentException("Manual refund reference is required"))
                .when(refundService).refundPaidPayment(returnShipped, "Damaged box");

        assertThrows(IllegalArgumentException.class, () -> orderService.completeReturn(950L));
        verify(orderRepository).markReturnRefundingIfCurrent(950L, "RETURN_REFUNDING", "RETURN_SHIPPED");
    }

    @Test
    void paymentExpiryPreReconcilesCapturedProviderPaymentAndRespectsSchedulerLease() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        SchedulerLeaseService leaseService = mock(SchedulerLeaseService.class);
        PaymentService paymentService = spy(new PaymentService());
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "schedulerLeaseService", leaseService);

        // 1. When lease is NOT acquired, sweep does not touch DB
        when(leaseService.runWithLease(eq("payment:expire-pending"), any(Duration.class), any(Runnable.class)))
                .thenReturn(false);
        paymentService.expirePendingPayments();
        verifyNoInteractions(paymentRepository);

        // 2. When lease IS acquired, Stripe PENDING payment with providerReference polls provider and skips expiry if PAID
        when(leaseService.runWithLease(eq("payment:expire-pending"), any(Duration.class), any(Runnable.class)))
                .thenAnswer(inv -> {
                    Runnable task = inv.getArgument(2);
                    task.run();
                    return true;
                });

        Payment capturedStale = new Payment();
        capturedStale.setId(760L);
        capturedStale.setOrderId(960L);
        capturedStale.setOrderNo("SO-R7-960");
        capturedStale.setChannel("STRIPE");
        capturedStale.setStatus("PENDING");
        capturedStale.setProviderReference("cs_live_960");
        capturedStale.setExpiresAt(LocalDateTime.now().minusMinutes(5));

        Payment syncedPaid = new Payment();
        syncedPaid.setId(760L);
        syncedPaid.setStatus("PAID");

        when(paymentRepository.findExpiredPending(null, 500)).thenReturn(List.of(capturedStale));
        doReturn(syncedPaid).when(paymentService).reconcilePendingPaymentBeforeExpiry(capturedStale);

        paymentService.expirePendingPayments();

        verify(paymentService).reconcilePendingPaymentBeforeExpiry(capturedStale);
        verify(paymentRepository, never()).markExpired(760L);
    }

    @Test
    void orderSchedulersRespectLeaseAndStockReserveRestockRecordLedgerMovements() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        ProductVariantService variantService = mock(ProductVariantService.class);
        SchedulerLeaseService leaseService = mock(SchedulerLeaseService.class);
        InventoryStockLedgerService ledgerService = mock(InventoryStockLedgerService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "productVariantService", variantService);
        ReflectionTestUtils.setField(orderService, "schedulerLeaseService", leaseService);
        ReflectionTestUtils.setField(orderService, "inventoryStockLedgerService", ledgerService);

        when(leaseService.runWithLease(anyString(), any(Duration.class), any(Runnable.class))).thenReturn(false);
        assertEquals(0, orderService.cancelExpiredUnpaidOrders().getScannedCount());
        assertEquals(0, orderService.autoCompleteShippedOrders().getScannedCount());
        verifyNoInteractions(orderRepository);

        // Stock reserve records negative delta
        Product product = new Product();
        product.setId(501L);
        product.setName("Kibble");
        product.setStock(12);
        when(variantService.resolveStockUnitsPerQuantity(product, null)).thenReturn(1);
        when(productRepository.decreaseStock(501L, 3)).thenReturn(1);
        when(variantService.decreaseVariantStock(product, null, 3)).thenReturn(false);

        ReflectionTestUtils.invokeMethod(orderService, "reserveProductStock", product, null, 3);
        verify(ledgerService).recordMovement(
                eq(501L), eq("ORDER_RESERVE"), eq(-3), eq(12), eq(9),
                eq("ORDER"), isNull(), eq("CHECKOUT"), anyString());

        // Simple restock records positive delta
        OrderItem item = new OrderItem();
        item.setOrderId(888L);
        item.setProductId(501L);
        item.setQuantity(3);
        Product afterRestock = new Product();
        afterRestock.setId(501L);
        afterRestock.setStock(12);
        when(productRepository.increaseStock(501L, 3)).thenReturn(1);
        when(productRepository.findById(501L)).thenReturn(Optional.of(afterRestock));

        ReflectionTestUtils.invokeMethod(orderService, "restoreSimpleProductStock",
                java.util.Map.of(501L, List.of(item)));
        verify(ledgerService).recordMovement(
                eq(501L), eq("ORDER_RESTOCK"), eq(3), eq(9), eq(12),
                eq("ORDER"), eq("888"), eq("SYSTEM"), anyString());
    }

    @Test
    void orderMapperSetsReturnedAtOnPartialReturnAndFiltersAdminOrdersByExactUserId() throws Exception {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:r7_order_mapper_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1");
        ds.setUser("sa");
        ds.setPassword("");

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("CREATE ALIAS IF NOT EXISTS SUBSTRING_INDEX AS $$ "
                    + "String subIdx(String str, String delim, int count) { "
                    + "if (str == null || delim == null) return str; "
                    + "int idx = str.indexOf(delim); return idx >= 0 ? str.substring(0, idx) : str; } $$");
            stmt.execute("DROP TABLE IF EXISTS orders");
            stmt.execute("DROP TABLE IF EXISTS users");
            stmt.execute("CREATE TABLE users ("
                    + "id BIGINT PRIMARY KEY, username VARCHAR(100), email VARCHAR(120), phone VARCHAR(50), status VARCHAR(20))");
            stmt.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, order_no VARCHAR(32), user_id BIGINT NOT NULL, "
                    + "total_amount DECIMAL(10,2), original_amount DECIMAL(10,2), discount_amount DECIMAL(10,2), "
                    + "shipping_fee DECIMAL(10,2), user_coupon_id BIGINT, coupon_id BIGINT, coupon_name VARCHAR(100), "
                    + "status VARCHAR(32), shipping_address VARCHAR(255), recipient_name VARCHAR(100), "
                    + "recipient_phone VARCHAR(50), contact_email VARCHAR(120), customer_note VARCHAR(255), "
                    + "guest_order BOOLEAN DEFAULT FALSE, payment_method VARCHAR(50), tracking_number VARCHAR(100), "
                    + "tracking_carrier_code VARCHAR(80), tracking_carrier_name VARCHAR(100), "
                    + "return_tracking_number VARCHAR(100), return_reason VARCHAR(255), "
                    + "return_rejection_reason VARCHAR(255), return_image_urls VARCHAR(500), "
                    + "refunded_amount DECIMAL(10,2) DEFAULT 0.00, invoice_requested BOOLEAN DEFAULT FALSE, "
                    + "tax_rfc VARCHAR(13), tax_legal_name VARCHAR(200), tax_cfdi_use VARCHAR(10), "
                    + "tax_postal_code VARCHAR(10), tax_regime VARCHAR(10), "
                    + "return_requested_at TIMESTAMP NULL, return_approved_at TIMESTAMP NULL, "
                    + "return_rejected_at TIMESTAMP NULL, return_shipped_at TIMESTAMP NULL, "
                    + "returned_at TIMESTAMP NULL, refunded_at TIMESTAMP NULL, shipped_at TIMESTAMP NULL, "
                    + "completed_at TIMESTAMP NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, "
                    + "updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");

            stmt.execute("INSERT INTO users (id, username, email, phone) VALUES (10, 'ana', 'ana@test.com', '5551')");
            stmt.execute("INSERT INTO users (id, username, email, phone) VALUES (11, 'anabel', 'anabel@test.com', '5552')");
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, shipping_address, payment_method, invoice_requested) "
                    + "VALUES (1, 'SO-1', 10, 200.00, 'RETURN_REFUNDING', 'Addr 1', 'STRIPE', TRUE)");
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, shipping_address, payment_method, invoice_requested) "
                    + "VALUES (2, 'SO-2', 11, 300.00, 'COMPLETED', 'Addr 2', 'STRIPE', FALSE)");
        }

        Configuration config = new Configuration(new Environment("test", new JdbcTransactionFactory(), ds));
        config.addMapper(OrderRepository.class);
        try (InputStream xml = Resources.getResourceAsStream("mapper/OrderMapper.xml")) {
            new XMLMapperBuilder(xml, config, "mapper/OrderMapper.xml", config.getSqlFragments()).parse();
        }
        SqlSessionFactory factory = new SqlSessionFactoryBuilder().build(config);

        try (SqlSession session = factory.openSession(true)) {
            OrderRepository repo = session.getMapper(OrderRepository.class);

            // 1. Exact userId filter prevents cross-customer PII leakage for short username 'ana' vs 'anabel'
            assertEquals(1, repo.countAdminOrdersWithFilters(null, null, null, null, 10L));
            List<Order> user10Orders = repo.searchAdminOrdersWithFilters(null, null, null, null, 10L, 0, 10);
            assertEquals(1, user10Orders.size());
            assertEquals(10L, user10Orders.get(0).getUserId());

            // Combined invoiceRequested + userId filter
            assertEquals(1, repo.countAdminOrdersWithFilters(null, null, null, Boolean.TRUE, 10L));
            assertEquals(0, repo.countAdminOrdersWithFilters(null, null, null, Boolean.FALSE, 10L));

            // 2. recordPartialRefund sets returned_at when nextStatus = 'RETURNED'
            int updated = repo.recordPartialRefund(1L, "RETURN_REFUNDING", "RETURNED", "Partial item return", new BigDecimal("100.00"));
            assertEquals(1, updated);
            Order returnedOrder = repo.findById(1L);
            assertEquals("RETURNED", returnedOrder.getStatus());
            assertEquals(new BigDecimal("100.00"), returnedOrder.getRefundedAmount());
            assertNotNull(returnedOrder.getReturnedAt(), "returned_at must be populated when partial return completes");

            // 3. recordPartialRefund keeps returned_at NULL when nextStatus != 'RETURNED'
            int updated2 = repo.recordPartialRefund(2L, "COMPLETED", "COMPLETED", "Goodwill partial refund", new BigDecimal("50.00"));
            assertEquals(1, updated2);
            Order partialCompleted = repo.findById(2L);
            assertNull(partialCompleted.getReturnedAt(), "returned_at must remain NULL for non-RETURNED partial refund");
        }
    }

    private static String stripeSignature(String payload, String secret) {
        try {
            long ts = Instant.now().getEpochSecond();
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] digest = mac.doFinal((ts + "." + payload).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return "t=" + ts + ",v1=" + hex;
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
