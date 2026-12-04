package com.example.shop.dto;

import com.example.shop.entity.Product;
import com.example.shop.entity.ProductQuestion;
import lombok.Data;

import java.time.LocalDateTime;

@Data
public class MyProductQuestionResponse {
    private Long id;
    private Long productId;
    private String productName;
    private String productImageUrl;
    private String question;
    private String answer;
    private LocalDateTime answeredAt;
    private LocalDateTime createdAt;

    public static MyProductQuestionResponse from(ProductQuestion entity) {
        MyProductQuestionResponse dto = new MyProductQuestionResponse();
        if (entity == null) {
            return dto;
        }
        dto.setId(entity.getId());
        Product product = entity.getProduct();
        dto.setProductId(product != null ? product.getId() : null);
        dto.setProductName(product != null ? product.getName() : null);
        dto.setProductImageUrl(product != null ? product.getImageUrl() : null);
        dto.setQuestion(entity.getQuestion());
        dto.setAnswer(entity.getAnswer());
        dto.setAnsweredAt(entity.getAnsweredAt());
        dto.setCreatedAt(entity.getCreatedAt());
        return dto;
    }
}
