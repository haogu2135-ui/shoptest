package com.example.shop.service;

import com.example.shop.security.JwtService;
import com.example.shop.security.UserDetailsImpl;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

@Service
@Slf4j
public class SupportWebSocketTicketService {
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final int TICKET_BYTES = 32;
    private static final long DEFAULT_TICKET_TTL_MS = 60_000L;
    private static final long MIN_TICKET_TTL_MS = 5_000L;
    private static final long MAX_TICKET_TTL_MS = 300_000L;
    private static final int DEFAULT_MAX_LOCAL_TICKETS = 10_000;
    private static final int MAX_TICKET_CHARS = 128;
    private static final String BEARER_PREFIX = "Bearer ";
    private static final String REDIS_TICKET_PREFIX = "shop:ws-ticket:";
    private static final char[] HEX_DIGITS = "0123456789abcdef".toCharArray();
    private static final RedisScript<String> CONSUME_TICKET_SCRIPT = consumeTicketScript();

    private final RuntimeConfigService runtimeConfig;
    private final JwtService jwtService;
    private final ObjectProvider<StringRedisTemplate> redisTemplateProvider;
    private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();

    public SupportWebSocketTicketService(RuntimeConfigService runtimeConfig, JwtService jwtService) {
        this(runtimeConfig, jwtService, null);
    }

    @Autowired
    public SupportWebSocketTicketService(RuntimeConfigService runtimeConfig,
                                         JwtService jwtService,
                                         ObjectProvider<StringRedisTemplate> redisTemplateProvider) {
        this.runtimeConfig = runtimeConfig;
        this.jwtService = jwtService;
        this.redisTemplateProvider = redisTemplateProvider;
    }

    public Ticket issue(UserDetailsImpl user, String authorizationHeader) {
        if (user == null || user.getId() == null) {
            throw new IllegalArgumentException("Authenticated user is required");
        }
        long now = System.currentTimeMillis();
        long ttlMs = ticketTtlMs();
        String value = newTicketValue();
        Ticket ticket = new Ticket(value, user.getId(), tokenJtiFrom(authorizationHeader), now + ttlMs);
        String ticketHash = sha256Hex(value);

        StringRedisTemplate redis = safeRedisTemplate();
        if (redis != null) {
            try {
                redis.opsForValue().set(
                        REDIS_TICKET_PREFIX + ticketHash,
                        encodeTicket(ticket),
                        ttlMs,
                        TimeUnit.MILLISECONDS);
                return ticket;
            } catch (RuntimeException ex) {
                log.warn("Redis WebSocket ticket write failed; falling back to bounded local store", ex);
            }
        }

        cleanupExpired(now);
        enforceLocalTicketCap();
        tickets.put(ticketHash, ticket);
        return ticket;
    }

    public Ticket consume(String value) {
        String normalized = normalizeTicket(value);
        if (normalized == null) {
            return null;
        }
        long now = System.currentTimeMillis();
        String ticketHash = sha256Hex(normalized);

        StringRedisTemplate redis = safeRedisTemplate();
        if (redis != null) {
            try {
                String raw = redis.execute(CONSUME_TICKET_SCRIPT, List.of(REDIS_TICKET_PREFIX + ticketHash));
                if (raw != null && !raw.isBlank()) {
                    Ticket redisTicket = decodeTicket(normalized, raw);
                    if (redisTicket != null && !redisTicket.isExpired(now)) {
                        return redisTicket;
                    }
                    return null;
                }
            } catch (RuntimeException ex) {
                log.warn("Redis WebSocket ticket consume failed; checking local fallback store", ex);
            }
        }

        Ticket ticket = tickets.remove(ticketHash);
        if (ticket == null || ticket.isExpired(now)) {
            return null;
        }
        return ticket;
    }

    int pendingTicketCount() {
        cleanupExpired(System.currentTimeMillis());
        return tickets.size();
    }

    private void cleanupExpired(long now) {
        for (Map.Entry<String, Ticket> entry : tickets.entrySet()) {
            Ticket ticket = entry.getValue();
            if (ticket.isExpired(now)) {
                tickets.remove(entry.getKey(), ticket);
            }
        }
    }

    private void enforceLocalTicketCap() {
        int cap = maxLocalTickets();
        int overflow = tickets.size() - cap + 1;
        if (overflow <= 0) {
            return;
        }
        List<Map.Entry<String, Ticket>> candidates = new ArrayList<>(tickets.entrySet());
        candidates.sort(Comparator.comparingLong(entry -> entry.getValue() == null ? Long.MIN_VALUE : entry.getValue().getExpiresAtMillis()));
        int removeCount = Math.min(overflow, candidates.size());
        for (int index = 0; index < removeCount; index++) {
            Map.Entry<String, Ticket> victim = candidates.get(index);
            tickets.remove(victim.getKey(), victim.getValue());
        }
    }

