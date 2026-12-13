package com.example.shop.controller;

import com.example.shop.dto.AdminOrderResponse;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.ClaimableGuestOrdersResponse;
import com.example.shop.dto.CustomerOrderSummaryResponse;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.GuestOrderAccessRequest;
import com.example.shop.dto.GuestOrderClaimRequest;
import com.example.shop.dto.GuestOrderClaimResponse;
import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.dto.OrderItemCustomerResponse;
import com.example.shop.dto.OrderReceiptResponse;
import com.example.shop.dto.OrderTrackRequest;
import com.example.shop.dto.OrderTrackResponse;
import com.example.shop.dto.PaymentResponse;
import com.example.shop.dto.ReturnPreviewResponse;
import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.CheckoutTotalChangedException;
import com.example.shop.service.GuestAccessRateLimitService;
import com.example.shop.service.GuestAccessTokenService;
import com.example.shop.service.ImageStorageService;
import com.example.shop.service.OrderItemService;
import com.example.shop.module.order.OrderModule;
import com.example.shop.service.IpBlacklistService;
import com.example.shop.service.ReturnImageService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import javax.validation.Valid;
import javax.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/orders")
@RequiredArgsConstructor
@Slf4j
public class OrderController {
    private static final int HARD_LEGACY_ADMIN_ORDER_LIST_LIMIT = 500;
    private static final int DEFAULT_CUSTOMER_ORDER_PAGE = 0;
    private static final int DEFAULT_CUSTOMER_ORDER_PAGE_SIZE = 20;
    private static final int HARD_CUSTOMER_ORDER_PAGE_SIZE_LIMIT = 100;

    private final OrderModule orderService;
    private final OrderItemService orderItemService;
    private final SecurityAuditLogService auditLogService;
    private final IpBlacklistService ipBlacklistService;
    @Autowired(required = false)
    private AdminRoleService adminRoleService;
    @Autowired(required = false)
    private RuntimeConfigService runtimeConfig;
    @Autowired(required = false)
    private PaymentChannelConfig paymentChannelConfig;
    @Autowired
    private GuestAccessRateLimitService guestAccessRateLimitService;
    @Autowired(required = false)
    private GuestAccessTokenService guestAccessTokenService;
    @Autowired(required = false)
    private ReturnImageService returnImageService;

    @PostMapping
    public ResponseEntity<?> createOrder(Authentication authentication) {
        SecurityUtils.requireUser(authentication);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Legacy order creation is disabled; use /orders/checkout/me or /orders/checkout/guest");
    }

    @ExceptionHandler(CheckoutTotalChangedException.class)
    public ResponseEntity<?> checkoutTotalChanged(CheckoutTotalChangedException ex) {
        return ResponseEntity.status(HttpStatus.CONFLICT).cacheControl(CacheControl.noStore()).body(Map.of(
                "code", "CHECKOUT_TOTAL_CHANGED", "error", ex.getMessage(),
                "currentTotalAmount", ex.getCurrentTotalAmount()));
    }

