import React, { useEffect, useMemo, useState } from 'react';
import ShopButton from '../components/ShopButton';
import ShopModal from '../components/ShopModal';
import ShopRate from '../components/ShopRate';
import ShopSelect from '../components/ShopSelect';
import ShopSegmented from '../components/ShopSegmented';
import ShopTag from '../components/ShopTag';
import { ShopIcon, SI } from '../components/ShopIcon';
import type { ProductPublic as Product, ProductVariant } from '../types';
import type { Language } from '../i18n';
import { getBundleInfo, getBundleStock } from '../utils/bundle';
import { getLocalizedOptionLabel } from '../utils/localizedProductOptions';
import {
  getProductOptionGroups,
  getProductVariants,
  optionValueIsCompatible,
  type ProductOptionGroup,
} from '../utils/productOptions';
import { productImageFallback } from '../utils/productMedia';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl, resolveApiAssetUrl } from '../utils/mediaAssets';
import {
  getVisibleVariantSwatches,
  resolveVariantSwatchColor,
  resolveVariantSwatchLabel,
  variantDiscountPercent,
} from '../utils/variantSwatches';
import {
  getDiscountPercent,
  getPrice,
  hasReviewSignal,
  isProductSoldOut,
  hasPendingPurchaseChoice,
  resolveProductPrimaryImage,
  type ProductListTranslate,
} from './productListHelpers';
import './productPreviewModal.css';

export type ProductListQuickAddModalProps = {
  formatMoney: (value?: number | null) => string;
  language: Language | string;
  onClose: () => void;
  onOk: (mode: 'once' | 'bundle') => void | Promise<void>;
  onResetOptions: () => void;
  onSelectOption: (groupName: string, value: string) => void;
  options: Record<string, string>;
  optionGroups: ProductOptionGroup[];
  product: Product | null;
  productName: string;
  submitDisabled: boolean;
  submitting: boolean;
  t: ProductListTranslate;
  variants: ProductVariant[];
  bundleInfo: ReturnType<typeof getBundleInfo>;
  missingOption?: ProductOptionGroup;
  invalidSelection: boolean;
  price: number;
  selectedVariant?: ProductVariant;
};

export type ProductListPreviewModalProps = {
  formatMoney: (value?: number | null) => string;
  onClose: () => void;
  onPrimary: (event: React.MouseEvent, product: Product, variant?: ProductVariant) => void;
  onStockAlert: (event: React.MouseEvent, product: Product, stockAlerted: boolean) => void;
  onViewDetails: (productId: number) => void;
  onWishlistToggle: (event: React.MouseEvent, product: Product) => void;
  product: Product | null;
  productName: string;
  renderBadges: (product: Product) => Array<{ label: string; color: string }>;
  renderSavingsText: (amount: number) => React.ReactNode;
  stockAlerted: boolean;
  t: ProductListTranslate;
  topCategoryName: string;
  wishlisted: boolean;
};

const ProductListQuickAddOptions: React.FC<{
  language: Language | string;
  onResetOptions: () => void;
  onSelectOption: (groupName: string, value: string) => void;
  optionGroups: ProductOptionGroup[];
  options: Record<string, string>;
  productName: string;
  resetActionLabel: string;
  t: ProductListTranslate;
  variants: ProductVariant[];
}> = ({
  language,
  onResetOptions,
  onSelectOption,
  optionGroups,
  options,
  productName,
  resetActionLabel,
  t,
  variants,
}) => (
  <>
    <span className="product-list__text product-list__text--secondary">{t('pages.productList.quickAddHint')}</span>
    {optionGroups.map((group) => {
      const groupLabel = getLocalizedOptionLabel(group.name, language);
      const quickAddOptionLabel = `${groupLabel}: ${productName || t('pages.productList.quickAdd')}`;
      return (
        <ShopSelect
          key={group.name}
          placeholder={groupLabel}
          value={options[group.name] || undefined}
          ariaLabel={quickAddOptionLabel}
          title={quickAddOptionLabel}
          onChange={(value) => { if (value) onSelectOption(group.name, value); }}
          options={group.values.map((value) => ({
            value,
            label: getLocalizedOptionLabel(value, language),
            disabled: !optionValueIsCompatible(variants, options, group.name, value),
          }))}
          className="product-list__quickAddSelect"
          popupClassName="shop-mobile-popup-layer product-list__quickAddPopup"
          popupZIndex={10020}
        />
      );
    })}
    {Object.keys(options).length > 0 && (
      <ShopButton
        type="link"
        onClick={onResetOptions}
        className="product-list__quickAddReset"
        aria-label={resetActionLabel}
        title={resetActionLabel}
      >
        {t('common.reset')}
      </ShopButton>
    )}
  </>
);

