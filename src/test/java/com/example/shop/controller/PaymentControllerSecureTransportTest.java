package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.ClientIpResolver;
import com.example.shop.service.IpBlacklistService;
import com.example.shop.service.OrderService;
import com.example.shop.service.PaymentChannelRecommendationService;
import com.example.shop.service.PaymentService;
import com.example.shop.service.PaymentWebhookEvidenceService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class PaymentControllerSecureTransportTest {
    private final PaymentService paymentService = mock(PaymentService.class);
    private final RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
    private PaymentController controller;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        controller = new PaymentController(
                paymentService,
                mock(PaymentWebhookEvidenceService.class),
                mock(OrderService.class),
                mock(SecurityAuditLogService.class),
                new PaymentChannelConfig(),
                mock(PaymentChannelRecommendationService.class),
                mock(IpBlacklistService.class),
                mock(AdminRoleService.class));
        ReflectionTestUtils.setField(controller, "runtimeConfigService", runtimeConfig);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();
    }

    @Test
    void rejectsProviderWebhookOverPlainHttpInProduction() throws Exception {
        mockMvc.perform(post("/payments/stripe/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"id\":\"evt_1\"}"))
                .andExpect(status().isForbidden());

        verifyNoInteractions(paymentService);
    }

    @Test
    void acceptsTrustedHttpsForwardingMarkerForProviderWebhook() throws Exception {
        when(paymentService.handleStripeWebhook(eq("{\"id\":\"evt_2\"}"), any()))
                .thenThrow(new IllegalArgumentException("Invalid Stripe webhook signature"));

        mockMvc.perform(post("/payments/stripe/webhook")
                        .header("X-Forwarded-Proto", "https")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"id\":\"evt_2\"}"))
                .andExpect(status().isBadRequest());

        verify(paymentService).handleStripeWebhook(eq("{\"id\":\"evt_2\"}"), any());
    }

    @Test
    void rejectsSpoofedHttpsForwardedProtoFromUntrustedRfc1918Peer() throws Exception {
        ClientIpResolver clientIpResolver = mock(ClientIpResolver.class);
        when(clientIpResolver.shouldTrustForwardedHeaders(any())).thenReturn(false);
        ReflectionTestUtils.setField(controller, "clientIpResolver", clientIpResolver);

        mockMvc.perform(post("/payments/stripe/webhook")
                        .with(req -> {
                            req.setRemoteAddr("10.0.0.5");
                            return req;
                        })
                        .header("X-Forwarded-Proto", "https")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"id\":\"evt_spoof\"}"))
                .andExpect(status().isForbidden());

        verifyNoInteractions(paymentService);
    }

    @Test
    void enforcesSecureTransportOnOrderPaymentReadAndSyncEndpoints() throws Exception {
        mockMvc.perform(post("/payments/order/42/sync"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/payments/order/42"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/payments/order/42/latest"))
                .andExpect(status().isForbidden());

        verifyNoInteractions(paymentService);
    }
}
