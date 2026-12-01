package com.example.shop.service;

import com.example.shop.dto.LogisticsTrackResponse;
import com.example.shop.entity.Order;
import com.example.shop.repository.OrderRepository;
import com.example.shop.security.UserDetailsImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class LogisticsServiceTest {
    private LogisticsService service;
    private RuntimeConfigService runtimeConfig;
    private AdminRoleService adminRoleService;
    private OrderRepository orderRepository;
    private OrderService orderService;
    private GuestAccessTokenService guestAccessTokenService;

    @BeforeEach
    void setUp() {
        service = new LogisticsService();
        runtimeConfig = mock(RuntimeConfigService.class);
        adminRoleService = mock(AdminRoleService.class);
        orderRepository = mock(OrderRepository.class);
        orderService = mock(OrderService.class);
        guestAccessTokenService = new GuestAccessTokenService(runtimeConfig,
                "guest-access-test-secret-012345678901234567890123456789");
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderService", orderService);
        ReflectionTestUtils.setField(service, "guestAccessTokenService", guestAccessTokenService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(service, "adminRoleService", adminRoleService);
        when(runtimeConfig.getInt("logistics.tracking-number-max-chars", 120)).thenReturn(16);
        when(runtimeConfig.getInt("logistics.carrier-max-chars", 40)).thenReturn(8);
        when(runtimeConfig.getBoolean("kuaidi100.enabled", true)).thenReturn(false);
        when(runtimeConfig.getString("logistics.api-url", "")).thenReturn("");
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
    }

    @Test
    void normalizesTrackingNumberAndCarrierBeforeQuerying() {
        LogisticsTrackResponse response = service.track("  1Z\t999\nCN\u0000  ", "  DHL\tCN  ");

        assertEquals("1Z999CN", response.getTrackingNumber());
        assertEquals("DHL CN", response.getCarrier());
        assertEquals("TRACKING_UNAVAILABLE", response.getStatus());
        assertEquals(0, response.getEvents().size());
    }

    @Test
    void defaultsBlankCarrierToStandard() {
        LogisticsTrackResponse response = service.track("TN123", "  \n\t ");

        assertEquals("STANDARD", response.getCarrier());
    }

    @Test
    void unknownCarrierReturnsUnavailableTrackingInsteadOfThrowingOutsideProduction() {
        LogisticsTrackResponse response = service.track("TN123", "MYSTERY");

        assertEquals("MYSTERY", response.getCarrier());
        assertEquals("TRACKING_UNAVAILABLE", response.getStatus());
        assertEquals(
                "Real-time logistics tracking is not configured yet. Check the carrier site or contact support with this tracking number.",
                response.getSummary());
    }

    @Test
    void rejectsMissingTrackingNumber() {
        assertThrows(IllegalArgumentException.class, () -> service.track(" \n\t\u0000 ", "DHL"));
    }

    @Test
    void rejectsOverlongTrackingNumber() {
        assertThrows(IllegalArgumentException.class, () -> service.track("T".repeat(17), "DHL"));
    }

    @Test
    void rejectsUrlUnsafeTrackingNumberCharacters() {
        IllegalArgumentException error = assertThrows(IllegalArgumentException.class,
                () -> service.track("ABC&key=evil", "DHL"));

        assertEquals("Tracking number may contain only letters, numbers, hyphens, and underscores", error.getMessage());
    }

    @Test
    void rejectsOverlongCarrier() {
        assertThrows(IllegalArgumentException.class, () -> service.track("TN123", "C".repeat(9)));
    }

    @Test
    void rejectsMockTrackingInProductionWhenProviderIsMissing() {
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");
        when(runtimeConfig.getBoolean("logistics.mock-enabled", false)).thenReturn(true);

        IllegalStateException error = assertThrows(IllegalStateException.class, () -> service.track("TN123", "DHL"));

        assertEquals("Production logistics tracking provider is not configured", error.getMessage());
    }

    @Test
    void allowsMockTrackingOnlyOutsideProductionWhenExplicitlyEnabled() {
        when(runtimeConfig.getBoolean("logistics.mock-enabled", false)).thenReturn(true);

        LogisticsTrackResponse response = service.track("TN123", "DHL");

        assertEquals("IN_TRANSIT", response.getStatus());
        assertEquals("Shipment is in transit", response.getSummary());
        assertEquals(3, response.getEvents().size());
    }

    @Test
    void requiresFulfillmentPermissionForTrackingWithoutOrderContext() {
        assertThrows(ResponseStatusException.class, () -> service.track("TN123", "DHL", null, null, null, null));
        assertThrows(ResponseStatusException.class, () -> service.track("TN123", "DHL", null, null, null, adminAuthentication()));

        when(adminRoleService.canAccess(1L, "/admin/orders")).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);
        LogisticsTrackResponse response = service.track("TN123", "DHL", null, null, null, adminAuthentication());

        assertEquals("TRACKING_UNAVAILABLE", response.getStatus());
    }

    @Test
    void orderBoundTokenAllowsTrackingWithoutGuestEmail() {
        Order order = guestOrder();
        String token = guestAccessTokenService.issue(order.getOrderNo(), order.getContactEmail());
        when(orderRepository.findById(order.getId())).thenReturn(order);
        when(orderService.isGuestOrder(order)).thenReturn(true);
        when(orderService.guestOrderEmailFingerprintValue(order)).thenReturn(order.getContactEmail());

        LogisticsTrackResponse response = service.track(
                "TN123", "DHL", order.getId(), null, order.getOrderNo(), token, null);

        assertEquals("TRACKING_UNAVAILABLE", response.getStatus());
    }

    @Test
    void forgedOrderBoundTokenIsRejectedBeforeTrackingProviderCall() {
        Order order = guestOrder();
        when(orderRepository.findById(order.getId())).thenReturn(order);
        when(orderService.isGuestOrder(order)).thenReturn(true);
        when(orderService.guestOrderEmailFingerprintValue(order)).thenReturn(order.getContactEmail());

        ResponseStatusException exception = assertThrows(ResponseStatusException.class, () -> service.track(
                "TN123", "DHL", order.getId(), null, order.getOrderNo(), "forged-token", null));

        assertEquals(403, exception.getStatus().value());
    }

    @Test
    void missingOrderReturnsUniform403ForUnauthenticatedAndNonAdminCallersToPreventEnumeration() {
        when(orderRepository.findById(999999L)).thenReturn(null);

        ResponseStatusException anonErr = assertThrows(ResponseStatusException.class,
                () -> service.track("TN123", "DHL", 999999L, null, null, null, null));
        assertEquals(403, anonErr.getStatus().value());

        ResponseStatusException customerErr = assertThrows(ResponseStatusException.class,
                () -> service.track("TN123", "DHL", 999999L, null, null, null, userAuthentication(55L)));
        assertEquals(403, customerErr.getStatus().value());

        when(adminRoleService.canAccess(1L, "/admin/orders")).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);
        ResponseStatusException adminErr = assertThrows(ResponseStatusException.class,
                () -> service.track("TN123", "DHL", 999999L, null, null, null, adminAuthentication()));
        assertEquals(404, adminErr.getStatus().value());
    }

    @Test
    void returnsUnavailableTrackingCleanlyInProductionWhenProviderIsUnconfigured() {
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");
        when(runtimeConfig.getBoolean("logistics.mock-enabled", false)).thenReturn(false);
        when(runtimeConfig.getString("logistics.api-url", "")).thenReturn("");

        LogisticsTrackResponse response = service.track("TN123", "DHL");

        assertEquals("TRACKING_UNAVAILABLE", response.getStatus());
        assertEquals("TN123", response.getTrackingNumber());
        assertEquals("DHL", response.getCarrier());
    }

    @Test
    void resolvesTrackingNumberAndCarrierFromAuthorizedOrderWhenOmitted() {
        Order order = new Order();
        order.setId(55L);
        order.setUserId(10L);
        order.setTrackingNumber("TN-ORDER-55");
        order.setTrackingCarrierCode("ESTAFETA");
        when(orderRepository.findById(55L)).thenReturn(order);

        LogisticsTrackResponse response = service.track(null, null, 55L, null, null, userAuthentication(10L));

        assertEquals("TN-ORDER-55", response.getTrackingNumber());
        assertEquals("ESTAFETA", response.getCarrier());
        assertEquals("TRACKING_UNAVAILABLE", response.getStatus());
    }

    @Test
    void rejectsOrderOnlyTrackingWhenOrderHasNoTrackingNumberOrUserUnauthorized() {
        Order order = new Order();
        order.setId(56L);
        order.setUserId(10L);
        order.setTrackingNumber("  ");
        when(orderRepository.findById(56L)).thenReturn(order);

        IllegalArgumentException missingTracking = assertThrows(IllegalArgumentException.class,
                () -> service.track(null, null, 56L, null, null, userAuthentication(10L)));
        assertEquals("Order does not have a tracking number yet", missingTracking.getMessage());

        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                () -> service.track(null, null, 56L, null, null, userAuthentication(99L)));
        assertEquals(403, forbidden.getStatus().value());
    }

    @Test
    void blocksLocalAndPrivateLogisticsProviderUrlsViaGatewayUrlValidator() {
        org.springframework.web.client.RestTemplate restTemplate = mock(org.springframework.web.client.RestTemplate.class);
        service.setRestTemplate(restTemplate);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("production");
        when(runtimeConfig.getString("logistics.api-url", "")).thenReturn("http://169.254.169.254/latest/meta-data/");

        assertThrows(IllegalStateException.class, () -> service.track("TN123", "DHL"));
        org.mockito.Mockito.verifyNoInteractions(restTemplate);
    }

    @Test
    void blocksPrivateKuaidi100QueryUrlViaGatewayUrlValidator() {
        org.springframework.web.client.RestTemplate restTemplate = mock(org.springframework.web.client.RestTemplate.class);
        service.setRestTemplate(restTemplate);
        Order chinaOrder = new Order();
        chinaOrder.setId(88L);
        chinaOrder.setUserId(10L);
        chinaOrder.setTrackingNumber("TN123");
        chinaOrder.setShippingAddress("中国 北京市朝阳区 13800138000");
        when(orderRepository.findById(88L)).thenReturn(chinaOrder);
        when(runtimeConfig.getBoolean("kuaidi100.enabled", true)).thenReturn(true);
        when(runtimeConfig.getString("kuaidi100.customer", "")).thenReturn("cust-1");
        when(runtimeConfig.getString("kuaidi100.key", "")).thenReturn("key-1");
        when(runtimeConfig.getString("kuaidi100.query-url", "https://poll.kuaidi100.com/poll/query.do"))
                .thenReturn("http://127.0.0.1:8080/internal");

        assertThrows(IllegalStateException.class, () -> service.track("TN123", "sf", 88L, null, null, userAuthentication(10L)));
        org.mockito.Mockito.verifyNoInteractions(restTemplate);
    }

    @Test
    void rejectsArbitraryTrackingNumberForNonAdminOrderContext() {
        Order order = new Order();
        order.setId(61L);
        order.setUserId(10L);
        order.setTrackingNumber("OUT-61");
        order.setReturnTrackingNumber("RET-61");
        when(orderRepository.findById(61L)).thenReturn(order);

        ResponseStatusException customerIdor = assertThrows(ResponseStatusException.class,
                () -> service.track("ARBITRARY-999", "DHL", 61L, null, null, userAuthentication(10L)));
        assertEquals(403, customerIdor.getStatus().value());

        Order guest = guestOrder();
        String token = guestAccessTokenService.issue(guest.getOrderNo(), guest.getContactEmail());
        when(orderRepository.findById(guest.getId())).thenReturn(guest);
        when(orderService.isGuestOrder(guest)).thenReturn(true);
        when(orderService.guestOrderEmailFingerprintValue(guest)).thenReturn(guest.getContactEmail());
        ResponseStatusException guestIdor = assertThrows(ResponseStatusException.class,
                () -> service.track("OTHER-TRACKING", "DHL", guest.getId(), null, guest.getOrderNo(), token, null));
        assertEquals(403, guestIdor.getStatus().value());

        LogisticsTrackResponse returnResponse = service.track("RET-61", "DHL", 61L, null, null, userAuthentication(10L));
        assertEquals("RET-61", returnResponse.getTrackingNumber());

        when(adminRoleService.canAccess(1L, "/admin/orders")).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);
        LogisticsTrackResponse adminResponse = service.track("ADMIN-OVERRIDE", "DHL", 61L, null, null, adminAuthentication());
        assertEquals("ADMIN-OVERRIDE", adminResponse.getTrackingNumber());
    }

    @Test
    void kuaidi100PrefersRecipientPhoneBeforeScrapingShippingAddress() {
        org.springframework.web.client.RestTemplate restTemplate = mock(org.springframework.web.client.RestTemplate.class);
        CircuitBreakerService circuitBreaker = new CircuitBreakerService(runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", circuitBreaker);
        service.setRestTemplate(restTemplate);

        Order chinaOrder = new Order();
        chinaOrder.setId(89L);
        chinaOrder.setUserId(10L);
        chinaOrder.setTrackingNumber("SF123456");
        chinaOrder.setRecipientPhone("+86 139-1234-5678");
        chinaOrder.setShippingAddress("中国 北京市朝阳区 13800138000");
        when(orderRepository.findById(89L)).thenReturn(chinaOrder);
        when(runtimeConfig.getBoolean("kuaidi100.enabled", true)).thenReturn(true);
        when(runtimeConfig.getBoolean("logistics.gateway-allow-local", false)).thenReturn(true);
        when(runtimeConfig.getString("kuaidi100.customer", "")).thenReturn("cust-1");
        when(runtimeConfig.getString("kuaidi100.key", "")).thenReturn("key-1");
        when(runtimeConfig.getString("kuaidi100.lang", "zh_CN")).thenReturn("zh_CN");
        when(runtimeConfig.getString("kuaidi100.query-url", "https://poll.kuaidi100.com/poll/query.do"))
                .thenReturn("http://127.0.0.1:8080/kuaidi100");

        org.mockito.ArgumentCaptor<org.springframework.http.HttpEntity<?>> entityCaptor =
                org.mockito.ArgumentCaptor.forClass(org.springframework.http.HttpEntity.class);
        when(restTemplate.exchange(
                org.mockito.ArgumentMatchers.eq("http://127.0.0.1:8080/kuaidi100"),
                org.mockito.ArgumentMatchers.eq(org.springframework.http.HttpMethod.POST),
                entityCaptor.capture(),
                org.mockito.ArgumentMatchers.<org.springframework.core.ParameterizedTypeReference<java.util.Map<String, Object>>>any()))
                .thenReturn(org.springframework.http.ResponseEntity.ok(java.util.Map.of("state", "0", "message", "ok")));

        service.track("SF123456", "sf", 89L, null, null, userAuthentication(10L));

        @SuppressWarnings("unchecked")
        org.springframework.util.MultiValueMap<String, String> body =
                (org.springframework.util.MultiValueMap<String, String>) entityCaptor.getValue().getBody();
        String paramJson = body.getFirst("param");
        org.junit.jupiter.api.Assertions.assertTrue(paramJson.contains("\"phone\":\"13912345678\""),
                "Expected recipientPhone to take priority over shippingAddress phone, got: " + paramJson);
    }

    @Test
    void sanitizesDownstreamProviderFailureWithoutLeakingProviderUrlOrKey() {
        org.springframework.web.client.RestTemplate restTemplate = mock(org.springframework.web.client.RestTemplate.class);
        CircuitBreakerService circuitBreaker = new CircuitBreakerService(runtimeConfig);
        ReflectionTestUtils.setField(service, "circuitBreakerService", circuitBreaker);
        service.setRestTemplate(restTemplate);
        when(runtimeConfig.getString("app.runtime-mode", "production")).thenReturn("dev");
        when(runtimeConfig.getBoolean("logistics.gateway-allow-local", false)).thenReturn(true);
        when(runtimeConfig.getString("logistics.api-url", "")).thenReturn("http://127.0.0.1:9999/track");
        when(runtimeConfig.getString("logistics.api-key", "")).thenReturn("super-secret-logistics-key");
        when(restTemplate.exchange(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.eq(org.springframework.http.HttpMethod.GET),
                org.mockito.ArgumentMatchers.isNull(),
                org.mockito.ArgumentMatchers.<org.springframework.core.ParameterizedTypeReference<java.util.Map<String, Object>>>any()))
                .thenThrow(new org.springframework.web.client.ResourceAccessException(
                        "I/O error on GET request for \"http://127.0.0.1:9999/track?apiKey=super-secret-logistics-key\""));

        IllegalStateException error = assertThrows(IllegalStateException.class, () -> service.track("TN123", "DHL"));

        assertEquals("Logistics tracking provider is temporarily unavailable", error.getMessage());
    }

    private Authentication userAuthentication(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId,
                "user-" + userId,
                "user" + userId + "@example.com",
                "ACTIVE",
                "encoded-password",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }

    private Order guestOrder() {
        Order order = new Order();
        order.setId(42L);
        order.setUserId(7L);
        order.setOrderNo("SO202608170001");
        order.setContactEmail("guest@example.com");
        order.setTrackingNumber("TN123");
        order.setGuestOrder(true);
        return order;
    }

    private Authentication adminAuthentication() {
        UserDetailsImpl principal = new UserDetailsImpl(
                1L,
                "admin",
                "admin@example.com",
                "ACTIVE",
                "encoded-password",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
