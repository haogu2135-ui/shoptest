package com.example.shopgateway;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cloud.client.ServiceInstance;
import org.springframework.cloud.client.discovery.ReactiveDiscoveryClient;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/gateway/status")
public class GatewayDiagnosticsController {

    public static final String DIAGNOSTICS_TOKEN_HEADER = "X-Gateway-Diagnostics-Token";

    private static final long DEFAULT_DISCOVERY_TIMEOUT_MS = 3000L;

    static final Set<String> REQUIRED_ROUTE_IDS = Collections.unmodifiableSet(new LinkedHashSet<>(List.of(
        "shop-direct-api",
        "shop-app",
        "shop-identity",
        "shop-catalog",
        "shop-customer",
        "shop-commerce",
        "shop-order",
        "shop-payment",
        "shop-support",
        "shop-notification",
        "shop-logistics",
        "shop-admin",
        "shop-uploads",
        "shop-support-websocket"
    )));

    private final RouteLocator routeLocator;
    private final Environment environment;
    private final ObjectProvider<ReactiveDiscoveryClient> reactiveDiscoveryClients;

    @Value("${spring.application.name:shop-gateway}")
    private String applicationName = "shop-gateway";

    @Value("${server.port:8080}")
    private String serverPort = "8080";

    @Value("${spring.cloud.nacos.discovery.enabled:false}")
    private boolean discoveryEnabled = false;

    @Value("${spring.cloud.nacos.discovery.server-addr:}")
    private String nacosServerAddr = "";

    @Value("${spring.cloud.nacos.discovery.namespace:}")
    private String namespace = "";

    @Value("${spring.cloud.nacos.discovery.group:DEFAULT_GROUP}")
    private String group = "DEFAULT_GROUP";

    @Value("${spring.cloud.gateway.httpclient.connect-timeout:}")
    private String connectTimeout = "";

    @Value("${spring.cloud.gateway.httpclient.response-timeout:}")
    private String responseTimeout = "";

    @Value("${shop.gateway.backend-service-id:shop-backend}")
    private String backendServiceId = "shop-backend";

    @Value("${shop.gateway.diagnostics.token:}")
    private String diagnosticsToken = "";

    @Value("${shop.gateway.diagnostics.expose-details:false}")
    private boolean exposeDetails = false;

    @Value("${shop.gateway.diagnostics.discovery-timeout-ms:${shop.gateway.readiness.timeout-ms:" + DEFAULT_DISCOVERY_TIMEOUT_MS + "}}")
    private long discoveryTimeoutMs = DEFAULT_DISCOVERY_TIMEOUT_MS;

    @Autowired
    public GatewayDiagnosticsController(
        RouteLocator routeLocator,
        Environment environment,
        ObjectProvider<ReactiveDiscoveryClient> reactiveDiscoveryClients
    ) {
        this.routeLocator = routeLocator;
        this.environment = environment;
        this.reactiveDiscoveryClients = reactiveDiscoveryClients;
    }

    @GetMapping
    public Mono<Map<String, Object>> getGatewayStatus(ServerHttpRequest request) {
        boolean authorized = isDiagnosticsAuthorized(request);
        Mono<RoutesResult> routesMono = Mono.defer(() -> {
                Flux<Route> routes = routeLocator.getRoutes();
                return routes == null ? Mono.just(Collections.<Route>emptyList()) : routes.collectList();
            })
            .map((routes) -> new RoutesResult(routes, null))
            .onErrorResume((error) -> Mono.just(new RoutesResult(Collections.emptyList(), error)));

        return Mono.zip(routesMono, fetchDiscoverySnapshot())
            .map((tuple) -> buildPayload(tuple.getT1().routes, tuple.getT1().error, tuple.getT2(), authorized));
    }

    @GetMapping("/readiness")
    public Mono<ResponseEntity<Map<String, Object>>> getGatewayReadiness(ServerHttpRequest request) {
        return getGatewayStatus(request)
            .map((payload) -> {
                boolean ready = Boolean.TRUE.equals(payload.get("healthy"));
                return ResponseEntity
                    .status(ready ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE)
                    .body(payload);
            });
    }

