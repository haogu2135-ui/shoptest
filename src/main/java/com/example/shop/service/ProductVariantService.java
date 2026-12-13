package com.example.shop.service;

import lombok.extern.slf4j.Slf4j;

import com.example.shop.entity.Product;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

@Service
@Slf4j
public class ProductVariantService {
    private static final ObjectMapper mapper = new ObjectMapper();
    private static final String PURCHASE_MODE_BUNDLE = "bundle";
    private static final int MAX_OPTION_GROUPS = 6;
    private static final int MAX_OPTION_VALUES_PER_GROUP = 40;
    private static final int MAX_OPTION_COMBINATIONS = 500;
    private static final int MAX_VARIANTS_PER_PRODUCT = 500;
    private static final Set<String> ALLOWED_METADATA_KEYS = Set.of(
            "_variantSku",
            "_purchaseMode",
            "_bundleTitle",
            "_bundleItems"
    );

    public Optional<Map<String, Object>> findSelectedVariant(Product product, String selectedSpecs) {
        List<Map<String, Object>> variants = product.getVariantsList();
        Map<String, String> selected = parseSelectedSpecs(selectedSpecs);
        return findSelectedVariant(variants, selected);
    }

    public BigDecimal resolvePrice(Product product, String selectedSpecs) {
        Map<String, String> selected = parseSelectedSpecs(selectedSpecs);
        BigDecimal bundlePrice = resolveBundlePrice(product, selected);
        if (bundlePrice != null) {
            return bundlePrice;
        }
        Optional<Map<String, Object>> variant = findSelectedVariant(product.getVariantsList(), selected);
        if (variant.isPresent()) {
            BigDecimal price = decimalValue(variant.get().get("price"));
            if (price.compareTo(BigDecimal.ZERO) > 0) {
                return price;
            }
        }
        return product.getEffectivePrice();
    }

    public Integer resolveStock(Product product, String selectedSpecs) {
        Optional<Map<String, Object>> variant = findSelectedVariant(product.getVariantsList(), parseSelectedSpecs(selectedSpecs));
        Integer rawStock;
        if (!variant.isPresent()) {
            rawStock = product.getStock();
        } else {
            Integer stock = integerValue(variant.get().get("stock"));
            rawStock = stock == null ? product.getStock() : stock;
        }
        if (rawStock == null) {
            return null;
        }
        int unitsPerQuantity = resolveStockUnitsPerQuantity(product, selectedSpecs);
        return unitsPerQuantity <= 1 ? rawStock : Math.max(0, rawStock / unitsPerQuantity);
    }

    // One request-local balance per product. Keep loose units until the requested
    // purchase mode is known; one pack and one single may use the same variant.
    final class ReorderStock {
        private final Product product;
        private final List<Map<String, Object>> variants;
        private final Map<Map<String, String>, Integer> remainingByOptions = new LinkedHashMap<>();
        private Integer remainingTotal;

        ReorderStock(Product product) {
            this.product = product;
            variants = product.getVariantsList();
            remainingTotal = product.getStock();
            for (Map<String, Object> variant : variants) {
                Integer stock = integerValue(variant.get("stock"));
                remainingByOptions.put(parseVariantOptions(variant), stock == null ? 0 : Math.max(0, stock));
            }
        }

        int available(String specs) {
            int units = remainingTotal == null ? (variants.isEmpty() ? 0 : Integer.MAX_VALUE) : remainingTotal;
            if (!variants.isEmpty()) {
                int variantUnits = findSelectedVariant(variants, parseSelectedSpecs(specs))
                        .map(ProductVariantService.this::parseVariantOptions)
                        .map(remainingByOptions::get).orElse(0);
                units = Math.min(units, variantUnits);
            }
            return Math.max(0, units) / resolveStockUnitsPerQuantity(product, specs);
        }

        void consume(String specs, int quantity) {
            long units = (long) quantity * resolveStockUnitsPerQuantity(product, specs);
            if (remainingTotal != null) remainingTotal = (int) Math.max(0, remainingTotal - units);
            findSelectedVariant(variants, parseSelectedSpecs(specs)).ifPresent(variant ->
                    remainingByOptions.computeIfPresent(parseVariantOptions(variant),
                            (key, stock) -> (int) Math.max(0, stock - units)));
        }
    }

