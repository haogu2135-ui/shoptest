package com.example.shop.controller;

import com.example.shop.dto.ProductFacetsResponse;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.dto.ProductPublicListItemResponse;
import com.example.shop.dto.ProductPublicPageResponse;
import com.example.shop.dto.SearchSuggestResponse;
import com.example.shop.dto.SearchTrendingResponse;
import com.example.shop.entity.Product;
import com.example.shop.module.catalog.CatalogModule;
import com.example.shop.util.ProductListQueryValidator;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

@RestController
@RequiredArgsConstructor
public class SearchController {
    private static final int DEFAULT_SEARCH_PAGE = 0;
    private static final int DEFAULT_SEARCH_PAGE_SIZE = 24;
    private static final int MAX_SEARCH_PAGE_SIZE = 100;
    private static final int DEFAULT_SUGGEST_LIMIT = 8;
    private static final int MAX_SUGGEST_LIMIT = 20;
    private static final int DEFAULT_TRENDING_LIMIT = 8;
    private static final int MAX_TRENDING_LIMIT = 12;

    private final CatalogModule productService;

    @GetMapping("/search/trending")
    public ResponseEntity<SearchTrendingResponse> trendingSearch(
            @RequestParam(required = false) Integer limit) {
        int safeLimit = limit == null ? DEFAULT_TRENDING_LIMIT : Math.max(1, Math.min(limit, MAX_TRENDING_LIMIT));
        return ResponseEntity.ok().varyBy("Accept-Language").body(productService.getTrendingSearch(safeLimit));
    }

    @GetMapping("/search/suggest")
    public ResponseEntity<SearchSuggestResponse> suggestProducts(
            @RequestParam(required = false, name = "q") String q,
            @RequestParam(required = false) Integer limit) {
        if (q == null || q.isBlank()) {
            return ResponseEntity.ok().varyBy("Accept-Language").body(SearchSuggestResponse.empty());
        }
        int safeLimit = limit == null ? DEFAULT_SUGGEST_LIMIT : Math.max(1, Math.min(limit, MAX_SUGGEST_LIMIT));
        return ResponseEntity.ok().varyBy("Accept-Language").body(productService.suggest(q, safeLimit));
    }

