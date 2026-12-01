package com.example.shopgateway;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

class RequestCorrelationWebFilterTest {

    private final RequestCorrelationWebFilter filter = new RequestCorrelationWebFilter();

    @AfterEach
    void tearDown() {
        MDC.clear();
    }

    @Test
    void reusesSafeRequestIdAndPropagatesViaHeadersAttributesAndReactorContextWithoutThreadLocalMdcLeak() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/gateway/status")
                .header(RequestCorrelationWebFilter.REQUEST_ID_HEADER, "web-req:123")
        );
        AtomicReference<String> downstreamHeader = new AtomicReference<>();
        AtomicReference<String> downstreamAttribute = new AtomicReference<>();
        AtomicReference<String> reactorContextRequestId = new AtomicReference<>();
        AtomicReference<String> asyncWorkerContextRequestId = new AtomicReference<>();
        AtomicReference<String> downstreamThreadLocalMdc = new AtomicReference<>();

        Mono<Void> pipeline = filter.filter(exchange, (filteredExchange) -> {
            downstreamHeader.set(filteredExchange.getRequest().getHeaders().getFirst(RequestCorrelationWebFilter.REQUEST_ID_HEADER));
            Object requestIdAttribute = filteredExchange.getAttribute(RequestCorrelationWebFilter.REQUEST_ID_ATTRIBUTE);
            downstreamAttribute.set(String.valueOf(requestIdAttribute));
            downstreamThreadLocalMdc.set(MDC.get(RequestCorrelationWebFilter.REQUEST_ID_ATTRIBUTE));
            return Mono.deferContextual((ctx) -> {
                reactorContextRequestId.set(ctx.getOrDefault(RequestCorrelationWebFilter.REQUEST_ID_CONTEXT_KEY, null));
                return Mono.just("hop")
                    .publishOn(Schedulers.boundedElastic())
                    .flatMap((ignored) -> Mono.deferContextual((asyncCtx) -> {
                        asyncWorkerContextRequestId.set(
                            asyncCtx.getOrDefault(RequestCorrelationWebFilter.REQUEST_ID_CONTEXT_KEY, null)
                        );
                        return Mono.empty();
                    }));
            });
        });

        // Calling filter() on a Netty event-loop thread must NOT leave ThreadLocal MDC populated before/after subscription.
        assertThat(MDC.get(RequestCorrelationWebFilter.REQUEST_ID_ATTRIBUTE)).isNull();

        pipeline.block();

        assertThat(exchange.getResponse().getHeaders().getFirst(RequestCorrelationWebFilter.REQUEST_ID_HEADER))
            .isEqualTo("web-req:123");
        assertThat(downstreamHeader.get()).isEqualTo("web-req:123");
        assertThat(downstreamAttribute.get()).isEqualTo("web-req:123");
        assertThat(reactorContextRequestId.get()).isEqualTo("web-req:123");
        assertThat(asyncWorkerContextRequestId.get()).isEqualTo("web-req:123");
        assertThat(downstreamThreadLocalMdc.get()).isNull();
        assertThat(MDC.get(RequestCorrelationWebFilter.REQUEST_ID_ATTRIBUTE)).isNull();
    }

    @Test
    void fallsBackToCorrelationIdWhenRequestIdIsUnsafe() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/gateway/status")
                .header(RequestCorrelationWebFilter.REQUEST_ID_HEADER, "bad request id")
                .header(RequestCorrelationWebFilter.CORRELATION_ID_HEADER, "gateway.456")
        );
        AtomicReference<String> downstreamHeader = new AtomicReference<>();

        filter.filter(exchange, (filteredExchange) -> {
            downstreamHeader.set(filteredExchange.getRequest().getHeaders().getFirst(RequestCorrelationWebFilter.REQUEST_ID_HEADER));
            return Mono.empty();
        }).block();

        assertThat(exchange.getResponse().getHeaders().getFirst(RequestCorrelationWebFilter.REQUEST_ID_HEADER))
            .isEqualTo("gateway.456");
        assertThat(downstreamHeader.get()).isEqualTo("gateway.456");
    }

    @Test
    void generatesSafeRequestIdWhenNoSafeHeaderExists() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/gateway/status")
                .header(RequestCorrelationWebFilter.CORRELATION_ID_HEADER, "bad correlation id")
        );
        AtomicReference<String> downstreamHeader = new AtomicReference<>();

        filter.filter(exchange, (filteredExchange) -> {
            downstreamHeader.set(filteredExchange.getRequest().getHeaders().getFirst(RequestCorrelationWebFilter.REQUEST_ID_HEADER));
            return Mono.empty();
        }).block();

        String requestId = exchange.getResponse().getHeaders().getFirst(RequestCorrelationWebFilter.REQUEST_ID_HEADER);
        assertThat(requestId).matches("[A-Za-z0-9._:-]{1,96}");
        assertThat(downstreamHeader.get()).isEqualTo(requestId);
        assertThat(exchange.getResponse().getHeaders().getFirst("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(exchange.getResponse().getHeaders().getFirst("X-Frame-Options")).isEqualTo("DENY");
        assertThat(exchange.getResponse().getHeaders().getFirst("Referrer-Policy")).isEqualTo("strict-origin-when-cross-origin");
        assertThat(exchange.getResponse().getHeaders().getFirst("Permissions-Policy"))
            .isEqualTo("camera=(), microphone=(), geolocation=(), payment=()");
        assertThat(exchange.getResponse().getHeaders().getFirst("Content-Security-Policy"))
            .isEqualTo("default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
        assertThat(exchange.getResponse().getHeaders().getFirst(HttpHeaders.CACHE_CONTROL)).isEqualTo("no-store");
    }

    @Test
    void preservesExistingResponseSecurityHeadersWithoutOverwriting() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/gateway/status")
        );
        exchange.getResponse().getHeaders().set("X-Frame-Options", "SAMEORIGIN");
        exchange.getResponse().getHeaders().set(HttpHeaders.CACHE_CONTROL, "public, max-age=60");
        exchange.getResponse().getHeaders().set("Content-Security-Policy", "default-src 'self'");

        filter.filter(exchange, (filteredExchange) -> Mono.empty()).block();

        assertThat(exchange.getResponse().getHeaders().getFirst("X-Frame-Options")).isEqualTo("SAMEORIGIN");
        assertThat(exchange.getResponse().getHeaders().getFirst(HttpHeaders.CACHE_CONTROL)).isEqualTo("public, max-age=60");
        assertThat(exchange.getResponse().getHeaders().getFirst("Content-Security-Policy")).isEqualTo("default-src 'self'");
        assertThat(exchange.getResponse().getHeaders().getFirst("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(exchange.getResponse().getHeaders().getFirst("Permissions-Policy"))
            .isEqualTo("camera=(), microphone=(), geolocation=(), payment=()");
    }

    @Test
    void omitsDefaultNoStoreOnCacheablePublicGetAndHeadRoutes() {
        List<MockServerHttpRequest> cacheableRequests = List.of(
            MockServerHttpRequest.get("/uploads/pet-gallery/pic.png").build(),
            MockServerHttpRequest.head("/uploads/pet-gallery/pic.png").build(),
            MockServerHttpRequest.get("/products").build(),
            MockServerHttpRequest.get("/products/123").build(),
            MockServerHttpRequest.get("/gateway/catalog/products/123").build(),
            MockServerHttpRequest.get("/categories").build(),
            MockServerHttpRequest.get("/categories/5").build(),
            MockServerHttpRequest.get("/gateway/catalog/categories").build(),
            MockServerHttpRequest.get("/brands").build(),
            MockServerHttpRequest.get("/brands/9").build(),
            MockServerHttpRequest.get("/gateway/catalog/brands").build(),
            MockServerHttpRequest.get("/app/config").build(),
            MockServerHttpRequest.get("/gateway/app/app/config").build(),
            MockServerHttpRequest.get("/banners").build(),
            MockServerHttpRequest.get("/banners/hero").build()
        );

        for (MockServerHttpRequest request : cacheableRequests) {
            MockServerWebExchange exchange = MockServerWebExchange.from(request);
            filter.filter(exchange, (filteredExchange) -> Mono.empty()).block();

            assertThat(exchange.getResponse().getHeaders().getFirst(HttpHeaders.CACHE_CONTROL))
                .as("Expected gateway NOT to stamp no-store on %s %s", request.getMethod(), request.getPath())
                .isNull();
            assertThat(exchange.getResponse().getHeaders().getFirst("X-Content-Type-Options"))
                .isEqualTo("nosniff");
            assertThat(exchange.getResponse().getHeaders().getFirst(RequestCorrelationWebFilter.REQUEST_ID_HEADER))
                .isNotBlank();
        }
    }

    @Test
    void enforcesNoStoreOnPrivateAuthMutatingAndSensitiveEndpoints() {
        List<MockServerHttpRequest> sensitiveRequests = List.of(
            MockServerHttpRequest.post("/products").build(),
            MockServerHttpRequest.put("/products/123").build(),
            MockServerHttpRequest.delete("/categories/5").build(),
            MockServerHttpRequest.post("/brands").build(),
            MockServerHttpRequest.post("/uploads/file").build(),
            MockServerHttpRequest.get("/products/personalized-recommendations").build(),
            MockServerHttpRequest.get("/gateway/catalog/products/personalized-recommendations").build(),
            MockServerHttpRequest.get("/products/../admin/orders").build(),
            MockServerHttpRequest.get("/auth/me").build(),
            MockServerHttpRequest.get("/users/me").build(),
            MockServerHttpRequest.get("/admin/orders").build(),
            MockServerHttpRequest.get("/orders/123").build(),
            MockServerHttpRequest.get("/payments/123").build(),
            MockServerHttpRequest.get("/cart").build(),
            MockServerHttpRequest.get("/loyalty/me").build(),
            MockServerHttpRequest.post("/loyalty/me/redeem").build(),
            MockServerHttpRequest.get("/gateway/customer/loyalty/me").build(),
            MockServerHttpRequest.get("/stock-alerts/me").build(),
            MockServerHttpRequest.post("/stock-alerts/me").build(),
            MockServerHttpRequest.get("/gateway/customer/stock-alerts/me").build()
        );

        for (MockServerHttpRequest request : sensitiveRequests) {
            MockServerWebExchange exchange = MockServerWebExchange.from(request);
            filter.filter(exchange, (filteredExchange) -> Mono.empty()).block();

            assertThat(exchange.getResponse().getHeaders().getFirst(HttpHeaders.CACHE_CONTROL))
                .as("Expected Cache-Control: no-store on %s %s", request.getMethod(), request.getPath())
                .isEqualTo("no-store");
        }
    }
}
