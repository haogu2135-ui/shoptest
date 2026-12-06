import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShopIcon, SI } from '../components/ShopIcon';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { BrandPublic, CatalogFacetsResponse, CategoryPublic, PetProfile, ProductPublic as Product } from '../types';
import { flattenCategoryTree, getDisplayCategoryRoots, getLocalizedCategoryValue } from '../utils/categoryTree';
import type { CategoryTreeNode } from '../utils/categoryTree';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { buildItemListStructuredData, buildWebsiteStructuredData } from '../utils/structuredData';
import { useMarket } from '../hooks/useMarket';
import { convertMxnToMarketAmount } from '../utils/market';
import { getBundleInfo } from '../utils/bundle';
import { readCompareProductIds } from '../utils/productCompare';
import { getCachedActiveStockAlerts, isStockAlertAuthenticated, readStockAlerts } from '../utils/stockAlerts';
import { getLowStockCount } from '../utils/conversionConfig';
import { loadProductViewPreferences } from '../utils/productViewPreferences';
import { getProductOptionGroups, getProductVariants, optionValueIsCompatible } from '../utils/productOptions';
import { getLocalizedOptionLabel } from '../utils/localizedProductOptions';
import { dispatchDomEvent } from '../utils/domEvents';
import { loadGuestSupportContext } from '../utils/guestSupportContext';
import { hasStoredValue, setLocalStorageItem } from '../utils/safeStorage';
import { useNativeBackHandler } from '../utils/nativeBack';
import {
  PRODUCT_LIST_FILTER_HINT_KEY,
  PRODUCT_LIST_PAGE_SIZE,
  DEFAULT_PRICE_RANGE,
  readProductListViewMode,
  writeProductListViewMode,
  readSearchHistory,
  normalizeBrandValue,
  normalizeSearchValue,
  normalizeSortValue,
  normalizePetSizeValues,
  normalizePetTypeValue,
  normalizeLifeStageValue,
  normalizeCollectionValue,
  parseMinRatingParam,
  parsePositiveId,
  parsePriceParam,
  getDefaultCatalogTitle,
  normalizeCatalogTitle,
  type ActiveResultContextAction,
  type ProductListViewMode,
  getPrice,
  buildProductListActionLabels,
  buildProductListActiveRefinementTagData,
  buildProductListActiveResultContextDescriptors,
  buildProductListBadges,
  buildProductListColorOptions,
  buildProductListEmptyDiscoveryDescriptors,
  buildProductListGuideText,
  buildProductListMainShellProps,
  buildProductListMaterialOptions,
  buildProductListMobileDiscoveryDescriptors,
  buildProductListMobileNextStepDescriptors,
  buildProductListOptionLabelMap,
  buildProductListPetSizeOptions,
  buildProductListResultContextTags,
  buildProductListSortOptions,
  deriveProductListCatalogPresentation,
  deriveProductListVisibleCategories,
  renderProductListAmountText,
  resolveProductListCollectionLabel,
  resolveProductListHasActiveCatalogContext,
  resolveProductListMobileNextStepCopy,
} from './productListHelpers';
import {
  ProductListCategoryPanel,
  ProductListFilterPanel,
  type ProductListDiscoveryAction,
} from './productListPanels';
import { consumePreselectedQuickAddOptions, ProductListActivePetContext } from './productListCard';
import {
  ProductListMainShell,
  type ProductListMainShellProps,
} from './productListShellPanels';
import { useProductListCatalog } from '../hooks/useProductListCatalog';
import { useProductListProductActions } from '../hooks/useProductListProductActions';
import { useProductListSessionData } from '../hooks/useProductListSessionData';
import { useProductListNavigation } from '../hooks/useProductListNavigation';
import { useProductListDerivedCatalog } from '../hooks/useProductListDerivedCatalog';
import { usePetProfiles } from '../hooks/usePetProfiles';
import './ProductList.css';

const COMPARE_UPDATED_EVENT = 'shop:compare-updated';

const resolvePetSpeciesKeyword = (pet: PetProfile | null | undefined): string => {
  if (!pet) return '';
  const petType = String(pet.petType || '').trim().toUpperCase();
  if (petType === 'DOG') return 'dog';
  if (petType === 'CAT') return 'cat';
  if (petType === 'SMALL_PET') return 'small pet';
  const normalized = petType.toLowerCase().replace(/_/g, ' ').trim();
  return normalized || 'pet';
};

