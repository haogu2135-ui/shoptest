import React from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopButton from '../components/ShopButton';
import { getOptimizedImageUrl } from '../utils/mediaAssets';
import { applyImageFallback, fallbackProductImage } from './productDetailHelpers';

export type ProductDetailMobileBuyBarProps = {
  buyNowBlocked: boolean;
  buyNowBlockedReason: string;
  compareActionLabel: string;
  favoriteActionLabel: string;
  handleAddToCart: () => void | Promise<void>;
  handleBuyNow: () => void | Promise<void>;
  handleCompare: () => void;
  handleFavorite: () => void | Promise<void>;
  handleStockAlert: () => void;
  homeActionLabel: string;
  isAlerted: boolean;
  isCompared: boolean;
  isOutOfStock: boolean;
  isWishlisted: boolean;
  mobileAddToCartBlocked: boolean;
  mobileBuybarPrice: string;
  mobileBuybarStatus: string;
  mobileCartBlockedReason: string;
  navigate: NavigateFunction;
  purchaseSelectionBlocked: boolean;
  purchaseSubmitting: 'cart' | 'buy' | null;
  stockAlertActionLabel: string;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Commercial sticky mobile conversion rail:
 * price/status meta plus favorite/compare and cart/buy CTAs.
 */
export const ProductDetailMobileBuyBar: React.FC<ProductDetailMobileBuyBarProps> = ({
  buyNowBlocked,
  buyNowBlockedReason,
  compareActionLabel,
  favoriteActionLabel,
  handleAddToCart,
  handleBuyNow,
  handleCompare,
  handleFavorite,
  handleStockAlert,
  homeActionLabel,
  isAlerted,
  isCompared,
  isOutOfStock,
  isWishlisted,
  mobileAddToCartBlocked,
  mobileBuybarPrice,
  mobileBuybarStatus,
  mobileCartBlockedReason,
  navigate,
  purchaseSelectionBlocked,
  purchaseSubmitting,
  stockAlertActionLabel,
  t,
}) => (
  <div className="product-mobile-buybar">
    <div className="product-mobile-buybar__meta" title={`${mobileBuybarPrice} - ${mobileBuybarStatus}`}>
      <strong>{mobileBuybarPrice}</strong>
      <span className={`product-mobile-buybar__status${purchaseSelectionBlocked || isOutOfStock ? ' product-mobile-buybar__status--attention' : ''}`}>
        {purchaseSelectionBlocked || isOutOfStock ? <ShopIcon path={SI.bell} /> : <ShopIcon path={SI.checkCircle} />}
        <span className="product-mobile-buybar__statusText">{mobileBuybarStatus}</span>
      </span>
    </div>
    <button type="button" className="product-mobile-buybar__tool product-mobile-buybar__tool--home" aria-label={homeActionLabel} title={homeActionLabel} onClick={() => navigate('/')}>
      <ShopIcon path={SI.home} />
      <span>{t('nav.ariaHome')}</span>
    </button>
    <button type="button" className="product-mobile-buybar__tool product-mobile-buybar__tool--favorite" aria-label={favoriteActionLabel} title={favoriteActionLabel} onClick={handleFavorite}>
      {isWishlisted ? <ShopIcon path={SI.heartFill} /> : <ShopIcon path={SI.heart} />}
      <span>{isWishlisted ? t('pages.productDetail.favorited') : t('pages.productDetail.favorite')}</span>
    </button>
    <button type="button" className="product-mobile-buybar__tool product-mobile-buybar__tool--compare" aria-label={compareActionLabel} title={compareActionLabel} onClick={handleCompare}>
      <ShopIcon path={SI.barChart} />
      <span>{isCompared ? t('pages.productList.viewCompare') : t('pages.productList.compare')}</span>
    </button>
    <ShopButton
      className="product-mobile-buybar__cart"
      icon={isOutOfStock ? <ShopIcon path={SI.bell} /> : <ShopIcon path={SI.cart} />}
      aria-label={isOutOfStock ? stockAlertActionLabel : mobileCartBlockedReason}
      title={isOutOfStock ? stockAlertActionLabel : mobileCartBlockedReason}
      onClick={isOutOfStock ? handleStockAlert : handleAddToCart}
      loading={purchaseSubmitting === 'cart'}
      disabled={mobileAddToCartBlocked}
    >
      {isOutOfStock ? (isAlerted ? t('pages.stockAlerts.remove') : t('pages.stockAlerts.notifyMe')) : t('pages.productDetail.addCart')}
    </ShopButton>
    <ShopButton className="product-mobile-buybar__buy" type="primary" icon={<ShopIcon path={SI.thunder} />} aria-label={buyNowBlockedReason} title={buyNowBlockedReason} onClick={handleBuyNow} loading={purchaseSubmitting === 'buy'} disabled={buyNowBlocked}>
      {t('pages.productDetail.buyNow')}
    </ShopButton>
  </div>
);

export type ProductDetailDesktopStickyBarProps = {
  addToCartActionLabel: string;
  addToCartBlocked: boolean;
  buyNowBlocked: boolean;
  buyNowBlockedReason: string;
  displayPrice: number;
  formatMoney: (amount?: number | null) => string;
  handleAddToCart: () => void | Promise<void>;
  handleBuyNow: () => void | Promise<void>;
  handleStockAlert: () => void;
  imageUrl: string;
  isAlerted: boolean;
  isLowStock: boolean;
  isOutOfStock: boolean;
  lowStockCount: number | null;
  originalReferencePrice?: number;
  productName: string;
  purchaseSubmitting: 'cart' | 'buy' | null;
  selectedVariantSummary: string;
  stockAlertActionLabel: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  visible: boolean;
};

/**
 * Commercial desktop sticky Add-to-Cart bar revealed via IntersectionObserver
 * once the primary PDP CTA row scrolls above the viewport (>= 960px).
 */
export const ProductDetailDesktopStickyBar: React.FC<ProductDetailDesktopStickyBarProps> = ({
  addToCartActionLabel,
  addToCartBlocked,
  buyNowBlocked,
  buyNowBlockedReason,
  displayPrice,
  formatMoney,
  handleAddToCart,
  handleBuyNow,
  handleStockAlert,
  imageUrl,
  isAlerted,
  isLowStock,
  isOutOfStock,
  lowStockCount,
  originalReferencePrice,
  productName,
  purchaseSubmitting,
  selectedVariantSummary,
  stockAlertActionLabel,
  t,
  visible,
}) => {
  if (!visible) return null;

  const stockStatusLabel = isOutOfStock
    ? t('pages.productDetail.stickyOutOfStock')
    : isLowStock
      ? t('pages.productDetail.stickyLowStock', { count: lowStockCount ?? 0 })
      : t('pages.productDetail.stickyInStock');

  return (
    <div
      className="product-desktop-sticky-bar"
      data-testid="product-desktop-sticky-bar"
      role="region"
      aria-label={t('pages.productDetail.stickyBarAriaLabel')}
    >
      <div className="product-desktop-sticky-bar__inner">
        <div className="product-desktop-sticky-bar__product">
          <img
            src={getOptimizedImageUrl(imageUrl || fallbackProductImage, 128)}
            alt={productName}
            width={48}
            height={48}
            className="product-desktop-sticky-bar__thumb"
            loading="lazy"
            decoding="async"
            onError={(event) => {
              applyImageFallback(event, fallbackProductImage);
            }}
          />
          <div className="product-desktop-sticky-bar__info">
            <span className="product-desktop-sticky-bar__title" title={productName}>
              {productName}
            </span>
            <div className="product-desktop-sticky-bar__meta">
              {selectedVariantSummary ? (
                <span className="product-desktop-sticky-bar__variant" title={selectedVariantSummary}>
                  {selectedVariantSummary}
                </span>
              ) : null}
              <span
                className={`product-desktop-sticky-bar__stock${isOutOfStock || isLowStock ? ' product-desktop-sticky-bar__stock--attention' : ''}`}
              >
                {stockStatusLabel}
              </span>
            </div>
          </div>
        </div>
        <div className="product-desktop-sticky-bar__cta">
          <div className="product-desktop-sticky-bar__priceGroup">
            <span className="product-desktop-sticky-bar__price commerce-money">
              {formatMoney(displayPrice)}
            </span>
            {originalReferencePrice ? (
              <span className="product-desktop-sticky-bar__originalPrice commerce-money">
                {formatMoney(originalReferencePrice)}
              </span>
            ) : null}
          </div>
          <div className="product-desktop-sticky-bar__buttons">
            {isOutOfStock ? (
              <ShopButton
                icon={<ShopIcon path={SI.bell} />}
                aria-label={stockAlertActionLabel}
                title={stockAlertActionLabel}
                onClick={handleStockAlert}
              >
                {isAlerted ? t('pages.stockAlerts.remove') : t('pages.stockAlerts.notifyMe')}
              </ShopButton>
            ) : (
              <ShopButton
                type="primary"
                icon={<ShopIcon path={SI.cart} />}
                aria-label={addToCartActionLabel}
                title={addToCartActionLabel}
                onClick={handleAddToCart}
                loading={purchaseSubmitting === 'cart'}
                disabled={addToCartBlocked}
              >
                {t('pages.productDetail.addCart')}
              </ShopButton>
            )}
            <ShopButton
              type="primary"
              ghost
              icon={<ShopIcon path={SI.thunder} />}
              aria-label={buyNowBlockedReason}
              title={buyNowBlockedReason}
              onClick={handleBuyNow}
              loading={purchaseSubmitting === 'buy'}
              disabled={buyNowBlocked}
            >
              {t('pages.productDetail.buyNow')}
            </ShopButton>
          </div>
        </div>
      </div>
    </div>
  );
};
