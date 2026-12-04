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
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class OrderMapperDashboardIntegrationTest {
    private SqlSessionFactory sqlSessionFactory;
    private JdbcDataSource dataSource;

    @BeforeEach
    void setUp() throws Exception {
        dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:orderDashboardMapper;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");

        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("DROP TABLE IF EXISTS payments");
            statement.execute("DROP TABLE IF EXISTS orders");
            statement.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, status VARCHAR(30) NOT NULL, total_amount DECIMAL(10,2),"
                    + "original_amount DECIMAL(10,2), refunded_amount DECIMAL(10,2) DEFAULT 0.00,"
                    + "refunded_at TIMESTAMP, created_at TIMESTAMP,"
                    + "updated_at TIMESTAMP, completed_at TIMESTAMP,"
                    + "return_reason VARCHAR(1000), return_rejection_reason VARCHAR(500),"
                    + "return_image_urls TEXT, return_requested_at TIMESTAMP,"
                    + "return_approved_at TIMESTAMP, return_rejected_at TIMESTAMP, return_shipped_at TIMESTAMP,"
                    + "tracking_number VARCHAR(100))");
            statement.execute("CREATE TABLE payments ("
                    + "id BIGINT AUTO_INCREMENT PRIMARY KEY, order_id BIGINT NOT NULL,"
                    + "status VARCHAR(30) NOT NULL)");
            statement.execute("INSERT INTO orders "
                    + "(id, status, total_amount, original_amount, refunded_amount, created_at, updated_at) VALUES "
                    + "(1, 'RETURN_REFUNDING', 40.00, 40.00, 0.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),"
                    + "(2, 'COMPLETED', 20.00, 20.00, 0.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),"
                    + "(3, 'PENDING_PAYMENT', 10.00, 10.00, 0.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            statement.execute("INSERT INTO payments (order_id, status) VALUES (2, 'REFUNDING')");
        }

        Environment environment = new Environment("test", new JdbcTransactionFactory(), dataSource);
        Configuration configuration = new Configuration(environment);
        String mapperResource = "mapper/OrderMapper.xml";
        try (InputStream input = Resources.getResourceAsStream(mapperResource)) {
            new XMLMapperBuilder(input, configuration, mapperResource, configuration.getSqlFragments()).parse();
        }
        sqlSessionFactory = new SqlSessionFactoryBuilder().build(configuration);
    }

    @Test
    void dashboardAggregateExecutesAndCountsOrderAndPaymentRefundingStates() {
        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            Map<String, Object> stats = session.selectOne(
                    "com.example.shop.repository.OrderRepository.dashboardOrderStats",
                    Map.of("now", LocalDateTime.now()));

            assertEquals(3L, number(stats, "totalOrders"));
            assertEquals(2L, number(stats, "refundingPayments"));
        }
    }

    @Test
    void dashboardStatsAndSalesTrendAccountForPartialAndFullRefundsWithoutDrift() throws Exception {
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            // Order 4: Completed 100.00 with partial refund of 30.00 -> netRevenue += 70.00, refundedAmount += 30.00
            statement.execute("INSERT INTO orders "
                    + "(id, status, total_amount, original_amount, refunded_amount, refunded_at, created_at, updated_at) VALUES "
                    + "(4, 'COMPLETED', 100.00, 100.00, 30.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            // Order 5: Fully REFUNDED 50.00 with refunded_amount 50.00 -> netRevenue += 0, refundedAmount += 50.00
            statement.execute("INSERT INTO orders "
                    + "(id, status, total_amount, original_amount, refunded_amount, refunded_at, created_at, updated_at) VALUES "
                    + "(5, 'REFUNDED', 50.00, 50.00, 50.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
            // Order 6: Legacy RETURNED 25.00 with refunded_amount = 0.00 -> netRevenue += 0, refundedAmount += 25.00
            statement.execute("INSERT INTO orders "
                    + "(id, status, total_amount, original_amount, refunded_amount, refunded_at, created_at, updated_at) VALUES "
                    + "(6, 'RETURNED', 25.00, 25.00, 0.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
        }

        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            Map<String, Object> stats = session.selectOne(
                    "com.example.shop.repository.OrderRepository.dashboardOrderStats",
                    Map.of("now", LocalDateTime.now()));

            // Paid orders: #1 (40) + #2 (20) + #4 (100 - 30 = 70) => 130.00 netRevenue
            assertEquals(new BigDecimal("130.00"), decimal(stats, "netRevenue"));
            // Refunded amount: #4 (30) + #5 (50) + #6 (25) => 105.00 (not 175.00!)
            assertEquals(new BigDecimal("105.00"), decimal(stats, "refundedAmount"));
            assertEquals(3L, number(stats, "refundedOrders"));

            BigDecimal sumTotal = session.selectOne("com.example.shop.repository.OrderRepository.sumTotalAmount");
            assertEquals(new BigDecimal("130.00"), sumTotal.setScale(2));

            LocalDateTime start = LocalDate.now().atStartOfDay();
            LocalDateTime endExclusive = start.plusDays(1);
            List<Map<String, Object>> trend = session.selectList(
                    "com.example.shop.repository.OrderRepository.dashboardSalesTrend",
                    Map.of("start", start, "endExclusive", endExclusive));
            assertEquals(1, trend.size());
            assertEquals(new BigDecimal("130.00"), decimal(trend.get(0), "revenue"));
        }
    }

    @Test
    void rejectReturnPersistsReasonAndReRequestClearsStaleRejectionReasonAndImages() throws Exception {
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("INSERT INTO orders "
                    + "(id, status, total_amount, original_amount, return_reason, return_image_urls, created_at, updated_at) VALUES "
                    + "(10, 'RETURN_REQUESTED', 80.00, 80.00, 'Damaged box', '[\"/api/orders/10/return-images/old.jpg\"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
        }

        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            int rejected = session.update(
                    "com.example.shop.repository.OrderRepository.rejectReturnIfCurrent",
                    Map.of("id", 10L, "currentStatus", "RETURN_REQUESTED", "rejectionReason", "Packaging opened and used"));
            assertEquals(1, rejected);

            try (Connection connection = dataSource.getConnection();
                 Statement statement = connection.createStatement();
                 ResultSet rs = statement.executeQuery(
                         "SELECT status, return_rejection_reason, return_image_urls FROM orders WHERE id = 10")) {
                rs.next();
                assertEquals("COMPLETED", rs.getString("status"));
                assertEquals("Packaging opened and used", rs.getString("return_rejection_reason"));
            }

            int reRequested = session.update(
                    "com.example.shop.repository.OrderRepository.requestReturnIfCurrent",
                    Map.of("id", 10L, "currentStatus", "COMPLETED", "reason", "Second attempt with photo"));
            assertEquals(1, reRequested);

            try (Connection connection = dataSource.getConnection();
                 Statement statement = connection.createStatement();
                 ResultSet rs = statement.executeQuery(
                         "SELECT status, return_reason, return_rejection_reason, return_image_urls FROM orders WHERE id = 10")) {
                rs.next();
                assertEquals("RETURN_REQUESTED", rs.getString("status"));
                assertEquals("Second attempt with photo", rs.getString("return_reason"));
                assertNull(rs.getString("return_rejection_reason"));
                assertNull(rs.getString("return_image_urls"));
            }

            int withdrawn = session.update(
                    "com.example.shop.repository.OrderRepository.cancelReturnIfCurrent",
                    Map.of("id", 10L, "currentStatus", "RETURN_REQUESTED"));
            assertEquals(1, withdrawn);

            try (Connection connection = dataSource.getConnection();
                 Statement statement = connection.createStatement();
                 ResultSet rs = statement.executeQuery(
                         "SELECT status, return_reason, return_requested_at, return_image_urls FROM orders WHERE id = 10")) {
                rs.next();
                assertEquals("COMPLETED", rs.getString("status"));
                assertNull(rs.getString("return_reason"));
                assertNull(rs.getTimestamp("return_requested_at"));
                assertNull(rs.getString("return_image_urls"));
            }
        }
    }

    private long number(Map<String, Object> row, String key) {
        Object value = lookup(row, key);
        return ((Number) value).longValue();
    }

    private BigDecimal decimal(Map<String, Object> row, String key) {
        Object value = lookup(row, key);
        if (value instanceof BigDecimal) {
            return ((BigDecimal) value).setScale(2);
        }
        return new BigDecimal(String.valueOf(value)).setScale(2);
    }

    private Object lookup(Map<String, Object> row, String key) {
        Object value = row.get(key);
        if (value == null) {
            value = row.get(key.toLowerCase());
        }
        if (value == null) {
            value = row.get(key.toUpperCase());
        }
        return value;
    }
}
