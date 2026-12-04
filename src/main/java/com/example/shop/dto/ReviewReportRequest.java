package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.Size;

@Data
public class ReviewReportRequest {
    @Size(max = 300)
    private String reason;
}
