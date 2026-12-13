package com.example.shop.service;

import com.example.shop.dto.GuestCheckoutItemRequest;
import com.example.shop.entity.CartItem;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Product;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.ProductRepository;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.InputStream;
import java.math.BigDecimal;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class OrderBundleRestockIntegrationTest {
    private static final String SELECTION = "{\"Size\":\"M\",\"_purchaseMode\":\"bundle\",\"_bundleItems\":\"A x2, B x1\"}";

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void restocksOnlyOriginalPhysicalUnitsAfterCatalogChange(boolean guest) throws Exception {
        JdbcDataSource db = new JdbcDataSource();
        db.setURL("jdbc:h2:mem:restock;MODE=MySQL;DATABASE_TO_LOWER=TRUE");
        Configuration config = new Configuration(new Environment("test", new JdbcTransactionFactory(), db));
        String resource = "mapper/OrderItemMapper.xml";
        try (InputStream input = Resources.getResourceAsStream(resource)) {
            new XMLMapperBuilder(input, config, resource, config.getSqlFragments()).parse();
        }
        try (SqlSession session = new SqlSessionFactoryBuilder().build(config).openSession();
             Statement stmt = session.getConnection().createStatement()) {
            stmt.execute("CREATE TABLE products (id BIGINT PRIMARY KEY, name VARCHAR, image_url VARCHAR)");
            stmt.execute("CREATE TABLE order_items (id BIGINT PRIMARY KEY AUTO_INCREMENT, order_id BIGINT, product_id BIGINT, "
                    + "quantity INT, stock_units_per_quantity INT, returned_quantity INT, restocked_quantity INT DEFAULT 0, "
                    + "price DECIMAL, product_name_snapshot VARCHAR, image_url_snapshot VARCHAR, selected_specs VARCHAR, created_at TIMESTAMP)");
            OrderItemRepository items = session.getMapper(OrderItemRepository.class);
            ProductRepository products = mock(ProductRepository.class);
            CartItemMapper cart = mock(CartItemMapper.class);
            RuntimeConfigService runtime = mock(RuntimeConfigService.class);
            when(runtime.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
            OrderService orders = new OrderService();
            ReflectionTestUtils.setField(orders, "productRepository", products);
            ReflectionTestUtils.setField(orders, "orderItemRepository", items);
            ReflectionTestUtils.setField(orders, "cartItemMapper", cart);
            ReflectionTestUtils.setField(orders, "runtimeConfig", runtime);
            ReflectionTestUtils.setField(orders, "productVariantService", new ProductVariantService());

            Product product = new Product();
            product.setId(42L);
            product.setName("Kit");
            product.setPrice(BigDecimal.TEN);
            product.setStock(12);
            product.setVariantsList(List.of(Map.of("options", Map.of("Size", "M"), "stock", 9)));
            product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.price", "25",
                    "bundle.items", "[{\"name\":\"A\",\"quantity\":2},{\"name\":\"B\"}]"));
            when(products.findAllByIdForUpdate(List.of(42L))).thenReturn(List.of(product));
            when(products.findByIdForUpdate(42L)).thenReturn(product);
            when(products.decreaseStock(42L, 6)).thenReturn(1);

            Object selection;
            if (guest) {
                GuestCheckoutItemRequest line = new GuestCheckoutItemRequest();
                line.setProductId(42L);
                line.setQuantity(2);
                line.setSelectedSpecs(SELECTION);
                selection = ReflectionTestUtils.invokeMethod(orders, "prepareGuestCheckoutItems", 7L, List.of(line), true);
            } else {
                CartItem line = new CartItem();
                line.setId(1L);
                line.setUserId(7L);
                line.setProductId(42L);
                line.setQuantity(2);
                line.setSelectedSpecs(SELECTION);
                when(cart.findByIds(List.of(1L))).thenReturn(List.of(line));
                when(cart.findByIdsForUpdate(List.of(1L))).thenReturn(List.of(line));
                selection = ReflectionTestUtils.invokeMethod(orders, "prepareCheckoutItems", 7L, List.of(1L), true);
            }
            ReflectionTestUtils.invokeMethod(orders, "insertCheckoutOrderItems", 91L, selection);
            assertStock(product, 6, 3);
            product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.stockUnits", "5"));
            OrderItem stored = items.findByOrderId(91L).get(0);
            assertEquals(3, stored.getStockUnitsPerQuantity());
            OrderRepository orderRows = mock(OrderRepository.class);
            ReflectionTestUtils.setField(orders, "orderRepository", orderRows);
            Order order = new Order();
            order.setId(91L);
            order.setUserId(guest ? null : 7L);
            order.setOrderNo("SO-91");
            order.setStatus("COMPLETED");
            order.setCompletedAt(LocalDateTime.now().minusDays(1));
            order.setTotalAmount(new BigDecimal("43.50"));
            when(runtime.getLong("order.return-window-days", 7)).thenReturn(7L);
            when(orderRows.findById(91L)).thenReturn(order);
            when(orderRows.requestReturnIfCurrent(91L, "COMPLETED", "Damaged kit")).thenReturn(1);
            var selected = List.of(new OrderModule.ReturnItemSelection(stored.getId(), 1));
            var customerPreview = orders.previewReturn(91L, selected);
            assertEquals(new BigDecimal("21.75"), customerPreview.getEstimatedRefundAmount());
            org.junit.jupiter.api.Assertions.assertTrue(orders.requestReturn(91L, order.getUserId(), "Damaged kit", null, selected));
            order.setStatus("RETURN_SHIPPED");
            session.clearCache();
            var adminPreview = orders.previewRequestedReturn(91L);
            assertEquals(customerPreview.getEstimatedRefundAmount(), adminPreview.getEstimatedRefundAmount());
            assertEquals(1, adminPreview.getLineBreakdown().get(0).getRequestedQty());
            assertEquals(2, adminPreview.getLineBreakdown().get(0).getMaxReturnableQty());
            for (int attempt = 0; attempt < 2; attempt++) {
                ReflectionTestUtils.invokeMethod(orders, "restoreStockForRefundOrReturn", items.findByOrderId(91L), false);
                assertStock(product, 9, 6);
            }
            product.setSpecificationsMap(Map.of());
            ReflectionTestUtils.invokeMethod(orders, "restoreUnrestockedStock", items.findByOrderId(91L));
            assertStock(product, 12, 9);
            assertEquals(2, items.findByOrderId(91L).get(0).getRestockedQuantity());

            stored.setOrderId(92L);
            items.insert(stored);
            assertEquals(3, items.findByOrderIds(List.of(92L)).get(0).getStockUnitsPerQuantity());
        }
    }

    private void assertStock(Product product, int stock, int variantStock) {
        assertEquals(stock, product.getStock());
        assertEquals(variantStock, product.getVariantsList().get(0).get("stock"));
    }
}
