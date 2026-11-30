package com.example.shop.module.catalog;

import com.example.shop.dto.ProductQuestionPublicResponse;
import com.example.shop.entity.ProductQuestion;

import java.util.List;

/** Product question and answer boundary used by the storefront catalog. */
public interface ProductQuestionModule {
    List<ProductQuestionPublicResponse> getPublicByProductId(Long productId);

    ProductQuestion ask(Long productId, Long userId, String question);
}
