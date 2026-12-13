package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.CartItemResponse;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.ClaimableGuestOrdersResponse;
import com.example.shop.dto.CouponQuoteRequest;
import com.example.shop.dto.CouponQuoteResponse;
import com.example.shop.dto.CustomerOrderSummaryResponse;
import com.example.shop.dto.GuestCheckoutItemRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.GuestOrderClaimResponse;
import com.example.shop.dto.LoyaltySummaryResponse;
import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.dto.OrderItemCustomerResponse;
import com.example.shop.dto.OrderTrackResponse;
import com.example.shop.dto.ReturnPreviewResponse;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.Product;
import com.example.shop.entity.LogisticsCarrier;
import com.example.shop.entity.User;
import com.example.shop.entity.UserCoupon;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserRepository;
import com.example.shop.module.order.OrderModule;
import com.example.shop.util.CsvUtils;
import com.example.shop.util.ReviewImageUrlCodec;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.scheduling.annotation.Scheduled;

import javax.persistence.EntityManager;
import javax.persistence.PersistenceContext;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.Writer;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
@Slf4j
public class OrderService implements OrderModule {
    private static final String RETURN_REFUNDING = "RETURN_REFUNDING";
    private static final Set<String> ACTIVE_RETURN_STATUSES = Set.of(
            "RETURN_REQUESTED", "RETURN_APPROVED", "RETURN_SHIPPED", RETURN_REFUNDING);
    private static final String GUEST_ADDRESS_PREFIX = "[Guest]";
    private static final Pattern CHECKOUT_PHONE_PATTERN = Pattern.compile("^(?=(?:.*\\d){6,20})\\+?[\\d\\s().-]{6,40}$");
    private static final Pattern SAT_RFC_PATTERN = Pattern.compile("^[A-Z\\u00D1&]{3,4}\\d{6}[A-Z0-9]{3}$");
    private static final Pattern SAT_POSTAL_CODE_PATTERN = Pattern.compile("^\\d{5}$");
    private static final Pattern SAT_REGIME_PATTERN = Pattern.compile("^\\d{3}$");
    private static final Set<String> SAT_CFDI_USE_ALLOWLIST = Set.of(
            "G01", "G03",
            "I01", "I02", "I03", "I04", "I05", "I06", "I07", "I08",
            "D01", "D02", "D03", "D04", "D05", "D06", "D07", "D08", "D09", "D10",
            "S01", "CP01", "CN01"
    );
    private static final int DEFAULT_AUTO_COMPLETE_DAYS = 14;
    private static final int DEFAULT_AUTO_COMPLETE_BATCH_SIZE = 200;
    private static final int HARD_AUTO_COMPLETE_BATCH_SIZE_LIMIT = 1000;
    private static final Set<String> RECONCILIATION_REFUNDABLE_STATUSES = Set.of("PENDING_PAYMENT", "CANCELLED");
    private static final Map<String, String> ORDER_STATUS_NEXT_STEP = Map.of(
            "PENDING_PAYMENT", "PENDING_SHIPMENT",
            "PENDING_SHIPMENT", "SHIPPED",
            "SHIPPED", "COMPLETED",
            "COMPLETED", "RETURN_REQUESTED",
            "RETURN_REQUESTED", "RETURN_APPROVED",
            "RETURN_APPROVED", "RETURN_SHIPPED",
            "RETURN_SHIPPED", "RETURNED"
    );
    private static final Set<String> ORDER_STATUS_REFUNDABLE_STEPS = Set.of(
            "PENDING_SHIPMENT",
            "SHIPPED",
            "COMPLETED",
            "RETURN_REQUESTED",
            "RETURN_APPROVED",
            "RETURN_SHIPPED",
            RETURN_REFUNDING,
            "RETURNED"
    );

    private static final List<String> DASHBOARD_REVENUE_STATUSES = List.of(
            "PENDING_SHIPMENT",
            "SHIPPED",
            "COMPLETED",
            "RETURN_REQUESTED",
            "RETURN_APPROVED",
            "RETURN_SHIPPED",
            RETURN_REFUNDING);

    private static final List<String> ADMIN_ORDER_SUMMARY_KEYS = List.of(
            "NEEDS_ACTION",
            "SLA_OVERDUE",
            "SLA_DUE_SOON",
            "MISSING_TRACKING",
            "PENDING_SHIPMENT",
            "RETURN_REQUESTED",
            "RETURN_APPROVED",
            "RETURN_SHIPPED",
            "RETURN_REFUNDING",
            "AFTER_SALES",
            "REFUNDING",
            "REFUNDED");

    private static final String GUEST_USERNAME_PREFIX = "guest_";
    private static final int GUEST_USERNAME_MAX_LENGTH = 50;
    private static final int GUEST_USERNAME_TOKEN_LENGTH = 32;
    private static final int GUEST_USERNAME_SEED_MAX_LENGTH =
            GUEST_USERNAME_MAX_LENGTH - GUEST_USERNAME_TOKEN_LENGTH - 1;
    private static final int GUEST_USER_INSERT_MAX_ATTEMPTS = 3;
    private static final int CLAIMABLE_GUEST_ORDERS_LIMIT = 100;
    private static final int DEFAULT_CUSTOMER_ORDER_PAGE_SIZE = 20;
    private static final int HARD_CUSTOMER_ORDER_PAGE_SIZE_LIMIT = 100;
    private static final int HARD_LEGACY_ADMIN_ORDER_LIST_LIMIT = 500;
    private static final int ORDER_NO_INSERT_MAX_ATTEMPTS = 5;
    private static final int DEFAULT_EXPIRY_SCAN_BATCH_SIZE = 500;
    private static final int HARD_EXPIRY_SCAN_BATCH_SIZE_LIMIT = 5000;
    public static final int MAX_BATCH_SHIP_CSV_ROWS = 500;
    private static final long DEFAULT_BATCH_SHIP_CSV_MAX_BYTES = 2L * 1024L * 1024L;
    private static final long MIN_BATCH_SHIP_CSV_MAX_BYTES = 1024L;
    private static final com.fasterxml.jackson.databind.ObjectMapper REORDER_SPECS_MAPPER =
            new com.fasterxml.jackson.databind.ObjectMapper();
    private static final int DEFAULT_REORDER_MAX_QTY_PER_LINE = 99;
    private static final int HARD_REORDER_MAX_QTY_PER_LINE = 999;
    private static final int DEFAULT_REORDER_MAX_CART_LINES = 200;
    private static final int HARD_REORDER_MAX_CART_LINES = 500;
    private static final long DEFAULT_DASHBOARD_ORDER_STATS_CACHE_MS = 5000L;
    private static final long HARD_DASHBOARD_ORDER_STATS_CACHE_MS = 60000L;
    private static final long DEFAULT_ADMIN_ORDER_SUMMARY_CACHE_MS = 5000L;
    private static final long HARD_ADMIN_ORDER_SUMMARY_CACHE_MS = 60000L;
    private final ConcurrentMap<String, ReentrantLock> guestUserCreationLocks = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, DashboardOrderStatsCacheEntry> dashboardOrderStatsCache = new ConcurrentHashMap<>();
    private final ThreadLocal<List<PendingStockLedgerMovement>> pendingCheckoutStockLedgerMovements = new ThreadLocal<>();
    private final ThreadLocal<Set<Long>> pendingRestockedFromZeroProductIds = new ThreadLocal<>();
    private volatile AdminOrderSummaryCacheEntry adminOrderSummaryCache;

    @Autowired
    private OrderRepository orderRepository;
    @Autowired
    private OrderItemRepository orderItemRepository;
    @Autowired
    private PaymentRepository paymentRepository;
    @Autowired
    private CartItemMapper cartItemMapper;
    @Autowired
    private ProductRepository productRepository;
    @PersistenceContext
    private EntityManager entityManager;
    @Autowired
    private UserRepository userRepository;
    @Autowired
    private CouponService couponService;
    @Autowired
    private ProductVariantService productVariantService;
    @Autowired
    private SeckillService seckillService;
    @Autowired
    private LogisticsCarrierService logisticsCarrierService;
    @Autowired
    private RefundService refundService;
    @Autowired
    private RuntimeConfigService runtimeConfig;
    @Autowired(required = false)
    private PaymentChannelAvailabilityService paymentChannelAvailabilityService;
    @Autowired(required = false)
    private PaymentChannelConfig paymentChannelConfig;
    @Autowired(required = false)
    private CheckoutIdempotencyService checkoutIdempotencyService;
    @Autowired(required = false)
    private NotificationService notificationService;
    @Autowired(required = false)
    private OrderEmailNotificationService orderEmailNotificationService;
    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;
    @Autowired(required = false)
    private ProductService productService;
    @Autowired(required = false)
    private ReturnImageService returnImageService;
    @Autowired(required = false)
    private OrderTimelineService orderTimelineService;
    @Autowired(required = false)
    private CartService cartService;
    @Autowired(required = false)
    private LoyaltyService loyaltyService;
    @Autowired(required = false)
    private SystemAlertService systemAlertService;
    @Autowired(required = false)
    private SchedulerLeaseService schedulerLeaseService;
    @Autowired(required = false)
    private InventoryStockLedgerService inventoryStockLedgerService;
    @Autowired(required = false)
    private StockAlertService stockAlertService;

    /**
     * 创建新订单
     */
    @Transactional(rollbackFor = Exception.class)
    public Order createOrder(Order order) {
        throw new IllegalStateException("Direct order creation is disabled; use checkout flows");
    }

    private void normalizeDirectOrder(Order order) {
        if (order == null) {
            throw new IllegalArgumentException("Order payload is required");
        }
        if (order.getUserId() == null || order.getUserId() <= 0) {
            throw new IllegalArgumentException("userId is required");
        }
        LocalDateTime now = LocalDateTime.now();
        if (order.getTotalAmount() == null && order.getOriginalAmount() == null) {
            throw new IllegalArgumentException("Order amount is required; use /orders/checkout/me for cart checkout");
        }
        order.setOrderNo(nextOrderNo());
        order.setStatus("PENDING_PAYMENT");
        order.setOriginalAmount(normalizeMoney(defaultAmount(order.getOriginalAmount(), order.getTotalAmount())));
        order.setDiscountAmount(normalizeMoney(defaultAmount(order.getDiscountAmount(), BigDecimal.ZERO)));
        order.setShippingFee(normalizeMoney(defaultAmount(order.getShippingFee(), BigDecimal.ZERO)));
        if (order.getTotalAmount() == null) {
            BigDecimal calculatedTotal = order.getOriginalAmount()
                    .subtract(order.getDiscountAmount())
                    .max(BigDecimal.ZERO)
                    .add(order.getShippingFee());
            order.setTotalAmount(normalizeMoney(calculatedTotal));
        } else {
            order.setTotalAmount(normalizeMoney(order.getTotalAmount()));
        }
        if (order.getTotalAmount().compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("totalAmount must be greater than 0");
        }
        if (trimToNull(order.getShippingAddress()) == null) {
            throw new IllegalArgumentException("Shipping address is required");
        }
        order.setShippingAddress(order.getShippingAddress().trim());
        order.setPaymentMethod(trimToNull(order.getPaymentMethod()) == null ? "MANUAL" : order.getPaymentMethod().trim());
        order.setCreatedAt(order.getCreatedAt() == null ? now : order.getCreatedAt());
        order.setUpdatedAt(now);
    }

    private BigDecimal defaultAmount(BigDecimal value, BigDecimal fallback) {
        return value == null ? fallback : value;
    }

    private BigDecimal normalizeMoney(BigDecimal value) {
        BigDecimal normalized = value == null ? BigDecimal.ZERO : value;
        return normalized.setScale(2, RoundingMode.HALF_UP);
    }

    private void requirePositiveCheckoutTotal(BigDecimal totalAmount) {
        if (totalAmount == null || totalAmount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("totalAmount must be greater than 0");
        }
    }

