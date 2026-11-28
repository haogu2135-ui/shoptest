package com.example.shop.service;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;

class CheckoutPaymentPollingContractTest {

    @Test
    void checkoutPaymentRefreshTimeoutIsDisposedBeforeSettingState() throws IOException {
        String page = Files.readString(Path.of("frontend/src/pages/Checkout.tsx"), StandardCharsets.UTF_8);
        assertTrue(page.contains("useCheckoutPaymentLifecycle("));

        String source = checkoutLifecycleSource();
        String refreshEffect = sliceBetween(source,
                "if (!createdOrderId || payment || !pendingPaymentMethod) return;",
                "if (!createdOrderId || paymentStatus !== 'PENDING') return;");

        assertTrue(refreshEffect.contains("let disposed = false;"));
        assertTrue(refreshEffect.contains("const timer = window.setTimeout(async () => {"));
        assertTrue(refreshEffect.contains("if (!disposed && !abortController.signal.aborted) {"));
        assertTrue(refreshEffect.contains("setPayment(paymentRes.data);"));
        assertTrue(refreshEffect.contains("disposed = true;"));
        assertTrue(refreshEffect.contains("window.clearTimeout(timer);"));
        assertTrue(refreshEffect.contains("abortController.abort();"));
        assertFalse(refreshEffect.contains("window.location"));
    }

    @Test
    void checkoutPaymentPollIntervalGuardsQueuedCallbacksAndAsyncResults() throws IOException {
        String page = Files.readString(Path.of("frontend/src/pages/Checkout.tsx"), StandardCharsets.UTF_8);
        String source = checkoutLifecycleSource();
        int pollingStart = source.indexOf("if (!createdOrderId || paymentStatus !== 'PENDING') return;");
        assertTrue(pollingStart >= 0, "Missing pending-payment polling effect");
        String pollingEffect = source.substring(pollingStart);

        assertTrue(pollingEffect.contains("const applySharedPollResult = (result: CheckoutPaymentPollResult | null) => {"));
        assertTrue(pollingEffect.contains(
                "if (disposed || !result || result.ownerId === ownerId || result.orderId !== createdOrderId) return false;"));
        assertTrue(pollingEffect.contains("if (disposed || document.visibilityState === 'hidden' || pollTimer !== null) return;"));
        assertTrue(pollingEffect.contains("if (polling) {"));
        assertTrue(countOccurrences(pollingEffect, "if (disposed || abortController.signal.aborted) return;") >= 2);
        assertTrue(pollingEffect.contains("window.removeEventListener('storage', handlePaymentPollStorage);"));
        assertTrue(page.contains("const paymentStatus = payment?.status;"));
        assertTrue(source.contains("paymentStatus"));
        assertFalse(pollingEffect.matches("(?s).*}, \\[[^\\]]*\\bpayment\\b[^\\]]*\\]\\);.*"));
    }

    private static String checkoutLifecycleSource() throws IOException {
        return Files.readString(Path.of("frontend/src/hooks/useCheckoutPaymentLifecycle.ts"), StandardCharsets.UTF_8);
    }

    private static String sliceBetween(String source, String startMarker, String endMarker) {
        int start = source.indexOf(startMarker);
        assertTrue(start >= 0, "Missing start marker: " + startMarker);
        int end = source.indexOf(endMarker, start + startMarker.length());
        assertTrue(end > start, "Missing end marker after " + startMarker + ": " + endMarker);
        return source.substring(start, end);
    }

    private static int countOccurrences(String source, String needle) {
        int count = 0;
        int index = source.indexOf(needle);
        while (index >= 0) {
            count++;
            index = source.indexOf(needle, index + needle.length());
        }
        return count;
    }
}
