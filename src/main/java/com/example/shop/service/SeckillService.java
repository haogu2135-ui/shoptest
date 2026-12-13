package com.example.shop.service;

import com.example.shop.dto.SeckillCampaignResponse;
import com.example.shop.dto.SeckillCampaignWriteRequest;
import com.example.shop.dto.SeckillItemResponse;
import com.example.shop.dto.SeckillItemWriteRequest;
import com.example.shop.dto.SeckillPurchaseRequest;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.SeckillCampaign;
import com.example.shop.entity.SeckillClaim;
import com.example.shop.entity.SeckillItem;
import com.example.shop.entity.User;
import com.example.shop.module.commerce.SeckillModule;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SeckillCampaignRepository;
import com.example.shop.repository.SeckillClaimRepository;
import com.example.shop.repository.SeckillItemRepository;
import com.example.shop.repository.UserRepository;
import com.example.shop.service.ProductService;
import com.example.shop.util.ImageUrlValidator;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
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
import java.util.stream.Collectors;

@Service
@Slf4j
public class SeckillService implements SeckillModule {
    private static final DateTimeFormatter ORDER_NO_TIME = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");
    private static final Set<String> CAMPAIGN_STATUSES = Set.of("DRAFT", "PUBLISHED", "PAUSED");
    private static final int PRODUCT_BATCH_SIZE = 40;
    private static final int MAX_ITEMS_PER_CAMPAIGN = 50;
    private static final int DEFAULT_PUBLIC_CAMPAIGN_LIMIT = 20;
    private static final int HARD_PUBLIC_CAMPAIGN_LIMIT = 100;
    private static final int DEFAULT_ADMIN_CAMPAIGN_LIMIT = 100;
    private static final int HARD_ADMIN_CAMPAIGN_LIMIT = 500;

    @Autowired
    private SeckillCampaignRepository campaignRepository;
    @Autowired
    private SeckillItemRepository itemRepository;
    @Autowired
    private SeckillClaimRepository claimRepository;
    @Autowired
    private ProductRepository productRepository;
    @Autowired
    private ProductService productService;
    @Autowired
    private ProductVariantService productVariantService;
    @Autowired
    private OrderRepository orderRepository;
    @Autowired
    private OrderItemRepository orderItemRepository;
    @Autowired
    private UserRepository userRepository;
    @Autowired
    private RuntimeConfigService runtimeConfig;
    @Autowired(required = false)
    private PaymentChannelAvailabilityService paymentChannelAvailabilityService;
    @Autowired(required = false)
    private NotificationService notificationService;
    @Autowired(required = false)
    private OrderEmailNotificationService orderEmailNotificationService;
    @Autowired(required = false)
    private InventoryStockLedgerService inventoryStockLedgerService;