    private void requireValidCheckoutTotal(BigDecimal originalAmount, BigDecimal discountAmount, BigDecimal payableAmount) {
        if (originalAmount == null || originalAmount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("totalAmount must be greater than 0");
        }
        if (payableAmount == null || payableAmount.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException("totalAmount must not be negative");
        }
        boolean fullyCoveredByCoupon = payableAmount.compareTo(BigDecimal.ZERO) == 0
                && discountAmount != null
                && discountAmount.compareTo(BigDecimal.ZERO) > 0;
        if (payableAmount.compareTo(BigDecimal.ZERO) <= 0 && !fullyCoveredByCoupon) {
            throw new IllegalArgumentException("totalAmount must be greater than 0");
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public Order checkout(CheckoutRequest request) {
        normalizeCheckoutRequest(request);
        return createCheckoutOrder(request);
    }

    @Transactional(rollbackFor = Exception.class)
    public Order checkout(CheckoutRequest request, String idempotencyKey) {
        normalizeCheckoutRequest(request);
        CheckoutIdempotencyService.Claim claim = claimCheckoutIdempotency(
                "USER",
                String.valueOf(request.getUserId()),
                idempotencyKey,
                checkoutFingerprint(request));
        if (claim != null && claim.hasExistingOrder()) {
            return requireIdempotentOrder(claim.getExistingOrderId());
        }
        Order order = createCheckoutOrder(request);
        completeCheckoutIdempotency(claim, order.getId());
        return order;
    }

    // The displayed total is a precondition, never a price source. A replay still returns
    // its original order, even when the cart has since been repriced.
    private void requireExpectedTotal(BigDecimal expected, BigDecimal calculated) {
        if (expected != null && expected.compareTo(calculated) != 0) {
            throw new CheckoutTotalChangedException(calculated);
        }
    }

    private Order createCheckoutOrder(CheckoutRequest request) {
        requirePaymentChannelAvailable(request.getPaymentMethod());
        CheckoutItemsSelection selection = prepareCheckoutItems(request.getUserId(), request.getCartItemIds(), true);
        List<CartItem> selectedItems = selection.items();
        Long requestedUserCouponId = request.getUserCouponId();
        boolean autoSelectCoupon = !Boolean.FALSE.equals(request.getAutoSelectCoupon());
        String normalizedCouponCode = trimToNull(request.getCouponCode());
        if (requestedUserCouponId != null && normalizedCouponCode != null) {
            throw new IllegalArgumentException("Provide either userCouponId or couponCode, not both");
        }
        if (normalizedCouponCode != null) {
            UserCoupon resolvedCodeCoupon = couponService.resolveOrRedeemCodeForCheckout(
                    normalizedCouponCode, request.getUserId());
            if (resolvedCodeCoupon != null) {
                requestedUserCouponId = resolvedCodeCoupon.getId();
                autoSelectCoupon = false;
            }
        }
        CouponQuoteResponse quote = couponService.quote(
                request.getUserId(),
                selectedItems,
                selection.productById(),
                requestedUserCouponId,
                autoSelectCoupon);
        BigDecimal originalAmount = normalizeMoney(quote.getSubtotal());
        BigDecimal shippingFee = calculateShippingFee(selectedItems, selection.productById());
        quote.setShippingFee(shippingFee);
        Long effectiveUserCouponId = quote.getSelectedUserCouponId();
        BigDecimal discountAmount = normalizeMoney(quote.getDiscountAmount());
        BigDecimal payableAmount = normalizeMoney(originalAmount.subtract(discountAmount).max(BigDecimal.ZERO).add(shippingFee));
        requireValidCheckoutTotal(originalAmount, discountAmount, payableAmount);
        requireExpectedTotal(request.getExpectedTotalAmount(), payableAmount);

        Order order = new Order();
        order.setOrderNo(nextOrderNo());
        order.setUserId(request.getUserId());
        order.setOriginalAmount(originalAmount);
        order.setDiscountAmount(discountAmount);
        order.setShippingFee(shippingFee);
        order.setTotalAmount(payableAmount);
        order.setStatus("PENDING_PAYMENT");
        order.setShippingAddress(request.getShippingAddress());
        order.setRecipientName(request.getRecipientName());
        order.setRecipientPhone(request.getRecipientPhone());
        order.setContactEmail(firstNonBlank(request.getContactEmail(), accountEmailForUser(request.getUserId())));
        order.setCustomerNote(request.getCustomerNote());
        order.setInvoiceRequested(Boolean.TRUE.equals(request.getInvoiceRequested()));
        order.setTaxRfc(request.getTaxRfc());
        order.setTaxLegalName(request.getTaxLegalName());
        order.setTaxCfdiUse(request.getTaxCfdiUse());
        order.setTaxPostalCode(request.getTaxPostalCode());
        order.setTaxRegime(request.getTaxRegime());
        order.setGuestOrder(false);
        order.setPaymentMethod(request.getPaymentMethod());
        order.setUserCouponId(effectiveUserCouponId);
        order.setCreatedAt(LocalDateTime.now());
        order.setUpdatedAt(LocalDateTime.now());
        insertOrderWithGeneratedOrderNo(order);
        recordBufferedOrderReserveMovements(order.getId(), selection.stockLedgerMovements());

        if (effectiveUserCouponId != null && discountAmount.compareTo(BigDecimal.ZERO) > 0) {
            CouponService.AppliedCoupon appliedCoupon = couponService.useCoupon(
                    request.getUserId(), effectiveUserCouponId, selectedItems, selection.productById(), originalAmount, order.getId());
            order.setCouponId(appliedCoupon.getCouponId());
            order.setCouponName(appliedCoupon.getCouponName());
            BigDecimal appliedDiscountAmount = normalizeMoney(appliedCoupon.getDiscountAmount());
            BigDecimal finalPayable = normalizeMoney(originalAmount.subtract(appliedDiscountAmount).max(BigDecimal.ZERO).add(shippingFee));
            requireValidCheckoutTotal(originalAmount, appliedDiscountAmount, finalPayable);
            requireExpectedTotal(request.getExpectedTotalAmount(), finalPayable);
            order.setDiscountAmount(appliedDiscountAmount);
            order.setTotalAmount(finalPayable);
            if (finalPayable.compareTo(BigDecimal.ZERO) == 0) {
                order.setStatus("PENDING_SHIPMENT");
                log.info("Zero-payable order auto-confirmed via 100% coupon coverage: orderId={}, orderNo={}, userId={}, couponId={}, discountAmount={}",
                        order.getId(), order.getOrderNo(), order.getUserId(), order.getCouponId(), appliedDiscountAmount);
            }
            orderRepository.update(order);
        }

        insertCheckoutOrderItems(order.getId(), selection);

        cartItemMapper.deleteByIds(request.getCartItemIds());
        invalidateOrderReadCaches();
        notifyOrderCreated(order);
        return order;
    }

    @Transactional(rollbackFor = Exception.class)
    public Order guestCheckout(GuestCheckoutRequest request) {
        normalizeGuestCheckoutRequest(request);
        return createGuestCheckoutOrder(request);
    }

    @Transactional(rollbackFor = Exception.class)
    public Order guestCheckout(GuestCheckoutRequest request, String idempotencyKey) {
        normalizeGuestCheckoutRequest(request);
        CheckoutIdempotencyService.Claim claim = claimCheckoutIdempotency(
                "GUEST",
                request.getGuestEmail(),
                idempotencyKey,
                guestCheckoutFingerprint(request));
        if (claim != null && claim.hasExistingOrder()) {
            return requireIdempotentOrder(claim.getExistingOrderId());
        }
        Order order = createGuestCheckoutOrder(request);
        completeCheckoutIdempotency(claim, order.getId());
        return order;
    }

    private Order createGuestCheckoutOrder(GuestCheckoutRequest request) {
        requirePaymentChannelAvailable(request.getPaymentMethod());
        Long guestUserId = getOrCreateGuestUser(request);
        CheckoutItemsSelection selection = prepareGuestCheckoutItems(guestUserId, request.getItems(), true);
        List<CartItem> selectedItems = selection.items();
        BigDecimal originalAmount = selectedItems.stream()
                .map(this::requireLineAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal shippingFee = calculateShippingFee(selectedItems, selection.productById());
        BigDecimal payableAmount = normalizeMoney(originalAmount.add(shippingFee));
        requirePositiveCheckoutTotal(payableAmount);

        Long guestUserCouponId = null;
        if (!isBlank(request.getCouponCode()) && couponService != null) {
            com.example.shop.entity.UserCoupon guestCoupon = couponService.resolveOrRedeemCodeForCheckout(
                    request.getCouponCode(), guestUserId, true);
            if (guestCoupon != null) {
                guestUserCouponId = guestCoupon.getId();
            }
        }

        if (guestUserCouponId == null) requireExpectedTotal(request.getExpectedTotalAmount(), payableAmount);
        Order order = new Order();
        order.setOrderNo(nextOrderNo());
        order.setUserId(guestUserId);
        order.setOriginalAmount(originalAmount);
        order.setDiscountAmount(BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));
        order.setShippingFee(shippingFee);
        order.setTotalAmount(payableAmount);
        order.setStatus("PENDING_PAYMENT");
        order.setShippingAddress(request.getShippingAddress());
        order.setRecipientName(request.getGuestName());
        order.setRecipientPhone(request.getGuestPhone());
        order.setContactEmail(request.getGuestEmail());
        order.setCustomerNote(request.getCustomerNote());
        order.setInvoiceRequested(Boolean.TRUE.equals(request.getInvoiceRequested()));
        order.setTaxRfc(request.getTaxRfc());
        order.setTaxLegalName(request.getTaxLegalName());
        order.setTaxCfdiUse(request.getTaxCfdiUse());
        order.setTaxPostalCode(request.getTaxPostalCode());
        order.setTaxRegime(request.getTaxRegime());
        order.setGuestOrder(true);
        order.setPaymentMethod(request.getPaymentMethod());
        order.setUserCouponId(guestUserCouponId);
        order.setCreatedAt(LocalDateTime.now());
        order.setUpdatedAt(LocalDateTime.now());
        insertOrderWithGeneratedOrderNo(order);
        recordBufferedOrderReserveMovements(order.getId(), selection.stockLedgerMovements());

        if (guestUserCouponId != null && couponService != null) {
            CouponService.AppliedCoupon appliedCoupon = couponService.useCoupon(
                    guestUserId, guestUserCouponId, selectedItems, selection.productById(), originalAmount, order.getId());
            order.setCouponId(appliedCoupon.getCouponId());
            order.setCouponName(appliedCoupon.getCouponName());
            BigDecimal appliedDiscountAmount = normalizeMoney(appliedCoupon.getDiscountAmount());
            BigDecimal finalPayable = normalizeMoney(originalAmount.subtract(appliedDiscountAmount).max(BigDecimal.ZERO).add(shippingFee));
            requireValidCheckoutTotal(originalAmount, appliedDiscountAmount, finalPayable);
            requireExpectedTotal(request.getExpectedTotalAmount(), finalPayable);
            order.setDiscountAmount(appliedDiscountAmount);
            order.setTotalAmount(finalPayable);
            if (finalPayable.compareTo(BigDecimal.ZERO) == 0) {
                order.setStatus("PENDING_SHIPMENT");
                log.info("Zero-payable guest order auto-confirmed via 100% coupon coverage: orderId={}, orderNo={}, couponId={}, discountAmount={}",
                        order.getId(), order.getOrderNo(), order.getCouponId(), appliedDiscountAmount);
            }
            orderRepository.update(order);
        }

        insertCheckoutOrderItems(order.getId(), selection);
        invalidateOrderReadCaches();
        notifyOrderCreated(order);
        return order;
    }

    private void notifyOrderCreated(Order order) {
        if (order == null) {
            return;
        }
        boolean zeroPayable = order.getTotalAmount() != null
                && order.getTotalAmount().compareTo(BigDecimal.ZERO) == 0
                && "PENDING_SHIPMENT".equals(order.getStatus());
        String amountPlain = order.getTotalAmount() == null
                ? null
                : order.getTotalAmount().stripTrailingZeros().toPlainString();
        notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.orderCreated(
                OrderLifecycleNotificationCopy.resolveLocale(),
                safeOrderNo(order),
                amountPlain,
                order.getPaymentMethod(),
                zeroPayable
        ));
    }

    private void insertCheckoutOrderItems(Long orderId, CheckoutItemsSelection selection) {
        List<CartItem> selectedItems = selection.items();
        if (orderId == null || selectedItems == null || selectedItems.isEmpty()) {
            return;
        }
        LocalDateTime createdAt = LocalDateTime.now();
        String language = OrderLifecycleNotificationCopy.resolveLocale().getLanguage();
        List<OrderItem> orderItems = selectedItems.stream()
                .map(item -> {
                    OrderItem orderItem = new OrderItem();
                    orderItem.setOrderId(orderId);
                    orderItem.setProductId(item.getProductId());
                    orderItem.setQuantity(item.getQuantity());
                    orderItem.setStockUnitsPerQuantity(Math.max(1, productVariantService.resolveStockUnitsPerQuantity(
                            selection.productById().get(item.getProductId()), item.getSelectedSpecs())));
                    orderItem.setPrice(normalizeMoney(item.getPrice()));
                    Product product = selection.productById().get(item.getProductId());
                    orderItem.setProductNameSnapshot(checkoutProductName(product, language, item.getProductName()));
                    orderItem.setImageUrlSnapshot(item.getImageUrl());
                    orderItem.setSelectedSpecs(item.getSelectedSpecs());
                    orderItem.setCreatedAt(createdAt);
                    return orderItem;
                })
                .collect(Collectors.toList());
        orderItemRepository.insertBatch(orderItems);
    }

    private String checkoutProductName(Product product, String language, String fallback) {
        if (product == null) return fallback;
        Map<String, Map<String, String>> translations = product.getI18nMap();
        String name = firstNonBlank(translations.getOrDefault(language, Map.of()).get("name"),
                translations.getOrDefault("en", Map.of()).get("name"), fallback);
        if (name == null || name.codePointCount(0, name.length()) <= 200) return name;
        return name.substring(0, name.offsetByCodePoints(0, 200));
    }

    private CheckoutIdempotencyService.Claim claimCheckoutIdempotency(String scope,
                                                                      String principal,
                                                                      String idempotencyKey,
                                                                      String requestFingerprint) {
        if (checkoutIdempotencyService == null) {
            return null;
        }
        return checkoutIdempotencyService.claim(scope, principal, idempotencyKey, requestFingerprint);
    }

    private void completeCheckoutIdempotency(CheckoutIdempotencyService.Claim claim, Long orderId) {
        if (checkoutIdempotencyService != null) {
            checkoutIdempotencyService.complete(claim, orderId);
        }
    }

    private Order requireIdempotentOrder(Long orderId) {
        Order order = orderRepository.findById(orderId);
        if (order == null) {
            throw new IllegalStateException("Idempotent checkout order not found");
        }
        return enrichReturnInfo(order);
    }

    private String checkoutFingerprint(CheckoutRequest request) {
        StringBuilder builder = new StringBuilder();
        appendFingerprintPart(builder, "checkout");
        appendFingerprintPart(builder, request.getUserId());
        appendFingerprintPart(builder, request.getCartItemIds().stream()
                .map(String::valueOf)
                .collect(Collectors.joining(",")));
        appendFingerprintPart(builder, request.getShippingAddress());
        appendFingerprintPart(builder, request.getRecipientName());
        appendFingerprintPart(builder, request.getRecipientPhone());
        appendFingerprintPart(builder, request.getContactEmail());
        appendFingerprintPart(builder, request.getCustomerNote());
        appendFingerprintPart(builder, request.getPaymentMethod());
        appendFingerprintPart(builder, request.getUserCouponId());
        appendFingerprintPart(builder, request.getCouponCode());
        appendFingerprintPart(builder, !Boolean.FALSE.equals(request.getAutoSelectCoupon()));
        if (Boolean.TRUE.equals(request.getInvoiceRequested())) {
            appendFingerprintPart(builder, "invoice:true");
            appendFingerprintPart(builder, request.getTaxRfc());
            appendFingerprintPart(builder, request.getTaxLegalName());
            appendFingerprintPart(builder, request.getTaxCfdiUse());
            appendFingerprintPart(builder, request.getTaxPostalCode());
            appendFingerprintPart(builder, request.getTaxRegime());
        }
        return sha256Hex(builder.toString());
    }

    private String guestCheckoutFingerprint(GuestCheckoutRequest request) {
        StringBuilder builder = new StringBuilder();
        appendFingerprintPart(builder, "guest-checkout");
        appendFingerprintPart(builder, request.getGuestEmail());
        appendFingerprintPart(builder, request.getGuestName());
        appendFingerprintPart(builder, request.getGuestPhone());
        appendFingerprintPart(builder, request.getShippingAddress());
        appendFingerprintPart(builder, request.getCustomerNote());
        appendFingerprintPart(builder, request.getCouponCode());
        appendFingerprintPart(builder, request.getPaymentMethod());
        for (GuestCheckoutItemRequest item : request.getItems()) {
            appendFingerprintPart(builder, item.getProductId());
            appendFingerprintPart(builder, item.getQuantity());
            appendFingerprintPart(builder, item.getSelectedSpecs());
        }
        if (Boolean.TRUE.equals(request.getInvoiceRequested())) {
            appendFingerprintPart(builder, "invoice:true");
            appendFingerprintPart(builder, request.getTaxRfc());
            appendFingerprintPart(builder, request.getTaxLegalName());
            appendFingerprintPart(builder, request.getTaxCfdiUse());
            appendFingerprintPart(builder, request.getTaxPostalCode());
            appendFingerprintPart(builder, request.getTaxRegime());
        }
        return sha256Hex(builder.toString());
    }

    private void appendFingerprintPart(StringBuilder builder, Object value) {
        String text = value == null ? "" : String.valueOf(value);
        builder.append(text.length()).append(':').append(text).append('\n');
    }

    private String sha256Hex(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte item : hash) {
                hex.append(String.format("%02x", item));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    public CouponQuoteResponse quoteCheckout(CouponQuoteRequest request) {
        request.setCartItemIds(normalizeCheckoutItemIds(request.getCartItemIds()));
        String normalizedCouponCode = normalizeOptionalText(request.getCouponCode(), "Coupon code", 64);
        String couponCode = normalizedCouponCode.isEmpty() ? null : normalizedCouponCode.toUpperCase(Locale.ROOT);
        if (request.getUserCouponId() != null && couponCode != null) {
            throw new IllegalArgumentException("Provide either userCouponId or couponCode, not both");
        }
        CheckoutItemsSelection selection = prepareCheckoutItems(request.getUserId(), request.getCartItemIds(), false);
        List<CartItem> selectedItems = selection.items();
        boolean autoSelectCoupon = !Boolean.FALSE.equals(request.getAutoSelectCoupon());
        CouponQuoteResponse quote = couponCode != null
                ? couponService.quoteByCode(request.getUserId(), selectedItems, selection.productById(), couponCode)
                : couponService.quote(
                        request.getUserId(),
                        selectedItems,
                        selection.productById(),
                        request.getUserCouponId(),
                        autoSelectCoupon);
        BigDecimal shippingFee = calculateShippingFee(selectedItems, selection.productById());
        quote.setShippingFee(shippingFee);
        quote.setPayableAmount(quote.getSubtotal().subtract(quote.getDiscountAmount()).max(BigDecimal.ZERO).add(shippingFee));
        return quote;
    }

    private CheckoutItemsSelection prepareCheckoutItems(Long userId, List<Long> cartItemIds, boolean reserveStock) {
        cartItemIds = normalizeCheckoutItemIds(cartItemIds);
        List<CartItem> selectedItems = cartItemMapper.findByIds(cartItemIds);
        assertCheckoutItemOwnership(userId, cartItemIds, selectedItems);
        Map<Long, Product> productById = loadProductsForCartItems(selectedItems, reserveStock);
        if (reserveStock) {
            selectedItems = cartItemMapper.findByIdsForUpdate(cartItemIds);
            assertCheckoutItemOwnership(userId, cartItemIds, selectedItems);
        }
        Map<Long, Product> reservedProducts = new LinkedHashMap<>();
        List<PendingStockLedgerMovement> stockLedgerMovements = reserveStock ? new ArrayList<>() : List.of();
        if (reserveStock) {
            pendingCheckoutStockLedgerMovements.set(stockLedgerMovements);
        }
        try {
            for (CartItem item : selectedItems) {
                Product product = productById.get(item.getProductId());
                if (product == null) {
                    throw new IllegalArgumentException("Product not found: " + item.getProductId());
                }
                if (product.getStatus() != null && !"ACTIVE".equalsIgnoreCase(product.getStatus())) {
                    throw new IllegalArgumentException("Product is not available: " + product.getName());
                }
                normalizeQuantity(item.getQuantity());
                productVariantService.validateSelection(product, item.getSelectedSpecs());
                String canonicalSpecs = productVariantService.canonicalizeSelection(product, item.getSelectedSpecs());
                if (canonicalSpecs != null) {
                    item.setSelectedSpecs(canonicalSpecs);
                }
                Integer availableStock = productVariantService.resolveStock(product, item.getSelectedSpecs());
                if (availableStock == null || availableStock < item.getQuantity()) {
                    throw new IllegalArgumentException("Insufficient stock for product: " + product.getName());
                }
                BigDecimal effectivePrice = productVariantService.resolvePrice(product, item.getSelectedSpecs());
                if (effectivePrice == null) {
                    throw new IllegalStateException("Item price not resolved: " + item.getId());
                }
                if (reserveStock) {
                    if (reserveProductStock(product, item.getSelectedSpecs(), item.getQuantity())) {
                        reservedProducts.put(product.getId(), product);
                    }
                }
                item.setProductName(product.getName());
                item.setImageUrl(resolveProductImageUrl(product, item.getSelectedSpecs()));
                item.setPrice(effectivePrice);
            }
        } finally {
            if (reserveStock) {
                pendingCheckoutStockLedgerMovements.remove();
            }
        }
        saveReservedProducts(reservedProducts);
        return new CheckoutItemsSelection(selectedItems, productById, stockLedgerMovements);
    }

    private void assertCheckoutItemOwnership(Long userId, List<Long> cartItemIds, List<CartItem> selectedItems) {
        if (selectedItems.size() != cartItemIds.size()) {
            throw new IllegalArgumentException("Some selected cart items do not exist");
        }
        if (selectedItems.stream().anyMatch(item -> !userId.equals(item.getUserId()))) {
            throw new IllegalArgumentException("Selected cart items do not belong to this user");
        }
    }

    private CheckoutItemsSelection prepareGuestCheckoutItems(Long userId, List<GuestCheckoutItemRequest> items, boolean reserveStock) {
        List<Long> productIds = items.stream()
                .map(GuestCheckoutItemRequest::getProductId)
                .filter(id -> id != null && id > 0)
                .distinct()
                .sorted()
                .collect(Collectors.toList());
        Map<Long, Product> productById = (reserveStock
                ? productRepository.findAllByIdForUpdate(productIds)
                : productRepository.findAllById(productIds)).stream()
                .collect(Collectors.toMap(Product::getId, Function.identity()));
        Map<Long, Product> reservedProducts = new LinkedHashMap<>();
        List<PendingStockLedgerMovement> stockLedgerMovements = reserveStock ? new ArrayList<>() : List.of();
        if (reserveStock) {
            pendingCheckoutStockLedgerMovements.set(stockLedgerMovements);
        }
        List<CartItem> selectedItems;
        try {
            selectedItems = items.stream().map(requestItem -> {
                Product product = productById.get(requestItem.getProductId());
                if (product == null) {
                    throw new IllegalArgumentException("Product not found: " + requestItem.getProductId());
                }
                if (product.getStatus() != null && !"ACTIVE".equalsIgnoreCase(product.getStatus())) {
                    throw new IllegalArgumentException("Product is not available: " + product.getName());
                }
                int normalizedQuantity = normalizeQuantity(requestItem.getQuantity());
                String normalizedSpecs = productVariantService.normalizeSpecs(requestItem.getSelectedSpecs());
                productVariantService.validateSelection(product, normalizedSpecs);
                String canonicalSpecs = productVariantService.canonicalizeSelection(product, normalizedSpecs);
                if (canonicalSpecs != null) {
                    normalizedSpecs = canonicalSpecs;
                }
                Integer availableStock = productVariantService.resolveStock(product, normalizedSpecs);
                if (availableStock == null || availableStock < normalizedQuantity) {
                    throw new IllegalArgumentException("Insufficient stock for product: " + product.getName());
                }
                BigDecimal resolvedPrice = productVariantService.resolvePrice(product, normalizedSpecs);
                if (resolvedPrice == null) {
                    throw new IllegalStateException("Item price not resolved: " + product.getId());
                }
                if (reserveStock) {
                    if (reserveProductStock(product, normalizedSpecs, normalizedQuantity)) {
                        reservedProducts.put(product.getId(), product);
                    }
                }
                CartItem item = new CartItem();
                item.setUserId(userId);
                item.setProductId(product.getId());
                item.setQuantity(normalizedQuantity);
                item.setPrice(resolvedPrice);
                item.setSelectedSpecs(normalizedSpecs);
                item.setProductName(product.getName());
                item.setImageUrl(resolveProductImageUrl(product, normalizedSpecs));
                item.setStock(product.getStock());
                item.setProductStatus(product.getStatus());
                return item;
            }).collect(Collectors.toList());
        } finally {
            if (reserveStock) {
                pendingCheckoutStockLedgerMovements.remove();
            }
        }
        saveReservedProducts(reservedProducts);
        return new CheckoutItemsSelection(selectedItems, productById, stockLedgerMovements);
    }

    private String resolveProductImageUrl(Product product, String selectedSpecs) {
        if (product == null) {
            return null;
        }
        Optional<Map<String, Object>> selectedVariant = productVariantService.findSelectedVariant(product, selectedSpecs);
        if (selectedVariant != null && selectedVariant.isPresent()) {
            Object variantImage = selectedVariant.get().get("imageUrl");
            if (variantImage != null) {
                String normalizedVariantImage = String.valueOf(variantImage).trim();
                if (!normalizedVariantImage.isEmpty()) {
                    return normalizedVariantImage;
                }
            }
        }
        return resolveProductImageUrl(product);
    }

    private String resolveProductImageUrl(Product product) {
        if (product == null) {
            return null;
        }
        if (product.getImageUrl() != null && !product.getImageUrl().trim().isEmpty()) {
            return product.getImageUrl().trim();
        }
        for (String image : product.getImagesList()) {
            if (image != null && !image.trim().isEmpty()) {
                return image.trim();
            }
        }
        return null;
    }

    private boolean reserveProductStock(Product product, String selectedSpecs, int quantity) {
        boolean reservedScalarStock = false;
        int unitsPerQuantity = productVariantService == null
                ? 1
                : Math.max(1, productVariantService.resolveStockUnitsPerQuantity(product, selectedSpecs));
        int variantQuantity = quantity;
        // Ledger entries are per product in physical units, including loose units left over from bundles.
        Integer variantStockBefore = product.getStock() == null
                ? ProductVariantService.resolveTotalSellableStock(product) : null;
        if (quantity > Integer.MAX_VALUE / unitsPerQuantity) {
            throw new IllegalArgumentException("Insufficient stock for product: " + product.getName());
        }
        quantity *= unitsPerQuantity;
        if (product.getStock() != null) {
            int currentStock = product.getStock();
            if (currentStock < quantity) {
                throw new IllegalArgumentException("Insufficient stock for product: " + product.getName());
            }
            int updated = productRepository.decreaseStock(product.getId(), quantity);
            if (updated <= 0) {
                throw new IllegalArgumentException("Insufficient stock for product: " + product.getName());
            }
            product.setStock(currentStock - quantity);
            if (product.getStock() != null && product.getStock() <= 0) {
                product.setIsFeatured(false);
            }
            bufferOrRecordOrderReserveMovement(
                    product.getId(),
                    -quantity,
                    currentStock,
                    currentStock - quantity,
                    "Order stock reservation");
            reservedScalarStock = true;
        }
        boolean reservedVariantStock = productVariantService.decreaseVariantStock(product, selectedSpecs, variantQuantity);
        if (product.getStock() == null && !reservedVariantStock) {
            throw new IllegalArgumentException("Insufficient stock for product: " + product.getName());
        }
        if (product.getStock() == null && reservedVariantStock) {
            int stockBefore = variantStockBefore != null ? variantStockBefore : quantity;
            int stockAfter = Math.max(0, stockBefore - quantity);
            bufferOrRecordOrderReserveMovement(
                    product.getId(),
                    -quantity,
                    stockBefore,
                    stockAfter,
                    "Order variant stock reservation");
        }
        if (reservedScalarStock && !reservedVariantStock) {
            detachSimpleStockReservation(product);
        }
        evictProductCachesAfterCommit(Collections.singletonList(product.getId()));
        return reservedVariantStock;
    }

    private void bufferOrRecordOrderReserveMovement(Long productId,
                                                    int delta,
                                                    int stockBefore,
                                                    int stockAfter,
                                                    String reason) {
        if (productId == null || delta == 0) {
            return;
        }
        List<PendingStockLedgerMovement> buffer = pendingCheckoutStockLedgerMovements.get();
        if (buffer != null) {
            buffer.add(new PendingStockLedgerMovement(productId, delta, stockBefore, stockAfter, reason));
            return;
        }
        recordStockLedgerSafely(
                productId,
                "ORDER_RESERVE",
                delta,
                stockBefore,
                stockAfter,
                "ORDER",
                null,
                "CHECKOUT",
                reason);
    }

    private void recordBufferedOrderReserveMovements(Long orderId, List<PendingStockLedgerMovement> movements) {
        if (movements == null || movements.isEmpty()) {
            return;
        }
        String referenceId = orderId == null ? null : String.valueOf(orderId);
        for (PendingStockLedgerMovement movement : movements) {
            if (movement == null) {
                continue;
            }
            recordStockLedgerSafely(
                    movement.productId,
                    "ORDER_RESERVE",
                    movement.delta,
                    movement.stockBefore,
                    movement.stockAfter,
                    "ORDER",
                    referenceId,
                    "CHECKOUT",
                    movement.reason);
        }
    }

    private void detachSimpleStockReservation(Product product) {
        if (entityManager != null && product != null && entityManager.contains(product)) {
            entityManager.detach(product);
        }
    }

    private void saveReservedProducts(Map<Long, Product> reservedProducts) {
        if (reservedProducts == null || reservedProducts.isEmpty()) {
            return;
        }
        for (Product product : reservedProducts.values()) {
            productRepository.save(product);
        }
    }

    private Long getOrCreateGuestUser(GuestCheckoutRequest request) {
        String email = request.getGuestEmail().trim().toLowerCase();
        ReentrantLock lock = guestUserCreationLocks.computeIfAbsent(email, ignored -> new ReentrantLock());
        lock.lock();
        boolean releaseAfterTransaction = false;
        try {
            Long guestUserId = getOrCreateGuestUserLocked(request, email);
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                releaseAfterTransaction = true;
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCompletion(int status) {
                        releaseGuestUserCreationLock(email, lock);
                    }
                });
            }
            return guestUserId;
        } finally {
            if (!releaseAfterTransaction) {
                releaseGuestUserCreationLock(email, lock);
            }
        }
    }

    private Long getOrCreateGuestUserLocked(GuestCheckoutRequest request, String email) {
        Optional<User> existing = userRepository.findByEmail(email);
        if (existing.isPresent()) {
            return requireGuestUser(existing.get());
        }
        DataIntegrityViolationException lastCollision = null;
        for (int attempt = 1; attempt <= GUEST_USER_INSERT_MAX_ATTEMPTS; attempt++) {
            try {
                User created = executeInNewTransaction(() -> userRepository.saveAndFlush(buildGuestUser(request, email)));
                if (created != null && created.getId() != null) {
                    return created.getId();
                }
            } catch (DataIntegrityViolationException ex) {
                Optional<User> insertedByEmail = executeInNewTransaction(() -> userRepository.findByEmail(email));
                if (insertedByEmail != null && insertedByEmail.isPresent()) {
                    return requireGuestUser(insertedByEmail.get());
                }
                lastCollision = ex;
                if (attempt < GUEST_USER_INSERT_MAX_ATTEMPTS) {
                    log.warn("Guest username collision during checkout guest-user insert; retrying attempt={}/{}",
                            attempt, GUEST_USER_INSERT_MAX_ATTEMPTS);
                }
            }
        }
        throw new IllegalStateException("Unable to allocate a unique guest username", lastCollision);
    }

    private User buildGuestUser(GuestCheckoutRequest request, String email) {
        User user = new User();
        user.setUsername(generateGuestUsername(email));
        user.setEmail(email);
        user.setPhone(null);
        user.setPassword(UUID.randomUUID().toString());
        user.setRole("USER");
        user.setStatus("GUEST");
        user.setAddress(request.getShippingAddress());
        user.setCreatedAt(LocalDateTime.now());
        user.setUpdatedAt(LocalDateTime.now());
        return user;
    }

    private Long requireGuestUser(User user) {
        if (!"GUEST".equals(user.getStatus())) {
            throw new IllegalArgumentException("This email is already registered. Please sign in before checkout.");
        }
        return user.getId();
    }

    private void releaseGuestUserCreationLock(String email, ReentrantLock lock) {
        try {
            lock.unlock();
        } finally {
            guestUserCreationLocks.remove(email, lock);
        }
    }

    private String generateGuestUsername(String email) {
        String usernameSeed = GUEST_USERNAME_PREFIX + email.replaceAll("[^a-z0-9]+", "_");
        if (usernameSeed.length() > GUEST_USERNAME_SEED_MAX_LENGTH) {
            usernameSeed = usernameSeed.substring(0, GUEST_USERNAME_SEED_MAX_LENGTH);
        }
        String token = UUID.randomUUID().toString().replace("-", "");
        return usernameSeed + "_" + token;
    }

    private BigDecimal calculateShippingFee(List<CartItem> items) {
        return calculateShippingFee(items, loadProductsForCartItems(items));
    }

    private BigDecimal calculateShippingFee(List<CartItem> items, Map<Long, Product> productById) {
        if (items == null || items.isEmpty()) {
            return BigDecimal.ZERO;
        }
        BigDecimal subtotal = items.stream()
                .map(this::requireLineAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal threshold = ShippingPolicy.threshold(runtimeConfig);
        if (threshold.compareTo(BigDecimal.ZERO) >= 0
                && subtotal.compareTo(threshold) >= 0) {
            return BigDecimal.ZERO;
        }
        boolean allItemsFreeShipping = true;
        for (CartItem item : items) {
            Product product = productById.get(item.getProductId());
            if (product == null) {
                throw new IllegalArgumentException("Product not found: " + item.getProductId());
            }
            BigDecimal lineAmount = requireLineAmount(item);
            boolean freeBySwitch = Boolean.TRUE.equals(product.getFreeShipping());
            boolean freeByThreshold = product.getFreeShippingThreshold() != null
                    && product.getFreeShippingThreshold().compareTo(BigDecimal.ZERO) > 0
                    && lineAmount.compareTo(product.getFreeShippingThreshold()) >= 0;
            if (!freeBySwitch && !freeByThreshold) {
                allItemsFreeShipping = false;
                break;
            }
        }
        return allItemsFreeShipping ? BigDecimal.ZERO : ShippingPolicy.fee(runtimeConfig);
    }

    private BigDecimal requireLineAmount(CartItem item) {
        if (item == null) {
            throw new IllegalStateException("Checkout item is missing");
        }
        if (item.getPrice() == null) {
            throw new IllegalStateException("Item price not resolved: " + item.getId());
        }
        if (item.getQuantity() == null || item.getQuantity() <= 0) {
            throw new IllegalStateException("Item quantity not resolved: " + item.getId());
        }
        return item.getPrice()
                .multiply(BigDecimal.valueOf(item.getQuantity()))
                .setScale(2, RoundingMode.HALF_UP);
    }

    private Map<Long, Product> loadProductsForCartItems(List<CartItem> items) {
        return loadProductsForCartItems(items, false);
    }

    private Map<Long, Product> loadProductsForCartItems(List<CartItem> items, boolean forUpdate) {
        if (items == null || items.isEmpty()) {
            return Map.of();
        }
        List<Long> productIds = items.stream()
                .map(CartItem::getProductId)
                .filter(id -> id != null && id > 0)
                .distinct()
                .sorted()
                .collect(Collectors.toList());
        return (forUpdate
                ? productRepository.findAllByIdForUpdate(productIds)
                : productRepository.findAllById(productIds)).stream()
                .collect(Collectors.toMap(Product::getId, Function.identity()));
    }

    private static class PendingStockLedgerMovement {
        private final Long productId;
        private final int delta;
        private final int stockBefore;
        private final int stockAfter;
        private final String reason;

        private PendingStockLedgerMovement(Long productId, int delta, int stockBefore, int stockAfter, String reason) {
            this.productId = productId;
            this.delta = delta;
            this.stockBefore = stockBefore;
            this.stockAfter = stockAfter;
            this.reason = reason;
        }
    }

    private static class CheckoutItemsSelection {
        private final List<CartItem> items;
        private final Map<Long, Product> productById;
        private final List<PendingStockLedgerMovement> stockLedgerMovements;

        private CheckoutItemsSelection(List<CartItem> items, Map<Long, Product> productById) {
            this(items, productById, List.of());
        }

        private CheckoutItemsSelection(List<CartItem> items,
                                       Map<Long, Product> productById,
                                       List<PendingStockLedgerMovement> stockLedgerMovements) {
            this.items = items == null ? List.of() : items;
            this.productById = productById == null ? Map.of() : productById;
            this.stockLedgerMovements = stockLedgerMovements == null ? List.of() : stockLedgerMovements;
        }

        private List<CartItem> items() {
            return items;
        }

        private Map<Long, Product> productById() {
            return productById;
        }

        private List<PendingStockLedgerMovement> stockLedgerMovements() {
            return stockLedgerMovements;
        }
    }

    private void normalizeCheckoutRequest(CheckoutRequest request) {
        request.setCartItemIds(normalizeCheckoutItemIds(request.getCartItemIds()));
        request.setShippingAddress(normalizeRequiredText(request.getShippingAddress(), "Shipping address", runtimeConfig.getInt("order.shipping-address-max-chars", 500)));
        request.setRecipientName(firstNonBlank(
                normalizeOptionalText(request.getRecipientName(), "Recipient name", runtimeConfig.getInt("order.recipient-name-max-chars", 120)),
                parsedAddressPart(request.getShippingAddress(), 0)));
        String recipientPhone = firstNonBlank(
                normalizeOptionalText(request.getRecipientPhone(), "Recipient phone", runtimeConfig.getInt("order.recipient-phone-max-chars", 60)),
                parsedAddressPart(request.getShippingAddress(), 1));
        request.setRecipientPhone(normalizeOptionalPhone(recipientPhone, "Recipient phone", runtimeConfig.getInt("order.recipient-phone-max-chars", 60)));
        request.setContactEmail(normalizeOptionalEmail(request.getContactEmail(), "Contact email", runtimeConfig.getInt("order.contact-email-max-chars", 160)));
        String normalizedCustomerNote = normalizeOptionalText(request.getCustomerNote(), "Customer note", 500);
        request.setCustomerNote(normalizedCustomerNote.isEmpty() ? null : normalizedCustomerNote);
        String normalizedCouponCode = normalizeOptionalText(request.getCouponCode(), "Coupon code", 64);
        request.setCouponCode(normalizedCouponCode.isEmpty() ? null : normalizedCouponCode.toUpperCase(Locale.ROOT));
        if (request.getUserCouponId() != null && request.getCouponCode() != null) {
            throw new IllegalArgumentException("Provide either userCouponId or couponCode, not both");
        }
        request.setPaymentMethod(normalizeRequiredText(request.getPaymentMethod(), "Payment method", runtimeConfig.getInt("order.payment-method-max-chars", 40)));
        NormalizedTaxInvoice invoice = normalizeAndValidateTaxInvoice(
                request.getInvoiceRequested(),
                request.getTaxRfc(),
                request.getTaxLegalName(),
                request.getTaxCfdiUse(),
                request.getTaxPostalCode(),
                request.getTaxRegime());
        request.setInvoiceRequested(invoice.invoiceRequested);
        request.setTaxRfc(invoice.taxRfc);
        request.setTaxLegalName(invoice.taxLegalName);
        request.setTaxCfdiUse(invoice.taxCfdiUse);
        request.setTaxPostalCode(invoice.taxPostalCode);
        request.setTaxRegime(invoice.taxRegime);
    }

    private void normalizeGuestCheckoutRequest(GuestCheckoutRequest request) {
        request.setGuestEmail(normalizeRequiredEmail(request.getGuestEmail(), "Guest email", 120));
        request.setGuestName(normalizeRequiredText(request.getGuestName(), "Guest name", runtimeConfig.getInt("order.guest-name-max-chars", 80)));
        request.setGuestPhone(normalizeRequiredPhone(request.getGuestPhone(), "Guest phone", runtimeConfig.getInt("order.guest-phone-max-chars", 40)));
        request.setShippingAddress(normalizeRequiredText(request.getShippingAddress(), "Shipping address", runtimeConfig.getInt("order.shipping-address-max-chars", 500)));
        String normalizedCustomerNote = normalizeOptionalText(request.getCustomerNote(), "Customer note", 500);
        request.setCustomerNote(normalizedCustomerNote.isEmpty() ? null : normalizedCustomerNote);
        String normalizedCouponCode = normalizeOptionalText(request.getCouponCode(), "Coupon code", 64);
        request.setCouponCode(normalizedCouponCode.isEmpty() ? null : normalizedCouponCode.toUpperCase(Locale.ROOT));
        request.setPaymentMethod(normalizeRequiredText(request.getPaymentMethod(), "Payment method", runtimeConfig.getInt("order.payment-method-max-chars", 40)));
        request.setItems(normalizeGuestItems(request.getItems()));
        NormalizedTaxInvoice invoice = normalizeAndValidateTaxInvoice(
                request.getInvoiceRequested(),
                request.getTaxRfc(),
                request.getTaxLegalName(),
                request.getTaxCfdiUse(),
                request.getTaxPostalCode(),
                request.getTaxRegime());
        request.setInvoiceRequested(invoice.invoiceRequested);
        request.setTaxRfc(invoice.taxRfc);
        request.setTaxLegalName(invoice.taxLegalName);
        request.setTaxCfdiUse(invoice.taxCfdiUse);
        request.setTaxPostalCode(invoice.taxPostalCode);
        request.setTaxRegime(invoice.taxRegime);
    }

    private NormalizedTaxInvoice normalizeAndValidateTaxInvoice(Boolean invoiceRequested,
                                                                String taxRfc,
                                                                String taxLegalName,
                                                                String taxCfdiUse,
                                                                String taxPostalCode,
                                                                String taxRegime) {
        if (!Boolean.TRUE.equals(invoiceRequested)) {
            return new NormalizedTaxInvoice(false, null, null, null, null, null);
        }
        String rfc = normalizeRequiredText(taxRfc, "Tax RFC", 13).toUpperCase(Locale.ROOT);
        if (!SAT_RFC_PATTERN.matcher(rfc).matches()) {
            throw new IllegalArgumentException("Tax RFC must match valid Mexico SAT format");
        }
        String legalName = normalizeRequiredText(taxLegalName, "Tax legal name", 200);
        String cfdiUse = normalizeRequiredText(taxCfdiUse, "CFDI use", 10).toUpperCase(Locale.ROOT);
        if (!SAT_CFDI_USE_ALLOWLIST.contains(cfdiUse)) {
            throw new IllegalArgumentException("CFDI use is not a valid Mexico SAT code");
        }
        String postalCode = normalizeRequiredText(taxPostalCode, "Tax postal code", 10);
        if (!SAT_POSTAL_CODE_PATTERN.matcher(postalCode).matches()) {
            throw new IllegalArgumentException("Tax postal code must be a 5-digit Mexican postal code");
        }
        String regimeRaw = normalizeOptionalText(taxRegime, "Tax regime", 10);
        String regime = regimeRaw.isEmpty() ? null : regimeRaw;
        if (regime != null && !SAT_REGIME_PATTERN.matcher(regime).matches()) {
            throw new IllegalArgumentException("Tax regime must be a 3-digit SAT code");
        }
        return new NormalizedTaxInvoice(true, rfc, legalName, cfdiUse, postalCode, regime);
    }

    private static final class NormalizedTaxInvoice {
        private final boolean invoiceRequested;
        private final String taxRfc;
        private final String taxLegalName;
        private final String taxCfdiUse;
        private final String taxPostalCode;
        private final String taxRegime;

        private NormalizedTaxInvoice(boolean invoiceRequested,
                                     String taxRfc,
                                     String taxLegalName,
                                     String taxCfdiUse,
                                     String taxPostalCode,
                                     String taxRegime) {
            this.invoiceRequested = invoiceRequested;
            this.taxRfc = taxRfc;
            this.taxLegalName = taxLegalName;
            this.taxCfdiUse = taxCfdiUse;
            this.taxPostalCode = taxPostalCode;
            this.taxRegime = taxRegime;
        }
    }

    private void requirePaymentChannelAvailable(String paymentMethod) {
        if (paymentChannelAvailabilityService != null) {
            paymentChannelAvailabilityService.requireAvailableForCheckout(paymentMethod);
        }
    }

    private List<Long> normalizeCheckoutItemIds(List<Long> cartItemIds) {
        if (cartItemIds == null || cartItemIds.isEmpty()) {
            throw new IllegalArgumentException("No checkout items selected");
        }
        List<Long> positiveIds = cartItemIds.stream()
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toList());
        if (positiveIds.size() != cartItemIds.size()) {
            throw new IllegalArgumentException("Invalid checkout items selected");
        }
        int checkoutLineLimit = Math.max(1, runtimeConfig.getInt("order.max-checkout-lines", 80));
        if (positiveIds.size() > checkoutLineLimit
                || new HashSet<>(positiveIds).size() != positiveIds.size()) {
            throw new IllegalArgumentException("Too many checkout items selected");
        }
        List<Long> normalized = positiveIds.stream()
                .limit(checkoutLineLimit)
                .collect(Collectors.toList());
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException("No checkout items selected");
        }
        return normalized;
    }

    private List<GuestCheckoutItemRequest> normalizeGuestItems(List<GuestCheckoutItemRequest> items) {
        if (items == null || items.isEmpty()) {
            throw new IllegalArgumentException("No checkout items selected");
        }
        if (items.size() > Math.max(1, runtimeConfig.getInt("order.max-checkout-lines", 80))) {
            throw new IllegalArgumentException("Too many checkout items selected");
        }
        List<GuestCheckoutItemRequest> normalized = new ArrayList<>();
        for (GuestCheckoutItemRequest item : items) {
            if (item == null || item.getProductId() == null || item.getProductId() <= 0) {
                throw new IllegalArgumentException("Invalid product");
            }
            item.setQuantity(normalizeQuantity(item.getQuantity()));
            item.setSelectedSpecs(productVariantService.normalizeSpecs(item.getSelectedSpecs()));
            normalized.add(item);
        }
        return normalized;
    }

    private int normalizeQuantity(Integer quantity) {
        int normalized = quantity == null ? 0 : quantity;
        if (normalized <= 0 || normalized > Math.max(1, runtimeConfig.getInt("order.max-quantity-per-line", 99))) {
            throw new IllegalArgumentException("Invalid quantity");
        }
        return normalized;
    }

    private String normalizeRequiredText(String value, String field, int maxLength) {
        String normalized = normalizeText(value);
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException(field + " is required");
        }
        if (normalized.length() > Math.max(1, maxLength)) {
            throw new IllegalArgumentException(field + " is too long");
        }
        return normalized;
    }

    private String normalizeOptionalText(String value, String field, int maxLength) {
        String normalized = normalizeText(value);
        if (normalized.length() > Math.max(1, maxLength)) {
            throw new IllegalArgumentException(field + " is too long");
        }
        return normalized;
    }

    private String normalizeOptionalEmail(String value, String field, int maxLength) {
        String normalized = normalizeOptionalText(value, field, maxLength);
        if (normalized.isEmpty()) {
            return null;
        }
        String email = normalizeEmail(normalized);
        if (email == null) {
            throw new IllegalArgumentException(field + " is invalid");
        }
        return email;
    }

    private String normalizeRequiredEmail(String value, String field, int maxLength) {
        String normalized = normalizeRequiredText(value, field, maxLength);
        String email = normalizeEmail(normalized);
        if (email == null) {
            throw new IllegalArgumentException(field + " is invalid");
        }
        return email;
    }

    private String normalizeOptionalPhone(String value, String field, int maxLength) {
        String normalized = normalizeOptionalText(value, field, maxLength);
        if (normalized.isEmpty()) {
            return null;
        }
        if (!CHECKOUT_PHONE_PATTERN.matcher(normalized).matches()) {
            throw new IllegalArgumentException(field + " is invalid");
        }
        return normalized;
    }

    private String normalizeRequiredPhone(String value, String field, int maxLength) {
        String normalized = normalizeRequiredText(value, field, maxLength);
        if (!CHECKOUT_PHONE_PATTERN.matcher(normalized).matches()) {
            throw new IllegalArgumentException(field + " is invalid");
        }
        return normalized;
    }

    private String parsedAddressPart(String shippingAddress, int index) {
        String[] parts = normalizeText(shippingAddress).split("\\s*/\\s*", 3);
        if (parts.length <= index) {
            return "";
        }
        return normalizeText(parts[index]);
    }

    private String normalizeText(String value) {
        return String.valueOf(value == null ? "" : value)
                .replaceAll("[\\p{Cntrl}&&[^\r\n\t]]", " ")
                .trim()
                .replaceAll("\\s+", " ");
    }

    /**
     * 获取所有订单
     */
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Order> getAllOrders() {
        int legacyListLimit = Math.max(1, Math.min(runtimeConfig.getInt("admin.orders.legacy-list-max-rows", 100), HARD_LEGACY_ADMIN_ORDER_LIST_LIMIT));
        return orderRepository.searchAdminOrders(null, null, null, 0, legacyListLimit).stream()
                .map(this::enrichReturnInfo)
                .collect(Collectors.toList());
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public LocalDateTime currentDatabaseTime() {
        LocalDateTime now = orderRepository.currentDatabaseTime();
        return now != null ? now : LocalDateTime.now();
    }

    public List<String> dashboardRevenueStatuses() {
        return DASHBOARD_REVENUE_STATUSES;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> getDashboardOrderStats(LocalDateTime now, int trendDays, int recentLimit) {
        int safeTrendDays = Math.max(1, Math.min(trendDays <= 0 ? 7 : trendDays, 31));
        int safeRecentLimit = Math.max(1, Math.min(recentLimit <= 0 ? 5 : recentLimit, 20));
        long cacheTtlMs = dashboardOrderStatsCacheMs();
        boolean cacheable = now == null && cacheTtlMs > 0;
        long currentMillis = System.currentTimeMillis();
        String cacheKey = safeTrendDays + ":" + safeRecentLimit;
        if (cacheable) {
            DashboardOrderStatsCacheEntry cached = dashboardOrderStatsCache.get(cacheKey);
            if (isDashboardOrderStatsCacheHit(cached, LocalDate.now(), safeTrendDays, safeRecentLimit, currentMillis, cacheTtlMs)) {
                return copyDashboardStats(cached.stats);
            }
        }

        LocalDateTime basis = now != null ? now : currentDatabaseTime();
        Map<String, Object> row = orderRepository.dashboardOrderStats(basis);
        long totalOrders = mapLong(row, "totalOrders");
        long paidOrders = mapLong(row, "paidOrders");
        long refundedOrders = mapLong(row, "refundedOrders");
        BigDecimal netRevenue = mapBigDecimal(row, "netRevenue");
        BigDecimal refundedAmount = mapBigDecimal(row, "refundedAmount");
        BigDecimal grossPaidRevenue = netRevenue.add(refundedAmount);

        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("totalOrders", totalOrders);
        stats.put("totalRevenue", grossPaidRevenue);
        stats.put("grossPaidRevenue", grossPaidRevenue);
        stats.put("refundedOrders", refundedOrders);
        stats.put("refundedAmount", refundedAmount);
        stats.put("netRevenue", netRevenue);
        stats.put("grossOrderAmount", mapBigDecimal(row, "grossOrderAmount"));
        stats.put("paidOrders", paidOrders);
        stats.put("cancelledOrders", mapLong(row, "cancelledOrders"));
        stats.put("pendingPaymentOrders", mapLong(row, "pendingPaymentOrders"));
        stats.put("pendingShipmentOrders", mapLong(row, "pendingShipmentOrders"));
        stats.put("shippedOrders", mapLong(row, "shippedOrders"));
        stats.put("refundingPayments", mapLong(row, "refundingPayments"));
        stats.put("ordersWithTracking", mapLong(row, "ordersWithTracking"));
        stats.put("ordersWithoutTracking", mapLong(row, "ordersWithoutTracking"));
        stats.put("completedOrders", mapLong(row, "completedOrders"));
        stats.put("averageOrderValue", paidOrders == 0
                ? BigDecimal.ZERO
                : netRevenue.divide(BigDecimal.valueOf(paidOrders), 2, RoundingMode.HALF_UP));
        stats.put("conversionRate", totalOrders == 0
                ? BigDecimal.ZERO
                : BigDecimal.valueOf(paidOrders * 100L).divide(BigDecimal.valueOf(totalOrders), 2, RoundingMode.HALF_UP));
        stats.put("refundRate", grossPaidRevenue.compareTo(BigDecimal.ZERO) == 0
                ? BigDecimal.ZERO
                : refundedAmount.multiply(BigDecimal.valueOf(100L)).divide(grossPaidRevenue, 2, RoundingMode.HALF_UP));

        Map<String, Object> slaRisks = new LinkedHashMap<>();
        slaRisks.put("stalePendingPayment", mapLong(row, "stalePendingPayment"));
        slaRisks.put("delayedShipment", mapLong(row, "delayedShipment"));
        slaRisks.put("returnAwaitingShipment", mapLong(row, "returnAwaitingShipment"));
        slaRisks.put("refundDue", mapLong(row, "refundDue"));
        stats.put("operationsSlaRisks", slaRisks);
        stats.put("operationsSlaRiskTotal", slaRisks.values().stream()
                .filter(Number.class::isInstance)
                .map(Number.class::cast)
                .mapToLong(Number::longValue)
                .sum());
        stats.put("orderStatusBreakdown", getStatusBreakdown());
        stats.put("recentOrders", findRecentAdminOrders(safeRecentLimit));
        stats.put("salesTrend", dashboardSalesTrend(basis.toLocalDate(), safeTrendDays));
        stats.put("paymentMethodBreakdown", dashboardPaymentMethodBreakdown());
        if (cacheable) {
            if (dashboardOrderStatsCache.size() > 64) {
                dashboardOrderStatsCache.clear();
            }
            dashboardOrderStatsCache.put(cacheKey, new DashboardOrderStatsCacheEntry(
                    basis.toLocalDate(),
                    safeTrendDays,
                    safeRecentLimit,
                    currentMillis,
                    copyDashboardStats(stats)));
        }
        return stats;
    }

    private boolean isDashboardOrderStatsCacheHit(DashboardOrderStatsCacheEntry cached,
                                                  LocalDate today,
                                                  int trendDays,
                                                  int recentLimit,
                                                  long currentMillis,
                                                  long cacheTtlMs) {
        return cached != null
                && cached.trendStartDay.equals(today.minusDays(trendDays - 1L))
                && cached.trendDays == trendDays
                && cached.recentLimit == recentLimit
                && currentMillis - cached.cachedAtMillis <= cacheTtlMs;
    }

    private long dashboardOrderStatsCacheMs() {
        long configured = runtimeConfig == null
                ? DEFAULT_DASHBOARD_ORDER_STATS_CACHE_MS
                : runtimeConfig.getLong("order.dashboard-stats-cache-ms", DEFAULT_DASHBOARD_ORDER_STATS_CACHE_MS);
        return Math.max(0L, Math.min(configured, HARD_DASHBOARD_ORDER_STATS_CACHE_MS));
    }

    private Map<String, Object> copyDashboardStats(Map<String, Object> stats) {
        Map<String, Object> copy = new LinkedHashMap<>();
        if (stats == null) {
            return copy;
        }
        stats.forEach((key, value) -> copy.put(key, copyDashboardValue(value)));
        return copy;
    }

    private Object copyDashboardValue(Object value) {
        if (value instanceof Map<?, ?>) {
            Map<?, ?> source = (Map<?, ?>) value;
            Map<Object, Object> copy = new LinkedHashMap<>();
            source.forEach((key, nestedValue) -> copy.put(key, copyDashboardValue(nestedValue)));
            return copy;
        }
        if (value instanceof List<?>) {
            return new ArrayList<>((List<?>) value);
        }
        return value;
    }

    private List<Order> findRecentAdminOrders(int limit) {
        int safeLimit = Math.max(1, Math.min(limit <= 0 ? 5 : limit, 20));
        return orderRepository.findRecentAdminOrders(safeLimit).stream()
                .map(this::enrichReturnInfo)
                .collect(Collectors.toList());
    }

    private List<Map<String, Object>> dashboardSalesTrend(LocalDate today, int days) {
        int safeDays = Math.max(1, Math.min(days <= 0 ? 7 : days, 31));
        LocalDate end = today != null ? today : LocalDate.now();
        LocalDate start = end.minusDays(safeDays - 1L);
        LocalDateTime startInclusive = start.atStartOfDay();
        LocalDateTime endExclusive = end.plusDays(1L).atStartOfDay();
        Map<String, Map<String, Object>> rowsByDate = new LinkedHashMap<>();
        for (Map<String, Object> row : orderRepository.dashboardSalesTrend(startInclusive, endExclusive)) {
            String date = mapDateString(mapValue(row, "trendDate"));
            if (date != null) {
                rowsByDate.put(date, row);
            }
        }
        List<Map<String, Object>> trend = new ArrayList<>();
        for (int offset = 0; offset < safeDays; offset++) {
            String date = start.plusDays(offset).toString();
            Map<String, Object> row = rowsByDate.get(date);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("date", date);
            item.put("orders", mapLong(row, "orderCount"));
            item.put("revenue", mapBigDecimal(row, "revenue"));
            trend.add(item);
        }
        return trend;
    }

    private Map<String, Long> dashboardPaymentMethodBreakdown() {
        Map<String, Long> breakdown = new LinkedHashMap<>();
        for (Map<String, Object> row : orderRepository.dashboardPaymentMethodBreakdown()) {
            Object paymentMethod = mapValue(row, "paymentMethod");
            if (paymentMethod != null) {
                breakdown.put(String.valueOf(paymentMethod), mapLong(row, "orderCount"));
            }
        }
        return breakdown;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Order> searchAdminOrders(String status, String search, String quick, int page, int size) {
        int safeSize = Math.max(1, Math.min(size, 5000));
        int safePage = Math.max(1, page);
        long offsetLong = (long) (safePage - 1) * safeSize;
        int offset = offsetLong > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) offsetLong;
        return orderRepository.searchAdminOrders(blankToNull(status), searchLikeTerm(search), blankToNull(quick), offset, safeSize)
                .stream()
                .map(this::enrichReturnInfo)
                .collect(Collectors.toList());
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Order> searchAdminOrders(String status,
                                         String search,
                                         String quick,
                                         Boolean invoiceRequested,
                                         int page,
                                         int size) {
        if (invoiceRequested == null) {
            return searchAdminOrders(status, search, quick, page, size);
        }
        int safeSize = Math.max(1, Math.min(size, 5000));
        int safePage = Math.max(1, page);
        long offsetLong = (long) (safePage - 1) * safeSize;
        int offset = offsetLong > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) offsetLong;
        return orderRepository.searchAdminOrdersWithInvoiceFilter(
                        blankToNull(status), searchLikeTerm(search), blankToNull(quick), invoiceRequested, offset, safeSize)
                .stream()
                .map(this::enrichReturnInfo)
                .collect(Collectors.toList());
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Order> searchAdminOrders(String status,
                                         String search,
                                         String quick,
                                         Boolean invoiceRequested,
                                         Long userId,
                                         int page,
                                         int size) {
        if (userId == null) {
            return searchAdminOrders(status, search, quick, invoiceRequested, page, size);
        }
        int safeSize = Math.max(1, Math.min(size, 5000));
        int safePage = Math.max(1, page);
        long offsetLong = (long) (safePage - 1) * safeSize;
        int offset = offsetLong > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) offsetLong;
        return orderRepository.searchAdminOrdersWithFilters(
                        blankToNull(status), searchLikeTerm(search), blankToNull(quick), invoiceRequested, userId, offset, safeSize)
                .stream()
                .map(this::enrichReturnInfo)
                .collect(Collectors.toList());
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public int countAdminOrders(String status, String search, String quick) {
        return orderRepository.countAdminOrders(blankToNull(status), searchLikeTerm(search), blankToNull(quick));
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public int countAdminOrders(String status, String search, String quick, Boolean invoiceRequested) {
        if (invoiceRequested == null) {
            return countAdminOrders(status, search, quick);
        }
        return orderRepository.countAdminOrdersWithInvoiceFilter(
                blankToNull(status), searchLikeTerm(search), blankToNull(quick), invoiceRequested);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public int countAdminOrders(String status,
                                String search,
                                String quick,
                                Boolean invoiceRequested,
                                Long userId) {
        if (userId == null) {
            return countAdminOrders(status, search, quick, invoiceRequested);
        }
        return orderRepository.countAdminOrdersWithFilters(
                blankToNull(status), searchLikeTerm(search), blankToNull(quick), invoiceRequested, userId);
    }

    public static List<String> adminOrderCsvHeaders() {
        return List.of(
                "id", "orderNo", "userId", "customerDisplayName", "customerEmail", "customerPhone", "customerType",
                "originalAmount", "discountAmount", "shippingFee", "totalAmount", "refundedAmount", "couponName",
                "status", "recipientName", "recipientPhone", "contactEmail", "shippingAddress", "paymentMethod",
                "trackingCarrierCode", "trackingNumber", "returnTrackingNumber", "returnReason",
                "invoiceRequested", "taxRfc", "taxLegalName", "taxCfdiUse", "taxPostalCode", "taxRegime",
                "refundedAt", "createdAt", "updatedAt", "items"
        );
    }

    public static List<Object> adminOrderCsvRow(Order order, List<OrderItem> items) {
        List<OrderItem> safeItems = items == null ? List.of() : items;
        String itemSummary = safeItems.stream()
                .map(item -> item.getProductName() + " x " + item.getQuantity() + " @ " + item.getPrice())
                .collect(Collectors.joining("; "));
        return Arrays.asList(
                order.getId(),
                order.getOrderNo(),
                order.getUserId(),
                order.getCustomerDisplayName(),
                order.getCustomerEmail(),
                order.getCustomerPhone(),
                order.getCustomerType(),
                order.getOriginalAmount(),
                order.getDiscountAmount(),
                order.getShippingFee(),
                order.getTotalAmount(),
                order.getRefundedAmount(),
                order.getCouponName(),
                order.getStatus(),
                order.getRecipientName(),
                order.getRecipientPhone(),
                order.getContactEmail(),
                order.getShippingAddress(),
                order.getPaymentMethod(),
                order.getTrackingCarrierCode(),
                order.getTrackingNumber(),
                order.getReturnTrackingNumber(),
                order.getReturnReason(),
                Boolean.TRUE.equals(order.getInvoiceRequested()),
                order.getTaxRfc(),
                order.getTaxLegalName(),
                order.getTaxCfdiUse(),
                order.getTaxPostalCode(),
                order.getTaxRegime(),
                order.getRefundedAt(),
                order.getCreatedAt(),
                order.getUpdatedAt(),
                itemSummary
        );
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public void exportAdminOrdersCsv(Writer writer,
                                     String status,
                                     String search,
                                     String quick,
                                     int maxRows,
                                     int batchSize) throws IOException {
        exportAdminOrdersCsv(writer, status, search, quick, maxRows, batchSize, null, null);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public void exportAdminOrdersCsv(Writer writer,
                                     String status,
                                     String search,
                                     String quick,
                                     int maxRows,
                                     int batchSize,
                                     Boolean invoiceRequested) throws IOException {
        exportAdminOrdersCsv(writer, status, search, quick, maxRows, batchSize, invoiceRequested, null);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public void exportAdminOrdersCsv(Writer writer,
                                     String status,
                                     String search,
                                     String quick,
                                     int maxRows,
                                     int batchSize,
                                     Boolean invoiceRequested,
                                     Long userId) throws IOException {
        if (writer == null) {
            throw new IllegalArgumentException("CSV writer is required");
        }
        int safeBatchSize = Math.max(1, Math.min(batchSize, 5000));
        int remaining = Math.max(0, maxRows);
        writer.write('\uFEFF');
        writer.write(CsvUtils.row(adminOrderCsvHeaders()));
        writer.write("\r\n");

        for (int page = 1; remaining > 0; page++) {
            List<Order> orders;
            if (userId != null) {
                orders = searchAdminOrders(status, search, quick, invoiceRequested, userId, page, safeBatchSize);
            } else if (invoiceRequested != null) {
                orders = searchAdminOrders(status, search, quick, invoiceRequested, page, safeBatchSize);
            } else {
                orders = searchAdminOrders(status, search, quick, page, safeBatchSize);
            }
            if (orders == null || orders.isEmpty()) {
                break;
            }
            boolean shortBatch = orders.size() < safeBatchSize;
            if (orders.size() > remaining) {
                orders = orders.subList(0, remaining);
            }
            List<Long> orderIds = orders.stream()
                    .map(Order::getId)
                    .filter(Objects::nonNull)
                    .collect(Collectors.toList());
            Map<Long, List<OrderItem>> itemsByOrderId = new LinkedHashMap<>();
            if (!orderIds.isEmpty() && orderItemRepository != null) {
                List<OrderItem> batchItems = orderItemRepository.findByOrderIds(orderIds);
                if (batchItems != null) {
                    for (OrderItem item : batchItems) {
                        if (item != null && item.getOrderId() != null) {
                            itemsByOrderId.computeIfAbsent(item.getOrderId(), ignored -> new ArrayList<>()).add(item);
                        }
                    }
                }
            }
            for (Order order : orders) {
                writer.write(CsvUtils.row(adminOrderCsvRow(order, itemsByOrderId.getOrDefault(order.getId(), List.of()))));
                writer.write("\r\n");
                remaining--;
            }
            writer.flush();
            if (shortBatch) {
                break;
            }
        }
        writer.flush();
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Long> countAdminOrderSummary(String search) {
        String searchTerm = searchLikeTerm(search);
        if (searchTerm != null) {
            return loadAdminOrderSummary(searchTerm);
        }

        long cacheTtlMs = adminOrderSummaryCacheMs();
        long currentMillis = System.currentTimeMillis();
        if (cacheTtlMs > 0) {
            AdminOrderSummaryCacheEntry cached = adminOrderSummaryCache;
            if (cached != null && currentMillis - cached.cachedAtMillis <= cacheTtlMs) {
                return new LinkedHashMap<>(cached.summary);
            }
        }

        Map<String, Long> summary = loadAdminOrderSummary(null);
        if (cacheTtlMs > 0) {
            adminOrderSummaryCache = new AdminOrderSummaryCacheEntry(
                    currentMillis,
                    new LinkedHashMap<>(summary));
        }
        return summary;
    }

    private Map<String, Long> loadAdminOrderSummary(String searchTerm) {
        Map<String, Object> row = orderRepository.countAdminOrderSummary(searchTerm);
        Map<String, Long> summary = new LinkedHashMap<>();
        for (String key : ADMIN_ORDER_SUMMARY_KEYS) {
            summary.put(key, mapLong(row, key));
        }
        return summary;
    }

    private long adminOrderSummaryCacheMs() {
        long configured = runtimeConfig == null
                ? DEFAULT_ADMIN_ORDER_SUMMARY_CACHE_MS
                : runtimeConfig.getLong("order.admin-summary-cache-ms", DEFAULT_ADMIN_ORDER_SUMMARY_CACHE_MS);
        return Math.max(0L, Math.min(configured, HARD_ADMIN_ORDER_SUMMARY_CACHE_MS));
    }

    void invalidateOrderReadCaches() {
        dashboardOrderStatsCache.clear();
        adminOrderSummaryCache = null;
    }

    private long mapLong(Map<String, Object> row, String key) {
        Object value = mapValue(row, key);
        if (value instanceof Number) {
            return ((Number) value).longValue();
        }
        if (value == null) {
            return 0L;
        }
        try {
            return Long.parseLong(String.valueOf(value));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private BigDecimal mapBigDecimal(Map<String, Object> row, String key) {
        Object value = mapValue(row, key);
        if (value instanceof BigDecimal) {
            return (BigDecimal) value;
        }
        if (value instanceof Number || value instanceof CharSequence) {
            try {
                return new BigDecimal(String.valueOf(value));
            } catch (NumberFormatException e) {
                return BigDecimal.ZERO;
            }
        }
        return BigDecimal.ZERO;
    }

    private Object mapValue(Map<String, Object> row, String key) {
        if (row == null || key == null) {
            return null;
        }
        Object value = row.get(key);
        if (value == null) {
            value = row.get(key.toLowerCase(Locale.ROOT));
        }
        if (value == null) {
            value = row.get(key.toUpperCase(Locale.ROOT));
        }
        return value;
    }

    private String mapDateString(Object value) {
        if (value instanceof LocalDate) {
            return value.toString();
        }
        if (value instanceof java.sql.Date) {
            return ((java.sql.Date) value).toLocalDate().toString();
        }
        if (value == null) {
            return null;
        }
        String text = String.valueOf(value);
        return text.length() >= 10 ? text.substring(0, 10) : text;
    }

    private String blankToNull(String value) {
        String normalized = normalizeText(value);
        return normalized.isEmpty() ? null : normalized;
    }

    private String searchLikeTerm(String value) {
        String normalized = blankToNull(value);
        if (normalized == null) {
            return null;
        }
        return escapeLikeLiteral(normalized);
    }

    private String escapeLikeLiteral(String value) {
        StringBuilder escaped = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (ch == '!' || ch == '%' || ch == '_' || ch == '\\') {
                escaped.append('!');
            }
            escaped.append(ch);
        }
        return escaped.toString();
    }

    private String emailLikeTerm(String email) {
        String normalized = normalizeEmail(email);
        return normalized == null ? null : escapeLikeLiteral(normalized);
    }

    /**
     * 根据ID获取订单
     */
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Order getOrderById(Long id) {
        return enrichReturnInfo(orderRepository.findById(id));
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Order getOrderByOrderNoForUser(Long userId, String orderNo) {
        if (userId == null || userId <= 0 || orderNo == null || orderNo.trim().isEmpty()) {
            return null;
        }
        Order order = orderRepository.findByOrderNo(orderNo.trim());
        if (order == null || !userId.equals(order.getUserId())) {
            return null;
        }
        return enrichReturnInfo(order);
    }

    /** Reads and locks an order row for state changes inside the caller's transaction. */
    public Order getOrderByIdForUpdate(Long id) {
        return enrichReturnInfo(orderRepository.findByIdForUpdate(id));
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Order getTrackableOrderForInternalUse(String orderNo, String email) {
        return enrichReturnInfo(findTrackableOrder(orderNo, email));
    }

    /** Resolves a guest order after a signed guest token has already authenticated it. */
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Order getTrackableGuestOrderByOrderNo(String orderNo) {
        if (orderNo == null || orderNo.trim().isEmpty()) {
            throw new IllegalArgumentException("Order number is required");
        }
        return enrichReturnInfo(orderRepository.findByOrderNo(orderNo.trim()));
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public OrderTrackResponse trackOrder(String orderNo, String email) {
        Order order = enrichReturnInfo(findTrackableOrder(orderNo, email));
        if (!isGuestOrder(order)) {
            return new OrderTrackResponse(
                    OrderCustomerResponse.from(buildRestrictedAccountOrderTrackingSummary(order)),
                    Collections.emptyList(),
                    true,
                    "ACCOUNT_LOGIN_REQUIRED");
        }
        return new OrderTrackResponse(
                OrderCustomerResponse.from(order),
                orderItemRepository.findByOrderId(order.getId()).stream()
                        .map(OrderItemCustomerResponse::from)
                        .collect(Collectors.toList()),
                false,
                null);
    }

    private Order findTrackableOrder(String orderNo, String email) {
        if (orderNo == null || orderNo.trim().isEmpty()) {
            throw new IllegalArgumentException("Order number is required");
        }
        if (email == null || email.trim().isEmpty()) {
            throw new IllegalArgumentException("Email is required");
        }
        Order order = orderRepository.findByOrderNoAndEmail(
                orderNo.trim(),
                email.trim().toLowerCase(),
                emailLikeTerm(email));
        if (order == null) {
            throw new IllegalArgumentException("Order not found");
        }
        return order;
    }

    private Order buildRestrictedAccountOrderTrackingSummary(Order order) {
        Order summary = new Order();
        summary.setOrderNo(order.getOrderNo());
        summary.setGuestOrder(false);
        return summary;
    }

    public boolean orderEmailMatches(Order order, String email) {
        if (order == null || order.getId() == null || order.getOrderNo() == null
                || email == null || email.trim().isEmpty()) {
            return false;
        }
        Order matched = orderRepository.findByOrderNoAndEmail(
                order.getOrderNo(),
                email.trim().toLowerCase(),
                emailLikeTerm(email));
        return matched != null && order.getId().equals(matched.getId());
    }

    public boolean guestOrderAccessMatches(Order order, String email, String orderNo) {
        if (order == null || !orderNoMatches(order, orderNo) || !isGuestOrder(order)) {
            return false;
        }
        return guestOrderEmailMatches(order, email);
    }

    public boolean isGuestOrder(Order order) {
        if (order == null) {
            return false;
        }
        if (Boolean.TRUE.equals(order.getGuestOrder())) {
            return true;
        }
        String customerType = trimToNull(order.getCustomerType());
        if ("GUEST".equalsIgnoreCase(customerType)) {
            return true;
        }
        if ("REGISTERED".equalsIgnoreCase(customerType)) {
            return false;
        }
        Boolean registeredOwner = isRegisteredUserOwner(order.getUserId());
        if (Boolean.TRUE.equals(registeredOwner)) {
            return false;
        }
        if (Boolean.FALSE.equals(registeredOwner)) {
            return true;
        }
        return isLegacyGuestShippingAddress(order.getShippingAddress());
    }

    private Boolean isRegisteredUserOwner(Long userId) {
        if (userId == null || userRepository == null) {
            return null;
        }
        try {
            return userRepository.findById(userId)
                    .map(User::getStatus)
                    .map(this::trimToNull)
                    .map(status -> !"GUEST".equalsIgnoreCase(status))
                    .orElse(null);
        } catch (RuntimeException e) {
            log.warn("Customer lookup failed while resolving guest order ownership: userId={}", userId, e);
            return null;
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public ClaimableGuestOrdersResponse getClaimableGuestOrders(Long userId) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        String normalizedEmail = resolveActiveRegisteredUserEmail(userId);
        if (normalizedEmail == null || orderRepository == null) {
            return ClaimableGuestOrdersResponse.empty();
        }
        List<Order> claimable = orderRepository.findClaimableGuestOrdersByEmail(
                normalizedEmail,
                emailLikeTerm(normalizedEmail),
                null,
                CLAIMABLE_GUEST_ORDERS_LIMIT);
        if (claimable == null || claimable.isEmpty()) {
            return ClaimableGuestOrdersResponse.empty();
        }
        Map<Long, Integer> itemCountsByOrderId = loadOrderItemCounts(claimable);
        BigDecimal tierMultiplier = resolveCurrentLoyaltyMultiplier(userId);

        BigDecimal totalEligibleSpend = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        int estimatedLoyaltyPoints = 0;
        List<ClaimableGuestOrdersResponse.ClaimableOrderItem> items = new ArrayList<>(claimable.size());
        for (Order order : claimable) {
            if (order == null || order.getId() == null) {
                continue;
            }
            BigDecimal totalAmount = normalizeMoney(order.getTotalAmount());
            BigDecimal refundedAmount = normalizeMoney(order.getRefundedAmount());
            BigDecimal qualifyingSpend = totalAmount.subtract(refundedAmount)
                    .max(BigDecimal.ZERO)
                    .setScale(2, RoundingMode.HALF_UP);
            boolean eligibleForLoyalty = isLoyaltyEligibleClaimStatus(order.getStatus())
                    && qualifyingSpend.compareTo(BigDecimal.ZERO) > 0;
            int estimatedPoints = eligibleForLoyalty
                    ? qualifyingSpend.multiply(tierMultiplier).setScale(0, RoundingMode.FLOOR).intValue()
                    : 0;
            if (eligibleForLoyalty) {
                totalEligibleSpend = totalEligibleSpend.add(qualifyingSpend).setScale(2, RoundingMode.HALF_UP);
                estimatedLoyaltyPoints += estimatedPoints;
            }
            items.add(new ClaimableGuestOrdersResponse.ClaimableOrderItem(
                    order.getId(),
                    order.getOrderNo(),
                    order.getStatus(),
                    totalAmount,
                    refundedAmount,
                    order.getCreatedAt(),
                    itemCountsByOrderId.getOrDefault(order.getId(), 0),
                    eligibleForLoyalty,
                    estimatedPoints
            ));
        }
        return new ClaimableGuestOrdersResponse(items.size(), totalEligibleSpend, estimatedLoyaltyPoints, items);
    }

    @Override
    public GuestOrderClaimResponse claimGuestOrders(Long userId, String orderNo, boolean claimAll) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        String trimmedOrderNo = trimToNull(orderNo);
        if (!claimAll && trimmedOrderNo == null) {
            throw new IllegalArgumentException("Either orderNo or claimAll=true is required");
        }
        String normalizedEmail = resolveActiveRegisteredUserEmail(userId);
        if (normalizedEmail == null) {
            throw new IllegalStateException("An active account with a verified email is required to claim guest orders");
        }

        List<Order> claimedOrders = executeInNewTransaction(() ->
                claimGuestOrdersInTx(userId, normalizedEmail, claimAll ? null : trimmedOrderNo, claimAll));

        int totalPointsAwarded = 0;
        List<String> claimedOrderNos = new ArrayList<>(claimedOrders.size());
        for (Order claimed : claimedOrders) {
            if (claimed.getOrderNo() != null) {
                claimedOrderNos.add(claimed.getOrderNo());
            }
            if (loyaltyService != null && isLoyaltyEligibleClaimStatus(claimed.getStatus())) {
                try {
                    totalPointsAwarded += Math.max(0, loyaltyService.awardPointsForCompletedOrder(claimed));
                } catch (RuntimeException ex) {
                    log.warn("Retroactive loyalty award failed for claimed guest order {}: {}",
                            safeOrderNo(claimed), ex.getMessage(), ex);
                }
            }
        }

        int newPointsBalance = 0;
        String tier = LoyaltyService.Tier.BRONZE.name();
        if (loyaltyService != null) {
            try {
                LoyaltySummaryResponse summary = loyaltyService.getMyLoyaltySummary(userId);
                if (summary != null) {
                    newPointsBalance = Math.max(0, summary.getPointsBalance());
                    if (trimToNull(summary.getTier()) != null) {
                        tier = summary.getTier();
                    }
                }
            } catch (RuntimeException ex) {
                log.warn("Failed to load loyalty summary after guest order claim for userId={}: {}",
                        userId, ex.getMessage(), ex);
            }
        }

        return new GuestOrderClaimResponse(
                claimedOrders.size(),
                claimedOrderNos,
                totalPointsAwarded,
                newPointsBalance,
                tier
        );
    }

    private List<Order> claimGuestOrdersInTx(Long userId, String normalizedEmail, String orderNo, boolean claimAll) {
        List<Order> candidates = orderRepository.findClaimableGuestOrdersByEmail(
                normalizedEmail,
                emailLikeTerm(normalizedEmail),
                orderNo,
                claimAll ? CLAIMABLE_GUEST_ORDERS_LIMIT : 1);
        if (candidates == null || candidates.isEmpty()) {
            if (!claimAll) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Claimable guest order not found");
            }
            return List.of();
        }
        List<Order> claimed = new ArrayList<>(candidates.size());
        for (Order candidate : candidates) {
            if (candidate == null || candidate.getId() == null) {
                continue;
            }
            Order locked = findOrderForUpdate(candidate.getId());
            if (locked == null || "CANCELLED".equalsIgnoreCase(locked.getStatus())) {
                continue;
            }
            if (!isGuestOrder(locked) || !guestOrderMatchesClaimEmail(locked, normalizedEmail)) {
                continue;
            }
            String normalizedAddress = stripLegacyGuestAddressPrefix(locked.getShippingAddress());
            int updated = orderRepository.claimGuestOrderToUser(locked.getId(), userId, normalizedAddress);
            if (updated > 0) {
                locked.setUserId(userId);
                locked.setGuestOrder(false);
                locked.setCustomerType("REGISTERED");
                locked.setShippingAddress(normalizedAddress);
                claimed.add(locked);
            }
        }
        if (claimed.isEmpty() && !claimAll) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Claimable guest order not found");
        }
        if (!claimed.isEmpty()) {
            invalidateOrderReadCaches();
        }
        return claimed;
    }

    private String resolveActiveRegisteredUserEmail(Long userId) {
        if (userId == null || userId <= 0 || userRepository == null) {
            return null;
        }
        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            return null;
        }
        User user = userOpt.get();
        String status = trimToNull(user.getStatus());
        if (!"ACTIVE".equalsIgnoreCase(status)) {
            return null;
        }
        return normalizeEmail(user.getEmail());
    }

    private Map<Long, Integer> loadOrderItemCounts(List<Order> orders) {
        if (orderItemRepository == null || orders == null || orders.isEmpty()) {
            return Collections.emptyMap();
        }
        List<Long> orderIds = orders.stream()
                .filter(Objects::nonNull)
                .map(Order::getId)
                .filter(Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        if (orderIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<OrderItem> allItems = orderItemRepository.findByOrderIds(orderIds);
        if (allItems == null || allItems.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, Integer> counts = new LinkedHashMap<>();
        for (OrderItem item : allItems) {
            if (item == null || item.getOrderId() == null) {
                continue;
            }
            int qty = item.getQuantity() == null ? 0 : Math.max(0, item.getQuantity());
            counts.merge(item.getOrderId(), qty, Integer::sum);
        }
        return counts;
    }

    private BigDecimal resolveCurrentLoyaltyMultiplier(Long userId) {
        if (loyaltyService == null || userId == null || userId <= 0) {
            return BigDecimal.ONE;
        }
        try {
            LoyaltySummaryResponse summary = loyaltyService.getMyLoyaltySummary(userId);
            if (summary != null && summary.getTierMultiplier() != null
                    && summary.getTierMultiplier().compareTo(BigDecimal.ZERO) > 0) {
                return summary.getTierMultiplier();
            }
        } catch (RuntimeException ex) {
            log.warn("Failed to resolve loyalty tier multiplier for userId={}: {}", userId, ex.getMessage());
        }
        return BigDecimal.ONE;
    }

    private boolean isLoyaltyEligibleClaimStatus(String status) {
        return "COMPLETED".equalsIgnoreCase(status) || "DELIVERED".equalsIgnoreCase(status);
    }

    private boolean guestOrderMatchesClaimEmail(Order order, String normalizedEmail) {
        if (order == null || normalizedEmail == null) {
            return false;
        }
        if (guestOrderEmailMatches(order, normalizedEmail)) {
            return true;
        }
        String customerEmail = normalizeEmail(order.getCustomerEmail());
        return customerEmail != null && customerEmail.equals(normalizedEmail)
                && ("GUEST".equalsIgnoreCase(trimToNull(order.getCustomerType())) || isGuestUser(order.getUserId()));
    }

    private String stripLegacyGuestAddressPrefix(String shippingAddress) {
        if (!isLegacyGuestShippingAddress(shippingAddress)) {
            return shippingAddress;
        }
        String stripped = shippingAddress.substring(GUEST_ADDRESS_PREFIX.length()).trim();
        return stripped.isEmpty() ? "" : stripped;
    }

    public boolean guestOrderEmailMatches(Order order, String email) {
        String guestEmail = order == null ? null : firstNonBlank(
                normalizeEmail(order.getContactEmail()),
                extractGuestEmail(order.getShippingAddress()));
        String normalizedEmail = normalizeEmail(email);
        return guestEmail != null && guestEmail.equals(normalizedEmail);
    }

    public String guestOrderEmailFingerprintValue(Order order) {
        if (order == null) {
            return null;
        }
        return firstNonBlank(
                normalizeEmail(order.getContactEmail()),
                extractGuestEmail(order.getShippingAddress()));
    }

    /**
     * 更新订单信息
     */
    @Transactional(rollbackFor = Exception.class)
    public boolean updateOrder(Order order) {
        boolean updated = orderRepository.update(order) > 0;
        if (updated) {
            invalidateOrderReadCaches();
        }
        return updated;
    }

    /**
     * 删除订单
     */
    @Transactional(rollbackFor = Exception.class)
    public boolean deleteOrder(Long id) {
        if (id == null || id <= 0) {
            throw new IllegalArgumentException("Order id is required");
        }
        Order order = orderRepository.findById(id);
        if (order == null) {
            return false;
        }
        requireDeletableOrder(order);
        boolean deleted = orderRepository.deleteById(id) > 0;
        if (deleted) {
            invalidateOrderReadCaches();
        }
        return deleted;
    }

    private void requireDeletableOrder(Order order) {
        String status = order == null ? null : trimToNull(order.getStatus());
        if (!"CANCELLED".equals(status)) {
            throw new IllegalStateException("Only cancelled orders can be deleted");
        }
    }

    /**
     * 根据用户ID获取订单列表
     */
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Order> getOrdersByUserId(Long userId) {
        return getOrdersByUserId(userId, 0, DEFAULT_CUSTOMER_ORDER_PAGE_SIZE);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Order> getOrdersByUserId(Long userId, int page, int size) {
        int safeSize = normalizeCustomerOrderPageSize(size);
        int safePage = Math.max(0, page);
        long offsetLong = (long) safePage * safeSize;
        int offset = offsetLong > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) offsetLong;
        return orderRepository.findByUserIdPage(userId, offset, safeSize).stream()
                .map(this::enrichReturnInfo)
                .collect(Collectors.toList());
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public int countOrdersByUserId(Long userId) {
        return orderRepository.countByUserId(userId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Order> getOrdersByUserId(Long userId, String status, String keyword, int page, int size) {
        CustomerOrderFilter filter = normalizeCustomerOrderFilter(status, keyword);
        if (filter.status == null && !filter.afterSalesOnly && filter.keyword == null) {
            return getOrdersByUserId(userId, page, size);
        }
        int safeSize = normalizeCustomerOrderPageSize(size);
        int safePage = Math.max(0, page);
        long offsetLong = (long) safePage * safeSize;
        int offset = offsetLong > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) offsetLong;
        return orderRepository.findByUserIdFilteredPage(
                        userId, filter.status, filter.afterSalesOnly, filter.keyword, offset, safeSize)
                .stream()
                .map(this::enrichReturnInfo)
                .collect(Collectors.toList());
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public int countOrdersByUserId(Long userId, String status, String keyword) {
        CustomerOrderFilter filter = normalizeCustomerOrderFilter(status, keyword);
        if (filter.status == null && !filter.afterSalesOnly && filter.keyword == null) {
            return countOrdersByUserId(userId);
        }
        return orderRepository.countByUserIdFiltered(
                userId, filter.status, filter.afterSalesOnly, filter.keyword);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public CustomerOrderSummaryResponse getCustomerOrderSummary(Long userId) {
        Map<String, Object> row = orderRepository.summarizeByUserId(userId);
        if (row == null || row.isEmpty()) {
            return new CustomerOrderSummaryResponse();
        }
        return new CustomerOrderSummaryResponse(
                summaryCount(row, "all_count"),
                summaryCount(row, "pending_payment_count"),
                summaryCount(row, "pending_shipment_count"),
                summaryCount(row, "shipped_count"),
                summaryCount(row, "completed_count"),
                summaryCount(row, "after_sales_count"),
                summaryCount(row, "cancelled_count")
        );
    }

    private long summaryCount(Map<String, Object> row, String key) {
        Object value = row.get(key);
        if (value == null) {
            for (Map.Entry<String, Object> entry : row.entrySet()) {
                if (entry.getKey() != null && entry.getKey().equalsIgnoreCase(key)) {
                    value = entry.getValue();
                    break;
                }
            }
        }
        return value instanceof Number ? Math.max(0L, ((Number) value).longValue()) : 0L;
    }

    private CustomerOrderFilter normalizeCustomerOrderFilter(String status, String keyword) {
        String normalizedStatus = null;
        boolean afterSalesOnly = false;
        String rawStatus = status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
        if (!rawStatus.isEmpty() && !"ALL".equals(rawStatus)) {
            if ("AFTER_SALES".equals(rawStatus)) {
                afterSalesOnly = true;
            } else if ("PENDING_PAYMENT".equals(rawStatus)
                    || "PENDING_SHIPMENT".equals(rawStatus)
                    || "SHIPPED".equals(rawStatus)
                    || "COMPLETED".equals(rawStatus)
                    || "CANCELLED".equals(rawStatus)
                    || "RETURN_REQUESTED".equals(rawStatus)
                    || "RETURN_APPROVED".equals(rawStatus)
                    || "RETURN_SHIPPED".equals(rawStatus)
                    || RETURN_REFUNDING.equals(rawStatus)
                    || "RETURNED".equals(rawStatus)
                    || "REFUNDED".equals(rawStatus)) {
                normalizedStatus = rawStatus;
            } else {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported order status filter");
            }
        }
        String normalizedKeyword = searchLikeTerm(keyword);
        if (normalizedKeyword != null) {
            if (normalizedKeyword.length() > 120) {
                normalizedKeyword = normalizedKeyword.substring(0, 120);
            }
            normalizedKeyword = normalizedKeyword.toLowerCase(Locale.ROOT);
        }
        return new CustomerOrderFilter(normalizedStatus, afterSalesOnly, normalizedKeyword);
    }

    private static final class CustomerOrderFilter {
        private final String status;
        private final boolean afterSalesOnly;
        private final String keyword;

        private CustomerOrderFilter(String status, boolean afterSalesOnly, String keyword) {
            this.status = status;
            this.afterSalesOnly = afterSalesOnly;
            this.keyword = keyword;
        }
    }

    private int normalizeCustomerOrderPageSize(int size) {
        int configuredMax = runtimeConfig == null
                ? HARD_CUSTOMER_ORDER_PAGE_SIZE_LIMIT
                : runtimeConfig.getInt("order.customer-page-max-size", HARD_CUSTOMER_ORDER_PAGE_SIZE_LIMIT);
        int maxSize = Math.max(1, Math.min(configuredMax, HARD_CUSTOMER_ORDER_PAGE_SIZE_LIMIT));
        int normalizedSize = size <= 0 ? DEFAULT_CUSTOMER_ORDER_PAGE_SIZE : size;
        return Math.max(1, Math.min(normalizedSize, maxSize));
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean updateOrderStatus(Long id, String status) {
        Order order = getOrderById(id);
        if (order == null) {
            return false;
        }
        assertNextStatus(order.getStatus(), status);
        boolean updated = orderRepository.updateStatusIfCurrent(id, order.getStatus(), status) > 0;
        if (updated) {
            invalidateOrderReadCaches();
            order.setStatus(status);
            if ("COMPLETED".equals(status)) {
                triggerLoyaltyEarnAfterCommit(order);
            }
            notifyOrderStatusChanged(order, status, null);
        }
        return updated;
    }

    @Transactional(rollbackFor = Exception.class)
    public Payment confirmPayment(Long id, String transactionId) {
        Order order = findOrderForUpdate(id);
        if (order == null) {
            throw new IllegalArgumentException("Order not found");
        }
        Payment paidPayment = paymentRepository.findLatestPaidByOrderId(id);
        if ("PENDING_PAYMENT".equals(order.getStatus())) {
            if (paymentRepository.findLatestReconcileRequiredByOrderId(id) != null) {
                throw new IllegalStateException("Payment reconciliation is required before confirmation");
            }
            if (paidPayment != null && !paidPayment.matchesOrderTotal(order)) {
                throw new IllegalStateException("Paid amount or order identity does not match");
            }
        }
        if (paidPayment != null) {
            if ("PENDING_PAYMENT".equals(order.getStatus())) {
                if (orderRepository.updateStatusIfCurrent(id, "PENDING_PAYMENT", "PENDING_SHIPMENT") > 0) {
                    paymentRepository.markPendingCancelledByOrderId(id);
                    invalidateOrderReadCaches();
                    notifyPaymentConfirmed(order, paidPayment);
                }
            }
            return paidPayment;
        }
        if (!"PENDING_PAYMENT".equals(order.getStatus())) {
            throw new IllegalStateException("Only pending-payment orders can be confirmed as paid");
        }

        LocalDateTime now = LocalDateTime.now();
        String confirmedTransactionId = trimToNull(transactionId);
        if (confirmedTransactionId == null) {
            confirmedTransactionId = newManualTransactionId(order);
        }
        Payment payment = paymentRepository.findPendingByOrderId(id);
        if (payment == null) {
            payment = paymentRepository.findLatestByOrderId(id);
        }

        int updated = orderRepository.updateStatusIfCurrent(id, "PENDING_PAYMENT", "PENDING_SHIPMENT");
        if (updated == 0) {
            throw new IllegalStateException("Order payment confirmation failed");
        }

        if (payment != null && !"PAID".equals(payment.getStatus()) && !"REFUNDED".equals(payment.getStatus())) {
            if (!Set.of("PENDING", "FAILED", "EXPIRED", "CANCELLED").contains(payment.getStatus())) {
                throw new IllegalStateException("Payment cannot be manually confirmed from status: " + payment.getStatus());
            }
            payment.setAmount(order.getTotalAmount());
            payment.setChannel(resolveManualPaymentChannel(order, payment));
            payment.setStatus("PAID");
            payment.setTransactionId(confirmedTransactionId);
            payment.setProviderReference(confirmedTransactionId);
            payment.setPaymentUrl(null);
            payment.setExpiresAt(null);
            payment.setPaidAt(now);
            payment.setCallbackAt(now);
            payment.setUpdatedAt(now);
            if (paymentRepository.markManuallyPaid(
                    payment.getId(),
                    payment.getAmount(),
                    payment.getChannel(),
                    payment.getTransactionId(),
                    now) == 0) {
                throw new IllegalStateException("Payment confirmation update failed");
            }
        } else {
            payment = new Payment();
            payment.setOrderId(order.getId());
            payment.setOrderNo(order.getOrderNo());
            payment.setAmount(order.getTotalAmount());
            payment.setChannel(resolveManualPaymentChannel(order, null));
            payment.setStatus("PAID");
            payment.setTransactionId(confirmedTransactionId);
            payment.setProviderReference(confirmedTransactionId);
            payment.setPaidAt(now);
            payment.setCallbackAt(now);
            payment.setCreatedAt(now);
            payment.setUpdatedAt(now);
            if (paymentRepository.insert(payment) == 0) {
                throw new IllegalStateException("Payment confirmation insert failed");
            }
        }
        paymentRepository.markPendingCancelledByOrderId(order.getId());
        invalidateOrderReadCaches();
        Payment latest = paymentRepository.findById(payment.getId());
        notifyPaymentConfirmed(order, latest != null ? latest : payment);
        return latest != null ? latest : payment;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean cancelOrder(Long id) {
        return cancelPendingPaymentOrder(id, true);
    }

    @Override
    public OrderCancelResult cancelOrderByCustomer(Long id, String reason) {
        String cleanedReason = normalizeOptionalText(
                reason,
                "Cancel reason",
                runtimeConfig == null ? 500 : runtimeConfig.getInt("order.return-reason-max-chars", 500));
        Order order = orderRepository.findById(id);
        if (order == null) {
            return null;
        }
        String status = order.getStatus();
        if ("PENDING_PAYMENT".equals(status)) {
            Boolean cancelled = executeInNewTransaction(() -> cancelPendingPaymentOrder(id, true));
            if (!Boolean.TRUE.equals(cancelled)) {
                throw new IllegalStateException("Order cancellation failed");
            }
            return OrderCancelResult.cancelled();
        }
        if ("PENDING_SHIPMENT".equals(status)) {
            boolean zeroPayable = order.getTotalAmount() != null && order.getTotalAmount().signum() == 0;
            Payment paidPayment = paymentRepository.findLatestPaidByOrderId(id);
            if (paidPayment == null) {
                paidPayment = paymentRepository.findLatestReconcileRequiredByOrderId(id);
            }
            if (zeroPayable && paidPayment == null) {
                Boolean cancelled = executeInNewTransaction(() -> cancelZeroPayablePendingShipmentOrder(id, cleanedReason));
                if (!Boolean.TRUE.equals(cancelled)) {
                    throw new IllegalStateException("Order cancellation failed");
                }
                return OrderCancelResult.cancelled();
            }
            if (paidPayment == null || refundService == null || !refundService.isAutoRefundable(paidPayment)) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Automatic refund is unavailable for this payment method. Please contact support.");
            }
            refundOrder(id, cleanedReason.isEmpty() ? "Customer cancelled before shipment" : cleanedReason, true, null, null);
            return OrderCancelResult.refunded();
        }
        throw new IllegalStateException("Only pending-payment or pending-shipment orders can be cancelled");
    }

    private boolean cancelZeroPayablePendingShipmentOrder(Long id, String reason) {
        Order order = findOrderForUpdate(id);
        if (order == null) {
            return false;
        }
        if (!"PENDING_SHIPMENT".equals(order.getStatus())) {
            throw new IllegalStateException("Only pending-shipment orders can be cancelled in this flow");
        }
        if (order.getTotalAmount() == null || order.getTotalAmount().signum() != 0
                || paymentRepository.findCancellationBlockerForUpdate(id) != null) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Automatic refund is unavailable for this payment method. Please contact support.");
        }
        int updated = orderRepository.updateStatusIfCurrent(id, "PENDING_SHIPMENT", "CANCELLED");
        if (updated == 0) {
            return false;
        }
        List<OrderItem> items = orderItemRepository.findByOrderId(id);
        if (seckillService != null) {
            seckillService.releaseClaimForOrder(id);
        }
        restoreUnrestockedStock(items);
        releaseOrderCoupon(order);
        invalidateOrderReadCaches();
        notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.orderCancelled(
                OrderLifecycleNotificationCopy.resolveLocale(),
                safeOrderNo(order)
        ));
        return true;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Order updateShippingAddress(Long id,
                                       String shippingAddress,
                                       String recipientName,
                                       String recipientPhone,
                                       String customerNote,
                                       boolean updateCustomerNote) {
        Order order = findOrderForUpdate(id);
        if (order == null) {
            return null;
        }
        if (!"PENDING_PAYMENT".equals(order.getStatus()) && !"PENDING_SHIPMENT".equals(order.getStatus())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Shipping address can only be updated before shipment");
        }
        String cleanedAddress = normalizeRequiredText(
                shippingAddress,
                "Shipping address",
                runtimeConfig == null ? 500 : runtimeConfig.getInt("order.shipping-address-max-chars", 500));
        String cleanedRecipientName = recipientName == null
                ? order.getRecipientName()
                : normalizeOptionalText(
                        recipientName,
                        "Recipient name",
                        runtimeConfig == null ? 120 : runtimeConfig.getInt("order.recipient-name-max-chars", 120));
        if (cleanedRecipientName != null && cleanedRecipientName.isEmpty()) {
            cleanedRecipientName = order.getRecipientName();
        }
        String cleanedRecipientPhone = recipientPhone == null
                ? order.getRecipientPhone()
                : normalizeOptionalPhone(
                        recipientPhone,
                        "Recipient phone",
                        runtimeConfig == null ? 60 : runtimeConfig.getInt("order.recipient-phone-max-chars", 60));
        if (cleanedRecipientPhone == null && recipientPhone == null) {
            cleanedRecipientPhone = order.getRecipientPhone();
        }
        String cleanedCustomerNote;
        if (updateCustomerNote) {
            String note = normalizeOptionalText(customerNote, "Customer note", 500);
            cleanedCustomerNote = note.isEmpty() ? null : note;
        } else {
            cleanedCustomerNote = order.getCustomerNote();
        }
        int updated = orderRepository.updateShippingAddressIfEditable(
                id, cleanedAddress, cleanedRecipientName, cleanedRecipientPhone, cleanedCustomerNote);
        if (updated == 0) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Shipping address can only be updated before shipment");
        }
        invalidateOrderReadCaches();
        Order refreshed = orderRepository.findById(id);
        return refreshed != null ? refreshed : order;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Order updateInvoice(Long id,
                               Boolean invoiceRequested,
                               String taxRfc,
                               String taxLegalName,
                               String taxCfdiUse,
                               String taxPostalCode,
                               String taxRegime) {
        Order order = findOrderForUpdate(id);
        if (order == null) {
            return null;
        }
        if ("CANCELLED".equals(order.getStatus()) || "REFUNDED".equals(order.getStatus())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Invoice details cannot be updated for cancelled or refunded orders");
        }
        NormalizedTaxInvoice invoice = normalizeAndValidateTaxInvoice(
                invoiceRequested, taxRfc, taxLegalName, taxCfdiUse, taxPostalCode, taxRegime);
        int updated = orderRepository.updateInvoiceIfEditable(
                id,
                invoice.invoiceRequested,
                invoice.taxRfc,
                invoice.taxLegalName,
                invoice.taxCfdiUse,
                invoice.taxPostalCode,
                invoice.taxRegime);
        if (updated == 0) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Invoice details cannot be updated for cancelled or refunded orders");
        }
        invalidateOrderReadCaches();
        Order refreshed = orderRepository.findById(id);
        return refreshed != null ? refreshed : order;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean cancelOrderForPaymentExpiry(Long id) {
        return cancelPendingPaymentOrder(id, false);
    }

    private boolean cancelPendingPaymentOrder(Long id, boolean closePendingPayments) {
        Order order = findOrderForUpdate(id);
        if (order == null) {
            return false;
        }
        if (!"PENDING_PAYMENT".equals(order.getStatus())) {
            throw new IllegalStateException("Only pending-payment orders can be cancelled directly. Use refund flow for paid orders.");
        }
        // Read current payment state after acquiring the order lock, even in an older expiry transaction.
        if (paymentRepository.findCancellationBlockerForUpdate(id) != null) {
            return false;
        }
        String previousStatus = order.getStatus();
        assertNextStatus(previousStatus, "CANCELLED");
        int updated = orderRepository.updateStatusIfCurrent(id, previousStatus, "CANCELLED");
        if (updated == 0) {
            return false;
        }
        List<OrderItem> items = orderItemRepository.findByOrderId(id);
        if (seckillService != null) {
            seckillService.releaseClaimForOrder(id);
        }
        restoreUnrestockedStock(items);
        if (closePendingPayments) {
            paymentRepository.markPendingCancelledByOrderId(id);
        }
        if ("PENDING_PAYMENT".equals(previousStatus)) {
            releaseOrderCoupon(order);
        }
        invalidateOrderReadCaches();
        notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.orderCancelled(
                OrderLifecycleNotificationCopy.resolveLocale(),
                safeOrderNo(order)
        ));
        return true;
    }

    private Order findOrderForUpdate(Long id) {
        Order locked = orderRepository.findByIdForUpdate(id);
        return locked != null ? locked : orderRepository.findById(id);
    }

    @Scheduled(fixedDelayString = "${order.expiry-scan-ms:60000}")
    public ExpiredOrderCancellationResult cancelExpiredUnpaidOrders() {
        if (schedulerLeaseService != null) {
            AtomicReference<ExpiredOrderCancellationResult> holder = new AtomicReference<>();
            long scanMs = runtimeConfig == null
                    ? 60_000L
                    : Math.max(5_000L, runtimeConfig.getLong("order.expiry-scan-ms", 60_000L));
            Duration leaseTtl = Duration.ofMillis(Math.max(15_000L, Math.min(scanMs, 300_000L)));
            boolean ran = schedulerLeaseService.runWithLease(
                    "order:cancel-expired-unpaid",
                    leaseTtl,
                    () -> holder.set(runCancelExpiredUnpaidOrdersSweep()));
            if (!ran) {
                return new ExpiredOrderCancellationResult(0, 0, 0, 0, List.of(), List.of(), Map.of());
            }
            return holder.get();
        }
        return runCancelExpiredUnpaidOrdersSweep();
    }

    private ExpiredOrderCancellationResult runCancelExpiredUnpaidOrdersSweep() {
        LocalDateTime cutoff = LocalDateTime.now().minusMinutes(orderUnpaidTimeoutMinutes());
        int batchSize = orderExpiryScanBatchSize();
        Long afterId = null;
        ExpiredOrderCancellationAccumulator result = new ExpiredOrderCancellationAccumulator();
        while (true) {
            List<Order> expiredOrders = orderRepository.findPendingPaymentBefore(cutoff, afterId, batchSize);
            if (expiredOrders == null || expiredOrders.isEmpty()) {
                return result.toResult();
            }
            Long nextAfterId = lastOrderId(afterId, expiredOrders);
            for (Order order : expiredOrders) {
                if (order == null || order.getId() == null) {
                    result.recordSkipped(null);
                    continue;
                }
                result.recordScanned();
                try {
                    ExpiredOrderCancellationStatus status = cancelExpiredUnpaidOrderRow(order);
                    if (status == ExpiredOrderCancellationStatus.CANCELLED) {
                        result.recordCancelled(order.getId());
                    } else {
                        result.recordSkipped(order.getId());
                    }
                } catch (RuntimeException ex) {
                    result.recordFailure(order.getId(), ex);
                    log.warn("Skipping expired-order cancellation during scan for order {}", order.getId(), ex);
                }
            }
            if (expiredOrders.size() < batchSize || nextAfterId == null || nextAfterId.equals(afterId)) {
                return result.toResult();
            }
            afterId = nextAfterId;
        }
    }

    private ExpiredOrderCancellationStatus cancelExpiredUnpaidOrderRow(Order order) {
        return cancelSingleExpiredOrderInNewTransaction(order.getId());
    }

    private Long lastOrderId(Long fallback, List<Order> orders) {
        Long lastId = fallback;
        for (Order order : orders) {
            if (order != null && order.getId() != null) {
                lastId = order.getId();
            }
        }
        return lastId;
    }

    private int orderExpiryScanBatchSize() {
        int configured = runtimeConfig == null
                ? DEFAULT_EXPIRY_SCAN_BATCH_SIZE
                : runtimeConfig.getInt("order.expiry-scan-batch-size", DEFAULT_EXPIRY_SCAN_BATCH_SIZE);
        return Math.max(1, Math.min(configured, HARD_EXPIRY_SCAN_BATCH_SIZE_LIMIT));
    }

    private long orderUnpaidTimeoutMinutes() {
        return runtimeConfig == null ? 30 : runtimeConfig.getLong("order.unpaid-timeout-minutes", 30);
    }

    private ExpiredOrderCancellationStatus cancelSingleExpiredOrderInNewTransaction(Long orderId) {
        if (transactionManager == null) {
            return cancelSingleExpiredOrder(orderId);
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        ExpiredOrderCancellationStatus[] result = {ExpiredOrderCancellationStatus.SKIPPED};
        template.executeWithoutResult(status -> result[0] = cancelSingleExpiredOrder(orderId));
        return result[0];
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public ExpiredOrderCancellationStatus cancelSingleExpiredOrder(Long orderId) {
        // Lock before checking pending payments. Otherwise payment creation can
        // commit between the pre-check and cancellation, leaving a paid order
        // marked cancelled with its stock already restored.
        Order order = orderRepository.findByIdForUpdate(orderId);
        if (order == null) {
            order = orderRepository.findById(orderId);
        }
        if (order == null || !"PENDING_PAYMENT".equals(order.getStatus())) {
            return ExpiredOrderCancellationStatus.SKIPPED;
        }
        LocalDateTime cutoff = LocalDateTime.now().minusMinutes(orderUnpaidTimeoutMinutes());
        if (order.getCreatedAt() == null || !order.getCreatedAt().isBefore(cutoff)) {
            return ExpiredOrderCancellationStatus.SKIPPED;
        }
        if (paymentRepository.countActivePendingByOrderId(order.getId()) > 0) {
            return ExpiredOrderCancellationStatus.SKIPPED;
        }
        Payment pendingPayment = paymentRepository.findPendingByOrderId(order.getId());
        if (pendingPayment != null
                && pendingPayment.getExpiresAt() != null
                && pendingPayment.getExpiresAt().isAfter(LocalDateTime.now())) {
            return ExpiredOrderCancellationStatus.SKIPPED;
        }
        if (pendingPayment != null && isSyncCapablePendingPayment(pendingPayment)) {
            log.info("Deferring expired unpaid order cancellation while sync-capable PENDING payment awaits reconciliation: orderId={}, paymentId={}, channel={}",
                    order.getId(), pendingPayment.getId(), pendingPayment.getChannel());
            return ExpiredOrderCancellationStatus.SKIPPED;
        }
        return cancelOrder(order.getId())
                ? ExpiredOrderCancellationStatus.CANCELLED
                : ExpiredOrderCancellationStatus.SKIPPED;
    }

    private boolean isSyncCapablePendingPayment(Payment payment) {
        if (payment == null) {
            return false;
        }
        String status = trimToNull(payment.getStatus());
        if (status != null && !"PENDING".equalsIgnoreCase(status)) {
            return false;
        }
        String channelName = trimToNull(payment.getChannel());
        String upperChannel = channelName == null ? "" : channelName.toUpperCase(Locale.ROOT);
        PaymentChannelConfig.Channel channel = (paymentChannelConfig == null || channelName == null)
                ? null
                : paymentChannelConfig.findConfigured(channelName).orElse(null);
        if ("STRIPE".equals(upperChannel) || (channel != null && channel.isStripeProvider())) {
            return !isBlank(firstNonBlank(payment.getProviderReference(), payment.getTransactionId()));
        }
        if ("MERCADO_PAGO".equals(upperChannel)
                || (channel != null && ("MERCADO_PAGO".equalsIgnoreCase(channel.getCode())
                || "MERCADO_PAGO".equalsIgnoreCase(channel.getProvider())))) {
            return !isBlank(payment.getProviderReference())
                    || !isBlank(payment.getTransactionId())
                    || !isBlank(payment.getOrderNo());
        }
        return channel != null && channel.isGenericApiProvider() && !isBlank(channel.getStatusUrl());
    }

    public enum ExpiredOrderCancellationStatus {
        CANCELLED,
        SKIPPED
    }

    private static class ExpiredOrderCancellationAccumulator {
        private int scannedCount;
        private int skippedCount;
        private final List<Long> cancelledOrderIds = new ArrayList<>();
        private final List<Long> failedOrderIds = new ArrayList<>();
        private final Map<Long, String> failureMessages = new LinkedHashMap<>();

        private void recordScanned() {
            scannedCount++;
        }

        private void recordCancelled(Long orderId) {
            cancelledOrderIds.add(orderId);
        }

        private void recordSkipped(Long orderId) {
            skippedCount++;
        }

        private void recordFailure(Long orderId, RuntimeException ex) {
            failedOrderIds.add(orderId);
            failureMessages.put(orderId, failureMessage(ex));
        }

        private ExpiredOrderCancellationResult toResult() {
            return new ExpiredOrderCancellationResult(
                    scannedCount,
                    cancelledOrderIds.size(),
                    skippedCount,
                    failedOrderIds.size(),
                    cancelledOrderIds,
                    failedOrderIds,
                    failureMessages
            );
        }

        private String failureMessage(RuntimeException ex) {
            String message = ex == null ? null : ex.getMessage();
            if (message == null || message.isBlank()) {
                message = ex == null ? "Unknown failure" : ex.getClass().getSimpleName();
            }
            return message.length() > 240 ? message.substring(0, 240) : message;
        }
    }

    public static class ExpiredOrderCancellationResult {
        private final int scannedCount;
        private final int cancelledCount;
        private final int skippedCount;
        private final int failedCount;
        private final List<Long> cancelledOrderIds;
        private final List<Long> failedOrderIds;
        private final Map<Long, String> failureMessages;

        private ExpiredOrderCancellationResult(int scannedCount,
                                               int cancelledCount,
                                               int skippedCount,
                                               int failedCount,
                                               List<Long> cancelledOrderIds,
                                               List<Long> failedOrderIds,
                                               Map<Long, String> failureMessages) {
            this.scannedCount = scannedCount;
            this.cancelledCount = cancelledCount;
            this.skippedCount = skippedCount;
            this.failedCount = failedCount;
            this.cancelledOrderIds = Collections.unmodifiableList(new ArrayList<>(cancelledOrderIds));
            this.failedOrderIds = Collections.unmodifiableList(new ArrayList<>(failedOrderIds));
            this.failureMessages = Collections.unmodifiableMap(new LinkedHashMap<>(failureMessages));
        }

        public int getScannedCount() {
            return scannedCount;
        }

        public int getCancelledCount() {
            return cancelledCount;
        }

        public int getSkippedCount() {
            return skippedCount;
        }

        public int getFailedCount() {
            return failedCount;
        }

        public List<Long> getCancelledOrderIds() {
            return cancelledOrderIds;
        }

        public List<Long> getFailedOrderIds() {
            return failedOrderIds;
        }

        public Map<Long, String> getFailureMessages() {
            return failureMessages;
        }

        public boolean hasFailures() {
            return failedCount > 0;
        }
    }

    @Scheduled(fixedDelayString = "${order.auto-complete-scan-ms:3600000}")
    public AutoCompleteOrdersResult autoCompleteShippedOrders() {
        if (schedulerLeaseService != null) {
            AtomicReference<AutoCompleteOrdersResult> holder = new AtomicReference<>();
            long scanMs = runtimeConfig == null
                    ? 3_600_000L
                    : Math.max(30_000L, runtimeConfig.getLong("order.auto-complete-scan-ms", 3_600_000L));
            Duration leaseTtl = Duration.ofMillis(Math.max(30_000L, Math.min(scanMs, 600_000L)));
            boolean ran = schedulerLeaseService.runWithLease(
                    "order:auto-complete-shipped",
                    leaseTtl,
                    () -> holder.set(runAutoCompleteShippedOrdersSweep()));
            if (!ran) {
                return new AutoCompleteOrdersResult(0, 0, 0, 0, List.of(), List.of(), Map.of());
            }
            return holder.get();
        }
        return runAutoCompleteShippedOrdersSweep();
    }

    private AutoCompleteOrdersResult runAutoCompleteShippedOrdersSweep() {
        int autoCompleteDays = orderAutoCompleteDays();
        if (autoCompleteDays <= 0) {
            return new AutoCompleteOrdersResult(0, 0, 0, 0, List.of(), List.of(), Map.of());
        }
        LocalDateTime cutoff = LocalDateTime.now().minusDays(autoCompleteDays);
        int batchSize = orderAutoCompleteBatchSize();
        Long afterId = null;
        int scannedCount = 0;
        int skippedCount = 0;
        List<Long> completedOrderIds = new ArrayList<>();
        List<Long> failedOrderIds = new ArrayList<>();
        Map<Long, String> failureMessages = new LinkedHashMap<>();
        while (true) {
            List<Order> shippedOrders = orderRepository.findShippedBefore(cutoff, afterId, batchSize);
            if (shippedOrders == null || shippedOrders.isEmpty()) {
                return new AutoCompleteOrdersResult(
                        scannedCount, completedOrderIds.size(), skippedCount, failedOrderIds.size(),
                        completedOrderIds, failedOrderIds, failureMessages);
            }
            Long nextAfterId = lastOrderId(afterId, shippedOrders);
            for (Order order : shippedOrders) {
                if (order == null || order.getId() == null) {
                    skippedCount++;
                    continue;
                }
                scannedCount++;
                try {
                    AutoCompleteOrderStatus status = autoCompleteSingleShippedOrderInNewTransaction(order.getId());
                    if (status == AutoCompleteOrderStatus.COMPLETED) {
                        completedOrderIds.add(order.getId());
                    } else {
                        skippedCount++;
                    }
                } catch (RuntimeException ex) {
                    failedOrderIds.add(order.getId());
                    String msg = ex.getMessage();
                    if (msg == null || msg.isBlank()) {
                        msg = ex.getClass().getSimpleName();
                    }
                    failureMessages.put(order.getId(), msg.length() > 240 ? msg.substring(0, 240) : msg);
                    log.warn("Skipping auto-completion during scan for order {}", order.getId(), ex);
                }
            }
            if (shippedOrders.size() < batchSize || nextAfterId == null || nextAfterId.equals(afterId)) {
                return new AutoCompleteOrdersResult(
                        scannedCount, completedOrderIds.size(), skippedCount, failedOrderIds.size(),
                        completedOrderIds, failedOrderIds, failureMessages);
            }
            afterId = nextAfterId;
        }
    }

    private int orderAutoCompleteDays() {
        if (runtimeConfig == null) {
            return DEFAULT_AUTO_COMPLETE_DAYS;
        }
        String primary = trimToNull(runtimeConfig.getString("order.auto-complete-days", ""));
        if (primary != null) {
            try {
                return Integer.parseInt(primary);
            } catch (NumberFormatException ignored) {
                return DEFAULT_AUTO_COMPLETE_DAYS;
            }
        }
        return runtimeConfig.getInt("orders.auto-complete-days", DEFAULT_AUTO_COMPLETE_DAYS);
    }

    private int orderAutoCompleteBatchSize() {
        int configured = runtimeConfig == null
                ? DEFAULT_AUTO_COMPLETE_BATCH_SIZE
                : runtimeConfig.getInt("order.auto-complete-batch-size", DEFAULT_AUTO_COMPLETE_BATCH_SIZE);
        return Math.max(1, Math.min(configured, HARD_AUTO_COMPLETE_BATCH_SIZE_LIMIT));
    }

    private AutoCompleteOrderStatus autoCompleteSingleShippedOrderInNewTransaction(Long orderId) {
        if (transactionManager == null) {
            return autoCompleteSingleShippedOrder(orderId);
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        AutoCompleteOrderStatus[] result = {AutoCompleteOrderStatus.SKIPPED};
        template.executeWithoutResult(status -> result[0] = autoCompleteSingleShippedOrder(orderId));
        return result[0];
    }

    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public AutoCompleteOrderStatus autoCompleteSingleShippedOrder(Long orderId) {
        int autoCompleteDays = orderAutoCompleteDays();
        if (autoCompleteDays <= 0) {
            return AutoCompleteOrderStatus.SKIPPED;
        }
        Order order = findOrderForUpdate(orderId);
        if (order == null || !"SHIPPED".equals(order.getStatus())) {
            return AutoCompleteOrderStatus.SKIPPED;
        }
        LocalDateTime effectiveShippedAt = order.getShippedAt() != null
                ? order.getShippedAt()
                : (order.getUpdatedAt() != null ? order.getUpdatedAt() : order.getCreatedAt());
        LocalDateTime cutoff = LocalDateTime.now().minusDays(autoCompleteDays);
        if (effectiveShippedAt == null || effectiveShippedAt.isAfter(cutoff)) {
            return AutoCompleteOrderStatus.SKIPPED;
        }
        int updated = orderRepository.updateStatusIfCurrent(orderId, "SHIPPED", "COMPLETED");
        if (updated == 0) {
            return AutoCompleteOrderStatus.SKIPPED;
        }
        invalidateOrderReadCaches();
        order.setStatus("COMPLETED");
        triggerLoyaltyEarnAfterCommit(order);
        notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.orderCompleted(
                OrderLifecycleNotificationCopy.resolveLocale(),
                safeOrderNo(order)
        ));
        return AutoCompleteOrderStatus.COMPLETED;
    }

    public enum AutoCompleteOrderStatus {
        COMPLETED,
        SKIPPED
    }

    public static class AutoCompleteOrdersResult {
        private final int scannedCount;
        private final int completedCount;
        private final int skippedCount;
        private final int failedCount;
        private final List<Long> completedOrderIds;
        private final List<Long> failedOrderIds;
        private final Map<Long, String> failureMessages;

        public AutoCompleteOrdersResult(int scannedCount,
                                        int completedCount,
                                        int skippedCount,
                                        int failedCount,
                                        List<Long> completedOrderIds,
                                        List<Long> failedOrderIds,
                                        Map<Long, String> failureMessages) {
            this.scannedCount = scannedCount;
            this.completedCount = completedCount;
            this.skippedCount = skippedCount;
            this.failedCount = failedCount;
            this.completedOrderIds = Collections.unmodifiableList(new ArrayList<>(completedOrderIds));
            this.failedOrderIds = Collections.unmodifiableList(new ArrayList<>(failedOrderIds));
            this.failureMessages = Collections.unmodifiableMap(new LinkedHashMap<>(failureMessages));
        }

        public int getScannedCount() {
            return scannedCount;
        }

        public int getCompletedCount() {
            return completedCount;
        }

        public int getSkippedCount() {
            return skippedCount;
        }

        public int getFailedCount() {
            return failedCount;
        }

        public List<Long> getCompletedOrderIds() {
            return completedOrderIds;
        }

        public List<Long> getFailedOrderIds() {
            return failedOrderIds;
        }

        public Map<Long, String> getFailureMessages() {
            return failureMessages;
        }

        public boolean hasFailures() {
            return failedCount > 0;
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean requestReturn(Long id, Long userId, String reason) {
        return requestReturn(id, userId, reason, null, null);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean requestReturn(Long id,
                                 Long userId,
                                 String reason,
                                 List<String> imageUrls,
                                 List<ReturnItemSelection> items) {
        Order order = orderRepository.findById(id);
        if (order == null) {
            return false;
        }
        if (userId != null && !userId.equals(order.getUserId())) {
            throw new IllegalStateException("Order does not belong to this user");
        }
        if (!"COMPLETED".equals(order.getStatus())) {
            throw new IllegalStateException("Only completed orders can request return");
        }
        LocalDateTime deadline = calculateReturnDeadline(order);
        if (deadline == null || LocalDateTime.now().isAfter(deadline)) {
            throw new IllegalStateException("Return window has expired");
        }
        String cleanedReason = normalizeOptionalText(
                reason,
                "Return reason",
                runtimeConfig == null ? 500 : runtimeConfig.getInt("order.return-reason-max-chars", 500));
        List<String> normalizedImages = normalizeReturnImagesForOrder(id, imageUrls);
        Map<Long, Integer> selectedItemQuantities = validateReturnItemSelections(id, items);

        boolean updated = orderRepository.requestReturnIfCurrent(id, "COMPLETED", cleanedReason) > 0;
        if (updated) {
            if (!normalizedImages.isEmpty()) {
                orderRepository.updateReturnImageUrls(id, ReviewImageUrlCodec.toJson(normalizedImages));
            }
            if (orderItemRepository != null) {
                orderItemRepository.resetReturnedQuantitiesByOrderId(id);
                for (Map.Entry<Long, Integer> entry : selectedItemQuantities.entrySet()) {
                    if (orderItemRepository.updateReturnedQuantity(entry.getKey(), entry.getValue()) != 1) {
                        throw new IllegalStateException("Return item changed; refresh the order");
                    }
                }
            }
            invalidateOrderReadCaches();
            notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.returnRequested(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order)
            ));
        }
        return updated;
    }

    private List<String> normalizeReturnImagesForOrder(Long orderId, List<String> imageUrls) {
        if (imageUrls == null || imageUrls.isEmpty()) {
            return List.of();
        }
        if (returnImageService != null) {
            return returnImageService.normalizeImageUrlsForOrder(orderId, imageUrls);
        }
        if (imageUrls.size() > ReturnImageService.MAX_RETURN_IMAGES) {
            throw new IllegalArgumentException("At most " + ReturnImageService.MAX_RETURN_IMAGES + " return evidence images are allowed");
        }
        List<String> cleaned = new ArrayList<>();
        for (String url : imageUrls) {
            String trimmed = trimToNull(url);
            if (trimmed != null) {
                cleaned.add(trimmed);
            }
        }
        return cleaned;
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public ReturnPreviewResponse previewReturn(Long id, List<ReturnItemSelection> items) {
        if (id == null || id <= 0) {
            return null;
        }
        Order order = orderRepository.findById(id);
        if (order == null) {
            return null;
        }
        List<OrderItem> orderItems = orderItemRepository == null ? List.of() : orderItemRepository.findByOrderId(id);
        if (orderItems == null) {
            orderItems = List.of();
        }
        return buildReturnPreview(order, orderItems, items);
    }

    @Transactional(readOnly = true)
    public ReturnPreviewResponse previewRequestedReturn(Long id) {
        Order order = orderRepository.findById(id);
        if (order == null || !ACTIVE_RETURN_STATUSES.contains(order.getStatus())) return null;
        List<OrderItem> lines = orderItemRepository.findByOrderId(id);
        if (lines == null || lines.isEmpty()) return null;
        List<ReturnItemSelection> selected = lines.stream()
                .filter(line -> line.getReturnedQuantity() != null && line.getReturnedQuantity() > 0)
                .map(line -> new ReturnItemSelection(line.getId(), line.getReturnedQuantity()))
                .toList();
        return buildReturnPreview(order, lines, selected);
    }

    private ReturnPreviewResponse buildReturnPreview(Order order, List<OrderItem> orderItems, List<ReturnItemSelection> items) {
        Map<Long, Integer> selectedItemQuantities = validateReturnItemSelections(orderItems, items);
        boolean implicitFullReturn = selectedItemQuantities.isEmpty();

        List<OrderItem> previewItems = new ArrayList<>(orderItems.size());
        boolean allItemsReturned = true;
        int totalRequestedUnits = 0;
        for (OrderItem item : orderItems) {
            if (item == null) {
                continue;
            }
            int maxQty = item.getQuantity() == null ? 0 : Math.max(0, item.getQuantity());
            int requestedQty = implicitFullReturn
                    ? maxQty
                    : selectedItemQuantities.getOrDefault(item.getId(), 0);
            if (maxQty > 0 && requestedQty < maxQty) {
                allItemsReturned = false;
            }
            totalRequestedUnits += requestedQty;

            OrderItem copy = new OrderItem();
            copy.setId(item.getId());
            copy.setOrderId(item.getOrderId());
            copy.setProductId(item.getProductId());
            copy.setQuantity(maxQty);
            copy.setReturnedQuantity(requestedQty);
            copy.setPrice(item.getPrice());
            copy.setProductNameSnapshot(item.getProductNameSnapshot());
            copy.setProductName(item.getProductName());
            previewItems.add(copy);
        }

        BigDecimal orderTotal = normalizeMoney(order.getTotalAmount());
        BigDecimal alreadyRefunded = normalizeMoney(order.getRefundedAmount());
        BigDecimal remainingRefundable = orderTotal.subtract(alreadyRefunded)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);

        BigDecimal scopedReturnAmount = implicitFullReturn
                ? null
                : computeProportionalReturnRefundAmount(order, previewItems);
        BigDecimal estimatedRefundAmount;
        if (totalRequestedUnits <= 0 && !implicitFullReturn) {
            estimatedRefundAmount = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        } else if (scopedReturnAmount == null) {
            estimatedRefundAmount = remainingRefundable;
        } else {
            estimatedRefundAmount = scopedReturnAmount.setScale(2, RoundingMode.HALF_UP);
        }

        boolean isFullReturn = implicitFullReturn || allItemsReturned;
        boolean willReleaseCoupon = order.getUserCouponId() != null
                && (isFullReturn || scopedReturnAmount == null);

        LocalDateTime returnDeadline = calculateReturnDeadline(order);
        boolean withinReturnWindow = returnDeadline != null && !LocalDateTime.now().isAfter(returnDeadline);

        int estimatedLoyaltyClawbackPoints = 0;
        if (loyaltyService != null && estimatedRefundAmount.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal projectedCumulative = scopedReturnAmount == null
                    ? null
                    : capRefundAmountToOrderTotal(
                            order,
                            alreadyRefunded.add(estimatedRefundAmount).setScale(2, RoundingMode.HALF_UP));
            estimatedLoyaltyClawbackPoints = loyaltyService.estimateClawbackPointsForRefundOrReturn(
                    order, projectedCumulative);
        }

        List<ReturnPreviewResponse.LineBreakdown> lineBreakdown = buildReturnPreviewLineBreakdown(
                previewItems, estimatedRefundAmount);

        return new ReturnPreviewResponse(
                estimatedRefundAmount,
                remainingRefundable,
                isFullReturn,
                withinReturnWindow,
                returnDeadline,
                willReleaseCoupon,
                estimatedLoyaltyClawbackPoints,
                lineBreakdown
        );
    }

    private List<ReturnPreviewResponse.LineBreakdown> buildReturnPreviewLineBreakdown(List<OrderItem> previewItems,
                                                                                      BigDecimal estimatedRefundAmount) {
        if (previewItems == null || previewItems.isEmpty()) {
            return List.of();
        }
        BigDecimal totalRequestedSubtotal = BigDecimal.ZERO;
        int lastRequestedIndex = -1;
        BigDecimal[] lineSubtotals = new BigDecimal[previewItems.size()];
        for (int i = 0; i < previewItems.size(); i++) {
            OrderItem item = previewItems.get(i);
            int requestedQty = item.getReturnedQuantity() == null ? 0 : Math.max(0, item.getReturnedQuantity());
            BigDecimal price = item.getPrice() == null ? BigDecimal.ZERO : item.getPrice();
            if (requestedQty > 0) {
                BigDecimal sub = price.multiply(BigDecimal.valueOf(requestedQty));
                lineSubtotals[i] = sub;
                totalRequestedSubtotal = totalRequestedSubtotal.add(sub);
                lastRequestedIndex = i;
            } else {
                lineSubtotals[i] = BigDecimal.ZERO;
            }
        }

        BigDecimal allocated = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        List<ReturnPreviewResponse.LineBreakdown> lines = new ArrayList<>(previewItems.size());
        for (int i = 0; i < previewItems.size(); i++) {
            OrderItem item = previewItems.get(i);
            int maxQty = item.getQuantity() == null ? 0 : Math.max(0, item.getQuantity());
            int requestedQty = item.getReturnedQuantity() == null ? 0 : Math.max(0, item.getReturnedQuantity());
            BigDecimal lineRefund;
            if (requestedQty <= 0 || estimatedRefundAmount.compareTo(BigDecimal.ZERO) <= 0
                    || totalRequestedSubtotal.compareTo(BigDecimal.ZERO) <= 0) {
                lineRefund = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
            } else if (i == lastRequestedIndex) {
                lineRefund = estimatedRefundAmount.subtract(allocated)
                        .max(BigDecimal.ZERO)
                        .setScale(2, RoundingMode.HALF_UP);
            } else {
                lineRefund = estimatedRefundAmount
                        .multiply(lineSubtotals[i])
                        .divide(totalRequestedSubtotal, 2, RoundingMode.HALF_UP);
                BigDecimal maxRemaining = estimatedRefundAmount.subtract(allocated).max(BigDecimal.ZERO);
                if (lineRefund.compareTo(maxRemaining) > 0) {
                    lineRefund = maxRemaining.setScale(2, RoundingMode.HALF_UP);
                }
                allocated = allocated.add(lineRefund);
            }
            String productName = firstNonBlank(
                    item.getProductNameSnapshot(),
                    item.getProductName(),
                    item.getProductId() == null ? "" : "#" + item.getProductId());
            lines.add(new ReturnPreviewResponse.LineBreakdown(
                    item.getId(),
                    productName == null ? "" : productName,
                    maxQty,
                    requestedQty,
                    lineRefund
            ));
        }
        return lines;
    }

    private Map<Long, Integer> validateReturnItemSelections(Long orderId, List<ReturnItemSelection> selections) {
        if (selections == null || selections.isEmpty()) {
            return Collections.emptyMap();
        }
        List<OrderItem> orderItems = orderItemRepository == null ? List.of() : orderItemRepository.findByOrderId(orderId);
        return validateReturnItemSelections(orderItems, selections);
    }

    private Map<Long, Integer> validateReturnItemSelections(List<OrderItem> orderItems, List<ReturnItemSelection> selections) {
        if (selections == null || selections.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, OrderItem> itemById = new LinkedHashMap<>();
        if (orderItems != null) {
            for (OrderItem item : orderItems) {
                if (item != null && item.getId() != null) {
                    itemById.put(item.getId(), item);
                }
            }
        }
        Map<Long, Integer> requested = new LinkedHashMap<>();
        for (ReturnItemSelection selection : selections) {
            if (selection == null || selection.getOrderItemId() == null || selection.getOrderItemId() <= 0) {
                throw new IllegalArgumentException("Return item ID is invalid");
            }
            if (requested.containsKey(selection.getOrderItemId())) {
                throw new IllegalArgumentException("Duplicate return item ID: " + selection.getOrderItemId());
            }
            OrderItem item = itemById.get(selection.getOrderItemId());
            if (item == null) {
                throw new IllegalArgumentException("Order item does not belong to this order");
            }
            int maxQty = item.getQuantity() == null ? 0 : item.getQuantity();
            if (selection.getQuantity() < 1 || selection.getQuantity() > maxQty) {
                throw new IllegalArgumentException("Return quantity must be between 1 and " + maxQty);
            }
            requested.put(selection.getOrderItemId(), selection.getQuantity());
        }
        return requested;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean approveReturn(Long id) {
        Order order = orderRepository.findById(id);
        if (order == null) {
            return false;
        }
        if (!"RETURN_REQUESTED".equals(order.getStatus())) {
            throw new IllegalStateException("Only return-requested orders can be approved");
        }
        boolean updated = orderRepository.approveReturnIfCurrent(id, "RETURN_REQUESTED") > 0;
        if (updated) {
            invalidateOrderReadCaches();
            notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.returnApproved(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order)
            ));
        }
        return updated;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean rejectReturn(Long id) {
        return rejectReturn(id, null);
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean rejectReturn(Long id, String rejectionReason) {
        Order order = orderRepository.findById(id);
        if (order == null) {
            return false;
        }
        if (!"RETURN_REQUESTED".equals(order.getStatus())) {
            throw new IllegalStateException("Only return-requested orders can be rejected");
        }
        String cleanedReason = normalizeOptionalText(
                rejectionReason,
                "Rejection reason",
                runtimeConfig == null ? 500 : runtimeConfig.getInt("order.return-reason-max-chars", 500));
        boolean updated = orderRepository.rejectReturnIfCurrent(id, "RETURN_REQUESTED", cleanedReason) > 0;
        if (updated) {
            if (orderItemRepository != null) {
                orderItemRepository.resetReturnedQuantitiesByOrderId(id);
            }
            invalidateOrderReadCaches();
            notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.returnRejected(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order),
                    cleanedReason
            ));
        }
        return updated;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean cancelReturn(Long id, Long userId) {
        if (id == null || id <= 0) {
            return false;
        }
        Order order = orderRepository.findById(id);
        if (order == null) {
            return false;
        }
        if (userId != null && !userId.equals(order.getUserId())) {
            throw new IllegalStateException("Order does not belong to this user");
        }
        if (!"RETURN_REQUESTED".equals(order.getStatus())) {
            throw new IllegalStateException("Only pending return requests can be withdrawn");
        }
        boolean updated = orderRepository.cancelReturnIfCurrent(id, "RETURN_REQUESTED") > 0;
        if (updated) {
            if (orderItemRepository != null) {
                orderItemRepository.resetReturnedQuantitiesByOrderId(id);
            }
            invalidateOrderReadCaches();
            notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.returnCancelled(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order)
            ));
        }
        return updated;
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Map<String, Object>> getCustomerTimeline(Long orderId) {
        if (orderTimelineService == null) {
            return List.of();
        }
        return orderTimelineService.getCustomerTimeline(orderId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public com.example.shop.dto.OrderReceiptResponse getOrderReceipt(Long orderId) {
        if (orderId == null || orderId <= 0) {
            return null;
        }
        Order order = orderRepository.findById(orderId);
        if (order == null) {
            return null;
        }
        List<OrderItem> items = orderItemRepository == null ? List.of() : orderItemRepository.findByOrderId(orderId);
        List<OrderItemCustomerResponse> customerItems = items == null
                ? List.of()
                : items.stream().map(OrderItemCustomerResponse::from).collect(Collectors.toList());
        Payment latestPayment = resolveReceiptPayment(orderId);
        return com.example.shop.dto.OrderReceiptResponse.from(order, latestPayment, customerItems, null);
    }

    private Payment resolveReceiptPayment(Long orderId) {
        if (paymentRepository == null || orderId == null) {
            return null;
        }
        List<Payment> payments = paymentRepository.findByOrderId(orderId);
        if (payments == null || payments.isEmpty()) {
            return null;
        }
        Payment fallback = null;
        for (Payment payment : payments) {
            if (payment == null) {
                continue;
            }
            if ("PAID".equalsIgnoreCase(payment.getStatus()) || "REFUNDED".equalsIgnoreCase(payment.getStatus())) {
                return payment;
            }
            if (fallback == null || (payment.getId() != null && (fallback.getId() == null || payment.getId() > fallback.getId()))) {
                fallback = payment;
            }
        }
        return fallback;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean updateOrderPaymentMethod(Long id, String paymentMethod) {
        if (id == null || id <= 0) {
            return false;
        }
        String normalizedMethod = trimToNull(paymentMethod);
        if (normalizedMethod == null) {
            return false;
        }
        boolean updated = orderRepository.updatePaymentMethodIfCurrent(id, "PENDING_PAYMENT", normalizedMethod) > 0;
        if (updated) {
            invalidateOrderReadCaches();
        }
        return updated;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public String switchOrderPaymentMethod(Long id, String paymentMethod) {
        if (id == null || id <= 0) {
            throw new IllegalArgumentException("Order ID must be positive");
        }
        String normalizedMethod = normalizeRequiredText(
                paymentMethod,
                "Payment method",
                runtimeConfig == null ? 40 : runtimeConfig.getInt("order.payment-method-max-chars", 40)
        );
        String canonicalMethod = resolveCanonicalCheckoutChannel(normalizedMethod);
        Order order = orderRepository.findById(id);
        if (order == null) {
            return null;
        }
        if (!"PENDING_PAYMENT".equals(order.getStatus())) {
            throw new IllegalStateException("Payment method can only be changed while order is pending payment");
        }
        String current = trimToNull(order.getPaymentMethod());
        if (current != null && current.equals(canonicalMethod)) {
            return canonicalMethod;
        }
        boolean updated = orderRepository.updatePaymentMethodIfCurrent(id, "PENDING_PAYMENT", canonicalMethod) > 0;
        if (!updated) {
            throw new IllegalStateException("Payment method can only be changed while order is pending payment");
        }
        invalidateOrderReadCaches();
        return canonicalMethod;
    }

    private String resolveCanonicalCheckoutChannel(String paymentMethod) {
        PaymentChannelConfig.Channel channelConfig = null;
        if (paymentChannelAvailabilityService != null) {
            channelConfig = paymentChannelAvailabilityService.requireAvailableForCheckout(paymentMethod);
        } else if (paymentChannelConfig != null) {
            channelConfig = paymentChannelConfig.requireEnabled(paymentMethod);
        }
        if (channelConfig != null && !channelConfig.getCode().isBlank()) {
            return channelConfig.getCode();
        }
        return paymentMethod.trim().toUpperCase(Locale.ROOT);
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean submitReturnShipment(Long id, Long userId, String returnTrackingNumber) {
        Order order = orderRepository.findById(id);
        if (order == null) {
            return false;
        }
        if (userId != null && !userId.equals(order.getUserId())) {
            throw new IllegalStateException("Order does not belong to this user");
        }
        if (!"RETURN_APPROVED".equals(order.getStatus())) {
            throw new IllegalStateException("Only approved return orders can submit return shipment");
        }
        String cleanedTrackingNumber = normalizeRequiredText(returnTrackingNumber, "Return tracking number", runtimeConfig.getInt("order.tracking-number-max-chars", 120));
        boolean updated = orderRepository.updateReturnTrackingIfCurrent(id, "RETURN_APPROVED", "RETURN_SHIPPED", cleanedTrackingNumber) > 0;
        if (updated) {
            invalidateOrderReadCaches();
            notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.returnShipped(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order),
                    cleanedTrackingNumber
            ));
        }
        return updated;
    }

    public boolean completeReturn(Long id) {
        return completeReturn(id, null);
    }

    public boolean completeReturn(Long id, String manualRefundReference) {
        // Commit RETURN_REFUNDING in a short transaction before calling the external
        // payment provider so DB locks are released and a rollback cannot erase the
        // crash-recovery state.
        ReturnRefundClaim claim = executeInNewTransaction(() -> claimOrderForReturnRefund(id));
        if (claim.outcome == ReturnRefundClaimOutcome.NOT_FOUND || claim.outcome == ReturnRefundClaimOutcome.FAILED) {
            return false;
        }
        if (claim.outcome == ReturnRefundClaimOutcome.ALREADY_RETURNED) {
            return true;
        }
        Order order = claim.order;
        if (isZeroPayableWithoutRefundablePayment(order)) {
            log.info("Completing zero-payable return without external payment refund: orderId={}, orderNo={}",
                    order.getId(), safeOrderNo(order));
            return executeInNewTransaction(() -> finalizeCompletedReturnRefund(order, null, null));
        }
        List<OrderItem> items = orderItemRepository == null ? List.of() : orderItemRepository.findByOrderId(order.getId());
        BigDecimal scopedReturnAmount = computeProportionalReturnRefundAmount(order, items);
        Payment refundedPayment = null;
        BigDecimal refundRequestAmount = scopedReturnAmount;
        if (!claim.transitionedToRefunding && scopedReturnAmount != null) {
            BigDecimal existingOrderRefunded = order.getRefundedAmount() == null
                    ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                    : order.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
            BigDecimal targetRefundedTotal = capRefundAmountToOrderTotal(
                    order,
                    existingOrderRefunded.add(scopedReturnAmount).setScale(2, RoundingMode.HALF_UP));
            Payment livePayment = findLivePaymentForReturnRecovery(order.getId());
            if (livePayment != null) {
                BigDecimal liveRefunded = livePayment.getRefundedAmount() == null
                        ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                        : livePayment.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
                if ("REFUNDED".equals(livePayment.getStatus())
                        || liveRefunded.compareTo(targetRefundedTotal) >= 0) {
                    log.info("Skipping duplicate partial-return provider refund during RETURN_REFUNDING recovery: orderId={}, paymentId={}, paymentStatus={}, liveRefunded={}, targetRefunded={}",
                            order.getId(), livePayment.getId(), livePayment.getStatus(), liveRefunded, targetRefundedTotal);
                    refundedPayment = livePayment;
                } else if (liveRefunded.compareTo(existingOrderRefunded) > 0) {
                    refundRequestAmount = targetRefundedTotal.subtract(liveRefunded).setScale(2, RoundingMode.HALF_UP);
                }
            }
        }
        if (refundedPayment == null) {
            try {
                if (refundRequestAmount != null) {
                    refundedPayment = refundService.refundPaidPayment(
                            order, order.getReturnReason(), manualRefundReference, refundRequestAmount);
                } else if (manualRefundReference != null) {
                    refundedPayment = refundService.refundPaidPayment(order, order.getReturnReason(), manualRefundReference);
                } else {
                    refundedPayment = refundService.refundPaidPayment(order, order.getReturnReason());
                }
            } catch (RuntimeException refundError) {
                if (claim.transitionedToRefunding
                        && (refundError instanceof IllegalArgumentException
                                || (refundService != null && refundService.isDeterministicRefundRejection(refundError)))) {
                    executeInNewTransaction(() -> {
                        orderRepository.markReturnRefundingIfCurrent(order.getId(), RETURN_REFUNDING, "RETURN_SHIPPED");
                        return null;
                    });
                    invalidateOrderReadCaches();
                }
                throw refundError;
            }
        }
        final Payment finalizedPayment = refundedPayment;
        return executeInNewTransaction(() -> finalizeCompletedReturnRefund(order, scopedReturnAmount, finalizedPayment));
    }

    private boolean isZeroPayableWithoutRefundablePayment(Order order) {
        if (order == null || order.getTotalAmount() == null || order.getTotalAmount().compareTo(BigDecimal.ZERO) > 0) {
            return false;
        }
        if (paymentRepository == null || order.getId() == null) {
            return true;
        }
        return paymentRepository.findLatestPaidByOrderId(order.getId()) == null
                && paymentRepository.findLatestReconcileRequiredByOrderId(order.getId()) == null;
    }

    private Payment findLivePaymentForReturnRecovery(Long orderId) {
        if (paymentRepository == null || orderId == null) {
            return null;
        }
        Payment payment = paymentRepository.findLatestPaidByOrderId(orderId);
        if (payment != null) {
            return payment;
        }
        payment = paymentRepository.findLatestReconcileRequiredByOrderId(orderId);
        if (payment != null) {
            return payment;
        }
        return paymentRepository.findLatestRefundedByOrderId(orderId);
    }

    private BigDecimal capRefundAmountToOrderTotal(Order order, BigDecimal amount) {
        if (amount == null) {
            return null;
        }
        BigDecimal scaled = amount.setScale(2, RoundingMode.HALF_UP);
        if (order != null && order.getTotalAmount() != null) {
            BigDecimal orderTotal = order.getTotalAmount().setScale(2, RoundingMode.HALF_UP);
            if (scaled.compareTo(orderTotal) > 0) {
                return orderTotal;
            }
        }
        return scaled;
    }

    private ReturnRefundClaim claimOrderForReturnRefund(Long id) {
        Order order = findOrderForUpdate(id);
        if (order == null) {
            return ReturnRefundClaim.of(ReturnRefundClaimOutcome.NOT_FOUND, null, false);
        }
        if (RETURN_REFUNDING.equals(order.getStatus())) {
            return ReturnRefundClaim.of(ReturnRefundClaimOutcome.READY, order, false);
        }
        if (!"RETURN_SHIPPED".equals(order.getStatus())) {
            throw new IllegalStateException("Only return-shipped orders can be completed");
        }
        int claimed = orderRepository.markReturnRefundingIfCurrent(id, "RETURN_SHIPPED", RETURN_REFUNDING);
        if (claimed == 0) {
            Order latest = orderRepository.findById(id);
            if (latest != null && "RETURNED".equals(latest.getStatus())) {
                return ReturnRefundClaim.of(ReturnRefundClaimOutcome.ALREADY_RETURNED, latest, false);
            }
            return ReturnRefundClaim.of(ReturnRefundClaimOutcome.FAILED, null, false);
        }
        invalidateOrderReadCaches();
        return ReturnRefundClaim.of(ReturnRefundClaimOutcome.READY, order, true);
    }

    private boolean finalizeCompletedReturnRefund(Order order, BigDecimal scopedReturnAmount, Payment refundedPayment) {
        Long id = order.getId();
        int updated;
        BigDecimal cumulativeRefunded = null;
        boolean fullyRefundedAfterSync = scopedReturnAmount == null;
        if (scopedReturnAmount != null) {
            BigDecimal existingRefunded = order.getRefundedAmount() == null
                    ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                    : order.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
            BigDecimal resolvedCumulative;
            if (refundedPayment != null
                    && "REFUNDED".equals(refundedPayment.getStatus())
                    && order.getTotalAmount() != null) {
                resolvedCumulative = order.getTotalAmount().setScale(2, RoundingMode.HALF_UP);
            } else if (refundedPayment != null && refundedPayment.getRefundedAmount() != null) {
                resolvedCumulative = refundedPayment.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
            } else {
                resolvedCumulative = existingRefunded.add(scopedReturnAmount).setScale(2, RoundingMode.HALF_UP);
            }
            cumulativeRefunded = capRefundAmountToOrderTotal(order, resolvedCumulative);
            if (order.getTotalAmount() != null
                    && cumulativeRefunded.compareTo(order.getTotalAmount().setScale(2, RoundingMode.HALF_UP)) >= 0) {
                fullyRefundedAfterSync = true;
            }
            updated = orderRepository.recordPartialRefund(id, RETURN_REFUNDING, "RETURNED", order.getReturnReason(), cumulativeRefunded);
        } else {
            updated = orderRepository.completeReturnAndRefundIfCurrent(id, RETURN_REFUNDING);
        }
        if (updated == 0) {
            Order latest = orderRepository.findById(id);
            if (latest != null && "RETURNED".equals(latest.getStatus())) {
                if (fullyRefundedAfterSync) {
                    releaseOrderCoupon(order);
                }
                return true;
            }
            throw new IllegalStateException("Return refund finalization failed");
        }
        List<OrderItem> items = orderItemRepository == null ? List.of() : orderItemRepository.findByOrderId(id);
        boolean allItemsReturned = areAllOrderItemsReturned(items);
        restoreStockForRefundOrReturn(items, allItemsReturned);
        if (fullyRefundedAfterSync) {
            releaseOrderCoupon(order);
        }
        invalidateOrderReadCaches();
        order.setStatus("RETURNED");
        if (cumulativeRefunded != null) {
            order.setRefundedAmount(cumulativeRefunded);
        }
        String returnStepKey = "return-" + order.getId()
                + (cumulativeRefunded == null ? "-full" : "-" + cumulativeRefunded.toPlainString());
        triggerLoyaltyClawbackAfterCommit(order, cumulativeRefunded, returnStepKey);
        notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.returnCompleted(
                OrderLifecycleNotificationCopy.resolveLocale(),
                safeOrderNo(order)
        ));
        return true;
    }

    public Payment refundOrder(Long id, String reason, boolean restock) {
        return refundOrder(id, reason, restock, null, null);
    }

    public Payment refundOrder(Long id, String reason, boolean restock, String manualRefundReference) {
        return refundOrder(id, reason, restock, manualRefundReference, null);
    }

    public Payment refundOrder(Long id, String reason, boolean restock, String manualRefundReference, BigDecimal amount) {
        BigDecimal normalizedAmount = RefundService.normalizeRequestedRefundAmount(amount);
        // Phase 1: short transaction to validate and durably commit RETURN_REFUNDING
        // before calling external providers so row locks are never held across HTTP.
        DirectRefundClaim claim = executeInNewTransaction(() -> claimOrderForDirectRefund(id, reason, normalizedAmount));
        if (claim.alreadyRefundedPayment != null) {
            return claim.alreadyRefundedPayment;
        }
        Order order = claim.order;
        Payment refundedPayment = null;
        BigDecimal refundRequestAmount = normalizedAmount;
        if (!claim.transitionedToRefunding && !claim.reconciliationRefund && normalizedAmount != null) {
            BigDecimal existingOrderRefunded = order.getRefundedAmount() == null
                    ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                    : order.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
            BigDecimal targetRefundedTotal = capRefundAmountToOrderTotal(
                    order,
                    existingOrderRefunded.add(normalizedAmount).setScale(2, RoundingMode.HALF_UP));
            Payment livePayment = findLivePaymentForReturnRecovery(order.getId());
            if (livePayment != null) {
                BigDecimal liveRefunded = livePayment.getRefundedAmount() == null
                        ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                        : livePayment.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
                if ("REFUNDED".equals(livePayment.getStatus())
                        || liveRefunded.compareTo(targetRefundedTotal) >= 0) {
                    log.info("Skipping duplicate partial direct provider refund during RETURN_REFUNDING recovery: orderId={}, paymentId={}, paymentStatus={}, liveRefunded={}, targetRefunded={}",
                            order.getId(), livePayment.getId(), livePayment.getStatus(), liveRefunded, targetRefundedTotal);
                    refundedPayment = livePayment;
                } else if (liveRefunded.compareTo(existingOrderRefunded) > 0) {
                    refundRequestAmount = targetRefundedTotal.subtract(liveRefunded).setScale(2, RoundingMode.HALF_UP);
                }
            }
        }
        if (refundedPayment == null) {
            try {
                refundedPayment = refundRequestAmount == null
                        ? refundService.refundPaidPayment(order, claim.cleanedReason, manualRefundReference)
                        : refundService.refundPaidPayment(order, claim.cleanedReason, manualRefundReference, refundRequestAmount);
            } catch (RuntimeException refundError) {
                if (claim.transitionedToRefunding
                        && (refundError instanceof IllegalArgumentException
                                || (refundService != null && refundService.isDeterministicRefundRejection(refundError)))) {
                    executeInNewTransaction(() -> {
                        orderRepository.markReturnRefundingIfCurrent(order.getId(), RETURN_REFUNDING, claim.previousStatus);
                        return null;
                    });
                    invalidateOrderReadCaches();
                }
                throw refundError;
            }
        }
        final Payment finalizedPayment = refundedPayment;
        // Phase 2: short transaction to finalize REFUNDED (or partial refund), restore stock, release coupon, and notify.
        return executeInNewTransaction(() -> finalizeDirectOrderRefund(
                order,
                claim.previousStatus,
                claim.reconciliationRefund,
                claim.cleanedReason,
                restock,
                normalizedAmount,
                finalizedPayment));
    }

    private String resolvePartialRefundRecoveryStatus(Order order) {
        if (order != null) {
            if (order.getCompletedAt() != null) {
                return "COMPLETED";
            }
            if (order.getReturnShippedAt() != null) {
                return "RETURNED";
            }
            if (order.getShippedAt() != null) {
                return "SHIPPED";
            }
        }
        return "PENDING_SHIPMENT";
    }

    private BigDecimal computeProportionalReturnRefundAmount(Order order, List<OrderItem> items) {
        if (order == null || order.getTotalAmount() == null || items == null || items.isEmpty()) {
            return null;
        }
        boolean hasItemSelection = false;
        BigDecimal allItemsSubtotal = BigDecimal.ZERO;
        BigDecimal returnedItemsSubtotal = BigDecimal.ZERO;
        for (OrderItem item : items) {
            if (item == null || item.getPrice() == null || item.getQuantity() == null || item.getQuantity() <= 0) {
                continue;
            }
            allItemsSubtotal = allItemsSubtotal.add(item.getPrice().multiply(BigDecimal.valueOf(item.getQuantity())));
            int returnedQty = item.getReturnedQuantity() == null ? 0 : item.getReturnedQuantity();
            if (returnedQty > 0) {
                hasItemSelection = true;
                int clampedQty = Math.min(returnedQty, item.getQuantity());
                returnedItemsSubtotal = returnedItemsSubtotal.add(item.getPrice().multiply(BigDecimal.valueOf(clampedQty)));
            }
        }
        if (!hasItemSelection || allItemsSubtotal.compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }
        if (returnedItemsSubtotal.compareTo(allItemsSubtotal) >= 0) {
            return null;
        }
        BigDecimal proportional = order.getTotalAmount()
                .multiply(returnedItemsSubtotal)
                .divide(allItemsSubtotal, 2, RoundingMode.HALF_UP);
        BigDecimal alreadyRefunded = order.getRefundedAmount() == null ? BigDecimal.ZERO : order.getRefundedAmount();
        BigDecimal remaining = order.getTotalAmount().subtract(alreadyRefunded).setScale(2, RoundingMode.HALF_UP);
        if (remaining.compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }
        BigDecimal capped = proportional.min(remaining);
        return capped.compareTo(remaining) >= 0 ? null : capped;
    }

    private boolean areAllOrderItemsReturned(List<OrderItem> items) {
        if (items == null || items.isEmpty()) {
            return true;
        }
        boolean hasItemScopedSelection = false;
        boolean allReturned = true;
        for (OrderItem item : items) {
            if (item == null || item.getQuantity() == null || item.getQuantity() <= 0) {
                continue;
            }
            int returnedQty = item.getReturnedQuantity() == null ? 0 : Math.max(0, item.getReturnedQuantity());
            if (returnedQty > 0) {
                hasItemScopedSelection = true;
            }
            if (returnedQty < item.getQuantity()) {
                allReturned = false;
            }
        }
        return !hasItemScopedSelection || allReturned;
    }

    private void restoreStockForRefundOrReturn(List<OrderItem> items) {
        restoreStockForRefundOrReturn(items, false);
    }

    private void restoreStockForRefundOrReturn(List<OrderItem> items, boolean includeUnreturnedOnFullRefund) {
        if (items == null || items.isEmpty()) {
            return;
        }
        boolean hasItemScopedReturn = items.stream()
                .anyMatch(item -> item != null && item.getReturnedQuantity() != null && item.getReturnedQuantity() > 0);
        List<OrderItem> deltaItems = new ArrayList<>();
        List<OrderItem> updatedOriginals = new ArrayList<>();
        List<Integer> nextRestockedTotals = new ArrayList<>();
        for (OrderItem item : items) {
            if (item == null || item.getProductId() == null || item.getQuantity() == null || item.getQuantity() <= 0) {
                continue;
            }
            int orderedQty = item.getQuantity();
            int alreadyRestocked = item.getRestockedQuantity() == null ? 0 : Math.max(0, item.getRestockedQuantity());
            int targetRestocked;
            if (hasItemScopedReturn && !includeUnreturnedOnFullRefund) {
                int returnedQty = item.getReturnedQuantity() == null ? 0 : Math.max(0, item.getReturnedQuantity());
                targetRestocked = Math.min(orderedQty, returnedQty);
            } else {
                targetRestocked = orderedQty;
            }
            int delta = Math.max(0, targetRestocked - alreadyRestocked);
            if (delta <= 0) {
                continue;
            }
            OrderItem copy = new OrderItem();
            copy.setId(item.getId());
            copy.setOrderId(item.getOrderId());
            copy.setProductId(item.getProductId());
            copy.setQuantity(delta);
            copy.setStockUnitsPerQuantity(item.getStockUnitsPerQuantity());
            copy.setSelectedSpecs(item.getSelectedSpecs());
            deltaItems.add(copy);
            updatedOriginals.add(item);
            nextRestockedTotals.add(alreadyRestocked + delta);
        }
        if (deltaItems.isEmpty()) {
            return;
        }
        restoreStock(deltaItems);
        for (int i = 0; i < updatedOriginals.size(); i++) {
            OrderItem original = updatedOriginals.get(i);
            int nextTotal = nextRestockedTotals.get(i);
            original.setRestockedQuantity(nextTotal);
            if (original.getId() != null && orderItemRepository != null) {
                orderItemRepository.updateRestockedQuantity(original.getId(), nextTotal);
            }
        }
    }

    private void restoreUnrestockedStock(List<OrderItem> items) {
        restoreStockForRefundOrReturn(items, true);
    }

    private DirectRefundClaim claimOrderForDirectRefund(Long id, String reason, BigDecimal requestedAmount) {
        Order order = findOrderForUpdate(id);
        if (order == null) {
            throw new IllegalArgumentException("Order not found");
        }
        Set<String> refundableStatuses = Set.of(
                "PENDING_SHIPMENT",
                "SHIPPED",
                "COMPLETED",
                "RETURN_REQUESTED",
                "RETURN_APPROVED",
                "RETURN_SHIPPED",
                RETURN_REFUNDING,
                "RETURNED"
        );
        if ("REFUNDED".equals(order.getStatus())) {
            Payment refunded = paymentRepository.findLatestRefundedByOrderId(order.getId());
            if (refunded != null) {
                if (requestedAmount != null) {
                    throw new IllegalStateException("Order has already been fully refunded");
                }
                releaseOrderCoupon(order);
                return DirectRefundClaim.alreadyRefunded(refunded);
            }
            throw new IllegalStateException("Order is marked refunded but no refunded payment was found");
        }
        if ("RETURNED".equals(order.getStatus())) {
            Payment refunded = paymentRepository.findLatestRefundedByOrderId(order.getId());
            if (refunded != null) {
                if (requestedAmount != null) {
                    throw new IllegalStateException("Order has already been fully refunded");
                }
                releaseOrderCoupon(order);
                return DirectRefundClaim.alreadyRefunded(refunded);
            }
            BigDecimal totalAmount = order.getTotalAmount();
            BigDecimal alreadyRefunded = order.getRefundedAmount();
            if (totalAmount != null
                    && totalAmount.compareTo(BigDecimal.ZERO) > 0
                    && alreadyRefunded != null
                    && alreadyRefunded.compareTo(totalAmount) >= 0) {
                if (requestedAmount != null) {
                    throw new IllegalStateException("Order has already been fully refunded");
                }
                throw new IllegalStateException("Order is marked refunded but no refunded payment was found");
            }
        }
        boolean reconciliationRefund = isReconciliationRefund(order);
        if (!refundableStatuses.contains(order.getStatus()) && !reconciliationRefund) {
            throw new IllegalStateException("Order is not refundable in current status: " + order.getStatus());
        }
        String previousStatus = order.getStatus();
        if (ACTIVE_RETURN_STATUSES.contains(previousStatus) && orderItemRepository != null) {
            List<OrderItem> lines = orderItemRepository.findByOrderId(id);
            if (!areAllOrderItemsReturned(lines)) {
                if (order.getTotalAmount() == null || lines.stream().anyMatch(line -> line.getPrice() == null)) {
                    throw new IllegalStateException("Cannot verify partial return prices");
                }
                BigDecimal limit = computeProportionalReturnRefundAmount(order, lines);
                if (limit == null) {
                    limit = order.getTotalAmount().subtract(normalizeMoney(order.getRefundedAmount()));
                }
                if (requestedAmount == null || requestedAmount.compareTo(limit) > 0) {
                    throw new IllegalArgumentException("Partial return requires an explicit amount within the requested items' refund limit");
                }
            }
        }
        String cleanedReason = normalizeOptionalText(
                reason,
                "Refund reason",
                runtimeConfig == null ? 500 : runtimeConfig.getInt("order.return-reason-max-chars", 500));
        boolean transitionedToRefunding = false;
        if (!RETURN_REFUNDING.equals(previousStatus) && !reconciliationRefund) {
            int claimed = orderRepository.markReturnRefundingIfCurrent(order.getId(), previousStatus, RETURN_REFUNDING);
            if (claimed == 0) {
                Order latest = orderRepository.findById(order.getId());
                if (latest != null && ("REFUNDED".equals(latest.getStatus()) || "RETURNED".equals(latest.getStatus()))) {
                    releaseOrderCoupon(order);
                    Payment refunded = paymentRepository.findLatestRefundedByOrderId(order.getId());
                    if (refunded != null) {
                        return DirectRefundClaim.alreadyRefunded(refunded);
                    }
                }
                throw new IllegalStateException("Order refund claim failed");
            }
            transitionedToRefunding = true;
            invalidateOrderReadCaches();
        }
        return DirectRefundClaim.claimed(order, previousStatus, reconciliationRefund, transitionedToRefunding, cleanedReason);
    }

    private Payment finalizeDirectOrderRefund(Order order,
                                              String previousStatus,
                                              boolean reconciliationRefund,
                                              String cleanedReason,
                                              boolean restock,
                                              BigDecimal requestedAmount,
                                              Payment refundedPayment) {
        String finalizeFromStatus = reconciliationRefund ? previousStatus : RETURN_REFUNDING;
        boolean partialRefund = requestedAmount != null
                && refundedPayment != null
                && !"REFUNDED".equals(refundedPayment.getStatus());
        if (partialRefund) {
            String nextStatus = reconciliationRefund
                    ? previousStatus
                    : ("RETURN_SHIPPED".equals(previousStatus)
                            ? "RETURNED"
                            : (RETURN_REFUNDING.equals(previousStatus)
                                    ? resolvePartialRefundRecoveryStatus(order)
                                    : previousStatus));
            BigDecimal existingOrderRefunded = order.getRefundedAmount() == null ? BigDecimal.ZERO : order.getRefundedAmount();
            BigDecimal cumulativeRefunded = refundedPayment.getRefundedAmount() != null
                    ? refundedPayment.getRefundedAmount()
                    : existingOrderRefunded.add(requestedAmount).setScale(2, RoundingMode.HALF_UP);
            int updated = orderRepository.recordPartialRefund(
                    order.getId(), finalizeFromStatus, nextStatus, cleanedReason, cumulativeRefunded);
            if (updated == 0) {
                throw new IllegalStateException("Order partial refund finalization failed");
            }
            if (restock) {
                List<OrderItem> items = orderItemRepository.findByOrderId(order.getId());
                boolean hasItemScopedReturn = items != null && items.stream()
                        .anyMatch(item -> item != null && item.getReturnedQuantity() != null && item.getReturnedQuantity() > 0);
                if (hasItemScopedReturn) {
                    restoreStockForRefundOrReturn(items, false);
                }
            }
            invalidateOrderReadCaches();
            order.setStatus(nextStatus);
            order.setRefundedAmount(cumulativeRefunded);
            String partialStepKey = "refund-"
                    + (refundedPayment != null && refundedPayment.getId() != null ? refundedPayment.getId() : order.getId())
                    + "-" + cumulativeRefunded.setScale(2, RoundingMode.HALF_UP).toPlainString();
            triggerLoyaltyClawbackAfterCommit(order, cumulativeRefunded, partialStepKey);
            notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.orderRefunded(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order)
            ));
            return refundedPayment;
        }
        // A late capture may have used an earlier quote. Record the actual payment, not the revised order total.
        int updated = reconciliationRefund && refundedPayment != null && refundedPayment.getAmount() != null
                ? orderRepository.recordPartialRefund(order.getId(), finalizeFromStatus, "REFUNDED", cleanedReason, refundedPayment.getAmount())
                : orderRepository.markRefunded(order.getId(), finalizeFromStatus, cleanedReason);
        if (updated == 0) {
            Order latest = orderRepository.findById(order.getId());
            if (latest != null && ("REFUNDED".equals(latest.getStatus()) || "RETURNED".equals(latest.getStatus()))) {
                releaseOrderCoupon(order);
                Payment existingRefunded = paymentRepository.findLatestRefundedByOrderId(order.getId());
                if (existingRefunded != null) {
                    return existingRefunded;
                }
                return refundedPayment;
            }
            throw new IllegalStateException("Order refund finalization failed");
        }
        boolean shouldRestock = shouldRestockRefundStatus(previousStatus, restock);
        if (shouldRestock) {
            List<OrderItem> items = orderItemRepository.findByOrderId(order.getId());
            if (("PENDING_PAYMENT".equals(previousStatus) || "PENDING_SHIPMENT".equals(previousStatus))
                    && seckillService != null) {
                seckillService.releaseClaimForOrder(order.getId());
            }
            // A partial return can exhaust the monetary balance without returning every unit.
            restoreStockForRefundOrReturn(items, !ACTIVE_RETURN_STATUSES.contains(previousStatus));
        } else {
            log.warn(
                    "Refund completed without stock restoration: orderId={}, orderNo={}, status={}, requestedRestock={}",
                    order.getId(),
                    safeOrderNo(order),
                    previousStatus,
                    restock
            );
        }
        releaseOrderCoupon(order);
        invalidateOrderReadCaches();
        order.setStatus("REFUNDED");
        String fullStepKey = "refund-"
                + (refundedPayment != null && refundedPayment.getId() != null ? refundedPayment.getId() : order.getId())
                + "-full";
        triggerLoyaltyClawbackAfterCommit(order, null, fullStepKey);
        notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.orderRefunded(
                OrderLifecycleNotificationCopy.resolveLocale(),
                safeOrderNo(order)
        ));
        return refundedPayment;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean finalizeExternalProviderRefund(Long orderId,
                                                  BigDecimal refundedAmount,
                                                  String refundReference,
                                                  String eventLabel) {
        if (orderId == null || orderId <= 0) {
            return false;
        }
        Order order = findOrderForUpdate(orderId);
        if (order == null) {
            log.warn("External provider refund ignored because order was not found: orderId={}, ref={}",
                    orderId, refundReference);
            return false;
        }
        String currentStatus = order.getStatus();
        if ("REFUNDED".equals(currentStatus)) {
            releaseOrderCoupon(order);
            return true;
        }
        BigDecimal total = order.getTotalAmount() == null
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : order.getTotalAmount().setScale(2, RoundingMode.HALF_UP);
        BigDecimal alreadyRefunded = order.getRefundedAmount() == null
                ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
                : order.getRefundedAmount().setScale(2, RoundingMode.HALF_UP);
        BigDecimal effectiveTotalRefunded = (refundedAmount == null || refundedAmount.compareTo(total) >= 0)
                ? total
                : refundedAmount.setScale(2, RoundingMode.HALF_UP).max(alreadyRefunded);
        BigDecimal incrementalRefund = effectiveTotalRefunded.subtract(alreadyRefunded)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        boolean fullRefund = total.compareTo(BigDecimal.ZERO) <= 0
                || effectiveTotalRefunded.compareTo(total) >= 0;
        String cleanedReason = normalizeOptionalText(
                firstNonBlank(eventLabel, "External provider refund"),
                "Refund reason",
                runtimeConfig == null ? 500 : runtimeConfig.getInt("order.return-reason-max-chars", 500));
        String stepKey = "ext-" + (isBlank(refundReference) ? "refund" : refundReference.trim());

        if ("RETURNED".equals(currentStatus)) {
            if (effectiveTotalRefunded.compareTo(alreadyRefunded) <= 0) {
                if (fullRefund) {
                    releaseOrderCoupon(order);
                }
                return true;
            }
            String targetStatus = fullRefund ? "REFUNDED" : "RETURNED";
            int updated = fullRefund
                    ? orderRepository.markRefunded(order.getId(), currentStatus, cleanedReason)
                    : orderRepository.recordPartialRefund(
                            order.getId(), currentStatus, targetStatus, cleanedReason, effectiveTotalRefunded);
            if (updated == 0) {
                log.warn("External provider refund failed to update RETURNED order: orderId={}, targetStatus={}, refundedAmount={}",
                        order.getId(), targetStatus, effectiveTotalRefunded);
                return false;
            }
            if (fullRefund) {
                releaseOrderCoupon(order);
            }
            invalidateOrderReadCaches();
            order.setStatus(targetStatus);
            order.setRefundedAmount(effectiveTotalRefunded);
            triggerLoyaltyClawbackAfterCommit(order, fullRefund ? null : effectiveTotalRefunded, stepKey);
            raiseExternalRefundReconciliationAlert(
                    "WARNING",
                    fullRefund
                            ? "External provider refund completed remaining balance on RETURNED order"
                            : "Additional partial external provider refund recorded on RETURNED order",
                    order,
                    targetStatus,
                    effectiveTotalRefunded,
                    refundReference,
                    eventLabel);
            log.info("Finalized external provider refund on RETURNED order: orderId={}, orderNo={}, nextStatus={}, refundedAmount={}, ref={}",
                    order.getId(), safeOrderNo(order), targetStatus, effectiveTotalRefunded, refundReference);
            return true;
        }

        if ("CANCELLED".equals(currentStatus)) {
            if (incrementalRefund.compareTo(BigDecimal.ZERO) > 0) {
                orderRepository.recordPartialRefund(order.getId(), currentStatus, currentStatus, cleanedReason, effectiveTotalRefunded);
                order.setRefundedAmount(effectiveTotalRefunded);
            }
            releaseOrderCoupon(order);
            invalidateOrderReadCaches();
            return true;
        }

        boolean hasShipmentOrReturnHistory = order.getShippedAt() != null
                || order.getReturnRequestedAt() != null
                || order.getReturnApprovedAt() != null
                || order.getReturnShippedAt() != null
                || !isBlank(order.getReturnTrackingNumber());
        boolean preShipment = ("PENDING_PAYMENT".equals(currentStatus) || "PENDING_SHIPMENT".equals(currentStatus))
                && !hasShipmentOrReturnHistory;

        // Replayed or out-of-order cumulative totals must not overwrite the reason,
        // refund timestamp or loyalty history. Still finish an outstanding pre-shipment transition.
        if (incrementalRefund.signum() == 0 && !(preShipment && fullRefund)) {
            return true;
        }

        if (preShipment) {
            if (fullRefund) {
                int updated = orderRepository.markRefunded(order.getId(), currentStatus, cleanedReason);
                if (updated == 0) {
                    Order latest = orderRepository.findById(order.getId());
                    if (latest != null && ("REFUNDED".equals(latest.getStatus()) || "RETURNED".equals(latest.getStatus()))) {
                        releaseOrderCoupon(order);
                        return true;
                    }
                    log.warn("External provider refund failed to mark pre-shipment order refunded: orderId={}, status={}",
                            order.getId(), currentStatus);
                    return false;
                }
                List<OrderItem> items = orderItemRepository.findByOrderId(order.getId());
                if (("PENDING_PAYMENT".equals(currentStatus) || "PENDING_SHIPMENT".equals(currentStatus))
                        && seckillService != null) {
                    seckillService.releaseClaimForOrder(order.getId());
                }
                restoreStockForRefundOrReturn(items, true);
                releaseOrderCoupon(order);
                invalidateOrderReadCaches();
                order.setStatus("REFUNDED");
                order.setRefundedAmount(total);
                triggerLoyaltyClawbackAfterCommit(order, null, stepKey);
                notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.orderRefunded(
                        OrderLifecycleNotificationCopy.resolveLocale(),
                        safeOrderNo(order)
                ));
                log.info("Finalized pre-shipment external provider refund: orderId={}, orderNo={}, previousStatus={}, ref={}",
                        order.getId(), safeOrderNo(order), currentStatus, refundReference);
                return true;
            }
            int updated = orderRepository.recordPartialRefund(
                    order.getId(), currentStatus, currentStatus, cleanedReason, effectiveTotalRefunded);
            if (updated == 0) {
                return false;
            }
            invalidateOrderReadCaches();
            order.setRefundedAmount(effectiveTotalRefunded);
            if (incrementalRefund.compareTo(BigDecimal.ZERO) > 0) {
                triggerLoyaltyClawbackAfterCommit(order, effectiveTotalRefunded, stepKey);
            }
            raiseExternalRefundReconciliationAlert(
                    "WARNING",
                    "Partial external provider refund on pre-shipment order",
                    order,
                    currentStatus,
                    effectiveTotalRefunded,
                    refundReference,
                    eventLabel);
            return true;
        }

        // Post-shipment or in-flight return/refunding statuses: record refunded_amount without auto-restock
        // or overwriting RETURN_REFUNDING -> REFUNDED, claw back loyalty cumulatively, and raise admin alert.
        int updated = orderRepository.recordPartialRefund(
                order.getId(), currentStatus, currentStatus, cleanedReason, effectiveTotalRefunded);
        if (updated == 0) {
            log.warn("External provider refund failed to record refunded_amount on post-shipment/return order: orderId={}, status={}",
                    order.getId(), currentStatus);
            return false;
        }
        invalidateOrderReadCaches();
        order.setRefundedAmount(effectiveTotalRefunded);
        triggerLoyaltyClawbackAfterCommit(order, fullRefund ? null : effectiveTotalRefunded, stepKey);
        raiseExternalRefundReconciliationAlert(
                RETURN_REFUNDING.equals(currentStatus) ? "WARNING" : "ERROR",
                RETURN_REFUNDING.equals(currentStatus)
                        ? "External provider refund arrived during in-flight return/refund finalization"
                        : "External provider refund on post-shipment order requires reconciliation",
                order,
                currentStatus,
                effectiveTotalRefunded,
                refundReference,
                eventLabel);
        log.warn("Recorded external provider refund on post-shipment/return order without auto-restock: orderId={}, orderNo={}, status={}, refundedAmount={}, ref={}",
                order.getId(), safeOrderNo(order), currentStatus, effectiveTotalRefunded, refundReference);
        return true;
    }

    private void raiseExternalRefundReconciliationAlert(String severity,
                                                        String title,
                                                        Order order,
                                                        String orderStatus,
                                                        BigDecimal refundedAmount,
                                                        String refundReference,
                                                        String eventLabel) {
        if (systemAlertService == null || order == null) {
            return;
        }
        String orderNo = safeOrderNo(order);
        String message = "Order " + orderNo + " (status=" + orderStatus + ") received external provider refund ("
                + firstNonBlank(eventLabel, "provider webhook")
                + ", ref=" + firstNonBlank(refundReference, "unknown")
                + ", refundedAmount=" + refundedAmount
                + "). Review return/shipment and inventory reconciliation.";
        String fingerprint = "external-refund:reconcile:order:" + order.getId();
        String metadata = "orderId=" + order.getId()
                + ",orderNo=" + orderNo
                + ",status=" + orderStatus
                + ",refundedAmount=" + refundedAmount
                + ",refundReference=" + firstNonBlank(refundReference, "unknown");
        systemAlertService.recordSecurityEvent(severity, "PAYMENT_RECONCILIATION", title, message, fingerprint, metadata);
    }

    private <T> T executeInNewTransaction(Supplier<T> action) {
        if (transactionManager == null) {
            return action.get();
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template.execute(status -> action.get());
    }

    private enum ReturnRefundClaimOutcome {
        READY,
        NOT_FOUND,
        ALREADY_RETURNED,
        FAILED
    }

    private static final class ReturnRefundClaim {
        private final ReturnRefundClaimOutcome outcome;
        private final Order order;
        private final boolean transitionedToRefunding;

        private ReturnRefundClaim(ReturnRefundClaimOutcome outcome, Order order, boolean transitionedToRefunding) {
            this.outcome = outcome;
            this.order = order;
            this.transitionedToRefunding = transitionedToRefunding;
        }

        private static ReturnRefundClaim of(ReturnRefundClaimOutcome outcome, Order order, boolean transitionedToRefunding) {
            return new ReturnRefundClaim(outcome, order, transitionedToRefunding);
        }
    }

    private static final class DirectRefundClaim {
        private final Payment alreadyRefundedPayment;
        private final Order order;
        private final String previousStatus;
        private final boolean reconciliationRefund;
        private final boolean transitionedToRefunding;
        private final String cleanedReason;

        private DirectRefundClaim(Payment alreadyRefundedPayment,
                                  Order order,
                                  String previousStatus,
                                  boolean reconciliationRefund,
                                  boolean transitionedToRefunding,
                                  String cleanedReason) {
            this.alreadyRefundedPayment = alreadyRefundedPayment;
            this.order = order;
            this.previousStatus = previousStatus;
            this.reconciliationRefund = reconciliationRefund;
            this.transitionedToRefunding = transitionedToRefunding;
            this.cleanedReason = cleanedReason;
        }

        private static DirectRefundClaim alreadyRefunded(Payment payment) {
            return new DirectRefundClaim(payment, null, null, false, false, null);
        }

        private static DirectRefundClaim claimed(Order order,
                                                 String previousStatus,
                                                 boolean reconciliationRefund,
                                                 boolean transitionedToRefunding,
                                                 String cleanedReason) {
            return new DirectRefundClaim(null, order, previousStatus, reconciliationRefund, transitionedToRefunding, cleanedReason);
        }
    }

    public boolean shouldRestockRefund(Order order, boolean requestedRestock) {
        return shouldRestockRefundStatus(order == null ? null : order.getStatus(), requestedRestock);
    }

    private boolean shouldRestockRefundStatus(String rawStatus, boolean requestedRestock) {
        String status = trimToNull(rawStatus);
        if ("CANCELLED".equals(status)) {
            return false;
        }
        if (requestedRestock) {
            return true;
        }
        // Pre-shipment orders never left the warehouse, so restocking them prevents
        // orphaned inventory even when restock is omitted; post-shipment/return
        // statuses must respect an explicit restock=false (e.g. damaged/perishable goods).
        return "PENDING_PAYMENT".equals(status)
                || "PENDING_SHIPMENT".equals(status);
    }

    private boolean isReconciliationRefund(Order order) {
        if (order == null || !RECONCILIATION_REFUNDABLE_STATUSES.contains(order.getStatus())) {
            return false;
        }
        if (paymentRepository.findLatestReconcileRequiredByOrderId(order.getId()) != null) {
            return true;
        }
        Payment latest = paymentRepository.findLatestByOrderId(order.getId());
        return latest != null && "REFUNDING".equals(latest.getStatus());
    }

    private void releaseOrderCoupon(Order order) {
        if (order != null && couponService != null) {
            couponService.releaseUsedCoupon(order.getUserCouponId(), order.getId());
        }
    }

    private void restoreStock(OrderItem item) {
        restoreStock(Collections.singletonList(item));
    }

    private void restoreStock(List<OrderItem> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        Map<Long, List<OrderItem>> simpleItemsByProductId = new LinkedHashMap<>();
        Map<Long, List<OrderItem>> variantItemsByProductId = new LinkedHashMap<>();
        for (OrderItem item : items) {
            if (!isRestorableStockItem(item)) {
                continue;
            }
            Map<Long, List<OrderItem>> target = isBlank(item.getSelectedSpecs())
                    ? simpleItemsByProductId
                    : variantItemsByProductId;
            target.computeIfAbsent(item.getProductId(), ignored -> new ArrayList<>()).add(item);
        }
        Set<Long> restockedFromZeroIds = new LinkedHashSet<>();
        pendingRestockedFromZeroProductIds.set(restockedFromZeroIds);
        try {
            restoreSimpleProductStock(simpleItemsByProductId);
            restoreVariantProductStock(variantItemsByProductId);
        } finally {
            pendingRestockedFromZeroProductIds.remove();
        }
        Set<Long> restoredIds = new HashSet<>();
        restoredIds.addAll(simpleItemsByProductId.keySet());
        restoredIds.addAll(variantItemsByProductId.keySet());
        evictProductCachesAfterCommit(restoredIds);
        notifyRestockedProductsAfterCommit(restockedFromZeroIds);
    }

    private void recordRestockedFromZeroProductId(Long productId) {
        if (productId == null || productId <= 0) {
            return;
        }
        Set<Long> collector = pendingRestockedFromZeroProductIds.get();
        if (collector != null) {
            collector.add(productId);
        }
    }

    private void evictProductCachesAfterCommit(java.util.Collection<Long> productIds) {
        if (productService == null || productIds == null || productIds.isEmpty()) {
            return;
        }
        List<Long> idsSnapshot = new ArrayList<>(productIds);
        runAfterCommit(() -> productService.evictProductCaches(idsSnapshot));
    }

    private void notifyRestockedProductsAfterCommit(java.util.Collection<Long> restockedProductIds) {
        if (stockAlertService == null || restockedProductIds == null || restockedProductIds.isEmpty()) {
            return;
        }
        List<Long> idsSnapshot = new ArrayList<>(restockedProductIds);
        runAfterCommit(() -> {
            try {
                stockAlertService.notifyRestockedProducts(idsSnapshot);
            } catch (RuntimeException ex) {
                log.warn("Failed to notify stock alerts after order restock for products {}: {}",
                        idsSnapshot, ex.getMessage());
            }
        });
    }

    private boolean isRestorableStockItem(OrderItem item) {
        if (item == null || item.getProductId() == null || item.getQuantity() == null || item.getQuantity() <= 0) {
            return false;
        }
        return true;
    }

    private void restoreSimpleProductStock(Map<Long, List<OrderItem>> itemsByProductId) {
        for (Map.Entry<Long, List<OrderItem>> entry : itemsByProductId.entrySet()) {
            int totalQuantity = entry.getValue().stream()
                    .map(OrderItem::getQuantity)
                    .reduce(0, Integer::sum);
            int updated = productRepository.increaseStock(entry.getKey(), totalQuantity);
            if (updated <= 0) {
                logMissingStockRestorationItems(entry.getValue());
            } else if (totalQuantity > 0 && (inventoryStockLedgerService != null || stockAlertService != null)) {
                Integer freshStock = resolveRestockedScalarStock(entry.getKey(), totalQuantity);
                int stockAfter = freshStock != null ? freshStock : totalQuantity;
                int stockBefore = Math.max(0, stockAfter - totalQuantity);
                if (stockBefore <= 0 && stockAfter > 0) {
                    recordRestockedFromZeroProductId(entry.getKey());
                }
                if (inventoryStockLedgerService != null) {
                    recordStockLedgerSafely(
                            entry.getKey(),
                            "ORDER_RESTOCK",
                            totalQuantity,
                            stockBefore,
                            stockAfter,
                            "ORDER",
                            firstOrderId(entry.getValue()),
                            "SYSTEM",
                            "Order cancel/return/refund restock");
                }
            }
        }
    }

    private Integer resolveRestockedScalarStock(Long productId, int fallbackQuantity) {
        Optional<Integer> stockOpt = productRepository.findStockById(productId);
        if (stockOpt != null && stockOpt.isPresent()) {
            return stockOpt.get();
        }
        Optional<Product> productOpt = productRepository.findById(productId);
        if (productOpt != null && productOpt.isPresent() && productOpt.get().getStock() != null) {
            return productOpt.get().getStock();
        }
        return fallbackQuantity;
    }

    private void restoreVariantProductStock(Map<Long, List<OrderItem>> itemsByProductId) {
        Map<Long, Product> productsById = loadProductsForStockRestoration(itemsByProductId.keySet());
        for (Map.Entry<Long, List<OrderItem>> entry : itemsByProductId.entrySet()) {
            Product product = productsById.get(entry.getKey());
            if (product == null) {
                logMissingStockRestorationItems(entry.getValue());
                continue;
            }
            Integer available = product.getStock() == null
                    ? ProductVariantService.resolveTotalSellableStock(product) : product.getStock();
            int stockBefore = available == null ? 0 : available;
            int totalScalarUnits = 0;
            for (OrderItem item : entry.getValue()) {
                int unitsPerQuantity = item.getStockUnitsPerQuantity() != null
                        ? item.getStockUnitsPerQuantity()
                        : Math.max(1, productVariantService.resolveStockUnitsPerQuantity(product, item.getSelectedSpecs()));
                int scalarUnits = Math.multiplyExact(item.getQuantity(), unitsPerQuantity);
                boolean restoredVariantStock = productVariantService.increaseVariantStockUnits(
                        product, item.getSelectedSpecs(), scalarUnits);
                totalScalarUnits = Math.addExact(totalScalarUnits, scalarUnits);
                if (product.getStock() != null) {
                    product.setStock(Math.addExact(product.getStock(), scalarUnits));
                } else if (!restoredVariantStock) {
                    product.setStock(scalarUnits);
                }
            }
            productRepository.save(product);
            if (totalScalarUnits > 0) {
                int stockAfter = product.getStock() == null ? Math.addExact(stockBefore, totalScalarUnits) : product.getStock();
                if (stockBefore <= 0 && stockAfter > 0) {
                    recordRestockedFromZeroProductId(product.getId());
                }
                recordStockLedgerSafely(
                        product.getId(),
                        "ORDER_RESTOCK",
                        totalScalarUnits,
                        stockBefore,
                        stockAfter,
                        "ORDER",
                        firstOrderId(entry.getValue()),
                        "SYSTEM",
                        "Order cancel/return/refund restock");
            }
        }
    }

    private String firstOrderId(List<OrderItem> items) {
        if (items == null) {
            return null;
        }
        for (OrderItem item : items) {
            if (item != null && item.getOrderId() != null) {
                return String.valueOf(item.getOrderId());
            }
        }
        return null;
    }

    private void recordStockLedgerSafely(Long productId,
                                         String eventType,
                                         int delta,
                                         int stockBefore,
                                         int stockAfter,
                                         String referenceType,
                                         String referenceId,
                                         String actorName,
                                         String reason) {
        if (inventoryStockLedgerService == null || productId == null || delta == 0) {
            return;
        }
        try {
            inventoryStockLedgerService.recordMovement(
                    productId, eventType, delta, stockBefore, stockAfter, referenceType, referenceId, actorName, reason);
        } catch (RuntimeException ex) {
            log.warn("Failed to record stock ledger movement for productId={}, eventType={}: {}",
                    productId, eventType, ex.getMessage());
        }
    }

    private Map<Long, Product> loadProductsForStockRestoration(Set<Long> productIds) {
        List<Long> normalizedIds = productIds == null
                ? List.of()
                : productIds.stream()
                        .filter(id -> id != null && id > 0)
                        .distinct()
                        .sorted()
                        .collect(Collectors.toList());
        if (normalizedIds.isEmpty()) {
            return Map.of();
        }
        if (normalizedIds.size() == 1) {
            Product product = findProductForStockRestoration(normalizedIds.get(0));
            return product == null ? Map.of() : Map.of(product.getId(), product);
        }

        Map<Long, Product> productsById = new LinkedHashMap<>();
        List<Product> lockedProducts = productRepository.findAllByIdForUpdate(normalizedIds);
        if (lockedProducts != null) {
            lockedProducts.stream()
                    .filter(product -> product != null && product.getId() != null)
                    .forEach(product -> productsById.put(product.getId(), product));
        }
        List<Long> missingIds = normalizedIds.stream()
                .filter(id -> !productsById.containsKey(id))
                .collect(Collectors.toList());
        if (!missingIds.isEmpty()) {
            List<Product> fallbackProducts = productRepository.findAllById(missingIds);
            if (fallbackProducts != null) {
                fallbackProducts.stream()
                        .filter(product -> product != null && product.getId() != null)
                        .forEach(product -> productsById.putIfAbsent(product.getId(), product));
            }
        }
        return productsById;
    }

    private Product findProductForStockRestoration(Long productId) {
        Product product = productRepository.findByIdForUpdate(productId);
        if (product == null) {
            Optional<Product> productOpt = productRepository.findById(productId);
            if (productOpt.isPresent()) {
                product = productOpt.get();
            }
        }
        return product;
    }

    private void logMissingStockRestorationItems(List<OrderItem> items) {
        for (OrderItem item : items) {
            log.warn(
                    "Stock restoration skipped because product was not found: productId={}, orderItemId={}, quantity={}",
                    item.getProductId(),
                    item.getId(),
                    item.getQuantity()
            );
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean shipOrder(Long id, String trackingNumber) {
        return shipOrder(id, trackingNumber, null);
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean shipOrder(Long id, String trackingNumber, String trackingCarrierCode) {
        Order order = orderRepository.findById(id);
        if (order == null) {
            return false;
        }
        int trackingMaxChars = runtimeConfig == null ? 120 : runtimeConfig.getInt("order.tracking-number-max-chars", 120);
        String cleanedTrackingNumber = normalizeRequiredText(trackingNumber, "Tracking number", trackingMaxChars);
        String carrierCode = trackingCarrierCode == null ? null : trackingCarrierCode.trim();
        String carrierName = null;
        if (carrierCode != null && !carrierCode.isEmpty()) {
            if (logisticsCarrierService == null) {
                throw new IllegalArgumentException("Carrier is not configured");
            }
            LogisticsCarrier carrier = logisticsCarrierService.findByTrackingCode(carrierCode)
                    .orElseThrow(() -> new IllegalArgumentException("Carrier is not configured"));
            if (!"ACTIVE".equals(carrier.getStatus())) {
                throw new IllegalArgumentException("Carrier is disabled");
            }
            carrierCode = carrier.getTrackingCode();
            carrierName = carrier.getName();
        }
        assertNextStatus(order.getStatus(), "SHIPPED");
        boolean updated = orderRepository.updateShipping(id, order.getStatus(), "SHIPPED", cleanedTrackingNumber, carrierCode, carrierName) > 0;
        if (updated) {
            invalidateOrderReadCaches();
            order.setStatus("SHIPPED");
            order.setTrackingNumber(cleanedTrackingNumber);
            order.setTrackingCarrierCode(carrierCode);
            order.setTrackingCarrierName(trimToNull(carrierName));
            notifyLifecycle(order, "DELIVERY", OrderLifecycleNotificationCopy.orderShipped(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order),
                    cleanedTrackingNumber,
                    trimToNull(carrierName)
            ));
        }
        return updated;
    }

    /**
     * 1-Click server-side "Buy Again / Reorder":
     * Batch-loads order items & live products, adds all purchasable lines to the owner's cart
     * (clamping qty to live available stock & line cap), and returns a structured diff summary.
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> reorderOrder(Long orderId, Long userId) {
        return executeOrPreviewReorder(orderId, userId, true);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> previewReorderOrder(Long orderId, Long userId) {
        return executeOrPreviewReorder(orderId, userId, false);
    }

    private Map<String, Object> executeOrPreviewReorder(Long orderId, Long userId, boolean mutateCart) {
        if (orderId == null || orderId <= 0) {
            throw new IllegalArgumentException("orderId is required");
        }
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication is required");
        }
        Order order = orderRepository.findById(orderId);
        if (order == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
        }
        if (order.getUserId() == null || !order.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Order does not belong to current user");
        }

        List<OrderItem> orderItems = orderItemRepository == null ? List.of() : orderItemRepository.findByOrderId(orderId);
        int maxLinesPerUser = reorderMaxCartLines();
        int maxQtyPerLine = reorderMaxQtyPerLine();

        List<Map<String, Object>> purchasableItems = new ArrayList<>();
        List<Map<String, Object>> adjustedItems = new ArrayList<>();
        List<Map<String, Object>> unavailableItems = new ArrayList<>();
        List<Map<String, Object>> priceChanges = new ArrayList<>();
        BigDecimal currentSubtotal = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        int addedCount = 0;

        if (orderItems != null && !orderItems.isEmpty()) {
            Set<Long> productIds = new LinkedHashSet<>();
            for (OrderItem item : orderItems) {
                if (item != null && item.getProductId() != null && item.getProductId() > 0) {
                    productIds.add(item.getProductId());
                }
            }
            Map<Long, Product> productsById = new LinkedHashMap<>();
            if (!productIds.isEmpty() && productRepository != null) {
                List<Product> loadedProducts = productRepository.findAllById(productIds);
                if (loadedProducts != null) {
                    for (Product product : loadedProducts) {
                        if (product != null && product.getId() != null) {
                            productsById.put(product.getId(), product);
                        }
                    }
                }
            }

            Map<String, Integer> existingQtyByKey = new LinkedHashMap<>();
            Map<String, String> existingNormalizedSpecsByKey = new LinkedHashMap<>();
            Map<Long, ProductVariantService.ReorderStock> balances = new LinkedHashMap<>();
            ProductVariantService selections = productVariantService != null ? productVariantService : new ProductVariantService();
            List<CartItem> existingCart = loadUserCartItems(userId, maxLinesPerUser);
            int cartLines = existingCart.size();
            for (CartItem cartItem : existingCart) {
                if (cartItem == null || cartItem.getProductId() == null) {
                    continue;
                }
                Product product = productsById.get(cartItem.getProductId());
                if (product == null || !"ACTIVE".equals(product.getStatus())) continue;
                String cartNormalizedSpecs;
                try {
                    cartNormalizedSpecs = selections.normalizeSpecs(cartItem.getSelectedSpecs());
                    selections.validateSelection(product, cartNormalizedSpecs);
                } catch (IllegalArgumentException | IllegalStateException unavailable) {
                    // Unavailable cart rows occupy a line, but cannot consume inventory at checkout.
                    continue;
                }
                String key = reorderCartKey(cartItem.getProductId(), cartNormalizedSpecs);
                int qty = cartItem.getQuantity() == null ? 0 : Math.max(0, cartItem.getQuantity());
                balances.computeIfAbsent(product.getId(), id -> selections.new ReorderStock(product))
                        .consume(cartNormalizedSpecs, qty);
                existingQtyByKey.put(key, existingQtyByKey.getOrDefault(key, 0) + qty);
                if (cartNormalizedSpecs != null) {
                    existingNormalizedSpecsByKey.putIfAbsent(key, cartNormalizedSpecs);
                }
            }

            for (OrderItem item : orderItems) {
                if (item == null) {
                    continue;
                }
                Long productId = item.getProductId();
                Product product = productId == null ? null : productsById.get(productId);
                String productName = resolveReorderProductName(item, product);
                if (productId == null || productId <= 0 || product == null) {
                    unavailableItems.add(reorderUnavailableEntry(productId, productName, "PRODUCT_NOT_FOUND"));
                    continue;
                }
                if (!"ACTIVE".equals(product.getStatus())) {
                    unavailableItems.add(reorderUnavailableEntry(productId, productName, "PRODUCT_UNAVAILABLE"));
                    continue;
                }

                String normalizedSpecs;
                try {
                    normalizedSpecs = selections.normalizeSpecs(item.getSelectedSpecs());
                    selections.validateSelection(product, normalizedSpecs);
                    normalizedSpecs = selections.canonicalizeSelection(product, normalizedSpecs);
                } catch (IllegalArgumentException | IllegalStateException ex) {
                    unavailableItems.add(reorderUnavailableEntry(productId, productName, "VARIANT_UNAVAILABLE"));
                    continue;
                }

                ProductVariantService.ReorderStock balance = balances.computeIfAbsent(productId,
                        id -> selections.new ReorderStock(product));
                int remainingStock = balance.available(normalizedSpecs);
                if (remainingStock <= 0) {
                    unavailableItems.add(reorderUnavailableEntry(productId, productName, "OUT_OF_STOCK"));
                    continue;
                }

                BigDecimal currentPrice = selections.resolvePrice(product, normalizedSpecs);
                if (currentPrice == null) {
                    currentPrice = product.getPrice();
                }
                if (currentPrice == null || currentPrice.compareTo(BigDecimal.ZERO) < 0) {
                    unavailableItems.add(reorderUnavailableEntry(productId, productName, "PRODUCT_UNAVAILABLE"));
                    continue;
                }
                currentPrice = normalizeMoney(currentPrice);

                int requestedQty = item.getQuantity() == null || item.getQuantity() < 1 ? 1 : item.getQuantity();
                String cartKey = reorderCartKey(productId, normalizedSpecs);
                String targetCartSpecs = existingNormalizedSpecsByKey.getOrDefault(cartKey, normalizedSpecs);
                int existingCartQty = existingQtyByKey.getOrDefault(cartKey, 0);
                boolean newLine = !existingQtyByKey.containsKey(cartKey);
                if (newLine && cartLines >= maxLinesPerUser) {
                    unavailableItems.add(reorderUnavailableEntry(productId, productName, "CART_UNAVAILABLE"));
                    continue;
                }
                int remainingLineCap = Math.max(0, maxQtyPerLine - existingCartQty);
                int maxAddable = Math.min(remainingStock, remainingLineCap);
                if (maxAddable <= 0) {
                    unavailableItems.add(reorderUnavailableEntry(productId, productName, "MAX_QUANTITY_REACHED"));
                    continue;
                }

                int qtyToAdd = Math.min(requestedQty, maxAddable);
                if (mutateCart) {
                    try {
                        addReorderedItemToCart(userId, productId, qtyToAdd, targetCartSpecs, currentPrice);
                    } catch (IllegalArgumentException | IllegalStateException ex) {
                        log.warn("Reorder skipped item due to cart constraint: orderId={}, productId={}, reason={}",
                                orderId, productId, ex.getMessage());
                        unavailableItems.add(reorderUnavailableEntry(
                                productId,
                                productName,
                                trimToNull(ex.getMessage()) != null ? ex.getMessage() : "CART_UNAVAILABLE"));
                        continue;
                    }
                }

                balance.consume(normalizedSpecs, qtyToAdd);
                if (newLine) cartLines++;
                if (targetCartSpecs != null) existingNormalizedSpecsByKey.putIfAbsent(cartKey, targetCartSpecs);
                existingQtyByKey.put(cartKey, existingCartQty + qtyToAdd);
                addedCount++;

                BigDecimal lineTotal = currentPrice.multiply(BigDecimal.valueOf(qtyToAdd)).setScale(2, RoundingMode.HALF_UP);
                currentSubtotal = currentSubtotal.add(lineTotal);
                Map<String, Object> purchasable = new LinkedHashMap<>();
                purchasable.put("productId", productId);
                purchasable.put("productName", productName);
                purchasable.put("selectedSpecs", targetCartSpecs);
                purchasable.put("requestedQty", requestedQty);
                purchasable.put("addableQty", qtyToAdd);
                purchasable.put("unitPrice", currentPrice);
                purchasable.put("lineTotal", lineTotal);
                purchasable.put("adjusted", qtyToAdd < requestedQty);
                purchasableItems.add(purchasable);

                if (qtyToAdd < requestedQty) {
                    Map<String, Object> adjusted = new LinkedHashMap<>();
                    adjusted.put("productId", productId);
                    adjusted.put("productName", productName);
                    adjusted.put("requestedQty", requestedQty);
                    adjusted.put("addedQty", qtyToAdd);
                    adjustedItems.add(adjusted);
                }

                if (item.getPrice() != null) {
                    BigDecimal oldPrice = normalizeMoney(item.getPrice());
                    if (oldPrice.compareTo(currentPrice) != 0) {
                        Map<String, Object> priceChange = new LinkedHashMap<>();
                        priceChange.put("productId", productId);
                        priceChange.put("productName", productName);
                        priceChange.put("oldPrice", oldPrice);
                        priceChange.put("currentPrice", currentPrice);
                        priceChanges.add(priceChange);
                    }
                }
            }
        }

        if (!mutateCart) {
            Map<String, Object> preview = new LinkedHashMap<>();
            preview.put("orderId", order.getId());
            preview.put("orderNo", order.getOrderNo());
            preview.put("totalItems", orderItems == null ? 0 : orderItems.size());
            preview.put("purchasableCount", addedCount);
            preview.put("purchasableItems", purchasableItems);
            preview.put("adjustedItems", adjustedItems);
            preview.put("unavailableItems", unavailableItems);
            preview.put("priceChanges", priceChanges);
            preview.put("currentSubtotal", currentSubtotal.setScale(2, RoundingMode.HALF_UP));
            preview.put("canReorder", addedCount > 0);
            return preview;
        }

        List<CartItem> latestCart = loadUserCartItems(userId, maxLinesPerUser);
        List<CartItemResponse> cartItemResponses = new ArrayList<>(latestCart.size());
        for (CartItem cartItem : latestCart) {
            if (cartItem != null) {
                cartItemResponses.add(CartItemResponse.from(cartItem));
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("addedCount", addedCount);
        result.put("adjustedItems", adjustedItems);
        result.put("unavailableItems", unavailableItems);
        result.put("priceChanges", priceChanges);
        result.put("cartItems", cartItemResponses);
        return result;
    }

    private int reorderMaxQtyPerLine() {
        int configured = runtimeConfig == null
                ? DEFAULT_REORDER_MAX_QTY_PER_LINE
                : runtimeConfig.getInt("cart.max-quantity-per-line", DEFAULT_REORDER_MAX_QTY_PER_LINE);
        return Math.max(1, Math.min(configured, HARD_REORDER_MAX_QTY_PER_LINE));
    }

    private int reorderMaxCartLines() {
        int configured = runtimeConfig == null
                ? DEFAULT_REORDER_MAX_CART_LINES
                : runtimeConfig.getInt("cart.max-lines-per-user", DEFAULT_REORDER_MAX_CART_LINES);
        return Math.max(1, Math.min(configured, HARD_REORDER_MAX_CART_LINES));
    }

    private List<CartItem> loadUserCartItems(Long userId, int maxLinesPerUser) {
        if (cartService != null) {
            List<CartItem> items = cartService.getCartItems(userId);
            return items == null ? List.of() : items;
        }
        if (cartItemMapper != null) {
            List<CartItem> items = cartItemMapper.findByUserIdLimited(userId, maxLinesPerUser);
            return items == null ? List.of() : items;
        }
        return List.of();
    }

    private void addReorderedItemToCart(Long userId,
                                        Long productId,
                                        int quantity,
                                        String selectedSpecs,
                                        BigDecimal currentPrice) {
        if (cartService != null) {
            cartService.addToCart(userId, productId, quantity, selectedSpecs);
            return;
        }
        if (cartItemMapper == null) {
            throw new IllegalStateException("Cart service is unavailable");
        }
        CartItem existing = cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(userId, productId, selectedSpecs);
        LocalDateTime now = LocalDateTime.now();
        if (existing != null) {
            int currentQty = existing.getQuantity() == null ? 0 : existing.getQuantity();
            existing.setQuantity(currentQty + quantity);
            existing.setPrice(currentPrice);
            existing.setUpdatedAt(now);
            cartItemMapper.update(existing);
            return;
        }
        CartItem created = new CartItem();
        created.setUserId(userId);
        created.setProductId(productId);
        created.setQuantity(quantity);
        created.setPrice(currentPrice);
        created.setSelectedSpecs(selectedSpecs);
        created.setCreatedAt(now);
        created.setUpdatedAt(now);
        cartItemMapper.insert(created);
    }

    private String reorderCartKey(Long productId, String selectedSpecs) {
        String specs = normalizeReorderSpecs(selectedSpecs);
        String canonicalSpecs = canonicalizeSpecsKeyOrder(specs);
        return productId + "\0" + (canonicalSpecs == null ? "" : canonicalSpecs);
    }

    private String normalizeReorderSpecs(String selectedSpecs) {
        if (productVariantService != null) {
            return productVariantService.normalizeSpecs(selectedSpecs);
        }
        return trimToNull(selectedSpecs);
    }

    private String canonicalizeSpecsKeyOrder(String normalizedSpecs) {
        if (normalizedSpecs == null || !normalizedSpecs.startsWith("{")) {
            return normalizedSpecs;
        }
        try {
            Map<String, Object> parsed = REORDER_SPECS_MAPPER.readValue(
                    normalizedSpecs,
                    new com.fasterxml.jackson.core.type.TypeReference<java.util.TreeMap<String, Object>>() {}
            );
            if (parsed == null || parsed.isEmpty()) {
                return null;
            }
            return REORDER_SPECS_MAPPER.writeValueAsString(parsed);
        } catch (Exception ex) {
            log.debug("Falling back to raw normalized specs key for reorder matching: {}", ex.getMessage());
            return normalizedSpecs;
        }
    }

    private String resolveReorderProductName(OrderItem item, Product product) {
        if (product != null && trimToNull(product.getName()) != null) {
            return product.getName().trim();
        }
        if (item != null && trimToNull(item.getProductNameSnapshot()) != null) {
            return item.getProductNameSnapshot().trim();
        }
        if (item != null && trimToNull(item.getProductName()) != null) {
            return item.getProductName().trim();
        }
        Long productId = item == null ? null : item.getProductId();
        return productId == null ? "Unknown Product" : "Product #" + productId;
    }

    private Map<String, Object> reorderUnavailableEntry(Long productId, String productName, String reason) {
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("productId", productId);
        entry.put("productName", productName);
        entry.put("reason", reason);
        return entry;
    }

    /**
     * Parses a CSV stream with columns {@code orderNo,trackingNumber,carrierCode} (max 500 rows),
     * validates each row against order status and configured carriers, and either previews or
     * ships each valid row atomically per order.
     */
    public Map<String, Object> batchShipFromCsv(InputStream csvStream, boolean preview, String actorUsername) {
        if (csvStream == null) {
            throw new IllegalArgumentException("CSV file is required");
        }
        long maxBytes = batchShipCsvMaxBytes();
        byte[] bytes;
        try {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            long totalBytes = 0L;
            int read;
            while ((read = csvStream.read(chunk)) != -1) {
                totalBytes += read;
                if (totalBytes > maxBytes) {
                    throw new IllegalArgumentException("CSV file exceeds maximum allowed size of " + maxBytes + " bytes");
                }
                buffer.write(chunk, 0, read);
            }
            bytes = buffer.toByteArray();
        } catch (IOException ex) {
            throw new IllegalArgumentException("Failed to read CSV file: " + ex.getMessage(), ex);
        }
        return batchShipFromCsv(new String(bytes, StandardCharsets.UTF_8), preview, actorUsername);
    }

    private long batchShipCsvMaxBytes() {
        long configured = runtimeConfig == null
                ? DEFAULT_BATCH_SHIP_CSV_MAX_BYTES
                : runtimeConfig.getLong("admin.orders.batch-ship-csv-max-bytes", DEFAULT_BATCH_SHIP_CSV_MAX_BYTES);
        return Math.max(MIN_BATCH_SHIP_CSV_MAX_BYTES, configured);
    }

    /**
     * Parses CSV text with columns {@code orderNo,trackingNumber,carrierCode} (max 500 rows),
     * validates each row against order status and configured carriers, and either previews or
     * ships each valid row atomically per order.
     */
    public Map<String, Object> batchShipFromCsv(String csvContent, boolean preview, String actorUsername) {
        if (csvContent == null || csvContent.isBlank()) {
            throw new IllegalArgumentException("CSV content is required");
        }
        List<CsvShipmentRow> parsedRows = parseBatchShipCsvRows(csvContent);
        if (!parsedRows.isEmpty() && isBatchShipCsvHeader(parsedRows.get(0))) {
            parsedRows = parsedRows.subList(1, parsedRows.size());
        }
        if (parsedRows.isEmpty()) {
            throw new IllegalArgumentException("CSV contains no shipment rows");
        }
        if (parsedRows.size() > MAX_BATCH_SHIP_CSV_ROWS) {
            throw new IllegalArgumentException("CSV exceeds maximum of " + MAX_BATCH_SHIP_CSV_ROWS + " shipment rows");
        }

        int trackingMaxChars = runtimeConfig == null ? 120 : runtimeConfig.getInt("order.tracking-number-max-chars", 120);
        Map<String, Optional<LogisticsCarrier>> carrierCache = new LinkedHashMap<>();
        Set<String> seenOrderNos = new HashSet<>();
        List<Map<String, Object>> rowErrors = new ArrayList<>();
        int shipped = 0;
        int failed = 0;

        for (CsvShipmentRow row : parsedRows) {
            String orderNo = trimToNull(row.orderNo);
            String trackingNumber = trimToNull(row.trackingNumber);
            String carrierCode = trimToNull(row.carrierCode);

            if (orderNo == null) {
                failed++;
                rowErrors.add(batchShipCsvRowError(row.rowNumber, "", "orderNo is required"));
                continue;
            }
            if (!seenOrderNos.add(orderNo.toUpperCase(Locale.ROOT))) {
                failed++;
                rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo, "Duplicate orderNo in CSV"));
                continue;
            }
            if (trackingNumber == null) {
                failed++;
                rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo, "trackingNumber is required"));
                continue;
            }
            if (trackingNumber.length() > trackingMaxChars) {
                failed++;
                rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo,
                        "trackingNumber exceeds maximum length of " + trackingMaxChars));
                continue;
            }

            String resolvedCarrierCode = null;
            if (carrierCode != null) {
                if (logisticsCarrierService == null) {
                    failed++;
                    rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo, "Carrier is not configured: " + carrierCode));
                    continue;
                }
                Optional<LogisticsCarrier> carrierOpt = carrierCache.computeIfAbsent(
                        carrierCode,
                        code -> logisticsCarrierService.findByTrackingCode(code));
                if (carrierOpt == null || carrierOpt.isEmpty()) {
                    failed++;
                    rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo, "Carrier is not configured: " + carrierCode));
                    continue;
                }
                LogisticsCarrier carrier = carrierOpt.get();
                if (!"ACTIVE".equals(carrier.getStatus())) {
                    failed++;
                    rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo, "Carrier is disabled: " + carrierCode));
                    continue;
                }
                resolvedCarrierCode = carrier.getTrackingCode();
            }

            Order order = orderRepository.findByOrderNo(orderNo);
            if (order == null) {
                failed++;
                rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo, "Order not found"));
                continue;
            }
            if (!"PENDING_SHIPMENT".equals(order.getStatus())) {
                failed++;
                rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo,
                        "Order status must be PENDING_SHIPMENT (current: " + order.getStatus() + ")"));
                continue;
            }

            if (preview) {
                shipped++;
                continue;
            }

            final Long targetOrderId = order.getId();
            final String targetTracking = trackingNumber;
            final String targetCarrier = resolvedCarrierCode;
            try {
                Boolean ok = executeInNewTransaction(() -> shipOrder(targetOrderId, targetTracking, targetCarrier));
                if (Boolean.TRUE.equals(ok)) {
                    shipped++;
                } else {
                    failed++;
                    rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo, "Order shipment failed"));
                }
            } catch (RuntimeException ex) {
                log.warn("CSV bulk shipment row failed: actor={}, rowNumber={}, orderNo={}, reason={}",
                        actorUsername, row.rowNumber, orderNo, ex.getMessage());
                failed++;
                String reason = trimToNull(ex.getMessage());
                rowErrors.add(batchShipCsvRowError(row.rowNumber, orderNo,
                        reason == null ? "Order shipment failed" : reason));
            }
        }

        if (!preview && shipped > 0) {
            invalidateOrderReadCaches();
        }
        log.info("CSV bulk shipment completed: actor={}, preview={}, totalRows={}, shipped={}, failed={}",
                actorUsername, preview, parsedRows.size(), shipped, failed);

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalRows", parsedRows.size());
        summary.put("preview", preview);
        summary.put("shipped", shipped);
        summary.put("failed", failed);
        summary.put("rowErrors", rowErrors);
        return summary;
    }

    private List<CsvShipmentRow> parseBatchShipCsvRows(String csvContent) {
        String normalized = csvContent.startsWith("\uFEFF") ? csvContent.substring(1) : csvContent;
        List<CsvShipmentRow> rows = new ArrayList<>();
        List<String> currentFields = new ArrayList<>();
        StringBuilder currentField = new StringBuilder();
        boolean inQuotes = false;
        int lineNumber = 1;
        int rowStartLine = 1;

        for (int i = 0; i < normalized.length(); i++) {
            char ch = normalized.charAt(i);
            if (inQuotes) {
                if (ch == '"') {
                    if (i + 1 < normalized.length() && normalized.charAt(i + 1) == '"') {
                        currentField.append('"');
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    if (ch == '\n') {
                        lineNumber++;
                    }
                    currentField.append(ch);
                }
            } else {
                if (ch == '"' && currentField.length() == 0) {
                    inQuotes = true;
                } else if (ch == ',') {
                    currentFields.add(currentField.toString());
                    currentField.setLength(0);
                } else if (ch == '\r' || ch == '\n') {
                    if (ch == '\r' && i + 1 < normalized.length() && normalized.charAt(i + 1) == '\n') {
                        i++;
                    }
                    currentFields.add(currentField.toString());
                    currentField.setLength(0);
                    addParsedCsvRowIfNonBlank(rows, rowStartLine, currentFields);
                    currentFields.clear();
                    lineNumber++;
                    rowStartLine = lineNumber;
                } else {
                    currentField.append(ch);
                }
            }
        }
        if (inQuotes) {
            throw new IllegalArgumentException("Malformed CSV: unclosed quote on row " + rowStartLine);
        }
        if (currentField.length() > 0 || !currentFields.isEmpty()) {
            currentFields.add(currentField.toString());
            addParsedCsvRowIfNonBlank(rows, rowStartLine, currentFields);
        }
        return rows;
    }

    private void addParsedCsvRowIfNonBlank(List<CsvShipmentRow> rows, int rowNumber, List<String> fields) {
        boolean anyNonBlank = false;
        for (String field : fields) {
            if (field != null && !field.trim().isEmpty()) {
                anyNonBlank = true;
                break;
            }
        }
        if (!anyNonBlank) {
            return;
        }
        String orderNo = fields.size() > 0 ? fields.get(0) : null;
        String trackingNumber = fields.size() > 1 ? fields.get(1) : null;
        String carrierCode = fields.size() > 2 ? fields.get(2) : null;
        rows.add(new CsvShipmentRow(rowNumber, orderNo, trackingNumber, carrierCode));
    }

    private boolean isBatchShipCsvHeader(CsvShipmentRow row) {
        if (row == null || row.orderNo == null) {
            return false;
        }
        String first = row.orderNo.trim().toLowerCase(Locale.ROOT).replace("_", "").replace("-", "").replace(" ", "");
        return "orderno".equals(first)
                || "ordernumber".equals(first)
                || "order".equals(first)
                || "订单号".equals(row.orderNo.trim());
    }

    private Map<String, Object> batchShipCsvRowError(int rowNumber, String orderNo, String reason) {
        Map<String, Object> error = new LinkedHashMap<>();
        error.put("rowNumber", rowNumber);
        error.put("orderNo", orderNo == null ? "" : orderNo);
        error.put("reason", reason);
        return error;
    }

    private static final class CsvShipmentRow {
        private final int rowNumber;
        private final String orderNo;
        private final String trackingNumber;
        private final String carrierCode;

        private CsvShipmentRow(int rowNumber, String orderNo, String trackingNumber, String carrierCode) {
            this.rowNumber = rowNumber;
            this.orderNo = orderNo;
            this.trackingNumber = trackingNumber;
            this.carrierCode = carrierCode;
        }
    }

    private void notifyOrderStatusChanged(Order order, String nextStatus, Payment payment) {
        if ("PENDING_SHIPMENT".equals(nextStatus)) {
            notifyPaymentConfirmed(order, payment);
            return;
        }
        if ("SHIPPED".equals(nextStatus)) {
            notifyLifecycle(order, "DELIVERY", OrderLifecycleNotificationCopy.orderShipped(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order),
                    null,
                    null
            ));
            return;
        }
        if ("COMPLETED".equals(nextStatus)) {
            notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.orderCompleted(
                    OrderLifecycleNotificationCopy.resolveLocale(),
                    safeOrderNo(order)
            ));
        }
    }

    private void notifyPaymentConfirmed(Order order, Payment payment) {
        notifyLifecycle(order, "ORDER", OrderLifecycleNotificationCopy.paymentReceived(
                OrderLifecycleNotificationCopy.resolveLocale(),
                safeOrderNo(order),
                payment != null && payment.getAmount() != null
                        ? payment.getAmount().stripTrailingZeros().toPlainString()
                        : null
        ));
    }

    private void notifyLifecycle(Order order, String notificationType, OrderLifecycleNotificationCopy.Notice notice) {
        if (order == null || notice == null || isBlank(notice.getTitle()) || isBlank(notice.getMessage())) {
            return;
        }
        Order snapshot = snapshotOrderForEmail(order);
        String type = normalizeNotificationType(notificationType);
        String title = notice.getTitle().trim();
        String message = notice.getMessage().trim();
        runAfterCommit(() -> dispatchCustomerNotification(snapshot, type, title, message));
    }

    private Order snapshotOrderForEmail(Order order) {
        Order snapshot = new Order();
        snapshot.setId(order.getId());
        snapshot.setOrderNo(safeOrderNo(order));
        snapshot.setUserId(order.getUserId());
        snapshot.setStatus(order.getStatus());
        snapshot.setOriginalAmount(order.getOriginalAmount());
        snapshot.setDiscountAmount(order.getDiscountAmount());
        snapshot.setShippingFee(order.getShippingFee());
        snapshot.setTotalAmount(order.getTotalAmount());
        snapshot.setRefundedAmount(order.getRefundedAmount());
        snapshot.setShippingAddress(order.getShippingAddress());
        snapshot.setContactEmail(order.getContactEmail());
        snapshot.setTrackingCarrierCode(order.getTrackingCarrierCode());
        snapshot.setTrackingCarrierName(order.getTrackingCarrierName());
        snapshot.setTrackingNumber(order.getTrackingNumber());
        snapshot.setGuestOrder(order.getGuestOrder());
        return snapshot;
    }

    private void triggerLoyaltyEarnAfterCommit(Order order) {
        if (loyaltyService == null || order == null || order.getId() == null || order.getUserId() == null) {
            return;
        }
        Order snapshot = snapshotOrderForEmail(order);
        runAfterCommit(() -> {
            try {
                if (isGuestOrder(snapshot)) {
                    return;
                }
                loyaltyService.awardPointsForCompletedOrder(snapshot);
            } catch (RuntimeException ex) {
                log.warn("Loyalty earn failed for completed order {}: {}", safeOrderNo(snapshot), ex.getMessage(), ex);
            }
        });
    }

    private void triggerLoyaltyClawbackAfterCommit(Order order, BigDecimal refundedAmount) {
        triggerLoyaltyClawbackAfterCommit(order, refundedAmount, null);
    }

    private void triggerLoyaltyClawbackAfterCommit(Order order, BigDecimal refundedAmount, String stepKey) {
        if (loyaltyService == null || order == null || order.getId() == null || order.getUserId() == null) {
            return;
        }
        Order snapshot = snapshotOrderForEmail(order);
        runAfterCommit(() -> {
            try {
                if (isGuestOrder(snapshot)) {
                    return;
                }
                loyaltyService.clawbackPointsForRefundOrReturn(snapshot, refundedAmount, stepKey);
            } catch (RuntimeException ex) {
                log.warn("Loyalty clawback failed for refunded/returned order {}: {}", safeOrderNo(snapshot), ex.getMessage(), ex);
            }
        });
    }

    private String normalizeNotificationType(String notificationType) {
        String normalized = trimToNull(notificationType);
        if (normalized == null) {
            return "ORDER";
        }
        String upper = normalized.toUpperCase(Locale.ROOT);
        if ("DELIVERY".equals(upper) || "PROMOTION".equals(upper) || "SYSTEM".equals(upper) || "ORDER".equals(upper)) {
            return upper;
        }
        return "ORDER";
    }

    private void dispatchCustomerNotification(Order order, String notificationType, String title, String message) {
        String orderNo = safeOrderNo(order);
        try {
            Long userId = order.getUserId();
            CustomerContact contact = resolveCustomerContact(userId, order.getShippingAddress(), order.getContactEmail());
            if (notificationService != null && userId != null && !contact.guestUser) {
                notificationService.tryCreateNotification(userId, notificationType, title, message);
            }
            if (orderEmailNotificationService != null && contact.email != null) {
                List<OrderItem> items = loadOrderItemsQuietly(order.getId());
                OrderEmailNotificationService.OrderEmailContext emailContext =
                        OrderEmailNotificationService.OrderEmailContext.from(order, items);
                orderEmailNotificationService.trySendOrderStatusEmail(contact.email, title, message, emailContext);
            }
        } catch (RuntimeException e) {
            log.warn("Customer notification dispatch failed for order {}", orderNo, e);
        }
    }

    private List<OrderItem> loadOrderItemsQuietly(Long orderId) {
        if (orderItemRepository == null || orderId == null) {
            return List.of();
        }
        try {
            List<OrderItem> items = orderItemRepository.findByOrderId(orderId);
            return items == null ? List.of() : items;
        } catch (RuntimeException e) {
            log.warn("Order item lookup failed while building transactional email context: orderId={}", orderId, e);
            return List.of();
        }
    }

    private CustomerContact resolveCustomerContact(Long userId, String shippingAddress, String contactEmail) {
        String email = normalizeEmail(contactEmail);
        boolean guestUser = isLegacyGuestShippingAddress(shippingAddress);
        if (userId != null && userRepository != null) {
            try {
                Optional<User> user = userRepository.findById(userId);
                if (user.isPresent()) {
                    email = firstNonBlank(email, normalizeEmail(user.get().getEmail()));
                    guestUser = "GUEST".equalsIgnoreCase(trimToNull(user.get().getStatus()));
                }
            } catch (RuntimeException e) {
                log.warn("Customer lookup failed while resolving order notification contact: userId={}", userId, e);
            }
        }
        if (email == null) {
            email = extractGuestEmail(shippingAddress);
            guestUser = guestUser || email != null;
        }
        return new CustomerContact(email, guestUser);
    }

    private String extractGuestEmail(String shippingAddress) {
        if (!isLegacyGuestShippingAddress(shippingAddress)) {
            return null;
        }
        String[] parts = shippingAddress.split(" / ");
        for (String part : parts) {
            String email = normalizeEmail(part);
            if (email != null) {
                return email;
            }
        }
        return null;
    }

    private boolean isLegacyGuestShippingAddress(String shippingAddress) {
        return shippingAddress != null && shippingAddress.startsWith(GUEST_ADDRESS_PREFIX);
    }

    private boolean isGuestUser(Long userId) {
        if (userId == null || userRepository == null) {
            return false;
        }
        try {
            return userRepository.findById(userId)
                    .map(User::getStatus)
                    .map(this::trimToNull)
                    .map(status -> "GUEST".equalsIgnoreCase(status))
                    .orElse(false);
        } catch (RuntimeException e) {
            log.warn("Customer lookup failed while resolving guest order flag: userId={}", userId, e);
            return false;
        }
    }

    private String accountEmailForUser(Long userId) {
        if (userId == null || userRepository == null) {
            return null;
        }
        try {
            return userRepository.findById(userId)
                    .map(User::getEmail)
                    .map(this::normalizeEmail)
                    .orElse(null);
        } catch (RuntimeException e) {
            log.warn("Customer lookup failed while resolving checkout contact email: userId={}", userId, e);
            return null;
        }
    }

    private String normalizeEmail(String email) {
        String normalized = trimToNull(email);
        if (normalized == null) {
            return null;
        }
        normalized = normalized.toLowerCase(Locale.ROOT);
        return normalized.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$") ? normalized : null;
    }

    private void runAfterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
            return;
        }
        action.run();
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    private static class CustomerContact {
        private final String email;
        private final boolean guestUser;

        private CustomerContact(String email, boolean guestUser) {
            this.email = email;
            this.guestUser = guestUser;
        }
    }

    private String safeOrderNo(Order order) {
        if (order == null || trimToNull(order.getOrderNo()) == null) {
            return "";
        }
        return order.getOrderNo().trim();
    }

    public void assertNextStatus(String currentStatus, String nextStatus) {
        if ("CANCELLED".equals(nextStatus) && "PENDING_PAYMENT".equals(currentStatus)) {
            return;
        }
        if ("REFUNDED".equals(nextStatus)
                && ORDER_STATUS_REFUNDABLE_STEPS.contains(currentStatus)) {
            return;
        }
        if (!nextStatus.equals(ORDER_STATUS_NEXT_STEP.get(currentStatus))) {
            throw new IllegalStateException("Invalid order status transition: " + currentStatus + " -> " + nextStatus);
        }
    }

    private void insertOrderWithGeneratedOrderNo(Order order) {
        DataIntegrityViolationException lastCollision = null;
        for (int attempt = 1; attempt <= ORDER_NO_INSERT_MAX_ATTEMPTS; attempt++) {
            order.setId(null);
            order.setOrderNo(nextOrderNo());
            try {
                orderRepository.insert(order);
                return;
            } catch (DataIntegrityViolationException ex) {
                if (!isOrderNoCollision(ex)) {
                    throw ex;
                }
                lastCollision = ex;
                log.warn("Order number collision during checkout insert; retrying orderNo={}, attempt={}/{}",
                        order.getOrderNo(), attempt, ORDER_NO_INSERT_MAX_ATTEMPTS);
            }
        }
        throw new IllegalStateException("Unable to allocate a unique order number", lastCollision);
    }

    private boolean isOrderNoCollision(DataIntegrityViolationException ex) {
        String message = String.valueOf(ex.getMostSpecificCause() == null
                ? ex.getMessage()
                : ex.getMostSpecificCause().getMessage()).toLowerCase(Locale.ROOT);
        return message.contains("order_no")
                || message.contains("uk_orders_order_no")
                || message.contains("orders.order_no");
    }

    private String nextOrderNo() {
        String date = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss"));
        return "SO" + date + UUID.randomUUID().toString().replace("-", "").substring(0, 16).toUpperCase(Locale.ROOT);
    }

    private String newManualTransactionId(Order order) {
        String date = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss"));
        return "MANUAL-" + order.getId() + "-" + date;
    }

    private String resolveManualPaymentChannel(Order order, Payment payment) {
        String existingChannel = payment == null ? null : trimToNull(payment.getChannel());
        if (existingChannel != null) {
            return existingChannel;
        }
        String orderPaymentMethod = trimToNull(order.getPaymentMethod());
        return orderPaymentMethod == null ? "MANUAL" : orderPaymentMethod;
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private String firstNonBlank(String... values) {
        for (String value : values) {
            String trimmed = trimToNull(value);
            if (trimmed != null) {
                return trimmed;
            }
        }
        return null;
    }

    public long count() {
        return orderRepository.countAll();
    }

    public BigDecimal getTotalRevenue() {
        BigDecimal total = orderRepository.sumTotalAmount();
        return total == null ? BigDecimal.ZERO : total;
    }

    public Map<String, Long> getStatusBreakdown() {
        Map<String, Long> breakdown = new LinkedHashMap<>();
        for (Map<String, Object> row : orderRepository.countByStatusGroup()) {
            Object status = mapValue(row, "status");
            if (status != null) {
                breakdown.put(String.valueOf(status), mapLong(row, "count"));
            }
        }
        return breakdown;
    }

    private Order enrichReturnInfo(Order order) {
        if (order == null) {
            return null;
        }
        LocalDateTime deadline = calculateReturnDeadline(order);
        order.setReturnDeadline(deadline);
        order.setReturnable("COMPLETED".equals(order.getStatus())
                && deadline != null
                && !LocalDateTime.now().isAfter(deadline));
        order.setGuestOrder(isGuestOrder(order));
        return order;
    }

    private boolean orderNoMatches(Order order, String orderNo) {
        return orderNo != null
                && order != null
                && order.getOrderNo() != null
                && order.getOrderNo().trim().equalsIgnoreCase(orderNo.trim());
    }

    private LocalDateTime calculateReturnDeadline(Order order) {
        long windowDays = runtimeConfig == null ? 7L : runtimeConfig.getLong("order.return-window-days", 7);
        if (order == null || windowDays <= 0) {
            return null;
        }
        LocalDateTime completedAt = resolveCompletedAt(order);
        return completedAt == null ? null : completedAt.plusDays(windowDays);
    }

    private LocalDateTime resolveCompletedAt(Order order) {
        if (order.getCompletedAt() != null) {
            return order.getCompletedAt();
        }
        return order.getUpdatedAt() != null ? order.getUpdatedAt() : order.getCreatedAt();
    }

    private static class DashboardOrderStatsCacheEntry {
        private final LocalDate trendStartDay;
        private final int trendDays;
        private final int recentLimit;
        private final long cachedAtMillis;
        private final Map<String, Object> stats;

        private DashboardOrderStatsCacheEntry(LocalDate today,
                                              int trendDays,
                                              int recentLimit,
                                              long cachedAtMillis,
                                              Map<String, Object> stats) {
            this.trendStartDay = today.minusDays(trendDays - 1L);
            this.trendDays = trendDays;
            this.recentLimit = recentLimit;
            this.cachedAtMillis = cachedAtMillis;
            this.stats = stats;
        }
    }

    private static class AdminOrderSummaryCacheEntry {
        private final long cachedAtMillis;
        private final Map<String, Long> summary;

        private AdminOrderSummaryCacheEntry(long cachedAtMillis, Map<String, Long> summary) {
            this.cachedAtMillis = cachedAtMillis;
            this.summary = summary;
        }
    }
}
