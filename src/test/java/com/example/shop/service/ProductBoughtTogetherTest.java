package com.example.shop.service;

import com.example.shop.controller.ProductController;
import com.example.shop.dto.BoughtTogetherProductResponse;
import com.example.shop.dto.BoughtTogetherResponse;
import com.example.shop.entity.Product;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.service.impl.ProductServiceImpl;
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
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.InputStream;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ProductBoughtTogetherTest {
    private ProductRepository productRepository;
    private OrderItemRepository orderItemRepository;
    private RuntimeConfigService runtimeConfig;
    private ProductServiceImpl productService;

    @BeforeEach
    void setUp() {
        productRepository = mock(ProductRepository.class);
        orderItemRepository = mock(OrderItemRepository.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getLong("product.search-cache-ttl-ms", 30000)).thenReturn(30_000L);
        when(runtimeConfig.getInt("product.search-cache-max-entries", 80)).thenReturn(80);

        productService = new ProductServiceImpl();
        ReflectionTestUtils.setField(productService, "productRepository", productRepository);
        ReflectionTestUtils.setField(productService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(productService, "runtimeConfig", runtimeConfig);
    }

    @Test
    void coPurchaseQueryCountsDistinctPaidOrdersAndExcludesSelfAndCancelled() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:fbtOrderItems;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE");
        dataSource.setUser("sa");

        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("DROP TABLE IF EXISTS order_items");
            statement.execute("DROP TABLE IF EXISTS orders");
            statement.execute("DROP TABLE IF EXISTS products");
            statement.execute("CREATE TABLE products (id BIGINT PRIMARY KEY, name VARCHAR(200), image_url VARCHAR(500))");
            statement.execute("CREATE TABLE orders (id BIGINT PRIMARY KEY, status VARCHAR(30))");
            statement.execute("CREATE TABLE order_items ("
                    + "id BIGINT PRIMARY KEY, order_id BIGINT, product_id BIGINT, quantity INT, "
                    + "returned_quantity INT DEFAULT 0, price DECIMAL(10,2), created_at TIMESTAMP, "
                    + "product_name_snapshot VARCHAR(200), image_url_snapshot VARCHAR(500), selected_specs TEXT)");

            statement.execute("INSERT INTO orders (id, status) VALUES "
                    + "(1, 'COMPLETED'), (2, 'SHIPPED'), (3, 'PENDING_SHIPMENT'), "
                    + "(4, 'CANCELLED'), (5, 'REFUNDED'), (6, 'PENDING_PAYMENT')");
            // Order 1 has anchor 10 (twice for different variants) + 20 + 30
            // Order 2 has anchor 10 + 20
            // Order 3 has anchor 10 + 20 + 40
            // Order 4 (CANCELLED) has anchor 10 + 30 + 50 -> excluded
            // Order 5 (REFUNDED) has anchor 10 + 50 -> excluded
            // Order 6 (PENDING_PAYMENT) has anchor 10 + 50 -> excluded
            statement.execute("INSERT INTO order_items (id, order_id, product_id, quantity, price) VALUES "
                    + "(1, 1, 10, 1, 100.00), (2, 1, 10, 1, 100.00), (3, 1, 20, 1, 50.00), (4, 1, 30, 1, 60.00), "
                    + "(5, 2, 10, 1, 100.00), (6, 2, 20, 2, 50.00), "
                    + "(7, 3, 10, 1, 100.00), (8, 3, 20, 1, 50.00), (9, 3, 40, 1, 70.00), "
                    + "(10, 4, 10, 1, 100.00), (11, 4, 30, 1, 60.00), (12, 4, 50, 1, 80.00), "
                    + "(13, 5, 10, 1, 100.00), (14, 5, 50, 1, 80.00), "
                    + "(15, 6, 10, 1, 100.00), (16, 6, 50, 1, 80.00)");
        }

        Environment environment = new Environment("test", new JdbcTransactionFactory(), dataSource);
        Configuration configuration = new Configuration(environment);
        String mapperResource = "mapper/OrderItemMapper.xml";
        try (InputStream input = Resources.getResourceAsStream(mapperResource)) {
            new XMLMapperBuilder(input, configuration, mapperResource, configuration.getSqlFragments()).parse();
        }
        SqlSessionFactory sqlSessionFactory = new SqlSessionFactoryBuilder().build(configuration);

        try (SqlSession session = sqlSessionFactory.openSession(true)) {
            OrderItemRepository mapper = session.getMapper(OrderItemRepository.class);
            List<Map<String, Object>> rows = mapper.findCoPurchasedProducts(
                    10L, List.of("PENDING_SHIPMENT", "SHIPPED", "COMPLETED"), 5);

            assertEquals(3, rows.size());
            assertEquals(20L, ((Number) rows.get(0).get("productid")).longValue());
            assertEquals(3L, ((Number) rows.get(0).get("copurchasecount")).longValue());
            assertEquals(30L, ((Number) rows.get(1).get("productid")).longValue());
            assertEquals(1L, ((Number) rows.get(1).get("copurchasecount")).longValue());
            assertEquals(40L, ((Number) rows.get(2).get("productid")).longValue());
            assertEquals(1L, ((Number) rows.get(2).get("copurchasecount")).longValue());
        }
    }

    @Test
    void findFrequentlyBoughtTogetherCombinesCoPurchaseAndCategoryFallbackAndCachesWithInvalidation() {
        Product anchor = buildProduct(10L, "Anchor Kibble", 5L, 20, "ACTIVE");
        Product coTop = buildProduct(20L, "Dental Chews", 6L, 12, "ACTIVE");
        Product coOutOfStock = buildProduct(21L, "Sold Out Bowl", 6L, 0, "ACTIVE");
        Product coSecond = buildProduct(22L, "Salmon Oil", 6L, 8, "ACTIVE");
        Product fallback1 = buildProduct(30L, "Puppy Kibble", 5L, 15, "ACTIVE");
        Product fallback2 = buildProduct(31L, "Senior Kibble", 5L, 9, "ACTIVE");

        when(productRepository.findById(10L)).thenReturn(Optional.of(anchor));
        when(orderItemRepository.findCoPurchasedProducts(eq(10L), anyList(), anyInt())).thenReturn(List.of(
                Map.of("productId", 20L, "coPurchaseCount", 9L),
                Map.of("productId", 21L, "coPurchaseCount", 5L),
                Map.of("productId", 22L, "coPurchaseCount", 3L)
        ));
        when(productRepository.findAllById(any())).thenReturn(List.of(coSecond, coOutOfStock, coTop));
        when(productRepository.findActiveByCategoryId(eq(5L), any(PageRequest.class)))
                .thenReturn(List.of(anchor, coTop, fallback1, fallback2));

        List<BoughtTogetherProductResponse> first = productService.findFrequentlyBoughtTogether(10L, 4);

        assertEquals(4, first.size());
        assertEquals(20L, first.get(0).getId());
        assertEquals(9L, first.get(0).getCoPurchaseCount());
        assertEquals("CO_PURCHASE", first.get(0).getSource());

        assertEquals(22L, first.get(1).getId());
        assertEquals(3L, first.get(1).getCoPurchaseCount());
        assertEquals("CO_PURCHASE", first.get(1).getSource());

        assertEquals(30L, first.get(2).getId());
        assertEquals(0L, first.get(2).getCoPurchaseCount());
        assertEquals("CATEGORY_FALLBACK", first.get(2).getSource());

        assertEquals(31L, first.get(3).getId());
        assertEquals(0L, first.get(3).getCoPurchaseCount());
        assertEquals("CATEGORY_FALLBACK", first.get(3).getSource());

        // Second call serves from bounded cache (fbt:10:4)
        List<BoughtTogetherProductResponse> second = productService.findFrequentlyBoughtTogether(10L, 4);
        assertEquals(4, second.size());
        verify(orderItemRepository, times(1)).findCoPurchasedProducts(eq(10L), anyList(), anyInt());

        // Evicting any product in the result or the anchor invalidates the fbt cache entry
        productService.evictProductCache(20L);
        productService.findFrequentlyBoughtTogether(10L, 4);
        verify(orderItemRepository, times(2)).findCoPurchasedProducts(eq(10L), anyList(), anyInt());
    }

    @Test
    void findFrequentlyBoughtTogetherClampsLimitAndHandlesMissingProduct() {
        when(productRepository.findById(999L)).thenReturn(Optional.empty());
        assertTrue(productService.findFrequentlyBoughtTogether(999L, 4).isEmpty());
        assertTrue(productService.findFrequentlyBoughtTogether(null, 4).isEmpty());

        Product anchor = buildProduct(10L, "Anchor", 5L, 10, "ACTIVE");
        when(productRepository.findById(10L)).thenReturn(Optional.of(anchor));
        when(orderItemRepository.findCoPurchasedProducts(eq(10L), anyList(), anyInt())).thenReturn(List.of());
        when(productRepository.findActiveByCategoryId(eq(5L), any(PageRequest.class))).thenReturn(List.of(
                buildProduct(11L, "P1", 5L, 5, "ACTIVE"),
                buildProduct(12L, "P2", 5L, 5, "ACTIVE"),
                buildProduct(13L, "P3", 5L, 5, "ACTIVE"),
                buildProduct(14L, "P4", 5L, 5, "ACTIVE"),
                buildProduct(15L, "P5", 5L, 5, "ACTIVE"),
                buildProduct(16L, "P6", 5L, 5, "ACTIVE"),
                buildProduct(17L, "P7", 5L, 5, "ACTIVE"),
                buildProduct(18L, "P8", 5L, 5, "ACTIVE"),
                buildProduct(19L, "P9", 5L, 5, "ACTIVE")
        ));

        // limit <= 0 defaults to 4
        assertEquals(4, productService.findFrequentlyBoughtTogether(10L, 0).size());
        // limit > 8 clamps to 8
        assertEquals(8, productService.findFrequentlyBoughtTogether(10L, 99).size());
    }

    @Test
    void productControllerBoughtTogetherWrapsItemsWithProductId() {
        ProductService mockService = mock(ProductService.class);
        ProductController controller = new ProductController();
        ReflectionTestUtils.setField(controller, "productService", mockService);

        BoughtTogetherProductResponse item = BoughtTogetherProductResponse.from(
                buildProduct(20L, "Chews", 6L, 10, "ACTIVE"), 7L, "CO_PURCHASE");
        when(mockService.findFrequentlyBoughtTogether(10L, 4)).thenReturn(List.of(item));

        ResponseEntity<BoughtTogetherResponse> response = controller.getBoughtTogether(10L, 4);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        BoughtTogetherResponse body = response.getBody();
        assertNotNull(body);
        assertEquals(10L, body.getProductId());
        assertEquals(1, body.getItems().size());
        assertEquals(20L, body.getItems().get(0).getId());
        assertEquals(7L, body.getItems().get(0).getCoPurchaseCount());
        assertEquals("CO_PURCHASE", body.getItems().get(0).getSource());
    }

    private Product buildProduct(Long id, String name, Long categoryId, int stock, String status) {
        Product product = new Product();
        product.setId(id);
        product.setName(name);
        product.setCategoryId(categoryId);
        product.setPrice(new BigDecimal("199.00"));
        product.setStock(stock);
        product.setStatus(status);
        return product;
    }
}
