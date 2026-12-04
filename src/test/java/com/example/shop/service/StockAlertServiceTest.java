package com.example.shop.service;

import com.example.shop.dto.StockAlertResponse;
import com.example.shop.entity.Notification;
import com.example.shop.entity.Product;
import com.example.shop.entity.StockAlert;
import com.example.shop.entity.User;
import com.example.shop.repository.NotificationMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StockAlertServiceTest {
    private StockAlertRepository stockAlertRepository;
    private ProductRepository productRepository;
    private UserRepository userRepository;
    private NotificationMapper notificationMapper;
    private OrderEmailNotificationService orderEmailNotificationService;
    private StockAlertService service;

    @BeforeEach
    void setUp() {
        stockAlertRepository = mock(StockAlertRepository.class);
        productRepository = mock(ProductRepository.class);
        userRepository = mock(UserRepository.class);
        notificationMapper = mock(NotificationMapper.class);
        orderEmailNotificationService = mock(OrderEmailNotificationService.class);
        service = new StockAlertService(
                stockAlertRepository,
                productRepository,
                userRepository,
                notificationMapper,
                orderEmailNotificationService,
                null);
        when(stockAlertRepository.save(any(StockAlert.class))).thenAnswer(inv -> {
            StockAlert alert = inv.getArgument(0);
            if (alert.getId() == null) {
                alert.setId(100L);
            }
            return alert;
        });
    }

    @Test
    void subscribeCreatesActiveAlertForOutOfStockActiveProduct() {
        Product product = product(10L, "Ceramic Bowl", 0, "ACTIVE");
        User user = user(5L, "buyer@example.com");
        when(productRepository.findById(10L)).thenReturn(Optional.of(product));
        when(userRepository.findById(5L)).thenReturn(Optional.of(user));
        when(stockAlertRepository.findByUserIdAndProductId(5L, 10L)).thenReturn(Optional.empty());
        when(stockAlertRepository.countByUserId(5L)).thenReturn(0L);

        StockAlertResponse response = service.subscribe(5L, 10L);

        assertEquals(10L, response.getProductId());
        assertEquals("Ceramic Bowl", response.getProductName());
        assertEquals(StockAlert.STATUS_ACTIVE, response.getStatus());
        assertEquals("buyer@example.com", response.getEmail());
        assertFalse(response.isInStock());
        assertNotNull(response.getCreatedAt());
        verify(stockAlertRepository).save(any(StockAlert.class));
    }

    @Test
    void subscribeUpsertsExistingNotifiedAlertBackToActive() {
        Product product = product(10L, "Ceramic Bowl", 0, "ACTIVE");
        StockAlert existing = new StockAlert();
        existing.setId(42L);
        existing.setUserId(5L);
        existing.setProductId(10L);
        existing.setStatus(StockAlert.STATUS_NOTIFIED);
        existing.setNotifiedAt(LocalDateTime.now().minusDays(2));
        when(productRepository.findById(10L)).thenReturn(Optional.of(product));
        when(userRepository.findById(5L)).thenReturn(Optional.of(user(5L, "fresh@example.com")));
        when(stockAlertRepository.findByUserIdAndProductId(5L, 10L)).thenReturn(Optional.of(existing));

        StockAlertResponse response = service.subscribe(5L, 10L);

        assertEquals(42L, response.getId());
        assertEquals(StockAlert.STATUS_ACTIVE, response.getStatus());
        assertNull(response.getNotifiedAt());
        assertEquals("fresh@example.com", response.getEmail());
        verify(stockAlertRepository, never()).countByUserId(5L);
    }

    @Test
    void subscribeRejectsMissingInactiveInStockAndOverCap() {
        when(productRepository.findById(99L)).thenReturn(Optional.empty());
        ResponseStatusException notFound = assertThrows(ResponseStatusException.class, () -> service.subscribe(5L, 99L));
        assertEquals(HttpStatus.NOT_FOUND, notFound.getStatus());

        when(productRepository.findById(11L)).thenReturn(Optional.of(product(11L, "Hidden", 0, "INACTIVE")));
        assertThrows(IllegalStateException.class, () -> service.subscribe(5L, 11L));

        when(productRepository.findById(12L)).thenReturn(Optional.of(product(12L, "In Stock", 4, "ACTIVE")));
        ResponseStatusException conflict = assertThrows(ResponseStatusException.class, () -> service.subscribe(5L, 12L));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatus());

        when(productRepository.findById(13L)).thenReturn(Optional.of(product(13L, "OOS", 0, "ACTIVE")));
        when(stockAlertRepository.findByUserIdAndProductId(5L, 13L)).thenReturn(Optional.empty());
        when(stockAlertRepository.countByUserId(5L)).thenReturn((long) StockAlertService.MAX_ALERTS_PER_USER);
        assertThrows(IllegalStateException.class, () -> service.subscribe(5L, 13L));
    }

    @Test
    void subscribeHandlesConcurrentInsertRaceIdempotently() {
        Product product = product(10L, "Ceramic Bowl", 0, "ACTIVE");
        StockAlert raced = new StockAlert();
        raced.setId(88L);
        raced.setUserId(5L);
        raced.setProductId(10L);
        raced.setStatus(StockAlert.STATUS_NOTIFIED);

        when(productRepository.findById(10L)).thenReturn(Optional.of(product));
        when(userRepository.findById(5L)).thenReturn(Optional.of(user(5L, "buyer@example.com")));
        when(stockAlertRepository.findByUserIdAndProductId(5L, 10L))
                .thenReturn(Optional.empty(), Optional.of(raced));
        when(stockAlertRepository.countByUserId(5L)).thenReturn(1L);
        when(stockAlertRepository.save(any(StockAlert.class)))
                .thenThrow(new DataIntegrityViolationException("uk_stock_alerts_user_product"))
                .thenAnswer(inv -> inv.getArgument(0));

        StockAlertResponse response = service.subscribe(5L, 10L);

        assertEquals(88L, response.getId());
        assertEquals(StockAlert.STATUS_ACTIVE, response.getStatus());
    }

    @Test
    void syncAlertsMergesEligibleOutOfStockProductsAndRespectsCap() {
        StockAlert existingNotified = new StockAlert();
        existingNotified.setId(1L);
        existingNotified.setUserId(5L);
        existingNotified.setProductId(10L);
        existingNotified.setStatus(StockAlert.STATUS_NOTIFIED);

        Product p10 = product(10L, "OOS Reactivated", 0, "ACTIVE");
        Product p11 = product(11L, "OOS New", 0, "ACTIVE");
        Product p12 = product(12L, "Already In Stock", 5, "ACTIVE");
        Product p13 = product(13L, "Inactive Product", 0, "INACTIVE");

        when(stockAlertRepository.findByUserIdOrderByCreatedAtDesc(5L)).thenReturn(List.of(existingNotified));
        when(productRepository.findAllById(anyCollection())).thenReturn(List.of(p10, p11, p12, p13));
        when(userRepository.findById(5L)).thenReturn(Optional.of(user(5L, "sync@example.com")));

        List<StockAlertResponse> responses = service.syncAlerts(5L, List.of(10L, 11L, 12L, 13L, -1L));

        assertEquals(StockAlert.STATUS_ACTIVE, existingNotified.getStatus());
        verify(stockAlertRepository, times(2)).save(any(StockAlert.class));
        assertFalse(responses.isEmpty());
    }

    @Test
    void notifyRestockedProductsAtomicallyClaimsAlertsCreatesStockAlertNotificationAndEmails() {
        StockAlert alert1 = new StockAlert();
        alert1.setId(201L);
        alert1.setUserId(5L);
        alert1.setProductId(10L);
        alert1.setEmail("stored@example.com");
        alert1.setStatus(StockAlert.STATUS_ACTIVE);

        StockAlert alert2 = new StockAlert();
        alert2.setId(202L);
        alert2.setUserId(6L);
        alert2.setProductId(10L);
        alert2.setEmail(null);
        alert2.setStatus(StockAlert.STATUS_ACTIVE);

        StockAlert alreadyClaimedByAnotherNode = new StockAlert();
        alreadyClaimedByAnotherNode.setId(203L);
        alreadyClaimedByAnotherNode.setUserId(7L);
        alreadyClaimedByAnotherNode.setProductId(10L);
        alreadyClaimedByAnotherNode.setEmail("raced@example.com");
        alreadyClaimedByAnotherNode.setStatus(StockAlert.STATUS_ACTIVE);

        when(stockAlertRepository.findByProductIdInAndStatus(List.of(10L), StockAlert.STATUS_ACTIVE))
                .thenReturn(List.of(alert1, alert2, alreadyClaimedByAnotherNode));
        when(stockAlertRepository.markNotifiedIfActive(eq(201L), any(LocalDateTime.class))).thenReturn(1);
        when(stockAlertRepository.markNotifiedIfActive(eq(202L), any(LocalDateTime.class))).thenReturn(1);
        when(stockAlertRepository.markNotifiedIfActive(eq(203L), any(LocalDateTime.class))).thenReturn(0);
        when(productRepository.findAllById(anyCollection()))
                .thenReturn(List.of(product(10L, "Smart Feeder", 15, "ACTIVE")));
        when(userRepository.findAllById(anyCollection()))
                .thenReturn(List.of(user(5L, "stored@example.com"), user(6L, "fallback@example.com")));

        int notified = service.notifyRestockedProducts(List.of(10L, 10L));

        assertEquals(2, notified);
        assertEquals(StockAlert.STATUS_NOTIFIED, alert1.getStatus());
        assertNotNull(alert1.getNotifiedAt());

        ArgumentCaptor<Notification> notificationCaptor = ArgumentCaptor.forClass(Notification.class);
        verify(notificationMapper, times(2)).insert(notificationCaptor.capture());
        for (Notification n : notificationCaptor.getAllValues()) {
            assertEquals(StockAlertService.NOTIFICATION_TYPE_STOCK_ALERT, n.getType());
            assertTrue(n.getTitle().contains("Smart Feeder"));
            assertEquals(Boolean.FALSE, n.getIsRead());
        }

        verify(orderEmailNotificationService).trySendBackInStockEmail("stored@example.com", "Smart Feeder", 10L);
        verify(orderEmailNotificationService).trySendBackInStockEmail("fallback@example.com", "Smart Feeder", 10L);
        verify(orderEmailNotificationService, never()).trySendBackInStockEmail(eq("raced@example.com"), any(), any());
    }

    @Test
    void variantStockAwareSubscribeAndRestockUseVariantStocksWhenDefined() {
        Product inStockVariantProduct = product(21L, "Harness", 0, "ACTIVE");
        inStockVariantProduct.setVariantsList(List.of(
                java.util.Map.of("sku", "H-S", "stock", 0),
                java.util.Map.of("sku", "H-M", "stock", 4)));
        when(productRepository.findById(21L)).thenReturn(Optional.of(inStockVariantProduct));

        ResponseStatusException conflict = assertThrows(
                ResponseStatusException.class,
                () -> service.subscribe(5L, 21L));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatus());

        Product outOfStockVariantsOnly = product(22L, "Leash", 5, "ACTIVE");
        outOfStockVariantsOnly.setVariantsList(List.of(
                java.util.Map.of("sku", "L-S", "stock", 0),
                java.util.Map.of("sku", "L-M", "stock", 0)));
        User user = user(5L, "buyer@example.com");
        when(productRepository.findById(22L)).thenReturn(Optional.of(outOfStockVariantsOnly));
        when(userRepository.findById(5L)).thenReturn(Optional.of(user));
        when(stockAlertRepository.findByUserIdAndProductId(5L, 22L)).thenReturn(Optional.empty());
        when(stockAlertRepository.countByUserId(5L)).thenReturn(0L);

        StockAlertResponse subscribed = service.subscribe(5L, 22L);
        assertEquals(0, subscribed.getStock());
        assertFalse(subscribed.isInStock());

        StockAlert restockedAlert = new StockAlert();
        restockedAlert.setId(301L);
        restockedAlert.setUserId(5L);
        restockedAlert.setProductId(21L);
        restockedAlert.setEmail("buyer@example.com");
        restockedAlert.setStatus(StockAlert.STATUS_ACTIVE);

        when(productRepository.findAllById(anyCollection())).thenReturn(List.of(inStockVariantProduct));
        when(stockAlertRepository.findByProductIdInAndStatus(List.of(21L), StockAlert.STATUS_ACTIVE))
                .thenReturn(List.of(restockedAlert));
        when(stockAlertRepository.markNotifiedIfActive(eq(301L), any(LocalDateTime.class))).thenReturn(1);
        when(userRepository.findAllById(anyCollection())).thenReturn(List.of(user));

        int notified = service.notifyRestockedProducts(List.of(21L));
        assertEquals(1, notified);
        verify(notificationMapper).insert(any(Notification.class));
    }

    @Test
    void removeDeletesAlertForUserAndProduct() {
        service.remove(5L, 10L);
        verify(stockAlertRepository).deleteByUserIdAndProductId(5L, 10L);
    }

    private Product product(Long id, String name, int stock, String status) {
        Product product = new Product();
        product.setId(id);
        product.setName(name);
        product.setPrice(new BigDecimal("29.99"));
        product.setStock(stock);
        product.setStatus(status);
        product.setCategoryId(1L);
        return product;
    }

    private User user(Long id, String email) {
        User user = new User();
        user.setId(id);
        user.setUsername("user" + id);
        user.setEmail(email);
        return user;
    }
}
