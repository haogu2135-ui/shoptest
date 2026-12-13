import React, { useContext, useEffect, useState } from 'react';
import type { Dispatch, MutableRefObject, ReactNode, SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopInput from '../components/ShopInput';
import ShopSegmented from '../components/ShopSegmented';
import { getCartQuantityLimit } from '../utils/cartUi';
import ShopRate from '../components/ShopRate';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopModal from '../components/ShopModal';
import type { CouponPublic, PetProfile, ProductPublic as Product, ProductVariant } from '../types';
import { useMarket } from '../hooks/useMarket';
import type { CurrencyCode } from '../utils/market';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getLocalStorageItem, hasStoredValue, removeLocalStorageItem, setLocalStorageItem } from '../utils/safeStorage';
import { getCouponPayablePercent, getCouponRemaining, isCouponInValidWindow } from '../utils/couponCenter';
import {
  clearSavedDeliveryPostalCode,
  estimateMexicoDelivery,
  loadSavedDeliveryPostalCode,
  normalizeMexicoPostalCode,
  saveDeliveryPostalCode,
} from '../utils/deliveryEstimator';
import { getLocalizedOptionLabel, isSizeOptionName } from '../utils/localizedProductOptions';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { getOptionValueStockState, type ProductOptionGroup } from '../utils/productOptions';
import {
  assessProductForPet,
  estimateConsumableSupply,
  extractProductPetSpecs,
} from '../utils/petFit';
import { formatProductSpecLabel } from '../utils/productSpecLabels';
import '../styles/pet-domain.css';
import {
  normalizeSizeCalculatorWeight,
  PRODUCT_SIZE_CALCULATOR_MAX_WEIGHT_KG,
  renderTrustIcon,
  resolvePetProfileAutoFit,
} from './productDetailHelpers';
import { ProductDetailCompleteSet } from './productDetailRecommendations';
import { ProductDetailMobileBuyBar } from './productDetailBuyBar';

export const ProductLoyaltyContext = React.createContext<{
  tierMultiplier: number;
  savedPetProfile?: PetProfile | null;
  pets?: PetProfile[];
  setActivePetId?: (petId: number | null) => void;
}>({
  tierMultiplier: 1,
  savedPetProfile: null,
  pets: [],
});

type MarketDeliveryEstimate = {
  postalCode: string;
  minDays: number;
  maxDays: number;
  zoneLabelKey: string;
  zoneDefaultLabel?: string;
};

type MarketPostalRule = {
  inputMode: 'numeric' | 'text';
  maxLength: number;
  example: string;
  sanitize: (raw: string) => string;
  estimate: (raw: string) => MarketDeliveryEstimate | null;
};

const normalizeSpacedAlphanumericPostal = (raw: string): string =>
  raw.trim().toUpperCase().replace(/\s+/g, ' ');

const MARKET_POSTAL_RULES: Record<CurrencyCode, MarketPostalRule> = {
  MXN: {
    inputMode: 'numeric',
    maxLength: 5,
    example: '06600',
    sanitize: (raw) => raw.replace(/\D/g, '').slice(0, 5),
    estimate: (raw) => {
      const mx = estimateMexicoDelivery(normalizeMexicoPostalCode(raw));
      return mx ? {
        postalCode: mx.postalCode,
        minDays: mx.minDays,
        maxDays: mx.maxDays,
        zoneLabelKey: mx.zoneLabelKey,
      } : null;
    },
  },
  USD: {
    inputMode: 'numeric',
    maxLength: 10,
    example: '10001',
    sanitize: (raw) => raw.replace(/[^0-9-]/g, '').slice(0, 10),
    estimate: (raw) => {
      const normalized = raw.trim().replace(/\s+/g, '');
      if (!/^\d{5}(-\d{4})?$/.test(normalized)) return null;
      const prefix = Number(normalized.slice(0, 5));
      if (prefix < 501) return null;
      return {
        postalCode: normalized,
        minDays: 2,
        maxDays: 4,
        zoneLabelKey: 'pages.productDetail.deliveryEtaZoneInternational',
        zoneDefaultLabel: 'Standard Shipping',
      };
    },
  },
  CAD: {
    inputMode: 'text',
    maxLength: 7,
    example: 'M5V 3L9',
    sanitize: (raw) => raw.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 7),
    estimate: (raw) => {
      const compact = raw.trim().toUpperCase().replace(/[\s-]+/g, '');
      if (!/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(compact)) return null;
      return {
        postalCode: `${compact.slice(0, 3)} ${compact.slice(3)}`,
        minDays: 3,
        maxDays: 6,
        zoneLabelKey: 'pages.productDetail.deliveryEtaZoneInternational',
        zoneDefaultLabel: 'Standard Shipping',
      };
    },
  },
  GBP: {
    inputMode: 'text',
    maxLength: 8,
    example: 'SW1A 1AA',
    sanitize: (raw) => raw.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 8),
    estimate: (raw) => {
      const compact = raw.trim().toUpperCase().replace(/\s+/g, '');
      if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(compact)) return null;
      const outward = compact.slice(0, -3);
      const inward = compact.slice(-3);
      return {
        postalCode: `${outward} ${inward}`,
        minDays: 4,
        maxDays: 7,
        zoneLabelKey: 'pages.productDetail.deliveryEtaZoneInternational',
        zoneDefaultLabel: 'Standard Shipping',
      };
    },
  },
  EUR: {
    inputMode: 'text',
    maxLength: 10,
    example: '28001',
    sanitize: (raw) => raw.toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 10),
    estimate: (raw) => {
      const normalized = normalizeSpacedAlphanumericPostal(raw);
      if (!/^[A-Z0-9][A-Z0-9 -]{2,8}[A-Z0-9]$/.test(normalized)) return null;
      return {
        postalCode: normalized,
        minDays: 4,
        maxDays: 8,
        zoneLabelKey: 'pages.productDetail.deliveryEtaZoneInternational',
        zoneDefaultLabel: 'Standard Shipping',
      };
    },
  },
};

const getMarketPostalStorageKey = (currency: CurrencyCode) => `shop_delivery_postal_${currency.toLowerCase()}`;

const loadSavedMarketPostalCode = (currency: CurrencyCode): string => {
  if (currency === 'MXN') return loadSavedDeliveryPostalCode();
  const stored = getLocalStorageItem(getMarketPostalStorageKey(currency));
  if (!stored) return '';
  const rule = MARKET_POSTAL_RULES[currency] || MARKET_POSTAL_RULES.MXN;
  const estimate = rule.estimate(stored);
  return estimate ? estimate.postalCode : '';
};

const saveMarketPostalCode = (currency: CurrencyCode, postalCode: string): void => {
  if (currency === 'MXN') {
    saveDeliveryPostalCode(postalCode);
    return;
  }
  setLocalStorageItem(getMarketPostalStorageKey(currency), postalCode);
};

const clearSavedMarketPostalCode = (currency: CurrencyCode): void => {
  if (currency === 'MXN') {
    clearSavedDeliveryPostalCode();
    return;
  }
  removeLocalStorageItem(getMarketPostalStorageKey(currency));
};

type DeliveryPromiseView = {
  enabled: boolean;
  shipsToday: boolean;
  cutoffHour: number;
  windowText: string;
};

type SelectedOptionTag = {
  name: string;
  label: string;
  value?: string;
  valueLabel: string;
};

type PurchaseChecklistItem = {
  key: string;
  icon: ReactNode;
  ready: boolean;
  title: string;
  text: ReactNode;
};

type BundleInfoView = {
  price: number;
  title: string;
  items: Array<{ name: string; quantity?: number; productId?: number }>;
};

type TrustBadgeView = {
  titleKey: string;
  textKey: string;
  icon: string;
};

type SizeOptionGroupView = ProductOptionGroup | undefined;

