package com.example.shop.service;

import com.example.shop.entity.Product;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.service.impl.ProductServiceImpl;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ProductServiceTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/service/ProductService.java");

    @Test
    void productServiceInterfaceKeepsPublicAdminAndImportContractsVisible() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("public interface ProductService"));
        assertTrue(source.contains("List<Product> findPublicProducts(ProductListQuery query);"));
        assertTrue(source.contains("Page<Product> findPublicProductPage(ProductListQuery query);"));
        assertTrue(source.contains("List<Product> findAdminProducts(ProductListQuery query);"));
        assertTrue(source.contains("Page<Product> findAdminProductPage(ProductListQuery query);"));
        assertTrue(source.contains("Optional<Product> findPublicById(Long id);"));
        assertTrue(source.contains("List<Product> findPublicByIds(List<Long> ids);"));
        assertTrue(source.contains("Product mergeProduct(Product existingProduct, Product product);"));
        assertTrue(source.contains("int updateStatusByIds(List<Long> ids, String status);"));
        assertTrue(source.contains("ProductImportResult previewImportCsv(MultipartFile file);"));
        assertTrue(source.contains("ProductImportResult importCsv(MultipartFile file);"));
    }

    @Test
    void productServiceInterfaceKeepsCommercialDiscoveryAndDashboardContractsVisible() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("List<Product> findPublicFeaturedProducts(int limit);"));
        assertTrue(source.contains("List<Product> findFinderCandidates(List<String> keywords, int limit);"));
        assertTrue(source.contains("List<Product> findRelatedProducts(Long productId, Long categoryId);"));
        assertTrue(source.contains("List<Product> findPersonalizedRecommendations(Long userId);"));
        assertTrue(source.contains("void clearPersonalizedRecommendationCache(Long userId);"));
        assertTrue(source.contains("List<Product> findDiscountProducts();"));
        assertTrue(source.contains("List<Product> findAddOnCandidates(BigDecimal targetAmount, List<Long> excludedProductIds, int limit);"));
        assertTrue(source.contains("Map<String, Long> countDashboardProductSummary();"));
        assertTrue(source.contains("List<Product> findLowStockProducts(int limit);"));
    }

    @Test
    void staleProductAdminClonePathIsAbsentAndCreateClearsClientSuppliedId() throws Exception {
        String adminController = Files.readString(
                Path.of("src/main/java/com/example/shop/controller/AdminController.java"), StandardCharsets.UTF_8);
        String productServiceImpl = Files.readString(
                Path.of("src/main/java/com/example/shop/service/impl/ProductServiceImpl.java"),
                StandardCharsets.UTF_8);
        String saveMethod = block(productServiceImpl,
                "@Transactional(rollbackFor = Exception.class)\n    public Product save(Product product)",
                "\n    @Override");

        assertTrue(Files.notExists(Path.of("src/main/java/com/example/shop/service/ProductAdminService.java")));
        assertFalse(adminController.contains("cloneProduct("));
        assertFalse(adminController.contains("BeanUtils.copyProperties"));
        assertFalse(productServiceImpl.contains("cloneProduct("));
        assertTrue(adminController.contains("@PostMapping(\"/products\")"));
        assertTrue(adminController.contains("product.setId(null);\n            Product savedProduct = productService.save(product);"));
        assertTrue(saveMethod.contains("validateDirectProduct(product);"));
        assertTrue(saveMethod.contains("Product saved = productRepository.save(product);"));
    }

    @Test
    void staleAdminProductControllerCloneHeaderAndStateDeletePathsAreAbsent() throws Exception {
        String adminController = Files.readString(
                Path.of("src/main/java/com/example/shop/controller/AdminController.java"), StandardCharsets.UTF_8);
        String deleteMethod = block(adminController,
                "@DeleteMapping(\"/products/{id}\")",
                "\n    @GetMapping(\"/brands\")");

        assertTrue(Files.notExists(Path.of("src/main/java/com/example/shop/controller/AdminProductController.java")));
        assertTrue(Files.notExists(Path.of("src/main/java/com/example/shop/service/ProductStateService.java")));
        assertFalse(adminController.contains("addStandardProductHeaders"));
        assertFalse(adminController.contains("X-Product-Data"));
        assertFalse(adminController.contains("productStateService.deleteProduct"));
        assertFalse(adminController.contains("DeleteProductResult"));
        assertTrue(deleteMethod.contains("Product product = productService.findById(id).orElse(null);"));
        assertTrue(deleteMethod.contains("return ResponseEntity.notFound().build();"));
        assertTrue(deleteMethod.contains("productService.deleteById(id);"));
        assertTrue(deleteMethod.contains("auditLogService.record(\"PRODUCT_DELETE\", \"SUCCESS\""));
    }

    @Test
    void bilingualSearchStripsSpanishAndChineseStopWordsAndExpandsPetSynonyms() {
        ProductServiceImpl service = new ProductServiceImpl();

        Product kibble = product(1L, "Organic Dog Food Formula", "Balanced daily nutrition", 1L);
        Product treats = product(2L, "Salmon Cat Treats", "Crunchy snack bites", 1L);
        Product toy = product(3L, "Interactive Chew Toy", "Durable play puzzle", 2L);
        Product bed = product(4L, "Orthopedic Calming Bed", "Soft sleep cushion", 3L);
        Product leash = product(5L, "Reflective Nylon Leash", "Walking harness collar", 4L);
        Product litter = product(6L, "Clumping Tofu Litter", "Low dust hygiene clean", 5L);
        Product shampoo = product(7L, "Oatmeal Grooming Shampoo", "Gentle bath brush care", 6L);
        Product bowl = product(8L, "Ceramic Slow Feeder Bowl", "Non-slip feeding dish", 7L);

        assertTrue(matchesKeyword(service, kibble, "Alimento para perro"));
        assertTrue(matchesKeyword(service, kibble, "comida de perro"));
        assertTrue(matchesKeyword(service, kibble, "croquetas para cachorro"));
        assertTrue(matchesKeyword(service, kibble, "pienso"));
        assertTrue(matchesKeyword(service, kibble, "狗粮"));
        assertTrue(matchesKeyword(service, kibble, "猫粮"));

        assertTrue(matchesKeyword(service, treats, "Premios para gato"));
        assertTrue(matchesKeyword(service, treats, "snack con salmon"));
        assertTrue(matchesKeyword(service, treats, "猫零食"));
        assertTrue(matchesKeyword(service, treats, "零食"));

        assertTrue(matchesKeyword(service, toy, "Juguetes para mascotas"));
        assertTrue(matchesKeyword(service, toy, "juguete para el perro"));
        assertTrue(matchesKeyword(service, toy, "狗玩具"));
        assertTrue(matchesKeyword(service, toy, "狗的玩具"));

        assertTrue(matchesKeyword(service, bed, "camas para perro"));
        assertTrue(matchesKeyword(service, bed, "colchón de mascota"));
        assertTrue(matchesKeyword(service, bed, "猫床"));
        assertTrue(matchesKeyword(service, bed, "窝"));

        assertTrue(matchesKeyword(service, leash, "correa para perro"));
        assertTrue(matchesKeyword(service, leash, "arnés y collar"));
        assertTrue(matchesKeyword(service, leash, "牵引绳"));
        assertTrue(matchesKeyword(service, leash, "项圈"));

        assertTrue(matchesKeyword(service, litter, "arena para gato"));
        assertTrue(matchesKeyword(service, litter, "猫砂"));

        assertTrue(matchesKeyword(service, shampoo, "baño para perro"));
        assertTrue(matchesKeyword(service, shampoo, "champú"));
        assertTrue(matchesKeyword(service, shampoo, "洗护"));

        assertTrue(matchesKeyword(service, bowl, "tazón para perro"));
        assertTrue(matchesKeyword(service, bowl, "plato comedero"));
        assertTrue(matchesKeyword(service, bowl, "狗碗"));
        assertTrue(matchesKeyword(service, bowl, "碗"));

        // Pet-only bilingual queries still expand to English pet terms
        assertTrue(matchesKeyword(service, kibble, "perro"));
        assertTrue(matchesKeyword(service, kibble, "狗"));
        assertTrue(matchesKeyword(service, kibble, "犬"));
        assertTrue(matchesKeyword(service, treats, "gato"));
        assertTrue(matchesKeyword(service, treats, "gatito"));
        assertTrue(matchesKeyword(service, treats, "猫"));

        @SuppressWarnings("unchecked")
        List<String> stopFiltered = (List<String>) ReflectionTestUtils.invokeMethod(
                service, "tokenizeSearchKeyword", "alimento para el perro y la gata de con un una en los las");
        assertFalse(stopFiltered.contains("para"));
        assertFalse(stopFiltered.contains("de"));
        assertFalse(stopFiltered.contains("con"));
        assertFalse(stopFiltered.contains("el"));
        assertFalse(stopFiltered.contains("la"));
        assertFalse(stopFiltered.contains("los"));
        assertFalse(stopFiltered.contains("las"));
        assertFalse(stopFiltered.contains("un"));
        assertFalse(stopFiltered.contains("una"));
        assertFalse(stopFiltered.contains("en"));
        assertFalse(stopFiltered.contains("y"));
        assertTrue(stopFiltered.contains("alimento"));
    }

    @Test
    void batchUpdateProductsSupportsAllModesFloorLockingAndValidation() {
        ProductServiceImpl service = new ProductServiceImpl();
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "categoryRepository", categoryRepository);

        Product p1 = product(10L, "Alpha Kibble", "Food", 1L);
        p1.setPrice(new BigDecimal("100.00"));
        p1.setOriginalPrice(new BigDecimal("120.00"));
        p1.setStock(10);
        p1.setIsFeatured(false);

        Product p2 = product(5L, "Beta Toy", "Toy", 1L);
        p2.setPrice(new BigDecimal("0.02"));
        p2.setStock(0);
        p2.setIsFeatured(false);

        when(productRepository.findAllByIdForUpdate(List.of(5L, 10L))).thenReturn(List.of(p2, p1));
        when(productRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(categoryRepository.existsById(9L)).thenReturn(true);

        // PRICE_PERCENT_DELTA enforces >= 0.01 floor and sorted locking
        Map<String, Object> pctRes = service.batchUpdateProducts(List.of(10L, 5L), "PRICE_PERCENT_DELTA", -90, 100);
        assertEquals(2, pctRes.get("updatedCount"));
        assertEquals(2, pctRes.get("requestedCount"));
        assertEquals(new BigDecimal("10.00"), p1.getPrice());
        assertEquals(new BigDecimal("0.01"), p2.getPrice());
        verify(productRepository).findAllByIdForUpdate(List.of(5L, 10L));

        // SET_PRICE clears stale originalPrice < newPrice
        when(productRepository.findAllByIdForUpdate(List.of(10L))).thenReturn(List.of(p1));
        service.batchUpdateProducts(List.of(10L), "SET_PRICE", new BigDecimal("150.00"), 100);
        assertEquals(new BigDecimal("150.00"), p1.getPrice());
        assertNull(p1.getOriginalPrice());

        // SET_ORIGINAL_PRICE sets valid original price and rejects < price
        service.batchUpdateProducts(List.of(10L), "SET_ORIGINAL_PRICE", new BigDecimal("180.00"), 100);
        assertEquals(new BigDecimal("180.00"), p1.getOriginalPrice());
        assertThrows(IllegalArgumentException.class,
                () -> service.batchUpdateProducts(List.of(10L), "SET_ORIGINAL_PRICE", new BigDecimal("50.00"), 100));

        // SET_CATEGORY updates categoryId after validating category exists
        service.batchUpdateProducts(List.of(10L), "SET_CATEGORY", 9L, 100);
        assertEquals(9L, p1.getCategoryId());
        assertThrows(IllegalArgumentException.class,
                () -> service.batchUpdateProducts(List.of(10L), "SET_CATEGORY", 999L, 100));

        // SET_FEATURED respects out-of-stock hygiene (p2 has stock=0 -> stays false)
        service.batchUpdateProducts(List.of(10L, 5L), "SET_FEATURED", true, 100);
        assertEquals(Boolean.TRUE, p1.getIsFeatured());
        assertEquals(Boolean.FALSE, p2.getIsFeatured());
    }

    @Test
    void stockEditsAndBatchAdjustStockRecordInventoryLedgerMovements() {
        ProductServiceImpl service = new ProductServiceImpl();
        ProductRepository productRepository = mock(ProductRepository.class);
        InventoryStockLedgerService ledgerService = mock(InventoryStockLedgerService.class);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "inventoryStockLedgerService", ledgerService);

        Product p1 = product(11L, "Cat Litter", "Clean litter", 2L);
        p1.setPrice(new BigDecimal("199.00"));
        p1.setStock(25);
        p1.setStatus("ACTIVE");
        when(productRepository.findStockById(11L)).thenReturn(Optional.of(15));
        when(productRepository.save(any(Product.class))).thenAnswer(inv -> inv.getArgument(0));

        service.save(p1);
        verify(ledgerService).recordMovement(eq(11L), eq("ADMIN_EDIT"), eq(10), eq(15), eq(25),
                eq("PRODUCT"), eq("11"), any(), any());

        when(productRepository.findAllByIdForUpdate(List.of(11L))).thenReturn(List.of(p1));
        when(productRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        service.batchAdjustStock(List.of(11L), "DECREASE", 5, 100);
        verify(ledgerService).recordMovement(eq(11L), eq("BATCH_ADJUST"), eq(-5), eq(25), eq(20),
                eq("BATCH_STOCK"), eq("DECREASE"), any(), any());
    }

    @Test
    void newProductSaveAndCsvImportRecordStockLedgerMovements() {
        ProductServiceImpl service = new ProductServiceImpl();
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);
        InventoryStockLedgerService ledgerService = mock(InventoryStockLedgerService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyInt()))
                .thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getLong(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyLong()))
                .thenAnswer(inv -> inv.getArgument(1));
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "categoryRepository", categoryRepository);
        ReflectionTestUtils.setField(service, "inventoryStockLedgerService", ledgerService);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Product created = product(null, "Fresh Toy", "Fun toy", 2L);
        created.setStock(12);
        when(productRepository.save(any(Product.class))).thenAnswer(inv -> {
            Product arg = inv.getArgument(0);
            if (arg.getId() == null) {
                arg.setId(55L);
            }
            return arg;
        });

        service.save(created);
        verify(ledgerService).recordMovement(eq(55L), eq("ADMIN_EDIT"), eq(12), eq(0), eq(12),
                eq("PRODUCT"), eq("55"), any(), any());

        com.example.shop.entity.Category cat = new com.example.shop.entity.Category();
        cat.setId(2L);
        cat.setName("Toys");
        when(categoryRepository.findAll()).thenReturn(List.of(cat));
        Product existing = product(77L, "Old Rope", "Durable rope", 2L);
        existing.setStock(4);
        when(productRepository.findAllById(any())).thenReturn(List.of(existing));

        String csv = "id,stock\n77,19\n";
        org.springframework.mock.web.MockMultipartFile file = new org.springframework.mock.web.MockMultipartFile(
                "file", "import.csv", "text/csv", csv.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        com.example.shop.dto.ProductImportResult importResult = service.importCsv(file);
        assertTrue(importResult.isApplied());
        verify(ledgerService).recordMovement(eq(77L), eq("IMPORT"), eq(15), eq(4), eq(19),
                eq("CSV_IMPORT"), eq("77"), any(), any());
    }

    @Test
    void searchCacheInvalidationDefersToAfterCommitWhenTransactionActive() {
        ProductServiceImpl service = new ProductServiceImpl();
        ProductRepository productRepository = mock(ProductRepository.class);
        ReflectionTestUtils.setField(service, "productRepository", productRepository);

        Product p = product(90L, "Dental Chew", "Healthy chew", 2L);
        when(productRepository.save(any(Product.class))).thenAnswer(inv -> inv.getArgument(0));
        when(productRepository.updateStatusByIdIn(List.of(90L), "INACTIVE")).thenReturn(1);

        java.util.concurrent.atomic.AtomicLong epoch =
                (java.util.concurrent.atomic.AtomicLong) ReflectionTestUtils.getField(service, "productSearchCacheEpoch");

        // When a transaction is active, both clearProductSearchCache and invalidateProductSearchCacheForProduct defer to afterCommit
        org.springframework.transaction.support.TransactionSynchronizationManager.initSynchronization();
        try {
            long before = epoch.get();
            service.updateStatusByIds(List.of(90L), "INACTIVE");
            service.save(p);
            assertEquals(before, epoch.get(), "Cache must not be invalidated before transaction commit");
            for (org.springframework.transaction.support.TransactionSynchronization sync :
                    org.springframework.transaction.support.TransactionSynchronizationManager.getSynchronizations()) {
                sync.afterCommit();
            }
            assertEquals(before + 2, epoch.get(), "Cache invalidations must execute on afterCommit");
        } finally {
            org.springframework.transaction.support.TransactionSynchronizationManager.clearSynchronization();
        }

        // Without active transaction synchronization, eviction runs immediately
        long beforeNoTx = epoch.get();
        service.updateStatusByIds(List.of(90L), "INACTIVE");
        assertEquals(beforeNoTx + 1, epoch.get(), "Cache must clear immediately when no transaction is active");
    }

    private boolean matchesKeyword(ProductServiceImpl service, Product product, String rawKeyword) {
        String normalized = (String) ReflectionTestUtils.invokeMethod(service, "normalizeSearchText", rawKeyword);
        Boolean matched = (Boolean) ReflectionTestUtils.invokeMethod(
                service, "matchesNormalizedKeyword", product, normalized, Map.of());
        return Boolean.TRUE.equals(matched);
    }

    private Product product(Long id, String name, String description, Long categoryId) {
        Product product = new Product();
        product.setId(id);
        product.setName(name);
        product.setDescription(description);
        product.setCategoryId(categoryId);
        product.setPrice(new BigDecimal("99.00"));
        product.setStock(10);
        product.setStatus("ACTIVE");
        return product;
    }

    private String block(String source, String startToken, String endToken) {
        int start = source.indexOf(startToken);
        assertTrue(start >= 0, () -> "Missing source block: " + startToken);
        int end = source.indexOf(endToken, start + startToken.length());
        assertTrue(end > start, () -> "Missing source block terminator: " + endToken);
        return source.substring(start, end);
    }
}
