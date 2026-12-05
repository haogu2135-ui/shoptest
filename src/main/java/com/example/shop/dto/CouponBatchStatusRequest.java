package com.example.shop.dto;

import lombok.Data;

import java.util.List;

@Data
public class CouponBatchStatusRequest {
    private List<Long> ids;
    private String status;
}
