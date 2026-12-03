package com.example.shop.service;

import com.example.shop.config.AdminPermissionInterceptor;
import com.example.shop.controller.AdminController;
import com.example.shop.repository.AdminAnalyticsRepository;
import com.example.shop.repository.PaymentRepository;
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
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round11ForecastAnalyticsTest {
    private static final Clock FIXED_CLOCK = Clock.fixed(Instant.parse("2026-06-15T12:00:00Z"), ZoneOffset.UTC);

    private SqlSessionFactory sqlSessionFactory;
    private SecurityAuditLogService auditLogService;
    private AdminRoleService adminRoleService;
    private RuntimeConfigService runtimeConfig;
    private Authentication adminAuth;

    @BeforeEach
    void setUp() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:round11ForecastAnalytics;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");

        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("DROP TABLE IF EXISTS loyalty_accounts");
            statement.execute("DROP TABLE IF EXISTS stock_alerts");
            statement.execute("DROP TABLE IF EXISTS order_items");
            statement.execute("DROP TABLE IF EXISTS orders");
            statement.execute("DROP TABLE IF EXISTS products");
            statement.execute("DROP TABLE IF EXISTS categories");
            statement.execute("DROP TABLE IF EXISTS users");

            statement.execute("CREATE TABLE users ("
                    + "id BIGINT PRIMARY KEY, username VARCHAR(80), email VARCHAR(120), "
                    + "role VARCHAR(20), status VARCHAR(20))");
            statement.execute("CREATE TABLE categories (id BIGINT PRIMARY KEY, name VARCHAR(100))");
            statement.execute("CREATE TABLE products ("
                    + "id BIGINT PRIMARY KEY, name VARCHAR(200), brand VARCHAR(100), category_id BIGINT, "
                    + "stock INT DEFAULT 0, price DECIMAL(10,2) DEFAULT 0.00, status VARCHAR(20) DEFAULT 'ACTIVE')");
            statement.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT, status VARCHAR(30), "
                    + "total_amount DECIMAL(10,2), refunded_amount DECIMAL(10,2) DEFAULT 0.00, "
                    + "return_reason VARCHAR(500) NULL, "
                    + "return_requested_at TIMESTAMP NULL, return_approved_at TIMESTAMP NULL, "
                    + "return_rejected_at TIMESTAMP NULL, returned_at TIMESTAMP NULL, "
                    + "refunded_at TIMESTAMP NULL, shipped_at TIMESTAMP NULL, completed_at TIMESTAMP NULL, "
                    + "created_at TIMESTAMP NOT NULL)");
            statement.execute("CREATE TABLE order_items ("
                    + "id BIGINT PRIMARY KEY, order_id BIGINT, product_id BIGINT, "
                    + "quantity INT, returned_quantity INT DEFAULT 0, price DECIMAL(10,2))");
            statement.execute("CREATE TABLE stock_alerts ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT NULL, product_id BIGINT, status VARCHAR(20))");
            statement.execute("CREATE TABLE loyalty_accounts ("
                    + "user_id BIGINT PRIMARY KEY, points_balance INT DEFAULT 0, "
                    + "lifetime_points INT DEFAULT 0, lifetime_spend DECIMAL(12,2) DEFAULT 0.00, "
                    + "tier VARCHAR(20) DEFAULT 'BRONZE')");
        }

        Environment environment = new Environment("test", new JdbcTransactionFactory(), dataSource);
        Configuration configuration = new Configuration(environment);
        String mapperResource = "mapper/AdminAnalyticsMapper.xml";
        try (InputStream input = Resources.getResourceAsStream(mapperResource)) {
            new XMLMapperBuilder(input, configuration, mapperResource, configuration.getSqlFragments()).parse();
        }
        sqlSessionFactory = new SqlSessionFactoryBuilder().build(configuration);

        auditLogService = mock(SecurityAuditLogService.class);
        adminRoleService = mock(AdminRoleService.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(eq("admin.inventory.velocity-export-max-rows"), eq(5000))).thenReturn(5000);

        UserDetailsImpl principal = new UserDetailsImpl(
                99L, "ops_admin", "ops@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        adminAuth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private AdminController createController(AdminAnalyticsService analyticsService) {
        AdminController controller = new AdminController(
                mock(UserService.class),
                mock(OrderService.class),
                mock(OrderItemService.class),
                mock(BrandService.class),
                mock(CategoryService.class),
                mock(ProductService.class),
                mock(ProductQuestionService.class),
                mock(ProductUrlImportService.class),
                mock(ReviewService.class),
                mock(CouponService.class),
                mock(NotificationService.class),
                mock(PetBirthdayCouponService.class),
                mock(PetGalleryService.class),
                mock(PaymentService.class),
                mock(LogisticsCarrierService.class),
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                runtimeConfig);
        ReflectionTestUtils.setField(controller, "adminAnalyticsService", analyticsService);
        return controller;
    }

    @Test
    void stockAlertAnalyticsExcludesInactiveAndBannedUsersWhilePreservingAnonymousAlerts() throws Exception {
        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            try (Statement st = session.getConnection().createStatement()) {
                st.execute("INSERT INTO users (id, username, email, role, status) VALUES "
                        + "(1, 'alice', 'alice@example.com', 'USER', 'ACTIVE'), "
                        + "(2, 'banned_bob', 'bob@example.com', 'USER', 'BANNED'), "
                        + "(3, 'inactive_carol', 'carol@example.com', 'USER', 'INACTIVE'), "
                        + "(4, 'guest_dave', 'dave@example.com', 'GUEST', 'GUEST')");
                st.execute("INSERT INTO categories (id, name) VALUES (1, 'Food')");
                st.execute("INSERT INTO products (id, name, brand, category_id, stock, price, status) VALUES "
                        + "(10, 'OOS Kibble', 'PawPure', 1, 0, 50.00, 'ACTIVE'), "
                        + "(11, 'Low Treats', 'PawPure', 1, 3, 20.00, 'ACTIVE'), "
                        + "(12, 'Banned Only OOS', 'PawPure', 1, 0, 30.00, 'ACTIVE')");
                st.execute("INSERT INTO stock_alerts (id, user_id, product_id, status) VALUES "
                        + "(1, 1, 10, 'ACTIVE'), "
                        + "(2, NULL, 10, 'ACTIVE'), "
                        + "(3, 2, 10, 'ACTIVE'), "
                        + "(4, 3, 10, 'ACTIVE'), "
                        + "(5, 4, 10, 'ACTIVE'), "
                        + "(6, 1, 11, 'ACTIVE'), "
                        + "(7, 2, 11, 'ACTIVE'), "
                        + "(8, 2, 12, 'ACTIVE')");
            }

            AdminAnalyticsRepository repo = session.getMapper(AdminAnalyticsRepository.class);

            List<Map<String, Object>> demand = repo.topStockAlertDemand(10);
            assertEquals(1, demand.size());
            assertEquals(10L, ((Number) demand.get(0).get("productid")).longValue());
            assertEquals(2L, ((Number) demand.get(0).get("activealerts")).longValue());

            Map<String, Object> summary = repo.highDemandLowStockSummary(5);
            assertEquals(2L, ((Number) summary.get("affectedskucount")).longValue());
            assertEquals(1L, ((Number) summary.get("oosskucount")).longValue());
            assertEquals(3L, ((Number) summary.get("activealertcount")).longValue());
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void inventoryVelocityForecastComputesTiersNetUnitsAlertsClampingPaginationAndCsvExport() throws Exception {
        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            try (Statement st = session.getConnection().createStatement()) {
                st.execute("INSERT INTO users (id, username, email, role, status) VALUES "
                        + "(1, 'alice', 'alice@example.com', 'USER', 'ACTIVE'), "
                        + "(2, 'bob', 'bob@example.com', 'USER', 'ACTIVE'), "
                        + "(3, 'banned', 'banned@example.com', 'USER', 'BANNED')");
                st.execute("INSERT INTO categories (id, name) VALUES (1, 'Dog Food'), (2, 'Cat Toys')");
                st.execute("INSERT INTO products (id, name, brand, category_id, stock, price, status) VALUES "
                        + "(10, '=OOS Kibble', 'PawPure', 1, 0, 100.00, 'ACTIVE'), "
                        + "(11, 'OOS AlertOnly', 'PawPure', 1, 0, 20.00, 'ACTIVE'), "
                        + "(12, 'Critical Chew', 'PawPure', 1, 4, 15.00, 'ACTIVE'), "
                        + "(13, 'Low Wand', 'MeowPlay', 2, 10, 12.00, 'ACTIVE'), "
                        + "(14, 'Healthy Bed', 'CozyPet', 2, 45, 50.00, 'ACTIVE'), "
                        + "(15, 'Overstock Bowl', 'CozyPet', 2, 20, 10.00, 'ACTIVE')");

                // Within 30-day window (2026-05-17 .. 2026-06-15)
                st.execute("INSERT INTO orders (id, user_id, status, total_amount, refunded_amount, created_at) VALUES "
                        + "(100, 1, 'COMPLETED', 6000.00, 1000.00, '2026-06-10 10:00:00'), "
                        + "(101, 2, 'SHIPPED', 2000.00, 0.00, '2026-06-12 10:00:00'), "
                        + "(102, 1, 'CANCELLED', 500.00, 0.00, '2026-06-12 11:00:00'), "
                        + "(103, 1, 'REFUNDED', 500.00, 500.00, '2026-06-12 12:00:00'), "
                        + "(104, 1, 'COMPLETED', 500.00, 0.00, '2026-04-01 10:00:00')");

                st.execute("INSERT INTO order_items (id, order_id, product_id, quantity, returned_quantity, price) VALUES "
                        + "(1, 100, 10, 60, 10, 100.00), "
                        + "(2, 101, 12, 30, 0, 15.00), "
                        + "(3, 101, 13, 30, 0, 12.00), "
                        + "(4, 101, 14, 30, 0, 50.00), "
                        + "(5, 102, 15, 50, 0, 10.00), "
                        + "(6, 103, 15, 40, 0, 10.00), "
                        + "(7, 104, 15, 90, 0, 10.00)");

                st.execute("INSERT INTO stock_alerts (id, user_id, product_id, status) VALUES "
                        + "(1, 1, 10, 'ACTIVE'), "
                        + "(2, 2, 10, 'ACTIVE'), "
                        + "(3, NULL, 10, 'ACTIVE'), "
                        + "(4, 3, 10, 'ACTIVE'), "
                        + "(5, 1, 11, 'ACTIVE'), "
                        + "(6, 2, 11, 'ACTIVE'), "
                        + "(7, 1, 12, 'ACTIVE')");
            }

            AdminAnalyticsRepository repo = session.getMapper(AdminAnalyticsRepository.class);
            AdminAnalyticsService service = new AdminAnalyticsService(repo);
            service.setClock(FIXED_CLOCK);

            Map<String, Object> forecast = service.getInventoryVelocityForecast(30, 30, "ALL", null, null, 0, 20);
            assertEquals(30, forecast.get("windowDays"));
            assertEquals(30, forecast.get("targetCoverDays"));
            assertEquals(6L, forecast.get("totalElements"));
            assertEquals(1, forecast.get("totalPages"));

            Map<String, Object> summary = (Map<String, Object>) forecast.get("summary");
            assertEquals(2L, summary.get("outOfStockCount"));
            assertEquals(1L, summary.get("criticalCount"));
            assertEquals(1L, summary.get("lowCount"));
            assertEquals(1L, summary.get("healthyCount"));
            assertEquals(1L, summary.get("overstockCount"));
            // Reorder units: #10=53 (50+3), #11=10 (OOS floor max(2,10)), #12=27 (30-4+1), #13=20 (30-10), #14=0, #15=0 => 110
            assertEquals(110L, summary.get("totalRecommendedUnits"));
            // Est cost: 53*100 + 10*20 + 27*15 + 20*12 = 5300 + 200 + 405 + 240 = 6145.00
            assertEquals(new BigDecimal("6145.00"), summary.get("totalRecommendedCostEstimate"));

            List<Map<String, Object>> content = (List<Map<String, Object>>) forecast.get("content");
            assertEquals(6, content.size());

            Map<String, Object> p10 = content.get(0);
            assertEquals(10L, p10.get("productId"));
            assertEquals(50L, p10.get("unitsSoldWindow"));
            assertEquals(new BigDecimal("1.67"), p10.get("dailyVelocity"));
            assertEquals(new BigDecimal("0.0"), p10.get("daysOfSupply"));
            assertEquals(3L, p10.get("activeStockAlerts"));
            assertEquals("OUT_OF_STOCK", p10.get("riskTier"));
            assertEquals(53L, p10.get("recommendedReorderQty"));
            assertEquals(new BigDecimal("5300.00"), p10.get("estimatedRestockValue"));

            Map<String, Object> p11 = content.get(1);
            assertEquals(11L, p11.get("productId"));
            assertEquals("OUT_OF_STOCK", p11.get("riskTier"));
            assertEquals(10L, p11.get("recommendedReorderQty"));

            Map<String, Object> p12 = content.get(2);
            assertEquals(12L, p12.get("productId"));
            assertEquals("CRITICAL", p12.get("riskTier"));
            assertEquals(new BigDecimal("4.0"), p12.get("daysOfSupply"));
            assertEquals(27L, p12.get("recommendedReorderQty"));

            Map<String, Object> p13 = content.get(3);
            assertEquals(13L, p13.get("productId"));
            assertEquals("LOW", p13.get("riskTier"));
            assertEquals(new BigDecimal("10.0"), p13.get("daysOfSupply"));

            Map<String, Object> p14 = content.get(4);
            assertEquals(14L, p14.get("productId"));
            assertEquals("HEALTHY", p14.get("riskTier"));
            assertEquals(new BigDecimal("45.0"), p14.get("daysOfSupply"));

            Map<String, Object> p15 = content.get(5);
            assertEquals(15L, p15.get("productId"));
            assertEquals("OVERSTOCK", p15.get("riskTier"));
            assertNull(p15.get("daysOfSupply"));

            // Clamping + filtering + pagination
            Map<String, Object> clamped = service.getInventoryVelocityForecast(2, 500, "CRITICAL", 1L, "Chew", 0, 500);
            assertEquals(7, clamped.get("windowDays"));
            assertEquals(120, clamped.get("targetCoverDays"));
            assertEquals(100, clamped.get("size"));
            assertEquals(1L, clamped.get("totalElements"));
            assertEquals(12L, ((List<Map<String, Object>>) clamped.get("content")).get(0).get("productId"));

            Map<String, Object> paged = service.getInventoryVelocityForecast(30, 30, "ALL", null, null, 1, 2);
            assertEquals(6L, paged.get("totalElements"));
            assertEquals(3, paged.get("totalPages"));
            assertEquals(2, ((List<Map<String, Object>>) paged.get("content")).size());
            assertEquals(12L, ((List<Map<String, Object>>) paged.get("content")).get(0).get("productId"));

            assertThrows(IllegalArgumentException.class,
                    () -> service.getInventoryVelocityForecast(30, 30, "UNKNOWN", null, null, 0, 20));

            // Controller RBAC + CSV export + truncation + formula injection protection
            AdminController controller = createController(service);
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/admin/inventory/velocity-forecast/export");

            when(adminRoleService.hasPermission(99L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(false);
            ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                    () -> controller.exportInventoryVelocityForecast(30, 30, "ALL", null, null, adminAuth, req));
            assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatus());

            when(adminRoleService.hasPermission(99L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);
            ResponseStatusException badCat = assertThrows(ResponseStatusException.class,
                    () -> controller.getInventoryVelocityForecast(30, 30, "ALL", 0L, null, 0, 20, adminAuth, req));
            assertEquals(HttpStatus.BAD_REQUEST, badCat.getStatus());

            when(runtimeConfig.getInt(eq("admin.inventory.velocity-export-max-rows"), eq(5000))).thenReturn(2);
            ResponseEntity<StreamingResponseBody> exportResp = controller.exportInventoryVelocityForecast(
                    30, 30, "ALL", null, null, adminAuth, req);
            assertEquals(HttpStatus.OK, exportResp.getStatusCode());
            assertEquals("attachment; filename=\"inventory-velocity-forecast.csv\"",
                    exportResp.getHeaders().getFirst(HttpHeaders.CONTENT_DISPOSITION));
            assertEquals("2", exportResp.getHeaders().getFirst("X-Export-Row-Count"));
            assertEquals("true", exportResp.getHeaders().getFirst("X-Export-Truncated"));
            assertEquals("6", exportResp.getHeaders().getFirst("X-Export-Total"));
            assertTrue(exportResp.getHeaders().getFirst(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS)
                    .contains("X-Export-Truncated"));

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            assertNotNull(exportResp.getBody());
            exportResp.getBody().writeTo(out);
            String csv = out.toString(StandardCharsets.UTF_8);
            assertTrue(csv.startsWith("\uFEFFProductId,ProductName,Brand,Category,Price,Stock,Status"));
            assertTrue(csv.contains("'=OOS Kibble"));
            String[] lines = csv.trim().split("\r\n");
            assertEquals(3, lines.length); // header + 2 truncated rows

            verify(auditLogService).record(
                    eq("INVENTORY_VELOCITY_EXPORT"), eq("SUCCESS"), eq(adminAuth),
                    eq("INVENTORY"), isNull(), eq(req),
                    eq("Inventory velocity forecast exported"),
                    contains("count=2,total=6,truncated=true"));
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void returnAnalyticsComputesSummarySlaTopReasonsAndTopReturnedProducts() throws Exception {
        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            try (Statement st = session.getConnection().createStatement()) {
                st.execute("INSERT INTO users (id, username, email, role, status) VALUES "
                        + "(1, 'alice', 'alice@example.com', 'USER', 'ACTIVE')");
                st.execute("INSERT INTO categories (id, name) VALUES (1, 'Dog Food'), (2, 'Cat Toys')");
                st.execute("INSERT INTO products (id, name, brand, category_id, stock, price, status) VALUES "
                        + "(10, 'Kibble', 'PawPure', 1, 25, 50.00, 'ACTIVE'), "
                        + "(11, 'Wand', 'MeowPlay', 2, 15, 25.00, 'ACTIVE')");

                st.execute("INSERT INTO orders (id, user_id, status, total_amount, refunded_amount, return_reason, "
                        + "return_requested_at, return_approved_at, return_rejected_at, returned_at, refunded_at, created_at) VALUES "
                        // Normal completed orders
                        + "(201, 1, 'COMPLETED', 100.00, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-05 10:00:00'), "
                        + "(202, 1, 'COMPLETED', 50.00, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-06 10:00:00'), "
                        // Completed return: 4h to approve, 28h to refund
                        + "(203, 1, 'RETURNED', 100.00, 100.00, 'Damaged in transit', "
                        + "'2026-06-07 10:00:00', '2026-06-07 14:00:00', NULL, '2026-06-08 14:00:00', '2026-06-08 14:00:00', '2026-06-07 08:00:00'), "
                        // Approved return: 8h to approve, not refunded yet
                        + "(204, 1, 'RETURN_APPROVED', 75.00, 0.00, 'Damaged in transit', "
                        + "'2026-06-08 08:00:00', '2026-06-08 16:00:00', NULL, NULL, NULL, '2026-06-08 06:00:00'), "
                        // Rejected return
                        + "(205, 1, 'COMPLETED', 50.00, 0.00, 'Changed mind', "
                        + "'2026-06-09 10:00:00', NULL, '2026-06-09 15:00:00', NULL, NULL, '2026-06-09 08:00:00'), "
                        // Pending return with blank reason
                        + "(206, 1, 'RETURN_REQUESTED', 25.00, 0.00, '   ', "
                        + "'2026-06-10 10:00:00', NULL, NULL, NULL, NULL, '2026-06-10 08:00:00'), "
                        // Outside 30d window
                        + "(207, 1, 'RETURNED', 100.00, 100.00, 'Old reason', "
                        + "'2026-04-01 10:00:00', '2026-04-01 12:00:00', NULL, '2026-04-02 10:00:00', '2026-04-02 10:00:00', '2026-04-01 08:00:00')");

                st.execute("INSERT INTO order_items (id, order_id, product_id, quantity, returned_quantity, price) VALUES "
                        + "(1, 201, 10, 2, 0, 50.00), "
                        + "(2, 202, 10, 1, 0, 50.00), "
                        + "(3, 203, 10, 2, 2, 50.00), "
                        + "(4, 204, 11, 3, 1, 25.00), "
                        + "(5, 205, 10, 1, 0, 50.00), "
                        + "(6, 206, 11, 1, 1, 25.00), "
                        + "(7, 207, 10, 2, 2, 50.00)");
            }

            AdminAnalyticsRepository repo = session.getMapper(AdminAnalyticsRepository.class);
            AdminAnalyticsService service = new AdminAnalyticsService(repo);
            service.setClock(FIXED_CLOCK);

            Map<String, Object> result = service.getReturnAnalytics(30, null, null, 10);
            assertEquals(30, result.get("rangeDays"));
            assertEquals(6L, result.get("totalOrders"));
            assertEquals(4L, result.get("returnRequestedCount"));
            assertEquals(2L, result.get("returnApprovedCount"));
            assertEquals(1L, result.get("returnRejectedCount"));
            assertEquals(1L, result.get("completedReturnCount"));
            assertEquals(new BigDecimal("66.67"), result.get("returnRatePct"));
            assertEquals(new BigDecimal("100.00"), result.get("totalRefundedAmount"));
            assertEquals(new BigDecimal("6.00"), result.get("avgHoursToApprove"));
            assertEquals(new BigDecimal("28.00"), result.get("avgHoursToRefund"));

            List<Map<String, Object>> topReasons = (List<Map<String, Object>>) result.get("topReasons");
            assertEquals(3, topReasons.size());
            assertEquals("Damaged in transit", topReasons.get(0).get("reason"));
            assertEquals(2L, topReasons.get(0).get("count"));
            assertEquals(new BigDecimal("50.00"), topReasons.get(0).get("sharePct"));
            assertEquals(new BigDecimal("100.00"), topReasons.get(0).get("refundedAmount"));

            List<Map<String, Object>> topProducts = (List<Map<String, Object>>) result.get("topReturnedProducts");
            assertEquals(2, topProducts.size());
            // Product 10: 2 returned out of 6 sold = 33.33%, refundedValue=100.00
            assertEquals(10L, topProducts.get(0).get("productId"));
            assertEquals("Kibble", topProducts.get(0).get("productName"));
            assertEquals(2L, topProducts.get(0).get("returnedUnits"));
            assertEquals(6L, topProducts.get(0).get("soldUnits"));
            assertEquals(new BigDecimal("33.33"), topProducts.get(0).get("returnRatePct"));
            assertEquals(new BigDecimal("100.00"), topProducts.get(0).get("refundedValue"));
            // Product 11: 2 returned out of 4 sold = 50.00%, refundedValue=50.00
            assertEquals(11L, topProducts.get(1).get("productId"));
            assertEquals(2L, topProducts.get(1).get("returnedUnits"));
            assertEquals(4L, topProducts.get(1).get("soldUnits"));
            assertEquals(new BigDecimal("50.00"), topProducts.get(1).get("returnRatePct"));
            assertEquals(new BigDecimal("50.00"), topProducts.get(1).get("refundedValue"));

            // Controller RBAC + date validation
            AdminController controller = createController(service);
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/admin/analytics/returns");
            when(adminRoleService.hasPermission(99L, "dashboard")).thenReturn(false);
            assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                    () -> controller.getReturnAnalytics(30, null, null, 10, adminAuth, req)).getStatus());

            when(adminRoleService.hasPermission(99L, "dashboard")).thenReturn(true);
            assertEquals(HttpStatus.OK,
                    controller.getReturnAnalytics(30, null, null, 10, adminAuth, req).getStatusCode());
            ResponseEntity<Map<String, Object>> customRangeResp =
                    controller.getReturnAnalytics(null, "2026-06-07", "2026-06-08", 10, adminAuth, req);
            assertEquals(HttpStatus.OK, customRangeResp.getStatusCode());
            assertEquals(2, customRangeResp.getBody().get("rangeDays"));
            assertEquals(2L, customRangeResp.getBody().get("returnRequestedCount"));
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> controller.getReturnAnalytics(null, "2026-06-15", "2026-06-01", 10, adminAuth, req)).getStatus());
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void customerSegmentsClassifiesActiveBuyersAndSupportsDashboardOrUsersRbac() throws Exception {
        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            try (Statement st = session.getConnection().createStatement()) {
                st.execute("INSERT INTO users (id, username, email, role, status) VALUES "
                        + "(1, 'champ_alice', 'alice@example.com', 'USER', 'ACTIVE'), "
                        + "(2, 'loyal_bob', 'bob@example.com', 'USER', 'ACTIVE'), "
                        + "(3, 'new_carol', 'carol@example.com', 'USER', 'ACTIVE'), "
                        + "(4, 'atrisk_dave', 'dave@example.com', 'USER', 'ACTIVE'), "
                        + "(5, 'hib_eve', 'eve@example.com', 'USER', 'ACTIVE'), "
                        + "(6, 'guest_frank', 'frank@example.com', 'GUEST', 'ACTIVE'), "
                        + "(7, 'banned_grace', 'grace@example.com', 'USER', 'BANNED')");

                st.execute("INSERT INTO loyalty_accounts (user_id, points_balance, lifetime_points, lifetime_spend, tier) VALUES "
                        + "(1, 950, 1200, 600.00, 'GOLD'), "
                        + "(2, 240, 300, 180.00, 'SILVER')");

                // Today is 2026-06-15; windowDays=90 -> recentCutoff=30, atRiskCutoff=60
                st.execute("INSERT INTO orders (id, user_id, status, total_amount, refunded_amount, created_at) VALUES "
                        // Alice: 3 orders, net 450.00, last 5 days ago -> CHAMPIONS
                        + "(301, 1, 'COMPLETED', 150.00, 0.00, '2026-05-01 10:00:00'), "
                        + "(302, 1, 'COMPLETED', 150.00, 0.00, '2026-05-25 10:00:00'), "
                        + "(303, 1, 'COMPLETED', 180.00, 30.00, '2026-06-10 10:00:00'), "
                        // Bob: 2 orders, net 160.00, last 20 days ago -> LOYAL
                        + "(304, 2, 'COMPLETED', 80.00, 0.00, '2026-05-01 10:00:00'), "
                        + "(305, 2, 'SHIPPED', 80.00, 0.00, '2026-05-26 10:00:00'), "
                        // Carol: 1 order, net 60.00, last 10 days ago -> NEW_CUSTOMERS
                        + "(306, 3, 'COMPLETED', 60.00, 0.00, '2026-06-05 10:00:00'), "
                        // Dave: 2 orders, net 220.00, last 70 days ago -> AT_RISK
                        + "(307, 4, 'COMPLETED', 110.00, 0.00, '2026-03-25 10:00:00'), "
                        + "(308, 4, 'COMPLETED', 110.00, 0.00, '2026-04-06 10:00:00'), "
                        // Eve: 1 order, net 40.00, last 75 days ago -> HIBERNATING
                        + "(309, 5, 'COMPLETED', 40.00, 0.00, '2026-04-01 10:00:00'), "
                        // Guest & banned users must be excluded
                        + "(310, 6, 'COMPLETED', 900.00, 0.00, '2026-06-14 10:00:00'), "
                        + "(311, 7, 'COMPLETED', 900.00, 0.00, '2026-06-14 10:00:00')");
            }

            AdminAnalyticsRepository repo = session.getMapper(AdminAnalyticsRepository.class);
            AdminAnalyticsService service = new AdminAnalyticsService(repo);
            service.setClock(FIXED_CLOCK);

            Map<String, Object> all = service.getCustomerSegments(90, null, 20);
            assertEquals(90, all.get("windowDays"));
            assertEquals(5L, all.get("totalCustomers"));

            List<Map<String, Object>> segments = (List<Map<String, Object>>) all.get("segments");
            assertEquals(5, segments.size());
            assertEquals("CHAMPIONS", segments.get(0).get("segment"));
            assertEquals(1L, segments.get(0).get("userCount"));
            assertEquals(new BigDecimal("20.00"), segments.get(0).get("sharePct"));
            assertEquals(new BigDecimal("450.00"), segments.get(0).get("totalNetSpend"));
            assertEquals(new BigDecimal("150.00"), segments.get(0).get("avgOrderValue"));
            assertEquals(new BigDecimal("3.00"), segments.get(0).get("avgOrders"));
            assertEquals("LOYAL", segments.get(1).get("segment"));
            assertEquals(1L, segments.get(1).get("userCount"));
            assertEquals("AT_RISK", segments.get(2).get("segment"));
            assertEquals(1L, segments.get(2).get("userCount"));
            assertEquals("NEW_CUSTOMERS", segments.get(3).get("segment"));
            assertEquals(1L, segments.get(3).get("userCount"));
            assertEquals("HIBERNATING", segments.get(4).get("segment"));
            assertEquals(1L, segments.get(4).get("userCount"));

            List<Map<String, Object>> customers = (List<Map<String, Object>>) all.get("customers");
            assertEquals(5, customers.size());
            assertEquals(1L, customers.get(0).get("userId"));
            assertEquals("GOLD", customers.get(0).get("tier"));
            assertEquals(950L, customers.get(0).get("pointsBalance"));
            assertEquals(5L, customers.get(0).get("daysSinceLastOrder"));
            assertEquals("CHAMPIONS", customers.get(0).get("segment"));
            assertEquals(4L, customers.get(1).get("userId"));
            assertEquals("BRONZE", customers.get(1).get("tier"));
            assertEquals("AT_RISK", customers.get(1).get("segment"));

            // Filtered by segment
            Map<String, Object> championsOnly = service.getCustomerSegments(90, "champions", 20);
            assertEquals(5L, championsOnly.get("totalCustomers"));
            List<Map<String, Object>> champCustomers = (List<Map<String, Object>>) championsOnly.get("customers");
            assertEquals(1, champCustomers.size());
            assertEquals(1L, champCustomers.get(0).get("userId"));

            assertThrows(IllegalArgumentException.class, () -> service.getCustomerSegments(90, "INVALID_TIER", 20));

            // RBAC in AdminPermissionInterceptor & AdminController: allow dashboard OR users on GET
            AdminPermissionInterceptor interceptor = new AdminPermissionInterceptor(adminRoleService);
            SecurityContextHolder.getContext().setAuthentication(adminAuth);
            when(adminRoleService.canAccess(99L, "/admin/analytics/customer-segments")).thenReturn(false);
            when(adminRoleService.hasPermission(99L, "dashboard")).thenReturn(false);
            when(adminRoleService.hasPermission(99L, "users")).thenReturn(true);

            MockHttpServletRequest getSegmentsReq = new MockHttpServletRequest("GET", "/admin/analytics/customer-segments");
            getSegmentsReq.setServletPath("/admin/analytics/customer-segments");
            assertTrue(interceptor.preHandle(getSegmentsReq, new MockHttpServletResponse(), new Object()));

            MockHttpServletRequest postSegmentsReq = new MockHttpServletRequest("POST", "/admin/analytics/customer-segments");
            postSegmentsReq.setServletPath("/admin/analytics/customer-segments");
            assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                    () -> interceptor.preHandle(postSegmentsReq, new MockHttpServletResponse(), new Object())).getStatus());

            AdminController controller = createController(service);
            assertEquals(HttpStatus.OK,
                    controller.getCustomerSegments(90, "CHAMPIONS", 10, adminAuth, getSegmentsReq).getStatusCode());

            when(adminRoleService.hasPermission(99L, "users")).thenReturn(false);
            assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                    () -> interceptor.preHandle(getSegmentsReq, new MockHttpServletResponse(), new Object())).getStatus());
            assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                    () -> controller.getCustomerSegments(90, null, 10, adminAuth, getSegmentsReq)).getStatus());
        }
    }
}
