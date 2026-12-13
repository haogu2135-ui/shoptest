import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { cartApi, createApiAbortController } from '../api';
import type { Language } from '../i18n';
import type { CartItem, ProductPublic as Product } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { hasAuthenticatedCartSession } from '../utils/cartSession';
import type { CheckoutTranslationFn } from '../utils/checkoutHelpers';
import { dispatchDomEvent } from '../utils/domEvents';
import { addGuestCartItem, getGuestCartItems } from '../utils/guestCart';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';

const normalizeCartItems = (items: unknown): CartItem[] => (Array.isArray(items) ? items : []);

const getAddedCheckoutableItemIds = (items: CartItem[], productId: number, canCheckout: (item: CartItem) => boolean) => {
  const ids: number[] = [];
  for (const item of items) {
    if (item.productId === productId && canCheckout(item)) ids.push(item.id);
  }
  return ids;
};

const appendUniqueIds = (currentIds: number[], addedIds: number[]) => {
  const nextIds = currentIds.slice();
  const seenIds = new Set(nextIds);
  for (const id of addedIds) {
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    nextIds.push(id);
  }
  return nextIds;
};

type UseCartRecoveryAddsParams = {
  canCheckout: (item: CartItem) => boolean;
  clearRecentProductsCache: () => void;
  hasStaleCartData: boolean;
  invalidateCartSnapshotRequests: () => number;
  isCurrentCartSnapshotRequest: (requestId: number) => boolean;
  language: Language;
  mountedRef: MutableRefObject<boolean>;
  navigate: NavigateFunction;
  normalizePositiveProductId: (value: unknown) => number | null;
  setAddingRecentId: Dispatch<SetStateAction<number | null>>;
  setCartItems: Dispatch<SetStateAction<CartItem[]>>;
  setSelectedIds: Dispatch<SetStateAction<number[]>>;
  t: CheckoutTranslationFn;
};

/**
 * Commercial cart recovery adds:
 * recently-viewed / suggested products re-enter cart with snapshot-safe selection.
 */
export const useCartRecoveryAdds = ({
  canCheckout,
  clearRecentProductsCache,
  hasStaleCartData,
  invalidateCartSnapshotRequests,
  isCurrentCartSnapshotRequest,
  language,
  mountedRef,
  navigate,
  normalizePositiveProductId,
  setAddingRecentId,
  setCartItems,
  setSelectedIds,
  t,
}: UseCartRecoveryAddsParams) => {
  const recoveryReadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    recoveryReadAbortRef.current?.abort();
    recoveryReadAbortRef.current = null;
  }, []);

  const addSuggestedProduct = useCallback(async (product: Product) => {
    if (hasStaleCartData) {
      throw new Error(t('pages.cart.staleDataWarning'));
    }
    if (hasPendingPurchaseChoice(product)) {
      throw new Error(t('pages.wishlist.selectOptions'));
    }
    const productId = normalizePositiveProductId(product.id);
    if (productId === null) {
      throw new Error(t('messages.addFailed'));
    }
    const cartSnapshotRequestId = invalidateCartSnapshotRequests();
    const productWithSafeId = { ...product, id: productId };
    const authenticated = hasAuthenticatedCartSession();
    if (authenticated) {
      const abortController = createApiAbortController();
      recoveryReadAbortRef.current?.abort();
      recoveryReadAbortRef.current = abortController;
      try {
        await cartApi.addItem(0, productId, 1, undefined, { signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted) return;
        const response = await cartApi.getItems(0, { signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted) return;
        const nextItems = normalizeCartItems(response.data);
        clearRecentProductsCache();
        if (isCurrentCartSnapshotRequest(cartSnapshotRequestId)) {
          setCartItems(nextItems);
          const addedItemIds = getAddedCheckoutableItemIds(nextItems, productId, canCheckout);
          setSelectedIds((ids) => appendUniqueIds(ids, addedItemIds));
          dispatchDomEvent('shop:cart-updated', { items: nextItems });
        }
        return;
      } catch (error) {
        if (!mountedRef.current || abortController.signal.aborted) return;
        throw error;
      } finally {
        if (recoveryReadAbortRef.current === abortController) recoveryReadAbortRef.current = null;
      }
    }
    const addedItem = addGuestCartItem(productWithSafeId, 1);
    if (!addedItem) {
      throw new Error(t('messages.addFailed'));
    }
    const nextItems = normalizeCartItems(getGuestCartItems());
    if (!mountedRef.current) return;
    setCartItems(nextItems);
    clearRecentProductsCache();
    const addedItemIds = getAddedCheckoutableItemIds(nextItems, productId, canCheckout);
    setSelectedIds((ids) => appendUniqueIds(ids, addedItemIds));
    dispatchDomEvent('shop:cart-updated');
  }, [
    canCheckout,
    clearRecentProductsCache,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    mountedRef,
    normalizePositiveProductId,
    setCartItems,
    setSelectedIds,
    t,
  ]);

  const addRecentProduct = useCallback(async (product: Product) => {
    if (hasPendingPurchaseChoice(product)) {
      navigate(`/products/${product.id}`);
      return;
    }
    setAddingRecentId(product.id);
    try {
      await addSuggestedProduct(product);
      if (mountedRef.current) {
        announceAccessibleMessage(t('messages.addCartSuccess'), 'success');
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(err, t('messages.addFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setAddingRecentId(null);
    }
  }, [addSuggestedProduct, language, navigate, setAddingRecentId, t]);

  return {
    addRecentProduct,
    addSuggestedProduct,
  };
};
