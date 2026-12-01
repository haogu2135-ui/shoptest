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
            statement.execute("DROP TABLE IF EXISTS order_items");
            statement.execute("DROP TABLE IF EXISTS orders");
            statement.execute("DROP TABLE IF EXISTS products");
            statement.execute("DROP TABLE IF EXISTS categories");

            statement.execute("CREATE TABLE categories (id BIGINT PRIMARY KEY, name VARCHAR(100))");
            statement.execute("CREATE TABLE products (id BIGINT PRIMARY KEY, name VARCHAR(200), brand VARCHAR(100), category_id BIGINT)");
            statement.execute("CREATE TABLE orders ("
                    + "id BIGINT PRIMARY KEY, user_id BIGINT, status VARCHAR(30), "
                    + "total_amount DECIMAL(10,2), refunded_amount DECIMAL(10,2) DEFAULT 0.00, "
                    + "refunded_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL)");
            statement.execute("CREATE TABLE order_items ("
                    + "id BIGINT PRIMARY KEY, order_id BIGINT, product_id BIGINT, quantity INT, price DECIMAL(10,2))");

            statement.execute("INSERT INTO categories (id, name) VALUES (1, 'Dog Food'), (2, 'Cat Toys')");
            statement.execute("INSERT INTO products (id, name, brand, category_id) VALUES "
                    + "(10, 'Kibble', 'PawPure', 1), (11, 'Wand', 'MeowPlay', 2)");
            statement.execute("INSERT INTO orders (id, user_id, status, total_amount, refunded_amount, refunded_at, created_at) VALUES "
                    + "(100, 1, 'COMPLETED', 200.00, 20.00, NULL, '2026-06-14 10:00:00'), "
                    + "(101, 1, 'SHIPPED', 100.00, 0.00, NULL, '2026-06-15 11:00:00'), "
                    + "(102, 2, 'COMPLETED', 50.00, 0.00, NULL, '2026-06-15 12:00:00'), "
                    + "(103, 3, 'REFUNDED', 80.00, 80.00, '2026-06-15 13:00:00', '2026-06-15 12:30:00')");
            statement.execute("INSERT INTO order_items (id, order_id, product_id, quantity, price) VALUES "
                    + "(1, 100, 10, 2, 100.00), "
                    + "(2, 101, 10, 1, 100.00), "
                    + "(3, 102, 11, 2, 25.00), "
                    + "(4, 103, 11, 1, 80.00)");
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
        }
    }
}