export type ProductDetailSummaryProps = {
  addToCartActionLabel: string;
  addToCartBlocked: boolean;
  availableCoupons?: CouponPublic[];
  bundleInfo: BundleInfoView | null;
  bundleSavings: number;
  buyNowBlocked: boolean;
  buyNowBlockedReason: string;
  claimedCouponIds?: number[];
  claimingCouponId?: number | null;
  compareActionLabel: string;
  completeSetItems: Product[];
  currency?: CurrencyCode;
  decisionChecklist: PurchaseChecklistItem[];
  decreaseQuantityLabel: string;
  deliveryPromise: DeliveryPromiseView;
  detailProductName: (item: Pick<Product, 'id' | 'name'>) => string;
  displayPrice: number;
  displayedRating: number;
  favoriteActionLabel: string;
  fitConfidenceText: string;
  formatCountdown: (milliseconds: number) => string;
  formatMoney: (amount?: number | null) => string;
  handleAddRecommendationToCart: (event: React.MouseEvent<HTMLElement>, item: Product) => void | Promise<void>;
  handleAddToCart: () => void | Promise<void>;
  handleBuyNow: () => void | Promise<void>;
  handleClaimCoupon?: (coupon: CouponPublic) => void | Promise<void>;
  handleCompare: () => void;
  handleFavorite: () => void | Promise<void>;
  handleQuantityChange: (next: number) => void;
  handleShare?: () => void | Promise<void>;
  handleStockAlert: () => void;
  hasCompleteOptions: boolean;
  hasUnavailableSelectedVariant: boolean;
  homeActionLabel: string;
  increaseQuantityLabel: string;
  isAlerted: boolean;
  isCompared: boolean;
  isLowStock: boolean;
  isOutOfStock: boolean;
  isWishlisted: boolean;
  language: string;
  limitedTimePromoActive: boolean;
  limitedTimeRemaining: number;
  lowStockCount: number | null;
  lowStockUrgencyLabel: string;
  mobileAddToCartBlocked: boolean;
  mobileBuybarPrice: string;
  mobileBuybarStatus: string;
  mobileCartBlockedReason: string;
  navigate: NavigateFunction;
  optionGroups: ProductOptionGroup[];
  optionsSectionRef: MutableRefObject<HTMLDivElement | null>;
  originalReferencePrice?: number;
  priceSavingsAmount: number;
  priceSavingsPercent: number;
  product: Product;
  productFreeShippingText: ReactNode;
  productName: string;
  productShippingText: ReactNode;
  purchaseActionsRef?: MutableRefObject<HTMLDivElement | null>;
  purchaseMode: 'once' | 'bundle';
  purchaseModeActionLabel: string;
  purchaseModeLabel: string;
  purchaseReadinessItems: PurchaseChecklistItem[];
  purchaseSavings: number;
  purchaseSelectionBlocked: boolean;
  purchaseSubmitting: 'cart' | 'buy' | null;
  purchaseSubtotal: number;
  quantity: number;
  quantityValueLabel: string;
  recommendationAddingId: number | null;
  recommendedPathText: ReactNode;
  recommendedPathTitle: string;
  recommendedPurchaseMode: 'once' | 'bundle';
  recommendedSize: string | null;
  recommendedSizeLabel: string;
  recommendedSizeValue?: string;
  renderProductDetailAmountText: (label: string, amount: string) => ReactNode;
  resetSelectedOptionsActionLabel: string;
  selectOptionValue: (groupName: string, value: string) => void;
  selectedOptionTags: SelectedOptionTag[];
  selectedOptions: Record<string, string>;
  selectedStock?: number;
  selectedVariant?: ProductVariant | null;
  setPurchaseMode: Dispatch<SetStateAction<'once' | 'bundle'>>;
  setSelectedOptions: Dispatch<SetStateAction<Record<string, string>>>;
  setSizeCalculatorBreed: Dispatch<SetStateAction<string>>;
  setSizeCalculatorWeight: Dispatch<SetStateAction<string>>;
  setSizeGuideOpen: Dispatch<SetStateAction<boolean>>;
  shareActionLabel?: string;
  shouldShowDecisionChecklist: boolean;
  sizeBreedInputLabel: string;
  sizeCalculatorBreed: string;
  sizeCalculatorWeight: string;
  sizeGuideActionLabel: string;
  sizeOptionGroup: SizeOptionGroupView;
  sizeWeightInputLabel: string;
  stockAlertActionLabel: string;
  stockLabel: string | number;
  t: (key: string, params?: Record<string, string | number>) => string;
  trustBadges: TrustBadgeView[];
  useRecommendedPathActionLabel: string;
  variants: ProductVariant[];
};

/**
 * Commercial product-detail purchase summary:
 * price/trust signals, mobile buybar, option selection, quantity/mode,
 * readiness checklist, primary purchase actions, and service disclosures.
 */
