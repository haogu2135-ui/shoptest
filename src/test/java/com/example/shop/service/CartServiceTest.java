package com.example.shop.service;

import com.example.shop.entity.CartItem;
import com.example.shop.entity.Product;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.ProductRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CartServiceTest {
    private CartItemMapper cartItemMapper;
    private ProductRepository productRepository;
    private ProductVariantService productVariantService;
    private CartService service;

    @BeforeEach
    void setUp() {
        cartItemMapper = mock(CartItemMapper.class);
        productRepository = mock(ProductRepository.class);
        productVariantService = mock(ProductVariantService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("cart.max-quantity-per-line", 99)).thenReturn(99);
        when(runtimeConfig.getInt("cart.max-lines-per-user", 200)).thenReturn(200);
        service = new CartService(cartItemMapper, productRepository, productVariantService, runtimeConfig);
    }

    @Test
    void calculateTotalAmountKeepsMonetaryScale() {
        when(cartItemMapper.findByUserIdLimited(7L, 200)).thenReturn(List.of(
                cartItem("33.33", 1),
                cartItem("33.33", 1),
                cartItem("33.33", 1)));

        assertEquals(new BigDecimal("99.99"), service.calculateTotalAmount(7L));
        assertEquals(new BigDecimal("99.99"), service.calculateTotal(7L));
    }

    @Test
    void calculateTotalAmountRoundsHalfUpToCents() {
        when(cartItemMapper.findByUserIdLimited(9L, 200)).thenReturn(List.of(cartItem("10.005", 1)));

        assertEquals(new BigDecimal("10.01"), service.calculateTotalAmount(9L));
    }

    @Test
    void calculateTotalAmountRoundsEachLineBeforeSumming() {
        when(cartItemMapper.findByUserIdLimited(9L, 200)).thenReturn(List.of(
                cartItem("10.005", 1),
                cartItem("10.005", 1)));

        assertEquals(new BigDecimal("20.02"), service.calculateTotalAmount(9L));
    }

    @Test
    void removeFromCartDeletesByCartItemIdOnly() {
        service.removeFromCart(123L);

        verify(cartItemMapper).deleteById(123L);
    }

    @Test
    void reportsWhenCartItemIsDeletedBetweenSnapshotAndLockedUpdate() {
        CartItem snapshot = cartItem("10.00", 1);
        snapshot.setProductId(9L);
        Product product = new Product();
        product.setId(9L);
        product.setStatus("ACTIVE");
        when(cartItemMapper.findById(41L)).thenReturn(snapshot);
        when(productRepository.findById(9L)).thenReturn(java.util.Optional.of(product));
        when(cartItemMapper.findByIdForUpdate(41L)).thenReturn(null);

        assertFalse(service.updateQuantity(41L, 2));
        verify(productRepository, never()).findByIdForUpdate(org.mockito.ArgumentMatchers.any());
        verify(cartItemMapper, never()).update(org.mockito.ArgumentMatchers.any(CartItem.class));
    }

    @Test
    void cartItemMapperHasNoLegacyVariantDeletePath() throws Exception {
        String mapperXml = Files.readString(Path.of("src/main/resources/mapper/CartItemMapper.xml"));
        String mapperInterface = Files.readString(Path.of("src/main/java/com/example/shop/repository/CartItemMapper.java"));

        assertFalse(mapperXml.contains("variant_id"));
        assertFalse(mapperXml.contains("variantId"));
        assertFalse(mapperInterface.contains("variantId"));
    }

    @Test
    void addToCartReadsProductWithoutRowLockAndSerializesCartLineUpdates() throws Exception {
        String cartService = Files.readString(Path.of("src/main/java/com/example/shop/service/CartService.java"));
        String mapperXml = Files.readString(Path.of("src/main/resources/mapper/CartItemMapper.xml"));

        assertTrue(cartService.contains("@Transactional(rollbackFor = Exception.class)\n"
                + "    public void addToCart(Long userId, Long productId, Integer quantity, String selectedSpecs)"));
        assertTrue(cartService.contains("Product product = requirePurchasableProduct(productId, normalizedQuantity);"));
        assertTrue(cartService.contains("productRepository.findById(productId).orElse(null);"));
        assertFalse(cartService.contains("productRepository.findByIdForUpdate"));
        assertTrue(cartService.contains("cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate"));
        assertTrue(cartService.contains("productVariantService.validateSelection(product, normalizedSpecs);"));
        assertTrue(cartService.contains("Integer availableStock = productVariantService.resolveStock(product, normalizedSpecs);"));
        assertTrue(cartService.contains("if (availableStock == null || availableStock < requestedQuantity)"));
        assertTrue(mapperXml.contains("<select id=\"findByUserIdAndProductIdAndSelectedSpecsForUpdate\""));
        assertTrue(mapperXml.contains("LIMIT 1\n        FOR UPDATE"));
    }

    @Test
    void cartSnapshotRefreshBatchLoadsProducts() throws Exception {
        String cartService = Files.readString(Path.of("src/main/java/com/example/shop/service/CartService.java"));

        assertFalse(cartService.contains("convertSimpleVoToCartVo"));
        assertFalse(cartService.contains("getProductById("));
        assertTrue(cartService.contains("private void refreshCartItemSnapshots(List<CartItem> items)"));
        assertTrue(cartService.contains("Set<Long> productIds = new LinkedHashSet<>(items.size());"));
        assertTrue(cartService.contains("productIds.add(productId);"));
        assertTrue(cartService.contains("productRepository.findAllById(productIds)"));
        assertTrue(cartService.contains("productById.put(product.getId(), product);"));
        assertTrue(cartService.contains("refreshCartItemSnapshot(item, productById.get(item.getProductId()));"));
    }

    @Test
    void getCartItemsUsesConfiguredBoundedMapperQuery() throws Exception {
        String cartService = Files.readString(Path.of("src/main/java/com/example/shop/service/CartService.java"));
        String mapperInterface = Files.readString(Path.of("src/main/java/com/example/shop/repository/CartItemMapper.java"));
        String mapperXml = Files.readString(Path.of("src/main/resources/mapper/CartItemMapper.xml"));

        assertTrue(cartService.contains("cartItemMapper.findByUserIdLimited(userId, maxLinesPerUser())"));
        assertTrue(mapperInterface.contains("findByUserIdLimited(@Param(\"userId\") Long userId, @Param(\"limit\") int limit)"));
        assertFalse(mapperInterface.contains("findByUserId(Long userId)"));
        assertTrue(mapperXml.contains("<select id=\"findByUserIdLimited\""));
        assertFalse(mapperXml.contains("<select id=\"findByUserId\""));
        assertTrue(mapperXml.contains("ORDER BY ci.id ASC\n        LIMIT #{limit}"));
    }

    @Test
    void getCartItemsSnapshotsSelectedVariantImageUrlWithProductFallback() {
        CartItem variantItem = cartItem("25.00", 1);
        variantItem.setId(1L);
        variantItem.setProductId(10L);
        variantItem.setSelectedSpecs("{\"Color\":\"Red\"}");

        CartItem blankVariantImageItem = cartItem("25.00", 1);
        blankVariantImageItem.setId(2L);
        blankVariantImageItem.setProductId(10L);
        blankVariantImageItem.setSelectedSpecs("{\"Color\":\"Blue\"}");

        Product product = new Product();
        product.setId(10L);
        product.setName("Harness");
        product.setStatus("ACTIVE");
        product.setImageUrl("https://cdn.example.com/parent.jpg");
        product.setPrice(new BigDecimal("25.00"));
        product.setStock(10);

        when(cartItemMapper.findByUserIdLimited(7L, 200)).thenReturn(List.of(variantItem, blankVariantImageItem));
        when(productRepository.findAllById(org.mockito.ArgumentMatchers.anyIterable())).thenReturn(List.of(product));
        when(productVariantService.findSelectedVariant(product, "{\"Color\":\"Red\"}"))
                .thenReturn(java.util.Optional.of(java.util.Map.of("imageUrl", "  https://cdn.example.com/red.jpg  ")));
        when(productVariantService.findSelectedVariant(product, "{\"Color\":\"Blue\"}"))
                .thenReturn(java.util.Optional.of(java.util.Map.of("imageUrl", "   ")));
        when(productVariantService.resolvePrice(org.mockito.ArgumentMatchers.eq(product), org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(new BigDecimal("25.00"));
        when(productVariantService.resolveStock(org.mockito.ArgumentMatchers.eq(product), org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(5);

        List<CartItem> items = service.getCartItems(7L);

        assertEquals("https://cdn.example.com/red.jpg", items.get(0).getImageUrl());
        assertEquals("https://cdn.example.com/parent.jpg", items.get(1).getImageUrl());
    }

    @Test
    void addToCartRecoversFromConcurrentDuplicateKeyInsert() {
        Product product = new Product();
        product.setId(10L);
        product.setName("Harness");
        product.setStatus("ACTIVE");
        product.setPrice(new BigDecimal("25.00"));
        product.setStock(10);

        CartItem racedExisting = cartItem("25.00", 2);
        racedExisting.setId(99L);
        racedExisting.setUserId(7L);
        racedExisting.setProductId(10L);
        racedExisting.setSelectedSpecs("{\"Color\":\"Red\"}");

        when(productRepository.findById(10L)).thenReturn(java.util.Optional.of(product));
        when(productVariantService.normalizeSpecs("{\"Color\":\"Red\"}")).thenReturn("{\"Color\":\"Red\"}");
        when(productVariantService.resolvePrice(product, "{\"Color\":\"Red\"}")).thenReturn(new BigDecimal("25.00"));
        when(productVariantService.resolveStock(product, "{\"Color\":\"Red\"}")).thenReturn(10);
        when(cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(7L, 10L, "{\"Color\":\"Red\"}"))
                .thenReturn(null, racedExisting);
        when(cartItemMapper.countByUserId(7L)).thenReturn(0);
        org.mockito.Mockito.doThrow(new org.springframework.dao.DuplicateKeyException("uk_cart_user_product_specs"))
                .when(cartItemMapper).insert(org.mockito.ArgumentMatchers.any(CartItem.class));

        service.addToCart(7L, 10L, 2, "{\"Color\":\"Red\"}");

        assertEquals(4, racedExisting.getQuantity());
        verify(productRepository, never()).findByIdForUpdate(org.mockito.ArgumentMatchers.any());
        org.mockito.Mockito.verify(cartItemMapper).update(racedExisting);
    }

    @Test
    void mergeGuestCartMergesValidItemsAndReportsPartialFailures() {
        Product activeProduct = new Product();
        activeProduct.setId(10L);
        activeProduct.setName("Harness");
        activeProduct.setStatus("ACTIVE");
        activeProduct.setPrice(new BigDecimal("25.00"));
        activeProduct.setStock(5);
        activeProduct.setVariants("[{\"sku\":\"HAR-RED\",\"options\":{\"Color\":\"Red\"},\"price\":25.00,\"stock\":5}]");

        Product lowStockProduct = new Product();
        lowStockProduct.setId(11L);
        lowStockProduct.setName("Limited Bowl");
        lowStockProduct.setStatus("ACTIVE");
        lowStockProduct.setPrice(new BigDecimal("15.00"));
        lowStockProduct.setStock(1);

        when(productRepository.findAllById(org.mockito.ArgumentMatchers.anyIterable()))
                .thenReturn(List.of(activeProduct, lowStockProduct));
        when(productVariantService.normalizeSpecs("{\"Color\":\"Red\",\"_variantSku\":\"HAR-RED\"}"))
                .thenReturn("{\"Color\":\"Red\",\"_variantSku\":\"HAR-RED\"}");
        when(productVariantService.resolvePrice(activeProduct, "{\"Color\":\"Red\",\"_variantSku\":\"HAR-RED\"}"))
                .thenReturn(new BigDecimal("25.00"));
        when(productVariantService.resolveStock(activeProduct, "{\"Color\":\"Red\",\"_variantSku\":\"HAR-RED\"}"))
                .thenReturn(5);
        when(productVariantService.resolvePrice(lowStockProduct, null)).thenReturn(new BigDecimal("15.00"));
        when(productVariantService.resolveStock(lowStockProduct, null)).thenReturn(1);
        when(cartItemMapper.countByUserId(7L)).thenReturn(0);

        CartService.MergeItem validBySku = new CartService.MergeItem();
        validBySku.setProductId(10L);
        validBySku.setQuantity(2);
        validBySku.setSku("HAR-RED");

        CartService.MergeItem outOfStock = new CartService.MergeItem();
        outOfStock.setProductId(11L);
        outOfStock.setQuantity(3);

        CartService.MergeItem missing = new CartService.MergeItem();
        missing.setProductId(999L);
        missing.setQuantity(1);

        CartService.CartMergeResult result = service.mergeGuestCart(7L, List.of(validBySku, outOfStock, missing));

        assertEquals(3, result.getRequested());
        assertEquals(1, result.getMerged());
        assertEquals(2, result.getFailed());
        assertEquals(2, result.getFailures().size());
        assertEquals(1, result.getFailures().get(0).getIndex());
        assertTrue(result.getFailures().get(0).getError().contains("Insufficient stock"));
        assertEquals(2, result.getFailures().get(1).getIndex());
        assertEquals("Product not found", result.getFailures().get(1).getError());
        verify(productRepository, org.mockito.Mockito.times(1)).findAllById(org.mockito.ArgumentMatchers.anyIterable());
        verify(productRepository, never()).findById(any());
        verify(cartItemMapper).insert(any(CartItem.class));
    }

    @Test
    void mergeGuestCartRejectsMoreThanFiftyItems() {
        List<CartService.MergeItem> oversized = new java.util.ArrayList<>();
        for (int i = 0; i < 51; i++) {
            CartService.MergeItem item = new CartService.MergeItem();
            item.setProductId((long) (i + 1));
            item.setQuantity(1);
            oversized.add(item);
        }

        assertThrows(IllegalArgumentException.class, () -> service.mergeGuestCart(7L, oversized));
        verify(cartItemMapper, never()).insert(any(CartItem.class));
    }

    @Test
    void updateSelectedSpecsUpdatesInPlaceWhenNoMatchingTargetLineExists() {
        CartItem source = cartItem("25.00", 2);
        source.setId(12L);
        source.setUserId(7L);
        source.setProductId(10L);
        source.setSelectedSpecs("{\"Color\":\"Red\"}");

        Product product = new Product();
        product.setId(10L);
        product.setName("Harness");
        product.setStatus("ACTIVE");
        product.setPrice(new BigDecimal("25.00"));
        product.setStock(5);

        when(cartItemMapper.findByIdForUpdate(12L)).thenReturn(source);
        when(productRepository.findById(10L)).thenReturn(java.util.Optional.of(product));
        when(productVariantService.normalizeSpecs("{\"Color\":\"Blue\"}")).thenReturn("{\"Color\":\"Blue\"}");
        when(productVariantService.resolvePrice(product, "{\"Color\":\"Blue\"}")).thenReturn(new BigDecimal("29.00"));
        when(productVariantService.resolveStock(product, "{\"Color\":\"Blue\"}")).thenReturn(4);
        when(cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(7L, 10L, "{\"Color\":\"Blue\"}"))
                .thenReturn(null);

        com.example.shop.module.cart.CartSpecsUpdateResult result =
                service.updateSelectedSpecs(7L, 12L, "{\"Color\":\"Blue\"}", null);

        assertEquals(12L, result.getItemId());
        assertFalse(result.isMerged());
        assertEquals("{\"Color\":\"Blue\"}", source.getSelectedSpecs());
        assertEquals(new BigDecimal("29.00"), source.getPrice());
        verify(cartItemMapper).updateSelection(source);
        verify(cartItemMapper, never()).deleteById(any());
    }

    @Test
    void updateSelectedSpecsMergesIntoExistingMatchingLineAtomically() {
        CartItem source = cartItem("25.00", 2);
        source.setId(12L);
        source.setUserId(7L);
        source.setProductId(10L);
        source.setSelectedSpecs("{\"Color\":\"Red\"}");

        CartItem target = cartItem("29.00", 3);
        target.setId(15L);
        target.setUserId(7L);
        target.setProductId(10L);
        target.setSelectedSpecs("{\"Color\":\"Blue\"}");

        Product product = new Product();
        product.setId(10L);
        product.setName("Harness");
        product.setStatus("ACTIVE");
        product.setPrice(new BigDecimal("25.00"));
        product.setStock(6);

        when(cartItemMapper.findByIdForUpdate(12L)).thenReturn(source);
        when(productRepository.findById(10L)).thenReturn(java.util.Optional.of(product));
        when(productVariantService.normalizeSpecs("{\"Color\":\"Blue\"}")).thenReturn("{\"Color\":\"Blue\"}");
        when(productVariantService.resolvePrice(product, "{\"Color\":\"Blue\"}")).thenReturn(new BigDecimal("29.00"));
        when(productVariantService.resolveStock(product, "{\"Color\":\"Blue\"}")).thenReturn(6);
        when(cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(7L, 10L, "{\"Color\":\"Blue\"}"))
                .thenReturn(target);

        com.example.shop.module.cart.CartSpecsUpdateResult result =
                service.updateSelectedSpecs(7L, 12L, "{\"Color\":\"Blue\"}", null);

        assertEquals(15L, result.getItemId());
        assertTrue(result.isMerged());
        assertEquals(5, target.getQuantity());
        assertEquals(new BigDecimal("29.00"), target.getPrice());
        verify(cartItemMapper).update(target);
        verify(cartItemMapper).deleteById(12L);
        verify(cartItemMapper, never()).updateSelection(any());
    }

    @Test
    void updateSelectedSpecsRejectsMergeWhenCombinedQuantityExceedsStock() {
        CartItem source = cartItem("25.00", 2);
        source.setId(12L);
        source.setUserId(7L);
        source.setProductId(10L);
        source.setSelectedSpecs("{\"Color\":\"Red\"}");

        CartItem target = cartItem("29.00", 3);
        target.setId(15L);
        target.setUserId(7L);
        target.setProductId(10L);
        target.setSelectedSpecs("{\"Color\":\"Blue\"}");

        Product product = new Product();
        product.setId(10L);
        product.setName("Harness");
        product.setStatus("ACTIVE");

        when(cartItemMapper.findByIdForUpdate(12L)).thenReturn(source);
        when(productRepository.findById(10L)).thenReturn(java.util.Optional.of(product));
        when(productVariantService.normalizeSpecs("{\"Color\":\"Blue\"}")).thenReturn("{\"Color\":\"Blue\"}");
        when(productVariantService.resolvePrice(product, "{\"Color\":\"Blue\"}")).thenReturn(new BigDecimal("29.00"));
        when(productVariantService.resolveStock(product, "{\"Color\":\"Blue\"}")).thenReturn(4);
        when(cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(7L, 10L, "{\"Color\":\"Blue\"}"))
                .thenReturn(target);

        assertThrows(IllegalStateException.class,
                () -> service.updateSelectedSpecs(7L, 12L, "{\"Color\":\"Blue\"}", null));
        verify(cartItemMapper, never()).update(any());
        verify(cartItemMapper, never()).deleteById(any());
    }

    @Test
    void updateSelectedSpecsRecoversFromConcurrentDuplicateKeyByMerging() {
        CartItem source = cartItem("25.00", 2);
        source.setId(12L);
        source.setUserId(7L);
        source.setProductId(10L);
        source.setSelectedSpecs("{\"Color\":\"Red\"}");

        CartItem racedTarget = cartItem("29.00", 1);
        racedTarget.setId(18L);
        racedTarget.setUserId(7L);
        racedTarget.setProductId(10L);
        racedTarget.setSelectedSpecs("{\"Color\":\"Blue\"}");

        Product product = new Product();
        product.setId(10L);
        product.setName("Harness");
        product.setStatus("ACTIVE");

        when(cartItemMapper.findByIdForUpdate(12L)).thenReturn(source);
        when(productRepository.findById(10L)).thenReturn(java.util.Optional.of(product));
        when(productVariantService.normalizeSpecs("{\"Color\":\"Blue\"}")).thenReturn("{\"Color\":\"Blue\"}");
        when(productVariantService.resolvePrice(product, "{\"Color\":\"Blue\"}")).thenReturn(new BigDecimal("29.00"));
        when(productVariantService.resolveStock(product, "{\"Color\":\"Blue\"}")).thenReturn(5);
        when(cartItemMapper.findByUserIdAndProductIdAndSelectedSpecsForUpdate(7L, 10L, "{\"Color\":\"Blue\"}"))
                .thenReturn(null, racedTarget);
        org.mockito.Mockito.doThrow(new org.springframework.dao.DuplicateKeyException("uk_cart_user_product_specs"))
                .when(cartItemMapper).updateSelection(source);

        com.example.shop.module.cart.CartSpecsUpdateResult result =
                service.updateSelectedSpecs(7L, 12L, "{\"Color\":\"Blue\"}", null);

        assertEquals(18L, result.getItemId());
        assertTrue(result.isMerged());
        assertEquals(3, racedTarget.getQuantity());
        verify(cartItemMapper).update(racedTarget);
        verify(cartItemMapper).deleteById(12L);
    }

    private CartItem cartItem(String price, Integer quantity) {
        CartItem item = new CartItem();
        item.setPrice(new BigDecimal(price));
        item.setQuantity(quantity);
        return item;
    }
}
