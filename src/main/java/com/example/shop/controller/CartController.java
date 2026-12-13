package com.example.shop.controller;

import com.example.shop.dto.CartAddRequest;
import com.example.shop.dto.CartItemResponse;
import com.example.shop.dto.CartSummaryResponse;
import com.example.shop.dto.SavedCartItemResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.module.cart.CartMergeItem;
import com.example.shop.module.cart.CartMergeResult;
import com.example.shop.module.cart.CartModule;
import com.example.shop.module.cart.CartSpecsUpdateResult;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.SavedCartItemService;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import javax.validation.Valid;
import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.ArrayList;
import org.springframework.validation.annotation.Validated;

@RestController
@RequestMapping("/cart")
@Validated
@Slf4j
public class CartController {
    private static final int MAX_CART_REQUEST_QUANTITY = 999;
    private static final int MAX_SELECTED_SPECS_LENGTH = 1000;

    private final CartModule cartService;
    private final SavedCartItemService savedCartItemService;

    @Autowired
    public CartController(CartModule cartService,
                          @Autowired(required = false) SavedCartItemService savedCartItemService) {
        this.cartService = cartService;
        this.savedCartItemService = savedCartItemService;
    }

    CartController(CartModule cartService) {
        this(cartService, null);
    }

    @GetMapping
    public List<CartItemResponse> getCartItems(@RequestParam(required = false) Long userId, Authentication authentication) {
        Long effectiveUserId = resolveCartUserId(userId, authentication);
        return toResponses(cartService.getCartItems(effectiveUserId));
    }

    @GetMapping("/me")
    public List<CartItemResponse> getMyCartItems(Authentication authentication) {
        return toResponses(cartService.getCartItems(SecurityUtils.requireUser(authentication).getId()));
    }

    @GetMapping("/me/summary")
    public ResponseEntity<CartSummaryResponse> getMyCartSummary(Authentication authentication) {
        return ResponseEntity.ok(cartService.getCartSummary(SecurityUtils.requireUser(authentication).getId()));
    }

