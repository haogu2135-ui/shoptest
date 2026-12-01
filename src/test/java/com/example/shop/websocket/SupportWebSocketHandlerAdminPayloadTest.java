package com.example.shop.websocket;

import com.example.shop.entity.SupportMessage;
import com.example.shop.entity.SupportSession;
import com.example.shop.repository.UserMapper;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SupportService;
import com.example.shop.service.SupportWebSocketTicketService;
import com.example.shop.service.TokenBlacklistService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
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
    private final SupportWebSocketHandler handler = new SupportWebSocketHandler(
            mock(TokenBlacklistService.class),
            mock(UserMapper.class),
            mock(AdminRoleService.class),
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
        WebSocketSession adminSocket = mock(WebSocketSession.class);
        when(adminSocket.isOpen()).thenReturn(true);
        when(adminSocket.getAttributes()).thenReturn(new ConcurrentHashMap<>());
        WebSocketSession customerSocket = mock(WebSocketSession.class);
        when(customerSocket.isOpen()).thenReturn(true);
        when(customerSocket.getAttributes()).thenReturn(new ConcurrentHashMap<>());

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