    @GetMapping("/search")
    public ResponseEntity<ProductPublicPageResponse> searchProducts(
            @RequestParam(required = false, name = "q") String q,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Long categoryId,
            @RequestParam(required = false) Boolean includeChildren,
            @RequestParam(required = false) Boolean discount,
            @RequestParam(required = false) Boolean featured,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) Boolean inStockOnly,
            @RequestParam(required = false) BigDecimal minRating,
            @RequestParam(required = false) BigDecimal minPrice,
            @RequestParam(required = false, name = "price_min") BigDecimal priceMin,
            @RequestParam(required = false) BigDecimal maxPrice,
            @RequestParam(required = false, name = "price_max") BigDecimal priceMax,
            @RequestParam(required = false) List<String> petSize,
            @RequestParam(required = false) List<String> material,
            @RequestParam(required = false) List<String> color,
            @RequestParam(required = false) String petType,
            @RequestParam(required = false) String lifeStage,
            @RequestParam(required = false) String collection,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @RequestParam(required = false) String sort) {
        String resolvedKeyword = resolveKeyword(keyword, q, search);
        int safePage = validateSearchPage(page);
        int safeSize = validateSearchPageSize(size);
        validateExplicitBlankSearch(q, keyword, search, resolvedKeyword, categoryId, discount, featured,
                brand, inStockOnly, minRating, minPrice, priceMin, maxPrice, priceMax,
                petSize, material, color, petType, lifeStage, collection);

        ProductListQuery query = buildSearchQuery(
                resolvedKeyword, categoryId, includeChildren, discount, featured, brand,
                inStockOnly, minRating, minPrice, priceMin, maxPrice, priceMax,
                petSize, material, color, petType, lifeStage, collection, safePage, safeSize, sort);
        ProductListQueryValidator.validate(query);
        Page<Product> result = productService.findPublicProductPage(query);
        return ResponseEntity.ok(ProductPublicPageResponse.of(
                toPublicListItems(result.getContent()),
                result.getTotalElements(),
                result.getNumber(),
                result.getSize()));
    }

    public ResponseEntity<ProductPublicPageResponse> searchProducts(
            String q,
            String keyword,
            String search,
            Long categoryId,
            Boolean includeChildren,
            Boolean discount,
            Boolean featured,
            String brand,
            Boolean inStockOnly,
            BigDecimal minRating,
            BigDecimal minPrice,
            BigDecimal priceMin,
            BigDecimal maxPrice,
            BigDecimal priceMax,
            List<String> petSize,
            List<String> material,
            List<String> color,
            String collection,
            Integer page,
            Integer size,
            String sort) {
        return searchProducts(q, keyword, search, categoryId, includeChildren, discount, featured, brand,
                inStockOnly, minRating, minPrice, priceMin, maxPrice, priceMax, petSize, material, color,
                null, null, collection, page, size, sort);
    }

    @GetMapping("/search/facets")
    public ResponseEntity<ProductFacetsResponse> searchProductFacets(
            @RequestParam(required = false, name = "q") String q,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Long categoryId,
            @RequestParam(required = false) Boolean includeChildren,
            @RequestParam(required = false) Boolean discount,
            @RequestParam(required = false) Boolean featured,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) Boolean inStockOnly,
            @RequestParam(required = false) BigDecimal minRating,
            @RequestParam(required = false) BigDecimal minPrice,
            @RequestParam(required = false, name = "price_min") BigDecimal priceMin,
            @RequestParam(required = false) BigDecimal maxPrice,
            @RequestParam(required = false, name = "price_max") BigDecimal priceMax,
            @RequestParam(required = false) List<String> petSize,
            @RequestParam(required = false) List<String> material,
            @RequestParam(required = false) List<String> color,
            @RequestParam(required = false) String petType,
            @RequestParam(required = false) String lifeStage,
            @RequestParam(required = false) String collection) {
        String resolvedKeyword = resolveKeyword(keyword, q, search);
        validateExplicitBlankSearch(q, keyword, search, resolvedKeyword, categoryId, discount, featured,
                brand, inStockOnly, minRating, minPrice, priceMin, maxPrice, priceMax,
                petSize, material, color, petType, lifeStage, collection);

        ProductListQuery query = buildSearchQuery(
                resolvedKeyword, categoryId, includeChildren, discount, featured, brand,
                inStockOnly, minRating, minPrice, priceMin, maxPrice, priceMax,
                petSize, material, color, petType, lifeStage, collection, DEFAULT_SEARCH_PAGE, DEFAULT_SEARCH_PAGE_SIZE, null);
        ProductListQueryValidator.validate(query);
        return ResponseEntity.ok(productService.getPublicProductFacets(query));
    }

    public ResponseEntity<ProductFacetsResponse> searchProductFacets(
            String q,
            String keyword,
            String search,
            Long categoryId,
            Boolean includeChildren,
            Boolean discount,
            Boolean featured,
            String brand,
            Boolean inStockOnly,
            BigDecimal minRating,
            BigDecimal minPrice,
            BigDecimal priceMin,
            BigDecimal maxPrice,
            BigDecimal priceMax,
            List<String> petSize,
            List<String> material,
            List<String> color,
            String collection) {
        return searchProductFacets(q, keyword, search, categoryId, includeChildren, discount, featured, brand,
                inStockOnly, minRating, minPrice, priceMin, maxPrice, priceMax, petSize, material, color,
                null, null, collection);
    }

    private ProductListQuery buildSearchQuery(
            String resolvedKeyword,
            Long categoryId,
            Boolean includeChildren,
            Boolean discount,
            Boolean featured,
            String brand,
            Boolean inStockOnly,
            BigDecimal minRating,
            BigDecimal minPrice,
            BigDecimal priceMin,
            BigDecimal maxPrice,
            BigDecimal priceMax,
            List<String> petSize,
            List<String> material,
            List<String> color,
            String petType,
            String lifeStage,
            String collection,
            int page,
            int size,
            String sort) {
        ProductListQuery query = new ProductListQuery();
        query.setKeyword(resolvedKeyword);
        query.setCategoryId(categoryId);
        query.setIncludeChildren(includeChildren);
        query.setDiscount(discount);
        query.setFeatured(featured);
        query.setBrand(brand);
        query.setInStockOnly(inStockOnly);
        query.setMinRating(minRating);
        query.setMinPrice(minPrice == null ? priceMin : minPrice);
        query.setMaxPrice(maxPrice == null ? priceMax : maxPrice);
        query.setPetSizes(petSize);
        query.setMaterials(material);
        query.setColors(color);
        query.setPetType(petType);
        query.setLifeStage(lifeStage);
        query.setCollection(collection);
        query.setPage(page);
        query.setSize(size);
        query.setSort(sort);
        return query;
    }

    private String resolveKeyword(String keyword, String q, String search) {
        if (keyword != null && !keyword.isBlank()) {
            return keyword;
        }
        if (q != null && !q.isBlank()) {
            return q;
        }
        if (search != null && !search.isBlank()) {
            return search;
        }
        return null;
    }

    private int validateSearchPage(Integer page) {
        if (page != null && page < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "page must be greater than or equal to 0");
        }
        return page == null ? DEFAULT_SEARCH_PAGE : page;
    }

    private int validateSearchPageSize(Integer size) {
        if (size != null && size < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "size must be greater than or equal to 1");
        }
        if (size != null && size > MAX_SEARCH_PAGE_SIZE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "size must be less than or equal to " + MAX_SEARCH_PAGE_SIZE);
        }
        return size == null ? DEFAULT_SEARCH_PAGE_SIZE : size;
    }

    private List<ProductPublicListItemResponse> toPublicListItems(List<Product> products) {
        if (products == null || products.isEmpty()) {
            return List.of();
        }
        List<ProductPublicListItemResponse> responses = new ArrayList<>(products.size());
        for (Product product : products) {
            responses.add(ProductPublicListItemResponse.from(product));
        }
        return responses;
    }

    private void validateExplicitBlankSearch(String q,
                                             String keyword,
                                             String search,
                                             String resolvedKeyword,
                                             Long categoryId,
                                             Boolean discount,
                                             Boolean featured,
                                             String brand,
                                             Boolean inStockOnly,
                                             BigDecimal minRating,
                                             BigDecimal minPrice,
                                             BigDecimal priceMin,
                                             BigDecimal maxPrice,
                                             BigDecimal priceMax,
                                             List<String> petSize,
                                             List<String> material,
                                             List<String> color,
                                             String petType,
                                             String lifeStage,
                                             String collection) {
        if (resolvedKeyword != null || (!isExplicitBlank(q) && !isExplicitBlank(keyword) && !isExplicitBlank(search))) {
            return;
        }
        if (hasSearchFilter(categoryId, discount, featured, brand, inStockOnly, minRating, minPrice, priceMin, maxPrice, priceMax,
                petSize, material, color, petType, lifeStage, collection)) {
            return;
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "search query is required");
    }

    private boolean hasSearchFilter(Long categoryId,
                                    Boolean discount,
                                    Boolean featured,
                                    String brand,
                                    Boolean inStockOnly,
                                    BigDecimal minRating,
                                    BigDecimal minPrice,
                                    BigDecimal priceMin,
                                    BigDecimal maxPrice,
                                    BigDecimal priceMax,
                                    List<String> petSize,
                                    List<String> material,
                                    List<String> color,
                                    String petType,
                                    String lifeStage,
                                    String collection) {
        return categoryId != null
                || Boolean.TRUE.equals(discount)
                || featured != null
                || (brand != null && !brand.isBlank())
                || Boolean.TRUE.equals(inStockOnly)
                || minRating != null
                || minPrice != null
                || priceMin != null
                || maxPrice != null
                || priceMax != null
                || hasAnyValue(petSize)
                || hasAnyValue(material)
                || hasAnyValue(color)
                || (petType != null && !petType.isBlank())
                || (lifeStage != null && !lifeStage.isBlank())
                || (collection != null && !collection.isBlank());
    }

    private boolean isExplicitBlank(String value) {
        return value != null && value.isBlank();
    }

    private boolean hasAnyValue(List<String> values) {
        if (values == null || values.isEmpty()) {
            return false;
        }
        for (String value : values) {
            if (value != null && !value.isBlank()) {
                return true;
            }
        }
        return false;
    }
}
