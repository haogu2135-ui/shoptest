package com.example.shop.service;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.core.Cursor;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.ScanOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.test.util.ReflectionTestUtils;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TokenBlacklistServiceTest {

    @Test
    void refreshTokensStoreAndConsumeUsernameWithoutJpaRefreshTokenEntity() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOperations = mockValueOperations();
        when(redis.opsForValue()).thenReturn(valueOperations);
        String hashedKey = TokenBlacklistService.refreshTokenRedisKey("refresh-token");
        assertFalse(hashedKey.contains("refresh-token"));
        assertTrue(hashedKey.matches("refresh:[0-9a-f]{64}"));
        when(redis.execute(
                anyRedisScript(),
                org.mockito.ArgumentMatchers.eq(List.of(hashedKey))))
                .thenReturn("mia");
        TokenBlacklistService service = new TokenBlacklistService(redisProvider(redis), mock(RuntimeConfigService.class), mock(ClientIpResolver.class));

        service.storeRefreshToken("refresh-token", "mia");
        String username = service.consumeRefreshToken("refresh-token");

        assertEquals("mia", username);
        ArgumentCaptor<String> storedPayload = ArgumentCaptor.forClass(String.class);
        verify(valueOperations).set(eq(hashedKey), storedPayload.capture(), eq(7L), eq(TimeUnit.DAYS));
        assertTrue(storedPayload.getValue().startsWith("mia\n"));
        TokenBlacklistService.RefreshTokenRecord parsed =
                TokenBlacklistService.parseRefreshTokenPayload(storedPayload.getValue());
        assertEquals("mia", parsed.getUsername());
        assertTrue(parsed.getIssuedAtMillis() != null && parsed.getIssuedAtMillis() > 0L);
        verify(redis).execute(anyRedisScript(), org.mockito.ArgumentMatchers.eq(List.of(hashedKey)));
        verify(redis, never()).delete(hashedKey);
        assertFalse(Files.exists(Path.of("src/main/java/com/example/shop/entity/RefreshToken.java")));
        assertFalse(Files.exists(Path.of("src/main/java/com/example/shop/service/RefreshTokenService.java")));
    }

    @Test
    void consumeRefreshTokenRecordParsesTimestampedAndLegacyPayloads() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        when(redis.execute(anyRedisScript(), eq(List.of(TokenBlacklistService.refreshTokenRedisKey("timestamped")))))
                .thenReturn("mia\n1700000000123");
        when(redis.execute(anyRedisScript(), eq(List.of(TokenBlacklistService.refreshTokenRedisKey("legacy")))))
                .thenReturn("mia");
        TokenBlacklistService service = new TokenBlacklistService(
                redisProvider(redis), mock(RuntimeConfigService.class), mock(ClientIpResolver.class));

        TokenBlacklistService.RefreshTokenRecord timestamped = service.consumeRefreshTokenRecord("timestamped");
        TokenBlacklistService.RefreshTokenRecord legacy = service.consumeRefreshTokenRecord("legacy");

        assertEquals("mia", timestamped.getUsername());
        assertEquals(1700000000123L, timestamped.getIssuedAtMillis());
        assertEquals("mia", legacy.getUsername());
        assertNull(legacy.getIssuedAtMillis());
    }

    @Test
    void refreshTokenStoreFailsClosedWhenRedisIsUnavailable() {
        TokenBlacklistService service = new TokenBlacklistService(
                redisProvider(null), mock(RuntimeConfigService.class), mock(ClientIpResolver.class));

        assertThrows(IllegalStateException.class,
                () -> service.storeRefreshToken("refresh-token", "mia"));
    }

    @Test
    void refreshTokenStoreFailsClosedWhenRedisWriteFails() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOperations = mockValueOperations();
        when(redis.opsForValue()).thenReturn(valueOperations);
        org.mockito.Mockito.doThrow(new RuntimeException("redis unavailable"))
                .when(valueOperations)
                .set(eq(TokenBlacklistService.refreshTokenRedisKey("refresh-token")), anyString(), eq(7L), eq(TimeUnit.DAYS));
        TokenBlacklistService service = new TokenBlacklistService(
                redisProvider(redis), mock(RuntimeConfigService.class), mock(ClientIpResolver.class));

        assertThrows(IllegalStateException.class,
                () -> service.storeRefreshToken("refresh-token", "mia"));
    }

    @Test
    void blacklistedAccessTokenFallsBackToLocalStoreWhenRedisIsUnavailable() {
        ObjectProvider<StringRedisTemplate> redisProvider = redisProvider(null);
        TokenBlacklistService service = new TokenBlacklistService(redisProvider, mock(RuntimeConfigService.class), mock(ClientIpResolver.class));

        service.blacklistAccessToken("access-jti", TimeUnit.MINUTES.toMillis(5));

        assertTrue(service.isAccessTokenBlacklisted("access-jti"));
    }

    @Test
    void blacklistedAccessTokenRemainsLocalWhenRedisLaterBecomesUnavailable() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOperations = mockValueOperations();
        when(redis.opsForValue()).thenReturn(valueOperations);
        ObjectProvider<StringRedisTemplate> redisProvider = redisProvider(redis, null);
        TokenBlacklistService service = new TokenBlacklistService(redisProvider, mock(RuntimeConfigService.class), mock(ClientIpResolver.class));

        service.blacklistAccessToken("access-jti", TimeUnit.MINUTES.toMillis(5));

        assertTrue(service.isAccessTokenBlacklisted("access-jti"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void revokedRefreshTokenCannotBeConsumedWhenRedisDeleteFails() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        String hashedKey = TokenBlacklistService.refreshTokenRedisKey("refresh-token");
        when(redis.delete(hashedKey)).thenThrow(new RuntimeException("redis unavailable"));
        ObjectProvider<StringRedisTemplate> redisProvider = redisProvider(redis);
        TokenBlacklistService service = new TokenBlacklistService(redisProvider, mock(RuntimeConfigService.class), mock(ClientIpResolver.class));

        service.revokeRefreshToken("refresh-token");

        assertNull(service.consumeRefreshToken("refresh-token"));
        ConcurrentMap<String, Long> refreshEntries =
                (ConcurrentMap<String, Long>) ReflectionTestUtils.getField(service, "localRefreshTokenRevocations");
        assertEquals(1, refreshEntries.size());
        assertFalse(refreshEntries.containsKey("refresh-token"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void revokeRefreshTokenAvoidsLocalHeapGrowthWhenRedisDeleteSucceedsAndRejectsOversizedTokens() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        String hashedKey = TokenBlacklistService.refreshTokenRedisKey("refresh-token");
        when(redis.delete(hashedKey)).thenReturn(true);
        ObjectProvider<StringRedisTemplate> redisProvider = redisProvider(redis);
        TokenBlacklistService service = new TokenBlacklistService(redisProvider, mock(RuntimeConfigService.class), mock(ClientIpResolver.class));

        service.revokeRefreshToken("refresh-token");
        service.revokeRefreshToken("x".repeat(200));
        service.revokeRefreshToken("bad token with spaces!");
        assertNull(service.consumeRefreshToken("refresh-token"));

        ConcurrentMap<String, Long> refreshEntries =
                (ConcurrentMap<String, Long>) ReflectionTestUtils.getField(service, "localRefreshTokenRevocations");
        assertTrue(refreshEntries.isEmpty());
        verify(redis).delete(hashedKey);
        verify(redis, never()).opsForValue();
    }

    @Test
    @SuppressWarnings("unchecked")
    void scheduledCleanupRemovesExpiredLocalRevocationsAndKeepsActiveOnes() throws Exception {
        TokenBlacklistService service = new TokenBlacklistService(
                redisProvider(null), mock(RuntimeConfigService.class), mock(ClientIpResolver.class));
        long now = System.currentTimeMillis();
        ConcurrentMap<String, Long> accessEntries =
                (ConcurrentMap<String, Long>) ReflectionTestUtils.getField(service, "localAccessTokenBlacklist");
        ConcurrentMap<String, Long> refreshEntries =
                (ConcurrentMap<String, Long>) ReflectionTestUtils.getField(service, "localRefreshTokenRevocations");
        accessEntries.put("expired-access", now - 1);
        accessEntries.put("active-access", now + 60_000);
        refreshEntries.put("expired-refresh", now - 1);
        refreshEntries.put("active-refresh", now + 60_000);

        service.cleanupLocalRevocations();

        assertFalse(accessEntries.containsKey("expired-access"));
        assertTrue(accessEntries.containsKey("active-access"));
        assertFalse(refreshEntries.containsKey("expired-refresh"));
        assertTrue(refreshEntries.containsKey("active-refresh"));
    }

    @Test
    void localRevocationCleanupIsScheduled() throws Exception {
        String source = Files.readString(Path.of("src/main/java/com/example/shop/service/TokenBlacklistService.java"));

        assertTrue(source.contains("@Scheduled(fixedDelayString = \"${security.token-blacklist.cleanup-interval-ms:300000}\")"));
        assertTrue(source.contains("pruneExpiredEntries(localAccessTokenBlacklist, now);"));
        assertTrue(source.contains("pruneExpiredEntries(localRefreshTokenRevocations, now);"));
    }

    @Test
    void trustedIpSkipsIpRateLimitButStillEnforcesAccountLockout() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        ClientIpResolver clientIpResolver = mock(ClientIpResolver.class);
        when(clientIpResolver.normalizeIpAddress("129.146.180.88")).thenReturn("129.146.180.88");
        when(runtimeConfig.getString("security.ip-blacklist.trusted-ips", "127.0.0.1,::1,0:0:0:0:0:0:0:1"))
                .thenReturn("127.0.0.1,129.146.180.88");
        when(clientIpResolver.matchesAny("129.146.180.88", "127.0.0.1,129.146.180.88")).thenReturn(true);
        when(runtimeConfig.getInt("security.login.account-failure-threshold", 10)).thenReturn(2);
        when(runtimeConfig.getLong("security.login.account-lockout-minutes", 30L)).thenReturn(30L);
        TokenBlacklistService service = new TokenBlacklistService(redisProvider(null), runtimeConfig, clientIpResolver);

        service.recordLoginFailure("129.146.180.88", "demo@example.com");
        service.recordLoginFailure("129.146.180.88", "demo@example.com");

        assertFalse(service.isLoginRateLimited("129.146.180.88"));
        assertTrue(service.isAccountLocked("demo@example.com"));
    }

    @Test
    void findLoginIpFailuresScansRedisInsteadOfUsingKeys() throws Exception {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOperations = mockValueOperations();
        RedisConnection connection = mock(RedisConnection.class);
        Cursor<byte[]> cursor = mockCursor();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("security.ip-blacklist.redis-scan-count", 500)).thenReturn(2);
        when(runtimeConfig.getInt("security.ip-blacklist.login-failure-threshold", 5)).thenReturn(5);
        when(redis.opsForValue()).thenReturn(valueOperations);
        when(connection.scan(any(ScanOptions.class))).thenReturn(cursor);
        when(cursor.hasNext()).thenReturn(true, true, false);
        byte[] firstKey = "login:ip:203.0.113.10".getBytes(StandardCharsets.UTF_8);
        byte[] secondKey = "login:ip:203.0.113.11".getBytes(StandardCharsets.UTF_8);
        when(cursor.next()).thenReturn(firstKey, secondKey);
        when(valueOperations.get("login:ip:203.0.113.10")).thenReturn("6");
        when(valueOperations.get("login:ip:203.0.113.11")).thenReturn("2");
        when(redis.getExpire("login:ip:203.0.113.10", TimeUnit.SECONDS)).thenReturn(120L);
        when(redis.getExpire("login:ip:203.0.113.11", TimeUnit.SECONDS)).thenReturn(30L);
        runRedisCallback(redis, connection);
        TokenBlacklistService service = new TokenBlacklistService(redisProvider(redis), runtimeConfig, mock(ClientIpResolver.class));

        List<TokenBlacklistService.LoginIpFailureSnapshot> snapshots = service.findLoginIpFailures();

        assertEquals(2, snapshots.size());
        assertEquals("203.0.113.10", snapshots.get(0).getIpAddress());
        assertEquals(6, snapshots.get(0).getFailureCount());
        assertEquals(120L, snapshots.get(0).getTtlSeconds());
        assertTrue(snapshots.get(0).isLocked());
        assertEquals("203.0.113.11", snapshots.get(1).getIpAddress());
        assertEquals(2, snapshots.get(1).getFailureCount());
        assertEquals(30L, snapshots.get(1).getTtlSeconds());
        assertFalse(snapshots.get(1).isLocked());
        verify(redis, never()).keys(anyString());
        verify(redis).execute(any(RedisCallback.class));
        ArgumentCaptor<ScanOptions> options = ArgumentCaptor.forClass(ScanOptions.class);
        verify(connection).scan(options.capture());
        assertEquals("login:ip:*", options.getValue().getPattern());
        assertEquals(2L, options.getValue().getCount());
        verify(cursor).close();
    }

    @Test
    void loginRateLimitAndAccountLockoutEnforceLocalFallbackWhenRedisAbsent() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("security.ip-blacklist.login-failure-threshold", 5)).thenReturn(3);
        when(runtimeConfig.getInt("security.login.account-failure-threshold", 10)).thenReturn(4);
        when(runtimeConfig.getLong("security.ip-blacklist.window-minutes", 15L)).thenReturn(15L);
        when(runtimeConfig.getLong("security.login.account-lockout-minutes", 30L)).thenReturn(30L);
        TokenBlacklistService service = new TokenBlacklistService(redisProvider(null), runtimeConfig, mock(ClientIpResolver.class));

        service.recordLoginFailure("203.0.113.50", "Alice@Example.com");
        service.recordLoginFailure("203.0.113.50", "alice@example.com");
        assertFalse(service.isLoginRateLimited("203.0.113.50"));
        assertEquals(1L, service.getLoginAttemptsRemaining("203.0.113.50"));

        service.recordLoginFailure("203.0.113.50", "alice@example.com");
        assertTrue(service.isLoginRateLimited("203.0.113.50"));
        assertEquals(0L, service.getLoginAttemptsRemaining("203.0.113.50"));
        assertFalse(service.isAccountLocked("alice@example.com"));

        service.recordLoginFailure("203.0.113.51", "alice@example.com");
        assertTrue(service.isAccountLocked("alice@example.com"));

        List<TokenBlacklistService.LoginIpFailureSnapshot> snapshots = service.findLoginIpFailures();
        assertTrue(snapshots.stream().anyMatch(s -> "203.0.113.50".equals(s.getIpAddress()) && s.getFailureCount() == 3 && s.isLocked()));

        service.clearLoginFailures("203.0.113.50");
        service.clearAccountFailures("alice@example.com");
        assertFalse(service.isLoginRateLimited("203.0.113.50"));
        assertFalse(service.isAccountLocked("alice@example.com"));
        assertEquals(3L, service.getLoginAttemptsRemaining("203.0.113.50"));
    }

    @Test
    void loginProtectionNeverThrows500AndFallsBackLocallyDuringRedisOutage() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOperations = mockValueOperations();
        when(redis.opsForValue()).thenReturn(valueOperations);
        when(redis.execute(org.mockito.ArgumentMatchers.<RedisScript<Long>>any(), org.mockito.ArgumentMatchers.anyList(), anyString()))
                .thenThrow(new RuntimeException("redis down"));
        when(valueOperations.get(anyString())).thenThrow(new RuntimeException("redis down"));
        when(redis.delete(anyString())).thenThrow(new RuntimeException("redis down"));
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("security.ip-blacklist.login-failure-threshold", 5)).thenReturn(2);
        when(runtimeConfig.getInt("security.login.account-failure-threshold", 10)).thenReturn(2);
        when(runtimeConfig.getLong("security.ip-blacklist.window-minutes", 15L)).thenReturn(15L);
        when(runtimeConfig.getLong("security.login.account-lockout-minutes", 30L)).thenReturn(30L);
        TokenBlacklistService service = new TokenBlacklistService(redisProvider(redis), runtimeConfig, mock(ClientIpResolver.class));

        assertFalse(service.isLoginRateLimited("198.51.100.20"));
        assertFalse(service.isAccountLocked("bob@example.com"));

        service.recordLoginFailure("198.51.100.20", "bob@example.com");
        service.recordLoginFailure("198.51.100.20", "bob@example.com");

        assertTrue(service.isLoginRateLimited("198.51.100.20"));
        assertTrue(service.isAccountLocked("bob@example.com"));
        assertEquals(0L, service.getLoginAttemptsRemaining("198.51.100.20"));

        service.clearLoginFailures("198.51.100.20");
        service.clearAccountFailures("bob@example.com");
        assertFalse(service.isLoginRateLimited("198.51.100.20"));
        assertFalse(service.isAccountLocked("bob@example.com"));
    }

    @SuppressWarnings("unchecked")
    private ObjectProvider<StringRedisTemplate> redisProvider(StringRedisTemplate redis) {
        ObjectProvider<StringRedisTemplate> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(redis);
        return provider;
    }

    @SuppressWarnings("unchecked")
    private ObjectProvider<StringRedisTemplate> redisProvider(StringRedisTemplate first, StringRedisTemplate second) {
        ObjectProvider<StringRedisTemplate> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(first, second);
        return provider;
    }

    @SuppressWarnings("unchecked")
    private ValueOperations<String, String> mockValueOperations() {
        return mock(ValueOperations.class);
    }

    @SuppressWarnings("unchecked")
    private Cursor<byte[]> mockCursor() {
        return mock(Cursor.class);
    }

    private RedisScript<String> anyRedisScript() {
        return org.mockito.ArgumentMatchers.any();
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private void runRedisCallback(StringRedisTemplate redis, RedisConnection connection) {
        doAnswer(invocation -> ((RedisCallback) invocation.getArgument(0)).doInRedis(connection))
                .when(redis)
                .execute(any(RedisCallback.class));
    }
}
