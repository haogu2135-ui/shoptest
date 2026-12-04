package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.dto.BrowsingHistoryResponse;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.BrowsingHistoryService;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class BrowsingHistoryControllerTest {

    @Test
    void browsingHistoryEndpointsRequireAuthAndDelegateCleanly() throws Exception {
        BrowsingHistoryService service = mock(BrowsingHistoryService.class);
        BrowsingHistoryController controller = new BrowsingHistoryController(service);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(new ApiErrorResponseFactory(), mock(SystemAlertService.class)))
                .build();

        BrowsingHistoryResponse item = new BrowsingHistoryResponse();
        item.setId(1L);
        item.setProductId(11L);
        item.setProductName("Salmon Dog Food");
        item.setPrice(new BigDecimal("49.90"));
        item.setEffectivePrice(new BigDecimal("49.90"));
        item.setInStock(true);
        item.setViewCount(2);
        item.setLastViewedAt(LocalDateTime.now());

        when(service.getHistory(7L, 2L, true, "salmon", 10)).thenReturn(List.of(item));
        when(service.recordView(7L, 11L)).thenReturn(item);
        when(service.syncHistory(7L, List.of(11L))).thenReturn(List.of(item));
        when(service.clearAll(7L)).thenReturn(3);

        mockMvc.perform(get("/browsing-history/me"))
                .andExpect(status().isUnauthorized());

        Authentication auth = userAuth(7L);

        mockMvc.perform(get("/browsing-history/me")
                        .param("categoryId", "2")
                        .param("inStockOnly", "true")
                        .param("keyword", "salmon")
                        .param("limit", "10")
                        .principal(auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].productId").value(11))
                .andExpect(jsonPath("$[0].productName").value("Salmon Dog Food"));

        mockMvc.perform(post("/browsing-history/me/11").principal(auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.viewCount").value(2));

        mockMvc.perform(post("/browsing-history/me/sync")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[11]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].productId").value(11));

        mockMvc.perform(delete("/browsing-history/me/11").principal(auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Removed from browsing history"));
        verify(service).removeProduct(7L, 11L);

        mockMvc.perform(delete("/browsing-history/me").principal(auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.deleted").value(3));
    }

    private Authentication userAuth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId, "mia", "mia@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
