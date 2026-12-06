package com.example.shop.service;

import com.example.shop.controller.ProductController;
import com.example.shop.controller.SearchController;
import com.example.shop.dto.PetProfileResponse;
import com.example.shop.dto.ProductFacetsResponse;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.entity.PetProfile;
import com.example.shop.entity.Product;
import com.example.shop.module.catalog.CatalogModule;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.UserMapper;
import com.example.shop.service.impl.ProductServiceImpl;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Round11BackendPetFeaturesTest {

    @Test
    void petProfileResponseDerivesLifeStageAndAgeMonthsAcrossThresholds() {
        PetProfile junior = new PetProfile();
        junior.setId(1L);
        junior.setName("Mochi");
        junior.setPetType("CAT");
        junior.setBirthday(LocalDate.now().minusMonths(6));

        PetProfile adult = new PetProfile();
        adult.setId(2L);
        adult.setName("Buddy");
        adult.setPetType("DOG");
        adult.setBirthday(LocalDate.now().minusYears(3));

        PetProfile senior = new PetProfile();
        senior.setId(3L);
        senior.setName("Coco");
        senior.setPetType("DOG");
        senior.setBirthday(LocalDate.now().minusYears(8));

        PetProfile undated = new PetProfile();
        undated.setId(4L);
        undated.setName("Pip");
        undated.setPetType("SMALL_PET");

        PetProfileResponse juniorDto = PetProfileResponse.from(junior);
        assertEquals("JUNIOR", juniorDto.getLifeStage());
        assertEquals(6, juniorDto.getAgeMonths());

        PetProfileResponse adultDto = PetProfileResponse.from(adult);
        assertEquals("ADULT", adultDto.getLifeStage());
        assertEquals(36, adultDto.getAgeMonths());

        PetProfileResponse seniorDto = PetProfileResponse.from(senior);
        assertEquals("SENIOR", seniorDto.getLifeStage());
        assertEquals(96, seniorDto.getAgeMonths());

        PetProfileResponse undatedDto = PetProfileResponse.from(undated);
        assertNull(undatedDto.getLifeStage());
        assertNull(undatedDto.getAgeMonths());
    }

    @Test
    @SuppressWarnings("unchecked")
    void petProfileServiceIncludesLifeStageKeywordsInRecommendations() {
        PetProfileMapper petMapper = mock(PetProfileMapper.class);
        ProductService productService = mock(ProductService.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));

        PetProfile seniorDog = new PetProfile();
        seniorDog.setId(10L);
        seniorDog.setUserId(7L);
        seniorDog.setName("Max");
        seniorDog.setPetType("DOG");
        seniorDog.setBreed("Golden Retriever");
        seniorDog.setSize("LARGE");
        seniorDog.setBirthday(LocalDate.now().minusYears(9));

        when(petMapper.findByUserId(eq(7L), anyInt())).thenReturn(List.of(seniorDog));
        Product seniorProduct = new Product();
        seniorProduct.setId(200L);
        seniorProduct.setName("Senior Dog Joint Chews");
        when(productService.findFinderCandidates(any(), eq(6))).thenReturn(List.of(seniorProduct));

        PetProfileService service = new PetProfileService(petMapper, mock(UserMapper.class), productService, runtimeConfig);
        List<Product> result = service.findRecommendationsForPet(7L, 10L, 6);

        assertEquals(1, result.size());
        ArgumentCaptor<List<String>> keywordsCaptor = ArgumentCaptor.forClass(List.class);
        verify(productService).findFinderCandidates(keywordsCaptor.capture(), eq(6));
        List<String> keywords = keywordsCaptor.getValue();
        assertTrue(keywords.contains("dog"));
        assertTrue(keywords.contains("Golden Retriever"));
        assertTrue(keywords.contains("large"));
        assertTrue(keywords.contains("senior"));
    }

    @Test
    void personalizedAndFinderScoringPenalizeIncompatibleSpeciesSizeAndLifeStage() {
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);
        PetProfileMapper petProfileMapper = mock(PetProfileMapper.class);
        RuntimeConfigService runtimeConfig = createRuntimeConfig();

        ProductServiceImpl service = new ProductServiceImpl();
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "categoryRepository", categoryRepository);
        ReflectionTestUtils.setField(service, "petProfileMapper", petProfileMapper);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        PetProfile seniorSmallDog = new PetProfile();
        seniorSmallDog.setId(1L);
        seniorSmallDog.setPetType("DOG");
        seniorSmallDog.setSize("SMALL");
        seniorSmallDog.setBirthday(LocalDate.now().minusYears(9));

        Product matchingSeniorSmallDog = new Product();
        matchingSeniorSmallDog.setId(10L);
        matchingSeniorSmallDog.setName("Small Senior Dog Joint Support Chew");
        matchingSeniorSmallDog.setPrice(new BigDecimal("29.99"));
        matchingSeniorSmallDog.setCategoryId(1L);
        matchingSeniorSmallDog.setStatus("ACTIVE");
        matchingSeniorSmallDog.setStock(20);
        matchingSeniorSmallDog.setSpecificationsMap(Map.of("Species", "Dog", "Life Stage", "Senior", "Pet Size", "Small"));

        Product mismatchedXlCatKitten = new Product();
        mismatchedXlCatKitten.setId(11L);
        mismatchedXlCatKitten.setName("XL Kitten Cat Scratcher Tower");
        mismatchedXlCatKitten.setPrice(new BigDecimal("79.99"));
        mismatchedXlCatKitten.setCategoryId(2L);
        mismatchedXlCatKitten.setStatus("ACTIVE");
        mismatchedXlCatKitten.setStock(20);
        mismatchedXlCatKitten.setSpecificationsMap(Map.of("Species", "Cat", "Life Stage", "Junior", "Pet Size", "XL"));

        when(petProfileMapper.findByUserId(eq(7L), anyInt())).thenReturn(List.of(seniorSmallDog));
        when(productRepository.findPublicKeywordCandidateWindow(anyString(), any(Pageable.class)))
                .thenReturn(List.of(mismatchedXlCatKitten, matchingSeniorSmallDog));
        when(productRepository.findPublicSellableCandidateWindow(any(Pageable.class)))
                .thenReturn(List.of(mismatchedXlCatKitten, matchingSeniorSmallDog));
        when(categoryRepository.findAllById(any())).thenReturn(List.of());

        List<Product> personalized = service.findPersonalizedRecommendations(7L);
        assertEquals(1, personalized.size());
        assertEquals(10L, personalized.get(0).getId());

        List<Product> finder = service.findFinderCandidates(List.of("dog", "small", "senior"), 10);
        assertTrue(!finder.isEmpty());
        assertEquals(10L, finder.get(0).getId());
    }

    @Test
    @SuppressWarnings("unchecked")
    void catalogFacetsComputePetTypesAndLifeStagesWithoutSubstringFalsePositives() {
        ProductRepository productRepository = mock(ProductRepository.class);
        CategoryRepository categoryRepository = mock(CategoryRepository.class);
        RuntimeConfigService runtimeConfig = createRuntimeConfig();

        ProductServiceImpl service = new ProductServiceImpl();
        ReflectionTestUtils.setField(service, "productRepository", productRepository);
        ReflectionTestUtils.setField(service, "categoryRepository", categoryRepository);
        ReflectionTestUtils.setField(service, "runtimeConfig", runtimeConfig);

        Product catalogTrap = new Product();
        catalogTrap.setId(1L);
        catalogTrap.setName("Product Catalog Organizer");
        catalogTrap.setPrice(new BigDecimal("19.99"));
        catalogTrap.setCategoryId(1L);
        catalogTrap.setStatus("ACTIVE");
        catalogTrap.setStock(5);

        Product seniorDog = new Product();
        seniorDog.setId(2L);
        seniorDog.setName("Senior Dog Orthopedic Bed");
        seniorDog.setPrice(new BigDecimal("69.99"));
        seniorDog.setCategoryId(1L);
        seniorDog.setStatus("ACTIVE");
        seniorDog.setStock(8);
        seniorDog.setSpecificationsMap(Map.of("Species", "Dog", "Life Stage", "Senior"));

        Product kittenFood = new Product();
        kittenFood.setId(3L);
        kittenFood.setName("Salmon Wet Food");
        kittenFood.setPrice(new BigDecimal("24.99"));
        kittenFood.setCategoryId(2L);
        kittenFood.setStatus("ACTIVE");
        kittenFood.setStock(10);
        kittenFood.setSpecificationsMap(Map.of("Species", "Cat", "Life Stage", "Kitten"));

        when(productRepository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(catalogTrap, seniorDog, kittenFood), PageRequest.of(0, 1000), 3));
        when(categoryRepository.findAllById(any())).thenReturn(List.of());

        ProductFacetsResponse facets = service.getPublicProductFacets(new ProductListQuery());
        assertEquals(3L, facets.getTotalMatching());
        Map<String, Long> petTypeCounts = facets.getPetTypes().stream()
                .collect(java.util.stream.Collectors.toMap(
                        ProductFacetsResponse.ValueFacetItem::getValue,
                        ProductFacetsResponse.ValueFacetItem::getCount));
        assertEquals(1L, petTypeCounts.get("DOG"));
        assertEquals(1L, petTypeCounts.get("CAT"));

        Map<String, Long> stageCounts = facets.getLifeStages().stream()
                .collect(java.util.stream.Collectors.toMap(
                        ProductFacetsResponse.ValueFacetItem::getValue,
                        ProductFacetsResponse.ValueFacetItem::getCount));
        assertEquals(1L, stageCounts.get("SENIOR"));
        assertEquals(1L, stageCounts.get("JUNIOR"));
    }

    @Test
    void productAndSearchControllersForwardPetTypeAndLifeStageFilters() {
        ProductService productService = mock(ProductService.class);
        ProductController productController = new ProductController();
        ReflectionTestUtils.setField(productController, "productService", productService);

        when(productService.findPublicProductPage(any(ProductListQuery.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 24), 0));
        when(productService.getPublicProductFacets(any(ProductListQuery.class)))
                .thenReturn(ProductFacetsResponse.empty());

        ResponseEntity<?> listResp = productController.getAllProducts(
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, "CAT", "SENIOR", null, null, 0, 24, null);
        assertEquals(200, listResp.getStatusCodeValue());

        ArgumentCaptor<ProductListQuery> productQueryCaptor = ArgumentCaptor.forClass(ProductListQuery.class);
        verify(productService).findPublicProductPage(productQueryCaptor.capture());
        assertEquals("CAT", productQueryCaptor.getValue().getPetType());
        assertEquals("SENIOR", productQueryCaptor.getValue().getLifeStage());

        CatalogModule catalogModule = mock(CatalogModule.class);
        when(catalogModule.findPublicProductPage(any(ProductListQuery.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 24), 0));
        when(catalogModule.getPublicProductFacets(any(ProductListQuery.class)))
                .thenReturn(ProductFacetsResponse.empty());
        SearchController searchController = new SearchController(catalogModule);

        assertThrows(ResponseStatusException.class, () -> searchController.searchProducts(
                "   ", null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null, 0, 24, null));

        ResponseEntity<?> searchOk = searchController.searchProducts(
                "   ", null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, "DOG", "JUNIOR", null, 0, 24, null);
        assertEquals(200, searchOk.getStatusCodeValue());

        ArgumentCaptor<ProductListQuery> searchQueryCaptor = ArgumentCaptor.forClass(ProductListQuery.class);
        verify(catalogModule).findPublicProductPage(searchQueryCaptor.capture());
        assertEquals("DOG", searchQueryCaptor.getValue().getPetType());
        assertEquals("JUNIOR", searchQueryCaptor.getValue().getLifeStage());

        ResponseEntity<ProductFacetsResponse> facetsOk = searchController.searchProductFacets(
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, "SMALL_PET", "ADULT", null);
        assertEquals(200, facetsOk.getStatusCodeValue());
        ArgumentCaptor<ProductListQuery> facetCaptor = ArgumentCaptor.forClass(ProductListQuery.class);
        verify(catalogModule).getPublicProductFacets(facetCaptor.capture());
        assertEquals("SMALL_PET", facetCaptor.getValue().getPetType());
        assertEquals("ADULT", facetCaptor.getValue().getLifeStage());
    }

    private RuntimeConfigService createRuntimeConfig() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getLong(anyString(), anyLong())).thenAnswer(inv -> inv.getArgument(1));
        return runtimeConfig;
    }
}
