package com.example.shop.service;

import com.example.shop.controller.CartController;
import com.example.shop.entity.Product;
import com.example.shop.module.cart.CartMergeItem;
import com.example.shop.module.cart.CartMergeResult;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.ProductRepository;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;

import java.io.InputStream;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class GuestCartMergeReceiptIntegrationTest {
    private SqlSessionFactory factory;
    private JdbcTemplate jdbc;
    private final ProductRepository products = mock(ProductRepository.class);
    private final RuntimeConfigService config = mock(RuntimeConfigService.class);
    private final Product product = new Product();

    @BeforeEach
    void setUp() throws Exception {
        JdbcDataSource db = new JdbcDataSource();
        db.setURL("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        jdbc = new JdbcTemplate(db);
        jdbc.execute("CREATE TABLE users (id BIGINT PRIMARY KEY)");
        jdbc.execute("INSERT INTO users VALUES (7), (8)");
        jdbc.execute("CREATE TABLE products (id BIGINT PRIMARY KEY, name VARCHAR, image_url VARCHAR, stock INT, "
                + "status VARCHAR, free_shipping BOOLEAN, free_shipping_threshold DECIMAL)");
        jdbc.execute("CREATE TABLE cart_items (id BIGINT PRIMARY KEY AUTO_INCREMENT, user_id BIGINT, product_id BIGINT, "
                + "quantity INT, price DECIMAL, selected_specs VARCHAR, created_at TIMESTAMP, updated_at TIMESTAMP)");
        new ResourceDatabasePopulator(new ClassPathResource("db/migration/V25__guest_cart_merge_receipts.sql")).execute(db);
        Configuration configuration = new Configuration(new Environment("test", new JdbcTransactionFactory(), db));
        String resource = "mapper/CartItemMapper.xml";
        try (InputStream input = Resources.getResourceAsStream(resource)) {
            new XMLMapperBuilder(input, configuration, resource, configuration.getSqlFragments()).parse();
        }
        factory = new SqlSessionFactoryBuilder().build(configuration);
        product.setId(12L);
        product.setPrice(BigDecimal.TEN);
        product.setStock(6);
        when(products.findAllById(anyIterable())).thenReturn(List.of(product));
        when(config.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
    }

    private CartMergeResult merge(long user, int quantity, boolean commit) throws Exception {
        String request = "{\"items\":[{\"productId\":12,\"sourceLineId\":-1000000000001,\"quantity\":" + quantity + "}]}";
        List<CartMergeItem> lines = new ObjectMapper().readValue(request, CartController.CartMergeRequest.class).getItems();
        try (SqlSession session = factory.openSession(false)) {
            CartService service = new CartService(session.getMapper(CartItemMapper.class), products, new ProductVariantService(), config);
            CartMergeResult result = service.mergeGuestCart(user, lines);
            if (commit) session.commit();
            else session.rollback();
            return result;
        }
    }

    @Test
    void retriesOnlyAddGrowthAndNeverResurrectRemovedItems() throws Exception {
        assertEquals(2, merge(7, 2, true).getAddedQuantity());
        assertEquals(0, merge(7, 2, true).getAddedQuantity());
        assertEquals(3, merge(7, 5, true).getAddedQuantity());
        assertEquals(0, merge(7, 1, true).getAddedQuantity());
        assertEquals(5, jdbc.queryForObject("SELECT quantity FROM cart_items", Integer.class));
        jdbc.update("DELETE FROM cart_items");
        assertEquals(0, merge(7, 5, true).getAddedQuantity());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM cart_items", Integer.class));
        assertEquals(5, merge(8, 5, true).getAddedQuantity());
    }

    @Test
    void failedOrRolledBackAttemptsDoNotConsumeTheReceipt() throws Exception {
        assertEquals(1, merge(7, 7, true).getFailed());
        product.setStock(10);
        assertEquals(7, merge(7, 7, false).getAddedQuantity());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM guest_cart_merge_receipts", Integer.class));
        assertEquals(7, merge(7, 7, true).getAddedQuantity());
        assertEquals(7, jdbc.queryForObject("SELECT quantity FROM cart_items", Integer.class));
    }

    @Test
    void receiptWriteFailureDoesNotCommitTheCartMutation() {
        jdbc.execute("ALTER TABLE guest_cart_merge_receipts ADD CONSTRAINT fail_write CHECK (merged_quantity < 2)");
        assertThrows(org.apache.ibatis.exceptions.PersistenceException.class, () -> merge(7, 2, true));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM cart_items", Integer.class));
    }

    @Test
    void concurrentSignInsOnlyAddOneCopy() throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            var first = pool.submit(() -> { start.await(); return merge(7, 2, true); });
            var second = pool.submit(() -> { start.await(); return merge(7, 2, true); });
            start.countDown();
            assertEquals(2, first.get(5, TimeUnit.SECONDS).getAddedQuantity()
                    + second.get(5, TimeUnit.SECONDS).getAddedQuantity());
            assertEquals(2, jdbc.queryForObject("SELECT SUM(quantity) FROM cart_items", Integer.class));
        } finally {
            pool.shutdownNow();
        }
    }
}
