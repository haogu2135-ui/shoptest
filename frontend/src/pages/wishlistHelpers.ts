import type { WishlistItem } from '../types';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';

export const WISHLIST_LOGIN_REQUIRED_MESSAGE_KEY = 'wishlist-login-required';
export const wishlistImageFallback = productImageFallback;
export const resolveWishlistImage = resolveProductImage;

export type WishlistTranslate = (key: string, params?: Record<string, string | number>) => string;

export const isPurchasable = (item: WishlistItem) => {
  if (item.inStock === false) return false;
  return (item.productStatus || 'ACTIVE') === 'ACTIVE' && (item.stock === undefined || item.stock > 0);
};

export const getWishlistCurrentPrice = (item: WishlistItem) =>
  Number(item.effectivePrice ?? item.productPrice ?? 0);

export const getWishlistOriginalPrice = (item: WishlistItem) => {
  const original = Number(item.originalPrice);
  const current = getWishlistCurrentPrice(item);
  return Number.isFinite(original) && original > current ? original : undefined;
};

export const getWishlistDiscountPercent = (item: WishlistItem) => {
  const explicitDiscount = Number(item.discount);
  if (Number.isFinite(explicitDiscount) && explicitDiscount > 0) {
    return Math.round(explicitDiscount);
  }
  const original = getWishlistOriginalPrice(item);
  const current = getWishlistCurrentPrice(item);
  if (original !== undefined && original > 0 && current < original) {
    return Math.max(1, Math.round(((original - current) / original) * 100));
  }
  return 0;
};

export const getWishlistSavings = (item: WishlistItem) => {
  const original = getWishlistOriginalPrice(item);
  const current = getWishlistCurrentPrice(item);
  return original !== undefined ? Math.max(0, Number((original - current).toFixed(2))) : 0;
};

export const isWishlistOnSale = (item: WishlistItem) =>
  isPurchasable(item) && (getWishlistOriginalPrice(item) !== undefined || getWishlistDiscountPercent(item) > 0);

export const getLowStockCount = (item: WishlistItem) =>
  item.stock !== undefined && item.stock > 0 && item.stock <= 5 ? item.stock : undefined;

export type WishlistGroups = {
  directAddItems: WishlistItem[];
  optionItems: WishlistItem[];
  lowStockItems: WishlistItem[];
  onSaleItems: WishlistItem[];
  unavailableItems: WishlistItem[];
  readyValue: number;
  totalSavings: number;
};

export const groupWishlistItems = (items: WishlistItem[]): WishlistGroups => {
  const directAddItems: WishlistItem[] = [];
  const optionItems: WishlistItem[] = [];
  const lowStockItems: WishlistItem[] = [];
  const onSaleItems: WishlistItem[] = [];
  const unavailableItems: WishlistItem[] = [];
  let readyValue = 0;
  let totalSavings = 0;

  items.forEach((item) => {
    const purchasable = isPurchasable(item);
    if (!purchasable) {
      unavailableItems.push(item);
      return;
    }
    if (getLowStockCount(item) !== undefined) lowStockItems.push(item);
    if (isWishlistOnSale(item)) {
      onSaleItems.push(item);
      totalSavings += getWishlistSavings(item);
    }
    if (item.requiresSelection) {
      optionItems.push(item);
    } else {
      directAddItems.push(item);
      readyValue += getWishlistCurrentPrice(item);
    }
  });

  return {
    directAddItems,
    optionItems,
    lowStockItems,
    onSaleItems,
    unavailableItems,
    readyValue,
    totalSavings: Number(totalSavings.toFixed(2)),
  };
};

export const scoreWishlistItem = (item: WishlistItem) => {
  const lowStockBoost = getLowStockCount(item) !== undefined ? 48 : 0;
  const saleBoost = isWishlistOnSale(item) ? 18 : 0;
  const readyBoost = item.requiresSelection ? 12 : 36;
  const priceBoost = Math.min(getWishlistCurrentPrice(item), 120) / 4;
  return lowStockBoost + saleBoost + readyBoost + priceBoost;
};

export const pickFeaturedWishlistItem = (items: WishlistItem[]) => {
  let featured: WishlistItem | undefined;
  let featuredScore = Number.NEGATIVE_INFINITY;
  items.forEach((item) => {
    if (!isPurchasable(item)) return;
    const score = scoreWishlistItem(item);
    if (!featured || score > featuredScore) {
      featured = item;
      featuredScore = score;
    }
  });
  return featured;
};

export type WishlistStats = {
  optionCount: number;
  lowStockCount: number;
  onSaleCount: number;
  unavailableCount: number;
  readyValue: number;
  totalSavings: number;
};

export const toWishlistStats = (groups: WishlistGroups): WishlistStats => ({
  optionCount: groups.optionItems.length,
  lowStockCount: groups.lowStockItems.length,
  onSaleCount: groups.onSaleItems.length,
  unavailableCount: groups.unavailableItems.length,
  readyValue: groups.readyValue,
  totalSavings: groups.totalSavings,
});

