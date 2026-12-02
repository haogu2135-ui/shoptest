package com.example.shopgateway;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.reactive.AutoConfigureWebTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.client.DefaultServiceInstance;
import org.springframework.cloud.client.ServiceInstance;
import org.springframework.cloud.client.discovery.ReactiveDiscoveryClient;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.reactive.server.WebTestClient;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureWebTestClient
@TestPropertySource(properties = {
    "spring.cloud.nacos.discovery.enabled=false",
    "spring.cloud.gateway.discovery.locator.enabled=false",
    "shop.gateway.diagnostics.token=test-internal-diag-token-123"
})
class GatewayDiagnosticsControllerTest {

    @Autowired
    private WebTestClient webTestClient;

    @Test
    void unauthenticatedGatewayStatusRedactsInternalDiagnostics() {
        webTestClient.get()
            .uri("/gateway/status")
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.applicationName").isEqualTo("shop-gateway")
            .jsonPath("$.status").isEqualTo("DEGRADED")
            .jsonPath("$.healthy").isEqualTo(false)
            .jsonPath("$.readiness.ready").isEqualTo(false)
            .jsonPath("$.readiness.httpStatus").isEqualTo(503)
            .jsonPath("$.nacos").doesNotExist()
            .jsonPath("$.backendService").doesNotExist()
            .jsonPath("$.routes").doesNotExist()
            .jsonPath("$.diagnostics").doesNotExist()
            .jsonPath("$.serverPort").doesNotExist()
            .jsonPath("$.profiles").doesNotExist();
    }

    @Test
    void rejectsWrongDiagnosticsTokenAndStillRedactsDetails() {
        webTestClient.get()
            .uri("/gateway/status")
            .header(GatewayDiagnosticsController.DIAGNOSTICS_TOKEN_HEADER, "wrong-token")
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.status").isEqualTo("DEGRADED")
            .jsonPath("$.nacos").doesNotExist()
            .jsonPath("$.backendService").doesNotExist()
            .jsonPath("$.routes").doesNotExist();
    }

    @Test
    void exposesFullGatewayStatusWhenAuthorizedWithDiagnosticsToken() {
        webTestClient.get()
            .uri("/gateway/status")
            .header(GatewayDiagnosticsController.DIAGNOSTICS_TOKEN_HEADER, "test-internal-diag-token-123")
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.applicationName").isEqualTo("shop-gateway")
            .jsonPath("$.status").isEqualTo("DEGRADED")
            .jsonPath("$.healthy").isEqualTo(false)
            .jsonPath("$.nacos.discoveryEnabled").isEqualTo(false)
            .jsonPath("$.nacos.expectedBackendServiceId").isEqualTo("shop-backend")
            .jsonPath("$.backendService.serviceId").isEqualTo("shop-backend")
            .jsonPath("$.backendService.discoveryCheckEnabled").isEqualTo(false)
            .jsonPath("$.backendService.visible").isEqualTo(false)
            .jsonPath("$.backendService.instanceCount").isEqualTo(0)
            .jsonPath("$.routeCount").isEqualTo(14)
            .jsonPath("$.requiredRouteIds.length()").isEqualTo(14)
            .jsonPath("$.requiredRouteIds[?(@ == 'shop-direct-api')]").exists()
            .jsonPath("$.missingRequiredRouteIds.length()").isEqualTo(0)
            .jsonPath("$.routes[?(@.id == 'shop-direct-api')].uri").isEqualTo("lb://shop-backend")
            .jsonPath("$.routes[?(@.id == 'shop-admin')].uri").isEqualTo("lb://shop-backend")
            .jsonPath("$.routes[?(@.id == 'shop-support-websocket')].uri").isEqualTo("lb:ws://shop-backend")
            .jsonPath("$.readiness.ready").isEqualTo(false)
            .jsonPath("$.readiness.httpStatus").isEqualTo(503)
            .jsonPath("$.readiness.requiresRoutes[?(@ == 'shop-direct-api')]").exists()
            .jsonPath("$.diagnostics.gatewayReadinessEndpoint").isEqualTo("/gateway/status/readiness")
            .jsonPath("$.diagnostics.backendRegistryViaGateway").isEqualTo("/gateway/admin/admin/registry")
            .jsonPath("$.diagnostics.backendRegistryReadinessViaGateway").isEqualTo("/gateway/admin/admin/registry/readiness")
            .jsonPath("$.diagnostics.gatewayRoutesEndpoint").isEqualTo("/actuator/gateway/routes");
    }

