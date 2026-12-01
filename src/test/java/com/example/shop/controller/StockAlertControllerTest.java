package com.example.shop.controller;

import com.example.shop.dto.StockAlertResponse;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.StockAlertService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StockAlertControllerTest {
    private final StockAlertService stockAlertService = mock(StockAlertService.class);
    private final StockAlertController controller = new StockAlertController(stockAlertService);

    @Test
    void getMyStockAlertsReturnsAlertsForAuthenticatedUser() {
        StockAlertResponse alert = new StockAlertResponse();
        alert.setId(1L);
        alert.setProductId(10L);
        when(stockAlertService.getMyAlerts(7L)).thenReturn(List.of(alert));

        ResponseEntity<List<StockAlertResponse>> response = controller.getMyStockAlerts(auth(7L));

        assertEquals(200, response.getStatusCodeValue());
        assertEquals(1, response.getBody().size());
        assertEquals(10L, response.getBody().get(0).getProductId());
        verify(stockAlertService).getMyAlerts(7L);
    }

    @Test
    void createStockAlertDelegatesAndRejectsMissingPayload() {
        StockAlertController.CreateStockAlertRequest request = new StockAlertController.CreateStockAlertRequest();
        request.setProductId(15L);
        StockAlertResponse created = new StockAlertResponse();
        created.setProductId(15L);
        when(stockAlertService.subscribe(7L, 15L)).thenReturn(created);

        ResponseEntity<StockAlertResponse> response = controller.createStockAlert(request, auth(7L));

        assertEquals(200, response.getStatusCodeValue());
        assertEquals(15L, response.getBody().getProductId());
        verify(stockAlertService).subscribe(7L, 15L);

        ResponseStatusException badRequest = assertThrows(
                ResponseStatusException.class,
                () -> controller.createStockAlert(null, auth(7L)));
        assertEquals(HttpStatus.BAD_REQUEST, badRequest.getStatus());
    }

    @Test
    void deleteStockAlertRemovesUserSubscription() {
        ResponseEntity<Map<String, String>> response = controller.deleteStockAlert(15L, auth(7L));

        assertEquals(200, response.getStatusCodeValue());
        assertEquals("Stock alert removed", response.getBody().get("message"));
        verify(stockAlertService).remove(7L, 15L);
    }

    @Test
    void syncStockAlertsMergesGuestIdsAndHandlesNullBody() {
        StockAlertController.SyncStockAlertsRequest request = new StockAlertController.SyncStockAlertsRequest();
        request.setProductIds(List.of(10L, 11L));
        when(stockAlertService.syncAlerts(7L, List.of(10L, 11L))).thenReturn(List.of());
        when(stockAlertService.syncAlerts(7L, List.of())).thenReturn(List.of());

        ResponseEntity<List<StockAlertResponse>> synced = controller.syncStockAlerts(request, auth(7L));
        assertEquals(200, synced.getStatusCodeValue());
        verify(stockAlertService).syncAlerts(7L, List.of(10L, 11L));

        ResponseEntity<List<StockAlertResponse>> emptySync = controller.syncStockAlerts(null, auth(7L));
        assertEquals(200, emptySync.getStatusCodeValue());
        verify(stockAlertService).syncAlerts(7L, List.of());
    }

    @Test
    void endpointsRequireAuthenticatedUser() {
        ResponseStatusException ex = assertThrows(
                ResponseStatusException.class,
                () -> controller.getMyStockAlerts(null));
        assertEquals(HttpStatus.UNAUTHORIZED, ex.getStatus());
    }

    private Authentication auth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(userId, "buyer", "buyer@example.com", "pw", "ACTIVE", List.of());
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
