package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.entity.Order;
import com.stripe.param.checkout.SessionCreateParams;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PaymentServiceBrandTest {

    @Test
    void stripeCheckoutLineItemUsesConfiguredBrandNameWithMailBrandFallback() {
        PaymentService service = new PaymentService();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        PaymentChannelConfig channelConfig = new PaymentChannelConfig();
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "paymentChannelConfig", channelConfig);

        when(runtimeConfig.getString("app.storefront-base-url", "https://petsanything.com"))
                .thenReturn("https://petsanything.com");
        when(runtimeConfig.getString("stripe.checkout-success-url", "")).thenReturn("");
        when(runtimeConfig.getString("stripe.checkout-cancel-url", "")).thenReturn("");
        when(runtimeConfig.getString("shop.brand.name", "")).thenReturn("PetsAnything");
        when(runtimeConfig.getString("app.mail.brand-name", "")).thenReturn("ShopMX");

        Order order = new Order();
        order.setId(12L);
        order.setOrderNo("SO202611270012");
        order.setTotalAmount(new BigDecimal("299.00"));
        PaymentChannelConfig.Channel stripe = channelConfig.requireConfigured("STRIPE");

        SessionCreateParams customBrandParams = ReflectionTestUtils.invokeMethod(
                service, "buildStripeCheckoutSession", order, stripe);
        assertEquals("PetsAnything order SO202611270012",
                customBrandParams.getLineItems().get(0).getPriceData().getProductData().getName());

        when(runtimeConfig.getString("shop.brand.name", "")).thenReturn("");
        when(runtimeConfig.getString("app.mail.brand-name", "")).thenReturn("MailBrandMX");
        SessionCreateParams mailFallbackParams = ReflectionTestUtils.invokeMethod(
                service, "buildStripeCheckoutSession", order, stripe);
        assertEquals("MailBrandMX order SO202611270012",
                mailFallbackParams.getLineItems().get(0).getPriceData().getProductData().getName());

        when(runtimeConfig.getString("app.mail.brand-name", "")).thenReturn("");
        SessionCreateParams defaultBrandParams = ReflectionTestUtils.invokeMethod(
                service, "buildStripeCheckoutSession", order, stripe);
        assertEquals("ShopMX order SO202611270012",
                defaultBrandParams.getLineItems().get(0).getPriceData().getProductData().getName());
    }
}
