import React, { useCallback, useEffect } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { addAppScrollListener, getAppScrollMetrics, scrollAppToTop } from '../utils/nativeScroll';
import {
  MAX_SEARCH_HISTORY,
  VALID_COLORS,
  VALID_MATERIALS,
  normalizeBrandValue,
  normalizeCollectionValue,
  normalizeOptionValues,
  normalizePageNumber,
  normalizePetSizeValues,
  normalizePetTypeValue,
  normalizeLifeStageValue,
  normalizeSearchValue,
  normalizeSortValue,
  parseMinRatingParam,
  writeSearchHistory,
  type ProductListUrlOverrides,
} from '../pages/productListHelpers';

type ProductListNavigationUrlOverrides = ProductListUrlOverrides & {
  maxPrice?: number | null;
};

type UseProductListNavigationArgs = {
  navigate: NavigateFunction;
  categoryId: number | undefined;
  collection: string;
  colors: string[];
  discount: boolean;
  keyword: string;
  brand: string;
  inStockOnly: boolean;
  minRating?: number;
  materials: string[];
  petSizes: string[];
  petType?: string;
  lifeStage?: string;
  priceFilterTouched: boolean;
  priceRange: [number, number];
  priceMax?: number | null;
  sortBy: string;
  searchHistory: string[];
  maxCatalogPrice: number;
  pageSize: number;
  productCountForUi: number;
  usingServerPagination: boolean;
  priceRangeMaxRef: MutableRefObject<number>;
  setCategoryId: Dispatch<SetStateAction<number | undefined>>;
  setBrand: Dispatch<SetStateAction<string>>;
  setInStockOnly: Dispatch<SetStateAction<boolean>>;
  setMinRating: Dispatch<SetStateAction<number | undefined>>;
  setColors: Dispatch<SetStateAction<string[]>>;
  setCurrentPage: Dispatch<SetStateAction<number>>;
  setFilterDrawerOpen: Dispatch<SetStateAction<boolean>>;
  setMaterials: Dispatch<SetStateAction<string[]>>;
  setPetSizes: Dispatch<SetStateAction<string[]>>;
  setPetType?: Dispatch<SetStateAction<string>>;
  setLifeStage?: Dispatch<SetStateAction<string>>;
  setPriceFilterTouched: Dispatch<SetStateAction<boolean>>;
  setPriceRange: Dispatch<SetStateAction<[number, number]>>;
  setPriceMax?: Dispatch<SetStateAction<number | null>>;
  setSearchHistory: Dispatch<SetStateAction<string[]>>;
  setShowBackToTop: Dispatch<SetStateAction<boolean>>;
  setSortBy: Dispatch<SetStateAction<string>>;
};

