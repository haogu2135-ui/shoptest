import React, { useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { useNavigate } from 'react-router-dom';
import { cartApi, createApiAbortController, productApi, stockAlertApi } from '../api';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useMarket } from '../hooks/useMarket';
import type { ProductPublic as Product, StockAlert, StockAlertSummaryResponse } from '../types';
import { addGuestCartItem } from '../utils/guestCart';
import {
  clearStockAlerts,
  getCachedActiveStockAlerts,
  readStockAlerts,
  setActiveStockAlertCache,
  STOCK_ALERTS_UPDATED_EVENT,
  syncGuestStockAlertsToAccount,
  unsubscribeStockAlert,
  type StockAlertsUpdatedEventDetail,
} from '../utils/stockAlerts';
import { localizeProduct } from '../utils/localizedProduct';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';
import { dispatchDomEvent } from '../utils/domEvents';
import { getLocalStorageItem } from '../utils/safeStorage';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { getApiErrorMessage } from '../utils/apiError';
import {
  buildStockAlertAssistantSubtitle,
  buildStockAlertMobileNextActionStatus,
  buildStockAlertsActionLabels,
  buildStockAlertsPanelProps,
  deriveStockAlertInsights,
  filterStockAlertItems,
  maskStaleStockAlertInsights,
  resolveStockAlertImage,
  resolveStockAlertNextActionDescriptor,
  stockAlertProductName as resolveStockAlertProductName,
  type StockAlertEntry,
  type StockAlertFilter,
} from './stockAlertsHelpers';
import {
  StockAlertsMainPanels,
  type StockAlertsNextAction,
  type StockAlertsPanelsProps,
} from './stockAlertsPanels';
import './StockAlerts.css';

