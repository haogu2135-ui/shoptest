package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class ProductQuestionHelpfulResponse {
    private Long questionId;
    private int helpfulCount;
    private boolean helpful;
}
