import { cartApi } from '../api';
import type { CartItem, CartMergeFailure, CartMergeItemPayload, CartMergeResponse } from '../types';
import { announceAccessibleMessage } from './accessibleMessage';
import { clearCheckoutCartItemIds } from './cartSession';
import { dispatchDomEvent } from './domEvents';
import { getGuestCartItems, replaceGuestCartItems } from './guestCart';
import { createGuestLineId } from './localIds';
import { reportNonBlockingError } from './nonBlockingError';

/** Matches backend CartService.MAX_MERGE_ITEMS. */
export const MAX_CART_MERGE_BATCH_SIZE = 50;

export type GuestCartMergeTranslator = (
  key: string,
  params?: Record<string, string | number>,
) => string;

export type GuestCartMergeOutcome = 'empty' | 'merged' | 'partial' | 'failed';

export type GuestCartMergeResult = {
  outcome: GuestCartMergeOutcome;
  requestedLines: number;
  requestedQuantity: number;
  mergedLines: number;
  mergedQuantity: number;
  addedQuantity: number;
  failedItems: CartItem[];
  failureReasons: string[];
  cleanupFailed?: boolean;
  items: CartItem[];
};

export type MergeGuestCartOptions = {
  t?: GuestCartMergeTranslator;
  announce?: boolean;
  shouldAnnounce?: () => boolean;
  mergeItems?: (items: CartMergeItemPayload[]) => Promise<{ data?: Partial<CartMergeResponse> }>;
  reportContext?: string;
};

let activeGuestCartMerge: Promise<GuestCartMergeResult> | null = null;

const normalizeItemQuantity = (quantity: unknown): number => {
  const numeric = Number(quantity);
  return Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : 1;
};

const toMergePayload = (item: CartItem): CartMergeItemPayload => ({
  sourceLineId: item.id,
  productId: item.productId,
  quantity: normalizeItemQuantity(item.quantity),
  ...(item.selectedSpecs ? { selectedSpecs: item.selectedSpecs } : {}),
});

const collectUniqueReason = (reasons: string[], rawReason: unknown) => {
  const normalized = String(rawReason || '').replace(/\s+/g, ' ').trim();
  if (!normalized || reasons.includes(normalized) || reasons.length >= 3) {
    return;
  }
  reasons.push(normalized);
};

const announceGuestCartMergeOutcome = (
  result: GuestCartMergeResult,
  t?: GuestCartMergeTranslator,
) => {
  if (!t || result.outcome === 'empty') return;
  if (result.cleanupFailed) {
    announceAccessibleMessage(t('pages.auth.cartMergeCleanupFailed', { count: result.mergedQuantity }), 'warning');
    return;
  }
  const primaryReason = result.failureReasons[0] || '';
  if (result.mergedLines > 0 && result.addedQuantity === 0) {
    announceAccessibleMessage(result.failedItems.length
      ? t('pages.auth.cartMergeReplayPartial', { failed: result.failedItems.length })
      : t('pages.auth.cartMergeReplay'), result.failedItems.length ? 'warning' : 'success');
    return;
  }
  if (result.outcome === 'merged') {
    announceAccessibleMessage(
      t('pages.auth.cartMerged', { count: result.addedQuantity }),
      'success',
    );
    return;
  }
  if (result.outcome === 'partial') {
    const message = primaryReason
      ? t('pages.auth.cartMergePartialWithReason', {
        count: result.addedQuantity,
        failed: result.failedItems.length,
        reason: primaryReason,
        defaultValue: 'Moved {count} items from your guest cart; {failed} could not be merged ({reason})',
      })
      : t('pages.auth.cartMergePartial', {
        count: result.addedQuantity,
        failed: result.failedItems.length,
      });
    announceAccessibleMessage(message, 'warning');
    return;
  }
  const failedMessage = primaryReason
    ? t('pages.auth.cartMergeFailedWithReason', {
      count: result.failedItems.length,
      reason: primaryReason,
      defaultValue: 'Could not merge {count} guest cart items ({reason}). They were kept for review.',
    })
    : t('pages.auth.cartMergeFailed', {
      count: result.failedItems.length,
      defaultValue: 'Could not merge {count} guest cart items. They were kept in your guest cart for review.',
    });
  announceAccessibleMessage(failedMessage, 'warning');
};

