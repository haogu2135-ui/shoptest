import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { cartApi, couponApi, createApiAbortController, productApi } from '../api';
import type { CartItem, ProductPublic as Product, ProductVariant, UserCoupon } from '../types';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useMarket } from '../hooks/useMarket';
import { useCartQuantitySync } from '../hooks/useCartQuantitySync';
import { useCartCheckoutSubmit } from '../hooks/useCartCheckoutSubmit';
import { useCartItemMutations } from '../hooks/useCartItemMutations';
import { useCartQuantityActions } from '../hooks/useCartQuantityActions';
import { useCartRecoveryAdds } from '../hooks/useCartRecoveryAdds';
import { useCartSessionData } from '../hooks/useCartSessionData';
import {
  clearSavedForLaterItems,
  clearSavedItemsAccountAware,
  getActiveSavedForLaterItems,
  loadSavedForLaterItems,
  moveAllSavedItemsToCartAccountAware,
  moveSavedItemToCartAccountAware,
  removeSavedItemAccountAware,
  replaceSavedForLaterItems,
  SAVE_FOR_LATER_UPDATED_EVENT,
  saveCartItemForLater,
  saveItemForLaterAccountAware,
  syncGuestSavedItemsToAccount,
  type SavedForLaterItem,
} from '../utils/saveForLater';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { AUTH_SESSION_CHANGED_EVENT } from '../utils/authEvents';
import { hasAuthenticatedCartSession } from '../utils/cartSession';
import { conversionConfig } from '../utils/conversionConfig';
import { getNearestCartBenefitTarget, isGiftUnlocked } from '../utils/cartBenefits';
import { formatMarketMoney, isNonBaseCurrency } from '../utils/market';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  canCartItemCheckout as canCheckout,
  deriveCartShippingSummary,
  roundCartMoney,
} from '../utils/cartUi';
import { dispatchDomEvent } from '../utils/domEvents';
import { getGuestCartItems, removeGuestCartItems, replaceGuestCartItems } from '../utils/guestCart';
import { localizeProduct } from '../utils/localizedProduct';
import { getLocalizedOptionLabel } from '../utils/localizedProductOptions';
import { useNativeBackHandler } from '../utils/nativeBack';
import {
  getOptionValueStockState,
  getProductOptionGroups,
  getProductVariants,
  selectInStockCartOption,
} from '../utils/productOptions';
import { getSessionStorageItem, removeSessionStorageItem, setSessionStorageItem } from '../utils/safeStorage';
import { parseSelectedSpecs } from '../utils/selectedSpecs';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import ShopButton from '../components/ShopButton';
import ShopModal from '../components/ShopModal';
import AddOnAssistant from '../components/AddOnAssistant';
import {
  buildCartActionLabels,
  buildCartHeroHighlightDescriptors,
  buildCartShippingPresentation,
  buildCartSummaryCardDescriptors,
  clearRecentProductsCache,
  deriveCartCheckoutMetrics,
  deriveCartSavingsBreakdown,
  getLineTotal,
  getSavedAgeDays,
  getSavedForLaterItemsSnapshot,
  normalizePositiveProductId,
  resolveCartNextActionDescriptor,
} from './cartHelpers';
import { CartFullEmptyState, CartLoadErrorState, CartLoadingState } from './cartShellStates';
import {
  buildCartSelectionPromoSignature,
  buildGuestCartOptionSwappedItems,
  buildNextSelectedSpecsForOptionSwitch,
  CartInlineEmptyPanel,
  CartOptionSummary,
  previewCartOption,
  CartOrderSummary,
  CartPaymentReturnBanner,
  executeAuthenticatedOptionSwitch,
  extractTopWalletCouponChips,
  PENDING_CHECKOUT_PROMO_KEY,
  type CartPromoPreviewState,
} from './cartConversionPanels';
import { CartLineItems } from './cartLineItems';
import { CartSavedPanel } from './cartSavedPanel';
import { CartBulkReadinessPanel, CartHeroOverview, CartRecentRecoveryPanel } from './cartOverviewPanels';
import './Cart.css';

export { deriveCartCheckoutMetrics } from './cartHelpers';

const PENDING_PROMO_SYNC_EVENT = 'shop:pending-promo-updated';

const GUEST_PROMO_REASON_CODES = new Set([
  'CODE_REQUIRED',
  'INVALID_CODE',
  'COUPON_NOT_FOUND',
  'COUPON_INACTIVE',
  'COUPON_NOT_STARTED',
  'COUPON_EXPIRED',
  'COUPON_OUT_OF_STOCK',
  'EMPTY_CART',
  'SCOPE_NOT_APPLICABLE',
  'MIN_SPEND_NOT_MET',
  'COUPON_NOT_APPLICABLE',
]);

const resolveLocalizedPromoReason = (
  quote: { reasonCode?: string | null; reason?: string | null } | null | undefined,
  t: (key: string) => string,
): string => {
  const normalizedReasonCode = String(quote?.reasonCode || '').trim().toUpperCase();
  if (normalizedReasonCode && GUEST_PROMO_REASON_CODES.has(normalizedReasonCode)) {
    const key = `pages.checkout.promoReasonCodes.${normalizedReasonCode}`;
    const translated = t(key);
    if (translated && translated !== key) {
      return translated;
    }
  }
  return String(quote?.reason || '').trim();
};

