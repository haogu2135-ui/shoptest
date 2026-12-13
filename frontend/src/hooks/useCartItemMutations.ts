import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { cartApi, wishlistApi } from '../api';
import type { Language } from '../i18n';
import type { CartItem } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { hasAuthenticatedCartSession } from '../utils/cartSession';
import type { CheckoutTranslationFn } from '../utils/checkoutHelpers';
import { conversionConfig } from '../utils/conversionConfig';
import { dispatchDomEvent } from '../utils/domEvents';
import { getGuestCartItems, reconcileGuestCartWithProducts, removeGuestCartItem, removeGuestCartItems } from '../utils/guestCart';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  getSavedForLaterItems,
  moveGuestSavedItemToCart,
  removeSavedForLaterItem,
  removeSavedForLaterProduct,
  replaceSavedForLaterItems,
  saveCartItemForLater,
  type SavedForLaterItem,
} from '../utils/saveForLater';

const normalizeCartItems = (items: unknown): CartItem[] => (Array.isArray(items) ? items : []);
const normalizeSavedForLaterItems = (items: unknown): SavedForLaterItem[] => (Array.isArray(items) ? items : []);
const getSavedForLaterItemsSnapshot = () => normalizeSavedForLaterItems(getSavedForLaterItems());
const getCheckoutableItemIds = (items: CartItem[], canCheckout: (item: CartItem) => boolean) => {
  const ids: number[] = [];
  items.forEach((item) => {
    if (canCheckout(item)) ids.push(item.id);
  });
  return ids;
};

type UseCartItemMutationsParams = {
  canCheckout: (item: CartItem) => boolean;
  cartItems: CartItem[];
  cancelPendingQuantitySync: (itemIds: number[]) => void;
  clearRecentProductsCache: () => void;
  getCartItemName: (item: Pick<CartItem, 'productId' | 'productName'>) => string;
  hasStaleCartData: boolean;
  invalidateCartSnapshotRequests: () => number;
  isCurrentCartSnapshotRequest: (requestId: number) => boolean;
  language: Language;
  mountedRef: MutableRefObject<boolean>;
  navigate?: NavigateFunction;
  removingItemIds: number[];
  resetCheckoutStateAfterCartMutation: () => void;
  restoringSaved: boolean;
  restoringSavedItemIds: number[];
  setCartItems: Dispatch<SetStateAction<CartItem[]>>;
  setRemovingItemIds: Dispatch<SetStateAction<number[]>>;
  setRestoringSaved: Dispatch<SetStateAction<boolean>>;
  setRestoringSavedItemIds: Dispatch<SetStateAction<number[]>>;
  setSavedItems: Dispatch<SetStateAction<SavedForLaterItem[]>>;
  setSelectedIds: Dispatch<SetStateAction<number[]>>;
  t: CheckoutTranslationFn;
};

/**
 * Commercial cart item mutations:
 * remove / bulk-remove, save-for-later, and restore saved items without rolling back stale cart rows.
 */
