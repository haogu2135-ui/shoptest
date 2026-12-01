package com.example.shop.controller;

import com.example.shop.entity.Notification;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.PetProfile;
import com.example.shop.entity.StockAlert;
import com.example.shop.entity.SupportSession;
import com.example.shop.entity.User;
import com.example.shop.entity.UserAddress;
import com.example.shop.entity.UserCoupon;
import com.example.shop.entity.Wishlist;
import com.example.shop.repository.NotificationMapper;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.SupportSessionMapper;
import com.example.shop.repository.UserAddressMapper;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.WishlistMapper;
import com.example.shop.security.JwtService;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.ClientIpResolver;
import com.example.shop.service.EmailLoginService;
import com.example.shop.service.IpBlacklistService;
import com.example.shop.service.OrderService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.TokenBlacklistService;
import com.example.shop.service.UserService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class UserSelfServicePrivacyTest {
    private UserMapper userMapper;
    private PasswordEncoder passwordEncoder;
    private UserAddressMapper userAddressMapper;
    private PetProfileMapper petProfileMapper;
    private OrderRepository orderRepository;
    private OrderItemRepository orderItemRepository;
    private WishlistMapper wishlistMapper;
    private UserCouponMapper userCouponMapper;
    private StockAlertRepository stockAlertRepository;
    private NotificationMapper notificationMapper;
    private SupportSessionMapper supportSessionMapper;
    private OrderService orderService;
    private UserService userService;

    private SecurityAuditLogService auditLogService;
    private EmailLoginService emailLoginService;
    private ClientIpResolver clientIpResolver;
    private JwtService jwtService;
    private TokenBlacklistService tokenBlacklistService;
    private UserController controller;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        userMapper = mock(UserMapper.class);
        passwordEncoder = mock(PasswordEncoder.class);
        userAddressMapper = mock(UserAddressMapper.class);
        petProfileMapper = mock(PetProfileMapper.class);
        orderRepository = mock(OrderRepository.class);
        orderItemRepository = mock(OrderItemRepository.class);
        wishlistMapper = mock(WishlistMapper.class);
        userCouponMapper = mock(UserCouponMapper.class);
        stockAlertRepository = mock(StockAlertRepository.class);
        notificationMapper = mock(NotificationMapper.class);
        supportSessionMapper = mock(SupportSessionMapper.class);
        orderService = mock(OrderService.class);
        ObjectProvider<OrderService> orderServiceProvider = mock(ObjectProvider.class);
        when(orderServiceProvider.getIfAvailable()).thenReturn(orderService);

        userService = new UserService(userMapper, passwordEncoder);
        ReflectionTestUtils.setField(userService, "userAddressMapper", userAddressMapper);
        ReflectionTestUtils.setField(userService, "petProfileMapper", petProfileMapper);
        ReflectionTestUtils.setField(userService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(userService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(userService, "wishlistMapper", wishlistMapper);
        ReflectionTestUtils.setField(userService, "userCouponMapper", userCouponMapper);
        ReflectionTestUtils.setField(userService, "stockAlertRepository", stockAlertRepository);
        ReflectionTestUtils.setField(userService, "notificationMapper", notificationMapper);
        ReflectionTestUtils.setField(userService, "supportSessionMapper", supportSessionMapper);
        ReflectionTestUtils.setField(userService, "orderServiceProvider", orderServiceProvider);

        auditLogService = mock(SecurityAuditLogService.class);
        emailLoginService = mock(EmailLoginService.class);
        clientIpResolver = mock(ClientIpResolver.class);
        jwtService = mock(JwtService.class);
        tokenBlacklistService = mock(TokenBlacklistService.class);
        controller = new UserController(
                userService,
                mock(RuntimeConfigService.class),
                auditLogService,
                emailLoginService,
                clientIpResolver,
                mock(IpBlacklistService.class));
        ReflectionTestUtils.setField(controller, "jwtService", jwtService);
        ReflectionTestUtils.setField(controller, "tokenBlacklistService", tokenBlacklistService);
    }

    @Test
    void exportMyDataReturnsStructuredSnapshotWithoutSecretsAndLogsAudit() throws Exception {
        User user = activeUser(42L, "USER", "");
        user.setPassword("SUPER_SECRET_BCRYPT_HASH");
        when(userMapper.findById(42L)).thenReturn(user);

        UserAddress address = new UserAddress();
        address.setId(1L);
        address.setRecipientName("Mia");
        address.setAddress("Av Reforma 100");
        when(userAddressMapper.findByUserId(42L, 200)).thenReturn(List.of(address));

        PetProfile pet = new PetProfile();
        pet.setId(2L);
        pet.setName("Luna");
        when(petProfileMapper.findByUserId(42L, 200)).thenReturn(List.of(pet));

        Order order = new Order();
        order.setId(100L);
        order.setOrderNo("SO202606150001");
        order.setStatus("COMPLETED");
        order.setTotalAmount(new BigDecimal("199.00"));
        when(orderRepository.findByUserIdPage(42L, 0, 200)).thenReturn(List.of(order));

        OrderItem orderItem = new OrderItem();
        orderItem.setId(1000L);
        orderItem.setOrderId(100L);
        orderItem.setProductId(5L);
        orderItem.setQuantity(2);
        orderItem.setPrice(new BigDecimal("99.50"));
        when(orderItemRepository.findByOrderIds(List.of(100L))).thenReturn(List.of(orderItem));

        Wishlist wishlist = new Wishlist();
        wishlist.setId(3L);
        wishlist.setProductId(9L);
        when(wishlistMapper.findByUserId(42L, 200)).thenReturn(List.of(wishlist));

        UserCoupon coupon = new UserCoupon();
        coupon.setId(4L);
        coupon.setCouponId(8L);
        coupon.setStatus("UNUSED");
        when(userCouponMapper.findByUserIdLimited(42L, 200)).thenReturn(List.of(coupon));

        StockAlert alert = new StockAlert();
        alert.setId(6L);
        alert.setUserId(42L);
        alert.setProductId(15L);
        alert.setStatus("ACTIVE");
        alert.setCreatedAt(LocalDateTime.now());
        when(stockAlertRepository.findByUserIdOrderByCreatedAtDesc(42L)).thenReturn(List.of(alert));

        Notification notification = new Notification();
        notification.setId(7L);
        notification.setTitle("Order shipped");
        when(notificationMapper.findByUserIdPage(42L, 200, 0)).thenReturn(List.of(notification));

        SupportSession session = new SupportSession();
        session.setId(8L);
        session.setStatus("CLOSED");
        session.setLastMessage("Thanks!");
        when(supportSessionMapper.findByUserId(42L, 200)).thenReturn(List.of(session));

        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/users/me/export");
        ResponseEntity<Map<String, Object>> response = controller.exportMyData(auth(42L, "ROLE_USER"), request);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        Map<String, Object> body = response.getBody();
        assertTrue(body.containsKey("exportedAt"));
        assertTrue(body.containsKey("profile"));
        assertTrue(body.containsKey("addresses"));
        assertTrue(body.containsKey("pets"));
        assertTrue(body.containsKey("orders"));
        assertTrue(body.containsKey("reviews"));
        assertTrue(body.containsKey("wishlist"));
        assertTrue(body.containsKey("coupons"));
        assertTrue(body.containsKey("stockAlerts"));
        assertTrue(body.containsKey("notifications"));
        assertTrue(body.containsKey("supportSessions"));

        ObjectMapper mapper = new ObjectMapper()
                .registerModule(new JavaTimeModule())
                .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
        String json = mapper.writeValueAsString(body);
        assertFalse(json.contains("SUPER_SECRET_BCRYPT_HASH"));
        assertFalse(json.contains("\"password\""));
        assertTrue(json.contains("SO202606150001"));
        verify(auditLogService).record(eq("USER_DATA_EXPORT"), eq("SUCCESS"), any(), eq("USER"), eq(42L), eq(request), any(), any());
    }

    @Test
    void deactivateBlocksWithConflictWhenInFlightOrdersExist() {
        User user = activeUser(42L, "USER", "");
        when(userMapper.findById(42L)).thenReturn(user);
        when(userMapper.findByIdForUpdate(42L)).thenReturn(user);
        when(passwordEncoder.matches("CorrectPass123!", user.getPassword())).thenReturn(true);

        Order shipped = new Order();
        shipped.setId(901L);
        shipped.setStatus("SHIPPED");
        when(orderRepository.findByUserIdPage(42L, 0, 500)).thenReturn(List.of(shipped));

        UserController.UserDeactivateRequest req = new UserController.UserDeactivateRequest();
        req.setCurrentPassword("CorrectPass123!");

        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> controller.deactivateAccount(req, auth(42L, "ROLE_USER"), new MockHttpServletRequest("POST", "/users/me/deactivate")));

        assertEquals(HttpStatus.CONFLICT, error.getStatus());
        verify(orderService, never()).cancelOrder(any());
        verify(userMapper, never()).update(any());
    }

    @Test
    void deactivateBlocksWithConflictForLastSuperAdmin() {
        User superAdmin = activeUser(1L, "SUPER_ADMIN", "SUPER_ADMIN");
        when(userMapper.findById(1L)).thenReturn(superAdmin);
        when(userMapper.findByIdForUpdate(1L)).thenReturn(superAdmin);
        when(userMapper.countAdminUsers()).thenReturn(1L);
        when(passwordEncoder.matches("AdminPass123!", superAdmin.getPassword())).thenReturn(true);

        UserController.UserDeactivateRequest req = new UserController.UserDeactivateRequest();
        req.setCurrentPassword("AdminPass123!");

        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> controller.deleteAccount(req, auth(1L, "ROLE_SUPER_ADMIN"), new MockHttpServletRequest("DELETE", "/users/me")));

        assertEquals(HttpStatus.CONFLICT, error.getStatus());
        verify(userMapper, never()).update(any());
    }

    @Test
    void deactivateCancelsPendingOrdersAnonymizesUserRevokesTokensAndAudits() {
        User user = activeUser(42L, "USER", "");
        when(userMapper.findById(42L)).thenReturn(user);
        when(userMapper.findByIdForUpdate(42L)).thenReturn(user);
        when(passwordEncoder.matches("CorrectPass123!", user.getPassword())).thenReturn(true);
        when(passwordEncoder.encode(any())).thenReturn("anonymized-hash");

        Order pending = new Order();
        pending.setId(501L);
        pending.setStatus("PENDING_PAYMENT");
        Order completed = new Order();
        completed.setId(502L);
        completed.setStatus("COMPLETED");
        when(orderRepository.findByUserIdPage(42L, 0, 500)).thenReturn(List.of(pending, completed));
        when(orderService.cancelOrder(501L)).thenReturn(true);

        when(jwtService.extractJti("jwt-token-abc")).thenReturn("jti-42");
        when(jwtService.getExpirationMs("jwt-token-abc")).thenReturn(60_000L);

        MockHttpServletRequest servletRequest = new MockHttpServletRequest("POST", "/users/me/deactivate");
        servletRequest.addHeader("Authorization", "Bearer jwt-token-abc");
        UserController.UserDeactivateRequest req = new UserController.UserDeactivateRequest();
        req.setCurrentPassword("CorrectPass123!");
        req.setRefreshToken("refresh-token-xyz");

        ResponseEntity<Map<String, Object>> response = controller.deactivateAccount(req, auth(42L, "ROLE_USER"), servletRequest);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(true, response.getBody().get("deactivated"));
        assertEquals(1, response.getBody().get("cancelledPendingOrders"));
        verify(orderService).cancelOrder(501L);
        verify(userMapper).update(any(User.class));
        verify(userMapper).updateProfileContact(eq(42L), eq(null), eq(null), any());
        verify(tokenBlacklistService).blacklistAccessToken("jti-42", 60_000L);
        verify(tokenBlacklistService).revokeRefreshToken("refresh-token-xyz");
        verify(auditLogService).record(eq("USER_SELF_DELETE"), eq("SUCCESS"), any(), eq("USER"), eq(42L),
                eq(servletRequest), eq("User self-deactivated account"), contains("cancelledPendingOrders=1"));
    }

    @Test
    void deactivateSupportsEmailCodeVerificationForEmailLoginUsers() {
        User user = activeUser(42L, "USER", "");
        when(userMapper.findById(42L)).thenReturn(user);
        when(userMapper.findByIdForUpdate(42L)).thenReturn(user);
        when(passwordEncoder.encode(any())).thenReturn("anonymized-hash");
        when(orderRepository.findByUserIdPage(42L, 0, 500)).thenReturn(List.of());
        MockHttpServletRequest servletRequest = new MockHttpServletRequest("DELETE", "/users/me");
        when(clientIpResolver.resolve(servletRequest)).thenReturn("203.0.113.10");
        when(emailLoginService.verifyLoginCode("mia@example.com", "654321", "203.0.113.10")).thenReturn(user);

        UserController.UserDeactivateRequest req = new UserController.UserDeactivateRequest();
        req.setEmailCode("654321");

        ResponseEntity<Map<String, Object>> response = controller.deleteAccount(req, auth(42L, "ROLE_USER"), servletRequest);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(true, response.getBody().get("deactivated"));
        verify(emailLoginService).verifyLoginCode("mia@example.com", "654321", "203.0.113.10");
    }

    @Test
    void deactivateRejectsMissingVerificationCredentialsWithBadRequest() {
        UserController.UserDeactivateRequest empty = new UserController.UserDeactivateRequest();
        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> controller.deactivateAccount(empty, auth(42L, "ROLE_USER"), new MockHttpServletRequest("POST", "/users/me/deactivate")));

        assertEquals(HttpStatus.BAD_REQUEST, error.getStatus());
        verify(userMapper, never()).update(any());
    }

    private User activeUser(Long id, String role, String roleCode) {
        User user = new User();
        user.setId(id);
        user.setUsername("mia");
        user.setEmail("mia@example.com");
        user.setPhone("+525512345678");
        user.setPassword("encoded-password");
        user.setRole(role);
        user.setRoleCode(roleCode);
        user.setStatus("ACTIVE");
        user.setCreatedAt(LocalDateTime.now().minusDays(10));
        return user;
    }

    private Authentication auth(Long userId, String role) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId, "mia", "mia@example.com", "ACTIVE", "encoded-password",
                List.of(new SimpleGrantedAuthority(role)));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
