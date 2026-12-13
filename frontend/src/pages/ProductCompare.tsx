import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cartApi, createApiAbortController, productApi } from '../api';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useMarket } from '../hooks/useMarket';
import type { ProductPublic as Product } from '../types';
import { copyTextWithFallback } from '../utils/clipboard';
import { addGuestCartItem } from '../utils/guestCart';
import { localizeProduct } from '../utils/localizedProduct';
import {
  addCompareProduct,
  clearCompareProducts,
  MAX_COMPARE_ITEMS,
  readCompareProductIds,
  removeCompareProduct,
} from '../utils/productCompare';
import {
  getCachedActiveStockAlerts,
  isStockAlertAuthenticated,
  loadActiveStockAlertIds,
  readStockAlerts,
  STOCK_ALERTS_UPDATED_EVENT,
  subscribeStockAlert,
  unsubscribeStockAlert,
  type StockAlertsUpdatedEventDetail,
} from '../utils/stockAlerts';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';
import { dispatchDomEvent } from '../utils/domEvents';
import { getLocalStorageItem } from '../utils/safeStorage';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  buildCompareDecision,
  getPrice,
  resolveCompareImage,
} from './productCompareHelpers';
import {
  ProductCompareMainPanels,
  type ProductComparePanelsProps,
} from './productComparePanels';
import './ProductCompare.css';

export {
  buildCompareDecision,
  buildCompareDifferenceSignals,
  collectCompareSpecKeys,
  compareImageFallback,
  getPrice,
  getSpecValue,
  isHiddenSpecKey,
  normalizeSpecValue,
  resolveCompareImage,
  valuesDiffer,
} from './productCompareHelpers';

const parseCompareIdsFromSearch = (searchParams: URLSearchParams): number[] => {
  const raw = searchParams.get('ids');
  if (!raw) return [];
  const parsed: number[] = [];
  const seen = new Set<number>();
  for (const token of raw.split(',')) {
    const id = Number(token.trim());
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
    if (parsed.length >= MAX_COMPARE_ITEMS) break;
    seen.add(id);
    parsed.push(id);
  }
  return parsed;
};

const buildShareableCompareUrl = (ids: number[]): string => {
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const query = ids.length > 0 ? `?ids=${ids.join(',')}` : '';
  return `${origin}/compare${query}`;
};