const Cart: React.FC = () => {
  const hasAccountSaveForLaterStore = (
    typeof loadSavedForLaterItems === 'function'
    && typeof syncGuestSavedItemsToAccount === 'function'
    && typeof saveItemForLaterAccountAware === 'function'
    && typeof removeSavedItemAccountAware === 'function'
    && typeof moveSavedItemToCartAccountAware === 'function'
  );
  const readActiveSavedItemsSnapshot = useCallback((): SavedForLaterItem[] => {
    if (typeof getActiveSavedForLaterItems === 'function') {
      const items = getActiveSavedForLaterItems();
      return Array.isArray(items) ? items : [];
    }
    return getSavedForLaterItemsSnapshot();
  }, []);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [savedItems, setSavedItems] = useState<SavedForLaterItem[]>(() => (
    typeof getActiveSavedForLaterItems === 'function'
      ? (Array.isArray(getActiveSavedForLaterItems()) ? getActiveSavedForLaterItems() : [])
      : getSavedForLaterItemsSnapshot()
  ));
  const [recentProducts, setRecentProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadErrorMessage, setLoadErrorMessage] = useState<string | null>(null);
  const [restoringSaved, setRestoringSaved] = useState(false);
  const [restoringSavedItemIds, setRestoringSavedItemIds] = useState<number[]>([]);
  const [addingRecentId, setAddingRecentId] = useState<number | null>(null);
  const [updatingItemIds, setUpdatingItemIds] = useState<number[]>([]);
  const [removingItemIds, setRemovingItemIds] = useState<number[]>([]);
  const [quantityDrafts, setQuantityDrafts] = useState<Record<number, string>>({});
  const cartItemsRef = useRef<CartItem[]>([]);
  cartItemsRef.current = cartItems;
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const checkoutSubmittingRef = useRef(false);
  const [promoCodeInput, setPromoCodeInput] = useState(() => String(getSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY) || '').trim().toUpperCase());
  const [appliedPromoPreview, setAppliedPromoPreview] = useState<CartPromoPreviewState | null>(null);
  const [promoApplying, setPromoApplying] = useState(false);
  const [promoErrorMessage, setPromoErrorMessage] = useState<string | null>(null);
  const [walletCoupons, setWalletCoupons] = useState<UserCoupon[]>([]);
  const walletCouponsRef = useRef<UserCoupon[]>([]);
  const promoQuoteAbortRef = useRef<AbortController | null>(null);
  const promoRequoteAbortRef = useRef<AbortController | null>(null);
  const appliedPromoSignatureRef = useRef('');
  const appliedPromoPreviewRef = useRef<CartPromoPreviewState | null>(null);
  appliedPromoPreviewRef.current = appliedPromoPreview;
  const promoApplyingRef = useRef(false);
  const walletCouponsCount = walletCoupons.length;
  const walletCouponChips = useMemo(() => extractTopWalletCouponChips(walletCoupons, 2), [walletCoupons]);
  const [optionSwitcherItem, setOptionSwitcherItem] = useState<CartItem | null>(null);
  const [optionSwitcherProduct, setOptionSwitcherProduct] = useState<Product | null>(null);
  const [optionSwitcherLoading, setOptionSwitcherLoading] = useState(false);
  const [optionSwitcherOptions, setOptionSwitcherOptions] = useState<Record<string, string>>({});
  const [optionSwitcherSubmitting, setOptionSwitcherSubmitting] = useState(false);
  const [optionSwitcherError, setOptionSwitcherError] = useState<string | null>(null);
  const optionSwitcherAbortRef = useRef<AbortController | null>(null);
  const optionSwitcherSubmittingRef = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();
  const lastScrolledHashRef = useRef<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const paymentReturnStatus = String(searchParams.get('payment') || '').trim().toLowerCase();
  const paymentReturnOrderNo = String(searchParams.get('orderNo') || searchParams.get('order') || '').trim();
  const paymentReturnIncomplete = paymentReturnStatus === 'cancelled'
    || paymentReturnStatus === 'canceled'
    || paymentReturnStatus === 'failed';
  const clearPaymentReturnParams = useCallback(() => {
    if (!searchParams.has('payment') && !searchParams.has('orderNo') && !searchParams.has('order') && !searchParams.has('orderId')) {
      return;
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('payment');
    nextParams.delete('orderNo');
    nextParams.delete('order');
    nextParams.delete('orderId');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);
  const { t, language } = useLanguage();
  usePageTitle(t('pages.cart.title'));
  useDocumentMeta({
    title: t('pages.cart.title'),
    description: t('common.siteDescription'),
    path: '/cart',
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });
  const { currency, market, formatMoney } = useMarket();
  const getCartItemName = useCallback((item: Pick<CartItem, 'productId' | 'productName'>) => (
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId })
  ), [t]);
  const getCartProductName = useCallback((product: Pick<Product, 'id' | 'name'>) => (
    (product.name || '').trim() || t('pages.profile.productFallback', { id: product.id })
  ), [t]);
  const {
    fetchCartItems,
    handleQuantitySyncError,
    invalidateCartSnapshotRequests,
    isCartMounted,
    isCurrentCartSnapshotRequest,
    mountedRef,
    resetCheckoutStateAfterCartMutation,
  } = useCartSessionData({
    cartItems,
    language,
    setCartItems,
    setLoadError,
    setLoadErrorMessage,
    setLoading,
    setQuantityDrafts,
    setRecentProducts,
    setSavedItems,
    setSelectedIds,
    t,
  });

  const hasStaleCartData = loadError && cartItems.length > 0;

  const clearQuantityPendingState = useCallback((itemIds: number[]) => {
    if (!mountedRef.current || itemIds.length === 0) return;
    const pendingIds = new Set(itemIds);
    setUpdatingItemIds((ids) => ids.filter((id) => !pendingIds.has(id)));
  }, [mountedRef]);

  const setQuantityPending = useCallback((itemId: number, pending: boolean) => {
    if (!mountedRef.current) return;
    setUpdatingItemIds((ids) => {
      const next = new Set(ids);
      if (pending) next.add(itemId);
      else next.delete(itemId);
      return Array.from(next);
    });
  }, [mountedRef]);

  const {
    cancelQuantitySync: cancelPendingQuantitySync,
    flushPendingQuantityUpdates,
    hasPendingQuantityTimer,
    scheduleQuantitySync,
  } = useCartQuantitySync({
    getCartItems: () => cartItemsRef.current,
    isMounted: isCartMounted,
    onQuantitySyncError: handleQuantitySyncError,
    setQuantityPending,
    clearQuantityPending: clearQuantityPendingState,
  });

  const { updateQuantity } = useCartQuantityActions({
    t,
    hasPendingQuantityTimer,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    scheduleQuantitySync,
    setCartItems,
    setQuantityDrafts,
  });

  const {
    moveItemToWishlist,
    moveSavedItemToCart: moveSavedItemToCartLocal,
    moveSavedItemsToCart: moveSavedItemsToCartLocal,
    removeItem,
    removeItems,
    removeSavedItem: removeSavedItemLocal,
    saveForLater: saveForLaterLocal,
  } = useCartItemMutations({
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
  });

  useEffect(() => {
    if (!hasAccountSaveForLaterStore) return;
    let disposed = false;
    let activeAbort: AbortController | null = null;
    const hydrateAccountSavedItems = async () => {
      activeAbort?.abort();
      if (!hasAuthenticatedCartSession()) {
        if (!disposed) {
          setSavedItems(readActiveSavedItemsSnapshot());
        }
        return;
      }
      const abortController = createApiAbortController();
      activeAbort = abortController;
      const hadGuestSaved = getSavedForLaterItemsSnapshot().length > 0;
      try {
        const syncedItems = hadGuestSaved
          ? await syncGuestSavedItemsToAccount({ signal: abortController.signal })
          : await loadSavedForLaterItems({ signal: abortController.signal });
        if (disposed || abortController.signal.aborted || !mountedRef.current) return;
        setSavedItems(Array.isArray(syncedItems) ? syncedItems : []);
        if (hadGuestSaved) {
          announceAccessibleMessage(t('pages.cart.savedSynced'), 'success');
        }
      } catch (error: unknown) {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('Cart.hydrateSavedForLater', error);
      } finally {
        if (activeAbort === abortController) activeAbort = null;
      }
    };
    const handleSavedItemsUpdated = () => {
      if (!disposed && mountedRef.current && hasAuthenticatedCartSession()) {
        setSavedItems(readActiveSavedItemsSnapshot());
      }
    };
    const handleAuthChanged = () => {
      void hydrateAccountSavedItems();
    };
    void hydrateAccountSavedItems();
    window.addEventListener(SAVE_FOR_LATER_UPDATED_EVENT, handleSavedItemsUpdated);
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthChanged);
    return () => {
      disposed = true;
      activeAbort?.abort();
      activeAbort = null;
      window.removeEventListener(SAVE_FOR_LATER_UPDATED_EVENT, handleSavedItemsUpdated);
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthChanged);
    };
  }, [hasAccountSaveForLaterStore, mountedRef, readActiveSavedItemsSnapshot, t]);

  useEffect(() => {
    if (typeof document === 'undefined' || loading) return;
    const rawHash = location.hash || window.location.hash || '';
    const hash = String(rawHash).replace(/^#/, '').toLowerCase();
    if (!hash) {
      lastScrolledHashRef.current = null;
      return;
    }
    const targetId = hash === 'saved-for-later'
      ? 'saved-for-later'
      : hash === 'cart-add-on-assistant'
        ? 'cart-add-on-assistant'
        : '';
    if (!targetId) return;
    const scrollKey = `${location.key || ''}:${targetId}`;
    if (lastScrolledHashRef.current === scrollKey) return;
    const frameId = window.requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      if (!target) return;
      lastScrolledHashRef.current = scrollKey;
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [loading, location.hash, location.key, savedItems.length]);

  const saveForLater = useCallback(async (item: CartItem) => {
    if (!hasAuthenticatedCartSession() || !hasAccountSaveForLaterStore) {
      await saveForLaterLocal(item);
      return;
    }
    if (hasStaleCartData || removingItemIds.includes(item.id)) return;
    const mutationRequestId = invalidateCartSnapshotRequests();
    cancelPendingQuantitySync([item.id]);
    setRemovingItemIds((ids) => Array.from(new Set([...ids, item.id])));
    const existingSavedItems = readActiveSavedItemsSnapshot();
    const existingSavedIds = new Set(existingSavedItems.map((entry) => entry.id));
    const normalizedItemSpecs = item.selectedSpecs ? String(item.selectedSpecs).trim().slice(0, 600) : '';
    const hadPreExistingSavedMatch = existingSavedItems.some(
      (entry) => entry.productId === item.productId && (entry.selectedSpecs || '') === normalizedItemSpecs,
    );
    const requestedQuantity = Math.max(1, Math.min(Math.floor(Number(item.quantity) || 1), 99));
    let savedItem: SavedForLaterItem | null = null;
    let shouldRollbackSavedItem = false;
    try {
      savedItem = await saveItemForLaterAccountAware(item);
      if (!mountedRef.current) return;
      if (!savedItem) {
        announceAccessibleMessage(t('messages.operationFailed'), 'error');
        return;
      }
      shouldRollbackSavedItem = !existingSavedIds.has(savedItem.id)
        && !hadPreExistingSavedMatch
        && savedItem.quantity <= requestedQuantity;
      await cartApi.removeItem(item.id);
      if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
      const nextItems = cartItemsRef.current.filter((cartItem) => cartItem.id !== item.id);
      cartItemsRef.current = nextItems;
      setCartItems(nextItems);
      setSelectedIds((ids) => ids.filter((id) => id !== item.id));
      setSavedItems(readActiveSavedItemsSnapshot());
      resetCheckoutStateAfterCartMutation();
      announceAccessibleMessage(t('pages.cart.savedForLater'), 'success');
      dispatchDomEvent('shop:cart-updated', { items: nextItems });
    } catch (error: unknown) {
      if (savedItem && shouldRollbackSavedItem) {
        try {
          await removeSavedItemAccountAware(savedItem.id);
        } catch (rollbackError) {
          reportNonBlockingError('Cart.rollbackSavedForLater', rollbackError);
        }
      }
      if (!mountedRef.current) return;
      setSavedItems(readActiveSavedItemsSnapshot());
      announceAccessibleMessage(getApiErrorMessage(error, t('messages.operationFailed'), language), 'error');
    } finally {
      if (mountedRef.current) {
        setRemovingItemIds((ids) => ids.filter((id) => id !== item.id));
      }
    }
  }, [
    cancelPendingQuantitySync,
    hasAccountSaveForLaterStore,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    readActiveSavedItemsSnapshot,
    removingItemIds,
    resetCheckoutStateAfterCartMutation,
    saveForLaterLocal,
    t,
  ]);

  const removeSavedItem = useCallback(async (itemId: number) => {
    if (!hasAuthenticatedCartSession() || !hasAccountSaveForLaterStore) {
      removeSavedItemLocal(itemId);
      return;
    }
    try {
      const remaining = await removeSavedItemAccountAware(itemId);
      if (!mountedRef.current) return;
      setSavedItems(Array.isArray(remaining) ? remaining : readActiveSavedItemsSnapshot());
      announceAccessibleMessage(t('messages.deleteSuccess'), 'success');
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(error, t('messages.deleteFailed'), language), 'error');
    }
  }, [hasAccountSaveForLaterStore, language, mountedRef, readActiveSavedItemsSnapshot, removeSavedItemLocal, t]);

  const moveSavedItemToCart = useCallback(async (item: SavedForLaterItem) => {
    if (!hasAuthenticatedCartSession() || !hasAccountSaveForLaterStore) {
      await moveSavedItemToCartLocal(item);
      return;
    }
    if (hasStaleCartData || restoringSaved || restoringSavedItemIds.includes(item.id)) return;
    const cartSnapshotRequestId = invalidateCartSnapshotRequests();
    setRestoringSavedItemIds((ids) => Array.from(new Set([...ids, item.id])));
    try {
      const result = await moveSavedItemToCartAccountAware(item.id);
      if (!mountedRef.current) return;
      setSavedItems(Array.isArray(result.items) ? result.items : readActiveSavedItemsSnapshot());
      let nextItems = Array.isArray(result.cartItems) ? result.cartItems : null;
      if (!nextItems) {
        const response = await cartApi.getItems(0);
        if (!mountedRef.current) return;
        nextItems = Array.isArray(response.data) ? response.data : [];
      }
      if (!isCurrentCartSnapshotRequest(cartSnapshotRequestId)) return;
      cartItemsRef.current = nextItems;
      setCartItems(nextItems);
      clearRecentProductsCache();
      setSelectedIds(nextItems.filter(canCheckout).map((cartItem) => cartItem.id));
      announceAccessibleMessage(t('pages.cart.savedMovedToCart'), 'success');
      dispatchDomEvent('shop:cart-updated', { items: nextItems });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    } finally {
      if (mountedRef.current) {
        setRestoringSavedItemIds((ids) => ids.filter((id) => id !== item.id));
      }
    }
  }, [
    hasAccountSaveForLaterStore,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    moveSavedItemToCartLocal,
    readActiveSavedItemsSnapshot,
    restoringSaved,
    restoringSavedItemIds,
    t,
  ]);

  const moveSavedItemsToCart = useCallback(async (items: SavedForLaterItem[]) => {
    if (!hasAuthenticatedCartSession() || !hasAccountSaveForLaterStore) {
      await moveSavedItemsToCartLocal(items);
      return;
    }
    if (hasStaleCartData || items.length === 0) return;
    const isRestoringAllSaved = items.length === savedItems.length
      && items.every((item, index) => item.id === savedItems[index]?.id);
    const targetItems = items.slice(0, conversionConfig.saveForLater.maxBulkRestoreItems);
    const cartSnapshotRequestId = invalidateCartSnapshotRequests();
    setRestoringSaved(true);
    try {
      if (
        isRestoringAllSaved
        && typeof moveAllSavedItemsToCartAccountAware === 'function'
        && typeof cartApi.moveAllSavedToCart === 'function'
      ) {
        const result = await moveAllSavedItemsToCartAccountAware();
        if (!mountedRef.current || !isCurrentCartSnapshotRequest(cartSnapshotRequestId)) return;
        setSavedItems(Array.isArray(result.items) ? result.items : readActiveSavedItemsSnapshot());
        let nextItems = Array.isArray(result.cartItems) ? result.cartItems : null;
        if (!nextItems) {
          const response = await cartApi.getItems(0);
          if (!mountedRef.current) return;
          nextItems = Array.isArray(response.data) ? response.data : [];
        }
        if (!isCurrentCartSnapshotRequest(cartSnapshotRequestId)) return;
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
        clearRecentProductsCache();
        setSelectedIds(nextItems.filter(canCheckout).map((cartItem) => cartItem.id));
        if (result.skippedCount === 0 && result.movedCount > 0) {
          announceAccessibleMessage(t('pages.cart.movedSavedBatch', { count: result.movedCount }), 'success');
        } else {
          announceAccessibleMessage(
            t('pages.cart.movedSavedBatchPartial', {
              count: result.movedCount,
              failed: result.skippedCount,
            }),
            'warning',
          );
        }
        dispatchDomEvent('shop:cart-updated', { items: nextItems });
        return;
      }
      // Run authenticated bulk moves sequentially so server responses arrive in
      // commit order and never overwrite cached saved/cart snapshots out of order.
      const results = await allSettledWithConcurrency(
        targetItems,
        (item) => moveSavedItemToCartAccountAware(item.id),
        1,
      );
      if (!mountedRef.current || !isCurrentCartSnapshotRequest(cartSnapshotRequestId)) return;
      const fulfilledResults: Array<{ moved: boolean; items: SavedForLaterItem[]; cartItems?: CartItem[] }> = [];
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        const value = result.value as { moved?: boolean; items?: SavedForLaterItem[]; cartItems?: CartItem[] } | null | undefined;
        if (value && value.moved) {
          fulfilledResults.push({
            moved: true,
            items: Array.isArray(value.items) ? value.items : [],
            cartItems: Array.isArray(value.cartItems) ? value.cartItems : undefined,
          });
        }
      }
      const failedResult = results.find((result) => result.status === 'rejected') as PromiseRejectedResult | undefined;
      if (fulfilledResults.length === 0) {
        announceAccessibleMessage(getApiErrorMessage(failedResult?.reason, t('messages.operationFailed'), language), 'error');
        return;
      }
      const lastFulfilled = fulfilledResults[fulfilledResults.length - 1];
      let nextItems = Array.isArray(lastFulfilled?.cartItems) ? lastFulfilled.cartItems : null;
      if (!nextItems) {
        const response = await cartApi.getItems(0);
        if (!mountedRef.current) return;
        nextItems = Array.isArray(response.data) ? response.data : [];
      }
      if (!isCurrentCartSnapshotRequest(cartSnapshotRequestId)) return;
      cartItemsRef.current = nextItems;
      setCartItems(nextItems);
      clearRecentProductsCache();
      setSelectedIds(nextItems.filter(canCheckout).map((cartItem) => cartItem.id));
      setSavedItems(readActiveSavedItemsSnapshot());
      if (fulfilledResults.length === targetItems.length) {
        announceAccessibleMessage(t('pages.cart.movedSavedBatch', { count: fulfilledResults.length }), 'success');
      } else {
        announceAccessibleMessage(
          t('pages.cart.movedSavedBatchPartial', {
            count: fulfilledResults.length,
            failed: targetItems.length - fulfilledResults.length,
          }),
          'warning',
        );
      }
      dispatchDomEvent('shop:cart-updated', { items: nextItems });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    } finally {
      if (mountedRef.current) setRestoringSaved(false);
    }
  }, [
    hasAccountSaveForLaterStore,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    moveSavedItemsToCartLocal,
    readActiveSavedItemsSnapshot,
    savedItems,
    t,
  ]);

  const [clearingSaved, setClearingSaved] = useState(false);

  const clearAllSavedItems = useCallback(async () => {
    if (clearingSaved || restoringSaved || savedItems.length === 0) return;
    if (!hasAuthenticatedCartSession() || !hasAccountSaveForLaterStore || typeof clearSavedItemsAccountAware !== 'function') {
      if (typeof clearSavedForLaterItems === 'function') {
        clearSavedForLaterItems();
      }
      setSavedItems([]);
      announceAccessibleMessage(t('pages.cart.savedCleared'), 'success');
      return;
    }
    setClearingSaved(true);
    try {
      const remaining = await clearSavedItemsAccountAware();
      if (!mountedRef.current) return;
      setSavedItems(Array.isArray(remaining) ? remaining : []);
      announceAccessibleMessage(t('pages.cart.savedCleared'), 'success');
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(error, t('messages.deleteFailed'), language), 'error');
    } finally {
      if (mountedRef.current) setClearingSaved(false);
    }
  }, [clearingSaved, hasAccountSaveForLaterStore, language, mountedRef, restoringSaved, savedItems.length, t]);

  const cartCheckoutMetrics = useMemo(() => deriveCartCheckoutMetrics(cartItems, selectedIds), [cartItems, selectedIds]);
  const {
    checkoutBlocked,
    purchasableItems,
    purchasableUnitCount,
    selectedItems,
    selectedPurchasableCount,
    selectedTotal,
    selectedUnitCount,
    unavailableItems,
  } = cartCheckoutMetrics;
  const savedReminderItems = useMemo(
    () => {
      const result = [] as typeof savedItems;
      for (const item of savedItems) {
        if (getSavedAgeDays(item.savedAt) >= conversionConfig.saveForLater.reminderAfterDays) result.push(item);
      }
      return result;
    },
    [savedItems],
  );
  const showRecentlyViewedRecovery = recentProducts.length > 0 && (cartItems.length === 0 || purchasableItems.length === 0);

  const freeShippingThreshold = market.freeShippingThreshold;
  const {
    freeShippingRemaining,
    freeShippingUnlocked,
    benefitTarget,
    giftUnlocked,
    freeShippingPercent,
  } = useMemo(() => {
    const nextShippingSummary = deriveCartShippingSummary(selectedItems, freeShippingThreshold, selectedTotal);
    const freeShippingUnlocked = nextShippingSummary.freeShippingUnlocked;
    return {
      shippingSummary: nextShippingSummary,
      freeShippingRemaining: nextShippingSummary.remainingAmount,
      freeShippingUnlocked,
      benefitTarget: getNearestCartBenefitTarget(
        selectedTotal,
        freeShippingUnlocked ? 0 : freeShippingThreshold,
        currency,
      ),
      giftUnlocked: isGiftUnlocked(selectedTotal, currency),
      freeShippingPercent: nextShippingSummary.progressPercent,
    };
  }, [currency, freeShippingThreshold, selectedItems, selectedTotal]);
  const allSelected = purchasableItems.length > 0 && selectedPurchasableCount === purchasableItems.length;
  const savingsBreakdown = useMemo(
    () => deriveCartSavingsBreakdown(selectedItems, selectedTotal, freeShippingUnlocked, market.defaultShippingFee),
    [freeShippingUnlocked, market.defaultShippingFee, selectedItems, selectedTotal],
  );
  const savedItemsTotal = useMemo(
    () => {
      let total = 0;
      for (const item of savedItems) total += getLineTotal(item);
      return roundCartMoney(total);
    },
    [savedItems],
  );
  const toggleAll = (checked: boolean) => {
    if (hasStaleCartData) return;
    setSelectedIds(checked ? purchasableItems.map((item) => item.id) : []);
  };

  const toggleOne = (itemId: number, checked: boolean) => {
    if (hasStaleCartData) return;
    setSelectedIds((ids) => (checked ? Array.from(new Set([...ids, itemId])) : ids.filter((id) => id !== itemId)));
  };

  const { goCheckout } = useCartCheckoutSubmit({
    canCheckout,
    checkoutSubmittingRef,
    flushPendingQuantityUpdates,
    hasStaleCartData,
    mountedRef,
    navigate,
    selectedItems,
    setCheckoutSubmitting,
    t,
  });

  const removeSelectedItems = () => {
    if (hasStaleCartData) return;
    removeItems(selectedIds, t('pages.cart.removedSelected', { count: selectedIds.length }));
  };

  const saveSelectedForLater = useCallback(async () => {
    if (hasStaleCartData) return;
    const targetItems = cartItemsRef.current.filter(
      (item) => selectedIds.includes(item.id) && !removingItemIds.includes(item.id),
    );
    if (targetItems.length === 0) return;

    const targetIds = targetItems.map((item) => item.id);
    const mutationRequestId = invalidateCartSnapshotRequests();
    cancelPendingQuantitySync(targetIds);
    setRemovingItemIds((ids) => Array.from(new Set([...ids, ...targetIds])));

    const useAccountStore = hasAuthenticatedCartSession() && hasAccountSaveForLaterStore;
    const savedIds: number[] = [];

    try {
      if (!useAccountStore) {
        const previousSaved = readActiveSavedItemsSnapshot();
        try {
          for (const item of targetItems) {
            const saved = saveCartItemForLater(item);
            if (saved) savedIds.push(item.id);
          }
          if (savedIds.length === 0) {
            announceAccessibleMessage(t('messages.operationFailed'), 'error');
            return;
          }
          const nextItems = removeGuestCartItems(savedIds);
          if (!nextItems) throw new Error(t('messages.guestCartSaveFailed'));
          if (!mountedRef.current) return;
          cartItemsRef.current = nextItems;
          setCartItems(nextItems);
          setSelectedIds((ids) => ids.filter((id) => !savedIds.includes(id)));
          setSavedItems(readActiveSavedItemsSnapshot());
          resetCheckoutStateAfterCartMutation();
          announceAccessibleMessage(t('pages.cart.savedSelectedBatch', { count: savedIds.length }), 'success');
          dispatchDomEvent('shop:cart-updated', { items: nextItems });
        } catch (err: unknown) {
          replaceSavedForLaterItems(previousSaved);
          if (!mountedRef.current) return;
          setSavedItems(previousSaved);
          announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
        }
        return;
      }

      for (const item of targetItems) {
        const existingSavedItems = readActiveSavedItemsSnapshot();
        const existingSavedIds = new Set(existingSavedItems.map((entry) => entry.id));
        const normalizedSpecs = item.selectedSpecs ? String(item.selectedSpecs).trim().slice(0, 600) : '';
        const hadPreExistingMatch = existingSavedItems.some(
          (entry) => entry.productId === item.productId && (entry.selectedSpecs || '') === normalizedSpecs,
        );
        const requestedQty = Math.max(1, Math.min(Math.floor(Number(item.quantity) || 1), 99));
        let createdSaved: SavedForLaterItem | null = null;
        let shouldRollback = false;
        try {
          createdSaved = await saveItemForLaterAccountAware(item);
          if (!createdSaved) continue;
          shouldRollback = !existingSavedIds.has(createdSaved.id)
            && !hadPreExistingMatch
            && createdSaved.quantity <= requestedQty;
          await cartApi.removeItem(item.id);
          savedIds.push(item.id);
        } catch (err: unknown) {
          if (createdSaved && shouldRollback) {
            try {
              await removeSavedItemAccountAware(createdSaved.id);
            } catch (rollbackError) {
              reportNonBlockingError('Cart.rollbackSaveSelectedForLater', rollbackError);
            }
          }
          if (savedIds.length === 0 && mountedRef.current) {
            announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
          }
        }
      }

      if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
      if (savedIds.length > 0) {
        const savedIdSet = new Set(savedIds);
        const nextItems = cartItemsRef.current.filter((item) => !savedIdSet.has(item.id));
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
        setSelectedIds((ids) => ids.filter((id) => !savedIdSet.has(id)));
        setSavedItems(readActiveSavedItemsSnapshot());
        resetCheckoutStateAfterCartMutation();
        announceAccessibleMessage(t('pages.cart.savedSelectedBatch', { count: savedIds.length }), 'success');
        dispatchDomEvent('shop:cart-updated', { items: nextItems });
      }
    } finally {
      if (mountedRef.current) {
        const targetIdSet = new Set(targetIds);
        setRemovingItemIds((ids) => ids.filter((id) => !targetIdSet.has(id)));
      }
    }
  }, [
    cancelPendingQuantitySync,
    hasAccountSaveForLaterStore,
    hasStaleCartData,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    readActiveSavedItemsSnapshot,
    removingItemIds,
    resetCheckoutStateAfterCartMutation,
    selectedIds,
    t,
  ]);

  const clearUnavailableItems = () => {
    if (hasStaleCartData || unavailableItems.length === 0) return;
    if (hasAuthenticatedCartSession() && typeof cartApi?.clearUnavailable === 'function') {
      const targetIds = new Set(unavailableItems.map((item) => item.id));
      const fallbackCount = unavailableItems.length;
      const mutationRequestId = invalidateCartSnapshotRequests();
      setRemovingItemIds((ids) => Array.from(new Set([...ids, ...Array.from(targetIds)])));
      void cartApi.clearUnavailable()
        .then((response) => {
          if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
          const removedProductIds = new Set(response?.data?.removedProductIds || []);
          const nextItems = cartItemsRef.current.filter(
            (item) => !targetIds.has(item.id) && !removedProductIds.has(item.productId),
          );
          cartItemsRef.current = nextItems;
          setCartItems(nextItems);
          setSelectedIds((ids) => ids.filter((id) => !targetIds.has(id)));
          resetCheckoutStateAfterCartMutation();
          const removedCount = Number(response?.data?.removedCount ?? fallbackCount);
          announceAccessibleMessage(t('pages.cart.clearedUnavailable', { count: removedCount }), 'success');
          dispatchDomEvent('shop:cart-updated', { items: nextItems });
        })
        .catch((err: unknown) => {
          if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
          announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
        })
        .finally(() => {
          if (!mountedRef.current) return;
          setRemovingItemIds((ids) => ids.filter((id) => !targetIds.has(id)));
        });
      return;
    }
    removeItems(unavailableItems.map((item) => item.id), t('pages.cart.clearedUnavailable', { count: unavailableItems.length }));
  };

  const refreshCartItems = useCallback(() => {
    setLoading(true);
    fetchCartItems();
  }, [fetchCartItems]);

  const renderCartAmountText = (label: string, amount: string) => {
    const parts = label.split(amount);
    if (parts.length <= 1) return label;
    return (
      <span className="cart-page__amountPhrase commerce-atomic">
        {parts.map((part, index) => (
          <React.Fragment key={`${part}-${index}`}>
            {part}
            {index < parts.length - 1 ? <span className="commerce-money">{amount}</span> : null}
          </React.Fragment>
        ))}
      </span>
    );
  };

  const cartShippingPresentation = buildCartShippingPresentation({
    t,
    freeShippingUnlocked,
    freeShippingRemaining,
    freeShippingPercent,
    freeShippingRemainingMoney: formatMoney(freeShippingRemaining),
    savedItemsCount: savedItems.length,
    savedItemsTotalMoney: formatMoney(savedItemsTotal),
  });
  const freeShippingStatusTitle = cartShippingPresentation.freeShippingStatusHighlightAmount
    ? renderCartAmountText(
      cartShippingPresentation.freeShippingStatusTitle,
      cartShippingPresentation.freeShippingStatusHighlightAmount,
    )
    : cartShippingPresentation.freeShippingStatusTitle;
  const freeShippingGapTitle = cartShippingPresentation.freeShippingGapHighlightAmount
    ? renderCartAmountText(
      cartShippingPresentation.freeShippingGapTitle,
      cartShippingPresentation.freeShippingGapHighlightAmount,
    )
    : cartShippingPresentation.freeShippingGapTitle;
  const freeShippingProgressText = cartShippingPresentation.freeShippingProgressText;
  const savedValueText = cartShippingPresentation.savedValueHighlightAmount
    ? renderCartAmountText(
      cartShippingPresentation.savedValueText,
      cartShippingPresentation.savedValueHighlightAmount,
    )
    : cartShippingPresentation.savedValueText;

  const cartNextActionDescriptor = resolveCartNextActionDescriptor({
    t,
    hasStaleCartData,
    unavailableItemsCount: unavailableItems.length,
    selectedItemsCount: selectedItems.length,
    purchasableItemsCount: purchasableItems.length,
    purchasableUnitCount,
    selectedCanCheckout: selectedItems.some(canCheckout),
    selectedTotalText: formatMoney(selectedTotal),
    benefitTargetReason: benefitTarget?.reason,
    benefitTargetRemainingText: benefitTarget ? formatMoney(benefitTarget.remainingAmount) : null,
    savedReminderItemsCount: savedReminderItems.length,
  });
  const cartNextAction = {
    key: cartNextActionDescriptor.key,
    tone: cartNextActionDescriptor.tone,
    title: cartNextActionDescriptor.title,
    text: cartNextActionDescriptor.highlightAmount
      ? renderCartAmountText(cartNextActionDescriptor.text, cartNextActionDescriptor.highlightAmount)
      : cartNextActionDescriptor.text,
    label: cartNextActionDescriptor.label,
    action: () => {
      if (cartNextActionDescriptor.intent === 'refresh') {
        refreshCartItems();
        return;
      }
      if (cartNextActionDescriptor.intent === 'clear-unavailable') {
        clearUnavailableItems();
        return;
      }
      if (cartNextActionDescriptor.intent === 'select-ready') {
        toggleAll(true);
        return;
      }
      if (cartNextActionDescriptor.intent === 'find-addon') {
        document.getElementById('cart-add-on-assistant')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (cartNextActionDescriptor.intent === 'restore-saved') {
        moveSavedItemsToCart(savedReminderItems);
        return;
      }
      goCheckout();
    },
  };
  const cartHeroHighlights = buildCartHeroHighlightDescriptors({
    t,
    selectedTotalText: formatMoney(selectedTotal),
    freeShippingStatusTitle: typeof freeShippingStatusTitle === 'string' ? freeShippingStatusTitle : freeShippingProgressText,
    freeShippingProgressText,
    savedValueText: typeof savedValueText === 'string' ? savedValueText : t('pages.cart.saveForLaterTitle'),
  }).map((item) => (
    item.key === 'shipping'
      ? { ...item, title: freeShippingStatusTitle }
      : item.key === 'saved'
        ? { ...item, text: savedValueText }
        : item
  ));
  const cartSummaryCards = buildCartSummaryCardDescriptors({
    t,
    selectedUnitCount,
    selectedTotalText: formatMoney(selectedTotal),
    freeShippingGapTitle: typeof freeShippingGapTitle === 'string' ? freeShippingGapTitle : freeShippingProgressText,
    freeShippingProgressText,
    savedItemsCount: savedItems.length,
  }).map((item) => (
    item.key === 'shipping'
      ? { ...item, title: freeShippingGapTitle }
      : item
  ));
  const {
    retryCartLoadActionLabel,
    emptyBrowseActionLabel,
    emptyCouponsActionLabel,
    emptyPetFinderActionLabel,
    emptyHistoryActionLabel,
    cartNextActionLabel,
    cartTopNextActionLabel,
    browseAllProductsActionLabel,
    recentRecoveryBrowseActionLabel,
    deleteSelectedActionLabel,
    clearUnavailableActionLabel,
    selectReadyActionLabel,
    checkoutActionLabel,
    moveAllSavedActionLabel,
    restoreSavedReminderActionLabel,
    paymentCancelledResumeLabel,
    paymentCancelledTrackLabel,
    paymentCancelledCheckoutLabel,
  } = buildCartActionLabels({
    t,
    cartNextActionTitle: cartNextAction.title,
    cartNextActionPrimaryLabel: cartNextAction.label,
    selectedIdsCount: selectedIds.length,
    unavailableItemsCount: unavailableItems.length,
    purchasableItemsCount: purchasableItems.length,
    selectedUnitCount,
    selectedTotalText: formatMoney(selectedTotal),
    savedItemsCount: savedItems.length,
    savedReminderItemsCount: savedReminderItems.length,
    paymentReturnOrderNo,
  });

  const {
    addRecentProduct,
    addSuggestedProduct,
  } = useCartRecoveryAdds({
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
  });

  useEffect(() => () => {
    promoQuoteAbortRef.current?.abort();
    promoQuoteAbortRef.current = null;
    promoRequoteAbortRef.current?.abort();
    promoRequoteAbortRef.current = null;
    optionSwitcherAbortRef.current?.abort();
    optionSwitcherAbortRef.current = null;
  }, []);

  const selectedIdsKey = useMemo(
    () => selectedItems.map((item) => item.id).join(','),
    [selectedItems],
  );
  const selectedCartSignature = useMemo(
    () => buildCartSelectionPromoSignature(selectedItems, selectedTotal, freeShippingUnlocked),
    [freeShippingUnlocked, selectedItems, selectedTotal],
  );

  useEffect(() => {
    if (selectedItems.length === 0 || hasStaleCartData) {
      if (selectedItems.length === 0) {
        setWalletCoupons([]);
        walletCouponsRef.current = [];
        appliedPromoSignatureRef.current = '';
        setAppliedPromoPreview(null);
      }
      return;
    }
    if (!hasAuthenticatedCartSession() || typeof couponApi?.quote !== 'function') {
      setWalletCoupons([]);
      walletCouponsRef.current = [];
      return;
    }
    const controller = createApiAbortController();
    let disposed = false;
    const itemIds = selectedIdsKey.split(',').map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
    const loadWalletCoupons = async () => {
      try {
        const response = await couponApi.quote(
          { cartItemIds: itemIds, autoSelectCoupon: false },
          { signal: controller.signal },
        );
        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        const available = Array.isArray(response?.data?.availableCoupons) ? response.data.availableCoupons : [];
        walletCouponsRef.current = available;
        setWalletCoupons(available);
      } catch (error: unknown) {
        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        reportNonBlockingError('Cart.loadWalletCoupons', error);
      }
    };
    void loadWalletCoupons();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [hasStaleCartData, mountedRef, selectedCartSignature, selectedIdsKey, selectedItems.length]);

  useEffect(() => {
    if (!appliedPromoPreview || hasStaleCartData || selectedItems.length === 0) return;
    if (appliedPromoSignatureRef.current === selectedCartSignature) return;
    const activeCode = appliedPromoPreview.code.trim().toUpperCase();
    if (!activeCode) return;

    promoRequoteAbortRef.current?.abort();
    const controller = createApiAbortController();
    promoRequoteAbortRef.current = controller;
    let disposed = false;

    const requoteActivePromo = async () => {
      try {
        const authenticated = hasAuthenticatedCartSession();
        let resolvedCode = activeCode;
        let resolvedDiscount = 0;
        let valid = false;
        let reason = '';

        if (authenticated && typeof couponApi?.quote === 'function') {
          const itemIds = selectedItems.map((item) => item.id);
          const listRes = await couponApi.quote(
            { cartItemIds: itemIds, autoSelectCoupon: false },
            { signal: controller.signal },
          );
          if (disposed || !mountedRef.current || controller.signal.aborted) return;
          const availableCoupons = Array.isArray(listRes?.data?.availableCoupons) ? listRes.data.availableCoupons : [];
          walletCouponsRef.current = availableCoupons;
          setWalletCoupons(availableCoupons);
          const matchedWallet = availableCoupons.find(
            (coupon) => String(coupon.code || '').trim().toUpperCase() === activeCode,
          );
          if (matchedWallet) {
            const quoteRes = await couponApi.quote(
              { cartItemIds: itemIds, userCouponId: matchedWallet.id },
              { signal: controller.signal },
            );
            if (disposed || !mountedRef.current || controller.signal.aborted) return;
            resolvedDiscount = Math.min(selectedTotal, Math.max(0, roundCartMoney(Number(quoteRes?.data?.discountAmount) || 0)));
            valid = resolvedDiscount > 0;
          }
        }

        if (!valid && typeof couponApi?.quoteGuestPromoCode === 'function') {
          const quoteRes = await couponApi.quoteGuestPromoCode(
            {
              code: activeCode,
              subtotal: selectedTotal,
              shippingFee: freeShippingUnlocked ? 0 : market.defaultShippingFee,
              items: selectedItems.map((item) => ({
                productId: item.productId,
                quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
                ...(item.selectedSpecs ? { selectedSpecs: item.selectedSpecs } : {}),
              })),
            },
            { signal: controller.signal },
          );
          if (disposed || !mountedRef.current || controller.signal.aborted) return;
          const quote = quoteRes?.data;
          if (quote?.valid) {
            resolvedCode = String(quote.code || activeCode).trim().toUpperCase();
            resolvedDiscount = Math.min(selectedTotal, Math.max(0, roundCartMoney(Number(quote.discountAmount) || 0)));
            valid = resolvedDiscount > 0;
          } else {
            reason = resolveLocalizedPromoReason(quote, t);
          }
        }

        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        if (valid) {
          const nextPreview = { code: resolvedCode, discountAmount: resolvedDiscount };
          appliedPromoSignatureRef.current = selectedCartSignature;
          appliedPromoPreviewRef.current = nextPreview;
          setAppliedPromoPreview(nextPreview);
          setPromoErrorMessage(null);
        } else {
          appliedPromoSignatureRef.current = '';
          appliedPromoPreviewRef.current = null;
          setAppliedPromoPreview(null);
          removeSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY);
          dispatchDomEvent(PENDING_PROMO_SYNC_EVENT, { code: '' });
          setPromoErrorMessage(reason || t('pages.checkout.promoCodeGuestInvalid'));
        }
      } catch (error: unknown) {
        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        appliedPromoSignatureRef.current = '';
        appliedPromoPreviewRef.current = null;
        setAppliedPromoPreview(null);
        removeSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY);
        dispatchDomEvent(PENDING_PROMO_SYNC_EVENT, { code: '' });
        setPromoErrorMessage(getApiErrorMessage(error, t('pages.checkout.promoCodeGuestInvalid'), language));
      } finally {
        if (promoRequoteAbortRef.current === controller) promoRequoteAbortRef.current = null;
      }
    };

    void requoteActivePromo();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [appliedPromoPreview, freeShippingUnlocked, hasStaleCartData, language, market.defaultShippingFee, mountedRef, selectedCartSignature, selectedItems, selectedTotal, t]);

  useEffect(() => {
    const syncCartPromoFromStorage = () => {
      const storedCode = String(getSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY) || '').trim().toUpperCase().slice(0, 64);
      if (!storedCode) {
        if (appliedPromoPreviewRef.current) {
          promoQuoteAbortRef.current?.abort();
          promoQuoteAbortRef.current = null;
          promoRequoteAbortRef.current?.abort();
          promoRequoteAbortRef.current = null;
          appliedPromoSignatureRef.current = '';
          appliedPromoPreviewRef.current = null;
          setAppliedPromoPreview(null);
          setPromoCodeInput('');
          setPromoErrorMessage(null);
        }
        return;
      }
      if (appliedPromoPreviewRef.current?.code === storedCode) return;
      setPromoCodeInput(storedCode);
      setPromoErrorMessage(null);
      if (appliedPromoPreviewRef.current) {
        appliedPromoSignatureRef.current = '';
        appliedPromoPreviewRef.current = null;
        setAppliedPromoPreview(null);
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== PENDING_CHECKOUT_PROMO_KEY) return;
      syncCartPromoFromStorage();
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(PENDING_PROMO_SYNC_EVENT, syncCartPromoFromStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(PENDING_PROMO_SYNC_EVENT, syncCartPromoFromStorage);
    };
  }, []);

  const handlePromoCodeInputChange = useCallback((value: string) => {
    setPromoCodeInput(value);
    if (promoErrorMessage) setPromoErrorMessage(null);
  }, [promoErrorMessage]);

  const handleRemovePromoCode = useCallback(() => {
    promoQuoteAbortRef.current?.abort();
    promoQuoteAbortRef.current = null;
    promoRequoteAbortRef.current?.abort();
    promoRequoteAbortRef.current = null;
    appliedPromoSignatureRef.current = '';
    appliedPromoPreviewRef.current = null;
    setAppliedPromoPreview(null);
    setPromoCodeInput('');
    setPromoErrorMessage(null);
    removeSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY);
    dispatchDomEvent(PENDING_PROMO_SYNC_EVENT, { code: '' });
  }, []);

  const handleApplyPromoCode = useCallback(async (codeOverride?: string) => {
    if (promoApplyingRef.current || hasStaleCartData || selectedItems.length === 0) return;
    const rawCode = typeof codeOverride === 'string' ? codeOverride : promoCodeInput;
    const trimmed = rawCode.trim().toUpperCase().slice(0, 64);
    if (!trimmed) return;
    if (typeof codeOverride === 'string') {
      setPromoCodeInput(trimmed);
    }
    promoQuoteAbortRef.current?.abort();
    promoRequoteAbortRef.current?.abort();
    promoRequoteAbortRef.current = null;
    const controller = createApiAbortController();
    promoQuoteAbortRef.current = controller;
    promoApplyingRef.current = true;
    setPromoApplying(true);
    setPromoErrorMessage(null);
    try {
      const authenticated = hasAuthenticatedCartSession();
      let resolvedCode = trimmed;
      let resolvedDiscount = 0;
      let valid = false;
      let reason = '';

      if (authenticated && typeof couponApi?.quote === 'function') {
        let availableCoupons = walletCouponsRef.current;
        if (availableCoupons.length === 0) {
          const listRes = await couponApi.quote(
            { cartItemIds: selectedItems.map((item) => item.id), autoSelectCoupon: false },
            { signal: controller.signal },
          );
          if (!mountedRef.current || controller.signal.aborted) return;
          availableCoupons = Array.isArray(listRes?.data?.availableCoupons) ? listRes.data.availableCoupons : [];
          walletCouponsRef.current = availableCoupons;
          setWalletCoupons(availableCoupons);
        }
        const matchedWallet = availableCoupons.find(
          (coupon) => String(coupon.code || '').trim().toUpperCase() === trimmed,
        );
        if (matchedWallet) {
          const quoteRes = await couponApi.quote(
            { cartItemIds: selectedItems.map((item) => item.id), userCouponId: matchedWallet.id },
            { signal: controller.signal },
          );
          if (!mountedRef.current || controller.signal.aborted) return;
          resolvedDiscount = Math.min(selectedTotal, Math.max(0, roundCartMoney(Number(quoteRes?.data?.discountAmount) || 0)));
          valid = resolvedDiscount > 0;
        }
      }

      if (!valid && typeof couponApi?.quoteGuestPromoCode === 'function') {
        const quoteRes = await couponApi.quoteGuestPromoCode(
          {
            code: trimmed,
            subtotal: selectedTotal,
            shippingFee: freeShippingUnlocked ? 0 : market.defaultShippingFee,
            items: selectedItems.map((item) => ({
              productId: item.productId,
              quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
              ...(item.selectedSpecs ? { selectedSpecs: item.selectedSpecs } : {}),
            })),
          },
          { signal: controller.signal },
        );
        if (!mountedRef.current || controller.signal.aborted) return;
        const quote = quoteRes?.data;
        if (quote?.valid) {
          resolvedCode = String(quote.code || trimmed).trim().toUpperCase();
          resolvedDiscount = Math.min(selectedTotal, Math.max(0, roundCartMoney(Number(quote.discountAmount) || 0)));
          valid = true;
        } else {
          reason = resolveLocalizedPromoReason(quote, t);
        }
      }

      if (!mountedRef.current || controller.signal.aborted) return;
      if (valid) {
        const nextPreview = { code: resolvedCode, discountAmount: resolvedDiscount };
        appliedPromoSignatureRef.current = selectedCartSignature;
        appliedPromoPreviewRef.current = nextPreview;
        setAppliedPromoPreview(nextPreview);
        setPromoCodeInput(resolvedCode);
        setPromoErrorMessage(null);
        setSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY, resolvedCode);
        dispatchDomEvent(PENDING_PROMO_SYNC_EVENT, { code: resolvedCode });
        announceAccessibleMessage(
          t('pages.cart.promoPreviewApplied', {
            code: resolvedCode,
            amount: formatMoney(resolvedDiscount),
          }),
          'success',
        );
      } else {
        appliedPromoSignatureRef.current = '';
        appliedPromoPreviewRef.current = null;
        setAppliedPromoPreview(null);
        removeSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY);
        dispatchDomEvent(PENDING_PROMO_SYNC_EVENT, { code: '' });
        const errorText = reason || t('pages.checkout.promoCodeGuestInvalid');
        setPromoErrorMessage(errorText);
        announceAccessibleMessage(errorText, 'error');
      }
    } catch (error: unknown) {
      if (!mountedRef.current || controller.signal.aborted) return;
      appliedPromoSignatureRef.current = '';
      appliedPromoPreviewRef.current = null;
      setAppliedPromoPreview(null);
      removeSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY);
      dispatchDomEvent(PENDING_PROMO_SYNC_EVENT, { code: '' });
      const errorText = getApiErrorMessage(error, t('pages.checkout.promoCodeGuestInvalid'), language);
      setPromoErrorMessage(errorText);
      announceAccessibleMessage(errorText, 'error');
    } finally {
      promoApplyingRef.current = false;
      if (promoQuoteAbortRef.current === controller) promoQuoteAbortRef.current = null;
      if (mountedRef.current) setPromoApplying(false);
    }
  }, [formatMoney, freeShippingUnlocked, hasStaleCartData, language, market.defaultShippingFee, mountedRef, promoCodeInput, selectedCartSignature, selectedItems, selectedTotal, t]);

  const closeOptionSwitcher = useCallback(() => {
    if (optionSwitcherSubmittingRef.current) return;
    optionSwitcherAbortRef.current?.abort();
    optionSwitcherAbortRef.current = null;
    setOptionSwitcherItem(null);
    setOptionSwitcherProduct(null);
    setOptionSwitcherLoading(false);
    setOptionSwitcherOptions({});
    setOptionSwitcherError(null);
  }, []);

  useNativeBackHandler(Boolean(optionSwitcherItem), () => {
    closeOptionSwitcher();
    return true;
  });

  const openOptionSwitcher = useCallback(async (item: CartItem) => {
    if (hasStaleCartData || optionSwitcherSubmittingRef.current) return;
    optionSwitcherAbortRef.current?.abort();
    const controller = createApiAbortController();
    optionSwitcherAbortRef.current = controller;

    const parsedSpecs = parseSelectedSpecs(item.selectedSpecs);
    const initialOptions: Record<string, string> = {};
    for (const key of Object.keys(parsedSpecs)) {
      if (!key.startsWith('_') && parsedSpecs[key]) {
        initialOptions[key] = parsedSpecs[key];
      }
    }
    setOptionSwitcherItem(item);
    setOptionSwitcherProduct(null);
    setOptionSwitcherOptions(initialOptions);
    setOptionSwitcherError(null);
    setOptionSwitcherLoading(true);
    try {
      const response = await productApi.getById(item.productId, { signal: controller.signal });
      if (!mountedRef.current || controller.signal.aborted) return;
      const localized = localizeProduct(response.data as Product, language);
      setOptionSwitcherProduct(localized);
      const groups = getProductOptionGroups(localized);
      const nextInitial: Record<string, string> = {};
      for (const group of groups) {
        if (initialOptions[group.name] && group.values.includes(initialOptions[group.name])) {
          nextInitial[group.name] = initialOptions[group.name];
        }
      }
      setOptionSwitcherOptions(nextInitial);
    } catch (error: unknown) {
      if (!mountedRef.current || controller.signal.aborted) return;
      setOptionSwitcherError(getApiErrorMessage(error, t('pages.cart.changeOptionFailed'), language));
    } finally {
      if (optionSwitcherAbortRef.current === controller) optionSwitcherAbortRef.current = null;
      if (mountedRef.current) setOptionSwitcherLoading(false);
    }
  }, [hasStaleCartData, language, mountedRef, t]);

  const optionSwitcherGroups = useMemo(
    () => (optionSwitcherProduct && typeof getProductOptionGroups === 'function'
      ? getProductOptionGroups(optionSwitcherProduct)
      : []),
    [optionSwitcherProduct],
  );
  const optionSwitcherVariants = useMemo(
    () => (optionSwitcherProduct && typeof getProductVariants === 'function'
      ? getProductVariants(optionSwitcherProduct)
      : []),
    [optionSwitcherProduct],
  );
  const optionSwitcherMatchedVariant = useMemo<ProductVariant | null>(() => {
    if (!optionSwitcherVariants.length) return null;
    return optionSwitcherVariants.find((variant) => {
      const variantOptions = variant.options || {};
      const keys = Object.keys(variantOptions);
      if (keys.length === 0) return false;
      return keys.every((key) => optionSwitcherOptions[key] === variantOptions[key]);
    }) || null;
  }, [optionSwitcherOptions, optionSwitcherVariants]);

  const optionPreview = previewCartOption(cartItems, optionSwitcherItem, optionSwitcherProduct, optionSwitcherGroups,
    optionSwitcherOptions, optionSwitcherVariants, optionSwitcherMatchedVariant);
  const handleSelectOptionSwitcherValue = useCallback((groupName: string, value: string) => {
    setOptionSwitcherError(null);
    setOptionSwitcherOptions((current) => selectInStockCartOption(
      optionSwitcherGroups,
      optionSwitcherVariants,
      current,
      groupName,
      value,
    ));
  }, [optionSwitcherGroups, optionSwitcherVariants]);

  const confirmOptionSwitch = useCallback(async () => {
    if (!optionSwitcherItem || !optionSwitcherProduct || optionSwitcherSubmittingRef.current) return;
    const missingGroup = optionSwitcherGroups.find((group) => !optionSwitcherOptions[group.name]);
    if (missingGroup) {
      setOptionSwitcherError(t('pages.productDetail.selectOption', { option: getLocalizedOptionLabel(missingGroup.name, language) }));
      return;
    }
    if (optionSwitcherVariants.length > 0 && !optionSwitcherMatchedVariant) {
      setOptionSwitcherError(t('pages.productDetail.variantUnavailable'));
      return;
    }
    const availableStock = optionSwitcherMatchedVariant?.stock ?? optionSwitcherProduct.stock;
    if (availableStock !== undefined && availableStock <= 0) {
      setOptionSwitcherError(t('pages.productDetail.insufficientStock'));
      return;
    }
    const targetQuantity = optionSwitcherItem.quantity;

    const nextSelectedSpecs = buildNextSelectedSpecsForOptionSwitch(
      optionSwitcherItem.selectedSpecs,
      optionSwitcherOptions,
      optionSwitcherMatchedVariant?.sku,
    );
    if (nextSelectedSpecs === (optionSwitcherItem.selectedSpecs || '')) {
      closeOptionSwitcher();
      return;
    }

    optionSwitcherSubmittingRef.current = true;
    setOptionSwitcherSubmitting(true);
    setOptionSwitcherError(null);
    const mutationRequestId = invalidateCartSnapshotRequests();
    cancelPendingQuantitySync([optionSwitcherItem.id]);

    const authenticated = hasAuthenticatedCartSession();
    const nextPrice = optionSwitcherMatchedVariant?.price ?? optionSwitcherProduct.effectivePrice ?? optionSwitcherProduct.price ?? optionSwitcherItem.price;
    const nextImage = optionSwitcherMatchedVariant?.imageUrl || optionSwitcherProduct.imageUrl || optionSwitcherItem.imageUrl;
    let shouldCloseModal = false;

    try {
      if (!authenticated) {
        const previousGuestItems = getGuestCartItems();
        try {
          const nextItems = buildGuestCartOptionSwappedItems({
            previousGuestItems,
            sourceItem: optionSwitcherItem,
            nextSelectedSpecs,
            targetQuantity,
            availableStock,
            nextPrice,
            nextImage,
          });
          if (!replaceGuestCartItems(nextItems)) {
            setOptionSwitcherError(t('messages.guestCartSaveFailed'));
            return;
          }
          if (!mountedRef.current) return;
          cartItemsRef.current = nextItems;
          setCartItems(nextItems);
          setSelectedIds(nextItems.filter(canCheckout).map((entry) => entry.id));
          resetCheckoutStateAfterCartMutation();
          announceAccessibleMessage(t('pages.cart.changeOptionUpdated'), 'success');
          shouldCloseModal = true;
        } catch (error: unknown) {
          if (!mountedRef.current) return;
          const message = getApiErrorMessage(error, t('pages.cart.changeOptionFailed'), language);
          setOptionSwitcherError(message);
          announceAccessibleMessage(message, 'error');
        }
        return;
      }

      try {
        const nextItems = await executeAuthenticatedOptionSwitch({
          api: cartApi,
          currentItems: cartItemsRef.current,
          sourceItem: optionSwitcherItem,
          nextSelectedSpecs,
          targetQuantity,
          availableStock,
        });
        if (!mountedRef.current || !isCurrentCartSnapshotRequest(mutationRequestId)) return;
        cartItemsRef.current = nextItems;
        setCartItems(nextItems);
        setSelectedIds(nextItems.filter(canCheckout).map((entry) => entry.id));
        resetCheckoutStateAfterCartMutation();
        dispatchDomEvent('shop:cart-updated', { items: nextItems });
        announceAccessibleMessage(t('pages.cart.changeOptionUpdated'), 'success');
        shouldCloseModal = true;
      } catch (error: unknown) {
        if (!mountedRef.current) return;
        const message = getApiErrorMessage(error, t('pages.cart.changeOptionFailed'), language);
        setOptionSwitcherError(message);
        announceAccessibleMessage(message, 'error');
      }
    } finally {
      optionSwitcherSubmittingRef.current = false;
      if (mountedRef.current) {
        setOptionSwitcherSubmitting(false);
        if (shouldCloseModal) {
          closeOptionSwitcher();
        }
      }
    }
  }, [
    cancelPendingQuantitySync,
    closeOptionSwitcher,
    invalidateCartSnapshotRequests,
    isCurrentCartSnapshotRequest,
    language,
    mountedRef,
    optionSwitcherGroups,
    optionSwitcherItem,
    optionSwitcherMatchedVariant,
    optionSwitcherOptions,
    optionSwitcherProduct,
    optionSwitcherVariants.length,
    resetCheckoutStateAfterCartMutation,
    t,
  ]);

  const paymentReturnBanner = paymentReturnIncomplete ? (
    <CartPaymentReturnBanner
      cartItemCount={cartItems.length}
      clearPaymentReturnParams={clearPaymentReturnParams}
      navigate={navigate}
      paymentCancelledCheckoutLabel={paymentCancelledCheckoutLabel}
      paymentCancelledResumeLabel={paymentCancelledResumeLabel}
      paymentCancelledTrackLabel={paymentCancelledTrackLabel}
      paymentReturnOrderNo={paymentReturnOrderNo}
      paymentReturnStatus={paymentReturnStatus}
      t={t}
    />
  ) : null;

  if (loading) {
    return <CartLoadingState language={language} t={t} />;
  }

  if (!loading && loadError && cartItems.length === 0) {
    return (
      <CartLoadErrorState
        language={language}
        loadErrorMessage={loadErrorMessage}
        navigate={navigate}
        onRetry={() => { setLoading(true); fetchCartItems(); }}
        paymentReturnBanner={paymentReturnBanner}
        retryCartLoadActionLabel={retryCartLoadActionLabel}
        t={t}
      />
    );
  }

  if (!loading && cartItems.length === 0 && savedItems.length === 0 && recentProducts.length === 0) {
    return (
      <CartFullEmptyState
        emptyBrowseActionLabel={emptyBrowseActionLabel}
        emptyCouponsActionLabel={emptyCouponsActionLabel}
        emptyHistoryActionLabel={emptyHistoryActionLabel}
        emptyPetFinderActionLabel={emptyPetFinderActionLabel}
        formatMoney={formatMoney}
        freeShippingThreshold={freeShippingThreshold}
        language={language}
        navigate={navigate}
        paymentReturnBanner={paymentReturnBanner}
        t={t}
      />
    );
  }

  const appliedPromoDiscount = appliedPromoPreview && appliedPromoPreview.discountAmount > 0
    ? Math.min(selectedTotal, roundCartMoney(appliedPromoPreview.discountAmount))
    : 0;
  const netSelectedTotal = roundCartMoney(Math.max(0, selectedTotal - appliedPromoDiscount));
  const mxnBillingDisclosure = isNonBaseCurrency(currency) && cartItems.length > 0
    ? t('pages.cart.mxnBillingDisclosure', {
      currency,
      amount: formatMarketMoney(netSelectedTotal, 'MXN'),
    })
    : null;

  return (
    <div className={`cart-page cart-page--${language}`}>
      <ShopBreadcrumb
        ariaLabel={t('pages.cart.title')}
        items={[
          { key: 'home', label: t('nav.ariaHome'), path: '/' },
          { key: 'products', label: t('pages.productList.title'), path: '/products' },
          { key: 'cart', label: t('pages.cart.title') },
        ]}
      />
      {paymentReturnBanner}
      <CartHeroOverview
        browseAllProductsActionLabel={browseAllProductsActionLabel}
        cartHeroHighlights={cartHeroHighlights}
        cartItemsCount={cartItems.length}
        cartNextAction={cartNextAction}
        cartNextActionLabel={cartNextActionLabel}
        cartSummaryCards={cartSummaryCards}
        cartTopNextActionLabel={cartTopNextActionLabel}
        emptyBrowseActionLabel={emptyBrowseActionLabel}
        emptyCouponsActionLabel={emptyCouponsActionLabel}
        emptyHistoryActionLabel={emptyHistoryActionLabel}
        emptyPetFinderActionLabel={emptyPetFinderActionLabel}
        fxRateNotice={isNonBaseCurrency(currency) && cartItems.length > 0 ? t('pages.cart.fxRateNotice') : null}
        hasStaleCartData={hasStaleCartData}
        loadErrorMessage={loadErrorMessage}
        mxnBillingDisclosure={mxnBillingDisclosure}
        navigate={navigate}
        refreshCartItems={refreshCartItems}
        retryCartLoadActionLabel={retryCartLoadActionLabel}
        t={t}
        unavailableCount={unavailableItems.length}
      />
      <CartRecentRecoveryPanel
        addRecentProduct={addRecentProduct}
        addingRecentId={addingRecentId}
        formatMoney={formatMoney}
        getCartProductName={getCartProductName}
        hasStaleCartData={hasStaleCartData}
        navigate={navigate}
        recentProducts={recentProducts}
        recentRecoveryBrowseActionLabel={recentRecoveryBrowseActionLabel}
        showRecentlyViewedRecovery={showRecentlyViewedRecovery}
        t={t}
      />
      {cartItems.length > 0 ? (
        <div className="cart-page__layout" data-cart-desktop-grid="true">
          <div className="cart-page__mainColumn">
            <CartBulkReadinessPanel
              allSelected={allSelected}
              cartNextAction={cartNextAction}
              cartNextActionLabel={cartNextActionLabel}
              checkoutBlocked={checkoutBlocked}
              clearUnavailableActionLabel={clearUnavailableActionLabel}
              clearUnavailableItems={clearUnavailableItems}
              deleteSelectedActionLabel={deleteSelectedActionLabel}
              freeShippingGapTitle={freeShippingGapTitle}
              freeShippingRemaining={freeShippingRemaining}
              freeShippingUnlocked={freeShippingUnlocked}
              giftUnlocked={giftUnlocked}
              hasStaleCartData={hasStaleCartData}
              purchasableItemsCount={purchasableItems.length}
              purchasableUnitCount={purchasableUnitCount}
              removeSelectedItems={removeSelectedItems}
              removingItemIds={removingItemIds}
              restoringSaved={restoringSaved}
              saveSelectedForLater={saveSelectedForLater}
              selectReadyActionLabel={selectReadyActionLabel}
              selectedIds={selectedIds}
              selectedPurchasableCount={selectedPurchasableCount}
              selectedUnitCount={selectedUnitCount}
              t={t}
              toggleAll={toggleAll}
              unavailableItems={unavailableItems}
            />
            <CartLineItems
              allSelected={allSelected}
              cartItems={cartItems}
              changingOptionItemId={optionSwitcherSubmitting ? optionSwitcherItem?.id ?? null : null}
              checkoutSubmitting={checkoutSubmitting}
              formatMoney={formatMoney}
              getCartItemName={getCartItemName}
              hasStaleCartData={hasStaleCartData}
              language={language}
              loading={loading}
              moveToWishlist={moveItemToWishlist}
              onChangeOption={openOptionSwitcher}
              quantityDrafts={quantityDrafts}
              removeItem={removeItem}
              removingItemIds={removingItemIds}
              saveForLater={saveForLater}
              selectedIds={selectedIds}
              selectedPurchasableCount={selectedPurchasableCount}
              setQuantityDrafts={setQuantityDrafts}
              t={t}
              toggleAll={toggleAll}
              toggleOne={toggleOne}
              updateQuantity={updateQuantity}
              updatingItemIds={updatingItemIds}
            />
            {selectedItems.length > 0 && !hasStaleCartData ? (
              <div className="cart-page__addOn" id="cart-add-on-assistant">
                {benefitTarget ? (
                  <AddOnAssistant
                    cartProductIds={cartItems.map((item) => item.productId)}
                    remainingAmount={benefitTarget.remainingAmount}
                    reason={benefitTarget.reason}
                    onAdd={addSuggestedProduct}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
          <aside className="cart-page__summaryColumn" aria-label={t('pages.cart.orderSummary')}>
            <CartOrderSummary
              appliedPromoPreview={appliedPromoPreview}
              checkoutActionLabel={checkoutActionLabel}
              checkoutBlocked={checkoutBlocked}
              checkoutSubmitting={checkoutSubmitting}
              estimatedSavings={savingsBreakdown.estimatedSavings}
              formatMoney={formatMoney}
              freeShippingPercent={freeShippingPercent}
              freeShippingStatusTitle={freeShippingStatusTitle}
              freeShippingUnlocked={freeShippingUnlocked}
              goCheckout={goCheckout}
              hasStaleCartData={hasStaleCartData}
              mxnBillingDisclosure={mxnBillingDisclosure}
              onApplyPromoCode={handleApplyPromoCode}
              onPromoCodeInputChange={handlePromoCodeInputChange}
              onRemovePromoCode={handleRemovePromoCode}
              originalSubtotal={savingsBreakdown.originalSubtotal}
              promoApplying={promoApplying}
              promoCodeInput={promoCodeInput}
              promoErrorMessage={promoErrorMessage}
              selectedTotal={selectedTotal}
              selectedUnitCount={selectedUnitCount}
              t={t}
              walletCouponChips={walletCouponChips}
              walletCouponsCount={walletCouponsCount}
            />
          </aside>
        </div>
      ) : (
        <CartInlineEmptyPanel
          emptyBrowseActionLabel={emptyBrowseActionLabel}
          emptyCouponsActionLabel={emptyCouponsActionLabel}
          emptyHistoryActionLabel={emptyHistoryActionLabel}
          emptyPetFinderActionLabel={emptyPetFinderActionLabel}
          navigate={navigate}
          t={t}
        />
      )}
      <CartSavedPanel
        formatMoney={formatMoney}
        getCartItemName={getCartItemName}
        getSavedAgeDays={getSavedAgeDays}
        hasStaleCartData={hasStaleCartData}
        isAuthenticated={hasAuthenticatedCartSession()}
        language={language}
        clearingSaved={clearingSaved}
        onClearSavedItems={() => { void clearAllSavedItems(); }}
        moveAllSavedActionLabel={moveAllSavedActionLabel}
        moveSavedItemToCart={moveSavedItemToCart}
        moveSavedItemsToCart={moveSavedItemsToCart}
        navigate={navigate}
        removeSavedItem={removeSavedItem}
        restoreSavedReminderActionLabel={restoreSavedReminderActionLabel}
        restoringSaved={restoringSaved}
        restoringSavedItemIds={restoringSavedItemIds}
        savedItems={savedItems}
        savedReminderItems={savedReminderItems}
        savedValueText={savedValueText}
        t={t}
      />
      <ShopModal
        open={Boolean(optionSwitcherItem)}
        title={t('pages.cart.changeOptionTitle')}
        ariaLabel={t('pages.cart.changeOptionTitle')}
        closeLabel={t('common.close')}
        onClose={closeOptionSwitcher}
        className="cart-page__optionModal"
        footer={(
          <div className="cart-page__optionModalFooter">
            <ShopButton onClick={closeOptionSwitcher} disabled={optionSwitcherSubmitting}>
              {t('common.cancel')}
            </ShopButton>
            <ShopButton
              type="primary"
              loading={optionSwitcherSubmitting}
              disabled={optionSwitcherLoading || optionSwitcherSubmitting || !optionPreview || optionPreview.insufficient}
              onClick={() => void confirmOptionSwitch()}
            >
              {t('pages.cart.changeOptionConfirm')}
            </ShopButton>
          </div>
        )}
      >
        <div className="cart-page__optionModalBody" data-cart-option-modal="true">
          {optionSwitcherItem ? (
            <p className="cart-page__optionModalProduct">{getCartItemName(optionSwitcherItem)}</p>
          ) : null}
          {optionSwitcherLoading ? (
            <p className="cart-page__text cart-page__text--secondary" role="status">{t('common.loading')}</p>
          ) : (
            optionSwitcherGroups.map((group) => (
              <div key={group.name} className="cart-page__optionGroup" role="group" aria-label={getLocalizedOptionLabel(group.name, language)}>
                <span className="cart-page__optionGroupLabel">{getLocalizedOptionLabel(group.name, language)}</span>
                <div className="cart-page__optionPills">
                  {group.values.map((value) => {
                    const stockState = getOptionValueStockState(optionSwitcherVariants, {}, group.name, value);
                    const disabled = stockState === 'unavailable' || stockState === 'out-of-stock';
                    const selected = optionSwitcherOptions[group.name] === value;
                    const valueLabel = getLocalizedOptionLabel(value, language);
                    return (
                      <button
                        key={value}
                        type="button"
                        className={`cart-page__optionPill${selected ? ' cart-page__optionPill--selected' : ''}`}
                        aria-pressed={selected}
                        disabled={disabled || optionSwitcherSubmitting}
                        onClick={() => handleSelectOptionSwitcherValue(group.name, value)}
                      >
                        {valueLabel}
                        {stockState === 'out-of-stock' ? ` (${t('pages.productDetail.soldOut')})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
          <CartOptionSummary preview={optionPreview} formatMoney={formatMoney} t={t} />
          {optionSwitcherError ? (
            <p className="cart-page__promoError" role="alert">{optionSwitcherError}</p>
          ) : null}
        </div>
      </ShopModal>
    </div>
  );
};

export default Cart;
