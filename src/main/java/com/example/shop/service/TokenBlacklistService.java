package com.example.shop.service;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.Cursor;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.ScanOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import lombok.extern.slf4j.Slf4j;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

@Service
@Slf4j
public class TokenBlacklistService {
    private final ObjectProvider<StringRedisTemplate> redisTemplateProvider;
    private final RuntimeConfigService runtimeConfig;
    private final SecureRandom secureRandom = new SecureRandom();

    private static final String REFRESH_TOKEN_PREFIX = "refresh:";
    private static final String REFRESH_TOKEN_PAYLOAD_DELIMITER = "\n";
    private static final String BLACKLIST_PREFIX = "blacklist:";
    private static final String LOGIN_ATTEMPT_PREFIX = "login:ip:";
    private static final String ACCOUNT_LOCK_PREFIX = "login:account:";
    private static final String TRUSTED_IPS_KEY = "security.ip-blacklist.trusted-ips";
    private static final String DEFAULT_TRUSTED_IPS = "127.0.0.1,::1,0:0:0:0:0:0:0:1";
    private static final long REFRESH_TOKEN_EXPIRE_DAYS = 7;
    private static final int MAX_LOGIN_ATTEMPTS_PER_IP = 5;
    private static final int MAX_LOGIN_ATTEMPTS_PER_ACCOUNT = 10;
    private static final int MAX_ACCOUNT_KEY_CHARS = 255;
    private static final long IP_LOCKOUT_MINUTES = 15;
    private static final long ACCOUNT_LOCKOUT_MINUTES = 30;
    private static final int DEFAULT_LOGIN_FAILURE_SCAN_COUNT = 500;
    private static final int MAX_LOCAL_REVOCATION_ENTRIES = 10_000;
    private static final int MAX_LOCAL_FAILURE_COUNTER_ENTRIES = 10_000;
    private static final int MAX_LOCAL_WINDOW_EVENTS_PER_KEY = 64;
    private static final int MAX_REFRESH_TOKEN_CHARS = 128;
    private static final char[] HEX_DIGITS = "0123456789abcdef".toCharArray();
    private static final Pattern VALID_REFRESH_TOKEN_PATTERN = Pattern.compile("^[A-Za-z0-9_.-]{1,128}$");
    private static final Pattern ACCOUNT_CONTROL_PATTERN = Pattern.compile("\\p{Cntrl}");
    private static final Pattern ACCOUNT_WHITESPACE_PATTERN = Pattern.compile("\\s+");
    private static final RedisScript<String> CONSUME_REFRESH_TOKEN_SCRIPT = consumeRefreshTokenScript();
    private static final RedisScript<Long> LOGIN_FAILURE_INCREMENT_SCRIPT = loginFailureIncrementScript();
    private final ConcurrentMap<String, Long> localAccessTokenBlacklist = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, Long> localRefreshTokenRevocations = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, LocalFailureWindow> localIpLoginFailures = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, LocalFailureWindow> localAccountLoginFailures = new ConcurrentHashMap<>();

    public TokenBlacklistService(ObjectProvider<StringRedisTemplate> redisTemplateProvider,
                                 RuntimeConfigService runtimeConfig,
                                 ClientIpResolver clientIpResolver) {
        this.redisTemplateProvider = redisTemplateProvider;
        this.runtimeConfig = runtimeConfig;
        this.clientIpResolver = clientIpResolver;
    }

    private final ClientIpResolver clientIpResolver;

