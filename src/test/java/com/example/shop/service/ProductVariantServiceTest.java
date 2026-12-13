package com.example.shop.service;

import com.example.shop.dto.ProductPublicListItemResponse;
import com.example.shop.dto.ProductPublicResponse;
import com.example.shop.entity.Product;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ProductVariantServiceTest {
    private final ProductVariantService service = new ProductVariantService();

    @Test
    void malformedBundleCannotBecomeARegularPurchaseButLegacyReadsStillWork() {
        Product product = new Product();
        product.setStock(10);
        String partial = "{\"_purchaseMode\":\"bundle\"";
        assertThrows(IllegalArgumentException.class, () -> service.normalizeSpecs(partial));
        assertThrows(IllegalArgumentException.class, () -> service.validateSelection(product, partial));
        assertEquals(10, service.resolveStock(product, partial));
    }

    @Test
    void acceptsOnlyMatchingStorefrontBundleDescriptionsAndPersistsCatalogMetadata() {
        Product product = new Product();
        product.setName("Starter set");
        String selection = "{\"_purchaseMode\":\"bundle\",\"_bundleTitle\":\"Starter set\",\"_bundleItems\":\"A x2, B x1\"}";
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.price", "50",
                "bundle.items", "[{\"name\":\"A\",\"quantity\":2},{\"name\":\"B\"}]"));
        service.validateSelection(product, selection);
        String canonical = service.canonicalizeSelection(product, selection);
        assertTrue(canonical.contains("quantity"));
        service.validateSelection(product, canonical);
        assertThrows(IllegalArgumentException.class, () -> service.validateSelection(product, selection.replace("A x2", "A x8")));
        assertThrows(IllegalArgumentException.class, () -> service.validateSelection(product, selection.replace("Starter set", "Free set")));
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.price", "50", "bundle.items", "A+B"));
        service.validateSelection(product, selection.replace("A x2", "A x1"));
    }

    @Test
    void invalidStoredBundleDoesNotBreakOrdinaryPurchasesOrCatalogReads() {
        Product product = new Product();
        product.setStock(20);
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.price", "10",
                "bundle.items", "[{\"name\":\"A\",\"quantity\":2147483647},{\"name\":\"B\"}]"));
        assertNull(product.getBundleMap().get("stockUnits"));
        assertNull(ProductPublicListItemResponse.from(product).getBundle());
        assertNull(ProductPublicResponse.from(product).getBundle());
        service.validateSelection(product, null);
        assertEquals(20, service.resolveStock(product, null));
        assertThrows(IllegalArgumentException.class, () -> service.validateSelection(product, "{\"_purchaseMode\":\"bundle\"}"));
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.price", "10", "bundle.items", "A+B"));
        assertEquals(product.getBundleMap(), ProductPublicListItemResponse.from(product).getBundle());
        assertEquals(product.getBundleMap(), ProductPublicResponse.from(product).getBundle());
    }

    @Test
    void reordersCanReplayCatalogListsThatExpandWhenEscaped() {
        Product product = new Product();
        String row = "{\"name\":\"Pack\",\"quantity\":2,\"productId\":71}";
        String items = "[" + String.join(",", java.util.Collections.nCopies(22, row)) + "]";
        assertTrue(items.length() <= 1000);
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.price", "50", "bundle.items", items));
        String canonical = service.canonicalizeSelection(product, "{\"_purchaseMode\":\"bundle\"}");
        assertTrue(canonical.length() <= 1000);
        assertTrue(canonical.contains(product.bundleItemsLabel()));
        service.validateSelection(product, canonical);
        assertEquals(canonical, service.canonicalizeSelection(product, canonical));
        assertEquals(44, service.resolveStockUnitsPerQuantity(product, canonical));
    }

    @Test
    void publicBundleUnitsMatchCheckoutAndRespectConfiguredOverrides() {
        Product product = new Product();
        product.setStock(11);
        String selection = "{\"_purchaseMode\":\"bundle\"}";
        String items = "[{\"name\":\"A\",\"quantity\":2},{\"name\":\"B\"}]";
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.items", items));
        assertEquals(3, product.getBundleMap().get("stockUnits"));
        assertEquals(true, product.getBundleMap().get("stockUnitsAutomatic"));
        assertEquals(3, service.resolveStock(product, selection));
        product.setSpecificationsMap(Map.of("bundle.enabled", "true", "bundle.items", items, "bundle.stockUnits", "4"));
        assertEquals(4, product.getBundleMap().get("stockUnits"));
        assertEquals(false, product.getBundleMap().get("stockUnitsAutomatic"));
        assertEquals(2, service.resolveStock(product, selection));
        assertEquals(11, service.resolveStock(product, null));
    }

    @Test
    void rejectsSkuWhenSelectedOptionsDoNotMatchVariant() {
        Product product = new Product();
        product.setName("Harness");
        product.setPrice(new BigDecimal("20.00"));
        product.setStock(10);
        product.setSpecificationsMap(Map.of(
                "options.Size", "S,M",
                "options.Color", "Red,Blue"
        ));
        product.setVariantsList(List.of(
                Map.of("sku", "SKU-S-RED", "price", "18.00", "stock", 4, "options", Map.of("Size", "S", "Color", "Red")),
                Map.of("sku", "SKU-M-BLUE", "price", "22.00", "stock", 6, "options", Map.of("Size", "M", "Color", "Blue"))
        ));

        String mismatchedSpecs = "{\"_variantSku\":\"SKU-S-RED\",\"Size\":\"M\",\"Color\":\"Blue\"}";

        assertTrue(service.findSelectedVariant(product, mismatchedSpecs).isEmpty());
        assertThrows(IllegalArgumentException.class, () -> service.validateSelection(product, mismatchedSpecs));
    }

    @Test
    void rejectsUnavailablePurchaseModeMetadata() {
        Product product = new Product();
        product.setName("Treats");
        product.setPrice(new BigDecimal("12.00"));
        product.setStock(8);

        assertThrows(
                IllegalArgumentException.class,
                () -> service.validateSelection(product, "{\"_purchaseMode\":\"subscribe\"}")
        );
    }

    @Test
    void rejectsDuplicateVariantSku() {
        Product product = baseVariantProduct();
        product.setVariantsList(List.of(
                Map.of("sku", "DUP-SKU", "price", "18.00", "stock", 4, "options", Map.of("Size", "S", "Color", "Red")),
                Map.of("sku", "DUP-SKU", "price", "20.00", "stock", 3, "options", Map.of("Size", "M", "Color", "Blue"))
        ));

        assertThrows(
                IllegalArgumentException.class,
                () -> service.validateSelection(product, "{\"Size\":\"S\",\"Color\":\"Red\",\"_variantSku\":\"DUP-SKU\"}")
        );
    }

    @Test
    void rejectsVariantCatalogWithTooManyCombinations() {
        Product product = new Product();
        product.setName("Configurable Bed");
        product.setPrice(new BigDecimal("40.00"));
        product.setStock(12);
        product.setSpecificationsMap(Map.of(
                "options.Size", commaRange("S", 24),
                "options.Color", commaRange("Color", 24)
        ));

        assertThrows(
                IllegalArgumentException.class,
                () -> service.validateSelection(product, "{\"Size\":\"S1\",\"Color\":\"Color1\"}")
        );
    }

    @Test
    void rejectsUnknownSelectedOptionKey() {
        Product product = baseVariantProduct();

        assertThrows(
                IllegalArgumentException.class,
                () -> service.validateSelection(product, "{\"Size\":\"S\",\"Color\":\"Red\",\"Engraving\":\"Buddy\"}")
        );
    }

    @Test
    void acceptsLocalizedOptionTextDelimiters() {
        Product product = new Product();
        product.setName("Cooling Vest");
        product.setPrice(new BigDecimal("30.00"));
        product.setStock(null);
        product.setSpecificationsMap(Map.of(
                "options.Size", "S\uFF1BM",
                "options.Color", "Blue\uFF0CGreen"
        ));
        product.setVariantsList(List.of(
                Map.of("sku", "SKU-M-GREEN", "price", "28.00", "stock", 5, "optionText", "Size=M\uFF1BColor=Green")
        ));

        service.validateSelection(product, "{\"Size\":\"M\",\"Color\":\"Green\",\"_variantSku\":\"SKU-M-GREEN\"}");
        assertTrue(service.findSelectedVariant(product, "{\"Size\":\"M\",\"Color\":\"Green\"}").isPresent());
    }

    @Test
    void keepsJsonFloatingPointPricesAsExactDecimalText() {
        Product product = new Product();
        product.setPrice(new BigDecimal("20.00"));
        product.setVariantsList(List.of(Map.of(
                "price", 19.99d,
                "stock", 3,
                "options", Map.of("Size", "M"))));

        assertEquals(new BigDecimal("19.99"), service.resolvePrice(product, "{\"Size\":\"M\"}"));
    }

    private Product baseVariantProduct() {
        Product product = new Product();
        product.setName("Harness");
        product.setPrice(new BigDecimal("20.00"));
        product.setStock(10);
        product.setSpecificationsMap(Map.of(
                "options.Size", "S,M",
                "options.Color", "Red,Blue"
        ));
        return product;
    }

    private String commaRange(String prefix, int count) {
        StringBuilder builder = new StringBuilder();
        for (int index = 1; index <= count; index++) {
            if (index > 1) {
                builder.append(',');
            }
            builder.append(prefix).append(index);
        }
        return builder.toString();
    }
}
