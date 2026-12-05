import { useEffect } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CategoryPublic, ProductPublic as Product } from '../types';
import { categoryApi, createApiAbortController, productApi, wishlistApi } from '../api';
import { localizeProduct } from '../utils/localizedProduct';
import {
  buildProductCatalogFallbackCategories,
  loadFallbackProductCatalog,
  loadProductCatalogSnapshot,
  saveProductCatalogSnapshot,
} from '../utils/productCatalogSnapshot';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { cancelIdleTask, scheduleIdleTask } from '../utils/idleScheduler';
import { addAppScrollListener, getAppScrollMetrics } from '../utils/nativeScroll';
import { PRODUCT_VIEW_PREFERENCES_KEY, loadProductViewPreferences } from '../utils/productViewPreferences';
import type { Language } from '../i18n';
import {
  DISCOVERY_BATCH_SIZE,
  HOME_FEATURED_LIMIT,
  HOME_PRODUCT_PAGE_SIZE,
  mergeProductsById,
} from '../pages/homeHelpers';

type Translate = (key: string, params?: Record<string, string | number>) => string;

type UseHomeCatalogArgs = {
  language: Language;
  t: Translate;
  isAuthenticated: boolean;
  catalogReadyRef: MutableRefObject<boolean>;
  discoveryProductsLength: number;
  viewPreferencesRecent: number[];
  setWishlistedProductIds: Dispatch<SetStateAction<Set<number>>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setLoadError: Dispatch<SetStateAction<boolean>>;
  setFeatured: Dispatch<SetStateAction<Product[]>>;
  setProducts: Dispatch<SetStateAction<Product[]>>;
  setCategories: Dispatch<SetStateAction<CategoryPublic[]>>;
  setVisibleCount: Dispatch<SetStateAction<number>>;
  setUsingCatalogSnapshot: Dispatch<SetStateAction<boolean>>;
  setPersonalizedProducts: Dispatch<SetStateAction<Product[]>>;
  setViewPreferences: Dispatch<SetStateAction<ReturnType<typeof loadProductViewPreferences>>>;
  setRecentlyViewedDetails: Dispatch<SetStateAction<Product[]>>;
  setRecentlyViewedHydrated: Dispatch<SetStateAction<boolean>>;
};

