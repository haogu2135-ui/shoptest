package com.example.shop.service;

import com.example.shop.controller.OrderController;
import com.example.shop.dto.ClaimableGuestOrdersResponse;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.GuestOrderClaimRequest;
import com.example.shop.dto.GuestOrderClaimResponse;
import com.example.shop.dto.LoyaltySummaryResponse;
import com.example.shop.entity.InventoryStockLedger;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.User;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.InventoryStockLedgerRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.security.UserDetailsImpl;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

import java.io.InputStream;
import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round11OrdersClaimHardeningTest {

    // --- #453.1 [P0]: Upgraded guest account clears guest_order & revokes public guest classification ---

    @Test
    @SuppressWarnings("unchecked")
    void userServiceRegisterGuestUpgradeClearsGuestOrderFlagsAndInvalidatesOrderCaches() {
        UserMapper userMapper = mock(UserMapper.class);
        PasswordEncoder passwordEncoder = mock(PasswordEncoder.class);
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderService orderService = mock(OrderService.class);
        ObjectProvider<OrderService> orderServiceProvider = mock(ObjectProvider.class);

        User existingGuest = new User();
        existingGuest.setId(77L);
        existingGuest.setUsername("guest_alice_abc");
        existingGuest.setEmail("alice@example.com");
        existingGuest.setStatus("GUEST");

        User upgraded = new User();
        upgraded.setId(77L);
        upgraded.setUsername("alice");
        upgraded.setEmail("alice@example.com");
        upgraded.setPhone("5551234567");
        upgraded.setStatus("ACTIVE");

        when(userMapper.findByUsernameOrPhoneOrEmail("alice@example.com")).thenReturn(existingGuest);
        when(userMapper.findByUsername("alice")).thenReturn(null);
        when(userMapper.findByPhone("5551234567")).thenReturn(null);
        when(passwordEncoder.encode("StrongPass123!")).thenReturn("encoded-pass");
        when(orderRepository.clearGuestFlagsForUser(77L)).thenReturn(2);
        when(orderServiceProvider.getIfAvailable()).thenReturn(orderService);
        when(userMapper.findById(77L)).thenReturn(upgraded);

        UserService userService = new UserService(userMapper, passwordEncoder);
        ReflectionTestUtils.setField(userService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(userService, "orderServiceProvider", orderServiceProvider);

        User payload = new User();
        payload.setUsername("alice");
        payload.setEmail("alice@example.com");
        payload.setPhone("5551234567");
        payload.setPassword("StrongPass123!");

        User result = userService.register(payload, true);

        assertEquals("ACTIVE", result.getStatus());
        verify(userMapper).update(any(User.class));
        verify(orderRepository).clearGuestFlagsForUser(77L);
        verify(orderService).invalidateOrderReadCaches();
    }

    @Test
    void orderServiceIsGuestOrderDoesNotTreatUpgradedRegisteredOwnerWithLegacyPrefixAsGuest() {
        UserRepository userRepository = mock(UserRepository.class);
        User activeMember = new User();
        activeMember.setId(88L);
        activeMember.setEmail("alice@example.com");
        activeMember.setStatus("ACTIVE");
        when(userRepository.findById(88L)).thenReturn(Optional.of(activeMember));

        User guestUser = new User();
        guestUser.setId(89L);
        guestUser.setEmail("guest@example.com");
        guestUser.setStatus("GUEST");
        when(userRepository.findById(89L)).thenReturn(Optional.of(guestUser));

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "userRepository", userRepository);

        Order upgradedLegacyOrder = new Order();
        upgradedLegacyOrder.setId(1L);
        upgradedLegacyOrder.setUserId(88L);
        upgradedLegacyOrder.setGuestOrder(false);
        upgradedLegacyOrder.setShippingAddress("[Guest] Alice / 555-0100 / alice@example.com / 10 Oak St");
        assertFalse(orderService.isGuestOrder(upgradedLegacyOrder),
                "Active registered user with guestOrder=false must NOT be classified as guest even with legacy [Guest] prefix");

        Order activeGuestUserOrder = new Order();
        activeGuestUserOrder.setId(2L);
        activeGuestUserOrder.setUserId(89L);
        activeGuestUserOrder.setGuestOrder(false);
        activeGuestUserOrder.setShippingAddress("10 Oak St");
        assertTrue(orderService.isGuestOrder(activeGuestUserOrder),
                "Order owned by a GUEST user must still be classified as guest");

        Order orphanLegacyOrder = new Order();
        orphanLegacyOrder.setId(3L);
        orphanLegacyOrder.setUserId(999L);
        orphanLegacyOrder.setGuestOrder(null);
        orphanLegacyOrder.setShippingAddress("[Guest] Orphan / 555 / orphan@example.com / 1 St");
        when(userRepository.findById(999L)).thenReturn(Optional.empty());
        assertTrue(orderService.isGuestOrder(orphanLegacyOrder),
                "Orphan legacy [Guest] order without a registered owner remains classified as guest");
    }

    @Test
    void orderMapperXmlClassificationClearAndClaimSqlWorkEndToEnd() throws Exception {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:r11_order_mapper_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1");
        ds.setUser("sa");
        ds.setPassword("");

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("CREATE ALIAS IF NOT EXISTS SUBSTRING_INDEX AS $$ "
                    + "String subIdx(String str, String delim, int count) { "
                    + "if (str == null || delim == null) return str; "
                    + "int idx = str.indexOf(delim); return idx >= 0 ? str.substring(0, idx) : str; } $$");
            stmt.execute("DROP TABLE IF EXISTS orders");
            stmt.execute("DROP TABLE IF EXISTS users");
            stmt.execute("CREATE TABLE users ("
                    + "id BIGINT PRIMARY KEY, username VARCHAR(100), email VARCHAR(120), phone VARCHAR(50), status VARCHAR(20))");
            stmt.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, order_no VARCHAR(32), user_id BIGINT NOT NULL, "
                    + "total_amount DECIMAL(10,2), original_amount DECIMAL(10,2), discount_amount DECIMAL(10,2), "
                    + "shipping_fee DECIMAL(10,2), user_coupon_id BIGINT, coupon_id BIGINT, coupon_name VARCHAR(100), "
                    + "status VARCHAR(32), shipping_address VARCHAR(255), recipient_name VARCHAR(100), "
                    + "recipient_phone VARCHAR(50), contact_email VARCHAR(120), customer_note VARCHAR(255), "
                    + "guest_order BOOLEAN DEFAULT FALSE, payment_method VARCHAR(50), tracking_number VARCHAR(100), "
                    + "tracking_carrier_code VARCHAR(80), tracking_carrier_name VARCHAR(100), "
                    + "return_tracking_number VARCHAR(100), return_reason VARCHAR(255), "
                    + "return_rejection_reason VARCHAR(255), return_image_urls VARCHAR(500), "
                    + "refunded_amount DECIMAL(10,2) DEFAULT 0.00, invoice_requested BOOLEAN DEFAULT FALSE, "
                    + "tax_rfc VARCHAR(13), tax_legal_name VARCHAR(200), tax_cfdi_use VARCHAR(10), "
                    + "tax_postal_code VARCHAR(10), tax_regime VARCHAR(10), "
                    + "return_requested_at TIMESTAMP NULL, return_approved_at TIMESTAMP NULL, "
                    + "return_rejected_at TIMESTAMP NULL, return_shipped_at TIMESTAMP NULL, "
                    + "returned_at TIMESTAMP NULL, refunded_at TIMESTAMP NULL, shipped_at TIMESTAMP NULL, "
                    + "completed_at TIMESTAMP NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, "
                    + "updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");

            stmt.execute("INSERT INTO users (id, username, email, phone, status) VALUES (10, 'alice', 'alice@test.com', '5551', 'ACTIVE')");
            stmt.execute("INSERT INTO users (id, username, email, phone, status) VALUES (11, 'guest_alice', 'alice@test.com', NULL, 'GUEST')");
            stmt.execute("INSERT INTO users (id, username, email, phone, status) VALUES (12, 'bob', 'bob@test.com', '5552', 'ACTIVE')");

            // 1: Upgraded active user's order with guest_order=FALSE and legacy [Guest] prefix -> MUST be REGISTERED
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, shipping_address, contact_email, guest_order, payment_method) "
                    + "VALUES (1, 'SO-UPGRADED-LEGACY', 10, 200.00, 'COMPLETED', '[Guest] Alice / 123 Main', 'alice@test.com', FALSE, 'STRIPE')");
            // 2: Active user's lingering guest_order=TRUE order -> claimable & cleared by clearGuestFlagsForUser
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, shipping_address, contact_email, guest_order, payment_method) "
                    + "VALUES (2, 'SO-LINGERING-GUEST', 10, 350.00, 'COMPLETED', '[Guest] Alice / 456 Oak', 'alice@test.com', TRUE, 'STRIPE')");
            // 3: Separate GUEST user row's order -> claimable
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, shipping_address, contact_email, guest_order, payment_method) "
                    + "VALUES (3, 'SO-GUEST-ROW', 11, 500.00, 'COMPLETED', '[Guest] Alice / 789 Pine', 'ALICE@TEST.COM', TRUE, 'STRIPE')");
            // 4: Cancelled guest order -> excluded from claimable list
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, shipping_address, contact_email, guest_order, payment_method) "
                    + "VALUES (4, 'SO-GUEST-CANCELLED', 11, 100.00, 'CANCELLED', 'Addr', 'alice@test.com', TRUE, 'STRIPE')");
            // 5: Another registered user's non-guest order using alice's contact email -> NOT claimable
            stmt.execute("INSERT INTO orders (id, order_no, user_id, total_amount, status, shipping_address, contact_email, guest_order, payment_method) "
                    + "VALUES (5, 'SO-BOB-REGISTERED', 12, 400.00, 'COMPLETED', 'Bob St', 'alice@test.com', FALSE, 'STRIPE')");
        }

        Configuration config = new Configuration(new Environment("test", new JdbcTransactionFactory(), ds));
        config.addMapper(OrderRepository.class);
        try (InputStream xml = Resources.getResourceAsStream("mapper/OrderMapper.xml")) {
            new XMLMapperBuilder(xml, config, "mapper/OrderMapper.xml", config.getSqlFragments()).parse();
        }
        SqlSessionFactory factory = new SqlSessionFactoryBuilder().build(config);

        try (SqlSession session = factory.openSession(true)) {
            OrderRepository repo = session.getMapper(OrderRepository.class);

            Order upgradedLegacy = repo.findById(1L);
            assertFalse(Boolean.TRUE.equals(upgradedLegacy.getGuestOrder()));
            assertEquals("REGISTERED", upgradedLegacy.getCustomerType());

            List<Order> claimable = repo.findClaimableGuestOrdersByEmail("alice@test.com", "alice@test.com", null, 50);
            assertEquals(2, claimable.size());
            assertTrue(claimable.stream().anyMatch(o -> "SO-LINGERING-GUEST".equals(o.getOrderNo())));
            assertTrue(claimable.stream().anyMatch(o -> "SO-GUEST-ROW".equals(o.getOrderNo())));

            // Claim order #3 atomically to user 10
            int claimedRows = repo.claimGuestOrderToUser(3L, 10L, "Alice / 789 Pine");
            assertEquals(1, claimedRows);
            // Second attempt is idempotently rejected (no longer a guest order)
            assertEquals(0, repo.claimGuestOrderToUser(3L, 10L, "Alice / 789 Pine"));

            Order claimedOrder3 = repo.findById(3L);
            assertEquals(10L, claimedOrder3.getUserId());
            assertFalse(Boolean.TRUE.equals(claimedOrder3.getGuestOrder()));
            assertEquals("REGISTERED", claimedOrder3.getCustomerType());
            assertEquals("Alice / 789 Pine", claimedOrder3.getShippingAddress());

            // clearGuestFlagsForUser clears remaining guest_order=TRUE and legacy [Guest] prefix for user 10
            int cleared = repo.clearGuestFlagsForUser(10L);
            assertEquals(2, cleared);
            Order clearedOrder1 = repo.findById(1L);
            Order clearedOrder2 = repo.findById(2L);
            assertEquals("Alice / 123 Main", clearedOrder1.getShippingAddress());
            assertEquals("Alice / 456 Oak", clearedOrder2.getShippingAddress());
            assertFalse(Boolean.TRUE.equals(clearedOrder2.getGuestOrder()));
            assertEquals("REGISTERED", clearedOrder2.getCustomerType());

            // No claimable guest orders remain for alice
            assertTrue(repo.findClaimableGuestOrdersByEmail("alice@test.com", "alice@test.com", null, 50).isEmpty());
        }
    }

    // --- #453.2 [P1]: InventoryStockLedgerService defers insert to afterCommit() inside active transaction ---

    @Test
    void inventoryStockLedgerDefersInsideActiveTransactionAndSkipsOnRollback() {
        InventoryStockLedgerRepository repo = mock(InventoryStockLedgerRepository.class);
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        TransactionStatus txStatus = mock(TransactionStatus.class);
        List<Integer> propagations = new ArrayList<>();
        when(txManager.getTransaction(any())).thenAnswer(inv -> {
            TransactionDefinition def = inv.getArgument(0);
            propagations.add(def.getPropagationBehavior());
            return txStatus;
        });

        InventoryStockLedgerService service = new InventoryStockLedgerService();
        ReflectionTestUtils.setField(service, "inventoryStockLedgerRepository", repo);
        ReflectionTestUtils.setField(service, "transactionManager", txManager);

        // Scenario A: Outer tx rolls back -> zero phantom ledger rows
        TransactionSynchronizationManager.initSynchronization();
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            service.recordMovement(10L, "ORDER_RESERVE", -2, 20, 18, "ORDER", "501", "CHECKOUT", "Reserved");
            verify(repo, never()).saveAndFlush(any());

            List<TransactionSynchronization> syncs = TransactionSynchronizationManager.getSynchronizations();
            assertEquals(1, syncs.size());
            // Simulate rollback: afterCompletion(STATUS_ROLLED_BACK), afterCommit NOT called
            syncs.forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
            verify(repo, never()).saveAndFlush(any());
            assertTrue(propagations.isEmpty());
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
            TransactionSynchronizationManager.clearSynchronization();
        }

        // Scenario B: Outer tx commits -> afterCommit persists in REQUIRES_NEW
        TransactionSynchronizationManager.initSynchronization();
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            service.recordMovement(10L, "ORDER_RESERVE", -2, 20, 18, "ORDER", "502", "CHECKOUT", "Reserved");
            verify(repo, never()).saveAndFlush(any());

            List<TransactionSynchronization> syncs = TransactionSynchronizationManager.getSynchronizations();
            assertEquals(1, syncs.size());
            syncs.forEach(TransactionSynchronization::afterCommit);
            verify(repo, times(1)).saveAndFlush(any(InventoryStockLedger.class));
            assertEquals(List.of(TransactionDefinition.PROPAGATION_REQUIRES_NEW), propagations);
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    // --- #453.3 [P1]: Partial item-scoped return after prior partial refund does NOT restock unreturned items ---

    @Test
    void completeReturnAfterPriorPartialRefundRestocksOnlyReturnedItemsEvenWhenMoneyExhausted() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        RefundService refundService = mock(RefundService.class);

        // $100 order: Item A ($80, qty 1, RETURNED) + Item B ($20, qty 1, KEPT by customer)
        // Prior goodwill refund: $25 -> remaining $75. Proportional return = $80 >= $75 -> scopedReturnAmount == null!
        Order order = new Order();
        order.setId(1101L);
        order.setOrderNo("SO-R11-PARTIAL-RET");
        order.setStatus("RETURN_SHIPPED");
        order.setTotalAmount(new BigDecimal("100.00"));
        order.setRefundedAmount(new BigDecimal("25.00"));
        order.setReturnReason("Item A defective");

        OrderItem itemA = orderItem(1L, 1101L, 101L, 1, "80.00", 1);
        OrderItem itemB = orderItem(2L, 1101L, 102L, 1, "20.00", 0);

        Payment paid = new Payment();
        paid.setId(901L);
        paid.setOrderId(1101L);
        paid.setStatus("PAID");
        paid.setAmount(new BigDecimal("100.00"));
        paid.setRefundedAmount(new BigDecimal("25.00"));

        Payment refunded = new Payment();
        refunded.setId(901L);
        refunded.setOrderId(1101L);
        refunded.setStatus("REFUNDED");
        refunded.setAmount(new BigDecimal("100.00"));
        refunded.setRefundedAmount(new BigDecimal("100.00"));

        when(orderRepository.findById(1101L)).thenReturn(order);
        when(orderRepository.markReturnRefundingIfCurrent(1101L, "RETURN_SHIPPED", "RETURN_REFUNDING")).thenReturn(1);
        when(paymentRepository.findLatestPaidByOrderId(1101L)).thenReturn(paid);
        when(orderItemRepository.findByOrderId(1101L)).thenReturn(List.of(itemA, itemB));
        when(refundService.refundPaidPayment(order, "Item A defective")).thenReturn(refunded);
        when(orderRepository.completeReturnAndRefundIfCurrent(1101L, "RETURN_REFUNDING")).thenReturn(1);
        when(productRepository.increaseStock(101L, 1)).thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);

        assertTrue(service.completeReturn(1101L));

        verify(productRepository).increaseStock(101L, 1);
        verify(productRepository, never()).increaseStock(eq(102L), anyInt());
        verify(orderItemRepository).updateRestockedQuantity(1L, 1);
        verify(orderItemRepository, never()).updateRestockedQuantity(eq(2L), anyInt());
    }

    // --- #453.4 [P1]: finalizeDirectOrderRefund RETURN_REFUNDING recovery derives status from lifecycle timestamps ---

    @Test
    void refundOrderCrashRecoveryFromReturnRefundingDerivesStatusFromLifecycleTimestamps() {
        assertRecoveryStatus(null, null, null, "PENDING_SHIPMENT");
        assertRecoveryStatus(LocalDateTime.of(2026, 12, 1, 8, 0), null, null, "SHIPPED");
        assertRecoveryStatus(LocalDateTime.of(2026, 12, 1, 8, 0), LocalDateTime.of(2026, 12, 2, 8, 0), null, "RETURNED");
        assertRecoveryStatus(LocalDateTime.of(2026, 12, 1, 8, 0), LocalDateTime.of(2026, 12, 2, 8, 0),
                LocalDateTime.of(2026, 12, 3, 8, 0), "COMPLETED");
    }

    private void assertRecoveryStatus(LocalDateTime shippedAt,
                                      LocalDateTime returnShippedAt,
                                      LocalDateTime completedAt,
                                      String expectedNextStatus) {
        OrderRepository orderRepository = mock(OrderRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);
        RefundService refundService = mock(RefundService.class);

        Order order = new Order();
        order.setId(1102L);
        order.setOrderNo("SO-R11-REC-" + expectedNextStatus);
        order.setStatus("RETURN_REFUNDING");
        order.setTotalAmount(new BigDecimal("500.00"));
        order.setRefundedAmount(BigDecimal.ZERO);
        order.setShippedAt(shippedAt);
        order.setReturnShippedAt(returnShippedAt);
        order.setCompletedAt(completedAt);

        Payment livePayment = new Payment();
        livePayment.setId(902L);
        livePayment.setOrderId(1102L);
        livePayment.setAmount(new BigDecimal("500.00"));
        livePayment.setRefundedAmount(new BigDecimal("100.00"));
        livePayment.setStatus("PAID");

        when(orderRepository.findById(1102L)).thenReturn(order);
        when(paymentRepository.findLatestPaidByOrderId(1102L)).thenReturn(livePayment);
        when(orderRepository.recordPartialRefund(
                1102L, "RETURN_REFUNDING", expectedNextStatus, "Partial recovery", new BigDecimal("100.00")))
                .thenReturn(1);

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "paymentRepository", paymentRepository);
        ReflectionTestUtils.setField(service, "refundService", refundService);

        service.refundOrder(1102L, "Partial recovery", false, null, new BigDecimal("100.00"));

        verify(orderRepository).recordPartialRefund(
                1102L, "RETURN_REFUNDING", expectedNextStatus, "Partial recovery", new BigDecimal("100.00"));
        assertEquals(expectedNextStatus, order.getStatus());
    }

    // --- #453.5a [P1]: Concurrent guest checkout user insert isolated in REQUIRES_NEW ---

    @Test
    void getOrCreateGuestUserLockedIsolatesInsertAndCollisionRecoveryInRequiresNew() {
        UserRepository userRepository = mock(UserRepository.class);
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        TransactionStatus txStatus = mock(TransactionStatus.class);
        List<Integer> propagations = new ArrayList<>();
        when(txManager.getTransaction(any())).thenAnswer(inv -> {
            TransactionDefinition def = inv.getArgument(0);
            propagations.add(def.getPropagationBehavior());
            return txStatus;
        });

        User racedGuest = new User();
        racedGuest.setId(305L);
        racedGuest.setEmail("race@example.com");
        racedGuest.setStatus("GUEST");

        when(userRepository.findByEmail("race@example.com"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(racedGuest));
        when(userRepository.saveAndFlush(any(User.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate key uk_users_email"));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "transactionManager", txManager);

        GuestCheckoutRequest req = new GuestCheckoutRequest();
        req.setGuestEmail("race@example.com");
        req.setShippingAddress("123 Main St");

        Long guestUserId = ReflectionTestUtils.invokeMethod(service, "getOrCreateGuestUserLocked", req, "race@example.com");

        assertEquals(305L, guestUserId);
        assertEquals(List.of(
                TransactionDefinition.PROPAGATION_REQUIRES_NEW,
                TransactionDefinition.PROPAGATION_REQUIRES_NEW), propagations);
        verify(txManager).rollback(txStatus);
        verify(txManager).commit(txStatus);
    }

    // --- #453.5b [P1]: Legacy /orders/checkout & /orders/me/claim-guest-order rate limits ---

    @Test
    void rateLimitServiceEnforcesCheckoutMeLimitOnLegacyCheckoutAndLimitsClaimGuestOrder() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getBoolean(anyString(), any(Boolean.class))).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getString(anyString(), anyString())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getInt("traffic.rate-limit.member-checkout-per-minute", 10)).thenReturn(2);
        when(runtimeConfig.getInt("traffic.rate-limit.guest-order-claim-per-minute", 10)).thenReturn(2);

        ClientIpResolver ipResolver = mock(ClientIpResolver.class);
        when(ipResolver.resolve(any())).thenReturn("198.51.100.10");

        RateLimitService rateLimitService = new RateLimitService(runtimeConfig, ipResolver);
        Authentication auth = memberAuth(42L, "alice", "alice@example.com");

        // Shared checkout:me bucket across /orders/checkout/me and legacy /orders/checkout
        MockHttpServletRequest meCheckout = new MockHttpServletRequest("POST", "/orders/checkout/me");
        MockHttpServletRequest legacyCheckout = new MockHttpServletRequest("POST", "/orders/checkout");
        assertTrue(rateLimitService.check(meCheckout, auth).isAllowed());
        assertTrue(rateLimitService.check(legacyCheckout, auth).isAllowed());
        RateLimitService.Decision thirdCheckout = rateLimitService.check(legacyCheckout, auth);
        assertFalse(thirdCheckout.isAllowed(), "Legacy POST /orders/checkout must share checkout:me limit");
        assertEquals(2, thirdCheckout.getLimit());

        // Dedicated orders:claim-guest limit on POST /orders/me/claim-guest-order
        MockHttpServletRequest claimReq = new MockHttpServletRequest("POST", "/orders/me/claim-guest-order");
        assertTrue(rateLimitService.check(claimReq, auth).isAllowed());
        assertTrue(rateLimitService.check(claimReq, auth).isAllowed());
        RateLimitService.Decision thirdClaim = rateLimitService.check(claimReq, auth);
        assertFalse(thirdClaim.isAllowed(), "POST /orders/me/claim-guest-order must enforce claim rate limit");
        assertEquals(2, thirdClaim.getLimit());
    }

    // --- #453 U1: Authenticated Guest-to-Member Order Claim + Retroactive Loyalty Points ---

    @Test
    void getClaimableGuestOrdersComputesEligibleSpendItemCountAndTierEstimatedPoints() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        LoyaltyService loyaltyService = mock(LoyaltyService.class);

        User member = new User();
        member.setId(50L);
        member.setEmail("alice@example.com");
        member.setStatus("ACTIVE");
        when(userRepository.findById(50L)).thenReturn(Optional.of(member));

        Order completedGuest = new Order();
        completedGuest.setId(501L);
        completedGuest.setOrderNo("SO-GUEST-1");
        completedGuest.setStatus("COMPLETED");
        completedGuest.setTotalAmount(new BigDecimal("1000.00"));
        completedGuest.setRefundedAmount(new BigDecimal("200.00"));
        completedGuest.setCreatedAt(LocalDateTime.of(2026, 11, 20, 12, 0));

        Order shippedGuest = new Order();
        shippedGuest.setId(502L);
        shippedGuest.setOrderNo("SO-GUEST-2");
        shippedGuest.setStatus("SHIPPED");
        shippedGuest.setTotalAmount(new BigDecimal("400.00"));
        shippedGuest.setRefundedAmount(BigDecimal.ZERO);
        shippedGuest.setCreatedAt(LocalDateTime.of(2026, 11, 25, 12, 0));

        when(orderRepository.findClaimableGuestOrdersByEmail("alice@example.com", "alice@example.com", null, 100))
                .thenReturn(List.of(completedGuest, shippedGuest));
        when(orderItemRepository.findByOrderIds(List.of(501L, 502L))).thenReturn(List.of(
                orderItem(1L, 501L, 10L, 2, "400.00", 0),
                orderItem(2L, 501L, 11L, 1, "200.00", 0),
                orderItem(3L, 502L, 12L, 4, "100.00", 0)
        ));
        when(loyaltyService.getMyLoyaltySummary(50L)).thenReturn(new LoyaltySummaryResponse(
                300, 300, new BigDecimal("2500.00"), "SILVER", new BigDecimal("1.25"),
                "GOLD", new BigDecimal("3500.00"), List.of(), List.of()));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "loyaltyService", loyaltyService);

        ClaimableGuestOrdersResponse response = service.getClaimableGuestOrders(50L);

        assertEquals(2, response.getCount());
        assertEquals(new BigDecimal("800.00"), response.getTotalEligibleSpend());
        assertEquals(1000, response.getEstimatedLoyaltyPoints()); // 800.00 * 1.25 = 1000
        assertEquals(2, response.getOrders().size());

        ClaimableGuestOrdersResponse.ClaimableOrderItem first = response.getOrders().get(0);
        assertEquals(501L, first.getId());
        assertEquals("SO-GUEST-1", first.getOrderNo());
        assertEquals(3, first.getItemCount());
        assertTrue(first.isEligibleForLoyalty());
        assertEquals(1000, first.getEstimatedPoints());

        ClaimableGuestOrdersResponse.ClaimableOrderItem second = response.getOrders().get(1);
        assertEquals(502L, second.getId());
        assertEquals(4, second.getItemCount());
        assertFalse(second.isEligibleForLoyalty());
        assertEquals(0, second.getEstimatedPoints());
    }

    @Test
    void claimGuestOrdersReassignsStripsLegacyPrefixAwardsLoyaltyForCompletedAndRejectsUnknownOrderNo() {
        OrderRepository orderRepository = mock(OrderRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        LoyaltyService loyaltyService = mock(LoyaltyService.class);

        User member = new User();
        member.setId(50L);
        member.setEmail("alice@example.com");
        member.setStatus("ACTIVE");
        when(userRepository.findById(50L)).thenReturn(Optional.of(member));

        Order completedGuest = new Order();
        completedGuest.setId(601L);
        completedGuest.setOrderNo("SO-CLAIM-1");
        completedGuest.setUserId(901L);
        completedGuest.setStatus("COMPLETED");
        completedGuest.setGuestOrder(true);
        completedGuest.setContactEmail("alice@example.com");
        completedGuest.setShippingAddress("[Guest] Alice / 123 Oak St");
        completedGuest.setTotalAmount(new BigDecimal("500.00"));

        Order shippedGuest = new Order();
        shippedGuest.setId(602L);
        shippedGuest.setOrderNo("SO-CLAIM-2");
        shippedGuest.setUserId(901L);
        shippedGuest.setStatus("SHIPPED");
        shippedGuest.setGuestOrder(true);
        shippedGuest.setContactEmail("alice@example.com");
        shippedGuest.setShippingAddress("456 Maple Ave");
        shippedGuest.setTotalAmount(new BigDecimal("250.00"));

        when(orderRepository.findClaimableGuestOrdersByEmail("alice@example.com", "alice@example.com", null, 100))
                .thenReturn(List.of(completedGuest, shippedGuest));
        when(orderRepository.findByIdForUpdate(601L)).thenReturn(completedGuest);
        when(orderRepository.findByIdForUpdate(602L)).thenReturn(shippedGuest);
        when(orderRepository.claimGuestOrderToUser(601L, 50L, "Alice / 123 Oak St")).thenReturn(1);
        when(orderRepository.claimGuestOrderToUser(602L, 50L, "456 Maple Ave")).thenReturn(1);
        when(loyaltyService.awardPointsForCompletedOrder(completedGuest)).thenReturn(500);
        when(loyaltyService.getMyLoyaltySummary(50L)).thenReturn(new LoyaltySummaryResponse(
                800, 800, new BigDecimal("2100.00"), "SILVER", new BigDecimal("1.25"),
                "GOLD", new BigDecimal("3900.00"), List.of(), List.of()));

        OrderService service = new OrderService();
        ReflectionTestUtils.setField(service, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "loyaltyService", loyaltyService);

        GuestOrderClaimResponse response = service.claimGuestOrders(50L, null, true);

        assertEquals(2, response.getClaimedCount());
        assertEquals(List.of("SO-CLAIM-1", "SO-CLAIM-2"), response.getClaimedOrderNos());
        assertEquals(500, response.getTotalPointsAwarded());
        assertEquals(800, response.getNewPointsBalance());
        assertEquals("SILVER", response.getTier());
        assertEquals(50L, completedGuest.getUserId());
        assertFalse(Boolean.TRUE.equals(completedGuest.getGuestOrder()));
        assertEquals("Alice / 123 Oak St", completedGuest.getShippingAddress());
        verify(loyaltyService).awardPointsForCompletedOrder(completedGuest);
        verify(loyaltyService, never()).awardPointsForCompletedOrder(shippedGuest);

        // Single unknown orderNo returns 404
        when(orderRepository.findClaimableGuestOrdersByEmail("alice@example.com", "alice@example.com", "SO-OTHER", 1))
                .thenReturn(List.of());
        ResponseStatusException notFound = assertThrows(ResponseStatusException.class,
                () -> service.claimGuestOrders(50L, "SO-OTHER", false));
        assertEquals(HttpStatus.NOT_FOUND, notFound.getStatus());
    }

    @Test
    void orderControllerExposesAuthenticatedClaimEndpointsWithValidationAndAuditLogging() throws Exception {
        Method listMethod = OrderController.class.getMethod("getClaimableGuestOrders", Authentication.class);
        PreAuthorize listAuth = listMethod.getAnnotation(PreAuthorize.class);
        assertNotNull(listAuth);
        assertEquals("isAuthenticated()", listAuth.value());

        Method claimMethod = OrderController.class.getMethod(
                "claimGuestOrder", GuestOrderClaimRequest.class, Authentication.class, javax.servlet.http.HttpServletRequest.class);
        PreAuthorize claimAuth = claimMethod.getAnnotation(PreAuthorize.class);
        assertNotNull(claimAuth);
        assertEquals("isAuthenticated()", claimAuth.value());

        OrderModule orderModule = mock(OrderModule.class);
        OrderItemService orderItemService = mock(OrderItemService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        IpBlacklistService ipBlacklistService = mock(IpBlacklistService.class);

        OrderController controller = new OrderController(
                orderModule, orderItemService, auditLogService, ipBlacklistService);
        Authentication auth = memberAuth(50L, "alice", "alice@example.com");

        ClaimableGuestOrdersResponse expectedList = new ClaimableGuestOrdersResponse(
                1, new BigDecimal("300.00"), 300, List.of());
        when(orderModule.getClaimableGuestOrders(50L)).thenReturn(expectedList);

        ResponseEntity<ClaimableGuestOrdersResponse> listResp = controller.getClaimableGuestOrders(auth);
        assertEquals(HttpStatus.OK, listResp.getStatusCode());
        assertEquals(1, listResp.getBody().getCount());

        // Missing both orderNo and claimAll -> 400
        ResponseStatusException badReq = assertThrows(ResponseStatusException.class,
                () -> controller.claimGuestOrder(new GuestOrderClaimRequest("   ", false), auth,
                        new MockHttpServletRequest("POST", "/orders/me/claim-guest-order")));
        assertEquals(HttpStatus.BAD_REQUEST, badReq.getStatus());

        // Valid claimAll -> 200 + ORDER_GUEST_CLAIM audit record
        GuestOrderClaimResponse claimResult = new GuestOrderClaimResponse(
                2, List.of("SO-1", "SO-2"), 500, 500, "BRONZE");
        when(orderModule.claimGuestOrders(50L, null, true)).thenReturn(claimResult);
        MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/orders/me/claim-guest-order");

        ResponseEntity<GuestOrderClaimResponse> claimResp = controller.claimGuestOrder(
                new GuestOrderClaimRequest(null, true), auth, httpReq);
        assertEquals(HttpStatus.OK, claimResp.getStatusCode());
        assertEquals(2, claimResp.getBody().getClaimedCount());
        assertEquals(500, claimResp.getBody().getTotalPointsAwarded());
        verify(auditLogService).record(
                eq("ORDER_GUEST_CLAIM"), eq("SUCCESS"), eq(auth), eq("ORDER"), isNull(), eq(httpReq),
                contains("Claimed 2"), contains("totalPointsAwarded=500"));
    }

    private static OrderItem orderItem(Long id, Long orderId, Long productId, int qty, String price, int returnedQty) {
        OrderItem item = new OrderItem();
        item.setId(id);
        item.setOrderId(orderId);
        item.setProductId(productId);
        item.setQuantity(qty);
        item.setPrice(new BigDecimal(price));
        item.setReturnedQuantity(returnedQty);
        item.setRestockedQuantity(0);
        return item;
    }

    private static Authentication memberAuth(Long userId, String username, String email) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId, username, email, "ACTIVE", "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