    /**
     * Releases a pending-payment reservation so an unpaid seckill order does
     * not permanently consume campaign quota or the per-user claim.
     */
    @Transactional(rollbackFor = Exception.class)
    public void releaseClaimForOrder(Long orderId) {
        if (orderId == null) {
            return;
        }
        SeckillClaim claim = claimRepository.findByOrderIdForUpdate(orderId).orElse(null);
        if (claim == null) {
            return;
        }

        SeckillItem item = itemRepository.findByIdAndCampaignIdForUpdate(claim.getItemId(), claim.getCampaignId());
        if (item == null) {
            log.warn("Seckill claim item missing during release: orderId={}, claimId={}, itemId={}",
                    orderId, claim.getId(), claim.getItemId());
        } else {
            int sold = item.getSold() == null ? 0 : item.getSold();
            int quantity = claim.getQuantity() == null ? 0 : Math.max(0, claim.getQuantity());
            item.setSold(Math.max(0, sold - quantity));
            item.setUpdatedAt(LocalDateTime.now());
            itemRepository.save(item);
            evictProductCacheAfterCommit(item.getProductId());
        }
        claimRepository.delete(claim);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<SeckillCampaignResponse> findPublicCampaigns() {
        return findPublicCampaigns(null);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<SeckillCampaignResponse> findPublicCampaigns(Long userId) {
        LocalDateTime now = LocalDateTime.now();
        List<SeckillCampaignResponse> responses = toResponses(campaignRepository.findByStatus(
                "PUBLISHED", PageRequest.of(0, publicCampaignLimit(), Sort.by(Sort.Direction.ASC, "startAt", "id"))), true, now);
        if (responses.isEmpty()) {
            return List.of();
        }
        List<SeckillCampaignResponse> visible = new ArrayList<>(responses.size());
        for (SeckillCampaignResponse response : responses) {
            if (response != null && response.getItems() != null && !response.getItems().isEmpty()) {
                visible.add(response);
            }
        }
        if (visible.isEmpty()) {
            return List.of();
        }
        enrichUserQuotas(visible, userId);
        return visible;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public SeckillCampaignResponse findPublicCampaign(Long campaignId) {
        return findPublicCampaign(campaignId, null);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public SeckillCampaignResponse findPublicCampaign(Long campaignId, Long userId) {
        SeckillCampaign campaign = campaignRepository.findById(campaignId).orElse(null);
        if (campaign == null || !"PUBLISHED".equalsIgnoreCase(campaign.getStatus())) {
            return null;
        }
        SeckillCampaignResponse response = toResponse(campaign, true, LocalDateTime.now());
        if (response != null) {
            enrichUserQuotas(List.of(response), userId);
        }
        return response;
    }

    private void enrichUserQuotas(List<SeckillCampaignResponse> campaigns, Long userId) {
        if (campaigns == null || campaigns.isEmpty()) {
            return;
        }
        Map<Long, Integer> claimedByItemId = Map.of();
        if (userId != null && userId > 0 && claimRepository != null) {
            List<Long> campaignIds = new ArrayList<>(campaigns.size());
            for (SeckillCampaignResponse campaign : campaigns) {
                if (campaign != null && campaign.getId() != null && campaign.getId() > 0) {
                    campaignIds.add(campaign.getId());
                }
            }
            if (!campaignIds.isEmpty()) {
                List<Object[]> rows = claimRepository.sumClaimedQuantitiesByUserAndCampaignIds(userId, campaignIds);
                if (rows != null && !rows.isEmpty()) {
                    Map<Long, Integer> counts = new LinkedHashMap<>(rows.size());
                    for (Object[] row : rows) {
                        if (row != null && row.length >= 2 && row[0] instanceof Number && row[1] instanceof Number) {
                            counts.put(((Number) row[0]).longValue(), Math.max(0, ((Number) row[1]).intValue()));
                        }
                    }
                    claimedByItemId = counts;
                }
            }
        }
        for (SeckillCampaignResponse campaign : campaigns) {
            if (campaign == null || campaign.getItems() == null) {
                continue;
            }
            for (SeckillItemResponse item : campaign.getItems()) {
                if (item != null) {
                    int claimed = item.getId() == null ? 0 : claimedByItemId.getOrDefault(item.getId(), 0);
                    item.applyUserQuota(campaign.getState(), claimed);
                }
            }
        }
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<SeckillCampaignResponse> findAdminCampaigns() {
        LocalDateTime now = LocalDateTime.now();
        return toResponses(campaignRepository.findAll(PageRequest.of(0, adminCampaignLimit(),
                Sort.by(Sort.Direction.DESC, "startAt", "id"))).getContent(), false, now);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public SeckillCampaignResponse findAdminCampaign(Long campaignId) {
        if (campaignId == null || campaignId <= 0) {
            throw new IllegalArgumentException("Invalid campaignId");
        }
        SeckillCampaign campaign = campaignRepository.findById(campaignId).orElse(null);
        if (campaign == null) {
            return null;
        }
        return toResponse(campaign, false, LocalDateTime.now());
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Long> adminSummary() {
        List<SeckillCampaignResponse> campaigns = findAdminCampaigns();
        long total = campaigns == null ? 0L : campaigns.size();
        long draft = 0L;
        long published = 0L;
        long paused = 0L;
        long activeNow = 0L;
        long upcoming = 0L;
        long ended = 0L;
        long reservedStock = 0L;
        long remainingStock = 0L;
        if (campaigns != null) {
            for (SeckillCampaignResponse campaign : campaigns) {
                if (campaign == null) {
                    continue;
                }
                String status = normalizeStatus(campaign.getStatus());
                if ("DRAFT".equals(status)) {
                    draft++;
                } else if ("PUBLISHED".equals(status)) {
                    published++;
                } else if ("PAUSED".equals(status)) {
                    paused++;
                }
                String state = campaign.getState() == null ? "" : campaign.getState().trim().toUpperCase(Locale.ROOT);
                if ("ONGOING".equals(state)) {
                    activeNow++;
                } else if ("UPCOMING".equals(state)) {
                    upcoming++;
                } else if ("ENDED".equals(state)) {
                    ended++;
                }
                if (campaign.getItems() != null) {
                    for (SeckillItemResponse item : campaign.getItems()) {
                        if (item == null) {
                            continue;
                        }
                        reservedStock += item.getSold() == null ? 0L : Math.max(0, item.getSold());
                        remainingStock += item.getRemaining() == null ? 0L : Math.max(0, item.getRemaining());
                    }
                }
            }
        }
        Map<String, Long> summary = new LinkedHashMap<>();
        summary.put("totalCampaigns", total);
        summary.put("draftCampaigns", draft);
        summary.put("publishedCampaigns", published);
        summary.put("pausedCampaigns", paused);
        summary.put("activeNowCampaigns", activeNow);
        summary.put("upcomingCampaigns", upcoming);
        summary.put("endedCampaigns", ended);
        summary.put("totalReservedStock", reservedStock);
        summary.put("totalRemainingStock", remainingStock);
        return summary;
    }

    @Transactional(rollbackFor = Exception.class)
    public SeckillCampaignResponse createCampaign(SeckillCampaignWriteRequest request) {
        validateWriteRequest(request);
        SeckillCampaign campaign = new SeckillCampaign();
        applyCampaignFields(campaign, request);
        LocalDateTime now = LocalDateTime.now();
        campaign.setCreatedAt(now);
        campaign.setUpdatedAt(now);
        campaignRepository.save(campaign);
        saveItems(campaign, request.getItems());
        return toResponse(campaign, false, now);
    }

    @Transactional(rollbackFor = Exception.class)
    public SeckillCampaignResponse updateCampaign(Long campaignId, SeckillCampaignWriteRequest request) {
        validateWriteRequest(request);
        SeckillCampaign campaign = campaignRepository.findByIdForUpdate(campaignId);
        if (campaign == null) {
            return null;
        }
        if (claimRepository.existsByCampaignId(campaignId)) {
            throw new IllegalStateException("A campaign with completed purchases cannot be edited");
        }
        applyCampaignFields(campaign, request);
        campaign.setUpdatedAt(LocalDateTime.now());
        itemRepository.deleteByCampaignId(campaignId);
        campaignRepository.save(campaign);
        saveItems(campaign, request.getItems());
        return toResponse(campaign, false, LocalDateTime.now());
    }

    @Transactional(rollbackFor = Exception.class)
    public SeckillCampaignResponse updateStatus(Long campaignId, String status) {
        String normalized = normalizeStatus(status);
        if (normalized == null) {
            throw new IllegalArgumentException("status must be DRAFT, PUBLISHED or PAUSED");
        }
        SeckillCampaign campaign = campaignRepository.findByIdForUpdate(campaignId);
        if (campaign == null) {
            return null;
        }
        campaign.setStatus(normalized);
        campaign.setUpdatedAt(LocalDateTime.now());
        campaignRepository.save(campaign);
        return toResponse(campaign, false, LocalDateTime.now());
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean deleteCampaign(Long campaignId) {
        if (campaignId == null || campaignId <= 0) {
            throw new IllegalArgumentException("Invalid campaign ID");
        }
        SeckillCampaign campaign = campaignRepository.findByIdForUpdate(campaignId);
        if (campaign == null) {
            return false;
        }
        if (!"DRAFT".equalsIgnoreCase(campaign.getStatus())) {
            throw new IllegalStateException("Only DRAFT campaigns can be deleted");
        }
        if (claimRepository.existsByCampaignId(campaignId)) {
            throw new IllegalStateException("A campaign with completed purchases cannot be deleted");
        }
        itemRepository.deleteByCampaignId(campaignId);
        campaignRepository.delete(campaign);
        return true;
    }

    @Transactional(rollbackFor = Exception.class)
    public Order purchase(Long userId, Long campaignId, SeckillPurchaseRequest request, String idempotencyKey) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("Login is required for seckill purchase");
        }
        validatePurchaseRequest(request);
        String safeIdempotencyKey = normalizeIdempotencyKey(idempotencyKey);
        SeckillCampaign campaign = campaignRepository.findById(campaignId).orElse(null);
        if (campaign == null) {
            throw new IllegalArgumentException("Seckill campaign not found");
        }
        SeckillItem item = itemRepository.findByIdAndCampaignIdForUpdate(request.getItemId(), campaignId);
        if (item == null) {
            throw new IllegalArgumentException("Seckill item not found");
        }

        SeckillClaim idempotentClaim = claimRepository.findByCampaignIdAndUserIdAndIdempotencyKey(campaignId, userId, safeIdempotencyKey)
                .orElse(null);
        if (idempotentClaim != null) {
            Order previousOrder = orderRepository.findById(idempotentClaim.getOrderId());
            if (previousOrder != null) {
                return previousOrder;
            }
        }
        List<SeckillClaim> itemClaims = claimRepository.findByCampaignIdAndItemIdAndUserId(campaignId, item.getId(), userId);
        int alreadyClaimedQuantity = 0;
        if (itemClaims != null) {
            for (SeckillClaim existingClaim : itemClaims) {
                if (existingClaim == null) {
                    continue;
                }
                if (safeIdempotencyKey.equals(existingClaim.getIdempotencyKey())) {
                    Order previousOrder = orderRepository.findById(existingClaim.getOrderId());
                    if (previousOrder != null) {
                        return previousOrder;
                    }
                }
                if (existingClaim.getQuantity() != null && existingClaim.getQuantity() > 0) {
                    alreadyClaimedQuantity += existingClaim.getQuantity();
                }
            }
        }
        assertCampaignOpen(campaign, LocalDateTime.now());
        validatePaymentMethod(request.getPaymentMethod());
        int quantity = normalizeQuantity(request.getQuantity());
        int limitPerUser = item.getLimitPerUser() == null ? 1 : item.getLimitPerUser();
        if (alreadyClaimedQuantity >= limitPerUser) {
            throw new IllegalStateException("You have already reached the purchase limit for this seckill item");
        }
        if (alreadyClaimedQuantity + quantity > limitPerUser) {
            throw new IllegalArgumentException("Quantity exceeds the per-user limit");
        }
        int remaining = item.getQuota() - item.getSold();
        if (quantity > remaining) {
            throw new IllegalArgumentException("Seckill item is sold out");
        }

        Product product = productRepository.findByIdForUpdate(item.getProductId());
        if (product == null || (product.getStatus() != null && !"ACTIVE".equalsIgnoreCase(product.getStatus()))) {
            throw new IllegalArgumentException("Product is no longer available");
        }
        String selectedSpecs = productVariantService.normalizeSpecs(request.getSelectedSpecs());
        productVariantService.validateSelection(product, selectedSpecs);
        String canonicalSpecs = productVariantService.canonicalizeSelection(product, selectedSpecs);
        if (canonicalSpecs != null) selectedSpecs = canonicalSpecs;
        Integer availableProductStock = productVariantService.resolveStock(product, selectedSpecs);
        if (availableProductStock == null || availableProductStock < quantity) {
            throw new IllegalArgumentException("Product stock is insufficient");
        }
        BigDecimal unitPrice = normalizeMoney(item.getSeckillPrice());
        if (unitPrice.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalStateException("Seckill price must be greater than zero");
        }
        List<PendingSeckillStockMovement> stockMovements = new ArrayList<>(1);
        reserveProductStock(product, selectedSpecs, quantity, stockMovements);

        BigDecimal originalAmount = unitPrice.multiply(BigDecimal.valueOf(quantity)).setScale(2, RoundingMode.HALF_UP);
        BigDecimal shippingFee = calculateShippingFee(product, originalAmount);
        LocalDateTime now = LocalDateTime.now();
        Order order = new Order();
        order.setOrderNo(nextOrderNo());
        order.setUserId(userId);
        order.setOriginalAmount(originalAmount);
        order.setDiscountAmount(BigDecimal.ZERO.setScale(2));
        order.setShippingFee(shippingFee);
        order.setTotalAmount(originalAmount.add(shippingFee).setScale(2, RoundingMode.HALF_UP));
        order.setStatus("PENDING_PAYMENT");
        order.setShippingAddress(request.getShippingAddress().trim());
        order.setRecipientName(request.getRecipientName().trim());
        order.setRecipientPhone(request.getRecipientPhone().trim());
        order.setContactEmail(resolveContactEmail(userId, request.getContactEmail()));
        order.setGuestOrder(false);
        order.setPaymentMethod(request.getPaymentMethod().trim());
        order.setCreatedAt(now);
        order.setUpdatedAt(now);
        orderRepository.insert(order);
        recordSeckillStockMovements(order.getId(), stockMovements);

        OrderItem orderItem = new OrderItem();
        orderItem.setOrderId(order.getId());
        orderItem.setProductId(product.getId());
        orderItem.setQuantity(quantity);
        orderItem.setStockUnitsPerQuantity(Math.max(1, productVariantService.resolveStockUnitsPerQuantity(product, selectedSpecs)));
        orderItem.setPrice(unitPrice);
        orderItem.setProductNameSnapshot(product.getName());
        orderItem.setImageUrlSnapshot(resolveProductImageUrl(product, selectedSpecs));
        orderItem.setSelectedSpecs(selectedSpecs);
        orderItem.setCreatedAt(now);
        orderItemRepository.insert(orderItem);

        item.setSold(item.getSold() + quantity);
        item.setUpdatedAt(now);
        itemRepository.save(item);
        SeckillClaim claim = new SeckillClaim();
        claim.setCampaignId(campaignId);
        claim.setItemId(item.getId());
        claim.setUserId(userId);
        claim.setOrderId(order.getId());
        claim.setQuantity(quantity);
        claim.setUnitPrice(unitPrice);
        claim.setIdempotencyKey(safeIdempotencyKey);
        claim.setCreatedAt(now);
        try {
            claimRepository.save(claim);
        } catch (DataIntegrityViolationException exception) {
            throw new IllegalStateException("Seckill purchase is already being processed", exception);
        }
        notifySeckillOrderCreated(order);
        return order;
    }

    private void notifySeckillOrderCreated(Order order) {
        if (order == null || (notificationService == null && orderEmailNotificationService == null)) {
            return;
        }
        String orderNo = order.getOrderNo() == null ? "" : order.getOrderNo().trim();
        String amountPlain = order.getTotalAmount() == null ? null : order.getTotalAmount().stripTrailingZeros().toPlainString();
        OrderLifecycleNotificationCopy.Notice notice = OrderLifecycleNotificationCopy.orderCreated(
                OrderLifecycleNotificationCopy.resolveLocale(),
                orderNo,
                amountPlain,
                order.getPaymentMethod(),
                false);
        Long recipientUserId = order.getUserId();
        String contactEmail = trimToNull(order.getContactEmail());
        runAfterCommit(() -> {
            if (notificationService != null && recipientUserId != null) {
                notificationService.tryCreateNotification(recipientUserId, "ORDER", notice.getTitle(), notice.getMessage());
            }
            if (orderEmailNotificationService != null && contactEmail != null) {
                orderEmailNotificationService.trySendOrderStatusEmail(contactEmail, notice.getTitle(), notice.getMessage());
            }
        });
    }

    private void evictProductCacheAfterCommit(Long productId) {
        if (productService == null || productId == null || productId <= 0) {
            return;
        }
        runAfterCommit(() -> productService.evictProductCache(productId));
    }

    private void runAfterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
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

    private void validateWriteRequest(SeckillCampaignWriteRequest request) {
        if (request == null || request.getStartAt() == null || request.getEndAt() == null) {
            throw new IllegalArgumentException("Campaign time window is required");
        }
        String title = trimToNull(request.getTitle());
        if (title == null) {
            throw new IllegalArgumentException("Campaign title is required");
        }
        if (title.length() > 160) {
            throw new IllegalArgumentException("Campaign title is too long");
        }
        if (request.getSubtitle() != null && request.getSubtitle().length() > 500) {
            throw new IllegalArgumentException("Campaign subtitle is too long");
        }
        ImageUrlValidator.normalizePersistentImageUrl(request.getBannerUrl(), "bannerUrl");
        if (!request.getEndAt().isAfter(request.getStartAt())) {
            throw new IllegalArgumentException("Campaign endAt must be after startAt");
        }
        if (normalizeStatus(request.getStatus()) == null) {
            throw new IllegalArgumentException("status must be DRAFT, PUBLISHED or PAUSED");
        }
        if (request.getItems() == null || request.getItems().isEmpty()) {
            throw new IllegalArgumentException("At least one seckill item is required");
        }
        if (request.getItems().size() > MAX_ITEMS_PER_CAMPAIGN) {
            throw new IllegalArgumentException("A seckill campaign can contain at most " + MAX_ITEMS_PER_CAMPAIGN + " items");
        }
        Set<Long> productIds = new HashSet<>(request.getItems().size());
        for (SeckillItemWriteRequest item : request.getItems()) {
            if (item == null || item.getProductId() == null || !productIds.add(item.getProductId())) {
                throw new IllegalArgumentException("Seckill products must be unique");
            }
        }
        Map<Long, Product> productsById = loadProductsByIds(new ArrayList<>(productIds), false);
        for (SeckillItemWriteRequest item : request.getItems()) {
            Product product = productsById.get(item.getProductId());
            if (product == null || (product.getStatus() != null && !"ACTIVE".equalsIgnoreCase(product.getStatus()))) {
                throw new IllegalArgumentException("Product is unavailable: " + item.getProductId());
            }
            if (item.getSeckillPrice() == null || item.getSeckillPrice().compareTo(BigDecimal.ZERO) <= 0) {
                throw new IllegalArgumentException("Seckill price must be greater than zero");
            }
            if (item.getQuota() == null || item.getQuota() < 1) {
                throw new IllegalArgumentException("Seckill quota must be greater than zero");
            }
            if (item.getLimitPerUser() == null || item.getLimitPerUser() < 1) {
                throw new IllegalArgumentException("Per-user limit must be greater than zero");
            }
            if (item.getLimitPerUser() > item.getQuota()) {
                throw new IllegalArgumentException("Per-user limit cannot exceed seckill quota");
            }
            if (product.getPrice() != null && item.getSeckillPrice().compareTo(product.getPrice()) > 0) {
                throw new IllegalArgumentException("Seckill price cannot exceed the product price");
            }
        }
    }

    private void validatePurchaseRequest(SeckillPurchaseRequest request) {
        if (request == null) {
            throw new IllegalArgumentException("Seckill purchase payload is required");
        }
        if (request.getItemId() == null || request.getItemId() <= 0) {
            throw new IllegalArgumentException("Seckill item is required");
        }
        normalizeQuantity(request.getQuantity());
        requireText(request.getShippingAddress(), "Shipping address", 2000);
        requireText(request.getRecipientName(), "Recipient name", 120);
        requireText(request.getRecipientPhone(), "Recipient phone", 40);
        requireText(request.getPaymentMethod(), "Payment method", 50);
        if (request.getSelectedSpecs() != null && request.getSelectedSpecs().length() > 1000) {
            throw new IllegalArgumentException("Selected specs are too long");
        }
        if (request.getContactEmail() != null && request.getContactEmail().length() > 160) {
            throw new IllegalArgumentException("Contact email is too long");
        }
    }

    private String requireText(String value, String label, int maxLength) {
        String normalized = trimToNull(value);
        if (normalized == null) {
            throw new IllegalArgumentException(label + " is required");
        }
        if (normalized.length() > maxLength) {
            throw new IllegalArgumentException(label + " is too long");
        }
        return normalized;
    }

    private void applyCampaignFields(SeckillCampaign campaign, SeckillCampaignWriteRequest request) {
        campaign.setTitle(request.getTitle().trim());
        campaign.setSubtitle(trimToNull(request.getSubtitle()));
        campaign.setBannerUrl(ImageUrlValidator.normalizePersistentImageUrl(request.getBannerUrl(), "bannerUrl"));
        campaign.setStatus(normalizeStatus(request.getStatus()));
        campaign.setStartAt(request.getStartAt());
        campaign.setEndAt(request.getEndAt());
    }

    private void saveItems(SeckillCampaign campaign, List<SeckillItemWriteRequest> requests) {
        LocalDateTime now = LocalDateTime.now();
        List<SeckillItem> items = new ArrayList<>();
        for (SeckillItemWriteRequest request : requests) {
            SeckillItem item = new SeckillItem();
            item.setCampaignId(campaign.getId());
            item.setProductId(request.getProductId());
            item.setSeckillPrice(normalizeMoney(request.getSeckillPrice()));
            item.setQuota(request.getQuota());
            item.setSold(0);
            item.setLimitPerUser(request.getLimitPerUser());
            item.setCreatedAt(now);
            item.setUpdatedAt(now);
            items.add(item);
        }
        itemRepository.saveAll(items);
    }

    private SeckillCampaignResponse toResponse(SeckillCampaign campaign, boolean publicOnly, LocalDateTime now) {
        List<SeckillCampaignResponse> responses = toResponses(List.of(campaign), publicOnly, now);
        return responses.isEmpty() ? null : responses.get(0);
    }

    private int publicCampaignLimit() {
        int configured = runtimeConfig == null
                ? DEFAULT_PUBLIC_CAMPAIGN_LIMIT
                : runtimeConfig.getInt("seckill.public-campaign-max-rows", DEFAULT_PUBLIC_CAMPAIGN_LIMIT);
        return Math.max(1, Math.min(configured, HARD_PUBLIC_CAMPAIGN_LIMIT));
    }

    private int adminCampaignLimit() {
        int configured = runtimeConfig == null
                ? DEFAULT_ADMIN_CAMPAIGN_LIMIT
                : runtimeConfig.getInt("seckill.admin-campaign-max-rows", DEFAULT_ADMIN_CAMPAIGN_LIMIT);
        return Math.max(1, Math.min(configured, HARD_ADMIN_CAMPAIGN_LIMIT));
    }

    private List<SeckillCampaignResponse> toResponses(List<SeckillCampaign> campaigns,
                                                       boolean publicOnly,
                                                       LocalDateTime now) {
        if (campaigns == null || campaigns.isEmpty()) {
            return List.of();
        }

        List<Long> campaignIds = new ArrayList<>(campaigns.size());
        Set<Long> seenCampaignIds = new LinkedHashSet<>(campaigns.size());
        for (SeckillCampaign campaign : campaigns) {
            if (campaign != null && campaign.getId() != null && campaign.getId() > 0
                    && seenCampaignIds.add(campaign.getId())) {
                campaignIds.add(campaign.getId());
            }
        }
        if (campaignIds.isEmpty()) {
            return List.of();
        }

        Map<Long, List<SeckillItem>> itemsByCampaign = new LinkedHashMap<>(campaignIds.size());
        List<SeckillItem> campaignItems = itemRepository.findByCampaignIdInOrderByCampaignIdAscIdAsc(campaignIds);
        for (SeckillItem item : campaignItems) {
            if (item == null || item.getCampaignId() == null) {
                continue;
            }
            itemsByCampaign.computeIfAbsent(item.getCampaignId(), ignored -> new ArrayList<>()).add(item);
        }
        List<Long> productIds = new ArrayList<>();
        Set<Long> seenProductIds = new LinkedHashSet<>();
        for (List<SeckillItem> items : itemsByCampaign.values()) {
            for (SeckillItem item : items) {
                Long productId = item.getProductId();
                if (productId != null && productId > 0 && seenProductIds.add(productId)) {
                    productIds.add(productId);
                }
            }
        }
        Map<Long, Product> productsById = loadProductsByIds(productIds, publicOnly);
        List<SeckillCampaignResponse> responses = new ArrayList<>(campaigns.size());
        for (SeckillCampaign campaign : campaigns) {
            if (campaign != null && campaign.getId() != null) {
                responses.add(toResponse(campaign, itemsByCampaign.get(campaign.getId()), productsById, now));
            }
        }
        return responses;
    }

    private Map<Long, Product> loadProductsByIds(List<Long> productIds, boolean publicOnly) {
        Map<Long, Product> productsById = new LinkedHashMap<>(productIds == null ? 0 : productIds.size());
        if (productIds == null || productIds.isEmpty()) {
            return productsById;
        }
        for (int offset = 0; offset < productIds.size(); offset += PRODUCT_BATCH_SIZE) {
            List<Long> batch = productIds.subList(offset, Math.min(offset + PRODUCT_BATCH_SIZE, productIds.size()));
            List<Product> products = publicOnly
                    ? productService.findPublicByIds(batch)
                    : productService.findByIds(batch);
            if (products != null) {
                for (Product product : products) {
                    if (product != null && product.getId() != null) {
                        productsById.putIfAbsent(product.getId(), product);
                    }
                }
            }
        }
        return productsById;
    }

    private SeckillCampaignResponse toResponse(SeckillCampaign campaign,
                                                List<SeckillItem> items,
                                                Map<Long, Product> productsById,
                                                LocalDateTime now) {
        SeckillCampaignResponse response = new SeckillCampaignResponse();
        response.setId(campaign.getId());
        response.setTitle(campaign.getTitle());
        response.setSubtitle(campaign.getSubtitle());
        response.setBannerUrl(campaign.getBannerUrl());
        response.setStatus(campaign.getStatus());
        response.setState(campaignState(campaign, now));
        response.setStartAt(campaign.getStartAt());
        response.setEndAt(campaign.getEndAt());
        if (items == null || items.isEmpty()) {
            response.setItems(List.of());
            return response;
        }
        List<SeckillItemResponse> itemResponses = new ArrayList<>(items.size());
        for (SeckillItem item : items) {
            Product product = productsById.get(item.getProductId());
            if (product != null) {
                SeckillItemResponse itemResponse = SeckillItemResponse.from(item, product);
                itemResponse.applyUserQuota(response.getState(), 0);
                itemResponses.add(itemResponse);
            }
        }
        response.setItems(itemResponses);
        return response;
    }

    private void assertCampaignOpen(SeckillCampaign campaign, LocalDateTime now) {
        if (!"PUBLISHED".equalsIgnoreCase(campaign.getStatus())) {
            throw new IllegalStateException("Seckill campaign is not available");
        }
        if (now.isBefore(campaign.getStartAt())) {
            throw new IllegalStateException("Seckill campaign has not started");
        }
        if (!now.isBefore(campaign.getEndAt())) {
            throw new IllegalStateException("Seckill campaign has ended");
        }
    }

    private String campaignState(SeckillCampaign campaign, LocalDateTime now) {
        if (!"PUBLISHED".equalsIgnoreCase(campaign.getStatus())) {
            return normalizeStatus(campaign.getStatus());
        }
        if (now.isBefore(campaign.getStartAt())) {
            return "UPCOMING";
        }
        return now.isBefore(campaign.getEndAt()) ? "ONGOING" : "ENDED";
    }

    private void validatePaymentMethod(String paymentMethod) {
        if (paymentMethod == null || paymentMethod.trim().isEmpty()) {
            throw new IllegalArgumentException("Payment method is required");
        }
        if (paymentChannelAvailabilityService != null) {
            paymentChannelAvailabilityService.requireAvailableForCheckout(paymentMethod.trim());
        }
    }

    private void reserveProductStock(Product product, String selectedSpecs, int quantity) {
        reserveProductStock(product, selectedSpecs, quantity, null);
    }

    private void reserveProductStock(Product product,
                                     String selectedSpecs,
                                     int quantity,
                                     List<PendingSeckillStockMovement> movementBuffer) {
        int unitsPerQuantity = Math.max(1, productVariantService.resolveStockUnitsPerQuantity(product, selectedSpecs));
        int scalarUnits = Math.multiplyExact(quantity, unitsPerQuantity);
        boolean hasScalarStock = product.getStock() != null;
        Integer variantStockBefore = !hasScalarStock
                ? ProductVariantService.resolveTotalSellableStock(product)
                : null;
        int scalarStockBefore = hasScalarStock ? product.getStock() : 0;
        if (hasScalarStock) {
            int currentStock = product.getStock();
            if (currentStock < scalarUnits || productRepository.decreaseStock(product.getId(), scalarUnits) <= 0) {
                throw new IllegalArgumentException("Product stock is insufficient");
            }
            product.setStock(currentStock - scalarUnits);
            if (product.getStock() <= 0) {
                product.setIsFeatured(false);
            }
        }
        boolean hasVariantStock = productVariantService.decreaseVariantStock(product, selectedSpecs, quantity);
        if (!hasScalarStock && !hasVariantStock) {
            throw new IllegalArgumentException("Product stock is insufficient");
        }
        productRepository.save(product);
        if (hasScalarStock) {
            PendingSeckillStockMovement movement = new PendingSeckillStockMovement(
                    product.getId(),
                    -scalarUnits,
                    scalarStockBefore,
                    scalarStockBefore - scalarUnits,
                    "Seckill stock reservation");
            if (movementBuffer != null) {
                movementBuffer.add(movement);
            } else {
                recordSeckillStockLedgerSafely(movement, null);
            }
        } else if (hasVariantStock) {
            int stockBefore = variantStockBefore != null ? variantStockBefore : scalarUnits;
            int stockAfter = Math.max(0, stockBefore - scalarUnits);
            PendingSeckillStockMovement movement = new PendingSeckillStockMovement(
                    product.getId(),
                    -scalarUnits,
                    stockBefore,
                    stockAfter,
                    "Seckill variant stock reservation");
            if (movementBuffer != null) {
                movementBuffer.add(movement);
            } else {
                recordSeckillStockLedgerSafely(movement, null);
            }
        }
        evictProductCacheAfterCommit(product.getId());
    }

    private void recordSeckillStockMovements(Long orderId, List<PendingSeckillStockMovement> movements) {
        if (movements == null || movements.isEmpty()) {
            return;
        }
        String referenceId = orderId == null ? null : String.valueOf(orderId);
        for (PendingSeckillStockMovement movement : movements) {
            if (movement != null) {
                recordSeckillStockLedgerSafely(movement, referenceId);
            }
        }
    }

    private void recordSeckillStockLedgerSafely(PendingSeckillStockMovement movement, String referenceId) {
        if (inventoryStockLedgerService == null || movement == null || movement.productId == null || movement.delta == 0) {
            return;
        }
        try {
            inventoryStockLedgerService.recordMovement(
                    movement.productId,
                    "SECKILL",
                    movement.delta,
                    movement.stockBefore,
                    movement.stockAfter,
                    "ORDER",
                    referenceId,
                    "SECKILL",
                    movement.reason);
        } catch (RuntimeException ex) {
            log.warn("Failed to record seckill stock ledger movement for productId={}, orderId={}: {}",
                    movement.productId, referenceId, ex.getMessage());
        }
    }

    private static final class PendingSeckillStockMovement {
        private final Long productId;
        private final int delta;
        private final int stockBefore;
        private final int stockAfter;
        private final String reason;

        private PendingSeckillStockMovement(Long productId, int delta, int stockBefore, int stockAfter, String reason) {
            this.productId = productId;
            this.delta = delta;
            this.stockBefore = stockBefore;
            this.stockAfter = stockAfter;
            this.reason = reason;
        }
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
        return product.getImageUrl();
    }

    private BigDecimal calculateShippingFee(Product product, BigDecimal subtotal) {
        BigDecimal freeThreshold = runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00"));
        if (freeThreshold != null && freeThreshold.compareTo(BigDecimal.ZERO) >= 0 && subtotal.compareTo(freeThreshold) >= 0) {
            return BigDecimal.ZERO.setScale(2);
        }
        boolean free = Boolean.TRUE.equals(product.getFreeShipping())
                || (product.getFreeShippingThreshold() != null
                && product.getFreeShippingThreshold().compareTo(BigDecimal.ZERO) > 0
                && subtotal.compareTo(product.getFreeShippingThreshold()) >= 0);
        return free ? BigDecimal.ZERO.setScale(2) : runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00"));
    }

    private String resolveContactEmail(Long userId, String requestedEmail) {
        String requested = trimToNull(requestedEmail);
        if (requested != null) {
            return requested;
        }
        return userRepository.findById(userId).map(User::getEmail).orElse(null);
    }

    private int normalizeQuantity(Integer quantity) {
        if (quantity == null || quantity < 1 || quantity > 99) {
            throw new IllegalArgumentException("Quantity must be between 1 and 99");
        }
        return quantity;
    }

    private String normalizeIdempotencyKey(String key) {
        String normalized = trimToNull(key);
        if (normalized == null) {
            return "auto-" + UUID.randomUUID();
        }
        if (normalized.length() > 120 || !normalized.matches("[A-Za-z0-9._:-]+")) {
            throw new IllegalArgumentException("Invalid Idempotency-Key");
        }
        return normalized;
    }

    private String normalizeStatus(String status) {
        String normalized = status == null ? "DRAFT" : status.trim().toUpperCase(Locale.ROOT);
        return CAMPAIGN_STATUSES.contains(normalized) ? normalized : null;
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private BigDecimal normalizeMoney(BigDecimal value) {
        return (value == null ? BigDecimal.ZERO : value).setScale(2, RoundingMode.HALF_UP);
    }

    private String nextOrderNo() {
        return "SQ" + LocalDateTime.now().format(ORDER_NO_TIME)
                + UUID.randomUUID().toString().replace("-", "").substring(0, 16).toUpperCase(Locale.ROOT);
    }
}
