import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PetProfile, ProductPublic as Product, ProductVariant } from '../types';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import { getOptimizedImageUrl, buildResponsiveImageSrcSet } from '../utils/mediaAssets';
import { productImageFallback } from '../utils/productMedia';
import { getLowStockCount } from '../utils/conversionConfig';
import { getProductVariants } from '../utils/productOptions';
import { assessProductForPet, type PetFitReasonCode } from '../utils/petFit';
import '../styles/pet-domain.css';
import {
  MAX_CARD_VARIANT_SWATCHES,
  buildVariantQueryParam,
  getVisibleVariantSwatches,
  resolveVariantSwatchColor,
  resolveVariantSwatchLabel,
} from '../utils/variantSwatches';
import {
  type ProductListCardProps,
  type ProductListTranslate,
  buildProductListBadges,
  eagerImagePriorityProps,
  getPrice,
  getSavingsAmount,
  hasReviewSignal,
  isBestValueProduct,
  isProductSoldOut,
  isQuickAddReady,
  lazyImagePriorityProps,
  productListImageSizes,
  resolveProductListImage,
  resolveProductPrimaryImage,
} from './productListHelpers';

const preselectedQuickAddOptionsByProduct = new WeakMap<Product, Record<string, string>>();

export const ProductListActivePetContext = React.createContext<PetProfile | null>(null);

const PET_SPECIES_MATCHERS: Record<string, { latin: RegExp; cjk?: RegExp }> = {
  DOG: {
    latin: /\b(dog|dogs|puppy|puppies|canine|hound|perro|perros|cachorro|cachorros)\b/i,
    cjk: /狗|犬|汪/,
  },
  CAT: {
    latin: /\b(cat|cats|kitten|kittens|feline|litter|scratcher|gato|gatos|gatito|gatitos)\b/i,
    cjk: /猫|喵/,
  },
  SMALL_PET: {
    latin: /\b(small\s+pet|hamster|rabbit|bunny|guinea|ferret|chinchilla|conejo|roedor)\b/i,
    cjk: /小宠|仓鼠|兔|龙猫|豚鼠/,
  },
  BIRD: {
    latin: /\b(bird|birds|parrot|parakeet|cockatiel|ave|aves|pajaro|loro)\b/i,
    cjk: /鸟|鹦鹉/,
  },
  FISH: {
    latin: /\b(fish|aquarium|tank|pez|peces|acuario)\b/i,
    cjk: /鱼|水族/,
  },
  REPTILE: {
    latin: /\b(reptile|turtle|lizard|gecko|terrarium|reptil|tortuga)\b/i,
    cjk: /爬宠|龟|蜥蜴/,
  },
};

export const doesProductFitPet = (product: Product, pet?: PetProfile | null): boolean => {
  const petName = String(pet?.name || '').trim();
  if (!pet || !petName) return false;
  return assessProductForPet(product, pet).fits;
};

export const consumePreselectedQuickAddOptions = (product: Product): Record<string, string> | null => {
  const options = preselectedQuickAddOptionsByProduct.get(product) || null;
  if (options) {
    preselectedQuickAddOptionsByProduct.delete(product);
  }
  return options;
};

