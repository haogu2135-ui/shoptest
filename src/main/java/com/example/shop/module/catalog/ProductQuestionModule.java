package com.example.shop.module.catalog;

import com.example.shop.dto.MyProductQuestionResponse;
import com.example.shop.dto.ProductQuestionPublicResponse;
import com.example.shop.entity.ProductQuestion;

import java.util.List;

/** Product question and answer boundary used by the storefront catalog. */
public interface ProductQuestionModule {
    List<ProductQuestionPublicResponse> getPublicByProductId(Long productId);

    ProductQuestion ask(Long productId, Long userId, String question);

    default List<MyProductQuestionResponse> getMyQuestions(Long userId, int page, int size) {
        return List.of();
    }

    default long countMyQuestions(Long userId) {
        return 0L;
    }
}
