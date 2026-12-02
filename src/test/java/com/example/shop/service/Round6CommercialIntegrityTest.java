package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.config.WebMvcConfig;
import com.example.shop.controller.PaymentController;
import com.example.shop.dto.GuestCouponQuoteRequest;
import com.example.shop.dto.GuestCouponQuoteResponse;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.StockAlertResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.Product;
import com.example.shop.entity.Review;
import com.example.shop.entity.ReviewHelpfulVote;
import com.example.shop.entity.StockAlert;
import com.example.shop.entity.User;
import com.example.shop.module.order.OrderModule;
import com.example.shop.module.payment.PaymentModule;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.ReviewHelpfulVoteRepository;
import com.example.shop.repository.ReviewRepository;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.impl.ReviewServiceImpl;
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
import org.mockito.InOrder;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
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
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class Round6CommercialIntegrityTest {

    @Test
    void stripePartialChargeRefundedWebhookShortCircuitsIdempotentlyWithoutCorruptingPaidStatus() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderModule orderModule = mock(OrderModule.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn("whsec_r6_test");

        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "orderService", orderModule);
        ReflectionTestUtils.setField(paymentService, "runtimeConfig", runtimeConfig);

        Payment alreadyPartiallyRefunded = new Payment();
        alreadyPartiallyRefunded.setId(601L);
        alreadyPartiallyRefunded.setOrderId(901L);
        alreadyPartiallyRefunded.setOrderNo("SO-R6-901");
        alreadyPartiallyRefunded.setChannel("STRIPE");
        alreadyPartiallyRefunded.setStatus("PAID");
        alreadyPartiallyRefunded.setAmount(new BigDecimal("100.00"));
        alreadyPartiallyRefunded.setRefundedAmount(new BigDecimal("40.00"));
        alreadyPartiallyRefunded.setRefundReference("re_admin_40");
        when(paymentRepository.findByTransactionId("pi_r6_901")).thenReturn(alreadyPartiallyRefunded);

        String payload = "{\"id\":\"evt_partial_idem_1\",\"object\":\"event\",\"type\":\"charge.refunded\","
                + "\"data\":{\"object\":{\"id\":\"ch_901\",\"object\":\"charge\",\"payment_intent\":\"pi_r6_901\","
                + "\"currency\":\"mxn\",\"amount\":10000,\"amount_refunded\":4000,\"refunded\":false,"
                + "\"refunds\":{\"data\":[{\"id\":\"re_admin_40\"}]}}}}";

        Payment result = paymentService.handleStripeWebhook(payload, stripeSignature(payload, "whsec_r6_test"));

        assertNotNull(result);
        assertEquals("PAID", result.getStatus());
        verify(paymentRepository, never()).update(any(Payment.class));
        verify(paymentRepository, never()).markRefunding(any());
        verify(paymentRepository, never()).markRefunded(any(), any());
        verify(paymentRepository, never()).recordPartialRefund(any(), any(), any(), any());
        verifyNoInteractions(orderModule);
    }

    @Test
    void stripeExternalPartialChargeRefundedRecordsPartialRefundAndReconcilesOrder() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderModule orderModule = mock(OrderModule.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("stripe.webhook-secret", "")).thenReturn("whsec_r6_test");

        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "orderService", orderModule);
        ReflectionTestUtils.setField(paymentService, "runtimeConfig", runtimeConfig);

        Payment paid = new Payment();
        paid.setId(602L);
        paid.setOrderId(902L);
        paid.setOrderNo("SO-R6-902");
        paid.setChannel("STRIPE");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("100.00"));
        paid.setRefundedAmount(BigDecimal.ZERO);

        Payment afterPartial = new Payment();
        afterPartial.setId(602L);
        afterPartial.setOrderId(902L);
        afterPartial.setOrderNo("SO-R6-902");
        afterPartial.setChannel("STRIPE");
        afterPartial.setStatus("PAID");
        afterPartial.setAmount(new BigDecimal("100.00"));
        afterPartial.setRefundedAmount(new BigDecimal("35.00"));
        afterPartial.setRefundReference("re_ext_35");

        when(paymentRepository.findByTransactionId("pi_r6_902")).thenReturn(paid);
        when(paymentRepository.markRefunding(602L)).thenReturn(1);
        when(paymentRepository.recordPartialRefund(602L, new BigDecimal("35.00"), "re_ext_35", "PAID")).thenReturn(1);
        when(paymentRepository.findById(602L)).thenReturn(afterPartial);

        String payload = "{\"id\":\"evt_partial_ext_1\",\"object\":\"event\",\"type\":\"charge.refunded\","
                + "\"data\":{\"object\":{\"id\":\"ch_902\",\"object\":\"charge\",\"payment_intent\":\"pi_r6_902\","
                + "\"currency\":\"mxn\",\"amount\":10000,\"amount_refunded\":3500,\"refunded\":false,"
                + "\"refunds\":{\"data\":[{\"id\":\"re_ext_35\"}]}}}}";

        Payment result = paymentService.handleStripeWebhook(payload, stripeSignature(payload, "whsec_r6_test"));

        assertNotNull(result);
        assertEquals("PAID", result.getStatus());
        assertEquals(new BigDecimal("35.00"), result.getRefundedAmount());
        verify(paymentRepository).recordPartialRefund(602L, new BigDecimal("35.00"), "re_ext_35", "PAID");
        verify(paymentRepository, never()).markRefunded(any(), any());
        verify(paymentRepository, never()).update(any(Payment.class));
        verify(orderModule).finalizeExternalProviderRefund(
                902L, new BigDecimal("35.00"), "re_ext_35", "Stripe webhook partial charge.refunded");
    }

    @Test
    void recordExternalProviderRefundUsesRecordPartialRefundForPartialMercadoPagoAmount() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderModule orderModule = mock(OrderModule.class);
        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "orderService", orderModule);

        Payment paid = new Payment();
        paid.setId(603L);
        paid.setOrderId(903L);
        paid.setOrderNo("SO-R6-903");
        paid.setChannel("MERCADO_PAGO");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("200.00"));
        paid.setRefundedAmount(BigDecimal.ZERO);

        Payment updated = new Payment();
        updated.setId(603L);
        updated.setOrderId(903L);
        updated.setStatus("PAID");
        updated.setAmount(new BigDecimal("200.00"));
        updated.setRefundedAmount(new BigDecimal("60.00"));
        updated.setRefundReference("mp_ref_60");

        when(paymentRepository.markRefunding(603L)).thenReturn(1);
        when(paymentRepository.recordPartialRefund(603L, new BigDecimal("60.00"), "mp_ref_60", "PAID")).thenReturn(1);
        when(paymentRepository.findById(603L)).thenReturn(updated);

        Payment result = ReflectionTestUtils.invokeMethod(
                paymentService,
                "recordExternalProviderRefund",
                paid,
                "mp_ref_60",
                "Mercado Pago webhook refunded",
                new BigDecimal("60.00"));

        assertNotNull(result);
        assertEquals("PAID", result.getStatus());
        verify(paymentRepository).recordPartialRefund(603L, new BigDecimal("60.00"), "mp_ref_60", "PAID");
        verify(paymentRepository, never()).markRefunded(any(), any());
        verify(orderModule).finalizeExternalProviderRefund(
                903L, new BigDecimal("60.00"), "mp_ref_60", "Mercado Pago webhook refunded");
    }

    @Test
    void refundServiceFinalRefundPreservesEarlierPartialRefundReferences() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        RefundService refundService = new RefundService();
        ReflectionTestUtils.setField(refundService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(refundService, "paymentChannelConfig", channelConfig);

        Order order = new Order();
        order.setId(904L);
        order.setOrderNo("SO-R6-904");

        Payment partiallyRefunded = new Payment();
        partiallyRefunded.setId(604L);
        partiallyRefunded.setOrderId(904L);
        partiallyRefunded.setChannel("OXXO");
        partiallyRefunded.setStatus("PAID");
        partiallyRefunded.setAmount(new BigDecimal("100.00"));
        partiallyRefunded.setRefundedAmount(new BigDecimal("40.00"));
        partiallyRefunded.setRefundReference("MANUAL-PARTIAL-1");

        Payment finalRefunded = new Payment();
        finalRefunded.setId(604L);
        finalRefunded.setStatus("REFUNDED");
        finalRefunded.setRefundedAmount(new BigDecimal("100.00"));
        finalRefunded.setRefundReference("MANUAL-PARTIAL-1,MANUAL-FINAL-2");

        when(paymentRepository.findLatestPaidByOrderId(904L)).thenReturn(partiallyRefunded);
        when(paymentRepository.markRefunding(604L)).thenReturn(1);
        when(paymentRepository.markRefunded(604L, "MANUAL-PARTIAL-1,MANUAL-FINAL-2")).thenReturn(1);
        when(paymentRepository.findById(604L)).thenReturn(finalRefunded);

        Payment result = refundService.refundPaidPayment(order, "Final balance", "MANUAL-FINAL-2");

        assertEquals("REFUNDED", result.getStatus());
        assertEquals("MANUAL-PARTIAL-1,MANUAL-FINAL-2", result.getRefundReference());
        verify(paymentRepository).markRefunded(604L, "MANUAL-PARTIAL-1,MANUAL-FINAL-2");
    }

    @Test
    void couponRedeemByCodeAndCheckoutResolveBlockAssignedUniformlyWith404WhileAllowingPrivateCodeRedemption() {
        CouponRepository couponRepository = mock(CouponRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        CouponService couponService = new CouponService(
                couponRepository, userCouponMapper, mock(UserMapper.class),
                mock(PetBirthdayCouponService.class), mock(RuntimeConfigService.class));

        Coupon assigned = new Coupon();
        assigned.setId(301L);
        assigned.setCode("VIP_ASSIGNED");
        assigned.setScope("ASSIGNED");
        assigned.setStatus("ACTIVE");
        assigned.setTotalQuantity(10);
        assigned.setClaimedQuantity(0);

        Coupon privateCoupon = new Coupon();
        privateCoupon.setId(302L);
        privateCoupon.setCode("LOYALTY_PRIV");
        privateCoupon.setScope("PRIVATE");
        privateCoupon.setStatus("ACTIVE");
        privateCoupon.setTotalQuantity(1);
        privateCoupon.setClaimedQuantity(1); // personal loyalty voucher already claimed by its owner

        when(couponRepository.findByCodeIgnoreCase("VIP_ASSIGNED")).thenReturn(Optional.of(assigned));
        when(couponRepository.findByCodeIgnoreCase("LOYALTY_PRIV")).thenReturn(Optional.of(privateCoupon));
        when(couponRepository.findByIdForUpdate(302L)).thenReturn(Optional.of(privateCoupon));
        when(couponRepository.findByCodeIgnoreCase("UNKNOWN_CODE")).thenReturn(Optional.empty());

        for (String code : List.of("VIP_ASSIGNED", "UNKNOWN_CODE")) {
            ResponseStatusException redeemEx = assertThrows(ResponseStatusException.class,
                    () -> couponService.redeemByCode(code, 55L));
            assertEquals(HttpStatus.NOT_FOUND, redeemEx.getStatus());
            assertEquals("Coupon code not found", redeemEx.getReason());

            ResponseStatusException checkoutEx = assertThrows(ResponseStatusException.class,
                    () -> couponService.resolveOrRedeemCodeForCheckout(code, 55L));
            assertEquals(HttpStatus.NOT_FOUND, checkoutEx.getStatus());
            assertEquals("Coupon code not found", checkoutEx.getReason());
        }
        verify(couponRepository, never()).findByIdForUpdate(301L);
        verify(userCouponMapper, never()).insert(any());

        // Personal loyalty PRIVATE coupon with claimedQuantity == totalQuantity cannot be claimed by another user
        ResponseStatusException outOfStockEx = assertThrows(ResponseStatusException.class,
                () -> couponService.redeemByCode("LOYALTY_PRIV", 55L));
        assertEquals(HttpStatus.BAD_REQUEST, outOfStockEx.getStatus());

        // Public claim endpoint stays strictly PUBLIC-only
        IllegalStateException claimEx = assertThrows(IllegalStateException.class,
                () -> couponService.claim(302L, 55L));
        assertEquals("Coupon is not available for public claim", claimEx.getMessage());

        // Guest promo quote stays strictly PUBLIC-only (never leaks PRIVATE codes)
        GuestCouponQuoteResponse guestPrivateQuote = couponService.quoteGuestPromoCode(guestReq("LOYALTY_PRIV", "200.00"));
        assertFalse(guestPrivateQuote.isValid());
        assertEquals(GuestCouponQuoteResponse.REASON_COUPON_NOT_FOUND, guestPrivateQuote.getReasonCode());
    }

    @Test
    void guestPromoQuoteReturnsStructuredReasonCodesForAllFailureModesAndNullWhenValid() {
        CouponRepository couponRepository = mock(CouponRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CouponService couponService = new CouponService(
                couponRepository, mock(UserCouponMapper.class), mock(UserMapper.class),
                mock(PetBirthdayCouponService.class), mock(RuntimeConfigService.class));
        ReflectionTestUtils.setField(couponService, "productRepository", productRepository);

        GuestCouponQuoteRequest blankReq = new GuestCouponQuoteRequest();
        blankReq.setCode("   ");
        blankReq.setSubtotal(new BigDecimal("100.00"));
        assertEquals(GuestCouponQuoteResponse.REASON_CODE_REQUIRED, couponService.quoteGuestPromoCode(blankReq).getReasonCode());

        GuestCouponQuoteRequest tooLongReq = new GuestCouponQuoteRequest();
        tooLongReq.setCode("A".repeat(65));
        tooLongReq.setSubtotal(new BigDecimal("100.00"));
        assertEquals(GuestCouponQuoteResponse.REASON_INVALID_CODE, couponService.quoteGuestPromoCode(tooLongReq).getReasonCode());

        Coupon assigned = new Coupon();
        assigned.setCode("SECRET_ASSIGNED");
        assigned.setScope("ASSIGNED");
        assigned.setStatus("ACTIVE");
        when(couponRepository.findByCodeIgnoreCase("SECRET_ASSIGNED")).thenReturn(Optional.of(assigned));
        when(couponRepository.findByCodeIgnoreCase("NO_SUCH")).thenReturn(Optional.empty());

        GuestCouponQuoteRequest assignedReq = new GuestCouponQuoteRequest();
        assignedReq.setCode("SECRET_ASSIGNED");
        assignedReq.setSubtotal(new BigDecimal("100.00"));
        GuestCouponQuoteRequest missingReq = new GuestCouponQuoteRequest();
        missingReq.setCode("NO_SUCH");
        missingReq.setSubtotal(new BigDecimal("100.00"));
        assertEquals(GuestCouponQuoteResponse.REASON_COUPON_NOT_FOUND, couponService.quoteGuestPromoCode(assignedReq).getReasonCode());
        assertEquals(GuestCouponQuoteResponse.REASON_COUPON_NOT_FOUND, couponService.quoteGuestPromoCode(missingReq).getReasonCode());

        Coupon inactive = publicCoupon("INACTIVE1", "INACTIVE", null, null, null, 0, "ALL", new BigDecimal("50.00"));
        when(couponRepository.findByCodeIgnoreCase("INACTIVE1")).thenReturn(Optional.of(inactive));
        assertEquals(GuestCouponQuoteResponse.REASON_COUPON_INACTIVE,
                couponService.quoteGuestPromoCode(guestReq("INACTIVE1", "100.00")).getReasonCode());

        Coupon notStarted = publicCoupon("FUTURE1", "ACTIVE", LocalDateTime.now().plusDays(1), null, null, 0, "ALL", new BigDecimal("50.00"));
        when(couponRepository.findByCodeIgnoreCase("FUTURE1")).thenReturn(Optional.of(notStarted));
        assertEquals(GuestCouponQuoteResponse.REASON_COUPON_NOT_STARTED,
                couponService.quoteGuestPromoCode(guestReq("FUTURE1", "100.00")).getReasonCode());

        Coupon expired = publicCoupon("OLD1", "ACTIVE", null, LocalDateTime.now().minusHours(1), null, 0, "ALL", new BigDecimal("50.00"));
        when(couponRepository.findByCodeIgnoreCase("OLD1")).thenReturn(Optional.of(expired));
        assertEquals(GuestCouponQuoteResponse.REASON_COUPON_EXPIRED,
                couponService.quoteGuestPromoCode(guestReq("OLD1", "100.00")).getReasonCode());

        Coupon oos = publicCoupon("OOS1", "ACTIVE", null, null, 5, 5, "ALL", new BigDecimal("50.00"));
        when(couponRepository.findByCodeIgnoreCase("OOS1")).thenReturn(Optional.of(oos));
        assertEquals(GuestCouponQuoteResponse.REASON_COUPON_OUT_OF_STOCK,
                couponService.quoteGuestPromoCode(guestReq("OOS1", "100.00")).getReasonCode());

        Coupon active = publicCoupon("SAVE20", "ACTIVE", null, null, 100, 1, "ALL", new BigDecimal("100.00"));
        when(couponRepository.findByCodeIgnoreCase("SAVE20")).thenReturn(Optional.of(active));
        assertEquals(GuestCouponQuoteResponse.REASON_EMPTY_CART,
                couponService.quoteGuestPromoCode(guestReq("SAVE20", "0.00")).getReasonCode());
        assertEquals(GuestCouponQuoteResponse.REASON_MIN_SPEND_NOT_MET,
                couponService.quoteGuestPromoCode(guestReq("SAVE20", "80.00")).getReasonCode());

        GuestCouponQuoteResponse valid = couponService.quoteGuestPromoCode(guestReq("SAVE20", "150.00"));
        assertTrue(valid.isValid());
        assertNull(valid.getReasonCode());
        assertNull(valid.getReason());

        Coupon scoped = publicCoupon("PROD99", "ACTIVE", null, null, 100, 0, "PRODUCT", new BigDecimal("10.00"));
        scoped.setApplicableProductIds("99");
        when(couponRepository.findByCodeIgnoreCase("PROD99")).thenReturn(Optional.of(scoped));
        Product otherProduct = new Product();
        otherProduct.setId(10L);
        otherProduct.setPrice(new BigDecimal("100.00"));
        when(productRepository.findAllById(any())).thenReturn(List.of(otherProduct));
        GuestCouponQuoteRequest scopedReq = guestReq("PROD99", "100.00");
        GuestCouponQuoteRequest.GuestQuoteItem qi = new GuestCouponQuoteRequest.GuestQuoteItem();
        qi.setProductId(10L);
        qi.setQuantity(1);
        scopedReq.setItems(List.of(qi));
        assertEquals(GuestCouponQuoteResponse.REASON_SCOPE_NOT_APPLICABLE,
                couponService.quoteGuestPromoCode(scopedReq).getReasonCode());
    }

    @Test
    void refundOrderRevertsStatusOnDeterministic4xxRejectionAndKeepsRefundingOnAmbiguousFailure() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);

        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel mp = new PaymentChannelConfig.Channel();
        mp.setCode("MERCADO_PAGO");
        mp.setEnabled(true);
        mp.setProvider("MERCADO_PAGO");
        mp.setRefundMode("MERCADO_PAGO");
        channelConfig.setChannels(List.of(mp));

        RefundService refundService = new RefundService();
        ReflectionTestUtils.setField(refundService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(refundService, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(refundService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(refundService, "circuitBreakerService", new CircuitBreakerService(runtimeConfig));
        refundService.setRestTemplate(restTemplate);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        when(runtimeConfig.getInt("order.return-reason-max-chars", 500)).thenReturn(500);
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("APP_USR-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("http://127.0.0.1:9999");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);

        Order order = new Order();
        order.setId(910L);
        order.setOrderNo("SO-R6-910");
        order.setStatus("PENDING_SHIPMENT");
        order.setTotalAmount(new BigDecimal("100.00"));

        Payment paid = new Payment();
        paid.setId(610L);
        paid.setOrderId(910L);
        paid.setChannel("MERCADO_PAGO");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("100.00"));
        paid.setProviderReference("123456789");

        when(orderRepository.findByIdForUpdate(910L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(910L, "PENDING_SHIPMENT", "RETURN_REFUNDING")).thenReturn(1);
        when(paymentRepository.findLatestPaidByOrderId(910L)).thenReturn(paid);
        when(paymentRepository.markRefunding(610L)).thenReturn(1);
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(String.class)))
                .thenThrow(HttpClientErrorException.create(
                        HttpStatus.BAD_REQUEST, "Bad Request", HttpHeaders.EMPTY, "bad".getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8));

        IllegalStateException deterministicEx = assertThrows(IllegalStateException.class,
                () -> orderService.refundOrder(910L, "Invalid provider request", false));
        assertTrue(refundService.isDeterministicRefundRejection(deterministicEx));
        verify(paymentRepository).revertRefunding(610L, "PAID");
        verify(orderRepository).markReturnRefundingIfCurrent(910L, "RETURN_REFUNDING", "PENDING_SHIPMENT");

        // Ambiguous failure (502 / generic IllegalStateException) must NOT revert order status
        assertFalse(refundService.isDeterministicRefundRejection(new IllegalStateException("gateway timeout")));
        assertFalse(refundService.isDeterministicRefundRejection(
                HttpClientErrorException.create(HttpStatus.REQUEST_TIMEOUT, "Timeout", HttpHeaders.EMPTY, new byte[0], StandardCharsets.UTF_8)));
    }

    @Test
    void webMvcConfigAndPaymentControllerEnforceOrderPaymentPermissionForWebhookEvidence() throws Exception {
        String webMvcSource = Files.readString(Path.of("src/main/java/com/example/shop/config/WebMvcConfig.java"), StandardCharsets.UTF_8);
        assertTrue(webMvcSource.contains("\"/payment/webhook-evidence/**\""));
        assertTrue(webMvcSource.contains("\"/payments/webhook-evidence/**\""));

        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        PaymentWebhookEvidenceService evidenceService = mock(PaymentWebhookEvidenceService.class);
        when(evidenceService.snapshot()).thenReturn(Map.of("anyProviderLikeSuccess", true));

        PaymentController controller = new PaymentController(
                mock(PaymentModule.class),
                evidenceService,
                mock(OrderModule.class),
                mock(SecurityAuditLogService.class),
                new PaymentChannelConfig(),
                mock(PaymentChannelRecommendationService.class),
                mock(IpBlacklistService.class),
                adminRoleService);

        UserDetailsImpl csAdmin = new UserDetailsImpl(
                77L, "cs_admin", "cs@example.com", "ACTIVE", "pw",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        Authentication auth = new UsernamePasswordAuthenticationToken(csAdmin, null, csAdmin.getAuthorities());

        when(adminRoleService.hasPermission(77L, AdminRoleService.ORDER_PAYMENT_PERMISSION)).thenReturn(false);
        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                () -> controller.webhookEvidence(auth));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());

        when(adminRoleService.hasPermission(77L, AdminRoleService.ORDER_PAYMENT_PERMISSION)).thenReturn(true);
        ResponseEntity<?> allowed = controller.webhookEvidence(auth);
        assertEquals(HttpStatus.OK, allowed.getStatusCode());
    }

    @Test
    void refundFinalizersReleaseSeckillClaimBeforeRestoringProductStockToPreventDeadlock() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        SeckillService seckillService = mock(SeckillService.class);
        CouponService couponService = mock(CouponService.class);
        RefundService refundService = mock(RefundService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "seckillService", seckillService);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);

        // 1) Direct refund flow
        Order directOrder = new Order();
        directOrder.setId(920L);
        directOrder.setOrderNo("SO-R6-920");
        directOrder.setStatus("PENDING_SHIPMENT");
        directOrder.setTotalAmount(new BigDecimal("99.00"));
        OrderItem item1 = new OrderItem();
        item1.setId(9201L);
        item1.setOrderId(920L);
        item1.setProductId(501L);
        item1.setQuantity(1);
        item1.setRestockedQuantity(0);
        Payment refunded = new Payment();
        refunded.setId(620L);
        refunded.setStatus("REFUNDED");

        when(orderRepository.findByIdForUpdate(920L)).thenReturn(directOrder);
        when(orderRepository.markReturnRefundingIfCurrent(920L, "PENDING_SHIPMENT", "RETURN_REFUNDING")).thenReturn(1);
        when(refundService.refundPaidPayment(directOrder, "Cancel", null)).thenReturn(refunded);
        when(orderRepository.markRefunded(920L, "RETURN_REFUNDING", "Cancel")).thenReturn(1);
        when(orderItemRepository.findByOrderId(920L)).thenReturn(List.of(item1));
        when(productRepository.increaseStock(501L, 1)).thenReturn(1);

        orderService.refundOrder(920L, "Cancel", true);

        InOrder directLockOrder = inOrder(seckillService, productRepository);
        directLockOrder.verify(seckillService).releaseClaimForOrder(920L);
        directLockOrder.verify(productRepository).increaseStock(501L, 1);

        // 2) External provider refund flow
        Order extOrder = new Order();
        extOrder.setId(921L);
        extOrder.setOrderNo("SO-R6-921");
        extOrder.setStatus("PENDING_SHIPMENT");
        extOrder.setTotalAmount(new BigDecimal("99.00"));
        OrderItem item2 = new OrderItem();
        item2.setId(9211L);
        item2.setOrderId(921L);
        item2.setProductId(502L);
        item2.setQuantity(1);
        item2.setRestockedQuantity(0);

        when(orderRepository.findByIdForUpdate(921L)).thenReturn(extOrder);
        when(orderRepository.markRefunded(eq(921L), eq("PENDING_SHIPMENT"), anyString())).thenReturn(1);
        when(orderItemRepository.findByOrderId(921L)).thenReturn(List.of(item2));
        when(productRepository.increaseStock(502L, 1)).thenReturn(1);

        assertTrue(orderService.finalizeExternalProviderRefund(921L, null, "re_ext_921", "Stripe webhook"));

        InOrder extLockOrder = inOrder(seckillService, productRepository);
        extLockOrder.verify(seckillService).releaseClaimForOrder(921L);
        extLockOrder.verify(productRepository).increaseStock(502L, 1);
    }

    @Test
    void multiPodExpiredRefundingRetryUsesAtomicCasClaimInSqlAndRefundService() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:r6RefundingCas;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");
        try (Connection connection = dataSource.getConnection(); Statement st = connection.createStatement()) {
            st.execute("DROP TABLE IF EXISTS payments");
            st.execute("CREATE TABLE payments (id BIGINT PRIMARY KEY, order_id BIGINT, order_no VARCHAR(80), amount DECIMAL(18,2), refunded_amount DECIMAL(18,2), channel VARCHAR(30), status VARCHAR(30), payment_url VARCHAR(255), transaction_id VARCHAR(255), provider_reference VARCHAR(255), refund_reference VARCHAR(255), expires_at TIMESTAMP, paid_at TIMESTAMP, refunded_at TIMESTAMP, callback_at TIMESTAMP, created_at TIMESTAMP, updated_at TIMESTAMP)");
            st.execute("INSERT INTO payments (id, order_id, status, amount, refunded_amount, updated_at) VALUES "
                    + "(700, 930, 'REFUNDING', 100.00, 0.00, DATEADD('MINUTE', -10, CURRENT_TIMESTAMP))");
        }
        Environment env = new Environment("test", new JdbcTransactionFactory(), dataSource);
        Configuration config = new Configuration(env);
        try (InputStream in = Resources.getResourceAsStream("mapper/PaymentMapper.xml")) {
            new XMLMapperBuilder(in, config, "mapper/PaymentMapper.xml", config.getSqlFragments()).parse();
        }
        SqlSessionFactory factory = new SqlSessionFactoryBuilder().build(config);
        try (SqlSession session = factory.openSession(true)) {
            PaymentRepository repo = session.getMapper(PaymentRepository.class);
            LocalDateTime cutoff = LocalDateTime.now().minusSeconds(120);
            assertEquals(1, repo.claimExpiredRefundingPayment(700L, cutoff),
                    "First pod should atomically win expired REFUNDING CAS claim");
            assertEquals(0, repo.claimExpiredRefundingPayment(700L, cutoff),
                    "Second pod must fail CAS claim immediately after updated_at is bumped to NOW()");
        }

        // Verify RefundService rejects when CAS returns 0
        PaymentRepository mockRepo = mock(PaymentRepository.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        RefundService refundService = new RefundService();
        ReflectionTestUtils.setField(refundService, "paymentRepository", mockRepo);
        ReflectionTestUtils.setField(refundService, "paymentChannelConfig", new PaymentChannelConfig());
        refundService.setRestTemplate(restTemplate);

        Order order = new Order();
        order.setId(930L);
        Payment stale = new Payment();
        stale.setId(700L);
        stale.setOrderId(930L);
        stale.setChannel("OXXO");
        stale.setStatus("REFUNDING");
        stale.setAmount(new BigDecimal("100.00"));
        stale.setUpdatedAt(LocalDateTime.now().minusMinutes(10));

        when(mockRepo.findLatestPaidByOrderId(930L)).thenReturn(null);
        when(mockRepo.findLatestReconcileRequiredByOrderId(930L)).thenReturn(null);
        when(mockRepo.findLatestRefundedByOrderId(930L)).thenReturn(null);
        when(mockRepo.findLatestByOrderId(930L)).thenReturn(stale);
        when(mockRepo.claimExpiredRefundingPayment(eq(700L), any(LocalDateTime.class))).thenReturn(0);

        IllegalStateException raceError = assertThrows(IllegalStateException.class,
                () -> refundService.refundPaidPayment(order, "Pod B retry", "REF-B"));
        assertEquals("Refund is already in progress for this payment", raceError.getMessage());
        verifyNoInteractions(restTemplate);
    }

    @Test
    void stockAlertAndReviewHelpfulCatchDuplicateKeyOutsideRequiresNewTransactionBoundary() throws Exception {
        Method subscribeMethod = StockAlertService.class.getMethod("subscribe", Long.class, Long.class);
        Method syncAlertsMethod = StockAlertService.class.getMethod("syncAlerts", Long.class, List.class);
        Method toggleHelpfulMethod = ReviewServiceImpl.class.getMethod("toggleHelpful", Long.class, Long.class);
        assertNull(subscribeMethod.getAnnotation(Transactional.class),
                "StockAlertService.subscribe must catch DataIntegrityViolationException outside @Transactional");
        assertNull(syncAlertsMethod.getAnnotation(Transactional.class),
                "StockAlertService.syncAlerts must catch DataIntegrityViolationException outside @Transactional");
        assertNull(toggleHelpfulMethod.getAnnotation(Transactional.class),
                "ReviewServiceImpl.toggleHelpful must catch DataIntegrityViolationException outside @Transactional");

        List<String> txEvents = new ArrayList<>();
        PlatformTransactionManager txManager = new PlatformTransactionManager() {
            @Override
            public org.springframework.transaction.TransactionStatus getTransaction(TransactionDefinition definition) {
                assertEquals(TransactionDefinition.PROPAGATION_REQUIRES_NEW, definition.getPropagationBehavior());
                txEvents.add("BEGIN_REQUIRES_NEW");
                return new SimpleTransactionStatus();
            }

            @Override
            public void commit(org.springframework.transaction.TransactionStatus status) {
                txEvents.add("COMMIT");
            }

            @Override
            public void rollback(org.springframework.transaction.TransactionStatus status) {
                txEvents.add("ROLLBACK");
            }
        };

        // StockAlertService.subscribe race -> rolls back inner REQUIRES_NEW and recovers in second REQUIRES_NEW
        StockAlertRepository stockAlertRepo = mock(StockAlertRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        StockAlertService stockAlertService = new StockAlertService(
                stockAlertRepo, productRepo, userRepo, null, null, null);
        ReflectionTestUtils.setField(stockAlertService, "transactionManager", txManager);

        Product oos = new Product();
        oos.setId(40L);
        oos.setName("Cat Tree");
        oos.setStock(0);
        oos.setStatus("ACTIVE");
        oos.setPrice(new BigDecimal("50.00"));
        StockAlert racedAlert = new StockAlert();
        racedAlert.setId(401L);
        racedAlert.setUserId(9L);
        racedAlert.setProductId(40L);
        racedAlert.setStatus(StockAlert.STATUS_NOTIFIED);

        when(productRepo.findById(40L)).thenReturn(Optional.of(oos));
        when(userRepo.findById(9L)).thenReturn(Optional.empty());
        when(stockAlertRepo.findByUserIdAndProductId(9L, 40L)).thenReturn(Optional.empty(), Optional.of(racedAlert));
        when(stockAlertRepo.countByUserId(9L)).thenReturn(0L);
        when(stockAlertRepo.save(any(StockAlert.class)))
                .thenThrow(new DataIntegrityViolationException("uk_stock_alerts_user_product"))
                .thenAnswer(inv -> inv.getArgument(0));

        StockAlertResponse alertResponse = stockAlertService.subscribe(9L, 40L);
        assertEquals(401L, alertResponse.getId());
        assertEquals(List.of("BEGIN_REQUIRES_NEW", "ROLLBACK", "BEGIN_REQUIRES_NEW", "COMMIT"), txEvents);

        // ReviewServiceImpl.toggleHelpful race -> rolls back inner REQUIRES_NEW and reads count in fresh REQUIRES_NEW
        txEvents.clear();
        ReviewRepository reviewRepo = mock(ReviewRepository.class);
        ReviewHelpfulVoteRepository voteRepo = mock(ReviewHelpfulVoteRepository.class);
        ReviewServiceImpl reviewService = new ReviewServiceImpl();
        ReflectionTestUtils.setField(reviewService, "reviewRepository", reviewRepo);
        ReflectionTestUtils.setField(reviewService, "reviewHelpfulVoteRepository", voteRepo);
        ReflectionTestUtils.setField(reviewService, "transactionManager", txManager);

        Review review = new Review();
        review.setId(88L);
        review.setStatus("APPROVED");
        review.setHelpfulCount(5);
        when(reviewRepo.findById(88L)).thenReturn(Optional.of(review));
        when(voteRepo.findByReviewIdAndUserId(88L, 9L)).thenReturn(Optional.empty());
        when(voteRepo.saveAndFlush(any(ReviewHelpfulVote.class)))
                .thenThrow(new DataIntegrityViolationException("uk_review_helpful_votes_review_user"));

        ReviewHelpfulResponse helpfulResponse = reviewService.toggleHelpful(88L, 9L);
        assertTrue(helpfulResponse.isVoted());
        assertEquals(5, helpfulResponse.getHelpfulCount());
        assertEquals(List.of("BEGIN_REQUIRES_NEW", "ROLLBACK", "BEGIN_REQUIRES_NEW", "COMMIT"), txEvents);
    }

    @Test
    void orderMapperSummarySortAndFullReturnRefundedAmountMatchRound6Contracts() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:r6OrderMapper;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");
        try (Connection connection = dataSource.getConnection(); Statement st = connection.createStatement()) {
            st.execute("DROP TABLE IF EXISTS payments");
            st.execute("DROP TABLE IF EXISTS orders");
            st.execute("DROP TABLE IF EXISTS users");
            st.execute("CREATE ALIAS IF NOT EXISTS SUBSTRING_INDEX AS $$ String substringIndex(String s, String delim, int count) { if (s == null || delim == null) return null; int idx = s.indexOf(delim); return idx < 0 ? s : s.substring(0, idx); } $$");
            st.execute("CREATE TABLE users (id BIGINT PRIMARY KEY, username VARCHAR(64), email VARCHAR(120), phone VARCHAR(60), status VARCHAR(30))");
            st.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, order_no VARCHAR(80), user_id BIGINT, total_amount DECIMAL(10,2), "
                    + "original_amount DECIMAL(10,2), discount_amount DECIMAL(10,2), shipping_fee DECIMAL(10,2), "
                    + "refunded_amount DECIMAL(10,2), status VARCHAR(30), shipping_address VARCHAR(255), "
                    + "recipient_name VARCHAR(120), recipient_phone VARCHAR(60), contact_email VARCHAR(120), "
                    + "customer_note VARCHAR(255), invoice_requested BOOLEAN DEFAULT FALSE, tax_rfc VARCHAR(20), "
                    + "tax_legal_name VARCHAR(120), tax_cfdi_use VARCHAR(10), tax_postal_code VARCHAR(10), tax_regime VARCHAR(10), "
                    + "guest_order BOOLEAN DEFAULT FALSE, payment_method VARCHAR(30), tracking_number VARCHAR(120), "
                    + "tracking_carrier_code VARCHAR(40), tracking_carrier_name VARCHAR(80), return_reason VARCHAR(500), "
                    + "return_rejection_reason VARCHAR(500), return_image_urls TEXT, return_tracking_number VARCHAR(120), "
                    + "coupon_id BIGINT, user_coupon_id BIGINT, coupon_name VARCHAR(120), "
                    + "shipped_at TIMESTAMP, completed_at TIMESTAMP, return_requested_at TIMESTAMP, return_approved_at TIMESTAMP, "
                    + "return_shipped_at TIMESTAMP, returned_at TIMESTAMP, refunded_at TIMESTAMP, "
                    + "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
            st.execute("CREATE TABLE payments (id BIGINT PRIMARY KEY, order_id BIGINT, status VARCHAR(30))");
            st.execute("INSERT INTO users (id, username, email) VALUES (1, 'alice', 'alice@example.com')");
            st.execute("INSERT INTO orders (id, order_no, user_id, total_amount, refunded_amount, status, created_at) VALUES "
                    + "(1, 'SO-1', 1, 100.00, 30.00, 'RETURN_REFUNDING', CURRENT_TIMESTAMP), "
                    + "(2, 'SO-2', 1, 100.00, 0.00, 'CANCELLED', CURRENT_TIMESTAMP), "
                    + "(3, 'SO-3', 1, 100.00, 0.00, 'SHIPPED', CURRENT_TIMESTAMP), "
                    + "(4, 'SO-4', 1, 100.00, 0.00, 'RETURN_APPROVED', CURRENT_TIMESTAMP)");
        }
        Environment env = new Environment("test", new JdbcTransactionFactory(), dataSource);
        Configuration config = new Configuration(env);
        try (InputStream in = Resources.getResourceAsStream("mapper/OrderMapper.xml")) {
            new XMLMapperBuilder(in, config, "mapper/OrderMapper.xml", config.getSqlFragments()).parse();
        }
        SqlSessionFactory factory = new SqlSessionFactoryBuilder().build(config);
        try (SqlSession session = factory.openSession(true)) {
            OrderRepository repo = session.getMapper(OrderRepository.class);

            // 1) Priority sort: RETURN_APPROVED -> RETURN_REFUNDING -> SHIPPED -> CANCELLED
            List<Order> sorted = repo.searchAdminOrders(null, null, null, 0, 20);
            assertEquals(List.of("RETURN_APPROVED", "RETURN_REFUNDING", "SHIPPED", "CANCELLED"),
                    List.of(sorted.get(0).getStatus(), sorted.get(1).getStatus(), sorted.get(2).getStatus(), sorted.get(3).getStatus()));

            List<Order> sortedWithInvoice = repo.searchAdminOrdersWithInvoiceFilter(null, null, null, null, 0, 20);
            assertEquals("RETURN_REFUNDING", sortedWithInvoice.get(1).getStatus());

            // 2) Summary SQL & OrderService summary map include RETURN_APPROVED and RETURN_REFUNDING
            String orderMapperXml = Files.readString(Path.of("src/main/resources/mapper/OrderMapper.xml"), StandardCharsets.UTF_8);
            int summaryStart = orderMapperXml.indexOf("<select id=\"countAdminOrderSummary\"");
            int summaryEnd = orderMapperXml.indexOf("</select>", summaryStart);
            String summarySql = orderMapperXml.substring(summaryStart, summaryEnd);
            assertTrue(summarySql.contains("AS RETURN_APPROVED"));
            assertTrue(summarySql.contains("AS RETURN_REFUNDING"));

            OrderRepository summaryMockRepo = mock(OrderRepository.class);
            when(summaryMockRepo.countAdminOrderSummary(null)).thenReturn(Map.of(
                    "RETURN_APPROVED", 3L,
                    "RETURN_REFUNDING", 2L));
            OrderService orderService = new OrderService();
            ReflectionTestUtils.setField(orderService, "orderRepository", summaryMockRepo);
            Map<String, Long> summary = orderService.countAdminOrderSummary(null);
            assertEquals(3L, summary.get("RETURN_APPROVED"));
            assertEquals(2L, summary.get("RETURN_REFUNDING"));

            // 3) completeReturnAndRefundIfCurrent unconditionally sets refunded_amount = total_amount even after prior $30 partial
            assertEquals(1, repo.completeReturnAndRefundIfCurrent(1L, "RETURN_REFUNDING"));
            Order completedReturn = repo.findById(1L);
            assertEquals("RETURNED", completedReturn.getStatus());
            assertEquals(0, new BigDecimal("100.00").compareTo(completedReturn.getRefundedAmount()));
        }
    }

    @Test
    void orderServiceInvalidatesAdminSummaryCacheAcrossStatusAndReturnMutations() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getLong("order.admin-summary-cache-ms", 5000L)).thenReturn(60000L);
        when(runtimeConfig.getInt("order.return-reason-max-chars", 500)).thenReturn(500);
        when(runtimeConfig.getInt("order.tracking-number-max-chars", 120)).thenReturn(120);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        when(orderRepository.countAdminOrderSummary(null)).thenReturn(Map.of("PENDING_SHIPMENT", 1L));
        // Warm cache
        orderService.countAdminOrderSummary(null);
        orderService.countAdminOrderSummary(null);
        verify(orderRepository, times(1)).countAdminOrderSummary(null);

        // updateOrderStatus invalidates cache
        Order pending = new Order();
        pending.setId(950L);
        pending.setOrderNo("SO-R6-950");
        pending.setStatus("PENDING_PAYMENT");
        when(orderRepository.findById(950L)).thenReturn(pending);
        when(orderRepository.updateStatusIfCurrent(950L, "PENDING_PAYMENT", "PENDING_SHIPMENT")).thenReturn(1);
        assertTrue(orderService.updateOrderStatus(950L, "PENDING_SHIPMENT"));
        orderService.countAdminOrderSummary(null);
        verify(orderRepository, times(2)).countAdminOrderSummary(null);

        // approveReturn invalidates cache
        Order returnReq = new Order();
        returnReq.setId(951L);
        returnReq.setOrderNo("SO-R6-951");
        returnReq.setStatus("RETURN_REQUESTED");
        when(orderRepository.findById(951L)).thenReturn(returnReq);
        when(orderRepository.approveReturnIfCurrent(951L, "RETURN_REQUESTED")).thenReturn(1);
        assertTrue(orderService.approveReturn(951L));
        orderService.countAdminOrderSummary(null);
        verify(orderRepository, times(3)).countAdminOrderSummary(null);

        // cancelOrder invalidates cache
        Order unpaid = new Order();
        unpaid.setId(952L);
        unpaid.setOrderNo("SO-R6-952");
        unpaid.setStatus("PENDING_PAYMENT");
        when(orderRepository.findByIdForUpdate(952L)).thenReturn(unpaid);
        when(orderRepository.updateStatusIfCurrent(952L, "PENDING_PAYMENT", "CANCELLED")).thenReturn(1);
        when(orderItemRepository.findByOrderId(952L)).thenReturn(List.of());
        assertTrue(orderService.cancelOrder(952L));
        orderService.countAdminOrderSummary(null);
        verify(orderRepository, times(4)).countAdminOrderSummary(null);
    }

    private static Coupon publicCoupon(String code,
                                       String status,
                                       LocalDateTime startAt,
                                       LocalDateTime endAt,
                                       Integer totalQty,
                                       int claimedQty,
                                       String applicableScope,
                                       BigDecimal threshold) {
        Coupon coupon = new Coupon();
        coupon.setId(1L);
        coupon.setName("Promo " + code);
        coupon.setCode(code);
        coupon.setScope("PUBLIC");
        coupon.setStatus(status);
        coupon.setCouponType("FULL_REDUCTION");
        coupon.setThresholdAmount(threshold);
        coupon.setReductionAmount(new BigDecimal("20.00"));
        coupon.setStartAt(startAt);
        coupon.setEndAt(endAt);
        coupon.setTotalQuantity(totalQty);
        coupon.setClaimedQuantity(claimedQty);
        coupon.setApplicableScope(applicableScope);
        return coupon;
    }

    private static GuestCouponQuoteRequest guestReq(String code, String subtotal) {
        GuestCouponQuoteRequest req = new GuestCouponQuoteRequest();
        req.setCode(code);
        req.setSubtotal(new BigDecimal(subtotal));
        return req;
    }

    private static String stripeSignature(String payload, String secret) {
        long timestamp = Instant.now().getEpochSecond();
        String signedPayload = timestamp + "." + payload;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] hash = mac.doFinal(signedPayload.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                hex.append(String.format("%02x", b));
            }
            return "t=" + timestamp + ",v1=" + hex;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
