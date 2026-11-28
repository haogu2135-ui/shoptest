import React from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { CategoryPublic, ProductPublic as Product } from '../types';
import type { Language } from '../i18n';
import { getOptimizedImageUrl, imageFallbacks, resolveApiAssetUrl } from '../utils/mediaAssets';
import { applyHomeImageFallback, HomeIcon, HI } from './homeHelpers';

export type HomeTranslate = (key: string, params?: Record<string, string | number>) => string;

export type HomeSpotlightCard = {
  key: string;
  icon: React.ReactNode;
  title: string;
  summary: string;
  actionLabel: string;
  action: () => void;
  disabled?: boolean;
};

export type HomeGuestJourneyAction = {
  key: string;
  icon: React.ReactNode;
  title: string;
  text: string;
  actionLabel: string;
  action: () => void;
};

export type HomeMobileQuickAction = {
  key: string;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
};

export type HomeConversionHighlight = {
  key: string;
  value: string;
  label: string;
};

export type HomeStoryCard = {
  key: string;
  icon: React.ReactNode;
  title: string;
  summary: string;
  actionLabel: string;
  action: () => void;
};

export const homeSectionActionLabel = (section: string, action: string, detail?: string | number) => (
  detail !== undefined && String(detail).trim()
    ? `${section}: ${action}, ${detail}`
    : `${section}: ${action}`
);

const resolveHeroFeaturedImage = (product: Product): string => {
  const candidates: string[] = [];
  if (typeof product.imageUrl === 'string' && product.imageUrl.trim()) {
    candidates.push(product.imageUrl.trim());
  }
  if (Array.isArray(product.images)) {
    for (const img of product.images) {
      if (typeof img === 'string' && img.trim()) candidates.push(img.trim());
    }
  }
  const first = candidates[0];
  if (!first) return imageFallbacks.product;
  const resolved = resolveApiAssetUrl(first, imageFallbacks.product);
  return resolved ? getOptimizedImageUrl(resolved, 240) : imageFallbacks.product;
};

