package com.example.shop.controller;

import com.example.shop.dto.MyProductQuestionResponse;
import com.example.shop.dto.ProductQuestionCreateRequest;
import com.example.shop.dto.ProductQuestionHelpfulResponse;
import com.example.shop.dto.ProductQuestionPublicResponse;
import com.example.shop.entity.ProductQuestion;
import com.example.shop.module.catalog.ProductQuestionModule;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import javax.validation.Valid;
import javax.validation.constraints.Positive;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/product-questions")
@RequiredArgsConstructor
@Validated
public class ProductQuestionController {
    private static final int DEFAULT_MY_QUESTIONS_SIZE = 20;
    private static final int MAX_MY_QUESTIONS_SIZE = 50;

    private final ProductQuestionModule questionService;

    public ResponseEntity<?> getQuestions(Long productId) {
        return getQuestions(productId, null, null, null);
    }

    @GetMapping("/product/{productId}")
    public ResponseEntity<?> getQuestions(
            @Positive @PathVariable Long productId,
            @RequestParam(required = false) String sort,
            @RequestParam(required = false) String search,
            Authentication authentication) {
        Long currentUserId = null;
        if (authentication != null && authentication.getPrincipal() instanceof UserDetailsImpl) {
            currentUserId = ((UserDetailsImpl) authentication.getPrincipal()).getId();
        }
        boolean isDefault = currentUserId == null
                && (sort == null || sort.isBlank())
                && (search == null || search.isBlank());
        if (isDefault) {
            return ResponseEntity.ok(questionService.getPublicByProductId(productId));
        }
        return ResponseEntity.ok(questionService.getPublicByProductId(productId, currentUserId, sort, search));
    }

    @PostMapping("/{questionId}/helpful")
    public ResponseEntity<ProductQuestionHelpfulResponse> toggleHelpful(
            @Positive @PathVariable Long questionId,
            Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        return ResponseEntity.ok(questionService.toggleHelpful(questionId, userId));
    }

    @GetMapping("/me")
    public ResponseEntity<Map<String, Object>> getMyQuestions(
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        int safePage = page == null || page < 0 ? 0 : page;
        int safeSize = size == null ? DEFAULT_MY_QUESTIONS_SIZE : Math.max(1, Math.min(size, MAX_MY_QUESTIONS_SIZE));
        List<MyProductQuestionResponse> items = questionService.getMyQuestions(userDetails.getId(), safePage, safeSize);
        long total = questionService.countMyQuestions(userDetails.getId());
        long totalPages = total == 0 ? 0 : (total + safeSize - 1) / safeSize;

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("items", items);
        body.put("page", safePage);
        body.put("size", safeSize);
        body.put("total", total);
        body.put("totalPages", totalPages);
        return ResponseEntity.ok(body);
    }

    @PostMapping("/product/{productId}")
    public ResponseEntity<?> askQuestion(
            @Positive @PathVariable Long productId,
            @Valid @RequestBody(required = false) ProductQuestionCreateRequest body,
            Authentication authentication) {
        ProductQuestion question = questionService.ask(
                productId,
                SecurityUtils.requireUser(authentication).getId(),
                body == null ? null : body.getQuestion());
        return ResponseEntity.ok(ProductQuestionPublicResponse.from(question, productId));
    }

    @PutMapping("/me/{questionId}")
    public ResponseEntity<MyProductQuestionResponse> updateMyQuestion(
            @Positive @PathVariable Long questionId,
            @Valid @RequestBody(required = false) ProductQuestionCreateRequest body,
            Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Question payload is required");
        }
        try {
            return ResponseEntity.ok(questionService.updateOwnQuestion(questionId, userId, body.getQuestion()));
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        }
    }

    @DeleteMapping("/me/{questionId}")
    public ResponseEntity<Map<String, Object>> deleteMyQuestion(
            @Positive @PathVariable Long questionId,
            Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        questionService.deleteOwnQuestion(questionId, userId);
        return ResponseEntity.ok(Map.of(
                "message", "Question deleted",
                "questionId", questionId
        ));
    }
}
