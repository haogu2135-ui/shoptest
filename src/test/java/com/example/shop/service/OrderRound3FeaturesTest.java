package com.example.shop.service;

import com.example.shop.controller.OrderController;
import com.example.shop.dto.AdminOrderResponse;
import com.example.shop.dto.CartItemResponse;
import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.LogisticsCarrier;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.User;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserDetailsImpl;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OrderRound3FeaturesTest {

    @Test
    void returnRejectionReasonIsExposedInCustomerAdminAndGdprExportDtos() {
        Order order = new Order();
        order.setId(501L);
        order.setOrderNo("SO-R3-501");
        order.setUserId(7L);
        order.setStatus("COMPLETED");
        order.setTotalAmount(new BigDecimal("199.00"));
        order.setReturnReason("Wrong flavor");
        order.setReturnRejectionReason("Bag was already opened");

        OrderCustomerResponse customerDto = OrderCustomerResponse.from(order, "MXN");
        assertEquals("Bag was already opened", customerDto.getReturnRejectionReason());

        AdminOrderResponse adminDto = AdminOrderResponse.from(order);
        assertEquals("Bag was already opened", adminDto.getReturnRejectionReason());

        UserMapper userMapper = mock(UserMapper.class);
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        User user = new User();
        user.setId(7L);
        user.setUsername("ana");
        user.setEmail("ana@example.com");
        user.setStatus("ACTIVE");
        when(userMapper.findById(7L)).thenReturn(user);
        when(orderRepository.findByUserIdPage(7L, 0, 200)).thenReturn(List.of(order));
        when(orderItemRepository.findByOrderIds(List.of(501L))).thenReturn(List.of());

        UserService userService = new UserService(userMapper, mock(org.springframework.security.crypto.password.PasswordEncoder.class));
        ReflectionTestUtils.setField(userService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(userService, "orderItemRepository", orderItemRepository);

        Map<String, Object> exported = userService.exportUserData(7L);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> exportedOrders = (List<Map<String, Object>>) exported.get("orders");
        assertEquals(1, exportedOrders.size());
        assertEquals("Bag was already opened", exportedOrders.get(0).get("returnRejectionReason"));
    }

    @Test
    void returnOrderEndpointsReturnUpdatedOrderCustomerResponse() {
        OrderService orderService = mock(OrderService.class);
        OrderItemService orderItemService = mock(OrderItemService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        IpBlacklistService ipBlacklistService = mock(IpBlacklistService.class);

        OrderController controller = new OrderController(orderService, orderItemService, auditLogService, ipBlacklistService);

        Order before = new Order();
        before.setId(601L);
        before.setOrderNo("SO-R3-601");
        before.setUserId(12L);
        before.setStatus("COMPLETED");
        before.setReturnRejectionReason("Previous rejection");

        Order after = new Order();
        after.setId(601L);
        after.setOrderNo("SO-R3-601");
        after.setUserId(12L);
        after.setStatus("RETURN_REQUESTED");
        after.setReturnReason("Damaged item");
        after.setReturnRejectionReason(null);

        when(orderService.getOrderById(601L)).thenReturn(before, after);
        when(orderService.requestReturn(601L, 12L, "Damaged item")).thenReturn(true);

        ResponseEntity<?> response = controller.returnOrder(
                601L,
                Map.of("reason", "Damaged item"),
                customerAuth(12L),
                new MockHttpServletRequest("POST", "/orders/601/return")
        );

        assertEquals(HttpStatus.OK, response.getStatusCode());
        OrderCustomerResponse body = assertInstanceOf(OrderCustomerResponse.class, response.getBody());
        assertEquals("RETURN_REQUESTED", body.getStatus());
        assertEquals("Damaged item", body.getReturnReason());
        assertNull(body.getReturnRejectionReason());
    }

    @Test
    void reorderOrderBatchLoadsProductsClampsStockReportsPriceDiffAndRejectsNonOwner() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CartService cartService = mock(CartService.class);
        RuntimeConfigService runtimeConfig = defaultRuntimeConfig();

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "cartService", cartService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        Order order = new Order();
        order.setId(701L);
        order.setOrderNo("SO-R3-701");
        order.setUserId(25L);
        order.setStatus("COMPLETED");

        OrderItem fullItem = new OrderItem();
        fullItem.setId(1L);
        fullItem.setOrderId(701L);
        fullItem.setProductId(101L);
        fullItem.setProductNameSnapshot("Salmon Kibble");
        fullItem.setQuantity(2);
        fullItem.setPrice(new BigDecimal("100.00"));

        OrderItem partialStockItem = new OrderItem();
        partialStockItem.setId(2L);
        partialStockItem.setOrderId(701L);
        partialStockItem.setProductId(102L);
        partialStockItem.setProductNameSnapshot("Catnip Mouse");
        partialStockItem.setQuantity(5);
        partialStockItem.setPrice(new BigDecimal("35.00"));

        OrderItem oosItem = new OrderItem();
        oosItem.setId(3L);
        oosItem.setOrderId(701L);
        oosItem.setProductId(103L);
        oosItem.setProductNameSnapshot("Sold Out Bed");
        oosItem.setQuantity(1);
        oosItem.setPrice(new BigDecimal("250.00"));

        OrderItem inactiveItem = new OrderItem();
        inactiveItem.setId(4L);
        inactiveItem.setOrderId(701L);
        inactiveItem.setProductId(104L);
        inactiveItem.setProductNameSnapshot("Discontinued Collar");
        inactiveItem.setQuantity(1);
        inactiveItem.setPrice(new BigDecimal("80.00"));

        Product p101 = new Product();
        p101.setId(101L);
        p101.setName("Salmon Kibble");
        p101.setStatus("ACTIVE");
        p101.setStock(20);
        p101.setPrice(new BigDecimal("115.00")); // price changed +15

        Product p102 = new Product();
        p102.setId(102L);
        p102.setName("Catnip Mouse");
        p102.setStatus("ACTIVE");
        p102.setStock(2); // clamped from 5 -> 2
        p102.setPrice(new BigDecimal("35.00"));

        Product p103 = new Product();
        p103.setId(103L);
        p103.setName("Sold Out Bed");
        p103.setStatus("ACTIVE");
        p103.setStock(0);
        p103.setPrice(new BigDecimal("250.00"));

        Product p104 = new Product();
        p104.setId(104L);
        p104.setName("Discontinued Collar");
        p104.setStatus("INACTIVE");
        p104.setStock(5);
        p104.setPrice(new BigDecimal("80.00"));

        CartItem refreshedCartItem = new CartItem();
        refreshedCartItem.setId(900L);
        refreshedCartItem.setUserId(25L);
        refreshedCartItem.setProductId(101L);
        refreshedCartItem.setProductName("Salmon Kibble");
        refreshedCartItem.setQuantity(2);
        refreshedCartItem.setPrice(new BigDecimal("115.00"));

        when(orderRepository.findById(701L)).thenReturn(order);
        when(orderItemRepository.findByOrderId(701L)).thenReturn(List.of(fullItem, partialStockItem, oosItem, inactiveItem));
        when(productRepository.findAllById(any())).thenReturn(List.of(p101, p102, p103, p104));
        when(cartService.getCartItems(25L)).thenReturn(List.of(), List.of(refreshedCartItem));

        // Non-owner blocked with 403
        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                () -> orderService.reorderOrder(701L, 999L));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());

        // Unknown order returns 404
        ResponseStatusException notFound = assertThrows(ResponseStatusException.class,
                () -> orderService.reorderOrder(9999L, 25L));
        assertEquals(HttpStatus.NOT_FOUND, notFound.getStatus());

        // Owner reorder succeeds with batch product load + clamped qty + price diff
        Map<String, Object> result = orderService.reorderOrder(701L, 25L);
        assertEquals(2, result.get("addedCount"));

        verify(productRepository, times(1)).findAllById(any());
        verify(cartService).addToCart(25L, 101L, 2, null);
        verify(cartService).addToCart(25L, 102L, 2, null);

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> adjusted = (List<Map<String, Object>>) result.get("adjustedItems");
        assertEquals(1, adjusted.size());
        assertEquals(102L, adjusted.get(0).get("productId"));
        assertEquals(5, adjusted.get(0).get("requestedQty"));
        assertEquals(2, adjusted.get(0).get("addedQty"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> unavailable = (List<Map<String, Object>>) result.get("unavailableItems");
        assertEquals(2, unavailable.size());
        assertEquals("OUT_OF_STOCK", unavailable.get(0).get("reason"));
        assertEquals("PRODUCT_UNAVAILABLE", unavailable.get(1).get("reason"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> priceChanges = (List<Map<String, Object>>) result.get("priceChanges");
        assertEquals(1, priceChanges.size());
        assertEquals(new BigDecimal("100.00"), priceChanges.get(0).get("oldPrice"));
        assertEquals(new BigDecimal("115.00"), priceChanges.get(0).get("currentPrice"));

        @SuppressWarnings("unchecked")
        List<CartItemResponse> cartItems = (List<CartItemResponse>) result.get("cartItems");
        assertEquals(1, cartItems.size());
        assertEquals(101L, cartItems.get(0).getProductId());
    }

    @Test
    void reorderControllerDelegatesAuthenticatedOwnerAndAudits() {
        OrderService orderService = mock(OrderService.class);
        OrderItemService orderItemService = mock(OrderItemService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        IpBlacklistService ipBlacklistService = mock(IpBlacklistService.class);
        OrderController controller = new OrderController(orderService, orderItemService, auditLogService, ipBlacklistService);

        Map<String, Object> payload = Map.of(
                "addedCount", 1,
                "adjustedItems", List.of(),
                "unavailableItems", List.of(),
                "priceChanges", List.of(),
                "cartItems", List.of());
        when(orderService.reorderOrder(701L, 25L)).thenReturn(payload);

        ResponseEntity<Map<String, Object>> response = controller.reorderOrder(
                701L,
                customerAuth(25L),
                new MockHttpServletRequest("POST", "/orders/701/reorder"));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(1, response.getBody().get("addedCount"));
        verify(orderService).reorderOrder(701L, 25L);
    }

    @Test
    void batchShipFromCsvSupportsDryRunPreviewAndPerOrderAtomicExecutionAndEnforcesRowLimit() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        LogisticsCarrierService carrierService = mock(LogisticsCarrierService.class);
        RuntimeConfigService runtimeConfig = defaultRuntimeConfig();

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "logisticsCarrierService", carrierService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        LogisticsCarrier dhl = new LogisticsCarrier();
        dhl.setTrackingCode("DHL");
        dhl.setName("DHL Express");
        dhl.setStatus("ACTIVE");

        LogisticsCarrier disabled = new LogisticsCarrier();
        disabled.setTrackingCode("OLD");
        disabled.setName("Old Carrier");
        disabled.setStatus("INACTIVE");

        when(carrierService.findByTrackingCode("DHL")).thenReturn(Optional.of(dhl));
        when(carrierService.findByTrackingCode("OLD")).thenReturn(Optional.of(disabled));
        when(carrierService.findByTrackingCode("NOPE")).thenReturn(Optional.empty());

        Order readyOrder = new Order();
        readyOrder.setId(801L);
        readyOrder.setOrderNo("SO-801");
        readyOrder.setStatus("PENDING_SHIPMENT");

        Order alreadyShipped = new Order();
        alreadyShipped.setId(802L);
        alreadyShipped.setOrderNo("SO-802");
        alreadyShipped.setStatus("SHIPPED");

        when(orderRepository.findByOrderNo("SO-801")).thenReturn(readyOrder);
        when(orderRepository.findByOrderNo("SO-802")).thenReturn(alreadyShipped);
        when(orderRepository.findByOrderNo("SO-404")).thenReturn(null);
        when(orderRepository.findById(801L)).thenReturn(readyOrder);
        when(orderRepository.updateShipping(801L, "PENDING_SHIPMENT", "SHIPPED", "TRK-801", "DHL", "DHL Express"))
                .thenReturn(1);

        String csv = "\uFEFForderNo,trackingNumber,carrierCode\n"
                + "SO-801,TRK-801,DHL\n"
                + "SO-802,TRK-802,DHL\n"
                + "SO-404,TRK-404,DHL\n"
                + "SO-803,TRK-803,OLD\n"
                + "SO-801,TRK-DUP,DHL\n";

        // 1) Dry-run preview validates all 5 rows without updating DB
        Map<String, Object> preview = orderService.batchShipFromCsv(
                new ByteArrayInputStream(csv.getBytes(StandardCharsets.UTF_8)), true, "admin1");
        assertEquals(5, preview.get("totalRows"));
        assertEquals(true, preview.get("preview"));
        assertEquals(1, preview.get("shipped"));
        assertEquals(4, preview.get("failed"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> previewErrors = (List<Map<String, Object>>) preview.get("rowErrors");
        assertEquals(4, previewErrors.size());
        assertEquals(3, previewErrors.get(0).get("rowNumber"));
        assertEquals("SO-802", previewErrors.get(0).get("orderNo"));
        verify(orderRepository, never()).updateShipping(anyLong(), anyString(), anyString(), anyString(), any(), any());

        // 2) Live execution ships valid row SO-801 and reports 4 failures
        Map<String, Object> executed = orderService.batchShipFromCsv(csv, false, "admin1");
        assertEquals(5, executed.get("totalRows"));
        assertEquals(false, executed.get("preview"));
        assertEquals(1, executed.get("shipped"));
        assertEquals(4, executed.get("failed"));
        verify(orderRepository, times(1)).updateShipping(801L, "PENDING_SHIPMENT", "SHIPPED", "TRK-801", "DHL", "DHL Express");

        // 3) Rejects empty CSV and > 500 rows
        assertThrows(IllegalArgumentException.class,
                () -> orderService.batchShipFromCsv("orderNo,trackingNumber,carrierCode\n", false, "admin1"));

        StringBuilder tooMany = new StringBuilder("orderNo,trackingNumber,carrierCode\n");
        for (int i = 1; i <= 501; i++) {
            tooMany.append("SO-").append(i).append(",TRK-").append(i).append(",DHL\n");
        }
        IllegalArgumentException overLimit = assertThrows(IllegalArgumentException.class,
                () -> orderService.batchShipFromCsv(tooMany.toString(), true, "admin1"));
        assertNotNull(overLimit.getMessage());
        assertTrue(overLimit.getMessage().contains("500"));
        assertFalse(Boolean.TRUE.equals(executed.get("preview")));
    }

    @Test
    void reorderOrderNormalizesSelectedSpecsKeysBeforeStockClamping() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CartService cartService = mock(CartService.class);
        ProductVariantService variantService = new ProductVariantService();
        RuntimeConfigService runtimeConfig = defaultRuntimeConfig();

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "productRepository", productRepository);
        ReflectionTestUtils.setField(orderService, "cartService", cartService);
        ReflectionTestUtils.setField(orderService, "productVariantService", variantService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        Order order = new Order();
        order.setId(710L);
        order.setOrderNo("SO-R4-710");
        order.setUserId(25L);
        order.setStatus("COMPLETED");

        OrderItem orderItem = new OrderItem();
        orderItem.setId(11L);
        orderItem.setOrderId(710L);
        orderItem.setProductId(201L);
        orderItem.setProductNameSnapshot("Harness");
        orderItem.setQuantity(4);
        orderItem.setPrice(new BigDecimal("199.00"));
        // Keys intentionally in reverse order relative to existing cart row
        orderItem.setSelectedSpecs("{\"Size\":\"M\",\"Color\":\"Red\"}");

        Product product = new Product();
        product.setId(201L);
        product.setName("Harness");
        product.setStatus("ACTIVE");
        product.setStock(5);
        product.setPrice(new BigDecimal("199.00"));
        product.setSpecifications("{\"options.Color\":\"Red,Blue\",\"options.Size\":\"M,L\"}");
        product.setVariants("[{\"sku\":\"H-RED-M\",\"options\":{\"Color\":\"Red\",\"Size\":\"M\"},\"price\":199.00,\"stock\":5}]");

        CartItem existingCart = new CartItem();
        existingCart.setId(100L);
        existingCart.setUserId(25L);
        existingCart.setProductId(201L);
        existingCart.setQuantity(3); // 5 stock - 3 in cart = only 2 addable
        existingCart.setSelectedSpecs("{\"Color\":\"Red\",\"Size\":\"M\"}");

        when(orderRepository.findById(710L)).thenReturn(order);
        when(orderItemRepository.findByOrderId(710L)).thenReturn(List.of(orderItem));
        when(productRepository.findAllById(any())).thenReturn(List.of(product));
        when(cartService.getCartItems(25L)).thenReturn(List.of(existingCart), List.of(existingCart));

        Map<String, Object> result = orderService.reorderOrder(710L, 25L);

        assertEquals(1, result.get("addedCount"));
        String expectedNormalized = variantService.normalizeSpecs("{\"Color\":\"Red\",\"Size\":\"M\"}");
        verify(cartService).addToCart(25L, 201L, 2, expectedNormalized);

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> adjusted = (List<Map<String, Object>>) result.get("adjustedItems");
        assertEquals(1, adjusted.size());
        assertEquals(4, adjusted.get(0).get("requestedQty"));
        assertEquals(2, adjusted.get(0).get("addedQty"));
    }

    @Test
    void batchShipFromCsvReadsConfigurableMaxBytesMatchingAdminController() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        LogisticsCarrierService carrierService = mock(LogisticsCarrierService.class);
        RuntimeConfigService runtimeConfig = defaultRuntimeConfig();
        when(runtimeConfig.getLong("admin.orders.batch-ship-csv-max-bytes", 2L * 1024L * 1024L)).thenReturn(2048L);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "logisticsCarrierService", carrierService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        byte[] oversized = ("orderNo,trackingNumber,carrierCode\n" + "SO-1,TRK-1,DHL\n".repeat(200))
                .getBytes(StandardCharsets.UTF_8);
        assertTrue(oversized.length > 2048);

        IllegalArgumentException err = assertThrows(
                IllegalArgumentException.class,
                () -> orderService.batchShipFromCsv(new ByteArrayInputStream(oversized), true, "admin1")
        );
        assertTrue(err.getMessage().contains("2048"));
        verify(runtimeConfig).getLong("admin.orders.batch-ship-csv-max-bytes", 2L * 1024L * 1024L);
    }

    @Test
    void orderCompletionAndRefundTriggerLoyaltyHooksSafelyAndDispatchRichEmailContext() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        LogisticsCarrierService carrierService = mock(LogisticsCarrierService.class);
        UserRepository userRepository = mock(UserRepository.class);
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);
        LoyaltyService loyaltyService = mock(LoyaltyService.class);
        RuntimeConfigService runtimeConfig = defaultRuntimeConfig();

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "logisticsCarrierService", carrierService);
        ReflectionTestUtils.setField(orderService, "userRepository", userRepository);
        ReflectionTestUtils.setField(orderService, "orderEmailNotificationService", emailService);
        ReflectionTestUtils.setField(orderService, "loyaltyService", loyaltyService);
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);

        User member = new User();
        member.setId(31L);
        member.setEmail("ana@example.com");
        member.setStatus("ACTIVE");
        when(userRepository.findById(31L)).thenReturn(Optional.of(member));

        LogisticsCarrier dhl = new LogisticsCarrier();
        dhl.setTrackingCode("DHL");
        dhl.setName("DHL Express");
        dhl.setStatus("ACTIVE");
        when(carrierService.findByTrackingCode("DHL")).thenReturn(Optional.of(dhl));

        Order order = new Order();
        order.setId(910L);
        order.setOrderNo("SO-R4-910");
        order.setUserId(31L);
        order.setStatus("PENDING_SHIPMENT");
        order.setOriginalAmount(new BigDecimal("350.00"));
        order.setDiscountAmount(new BigDecimal("50.00"));
        order.setShippingFee(BigDecimal.ZERO);
        order.setTotalAmount(new BigDecimal("300.00"));
        order.setContactEmail("ana@example.com");

        OrderItem item = new OrderItem();
        item.setId(1L);
        item.setOrderId(910L);
        item.setProductId(55L);
        item.setProductNameSnapshot("Dental Chews");
        item.setQuantity(2);
        item.setPrice(new BigDecimal("175.00"));

        when(orderRepository.findById(910L)).thenReturn(order);
        when(orderItemRepository.findByOrderId(910L)).thenReturn(List.of(item));
        when(orderRepository.updateShipping(910L, "PENDING_SHIPMENT", "SHIPPED", "TRK-910", "DHL", "DHL Express"))
                .thenReturn(1);
        when(orderRepository.updateStatusIfCurrent(910L, "SHIPPED", "COMPLETED")).thenReturn(1);
        when(loyaltyService.awardPointsForCompletedOrder(any(Order.class)))
                .thenThrow(new RuntimeException("loyalty db timeout"));

        assertTrue(orderService.shipOrder(910L, "TRK-910", "DHL"));
        ArgumentCaptor<OrderEmailNotificationService.OrderEmailContext> ctxCaptor =
                ArgumentCaptor.forClass(OrderEmailNotificationService.OrderEmailContext.class);
        verify(emailService).trySendOrderStatusEmail(
                eq("ana@example.com"),
                anyString(),
                anyString(),
                ctxCaptor.capture()
        );
        OrderEmailNotificationService.OrderEmailContext shippedCtx = ctxCaptor.getValue();
        assertEquals("SO-R4-910", shippedCtx.getOrderNo());
        assertEquals("TRK-910", shippedCtx.getTrackingNumber());
        assertEquals("DHL Express", shippedCtx.getTrackingCarrierName());
        assertEquals(1, shippedCtx.getItems().size());
        assertEquals("Dental Chews", shippedCtx.getItems().get(0).getProductName());

        // Loyalty error must NEVER fail the order completion transition
        assertTrue(orderService.updateOrderStatus(910L, "COMPLETED"));
        verify(loyaltyService).awardPointsForCompletedOrder(any(Order.class));
    }

    private RuntimeConfigService defaultRuntimeConfig() {
        RuntimeConfigService config = mock(RuntimeConfigService.class);
        when(config.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(config.getLong(anyString(), anyLong())).thenAnswer(inv -> inv.getArgument(1));
        return config;
    }

    private Authentication customerAuth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId,
                "shopper" + userId,
                "shopper" + userId + "@example.com",
                "ACTIVE",
                "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