/** Above-the-fold commercial hero with conversion CTAs and featured pick. */
export const HomeHeroSection: React.FC<{
  bestSellersCount: number;
  displayCategoryRootsCount: number;
  formatPrice: (value?: number | null) => string;
  freeShippingThreshold: number;
  heroCategoryTiles: CategoryPublic[];
  heroFeaturedProduct: Product | null;
  heroFeaturedProductName: string;
  heroFeaturedTag: string;
  heroSpotlights: HomeSpotlightCard[];
  isAuthenticated: boolean;
  language: Language;
  navigate: NavigateFunction;
  onQuickAdd: (event: React.MouseEvent | undefined, product: Product) => void;
  onOpenProduct: (productId: number) => void;
  onPrefetchProduct: (productId: number) => void;
  promoProductsCount: number;
  t: HomeTranslate;
}> = ({
  formatPrice,
  freeShippingThreshold,
  heroFeaturedProduct,
  heroFeaturedProductName,
  heroFeaturedTag,
  navigate,
  onQuickAdd,
  onOpenProduct,
  onPrefetchProduct,
  t,
}) => {
  const heroFeaturedImage = heroFeaturedProduct ? resolveHeroFeaturedImage(heroFeaturedProduct) : imageFallbacks.product;

  return (
  <section className="shopee-hero">
    <div className="shopee-container shopee-hero__grid">
      <div className="shopee-hero__main">
        <div>
          <span className="shopee-hero__eyebrow">{t('home.heroEyebrow')}</span>
          <h1>{t('home.heroTitle')}</h1>
          <p>{t('home.heroText')}</p>
          <div className="shopee-hero__actions">
            <button type="button" className="home-btn home-btn--lg" data-commercial-primary-cta="home-hero-products" onClick={() => navigate('/products')}>
              <HomeIcon path={HI.shopping} />
              {t('home.buyNow')}
            </button>
            <button type="button" className="home-btn home-btn--lg home-btn--ghost" data-commercial-primary-cta="home-hero-coupons" onClick={() => navigate('/coupons')}>
              <HomeIcon path={HI.gift} />
              {t('home.claimCoupons')}
            </button>
          </div>
          <div className="shopee-hero__trustPills" aria-label={t('home.trust.petSafe')}>
            <span>{freeShippingThreshold > 0 ? t('home.trust.freeShipping', { amount: formatPrice(freeShippingThreshold) }) : t('pages.cart.freeShippingUnlocked')}</span>
            <span>{t('home.trust.easyReturns')}</span>
            <span>{t('home.trust.petSafe')}</span>
          </div>
        </div>
      </div>
      <aside className="shopee-hero__aside" aria-label={t('home.petRecommendations')}>
        {heroFeaturedProduct ? (
          <article className="shopee-hero__featuredCard">
            <div className="shopee-hero__featuredTop">
              <button
                type="button"
                className="shopee-hero__featuredThumbBtn"
                onMouseEnter={() => onPrefetchProduct(heroFeaturedProduct.id)}
                onFocus={() => onPrefetchProduct(heroFeaturedProduct.id)}
                onClick={() => onOpenProduct(heroFeaturedProduct.id)}
                aria-label={`${t('pages.productList.viewPick')}: ${heroFeaturedProductName}`}
                title={heroFeaturedProductName}
              >
                <img
                  className="shopee-hero__featuredThumb"
                  src={heroFeaturedImage}
                  alt={heroFeaturedProductName}
                  width={96}
                  height={96}
                  loading="eager"
                  decoding="async"
                  onError={(event) => applyHomeImageFallback(event, imageFallbacks.product)}
                />
              </button>
              <div className="shopee-hero__featuredInfo">
                <span className="shopee-hero__featuredEyebrow">{t('pages.productList.viewPick')}</span>
                <strong>{heroFeaturedProductName}</strong>
                <div className="shopee-hero__featuredMeta">
                  <span className="commerce-money">{formatPrice(heroFeaturedProduct.effectivePrice ?? heroFeaturedProduct.price)}</span>
                  {heroFeaturedTag ? <small>{heroFeaturedTag}</small> : null}
                </div>
              </div>
            </div>
            <div className="shopee-hero__featuredActions">
              <button
                type="button"
                className="home-btn home-btn--primary"
                data-commercial-primary-cta="home-featured-product"
                onMouseEnter={() => onPrefetchProduct(heroFeaturedProduct.id)}
                onFocus={() => onPrefetchProduct(heroFeaturedProduct.id)}
                aria-label={`${t('home.buyNow')}: ${heroFeaturedProductName}`}
                title={`${t('home.buyNow')}: ${heroFeaturedProductName}`}
                onClick={() => onOpenProduct(heroFeaturedProduct.id)}
              >
                {t('home.buyNow')}
              </button>
              <button
                type="button"
                className="home-btn"
                data-commercial-primary-cta="home-featured-add-to-cart"
                aria-label={`${t('pages.productList.addToCart')}: ${heroFeaturedProductName}`}
                title={`${t('pages.productList.addToCart')}: ${heroFeaturedProductName}`}
                onClick={() => onQuickAdd(undefined, heroFeaturedProduct)}
              >
                {t('pages.productList.addToCart')}
              </button>
            </div>
          </article>
        ) : null}
      </aside>
    </div>
  </section>
  );
};

/** Mobile commerce quick-entry rail under the hero. */
export const HomeMobileQuickPanel: React.FC<{
  actions: HomeMobileQuickAction[];
  t: HomeTranslate;
}> = ({ actions, t }) => (
  <div className="shopee-container shopee-mobile-priority">
    <section className="shopee-mobile-quick-panel" aria-label={t('home.categories')}>
      {actions.map((action) => (
        <button
          key={action.key}
          type="button"
          className={action.key === 'seckill' ? 'shopee-mobile-quick-panel__button--seckill' : undefined}
          data-commercial-primary-cta={`home-mobile-${action.key}`}
          onClick={action.onClick}
        >
          <span className="shopee-mobile-quick-panel__icon">{action.icon}</span>
          <span className="shopee-mobile-quick-panel__label">{action.label}</span>
        </button>
      ))}
    </section>
  </div>
);

