package com.example.shop.repository;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class AdminAnalyticsRepositoryIntegrationTest {
    private SqlSessionFactory sqlSessionFactory;

    @BeforeEach
    void setUp() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:adminAnalyticsRepo;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");

        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("DROP TABLE IF EXISTS payments");
            statement.execute("DROP TABLE IF EXISTS stock_alerts");
            statement.execute("DROP TABLE IF EXISTS cart_items");
            statement.execute("DROP TABLE IF EXISTS user_coupons");
            statement.execute("DROP TABLE IF EXISTS order_items");
            statement.execute("DROP TABLE IF EXISTS orders");
            statement.execute("DROP TABLE IF EXISTS coupons");
            statement.execute("DROP TABLE IF EXISTS products");
            statement.execute("DROP TABLE IF EXISTS categories");
            statement.execute("DROP TABLE IF EXISTS users");

            statement.execute("CREATE TABLE users (id BIGINT PRIMARY KEY, username VARCHAR(80), email VARCHAR(120), role VARCHAR(20), status VARCHAR(20))");
            statement.execute("CREATE TABLE categories (id BIGINT PRIMARY KEY, name VARCHAR(100))");
            statement.execute("CREATE TABLE products (id BIGINT PRIMARY KEY, name VARCHAR(200), brand VARCHAR(100), category_id BIGINT, stock INT DEFAULT 10, price DECIMAL(10,2) DEFAULT 0.00, status VARCHAR(20) DEFAULT 'ACTIVE')");
            statement.execute("CREATE TABLE coupons (id BIGINT PRIMARY KEY, name VARCHAR(120), code VARCHAR(64))");
            statement.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT, coupon_id BIGINT NULL, status VARCHAR(30), "
                    + "total_amount DECIMAL(10,2), discount_amount DECIMAL(10,2) DEFAULT 0.00, "
                    + "refunded_amount DECIMAL(10,2) DEFAULT 0.00, "
                    + "shipped_at TIMESTAMP NULL, completed_at TIMESTAMP NULL, "
                    + "refunded_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL)");
            statement.execute("CREATE TABLE payments ("
                    + "id BIGINT PRIMARY KEY, order_id BIGINT, status VARCHAR(30), "
                    + "created_at TIMESTAMP NOT NULL, updated_at TIMESTAMP NULL)");
            statement.execute("CREATE TABLE order_items ("
                    + "id BIGINT PRIMARY KEY, order_id BIGINT, product_id BIGINT, quantity INT, returned_quantity INT DEFAULT 0, price DECIMAL(10,2))");
            statement.execute("CREATE TABLE user_coupons ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT, coupon_id BIGINT, status VARCHAR(20), claimed_at TIMESTAMP NOT NULL)");
            statement.execute("CREATE TABLE stock_alerts ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT, product_id BIGINT, status VARCHAR(20))");
            statement.execute("CREATE TABLE cart_items ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT, product_id BIGINT, quantity INT, "
                    + "price DECIMAL(10,2), updated_at TIMESTAMP NOT NULL)");

            statement.execute("INSERT INTO users (id, username, email, role, status) VALUES "
                    + "(1, 'alice', 'alice@example.com', 'USER', 'ACTIVE'), "
                    + "(2, 'bob', 'bob@example.com', 'USER', 'ACTIVE'), "
                    + "(3, 'carol', 'carol@example.com', 'USER', 'ACTIVE'), "
                    + "(4, 'dave', 'dave@example.com', 'USER', 'ACTIVE'), "
                    + "(5, 'guest5', 'guest5@example.com', 'GUEST', 'GUEST')");
            statement.execute("INSERT INTO categories (id, name) VALUES (1, 'Dog Food'), (2, 'Cat Toys')");
            statement.execute("INSERT INTO products (id, name, brand, category_id, stock, price) VALUES "
                    + "(10, 'Kibble', 'PawPure', 1, 0, 100.00), (11, 'Wand', 'MeowPlay', 2, 5, 25.00), (12, 'Catnip', 'MeowPlay', 2, 0, 40.00)");
            statement.execute("INSERT INTO coupons (id, name, code) VALUES (20, 'Summer 20', 'SUM20'), (21, 'Unused', 'NOPE')");
            statement.execute("INSERT INTO orders (id, user_id, coupon_id, status, total_amount, discount_amount, refunded_amount, shipped_at, completed_at, refunded_at, created_at) VALUES "
                    + "(100, 1, 20, 'COMPLETED', 200.00, 25.00, 20.00, '2026-06-14 16:00:00', '2026-06-15 10:00:00', NULL, '2026-06-14 10:00:00'), "
                    + "(101, 1, 20, 'SHIPPED', 100.00, 10.00, 0.00, '2026-06-15 15:00:00', NULL, NULL, '2026-06-15 11:00:00'), "
                    + "(102, 2, NULL, 'COMPLETED', 50.00, 0.00, 0.00, '2026-06-15 14:00:00', '2026-06-15 18:00:00', NULL, '2026-06-15 12:00:00'), "
                    + "(103, 3, NULL, 'REFUNDED', 80.00, 0.00, 80.00, NULL, NULL, '2026-06-15 13:00:00', '2026-06-15 12:30:00'), "
                    + "(104, 4, NULL, 'CANCELLED', 40.00, 0.00, 0.00, NULL, NULL, NULL, '2026-06-15 13:00:00')");
            statement.execute("INSERT INTO order_items (id, order_id, product_id, quantity, price) VALUES "
                    + "(1, 100, 10, 2, 100.00), "
                    + "(2, 101, 10, 1, 100.00), "
                    + "(3, 102, 11, 2, 25.00), "
                    + "(4, 103, 11, 1, 80.00)");
            statement.execute("INSERT INTO user_coupons (id, user_id, coupon_id, status, claimed_at) VALUES "
                    + "(1, 1, 20, 'USED', '2026-06-14 09:00:00'), "
                    + "(2, 2, 20, 'USED', '2026-06-15 09:00:00'), "
                    + "(3, 3, 20, 'UNUSED', '2026-06-15 10:00:00'), "
                    + "(4, 4, 20, 'UNUSED', '2026-06-15 10:30:00')");
            statement.execute("INSERT INTO stock_alerts (id, user_id, product_id, status) VALUES "
                    + "(1, 1, 10, 'ACTIVE'), (2, 2, 10, 'ACTIVE'), (3, 3, 10, 'NOTIFIED'), "
                    + "(4, 1, 11, 'ACTIVE'), (5, 1, 12, 'ACTIVE')");
            statement.execute("INSERT INTO cart_items (id, user_id, product_id, quantity, price, updated_at) VALUES "
                    + "(1, 1, 10, 2, 100.00, '2026-06-13 10:00:00'), "
                    + "(2, 1, 11, 1, 25.00, '2026-06-13 11:00:00'), "
                    + "(3, 2, 10, 1, 100.00, '2026-06-14 08:00:00'), "
                    + "(4, 3, 12, 3, 40.00, '2026-06-15 10:00:00'), "
                    + "(5, 4, 10, 1, 100.00, '2026-06-12 09:00:00'), "
                    + "(6, 4, 11, 1, 25.00, '2026-06-15 09:00:00'), "
                    + "(7, 5, 11, 1, 25.00, '2026-06-12 09:00:00')");
        }

        Environment environment = new Environment("test", new JdbcTransactionFactory(), dataSource);
        Configuration configuration = new Configuration(environment);
        String mapperResource = "mapper/AdminAnalyticsMapper.xml";
        try (InputStream input = Resources.getResourceAsStream(mapperResource)) {
            new XMLMapperBuilder(input, configuration, mapperResource, configuration.getSqlFragments()).parse();
        }
        sqlSessionFactory = new SqlSessionFactoryBuilder().build(configuration);
    }

    @Test
    void analyticsMapperQueriesReturnAccurateMetricsBreakdownsAndRepeatBuyers() {
        LocalDateTime start = LocalDateTime.of(2026, 6, 14, 0, 0);
        LocalDateTime endExclusive = LocalDateTime.of(2026, 6, 16, 0, 0);
        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            AdminAnalyticsRepository repo = session.getMapper(AdminAnalyticsRepository.class);

            Map<String, Object> metrics = repo.periodMetrics(start, endExclusive);
            assertEquals(3L, ((Number) metrics.get("paidorders")).longValue());
            assertEquals(0, new BigDecimal("330.00").compareTo(new BigDecimal(String.valueOf(metrics.get("netrevenue")))));
            assertEquals(0, new BigDecimal("100.00").compareTo(new BigDecimal(String.valueOf(metrics.get("refundedamount")))));

            List<Map<String, Object>> categories = repo.categoryRevenueBreakdown(start, endExclusive, 10);
            assertEquals(2, categories.size());
            assertEquals("Dog Food", categories.get(0).get("categoryname"));
            assertEquals(0, new BigDecimal("300.00").compareTo(new BigDecimal(String.valueOf(categories.get(0).get("revenue")))));

            List<Map<String, Object>> brands = repo.brandRevenueBreakdown(start, endExclusive, 10);
            assertEquals(2, brands.size());
            assertEquals("PawPure", brands.get(0).get("brand"));

            Map<String, Object> repeat = repo.repeatBuyerStats(start, endExclusive);
            assertEquals(2L, ((Number) repeat.get("uniquebuyers")).longValue());
            assertEquals(1L, ((Number) repeat.get("repeatbuyers")).longValue());

            List<Map<String, Object>> trend = repo.salesTrend(start, endExclusive);
            assertEquals(2, trend.size());

            Map<String, Object> funnel = repo.orderFunnel(start, endExclusive);
            assertEquals(5L, ((Number) funnel.get("createdcount")).longValue());
            assertEquals(4L, ((Number) funnel.get("paidcount")).longValue());
            assertEquals(3L, ((Number) funnel.get("shippedcount")).longValue());
            assertEquals(2L, ((Number) funnel.get("completedcount")).longValue());
            assertEquals(1L, ((Number) funnel.get("cancelledcount")).longValue());
            assertEquals(2L, ((Number) funnel.get("refundedcount")).longValue());
            assertEquals(0, new BigDecimal("4.00").compareTo(
                    new BigDecimal(String.valueOf(funnel.get("avghourstoship"))).setScale(2, java.math.RoundingMode.HALF_UP)));

            List<Map<String, Object>> couponRoi = repo.couponRoi(start, endExclusive, 10);
            assertEquals(1, couponRoi.size());
            assertEquals(20L, ((Number) couponRoi.get(0).get("couponid")).longValue());
            assertEquals("SUM20", couponRoi.get(0).get("code"));
            assertEquals(4L, ((Number) couponRoi.get(0).get("claimed")).longValue());
            assertEquals(2L, ((Number) couponRoi.get(0).get("redeemed")).longValue());
            assertEquals(0, new BigDecimal("35.00").compareTo(new BigDecimal(String.valueOf(couponRoi.get(0).get("discountcost")))));
            assertEquals(0, new BigDecimal("280.00").compareTo(new BigDecimal(String.valueOf(couponRoi.get(0).get("netrevenue")))));
            assertEquals(0, new BigDecimal("315.00").compareTo(new BigDecimal(String.valueOf(couponRoi.get(0).get("attributedrevenue")))));

            List<Map<String, Object>> stockDemand = repo.topStockAlertDemand(10);
            assertEquals(2, stockDemand.size());
            assertEquals(10L, ((Number) stockDemand.get(0).get("productid")).longValue());
            assertEquals(2L, ((Number) stockDemand.get(0).get("activealerts")).longValue());
            assertEquals(12L, ((Number) stockDemand.get(1).get("productid")).longValue());
            assertEquals(1L, ((Number) stockDemand.get(1).get("activealerts")).longValue());

            LocalDateTime staleCutoff = LocalDateTime.of(2026, 6, 14, 12, 0);
            // Active users 1 and 2 have MAX(updated_at) <= cutoff. User 4 has a fresh item and user 5 is GUEST (non-ACTIVE), so both are excluded!
            Map<String, Object> abandonedOverview = repo.abandonedCartOverview(staleCutoff);
            assertEquals(2L, ((Number) abandonedOverview.get("abandonedcartcount")).longValue());
            assertEquals(4L, ((Number) abandonedOverview.get("abandoneditemcount")).longValue());
            assertEquals(0, new BigDecimal("325.00").compareTo(new BigDecimal(String.valueOf(abandonedOverview.get("abandonedvalue")))));

            List<Map<String, Object>> abandonedProducts = repo.topAbandonedCartProducts(staleCutoff, 10);
            assertEquals(2, abandonedProducts.size());
            assertEquals(10L, ((Number) abandonedProducts.get(0).get("productid")).longValue());
            assertEquals("Kibble", abandonedProducts.get(0).get("productname"));
            assertEquals("PawPure", abandonedProducts.get(0).get("brand"));
            assertEquals(2L, ((Number) abandonedProducts.get(0).get("cartusers")).longValue());
            assertEquals(3L, ((Number) abandonedProducts.get(0).get("totalquantity")).longValue());
            assertEquals(0, new BigDecimal("300.00").compareTo(new BigDecimal(String.valueOf(abandonedProducts.get(0).get("potentialrevenue")))));
            assertEquals(11L, ((Number) abandonedProducts.get(1).get("productid")).longValue());
            assertEquals(1L, ((Number) abandonedProducts.get(1).get("cartusers")).longValue());
            assertEquals(0, new BigDecimal("25.00").compareTo(new BigDecimal(String.valueOf(abandonedProducts.get(1).get("potentialrevenue")))));

            // Stale registered users excludes user 4 (recently active) and user 5 (GUEST)
            List<Map<String, Object>> staleUsers = repo.findStaleAbandonedCartUsers(staleCutoff, 10);
            assertEquals(2, staleUsers.size());
            assertEquals(1L, ((Number) staleUsers.get(0).get("userid")).longValue());
            assertEquals("alice@example.com", staleUsers.get(0).get("email"));
            assertEquals(2L, ((Number) staleUsers.get(1).get("userid")).longValue());
            assertEquals("bob@example.com", staleUsers.get(1).get("email"));
        }
    }

    @Test
    void commerceHealthQueriesDetectHighDemandLowStockStuckPaymentsAndOverdueShipments() throws Exception {
        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            try (Statement statement = session.getConnection().createStatement()) {
                // Inactive OOS product with active alert must be excluded
                statement.execute("INSERT INTO products (id, name, brand, category_id, stock, price, status) VALUES "
                        + "(13, 'Archived Toy', 'MeowPlay', 2, 0, 15.00, 'INACTIVE')");
                statement.execute("INSERT INTO stock_alerts (id, user_id, product_id, status) VALUES (6, 2, 13, 'ACTIVE')");

                // Payments: 1 stuck REFUNDING (>10m), 1 fresh REFUNDING, 1 stuck RECONCILE_REQUIRED (>1h), 1 fresh RECONCILE_REQUIRED, 1 PAID
                statement.execute("INSERT INTO payments (id, order_id, status, created_at, updated_at) VALUES "
                        + "(1, 100, 'REFUNDING', '2026-06-15 10:00:00', '2026-06-15 11:40:00'), "
                        + "(2, 101, 'REFUNDING', '2026-06-15 11:55:00', '2026-06-15 11:55:00'), "
                        + "(3, 102, 'RECONCILE_REQUIRED', '2026-06-15 09:00:00', '2026-06-15 10:30:00'), "
                        + "(4, 103, 'RECONCILE_REQUIRED', '2026-06-15 11:30:00', '2026-06-15 11:30:00'), "
                        + "(5, 104, 'PAID', '2026-06-10 09:00:00', '2026-06-10 09:00:00')");

                // Orders: 2 overdue PENDING_SHIPMENT (>48h), 1 fresh PENDING_SHIPMENT (<48h)
                statement.execute("INSERT INTO orders (id, user_id, coupon_id, status, total_amount, created_at) VALUES "
                        + "(200, 1, NULL, 'PENDING_SHIPMENT', 120.00, '2026-06-12 08:00:00'), "
                        + "(201, 2, NULL, 'PENDING_SHIPMENT', 90.00, '2026-06-13 11:00:00'), "
                        + "(202, 3, NULL, 'PENDING_SHIPMENT', 75.00, '2026-06-14 15:00:00')");
            }

            AdminAnalyticsRepository repo = session.getMapper(AdminAnalyticsRepository.class);

            // Active products with stock <= 5 and ACTIVE stock_alerts: #10 (stock 0, 2 alerts), #11 (stock 5, 1 alert), #12 (stock 0, 1 alert)
            Map<String, Object> lowStock = repo.highDemandLowStockSummary(5);
            assertEquals(3L, ((Number) lowStock.get("affectedskucount")).longValue());
            assertEquals(2L, ((Number) lowStock.get("oosskucount")).longValue());
            assertEquals(4L, ((Number) lowStock.get("activealertcount")).longValue());

            LocalDateTime now = LocalDateTime.of(2026, 6, 15, 12, 0);
            Map<String, Object> stuckPayments = repo.stuckPaymentsSummary(now.minusMinutes(10), now.minusHours(1));
            assertEquals(1L, ((Number) stuckPayments.get("stuckrefundingcount")).longValue());
            assertEquals(1L, ((Number) stuckPayments.get("stuckreconcilecount")).longValue());

            long overdueShipments = repo.countOverduePendingShipmentOrders(now.minusHours(48));
            assertEquals(2L, overdueShipments);
        }
    }
}