    private int maxLocalTickets() {
        int configured = runtimeConfig == null
                ? DEFAULT_MAX_LOCAL_TICKETS
                : runtimeConfig.getInt("support.websocket.max-local-tickets", DEFAULT_MAX_LOCAL_TICKETS);
        return Math.max(10, Math.min(configured, 100_000));
    }

    private long ticketTtlMs() {
        long configured = runtimeConfig == null
                ? DEFAULT_TICKET_TTL_MS
                : runtimeConfig.getLong("support.websocket.ticket-ttl-ms", DEFAULT_TICKET_TTL_MS);
        return Math.max(MIN_TICKET_TTL_MS, Math.min(configured, MAX_TICKET_TTL_MS));
    }

    private StringRedisTemplate safeRedisTemplate() {
        if (redisTemplateProvider == null) {
            return null;
        }
        try {
            return redisTemplateProvider.getIfAvailable();
        } catch (RuntimeException ex) {
            log.warn("Redis template lookup failed for WebSocket tickets; using local fallback", ex);
            return null;
        }
    }

    private static RedisScript<String> consumeTicketScript() {
        DefaultRedisScript<String> script = new DefaultRedisScript<>();
        script.setScriptText("local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]); end; return value");
        script.setResultType(String.class);
        return script;
    }

    private String encodeTicket(Ticket ticket) {
        String safeJti = ticket.getTokenJti() == null ? "" : ticket.getTokenJti().replace("\n", "").trim();
        return ticket.getUserId() + "\n" + safeJti + "\n" + ticket.getExpiresAtMillis();
    }

    private Ticket decodeTicket(String value, String raw) {
        String[] parts = raw.split("\n", -1);
        if (parts.length < 3) {
            return null;
        }
        try {
            Long userId = Long.valueOf(parts[0].trim());
            String tokenJti = parts[1].trim().isEmpty() ? null : parts[1].trim();
            long expiresAtMillis = Long.parseLong(parts[2].trim());
            return new Ticket(value, userId, tokenJti, expiresAtMillis);
        } catch (NumberFormatException ex) {
            log.debug("Ignoring malformed Redis WebSocket ticket payload", ex);
            return null;
        }
    }

    static String redisKeyForTicket(String ticketValue) {
        return REDIS_TICKET_PREFIX + sha256Hex(ticketValue.trim());
    }

    private static String sha256Hex(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte item : digest) {
                int unsigned = item & 0xff;
                hex.append(HEX_DIGITS[unsigned >>> 4]);
                hex.append(HEX_DIGITS[unsigned & 0x0f]);
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is unavailable", ex);
        }
    }

    private String newTicketValue() {
        byte[] bytes = new byte[TICKET_BYTES];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private String tokenJtiFrom(String authorizationHeader) {
        String token = bearerToken(authorizationHeader);
        if (token == null) {
            return null;
        }
        try {
            return jwtService.extractJti(token);
        } catch (RuntimeException e) {
            return null;
        }
    }

    private String bearerToken(String authorizationHeader) {
        if (authorizationHeader == null || authorizationHeader.isBlank()) {
            return null;
        }
        String normalized = authorizationHeader.trim();
        if (normalized.startsWith(BEARER_PREFIX)) {
            normalized = normalized.substring(BEARER_PREFIX.length()).trim();
        }
        return normalized.isEmpty() ? null : normalized;
    }

    private String normalizeTicket(String value) {
        if (value == null) {
            return null;
        }
        String normalized = value.trim();
        if (normalized.isEmpty() || normalized.length() > MAX_TICKET_CHARS) {
            return null;
        }
        return normalized;
    }

    public static final class Ticket {
        private final String value;
        private final Long userId;
        private final String tokenJti;
        private final long expiresAtMillis;

        public Ticket(String value, Long userId, String tokenJti, long expiresAtMillis) {
            this.value = value;
            this.userId = userId;
            this.tokenJti = tokenJti;
            this.expiresAtMillis = expiresAtMillis;
        }

        public String getValue() {
            return value;
        }

        public Long getUserId() {
            return userId;
        }

        public String getTokenJti() {
            return tokenJti;
        }

        public long getExpiresAtMillis() {
            return expiresAtMillis;
        }

        public long expiresInMillis(long now) {
            return Math.max(0L, expiresAtMillis - now);
        }

        private boolean isExpired(long now) {
            return expiresAtMillis <= now;
        }
    }
}