/** Trust badge strip used by commercial conversion contracts. */
export const HomeTrustStrip: React.FC<{
  formatPrice: (value?: number | null) => string;
  freeShippingThreshold: number;
  t: HomeTranslate;
}> = ({ formatPrice, freeShippingThreshold, t }) => (
  <section className="pet-trust-strip">
    <div><HomeIcon path={HI.truck} /><strong>{freeShippingThreshold > 0 ? t('home.trust.freeShipping', { amount: formatPrice(freeShippingThreshold) }) : t('pages.cart.freeShippingUnlocked')}</strong><span>{t('home.trust.fastDispatch')}</span></div>
    <div><HomeIcon path={HI.safety} /><strong>{t('home.trust.petSafe')}</strong><span>{t('home.trust.nonToxic')}</span></div>
    <div><HomeIcon path={HI.check} /><strong>{t('home.trust.easyReturns')}</strong><span>{t('home.trust.betterFit')}</span></div>
    <div><HomeIcon path={HI.star} /><strong>{t('home.trust.loved')}</strong><span>{t('home.trust.happyTails')}</span></div>
  </section>
);

/** Snapshot notice, guest conversion band, metrics strip, and coupon entries. */
export const HomeConversionActionsSection: React.FC<{
  conversionHighlights: HomeConversionHighlight[];
  guestJourneyActions: HomeGuestJourneyAction[];
  isAuthenticated: boolean;
  navigate: NavigateFunction;
  onOpenDiscountProducts: () => void;
  t: HomeTranslate;
  usingCatalogSnapshot: boolean;
}> = ({
  conversionHighlights,
  guestJourneyActions,
  isAuthenticated,
  navigate,
  onOpenDiscountProducts,
  t,
  usingCatalogSnapshot,
}) => (
  <section className="shopee-home-actions" aria-label={t('home.couponsExtra')}>
    {usingCatalogSnapshot ? (
      <div className="shopee-home__snapshotNotice home-alert home-alert--warning" role="status">
        <strong>{t('pages.productList.snapshotTitle')}</strong>
        <p>{t('pages.productList.snapshotText')}</p>
      </div>
    ) : null}
    {!isAuthenticated ? (
      <div className="shopee-conversion-band" aria-label={t('nav.account')}>
        {guestJourneyActions.map((item) => (
          <button type="button" key={item.key} className="shopee-conversion-band__card" onClick={item.action}>
            <span className="shopee-conversion-band__icon">{item.icon}</span>
            <span className="shopee-conversion-band__body">
              <strong>{item.title}</strong>
              <span className="home-text">{item.text}</span>
            </span>
            <span className="shopee-conversion-band__action">{item.actionLabel}</span>
          </button>
        ))}
      </div>
    ) : null}
    <div className="shopee-conversion-strip" aria-label={t('home.petRecommendations')}>
      {conversionHighlights.map((item) => (
        <article key={item.key} className={`shopee-conversion-strip__item shopee-conversion-strip__item--${item.key}`}>
          <strong>{item.value}</strong>
          <span>{item.label}</span>
        </article>
      ))}
    </div>
    <button type="button" className="shopee-coupon-entry" onClick={() => navigate('/coupons')}>
      <span className="shopee-coupon-entry__icon"><HomeIcon path={HI.gift} /></span>
      <span>
        <strong>{t('home.couponsExtra')}</strong>
        <span className="home-text">{t('nav.coupons')}</span>
      </span>
    </button>
    <button type="button" className="shopee-coupon-entry shopee-coupon-entry--deal" onClick={onOpenDiscountProducts}>
      <span className="shopee-coupon-entry__icon"><HomeIcon path={HI.fire} /></span>
      <span>
        <strong>{t('home.flashOffers')}</strong>
        <span className="home-text">{t('home.viewDeals')}</span>
      </span>
    </button>
  </section>
);

/** Curated story cards for mid-fold conversion storytelling. */
export const HomeStoryGrid: React.FC<{
  cards: HomeStoryCard[];
  t: HomeTranslate;
}> = ({ cards, t }) => (
  <section className="shopee-story-grid" aria-label={t('home.bestSellers')}>
    {cards.map((card) => (
      <article key={card.key} className={`shopee-story-card shopee-story-card--${card.key}`}>
        <span className="shopee-story-card__icon">{card.icon}</span>
        <div className="shopee-story-card__body">
          <strong>{card.title}</strong>
          <span className="home-text">{card.summary}</span>
        </div>
        <button type="button" className="home-btn home-btn--text" onClick={card.action}>
          {card.actionLabel}
        </button>
      </article>
    ))}
  </section>
);