const executeGuestCartMerge = async (
  options: MergeGuestCartOptions = {},
): Promise<GuestCartMergeResult> => {
  const guestItems = getGuestCartItems();
  if (!Array.isArray(guestItems) || guestItems.length === 0) {
    return {
      outcome: 'empty',
      requestedLines: 0,
      requestedQuantity: 0,
      mergedLines: 0,
      mergedQuantity: 0,
      addedQuantity: 0,
      failedItems: [],
      failureReasons: [],
      items: [],
    };
  }

  const mergeCall = options.mergeItems || ((payload: CartMergeItemPayload[]) => cartApi.merge(payload));
  const reportContext = options.reportContext || 'guestCartMerge.mergeGuestCartOnSignIn';
  const failedItems: CartItem[] = [];
  const failureReasons: string[] = [];
  let requestedQuantity = 0;
  let mergedLines = 0;
  let mergedQuantity = 0;
  let addedQuantity = 0;
  let latestItems: CartItem[] = [];

  for (const item of guestItems) {
    requestedQuantity += normalizeItemQuantity(item.quantity);
  }

  for (let start = 0; start < guestItems.length; start += MAX_CART_MERGE_BATCH_SIZE) {
    const batch = guestItems.slice(start, start + MAX_CART_MERGE_BATCH_SIZE);
    const payload = batch.map(toMergePayload);
    try {
      const response = await mergeCall(payload);
      const data = response?.data || {};
      const batchFailures: CartMergeFailure[] = Array.isArray(data.failures) ? data.failures : [];
      const failedBatchIndices = new Set<number>();

      for (const failure of batchFailures) {
        if (!failure || typeof failure !== 'object') continue;
        if (
          typeof failure.index === 'number'
          && Number.isInteger(failure.index)
          && failure.index >= 0
          && failure.index < batch.length
        ) {
          failedBatchIndices.add(failure.index);
        }
      }

      // Only discard local lines when every outcome can be tied to this batch.
      if (data.requested !== batch.length || !Array.isArray(data.failures)
        || failedBatchIndices.size !== batchFailures.length || data.failed !== failedBatchIndices.size
        || data.merged !== batch.length - failedBatchIndices.size
        || batchFailures.some(failure => failure.productId !== batch[failure.index].productId)) {
        throw new Error('Inconsistent cart merge response');
      }
      const accepted = payload.reduce((sum, line, index) => sum + (failedBatchIndices.has(index) ? 0 : line.quantity), 0);
      const added = data.addedQuantity === undefined ? accepted : data.addedQuantity;
      if (!Number.isSafeInteger(added) || added < 0 || added > accepted) {
        throw new Error('Inconsistent cart merge quantity');
      }
      addedQuantity += added;
      for (const failure of batchFailures) collectUniqueReason(failureReasons, failure.error);

      for (let index = 0; index < batch.length; index += 1) {
        const item = batch[index];
        if (failedBatchIndices.has(index)) {
          failedItems.push(item);
        } else {
          mergedLines += 1;
          mergedQuantity += normalizeItemQuantity(item.quantity);
        }
      }

      if (Array.isArray(data.items)) {
        latestItems = data.items;
      }
    } catch (error) {
      reportNonBlockingError(reportContext, error);
      for (const item of batch) {
        failedItems.push(item);
      }
    }
  }

  // Reconcile against the current local cart before replacing it. The shopper
  // can add or edit a guest line in another tab while sign-in merge requests
  // are in flight; replacing with only the original failures would otherwise
  // silently delete those newer local changes.
  const currentGuestItems = getGuestCartItems();
  const originalById = new Map<number, CartItem>();
  for (const item of guestItems) originalById.set(item.id, item);
  const failedIds = new Set(failedItems.map((item) => item.id));
  const remainingGuestItems: CartItem[] = [];
  const usedIds = new Set(currentGuestItems.map(item => item.id));
  for (const current of currentGuestItems) {
    const original = originalById.get(current.id);
    if (!original) {
      remainingGuestItems.push(current);
      continue;
    }
    if (failedIds.has(current.id)) {
      remainingGuestItems.push(current);
      continue;
    }
    const sameSelection = current.productId === original.productId
      && (current.selectedSpecs || '') === (original.selectedSpecs || '');
    const currentQuantity = normalizeItemQuantity(current.quantity);
    const originalQuantity = normalizeItemQuantity(original.quantity);
    if (!sameSelection || currentQuantity > originalQuantity) {
      // A residual is a new line, not a retry of the acknowledged quantity.
      const id = createGuestLineId(usedIds);
      usedIds.add(id);
      remainingGuestItems.push({
        ...current,
        id,
        quantity: sameSelection ? currentQuantity - originalQuantity : currentQuantity,
      });
    }
  }
  // An empty read can also mean blocked storage. Never write back an empty snapshot in that case.
  const cleanupFailed = mergedQuantity > 0 && (currentGuestItems.length === 0 || !replaceGuestCartItems(remainingGuestItems));
  if (mergedQuantity > 0) {
    clearCheckoutCartItemIds();
    dispatchDomEvent('shop:cart-updated', latestItems.length > 0 ? { items: latestItems } : undefined);
  }

  const outcome: GuestCartMergeOutcome = mergedQuantity > 0 && failedItems.length === 0 && !cleanupFailed
    ? 'merged'
    : mergedQuantity > 0
      ? 'partial'
      : 'failed';

  const result: GuestCartMergeResult = {
    outcome,
    requestedLines: guestItems.length,
    requestedQuantity,
    mergedLines,
    mergedQuantity,
    addedQuantity,
    failedItems,
    failureReasons,
    cleanupFailed,
    items: latestItems,
  };

  const canAnnounce = options.announce !== false && (!options.shouldAnnounce || options.shouldAnnounce());
  if (canAnnounce) {
    announceGuestCartMergeOutcome(result, options.t);
  }

  return result;
};

/**
 * Atomically merges local guest cart items into the signed-in member's cart
 * via `POST /cart/me/merge` (chunked at 50 items per request), retaining only
 * failed lines locally and guarding against concurrent double-merges.
 */
export const mergeGuestCartOnSignIn = (
  options: MergeGuestCartOptions = {},
): Promise<GuestCartMergeResult> => {
  if (activeGuestCartMerge) {
    return activeGuestCartMerge;
  }
  const mergePromise = executeGuestCartMerge(options).finally(() => {
    if (activeGuestCartMerge === mergePromise) {
      activeGuestCartMerge = null;
    }
  });
  activeGuestCartMerge = mergePromise;
  return mergePromise;
};
