package com.example.shop.service;

import com.example.shop.dto.AdminProductBatchStockResponse;
import com.example.shop.entity.Product;
import com.example.shop.repository.ProductRepository;
import com.example.shop.service.impl.ProductServiceImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ProductInventoryBatchAndExportServiceTest {
    private ProductRepository productRepository;
    private ProductServiceImpl service;

    @BeforeEach
    void setUp() {
        productRepository = mock(ProductRepository.class);
        service = new ProductServiceImpl();
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        when(productRepository.saveAll(anyList())).thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    void batchAdjustStockAppliesSetIncreaseAndDecreaseClampedToZero() {
        Product p1 = product(1L, 8, true);
        Product p2 = product(2L, null, true);
        when(productRepository.findAllByIdForUpdate(List.of(1L, 2L, 99L))).thenReturn(List.of(p1, p2));

        AdminProductBatchStockResponse decreaseResult = service.batchAdjustStock(
                List.of(1L, 1L, 2L, 99L), "decrease", 20, 100);

        assertEquals(2, decreaseResult.getSuccess());
        assertEquals(1, decreaseResult.getFailed());
        assertEquals(3, decreaseResult.getRequested());
        assertEquals(100, decreaseResult.getMax());
        assertEquals(List.of(1L, 2L), decreaseResult.getUpdatedIds());
        assertEquals(List.of(99L), decreaseResult.getFailedIds());
        assertEquals(0, p1.getStock());
        assertEquals(0, p2.getStock());
        assertFalse(Boolean.TRUE.equals(p1.getIsFeatured()));
        assertFalse(Boolean.TRUE.equals(p2.getIsFeatured()));
        verify(productRepository).findAllByIdForUpdate(List.of(1L, 2L, 99L));
        verify(productRepository).saveAll(List.of(p1, p2));
        verify(productRepository, never()).findById(any());
        verify(productRepository, never()).save(any());

        when(productRepository.findAllByIdForUpdate(List.of(1L))).thenReturn(List.of(p1));
        AdminProductBatchStockResponse increaseResult = service.batchAdjustStock(List.of(1L), "INCREASE", 15, 100);
        assertEquals(1, increaseResult.getSuccess());
        assertEquals(15, p1.getStock());

        AdminProductBatchStockResponse setResult = service.batchAdjustStock(List.of(1L), "SET", 42, 100);
        assertEquals(1, setResult.getSuccess());
        assertEquals(42, p1.getStock());
    }

    @Test
    void batchAdjustStockLocksSortedProductIdsAndSynchronizesVariantStock() {
        Product p3 = product(3L, 10, true);
        p3.setVariantsList(List.of(
                java.util.Map.of("sku", "SKU-S", "stock", 3, "options", java.util.Map.of("Size", "S")),
                java.util.Map.of("sku", "SKU-M", "stock", 7, "options", java.util.Map.of("Size", "M"))));
        Product p9 = product(9L, 5, false);
        when(productRepository.findAllByIdForUpdate(List.of(3L, 5L, 9L))).thenReturn(List.of(p3, p9));

        AdminProductBatchStockResponse decreased = service.batchAdjustStock(
                List.of(9L, 3L, 5L, 3L), "DECREASE", 5, 100);

        verify(productRepository).findAllByIdForUpdate(List.of(3L, 5L, 9L));
        assertEquals(List.of(9L, 3L), decreased.getUpdatedIds());
        assertEquals(List.of(5L), decreased.getFailedIds());
        assertEquals(2, p3.getStock());
        assertEquals(0, ((Number) p3.getVariantsList().get(0).get("stock")).intValue());
        assertEquals(2, ((Number) p3.getVariantsList().get(1).get("stock")).intValue());
        assertEquals(0, p9.getStock());

        when(productRepository.findAllByIdForUpdate(List.of(3L))).thenReturn(List.of(p3));
        service.batchAdjustStock(List.of(3L), "INCREASE", 4, 100);
        assertEquals(10, p3.getStock());
        assertEquals(4, ((Number) p3.getVariantsList().get(0).get("stock")).intValue());
        assertEquals(6, ((Number) p3.getVariantsList().get(1).get("stock")).intValue());

        service.batchAdjustStock(List.of(3L), "SET", 0, 100);
        assertEquals(0, p3.getStock());
        assertEquals(0, ((Number) p3.getVariantsList().get(0).get("stock")).intValue());
        assertEquals(0, ((Number) p3.getVariantsList().get(1).get("stock")).intValue());
        assertFalse(Boolean.TRUE.equals(p3.getIsFeatured()));
    }

    @Test
    void batchAdjustStockRejectsInvalidInputsBeforeTouchingRepository() {
        assertThrows(IllegalArgumentException.class,
                () -> service.batchAdjustStock(List.of(1L), "UNKNOWN", 5, 100));
        assertThrows(IllegalArgumentException.class,
                () -> service.batchAdjustStock(List.of(1L), "SET", -1, 100));
        assertThrows(IllegalArgumentException.class,
                () -> service.batchAdjustStock(List.of(1L), "SET", 1_000_001, 100));
        assertThrows(IllegalArgumentException.class,
                () -> service.batchAdjustStock(List.of(), "SET", 5, 100));
        assertThrows(IllegalArgumentException.class,
                () -> service.batchAdjustStock(Arrays.asList(1L, null), "SET", 5, 100));
        assertThrows(IllegalArgumentException.class,
                () -> service.batchAdjustStock(List.of(1L, -2L), "SET", 5, 100));
        assertThrows(IllegalArgumentException.class,
                () -> service.batchAdjustStock(List.of(1L, 2L, 3L), "SET", 5, 2));

        verify(productRepository, never()).findAllByIdForUpdate(any());
        verify(productRepository, never()).saveAll(any());
    }

    @Test
    @SuppressWarnings("unchecked")
    void inventoryExportQueriesUseBoundedSpecificationAndValidateFilters() {
        Product p = product(7L, 3, false);
        when(productRepository.count(any(Specification.class))).thenReturn(1L);
        when(productRepository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(p)));

        assertEquals(1L, service.countAdminInventoryProducts("bowl", 2L, "CRITICAL"));
        List<Product> found = service.findAdminInventoryProducts("bowl", 2L, "critical", 250);

        assertEquals(1, found.size());
        assertEquals(7L, found.get(0).getId());
        ArgumentCaptor<Pageable> pageableCaptor = ArgumentCaptor.forClass(Pageable.class);
        verify(productRepository).findAll(any(Specification.class), pageableCaptor.capture());
        assertEquals(PageRequest.of(0, 250), pageableCaptor.getValue());

        assertThrows(IllegalArgumentException.class,
                () -> service.countAdminInventoryProducts(null, 0L, null));
        assertThrows(IllegalArgumentException.class,
                () -> service.findAdminInventoryProducts(null, null, "invalid-level", 100));
        assertTrue(service.countAdminInventoryProducts(null, null, "   ") >= 0);

        List<Product> paged = service.findAdminInventoryProducts("bowl", 2L, "critical", 2, 500);
        assertEquals(1, paged.size());
        verify(productRepository, org.mockito.Mockito.times(2)).findAll(any(Specification.class), pageableCaptor.capture());
        assertEquals(PageRequest.of(2, 500), pageableCaptor.getValue());
    }

    @Test
    void batchAdjustStockTriggersRestockAlertOnlyForActiveProductsMovingFromZeroToPositive() {
        StockAlertService stockAlertService = mock(StockAlertService.class);
        ReflectionTestUtils.setField(service, "stockAlertService", stockAlertService);

        Product oosActive = product(10L, 0, false);
        Product inStockActive = product(11L, 3, false);
        Product oosInactive = product(12L, 0, false);
        oosInactive.setStatus("INACTIVE");
        when(productRepository.findAllByIdForUpdate(List.of(10L, 11L, 12L)))
                .thenReturn(List.of(oosActive, inStockActive, oosInactive));

        service.batchAdjustStock(List.of(10L, 11L, 12L), "INCREASE", 5, 100);

        verify(stockAlertService).notifyRestockedProducts(List.of(10L));
    }

    private Product product(Long id, Integer stock, boolean featured) {
        Product product = new Product();
        product.setId(id);
        product.setName("Product " + id);
        product.setPrice(new BigDecimal("19.99"));
        product.setCategoryId(1L);
        product.setStock(stock);
        product.setIsFeatured(featured);
        product.setStatus("ACTIVE");
        return product;
    }
}
