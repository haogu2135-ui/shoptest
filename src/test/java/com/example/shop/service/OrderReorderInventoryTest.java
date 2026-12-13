package com.example.shop.service;

import com.example.shop.entity.CartItem;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Product;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.ProductRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class OrderReorderInventoryTest {
    private static final String M = "{\"Size\":\"M\"}";
    private static final String L = "{\"Size\":\"L\"}";
    private static final String PACK = "{\"Size\":\"M\",\"_variantSku\":\"M1\",\"_purchaseMode\":\"bundle\"}";
    private final OrderService orders = new OrderService();
    private final ProductVariantService selections = new ProductVariantService();
    private final CartService cart = mock(CartService.class);
    private final OrderItemRepository items = mock(OrderItemRepository.class);
    private final Product product = new Product();

    @BeforeEach
    void setup() {
        OrderRepository repository = mock(OrderRepository.class);
        ProductRepository products = mock(ProductRepository.class);
        ReflectionTestUtils.setField(orders, "orderRepository", repository);
        ReflectionTestUtils.setField(orders, "orderItemRepository", items);
        ReflectionTestUtils.setField(orders, "productRepository", products);
        ReflectionTestUtils.setField(orders, "cartService", cart);
        ReflectionTestUtils.setField(orders, "productVariantService", selections);
        Order order = new Order();
        order.setId(91L);
        order.setUserId(7L);
        order.setStatus("COMPLETED");
        when(repository.findById(91L)).thenReturn(order);
        product.setId(42L);
        product.setStatus("ACTIVE");
        product.setName("Kit");
        product.setPrice(BigDecimal.TEN);
        product.setStock(10);
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.price", "25",
                "bundle.items", "[{\"name\":\"A\",\"quantity\":2},{\"name\":\"B\"}]"));
        product.setVariantsList(List.of(
                Map.of("sku", "M1", "options", Map.of("Size", "M"), "stock", 8, "price", 10),
                Map.of("sku", "L1", "options", Map.of("Size", "L"), "stock", 8, "price", 12)));
        when(products.findAllById(any())).thenReturn(List.of(product));
        CartItem existing = new CartItem();
        existing.setProductId(42L);
        existing.setQuantity(1);
        existing.setSelectedSpecs(M);
        when(cart.getCartItems(7L)).thenReturn(List.of(existing));
    }

    private OrderItem line(String specs, int quantity) {
        OrderItem line = new OrderItem();
        line.setProductId(42L);
        line.setSelectedSpecs(specs);
        line.setQuantity(quantity);
        return line;
    }

    @Test
    void sharesUnitsBetweenSinglesAndPacksAndHonorsBothStockLimits() {
        when(items.findByOrderId(91L)).thenReturn(List.of(line(PACK, 4), line(M, 3), line(L, 6), line(L, 1)));
        Map<String, Object> preview = orders.previewReorderOrder(91L, 7L);
        assertEquals(3, preview.get("purchasableCount"));
        assertEquals(new BigDecimal("84.00"), preview.get("currentSubtotal"));
        assertEquals("OUT_OF_STOCK", ((Map<?, ?>) ((List<?>) preview.get("unavailableItems")).get(0)).get("reason"));
        verify(cart, never()).addToCart(any(), any(), any(), any());
        Map<String, Object> result = orders.reorderOrder(91L, 7L);
        assertEquals(3, result.get("addedCount"));
        assertEquals(preview.get("adjustedItems"), result.get("adjustedItems"));
        assertEquals(preview.get("unavailableItems"), result.get("unavailableItems"));
        verify(cart).addToCart(7L, 42L, 2, selections.canonicalizeSelection(product, PACK));
        verify(cart).addToCart(7L, 42L, 1, M);
        verify(cart).addToCart(7L, 42L, 2, L);
        assertEquals(10, product.getStock());
        assertEquals(8, product.getVariantsList().get(0).get("stock"));
    }

    @Test
    void malformedHistoricalSelectionDoesNotBlockOtherRowsOrConsumeCapacity() {
        product.setStock(null);
        when(items.findByOrderId(91L)).thenReturn(List.of(line("{", 3), line(M, 8), line(L, 8)));
        Map<String, Object> result = orders.reorderOrder(91L, 7L);
        assertEquals(2, result.get("addedCount"));
        assertEquals("VARIANT_UNAVAILABLE", ((Map<?, ?>) ((List<?>) result.get("unavailableItems")).get(0)).get("reason"));
        verify(cart).addToCart(7L, 42L, 7, M);
        verify(cart).addToCart(7L, 42L, 8, L);
    }

    @Test
    void fullCartStillAllowsMergingAndDoesNotPromiseNewRows() {
        RuntimeConfigService config = mock(RuntimeConfigService.class);
        when(config.getInt(anyString(), anyInt())).thenAnswer(call -> call.getArgument(1));
        when(config.getInt("cart.max-lines-per-user", 200)).thenReturn(1);
        ReflectionTestUtils.setField(orders, "runtimeConfig", config);
        when(items.findByOrderId(91L)).thenReturn(List.of(line(L, 6), line(M, 7)));
        Map<String, Object> preview = orders.previewReorderOrder(91L, 7L);
        assertEquals(1, preview.get("purchasableCount"));
        assertEquals(new BigDecimal("70.00"), preview.get("currentSubtotal"));
        Map<String, Object> result = orders.reorderOrder(91L, 7L);
        assertEquals(preview.get("unavailableItems"), result.get("unavailableItems"));
        verify(cart).addToCart(7L, 42L, 7, M);
        verify(cart, never()).addToCart(7L, 42L, 6, L);
    }
}