    public static Integer resolveTotalSellableStock(Product product) {
        if (product == null) {
            return null;
        }
        List<Map<String, Object>> variants = product.getVariantsList();
        if (variants == null || variants.isEmpty()) {
            return product.getStock();
        }
        long totalVariantStock = 0L;
        boolean hasNumericVariantStock = false;
        for (Map<String, Object> variant : variants) {
            if (variant == null) {
                continue;
            }
            Integer variantStock = parseOptionalStockValue(variant.get("stock"));
            if (variantStock != null) {
                hasNumericVariantStock = true;
                totalVariantStock = Math.min(totalVariantStock + Math.max(0, variantStock), (long) Integer.MAX_VALUE);
            }
        }
        return hasNumericVariantStock ? Integer.valueOf((int) totalVariantStock) : product.getStock();
    }

    public static boolean hasSellableStock(Product product) {
        Integer effectiveStock = resolveTotalSellableStock(product);
        return effectiveStock != null && effectiveStock > 0;
    }

    public int resolveStockUnitsPerQuantity(Product product, String selectedSpecs) {
        if (product == null) {
            return 1;
        }
        Map<String, String> selected = parseSelectedSpecs(selectedSpecs);
        if (!PURCHASE_MODE_BUNDLE.equals(selected.get("_purchaseMode"))) {
            return 1;
        }
        Map<String, String> specs = product.getSpecificationsMap();
        if (specs == null || !"true".equalsIgnoreCase(specs.getOrDefault("bundle.enabled", "false"))) {
            return 1;
        }
        return Product.resolveBundleStockUnits(specs);
    }

    public String canonicalizeSelection(Product product, String selectedSpecs) {
        String normalized = normalizeSpecs(selectedSpecs);
        if (normalized == null || product == null) {
            return normalized;
        }
        Map<String, String> selected = new LinkedHashMap<>(parseSelectedSpecs(normalized));
        if (!PURCHASE_MODE_BUNDLE.equals(selected.get("_purchaseMode"))) {
            return normalized;
        }
        Map<String, String> specs = product.getSpecificationsMap();
        if (specs == null) {
            return normalized;
        }
        String serverTitle = trimToNull(specs.get("bundle.title"));
        if (serverTitle != null) {
            selected.put("_bundleTitle", serverTitle);
        } else {
            selected.remove("_bundleTitle");
        }
        String serverItems = trimToNull(specs.get("bundle.items"));
        if (serverItems != null) {
            selected.put("_bundleItems", serverItems);
        } else {
            selected.remove("_bundleItems");
        }
        try {
            String canonical = mapper.writeValueAsString(selected);
            // Escaped catalog JSON can exceed the cart request limit on reorder.
            if (canonical.length() > 1000 && serverItems != null && serverItems.startsWith("[")) {
                String label = product.bundleItemsLabel();
                if (!label.isBlank()) {
                    selected.put("_bundleItems", label);
                    String compact = mapper.writeValueAsString(selected);
                    if (compact.length() <= 1000) return compact;
                }
            }
            return canonical;
        } catch (Exception e) {
            return normalized;
        }
    }

