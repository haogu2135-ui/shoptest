package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class ReviewHelpfulResponse {
    private Long reviewId;
    private int helpfulCount;
    private boolean voted;
}
