package com.example.shop.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

@Service
@Slf4j
public class SchedulerLeaseService {
    static final String LEASE_KEY_PREFIX = "shop:scheduler:lease:";
    private static final Duration DEFAULT_TTL = Duration.ofSeconds(30);
    private static final Duration MIN_TTL = Duration.ofSeconds(1);
    private static final Duration MAX_TTL = Duration.ofHours(24);
    private static final int MAX_LOCAL_LEASE_ENTRIES = 1_024;

    private final ObjectProvider<StringRedisTemplate> redisTemplateProvider;
    private final String instanceId = UUID.randomUUID().toString();
    private final ConcurrentMap<String, Long> localLeases = new ConcurrentHashMap<>();
    private Clock clock = Clock.systemDefaultZone();

    public SchedulerLeaseService() {
        this(null);
    }

    @Autowired
    public SchedulerLeaseService(@Autowired(required = false) ObjectProvider<StringRedisTemplate> redisTemplateProvider) {
        this.redisTemplateProvider = redisTemplateProvider;
    }

    void setClock(Clock clock) {
        this.clock = clock == null ? Clock.systemDefaultZone() : clock;
    }

    /**
     * Runs {@code task} only if this instance acquires a time-bounded distributed lease for {@code leaseKey}.
     * Uses Redis {@code SET NX PX} when Redis is available, with a safe local-JVM fallback when Redis is
     * disabled or unavailable.
     *
     * @return {@code true} if the lease was acquired and {@code task} was invoked; {@code false} otherwise
     */
    public boolean runWithLease(String leaseKey, Duration ttl, Runnable task) {
        if (task == null) {
            return false;
        }
        String normalizedKey = leaseKey == null ? "" : leaseKey.trim();
        if (normalizedKey.isEmpty()) {
            log.warn("Refusing to acquire scheduler lease with blank key");
            return false;
        }
        Duration effectiveTtl = normalizeTtl(ttl);
        if (!tryAcquireLease(normalizedKey, effectiveTtl)) {
            log.debug("Skipped scheduled task {}; lease already held", normalizedKey);
            return false;
        }
        try {
            task.run();
        } catch (RuntimeException ex) {
            log.warn("Scheduled task {} failed while holding lease", normalizedKey, ex);
            throw ex;
        }
        return true;
    }

    private boolean tryAcquireLease(String normalizedKey, Duration effectiveTtl) {
        StringRedisTemplate redis = redisTemplate();
        if (redis != null) {
            String redisKey = LEASE_KEY_PREFIX + normalizedKey;
            String ownerToken = instanceId + ":" + UUID.randomUUID();
            try {
                Boolean acquired = redis.opsForValue().setIfAbsent(redisKey, ownerToken, effectiveTtl);
                if (!Boolean.TRUE.equals(acquired)) {
                    return false;
                }
                recordLocalLease(normalizedKey, effectiveTtl);
                return true;
            } catch (RuntimeException ex) {
                log.warn("Redis scheduler lease unavailable for key={}; falling back to local JVM lease", normalizedKey, ex);
            }
        }
        return tryAcquireLocalLease(normalizedKey, effectiveTtl);
    }

    private boolean tryAcquireLocalLease(String normalizedKey, Duration effectiveTtl) {
        long nowMs = clock.millis();
        long expiresAtMs = nowMs + effectiveTtl.toMillis();
        pruneLocalLeasesIfNeeded(nowMs);
        boolean[] acquired = new boolean[1];
        localLeases.compute(normalizedKey, (ignored, existingExpiry) -> {
            if (existingExpiry != null && existingExpiry > nowMs) {
                acquired[0] = false;
                return existingExpiry;
            }
            acquired[0] = true;
            return expiresAtMs;
        });
        return acquired[0];
    }

    private void recordLocalLease(String normalizedKey, Duration effectiveTtl) {
        long nowMs = clock.millis();
        pruneLocalLeasesIfNeeded(nowMs);
        localLeases.put(normalizedKey, nowMs + effectiveTtl.toMillis());
    }

    private void pruneLocalLeasesIfNeeded(long nowMs) {
        if (localLeases.size() < MAX_LOCAL_LEASE_ENTRIES) {
            return;
        }
        localLeases.entrySet().removeIf(entry -> entry.getValue() <= nowMs);
    }

    private Duration normalizeTtl(Duration ttl) {
        if (ttl == null || ttl.isZero() || ttl.isNegative()) {
            return DEFAULT_TTL;
        }
        if (ttl.compareTo(MIN_TTL) < 0) {
            return MIN_TTL;
        }
        if (ttl.compareTo(MAX_TTL) > 0) {
            return MAX_TTL;
        }
        return ttl;
    }

    private StringRedisTemplate redisTemplate() {
        return redisTemplateProvider == null ? null : redisTemplateProvider.getIfAvailable();
    }
}
