package com.example.shopgateway;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.gateway.config.GatewayProperties;
import org.springframework.cloud.gateway.config.GlobalCorsProperties;
import org.springframework.cloud.gateway.filter.FilterDefinition;
import org.springframework.cloud.gateway.filter.GatewayFilter;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteDefinition;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.test.context.TestPropertySource;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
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
    private GatewayProperties gatewayProperties;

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
        assertThat(cors.getExposedHeaders()).containsExactlyInAnyOrder(
            "X-Request-Id",
            "X-RateLimit-Limit",
            "X-RateLimit-Remaining",
            "X-RateLimit-Reset",
            "Retry-After",
            "Content-Disposition",
            "X-Template-Sample",
            "X-Template-Row-Count",
            "X-Export-Truncated",
            "X-Export-Row-Count",
            "X-Export-Total",
            "X-Export-Returned",
            "X-Export-Limit"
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
            .contains("Cache-Control")
            .contains("RETAIN_FIRST");
        String exposeHeadersDedupeFilter = environment.getProperty("spring.cloud.gateway.default-filters[1]");
        assertThat(exposeHeadersDedupeFilter)
            .contains("DedupeResponseHeader")
            .contains(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS)
            .contains("RETAIN_UNIQUE");
        assertThat(environment.getProperty("management.endpoint.health.probes.enabled")).isEqualTo("true");
        assertThat(environment.getProperty("management.endpoint.health.group.readiness.include"))
            .contains("readinessState")
            .contains("backendReadiness");
    }

    @Test
    void retryFilterIsConfiguredOnlyOnSafePublicReadRoutesWithGetAndTransientStatuses() {
        Set<String> routesWithRetry = gatewayProperties.getRoutes().stream()
            .filter(route -> route.getFilters().stream().anyMatch(f -> "Retry".equalsIgnoreCase(f.getName())))
            .map(RouteDefinition::getId)
            .collect(Collectors.toSet());

        assertThat(routesWithRetry).containsExactlyInAnyOrder("shop-app", "shop-catalog");

        for (String safeRouteId : List.of("shop-app", "shop-catalog")) {
            RouteDefinition routeDef = gatewayProperties.getRoutes().stream()
                .filter(route -> safeRouteId.equals(route.getId()))
                .findFirst()
                .orElseThrow();
            FilterDefinition retryDef = routeDef.getFilters().stream()
                .filter(f -> "Retry".equalsIgnoreCase(f.getName()))
                .findFirst()
                .orElseThrow();

            Map<String, String> args = retryDef.getArgs();
            assertThat(args.get("retries")).isEqualTo("2");
            assertThat(args.get("series")).isEmpty();
            assertThat(args.entrySet().stream()
                .filter(e -> e.getKey().startsWith("methods"))
                .map(Map.Entry::getValue)
                .collect(Collectors.toList()))
                .containsExactly("GET");
            assertThat(args.entrySet().stream()
                .filter(e -> e.getKey().startsWith("statuses"))
                .map(Map.Entry::getValue)
                .collect(Collectors.toList()))
                .containsExactlyInAnyOrder("BAD_GATEWAY", "SERVICE_UNAVAILABLE", "GATEWAY_TIMEOUT");
            assertThat(args.get("backoff.firstBackoff")).isEqualTo("100ms");
            assertThat(args.get("backoff.maxBackoff")).isEqualTo("500ms");
        }
    }

    @Test
    void retryFilterRetriesGetOnTransient502_503_504ButNeverRetriesPostOr500() {
        Route catalogRoute = routeLocator.getRoutes()
            .filter(route -> "shop-catalog".equals(route.getId()))
            .next()
            .block();
        assertThat(catalogRoute).isNotNull();

        // 1) GET + transient 503 twice then 200 succeeds on attempt #3 (2 retries)
        AtomicInteger transientAttempts = new AtomicInteger();
        MockServerWebExchange getRecoveryExchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/gateway/catalog/products").build()
        );
        executeRouteFilters(catalogRoute.getFilters(), getRecoveryExchange, (ex) -> Mono.defer(() -> {
            int attempt = transientAttempts.incrementAndGet();
            ex.getResponse().setStatusCode(attempt <= 2 ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.OK);
            return Mono.empty();
        })).block();
        assertThat(transientAttempts.get()).isEqualTo(3);
        assertThat(getRecoveryExchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.OK);

        // 2) GET + 502 and 504 both retry up to 2 times (3 total attempts)
        for (HttpStatus retryableStatus : List.of(HttpStatus.BAD_GATEWAY, HttpStatus.GATEWAY_TIMEOUT)) {
            AtomicInteger attempts = new AtomicInteger();
            MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/gateway/catalog/categories").build()
            );
            executeRouteFilters(catalogRoute.getFilters(), exchange, (ex) -> Mono.defer(() -> {
                attempts.incrementAndGet();
                ex.getResponse().setStatusCode(retryableStatus);
                return Mono.empty();
            })).block();
            assertThat(attempts.get())
                .as("Expected 3 total attempts (1 + 2 retries) for GET %s", retryableStatus)
                .isEqualTo(3);
        }

        // 3) GET + 500 Internal Server Error must NOT retry (series cleared)
        AtomicInteger internalErrorAttempts = new AtomicInteger();
        MockServerWebExchange get500Exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/gateway/catalog/products/1").build()
        );
        executeRouteFilters(catalogRoute.getFilters(), get500Exchange, (ex) -> Mono.defer(() -> {
            internalErrorAttempts.incrementAndGet();
            ex.getResponse().setStatusCode(HttpStatus.INTERNAL_SERVER_ERROR);
            return Mono.empty();
        })).block();
        assertThat(internalErrorAttempts.get()).isEqualTo(1);

        // 4) POST + 503 must NEVER retry
        AtomicInteger postAttempts = new AtomicInteger();
        MockServerWebExchange post503Exchange = MockServerWebExchange.from(
            MockServerHttpRequest.post("/gateway/catalog/reviews").build()
        );
        executeRouteFilters(catalogRoute.getFilters(), post503Exchange, (ex) -> Mono.defer(() -> {
            postAttempts.incrementAndGet();
            ex.getResponse().setStatusCode(HttpStatus.SERVICE_UNAVAILABLE);
            return Mono.empty();
        })).block();
        assertThat(postAttempts.get()).isEqualTo(1);
    }

    @Test
    void defaultDedupeFilterDeduplicatesDuplicateCacheControlHeadersRetainingFirst() {
        Route orderRoute = routeLocator.getRoutes()
            .filter(route -> "shop-order".equals(route.getId()))
            .next()
            .block();
        assertThat(orderRoute).isNotNull();

        MockServerWebExchange exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/gateway/order/orders").build()
        );
        exchange.getResponse().getHeaders().add(HttpHeaders.CACHE_CONTROL, "no-store");

        executeRouteFilters(orderRoute.getFilters(), exchange, (ex) -> {
            ex.getResponse().getHeaders().add(HttpHeaders.CACHE_CONTROL, "no-cache, no-store, max-age=0, must-revalidate");
            ex.getResponse().setStatusCode(HttpStatus.OK);
            return Mono.empty();
        }).block();

        assertThat(exchange.getResponse().getHeaders().get(HttpHeaders.CACHE_CONTROL))
            .containsExactly("no-store");
    }

    @Test
    void defaultDedupeFilterRetainsUniqueAccessControlExposeHeadersAcrossGatewayAndDownstream() {
        Route adminRoute = routeLocator.getRoutes()
            .filter(route -> "shop-admin".equals(route.getId()))
            .next()
            .block();
        assertThat(adminRoute).isNotNull();

        MockServerWebExchange exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/gateway/admin/admin/products/export").build()
        );
        String gatewayExposed = "X-Request-Id, Content-Disposition, X-Export-Truncated, X-Export-Row-Count";
        String downstreamExposed = "Content-Disposition,X-Export-Row-Count,X-Export-Truncated,X-Export-Total,X-Export-Returned,X-Export-Limit";
        exchange.getResponse().getHeaders().add(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS, gatewayExposed);

        executeRouteFilters(adminRoute.getFilters(), exchange, (ex) -> {
            ex.getResponse().getHeaders().add(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS, downstreamExposed);
            ex.getResponse().getHeaders().add(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS, gatewayExposed);
            ex.getResponse().setStatusCode(HttpStatus.OK);
            return Mono.empty();
        }).block();

        assertThat(exchange.getResponse().getHeaders().get(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS))
            .containsExactly(gatewayExposed, downstreamExposed);
    }

    private static Mono<Void> executeRouteFilters(
        List<GatewayFilter> filters,
        ServerWebExchange exchange,
        GatewayFilterChain terminalChain
    ) {
        GatewayFilterChain chain = terminalChain;
        for (int i = filters.size() - 1; i >= 0; i--) {
            GatewayFilter filter = filters.get(i);
            GatewayFilterChain next = chain;
            chain = (ex) -> filter.filter(ex, next);
        }
        return chain.filter(exchange);
    }
}
