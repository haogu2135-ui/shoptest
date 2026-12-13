import React, { useEffect, useState, type MouseEvent } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { createApiAbortController, productApi } from '../api';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopButton from '../components/ShopButton';
import type { Language } from '../i18n';
import type { ProductPublic as Product } from '../types';
import { localizeProduct } from '../utils/localizedProduct';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl } from '../utils/mediaAssets';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { loadProductViewPreferences } from '../utils/productViewPreferences';
import {
  applyImageFallback,
  fallbackProductImage,
  isRecommendationUnavailable,
  resolveProductPrimaryImage,
} from './productDetailHelpers';

export const PRODUCT_RECENTLY_VIEWED_MAX_ITEMS = 8;

export type ProductDetailRecentlyViewedProps = {
  currentProductId: number;
  detailProductName: (item: Pick<Product, 'id' | 'name'>) => string;
  formatMoney: (amount?: number | null) => string;
  handleAddRecommendationToCart: (event: MouseEvent<HTMLElement>, item: Product) => void | Promise<void>;
  language: Language | string;
  navigate: NavigateFunction;
  recommendationAddingId: number | null;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Horizontal recently-viewed quick-add shelf hydrated from product view preferences.
 * Gracefully hides itself when no other recently viewed products exist.
 */
export const ProductDetailRecentlyViewed: React.FC<ProductDetailRecentlyViewedProps> = ({
  currentProductId,
  detailProductName,
  formatMoney,
  handleAddRecommendationToCart,
  language,
  navigate,
  recommendationAddingId,
  t,
}) => {
  const [recentProducts, setRecentProducts] = useState<Product[]>([]);

  useEffect(() => {
    let disposed = false;
    const abortController = typeof createApiAbortController === 'function'
      ? createApiAbortController()
      : new AbortController();

    const loadRecent = async () => {
      if (typeof loadProductViewPreferences !== 'function' || typeof productApi?.getByIds !== 'function') {
        if (!disposed) setRecentProducts([]);
        return;
      }
      const preferences = loadProductViewPreferences();
      const candidateIds = (Array.isArray(preferences?.recent) ? preferences.recent : [])
        .map((value) => Number(value))
        .filter((value) => Number.isSafeInteger(value) && value > 0 && value !== Number(currentProductId))
        .slice(0, PRODUCT_RECENTLY_VIEWED_MAX_ITEMS);

      if (candidateIds.length === 0) {
        if (!disposed) setRecentProducts([]);
        return;
      }

      try {
        const res = await productApi.getByIds(candidateIds, { signal: abortController.signal });
        if (disposed || abortController.signal.aborted) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        const byId = new Map<number, Product>();
        rows.forEach((row) => {
          const id = Number(row?.id);
          if (Number.isSafeInteger(id) && id > 0 && id !== Number(currentProductId)) {
            byId.set(id, localizeProduct(row as Product, language as Language));
          }
        });
        const ordered = candidateIds
          .map((id) => byId.get(id))
          .filter((item): item is Product => Boolean(item));
        setRecentProducts(ordered);
      } catch (error: unknown) {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('ProductDetailRecentlyViewed.load', error);
        setRecentProducts([]);
      }
    };

    void loadRecent();

    const handlePreferencesUpdated = () => {
      void loadRecent();
    };
    window.addEventListener('shop:product-view-preferences-updated', handlePreferencesUpdated);
    return () => {
      disposed = true;
      abortController.abort();
      window.removeEventListener('shop:product-view-preferences-updated', handlePreferencesUpdated);
    };
  }, [currentProductId, language]);

  if (recentProducts.length === 0) {
    return null;
  }

  return (
    <section
      className="product-recently-viewed"
      data-testid="product-recently-viewed"
      aria-label={t('pages.productDetail.recentlyViewedTitle')}
    >
      <div className="product-recently-viewed__header">
        <div>
          <h3 className="product-detail-page__title">{t('pages.productDetail.recentlyViewedTitle')}</h3>
          <span className="product-detail-page__text product-detail-page__text--secondary">
            {t('pages.productDetail.recentlyViewedSubtitle')}
          </span>
        </div>
        <ShopButton
          size="small"
          type="link"
          icon={<ShopIcon path={SI.history} />}
          onClick={() => navigate('/history')}
        >
          {t('nav.history', { defaultValue: t('pages.productDetail.recentlyViewedViewDetails') })}
        </ShopButton>
      </div>
      <div
        className="product-recently-viewed__track"
        role="list"
        aria-label={t('pages.productDetail.recentlyViewedTitle')}
      >
        {recentProducts.map((item) => {
          const itemName = detailProductName(item);
          const needsOptions = hasPendingPurchaseChoice(item);
          const isSoldOut = isRecommendationUnavailable(item);
          const viewLabel = `${t('pages.productDetail.recentlyViewedViewDetails')}: ${itemName}`;
          const actionLabel = `${isSoldOut
            ? t('pages.productDetail.soldOut')
            : needsOptions
              ? t('pages.wishlist.selectOptions')
              : t('pages.productDetail.recentlyViewedQuickAdd')}: ${itemName}`;

          return (
            <div key={item.id} className="product-recently-viewed__slide" role="listitem">
              <article className="product-recently-viewed__card">
                <button
                  type="button"
                  className="product-recently-viewed__link"
                  aria-label={viewLabel}
                  title={viewLabel}
                  onClick={() => navigate(`/products/${item.id}`)}
                >
                  <img
                    src={getOptimizedImageUrl(resolveProductPrimaryImage(item), 360)}
                    srcSet={buildResponsiveImageSrcSet(resolveProductPrimaryImage(item), [180, 280, 360, 520])}
                    sizes="(max-width: 560px) 176px, 210px"
                    alt={itemName}
                    className="product-recently-viewed__image"
                    width={360}
                    height={270}
                    loading="lazy"
                    decoding="async"
                    onError={(event) => {
                      applyImageFallback(event, fallbackProductImage);
                    }}
                  />
                </button>
                <div className="product-recently-viewed__body">
                  <div>
                    <button
                      type="button"
                      className="product-recently-viewed__link"
                      aria-label={viewLabel}
                      title={viewLabel}
                      onClick={() => navigate(`/products/${item.id}`)}
                    >
                      <span className="product-recently-viewed__name">{itemName}</span>
                    </button>
                    <span className="product-recently-viewed__price commerce-money">
                      {formatMoney(item.effectivePrice ?? item.price)}
                    </span>
                  </div>
                  <ShopButton
                    block
                    size="small"
                    type={needsOptions ? 'default' : 'primary'}
                    className="product-recently-viewed__action"
                    icon={<ShopIcon path={SI.cart} />}
                    loading={recommendationAddingId === item.id}
                    disabled={isSoldOut}
                    aria-label={actionLabel}
                    title={actionLabel}
                    onClick={(event) => handleAddRecommendationToCart(event, item)}
                  >
                    {isSoldOut
                      ? t('pages.productDetail.soldOut')
                      : needsOptions
                        ? t('pages.wishlist.selectOptions')
                        : t('pages.productDetail.recentlyViewedQuickAdd')}
                  </ShopButton>
                </div>
              </article>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default ProductDetailRecentlyViewed;