    public void validateSelection(Product product, String selectedSpecs) {
        validateVariantCatalog(product);
        Map<String, String> selected = parseSelectedSpecs(selectedSpecs, true);
        List<String> requiredOptions = requiredOptionNames(product);
        rejectUnknownSelectedKeys(selected, requiredOptions);
        String purchaseMode = selected.get("_purchaseMode");
        if (purchaseMode != null && !purchaseMode.trim().isEmpty() && !PURCHASE_MODE_BUNDLE.equals(purchaseMode)) {
            throw new IllegalArgumentException("Selected purchase mode is unavailable");
        }
        if (!PURCHASE_MODE_BUNDLE.equals(purchaseMode)
                && (selected.containsKey("_bundleTitle") || selected.containsKey("_bundleItems"))) {
            throw new IllegalArgumentException("Bundle metadata is only allowed for bundle purchases");
        }
        Map<String, String> specs = product.getSpecificationsMap();
        for (String optionName : requiredOptions) {
            String chosenValue = selected.get(optionName);
            if (chosenValue == null || chosenValue.trim().isEmpty()) {
                throw new IllegalArgumentException("Please select " + optionName);
            }
            if (specs != null) {
                List<String> allowedValues = optionValues(specs.get("options." + optionName));
                if (!allowedValues.isEmpty() && !allowedValues.contains(chosenValue.trim())) {
                    throw new IllegalArgumentException("Selected value for " + optionName + " is unavailable");
                }
            }
        }

        List<Map<String, Object>> variants = product.getVariantsList();
        if (variants != null && !variants.isEmpty() && !findSelectedVariant(variants, selected).isPresent()) {
            throw new IllegalArgumentException("Selected product variant is unavailable");
        }

        if (PURCHASE_MODE_BUNDLE.equals(purchaseMode)) {
            if (resolveBundlePrice(product, selected) == null) {
                throw new IllegalArgumentException("Selected bundle is unavailable");
            }
            try {
                Product.validateBundleConfiguration(specs);
            } catch (IllegalArgumentException invalid) {
                throw new IllegalArgumentException("Selected bundle is unavailable", invalid);
            }
            validateBundleMetadata(product, specs, selected);
        }
    }

    private void validateBundleMetadata(Product product, Map<String, String> specs, Map<String, String> selected) {
        String serverTitle = specs == null ? null : trimToNull(specs.get("bundle.title"));
        if (serverTitle == null) serverTitle = trimToNull(product.getName());
        String clientTitle = trimToNull(selected.get("_bundleTitle"));
        if (clientTitle != null && (serverTitle == null || !serverTitle.equals(clientTitle))) {
            throw new IllegalArgumentException("Selected bundle title does not match product bundle");
        }
        String serverItemsRaw = specs == null ? null : trimToNull(specs.get("bundle.items"));
        String clientItemsRaw = trimToNull(selected.get("_bundleItems"));
        if (clientItemsRaw != null) {
            if (serverItemsRaw == null) {
                throw new IllegalArgumentException("Selected bundle items do not match product bundle");
            }
            List<Map<String, Object>> serverItems = parseBundleItemsJson(serverItemsRaw);
            List<Map<String, Object>> clientItems = parseBundleItemsJson(clientItemsRaw);
            if (serverItems != null && clientItems != null) {
                if (!bundleItemsMatch(serverItems, clientItems)) {
                    throw new IllegalArgumentException("Selected bundle items do not match product bundle");
                }
            } else if (!serverItemsRaw.equals(clientItemsRaw) && !product.bundleItemsLabel().equals(clientItemsRaw)) {
                throw new IllegalArgumentException("Selected bundle items do not match product bundle");
            }
        }
    }

    private List<Map<String, Object>> parseBundleItemsJson(String raw) {
        String trimmed = trimToNull(raw);
        if (trimmed == null || !trimmed.startsWith("[")) {
            return null;
        }
        try {
            return mapper.readValue(trimmed, new TypeReference<List<Map<String, Object>>>() {});
        } catch (Exception e) {
            return null;
        }
    }

