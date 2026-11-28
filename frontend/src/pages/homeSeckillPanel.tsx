import React from 'react';
import { Link, type NavigateFunction } from 'react-router-dom';
import type { SeckillCampaign } from '../types';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import {
  getSeckillClaimedPercent,
  getSeckillDiscountPercent,
  type HomeSeckillCountdown,
} from '../hooks/useHomeSeckill';
import { HomeIcon, HI, applyHomeImageFallback } from './homeHelpers';
import { homeSectionActionLabel, type HomeTranslate } from './homeFirstFoldPanels';

const HOME_SECKILL_MAX_ITEMS = 4;

export type HomeSeckillSectionProps = {
  campaign: SeckillCampaign | null;
  campaignState: string;
  countdown: HomeSeckillCountdown | null;
  formatPrice: (value?: number | null) => string;
  navigate: NavigateFunction;
  onPrefetchProduct: (productId: number) => void;
  t: HomeTranslate;
};

/** High-conversion Flash Sale / Seckill showcase with live countdown and stock progress. */
export const HomeSeckillSection: React.FC<HomeSeckillSectionProps> = ({
  campaign,
  campaignState,
  countdown,
  formatPrice,
  navigate,
  onPrefetchProduct,
  t,
}) => {
  if (!campaign || !Array.isArray(campaign.items) || campaign.items.length === 0) {
    return null;
  }

  const isOngoing = campaignState === 'ONGOING';
  const visibleItems = campaign.items.slice(0, HOME_SECKILL_MAX_ITEMS);
  const sectionTitle = (campaign.title || '').trim() || t('home.seckillTitle');
  const sectionSubtitle = (campaign.subtitle || '').trim() || t('home.seckillSubtitle');
  const statusLabel = isOngoing ? t('pages.seckill.ongoing') : t('pages.seckill.upcoming');
  const countdownSummary = countdown
    ? isOngoing
      ? `${t('home.seckillEndsIn')} ${countdown.formatted}`
      : `${t('home.seckillStartsIn')} ${countdown.formatted}`
    : '';
  const viewAllLabel = homeSectionActionLabel(t('home.seckillTitle'), t('home.seckillViewAll'), campaign.items.length);

  return (
    <section
      className="shopee-section shopee-seckill-shelf"
      aria-labelledby="home-seckill-heading"
      data-home-seckill-shelf="true"
    >
      <div className="shopee-seckill-shelf__header">
        <div className="shopee-seckill-shelf__intro">
          <div className="shopee-seckill-shelf__eyebrowRow">
            <span className="shopee-seckill-shelf__eyebrow">
              <HomeIcon path={HI.thunder} />
              {t('home.seckillEyebrow')}
            </span>
            <span className={`shopee-seckill-shelf__status shopee-seckill-shelf__status--${isOngoing ? 'ongoing' : 'upcoming'}`}>
              <span className="shopee-seckill-shelf__statusDot" aria-hidden="true" />
              {statusLabel}
            </span>
          </div>
          <h2 id="home-seckill-heading" className="shopee-seckill-shelf__title">{sectionTitle}</h2>
          {sectionSubtitle ? (
            <p className="shopee-seckill-shelf__subtitle">{sectionSubtitle}</p>
          ) : null}
        </div>
        <div className="shopee-seckill-shelf__controls">
          {countdown ? (
            <div
              className="shopee-seckill-shelf__timer"
              role="timer"
              aria-live="off"
              aria-label={countdownSummary}
              data-home-seckill-countdown={countdown.formatted}
            >
              <span className="shopee-seckill-shelf__timerLabel">
                {isOngoing ? t('home.seckillEndsIn') : t('home.seckillStartsIn')}
              </span>
              <div className="shopee-seckill-shelf__clock" aria-hidden="true">
                {countdown.days > 0 ? (
                  <span className="shopee-seckill-shelf__clockDay">{countdown.days}d</span>
                ) : null}
                <span className="shopee-seckill-shelf__clockSegment">{countdown.hours}</span>
                <span className="shopee-seckill-shelf__clockSep">:</span>
                <span className="shopee-seckill-shelf__clockSegment">{countdown.minutes}</span>
                <span className="shopee-seckill-shelf__clockSep">:</span>
                <span className="shopee-seckill-shelf__clockSegment">{countdown.seconds}</span>
              </div>
            </div>
          ) : null}
          <button
            type="button"
            className="home-btn home-btn--primary shopee-seckill-shelf__viewAll"
            aria-label={viewAllLabel}
            title={viewAllLabel}
            onClick={() => navigate('/seckill')}
          >
            <HomeIcon path={HI.thunder} />
            {t('home.seckillViewAll')}
          </button>
        </div>
      </div>

      <div className="shopee-seckill-shelf__grid" role="list" aria-label={sectionTitle}>
        {visibleItems.map((item) => {
          const itemName = (item.productName || '').trim() || t('pages.seckill.product');
          const soldOut = Number(item.remaining || 0) <= 0;
          const discountPercent = getSeckillDiscountPercent(item);
          const claimedPercent = getSeckillClaimedPercent(item);
          const productPath = `/products/${item.productId}`;
          const ctaLabel = soldOut
            ? t('home.seckillSoldOut')
            : isOngoing
              ? t('home.seckillShopNow')
              : t('pages.seckill.notStarted');
          const ctaAriaLabel = `${ctaLabel}: ${itemName}`;
          const progressLabel = t('home.seckillSoldPercent', { percent: claimedPercent });

          return (
            <article
              key={item.id}
              role="listitem"
              className={`shopee-seckill-card${soldOut ? ' shopee-seckill-card--soldOut' : ''}`}
              onMouseEnter={() => onPrefetchProduct(item.productId)}
              onFocus={() => onPrefetchProduct(item.productId)}
            >
              <Link
                to={productPath}
                className="shopee-seckill-card__media"
                aria-label={`${t('pages.productList.viewDetails')}: ${itemName}`}
                title={itemName}
              >
                <img
                  src={resolveProductImage(item.imageUrl) || productImageFallback}
                  alt={itemName}
                  width={320}
                  height={240}
                  loading="lazy"
                  decoding="async"
                  onError={(event) => applyHomeImageFallback(event, productImageFallback)}
                />
                {discountPercent > 0 ? (
                  <span className="shopee-seckill-card__discount" data-seckill-discount={discountPercent}>
                    -{discountPercent}%
                  </span>
                ) : null}
                {soldOut ? (
                  <span className="shopee-seckill-card__soldOutBadge">
                    {t('home.seckillSoldOut')}
                  </span>
                ) : null}
              </Link>

              <div className="shopee-seckill-card__body">
                <Link to={productPath} className="shopee-seckill-card__name" title={itemName}>
                  {itemName}
                </Link>

                <div className="shopee-seckill-card__priceRow">
                  <strong className="shopee-seckill-card__salePrice commerce-money">
                    {formatPrice(item.seckillPrice)}
                  </strong>
                  {item.originalPrice && item.originalPrice > item.seckillPrice ? (
                    <del className="shopee-seckill-card__origPrice commerce-money">
                      {formatPrice(item.originalPrice)}
                    </del>
                  ) : null}
                </div>

                <div className="shopee-seckill-card__progressWrap">
                  <progress
                    className="shopee-seckill-card__progress"
                    value={claimedPercent}
                    max={100}
                    aria-label={progressLabel}
                  />
                  <div className="shopee-seckill-card__stockMeta">
                    <span>{t('home.seckillRemaining', { count: Math.max(0, item.remaining) })}</span>
                    <span>{t('home.seckillSoldPercent', { percent: claimedPercent })}</span>
                  </div>
                </div>

                <div className="shopee-seckill-card__actions">
                  <button
                    type="button"
                    className={`home-btn shopee-seckill-card__cta${isOngoing && !soldOut ? ' home-btn--primary' : ''}`}
                    aria-label={ctaAriaLabel}
                    title={ctaAriaLabel}
                    onClick={() => navigate(isOngoing && !soldOut ? '/seckill' : productPath)}
                  >
                    <HomeIcon path={HI.thunder} />
                    <span>{ctaLabel}</span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
