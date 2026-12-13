package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.entity.Product;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.ProductService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.data.domain.PageImpl;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ProductControllerPaginationTest {

    private final ProductService productService = mock(ProductService.class);
    private final ProductController controller = new ProductController();
    private final MockMvc mockMvc;

    ProductControllerPaginationTest() {
        ReflectionTestUtils.setField(controller, "productService", productService);
        this.mockMvc = MockMvcBuilders
                .standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();
    }

    @Test
    void publicProductListRejectsNegativePage() throws Exception {
        mockMvc.perform(get("/products").param("page", "-1").param("size", "24"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("page must be greater than or equal to 0"));

        verify(productService, never()).findPublicProductPage(any());
    }

    @Test
    void publicProductListRejectsZeroSize() throws Exception {
        mockMvc.perform(get("/products").param("page", "0").param("size", "0"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("size must be greater than or equal to 1"));

        verify(productService, never()).findPublicProductPage(any());
    }

    @Test
    void publicProductListRejectsOversizedPage() throws Exception {
        mockMvc.perform(get("/products").param("page", "0").param("size", "101"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("size must be less than or equal to 100"));

        verify(productService, never()).findPublicProductPage(any());
    }

    @Test
    void publicProductListUsesDefaultBoundedPageSize() throws Exception {
        when(productService.findPublicProductPage(any())).thenReturn(new PageImpl<>(List.of()));

        mockMvc.perform(get("/products"))
                .andExpect(status().isOk());

        ArgumentCaptor<ProductListQuery> captor = ArgumentCaptor.forClass(ProductListQuery.class);
        verify(productService).findPublicProductPage(captor.capture());
        assertEquals(0, captor.getValue().getPage());
        assertEquals(24, captor.getValue().getSize());
    }

    @Test
    void publicProductListPassesCategoryChildrenScope() throws Exception {
        when(productService.findPublicProductPage(any())).thenReturn(new PageImpl<>(List.of()));

        mockMvc.perform(get("/products")
                        .param("categoryId", "10")
                        .param("includeChildren", "false"))
                .andExpect(status().isOk());

        ArgumentCaptor<ProductListQuery> captor = ArgumentCaptor.forClass(ProductListQuery.class);
        verify(productService).findPublicProductPage(captor.capture());
        assertEquals(10L, captor.getValue().getCategoryId());
        assertEquals(Boolean.FALSE, captor.getValue().getIncludeChildren());
    }

    @Test
    void publicProductListAcceptsSearchAliasForLiveApiCompatibility() throws Exception {
        when(productService.findPublicProductPage(any())).thenReturn(new PageImpl<>(List.of()));

        mockMvc.perform(get("/products").param("search", "feeder"))
                .andExpect(status().isOk());

        ArgumentCaptor<ProductListQuery> captor = ArgumentCaptor.forClass(ProductListQuery.class);
        verify(productService).findPublicProductPage(captor.capture());
        assertEquals("feeder", captor.getValue().getKeyword());
    }

    @Test
    void publicProductListRejectsOversizedFilterPayload() throws Exception {
        mockMvc.perform(get("/products")
                        .param("keyword", "x".repeat(121)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("keyword must be 120 characters or fewer"));

        verify(productService, never()).findPublicProductPage(any());
    }

    @Test
    void publicCatalogIncludesOnlyStorefrontTranslations() throws Exception {
        com.example.shop.entity.Product product = new com.example.shop.entity.Product();
        product.setId(9L);
        product.setName("Harness");
        product.setSpecificationsMap(Map.of(
                "i18n.es.name", " Arnes ", "i18n.zh.description", "Lightweight",
                "i18n.en.brand", "Trail", "i18n.es.detailContent", "Full detail",
                "i18n.internal.name", "Draft", "i18n.zh.name", "  "));
        when(productService.findPublicProductPage(any())).thenReturn(new PageImpl<>(List.of(product)));

        mockMvc.perform(get("/products"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].name").value("Harness"))
                .andExpect(jsonPath("$.items[0].localizedContent.es.name").value("Arnes"))
                .andExpect(jsonPath("$.items[0].localizedContent.zh.description").value("Lightweight"))
                .andExpect(jsonPath("$.items[0].localizedContent.en.brand").value("Trail"))
                .andExpect(jsonPath("$.items[0].localizedContent.es.detailContent").doesNotExist())
                .andExpect(jsonPath("$.items[0].localizedContent.internal").doesNotExist())
                .andExpect(jsonPath("$.items[0].localizedContent.zh.name").doesNotExist())
                .andExpect(jsonPath("$.items[0].specifications").isEmpty())
                .andExpect(jsonPath("$.items[0].i18n").doesNotExist());
    }

    @Test
    void publicProductListUsesLightweightItemsInsteadOfDetailPayload() throws Exception {
        com.example.shop.entity.Product product = new com.example.shop.entity.Product();
        product.setId(9L);
        product.setName("Harness");
        product.setPrice(new java.math.BigDecimal("75.00"));
        product.setOriginalPrice(new java.math.BigDecimal("100.00"));
        product.setDiscount(47);
        product.setStock(8);
        product.setCategoryId(3L);
        product.setDescription("Everyday harness");
        product.setSpecificationsMap(Map.of(
                "options.Size", "Small,Medium",
                "bundle.enabled", "true",
                "bundle.price", "15.99",
                "bundle.items", "[{\"name\":\"Leash\",\"quantity\":1}]",
                "Material", "Nylon"
        ));
        product.setVariantsList(List.of(Map.of(
                "sku", "HARNESS-S",
                "price", "19.99",
                "stock", 4,
                "options", Map.of("Size", "Small")
        )));
        product.setDetailContentList(List.of(Map.of("type", "text", "content", "Long detail block")));
        product.setWarranty("Long warranty text");
        product.setShipping("Ships tomorrow");
        when(productService.findPublicProductPage(any())).thenReturn(new PageImpl<>(List.of(product)));

        mockMvc.perform(get("/products").param("page", "0").param("size", "24"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(9))
                .andExpect(jsonPath("$.items[0].discount").value(25))
                .andExpect(jsonPath("$.items[0].effectiveDiscountPercent").value(25))
                .andExpect(jsonPath("$.items[0].specifications.Material").value("Nylon"))
                .andExpect(jsonPath("$.items[0].optionGroups[0].name").value("Size"))
                .andExpect(jsonPath("$.items[0].optionGroups[0].values[0]").value("Small"))
                .andExpect(jsonPath("$.items[0].variants[0].sku").value("HARNESS-S"))
                .andExpect(jsonPath("$.items[0].bundle.enabled").value(true))
                .andExpect(jsonPath("$.items[0].detailContent").doesNotExist())
                .andExpect(jsonPath("$.items[0].localizedContent").doesNotExist())
                .andExpect(jsonPath("$.items[0].specificationItems").doesNotExist())
                .andExpect(jsonPath("$.items[0].i18n").doesNotExist())
                .andExpect(jsonPath("$.items[0].warranty").doesNotExist())
                .andExpect(jsonPath("$.items[0].shipping").doesNotExist())
                .andExpect(jsonPath("$.items[0].status").doesNotExist());
    }

    @Test
    void productDetailStillReturnsRichPublicPayload() throws Exception {
        Product product = new Product();
        product.setId(9L);
        product.setName("Harness");
        product.setPrice(new java.math.BigDecimal("19.99"));
        product.setStock(8);
        product.setCategoryId(3L);
        product.setDetailContentList(List.of(Map.of("type", "text", "content", "Long detail block")));
        product.setWarranty("Long warranty text");
        product.setShipping("Ships tomorrow");
        when(productService.findPublicById(9L)).thenReturn(java.util.Optional.of(product));

        mockMvc.perform(get("/products/9"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(9))
                .andExpect(jsonPath("$.detailContent[0].content").value("Long detail block"))
                .andExpect(jsonPath("$.warranty").value("Long warranty text"))
                .andExpect(jsonPath("$.shipping").value("Ships tomorrow"));
    }

    @Test
    void productCollectionEndpointsOmitDetailOnlyFields() throws Exception {
        Product product = productWithDetailOnlyFields();
        when(productService.findPublicFeaturedProducts(anyInt())).thenReturn(List.of(product));
        when(productService.findPersonalizedRecommendations(7L)).thenReturn(List.of(product));
        when(productService.findAddOnCandidates(isNull(), isNull(), eq(3))).thenReturn(List.of(product));
        when(productService.findFinderCandidates(anyList(), anyInt())).thenReturn(List.of(product));
        when(productService.findPublicByIds(anyList())).thenReturn(List.of(product));
        when(productService.findPublicById(9L)).thenReturn(Optional.of(product));
        when(productService.findRelatedProducts(9L, 3L)).thenReturn(List.of(product));

        assertListPayloadHasNoDetailFields(mockMvc.perform(get("/products/featured")));
        assertListPayloadHasNoDetailFields(mockMvc.perform(get("/products/personalized-recommendations")
                .principal(new UsernamePasswordAuthenticationToken(
                        new UserDetailsImpl(7L, "customer", "customer@example.com", "ACTIVE", "password", List.of()),
                        null,
                        List.of()))));
        assertListPayloadHasNoDetailFields(mockMvc.perform(get("/products/add-on-candidates")));
        assertListPayloadHasNoDetailFields(mockMvc.perform(get("/products/finder-candidates").param("keywords", "feeder")));
        assertListPayloadHasNoDetailFields(mockMvc.perform(get("/products/by-ids").param("ids", "9")));
        assertListPayloadHasNoDetailFields(mockMvc.perform(get("/products/9/recommendations")));
    }

    @Test
    void createProductStripsClientSuppliedIdBeforeSaving() throws Exception {
        ProductService writeService = mock(ProductService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_WRITE_PERMISSION)).thenReturn(true);
        Product saved = new Product();
        saved.setId(55L);
        saved.setName("Harness");
        saved.setStatus("ACTIVE");
        when(writeService.save(any(Product.class))).thenReturn(saved);

        ProductController writeController = new ProductController();
        ReflectionTestUtils.setField(writeController, "productService", writeService);
        ReflectionTestUtils.setField(writeController, "adminRoleService", adminRoleService);
        ReflectionTestUtils.setField(writeController, "auditLogService", auditLogService);
        MockMvc writeMvc = MockMvcBuilders.standaloneSetup(writeController)
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();

        UserDetailsImpl admin = new UserDetailsImpl(
                1L, "admin", "admin@example.com", "ACTIVE", "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        writeMvc.perform(post("/products")
                        .principal(new UsernamePasswordAuthenticationToken(admin, null, admin.getAuthorities()))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"id\":999,\"name\":\"Harness\",\"price\":19.99,\"stock\":10,\"categoryId\":3,\"status\":\"ACTIVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(55));

        ArgumentCaptor<Product> captor = ArgumentCaptor.forClass(Product.class);
        verify(writeService).save(captor.capture());
        assertNull(captor.getValue().getId());
    }

    private Product productWithDetailOnlyFields() {
        Product product = new Product();
        product.setId(9L);
        product.setName("Harness");
        product.setDescription("Everyday harness");
        product.setPrice(new java.math.BigDecimal("19.99"));
        product.setStock(8);
        product.setCategoryId(3L);
        product.setDetailContentList(List.of(Map.of("type", "text", "content", "Long detail block")));
        product.setWarranty("Long warranty text");
        product.setShipping("Ships tomorrow");
        return product;
    }

    private void assertListPayloadHasNoDetailFields(org.springframework.test.web.servlet.ResultActions result) throws Exception {
        result.andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(9))
                .andExpect(jsonPath("$[0].detailContent").doesNotExist())
                .andExpect(jsonPath("$[0].localizedContent").doesNotExist())
                .andExpect(jsonPath("$[0].specificationItems").doesNotExist())
                .andExpect(jsonPath("$[0].i18n").doesNotExist())
                .andExpect(jsonPath("$[0].warranty").doesNotExist())
                .andExpect(jsonPath("$[0].shipping").doesNotExist())
                .andExpect(jsonPath("$[0].status").doesNotExist());
    }
}
