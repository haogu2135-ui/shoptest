import { useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { BrandPublic, CategoryPublic, ProductPublic as Product } from '../types';
import { categoryApi, createApiAbortController, productApi, wishlistApi } from '../api';
import { brandApi } from '../api';
import { localizeProduct } from '../utils/localizedProduct';
import {
  buildProductCatalogFallbackCategories,
  loadFallbackProductCatalog,
  loadProductCatalogSnapshot,
} from '../utils/productCatalogSnapshot';
import { readStockAlerts } from '../utils/stockAlerts';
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
      setPersonalizedProducts([]);
      setAuthSessionVersion((version) => version + 1);
    };
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);
    };
  }, [setAuthSessionVersion, setCategories, setPersonalizedProducts, setWishlistedProductIds]);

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
      const request = categoryApi.getTopLevel({ signal: abortController.signal })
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
    const refreshLocalSessionState = (event?: Event) => {
      const isStorageEvent = event instanceof StorageEvent;
      const storageKey = isStorageEvent ? event.key : null;
      const refreshAlerts = !event || event.type === 'shop:stock-alerts-updated'
        || (isStorageEvent && (!storageKey || storageKey === 'shop-stock-alerts'));
      const refreshPreferences = !event || event.type === 'shop:product-view-preferences-updated'
        || (isStorageEvent && (!storageKey || storageKey === 'shop-product-view-preferences'));
      if (refreshAlerts) {
        const productIds = new Set<number>();
        for (const alert of readStockAlerts()) productIds.add(alert.productId);
        setAlertedStockProductIds(productIds);
      }
      if (refreshPreferences) {
        setViewPreferences(loadProductViewPreferences());
      }
    };
    window.addEventListener('shop:stock-alerts-updated', refreshLocalSessionState);
    window.addEventListener('shop:product-view-preferences-updated', refreshLocalSessionState);
    window.addEventListener('storage', refreshLocalSessionState);
    return () => {
      window.removeEventListener('shop:stock-alerts-updated', refreshLocalSessionState);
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
};