export const useHomeCatalog = ({
  language,
  t,
  isAuthenticated,
  catalogReadyRef,
  discoveryProductsLength,
  viewPreferencesRecent,
  setWishlistedProductIds,
  setLoading,
  setLoadError,
  setFeatured,
  setProducts,
  setCategories,
  setVisibleCount,
  setUsingCatalogSnapshot,
  setPersonalizedProducts,
  setViewPreferences,
  setRecentlyViewedDetails,
  setRecentlyViewedHydrated,
}: UseHomeCatalogArgs) => {
  useEffect(() => {
    if (!isAuthenticated) {
      setWishlistedProductIds(new Set());
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    wishlistApi.getByUser(0, { signal: abortController.signal })
      .then((response) => {
        if (!disposed && !abortController.signal.aborted) {
          const productIds = new Set<number>();
          for (const item of response.data) productIds.add(item.productId);
          setWishlistedProductIds(productIds);
        }
      })
      .catch((error) => {
        if (!disposed && !abortController.signal.aborted) {
          reportNonBlockingError('Home.fetchWishlist', error);
          setWishlistedProductIds(new Set());
        }
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [isAuthenticated, setWishlistedProductIds]);

  useEffect(() => {
    let disposed = false;
    const abortController = createApiAbortController();
    const fetchHome = async () => {
      // Stale-while-revalidate: only blank to skeleton when nothing is paintable yet.
      if (!catalogReadyRef.current) {
        setLoading(true);
      }
      setLoadError(false);
      try {
        const flattenNodes = (nodes: CategoryPublic[]): CategoryPublic[] => {
          const flat: CategoryPublic[] = [];
          const visit = (items: Array<CategoryPublic & { children?: CategoryPublic[] }>) => {
            for (const item of items) {
              flat.push(item);
              if (Array.isArray(item.children) && item.children.length > 0) visit(item.children);
            }
          };
          visit(nodes as Array<CategoryPublic & { children?: CategoryPublic[] }>);
          return flat;
        };
        const loadHomeCategories = async () => {
          if (typeof categoryApi?.getTree === 'function') {
            try {
              const treeRes = await categoryApi.getTree({ signal: abortController.signal });
              const flattened = flattenNodes(Array.isArray(treeRes?.data) ? treeRes.data : []);
              if (flattened.length > 0) return { data: flattened };
            } catch (treeError: unknown) {
              if (abortController.signal.aborted) throw treeError;
            }
          }
          return categoryApi.getTopLevel({ signal: abortController.signal });
        };
        const [productsResult, featuredResult, categoriesResult] = await Promise.allSettled([
          productApi.getAll(undefined, undefined, undefined, { page: 0, size: HOME_PRODUCT_PAGE_SIZE }, { signal: abortController.signal }),
          productApi.getFeatured(HOME_FEATURED_LIMIT, { signal: abortController.signal }),
          loadHomeCategories(),
        ]);
        if (disposed || abortController.signal.aborted) return;
        if (productsResult.status === 'rejected' && featuredResult.status === 'rejected') {
          throw productsResult.reason || featuredResult.reason || new Error('Home catalog requests failed');
        }
        if (productsResult.status === 'rejected') {
          reportNonBlockingError('Home.fetchProducts', productsResult.reason);
        }
        if (featuredResult.status === 'rejected') {
          reportNonBlockingError('Home.fetchFeatured', featuredResult.reason);
        }
        if (categoriesResult.status === 'rejected') {
          reportNonBlockingError('Home.fetchCategories', categoriesResult.reason);
        }
        const productsData = productsResult.status === 'fulfilled' ? productsResult.value.data : [];
        const featuredData = featuredResult.status === 'fulfilled' ? featuredResult.value.data : [];
        const boundedCatalog = mergeProductsById(featuredData, productsData);
        saveProductCatalogSnapshot(boundedCatalog);
        const localizedProducts = boundedCatalog.map((product) => localizeProduct(product, language));
        const featuredProducts: Product[] = [];
        for (let index = 0; index < featuredData.length && index < HOME_FEATURED_LIMIT; index += 1) {
          featuredProducts.push(localizeProduct(featuredData[index], language));
        }
        setFeatured(featuredProducts.length ? featuredProducts : localizedProducts.slice(0, HOME_FEATURED_LIMIT));
        setProducts(localizedProducts);
        setCategories(categoriesResult.status === 'fulfilled'
          ? categoriesResult.value.data
          : buildProductCatalogFallbackCategories(boundedCatalog));
        setVisibleCount(DISCOVERY_BATCH_SIZE);
        setUsingCatalogSnapshot(false);
        setLoadError(false);
        catalogReadyRef.current = true;
      } catch (error) {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('Home.fetchHome', error);
        const fallbackSourceProducts = loadProductCatalogSnapshot()?.products || loadFallbackProductCatalog();
        const fallbackProducts = fallbackSourceProducts.map((product) => localizeProduct(product, language));
        if (fallbackProducts.length > 0) {
          // Keep already-painted bootstrap content when possible; only replace if empty or hard failure.
          if (!catalogReadyRef.current) {
            const featuredFallback: Product[] = [];
            for (const product of fallbackProducts) {
              if (product.isFeatured) featuredFallback.push(product);
              if (featuredFallback.length >= HOME_FEATURED_LIMIT) break;
            }
            setFeatured(featuredFallback.length ? featuredFallback : fallbackProducts.slice(0, HOME_FEATURED_LIMIT));
            setProducts(fallbackProducts);
            setCategories(buildProductCatalogFallbackCategories(fallbackSourceProducts));
            setVisibleCount(DISCOVERY_BATCH_SIZE);
          }
          setLoadError(false);
          setUsingCatalogSnapshot(true);
          catalogReadyRef.current = true;
          return;
        }
        if (!catalogReadyRef.current) {
          setLoadError(true);
          setFeatured([]);
          setProducts([]);
          setCategories([]);
        }
      } finally {
        if (!disposed && !abortController.signal.aborted) setLoading(false);
      }
    };

    fetchHome();
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [
    catalogReadyRef,
    language,
    setCategories,
    setFeatured,
    setLoadError,
    setLoading,
    setProducts,
    setUsingCatalogSnapshot,
    setVisibleCount,
    t,
  ]);

  useEffect(() => {
    let disposed = false;
    const fetchPersonalizedProducts = async () => {
      if (!isAuthenticated) {
        setPersonalizedProducts([]);
        return;
      }
      if (abortController.signal.aborted) return;
      try {
        const response = await productApi.getPersonalizedRecommendations({ signal: abortController.signal });
        if (!disposed && !abortController.signal.aborted) {
          const localized: Product[] = [];
          for (const product of response.data) localized.push(localizeProduct(product, language));
          setPersonalizedProducts(localized);
        }
      } catch (error) {
        if (!disposed && !abortController.signal.aborted) {
          reportNonBlockingError('Home.fetchPersonalizedProducts', error);
          setPersonalizedProducts([]);
        }
      }
    };

    if (!isAuthenticated) {
      setPersonalizedProducts([]);
      return;
    }
    const abortController = createApiAbortController();
    const task = scheduleIdleTask(fetchPersonalizedProducts, 1500);
    return () => {
      disposed = true;
      abortController.abort();
      cancelIdleTask(task);
    };
  }, [isAuthenticated, language, setPersonalizedProducts]);

  useEffect(() => {
    const handlePreferencesUpdated = (event?: Event) => {
      if (event instanceof StorageEvent && event.key && event.key !== PRODUCT_VIEW_PREFERENCES_KEY) return;
      setViewPreferences(loadProductViewPreferences());
    };
    window.addEventListener('shop:product-view-preferences-updated', handlePreferencesUpdated);
    window.addEventListener('storage', handlePreferencesUpdated);
    return () => {
      window.removeEventListener('shop:product-view-preferences-updated', handlePreferencesUpdated);
      window.removeEventListener('storage', handlePreferencesUpdated);
    };
  }, [setViewPreferences]);

  useEffect(() => {
    if (viewPreferencesRecent.length === 0) {
      setRecentlyViewedDetails([]);
      setRecentlyViewedHydrated(true);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    setRecentlyViewedHydrated(false);
    const recentProductIds = viewPreferencesRecent.slice(0, 8);
    const task = scheduleIdleTask(() => {
      productApi.getByIds(recentProductIds, { signal: abortController.signal })
        .then((response) => {
          if (!disposed && !abortController.signal.aborted) {
            const localized: Product[] = [];
            for (const product of response.data) localized.push(localizeProduct(product, language));
            setRecentlyViewedDetails(localized);
            setRecentlyViewedHydrated(true);
          }
        })
        .catch((error) => {
          if (!disposed && !abortController.signal.aborted) {
            reportNonBlockingError('Home.fetchRecentlyViewedDetails', error);
            setRecentlyViewedDetails([]);
            setRecentlyViewedHydrated(true);
          }
        });
    }, 1900);
    return () => {
      disposed = true;
      abortController.abort();
      cancelIdleTask(task);
    };
  }, [language, setRecentlyViewedDetails, setRecentlyViewedHydrated, viewPreferencesRecent]);

  useEffect(() => {
    let frameId: number | null = null;
    const updateVisibleCount = () => {
      frameId = null;
      const { scrollHeight, viewportHeight, scrollTop } = getAppScrollMetrics();
      const distanceToBottom = scrollHeight - viewportHeight - scrollTop;
      if (distanceToBottom < 420) {
        setVisibleCount((count) => Math.min(count + DISCOVERY_BATCH_SIZE, discoveryProductsLength));
      }
    };
    const handleScroll = () => {
      if (frameId !== null) return;
      frameId = window.requestAnimationFrame(updateVisibleCount);
    };
    const removeScrollListener = addAppScrollListener(handleScroll, { passive: true });
    updateVisibleCount();
    return () => {
      removeScrollListener();
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, [discoveryProductsLength, setVisibleCount]);
};
