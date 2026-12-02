package com.example.shop.service;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SchedulerLeaseServiceTest {

    @Test
    @SuppressWarnings("unchecked")
    void runWithLeaseUsesRedisSetIfAbsentAndSkipsWhenAlreadyHeld() {
        StringRedisTemplate redisTemplate = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOps = mock(ValueOperations.class);
        ObjectProvider<StringRedisTemplate> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(redisTemplate);
        when(redisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.setIfAbsent(eq("shop:scheduler:lease:daily-job"), anyString(), eq(Duration.ofSeconds(45))))
                .thenReturn(Boolean.TRUE, Boolean.FALSE);

        SchedulerLeaseService service = new SchedulerLeaseService(provider);
        AtomicInteger runs = new AtomicInteger(0);

        assertTrue(service.runWithLease("daily-job", Duration.ofSeconds(45), runs::incrementAndGet));
        assertFalse(service.runWithLease("daily-job", Duration.ofSeconds(45), runs::incrementAndGet));
        assertEquals(1, runs.get());

        verify(valueOps, org.mockito.Mockito.times(2))
                .setIfAbsent(eq("shop:scheduler:lease:daily-job"), anyString(), eq(Duration.ofSeconds(45)));
    }

    @Test
    void runWithLeaseFallsBackToLocalJvmLeaseWhenRedisDisabledAndReacquiresAfterTtl() {
        SchedulerLeaseService service = new SchedulerLeaseService();
        Instant start = Instant.parse("2026-06-15T12:00:00Z");
        service.setClock(Clock.fixed(start, ZoneOffset.UTC));
        AtomicInteger runs = new AtomicInteger(0);

        assertTrue(service.runWithLease("self-check", Duration.ofSeconds(30), runs::incrementAndGet));
        assertFalse(service.runWithLease("self-check", Duration.ofSeconds(30), runs::incrementAndGet));
        assertEquals(1, runs.get());

        service.setClock(Clock.fixed(start.plusSeconds(31), ZoneOffset.UTC));
        assertTrue(service.runWithLease("self-check", Duration.ofSeconds(30), runs::incrementAndGet));
        assertEquals(2, runs.get());
    }

    @Test
    @SuppressWarnings("unchecked")
    void runWithLeaseFallsBackToLocalLeaseWhenRedisThrowsConnectionError() {
        StringRedisTemplate redisTemplate = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOps = mock(ValueOperations.class);
        ObjectProvider<StringRedisTemplate> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(redisTemplate);
        when(redisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.setIfAbsent(eq("shop:scheduler:lease:cart-sweep"), anyString(), eq(Duration.ofMinutes(10))))
                .thenThrow(new RedisConnectionFailureException("redis down"));

        SchedulerLeaseService service = new SchedulerLeaseService(provider);
        service.setClock(Clock.fixed(Instant.parse("2026-06-15T12:00:00Z"), ZoneOffset.UTC));
        AtomicInteger runs = new AtomicInteger(0);

        assertTrue(service.runWithLease("cart-sweep", Duration.ofMinutes(10), runs::incrementAndGet));
        assertFalse(service.runWithLease("cart-sweep", Duration.ofMinutes(10), runs::incrementAndGet));
        assertEquals(1, runs.get());
    }

    @Test
    void runWithLeaseRejectsBlankKeyOrNullTaskAndPropagatesTaskException() {
        SchedulerLeaseService service = new SchedulerLeaseService();
        assertFalse(service.runWithLease("  ", Duration.ofSeconds(10), () -> {
            throw new AssertionError("must not run");
        }));
        assertFalse(service.runWithLease("valid-key", Duration.ofSeconds(10), null));

        assertThrows(IllegalStateException.class, () -> service.runWithLease("failing-job", Duration.ofSeconds(10), () -> {
            throw new IllegalStateException("task failed");
        }));
    }
}
