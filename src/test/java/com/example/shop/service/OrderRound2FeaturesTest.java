package com.example.shop.service;

import com.example.shop.config.MailAccountProperties;
import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.controller.OrderController;
import com.example.shop.controller.PaymentController;
import com.example.shop.dto.AdminOrderResponse;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.GuestOrderAccessRequest;
import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.dto.PaymentCustomerResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.module.order.OrderModule;
import com.example.shop.module.payment.PaymentModule;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.security.UserDetailsImpl;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import javax.validation.ConstraintViolation;
import javax.validation.Validation;
import javax.validation.Validator;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OrderRound2FeaturesTest {

    @Test
    void customerSelfServiceCancelHandlesZeroPayableAutoRefundableAndManualPendingShipment() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CouponService couponService = mock(CouponService.class);
        SeckillService seckillService = mock(SeckillService.class);
        RefundService refundService = mock(RefundService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getLong(anyString(), anyLong())).thenAnswer(inv -> inv.getArgument(1));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "couponService", couponService);
        ReflectionTestUtils.setField(orderService, "seckillService", seckillService);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        // 1) Zero-payable PENDING_SHIPMENT -> CANCELLED + restock + coupon + seckill release
        Order zeroOrder = new Order();
        zeroOrder.setId(101L);
        zeroOrder.setOrderNo("ORD-ZERO-101");
        zeroOrder.setUserId(7L);
        zeroOrder.setStatus("PENDING_SHIPMENT");
        zeroOrder.setTotalAmount(BigDecimal.ZERO.setScale(2));
        zeroOrder.setUserCouponId(88L);
        OrderItem item = new OrderItem();
        item.setId(1L);
        item.setOrderId(101L);
        item.setProductId(10L);
        item.setQuantity(2);
        when(orderRepository.findById(101L)).thenReturn(zeroOrder);
        when(orderRepository.findByIdForUpdate(101L)).thenReturn(zeroOrder);
        when(paymentRepository.findLatestPaidByOrderId(101L)).thenReturn(null);
        when(paymentRepository.findLatestReconcileRequiredByOrderId(101L)).thenReturn(null);
        when(orderRepository.updateStatusIfCurrent(101L, "PENDING_SHIPMENT", "CANCELLED")).thenReturn(1);
        when(orderItemRepository.findByOrderId(101L)).thenReturn(List.of(item));
        when(productRepository.increaseStock(10L, 2)).thenReturn(1);

        OrderModule.OrderCancelResult zeroResult = orderService.cancelOrderByCustomer(101L, "Changed my mind");
        assertEquals("CANCELLED", zeroResult.getStatus());
        assertFalse(zeroResult.isRefunded());
        verify(seckillService).releaseClaimForOrder(101L);
        verify(couponService).releaseUsedCoupon(88L, 101L);
        verify(productRepository).increaseStock(10L, 2);

        // 2) Manual/OXXO paid PENDING_SHIPMENT -> 409 Conflict, never fabricating manual reference
        Order oxxoOrder = new Order();
        oxxoOrder.setId(102L);
        oxxoOrder.setOrderNo("ORD-OXXO-102");
        oxxoOrder.setStatus("PENDING_SHIPMENT");
        oxxoOrder.setTotalAmount(new BigDecimal("199.00"));
        Payment oxxoPayment = new Payment();
        oxxoPayment.setId(202L);
        oxxoPayment.setOrderId(102L);
        oxxoPayment.setChannel("OXXO");
        oxxoPayment.setStatus("PAID");
        oxxoPayment.setAmount(new BigDecimal("199.00"));
        when(orderRepository.findById(102L)).thenReturn(oxxoOrder);
        when(paymentRepository.findLatestPaidByOrderId(102L)).thenReturn(oxxoPayment);
        when(refundService.isAutoRefundable(oxxoPayment)).thenReturn(false);

        ResponseStatusException conflict = assertThrows(ResponseStatusException.class,
                () -> orderService.cancelOrderByCustomer(102L, "Need to cancel"));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatus());
        verify(refundService, never()).refundPaidPayment(eq(oxxoOrder), anyString(), any());

        // 3) Auto-refundable paid PENDING_SHIPMENT -> two-phase refund + restock + seckill release
        Order stripeOrder = new Order();
        stripeOrder.setId(103L);
        stripeOrder.setOrderNo("ORD-STRIPE-103");
        stripeOrder.setUserId(7L);
        stripeOrder.setStatus("PENDING_SHIPMENT");
        stripeOrder.setTotalAmount(new BigDecimal("150.00"));
        stripeOrder.setUserCouponId(89L);
        Payment stripePayment = new Payment();
        stripePayment.setId(203L);
        stripePayment.setOrderId(103L);
        stripePayment.setChannel("STRIPE");
        stripePayment.setStatus("PAID");
        stripePayment.setAmount(new BigDecimal("150.00"));
        Payment refundedPayment = new Payment();
        refundedPayment.setId(203L);
        refundedPayment.setStatus("REFUNDED");
        refundedPayment.setAmount(new BigDecimal("150.00"));
        refundedPayment.setRefundedAmount(new BigDecimal("150.00"));

        OrderItem stripeItem = new OrderItem();
        stripeItem.setId(2L);
        stripeItem.setOrderId(103L);
        stripeItem.setProductId(11L);
        stripeItem.setQuantity(1);

        when(orderRepository.findById(103L)).thenReturn(stripeOrder);
        when(orderRepository.findByIdForUpdate(103L)).thenReturn(stripeOrder);
        when(paymentRepository.findLatestPaidByOrderId(103L)).thenReturn(stripePayment);
        when(refundService.isAutoRefundable(stripePayment)).thenReturn(true);
        when(orderRepository.markReturnRefundingIfCurrent(103L, "PENDING_SHIPMENT", "RETURN_REFUNDING")).thenReturn(1);
        when(refundService.refundPaidPayment(stripeOrder, "Ordered wrong size", null)).thenReturn(refundedPayment);
        when(orderRepository.markRefunded(103L, "RETURN_REFUNDING", "Ordered wrong size")).thenReturn(1);
        when(orderItemRepository.findByOrderId(103L)).thenReturn(List.of(stripeItem));
        when(productRepository.increaseStock(11L, 1)).thenReturn(1);

        OrderModule.OrderCancelResult stripeResult = orderService.cancelOrderByCustomer(103L, "Ordered wrong size");
        assertEquals("REFUNDED", stripeResult.getStatus());
        assertTrue(stripeResult.isRefunded());
        verify(seckillService).releaseClaimForOrder(103L);
        verify(couponService).releaseUsedCoupon(89L, 103L);
        verify(productRepository).increaseStock(11L, 1);
    }

    @Test
    void preShipmentAddressUpdateSucceedsBeforeShipmentAndReturns409AfterShipped() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getLong(anyString(), anyLong())).thenAnswer(inv -> inv.getArgument(1));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        Order pendingOrder = new Order();
        pendingOrder.setId(201L);
        pendingOrder.setOrderNo("ORD-201");
        pendingOrder.setStatus("PENDING_SHIPMENT");
        pendingOrder.setShippingAddress("Old St 1");
        pendingOrder.setRecipientName("Ana");
        pendingOrder.setRecipientPhone("+52 55 1111 2222");

        Order updatedOrder = new Order();
        updatedOrder.setId(201L);
        updatedOrder.setOrderNo("ORD-201");
        updatedOrder.setStatus("PENDING_SHIPMENT");
        updatedOrder.setShippingAddress("Av Insurgentes Sur 500, CDMX");
        updatedOrder.setRecipientName("Ana Garcia");
        updatedOrder.setRecipientPhone("+52 55 3333 4444");
        updatedOrder.setCustomerNote("Leave with doorman");

        when(orderRepository.findByIdForUpdate(201L)).thenReturn(pendingOrder);
        when(orderRepository.updateShippingAddressIfEditable(
                201L, "Av Insurgentes Sur 500, CDMX", "Ana Garcia", "+52 55 3333 4444", "Leave with doorman"))
                .thenReturn(1);
        when(orderRepository.findById(201L)).thenReturn(updatedOrder);

        Order result = orderService.updateShippingAddress(
                201L, "Av Insurgentes Sur 500, CDMX", "Ana Garcia", "+52 55 3333 4444", "Leave with doorman", true);
        assertEquals("Av Insurgentes Sur 500, CDMX", result.getShippingAddress());
        assertEquals("Leave with doorman", result.getCustomerNote());

        Order shippedOrder = new Order();
        shippedOrder.setId(202L);
        shippedOrder.setStatus("SHIPPED");
        when(orderRepository.findByIdForUpdate(202L)).thenReturn(shippedOrder);

        ResponseStatusException shippedConflict = assertThrows(ResponseStatusException.class,
                () -> orderService.updateShippingAddress(202L, "New St 2", null, null, null, false));
        assertEquals(HttpStatus.CONFLICT, shippedConflict.getStatus());
    }

    @Test
    void scheduledAutoCompleteTransitionsShippedOrdersAndRespectsDisableFlag() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        NotificationService notificationService = mock(NotificationService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "notificationService", notificationService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        // Disabled when <= 0
        when(runtimeConfig.getString("order.auto-complete-days", "")).thenReturn("0");
        OrderService.AutoCompleteOrdersResult disabledResult = orderService.autoCompleteShippedOrders();
        assertEquals(0, disabledResult.getScannedCount());
        verify(orderRepository, never()).findShippedBefore(any(), any(), anyInt());

        // Enabled via fallback orders.auto-complete-days
        when(runtimeConfig.getString("order.auto-complete-days", "")).thenReturn("");
        when(runtimeConfig.getInt("orders.auto-complete-days", 14)).thenReturn(14);
        when(runtimeConfig.getInt("order.auto-complete-batch-size", 200)).thenReturn(200);

        Order oldShipped = new Order();
        oldShipped.setId(301L);
        oldShipped.setOrderNo("ORD-SHIP-301");
        oldShipped.setUserId(9L);
        oldShipped.setStatus("SHIPPED");
        oldShipped.setShippedAt(LocalDateTime.now().minusDays(20));

        when(orderRepository.findShippedBefore(any(), eq(null), eq(200))).thenReturn(List.of(oldShipped));
        when(orderRepository.findByIdForUpdate(301L)).thenReturn(oldShipped);
        when(orderRepository.updateStatusIfCurrent(301L, "SHIPPED", "COMPLETED")).thenReturn(1);

        OrderService.AutoCompleteOrdersResult result = orderService.autoCompleteShippedOrders();
        assertEquals(1, result.getScannedCount());
        assertEquals(1, result.getCompletedCount());
        assertEquals(List.of(301L), result.getCompletedOrderIds());
        verify(orderRepository).updateStatusIfCurrent(301L, "SHIPPED", "COMPLETED");
        verify(notificationService).tryCreateNotification(eq(9L), eq("ORDER"), contains("Order completed"), contains("ORD-SHIP-301"));
    }

    @Test
    void returnWithPhotosAndItemsPlusPartialRefundUpdatesReturnedQuantityAndRestocksOnlyReturnedItems() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);
        ReturnImageService returnImageService = mock(ReturnImageService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getLong(anyString(), anyLong())).thenAnswer(inv -> inv.getArgument(1));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "refundService", refundService);
        ReflectionTestUtils.setField(orderService, "returnImageService", returnImageService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        Order order = new Order();
        order.setId(401L);
        order.setOrderNo("ORD-401");
        order.setUserId(7L);
        order.setStatus("COMPLETED");
        order.setTotalAmount(new BigDecimal("200.00"));
        order.setCompletedAt(LocalDateTime.now().minusDays(1));

        OrderItem item1 = new OrderItem();
        item1.setId(10L);
        item1.setOrderId(401L);
        item1.setProductId(50L);
        item1.setQuantity(2);
        item1.setPrice(new BigDecimal("60.00"));

        OrderItem item2 = new OrderItem();
        item2.setId(11L);
        item2.setOrderId(401L);
        item2.setProductId(51L);
        item2.setQuantity(1);
        item2.setPrice(new BigDecimal("80.00"));

        String photoFilename = UUID.randomUUID() + ".jpg";
        String canonicalPhoto = "/api/orders/401/return-images/" + photoFilename;
        when(orderRepository.findById(401L)).thenReturn(order);
        when(returnImageService.normalizeImageUrlsForOrder(401L, List.of("/api/orders/return-images/" + photoFilename)))
                .thenReturn(List.of(canonicalPhoto));
        when(orderItemRepository.findByOrderId(401L)).thenReturn(List.of(item1, item2));
        when(orderRepository.requestReturnIfCurrent(401L, "COMPLETED", "One item arrived damaged")).thenReturn(1);
        when(orderItemRepository.updateReturnedQuantity(10L, 1)).thenReturn(1);

        boolean requested = orderService.requestReturn(
                401L,
                7L,
                "One item arrived damaged",
                List.of("/api/orders/return-images/" + photoFilename),
                List.of(new OrderModule.ReturnItemSelection(10L, 1)));
        assertTrue(requested);
        verify(orderRepository).updateReturnImageUrls(401L, "[\"" + canonicalPhoto + "\"]");
        verify(orderItemRepository).resetReturnedQuantitiesByOrderId(401L);
        verify(orderItemRepository).updateReturnedQuantity(10L, 1);

        // Partial refund ($60 out of $200) -> keeps payment PAID, records partial refund, restocks only returned qty=1 of product 50
        item1.setReturnedQuantity(1);
        item2.setReturnedQuantity(0);
        Payment partialPayment = new Payment();
        partialPayment.setId(901L);
        partialPayment.setStatus("PAID");
        partialPayment.setAmount(new BigDecimal("200.00"));
        partialPayment.setRefundedAmount(new BigDecimal("60.00"));
        partialPayment.setRefundReference("re_partial_1");

        when(orderRepository.findByIdForUpdate(401L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(401L, "COMPLETED", "RETURN_REFUNDING")).thenReturn(1);
        when(refundService.refundPaidPayment(order, "Partial refund", null, new BigDecimal("60.00")))
                .thenReturn(partialPayment);
        when(orderRepository.recordPartialRefund(
                401L, "RETURN_REFUNDING", "COMPLETED", "Partial refund", new BigDecimal("60.00"))).thenReturn(1);
        when(productRepository.increaseStock(50L, 1)).thenReturn(1);

        Payment result = orderService.refundOrder(401L, "Partial refund", true, null, new BigDecimal("60.00"));
        assertEquals("PAID", result.getStatus());
        assertEquals(new BigDecimal("60.00"), result.getRefundedAmount());
        verify(productRepository).increaseStock(50L, 1);
        verify(productRepository, never()).increaseStock(eq(51L), anyInt());
    }

    @Test
    void refundServiceSupportsPartialRefundOnMercadoPagoAndGenericApi() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        CircuitBreakerService circuitBreaker = mock(CircuitBreakerService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        when(circuitBreaker.execute(anyString(), any())).thenAnswer(inv -> {
            @SuppressWarnings("unchecked")
            java.util.function.Supplier<Object> supplier = inv.getArgument(1);
            return supplier.get();
        });
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("mp-live-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("https://api.mercadopago.com");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);

        RefundService refundService = new RefundService();
        ReflectionTestUtils.setField(refundService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(refundService, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(refundService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(refundService, "circuitBreakerService", circuitBreaker);
        refundService.setRestTemplate(restTemplate);

        Order order = new Order();
        order.setId(501L);
        order.setOrderNo("ORD-MP-501");

        Payment paid = new Payment();
        paid.setId(601L);
        paid.setOrderId(501L);
        paid.setChannel("MERCADO_PAGO");
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("100.00"));
        paid.setRefundedAmount(BigDecimal.ZERO.setScale(2));
        paid.setProviderReference("123456789");

        Payment updatedPartial = new Payment();
        updatedPartial.setId(601L);
        updatedPartial.setStatus("PAID");
        updatedPartial.setAmount(new BigDecimal("100.00"));
        updatedPartial.setRefundedAmount(new BigDecimal("40.00"));
        updatedPartial.setRefundReference("mp_ref_40");

        when(paymentRepository.findLatestPaidByOrderId(501L)).thenReturn(paid);
        when(paymentRepository.markRefunding(601L)).thenReturn(1);
        when(restTemplate.exchange(
                eq("https://api.mercadopago.com/v1/payments/123456789/refunds"),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(String.class)))
                .thenReturn(ResponseEntity.ok("{\"id\":\"mp_ref_40\",\"status\":\"approved\",\"amount\":40.00}"));
        when(paymentRepository.recordPartialRefund(601L, new BigDecimal("40.00"), "mp_ref_40", "PAID")).thenReturn(1);
        when(paymentRepository.findById(601L)).thenReturn(updatedPartial);

        Payment partial = refundService.refundPaidPayment(order, "Partial item return", null, new BigDecimal("40.00"));
        assertEquals("PAID", partial.getStatus());
        assertEquals(new BigDecimal("40.00"), partial.getRefundedAmount());
        verify(paymentRepository).recordPartialRefund(601L, new BigDecimal("40.00"), "mp_ref_40", "PAID");
        verify(paymentRepository, never()).markRefunded(eq(601L), anyString());

        // Exceeding remaining balance throws IllegalArgumentException
        paid.setRefundedAmount(new BigDecimal("40.00"));
        assertThrows(IllegalArgumentException.class,
                () -> refundService.refundPaidPayment(order, "Too much", null, new BigDecimal("65.00")));
    }

    @Test
    void mexicoSatCfdiInvoiceValidationAndDtoMapping() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);

        Order order = new Order();
        order.setId(701L);
        order.setOrderNo("ORD-SAT-701");
        order.setStatus("PENDING_SHIPMENT");
        Order updated = new Order();
        updated.setId(701L);
        updated.setOrderNo("ORD-SAT-701");
        updated.setStatus("PENDING_SHIPMENT");
        updated.setInvoiceRequested(true);
        updated.setTaxRfc("XAXX010101000");
        updated.setTaxLegalName("PETS ANYTHING SA DE CV");
        updated.setTaxCfdiUse("G03");
        updated.setTaxPostalCode("06600");
        updated.setTaxRegime("601");
        updated.setReturnImageUrls("[\"/api/orders/701/return-images/11111111-1111-1111-1111-111111111111.jpg\"]");
        updated.setRefundedAmount(new BigDecimal("25.00"));

        when(orderRepository.findByIdForUpdate(701L)).thenReturn(order);
        when(orderRepository.updateInvoiceIfEditable(
                701L, true, "XAXX010101000", "PETS ANYTHING SA DE CV", "G03", "06600", "601")).thenReturn(1);
        when(orderRepository.findById(701L)).thenReturn(updated);

        Order saved = orderService.updateInvoice(
                701L, true, "xaxx010101000", "PETS ANYTHING SA DE CV", "g03", "06600", "601");
        assertTrue(Boolean.TRUE.equals(saved.getInvoiceRequested()));
        assertEquals("XAXX010101000", saved.getTaxRfc());

        OrderCustomerResponse customerDto = OrderCustomerResponse.from(saved, "MXN");
        AdminOrderResponse adminDto = AdminOrderResponse.from(saved);
        assertEquals("XAXX010101000", customerDto.getTaxRfc());
        assertEquals("G03", adminDto.getTaxCfdiUse());
        assertEquals(new BigDecimal("25.00"), customerDto.getRefundedAmount());
        assertEquals(1, customerDto.getReturnImageUrls().size());

        // Invalid RFC / CFDI use / CP / cancelled order
        assertThrows(IllegalArgumentException.class, () -> orderService.updateInvoice(
                701L, true, "INVALID", "Name", "G03", "06600", "601"));
        assertThrows(IllegalArgumentException.class, () -> orderService.updateInvoice(
                701L, true, "XAXX010101000", "Name", "Z99", "06600", "601"));
        assertThrows(IllegalArgumentException.class, () -> orderService.updateInvoice(
                701L, true, "XAXX010101000", "Name", "G03", "660", "601"));

        order.setStatus("CANCELLED");
        ResponseStatusException cancelledConflict = assertThrows(ResponseStatusException.class,
                () -> orderService.updateInvoice(701L, true, "XAXX010101000", "Name", "G03", "06600", "601"));
        assertEquals(HttpStatus.CONFLICT, cancelledConflict.getStatus());
    }

    @Test
    void paymentSyncParitySupportsMercadoPagoSearchAndGenericApiStatusUrlAndGuestSyncEndpoint() {
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        OrderModule orderModule = mock(OrderModule.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        PaymentChannelConfig.Channel customApi = new PaymentChannelConfig.Channel();
        customApi.setCode("CUSTOM_API");
        customApi.setProvider("GENERIC_API");
        customApi.setCurrency("MXN");
        customApi.setStatusUrl("http://127.0.0.1:9999/status/{orderNo}");
        customApi.setEnabled(true);
        channelConfig.setChannels(List.of(
                channelConfig.configuredChannels().stream().filter(c -> "MERCADO_PAGO".equals(c.getCode())).findFirst().orElseThrow(),
                customApi));

        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        CircuitBreakerService circuitBreaker = mock(CircuitBreakerService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        when(circuitBreaker.execute(anyString(), any())).thenAnswer(inv -> {
            @SuppressWarnings("unchecked")
            java.util.function.Supplier<Object> supplier = inv.getArgument(1);
            return supplier.get();
        });
        when(runtimeConfig.getString("payment.mercado-pago.access-token", "")).thenReturn("mp-token");
        when(runtimeConfig.getString("payment.mercado-pago.api-base-url", "https://api.mercadopago.com"))
                .thenReturn("https://api.mercadopago.com");
        when(runtimeConfig.getBoolean("payment.gateway-allow-local", false)).thenReturn(true);

        PaymentService paymentService = new PaymentService();
        ReflectionTestUtils.setField(paymentService, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(paymentService, "orderService", orderModule);
        ReflectionTestUtils.setField(paymentService, "paymentChannelConfig", channelConfig);
        ReflectionTestUtils.setField(paymentService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(paymentService, "circuitBreakerService", circuitBreaker);
        paymentService.setRestTemplate(restTemplate);

        // 1) Mercado Pago search by external_reference when providerReference is non-numeric preference ID
        Order mpOrder = new Order();
        mpOrder.setId(801L);
        mpOrder.setOrderNo("ORD-MP-SYNC");
        mpOrder.setStatus("PENDING_PAYMENT");
        mpOrder.setTotalAmount(new BigDecimal("120.00"));
        Payment mpPayment = new Payment();
        mpPayment.setId(901L);
        mpPayment.setOrderId(801L);
        mpPayment.setOrderNo("ORD-MP-SYNC");
        mpPayment.setChannel("MERCADO_PAGO");
        mpPayment.setStatus("PENDING");
        mpPayment.setAmount(new BigDecimal("120.00"));
        mpPayment.setProviderReference("pref-abc-123");
        Payment mpPaid = new Payment();
        mpPaid.setId(901L);
        mpPaid.setOrderId(801L);
        mpPaid.setOrderNo("ORD-MP-SYNC");
        mpPaid.setChannel("MERCADO_PAGO");
        mpPaid.setStatus("PAID");
        mpPaid.setAmount(new BigDecimal("120.00"));

        when(paymentRepository.findById(901L)).thenReturn(mpPayment, mpPaid);
        when(orderModule.getOrderByIdForUpdate(801L)).thenReturn(mpOrder);
        when(orderModule.updateOrderStatus(801L, "PENDING_SHIPMENT")).thenReturn(true);
        when(paymentRepository.markPaidDetailed(eq(901L), anyString(), eq("555666777"), any())).thenReturn(1);
        when(restTemplate.exchange(
                eq("https://api.mercadopago.com/v1/payments/search?external_reference=ORD-MP-SYNC&sort=date_created&criteria=desc"),
                eq(HttpMethod.GET),
                any(HttpEntity.class),
                eq(String.class)))
                .thenReturn(ResponseEntity.ok("{\"results\":[{\"id\":\"555666777\",\"status\":\"approved\",\"external_reference\":\"ORD-MP-SYNC\",\"currency_id\":\"MXN\",\"transaction_amount\":120.00}]}"));

        Payment syncedMp = paymentService.syncPayment(901L);
        assertEquals("PAID", syncedMp.getStatus());

        // 2) Generic API statusUrl -> FAILED
        Payment apiPayment = new Payment();
        apiPayment.setId(902L);
        apiPayment.setOrderId(802L);
        apiPayment.setOrderNo("ORD-API-SYNC");
        apiPayment.setTransactionId("tx-902");
        apiPayment.setChannel("CUSTOM_API");
        apiPayment.setStatus("PENDING");
        apiPayment.setAmount(new BigDecimal("75.00"));
        Payment apiFailed = new Payment();
        apiFailed.setId(902L);
        apiFailed.setStatus("FAILED");

        when(paymentRepository.findById(902L)).thenReturn(apiPayment, apiFailed);
        when(restTemplate.exchange(
                eq("http://127.0.0.1:9999/status/ORD-API-SYNC"),
                eq(HttpMethod.GET),
                any(HttpEntity.class),
                eq(String.class)))
                .thenReturn(ResponseEntity.ok("{\"status\":\"FAILED\",\"transactionId\":\"tx-902\"}"));

        Payment syncedApi = paymentService.syncPayment(902L);
        assertEquals("FAILED", syncedApi.getStatus());
        verify(paymentRepository).markFailed(902L);

        // 3) Guest payment order sync endpoint (POST /payments/guest/order/{orderId}/sync)
        PaymentModule paymentModule = mock(PaymentModule.class);
        PaymentWebhookEvidenceService evidenceService = mock(PaymentWebhookEvidenceService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        PaymentChannelRecommendationService recommendationService = mock(PaymentChannelRecommendationService.class);
        IpBlacklistService blacklistService = mock(IpBlacklistService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        GuestAccessRateLimitService guestRateLimitService = mock(GuestAccessRateLimitService.class);

        PaymentController controller = new PaymentController(
                paymentModule, evidenceService, orderModule, auditLogService,
                channelConfig, recommendationService, blacklistService, adminRoleService);
        ReflectionTestUtils.setField(controller, "guestAccessRateLimitService", guestRateLimitService);

        when(orderModule.getOrderById(801L)).thenReturn(mpOrder);
        when(orderModule.guestOrderAccessMatches(mpOrder, "guest@example.com", "ORD-MP-SYNC")).thenReturn(true);
        when(paymentModule.syncPaymentsByOrderId(801L)).thenReturn(List.of(mpPaid));

        GuestOrderAccessRequest guestAccess = new GuestOrderAccessRequest();
        guestAccess.setGuestEmail("guest@example.com");
        guestAccess.setOrderNo("ORD-MP-SYNC");
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/payments/guest/order/801/sync");
        ResponseEntity<List<PaymentCustomerResponse>> response = controller.syncGuestOrderPayments(801L, guestAccess, req);
        assertEquals(200, response.getStatusCodeValue());
        assertNotNull(response.getBody());
        assertEquals(1, response.getBody().size());
        assertEquals("PAID", response.getBody().get(0).getStatus());
        verify(guestRateLimitService).assertAllowed("payment-read", "ORD-MP-SYNC", "guest@example.com", req);
    }

    @Test
    void checkoutRequestsEnforce500CharShippingAddressAndBackInStockEmailRendersProductLink() {
        Validator validator = Validation.buildDefaultValidatorFactory().getValidator();
        String longAddress = "A".repeat(501);

        CheckoutRequest checkout = new CheckoutRequest();
        checkout.setCartItemIds(List.of(1L));
        checkout.setShippingAddress(longAddress);
        checkout.setRecipientName("Test User");
        checkout.setRecipientPhone("+52 55 1234 5678");
        checkout.setPaymentMethod("STRIPE");
        Set<ConstraintViolation<CheckoutRequest>> checkoutViolations = validator.validate(checkout);
        assertTrue(checkoutViolations.stream().anyMatch(v -> "shippingAddress".equals(v.getPropertyPath().toString())));

        GuestCheckoutRequest guestCheckout = new GuestCheckoutRequest();
        guestCheckout.setGuestEmail("guest@example.com");
        guestCheckout.setGuestName("Guest");
        guestCheckout.setGuestPhone("+52 55 1234 5678");
        guestCheckout.setShippingAddress(longAddress);
        guestCheckout.setPaymentMethod("STRIPE");
        Set<ConstraintViolation<GuestCheckoutRequest>> guestViolations = validator.validate(guestCheckout);
        assertTrue(guestViolations.stream().anyMatch(v -> "shippingAddress".equals(v.getPropertyPath().toString())));

        MailAccountProperties props = new MailAccountProperties();
        props.setBrandName("PetsAnything");
        OrderEmailNotificationService emailService = new OrderEmailNotificationService(props);
        String html = emailService.renderBackInStockHtml("PetsAnything", "Back in stock: Cat Tree", "Cat Tree", "https://petsanything.com/products/42");
        assertTrue(html.contains("https://petsanything.com/products/42"));
        assertTrue(html.contains("Cat Tree"));
        assertFalse(emailService.trySendBackInStockEmail("invalid-email", "Cat Tree", 42L));
        assertFalse(emailService.trySendBackInStockEmail("buyer@example.com", "Cat Tree", 42L));
    }

    @Test
    void orderControllerAuthorizedReturnImageServingBlocksUnattachedFilenames() {
        OrderModule orderModule = mock(OrderModule.class);
        OrderItemService orderItemService = mock(OrderItemService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        IpBlacklistService ipBlacklistService = mock(IpBlacklistService.class);
        ReturnImageService returnImageService = mock(ReturnImageService.class);

        OrderController controller = new OrderController(orderModule, orderItemService, auditLogService, ipBlacklistService);
        ReflectionTestUtils.setField(controller, "returnImageService", returnImageService);

        Order order = new Order();
        order.setId(99L);
        order.setUserId(7L);
        order.setReturnImageUrls("[\"/api/orders/99/return-images/11111111-1111-1111-1111-111111111111.jpg\"]");
        when(orderModule.getOrderById(99L)).thenReturn(order);
        when(returnImageService.isFilenameAttachedToOrder(order.getReturnImageUrls(), "22222222-2222-2222-2222-222222222222.jpg"))
                .thenReturn(false);

        UserDetailsImpl user = new UserDetailsImpl(7L, "buyer", "buyer@example.com", "pw", "ACTIVE",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        Authentication auth = new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> controller.getReturnImage(99L, "22222222-2222-2222-2222-222222222222.jpg", auth));
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatus());
    }
}
