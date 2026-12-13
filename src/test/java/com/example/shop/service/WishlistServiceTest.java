package com.example.shop.service;

import com.example.shop.dto.BrowsingHistoryResponse;
import com.example.shop.entity.BrowsingHistory;
import com.example.shop.entity.Product;
import com.example.shop.entity.Wishlist;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.WishlistMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DuplicateKeyException;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.StreamSupport;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class WishlistServiceTest {
    private WishlistMapper wishlistMapper;
    private ProductRepository productRepository;
    private WishlistService service;

    @BeforeEach
    void setUp() {
        wishlistMapper = mock(WishlistMapper.class);
        productRepository = mock(ProductRepository.class);
        service = new WishlistService(wishlistMapper, productRepository);
    }

    @Test
    void wishlistAndHistoryOnlyPromptForOffersPresentOnTheProductPage() {
        Product valid = product(10L);
        valid.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.items", "A+B", "bundle.price", "10"));
        Product invalid = product(20L);
        invalid.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.items", "[]", "bundle.price", "10"));
        when(wishlistMapper.findByUserId(7L, 500)).thenReturn(List.of(wishlist(10L), wishlist(20L)));
        when(productRepository.findAllById(any())).thenReturn(List.of(valid, invalid));
        List<Wishlist> result = service.getWishlist(7L);
        assertTrue(result.get(0).getRequiresSelection());
        assertFalse(result.get(1).getRequiresSelection());
        assertTrue(BrowsingHistoryResponse.from(new BrowsingHistory(), valid).isRequiresSelection());
        assertFalse(BrowsingHistoryResponse.from(new BrowsingHistory(), invalid).isRequiresSelection());
    }

    @Test
    void getWishlistLoadsProductsInOneBatchForSelectionRequirements() {
        Wishlist simple = wishlist(10L);
        Wishlist configurable = wishlist(20L);
        Wishlist variant = wishlist(30L);
        Wishlist missingProduct = wishlist(40L);
        when(wishlistMapper.findByUserId(7L, 500)).thenReturn(List.of(simple, configurable, variant, missingProduct));

        Product simpleProduct = product(10L);
        Product configurableProduct = product(20L);
        configurableProduct.setSpecificationsMap(Map.of("options.Size", "Small,Medium"));
        Product variantProduct = product(30L);
        variantProduct.setVariantsList(List.of(Map.of("sku", "SKU-30")));
        when(productRepository.findAllById(any())).thenReturn(List.of(simpleProduct, configurableProduct, variantProduct));

        List<Wishlist> result = service.getWishlist(7L);

        assertFalse(result.get(0).getRequiresSelection());
        assertTrue(result.get(1).getRequiresSelection());
        assertTrue(result.get(2).getRequiresSelection());
        assertFalse(result.get(3).getRequiresSelection());
        ArgumentCaptor<Iterable<Long>> idsCaptor = ArgumentCaptor.forClass(Iterable.class);
        verify(productRepository).findAllById(idsCaptor.capture());
        Set<Long> loadedIds = iterableToSet(idsCaptor.getValue());
        assertEquals(Set.of(10L, 20L, 30L, 40L), loadedIds);
        verify(wishlistMapper).findByUserId(7L, 500);
        verify(productRepository, never()).findById(any());
    }

    @Test
    void getWishlistSkipsProductLookupWhenThereAreNoProductIds() {
        Wishlist item = wishlist(null);
        when(wishlistMapper.findByUserId(7L, 500)).thenReturn(List.of(item));

        List<Wishlist> result = service.getWishlist(7L);

        assertFalse(result.get(0).getRequiresSelection());
        verify(wishlistMapper).findByUserId(7L, 500);
        verify(productRepository, never()).findAllById(any());
        verify(productRepository, never()).findById(any());
    }

    @Test
    void addRejectsMissingProductBeforeInsert() {
        when(productRepository.findById(99L)).thenReturn(Optional.empty());

        IllegalArgumentException error = assertThrows(IllegalArgumentException.class,
                () -> service.addToWishlist(7L, 99L));

        assertEquals("Product not found", error.getMessage());
        verify(wishlistMapper, never()).insert(any(Wishlist.class));
    }

    @Test
    void addRejectsInactiveProductBeforeInsert() {
        Product product = product(10L);
        product.setStatus("INACTIVE");
        when(productRepository.findById(10L)).thenReturn(Optional.of(product));

        IllegalStateException error = assertThrows(IllegalStateException.class,
                () -> service.addToWishlist(7L, 10L));

        assertEquals("Product is not available for wishlist", error.getMessage());
        verify(wishlistMapper, never()).insert(any(Wishlist.class));
    }

    @Test
    void addTreatsConcurrentDuplicateInsertAsIdempotent() {
        when(productRepository.findById(10L)).thenReturn(Optional.of(product(10L)));
        when(wishlistMapper.insert(any(Wishlist.class))).thenThrow(new DuplicateKeyException("duplicate"));

        assertDoesNotThrow(() -> service.addToWishlist(7L, 10L));

        verify(wishlistMapper, times(1)).findByUserAndProduct(7L, 10L);
        verify(productRepository).findById(10L);
        verify(wishlistMapper).insert(any(Wishlist.class));
    }

    @Test
    void addSetsCreatedAndUpdatedTimestampsBeforeInsert() {
        when(productRepository.findById(10L)).thenReturn(Optional.of(product(10L)));

        service.addToWishlist(7L, 10L);

        ArgumentCaptor<Wishlist> wishlistCaptor = ArgumentCaptor.forClass(Wishlist.class);
        verify(wishlistMapper).insert(wishlistCaptor.capture());
        Wishlist inserted = wishlistCaptor.getValue();
        assertEquals(7L, inserted.getUserId());
        assertEquals(10L, inserted.getProductId());
        assertTrue(inserted.getCreatedAt() != null);
        assertEquals(inserted.getCreatedAt(), inserted.getUpdatedAt());
    }

    @Test
    void addSkipsProductLookupWhenAlreadyWishlisted() {
        when(wishlistMapper.findByUserAndProduct(7L, 10L)).thenReturn(wishlist(10L));

        assertTrue(service.addToWishlist(7L, 10L));

        verify(productRepository, never()).findById(eq(10L));
        verify(wishlistMapper, never()).insert(any(Wishlist.class));
    }

    @Test
    void toggleAddsWithoutRepeatingTheAlreadyWishlistedCheck() {
        when(productRepository.findById(10L)).thenReturn(Optional.of(product(10L)));

        assertTrue(service.toggleWishlist(7L, 10L));

        verify(wishlistMapper, times(1)).findByUserAndProduct(7L, 10L);
        verify(productRepository).findById(10L);
        verify(wishlistMapper).countByUserId(7L);
        verify(wishlistMapper).insert(any(Wishlist.class));
    }

    @Test
    void toggleRemovesAndReturnsFalseWithoutLoadingProductOrCount() {
        when(wishlistMapper.findByUserAndProduct(7L, 10L)).thenReturn(wishlist(10L));

        assertFalse(service.toggleWishlist(7L, 10L));

        verify(wishlistMapper).findByUserAndProduct(7L, 10L);
        verify(wishlistMapper).deleteByUserAndProduct(7L, 10L);
        verify(productRepository, never()).findById(any());
        verify(wishlistMapper, never()).countByUserId(any());
        verify(wishlistMapper, never()).insert(any(Wishlist.class));
    }

    @Test
    void removeDeletesWishlistRowByUserAndProductForToggleSemantics() {
        service.removeFromWishlist(7L, 10L);

        verify(wishlistMapper).deleteByUserAndProduct(7L, 10L);
    }

    @Test
    void getWishlistReturnsEffectivePriceDuringActiveLimitedTimeDiscount() {
        Wishlist promoItem = wishlist(10L);
        Wishlist regularItem = wishlist(20L);
        when(wishlistMapper.findByUserId(7L, 500)).thenReturn(List.of(promoItem, regularItem));

        Product promoProduct = product(10L);
        promoProduct.setPrice(new java.math.BigDecimal("200.00"));
        promoProduct.setLimitedTimePrice(new java.math.BigDecimal("149.00"));
        promoProduct.setLimitedTimeStartAt(java.time.LocalDateTime.now().minusHours(2));
        promoProduct.setLimitedTimeEndAt(java.time.LocalDateTime.now().plusHours(2));

        Product regularProduct = product(20L);
        regularProduct.setPrice(new java.math.BigDecimal("180.00"));
        regularProduct.setLimitedTimePrice(new java.math.BigDecimal("120.00"));
        regularProduct.setLimitedTimeStartAt(java.time.LocalDateTime.now().minusDays(3));
        regularProduct.setLimitedTimeEndAt(java.time.LocalDateTime.now().minusDays(1));

        when(productRepository.findAllById(any())).thenReturn(List.of(promoProduct, regularProduct));

        List<Wishlist> result = service.getWishlist(7L);

        assertEquals(new java.math.BigDecimal("149.00"), result.get(0).getProductPrice());
        assertEquals(new java.math.BigDecimal("180.00"), result.get(1).getProductPrice());
    }

    private Wishlist wishlist(Long productId) {
        Wishlist item = new Wishlist();
        item.setProductId(productId);
        return item;
    }

    private Product product(Long id) {
        Product product = new Product();
        product.setId(id);
        product.setName("Product " + id);
        return product;
    }

    private Set<Long> iterableToSet(Iterable<Long> values) {
        return StreamSupport.stream(values.spliterator(), false)
                .collect(Collectors.toSet());
    }
}
