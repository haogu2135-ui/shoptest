package com.example.shop.service;

import com.example.shop.dto.BrowsingHistoryResponse;
import com.example.shop.entity.BrowsingHistory;
import com.example.shop.entity.Product;
import com.example.shop.repository.BrowsingHistoryRepository;
import com.example.shop.repository.ProductRepository;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BrowsingHistoryServiceTest {

    @Test
    void recordViewCreatesBumpsAndRejectsMissingOrInactiveProducts() {
        BrowsingHistoryRepository historyRepo = mock(BrowsingHistoryRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        BrowsingHistoryService service = new BrowsingHistoryService(historyRepo, productRepo);

        when(productRepo.findById(999L)).thenReturn(Optional.empty());
        assertThrows(ResponseStatusException.class, () -> service.recordView(7L, 999L));

        Product inactive = new Product();
        inactive.setId(10L);
        inactive.setStatus("INACTIVE");
        when(productRepo.findById(10L)).thenReturn(Optional.of(inactive));
        assertThrows(IllegalStateException.class, () -> service.recordView(7L, 10L));

        Product active = new Product();
        active.setId(11L);
        active.setName("Cat Bed");
        active.setPrice(new BigDecimal("35.00"));
        active.setStock(4);
        active.setStatus("ACTIVE");

        when(productRepo.findById(11L)).thenReturn(Optional.of(active));
        when(historyRepo.findByUserIdAndProductId(7L, 11L)).thenReturn(Optional.empty());
        when(historyRepo.save(any(BrowsingHistory.class))).thenAnswer(inv -> inv.getArgument(0));
        when(historyRepo.findByUserIdOrderByLastViewedAtDescIdDesc(7L)).thenReturn(List.of());

        BrowsingHistoryResponse created = service.recordView(7L, 11L);
        assertEquals(11L, created.getProductId());
        assertEquals(1, created.getViewCount());
        assertTrue(created.isInStock());
    }

    @Test
    void getHistoryFiltersAndClearAllDeletesUserEntries() {
        BrowsingHistoryRepository historyRepo = mock(BrowsingHistoryRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);
        BrowsingHistoryService service = new BrowsingHistoryService(historyRepo, productRepo);

        Product p1 = new Product();
        p1.setId(11L);
        p1.setName("Cat Bed");
        p1.setBrand("CloudNap");
        p1.setCategoryId(4L);
        p1.setPrice(new BigDecimal("35.00"));
        p1.setStock(0);
        p1.setStatus("ACTIVE");

        BrowsingHistory h1 = new BrowsingHistory();
        h1.setId(1L);
        h1.setUserId(7L);
        h1.setProductId(11L);
        h1.setViewCount(3);
        h1.setLastViewedAt(LocalDateTime.now());

        when(historyRepo.findByUserIdOrderByLastViewedAtDescIdDesc(7L)).thenReturn(List.of(h1));
        when(productRepo.findAllById(any())).thenReturn(List.of(p1));
        when(historyRepo.deleteByUserId(7L)).thenReturn(1);

        List<BrowsingHistoryResponse> all = service.getHistory(7L, null, false, null, 20);
        assertEquals(1, all.size());
        assertFalse(all.get(0).isInStock());

        List<BrowsingHistoryResponse> onlyInStock = service.getHistory(7L, null, true, null, 20);
        assertTrue(onlyInStock.isEmpty());

        assertEquals(1, service.clearAll(7L));
        verify(historyRepo).deleteByUserId(7L);
    }
}
