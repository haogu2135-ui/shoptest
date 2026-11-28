package com.example.shop.controller;

import com.example.shop.entity.User;
import com.example.shop.security.JwtService;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.ClientIpResolver;
import com.example.shop.service.EmailLoginService;
import com.example.shop.service.IpBlacklistService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.TokenBlacklistService;
import com.example.shop.service.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.AuthenticationManager;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class LoginControllerRefreshTest {
    private UserService userService;
    private JwtService jwtService;
    private SecurityAuditLogService auditLogService;
    private IpBlacklistService ipBlacklistService;
    private TokenBlacklistService tokenBlacklistService;
    private LoginController controller;

    @BeforeEach
    void setUp() {
        userService = mock(UserService.class);
        jwtService = mock(JwtService.class);
        auditLogService = mock(SecurityAuditLogService.class);
        ipBlacklistService = mock(IpBlacklistService.class);
        tokenBlacklistService = mock(TokenBlacklistService.class);
        controller = new LoginController(
                mock(AuthenticationManager.class),
                userService,
                jwtService,
                auditLogService,
                mock(EmailLoginService.class),
                ipBlacklistService,
                tokenBlacklistService,
                mock(ClientIpResolver.class));
    }

    @Test
    void refreshTestsAndClientUseCurrentRefreshEndpoint() throws Exception {
        String controllerSource = Files.readString(Path.of("src/main/java/com/example/shop/controller/LoginController.java"));
        String frontendApi = Files.readString(Path.of("frontend/src/api/core.ts"));

        assertFalse(Files.exists(Path.of("src/test/java/com/example/shop/controller/AuthControllerTest.java")));
        assertFalse(controllerSource.contains("/api/auth/refresh-token"));
        assertFalse(frontendApi.contains("/api/auth/refresh-token"));
        assertTrue(controllerSource.contains("@PostMapping(\"/refresh\")"));
        assertTrue(frontendApi.contains("api.post<AuthSessionResponse>('/auth/refresh'"));
    }

    @Test
    void refreshTokenConsumesOldTokenAndIssuesRotatedSession() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        User user = user();

        when(tokenBlacklistService.consumeRefreshTokenRecord("refresh-old"))
                .thenReturn(new TokenBlacklistService.RefreshTokenRecord("mia", System.currentTimeMillis()));
        when(userService.findByUsernameOrPhoneOrEmail("mia")).thenReturn(user);
        when(jwtService.generateToken(any(UserDetailsImpl.class))).thenReturn("access-new");
        when(tokenBlacklistService.generateRefreshToken()).thenReturn("refresh-new");

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "  refresh-old\n"), request);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        Map<?, ?> body = (Map<?, ?>) response.getBody();
        assertEquals("access-new", body.get("token"));
        assertEquals("refresh-new", body.get("refreshToken"));
        assertEquals(7L, body.get("id"));
        assertEquals("mia", body.get("username"));
        assertFalse(body.containsKey("email"));
        assertFalse(body.containsKey("phone"));
        assertEquals("ADMIN", body.get("role"));
        assertEquals("SUPER_ADMIN", body.get("roleCode"));
        verify(tokenBlacklistService).consumeRefreshTokenRecord("refresh-old");
        verify(tokenBlacklistService).storeRefreshToken("refresh-new", "mia");
    }

    @Test
    void refreshTokenOmitsRoleCodeForNonAdminUser() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        User user = user();
        user.setRole("USER");
        user.setRoleCode("SUPER_ADMIN");

        when(tokenBlacklistService.consumeRefreshTokenRecord("refresh-old"))
                .thenReturn(new TokenBlacklistService.RefreshTokenRecord("mia", System.currentTimeMillis()));
        when(userService.findByUsernameOrPhoneOrEmail("mia")).thenReturn(user);
        when(jwtService.generateToken(any(UserDetailsImpl.class))).thenReturn("access-new");
        when(tokenBlacklistService.generateRefreshToken()).thenReturn("refresh-new");

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "refresh-old"), request);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        Map<?, ?> body = (Map<?, ?>) response.getBody();
        assertEquals("USER", body.get("role"));
        assertFalse(body.containsKey("roleCode"));
        verify(tokenBlacklistService).storeRefreshToken("refresh-new", "mia");
    }

    @Test
    void refreshTokenReturnsServiceUnavailableWhenReplacementCannotBeStored() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        User user = user();

        when(tokenBlacklistService.consumeRefreshTokenRecord("refresh-old"))
                .thenReturn(new TokenBlacklistService.RefreshTokenRecord("mia", System.currentTimeMillis()));
        when(userService.findByUsernameOrPhoneOrEmail("mia")).thenReturn(user);
        when(jwtService.generateToken(any(UserDetailsImpl.class))).thenReturn("access-new");
        when(tokenBlacklistService.generateRefreshToken()).thenReturn("refresh-new");
        doThrow(new IllegalStateException("Refresh token store is unavailable"))
                .when(tokenBlacklistService).storeRefreshToken("refresh-new", "mia");

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "refresh-old"), request);

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, response.getStatusCode());
        assertEquals("REFRESH_SERVICE_UNAVAILABLE", ((Map<?, ?>) response.getBody()).get("code"));
        verify(tokenBlacklistService).storeRefreshToken("refresh-new", "mia");
    }

    @Test
    void refreshTokenRejectsInvalidOrConsumedToken() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        when(tokenBlacklistService.consumeRefreshTokenRecord("missing-token")).thenReturn(null);

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "missing-token"), request);

        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
        assertEquals("Invalid or expired refresh token", ((Map<?, ?>) response.getBody()).get("error"));
        verifyNoInteractions(userService);
        verify(tokenBlacklistService, never()).generateRefreshToken();
        verify(auditLogService).record(eq("TOKEN_REFRESH"), eq("FAILURE"),
                isNull(), isNull(), isNull(), eq("USER"), isNull(), eq(request),
                eq("Invalid or expired refresh token"), isNull());
        verify(ipBlacklistService).recordLoginFailure(request, "Invalid or expired refresh token");
    }

    @Test
    void refreshTokenRejectsMissingUserWithUnifiedErrorAndFailureTracking() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        when(tokenBlacklistService.consumeRefreshTokenRecord("refresh-ghost"))
                .thenReturn(new TokenBlacklistService.RefreshTokenRecord("ghost", System.currentTimeMillis()));
        when(userService.findByUsernameOrPhoneOrEmail("ghost")).thenReturn(null);

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "refresh-ghost"), request);

        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
        assertEquals("Invalid or expired refresh token", ((Map<?, ?>) response.getBody()).get("error"));
        verify(tokenBlacklistService, never()).generateRefreshToken();
        verify(auditLogService).record(eq("TOKEN_REFRESH"), eq("FAILURE"),
                isNull(), eq("ghost"), isNull(), eq("USER"), isNull(), eq(request),
                eq("Refresh token user not found"), isNull());
        verify(ipBlacklistService).recordLoginFailure(request, "Invalid or expired refresh token");
    }

    @Test
    void refreshTokenRejectsTokenIssuedBeforePasswordChange() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        User user = user();
        user.setPasswordChangedAt(LocalDateTime.now());
        long beforePasswordChange = System.currentTimeMillis() - 60_000L;

        when(tokenBlacklistService.consumeRefreshTokenRecord("refresh-old"))
                .thenReturn(new TokenBlacklistService.RefreshTokenRecord("mia", beforePasswordChange));
        when(userService.findByUsernameOrPhoneOrEmail("mia")).thenReturn(user);

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "refresh-old"), request);

        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
        assertEquals("Invalid or expired refresh token", ((Map<?, ?>) response.getBody()).get("error"));
        verify(tokenBlacklistService).revokeRefreshToken("refresh-old");
        verify(auditLogService).record(eq("TOKEN_REFRESH"), eq("BLOCKED"),
                eq(7L), eq("mia"), eq("ADMIN"), eq("USER"), eq(7L), eq(request),
                eq("Token refresh blocked after password change"), isNull());
        verify(jwtService, never()).generateToken(any(UserDetailsImpl.class));
        verify(tokenBlacklistService, never()).generateRefreshToken();
        verify(tokenBlacklistService, never()).storeRefreshToken(any(), any());
    }

    @Test
    void refreshTokenAllowsTokenIssuedAfterPasswordChange() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        User user = user();
        user.setPasswordChangedAt(LocalDateTime.now().minusMinutes(5));

        when(tokenBlacklistService.consumeRefreshTokenRecord("refresh-fresh"))
                .thenReturn(new TokenBlacklistService.RefreshTokenRecord("mia", System.currentTimeMillis()));
        when(userService.findByUsernameOrPhoneOrEmail("mia")).thenReturn(user);
        when(jwtService.generateToken(any(UserDetailsImpl.class))).thenReturn("access-new");
        when(tokenBlacklistService.generateRefreshToken()).thenReturn("refresh-new");

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "refresh-fresh"), request);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        verify(tokenBlacklistService).storeRefreshToken("refresh-new", "mia");
    }

    @Test
    void refreshTokenRejectsInactiveUserAndDoesNotIssueReplacementTokens() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        User user = user();
        user.setStatus("BANNED");

        when(tokenBlacklistService.consumeRefreshTokenRecord("refresh-old"))
                .thenReturn(new TokenBlacklistService.RefreshTokenRecord("mia", System.currentTimeMillis()));
        when(userService.findByUsernameOrPhoneOrEmail("mia")).thenReturn(user);

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "refresh-old"), request);

        assertEquals(HttpStatus.FORBIDDEN, response.getStatusCode());
        Map<?, ?> body = (Map<?, ?>) response.getBody();
        assertEquals("Account is disabled", body.get("error"));
        assertEquals("ACCOUNT_DISABLED", body.get("code"));
        verify(tokenBlacklistService).revokeRefreshToken("refresh-old");
        verify(jwtService, never()).generateToken(any(UserDetailsImpl.class));
        verify(tokenBlacklistService, never()).generateRefreshToken();
        verify(tokenBlacklistService, never()).storeRefreshToken(any(), any());
    }

    @Test
    void refreshTokenRejectsLegacyNullStatusUserAndDoesNotIssueReplacementTokens() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/auth/refresh");
        User user = user();
        user.setStatus(null);

        when(tokenBlacklistService.consumeRefreshTokenRecord("refresh-old"))
                .thenReturn(new TokenBlacklistService.RefreshTokenRecord("mia", System.currentTimeMillis()));
        when(userService.findByUsernameOrPhoneOrEmail("mia")).thenReturn(user);

        ResponseEntity<?> response = controller.refreshToken(Map.of("refreshToken", "refresh-old"), request);

        assertEquals(HttpStatus.FORBIDDEN, response.getStatusCode());
        Map<?, ?> body = (Map<?, ?>) response.getBody();
        assertEquals("Account is disabled", body.get("error"));
        assertEquals("ACCOUNT_DISABLED", body.get("code"));
        verify(tokenBlacklistService).revokeRefreshToken("refresh-old");
        verify(jwtService, never()).generateToken(any(UserDetailsImpl.class));
        verify(tokenBlacklistService, never()).generateRefreshToken();
        verify(tokenBlacklistService, never()).storeRefreshToken(any(), any());
    }

    @Test
    void refreshTokenRequiresTokenValue() {
        ResponseEntity<?> response = controller.refreshToken(null, new MockHttpServletRequest("POST", "/auth/refresh"));

        assertEquals(HttpStatus.BAD_REQUEST, response.getStatusCode());
        assertEquals("refreshToken is required", ((Map<?, ?>) response.getBody()).get("error"));
        verifyNoInteractions(tokenBlacklistService);
    }

    private User user() {
        User user = new User();
        user.setId(7L);
        user.setUsername("mia");
        user.setPassword("encoded-password");
        user.setEmail("mia@example.com");
        user.setPhone("5550100");
        user.setRole("ADMIN");
        user.setRoleCode("SUPER_ADMIN");
        user.setStatus("ACTIVE");
        return user;
    }
}
