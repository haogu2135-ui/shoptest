package com.example.shop.controller;

import com.example.shop.dto.SavedCartItemResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.module.cart.CartModule;
import com.example.shop.module.cart.CartSpecsUpdateResult;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.SavedCartItemService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;

import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class CartControllerTest {
    private CartModule cartService;
    private SavedCartItemService savedCartItemService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        cartService = mock(CartModule.class);
        savedCartItemService = mock(SavedCartItemService.class);
        CartController controller = new CartController(cartService, savedCartItemService);
        mockMvc = MockMvcBuilders.standaloneSetup(controller).build();
    }

    @Test
    void savedCartEndpointsSupportListSaveSyncMoveAndDelete() throws Exception {
        SavedCartItemResponse saved = new SavedCartItemResponse();
        saved.setId(55L);
        saved.setProductId(10L);
        saved.setQuantity(2);
        saved.setProductName("Cat Tree");
        saved.setEffectivePrice(new BigDecimal("499.00"));
        saved.setPrice(new BigDecimal("499.00"));
        saved.setStock(6);
        saved.setProductStatus("ACTIVE");

        when(savedCartItemService.getSavedItems(7L)).thenReturn(List.of(saved));
        when(savedCartItemService.saveItem(7L, 10L, 2, "{\"Color\":\"Gray\"}")).thenReturn(saved);
        when(savedCartItemService.syncItems(eq(7L), anyList())).thenReturn(List.of(saved));

        mockMvc.perform(get("/cart/me/saved").principal(authentication(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(55))
                .andExpect(jsonPath("$[0].effectivePrice").value(499.00))
                .andExpect(jsonPath("$[0].stock").value(6));

        mockMvc.perform(post("/cart/me/saved")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":10,\"quantity\":2,\"selectedSpecs\":\"{\\\"Color\\\":\\\"Gray\\\"}\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(55))
                .andExpect(jsonPath("$.productName").value("Cat Tree"));

        mockMvc.perform(post("/cart/me/saved/sync")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"productId\":10,\"quantity\":2}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(55));

        mockMvc.perform(post("/cart/me/saved/sync")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[{\"productId\":10,\"quantity\":2}]"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].productId").value(10));

        CartItem movedCartItem = new CartItem();
        movedCartItem.setId(91L);
        movedCartItem.setProductId(10L);
        movedCartItem.setQuantity(2);
        movedCartItem.setPrice(new BigDecimal("499.00"));
        when(savedCartItemService.moveToCart(7L, 55L)).thenReturn(List.of());
        when(cartService.getCartItems(7L)).thenReturn(List.of(movedCartItem));

        mockMvc.perform(post("/cart/me/saved/55/move-to-cart").principal(authentication(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Moved to cart"))
                .andExpect(jsonPath("$.cartItems[0].id").value(91))
                .andExpect(jsonPath("$.savedItems").isEmpty());

        mockMvc.perform(delete("/cart/me/saved/55").principal(authentication(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Saved item removed"));
        verify(savedCartItemService).removeSavedItem(7L, 55L);
    }

    @Test
    void moveSavedItemReturnsBadRequestOnStockErrorAndNotFoundWhenMissing() throws Exception {
        when(savedCartItemService.moveToCart(7L, 55L))
                .thenThrow(new IllegalStateException("Insufficient stock for product: Cat Tree"));
        when(savedCartItemService.moveToCart(7L, 999L))
                .thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND, "Saved item not found"));

        mockMvc.perform(post("/cart/me/saved/55/move-to-cart").principal(authentication(7L)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Insufficient stock for product: Cat Tree"));

        mockMvc.perform(post("/cart/me/saved/999/move-to-cart").principal(authentication(7L)))
                .andExpect(status().isNotFound());
    }

    @Test
    void updateMyCartItemSpecsReturnsUpdatedItemAndCartSnapshot() throws Exception {
        CartItem mergedItem = new CartItem();
        mergedItem.setId(15L);
        mergedItem.setProductId(10L);
        mergedItem.setQuantity(5);
        mergedItem.setPrice(new BigDecimal("29.00"));
        mergedItem.setSelectedSpecs("{\"Color\":\"Blue\"}");

        when(cartService.updateSelectedSpecs(7L, 12L, "{\"Color\":\"Blue\"}", null))
                .thenReturn(new CartSpecsUpdateResult(15L, true));
        when(cartService.getCartItems(7L)).thenReturn(List.of(mergedItem));

        mockMvc.perform(put("/cart/me/12/specs")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selectedSpecs\":\"{\\\"Color\\\":\\\"Blue\\\"}\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.merged").value(true))
                .andExpect(jsonPath("$.item.id").value(15))
                .andExpect(jsonPath("$.item.quantity").value(5))
                .andExpect(jsonPath("$.items[0].id").value(15));
    }

    @Test
    void updateMyCartItemSpecsPropagatesErrorsForStockOwnershipAndMissingItem() throws Exception {
        when(cartService.updateSelectedSpecs(7L, 12L, "{\"Color\":\"Blue\"}", 2))
                .thenThrow(new IllegalStateException("Insufficient stock for product: Harness"));
        when(cartService.updateSelectedSpecs(7L, 13L, "{\"Color\":\"Blue\"}", null))
                .thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Forbidden"));
        when(cartService.updateSelectedSpecs(7L, 999L, "{\"Color\":\"Blue\"}", null))
                .thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND, "Cart item not found"));

        mockMvc.perform(put("/cart/me/12/specs")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selectedSpecs\":\"{\\\"Color\\\":\\\"Blue\\\"}\",\"quantity\":2}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Insufficient stock for product: Harness"));

        mockMvc.perform(put("/cart/me/13/specs")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selectedSpecs\":\"{\\\"Color\\\":\\\"Blue\\\"}\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/cart/me/999/specs")
                        .principal(authentication(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selectedSpecs\":\"{\\\"Color\\\":\\\"Blue\\\"}\"}"))
                .andExpect(status().isNotFound());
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