const ProductCompare: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t, language } = useLanguage();
  usePageTitle(t('pages.compare.title'));
  useDocumentMeta({
    title: t('pages.compare.title'),
    description: t('common.siteDescription'),
    path: '/compare',
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });
  const { formatMoney } = useMarket();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [compareLoadError, setCompareLoadError] = useState(false);
  const [compareLoadAttemptCount, setCompareLoadAttemptCount] = useState(0);
  const [showOnlyDifferences, setShowOnlyDifferences] = useState(false);
  const [addingProductIds, setAddingProductIds] = useState<Set<number>>(() => new Set());
  const [addingDirectReady, setAddingDirectReady] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [alertedProductIds, setAlertedProductIds] = useState<Set<number>>(() => {
    const ids = new Set<number>();
    if (isStockAlertAuthenticated()) {
      const cached = getCachedActiveStockAlerts();
      if (cached) {
        cached.forEach((alert) => ids.add(alert.productId));
        return ids;
      }
    }
    readStockAlerts().forEach((alert) => ids.add(alert.productId));
    return ids;
  });
  const [togglingAlertProductIds, setTogglingAlertProductIds] = useState<Set<number>>(() => new Set());
  const compareCopy = useMemo(() => ({
    detailDifferences: t('pages.compare.detailDifferences'),
    different: t('pages.compare.different'),
    missing: t('pages.compare.missing'),
    noDifferences: t('pages.compare.noDifferences'),
    onlyDifferent: t('pages.compare.onlyDifferent'),
    summary: (count: number) => t('pages.compare.summary', { count }),
  }), [t]);
  const compareProductName = useCallback((product: Product) =>
    (product.name || '').trim() || t('pages.profile.productFallback', { id: product.id }), [t]);

  const mountedRef = useRef(true);
  const compareFetchSeqRef = useRef(0);
  const compareAbortRef = useRef<AbortController | null>(null);
  const pruningStaleIdsRef = useRef(false);
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  const lastSyncedUrlIdsRef = useRef<string | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const inFlightCartProductIds = useRef(new Set<number>());
  const inFlightAlertProductIds = useRef(new Set<number>());
  const compareCartAbortControllersRef = useRef(new Map<number, AbortController>());
  const compareBulkCartAbortRef = useRef<AbortController | null>(null);
  const addingDirectReadyRef = useRef(false);

  const syncCompareUrl = useCallback((ids: number[]) => {
    const nextParam = ids.join(',');
    lastSyncedUrlIdsRef.current = nextParam;
    const currentParam = searchParamsRef.current.get('ids') || '';
    if (currentParam === nextParam) return;
    const otherParams = new URLSearchParams(searchParamsRef.current);
    otherParams.delete('ids');
    const rest = otherParams.toString();
    const queryParts = [nextParam ? `ids=${nextParam}` : '', rest].filter(Boolean);
    navigate({ search: queryParts.length > 0 ? `?${queryParts.join('&')}` : '' }, { replace: true });
  }, [navigate]);

  const hydrateStorageFromUrlIfNeeded = useCallback(() => {
    const rawUrlParam = searchParamsRef.current.get('ids') || '';
    if (!rawUrlParam || lastSyncedUrlIdsRef.current === rawUrlParam) return;
    const urlIds = parseCompareIdsFromSearch(searchParamsRef.current);
    lastSyncedUrlIdsRef.current = urlIds.join(',');
    if (urlIds.length === 0) return;
    const currentStorageIds = readCompareProductIds();
    const isSame = currentStorageIds.length === urlIds.length
      && currentStorageIds.every((id, index) => id === urlIds[index]);
    if (isSame) return;
    pruningStaleIdsRef.current = true;
    try {
      clearCompareProducts();
      urlIds.forEach((id) => addCompareProduct({ id }));
    } finally {
      pruningStaleIdsRef.current = false;
    }
  }, []);

  const fetchComparedProducts = useCallback(async () => {
    if (!mountedRef.current) return;
    hydrateStorageFromUrlIfNeeded();
    compareAbortRef.current?.abort();
    const requestSeq = compareFetchSeqRef.current + 1;
    compareFetchSeqRef.current = requestSeq;
    const abortController = createApiAbortController();
    compareAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && compareFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    const ids = readCompareProductIds();
    setCompareLoadAttemptCount(ids.length);
    if (ids.length === 0) {
      if (!isCurrentRequest()) return;
      setProducts([]);
      setCompareLoadError(false);
      syncCompareUrl([]);
      if (compareAbortRef.current === abortController) compareAbortRef.current = null;
      return;
    }
    try {
      setLoading(true);
      const response = await productApi.getByIds(ids, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      const nextProducts = response.data.map((product) => localizeProduct(product, language));
      const nextProductIds = new Set(nextProducts.map((product) => product.id));
      const staleIds = ids.filter((id) => !nextProductIds.has(id));
      if (staleIds.length > 0) {
        pruningStaleIdsRef.current = true;
        try {
          staleIds.forEach((id) => removeCompareProduct(id));
        } finally {
          pruningStaleIdsRef.current = false;
        }
      }
      setProducts(nextProducts);
      setCompareLoadError(false);
      syncCompareUrl(nextProducts.map((product) => product.id));
    } catch (error) {
      // Superseded and aborted fetches are expected during rapid navigation, so
      // they must not be reported as page errors.
      if (!isCurrentRequest()) return;
      reportNonBlockingError('ProductCompare.fetchComparedProducts', error);
      setCompareLoadError(true);
      announceAccessibleMessage(t('pages.compare.loadFailed'), 'error');
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (compareAbortRef.current === abortController) {
        compareAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLoading(false);
      }
    }
  }, [hydrateStorageFromUrlIfNeeded, language, syncCompareUrl, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      compareFetchSeqRef.current += 1;
      compareAbortRef.current?.abort();
      compareAbortRef.current = null;
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
        copyFeedbackTimerRef.current = null;
      }
      inFlightCartProductIds.current.clear();
      inFlightAlertProductIds.current.clear();
      compareCartAbortControllersRef.current.forEach((controller) => controller.abort());
      compareCartAbortControllersRef.current.clear();
      compareBulkCartAbortRef.current?.abort();
      compareBulkCartAbortRef.current = null;
      addingDirectReadyRef.current = false;
    };
  }, []);

  const urlIdsQuery = searchParams.get('ids') || '';
  useEffect(() => {
    if (lastSyncedUrlIdsRef.current !== null && urlIdsQuery && lastSyncedUrlIdsRef.current !== urlIdsQuery) {
      void fetchComparedProducts();
    }
  }, [fetchComparedProducts, urlIdsQuery]);

  useEffect(() => {
    fetchComparedProducts();
    const refreshComparedProducts = () => {
      if (pruningStaleIdsRef.current) return;
      fetchComparedProducts();
    };
    const refreshComparedProductsFromStorage = (event: StorageEvent) => {
      if (event.key === 'shop-product-compare') {
        fetchComparedProducts();
      }
    };
    window.addEventListener('shop:compare-updated', refreshComparedProducts);
    window.addEventListener('storage', refreshComparedProductsFromStorage);
    return () => {
      window.removeEventListener('shop:compare-updated', refreshComparedProducts);
      window.removeEventListener('storage', refreshComparedProductsFromStorage);
    };
  }, [fetchComparedProducts]);

  useEffect(() => {
    let disposed = false;
    let activeAbort: AbortController | null = null;
    let lastToken = String(getLocalStorageItem('token') || '').trim();
    const hydrateAccountAlerts = () => {
      activeAbort?.abort();
      activeAbort = null;
      if (!isStockAlertAuthenticated()) {
        setAlertedProductIds(new Set(readStockAlerts().map((alert) => alert.productId)));
        return;
      }
      const abortController = createApiAbortController();
      activeAbort = abortController;
      void loadActiveStockAlertIds({ signal: abortController.signal })
        .then((ids) => {
          if (!disposed && mountedRef.current && !abortController.signal.aborted) {
            setAlertedProductIds(new Set(ids));
          }
        })
        .catch((error) => {
          if (!disposed && !abortController.signal.aborted) {
            reportNonBlockingError('ProductCompare.loadStockAlerts', error);
          }
        })
        .finally(() => {
          if (activeAbort === abortController) activeAbort = null;
        });
    };
    const syncAlerts = (event?: Event) => {
      if (disposed || !mountedRef.current) return;
      const detail = (event as CustomEvent<StockAlertsUpdatedEventDetail | undefined>)?.detail;
      if (detail && Array.isArray(detail.productIds)) {
        setAlertedProductIds(new Set(detail.productIds));
        return;
      }
      if (isStockAlertAuthenticated()) {
        const cached = getCachedActiveStockAlerts();
        if (cached) {
          setAlertedProductIds(new Set(cached.map((alert) => alert.productId)));
        }
        return;
      }
      setAlertedProductIds(new Set(readStockAlerts().map((alert) => alert.productId)));
    };
    const handleAuthSessionChanged = (force = false) => {
      if (disposed || !mountedRef.current) return;
      const nextToken = String(getLocalStorageItem('token') || '').trim();
      if (!force && nextToken === lastToken) return;
      lastToken = nextToken;
      hydrateAccountAlerts();
    };
    const onAuthSessionChanged = () => {
      handleAuthSessionChanged();
    };
    const handleStorage = (event: StorageEvent) => {
      if (disposed || !mountedRef.current) return;
      if (event.key === null || AUTH_SESSION_STORAGE_KEYS.includes(event.key)) {
        handleAuthSessionChanged(event.key === null);
        return;
      }
      if (event.key === 'shop-stock-alerts') {
        syncAlerts();
      }
    };
    if (isStockAlertAuthenticated()) {
      hydrateAccountAlerts();
    }
    window.addEventListener(STOCK_ALERTS_UPDATED_EVENT, syncAlerts);
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);
    window.addEventListener('storage', handleStorage);
    return () => {
      disposed = true;
      activeAbort?.abort();
      activeAbort = null;
      window.removeEventListener(STOCK_ALERTS_UPDATED_EVENT, syncAlerts);
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const compareProductMetrics = useMemo(() => {
    const comparedIds: number[] = [];
    const directReadyProducts: Product[] = [];
    products.forEach((product) => {
      comparedIds.push(product.id);
      if (
        (product.status === undefined || product.status === 'ACTIVE')
        && (product.stock === undefined || product.stock > 0)
        && !hasPendingPurchaseChoice(product)
      ) {
        directReadyProducts.push(product);
      }
    });
    return { comparedIds, directReadyProducts };
  }, [products]);
  const { comparedIds, directReadyProducts } = compareProductMetrics;
  const compareDecision = useMemo(() => buildCompareDecision(products), [products]);
  const compareActionsDisabled = compareLoadError;

  const removeProduct = (productId: number) => {
    if (!mountedRef.current) return;
    const nextIds = removeCompareProduct(productId);
    setProducts((current) => current.filter((product) => product.id !== productId));
    syncCompareUrl(nextIds);
  };

  const clearAll = () => {
    if (!mountedRef.current) return;
    clearCompareProducts();
    setProducts([]);
    setCompareLoadAttemptCount(0);
    setCompareLoadError(false);
    syncCompareUrl([]);
  };

  const copyCompareLink = async () => {
    if (!mountedRef.current) return;
    const idsToShare = comparedIds.length > 0 ? comparedIds : readCompareProductIds();
    if (idsToShare.length === 0) return;
    const shareUrl = buildShareableCompareUrl(idsToShare);
    const copied = await copyTextWithFallback(shareUrl);
    if (!mountedRef.current) return;
    if (copied) {
      setLinkCopied(true);
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        copyFeedbackTimerRef.current = null;
        if (mountedRef.current) setLinkCopied(false);
      }, 2200);
      announceAccessibleMessage(t('pages.compare.linkCopied'), 'success');
    } else {
      announceAccessibleMessage(t('pages.compare.linkCopyFailed'), 'error');
    }
  };

  const addToCart = async (product: Product) => {
    if (!mountedRef.current || inFlightCartProductIds.current.has(product.id)) return;
    if (compareActionsDisabled) {
      announceAccessibleMessage(t('pages.compare.staleDataWarning'), 'warning');
      return;
    }
    if (product.status !== undefined && product.status !== 'ACTIVE') {
      announceAccessibleMessage(t('pages.cart.unavailable'), 'warning');
      return;
    }
    if (product.stock !== undefined && product.stock <= 0) {
      announceAccessibleMessage(t('pages.productDetail.insufficientStock'), 'error');
      return;
    }
    if (hasPendingPurchaseChoice(product)) {
      navigate(`/products/${product.id}`);
      return;
    }
    inFlightCartProductIds.current.add(product.id);
    setAddingProductIds((current) => {
      const next = new Set(current);
      next.add(product.id);
      return next;
    });
    const token = getLocalStorageItem('token');
    const abortController = createApiAbortController();
    compareCartAbortControllersRef.current.set(product.id, abortController);
    try {
      if (token) {
        await cartApi.addItem(0, product.id, 1, undefined, { signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted) return;
        dispatchDomEvent('shop:cart-updated');
      } else {
        const addedItem = addGuestCartItem({ ...product, imageUrl: resolveCompareImage(product.imageUrl) }, 1, undefined, getPrice(product));
        if (!addedItem) return;
      }
      if (!mountedRef.current || abortController.signal.aborted) return;
      announceAccessibleMessage(t('messages.addCartSuccess'), 'success');
      dispatchDomEvent('shop:open-cart');
    } catch (error) {
      if (mountedRef.current && !abortController.signal.aborted) {
        reportNonBlockingError('ProductCompare.addToCart', error);
        announceAccessibleMessage(t('messages.addFailed'), 'error');
      }
    } finally {
      inFlightCartProductIds.current.delete(product.id);
      if (compareCartAbortControllersRef.current.get(product.id) === abortController) {
        compareCartAbortControllersRef.current.delete(product.id);
      }
      if (mountedRef.current) {
        setAddingProductIds((current) => {
          const next = new Set(current);
          next.delete(product.id);
          return next;
        });
      }
    }
  };

  const toggleStockAlert = async (product: Product) => {
    if (!mountedRef.current || inFlightAlertProductIds.current.has(product.id)) return;
    if (compareActionsDisabled) {
      announceAccessibleMessage(t('pages.compare.staleDataWarning'), 'warning');
      return;
    }
    inFlightAlertProductIds.current.add(product.id);
    setTogglingAlertProductIds((current) => {
      const next = new Set(current);
      next.add(product.id);
      return next;
    });
    const alreadyAlerted = alertedProductIds.has(product.id);
    try {
      if (alreadyAlerted) {
        await unsubscribeStockAlert(product.id);
        if (!mountedRef.current) return;
        setAlertedProductIds((current) => {
          const next = new Set(current);
          next.delete(product.id);
          return next;
        });
        announceAccessibleMessage(t('pages.compare.notifyRemoved'), 'success');
      } else {
        const result = await subscribeStockAlert(product);
        if (!mountedRef.current) return;
        if (result.status !== 'invalid') {
          setAlertedProductIds((current) => {
            const next = new Set(current);
            next.add(product.id);
            return next;
          });
          announceAccessibleMessage(
            result.status === 'exists' ? t('pages.stockAlerts.exists') : t('pages.compare.notifyAdded'),
            'success',
          );
        }
      }
    } catch (error) {
      if (mountedRef.current) {
        reportNonBlockingError('ProductCompare.toggleStockAlert', error);
        announceAccessibleMessage(getApiErrorMessage(error, t('messages.operationFailed'), language), 'error');
      }
    } finally {
      inFlightAlertProductIds.current.delete(product.id);
      if (mountedRef.current) {
        setTogglingAlertProductIds((current) => {
          const next = new Set(current);
          next.delete(product.id);
          return next;
        });
      }
    }
  };

  const addDirectReadyProductsToCart = async () => {
    if (!mountedRef.current || addingDirectReadyRef.current) return;
    if (compareActionsDisabled) {
      announceAccessibleMessage(t('pages.compare.staleDataWarning'), 'warning');
      return;
    }
    if (directReadyProducts.length === 0) {
      announceAccessibleMessage(t('pages.compare.recommendationEmpty'), 'info');
      return;
    }
    const productsToAdd = directReadyProducts.filter((product) => !inFlightCartProductIds.current.has(product.id));
    if (productsToAdd.length === 0) return;
    addingDirectReadyRef.current = true;
    setAddingDirectReady(true);
    productsToAdd.forEach((product) => inFlightCartProductIds.current.add(product.id));
    setAddingProductIds((current) => {
      const next = new Set(current);
      productsToAdd.forEach((product) => next.add(product.id));
      return next;
    });
    const token = getLocalStorageItem('token');
    const abortController = createApiAbortController();
    compareBulkCartAbortRef.current = abortController;
    try {
      if (token) {
        const results = await allSettledWithConcurrency(
          productsToAdd,
          (product) => cartApi.addItem(0, product.id, 1, undefined, { signal: abortController.signal }),
        );
        if (!mountedRef.current || abortController.signal.aborted) return;
        const added = results.filter((result) => result.status === 'fulfilled').length;
        if (added === 0) {
          announceAccessibleMessage(t('messages.addFailed'), 'error');
          return;
        }
        dispatchDomEvent('shop:cart-updated');
        announceAccessibleMessage(t('pages.wishlist.addedAllToCart', { count: added }), 'success');
      } else {
        productsToAdd.forEach((product) => {
          const addedItem = addGuestCartItem({ ...product, imageUrl: resolveCompareImage(product.imageUrl) }, 1, undefined, getPrice(product));
          if (!addedItem) return;
        });
        if (!mountedRef.current || abortController.signal.aborted) return;
        announceAccessibleMessage(t('pages.wishlist.addedAllToCart', { count: productsToAdd.length }), 'success');
      }
      if (!mountedRef.current || abortController.signal.aborted) return;
      dispatchDomEvent('shop:open-cart');
    } catch (error) {
      if (mountedRef.current && !abortController.signal.aborted) {
        reportNonBlockingError('ProductCompare.addDirectReadyProductsToCart', error);
        announceAccessibleMessage(t('messages.addFailed'), 'error');
      }
    } finally {
      productsToAdd.forEach((product) => inFlightCartProductIds.current.delete(product.id));
      if (compareBulkCartAbortRef.current === abortController) compareBulkCartAbortRef.current = null;
      addingDirectReadyRef.current = false;
      if (mountedRef.current) {
        setAddingDirectReady(false);
        setAddingProductIds((current) => {
          const next = new Set(current);
          productsToAdd.forEach((product) => next.delete(product.id));
          return next;
        });
      }
    }
  };

  const compareAddAllActionLabel = t('pages.compare.addReady', { count: directReadyProducts.length });
  const selectedCompareCount = compareLoadError && products.length === 0 ? compareLoadAttemptCount : comparedIds.length;
  const compareAddMoreActionLabel = `${t('pages.compare.addMore')}: ${selectedCompareCount}`;
  const compareClearActionLabel = `${t('pages.compare.clear')}: ${products.length}`;
  const compareCopyLinkActionLabel = t('pages.compare.copyLink');
  const compareBrowseActionLabel = t('pages.compare.browse');
  // differentRows length is computed in panels for toggle label copy; keep original label text using onlyDifferent key
  const compareAttributeHeader = t('pages.compare.attribute');
  const tableMinWidth = 150 + products.length * 240;

  const panelProps: ProductComparePanelsProps = {
    t,
    navigate,
    formatMoney,
    products,
    loading,
    compareLoadError,
    compareLoadAttemptCount,
    showOnlyDifferences,
    setShowOnlyDifferences,
    compareCopy,
    compareProductName,
    compareDecision,
    compareActionsDisabled,
    directReadyProducts,
    comparedIds,
    fetchComparedProducts,
    removeProduct,
    clearAll,
    copyCompareLink,
    linkCopied,
    addToCart,
    addDirectReadyProductsToCart,
    addingProductIds,
    addingDirectReady,
    alertedProductIds,
    togglingAlertProductIds,
    toggleStockAlert,
    compareAddAllActionLabel,
    selectedCompareCount,
    compareAddMoreActionLabel,
    compareClearActionLabel,
    compareCopyLinkActionLabel,
    compareBrowseActionLabel,
    compareAttributeHeader,
    tableMinWidth,
  };

  return <ProductCompareMainPanels {...panelProps} />;
};

export default ProductCompare;