    @PostMapping("/checkout")
    public ResponseEntity<?> checkout(@Valid @RequestBody(required = false) CheckoutRequest request,
                                      @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
                                      Authentication authentication) {
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Checkout payload is required");
        }
        if (request.getUserId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "userId is required");
        }
        SecurityUtils.assertSelf(authentication, request.getUserId());
        return ResponseEntity.ok(toCustomerOrder(orderService.checkout(request, idempotencyKey)));
    }

    @PostMapping("/checkout/me")
    public ResponseEntity<?> checkoutMine(@Valid @RequestBody(required = false) CheckoutRequest request,
                                          @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
                                          Authentication authentication) {
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Checkout payload is required");
        }
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        request.setUserId(userDetails.getId());
        return ResponseEntity.ok(toCustomerOrder(orderService.checkout(request, idempotencyKey)));
    }

    @PostMapping("/checkout/guest")
    public ResponseEntity<?> guestCheckout(@Valid @RequestBody(required = false) GuestCheckoutRequest request,
                                           @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey) {
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Guest checkout payload is required");
        }
        return ResponseEntity.ok(toCustomerOrder(orderService.guestCheckout(request, idempotencyKey)));
    }

    @GetMapping("/track")
    public ResponseEntity<?> trackOrder() {
        throw new ResponseStatusException(HttpStatus.METHOD_NOT_ALLOWED, "Use POST /orders/track");
    }

    @PostMapping("/track")
    public ResponseEntity<?> trackOrder(@Valid @RequestBody(required = false) OrderTrackRequest body,
                                        HttpServletRequest request) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Order tracking payload is required");
        }
        assertGuestAccessAllowed("order-track", body.getOrderNo(), body.getEmail(), request);
        try {
            OrderTrackResponse response;
            if (hasText(body.getGuestAccessToken())) {
                Order order = resolveTokenGuestOrder(body.getOrderNo(), body.getGuestAccessToken());
                response = toGuestOrderTrack(order);
                response.setGuestAccessToken(body.getGuestAccessToken().trim());
            } else {
                if (!hasText(body.getEmail())) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Email or guest access token is required");
                }
                response = orderService.trackOrder(body.getOrderNo(), body.getEmail());
                if (response != null && response.getOrder() != null && guestAccessTokenService != null
                        && !response.isDetailsRestricted()) {
                    response.setGuestAccessToken(guestAccessTokenService.issue(body.getOrderNo(), body.getEmail()));
                }
            }
            return ResponseEntity.ok(toCustomerOrderTrack(response));
        } catch (IllegalArgumentException ex) {
            recordGuestAccessFailure("order-track", body.getOrderNo(), body.getEmail(), request);
            throw ex;
        }
    }

    public ResponseEntity<Map<String, Object>> getMyOrders(Integer page,
                                                           Integer size,
                                                           Authentication authentication) {
        return getMyOrders(page, size, null, null, authentication);
    }

    @GetMapping("/me")
    public ResponseEntity<Map<String, Object>> getMyOrders(@RequestParam(required = false) Integer page,
                                                           @RequestParam(required = false) Integer size,
                                                           @RequestParam(required = false) String status,
                                                           @RequestParam(required = false) String keyword,
                                                           Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        return customerOrderPageResponse(
                userDetails.getId(),
                status,
                keyword,
                safeCustomerOrderPage(page),
                safeCustomerOrderPageSize(size));
    }

    @GetMapping("/me/summary")
    public ResponseEntity<CustomerOrderSummaryResponse> getMyOrderSummary(Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(orderService.getCustomerOrderSummary(userDetails.getId()));
    }

    @PreAuthorize("isAuthenticated()")
    @GetMapping("/me/claimable-guest-orders")
    public ResponseEntity<ClaimableGuestOrdersResponse> getClaimableGuestOrders(Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(orderService.getClaimableGuestOrders(userDetails.getId()));
    }

    @PreAuthorize("isAuthenticated()")
    @PostMapping("/me/claim-guest-order")
    public ResponseEntity<GuestOrderClaimResponse> claimGuestOrder(
            @Valid @RequestBody(required = false) GuestOrderClaimRequest body,
            Authentication authentication,
            HttpServletRequest request) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Claim request payload is required");
        }
        String orderNo = body.getOrderNo() == null ? null : body.getOrderNo().trim();
        boolean claimAll = Boolean.TRUE.equals(body.getClaimAll());
        if (!claimAll && (orderNo == null || orderNo.isEmpty())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Either orderNo or claimAll=true is required");
        }
        try {
            GuestOrderClaimResponse response = orderService.claimGuestOrders(userDetails.getId(), orderNo, claimAll);
            if (auditLogService != null) {
                String metadata = "claimAll=" + claimAll
                        + ", claimedCount=" + response.getClaimedCount()
                        + ", totalPointsAwarded=" + response.getTotalPointsAwarded()
                        + (orderNo != null && !orderNo.isEmpty() ? ", orderNo=" + auditMetadataValue(orderNo) : "");
                auditLogService.record("ORDER_GUEST_CLAIM", "SUCCESS", authentication, "ORDER", null, request,
                        "Claimed " + response.getClaimedCount() + " guest order(s)", metadata);
            }
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException | IllegalStateException e) {
            if (auditLogService != null) {
                auditLogService.record("ORDER_GUEST_CLAIM", "FAILURE", authentication, "ORDER", null, request,
                        e.getMessage(), null);
            }
            throw e;
        } catch (ResponseStatusException e) {
            if (auditLogService != null) {
                auditLogService.record("ORDER_GUEST_CLAIM", "FAILURE", authentication, "ORDER", null, request,
                        reasonOf(e), null);
            }
            throw e;
        }
    }

    @GetMapping("/me/by-number/{orderNo}")
    public ResponseEntity<OrderCustomerResponse> getMyOrderByOrderNo(@PathVariable String orderNo,
                                                                     Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        Order order = orderService.getOrderByOrderNoForUser(userDetails.getId(), orderNo);
        if (order == null || !isSelf(userDetails, order.getUserId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        return ResponseEntity.ok(toCustomerOrder(order));
    }

    @GetMapping("/user/{userId}")
    public ResponseEntity<?> getUserOrders(@PathVariable Long userId,
                                           @RequestParam(required = false) Integer page,
                                           @RequestParam(required = false) Integer size,
                                           Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        if (!isSelf(userDetails, userId)) {
            if (SecurityUtils.isAdmin(userDetails)) {
                requireOrdersPagePermission(userDetails);
            } else {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Forbidden");
            }
        }
        int safePage = safeCustomerOrderPage(page);
        int safeSize = safeCustomerOrderPageSize(size);
        List<Order> orders = orderService.getOrdersByUserId(userId, safePage, safeSize);
        int total = orderService.countOrdersByUserId(userId);
        return ResponseEntity.ok(orderPageBody(
                canReadOrdersAsAdmin(userDetails)
                        ? orders.stream().map(AdminOrderResponse::from).collect(Collectors.toList())
                        : toCustomerOrders(orders),
                safePage,
                safeSize,
                total));
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> getOrder(@PathVariable Long id,
                                      Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        Order order = requireVisibleOrder(id, authentication);
        return ResponseEntity.ok(canReadOrdersAsAdmin(userDetails)
                ? AdminOrderResponse.from(order)
                : toCustomerOrder(order));
    }

    @PostMapping("/guest/{id}")
    public ResponseEntity<OrderCustomerResponse> getGuestOrder(@PathVariable Long id,
                                                               @Valid @RequestBody(required = false) GuestOrderAccessRequest body,
                                                               HttpServletRequest request) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Guest order access payload is required");
        }
        return ResponseEntity.ok(toCustomerOrder(requireGuestVisibleOrder(id, body.getGuestEmail(), body.getOrderNo(), body.getGuestAccessToken(), request)));
    }

    @PutMapping("/{id}")
    public ResponseEntity<Boolean> updateOrder(@PathVariable Long id, Authentication authentication) {
        SecurityUtils.assertAdmin(authentication);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Legacy admin order update is disabled; use /admin/orders/{id}/status");
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Boolean> deleteOrder(@PathVariable Long id, Authentication authentication) {
        SecurityUtils.assertAdmin(authentication);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Legacy admin order delete is disabled");
    }

    @GetMapping
    public ResponseEntity<?> getAllOrders(@RequestParam(required = false) Integer page,
                                          @RequestParam(required = false) Integer size,
                                          Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        if (canReadOrdersAsAdmin(userDetails)) {
            int limit = legacyAdminOrderListLimit();
            int total = orderService.countAdminOrders(null, null, null);
            List<AdminOrderResponse> orderResponses = orderService.searchAdminOrders(null, null, null, 1, limit)
                    .stream()
                    .map(AdminOrderResponse::from)
                    .collect(Collectors.toList());
            return ResponseEntity.ok()
                    .header("X-Admin-List-Limit", String.valueOf(limit))
                    .header("X-Admin-List-Returned", String.valueOf(orderResponses.size()))
                    .header("X-Admin-List-Total", String.valueOf(total))
                    .header("X-Admin-List-Truncated", String.valueOf(total > orderResponses.size()))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "X-Admin-List-Limit,X-Admin-List-Returned,X-Admin-List-Total,X-Admin-List-Truncated")
                    .body(orderPageBody(orderResponses, 0, limit, total));
        }
        return customerOrderPageResponse(userDetails.getId(), safeCustomerOrderPage(page), safeCustomerOrderPageSize(size));
    }

    @GetMapping("/{id}/items")
    public ResponseEntity<?> getOrderItems(@PathVariable Long id,
                                           Authentication authentication) {
        UserDetailsImpl userDetails = SecurityUtils.requireUser(authentication);
        requireVisibleOrder(id, authentication);
        List<OrderItem> items = orderItemService.getOrderItemsByOrderId(id);
        return ResponseEntity.ok(canReadOrdersAsAdmin(userDetails) ? items : toCustomerOrderItems(items));
    }

    @PostMapping("/guest/{id}/items")
    public ResponseEntity<List<OrderItemCustomerResponse>> getGuestOrderItems(@PathVariable Long id,
                                                                              @Valid @RequestBody(required = false) GuestOrderAccessRequest body,
                                                                              HttpServletRequest request) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Guest order access payload is required");
        }
        requireGuestVisibleOrder(id, body.getGuestEmail(), body.getOrderNo(), body.getGuestAccessToken(), request);
        return ResponseEntity.ok(toCustomerOrderItems(orderItemService.getOrderItemsByOrderId(id)));
    }

    @GetMapping("/{id}/timeline")
    public ResponseEntity<List<Map<String, Object>>> getOrderTimeline(@PathVariable Long id,
                                                                      Authentication authentication) {
        requireVisibleOrder(id, authentication);
        return ResponseEntity.ok(orderService.getCustomerTimeline(id));
    }

    @PostMapping("/guest/{id}/timeline")
    public ResponseEntity<List<Map<String, Object>>> getGuestOrderTimeline(@PathVariable Long id,
                                                                           @Valid @RequestBody(required = false) GuestOrderAccessRequest body,
                                                                           HttpServletRequest request) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Guest order access payload is required");
        }
        requireGuestVisibleOrder(id, body.getGuestEmail(), body.getOrderNo(), body.getGuestAccessToken(), request);
        return ResponseEntity.ok(orderService.getCustomerTimeline(id));
    }

    @GetMapping("/{id}/receipt")
    public ResponseEntity<OrderReceiptResponse> getOrderReceipt(@PathVariable Long id,
                                                                Authentication authentication) {
        requireVisibleOrder(id, authentication);
        OrderReceiptResponse receipt = orderService.getOrderReceipt(id);
        if (receipt == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        receipt.setCurrency(resolveOrderCurrency(receipt.getPaymentMethod()));
        return ResponseEntity.ok(receipt);
    }

    @PostMapping("/guest/{id}/receipt")
    public ResponseEntity<OrderReceiptResponse> getGuestOrderReceipt(@PathVariable Long id,
                                                                     @Valid @RequestBody(required = false) GuestOrderAccessRequest body,
                                                                     HttpServletRequest request) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Guest order access payload is required");
        }
        requireGuestVisibleOrder(id, body.getGuestEmail(), body.getOrderNo(), body.getGuestAccessToken(), request);
        OrderReceiptResponse receipt = orderService.getOrderReceipt(id);
        if (receipt == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        receipt.setCurrency(resolveOrderCurrency(receipt.getPaymentMethod()));
        return ResponseEntity.ok(receipt);
    }

    @PostMapping("/{id}/items")
    public ResponseEntity<OrderItem> addOrderItem(@PathVariable Long id, Authentication authentication) {
        SecurityUtils.assertAdmin(authentication);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Legacy admin order item mutation is disabled");
    }

    @PostMapping("/{id}/cancel")
    public ResponseEntity<?> cancelOrder(@PathVariable Long id,
                                         @RequestBody(required = false) Map<String, String> body,
                                         Authentication authentication,
                                         HttpServletRequest request) {
        return cancelOrderInternal(id, body, authentication, request, false, false);
    }

    @PostMapping("/guest/{id}/cancel")
    public ResponseEntity<?> cancelGuestOrder(@PathVariable Long id,
                                              @RequestBody(required = false) Map<String, String> body,
                                              HttpServletRequest request) {
        return cancelOrderInternal(id, body, null, request, true, false);
    }

    @PostMapping("/{id}/cancel-pending")
    public ResponseEntity<?> cancelPendingOrder(@PathVariable Long id, Authentication authentication,
                                                 HttpServletRequest request) {
        return cancelOrderInternal(id, null, authentication, request, false, true);
    }

    @PostMapping("/guest/{id}/cancel-pending")
    public ResponseEntity<?> cancelPendingGuestOrder(@PathVariable Long id, @RequestBody Map<String, String> body,
                                                      HttpServletRequest request) {
        return cancelOrderInternal(id, body, null, request, true, true);
    }

    private ResponseEntity<?> cancelOrderInternal(Long id,
                                                  Map<String, String> body,
                                                  Authentication authentication,
                                                  HttpServletRequest request,
                                                  boolean allowGuestCredentials,
                                                  boolean pendingOnly) {
        assertGuestMutationAllowed(body, allowGuestCredentials, request);
        String reason = body == null ? null : body.get("reason");
        if (reason != null && reason.trim().length() > 500) {
            throw new IllegalArgumentException("Cancel reason must be 500 characters or less");
        }
        try {
            Order order = orderService.getOrderById(id);
            if (order == null) {
                recordGuestMutationFailure(body, allowGuestCredentials, request);
                recordGuestOrderOperationFailure(allowGuestCredentials, request, "guest-order not found");
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            assertCanCancelOrder(order, authentication,
                    guestBodyValue(body, "guestEmail", allowGuestCredentials),
                    guestBodyValue(body, "orderNo", allowGuestCredentials),
                    guestBodyValue(body, "guestAccessToken", allowGuestCredentials),
                    allowGuestCredentials,
                    request);
            OrderModule.OrderCancelResult result;
            // Checkout rollback never authorizes a refund, even if payment just settled.
            if (pendingOnly && !"PENDING_PAYMENT".equals(order.getStatus())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Order is no longer pending payment");
            }
            if ("PENDING_SHIPMENT".equals(order.getStatus())) {
                result = orderService.cancelOrderByCustomer(id, reason);
                if (result == null) {
                    throw new IllegalStateException("Order cancellation failed");
                }
            } else {
                if (!orderService.cancelOrder(id)) {
                    throw new IllegalStateException("Order cancellation failed");
                }
                result = OrderModule.OrderCancelResult.cancelled();
            }
            auditLogService.record("ORDER_CANCEL", "SUCCESS", authentication, "ORDER", id, request,
                    result.getMessage(), reason == null ? "status=" + result.getStatus() : "status=" + result.getStatus() + ", reason=" + auditMetadataValue(reason));
            Map<String, Object> response = new LinkedHashMap<>();
            response.put("message", result.getMessage());
            response.put("status", result.getStatus());
            response.put("refunded", result.isRefunded());
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("ORDER_CANCEL", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), null);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("ORDER_CANCEL", "FAILURE", authentication, "ORDER", id, request,
                    reasonOf(e), null);
            throw e;
        }
    }

    @PutMapping("/{id}/shipping-address")
    public ResponseEntity<OrderCustomerResponse> updateShippingAddress(@PathVariable Long id,
                                                                       @RequestBody(required = false) Map<String, String> body,
                                                                       Authentication authentication,
                                                                       HttpServletRequest request) {
        return updateShippingAddressInternal(id, body, authentication, request, false);
    }

    @PostMapping("/guest/{id}/shipping-address")
    public ResponseEntity<OrderCustomerResponse> updateGuestShippingAddress(@PathVariable Long id,
                                                                            @RequestBody(required = false) Map<String, String> body,
                                                                            HttpServletRequest request) {
        return updateShippingAddressInternal(id, body, null, request, true);
    }

    private ResponseEntity<OrderCustomerResponse> updateShippingAddressInternal(Long id,
                                                                                Map<String, String> body,
                                                                                Authentication authentication,
                                                                                HttpServletRequest request,
                                                                                boolean allowGuestCredentials) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Shipping address payload is required");
        }
        assertGuestMutationAllowed(body, allowGuestCredentials, request);
        try {
            Order order = orderService.getOrderById(id);
            if (order == null) {
                recordGuestMutationFailure(body, allowGuestCredentials, request);
                recordGuestOrderOperationFailure(allowGuestCredentials, request, "guest-order not found");
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            resolveCustomerUserId(order, authentication,
                    guestBodyValue(body, "guestEmail", allowGuestCredentials),
                    guestBodyValue(body, "orderNo", allowGuestCredentials),
                    guestBodyValue(body, "guestAccessToken", allowGuestCredentials),
                    allowGuestCredentials,
                    "Shipping address update is not available for this order",
                    request,
                    AdminRoleService.ORDER_STATUS_PERMISSION,
                    true);
            Order updated = orderService.updateShippingAddress(
                    id,
                    body.get("shippingAddress"),
                    body.get("recipientName"),
                    body.get("recipientPhone"),
                    body.get("customerNote"),
                    body.containsKey("customerNote"));
            if (updated == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            auditLogService.record("ORDER_ADDRESS_UPDATE", "SUCCESS", authentication, "ORDER", id, request,
                    "Order shipping address updated", "orderNo=" + auditMetadataValue(updated.getOrderNo()));
            return ResponseEntity.ok(toCustomerOrder(updated));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("ORDER_ADDRESS_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), null);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("ORDER_ADDRESS_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    reasonOf(e), null);
            throw e;
        }
    }

    @PutMapping("/{id}/invoice")
    public ResponseEntity<OrderCustomerResponse> updateInvoice(@PathVariable Long id,
                                                               @RequestBody(required = false) Map<String, ?> body,
                                                               Authentication authentication,
                                                               HttpServletRequest request) {
        return updateInvoiceInternal(id, body, authentication, request, false);
    }

    @PostMapping("/guest/{id}/invoice")
    public ResponseEntity<OrderCustomerResponse> updateGuestInvoice(@PathVariable Long id,
                                                                    @RequestBody(required = false) Map<String, ?> body,
                                                                    HttpServletRequest request) {
        return updateInvoiceInternal(id, body, null, request, true);
    }

    @PutMapping("/{id}/payment-method")
    public ResponseEntity<OrderCustomerResponse> updatePaymentMethod(@PathVariable Long id,
                                                                     @RequestBody(required = false) Map<String, ?> body,
                                                                     Authentication authentication,
                                                                     HttpServletRequest request) {
        return updatePaymentMethodInternal(id, body, authentication, request, false);
    }

    @PostMapping("/guest/{id}/payment-method")
    public ResponseEntity<OrderCustomerResponse> updateGuestPaymentMethod(@PathVariable Long id,
                                                                          @RequestBody(required = false) Map<String, ?> body,
                                                                          HttpServletRequest request) {
        return updatePaymentMethodInternal(id, body, null, request, true);
    }

    private ResponseEntity<OrderCustomerResponse> updatePaymentMethodInternal(Long id,
                                                                              Map<String, ?> body,
                                                                              Authentication authentication,
                                                                              HttpServletRequest request,
                                                                              boolean allowGuestCredentials) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment method payload is required");
        }
        String guestEmail = allowGuestCredentials ? mapStringValue(body, "guestEmail") : null;
        String orderNo = allowGuestCredentials ? mapStringValue(body, "orderNo") : null;
        String guestAccessToken = allowGuestCredentials ? mapStringValue(body, "guestAccessToken") : null;
        if (allowGuestCredentials) {
            assertGuestAccessAllowed("order-mutation", orderNo, guestEmail, request);
        }
        try {
            Order order = orderService.getOrderById(id);
            if (order == null) {
                if (allowGuestCredentials) {
                    recordGuestAccessFailure("order-mutation", orderNo, guestEmail, request);
                    recordGuestOrderOperationFailure(true, request, "guest-order not found");
                }
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            resolveCustomerUserId(order, authentication,
                    guestEmail,
                    orderNo,
                    guestAccessToken,
                    allowGuestCredentials,
                    "Payment method update is not available for this order",
                    request,
                    AdminRoleService.ORDER_STATUS_PERMISSION,
                    true);
            String requestedMethod = mapStringValue(body, "paymentMethod");
            String updatedMethod = orderService.switchOrderPaymentMethod(id, requestedMethod);
            if (updatedMethod == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            Order refreshed = orderService.getOrderById(id);
            Order targetOrder = refreshed != null ? refreshed : order;
            if (refreshed == null) {
                targetOrder.setPaymentMethod(updatedMethod);
            }
            auditLogService.record("ORDER_PAYMENT_METHOD_UPDATE", "SUCCESS", authentication, "ORDER", id, request,
                    "Order payment method updated",
                    "orderNo=" + auditMetadataValue(targetOrder.getOrderNo())
                            + ", paymentMethod=" + auditMetadataValue(updatedMethod));
            return ResponseEntity.ok(toCustomerOrder(targetOrder));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("ORDER_PAYMENT_METHOD_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), null);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("ORDER_PAYMENT_METHOD_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    reasonOf(e), null);
            throw e;
        }
    }

    private ResponseEntity<OrderCustomerResponse> updateInvoiceInternal(Long id,
                                                                        Map<String, ?> body,
                                                                        Authentication authentication,
                                                                        HttpServletRequest request,
                                                                        boolean allowGuestCredentials) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invoice payload is required");
        }
        String guestEmail = allowGuestCredentials ? mapStringValue(body, "guestEmail") : null;
        String orderNo = allowGuestCredentials ? mapStringValue(body, "orderNo") : null;
        String guestAccessToken = allowGuestCredentials ? mapStringValue(body, "guestAccessToken") : null;
        if (allowGuestCredentials) {
            assertGuestAccessAllowed("order-mutation", orderNo, guestEmail, request);
        }
        try {
            Order order = orderService.getOrderById(id);
            if (order == null) {
                if (allowGuestCredentials) {
                    recordGuestAccessFailure("order-mutation", orderNo, guestEmail, request);
                    recordGuestOrderOperationFailure(true, request, "guest-order not found");
                }
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            resolveCustomerUserId(order, authentication,
                    guestEmail,
                    orderNo,
                    guestAccessToken,
                    allowGuestCredentials,
                    "Invoice update is not available for this order",
                    request,
                    AdminRoleService.ORDER_STATUS_PERMISSION,
                    true);
            Boolean invoiceRequested = parseBooleanFlag(body.get("invoiceRequested"), true);
            Order updated = orderService.updateInvoice(
                    id,
                    invoiceRequested,
                    mapStringValue(body, "taxRfc"),
                    mapStringValue(body, "taxLegalName"),
                    mapStringValue(body, "taxCfdiUse"),
                    mapStringValue(body, "taxPostalCode"),
                    mapStringValue(body, "taxRegime"));
            if (updated == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            auditLogService.record("ORDER_INVOICE_UPDATE", "SUCCESS", authentication, "ORDER", id, request,
                    "Order invoice details updated",
                    "orderNo=" + auditMetadataValue(updated.getOrderNo()) + ", invoiceRequested=" + Boolean.TRUE.equals(updated.getInvoiceRequested()));
            return ResponseEntity.ok(toCustomerOrder(updated));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("ORDER_INVOICE_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), null);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("ORDER_INVOICE_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    reasonOf(e), null);
            throw e;
        }
    }

    @PostMapping("/return-images")
    public ResponseEntity<Map<String, String>> uploadReturnImage(
            @RequestParam(value = "file", required = false) MultipartFile file,
            Authentication authentication,
            HttpServletRequest request) {
        SecurityUtils.requireUser(authentication);
        if (returnImageService == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Return image upload is unavailable");
        }
        ImageStorageService.StoredImage stored = returnImageService.upload(file);
        auditLogService.record("RETURN_IMAGE_UPLOAD", "SUCCESS", authentication, "ORDER", null, request,
                "Return evidence image uploaded", "filename=" + stored.getFilename());
        return ResponseEntity.ok(Map.of("imageUrl", stored.getPublicUrl(), "filename", stored.getFilename()));
    }

    @PostMapping("/guest/return-images")
    public ResponseEntity<Map<String, String>> uploadGuestReturnImage(
            @RequestParam(value = "file", required = false) MultipartFile file,
            @RequestParam(value = "guestEmail", required = false) String guestEmail,
            @RequestParam(value = "orderNo", required = false) String orderNo,
            @RequestParam(value = "guestAccessToken", required = false) String guestAccessToken,
            HttpServletRequest request) {
        assertGuestAccessAllowed("order-mutation", orderNo, guestEmail, request);
        if (returnImageService == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Return image upload is unavailable");
        }
        String effectiveToken = hasText(guestAccessToken)
                ? guestAccessToken
                : request == null ? null : request.getHeader(GuestAccessTokenService.HEADER_NAME);
        Order order;
        if (hasText(effectiveToken)) {
            if (!hasText(orderNo)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "orderNo is required");
            }
            order = resolveTokenGuestOrder(orderNo, effectiveToken);
        } else {
            if (!hasGuestCredentials(guestEmail, orderNo)) {
                recordGuestAccessFailure("order-mutation", orderNo, guestEmail, request);
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Guest order credentials are required");
            }
            order = orderService.getTrackableOrderForInternalUse(orderNo, guestEmail);
            if (order == null || !orderService.guestOrderAccessMatches(order, guestEmail, orderNo)) {
                recordGuestAccessFailure("order-mutation", orderNo, guestEmail, request);
                ipBlacklistService.recordLoginFailure(request, "guest-return-image credentials failed");
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Guest order access is not available for this order");
            }
        }
        ImageStorageService.StoredImage stored = returnImageService.upload(file);
        auditLogService.record("RETURN_IMAGE_UPLOAD", "SUCCESS", null, "ORDER", order.getId(), request,
                "Guest return evidence image uploaded", "filename=" + stored.getFilename());
        return ResponseEntity.ok(Map.of("imageUrl", stored.getPublicUrl(), "filename", stored.getFilename()));
    }

    @GetMapping("/{id}/return-images/{filename:.+}")
    public ResponseEntity<Resource> getReturnImage(@PathVariable Long id,
                                                   @PathVariable String filename,
                                                   Authentication authentication) {
        Order order = requireVisibleOrder(id, authentication);
        return serveOrderReturnImage(order, filename);
    }

    @PostMapping("/guest/{id}/return-images/{filename:.+}")
    public ResponseEntity<Resource> getGuestReturnImage(@PathVariable Long id,
                                                        @PathVariable String filename,
                                                        @Valid @RequestBody(required = false) GuestOrderAccessRequest body,
                                                        HttpServletRequest request) {
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Guest order access payload is required");
        }
        Order order = requireGuestVisibleOrder(id, body.getGuestEmail(), body.getOrderNo(), body.getGuestAccessToken(), request);
        return serveOrderReturnImage(order, filename);
    }

    private ResponseEntity<Resource> serveOrderReturnImage(Order order, String filename) {
        if (returnImageService == null || !returnImageService.isFilenameAttachedToOrder(order.getReturnImageUrls(), filename)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Return evidence image not found");
        }
        ReturnImageService.ReturnImageResource resource = returnImageService.load(filename);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(resource.getContentType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.inline()
                        .filename(resource.getFilename())
                        .build()
                        .toString())
                .body(resource.getResource());
    }

    @PostMapping("/{id}/pay")
    public ResponseEntity<?> payOrder(@PathVariable Long id,
                                      @RequestBody(required = false) Map<String, String> body,
                                      Authentication authentication,
                                      HttpServletRequest request) {
        String transactionId = body == null ? null : body.get("transactionId");
        try {
            requireOrdersActionPermission(authentication, AdminRoleService.ORDER_PAYMENT_PERMISSION);
            Payment payment = orderService.confirmPayment(id, transactionId);
            auditLogService.record("PAYMENT_MANUAL_CONFIRM", "SUCCESS", authentication, "ORDER", id, request,
                    "Payment confirmed", legacyPaymentMetadata(payment, transactionId));
            return ResponseEntity.ok(Map.of("message", "Payment confirmed", "payment", PaymentResponse.from(payment)));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_MANUAL_CONFIRM", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), "transactionId=" + transactionId);
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("PAYMENT_MANUAL_CONFIRM", "FAILURE", authentication, "ORDER", id, request,
                    reasonOf(e), "transactionId=" + transactionId);
            throw e;
        }
    }

    @PostMapping("/{id}/ship")
    public ResponseEntity<?> shipOrder(@PathVariable Long id,
                                       @RequestBody(required = false) Map<String, String> body,
                                       Authentication authentication,
                                       HttpServletRequest request) {
        String trackingNumber = body != null ? body.get("trackingNumber") : null;
        String trackingCarrierCode = body != null ? body.get("trackingCarrierCode") : null;
        try {
            requireOrdersActionPermission(authentication, AdminRoleService.ORDER_FULFILLMENT_PERMISSION);
            if (!orderService.shipOrder(id, trackingNumber, trackingCarrierCode)) {
                throw new IllegalStateException("Order shipment failed");
            }
            auditLogService.record("ORDER_SHIP", "SUCCESS", authentication, "ORDER", id, request,
                    "Order shipped", legacyShipmentMetadata(trackingNumber, trackingCarrierCode));
            return ResponseEntity.ok(Map.of("message", "Order shipped"));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("ORDER_SHIP", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), legacyShipmentMetadata(trackingNumber, trackingCarrierCode));
            throw e;
        } catch (ResponseStatusException e) {
            auditLogService.record("ORDER_SHIP", "FAILURE", authentication, "ORDER", id, request,
                    reasonOf(e), legacyShipmentMetadata(trackingNumber, trackingCarrierCode));
            throw e;
        }
    }

    @PostMapping("/{id}/confirm")
    public ResponseEntity<?> confirmReceipt(@PathVariable Long id,
                                            @RequestBody(required = false) Map<String, String> body,
                                            Authentication authentication,
                                            HttpServletRequest request) {
        return confirmReceiptInternal(id, body, authentication, false, request);
    }

    @PostMapping("/guest/{id}/confirm")
    public ResponseEntity<?> confirmGuestReceipt(@PathVariable Long id,
                                                 @RequestBody(required = false) Map<String, String> body,
                                                 HttpServletRequest request) {
        return confirmReceiptInternal(id, body, null, true, request);
    }

    private ResponseEntity<?> confirmReceiptInternal(Long id,
                                                     Map<String, String> body,
                                                     Authentication authentication,
                                                     boolean allowGuestCredentials,
                                                     HttpServletRequest request) {
        Order order = null;
        String previousStatus = null;
        assertGuestMutationAllowed(body, allowGuestCredentials, request);
        try {
            order = orderService.getOrderById(id);
            if (order == null) {
                recordGuestMutationFailure(body, allowGuestCredentials, request);
                recordGuestOrderOperationFailure(allowGuestCredentials, request, "guest-order not found");
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            previousStatus = order.getStatus();
            resolveCustomerUserId(order, authentication,
                    guestBodyValue(body, "guestEmail", allowGuestCredentials),
                    guestBodyValue(body, "orderNo", allowGuestCredentials),
                    guestBodyValue(body, "guestAccessToken", allowGuestCredentials),
                    allowGuestCredentials,
                    "Order confirmation is not available for this order",
                    request,
                    permissionForLegacyOrderStatusAction(order.getStatus(), "COMPLETED"),
                    true);
            if (!orderService.updateOrderStatus(id, "COMPLETED")) {
                throw new IllegalStateException("Order completion failed");
            }
            auditLogService.record("ORDER_CONFIRM_RECEIPT", "SUCCESS", authentication, "ORDER", id, request,
                    "Order receipt confirmed", confirmReceiptMetadata(order, body, allowGuestCredentials, previousStatus));
            return ResponseEntity.ok(Map.of("message", "Order completed"));
        } catch (RuntimeException e) {
            auditLogService.record("ORDER_CONFIRM_RECEIPT", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), confirmReceiptMetadata(order, body, allowGuestCredentials, previousStatus));
            throw e;
        }
    }

    @PostMapping("/{id}/reorder")
    public ResponseEntity<Map<String, Object>> reorderOrder(@PathVariable Long id,
                                                            Authentication authentication,
                                                            HttpServletRequest request) {
        UserDetailsImpl currentUser = SecurityUtils.requireUser(authentication);
        try {
            Map<String, Object> result = orderService.reorderOrder(id, currentUser.getId());
            auditLogService.record("ORDER_REORDER", "SUCCESS", authentication, "ORDER", id, request,
                    "Order reordered", "addedCount=" + result.get("addedCount"));
            return ResponseEntity.ok(result);
        } catch (RuntimeException e) {
            auditLogService.record("ORDER_REORDER", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), null);
            throw e;
        }
    }

    @PostMapping("/{id}/reorder-preview")
    public ResponseEntity<Map<String, Object>> previewReorderOrder(@PathVariable Long id,
                                                                   Authentication authentication) {
        UserDetailsImpl currentUser = SecurityUtils.requireUser(authentication);
        return ResponseEntity.ok(orderService.previewReorderOrder(id, currentUser.getId()));
    }

    @PostMapping("/{id}/return-preview")
    public ResponseEntity<ReturnPreviewResponse> previewReturn(@PathVariable Long id,
                                                               @RequestBody(required = false) Map<String, ?> body,
                                                               Authentication authentication) {
        requireVisibleOrder(id, authentication);
        List<OrderModule.ReturnItemSelection> items = parseReturnItems(body);
        ReturnPreviewResponse preview = orderService.previewReturn(id, items);
        if (preview == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        return ResponseEntity.ok(preview);
    }

    @PostMapping("/guest/{id}/return-preview")
    public ResponseEntity<ReturnPreviewResponse> previewGuestReturn(@PathVariable Long id,
                                                                    @RequestBody(required = false) Map<String, ?> body,
                                                                    HttpServletRequest request) {
        String guestEmail = mapStringValue(body, "guestEmail");
        String orderNo = mapStringValue(body, "orderNo");
        String guestAccessToken = mapStringValue(body, "guestAccessToken");
        requireGuestVisibleOrder(id, guestEmail, orderNo, guestAccessToken, request);
        List<OrderModule.ReturnItemSelection> items = parseReturnItems(body);
        ReturnPreviewResponse preview = orderService.previewReturn(id, items);
        if (preview == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        return ResponseEntity.ok(preview);
    }

    @PostMapping("/{id}/return")
    public ResponseEntity<?> returnOrder(@PathVariable Long id,
                                         @RequestBody(required = false) Map<String, ?> body,
                                         Authentication authentication,
                                         HttpServletRequest request) {
        return returnOrderInternal(id, body, authentication, request, false);
    }

    @PostMapping("/guest/{id}/return")
    public ResponseEntity<?> returnGuestOrder(@PathVariable Long id,
                                              @RequestBody(required = false) Map<String, ?> body,
                                              HttpServletRequest request) {
        return returnOrderInternal(id, body, null, request, true);
    }

    @PostMapping("/{id}/return-cancel")
    public ResponseEntity<?> cancelReturnRequest(@PathVariable Long id,
                                                 Authentication authentication,
                                                 HttpServletRequest request) {
        return cancelReturnInternal(id, null, authentication, request, false);
    }

    @PostMapping("/guest/{id}/return-cancel")
    public ResponseEntity<?> cancelGuestReturnRequest(@PathVariable Long id,
                                                      @RequestBody(required = false) Map<String, String> body,
                                                      HttpServletRequest request) {
        return cancelReturnInternal(id, body, null, request, true);
    }

    private ResponseEntity<?> cancelReturnInternal(Long id,
                                                   Map<String, String> body,
                                                   Authentication authentication,
                                                   HttpServletRequest request,
                                                   boolean allowGuestCredentials) {
        assertGuestMutationAllowed(body, allowGuestCredentials, request);
        try {
            Order order = orderService.getOrderById(id);
            if (order == null) {
                recordGuestMutationFailure(body, allowGuestCredentials, request);
                recordGuestOrderOperationFailure(allowGuestCredentials, request, "guest-order not found");
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            Long userId = resolveCustomerUserId(order, authentication,
                    guestBodyValue(body, "guestEmail", allowGuestCredentials),
                    guestBodyValue(body, "orderNo", allowGuestCredentials),
                    guestBodyValue(body, "guestAccessToken", allowGuestCredentials),
                    allowGuestCredentials,
                    "Return cancellation is not available for this order",
                    request,
                    null,
                    false);
            if (!orderService.cancelReturn(id, userId)) {
                auditLogService.record("RETURN_CANCEL", "FAILURE", authentication, "ORDER", id, request,
                        "Order not found or return cancellation was not applied", null);
                throw new IllegalStateException("Return cancellation failed");
            }
            auditLogService.record("RETURN_CANCEL", "SUCCESS", authentication, "ORDER", id, request,
                    "Return request withdrawn", null);
            Order refreshed = orderService.getOrderById(id);
            return ResponseEntity.ok(toCustomerOrder(refreshed != null ? refreshed : order));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("RETURN_CANCEL", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), null);
            throw e;
        }
    }

    private ResponseEntity<?> returnOrderInternal(Long id,
                                                  Map<String, ?> body,
                                                  Authentication authentication,
                                                  HttpServletRequest request,
                                                  boolean allowGuestCredentials) {
        String reason = mapStringValue(body, "reason");
        String guestEmail = allowGuestCredentials ? mapStringValue(body, "guestEmail") : null;
        String orderNo = allowGuestCredentials ? mapStringValue(body, "orderNo") : null;
        String guestAccessToken = allowGuestCredentials ? mapStringValue(body, "guestAccessToken") : null;
        if (allowGuestCredentials) {
            assertGuestAccessAllowed("order-mutation", orderNo, guestEmail, request);
        }
        try {
            Order order = orderService.getOrderById(id);
            if (order == null) {
                if (allowGuestCredentials) {
                    recordGuestAccessFailure("order-mutation", orderNo, guestEmail, request);
                    recordGuestOrderOperationFailure(true, request, "guest-order not found");
                }
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            Long userId = resolveCustomerUserId(order, authentication,
                    guestEmail,
                    orderNo,
                    guestAccessToken,
                    allowGuestCredentials,
                    "Return request is not available for this order",
                    request,
                    null,
                    false);
            List<String> imageUrls = parseStringList(body == null ? null : body.get("imageUrls"));
            List<OrderModule.ReturnItemSelection> items = parseReturnItems(body);
            boolean requested = imageUrls.isEmpty() && items.isEmpty()
                    ? orderService.requestReturn(id, userId, reason)
                    : orderService.requestReturn(id, userId, reason, imageUrls, items);
            if (!requested) {
                auditLogService.record("RETURN_REQUEST", "FAILURE", authentication, "ORDER", id, request,
                        "Order not found or return request was not applied", reason == null ? null : "reason=" + reason);
                throw new IllegalStateException("Return request failed");
            }
            auditLogService.record("RETURN_REQUEST", "SUCCESS", authentication, "ORDER", id, request,
                    "Return requested", reason == null ? null : "reason=" + reason);
            Order refreshed = orderService.getOrderById(id);
            return ResponseEntity.ok(toCustomerOrder(refreshed != null ? refreshed : order));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("RETURN_REQUEST", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), reason == null ? null : "reason=" + reason);
            throw e;
        }
    }

    private String mapStringValue(Map<String, ?> body, String key) {
        if (body == null || key == null) {
            return null;
        }
        Object raw = body.get(key);
        if (raw == null) {
            return null;
        }
        return raw instanceof String ? (String) raw : String.valueOf(raw);
    }

    private Boolean parseBooleanFlag(Object raw, boolean defaultValue) {
        if (raw == null) {
            return defaultValue;
        }
        if (raw instanceof Boolean) {
            return (Boolean) raw;
        }
        return Boolean.parseBoolean(String.valueOf(raw).trim());
    }

    private List<String> parseStringList(Object raw) {
        if (raw == null) {
            return List.of();
        }
        if (!(raw instanceof List<?>)) {
            throw new IllegalArgumentException("imageUrls must be a list of strings");
        }
        List<?> list = (List<?>) raw;
        List<String> result = new ArrayList<>(list.size());
        for (Object entry : list) {
            if (entry != null) {
                String text = String.valueOf(entry).trim();
                if (!text.isEmpty()) {
                    result.add(text);
                }
            }
        }
        return result;
    }

    private List<OrderModule.ReturnItemSelection> parseReturnItems(Map<String, ?> body) {
        if (body == null || !body.containsKey("items")) {
            return List.of();
        }
        Object raw = body.get("items");
        if (!(raw instanceof List<?>)) {
            throw new IllegalArgumentException("items must be a list of return item selections");
        }
        List<?> list = (List<?>) raw;
        if (list.isEmpty() || list.size() > 100) {
            throw new IllegalArgumentException("Select between 1 and 100 return items or omit items for a full return");
        }
        List<OrderModule.ReturnItemSelection> selections = new ArrayList<>(list.size());
        for (Object entry : list) {
            if (!(entry instanceof Map<?, ?>)) {
                throw new IllegalArgumentException("Each return item must specify orderItemId and quantity");
            }
            Map<?, ?> map = (Map<?, ?>) entry;
            Long orderItemId = parsePositiveLong(map.get("orderItemId"), "orderItemId");
            int quantity = parsePositiveInt(map.get("quantity"), "quantity");
            selections.add(new OrderModule.ReturnItemSelection(orderItemId, quantity));
        }
        return selections;
    }

    private Long parsePositiveLong(Object raw, String field) {
        if (raw == null) {
            throw new IllegalArgumentException(field + " is required");
        }
        try {
            long value = Long.parseLong(String.valueOf(raw).trim());
            if (value <= 0) {
                throw new IllegalArgumentException(field + " must be positive");
            }
            return value;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(field + " must be a valid number");
        }
    }

    private int parsePositiveInt(Object raw, String field) {
        if (raw == null) {
            throw new IllegalArgumentException(field + " is required");
        }
        try {
            int value = Integer.parseInt(String.valueOf(raw).trim());
            if (value <= 0) {
                throw new IllegalArgumentException(field + " must be positive");
            }
            return value;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(field + " must be a valid integer");
        }
    }

    @PostMapping("/{id}/return-shipment")
    public ResponseEntity<?> submitReturnShipment(@PathVariable Long id,
                                                  @RequestBody(required = false) Map<String, String> body,
                                                  Authentication authentication,
                                                  HttpServletRequest request) {
        return submitReturnShipmentInternal(id, body, authentication, request, false);
    }

    @PostMapping("/guest/{id}/return-shipment")
    public ResponseEntity<?> submitGuestReturnShipment(@PathVariable Long id,
                                                       @RequestBody(required = false) Map<String, String> body,
                                                       HttpServletRequest request) {
        return submitReturnShipmentInternal(id, body, null, request, true);
    }

    private ResponseEntity<?> submitReturnShipmentInternal(Long id,
                                                           Map<String, String> body,
                                                           Authentication authentication,
                                                           HttpServletRequest request,
                                                           boolean allowGuestCredentials) {
        String returnTrackingNumber = body != null ? body.get("returnTrackingNumber") : null;
        assertGuestMutationAllowed(body, allowGuestCredentials, request);
        try {
            Order order = orderService.getOrderById(id);
            if (order == null) {
                recordGuestMutationFailure(body, allowGuestCredentials, request);
                recordGuestOrderOperationFailure(allowGuestCredentials, request, "guest-order not found");
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
            }
            Long userId = resolveCustomerUserId(order, authentication,
                    guestBodyValue(body, "guestEmail", allowGuestCredentials),
                    guestBodyValue(body, "orderNo", allowGuestCredentials),
                    guestBodyValue(body, "guestAccessToken", allowGuestCredentials),
                    allowGuestCredentials,
                    "Return shipment is not available for this order",
                    request,
                    null,
                    false);
            if (!orderService.submitReturnShipment(id, userId, returnTrackingNumber)) {
                auditLogService.record("RETURN_SHIPMENT_SUBMIT", "FAILURE", authentication, "ORDER", id, request,
                        "Order not found or return shipment was not applied", "returnTrackingNumber=" + returnTrackingNumber);
                throw new IllegalStateException("Return shipment submit failed");
            }
            auditLogService.record("RETURN_SHIPMENT_SUBMIT", "SUCCESS", authentication, "ORDER", id, request,
                    "Return shipment submitted", "returnTrackingNumber=" + returnTrackingNumber);
            return ResponseEntity.ok(Map.of("message", "Return shipment submitted"));
        } catch (IllegalArgumentException e) {
            auditLogService.record("RETURN_SHIPMENT_SUBMIT", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), "returnTrackingNumber=" + returnTrackingNumber);
            throw e;
        } catch (IllegalStateException e) {
            auditLogService.record("RETURN_SHIPMENT_SUBMIT", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), "returnTrackingNumber=" + returnTrackingNumber);
            throw e;
        }
    }

    private Order requireVisibleOrder(Long id, Authentication authentication) {
        Order order = orderService.getOrderById(id);
        if (order == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        if (isSelf(user, order.getUserId())) {
            return order;
        }
        if (SecurityUtils.isAdmin(user)) {
            requireOrdersPagePermission(user);
            return order;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Forbidden");
    }

    private Order requireGuestVisibleOrder(Long id, String guestEmail, String orderNo, HttpServletRequest request) {
        return requireGuestVisibleOrder(id, guestEmail, orderNo, null, request);
    }

    private Order requireGuestVisibleOrder(Long id, String guestEmail, String orderNo,
                                           String bodyToken, HttpServletRequest request) {
        assertGuestAccessAllowed("order-read", orderNo, guestEmail, request);
        Order order = orderService.getOrderById(id);
        if (order == null) {
            recordGuestAccessFailure("order-read", orderNo, guestEmail, request);
            ipBlacklistService.recordLoginFailure(request, "guest-order not found");
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        if (!guestOrderAccessMatches(order, guestEmail, orderNo, bodyToken, request)) {
            recordGuestAccessFailure("order-read", orderNo, guestEmail, request);
            ipBlacklistService.recordLoginFailure(request, "guest-order credentials failed");
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Guest order access is not available for this order");
        }
        return order;
    }

    private Order resolveTokenGuestOrder(String orderNo, String token) {
        if (guestAccessTokenService == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Guest access token is unavailable");
        }
        GuestAccessTokenService.Access access = guestAccessTokenService.validate(token);
        if (access == null || !access.getOrderNo().equalsIgnoreCase(orderNo == null ? "" : orderNo.trim())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invalid or expired guest access token");
        }
        Order order = orderService.getTrackableGuestOrderByOrderNo(access.getOrderNo());
        if (order == null || !orderService.isGuestOrder(order)
                || !guestAccessTokenService.matchesFingerprint(token, order.getOrderNo(),
                guestAccessTokenService.fingerprint(orderService.guestOrderEmailFingerprintValue(order)))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Guest access token is not valid for this order");
        }
        return order;
    }

    private OrderTrackResponse toGuestOrderTrack(Order order) {
        return new OrderTrackResponse(
                toCustomerOrder(order),
                orderItemService.getOrderItemsByOrderId(order.getId()).stream()
                        .map(this::toCustomerOrderItem)
                        .collect(Collectors.toList()),
                false,
                null,
                null);
    }

    private OrderItemCustomerResponse toCustomerOrderItem(OrderItem item) {
        return OrderItemCustomerResponse.from(item);
    }

    private boolean hasText(String value) {
        return value != null && !value.trim().isEmpty();
    }

    private void assertCanCancelOrder(Order order,
                                      Authentication authentication,
                                      String guestEmail,
                                      String orderNo,
                                      String guestAccessToken,
                                      boolean allowGuestCredentials,
                                      HttpServletRequest request) {
        resolveCustomerUserId(order, authentication, guestEmail, orderNo, guestAccessToken,
                allowGuestCredentials,
                "Order cancellation is not available for this order", request,
                AdminRoleService.ORDER_STATUS_PERMISSION, true);
    }

    private String guestBodyValue(Map<String, String> body, String key, boolean allowGuestCredentials) {
        return allowGuestCredentials && body != null ? body.get(key) : null;
    }

    private Long resolveCustomerUserId(Order order,
                                       Authentication authentication,
                                       String guestEmail,
                                       String orderNo,
                                       String guestAccessToken,
                                       boolean allowGuestCredentials,
                                       String forbiddenMessage,
                                       HttpServletRequest request,
                                       String adminPermission,
                                       boolean allowLegacyAdminAction) {
        if (allowGuestCredentials
                && guestOrderAccessMatches(order, guestEmail, orderNo, guestAccessToken, request)) {
            return null;
        }
        if (authentication != null && authentication.getPrincipal() instanceof UserDetailsImpl) {
            UserDetailsImpl user = (UserDetailsImpl) authentication.getPrincipal();
            if (isSelf(user, order.getUserId())) {
                return order.getUserId();
            }
            if (SecurityUtils.isAdmin(user) && allowLegacyAdminAction && adminPermission != null) {
                requireOrdersActionPermission(user, adminPermission);
                return order.getUserId();
            }
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, forbiddenMessage);
        }
        if (allowGuestCredentials && hasGuestCredentials(guestEmail, orderNo)) {
            recordGuestAccessFailure("order-mutation", orderNo, guestEmail, request);
        }
        recordGuestOrderOperationFailure(allowGuestCredentials, request, "guest-order operation credentials failed");
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, forbiddenMessage);
    }

    private boolean canReadOrdersAsAdmin(UserDetailsImpl user) {
        return SecurityUtils.isAdmin(user)
                && adminRoleService != null
                && adminRoleService.canAccess(user.getId(), "/admin/orders");
    }

    private int legacyAdminOrderListLimit() {
        int configured = runtimeConfig == null
                ? 100
                : runtimeConfig.getInt("admin.orders.legacy-list-max-rows", 100);
        return Math.max(1, Math.min(configured, HARD_LEGACY_ADMIN_ORDER_LIST_LIMIT));
    }

    private ResponseEntity<Map<String, Object>> customerOrderPageResponse(Long userId, int page, int size) {
        return customerOrderPageResponse(userId, null, null, page, size);
    }

    private ResponseEntity<Map<String, Object>> customerOrderPageResponse(Long userId,
                                                                          String status,
                                                                          String keyword,
                                                                          int page,
                                                                          int size) {
        boolean unfiltered = (status == null || status.isBlank()) && (keyword == null || keyword.isBlank());
        int total = unfiltered
                ? orderService.countOrdersByUserId(userId)
                : orderService.countOrdersByUserId(userId, status, keyword);
        List<OrderCustomerResponse> orders = toCustomerOrders(unfiltered
                ? orderService.getOrdersByUserId(userId, page, size)
                : orderService.getOrdersByUserId(userId, status, keyword, page, size));
        int totalPages = total <= 0 ? 0 : (int) Math.ceil((double) total / size);
        return ResponseEntity.ok()
                .header("X-Order-Page", String.valueOf(page))
                .header("X-Order-Page-Size", String.valueOf(size))
                .header("X-Order-Total", String.valueOf(total))
                .header("X-Order-Total-Pages", String.valueOf(totalPages))
                .header("X-Order-Has-Next", String.valueOf(page + 1 < totalPages))
                .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                        "X-Order-Page,X-Order-Page-Size,X-Order-Total,X-Order-Total-Pages,X-Order-Has-Next")
                .body(orderPageBody(orders, page, size, total));
    }

    private Map<String, Object> orderPageBody(List<?> orders, int zeroBasedPage, int size, int total) {
        int totalPages = total <= 0 ? 0 : (int) Math.ceil((double) total / size);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("items", orders);
        body.put("content", orders);
        body.put("total", total);
        body.put("totalElements", total);
        body.put("page", zeroBasedPage + 1);
        body.put("number", zeroBasedPage);
        body.put("size", size);
        body.put("totalPages", totalPages);
        body.put("hasNext", zeroBasedPage + 1 < totalPages);
        return body;
    }

    private int safeCustomerOrderPage(Integer page) {
        if (page != null && page < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "page must be greater than or equal to 0");
        }
        return page == null ? DEFAULT_CUSTOMER_ORDER_PAGE : page;
    }

    private int safeCustomerOrderPageSize(Integer size) {
        if (size != null && size < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "size must be greater than or equal to 1");
        }
        if (size != null && size > HARD_CUSTOMER_ORDER_PAGE_SIZE_LIMIT) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "size must be less than or equal to " + HARD_CUSTOMER_ORDER_PAGE_SIZE_LIMIT);
        }
        return size == null ? DEFAULT_CUSTOMER_ORDER_PAGE_SIZE : size;
    }

    private void requireOrdersPagePermission(UserDetailsImpl user) {
        if (canReadOrdersAsAdmin(user)) {
            return;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No permission for this admin page");
    }

    private void requireOrdersActionPermission(Authentication authentication, String permission) {
        requireOrdersActionPermission(SecurityUtils.requireUser(authentication), permission);
    }

    private void requireOrdersActionPermission(UserDetailsImpl user, String permission) {
        requireOrdersPagePermission(user);
        if (adminRoleService != null && adminRoleService.hasPermission(user.getId(), permission)) {
            return;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No permission for this order action");
    }

    private String permissionForLegacyOrderStatusAction(String currentStatus, String newStatus) {
        String current = currentStatus == null ? "" : currentStatus.trim().toUpperCase();
        String target = newStatus == null ? "" : newStatus.trim().toUpperCase();
        if ("PENDING_SHIPMENT".equals(target)) {
            return "PENDING_PAYMENT".equals(current)
                    ? AdminRoleService.ORDER_PAYMENT_PERMISSION
                    : AdminRoleService.ORDER_FULFILLMENT_PERMISSION;
        }
        if ("SHIPPED".equals(target) || "RETURN_APPROVED".equals(target)
                || ("COMPLETED".equals(target) && "RETURN_REQUESTED".equals(current))) {
            return AdminRoleService.ORDER_FULFILLMENT_PERMISSION;
        }
        if ("RETURNED".equals(target)) {
            return AdminRoleService.ORDER_REFUND_PERMISSION;
        }
        return AdminRoleService.ORDER_STATUS_PERMISSION;
    }

    private String legacyPaymentMetadata(Payment payment, String requestedTransactionId) {
        if (payment == null) {
            return "transactionId=" + requestedTransactionId;
        }
        return "paymentId=" + payment.getId()
                + ",paymentChannel=" + payment.getChannel()
                + ",transactionId=" + payment.getTransactionId()
                + ",requestedTransactionId=" + requestedTransactionId;
    }

    private String legacyShipmentMetadata(String trackingNumber, String trackingCarrierCode) {
        return "trackingNumber=" + maskTrackingAuditValue(trackingNumber, 4)
                + ",trackingCarrierCode=" + maskTrackingAuditValue(trackingCarrierCode, 0);
    }

    private String maskTrackingAuditValue(String value, int visibleSuffixLength) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return "";
        }
        int suffixLength = Math.min(Math.max(visibleSuffixLength, 0), trimmed.length());
        if (suffixLength == 0) {
            return "******";
        }
        return "******" + trimmed.substring(trimmed.length() - suffixLength);
    }

    private String reasonOf(ResponseStatusException e) {
        return e.getReason() != null ? e.getReason() : e.getMessage();
    }

    private boolean isSelf(UserDetailsImpl user, Long userId) {
        return user != null && userId != null && Objects.equals(user.getId(), userId);
    }

    private void recordGuestOrderOperationFailure(boolean allowGuestCredentials, HttpServletRequest request, String reason) {
        if (allowGuestCredentials) {
            ipBlacklistService.recordLoginFailure(request, reason);
        }
    }

    private String confirmReceiptMetadata(Order order,
                                          Map<String, String> body,
                                          boolean allowGuestCredentials,
                                          String previousStatus) {
        String orderNo = order != null ? order.getOrderNo() : guestBodyValue(body, "orderNo", allowGuestCredentials);
        return "orderNo=" + auditMetadataValue(orderNo)
                + ", previousStatus=" + auditMetadataValue(previousStatus)
                + ", nextStatus=COMPLETED"
                + ", access=" + (allowGuestCredentials ? "guest" : "authenticated");
    }

    private String auditMetadataValue(String value) {
        if (value == null) {
            return "";
        }
        String normalized = value.replaceAll("[\\r\\n\\t]+", " ").replaceAll("\\s+", " ").trim();
        return normalized.length() > 120 ? normalized.substring(0, 120) : normalized;
    }

    private boolean guestOrderAccessMatches(Order order, String email, String orderNo) {
        return orderService.guestOrderAccessMatches(order, email, orderNo);
    }

    private boolean guestOrderAccessMatches(Order order, String email, String orderNo,
                                            String bodyToken, HttpServletRequest request) {
        String token = hasText(bodyToken)
                ? bodyToken
                : request == null ? null : request.getHeader(GuestAccessTokenService.HEADER_NAME);
        if (hasText(token) && guestAccessTokenService != null) {
            String orderEmail = orderService.guestOrderEmailFingerprintValue(order);
            return order != null && orderService.isGuestOrder(order)
                    && guestAccessTokenService.matchesFingerprint(token, order.getOrderNo(),
                    guestAccessTokenService.fingerprint(orderEmail));
        }
        return guestOrderAccessMatches(order, email, orderNo);
    }

    private boolean hasGuestCredentials(String email, String orderNo) {
        return email != null && !email.trim().isEmpty() && orderNo != null && !orderNo.trim().isEmpty();
    }

    private void assertGuestAccessAllowed(String scope, String orderNo, String email, HttpServletRequest request) {
        if (guestAccessRateLimitService != null) {
            guestAccessRateLimitService.assertAllowed(scope, orderNo, email, request);
        }
    }

    private void recordGuestAccessFailure(String scope, String orderNo, String email, HttpServletRequest request) {
        if (guestAccessRateLimitService != null) {
            guestAccessRateLimitService.recordFailure(scope, orderNo, email, request);
        }
    }

    private void assertGuestMutationAllowed(Map<String, String> body,
                                            boolean allowGuestCredentials,
                                            HttpServletRequest request) {
        if (allowGuestCredentials) {
            assertGuestAccessAllowed("order-mutation",
                    guestBodyValue(body, "orderNo", true),
                    guestBodyValue(body, "guestEmail", true),
                    request);
        }
    }

    private void recordGuestMutationFailure(Map<String, String> body,
                                            boolean allowGuestCredentials,
                                            HttpServletRequest request) {
        if (allowGuestCredentials) {
            recordGuestAccessFailure("order-mutation",
                    guestBodyValue(body, "orderNo", true),
                    guestBodyValue(body, "guestEmail", true),
                    request);
        }
    }

    private List<OrderCustomerResponse> toCustomerOrders(List<Order> orders) {
        return orders.stream()
                .map(this::toCustomerOrder)
                .collect(Collectors.toList());
    }

    private OrderTrackResponse toCustomerOrderTrack(OrderTrackResponse response) {
        if (response == null || response.getOrder() == null) {
            return response;
        }
        OrderCustomerResponse order = response.getOrder();
        order.setCurrency(resolveOrderCurrency(order.getPaymentMethod()));
        return response;
    }

    private OrderCustomerResponse toCustomerOrder(Order order) {
        return OrderCustomerResponse.from(order, resolveOrderCurrency(order == null ? null : order.getPaymentMethod()));
    }

    private String resolveOrderCurrency(String paymentMethod) {
        if (paymentChannelConfig == null) {
            return null;
        }
        return paymentChannelConfig.findConfigured(paymentMethod)
                .map(PaymentChannelConfig.Channel::getCurrency)
                .filter(Objects::nonNull)
                .filter(currency -> !currency.trim().isEmpty())
                .orElse(paymentChannelConfig.getDefaultCurrency());
    }

    private List<OrderItemCustomerResponse> toCustomerOrderItems(List<OrderItem> items) {
        return items.stream()
                .map(OrderItemCustomerResponse::from)
                .collect(Collectors.toList());
    }
}
