package com.example.shop.controller;

import com.example.shop.dto.LoyaltyRedeemRequest;
import com.example.shop.dto.LoyaltyRedeemResponse;
import com.example.shop.dto.LoyaltySummaryResponse;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.LoyaltyService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import javax.validation.Valid;

@RestController
@RequestMapping("/loyalty")
@RequiredArgsConstructor
@Validated
@Slf4j
public class LoyaltyController {
    private final LoyaltyService loyaltyService;

    @GetMapping("/me")
    public ResponseEntity<LoyaltySummaryResponse> getMyLoyalty(Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        log.debug("Fetching loyalty summary for userId={}", userDetails.getId());
        return ResponseEntity.ok(loyaltyService.getMyLoyaltySummary(userDetails.getId()));
    }

    @PostMapping("/me/redeem")
    public ResponseEntity<LoyaltyRedeemResponse> redeemReward(
            @Valid @RequestBody(required = false) LoyaltyRedeemRequest request,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        if (request == null || request.getRewardCode() == null || request.getRewardCode().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "rewardCode is required");
        }
        try {
            LoyaltyRedeemResponse response = loyaltyService.redeemReward(userDetails.getId(), request.getRewardCode());
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException ex) {
            log.warn("Loyalty reward redemption rejected for userId={}, rewardCode={}: {}",
                    userDetails.getId(), request.getRewardCode(), ex.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage(), ex);
        }
    }
}
