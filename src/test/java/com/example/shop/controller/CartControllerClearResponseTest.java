package com.example.shop.controller;

import com.example.shop.dto.CartItemResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.CartService;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class CartControllerClearResponseTest {

    @Test
    void cartItemResponseIncludesProductFreeShippingPolicy() {
        CartItem item = new CartItem();
        item.setId(10L);
        item.setProductId(20L);
        item.setQuantity(2);
        item.setPrice(new BigDecimal("19.99"));
        item.setFreeShipping(Boolean.TRUE);
        item.setFreeShippingThreshold(new BigDecimal("49.00"));

        CartItemResponse response = CartItemResponse.from(item);

        assertEquals(Boolean.TRUE, response.getFreeShipping());
        assertEquals(new BigDecimal("49.00"), response.getFreeShippingThreshold());
    }

    @Test
    void clearCartReturnsMessageBodyForResolvedUser() {
        CartService cartService = mock(CartService.class);
        CartController controller = new CartController(cartService);

        ResponseEntity<Map<String, String>> response = controller.clearCart(null, authentication(42L));

        assertEquals(200, response.getStatusCodeValue());
        assertEquals(Map.of("message", "Cart cleared"), response.getBody());
        verify(cartService).clearCart(42L);
    }

    @Test
    void clearMyCartReturnsMessageBody() {
        CartService cartService = mock(CartService.class);
        CartController controller = new CartController(cartService);

        ResponseEntity<Map<String, String>> response = controller.clearMyCart(authentication(7L));

        assertEquals(200, response.getStatusCodeValue());
        assertEquals(Map.of("message", "Cart cleared"), response.getBody());
        verify(cartService).clearCart(7L);
    }

    @Test
    void cartWriteEndpointsDeclareQuantityBoundsBeforeServiceCalls() throws Exception {
        String controllerSource = Files.readString(Path.of("src/main/java/com/example/shop/controller/CartController.java"));
        String requestSource = Files.readString(Path.of("src/main/java/com/example/shop/dto/CartAddRequest.java"));

        assertTrue(controllerSource.contains("@Validated"));
        assertTrue(controllerSource.contains("private static final int MAX_CART_REQUEST_QUANTITY = 999;"));
        assertTrue(controllerSource.contains("private static final int MAX_SELECTED_SPECS_LENGTH = 1000;"));
        assertTrue(controllerSource.contains("@RequestParam @Min(1) @Max(MAX_CART_REQUEST_QUANTITY) Integer quantity"));
        assertTrue(controllerSource.contains("@RequestParam(required = false) @Size(max = MAX_SELECTED_SPECS_LENGTH) String selectedSpecs"));
        assertTrue(requestSource.contains("@Max(MAX_CART_REQUEST_QUANTITY)"));
        assertTrue(requestSource.contains("@Size(max = 1000)"));
    }

    @Test
    void mergeMyCartAcceptsObjectAndArrayPayloadsWithPartialFailureReport() throws Exception {
        CartService cartService = mock(CartService.class);
        CartController controller = new CartController(cartService);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller).build();

        CartItem mergedCartItem = new CartItem();
        mergedCartItem.setId(1L);
        mergedCartItem.setProductId(10L);
        mergedCartItem.setQuantity(2);
        mergedCartItem.setPrice(new BigDecimal("19.99"));
        when(cartService.getCartItems(7L)).thenReturn(List.of(mergedCartItem));
        when(cartService.mergeGuestCart(eq(7L), anyList())).thenReturn(new CartService.CartMergeResult(
                2,
                1,
                1,
                List.of(new CartService.CartMergeFailure(1, 99L, null, "Product not found"))));

        mockMvc.perform(post("/cart/me/merge")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"productId\":10,\"quantity\":2,\"selectedSpecs\":\"{\\\"Size\\\":\\\"M\\\"}\"},{\"productId\":99,\"quantity\":1}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requested").value(2))
                .andExpect(jsonPath("$.merged").value(1))
                .andExpect(jsonPath("$.failed").value(1))
                .andExpect(jsonPath("$.failures[0].productId").value(99))
                .andExpect(jsonPath("$.failures[0].error").value("Product not found"))
                .andExpect(jsonPath("$.items[0].productId").value(10));

        mockMvc.perform(post("/cart/me/merge")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[{\"productId\":10,\"quantity\":2,\"sku\":\"SKU-1\"}]"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.merged").value(1));

        mockMvc.perform(post("/cart/me/merge")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Cart merge items are required"));
    }

    private static Authentication authentication(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId,
                "user-" + userId,
                "user" + userId + "@example.com",
                "ACTIVE",
                "password",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
