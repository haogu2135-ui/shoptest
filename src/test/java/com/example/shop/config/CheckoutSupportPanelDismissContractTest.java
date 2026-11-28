package com.example.shop.config;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertTrue;

class CheckoutSupportPanelDismissContractTest {
    private static final Path CHECKOUT_COACH_SOURCE = Path.of("frontend/src/hooks/useCheckoutConversionCoach.tsx");

    @Test
    void supportPanelDismissSuppressesImmediateAutoReopenAcrossStateKeyChanges() throws IOException {
        String source = Files.readString(CHECKOUT_COACH_SOURCE);

        assertTrue(source.contains("supportPanelDismissedRef"),
                "Checkout support panel should remember manual dismissal state");
        assertTrue(Pattern.compile("if\\s*\\(supportPanelDismissedRef\\.current\\)\\s*return;")
                        .matcher(source)
                        .find(),
                "Auto-open effect should skip reopening while manual dismissal is active");
        assertTrue(Pattern.compile("supportPanelDismissedRef\\.current\\s*=\\s*true;")
                        .matcher(source)
                        .results()
                        .count() >= 2,
                "Both summary dismissal and native-back dismissal should record dismissal");
        assertTrue(Pattern.compile("if \\(nextOpen\\) \\{[\\s\\S]{0,180}supportPanelDismissedRef\\.current\\s*=\\s*false;")
                        .matcher(source)
                        .find(),
                "Manual or programmatic reopening should clear the dismissal state");
    }
}
