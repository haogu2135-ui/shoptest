import React, { useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from './ShopIcon';
import { useNavigate } from 'react-router-dom';
import { createApiAbortController, petProfileApi, productApi } from '../api';
import type { ProductPublic as Product } from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { usePetProfiles } from '../hooks/usePetProfiles';
import { localizeProduct } from '../utils/localizedProduct';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl } from '../utils/mediaAssets';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { hasStoredValue } from '../utils/safeStorage';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import ShopButton from './ShopButton';
import ShopTag from './ShopTag';
import ShopAlert from './ShopAlert';
import { assessProductForPet, derivePetLifeStage, estimateConsumableSupply } from '../utils/petFit';
import '../styles/pet-domain.css';
import './PetPersonalizedAssistant.css';

const EMPTY_EXCLUDED_PRODUCT_IDS: number[] = [];

const isDealProduct = (product: Product) =>
  Boolean(product.activeLimitedTimeDiscount) ||
  Number(product.effectiveDiscountPercent || product.discount || 0) > 0 ||
  (product.originalPrice !== undefined && Number(product.originalPrice) > Number(product.effectivePrice ?? product.price ?? 0));

interface PetPersonalizedAssistantProps {
  onAdd?: (product: Product) => Promise<void>;
  excludedProductIds?: number[];
  variant?: 'default' | 'compact';
}

