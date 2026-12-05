package com.example.shop.dto;

import lombok.Data;

import java.util.List;

@Data
public class AdminNotificationSendRequest {
    private List<Long> userIds;
    private String type;
    private String title;
    private String message;
    private String contentFormat;
}
