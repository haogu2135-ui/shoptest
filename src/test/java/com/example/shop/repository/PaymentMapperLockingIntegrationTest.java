package com.example.shop.repository;

import com.example.shop.entity.Payment;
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

import java.io.InputStream;
import java.sql.Connection;
import java.sql.Statement;
import java.util.List;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class PaymentMapperLockingIntegrationTest {
    @Test
    void lockingReadReturnsOnlyActivePendingPaymentsForTheOrder() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:paymentLocking;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            statement.execute("DROP TABLE IF EXISTS payments");
            statement.execute("CREATE TABLE payments (id BIGINT PRIMARY KEY, order_id BIGINT, order_no VARCHAR(80), amount DECIMAL(18,2), channel VARCHAR(30), status VARCHAR(30), payment_url VARCHAR(255), transaction_id VARCHAR(255), provider_reference VARCHAR(255), refund_reference VARCHAR(255), expires_at TIMESTAMP, paid_at TIMESTAMP, refunded_at TIMESTAMP, callback_at TIMESTAMP, created_at TIMESTAMP, updated_at TIMESTAMP)");
            statement.execute("INSERT INTO payments (id, order_id, status, expires_at) VALUES "
                    + "(1, 42, 'PENDING', DATEADD('MINUTE', 10, CURRENT_TIMESTAMP)), "
                    + "(2, 42, 'PENDING', DATEADD('MINUTE', -10, CURRENT_TIMESTAMP)), "
                    + "(3, 42, 'PENDING', NULL), (4, 42, 'PAID', NULL), (5, 43, 'PENDING', NULL), "
                    + "(6, 44, 'RECONCILE_REQUIRED', NULL), (7, 45, 'REFUNDING', NULL), (8, 46, 'REFUNDED', NULL), "
                    + "(9, 43, 'FAILED', NULL), (10, 43, 'EXPIRED', NULL), (11, 42, 'CANCELLED', NULL)");
        }
        Environment environment = new Environment("test", new JdbcTransactionFactory(), dataSource);
        Configuration configuration = new Configuration(environment);
        String resource = "mapper/PaymentMapper.xml";
        try (InputStream input = Resources.getResourceAsStream(resource)) {
            new XMLMapperBuilder(input, configuration, resource, configuration.getSqlFragments()).parse();
        }
        SqlSessionFactory factory = new SqlSessionFactoryBuilder().build(configuration);
        try (SqlSession session = factory.openSession()) {
            List<Long> ids = session.getMapper(PaymentRepository.class).findActivePendingByOrderIdForUpdate(42L)
                    .stream().map(Payment::getId).sorted().collect(Collectors.toList());
            assertEquals(List.of(1L, 3L), ids);
            PaymentRepository payments = session.getMapper(PaymentRepository.class);
            assertEquals("PAID", payments.findCancellationBlockerForUpdate(42L));
            assertNull(payments.findCancellationBlockerForUpdate(43L));
            assertEquals("RECONCILE_REQUIRED", payments.findCancellationBlockerForUpdate(44L));
            assertEquals("REFUNDING", payments.findCancellationBlockerForUpdate(45L));
            assertEquals("REFUNDED", payments.findCancellationBlockerForUpdate(46L));
            session.rollback();
        }
    }
}
