package com.example.shop.service;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.entity.Order;
import com.example.shop.entity.Payment;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mybatis.spring.SqlSessionTemplate;
import org.mybatis.spring.transaction.SpringManagedTransactionFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.InputStream;
import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RefundReplayIntegrationTest {
    private final PaymentService payments = new PaymentService();
    private final RefundService refunds = new RefundService();
    private final OrderModule orders = mock(OrderModule.class);
    private final ObjectMapper json = new ObjectMapper();
    private PaymentRepository repository;
    private TransactionTemplate tx;
    private JdbcTemplate jdbc;

    @BeforeEach
    void setup() throws Exception {
        JdbcDataSource db = new JdbcDataSource();
        db.setURL("jdbc:h2:mem:refund_replay;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1");
        jdbc = new JdbcTemplate(db);
        jdbc.execute("DROP TABLE IF EXISTS payments");
        jdbc.execute("CREATE TABLE payments (id BIGINT PRIMARY KEY, order_id BIGINT, channel VARCHAR, status VARCHAR, "
                + "amount DECIMAL(12,2), refunded_amount DECIMAL(12,2), refund_reference VARCHAR(128), "
                + "paid_at TIMESTAMP, updated_at TIMESTAMP, refunded_at TIMESTAMP)");
        jdbc.update("INSERT INTO payments(id,order_id,channel,status,amount,refunded_amount) VALUES(1,42,'MERCADO_PAGO','PAID',100,0)");
        Configuration config = new Configuration(new Environment("test", new SpringManagedTransactionFactory(), db));
        String resource = "mapper/PaymentMapper.xml";
        try (InputStream stream = Resources.getResourceAsStream(resource)) {
            new XMLMapperBuilder(stream, config, resource, config.getSqlFragments()).parse();
        }
        repository = new SqlSessionTemplate(new SqlSessionFactoryBuilder().build(config)).getMapper(PaymentRepository.class);
        DataSourceTransactionManager manager = new DataSourceTransactionManager(db);
        tx = new TransactionTemplate(manager);
        PaymentChannelConfig channels = new PaymentChannelConfig();
        PaymentChannelConfig.Channel channel = new PaymentChannelConfig.Channel();
        channel.setCode("MERCADO_PAGO");
        channel.setProvider("MERCADO_PAGO");
        channel.setCurrency("MXN");
        channel.setEnabled(true);
        channels.setChannels(List.of(channel));
        for (Object service : List.of(payments, refunds)) {
            ReflectionTestUtils.setField(service, "paymentRepository", repository);
            ReflectionTestUtils.setField(service, "paymentChannelConfig", channels);
            ReflectionTestUtils.setField(service, "transactionManager", manager);
        }
        ReflectionTestUtils.setField(payments, "orderService", orders);
    }

    private void notifyRefund(Payment snapshot, String fields) throws Exception {
        var event = json.readTree("{\"status\":\"refunded\",\"id\":\"mp1\",\"currency_id\":\"MXN\",\"transaction_amount\":100" + fields + "}");
        tx.executeWithoutResult(status -> ReflectionTestUtils.invokeMethod(payments,
                "processMercadoPagoPaymentPayload", snapshot, event, "mp1", "test"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "null", "0", "-1", "100.01", "99.999", "\"not money\""})
    void invalidRefundNeverBecomesAFullRefund(String value) {
        assertThrows(IllegalArgumentException.class, () -> notifyRefund(repository.findById(1L),
                value.isEmpty() ? "" : ",\"transaction_amount_refunded\":" + value));
        assertPayment("PAID", "0.00", null);
        verifyNoInteractions(orders);
    }

    @Test
    void rejectedPrecisionNeverClaimsPayment() {
        Order order = new Order();
        order.setId(42L);
        assertThrows(IllegalArgumentException.class, () -> refunds.refundPaidPayment(order, "test", "ref", new BigDecimal("15.555")));
        assertPayment("PAID", "0.00", null);
    }

    @ParameterizedTest
    @ValueSource(strings = {"\"currency_id\":\"USD\",\"transaction_amount\":100", "\"currency_id\":\"MXN\",\"transaction_amount\":99",
            "\"currency_id\":\"MXN\"", "\"transaction_amount\":100"})
    void mismatchedOriginalPaymentCannotAuthorizeRefund(String fields) throws Exception {
        var event = json.readTree("{\"status\":\"refunded\",\"id\":\"mp1\",\"transaction_amount_refunded\":50," + fields + "}");
        Payment payment = repository.findById(1L);
        assertThrows(IllegalArgumentException.class, () -> tx.executeWithoutResult(status -> ReflectionTestUtils.invokeMethod(
                payments, "processMercadoPagoPaymentPayload", payment, event, "mp1", "test")));
        assertPayment("PAID", "0.00", null);
        verifyNoInteractions(orders);
    }

    @Test
    void staleAndDuplicateCallbacksCannotLowerOrRepeatTheCumulativeAmount() throws Exception {
        Payment stale = repository.findById(1L);
        notifyRefund(stale, ",\"transaction_amount_refunded\":70");
        notifyRefund(stale, ",\"transaction_amount_refunded\":30");
        notifyRefund(stale, ",\"transaction_amount_refunded\":70");
        assertPayment("PAID", "70.00", "mp1:70.00");
        verify(orders).finalizeExternalProviderRefund(42L, new BigDecimal("70.00"), "mp1:70.00", "test refunded");
        verifyNoMoreInteractions(orders);
        notifyRefund(stale, ",\"transaction_amount_refunded\":100");
        assertPayment("REFUNDED", "100.00", "mp1:70.00,mp1");
    }

    @Test
    void delayedPartialWriteCannotFinishANewerClaimOrReduceItsBalance() {
        jdbc.update("UPDATE payments SET status='REFUNDING', refunded_amount=70, refund_reference='newer' WHERE id=1");
        for (String stale : List.of("30", "70", "100", "101")) {
            assertEquals(0, repository.recordPartialRefund(1L, new BigDecimal(stale), "older", "PAID"));
            assertPayment("REFUNDING", "70.00", "newer");
        }
        assertEquals(1, repository.recordPartialRefund(1L, new BigDecimal("85"), "newer,next", "PAID"));
        assertPayment("PAID", "85.00", "newer,next");
    }

    @Test
    void manualReferenceReplayCannotIncreaseRefundOrReplaceEarlierReferences() {
        jdbc.update("UPDATE payments SET channel='OXXO' WHERE id=1");
        Order order = new Order();
        order.setId(42L);
        refunds.refundPaidPayment(order, "manual", "BANK-1", new BigDecimal("25"));
        for (String ref : List.of(" BANK-1 ", "BANK-2,BANK-1", "x".repeat(128))) {
            assertThrows(IllegalArgumentException.class, () -> refunds.refundPaidPayment(order, "manual", ref, BigDecimal.TEN));
            assertPayment("PAID", "25.00", "BANK-1");
        }
        refunds.refundPaidPayment(order, "manual", "BANK-2", BigDecimal.TEN);
        assertPayment("PAID", "35.00", "BANK-1,BANK-2");
        assertThrows(IllegalArgumentException.class, () -> refunds.refundPaidPayment(order, "manual", "BANK-1"));
        assertPayment("PAID", "35.00", "BANK-1,BANK-2");
    }

    @ParameterizedTest
    @ValueSource(strings = {"SHIPPED", "PENDING_SHIPMENT", "RETURN_REFUNDING"})
    void staleOrderEventsDoNotOverwriteReasonsOrRepeatSideEffects(String status) {
        OrderService service = new OrderService();
        OrderRepository rows = mock(OrderRepository.class);
        LoyaltyService loyalty = mock(LoyaltyService.class);
        SystemAlertService alerts = mock(SystemAlertService.class);
        ReflectionTestUtils.setField(service, "orderRepository", rows);
        ReflectionTestUtils.setField(service, "loyaltyService", loyalty);
        ReflectionTestUtils.setField(service, "systemAlertService", alerts);
        Order order = new Order();
        order.setId(42L);
        order.setStatus(status);
        order.setTotalAmount(new BigDecimal("100"));
        order.setRefundedAmount(new BigDecimal("70"));
        when(rows.findByIdForUpdate(42L)).thenReturn(order);
        assertTrue(service.finalizeExternalProviderRefund(42L, new BigDecimal("30"), "older", "test"));
        assertTrue(service.finalizeExternalProviderRefund(42L, new BigDecimal("70"), "repeat", "test"));
        verify(rows, never()).recordPartialRefund(any(), any(), any(), any(), any());
        verifyNoInteractions(loyalty, alerts);
    }

    private void assertPayment(String status, String amount, String reference) {
        Payment stored = repository.findById(1L);
        assertEquals(status, stored.getStatus());
        assertEquals(new BigDecimal(amount), stored.getRefundedAmount());
        assertEquals(reference, stored.getRefundReference());
    }
}
