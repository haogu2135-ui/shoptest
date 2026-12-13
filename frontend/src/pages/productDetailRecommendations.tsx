import React, { useContext } from 'react';
import type { MouseEvent } from 'react';
import { Link, useInRouterContext, type NavigateFunction } from 'react-router-dom';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import type { ProductPublic as Product } from '../types';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl } from '../utils/mediaAssets';
import {
  applyImageFallback,
  fallbackProductImage,
  isRecommendationUnavailable,
  resolveProductPrimaryImage,
} from './productDetailHelpers';
import {
  getFbtInlineChoices,
  ProductDetailFbtContext,
  resolveSelectedFbtChoice,
  type ProductDetailFbtContextValue,
} from './productDetailFbtContext';

export { ProductDetailFbtContext, type ProductDetailFbtContextValue };

export type ProductDetailFbtBundleProps = {
  fbt: ProductDetailFbtContextValue | null;
  detailProductName: (item: Pick<Product, 'id' | 'name'>) => string;
  formatMoney: (amount?: number | null) => string;
  navigate: NavigateFunction;
  t: (key: string, params?: Record<string, string | number>) => string;
};

export const ProductDetailFbtBundle: React.FC<ProductDetailFbtBundleProps> = ({
  fbt,
  detailProductName,
  formatMoney,
  navigate,
  t,
}) => {
  if (!fbt || fbt.fbtItems.length === 0) {
    return null;
  }

  const fbtLanguage = fbt.language || 'en';
  const selectedVariants = fbt.selectedVariants || {};
  const companionEntries = fbt.fbtItems.map((item) => {
    const requiresOptions = hasPendingPurchaseChoice(item);
    const inlineChoices = requiresOptions ? getFbtInlineChoices(item, fbtLanguage) : [];
    const selectedChoice = requiresOptions
      ? resolveSelectedFbtChoice(item, selectedVariants[item.id], fbtLanguage)
      : null;
    const isSelectable = !requiresOptions || Boolean(selectedChoice);
    const isSelected = isSelectable && fbt.selectedIds.includes(item.id);
    const resolvedPrice = selectedChoice
      ? selectedChoice.price
      : Number(item.effectivePrice ?? item.price ?? 0);
    return {
      item,
      requiresOptions,
      inlineChoices,
      selectedChoice,
      isSelectable,
      isSelected,
      resolvedPrice,
    };
  });

  const selectedCompanions = companionEntries.filter((entry) => entry.isSelected);
  const selectableCompanions = companionEntries.filter((entry) => entry.isSelectable);
  const selectedCount = (fbt.currentProductInStock ? 1 : 0) + selectedCompanions.length;
  const selectedTotal = (fbt.currentProductInStock ? Number(fbt.currentProductPrice || 0) : 0)
    + selectedCompanions.reduce((sum, entry) => sum + entry.resolvedPrice, 0);
  const allSelected = selectableCompanions.length === 0
    || selectableCompanions.every((entry) => entry.isSelected);
  const freeShippingThreshold = Number(fbt.freeShippingThreshold || 0);
  const remainingForFreeShipping = freeShippingThreshold > 0
    ? Math.max(0, freeShippingThreshold - selectedTotal)
    : 0;
  const freeShippingUnlocked = freeShippingThreshold > 0 && selectedCount > 0 && remainingForFreeShipping <= 0;
  const freeShippingProgressPercent = freeShippingThreshold > 0
    ? Math.min(100, Math.max(0, Math.round((selectedTotal / freeShippingThreshold) * 100)))
    : 0;
  const currentName = detailProductName(fbt.currentProduct);

  return (
    <section
      className="product-fbt"
      data-product-detail-fbt="true"
      aria-label={t('pages.productDetail.fbtTitle')}
    >
      <div className="product-fbt__header">
        <div>
          <h3 className="product-detail-page__title product-fbt__title">
            {t('pages.productDetail.fbtTitle')}
          </h3>
          <p className="product-detail-page__text product-detail-page__text--secondary product-fbt__subtitle">
            {t('pages.productDetail.fbtSubtitle')}
          </p>
        </div>
        {!allSelected ? (
          <ShopButton
            size="small"
            data-fbt-select-all="true"
            onClick={fbt.onSelectAll}
          >
            {t('pages.productDetail.fbtSelectAll')}
          </ShopButton>
        ) : null}
      </div>

      <div className="product-fbt__body">
        <ul className="product-fbt__items">
          {fbt.currentProductInStock ? (
            <li className="product-fbt__item product-fbt__item--current" data-fbt-current-item="true">
              <label className="product-fbt__checkWrap">
                <input
                  type="checkbox"
                  className="product-fbt__checkbox"
                  checked
                  disabled
                  aria-label={currentName}
                />
                <img
                  src={getOptimizedImageUrl(resolveProductPrimaryImage(fbt.currentProduct), 144)}
                  srcSet={buildResponsiveImageSrcSet(resolveProductPrimaryImage(fbt.currentProduct), [96, 144, 192])}
                  sizes="56px"
                  alt={currentName}
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                  className="product-fbt__thumb"
                  onError={(event) => {
                    applyImageFallback(event, fallbackProductImage);
                  }}
                />
              </label>
              <div className="product-fbt__info">
                <div className="product-fbt__badges">
                  <ShopTag color="green">{t('pages.productDetail.fbtThisItem')}</ShopTag>
                </div>
                <span className="product-fbt__name">{currentName}</span>
                <span className="product-fbt__price commerce-money">
                  {formatMoney(fbt.currentProductPrice)}
                </span>
              </div>
            </li>
          ) : null}

          {companionEntries.map(({
            item,
            requiresOptions,
            inlineChoices,
            selectedChoice,
            isSelectable,
            isSelected,
            resolvedPrice,
          }) => {
            const itemName = detailProductName(item);
            const isCoPurchase = item.source === 'CO_PURCHASE' && Number(item.coPurchaseCount || 0) > 0;
            const displayThumb = selectedChoice?.imageUrl || resolveProductPrimaryImage(item);
            return (
              <li
                key={item.id}
                className={`product-fbt__item${isSelected ? ' product-fbt__item--selected' : ''}${requiresOptions && !selectedChoice ? ' product-fbt__item--needs-options' : ''}`}
                data-fbt-item={item.id}
              >
                <label className="product-fbt__checkWrap">
                  <input
                    type="checkbox"
                    className="product-fbt__checkbox"
                    checked={isSelected}
                    disabled={fbt.fbtAdding || !isSelectable}
                    data-fbt-checkbox={item.id}
                    aria-label={itemName}
                    onChange={() => fbt.onToggleItem(item.id)}
                  />
                  <img
                    src={getOptimizedImageUrl(displayThumb, 144)}
                    srcSet={buildResponsiveImageSrcSet(displayThumb, [96, 144, 192])}
                    sizes="56px"
                    alt={itemName}
                    width={56}
                    height={56}
                    loading="lazy"
                    decoding="async"
                    className="product-fbt__thumb"
                    onError={(event) => {
                      applyImageFallback(event, fallbackProductImage);
                    }}
                  />
                </label>
                <div className="product-fbt__info">
                  <div className="product-fbt__badges">
                    <ShopTag color={isCoPurchase ? 'blue' : 'default'}>
                      {isCoPurchase
                        ? t('pages.productDetail.fbtCoPurchasedBadge', { count: item.coPurchaseCount })
                        : t('pages.productDetail.fbtRecommendedBadge')}
                    </ShopTag>
                  </div>
                  <button
                    type="button"
                    className="product-fbt__nameLink"
                    onClick={() => navigate(`/products/${item.id}`)}
                  >
                    {itemName}
                  </button>
                  <span className="product-fbt__price commerce-money">
                    {formatMoney(resolvedPrice)}
                  </span>
                  {requiresOptions ? (
                    inlineChoices.length > 0 ? (
                      <div className="product-fbt__variantPicker">
                        <select
                          className="product-fbt__variantSelect"
                          value={selectedChoice?.key || ''}
                          disabled={fbt.fbtAdding}
                          data-fbt-variant-select={item.id}
                          aria-label={`${t('pages.productDetail.fbtSelectOptions')}: ${itemName}`}
                          onChange={(event) => fbt.onSelectVariant(item.id, event.target.value)}
                        >
                          <option value="">{t('pages.productDetail.fbtSelectOptions')}</option>
                          {inlineChoices.map((choice) => (
                            <option key={choice.key} value={choice.key}>
                              {`${choice.label} · ${formatMoney(choice.price)}`}
                            </option>
                          ))}
                        </select>
                        {selectedChoice ? (
                          <span
                            className="product-fbt__variantStatus product-fbt__variantStatus--selected"
                            data-fbt-variant-selected={item.id}
                          >
                            {t('pages.productDetail.fbtVariantSelected', { variant: selectedChoice.label })}
                          </span>
                        ) : (
                          <span
                            className="product-fbt__variantStatus product-fbt__variantStatus--required"
                            data-fbt-variant-hint={item.id}
                          >
                            {t('pages.productDetail.fbtVariantRequiredHint')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="product-fbt__variantFallback">
                        <span
                          className="product-fbt__variantStatus product-fbt__variantStatus--required"
                          data-fbt-variant-hint={item.id}
                        >
                          {t('pages.productDetail.fbtVariantRequiredHint')}
                        </span>
                        <ShopButton
                          size="small"
                          className="product-fbt__selectOptionsBtn"
                          data-fbt-select-options-link={item.id}
                          onClick={() => navigate(`/products/${item.id}`)}
                        >
                          {t('pages.productDetail.fbtSelectOptions')}
                        </ShopButton>
                      </div>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>

        <div className="product-fbt__summary">
          <div className="product-fbt__totalRow">
            <span className="product-fbt__totalLabel">
              {t('pages.productDetail.fbtSelectedTotal', { count: selectedCount })}
            </span>
            <strong className="product-fbt__totalValue commerce-money" data-fbt-selected-total="true">
              {formatMoney(selectedTotal)}
            </strong>
          </div>
          {freeShippingThreshold > 0 && selectedCount > 0 ? (
            <div
              className={`product-fbt__shippingHint${freeShippingUnlocked ? ' product-fbt__shippingHint--unlocked' : ' product-fbt__shippingHint--remaining'}`}
              data-fbt-free-shipping={freeShippingUnlocked ? 'unlocked' : 'remaining'}
              role="status"
            >
              <div className="product-fbt__shippingCopy">
                <ShopIcon path={freeShippingUnlocked ? SI.checkCircle : SI.truck} />
                <span>
                  {freeShippingUnlocked
                    ? t('pages.productDetail.fbtFreeShippingUnlocked')
                    : t('pages.productDetail.fbtFreeShippingRemaining', {
                        amount: formatMoney(remainingForFreeShipping),
                      })}
                </span>
              </div>
              {!freeShippingUnlocked ? (
                <div className="product-fbt__shippingBar" aria-hidden="true">
                  <span
                    className="product-fbt__shippingBarFill"
                    style={{ width: `${freeShippingProgressPercent}%` }}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          <ShopButton
            type="primary"
            block
            icon={<ShopIcon path={SI.cart} />}
            loading={fbt.fbtAdding}
            disabled={selectedCount === 0 || fbt.fbtAdding}
            data-fbt-add-bundle="true"
            onClick={() => { void fbt.onAddBundle(); }}
          >
            {t('pages.productDetail.fbtAddBundle', { count: selectedCount })}
          </ShopButton>
        </div>
      </div>
    </section>
  );
};

type ProductDetailCompleteSetProps = {
  completeSetItems: Product[];
  detailProductName: (item: Pick<Product, 'id' | 'name'>) => string;
  formatMoney: (amount?: number | null) => string;
  handleAddRecommendationToCart: (event: MouseEvent<HTMLElement>, item: Product) => void | Promise<void>;
  navigate: NavigateFunction;
  recommendationAddingId: number | null;
  t: (key: string, params?: Record<string, string | number>) => string;
};

type ProductDetailRecommendationsProps = {
  detailProductName: (item: Pick<Product, 'id' | 'name'>) => string;
  formatMoney: (amount?: number | null) => string;
  handleAddRecommendationToCart: (event: MouseEvent<HTMLElement>, item: Product) => void | Promise<void>;
  navigate: NavigateFunction;
  recommendationAddingId: number | null;
  recommendationsLoadFailed: boolean;
  recommendationsLoading: boolean;
  relatedRecommendations: Product[];
  retryRecommendations: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
};

const ProductDetailCardLink: React.FC<{
  to: string;
  className?: string;
  ariaLabel: string;
  title?: string;
  navigate: NavigateFunction;
  children: React.ReactNode;
}> = ({ to, className, ariaLabel, title, navigate, children }) => {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link to={to} className={className} aria-label={ariaLabel} title={title || ariaLabel}>
        {children}
      </Link>
    );
  }
  return (
    <a
      href={to}
      className={className}
      aria-label={ariaLabel}
      title={title || ariaLabel}
      onClick={(event) => {
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
};

/**
 * Commercial product-detail recommendation rails:
 * complete-the-set purchase assist + bought-together strip with load/empty recovery.
 */
export const ProductDetailCompleteSet: React.FC<ProductDetailCompleteSetProps> = ({
  completeSetItems,
  detailProductName,
  formatMoney,
  handleAddRecommendationToCart,
  navigate,
  recommendationAddingId,
  t,
}) => (
  <>
                {completeSetItems.length > 0 ? (
                  <div className="product-complete-set">
                    <div className="product-complete-set__header">
                      <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.productDetail.completeSetTitle')}</span>
                      <span className="product-detail-page__text product-detail-page__text--secondary">{t('pages.productDetail.completeSetText')}</span>
                    </div>
                    <div className="product-complete-set__items">
                      {completeSetItems.map((item) => {
                        const itemName = detailProductName(item);
                        const needsOptions = hasPendingPurchaseChoice(item);
                        const addSetActionLabel = `${needsOptions ? t('pages.wishlist.selectOptions') : t('pages.productDetail.completeSetAdd')}: ${itemName}`;
                        const viewSetActionLabel = `${t('pages.productList.viewDetails')}: ${itemName}`;
                        const itemPath = `/products/${item.id}`;
                        return (
                          <article key={item.id} className="product-complete-set__item">
                            <ProductDetailCardLink
                              to={itemPath}
                              className="product-complete-set__link"
                              ariaLabel={viewSetActionLabel}
                              title={viewSetActionLabel}
                              navigate={navigate}
                            >
                              <img
                                src={getOptimizedImageUrl(resolveProductPrimaryImage(item), 144)}
                                srcSet={buildResponsiveImageSrcSet(resolveProductPrimaryImage(item), [96, 144, 192, 288])}
                                sizes="48px"
                                alt={itemName}
                                width={96}
                                height={96}
                                loading="lazy"
                                decoding="async"
                                onError={(event) => {
                                  applyImageFallback(event, fallbackProductImage);
                                }}
                              />
                              <span className="product-complete-set__copy">
                                <strong>{itemName}</strong>
                                <span className="commerce-money">{formatMoney(item.effectivePrice ?? item.price)}</span>
                              </span>
                            </ProductDetailCardLink>
                            <ShopButton
                              size="small"
                              type={needsOptions ? 'default' : 'primary'}
                              icon={<ShopIcon path={SI.cart} />}
                              loading={recommendationAddingId === item.id}
                              aria-label={addSetActionLabel}
                              title={addSetActionLabel}
                              onClick={(event) => handleAddRecommendationToCart(event, item)}
                            >
                              {needsOptions ? t('pages.wishlist.selectOptions') : t('pages.productDetail.completeSetAdd')}
                            </ShopButton>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

  </>
);

export const ProductDetailRecommendations: React.FC<ProductDetailRecommendationsProps> = ({
  detailProductName,
  formatMoney,
  handleAddRecommendationToCart,
  navigate,
  recommendationAddingId,
  recommendationsLoadFailed,
  recommendationsLoading,
  relatedRecommendations,
  retryRecommendations,
  t,
}) => {
  const fbtContext = useContext(ProductDetailFbtContext);
  return (
  <>
        <ProductDetailFbtBundle
          fbt={fbtContext}
          detailProductName={detailProductName}
          formatMoney={formatMoney}
          navigate={navigate}
          t={t}
        />
        {/* Related recommendations */}
        {relatedRecommendations.length > 0 ? (
          <div className="product-recommendations product-recommendations--strip">
            <h3 className="product-detail-page__title">{t('pages.productDetail.boughtTogether', { defaultValue: t('pages.productDetail.recommendations') })}</h3>
            <div
              className="product-recommendations__track product-recommendations__track--strip"
              role="list"
              aria-label={t('pages.productDetail.recommendations')}
            >
              {relatedRecommendations.map((rec) => {
                const recName = detailProductName(rec);
                const needsOptions = hasPendingPurchaseChoice(rec);
                const isRecommendationSoldOut = isRecommendationUnavailable(rec);
                const recommendationReviewCount = Number(rec.reviewCount || 0);
                const recommendationActionLabel = `${isRecommendationSoldOut
                  ? t('pages.productDetail.soldOut')
                  : needsOptions
                    ? t('pages.wishlist.selectOptions')
                    : t('pages.productDetail.addCart')}: ${recName}`;
                const recommendationViewLabel = `${t('pages.productList.viewDetails')}: ${recName}`;
                const recPath = `/products/${rec.id}`;
                return (
                  <div key={rec.id} role="listitem" className="product-recommendations__slide">
                    <article className="product-recommendations__card">
                      <div className="product-recommendations__cover">
                        <ProductDetailCardLink
                          to={recPath}
                          className="product-recommendations__imageButton"
                          ariaLabel={recommendationViewLabel}
                          title={recommendationViewLabel}
                          navigate={navigate}
                        >
                          <img
                            alt={recName}
                            src={getOptimizedImageUrl(resolveProductPrimaryImage(rec), 520)}
                            srcSet={buildResponsiveImageSrcSet(resolveProductPrimaryImage(rec), [240, 360, 520, 720])}
                            sizes="(max-width: 520px) 90vw, (max-width: 768px) 45vw, 260px"
                            className="product-recommendations__image"
                            width={520}
                            height={360}
                            loading="lazy"
                            decoding="async"
                            onError={(event) => {
                              applyImageFallback(event, fallbackProductImage);
                            }}
                          />
                        </ProductDetailCardLink>
                      </div>
                      <div className="product-recommendations__body">
                      <div className="product-recommendations__content">
                        <ProductDetailCardLink
                          to={recPath}
                          className="product-recommendations__nameLink"
                          ariaLabel={recommendationViewLabel}
                          title={recommendationViewLabel}
                          navigate={navigate}
                        >
                          <span className="product-detail-page__text product-detail-page__text--strong product-recommendations__name">{recName}</span>
                        </ProductDetailCardLink>
                        <div className="product-recommendations__meta">
                          <span className="product-recommendations__price commerce-money">{formatMoney(rec.effectivePrice ?? rec.price)}</span>
                          {recommendationReviewCount > 0 && (
                            <span className="product-recommendations__proof">
                              {recommendationReviewCount} {t('pages.review.title')}
                            </span>
                          )}
                        </div>
                        <ShopButton
                          block
                          size="small"
                          type={needsOptions ? 'default' : 'primary'}
                          icon={<ShopIcon path={SI.cart} />}
                          loading={recommendationAddingId === rec.id}
                          disabled={isRecommendationSoldOut}
                          aria-label={recommendationActionLabel}
                          title={recommendationActionLabel}
                          onClick={(event) => handleAddRecommendationToCart(event, rec)}
                        >
                          {isRecommendationSoldOut
                            ? t('pages.productDetail.soldOut')
                            : needsOptions
                              ? t('pages.wishlist.selectOptions')
                              : t('pages.productDetail.addCart')}
                        </ShopButton>
                      </div>
                      </div>
                    </article>
                  </div>
                );
              })}
            </div>
          </div>
        ) : recommendationsLoading ? (
          <div className="product-recommendations product-recommendations--loading" data-product-detail-recommendations-loading="true" role="status" aria-live="polite" aria-busy="true" aria-label={t('common.loading')}>
            <h3 className="product-detail-page__title">{t('pages.productDetail.recommendations')}</h3>
            <div className="product-recommendations__loadingCopy">{t('common.loading')}</div>
          </div>
        ) : (
          <div className="product-recommendations product-recommendations--empty" data-product-detail-recommendations-empty={recommendationsLoadFailed ? 'failed' : 'true'}>
            <h3 className="product-detail-page__title">{t('pages.productDetail.recommendations')}</h3>
            <div className="product-recommendations__emptyCopy">
              <div>{recommendationsLoadFailed ? t('pages.productDetail.recommendationsLoadFailed') : t('pages.productDetail.recommendationsEmpty')}</div>
              <div className="product-recommendations__emptyHint">{recommendationsLoadFailed ? t('pages.productDetail.recommendationsLoadFailedHint') : t('pages.productDetail.recommendationsEmptyHint')}</div>
            </div>
            <div className="product-recommendations__emptyActions" data-product-detail-recommendations-empty-actions="true">
              {recommendationsLoadFailed ? (
                <ShopButton
                  type="primary"
                  aria-label={t('common.retry')}
                  title={t('common.retry')}
                  onClick={retryRecommendations}
                >
                  {t('common.retry')}
                </ShopButton>
              ) : null}
              <ShopButton
                type={recommendationsLoadFailed ? 'default' : 'primary'}
                icon={<ShopIcon path={SI.cart} />}
                aria-label={t('pages.cart.browse')}
                title={t('pages.cart.browse')}
                onClick={() => navigate('/products')}
              >
                {t('pages.cart.browse')}
              </ShopButton>
              <ShopButton
                aria-label={t('nav.coupons')}
                title={t('nav.coupons')}
                onClick={() => navigate('/coupons')}
              >
                {t('nav.coupons')}
              </ShopButton>
              <ShopButton
                aria-label={t('nav.petFinder')}
                title={t('nav.petFinder')}
                onClick={() => navigate('/pet-finder')}
              >
                {t('nav.petFinder')}
              </ShopButton>
            </div>
          </div>
        )}

  </>
  );
};

export default ProductDetailRecommendations;
