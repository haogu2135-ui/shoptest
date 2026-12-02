package com.example.shop.service;

import com.example.shop.entity.PetProfile;
import com.example.shop.entity.Product;
import com.example.shop.entity.StockAlert;
import com.example.shop.entity.User;
import com.example.shop.repository.AdminAnalyticsRepository;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.NotificationMapper;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SavedCartItemRepository;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.UserAddressMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.repository.WishlistMapper;
import com.example.shop.websocket.SupportWebSocketHandler;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.InputStream;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class Round10SecurityPrivacyAnalyticsTest {

    // =========================================================================
    // #419.3 [P0] Support WebSocket Inbound Authorization & AdminRoleService Status Guard
    // =========================================================================

    @Test
    void supportWebSocketInboundFramesRejectBannedDeletedAndPasswordChangedCustomersBeforeProcessing() throws Exception {
        for (String scenario : List.of("BANNED", "DELETED", "PASSWORD_CHANGED")) {
            for (String frame : List.of(
                    "{\"type\":\"PING\"}",
                    "{\"type\":\"SEND\",\"content\":\"still here\"}",
                    "{\"type\":\"READ\",\"sessionId\":55}",
                    "{\"type\":\"CLOSE\",\"sessionId\":55}")) {
                TokenBlacklistService tokenBlacklistService = mock(TokenBlacklistService.class);
                UserMapper userMapper = mock(UserMapper.class);
                AdminRoleService adminRoleService = mock(AdminRoleService.class);
                SupportService supportService = mock(SupportService.class);
                SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
                RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
                when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));

                TestableSupportWebSocketHandler handler = new TestableSupportWebSocketHandler(
                        tokenBlacklistService, userMapper, adminRoleService, supportService,
                        auditLogService, new ObjectMapper(), runtimeConfig, mock(SupportWebSocketTicketService.class));

                User customer = new User();
                customer.setId(42L);
                customer.setUsername("mia");
                customer.setRole("USER");
                customer.setStatus("PASSWORD_CHANGED".equals(scenario) ? "ACTIVE" : scenario);
                if ("PASSWORD_CHANGED".equals(scenario)) {
                    customer.setPasswordChangedAt(LocalDateTime.now().plusMinutes(1));
                }
                when(userMapper.findById(42L)).thenReturn(customer);

                WebSocketSession socket = mock(WebSocketSession.class);
                Map<String, Object> attrs = new ConcurrentHashMap<>();
                attrs.put("userId", 42L);
                attrs.put("role", "USER");
                attrs.put("authenticatedAtMillis", System.currentTimeMillis() - 60_000L);
                when(socket.isOpen()).thenReturn(true);
                when(socket.getAttributes()).thenReturn(attrs);

                handler.dispatchTextMessage(socket, new TextMessage(frame));

                ArgumentCaptor<CloseStatus> closeCaptor = ArgumentCaptor.forClass(CloseStatus.class);
                verify(socket).close(closeCaptor.capture());
                assertEquals(CloseStatus.POLICY_VIOLATION.getCode(), closeCaptor.getValue().getCode(),
                        "Scenario " + scenario + " frame " + frame + " must close with POLICY_VIOLATION");
                verify(socket, never()).sendMessage(any());
                verifyNoInteractions(supportService);
                assertNull(attrs.get("lastActivityAt"),
                        "Unauthorized frame must not refresh lastActivityAt for scenario " + scenario);
            }
        }
    }

    @Test
    void supportWebSocketInboundFramesRejectBannedDeletedPasswordChangedAndRevokedAdminsBeforeProcessing() throws Exception {
        for (String scenario : List.of("BANNED", "DELETED", "PASSWORD_CHANGED", "DEMOTED", "PERMISSION_REVOKED")) {
            for (String frame : List.of(
                    "{\"type\":\"PING\"}",
                    "{\"type\":\"SEND\",\"sessionId\":55,\"content\":\"reply\"}",
                    "{\"type\":\"READ\",\"sessionId\":55}",
                    "{\"type\":\"CLOSE\",\"sessionId\":55}")) {
                TokenBlacklistService tokenBlacklistService = mock(TokenBlacklistService.class);
                UserMapper userMapper = mock(UserMapper.class);
                AdminRoleService adminRoleService = mock(AdminRoleService.class);
                SupportService supportService = mock(SupportService.class);
                SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
                RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
                when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));

                TestableSupportWebSocketHandler handler = new TestableSupportWebSocketHandler(
                        tokenBlacklistService, userMapper, adminRoleService, supportService,
                        auditLogService, new ObjectMapper(), runtimeConfig, mock(SupportWebSocketTicketService.class));

                User admin = new User();
                admin.setId(7L);
                admin.setUsername("ops_admin");
                admin.setRole("DEMOTED".equals(scenario) ? "USER" : "ADMIN");
                admin.setStatus(("BANNED".equals(scenario) || "DELETED".equals(scenario)) ? scenario : "ACTIVE");
                if ("PASSWORD_CHANGED".equals(scenario)) {
                    admin.setPasswordChangedAt(LocalDateTime.now().plusMinutes(1));
                }
                when(userMapper.findById(7L)).thenReturn(admin);
                when(adminRoleService.canAccess(7L, "/admin/support"))
                        .thenReturn(!"PERMISSION_REVOKED".equals(scenario));

                WebSocketSession socket = mock(WebSocketSession.class);
                Map<String, Object> attrs = new ConcurrentHashMap<>();
                attrs.put("userId", 7L);
                attrs.put("role", "ADMIN");
                attrs.put("authenticatedAtMillis", System.currentTimeMillis() - 60_000L);
                when(socket.isOpen()).thenReturn(true);
                when(socket.getAttributes()).thenReturn(attrs);

                handler.dispatchTextMessage(socket, new TextMessage(frame));

                ArgumentCaptor<CloseStatus> closeCaptor = ArgumentCaptor.forClass(CloseStatus.class);
                verify(socket).close(closeCaptor.capture());
                assertEquals(CloseStatus.POLICY_VIOLATION.getCode(), closeCaptor.getValue().getCode(),
                        "Admin scenario " + scenario + " frame " + frame + " must close with POLICY_VIOLATION");
                verify(socket, never()).sendMessage(any());
                verifyNoInteractions(supportService);
                assertNull(attrs.get("lastActivityAt"));
            }
        }
    }

    @Test
    void supportWebSocketInboundAllowsActiveCustomerAndActiveAdminPingFrames() throws Exception {
        UserMapper userMapper = mock(UserMapper.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));

        User activeAdmin = new User();
        activeAdmin.setId(7L);
        activeAdmin.setRole("ADMIN");
        activeAdmin.setStatus("ACTIVE");
        activeAdmin.setPasswordChangedAt(LocalDateTime.now().minusHours(1));
        when(userMapper.findById(7L)).thenReturn(activeAdmin);
        when(adminRoleService.canAccess(7L, "/admin/support")).thenReturn(true);

        TestableSupportWebSocketHandler handler = new TestableSupportWebSocketHandler(
                mock(TokenBlacklistService.class), userMapper, adminRoleService, mock(SupportService.class),
                mock(SecurityAuditLogService.class), new ObjectMapper(), runtimeConfig, mock(SupportWebSocketTicketService.class));

        WebSocketSession socket = mock(WebSocketSession.class);
        Map<String, Object> attrs = new ConcurrentHashMap<>();
        attrs.put("userId", 7L);
        attrs.put("role", "ADMIN");
        attrs.put("authenticatedAtMillis", System.currentTimeMillis());
        when(socket.isOpen()).thenReturn(true);
        when(socket.getAttributes()).thenReturn(attrs);

        handler.dispatchTextMessage(socket, new TextMessage("{\"type\":\"PING\"}"));

        verify(socket, never()).close(any());
        verify(socket).sendMessage(any(TextMessage.class));
        assertTrue(attrs.get("lastActivityAt") instanceof Long);
    }

    @Test
    void adminRoleServiceReturnsEmptyPermissionsForNonActiveUsersEvenForSuperAdmin() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        UserMapper userMapper = mock(UserMapper.class);
        AdminRoleService service = new AdminRoleService(jdbcTemplate, userMapper);

        assertEquals(List.of(), service.getPermissionsForUser((User) null));

        for (String badStatus : List.of("BANNED", "DELETED", "GUEST", "INACTIVE", "")) {
            User superAdmin = new User();
            superAdmin.setId(1L);
            superAdmin.setRole(AdminRoleService.SUPER_ADMIN);
            superAdmin.setRoleCode(AdminRoleService.SUPER_ADMIN);
            superAdmin.setStatus(badStatus);
            when(userMapper.findById(1L)).thenReturn(superAdmin);

            assertEquals(List.of(), service.getPermissionsForUser(superAdmin),
                    "SUPER_ADMIN with status=" + badStatus + " must receive no permissions");
            assertFalse(service.hasPermission(1L, AdminRoleService.SUPPORT_REPLY_PERMISSION));
            assertFalse(service.canAccess(1L, "/admin/support"));

            User admin = new User();
            admin.setId(2L);
            admin.setRole(AdminRoleService.ADMIN);
            admin.setRoleCode(AdminRoleService.ADMIN);
            admin.setStatus(badStatus);
            when(userMapper.findById(2L)).thenReturn(admin);

            assertEquals(List.of(), service.getPermissionsForUser(admin),
                    "ADMIN with status=" + badStatus + " must receive no permissions");
            assertFalse(service.hasPermission(2L, "orders"));
            assertFalse(service.canAccess(2L, "/admin/orders"));
        }

        User nullStatusAdmin = new User();
        nullStatusAdmin.setId(3L);
        nullStatusAdmin.setRole(AdminRoleService.SUPER_ADMIN);
        nullStatusAdmin.setStatus(null);
        assertEquals(List.of(), service.getPermissionsForUser(nullStatusAdmin));
        verifyNoInteractions(jdbcTemplate);

        User activeSuperAdmin = new User();
        activeSuperAdmin.setId(4L);
        activeSuperAdmin.setRole(AdminRoleService.SUPER_ADMIN);
        activeSuperAdmin.setStatus("ACTIVE");
        assertFalse(service.getPermissionsForUser(activeSuperAdmin).isEmpty());
    }

    // =========================================================================
    // #419.5 [P1] Account Deactivation PII & Active-Hook Scrub + Active-User Guards
    // =========================================================================

    @Test
    void deactivateAndAnonymizePurgeAllUserOwnedPiiAndHookTables() {
        UserMapper userMapper = mock(UserMapper.class);
        PasswordEncoder passwordEncoder = mock(PasswordEncoder.class);
        StockAlertRepository stockAlertRepository = mock(StockAlertRepository.class);
        UserAddressMapper userAddressMapper = mock(UserAddressMapper.class);
        PetProfileMapper petProfileMapper = mock(PetProfileMapper.class);
        CartItemMapper cartItemMapper = mock(CartItemMapper.class);
        SavedCartItemRepository savedCartItemRepository = mock(SavedCartItemRepository.class);
        WishlistMapper wishlistMapper = mock(WishlistMapper.class);
        OrderRepository orderRepository = mock(OrderRepository.class);

        UserService userService = new UserService(userMapper, passwordEncoder);
        ReflectionTestUtils.setField(userService, "stockAlertRepository", stockAlertRepository);
        ReflectionTestUtils.setField(userService, "userAddressMapper", userAddressMapper);
        ReflectionTestUtils.setField(userService, "petProfileMapper", petProfileMapper);
        ReflectionTestUtils.setField(userService, "cartItemMapper", cartItemMapper);
        ReflectionTestUtils.setField(userService, "savedCartItemRepository", savedCartItemRepository);
        ReflectionTestUtils.setField(userService, "wishlistMapper", wishlistMapper);
        ReflectionTestUtils.setField(userService, "orderRepository", orderRepository);

        User active = new User();
        active.setId(88L);
        active.setUsername("jane88");
        active.setEmail("jane88@example.com");
        active.setRole("USER");
        active.setStatus("ACTIVE");
        when(userMapper.findByIdForUpdate(88L)).thenReturn(active);
        when(userMapper.findById(88L)).thenReturn(active);
        when(orderRepository.findByUserIdPage(88L, 0, 500)).thenReturn(List.of());
        when(passwordEncoder.encode(anyString())).thenReturn("scrambled");

        Map<String, Object> result = userService.deactivateOwnAccount(88L);

        assertEquals(true, result.get("deactivated"));
        verify(stockAlertRepository).deleteByUserId(88L);
        verify(userAddressMapper).deleteByUserId(88L);
        verify(petProfileMapper).deleteByUserId(88L);
        verify(cartItemMapper).deleteByUserId(88L);
        verify(savedCartItemRepository).deleteByUserId(88L);
        verify(wishlistMapper).deleteByUserId(88L);
    }

    @Test
    void stockAlertNotifyRestockedProductsSkipsNonActiveUsersAndAllowsActiveOrNullUserId() {
        StockAlertRepository alertRepo = mock(StockAlertRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        NotificationMapper notificationMapper = mock(NotificationMapper.class);
        OrderEmailNotificationService emailService = mock(OrderEmailNotificationService.class);

        StockAlertService service = new StockAlertService(
                alertRepo, productRepo, userRepo, notificationMapper, emailService, null);

        Product product = new Product();
        product.setId(10L);
        product.setName("Premium Cat Tree");
        product.setStatus("ACTIVE");
        product.setStock(8);
        when(productRepo.findAllById(anyCollection())).thenReturn(List.of(product));

        StockAlert activeUserAlert = stockAlert(1L, 100L, 10L, "active@example.com");
        StockAlert deletedUserAlert = stockAlert(2L, 101L, 10L, "deleted@example.com");
        StockAlert bannedUserAlert = stockAlert(3L, 102L, 10L, "banned@example.com");
        StockAlert missingUserAlert = stockAlert(4L, 103L, 10L, "missing@example.com");
        StockAlert anonymousAlert = stockAlert(5L, null, 10L, "anon@example.com");

        when(alertRepo.findByProductIdInAndStatus(List.of(10L), StockAlert.STATUS_ACTIVE))
                .thenReturn(List.of(activeUserAlert, deletedUserAlert, bannedUserAlert, missingUserAlert, anonymousAlert));
        for (long alertId : List.of(1L, 2L, 3L, 4L, 5L)) {
            when(alertRepo.markNotifiedIfActive(eq(alertId), any(LocalDateTime.class))).thenReturn(1);
        }

        User activeUser = userWithStatus(100L, "active@example.com", "ACTIVE");
        User deletedUser = userWithStatus(101L, null, "DELETED");
        User bannedUser = userWithStatus(102L, "banned@example.com", "BANNED");
        when(userRepo.findAllById(anyCollection())).thenAnswer(inv -> {
            Collection<Long> ids = inv.getArgument(0);
            assertTrue(ids.containsAll(List.of(100L, 101L, 102L, 103L)));
            return List.of(activeUser, deletedUser, bannedUser);
        });

        int notified = service.notifyRestockedProducts(List.of(10L));

        assertEquals(2, notified);
        verify(emailService).trySendBackInStockEmail("active@example.com", "Premium Cat Tree", 10L);
        verify(emailService).trySendBackInStockEmail("anon@example.com", "Premium Cat Tree", 10L);
        verify(emailService, never()).trySendBackInStockEmail(eq("deleted@example.com"), any(), any());
        verify(emailService, never()).trySendBackInStockEmail(eq("banned@example.com"), any(), any());
        verify(emailService, never()).trySendBackInStockEmail(eq("missing@example.com"), any(), any());
        verify(notificationMapper).insert(any());
    }

    @Test
    void petProfileBirthdayQueryAndUserOwnedDeleteMappersEnforceActiveUserAndIsolationInH2() throws Exception {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:r10PetAndPurge;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        ds.setUser("sa");

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP TABLE IF EXISTS wishlist");
            stmt.execute("DROP TABLE IF EXISTS cart_items");
            stmt.execute("DROP TABLE IF EXISTS user_addresses");
            stmt.execute("DROP TABLE IF EXISTS pet_profiles");
            stmt.execute("DROP TABLE IF EXISTS products");
            stmt.execute("DROP TABLE IF EXISTS users");

            stmt.execute("CREATE TABLE users (id BIGINT PRIMARY KEY, username VARCHAR(80), status VARCHAR(20))");
            stmt.execute("CREATE TABLE products (id BIGINT PRIMARY KEY, name VARCHAR(100), image_url VARCHAR(255), price DECIMAL(10,2), stock INT, status VARCHAR(20), free_shipping BOOLEAN, free_shipping_threshold DECIMAL(10,2))");
            stmt.execute("CREATE TABLE pet_profiles (id BIGINT PRIMARY KEY, user_id BIGINT, name VARCHAR(100), pet_type VARCHAR(40), breed VARCHAR(80), birthday DATE, weight DECIMAL(6,2), size VARCHAR(20), created_at TIMESTAMP, updated_at TIMESTAMP)");
            stmt.execute("CREATE TABLE user_addresses (id BIGINT PRIMARY KEY, user_id BIGINT, recipient_name VARCHAR(100), phone VARCHAR(30), region VARCHAR(100), postal_code VARCHAR(20), detail_address VARCHAR(200), address VARCHAR(300), is_default BOOLEAN, created_at TIMESTAMP, updated_at TIMESTAMP)");
            stmt.execute("CREATE TABLE cart_items (id BIGINT PRIMARY KEY, user_id BIGINT, product_id BIGINT, quantity INT, price DECIMAL(10,2), selected_specs VARCHAR(255), created_at TIMESTAMP, updated_at TIMESTAMP)");
            stmt.execute("CREATE TABLE wishlist (id BIGINT PRIMARY KEY, user_id BIGINT, product_id BIGINT, created_at TIMESTAMP, updated_at TIMESTAMP)");

            stmt.execute("INSERT INTO users VALUES (1, 'active_u', 'ACTIVE'), (2, 'deleted_2', 'DELETED'), (3, 'banned_u', 'BANNED'), (4, 'guest_u', 'GUEST')");
            stmt.execute("INSERT INTO products VALUES (10, 'Bowl', '', 20.00, 5, 'ACTIVE', FALSE, NULL)");
            stmt.execute("INSERT INTO pet_profiles VALUES "
                    + "(11, 1, 'Luna', 'CAT', 'Ragdoll', '2022-06-15', 4.5, 'M', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
                    + "(12, 2, 'GhostPet', 'DOG', 'Pug', '2021-06-15', 8.0, 'S', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
                    + "(13, 3, 'BannedPet', 'DOG', 'Beagle', '2020-06-15', 10.0, 'M', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
                    + "(14, 4, 'GuestPet', 'CAT', 'Tabby', '2023-06-15', 3.5, 'S', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            stmt.execute("INSERT INTO user_addresses VALUES "
                    + "(21, 1, 'Active', '111', 'CDMX', '01000', 'St 1', 'St 1', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
                    + "(22, 2, 'Deleted', '222', 'CDMX', '01000', 'St 2', 'St 2', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            stmt.execute("INSERT INTO cart_items VALUES "
                    + "(31, 1, 10, 1, 20.00, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
                    + "(32, 2, 10, 2, 20.00, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            stmt.execute("INSERT INTO wishlist VALUES "
                    + "(41, 1, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
                    + "(42, 2, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
        }

        SqlSessionFactory factory = buildSqlSessionFactory(ds, List.of(
                "mapper/PetProfileMapper.xml",
                "mapper/UserAddressMapper.xml",
                "mapper/CartItemMapper.xml",
                "mapper/WishlistMapper.xml"));

        try (SqlSession session = factory.openSession(true)) {
            PetProfileMapper petMapper = session.getMapper(PetProfileMapper.class);
            UserAddressMapper addrMapper = session.getMapper(UserAddressMapper.class);
            CartItemMapper cartMapper = session.getMapper(CartItemMapper.class);
            WishlistMapper wishMapper = session.getMapper(WishlistMapper.class);

            // Only active user's birthday pet is returned
            List<PetProfile> birthdayPets = petMapper.findBirthdayPetsAfterId(6, 15, 0L, 50);
            assertEquals(1, birthdayPets.size());
            assertEquals(11L, birthdayPets.get(0).getId());
            assertEquals(1L, birthdayPets.get(0).getUserId());

            // deleteByUserId removes ONLY user 2's rows and preserves user 1's rows
            assertEquals(1, petMapper.deleteByUserId(2L));
            assertEquals(1, addrMapper.deleteByUserId(2L));
            assertEquals(1, cartMapper.deleteByUserId(2L));
            assertEquals(1, wishMapper.deleteByUserId(2L));

            assertEquals(0, petMapper.countByUserId(2L));
            assertEquals(1, petMapper.countByUserId(1L));
            assertEquals(0, addrMapper.countByUserId(2L));
            assertEquals(1, addrMapper.countByUserId(1L));
            assertEquals(0, cartMapper.countByUserId(2L));
            assertEquals(1, cartMapper.countByUserId(1L));
            assertEquals(0, wishMapper.countByUserId(2L));
            assertEquals(1, wishMapper.countByUserId(1L));
        }
    }

    // =========================================================================
    // #419.5 (Abandoned Cart Active Guard) & #419.7 (Net Returned Quantity Analytics)
    // =========================================================================

    @Test
    void analyticsMapperSubtractsReturnedQuantityAndFiltersInactiveUsersFromAbandonedCarts() throws Exception {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:r10AnalyticsNetReturn;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        ds.setUser("sa");

        try (Connection conn = ds.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP TABLE IF EXISTS cart_items");
            stmt.execute("DROP TABLE IF EXISTS order_items");
            stmt.execute("DROP TABLE IF EXISTS orders");
            stmt.execute("DROP TABLE IF EXISTS products");
            stmt.execute("DROP TABLE IF EXISTS categories");
            stmt.execute("DROP TABLE IF EXISTS users");

            stmt.execute("CREATE TABLE users (id BIGINT PRIMARY KEY, username VARCHAR(80), email VARCHAR(120), role VARCHAR(20), status VARCHAR(20))");
            stmt.execute("CREATE TABLE categories (id BIGINT PRIMARY KEY, name VARCHAR(100))");
            stmt.execute("CREATE TABLE products (id BIGINT PRIMARY KEY, name VARCHAR(200), brand VARCHAR(100), category_id BIGINT, stock INT DEFAULT 10, price DECIMAL(10,2) DEFAULT 0.00, status VARCHAR(20) DEFAULT 'ACTIVE')");
            stmt.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT, coupon_id BIGINT NULL, status VARCHAR(30), "
                    + "total_amount DECIMAL(10,2), discount_amount DECIMAL(10,2) DEFAULT 0.00, "
                    + "refunded_amount DECIMAL(10,2) DEFAULT 0.00, "
                    + "shipped_at TIMESTAMP NULL, completed_at TIMESTAMP NULL, "
                    + "refunded_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL)");
            stmt.execute("CREATE TABLE order_items ("
                    + "id BIGINT PRIMARY KEY, order_id BIGINT, product_id BIGINT, quantity INT, returned_quantity INT DEFAULT 0, price DECIMAL(10,2))");
            stmt.execute("CREATE TABLE cart_items ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT, product_id BIGINT, quantity INT, price DECIMAL(10,2), updated_at TIMESTAMP NOT NULL)");

            stmt.execute("INSERT INTO users VALUES "
                    + "(1, 'active1', 'a1@example.com', 'USER', 'ACTIVE'), "
                    + "(2, 'deleted_2', NULL, 'USER', 'DELETED'), "
                    + "(3, 'banned3', 'b3@example.com', 'USER', 'BANNED'), "
                    + "(4, 'guest4', 'g4@example.com', 'GUEST', 'GUEST')");
            stmt.execute("INSERT INTO categories VALUES (1, 'Dog Food'), (2, 'Cat Toys'), (3, 'Grooming')");
            stmt.execute("INSERT INTO products VALUES "
                    + "(10, 'Kibble', 'PawPure', 1, 20, 100.00, 'ACTIVE'), "
                    + "(11, 'Laser Toy', 'MeowPlay', 2, 20, 50.00, 'ACTIVE'), "
                    + "(12, 'Brush', 'FurCare', 3, 20, 40.00, 'ACTIVE')");

            // Order 100: Partially-returned RETURNED ($400 total, $200 refunded -> $200 kept)
            //   - Line 1 (Dog Food / PawPure): qty=3, returned_quantity=1 -> kept qty=2, revenue=200.00
            //   - Line 2 (Cat Toys / MeowPlay): qty=2, returned_quantity=2 -> fully returned! MUST be excluded from Cat Toys / MeowPlay orders, qty, revenue
            stmt.execute("INSERT INTO orders VALUES "
                    + "(100, 1, NULL, 'RETURNED', 400.00, 0.00, 200.00, '2026-06-14 12:00:00', '2026-06-14 15:00:00', '2026-06-15 09:00:00', '2026-06-14 10:00:00'), "
                    // Order 101: Completed with NULL returned_quantity on Brush and over-returned defensive case (returned_quantity > quantity)
                    + "(101, 1, NULL, 'COMPLETED', 80.00, 0.00, 0.00, '2026-06-15 11:00:00', '2026-06-15 14:00:00', NULL, '2026-06-15 10:00:00')");

            stmt.execute("INSERT INTO order_items VALUES "
                    + "(1, 100, 10, 3, 1, 100.00), "
                    + "(2, 100, 11, 2, 2, 50.00), "
                    + "(3, 101, 12, 2, NULL, 40.00), "
                    + "(4, 101, 11, 1, 3, 50.00)");

            // Stale carts: user 1 (ACTIVE) should count; users 2 (DELETED), 3 (BANNED), 4 (GUEST) MUST be excluded
            stmt.execute("INSERT INTO cart_items VALUES "
                    + "(1, 1, 10, 2, 100.00, '2026-06-10 10:00:00'), "
                    + "(2, 2, 10, 5, 100.00, '2026-06-10 10:00:00'), "
                    + "(3, 3, 11, 4, 50.00, '2026-06-10 10:00:00'), "
                    + "(4, 4, 12, 3, 40.00, '2026-06-10 10:00:00')");
        }

        SqlSessionFactory factory = buildSqlSessionFactory(ds, List.of("mapper/AdminAnalyticsMapper.xml"));
        LocalDateTime start = LocalDateTime.of(2026, 6, 14, 0, 0);
        LocalDateTime endExclusive = LocalDateTime.of(2026, 6, 16, 0, 0);
        LocalDateTime cutoff = LocalDateTime.of(2026, 6, 14, 0, 0);

        try (SqlSession session = factory.openSession(true)) {
            AdminAnalyticsRepository repo = session.getMapper(AdminAnalyticsRepository.class);

            // #419.7 Category breakdown: Dog Food (qty=2, rev=200, orders=1) and Grooming (qty=2, rev=80, orders=1); Cat Toys fully excluded!
            List<Map<String, Object>> categories = repo.categoryRevenueBreakdown(start, endExclusive, 10);
            assertEquals(2, categories.size());
            assertEquals("Dog Food", lookup(categories.get(0), "categoryName"));
            assertEquals(1L, number(categories.get(0), "orders"));
            assertEquals(2L, number(categories.get(0), "quantity"));
            assertEquals(0, new BigDecimal("200.00").compareTo(decimal(categories.get(0), "revenue")));

            assertEquals("Grooming", lookup(categories.get(1), "categoryName"));
            assertEquals(1L, number(categories.get(1), "orders"));
            assertEquals(2L, number(categories.get(1), "quantity"));
            assertEquals(0, new BigDecimal("80.00").compareTo(decimal(categories.get(1), "revenue")));

            // #419.7 Brand breakdown: PawPure (qty=2, rev=200, orders=1) and FurCare (qty=2, rev=80, orders=1); MeowPlay excluded!
            List<Map<String, Object>> brands = repo.brandRevenueBreakdown(start, endExclusive, 10);
            assertEquals(2, brands.size());
            assertEquals("PawPure", lookup(brands.get(0), "brand"));
            assertEquals(1L, number(brands.get(0), "orders"));
            assertEquals(2L, number(brands.get(0), "quantity"));
            assertEquals(0, new BigDecimal("200.00").compareTo(decimal(brands.get(0), "revenue")));

            assertEquals("FurCare", lookup(brands.get(1), "brand"));
            assertEquals(1L, number(brands.get(1), "orders"));
            assertEquals(2L, number(brands.get(1), "quantity"));
            assertEquals(0, new BigDecimal("80.00").compareTo(decimal(brands.get(1), "revenue")));

            // #419.5 Abandoned cart overview & top products exclude DELETED, BANNED, and GUEST users
            Map<String, Object> overview = repo.abandonedCartOverview(cutoff);
            assertEquals(1L, number(overview, "abandonedCartCount"));
            assertEquals(2L, number(overview, "abandonedItemCount"));
            assertEquals(0, new BigDecimal("200.00").compareTo(decimal(overview, "abandonedValue")));

            List<Map<String, Object>> products = repo.topAbandonedCartProducts(cutoff, 10);
            assertEquals(1, products.size());
            assertEquals(10L, number(products.get(0), "productId"));
            assertEquals(1L, number(products.get(0), "cartUsers"));
            assertEquals(2L, number(products.get(0), "totalQuantity"));
            assertEquals(0, new BigDecimal("200.00").compareTo(decimal(products.get(0), "potentialRevenue")));
        }
    }

    private static SqlSessionFactory buildSqlSessionFactory(JdbcDataSource ds, List<String> mapperResources) throws Exception {
        Configuration config = new Configuration(new Environment("test", new JdbcTransactionFactory(), ds));
        for (String mapper : mapperResources) {
            try (InputStream in = Resources.getResourceAsStream(mapper)) {
                new XMLMapperBuilder(in, config, mapper, config.getSqlFragments()).parse();
            }
        }
        return new SqlSessionFactoryBuilder().build(config);
    }

    private static StockAlert stockAlert(Long id, Long userId, Long productId, String email) {
        StockAlert alert = new StockAlert();
        alert.setId(id);
        alert.setUserId(userId);
        alert.setProductId(productId);
        alert.setEmail(email);
        alert.setStatus(StockAlert.STATUS_ACTIVE);
        return alert;
    }

    private static User userWithStatus(Long id, String email, String status) {
        User user = new User();
        user.setId(id);
        user.setUsername("u" + id);
        user.setEmail(email);
        user.setStatus(status);
        return user;
    }

    private static long number(Map<String, Object> row, String key) {
        return ((Number) lookup(row, key)).longValue();
    }

    private static BigDecimal decimal(Map<String, Object> row, String key) {
        return new BigDecimal(String.valueOf(lookup(row, key))).setScale(2);
    }

    private static Object lookup(Map<String, Object> row, String key) {
        Object val = row.get(key);
        if (val == null) {
            val = row.get(key.toLowerCase());
        }
        if (val == null) {
            val = row.get(key.toUpperCase());
        }
        return val;
    }

    private static final class TestableSupportWebSocketHandler extends SupportWebSocketHandler {
        TestableSupportWebSocketHandler(TokenBlacklistService tokenBlacklistService,
                                        UserMapper userMapper,
                                        AdminRoleService adminRoleService,
                                        SupportService supportService,
                                        SecurityAuditLogService auditLogService,
                                        ObjectMapper objectMapper,
                                        RuntimeConfigService runtimeConfig,
                                        SupportWebSocketTicketService supportWebSocketTicketService) {
            super(tokenBlacklistService, userMapper, adminRoleService, supportService,
                    auditLogService, objectMapper, runtimeConfig, supportWebSocketTicketService);
        }

        void dispatchTextMessage(WebSocketSession socket, TextMessage message) throws Exception {
            super.handleTextMessage(socket, message);
        }
    }
}
