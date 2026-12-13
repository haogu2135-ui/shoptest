import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../i18n';
import type { CategoryPublic, PetGalleryPhotoPublic, PetGalleryQuota, ProductPublic as Product } from '../types';
import { useMarket } from '../hooks/useMarket';
import { getCategoryPath, getDisplayCategoryRoots } from '../utils/categoryTree';
import { buildProductListBadges } from './productListHelpers';
import { clearProductViewHistory, loadProductViewPreferences } from '../utils/productViewPreferences';
import { needsOptionSelection } from '../utils/productOptions';
import { buildVariantCartProduct, buildVariantSelectedSpecs } from '../utils/variantSwatches';
import type { ProductVariant } from '../types';
import { buildLoginUrl, buildLoginUrlFromWindow } from '../utils/authRedirect';
import { dispatchDomEvent } from '../utils/domEvents';
import { loadGuestSupportContext } from '../utils/guestSupportContext';
import { hasStoredValue } from '../utils/safeStorage';
import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';
import { openCartDrawerWithSnapshot } from '../utils/cartDrawer';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import {
  addCompareProduct,
  isProductCompared,
  MAX_COMPARE_ITEMS,
  readCompareProductIds,
  removeCompareProduct,
} from '../utils/productCompare';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useHomeCatalog } from '../hooks/useHomeCatalog';
import { useHomeProductActions } from '../hooks/useHomeProductActions';
import { useHomeSeckill } from '../hooks/useHomeSeckill';
import { buildWebsiteStructuredData } from '../utils/structuredData';
import { resolveDefaultSocialImageUrl } from '../utils/documentMeta';
import type { HomePetGalleryItem } from '../components/HomePetGallery';
import {
  DISCOVERY_BATCH_SIZE,
  publicAssetUrl,
  readLocalPetGalleryLikes,
  resolveHomeCatalogBootstrap,
  HomeIcon,
  HI,
  buildHomeConversionHighlightDescriptors,
  buildHomeGuestJourneyDescriptors,
  buildHomeHeroFeaturedTag,
  buildHomeMobileQuickActionDescriptors,
  buildHomePetGalleryItems,
  buildHomeStoryCardDescriptors,
  deriveHomeBestSellers,
  deriveHomeDiscoveryProducts,
  deriveHomeLocalPersonalizedProducts,
  deriveHomePromoProducts,
  getHomeDiscountPercent,
  resolveHomeHeroFeaturedProduct,
  resolveHomePersonalizedPreferenceLabel,
  resolveHomePetUploadButtonLabel,
  type HomeCatalogBootstrap,
} from './homeHelpers';
import {
  HomeLoadingShell,
  HomeLoadRecoveryShell,
} from './homeShellStates';
import {
  HomeHeroSection,
  HomeMobileQuickPanel,
  HomeTrustStrip,
  HomeConversionActionsSection,
  HomeStoryGrid,
  homeSectionActionLabel,
} from './homeFirstFoldPanels';
import {
  HomeBestSellersSection,
  HomeEditorialBand,
  HomePersonalizedProductsSection,
  HomeCategoriesSection,
  HomeRecentlyViewedSection,
  HomeFlashOffersSection,
  HomeDiscoverySection,
} from './homeProductPanels';
import { HomeSeckillSection } from './homeSeckillPanel';
import './Home.css';

const LazyHomePetGallery = React.lazy(() => import(/* webpackChunkName: "home-pet-gallery" */ '../components/HomePetGallery'));
const LazySocialProofToast = React.lazy(() => import(/* webpackChunkName: "social-proof-toast" */ '../components/SocialProofToast'));
const LazyProductListPreviewModal = React.lazy(() =>
  import(/* webpackChunkName: "product-preview-modal" */ './productListModals').then((mod) => ({
    default: mod.ProductListPreviewModal,
  })),
);