    @PostMapping("/add")
    public ResponseEntity<?> addToCart(@RequestParam @Min(1) Long userId,
                         @RequestParam @Min(1) Long productId,
                         @RequestParam @Min(1) @Max(MAX_CART_REQUEST_QUANTITY) Integer quantity,
                         @RequestParam(required = false) @Size(max = MAX_SELECTED_SPECS_LENGTH) String selectedSpecs,
                         Authentication authentication) {
        try {
            SecurityUtils.assertSelf(authentication, userId);
            cartService.addToCart(userId, productId, quantity, selectedSpecs);
            return ResponseEntity.ok().build();
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping
    public ResponseEntity<?> addToCart(@Valid @RequestBody(required = false) CartAddRequest request,
                                       Authentication authentication) {
        if (request == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Cart item payload is required"));
        }
        try {
            Long userId = resolveCartUserId(request.getUserId(), authentication);
            cartService.addToCart(userId, request.getProductId(), request.getQuantity(), request.getSelectedSpecs());
            return ResponseEntity.ok().build();
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/me/add")
    public ResponseEntity<?> addToMyCart(@RequestParam @Min(1) Long productId,
                         @RequestParam @Min(1) @Max(MAX_CART_REQUEST_QUANTITY) Integer quantity,
                         @RequestParam(required = false) @Size(max = MAX_SELECTED_SPECS_LENGTH) String selectedSpecs,
                         Authentication authentication) {
        try {
            cartService.addToCart(SecurityUtils.requireUser(authentication).getId(), productId, quantity, selectedSpecs);
            return ResponseEntity.ok().build();
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/me/merge")
    public ResponseEntity<?> mergeMyCart(@RequestBody(required = false) CartMergeRequest request,
                                         Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        if (request == null || request.getItems() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Cart merge items are required"));
        }
        try {
            CartMergeResult result = cartService.mergeGuestCart(userId, request.getItems());
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("requested", result.getRequested());
            body.put("merged", result.getMerged());
            body.put("addedQuantity", result.getAddedQuantity());
            body.put("failed", result.getFailed());
            body.put("failures", result.getFailures());
            body.put("items", toResponses(cartService.getCartItems(userId)));
            return ResponseEntity.ok(body);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/update")
    public ResponseEntity<?> updateQuantity(@RequestParam @Min(1) Long cartItemId,
                             @RequestParam @Min(1) @Max(MAX_CART_REQUEST_QUANTITY) Integer quantity,
                             Authentication authentication) {
        try {
            CartItem item = cartService.getCartItem(cartItemId);
            if (item == null) {
                return ResponseEntity.notFound().build();
            }
            SecurityUtils.assertSelf(authentication, item.getUserId());
            if (!cartService.updateQuantity(cartItemId, quantity)) {
                return ResponseEntity.notFound().build();
            }
            return ResponseEntity.ok().build();
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/me/{cartItemId}/specs")
    public ResponseEntity<?> updateMyCartItemSpecs(@PathVariable @Min(1) Long cartItemId,
                                                   @Valid @RequestBody(required = false) CartSpecsUpdateRequest request,
                                                   Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        if (request == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Cart specs payload is required"));
        }
        try {
            CartSpecsUpdateResult result = cartService.updateSelectedSpecs(
                    userId, cartItemId, request.getSelectedSpecs(), request.getQuantity());
            List<CartItemResponse> items = toResponses(cartService.getCartItems(userId));
            CartItemResponse updatedItem = items.stream()
                    .filter(entry -> entry.getId() != null && entry.getId().equals(result.getItemId()))
                    .findFirst()
                    .orElse(null);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("item", updatedItem);
            body.put("items", items);
            body.put("merged", result.isMerged());
            return ResponseEntity.ok(body);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/remove/{cartItemId}")
    public ResponseEntity<?> removeFromCart(@PathVariable Long cartItemId, Authentication authentication) {
        return removeSingleCartItem(cartItemId, authentication);
    }

    @DeleteMapping("/{cartItemId}")
    public ResponseEntity<?> removeFromCartById(@PathVariable Long cartItemId, Authentication authentication) {
        CartItem item = cartService.getCartItem(cartItemId);
        if (item == null) {
            return ResponseEntity.ok(Map.of("message", "Cart item already removed"));
        }
        SecurityUtils.assertSelf(authentication, item.getUserId());
        cartService.removeFromCart(cartItemId);
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/remove")
    public ResponseEntity<?> removeCartItems(@RequestParam List<Long> cartItemIds, Authentication authentication) {
        if (cartItemIds == null || cartItemIds.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "No cart items selected"));
        }
        try {
            cartService.removeFromCart(cartItemIds, authentication);
            return ResponseEntity.ok().build();
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/clear")
    public ResponseEntity<Map<String, String>> clearCart(@RequestParam(required = false) Long userId,
                                                         Authentication authentication) {
        cartService.clearCart(resolveCartUserId(userId, authentication));
        return ResponseEntity.ok(Map.of("message", "Cart cleared"));
    }

    @DeleteMapping("/me/clear")
    public ResponseEntity<Map<String, String>> clearMyCart(Authentication authentication) {
        cartService.clearCart(SecurityUtils.requireUser(authentication).getId());
        return ResponseEntity.ok(Map.of("message", "Cart cleared"));
    }

    @DeleteMapping("/me/unavailable")
    public ResponseEntity<Map<String, Object>> clearUnavailableItems(Authentication authentication) {
        Map<String, Object> summary = cartService.clearUnavailable(SecurityUtils.requireUser(authentication).getId());
        Map<String, Object> response = new LinkedHashMap<>(summary);
        response.put("message", "Unavailable cart items removed");
        return ResponseEntity.ok(response);
    }

    @GetMapping("/me/saved")
    public ResponseEntity<List<SavedCartItemResponse>> getMySavedItems(Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        return ResponseEntity.ok(requireSavedCartItemService().getSavedItems(userId));
    }

    @PostMapping("/me/saved")
    public ResponseEntity<?> saveMyCartItem(@Valid @RequestBody(required = false) SavedCartItemRequest request,
                                            Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        if (request == null || request.getProductId() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Saved item payload is required"));
        }
        try {
            SavedCartItemResponse saved = requireSavedCartItemService().saveItem(
                    userId,
                    request.getProductId(),
                    request.getQuantity(),
                    request.getSelectedSpecs());
            return ResponseEntity.ok(saved);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/me/saved/sync")
    public ResponseEntity<?> syncMySavedItems(@RequestBody(required = false) SavedCartSyncRequest request,
                                              Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        if (request == null || request.getItems() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Saved items payload is required"));
        }
        try {
            List<SavedCartItemResponse> synced = requireSavedCartItemService().syncItems(userId, request.getItems());
            return ResponseEntity.ok(synced);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/me/saved/{id}/move-to-cart")
    public ResponseEntity<?> moveSavedItemToCart(@PathVariable @Min(1) Long id,
                                                 Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        try {
            List<SavedCartItemResponse> savedItems = requireSavedCartItemService().moveToCart(userId, id);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("message", "Moved to cart");
            body.put("cartItems", toResponses(cartService.getCartItems(userId)));
            body.put("savedItems", savedItems);
            return ResponseEntity.ok(body);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/me/saved/{id}")
    public ResponseEntity<Map<String, String>> removeMySavedItem(@PathVariable @Min(1) Long id,
                                                                 Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        requireSavedCartItemService().removeSavedItem(userId, id);
        return ResponseEntity.ok(Map.of("message", "Saved item removed"));
    }

    @DeleteMapping("/me/saved")
    public ResponseEntity<Map<String, Object>> clearMySavedItems(Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        int deletedCount = requireSavedCartItemService().clearSavedItems(userId);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("message", "Saved items cleared");
        body.put("deletedCount", deletedCount);
        body.put("savedItems", List.of());
        return ResponseEntity.ok(body);
    }

    @PostMapping("/me/saved/move-all-to-cart")
    public ResponseEntity<Map<String, Object>> moveAllSavedItemsToCart(Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        Map<String, Object> moveResult = requireSavedCartItemService().moveAllToCart(userId);
        Map<String, Object> body = new LinkedHashMap<>(moveResult);
        body.put("cartItems", toResponses(cartService.getCartItems(userId)));
        return ResponseEntity.ok(body);
    }

    private SavedCartItemService requireSavedCartItemService() {
        if (savedCartItemService == null) {
            log.error("SavedCartItemService is not configured");
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Saved cart service unavailable");
        }
        return savedCartItemService;
    }

    private Long resolveCartUserId(Long requestedUserId, Authentication authentication) {
        UserDetailsImpl currentUser = SecurityUtils.requireUser(authentication);
        if (requestedUserId == null) {
            return currentUser.getId();
        }
        SecurityUtils.assertSelf(authentication, requestedUserId);
        return requestedUserId;
    }

    private ResponseEntity<?> removeSingleCartItem(Long cartItemId, Authentication authentication) {
        CartItem item = cartService.getCartItem(cartItemId);
        if (item == null) {
            return ResponseEntity.notFound().build();
        }
        SecurityUtils.assertSelf(authentication, item.getUserId());
        cartService.removeFromCart(cartItemId);
        return ResponseEntity.ok().build();
    }

    private List<CartItemResponse> toResponses(List<CartItem> items) {
        if (items.isEmpty()) {
            return List.of();
        }
        List<CartItemResponse> responses = new ArrayList<>(items.size());
        for (CartItem item : items) {
            responses.add(CartItemResponse.from(item));
        }
        return responses;
    }

    public static class CartMergeRequest {
        private List<CartMergeItem> items;

        public CartMergeRequest() {
        }

        public CartMergeRequest(List<CartMergeItem> items) {
            this.items = items;
        }

        @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
        public static CartMergeRequest fromJson(JsonNode node) {
            if (node == null || node.isNull()) {
                return new CartMergeRequest(null);
            }
            if (node.isArray()) {
                return new CartMergeRequest(parseMergeItems(node));
            }
            if (node.isObject() && node.has("items") && node.get("items").isArray()) {
                return new CartMergeRequest(parseMergeItems(node.get("items")));
            }
            return new CartMergeRequest(null);
        }

        private static List<CartMergeItem> parseMergeItems(JsonNode arrayNode) {
            List<CartMergeItem> parsed = new ArrayList<>(arrayNode.size());
            for (JsonNode element : arrayNode) {
                if (element == null || element.isNull() || !element.isObject()) {
                    parsed.add(null);
                    continue;
                }
                CartMergeItem item = new CartMergeItem();
                if (element.hasNonNull("sourceLineId")) {
                    JsonNode source = element.get("sourceLineId");
                    if (!source.isIntegralNumber() || !source.canConvertToLong()) {
                        throw new IllegalArgumentException("Invalid cart source line ID");
                    }
                    item.setSourceLineId(source.longValue());
                }
                if (element.hasNonNull("productId") && element.get("productId").canConvertToLong()) {
                    item.setProductId(element.get("productId").asLong());
                }
                if (element.hasNonNull("quantity") && element.get("quantity").canConvertToInt()) {
                    item.setQuantity(element.get("quantity").asInt());
                }
                JsonNode specsNode = element.get("selectedSpecs");
                if (specsNode != null && !specsNode.isNull()) {
                    item.setSelectedSpecs(specsNode.isTextual() ? specsNode.asText() : specsNode.toString());
                }
                JsonNode variantKeyNode = element.get("variantKey");
                if (variantKeyNode != null && !variantKeyNode.isNull()) {
                    item.setVariantKey(variantKeyNode.isTextual() ? variantKeyNode.asText() : variantKeyNode.toString());
                }
                JsonNode skuNode = element.get("sku");
                if (skuNode != null && !skuNode.isNull()) {
                    item.setSku(skuNode.asText());
                }
                parsed.add(item);
            }
            return parsed;
        }

        public List<CartMergeItem> getItems() {
            return items;
        }

        public void setItems(List<CartMergeItem> items) {
            this.items = items;
        }
    }

    @Data
    public static class CartSpecsUpdateRequest {
        @Size(max = MAX_SELECTED_SPECS_LENGTH)
        private String selectedSpecs;

        @Min(1)
        @Max(MAX_CART_REQUEST_QUANTITY)
        private Integer quantity;
    }

    @Data
    public static class SavedCartItemRequest {
        @NotNull
        @Min(1)
        private Long productId;

        @Min(1)
        @Max(MAX_CART_REQUEST_QUANTITY)
        private Integer quantity;

        @Size(max = MAX_SELECTED_SPECS_LENGTH)
        private String selectedSpecs;
    }

    public static class SavedCartSyncRequest {
        private List<SavedCartItemService.SavedItemInput> items;

        public SavedCartSyncRequest() {
        }

        public SavedCartSyncRequest(List<SavedCartItemService.SavedItemInput> items) {
            this.items = items;
        }

        @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
        public static SavedCartSyncRequest fromJson(JsonNode node) {
            if (node == null || node.isNull()) {
                return new SavedCartSyncRequest(null);
            }
            if (node.isArray()) {
                return new SavedCartSyncRequest(parseSavedItems(node));
            }
            if (node.isObject() && node.has("items") && node.get("items").isArray()) {
                return new SavedCartSyncRequest(parseSavedItems(node.get("items")));
            }
            return new SavedCartSyncRequest(null);
        }

        private static List<SavedCartItemService.SavedItemInput> parseSavedItems(JsonNode arrayNode) {
            List<SavedCartItemService.SavedItemInput> parsed = new ArrayList<>(arrayNode.size());
            for (JsonNode element : arrayNode) {
                if (element == null || element.isNull() || !element.isObject()) {
                    parsed.add(null);
                    continue;
                }
                SavedCartItemService.SavedItemInput item = new SavedCartItemService.SavedItemInput();
                if (element.hasNonNull("productId") && element.get("productId").canConvertToLong()) {
                    item.setProductId(element.get("productId").asLong());
                }
                if (element.hasNonNull("quantity") && element.get("quantity").canConvertToInt()) {
                    item.setQuantity(element.get("quantity").asInt());
                }
                JsonNode specsNode = element.get("selectedSpecs");
                if (specsNode != null && !specsNode.isNull()) {
                    item.setSelectedSpecs(specsNode.isTextual() ? specsNode.asText() : specsNode.toString());
                }
                parsed.add(item);
            }
            return parsed;
        }

        public List<SavedCartItemService.SavedItemInput> getItems() {
            return items;
        }

        public void setItems(List<SavedCartItemService.SavedItemInput> items) {
            this.items = items;
        }
    }
}