export const useCartItemMutations = ({
  canCheckout,
  cartItems,
  cancelPendingQuantitySync,
  clearRecentProductsCache,
  getCartItemName,
  hasStaleCartData,
  invalidateCartSnapshotRequests,
  isCurrentCartSnapshotRequest,
  language,
  mountedRef,
  navigate,
  removingItemIds,
  resetCheckoutStateAfterCartMutation,
  restoringSaved,
  restoringSavedItemIds,
  setCartItems,
  setRemovingItemIds,
  setRestoringSaved,
  setRestoringSavedItemIds,
  setSavedItems,
  setSelectedIds,
  t,
}: UseCartItemMutationsParams) => {
  const cartItemsRef = useRef<CartItem[]>(cartItems);
  cartItemsRef.current = cartItems;
  const removeItem = useCallback(async (itemId: number) => {
    if (hasStaleCartData) return;
    if (removingItemIds.includes(itemId)) return;
    const mutationRequestId = invalidateCartSnapshotRequests();
    cancelPendingQuantitySync([itemId]);
    try {
      setRemovingItemIds((ids) => Array.from(new Set([...ids, itemId])));
      const authenticated = hasAuthenticatedCartSession();
      if (authenticated) {
        await cartApi.removeItem(itemId);
        if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
        const nextItems = cartItemsRef.current.filter((item) => item.id !== itemId);
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
      } else {
        const nextItems = removeGuestCartItem(itemId);
        if (!nextItems) {
          announceAccessibleMessage(t('messages.guestCartSaveFailed'), 'error');
          return;
        }
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
      }
      announceAccessibleMessage(t('messages.deleteSuccess'), 'success');
      setSelectedIds((ids) => ids.filter((id) => id !== itemId));
      resetCheckoutStateAfterCartMutation();
      dispatchDomEvent('shop:cart-updated', { items: cartItemsRef.current });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.deleteFailed'), language), 'error');
    } finally {
      if (mountedRef.current) {
        setRemovingItemIds((ids) => ids.filter((id) => id !== itemId));
      }
    }
  }, [
    cancelPendingQuantitySync,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    removingItemIds,
    resetCheckoutStateAfterCartMutation,
    setCartItems,
    setRemovingItemIds,
    setSelectedIds,
    t,
  ]);

  const saveForLater = useCallback(async (item: CartItem) => {
    if (hasStaleCartData) return;
    if (removingItemIds.includes(item.id)) return;
    const mutationRequestId = invalidateCartSnapshotRequests();
    cancelPendingQuantitySync([item.id]);
    const previousSavedItems = getSavedForLaterItemsSnapshot();
    const savedItem = saveCartItemForLater(item);
    if (!savedItem) {
      announceAccessibleMessage(t('messages.operationFailed'), 'error');
      return;
    }
    setSavedItems(getSavedForLaterItemsSnapshot());
    setRemovingItemIds((ids) => Array.from(new Set([...ids, item.id])));
    try {
      const authenticated = hasAuthenticatedCartSession();
      if (authenticated) {
        await cartApi.removeItem(item.id);
        if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
        const nextItems = cartItemsRef.current.filter((cartItem) => cartItem.id !== item.id);
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
      } else {
        const nextItems = removeGuestCartItem(item.id);
        if (!nextItems) throw new Error(t('messages.guestCartSaveFailed'));
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
      }
      setSelectedIds((ids) => ids.filter((id) => id !== item.id));
      resetCheckoutStateAfterCartMutation();
      announceAccessibleMessage(t('pages.cart.savedForLater'), 'success');
      dispatchDomEvent('shop:cart-updated', { items: cartItemsRef.current });
    } catch (error: unknown) {
      replaceSavedForLaterItems(previousSavedItems);
      if (!mountedRef.current) return;
      setSavedItems(previousSavedItems);
      announceAccessibleMessage(getApiErrorMessage(error, t('messages.operationFailed'), language), 'error');
    } finally {
      if (mountedRef.current) {
        setRemovingItemIds((ids) => ids.filter((id) => id !== item.id));
      }
    }
  }, [
    cancelPendingQuantitySync,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    removingItemIds,
    resetCheckoutStateAfterCartMutation,
    setCartItems,
    setRemovingItemIds,
    setSavedItems,
    setSelectedIds,
    t,
  ]);

  const moveSavedItemToCart = useCallback(async (item: SavedForLaterItem) => {
    if (hasStaleCartData) return;
    if (restoringSaved || restoringSavedItemIds.includes(item.id)) return;
    const cartSnapshotRequestId = invalidateCartSnapshotRequests();
    setRestoringSavedItemIds((ids) => Array.from(new Set([...ids, item.id])));
    try {
      const authenticated = hasAuthenticatedCartSession();
      if (authenticated) {
        await cartApi.addItem(0, item.productId, item.quantity, item.selectedSpecs);
        const response = await cartApi.getItems(0);
        if (!mountedRef.current) return;
        if (isCurrentCartSnapshotRequest(cartSnapshotRequestId)) {
          const nextItems = normalizeCartItems(response.data);
          cartItemsRef.current = nextItems;
          setCartItems(nextItems);
          clearRecentProductsCache();
          setSelectedIds(getCheckoutableItemIds(nextItems, canCheckout));
        } else return;
      } else {
        if (!moveGuestSavedItemToCart(item.id, getCartItemName(item))) {
          announceAccessibleMessage(t('messages.guestCartAddFailed'), 'error');
          return;
        }
        let nextItems = normalizeCartItems(getGuestCartItems());
        if (typeof reconcileGuestCartWithProducts === 'function') {
          try {
            nextItems = normalizeCartItems(await reconcileGuestCartWithProducts({ bypassCache: true }));
          } catch (reconcileError) {
            reportNonBlockingError('Cart.reconcileRestoredSavedGuestItem', reconcileError);
          }
        }
        if (!mountedRef.current || !isCurrentCartSnapshotRequest(cartSnapshotRequestId)) return;
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
        clearRecentProductsCache();
        setSelectedIds(getCheckoutableItemIds(nextItems, canCheckout));
      }
      if (authenticated) removeSavedForLaterProduct(item.productId, item.selectedSpecs);
      setSavedItems(getSavedForLaterItemsSnapshot());
      announceAccessibleMessage(t('pages.cart.movedToCart'), 'success');
      dispatchDomEvent('shop:cart-updated', { items: cartItemsRef.current });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    } finally {
      if (mountedRef.current) {
        setRestoringSavedItemIds((ids) => ids.filter((id) => id !== item.id));
      }
    }
  }, [
    canCheckout,
    clearRecentProductsCache,
    getCartItemName,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    restoringSaved,
    restoringSavedItemIds,
    setCartItems,
    setRestoringSavedItemIds,
    setSavedItems,
    setSelectedIds,
    t,
  ]);

  const moveSavedItemsToCart = useCallback(async (items: SavedForLaterItem[]) => {
    if (hasStaleCartData) return;
    if (items.length === 0) return;
    const targetItems = items.slice(0, conversionConfig.saveForLater.maxBulkRestoreItems);
    const cartSnapshotRequestId = invalidateCartSnapshotRequests();
    setRestoringSaved(true);
    try {
      const authenticated = hasAuthenticatedCartSession();
      let restoredItems = targetItems;
      if (authenticated) {
        const results = await allSettledWithConcurrency(
          targetItems,
          (item) => cartApi.addItem(0, item.productId, item.quantity, item.selectedSpecs),
        );
        if (!mountedRef.current || !isCurrentCartSnapshotRequest(cartSnapshotRequestId)) return;
        restoredItems = targetItems.filter((_, index) => results[index].status === 'fulfilled');
        const failedResult = results.find((result) => result.status === 'rejected') as PromiseRejectedResult | undefined;
        if (restoredItems.length === 0) {
          announceAccessibleMessage(getApiErrorMessage(failedResult?.reason, t('messages.operationFailed'), language), 'error');
          return;
        }
        const response = await cartApi.getItems(0);
        if (!mountedRef.current) return;
        if (isCurrentCartSnapshotRequest(cartSnapshotRequestId)) {
          const nextItems = normalizeCartItems(response.data);
          cartItemsRef.current = nextItems;
          setCartItems(nextItems);
          clearRecentProductsCache();
          setSelectedIds(nextItems.filter(canCheckout).map((cartItem) => cartItem.id));
        } else return;
      } else {
        restoredItems = targetItems.filter(item => moveGuestSavedItemToCart(item.id, getCartItemName(item)));
        if (!restoredItems.length) {
          announceAccessibleMessage(t('messages.guestCartAddFailed'), 'error');
          return;
        }
        let nextItems = normalizeCartItems(getGuestCartItems());
        if (typeof reconcileGuestCartWithProducts === 'function') {
          try {
            nextItems = normalizeCartItems(await reconcileGuestCartWithProducts({ bypassCache: true }));
          } catch (reconcileError) {
            reportNonBlockingError('Cart.reconcileRestoredSavedGuestItems', reconcileError);
          }
        }
        if (!mountedRef.current || !isCurrentCartSnapshotRequest(cartSnapshotRequestId)) return;
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
        clearRecentProductsCache();
        setSelectedIds(nextItems.filter(canCheckout).map((cartItem) => cartItem.id));
      }
      if (authenticated) {
        for (const item of restoredItems) removeSavedForLaterProduct(item.productId, item.selectedSpecs);
      }
      setSavedItems(getSavedForLaterItemsSnapshot());
      if (restoredItems.length === targetItems.length) {
        announceAccessibleMessage(t('pages.cart.movedSavedBatch', { count: restoredItems.length }), 'success');
      } else {
        announceAccessibleMessage(t('pages.cart.movedSavedBatchPartial', { count: restoredItems.length, failed: targetItems.length - restoredItems.length }), 'warning');
      }
      dispatchDomEvent('shop:cart-updated', { items: cartItemsRef.current });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    } finally {
      if (mountedRef.current) setRestoringSaved(false);
    }
  }, [
    canCheckout,
    clearRecentProductsCache,
    getCartItemName,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    setCartItems,
    setRestoringSaved,
    setSavedItems,
    setSelectedIds,
    t,
  ]);

  const removeSavedItem = useCallback((itemId: number) => {
    const remaining = normalizeSavedForLaterItems(removeSavedForLaterItem(itemId));
    setSavedItems(remaining);
    if (remaining.some(item => item.id === itemId)) {
      announceAccessibleMessage(t('messages.guestCartSaveFailed'), 'error');
      return;
    }
    announceAccessibleMessage(t('messages.deleteSuccess'), 'success');
  }, [setSavedItems, t]);

  const removeItems = useCallback(async (itemIds: number[], successMessage: string) => {
    if (hasStaleCartData) return;
    if (itemIds.length === 0) return;
    const normalizedIds: number[] = [];
    const normalizedIdSet = new Set<number>();
    for (const itemId of itemIds) {
      if (normalizedIdSet.has(itemId)) continue;
      normalizedIdSet.add(itemId);
      normalizedIds.push(itemId);
    }
    const mutationRequestId = invalidateCartSnapshotRequests();
    cancelPendingQuantitySync(normalizedIds);
    try {
      setRemovingItemIds((ids) => {
        const next = ids.slice();
        for (const id of normalizedIds) {
          if (!next.includes(id)) next.push(id);
        }
        return next;
      });
      const authenticated = hasAuthenticatedCartSession();
      if (authenticated) {
        await cartApi.removeItems(normalizedIds);
        if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
        const nextItems = cartItemsRef.current.filter((item) => !normalizedIds.includes(item.id));
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
      } else {
        const nextItems = removeGuestCartItems(normalizedIds);
        if (!nextItems) {
          announceAccessibleMessage(t('messages.guestCartSaveFailed'), 'error');
          return;
        }
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
      }
      setSelectedIds((ids) => ids.filter((id) => !normalizedIdSet.has(id)));
      resetCheckoutStateAfterCartMutation();
      announceAccessibleMessage(successMessage, 'success');
      dispatchDomEvent('shop:cart-updated', { items: cartItemsRef.current });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.deleteFailed'), language), 'error');
    } finally {
      if (mountedRef.current) {
        setRemovingItemIds((ids) => ids.filter((id) => !normalizedIdSet.has(id)));
      }
    }
  }, [
    cancelPendingQuantitySync,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    resetCheckoutStateAfterCartMutation,
    setCartItems,
    setRemovingItemIds,
    setSelectedIds,
    t,
  ]);

  const moveItemToWishlist = useCallback(async (item: CartItem) => {
    if (hasStaleCartData) return;
    if (removingItemIds.includes(item.id)) return;
    const authenticated = hasAuthenticatedCartSession();
    if (!authenticated) {
      announceAccessibleMessage(t('pages.cart.moveToWishlistLogin'), 'warning');
      navigate?.(buildLoginUrlFromWindow());
      return;
    }
    const mutationRequestId = invalidateCartSnapshotRequests();
    cancelPendingQuantitySync([item.id]);
    setRemovingItemIds((ids) => Array.from(new Set([...ids, item.id])));
    try {
      let alreadyWishlisted = false;
      if (typeof wishlistApi?.check === 'function') {
        const checkRes = await wishlistApi.check(0, item.productId);
        alreadyWishlisted = Boolean(checkRes?.data?.wishlisted);
      }
      if (!alreadyWishlisted && typeof wishlistApi?.toggle === 'function') {
        await wishlistApi.toggle(0, item.productId);
      }
      await cartApi.removeItem(item.id);
      if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
      const nextItems = cartItemsRef.current.filter((cartItem) => cartItem.id !== item.id);
      cartItemsRef.current = nextItems;
      setCartItems(nextItems);
      setSelectedIds((ids) => ids.filter((id) => id !== item.id));
      resetCheckoutStateAfterCartMutation();
      announceAccessibleMessage(t('pages.cart.movedToWishlist'), 'success');
      dispatchDomEvent('shop:wishlist-updated');
      dispatchDomEvent('shop:cart-updated', { items: cartItemsRef.current });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.cart.moveToWishlistFailed'), language), 'error');
    } finally {
      if (mountedRef.current) {
        setRemovingItemIds((ids) => ids.filter((id) => id !== item.id));
      }
    }
  }, [
    cancelPendingQuantitySync,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    navigate,
    removingItemIds,
    resetCheckoutStateAfterCartMutation,
    setCartItems,
    setRemovingItemIds,
    setSelectedIds,
    t,
  ]);

  return {
    moveItemToWishlist,
    moveSavedItemToCart,
    moveSavedItemsToCart,
    removeItem,
    removeItems,
    removeSavedItem,
    saveForLater,
  };
};
