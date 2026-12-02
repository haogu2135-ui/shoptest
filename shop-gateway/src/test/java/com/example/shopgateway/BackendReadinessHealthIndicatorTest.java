package com.example.shopgateway;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.Status;
import org.springframework.cloud.client.DefaultServiceInstance;
import org.springframework.cloud.client.ServiceInstance;
import org.springframework.cloud.client.discovery.ReactiveDiscoveryClient;
import reactor.core.publisher.Flux;

import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class BackendReadinessHealthIndicatorTest {

    @Test
    void reportsUpWithDiscoveryDisabledInStandaloneMode() {
        ReactiveDiscoveryClient client = mock(ReactiveDiscoveryClient.class);
        BackendReadinessHealthIndicator indicator = new BackendReadinessHealthIndicator(
            providerOf(client), false, "shop-backend", 3000L
        );

        Health health = indicator.health().block();
        assertThat(health).isNotNull();
        assertThat(health.getStatus()).isEqualTo(Status.UP);
        assertThat(health.getDetails())
            .containsEntry("discoveryEnabled", false)
            .containsEntry("serviceId", "shop-backend");
        verifyNoInteractions(client);
    }

    @Test
    void reportsUpWhenBackendInstancesAreRegisteredInDiscovery() {
        ReactiveDiscoveryClient client = mock(ReactiveDiscoveryClient.class);
        ServiceInstance inst1 = new DefaultServiceInstance("b1", "shop-backend", "10.0.0.1", 8081, false);
        ServiceInstance inst2 = new DefaultServiceInstance("b2", "shop-backend", "10.0.0.2", 8081, false);
        when(client.getInstances("shop-backend")).thenReturn(Flux.just(inst1, inst2));

        BackendReadinessHealthIndicator indicator = new BackendReadinessHealthIndicator(
            providerOf(client), true, "shop-backend", 3000L
        );

        Health health = indicator.health().block();
        assertThat(health).isNotNull();
        assertThat(health.getStatus()).isEqualTo(Status.UP);
        assertThat(health.getDetails())
            .containsEntry("discoveryEnabled", true)
            .containsEntry("serviceId", "shop-backend")
            .containsEntry("instanceCount", 2L);
    }

    @Test
    void reportsDownWhenZeroBackendInstancesAreRegistered() {
        ReactiveDiscoveryClient client = mock(ReactiveDiscoveryClient.class);
        when(client.getInstances("shop-backend")).thenReturn(Flux.empty());

        BackendReadinessHealthIndicator indicator = new BackendReadinessHealthIndicator(
            providerOf(client), true, "shop-backend", 3000L
        );

        Health health = indicator.health().block();
        assertThat(health).isNotNull();
        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails())
            .containsEntry("discoveryEnabled", true)
            .containsEntry("serviceId", "shop-backend")
            .containsEntry("instanceCount", 0L);
        assertThat(String.valueOf(health.getDetails().get("reason"))).contains("No backend instances");
    }

    @Test
    void reportsDownWhenDiscoveryClientBeanIsMissing() {
        BackendReadinessHealthIndicator indicator = new BackendReadinessHealthIndicator(
            providerOf(null), true, "shop-backend", 3000L
        );

        Health health = indicator.health().block();
        assertThat(health).isNotNull();
        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails())
            .containsEntry("discoveryEnabled", true)
            .containsEntry("instanceCount", 0L);
        assertThat(String.valueOf(health.getDetails().get("reason"))).contains("ReactiveDiscoveryClient");
    }

    @Test
    void reportsDownWhenDiscoveryLookupErrors() {
        ReactiveDiscoveryClient client = mock(ReactiveDiscoveryClient.class);
        when(client.getInstances("shop-backend")).thenReturn(Flux.error(new RuntimeException("nacos unreachable")));

        BackendReadinessHealthIndicator indicator = new BackendReadinessHealthIndicator(
            providerOf(client), true, "shop-backend", 3000L
        );

        Health health = indicator.health().block();
        assertThat(health).isNotNull();
        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails())
            .containsEntry("discoveryEnabled", true)
            .containsEntry("instanceCount", 0L);
        assertThat(String.valueOf(health.getDetails().get("reason")))
            .contains("RuntimeException")
            .contains("nacos unreachable");
    }

    @Test
    void reportsDownWhenDiscoveryLookupTimesOut() {
        ReactiveDiscoveryClient client = mock(ReactiveDiscoveryClient.class);
        when(client.getInstances("shop-backend")).thenReturn(Flux.never());

        BackendReadinessHealthIndicator indicator = new BackendReadinessHealthIndicator(
            providerOf(client), true, "shop-backend", 50L
        );

        Health health = indicator.health().block();
        assertThat(health).isNotNull();
        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(String.valueOf(health.getDetails().get("reason"))).contains("TimeoutException");
    }

    @SuppressWarnings("unchecked")
    private static ObjectProvider<ReactiveDiscoveryClient> providerOf(ReactiveDiscoveryClient client) {
        ObjectProvider<ReactiveDiscoveryClient> provider = mock(ObjectProvider.class);
        when(provider.orderedStream()).thenAnswer((invocation) -> client == null ? Stream.empty() : Stream.of(client));
        return provider;
    }
}
