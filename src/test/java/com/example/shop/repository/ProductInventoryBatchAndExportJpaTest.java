package com.example.shop.repository;

import com.example.shop.dto.AdminProductBatchStockResponse;
import com.example.shop.entity.Product;
import com.example.shop.service.impl.ProductServiceImpl;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.util.ReflectionTestUtils;

import javax.persistence.EntityManager;
import java.math.BigDecimal;
import java.util.List;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

@DataJpaTest(showSql = false)
@Import(ProductInventoryBatchAndExportJpaTest.TestApplication.class)
@TestPropertySource(properties = {
        "app.runtime-mode=test",
        "spring.flyway.enabled=false",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
        "spring.datasource.url=jdbc:h2:mem:productinventoryexport;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.sql.init.mode=never"
})
class ProductInventoryBatchAndExportJpaTest {
    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private EntityManager entityManager;

    @Test
    void atomicReservationKeepsFeaturedWhileStockRemainsAndClearsItAtZero() {
        Product product = saveProduct("Featured Stock", "BrandA", 1L, 3);
        product.setIsFeatured(true);
        productRepository.saveAndFlush(product);
        Long id = product.getId();

        assertEquals(1, productRepository.decreaseStock(id, 2));
        entityManager.clear();
        Product remaining = productRepository.findById(id).orElseThrow();
        assertEquals(1, remaining.getStock());
        assertEquals(Boolean.TRUE, remaining.getIsFeatured());

        assertEquals(0, productRepository.decreaseStock(id, 2));
        entityManager.clear();
        assertEquals(1, productRepository.findById(id).orElseThrow().getStock());

        assertEquals(1, productRepository.decreaseStock(id, 1));
        entityManager.clear();
        Product soldOut = productRepository.findById(id).orElseThrow();
        assertEquals(0, soldOut.getStock());
        assertEquals(Boolean.FALSE, soldOut.getIsFeatured());
    }

    @Test
    void inventoryExportSpecificationFiltersAllLevelsKeywordCategoryAndOrdersLowStockFirst() {
        ProductServiceImpl service = new ProductServiceImpl();
        ReflectionTestUtils.setField(service, "productRepository", productRepository);

        Product pNull = saveProduct("Null Stock Bowl", "BrandA", 1L, null);
        Product pZero = saveProduct("Zero Stock Bowl", "BrandA", 1L, 0);
        Product pCrit1 = saveProduct("Critical One Leash", "BrandB", 1L, 1);
        Product pCrit5 = saveProduct("Critical Five Leash", "BrandB", 2L, 5);
        Product pLow6 = saveProduct("Low Six Toy", "BrandC", 2L, 6);
        Product pLow9 = saveProduct("Low Nine Toy", "BrandC", 2L, 9);
        Product pHealthy = saveProduct("Healthy Ten Bed", "BrandD", 2L, 10);

        assertEquals(2L, service.countAdminInventoryProducts(null, null, "out"));
        assertEquals(2L, service.countAdminInventoryProducts(null, null, "critical"));
        assertEquals(2L, service.countAdminInventoryProducts(null, null, "low"));
        assertEquals(1L, service.countAdminInventoryProducts(null, null, "healthy"));
        assertEquals(7L, service.countAdminInventoryProducts(null, null, null));

        List<Product> allOrdered = service.findAdminInventoryProducts(null, null, null, 20);
        assertEquals(List.of(pNull.getId(), pZero.getId(), pCrit1.getId(), pCrit5.getId(), pLow6.getId(), pLow9.getId(), pHealthy.getId()),
                allOrdered.stream().map(Product::getId).collect(Collectors.toList()));

        List<Product> filteredCritical = service.findAdminInventoryProducts("leash", 1L, "critical", 20);
        assertEquals(List.of(pCrit1.getId()),
                filteredCritical.stream().map(Product::getId).collect(Collectors.toList()));
    }

    @Test
    void batchAdjustStockPersistsSetIncreaseAndDecreaseClampedToZeroInJpa() {
        ProductServiceImpl service = new ProductServiceImpl();
        ReflectionTestUtils.setField(service, "productRepository", productRepository);

        Product p1 = saveProduct("Batch Harness", "BrandA", 1L, 4);
        p1.setIsFeatured(true);
        productRepository.saveAndFlush(p1);

        AdminProductBatchStockResponse decreased = service.batchAdjustStock(
                List.of(p1.getId(), p1.getId(), 999999L), "DECREASE", 10, 100);
        productRepository.flush();

        assertEquals(1, decreased.getSuccess());
        assertEquals(1, decreased.getFailed());
        assertEquals(2, decreased.getRequested());
        assertEquals(List.of(p1.getId()), decreased.getUpdatedIds());
        assertEquals(List.of(999999L), decreased.getFailedIds());

        Product reloaded = productRepository.findById(p1.getId()).orElseThrow();
        assertEquals(0, reloaded.getStock());
        assertFalse(Boolean.TRUE.equals(reloaded.getIsFeatured()));

        service.batchAdjustStock(List.of(p1.getId()), "INCREASE", 12, 100);
        productRepository.flush();
        assertEquals(12, productRepository.findById(p1.getId()).orElseThrow().getStock());

        service.batchAdjustStock(List.of(p1.getId()), "SET", 7, 100);
        productRepository.flush();
        assertEquals(7, productRepository.findById(p1.getId()).orElseThrow().getStock());
    }

    private Product saveProduct(String name, String brand, Long categoryId, Integer stock) {
        Product product = new Product();
        product.setName(name);
        product.setBrand(brand);
        product.setPrice(new BigDecimal("19.99"));
        product.setCategoryId(categoryId);
        product.setStock(stock);
        product.setStatus("ACTIVE");
        return productRepository.saveAndFlush(product);
    }

    @SpringBootApplication
    @EntityScan(basePackageClasses = Product.class)
    @EnableJpaRepositories(basePackageClasses = ProductRepository.class)
    static class TestApplication {
    }
}