export const ProductDetailSummary: React.FC<ProductDetailSummaryProps> = ({
  addToCartActionLabel,
  addToCartBlocked,
  availableCoupons = [],
  bundleInfo,
  bundleSavings,
  buyNowBlocked,
  buyNowBlockedReason,
  claimedCouponIds = [],
  claimingCouponId = null,
  compareActionLabel,
  completeSetItems,
  currency: currencyProp,
  decisionChecklist,
  decreaseQuantityLabel,
  deliveryPromise,
  detailProductName,
  displayPrice,
  displayedRating,
  favoriteActionLabel,
  fitConfidenceText,
  formatCountdown,
  formatMoney,
  handleAddRecommendationToCart,
  handleAddToCart,
  handleBuyNow,
  handleClaimCoupon,
  handleCompare,
  handleFavorite,
  handleQuantityChange,
  handleShare,
  handleStockAlert,
  hasCompleteOptions,
  hasUnavailableSelectedVariant,
  homeActionLabel,
  increaseQuantityLabel,
  isAlerted,
  isCompared,
  isLowStock,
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
  navigate,
  optionGroups,
  optionsSectionRef,
  originalReferencePrice,
  priceSavingsAmount,
  priceSavingsPercent,
  product,
  productFreeShippingText,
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
  recommendationAddingId,
  recommendedPathText,
  recommendedPathTitle,
  recommendedPurchaseMode,
  recommendedSize,
  recommendedSizeLabel,
  recommendedSizeValue,
  renderProductDetailAmountText: _renderProductDetailAmountText,
  resetSelectedOptionsActionLabel,
  selectOptionValue,
  selectedOptionTags,
  selectedOptions,
  selectedStock,
  selectedVariant,
  setPurchaseMode,
  setSelectedOptions,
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
}) => {
  const { currency: marketCurrency, market, returnWindowDays } = useMarket();
  const activeCurrency: CurrencyCode = currencyProp || marketCurrency || 'MXN';
  const isMexicoMarket = activeCurrency === 'MXN';
  const postalRule = MARKET_POSTAL_RULES[activeCurrency] || MARKET_POSTAL_RULES.MXN;
  const visibleCoupons = availableCoupons
    .filter((coupon) => {
      const remaining = getCouponRemaining(coupon);
      return remaining !== 0 && isCouponInValidWindow(coupon);
    })
    .slice(0, 3);
  const resolvedShareLabel = shareActionLabel || `${t('pages.productDetail.shareTitle')}: ${productName}`;
  const [deliveryPostalCode, setDeliveryPostalCode] = useState<string>(() => {
    try {
      return loadSavedMarketPostalCode(activeCurrency);
    } catch (error) {
      reportNonBlockingError('ProductDetailSummary.loadSavedDeliveryPostalCode', error);
      return '';
    }
  });
  const [deliveryEstimate, setDeliveryEstimate] = useState<MarketDeliveryEstimate | null>(() => {
    try {
      const saved = loadSavedMarketPostalCode(activeCurrency);
      return saved ? postalRule.estimate(saved) : null;
    } catch (error) {
      reportNonBlockingError('ProductDetailSummary.hydrateDeliveryEstimate', error);
      return null;
    }
  });
  const [deliveryEstimateError, setDeliveryEstimateError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = loadSavedMarketPostalCode(activeCurrency);
      setDeliveryPostalCode(saved);
      setDeliveryEstimate(saved ? (MARKET_POSTAL_RULES[activeCurrency] || MARKET_POSTAL_RULES.MXN).estimate(saved) : null);
      setDeliveryEstimateError(null);
    } catch (error) {
      reportNonBlockingError('ProductDetailSummary.syncMarketDeliveryPostalCode', error);
    }
  }, [activeCurrency]);

  const handleCalculateDeliveryEta = (event?: React.FormEvent) => {
    event?.preventDefault();
    const estimate = postalRule.estimate(deliveryPostalCode);
    if (!estimate) {
      setDeliveryEstimate(null);
      setDeliveryEstimateError(
        isMexicoMarket
          ? t('pages.productDetail.deliveryEtaInvalid')
          : t('pages.productDetail.deliveryEtaMarketInvalid', {
              example: postalRule.example,
              defaultValue: 'Enter a valid postal code (e.g. {example}).',
            }),
      );
      return;
    }
    setDeliveryPostalCode(estimate.postalCode);
    setDeliveryEstimate(estimate);
    setDeliveryEstimateError(null);
    try {
      saveMarketPostalCode(activeCurrency, estimate.postalCode);
    } catch (error) {
      reportNonBlockingError('ProductDetailSummary.saveDeliveryPostalCode', error);
    }
  };

  const handleClearDeliveryEta = () => {
    setDeliveryPostalCode('');
    setDeliveryEstimate(null);
    setDeliveryEstimateError(null);
    try {
      clearSavedMarketPostalCode(activeCurrency);
    } catch (error) {
      reportNonBlockingError('ProductDetailSummary.clearSavedDeliveryPostalCode', error);
    }
  };

  const showDetailedPurchaseSummary = quantity > 1 || Boolean(bundleInfo);
  const showPurchaseReadiness = purchaseReadinessItems.some((item) => !item.ready);
  const {
    tierMultiplier: loyaltyTierMultiplier,
    savedPetProfile = null,
    pets: savedPetProfiles = [],
    setActivePetId,
  } = useContext(ProductLoyaltyContext);
  const namedSavedPets = savedPetProfiles.filter((pet) => Boolean(String(pet?.name || '').trim()));
  const petAutoFit = resolvePetProfileAutoFit({
    petProfile: savedPetProfile,
    sizeOptionGroup,
    language,
  });
  const petSpecs = extractProductPetSpecs(product);
  const activePetName = String(savedPetProfile?.name || '').trim();
  const petFit = activePetName ? assessProductForPet(product, savedPetProfile) : null;
  const supplyEstimate = estimateConsumableSupply(product, savedPetProfile, quantity);
  const hasPetSpecHighlights = Boolean(
    petSpecs.speciesTags.length
    || petSpecs.lifeStages.length
    || petSpecs.protein
    || petSpecs.allergens
    || petSpecs.flavor
    || petSpecs.formula
    || petSpecs.coatType
    || petSpecs.isGrainFree
    || petSpecs.isSensitiveSafe,
  );
  const isSignedIn = Boolean(getLocalStorageItem('token')) || hasStoredValue('token');
  const effectiveLoyaltyMultiplier = isSignedIn
    && Number.isFinite(loyaltyTierMultiplier)
    && loyaltyTierMultiplier > 0
    ? loyaltyTierMultiplier
    : 1;
  const estimatedLoyaltyPoints = Math.floor(
    Math.max(0, Number(purchaseSubtotal || displayPrice || 0)) * effectiveLoyaltyMultiplier,
  );
  const confidenceLineSubtotal = Math.max(0, Number(purchaseSubtotal || displayPrice || 0));
  const globalThreshold = market?.freeShippingThreshold ?? 0;
  const productThreshold = Number(product.freeShippingThreshold);
  const confidenceFreeShippingThreshold = product.freeShipping || globalThreshold === 0 ? 0
    : Number.isFinite(productThreshold) && productThreshold > 0
      ? (globalThreshold < 0 ? productThreshold : Math.min(productThreshold, globalThreshold))
      : globalThreshold;
  const confidenceFreeShippingRemaining = Math.max(0, confidenceFreeShippingThreshold - confidenceLineSubtotal);
  const confidenceDeliveryWindow = deliveryEstimate
    ? `${deliveryEstimate.minDays}–${deliveryEstimate.maxDays}d (${deliveryEstimate.postalCode})`
    : deliveryPromise.windowText;
  const deliveryEtaLabel = isMexicoMarket
    ? t('pages.productDetail.deliveryEtaLabel')
    : t('pages.productDetail.deliveryEtaMarketLabel', { defaultValue: 'Postal / ZIP code' });
  const deliveryEtaPlaceholder = isMexicoMarket
    ? t('pages.productDetail.deliveryEtaPlaceholder')
    : t('pages.productDetail.deliveryEtaMarketPlaceholder', {
        example: postalRule.example,
        defaultValue: 'e.g. {example}',
      });
  const deliveryEtaHelper = isMexicoMarket
    ? t('pages.productDetail.deliveryEtaHelper')
    : t('pages.productDetail.deliveryEtaMarketHelper', {
        example: postalRule.example,
        defaultValue: 'Enter your postal code (e.g. {example}) to preview transit time.',
      });

  return (
  <>
          {/* Product purchase summary */}
          <div className="product-detail__summary">
            <section className="product-summary-card" aria-label={productName}>
              <div className="product-summary-space">
                <div className="product-title-block">
                  <div className="product-title-block__row">
                    <div className="product-title-block__main">
                      <h1 className="product-detail-page__title">{productName}</h1>
                      {product.brand && (
                        <span className="product-detail-page__text product-detail-page__text--secondary product-brand-text">{t('pages.productDetail.brand')}: {product.brand}</span>
                      )}
                    </div>
                    {handleShare ? (
                      <ShopButton
                        className="product-share-btn"
                        icon={<ShopIcon path={SI.send} />}
                        aria-label={resolvedShareLabel}
                        title={resolvedShareLabel}
                        onClick={() => void handleShare()}
                      >
                        {t('pages.productDetail.share')}
                      </ShopButton>
                    ) : null}
                  </div>
                </div>

                <div className="product-price-panel">
                  <div className="product-rating-row">
                    <ShopRate
                      disabled
                      allowHalf
                      value={displayedRating}
                      ariaLabel={`${displayedRating.toFixed(1)} ${t('pages.productDetail.rating')}`}
                    />
                    <span className="product-detail-page__text">{displayedRating.toFixed(1)} {t('pages.productDetail.rating')}</span>
                  </div>
                  <div className="product-price-line">
                    <span className="product-price-line__current commerce-money">{formatMoney(displayPrice)}</span>
                    {originalReferencePrice ? (
                      <span className="product-detail-page__text product-detail-page__text--delete product-price-line__original commerce-money">
                        {formatMoney(originalReferencePrice)}
                      </span>
                    ) : null}
                    {priceSavingsPercent > 0 && (
                      <ShopTag color="gold" className="product-price-line__discount">
                        {t('pages.productDetail.savePercent', { defaultValue: 'Save {percent}%', percent: priceSavingsPercent })}
                      </ShopTag>
                    )}
                  </div>
                  {limitedTimePromoActive ? (
                    <div
                      className="product-mobile-promo"
                      role={limitedTimePromoActive ? 'status' : undefined}
                      aria-live={limitedTimePromoActive ? 'polite' : undefined}
                      aria-atomic={limitedTimePromoActive ? 'true' : undefined}
                    >
                      <span>{limitedTimePromoActive ? t('pages.productDetail.limitedTimeCountdown') : productFreeShippingText}</span>
                      <strong>{limitedTimePromoActive ? formatCountdown(limitedTimeRemaining) : t('pages.productDetail.authentic')}</strong>
                    </div>
                  ) : null}

	                  <div className="product-compact-signals">
	                    <span className={isLowStock ? 'product-detail__stockMeta product-detail__stockMeta--low' : 'product-detail__stockMeta'}>
                      {t('pages.productDetail.stock')}: {stockLabel}
                    </span>
	                    {priceSavingsAmount > 0 && !showDetailedPurchaseSummary ? (
                      <span>{t('pages.productDetail.purchaseSavings')}: <span className="commerce-money">{formatMoney(priceSavingsAmount)}</span></span>
                    ) : null}
	                  </div>
	                </div>

                <ul
                  className="product-confidence-strip"
                  data-testid="product-confidence-strip"
                  aria-label={t('pages.productDetail.service')}
                >
                  <li className="product-confidence-strip__item">
                    <a
                      href="#product-cp-estimator"
                      className="product-confidence-strip__anchor"
                      data-testid="product-confidence-delivery-anchor"
                      onClick={(event) => {
                        const target = document.getElementById('product-cp-estimator');
                        if (target) {
                          event.preventDefault();
                          if (typeof target.scrollIntoView === 'function') {
                            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }
                          const input = target.querySelector<HTMLInputElement>('input');
                          input?.focus();
                        }
                      }}
                    >
                      <ShopIcon path={SI.truck} aria-hidden="true" />
                      <span>
                        {confidenceDeliveryWindow
                          ? t('pages.productDetail.confidenceDelivery', { window: confidenceDeliveryWindow })
                          : productShippingText}
                      </span>
                    </a>
                  </li>
                  {confidenceFreeShippingThreshold >= 0 && <li className={`product-confidence-strip__item${confidenceFreeShippingRemaining <= 0 ? ' product-confidence-strip__item--positive' : ''}`}>
                    <ShopIcon path={SI.checkCircle} aria-hidden="true" />
                    <span>
                      {confidenceFreeShippingRemaining <= 0
                        ? t('pages.productDetail.confidenceFreeShippingUnlocked')
                        : t('pages.productDetail.confidenceFreeShippingAway', {
                            amount: formatMoney(confidenceFreeShippingRemaining),
                          })}
                    </span>
                  </li>}
                  <li className="product-confidence-strip__item">
                    <ShopIcon path={SI.safety} aria-hidden="true" />
                    <span>{returnWindowDays
                      ? t('nav.easyReturns', { days: returnWindowDays })
                      : t('pages.productDetail.confidenceReturns')}</span>
                  </li>
                  {estimatedLoyaltyPoints > 0 ? (
                    <li className="product-confidence-strip__item product-confidence-strip__item--points">
                      <ShopIcon path={SI.star} aria-hidden="true" />
                      <span>{t('pages.productDetail.confidencePoints', { points: estimatedLoyaltyPoints.toLocaleString() })}</span>
                    </li>
                  ) : null}
                </ul>

                {hasPetSpecHighlights ? (
                  <div className="pet-spec-callout" data-testid="pdp-pet-spec-callout">
                    <div className="pet-spec-callout__title">
                      <span>{t('petDomain.specCalloutTitle')}</span>
                      <div className="pet-fit-reasons">
                        {petSpecs.isGrainFree ? <ShopTag color="green">{t('petDomain.grainFreeTag')}</ShopTag> : null}
                        {petSpecs.isSensitiveSafe ? <ShopTag color="cyan">{t('petDomain.sensitiveSafeTag')}</ShopTag> : null}
                      </div>
                    </div>
                    <div className="pet-spec-callout__grid">
                      {petSpecs.speciesTags.length > 0 ? (
                        <div className="pet-spec-callout__item">
                          <span className="pet-spec-callout__label">{formatProductSpecLabel('species', t)}</span>
                          <span className="pet-spec-callout__value">
                            {petSpecs.speciesTags.map((code) => t(`petDomain.species.${code}`)).join(' / ')}
                          </span>
                        </div>
                      ) : null}
                      {petSpecs.lifeStages.length > 0 ? (
                        <div className="pet-spec-callout__item">
                          <span className="pet-spec-callout__label">{formatProductSpecLabel('life stage', t)}</span>
                          <span className="pet-spec-callout__value">
                            {petSpecs.lifeStages.map((stage) => t(`petDomain.lifeStages.${stage}`)).join(' / ')}
                          </span>
                        </div>
                      ) : null}
                      {petSpecs.protein ? (
                        <div className="pet-spec-callout__item">
                          <span className="pet-spec-callout__label">{formatProductSpecLabel('protein', t)}</span>
                          <span className="pet-spec-callout__value">{petSpecs.protein}</span>
                        </div>
                      ) : null}
                      {petSpecs.allergens ? (
                        <div className="pet-spec-callout__item">
                          <span className="pet-spec-callout__label">{formatProductSpecLabel('allergens', t)}</span>
                          <span className="pet-spec-callout__value">{petSpecs.allergens}</span>
                        </div>
                      ) : null}
                      {petSpecs.flavor ? (
                        <div className="pet-spec-callout__item">
                          <span className="pet-spec-callout__label">{formatProductSpecLabel('flavor', t)}</span>
                          <span className="pet-spec-callout__value">{petSpecs.flavor}</span>
                        </div>
                      ) : null}
                      {petSpecs.formula ? (
                        <div className="pet-spec-callout__item">
                          <span className="pet-spec-callout__label">{formatProductSpecLabel('formula', t)}</span>
                          <span className="pet-spec-callout__value">{petSpecs.formula}</span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {(petFit && petFit.status !== 'neutral') || (!sizeOptionGroup && namedSavedPets.length >= 2 && setActivePetId) ? (
                  <div className="product-pet-autofit" data-testid="pdp-pet-fit-summary">
                    {!sizeOptionGroup && namedSavedPets.length >= 2 && setActivePetId ? (
                      <div
                        className="product-pet-switcher"
                        role="group"
                        aria-label={t('pages.productDetail.petSwitcherLabel')}
                      >
                        <span className="product-pet-switcher__label">{t('pages.productDetail.petSwitcherLabel')}</span>
                        <div className="product-pet-switcher__pills">
                          {namedSavedPets.map((pet) => {
                            const selected = savedPetProfile?.id === pet.id;
                            return (
                              <button
                                key={pet.id}
                                type="button"
                                className={`product-pet-switcher__pill${selected ? ' product-pet-switcher__pill--active' : ''}`}
                                aria-pressed={selected}
                                onClick={() => setActivePetId(pet.id)}
                              >
                                {pet.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                    {petFit && petFit.status !== 'neutral' ? (
                      <div className="pet-fit-reasons">
                        <span className={`pet-fit-pill pet-fit-pill--${petFit.status}`}>
                          <ShopIcon path={petFit.fits ? SI.checkCircle : SI.alert} aria-hidden="true" />
                          {petFit.status === 'great'
                            ? t('petDomain.fitGreat', { pet: activePetName })
                            : petFit.fits
                              ? t('petDomain.fitGood', { pet: activePetName })
                              : t('petDomain.fitCaution', { pet: activePetName })}
                        </span>
                        {petFit.cautions.map((code) => (
                          <span key={`caution-${code}`} className="pet-fit-reasonChip pet-fit-reasonChip--caution">
                            {t(`petDomain.reasons.${code}`)}
                          </span>
                        ))}
                        {petFit.reasons.map((code) => (
                          <span key={`reason-${code}`} className="pet-fit-reasonChip">
                            {t(`petDomain.reasons.${code}`)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {supplyEstimate ? (
                  <div className="pet-supply-hint" data-testid="pdp-pet-supply-hint">
                    <span>
                      {supplyEstimate.kind === 'filter'
                        ? t('petDomain.supplyFilter', {
                            days: supplyEstimate.daysPerUnit,
                            total: supplyEstimate.totalDays,
                            qty: quantity,
                          })
                        : supplyEstimate.dailyGrams !== undefined
                          ? t('petDomain.supplyFood', {
                              daily: supplyEstimate.dailyGrams,
                              days: supplyEstimate.daysPerUnit,
                            })
                          : t('petDomain.supplyGeneral', {
                              days: supplyEstimate.daysPerUnit,
                              weeks: supplyEstimate.recommendedIntervalWeeks,
                            })}
                    </span>
                    {supplyEstimate.recommendedQtyForTwoMonths > quantity ? (
                      <span className="pet-supply-hint__meta">
                        {t('petDomain.supplyTwoMonthTip', { qty: supplyEstimate.recommendedQtyForTwoMonths })}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <ProductDetailMobileBuyBar
                  buyNowBlocked={buyNowBlocked}
                  buyNowBlockedReason={buyNowBlockedReason}
                  compareActionLabel={compareActionLabel}
                  favoriteActionLabel={favoriteActionLabel}
                  handleAddToCart={handleAddToCart}
                  handleBuyNow={handleBuyNow}
                  handleCompare={handleCompare}
                  handleFavorite={handleFavorite}
                  handleStockAlert={handleStockAlert}
                  homeActionLabel={homeActionLabel}
                  isAlerted={isAlerted}
                  isCompared={isCompared}
                  isOutOfStock={isOutOfStock}
                  isWishlisted={isWishlisted}
                  mobileAddToCartBlocked={mobileAddToCartBlocked}
                  mobileBuybarPrice={mobileBuybarPrice}
                  mobileBuybarStatus={mobileBuybarStatus}
                  mobileCartBlockedReason={mobileCartBlockedReason}
                  navigate={navigate}
                  purchaseSelectionBlocked={purchaseSelectionBlocked}
                  purchaseSubmitting={purchaseSubmitting}
                  stockAlertActionLabel={stockAlertActionLabel}
                  t={t}
                />

                <div
                  ref={optionsSectionRef}
                  className={purchaseSelectionBlocked ? 'product-options-anchor product-options-anchor--attention' : 'product-options-anchor'}
                >
                  {optionGroups.map((group) => {
                    const optionGroupLabel = `${getLocalizedOptionLabel(group.name, language)}: ${productName}`;
                    return (
                      <div key={group.name} role="group" aria-label={optionGroupLabel} title={optionGroupLabel}>
                        <div className="product-option-header">
                          <span className="product-detail-page__text product-detail-page__text--strong">{getLocalizedOptionLabel(group.name, language)}</span>
                          {isSizeOptionName(group.name) ? (
                            <div className="product-option-header__actions">
                              {petAutoFit?.recommendedSizeValue
                                && group.values.includes(petAutoFit.recommendedSizeValue)
                                && getOptionValueStockState(variants, selectedOptions, group.name, petAutoFit.recommendedSizeValue) !== 'unavailable' ? (
                                <button
                                  type="button"
                                  className={`product-pet-size-chip${selectedOptions[group.name] === petAutoFit.recommendedSizeValue ? ' product-pet-size-chip--applied' : ''}`}
                                  data-pet-size-chip="true"
                                  aria-pressed={selectedOptions[group.name] === petAutoFit.recommendedSizeValue}
                                  onClick={() => {
                                    selectOptionValue(group.name, petAutoFit.recommendedSizeValue as string);
                                    announceAccessibleMessage(
                                      t('pages.productDetail.petSizeApplied', {
                                        size: petAutoFit.recommendedSizeLabel,
                                        pet: petAutoFit.petName,
                                      }),
                                      'success',
                                    );
                                  }}
                                >
                                  <ShopIcon path={SI.checkCircle} aria-hidden="true" />
                                  <span>
                                    {t('pages.productDetail.applyPetSizeChip', {
                                      size: petAutoFit.recommendedSizeLabel,
                                      pet: petAutoFit.petName,
                                    })}
                                  </span>
                                </button>
                              ) : null}
                              <ShopButton
                                size="small"
                                type="link"
                                aria-label={sizeGuideActionLabel}
                                title={sizeGuideActionLabel}
                                onClick={() => setSizeGuideOpen(true)}
                              >
                                {t('pages.productDetail.sizeGuide')}
                              </ShopButton>
                            </div>
                          ) : null}
                        </div>
                        {(() => {
                          const optionEntries = group.values.map((value) => {
                            const stockState = getOptionValueStockState(variants, selectedOptions, group.name, value);
                            return {
                              value,
                              stockState,
                              disabled: stockState === 'unavailable',
                              optionOutOfStock: stockState === 'out-of-stock',
                              selected: selectedOptions[group.name] === value,
                            };
                          });
                          const selectedEnabledIndex = optionEntries.findIndex((entry) => entry.selected && !entry.disabled);
                          const firstEnabledIndex = optionEntries.findIndex((entry) => !entry.disabled);
                          const activeTabIndex = selectedEnabledIndex >= 0 ? selectedEnabledIndex : firstEnabledIndex;
                          const enabledIndices = optionEntries
                            .map((entry, idx) => (entry.disabled ? -1 : idx))
                            .filter((idx) => idx >= 0);

                          return (
                            <div
                              className="product-option-radio"
                              role="radiogroup"
                              aria-label={optionGroupLabel}
                            >
                              {optionEntries.map((entry, entryIndex) => {
                                const { value, stockState, disabled, optionOutOfStock, selected } = entry;
                                const optionLabel = getLocalizedOptionLabel(value, language);
                                const optionAriaLabel = disabled
                                  ? `${optionLabel} (${t('pages.cart.unavailable')})`
                                  : optionOutOfStock
                                    ? `${optionLabel} (${t('pages.productDetail.soldOut')})`
                                    : optionLabel;
                                return (
                                  <button
                                    key={value}
                                    type="button"
                                    role="radio"
                                    tabIndex={entryIndex === activeTabIndex ? 0 : -1}
                                    data-option-stock-state={stockState}
                                    className={`product-option-radio__option${selected ? ' product-option-radio__option--selected' : ''}${disabled ? ' product-option-radio__option--disabled' : ''}${optionOutOfStock ? ' product-option-radio__option--out-of-stock' : ''}`}
                                    aria-checked={selected}
                                    aria-label={optionAriaLabel}
                                    title={optionAriaLabel}
                                    disabled={disabled}
                                    onClick={() => {
                                      if (!disabled) selectOptionValue(group.name, value);
                                    }}
                                    onKeyDown={(event) => {
                                      if (enabledIndices.length === 0) return;
                                      const currentPos = enabledIndices.indexOf(entryIndex);
                                      let nextPos = -1;
                                      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                                        nextPos = currentPos >= 0 ? (currentPos + 1) % enabledIndices.length : 0;
                                      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                                        nextPos = currentPos >= 0
                                          ? (currentPos - 1 + enabledIndices.length) % enabledIndices.length
                                          : enabledIndices.length - 1;
                                      } else if (event.key === 'Home') {
                                        nextPos = 0;
                                      } else if (event.key === 'End') {
                                        nextPos = enabledIndices.length - 1;
                                      } else {
                                        return;
                                      }
                                      event.preventDefault();
                                      const targetIndex = enabledIndices[nextPos];
                                      const targetEntry = optionEntries[targetIndex];
                                      if (!targetEntry) return;
                                      selectOptionValue(group.name, targetEntry.value);
                                      const groupEl = event.currentTarget.closest('[role="radiogroup"]');
                                      const radioButtons = groupEl
                                        ? Array.from(groupEl.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
                                        : [];
                                      radioButtons[targetIndex]?.focus();
                                    }}
                                  >
                                    {selected ? <ShopIcon path={SI.checkCircle} className="product-option-radio__check" /> : null}
                                    <span className={optionOutOfStock ? 'product-option-radio__label--soldOut' : undefined}>{optionLabel}</span>
                                    {optionOutOfStock ? (
                                      <span className="product-option-radio__stockTag">{t('pages.productDetail.soldOut')}</span>
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>

                {optionGroups.length > 0 && (
                  <div className={`product-selected-summary${hasUnavailableSelectedVariant ? ' product-selected-summary--warning' : ''}`}>
                    <div className="product-selected-summary__header">
                      <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.productDetail.selectedOptionsTitle')}</span>
                      <div className="product-detail__chipRow">
                        {hasUnavailableSelectedVariant || !hasCompleteOptions ? (
                          <span className={`product-detail-page__text ${hasUnavailableSelectedVariant ? 'product-detail-page__text--danger' : 'product-detail-page__text--secondary'}`}>
                            {hasUnavailableSelectedVariant
                              ? t('pages.productDetail.selectedVariantUnavailable')
                              : t('pages.productDetail.selectedOptionsEmpty')}
                          </span>
                        ) : null}
                        {selectedOptionTags.length > 0 ? (
                          <ShopButton
                            size="small"
                            type="link"
                            aria-label={resetSelectedOptionsActionLabel}
                            title={resetSelectedOptionsActionLabel}
                            onClick={() => setSelectedOptions({})}
                          >
                            {t('pages.productList.resetFilters')}
                          </ShopButton>
                        ) : null}
                      </div>
                    </div>
                    <div className="product-detail__chipRow">
                      {selectedOptionTags.length > 0 ? selectedOptionTags.map((item) => (
                        <ShopTag key={item.name}>{item.label}: {item.valueLabel}</ShopTag>
                      )) : (
                        <ShopTag>{t('pages.productDetail.selectedOptionsEmpty')}</ShopTag>
                      )}
                      {selectedVariant?.sku ? <ShopTag>{t('pages.productDetail.selectedVariantSku', { sku: selectedVariant.sku })}</ShopTag> : null}
                    </div>
                  </div>
                )}

                {sizeOptionGroup ? (
                  <>
                    {petAutoFit || namedSavedPets.length >= 2 ? (
                      <div className="product-pet-autofit" data-pet-auto-fit="true">
                        {namedSavedPets.length >= 2 && setActivePetId ? (
                          <div
                            className="product-pet-switcher"
                            role="group"
                            aria-label={t('pages.productDetail.petSwitcherLabel')}
                            data-pet-switcher="true"
                          >
                            <span className="product-pet-switcher__label">
                              {t('pages.productDetail.petSwitcherLabel')}
                            </span>
                            <div className="product-pet-switcher__pills">
                              {namedSavedPets.map((pet) => {
                                const selected = savedPetProfile?.id === pet.id;
                                return (
                                  <button
                                    key={pet.id}
                                    type="button"
                                    className={`product-pet-switcher__pill${selected ? ' product-pet-switcher__pill--active' : ''}`}
                                    aria-pressed={selected}
                                    data-pet-switcher-id={pet.id}
                                    onClick={() => setActivePetId(pet.id)}
                                  >
                                    {pet.name}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                        {petAutoFit ? (
                          <ShopAlert
                            type={petAutoFit.recommendedSizeValue ? 'success' : 'info'}
                            showIcon
                            message={t('pages.productDetail.petAutoFitTitle', { pet: petAutoFit.petName })}
                            description={petAutoFit.weightText
                              ? t('pages.productDetail.petAutoFitHint', {
                                  pet: petAutoFit.petName,
                                  weight: petAutoFit.weightText,
                                  size: petAutoFit.recommendedSizeLabel,
                                })
                              : t('pages.productDetail.sizeCalculatorResult', { size: petAutoFit.recommendedSizeLabel })}
                            action={petAutoFit.recommendedSizeValue ? (
                              <ShopButton
                                size="small"
                                type="primary"
                                data-pet-auto-fit-apply="true"
                                aria-label={`${t('pages.productDetail.petAutoFitApplySize', { size: petAutoFit.recommendedSizeLabel })}: ${productName}`}
                                title={`${t('pages.productDetail.petAutoFitApplySize', { size: petAutoFit.recommendedSizeLabel })}: ${productName}`}
                                onClick={() => selectOptionValue(sizeOptionGroup.name, petAutoFit.recommendedSizeValue as string)}
                              >
                                {t('pages.productDetail.petAutoFitApplySize', { size: petAutoFit.recommendedSizeLabel })}
                              </ShopButton>
                            ) : undefined}
                          />
                        ) : null}
                      </div>
                    ) : null}
                    <details className="product-detail-disclosure">
                    <summary>
                      <span>{t('pages.productDetail.sizeCalculatorTitle')}</span>
                      <span className="product-detail-page__text product-detail-page__text--secondary">{fitConfidenceText}</span>
                    </summary>
                    <div className="product-size-calculator">
                    <div className="product-size-calculator__header">
                      <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.productDetail.sizeCalculatorTitle')}</span>
                      <ShopButton
                        size="small"
                        type="link"
                        aria-label={sizeGuideActionLabel}
                        title={sizeGuideActionLabel}
                        onClick={() => setSizeGuideOpen(true)}
                      >
                        {t('pages.productDetail.sizeGuide')}
                      </ShopButton>
                    </div>
                    <div className="product-size-calculator__inputs">
                      <ShopInput
                        value={sizeCalculatorBreed}
                        onChange={(event) => setSizeCalculatorBreed(event.target.value)}
                        placeholder={t('pages.productDetail.sizeCalculatorBreed')}
                        aria-label={sizeBreedInputLabel}
                        title={sizeBreedInputLabel}
                      />
                      <ShopInput
                        value={sizeCalculatorWeight}
                        type="number"
                        min={0}
                        max={PRODUCT_SIZE_CALCULATOR_MAX_WEIGHT_KG}
                        onChange={(event) => setSizeCalculatorWeight(normalizeSizeCalculatorWeight(event.target.value))}
                        placeholder={t('pages.productDetail.sizeCalculatorWeight')}
                        aria-label={sizeWeightInputLabel}
                        title={sizeWeightInputLabel}
                      />
                    </div>
                    {recommendedSize ? (
                      <ShopAlert
                        type={recommendedSizeValue ? 'success' : 'info'}
                        showIcon
                        message={t('pages.productDetail.sizeCalculatorResult', { size: recommendedSizeLabel })}
                        description={recommendedSizeValue
                          ? t('pages.productDetail.sizeCalculatorMatch')
                          : t('pages.productDetail.sizeCalculatorNoMatch')}
                        action={recommendedSizeValue ? (
                          <ShopButton
                            size="small"
                            type="primary"
                            aria-label={`${t('pages.productDetail.sizeCalculatorApply')}: ${recommendedSizeLabel}, ${productName}`}
                            title={`${t('pages.productDetail.sizeCalculatorApply')}: ${recommendedSizeLabel}, ${productName}`}
                            onClick={() => selectOptionValue(sizeOptionGroup.name, recommendedSizeValue)}
                          >
                            {t('pages.productDetail.sizeCalculatorApply')}
                          </ShopButton>
                        ) : undefined}
                      />
                    ) : (
                      <span className="product-detail-page__text product-detail-page__text--secondary">{t('pages.productDetail.sizeCalculatorHint')}</span>
                    )}
                    </div>
                  </details>
                  </>
                ) : null}

                {bundleInfo ? (
                <div className="product-value-callout">
                  <span className="product-value-callout__icon"><ShopIcon path={SI.thunder} /></span>
                  <div className="product-value-callout__copy">
                    <span className="product-detail-page__text product-detail-page__text--strong">{recommendedPathTitle}</span>
                    <span className="product-detail-page__text product-detail-page__text--secondary">{recommendedPathText}</span>
                  </div>
                  {purchaseMode !== recommendedPurchaseMode ? (
                    <ShopButton
                      size="small"
                      type="primary"
                      aria-label={useRecommendedPathActionLabel}
                      title={useRecommendedPathActionLabel}
                      onClick={() => setPurchaseMode(recommendedPurchaseMode)}
                    >
                      {t('pages.productDetail.useRecommendedPath')}
                    </ShopButton>
                  ) : (
                    <ShopTag color="green">{t('pages.productDetail.decisionReady')}</ShopTag>
                  )}
                </div>
                ) : null}

                {bundleInfo ? (
                  <div className="product-purchase-mode">
                    <ShopSegmented
                      block
                      value={purchaseMode}
                      onChange={(value) => setPurchaseMode(value as 'once' | 'bundle')}
                      ariaLabel={purchaseModeActionLabel}
                      title={purchaseModeActionLabel}
                      options={[
                        { label: t('pages.productDetail.oneTimePurchase'), value: 'once' },
                        { label: t('bundle.bundleDeal'), value: 'bundle' },
                      ]}
                    />
                    {purchaseMode === 'bundle' ? (
                      <div className="product-purchase-mode__details">
                        <div className="product-purchase-mode__summary">
                          <span className="product-detail-page__text product-detail-page__text--strong">{t('bundle.includes')}</span>
                          <div className="product-detail__chipRow">
                            {bundleInfo.items.map((item) => (
                              <ShopTag key={item.name} className="commerce-atomic">{item.name} <span className="commerce-quantity">x{item.quantity || 1}</span></ShopTag>
                            ))}
                          </div>
                          <span className="product-detail-page__text product-detail-page__text--secondary">
                            {bundleSavings > 0
                              ? t('bundle.saveWithBundle', { amount: formatMoney(bundleSavings) })
                              : t('bundle.bundleHint')}
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="product-quantity-block">
                  <span className="product-detail-page__text product-detail-page__text--strong product-quantity-label">{t('pages.productDetail.quantity')}</span>
                  {(() => {
                    const max = getCartQuantityLimit(selectedStock);
                    const atStockLimit = selectedStock !== 0 && quantity >= max;
                    const maxStockHint = atStockLimit ? t('pages.cart.maxStockReached', { max }) : '';
                    const increaseButtonLabel = maxStockHint ? `${increaseQuantityLabel} (${maxStockHint})` : increaseQuantityLabel;
                    return (
                      <>
                        <div className="product-quantity-row" role="group" aria-label={t('pages.productDetail.quantity')}>
                          <ShopButton
                            icon={<ShopIcon path={SI.minus} />}
                            aria-label={decreaseQuantityLabel}
                            title={decreaseQuantityLabel}
                            onClick={() => handleQuantityChange(quantity - 1)}
                            disabled={quantity <= 1}
                          />
                          <span className="product-quantity__value" role="status" aria-live="polite" aria-label={quantityValueLabel}>
                            {quantity}
                          </span>
                          <ShopButton
                            icon={<ShopIcon path={SI.plus} />}
                            aria-label={increaseButtonLabel}
                            title={increaseButtonLabel}
                            onClick={() => handleQuantityChange(quantity + 1)}
                            disabled={selectedStock === 0 || atStockLimit}
                          />
                        </div>
                        {atStockLimit ? (
                          <span className="product-quantity__stockCapHint" role="status" aria-live="polite">
                            {maxStockHint}
                          </span>
                        ) : null}
                      </>
                    );
                  })()}
                </div>

                {isLowStock ? (
                  <ShopAlert
                    className="product-detail__lowStockAlert"
                    type="warning"
                    showIcon
                    message={lowStockUrgencyLabel}
                    description={t('pages.productDetail.lowStockUrgencyText', { count: lowStockCount ?? 0 })}
                  />
                ) : null}
                {isOutOfStock && (
                  <div className="product-detail__chipRow">
                    <ShopTag color="red" className="product-detail__soldOutTag">{t('pages.productDetail.soldOut')}</ShopTag>
                  </div>
                )}
                <div className="product-actions" ref={purchaseActionsRef}>
                  <ShopButton
                    type="primary"
                    size="large"
                    icon={<ShopIcon path={SI.cart} />}
                    className={isOutOfStock ? 'product-detail__soldoutButton' : undefined}
                    aria-label={isOutOfStock ? `${t('pages.productDetail.soldOut')}: ${productName}` : addToCartActionLabel}
                    title={isOutOfStock ? `${t('pages.productDetail.soldOut')}: ${productName}` : addToCartActionLabel}
                    onClick={handleAddToCart}
                    loading={purchaseSubmitting === 'cart'}
                    disabled={addToCartBlocked}
                  >
                    {isOutOfStock ? t('pages.productDetail.soldOut') : t('pages.productDetail.addCart')}
                  </ShopButton>
                  <ShopButton
                    type="primary"
                    size="large"
                    icon={<ShopIcon path={SI.thunder} />}
                    className={isOutOfStock ? 'product-detail__soldoutButton' : undefined}
                    aria-label={buyNowBlockedReason}
                    title={buyNowBlockedReason}
                    onClick={handleBuyNow}
                    loading={purchaseSubmitting === 'buy'}
                    disabled={buyNowBlocked}
                    ghost
                  >
                    {t('pages.productDetail.buyNow')}
                  </ShopButton>
                  {isOutOfStock ? (
                    <ShopButton size="large" icon={<ShopIcon path={SI.bell} />} aria-label={stockAlertActionLabel} title={stockAlertActionLabel} onClick={handleStockAlert}>
                      {isAlerted ? t('pages.stockAlerts.remove') : t('pages.stockAlerts.notifyMe')}
                    </ShopButton>
                  ) : null}
                  <ShopButton size="large" icon={isWishlisted ? <ShopIcon path={SI.heartFill} className="product-detail__wishlistIcon product-detail__wishlistIcon--active" /> : <ShopIcon path={SI.heart} className="product-detail__wishlistIcon" />} aria-label={favoriteActionLabel} title={favoriteActionLabel} onClick={handleFavorite}>
                    {isWishlisted ? t('pages.productDetail.favorited') : t('pages.productDetail.favorite')}
                  </ShopButton>
                  <ShopButton size="large" icon={<ShopIcon path={SI.barChart} />} aria-label={compareActionLabel} title={compareActionLabel} onClick={handleCompare}>
                    {isCompared ? t('pages.productList.viewCompare') : t('pages.productList.compare')}
                  </ShopButton>
                </div>

                {estimatedLoyaltyPoints > 0 ? (
                  <button
                    type="button"
                    className={`product-loyalty-earn${isSignedIn ? '' : ' product-loyalty-earn--guest'}`}
                    data-testid="product-loyalty-earn"
                    data-loyalty-points={estimatedLoyaltyPoints}
                    data-loyalty-multiplier={effectiveLoyaltyMultiplier}
                    onClick={() => navigate(isSignedIn ? '/profile?tab=rewards' : buildLoginUrlFromWindow())}
                  >
                    <span className="product-loyalty-earn__icon" aria-hidden="true">
                      <ShopIcon path={SI.star} />
                    </span>
                    <span className="product-loyalty-earn__text">
                      {isSignedIn
                        ? t('pages.productDetail.loyaltyEarnEstimate', { points: estimatedLoyaltyPoints.toLocaleString() })
                        : t('pages.productDetail.loyaltyEarnSignInHint', { points: estimatedLoyaltyPoints.toLocaleString() })}
                    </span>
                  </button>
                ) : null}

                <div id="product-cp-estimator" className="product-cp-estimator" data-testid="product-cp-estimator" data-market-currency={activeCurrency}>
                  <div className="product-cp-estimator__header">
                    <ShopIcon path={SI.environment} />
                    <span>{t('pages.productDetail.deliveryEtaTitle')}</span>
                  </div>
                  <form className="product-cp-estimator__form" onSubmit={handleCalculateDeliveryEta}>
                    <ShopInput
                      className="product-cp-estimator__input"
                      value={deliveryPostalCode}
                      inputMode={postalRule.inputMode}
                      maxLength={postalRule.maxLength}
                      placeholder={deliveryEtaPlaceholder}
                      aria-label={deliveryEtaLabel}
                      title={deliveryEtaLabel}
                      onChange={(event) => {
                        setDeliveryPostalCode(postalRule.sanitize(event.target.value));
                        if (deliveryEstimateError) setDeliveryEstimateError(null);
                      }}
                    />
                    <ShopButton
                      type="primary"
                      htmlType="submit"
                      size="small"
                      className="product-cp-estimator__button"
                    >
                      {t('pages.productDetail.deliveryEtaButton')}
                    </ShopButton>
                    {deliveryEstimate ? (
                      <ShopButton
                        type="link"
                        size="small"
                        onClick={handleClearDeliveryEta}
                      >
                        {t('pages.productDetail.deliveryEtaClear')}
                      </ShopButton>
                    ) : null}
                  </form>
                  {deliveryEstimateError ? (
                    <span className="product-cp-estimator__error" role="alert">
                      {deliveryEstimateError}
                    </span>
                  ) : deliveryEstimate ? (
                    <div className="product-cp-estimator__result" role="status" aria-live="polite" data-testid="product-cp-estimator-result">
                      <span className="product-cp-estimator__zone">
                        {isMexicoMarket
                          ? t('pages.productDetail.deliveryEtaResult', {
                              postalCode: deliveryEstimate.postalCode,
                              zone: t(deliveryEstimate.zoneLabelKey),
                              min: deliveryEstimate.minDays,
                              max: deliveryEstimate.maxDays,
                            })
                          : t('pages.productDetail.deliveryEtaMarketResult', {
                              postalCode: deliveryEstimate.postalCode,
                              zone: t(deliveryEstimate.zoneLabelKey, {
                                defaultValue: deliveryEstimate.zoneDefaultLabel || 'Standard Shipping',
                              }),
                              min: deliveryEstimate.minDays,
                              max: deliveryEstimate.maxDays,
                              defaultValue: 'Estimated delivery to {postalCode} ({zone}): {min}–{max} business days',
                            })}
                      </span>
                    </div>
                  ) : (
                    <span className="product-detail-page__text product-detail-page__text--secondary">
                      {deliveryEtaHelper}
                    </span>
                  )}
                </div>

                {visibleCoupons.length > 0 ? (
                  <div className="product-coupons-strip" aria-label={t('pages.productDetail.couponsStripTitle')}>
                    <div className="product-coupons-strip__header">
                      <span className="product-coupons-strip__title">
                        <ShopIcon path={SI.gift} />
                        <span>{t('pages.productDetail.couponsStripTitle')}</span>
                      </span>
                      <ShopButton
                        size="small"
                        type="link"
                        onClick={() => navigate('/coupons')}
                      >
                        {t('pages.productDetail.viewAllCoupons')}
                      </ShopButton>
                    </div>
                    <div className="product-coupons-strip__list" role="list">
                      {visibleCoupons.map((coupon) => {
                        const isClaimed = claimedCouponIds.includes(coupon.id);
                        const isClaiming = claimingCouponId === coupon.id;
                        const discountLabel = coupon.couponType === 'FULL_REDUCTION'
                          ? `-${formatMoney(coupon.reductionAmount)}`
                          : `${Math.max(1, 100 - getCouponPayablePercent(coupon))}% OFF`;
                        const minSpendLabel = coupon.thresholdAmount && coupon.thresholdAmount > 0
                          ? t('pages.productDetail.couponMinSpend', { amount: formatMoney(coupon.thresholdAmount) })
                          : coupon.name;
                        const claimBtnLabel = isClaimed
                          ? t('pages.productDetail.couponClaimed')
                          : isClaiming
                            ? t('pages.productDetail.claimingCoupon')
                            : t('pages.productDetail.claimCoupon');
                        return (
                          <div
                            key={coupon.id}
                            role="listitem"
                            className={`product-coupons-strip__item${isClaimed ? ' product-coupons-strip__item--claimed' : ''}`}
                          >
                            <div className="product-coupons-strip__info">
                              <span className="product-coupons-strip__badge">{discountLabel}</span>
                              <span className="product-coupons-strip__meta">{minSpendLabel}</span>
                              {coupon.code ? (
                                <span className="product-coupons-strip__code">{coupon.code}</span>
                              ) : null}
                            </div>
                            <ShopButton
                              size="small"
                              type={isClaimed ? 'default' : 'primary'}
                              className="product-coupons-strip__action"
                              disabled={isClaimed || (claimingCouponId !== null && !isClaiming)}
                              loading={isClaiming}
                              aria-label={`${claimBtnLabel}: ${coupon.name}`}
                              title={`${claimBtnLabel}: ${coupon.name}`}
                              onClick={() => handleClaimCoupon && void handleClaimCoupon(coupon)}
                            >
                              {claimBtnLabel}
                            </ShopButton>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {showDetailedPurchaseSummary ? (
                <div className="product-purchase-summary">
                  {bundleInfo ? (
                    <div className="product-purchase-summary__line">
                      <span className="product-detail-page__text product-detail-page__text--secondary">{t('pages.productDetail.purchaseMode')}</span>
                      <span className="product-detail-page__text product-detail-page__text--strong">{purchaseModeLabel}</span>
                    </div>
                  ) : null}
                  <div className="product-purchase-summary__line">
                    <span className="product-detail-page__text product-detail-page__text--secondary">{t('pages.productDetail.unitPrice')}</span>
                      <span className="product-detail-page__text commerce-money">{formatMoney(displayPrice)}</span>
                  </div>
                  <div className="product-purchase-summary__line">
                    <span className="product-detail-page__text product-detail-page__text--secondary">{t('pages.productDetail.purchaseQuantity')}</span>
                      <span className="product-detail-page__text commerce-quantity">{quantity}</span>
                  </div>
                  {purchaseSavings > 0 ? (
                    <div className="product-purchase-summary__line product-purchase-summary__line--saving">
                      <span className="product-detail-page__text">{t('pages.productDetail.purchaseSavings')}</span>
                      <span className="product-detail-page__text product-detail-page__text--strong commerce-money">{formatMoney(purchaseSavings)}</span>
                    </div>
                  ) : null}
                  <div className="product-purchase-summary__total">
                    <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.productDetail.purchaseSubtotal')}</span>
                    <span className="product-detail-page__text product-detail-page__text--strong commerce-money">{formatMoney(purchaseSubtotal)}</span>
                  </div>
                </div>
                ) : null}

	                {showPurchaseReadiness ? (
	                <div className="product-purchase-readiness" role="list" aria-label={t('pages.productDetail.decisionTitle')}>
	                  {purchaseReadinessItems.map((item) => (
                    <div
                      key={item.key}
                      role="listitem"
                      className={`product-purchase-readiness__item${item.ready ? ' product-purchase-readiness__item--ready' : ' product-purchase-readiness__item--pending'}`}
                    >
                      <span className="product-purchase-readiness__icon">{item.icon}</span>
                      <span className="product-purchase-readiness__copy">
                        <span className="product-detail-page__text product-detail-page__text--strong">{item.title}</span>
                        <span className="product-detail-page__text product-detail-page__text--secondary">{item.text}</span>
                      </span>
                    </div>
                  ))}
                </div>
                ) : null}

                <ProductDetailCompleteSet
                  completeSetItems={completeSetItems}
                  detailProductName={detailProductName}
                  formatMoney={formatMoney}
                  handleAddRecommendationToCart={handleAddRecommendationToCart}
                  navigate={navigate}
                  recommendationAddingId={recommendationAddingId}
                  t={t}
                />

                {shouldShowDecisionChecklist ? (
                  <details className="product-detail-disclosure">
                    <summary>
                      <span>{t('pages.productDetail.decisionTitle')}</span>
                      <ShopTag color="orange">{t('pages.productDetail.decisionNeedsReview')}</ShopTag>
                    </summary>
                    <div className="product-conversion-nudges">
                      <div className="product-conversion-nudge">
                        <span className="product-conversion-nudge__icon"><ShopIcon path={SI.safety} /></span>
                        <span>
                          <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.productDetail.fitConfidenceTitle')}</span>
                          <span className="product-detail-page__text product-detail-page__text--secondary">{fitConfidenceText}</span>
                        </span>
                      </div>
                    </div>
                    <div className="product-decision-card">
                      <div className="product-decision-card__grid">
                        {decisionChecklist.map((item) => (
                          <div className={`product-decision-item${item.ready ? ' product-decision-item--ready' : ' product-decision-item--pending'}`} key={item.key}>
                            <span className="product-decision-item__icon">{item.icon}</span>
                            <span>
                              <span className="product-detail-page__text product-detail-page__text--strong">{item.title}</span>
                              <span className="product-detail-page__text product-detail-page__text--secondary">{item.text}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </details>
                ) : null}

                <details className="product-detail-disclosure product-detail-disclosure--service">
                  <summary>
                    <span>{t('pages.productDetail.service')}</span>
                    {deliveryPromise.enabled ? <span className="product-detail-page__text product-detail-page__text--secondary">{t('pages.productDetail.deliveryPromise', { window: deliveryPromise.windowText })}</span> : null}
                  </summary>
                  <div className="product-service-list">
                  <div className="product-detail__stack">
                    {deliveryPromise.enabled ? (
                      <div className="product-delivery-promise">
                        <ShopIcon path={SI.truck} className="product-delivery-promise__icon" />
                        <div>
                          <span className="product-detail-page__text product-detail-page__text--strong">
                            {t('pages.productDetail.deliveryPromise', { window: deliveryPromise.windowText })}
                          </span>
                          <span className="product-detail-page__text product-detail-page__text--secondary">
                            {deliveryPromise.shipsToday
                              ? t('pages.productDetail.shipsToday', { cutoff: `${deliveryPromise.cutoffHour}:00` })
                              : t('pages.productDetail.shipsNextBusinessDay')}
                          </span>
                        </div>
                      </div>
                    ) : null}
                    {trustBadges.length > 0 ? (
                      <div className="product-trust-grid">
                        {trustBadges.map((badge) => (
                          <div className="product-trust-card" key={badge.titleKey}>
                            <span className="product-trust-card__icon">{renderTrustIcon(badge.icon)}</span>
                            <span>
                              <span className="product-detail-page__text product-detail-page__text--strong">{t(badge.titleKey)}</span>
                              <span className="product-detail-page__text product-detail-page__text--secondary">{t(badge.textKey)}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  </div>
                </details>
              </div>
            </section>
          </div>
  </>
  );
};


type ProductDetailSizeGuideModalProps = {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  sizeGuideConfirmActionLabel: string;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Commercial PDP size-guide dialog used from purchase option selection.
 */
export const ProductDetailSizeGuideModal: React.FC<ProductDetailSizeGuideModalProps> = ({
  open,
  setOpen,
  sizeGuideConfirmActionLabel,
  t,
}) => (
  <ShopModal
    title={t('pages.productDetail.sizeGuideTitle')}
    open={open}
    onClose={() => setOpen(false)}
    footer={<ShopButton type="primary" aria-label={sizeGuideConfirmActionLabel} title={sizeGuideConfirmActionLabel} onClick={() => setOpen(false)}>{t('pages.productDetail.sizeGuideGotIt')}</ShopButton>}
    className="profile-mobile-safe-modal product-detail__sizeGuideModal"
    rootClassName="product-detail__sizeGuideModalRoot"
    closeLabel={t('common.close', { defaultValue: 'Close' })}
    ariaLabel={t('pages.productDetail.sizeGuideTitle')}
  >
    <div className="pet-size-guide">
      <div>
        <strong>{t('pages.productDetail.sizeGuideNeck')}</strong>
        <span>{t('pages.productDetail.sizeGuideNeckText')}</span>
      </div>
      <div>
        <strong>{t('pages.productDetail.sizeGuideChest')}</strong>
        <span>{t('pages.productDetail.sizeGuideChestText')}</span>
      </div>
      <div>
        <strong>{t('pages.productDetail.sizeGuideBack')}</strong>
        <span>{t('pages.productDetail.sizeGuideBackText')}</span>
      </div>
    </div>
    <div className="pet-spec-callout">
      <div className="pet-spec-callout__title">{t('petDomain.sizeGuideCareTitle')}</div>
      <div className="pet-spec-callout__grid">
        <div className="pet-spec-callout__item">
          <span className="pet-spec-callout__value">{t('petDomain.sizeGuideFeedingRule')}</span>
        </div>
        <div className="pet-spec-callout__item">
          <span className="pet-spec-callout__value">{t('petDomain.sizeGuideHydrationRule')}</span>
        </div>
      </div>
    </div>
  </ShopModal>
);