    public String generateRefreshToken() {
        byte[] bytes = new byte[64];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public void storeRefreshToken(String refreshToken, String username) {
        String normalizedToken = normalizeValidRefreshToken(refreshToken);
        if (normalizedToken == null) {
            throw new IllegalArgumentException("Valid refresh token is required");
        }
        if (username == null || username.isBlank()) {
            throw new IllegalArgumentException("Refresh token owner is required");
        }
        StringRedisTemplate redis;
        try {
            redis = redisTemplate();
        } catch (RuntimeException ex) {
            log.error("Redis refresh token store lookup failed; refusing to issue session", ex);
            throw new IllegalStateException("Refresh token store is unavailable", ex);
        }
        if (redis == null) {
            throw new IllegalStateException("Refresh token store is unavailable");
        }
        try {
            redis.opsForValue().set(
                    refreshTokenRedisKey(normalizedToken),
                    encodeRefreshTokenPayload(username, System.currentTimeMillis()),
                    REFRESH_TOKEN_EXPIRE_DAYS,
                    TimeUnit.DAYS
            );
        } catch (RuntimeException ex) {
            log.error("Redis refresh token write failed; refusing to issue session", ex);
            throw new IllegalStateException("Refresh token store is unavailable", ex);
        }
    }

    public String consumeRefreshToken(String refreshToken) {
        RefreshTokenRecord record = consumeRefreshTokenRecord(refreshToken);
        return record == null ? null : record.getUsername();
    }

    public RefreshTokenRecord consumeRefreshTokenRecord(String refreshToken) {
        String normalizedToken = normalizeValidRefreshToken(refreshToken);
        if (normalizedToken == null) {
            return null;
        }
        String tokenHash = hashRefreshToken(normalizedToken);
        if (isLocallyRevokedRefreshTokenHash(tokenHash)) {
            return null;
        }
        StringRedisTemplate redis = redisTemplate();
        if (redis == null) return null;
        String key = REFRESH_TOKEN_PREFIX + tokenHash;
        try {
            return parseRefreshTokenPayload(redis.execute(CONSUME_REFRESH_TOKEN_SCRIPT, List.of(key)));
        } catch (RuntimeException ex) {
            log.warn("Redis refresh token consume failed; refresh is failing closed", ex);
            return null;
        }
    }

    private String encodeRefreshTokenPayload(String username, long issuedAtMillis) {
        return username.trim() + REFRESH_TOKEN_PAYLOAD_DELIMITER + issuedAtMillis;
    }

    static RefreshTokenRecord parseRefreshTokenPayload(String rawPayload) {
        if (rawPayload == null || rawPayload.isBlank()) {
            return null;
        }
        int delimiterIndex = rawPayload.indexOf(REFRESH_TOKEN_PAYLOAD_DELIMITER);
        if (delimiterIndex < 0) {
            return new RefreshTokenRecord(rawPayload.trim(), null);
        }
        String username = rawPayload.substring(0, delimiterIndex).trim();
        if (username.isEmpty()) {
            return null;
        }
        String issuedAtText = rawPayload.substring(delimiterIndex + REFRESH_TOKEN_PAYLOAD_DELIMITER.length()).trim();
        Long issuedAtMillis = null;
        if (!issuedAtText.isEmpty()) {
            try {
                issuedAtMillis = Long.parseLong(issuedAtText);
            } catch (NumberFormatException ignored) {
                issuedAtMillis = null;
            }
        }
        return new RefreshTokenRecord(username, issuedAtMillis);
    }

    public static final class RefreshTokenRecord {
        private final String username;
        private final Long issuedAtMillis;

        public RefreshTokenRecord(String username, Long issuedAtMillis) {
            this.username = username;
            this.issuedAtMillis = issuedAtMillis;
        }

        public String getUsername() {
            return username;
        }

        public Long getIssuedAtMillis() {
            return issuedAtMillis;
        }
    }

    public void revokeRefreshToken(String refreshToken) {
        String normalizedToken = normalizeValidRefreshToken(refreshToken);
        if (normalizedToken == null) {
            return;
        }
        String tokenHash = hashRefreshToken(normalizedToken);
        StringRedisTemplate redis = redisTemplate();
        if (redis == null) {
            rememberLocalRefreshTokenRevocation(tokenHash);
            return;
        }
        try {
            redis.delete(REFRESH_TOKEN_PREFIX + tokenHash);
        } catch (RuntimeException ex) {
            log.warn("Redis refresh token revoke failed; local revocation fallback is active", ex);
            rememberLocalRefreshTokenRevocation(tokenHash);
        }
    }

    public boolean isValidRefreshTokenFormat(String refreshToken) {
        return normalizeValidRefreshToken(refreshToken) != null;
    }

    static String hashRefreshToken(String normalizedToken) {
        return sha256Hex(normalizedToken);
    }

    static String refreshTokenRedisKey(String refreshToken) {
        String normalized = normalizeValidRefreshToken(refreshToken);
        if (normalized == null) {
            throw new IllegalArgumentException("Valid refresh token is required");
        }
        return REFRESH_TOKEN_PREFIX + hashRefreshToken(normalized);
    }

    private static String normalizeValidRefreshToken(String refreshToken) {
        if (refreshToken == null) {
            return null;
        }
        String trimmed = refreshToken.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_REFRESH_TOKEN_CHARS) {
            return null;
        }
        return VALID_REFRESH_TOKEN_PATTERN.matcher(trimmed).matches() ? trimmed : null;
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

    public void blacklistAccessToken(String tokenJti, long expirationMs) {
        if (tokenJti == null || tokenJti.isBlank()) return;
        if (expirationMs <= 0) return;
        long expiresAt = System.currentTimeMillis() + expirationMs;
        rememberLocalAccessTokenBlacklist(tokenJti, expiresAt);
        StringRedisTemplate redis = redisTemplate();
        if (redis != null) {
            try {
                redis.opsForValue().set(
                        BLACKLIST_PREFIX + tokenJti,
                        "1",
                        expirationMs,
                        TimeUnit.MILLISECONDS
                );
            } catch (RuntimeException ex) {
                log.warn("Redis access-token blacklist write failed; local blacklist fallback is active", ex);
                // Local blacklist above keeps this instance fail-closed until Redis recovers.
            }
        }
    }

    public boolean isAccessTokenBlacklisted(String tokenJti) {
        if (tokenJti == null || tokenJti.isBlank()) {
            return false;
        }
        if (isLocallyBlacklistedAccessToken(tokenJti)) {
            return true;
        }
        StringRedisTemplate redis = redisTemplate();
        if (redis == null) return false;
        try {
            return Boolean.TRUE.equals(redis.hasKey(BLACKLIST_PREFIX + tokenJti));
        } catch (RuntimeException ex) {
            log.warn("Redis access-token blacklist lookup failed; local blacklist fallback is active", ex);
            return isLocallyBlacklistedAccessToken(tokenJti);
        }
    }

    public boolean isLoginRateLimited(String clientIp) {
        if (clientIp == null || clientIp.isBlank() || isTrustedClientIp(clientIp)) {
            return false;
        }
        int maxAttempts = maxLoginAttemptsPerIp();
        long windowMs = TimeUnit.MINUTES.toMillis(ipFailureWindowMinutes());
        if (countLocalFailures(localIpLoginFailures, clientIp, windowMs) >= maxAttempts) {
            return true;
        }
        StringRedisTemplate redis = safeRedisTemplate();
        if (redis == null) {
            return false;
        }
        String key = LOGIN_ATTEMPT_PREFIX + clientIp;
        try {
            String count = redis.opsForValue().get(key);
            if (count == null) {
                return false;
            }
            return parseCounter(count) >= maxAttempts;
        } catch (RuntimeException ex) {
            log.warn("Redis login rate-limit check failed; falling back to local counter", ex);
            return countLocalFailures(localIpLoginFailures, clientIp, windowMs) >= maxAttempts;
        }
    }

    public void recordLoginFailure(String clientIp, String username) {
        StringRedisTemplate redis = safeRedisTemplate();

        // Per-IP rate limiting (skipped for configured trusted IPs)
        if (clientIp != null && !clientIp.isBlank() && !isTrustedClientIp(clientIp)) {
            String ipKey = LOGIN_ATTEMPT_PREFIX + clientIp;
            boolean ipRecordedInRedis = false;
            if (redis != null) {
                try {
                    incrementLoginFailureCounter(redis, ipKey, TimeUnit.MINUTES.toSeconds(ipFailureWindowMinutes()));
                    ipRecordedInRedis = true;
                } catch (RuntimeException ex) {
                    log.warn("Redis IP login failure increment failed; falling back to local counter", ex);
                }
            }
            if (!ipRecordedInRedis) {
                recordLocalFailure(localIpLoginFailures, clientIp, TimeUnit.MINUTES.toMillis(ipFailureWindowMinutes()),
                        maxLoginAttemptsPerIp());
            }
        }

        // Per-account lockout (always enforced even when clientIp is trusted)
        String normalizedUsername = normalizeAccountKey(username);
        if (normalizedUsername != null) {
            String accountKey = ACCOUNT_LOCK_PREFIX + normalizedUsername;
            boolean accountRecordedInRedis = false;
            if (redis != null) {
                try {
                    incrementLoginFailureCounter(redis, accountKey, TimeUnit.MINUTES.toSeconds(accountLockoutMinutes()));
                    accountRecordedInRedis = true;
                } catch (RuntimeException ex) {
                    log.warn("Redis account login failure increment failed; falling back to local counter", ex);
                }
            }
            if (!accountRecordedInRedis) {
                recordLocalFailure(localAccountLoginFailures, normalizedUsername,
                        TimeUnit.MINUTES.toMillis(accountLockoutMinutes()), maxLoginAttemptsPerAccount());
            }
        }
    }

    public void clearLoginFailures(String clientIp) {
        if (clientIp == null || clientIp.isBlank()) {
            return;
        }
        localIpLoginFailures.remove(clientIp);
        StringRedisTemplate redis = safeRedisTemplate();
        if (redis == null) {
            return;
        }
        try {
            redis.delete(LOGIN_ATTEMPT_PREFIX + clientIp);
        } catch (RuntimeException ex) {
            log.warn("Redis login failure clear failed; local counter cleared", ex);
        }
    }

    public List<LoginIpFailureSnapshot> findLoginIpFailures() {
        int maxAttempts = maxLoginAttemptsPerIp();
        long windowMs = TimeUnit.MINUTES.toMillis(ipFailureWindowMinutes());
        Map<String, LoginIpFailureSnapshot> snapshotsByIp = new LinkedHashMap<>();
        StringRedisTemplate redis = safeRedisTemplate();
        if (redis != null) {
            List<String> keys = scanLoginFailureKeys(redis);
            for (String key : keys) {
                if (key == null || !key.startsWith(LOGIN_ATTEMPT_PREFIX)) {
                    continue;
                }
                String ipAddress = key.substring(LOGIN_ATTEMPT_PREFIX.length());
                if (ipAddress.isBlank() || isTrustedClientIp(ipAddress)) {
                    continue;
                }
                try {
                    int failureCount = parseCounter(redis.opsForValue().get(key));
                    if (failureCount <= 0) {
                        continue;
                    }
                    Long ttlSeconds = redis.getExpire(key, TimeUnit.SECONDS);
                    snapshotsByIp.put(ipAddress, new LoginIpFailureSnapshot(
                            ipAddress,
                            failureCount,
                            ttlSeconds == null ? -1 : ttlSeconds,
                            failureCount >= maxAttempts));
                } catch (RuntimeException ex) {
                    log.warn("Redis login failure snapshot lookup failed for key {}; continuing", key, ex);
                }
            }
        }
        long now = System.currentTimeMillis();
        for (Map.Entry<String, LocalFailureWindow> entry : localIpLoginFailures.entrySet()) {
            String ipAddress = entry.getKey();
            LocalFailureWindow window = entry.getValue();
            if (ipAddress == null || ipAddress.isBlank() || window == null || isTrustedClientIp(ipAddress)) {
                continue;
            }
            int localCount = window.countActive(now, windowMs);
            if (localCount <= 0) {
                localIpLoginFailures.remove(ipAddress, window);
                continue;
            }
            LoginIpFailureSnapshot existing = snapshotsByIp.get(ipAddress);
            if (existing == null || localCount > existing.getFailureCount()) {
                long ttlSeconds = window.remainingTtlSeconds(now, windowMs);
                snapshotsByIp.put(ipAddress, new LoginIpFailureSnapshot(
                        ipAddress,
                        localCount,
                        ttlSeconds,
                        localCount >= maxAttempts));
            }
        }
        return new ArrayList<>(snapshotsByIp.values());
    }

    private List<String> scanLoginFailureKeys(StringRedisTemplate redis) {
        int batchSize = Math.max(1, runtimeConfig.getInt("security.ip-blacklist.redis-scan-count", DEFAULT_LOGIN_FAILURE_SCAN_COUNT));
        try {
            List<String> keys = redis.execute((RedisCallback<List<String>>) connection -> {
                List<String> matches = new ArrayList<>();
                ScanOptions options = ScanOptions.scanOptions()
                        .match(LOGIN_ATTEMPT_PREFIX + "*")
                        .count(batchSize)
                        .build();
                try (Cursor<byte[]> cursor = connection.scan(options)) {
                    while (cursor.hasNext()) {
                        matches.add(new String(cursor.next(), StandardCharsets.UTF_8));
                    }
                }
                return matches;
            });
            return keys == null ? List.of() : keys;
        } catch (RuntimeException ex) {
            log.warn("Redis login failure scan failed; returning no login failure snapshots", ex);
            return List.of();
        }
    }

    public static class LoginIpFailureSnapshot {
        private final String ipAddress;
        private final int failureCount;
        private final long ttlSeconds;
        private final boolean locked;

        public LoginIpFailureSnapshot(String ipAddress, int failureCount, long ttlSeconds, boolean locked) {
            this.ipAddress = ipAddress;
            this.failureCount = failureCount;
            this.ttlSeconds = ttlSeconds;
            this.locked = locked;
        }

        public String getIpAddress() {
            return ipAddress;
        }

        public int getFailureCount() {
            return failureCount;
        }

        public long getTtlSeconds() {
            return ttlSeconds;
        }

        public boolean isLocked() {
            return locked;
        }
    }

    public void clearAccountFailures(String username) {
        String normalizedUsername = normalizeAccountKey(username);
        if (normalizedUsername == null) {
            return;
        }
        localAccountLoginFailures.remove(normalizedUsername);
        StringRedisTemplate redis = safeRedisTemplate();
        if (redis == null) {
            return;
        }
        try {
            redis.delete(ACCOUNT_LOCK_PREFIX + normalizedUsername);
        } catch (RuntimeException ex) {
            log.warn("Redis account failure clear failed; local counter cleared", ex);
        }
    }

    public boolean isAccountLocked(String username) {
        String normalizedUsername = normalizeAccountKey(username);
        if (normalizedUsername == null) {
            return false;
        }
        int maxAttempts = maxLoginAttemptsPerAccount();
        long windowMs = TimeUnit.MINUTES.toMillis(accountLockoutMinutes());
        if (countLocalFailures(localAccountLoginFailures, normalizedUsername, windowMs) >= maxAttempts) {
            return true;
        }
        StringRedisTemplate redis = safeRedisTemplate();
        if (redis == null) {
            return false;
        }
        String key = ACCOUNT_LOCK_PREFIX + normalizedUsername;
        try {
            String count = redis.opsForValue().get(key);
            if (count == null) {
                return false;
            }
            return parseCounter(count) >= maxAttempts;
        } catch (RuntimeException ex) {
            log.warn("Redis account lockout check failed; falling back to local counter", ex);
            return countLocalFailures(localAccountLoginFailures, normalizedUsername, windowMs) >= maxAttempts;
        }
    }

    @Scheduled(fixedDelayString = "${security.token-blacklist.cleanup-interval-ms:300000}")
    public void cleanupLocalRevocations() {
        long now = System.currentTimeMillis();
        pruneExpiredEntries(localAccessTokenBlacklist, now);
        pruneExpiredEntries(localRefreshTokenRevocations, now);
        pruneExpiredFailureWindows(localIpLoginFailures, now, TimeUnit.MINUTES.toMillis(ipFailureWindowMinutes()));
        pruneExpiredFailureWindows(localAccountLoginFailures, now, TimeUnit.MINUTES.toMillis(accountLockoutMinutes()));
    }

    public long getLoginAttemptsRemaining(String clientIp) {
        int maxAttempts = maxLoginAttemptsPerIp();
        if (clientIp == null || clientIp.isBlank() || isTrustedClientIp(clientIp)) {
            return maxAttempts;
        }
        int localCount = countLocalFailures(localIpLoginFailures, clientIp,
                TimeUnit.MINUTES.toMillis(ipFailureWindowMinutes()));
        int redisCount = 0;
        StringRedisTemplate redis = safeRedisTemplate();
        if (redis != null) {
            String key = LOGIN_ATTEMPT_PREFIX + clientIp;
            try {
                redisCount = parseCounter(redis.opsForValue().get(key));
            } catch (RuntimeException ex) {
                log.warn("Redis login remaining attempts lookup failed; falling back to local counter", ex);
            }
        }
        return Math.max(0, maxAttempts - Math.max(redisCount, localCount));
    }

    private StringRedisTemplate redisTemplate() {
        return redisTemplateProvider.getIfAvailable();
    }

    private StringRedisTemplate safeRedisTemplate() {
        try {
            return redisTemplate();
        } catch (RuntimeException ex) {
            log.warn("Redis template lookup failed; falling back to local counter", ex);
            return null;
        }
    }

    private static RedisScript<String> consumeRefreshTokenScript() {
        DefaultRedisScript<String> script = new DefaultRedisScript<>();
        script.setScriptText("local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]); end; return value");
        script.setResultType(String.class);
        return script;
    }

    private Long incrementLoginFailureCounter(StringRedisTemplate redis, String key, long ttlSeconds) {
        return redis.execute(LOGIN_FAILURE_INCREMENT_SCRIPT, List.of(key), String.valueOf(ttlSeconds));
    }

    private static RedisScript<Long> loginFailureIncrementScript() {
        DefaultRedisScript<Long> script = new DefaultRedisScript<>();
        script.setScriptText("local count = redis.call('INCR', KEYS[1]); "
                + "local ttl = redis.call('TTL', KEYS[1]); "
                + "if ttl < 0 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1])); end; "
                + "return count");
        script.setResultType(Long.class);
        return script;
    }

    private boolean isTrustedClientIp(String clientIp) {
        if (clientIpResolver == null) {
            return false;
        }
        String normalizedIp = clientIpResolver.normalizeIpAddress(clientIp);
        if (normalizedIp == null || normalizedIp.isBlank()) {
            return false;
        }
        String configured = runtimeConfig.getString(TRUSTED_IPS_KEY, DEFAULT_TRUSTED_IPS);
        return clientIpResolver.matchesAny(normalizedIp, configured);
    }

    private void rememberLocalAccessTokenBlacklist(String tokenJti, long expiresAt) {
        localAccessTokenBlacklist.put(tokenJti, expiresAt);
        pruneLocalExpirations(localAccessTokenBlacklist);
    }

    private boolean isLocallyBlacklistedAccessToken(String tokenJti) {
        if (tokenJti == null || tokenJti.isBlank()) {
            return false;
        }
        Long expiresAt = localAccessTokenBlacklist.get(tokenJti);
        return expiresAt != null && isLocalEntryActive(localAccessTokenBlacklist, tokenJti, expiresAt);
    }

    private void rememberLocalRefreshTokenRevocation(String refreshTokenHash) {
        long expiresAt = System.currentTimeMillis() + TimeUnit.DAYS.toMillis(REFRESH_TOKEN_EXPIRE_DAYS);
        localRefreshTokenRevocations.put(refreshTokenHash, expiresAt);
        pruneLocalExpirations(localRefreshTokenRevocations);
    }

    private boolean isLocallyRevokedRefreshTokenHash(String refreshTokenHash) {
        if (refreshTokenHash == null || refreshTokenHash.isBlank()) {
            return false;
        }
        Long expiresAt = localRefreshTokenRevocations.get(refreshTokenHash);
        return expiresAt != null && isLocalEntryActive(localRefreshTokenRevocations, refreshTokenHash, expiresAt);
    }

    private boolean isLocalEntryActive(ConcurrentMap<String, Long> entries, String key, long expiresAt) {
        long now = System.currentTimeMillis();
        if (expiresAt <= now) {
            entries.remove(key, expiresAt);
            return false;
        }
        return true;
    }

    private void pruneLocalExpirations(ConcurrentMap<String, Long> entries) {
        if (entries.size() <= MAX_LOCAL_REVOCATION_ENTRIES) {
            return;
        }
        pruneExpiredEntries(entries, System.currentTimeMillis());
        int overflow = entries.size() - MAX_LOCAL_REVOCATION_ENTRIES;
        if (overflow <= 0) {
            return;
        }
        List<Map.Entry<String, Long>> candidates = new ArrayList<>(entries.entrySet());
        candidates.sort(Comparator.comparingLong(entry -> entry.getValue() == null ? Long.MIN_VALUE : entry.getValue()));
        int removeCount = Math.min(overflow, candidates.size());
        for (int index = 0; index < removeCount; index++) {
            Map.Entry<String, Long> victim = candidates.get(index);
            entries.remove(victim.getKey(), victim.getValue());
        }
    }

    private void pruneExpiredEntries(ConcurrentMap<String, Long> entries, long now) {
        for (Map.Entry<String, Long> entry : entries.entrySet()) {
            Long expiresAt = entry.getValue();
            if (expiresAt == null || expiresAt <= now) {
                entries.remove(entry.getKey(), expiresAt);
            }
        }
    }

    private void recordLocalFailure(ConcurrentMap<String, LocalFailureWindow> counters,
                                    String key,
                                    long windowMs,
                                    int threshold) {
        if (key == null || key.isBlank()) {
            return;
        }
        long now = System.currentTimeMillis();
        if (!counters.containsKey(key) && counters.size() >= MAX_LOCAL_FAILURE_COUNTER_ENTRIES) {
            pruneExpiredFailureWindows(counters, now, windowMs);
            if (counters.size() >= MAX_LOCAL_FAILURE_COUNTER_ENTRIES) {
                evictOldestFailureWindow(counters);
            }
        }
        int maxStoredEvents = Math.max(Math.max(1, threshold), MAX_LOCAL_WINDOW_EVENTS_PER_KEY);
        counters.compute(key, (ignored, existing) -> {
            LocalFailureWindow window = existing == null ? new LocalFailureWindow() : existing;
            window.record(now, windowMs, maxStoredEvents);
            return window;
        });
    }

    private int countLocalFailures(ConcurrentMap<String, LocalFailureWindow> counters, String key, long windowMs) {
        if (key == null || key.isBlank()) {
            return 0;
        }
        LocalFailureWindow window = counters.get(key);
        if (window == null) {
            return 0;
        }
        long now = System.currentTimeMillis();
        int count = window.countActive(now, windowMs);
        if (count <= 0) {
            counters.remove(key, window);
            return 0;
        }
        return count;
    }

    private void pruneExpiredFailureWindows(ConcurrentMap<String, LocalFailureWindow> counters, long now, long windowMs) {
        for (Map.Entry<String, LocalFailureWindow> entry : counters.entrySet()) {
            LocalFailureWindow window = entry.getValue();
            if (window == null || window.isExpired(now, windowMs)) {
                counters.remove(entry.getKey(), window);
            }
        }
    }

    private void evictOldestFailureWindow(ConcurrentMap<String, LocalFailureWindow> counters) {
        counters.entrySet().stream()
                .min(Comparator.comparingLong(entry -> entry.getValue() == null ? Long.MIN_VALUE : entry.getValue().lastAccessAtMs()))
                .ifPresent(entry -> counters.remove(entry.getKey(), entry.getValue()));
    }

    private static final class LocalFailureWindow {
        private final Deque<Long> timestamps = new ArrayDeque<>();
        private volatile long lastAccessAtMs;

        private synchronized void record(long nowMs, long windowMs, int maxStoredEvents) {
            evictExpiredLocked(nowMs, windowMs);
            timestamps.addLast(nowMs);
            while (timestamps.size() > maxStoredEvents) {
                timestamps.removeFirst();
            }
            lastAccessAtMs = nowMs;
        }

        private synchronized int countActive(long nowMs, long windowMs) {
            evictExpiredLocked(nowMs, windowMs);
            return timestamps.size();
        }

        private synchronized long remainingTtlSeconds(long nowMs, long windowMs) {
            evictExpiredLocked(nowMs, windowMs);
            Long oldest = timestamps.peekFirst();
            if (oldest == null) {
                return 0L;
            }
            long remainingMs = Math.max(0L, (oldest + windowMs) - nowMs);
            return Math.max(1L, (remainingMs + 999L) / 1000L);
        }

        private synchronized boolean isExpired(long nowMs, long windowMs) {
            evictExpiredLocked(nowMs, windowMs);
            return timestamps.isEmpty();
        }

        private long lastAccessAtMs() {
            return lastAccessAtMs;
        }

        private void evictExpiredLocked(long nowMs, long windowMs) {
            long cutoff = nowMs - Math.max(1L, windowMs);
            while (!timestamps.isEmpty() && timestamps.peekFirst() <= cutoff) {
                timestamps.removeFirst();
            }
        }
    }

    private String normalizeAccountKey(String username) {
        if (username == null || username.isBlank()) {
            return null;
        }
        String normalized = ACCOUNT_CONTROL_PATTERN.matcher(username).replaceAll(" ");
        normalized = ACCOUNT_WHITESPACE_PATTERN.matcher(normalized).replaceAll(" ")
                .trim()
                .toLowerCase(Locale.ROOT);
        if (normalized.isBlank() || normalized.length() > MAX_ACCOUNT_KEY_CHARS) {
            return null;
        }
        return normalized;
    }

    private int parseCounter(String value) {
        if (value == null || value.isBlank()) {
            return 0;
        }
        try {
            return Integer.parseInt(value);
        } catch (RuntimeException ex) {
            log.debug("Invalid login failure counter value ignored: {}", value, ex);
            return 0;
        }
    }

    private int maxLoginAttemptsPerIp() {
        return Math.max(1, runtimeConfig.getInt("security.ip-blacklist.login-failure-threshold", MAX_LOGIN_ATTEMPTS_PER_IP));
    }

    private int maxLoginAttemptsPerAccount() {
        return Math.max(1, runtimeConfig.getInt("security.login.account-failure-threshold", MAX_LOGIN_ATTEMPTS_PER_ACCOUNT));
    }

    private long ipFailureWindowMinutes() {
        return Math.max(1L, runtimeConfig.getLong("security.ip-blacklist.window-minutes", IP_LOCKOUT_MINUTES));
    }

    private long accountLockoutMinutes() {
        return Math.max(1L, runtimeConfig.getLong("security.login.account-lockout-minutes", ACCOUNT_LOCKOUT_MINUTES));
    }
}
