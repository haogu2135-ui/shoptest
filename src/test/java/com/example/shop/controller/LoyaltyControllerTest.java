package com.example.shop.controller;

import com.example.shop.dto.LoyaltyRedeemRequest;
import com.example.shop.dto.LoyaltyRedeemResponse;
import com.example.shop.dto.LoyaltySummaryResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.UserCoupon;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.LoyaltyService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LoyaltyControllerTest {

    @Test
    void getMyLoyaltyReturnsAuthenticatedSummary() {
        LoyaltyService loyaltyService = mock(LoyaltyService.class);
        LoyaltyController controller = new LoyaltyController(loyaltyService);
        LoyaltySummaryResponse summary = new LoyaltySummaryResponse(
                750,
                1250,
                new BigDecimal("2100.00"),
                "SILVER",
                new BigDecimal("1.25"),
                "GOLD",
                new BigDecimal("3900.00"),
                LoyaltyService.rewardCatalog(),
                List.of()
        );
        when(loyaltyService.getMyLoyaltySummary(18L)).thenReturn(summary);

        ResponseEntity<LoyaltySummaryResponse> response = controller.getMyLoyalty(customerAuth(18L));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertNotNull(response.getBody());
        assertEquals(750, response.getBody().getPointsBalance());
        assertEquals("SILVER", response.getBody().getTier());
        verify(loyaltyService).getMyLoyaltySummary(18L);
    }

    @Test
    void redeemRewardReturnsVoucherAndMapsErrorsToBadRequest() {
        LoyaltyService loyaltyService = mock(LoyaltyService.class);
        LoyaltyController controller = new LoyaltyController(loyaltyService);
        Coupon coupon = new Coupon();
        coupon.setId(300L);
        coupon.setCode("LOY-18-ABCD1234");
        coupon.setScope("PRIVATE");
        UserCoupon userCoupon = new UserCoupon();
        userCoupon.setId(400L);
        userCoupon.setUserId(18L);
        userCoupon.setCouponId(300L);
        userCoupon.setStatus("UNUSED");
        when(loyaltyService.redeemReward(18L, "REWARD_50"))
                .thenReturn(new LoyaltyRedeemResponse(250, coupon, userCoupon));

        ResponseEntity<LoyaltyRedeemResponse> response = controller.redeemReward(
                new LoyaltyRedeemRequest("REWARD_50"),
                customerAuth(18L)
        );

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertNotNull(response.getBody());
        assertEquals(250, response.getBody().getPointsBalance());
        assertEquals("LOY-18-ABCD1234", response.getBody().getCoupon().getCode());

        ResponseStatusException blankErr = assertThrows(
                ResponseStatusException.class,
                () -> controller.redeemReward(new LoyaltyRedeemRequest("  "), customerAuth(18L))
        );
        assertEquals(HttpStatus.BAD_REQUEST, blankErr.getStatus());

        when(loyaltyService.redeemReward(18L, "REWARD_300"))
                .thenThrow(new IllegalArgumentException("Insufficient loyalty points balance"));
        ResponseStatusException insufficientErr = assertThrows(
                ResponseStatusException.class,
                () -> controller.redeemReward(new LoyaltyRedeemRequest("REWARD_300"), customerAuth(18L))
        );
        assertEquals(HttpStatus.BAD_REQUEST, insufficientErr.getStatus());
    }

    private Authentication customerAuth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId,
                "member" + userId,
                "member" + userId + "@example.com",
                "ACTIVE",
                "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_USER"))
        );
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