    @Test
    void readinessUsesHttpStatusForDeploymentChecksAndRedactsByDefault() {
        webTestClient.get()
            .uri("/gateway/status/readiness")
            .exchange()
            .expectStatus().is5xxServerError()
            .expectBody()
            .jsonPath("$.status").isEqualTo("DEGRADED")
            .jsonPath("$.healthy").isEqualTo(false)
            .jsonPath("$.readiness.ready").isEqualTo(false)
            .jsonPath("$.readiness.httpStatus").isEqualTo(503)
            .jsonPath("$.nacos").doesNotExist()
            .jsonPath("$.backendService").doesNotExist()
            .jsonPath("$.routes").doesNotExist();
    }

    @Test
    void actuatorGatewayRoutesIsNotExposedByDefaultWhileHealthRemainsAvailable() {
        webTestClient.get()
            .uri("/actuator/gateway/routes")
            .exchange()
            .expectStatus().isNotFound();

        webTestClient.get()
            .uri("/actuator/health")
            .exchange()
            .expectStatus().isOk()
            .expectHeader().valueEquals("X-Content-Type-Options", "nosniff")
            .expectHeader().valueEquals("X-Frame-Options", "DENY")
            .expectHeader().valueEquals("Referrer-Policy", "strict-origin-when-cross-origin")
            .expectHeader().valueEquals("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
            .expectHeader().valueEquals("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
            .expectHeader().valueEquals("Cache-Control", "no-store");

        webTestClient.get()
            .uri("/actuator/health/readiness")
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.status").isEqualTo("UP");

        webTestClient.get()
            .uri("/actuator/health/liveness")
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.status").isEqualTo("UP");
    }

    @Test
    @SuppressWarnings("unchecked")
    void reactiveDiscoveryReportsUpLazilyWithoutBlockingWhenBackendAndRequiredRoutesExist() {
        AtomicBoolean servicesSubscribed = new AtomicBoolean(false);
        AtomicBoolean instancesSubscribed = new AtomicBoolean(false);
        ReactiveDiscoveryClient reactiveClient = mock(ReactiveDiscoveryClient.class);
        ServiceInstance backendInstance = new DefaultServiceInstance("b1", "shop-backend", "10.0.0.10", 8081, false);
        when(reactiveClient.getServices()).thenReturn(
            Flux.just("shop-backend", "shop-gateway")
                .delayElements(Duration.ofMillis(10))
                .doOnSubscribe((s) -> servicesSubscribed.set(true))
        );
        when(reactiveClient.getInstances("shop-backend")).thenReturn(
            Flux.just(backendInstance)
                .delayElements(Duration.ofMillis(10))
                .doOnSubscribe((s) -> instancesSubscribed.set(true))
        );

        GatewayDiagnosticsController controller = buildController(
            allRequiredRoutes(true),
            reactiveClient,
            true,
            3000L
        );

        Mono<ResponseEntity<Map<String, Object>>> readinessMono = controller.getGatewayReadiness(authorizedRequest());
        assertThat(servicesSubscribed.get()).isFalse();
        assertThat(instancesSubscribed.get()).isFalse();

        ResponseEntity<Map<String, Object>> response = readinessMono.block(Duration.ofSeconds(2));
        assertThat(servicesSubscribed.get()).isTrue();
        assertThat(instancesSubscribed.get()).isTrue();
        assertThat(response).isNotNull();
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);

        Map<String, Object> body = response.getBody();
        assertThat(body).isNotNull();
        assertThat(body.get("status")).isEqualTo("UP");
        assertThat(body.get("healthy")).isEqualTo(true);
        assertThat((List<String>) body.get("requiredRouteIds")).contains("shop-direct-api");
        assertThat((List<String>) body.get("missingRequiredRouteIds")).isEmpty();
        assertThat((List<String>) body.get("errors")).isEmpty();
        assertThat((List<String>) body.get("warnings")).isEmpty();

        Map<String, Object> backendService = (Map<String, Object>) body.get("backendService");
        assertThat(backendService)
            .containsEntry("serviceId", "shop-backend")
            .containsEntry("discoveryCheckEnabled", true)
            .containsEntry("visible", true)
            .containsEntry("instanceCount", 1);
        assertThat((List<String>) backendService.get("knownServices"))
            .containsExactly("shop-backend", "shop-gateway");
    }

    @Test
    @SuppressWarnings("unchecked")
    void missingShopDirectApiRouteMarksGatewayDegradedAndReturns503Readiness() {
        ReactiveDiscoveryClient reactiveClient = mock(ReactiveDiscoveryClient.class);
        ServiceInstance backendInstance = new DefaultServiceInstance("b1", "shop-backend", "10.0.0.10", 8081, false);
        when(reactiveClient.getServices()).thenReturn(Flux.just("shop-backend"));
        when(reactiveClient.getInstances("shop-backend")).thenReturn(Flux.just(backendInstance));

        GatewayDiagnosticsController controller = buildController(
            allRequiredRoutes(false),
            reactiveClient,
            true,
            3000L
        );

        ResponseEntity<Map<String, Object>> response = controller
            .getGatewayReadiness(authorizedRequest())
            .block(Duration.ofSeconds(2));

        assertThat(response).isNotNull();
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        Map<String, Object> body = response.getBody();
        assertThat(body).isNotNull();
        assertThat(body.get("status")).isEqualTo("DEGRADED");
        assertThat(body.get("healthy")).isEqualTo(false);
        assertThat((List<String>) body.get("missingRequiredRouteIds")).containsExactly("shop-direct-api");
        assertThat((List<String>) body.get("warnings"))
            .anyMatch((warning) -> warning.contains("shop-direct-api"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void reactiveDiscoveryTimeoutDegradesGracefullyWithoutHanging() {
        ReactiveDiscoveryClient reactiveClient = mock(ReactiveDiscoveryClient.class);
        when(reactiveClient.getServices()).thenReturn(Flux.never());
        when(reactiveClient.getInstances("shop-backend")).thenReturn(Flux.never());

        GatewayDiagnosticsController controller = buildController(
            allRequiredRoutes(true),
            reactiveClient,
            true,
            50L
        );

        Map<String, Object> body = controller
            .getGatewayStatus(authorizedRequest())
            .block(Duration.ofSeconds(2));

        assertThat(body).isNotNull();
        assertThat(body.get("status")).isEqualTo("DEGRADED");
        assertThat(body.get("healthy")).isEqualTo(false);
        assertThat((List<String>) body.get("errors"))
            .hasSize(2)
            .allMatch((error) -> error.contains("TimeoutException"));
        Map<String, Object> backendService = (Map<String, Object>) body.get("backendService");
        assertThat(backendService)
            .containsEntry("visible", false)
            .containsEntry("instanceCount", 0);
    }

    @Test
    @SuppressWarnings("unchecked")
    void reactiveDiscoveryErrorAndMissingBeanFallbackGracefully() {
        ReactiveDiscoveryClient failingClient = mock(ReactiveDiscoveryClient.class);
        when(failingClient.getServices()).thenReturn(Flux.error(new RuntimeException("nacos down")));
        when(failingClient.getInstances("shop-backend")).thenReturn(Flux.error(new IllegalStateException("lookup failed")));

        GatewayDiagnosticsController failingController = buildController(
            allRequiredRoutes(true),
            failingClient,
            true,
            3000L
        );

        Map<String, Object> errorBody = failingController
            .getGatewayStatus(authorizedRequest())
            .block(Duration.ofSeconds(2));
        assertThat(errorBody).isNotNull();
        assertThat(errorBody.get("status")).isEqualTo("DEGRADED");
        assertThat((List<String>) errorBody.get("errors"))
            .anyMatch((err) -> err.contains("RuntimeException: nacos down"))
            .anyMatch((err) -> err.contains("IllegalStateException: lookup failed"));

        GatewayDiagnosticsController missingBeanController = buildController(
            allRequiredRoutes(true),
            null,
            true,
            3000L
        );
        Map<String, Object> missingBeanBody = missingBeanController
            .getGatewayStatus(authorizedRequest())
            .block(Duration.ofSeconds(2));
        assertThat(missingBeanBody).isNotNull();
        assertThat(missingBeanBody.get("status")).isEqualTo("DEGRADED");
        assertThat((List<String>) missingBeanBody.get("errors"))
            .containsExactly("ReactiveDiscoveryClient bean is unavailable");
    }

    @Test
    @SuppressWarnings("unchecked")
    void standaloneDiscoveryDisabledSkipsReactiveDiscoveryClient() {
        ReactiveDiscoveryClient reactiveClient = mock(ReactiveDiscoveryClient.class);
        GatewayDiagnosticsController controller = buildController(
            allRequiredRoutes(true),
            reactiveClient,
            false,
            3000L
        );

        Map<String, Object> body = controller
            .getGatewayStatus(authorizedRequest())
            .block(Duration.ofSeconds(2));
        assertThat(body).isNotNull();
        assertThat(body.get("status")).isEqualTo("DEGRADED");
        Map<String, Object> backendService = (Map<String, Object>) body.get("backendService");
        assertThat(backendService)
            .containsEntry("discoveryCheckEnabled", false)
            .containsEntry("visible", false)
            .containsEntry("instanceCount", 0);
        verifyNoInteractions(reactiveClient);
    }

    private static GatewayDiagnosticsController buildController(
        List<Route> routes,
        ReactiveDiscoveryClient reactiveDiscoveryClient,
        boolean discoveryEnabled,
        long timeoutMs
    ) {
        RouteLocator routeLocator = () -> Flux.fromIterable(routes);
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("test");
        GatewayDiagnosticsController controller = new GatewayDiagnosticsController(
            routeLocator,
            environment,
            providerOf(reactiveDiscoveryClient)
        );
        ReflectionTestUtils.setField(controller, "discoveryEnabled", discoveryEnabled);
        ReflectionTestUtils.setField(controller, "backendServiceId", "shop-backend");
        ReflectionTestUtils.setField(controller, "diagnosticsToken", "unit-diag-token");
        ReflectionTestUtils.setField(controller, "discoveryTimeoutMs", timeoutMs);
        return controller;
    }

    private static MockServerHttpRequest authorizedRequest() {
        return MockServerHttpRequest.get("/gateway/status")
            .header(GatewayDiagnosticsController.DIAGNOSTICS_TOKEN_HEADER, "unit-diag-token")
            .build();
    }

    private static List<Route> allRequiredRoutes(boolean includeDirectApi) {
        return GatewayDiagnosticsController.REQUIRED_ROUTE_IDS.stream()
            .filter((routeId) -> includeDirectApi || !"shop-direct-api".equals(routeId))
            .map((routeId) -> Route.async()
                .id(routeId)
                .uri("shop-support-websocket".equals(routeId) ? "lb:ws://shop-backend" : "lb://shop-backend")
                .predicate((exchange) -> true)
                .build())
            .collect(Collectors.toList());
    }

    @SuppressWarnings("unchecked")
    private static ObjectProvider<ReactiveDiscoveryClient> providerOf(ReactiveDiscoveryClient client) {
        ObjectProvider<ReactiveDiscoveryClient> provider = mock(ObjectProvider.class);
        when(provider.orderedStream()).thenAnswer((invocation) -> client == null ? Stream.empty() : Stream.of(client));
        return provider;
    }
}