/** Quick-add option/variant modal for product list conversion path. */
export const ProductListQuickAddModal: React.FC<ProductListQuickAddModalProps> = ({
  bundleInfo,
  formatMoney,
  invalidSelection,
  language,
  missingOption,
  onClose,
  onOk,
  onResetOptions,
  onSelectOption,
  optionGroups,
  options,
  price,
  product,
  productName,
  selectedVariant,
  submitDisabled,
  submitting,
  t,
  variants,
}) => {
  const submitActionLabel = `${t('pages.productList.addToCart')}: ${productName || t('pages.productList.quickAdd')}`;
  const [mode, setMode] = useState<'once' | 'bundle'>('once');
  const bundle = mode === 'bundle' ? bundleInfo : null;
  const units = selectedVariant?.stock ?? product?.stock;
  const stock = product && bundle ? getBundleStock(product, units) : units;
  const unavailable = invalidSelection || (stock !== undefined && stock <= 0);
  const resetActionLabel = `${t('common.reset')}: ${productName || t('pages.productList.quickAdd')}`;
  const title = product
    ? t('pages.productList.quickAddTitle', { name: productName })
    : t('pages.productList.quickAdd');

  return (
    <ShopModal
      title={title}
      open={!!product}
      onClose={() => {
        if (submitting) return;
        onClose();
      }}
      onOk={() => onOk(bundle ? 'bundle' : 'once')}
      okText={t('pages.productList.addToCart')}
      cancelText={t('common.cancel')}
      okButtonProps={{
        disabled: submitDisabled || unavailable || submitting,
        loading: submitting,
        'aria-label': submitActionLabel,
        title: submitActionLabel,
      }}
      cancelButtonProps={{
        disabled: submitting,
        'aria-label': `${t('common.cancel')}: ${submitActionLabel}`,
        title: `${t('common.cancel')}: ${submitActionLabel}`,
      }}
      rootClassName="product-list__quickAddModalRoot"
      className="profile-mobile-safe-modal product-list__quickAddModal"
      closeLabel={t('common.close', { defaultValue: 'Close' })}
      ariaLabel={title}
    >
      <div className="product-list__quickAddContent">
        {bundleInfo && (
          <ShopSegmented
            block
            ariaLabel={t('pages.productDetail.purchaseMode')}
            value={mode}
            onChange={(value) => setMode(value === 'bundle' ? 'bundle' : 'once')}
            options={[
              { value: 'once', label: t('pages.productDetail.oneTimePurchase'), disabled: submitting },
              { value: 'bundle', label: t('bundle.bundleDeal'), disabled: submitting },
            ]}
          />
        )}
        {bundle && (
          <>
            <span className="product-list__text product-list__text--secondary">{t('bundle.includes')}</span>
            <div className="product-list__chipRow">
              {bundle.items.map((item, index) => (
                <ShopTag key={`${index}-${item.name}`}>
                  {item.name} <span className="commerce-quantity">x{item.quantity || 1}</span>
                </ShopTag>
              ))}
            </div>
          </>
        )}
        {optionGroups.length > 0 && (
            <ProductListQuickAddOptions
              language={language}
              onResetOptions={onResetOptions}
              onSelectOption={onSelectOption}
              optionGroups={optionGroups}
              options={options}
              productName={productName}
              resetActionLabel={resetActionLabel}
              t={t}
              variants={variants}
            />
        )}
        <div role="status" className="product-list__quickAddSummary">
            {missingOption ? (
              <span className="product-list__text product-list__text--secondary">
                {t('pages.productList.quickAddCompleteOptions', {
                  option: getLocalizedOptionLabel(missingOption.name, language),
                })}
              </span>
            ) : unavailable ? (
              <span className="product-list__text product-list__text--danger">
                {t(invalidSelection ? 'pages.productList.quickAddUnavailable' : 'pages.productDetail.insufficientStock')}
              </span>
            ) : (
              <span className="product-list__text product-list__text--success">
                {t(optionGroups.length ? 'pages.productList.quickAddSelectionReady' : 'pages.productList.quickAddNoOptions')}
              </span>
            )}
            <span className="product-list__text">
              {t('pages.productList.quickAddPrice')}: <strong className="commerce-money">{formatMoney(bundle?.price ?? price)}</strong>
            </span>
            {!missingOption && !invalidSelection && stock !== undefined && (
              <span className="product-list__text product-list__text--secondary">
                {t('pages.productDetail.stock')}: {stock}
              </span>
            )}
        </div>
      </div>
    </ShopModal>
  );
};

