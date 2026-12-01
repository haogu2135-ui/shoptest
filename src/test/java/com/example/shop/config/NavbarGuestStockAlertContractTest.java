package com.example.shop.config;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertTrue;

class NavbarGuestStockAlertContractTest {

    @Test
    void navbarDoesNotFetchStockAlertProductsForGuests() throws Exception {
        String source = Files.readString(Path.of("frontend/src/components/Navbar.tsx"), StandardCharsets.UTF_8);
        String refreshAlertCount = sliceBetween(source,
                "const refreshAlertCount = async () => {",
                "const refreshGuestCartCount = () => {");

        int tokenGuardIndex = refreshAlertCount.indexOf("if (!token) {");
        int readAlertsIndex = refreshAlertCount.indexOf("loadActiveStockAlertIds(");
        int fetchProductsIndex = refreshAlertCount.indexOf("productApi.getByIds(productIds");

        assertTrue(tokenGuardIndex >= 0, "Stock alert refresh should explicitly guard guest users");
        assertTrue(readAlertsIndex >= 0, "Stock alert refresh should load active stock alerts after guest guard");
        assertTrue(fetchProductsIndex >= 0, "Stock alert refresh should fetch alerted products after guest guard");
        assertTrue(refreshAlertCount.contains("setAlertCount(0);"),
                "Guest stock alert refresh should clear stale badge counts");
        assertTrue(tokenGuardIndex < readAlertsIndex,
                "Guest guard should run before loading active stock alerts");
        assertTrue(readAlertsIndex < fetchProductsIndex,
                "Active stock alerts should be loaded before productApi.getByIds can be called");
        assertTrue(tokenGuardIndex < fetchProductsIndex,
                "Guest guard should run before productApi.getByIds can be called");
        assertTrue(source.contains("queueIdleRefresh(refreshAlertCount, 900);")
                        || source.contains("queueIdleRefresh(refreshAlertCount, token ? 1900 : 900);"),
                "The idle refresh may still be scheduled, but refreshAlertCount must be safe for guests");
    }

    private static String sliceBetween(String source, String startMarker, String endMarker) {
        int start = source.indexOf(startMarker);
        assertTrue(start >= 0, "Missing start marker: " + startMarker);
        int end = source.indexOf(endMarker, start + startMarker.length());
        assertTrue(end > start, "Missing end marker after " + startMarker + ": " + endMarker);
        return source.substring(start, end);
    }
}
