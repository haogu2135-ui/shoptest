import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { useNavigate } from 'react-router-dom';
import { createApiAbortController, wishlistApi, cartApi, productApi } from '../api';
import type { ProductPublic, ProductVariant, WishlistItem, WishlistSummaryResponse } from '../types';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useMarket } from '../hooks/useMarket';
import { dispatchDomEvent } from '../utils/domEvents';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { hasStoredValue } from '../utils/safeStorage';
import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { getApiErrorMessage } from '../utils/apiError';
import { localizeProduct } from '../utils/localizedProduct';
import { getBundleInfo } from '../utils/bundle';
import {
  getProductOptionGroups,
  getProductVariants,
  selectCompatibleProductOption,
} from '../utils/productOptions';
import { buildVariantSelectedSpecs } from '../utils/variantSwatches';
import {
  buildWishlistActionLabels,
  buildWishlistPanelProps,
  buildWishlistRecoveryText,
  getWishlistCurrentPrice,
  groupWishlistItems,
  isPurchasable,
  pickFeaturedWishlistItem,
  resolveWishlistNextActionDescriptor,
  resolveWishlistRecoveryActionDescriptor,
  toWishlistStats,
} from './wishlistHelpers';
import {
  WishlistAuthGate,
  WishlistEmptyShell,
  WishlistLoadErrorShell,
  WishlistLoadingShell,
  WishlistMainPanels,
  type WishlistAction,
  type WishlistPanelsProps,
  type WishlistSortOption,
  type WishlistStatusFilter,
} from './wishlistPanels';
import './Wishlist.css';

export {
  WISHLIST_LOGIN_REQUIRED_MESSAGE_KEY,
  getLowStockCount,
  isPurchasable,
  groupWishlistItems,
  pickFeaturedWishlistItem,
} from './wishlistHelpers';

const searchKey = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const MOVE_BATCH_SIZE = 100;

