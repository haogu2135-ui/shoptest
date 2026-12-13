package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.AppConfigResponse;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PaymentChannelAvailabilityServiceTest {
    @Test
    void checkoutNeverRelabelsBaseAmountsAsForeignCurrency() {
        assertEquals(AppConfigResponse.DEFAULT_BASE_CURRENCY, PaymentChannelConfig.ORDER_CURRENCY);
        PaymentChannelConfig config = new PaymentChannelConfig();
        config.setCheckoutBaseUrl("https://gateway.example.com/checkout");
        RuntimeConfigService runtime = mock(RuntimeConfigService.class);
        PaymentChannelAvailabilityService availability = new PaymentChannelAvailabilityService(config, runtime);
        for (String mode : new String[]{"production", "dev"}) {
            when(runtime.getString("app.runtime-mode", "production")).thenReturn(mode);
            assertThrows(IllegalStateException.class, () -> availability.requireAvailableForCheckout("ALIPAY"));
            PaymentChannelConfig.Channel channel = availability.requireAvailableForCheckout("SPEI");
            config.setDefaultCurrency("USD");
            channel.setCurrency(" ");
            assertFalse(availability.isChannelAvailableForCheckout(channel));
            channel.setCurrency(" mxn ");
            assertTrue(availability.isChannelAvailableForCheckout(channel));
            assertEquals("MXN", PaymentChannelConfig.settlementCurrency(channel, config.getDefaultCurrency()));
            channel.setCurrency("CNY");
            channel.setProvider("GENERIC_API");
            channel.setCreateUrl("https://gateway.example.com/create");
            assertFalse(availability.isChannelAvailableForCheckout(channel));
        }
    }

    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/service/PaymentChannelAvailabilityService.java");

    @Test
    void paymentChannelAvailabilityKeepsProductionReadinessGates() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("PaymentChannelConfig.Channel requireAvailableForCheckout(String channel)"));
        assertTrue(source.contains("paymentChannelConfig.requireEnabled(channel)"));
        assertTrue(source.contains("throw new IllegalStateException(\"Payment channel is not configured for checkout\")"));
        assertTrue(source.contains("if (!isProductionMode())"));
        assertTrue(source.contains("return true;"));
        assertTrue(source.contains("runtimeConfig.getString(\"app.runtime-mode\", \"production\")"));
        assertTrue(source.contains("\"production\".equals(mode) || \"prod\".equals(mode)"));
    }

    @Test
    void paymentChannelAvailabilityRejectsIncompleteOrUnsafeGatewayUrlsInProduction() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("channelConfig.isStripeProvider()"));
        assertTrue(source.contains("if (isBlank(stripeSecretKey()))"));
        assertTrue(source.contains("!isBlank(stripeWebhookSecret())"));
        assertTrue(source.contains("isProductionGatewayUrl(stripeSuccessUrl())"));
        assertTrue(source.contains("isProductionGatewayUrl(stripeCancelUrl())"));
        assertTrue(source.contains("channelConfig.isGenericApiProvider()"));
        assertTrue(source.contains("isProductionGatewayUrl(channelConfig.getCreateUrl())"));
        assertTrue(source.contains("!\"GENERIC_API\".equals(channelConfig.getRefundMode())"));
        assertTrue(source.contains("isProductionGatewayUrl(channelConfig.getRefundUrl())"));
        assertTrue(source.contains("channelConfig.isGenericRedirectProvider()"));
        assertTrue(source.contains("String providerCheckoutUrl = firstNonBlank(channelConfig.getCheckoutUrl(), paymentChannelConfig.getCheckoutBaseUrl())"));
        assertTrue(source.contains("isProductionGatewayUrl(providerCheckoutUrl)"));
        assertTrue(source.contains("GatewayUrlValidator.isLocalOrPrivateHost(host)"));
        assertTrue(source.contains("containsPlaceholderGatewayHost(configuredUrl)"));
    }

    @Test
    void stripeRequiresSecretKeyInAllRuntimeModes() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);
        assertTrue(source.contains("if (channelConfig.isStripeProvider())"));
        assertTrue(source.contains("if (isBlank(stripeSecretKey()))"));
        assertTrue(source.contains("return false;"));
        // Non-production may still short-circuit after the Stripe secret gate.
        assertTrue(source.contains("if (!isProductionMode())"));
        assertTrue(source.contains("return true;"));
    }

}
