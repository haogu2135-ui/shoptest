package com.example.shop.module.cart;

import java.util.List;

/** Bounded outcome of merging guest cart lines into a member cart. */
public class CartMergeResult {
    private final int requested;
    private final int merged;
    private final int failed;
    private final List<CartMergeFailure> failures;

    public CartMergeResult(int requested,
                           int merged,
                           int failed,
                           List<? extends CartMergeFailure> failures) {
        this.requested = requested;
        this.merged = merged;
        this.failed = failed;
        this.failures = failures == null ? List.of() : List.copyOf(failures);
    }

    public int getRequested() {
        return requested;
    }

    public int getMerged() {
        return merged;
    }

    public int getFailed() {
        return failed;
    }

    public List<CartMergeFailure> getFailures() {
        return failures;
    }
}