/** Lightweight product preview modal for product list discovery. */
export const ProductListPreviewModal: React.FC<ProductListPreviewModalProps> = ({
  formatMoney,
  onClose,
  onPrimary,
  onStockAlert,
  onViewDetails,
  onWishlistToggle,
  product,
  productName,
  renderBadges,
  renderSavingsText,
  stockAlerted,
  t,
  topCategoryName,
  wishlisted,
}) => {
  const [selectedVariantIndex, setSelectedVariantIndex] = useState<number | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);

  useEffect(() => {
    setSelectedVariantIndex(null);
    setActiveImageIndex(0);
  }, [product?.id]);

  const variants = useMemo(() => (product ? getProductVariants(product) : []), [product]);
  const selectedVariant = selectedVariantIndex !== null && selectedVariantIndex >= 0 && selectedVariantIndex < variants.length
    ? variants[selectedVariantIndex]
    : null;
  const { visibleVariants, overflowCount: overflowVariantCount } = useMemo(
    () => getVisibleVariantSwatches(variants, 6),
    [variants],
  );

  const previewImages = useMemo(() => {
    if (!product) return [] as string[];
    const rawCandidates: string[] = [];
    if (selectedVariant?.imageUrl) {
      rawCandidates.push(selectedVariant.imageUrl);
    }
    if (product.imageUrl) {
      rawCandidates.push(product.imageUrl);
    }
    if (Array.isArray(product.images)) {
      for (const img of product.images) {
        if (typeof img === 'string' && img.trim()) {
          rawCandidates.push(img.trim());
        }
      }
    }
    const resolved = rawCandidates
      .map((item) => resolveApiAssetUrl(item, ''))
      .filter((item): item is string => Boolean(item) && item !== productImageFallback);
    const unique = Array.from(new Set(resolved)).slice(0, 6);
    if (unique.length === 0) {
      return [resolveProductPrimaryImage(product)];
    }
    return unique;
  }, [product, selectedVariant]);

  useEffect(() => {
    setActiveImageIndex(0);
  }, [selectedVariantIndex]);

  const safeImageIndex = previewImages.length > 0
    ? Math.min(Math.max(activeImageIndex, 0), previewImages.length - 1)
    : 0;
  const activePreviewImage = previewImages[safeImageIndex] || (product ? resolveProductPrimaryImage(product) : productImageFallback);
  const effectivePrice = selectedVariant?.price ?? (product ? getPrice(product) : 0);
  const effectiveStock = selectedVariant?.stock ?? product?.stock;
  const effectiveSoldOut = effectiveStock !== undefined
    ? effectiveStock <= 0
    : (product ? isProductSoldOut(product) : false);
  const effectiveSavings = Math.max(0, (product?.originalPrice ?? 0) - effectivePrice);
  const discount = selectedVariant
    ? variantDiscountPercent(product?.originalPrice, effectivePrice)
    : (product ? getDiscountPercent(product) : 0);
  const selectedVariantLabel = selectedVariant && selectedVariantIndex !== null
    ? resolveVariantSwatchLabel(selectedVariant, selectedVariantIndex)
    : '';
  const quickAddWithPreviewSelection = product && !hasPendingPurchaseChoice(product, Boolean(selectedVariant));
  const primaryLabel = product
    ? quickAddWithPreviewSelection ? t('pages.productList.quickAdd') : t('pages.productList.chooseOptionsAction')
    : '';
  const primaryActionLabel = product ? `${primaryLabel}: ${productName}` : '';
  const stockAlertActionLabel = product
    ? `${stockAlerted ? t('pages.stockAlerts.remove') : t('pages.stockAlerts.notifyMe')}: ${productName}`
    : '';
  const viewActionLabel = product ? `${t('pages.productList.viewDetails')}: ${productName}` : '';
  const wishlistActionLabel = product
    ? `${wishlisted ? t('pages.productDetail.favorited') : t('pages.productDetail.favorite')}: ${productName}`
    : '';
  const ratingValue = product ? Math.max(0, Math.min(5, Number(product.averageRating || 0))) : 0;
  const ratingSummary = product
    ? hasReviewSignal(product)
      ? t('pages.productList.positiveRate', {
        rate: Math.round(product.positiveRate || 0).toString(),
        count: product.reviewCount || 0,
      })
      : t('pages.productList.noReviewsYet')
    : '';
  const ratingLabel = product
    ? `${t('pages.productDetail.rating')}: ${ratingValue.toFixed(1)} / 5, ${ratingSummary}`
    : '';

  return (
    <ShopModal
      title={null}
      open={!!product}
      footer={null}
      onClose={onClose}
      width={860}
      rootClassName="product-list__previewModalRoot"
      className="profile-mobile-safe-modal product-list__previewModal"
      closeLabel={t('common.close', { defaultValue: 'Close' })}
      ariaLabel={productName || t('pages.productList.quickPreview')}
    >
      {product ? (
        <div className="product-list__preview">
          <div className="product-list__previewMedia">
            <div className="product-list__previewStage">
              <img
                alt={productName}
                src={getOptimizedImageUrl(activePreviewImage, 720)}
                srcSet={buildResponsiveImageSrcSet(activePreviewImage, [360, 520, 720, 960])}
                sizes="(max-width: 720px) 100vw, 420px"
                onError={(event) => {
                  if (event.currentTarget.src !== productImageFallback) {
                    event.currentTarget.removeAttribute('srcset');
                    event.currentTarget.src = productImageFallback;
                  }
                }}
              />
              {discount > 0 ? (
                <span className="product-list__previewDiscount">
                  -{discount}%
                </span>
              ) : null}
              {previewImages.length > 1 ? (
                <span className="product-list__previewCount" aria-live="polite">
                  {safeImageIndex + 1} / {previewImages.length}
                </span>
              ) : null}
            </div>
            {previewImages.length > 1 ? (
              <div
                className="product-list__previewThumbs"
                role="list"
                aria-label={`${productName} ${t('common.image')}`}
              >
                {previewImages.map((thumbSrc, thumbIdx) => {
                  const thumbLabel = t('pages.productDetail.imageThumb', {
                    index: thumbIdx + 1,
                    total: previewImages.length,
                    name: productName,
                  });
                  const isActiveThumb = thumbIdx === safeImageIndex;
                  return (
                    <button
                      key={`${thumbSrc}-${thumbIdx}`}
                      type="button"
                      role="listitem"
                      className={`product-list__previewThumbBtn${isActiveThumb ? ' product-list__previewThumbBtn--active' : ''}`}
                      aria-pressed={isActiveThumb}
                      aria-label={thumbLabel}
                      title={thumbLabel}
                      onClick={() => setActiveImageIndex(thumbIdx)}
                    >
                      <img
                        src={getOptimizedImageUrl(thumbSrc, 144)}
                        alt=""
                        aria-hidden="true"
                        width={56}
                        height={56}
                        onError={(event) => {
                          if (event.currentTarget.src !== productImageFallback) {
                            event.currentTarget.src = productImageFallback;
                          }
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
          <div className="product-list__previewBody">
            <div className="product-list__previewBadges">
              {renderBadges(selectedVariant ? { ...product, discount, effectiveDiscountPercent: discount } : product).slice(0, 4).map((badge) => (
                <ShopTag key={badge.label} color={badge.color}>{badge.label}</ShopTag>
              ))}
            </div>
            <span className="product-list__text product-list__text--secondary product-list__previewBrand">
              {product.brand || topCategoryName}
            </span>
            <h2>{productName}</h2>
            <div className="product-list__previewRating" aria-label={ratingLabel} title={ratingLabel}>
              <ShopRate
                disabled
                allowHalf
                value={ratingValue}
                ariaLabel={`${Number(ratingValue || 0).toFixed(1)}`}
              />
              <span className="product-list__text product-list__text--secondary">{ratingSummary}</span>
            </div>
            <span className="product-list__text product-list__previewDescription">
              {product.description || t('pages.productList.previewNoDescription')}
            </span>
            <div className="product-list__previewPrice">
              <strong className="commerce-money">{formatMoney(effectivePrice)}</strong>
              {product.originalPrice && product.originalPrice > effectivePrice ? (
                <span className="product-list__text product-list__text--delete commerce-money">
                  {formatMoney(product.originalPrice)}
                </span>
              ) : null}
            </div>
            {visibleVariants.length > 0 ? (
              <div className="product-list__previewVariants">
                <span className="product-list__previewVariantsLabel">
                  {selectedVariantLabel
                    ? t('pages.productList.previewVariantSelected', { variant: selectedVariantLabel })
                    : t('pages.productList.previewVariants')}
                </span>
                <div
                  className="product-list__previewVariantList"
                  role="group"
                  aria-label={t('pages.productList.previewVariants')}
                >
                  {visibleVariants.map((variant, variantIdx) => {
                    const variantLabel = resolveVariantSwatchLabel(variant, variantIdx);
                    const swatchColor = resolveVariantSwatchColor(variant);
                    const isSelected = selectedVariantIndex === variantIdx;
                    const variantAria = t('pages.productList.selectVariantAria', { variant: variantLabel });
                    return (
                      <button
                        key={`${product.id}-preview-variant-${variant.sku || variantIdx}`}
                        type="button"
                        className={`product-list__previewVariantBtn${isSelected ? ' product-list__previewVariantBtn--active' : ''}`}
                        aria-pressed={isSelected}
                        aria-label={variantAria}
                        title={variantLabel}
                        onClick={() => setSelectedVariantIndex((current) => (current === variantIdx ? null : variantIdx))}
                      >
                        {swatchColor ? (
                          <span
                            className="product-list__previewVariantDot"
                            style={{ backgroundColor: swatchColor }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span>{variantLabel}</span>
                      </button>
                    );
                  })}
                  {overflowVariantCount > 0 ? (
                    <button
                      type="button"
                      className="product-list__previewVariantMore"
                      onClick={() => onViewDetails(product.id)}
                    >
                      {t('pages.productList.moreVariants', { count: overflowVariantCount })}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
            <div className="product-list__previewSignals">
              <span>
                {effectiveSoldOut
                  ? t('pages.productList.previewSoldOut')
                  : effectiveStock !== undefined
                    ? t('pages.productList.previewStockReady', { count: effectiveStock })
                    : t('pages.productList.cardStockReady')}
              </span>
              <span>
                {hasReviewSignal(product)
                  ? t('pages.productList.positiveRate', {
                    rate: Math.round(product.positiveRate || 0).toString(),
                    count: product.reviewCount || 0,
                  })
                  : t('pages.productList.noReviewsYet')}
              </span>
              {effectiveSavings > 0 ? (
                <span>{renderSavingsText(effectiveSavings)}</span>
              ) : null}
            </div>
            <div className="product-list__previewActions">
              {effectiveSoldOut ? (
                <ShopButton
                  icon={<ShopIcon path={SI.bell} />}
                  aria-pressed={stockAlerted}
                  aria-label={stockAlertActionLabel}
                  title={stockAlertActionLabel}
                  onClick={(event) => onStockAlert(event, product, stockAlerted)}
                >
                  {stockAlerted ? t('pages.stockAlerts.remove') : t('pages.stockAlerts.notifyMe')}
                </ShopButton>
              ) : (
                <ShopButton
                  type="primary"
                  icon={<ShopIcon path={SI.cart} />}
                  aria-label={primaryActionLabel}
                  title={primaryActionLabel}
                  onClick={(event) => onPrimary(event, product, selectedVariant ?? undefined)}
                >
                  {primaryLabel}
                </ShopButton>
              )}
              <ShopButton
                aria-label={viewActionLabel}
                title={viewActionLabel}
                onClick={() => onViewDetails(product.id)}
              >
                {t('pages.productList.viewDetails')}
              </ShopButton>
              <ShopButton
                icon={wishlisted ? <ShopIcon path={SI.heartFill} /> : <ShopIcon path={SI.heart} />}
                aria-pressed={wishlisted}
                aria-label={wishlistActionLabel}
                title={wishlistActionLabel}
                onClick={(event) => onWishlistToggle(event, product)}
              >
                {wishlisted ? t('pages.productDetail.favorited') : t('pages.productDetail.favorite')}
              </ShopButton>
            </div>
          </div>
        </div>
      ) : null}
    </ShopModal>
  );
};

export type ProductListModalsProps = {
  formatMoney: (value?: number | null) => string;
  language: Language | string;
  onClosePreview: () => void;
  onCloseQuickAdd: () => void;
  onPreviewPrimary: (event: React.MouseEvent, product: Product, initialOptions?: Record<string, string>) => void;
  onQuickAddOk: ProductListQuickAddModalProps['onOk'];
  onResetQuickAddOptions: () => void;
  onSelectQuickAddOption: (groupName: string, value: string) => void;
  onStockAlert: (event: React.MouseEvent, product: Product, stockAlerted: boolean) => void;
  onViewDetails: (productId: number) => void;
  onWishlistToggle: (event: React.MouseEvent, product: Product) => void;
  previewProduct: Product | null;
  previewProductName: string;
  previewStockAlerted: boolean;
  previewWishlisted: boolean;
  quickAddBundleInfo: ReturnType<typeof getBundleInfo>;
  quickAddInvalidSelection: boolean;
  quickAddMissingOption?: ProductOptionGroup;
  quickAddOptionGroups: ProductOptionGroup[];
  quickAddOptions: Record<string, string>;
  quickAddPrice: number;
  quickAddProduct: Product | null;
  quickAddProductName: string;
  quickAddSubmitDisabled: boolean;
  quickAddSubmitting: boolean;
  quickAddVariant?: ProductVariant;
  quickAddVariants: ProductVariant[];
  renderBadges: (product: Product) => Array<{ label: string; color: string }>;
  renderSavingsText: (amount: number) => React.ReactNode;
  t: ProductListTranslate;
  topCategoryName: string;
};

/** Product list conversion modals: quick-add + lightweight preview. */
export const ProductListModals: React.FC<ProductListModalsProps> = (props) => (
  <>
    <ProductListQuickAddModal
      key={props.quickAddProduct?.id ?? 'closed'}
      bundleInfo={props.quickAddBundleInfo}
      formatMoney={props.formatMoney}
      invalidSelection={props.quickAddInvalidSelection}
      language={props.language}
      missingOption={props.quickAddMissingOption}
      onClose={props.onCloseQuickAdd}
      onOk={props.onQuickAddOk}
      onResetOptions={props.onResetQuickAddOptions}
      onSelectOption={props.onSelectQuickAddOption}
      optionGroups={props.quickAddOptionGroups}
      options={props.quickAddOptions}
      price={props.quickAddPrice}
      product={props.quickAddProduct}
      productName={props.quickAddProductName}
      selectedVariant={props.quickAddVariant}
      submitDisabled={props.quickAddSubmitDisabled}
      submitting={props.quickAddSubmitting}
      t={props.t}
      variants={props.quickAddVariants}
    />
    <ProductListPreviewModal
      formatMoney={props.formatMoney}
      onClose={props.onClosePreview}
      onPrimary={(event, product, variant) => props.onPreviewPrimary(event, product, variant?.options)}
      onStockAlert={props.onStockAlert}
      onViewDetails={props.onViewDetails}
      onWishlistToggle={props.onWishlistToggle}
      product={props.previewProduct}
      productName={props.previewProductName}
      renderBadges={props.renderBadges}
      renderSavingsText={props.renderSavingsText}
      stockAlerted={props.previewStockAlerted}
      t={props.t}
      topCategoryName={props.topCategoryName}
      wishlisted={props.previewWishlisted}
    />
  </>
);

/** Derive quick-add presentation state from product + selected options. */
export const deriveProductListQuickAddState = (
  product: Product | null,
  options: Record<string, string>,
) => {
  const optionGroups = getProductOptionGroups(product);
  const variants = getProductVariants(product);
  const bundleInfo = getBundleInfo(product);
  const selectedVariant = variants.length
    ? variants.find((variant) =>
      Object.entries(variant.options || {}).every(([key, value]) => options[key] === value),
    )
    : undefined;
  const price = selectedVariant?.price ?? (product ? getPrice(product) : 0);
  const missingOption = optionGroups.find((group) => !options[group.name]);
  const invalidSelection = variants.length > 0 && !missingOption && !selectedVariant;
  return {
    optionGroups,
    variants,
    bundleInfo,
    selectedVariant,
    price,
    missingOption,
    invalidSelection,
    submitDisabled: Boolean(missingOption || invalidSelection),
  };
};

export default ProductListModals;
