package com.example.shop.config;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertTrue;

class CheckoutIdempotencyLifecycleContractTest {
    private static final Path CHECKOUT_ACTIONS_SOURCE = Path.of("frontend/src/hooks/useCheckoutOrderActions.ts");
    private static final Path CHECKOUT_HELPERS_SOURCE = Path.of("frontend/src/utils/checkoutHelpers.ts");
    private static final Path CHECKOUT_PAYMENT_LIFECYCLE_SOURCE = Path.of("frontend/src/hooks/useCheckoutPaymentLifecycle.ts");

    @Test
    void checkoutIdempotencyKeyCannotBeLeftWithoutCleanupOrPendingOrderRecovery() throws IOException {
        String actionsSource = Files.readString(CHECKOUT_ACTIONS_SOURCE);
        String helpersSource = Files.readString(CHECKOUT_HELPERS_SOURCE);
        String paymentLifecycleSource = Files.readString(CHECKOUT_PAYMENT_LIFECYCLE_SOURCE);
        if (!actionsSource.contains("checkoutIdempotencyKey") && !actionsSource.contains("CHECKOUT_IDEMPOTENCY_KEY")) {
            return;
        }

        assertTrue(
                clearsIdempotencyKeyInSubmitFinally(actionsSource)
                        || preservesPendingOrderRecovery(actionsSource, helpersSource, paymentLifecycleSource),
                "Checkout idempotency keys must be cleared in submit finally or paired with pending-order payment recovery");
    }

    @Test
    void retryClearsKeyOnlyAfterCreatingPaymentForExistingOrder() throws IOException {
        String source = Files.readString(CHECKOUT_ACTIONS_SOURCE);
        int start = source.indexOf("const retryCreatePayment = async () => {");
        int end = source.indexOf("\n  };", start);
        assertTrue(start >= 0 && end > start);
        String retry = source.substring(start, end);
        int create = retry.indexOf("await paymentApi.create(createdOrder.id,");
        int clear = retry.indexOf("clearCheckoutIdempotencyKey();");
        assertTrue(create >= 0 && clear > create && clear < retry.indexOf("} catch"));
    }

    @Test
    void checkoutPersistsPendingOrderBeforeClearingCartSelection() throws IOException {
        String actionsSource = Files.readString(CHECKOUT_ACTIONS_SOURCE);
        int persistIndex = pendingOrderPersistIndex(actionsSource);
        int clearCartIndex = actionsSource.indexOf("clearCheckoutCartItemIds();", Math.max(0, persistIndex));

        assertTrue(persistIndex >= 0, "Checkout should persist pending-order recovery after order creation");
        assertTrue(clearCartIndex > persistIndex, "Checkout should persist pending-order recovery before clearing cart selection");
    }

    private boolean clearsIdempotencyKeyInSubmitFinally(String source) {
        return Pattern.compile(
                "finally\\s*\\{[\\s\\S]{0,240}clearCheckoutIdempotencyKey\\(\\);[\\s\\S]{0,240}setSubmitting\\(false\\)")
                .matcher(source)
                .find();
    }

    private boolean preservesPendingOrderRecovery(
            String actionsSource,
            String helpersSource,
            String paymentLifecycleSource) {
        int persistIndex = pendingOrderPersistIndex(actionsSource);
        int paymentCreateIndex = actionsSource.indexOf("paymentApi.create(", Math.max(0, persistIndex));
        return helpersSource.contains("CHECKOUT_PENDING_ORDER_KEY")
                && helpersSource.contains("export const readCheckoutPendingOrder = () =>")
                && persistIndex >= 0
                && paymentCreateIndex > persistIndex
                && Pattern.compile("catch \\(paymentError: unknown\\) \\{[\\s\\S]{0,480}setPaymentCreateError\\([\\s\\S]{0,480}return;")
                        .matcher(actionsSource)
                        .find()
                && Pattern.compile("setPayment\\(paymentRes\\.data\\);[\\s\\S]{0,220}clearCheckoutIdempotencyKey\\(\\);")
                        .matcher(actionsSource)
                        .find()
                && Pattern.compile("\\['PAID', 'REFUNDING', 'REFUNDED', 'CANCELLED'\\]\\.includes\\(recoveryStatus\\)\\)\\s*\\{\\s*clearCheckoutPendingOrder\\(\\);")
                        .matcher(paymentLifecycleSource)
                        .find();
    }

    private int pendingOrderPersistIndex(String source) {
        int currentSignature = source.indexOf(
                "persistCheckoutPendingOrder(orderRes.data, normalizedPaymentMethod, normalizedGuestEmail, submittedCartItems, hasToken);");
        if (currentSignature >= 0) {
            return currentSignature;
        }
        return source.indexOf(
                "persistCheckoutPendingOrder(orderRes.data, normalizedPaymentMethod, normalizedGuestEmail, submittedCartItems);");
    }
}
