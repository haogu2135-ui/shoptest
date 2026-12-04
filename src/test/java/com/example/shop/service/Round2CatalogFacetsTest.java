package com.example.shop.service;

import com.example.shop.controller.ProductController;
import com.example.shop.dto.ProductFacetsResponse;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.entity.Product;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.service.impl.ProductServiceImpl;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round2CatalogFacetsTest {

    @Test
    @SuppressWarnings("unchecked")
    void computesBoundedCachedProductFacetsAndInvalidatesOnProductSave() {
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getLong("product.search-cache-ttl-ms", 30000)).thenReturn(30000L);
        when(runtimeConfig.getInt("product.search-cache-max-entries", 80)).thenReturn(80);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getLong(anyString(), anyLong())).thenAnswer(inv -> inv.getArgument(1));

        ProductServiceImpl service = new ProductServiceImpl();
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "categoryRepository", categoryRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Product p1 = new Product();
        p1.setId(1L);
        p1.setName("PawJoy Cotton Vest");
        p1.setBrand("PawJoy");
        p1.setPrice(new BigDecimal("49.00"));
        p1.setDiscount(10);
        p1.setStock(12);
        p1.setCategoryId(2L);
        p1.setStatus("ACTIVE");
        p1.setAverageRating(new BigDecimal("4.6"));
        p1.setSpecificationsMap(Map.of(
                "Pet Size", "M, L",
                "Material", "Cotton",
                "Color", "Blue/Red"));

        Product p2 = new Product();
        p2.setId(2L);
        p2.setName("TailCo Nylon Leash");
        p2.setBrand("TailCo");
        p2.setPrice(new BigDecimal("25.00"));
        p2.setStock(0);
        p2.setCategoryId(2L);
        p2.setStatus("ACTIVE");
        p2.setAverageRating(new BigDecimal("3.4"));
        p2.setSpecificationsMap(Map.of(
                "Size", "M",
                "Material", "Nylon",
                "Color", "Blue"));

        when(productRepository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(p1, p2), PageRequest.of(0, 1000), 2));

        ProductListQuery query = new ProductListQuery();
        query.setKeyword("harness");

        ProductFacetsResponse first = service.getPublicProductFacets(query);
        ProductFacetsResponse second = service.getPublicProductFacets(query);

        assertEquals(2L, first.getTotalMatching());
        assertEquals(0, new BigDecimal("25.00").compareTo(first.getMinPrice()));
        assertEquals(0, new BigDecimal("44.10").compareTo(first.getMaxPrice()));
        assertEquals(1L, first.getInStockCount());
        assertEquals(1L, first.getDiscountCount());
        assertEquals(2, first.getBrands().size());
        assertEquals("M", first.getPetSizes().get(0).getValue());
        assertEquals(2L, first.getPetSizes().get(0).getCount());
        assertEquals("Blue", first.getColors().get(0).getValue());
        assertEquals(2L, first.getColors().get(0).getCount());
        assertEquals(1L, first.getRatingThresholds().get("4"));
        assertEquals(2L, first.getRatingThresholds().get("3"));
        assertNotNull(second);
        verify(productRepository, times(1)).findAll(any(Specification.class), any(Pageable.class));

        when(productRepository.save(any(Product.class))).thenReturn(p1);
        service.save(p1);
        service.getPublicProductFacets(query);
        verify(productRepository, times(2)).findAll(any(Specification.class), any(Pageable.class));
    }

    @Test
    void productControllerFacetsEndpointDelegatesToService() {
        ProductService productService = mock(ProductService.class);
        ProductController controller = new ProductController();
        ReflectionTestUtils.setField(controller, "productService", productService);

        ProductFacetsResponse facets = ProductFacetsResponse.empty();
        when(productService.getPublicProductFacets(any(ProductListQuery.class))).thenReturn(facets);

        ResponseEntity<ProductFacetsResponse> response = controller.getProductFacets(
                "bowl", null, null, 3L, true, null, null, null, true,
                null, null, null, null, null, null, null, null, null, null);

        assertEquals(200, response.getStatusCodeValue());
        verify(productService).getPublicProductFacets(any(ProductListQuery.class));
    }

    @Test
    void securityConfigGuardsMeHistoryRoutesAndPermitsSearchFacets() throws Exception {
        String source = Files.readString(Path.of("src/main/java/com/example/shop/config/SecurityConfig.java"), StandardCharsets.UTF_8);
        assertTrue(source.contains("\"/search/facets\""));
        assertTrue(source.contains(".antMatchers(HttpMethod.GET, \"/reviews/me\").authenticated()"));
        assertTrue(source.contains(".antMatchers(HttpMethod.GET, \"/product-questions/me\").authenticated()"));
    }
}
