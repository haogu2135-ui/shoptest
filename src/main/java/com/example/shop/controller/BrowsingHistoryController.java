package com.example.shop.controller;

import com.example.shop.dto.BrowsingHistoryResponse;
import com.example.shop.dto.BrowsingHistorySyncRequest;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.BrowsingHistoryService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import javax.validation.constraints.Positive;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/browsing-history")
@RequiredArgsConstructor
@Validated
public class BrowsingHistoryController {
    private final BrowsingHistoryService browsingHistoryService;

    @GetMapping("/me")
    public ResponseEntity<List<BrowsingHistoryResponse>> getMyHistory(
            @RequestParam(required = false) Long categoryId,
            @RequestParam(required = false) Boolean inStockOnly,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) Integer limit,
            Authentication authentication) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(
                browsingHistoryService.getHistory(user.getId(), categoryId, inStockOnly, keyword, limit));
    }

    @PostMapping("/me/{productId}")
    public ResponseEntity<BrowsingHistoryResponse> recordView(
            @PathVariable @Positive(message = "productId must be positive") Long productId,
            Authentication authentication) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(browsingHistoryService.recordView(user.getId(), productId));
    }

    @PostMapping("/me/sync")
    public ResponseEntity<List<BrowsingHistoryResponse>> syncHistory(
            @Valid @RequestBody(required = false) BrowsingHistorySyncRequest body,
            Authentication authentication) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        List<Long> productIds = body == null ? List.of() : body.getProductIds();
        return ResponseEntity.ok(browsingHistoryService.syncHistory(user.getId(), productIds));
    }

    @DeleteMapping("/me/{productId}")
    public ResponseEntity<Map<String, String>> removeProduct(
            @PathVariable @Positive(message = "productId must be positive") Long productId,
            Authentication authentication) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        browsingHistoryService.removeProduct(user.getId(), productId);
        return ResponseEntity.ok(Map.of("message", "Removed from browsing history"));
    }

    @DeleteMapping("/me")
    public ResponseEntity<Map<String, Object>> clearHistory(Authentication authentication) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        int deleted = browsingHistoryService.clearAll(user.getId());
        return ResponseEntity.ok(Map.of(
                "message", "Browsing history cleared",
                "deleted", deleted
        ));
    }
}
