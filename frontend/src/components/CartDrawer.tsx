import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from './ShopIcon';
import ShopInputNumber from './ShopInputNumber';
import ShopButton from './ShopButton';
import ShopPopconfirm from './ShopPopconfirm';
import { useLocation, useNavigate } from 'react-router-dom';
import { cartApi, couponApi, createApiAbortController, paymentApi, productApi } from '../api';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import type { CartItem, CartSummaryResponse, PaymentChannel, ProductPublic as Product, ProductVariant, UserCoupon } from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { formatMarketMoney, isNonBaseCurrency } from '../utils/market';
import { useCartQuantitySync } from '../hooks/useCartQuantitySync';
import { formatSelectedSpecs, parseSelectedSpecs } from '../utils/selectedSpecs';
import {
  addGuestCartItem,
  getGuestCartItems,
  reconcileGuestCartWithProducts,
  removeGuestCartItem,
  removeGuestCartItems,
  replaceGuestCartItems,
  updateGuestCartQuantity,
} from '../utils/guestCart';
import {
  getActiveSavedForLaterItems,
  getSavedForLaterItems,
  loadSavedForLaterItems,
  moveSavedItemToCartAccountAware,
  moveGuestSavedItemToCart,
  removeSavedItemAccountAware,
  replaceSavedForLaterItems,
  SAVE_FOR_LATER_STORAGE_KEY,
  saveCartItemForLater,
  saveItemForLaterAccountAware,
  syncGuestSavedItemsToAccount,
  type SavedForLaterItem,
  type SaveForLaterUpdatedEventDetail,
} from '../utils/saveForLater';
import { getNearestCartBenefitTarget, isGiftUnlocked } from '../utils/cartBenefits';
import { filterPaymentChannelsForMarket, resolvePaymentChannelTitle } from '../utils/paymentMethods';
import { hasAuthenticatedCartSession, syncCheckoutCartItemIds } from '../utils/cartSession';
import {
  canCartItemCheckout as canCheckout,
  cartImageFallback,
  CHECKOUT_LINE_LIMIT,
  deriveCartShippingSummary,
  getCartItemLowStockCount,
  getCartLineAmount,
  getCartQuantityLimit,
  isCartItemAvailable as isAvailable,
  normalizeCartQuantity,
  normalizePositiveProductId,
  resolveCartImage,
  roundCartMoney,
} from '../utils/cartUi';
import { dispatchDomEvent } from '../utils/domEvents';
import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl } from '../utils/mediaAssets';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { getLocalStorageItem, getSessionStorageItem, removeSessionStorageItem, setSessionStorageItem } from '../utils/safeStorage';
import { getApiErrorMessage, isAuthExpiredError } from '../utils/apiError';
import { localizeProduct } from '../utils/localizedProduct';
import { getLocalizedOptionLabel } from '../utils/localizedProductOptions';
import { useNativeBackHandler } from '../utils/nativeBack';
import {
  getOptionValueStockState,
  getProductOptionGroups,
  getProductVariants,
  selectInStockCartOption,
} from '../utils/productOptions';
import {
  buildCartSelectionPromoSignature,
  CartOptionSummary,
  previewCartOption,
  buildGuestCartOptionSwappedItems,
  buildNextSelectedSpecsForOptionSwitch,
  executeAuthenticatedOptionSwitch,
  extractTopWalletCouponChips,
  PENDING_CHECKOUT_PROMO_KEY,
} from '../pages/cartConversionPanels';
import ShopDrawer from './ShopDrawer';
import ShopModal from './ShopModal';
import ShopProgress from './ShopProgress';
import ShopTag from './ShopTag';
import ShopAlert from './ShopAlert';
import './CartDrawer.css';

const AddOnAssistant = React.lazy(() => import('./AddOnAssistant'));
const PetPersonalizedAssistant = React.lazy(() => import('./PetPersonalizedAssistant'));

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

const expressPaymentIcon = (code: string) => {
  const normalized = String(code || '').trim().toUpperCase();
  if (normalized === 'APPLE_PAY') return <ShopIcon path={SI.apple} />;
  if (normalized === 'GOOGLE_PAY') return <ShopIcon path={SI.google} />;
  if (normalized === 'ALIPAY') return <ShopIcon path={SI.alipay} />;
  if (normalized === 'WECHAT' || normalized === 'WECHAT_PAY') return <ShopIcon path={SI.wechat} />;
  if (normalized === 'STRIPE' || normalized === 'VISA' || normalized === 'MX_LOCAL_CARD' || normalized === 'UNIONPAY') {
    return <ShopIcon path={SI.creditCard} />;
  }
  return <ShopIcon path={SI.wallet} />;
};

const applyCartImageFallback = (event: React.SyntheticEvent<HTMLImageElement>) => {
  if (event.currentTarget.src === cartImageFallback) return;
  event.currentTarget.removeAttribute('srcset');
  event.currentTarget.src = cartImageFallback;
};

type CartDrawerOpenRequest = {
  id: number;
  items?: CartItem[];
};

type CartDrawerProps = {
  initialOpenRequest?: CartDrawerOpenRequest | null;
  onReady?: () => void;
};