    private boolean bundleItemsMatch(List<Map<String, Object>> serverItems, List<Map<String, Object>> clientItems) {
        if (serverItems.size() != clientItems.size()) {
            return false;
        }
        for (int i = 0; i < serverItems.size(); i++) {
            Map<String, Object> expected = serverItems.get(i);
            Map<String, Object> actual = clientItems.get(i);
            if (expected == null || actual == null) {
                return false;
            }
            String expectedName = trimToNull(expected.get("name") == null ? null : String.valueOf(expected.get("name")));
            String actualName = trimToNull(actual.get("name") == null ? null : String.valueOf(actual.get("name")));
            if (expectedName == null ? actualName != null : !expectedName.equals(actualName)) {
                return false;
            }
            Integer expectedQty = integerValue(expected.get("quantity"));
            Integer actualQty = integerValue(actual.get("quantity"));
            int exp = expectedQty == null ? 1 : expectedQty;
            int act = actualQty == null ? 1 : actualQty;
            if (exp != act) {
                return false;
            }
        }
        return true;
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    public boolean decreaseVariantStock(Product product, String selectedSpecs, Integer quantity) {
        if (quantity == null || quantity <= 0) {
            throw new IllegalArgumentException("Invalid quantity");
        }
        List<Map<String, Object>> variants = product.getVariantsList();
        Optional<Map<String, Object>> selected = findSelectedVariant(variants, parseSelectedSpecs(selectedSpecs));
        if (!selected.isPresent()) {
            return false;
        }
        int unitsToDeduct = Math.multiplyExact(quantity, resolveStockUnitsPerQuantity(product, selectedSpecs));
        Map<String, Object> variant = selected.get();
        Integer stock = integerValue(variant.get("stock"));
        if (stock == null || stock < unitsToDeduct) {
            throw new IllegalArgumentException("Insufficient stock for product: " + product.getName());
        }
        variant.put("stock", stock - unitsToDeduct);
        writeVariants(product, variants);
        return true;
    }

    public boolean increaseVariantStockUnits(Product product, String selectedSpecs, int unitsToRestore) {
        if (unitsToRestore <= 0) {
            throw new IllegalArgumentException("Invalid quantity");
        }
        List<Map<String, Object>> variants = product.getVariantsList();
        Optional<Map<String, Object>> selected = findSelectedVariant(variants, parseSelectedSpecs(selectedSpecs));
        if (!selected.isPresent()) {
            return false;
        }
        Map<String, Object> variant = selected.get();
        Integer stock = integerValue(variant.get("stock"));
        variant.put("stock", Math.addExact(stock == null ? 0 : stock, unitsToRestore));
        writeVariants(product, variants);
        return true;
    }

    public String normalizeSpecs(String selectedSpecs) {
        if (selectedSpecs == null || selectedSpecs.trim().isEmpty()) {
            return null;
        }
        Map<String, String> selected = parseSelectedSpecs(selectedSpecs, true);
        if (selected.isEmpty()) {
            return null;
        }
        try {
            return mapper.writeValueAsString(selected);
        } catch (Exception e) {
            return null;
        }
    }

    private void validateVariantCatalog(Product product) {
        List<String> requiredOptions = requiredOptionNames(product);
        if (requiredOptions.size() > MAX_OPTION_GROUPS) {
            throw new IllegalArgumentException("Too many product option groups");
        }

        long combinationCount = 1;
        Map<String, String> specs = product.getSpecificationsMap();
        if (specs != null) {
            for (String optionName : requiredOptions) {
                List<String> values = optionValues(specs.get("options." + optionName));
                if (values.size() > MAX_OPTION_VALUES_PER_GROUP) {
                    throw new IllegalArgumentException("Too many values for option: " + optionName);
                }
                combinationCount *= Math.max(1, values.size());
                if (combinationCount > MAX_OPTION_COMBINATIONS) {
                    throw new IllegalArgumentException("Too many product option combinations");
                }
            }
        }

        List<Map<String, Object>> variants = product.getVariantsList();
        if (variants == null || variants.isEmpty()) {
            return;
        }
        if (variants.size() > MAX_VARIANTS_PER_PRODUCT) {
            throw new IllegalArgumentException("Too many product variants");
        }

        Set<String> seenSkus = new HashSet<>();
        Set<String> seenCombinations = new HashSet<>();
        Set<String> requiredOptionSet = new HashSet<>(requiredOptions);
        for (Map<String, Object> variant : variants) {
            String sku = String.valueOf(variant.getOrDefault("sku", "")).trim();
            if (!sku.isEmpty() && !seenSkus.add(sku)) {
                throw new IllegalArgumentException("Duplicate product variant SKU");
            }
            Map<String, String> options = parseVariantOptions(variant);
            if (options.isEmpty()) {
                throw new IllegalArgumentException("Product variant options are required");
            }
            for (String optionName : requiredOptions) {
                if (options.get(optionName) == null || options.get(optionName).trim().isEmpty()) {
                    throw new IllegalArgumentException("Product variant is missing option: " + optionName);
                }
            }
            for (String optionName : options.keySet()) {
                if (!requiredOptionSet.contains(optionName)) {
                    throw new IllegalArgumentException("Product variant has unknown option: " + optionName);
                }
            }
            StringBuilder combinationBuilder = new StringBuilder();
            for (String optionName : requiredOptions) {
                if (combinationBuilder.length() > 0) {
                    combinationBuilder.append('|');
                }
                combinationBuilder.append(optionName).append('=').append(options.get(optionName));
            }
            String combinationKey = combinationBuilder.toString();
            if (!seenCombinations.add(combinationKey)) {
                throw new IllegalArgumentException("Duplicate product variant option combination");
            }
        }
    }

    private void rejectUnknownSelectedKeys(Map<String, String> selected, List<String> requiredOptions) {
        Set<String> requiredOptionSet = new HashSet<>(requiredOptions);
        for (String key : selected.keySet()) {
            if (requiredOptionSet.contains(key)) {
                continue;
            }
            if (ALLOWED_METADATA_KEYS.contains(key)) {
                continue;
            }
            throw new IllegalArgumentException("Selected option is unavailable: " + key);
        }
    }

    private List<String> optionValues(String rawValue) {
        if (rawValue == null || rawValue.trim().isEmpty()) {
            return new ArrayList<>();
        }
        Set<String> values = new HashSet<>();
        int tokenStart = 0;
        for (int index = 0; index <= rawValue.length(); index++) {
            if (index != rawValue.length() && !isOptionDelimiter(rawValue.charAt(index))) {
                continue;
            }
            String value = rawValue.substring(tokenStart, index).trim();
            if (!value.isEmpty()) values.add(value);
            tokenStart = index + 1;
        }
        return new ArrayList<>(values);
    }

    private BigDecimal resolveBundlePrice(Product product, Map<String, String> selected) {
        if (!PURCHASE_MODE_BUNDLE.equals(selected.get("_purchaseMode"))) {
            return null;
        }
        Map<String, String> specs = product.getSpecificationsMap();
        if (specs == null || !"true".equalsIgnoreCase(specs.getOrDefault("bundle.enabled", "false"))) {
            return null;
        }
        BigDecimal bundlePrice = decimalValue(specs.get("bundle.price"));
        return bundlePrice.compareTo(BigDecimal.ZERO) > 0 ? bundlePrice : null;
    }

    private boolean selectedOptionsMatch(Map<String, Object> variant, Map<String, String> selected) {
        Map<String, String> options = parseVariantOptions(variant);
        if (options.isEmpty()) {
            return false;
        }
        for (Map.Entry<String, String> entry : options.entrySet()) {
            String key = entry.getKey();
            String value = entry.getValue();
            if (!value.equals(selected.get(key))) {
                return false;
            }
        }
        return true;
    }

    private List<String> requiredOptionNames(Product product) {
        Map<String, String> specs = product.getSpecificationsMap();
        if (specs != null && !specs.isEmpty()) {
            List<String> configuredOptions = new ArrayList<>();
            for (Map.Entry<String, String> entry : specs.entrySet()) {
                String key = entry.getKey();
                String value = entry.getValue();
                if (key == null || !key.startsWith("options.") || value == null || value.trim().isEmpty()) {
                    continue;
                }
                String name = key.substring("options.".length());
                if (!name.trim().isEmpty()) configuredOptions.add(name);
            }
            if (!configuredOptions.isEmpty()) {
                return configuredOptions;
            }
        }

        List<Map<String, Object>> variants = product.getVariantsList();
        if (variants == null || variants.isEmpty()) {
            return new ArrayList<>();
        }
        List<String> names = new ArrayList<>();
        Set<String> seenNames = new HashSet<>();
        for (Map<String, Object> variant : variants) {
            for (String name : parseVariantOptions(variant).keySet()) {
                if (name != null && !name.trim().isEmpty() && seenNames.add(name)) names.add(name);
            }
        }
        return names;
    }

    private Optional<Map<String, Object>> findSelectedVariant(List<Map<String, Object>> variants, Map<String, String> selected) {
        if (variants == null || variants.isEmpty() || selected.isEmpty()) {
            return Optional.empty();
        }
        String selectedSku = selected.get("_variantSku");
        for (Map<String, Object> variant : variants) {
            if (selectedSku != null && !selectedSku.isEmpty()
                    && !selectedSku.equals(String.valueOf(variant.getOrDefault("sku", "")).trim())) {
                continue;
            }
            if (selectedOptionsMatch(variant, selected)) return Optional.of(variant);
        }
        return Optional.empty();
    }

    private Map<String, String> parseSelectedSpecs(String selectedSpecs) {
        return parseSelectedSpecs(selectedSpecs, false);
    }

    private Map<String, String> parseSelectedSpecs(String selectedSpecs, boolean strict) {
        if (selectedSpecs == null || selectedSpecs.trim().isEmpty()) {
            return Map.of();
        }
        try {
            Map<String, Object> raw = mapper.readValue(selectedSpecs, new TypeReference<LinkedHashMap<String, Object>>() {});
            Map<String, String> result = new LinkedHashMap<>();
            for (Map.Entry<String, Object> entry : raw.entrySet()) {
                String key = entry.getKey();
                Object value = entry.getValue();
                if (value != null) result.put(key, String.valueOf(value));
            }
            return result;
        } catch (Exception e) {
            String raw = selectedSpecs.trim();
            if (strict && (raw.startsWith("{") || raw.startsWith("["))) {
                throw new IllegalArgumentException("Invalid product options", e);
            }
            return Map.of();
        }
    }

    private Map<String, String> parseVariantOptions(Map<String, Object> variant) {
        if (variant == null || variant.isEmpty()) {
            return Map.of();
        }
        Object rawOptions = variant.get("options");
        if (rawOptions instanceof Map) {
            Map<?, ?> options = (Map<?, ?>) rawOptions;
            Map<String, String> result = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : options.entrySet()) {
                Object key = entry.getKey();
                Object value = entry.getValue();
                String normalizedKey = key == null ? "" : String.valueOf(key).trim();
                String normalizedValue = value == null ? "" : String.valueOf(value).trim();
                if (!normalizedKey.isEmpty() && !normalizedValue.isEmpty()) {
                    result.put(normalizedKey, normalizedValue);
                }
            }
            return result;
        }

        Object optionText = variant.get("optionText");
        if (optionText == null || String.valueOf(optionText).trim().isEmpty()) {
            return Map.of();
        }
        Map<String, String> result = new LinkedHashMap<>();
        String text = String.valueOf(optionText);
        int tokenStart = 0;
        for (int index = 0; index <= text.length(); index++) {
            if (index != text.length() && !isOptionDelimiter(text.charAt(index))) continue;
            addOptionToken(result, text.substring(tokenStart, index));
            tokenStart = index + 1;
        }
        return result;
    }

