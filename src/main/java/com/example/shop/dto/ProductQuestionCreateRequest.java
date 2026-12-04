package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

@Data
public class ProductQuestionCreateRequest {
    @NotBlank(message = "Question is required")
    @Size(max = 1000, message = "Question is too long")
    private String question;
}
