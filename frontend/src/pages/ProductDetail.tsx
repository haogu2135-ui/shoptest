import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { cartApi, createApiAbortController, loyaltyApi, productApi, wishlistApi } from '../api';
import { useLanguage } from '../i18n';
import type {
  BoughtTogetherProduct,
  CartItem,
  CouponPublic,
  ProductPublic as Product,
  PublicReview,
  ProductQuestionPublic,
  ReviewStatsSummary,
  ReviewableOrder,
} from '../types';
import type { ProductReviewQueryFilters } from '../hooks/useProductDetailNonCriticalContent';
import { useMarket } from '../hooks/useMarket';
import { convertMxnToMarketAmount } from '../utils/market';
import { localizeProduct } from '../utils/localizedProduct';
import { getBundleInfo, getBundleStock } from '../utils/bundle';
import { getCartQuantityLimit } from '../utils/cartUi';
import { recordProductView } from '../utils/productViewPreferences';
import {
  hasActiveStockAlert,
  loadActiveStockAlertIds,
  STOCK_ALERTS_UPDATED_EVENT,
  type StockAlertsUpdatedEventDetail,
} from '../utils/stockAlerts';
import { conversionConfig, getDeliveryPromise } from '../utils/conversionConfig';
import { getProductOptionGroups, getProductVariants, selectCompatibleProductOption, variantMatchesSelectedOptions } from '../utils/productOptions';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { dispatchDomEvent } from '../utils/domEvents';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl } from '../utils/mediaAssets';
import { getLocalStorageItem, hasStoredValue } from '../utils/safeStorage';
import { getLimitedTimeEndMs, getLimitedTimeRemainingMs, shouldRunLimitedTimeTicker } from '../utils/limitedTimeCountdown';
import { getApiErrorMessage, getApiErrorStatus } from '../utils/apiError';
import { buildBreadcrumbStructuredData, buildProductStructuredData } from '../utils/structuredData';
import { isProductCompared } from '../utils/productCompare';
import { addGuestCartItem } from '../utils/guestCart';
import { addAppScrollListener } from '../utils/nativeScroll';
import { useNativeBackHandler } from '../utils/nativeBack';
import { AUTH_SESSION_CHANGED_EVENT } from '../utils/authEvents';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useDocumentVisibility } from '../hooks/useDocumentVisibility';
import {
  buildSelectedSpecsPayload,
  clearProductDetailSessionCaches,
  fallbackProductImage,
  findFallbackProductById,
  findSelectedProductVariant,
  isRecommendationUnavailable,
  normalizeProductImages,
  normalizeProductDetailTab,
  normalizeSizeCalculatorWeight,
  resolveProductPrimaryImage,
  buildCompleteSetItems,
  buildRelatedRecommendations,
  buildProductDetailActionLabels,
  buildProductDetailDecisionChecklistData,
  buildProductDetailFaqItems,
  buildProductDetailFitGuidance,
  buildProductDetailMainShellProps,
  buildProductDetailLoadingShellProps,
  buildProductDetailLoadErrorShellProps,
  buildProductDetailNotFoundShellProps,
  buildProductDetailMobileBuybarPresentation,
  resolveProductDetailPageTitle,
  resolveProductDetailSeoDescription,
  resolveProductDetailSeoImage,
  resolveProductDetailVariantGallerySelection,
  buildProductDetailPurchaseReadinessData,
  buildProductDetailQuantityLabels,
  buildProductDetailSelectedOptionTags,
  buildProductDetailShippingCopy,
  buildRecommendedPurchasePath,
  deriveProductDetailActionBlockState,
  deriveProductDetailPricing,
  deriveProductDetailSelectionState,
  formatLimitedTimeCountdown,
  renderProductDetailAmountText,
  resolveBuyNowBlockedReason,
  resolveMobilePurchaseStatus,
  resolveProductDetailCartActionLabels,
  resolveProductDetailLowStockUrgencyLabel,
  resolveProductDetailPurchaseModeLabel,
  resolveRecommendedPurchaseMode,
  shouldShowProductDetailDecisionChecklist,
  withProductDetailChecklistIcons,
} from './productDetailHelpers';
import type {
  PendingProductQuestion,
  ProductDetailTabKey,
  ProductRecommendationCandidate,
} from './productDetailHelpers';
import {
  ProductDetailSkeleton,
  ProductDetailLoadErrorShell,
  ProductDetailNotFoundShell,
  ProductDetailMainShell,
} from './productDetailShell';
import { ProductDetailSizeGuideModal, ProductLoyaltyContext } from './productDetailSummary';
import {
  ProductDetailFbtContext,
  resolveSelectedFbtChoice,
  type ProductDetailFbtContextValue,
} from './productDetailFbtContext';
import { PRODUCT_REVIEW_PAGE_SIZE, useProductDetailNonCriticalContent } from '../hooks/useProductDetailNonCriticalContent';
import { useProductDetailGallery } from '../hooks/useProductDetailGallery';
import { useProductDetailPurchaseActions } from '../hooks/useProductDetailPurchaseActions';
import { useProductDetailEngagementActions } from '../hooks/useProductDetailEngagementActions';
import { useProductDetailCommunityActions } from '../hooks/useProductDetailCommunityActions';
import { useProductDetailRecommendationActions } from '../hooks/useProductDetailRecommendationActions';
import { usePetProfiles } from '../hooks/usePetProfiles';
import './ProductDetail.css';

const COMPARE_UPDATED_EVENT = 'shop:compare-updated';


const ProductDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedDetailTab = normalizeProductDetailTab(searchParams.get('tab'));
  const [detailActiveTab, setDetailActiveTab] = useState<ProductDetailTabKey>(requestedDetailTab);
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string>('');
  const [activeMobileImageIndex, setActiveMobileImageIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewPage, setReviewPage] = useState(1);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewSummary, setReviewSummary] = useState<ReviewStatsSummary | null>(null);
  const [reviewFilters, setReviewFilters] = useState<ProductReviewQueryFilters>({
    rating: null,
    withPhotos: false,
    sort: 'newest',
  });
  const [availableCoupons, setAvailableCoupons] = useState<CouponPublic[]>([]);
  const [claimedCouponIds, setClaimedCouponIds] = useState<number[]>([]);
  const [reviewableOrders, setReviewableOrders] = useState<ReviewableOrder[]>([]);
  const [averageRating, setAverageRating] = useState(0);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [recommendations, setRecommendations] = useState<Product[]>([]);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsLoadFailed, setRecommendationsLoadFailed] = useState(false);
  const [fbtItems, setFbtItems] = useState<BoughtTogetherProduct[]>([]);
  const [fbtSelectedIds, setFbtSelectedIds] = useState<number[]>([]);
  const [fbtSelectedVariants, setFbtSelectedVariants] = useState<Record<number, string>>({});
  const [fbtAdding, setFbtAdding] = useState(false);
  const fbtAddingRef = useRef(false);
  const mountedRef = useRef(true);
  const [questions, setQuestions] = useState<ProductQuestionPublic[]>([]);
  const [pendingQuestions, setPendingQuestions] = useState<PendingProductQuestion[]>([]);
  const [questionText, setQuestionText] = useState('');
  const [questionSubmitting, setQuestionSubmitting] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  useNativeBackHandler(isModalVisible, () => {
    setIsModalVisible(false);
    return true;
  });
  useNativeBackHandler(sizeGuideOpen, () => {
    setSizeGuideOpen(false);
    return true;
  });
  const [sizeCalculatorBreed, setSizeCalculatorBreed] = useState('');
  const [sizeCalculatorWeight, setSizeCalculatorWeight] = useState('');
  const [purchaseMode, setPurchaseMode] = useState<'once' | 'bundle'>('once');
  const [purchaseSubmitting, setPurchaseSubmitting] = useState<'cart' | 'buy' | null>(null);
  const [isAlerted, setIsAlerted] = useState(false);
  const [isCompared, setIsCompared] = useState(false);
  const [authSessionVersion, setAuthSessionVersion] = useState(0);
  const [loyaltyTierMultiplier, setLoyaltyTierMultiplier] = useState(1);
  const { pets: savedPetProfiles, activePet: savedPetProfile, setActivePetId } = usePetProfiles();
  const autoSeededPetRef = useRef<{ id: number; breed: string; weight: string } | null>(null);
  const [desktopStickyBarVisible, setDesktopStickyBarVisible] = useState(false);
  const detailContentRef = useRef<HTMLDivElement | null>(null);
  const optionsSectionRef = useRef<HTMLDivElement | null>(null);
  const purchaseActionsRef = useRef<HTMLDivElement | null>(null);
  const { t, language } = useLanguage();
  const productDetailLocalizationRef = useRef({ t, language });
  productDetailLocalizationRef.current = { t, language };
  const {
    cancelNonCriticalContent,
    fetchQuestions,
    fetchReviewableOrders,
    fetchReviews,
    handleQuestionQueryChange,
    handleReviewFilterChange,
    handleReviewPageChange,
    isCurrentNonCriticalRequest,
    nonCriticalLoadedRef,
    nonCriticalRequestSeqRef,
    warmNonCriticalContent,
  } = useProductDetailNonCriticalContent({
    id,
    language,
    reviewFilters,
    setAvailableCoupons,
    setAverageRating,
    setClaimedCouponIds,
    setPendingQuestions,
    setQuestions,
    setRecommendations,
    setRecommendationsLoadFailed,
    setRecommendationsLoading,
    setReviewFilters,
    setReviewPage,
    setReviewSummary,
    setReviewTotal,
    setReviewableOrders,
    setReviews,
    setReviewsLoading,
  });

  const handleReviewHelpfulUpdated = useCallback((reviewId: number, helpfulCount: number, voted: boolean) => {
    setReviews((current) => current.map((item) => (
      item.id === reviewId ? { ...item, helpfulCount, userHasVoted: voted } : item
    )));
  }, []);

  const handleReviewUpdated = useCallback((updatedReview: PublicReview) => {
    setReviews((current) => current.map((item) => (
      item.id === updatedReview.id ? { ...item, ...updatedReview } : item
    )));
    const requestSeq = nonCriticalRequestSeqRef.current;
    void fetchReviews(requestSeq);
    void fetchReviewableOrders(requestSeq);
  }, [fetchReviewableOrders, fetchReviews]);

  const handleReviewDeleted = useCallback((reviewId: number) => {
    setReviews((current) => current.filter((item) => item.id !== reviewId));
    const requestSeq = nonCriticalRequestSeqRef.current;
    void fetchReviews(requestSeq);
    void fetchReviewableOrders(requestSeq);
  }, [fetchReviewableOrders, fetchReviews]);
  const pageTitle = resolveProductDetailPageTitle({
    t,
    productName: product?.name,
    loadError,
  });
  usePageTitle(pageTitle || t('pages.productDetail.product'));
  const { currency, market, formatMoney } = useMarket();
  const productSeoDescription = useMemo(
    () => resolveProductDetailSeoDescription({
      t,
      productDescription: product?.description,
      loadError,
    }),
    [loadError, product?.description, t],
  );
  const productSeoImage = resolveProductDetailSeoImage({
    selectedImage,
    productImageUrl: product?.imageUrl,
    productImages: product?.images,
  });
  const optionGroups = useMemo(() => getProductOptionGroups(product), [product]);
  const variants = useMemo(() => getProductVariants(product), [product]);
  const bundleInfo = useMemo(() => getBundleInfo(product), [product]);
  const selectedVariant = useMemo(
    () => findSelectedProductVariant(variants, selectedOptions),
    [selectedOptions, variants],
  );
  const unitStock = selectedVariant?.stock ?? product?.stock;
  const currentStock = product && purchaseMode === 'bundle' ? getBundleStock(product, unitStock) : unitStock;
  const productJsonLd = useMemo(() => {
    if (!product) return null;
    const rawPrice = selectedVariant?.price ?? product.effectivePrice ?? product.price;
    const liveAverageRating = averageRating > 0 ? averageRating : product.averageRating;
    const liveReviewCount = reviewTotal > 0 ? reviewTotal : product.reviewCount;
    const productData = buildProductStructuredData({
      id: product.id,
      name: product.name,
      description: product.description,
      imageUrl: productSeoImage || product.imageUrl,
      images: product.images,
      brand: product.brand,
      price: rawPrice != null ? convertMxnToMarketAmount(rawPrice, currency) : undefined,
      currency,
      stock: currentStock,
      path: `/products/${product.id}`,
      averageRating: liveAverageRating,
      reviewCount: liveReviewCount,
      sku: selectedVariant?.sku || undefined,
    });
    const breadcrumbData = buildBreadcrumbStructuredData([
      { name: t('nav.ariaHome'), path: '/' },
      { name: t('pages.productList.title'), path: '/products' },
      { name: product.name },
    ]);
    return [productData, breadcrumbData].filter(Boolean) as Array<Record<string, unknown>>;
  }, [
    averageRating,
    currency,
    currentStock,
    product,
    productSeoImage,
    reviewTotal,
    selectedVariant?.price,
    selectedVariant?.sku,
    t,
  ]);
  useDocumentMeta({
    enabled: !loading,
    title: pageTitle || t('pages.productDetail.product'),
    description: productSeoDescription,
    imageUrl: product ? productSeoImage : undefined,
    path: product ? `/products/${product.id}` : '/products',
    type: product ? 'product' : 'website',
    noIndex: Boolean(loadError) || !product,
    siteName: t('common.siteTitle'),
    jsonLdId: product ? `product-${product.id}` : 'product-detail',
    jsonLd: productJsonLd,
  });

  useEffect(() => {
    const nextTab = normalizeProductDetailTab(searchParams.get('tab'));
    setDetailActiveTab((current) => (current === nextTab ? current : nextTab));
  }, [searchParams]);

  const requestedVariantParam = (searchParams.get('variant') || '').trim();
  const appliedVariantParamRef = useRef<string>('');

  useEffect(() => {
    const token = getLocalStorageItem('token');
    if (!token || typeof loyaltyApi?.getMyLoyalty !== 'function') {
      setLoyaltyTierMultiplier(1);
      return;
    }
    let active = true;
    const abortController = createApiAbortController();
    Promise.resolve(loyaltyApi.getMyLoyalty({ signal: abortController.signal }))
      .then((res) => {
        if (!active || abortController.signal.aborted) return;
        const multiplier = Number(res?.data?.tierMultiplier);
        setLoyaltyTierMultiplier(Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1);
      })
      .catch((error: unknown) => {
        if (!active || abortController.signal.aborted) return;
        reportNonBlockingError('ProductDetail.loadLoyaltyTier', error);
        setLoyaltyTierMultiplier(1);
      });
    return () => {
      active = false;
      abortController.abort();
    };
  }, [authSessionVersion]);

  useEffect(() => {
    if (!savedPetProfile) {
      autoSeededPetRef.current = null;
      return;
    }
    const previousSeed = autoSeededPetRef.current;
    if (previousSeed?.id === savedPetProfile.id) return;
    const petBreed = String(savedPetProfile.breed || '').trim();
    const petWeight = Number(savedPetProfile.weight);
    const normalizedWeight = Number.isFinite(petWeight) && petWeight > 0
      ? normalizeSizeCalculatorWeight(String(petWeight))
      : '';
    autoSeededPetRef.current = {
      id: savedPetProfile.id,
      breed: petBreed,
      weight: normalizedWeight,
    };
    setSizeCalculatorBreed((current) => {
      const trimmed = current.trim();
      if (!trimmed || (previousSeed && trimmed === previousSeed.breed)) {
        return petBreed;
      }
      return current;
    });
    setSizeCalculatorWeight((current) => {
      const trimmed = current.trim();
      if (!trimmed || (previousSeed && trimmed === previousSeed.weight)) {
        return normalizedWeight;
      }
      return current;
    });
  }, [savedPetProfile]);

  const loyaltyContextValue = useMemo(
    () => ({
      tierMultiplier: loyaltyTierMultiplier,
      savedPetProfile,
      pets: savedPetProfiles,
      setActivePetId,
    }),
    [loyaltyTierMultiplier, savedPetProfile, savedPetProfiles, setActivePetId],
  );

  const openProductDetailTab = useCallback((tabKey: string) => {
    const nextTab = normalizeProductDetailTab(tabKey);
    setDetailActiveTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === 'details') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', nextTab);
    }
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (typeof document === 'undefined' || loading) return;
    const rawHash = location.hash || window.location.hash || '';
    const hash = String(rawHash).replace(/^#/, '').toLowerCase();
    if (!hash) return;
    const targetId = hash === 'reviews' || hash === 'review'
      ? 'product-reviews-card'
      : hash === 'qa' || hash === 'questions' || hash === 'ask'
        ? 'product-qa-card'
        : hash === 'specs' || hash === 'service' || hash === 'details'
          ? 'product-service-tabs'
          : '';
    if (!targetId) return;
    if (hash === 'specs' || hash === 'service' || hash === 'details') {
      openProductDetailTab(hash);
    }
    const frameId = window.requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [id, loading, location.hash, openProductDetailTab, product?.id]);

  useEffect(() => {
    setDesktopStickyBarVisible(false);
    if (loading || !product) return;
    const ctaNode = purchaseActionsRef.current;
    if (!ctaNode || typeof window === 'undefined') return;

    if (typeof window.IntersectionObserver === 'function') {
      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          const scrolledPast = !entry.isIntersecting && entry.boundingClientRect.top <= 0;
          setDesktopStickyBarVisible(scrolledPast);
        },
        { threshold: 0 },
      );
      observer.observe(ctaNode);
      return () => observer.disconnect();
    }

    const syncStickyBar = () => {
      const rect = purchaseActionsRef.current?.getBoundingClientRect();
      if (!rect) return;
      setDesktopStickyBarVisible(rect.bottom < 0);
    };
    const cleanup = addAppScrollListener(syncStickyBar, { passive: true });
    syncStickyBar();
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, [loading, product]);

  const detailProductName = useCallback((item: Pick<Product, 'id' | 'name'>) =>
    (item.name || '').trim() || t('pages.profile.productFallback', { id: item.id }), [t]);
  const trustBadges = conversionConfig.productTrustBadges.enabled ? conversionConfig.productTrustBadges.badges : [];
  const deliveryLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const deliveryPromise = useMemo(
    () => getDeliveryPromise({ currency, locale: deliveryLocale }),
    [currency, deliveryLocale],
  );
  const heroImage = useMemo(() => getOptimizedImageUrl(selectedImage || fallbackProductImage, 900), [selectedImage]);
  const heroImageSrcSet = useMemo(() => buildResponsiveImageSrcSet(selectedImage || fallbackProductImage, [480, 720, 900, 1200]), [selectedImage]);
  const shouldPreloadHeroImage = Boolean(selectedImage);
  const heroImageSizes = '(max-width: 768px) 100vw, 560px';

  useEffect(() => {
    const links: HTMLLinkElement[] = [];
    const addLink = (attributes: Record<string, string>) => {
      const link = document.createElement('link');
      Object.entries(attributes).forEach(([key, value]) => link.setAttribute(key, value));
      document.head.appendChild(link);
      links.push(link);
      return link;
    };

    const pushPreconnect = (assetUrl: string) => {
      try {
        const origin = new URL(assetUrl, window.location.origin).origin;
        if (!origin || origin === window.location.origin) return;
        if (!Array.from(document.head.querySelectorAll('link[rel="preconnect"]')).some((link) => link.getAttribute('href') === origin)) {
          addLink({ rel: 'preconnect', href: origin, crossOrigin: 'anonymous' });
        }
      } catch (error) {
        reportNonBlockingError('ProductDetail.preconnectHeroImage', error);
      }
    };

    if (shouldPreloadHeroImage && heroImage) {
      pushPreconnect(heroImage);
      addLink({
        rel: 'preload',
        as: 'image',
        href: heroImage,
        ...(heroImageSrcSet ? { imagesrcset: heroImageSrcSet, imagesizes: heroImageSizes } : {}),
      });
    }

    return () => {
      links.forEach((link) => link.remove());
    };
  }, [heroImage, heroImageSrcSet, shouldPreloadHeroImage]);

  const limitedTimeEnd = useMemo(() => getLimitedTimeEndMs(product?.limitedTimeEndAt), [product?.limitedTimeEndAt]);
  const limitedTimeTickerActive = shouldRunLimitedTimeTicker(product, now);
  const documentVisible = useDocumentVisibility();

  useEffect(() => {
    if (!limitedTimeTickerActive || !documentVisible) return;
    // Keep Jest free of perpetual 1s timers that retain the page and open handles.
    if (process.env.NODE_ENV === 'test') return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [documentVisible, limitedTimeEnd, limitedTimeTickerActive]);

  const productImages = useMemo(() => product ? normalizeProductImages(product) : [], [product]);
  const galleryImages = useMemo(() => productImages.slice(0, -1), [productImages]);
  const {
    handleGalleryKeyDown,
    handleGalleryTouchStart,
    handleMobileGalleryScroll,
    imagePaused,
    mobileGalleryRef,
    pauseImageRotation,
    pinchZoom,
    resetGalleryPinch,
    resumeImageRotation,
    scheduleImageRotationResume,
    selectAdjacentGalleryImage,
    selectGalleryImage,
    setImagePaused,
  } = useProductDetailGallery({
    activeMobileImageIndex,
    galleryImages,
    isModalVisible,
    loading,
    product,
    selectedImage,
    setActiveMobileImageIndex,
    setSelectedImage,
  });

  useEffect(() => {
    resumeImageRotation();
  }, [id, resumeImageRotation]);

  useEffect(() => {
    if (!product || !requestedVariantParam || variants.length === 0) return;
    const key = `${product.id}:${requestedVariantParam}`;
    if (appliedVariantParamRef.current === key) return;
    const normalizedParam = requestedVariantParam.toLowerCase();
    const matched = variants.find((variant) => {
      if (variant.sku && variant.sku.trim().toLowerCase() === normalizedParam) {
        return true;
      }
      const optionKey = Object.entries(variant.options || {})
        .map(([optName, optVal]) => `${optName}=${optVal}`)
        .join(',')
        .toLowerCase();
      return optionKey === normalizedParam;
    });
    if (!matched) return;
    appliedVariantParamRef.current = key;
    setSelectedOptions({ ...matched.options });
    if (matched.imageUrl) {
      pauseImageRotation();
      const gallerySelection = resolveProductDetailVariantGallerySelection({
        galleryImages,
        variantImageUrl: matched.imageUrl,
      });
      if (gallerySelection) {
        if (gallerySelection.galleryIndex >= 0) {
          selectGalleryImage(gallerySelection.imageUrl, gallerySelection.galleryIndex);
        } else {
          setSelectedImage(gallerySelection.imageUrl);
        }
      }
    }
  }, [galleryImages, pauseImageRotation, product, requestedVariantParam, selectGalleryImage, variants]);
  const selectedSpecsPayload = useMemo(
    () => buildSelectedSpecsPayload(selectedOptions, selectedVariant, purchaseMode, bundleInfo),
    [bundleInfo, purchaseMode, selectedOptions, selectedVariant],
  );

  const focusOptionsSection = () => {
    optionsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const validateOptions = () => {
    const missing = optionGroups.find((group) => !selectedOptions[group.name]);
    if (missing) {
      announceAccessibleMessage(t('pages.productDetail.selectOption', { option: missing.name }), 'warning');
      focusOptionsSection();
      return false;
    }
    if (variants.length > 0 && !selectedVariant) {
      announceAccessibleMessage(t('pages.productDetail.variantUnavailable'), 'warning');
      focusOptionsSection();
      return false;
    }
    return true;
  };

  const { handleAddToCart, handleBuyNow } = useProductDetailPurchaseActions({
    bundleInfo,
    id,
    language,
    navigate,
    optionGroupsLength: optionGroups.length,
    product,
    purchaseMode,
    purchaseSubmitting,
    quantity,
    selectedSpecsPayload,
    selectedStock: currentStock,
    selectedVariant,
    setPurchaseSubmitting,
    t,
    validateOptions,
  });

  const {
    handleAddRecommendationToCart,
    recommendationAddingId,
    resetRecommendationCartState,
  } = useProductDetailRecommendationActions({
    language,
    navigate,
    scopeKey: id,
    t,
  });

  useEffect(() => {
    if (currentStock === undefined || quantity <= currentStock) return;
    const nextQuantity = Math.max(1, currentStock);
    if (quantity !== nextQuantity) {
      setQuantity(nextQuantity);
    }
  }, [currentStock, quantity]);

  useEffect(() => {
    const handleAuthSessionChanged = () => {
      cancelNonCriticalContent();
      clearProductDetailSessionCaches();
      nonCriticalLoadedRef.current = false;
      setIsWishlisted(false);
      setClaimedCouponIds([]);
      setReviewableOrders([]);
      setRecommendations([]);
      setRecommendationsLoading(false);
      setRecommendationsLoadFailed(false);
      resetRecommendationCartState();
      setAuthSessionVersion((version) => version + 1);
    };
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);
    };
  }, [cancelNonCriticalContent, resetRecommendationCartState]);

  useEffect(() => {
    let disposed = false;
    const abortController = new AbortController();
    const nonCriticalRequestSeq = nonCriticalRequestSeqRef.current + 1;
    nonCriticalRequestSeqRef.current = nonCriticalRequestSeq;
    nonCriticalLoadedRef.current = false;
    setReviews([]);
    setReviewTotal(0);
    setReviewPage(1);
    setReviewsLoading(false);
    setReviewSummary(null);
    setReviewFilters({ rating: null, withPhotos: false, sort: 'newest' });
    setAvailableCoupons([]);
    setClaimedCouponIds([]);
    setQuestions([]);
    setPendingQuestions([]);
    setQuestionText('');
    setRecommendations([]);
    setRecommendationsLoading(false);
    setRecommendationsLoadFailed(false);
    setReviewableOrders([]);
    setAverageRating(0);
    setQuestionSubmitting(false);
    const token = getLocalStorageItem('token');
    const fetchProduct = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await productApi.getById(Number(id), { signal: abortController.signal });
        if (disposed || abortController.signal.aborted) return;
        setProduct(localizeProduct(res.data as Product, language));
        setSelectedImage(normalizeProductImages(res.data)[0]);
        setActiveMobileImageIndex(0);
        recordProductView(res.data);
        setLoadError(null);
      } catch (error) {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('ProductDetail.fetchProduct', error);
        const fallbackProduct = findFallbackProductById(Number(id));
        if (fallbackProduct) {
          setProduct(localizeProduct(fallbackProduct as Product, language));
          setSelectedImage(normalizeProductImages(fallbackProduct)[0]);
          setActiveMobileImageIndex(0);
          setLoadError(null);
          return;
        }
        const status = getApiErrorStatus(error);
        if (status === 404) {
          setLoadError(null);
        } else {
          const { t: latestT, language: latestLanguage } = productDetailLocalizationRef.current;
          setLoadError(getApiErrorMessage(error, latestT('pages.productDetail.loadFailed'), latestLanguage));
        }
        setProduct(null);
      } finally {
        if (disposed || abortController.signal.aborted) return;
        setLoading(false);
      }
    };
    fetchProduct();
    setIsAlerted(hasActiveStockAlert(Number(id)));
    if (token) {
      wishlistApi.check(0, Number(id), { signal: abortController.signal })
        .then(res => {
          if (!disposed && !abortController.signal.aborted) setIsWishlisted(res.data.wishlisted);
        })
        .catch((error) => {
          if (!disposed && !abortController.signal.aborted) reportNonBlockingError('ProductDetail.checkWishlist', error);
        });
      loadActiveStockAlertIds({ signal: abortController.signal })
        .then((ids) => {
          if (!disposed && !abortController.signal.aborted) setIsAlerted(ids.has(Number(id)));
        })
        .catch((error) => {
          if (!disposed && !abortController.signal.aborted) reportNonBlockingError('ProductDetail.loadStockAlerts', error);
        });
    }
    setIsCompared(isProductCompared(Number(id)));

    let fallbackTimer: number | null = null;
    const warmNonCritical = () => {
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      warmNonCriticalContent(nonCriticalRequestSeq);
    };
    if (process.env.NODE_ENV !== 'test') {
      fallbackTimer = window.setTimeout(warmNonCritical, 1800);
    }
    const target = detailContentRef.current;
    let observer: IntersectionObserver | null = null;
    if (target && typeof window.IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          warmNonCritical();
          observer?.disconnect();
        }
      }, { rootMargin: '520px 0px' });
      observer.observe(target);
    } else {
      let removeScrollWarmup: () => void = () => undefined;
      const detachScrollWarmup = () => {
        removeScrollWarmup();
        removeScrollWarmup = () => undefined;
      };
      const scrollWarmup = () => {
        const nextTarget = detailContentRef.current;
        if (!nextTarget) return;
        if (nextTarget.getBoundingClientRect().top < window.innerHeight + 520) {
          warmNonCritical();
          detachScrollWarmup();
        }
      };
      const scrollWarmupCleanup = addAppScrollListener(scrollWarmup, { passive: true });
      removeScrollWarmup = typeof scrollWarmupCleanup === 'function'
        ? scrollWarmupCleanup
        : () => undefined;
      scrollWarmup();
      return () => {
        disposed = true;
        abortController.abort();
        cancelNonCriticalContent();
        if (fallbackTimer !== null) {
          window.clearTimeout(fallbackTimer);
        }
        detachScrollWarmup();
        observer?.disconnect();
      }
    }

    return () => {
      disposed = true;
      abortController.abort();
      cancelNonCriticalContent();
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      observer?.disconnect();
    };
  }, [authSessionVersion, cancelNonCriticalContent, id, language, reloadToken, warmNonCriticalContent]);

  useEffect(() => {
    const productId = Number(id);
    const syncStockAlert = (event?: Event) => {
      const detail = (event as CustomEvent<StockAlertsUpdatedEventDetail | undefined>)?.detail;
      if (detail && Array.isArray(detail.productIds)) {
        setIsAlerted(detail.productIds.includes(productId));
        return;
      }
      setIsAlerted(hasActiveStockAlert(productId));
    };
    window.addEventListener(STOCK_ALERTS_UPDATED_EVENT, syncStockAlert);
    window.addEventListener('storage', syncStockAlert);
    return () => {
      window.removeEventListener(STOCK_ALERTS_UPDATED_EVENT, syncStockAlert);
      window.removeEventListener('storage', syncStockAlert);
    };
  }, [id]);

  useEffect(() => {
    const syncCompareState = () => setIsCompared(isProductCompared(Number(id)));
    window.addEventListener(COMPARE_UPDATED_EVENT, syncCompareState);
    window.addEventListener('storage', syncCompareState);
    return () => {
      window.removeEventListener(COMPARE_UPDATED_EVENT, syncCompareState);
      window.removeEventListener('storage', syncCompareState);
    };
  }, [id]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const productId = Number(product?.id);
    if (!Number.isFinite(productId) || productId <= 0 || typeof productApi?.getBoughtTogether !== 'function') {
      setFbtItems((current) => (current.length === 0 ? current : []));
      setFbtSelectedIds((current) => (current.length === 0 ? current : []));
      setFbtSelectedVariants((current) => (Object.keys(current).length === 0 ? current : {}));
      return;
    }
    let disposed = false;
    const abortController = new AbortController();
    Promise.resolve(productApi.getBoughtTogether(productId, 4, { signal: abortController.signal }))
      .then((response) => {
        if (disposed || abortController.signal.aborted) return;
        const rawItems = Array.isArray(response?.data?.items) ? response.data.items : [];
        const purchasableItems: BoughtTogetherProduct[] = rawItems
          .filter((item) => item && Number(item.id) > 0 && Number(item.id) !== productId && !isRecommendationUnavailable(item))
          .map((item) => ({
            ...localizeProduct(item, language),
            coPurchaseCount: Math.max(0, Number(item.coPurchaseCount || 0)),
            source: item.source,
          }));
        const autoSelectableIds = purchasableItems
          .filter((item) => !hasPendingPurchaseChoice(item))
          .map((item) => item.id);
        setFbtItems((current) => (current.length === 0 && purchasableItems.length === 0 ? current : purchasableItems));
        setFbtSelectedIds((current) => (
          current.length === 0 && autoSelectableIds.length === 0
            ? current
            : autoSelectableIds
        ));
        setFbtSelectedVariants((current) => (Object.keys(current).length === 0 ? current : {}));
      })
      .catch((error: unknown) => {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('ProductDetail.fetchBoughtTogether', error);
        setFbtItems((current) => (current.length === 0 ? current : []));
        setFbtSelectedIds((current) => (current.length === 0 ? current : []));
        setFbtSelectedVariants((current) => (Object.keys(current).length === 0 ? current : {}));
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [language, product?.id]);

  const handleToggleFbtItem = useCallback((itemId: number) => {
    const item = fbtItems.find((candidate) => candidate.id === itemId);
    setFbtSelectedIds((current) => {
      if (current.includes(itemId)) {
        return current.filter((existingId) => existingId !== itemId);
      }
      if (!item) return current;
      if (hasPendingPurchaseChoice(item) && !resolveSelectedFbtChoice(item, fbtSelectedVariants[itemId], language)) {
        return current;
      }
      return [...current, itemId];
    });
  }, [fbtItems, fbtSelectedVariants, language]);

  const handleSelectFbtVariant = useCallback((itemId: number, choiceKey: string) => {
    const item = fbtItems.find((candidate) => candidate.id === itemId);
    if (!item) return;
    const normalizedKey = choiceKey.trim();
    const resolved = normalizedKey ? resolveSelectedFbtChoice(item, normalizedKey, language) : null;
    setFbtSelectedVariants((current) => {
      if (!resolved) {
        if (!Object.prototype.hasOwnProperty.call(current, itemId)) return current;
        const next = { ...current };
        delete next[itemId];
        return next;
      }
      if (current[itemId] === resolved.key) return current;
      return { ...current, [itemId]: resolved.key };
    });
    setFbtSelectedIds((current) => {
      if (!resolved) {
        return current.filter((existingId) => existingId !== itemId);
      }
      return current.includes(itemId) ? current : [...current, itemId];
    });
  }, [fbtItems, language]);

  const handleSelectAllFbt = useCallback(() => {
    setFbtSelectedIds(
      fbtItems
        .filter((item) => (
          !hasPendingPurchaseChoice(item)
          || Boolean(resolveSelectedFbtChoice(item, fbtSelectedVariants[item.id], language))
        ))
        .map((item) => item.id),
    );
  }, [fbtItems, fbtSelectedVariants, language]);

  const {
    claimingCouponId,
    handleClaimCoupon,
    handleCompare,
    handleFavorite,
    handleShare,
    handleStockAlert,
  } = useProductDetailEngagementActions({
    id,
    isAlerted,
    language,
    navigate,
    product,
    setClaimedCouponIds,
    setIsAlerted,
    setIsCompared,
    setIsWishlisted,
    t,
  });

  const {
    handleAddReview,
    handleAskQuestion,
    handleToggleQuestionHelpful,
    questionHelpfulPendingIds,
  } = useProductDetailCommunityActions({
    fetchQuestions,
    fetchReviewableOrders,
    fetchReviews,
    id,
    isCurrentNonCriticalRequest,
    language,
    navigate,
    nonCriticalRequestSeqRef,
    questionText,
    setPendingQuestions,
    setQuestions,
    setQuestionSubmitting,
    setQuestionText,
    t,
  });


  if (loading) {
    return (
      <ProductDetailSkeleton
        {...buildProductDetailLoadingShellProps({
          label: t('common.loading'),
        })}
      />
    );
  }

  if (!product) {
    if (loadError) {
      return (
        <ProductDetailLoadErrorShell
          {...buildProductDetailLoadErrorShellProps({
            t,
            loadError,
            onRetry: () => setReloadToken((value) => value + 1),
            onBrowse: () => navigate('/products'),
            onCoupons: () => navigate('/coupons'),
            onPetFinder: () => navigate('/pet-finder'),
            onSupport: () => dispatchDomEvent('shop:open-support'),
          })}
        />
      );
    }
    return (
      <ProductDetailNotFoundShell
        {...buildProductDetailNotFoundShellProps({
          t,
          onBrowse: () => navigate('/products'),
          onWishlist: () => navigate('/wishlist'),
          onCoupons: () => navigate('/coupons'),
          onPetFinder: () => navigate('/pet-finder'),
        })}
      />
    );
  }

  const productName = detailProductName(product);
  const {
    addCartActionLabel,
    buyNowActionLabel,
    selectOptionsActionLabel,
    questionInputLabel,
    questionSubmitActionLabel,
    stockAlertActionLabel,
    favoriteActionLabel,
    compareActionLabel,
    shareActionLabel,
    homeActionLabel,
    sizeGuideActionLabel,
    resetSelectedOptionsActionLabel,
    sizeBreedInputLabel,
    sizeWeightInputLabel,
    purchaseModeActionLabel,
    useRecommendedPathActionLabel,
    sizeGuideConfirmActionLabel,
  } = buildProductDetailActionLabels({
    t,
    productName,
    isAlerted,
    isWishlisted,
    isCompared,
  });
  const {
    selectedStock,
    isOutOfStock,
    stockLabel,
    lowStockCount,
    isLowStock,
    hasCompleteOptions,
    hasUnavailableSelectedVariant,
    optionsMissing,
    purchaseSelectionBlocked,
  } = deriveProductDetailSelectionState({
    selectedStock: currentStock,
    quantity,
    optionGroups,
    variantsLength: variants.length,
    selectedVariant,
    selectedOptions,
    enoughStockLabel: t('pages.productDetail.enough'),
  });
  const lowStockUrgencyLabel = resolveProductDetailLowStockUrgencyLabel({
    t,
    isLowStock,
    lowStockCount: Number(lowStockCount || 0),
  });
  const displayedRating = Number(averageRating || product.averageRating || 0);
  const {
    activePrice,
    displayPrice,
    bundleSavings,
    purchaseSubtotal,
    purchaseSavings,
    discountPercent,
    originalReferencePrice,
    priceSavingsAmount,
    priceSavingsPercent,
  } = deriveProductDetailPricing({
    product,
    selectedVariant,
    purchaseMode,
    bundleInfo,
    quantity,
  });
  const {
    productFreeShippingText,
    productShippingText,
  } = buildProductDetailShippingCopy({
    t,
    freeShippingThreshold: market.freeShippingThreshold,
    formatMoney,
    productFreeShipping: product.freeShipping,
    productShipping: product.shipping,
  });
  const purchaseModeLabel = resolveProductDetailPurchaseModeLabel(purchaseMode, t);
  const limitedTimeRemaining = getLimitedTimeRemainingMs(product, now);
  const limitedTimePromoActive = limitedTimeRemaining > 0;
  const {
    addToCartBlocked,
    mobileAddToCartBlocked,
    buyNowBlocked,
  } = deriveProductDetailActionBlockState({
    isOutOfStock,
    purchaseSelectionBlocked,
    purchaseSubmitting,
  });
  const {
    addToCartActionLabel,
    mobileCartBlockedReason,
  } = resolveProductDetailCartActionLabels({
    purchaseSelectionBlocked,
    selectOptionsActionLabel,
    addCartActionLabel,
  });
  const buyNowBlockedReason = resolveBuyNowBlockedReason({
    t,
    productName,
    isOutOfStock,
    purchaseSelectionBlocked,
    selectOptionsActionLabel,
    buyNowActionLabel,
  });
  const selectedOptionTags = buildProductDetailSelectedOptionTags(optionGroups, selectedOptions, language);
  const {
    sizeOptionGroup,
    recommendedSize,
    recommendedSizeValue,
    recommendedSizeLabel,
    fitConfidenceText,
  } = buildProductDetailFitGuidance({
    t,
    language,
    optionGroups,
    sizeCalculatorBreed,
    sizeCalculatorWeight,
    hasCompleteOptions,
  });
  const handleSetSelectedOptions: React.Dispatch<React.SetStateAction<Record<string, string>>> = (next) => {
    setSelectedOptions(next);
    if (typeof next !== 'function' && Object.keys(next).length === 0) {
      const primaryImage = normalizeProductImages(product)[0];
      if (primaryImage) {
        selectGalleryImage(primaryImage, 0, { pauseRotation: false });
      }
      resumeImageRotation();
    }
  };
  const selectOptionValue = (groupName: string, value: string) => {
    const nextOptions = selectCompatibleProductOption(optionGroups, variants, selectedOptions, groupName, value);
    setSelectedOptions(nextOptions);
    const variantImage = variants.find((variant) =>
      variantMatchesSelectedOptions([variant], nextOptions),
    )?.imageUrl;
    const gallerySelection = resolveProductDetailVariantGallerySelection({
      galleryImages,
      variantImageUrl: variantImage,
    });
    if (!gallerySelection) return;
    pauseImageRotation();
    if (gallerySelection.galleryIndex >= 0) {
      selectGalleryImage(gallerySelection.imageUrl, gallerySelection.galleryIndex);
      return;
    }
    setSelectedImage(gallerySelection.imageUrl);
  };
  const formatCountdown = (milliseconds: number) => formatLimitedTimeCountdown(milliseconds, t);
  const decisionChecklist = withProductDetailChecklistIcons(buildProductDetailDecisionChecklistData({
    t,
    isOutOfStock,
    isLowStock,
    optionGroupsLength: optionGroups.length,
    hasCompleteOptions,
    hasUnavailableSelectedVariant,
    lowStockCount,
    stockLabel,
    deliveryEnabled: Boolean(deliveryPromise.enabled),
    deliveryWindowText: deliveryPromise.windowText,
    productShippingText,
  }));
  const recommendedPurchaseMode = resolveRecommendedPurchaseMode({ bundleInfo, bundleSavings });
  const {
    recommendedPathTitle,
    recommendedPathText,
  } = buildRecommendedPurchasePath({
    recommendedPurchaseMode,
    bundleInfo,
    bundleSavings,
    quantity,
    t,
    formatMoney,
    renderAmountText: renderProductDetailAmountText,
  });
  const {
    quantityValueLabel,
    decreaseQuantityLabel,
    increaseQuantityLabel,
  } = buildProductDetailQuantityLabels(t, quantity);

  const handleQuantityChange = (value: number) => {
    const maxQuantity = selectedStock === 0 ? 0 : getCartQuantityLimit(selectedStock);
    if (value > 0 && value <= maxQuantity) {
      setQuantity(value);
    }
  };


  const relatedRecommendations = buildRelatedRecommendations(product, recommendations);
  const completeSetItems = buildCompleteSetItems(relatedRecommendations);
  const retryRecommendations = () => {
    const requestSeq = nonCriticalRequestSeqRef.current + 1;
    nonCriticalRequestSeqRef.current = requestSeq;
    nonCriticalLoadedRef.current = false;
    warmNonCriticalContent(requestSeq);
  };
  const mobilePurchaseStatus = resolveMobilePurchaseStatus({
    t,
    isOutOfStock,
    hasUnavailableSelectedVariant,
    optionsMissing,
    isLowStock,
    lowStockUrgencyLabel,
  });
  const {
    mobileBuybarPrice,
    mobileBuybarStatus,
  } = buildProductDetailMobileBuybarPresentation({
    displayPrice,
    formatMoney,
    mobilePurchaseStatus,
  });
  const shouldShowDecisionChecklist = shouldShowProductDetailDecisionChecklist({
    optionsMissing,
    hasUnavailableSelectedVariant,
    isOutOfStock,
    isLowStock,
  });
  const purchaseReadinessItems = withProductDetailChecklistIcons(buildProductDetailPurchaseReadinessData({
    t,
    isOutOfStock,
    isLowStock,
    purchaseSelectionBlocked,
    optionGroupsLength: optionGroups.length,
    hasUnavailableSelectedVariant,
    hasCompleteOptions,
    stockLabel,
    lowStockCount,
    deliveryEnabled: Boolean(deliveryPromise.enabled),
    deliveryWindowText: deliveryPromise.windowText,
    productShippingText,
    purchaseSavings,
    purchaseSubtotal,
    formatMoney,
  }));
  const productFaqItems = buildProductDetailFaqItems(t);

  const shellProps = buildProductDetailMainShellProps({
    activeMobileImageIndex,
    addToCartActionLabel,
    addToCartBlocked,
    availableCoupons,
    bundleInfo,
    bundleSavings,
    buyNowBlocked,
    buyNowBlockedReason,
    claimedCouponIds,
    claimingCouponId,
    compareActionLabel,
    completeSetItems,
    decisionChecklist,
    decreaseQuantityLabel,
    deliveryPromise,
    desktopStickyBarVisible,
    detailActiveTab,
    detailContentRef,
    detailProductName,
    discountPercent,
    displayPrice,
    displayedRating,
    favoriteActionLabel,
    fitConfidenceText,
    formatCountdown,
    formatMoney,
    galleryImages,
    handleAddRecommendationToCart,
    handleAddReview,
    handleAddToCart,
    handleAskQuestion,
    handleBuyNow,
    handleClaimCoupon,
    handleCompare,
    handleFavorite,
    handleGalleryKeyDown,
    handleGalleryTouchStart,
    handleMobileGalleryScroll,
    handleQuantityChange,
    onQuestionQueryChange: handleQuestionQueryChange,
    onToggleQuestionHelpful: handleToggleQuestionHelpful,
    questionHelpfulPendingIds,
    handleReviewFilterChange,
    handleReviewHelpfulUpdated,
    handleReviewDeleted,
    handleReviewUpdated,
    handleShare,
    handleStockAlert,
    hasCompleteOptions,
    hasUnavailableSelectedVariant,
    heroImage,
    heroImageSizes,
    heroImageSrcSet,
    homeActionLabel,
    id,
    imagePaused,
    increaseQuantityLabel,
    isAlerted,
    isCompared,
    isLowStock,
    isModalVisible,
    isOutOfStock,
    isWishlisted,
    language,
    limitedTimePromoActive,
    limitedTimeRemaining,
    lowStockCount,
    lowStockUrgencyLabel,
    mobileAddToCartBlocked,
    mobileBuybarPrice,
    mobileBuybarStatus,
    mobileCartBlockedReason,
    mobileGalleryRef,
    navigate,
    openProductDetailTab,
    optionGroups,
    optionsSectionRef,
    originalReferencePrice,
    pauseImageRotation,
    pendingQuestions,
    pinchZoom,
    priceSavingsAmount,
    priceSavingsPercent,
    product,
    productFaqItems,
    productFreeShippingText,
    productImages,
    productName,
    productShippingText,
    purchaseActionsRef,
    purchaseMode,
    purchaseModeActionLabel,
    purchaseModeLabel,
    purchaseReadinessItems,
    purchaseSavings,
    purchaseSelectionBlocked,
    purchaseSubmitting,
    purchaseSubtotal,
    quantity,
    quantityValueLabel,
    questionInputLabel,
    questionSubmitActionLabel,
    questionSubmitting,
    questionText,
    questions,
    recommendationAddingId,
    recommendationsLoadFailed,
    recommendationsLoading,
    recommendedPathText,
    recommendedPathTitle,
    recommendedPurchaseMode,
    recommendedSize,
    recommendedSizeLabel,
    recommendedSizeValue,
    relatedRecommendations,
    renderProductDetailAmountText,
    resetGalleryPinch,
    resetSelectedOptionsActionLabel,
    resumeImageRotation,
    retryRecommendations,
    reviewFilters,
    reviewPage,
    reviewPageSize: PRODUCT_REVIEW_PAGE_SIZE,
    reviewSummary,
    reviewTotal,
    reviewableOrders,
    reviews,
    reviewsLoading,
    handleReviewPageChange,
    scheduleImageRotationResume,
    selectAdjacentGalleryImage,
    selectGalleryImage,
    selectOptionValue,
    selectedImage,
    selectedOptionTags,
    selectedOptions,
    selectedStock,
    selectedVariant,
    setImagePaused,
    setIsModalVisible,
    setPurchaseMode,
    setQuestionText,
    setSelectedImage,
    setSelectedOptions: handleSetSelectedOptions,
    setSizeCalculatorBreed,
    setSizeCalculatorWeight,
    setSizeGuideOpen,
    shareActionLabel,
    shouldShowDecisionChecklist,
    sizeBreedInputLabel,
    sizeCalculatorBreed,
    sizeCalculatorWeight,
    sizeGuideActionLabel,
    sizeOptionGroup,
    sizeWeightInputLabel,
    stockAlertActionLabel,
    stockLabel,
    t,
    trustBadges,
    useRecommendedPathActionLabel,
    variants,
  });

  const handleAddFbtBundle = async () => {
    if (fbtAddingRef.current || !product) return;
    const selectedCompanions = fbtItems.filter((item) => fbtSelectedIds.includes(item.id));
    const includeCurrent = !isOutOfStock;
    if (includeCurrent && optionGroups.length > 0 && !validateOptions()) {
      return;
    }
    const entries: Array<{ product: Product; cartSnapshot: Product; specs?: string; price?: number; name: string }> = [];
    const skippedNames: string[] = [];
    if (includeCurrent) {
      const normalizedCurrentSpecs = optionGroups.length || purchaseMode !== 'once'
        ? selectedSpecsPayload
        : undefined;
      const currentCartSnapshot: Product = {
        ...product,
        stock: selectedStock ?? product.stock,
        price: displayPrice,
        effectivePrice: displayPrice,
        imageUrl: selectedVariant?.imageUrl || resolveProductPrimaryImage(product),
      };
      entries.push({
        product,
        cartSnapshot: currentCartSnapshot,
        specs: normalizedCurrentSpecs,
        price: displayPrice,
        name: detailProductName(product),
      });
    }
    selectedCompanions.forEach((item) => {
      const itemName = detailProductName(item);
      if (hasPendingPurchaseChoice(item)) {
        const selectedChoice = resolveSelectedFbtChoice(item, fbtSelectedVariants[item.id], language);
        if (!selectedChoice) {
          skippedNames.push(itemName);
          return;
        }
        const companionCartSnapshot: Product = {
          ...item,
          stock: selectedChoice.stock ?? item.stock,
          price: selectedChoice.price,
          effectivePrice: selectedChoice.price,
          imageUrl: selectedChoice.imageUrl || resolveProductPrimaryImage(item),
        };
        entries.push({
          product: item,
          cartSnapshot: companionCartSnapshot,
          specs: selectedChoice.specsPayload,
          price: selectedChoice.price,
          name: itemName,
        });
        return;
      }
      const companionPrice = Number(item.effectivePrice ?? item.price ?? 0);
      entries.push({
        product: item,
        cartSnapshot: item,
        specs: undefined,
        price: companionPrice,
        name: itemName,
      });
    });
    const totalCount = entries.length + skippedNames.length;
    if (totalCount === 0) return;
    if (entries.length === 0) {
      announceAccessibleMessage(t('pages.productDetail.fbtNoneAdded'), 'error');
      return;
    }

    fbtAddingRef.current = true;
    setFbtAdding(true);
    const token = getLocalStorageItem('token');
    let addedCount = 0;
    try {
      for (const entry of entries) {
        try {
          if (token) {
            await cartApi.addItem(0, entry.product.id, 1, entry.specs);
            addedCount += 1;
          } else {
            const added = addGuestCartItem(entry.cartSnapshot, 1, entry.specs, entry.price);
            if (added) {
              addedCount += 1;
            } else {
              skippedNames.push(entry.name);
            }
          }
        } catch (error: unknown) {
          reportNonBlockingError('ProductDetail.addFbtBundleItem', error);
          skippedNames.push(entry.name);
        }
      }
      if (!mountedRef.current) return;
      if (addedCount === 0) {
        announceAccessibleMessage(t('pages.productDetail.fbtNoneAdded'), 'error');
      } else if (addedCount < totalCount) {
        if (token) {
          dispatchDomEvent('shop:cart-updated');
        }
        announceAccessibleMessage(
          t('pages.productDetail.fbtPartialWarning', {
            added: addedCount,
            total: totalCount,
            skipped: skippedNames.join(', '),
          }),
          'warning',
        );
        dispatchDomEvent('shop:open-cart');
      } else {
        if (token) {
          dispatchDomEvent('shop:cart-updated');
        }
        announceAccessibleMessage(t('pages.productDetail.fbtAddedBundle', { count: addedCount }), 'success');
        dispatchDomEvent('shop:open-cart');
      }
    } finally {
      fbtAddingRef.current = false;
      if (mountedRef.current) {
        setFbtAdding(false);
      }
    }
  };

  const fbtContextValue: ProductDetailFbtContextValue = {
    currentProduct: product,
    currentProductInStock: !isOutOfStock,
    currentProductPrice: displayPrice,
    fbtItems,
    selectedIds: fbtSelectedIds,
    selectedVariants: fbtSelectedVariants,
    freeShippingThreshold: market.freeShippingThreshold,
    language,
    fbtAdding,
    onToggleItem: handleToggleFbtItem,
    onSelectVariant: handleSelectFbtVariant,
    onSelectAll: handleSelectAllFbt,
    onAddBundle: handleAddFbtBundle,
  };

  return (
    <>
      <ProductLoyaltyContext.Provider value={loyaltyContextValue}>
        <ProductDetailFbtContext.Provider value={fbtContextValue}>
          <ProductDetailMainShell {...shellProps} />
        </ProductDetailFbtContext.Provider>
      </ProductLoyaltyContext.Provider>
      <ProductDetailSizeGuideModal
        open={sizeGuideOpen}
        setOpen={setSizeGuideOpen}
        sizeGuideConfirmActionLabel={sizeGuideConfirmActionLabel}
        t={t}
      />
    </>
  );

};

export default ProductDetail;