export const ProductListConfidenceStrip: React.FC<{
  activePet?: PetProfile | null;
  product: Product;
  selectedVariant?: ProductVariant | null;
  t: ProductListTranslate;
}> = ({ activePet = null, product, selectedVariant = null, t }) => {
  const effectiveStock = selectedVariant?.stock ?? product.stock;
  const soldOut = effectiveStock !== undefined ? effectiveStock <= 0 : isProductSoldOut(product);
  const quickReady = !soldOut && (Boolean(selectedVariant) || isQuickAddReady(product));
  const lowStock = getLowStockCount(effectiveStock);
  const activePetName = String(activePet?.name || '').trim();
  const petFit = activePetName ? assessProductForPet(product, activePet) : null;
  const primaryReason: PetFitReasonCode | undefined = petFit?.cautions[0] ?? petFit?.reasons[0];
  return (
    <div className="product-list__confidenceStrip">
      {petFit && petFit.status !== 'neutral' ? (
        petFit.fits ? (
          <span
            className="product-list__confidencePill product-list__confidencePill--petFit"
            data-fits-pet-badge="true"
            title={primaryReason ? t(`petDomain.reasons.${primaryReason}`) : undefined}
          >
            <ShopIcon path={SI.heart} aria-hidden="true" />
            {petFit.status === 'great'
              ? t('petDomain.fitGreat', { pet: activePetName })
              : t('pages.productList.fitsPetBadge', { pet: activePetName })}
          </span>
        ) : (
          <span
            className="pet-fit-pill pet-fit-pill--caution"
            data-pet-fit-caution="true"
            title={primaryReason ? t(`petDomain.reasons.${primaryReason}`) : undefined}
          >
            <ShopIcon path={SI.alert} aria-hidden="true" />
            {t('petDomain.fitCaution', { pet: activePetName })}
          </span>
        )
      ) : null}
      {petFit && primaryReason && petFit.status !== 'neutral' ? (
        <span className={`pet-fit-reasonChip${petFit.cautions.length > 0 ? ' pet-fit-reasonChip--caution' : ''}`}>
          {t(`petDomain.reasons.${primaryReason}`)}
        </span>
      ) : null}
      {!soldOut && (
        <span className={`product-list__confidencePill${quickReady ? ' product-list__confidencePill--ready' : ''}`}>
          <ShopIcon path={SI.check} />
          {quickReady ? t('pages.productList.cardQuickReady') : t('pages.productList.cardOptionsNeeded')}
        </span>
      )}
      {lowStock !== null && (
        <span className="product-list__confidencePill product-list__confidencePill--alert">
          <ShopIcon path={SI.fire} />
          {t('pages.productList.cardLowStock', { count: lowStock })}
        </span>
      )}
      {lowStock === null && !soldOut && (
        <span className="product-list__confidencePill product-list__confidencePill--trust">
          <ShopIcon path={SI.check} />
          {t('pages.productList.cardReturnReady')}
        </span>
      )}
    </div>
  );
};

