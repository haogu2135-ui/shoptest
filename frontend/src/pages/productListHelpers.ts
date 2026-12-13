import React from 'react';
import type { BrandPublic, ProductPublic as Product, CategoryPublic } from '../types';
import { getProductOptionGroups, getProductVariants } from '../utils/productOptions';
import { getBundleInfo } from '../utils/bundle';
import { conversionConfig, getLowStockCount } from '../utils/conversionConfig';
import { resolveProductImage } from '../utils/productMedia';
import { extractProductPetSpecs } from '../utils/petFit';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getLocalStorageItem, setLocalStorageItem } from '../utils/safeStorage';
import {
  MAX_SEARCH_HISTORY,
  MAX_SEARCH_LENGTH,
  normalizeSearchValue,
  readSearchHistory,
  SEARCH_HISTORY_KEY,
  writeSearchHistory,
} from '../utils/searchHistory';

export const PRODUCT_LIST_FILTER_HINT_KEY = 'shop-product-list-filter-hint-dismissed';
export const PRODUCT_LIST_VIEW_MODE_KEY = 'shop-product-list-view-mode';
export type ProductListViewMode = 'grid' | 'list';
export const readProductListViewMode = (): ProductListViewMode => (
  getLocalStorageItem(PRODUCT_LIST_VIEW_MODE_KEY) === 'list' ? 'list' : 'grid'
);
export const writeProductListViewMode = (mode: ProductListViewMode) => {
  setLocalStorageItem(PRODUCT_LIST_VIEW_MODE_KEY, mode);
};
export {
  MAX_SEARCH_HISTORY,
  MAX_SEARCH_LENGTH,
  normalizeSearchValue,
  readSearchHistory,
  SEARCH_HISTORY_KEY,
  writeSearchHistory,
};
export const PRODUCT_LIST_PAGE_SIZE = 12;
export const PRODUCT_LIST_FETCH_SIZE = PRODUCT_LIST_PAGE_SIZE * 8;
export const CATEGORY_CACHE_TTL = 5 * 60 * 1000;
export const DEFAULT_PRICE_RANGE: [number, number] = [0, 10000];
export const SMART_DEVICE_CATEGORY_IDS = new Set([10, 11]);
export const SMART_DEVICE_TERMS = ['smart', 'automatic', 'feeder', 'feeders', 'fountain', 'waterer', 'waterers', 'camera', 'tracker', 'sensor', 'device', 'connected'];
export const VALID_SORT_VALUES = new Set([
  'default',
  'personalized-desc',
  'quick-add-desc',
  'best-value-desc',
  'low-stock-desc',
  'price-asc',
  'price-desc',
  'discount-desc',
  'positive-rate-desc',
  'name',
]);
export const VALID_PET_SIZES = new Set(['Small', 'Medium', 'Large']);
export const VALID_PET_TYPES = new Set(['DOG', 'CAT', 'SMALL_PET']);
export const VALID_LIFE_STAGES = new Set(['JUNIOR', 'ADULT', 'SENIOR']);
export const VALID_MATERIALS = new Set(['Cotton', 'Nylon', 'Silicone', 'Wood']);
export const VALID_COLORS = new Set(['Black', 'Blue', 'Green', 'Pink']);
export const VALID_COLLECTIONS = new Set(['smart-devices']);
export const resolveProductListImage = resolveProductImage;
export const resolveProductPrimaryImage = (product: Product) => {
  const galleryImage = Array.isArray(product.images) ? product.images.find((image) => String(image || '').trim()) : '';
  return resolveProductListImage(product.imageUrl || galleryImage || '');
};
export const productListImageSizes = '(max-width: 575px) 50vw, (max-width: 991px) 33vw, 25vw';
export const eagerImagePriorityProps = { fetchpriority: 'high' } as unknown as React.ImgHTMLAttributes<HTMLImageElement>;
export const lazyImagePriorityProps = { fetchpriority: 'auto' } as unknown as React.ImgHTMLAttributes<HTMLImageElement>;
export const shouldShowCatalogFallbackToast = process.env.NODE_ENV !== 'production';

export const normalizeSortValue = (value: string | null | undefined) =>
  value && VALID_SORT_VALUES.has(value) ? value : 'default';
export const normalizePetSizeValue = (value: string | null | undefined) =>
  value && VALID_PET_SIZES.has(value) ? value : '';
export const normalizePetTypeValue = (value: string | null | undefined) => {
  const normalized = String(value || '').trim().toUpperCase();
  return VALID_PET_TYPES.has(normalized) ? normalized : '';
};
export const normalizeLifeStageValue = (value: string | null | undefined) => {
  const normalized = String(value || '').trim().toUpperCase();
  return VALID_LIFE_STAGES.has(normalized) ? normalized : '';
};
export const normalizePetSizeValues = (values: Array<string | null | undefined>) =>
  values.reduce<string[]>((normalized, value) => {
    const next = normalizePetSizeValue(value);
    if (next && !normalized.includes(next)) normalized.push(next);
    return normalized;
  }, []);
export const normalizeOptionValues = (values: Array<string | null | undefined>, allowedValues: Set<string>) => {
  const allowedByLower = new Map<string, string>();
  allowedValues.forEach((value) => allowedByLower.set(value.toLowerCase(), value));
  const normalized: string[] = [];
  const seen = new Set<string>();
  values.forEach((value) => {
    const match = allowedByLower.get(String(value || '').trim().toLowerCase());
    if (match && !seen.has(match)) {
      seen.add(match);
      normalized.push(match);
    }
  });
  return normalized;
};
export const normalizeCollectionValue = (value: string | null | undefined) =>
  value && VALID_COLLECTIONS.has(value) ? value : '';
