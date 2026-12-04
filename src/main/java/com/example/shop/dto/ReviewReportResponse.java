package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class ReviewReportResponse {
    private Long reviewId;
    private int reportedCount;
    private boolean alreadyReported;
}
