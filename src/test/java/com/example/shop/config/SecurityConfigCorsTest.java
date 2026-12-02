package com.example.shop.config;

import com.example.shop.service.RuntimeConfigService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.cors.CorsConfiguration;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SecurityConfigCorsTest {
    private SecurityConfig securityConfig;

    @BeforeEach
    void setUp() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");
        when(runtimeConfig.getString("app.cors.allowed-origin-patterns", "https://petsanything.com"))
                .thenReturn("https://petsanything.com");

        securityConfig = new SecurityConfig();
        ReflectionTestUtils.setField(securityConfig, "corsOriginProperties", new CorsOriginProperties(runtimeConfig));
    }

    @Test
    void corsRequestHeadersUseAllowlist() {
        CorsConfiguration configuration = securityConfig.corsConfigurationSource()
                .getCorsConfiguration(new MockHttpServletRequest("OPTIONS", "/admin/orders"));

        List<String> allowedHeaders = configuration.getAllowedHeaders();
        assertFalse(allowedHeaders.contains("*"));
        assertTrue(allowedHeaders.contains("Authorization"));
        assertTrue(allowedHeaders.contains("Content-Type"));
        assertTrue(allowedHeaders.contains(RequestCorrelationFilter.REQUEST_ID_HEADER));
        assertTrue(allowedHeaders.contains(RequestCorrelationFilter.CORRELATION_ID_HEADER));
        assertTrue(allowedHeaders.contains("X-Bootstrap-Token"));
        assertTrue(allowedHeaders.contains("X-Guest-Access-Token"));

        List<String> exposedHeaders = configuration.getExposedHeaders();
        assertTrue(exposedHeaders.contains("Content-Disposition"));
        assertTrue(exposedHeaders.contains("X-Template-Sample"));
        assertTrue(exposedHeaders.contains("X-Template-Row-Count"));
        assertTrue(exposedHeaders.contains("X-Export-Truncated"));
        assertTrue(exposedHeaders.contains("X-Export-Row-Count"));
    }

    @Test
    void mvcCorsRequestHeadersUseAllowlist() throws Exception {
        String source = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/WebConfig.java"));

        assertTrue(source.contains(".allowedHeaders(ALLOWED_HEADERS)"));
        assertFalse(source.contains(".allowedHeaders(\"*\")"));
        assertFalse(source.contains("allowedHeaders(Arrays.asList(\"*\""));
        assertTrue(source.contains("\"Authorization\""));
        assertTrue(source.contains("\"Content-Type\""));
        assertTrue(source.contains("RequestCorrelationFilter.REQUEST_ID_HEADER"));
        assertTrue(source.contains("RequestCorrelationFilter.CORRELATION_ID_HEADER"));
        assertTrue(source.contains("\"X-Bootstrap-Token\""));
        assertTrue(source.contains("\"X-Guest-Access-Token\""));
        assertTrue(source.contains("\"Idempotency-Key\""));
        assertTrue(source.contains(".allowCredentials(true)"));
    }

    @Test
    void productionCorsFiltersUnsafeDefaultOrigins() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");
        when(runtimeConfig.getString("app.cors.allowed-origin-patterns", "https://petsanything.com"))
                .thenReturn("https://petsanything.com,http://localhost:*,http://10.*:*,http://192.168.*:*,https://admin.example.com");

        List<String> origins = new CorsOriginProperties(runtimeConfig).getCorsAllowedOriginPatterns();

        assertEquals(List.of("https://petsanything.com", "https://admin.example.com"), origins);
    }

    @Test
    void nonProductionFallbackDoesNotIncludePrivateLanOrigins() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("app.cors.allowed-origin-patterns", "http://localhost:*,http://127.0.0.1:*"))
                .thenReturn("");

        List<String> origins = new CorsOriginProperties(runtimeConfig).getCorsAllowedOriginPatterns();

        assertEquals(List.of("http://localhost:*", "http://127.0.0.1:*"), origins);
        assertFalse(origins.stream().anyMatch(origin -> origin.contains("10.*")));
        assertFalse(origins.stream().anyMatch(origin -> origin.contains("172.*")));
        assertFalse(origins.stream().anyMatch(origin -> origin.contains("192.168")));
    }

    @Test
    void emptyNonProductionCorsConfigDoesNotReflectArbitraryOrigins() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("app.cors.allowed-origin-patterns", "http://localhost:*,http://127.0.0.1:*"))
                .thenReturn("");

        SecurityConfig config = new SecurityConfig();
        ReflectionTestUtils.setField(config, "corsOriginProperties", new CorsOriginProperties(runtimeConfig));

        CorsConfiguration configuration = config.corsConfigurationSource()
                .getCorsConfiguration(new MockHttpServletRequest("OPTIONS", "/admin/orders"));

        assertEquals(List.of("http://localhost:*", "http://127.0.0.1:*"), configuration.getAllowedOriginPatterns());
        assertEquals("http://localhost:3000", configuration.checkOrigin("http://localhost:3000"));
        assertEquals("http://127.0.0.1:5173", configuration.checkOrigin("http://127.0.0.1:5173"));
        assertNull(configuration.checkOrigin("https://evil.example"));
        assertNull(configuration.checkOrigin("http://192.168.1.55:3000"));
    }

    @Test
    void nonProductionExplicitOverrideCanOptIntoDeviceOrigin() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getString("app.cors.allowed-origin-patterns", "http://localhost:*,http://127.0.0.1:*"))
                .thenReturn("http://localhost:*,http://192.168.1.55:3000");

        List<String> origins = new CorsOriginProperties(runtimeConfig).getCorsAllowedOriginPatterns();

        assertEquals(List.of("http://localhost:*", "http://192.168.1.55:3000"), origins);
    }

    @Test
    void corsDoesNotEnablePrivateNetworkAccess() throws Exception {
        String source = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/SecurityConfig.java"));

        assertFalse(source.contains("allowPrivateNetwork(true)"));
    }

    @Test
    void publicActuatorHealthRuleDoesNotPermitHealthSubpaths() throws Exception {
        String source = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/SecurityConfig.java"));

        assertTrue(source.contains(".antMatchers(HttpMethod.GET, \"/actuator/health\", \"/actuator/info\").permitAll()"));
        assertFalse(source.contains("\"/actuator/health/**\""));
        assertFalse(source.contains("'/actuator/health/**'"));
    }

    @Test
    void csrfDisabledContractRequiresStatelessBearerAuth() throws Exception {
        String security = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/SecurityConfig.java"));
        String jwtFilter = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/security/JwtAuthenticationFilter.java"));
        String apiClient = java.nio.file.Files.readString(
                java.nio.file.Paths.get("frontend/src/api/core.ts"));

        assertTrue(security.contains(".csrf().disable()"));
        assertTrue(security.contains("SessionCreationPolicy.STATELESS"));
        assertTrue(security.contains("does not use browser session cookies"));
        assertTrue(jwtFilter.contains("request.getHeader(\"Authorization\")"));
        assertTrue(jwtFilter.contains("authHeader.startsWith(\"Bearer \")"));
        assertFalse(jwtFilter.contains("getCookies()"));
        assertFalse(security.contains("SessionCreationPolicy.IF_REQUIRED"));
        assertFalse(apiClient.contains("withCredentials"));
        assertTrue(apiClient.contains("setHeader.call(headers, 'Authorization', `Bearer ${token}`)")
                || apiClient.contains("headers.set('Authorization', `Bearer ${token}`)"));
        assertTrue(apiClient.contains("Authorization: `Bearer ${token}`"));
    }

    @Test
    void jwtFilterRechecksAccessTokenBlacklistBeforeDelegatingToProtectedChain() throws Exception {
        String jwtFilter = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/security/JwtAuthenticationFilter.java"));

        int firstBlacklistCheck = jwtFilter.indexOf("tokenBlacklistService.isAccessTokenBlacklisted(tokenJti)");
        int authenticationSet = jwtFilter.indexOf("SecurityContextHolder.getContext().setAuthentication(authToken);");
        int secondBlacklistCheck = jwtFilter.indexOf(
                "tokenBlacklistService.isAccessTokenBlacklisted(tokenJti)",
                firstBlacklistCheck + 1);
        int clearContext = jwtFilter.indexOf("SecurityContextHolder.clearContext();", secondBlacklistCheck);
        int finalDoFilter = jwtFilter.lastIndexOf("filterChain.doFilter(request, response);");

        assertTrue(firstBlacklistCheck >= 0);
        assertTrue(authenticationSet > firstBlacklistCheck);
        assertTrue(secondBlacklistCheck > authenticationSet);
        assertTrue(clearContext > secondBlacklistCheck);
        assertTrue(finalDoFilter > clearContext);
    }

    @Test
    void publicGuestOperationsAreExplicitlyPermitted() throws Exception {
        String source = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/SecurityConfig.java"));

        assertTrue(source.contains(".antMatchers(HttpMethod.POST, \"/orders/track\").permitAll()"));
        assertTrue(source.contains(".antMatchers(HttpMethod.POST, \"/support/guest/session\", \"/support/guest/session/lookup\","));
        assertTrue(source.contains("\"/support/guest/sessions/*/messages\", \"/support/guest/sessions/**/messages\").permitAll()"));
        assertTrue(source.contains(".antMatchers(HttpMethod.POST, \"/errors\").permitAll()"));
        assertTrue(source.contains(".antMatchers(HttpMethod.GET, \"/home/products\", \"/home/products/**\").permitAll()"));
        assertTrue(source.contains(".antMatchers(HttpMethod.GET, \"/payment\", \"/payment/\", \"/payments\", \"/payments/\").permitAll()"));
    }

    @Test
    void anonymousAccessRulesStayNarrowAndControllerGated() throws Exception {
        String security = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/SecurityConfig.java"));
        String orderController = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/controller/OrderController.java"));
        String paymentController = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/controller/PaymentController.java"));
        String userController = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/controller/UserController.java"));

        assertFalse(security.contains(".antMatchers(\"/orders/**\").permitAll()"));
        assertFalse(security.contains(".antMatchers(\"/users/**\").permitAll()"));
        assertFalse(security.contains(".antMatchers(\"/payments/**\").permitAll()"));
        assertFalse(security.contains("/admin/bootstrap/first-super-admin"));
        assertTrue(security.contains(".antMatchers(HttpMethod.POST, \"/users/create-admin\").permitAll()"));
        assertTrue(security.contains(".anyRequest().authenticated()"));

        assertTrue(orderController.contains("requireGuestVisibleOrder"));
        assertTrue(orderController.contains("guestOrderAccessMatches(order, email, orderNo)"));
        assertTrue(paymentController.contains("assertCanCreatePayment(request, authentication, httpRequest)"));
        assertTrue(paymentController.contains("assertCanOperatePayment(id, authentication"));
        assertTrue(paymentController.contains("assertAdminPaymentSimulation(authentication)"));
        assertTrue(userController.contains("@RequestHeader(value = \"X-Bootstrap-Token\""));
        assertTrue(userController.contains("runtimeConfig.getString(\"admin.bootstrap-token\", \"\")"));
        assertTrue(userController.contains("if (isBlank(adminBootstrapToken))"));
        assertTrue(userController.contains("AdminBootstrapTokenPolicy.isStrongConfiguredToken(normalizedConfiguredToken)"));
        assertTrue(userController.contains("assertAdminBootstrapToken(bootstrapToken)"));
        assertTrue(userController.contains("constantTimeEquals(normalizedConfiguredToken, AdminBootstrapTokenPolicy.normalize(bootstrapToken))"));
    }

    @Test
    void frameOptionsAreDeniedAndSecurityFiltersDisableServletAutoRegistration() throws Exception {
        String source = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/SecurityConfig.java"));

        assertTrue(source.contains(".frameOptions(frameOptions -> frameOptions.deny())"));
        assertTrue(source.contains("FilterRegistrationBean<JwtAuthenticationFilter>"));
        assertTrue(source.contains("FilterRegistrationBean<IpBlacklistFilter>"));
        assertTrue(source.contains("FilterRegistrationBean<RateLimitFilter>"));
        assertTrue(source.contains("registration.setEnabled(false);"));
    }

    @Test
    void securityHeadersIncludeRestrictivePermissionsPolicy() throws Exception {
        String source = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/SecurityConfig.java"));

        assertTrue(source.contains("\"Permissions-Policy\""));
        assertTrue(source.contains("camera=()"));
        assertTrue(source.contains("microphone=()"));
        assertTrue(source.contains("geolocation=()"));
        assertTrue(source.contains("browsing-topics=()"));
    }

    @Test
    void securityHeadersIncludeContentSecurityPolicy() throws Exception {
        String source = java.nio.file.Files.readString(
                java.nio.file.Paths.get("src/main/java/com/example/shop/config/SecurityConfig.java"));

        assertTrue(source.contains("\"Content-Security-Policy\""));
        assertTrue(source.contains("default-src 'self'"));
        assertTrue(source.contains("img-src 'self' https: data: blob:"));
        assertTrue(source.contains("connect-src 'self' https: wss:"));
        assertTrue(source.contains("object-src 'none'"));
        assertTrue(source.contains("base-uri 'self'"));
        assertTrue(source.contains("frame-ancestors 'none'"));
        assertFalse(source.contains("connect-src 'self' https: http:"));
        assertFalse(source.contains("script-src 'self' 'unsafe-inline'"));
        assertFalse(source.contains("unsafe-eval"));
    }
}