    private Map<String, Object> buildPayload(
        List<Route> routes,
        Throwable routeError,
        DiscoverySnapshot discoverySnapshot,
        boolean includeDetails
    ) {
        List<String> errors = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        if (routeError != null) {
            errors.add("Failed to read gateway routes: " + sanitizeError(routeError));
        }
        if (!discoveryEnabled) {
            warnings.add("Nacos discovery is disabled; lb:// routes cannot resolve registered services");
        }

        Set<String> routeIds = routes.stream()
            .map(Route::getId)
            .collect(Collectors.toCollection(LinkedHashSet::new));
        List<String> missingRequiredRouteIds = REQUIRED_ROUTE_IDS.stream()
            .filter((routeId) -> !routeIds.contains(routeId))
            .collect(Collectors.toList());
        if (!missingRequiredRouteIds.isEmpty()) {
            warnings.add("Missing required gateway routes: " + String.join(", ", missingRequiredRouteIds));
        }

        errors.addAll(discoverySnapshot.errors);
        warnings.addAll(discoverySnapshot.warnings);

        String status = resolveStatus(errors, missingRequiredRouteIds, discoverySnapshot.backendMissing);
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("applicationName", applicationName);
        response.put("status", status);
        response.put("healthy", "UP".equals(status));
        if (!includeDetails) {
            response.put("readiness", publicReadinessPayload(status));
            return response;
        }
        response.put("serverPort", serverPort);
        response.put("profiles", List.of(environment.getActiveProfiles()));
        response.put("nacos", nacosPayload());
        response.put("httpClient", httpClientPayload());
        response.put("backendService", discoverySnapshot.payload);
        response.put("routeCount", routes.size());
        response.put("requiredRouteIds", new ArrayList<>(REQUIRED_ROUTE_IDS));
        response.put("missingRequiredRouteIds", missingRequiredRouteIds);
        response.put("routes", routes.stream().map(this::toRoutePayload).collect(Collectors.toList()));
        response.put("warnings", warnings);
        response.put("errors", errors);
        response.put("readiness", readinessPayload(status));
        response.put("diagnostics", diagnosticsPayload());
        return response;
    }

    private boolean isDiagnosticsAuthorized(ServerHttpRequest request) {
        if (exposeDetails) {
            return true;
        }
        String expected = diagnosticsToken == null ? "" : diagnosticsToken.trim();
        if (expected.isEmpty() || request == null) {
            return false;
        }
        String provided = request.getHeaders().getFirst(DIAGNOSTICS_TOKEN_HEADER);
        if (provided == null || provided.trim().isEmpty()) {
            return false;
        }
        return MessageDigest.isEqual(
            expected.getBytes(StandardCharsets.UTF_8),
            provided.trim().getBytes(StandardCharsets.UTF_8)
        );
    }