const CartDrawer: React.FC<CartDrawerProps> = ({ initialOpenRequest, onReady }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<CartItem[]>([]);
  const [serverCartSummary, setServerCartSummary] = useState<CartSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [checkoutPaymentSubmitting, setCheckoutPaymentSubmitting] = useState<string | null>(null);
  const [updatingQuantityIds, setUpdatingQuantityIds] = useState<Record<number, boolean>>({});
  const [savingForLaterIds, setSavingForLaterIds] = useState<Record<number, boolean>>({});
  const [savedForLaterItems, setSavedForLaterItems] = useState<SavedForLaterItem[]>(() => getActiveSavedForLaterItems());
  const [savedForLaterCount, setSavedForLaterCount] = useState<number>(() => getActiveSavedForLaterItems().length);
  const [savedPreviewExpanded, setSavedPreviewExpanded] = useState(false);
  const [restoringSavedIds, setRestoringSavedIds] = useState<Record<number, boolean>>({});
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>([]);
  const [walletCoupons, setWalletCoupons] = useState<UserCoupon[]>([]);
  const [promoPanelExpanded, setPromoPanelExpanded] = useState(false);
  const [promoCodeInput, setPromoCodeInput] = useState(() => String(getSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY) || '').trim().toUpperCase());
  const [appliedPromoPreview, setAppliedPromoPreview] = useState<{ code: string; discountAmount: number } | null>(null);
  const [promoApplying, setPromoApplying] = useState(false);
  const [promoErrorMessage, setPromoErrorMessage] = useState<string | null>(null);
  const [optionSwitcherItem, setOptionSwitcherItem] = useState<CartItem | null>(null);
  const [optionSwitcherProduct, setOptionSwitcherProduct] = useState<Product | null>(null);
  const [optionSwitcherLoading, setOptionSwitcherLoading] = useState(false);
  const [optionSwitcherOptions, setOptionSwitcherOptions] = useState<Record<string, string>>({});
  const [optionSwitcherSubmitting, setOptionSwitcherSubmitting] = useState(false);
  const [optionSwitcherError, setOptionSwitcherError] = useState<string | null>(null);
  const walletCouponsRef = useRef<UserCoupon[]>([]);
  const promoQuoteAbortRef = useRef<AbortController | null>(null);
  const promoRequoteAbortRef = useRef<AbortController | null>(null);
  const appliedPromoSignatureRef = useRef('');
  const appliedPromoPreviewRef = useRef<{ code: string; discountAmount: number } | null>(null);
  appliedPromoPreviewRef.current = appliedPromoPreview;
  const pendingHydratePromoCodeRef = useRef('');
  const [promoSyncVersion, setPromoSyncVersion] = useState(0);
  const promoApplyingRef = useRef(false);
  const optionSwitcherAbortRef = useRef<AbortController | null>(null);
  const optionSwitcherSubmittingRef = useRef(false);
  const paymentChannelsLoadedRef = useRef(false);
  const mountedRef = useRef(true);
  const openRef = useRef(false);
  const authTokenRef = useRef(String(getLocalStorageItem('token') || '').trim());
  const savedForLaterAbortRef = useRef<AbortController | null>(null);
  const itemsRef = useRef<CartItem[]>([]);
  const addOnSectionRef = useRef<HTMLDivElement | null>(null);
  const loadCartRequestRef = useRef(0);
  const loadCartAbortRef = useRef<AbortController | null>(null);
  const refreshCartTimerRef = useRef<number | null>(null);
  const handledOpenRequestRef = useRef<number | null>(null);
  const removingItemIdsRef = useRef(new Set<number>());
  const savingForLaterIdsRef = useRef(new Set<number>());
  const restoringSavedIdsRef = useRef(new Set<number>());
  const checkoutSubmittingRef = useRef(false);
  const clearingBlockedRef = useRef(false);
  const addingSuggestedProductIdsRef = useRef(new Set<number>());
  const navigate = useNavigate();
  const location = useLocation();
  const routeKey = `${location.pathname}${location.search}`;
  const lastRouteKeyRef = useRef(routeKey);
  const { t, language } = useLanguage();
  const { currency, market, formatMoney } = useMarket();
  const walletCouponsCount = walletCoupons.length;
  const walletCouponChips = useMemo(() => extractTopWalletCouponChips(walletCoupons, 2), [walletCoupons]);
  openRef.current = open;
  itemsRef.current = items;
  const getCartItemName = useCallback((item: Pick<CartItem, 'productId' | 'productName'>) => (
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId })
  ), [t]);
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
  const closeDrawer = useCallback(() => {
    closeOptionSwitcher();
    setOpen(false);
  }, [closeOptionSwitcher]);
  const closeAndGo = useCallback((path: string) => {
    closeOptionSwitcher();
    setOpen(false);
    navigate(path);
  }, [closeOptionSwitcher, navigate]);

  useEffect(() => {
    if (lastRouteKeyRef.current !== routeKey) {
      lastRouteKeyRef.current = routeKey;
      if (openRef.current) {
        closeOptionSwitcher();
        setOpen(false);
      }
    }
  }, [closeOptionSwitcher, routeKey]);

  useNativeBackHandler(Boolean(optionSwitcherItem), () => {
    closeOptionSwitcher();
    return true;
  });

  useNativeBackHandler(open && !optionSwitcherItem, () => {
    closeDrawer();
    return true;
  });

  const loadCart = useCallback(async () => {
    const requestId = loadCartRequestRef.current + 1;
    loadCartRequestRef.current = requestId;
    loadCartAbortRef.current?.abort();
    const abortController = createApiAbortController();
    loadCartAbortRef.current = abortController;
    const authenticated = hasAuthenticatedCartSession();
    if (!authenticated) {
      const guestItems = getGuestCartItems();
      if (mountedRef.current && loadCartRequestRef.current === requestId) {
        setItems(guestItems);
        setServerCartSummary(null);
        setLoadError('');
        setLoading(false);
      }
      if (guestItems.length === 0 || typeof reconcileGuestCartWithProducts !== 'function') {
        if (loadCartAbortRef.current === abortController) loadCartAbortRef.current = null;
        return;
      }
      try {
        const reconciled = await reconcileGuestCartWithProducts({ signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted || loadCartRequestRef.current !== requestId) return;
        if (Array.isArray(reconciled)) {
          setItems(reconciled);
          setLoadError('');
        }
      } catch (error: unknown) {
        if (abortController.signal.aborted) return;
        reportNonBlockingError('CartDrawer.reconcileGuestCart', error);
      } finally {
        if (loadCartAbortRef.current === abortController) loadCartAbortRef.current = null;
      }
      return;
    }
    if (mountedRef.current) setLoading(true);
    try {
      const summaryPromise = typeof cartApi?.getSummary === 'function'
        ? cartApi.getSummary({ signal: abortController.signal }).catch(() => null)
        : Promise.resolve(null);
      const [res, summaryRes] = await Promise.all([
        cartApi.getItems(0, { signal: abortController.signal }),
        summaryPromise,
      ]);
      if (!mountedRef.current || abortController.signal.aborted || loadCartRequestRef.current !== requestId) return;
      setItems(res.data);
      setServerCartSummary(summaryRes?.data ?? null);
      setLoadError('');
    } catch (error: unknown) {
      if (abortController.signal.aborted) return;
      if (mountedRef.current && loadCartRequestRef.current === requestId) {
        if (isAuthExpiredError(error)) {
          setItems(getGuestCartItems());
          setLoadError('');
        } else {
          const localizedError = getApiErrorMessage(error, t('pages.cart.fetchFailed'), language);
          setLoadError(localizedError);
          announceAccessibleMessage(localizedError, 'error');
        }
      }
    } finally {
      if (loadCartAbortRef.current === abortController) loadCartAbortRef.current = null;
      if (mountedRef.current && loadCartRequestRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [language, t]);

  const isCartDrawerMounted = useCallback(() => mountedRef.current, []);

  const clearQuantityPendingState = useCallback((itemIds: number[]) => {
    if (!mountedRef.current || itemIds.length === 0) return;
    setUpdatingQuantityIds((current) => {
      const next = { ...current };
      itemIds.forEach((itemId) => {
        delete next[itemId];
      });
      return next;
    });
  }, []);

  const setQuantityPending = useCallback((itemId: number, pending: boolean) => {
    if (!mountedRef.current) return;
    setUpdatingQuantityIds((current) => {
      const next = { ...current };
      if (pending) {
        next[itemId] = true;
      } else {
        delete next[itemId];
      }
      return next;
    });
  }, []);

  const handleQuantitySyncError = useCallback(async (err: unknown) => {
    announceAccessibleMessage(getApiErrorMessage(err, t('pages.cart.quantityFailed'), language), 'error');
    await loadCart();
  }, [language, loadCart, t]);

  const {
    cancelQuantitySync,
    flushPendingQuantityUpdates,
    scheduleQuantitySync,
  } = useCartQuantitySync({
    getCartItems: () => itemsRef.current,
    isMounted: isCartDrawerMounted,
    onQuantitySyncError: handleQuantitySyncError,
    setQuantityPending,
    clearQuantityPending: clearQuantityPendingState,
  });

  const syncSavedForLaterForSession = useCallback((options?: { force?: boolean }) => {
    savedForLaterAbortRef.current?.abort();
    savedForLaterAbortRef.current = null;
    if (!hasAuthenticatedCartSession()) {
      if (mountedRef.current) {
        const localSaved = getActiveSavedForLaterItems();
        setSavedForLaterItems(localSaved);
        setSavedForLaterCount(localSaved.length);
      }
      return;
    }
    const abortController = createApiAbortController();
    savedForLaterAbortRef.current = abortController;
    const hasGuestSaved = getSavedForLaterItems().length > 0;
    const syncPromise = hasGuestSaved
      ? syncGuestSavedItemsToAccount({ signal: abortController.signal })
      : loadSavedForLaterItems({ force: options?.force, signal: abortController.signal });
    void syncPromise
      .then((savedItems) => {
        if (mountedRef.current && !abortController.signal.aborted) {
          const nextSaved = Array.isArray(savedItems) ? savedItems : getActiveSavedForLaterItems();
          setSavedForLaterItems(nextSaved);
          setSavedForLaterCount(nextSaved.length);
        }
      })
      .catch((error) => {
        if (!abortController.signal.aborted) {
          reportNonBlockingError('CartDrawer.loadSavedForLater', error);
        }
      })
      .finally(() => {
        if (savedForLaterAbortRef.current === abortController) {
          savedForLaterAbortRef.current = null;
        }
      });
  }, []);

  const openCart = useCallback((detailItems?: CartItem[]) => {
    setOpen(true);
    const activeSaved = getActiveSavedForLaterItems();
    setSavedForLaterItems(activeSaved);
    setSavedForLaterCount(activeSaved.length);
    if (hasAuthenticatedCartSession()) {
      syncSavedForLaterForSession();
    }
    if (Array.isArray(detailItems)) {
      loadCartAbortRef.current?.abort();
      loadCartRequestRef.current += 1;
      if (refreshCartTimerRef.current !== null) {
        window.clearTimeout(refreshCartTimerRef.current);
        refreshCartTimerRef.current = null;
      }
      setItems(detailItems);
      setLoading(false);
      return;
    }
    loadCart();
  }, [loadCart, syncSavedForLaterForSession]);

  const scheduleCartRefresh = useCallback(() => {
    if (refreshCartTimerRef.current !== null) {
      window.clearTimeout(refreshCartTimerRef.current);
    }
    refreshCartTimerRef.current = window.setTimeout(() => {
      refreshCartTimerRef.current = null;
      loadCart();
    }, 220);
  }, [loadCart]);

  useEffect(() => {
    const handleOpenCart = (event: Event) => {
      const detailItems = (event as CustomEvent<{ items?: CartItem[] }>).detail?.items;
      openCart(detailItems);
    };
    const refreshCart = (event: Event) => {
      const detailItems = (event as CustomEvent<{ items?: CartItem[] }>).detail?.items;
      if (Array.isArray(detailItems)) {
        loadCartAbortRef.current?.abort();
        loadCartRequestRef.current += 1;
        if (refreshCartTimerRef.current !== null) {
          window.clearTimeout(refreshCartTimerRef.current);
          refreshCartTimerRef.current = null;
        }
        setItems(detailItems);
        setLoading(false);
        return;
      }
      scheduleCartRefresh();
    };
    const refreshSavedForLaterCount = (event?: Event) => {
      if (!mountedRef.current) return;
      const activeSaved = getActiveSavedForLaterItems();
      setSavedForLaterItems(activeSaved);
      const detail = (event as CustomEvent<SaveForLaterUpdatedEventDetail | undefined>)?.detail;
      if (typeof detail?.count === 'number' && Number.isFinite(detail.count)) {
        setSavedForLaterCount(Math.max(0, Math.floor(detail.count)));
        return;
      }
      setSavedForLaterCount(activeSaved.length);
    };
    const handleAuthSessionChanged = (force = false) => {
      if (!mountedRef.current) return;
      const nextToken = String(getLocalStorageItem('token') || '').trim();
      if (!force && nextToken === authTokenRef.current) return;
      authTokenRef.current = nextToken;
      syncSavedForLaterForSession({ force: true });
      if (openRef.current) {
        loadCart();
      }
    };
    const onAuthSessionChanged = () => {
      handleAuthSessionChanged();
    };
    const refreshGuestCartFromStorage = (event: StorageEvent) => {
      if (event.key === null || AUTH_SESSION_STORAGE_KEYS.includes(event.key)) {
        handleAuthSessionChanged(event.key === null);
        return;
      }
      if (event.key === 'shop-guest-cart' && !getLocalStorageItem('token')) {
        scheduleCartRefresh();
      }
      if (event.key === SAVE_FOR_LATER_STORAGE_KEY && !hasAuthenticatedCartSession()) {
        refreshSavedForLaterCount();
      }
    };
    window.addEventListener('shop:open-cart', handleOpenCart);
    window.addEventListener('shop:cart-updated', refreshCart);
    window.addEventListener('shop:save-for-later-updated', refreshSavedForLaterCount);
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);
    window.addEventListener('storage', refreshGuestCartFromStorage);
    onReady?.();
    return () => {
      window.removeEventListener('shop:open-cart', handleOpenCart);
      window.removeEventListener('shop:cart-updated', refreshCart);
      window.removeEventListener('shop:save-for-later-updated', refreshSavedForLaterCount);
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);
      window.removeEventListener('storage', refreshGuestCartFromStorage);
    };
  }, [loadCart, onReady, openCart, scheduleCartRefresh, syncSavedForLaterForSession]);

  useEffect(() => {
    if (!initialOpenRequest || handledOpenRequestRef.current === initialOpenRequest.id) return;
    handledOpenRequestRef.current = initialOpenRequest.id;
    openCart(initialOpenRequest.items);
  }, [initialOpenRequest, openCart]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
    mountedRef.current = false;
    loadCartRequestRef.current += 1;
    loadCartAbortRef.current?.abort();
    loadCartAbortRef.current = null;
    savedForLaterAbortRef.current?.abort();
    savedForLaterAbortRef.current = null;
    promoQuoteAbortRef.current?.abort();
    promoQuoteAbortRef.current = null;
    promoRequoteAbortRef.current?.abort();
    promoRequoteAbortRef.current = null;
    optionSwitcherAbortRef.current?.abort();
    optionSwitcherAbortRef.current = null;
    if (refreshCartTimerRef.current !== null) {
      window.clearTimeout(refreshCartTimerRef.current);
      refreshCartTimerRef.current = null;
    }
    };
  }, []);

  const { checkoutItems, blockedItems } = useMemo(() => {
    const purchasable: CartItem[] = [];
    const blocked: CartItem[] = [];
    for (const item of items) {
      (canCheckout(item) ? purchasable : blocked).push(item);
    }
    return { checkoutItems: purchasable, blockedItems: blocked };
  }, [items]);
  const hasStaleCartData = Boolean(loadError && items.length > 0);
  const subtotal = useMemo(() => roundCartMoney(
    checkoutItems.reduce((sum, item) => sum + getCartLineAmount(item), 0),
  ), [checkoutItems]);
  const blockedCount = blockedItems.length;
  const checkoutUnitCount = checkoutItems.reduce((sum, item) => sum + item.quantity, 0);
  let lowStockCount = 0;
  for (const item of checkoutItems) {
    if (getCartItemLowStockCount(item) !== null) lowStockCount += 1;
  }
  let pendingQuantityCount = 0;
  for (const itemId in updatingQuantityIds) {
    if (updatingQuantityIds[Number(itemId)]) pendingQuantityCount += 1;
  }
  const hasPendingQuantityUpdates = pendingQuantityCount > 0;
  const freeShippingThreshold = serverCartSummary?.freeShippingThreshold ?? market.freeShippingThreshold;
  const shippingSummary = deriveCartShippingSummary(checkoutItems, freeShippingThreshold, subtotal);
  const serverSummaryMatchesSubtotal = Boolean(
    serverCartSummary
    && Math.abs(Number(serverCartSummary.subtotal || 0) - subtotal) < 0.01,
  );
  const remaining = serverSummaryMatchesSubtotal && serverCartSummary
    ? Math.max(0, Number(serverCartSummary.amountToFreeShipping ?? 0))
    : shippingSummary.remainingAmount;
  const freeShippingUnlocked = serverSummaryMatchesSubtotal && serverCartSummary
    ? Boolean(serverCartSummary.freeShippingQualified)
    : shippingSummary.freeShippingUnlocked;
  const benefitTarget = getNearestCartBenefitTarget(subtotal, freeShippingUnlocked ? 0 : freeShippingThreshold, currency);
  const giftUnlocked = isGiftUnlocked(subtotal, currency);
  const progress = shippingSummary.progressPercent;
  const renderDrawerAmountText = (label: string, amount: string) => {
    const parts = label.split(amount);
    if (parts.length <= 1) return label;
    return (
      <span className="cart-drawer__amountPhrase commerce-atomic">
        {parts.map((part, index) => (
          <React.Fragment key={`${part}-${index}`}>
            {part}
            {index < parts.length - 1 ? <span className="commerce-money">{amount}</span> : null}
          </React.Fragment>
        ))}
      </span>
    );
  };
  const freeShippingRemainingText = (amount: number) => renderDrawerAmountText(
    t('pages.cart.freeShippingRemaining', { amount: formatMoney(amount) }),
    formatMoney(amount),
  );
  const freeShippingStatusText = freeShippingUnlocked
    ? t('pages.cart.freeShippingUnlocked')
    : remaining > 0
      ? freeShippingRemainingText(remaining)
      : t('pages.cart.shippingCalculatedAtCheckout');
  const drawerReady = checkoutItems.length > 0 && blockedCount === 0 && !hasStaleCartData;
  const shippingStatusText = [
    hasStaleCartData ? t('pages.cart.staleDataTitle') : drawerReady ? t('pages.cart.drawerReadyTitle') : t('pages.cart.drawerReviewTitle'),
    t('pages.cart.drawerReadyText', { count: checkoutUnitCount, blocked: blockedCount, low: lowStockCount }),
    ...(hasPendingQuantityUpdates ? [t('pages.cart.drawerSyncingQuantity', { count: pendingQuantityCount })] : []),
  ].join(' · ');
  const expressHint = hasStaleCartData
    ? t('pages.cart.staleDataWarning')
    : checkoutItems.length === 0
    ? t('pages.cart.drawerExpressEmpty')
    : blockedCount > 0
      ? t('pages.cart.drawerExpressBlocked', { count: blockedCount })
      : benefitTarget
      ? benefitTarget.reason === 'gift'
        ? renderDrawerAmountText(t('pages.cart.drawerExpressGiftHint', { amount: formatMoney(benefitTarget.remainingAmount) }), formatMoney(benefitTarget.remainingAmount))
        : renderDrawerAmountText(t('pages.cart.drawerExpressAddOnHint', { amount: formatMoney(benefitTarget.remainingAmount) }), formatMoney(benefitTarget.remainingAmount))
      : t('pages.cart.drawerExpressReadyHint');
  useEffect(() => {
    if (!open || paymentChannelsLoadedRef.current || typeof paymentApi?.getChannels !== 'function') return;
    const controller = createApiAbortController();
    let disposed = false;
    const loadChannels = async () => {
      try {
        const response = await paymentApi.getChannels({ signal: controller.signal });
        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        const nextChannels = Array.isArray(response?.data) ? response.data : [];
        paymentChannelsLoadedRef.current = true;
        setPaymentChannels(nextChannels);
      } catch (error: unknown) {
        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        reportNonBlockingError('CartDrawer.loadPaymentChannels', error);
        setPaymentChannels([]);
      }
    };
    void loadChannels();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [open]);

  const checkoutItemIdsKey = useMemo(
    () => checkoutItems.map((item) => item.id).join(','),
    [checkoutItems],
  );
  const checkoutCartSignature = useMemo(
    () => buildCartSelectionPromoSignature(checkoutItems, subtotal, freeShippingUnlocked),
    [checkoutItems, freeShippingUnlocked, subtotal],
  );

  const syncPromoFromSessionStorage = useCallback(() => {
    const storedCode = String(getSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY) || '').trim().toUpperCase().slice(0, 64);
    if (!storedCode) {
      pendingHydratePromoCodeRef.current = '';
      promoQuoteAbortRef.current?.abort();
      promoQuoteAbortRef.current = null;
      promoRequoteAbortRef.current?.abort();
      promoRequoteAbortRef.current = null;
      appliedPromoSignatureRef.current = '';
      appliedPromoPreviewRef.current = null;
      setAppliedPromoPreview(null);
      setPromoCodeInput('');
      setPromoErrorMessage(null);
      return;
    }
    setPromoCodeInput(storedCode);
    setPromoErrorMessage(null);
    if (appliedPromoPreviewRef.current?.code === storedCode) {
      pendingHydratePromoCodeRef.current = '';
      return;
    }
    promoQuoteAbortRef.current?.abort();
    promoQuoteAbortRef.current = null;
    promoRequoteAbortRef.current?.abort();
    promoRequoteAbortRef.current = null;
    appliedPromoSignatureRef.current = '';
    appliedPromoPreviewRef.current = null;
    setAppliedPromoPreview(null);
    pendingHydratePromoCodeRef.current = storedCode;
    setPromoSyncVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    if (!open) return;
    syncPromoFromSessionStorage();
  }, [open, syncPromoFromSessionStorage]);

  useEffect(() => {
    const handlePromoStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== PENDING_CHECKOUT_PROMO_KEY) return;
      syncPromoFromSessionStorage();
    };
    window.addEventListener('storage', handlePromoStorage);
    window.addEventListener(PENDING_PROMO_SYNC_EVENT, syncPromoFromSessionStorage);
    return () => {
      window.removeEventListener('storage', handlePromoStorage);
      window.removeEventListener(PENDING_PROMO_SYNC_EVENT, syncPromoFromSessionStorage);
    };
  }, [syncPromoFromSessionStorage]);

  useEffect(() => {
    if (!open || checkoutItems.length === 0 || hasStaleCartData) {
      if (checkoutItems.length === 0) {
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
    const itemIds = checkoutItemIdsKey.split(',').map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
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
        reportNonBlockingError('CartDrawer.loadWalletCoupons', error);
      }
    };
    void loadWalletCoupons();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [checkoutCartSignature, checkoutItemIdsKey, checkoutItems.length, hasStaleCartData, open]);

  useEffect(() => {
    if (!open || loading || hasStaleCartData || checkoutItems.length === 0 || promoApplyingRef.current) return;
    const hydratingCode = pendingHydratePromoCodeRef.current;
    const activeCode = hydratingCode || appliedPromoPreviewRef.current?.code.trim().toUpperCase() || '';
    if (!activeCode) return;
    if (!hydratingCode && appliedPromoSignatureRef.current === checkoutCartSignature) return;
    const currentStored = String(getSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY) || '').trim().toUpperCase().slice(0, 64);
    if (hydratingCode) {
      if (currentStored !== hydratingCode) {
        pendingHydratePromoCodeRef.current = '';
        return;
      }
    } else if (!currentStored) {
      return;
    }

    promoRequoteAbortRef.current?.abort();
    const controller = createApiAbortController();
    promoRequoteAbortRef.current = controller;
    let disposed = false;

    const requoteDrawerPromo = async () => {
      try {
        const authenticated = hasAuthenticatedCartSession();
        let resolvedCode = activeCode;
        let resolvedDiscount = 0;
        let valid = false;
        let reason = '';

        if (authenticated && typeof couponApi?.quote === 'function') {
          const itemIds = checkoutItems.map((item) => item.id);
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
            resolvedDiscount = Math.min(subtotal, Math.max(0, roundCartMoney(Number(quoteRes?.data?.discountAmount) || 0)));
            valid = resolvedDiscount > 0;
          }
        }

        if (!valid && typeof couponApi?.quoteGuestPromoCode === 'function') {
          const quoteRes = await couponApi.quoteGuestPromoCode(
            {
              code: activeCode,
              subtotal,
              shippingFee: freeShippingUnlocked ? 0 : market.defaultShippingFee,
              items: checkoutItems.map((item) => ({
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
            resolvedDiscount = Math.min(subtotal, Math.max(0, roundCartMoney(Number(quote.discountAmount) || 0)));
            valid = resolvedDiscount > 0;
          } else {
            reason = resolveLocalizedPromoReason(quote, t);
          }
        }

        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        pendingHydratePromoCodeRef.current = '';
        if (valid) {
          const nextPreview = { code: resolvedCode, discountAmount: resolvedDiscount };
          appliedPromoSignatureRef.current = checkoutCartSignature;
          appliedPromoPreviewRef.current = nextPreview;
          setAppliedPromoPreview(nextPreview);
          setPromoCodeInput(resolvedCode);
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
        pendingHydratePromoCodeRef.current = '';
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

    void requoteDrawerPromo();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [appliedPromoPreview, checkoutCartSignature, checkoutItems, freeShippingUnlocked, hasStaleCartData, language, loading, market.defaultShippingFee, open, promoSyncVersion, subtotal, t]);

  const handleRemoveDrawerPromo = useCallback(() => {
    pendingHydratePromoCodeRef.current = '';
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

  const handleApplyDrawerPromo = useCallback(async (codeOverride?: string) => {
    if (promoApplyingRef.current || hasStaleCartData || checkoutItems.length === 0) return;
    const rawCode = typeof codeOverride === 'string' ? codeOverride : promoCodeInput;
    const trimmed = rawCode.trim().toUpperCase().slice(0, 64);
    if (!trimmed) return;
    if (typeof codeOverride === 'string') {
      setPromoCodeInput(trimmed);
    }
    pendingHydratePromoCodeRef.current = '';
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
            { cartItemIds: checkoutItems.map((item) => item.id), autoSelectCoupon: false },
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
            { cartItemIds: checkoutItems.map((item) => item.id), userCouponId: matchedWallet.id },
            { signal: controller.signal },
          );
          if (!mountedRef.current || controller.signal.aborted) return;
          resolvedDiscount = Math.min(subtotal, Math.max(0, roundCartMoney(Number(quoteRes?.data?.discountAmount) || 0)));
          valid = resolvedDiscount > 0;
        }
      }

      if (!valid && typeof couponApi?.quoteGuestPromoCode === 'function') {
        const quoteRes = await couponApi.quoteGuestPromoCode(
          {
            code: trimmed,
            subtotal,
            shippingFee: freeShippingUnlocked ? 0 : market.defaultShippingFee,
            items: checkoutItems.map((item) => ({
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
          resolvedDiscount = Math.min(subtotal, Math.max(0, roundCartMoney(Number(quote.discountAmount) || 0)));
          valid = true;
        } else {
          reason = resolveLocalizedPromoReason(quote, t);
        }
      }

      if (!mountedRef.current || controller.signal.aborted) return;
      if (valid) {
        const nextPreview = { code: resolvedCode, discountAmount: resolvedDiscount };
        appliedPromoSignatureRef.current = checkoutCartSignature;
        appliedPromoPreviewRef.current = nextPreview;
        setAppliedPromoPreview(nextPreview);
        setPromoCodeInput(resolvedCode);
        setPromoPanelExpanded(false);
        setPromoErrorMessage(null);
        setSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY, resolvedCode);
        dispatchDomEvent(PENDING_PROMO_SYNC_EVENT, { code: resolvedCode });
        announceAccessibleMessage(
          t('components.cartDrawer.promoPreviewApplied', {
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
  }, [checkoutCartSignature, checkoutItems, formatMoney, freeShippingUnlocked, hasStaleCartData, language, market.defaultShippingFee, promoCodeInput, subtotal, t]);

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
      setOptionSwitcherError(getApiErrorMessage(error, t('components.cartDrawer.changeOptionFailed'), language));
    } finally {
      if (optionSwitcherAbortRef.current === controller) optionSwitcherAbortRef.current = null;
      if (mountedRef.current) setOptionSwitcherLoading(false);
    }
  }, [hasStaleCartData, language, t]);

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

  const optionPreview = previewCartOption(items, optionSwitcherItem, optionSwitcherProduct, optionSwitcherGroups,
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
    if (!optionPreview) return;
    const availableStock = optionPreview.stock;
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
    loadCartAbortRef.current?.abort();
    const mutationRequestId = loadCartRequestRef.current + 1;
    loadCartRequestRef.current = mutationRequestId;
    cancelQuantitySync([optionSwitcherItem.id]);

    const authenticated = hasAuthenticatedCartSession();
    const nextPrice = optionPreview.price;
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
          itemsRef.current = nextItems;
          setItems(nextItems);
          dispatchDomEvent('shop:cart-updated', { items: nextItems });
          announceAccessibleMessage(t('components.cartDrawer.changeOptionUpdated'), 'success');
          shouldCloseModal = true;
        } catch (error: unknown) {
          if (!mountedRef.current) return;
          const message = getApiErrorMessage(error, t('components.cartDrawer.changeOptionFailed'), language);
          setOptionSwitcherError(message);
          announceAccessibleMessage(message, 'error');
        }
        return;
      }

      try {
        const nextItems = await executeAuthenticatedOptionSwitch({
          api: cartApi,
          currentItems: itemsRef.current,
          sourceItem: optionSwitcherItem,
          nextSelectedSpecs,
          targetQuantity,
          availableStock,
        });
        if (!mountedRef.current || loadCartRequestRef.current !== mutationRequestId) return;
        itemsRef.current = nextItems;
        setItems(nextItems);
        dispatchDomEvent('shop:cart-updated', { items: nextItems });
        announceAccessibleMessage(t('components.cartDrawer.changeOptionUpdated'), 'success');
        shouldCloseModal = true;
      } catch (error: unknown) {
        if (!mountedRef.current) return;
        const message = getApiErrorMessage(error, t('components.cartDrawer.changeOptionFailed'), language);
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
    cancelQuantitySync,
    closeOptionSwitcher,
    language,
    optionPreview,
    optionSwitcherGroups,
    optionSwitcherItem,
    optionSwitcherMatchedVariant,
    optionSwitcherOptions,
    optionSwitcherProduct,
    optionSwitcherVariants.length,
    t,
  ]);

  const expressPaymentChannels = useMemo(
    () => filterPaymentChannelsForMarket(paymentChannels, { currency }).slice(0, 4),
    [currency, paymentChannels],
  );
  const drawerHighlights = [
    {
      key: 'ready',
      title: t('pages.cart.readyItems', { count: checkoutItems.length }),
      text: t('pages.cart.selectedSummary', { count: checkoutUnitCount }),
    },
    {
      key: 'blocked',
      title: t('pages.cart.blockedItems', { count: blockedCount }),
      text: blockedCount > 0 ? t('pages.cart.drawerReviewTitle') : t('pages.cart.drawerReadyTitle'),
    },
  ];

  const updateQuantity = (item: CartItem, quantity: number) => {
    if (hasStaleCartData) {
      announceAccessibleMessage(t('pages.cart.staleDataWarning'), 'warning');
      return;
    }
    const normalizedQuantity = normalizeCartQuantity(item, quantity);
    const authenticated = hasAuthenticatedCartSession();
    if (!authenticated) {
      const nextItems = updateGuestCartQuantity(item.id, normalizedQuantity);
      if (!nextItems) {
        announceAccessibleMessage(t('messages.guestCartSaveFailed'), 'error');
        return;
      }
      itemsRef.current = nextItems;
      setItems(nextItems);
      return;
    }

    setItems((current) => {
      const next = current.slice();
      for (let index = 0; index < next.length; index += 1) {
        if (next[index].id === item.id) {
          next[index] = { ...next[index], quantity: normalizedQuantity };
          break;
        }
      }
      return next;
    });
    scheduleQuantitySync(item.id, normalizedQuantity);
  };

  const removeItem = async (item: CartItem) => {
    if (hasStaleCartData) {
      announceAccessibleMessage(t('pages.cart.staleDataWarning'), 'warning');
      return;
    }
    if (removingItemIdsRef.current.has(item.id)) return;
    removingItemIdsRef.current.add(item.id);
    loadCartAbortRef.current?.abort();
    loadCartRequestRef.current += 1;
    cancelQuantitySync([item.id]);
    try {
      const authenticated = hasAuthenticatedCartSession();
      let nextItems: CartItem[] | null = null;
      if (authenticated) {
        await cartApi.removeItem(item.id);
        if (!mountedRef.current) return;
        nextItems = itemsRef.current.filter((entry) => entry.id !== item.id);
        itemsRef.current = nextItems;
        setItems(nextItems);
      } else {
        nextItems = removeGuestCartItem(item.id);
        if (!nextItems) {
          announceAccessibleMessage(t('messages.guestCartSaveFailed'), 'error');
          return;
        }
        itemsRef.current = nextItems;
        setItems(nextItems);
      }
      if (authenticated) dispatchDomEvent('shop:cart-updated', { items: nextItems || [] });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.deleteFailed'), language), 'error');
    } finally {
      removingItemIdsRef.current.delete(item.id);
    }
  };

  const saveForLater = async (item: CartItem) => {
    if (hasStaleCartData) {
      announceAccessibleMessage(t('pages.cart.staleDataWarning'), 'warning');
      return;
    }
    if (savingForLaterIds[item.id] || savingForLaterIdsRef.current.has(item.id)) return;
    savingForLaterIdsRef.current.add(item.id);
    loadCartAbortRef.current?.abort();
    loadCartRequestRef.current += 1;
    cancelQuantitySync([item.id]);
    const authenticated = hasAuthenticatedCartSession();
    const previousGuestSavedItems = authenticated ? [] : getSavedForLaterItems();
    const existingSavedItems = authenticated ? getActiveSavedForLaterItems() : [];
    const existingSavedIds = new Set(existingSavedItems.map((entry) => entry.id));
    const normalizedItemSpecs = item.selectedSpecs ? String(item.selectedSpecs).trim() : '';
    const hadPreExistingSavedMatch = existingSavedItems.some(
      (entry) => entry.productId === item.productId && (entry.selectedSpecs || '') === normalizedItemSpecs,
    );
    const requestedQuantity = Math.max(1, Math.min(Math.floor(Number(item.quantity) || 1), 99));
    let savedItemId: number | null = null;
    let shouldRollbackSavedItem = false;
    setSavingForLaterIds((current) => ({ ...current, [item.id]: true }));
    try {
      const savedItem = authenticated
        ? await saveItemForLaterAccountAware(item)
        : saveCartItemForLater(item);
      if (!savedItem) {
        announceAccessibleMessage(t('messages.operationFailed'), 'error');
        return;
      }
      savedItemId = savedItem.id;
      shouldRollbackSavedItem = authenticated
        && !existingSavedIds.has(savedItem.id)
        && !hadPreExistingSavedMatch
        && savedItem.quantity <= requestedQuantity;
      let nextItems: CartItem[] | null = null;
      if (authenticated) {
        await cartApi.removeItem(item.id);
        if (!mountedRef.current) return;
        nextItems = itemsRef.current.filter((entry) => entry.id !== item.id);
        itemsRef.current = nextItems;
        setItems(nextItems);
      } else {
        nextItems = removeGuestCartItem(item.id);
        if (!nextItems) throw new Error(t('messages.guestCartSaveFailed'));
        itemsRef.current = nextItems;
        setItems(nextItems);
      }
      if (mountedRef.current) {
        const activeSaved = getActiveSavedForLaterItems();
        setSavedForLaterItems(activeSaved);
        setSavedForLaterCount(activeSaved.length);
      }
      announceAccessibleMessage(t('pages.cart.savedForLater'), 'success');
      if (authenticated) dispatchDomEvent('shop:cart-updated', { items: nextItems || [] });
    } catch (err: unknown) {
      if (authenticated) {
        if (savedItemId !== null && shouldRollbackSavedItem) {
          try {
            await removeSavedItemAccountAware(savedItemId);
          } catch (rollbackError) {
            reportNonBlockingError('CartDrawer.rollbackSavedForLater', rollbackError);
          }
        }
      } else {
        replaceSavedForLaterItems(previousGuestSavedItems);
      }
      if (!mountedRef.current) return;
      const activeSaved = getActiveSavedForLaterItems();
      setSavedForLaterItems(activeSaved);
      setSavedForLaterCount(activeSaved.length);
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    } finally {
      savingForLaterIdsRef.current.delete(item.id);
      if (mountedRef.current) {
        setSavingForLaterIds((current) => {
          const next = { ...current };
          delete next[item.id];
          return next;
        });
      }
    }
  };

  const moveSavedItemToCart = async (savedItem: SavedForLaterItem) => {
    if (hasStaleCartData) {
      announceAccessibleMessage(t('pages.cart.staleDataWarning'), 'warning');
      return;
    }
    if (restoringSavedIds[savedItem.id] || restoringSavedIdsRef.current.has(savedItem.id)) return;
    restoringSavedIdsRef.current.add(savedItem.id);
    setRestoringSavedIds((current) => ({ ...current, [savedItem.id]: true }));
    const authenticated = hasAuthenticatedCartSession();
    try {
      if (authenticated) {
        const result = await moveSavedItemToCartAccountAware(savedItem.id);
        if (!mountedRef.current) return;
        const nextSaved = Array.isArray(result.items) ? result.items : getActiveSavedForLaterItems();
        setSavedForLaterItems(nextSaved);
        setSavedForLaterCount(nextSaved.length);
        let nextCartItems = Array.isArray(result.cartItems) ? result.cartItems : null;
        if (!nextCartItems) {
          const response = await cartApi.getItems(0);
          if (!mountedRef.current) return;
          nextCartItems = Array.isArray(response.data) ? response.data : [];
        }
        itemsRef.current = nextCartItems;
        setItems(nextCartItems);
        dispatchDomEvent('shop:cart-updated', { items: nextCartItems });
      } else {
        if (!moveGuestSavedItemToCart(savedItem.id, getCartItemName(savedItem))) {
          announceAccessibleMessage(t('messages.guestCartAddFailed'), 'error');
          return;
        }
        let nextCartItems = getGuestCartItems();
        if (typeof reconcileGuestCartWithProducts === 'function') {
          try {
            const reconciled = await reconcileGuestCartWithProducts({ bypassCache: true });
            if (Array.isArray(reconciled)) nextCartItems = reconciled;
          } catch (reconcileError) {
            reportNonBlockingError('CartDrawer.reconcileMovedSavedGuestItem', reconcileError);
          }
        }
        if (!mountedRef.current) return;
        const remaining = getActiveSavedForLaterItems();
        setSavedForLaterItems(remaining);
        setSavedForLaterCount(remaining.length);
        itemsRef.current = nextCartItems;
        setItems(nextCartItems);
        dispatchDomEvent('shop:cart-updated', { items: nextCartItems });
      }
      announceAccessibleMessage(t('pages.cart.savedMovedToCart'), 'success');
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    } finally {
      restoringSavedIdsRef.current.delete(savedItem.id);
      if (mountedRef.current) {
        setRestoringSavedIds((current) => {
          const next = { ...current };
          delete next[savedItem.id];
          return next;
        });
      }
    }
  };

  const goCheckout = async (paymentMethod?: string) => {
    if (checkoutSubmitting || checkoutSubmittingRef.current) return;
    if (hasStaleCartData) {
      announceAccessibleMessage(t('pages.cart.staleDataWarning'), 'warning');
      return;
    }
    if (checkoutItems.length === 0) {
      announceAccessibleMessage(t('pages.cart.chooseItems'), 'warning');
      return;
    }
    if (checkoutItems.length > CHECKOUT_LINE_LIMIT) {
      announceAccessibleMessage(t('pages.cart.checkoutLineLimit', { max: CHECKOUT_LINE_LIMIT }), 'warning');
      return;
    }
    if (paymentMethod && !drawerReady) {
      announceAccessibleMessage(t('pages.cart.drawerExpressBlocked', { count: blockedCount }), 'warning');
      return;
    }
    checkoutSubmittingRef.current = true;
    setCheckoutSubmitting(true);
    setCheckoutPaymentSubmitting(paymentMethod || 'standard');
    try {
      await flushPendingQuantityUpdates(checkoutItems);
      if (!mountedRef.current) return;
      if (!syncCheckoutCartItemIds(checkoutItems)) {
        announceAccessibleMessage(t('pages.cart.selectionSaveFailed'), 'warning');
        return;
      }
      if (paymentMethod) {
        setSessionStorageItem('checkoutPaymentMethod', paymentMethod);
      } else {
        removeSessionStorageItem('checkoutPaymentMethod');
      }
      setOpen(false);
      navigate('/checkout');
    } catch (error) {
      if (!mountedRef.current) return;
      reportNonBlockingError('CartDrawer.goCheckout', error);
      return;
    } finally {
      checkoutSubmittingRef.current = false;
      if (mountedRef.current) {
        setCheckoutSubmitting(false);
        setCheckoutPaymentSubmitting(null);
      }
    }
  };

  const clearBlockedItems = async () => {
    if (blockedItems.length === 0) return;
    if (hasStaleCartData) {
      announceAccessibleMessage(t('pages.cart.staleDataWarning'), 'warning');
      return;
    }
    if (clearingBlockedRef.current) return;
    clearingBlockedRef.current = true;
    loadCartAbortRef.current?.abort();
    loadCartRequestRef.current += 1;
    try {
      const authenticated = hasAuthenticatedCartSession();
      if (authenticated) {
        if (typeof cartApi?.clearUnavailable === 'function') {
          const clearRes = await cartApi.clearUnavailable();
          if (!mountedRef.current) return;
          const removedProductIds = new Set(clearRes?.data?.removedProductIds || []);
          const blockedIdSet = new Set(blockedItems.map((item) => item.id));
          const removedCount = Number(clearRes?.data?.removedCount ?? blockedItems.length);
          const nextItems = itemsRef.current.filter(
            (item) => !removedProductIds.has(item.productId) && !blockedIdSet.has(item.id),
          );
          itemsRef.current = nextItems;
          setItems(nextItems);
          dispatchDomEvent('shop:cart-updated', { items: nextItems });
          announceAccessibleMessage(t('pages.cart.drawerClearedBlocked', { count: removedCount }), 'success');
          return;
        }
        const results = await allSettledWithConcurrency(
          blockedItems,
          (item) => cartApi.removeItem(item.id),
        );
        if (!mountedRef.current) return;
        const removedIds = new Set<number>();
        let firstFailed: PromiseRejectedResult | undefined;
        for (let index = 0; index < blockedItems.length; index += 1) {
          const result = results[index];
          if (result?.status === 'fulfilled') removedIds.add(blockedItems[index].id);
          else if (result?.status === 'rejected' && !firstFailed) firstFailed = result;
        }
        if (removedIds.size === 0) {
          announceAccessibleMessage(getApiErrorMessage(firstFailed?.reason, t('messages.operationFailed'), language), 'error');
          return;
        }
        const nextItems = itemsRef.current.filter((item) => !removedIds.has(item.id));
        itemsRef.current = nextItems;
        setItems(nextItems);
        dispatchDomEvent('shop:cart-updated', { items: nextItems });
        announceAccessibleMessage(t('pages.cart.drawerClearedBlocked', { count: removedIds.size }), 'success');
      } else {
        const blockedIds: number[] = [];
        for (const item of blockedItems) blockedIds.push(item.id);
        const nextItems = removeGuestCartItems(blockedIds);
        if (!nextItems) {
          announceAccessibleMessage(t('messages.guestCartSaveFailed'), 'error');
          return;
        }
        itemsRef.current = nextItems;
        setItems(nextItems);
        announceAccessibleMessage(t('pages.cart.drawerClearedBlocked', { count: blockedItems.length }), 'success');
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    } finally {
      clearingBlockedRef.current = false;
    }
  };

  const addSuggestedProduct = async (product: Product) => {
    if (hasPendingPurchaseChoice(product)) throw new Error(t('pages.wishlist.selectOptions'));
    if (hasStaleCartData) {
      announceAccessibleMessage(t('pages.cart.staleDataWarning'), 'warning');
      return;
    }
    const productId = normalizePositiveProductId(product.id);
    if (productId === null) {
      throw new Error(t('messages.addFailed'));
    }
    if (addingSuggestedProductIdsRef.current.has(productId)) return;
    addingSuggestedProductIdsRef.current.add(productId);
    const productWithSafeId = { ...product, id: productId };
    try {
      const authenticated = hasAuthenticatedCartSession();
      if (authenticated) {
        await cartApi.addItem(0, productId, 1);
        const response = await cartApi.getItems(0);
        if (!mountedRef.current) return;
        setItems(response.data);
        dispatchDomEvent('shop:cart-updated', { items: response.data });
        return;
      }
      const addedItem = addGuestCartItem(productWithSafeId, 1);
      if (!addedItem) {
        throw new Error(t('messages.addFailed'));
      }
      const nextItems = getGuestCartItems();
      setItems(nextItems);
      dispatchDomEvent('shop:cart-updated', { items: nextItems });
    } finally {
      addingSuggestedProductIdsRef.current.delete(productId);
    }
  };

  const scrollToAddOns = useCallback(() => {
    if (addOnSectionRef.current) {
      addOnSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    closeAndGo('/products');
  }, [closeAndGo]);

  const appliedPromoDiscount = appliedPromoPreview && appliedPromoPreview.discountAmount > 0
    ? Math.min(subtotal, roundCartMoney(appliedPromoPreview.discountAmount))
    : 0;
  const netSubtotal = roundCartMoney(Math.max(0, subtotal - appliedPromoDiscount));

  const drawerNextAction = (() => {
    if (items.length === 0) {
      return null;
    }

    if (hasStaleCartData) {
      return {
        tone: 'refresh',
        icon: <ShopIcon path={SI.reload} />,
        title: t('pages.cart.nextActionRefreshTitle'),
        text: t('pages.cart.nextActionRefreshText'),
        label: t('common.retry'),
        onClick: () => loadCart(),
      };
    }

    if (blockedCount > 0) {
      return {
        tone: 'attention',
        icon: <ShopIcon path={SI.clock} />,
        title: t('pages.cart.nextActionClearTitle'),
        text: t('pages.cart.nextActionClearText', { count: blockedCount }),
        label: t('pages.cart.drawerClearBlocked'),
        onClick: clearBlockedItems,
      };
    }

    if (checkoutItems.length > 0 && benefitTarget) {
      return {
        tone: 'boost',
        icon: <ShopIcon path={SI.shopping} />,
        title: benefitTarget.reason === 'gift'
          ? t('pages.cart.nextActionGiftTitle')
          : t('pages.cart.nextActionShippingTitle'),
        text: benefitTarget.reason === 'gift'
          ? renderDrawerAmountText(t('pages.cart.nextActionGiftText', { amount: formatMoney(benefitTarget.remainingAmount) }), formatMoney(benefitTarget.remainingAmount))
          : renderDrawerAmountText(t('pages.cart.nextActionShippingText', { amount: formatMoney(benefitTarget.remainingAmount) }), formatMoney(benefitTarget.remainingAmount)),
        label: t('pages.cart.viewAddOnsBelow'),
        onClick: scrollToAddOns,
      };
    }

    return {
      tone: 'ready',
      icon: <ShopIcon path={SI.checkCircle} />,
      title: t('pages.cart.nextActionCheckoutTitle'),
      text: renderDrawerAmountText(t('pages.cart.nextActionCheckoutText', { amount: formatMoney(netSubtotal) }), formatMoney(netSubtotal)),
      label: t('pages.cart.checkout'),
      onClick: () => goCheckout(),
    };
  })();
  const clearBlockedActionLabel = `${t('pages.cart.drawerClearBlocked')}: ${t('pages.cart.blockedItems', { count: blockedCount })}`;
  const checkoutDrawerActionLabel = `${t('pages.cart.checkout')}: ${formatMoney(netSubtotal)}`;
  const fullCartActionLabel = `${t('pages.cart.viewFullCart')}: ${t('pages.cart.yourCart')}`;
  const emptyDrawerBrowseActionLabel = `${t('pages.cart.browse')}: ${t('pages.cart.empty')}`;
  const emptyDrawerCouponsActionLabel = `${t('nav.coupons')}: ${t('pages.cart.empty')}`;
  const emptyDrawerPetFinderActionLabel = `${t('nav.petFinder')}: ${t('pages.cart.empty')}`;
  const emptyDrawerHistoryActionLabel = `${t('nav.history')}: ${t('pages.cart.recentRecoveryTitle')}`;

  return (
    <>
    <ShopDrawer
      title={t('pages.cart.yourCart')}
      placement="right"
      width="min(420px, 100%)"
      open={open}
      onClose={closeDrawer}
      rootClassName={`cart-drawer__root${open ? ' cart-drawer__root--open' : ''}`}
      className={`cart-drawer cart-drawer--${language}`}
      ariaLabel={t('pages.cart.yourCart')}
      closeLabel={t('common.close', { defaultValue: 'Close' })}
      extra={<span className="cart-drawer__text cart-drawer__text--strong commerce-money" data-cart-drawer-header-total="true">{formatMoney(netSubtotal)}</span>}
    >
      <div className="cart-drawer__content">
        <div className={`cart-drawer__shipping${drawerReady ? ' cart-drawer__shipping--ready' : ''}`} role="status" aria-live="polite">
          <div className="cart-drawer__shippingHeader">
            <ShopIcon path={SI.checkCircle} className={`cart-drawer__shippingIcon${drawerReady ? ' cart-drawer__shippingIcon--ready' : ''}`} />
            <div className="cart-drawer__shippingText">
              <span className="cart-drawer__text cart-drawer__text--strong">{freeShippingStatusText}</span>
              <span className="cart-drawer__text cart-drawer__text--secondary cart-drawer__shippingStatus">
                {shippingStatusText}
              </span>
            </div>
          </div>
          <ShopProgress
            percent={progress}
            showInfo={false}
            strokeColor="#124734"
            size="small"
            aria-label={freeShippingUnlocked
              ? t('pages.cart.freeShippingUnlocked')
              : remaining > 0
                ? t('pages.cart.freeShippingRemaining', { amount: formatMoney(remaining) })
                : t('pages.cart.shippingCalculatedAtCheckout')}
          />
          {giftUnlocked ? (
            <span className="cart-drawer__text cart-drawer__text--secondary cart-drawer__shippingGift">{t('pages.cart.drawerGiftUnlocked')}</span>
          ) : null}
        </div>

        {blockedCount > 0 ? (
          <div className="cart-drawer__unavailable">
            <span className="cart-drawer__text cart-drawer__text--secondary">{t('pages.cart.unavailableSummary', { count: blockedCount })}</span>
            <ShopPopconfirm
              rootClassName='shop-mobile-popup-layer cart-drawer-popconfirm'
              title={t('pages.cart.drawerClearBlockedConfirm', { count: blockedCount })}
              onConfirm={clearBlockedItems}
              okText={t('pages.cart.drawerClearBlocked')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true, 'aria-label': clearBlockedActionLabel, title: clearBlockedActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${clearBlockedActionLabel}`, title: `${t('common.cancel')}: ${clearBlockedActionLabel}` }}
            >
              <ShopButton size="small" aria-label={clearBlockedActionLabel} title={clearBlockedActionLabel} disabled={hasStaleCartData}>{t('pages.cart.drawerClearBlocked')}</ShopButton>
            </ShopPopconfirm>
          </div>
        ) : null}

        {loadError ? (
          <ShopAlert
            type="error"
            showIcon
            message={t('pages.cart.fetchFailed')}
            description={t('common.loadFailedRetry')}
            action={(
              <div className="cart-drawer__emptyActions" data-cart-drawer-load-recovery="true">
                <ShopButton size="small" type="primary" icon={<ShopIcon path={SI.reload} />} onClick={() => loadCart()} aria-label={t('common.retry')} title={t('common.retry')}>
                  {t('common.retry')}
                </ShopButton>
                <ShopButton size="small" icon={<ShopIcon path={SI.shopping} />} onClick={() => closeAndGo('/products')} aria-label={emptyDrawerBrowseActionLabel} title={emptyDrawerBrowseActionLabel}>
                  {t('pages.cart.browse')}
                </ShopButton>
                <ShopButton size="small" icon={<ShopIcon path={SI.gift} />} onClick={() => closeAndGo('/coupons')} aria-label={emptyDrawerCouponsActionLabel} title={emptyDrawerCouponsActionLabel}>
                  {t('nav.coupons')}
                </ShopButton>
              </div>
            )}
          />
        ) : null}

        {items.length === 0 && !loadError ? (
          <div className="cart-drawer__empty" data-cart-drawer-empty="true">
            <div className="cart-drawer__emptyPanel">
              <span className="cart-drawer__emptyIcon" aria-hidden="true"><ShopIcon path={SI.shopping} className="cart-drawer__emptyIconGlyph" /></span>
              <div className="cart-drawer__emptyCopy">
                <div>{t('pages.cart.empty')}</div>
                <div className="cart-drawer__emptyHint">{t('pages.cart.emptyHint')}</div>
              </div>
              <div className="cart-drawer__emptyActions" data-cart-drawer-empty-actions="true">
                <ShopButton type="primary" icon={<ShopIcon path={SI.shopping} />} aria-label={emptyDrawerBrowseActionLabel} title={emptyDrawerBrowseActionLabel} onClick={() => closeAndGo('/products')}>
                  {t('pages.cart.browse')}
                </ShopButton>
                <ShopButton icon={<ShopIcon path={SI.gift} />} aria-label={emptyDrawerCouponsActionLabel} title={emptyDrawerCouponsActionLabel} onClick={() => closeAndGo('/coupons')}>
                  {t('nav.coupons')}
                </ShopButton>
                <ShopButton icon={<ShopIcon path={SI.shopping} />} aria-label={emptyDrawerPetFinderActionLabel} title={emptyDrawerPetFinderActionLabel} onClick={() => closeAndGo('/pet-finder')}>
                  {t('nav.petFinder')}
                </ShopButton>
                <ShopButton icon={<ShopIcon path={SI.clock} />} aria-label={emptyDrawerHistoryActionLabel} title={emptyDrawerHistoryActionLabel} onClick={() => closeAndGo('/history')}>
                  {t('nav.history')}
                </ShopButton>
              </div>
            </div>
          </div>
        ) : items.length > 0 ? (
          <div className={`cart-drawer__listWrap${loading ? ' cart-drawer__listWrap--loading' : ''}`}>
            {loading ? (
              <div className="cart-drawer__spinnerOverlay" role="status" aria-live="polite" aria-label={t('common.loading')}>
                <span className="cart-drawer__spinner" aria-hidden="true" />
              </div>
            ) : null}
            <ul className="cart-drawer__list cart-drawer__itemList" role="list">
              {items.map((item) => {
              const itemName = getCartItemName(item);
              const saveActionLabel = `${t('pages.cart.saveForLaterShort')}: ${itemName}`;
              const deleteActionLabel = `${t('common.delete')}: ${itemName}`;
              const productLinkLabel = `${t('pages.productList.viewPick')}: ${itemName}`;
              return (
              <li key={item.id} className="cart-drawer__item">
                <div className="cart-drawer__itemMeta">
                    <img
                      src={getOptimizedImageUrl(resolveCartImage(item.imageUrl), 144)}
                      srcSet={buildResponsiveImageSrcSet(resolveCartImage(item.imageUrl), [96, 144, 192, 288])}
                      sizes="72px"
                      alt={itemName}
                      className="cart-drawer__image"
                      width={72}
                      height={72}
                      loading="lazy"
                      decoding="async"
                      onError={applyCartImageFallback}
                    />
                  <div className="cart-drawer__itemBody">
                    <button type="button" className="cart-drawer__productLink" aria-label={productLinkLabel} title={productLinkLabel} onClick={() => { setOpen(false); navigate(`/products/${item.productId}`); }}>{itemName}</button>
                    <div className="cart-drawer__itemDetails">
                      {!canCheckout(item) ? <ShopTag color="red">{t('pages.cart.unavailable')}</ShopTag> : null}
                      {item.selectedSpecs ? (
                        <div className="cart-drawer__specsRow">
                          <span className="cart-drawer__text cart-drawer__text--secondary">{formatSelectedSpecs(item.selectedSpecs, t, language)}</span>
                          <button
                            type="button"
                            className="cart-drawer__changeOptionBtn"
                            data-cart-drawer-change-option={item.id}
                            aria-label={`${t('components.cartDrawer.changeOption')}: ${itemName}`}
                            title={`${t('components.cartDrawer.changeOption')}: ${itemName}`}
                            disabled={hasStaleCartData || checkoutSubmitting || (optionSwitcherSubmitting && optionSwitcherItem?.id === item.id)}
                            onClick={() => void openOptionSwitcher(item)}
                          >
                            {t('components.cartDrawer.changeOption')}
                          </button>
                        </div>
                      ) : null}
                      {canCheckout(item) && getCartItemLowStockCount(item) !== null ? (
                        <ShopTag color="orange" className="cart-drawer__urgency">
                          {t('pages.cart.lowStockLeft', { count: getCartItemLowStockCount(item) ?? 0 })}
                        </ShopTag>
                      ) : null}
                      <div className="cart-drawer__itemCommerce">
                        <div className="cart-drawer__itemCommerceTop">
                          <span className="cart-drawer__itemPrice commerce-atomic commerce-price-quantity">
                            <span className="cart-drawer__itemUnitPrice commerce-money">{formatMoney(item.price)}</span>
                            <span className="cart-drawer__itemQuantity commerce-quantity">x {item.quantity}</span>
                          </span>
                          <span className="cart-drawer__text cart-drawer__text--strong cart-drawer__lineTotal commerce-money">{formatMoney(getCartLineAmount(item))}</span>
                        </div>
                        <ShopInputNumber
                          min={1}
                          max={getCartQuantityLimit(item.stock)}
                          className="cart-drawer__quantityInput"
                          value={item.quantity}
                          disabled={!isAvailable(item) || hasStaleCartData}
                          status={updatingQuantityIds[item.id] ? 'warning' : ''}
                          aria-label={`${t('common.quantity')}: ${itemName}`}
                          title={`${t('common.quantity')}: ${itemName}`}
                          onChange={(value) => updateQuantity(item, value || 1)}
                        />
                      </div>
                      {updatingQuantityIds[item.id] ? (
                        <span className="cart-drawer__text cart-drawer__text--secondary cart-drawer__syncText">
                          {t('pages.cart.drawerSyncingQuantity', { count: 1 })}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="cart-drawer__itemActions">
                  <ShopButton
                    type="link"
                    className="cart-drawer__itemAction cart-drawer__itemAction--save"
                    icon={<ShopIcon path={SI.clock} />}
                    loading={savingForLaterIds[item.id]}
                    disabled={savingForLaterIds[item.id] || hasStaleCartData}
                    aria-label={saveActionLabel}
                    title={saveActionLabel}
                    onClick={() => saveForLater(item)}
                  >
                    {t('pages.cart.saveForLaterShort')}
                  </ShopButton>
                  <ShopPopconfirm
                    rootClassName='shop-mobile-popup-layer cart-drawer-popconfirm'
                    title={t('pages.cart.deleteConfirm')}
                    onConfirm={() => removeItem(item)}
                    okText={t('common.confirm')}
                    cancelText={t('common.cancel')}
                    okButtonProps={{ danger: true, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                    cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
                  >
                    <ShopButton type="link" danger className="cart-drawer__itemAction cart-drawer__itemAction--delete" icon={<ShopIcon path={SI.delete} />} aria-label={deleteActionLabel} title={deleteActionLabel} disabled={hasStaleCartData}>
                      {t('common.delete')}
                    </ShopButton>
                  </ShopPopconfirm>
                </div>
              </li>
              );
            })}
            </ul>
          </div>
        ) : null}

        {drawerNextAction ? (
          <section className={`cart-drawer__nextAction cart-drawer__nextAction--${drawerNextAction.tone}`} aria-label={t('pages.cart.nextActionEyebrow')}>
            <span className="cart-drawer__nextActionIcon">{drawerNextAction.icon}</span>
            <span className="cart-drawer__nextActionCopy">
              <span className="cart-drawer__text cart-drawer__text--strong">{drawerNextAction.title}</span>
              <span className="cart-drawer__text cart-drawer__text--secondary">{drawerNextAction.text}</span>
            </span>
            {drawerNextAction.tone === 'attention' ? (
              <ShopPopconfirm
                rootClassName='shop-mobile-popup-layer cart-drawer-popconfirm'
                title={t('pages.cart.drawerClearBlockedConfirm', { count: blockedCount })}
                onConfirm={drawerNextAction.onClick}
                okText={t('pages.cart.drawerClearBlocked')}
                cancelText={t('common.cancel')}
                okButtonProps={{ danger: true, 'aria-label': clearBlockedActionLabel, title: clearBlockedActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${clearBlockedActionLabel}`, title: `${t('common.cancel')}: ${clearBlockedActionLabel}` }}
              >
                <ShopButton
                  size="small"
                  aria-label={clearBlockedActionLabel}
                  title={clearBlockedActionLabel}
                  disabled={checkoutSubmitting || hasStaleCartData}
                >
                  {drawerNextAction.label}
                </ShopButton>
              </ShopPopconfirm>
            ) : (
              <ShopButton
                size="small"
                type={drawerNextAction.tone === 'ready' ? 'primary' : 'default'}
                aria-label={`${drawerNextAction.label}: ${drawerNextAction.title}`}
                title={`${drawerNextAction.label}: ${drawerNextAction.title}`}
                onClick={drawerNextAction.onClick}
                disabled={checkoutSubmitting}
              >
                {drawerNextAction.label}
              </ShopButton>
            )}
          </section>
        ) : null}

        {savedForLaterCount > 0 ? (
          <section className="cart-drawer__savedLinkBar" data-cart-drawer-saved-link="true" aria-label={t('pages.cart.savedForLaterLink', { count: savedForLaterCount })}>
            <div className="cart-drawer__savedHeader">
              <ShopButton
                type="link"
                className="cart-drawer__savedLinkButton"
                icon={<ShopIcon path={SI.clock} />}
                aria-expanded={savedForLaterItems.length > 0 ? savedPreviewExpanded : undefined}
                aria-label={t('pages.cart.savedForLaterLink', { count: savedForLaterCount })}
                title={t('pages.cart.savedForLaterLink', { count: savedForLaterCount })}
                onClick={() => {
                  if (savedForLaterItems.length > 0) {
                    setSavedPreviewExpanded((prev) => !prev);
                  } else {
                    closeAndGo('/cart#saved-for-later');
                  }
                }}
              >
                {t('pages.cart.savedForLaterLink', { count: savedForLaterCount })}
              </ShopButton>
              <ShopButton
                type="link"
                size="small"
                className="cart-drawer__savedViewAll"
                onClick={() => closeAndGo('/cart#saved-for-later')}
              >
                {t('home.viewAll')}
              </ShopButton>
            </div>
            {savedPreviewExpanded && savedForLaterItems.length > 0 ? (
              <ul className="cart-drawer__savedPreviewList" data-cart-drawer-saved-preview="true">
                {savedForLaterItems.slice(0, 4).map((savedItem) => {
                  const savedTitle = getCartItemName(savedItem);
                  const savedSpecs = formatSelectedSpecs(savedItem.selectedSpecs);
                  const restoring = Boolean(restoringSavedIds[savedItem.id]);
                  const moveActionLabel = `${t('pages.cart.moveToCart')}: ${savedTitle}`;
                  return (
                    <li key={savedItem.id} className="cart-drawer__savedPreviewItem">
                      <img
                        src={resolveCartImage(savedItem.imageUrl)}
                        alt={savedTitle}
                        className="cart-drawer__savedPreviewThumb"
                        onError={applyCartImageFallback}
                      />
                      <div className="cart-drawer__savedPreviewInfo">
                        <button
                          type="button"
                          className="cart-drawer__savedPreviewName"
                          onClick={() => closeAndGo(`/products/${savedItem.productId}`)}
                        >
                          {savedTitle}
                        </button>
                        <div className="cart-drawer__savedPreviewMeta">
                          <span className="cart-drawer__savedPreviewPrice">{formatMoney(savedItem.price)}</span>
                          {savedSpecs ? <span className="cart-drawer__savedPreviewSpecs">{savedSpecs}</span> : null}
                        </div>
                      </div>
                      <ShopButton
                        size="small"
                        className="cart-drawer__savedRestoreBtn"
                        loading={restoring}
                        disabled={restoring || hasStaleCartData}
                        aria-label={moveActionLabel}
                        title={moveActionLabel}
                        onClick={() => moveSavedItemToCart(savedItem)}
                      >
                        {t('pages.cart.moveToCart')}
                      </ShopButton>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        ) : null}

        {checkoutItems.length > 0 && benefitTarget && !hasStaleCartData ? (
          <div ref={addOnSectionRef} className="cart-drawer__addOnAnchor">
            <Suspense fallback={null}>
              <AddOnAssistant
                cartProductIds={checkoutItems.map((item) => item.productId)}
                remainingAmount={benefitTarget.remainingAmount}
                reason={benefitTarget.reason}
                onAdd={addSuggestedProduct}
              />
            </Suspense>
          </div>
        ) : null}

        {items.length > 0 && expressPaymentChannels.length > 0 ? (
          <details className="cart-drawer__boostPanel">
            <summary>
              <span>
                <span className="cart-drawer__text cart-drawer__text--strong">{t('pages.checkout.expressCheckout')}</span>
                <span className="cart-drawer__text cart-drawer__text--secondary">{expressHint}</span>
              </span>
              {benefitTarget ? <ShopTag color="orange">{t('pages.cart.nextActionFindAddOn')}</ShopTag> : null}
            </summary>
            <div className="cart-drawer__expressWrap">
              <div className="cart-drawer__express cart-drawer__expressCompact">
                {expressPaymentChannels.map((channel) => {
                  const code = channel.code;
                  const paymentLabel = resolvePaymentChannelTitle(channel, t);
                  const expressPaymentActionLabel = `${t('pages.checkout.expressCheckout')}: ${paymentLabel}, ${formatMoney(subtotal)}`;
                  return (
                    <ShopButton
                      key={code}
                      disabled={!drawerReady || checkoutSubmitting}
                      loading={checkoutPaymentSubmitting === code}
                      icon={expressPaymentIcon(code)}
                      aria-label={expressPaymentActionLabel}
                      title={expressPaymentActionLabel}
                      onClick={() => goCheckout(code)}
                    >
                      {paymentLabel}
                    </ShopButton>
                  );
                })}
              </div>
            </div>
          </details>
        ) : null}

        {open && items.length > 0 && !hasStaleCartData ? (
          <Suspense fallback={null}>
            <PetPersonalizedAssistant
              variant="compact"
              excludedProductIds={items.map((item) => item.productId)}
              onAdd={addSuggestedProduct}
            />
          </Suspense>
        ) : null}

        {items.length > 0 ? (
          <section className="cart-drawer__hero">
            {drawerHighlights.map((item) => (
              <article key={item.key} className="cart-drawer__heroStat">
                <strong>{item.title}</strong>
                <span className="commerce-atomic">{item.text}</span>
              </article>
            ))}
          </section>
        ) : null}
      </div>

      <div className="cart-drawer__footer">
        <div className="cart-drawer__footerStack">
          {checkoutItems.length > 0 && !hasStaleCartData ? (
            <div className="cart-drawer__promoBar" data-cart-drawer-promo-pill="true">
              {appliedPromoPreview ? (
                <div className="cart-drawer__promoApplied" role="status" aria-live="polite" data-cart-drawer-promo-applied={appliedPromoPreview.code}>
                  <span className="cart-drawer__promoAppliedText">
                    <ShopIcon path={SI.gift} aria-hidden="true" />
                    <span>
                      {t('components.cartDrawer.promoPreviewApplied', {
                        code: appliedPromoPreview.code,
                        amount: formatMoney(appliedPromoPreview.discountAmount),
                      })}
                    </span>
                    <span className="cart-drawer__promoHint"> · {t('components.cartDrawer.promoPreviewCheckoutHint')}</span>
                  </span>
                  <ShopButton size="small" type="link" onClick={handleRemoveDrawerPromo}>
                    {t('components.cartDrawer.promoPreviewRemove')}
                  </ShopButton>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="cart-drawer__promoPill"
                    aria-expanded={promoPanelExpanded}
                    onClick={() => setPromoPanelExpanded((prev) => !prev)}
                  >
                    <ShopIcon path={SI.gift} aria-hidden="true" />
                    <span className="cart-drawer__promoPillText">
                      {walletCouponsCount > 0
                        ? t('components.cartDrawer.walletCouponsReady', { count: walletCouponsCount })
                        : t('components.cartDrawer.promoPreviewLabel')}
                    </span>
                    <span className="cart-drawer__promoPillAction">{t('components.cartDrawer.promoPreviewApply')}</span>
                  </button>
                  {walletCouponChips.length > 0 ? (
                    <div
                      className="cart-drawer__walletChips"
                      role="group"
                      aria-label={t('components.cartDrawer.walletCouponsReady', { count: walletCouponsCount })}
                      data-cart-drawer-wallet-chips="true"
                    >
                      {walletCouponChips.map((chip) => {
                        const chipLabel = t('components.cartDrawer.walletChipApply', { code: chip.code });
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            className="cart-drawer__walletChip"
                            data-cart-drawer-wallet-chip={chip.code}
                            aria-label={chipLabel}
                            title={chip.name ? `${chipLabel} — ${chip.name}` : chipLabel}
                            disabled={promoApplying || hasStaleCartData}
                            onClick={() => void handleApplyDrawerPromo(chip.code)}
                          >
                            <ShopIcon path={SI.gift} aria-hidden="true" />
                            <span>{chipLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                  {promoPanelExpanded ? (
                    <form
                      className="cart-drawer__promoForm"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void handleApplyDrawerPromo();
                      }}
                    >
                      <input
                        type="text"
                        className="cart-drawer__promoInput"
                        value={promoCodeInput}
                        maxLength={64}
                        placeholder={t('components.cartDrawer.promoPreviewPlaceholder')}
                        aria-label={t('components.cartDrawer.promoPreviewLabel')}
                        disabled={promoApplying}
                        onChange={(event) => {
                          setPromoCodeInput(event.target.value);
                          if (promoErrorMessage) setPromoErrorMessage(null);
                        }}
                      />
                      <ShopButton
                        size="small"
                        type="primary"
                        htmlType="submit"
                        loading={promoApplying}
                        disabled={promoApplying || !promoCodeInput.trim()}
                      >
                        {t('components.cartDrawer.promoPreviewApply')}
                      </ShopButton>
                    </form>
                  ) : null}
                  {promoErrorMessage ? (
                    <p className="cart-drawer__promoError" role="alert">{promoErrorMessage}</p>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          <div className="cart-drawer__subtotal">
            <span className="cart-drawer__text">{t('common.subtotal')}</span>
            <span className="cart-drawer__text cart-drawer__text--strong commerce-money">
              {formatMoney(netSubtotal)}
            </span>
          </div>
          {isNonBaseCurrency(currency) && checkoutItems.length > 0 ? (
            <p
              className="cart-drawer__mxnDisclosure"
              data-cart-drawer-mxn-disclosure="true"
              role="note"
            >
              <ShopIcon path={SI.global} aria-hidden="true" />
              <span>
                {t('pages.cart.mxnBillingDisclosure', {
                  currency,
                  amount: formatMarketMoney(netSubtotal, 'MXN'),
                })}
              </span>
            </p>
          ) : null}
          <div className="cart-drawer__footerActions">
            <ShopButton
              type="primary"
              block
              size="large"
              className="cart-drawer__checkoutButton"
              onClick={() => goCheckout()}
              aria-label={checkoutDrawerActionLabel}
              title={checkoutDrawerActionLabel}
              loading={checkoutPaymentSubmitting === 'standard'}
              disabled={checkoutItems.length === 0 || checkoutSubmitting || hasStaleCartData}
            >
              {checkoutSubmitting && hasPendingQuantityUpdates ? t('pages.cart.checkoutSyncing') : t('pages.cart.checkout')}
            </ShopButton>
            <ShopButton block className="cart-drawer__fullCartButton" aria-label={fullCartActionLabel} title={fullCartActionLabel} onClick={() => { setOpen(false); navigate('/cart'); }}>
              {t('pages.cart.viewFullCart')}
            </ShopButton>
          </div>
          <div className="cart-drawer__trustRow" aria-label={t('pages.checkout.trustSecureTitle')}>
            <span><ShopIcon path={SI.checkCircle} /> {t('pages.checkout.trustSecureTitle')}</span>
            <span><ShopIcon path={SI.shopping} /> {t('pages.productDetail.trustShippingTitle')}</span>
            <span><ShopIcon path={SI.clock} /> {t('pages.productDetail.trustReturnsTitle')}</span>
          </div>
          <span className="cart-drawer__text cart-drawer__text--secondary cart-drawer__footerHint">
            {t('pages.cart.drawerFooterHint')}
          </span>
        </div>
      </div>
    </ShopDrawer>
    <ShopModal
      open={Boolean(optionSwitcherItem)}
      title={t('components.cartDrawer.changeOptionTitle')}
      ariaLabel={t('components.cartDrawer.changeOptionTitle')}
      closeLabel={t('common.close', { defaultValue: 'Close' })}
      onClose={closeOptionSwitcher}
      rootClassName="cart-drawer__optionModalRoot"
      className="cart-drawer__optionModal"
      footer={(
        <div className="cart-drawer__optionModalFooter">
          <ShopButton onClick={closeOptionSwitcher} disabled={optionSwitcherSubmitting}>
            {t('common.cancel')}
          </ShopButton>
          <ShopButton
            type="primary"
            loading={optionSwitcherSubmitting}
            disabled={optionSwitcherLoading || optionSwitcherSubmitting || !optionPreview || optionPreview.insufficient}
            onClick={() => void confirmOptionSwitch()}
          >
            {t('components.cartDrawer.changeOptionConfirm')}
          </ShopButton>
        </div>
      )}
    >
      <div className="cart-drawer__optionModalBody" data-cart-drawer-option-modal="true">
        {optionSwitcherItem ? (
          <p className="cart-drawer__optionModalProduct">{getCartItemName(optionSwitcherItem)}</p>
        ) : null}
        {optionSwitcherLoading ? (
          <p className="cart-drawer__text cart-drawer__text--secondary" role="status">{t('common.loading')}</p>
        ) : (
          optionSwitcherGroups.map((group) => (
            <div key={group.name} className="cart-drawer__optionGroup" role="group" aria-label={getLocalizedOptionLabel(group.name, language)}>
              <span className="cart-drawer__optionGroupLabel">{getLocalizedOptionLabel(group.name, language)}</span>
              <div className="cart-drawer__optionPills">
                {group.values.map((value) => {
                  const stockState = getOptionValueStockState(optionSwitcherVariants, {}, group.name, value);
                  const disabled = stockState === 'unavailable' || stockState === 'out-of-stock';
                  const selected = optionSwitcherOptions[group.name] === value;
                  const valueLabel = getLocalizedOptionLabel(value, language);
                  return (
                    <button
                      key={value}
                      type="button"
                      className={`cart-drawer__optionPill${selected ? ' cart-drawer__optionPill--selected' : ''}`}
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
          <p className="cart-drawer__promoError" role="alert">{optionSwitcherError}</p>
        ) : null}
      </div>
    </ShopModal>
    </>
  );
};

export default CartDrawer;
