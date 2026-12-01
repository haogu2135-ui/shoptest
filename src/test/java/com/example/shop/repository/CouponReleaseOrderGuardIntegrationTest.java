package com.example.shop.repository;

import com.example.shop.entity.UserCoupon;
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
import java.sql.Connection;
import java.sql.Statement;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

class CouponReleaseOrderGuardIntegrationTest {
    private SqlSessionFactory sqlSessionFactory;

    @BeforeEach
    void setUp() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:couponReleaseOrderGuard;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");

        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("DROP TABLE IF EXISTS user_coupons");
            statement.execute("DROP TABLE IF EXISTS coupons");
            statement.execute("CREATE TABLE coupons ("
                    + "id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL, code VARCHAR(64),"
                    + "coupon_type VARCHAR(30), scope VARCHAR(20), status VARCHAR(20),"
                    + "threshold_amount DECIMAL(10,2), reduction_amount DECIMAL(10,2),"
                    + "discount_percent INT, max_discount_amount DECIMAL(10,2),"
                    + "start_at TIMESTAMP, end_at TIMESTAMP, description VARCHAR(500),"
                    + "applicable_scope VARCHAR(20) NOT NULL DEFAULT 'ALL',"
                    + "applicable_category_ids TEXT, applicable_product_ids TEXT,"
                    + "max_claims_per_user INT NOT NULL DEFAULT 1)");
            statement.execute("CREATE TABLE user_coupons ("
                    + "id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id BIGINT NOT NULL, coupon_id BIGINT NOT NULL,"
                    + "status VARCHAR(20) NOT NULL, order_id BIGINT, claimed_at TIMESTAMP, used_at TIMESTAMP)");
            statement.execute("INSERT INTO coupons (id, name, status) VALUES (5, 'Save 10', 'ACTIVE')");
            statement.execute("INSERT INTO user_coupons (id, user_id, coupon_id, status) VALUES (6, 7, 5, 'UNUSED')");
        }

        Environment environment = new Environment("test", new JdbcTransactionFactory(), dataSource);
        Configuration configuration = new Configuration(environment);
        String mapperResource = "mapper/UserCouponMapper.xml";
        try (InputStream input = Resources.getResourceAsStream(mapperResource)) {
            new XMLMapperBuilder(input, configuration, mapperResource, configuration.getSqlFragments()).parse();
        }
        sqlSessionFactory = new SqlSessionFactoryBuilder().build(configuration);
    }

    @Test
    void releaseUsedRequiresMatchingOrderIdAndCannotReleaseCouponReusedOnAnotherOrder() {
        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            UserCouponMapper mapper = session.getMapper(UserCouponMapper.class);

            assertEquals(1, mapper.markUsed(6L, 101L));
            assertEquals(1, mapper.releaseUsed(6L, 101L));

            // Customer reuses the released coupon on Order #2 (id=202).
            assertEquals(1, mapper.markUsed(6L, 202L));

            // Idempotent refund/return retry on Order #1 (id=101) MUST NOT release Order #2's coupon.
            assertEquals(0, mapper.releaseUsed(6L, 101L));

            UserCoupon stillUsedByOrderTwo = mapper.findById(6L);
            assertNotNull(stillUsedByOrderTwo);
            assertEquals("USED", stillUsedByOrderTwo.getStatus());
            assertEquals(202L, stillUsedByOrderTwo.getOrderId());

            // Releasing with Order #2's own id succeeds cleanly.
            assertEquals(1, mapper.releaseUsed(6L, 202L));
            UserCoupon released = mapper.findById(6L);
            assertNotNull(released);
            assertEquals("UNUSED", released.getStatus());
            assertNull(released.getOrderId());
        }
    }
}