    private boolean isOptionDelimiter(char value) {
        return value == ',' || value == '\uFF0C' || value == '\u3001' || value == ';' || value == '\uFF1B' || value == '\n';
    }

    private void addOptionToken(Map<String, String> options, String token) {
        int separator = token.indexOf('=');
        if (separator < 0) return;
        String key = token.substring(0, separator).trim();
        String value = token.substring(separator + 1).trim();
        if (!key.isEmpty() && !value.isEmpty()) options.put(key, value);
    }

    private void writeVariants(Product product, List<Map<String, Object>> variants) {
        try {
            product.setVariants(variants == null || variants.isEmpty() ? null : mapper.writeValueAsString(variants));
        } catch (Exception e) {
            throw new IllegalStateException("Failed to update product variants");
        }
    }

    private BigDecimal decimalValue(Object value) {
        if (value instanceof Number) {
            if (value instanceof BigDecimal) {
                return (BigDecimal) value;
            }
            if (value instanceof Byte || value instanceof Short
                    || value instanceof Integer || value instanceof Long) {
                return BigDecimal.valueOf(((Number) value).longValue());
            }
            // Preserve the catalog number's decimal representation instead of
            // exposing binary floating-point artifacts through doubleValue().
            return new BigDecimal(value.toString());
        }
        if (value == null) {
            return BigDecimal.ZERO;
        }
        String text = String.valueOf(value).trim();
        if (text.isEmpty()) return BigDecimal.ZERO;
        try {
            return new BigDecimal(text);
        } catch (NumberFormatException e) {
            return BigDecimal.ZERO;
        }
    }

    private Integer integerValue(Object value) {
        return parseOptionalStockValue(value);
    }

    private static Integer parseOptionalStockValue(Object value) {
        if (value instanceof Number) {
            return ((Number) value).intValue();
        }
        if (value == null) {
            return null;
        }
        String text = String.valueOf(value).trim();
        if (text.isEmpty()) return null;
        try {
            return Integer.parseInt(text);
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