const StockAlerts: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  usePageTitle(t('pages.stockAlerts.title'));
  useDocumentMeta({
    title: t('pages.stockAlerts.title'),
    description: t('common.siteDescription'),
    path: '/stock-alerts',
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });
  const { formatMoney } = useMarket();
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => Boolean(getLocalStorageItem('token')));
  const authTokenRef = useRef(String(getLocalStorageItem('token') || '').trim());
  const [alerts, setAlerts] = useState<StockAlertEntry[]>(() => readStockAlerts());
  const [backendSynced, setBackendSynced] = useState(false);
  const [products, setProducts] = useState<Record<number, Product>>({});
  const [alertsLoading, setAlertsLoading] = useState<boolean>(() => Boolean(getLocalStorageItem('token')));
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [addingReady, setAddingReady] = useState(false);
  const [clearingNotified, setClearingNotified] = useState(false);
  const [alertFilter, setAlertFilter] = useState<StockAlertFilter>('all');
  const [serverSummary, setServerSummary] = useState<StockAlertSummaryResponse | null>(null);
  const [addingProductIds, setAddingProductIds] = useState<Set<number>>(() => new Set());
  const inFlightCartProductIds = useRef(new Set<number>());
  const stockAlertCartAbortControllersRef = useRef(new Map<number, AbortController>());
  const addingReadyRef = useRef(false);
  const productFetchSeqRef = useRef(0);
  const productFetchAbortRef = useRef<AbortController | null>(null);
  const backendSyncAbortRef = useRef<AbortController | null>(null);
  const internalAlertMutationRef = useRef(false);
  const mountedRef = useRef(true);
  const stockAlertProductName = (
    item: { productId: number; productName?: string; product?: Pick<Product, 'id' | 'name'> },
  ) => resolveStockAlertProductName(item, t);

  const mapBackendAlertToEntry = (item: StockAlert): StockAlertEntry => {
    const parsedTime = item.createdAt ? new Date(item.createdAt).getTime() : Number.NaN;
    return {
      productId: item.productId,
      productName: String(item.productName || '').trim(),
      imageUrl: item.imageUrl,
      createdAt: Number.isFinite(parsedTime) ? String(item.createdAt) : new Date().toISOString(),
      status: item.status,
      notifiedAt: item.notifiedAt ?? null,
    };
  };

  useEffect(() => {
    const refresh = (event?: Event) => {
      if (!mountedRef.current) return;
      const detail = (event as CustomEvent<StockAlertsUpdatedEventDetail | undefined>)?.detail;
      if (!getLocalStorageItem('token')) {
        setAlerts(readStockAlerts());
        return;
      }
      // Skip redundant backend reloads when our own sync/remote/clear mutations emit the event.
      if (detail?.source === 'sync' || detail?.source === 'remote' || detail?.source === 'clear') {
        if (internalAlertMutationRef.current) return;
        if (detail.source === 'clear') {
          setAlerts([]);
          setProducts({});
          return;
        }
        const cached = getCachedActiveStockAlerts();
        if (cached) {
          setAlerts(cached.map(mapBackendAlertToEntry));
        }
        return;
      }
      setReloadKey((value) => value + 1);
    };
    const handleAuthSessionChanged = (force = false) => {
      if (!mountedRef.current) return;
      const nextToken = String(getLocalStorageItem('token') || '').trim();
      if (!force && nextToken === authTokenRef.current) return;
      const prevToken = authTokenRef.current;
      authTokenRef.current = nextToken;
      const nextAuthenticated = Boolean(nextToken);
      setIsAuthenticated(nextAuthenticated);
      if (!nextAuthenticated) {
        backendSyncAbortRef.current?.abort();
        backendSyncAbortRef.current = null;
        setBackendSynced(false);
        setAlertsLoading(false);
        setLoadError('');
        setAlerts(readStockAlerts());
        return;
      }
      if (prevToken && prevToken !== nextToken) {
        setBackendSynced(false);
        setAlertsLoading(true);
        setReloadKey((value) => value + 1);
      }
    };
    const onAuthSessionChanged = () => {
      handleAuthSessionChanged();
    };
    const refreshFromStorage = (event: StorageEvent) => {
      if (event.key === null || AUTH_SESSION_STORAGE_KEYS.includes(event.key)) {
        handleAuthSessionChanged(event.key === null);
        return;
      }
      if (event.key === 'shop-stock-alerts') {
        refresh();
      }
    };
    window.addEventListener(STOCK_ALERTS_UPDATED_EVENT, refresh);
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);
    window.addEventListener('storage', refreshFromStorage);
    return () => {
      window.removeEventListener(STOCK_ALERTS_UPDATED_EVENT, refresh);
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);
      window.removeEventListener('storage', refreshFromStorage);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      productFetchSeqRef.current += 1;
      productFetchAbortRef.current?.abort();
      productFetchAbortRef.current = null;
      backendSyncAbortRef.current?.abort();
      backendSyncAbortRef.current = null;
      stockAlertCartAbortControllersRef.current.forEach((controller) => controller.abort());
      stockAlertCartAbortControllersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setBackendSynced(false);
      setAlertsLoading(false);
      return;
    }
    const abortController = createApiAbortController();
    backendSyncAbortRef.current?.abort();
    backendSyncAbortRef.current = abortController;
    const syncAccountAlerts = async () => {
      setAlertsLoading(true);
      internalAlertMutationRef.current = true;
      try {
        const serverAlerts = await syncGuestStockAlertsToAccount({ signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted) return;
        const mappedAlerts = serverAlerts.map(mapBackendAlertToEntry);
        setAlerts(mappedAlerts);
        setBackendSynced(true);
        setLoadError('');
        if (typeof stockAlertApi?.getSummary === 'function') {
          void stockAlertApi.getSummary({ signal: abortController.signal })
            .then((summaryRes) => {
              if (!mountedRef.current || abortController.signal.aborted) return;
              if (summaryRes?.data) setServerSummary(summaryRes.data);
            })
            .catch((_summaryError: unknown) => {
              if (!abortController.signal.aborted && mountedRef.current) setServerSummary(null);
            });
        }
        if (mappedAlerts.length > 0) {
          setLoading(true);
        }
      } catch (error: unknown) {
        if (!mountedRef.current || abortController.signal.aborted) return;
        const localizedError = getApiErrorMessage(error, t('pages.stockAlerts.loadFailed'), language);
        setLoadError(localizedError);
      } finally {
        internalAlertMutationRef.current = false;
        if (backendSyncAbortRef.current === abortController) {
          backendSyncAbortRef.current = null;
        }
        if (mountedRef.current && !abortController.signal.aborted) {
          setAlertsLoading(false);
        }
      }
    };
    void syncAccountAlerts();
    return () => {
      abortController.abort();
      if (backendSyncAbortRef.current === abortController) backendSyncAbortRef.current = null;
    };
  }, [isAuthenticated, language, reloadKey, t]);

  useEffect(() => {
    if (isAuthenticated && !backendSynced) {
      productFetchAbortRef.current?.abort();
      productFetchAbortRef.current = null;
      setLoading(false);
      return;
    }
    const loadProducts = async () => {
      const requestSeq = productFetchSeqRef.current + 1;
      productFetchSeqRef.current = requestSeq;
      productFetchAbortRef.current?.abort();
      const abortController = createApiAbortController();
      productFetchAbortRef.current = abortController;
      const isCurrentRequest = () => mountedRef.current
        && productFetchSeqRef.current === requestSeq
        && !abortController.signal.aborted;
      if (alerts.length === 0) {
        if (isCurrentRequest()) {
          setProducts({});
          setLoadError('');
          setLoading(false);
        }
        if (productFetchAbortRef.current === abortController) productFetchAbortRef.current = null;
        return;
      }
      try {
        setLoading(true);
        const productIds: number[] = [];
        const seenProductIds = new Set<number>();
        for (const alert of alerts) {
          if (!seenProductIds.has(alert.productId)) {
            seenProductIds.add(alert.productId);
            productIds.push(alert.productId);
          }
        }
        const response = await productApi.getByIds(productIds, { signal: abortController.signal });
        if (!isCurrentRequest()) return;
        const nextProducts = response.data.reduce<Record<number, Product>>((acc, item) => {
          const product = localizeProduct(item, language);
          acc[product.id] = product;
          return acc;
        }, {});
        setProducts(nextProducts);
        setLoadError('');
      } catch (error: unknown) {
        if (!isCurrentRequest()) return;
        const localizedError = getApiErrorMessage(error, t('pages.stockAlerts.loadFailed'), language);
        setLoadError(localizedError);
        announceAccessibleMessage(localizedError, 'error');
      } finally {
        const shouldUpdateLoading = isCurrentRequest();
        if (productFetchAbortRef.current === abortController) productFetchAbortRef.current = null;
        if (shouldUpdateLoading) setLoading(false);
      }
    };
    loadProducts();
  }, [alerts, backendSynced, isAuthenticated, language, reloadKey, t]);

  const removeAlert = async (productId: number) => {
    if (!mountedRef.current) return;
    internalAlertMutationRef.current = true;
    try {
      await unsubscribeStockAlert(productId);
      if (!mountedRef.current) return;
      if (isAuthenticated) {
        setAlerts((current) => current.filter((item) => item.productId !== productId));
      } else {
        setAlerts(readStockAlerts());
      }
      announceAccessibleMessage(t('pages.stockAlerts.removed'), 'success');
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.stockAlerts.loadFailed'), language), 'error');
      }
    } finally {
      internalAlertMutationRef.current = false;
    }
  };

  const clearNotifiedAlerts = async () => {
    if (!mountedRef.current || !isAuthenticated || clearingNotified) return;
    if (typeof stockAlertApi?.clearNotified !== 'function') return;
    setClearingNotified(true);
    internalAlertMutationRef.current = true;
    try {
      const response = await stockAlertApi.clearNotified();
      if (!mountedRef.current) return;
      const remaining = alerts.filter((item) => String(item.status || '').toUpperCase() !== 'NOTIFIED');
      const remainingIds = new Set(remaining.map((item) => item.productId));
      setAlerts(remaining);
      setProducts((current) => {
        const next: Record<number, Product> = {};
        for (const [key, value] of Object.entries(current)) {
          const numericKey = Number(key);
          if (remainingIds.has(numericKey)) next[numericKey] = value;
        }
        return next;
      });
      setActiveStockAlertCache(Array.from(remainingIds), { source: 'remote', silent: true });
      setServerSummary((current) => (current ? { ...current, notifiedCount: 0, total: remaining.length } : null));
      const deletedCount = Number(response?.data?.deleted ?? (alerts.length - remaining.length));
      announceAccessibleMessage(t('pages.stockAlerts.clearedNotified', { count: Math.max(0, deletedCount) }), 'success');
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.stockAlerts.loadFailed'), language), 'error');
      }
    } finally {
      internalAlertMutationRef.current = false;
      if (mountedRef.current) setClearingNotified(false);
    }
  };

  const clearAll = async () => {
    if (!mountedRef.current) return;
    if (isAuthenticated && alerts.length > 0) {
      const snapshot = [...alerts];
      internalAlertMutationRef.current = true;
      try {
        const results = await allSettledWithConcurrency(
          snapshot,
          (item) => unsubscribeStockAlert(item.productId),
        );
        if (!mountedRef.current) return;
        const failedItems: StockAlertEntry[] = [];
        let firstFailure: unknown = null;
        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            failedItems.push(snapshot[index]);
            if (firstFailure === null) firstFailure = result.reason;
          }
        });
        if (failedItems.length > 0) {
          const failedIdSet = new Set(failedItems.map((item) => item.productId));
          setAlerts(failedItems);
          setProducts((current) => {
            const next: Record<number, Product> = {};
            for (const [key, value] of Object.entries(current)) {
              const numericKey = Number(key);
              if (failedIdSet.has(numericKey)) {
                next[numericKey] = value;
              }
            }
            return next;
          });
          setActiveStockAlertCache(Array.from(failedIdSet), { source: 'remote', silent: true });
          announceAccessibleMessage(
            getApiErrorMessage(firstFailure, t('pages.stockAlerts.loadFailed'), language),
            'error',
          );
          return;
        }
        clearStockAlerts();
        setAlerts([]);
        setProducts({});
        announceAccessibleMessage(t('pages.stockAlerts.removed'), 'success');
      } finally {
        internalAlertMutationRef.current = false;
      }
      return;
    }
    internalAlertMutationRef.current = true;
    try {
      clearStockAlerts();
      setAlerts([]);
      setProducts({});
    } finally {
      internalAlertMutationRef.current = false;
    }
  };

  const addToCart = async (product: Product, quiet = false) => {
    if (!mountedRef.current) return false;
    if (product.stock !== undefined && product.stock <= 0) {
      announceAccessibleMessage(t('pages.productDetail.insufficientStock'), 'error');
      return false;
    }
    if (hasPendingPurchaseChoice(product)) {
      navigate(`/products/${product.id}`);
      return false;
    }
    if (inFlightCartProductIds.current.has(product.id)) return false;

    inFlightCartProductIds.current.add(product.id);
    setAddingProductIds((current) => new Set(current).add(product.id));
    const token = getLocalStorageItem('token');
    const abortController = createApiAbortController();
    stockAlertCartAbortControllersRef.current.set(product.id, abortController);
    try {
      if (token) {
        await cartApi.addItem(0, product.id, 1, undefined, { signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted) return false;
        dispatchDomEvent('shop:cart-updated');
      } else {
        const addedItem = addGuestCartItem({ ...product, imageUrl: resolveStockAlertImage(product.imageUrl) }, 1, undefined, product.effectivePrice ?? product.price);
        if (!addedItem) return false;
      }
      if (!mountedRef.current || abortController.signal.aborted) return false;
      if (!quiet) {
        announceAccessibleMessage(t('messages.addCartSuccess'), 'success');
        dispatchDomEvent('shop:open-cart');
      }
      return true;
    } catch (error: unknown) {
      if (mountedRef.current && !abortController.signal.aborted) {
        announceAccessibleMessage(getApiErrorMessage(error, t('messages.addFailed'), language), 'error');
      }
      return false;
    } finally {
      inFlightCartProductIds.current.delete(product.id);
      if (stockAlertCartAbortControllersRef.current.get(product.id) === abortController) {
        stockAlertCartAbortControllersRef.current.delete(product.id);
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

  const stockAlertInsights = useMemo(
    () => deriveStockAlertInsights(alerts, products),
    [alerts, products],
  );
  const hasStaleProductData = Boolean(loadError && alerts.length > 0);
  const visibleStockAlertInsights = hasStaleProductData
    ? maskStaleStockAlertInsights(stockAlertInsights)
    : stockAlertInsights;
  const assistantSubtitle = buildStockAlertAssistantSubtitle({
    t,
    hasStaleProductData,
    bestReadyItem: visibleStockAlertInsights.bestReadyItem,
    productName: stockAlertProductName,
  });

  const addReadyItemsToCart = async () => {
    if (!mountedRef.current) return;
    if (hasStaleProductData) {
      setReloadKey((value) => value + 1);
      return;
    }
    if (addingReadyRef.current) return;
    const readyProducts = visibleStockAlertInsights.directAddItems
      .map((item) => item.product)
      .filter((product): product is Product => Boolean(product));
    if (readyProducts.length === 0) {
      announceAccessibleMessage(t('pages.stockAlerts.noReadyToCart'), 'info');
      return;
    }

    addingReadyRef.current = true;
    setAddingReady(true);
    try {
      const results = await allSettledWithConcurrency(
        readyProducts,
        (product) => addToCart(product, true),
      );
      const added = results.filter((result) => result.status === 'fulfilled' && result.value).length;
      if (mountedRef.current && added > 0) {
        announceAccessibleMessage(t('pages.stockAlerts.addedReadyCount', { count: added }), 'success');
        dispatchDomEvent('shop:open-cart');
      }
    } finally {
      addingReadyRef.current = false;
      if (mountedRef.current) setAddingReady(false);
    }
  };

  const nextActionDescriptor = resolveStockAlertNextActionDescriptor({
    t,
    hasStaleProductData,
    insights: visibleStockAlertInsights,
    productName: stockAlertProductName,
  });
  const restockNextAction: StockAlertsNextAction = {
    tone: nextActionDescriptor.tone,
    title: nextActionDescriptor.title,
    text: nextActionDescriptor.text,
    label: nextActionDescriptor.label,
    action: () => {
      const intent = nextActionDescriptor.intent;
      if (intent.kind === 'retry') {
        setReloadKey((value) => value + 1);
        return;
      }
      if (intent.kind === 'add-ready') {
        void addReadyItemsToCart();
        return;
      }
      if (intent.kind === 'resume-options') {
        navigate(`/products/${intent.productId}`);
        return;
      }
      navigate('/products?sort=personalized-desc');
    },
  };
  const mobileNextActionStatus = buildStockAlertMobileNextActionStatus({
    t,
    tone: restockNextAction.tone,
    insights: visibleStockAlertInsights,
  });
  const notifiedCount = Math.max(
    visibleStockAlertInsights.notifiedCount,
    isAuthenticated && serverSummary ? Number(serverSummary.notifiedCount || 0) : 0,
  );
  const filteredAlertItems = useMemo(
    () => filterStockAlertItems(visibleStockAlertInsights.items, alertFilter),
    [alertFilter, visibleStockAlertInsights.items],
  );
  const {
    addReadyActionLabel,
    restockNextActionLabel,
    browseStockAlertsActionLabel,
    clearStockAlertsActionLabel,
  } = buildStockAlertsActionLabels({
    t,
    directReadyCount: visibleStockAlertInsights.directAddItems.length,
    nextActionLabel: restockNextAction.label,
    nextActionTitle: restockNextAction.title,
    alertCount: alerts.length,
  });
  const clearNotifiedActionLabel = `${t('pages.stockAlerts.clearNotified')}: ${notifiedCount}`;

  const effectiveLoading = alertsLoading || loading;
  const panelProps: StockAlertsPanelsProps = buildStockAlertsPanelProps({
    t,
    language,
    navigate,
    formatMoney,
    dateLocale,
    isAuthenticated,
    backendSynced,
    alerts,
    alertFilter,
    setAlertFilter,
    filteredAlertItems,
    notifiedCount,
    clearingNotified,
    clearNotifiedAlerts,
    clearNotifiedActionLabel,
    loading: effectiveLoading,
    loadError,
    hasStaleProductData,
    visibleStockAlertInsights,
    assistantSubtitle,
    restockNextAction,
    mobileNextActionStatus,
    addReadyActionLabel,
    restockNextActionLabel,
    browseStockAlertsActionLabel,
    clearStockAlertsActionLabel,
    addingReady,
    isAddingProduct: (productId: number) => addingProductIds.has(productId),
    stockAlertProductName,
    setReloadKey,
    clearAll,
    removeAlert,
    addToCart,
    addReadyItemsToCart,
  });

  return <StockAlertsMainPanels {...panelProps} />;
};

export default StockAlerts;
