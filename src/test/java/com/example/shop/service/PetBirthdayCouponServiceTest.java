package com.example.shop.service;

import com.example.shop.entity.PetBirthdayCouponConfig;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.PetBirthdayCouponConfigRepository;
import com.example.shop.repository.PetBirthdayCouponGrantMapper;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.UserCouponMapper;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class PetBirthdayCouponServiceTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/service/PetBirthdayCouponService.java");

    @Test
    void petBirthdayCouponServiceKeepsScheduledGrantAndIdempotentReservationContract() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("@Scheduled(cron = \"${pet.birthday-coupon.cron:0 10 0 * * *}\")"));
        assertTrue(source.contains("grantBirthdayCoupons(LocalDate.now());"));
        assertTrue(source.contains("petProfileMapper.findBirthdayPetsAfterId("));
        assertTrue(source.contains("petProfileMapper.findBirthdayPetsByUserId("));
        assertTrue(source.contains("\"pet.birthday-coupon-scan-batch-size\""));
        assertTrue(source.contains("HARD_BIRTHDAY_SCAN_BATCH_SIZE = 1_000"));
        assertTrue(source.contains("HARD_BIRTHDAY_REISSUE_PET_LIMIT = 50"));
        assertTrue(source.contains("if (nextAfterId == currentAfterId || pets.size() < batchSize)"));
        assertTrue(source.contains("grantMapper.countByUserIdsAndBirthdayYear(userIds, birthdayYear)"));
        assertTrue(source.contains("grantCounts.merge(pet.getUserId(), 1, Integer::sum)"));
        assertTrue(source.contains("int reserved = grantMapper.insertIgnore(pet.getId(), pet.getUserId(), coupon.getId(), date.getYear());"));
        assertTrue(source.contains("if (reserved == 0)"));
        assertTrue(source.contains("userCouponMapper.insert(userCoupon);"));
        assertTrue(source.contains("couponRepository.incrementClaimedQuantity(coupon.getId());"));

        String mapper = Files.readString(
                Path.of("src/main/resources/mapper/PetProfileMapper.xml"), StandardCharsets.UTF_8);
        assertTrue(mapper.contains("id=\"findBirthdayPetsAfterId\""));
        assertTrue(mapper.contains("INNER JOIN users u ON u.id = p.user_id"));
        assertTrue(mapper.contains("AND u.status = 'ACTIVE'"));
        assertTrue(mapper.contains("AND p.id &gt; #{afterId}"));
        assertTrue(mapper.contains("ORDER BY p.id ASC"));
        assertTrue(mapper.contains("LIMIT #{limit}"));
        assertTrue(mapper.contains("id=\"findBirthdayPetsByUserId\""));
        String grantMapper = Files.readString(
                Path.of("src/main/resources/mapper/PetBirthdayCouponGrantMapper.xml"), StandardCharsets.UTF_8);
        assertTrue(grantMapper.contains("id=\"countByUserIdsAndBirthdayYear\""));
        assertTrue(grantMapper.contains("GROUP BY user_id"));
    }

    @Test
    void petBirthdayCouponServiceKeepsConfigValidationAndReissueSafetyContract() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("private static final long DEFAULT_CONFIG_ID = 1L;"));
        assertTrue(source.contains("config.setCouponType(normalizeType(request.getCouponType()));"));
        assertTrue(source.contains("validateConfig(config);"));
        assertTrue(source.contains("Valid days must be between 1 and 365"));
        assertTrue(source.contains("Max benefits per user cannot be negative"));
        assertTrue(source.contains("Coupon quantity must be positive"));
        assertTrue(source.contains("Reduction amount is required"));
        assertTrue(source.contains("Discount percent must be between 1 and 99"));
        assertTrue(source.contains("userCouponMapper.countUsedByCouponId(coupon.getId()) > 0"));
        assertTrue(source.contains("couponRepository.decrementClaimedQuantity(coupon.getId(), deleted);"));
        assertTrue(source.contains("grantMapper.deleteByPetIdAndBirthdayYear(pet.getId(), date.getYear());"));
        assertTrue(source.contains("\"pet-profile.max-per-user\", 10"));
        assertTrue(source.contains("birthdayReissuePetLimit()"));
    }

    @Test
    void scheduledGrantTodayBirthdayCouponsUsesDistributedSchedulerLease() {
        PetProfileMapper petProfileMapper = mock(PetProfileMapper.class);
        CouponRepository couponRepository = mock(CouponRepository.class);
        PetBirthdayCouponConfigRepository configRepository = mock(PetBirthdayCouponConfigRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        PetBirthdayCouponGrantMapper grantMapper = mock(PetBirthdayCouponGrantMapper.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        SchedulerLeaseService leaseService = mock(SchedulerLeaseService.class);

        PetBirthdayCouponService service = new PetBirthdayCouponService(
                petProfileMapper, couponRepository, configRepository, userCouponMapper, grantMapper, runtimeConfig);
        service.setSchedulerLeaseService(leaseService);

        when(leaseService.runWithLease(eq(PetBirthdayCouponService.BIRTHDAY_COUPON_LEASE_KEY), any(Duration.class), any(Runnable.class)))
                .thenReturn(false);
        service.grantTodayBirthdayCoupons();
        verify(leaseService).runWithLease(eq(PetBirthdayCouponService.BIRTHDAY_COUPON_LEASE_KEY), any(Duration.class), any(Runnable.class));
        verifyNoInteractions(configRepository);

        PetBirthdayCouponConfig disabledConfig = new PetBirthdayCouponConfig();
        disabledConfig.setEnabled(false);
        when(configRepository.findById(1L)).thenReturn(Optional.of(disabledConfig));
        when(leaseService.runWithLease(eq(PetBirthdayCouponService.BIRTHDAY_COUPON_LEASE_KEY), any(Duration.class), any(Runnable.class)))
                .thenAnswer(invocation -> {
                    Runnable task = invocation.getArgument(2);
                    task.run();
                    return true;
                });
        service.grantTodayBirthdayCoupons();
        verify(configRepository).findById(1L);
    }

    @Test
    void grantTodayBirthdayCouponsOpensTransactionOnlyInsideRedisLeaseCallback() throws Exception {
        assertTrue(PetBirthdayCouponService.class.getMethod("grantTodayBirthdayCoupons")
                .getAnnotation(org.springframework.transaction.annotation.Transactional.class) == null);

        PetProfileMapper petProfileMapper = mock(PetProfileMapper.class);
        CouponRepository couponRepository = mock(CouponRepository.class);
        PetBirthdayCouponConfigRepository configRepository = mock(PetBirthdayCouponConfigRepository.class);
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        PetBirthdayCouponGrantMapper grantMapper = mock(PetBirthdayCouponGrantMapper.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        SchedulerLeaseService leaseService = mock(SchedulerLeaseService.class);
        org.springframework.transaction.PlatformTransactionManager txManager = mock(org.springframework.transaction.PlatformTransactionManager.class);
        org.springframework.transaction.TransactionStatus txStatus = mock(org.springframework.transaction.TransactionStatus.class);
        when(txManager.getTransaction(any())).thenReturn(txStatus);

        PetBirthdayCouponService service = new PetBirthdayCouponService(
                petProfileMapper, couponRepository, configRepository, userCouponMapper, grantMapper, runtimeConfig);
        service.setSchedulerLeaseService(leaseService);
        service.setTransactionManager(txManager);

        // Idle replica (lease not acquired) must NEVER open a DB transaction
        when(leaseService.runWithLease(eq(PetBirthdayCouponService.BIRTHDAY_COUPON_LEASE_KEY), any(Duration.class), any(Runnable.class)))
                .thenReturn(false);
        service.grantTodayBirthdayCoupons();
        verifyNoInteractions(txManager);

        // Leader replica (lease acquired) executes inside TransactionTemplate
        PetBirthdayCouponConfig disabledConfig = new PetBirthdayCouponConfig();
        disabledConfig.setEnabled(false);
        when(configRepository.findById(1L)).thenReturn(Optional.of(disabledConfig));
        when(leaseService.runWithLease(eq(PetBirthdayCouponService.BIRTHDAY_COUPON_LEASE_KEY), any(Duration.class), any(Runnable.class)))
                .thenAnswer(invocation -> {
                    Runnable task = invocation.getArgument(2);
                    task.run();
                    return true;
                });
        service.grantTodayBirthdayCoupons();
        verify(txManager).getTransaction(any());
        verify(txManager).commit(txStatus);
    }
}