const Wishlist: React.FC = () => {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [loading, setLoading] = useState(() => hasStoredValue('token'));
  const [authRequired, setAuthRequired] = useState(() => !hasStoredValue('token'));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [removingProductIds, setRemovingProductIds] = useState<number[]>([]);
  const [addingAllToCart, setAddingAllToCart] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [wishlistSummary, setWishlistSummary] = useState<WishlistSummaryResponse | null>(null);
  const [statusFilter, setStatusFilter] = useState<WishlistStatusFilter>('all');
  const [sortBy, setSortBy] = useState<WishlistSortOption>('saved');
  const [variantPickerItem, setVariantPickerItem] = useState<WishlistItem | null>(null);
  const [variantPickerProduct, setVariantPickerProduct] = useState<ProductPublic | null>(null);
  const [variantPickerLoading, setVariantPickerLoading] = useState(false);
  const [variantPickerSelectedOptions, setVariantPickerSelectedOptions] = useState<Record<string, string>>({});
  const [variantPickerSelectedIndex, setVariantPickerSelectedIndex] = useState<number | null>(null);
  const [variantPickerError, setVariantPickerError] = useState<string | null>(null);
  const [variantPickerSubmitting, setVariantPickerSubmitting] = useState(false);
  const mountedRef = useRef(true);
  const wishlistFetchSeqRef = useRef(0);
  const wishlistFetchAbortRef = useRef<AbortController | null>(null);
  const variantPickerAbortRef = useRef<AbortController | null>(null);
  const variantPickerSubmittingRef = useRef(false);
  const wishlistCartAbortControllersRef = useRef(new Map<number, AbortController>());
  const wishlistBulkCartAbortRef = useRef<AbortController | null>(null);
  const removingProductIdsRef = useRef(new Set<number>());
  const addingAllToCartRef = useRef(false);
  const addingProductIdsRef = useRef(new Set<number>());
  const clearingUnavailableRef = useRef(false);
  const clearingAllRef = useRef(false);
  const suppressSelfWishlistEventRef = useRef(false);
  const dispatchWishlistUpdated = useCallback(() => {
    suppressSelfWishlistEventRef.current = true;
    try {
      dispatchDomEvent('shop:wishlist-updated');
    } finally {
      suppressSelfWishlistEventRef.current = false;
    }
  }, []);
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  usePageTitle(t('pages.wishlist.pageTitle'));
  useDocumentMeta({
    title: t('pages.wishlist.pageTitle'),
    description: t('common.siteDescription'),
    path: '/wishlist',
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });
  const { formatMoney } = useMarket();
  const actionsDisabledByStaleData = Boolean(loadError);
  const wishlistProductName = useCallback((item: WishlistItem) =>
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId }), [t]);
  const matches = useMemo(() => {
    const words = searchKey(query).split(/\s+/).filter(Boolean);
    if (!words.length) return items;
    return items.filter(item => {
      const name = searchKey(wishlistProductName(item));
      return words.every(word => name.includes(word));
    });
  }, [items, query, wishlistProductName]);
  const facets = useMemo(() => groupWishlistItems(matches), [matches]);
  const visibleItems = {
    all: matches, ready: facets.directAddItems, options: facets.optionItems,
    lowStock: facets.lowStockItems, onSale: facets.onSaleItems, unavailable: facets.unavailableItems,
  }[statusFilter];
  const wishlistGroups = useMemo(() => visibleItems === matches ? facets : groupWishlistItems(visibleItems),
    [visibleItems, matches, facets]);
  const directAddItems = wishlistGroups.directAddItems;
  const wishlistStats = toWishlistStats(wishlistGroups);
  const featuredWishlistItem = useMemo(() => pickFeaturedWishlistItem(visibleItems), [visibleItems]);
  const filteredAndSortedItems = useMemo(() => {
    if (sortBy === 'saved') return visibleItems;
    const sorted = visibleItems.slice();
    if (sortBy === 'priceAsc') {
      sorted.sort((left, right) => getWishlistCurrentPrice(left) - getWishlistCurrentPrice(right));
    } else if (sortBy === 'priceDesc') {
      sorted.sort((left, right) => getWishlistCurrentPrice(right) - getWishlistCurrentPrice(left));
    } else if (sortBy === 'lowStock') {
      const rankStock = (item: WishlistItem) => {
        if (!isPurchasable(item)) return Number.POSITIVE_INFINITY;
        return item.stock !== undefined && item.stock > 0 ? item.stock : Number.MAX_SAFE_INTEGER;
      };
      sorted.sort((left, right) => rankStock(left) - rankStock(right));
    }
    return sorted;
  }, [visibleItems, sortBy]);
  const variantPickerOptionGroups = useMemo(
    () => getProductOptionGroups(variantPickerProduct),
    [variantPickerProduct],
  );
  const variantPickerVariants = useMemo(
    () => getProductVariants(variantPickerProduct),
    [variantPickerProduct],
  );
  const variantPickerMatchedVariant = useMemo<ProductVariant | null>(() => {
    if (variantPickerVariants.length === 0) return null;
    if (variantPickerOptionGroups.length === 0) {
      if (variantPickerSelectedIndex === null) return null;
      return variantPickerVariants[variantPickerSelectedIndex] || null;
    }
    const allGroupsSelected = variantPickerOptionGroups.every(
      (group) => Boolean(variantPickerSelectedOptions[group.name]),
    );
    if (!allGroupsSelected) return null;
    return variantPickerVariants.find((variant) =>
      variantPickerOptionGroups.every(
        (group) => variant.options?.[group.name] === variantPickerSelectedOptions[group.name],
      ),
    ) || null;
  }, [variantPickerOptionGroups, variantPickerSelectedIndex, variantPickerSelectedOptions, variantPickerVariants]);
  const recoveryText = buildWishlistRecoveryText({
    t,
    directAddCount: directAddItems.length,
    optionCount: wishlistStats.optionCount,
    unavailableCount: wishlistStats.unavailableCount,
  });

  const fetchWishlist = useCallback(async () => {
    wishlistFetchAbortRef.current?.abort();
    const requestSeq = wishlistFetchSeqRef.current + 1;
    wishlistFetchSeqRef.current = requestSeq;
    const abortController = createApiAbortController();
    wishlistFetchAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current && wishlistFetchSeqRef.current === requestSeq;
    try {
      const summaryPromise = typeof wishlistApi?.getSummary === 'function'
        ? wishlistApi.getSummary({ signal: abortController.signal }).catch(() => null)
        : Promise.resolve(null);
      const [res, summaryRes] = await Promise.all([
        wishlistApi.getByUser(0, { signal: abortController.signal }),
        summaryPromise,
      ]);
      if (!isCurrentRequest()) return;
      setItems(res.data);
      setWishlistSummary(summaryRes?.data ?? null);
      setLoadError(null);
    } catch (error) {
      if (abortController.signal.aborted) return;
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.wishlist.fetchFailed'), language);
      setLoadError(errorMessage);
      reportNonBlockingError('Wishlist.fetchWishlist', error);
      announceAccessibleMessage(errorMessage, 'error');
    } finally {
      if (wishlistFetchAbortRef.current === abortController) wishlistFetchAbortRef.current = null;
      if (!isCurrentRequest()) return;
      setLoading(false);
    }
  }, [language, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      wishlistFetchSeqRef.current += 1;
      wishlistFetchAbortRef.current?.abort();
      wishlistFetchAbortRef.current = null;
      variantPickerAbortRef.current?.abort();
      variantPickerAbortRef.current = null;
      variantPickerSubmittingRef.current = false;
      wishlistCartAbortControllersRef.current.forEach((controller) => controller.abort());
      wishlistCartAbortControllersRef.current.clear();
      wishlistBulkCartAbortRef.current?.abort();
      wishlistBulkCartAbortRef.current = null;
      addingProductIdsRef.current.clear();
      clearingUnavailableRef.current = false;
      clearingAllRef.current = false;
    };
  }, []);

  useEffect(() => {
    const syncFromExternalUpdate = (event?: Event) => {
      if (suppressSelfWishlistEventRef.current || !mountedRef.current) return;
      const storageEvent = event?.type === 'storage' ? event as StorageEvent : null;
      const authChanged = event?.type === AUTH_SESSION_CHANGED_EVENT
        || (storageEvent && (storageEvent.key === null || AUTH_SESSION_STORAGE_KEYS.includes(storageEvent.key || '')));
      if (authChanged) {
        wishlistBulkCartAbortRef.current?.abort();
        setQuery('');
        setStatusFilter('all');
        wishlistFetchSeqRef.current += 1;
        wishlistFetchAbortRef.current?.abort();
      }
      if (!hasStoredValue('token')) {
        setAuthRequired(true);
        setLoading(false);
        setItems([]);
        setWishlistSummary(null);
        setLoadError(null);
        return;
      }
      setAuthRequired(false);
      void fetchWishlist();
    };
    if (!hasStoredValue('token')) {
      setAuthRequired(true);
      setLoading(false);
      setItems([]);
      setWishlistSummary(null);
      setLoadError(null);
    } else {
      setAuthRequired(false);
      setLoading(true);
      fetchWishlist();
    }
    window.addEventListener('shop:wishlist-updated', syncFromExternalUpdate);
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, syncFromExternalUpdate);
    window.addEventListener('storage', syncFromExternalUpdate);
    return () => {
      window.removeEventListener('shop:wishlist-updated', syncFromExternalUpdate);
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, syncFromExternalUpdate);
      window.removeEventListener('storage', syncFromExternalUpdate);
    };
  }, [fetchWishlist]);

  const closeVariantPicker = useCallback(() => {
    variantPickerAbortRef.current?.abort();
    variantPickerAbortRef.current = null;
    variantPickerSubmittingRef.current = false;
    setVariantPickerItem(null);
    setVariantPickerProduct(null);
    setVariantPickerLoading(false);
    setVariantPickerSelectedOptions({});
    setVariantPickerSelectedIndex(null);
    setVariantPickerError(null);
    setVariantPickerSubmitting(false);
  }, []);

  const openVariantPicker = useCallback(async (item: WishlistItem) => {
    if (actionsDisabledByStaleData) {
      announceAccessibleMessage(t('pages.wishlist.staleActionBlocked'), 'warning');
      return;
    }
    if (!isPurchasable(item)) return;
    if (typeof productApi?.getById !== 'function') {
      navigate(`/products/${item.productId}`);
      return;
    }
    variantPickerAbortRef.current?.abort();
    const abortController = createApiAbortController();
    variantPickerAbortRef.current = abortController;
    setVariantPickerItem(item);
    setVariantPickerProduct(null);
    setVariantPickerSelectedOptions({});
    setVariantPickerSelectedIndex(null);
    setVariantPickerError(null);
    setVariantPickerLoading(true);
    try {
      const response = await productApi.getById(item.productId, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted) return;
      const localized = localizeProduct(response.data, language);
      const groups = getProductOptionGroups(localized);
      const variants = getProductVariants(localized);
      if (getBundleInfo(localized) || (groups.length === 0 && variants.length === 0)) {
        closeVariantPicker();
        navigate(`/products/${item.productId}`);
        return;
      }
      const initialOptions: Record<string, string> = {};
      groups.forEach((group) => {
        if (group.values.length === 1) {
          initialOptions[group.name] = group.values[0];
        }
      });
      setVariantPickerProduct(localized);
      setVariantPickerSelectedOptions(initialOptions);
      setVariantPickerSelectedIndex(groups.length === 0 && variants.length === 1 ? 0 : null);
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted) return;
      reportNonBlockingError('Wishlist.openVariantPicker', error);
      const errorMessage = getApiErrorMessage(error, t('messages.operationFailed'), language);
      setVariantPickerError(errorMessage);
      announceAccessibleMessage(errorMessage, 'error');
    } finally {
      if (variantPickerAbortRef.current === abortController) {
        variantPickerAbortRef.current = null;
      }
      if (mountedRef.current && !abortController.signal.aborted) {
        setVariantPickerLoading(false);
      }
    }
  }, [actionsDisabledByStaleData, closeVariantPicker, language, navigate, t]);

  const handleSelectVariantOption = useCallback((groupName: string, value: string) => {
    setVariantPickerSelectedOptions((current) =>
      selectCompatibleProductOption(
        variantPickerOptionGroups,
        variantPickerVariants,
        current,
        groupName,
        value,
      ),
    );
    setVariantPickerError(null);
  }, [variantPickerOptionGroups, variantPickerVariants]);

  const handleSelectVariantDirect = useCallback((index: number) => {
    setVariantPickerSelectedIndex(index);
    setVariantPickerError(null);
  }, []);

  const handleConfirmVariantPicker = useCallback(async () => {
    if (!variantPickerItem || variantPickerSubmittingRef.current) return;
    if (actionsDisabledByStaleData) {
      announceAccessibleMessage(t('pages.wishlist.staleActionBlocked'), 'warning');
      return;
    }
    const groups = variantPickerOptionGroups;
    const variants = variantPickerVariants;
    if (groups.length > 0) {
      const missingGroup = groups.some((group) => !variantPickerSelectedOptions[group.name]);
      if (missingGroup) {
        const requiredMessage = t('pages.wishlist.variantPickerRequired');
        setVariantPickerError(requiredMessage);
        announceAccessibleMessage(requiredMessage, 'warning');
        return;
      }
    }
    if (variants.length > 0 && !variantPickerMatchedVariant) {
      const requiredMessage = t('pages.wishlist.variantPickerRequired');
      setVariantPickerError(requiredMessage);
      announceAccessibleMessage(requiredMessage, 'warning');
      return;
    }
    if (variantPickerMatchedVariant && variantPickerMatchedVariant.stock !== undefined && variantPickerMatchedVariant.stock <= 0) {
      announceAccessibleMessage(t('pages.productDetail.insufficientStock'), 'error');
      return;
    }
    const selectedSpecs = variantPickerMatchedVariant
      ? buildVariantSelectedSpecs(variantPickerMatchedVariant)
      : { ...variantPickerSelectedOptions };
    const serializedSpecs = JSON.stringify(selectedSpecs);
    variantPickerSubmittingRef.current = true;
    setVariantPickerSubmitting(true);
    setVariantPickerError(null);
    const productId = variantPickerItem.productId;
    const abortController = createApiAbortController();
    wishlistCartAbortControllersRef.current.set(productId, abortController);
    try {
      await cartApi.addItem(0, productId, 1, serializedSpecs, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted) return;
      closeVariantPicker();
      announceAccessibleMessage(t('messages.addCartSuccess'), 'success');
      dispatchDomEvent('shop:cart-updated');
      dispatchDomEvent('shop:open-cart');
    } catch (err: unknown) {
      if (mountedRef.current && !abortController.signal.aborted) {
        const errorMessage = getApiErrorMessage(err, t('messages.addFailed'), language);
        setVariantPickerError(errorMessage);
        announceAccessibleMessage(errorMessage, 'error');
      }
    } finally {
      variantPickerSubmittingRef.current = false;
      if (wishlistCartAbortControllersRef.current.get(productId) === abortController) {
        wishlistCartAbortControllersRef.current.delete(productId);
      }
      if (mountedRef.current) {
        setVariantPickerSubmitting(false);
      }
    }
  }, [
    actionsDisabledByStaleData,
    closeVariantPicker,
    language,
    t,
    variantPickerItem,
    variantPickerMatchedVariant,
    variantPickerOptionGroups,
    variantPickerSelectedOptions,
    variantPickerVariants,
  ]);

  const handleRemove = async (productId: number) => {
    if (actionsDisabledByStaleData) {
      announceAccessibleMessage(t('pages.wishlist.staleActionBlocked'), 'warning');
      return;
    }
    if (removingProductIdsRef.current.has(productId)) return;
    wishlistFetchAbortRef.current?.abort();
    removingProductIdsRef.current.add(productId);
    setRemovingProductIds((current) => current.includes(productId) ? current : [...current, productId]);
    try {
      await wishlistApi.remove(0, productId);
      if (!mountedRef.current) return;
      setItems((current) => current.filter(item => item.productId !== productId));
      setWishlistSummary(null);
      dispatchWishlistUpdated();
      announceAccessibleMessage(t('pages.wishlist.removed'), 'success');
    } catch (error) {
      reportNonBlockingError('Wishlist.handleRemove', error);
      if (mountedRef.current) {
        announceAccessibleMessage(t('messages.operationFailed'), 'error');
      }
    } finally {
      removingProductIdsRef.current.delete(productId);
      if (mountedRef.current) {
        setRemovingProductIds((current) => current.filter((id) => id !== productId));
      }
    }
  };

  const handleAddToCart = async (productId: number) => {
    if (actionsDisabledByStaleData) {
      announceAccessibleMessage(t('pages.wishlist.staleActionBlocked'), 'warning');
      return;
    }
    if (addingProductIdsRef.current.has(productId)) return;
    wishlistFetchAbortRef.current?.abort();
    addingProductIdsRef.current.add(productId);
    const abortController = createApiAbortController();
    wishlistCartAbortControllersRef.current.set(productId, abortController);
    try {
      await cartApi.addItem(0, productId, 1, undefined, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted) return;
      announceAccessibleMessage(t('messages.addCartSuccess'), 'success');
      dispatchDomEvent('shop:cart-updated');
      dispatchDomEvent('shop:open-cart');
    } catch (err: unknown) {
      if (mountedRef.current && !abortController.signal.aborted) {
        announceAccessibleMessage(getApiErrorMessage(err, t('messages.addFailed'), language), 'error');
      }
    } finally {
      addingProductIdsRef.current.delete(productId);
      if (wishlistCartAbortControllersRef.current.get(productId) === abortController) {
        wishlistCartAbortControllersRef.current.delete(productId);
      }
    }
  };

  const handleAddAllToCart = async () => {
    if (actionsDisabledByStaleData) {
      announceAccessibleMessage(t('pages.wishlist.staleActionBlocked'), 'warning');
      return;
    }
    if (addingAllToCartRef.current) return;
    if (directAddItems.length === 0) {
      announceAccessibleMessage(t('pages.wishlist.noDirectAdd'), 'info');
      return;
    }
    addingAllToCartRef.current = true;
    wishlistFetchSeqRef.current += 1;
    const mutationSeq = wishlistFetchSeqRef.current;
    wishlistFetchAbortRef.current?.abort();
    setAddingAllToCart(true);
    const abortController = createApiAbortController();
    wishlistBulkCartAbortRef.current = abortController;
    try {
      if (typeof wishlistApi.moveToCart === 'function') {
        const targetProductIds = directAddItems.map((item) => item.productId);
        // The endpoint caps explicit lists at 100 and treats an empty list as all items.
        if (targetProductIds.some(id => !Number.isSafeInteger(id) || id <= 0)) {
          announceAccessibleMessage(t('messages.addFailed'), 'error');
          return;
        }
        const movedIds = new Set<number>();
        let skipped = 0;
        for (let start = 0; start < targetProductIds.length; start += MOVE_BATCH_SIZE) {
          const batch = targetProductIds.slice(start, start + MOVE_BATCH_SIZE);
          const { data } = await wishlistApi.moveToCart(batch, { signal: abortController.signal });
          if (!mountedRef.current || wishlistFetchSeqRef.current !== mutationSeq || abortController.signal.aborted) return;
          const skippedIds = new Set(data.skippedItems.map(entry => entry.productId));
          const moved = batch.filter(id => !skippedIds.has(id));
          if (moved.length !== data.addedCount) {
            // A concurrent removal can leave the response without enough IDs to reconcile locally.
            dispatchDomEvent('shop:cart-updated');
            dispatchWishlistUpdated();
            await fetchWishlist();
            return;
          }
          moved.forEach(id => movedIds.add(id));
          skipped += skippedIds.size;
        }
        const addedCount = movedIds.size;
        if (addedCount > 0) {
          setItems((current) => current.filter((item) => !movedIds.has(item.productId)));
          setWishlistSummary(null);
          dispatchWishlistUpdated();
          dispatchDomEvent('shop:cart-updated');
          dispatchDomEvent('shop:open-cart');
          announceAccessibleMessage(
            skipped > 0
              ? t('pages.wishlist.addedAllWithSkipped', { added: addedCount, skipped })
              : t('pages.wishlist.addedAllToCart', { count: addedCount }),
            skipped > 0 ? 'info' : 'success',
          );
        } else if (skipped > 0) {
          announceAccessibleMessage(t('pages.wishlist.noDirectAdd'), 'info');
        } else {
          announceAccessibleMessage(t('messages.addFailed'), 'error');
        }
        return;
      }
      const results = await allSettledWithConcurrency(
        directAddItems,
        (item) => cartApi.addItem(0, item.productId, 1, undefined, { signal: abortController.signal }),
      );
      if (!mountedRef.current || wishlistFetchSeqRef.current !== mutationSeq || abortController.signal.aborted) return;
      let added = 0;
      for (const result of results) {
        if (result.status === 'fulfilled') added += 1;
      }
      if (added > 0) {
        announceAccessibleMessage(t('pages.wishlist.addedAllToCart', { count: added }), 'success');
        dispatchDomEvent('shop:cart-updated');
        dispatchDomEvent('shop:open-cart');
      } else {
        announceAccessibleMessage(t('messages.addFailed'), 'error');
      }
    } catch (error: unknown) {
      if (mountedRef.current && wishlistFetchSeqRef.current === mutationSeq && !abortController.signal.aborted) {
        announceAccessibleMessage(getApiErrorMessage(error, t('messages.addFailed'), language), 'error');
        dispatchDomEvent('shop:cart-updated');
        dispatchWishlistUpdated();
        await fetchWishlist();
      }
    } finally {
      addingAllToCartRef.current = false;
      if (wishlistBulkCartAbortRef.current === abortController) wishlistBulkCartAbortRef.current = null;
      if (mountedRef.current) {
        setAddingAllToCart(false);
      }
    }
  };

  const clearUnavailableItems = async () => {
    if (actionsDisabledByStaleData) {
      announceAccessibleMessage(t('pages.wishlist.staleActionBlocked'), 'warning');
      return;
    }
    if (wishlistGroups.unavailableItems.length === 0) return;
    if (clearingUnavailableRef.current) return;
    clearingUnavailableRef.current = true;
    wishlistFetchSeqRef.current += 1;
    const mutationSeq = wishlistFetchSeqRef.current;
    wishlistFetchAbortRef.current?.abort();
    try {
      const results = await allSettledWithConcurrency(
        wishlistGroups.unavailableItems,
        (item) => wishlistApi.remove(0, item.productId),
      );
      if (!mountedRef.current || wishlistFetchSeqRef.current !== mutationSeq) return;
      const removedProductIds = new Set<number>();
      wishlistGroups.unavailableItems.forEach((item, index) => {
        if (results[index]?.status === 'fulfilled') removedProductIds.add(item.productId);
      });
      if (removedProductIds.size > 0) {
        setItems((current) => current.filter((item) => !removedProductIds.has(item.productId)));
        setWishlistSummary(null);
        dispatchWishlistUpdated();
        announceAccessibleMessage(t('pages.cart.clearedUnavailable', { count: removedProductIds.size }), 'success');
        return;
      }
      announceAccessibleMessage(t('messages.operationFailed'), 'error');
    } finally {
      clearingUnavailableRef.current = false;
    }
  };

  const handleClearWishlist = async () => {
    if (actionsDisabledByStaleData) {
      announceAccessibleMessage(t('pages.wishlist.staleActionBlocked'), 'warning');
      return;
    }
    if (items.length === 0 || clearingAllRef.current || typeof wishlistApi?.clear !== 'function') return;
    clearingAllRef.current = true;
    setClearingAll(true);
    wishlistFetchSeqRef.current += 1;
    const mutationSeq = wishlistFetchSeqRef.current;
    wishlistFetchAbortRef.current?.abort();
    try {
      const res = await wishlistApi.clear();
      if (!mountedRef.current || wishlistFetchSeqRef.current !== mutationSeq) return;
      const deletedCount = Number(res?.data?.deleted ?? items.length);
      setItems([]);
      setWishlistSummary(null);
      dispatchWishlistUpdated();
      announceAccessibleMessage(t('pages.wishlist.clearedAll', { count: deletedCount }), 'success');
    } catch (error: unknown) {
      if (!mountedRef.current || wishlistFetchSeqRef.current !== mutationSeq) return;
      announceAccessibleMessage(getApiErrorMessage(error, t('messages.operationFailed'), language), 'error');
    } finally {
      clearingAllRef.current = false;
      if (mountedRef.current) setClearingAll(false);
    }
  };

  const recoveryDescriptor = resolveWishlistRecoveryActionDescriptor({
    t,
    directAddCount: directAddItems.length,
    optionCount: wishlistStats.optionCount,
  });
  const openResolveOptions = () => {
    const nextItem = filteredAndSortedItems.find((item) => item.requiresSelection && isPurchasable(item));
    if (nextItem) void openVariantPicker(nextItem);
  };
  const recoveryAction: WishlistAction = {
    label: recoveryDescriptor.label,
    disabled: recoveryDescriptor.intent === 'add-all'
      ? addingAllToCart || actionsDisabledByStaleData
      : false,
    action: () => {
      if (recoveryDescriptor.intent === 'add-all') {
        void handleAddAllToCart();
        return;
      }
      if (recoveryDescriptor.intent === 'resolve-options') {
        openResolveOptions();
        return;
      }
      navigate('/products');
    },
  };

  const nextActionDescriptor = resolveWishlistNextActionDescriptor({
    t,
    directAddCount: directAddItems.length,
    readyValueLabel: formatMoney(wishlistStats.readyValue),
    optionCount: wishlistStats.optionCount,
    lowStockCount: wishlistStats.lowStockCount,
    featuredName: featuredWishlistItem ? wishlistProductName(featuredWishlistItem) : undefined,
    featuredProductId: featuredWishlistItem?.productId,
  });
  const wishlistNextAction: WishlistAction = {
    tone: nextActionDescriptor.tone,
    title: nextActionDescriptor.title,
    text: nextActionDescriptor.text,
    label: nextActionDescriptor.label,
    disabled: nextActionDescriptor.intent === 'add-all'
      ? addingAllToCart || actionsDisabledByStaleData
      : false,
    action: () => {
      if (nextActionDescriptor.intent === 'add-all') {
        void handleAddAllToCart();
        return;
      }
      if (nextActionDescriptor.intent === 'resolve-options') {
        openResolveOptions();
        return;
      }
      if (nextActionDescriptor.intent === 'view-featured' && nextActionDescriptor.featuredProductId != null) {
        navigate(`/products/${nextActionDescriptor.featuredProductId}`);
        return;
      }
      navigate('/products?sort=personalized-desc');
    },
  };
  const {
    addAllToCartActionLabel,
    clearUnavailableActionLabel,
    clearAllActionLabel,
    recoveryActionLabel,
    wishlistNextActionLabel,
    wishlistBrowseActionLabel,
  } = buildWishlistActionLabels({
    t,
    directAddCount: directAddItems.length,
    unavailableCount: wishlistStats.unavailableCount,
    totalCount: items.length,
    recoveryActionLabelText: recoveryAction.label,
    recoveryText,
    nextActionLabel: wishlistNextAction.label,
    nextActionTitle: wishlistNextAction.title || '',
  });

  if (authRequired) {
    return (
      <WishlistAuthGate
        t={t}
        language={language}
        navigate={navigate}
        wishlistBrowseActionLabel={wishlistBrowseActionLabel}
      />
    );
  }

  if (loading) {
    return <WishlistLoadingShell t={t} />;
  }

  if (items.length === 0 && loadError) {
    return (
      <WishlistLoadErrorShell
        t={t}
        language={language}
        loadError={loadError}
        wishlistBrowseActionLabel={wishlistBrowseActionLabel}
        fetchWishlist={fetchWishlist}
        navigate={navigate}
      />
    );
  }

  if (items.length === 0) {
    return (
      <WishlistEmptyShell
        t={t}
        language={language}
        wishlistBrowseActionLabel={wishlistBrowseActionLabel}
        navigate={navigate}
      />
    );
  }

  const panelProps: WishlistPanelsProps = buildWishlistPanelProps({
    t,
    language,
    navigate,
    formatMoney,
    items,
    filteredItems: filteredAndSortedItems,
    query,
    setQuery,
    matchCount: matches.length,
    facets,
    statusFilter,
    setStatusFilter,
    sortBy,
    setSortBy,
    loading,
    loadError,
    directAddItems,
    wishlistStats,
    wishlistSummary: matches === items && statusFilter === 'all' ? wishlistSummary : null,
    featuredWishlistItem,
    recoveryText,
    recoveryAction,
    wishlistNextAction,
    addAllToCartActionLabel,
    clearUnavailableActionLabel,
    clearAllActionLabel,
    recoveryActionLabel,
    wishlistNextActionLabel,
    wishlistBrowseActionLabel,
    addingAllToCart,
    clearingAll,
    actionsDisabledByStaleData,
    removingProductIds,
    wishlistProductName,
    fetchWishlist,
    handleAddAllToCart,
    handleAddToCart,
    handleRemove,
    clearUnavailableItems,
    handleClearWishlist,
    variantPickerItem,
    variantPickerProduct,
    variantPickerLoading,
    variantPickerOptionGroups,
    variantPickerVariants,
    variantPickerSelectedOptions,
    variantPickerSelectedIndex,
    variantPickerMatchedVariant,
    variantPickerError,
    variantPickerSubmitting,
    openVariantPicker,
    closeVariantPicker,
    handleSelectVariantOption,
    handleSelectVariantDirect,
    handleConfirmVariantPicker,
  });

  return <WishlistMainPanels {...panelProps} />;
};

export default Wishlist;
