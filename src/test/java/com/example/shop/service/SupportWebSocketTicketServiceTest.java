package com.example.shop.service;

import com.example.shop.security.JwtService;
import com.example.shop.security.UserDetailsImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatchers;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SupportWebSocketTicketServiceTest {
    private final RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
    private final JwtService jwtService = mock(JwtService.class);
    private final SupportWebSocketTicketService service = new SupportWebSocketTicketService(runtimeConfig, jwtService);

    @BeforeEach
    void setUp() {
        when(runtimeConfig.getLong("support.websocket.ticket-ttl-ms", 60_000L)).thenReturn(10_000L);
    }

    @Test
    void issuedTicketIsOpaqueSingleUseAndCarriesTokenJti() {
        when(jwtService.extractJti("jwt-token")).thenReturn("jti-1");

        SupportWebSocketTicketService.Ticket issued = service.issue(user(), "Bearer jwt-token");
        SupportWebSocketTicketService.Ticket consumed = service.consume(issued.getValue());

        assertNotNull(issued.getValue());
        assertTrue(issued.getValue().length() >= 32);
        assertEquals(12L, consumed.getUserId());
        assertEquals("jti-1", consumed.getTokenJti());
        assertTrue(consumed.expiresInMillis(System.currentTimeMillis()) > 0);
        assertNull(service.consume(issued.getValue()));
        assertEquals(0, service.pendingTicketCount());
    }

    @Test
    void blankOrUnknownTicketCannotAuthenticate() {
        assertNull(service.consume(null));
        assertNull(service.consume("   "));
        assertNull(service.consume("missing-ticket"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void storesAndAtomicallyConsumesTicketInRedisWhenAvailable() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        ObjectProvider<StringRedisTemplate> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(redis);
        when(redis.opsForValue()).thenReturn(ops);
        when(jwtService.extractJti("jwt-token")).thenReturn("jti-redis");
        SupportWebSocketTicketService redisService = new SupportWebSocketTicketService(runtimeConfig, jwtService, provider);

        SupportWebSocketTicketService.Ticket issued = redisService.issue(user(), "Bearer jwt-token");
        assertEquals(0, redisService.pendingTicketCount());

        ArgumentCaptor<String> payloadCaptor = ArgumentCaptor.forClass(String.class);
        String expectedKey = SupportWebSocketTicketService.redisKeyForTicket(issued.getValue());
        verify(ops).set(eq(expectedKey), payloadCaptor.capture(), eq(10_000L), eq(TimeUnit.MILLISECONDS));

        when(redis.execute(ArgumentMatchers.<RedisScript<String>>any(), eq(List.of(expectedKey))))
                .thenReturn(payloadCaptor.getValue(), (String) null);

        SupportWebSocketTicketService.Ticket consumed = redisService.consume(issued.getValue());
        assertNotNull(consumed);
        assertEquals(12L, consumed.getUserId());
        assertEquals("jti-redis", consumed.getTokenJti());
        assertNull(redisService.consume(issued.getValue()));
    }

    @Test
    void localFallbackEnforcesMaxTicketCap() {
        when(runtimeConfig.getInt("support.websocket.max-local-tickets", 10_000)).thenReturn(10);
        for (int i = 0; i < 15; i++) {
            service.issue(user(), null);
        }
        assertTrue(service.pendingTicketCount() <= 10);
    }

    private UserDetailsImpl user() {
        return new UserDetailsImpl(
                12L,
                "mia",
                "mia@example.com",
                "ACTIVE",
                "encoded-password",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
    }
}
