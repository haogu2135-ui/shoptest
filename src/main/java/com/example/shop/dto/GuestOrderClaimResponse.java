package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class GuestOrderClaimResponse {
    private int claimedCount;
    private List<String> claimedOrderNos;
    private int totalPointsAwarded;
    private int newPointsBalance;
    private String tier;
}
