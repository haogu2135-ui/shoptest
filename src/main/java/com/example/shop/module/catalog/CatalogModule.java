package com.example.shop.module.catalog;

import com.example.shop.dto.ProductFacetsResponse;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.dto.SearchSuggestResponse;
import com.example.shop.dto.SearchTrendingResponse;
import com.example.shop.entity.Product;
import org.springframework.data.domain.Page;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

/**
 * Public catalog boundary. Controllers that serve the storefront depend on
 * this narrow contract instead of the full product administration service.
 */
public interface CatalogModule {
    Page<Product> findPublicProductPage(ProductListQuery query);

    List<Product> findPublicFeaturedProducts(int limit);

    List<Product> findPublicByIds(List<Long> ids);

    Optional<Product> findPublicById(Long id);

    List<Product> findRelatedProducts(Long productId, Long categoryId);

    List<Product> findAddOnCandidates(BigDecimal targetAmount, List<Long> excludedProductIds, int limit);

    List<Product> findFinderCandidates(List<String> keywords, int limit);

    List<Product> findPersonalizedRecommendations(Long userId);

    SearchSuggestResponse suggest(String query, int limit);

    default ProductFacetsResponse getPublicProductFacets(ProductListQuery query) {
        return ProductFacetsResponse.empty();
    }

    default SearchTrendingResponse getTrendingSearch(int limit) {
        return SearchTrendingResponse.empty();
    }
}
