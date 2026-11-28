package com.example.shop.controller;

import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.entity.Order;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.IpBlacklistService;
import com.example.shop.service.OrderItemService;
import com.example.shop.service.OrderService;
import com.example.shop.service.SecurityAuditLogService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OrderControllerMyOrderByNumberTest {
    private final OrderService orderService = mock(OrderService.class);
    private final OrderController controller = new OrderController(
            orderService,
            mock(OrderItemService.class),
            mock(SecurityAuditLogService.class),
            mock(IpBlacklistService.class)
    );

    OrderControllerMyOrderByNumberTest() {
        ReflectionTestUtils.setField(controller, "adminRoleService", null);
    }

    @Test
    void getMyOrderByOrderNoReturnsOrderForOwner() {
        Order order = new Order();
        order.setId(55L);
        order.setUserId(7L);
        order.setOrderNo("ORD-2026-0001");
        order.setStatus("PENDING_PAYMENT");
        order.setTotalAmount(new BigDecimal("129.90"));
        when(orderService.getOrderByOrderNoForUser(7L, "ORD-2026-0001")).thenReturn(order);

        ResponseEntity<OrderCustomerResponse> response =
                controller.getMyOrderByOrderNo("ORD-2026-0001", userAuthentication(7L));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertNotNull(response.getBody());
        assertEquals(55L, response.getBody().getId());
        assertEquals("ORD-2026-0001", response.getBody().getOrderNo());
        assertEquals("PENDING_PAYMENT", response.getBody().getStatus());
        assertEquals(new BigDecimal("129.90"), response.getBody().getTotalAmount());
        verify(orderService).getOrderByOrderNoForUser(7L, "ORD-2026-0001");
    }

    @Test
    void getMyOrderByOrderNoReturns404WhenMissingOrOwnedByAnotherUser() {
        when(orderService.getOrderByOrderNoForUser(7L, "ORD-MISSING")).thenReturn(null);

        ResponseStatusException missingEx = assertThrows(
                ResponseStatusException.class,
                () -> controller.getMyOrderByOrderNo("ORD-MISSING", userAuthentication(7L)));
        assertEquals(HttpStatus.NOT_FOUND, missingEx.getStatus());

        Order otherUserOrder = new Order();
        otherUserOrder.setId(99L);
        otherUserOrder.setUserId(8L);
        otherUserOrder.setOrderNo("ORD-OTHER");
        when(orderService.getOrderByOrderNoForUser(7L, "ORD-OTHER")).thenReturn(otherUserOrder);

        ResponseStatusException foreignEx = assertThrows(
                ResponseStatusException.class,
                () -> controller.getMyOrderByOrderNo("ORD-OTHER", userAuthentication(7L)));
        assertEquals(HttpStatus.NOT_FOUND, foreignEx.getStatus());
    }

    private Authentication userAuthentication(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId,
                "mia",
                "mia@example.com",
                "ACTIVE",
                "encoded-password",
                List.of(new SimpleGrantedAuthority("ROLE_USER"))
        );
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
