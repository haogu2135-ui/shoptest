package com.example.shop.service;

import com.example.shop.dto.SavedCartItemResponse;
import com.example.shop.entity.Product;
import com.example.shop.entity.SavedCartItem;
import com.example.shop.module.cart.CartModule;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SavedCartItemRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyIterable;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SavedCartItemServiceTest {
    private SavedCartItemRepository savedCartItemRepository;
    private ProductRepository productRepository;
    private ProductVariantService productVariantService;
    private CartModule cartService;
    private RuntimeConfigService runtimeConfig;
    private SavedCartItemService service;

    @BeforeEach
    void setUp() {
        savedCartItemRepository = mock(SavedCartItemRepository.class);
        productRepository = mock(ProductRepository.class);
        productVariantService = mock(ProductVariantService.class);
        cartService = mock(CartModule.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("cart.saved.max-items-per-user", 50)).thenReturn(50);
        when(runtimeConfig.getInt("cart.max-quantity-per-line", 99)).thenReturn(99);
        when(runtimeConfig.getInt("cart.selected-specs-max-chars", 2000)).thenReturn(2000);
        service = new SavedCartItemService(
                savedCartItemRepository,
                productRepository,
                productVariantService,
                cartService,
                runtimeConfig);
    }

    @Test
    void getSavedItemsBatchHydratesLiveEffectivePriceStockStatusAndVariantImage() {
        SavedCartItem activeItem = new SavedCartItem();
        activeItem.setId(1L);
        activeItem.setUserId(7L);
        activeItem.setProductId(10L);
        activeItem.setQuantity(2);
        activeItem.setSelectedSpecs("{\"Color\":\"Red\"}");

        SavedCartItem missingItem = new SavedCartItem();
        missingItem.setId(2L);
        missingItem.setUserId(7L);
        missingItem.setProductId(999L);
        missingItem.setQuantity(1);

        Product promoProduct = new Product();
        promoProduct.setId(10L);
        promoProduct.setName("Dog Bed");
        promoProduct.setStatus("ACTIVE");
        promoProduct.setPrice(new BigDecimal("499.00"));
        promoProduct.setLimitedTimePrice(new BigDecimal("349.00"));
        promoProduct.setLimitedTimeStartAt(LocalDateTime.now().minusHours(1));
        promoProduct.setLimitedTimeEndAt(LocalDateTime.now().plusHours(4));
        promoProduct.setStock(8);
        promoProduct.setImageUrl("https://cdn.example.com/parent.jpg");

        when(savedCartItemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(7L))
                .thenReturn(List.of(activeItem, missingItem));
        when(productRepository.findAllById(anyIterable())).thenReturn(List.of(promoProduct));
        when(productVariantService.findSelectedVariant(promoProduct, "{\"Color\":\"Red\"}"))
                .thenReturn(Optional.of(Map.of("imageUrl", "https://cdn.example.com/red.jpg")));
        when(productVariantService.resolvePrice(promoProduct, "{\"Color\":\"Red\"}"))
                .thenReturn(new BigDecimal("349.00"));
        when(productVariantService.resolveStock(promoProduct, "{\"Color\":\"Red\"}")).thenReturn(5);

        List<SavedCartItemResponse> responses = service.getSavedItems(7L);

        assertEquals(2, responses.size());
        SavedCartItemResponse hydrated = responses.get(0);
        assertEquals("Dog Bed", hydrated.getProductName());
        assertEquals("https://cdn.example.com/red.jpg", hydrated.getImageUrl());
        assertEquals(new BigDecimal("349.00"), hydrated.getEffectivePrice());
        assertEquals(new BigDecimal("349.00"), hydrated.getPrice());
        assertEquals(5, hydrated.getStock());
        assertEquals("ACTIVE", hydrated.getProductStatus());

        SavedCartItemResponse missing = responses.get(1);
        assertEquals("Unavailable product", missing.getProductName());
        assertEquals("INACTIVE", missing.getProductStatus());
        assertEquals(0, missing.getStock());

        verify(productRepository, times(1)).findAllById(anyIterable());
        verify(productRepository, never()).findById(any());
    }

    @Test
    void saveItemHashesSpecsAndMergesQuantityWhenAlreadySaved() {
        Product product = activeProduct(10L, "Harness", "299.00", 12);
        String specs = "{\"Size\":\"M\"}";
        String hash = SavedCartItemService.hashSelectedSpecs(specs);
        assertEquals(64, hash.length());
        assertEquals("", SavedCartItemService.hashSelectedSpecs(null));
        assertNotEquals(hash, SavedCartItemService.hashSelectedSpecs("{\"Size\":\"L\"}"));

        SavedCartItem existing = new SavedCartItem();
        existing.setId(5L);
        existing.setUserId(7L);
        existing.setProductId(10L);
        existing.setQuantity(2);
        existing.setSelectedSpecs(specs);
        existing.setSelectedSpecsHash(hash);

        when(productRepository.findById(10L)).thenReturn(Optional.of(product));
        when(productVariantService.normalizeSpecs(specs)).thenReturn(specs);
        when(productVariantService.resolvePrice(product, specs)).thenReturn(new BigDecimal("299.00"));
        when(productVariantService.resolveStock(product, specs)).thenReturn(12);
        when(savedCartItemRepository.findByUserIdAndProductIdAndSelectedSpecsHash(7L, 10L, hash))
                .thenReturn(Optional.of(existing));
        when(savedCartItemRepository.save(any(SavedCartItem.class))).thenAnswer(inv -> inv.getArgument(0));

        SavedCartItemResponse response = service.saveItem(7L, 10L, 3, specs);

        assertEquals(5, response.getQuantity());
        assertEquals(new BigDecimal("299.00"), response.getEffectivePrice());
        verify(savedCartItemRepository).save(existing);
    }

    @Test
    void saveItemRecoversFromConcurrentDuplicateInsert() {
        Product product = activeProduct(10L, "Bowl", "99.00", 0);
        SavedCartItem raced = new SavedCartItem();
        raced.setId(8L);
        raced.setUserId(7L);
        raced.setProductId(10L);
        raced.setQuantity(1);
        raced.setSelectedSpecsHash("");

        when(productRepository.findById(10L)).thenReturn(Optional.of(product));
        when(productVariantService.normalizeSpecs(null)).thenReturn(null);
        when(productVariantService.resolvePrice(product, null)).thenReturn(new BigDecimal("99.00"));
        when(productVariantService.resolveStock(product, null)).thenReturn(0);
        when(savedCartItemRepository.findByUserIdAndProductIdAndSelectedSpecsHash(7L, 10L, ""))
                .thenReturn(Optional.empty(), Optional.of(raced));
        when(savedCartItemRepository.countByUserId(7L)).thenReturn(0L);
        when(savedCartItemRepository.save(any(SavedCartItem.class)))
                .thenThrow(new DataIntegrityViolationException("uk_saved_cart_user_product_specs"))
                .thenAnswer(inv -> inv.getArgument(0));

        SavedCartItemResponse response = service.saveItem(7L, 10L, 2, null);

        assertEquals(3, response.getQuantity());
        assertEquals(0, response.getStock());
    }

    @Test
    void syncItemsEnforcesFiftyCapAndBatchLoadsProducts() {
        List<SavedCartItemService.SavedItemInput> oversized = new ArrayList<>();
        for (int i = 0; i < 51; i++) {
            SavedCartItemService.SavedItemInput input = new SavedCartItemService.SavedItemInput();
            input.setProductId((long) (i + 1));
            input.setQuantity(1);
            oversized.add(input);
        }

        IllegalArgumentException capError = assertThrows(
                IllegalArgumentException.class,
                () -> service.syncItems(7L, oversized));
        assertTrue(capError.getMessage().contains("50"));

        Product active = activeProduct(10L, "Leash", "120.00", 4);
        Product inactive = activeProduct(11L, "Old Leash", "120.00", 4);
        inactive.setStatus("INACTIVE");

        SavedCartItemService.SavedItemInput validInput = new SavedCartItemService.SavedItemInput();
        validInput.setProductId(10L);
        validInput.setQuantity(2);
        SavedCartItemService.SavedItemInput inactiveInput = new SavedCartItemService.SavedItemInput();
        inactiveInput.setProductId(11L);
        inactiveInput.setQuantity(1);

        when(productRepository.findAllById(anyIterable())).thenReturn(List.of(active, inactive));
        when(savedCartItemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(7L))
                .thenReturn(List.of(), List.of());
        when(productVariantService.normalizeSpecs(null)).thenReturn(null);
        when(savedCartItemRepository.save(any(SavedCartItem.class))).thenAnswer(inv -> inv.getArgument(0));

        service.syncItems(7L, List.of(validInput, inactiveInput));

        ArgumentCaptor<SavedCartItem> captor = ArgumentCaptor.forClass(SavedCartItem.class);
        verify(savedCartItemRepository, times(1)).save(captor.capture());
        assertEquals(10L, captor.getValue().getProductId());
        assertEquals(2, captor.getValue().getQuantity());
        verify(productRepository, never()).findById(any());
    }

    @Test
    void moveToCartAddsToCartBeforeDeletingAndPreservesSavedItemOnStockFailure() {
        SavedCartItem saved = new SavedCartItem();
        saved.setId(33L);
        saved.setUserId(7L);
        saved.setProductId(10L);
        saved.setQuantity(3);
        saved.setSelectedSpecs("{\"Color\":\"Blue\"}");

        when(savedCartItemRepository.findByIdAndUserId(33L, 7L)).thenReturn(Optional.of(saved));
        doThrow(new IllegalStateException("Insufficient stock for product: Collar"))
                .when(cartService).addToCart(7L, 10L, 3, "{\"Color\":\"Blue\"}");

        IllegalStateException stockError = assertThrows(
                IllegalStateException.class,
                () -> service.moveToCart(7L, 33L));
        assertTrue(stockError.getMessage().contains("Insufficient stock"));
        verify(savedCartItemRepository, never()).delete(any());

        // Succeeds when stock is available
        CartModule succeedingCart = mock(CartModule.class);
        SavedCartItemService succeedingService = new SavedCartItemService(
                savedCartItemRepository, productRepository, productVariantService, succeedingCart, runtimeConfig);
        when(savedCartItemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(7L)).thenReturn(List.of());

        List<SavedCartItemResponse> remaining = succeedingService.moveToCart(7L, 33L);

        assertTrue(remaining.isEmpty());
        verify(succeedingCart).addToCart(7L, 10L, 3, "{\"Color\":\"Blue\"}");
        verify(savedCartItemRepository).delete(saved);
        verify(savedCartItemRepository).flush();
    }

    @Test
    void moveToCartThrowsNotFoundWhenMissingOrOwnedByAnotherUser() {
        when(savedCartItemRepository.findByIdAndUserId(99L, 7L)).thenReturn(Optional.empty());

        ResponseStatusException error = assertThrows(
                ResponseStatusException.class,
                () -> service.moveToCart(7L, 99L));
        assertEquals(HttpStatus.NOT_FOUND, error.getStatus());
        verify(cartService, never()).addToCart(any(), any(), any(), any());
    }

    @Test
    void removeSavedItemDeletesScopedToOwner() {
        service.removeSavedItem(7L, 42L);
        verify(savedCartItemRepository).deleteByIdAndUserId(42L, 7L);
    }

    private Product activeProduct(Long id, String name, String price, int stock) {
        Product p = new Product();
        p.setId(id);
        p.setName(name);
        p.setStatus("ACTIVE");
        p.setPrice(new BigDecimal(price));
        p.setStock(stock);
        return p;
    }
}
