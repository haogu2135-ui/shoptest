import React, { useEffect, useMemo, useState } from 'react';
import { ShopIcon, SI } from './ShopIcon';
import { Link } from 'react-router-dom';
import type { ProductPublic as Product, ProductVariant } from '../types';
import type { TranslateFn } from '../i18n';
import { getProductVariants, needsOptionSelection } from '../utils/productOptions';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl, imageFallbacks, resolveApiAssetUrl } from '../utils/mediaAssets';
import { reportNonBlockingError } from '../utils/nonBlockingError';

const productTileImageSizes = '(max-width: 575px) 50vw, (max-width: 991px) 33vw, 17vw';
const discoveryTileImageSizes = '(max-width: 575px) 50vw, (max-width: 991px) 33vw, 25vw';
const productImageFallback = imageFallbacks.product;
const MAX_HOME_CARD_VARIANT_SWATCHES = 4;

const HOME_SWATCH_COLOR_MAP: Record<string, string> = {
  black: '#1f2937',
  negro: '#1f2937',
  黑: '#1f2937',
  黑色: '#1f2937',
  white: '#f8fafc',
  blanco: '#f8fafc',
  白: '#f8fafc',
  白色: '#f8fafc',
  blue: '#2563eb',
  azul: '#2563eb',
  蓝: '#2563eb',
  蓝色: '#2563eb',
  navy: '#1e3a8a',
  red: '#dc2626',
  rojo: '#dc2626',
  红: '#dc2626',
  红色: '#dc2626',
  pink: '#ec4899',
  rosa: '#ec4899',
  粉: '#ec4899',
  粉色: '#ec4899',
  green: '#16a34a',
  verde: '#16a34a',
  绿: '#16a34a',
  绿色: '#16a34a',
  yellow: '#eab308',
  amarillo: '#eab308',
  黄: '#eab308',
  黄色: '#eab308',
  orange: '#ea580c',
  naranja: '#ea580c',
  橙: '#ea580c',
  purple: '#9333ea',
  morado: '#9333ea',
  紫: '#9333ea',
  brown: '#92400e',
  cafe: '#92400e',
  café: '#92400e',
  marron: '#92400e',
  棕: '#92400e',
  beige: '#d6c7b2',
  gray: '#6b7280',
  grey: '#6b7280',
  gris: '#6b7280',
  灰: '#6b7280',
  teal: '#0d9488',
  gold: '#d97706',
  silver: '#9ca3af',
  cream: '#fef3c7',
  coral: '#fb7185',
  mint: '#34d399',
  khaki: '#c2b280',
};

const resolveHomeVariantLabel = (variant: ProductVariant, fallbackIndex: number): string => {
  const values = Object.values(variant.options || {}).map((item) => String(item || '').trim()).filter(Boolean);
  if (values.length > 0) return values.join(' / ');
  if (variant.sku) return variant.sku;
  return `#${fallbackIndex + 1}`;
};

const resolveHomeVariantColor = (variant: ProductVariant): string | null => {
  for (const [key, rawValue] of Object.entries(variant.options || {})) {
    const normalizedValue = String(rawValue || '').trim().toLowerCase();
    if (!normalizedValue) continue;
    if (HOME_SWATCH_COLOR_MAP[normalizedValue]) {
      return HOME_SWATCH_COLOR_MAP[normalizedValue];
    }
    if (/color|colour|颜色|色/i.test(key)) {
      for (const [token, hex] of Object.entries(HOME_SWATCH_COLOR_MAP)) {
        if (normalizedValue.includes(token)) return hex;
      }
    }
  }
  return null;
};

const buildHomeVariantQueryParam = (variant: ProductVariant): string => {
  if (variant.sku && variant.sku.trim()) return variant.sku.trim();
  return Object.entries(variant.options || {})
    .map(([key, value]) => `${key}=${value}`)
    .join(',');
};

const parseImageList = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    reportNonBlockingError('HomeProductCard.parseImageList', error);
    return [];
  }
};