const ProductList: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryPublic[]>([]);
  const [brands, setBrands] = useState<BrandPublic[]>([]);
  const [activeBrandDetail, setActiveBrandDetail] = useState<BrandPublic | null>(null);
  const [catalogFacets, setCatalogFacets] = useState<CatalogFacetsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [usingCatalogSnapshot, setUsingCatalogSnapshot] = useState(false);
  const [keyword, setKeyword] = useState(normalizeSearchValue(searchParams.get('keyword') || ''));
  const [categoryId, setCategoryId] = useState<number | undefined>(parsePositiveId(searchParams.get('categoryId')));
  const [discount, setDiscount] = useState(searchParams.get('discount') === 'true');
  const [brand, setBrand] = useState(normalizeBrandValue(searchParams.get('brand')));
  const [inStockOnly, setInStockOnly] = useState(searchParams.get('inStockOnly') === 'true');
  const [minRating, setMinRating] = useState<number | undefined>(parseMinRatingParam(searchParams.get('minRating')));
  const [viewMode, setViewMode] = useState<ProductListViewMode>(() => readProductListViewMode());
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [sortBy, setSortBy] = useState<string>(normalizeSortValue(searchParams.get('sort')));
  const [priceRange, setPriceRange] = useState<[number, number]>(DEFAULT_PRICE_RANGE);
  const [priceMax, setPriceMax] = useState<number | null>(() => parsePriceParam(searchParams.get('maxPrice')) ?? null);
  const [priceFilterTouched, setPriceFilterTouched] = useState(false);
  const [petSizes, setPetSizes] = useState<string[]>(
    normalizePetSizeValues(searchParams.getAll('petSize').length ? searchParams.getAll('petSize') : [searchParams.get('petSize')]),
  );
  const [materials, setMaterials] = useState<string[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [petType, setPetType] = useState<string>(() => normalizePetTypeValue(searchParams.get('petType')));
  const [lifeStage, setLifeStage] = useState<string>(() => normalizeLifeStageValue(searchParams.get('lifeStage')));
  const [quickAddProduct, setQuickAddProduct] = useState<Product | null>(null);
  const [previewProduct, setPreviewProduct] = useState<Product | null>(null);
  const [quickAddOptions, setQuickAddOptions] = useState<Record<string, string>>({});
  const [quickAddSubmitting, setQuickAddSubmitting] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => readSearchHistory());
  const [personalizedProducts, setPersonalizedProducts] = useState<Product[]>([]);
  const [viewPreferences, setViewPreferences] = useState(() => loadProductViewPreferences());
  const [currentPage, setCurrentPage] = useState(1);
  const [productTotal, setProductTotal] = useState(0);
  const [usingServerPagination, setUsingServerPagination] = useState(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [showMobileFilterHint, setShowMobileFilterHint] = useState(() => {
    if (typeof window === 'undefined') return false;
    return !hasStoredValue(PRODUCT_LIST_FILTER_HINT_KEY);
  });
  const [wishlistedProductIds, setWishlistedProductIds] = useState<Set<number>>(new Set());
  const [comparedProductIds, setComparedProductIds] = useState<Set<number>>(() => new Set(readCompareProductIds()));
  const [authSessionVersion, setAuthSessionVersion] = useState(0);
  const {
    pets: savedPetProfiles,
    activePet: savedPetProfile,
    activePetId,
    setActivePetId,
  } = usePetProfiles();
  const [alertedStockProductIds, setAlertedStockProductIds] = useState<Set<number>>(
    () => {
      const productIds = new Set<number>();
      if (isStockAlertAuthenticated()) {
        const cached = getCachedActiveStockAlerts();
        if (cached) {
          for (const alert of cached) productIds.add(alert.productId);
          return productIds;
        }
      }
      for (const alert of readStockAlerts()) productIds.add(alert.productId);
      return productIds;
    },
  );
  const priceRangeMaxRef = useRef(DEFAULT_PRICE_RANGE[1]);
  const { t, language } = useLanguage();
  const dismissMobileFilterHint = useCallback(() => {
    setShowMobileFilterHint(false);
    setLocalStorageItem(PRODUCT_LIST_FILTER_HINT_KEY, '1');
  }, []);
  const openMobileFilterDrawer = useCallback(() => {
    dismissMobileFilterHint();
    setFilterDrawerOpen(true);
  }, [dismissMobileFilterHint]);
  const baseCatalogTitle = t('pages.productList.title');
  const trimmedSeoKeyword = keyword.trim();
  const selectedSeoCategory = useMemo(
    () => (categoryId !== undefined ? categories.find((category) => category.id === categoryId) : undefined),
    [categories, categoryId],
  );
  const selectedSeoCategoryName = useMemo(
    () => (selectedSeoCategory ? normalizeCatalogTitle(getLocalizedCategoryValue(selectedSeoCategory, language, 'name'), '') : ''),
    [language, selectedSeoCategory],
  );
  const productListSeoTitle = useMemo(() => {
    const contextParts = [trimmedSeoKeyword, selectedSeoCategoryName].filter(Boolean);
    if (contextParts.length === 0) {
      return baseCatalogTitle;
    }
    return `${contextParts.join(' · ')} — ${baseCatalogTitle}`;
  }, [baseCatalogTitle, selectedSeoCategoryName, trimmedSeoKeyword]);
  usePageTitle(productListSeoTitle);
  const productListDescription = useMemo(() => {
    if (trimmedSeoKeyword) {
      return t('pages.productList.searchSeoDescription', { keyword: trimmedSeoKeyword });
    }
    return t('pages.productList.seoDescription');
  }, [t, trimmedSeoKeyword]);
  const { currency, market, formatMoney } = useMarket();
  const productListJsonLd = useMemo(() => {
    const websiteData = buildWebsiteStructuredData({
      name: baseCatalogTitle,
      description: productListDescription,
      path: '/products',
      searchPathTemplate: '/products?keyword={search_term_string}',
    });
    const itemListData = buildItemListStructuredData({
      name: productListSeoTitle,
      description: productListDescription,
      path: '/products',
      items: products.slice(0, 24).map((product) => {
        const rawPrice = product.effectivePrice ?? product.price;
        return {
          id: product.id,
          name: product.name,
          path: `/products/${product.id}`,
          imageUrl: product.imageUrl || product.images?.[0] || '',
          price: rawPrice != null ? convertMxnToMarketAmount(rawPrice, currency) : undefined,
          currency,
          stock: product.stock,
        };
      }),
    });
    return [websiteData, itemListData].filter(Boolean) as Array<Record<string, unknown>>;
  }, [baseCatalogTitle, currency, productListDescription, productListSeoTitle, products]);
  useDocumentMeta({
    title: productListSeoTitle,
    description: productListDescription,
    path: '/products',
    type: 'website',
    siteName: t('common.siteTitle'),
    jsonLdId: 'website-products',
    jsonLd: productListJsonLd,
  });
  const productSearchActionLabel = `${t('common.search')}: ${t('pages.productList.searchPlaceholder')}`;
  const productListProductName = useCallback((product: Pick<Product, 'id' | 'name'>) =>
    (product.name || '').trim() || t('pages.profile.productFallback', { id: product.id }), [t]);
  useNativeBackHandler(filterDrawerOpen, () => {
    setFilterDrawerOpen(false);
    return true;
  });
  useNativeBackHandler(Boolean(quickAddProduct), () => {
    if (!quickAddSubmitting) {
      setQuickAddProduct(null);
    }
    return true;
  });
  useNativeBackHandler(Boolean(previewProduct), () => {
    setPreviewProduct(null);
    return true;
  });
  const catalogTitleFallback = normalizeCatalogTitle(
    t('pages.productList.catalogTitle'),
    getDefaultCatalogTitle(language),
  );
  const normalizeCategoryTitle = useCallback((category: CategoryPublic | null | undefined, fallback = catalogTitleFallback) => (
    category ? normalizeCatalogTitle(getLocalizedCategoryValue(category, language, 'name'), fallback) : ''
  ), [catalogTitleFallback, language]);
  const collection = normalizeCollectionValue(searchParams.get('collection'));
  const pageSize = PRODUCT_LIST_PAGE_SIZE;
  const isAuthenticated = hasStoredValue('token');
  const openSupport = useCallback(() => {
    if (!hasStoredValue('token')) {
      const guestContext = loadGuestSupportContext();
      if (guestContext) {
        dispatchDomEvent('shop:open-support', guestContext);
        return;
      }
      dispatchDomEvent('shop:open-support');
      return;
    }
    dispatchDomEvent('shop:open-support');
  }, []);
  const handleViewModeChange = useCallback((mode: ProductListViewMode) => {
    setViewMode(mode);
    writeProductListViewMode(mode);
  }, []);
  const petSizeOptions = useMemo(() => buildProductListPetSizeOptions(t), [t]);
  const materialOptions = useMemo(() => buildProductListMaterialOptions(t), [t]);
  const colorOptions = useMemo(() => buildProductListColorOptions(t), [t]);
  const brandOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ value: string; label: string; count?: number }> = [];
    const addBrandName = (raw?: string | null, productCount?: number) => {
      const name = normalizeBrandValue(raw);
      if (!name) return;
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const count = typeof productCount === 'number' && Number.isFinite(productCount) && productCount > 0
        ? Math.floor(productCount)
        : undefined;
      options.push({ value: name, label: name, count });
    };
    brands.forEach((item) => addBrandName(item.name, item.productCount));
    catalogFacets?.brands?.forEach((item) => addBrandName(item.name, item.count));
    if (options.length === 0) {
      products.forEach((product) => addBrandName(product.brand));
    }
    if (brand) addBrandName(brand);
    return options.sort((left, right) => left.label.localeCompare(right.label));
  }, [brand, brands, catalogFacets?.brands, products]);

  const matchedBrand = useMemo(() => {
    const normalized = brand.trim().toLowerCase();
    if (!normalized) return null;
    return brands.find((item) => item.name.trim().toLowerCase() === normalized) || null;
  }, [brand, brands]);
  const activeBrandContext = useMemo(
    () => (brand.trim() ? (activeBrandDetail || matchedBrand) : null),
    [activeBrandDetail, brand, matchedBrand],
  );

  useProductListSessionData({
    language,
    t,
    isAuthenticated,
    authSessionVersion,
    setAuthSessionVersion,
    setCategories,
    setBrands,
    activeBrandId: matchedBrand?.id ?? null,
    setActiveBrandDetail,
    setWishlistedProductIds,
    setPersonalizedProducts,
    setAlertedStockProductIds,
    setViewPreferences,
  });

  useEffect(() => {
    const syncComparedIds = () => {
      setComparedProductIds(new Set(readCompareProductIds()));
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === 'shop-product-compare') {
        syncComparedIds();
      }
    };
    window.addEventListener(COMPARE_UPDATED_EVENT, syncComparedIds);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(COMPARE_UPDATED_EVENT, syncComparedIds);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const isProductComparedInList = useCallback(
    (productId: number) => comparedProductIds.has(Number(productId)),
    [comparedProductIds],
  );

  const {
    collectionProducts,
    maxCatalogPrice,
    priceStep,
    displayedPriceRange,
    priceFilterActive,
    activeFilterCount,
    activeRefinementCount,
    filteredProducts,
    productCountForUi,
    productListInsights,
    checkoutPathProducts,
    checkoutPathReadyCount,
    heroProduct,
    paginatedProducts,
  } = useProductListDerivedCatalog({
    products,
    personalizedProducts,
    viewPreferences,
    usingServerPagination,
    collection,
    keyword,
    priceRange,
    priceMax,
    priceFilterTouched,
    brand,
    inStockOnly,
    minRating,
    petSizes,
    materials,
    colors,
    petType,
    lifeStage,
    sortBy,
    categoryId,
    productTotal,
    currentPage,
    pageSize,
  });

  const visibleCategories = useMemo(
    () => deriveProductListVisibleCategories({
      categories,
      collectionProducts,
      usingServerPagination,
      collection,
      keyword,
      categoryId,
    }),
    [categories, categoryId, collection, collectionProducts, keyword, usingServerPagination],
  );
  const categoryTree = useMemo(() => getDisplayCategoryRoots(visibleCategories), [visibleCategories]);
  const categoryRows = useMemo(() => flattenCategoryTree(categoryTree), [categoryTree]);
  const categoryDepthById = useMemo(() => {
    const depths = new Map<number, number>();
    const visit = (nodes: CategoryTreeNode<CategoryPublic>[], depth: number) => {
      for (const category of nodes) {
        depths.set(category.id, depth);
        visit(category.children || [], depth + 1);
      }
    };
    visit(categoryTree, 1);
    return depths;
  }, [categoryTree]);
  const selectedCategory = useMemo(
    () => categoryRows.find((category) => category.id === categoryId),
    [categoryId, categoryRows],
  );
  const getCollectionLabel = useCallback(
    (value: string) => resolveProductListCollectionLabel(value, t),
    [t],
  );
  const selectedCategoryNameEarly = selectedCategory ? normalizeCategoryTitle(selectedCategory) : '';
  const collectionLabelEarly = normalizeCatalogTitle(getCollectionLabel(collection), catalogTitleFallback);
  const resultContextTags = buildProductListResultContextTags({
    collection,
    collectionLabel: collectionLabelEarly,
    keyword,
    selectedCategoryName: selectedCategoryNameEarly,
    discount,
    t,
  });
  const quickAddOptionGroups = useMemo(() => getProductOptionGroups(quickAddProduct), [quickAddProduct]);
  const quickAddVariants = useMemo(() => getProductVariants(quickAddProduct), [quickAddProduct]);
  const quickAddBundleInfo = useMemo(() => getBundleInfo(quickAddProduct), [quickAddProduct]);
  const quickAddVariant = useMemo(() => {
    if (!quickAddVariants.length) return undefined;
    return quickAddVariants.find((variant) =>
      Object.entries(variant.options || {}).every(([key, value]) => quickAddOptions[key] === value),
    );
  }, [quickAddOptions, quickAddVariants]);
  const quickAddPrice = useMemo(
    () => quickAddBundleInfo?.price ?? quickAddVariant?.price ?? (quickAddProduct ? getPrice(quickAddProduct) : 0),
    [quickAddBundleInfo, quickAddProduct, quickAddVariant],
  );
  const quickAddMissingOption = useMemo(
    () => quickAddOptionGroups.find((group) => !quickAddOptions[group.name]),
    [quickAddOptionGroups, quickAddOptions],
  );
  const quickAddInvalidSelection = quickAddVariants.length > 0 && !quickAddMissingOption && !quickAddVariant;
  const quickAddSubmitDisabled = Boolean(quickAddMissingOption || quickAddInvalidSelection);
  const {
    fetchProducts,
    buildActiveFetchFilters,
  } = useProductListCatalog({
    pageSize,
    language,
    t,
    products,
    priceFilterTouched,
    priceRange,
    brand,
    inStockOnly,
    minRating,
    petSizes,
    materials,
    colors,
    petType,
    lifeStage,
    collection,
    categoryId,
    sortBy,
    searchParams,
    priceRangeMaxRef,
    setLoading,
    setProducts,
    setProductTotal,
    setUsingServerPagination,
    setLoadFailed,
    setUsingCatalogSnapshot,
    setCurrentPage,
    setKeyword,
    setCategoryId,
    setDiscount,
    setSortBy,
    setBrand,
    setInStockOnly,
    setMinRating,
    setPetSizes,
    setMaterials,
    setColors,
    setPetType,
    setLifeStage,
    setPriceFilterTouched,
    setPriceRange,
    setCatalogFacets,
  });

  const buildActiveFetchFiltersForShell = useCallback((page = 0) => {
    const base = buildActiveFetchFilters(page);
    return priceFilterTouched && priceMax === null
      ? { ...base, maxPrice: undefined }
      : base;
  }, [buildActiveFetchFilters, priceFilterTouched, priceMax]);

  useEffect(() => {
    setPriceMax(parsePriceParam(searchParams.get('maxPrice')) ?? null);
  }, [searchParams]);

  const {
    handleCompare,
    handleWishlistToggle,
    openProductDetail,
    openQuickAdd,
    selectQuickAddOption,
    handleStockAlert,
    prefetchProduct,
    openProductPreview,
    submitQuickAdd,
  } = useProductListProductActions({
    navigate,
    t,
    language,
    isAuthenticated,
    quickAddProduct,
    quickAddOptions,
    quickAddOptionGroups,
    quickAddVariants,
    quickAddVariant,
    quickAddPrice,
    quickAddSubmitting,
    setWishlistedProductIds,
    setQuickAddProduct,
    setQuickAddOptions,
    setQuickAddSubmitting,
    setPreviewProduct,
  });

  const openQuickAddWithVariant = useCallback((event: React.MouseEvent, targetProduct: Product, initialOptions?: Record<string, string>) => {
    const preselectedOptions = consumePreselectedQuickAddOptions(targetProduct);
    const resolvedOptions = initialOptions && Object.keys(initialOptions).length > 0
      ? initialOptions
      : preselectedOptions || undefined;
    openQuickAdd(event, targetProduct, resolvedOptions);
  }, [openQuickAdd]);

  const productCountLabel = loading
    ? t('common.loading')
    : t('pages.productList.count', { count: productCountForUi });
  const {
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
  } = useProductListNavigation({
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
    petType,
    lifeStage,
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
  });

  const optionLabels = useMemo(
    () => buildProductListOptionLabelMap({ petSizeOptions, materialOptions, colorOptions }),
    [colorOptions, materialOptions, petSizeOptions],
  );
  const activeRefinementTagData = useMemo(() => buildProductListActiveRefinementTagData({
    t,
    selectedCategory: selectedCategory
      ? { id: selectedCategory.id, title: normalizeCategoryTitle(selectedCategory) }
      : null,
    brand,
    inStockOnly,
    minRating,
    priceFilterActive,
    displayedPriceRange,
    formatMoney,
    petSizes,
    materials,
    colors,
    petType,
    lifeStage,
    optionLabels,
  }), [
    brand,
    colors,
    displayedPriceRange,
    formatMoney,
    inStockOnly,
    lifeStage,
    materials,
    minRating,
    normalizeCategoryTitle,
    optionLabels,
    petSizes,
    petType,
    priceFilterActive,
    selectedCategory,
    t,
  ]);
  const clearActiveRefinementTag = useCallback((tag: { kind: string; value?: string }) => {
    if (tag.kind === 'category') {
      setCategoryId(undefined);
      setCurrentPage(1);
      navigate(buildProductsUrl({ categoryId: undefined }));
      setFilterDrawerOpen(false);
      return;
    }
    if (tag.kind === 'brand') {
      updateBrand('');
      return;
    }
    if (tag.kind === 'inStock') {
      updateInStockOnly(false);
      return;
    }
    if (tag.kind === 'minRating') {
      updateMinRating(undefined);
      return;
    }
    if (tag.kind === 'price') {
      setPriceRange([0, maxCatalogPrice]);
      setPriceMax(null);
      setPriceFilterTouched(false);
      setCurrentPage(1);
      navigate(buildProductsUrl({ priceRange: [0, maxCatalogPrice], maxPrice: null, priceFilterTouched: false }));
      return;
    }
    if (tag.kind === 'size' && tag.value) {
      updatePetSizes(petSizes.filter((item) => item !== tag.value));
      return;
    }
    if (tag.kind === 'material' && tag.value) {
      updateMaterials(materials.filter((item) => item !== tag.value));
      return;
    }
    if (tag.kind === 'color' && tag.value) {
      updateColors(colors.filter((item) => item !== tag.value));
      return;
    }
    if (tag.kind === 'petType') {
      updatePetType('');
      return;
    }
    if (tag.kind === 'lifeStage') {
      updateLifeStage('');
    }
  }, [buildProductsUrl, colors, materials, maxCatalogPrice, navigate, petSizes, updateBrand, updateColors, updateInStockOnly, updateLifeStage, updateMaterials, updateMinRating, updatePetSizes, updatePetType]);
  const activeRefinementTags = useMemo(
    () => activeRefinementTagData.map((tag) => ({
      key: tag.key,
      label: tag.kind === 'price' && priceFilterActive && priceMax === null
        ? `${t('pages.productList.price')}: ${t('pages.productList.pricePresetOver', { min: formatMoney(displayedPriceRange[0]) })}`
        : tag.label,
      onClose: () => clearActiveRefinementTag(tag),
    })),
    [activeRefinementTagData, clearActiveRefinementTag, displayedPriceRange, formatMoney, priceFilterActive, priceMax, t],
  );

  const selectedCategoryName = selectedCategory
    ? normalizeCategoryTitle(selectedCategory)
    : '';
  const leadingCategoryName = categoryRows[0]
    ? normalizeCategoryTitle(categoryRows[0])
    : '';
  const {
    topCategoryName,
    collectionLabel,
    catalogHeroTitle,
    heroProductHighlights,
    mobileHeroSignal,
    heroProductName,
    quickAddProductName,
    previewProductName,
    previewProductWishlisted,
    previewProductStockAlerted,
  } = deriveProductListCatalogPresentation({
    t,
    catalogTitleFallback,
    keyword,
    categoryId,
    collection,
    discount,
    selectedCategoryName,
    leadingCategoryName,
    heroProduct,
    quickAddProduct,
    previewProduct,
    productListProductName,
    formatMoney,
    quickAddReadyCount: productListInsights.quickAddReadyCount,
    wishlistedProductIds,
    alertedStockProductIds,
  });
  const renderProductAmountText = useCallback(
    (label: string, amount: string) => renderProductListAmountText(label, amount),
    [],
  );
  const renderSavingsText = useCallback((amount: number) => renderProductAmountText(
    t('pages.productList.bestValueSavings', { amount: formatMoney(amount) }),
    formatMoney(amount),
  ), [formatMoney, renderProductAmountText, t]);
  const productListGuideText = buildProductListGuideText({
    t,
    activeFilterCount,
    bestValueCount: productListInsights.bestValueCount,
    quickAddReadyCount: productListInsights.quickAddReadyCount,
  });
  const sortOptions = buildProductListSortOptions(t);
  const namedSavedPets = useMemo(
    () => savedPetProfiles.filter((pet) => Boolean(String(pet?.name || '').trim())),
    [savedPetProfiles],
  );
  const petShopForSpeciesKeyword = useMemo(
    () => resolvePetSpeciesKeyword(savedPetProfile),
    [savedPetProfile],
  );
  const isPetShopForActive = Boolean(
    petShopForSpeciesKeyword && keyword.trim().toLowerCase() === petShopForSpeciesKeyword,
  );
  const petShopForChip = useMemo(() => {
    const petName = String(savedPetProfile?.name || '').trim();
    if (!isAuthenticated || !petName || !petShopForSpeciesKeyword) return null;
    return {
      label: t('pages.productList.petShopForChip', { pet: petName }),
      active: isPetShopForActive,
      onClick: () => {
        const nextKeyword = isPetShopForActive ? '' : petShopForSpeciesKeyword;
        setKeyword(nextKeyword);
        setCurrentPage(1);
        setFilterDrawerOpen(false);
        if (nextKeyword) {
          setCategoryId(undefined);
          navigate(buildProductsUrl({ keyword: nextKeyword, categoryId: undefined, collection: '' }));
        } else {
          navigate(buildProductsUrl({ keyword: '' }));
        }
      },
    };
  }, [buildProductsUrl, isAuthenticated, isPetShopForActive, navigate, petShopForSpeciesKeyword, savedPetProfile?.name, t]);

  const handleSelectPetProfile = useCallback((pet: PetProfile) => {
    setActivePetId(pet.id);
    const nextKeyword = resolvePetSpeciesKeyword(pet);
    if (isPetShopForActive && nextKeyword) {
      setKeyword(nextKeyword);
      setCategoryId(undefined);
      setCurrentPage(1);
      setFilterDrawerOpen(false);
      navigate(buildProductsUrl({ keyword: nextKeyword, categoryId: undefined, collection: '' }));
    }
  }, [buildProductsUrl, isPetShopForActive, navigate, setActivePetId]);

  const mobileDiscoveryDescriptors = buildProductListMobileDiscoveryDescriptors({
    t,
    collection,
    keyword,
    discount,
    sortBy,
    activeRefinementCount,
  });
  const baseMobileDiscoveryActions = mobileDiscoveryDescriptors.map((item) => {
    const iconPath = item.key === 'all'
      ? SI.search
      : item.key === 'deals'
        ? SI.fire
        : item.key === 'smart'
          ? SI.gift
          : item.key === 'rated'
            ? SI.barChart
            : item.key === 'quick'
              ? SI.cart
              : SI.support;
    const onClick = () => {
      if (item.intent === 'reset-catalog') {
        setKeyword('');
        setCategoryId(undefined);
        setDiscount(false);
        setSortBy('default');
        setBrand('');
        setInStockOnly(false);
        setMinRating(undefined);
        setPetSizes([]);
        setMaterials([]);
        setColors([]);
        setPriceRange([0, maxCatalogPrice]);
        setPriceMax(null);
        setPriceFilterTouched(false);
        setCurrentPage(1);
        navigate('/products');
        return;
      }
      if (item.intent === 'deals') {
        setDiscount(true);
        setSortBy('discount-desc');
        setCurrentPage(1);
        navigate(buildProductsUrl({ discount: true, sortBy: 'discount-desc' }));
        return;
      }
      if (item.intent === 'smart-devices') {
        setCurrentPage(1);
        navigate(buildProductsUrl({ collection: 'smart-devices' }));
        return;
      }
      if (item.intent === 'top-rated') {
        applySort('positive-rate-desc');
        return;
      }
      if (item.intent === 'quick-add') {
        applySort('quick-add-desc');
        return;
      }
      openSupport();
    };
    return {
      key: item.key,
      icon: <ShopIcon path={iconPath} />,
      label: item.label,
      active: item.active,
      onClick,
    };
  });
  const mobileDiscoveryActions = petShopForChip
    ? [
        {
          key: 'pet-shop-for',
          icon: <ShopIcon path={SI.heart} />,
          label: petShopForChip.label,
          active: petShopForChip.active,
          onClick: petShopForChip.onClick,
        },
        ...baseMobileDiscoveryActions,
      ]
    : baseMobileDiscoveryActions;
  const resetCatalogView = () => {
    setKeyword('');
    setCategoryId(undefined);
    setDiscount(false);
    setSortBy('default');
    setBrand('');
    setInStockOnly(false);
    setMinRating(undefined);
    setPetSizes([]);
    setMaterials([]);
    setColors([]);
    setPetType('');
    setLifeStage('');
    setPriceRange([0, maxCatalogPrice]);
    setPriceMax(null);
    setPriceFilterTouched(false);
    setCurrentPage(1);
    navigate('/products');
  };
  const resetMobileRefinements = () => {
    resetFilters();
    setCategoryId(undefined);
    navigate(buildProductsUrl({
      categoryId: undefined,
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
  };
  const hasActiveCatalogContext = resolveProductListHasActiveCatalogContext({
    keyword,
    categoryId,
    collection,
    discount,
    activeRefinementCount,
  });
  const {
    mobileNextStepText,
    mobileNextStepTitle,
  } = resolveProductListMobileNextStepCopy({
    t,
    filteredProductsLength: filteredProducts.length,
    hasActiveCatalogContext,
    activeRefinementCount,
    productListGuideText,
    productCountLabel,
  });
  const mobileNextStepDescriptors = buildProductListMobileNextStepDescriptors({
    t,
    filteredProductsLength: filteredProducts.length,
    activeRefinementCount,
    hasActiveCatalogContext,
    bestValueCount: productListInsights.bestValueCount,
    quickAddReadyCount: productListInsights.quickAddReadyCount,
  });
  const mobileNextStepActions = mobileNextStepDescriptors.map((item) => {
    const iconPath = item.iconKey === 'reload'
      ? SI.reload
      : item.iconKey === 'search'
        ? SI.search
        : item.iconKey === 'gift'
          ? SI.gift
          : item.iconKey === 'fire'
            ? SI.fire
            : item.iconKey === 'cart'
              ? SI.cart
              : SI.filter;
    const onClick = () => {
      if (item.intent === 'reset-refinements') {
        resetMobileRefinements();
        return;
      }
      if (item.intent === 'open-filters') {
        openMobileFilterDrawer();
        return;
      }
      if (item.intent === 'reset-catalog') {
        resetCatalogView();
        return;
      }
      if (item.intent === 'coupons') {
        navigate('/coupons');
        return;
      }
      if (item.intent === 'deals') {
        applySort('discount-desc');
        return;
      }
      applySort('quick-add-desc');
    };
    return {
      key: item.key,
      icon: <ShopIcon path={iconPath} />,
      label: item.label,
      primary: item.primary,
      onClick,
    };
  });
  const currentSortLabel = sortOptions.find((option) => option.value === sortBy)?.label || t('pages.productList.defaultSort');
  const activeResultContextActions: ActiveResultContextAction[] = buildProductListActiveResultContextDescriptors({
    t,
    keyword,
    collection,
    collectionLabel: collection
      ? normalizeCatalogTitle(getCollectionLabel(collection), catalogTitleFallback)
      : null,
    discount,
    activeRefinementTags: activeRefinementTags.map((tag) => ({ key: tag.key, label: tag.label })),
    sortBy,
    currentSortLabel,
  }).map((item) => {
    const iconPath = item.iconKey === 'search'
      ? SI.search
      : item.iconKey === 'gift'
        ? SI.gift
        : item.iconKey === 'fire'
          ? SI.fire
          : item.iconKey === 'barChart'
            ? SI.barChart
            : SI.filter;
    const onClear = () => {
      if (item.intent === 'keyword') {
        setKeyword('');
        setCurrentPage(1);
        navigate(buildProductsUrl({ keyword: '' }));
        return;
      }
      if (item.intent === 'collection') {
        setCurrentPage(1);
        navigate(buildProductsUrl({ collection: '' }));
        return;
      }
      if (item.intent === 'discount') {
        setDiscount(false);
        setCurrentPage(1);
        navigate(buildProductsUrl({ discount: false }));
        return;
      }
      if (item.intent === 'sort') {
        applySort('default');
        return;
      }
      const refinement = activeRefinementTags.find((tag) => tag.key === item.refinementKey);
      refinement?.onClose();
    };
    return {
      key: item.key,
      icon: <ShopIcon path={iconPath} />,
      label: item.label,
      onClear,
    };
  });
  const {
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
  } = buildProductListActionLabels({
    t,
    activeRefinementCount,
    productCountLabel,
    quickAddReadyCount: productListInsights.quickAddReadyCount,
    heroProduct,
    heroProductName,
    filteredProductsLength: filteredProducts.length,
  });
  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(productCountForUi / pageSize));
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, pageSize, productCountForUi]);


  const renderBadges = useCallback((product: Product) => buildProductListBadges(product, t), [t]);

  const categoryPanelRows = useMemo(
    () => categoryRows.map((category) => ({
      id: category.id,
      title: normalizeCategoryTitle(category),
      productCount: category.productCount,
    })),
    [categoryRows, normalizeCategoryTitle],
  );

  const categoryPanel = (
    <>
      {isAuthenticated && namedSavedPets.length >= 2 ? (
        <div
          className="product-list__petSwitcher"
          role="group"
          aria-label={t('pages.productList.petSwitcherLabel')}
          data-pet-switcher="true"
        >
          <span className="product-list__petSwitcherLabel">
            {savedPetProfile?.name
              ? t('pages.productList.petActivePill', { name: savedPetProfile.name })
              : t('pages.productList.petSwitcherLabel')}
          </span>
          <div className="product-list__petSwitcherPills">
            {namedSavedPets.map((pet) => {
              const selected = pet.id === activePetId;
              return (
                <button
                  key={pet.id}
                  type="button"
                  className={`product-list__petSwitcherPill${selected ? ' product-list__petSwitcherPill--active' : ''}`}
                  aria-pressed={selected}
                  data-pet-switcher-id={pet.id}
                  onClick={() => handleSelectPetProfile(pet)}
                >
                  {pet.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <ProductListCategoryPanel
        allCategoriesLabel={t('pages.productList.allCategories')}
        categoryDepthById={categoryDepthById}
        categoryId={categoryId}
        categoryRows={categoryPanelRows}
        onCategoryChange={handleCategoryChange}
        petShopForChip={petShopForChip}
        t={t}
      />
    </>
  );

  const clearPriceRange = useCallback(() => {
    setPriceRange([0, maxCatalogPrice]);
    setPriceMax(null);
    setPriceFilterTouched(false);
    setCurrentPage(1);
    navigate(buildProductsUrl({ priceRange: [0, maxCatalogPrice], maxPrice: null, priceFilterTouched: false }));
  }, [buildProductsUrl, maxCatalogPrice, navigate]);

  const filterPanel = (
    <ProductListFilterPanel
      brand={brand}
      brandOptions={brandOptions}
      catalogFacets={catalogFacets}
      clearPriceRange={clearPriceRange}
      colors={colors}
      colorOptions={colorOptions}
      commitPriceRange={commitPriceRange}
      currency={currency}
      displayedPriceRange={displayedPriceRange}
      formatMoney={formatMoney}
      inStockOnly={inStockOnly}
      materials={materials}
      materialOptions={materialOptions}
      maxCatalogPrice={maxCatalogPrice}
      minRating={minRating}
      petSizeOptions={petSizeOptions}
      petSizes={petSizes}
      petType={petType}
      lifeStage={lifeStage}
      priceFilterActive={priceFilterActive}
      priceMax={priceMax}
      priceStep={priceStep}
      rateFromMxn={market?.rateFromMxn}
      setCurrentPage={setCurrentPage}
      setPriceFilterTouched={setPriceFilterTouched}
      setPriceRange={setPriceRange}
      t={t}
      updateBrand={updateBrand}
      updateColors={updateColors}
      updateInStockOnly={updateInStockOnly}
      updateMaterials={updateMaterials}
      updateMinRating={updateMinRating}
      updatePetSizes={updatePetSizes}
      updatePetType={updatePetType}
      updateLifeStage={updateLifeStage}
    />
  );

  const emptyDiscoveryDescriptors = buildProductListEmptyDiscoveryDescriptors({
    t,
    activeRefinementCount,
    resetRefinementsActionLabel,
    emptyAllCategoriesActionLabel,
  });
  const emptyDiscoveryActions: ProductListDiscoveryAction[] = emptyDiscoveryDescriptors.map((item) => {
    const iconPath = item.iconKey === 'fire'
      ? SI.fire
      : item.iconKey === 'gift'
        ? SI.gift
        : item.iconKey === 'support'
          ? SI.support
          : SI.filter;
    const onClick = () => {
      if (item.intent === 'reset-refinements') {
        resetMobileRefinements();
        return;
      }
      if (item.intent === 'all-categories') {
        navigate('/products');
        return;
      }
      if (item.intent === 'deals') {
        navigate('/products?discount=true');
        return;
      }
      if (item.intent === 'coupons') {
        navigate('/coupons');
        return;
      }
      openSupport();
    };
    return {
      key: item.key,
      icon: <ShopIcon path={iconPath} />,
      title: item.title,
      text: item.text,
      ariaLabel: item.ariaLabel,
      primary: item.primary,
      onClick,
    };
  });

  const shellProps: ProductListMainShellProps = buildProductListMainShellProps({
    language,
    loading,
    loadFailed,
    filteredProducts,
    quickAddProduct,
    previewProduct,
    filterDrawerOpen,
    t,
    selectedCategoryName,
    categoryPanel,
    filterPanel,
    activeFilterCount,
    resetFilters,
    topCategoryName,
    catalogHeroTitle,
    collection,
    collectionLabel,
    resultContextTags,
    productCountLabel,
    productListInsights,
    heroProduct,
    heroProductName,
    heroProductHighlights,
    prefetchProduct,
    openProductDetail,
    formatMoney,
    renderBadges,
    keyword,
    setKeyword,
    handleSearch,
    handleSearchTermKeyDown,
    productSearchActionLabel,
    sortBy,
    applySort,
    sortOptions,
    activeBrandDetail: activeBrandContext,
    onClearBrand: () => updateBrand(''),
    currentSortLabel,
    openFilterDrawerActionLabel,
    openMobileFilterDrawer,
    activeRefinementCount,
    activeResultContextActions,
    resetCatalogView,
    searchHistory,
    clearSearchHistory,
    mobileDiscoveryActions,
    mobileNextStepTitle,
    mobileNextStepText,
    mobileNextStepActions,
    mobileHeroSignal,
    mobilePrimaryActionLabel,
    mobileSecondaryActionLabel,
    shopBestDealsActionLabel,
    shopQuickAddActionLabel,
    openQuickAdd: openQuickAddWithVariant,
    usingCatalogSnapshot,
    refreshCatalogActionLabel,
    fetchProducts,
    categoryId,
    discount,
    buildActiveFetchFilters: buildActiveFetchFiltersForShell,
    currentPage,
    checkoutPathProducts,
    checkoutPathReadyCount,
    productListGuideText,
    renderProductAmountText,
    productListProductName,
    emptyDiscoveryActions,
    allCategoriesRecoveryActionLabel,
    couponsRecoveryActionLabel,
    navigate,
    openSupport,
    supportRecoveryActionLabel,
    emptyAllCategoriesActionLabel,
    emptyCouponsActionLabel,
    emptyPetFinderActionLabel,
    emptyResetFiltersActionLabel,
    paginatedProducts,
    alertedStockProductIds,
    handleCompare,
    handleProductPageChange,
    handleStockAlert,
    handleWishlistToggle,
    isProductCompared: isProductComparedInList,
    openProductPreview,
    pageSize,
    productCountForUi,
    renderSavingsText,
    wishlistedProductIds,
    applyRefinementsActionLabel,
    resetMobileRefinements,
    resetRefinementsActionLabel,
    setFilterDrawerOpen,
    showBackToTop,
    backToTopActionLabel,
    handleBackToTop,
    setPreviewProduct,
    setQuickAddProduct,
    submitQuickAdd,
    setQuickAddOptions,
    selectQuickAddOption,
    previewProductName,
    previewProductStockAlerted,
    previewProductWishlisted,
    quickAddBundleInfo,
    quickAddInvalidSelection,
    quickAddMissingOption,
    quickAddOptionGroups,
    quickAddOptions,
    quickAddPrice,
    quickAddProductName,
    quickAddSubmitDisabled,
    quickAddSubmitting,
    quickAddVariant,
    quickAddVariants,
    showMobileFilterHint,
    dismissMobileFilterHint,
    viewMode,
    onViewModeChange: handleViewModeChange,
  });

  return (
    <ProductListActivePetContext.Provider value={savedPetProfile}>
      <ProductListMainShell {...shellProps} />
    </ProductListActivePetContext.Provider>
  );
};

export default ProductList;