export const useProductListNavigation = ({
  navigate,
  categoryId,
  collection,
  colors,
  discount,
  keyword,
  brand,
  inStockOnly,
  minRating,
  materials,
  petSizes,
  petType = '',
  lifeStage = '',
  priceFilterTouched,
  priceRange,
  priceMax,
  sortBy,
  searchHistory,
  maxCatalogPrice,
  pageSize,
  productCountForUi,
  usingServerPagination,
  priceRangeMaxRef,
  setCategoryId,
  setBrand,
  setInStockOnly,
  setMinRating,
  setColors,
  setCurrentPage,
  setFilterDrawerOpen,
  setMaterials,
  setPetSizes,
  setPetType,
  setLifeStage,
  setPriceFilterTouched,
  setPriceRange,
  setPriceMax,
  setSearchHistory,
  setShowBackToTop,
  setSortBy,
}: UseProductListNavigationArgs) => {
  const buildProductsUrl = useCallback((overrides: ProductListNavigationUrlOverrides = {}) => {
    const nextCollection = normalizeCollectionValue(overrides.collection ?? collection);
    const nextKeyword = normalizeSearchValue(overrides.keyword ?? keyword);
    const nextCategoryId = Object.prototype.hasOwnProperty.call(overrides, 'categoryId')
      ? overrides.categoryId
      : categoryId;
    const nextDiscount = overrides.discount ?? discount;
    const nextSort = normalizeSortValue(overrides.sortBy ?? sortBy);
    const nextBrand = normalizeBrandValue(
      Object.prototype.hasOwnProperty.call(overrides, 'brand') ? overrides.brand : brand,
    );
    const nextInStockOnly = overrides.inStockOnly ?? inStockOnly;
    const nextMinRating = Object.prototype.hasOwnProperty.call(overrides, 'minRating')
      ? (overrides.minRating !== undefined ? parseMinRatingParam(String(overrides.minRating)) : undefined)
      : minRating;
    const nextPetSizes = normalizePetSizeValues(overrides.petSizes ?? petSizes);
    const nextMaterials = normalizeOptionValues(overrides.materials ?? materials, VALID_MATERIALS);
    const nextColors = normalizeOptionValues(overrides.colors ?? colors, VALID_COLORS);
    const nextPetType = normalizePetTypeValue(
      Object.prototype.hasOwnProperty.call(overrides, 'petType') ? overrides.petType : petType,
    );
    const nextLifeStage = normalizeLifeStageValue(
      Object.prototype.hasOwnProperty.call(overrides, 'lifeStage') ? overrides.lifeStage : lifeStage,
    );
    const nextPriceFilterTouched = overrides.priceFilterTouched ?? priceFilterTouched;
    const nextPriceRange = overrides.priceRange ?? priceRange;
    const nextMaxPrice = Object.prototype.hasOwnProperty.call(overrides, 'maxPrice')
      ? overrides.maxPrice
      : Object.prototype.hasOwnProperty.call(overrides, 'priceRange')
        ? (overrides.priceRange ? overrides.priceRange[1] : null)
        : (priceMax !== undefined ? priceMax : nextPriceRange[1]);
    const nextPage = normalizePageNumber(overrides.page ?? 1);
    const params = new URLSearchParams();
    if (nextCollection) params.set('collection', nextCollection);
    if (nextKeyword) params.set('keyword', nextKeyword);
    if (nextCategoryId) params.set('categoryId', nextCategoryId.toString());
    if (nextDiscount) params.set('discount', 'true');
    if (nextSort !== 'default') params.set('sort', nextSort);
    if (nextBrand) params.set('brand', nextBrand);
    if (nextInStockOnly) params.set('inStockOnly', 'true');
    if (nextMinRating !== undefined) params.set('minRating', String(nextMinRating));
    nextPetSizes.forEach((size) => params.append('petSize', size));
    nextMaterials.forEach((material) => params.append('material', material));
    nextColors.forEach((color) => params.append('color', color));
    if (nextPetType) params.set('petType', nextPetType);
    if (nextLifeStage) params.set('lifeStage', nextLifeStage);
    if (nextPriceFilterTouched) {
      if (nextPriceRange[0] > 0) params.set('minPrice', String(nextPriceRange[0]));
      if (nextMaxPrice !== null && nextMaxPrice !== undefined && nextMaxPrice >= 0) {
        params.set('maxPrice', String(nextMaxPrice));
      }
    }
    if (nextPage > 1) params.set('page', String(nextPage));
    return `/products${params.toString() ? '?' + params.toString() : ''}`;
  }, [brand, categoryId, collection, colors, discount, inStockOnly, keyword, lifeStage, materials, minRating, petSizes, petType, priceFilterTouched, priceMax, priceRange, sortBy]);

  const updateBrand = useCallback((nextBrand: string) => {
    const normalizedBrand = normalizeBrandValue(nextBrand);
    setBrand(normalizedBrand);
    setCurrentPage(1);
    navigate(buildProductsUrl({ brand: normalizedBrand }));
  }, [buildProductsUrl, navigate, setBrand, setCurrentPage]);

  const updateInStockOnly = useCallback((nextInStockOnly: boolean) => {
    setInStockOnly(nextInStockOnly);
    setCurrentPage(1);
    navigate(buildProductsUrl({ inStockOnly: nextInStockOnly }));
  }, [buildProductsUrl, navigate, setCurrentPage, setInStockOnly]);

  const updateMinRating = useCallback((nextMinRating?: number) => {
    const normalizedRating = nextMinRating !== undefined ? parseMinRatingParam(String(nextMinRating)) : undefined;
    setMinRating(normalizedRating);
    setCurrentPage(1);
    navigate(buildProductsUrl({ minRating: normalizedRating }));
  }, [buildProductsUrl, navigate, setCurrentPage, setMinRating]);

  const updatePetSizes = useCallback((nextSizes: string[]) => {
    const normalizedSizes = normalizePetSizeValues(nextSizes);
    setPetSizes(normalizedSizes);
    setCurrentPage(1);
    navigate(buildProductsUrl({ petSizes: normalizedSizes }));
  }, [buildProductsUrl, navigate, setCurrentPage, setPetSizes]);

  const updateMaterials = useCallback((nextMaterials: string[]) => {
    const normalizedMaterials = normalizeOptionValues(nextMaterials, VALID_MATERIALS);
    setMaterials(normalizedMaterials);
    setCurrentPage(1);
    navigate(buildProductsUrl({ materials: normalizedMaterials }));
  }, [buildProductsUrl, navigate, setCurrentPage, setMaterials]);

  const updateColors = useCallback((nextColors: string[]) => {
    const normalizedColors = normalizeOptionValues(nextColors, VALID_COLORS);
    setColors(normalizedColors);
    setCurrentPage(1);
    navigate(buildProductsUrl({ colors: normalizedColors }));
  }, [buildProductsUrl, navigate, setColors, setCurrentPage]);

  const updatePetType = useCallback((nextPetType: string) => {
    const normalized = normalizePetTypeValue(nextPetType);
    setPetType?.(normalized);
    setCurrentPage(1);
    navigate(buildProductsUrl({ petType: normalized }));
  }, [buildProductsUrl, navigate, setCurrentPage, setPetType]);

  const updateLifeStage = useCallback((nextLifeStage: string) => {
    const normalized = normalizeLifeStageValue(nextLifeStage);
    setLifeStage?.(normalized);
    setCurrentPage(1);
    navigate(buildProductsUrl({ lifeStage: normalized }));
  }, [buildProductsUrl, navigate, setCurrentPage, setLifeStage]);

  const commitPriceRange = useCallback((nextRange: [number, number | null]) => {
    const normalizedMin = Math.max(0, Number.isFinite(nextRange[0]) ? nextRange[0] : 0);
    const hasUpperBound = nextRange[1] !== null && Number.isFinite(nextRange[1]);
    const normalizedMax = hasUpperBound ? Math.max(normalizedMin, nextRange[1] as number) : null;
    const sliderRange: [number, number] = normalizedMax !== null
      ? [Math.min(normalizedMin, normalizedMax), normalizedMax]
      : [normalizedMin, Math.max(maxCatalogPrice, normalizedMin)];
    setPriceFilterTouched(true);
    setPriceRange(sliderRange);
    setPriceMax?.(normalizedMax);
    setCurrentPage(1);
    navigate(buildProductsUrl({
      priceRange: sliderRange,
      maxPrice: normalizedMax,
      priceFilterTouched: true,
    }));
  }, [buildProductsUrl, maxCatalogPrice, navigate, setCurrentPage, setPriceFilterTouched, setPriceMax, setPriceRange]);

  useEffect(() => {
    setPriceRange((currentRange) => {
      if (!priceFilterTouched) {
        const normalizedRange: [number, number] = [0, maxCatalogPrice];
        return normalizedRange[0] === currentRange[0] && normalizedRange[1] === currentRange[1]
          ? currentRange
          : normalizedRange;
      }
      if (priceMax === null) {
        const nextMin = Math.max(0, currentRange[0]);
        const nextMax = Math.max(maxCatalogPrice, nextMin);
        const normalizedRange: [number, number] = [nextMin, nextMax];
        return normalizedRange[0] === currentRange[0] && normalizedRange[1] === currentRange[1]
          ? currentRange
          : normalizedRange;
      }
      if (priceMax !== undefined) return currentRange;
      const previousMax = priceRangeMaxRef.current;
      const effectiveCeiling = Math.max(maxCatalogPrice, currentRange[1]);
      const followsCatalogMax = previousMax > 0 && currentRange[1] >= previousMax && maxCatalogPrice > previousMax;
      const nextMin = Math.min(currentRange[0], effectiveCeiling);
      const nextMax = followsCatalogMax ? effectiveCeiling : Math.min(currentRange[1], effectiveCeiling);
      const normalizedRange: [number, number] = [nextMin, Math.max(nextMin, nextMax)];
      return normalizedRange[0] === currentRange[0] && normalizedRange[1] === currentRange[1]
        ? currentRange
        : normalizedRange;
    });
    priceRangeMaxRef.current = priceFilterTouched
      ? Math.max(priceRangeMaxRef.current, maxCatalogPrice)
      : maxCatalogPrice;
  }, [maxCatalogPrice, priceFilterTouched, priceMax, priceRangeMaxRef, setPriceRange]);

  const applySort = useCallback((nextSort: string) => {
    const normalizedSort = normalizeSortValue(nextSort);
    setSortBy(normalizedSort);
    setCurrentPage(1);
    navigate(buildProductsUrl({ sortBy: normalizedSort }));
  }, [buildProductsUrl, navigate, setCurrentPage, setSortBy]);

  const handleSearch = useCallback((value: string) => {
    const trimmed = normalizeSearchValue(value);
    if (trimmed) {
      const nextHistory = [trimmed, ...searchHistory.filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, MAX_SEARCH_HISTORY);
      setSearchHistory(nextHistory);
      writeSearchHistory(nextHistory);
    }
    navigate(buildProductsUrl({ keyword: trimmed }));
  }, [buildProductsUrl, navigate, searchHistory, setSearchHistory]);

  const handleSearchTermKeyDown = useCallback((event: React.KeyboardEvent<HTMLElement>, term: string) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    handleSearch(term);
  }, [handleSearch]);

  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    writeSearchHistory([]);
  }, [setSearchHistory]);

  const resetFilters = useCallback(() => {
    setPriceRange([0, maxCatalogPrice]);
    setPriceMax?.(null);
    setPriceFilterTouched(false);
    setBrand('');
    setInStockOnly(false);
    setMinRating(undefined);
    setPetSizes([]);
    setMaterials([]);
    setColors([]);
    setPetType?.('');
    setLifeStage?.('');
    setCurrentPage(1);
    navigate(buildProductsUrl({
      brand: '',
      inStockOnly: false,
      minRating: undefined,
      petSizes: [],
      materials: [],
      colors: [],
      petType: '',
      lifeStage: '',
      priceRange: [0, maxCatalogPrice],
      maxPrice: null,
      priceFilterTouched: false,
    }));
  }, [
    buildProductsUrl,
    maxCatalogPrice,
    navigate,
    setBrand,
    setColors,
    setCurrentPage,
    setInStockOnly,
    setLifeStage,
    setMaterials,
    setMinRating,
    setPetSizes,
    setPetType,
    setPriceFilterTouched,
    setPriceMax,
    setPriceRange,
  ]);

  const handleCategoryChange = useCallback((cid: number | undefined) => {
    setCategoryId(cid);
    navigate(buildProductsUrl({ categoryId: cid }));
    setFilterDrawerOpen(false);
  }, [buildProductsUrl, navigate, setCategoryId, setFilterDrawerOpen]);

  const handleProductPageChange = useCallback((nextPage: number) => {
    const totalPages = Math.max(1, Math.ceil(productCountForUi / pageSize));
    const normalizedPage = Math.min(totalPages, normalizePageNumber(nextPage));
    setCurrentPage(normalizedPage);
    if (usingServerPagination) {
      navigate(buildProductsUrl({ page: normalizedPage }));
    }
    scrollAppToTop('smooth');
  }, [buildProductsUrl, navigate, pageSize, productCountForUi, setCurrentPage, usingServerPagination]);

  const updateBackToTopVisibility = useCallback(() => {
    const metrics = getAppScrollMetrics();
    setShowBackToTop(metrics.scrollTop > 640 && metrics.scrollHeight > metrics.viewportHeight + 320);
  }, [setShowBackToTop]);

  useEffect(() => {
    updateBackToTopVisibility();
    return addAppScrollListener(updateBackToTopVisibility, { passive: true });
  }, [updateBackToTopVisibility]);

  const handleBackToTop = useCallback(() => {
    setShowBackToTop(false);
    scrollAppToTop('smooth');
  }, [setShowBackToTop]);

  return {
    buildProductsUrl,
    updateBrand,
    updateInStockOnly,
    updateMinRating,
    updatePetSizes,
    updateMaterials,
    updateColors,
    updatePetType,
    updateLifeStage,
    commitPriceRange,
    applySort,
    handleSearch,
    handleSearchTermKeyDown,
    clearSearchHistory,
    resetFilters,
    handleCategoryChange,
    handleProductPageChange,
    handleBackToTop,
  };
};