export type WishlistRecoveryIntent = 'add-all' | 'resolve-options' | 'browse';
export type WishlistNextActionIntent = 'add-all' | 'resolve-options' | 'view-featured' | 'browse-personalized';

export type WishlistRecoveryActionDescriptor = {
  label: string;
  intent: WishlistRecoveryIntent;
};

export type WishlistNextActionDescriptor = {
  tone: 'ready' | 'options' | 'urgent' | 'browse';
  title: string;
  text: string;
  label: string;
  intent: WishlistNextActionIntent;
  featuredProductId?: number;
};

export const buildWishlistRecoveryText = (params: {
  t: WishlistTranslate;
  directAddCount: number;
  optionCount: number;
  unavailableCount: number;
}) => {
  if (params.directAddCount > 0) {
    return params.t('pages.wishlist.recoveryDirectText', { count: params.directAddCount });
  }
  if (params.optionCount > 0) {
    return params.t('pages.wishlist.recoveryOptionsText', { count: params.optionCount });
  }
  if (params.unavailableCount > 0) {
    return params.t('pages.wishlist.recoveryUnavailableText');
  }
  return params.t('pages.wishlist.recoveryBrowseText');
};

export const resolveWishlistRecoveryActionDescriptor = (params: {
  t: WishlistTranslate;
  directAddCount: number;
  optionCount: number;
}): WishlistRecoveryActionDescriptor => {
  if (params.directAddCount > 0) {
    return { label: params.t('pages.wishlist.addAllToCart'), intent: 'add-all' };
  }
  if (params.optionCount > 0) {
    return { label: params.t('pages.wishlist.resolveOptions'), intent: 'resolve-options' };
  }
  return { label: params.t('pages.wishlist.browse'), intent: 'browse' };
};

export const resolveWishlistNextActionDescriptor = (params: {
  t: WishlistTranslate;
  directAddCount: number;
  readyValueLabel: string;
  optionCount: number;
  lowStockCount: number;
  featuredName?: string;
  featuredProductId?: number;
}): WishlistNextActionDescriptor => {
  if (params.directAddCount > 0) {
    return {
      tone: 'ready',
      title: params.t('pages.wishlist.nextActionReadyTitle'),
      text: params.t('pages.wishlist.nextActionReadyText', {
        count: params.directAddCount,
        amount: params.readyValueLabel,
      }),
      label: params.t('pages.wishlist.addAllToCart'),
      intent: 'add-all',
    };
  }
  if (params.optionCount > 0) {
    return {
      tone: 'options',
      title: params.t('pages.wishlist.nextActionOptionsTitle'),
      text: params.t('pages.wishlist.nextActionOptionsText', { count: params.optionCount }),
      label: params.t('pages.wishlist.resolveOptions'),
      intent: 'resolve-options',
    };
  }
  if (params.lowStockCount > 0 && params.featuredProductId != null && params.featuredName) {
    return {
      tone: 'urgent',
      title: params.t('pages.wishlist.nextActionLowStockTitle'),
      text: params.t('pages.wishlist.nextActionLowStockText', { name: params.featuredName }),
      label: params.t('pages.wishlist.viewBestPick'),
      intent: 'view-featured',
      featuredProductId: params.featuredProductId,
    };
  }
  return {
    tone: 'browse',
    title: params.t('pages.wishlist.nextActionBrowseTitle'),
    text: params.t('pages.wishlist.nextActionBrowseText'),
    label: params.t('pages.wishlist.browsePersonalized'),
    intent: 'browse-personalized',
  };
};

/** Build a11y / CTA labels for Wishlist residual modularization. */
export const buildWishlistActionLabels = (params: {
  t: WishlistTranslate;
  directAddCount: number;
  unavailableCount: number;
  totalCount?: number;
  recoveryActionLabelText: string;
  recoveryText: string;
  nextActionLabel: string;
  nextActionTitle: string;
}) => {
  const {
    t,
    directAddCount,
    unavailableCount,
    totalCount = 0,
    recoveryActionLabelText,
    recoveryText,
    nextActionLabel,
    nextActionTitle,
  } = params;
  return {
    addAllToCartActionLabel: `${t('pages.wishlist.addAllToCart')}: ${directAddCount}`,
    clearUnavailableActionLabel: `${t('pages.cart.clearUnavailable')}: ${unavailableCount}`,
    clearAllActionLabel: `${t('pages.wishlist.clearAll')}: ${totalCount}`,
    recoveryActionLabel: `${recoveryActionLabelText}: ${recoveryText}`,
    wishlistNextActionLabel: `${nextActionLabel}: ${nextActionTitle}`,
    wishlistBrowseActionLabel: t('pages.wishlist.browse'),
  };
};

/** Assemble Wishlist panel prop bag in one pure surface for residual modularization. */
export const buildWishlistPanelProps = <T extends Record<string, unknown>>(props: T): T => props;
