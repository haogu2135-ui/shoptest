package com.example.shop.config;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class HomeQuickAddEventContractTest {

    @Test
    void homeQuickAddDoesNotUseFakeMouseEvents() throws Exception {
        String homeActions = Files.readString(Path.of("frontend/src/hooks/useHomeProductActions.ts"), StandardCharsets.UTF_8);
        String home = Files.readString(Path.of("frontend/src/pages/Home.tsx"), StandardCharsets.UTF_8);
        String firstFold = Files.readString(Path.of("frontend/src/pages/homeFirstFoldPanels.tsx"), StandardCharsets.UTF_8);
        String productPanels = Files.readString(Path.of("frontend/src/pages/homeProductPanels.tsx"), StandardCharsets.UTF_8);
        String quickAdd = sliceBetween(homeActions,
                "const handleQuickAddToCart = useCallback(async",
                "const handleQuickWishlist = useCallback(async");

        assertTrue(quickAdd.contains("event: React.MouseEvent | undefined"),
                "Quick-add handler should accept missing events from non-event callers");
        assertTrue(quickAdd.contains("event?.stopPropagation();"),
                "Quick-add should only stop propagation when a real event exists");
        assertTrue(firstFold.contains("onQuickAdd(undefined, heroFeaturedProduct)"),
                "Hero quick-add should call without fabricating a MouseEvent");
        assertTrue(productPanels.contains("onQuickAdd(undefined, bestSellers[0])"),
                "Editorial quick-add should call without fabricating a MouseEvent");
        assertFalse(home.contains("{ stopPropagation() {} } as React.MouseEvent"),
                "Home quick-add must not cast incomplete object literals to React.MouseEvent");
        assertFalse(homeActions.contains("{ stopPropagation() {} } as React.MouseEvent"),
                "Home actions quick-add must not cast incomplete object literals to React.MouseEvent");
        assertFalse(firstFold.contains("{ stopPropagation() {} } as React.MouseEvent"),
                "Home first-fold panels must not cast incomplete object literals to React.MouseEvent");
        assertFalse(productPanels.contains("{ stopPropagation() {} } as React.MouseEvent"),
                "Home product panels must not cast incomplete object literals to React.MouseEvent");
    }

    private static String sliceBetween(String source, String startMarker, String endMarker) {
        int start = source.indexOf(startMarker);
        assertTrue(start >= 0, "Missing start marker: " + startMarker);
        int end = source.indexOf(endMarker, start + startMarker.length());
        assertTrue(end > start, "Missing end marker after " + startMarker + ": " + endMarker);
        return source.substring(start, end);
    }
}
