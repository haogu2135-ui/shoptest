package com.example.shop.service;

import com.example.shop.dto.StockAlertResponse;
import com.example.shop.dto.StockAlertSummaryResponse;
import com.example.shop.entity.Notification;
import com.example.shop.entity.Product;
import com.example.shop.entity.StockAlert;
import com.example.shop.entity.User;
import com.example.shop.repository.NotificationMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserAccountStatusPolicy;
import com.example.shop.util.ProductStatusUtils;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;
import java.util.stream.Collectors;

@Service
@Slf4j
public class StockAlertService {
    public static final int MAX_ALERTS_PER_USER = 50;
    public static final String NOTIFICATION_TYPE_STOCK_ALERT = "STOCK_ALERT";

    private final StockAlertRepository stockAlertRepository;
    private final ProductRepository productRepository;
    private final UserRepository userRepository;
    private final NotificationMapper notificationMapper;
    private final OrderEmailNotificationService orderEmailNotificationService;
    private final TransactionTemplate transactionTemplate;
    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;

    @Autowired
    public StockAlertService(StockAlertRepository stockAlertRepository,
                             ProductRepository productRepository,
                             UserRepository userRepository,
                             @Autowired(required = false) NotificationMapper notificationMapper,
                             @Autowired(required = false) OrderEmailNotificationService orderEmailNotificationService,
                             @Autowired(required = false) TransactionTemplate transactionTemplate) {
        this.stockAlertRepository = stockAlertRepository;
        this.productRepository = productRepository;
        this.userRepository = userRepository;
        this.notificationMapper = notificationMapper;
        this.orderEmailNotificationService = orderEmailNotificationService;
        this.transactionTemplate = transactionTemplate;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<StockAlertResponse> getMyAlerts(Long userId) {
        requirePositiveId(userId, "User");
        List<StockAlert> alerts = stockAlertRepository.findByUserIdOrderByCreatedAtDesc(userId);
        return toResponses(alerts);
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Object> checkSubscription(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        Optional<StockAlert> existing = stockAlertRepository.findByUserIdAndProductId(userId, productId);
        Map<String, Object> result = new java.util.LinkedHashMap<>();
        result.put("productId", productId);
        result.put("subscribed", existing.isPresent());
        result.put("status", existing.map(StockAlert::getStatus).orElse(null));
        return result;
    }

    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public StockAlertSummaryResponse getSummary(Long userId) {
        requirePositiveId(userId, "User");
        List<StockAlert> alerts = stockAlertRepository.findByUserIdOrderByCreatedAtDesc(userId);
        if (alerts == null || alerts.isEmpty()) {
            return new StockAlertSummaryResponse(0L, 0L, 0L, 0L, MAX_ALERTS_PER_USER);
        }
        Set<Long> productIds = alerts.stream()
                .map(StockAlert::getProductId)
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toSet());
        Map<Long, Product> productsById = loadProductsById(productIds);
        long activeCount = 0L;
        long notifiedCount = 0L;
        long inStockCount = 0L;
        for (StockAlert alert : alerts) {
            if (alert == null) {
                continue;
            }
            if (StockAlert.STATUS_NOTIFIED.equalsIgnoreCase(alert.getStatus())) {
                notifiedCount++;
            } else {
                activeCount++;
            }
            Product product = productsById.get(alert.getProductId());
            if (product != null && ProductVariantService.hasSellableStock(product)) {
                inStockCount++;
            }
        }
        return new StockAlertSummaryResponse(
                alerts.size(),
                activeCount,
                notifiedCount,
                inStockCount,
                MAX_ALERTS_PER_USER
        );
    }

    @Transactional(rollbackFor = Exception.class)
    public int clearNotified(Long userId) {
        requirePositiveId(userId, "User");
        return stockAlertRepository.deleteByUserIdAndStatus(userId, StockAlert.STATUS_NOTIFIED);
    }

    public StockAlertResponse subscribe(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        try {
            return executeInNewTransaction(() -> subscribeInTx(userId, productId));
        } catch (DataIntegrityViolationException ex) {
            log.debug("Concurrent stock alert insert for user {} and product {}, reloading existing record in new transaction",
                    userId, productId, ex);
            return executeInNewTransaction(() -> reactivateRacedAlertInTx(userId, productId, ex));
        }
    }

    private StockAlertResponse subscribeInTx(Long userId, Long productId) {
        Product product = productRepository.findById(productId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        if (!ProductStatusUtils.isPublicProduct(product)) {
            throw new IllegalStateException("Product is not available for stock alerts");
        }
        if (ProductVariantService.hasSellableStock(product)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Product is already in stock");
        }

        String userEmail = resolveUserEmail(userId);
        Optional<StockAlert> existingOpt = stockAlertRepository.findByUserIdAndProductId(userId, productId);
        if (existingOpt.isPresent()) {
            StockAlert existing = existingOpt.get();
            existing.setStatus(StockAlert.STATUS_ACTIVE);
            existing.setNotifiedAt(null);
            if (userEmail != null) {
                existing.setEmail(userEmail);
            }
            StockAlert saved = stockAlertRepository.save(existing);
            stockAlertRepository.flush();
            return StockAlertResponse.from(saved, product);
        }

        if (stockAlertRepository.countByUserId(userId) >= MAX_ALERTS_PER_USER) {
            throw new IllegalStateException("Maximum of " + MAX_ALERTS_PER_USER + " stock alerts reached");
        }

        StockAlert alert = new StockAlert();
        alert.setUserId(userId);
        alert.setProductId(productId);
        alert.setEmail(userEmail);
        alert.setStatus(StockAlert.STATUS_ACTIVE);
        alert.setCreatedAt(LocalDateTime.now());
        StockAlert saved = stockAlertRepository.save(alert);
        stockAlertRepository.flush();
        return StockAlertResponse.from(saved, product);
    }

    private StockAlertResponse reactivateRacedAlertInTx(Long userId, Long productId, DataIntegrityViolationException cause) {
        Product product = productRepository.findById(productId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        String userEmail = resolveUserEmail(userId);
        StockAlert raced = stockAlertRepository.findByUserIdAndProductId(userId, productId)
                .orElseThrow(() -> new IllegalStateException("Unable to save stock alert", cause));
        raced.setStatus(StockAlert.STATUS_ACTIVE);
        raced.setNotifiedAt(null);
        if (userEmail != null) {
            raced.setEmail(userEmail);
        }
        StockAlert saved = stockAlertRepository.save(raced);
        stockAlertRepository.flush();
        return StockAlertResponse.from(saved, product);
    }

    @Transactional(rollbackFor = Exception.class)
    public void remove(Long userId, Long productId) {
        requirePositiveId(userId, "User");
        requirePositiveId(productId, "Product");
        stockAlertRepository.deleteByUserIdAndProductId(userId, productId);
    }

    public List<StockAlertResponse> syncAlerts(Long userId, List<Long> productIds) {
        requirePositiveId(userId, "User");
        List<Long> candidateIds = normalizeSyncProductIds(productIds);
        if (candidateIds.isEmpty()) {
            return getMyAlerts(userId);
        }

        List<StockAlert> existingAlerts = stockAlertRepository.findByUserIdOrderByCreatedAtDesc(userId);
        Map<Long, StockAlert> existingByProductId = new HashMap<>(existingAlerts.size());
        for (StockAlert existing : existingAlerts) {
            if (existing != null && existing.getProductId() != null) {
                existingByProductId.putIfAbsent(existing.getProductId(), existing);
            }
        }
        int remainingSlots = Math.max(0, MAX_ALERTS_PER_USER - existingAlerts.size());

        Map<Long, Product> productsById = loadProductsById(candidateIds);
        String userEmail = resolveUserEmail(userId);
        LocalDateTime now = LocalDateTime.now();

        for (Long productId : candidateIds) {
            Product product = productsById.get(productId);
            if (product == null
                    || !ProductStatusUtils.isPublicProduct(product)
                    || ProductVariantService.hasSellableStock(product)) {
                continue;
            }
            StockAlert existing = existingByProductId.get(productId);
            if (existing != null) {
                if (!StockAlert.STATUS_ACTIVE.equalsIgnoreCase(existing.getStatus())) {
                    executeInNewTransaction(() -> {
                        existing.setStatus(StockAlert.STATUS_ACTIVE);
                        existing.setNotifiedAt(null);
                        if (userEmail != null) {
                            existing.setEmail(userEmail);
                        }
                        StockAlert saved = stockAlertRepository.save(existing);
                        stockAlertRepository.flush();
                        return saved;
                    });
                }
                continue;
            }
            if (remainingSlots <= 0) {
                break;
            }
            StockAlert alert = new StockAlert();
            alert.setUserId(userId);
            alert.setProductId(productId);
            alert.setEmail(userEmail);
            alert.setStatus(StockAlert.STATUS_ACTIVE);
            alert.setCreatedAt(now);
            try {
                StockAlert saved = executeInNewTransaction(() -> {
                    StockAlert persisted = stockAlertRepository.save(alert);
                    stockAlertRepository.flush();
                    return persisted;
                });
                existingByProductId.put(productId, saved);
                remainingSlots--;
            } catch (DataIntegrityViolationException ex) {
                log.debug("Skipping duplicate stock alert during sync for user {} and product {}", userId, productId, ex);
            }
        }
        return getMyAlerts(userId);
    }

    private <T> T executeInNewTransaction(Supplier<T> action) {
        PlatformTransactionManager manager = transactionManager != null
                ? transactionManager
                : (transactionTemplate == null ? null : transactionTemplate.getTransactionManager());
        if (manager == null) {
            return action.get();
        }
        TransactionTemplate template = new TransactionTemplate(manager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template.execute(status -> action.get());
    }

    public int notifyRestockedProducts(Collection<Long> restockedProductIds) {
        if (restockedProductIds == null || restockedProductIds.isEmpty()) {
            return 0;
        }
        List<Long> validProductIds = restockedProductIds.stream()
                .filter(id -> id != null && id > 0)
                .distinct()
                .collect(Collectors.toList());
        if (validProductIds.isEmpty()) {
            return 0;
        }

        Map<Long, Product> productsById = loadProductsById(validProductIds);
        List<Long> eligibleProductIds = validProductIds.stream()
                .filter(id -> {
                    Product product = productsById.get(id);
                    return product != null
                            && ProductStatusUtils.isPublicProduct(product)
                            && ProductVariantService.hasSellableStock(product);
                })
                .collect(Collectors.toList());
        if (eligibleProductIds.isEmpty()) {
            return 0;
        }

        List<StockAlert> claimedAlerts = claimActiveAlertsForRestock(eligibleProductIds);
        if (claimedAlerts.isEmpty()) {
            return 0;
        }

        Set<Long> alertUserIds = claimedAlerts.stream()
                .map(StockAlert::getUserId)
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        Map<Long, User> usersById = loadUsersById(alertUserIds);

        int notifiedCount = 0;
        for (StockAlert alert : claimedAlerts) {
            Long alertUserId = alert.getUserId();
            User user = (alertUserId != null && alertUserId > 0) ? usersById.get(alertUserId) : null;
            if (alertUserId != null && alertUserId > 0 && !UserAccountStatusPolicy.canIssueUserSession(user)) {
                log.debug("Skipping restock alert notification for non-active user: alertId={} userId={} productId={}",
                        alert.getId(), alertUserId, alert.getProductId());
                continue;
            }
            Product product = productsById.get(alert.getProductId());
            String productName = resolveProductName(product, alert.getProductId());
            createStockAlertNotification(alertUserId, productName);

            String recipientEmail = normalizeEmail(alert.getEmail());
            if (recipientEmail == null && user != null) {
                recipientEmail = normalizeEmail(user.getEmail());
            }
            if (recipientEmail != null && orderEmailNotificationService != null) {
                try {
                    orderEmailNotificationService.trySendBackInStockEmail(recipientEmail, productName, alert.getProductId());
                } catch (RuntimeException ex) {
                    log.warn("Back-in-stock email delivery failed for alertId={} productId={}",
                            alert.getId(), alert.getProductId(), ex);
                }
            }
            notifiedCount++;
        }
        log.info("Processed {} restock alert notification(s) for productIds={}", notifiedCount, eligibleProductIds);
        return notifiedCount;
    }

    private List<StockAlert> claimActiveAlertsForRestock(List<Long> productIds) {
        if (transactionTemplate != null) {
            List<StockAlert> claimed = transactionTemplate.execute(status -> doClaimActiveAlerts(productIds));
            return claimed == null ? List.of() : claimed;
        }
        return doClaimActiveAlerts(productIds);
    }

    private List<StockAlert> doClaimActiveAlerts(List<Long> productIds) {
        List<StockAlert> activeAlerts = stockAlertRepository.findByProductIdInAndStatus(productIds, StockAlert.STATUS_ACTIVE);
        if (activeAlerts == null || activeAlerts.isEmpty()) {
            return List.of();
        }
        LocalDateTime now = LocalDateTime.now();
        List<StockAlert> claimed = new ArrayList<>(activeAlerts.size());
        for (StockAlert alert : activeAlerts) {
            if (alert == null || alert.getId() == null) {
                continue;
            }
            if (stockAlertRepository.markNotifiedIfActive(alert.getId(), now) > 0) {
                alert.setStatus(StockAlert.STATUS_NOTIFIED);
                alert.setNotifiedAt(now);
                claimed.add(alert);
            }
        }
        return claimed;
    }

    private void createStockAlertNotification(Long userId, String productName) {
        if (notificationMapper == null || userId == null || userId <= 0) {
            return;
        }
        Notification notification = new Notification();
        notification.setUserId(userId);
        notification.setType(NOTIFICATION_TYPE_STOCK_ALERT);
        notification.setTitle(truncate("Back in stock: " + productName, 160));
        notification.setMessage(truncate(productName + " is back in stock and ready to order.", 4000));
        notification.setContentFormat("TEXT");
        notification.setIsRead(false);
        notification.setCreatedAt(LocalDateTime.now());
        try {
            if (transactionTemplate != null) {
                transactionTemplate.executeWithoutResult(status -> notificationMapper.insert(notification));
            } else {
                notificationMapper.insert(notification);
            }
        } catch (RuntimeException ex) {
            log.warn("Failed to create STOCK_ALERT notification for userId={} product={}", userId, productName, ex);
        }
    }

    private List<StockAlertResponse> toResponses(List<StockAlert> alerts) {
        if (alerts == null || alerts.isEmpty()) {
            return List.of();
        }
        Set<Long> productIds = alerts.stream()
                .map(StockAlert::getProductId)
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        Map<Long, Product> productsById = loadProductsById(productIds);
        List<StockAlertResponse> responses = new ArrayList<>(alerts.size());
        for (StockAlert alert : alerts) {
            responses.add(StockAlertResponse.from(alert, productsById.get(alert.getProductId())));
        }
        return responses;
    }

    private Map<Long, Product> loadProductsById(Collection<Long> productIds) {
        if (productIds == null || productIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<Product> products = productRepository.findAllById(productIds);
        if (products == null || products.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, Product> map = new HashMap<>(products.size());
        for (Product product : products) {
            if (product != null && product.getId() != null) {
                map.putIfAbsent(product.getId(), product);
            }
        }
        return map;
    }

    private Map<Long, User> loadUsersById(Collection<Long> userIds) {
        if (userIds == null || userIds.isEmpty() || userRepository == null) {
            return Collections.emptyMap();
        }
        List<User> users = userRepository.findAllById(userIds);
        if (users == null || users.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, User> map = new HashMap<>(users.size());
        for (User user : users) {
            if (user != null && user.getId() != null) {
                map.putIfAbsent(user.getId(), user);
            }
        }
        return map;
    }

    private String resolveUserEmail(Long userId) {
        if (userRepository == null || userId == null) {
            return null;
        }
        return userRepository.findById(userId)
                .map(User::getEmail)
                .map(this::normalizeEmail)
                .orElse(null);
    }

    private List<Long> normalizeSyncProductIds(List<Long> productIds) {
        if (productIds == null || productIds.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<Long> unique = new LinkedHashSet<>();
        for (Long productId : productIds) {
            if (productId != null && productId > 0) {
                unique.add(productId);
                if (unique.size() >= MAX_ALERTS_PER_USER) {
                    break;
                }
            }
        }
        return new ArrayList<>(unique);
    }

    private String resolveProductName(Product product, Long productId) {
        if (product != null && product.getName() != null && !product.getName().trim().isEmpty()) {
            return product.getName().trim();
        }
        return "Product #" + productId;
    }

    private String normalizeEmail(String email) {
        if (email == null) {
            return null;
        }
        String trimmed = email.trim();
        if (trimmed.isEmpty() || trimmed.length() > 160) {
            return null;
        }
        return trimmed;
    }

    private String truncate(String value, int maxLength) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        return trimmed.length() <= maxLength ? trimmed : trimmed.substring(0, maxLength);
    }

    private void requirePositiveId(Long id, String label) {
        if (id == null || id <= 0) {
            throw new IllegalArgumentException(label + " ID must be positive");
        }
    }
}
