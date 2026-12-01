package com.example.shop.websocket;

import com.example.shop.entity.SupportMessage;
import com.example.shop.entity.SupportSession;
import com.example.shop.entity.User;
import com.example.shop.repository.UserMapper;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SupportService;
import com.example.shop.service.SupportWebSocketTicketService;
import com.example.shop.service.TokenBlacklistService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SupportWebSocketHandlerAdminPayloadTest {
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final UserMapper userMapper = mock(UserMapper.class);
    private final AdminRoleService adminRoleService = mock(AdminRoleService.class);
    private final SupportWebSocketHandler handler = new SupportWebSocketHandler(
            mock(TokenBlacklistService.class),
            userMapper,
            adminRoleService,
            mock(SupportService.class),
            mock(SecurityAuditLogService.class),
            objectMapper,
            mock(RuntimeConfigService.class),
            mock(SupportWebSocketTicketService.class)
    );

    @Test
    void adminSessionBroadcastDoesNotExposeInternalContextKey() throws Exception {
        Map<?, ?> payload = invokeAdminPayload("SESSION_UPDATED", null, supportSession());

        assertNoContextKey((Map<?, ?>) payload.get("session"));
    }

    @Test
    void adminMessageBroadcastDoesNotExposeInternalContextKey() throws Exception {
        Map<?, ?> payload = invokeAdminPayload("MESSAGE", supportMessage(), supportSession());

        assertNoContextKey((Map<?, ?>) payload.get("session"));
        assertNotNull(payload.get("message"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void broadcastMessagePushesToAdminsAlwaysAndOnlyDefaultSessionsToCustomerSockets() throws Exception {
        User adminUser = new User();
        adminUser.setId(7L);
        adminUser.setRole("ADMIN");
        adminUser.setStatus("ACTIVE");
        when(userMapper.findById(7L)).thenReturn(adminUser);
        when(adminRoleService.canAccess(7L, "/admin/support")).thenReturn(true);

        User customerUser = new User();
        customerUser.setId(42L);
        customerUser.setRole("USER");
        customerUser.setStatus("ACTIVE");
        when(userMapper.findById(42L)).thenReturn(customerUser);

        WebSocketSession adminSocket = mock(WebSocketSession.class);
        when(adminSocket.isOpen()).thenReturn(true);
        Map<String, Object> adminAttrs = new ConcurrentHashMap<>();
        adminAttrs.put("userId", 7L);
        adminAttrs.put("role", "ADMIN");
        adminAttrs.put("authenticatedAtMillis", System.currentTimeMillis());
        when(adminSocket.getAttributes()).thenReturn(adminAttrs);

        WebSocketSession customerSocket = mock(WebSocketSession.class);
        when(customerSocket.isOpen()).thenReturn(true);
        Map<String, Object> customerAttrs = new ConcurrentHashMap<>();
        customerAttrs.put("userId", 42L);
        customerAttrs.put("role", "USER");
        customerAttrs.put("authenticatedAtMillis", System.currentTimeMillis());
        when(customerSocket.getAttributes()).thenReturn(customerAttrs);

        Field adminField = SupportWebSocketHandler.class.getDeclaredField("adminSessions");
        adminField.setAccessible(true);
        ((Set<WebSocketSession>) adminField.get(handler)).add(adminSocket);

        Field userField = SupportWebSocketHandler.class.getDeclaredField("userSessions");
        userField.setAccessible(true);
        ((Map<Long, Set<WebSocketSession>>) userField.get(handler))
                .put(42L, ConcurrentHashMap.newKeySet());
        ((Map<Long, Set<WebSocketSession>>) userField.get(handler)).get(42L).add(customerSocket);

        // Guest-order session must notify admin socket but NOT authenticated customer socket
        handler.broadcastMessage(supportMessage(), supportSession());
        verify(adminSocket).sendMessage(any(TextMessage.class));
        verify(customerSocket, never()).sendMessage(any(TextMessage.class));

        // Default user session (null contextKey) must notify BOTH customer and admin sockets
        SupportSession defaultSession = supportSession();
        defaultSession.setContextKey(null);
        handler.broadcastMessage(supportMessage(), defaultSession);
        verify(customerSocket).sendMessage(any(TextMessage.class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void broadcastClosesAndSkipsRevokedOrPasswordChangedAdminSockets() throws Exception {
        User demotedAdmin = new User();
        demotedAdmin.setId(9L);
        demotedAdmin.setRole("ADMIN");
        demotedAdmin.setStatus("ACTIVE");
        demotedAdmin.setPasswordChangedAt(LocalDateTime.now().plusMinutes(1));
        when(userMapper.findById(9L)).thenReturn(demotedAdmin);
        when(adminRoleService.canAccess(9L, "/admin/support")).thenReturn(false);

        WebSocketSession revokedAdminSocket = mock(WebSocketSession.class);
        when(revokedAdminSocket.isOpen()).thenReturn(true);
        Map<String, Object> attrs = new ConcurrentHashMap<>();
        attrs.put("userId", 9L);
        attrs.put("role", "ADMIN");
        attrs.put("authenticatedAtMillis", System.currentTimeMillis() - 60_000L);
        when(revokedAdminSocket.getAttributes()).thenReturn(attrs);

        Field adminField = SupportWebSocketHandler.class.getDeclaredField("adminSessions");
        adminField.setAccessible(true);
        ((Set<WebSocketSession>) adminField.get(handler)).add(revokedAdminSocket);

        handler.broadcastMessage(supportMessage(), supportSession());

        verify(revokedAdminSocket, never()).sendMessage(any(TextMessage.class));
        verify(revokedAdminSocket).close(any(CloseStatus.class));
    }

    @SuppressWarnings("unchecked")
    private Map<?, ?> invokeAdminPayload(String type, SupportMessage message, SupportSession session) throws Exception {
        Method method = SupportWebSocketHandler.class.getDeclaredMethod(
                "adminPayload",
                String.class,
                SupportMessage.class,
                SupportSession.class
        );
        method.setAccessible(true);
        Object payload = method.invoke(handler, type, message, session);
        return objectMapper.convertValue(payload, Map.class);
    }

    private void assertNoContextKey(Map<?, ?> serializedSession) {
        assertNotNull(serializedSession);
        assertFalse(serializedSession.containsKey("contextKey"));
    }

    private SupportSession supportSession() {
        SupportSession session = new SupportSession();
        session.setId(55L);
        session.setUserId(42L);
        session.setAssignedAdminId(7L);
        session.setContextKey("guest-order:so202606030001");
        session.setStatus("OPEN");
        session.setUsername("Guest Buyer");
        session.setUnreadByAdmin(2);
        return session;
    }

    private SupportMessage supportMessage() {
        SupportMessage message = new SupportMessage();
        message.setId(91L);
        message.setSessionId(55L);
        message.setSenderRole("USER");
        message.setSenderName("Guest Buyer");
        message.setContent("hello");
        return message;
    }
}
