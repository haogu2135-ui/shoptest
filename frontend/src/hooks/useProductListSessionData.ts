import { useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { BrandPublic, CategoryPublic, ProductPublic as Product } from '../types';
import { categoryApi, createApiAbortController, productApi, wishlistApi } from '../api';
import { brandApi } from '../api';
import { flattenCategoryTree } from '../utils/categoryTree';
import { localizeProduct } from '../utils/localizedProduct';
import {
  buildProductCatalogFallbackCategories,
  loadFallbackProductCatalog,
  loadProductCatalogSnapshot,
} from '../utils/productCatalogSnapshot';
import {
  getCachedActiveStockAlerts,
  isStockAlertAuthenticated,
  loadActiveStockAlertIds,
  readStockAlerts,
  STOCK_ALERTS_UPDATED_EVENT,
  type StockAlertsUpdatedEventDetail,
} from '../utils/stockAlerts';
import { loadProductViewPreferences } from '../utils/productViewPreferences';
import { AUTH_SESSION_CHANGED_EVENT } from '../utils/authEvents';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import type { Language } from '../i18n';
import {
  CATEGORY_CACHE_TTL,
  clearProductListSessionCaches,
  getBrandCache,
  getBrandCacheRequest,
  getCategoryCache,
  getCategoryCacheRequest,
  getProductListSessionCacheGeneration,
  setBrandCache,
  setBrandCacheRequest,
  setCategoryCache,
  setCategoryCacheRequest,
} from '../pages/productListHelpers';

type UseProductListSessionDataArgs = {
  language: Language;
  t: (key: string, params?: Record<string, string | number>) => string;
  isAuthenticated: boolean;
  authSessionVersion: number;
  setAuthSessionVersion: Dispatch<SetStateAction<number>>;
  setCategories: Dispatch<SetStateAction<CategoryPublic[]>>;
  setBrands?: Dispatch<SetStateAction<BrandPublic[]>>;
  activeBrandId?: number | null;
  setActiveBrandDetail?: Dispatch<SetStateAction<BrandPublic | null>>;
  setWishlistedProductIds: Dispatch<SetStateAction<Set<number>>>;
  setPersonalizedProducts: Dispatch<SetStateAction<Product[]>>;
  setAlertedStockProductIds: Dispatch<SetStateAction<Set<number>>>;
  setViewPreferences: Dispatch<SetStateAction<ReturnType<typeof loadProductViewPreferences>>>;
};

export const useProductListSessionData = ({
  language,
  t,
  isAuthenticated,
  authSessionVersion,
  setAuthSessionVersion,
  setCategories,
  setBrands,
  activeBrandId,
  setActiveBrandDetail,
  setWishlistedProductIds,
  setPersonalizedProducts,
  setAlertedStockProductIds,
  setViewPreferences,
}: UseProductListSessionDataArgs) => {
  useEffect(() => {
    const handleAuthSessionChanged = () => {
      clearProductListSessionCaches();
      setCategories([]);
      setWishlistedProductIds(new Set());
      setAlertedStockProductIds(new Set());
      setPersonalizedProducts([]);
      setAuthSessionVersion((version) => version + 1);
    };
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);
    };
  }, [setAlertedStockProductIds, setAuthSessionVersion, setCategories, setPersonalizedProducts, setWishlistedProductIds]);

  useEffect(() => {
    const cachedCategories = getCategoryCache();
    if (cachedCategories && cachedCategories.expiresAt > Date.now()) {
      setCategories(cachedCategories.items);
      return;
    }
    let active = true;
    const cacheGeneration = getProductListSessionCacheGeneration();
    let categoryRequest = getCategoryCacheRequest();
    if (!categoryRequest) {
      // The request is shared across mounted consumers, so one consumer's
      // cleanup must not abort it for the others. The API timeout bounds it.
      const abortController = createApiAbortController();
      const loadCategories = async () => {
        if (typeof categoryApi?.getTree === 'function') {
          try {
            const treeRes = await categoryApi.getTree({ signal: abortController.signal });
            const flattened = flattenCategoryTree(Array.isArray(treeRes?.data) ? treeRes.data : []);
            if (flattened.length > 0) return { data: flattened };
          } catch (treeError: unknown) {
            if (abortController.signal.aborted) throw treeError;
          }
        }
        return categoryApi.getTopLevel({ signal: abortController.signal });
      };
      const request = loadCategories()
        .then((res) => {
          if (cacheGeneration === getProductListSessionCacheGeneration()) {
            setCategoryCache({ expiresAt: Date.now() + CATEGORY_CACHE_TTL, items: res.data });
          }
          return res.data;
        })
        .finally(() => {
          if (getCategoryCacheRequest() === request) setCategoryCacheRequest(null);
        });
      categoryRequest = request;
      setCategoryCacheRequest(categoryRequest);
    }
    categoryRequest
      .then((items) => {
        if (active && cacheGeneration === getProductListSessionCacheGeneration()) setCategories(items);
      })
      .catch(() => {
        if (!active || cacheGeneration !== getProductListSessionCacheGeneration()) return;
        const snapshot = loadProductCatalogSnapshot();
        const fallbackCategories = buildProductCatalogFallbackCategories(
          snapshot?.products?.length ? snapshot.products : loadFallbackProductCatalog(),
        );
        setCategories(fallbackCategories);
      });
    return () => {
      active = false;
    };
  }, [authSessionVersion, setCategories, t]);

  useEffect(() => {
    if (!setBrands) return;
    const cachedBrands = getBrandCache();
    if (cachedBrands && cachedBrands.expiresAt > Date.now()) {
      setBrands(cachedBrands.items);
      return;
    }
    if (typeof brandApi?.getAll !== 'function') {
      setBrands([]);
      return;
    }
    let active = true;
    const cacheGeneration = getProductListSessionCacheGeneration();
    let brandRequest = getBrandCacheRequest();
    if (!brandRequest) {
      const abortController = createApiAbortController();
      const request = brandApi.getAll({ activeOnly: true }, { signal: abortController.signal })
        .then((res) => {
          const items = Array.isArray(res?.data) ? res.data : [];
          if (cacheGeneration === getProductListSessionCacheGeneration()) {
            setBrandCache({ expiresAt: Date.now() + CATEGORY_CACHE_TTL, items });
          }
          return items;
        })
        .finally(() => {
          if (getBrandCacheRequest() === request) setBrandCacheRequest(null);
        });
      brandRequest = request;
      setBrandCacheRequest(brandRequest);
    }
    brandRequest
      .then((items) => {
        if (active && cacheGeneration === getProductListSessionCacheGeneration()) setBrands(items);
      })
      .catch((error) => {
        if (!active || cacheGeneration !== getProductListSessionCacheGeneration()) return;
        reportNonBlockingError('ProductList.fetchBrands', error);
        setBrands([]);
      });
    return () => {
      active = false;
    };
  }, [authSessionVersion, setBrands]);

  useEffect(() => {
    if (!isAuthenticated) {
      setWishlistedProductIds(new Set());
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    wishlistApi.getByUser(0, { signal: abortController.signal })
      .then((res) => {
        if (!disposed && !abortController.signal.aborted) {
          const productIds = new Set<number>();
          for (const item of res.data) productIds.add(item.productId);
          setWishlistedProductIds(productIds);
        }
      })
      .catch(() => {
        if (!disposed && !abortController.signal.aborted) setWishlistedProductIds(new Set());
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [authSessionVersion, isAuthenticated, setWishlistedProductIds]);

  useEffect(() => {
    if (!isAuthenticated) {
      const productIds = new Set<number>();
      for (const alert of readStockAlerts()) productIds.add(alert.productId);
      setAlertedStockProductIds(productIds);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    loadActiveStockAlertIds({ signal: abortController.signal })
      .then((ids) => {
        if (!disposed && !abortController.signal.aborted) {
          setAlertedStockProductIds(new Set(ids));
        }
      })
      .catch((error) => {
        if (!disposed && !abortController.signal.aborted) {
          reportNonBlockingError('ProductList.loadStockAlerts', error);
        }
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [authSessionVersion, isAuthenticated, setAlertedStockProductIds]);

  useEffect(() => {
    const refreshLocalSessionState = (event?: Event) => {
      const isStorageEvent = event instanceof StorageEvent;
      const storageKey = isStorageEvent ? event.key : null;
      const refreshAlerts = !event || event.type === STOCK_ALERTS_UPDATED_EVENT
        || (isStorageEvent && (!storageKey || storageKey === 'shop-stock-alerts'));
      const refreshPreferences = !event || event.type === 'shop:product-view-preferences-updated'
        || (isStorageEvent && (!storageKey || storageKey === 'shop-product-view-preferences'));
      if (refreshAlerts) {
        const customDetail = event && event.type === STOCK_ALERTS_UPDATED_EVENT
          ? (event as CustomEvent<StockAlertsUpdatedEventDetail | undefined>).detail
          : undefined;
        if (customDetail && Array.isArray(customDetail.productIds)) {
          setAlertedStockProductIds(new Set(customDetail.productIds));
        } else if (isStockAlertAuthenticated()) {
          const cached = getCachedActiveStockAlerts();
          if (cached) {
            setAlertedStockProductIds(new Set(cached.map((alert) => alert.productId)));
          }
        } else {
          const productIds = new Set<number>();
          for (const alert of readStockAlerts()) productIds.add(alert.productId);
          setAlertedStockProductIds(productIds);
        }
      }
      if (refreshPreferences) {
        setViewPreferences(loadProductViewPreferences());
      }
    };
    window.addEventListener(STOCK_ALERTS_UPDATED_EVENT, refreshLocalSessionState);
    window.addEventListener('shop:product-view-preferences-updated', refreshLocalSessionState);
    window.addEventListener('storage', refreshLocalSessionState);
    return () => {
      window.removeEventListener(STOCK_ALERTS_UPDATED_EVENT, refreshLocalSessionState);
      window.removeEventListener('shop:product-view-preferences-updated', refreshLocalSessionState);
      window.removeEventListener('storage', refreshLocalSessionState);
    };
  }, [setAlertedStockProductIds, setViewPreferences]);

  useEffect(() => {
    if (!isAuthenticated) {
      setPersonalizedProducts([]);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    productApi.getPersonalizedRecommendations({ signal: abortController.signal })
      .then((response) => {
        if (!disposed && !abortController.signal.aborted) {
          const localized: Product[] = [];
          for (const product of response.data) localized.push(localizeProduct(product, language));
          setPersonalizedProducts(localized);
        }
      })
      .catch(() => {
        if (!disposed && !abortController.signal.aborted) setPersonalizedProducts([]);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [authSessionVersion, isAuthenticated, language, setPersonalizedProducts]);

  useEffect(() => {
    if (!setActiveBrandDetail) return;
    if (!activeBrandId || activeBrandId <= 0 || typeof brandApi?.getById !== 'function') {
      setActiveBrandDetail(null);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    Promise.resolve(brandApi.getById(activeBrandId, { signal: abortController.signal }))
      .then((response) => {
        if (!disposed && !abortController.signal.aborted) {
          setActiveBrandDetail(response?.data || null);
        }
      })
      .catch((error) => {
        if (!disposed && !abortController.signal.aborted) {
          reportNonBlockingError('ProductList.fetchBrandById', error);
          setActiveBrandDetail(null);
        }
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [activeBrandId, setActiveBrandDetail]);
};