const resolveProductAssetImage = (imageUrl: string, fallback = '') => resolveApiAssetUrl(imageUrl, fallback);

const normalizeProductImages = (product: Product, _index: number) => {
  const rawImages = parseImageList(product.images);
  const images = [product.imageUrl, ...rawImages]
    .map((image) => String(image || '').trim())
    .filter(Boolean)
    .map((image) => resolveProductAssetImage(image))
    .filter(Boolean);
  return Array.from(new Set([...images, productImageFallback].filter(Boolean))).slice(0, 6);
};

const applyProductImageFallback = (event: React.SyntheticEvent<HTMLImageElement>, fallback: string) => {
  if (event.currentTarget.src !== fallback) {
    event.currentTarget.removeAttribute('srcset');
    event.currentTarget.src = fallback;
  }
};

const getHomeProductPrice = (product: Product) => product.effectivePrice ?? product.price;

const getHomeProductDiscountPercent = (product: Product) => product.effectiveDiscountPercent || product.discount || 0;

type HomeProductCardModel = {
  productName: string;
  primaryImage: string;
  secondaryImage: string | null;
  fallbackImage: string;
  imageWidth: number;
  imageWidths: number[];
  imageSizes: string;
  price: number;
  originalPrice: number | null;
  discountPercent: number;
  savingsAmount: number;
  isSoldOut: boolean;
  quickAddReady: boolean;
  stockCount?: number;
  lowStockCount: number | null;
  ratingText: string | null;
  hasPositiveSignal: boolean;
  positiveRate: number;
};

const buildHomeProductCardModel = (
  product: Product,
  index: number,
  compact: boolean,
  productName: string,
  selectedVariant: ProductVariant | null = null,
): HomeProductCardModel => {
  const images = normalizeProductImages(product, index);
  const rawGalleryImages = parseImageList(product.images);
  const resolvedVariantImage = selectedVariant?.imageUrl
    ? resolveProductAssetImage(selectedVariant.imageUrl)
    : '';
  const primaryImage = resolvedVariantImage || images[0];
  const rawSecondGallery = typeof rawGalleryImages[1] === 'string' ? rawGalleryImages[1].trim() : '';
  const resolvedSecondary = !selectedVariant && rawSecondGallery
    ? resolveProductAssetImage(rawSecondGallery)
    : '';
  const secondaryImage = resolvedSecondary && resolvedSecondary !== primaryImage && resolvedSecondary !== productImageFallback
    ? resolvedSecondary
    : null;
  const price = selectedVariant?.price ?? getHomeProductPrice(product);
  const originalPrice = typeof product.originalPrice === 'number' && product.originalPrice > price
    ? product.originalPrice
    : null;
  const stockCount = selectedVariant?.stock ?? product.stock;
  const ratingValue = product.averageRating;
  const hasRatingSignal = typeof ratingValue === 'number' && ratingValue > 0;
  const positiveRate = Math.round(product.positiveRate || 0);

  return {
    productName,
    primaryImage,
    secondaryImage,
    fallbackImage: images[images.length - 1],
    imageWidth: compact ? 360 : 520,
    imageWidths: compact ? [180, 240, 360, 520] : [240, 360, 520, 720],
    imageSizes: compact ? productTileImageSizes : discoveryTileImageSizes,
    price,
    originalPrice,
    discountPercent: getHomeProductDiscountPercent(product),
    savingsAmount: originalPrice ? Math.max(0, originalPrice - price) : 0,
    isSoldOut: stockCount !== undefined && stockCount <= 0,
    quickAddReady: stockCount === undefined || stockCount > 0 ? !needsOptionSelection(product) : false,
    stockCount,
    lowStockCount: stockCount !== undefined && stockCount > 0 && stockCount <= 5 ? stockCount : null,
    ratingText: hasRatingSignal ? ratingValue.toFixed(1) : null,
    hasPositiveSignal: positiveRate > 0 && (product.reviewCount || 0) > 0,
    positiveRate,
  };
};

