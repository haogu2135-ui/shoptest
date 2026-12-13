package com.example.shop.controller;

import com.example.shop.config.MailAccountProperties;
import com.example.shop.dto.AppConfigResponse;
import com.example.shop.service.RuntimeConfigService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AppConfigControllerTest {

    @Test
    void publicAppConfigOmitsRuntimeBuildAndSimulationState() throws Exception {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        MailAccountProperties mailAccountProperties = new MailAccountProperties();
        when(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00")))
                .thenReturn(new BigDecimal("12.34"));
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(new BigDecimal("250.00"));
        AppConfigController controller = new AppConfigController(runtimeConfig, mailAccountProperties);

        AppConfigResponse response = controller.config();
        String json = new ObjectMapper().writeValueAsString(response);

        assertTrue(json.contains("emailCodeEnabled"));
        assertTrue(json.contains("defaultShippingFee"));
        assertTrue(json.contains("freeShippingThreshold"));
        assertTrue(json.contains("returnWindowDays"));
        assertTrue(json.contains("baseCurrency"));
        assertTrue(json.contains("fxRates"));
        assertTrue(json.contains("fxUpdatedAt"));
        assertFalse(json.contains("runtimeMode"));
        assertFalse(json.contains("paymentSimulationEnabled"));
        assertFalse(json.contains("buildTime"));
        assertFalse(json.contains("mobileVersionCode"));
        assertFalse(json.contains("mobileVersionName"));
        assertFalse(json.contains("appId"));
        verify(runtimeConfig, never()).getString("app.runtime-mode", "production");
        verify(runtimeConfig, never()).getString("payment.simulation-enabled", "");
    }

    @Test
    void publicAppConfigExposesConfiguredReturnWindowDaysWithDefaultFallback() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        MailAccountProperties mailAccountProperties = new MailAccountProperties();
        when(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00")))
                .thenReturn(new BigDecimal("30.00"));
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(new BigDecimal("899.00"));
        when(runtimeConfig.getInt("order.return-window-days", 7)).thenReturn(14);
        AppConfigController controller = new AppConfigController(runtimeConfig, mailAccountProperties);

        AppConfigResponse response = controller.config();

        org.junit.jupiter.api.Assertions.assertEquals(14, response.getReturnWindowDays());
        when(runtimeConfig.getInt("order.return-window-days", 7)).thenReturn(0, -1);
        org.junit.jupiter.api.Assertions.assertEquals(0, controller.config().getReturnWindowDays());
        org.junit.jupiter.api.Assertions.assertEquals(0, controller.config().getReturnWindowDays());
    }

    @Test
    void publicAppConfigExposesLiveFxRatesWithDefaultsAndValidationFallback() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        MailAccountProperties mailAccountProperties = new MailAccountProperties();
        when(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00")))
                .thenReturn(new BigDecimal("30.00"));
        when(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00")))
                .thenReturn(new BigDecimal("899.00"));
        when(runtimeConfig.getInt("order.return-window-days", 7)).thenReturn(7);
        when(runtimeConfig.getBigDecimal("app.fx-rate.usd", new BigDecimal("0.055")))
                .thenReturn(new BigDecimal("0.058"));
        when(runtimeConfig.getBigDecimal("app.fx-rate.eur", new BigDecimal("0.051")))
                .thenReturn(new BigDecimal("-1"));
        when(runtimeConfig.getBigDecimal("app.fx-rate.gbp", new BigDecimal("0.044")))
                .thenReturn(new BigDecimal("0.046"));
        when(runtimeConfig.getBigDecimal("app.fx-rate.cad", new BigDecimal("0.075")))
                .thenReturn(null);
        when(runtimeConfig.getString("app.fx-rate.updated-at", ""))
                .thenReturn("2026-12-01T16:00:00Z");

        AppConfigController controller = new AppConfigController(runtimeConfig, mailAccountProperties);
        AppConfigResponse response = controller.config();

        org.junit.jupiter.api.Assertions.assertEquals("MXN", response.getBaseCurrency());
        org.junit.jupiter.api.Assertions.assertEquals(BigDecimal.ONE, response.getFxRates().get("MXN"));
        org.junit.jupiter.api.Assertions.assertEquals(new BigDecimal("0.058"), response.getFxRates().get("USD"));
        org.junit.jupiter.api.Assertions.assertEquals(new BigDecimal("0.051"), response.getFxRates().get("EUR"));
        org.junit.jupiter.api.Assertions.assertEquals(new BigDecimal("0.046"), response.getFxRates().get("GBP"));
        org.junit.jupiter.api.Assertions.assertEquals(new BigDecimal("0.075"), response.getFxRates().get("CAD"));
        org.junit.jupiter.api.Assertions.assertEquals("2026-12-01T16:00:00Z", response.getFxUpdatedAt());
    }
}
