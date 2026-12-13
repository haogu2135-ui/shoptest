package com.example.shop.service;

import com.example.shop.entity.Product;
import com.example.shop.repository.ProductRepository;
import com.example.shop.service.impl.ProductServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ProductSaveServiceTest {
    private ProductRepository productRepository;
    private ProductServiceImpl service;

    @BeforeEach
    void setUp() {
        productRepository = mock(ProductRepository.class);
        service = new ProductServiceImpl();
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        when(productRepository.save(any(Product.class))).thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    void saveNormalizesDirectProductBeforePersisting() {
        Product product = validProduct();
        product.setName("  Everyday\tBowl  ");
        product.setDescription("  Food\nsafe\u0000 ceramic  ");
        product.setBrand("  ShopMX  ");
        product.setStatus("active");

        service.save(product);

        ArgumentCaptor<Product> captor = ArgumentCaptor.forClass(Product.class);
        verify(productRepository).save(captor.capture());
        assertEquals("Everyday Bowl", captor.getValue().getName());
        assertEquals("Food safe ceramic", captor.getValue().getDescription());
        assertEquals("ShopMX", captor.getValue().getBrand());
        assertEquals("ACTIVE", captor.getValue().getStatus());
    }

    @Test
    void saveRejectsInvalidBundleSettingsBeforeWriting() {
        Product product = validProduct();
        for (String items : List.of("", "[]", "[", "{}", "[{}]", "[null]", "[{\"name\":\" \"}]",
                "[{\"name\":\"A\"}] trailing", "[{\"name\":\"A\",\"quantity\":0}]", "[{\"name\":\"A\",\"quantity\":1.5}]")) {
            product.setSpecificationsMap(java.util.Map.of("bundle.enabled", "true", "bundle.price", "10", "bundle.items", items));
            assertThrows(IllegalArgumentException.class, () -> service.save(product), items);
        }
        for (String price : List.of("0", "-1", "0.001", "100000000", "NaN")) {
            product.setSpecificationsMap(java.util.Map.of("bundle.enabled", "true", "bundle.price", price, "bundle.items", "A+B"));
            assertThrows(IllegalArgumentException.class, () -> service.save(product), price);
        }
        for (String units : List.of("0", "-1", "2.5", "2147483648")) {
            product.setSpecificationsMap(java.util.Map.of("bundle.enabled", "true", "bundle.price", "10",
                    "bundle.items", "A+B", "bundle.stockUnits", units));
            assertThrows(IllegalArgumentException.class, () -> service.save(product), units);
        }
        verify(productRepository, never()).save(any());
    }

    @Test
    void acceptsLegacyTextAndStructuredBundlesWithOptionalQuantities() {
        Product product = validProduct();
        product.setSpecificationsMap(java.util.Map.of("bundle.enabled", "true", "bundle.price", "10.50", "bundle.items", "A+B"));
        assertEquals(1, service.save(product).getBundleMap().get("stockUnits"));
        product.setSpecificationsMap(java.util.Map.of("bundle.enabled", "true", "bundle.price", "10.50",
                "bundle.items", "[{\"name\":\"A\"},{\"name\":\"B\",\"quantity\":99}]"));
        assertEquals(100, service.save(product).getBundleMap().get("stockUnits"));
    }

    @Test
    void disablingTheLastBundleClearsSpecsOnlyOnExplicitUpdate() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        Product existing = validProduct();
        existing.setSpecifications("{\"bundle.enabled\":\"true\",\"bundle.price\":\"30\",\"bundle.items\":\"Pack\"}");
        service.mergeProduct(existing, mapper.readValue("{}", Product.class));
        assertTrue(existing.getBundleMap() != null);
        assertThrows(com.fasterxml.jackson.core.JsonProcessingException.class,
                () -> mapper.readValue("{\"specifications\":\"invalid\"}", Product.class));
        service.mergeProduct(existing, mapper.readValue("{\"specifications\":null}", Product.class));
        assertTrue(existing.getSpecificationsMap().isEmpty());
    }

    @Test
    void mergeProductAppliesSharedUpdateFieldsAndNormalizesStatus() {
        Product existing = validProduct();
        existing.setName("Original Bowl");
        existing.setDescription("Original");
        existing.setStatus("INACTIVE");
        existing.setStock(4);
        existing.setBestSellerRank(12);
        Product update = new Product();
        update.setName("Updated Bowl");
        update.setDescription("Updated");
        update.setStatus(" active ");
        update.setBestSellerRank(2);

        Product merged = service.mergeProduct(existing, update);

        assertEquals(existing, merged);
        assertEquals("Updated Bowl", merged.getName());
        assertEquals("Updated", merged.getDescription());
        assertEquals("ACTIVE", merged.getStatus());
        assertEquals(4, merged.getStock());
        assertEquals(2, merged.getBestSellerRank());
    }

    @Test
    void mergeProductRejectsInvalidStatusBeforePersisting() {
        Product existing = validProduct();
        Product update = new Product();
        update.setStatus("ARCHIVED");

        assertThrows(IllegalArgumentException.class, () -> service.mergeProduct(existing, update));

        verify(productRepository, never()).save(any());
    }

    @Test
    void saveRejectsNegativeStockBeforePersisting() {
        Product product = validProduct();
        product.setStock(-1);

        assertThrows(IllegalArgumentException.class, () -> service.save(product));

        verify(productRepository, never()).save(any());
    }

    @Test
    void saveRejectsInvalidMoneyBeforePersisting() {
        Product product = validProduct();
        product.setPrice(new BigDecimal("19.999"));

        assertThrows(IllegalArgumentException.class, () -> service.save(product));

        verify(productRepository, never()).save(any());
    }

    @Test
    void saveRejectsUnsafeImageUrlBeforePersisting() {
        Product product = validProduct();
        product.setImageUrl("http://127.0.0.1/image.jpg");

        assertThrows(IllegalArgumentException.class, () -> service.save(product));

        verify(productRepository, never()).save(any());
    }

    @Test
    void saveRejectsImageUrlsPastBackendEntityLimitBeforePersisting() {
        Product product = validProduct();
        product.setImageUrl(imageUrlWithLength(2001));

        assertThrows(IllegalArgumentException.class, () -> service.save(product));

        verify(productRepository, never()).save(any());
    }

    @Test
    void saveRejectsNonUploadRootRelativeImageUrlBeforePersisting() {
        Product product = validProduct();
        product.setImageUrl("/assets/products/bowl.jpg");

        assertThrows(IllegalArgumentException.class, () -> service.save(product));

        verify(productRepository, never()).save(any());
    }

    @Test
    void saveNormalizesLegacyUploadedProductImageUrlsBeforePersisting() {
        Product product = validProduct();
        product.setImageUrl("uploads/products/bowl.jpg");
        product.setImages("[\"uploads/products/alt.jpg\",\"/uploads/products/extra.jpg\"]");
        product.setDetailContent("[{\"type\":\"image\",\"url\":\"uploads/products/detail.jpg\"},{\"type\":\"text\",\"content\":\"Specs\"}]");
        product.setVariants("[{\"sku\":\"BOWL-S\",\"options\":{\"Size\":\"S\"},\"price\":19.99,\"stock\":2,\"imageUrl\":\"uploads/products/variant.jpg\"}]");

        service.save(product);

        ArgumentCaptor<Product> captor = ArgumentCaptor.forClass(Product.class);
        verify(productRepository).save(captor.capture());
        Product saved = captor.getValue();
        assertEquals("/uploads/products/bowl.jpg", saved.getImageUrl());
        assertEquals("[\"/uploads/products/alt.jpg\",\"/uploads/products/extra.jpg\"]", saved.getImages());
        assertEquals("[{\"type\":\"image\",\"url\":\"/uploads/products/detail.jpg\"},{\"type\":\"text\",\"content\":\"Specs\"}]", saved.getDetailContent());
        assertEquals("[{\"sku\":\"BOWL-S\",\"options\":{\"Size\":\"S\"},\"price\":19.99,\"stock\":2,\"imageUrl\":\"/uploads/products/variant.jpg\"}]", saved.getVariants());
    }

    @Test
    void saveRejectsInvalidDetailContentBeforePersisting() {
        Product product = validProduct();
        product.setDetailContent("[{\"type\":\"image\",\"url\":\"ftp://example.com/image.jpg\"}]");

        assertThrows(IllegalArgumentException.class, () -> service.save(product));

        verify(productRepository, never()).save(any());
    }

    @Test
    void updateStatusByIdsUsesSingleBulkRepositoryUpdate() {
        when(productRepository.updateStatusByIdIn(List.of(7L, 8L), "INACTIVE")).thenReturn(2);

        assertEquals(2, service.updateStatusByIds(Arrays.asList(7L, 7L, null, -3L, 8L), " inactive "));

        verify(productRepository).updateStatusByIdIn(List.of(7L, 8L), "INACTIVE");
        verify(productRepository, never()).findById(any());
        verify(productRepository, never()).save(any());
    }

    @Test
    void updateStatusByIdsRejectsInvalidStatusBeforeRepositoryCall() {
        assertThrows(IllegalArgumentException.class, () -> service.updateStatusByIds(List.of(7L), "ARCHIVED"));

        verify(productRepository, never()).updateStatusByIdIn(any(), any());
    }

    @Test
    void saveReconcilesVariantStockAndClearsFeaturedWhenVariantsSoldOut() {
        Product product = validProduct();
        product.setStock(10);
        product.setIsFeatured(true);
        product.setVariants("["
                + "{\"sku\":\"BOWL-S\",\"options\":{\"Size\":\"S\"},\"price\":19.99,\"stock\":0},"
                + "{\"sku\":\"BOWL-M\",\"options\":{\"Size\":\"M\"},\"price\":22.99,\"stock\":0}"
                + "]");

        Product saved = service.save(product);

        assertEquals(0, saved.getStock());
        assertFalse(Boolean.TRUE.equals(saved.getIsFeatured()));
    }

    @Test
    void saveReconcilesVariantStockSumOverridingStaleZeroScalarStockAndClampingOverflow() {
        Product product = validProduct();
        product.setStock(0);
        product.setIsFeatured(true);
        product.setVariants("["
                + "{\"sku\":\"BOWL-S\",\"options\":{\"Size\":\"S\"},\"price\":19.99,\"stock\":4},"
                + "{\"sku\":\"BOWL-M\",\"options\":{\"Size\":\"M\"},\"price\":22.99,\"stock\":6}"
                + "]");

        Product saved = service.save(product);

        assertEquals(10, saved.getStock());
        assertTrue(Boolean.TRUE.equals(saved.getIsFeatured()));

        Product overflowProduct = validProduct();
        overflowProduct.setName("Bulk Bowl");
        overflowProduct.setStock(0);
        overflowProduct.setVariants("["
                + "{\"sku\":\"BULK-1\",\"options\":{\"Size\":\"L\"},\"price\":19.99,\"stock\":2147483640},"
                + "{\"sku\":\"BULK-2\",\"options\":{\"Size\":\"XL\"},\"price\":22.99,\"stock\":100}"
                + "]");

        Product savedOverflow = service.save(overflowProduct);

        assertEquals(Integer.MAX_VALUE, savedOverflow.getStock());
    }

    @Test
    void mergeProductReconcilesVariantStockAndFeaturedHygiene() {
        Product existing = validProduct();
        existing.setStock(15);
        existing.setIsFeatured(true);
        Product update = new Product();
        update.setVariants("[{\"sku\":\"BOWL-S\",\"options\":{\"Size\":\"S\"},\"price\":19.99,\"stock\":0}]");

        Product merged = service.mergeProduct(existing, update);

        assertEquals(0, merged.getStock());
        assertFalse(Boolean.TRUE.equals(merged.getIsFeatured()));

        Product restockUpdate = new Product();
        restockUpdate.setStock(0);
        restockUpdate.setVariants("["
                + "{\"sku\":\"BOWL-S\",\"options\":{\"Size\":\"S\"},\"price\":19.99,\"stock\":3},"
                + "{\"sku\":\"BOWL-M\",\"options\":{\"Size\":\"M\"},\"price\":22.99,\"stock\":5}"
                + "]");

        Product restocked = service.mergeProduct(existing, restockUpdate);

        assertEquals(8, restocked.getStock());
    }

    @Test
    void savePreservesScalarStockWhenVariantsOmitStockField() {
        Product product = validProduct();
        product.setStock(12);
        product.setVariants("[{\"sku\":\"BOWL-S\",\"options\":{\"Size\":\"S\"},\"price\":19.99}]");

        Product saved = service.save(product);

        assertEquals(12, saved.getStock());
    }

    @Test
    void saveTriggersRestockAlertNotificationAfterCommitWhenStockTransitionsFromZeroToPositive() {
        StockAlertService stockAlertService = mock(StockAlertService.class);
        ReflectionTestUtils.setField(service, "stockAlertService", stockAlertService);

        Product product = validProduct();
        product.setId(55L);
        product.setStock(10);
        when(productRepository.findStockById(55L)).thenReturn(Optional.of(0));

        TransactionSynchronizationManager.initSynchronization();
        try {
            service.save(product);
            verify(stockAlertService, never()).notifyRestockedProducts(any());

            for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
                sync.afterCommit();
            }
            verify(stockAlertService).notifyRestockedProducts(List.of(55L));
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void saveDoesNotTriggerRestockAlertWhenPreviouslyInStockOrInactive() {
        StockAlertService stockAlertService = mock(StockAlertService.class);
        ReflectionTestUtils.setField(service, "stockAlertService", stockAlertService);

        Product alreadyInStock = validProduct();
        alreadyInStock.setId(56L);
        alreadyInStock.setStock(20);
        when(productRepository.findStockById(56L)).thenReturn(Optional.of(5));
        service.save(alreadyInStock);

        Product inactive = validProduct();
        inactive.setId(57L);
        inactive.setStock(20);
        inactive.setStatus("INACTIVE");
        when(productRepository.findStockById(57L)).thenReturn(Optional.of(0));
        service.save(inactive);

        verify(stockAlertService, never()).notifyRestockedProducts(any());
    }

    private Product validProduct() {
        Product product = new Product();
        product.setName("Everyday Bowl");
        product.setPrice(new BigDecimal("19.99"));
        product.setStock(8);
        product.setCategoryId(1L);
        product.setImageUrl("https://cdn.example.com/bowl.jpg");
        product.setStatus("ACTIVE");
        return product;
    }

    private String imageUrlWithLength(int length) {
        String prefix = "https://cdn.example.com/products/";
        return prefix + "a".repeat(length - prefix.length());
    }
}