    private Map<String, Object> publicReadinessPayload(String status) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("ready", "UP".equals(status));
        payload.put("status", status);
        payload.put("httpStatus", "UP".equals(status) ? HttpStatus.OK.value() : HttpStatus.SERVICE_UNAVAILABLE.value());
        payload.put("checkedAt", Instant.now().toString());
        return payload;
    }

    private String resolveStatus(
        List<String> errors,
        List<String> missingRequiredRouteIds,
        boolean backendMissing
    ) {
        if (!errors.isEmpty() || !missingRequiredRouteIds.isEmpty() || !discoveryEnabled || backendMissing) {
            return "DEGRADED";
        }
        return "UP";
    }

    private Map<String, Object> nacosPayload() {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("discoveryEnabled", discoveryEnabled);
        payload.put("serverAddr", nacosServerAddr);
        payload.put("namespace", namespace);
        payload.put("group", group);
        payload.put("expectedBackendServiceId", backendServiceId);
        return payload;
    }

    private Map<String, Object> httpClientPayload() {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("connectTimeout", connectTimeout);
        payload.put("responseTimeout", responseTimeout);
        return payload;
    }

    private Map<String, Object> baseDiscoveryPayload() {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("serviceId", backendServiceId);
        payload.put("discoveryCheckEnabled", discoveryEnabled);
        payload.put("knownServices", Collections.emptyList());
        payload.put("visible", false);
        payload.put("instanceCount", 0);
        payload.put("instances", Collections.emptyList());
        return payload;
    }

    private Duration discoveryTimeout() {
        return Duration.ofMillis(discoveryTimeoutMs > 0 ? discoveryTimeoutMs : DEFAULT_DISCOVERY_TIMEOUT_MS);
    }

    private Mono<DiscoverySnapshot> fetchDiscoverySnapshot() {
        if (!discoveryEnabled) {
            return Mono.just(new DiscoverySnapshot(
                false,
                baseDiscoveryPayload(),
                Collections.emptyList(),
                Collections.emptyList()
            ));
        }

        ReactiveDiscoveryClient discoveryClient = reactiveDiscoveryClients == null
            ? null
            : reactiveDiscoveryClients.orderedStream().findFirst().orElse(null);
        if (discoveryClient == null) {
            return Mono.just(new DiscoverySnapshot(
                true,
                baseDiscoveryPayload(),
                List.of("ReactiveDiscoveryClient bean is unavailable"),
                Collections.emptyList()
            ));
        }

        Duration timeout = discoveryTimeout();
        Mono<LookupResult<String>> servicesMono = Mono.defer(() -> {
                Flux<String> services = discoveryClient.getServices();
                return services == null ? Mono.just(Collections.<String>emptyList()) : services.collectList();
            })
            .timeout(timeout)
            .map((services) -> new LookupResult<>(services, null))
            .onErrorResume((error) -> Mono.just(new LookupResult<>(
                Collections.emptyList(),
                "Failed to read discovered services: " + sanitizeError(error)
            )));

        Mono<LookupResult<ServiceInstance>> instancesMono = Mono.defer(() -> {
                Flux<ServiceInstance> instances = discoveryClient.getInstances(backendServiceId);
                return instances == null ? Mono.just(Collections.<ServiceInstance>emptyList()) : instances.collectList();
            })
            .timeout(timeout)
            .map((instances) -> new LookupResult<>(instances, null))
            .onErrorResume((error) -> Mono.just(new LookupResult<>(
                Collections.emptyList(),
                "Failed to read instances for " + backendServiceId + ": " + sanitizeError(error)
            )));

        return Mono.zip(servicesMono, instancesMono)
            .map((tuple) -> {
                LookupResult<String> servicesResult = tuple.getT1();
                LookupResult<ServiceInstance> instancesResult = tuple.getT2();

                List<String> discoveryErrors = new ArrayList<>();
                List<String> discoveryWarnings = new ArrayList<>();
                if (servicesResult.error != null) {
                    discoveryErrors.add(servicesResult.error);
                }
                if (instancesResult.error != null) {
                    discoveryErrors.add(instancesResult.error);
                }

                List<ServiceInstance> backendInstances = instancesResult.items;
                boolean backendVisible = !backendInstances.isEmpty();
                if (!backendVisible) {
                    discoveryWarnings.add("Backend service is not visible in discovery results: " + backendServiceId);
                }

                Map<String, Object> payload = baseDiscoveryPayload();
                payload.put("knownServices", servicesResult.items);
                payload.put("visible", backendVisible);
                payload.put("instanceCount", backendInstances.size());
                payload.put("instances", backendInstances.stream()
                    .map(this::toInstancePayload)
                    .collect(Collectors.toList()));
                return new DiscoverySnapshot(!backendVisible, payload, discoveryErrors, discoveryWarnings);
            });
    }

    private Map<String, Object> toRoutePayload(Route route) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("id", route.getId());
        payload.put("uri", route.getUri().toString());
        payload.put("order", route.getOrder());
        payload.put("predicate", route.getPredicate().toString());
        payload.put("filterCount", route.getFilters().size());
        payload.put("metadata", route.getMetadata());
        return payload;
    }

    private Map<String, Object> toInstancePayload(ServiceInstance instance) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("serviceId", instance.getServiceId());
        payload.put("host", instance.getHost());
        payload.put("port", instance.getPort());
        payload.put("secure", instance.isSecure());
        payload.put("uri", instance.getUri().toString());
        payload.put("metadata", instance.getMetadata());
        return payload;
    }

    private Map<String, Object> diagnosticsPayload() {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("gatewayStatusEndpoint", "/gateway/status");
        payload.put("gatewayReadinessEndpoint", "/gateway/status/readiness");
        payload.put("healthEndpoint", "/actuator/health");
        payload.put("gatewayRoutesEndpoint", "/actuator/gateway/routes");
        payload.put("backendRegistryViaGateway", "/gateway/admin/admin/registry");
        payload.put("backendRegistryReadinessViaGateway", "/gateway/admin/admin/registry/readiness");
        payload.put("backendRegistryDirect", "/admin/registry");
        payload.put("backendRegistryReadinessDirect", "/admin/registry/readiness");
        payload.put("expectedBackendServiceId", backendServiceId);
        return payload;
    }

    private Map<String, Object> readinessPayload(String status) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("ready", "UP".equals(status));
        payload.put("status", status);
        payload.put("httpStatus", "UP".equals(status) ? HttpStatus.OK.value() : HttpStatus.SERVICE_UNAVAILABLE.value());
        payload.put("checkedAt", Instant.now().toString());
        payload.put("requiresDiscovery", true);
        payload.put("requiresBackendService", true);
        payload.put("requiresRoutes", new ArrayList<>(REQUIRED_ROUTE_IDS));
        return payload;
    }

    private String sanitizeError(Throwable error) {
        if (error == null) {
            return "Unknown error";
        }
        String message = error.getMessage() == null ? "" : error.getMessage();
        String normalized = message.replaceAll("[\\r\\n\\t]+", " ").trim();
        if (normalized.length() > 240) {
            normalized = normalized.substring(0, 240);
        }
        return error.getClass().getSimpleName() + (normalized.isBlank() ? "" : ": " + normalized);
    }

    private static class RoutesResult {
        private final List<Route> routes;
        private final Throwable error;

        private RoutesResult(List<Route> routes, Throwable error) {
            this.routes = routes;
            this.error = error;
        }
    }

    private static class LookupResult<T> {
        private final List<T> items;
        private final String error;

        private LookupResult(List<T> items, String error) {
            this.items = items;
            this.error = error;
        }
    }

    private static class DiscoverySnapshot {
        private final boolean backendMissing;
        private final Map<String, Object> payload;
        private final List<String> errors;
        private final List<String> warnings;

        private DiscoverySnapshot(
            boolean backendMissing,
            Map<String, Object> payload,
            List<String> errors,
            List<String> warnings
        ) {
            this.backendMissing = backendMissing;
            this.payload = payload;
            this.errors = errors;
            this.warnings = warnings;
        }
    }
}
