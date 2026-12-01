package com.example.shopgateway;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.gateway.config.GlobalCorsProperties;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.core.env.Environment;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.test.context.TestPropertySource;
import org.springframework.web.cors.CorsConfiguration;
import reactor.core.publisher.Mono;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@TestPropertySource(properties = {
    "spring.cloud.nacos.discovery.enabled=false",
    "spring.cloud.gateway.discovery.locator.enabled=false"
})
class GatewayRouteConfigTest {
    @Autowired
    private RouteLocator routeLocator;

    @Autowired
    private GlobalCorsProperties globalCorsProperties;

    @Autowired
    private Environment environment;

    @Test
    void loadsCoreGatewayRoutes() {
        Set<String> routeIds = routeLocator.getRoutes()
            .map((route) -> route.getId())
            .collect(Collectors.toSet())
            .block();

        assertThat(routeIds).contains(
            "shop-direct-api",
            "shop-identity",
            "shop-catalog",
            "shop-order",
            "shop-payment",
            "shop-admin",
            "shop-support-websocket"
        );
    }

    @Test
    void directApiRouteMatchesAllStorefrontDirectRouteGroups() {
        Route directApiRoute = routeLocator.getRoutes()
            .filter(route -> "shop-direct-api".equals(route.getId()))
            .next()
            .block();

        assertThat(directApiRoute).isNotNull();
        assertThat(directApiRoute.getUri().toString()).isEqualTo("lb://shop-backend");

        List<String> expectedPaths = List.of(
            "/seckill",
            "/seckill/campaigns",
            "/search",
            "/search/suggestions",
            "/errors",
            "/favorites",
            "/favorites/123",
            "/user",
            "/user/profile",
            "/payment",
            "/payment/stripe/webhook",
            "/home",
            "/home/featured",
            "/sitemap.xml",
            "/loyalty",
            "/loyalty/me",
            "/loyalty/me/redeem",
            "/stock-alerts",
            "/stock-alerts/me"
        );

        for (String path : expectedPaths) {
            MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get(path).build());
            Boolean matched = Mono.from(directApiRoute.getPredicate().apply(exchange)).block();
            assertThat(matched)
                .as("Expected shop-direct-api to match path %s", path)
                .isTrue();
        }
    }

    @Test
    void gatewayDomainRoutesBlockBackendActuatorBypassAndAllowDomainEndpoints() {
        List<Route> routes = routeLocator.getRoutes().collectList().block();
        assertThat(routes).isNotNull();

        List<String> blockedActuatorPaths = List.of(
            "/actuator/health",
            "/gateway/app/actuator/health",
            "/gateway/admin/actuator/info",
            "/gateway/payment/actuator/prometheus",
            "/gateway/catalog/actuator/env"
        );

        for (String path : blockedActuatorPaths) {
            MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get(path).build());
            boolean anyMatched = routes.stream()
                .anyMatch(route -> Boolean.TRUE.equals(Mono.from(route.getPredicate().apply(exchange)).block()));
            assertThat(anyMatched)
                .as("Expected no gateway route to forward %s to backend", path)
                .isFalse();
        }

        List<String> allowedDomainPaths = List.of(
            "/gateway/admin/admin/registry",
            "/gateway/catalog/products",
            "/gateway/commerce/seckill/campaigns",
            "/gateway/payment/payments/callback",
            "/gateway/payment/payment/webhook",
            "/gateway/identity/auth/login",
            "/gateway/app/home/bootstrap",
            "/gateway/customer/loyalty/me",
            "/gateway/customer/loyalty/me/redeem",
            "/gateway/customer/stock-alerts",
            "/gateway/customer/stock-alerts/me"
        );

        for (String path : allowedDomainPaths) {
            MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get(path).build());
            boolean anyMatched = routes.stream()
                .anyMatch(route -> Boolean.TRUE.equals(Mono.from(route.getPredicate().apply(exchange)).block()));
            assertThat(anyMatched)
                .as("Expected gateway route to match legitimate domain path %s", path)
                .isTrue();
        }

        Route customerRoute = routes.stream()
            .filter(route -> "shop-customer".equals(route.getId()))
            .findFirst()
            .orElse(null);
        assertThat(customerRoute).isNotNull();
        for (String path : List.of(
            "/gateway/customer/loyalty/me",
            "/gateway/customer/loyalty/me/redeem",
            "/gateway/customer/stock-alerts",
            "/gateway/customer/stock-alerts/me"
        )) {
            MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get(path).build());
            Boolean matched = Mono.from(customerRoute.getPredicate().apply(exchange)).block();
            assertThat(matched)
                .as("Expected shop-customer route to match path %s", path)
                .isTrue();
        }
    }

    @Test
    void corsAndErrorDefaultsFailClosedForProduction() {
        CorsConfiguration cors = globalCorsProperties.getCorsConfigurations().get("/**");
        assertThat(cors).isNotNull();
        assertThat(cors.getAllowedOriginPatterns()).containsExactly("https://petsanything.com");
        assertThat(cors.getAllowedHeaders()).doesNotContain("*");
        assertThat(cors.getAllowedHeaders()).contains("Authorization", "Content-Type", "Idempotency-Key", "X-Guest-Access-Token");
        assertThat(cors.getExposedHeaders()).contains(
            "X-Request-Id",
            "X-RateLimit-Limit",
            "X-RateLimit-Remaining",
            "X-RateLimit-Reset",
            "Retry-After"
        );
        assertThat(environment.getProperty("server.error.include-stacktrace")).isEqualTo("never");
        assertThat(environment.getProperty("server.error.include-message")).isEqualTo("never");
        assertThat(environment.getProperty("server.error.include-binding-errors")).isEqualTo("never");
        assertThat(environment.getProperty("server.error.include-exception")).isEqualTo("false");
        assertThat(environment.getProperty("server.error.whitelabel.enabled")).isEqualTo("false");
        String dedupeFilter = environment.getProperty("spring.cloud.gateway.default-filters[0]");
        assertThat(dedupeFilter)
            .contains("Content-Security-Policy")
            .contains("Permissions-Policy")
            .contains("Strict-Transport-Security")
            .contains("X-Frame-Options")
            .contains("RETAIN_FIRST");
    }
}