export const ProductListCard = React.memo(({
  activePet: activePetProp,
  product,
  index,
  currentPage,
  productName,
  viewMode = 'grid',
  wishlisted,
  stockAlerted,
  compared,
  t,
  formatMoney,
  renderSavingsText,
  onPrefetch,
  onPreview,
  onQuickAdd,
  onStockAlert,
  onWishlistToggle,
  onCompare,
}: ProductListCardProps & { activePet?: PetProfile | null }) => {
  const contextActivePet = useContext(ProductListActivePetContext);
  const activePet = activePetProp !== undefined ? activePetProp : contextActivePet;
  const [selectedVariantIndex, setSelectedVariantIndex] = useState<number | null>(null);
  useEffect(() => {
    setSelectedVariantIndex(null);
  }, [product.id]);

  const variants = useMemo(() => getProductVariants(product), [product]);
  const selectedVariant = selectedVariantIndex !== null && selectedVariantIndex >= 0 && selectedVariantIndex < variants.length
    ? variants[selectedVariantIndex]
    : null;
  const { visibleVariants, overflowCount: overflowVariantCount } = getVisibleVariantSwatches(variants, MAX_CARD_VARIANT_SWATCHES);

  const isListView = viewMode === 'list';
  const baseImageUrl = resolveProductPrimaryImage(product);
  const imageUrl = selectedVariant?.imageUrl
    ? resolveProductListImage(selectedVariant.imageUrl)
    : baseImageUrl;
  const secondaryImageUrl = useMemo(() => {
    if (selectedVariant) return '';
    const rawSecond = Array.isArray(product.images) ? product.images[1] : undefined;
    const trimmed = typeof rawSecond === 'string' ? rawSecond.trim() : '';
    if (!trimmed) return '';
    const resolved = resolveProductListImage(trimmed);
    if (!resolved || resolved === imageUrl || resolved === productImageFallback) return '';
    return resolved;
  }, [imageUrl, product.images, selectedVariant]);

  const displayedPrice = selectedVariant?.price ?? getPrice(product);
  const effectiveSavingsAmount = selectedVariant
    ? Math.max(0, Number(product.originalPrice || 0) - displayedPrice)
    : getSavingsAmount(product);
  const priorityImage = currentPage === 1 && index < 4;
  const viewDetailsActionLabel = `${t('pages.productList.viewDetails')}: ${productName}`;
  const previewActionLabel = `${t('pages.productList.quickPreview')}: ${productName}`;
  const wishlistActionLabel = `${wishlisted ? t('pages.productDetail.favorited') : t('pages.productDetail.favorite')}: ${productName}`;
  const compareActionLabel = `${compared ? t('pages.productList.viewCompare') : t('pages.productList.compare')}: ${productName}`;
  const variantQueryParam = selectedVariant ? buildVariantQueryParam(selectedVariant) : '';
  const productDetailPath = variantQueryParam
    ? `/products/${product.id}?variant=${encodeURIComponent(variantQueryParam)}`
    : `/products/${product.id}`;
  const effectiveStock = selectedVariant?.stock ?? product.stock;
  const soldOut = effectiveStock !== undefined ? effectiveStock <= 0 : isProductSoldOut(product);
  const quickAddReady = !soldOut && (Boolean(selectedVariant) || isQuickAddReady(product));
  const quickAddLabel = quickAddReady ? t('pages.productList.quickAdd') : t('pages.productList.chooseOptionsAction');
  const quickAddActionLabel = `${quickAddLabel}: ${productName}`;
  const stockAlertActionLabel = `${stockAlerted ? t('pages.stockAlerts.remove') : t('pages.stockAlerts.notifyMe')}: ${productName}`;

  const handleCardQuickAdd = (event: React.MouseEvent) => {
    if (!selectedVariant) {
      onQuickAdd(event, product);
      return;
    }
    const variantTarget: Product = {
      ...product,
      price: selectedVariant.price,
      effectivePrice: selectedVariant.price,
      stock: selectedVariant.stock ?? product.stock,
      imageUrl: selectedVariant.imageUrl || product.imageUrl,
    };
    preselectedQuickAddOptionsByProduct.set(variantTarget, { ...selectedVariant.options });
    onQuickAdd(event, variantTarget);
  };

  return (
    <div className="product-list__gridItem">
      <article
        className="product-list__card"
        data-view-mode={viewMode}
        data-has-secondary-image={secondaryImageUrl ? 'true' : undefined}
        onMouseEnter={() => onPrefetch(product.id)}
        onFocus={() => onPrefetch(product.id)}
      >
        <div className="product-list__cover">
          <div className="product-list__imageWrap">
            <Link
              to={productDetailPath}
              className="product-list__imageButton"
              aria-label={viewDetailsActionLabel}
              title={viewDetailsActionLabel}
            >
              <img
                alt={productName}
                src={getOptimizedImageUrl(imageUrl, priorityImage ? 520 : 360)}
                srcSet={buildResponsiveImageSrcSet(imageUrl, [240, 360, 520, 720])}
                sizes={productListImageSizes}
                className="product-list__image product-list__image--primary"
                width={520}
                height={480}
                loading={priorityImage ? 'eager' : 'lazy'}
                decoding="async"
                {...(priorityImage ? eagerImagePriorityProps : lazyImagePriorityProps)}
                onError={(event) => {
                  if (event.currentTarget.src !== productImageFallback) {
                    event.currentTarget.removeAttribute('srcset');
                    event.currentTarget.src = productImageFallback;
                  }
                }}
              />
              {secondaryImageUrl ? (
                <img
                  alt=""
                  aria-hidden="true"
                  src={getOptimizedImageUrl(secondaryImageUrl, priorityImage ? 520 : 360)}
                  srcSet={buildResponsiveImageSrcSet(secondaryImageUrl, [240, 360, 520, 720])}
                  sizes={productListImageSizes}
                  className="product-list__image product-list__image--secondary"
                  width={520}
                  height={480}
                  loading="lazy"
                  decoding="async"
                  onError={(event) => {
                    event.currentTarget.style.display = 'none';
                  }}
                />
              ) : null}
              <span className="product-list__badges" aria-label={t('pages.productList.productBadges')}>
                {buildProductListBadges(product, t).slice(0, 3).map((badge) => <ShopTag key={badge.label} color={badge.color}>{badge.label}</ShopTag>)}
              </span>
              {soldOut && (
                <span className="product-list__soldOut">
                  {t('pages.productList.soldOut')}
                </span>
              )}
            </Link>
            <div className="product-list__imageOverlay">
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.search} />}
                className="product-list__previewTrigger"
                aria-label={previewActionLabel}
                title={previewActionLabel}
                onClick={(event) => onPreview(event, product)}
              >
                {t('pages.productList.quickPreview')}
              </ShopButton>
            </div>
          </div>
        </div>
        <div className="product-list__body">
          <div className="product-list__metaTitle">
            <Link
              to={productDetailPath}
              className="product-list__titleLink"
              aria-label={viewDetailsActionLabel}
              title={viewDetailsActionLabel}
            >
              <span className="product-list__text product-list__text--ellipsis" title={productName}>{productName}</span>
            </Link>
          </div>
          <div className="product-list__metaDescription">
            <div className="product-list__priceLine">
              <span className="product-list__currentPrice commerce-money">{formatMoney(displayedPrice)}</span>
              {product.originalPrice && product.originalPrice > displayedPrice && (
                <span className="product-list__text product-list__text--delete product-list__text--secondary product-list__originalPrice commerce-money">{formatMoney(product.originalPrice)}</span>
              )}
              {product.activeLimitedTimeDiscount && <ShopTag color="red" className="product-list__priceTag">{t('pages.keywords.deal')}</ShopTag>}
            </div>
            {visibleVariants.length > 0 ? (
              <div
                className="product-list__variantSwatches"
                role="group"
                aria-label={productName}
                data-card-variant-swatches="true"
              >
                {visibleVariants.map((variant, variantIndex) => {
                  const variantLabel = resolveVariantSwatchLabel(variant, variantIndex);
                  const swatchColor = resolveVariantSwatchColor(variant);
                  const isSelected = selectedVariantIndex === variantIndex;
                  const swatchAriaLabel = t('pages.productList.selectVariantAria', { variant: variantLabel });
                  return (
                    <button
                      key={`${product.id}-variant-${variant.sku || variantIndex}`}
                      type="button"
                      className={`product-list__variantSwatch${isSelected ? ' product-list__variantSwatch--active' : ''}`}
                      aria-pressed={isSelected}
                      aria-label={swatchAriaLabel}
                      title={variantLabel}
                      data-card-variant-swatch={variantLabel}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedVariantIndex((current) => (current === variantIndex ? null : variantIndex));
                      }}
                    >
                      {swatchColor ? (
                        <span
                          className="product-list__variantDot"
                          style={{ backgroundColor: swatchColor }}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className="product-list__variantText">{variantLabel}</span>
                    </button>
                  );
                })}
                {overflowVariantCount > 0 ? (
                  <Link
                    to={productDetailPath}
                    className="product-list__variantMore"
                    aria-label={viewDetailsActionLabel}
                    title={viewDetailsActionLabel}
                    data-card-variant-overflow="true"
                  >
                    {t('pages.productList.moreVariants', { count: overflowVariantCount })}
                  </Link>
                ) : null}
              </div>
            ) : null}
            {isBestValueProduct(product) && effectiveSavingsAmount > 0 ? (
              <div className="product-list__valueLine">
                <span className="product-list__text product-list__text--success">
                  {renderSavingsText(effectiveSavingsAmount)}
                </span>
              </div>
            ) : null}
            <div className="product-list__ratingLine">
              <span className={`product-list__text ${hasReviewSignal(product) ? 'product-list__text--secondary' : 'product-list__newReviewSignal'}`}>
                {hasReviewSignal(product)
                  ? t('pages.productList.positiveRate', { rate: Math.round(product.positiveRate || 0).toString(), count: product.reviewCount || 0 })
                  : t('pages.productList.noReviewsYet')}
              </span>
            </div>
            <div className="product-list__metaRow">
              {product.brand && <span className="product-list__text product-list__text--secondary product-list__brand">{product.brand}</span>}
              {isListView ? (
                <ShopTag color={soldOut ? 'red' : 'green'}>
                  {soldOut ? t('pages.productList.outOfStockBadge') : t('pages.productList.inStockBadge')}
                </ShopTag>
              ) : null}
            </div>
            {isListView && product.description ? (
              <p className="product-list__listDescription">{product.description}</p>
            ) : null}
            <ProductListConfidenceStrip activePet={activePet} product={product} selectedVariant={selectedVariant} t={t} />
          </div>
        </div>
        <div className="product-list__actions" role="group" aria-label={productName}>
          <div className="product-list__actionItem product-list__actionItem--primary">
            {soldOut ? (
              <ShopButton
                icon={<ShopIcon path={SI.bell} />}
                size="small"
                className="product-list__actionButton product-list__alertButton"
                aria-pressed={stockAlerted}
                aria-label={stockAlertActionLabel}
                title={stockAlertActionLabel}
                onClick={(event) => onStockAlert(event, product, stockAlerted)}
              >
                <span className="product-list__actionLabel">
                  {stockAlerted ? t('pages.stockAlerts.remove') : t('pages.stockAlerts.notifyMe')}
                </span>
              </ShopButton>
            ) : (
              <ShopButton
                type="primary"
                icon={<ShopIcon path={SI.cart} />}
                size="small"
                className="product-list__actionButton"
                aria-label={quickAddActionLabel}
                title={quickAddActionLabel}
                onClick={handleCardQuickAdd}
              >
                <span className="product-list__actionLabel">
                  {quickAddLabel}
                </span>
              </ShopButton>
            )}
          </div>
          <div className="product-list__actionItem">
            <ShopButton
              icon={wishlisted ? <ShopIcon path={SI.heartFill} /> : <ShopIcon path={SI.heart} />}
              size="small"
              className={wishlisted
                ? 'product-list__actionButton product-list__actionButton--compact product-list__favoriteButton product-list__favoriteButton--active'
                : 'product-list__actionButton product-list__actionButton--compact product-list__favoriteButton'}
              aria-pressed={wishlisted}
              aria-label={wishlistActionLabel}
              title={wishlistActionLabel}
              onClick={(event) => onWishlistToggle(event, product)}
            >
              <span className="product-list__actionLabel">
                {wishlisted ? t('pages.productDetail.favorited') : t('pages.productDetail.favorite')}
              </span>
            </ShopButton>
          </div>
          <div className="product-list__actionItem">
            <ShopButton
              icon={<ShopIcon path={SI.barChart} />}
              size="small"
              className="product-list__actionButton product-list__actionButton--compact"
              aria-label={compareActionLabel}
              title={compareActionLabel}
              onClick={(event) => onCompare(event, product)}
            >
              <span className="product-list__actionLabel">
                {compared ? t('pages.productList.viewCompare') : t('pages.productList.compare')}
              </span>
            </ShopButton>
          </div>
        </div>
      </article>
    </div>
  );
});

ProductListCard.displayName = 'ProductListCard';