export const parsePositiveId = (value: string | null) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
};
export const normalizePageNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
};
export const parsePageParam = (value: string | null) => normalizePageNumber(value || 1);
export const parsePriceParam = (value: string | null) => {
  if (value === null || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
};
export const normalizeBrandValue = (value: string | null | undefined) =>
  String(value || '').trim().slice(0, 80);
export const parseMinRatingParam = (value: string | null | undefined): number | undefined => {
  if (value === null || value === undefined || String(value).trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 5) return undefined;
  return Math.round(parsed * 10) / 10;
};

export const DEFAULT_CATALOG_TITLE_BY_LANGUAGE = {
  en: 'Pet supplies',
  zh: '\u5ba0\u7269\u7528\u54c1',
  es: 'Productos para mascotas',
} as const;

export const getDefaultCatalogTitle = (language: string) =>
  DEFAULT_CATALOG_TITLE_BY_LANGUAGE[language as keyof typeof DEFAULT_CATALOG_TITLE_BY_LANGUAGE]
  || DEFAULT_CATALOG_TITLE_BY_LANGUAGE.en;

export const normalizeCatalogTitle = (value: string | null | undefined, fallback: string) => {
  const title = String(value || '').replace(/\s+/g, ' ').trim();
  const normalized = title.toLowerCase();
  if (
    !title
    || normalized === 'catalog title'
    || normalized === 'pages.productlist.catalogtitle'
    || normalized === 'pages.products.catalogtitle'
  ) {
    return fallback;
  }
  return title;
};

export const productSearchText = (product: Product) => {
  const parts = [product.name, product.description, product.brand, product.tag];
  for (const value of Object.values(product.specifications || {})) parts.push(value);
  return parts.join(' ').toLowerCase();
};

export const matchesSmartDeviceCollection = (product: Product) => {
  if (SMART_DEVICE_CATEGORY_IDS.has(Number(product.categoryId))) {
    return true;
  }
  const text = productSearchText(product);
  return SMART_DEVICE_TERMS.some((term) => text.includes(term));
};

export const matchesDiscountFilter = (product: Product) =>
  Boolean(product.activeLimitedTimeDiscount) ||
  Number(product.effectiveDiscountPercent || product.discount || 0) > 0 ||
  (product.originalPrice !== undefined && Number(product.originalPrice) > Number(product.effectivePrice ?? product.price ?? 0));

export const filterSnapshotProducts = (products: Product[], keyword?: string, categoryId?: number, discount?: boolean, collection?: string) => {
  const normalizedKeyword = normalizeSearchValue(keyword || '').toLowerCase();
  return products.filter((product) => {
    if (collection === 'smart-devices' && !matchesSmartDeviceCollection(product)) return false;
    if (normalizedKeyword && !productSearchText(product).includes(normalizedKeyword)) return false;
    if (categoryId && Number(product.categoryId) !== categoryId) return false;
    if (discount && !matchesDiscountFilter(product)) return false;
    return true;
  });
};

export const pickBestProductFallback = (products: Product[], keyword?: string, categoryId?: number, discount?: boolean, collection?: string) => {
  const filtered = filterSnapshotProducts(products, keyword, categoryId, discount, collection);
  return filtered.length > 0 ? filtered : products;
};

export const notifyCatalogFallback = (text: string) => {
  if (shouldShowCatalogFallbackToast) {
    announceAccessibleMessage(text, 'warning');
  }
};

let categoryCache: { expiresAt: number; items: CategoryPublic[] } | null = null;
let categoryCacheRequest: Promise<CategoryPublic[]> | null = null;
let brandCache: { expiresAt: number; items: BrandPublic[] } | null = null;
let brandCacheRequest: Promise<BrandPublic[]> | null = null;
let productListSessionCacheGeneration = 0;

export const getCategoryCache = () => categoryCache;
export const setCategoryCache = (value: { expiresAt: number; items: CategoryPublic[] } | null) => {
  categoryCache = value;
};
export const getCategoryCacheRequest = () => categoryCacheRequest;
export const setCategoryCacheRequest = (value: Promise<CategoryPublic[]> | null) => {
  categoryCacheRequest = value;
};
export const getBrandCache = () => brandCache;
export const setBrandCache = (value: { expiresAt: number; items: BrandPublic[] } | null) => {
  brandCache = value;
};
export const getBrandCacheRequest = () => brandCacheRequest;
export const setBrandCacheRequest = (value: Promise<BrandPublic[]> | null) => {
  brandCacheRequest = value;
};
export const getProductListSessionCacheGeneration = () => productListSessionCacheGeneration;

export const clearProductListSessionCaches = () => {
  productListSessionCacheGeneration += 1;
  categoryCache = null;
  categoryCacheRequest = null;
  brandCache = null;
  brandCacheRequest = null;
};

export type ProductListUrlOverrides = Partial<{
  collection: string;
  keyword: string;
  categoryId?: number;
  discount: boolean;
  sortBy: string;
  brand: string;
  inStockOnly: boolean;
  minRating?: number;
  petSizes: string[];
  materials: string[];
  colors: string[];
  petType: string;
  lifeStage: string;
  priceRange: [number, number];
  priceFilterTouched: boolean;
  page: number;
}>;

export type ProductFetchFilters = {
  minPrice?: number;
  maxPrice?: number;
  brand?: string;
  inStockOnly?: boolean;
  minRating?: number;
  petSizes?: string[];
  materials?: string[];
  colors?: string[];
  petType?: string;
  lifeStage?: string;
  collection?: string;
  includeChildren?: boolean;
  sort?: string;
  page?: number;
  size?: number;
};

export type ActiveResultContextAction = {
  key: string;
  icon: React.ReactNode;
  label: string;
  onClear: () => void;
};

export type ProductListTranslate = (key: string, params?: Record<string, string | number>) => string;

export type ProductListCardProps = {
  product: Product;
  index: number;
  currentPage: number;
  productName: string;
  viewMode?: ProductListViewMode;
  wishlisted: boolean;
  stockAlerted: boolean;
  compared: boolean;
  t: ProductListTranslate;
  formatMoney: (value?: number | null) => string;
  renderSavingsText: (amount: number) => React.ReactNode;
  onPrefetch: (productId: number) => void;
  onPreview: (event: React.MouseEvent, product: Product) => void;
  onQuickAdd: (event: React.MouseEvent, product: Product, initialOptions?: Record<string, string>) => void;
  onStockAlert: (event: React.MouseEvent, product: Product, stockAlerted: boolean) => void;
  onWishlistToggle: (event: React.MouseEvent, product: Product) => void;
  onCompare: (event: React.MouseEvent, product: Product) => void;
};

export const getPrice = (product: Product) => product.effectivePrice ?? product.price;
export const getDiscountPercent = (product: Product) => product.effectiveDiscountPercent || product.discount || 0;
export const getPositiveRate = (product: Product) => product.positiveRate ?? 0;
export const hasReviewSignal = (product: Product) => Number(product.reviewCount || 0) > 0;
export const getSavingsAmount = (product: Product) => Math.max(0, Number(product.originalPrice || 0) - getPrice(product));
export const isProductSoldOut = (product: Product) => product.stock !== undefined && product.stock <= 0;
export const hasPendingPurchaseChoice = (product: Product, variantSelected: boolean) =>
  Boolean(getBundleInfo(product)) || (!variantSelected && (
    getProductOptionGroups(product).length > 0 || getProductVariants(product).length > 0
  ));
export const isQuickAddReady = (product: Product) =>
  !isProductSoldOut(product) && !hasPendingPurchaseChoice(product, false);
export const isBestValueProduct = (product: Product) => {
  const config = conversionConfig.productValueBadge;
  if (!config.enabled) return false;
  return getDiscountPercent(product) >= config.minDiscountPercent
    && getPositiveRate(product) >= config.minPositiveRate
    && Number(product.reviewCount || 0) >= config.minReviewCount;
};

export const buildProductListBadges = (product: Product, t: ProductListTranslate) => {
  const badges: Array<{ label: string; color: string }> = [];
  if (isBestValueProduct(product)) badges.push({ label: t('pages.productList.bestValue'), color: 'green' });
  if (getDiscountPercent(product) > 0) badges.push({ label: t('pages.productList.sale'), color: 'volcano' });
  if (product.tag === 'new') badges.push({ label: t('pages.productList.new'), color: 'blue' });
  if (product.isFeatured) badges.push({ label: t('pages.productList.bestSeller'), color: 'gold' });
  if (getLowStockCount(product.stock) !== null && (product.stock || 0) > 0) badges.push({ label: t('pages.productList.runningLow'), color: 'red' });
  return badges;
};

export type ProductListRefinementFilters = {
  priceFilterActive: boolean;
  displayedPriceRange: [number, number];
  brand?: string;
  inStockOnly?: boolean;
  minRating?: number;
  petSizes: string[];
  materials: string[];
  colors: string[];
  petType?: string;
  lifeStage?: string;
};

export type PersonalizedSortContext = {
  personalizedProductIds: Set<number>;
  topPreferenceCategory?: string;
  topPreferenceBrand?: string;
  recentProductIds: number[];
  recentProductIdSet?: Set<number>;
};

export type ProductListInsightTotals = {
  bestValueCount: number;
  lowStockCount: number;
  quickAddReadyCount: number;
  totalSavings: number;
};

export type ProductListInsights = {
  bestValueCount: number;
  lowStockCount: number;
  quickAddReadyCount: number;
  averageSavings: number;
};

export const filterCollectionProducts = (
  products: Product[],
  options: {
    collection?: string;
    keyword?: string;
    usingServerPagination?: boolean;
  },
) => {
  const collection = options.collection || '';
  const keyword = String(options.keyword || '').trim();
  if (options.usingServerPagination || (!collection && !keyword)) return products;
  const normalizedKeyword = keyword.toLowerCase();
  return products.filter((product) => {
    if (collection === 'smart-devices' && !matchesSmartDeviceCollection(product)) return false;
    if (collection && normalizedKeyword && !productSearchText(product).includes(normalizedKeyword)) return false;
    return true;
  });
};

export const resolveMaxCatalogPrice = (products: Product[]) => {
  const highestPrice = products.reduce((max, product) => Math.max(max, Number(getPrice(product) || 0)), 0);
  if (highestPrice <= 0) return 50;
  const roundTo = highestPrice > 1000 ? 100 : highestPrice > 200 ? 50 : 10;
  return Math.max(50, Math.ceil(highestPrice / roundTo) * roundTo);
};

export const resolvePriceStep = (maxCatalogPrice: number) =>
  (maxCatalogPrice > 1000 ? 50 : maxCatalogPrice > 200 ? 10 : 5);

export const resolveDisplayedPriceRange = (
  priceRange: [number, number],
  maxCatalogPrice: number,
): [number, number] => {
  const min = Math.min(priceRange[0], maxCatalogPrice);
  const max = Math.min(Math.max(priceRange[1], min), maxCatalogPrice);
  return [min, max];
};

export const isPriceFilterActive = (
  priceFilterTouched: boolean,
  displayedPriceRange: [number, number],
  maxCatalogPrice: number,
) => priceFilterTouched && (displayedPriceRange[0] > 0 || displayedPriceRange[1] < maxCatalogPrice);

export const resolveActiveFilterCount = (
  priceFilterActive: boolean,
  petSizes: string[],
  materials: string[],
  colors: string[],
  brand = '',
  inStockOnly = false,
  minRating?: number,
  petType = '',
  lifeStage = '',
) => Number(priceFilterActive)
  + Number(petSizes.length > 0)
  + Number(materials.length > 0)
  + Number(colors.length > 0)
  + Number(Boolean(normalizeBrandValue(brand)))
  + Number(Boolean(inStockOnly))
  + Number(minRating !== undefined && minRating > 0)
  + Number(Boolean(normalizePetTypeValue(petType)))
  + Number(Boolean(normalizeLifeStageValue(lifeStage)));

export const resolveProductRatingScore = (product: Product): number => {
  if (Number.isFinite(Number(product.averageRating)) && Number(product.averageRating) > 0) {
    return Number(product.averageRating);
  }
  if (Number.isFinite(Number(product.positiveRate)) && Number(product.positiveRate) > 0) {
    return Number(product.positiveRate) / 20;
  }
  return 0;
};

export const filterProductsByRefinements = (
  products: Product[],
  filters: ProductListRefinementFilters,
) => {
  const petSizes = filters.petSizes.map((size) => size.toLowerCase());
  const materials = filters.materials.map((material) => material.toLowerCase());
  const colors = filters.colors.map((color) => color.toLowerCase());
  const normalizedBrand = normalizeBrandValue(filters.brand).toLowerCase();
  const inStockOnly = Boolean(filters.inStockOnly);
  const minRating = filters.minRating;
  const normalizedPetType = normalizePetTypeValue(filters.petType);
  const normalizedLifeStage = normalizeLifeStageValue(filters.lifeStage);
  const hasSpecFilters = petSizes.length > 0 || materials.length > 0 || colors.length > 0;
  return products.filter((product) => {
    const price = getPrice(product);
    let specText = '';
    if (hasSpecFilters) {
      for (const value of Object.values(product.specifications || {})) specText += `${value} `;
      specText = specText.toLowerCase();
    }
    const productName = colors.length > 0 ? product.name.toLowerCase() : '';
    const matchPrice = !filters.priceFilterActive
      || (price >= filters.displayedPriceRange[0] && price <= filters.displayedPriceRange[1]);
    const matchBrand = !normalizedBrand
      || String(product.brand || '').trim().toLowerCase() === normalizedBrand;
    const matchInStock = !inStockOnly || !isProductSoldOut(product);
    const matchRating = minRating === undefined || resolveProductRatingScore(product) >= minRating;
    const matchSize = petSizes.length === 0 || petSizes.some((size) => specText.includes(size));
    const matchMaterial = materials.length === 0 || materials.some((material) => specText.includes(material));
    const matchColor = colors.length === 0
      || colors.some((color) => specText.includes(color) || productName.includes(color));
    let matchPetType = true;
    let matchLifeStage = true;
    if (normalizedPetType || normalizedLifeStage) {
      const petSpecs = extractProductPetSpecs(product);
      if (normalizedPetType) {
        matchPetType = petSpecs.speciesTags.length === 0 || petSpecs.speciesTags.includes(normalizedPetType as 'DOG' | 'CAT' | 'SMALL_PET');
      }
      if (normalizedLifeStage) {
        matchLifeStage = petSpecs.lifeStages.length === 0 || petSpecs.lifeStages.includes(normalizedLifeStage as 'JUNIOR' | 'ADULT' | 'SENIOR');
      }
    }
    return matchPrice && matchBrand && matchInStock && matchRating && matchSize && matchMaterial && matchColor && matchPetType && matchLifeStage;
  });
};

export const resolveTopPreferenceKey = (scores?: Record<string, number>) => {
  let topKey: string | undefined;
  let topScore = Number.NEGATIVE_INFINITY;
  Object.entries(scores || {}).forEach(([key, value]) => {
    const score = Number(value || 0);
    if (score > topScore) {
      topKey = key;
      topScore = score;
    }
  });
  return topKey;
};

export const buildPersonalizedSortContext = (
  personalizedProducts: Array<Pick<Product, 'id'>>,
  viewPreferences: {
    categories?: Record<string, number>;
    brands?: Record<string, number>;
    recent?: number[];
  },
): PersonalizedSortContext => {
  const personalizedProductIds = new Set<number>();
  for (const product of personalizedProducts) personalizedProductIds.add(product.id);
  const recentProductIds = Array.isArray(viewPreferences.recent) ? viewPreferences.recent : [];
  return {
    personalizedProductIds,
    topPreferenceCategory: resolveTopPreferenceKey(viewPreferences.categories),
    topPreferenceBrand: resolveTopPreferenceKey(viewPreferences.brands),
    recentProductIds,
    recentProductIdSet: new Set(recentProductIds),
  };
};

export const getPersonalizedSortScore = (
  product: Product,
  context: PersonalizedSortContext,
) =>
  (context.personalizedProductIds.has(product.id) ? 42 : 0) +
  (String(product.categoryId) === context.topPreferenceCategory ? 14 : 0) +
  (context.topPreferenceBrand && product.brand === context.topPreferenceBrand ? 12 : 0) +
  ((context.recentProductIdSet?.has(product.id) ?? context.recentProductIds.includes(product.id)) ? 6 : 0) +
  (isBestValueProduct(product) ? 34 : 0) +
  (isQuickAddReady(product) ? 18 : 0) +
  Math.min(18, getDiscountPercent(product)) +
  Math.min(14, getPositiveRate(product) / 8) +
  Math.min(10, Number(product.reviewCount || 0) / 2) +
  (getLowStockCount(product.stock) !== null ? 4 : 0);

export const getConversionSortScore = (
  product: Product,
  context: PersonalizedSortContext,
  personalizedScore = getPersonalizedSortScore(product, context),
) => {
  const savings = getSavingsAmount(product);
  return personalizedScore
    + (product.isFeatured ? 12 : 0)
    + (product.activeLimitedTimeDiscount ? 10 : 0)
    + (product.freeShipping ? 8 : 0)
    + (savings > 0 ? Math.min(12, savings / 20) : 0)
    - (isProductSoldOut(product) ? 120 : 0);
};

export const sortProductList = (
  products: Product[],
  sortBy: string,
  context: PersonalizedSortContext,
  usingServerPagination = false,
) => {
  if (usingServerPagination) {
    return [...products];
  }
  const decorated = products.map((product, index) => {
    const personalizedScore = getPersonalizedSortScore(product, context);
    return {
      product,
      index,
      quickAddReady: isQuickAddReady(product),
      bestValue: isBestValueProduct(product),
      soldOut: isProductSoldOut(product),
      lowStock: getLowStockCount(product.stock),
      price: getPrice(product),
      savings: getSavingsAmount(product),
      discountPercent: getDiscountPercent(product),
      positiveRate: getPositiveRate(product),
      reviewCount: product.reviewCount || 0,
      personalizedScore,
      conversionScore: getConversionSortScore(product, context, personalizedScore),
    };
  });
  decorated.sort((a, b) => {
    if (sortBy === 'quick-add-desc') {
      const readyDiff = Number(b.quickAddReady) - Number(a.quickAddReady);
      if (readyDiff !== 0) return readyDiff;
      return b.conversionScore - a.conversionScore;
    }
    if (sortBy === 'best-value-desc') {
      const valueDiff = Number(b.bestValue) - Number(a.bestValue);
      if (valueDiff !== 0) return valueDiff;
      const savingsDiff = b.savings - a.savings;
      if (savingsDiff !== 0) return savingsDiff;
      return b.conversionScore - a.conversionScore;
    }
    if (sortBy === 'low-stock-desc') {
      const urgencyDiff = Number(b.lowStock !== null && !b.soldOut) - Number(a.lowStock !== null && !a.soldOut);
      if (urgencyDiff !== 0) return urgencyDiff;
      if (a.lowStock !== null && b.lowStock !== null && a.lowStock !== b.lowStock) return a.lowStock - b.lowStock;
      return b.conversionScore - a.conversionScore;
    }
    if (sortBy === 'personalized-desc') {
      return b.personalizedScore - a.personalizedScore;
    }
    if (sortBy === 'price-asc') return a.price - b.price || a.index - b.index;
    if (sortBy === 'price-desc') return b.price - a.price || a.index - b.index;
    if (sortBy === 'discount-desc') return b.discountPercent - a.discountPercent || a.index - b.index;
    if (sortBy === 'positive-rate-desc') {
      const rateDiff = b.positiveRate - a.positiveRate;
      if (rateDiff !== 0) return rateDiff;
      return b.reviewCount - a.reviewCount || a.index - b.index;
    }
    if (sortBy === 'name') return a.product.name.localeCompare(b.product.name) || a.index - b.index;
    return b.conversionScore - a.conversionScore;
  });
  return decorated.map((entry) => entry.product);
};

export const deriveProductListInsightTotals = (products: Product[]): ProductListInsightTotals =>
  products.reduce((summary, product) => {
    if (isBestValueProduct(product)) summary.bestValueCount += 1;
    if (getLowStockCount(product.stock) !== null && !isProductSoldOut(product)) summary.lowStockCount += 1;
    if (isQuickAddReady(product)) summary.quickAddReadyCount += 1;
    summary.totalSavings += getSavingsAmount(product);
    return summary;
  }, {
    bestValueCount: 0,
    lowStockCount: 0,
    quickAddReadyCount: 0,
    totalSavings: 0,
  });

export const deriveProductListInsights = (products: Product[]): ProductListInsights => {
  const totals = deriveProductListInsightTotals(products);
  return {
    bestValueCount: totals.bestValueCount,
    lowStockCount: totals.lowStockCount,
    quickAddReadyCount: totals.quickAddReadyCount,
    averageSavings: products.length ? totals.totalSavings / products.length : 0,
  };
};

export const pickRecommendedProduct = (
  products: Product[],
  context: PersonalizedSortContext,
) => {
  let recommended: Product | null = null;
  let recommendedScore = Number.NEGATIVE_INFINITY;
  products.forEach((product) => {
    if (isProductSoldOut(product)) return;
    const score = getPersonalizedSortScore(product, context);
    if (!recommended || score > recommendedScore) {
      recommended = product;
      recommendedScore = score;
    }
  });
  return recommended;
};

export const pickHeroProduct = (
  recommendedProduct: Product | null,
  sortedProducts: Product[],
) => recommendedProduct
  || sortedProducts.find((product) => !isProductSoldOut(product))
  || sortedProducts[0]
  || null;

export const pickCheckoutPathProducts = (sortedProducts: Product[], limit = 3) =>
  sortedProducts.filter((product) => !isProductSoldOut(product)).slice(0, limit);

export const resolvePaginatedProducts = (
  sortedProducts: Product[],
  options: {
    usingServerPagination: boolean;
    currentPage: number;
    pageSize: number;
  },
) => (options.usingServerPagination
  ? sortedProducts
  : sortedProducts.slice((options.currentPage - 1) * options.pageSize, options.currentPage * options.pageSize));


export const resolveProductListCollectionLabel = (value: string, t: ProductListTranslate) => {
  if (value === 'smart-devices') return t('nav.petNav.smartDevices');
  return value.replace(/-/g, ' ');
};

export const buildProductListResultContextTags = (params: {
  collection: string;
  collectionLabel: string;
  keyword: string;
  selectedCategoryName: string;
  discount: boolean;
  t: ProductListTranslate;
}) => ([
  params.collection
    ? { key: 'collection', color: 'geekblue', label: params.collectionLabel }
    : null,
  params.keyword.trim()
    ? { key: 'keyword', color: 'purple', label: params.keyword.trim() }
    : null,
  params.selectedCategoryName
    ? { key: 'category', color: 'green', label: params.selectedCategoryName }
    : null,
  params.discount
    ? { key: 'discount', color: 'red', label: params.t('home.flashOffers') }
    : null,
].filter(Boolean) as Array<{ key: string; color: string; label: string }>);

export type ProductListCatalogPresentation = {
  selectedCategoryName: string;
  leadingCategoryName: string;
  topCategoryName: string;
  collectionLabel: string;
  catalogHeroTitle: string;
  heroProductHighlights: string[];
  mobileHeroSignal: string;
  heroProductName: string;
  quickAddProductName: string;
  previewProductName: string;
  previewProductWishlisted: boolean;
  previewProductStockAlerted: boolean;
};

export const deriveProductListCatalogPresentation = (params: {
  t: ProductListTranslate;
  catalogTitleFallback: string;
  keyword: string;
  categoryId?: number;
  collection: string;
  discount: boolean;
  selectedCategoryName: string;
  leadingCategoryName: string;
  heroProduct: Product | null;
  quickAddProduct: Product | null;
  previewProduct: Product | null;
  productListProductName: (product: Product) => string;
  formatMoney: (value: number) => string;
  quickAddReadyCount: number;
  wishlistedProductIds: Set<number>;
  alertedStockProductIds: Set<number>;
}): ProductListCatalogPresentation => {
  const collectionLabel = normalizeCatalogTitle(
    resolveProductListCollectionLabel(params.collection, params.t),
    params.catalogTitleFallback,
  );
  const topCategoryName = params.selectedCategoryName
    || params.leadingCategoryName
    || normalizeCatalogTitle(params.t('pages.productList.allCategories'), params.catalogTitleFallback);
  const catalogHeroTitle = normalizeCatalogTitle(params.keyword.trim()
    || params.selectedCategoryName
    || (params.categoryId ? params.leadingCategoryName : '')
    || (params.collection ? collectionLabel : '')
    || (params.discount ? params.t('pages.productList.shopBestDeals') : '')
    || params.catalogTitleFallback, params.catalogTitleFallback);
  const heroProductHighlights = params.heroProduct
    ? [
      params.heroProduct.brand,
      getDiscountPercent(params.heroProduct) > 0 ? params.t('pages.productList.sale') : '',
      isQuickAddReady(params.heroProduct) ? params.t('pages.productList.cardQuickReady') : params.t('pages.productList.cardOptionsNeeded'),
    ].filter((item): item is string => Boolean(item))
    : [];
  const lowStockCount = params.heroProduct ? getLowStockCount(params.heroProduct.stock) : null;
  const mobileHeroSignal = params.heroProduct
    ? [
      params.formatMoney(getPrice(params.heroProduct)),
      isQuickAddReady(params.heroProduct) ? params.t('pages.productList.cardQuickReady') : params.t('pages.productList.cardOptionsNeeded'),
      lowStockCount !== null
        ? params.t('pages.productList.cardLowStock', { count: lowStockCount as number })
        : '',
    ].filter(Boolean).join(' / ')
    : params.t('pages.productList.quickAddReady', { count: params.quickAddReadyCount });
  return {
    selectedCategoryName: params.selectedCategoryName,
    leadingCategoryName: params.leadingCategoryName,
    topCategoryName,
    collectionLabel,
    catalogHeroTitle,
    heroProductHighlights,
    mobileHeroSignal,
    heroProductName: params.heroProduct ? params.productListProductName(params.heroProduct) : '',
    quickAddProductName: params.quickAddProduct ? params.productListProductName(params.quickAddProduct) : '',
    previewProductName: params.previewProduct ? params.productListProductName(params.previewProduct) : '',
    previewProductWishlisted: params.previewProduct ? params.wishlistedProductIds.has(params.previewProduct.id) : false,
    previewProductStockAlerted: params.previewProduct ? params.alertedStockProductIds.has(params.previewProduct.id) : false,
  };
};

export const buildProductListGuideText = (params: {
  t: ProductListTranslate;
  activeFilterCount: number;
  bestValueCount: number;
  quickAddReadyCount: number;
}) => {
  if (params.activeFilterCount > 0) return params.t('pages.productList.guideRefineResults');
  if (params.bestValueCount > 0) return params.t('pages.productList.guideBestValue', { count: params.bestValueCount });
  if (params.quickAddReadyCount > 0) return params.t('pages.productList.guideQuickAdd', { count: params.quickAddReadyCount });
  return params.t('pages.productList.guideStart');
};

export const buildProductListSortOptions = (t: ProductListTranslate) => ([
  { value: 'default', label: t('pages.productList.defaultSort') },
  { value: 'personalized-desc', label: t('pages.productList.personalizedSort') },
  { value: 'quick-add-desc', label: t('pages.productList.quickAddSort') },
  { value: 'best-value-desc', label: t('pages.productList.bestValueSort') },
  { value: 'low-stock-desc', label: t('pages.productList.lowStockSort') },
  { value: 'price-asc', label: t('pages.productList.priceAsc') },
  { value: 'price-desc', label: t('pages.productList.priceDesc') },
  { value: 'discount-desc', label: t('pages.productList.discountDesc') },
  { value: 'positive-rate-desc', label: t('pages.productList.positiveRateDesc') },
  { value: 'name', label: t('pages.productList.byName') },
]);

export type ProductListRefinementTagData = {
  key: string;
  label: string;
  kind: 'category' | 'brand' | 'inStock' | 'minRating' | 'price' | 'size' | 'material' | 'color' | 'petType' | 'lifeStage';
  value?: string;
};

export const buildProductListActiveRefinementTagData = (params: {
  t: ProductListTranslate;
  selectedCategory?: { id: number; title: string } | null;
  brand?: string;
  inStockOnly?: boolean;
  minRating?: number;
  priceFilterActive: boolean;
  displayedPriceRange: [number, number];
  formatMoney: (value: number) => string;
  petSizes: string[];
  materials: string[];
  colors: string[];
  petType?: string;
  lifeStage?: string;
  optionLabels: Map<string, string>;
}): ProductListRefinementTagData[] => {
  const tags: ProductListRefinementTagData[] = [];
  if (params.selectedCategory) {
    tags.push({
      key: `category-${params.selectedCategory.id}`,
      label: params.selectedCategory.title,
      kind: 'category',
    });
  }
  const normalizedBrand = normalizeBrandValue(params.brand);
  if (normalizedBrand) {
    tags.push({
      key: `brand-${normalizedBrand}`,
      label: `${params.t('pages.productList.filterBrand')}: ${normalizedBrand}`,
      kind: 'brand',
      value: normalizedBrand,
    });
  }
  if (params.inStockOnly) {
    tags.push({
      key: 'in-stock-only',
      label: params.t('pages.productList.inStockOnly'),
      kind: 'inStock',
    });
  }
  if (params.minRating !== undefined && params.minRating > 0) {
    tags.push({
      key: `min-rating-${params.minRating}`,
      label: `${params.t('pages.productList.filterMinRating')}: ${params.t('pages.productList.ratingAndUp', { rating: params.minRating })}`,
      kind: 'minRating',
      value: String(params.minRating),
    });
  }
  if (params.priceFilterActive) {
    tags.push({
      key: 'price',
      label: `${params.t('pages.productList.price')}: ${params.formatMoney(params.displayedPriceRange[0])} - ${params.formatMoney(params.displayedPriceRange[1])}`,
      kind: 'price',
    });
  }
  params.petSizes.forEach((value) => tags.push({
    key: `size-${value}`,
    label: `${params.t('pages.productList.filterSize')}: ${params.optionLabels.get(value) || value}`,
    kind: 'size',
    value,
  }));
  params.materials.forEach((value) => tags.push({
    key: `material-${value}`,
    label: `${params.t('pages.productList.filterMaterial')}: ${params.optionLabels.get(value) || value}`,
    kind: 'material',
    value,
  }));
  params.colors.forEach((value) => tags.push({
    key: `color-${value}`,
    label: `${params.t('pages.productList.filterColor')}: ${params.optionLabels.get(value) || value}`,
    kind: 'color',
    value,
  }));
  const normalizedPetType = normalizePetTypeValue(params.petType);
  if (normalizedPetType) {
    tags.push({
      key: `petType-${normalizedPetType}`,
      label: `${params.t('petDomain.filterSpecies')}: ${params.t(`petDomain.species.${normalizedPetType}`)}`,
      kind: 'petType',
      value: normalizedPetType,
    });
  }
  const normalizedLifeStage = normalizeLifeStageValue(params.lifeStage);
  if (normalizedLifeStage) {
    tags.push({
      key: `lifeStage-${normalizedLifeStage}`,
      label: `${params.t('petDomain.filterLifeStage')}: ${params.t(`petDomain.lifeStages.${normalizedLifeStage}`)}`,
      kind: 'lifeStage',
      value: normalizedLifeStage,
    });
  }
  return tags;
};

export const resolveProductListHasActiveCatalogContext = (params: {
  keyword: string;
  categoryId?: number;
  collection: string;
  discount: boolean;
  activeRefinementCount: number;
}) => Boolean(
  params.keyword.trim()
  || params.categoryId
  || params.collection
  || params.discount
  || params.activeRefinementCount > 0,
);

export const resolveProductListMobileNextStepCopy = (params: {
  t: ProductListTranslate;
  filteredProductsLength: number;
  hasActiveCatalogContext: boolean;
  activeRefinementCount: number;
  productListGuideText: string;
  productCountLabel: string;
}) => {
  const mobileNextStepText = params.filteredProductsLength === 0
    ? params.hasActiveCatalogContext
      ? params.t('pages.productList.loadRecoveryTipFilters')
      : params.t('pages.productList.guideStart')
    : params.productListGuideText;
  const mobileNextStepTitle = params.filteredProductsLength === 0 && params.activeRefinementCount > 0
    ? params.t('pages.productList.activeFilters', { count: params.activeRefinementCount })
    : params.productCountLabel;
  return { mobileNextStepText, mobileNextStepTitle };
};

export const buildProductListActionLabels = (params: {
  t: ProductListTranslate;
  activeRefinementCount: number;
  productCountLabel: string;
  quickAddReadyCount: number;
  heroProduct: Product | null;
  heroProductName: string;
  filteredProductsLength: number;
  shopQuickAddActionLabel?: string;
}) => {
  const productListFilterContextLabel = `${params.t('pages.productList.filters')}: ${params.activeRefinementCount > 0 ? params.t('pages.productList.activeFilters', { count: params.activeRefinementCount }) : params.t('pages.productList.allCategories')}, ${params.productCountLabel}`;
  const openFilterDrawerActionLabel = productListFilterContextLabel;
  const resetRefinementsActionLabel = `${params.t('pages.productList.resetFilters')}: ${productListFilterContextLabel}`;
  const applyRefinementsActionLabel = `${params.t('pages.productList.applyFilters')}: ${productListFilterContextLabel}`;
  const shopBestDealsActionLabel = `${params.t('pages.productList.shopBestDeals')}: ${params.productCountLabel}`;
  const shopQuickAddActionLabel = `${params.t('pages.productList.shopQuickAdd')}: ${params.t('pages.productList.quickAddReady', { count: params.quickAddReadyCount })}`;
  const loadRecoveryContextLabel = `${params.t('pages.productList.fetchFailed')}: ${productListFilterContextLabel}`;
  const refreshCatalogActionLabel = `${params.t('common.refresh')}: ${loadRecoveryContextLabel}`;
  const allCategoriesRecoveryActionLabel = `${params.t('pages.productList.allCategories')}: ${loadRecoveryContextLabel}`;
  const couponsRecoveryActionLabel = `${params.t('pages.productList.loadRecoveryCoupons')}: ${loadRecoveryContextLabel}`;
  const supportRecoveryActionLabel = `${params.t('pages.productList.loadRecoverySupport')}: ${loadRecoveryContextLabel}`;
  const emptyAllCategoriesActionLabel = `${params.t('pages.productList.allCategories')}: ${params.t('pages.productList.empty')}`;
  const emptyResetFiltersActionLabel = `${params.t('pages.productList.resetFilters')}: ${params.t('pages.productList.empty')}, ${productListFilterContextLabel}`;
  const emptyCouponsActionLabel = `${params.t('pages.productList.loadRecoveryCoupons')}: ${params.t('pages.productList.empty')}`;
  const emptyPetFinderActionLabel = `${params.t('nav.petFinder')}: ${params.t('pages.productList.empty')}`;
  const mobilePrimaryActionLabel = params.heroProduct
    ? `${isQuickAddReady(params.heroProduct) ? params.t('pages.productList.addToCart') : params.t('pages.productList.chooseOptionsAction')}: ${params.heroProductName}`
    : params.filteredProductsLength > 0
      ? shopQuickAddActionLabel
      : `${params.t('pages.productList.loadRecoveryCoupons')}: ${params.t('pages.productList.empty')}`;
  const mobileSecondaryActionLabel = params.filteredProductsLength > 0
    ? shopBestDealsActionLabel
    : params.activeRefinementCount > 0
      ? resetRefinementsActionLabel
      : `${params.t('pages.productList.allCategories')}: ${params.t('pages.productList.empty')}`;
  const backToTopActionLabel = params.t('common.backToTop');
  return {
    productListFilterContextLabel,
    openFilterDrawerActionLabel,
    resetRefinementsActionLabel,
    applyRefinementsActionLabel,
    shopBestDealsActionLabel,
    shopQuickAddActionLabel,
    loadRecoveryContextLabel,
    refreshCatalogActionLabel,
    allCategoriesRecoveryActionLabel,
    couponsRecoveryActionLabel,
    supportRecoveryActionLabel,
    emptyAllCategoriesActionLabel,
    emptyResetFiltersActionLabel,
    emptyCouponsActionLabel,
    emptyPetFinderActionLabel,
    mobilePrimaryActionLabel,
    mobileSecondaryActionLabel,
    backToTopActionLabel,
  };
};

export const renderProductListAmountText = (label: string, amount: string): React.ReactNode => {
  const parts = label.split(amount);
  if (parts.length <= 1) return label;
  const children: React.ReactNode[] = [];
  parts.forEach((part, index) => {
    children.push(part);
    if (index < parts.length - 1) {
      children.push(React.createElement('span', { className: 'commerce-money', key: `amount-${index}` }, amount));
    }
  });
  return React.createElement('span', { className: 'product-list__amountPhrase commerce-atomic' }, children);
};

export type ProductListMobileDiscoveryDescriptor = {
  key: string;
  label: string;
  active: boolean;
  intent: 'reset-catalog' | 'deals' | 'smart-devices' | 'top-rated' | 'quick-add' | 'support';
};

export const buildProductListMobileDiscoveryDescriptors = (params: {
  t: ProductListTranslate;
  collection: string;
  keyword: string;
  discount: boolean;
  sortBy: string;
  activeRefinementCount: number;
}): ProductListMobileDiscoveryDescriptor[] => ([
  {
    key: 'all',
    label: params.t('pages.productList.allCategories'),
    active: !params.collection && !params.keyword.trim() && !params.discount && params.sortBy === 'default' && params.activeRefinementCount === 0,
    intent: 'reset-catalog',
  },
  {
    key: 'deals',
    label: params.t('pages.productList.shopBestDeals'),
    active: params.discount || params.sortBy === 'discount-desc',
    intent: 'deals',
  },
  {
    key: 'smart',
    label: params.t('nav.petNav.smartDevices'),
    active: params.collection === 'smart-devices',
    intent: 'smart-devices',
  },
  {
    key: 'rated',
    label: params.t('pages.productList.shopTopRated'),
    active: params.sortBy === 'positive-rate-desc',
    intent: 'top-rated',
  },
  {
    key: 'quick',
    label: params.t('pages.productList.shopQuickAdd'),
    active: params.sortBy === 'quick-add-desc',
    intent: 'quick-add',
  },
  {
    key: 'support',
    label: params.t('footer.helpCenter'),
    active: false,
    intent: 'support',
  },
]);


export type ProductListEmptyDiscoveryDescriptor = {
  key: string;
  title: string;
  text: string;
  ariaLabel: string;
  primary?: boolean;
  iconKey: 'filter' | 'fire' | 'gift' | 'support';
  intent: 'reset-refinements' | 'all-categories' | 'deals' | 'coupons' | 'support';
};

export const buildProductListEmptyDiscoveryDescriptors = (params: {
  t: ProductListTranslate;
  activeRefinementCount: number;
  resetRefinementsActionLabel: string;
  emptyAllCategoriesActionLabel: string;
}): ProductListEmptyDiscoveryDescriptor[] => ([
  {
    key: 'catalog',
    title: params.activeRefinementCount > 0
      ? params.t('pages.productList.resetFilters')
      : params.t('pages.productList.allCategories'),
    text: params.t('pages.productList.loadRecoveryTipFilters'),
    ariaLabel: params.activeRefinementCount > 0
      ? params.resetRefinementsActionLabel
      : params.emptyAllCategoriesActionLabel,
    primary: true,
    iconKey: 'filter',
    intent: params.activeRefinementCount > 0 ? 'reset-refinements' : 'all-categories',
  },
  {
    key: 'deals',
    title: params.t('pages.productList.shopBestDeals'),
    text: params.t('pages.productList.guideStart'),
    ariaLabel: `${params.t('pages.productList.shopBestDeals')}: ${params.t('pages.productList.empty')}`,
    iconKey: 'fire',
    intent: 'deals',
  },
  {
    key: 'coupons',
    title: params.t('pages.productList.loadRecoveryCoupons'),
    text: params.t('pages.productList.loadRecoveryText'),
    ariaLabel: `${params.t('pages.productList.loadRecoveryCoupons')}: ${params.t('pages.productList.empty')}`,
    iconKey: 'gift',
    intent: 'coupons',
  },
  {
    key: 'support',
    title: params.t('pages.productList.loadRecoverySupport'),
    text: params.t('pages.productList.loadRecoveryTipSupport'),
    ariaLabel: `${params.t('pages.productList.loadRecoverySupport')}: ${params.t('pages.productList.empty')}`,
    iconKey: 'support',
    intent: 'support',
  },
]);

export type ProductListMobileNextStepDescriptor = {
  key: string;
  label: string;
  primary: boolean;
  iconKey: 'reload' | 'filter' | 'search' | 'gift' | 'fire' | 'cart';
  intent: 'reset-refinements' | 'open-filters' | 'reset-catalog' | 'coupons' | 'deals' | 'quick-add';
};

export const buildProductListMobileNextStepDescriptors = (params: {
  t: ProductListTranslate;
  filteredProductsLength: number;
  activeRefinementCount: number;
  hasActiveCatalogContext: boolean;
  bestValueCount: number;
  quickAddReadyCount: number;
}): ProductListMobileNextStepDescriptor[] => {
  if (params.filteredProductsLength === 0) {
    return [
      {
        key: 'recover',
        label: params.activeRefinementCount > 0
          ? params.t('pages.productList.resetFilters')
          : params.t('pages.productList.filters'),
        primary: params.activeRefinementCount > 0,
        iconKey: params.activeRefinementCount > 0 ? 'reload' : 'filter',
        intent: params.activeRefinementCount > 0 ? 'reset-refinements' : 'open-filters',
      },
      {
        key: 'catalog',
        label: params.t('pages.productList.allCategories'),
        primary: params.activeRefinementCount === 0 && params.hasActiveCatalogContext,
        iconKey: 'search',
        intent: 'reset-catalog',
      },
      {
        key: 'coupons',
        label: params.t('pages.productList.loadRecoveryCoupons'),
        primary: !params.hasActiveCatalogContext,
        iconKey: 'gift',
        intent: 'coupons',
      },
    ];
  }
  return [
    {
      key: 'filter',
      label: params.t('pages.productList.filters'),
      primary: params.activeRefinementCount > 0,
      iconKey: 'filter',
      intent: 'open-filters',
    },
    {
      key: 'deals',
      label: params.t('pages.productList.shopBestDeals'),
      primary: params.bestValueCount > 0,
      iconKey: 'fire',
      intent: 'deals',
    },
    {
      key: 'quick',
      label: params.t('pages.productList.shopQuickAdd'),
      primary: params.quickAddReadyCount > 0,
      iconKey: 'cart',
      intent: 'quick-add',
    },
  ];
};

export type ProductListActiveResultContextIntent =
  | 'keyword'
  | 'collection'
  | 'discount'
  | 'refinement'
  | 'sort';

export type ProductListActiveResultContextDescriptor = {
  key: string;
  label: string;
  iconKey: 'search' | 'gift' | 'fire' | 'filter' | 'barChart';
  intent: ProductListActiveResultContextIntent;
  refinementKey?: string;
};

export const buildProductListActiveResultContextDescriptors = (params: {
  t: ProductListTranslate;
  keyword: string;
  collection?: string | null;
  collectionLabel?: string | null;
  discount: boolean;
  activeRefinementTags: Array<{ key: string; label: string }>;
  sortBy: string;
  currentSortLabel: string;
}): ProductListActiveResultContextDescriptor[] => {
  const descriptors: ProductListActiveResultContextDescriptor[] = [];
  const keyword = params.keyword.trim();
  if (keyword) {
    descriptors.push({
      key: 'keyword',
      label: `${params.t('common.search')}: ${keyword}`,
      iconKey: 'search',
      intent: 'keyword',
    });
  }
  if (params.collection) {
    descriptors.push({
      key: 'collection',
      label: String(params.collectionLabel || params.collection),
      iconKey: 'gift',
      intent: 'collection',
    });
  }
  if (params.discount) {
    descriptors.push({
      key: 'discount',
      label: params.t('pages.productList.shopBestDeals'),
      iconKey: 'fire',
      intent: 'discount',
    });
  }
  params.activeRefinementTags.forEach((tag) => {
    descriptors.push({
      key: `refinement-${tag.key}`,
      label: tag.label,
      iconKey: 'filter',
      intent: 'refinement',
      refinementKey: tag.key,
    });
  });
  if (params.sortBy !== 'default') {
    descriptors.push({
      key: 'sort',
      label: `${params.t('pages.productList.sortLabel')}: ${params.currentSortLabel}`,
      iconKey: 'barChart',
      intent: 'sort',
    });
  }
  return descriptors;
};

/** Assemble ProductListMainShell prop bag in one pure surface for residual modularization. */
export const buildProductListMainShellProps = <T extends Record<string, unknown>>(props: T): T => props;


export type ProductListFilterOption = {
  label: string;
  value: string;
  count?: number;
  swatch?: string;
};

export const buildProductListPetSizeOptions = (t: ProductListTranslate): ProductListFilterOption[] => [
  { label: t('pages.profile.petSizeSmall'), value: 'Small' },
  { label: t('pages.profile.petSizeMedium'), value: 'Medium' },
  { label: t('pages.profile.petSizeLarge'), value: 'Large' },
];

export const buildProductListMaterialOptions = (t: ProductListTranslate): ProductListFilterOption[] => [
  { label: t('pages.productList.materialCotton'), value: 'Cotton' },
  { label: t('pages.productList.materialNylon'), value: 'Nylon' },
  { label: t('pages.productList.materialSilicone'), value: 'Silicone' },
  { label: t('pages.productList.materialWood'), value: 'Wood' },
];

export const buildProductListColorOptions = (t: ProductListTranslate): ProductListFilterOption[] => [
  { label: t('pages.productList.colorBlack'), value: 'Black', swatch: '#1f2933' },
  { label: t('pages.productList.colorBlue'), value: 'Blue', swatch: '#2563eb' },
  { label: t('pages.productList.colorGreen'), value: 'Green', swatch: '#16a34a' },
  { label: t('pages.productList.colorPink'), value: 'Pink', swatch: '#ec4899' },
];

export const buildProductListOptionLabelMap = (params: {
  petSizeOptions: ProductListFilterOption[];
  materialOptions: ProductListFilterOption[];
  colorOptions: ProductListFilterOption[];
}) => new Map([
  ...params.petSizeOptions.map((option) => [option.value, option.label] as const),
  ...params.materialOptions.map((option) => [option.value, option.label] as const),
  ...params.colorOptions.map((option) => [option.value, option.label] as const),
]);

export const deriveProductListVisibleCategories = (params: {
  categories: CategoryPublic[];
  collectionProducts: Product[];
  usingServerPagination: boolean;
  collection?: string | null;
  keyword: string;
  categoryId?: number;
}): CategoryPublic[] => {
  if (params.usingServerPagination && !params.collection) {
    return params.categories;
  }
  const hasActiveCatalogNarrowing = Boolean(params.collection || params.keyword.trim() || params.categoryId);
  if (params.collectionProducts.length === 0) {
    return hasActiveCatalogNarrowing ? [] : params.categories;
  }
  const sourceProducts = params.collectionProducts;
  if (sourceProducts.length === 0) {
    return params.categories;
  }
  const categoryById = new Map(params.categories.map((category) => [category.id, category]));
  const visibleIds = new Set<number>();
  sourceProducts.forEach((product) => {
    let currentId: number | undefined | null = product.categoryId;
    while (currentId) {
      const category = categoryById.get(currentId);
      if (!category || visibleIds.has(category.id)) {
        break;
      }
      visibleIds.add(category.id);
      currentId = category.parentId;
    }
  });
  return params.categories.filter((category) => visibleIds.has(category.id));
};
