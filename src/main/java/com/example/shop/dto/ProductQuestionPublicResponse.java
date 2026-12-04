package com.example.shop.dto;

import com.example.shop.entity.ProductQuestion;

import java.time.LocalDateTime;

public class ProductQuestionPublicResponse {
    private Long id;
    private Long productId;
    private String question;
    private String answer;
    private LocalDateTime answeredAt;
    private LocalDateTime createdAt;
    private int helpfulCount;
    private boolean userHasVotedHelpful;

    public static ProductQuestionPublicResponse from(ProductQuestion question, Long productId) {
        return from(question, productId, false);
    }

    public static ProductQuestionPublicResponse from(ProductQuestion question, Long productId, boolean userHasVotedHelpful) {
        ProductQuestionPublicResponse response = new ProductQuestionPublicResponse();
        response.setId(question == null ? null : question.getId());
        response.setProductId(productId);
        response.setQuestion(question == null ? null : question.getQuestion());
        response.setAnswer(question == null ? null : question.getAnswer());
        response.setAnsweredAt(question == null ? null : question.getAnsweredAt());
        response.setCreatedAt(question == null ? null : question.getCreatedAt());
        response.setHelpfulCount(question == null ? 0 : Math.max(0, question.getHelpfulCount()));
        response.setUserHasVotedHelpful(userHasVotedHelpful);
        return response;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public Long getProductId() {
        return productId;
    }

    public void setProductId(Long productId) {
        this.productId = productId;
    }

    public String getQuestion() {
        return question;
    }

    public void setQuestion(String question) {
        this.question = question;
    }

    public String getAnswer() {
        return answer;
    }

    public void setAnswer(String answer) {
        this.answer = answer;
    }

    public LocalDateTime getAnsweredAt() {
        return answeredAt;
    }

    public void setAnsweredAt(LocalDateTime answeredAt) {
        this.answeredAt = answeredAt;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public int getHelpfulCount() {
        return helpfulCount;
    }

    public void setHelpfulCount(int helpfulCount) {
        this.helpfulCount = helpfulCount;
    }

    public boolean isUserHasVotedHelpful() {
        return userHasVotedHelpful;
    }

    public void setUserHasVotedHelpful(boolean userHasVotedHelpful) {
        this.userHasVotedHelpful = userHasVotedHelpful;
    }
}