export type HomeProductCardProps = {
  product: Product;
  index: number;
  sectionLabel: string;
  compact?: boolean;
  viewedAt?: number;
  t: TranslateFn;
  formatPrice: (value: number) => string;
  formatViewedAt: (value: number) => string;
  prefetchProduct: (productId: number) => void;
  openProduct: (productId: number) => void;
  handleQuickAddToCart: (event: React.MouseEvent, product: Product) => void;
  handleQuickWishlist: (event: React.MouseEvent, product: Product) => void;
  wishlistedProductIds: Set<number>;
  /** First above-the-fold tile(s) for commercial LCP. */
  priority?: boolean;
};

const HomeProductCard: React.FC<HomeProductCardProps> = ({
  product,
  index,
  compact = false,
  viewedAt,
  sectionLabel,
  t,
  formatPrice,
  formatViewedAt,
  prefetchProduct,
  openProduct: _openProduct,
  handleQuickAddToCart,
  handleQuickWishlist,
  wishlistedProductIds,
  priority = false,
}) => {
  const [selectedVariantIndex, setSelectedVariantIndex] = useState<number | null>(null);
  useEffect(() => {
    setSelectedVariantIndex(null);
  }, [product.id]);

  const variants = useMemo(() => getProductVariants(product), [product]);
  const selectedVariant = selectedVariantIndex !== null && selectedVariantIndex >= 0 && selectedVariantIndex < variants.length
    ? variants[selectedVariantIndex]
    : null;
  const visibleVariants = variants.slice(0, MAX_HOME_CARD_VARIANT_SWATCHES);
  const overflowVariantCount = Math.max(0, variants.length - MAX_HOME_CARD_VARIANT_SWATCHES);

  const fallbackName = t('pages.profile.productFallback', { id: product.id });
  const productName = (product.name || '').trim() || fallbackName;
  const card = buildHomeProductCardModel(product, index, compact, productName, selectedVariant);
  const isWishlisted = wishlistedProductIds.has(product.id);
  const stockBadgeText = card.stockCount !== undefined && card.stockCount > 0
    ? t('home.stockAvailable', { count: card.stockCount })
    : t('home.inStock');
  const tileContextLabel = `${sectionLabel} #${index + 1}`;
  const imageViewActionLabel = `${t('pages.productList.viewDetails')}: ${card.productName} - image - ${tileContextLabel}`;
  const titleViewActionLabel = `${t('pages.productList.viewDetails')}: ${card.productName} - ${tileContextLabel}`;
  const variantQueryParam = selectedVariant ? buildHomeVariantQueryParam(selectedVariant) : '';
  const productDetailPath = variantQueryParam
    ? `/products/${product.id}?variant=${encodeURIComponent(variantQueryParam)}`
    : `/products/${product.id}`;
  const cartActionLabel = card.isSoldOut
    ? `${t('pages.productList.soldOut')}: ${card.productName}`
    : `${t('pages.productList.addToCart')}: ${card.productName}`;
  const wishlistActionLabel = `${isWishlisted ? t('pages.productDetail.favorited') : t('pages.productDetail.favorite')}: ${card.productName}`;
  const quickAddProductTarget: Product = selectedVariant
    ? {
        ...product,
        price: selectedVariant.price,
        effectivePrice: selectedVariant.price,
        stock: selectedVariant.stock ?? product.stock,
        imageUrl: selectedVariant.imageUrl || product.imageUrl,
      }
    : product;

  return (
    <article
      className={[
        'shopee-product',
        compact ? 'shopee-product--compact' : '',
        card.isSoldOut ? 'shopee-product--soldOut' : '',
      ].filter(Boolean).join(' ')}
      data-has-secondary-image={card.secondaryImage ? 'true' : undefined}
      onMouseEnter={() => prefetchProduct(product.id)}
      onFocus={() => prefetchProduct(product.id)}
    >
      <span className="shopee-product__imageWrap">
        <Link
          to={productDetailPath}
          className="shopee-product__imageButton"
          aria-label={imageViewActionLabel}
          title={imageViewActionLabel}
        >
          <img
            src={getOptimizedImageUrl(card.primaryImage, card.imageWidth)}
            srcSet={buildResponsiveImageSrcSet(card.primaryImage, card.imageWidths)}
            sizes={card.imageSizes}
            alt={card.productName}
            className="shopee-product__image shopee-product__image--primary"
            width={card.imageWidth}
            height={card.imageWidth}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            {...({ fetchpriority: priority ? 'high' : 'auto' } as React.ImgHTMLAttributes<HTMLImageElement>)}
            onError={(event) => applyProductImageFallback(event, card.fallbackImage)}
          />
          {card.secondaryImage ? (
            <img
              src={getOptimizedImageUrl(card.secondaryImage, card.imageWidth)}
              srcSet={buildResponsiveImageSrcSet(card.secondaryImage, card.imageWidths)}
              sizes={card.imageSizes}
              alt=""
              aria-hidden="true"
              className="shopee-product__image shopee-product__image--secondary"
              width={card.imageWidth}
              height={card.imageWidth}
              loading="lazy"
              decoding="async"
              onError={(event) => {
                event.currentTarget.style.display = 'none';
              }}
            />
          ) : null}
          {!card.isSoldOut && card.discountPercent > 0 ? (
            <span className="shopee-product__discount">-{card.discountPercent}%</span>
          ) : null}
          {!card.isSoldOut && product.isFeatured ? <span className="shopee-product__mall">{t('common.mall')}</span> : null}
          {card.isSoldOut ? <span className="shopee-product__soldOut">{t('pages.productList.soldOut')}</span> : null}
        </Link>
        <span className="shopee-product__quickActions">
          <button
            type="button"
            aria-label={cartActionLabel}
            title={cartActionLabel}
            aria-disabled={card.isSoldOut}
            disabled={card.isSoldOut}
            onClick={(event) => handleQuickAddToCart(event, quickAddProductTarget)}
          >
            <ShopIcon path={SI.cart} />
          </button>
          <button
            type="button"
            aria-label={wishlistActionLabel}
            title={wishlistActionLabel}
            className={isWishlisted ? 'shopee-product__quickAction--favorite shopee-product__quickAction--favoriteActive' : 'shopee-product__quickAction--favorite'}
            onClick={(event) => handleQuickWishlist(event, product)}
          >
            {isWishlisted ? <ShopIcon path={SI.heartFill} /> : <ShopIcon path={SI.heart} />}
          </button>
        </span>
      </span>
      <span className="shopee-product__body">
        <Link
          to={productDetailPath}
          className="shopee-product__name"
          aria-label={titleViewActionLabel}
          title={titleViewActionLabel}
        >
          {card.productName}
        </Link>
        <span
          className="shopee-product__socialProof"
          data-home-card-social={card.ratingText || card.hasPositiveSignal || product.reviewCount ? 'ready' : 'empty'}
          aria-hidden={!(card.ratingText || card.hasPositiveSignal || product.reviewCount) || undefined}
        >
          {card.ratingText ? (
            <span className="shopee-product__rating">
              <ShopIcon path={SI.star} /> {card.ratingText}
            </span>
          ) : null}
          {card.hasPositiveSignal ? (
            <span className="shopee-product__reviewCount">
              {t('pages.productList.positiveRate', { rate: card.positiveRate, count: product.reviewCount || 0 })}
            </span>
          ) : product.reviewCount ? (
            <span className="shopee-product__reviewCount">
              {product.reviewCount} {t('home.sold')}
            </span>
          ) : null}
        </span>
        <span className="shopee-product__meta">
          <span className="shopee-product__price commerce-money">{formatPrice(card.price)}</span>
          {!compact && !card.isSoldOut && card.lowStockCount === null ? (
            <span className="shopee-product__stockBadge shopee-product__stockBadge--ok">
              {stockBadgeText}
            </span>
          ) : null}
        </span>
        <span
          className={card.originalPrice !== null ? 'shopee-product__original commerce-money' : 'shopee-product__original shopee-product__original--empty'}
          data-home-card-original={card.originalPrice !== null ? 'ready' : 'empty'}
          aria-hidden={card.originalPrice === null || undefined}
        >
          {card.originalPrice !== null ? formatPrice(card.originalPrice) : ' '}
        </span>
        {visibleVariants.length > 0 ? (
          <span
            className="shopee-product__variantSwatches"
            role="group"
            aria-label={card.productName}
            data-home-card-variant-swatches="true"
          >
            {visibleVariants.map((variant, variantIndex) => {
              const variantLabel = resolveHomeVariantLabel(variant, variantIndex);
              const swatchColor = resolveHomeVariantColor(variant);
              const isSelected = selectedVariantIndex === variantIndex;
              const swatchAriaLabel = t('pages.productList.selectVariantAria', { variant: variantLabel });
              return (
                <button
                  key={`${product.id}-home-variant-${variant.sku || variantIndex}`}
                  type="button"
                  className={`shopee-product__variantSwatch${isSelected ? ' shopee-product__variantSwatch--active' : ''}`}
                  aria-pressed={isSelected}
                  aria-label={swatchAriaLabel}
                  title={variantLabel}
                  data-home-card-variant-swatch={variantLabel}
                  onClick={(event) => {
                    event.stopPropagation();
                    setSelectedVariantIndex((current) => (current === variantIndex ? null : variantIndex));
                  }}
                >
                  {swatchColor ? (
                    <span
                      className="shopee-product__variantDot"
                      style={{ backgroundColor: swatchColor }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="shopee-product__variantText">{variantLabel}</span>
                </button>
              );
            })}
            {overflowVariantCount > 0 ? (
              <Link
                to={productDetailPath}
                className="shopee-product__variantMore"
                aria-label={titleViewActionLabel}
                title={titleViewActionLabel}
                data-home-card-variant-overflow="true"
              >
                {t('pages.productList.moreVariants', { count: overflowVariantCount })}
              </Link>
            ) : null}
          </span>
        ) : null}
        <span
          className="shopee-product__signalRow"
          data-home-card-signal={card.isSoldOut ? 'sold-out' : 'ready'}
        >
          {card.isSoldOut ? (
            <span className="shopee-product__signal shopee-product__signal--urgent">
              <ShopIcon path={SI.fire} />
              {t('pages.productList.soldOut')}
            </span>
          ) : card.lowStockCount !== null ? (
            <span className="shopee-product__signal shopee-product__signal--urgent">
              <ShopIcon path={SI.fire} />
              {t('pages.productList.cardLowStock', { count: card.lowStockCount })}
            </span>
          ) : !card.quickAddReady ? (
            <span className="shopee-product__signal shopee-product__signal--ready">
              <ShopIcon path={SI.checkCircle} />
              {t('pages.productList.cardOptionsNeeded')}
            </span>
          ) : card.savingsAmount > 0 ? (
            <span className="shopee-product__signal shopee-product__signal--deal">
              <ShopIcon path={SI.fire} />
              {t('pages.productList.bestValueSavings', { amount: formatPrice(card.savingsAmount) })}
            </span>
          ) : (
            <span className="shopee-product__signal shopee-product__signal--ready">
              <ShopIcon path={SI.checkCircle} />
              {t('pages.productList.cardQuickReady')}
            </span>
          )}
        </span>
        <span
          className={viewedAt ? 'shopee-product__lastViewed' : 'shopee-product__lastViewed shopee-product__lastViewed--empty'}
          data-home-card-viewed={viewedAt ? 'ready' : 'empty'}
          aria-hidden={!viewedAt || undefined}
        >
          {viewedAt ? t('home.viewedAt', { time: formatViewedAt(viewedAt) }) : ' '}
        </span>
      </span>
    </article>
  );
};

const MemoizedHomeProductCard = React.memo(HomeProductCard);
MemoizedHomeProductCard.displayName = 'HomeProductCard';

export default MemoizedHomeProductCard;