const PetPersonalizedAssistant: React.FC<PetPersonalizedAssistantProps> = ({
  onAdd,
  excludedProductIds = EMPTY_EXCLUDED_PRODUCT_IDS,
  variant = 'default',
}) => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();
  const { pets: petProfiles, activePet, loading: petsLoading } = usePetProfiles();
  const [products, setProducts] = useState<Product[]>([]);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [addingId, setAddingId] = useState<number | null>(null);
  const mountedRef = useRef(true);
  const addingIdRef = useRef<number | null>(null);
  const isAuthenticated = hasStoredValue('token');
  const loading = petsLoading || recommendationsLoading;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const excludedKey = useMemo(() => {
    const ids: number[] = [];
    const seen = new Set<number>();
    excludedProductIds.forEach((value) => {
      const id = Number(value);
      if (!id || seen.has(id)) return;
      seen.add(id);
      ids.push(id);
    });
    ids.sort((left, right) => left - right);
    return ids.join(',');
  }, [excludedProductIds]);
  const normalizedExcludedProductIds = useMemo(
    () => (excludedKey ? excludedKey.split(',').map(Number) : EMPTY_EXCLUDED_PRODUCT_IDS),
    [excludedKey],
  );

  const leadPet = activePet ?? petProfiles[0];
  const leadPetId = leadPet?.id;

  useEffect(() => {
    if (!isAuthenticated) {
      setProducts([]);
      setRecommendationsLoading(false);
      return;
    }

    let cancelled = false;
    const abortController = createApiAbortController();
    setRecommendationsLoading(true);
    const loadRecommendations = async () => {
      if (leadPetId && typeof petProfileApi?.getRecommendations === 'function') {
        try {
          const petRes = await petProfileApi.getRecommendations(
            leadPetId,
            variant === 'compact' ? 6 : 8,
            { signal: abortController.signal },
          );
          if (cancelled || abortController.signal.aborted) return petRes;
          if (Array.isArray(petRes?.data) && petRes.data.length > 0) {
            return petRes;
          }
        } catch (error: unknown) {
          if (cancelled || abortController.signal.aborted) throw error;
          reportNonBlockingError('PetPersonalizedAssistant.loadPetRecommendations', error);
        }
      }
      return productApi.getPersonalizedRecommendations({ signal: abortController.signal });
    };
    Promise.resolve(loadRecommendations())
      .then((response) => {
        if (cancelled || !mountedRef.current || abortController.signal.aborted) return;
        const excludedSet = new Set(normalizedExcludedProductIds);
        const nextProducts: Product[] = [];
        response?.data?.forEach((product) => {
          const localized = localizeProduct(product, language);
          if (excludedSet.has(localized.id) || (localized.stock !== undefined && localized.stock <= 0)) return;
          nextProducts.push(localized);
        });
        setProducts(nextProducts);
      })
      .catch((error: unknown) => {
        if (cancelled || !mountedRef.current || abortController.signal.aborted) return;
        reportNonBlockingError('PetPersonalizedAssistant.loadRecommendations', error);
        setProducts([]);
      })
      .finally(() => {
        if (!cancelled && mountedRef.current && !abortController.signal.aborted) {
          setRecommendationsLoading(false);
        }
      });

    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, [excludedKey, isAuthenticated, language, leadPetId, normalizedExcludedProductIds, variant]);

  const displayProducts = useMemo(
    () => products.slice(0, variant === 'compact' ? 2 : 3),
    [products, variant],
  );
  const productMetrics = useMemo(() => products.reduce((summary, product) => {
    if (!hasPendingPurchaseChoice(product)) summary.quickAddReadyCount += 1;
    if (isDealProduct(product)) summary.dealCount += 1;
    return summary;
  }, { quickAddReadyCount: 0, dealCount: 0 }), [products]);
  const { quickAddReadyCount, dealCount } = productMetrics;

  const openPetProfiles = () => navigate('/profile?tab=pets');
  const browseProducts = () => navigate('/products');
  const leadPetName = leadPet?.name?.trim();
  const leadPetLifeStage = derivePetLifeStage(leadPet?.birthday);
  const petRecommendationContextLabel = leadPetName
    ? `${t('home.petRecommendations')}: ${leadPetName}`
    : t('home.petRecommendations');
  const addPetProfileActionLabel = `${t('pages.profile.addPet')}: ${t('home.petRecommendations')}`;
  const browsePersonalizedActionLabel = `${t('pages.cart.browse')}: ${t('home.petRecommendations')}`;
  const managePetProfileActionLabel = `${t('pages.productList.managePetProfile')}: ${petRecommendationContextLabel}`;
  const viewPetPicksActionLabel = `${t('pages.productList.viewPick')}: ${petRecommendationContextLabel}`;

  const handlePrimaryAction = async (product: Product) => {
    if (hasPendingPurchaseChoice(product) || !onAdd) {
      navigate(`/products/${product.id}`);
      return;
    }
    if (addingIdRef.current !== null) return;
    addingIdRef.current = product.id;
    setAddingId(product.id);
    try {
      await onAdd(product);
      if (!mountedRef.current) return;
      setProducts((current) => current.filter((item) => item.id !== product.id));
      announceAccessibleMessage(t('messages.addCartSuccess'), 'success');
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(error, t('messages.addFailed'), language), 'error');
    } finally {
      addingIdRef.current = null;
      if (mountedRef.current) {
        setAddingId(null);
      }
    }
  };

  if (!isAuthenticated) return null;

  if (loading) {
    return (
      <section
        className={`pet-personalized-assistant pet-personalized-assistant--${variant}`}
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={`${t('home.petRecommendations')}: ${t('common.loading')}`}
      >
        <div className="pet-personalized-assistant__skeleton" aria-hidden="true">
            <span className="pet-personalized-assistant__skeletonLine" />
            <span className="pet-personalized-assistant__skeletonLine" />
            <span className="pet-personalized-assistant__skeletonLine" />
            {variant === 'compact' ? null : <span className="pet-personalized-assistant__skeletonLine pet-personalized-assistant__skeletonLine--short" />}
          </div>
      </section>
    );
  }

  if (petProfiles.length === 0) {
    return (
      <section className={`pet-personalized-assistant pet-personalized-assistant--${variant}`} aria-label={t('home.petRecommendations')}>
        <div className="pet-personalized-assistant__header">
          <div>
            <span className="pet-personalized-assistant__eyebrow">{t('home.petRecommendations')}</span>
            <h3 className="pet-personalized-assistant__title">{t('home.managePetProfiles')}</h3>
            <span className="pet-personalized-assistant__text pet-personalized-assistant__text--secondary">{t('pages.productList.personalGuideEmpty')}</span>
          </div>
          <div className="pet-personalized-assistant__actions">
            <ShopButton
              type="primary"
              aria-label={addPetProfileActionLabel}
              title={addPetProfileActionLabel}
              onClick={openPetProfiles}
            >
              {t('pages.profile.addPet')}
            </ShopButton>
            {variant === 'default' ? (
              <ShopButton aria-label={browsePersonalizedActionLabel} title={browsePersonalizedActionLabel} onClick={browseProducts}>
                {t('pages.cart.browse')}
              </ShopButton>
            ) : null}
          </div>
        </div>
      </section>
    );
  }

  if (displayProducts.length === 0) return null;

  return (
    <section className={`pet-personalized-assistant pet-personalized-assistant--${variant}`} aria-label={petRecommendationContextLabel}>
      <div className="pet-personalized-assistant__header">
        <div>
          <span className="pet-personalized-assistant__eyebrow">
            <ShopIcon path={SI.compass} /> {t('home.petRecommendations')}
          </span>
          <h3 className="pet-personalized-assistant__title">
            {leadPet
              ? t('pages.profile.petShopPathTitleWithName', { name: leadPet.name })
              : t('home.petRecommendations')}
          </h3>
          <span className="pet-personalized-assistant__text pet-personalized-assistant__text--secondary">{t('home.petRecommendationsHint')}</span>
        </div>
        <div className="pet-personalized-assistant__actions">
          <ShopButton aria-label={managePetProfileActionLabel} title={managePetProfileActionLabel} onClick={openPetProfiles}>
            {t('pages.productList.managePetProfile')}
          </ShopButton>
          {variant === 'default' ? (
            <ShopButton type="primary" ghost aria-label={viewPetPicksActionLabel} title={viewPetPicksActionLabel} onClick={browseProducts}>
              {t('pages.productList.viewPick')}
            </ShopButton>
          ) : null}
        </div>
      </div>

      <div className="pet-personalized-assistant__stats">
        <span>{t('home.petRecommendationInsightPetProfile')}</span>
        {leadPetLifeStage ? <ShopTag color="green">{t(`petDomain.lifeStages.${leadPetLifeStage}`)}</ShopTag> : null}
        <ShopTag>{t('home.petRecommendationReady', { count: quickAddReadyCount })}</ShopTag>
        <ShopTag>{t('home.petRecommendationDeals', { count: dealCount })}</ShopTag>
      </div>

      <div className="pet-personalized-assistant__list">
        {displayProducts.map((product) => {
          const productName = (product.name || '').trim() || t('pages.profile.productFallback', { id: product.id });
          const hasOptions = hasPendingPurchaseChoice(product);
          const showDeal = isDealProduct(product);
          const price = Number(product.effectivePrice ?? product.price ?? 0);
          const rating = Number(product.averageRating || 0);
          const fit = leadPet ? assessProductForPet(product, leadPet) : null;
          const supply = estimateConsumableSupply(product, leadPet, 1);
          const fitReasonCodes = fit ? (fit.cautions.length > 0 ? fit.cautions : fit.reasons) : [];
          const productViewActionLabel = `${t('pages.productList.viewPick')}: ${productName} - ${petRecommendationContextLabel}`;
          const productPrimaryActionLabel = `${hasOptions ? t('pages.wishlist.selectOptions') : t('pages.productList.quickAdd')}: ${productName} - ${petRecommendationContextLabel}`;
          return (
            <article key={product.id} className="pet-personalized-assistant__card">
              <button
                type="button"
                className="pet-personalized-assistant__media"
                aria-label={productViewActionLabel}
                title={productViewActionLabel}
                onClick={() => navigate(`/products/${product.id}`)}
              >
                <img
                  src={getOptimizedImageUrl(resolveProductImage(product.imageUrl), variant === 'compact' ? 176 : 420)}
                  srcSet={buildResponsiveImageSrcSet(resolveProductImage(product.imageUrl), variant === 'compact' ? [88, 176, 264] : [240, 360, 480])}
                  sizes={variant === 'compact' ? '88px' : '(max-width: 900px) calc(100vw - 72px), 33vw'}
                  alt={productName}
                  width={variant === 'compact' ? 88 : 320}
                  height={variant === 'compact' ? 88 : 320}
                  loading="lazy"
                  decoding="async"
                  onError={(event) => {
                    if (event.currentTarget.src !== productImageFallback) {
                      event.currentTarget.removeAttribute('srcset');
                      event.currentTarget.src = productImageFallback;
                    }
                  }}
                />
              </button>
              <div className="pet-personalized-assistant__body">
                <button
                  type="button"
                  className="pet-personalized-assistant__name"
                  aria-label={productViewActionLabel}
                  title={productViewActionLabel}
                  onClick={() => navigate(`/products/${product.id}`)}
                >
                  {productName}
                </button>
                <div className="pet-personalized-assistant__meta">
                  <span className="pet-personalized-assistant__text pet-personalized-assistant__text--strong pet-personalized-assistant__price commerce-money">{formatMoney(price)}</span>
                  {rating > 0 ? (
                    <span className="pet-personalized-assistant__text pet-personalized-assistant__text--secondary">{rating.toFixed(1)}</span>
                  ) : null}
                  {showDeal ? (
                    <ShopTag color="gold">{t('home.flashOffers')}</ShopTag>
                  ) : null}
                </div>
                {fit && fitReasonCodes.length > 0 ? (
                  <div className="pet-fit-reasons" data-pet-assistant-reasons="true">
                    {fitReasonCodes.slice(0, 2).map((code) => (
                      <span
                        key={code}
                        className={`pet-fit-reasonChip${fit.cautions.includes(code) ? ' pet-fit-reasonChip--caution' : ''}`}
                      >
                        {t(`petDomain.reasons.${code}`)}
                      </span>
                    ))}
                  </div>
                ) : null}
                {supply ? (
                  <span className="pet-supply-hint__meta" data-pet-assistant-supply="true">
                    {supply.kind === 'filter'
                      ? t('petDomain.supplyFilter', { days: supply.daysPerUnit, total: supply.totalDays, qty: 1 })
                      : supply.kind === 'food' && supply.dailyGrams
                        ? t('petDomain.supplyFood', { daily: supply.dailyGrams, days: supply.daysPerUnit })
                        : t('petDomain.supplyGeneral', { days: supply.daysPerUnit, weeks: supply.recommendedIntervalWeeks })}
                  </span>
                ) : null}
                <div className="pet-personalized-assistant__foot">
                  <ShopAlert
                    className="pet-personalized-assistant__insight"
                    type="info"
                    showIcon={false}
                    message={t('home.petRecommendationInsightTitle')}
                    description={t('home.petRecommendationInsightPetProfile')}
                  />
                  <ShopButton
                    type="primary"
                    icon={hasOptions ? undefined : <ShopIcon path={SI.cart} />}
                    loading={addingId === product.id}
                    aria-label={productPrimaryActionLabel}
                    title={productPrimaryActionLabel}
                    onClick={() => handlePrimaryAction(product)}
                  >
                    {hasOptions ? t('pages.wishlist.selectOptions') : t('pages.productList.quickAdd')}
                  </ShopButton>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

export default PetPersonalizedAssistant;
