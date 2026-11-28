package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.dto.SeckillCampaignResponse;
import com.example.shop.dto.SeckillPurchaseRequest;
import com.example.shop.entity.Order;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.SeckillService;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.math.BigDecimal;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class SeckillControllerTest {
    private SeckillService seckillService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        seckillService = mock(SeckillService.class);
        SeckillController controller = new SeckillController(seckillService);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();
    }

    @Test
    void listsAndFetchesPublicCampaigns() throws Exception {
        SeckillCampaignResponse campaign = new SeckillCampaignResponse();
        campaign.setId(11L);
        campaign.setTitle("Flash Pet Treats");
        campaign.setStatus("PUBLISHED");
        when(seckillService.findPublicCampaigns()).thenReturn(List.of(campaign));
        when(seckillService.findPublicCampaign(11L)).thenReturn(campaign);
        when(seckillService.findPublicCampaign(99L)).thenReturn(null);

        mockMvc.perform(get("/seckill/campaigns"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(11))
                .andExpect(jsonPath("$[0].title").value("Flash Pet Treats"));

        mockMvc.perform(get("/seckill/campaigns/11"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(11));

        mockMvc.perform(get("/seckill/campaigns/99"))
                .andExpect(status().isNotFound());
    }

    @Test
    void purchaseUsesAuthenticatedUserAndIdempotencyKey() throws Exception {
        Order created = new Order();
        created.setId(501L);
        created.setOrderNo("SO202611250501");
        created.setUserId(7L);
        created.setStatus("PENDING_PAYMENT");
        created.setTotalAmount(new BigDecimal("19.90"));
        when(seckillService.purchase(eq(7L), eq(11L), any(SeckillPurchaseRequest.class), eq("idem-123")))
                .thenReturn(created);

        mockMvc.perform(post("/seckill/campaigns/11/purchase")
                        .principal(customerAuth(7L))
                        .header("Idempotency-Key", "idem-123")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"itemId\":3,\"quantity\":1,\"shippingAddress\":\"100 Pet St\",\"recipientName\":\"Mia\",\"recipientPhone\":\"+1 555 010 2020\",\"paymentMethod\":\"STRIPE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(501))
                .andExpect(jsonPath("$.orderNo").value("SO202611250501"));

        verify(seckillService).purchase(eq(7L), eq(11L), any(SeckillPurchaseRequest.class), eq("idem-123"));
    }

    @Test
    void purchaseRejectsMissingPayload() throws Exception {
        mockMvc.perform(post("/seckill/campaigns/11/purchase")
                        .principal(customerAuth(7L))
                        .contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest());

        verify(seckillService, never()).purchase(any(), any(), any(), any());
    }

    private Authentication customerAuth(Long userId) {
        UserDetailsImpl user = new UserDetailsImpl(
                userId,
                "customer",
                "customer@example.com",
                "ACTIVE",
                "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities());
    }
}
