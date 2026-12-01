package com.example.shop.service;

import com.example.shop.config.MailAccountProperties;
import com.example.shop.entity.User;
import com.example.shop.service.EmailLoginService.EmailLoginException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.data.redis.core.script.RedisScript;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class EmailLoginServiceTest {
    private UserService userService;
    private TestEmailLoginService service;

    @BeforeEach
    void setUp() {
        userService = mock(UserService.class);
        service = new TestEmailLoginService(userService, mailProperties(), noRedisProvider());
    }

    @Test
    void sendLoginCodeRateLimitsRepeatedUnknownEmailWithoutRevealingAccountStatus() {
        when(userService.findByUsernameOrPhoneOrEmail("missing@example.com")).thenReturn(null);

        service.sendLoginCode(" Missing@Example.COM ", "203.0.113.10");
        EmailLoginException exception = assertThrows(EmailLoginException.class,
                () -> service.sendLoginCode("missing@example.com", "203.0.113.10"));

        assertEquals("RATE_LIMITED", exception.getCode());
        assertEquals(10, exception.getRetryAfterSeconds());
    }

    @Test
    void sendLoginCodePadsUnknownAccountResponse() {
        when(userService.findByUsernameOrPhoneOrEmail("missing@example.com")).thenReturn(null);

        service.sendLoginCode("missing@example.com", "203.0.113.15");

        assertTrue(service.getPaddingCalls() > 0);
    }

    @Test
    void sendLoginCodeTreatsLegacyNullStatusAccountAsDisabled() {
        User user = new User();
        user.setEmail("legacy@example.com");
        user.setStatus(null);
        when(userService.findByUsernameOrPhoneOrEmail("legacy@example.com")).thenReturn(user);

        service.sendLoginCode("legacy@example.com", "203.0.113.19");

        assertTrue(service.getPaddingCalls() > 0);
    }

    @Test
    void sendPasswordResetCodePadsUnknownAccountResponse() {
        when(userService.findByUsernameOrPhoneOrEmail("missing@example.com")).thenReturn(null);

        service.sendPasswordResetCode("missing@example.com", "203.0.113.16");

        assertTrue(service.getPaddingCalls() > 0);
    }

    @Test
    void inMemorySendRateBucketsFailClosedWhenCapacityIsFull() {
        MailAccountProperties properties = mailProperties();
        properties.setMaxRateBuckets(2);
        TestEmailLoginService limitedService = new TestEmailLoginService(userService, properties, noRedisProvider());
        when(userService.findByUsernameOrPhoneOrEmail("first@example.com")).thenReturn(null);

        limitedService.sendLoginCode("first@example.com", "203.0.113.17");
        EmailLoginException exception = assertThrows(EmailLoginException.class,
                () -> limitedService.sendLoginCode("second@example.com", "203.0.113.17"));

        assertEquals("RATE_LIMITED", exception.getCode());
        assertTrue(exception.getRetryAfterSeconds() > 0);
    }

    @Test
    void verifyLoginCodeRejectsMalformedCodeAsInvalidCode() {
        EmailLoginException exception = assertThrows(EmailLoginException.class,
                () -> service.verifyLoginCode("user@example.com", "12x", "203.0.113.11"));

        assertEquals("INVALID_CODE", exception.getCode());
        assertEquals(0, exception.getRetryAfterSeconds());
    }

    @Test
    void verifyLoginCodeRateLimitsRepeatedFailuresByEmailAndClient() {
        assertThrows(EmailLoginException.class,
                () -> service.verifyLoginCode("user@example.com", "000000", "203.0.113.12"));
        assertThrows(EmailLoginException.class,
                () -> service.verifyLoginCode("user@example.com", "111111", "203.0.113.12"));

        EmailLoginException exception = assertThrows(EmailLoginException.class,
                () -> service.verifyLoginCode("user@example.com", "222222", "203.0.113.12"));

        assertEquals("TOO_MANY_ATTEMPTS", exception.getCode());
        assertEquals(60, exception.getRetryAfterSeconds());
    }

    @Test
    void sendProfileEmailChangeCodeRejectsAnotherUsersEmailBeforeMailSend() {
        User existing = new User();
        existing.setId(8L);
        when(userService.findByUsernameOrPhoneOrEmail("taken@example.com")).thenReturn(existing);

        IllegalArgumentException exception = assertThrows(IllegalArgumentException.class,
                () -> service.sendProfileEmailChangeCode(5L, " Taken@Example.COM ", "203.0.113.13"));

        assertEquals("Email already registered", exception.getMessage());
    }

    @Test
    void verifyProfileEmailChangeCodeDoesNotAcceptLoginCodeForSameEmail() throws Exception {
        seedVerificationCode("new@example.com", "new@example.com", "123456");

        EmailLoginException exception = assertThrows(EmailLoginException.class,
                () -> service.verifyProfileEmailChangeCode(5L, "new@example.com", "123456", "203.0.113.14"));

        assertEquals("INVALID_CODE", exception.getCode());
    }

    @Test
    void emailHtmlEscapesTemplateValues() throws Exception {
        service = new TestEmailLoginService(userService, mailProperties("<img src=x onerror=alert(1)>"), noRedisProvider());
        Method renderEmailHtml = EmailLoginService.class.getDeclaredMethod("renderEmailHtml", String.class, String.class);
        renderEmailHtml.setAccessible(true);

        String html = (String) renderEmailHtml.invoke(service, "12<456", "<script>alert(1)</script>");

        assertTrue(html.contains("&lt;img src=x onerror=alert(1)&gt;"));
        assertTrue(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assertTrue(html.contains("12&lt;456"));
        assertFalse(html.contains("<script>alert(1)</script>"));
        assertFalse(html.contains("12<456"));
    }

    @Test
    void verificationCodeHashUsesSha512AndAcceptsLegacySha256Hashes() throws Exception {
        Method hashCode = EmailLoginService.class.getDeclaredMethod("hashCode", String.class, String.class);
        Method digestCode = EmailLoginService.class.getDeclaredMethod("digestCode", String.class, String.class, String.class);
        hashCode.setAccessible(true);
        digestCode.setAccessible(true);

        String sha512 = (String) hashCode.invoke(service, "user@example.com", "123456");
        String resetPurposeKey = "password-reset:reset@example.com";
        String legacySha256 = (String) digestCode.invoke(service, "SHA-256", resetPurposeKey, "654321");

        assertEquals(128, sha512.length());
        assertEquals(64, legacySha256.length());
        seedVerificationCode(resetPurposeKey, legacySha256);
        User user = new User();
        user.setEmail("reset@example.com");
        user.setStatus("ACTIVE");
        when(userService.findByUsernameOrPhoneOrEmail("reset@example.com")).thenReturn(user);

        User verifiedUser = service.verifyPasswordResetCode("reset@example.com", "654321", "203.0.113.18");

        assertEquals("reset@example.com", verifiedUser.getEmail());
    }

    @Test
    void passwordResetCodeCannotBeReusedAfterSuccessfulVerification() throws Exception {
        String resetPurposeKey = "password-reset:once@example.com";
        seedVerificationCode(resetPurposeKey, resetPurposeKey, "777888");
        User user = new User();
        user.setEmail("once@example.com");
        user.setStatus("ACTIVE");
        when(userService.findByUsernameOrPhoneOrEmail("once@example.com")).thenReturn(user);

        User verifiedUser = service.verifyPasswordResetCode("once@example.com", "777888", "203.0.113.31");
        EmailLoginException replayFailure = assertThrows(
                EmailLoginException.class,
                () -> service.verifyPasswordResetCode("once@example.com", "777888", "203.0.113.31"));

        assertEquals("once@example.com", verifiedUser.getEmail());
        assertEquals("INVALID_CODE", replayFailure.getCode());
    }

    @Test
    @SuppressWarnings("unchecked")
    void verifyLoginCodeWithRedisUsesAtomicLuaScriptAndEnforcesLockout() {
        StringRedisTemplate redisTemplate = mock(StringRedisTemplate.class);
        ValueOperations<String, String> valueOperations = mock(ValueOperations.class);
        when(redisTemplate.opsForValue()).thenReturn(valueOperations);
        when(valueOperations.increment(anyString())).thenReturn(1L);
        when(redisTemplate.execute(any(RedisScript.class), anyList(), any(), any(), any()))
                .thenReturn(1L, 0L, -1L);
        ObjectProvider<StringRedisTemplate> redisProvider = mock(ObjectProvider.class);
        when(redisProvider.getIfAvailable()).thenReturn(redisTemplate);
        TestEmailLoginService redisService = new TestEmailLoginService(userService, mailProperties(), redisProvider);

        User user = new User();
        user.setEmail("redis@example.com");
        user.setStatus("ACTIVE");
        when(userService.findByUsernameOrPhoneOrEmail("redis@example.com")).thenReturn(user);

        User verified = redisService.verifyLoginCode("redis@example.com", "123456", "203.0.113.40");
        assertEquals("redis@example.com", verified.getEmail());

        EmailLoginException replay = assertThrows(
                EmailLoginException.class,
                () -> redisService.verifyLoginCode("redis@example.com", "123456", "203.0.113.40"));
        assertEquals("INVALID_CODE", replay.getCode());

        EmailLoginException lockout = assertThrows(
                EmailLoginException.class,
                () -> redisService.verifyLoginCode("redis@example.com", "999999", "203.0.113.40"));
        assertEquals("TOO_MANY_ATTEMPTS", lockout.getCode());

        verify(redisTemplate, never()).opsForHash();
    }

    @Test
    void verifyLoginCodeInMemoryAllowsOnlyOneWinnerUnderConcurrentVerification() throws Exception {
        seedVerificationCode("race@example.com", "race@example.com", "654321");
        User user = new User();
        user.setEmail("race@example.com");
        user.setStatus("ACTIVE");
        when(userService.findByUsernameOrPhoneOrEmail("race@example.com")).thenReturn(user);

        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger successes = new AtomicInteger();
        AtomicInteger invalidFailures = new AtomicInteger();
        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            Runnable task = () -> {
                ready.countDown();
                try {
                    start.await();
                    service.verifyLoginCode("race@example.com", "654321", "203.0.113.41");
                    successes.incrementAndGet();
                } catch (EmailLoginException ex) {
                    if ("INVALID_CODE".equals(ex.getCode())) {
                        invalidFailures.incrementAndGet();
                    }
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                }
            };
            Future<?> first = executor.submit(task);
            Future<?> second = executor.submit(task);
            ready.await();
            start.countDown();
            first.get();
            second.get();
        } finally {
            executor.shutdownNow();
        }

        assertEquals(1, successes.get());
        assertEquals(1, invalidFailures.get());
    }

    @Test
    void guestAccountCanReceiveAndVerifyClaimCodeButCannotUseLoginCodeToSignIn() {
        User guest = new User();
        guest.setId(44L);
        guest.setEmail("guest@example.com");
        guest.setStatus("GUEST");
        when(userService.findByUsernameOrPhoneOrEmail("guest@example.com")).thenReturn(guest);

        service.sendLoginCode("guest@example.com", "203.0.113.50");
        assertEquals(0, service.getPaddingCalls());
        String sentCode = service.getLastSentCode();
        assertTrue(sentCode != null && sentCode.length() == 6);

        User claimed = service.verifyGuestClaimCode("guest@example.com", sentCode, "203.0.113.50");
        assertEquals(44L, claimed.getId());

        // Sending a second code after clearing cooldown or using seeded code must still be rejected by verifyLoginCode
        try {
            seedVerificationCode("guest@example.com", "guest@example.com", "135790");
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        EmailLoginException loginRejected = assertThrows(
                EmailLoginException.class,
                () -> service.verifyLoginCode("guest@example.com", "135790", "203.0.113.51"));
        assertEquals("INVALID_CODE", loginRejected.getCode());
    }

    @Test
    void verifyGuestClaimCodeRejectsActiveAndBannedAccounts() throws Exception {
        User active = new User();
        active.setId(45L);
        active.setEmail("active@example.com");
        active.setStatus("ACTIVE");
        when(userService.findByUsernameOrPhoneOrEmail("active@example.com")).thenReturn(active);
        seedVerificationCode("active@example.com", "active@example.com", "246810");

        EmailLoginException activeRejected = assertThrows(
                EmailLoginException.class,
                () -> service.verifyGuestClaimCode("active@example.com", "246810", "203.0.113.52"));
        assertEquals("INVALID_CODE", activeRejected.getCode());

        User banned = new User();
        banned.setId(46L);
        banned.setEmail("banned@example.com");
        banned.setStatus("BANNED");
        when(userService.findByUsernameOrPhoneOrEmail("banned@example.com")).thenReturn(banned);
        service.sendLoginCode("banned@example.com", "203.0.113.53");
        assertTrue(service.getPaddingCalls() > 0);
    }

    private MailAccountProperties mailProperties() {
        return mailProperties("ShopMX");
    }

    private MailAccountProperties mailProperties(String brandName) {
        MailAccountProperties properties = new MailAccountProperties();
        properties.setBrandName(brandName);
        properties.setResendIntervalSeconds(10);
        properties.setSendWindowMinutes(1);
        properties.setMaxSendAttemptsPerWindow(2);
        properties.setVerifyWindowMinutes(1);
        properties.setMaxVerifyFailuresPerWindow(2);

        MailAccountProperties.Account account = new MailAccountProperties.Account();
        account.setHost("smtp.example.com");
        account.setPort(465);
        account.setUsername("no-reply@example.com");
        account.setPassword("mail-password");
        account.setFrom("no-reply@example.com");
        account.setSsl(true);
        account.setStarttls(false);
        properties.setAccounts(List.of(account));
        return properties;
    }

    @SuppressWarnings("unchecked")
    private ObjectProvider<StringRedisTemplate> noRedisProvider() {
        ObjectProvider<StringRedisTemplate> redisTemplateProvider = mock(ObjectProvider.class);
        when(redisTemplateProvider.getIfAvailable()).thenReturn(null);
        return redisTemplateProvider;
    }

    @SuppressWarnings("unchecked")
    private void seedVerificationCode(String storeKey, String hashKey, String code) throws Exception {
        Method hashCode = EmailLoginService.class.getDeclaredMethod("hashCode", String.class, String.class);
        hashCode.setAccessible(true);
        seedVerificationCode(storeKey, (String) hashCode.invoke(service, hashKey, code));
    }

    @SuppressWarnings("unchecked")
    private void seedVerificationCode(String storeKey, String codeHash) throws Exception {
        Field codesField = EmailLoginService.class.getDeclaredField("codes");
        codesField.setAccessible(true);
        Map<String, Object> codes = (Map<String, Object>) codesField.get(service);
        java.lang.reflect.Constructor<?> constructor = Class
                .forName("com.example.shop.service.EmailLoginService$VerificationCode")
                .getDeclaredConstructor(String.class, java.time.Instant.class, java.time.Instant.class);
        constructor.setAccessible(true);
        Object verificationCode = constructor.newInstance(
                codeHash,
                java.time.Instant.now().plusSeconds(60),
                java.time.Instant.now());
        codes.put(storeKey, verificationCode);
    }

    private static class TestEmailLoginService extends EmailLoginService {
        private int paddingCalls;
        private String lastSentCode;

        TestEmailLoginService(UserService userService,
                              MailAccountProperties mailAccountProperties,
                              ObjectProvider<StringRedisTemplate> redisTemplateProvider) {
            super(userService, mailAccountProperties, redisTemplateProvider);
        }

        @Override
        protected void sleepForPadding(Duration duration) {
            paddingCalls++;
        }

        @Override
        protected void sendMail(String to, String code, String purposeLabel) {
            this.lastSentCode = code;
        }

        int getPaddingCalls() {
            return paddingCalls;
        }

        String getLastSentCode() {
            return lastSentCode;
        }
    }
}
