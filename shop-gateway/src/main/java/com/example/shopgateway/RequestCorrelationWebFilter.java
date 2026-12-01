package com.example.shopgateway;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;
import reactor.util.context.Context;

import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestCorrelationWebFilter implements WebFilter {
    public static final String REQUEST_ID_HEADER = "X-Request-Id";
    public static final String CORRELATION_ID_HEADER = "X-Correlation-Id";
    public static final String REQUEST_ID_ATTRIBUTE = "requestId";
    public static final String REQUEST_ID_CONTEXT_KEY = REQUEST_ID_ATTRIBUTE;

    private static final int MAX_REQUEST_ID_LENGTH = 96;
    private static final Pattern SAFE_REQUEST_ID = Pattern.compile("[A-Za-z0-9._:-]{1," + MAX_REQUEST_ID_LENGTH + "}");

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
        String requestId = resolveRequestId(
            exchange.getRequest().getHeaders().getFirst(REQUEST_ID_HEADER),
            exchange.getRequest().getHeaders().getFirst(CORRELATION_ID_HEADER)
        );
        ServerHttpRequest request = exchange.getRequest().mutate()
            .headers((headers) -> headers.set(REQUEST_ID_HEADER, requestId))
            .build();
        ServerWebExchange correlatedExchange = exchange.mutate().request(request).build();
        correlatedExchange.getAttributes().put(REQUEST_ID_ATTRIBUTE, requestId);
        HttpHeaders responseHeaders = correlatedExchange.getResponse().getHeaders();
        responseHeaders.set(REQUEST_ID_HEADER, requestId);
        applyDefaultSecurityHeaders(responseHeaders, request);
        return chain.filter(correlatedExchange)
            .contextWrite(Context.of(REQUEST_ID_CONTEXT_KEY, requestId));
    }

    private void applyDefaultSecurityHeaders(HttpHeaders headers, ServerHttpRequest request) {
        headers.putIfAbsent("X-Content-Type-Options", List.of("nosniff"));
        headers.putIfAbsent("X-Frame-Options", List.of("DENY"));
        headers.putIfAbsent("Referrer-Policy", List.of("strict-origin-when-cross-origin"));
        headers.putIfAbsent("Permissions-Policy", List.of("camera=(), microphone=(), geolocation=(), payment=()"));
        headers.putIfAbsent("Content-Security-Policy", List.of("default-src 'none'; frame-ancestors 'none'; base-uri 'none'"));
        if (!isCacheablePublicRead(request)) {
            headers.putIfAbsent(HttpHeaders.CACHE_CONTROL, List.of("no-store"));
        }
    }

    static boolean isCacheablePublicRead(ServerHttpRequest request) {
        HttpMethod method = request.getMethod();
        if (method != HttpMethod.GET && method != HttpMethod.HEAD) {
            return false;
        }
        String path = request.getPath().pathWithinApplication().value();
        if (path == null || path.isBlank() || path.contains("..")) {
            return false;
        }
        if (matchesSegmentPrefix(path, "/products/personalized-recommendations")
            || matchesSegmentPrefix(path, "/gateway/catalog/products/personalized-recommendations")) {
            return false;
        }
        return matchesSegmentPrefix(path, "/uploads")
            || matchesSegmentPrefix(path, "/products")
            || matchesSegmentPrefix(path, "/gateway/catalog/products")
            || matchesSegmentPrefix(path, "/categories")
            || matchesSegmentPrefix(path, "/gateway/catalog/categories")
            || matchesSegmentPrefix(path, "/brands")
            || matchesSegmentPrefix(path, "/gateway/catalog/brands")
            || "/app/config".equals(path)
            || "/gateway/app/app/config".equals(path)
            || matchesSegmentPrefix(path, "/banners");
    }

    private static boolean matchesSegmentPrefix(String path, String prefix) {
        return path.equals(prefix) || path.startsWith(prefix + "/");
    }

    private String resolveRequestId(String requestId, String correlationId) {
        String normalizedRequestId = normalizeRequestId(requestId);
        if (normalizedRequestId != null) {
            return normalizedRequestId;
        }
        String normalizedCorrelationId = normalizeRequestId(correlationId);
        return normalizedCorrelationId != null ? normalizedCorrelationId : UUID.randomUUID().toString();
    }

    private String normalizeRequestId(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.trim();
        return SAFE_REQUEST_ID.matcher(trimmed).matches() ? trimmed : null;
    }
}
