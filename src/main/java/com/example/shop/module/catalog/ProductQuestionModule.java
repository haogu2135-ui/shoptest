package com.example.shop.module.catalog;

import com.example.shop.dto.MyProductQuestionResponse;
import com.example.shop.dto.ProductQuestionHelpfulResponse;
import com.example.shop.dto.ProductQuestionPublicResponse;
import com.example.shop.entity.ProductQuestion;

import java.util.List;

/** Product question and answer boundary used by the storefront catalog. */
public interface ProductQuestionModule {
    List<ProductQuestionPublicResponse> getPublicByProductId(Long productId);

    default List<ProductQuestionPublicResponse> getPublicByProductId(Long productId, Long currentUserId, String sort, String search) {
        return getPublicByProductId(productId);
    }

    ProductQuestion ask(Long productId, Long userId, String question);

    default ProductQuestionHelpfulResponse toggleHelpful(Long questionId, Long userId) {
        throw new UnsupportedOperationException("Product question helpful voting is not supported");
    }

    default List<MyProductQuestionResponse> getMyQuestions(Long userId, int page, int size) {
        return List.of();
    }

    default long countMyQuestions(Long userId) {
        return 0L;
    }

    default void deleteOwnQuestion(Long questionId, Long userId) {
        throw new UnsupportedOperationException("Product question deletion is not supported");
    }

    default MyProductQuestionResponse updateOwnQuestion(Long questionId, Long userId, String questionText) {
        throw new UnsupportedOperationException("Product question editing is not supported");
    }
}
