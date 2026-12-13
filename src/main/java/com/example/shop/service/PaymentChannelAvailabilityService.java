package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.util.GatewayUrlValidator;
import lombok.extern.slf4j.Slf4j;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
@Slf4j
public class PaymentChannelAvailabilityService {
    private static final String DEFAULT_STOREFRONT_BASE_URL = "https://petsanything.com";
    private static final String PLACEHOLDER_GATEWAY_HOST = "pay.example.local";
    private final PaymentChannelConfig paymentChannelConfig;
    private final RuntimeConfigService runtimeConfig;

    public PaymentChannelConfig.Channel requireAvailableForCheckout(String channel) {
        PaymentChannelConfig.Channel channelConfig = paymentChannelConfig.requireEnabled(channel);
        if (!isChannelAvailableForCheckout(channelConfig)) {
            throw new IllegalStateException("Payment channel is not configured for checkout");
        }
        return channelConfig;
    }

    public boolean isChannelAvailableForCheckout(PaymentChannelConfig.Channel channelConfig) {
        if (channelConfig == null || !channelConfig.isEnabled()) {
            return false;
        }
        // Gateways receive the original order total. Storefront FX rates are display-only.
        if (!PaymentChannelConfig.ORDER_CURRENCY.equals(PaymentChannelConfig.settlementCurrency(
                channelConfig, paymentChannelConfig.getDefaultCurrency()))) {
            return false;
        }
        if (channelConfig.isStripeProvider()) {
            if (isBlank(stripeSecretKey())) {
                return false;
            }
            if (!isProductionMode()) {
                return true;
            }
            return !isBlank(stripeWebhookSecret())
                    && isProductionGatewayUrl(stripeSuccessUrl())
                    && isProductionGatewayUrl(stripeCancelUrl());
        }
        boolean productionMode = isProductionMode();
        if (!productionMode) {
            return true;
        }
        if (channelConfig.isGenericApiProvider()) {
            if (!isProductionGatewayUrl(channelConfig.getCreateUrl())) {
                return false;
            }
            return !"GENERIC_API".equals(channelConfig.getRefundMode())
                    || isProductionGatewayUrl(channelConfig.getRefundUrl());
        }
        if (channelConfig.isGenericRedirectProvider()) {
            String providerCheckoutUrl = firstNonBlank(channelConfig.getCheckoutUrl(), paymentChannelConfig.getCheckoutBaseUrl());
            return !containsPlaceholderGatewayHost(providerCheckoutUrl) && isProductionGatewayUrl(providerCheckoutUrl)
                    && !isStorefrontPaymentPage(providerCheckoutUrl);
        }
        String configuredUrl = firstNonBlank(channelConfig.getCheckoutUrl(), paymentChannelConfig.getCheckoutBaseUrl());
        return !containsPlaceholderGatewayHost(configuredUrl) && isProductionGatewayUrl(configuredUrl)
                && !isStorefrontPaymentPage(configuredUrl);
    }

    // PaymentService appends the order number. The SPA's /payment/:orderNo
    // renders instructions, so redirecting there would just reopen the same page.
    private boolean isStorefrontPaymentPage(String value) {
        URI target = URI.create(value.trim()).normalize();
        String path = target.getPath().replaceAll("/+$", "");
        for (String base : List.of(DEFAULT_STOREFRONT_BASE_URL, storefrontBaseUrl())) {
            URI storefront;
            try {
                storefront = new URI(base).normalize();
            } catch (URISyntaxException ex) {
                return true;
            }
            if (storefront.getHost() == null) return true;
            if (target.getHost().equalsIgnoreCase(storefront.getHost())
                    && (path.equalsIgnoreCase("/payment")
                    || path.equalsIgnoreCase(storefront.getPath() + "/payment"))) {
                return true;
            }
        }
        return false;
    }

    private boolean isProductionMode() {
        String mode = runtimeConfig.getString("app.runtime-mode", "production");
        mode = mode == null ? "production" : mode.trim().toLowerCase(Locale.ROOT);
        return "production".equals(mode) || "prod".equals(mode);
    }

    private boolean isProductionGatewayUrl(String value) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.isEmpty()) {
            return false;
        }
        try {
            URI uri = new URI(normalized);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            return "https".equals(scheme)
                    && !host.isBlank()
                    && uri.getUserInfo() == null
                    && !GatewayUrlValidator.isLocalOrPrivateHost(host);
        } catch (URISyntaxException e) {
            return false;
        }
    }

    private boolean containsPlaceholderGatewayHost(String value) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(PLACEHOLDER_GATEWAY_HOST);
    }

    private String stripeSecretKey() {
        return runtimeConfig.getString("stripe.secret-key", "");
    }

    private String stripeWebhookSecret() {
        return runtimeConfig.getString("stripe.webhook-secret", "");
    }

    private String storefrontBaseUrl() {
        String configured = runtimeConfig.getString("app.storefront-base-url", DEFAULT_STOREFRONT_BASE_URL);
        String normalized = configured == null ? "" : configured.trim();
        while (normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized.isEmpty() ? DEFAULT_STOREFRONT_BASE_URL : normalized;
    }

    private String stripeSuccessUrl() {
        return firstNonBlank(
                runtimeConfig.getString("stripe.checkout-success-url", ""),
                storefrontBaseUrl() + "/profile?payment=success");
    }

    private String stripeCancelUrl() {
        return firstNonBlank(
                runtimeConfig.getString("stripe.checkout-cancel-url", ""),
                storefrontBaseUrl() + "/profile?payment=cancelled");
    }

    private String firstNonBlank(String first, String second) {
        String normalizedFirst = first == null ? "" : first.trim();
        if (!normalizedFirst.isEmpty()) {
            return normalizedFirst;
        }
        String normalizedSecond = second == null ? "" : second.trim();
        return normalizedSecond;
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }
}