const Home: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { formatMoney: formatPrice, market } = useMarket();
  const homeCatalogBootstrapRef = useRef<HomeCatalogBootstrap | null | undefined>(undefined);
  if (homeCatalogBootstrapRef.current === undefined) {
    homeCatalogBootstrapRef.current = resolveHomeCatalogBootstrap(language);
  }
  const homeCatalogBootstrap = homeCatalogBootstrapRef.current;
  const catalogReadyRef = useRef(Boolean(homeCatalogBootstrap));
  const [featured, setFeatured] = useState<Product[]>(() => homeCatalogBootstrap?.featured || []);
  const [products, setProducts] = useState<Product[]>(() => homeCatalogBootstrap?.products || []);
  const [personalizedProducts, setPersonalizedProducts] = useState<Product[]>([]);
  const [recentlyViewedDetails, setRecentlyViewedDetails] = useState<Product[]>([]);
  const [recentlyViewedHydrated, setRecentlyViewedHydrated] = useState(true);
  const [categories, setCategories] = useState<CategoryPublic[]>(() => homeCatalogBootstrap?.categories || []);
  // Commercial CLS: skip full-page skeleton when bootstrap catalog can paint immediately.
  const [loading, setLoading] = useState(() => !homeCatalogBootstrap);
  const [loadError, setLoadError] = useState(false);
  const [usingCatalogSnapshot, setUsingCatalogSnapshot] = useState(false);
  const [visibleCount, setVisibleCount] = useState(DISCOVERY_BATCH_SIZE);
  const [viewPreferences, setViewPreferences] = useState(() => loadProductViewPreferences());
  const [petGalleryPhotos, setPetGalleryPhotos] = useState<PetGalleryPhotoPublic[]>([]);
  const [petGalleryQuota, setPetGalleryQuota] = useState<PetGalleryQuota | null>(null);
  const [uploadingPetPhoto, setUploadingPetPhoto] = useState(false);
  const [localPetGalleryLikes, setLocalPetGalleryLikes] = useState<string[]>(() => readLocalPetGalleryLikes());
  const [wishlistedProductIds, setWishlistedProductIds] = useState<Set<number>>(new Set());
  const [comparedProductIds, setComparedProductIds] = useState<Set<number>>(() => new Set(readCompareProductIds()));
  const [previewProduct, setPreviewProduct] = useState<Product | null>(null);
  const [petPreviewItem, setPetPreviewItem] = useState<HomePetGalleryItem | null>(null);
  const petUploadInputRef = useRef<HTMLInputElement>(null);
  usePageTitle(); // commercial home SEO: bare site title, not "Brand | Brand Site"
  const homeJsonLd = useMemo(() => buildWebsiteStructuredData({
    name: t('common.siteTitle'),
    description: t('common.siteDescription'),
    path: '/',
    searchPathTemplate: '/products?keyword={search_term_string}',
  }), [t]);
  useDocumentMeta({
    title: t('common.siteTitle'),
    description: t('common.siteDescription'),
    imageUrl: resolveDefaultSocialImageUrl() || publicAssetUrl('/logo512.png'),
    path: '/',
    type: 'website',
    siteName: t('common.siteTitle'),
    jsonLdId: 'website-home',
    jsonLd: homeJsonLd,
  });
  const homeProductName = (product: Pick<Product, 'id' | 'name'>) =>
    (product.name || '').trim() || t('pages.profile.productFallback', { id: product.id });

  const openDiscountProducts = () => navigate('/products?discount=true');
  const isAuthenticated = hasStoredValue('token');
  const [, setAuthSessionTick] = useState(0);
  useEffect(() => {
    const refreshAuthState = () => setAuthSessionTick((tick) => tick + 1);
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || AUTH_SESSION_STORAGE_KEYS.includes(event.key || '')) refreshAuthState();
    };
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, refreshAuthState);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, refreshAuthState);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);
  const homeLanguageClass = `shopee-home shopee-home--${language}`;
  const openSupport = () => {
    if (!isAuthenticated) {
      const guestContext = loadGuestSupportContext();
      if (guestContext) {
        dispatchDomEvent('shop:open-support', guestContext);
        return;
      }
      dispatchDomEvent('shop:open-support');
      return;
    }
    dispatchDomEvent('shop:open-support');
  };
  const openCartWithSnapshot = useCallback(
    (signal?: AbortSignal) => openCartDrawerWithSnapshot({ authenticated: isAuthenticated, signal }),
    [isAuthenticated],
  );
  const guestJourneyActions = buildHomeGuestJourneyDescriptors({ t, isAuthenticated }).map((item) => {
    const action = () => {
      if (item.intent === 'register') {
        navigate('/register');
        return;
      }
      if (item.intent === 'login') {
        navigate(buildLoginUrlFromWindow());
        return;
      }
      navigate('/track-order');
    };
    return {
      key: item.key,
      icon: <HomeIcon path={HI[item.iconKey]} />,
      title: item.title,
      text: item.text,
      actionLabel: item.actionLabel,
      action,
    };
  });
  const mobileQuickActions = buildHomeMobileQuickActionDescriptors({ t, isAuthenticated }).map((item) => {
    const onClick = () => {
      if (item.intent === 'orders') {
        navigate(isAuthenticated ? '/profile?tab=orders' : buildLoginUrl('/profile?tab=orders'));
        return;
      }
      if (item.intent === 'cart') {
        openCartWithSnapshot();
        return;
      }
      if (item.intent === 'coupons') {
        navigate('/coupons');
        return;
      }
      if (item.intent === 'seckill') {
        navigate('/seckill');
        return;
      }
      if (item.intent === 'wishlist') {
        navigate(isAuthenticated ? '/wishlist' : buildLoginUrl('/wishlist'));
        return;
      }
      if (item.intent === 'track') {
        navigate('/track-order');
        return;
      }
      if (item.intent === 'support') {
        openSupport();
        return;
      }
      if (item.intent === 'finder') {
        navigate('/pet-finder');
        return;
      }
      navigate('/history');
    };
    return {
      key: item.key,
      icon: <HomeIcon path={HI[item.iconKey]} />,
      label: item.label,
      onClick,
    };
  });

  const formatViewedAt = (viewedAt?: number) => {
    if (!viewedAt) return '';
    return new Date(viewedAt).toLocaleString(language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const promoProducts = useMemo(
    () => deriveHomePromoProducts(products),
    [products],
  );

  const bestSellers = useMemo(
    () => deriveHomeBestSellers(products),
    [products],
  );

  const recentlyViewedProducts = useMemo(() => {
    const productById = new Map<number, Product>();
    for (const product of recentlyViewedDetails) productById.set(product.id, product);
    const viewedAtById = new Map<number, number>();
    for (const entry of viewPreferences.recentEntries) viewedAtById.set(entry.productId, entry.viewedAt);
    const result: Array<{ product: Product; viewedAt?: number }> = [];
    for (const productId of viewPreferences.recent) {
      const product = productById.get(productId);
      if (!product) continue;
      result.push({ product, viewedAt: viewedAtById.get(productId) });
      if (result.length >= 8) break;
    }
    return result;
  }, [recentlyViewedDetails, viewPreferences]);

  // Reserve rail space while history ids exist but product payloads are still hydrating (CLS).
  const recentlyViewedPending = !loading && viewPreferences.recent.length > 0 && !recentlyViewedHydrated;

  const discoveryProducts = useMemo(
    () => deriveHomeDiscoveryProducts({ featured, products, viewPreferences }),
    [featured, products, viewPreferences],
  );

  const localPersonalizedProducts = useMemo(
    () => deriveHomeLocalPersonalizedProducts({ products, viewPreferences }),
    [products, viewPreferences],
  );

  const personalizedDisplayProducts = useMemo(
    () => (personalizedProducts.length > 0 ? personalizedProducts : localPersonalizedProducts),
    [localPersonalizedProducts, personalizedProducts],
  );
  const personalizedRecommendationSource = personalizedProducts.length > 0 ? 'petProfile' : 'recentViews';
  const personalizedDisplayMetrics = useMemo(() => {
    const readyProducts: Product[] = [];
    let dealCount = 0;
    personalizedDisplayProducts.forEach((product) => {
      if (readyProducts.length < 4 && !needsOptionSelection(product) && (product.stock === undefined || product.stock > 0)) {
        readyProducts.push(product);
      }
      if (getHomeDiscountPercent(product) > 0 || product.activeLimitedTimeDiscount) dealCount += 1;
    });
    return { readyProducts, dealCount };
  }, [personalizedDisplayProducts]);
  const personalizedReadyProducts = personalizedDisplayMetrics.readyProducts;
  const personalizedReadyCount = personalizedReadyProducts.length;
  const personalizedDealCount = personalizedDisplayMetrics.dealCount;
  const personalizedPreferenceLabel = useMemo(
    () => resolveHomePersonalizedPreferenceLabel({ categories, language, viewPreferences }),
    [categories, language, viewPreferences],
  );

  const visibleDiscoveryProducts = useMemo(
    () => discoveryProducts.slice(0, visibleCount),
    [discoveryProducts, visibleCount],
  );
  const hasMoreDiscoveryProducts = visibleCount < discoveryProducts.length;

  useHomeCatalog({
    language,
    t,
    isAuthenticated,
    catalogReadyRef,
    discoveryProductsLength: discoveryProducts.length,
    viewPreferencesRecent: viewPreferences.recent,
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
  });

  const handleQuickPreview = useCallback((event: React.MouseEvent, product: Product) => {
    event.preventDefault();
    event.stopPropagation();
    setPreviewProduct(product);
  }, []);

  const handleToggleCompare = useCallback((event: React.MouseEvent, product: Product) => {
    event.preventDefault();
    event.stopPropagation();
    if (isProductCompared(product.id)) {
      removeCompareProduct(product.id);
      setComparedProductIds(new Set(readCompareProductIds()));
      announceAccessibleMessage(
        t('pages.compare.trayRemoveItem', { name: product.name || `#${product.id}` }),
        'info',
      );
      return;
    }
    const result = addCompareProduct(product);
    setComparedProductIds(new Set(readCompareProductIds()));
    if (result.status === 'full') {
      announceAccessibleMessage(t('pages.productList.compareFull', { count: MAX_COMPARE_ITEMS }), 'warning');
      return;
    }
    announceAccessibleMessage(
      result.status === 'exists' ? t('pages.productList.compareExists') : t('pages.productList.compareAdded'),
      'success',
    );
  }, [t]);

  const {
    activeCampaign: activeSeckillCampaign,
    activeState: activeSeckillState,
    countdown: seckillCountdown,
  } = useHomeSeckill();

  const {
    prefetchProduct,
    openProduct,
    handlePetUploadClick,
    handlePetPhotoSelected,
    handlePetGalleryLike,
    handleDeletePetPhoto,
    handleQuickAddToCart,
    handleQuickWishlist,
    addPersonalizedReadyProducts,
  } = useHomeProductActions({
    navigate,
    t,
    language,
    isAuthenticated,
    petGalleryQuota,
    localPetGalleryLikes,
    petUploadInputRef,
    personalizedReadyProducts,
    openCartWithSnapshot,
    setPetGalleryPhotos,
    setPetGalleryQuota,
    setUploadingPetPhoto,
    setLocalPetGalleryLikes,
    setWishlistedProductIds,
  });

  const handlePreviewPrimary = useCallback((
    event: React.MouseEvent,
    product: Product,
    variant?: ProductVariant,
  ) => {
    setPreviewProduct(null);
    void handleQuickAddToCart(event, variant ? buildVariantCartProduct(product, variant) : product,
      variant ? { selectedSpecs: buildVariantSelectedSpecs(variant) } : undefined);
  }, [handleQuickAddToCart]);


  const displayCategoryRoots = useMemo(() => getDisplayCategoryRoots(categories), [categories]);
  const categoryTiles = useMemo(() => displayCategoryRoots.slice(0, 8), [displayCategoryRoots]);
  const petUploadRemaining = petGalleryQuota ? Math.max(0, petGalleryQuota.remaining) : 3;
  const petUploadButtonLabel = resolveHomePetUploadButtonLabel({
    t,
    uploadingPetPhoto,
    isAuthenticated,
    petUploadRemaining,
  });
  const petGalleryItems = useMemo<HomePetGalleryItem[]>(
    () => buildHomePetGalleryItems({ petGalleryPhotos, localPetGalleryLikes }),
    [localPetGalleryLikes, petGalleryPhotos],
  );
  const petGalleryLiveItemsCount = useMemo(
    () => petGalleryItems.filter((item) => !item.isSample).length,
    [petGalleryItems],
  );
  const heroFeaturedProduct = resolveHomeHeroFeaturedProduct({
    personalizedDisplayProducts,
    bestSellers,
    promoProducts,
    featured,
    products,
  });
  const heroFeaturedProductName = heroFeaturedProduct ? homeProductName(heroFeaturedProduct) : '';
  const heroFeaturedTag = buildHomeHeroFeaturedTag({ t, product: heroFeaturedProduct });
  const conversionHighlights = buildHomeConversionHighlightDescriptors({
    t,
    promoProductsCount: promoProducts.length,
    bestSellersCount: bestSellers.length,
    personalizedReadyCount,
    petGalleryLiveItemsCount,
  });
  const curatedStoryCards = buildHomeStoryCardDescriptors({
    t,
    promoProductsCount: promoProducts.length,
    bestSellersCount: bestSellers.length,
    freeShippingAmountText: market.freeShippingThreshold > 0 ? formatPrice(market.freeShippingThreshold) : '',
    globalShippingDisabled: market.freeShippingThreshold < 0,
    petGalleryLiveItemsCount,
  }).map((item) => {
    const action = () => {
      if (item.intent === 'deals') {
        openDiscountProducts();
        return;
      }
      if (item.intent === 'pet-gallery') {
        navigate('/pet-gallery');
        return;
      }
      navigate('/products');
    };
    return {
      key: item.key,
      icon: <HomeIcon path={HI[item.iconKey]} />,
      title: item.title,
      summary: item.summary,
      actionLabel: item.actionLabel,
      action,
    };
  });
  useEffect(() => {
    const syncCompareIds = () => setComparedProductIds(new Set(readCompareProductIds()));
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === 'shop-product-compare') syncCompareIds();
    };
    window.addEventListener('shop:compare-updated', syncCompareIds);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('shop:compare-updated', syncCompareIds);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const productCardCommonProps = {
    t,
    formatPrice,
    formatViewedAt,
    prefetchProduct,
    openProduct,
    handleQuickAddToCart,
    handleQuickWishlist,
    handleQuickPreview,
    handleToggleCompare,
    wishlistedProductIds,
    comparedProductIds,
  };

  if (loading) {
    return <HomeLoadingShell homeLanguageClass={homeLanguageClass} t={t} />;
  }

  if (loadError) {
    return <HomeLoadRecoveryShell homeLanguageClass={homeLanguageClass} navigate={navigate} t={t} />;
  }

  const petGalleryActionLabel = homeSectionActionLabel(t('home.petUgcTitle'), t('nav.petGallery'), petGalleryLiveItemsCount);

  return (
    <div className={homeLanguageClass}>
      <HomeHeroSection
        formatPrice={formatPrice}
        heroFeaturedProduct={heroFeaturedProduct}
        heroFeaturedProductName={heroFeaturedProductName}
        heroFeaturedTag={heroFeaturedTag}
        navigate={navigate}
        onQuickAdd={handleQuickAddToCart}
        onOpenProduct={openProduct}
        onPrefetchProduct={prefetchProduct}
        t={t}
      />

      <HomeMobileQuickPanel actions={mobileQuickActions} t={t} />

      <div className="shopee-container">
        <HomeTrustStrip
          formatPrice={formatPrice}
          freeShippingThreshold={market.freeShippingThreshold}
          t={t}
        />

        <HomeSeckillSection
          campaign={activeSeckillCampaign}
          campaignState={activeSeckillState}
          countdown={seckillCountdown}
          formatPrice={formatPrice}
          navigate={navigate}
          onPrefetchProduct={prefetchProduct}
          t={t}
        />

        <HomeCategoriesSection
          categoryTiles={categoryTiles}
          language={language}
          navigate={navigate}
          t={t}
        />

        <HomeBestSellersSection
          bestSellers={bestSellers}
          navigate={navigate}
          productCardCommonProps={productCardCommonProps}
          t={t}
        />

        <HomeConversionActionsSection
          conversionHighlights={conversionHighlights}
          guestJourneyActions={guestJourneyActions}
          isAuthenticated={isAuthenticated}
          t={t}
          usingCatalogSnapshot={usingCatalogSnapshot}
        />

        <HomeStoryGrid cards={curatedStoryCards} t={t} />

        <HomeEditorialBand
          bestSellers={bestSellers}
          formatPrice={formatPrice}
          navigate={navigate}
          onOpenProduct={openProduct}
          onQuickAdd={handleQuickAddToCart}
          t={t}
        />

        <HomePersonalizedProductsSection
          navigate={navigate}
          onAddPersonalizedReady={addPersonalizedReadyProducts}
          personalizedDealCount={personalizedDealCount}
          personalizedDisplayProducts={personalizedDisplayProducts}
          personalizedPreferenceLabel={personalizedPreferenceLabel}
          personalizedReadyCount={personalizedReadyCount}
          personalizedReadyProducts={personalizedReadyProducts}
          personalizedRecommendationSource={personalizedRecommendationSource}
          productCardCommonProps={productCardCommonProps}
          t={t}
        />

        <HomeRecentlyViewedSection
          navigate={navigate}
          onClearRecentlyViewed={() => {
            clearProductViewHistory();
            setViewPreferences(loadProductViewPreferences());
          }}
          productCardCommonProps={productCardCommonProps}
          recentlyViewedPending={recentlyViewedPending}
          recentlyViewedProducts={recentlyViewedProducts}
          t={t}
        />

        <HomeFlashOffersSection
          onOpenDiscountProducts={openDiscountProducts}
          productCardCommonProps={productCardCommonProps}
          promoProducts={promoProducts}
          t={t}
        />

        <HomeDiscoverySection
          discoveryProducts={discoveryProducts}
          hasMoreDiscoveryProducts={hasMoreDiscoveryProducts}
          navigate={navigate}
          onLoadMore={() => setVisibleCount((count) => Math.min(count + DISCOVERY_BATCH_SIZE, discoveryProducts.length))}
          productCardCommonProps={productCardCommonProps}
          t={t}
          visibleDiscoveryProducts={visibleDiscoveryProducts}
        />

        <React.Suspense fallback={null}>
          <LazyHomePetGallery
            t={t}
            items={petGalleryItems}
            previewItem={petPreviewItem}
            uploadInputRef={petUploadInputRef}
            uploadButtonLabel={petUploadButtonLabel}
            uploading={uploadingPetPhoto}
            uploadDisabled={Boolean(petGalleryQuota && !petGalleryQuota.canUpload)}
            galleryActionLabel={petGalleryActionLabel}
            onUploadClick={handlePetUploadClick}
            onPhotoSelected={handlePetPhotoSelected}
            onOpenGallery={() => navigate('/pet-gallery')}
            onPreviewItem={setPetPreviewItem}
            onClosePreview={() => setPetPreviewItem(null)}
            onLike={handlePetGalleryLike}
            onDeletePhoto={handleDeletePetPhoto}
          />
        </React.Suspense>
      </div>
      <React.Suspense fallback={null}>
        <LazySocialProofToast />
      </React.Suspense>
      {previewProduct ? (
        <React.Suspense fallback={null}>
          <LazyProductListPreviewModal
            product={previewProduct}
            productName={homeProductName(previewProduct)}
            topCategoryName={getCategoryPath(categories, previewProduct.categoryId, language) || t('nav.products')}
            renderBadges={(product) => buildProductListBadges(product, t)}
            renderSavingsText={(amount) => t('pages.productList.bestValueSavings', { amount: formatPrice(amount) })}
            wishlisted={wishlistedProductIds.has(previewProduct.id)}
            stockAlerted={false}
            formatMoney={formatPrice}
            t={t}
            onClose={() => setPreviewProduct(null)}
            onPrimary={handlePreviewPrimary}
            onStockAlert={(_event, product) => {
              setPreviewProduct(null);
              openProduct(product.id);
            }}
            onViewDetails={(productId) => {
              setPreviewProduct(null);
              openProduct(productId);
            }}
            onWishlistToggle={handleQuickWishlist}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
};

export default Home;
