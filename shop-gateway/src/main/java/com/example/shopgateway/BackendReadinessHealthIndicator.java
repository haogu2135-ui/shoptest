package com.example.shopgateway;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.ReactiveHealthIndicator;
import org.springframework.cloud.client.discovery.ReactiveDiscoveryClient;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;

import java.time.Duration;

@Component
public class BackendReadinessHealthIndicator implements ReactiveHealthIndicator {

    private static final long DEFAULT_TIMEOUT_MS = 3000L;

    private final ObjectProvider<ReactiveDiscoveryClient> reactiveDiscoveryClients;
    private final boolean discoveryEnabled;
    private final String backendServiceId;
    private final Duration lookupTimeout;

    public BackendReadinessHealthIndicator(
        ObjectProvider<ReactiveDiscoveryClient> reactiveDiscoveryClients,
        @Value("${spring.cloud.nacos.discovery.enabled:false}") boolean discoveryEnabled,
        @Value("${shop.gateway.backend-service-id:shop-backend}") String backendServiceId,
        @Value("${shop.gateway.readiness.timeout-ms:" + DEFAULT_TIMEOUT_MS + "}") long lookupTimeoutMs
    ) {
        this.reactiveDiscoveryClients = reactiveDiscoveryClients;
        this.discoveryEnabled = discoveryEnabled;
        this.backendServiceId = backendServiceId == null || backendServiceId.isBlank()
            ? "shop-backend"
            : backendServiceId.trim();
        this.lookupTimeout = Duration.ofMillis(lookupTimeoutMs > 0 ? lookupTimeoutMs : DEFAULT_TIMEOUT_MS);
    }

    @Override
    public Mono<Health> health() {
        if (!discoveryEnabled) {
            return Mono.just(
                Health.up()
                    .withDetail("discoveryEnabled", false)
                    .withDetail("serviceId", backendServiceId)
                    .build()
            );
        }

        ReactiveDiscoveryClient discoveryClient = reactiveDiscoveryClients == null
            ? null
            : reactiveDiscoveryClients.orderedStream().findFirst().orElse(null);
        if (discoveryClient == null) {
            return Mono.just(
                Health.down()
                    .withDetail("discoveryEnabled", true)
                    .withDetail("serviceId", backendServiceId)
                    .withDetail("instanceCount", 0L)
                    .withDetail("reason", "ReactiveDiscoveryClient bean is unavailable")
                    .build()
            );
        }

        return Mono.defer(() -> discoveryClient.getInstances(backendServiceId).count())
            .timeout(lookupTimeout)
            .map((instanceCount) -> {
                if (instanceCount > 0L) {
                    return Health.up()
                        .withDetail("discoveryEnabled", true)
                        .withDetail("serviceId", backendServiceId)
                        .withDetail("instanceCount", instanceCount)
                        .build();
                }
                return Health.down()
                    .withDetail("discoveryEnabled", true)
                    .withDetail("serviceId", backendServiceId)
                    .withDetail("instanceCount", 0L)
                    .withDetail("reason", "No backend instances registered in discovery")
                    .build();
            })
            .onErrorResume((error) -> Mono.just(
                Health.down()
                    .withDetail("discoveryEnabled", true)
                    .withDetail("serviceId", backendServiceId)
                    .withDetail("instanceCount", 0L)
                    .withDetail("reason", sanitizeError(error))
                    .build()
            ));
    }

    private static String sanitizeError(Throwable error) {
        if (error == null) {
            return "Unknown discovery error";
        }
        String message = error.getMessage() == null ? "" : error.getMessage().replaceAll("[\\r\\n\\t]+", " ").trim();
        if (message.length() > 240) {
            message = message.substring(0, 240);
        }
        return error.getClass().getSimpleName() + (message.isBlank() ? "" : ": " + message);
    }
}
