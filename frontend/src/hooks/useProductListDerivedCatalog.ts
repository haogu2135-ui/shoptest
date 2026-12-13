import { useMemo, useRef } from 'react';
import type { ProductPublic as Product } from '../types';
import type { ProductViewPreferences } from '../utils/productViewPreferences';
import {
  buildPersonalizedSortContext,
  deriveProductListInsights,
  filterCollectionProducts,
  filterProductsByRefinements,
  isPriceFilterActive,
  isQuickAddReady,
  pickCheckoutPathProducts,
  pickHeroProduct,
  pickRecommendedProduct,
  resolveActiveFilterCount,
  resolveDisplayedPriceRange,
  resolveMaxCatalogPrice,
  resolvePaginatedProducts,
  resolvePriceStep,
  sortProductList,
} from '../pages/productListHelpers';

type UseProductListDerivedCatalogArgs = {
  products: Product[];
  personalizedProducts: Product[];
  viewPreferences: ProductViewPreferences;
  usingServerPagination: boolean;
  collection: string;
  keyword: string;
  priceRange: [number, number];
  priceMax?: number | null;
  priceFilterTouched: boolean;
  brand?: string;
  inStockOnly?: boolean;
  minRating?: number;
  petSizes: string[];
  materials: string[];
  colors: string[];
  petType?: string;
  lifeStage?: string;
  sortBy: string;
  categoryId?: number;
  productTotal: number;
  currentPage: number;
  pageSize: number;
};

export const useProductListDerivedCatalog = ({
  products,
  personalizedProducts,
  viewPreferences,
  usingServerPagination,
  collection,
  keyword,
  priceRange,
  priceMax,
  priceFilterTouched,
  brand = '',
  inStockOnly = false,
  minRating,
  petSizes,
  materials,
  colors,
  petType = '',
  lifeStage = '',
  sortBy,
  categoryId,
  productTotal,
  currentPage,
  pageSize,
}: UseProductListDerivedCatalogArgs) => {
  const collectionProducts = useMemo(
    () => filterCollectionProducts(products, { collection, keyword, usingServerPagination }),
    [collection, keyword, products, usingServerPagination],
  );

  const highWaterMaxPriceRef = useRef(0);
  const hasRefinementSelections = priceFilterTouched
    || Boolean(brand)
    || Boolean(inStockOnly)
    || minRating !== undefined
    || petSizes.length > 0
    || materials.length > 0
    || colors.length > 0
    || Boolean(petType)
    || Boolean(lifeStage);

  const maxCatalogPrice = useMemo(() => {
    const pageMaxPrice = resolveMaxCatalogPrice(collectionProducts);
    if (!hasRefinementSelections && collectionProducts.length > 0) {
      highWaterMaxPriceRef.current = pageMaxPrice;
      return pageMaxPrice;
    }
    const requestedUpperBound = priceMax !== undefined ? priceMax : priceRange[1];
    const ceilingCandidate = requestedUpperBound !== null && Number.isFinite(requestedUpperBound) && requestedUpperBound > 0
      ? requestedUpperBound
      : (Number.isFinite(priceRange[0]) && priceRange[0] > 0 ? priceRange[0] : 0);
    const requestedCeiling = priceFilterTouched && ceilingCandidate > 0
      ? Math.ceil(ceilingCandidate / 10) * 10
      : 0;
    const nextCeiling = Math.max(pageMaxPrice, highWaterMaxPriceRef.current, requestedCeiling);
    highWaterMaxPriceRef.current = nextCeiling;
    return nextCeiling;
  }, [collectionProducts, hasRefinementSelections, priceFilterTouched, priceMax, priceRange]);

  const priceStep = resolvePriceStep(maxCatalogPrice);

  const displayedPriceRange = useMemo(
    () => resolveDisplayedPriceRange(priceRange, maxCatalogPrice),
    [maxCatalogPrice, priceRange],
  );

  const hasOpenUpperBound = priceFilterTouched && priceMax === null && displayedPriceRange[0] > 0;
  // The current results may all cost less than the explicit URL ceiling.
  const priceFilterActive = (priceFilterTouched && priceMax != null)
    || isPriceFilterActive(priceFilterTouched, displayedPriceRange, maxCatalogPrice);
  const activeFilterCount = resolveActiveFilterCount(priceFilterActive, petSizes, materials, colors, brand, inStockOnly, minRating, petType, lifeStage);
  const activeRefinementCount = activeFilterCount + (categoryId ? 1 : 0);

  const filteredProducts = useMemo(
    () => (usingServerPagination
      ? collectionProducts
      : filterProductsByRefinements(collectionProducts, {
        priceFilterActive,
        displayedPriceRange: hasOpenUpperBound
          ? [displayedPriceRange[0], Number.POSITIVE_INFINITY]
          : displayedPriceRange,
        brand,
        inStockOnly,
        minRating,
        petSizes,
        materials,
        colors,
        petType,
        lifeStage,
      })),
    [brand, collectionProducts, colors, displayedPriceRange, hasOpenUpperBound, inStockOnly, lifeStage, materials, minRating, petSizes, petType, priceFilterActive, usingServerPagination],
  );

  const personalizedSortContext = useMemo(
    () => buildPersonalizedSortContext(personalizedProducts, viewPreferences),
    [personalizedProducts, viewPreferences],
  );

  const sortedProducts = useMemo(
    () => sortProductList(filteredProducts, sortBy, personalizedSortContext, usingServerPagination),
    [filteredProducts, personalizedSortContext, sortBy, usingServerPagination],
  );

  const productCountForUi = usingServerPagination ? productTotal : sortedProducts.length;

  const productListInsights = useMemo(
    () => deriveProductListInsights(filteredProducts),
    [filteredProducts],
  );

  const checkoutPathProducts = useMemo(
    () => pickCheckoutPathProducts(sortedProducts),
    [sortedProducts],
  );
  const checkoutPathReadyCount = checkoutPathProducts.filter(isQuickAddReady).length;

  const recommendedProduct = useMemo(
    () => pickRecommendedProduct(filteredProducts, personalizedSortContext),
    [filteredProducts, personalizedSortContext],
  );

  const heroProduct = useMemo(
    () => pickHeroProduct(recommendedProduct, sortedProducts),
    [recommendedProduct, sortedProducts],
  );

  const paginatedProducts = useMemo(
    () => resolvePaginatedProducts(sortedProducts, {
      usingServerPagination,
      currentPage,
      pageSize,
    }),
    [currentPage, pageSize, sortedProducts, usingServerPagination],
  );

  return {
    collectionProducts,
    maxCatalogPrice,
    priceStep,
    displayedPriceRange,
    priceFilterActive,
    activeFilterCount,
    activeRefinementCount,
    filteredProducts,
    sortedProducts,
    productCountForUi,
    productListInsights,
    checkoutPathProducts,
    checkoutPathReadyCount,
    recommendedProduct,
    heroProduct,
    paginatedProducts,
  };
};
