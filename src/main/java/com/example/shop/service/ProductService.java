package com.example.shop.service;

import com.example.shop.entity.Product;
import com.example.shop.dto.ProductListQuery;
import org.springframework.data.domain.Page;
import org.springframework.web.multipart.MultipartFile;

import com.example.shop.dto.AdminProductBatchStockResponse;
import com.example.shop.dto.BoughtTogetherProductResponse;
import com.example.shop.dto.ProductImportResult;
import com.example.shop.dto.ProductInventorySummaryResponse;
import com.example.shop.dto.SearchSuggestResponse;
import com.example.shop.module.catalog.CatalogModule;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.math.BigDecimal;

public interface ProductService extends CatalogModule {
    /**
     * Keep the storefront contract visible to existing service consumers while
     * the narrower CatalogModule boundary is used by new controllers.
     */
    @Override
    Page<Product> findPublicProductPage(ProductListQuery query);
    @Override
    List<Product> findPublicFeaturedProducts(int limit);
    @Override
    List<Product> findPublicByIds(List<Long> ids);
    @Override
    Optional<Product> findPublicById(Long id);
    @Override
    List<Product> findRelatedProducts(Long productId, Long categoryId);
    default List<BoughtTogetherProductResponse> findFrequentlyBoughtTogether(Long productId, int limit) {
        return List.of();
    }
    default List<BoughtTogetherProductResponse> findAdminFrequentlyBoughtTogether(Long productId, int limit) {
        return findFrequentlyBoughtTogether(productId, limit);
    }
    @Override
    List<Product> findAddOnCandidates(BigDecimal targetAmount, List<Long> excludedProductIds, int limit);
    @Override
    List<Product> findFinderCandidates(List<String> keywords, int limit);
    @Override
    List<Product> findPersonalizedRecommendations(Long userId);

    List<Product> findAll();
    List<Product> findPublicProducts();
    List<Product> findPublicProducts(ProductListQuery query);
    List<Product> findAdminProducts(ProductListQuery query);
    Page<Product> findAdminProductPage(ProductListQuery query);
    Optional<Product> findById(Long id);
    List<Product> findByIds(List<Long> ids);
    Product mergeProduct(Product existingProduct, Product product);
    Product save(Product product);
    int updateStatusByIds(List<Long> ids, String status);
    AdminProductBatchStockResponse batchAdjustStock(List<Long> ids, String mode, Integer amount, int maxBatchSize);
    default Map<String, Object> batchUpdateProducts(List<Long> ids, String mode, Object value, int maxBatchSize) {
        throw new UnsupportedOperationException("batchUpdateProducts is not implemented");
    }
    long countAdminInventoryProducts(String keyword, Long categoryId, String level);
    List<Product> findAdminInventoryProducts(String keyword, Long categoryId, String level, int limit);
    default List<Product> findAdminInventoryProducts(String keyword, Long categoryId, String level, int page, int size) {
        if (page > 0) {
            return List.of();
        }
        return findAdminInventoryProducts(keyword, categoryId, level, size);
    }
    void deleteById(Long id);
    List<Product> findByIsFeaturedTrueOrderByIdAsc();
    List<Product> findPublicFeaturedProducts();
    List<Product> search(String keyword, Long categoryId);
    void clearPersonalizedRecommendationCache(Long userId);
    default void evictProductCache(Long productId) {}
    default void evictProductCaches(Collection<Long> productIds) {}
    List<Product> findDiscountProducts();
    long countProducts();
    long countActiveProducts();
    long countPendingReviewProducts();
    long countLowStockProducts();
    Map<String, Long> countDashboardProductSummary();
    ProductInventorySummaryResponse getInventorySummary();

    default Map<String, Long> getCatalogSummary() {
        return Map.of();
    }
    List<Product> findLowStockProducts(int limit);
    ProductImportResult previewImportCsv(MultipartFile file);
    ProductImportResult importCsv(MultipartFile file);
}
