package com.example.shop.controller;

import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.dto.OrderTrackRequest;
import com.example.shop.dto.OrderTrackResponse;
import com.example.shop.entity.Order;
import com.example.shop.service.GuestAccessRateLimitService;
import com.example.shop.service.GuestAccessTokenService;
import com.example.shop.service.IpBlacklistService;
import com.example.shop.service.OrderItemService;
import com.example.shop.service.OrderService;
import com.example.shop.service.SecurityAuditLogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.Collections;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OrderControllerGuestAccessTokenTest {
    private OrderService orderService;
    private OrderItemService orderItemService;
    private GuestAccessTokenService tokenService;
    private OrderController controller;

    @BeforeEach
    void setUp() {
        orderService = mock(OrderService.class);
        orderItemService = mock(OrderItemService.class);
        tokenService = mock(GuestAccessTokenService.class);
        controller = new OrderController(
                orderService,
                orderItemService,
                mock(SecurityAuditLogService.class),
                mock(IpBlacklistService.class));
        ReflectionTestUtils.setField(controller, "guestAccessRateLimitService",
                mock(GuestAccessRateLimitService.class));
        ReflectionTestUtils.setField(controller, "guestAccessTokenService", tokenService);
    }

    @Test
    void guestCheckoutReportsRepricingAsANonCacheableConflict() throws Exception {
        when(orderService.guestCheckout(any(), any())).thenThrow(
                new com.example.shop.service.CheckoutTotalChangedException(new java.math.BigDecimal("120.25")));
        var mvc = org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(controller).build();
        var response = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .post("/orders/checkout/guest").contentType("application/json").content(
                        new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsBytes(Map.of(
                                "guestEmail", "guest@example.com", "guestName", "Alex", "guestPhone", "5551234567",
                                "shippingAddress", "1 Main Street", "paymentMethod", "STRIPE", "expectedTotalAmount", 100,
                                "items", java.util.List.of(Map.of("productId", 3, "quantity", 1)))))).andReturn().getResponse();
        assertEquals(409, response.getStatus());
        assertEquals("no-store", response.getHeader("Cache-Control"));
        var body = new com.fasterxml.jackson.databind.ObjectMapper().readTree(response.getContentAsString());
        assertEquals("CHECKOUT_TOTAL_CHANGED", body.get("code").asText());
        assertEquals("120.25", body.get("currentTotalAmount").asText());
    }

    @Test
    void successfulEmailTrackingIssuesGuestAccessToken() {
        OrderTrackResponse tracked = new OrderTrackResponse(
                mock(OrderCustomerResponse.class), Collections.emptyList(), false, null);
        when(orderService.trackOrder("SO202608160001", "guest@example.com")).thenReturn(tracked);
        when(tokenService.issue("SO202608160001", "guest@example.com")).thenReturn("signed-token");

        ResponseEntity<?> response = controller.trackOrder(
                trackRequest("SO202608160001", "guest@example.com", null),
                new MockHttpServletRequest());

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals("signed-token", ((OrderTrackResponse) response.getBody()).getGuestAccessToken());
        verify(tokenService).issue("SO202608160001", "guest@example.com");
    }

    @Test
    void validTokenTracksBoundGuestOrderWithoutEmail() {
        String orderNo = "SO202608160002";
        String token = "signed-token";
        Order order = new Order();
        order.setId(12L);
        order.setOrderNo(orderNo);
        order.setGuestOrder(true);
        order.setContactEmail("guest@example.com");
        when(tokenService.validate(token)).thenReturn(new GuestAccessTokenService.Access(orderNo, "fingerprint", "jti"));
        when(orderService.getTrackableGuestOrderByOrderNo(orderNo)).thenReturn(order);
        when(orderService.isGuestOrder(order)).thenReturn(true);
        when(orderService.guestOrderEmailFingerprintValue(order)).thenReturn("guest@example.com");
        when(tokenService.fingerprint("guest@example.com")).thenReturn("fingerprint");
        when(tokenService.matchesFingerprint(token, orderNo, "fingerprint")).thenReturn(true);
        when(orderItemService.getOrderItemsByOrderId(12L)).thenReturn(Collections.emptyList());

        ResponseEntity<?> response = controller.trackOrder(
                trackRequest(orderNo, null, token),
                new MockHttpServletRequest());

        assertEquals(HttpStatus.OK, response.getStatusCode());
        OrderTrackResponse body = (OrderTrackResponse) response.getBody();
        assertEquals(token, body.getGuestAccessToken());
        assertTrue(body.getItems().isEmpty());
    }

    @Test
    void invalidTokenIsRejectedWithoutFallingBackToEmail() {
        when(tokenService.validate("forged-token")).thenReturn(null);

        ResponseStatusException rejected = assertThrows(ResponseStatusException.class,
                () -> controller.trackOrder(
                        trackRequest("SO202608160003", "guest@example.com", "forged-token"),
                        new MockHttpServletRequest()));

        assertEquals(HttpStatus.FORBIDDEN, rejected.getStatus());
        verify(orderService, never()).trackOrder(any(), any());
    }

    @Test
    void checkoutRollbackNeverRefundsARecentlyPaidOrder() {
        Order order = stubValidGuestOrderWithToken(19L, "SO202608160019", "signed-token");
        order.setStatus("PENDING_SHIPMENT");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/orders/guest/19/cancel-pending");
        Map<String, String> body = Map.of("guestAccessToken", "signed-token");
        ResponseStatusException conflict = assertThrows(ResponseStatusException.class,
                () -> controller.cancelPendingGuestOrder(19L, body, request));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatus());
        verify(orderService, never()).cancelOrderByCustomer(any(), any());
        verify(orderService, never()).cancelOrder(19L);

        order.setStatus("PENDING_PAYMENT");
        when(orderService.cancelOrder(19L)).thenReturn(true);
        assertEquals(HttpStatus.OK, controller.cancelPendingGuestOrder(19L, body, request).getStatusCode());
        verify(orderService).cancelOrder(19L);
    }

    @Test
    void guestMutationsAcceptBodyGuestAccessTokenConsistently() {
        String orderNo = "SO202608160010";
        String token = "signed-body-token";
        Order order = stubValidGuestOrderWithToken(15L, orderNo, token);
        order.setStatus("SHIPPED");
        when(orderService.cancelOrder(15L)).thenReturn(true);
        when(orderService.updateOrderStatus(15L, "COMPLETED")).thenReturn(true);
        when(orderService.requestReturn(15L, null, "Damaged")).thenReturn(true);
        when(orderService.submitReturnShipment(15L, null, "TRK-99")).thenReturn(true);

        ResponseEntity<?> cancelResponse = controller.cancelGuestOrder(
                15L,
                Map.of("guestAccessToken", token),
                new MockHttpServletRequest("POST", "/orders/guest/15/cancel"));
        assertEquals(HttpStatus.OK, cancelResponse.getStatusCode());
        verify(orderService).cancelOrder(15L);

        ResponseEntity<?> confirmResponse = controller.confirmGuestReceipt(
                15L,
                Map.of("guestAccessToken", token),
                new MockHttpServletRequest("POST", "/orders/guest/15/confirm"));
        assertEquals(HttpStatus.OK, confirmResponse.getStatusCode());
        verify(orderService).updateOrderStatus(15L, "COMPLETED");

        ResponseEntity<?> returnResponse = controller.returnGuestOrder(
                15L,
                Map.of("guestAccessToken", token, "reason", "Damaged"),
                new MockHttpServletRequest("POST", "/orders/guest/15/return"));
        assertEquals(HttpStatus.OK, returnResponse.getStatusCode());
        verify(orderService).requestReturn(15L, null, "Damaged");

        ResponseEntity<?> shipmentResponse = controller.submitGuestReturnShipment(
                15L,
                Map.of("guestAccessToken", token, "returnTrackingNumber", "TRK-99"),
                new MockHttpServletRequest("POST", "/orders/guest/15/return-shipment"));
        assertEquals(HttpStatus.OK, shipmentResponse.getStatusCode());
        verify(orderService).submitReturnShipment(15L, null, "TRK-99");
    }

    @Test
    void nonGuestMutationEndpointsRejectGuestAccessTokenHeaderAndBodyWithoutBypassingRateLimit() {
        String orderNo = "SO202608160011";
        String token = "signed-header-token";
        Order order = stubValidGuestOrderWithToken(16L, orderNo, token);
        order.setStatus("SHIPPED");

        MockHttpServletRequest cancelReq = new MockHttpServletRequest("POST", "/orders/16/cancel");
        cancelReq.addHeader(GuestAccessTokenService.HEADER_NAME, token);
        ResponseStatusException cancelRejected = assertThrows(ResponseStatusException.class,
                () -> controller.cancelOrder(16L, Map.of("guestAccessToken", token), null, cancelReq));
        assertEquals(HttpStatus.FORBIDDEN, cancelRejected.getStatus());

        MockHttpServletRequest confirmReq = new MockHttpServletRequest("POST", "/orders/16/confirm");
        confirmReq.addHeader(GuestAccessTokenService.HEADER_NAME, token);
        ResponseStatusException confirmRejected = assertThrows(ResponseStatusException.class,
                () -> controller.confirmReceipt(16L, Map.of("guestAccessToken", token), null, confirmReq));
        assertEquals(HttpStatus.FORBIDDEN, confirmRejected.getStatus());

        MockHttpServletRequest returnReq = new MockHttpServletRequest("POST", "/orders/16/return");
        returnReq.addHeader(GuestAccessTokenService.HEADER_NAME, token);
        ResponseStatusException returnRejected = assertThrows(ResponseStatusException.class,
                () -> controller.returnOrder(16L, Map.of("guestAccessToken", token, "reason", "Damaged"), null, returnReq));
        assertEquals(HttpStatus.FORBIDDEN, returnRejected.getStatus());

        MockHttpServletRequest shipReq = new MockHttpServletRequest("POST", "/orders/16/return-shipment");
        shipReq.addHeader(GuestAccessTokenService.HEADER_NAME, token);
        ResponseStatusException shipRejected = assertThrows(ResponseStatusException.class,
                () -> controller.submitReturnShipment(16L, Map.of("guestAccessToken", token, "returnTrackingNumber", "TRK-99"), null, shipReq));
        assertEquals(HttpStatus.FORBIDDEN, shipRejected.getStatus());

        verify(tokenService, never()).matchesFingerprint(any(), any(), any());
        verify(orderService, never()).cancelOrder(16L);
        verify(orderService, never()).updateOrderStatus(16L, "COMPLETED");
        verify(orderService, never()).requestReturn(any(), any(), any());
        verify(orderService, never()).submitReturnShipment(any(), any(), any());
    }

    private Order stubValidGuestOrderWithToken(Long id, String orderNo, String token) {
        Order order = new Order();
        order.setId(id);
        order.setOrderNo(orderNo);
        order.setUserId(7001L);
        order.setGuestOrder(true);
        order.setContactEmail("guest@example.com");
        when(orderService.getOrderById(id)).thenReturn(order);
        when(orderService.isGuestOrder(order)).thenReturn(true);
        when(orderService.guestOrderEmailFingerprintValue(order)).thenReturn("guest@example.com");
        when(tokenService.fingerprint("guest@example.com")).thenReturn("fingerprint");
        when(tokenService.matchesFingerprint(token, orderNo, "fingerprint")).thenReturn(true);
        return order;
    }

    private OrderTrackRequest trackRequest(String orderNo, String email, String token) {
        OrderTrackRequest request = new OrderTrackRequest();
        request.setOrderNo(orderNo);
        request.setEmail(email);
        request.setGuestAccessToken(token);
        return request;
    }
}
