import React from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { CartItem, CartSpecsUpdateResponse, ProductPublic, ProductVariant, UserCoupon } from '../types';
import { getCartQuantityLimit } from '../utils/cartUi';
import { getBundleInfo, getBundleStock } from '../utils/bundle';
import type { ProductOptionGroup } from '../utils/productOptions';
import './cartOptionSummary.css';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopProgress from '../components/ShopProgress';
import { ShopIcon, SI } from '../components/ShopIcon';
import { parseSelectedSpecs } from '../utils/selectedSpecs';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export type CartPaymentReturnBannerProps = {
  cartItemCount: number;
  clearPaymentReturnParams: () => void;
  navigate: NavigateFunction;
  paymentCancelledCheckoutLabel: string;
  paymentCancelledResumeLabel: string;
  paymentCancelledTrackLabel: string;
  paymentReturnOrderNo: string;
  paymentReturnStatus: string;
  t: Translate;
};

/** Commercial payment-return recovery banner for cancelled/failed checkout returns. */
export const CartPaymentReturnBanner: React.FC<CartPaymentReturnBannerProps> = ({
  cartItemCount,
  clearPaymentReturnParams,
  navigate,
  paymentCancelledCheckoutLabel,
  paymentCancelledResumeLabel,
  paymentCancelledTrackLabel,
  paymentReturnOrderNo,
  paymentReturnStatus,
  t,
}) => (
  <ShopAlert
    className="cart-page__paymentReturn"
    type={paymentReturnStatus === 'failed' ? 'error' : 'warning'}
    showIcon
    closable
    role="alert"
    aria-live="assertive"
    onClose={clearPaymentReturnParams}
    message={paymentReturnStatus === 'failed'
      ? t('pages.cart.paymentFailedTitle')
      : t('pages.cart.paymentCancelledTitle')}
    description={paymentReturnOrderNo
      ? t(
        paymentReturnStatus === 'failed'
          ? 'pages.cart.paymentFailedOrderText'
          : 'pages.cart.paymentCancelledOrderText',
        { orderNo: paymentReturnOrderNo },
      )
      : t(
        paymentReturnStatus === 'failed'
          ? 'pages.cart.paymentFailedText'
          : 'pages.cart.paymentCancelledText',
      )}
    action={(
      <div className="cart-page__paymentReturnActions">
        <ShopButton
          type="primary"
          size="small"
          aria-label={paymentCancelledResumeLabel}
          title={paymentCancelledResumeLabel}
          onClick={() => {
            clearPaymentReturnParams();
            navigate(paymentReturnOrderNo
              ? `/profile?tab=orders&orderNo=${encodeURIComponent(paymentReturnOrderNo)}`
              : '/profile?tab=orders');
          }}
        >
          {t('pages.cart.paymentCancelledResume')}
        </ShopButton>
        {paymentReturnOrderNo ? (
          <ShopButton
            size="small"
            aria-label={paymentCancelledTrackLabel}
            title={paymentCancelledTrackLabel}
            onClick={() => {
              clearPaymentReturnParams();
              navigate(`/track-order?orderNo=${encodeURIComponent(paymentReturnOrderNo)}`);
            }}
          >
            {t('pages.cart.paymentCancelledTrack')}
          </ShopButton>
        ) : null}
        {cartItemCount > 0 ? (
          <ShopButton
            size="small"
            aria-label={paymentCancelledCheckoutLabel}
            title={paymentCancelledCheckoutLabel}
            onClick={() => {
              clearPaymentReturnParams();
              navigate('/checkout');
            }}
          >
            {t('pages.cart.checkout')}
          </ShopButton>
        ) : (
          <ShopButton
            size="small"
            aria-label={t('pages.cart.browse')}
            title={t('pages.cart.browse')}
            onClick={() => {
              clearPaymentReturnParams();
              navigate('/products');
            }}
          >
            {t('pages.cart.browse')}
          </ShopButton>
        )}
      </div>
    )}
  />
);

export type CartInlineEmptyPanelProps = {
  emptyBrowseActionLabel: string;
  emptyCouponsActionLabel: string;
  emptyHistoryActionLabel: string;
  emptyPetFinderActionLabel: string;
  navigate: NavigateFunction;
  t: Translate;
};

/** Commercial in-page empty cart multipath panel (when recovery rails remain). */
export const CartInlineEmptyPanel: React.FC<CartInlineEmptyPanelProps> = ({
  emptyBrowseActionLabel,
  emptyCouponsActionLabel,
  emptyHistoryActionLabel,
  emptyPetFinderActionLabel,
  navigate,
  t,
}) => (
  <section className="cart-page__emptyPanel" role="status">
    <div className="cart-page__emptyPanelInner" role="status" aria-live="polite">
      <span className="cart-page__emptyPanelIconWrap" aria-hidden="true">
        <ShopIcon path={SI.shopping} className="cart-page__emptyPanelIcon" />
      </span>
      <div className="cart-page__emptyPanelDescription">{t('pages.cart.empty')}</div>
      <div className="cart-page__emptyPanelActions" data-cart-empty-panel-actions="true">
        <ShopButton type="primary" icon={<ShopIcon path={SI.shopping} />} aria-label={emptyBrowseActionLabel} title={emptyBrowseActionLabel} onClick={() => navigate('/products')}>
          {t('pages.cart.browse')}
        </ShopButton>
        <ShopButton icon={<ShopIcon path={SI.shopping} />} aria-label={emptyCouponsActionLabel} title={emptyCouponsActionLabel} onClick={() => navigate('/coupons')}>
          {t('nav.coupons')}
        </ShopButton>
        <ShopButton icon={<ShopIcon path={SI.shopping} />} aria-label={emptyPetFinderActionLabel} title={emptyPetFinderActionLabel} onClick={() => navigate('/pet-finder')}>
          {t('nav.petFinder')}
        </ShopButton>
        <ShopButton icon={<ShopIcon path={SI.clock} />} aria-label={emptyHistoryActionLabel} title={emptyHistoryActionLabel} onClick={() => navigate('/history')}>
          {t('nav.history')}
        </ShopButton>
      </div>
    </div>
  </section>
);

export const PENDING_CHECKOUT_PROMO_KEY = 'shop:pending-checkout-promo';

export type CartPromoPreviewState = {
  code: string;
  discountAmount: number;
};

export type CartWalletCouponChip = {
  id: number;
  code: string;
  name: string;
};

export const extractTopWalletCouponChips = (
  coupons: UserCoupon[],
  maxCount = 2,
): CartWalletCouponChip[] => {
  if (!Array.isArray(coupons) || coupons.length === 0 || maxCount <= 0) return [];
  const seenCodes = new Set<string>();
  const chips: CartWalletCouponChip[] = [];
  for (const coupon of coupons) {
    const status = String(coupon?.status || '').trim().toUpperCase();
    if (status && status !== 'UNUSED' && status !== 'AVAILABLE') continue;
    const code = String(coupon?.code || '').trim().toUpperCase().slice(0, 64);
    if (!code || seenCodes.has(code)) continue;
    seenCodes.add(code);
    chips.push({
      id: coupon.id,
      code,
      name: String(coupon.couponName || '').trim(),
    });
    if (chips.length >= maxCount) break;
  }
  return chips;
};

export const buildCartSelectionPromoSignature = (
  items: CartItem[],
  total: number,
  freeShippingUnlocked: boolean,
): string => {
  const lineKey = items
    .map((item) => `${item.id}:${item.productId}:${item.quantity}:${item.price}:${item.selectedSpecs || ''}`)
    .join('|');
  return `${lineKey}#${Number(total || 0).toFixed(2)}#${freeShippingUnlocked ? '1' : '0'}`;
};

export const buildNextSelectedSpecsForOptionSwitch = (
  originalSpecs: string | undefined,
  nextOptions: Record<string, string>,
  variantSku?: string,
): string => {
  const parsedOriginal = parseSelectedSpecs(originalSpecs);
  const preservedMeta: Record<string, string> = {};
  for (const key of Object.keys(parsedOriginal)) {
    if (key.startsWith('_') && key !== '_variantSku') {
      preservedMeta[key] = parsedOriginal[key];
    }
  }
  const nextSpecsObj: Record<string, string> = {
    ...nextOptions,
    ...preservedMeta,
    ...(variantSku ? { _variantSku: variantSku } : {}),
  };
  return JSON.stringify(nextSpecsObj);
};

const sameCartOptions = (left: string | undefined, right: string) => {
  if (left === right) return true;
  const current = parseSelectedSpecs(left);
  const next = parseSelectedSpecs(right);
  const keys = Object.keys(current);
  return keys.length > 0 && keys.length === Object.keys(next).length && keys.every(key => current[key] === next[key]);
};

const optionCapacity = (items: CartItem[], source: CartItem, specs: string, stock?: number) => {
  const existing = items.find(row => row.id !== source.id && row.productId === source.productId && sameCartOptions(row.selectedSpecs, specs));
  const limit = stock !== undefined && stock <= 0 ? 0 : getCartQuantityLimit(stock);
  return { existing, limit, quantity: source.quantity + (existing?.quantity || 0) };
};

export const previewCartOption = (items: CartItem[], source: CartItem | null, product: ProductPublic | null,
  groups: ProductOptionGroup[], options: Record<string, string>, variants: ProductVariant[], variant: ProductVariant | null) => {
  if (!source || !product || !groups.length || groups.some(group => !options[group.name]) || (variants.length && !variant)) return null;
  const specs = buildNextSelectedSpecsForOptionSwitch(source.selectedSpecs, options, variant?.sku);
  const isBundle = parseSelectedSpecs(source.selectedSpecs)._purchaseMode === 'bundle';
  const bundle = isBundle ? getBundleInfo(product) : null;
  const unitStock = variant?.stock ?? product.stock;
  const stock = isBundle ? (bundle ? getBundleStock(product, unitStock) : 0) : unitStock;
  const capacity = optionCapacity(items, source, specs, stock);
  return { ...capacity, stock, price: bundle?.price ?? variant?.price ?? product.effectivePrice ?? product.price ?? source.price,
    insufficient: capacity.quantity > capacity.limit };
};

export const CartOptionSummary = ({ preview, formatMoney, t }: {
  preview: ReturnType<typeof previewCartOption>;
  formatMoney: (amount: number) => string;
  t: Translate;
}) => (
  <div className="cart-option-summary" role="status" aria-live="polite" aria-atomic="true">
    {preview && (preview.insufficient ? (
      <p className="cart-option-summary__warning">{t('pages.cart.optionCapacity', { limit: preview.limit, quantity: preview.quantity })}</p>
    ) : <>
      {preview.existing && <p>{t('pages.cart.optionMerge', { count: preview.existing.quantity })}</p>}
      <div className="cart-option-summary__amount">
        <span>{formatMoney(preview.price)} &times; {preview.quantity}</span>
        <strong>{t('common.subtotal')} <span className="commerce-money">{formatMoney(preview.price * preview.quantity)}</span></strong>
      </div>
    </>)}
  </div>
);

const validateOptionSwitch = (items: CartItem[], source: CartItem, specs: string, quantity: number, stock?: number) => {
  const current = items.find(row => row.id === source.id);
  if (!current || current.productId !== source.productId || current.selectedSpecs !== source.selectedSpecs
    || current.quantity !== quantity || quantity !== source.quantity) throw new Error('Cart item changed');
  const capacity = optionCapacity(items, source, specs, stock);
  if (capacity.quantity > capacity.limit) throw new Error('Insufficient stock');
};

export const buildGuestCartOptionSwappedItems = (params: {
  previousGuestItems: CartItem[];
  sourceItem: CartItem;
  nextSelectedSpecs: string;
  targetQuantity: number;
  availableStock?: number;
  nextPrice: number;
  nextImage?: string;
}): CartItem[] => {
  const {
    previousGuestItems,
    sourceItem,
    nextSelectedSpecs,
    targetQuantity,
    availableStock,
    nextPrice,
    nextImage,
  } = params;
  validateOptionSwitch(previousGuestItems, sourceItem, nextSelectedSpecs, targetQuantity, availableStock);
  const nextItems: CartItem[] = [];
  let mergedIntoExisting = false;
  for (const existing of previousGuestItems) {
    if (existing.id === sourceItem.id) continue;
    if (!mergedIntoExisting && existing.productId === sourceItem.productId && sameCartOptions(existing.selectedSpecs, nextSelectedSpecs)) {
      const combinedQty = existing.quantity + targetQuantity;
      nextItems.push({
        ...existing,
        quantity: combinedQty,
        price: nextPrice,
        stock: availableStock,
        imageUrl: nextImage || existing.imageUrl,
      });
      mergedIntoExisting = true;
    } else {
      nextItems.push(existing);
    }
  }
  if (!mergedIntoExisting) {
    const originalIndex = previousGuestItems.findIndex((entry) => entry.id === sourceItem.id);
    const updatedLine: CartItem = {
      ...sourceItem,
      quantity: targetQuantity,
      selectedSpecs: nextSelectedSpecs,
      price: nextPrice,
      stock: availableStock,
      imageUrl: nextImage || sourceItem.imageUrl,
    };
    if (originalIndex >= 0 && originalIndex <= nextItems.length) {
      nextItems.splice(originalIndex, 0, updatedLine);
    } else {
      nextItems.push(updatedLine);
    }
  }
  return nextItems;
};

export type CartOptionSwitchApi = {
  getItems: (userId: number) => Promise<{ data: CartItem[] }>;
  updateSpecs: (
    cartItemId: number,
    selectedSpecs: string | null,
    quantity?: number,
  ) => Promise<{ data?: Partial<CartSpecsUpdateResponse> | null }>;
};

export const executeAuthenticatedOptionSwitch = async (params: {
  api: CartOptionSwitchApi;
  currentItems: CartItem[];
  sourceItem: CartItem;
  nextSelectedSpecs: string;
  targetQuantity: number;
  availableStock?: number;
}): Promise<CartItem[]> => {
  const {
    api,
    currentItems,
    sourceItem,
    nextSelectedSpecs,
    targetQuantity,
    availableStock,
  } = params;
  validateOptionSwitch(currentItems, sourceItem, nextSelectedSpecs, targetQuantity, availableStock);
  const response = await api.updateSpecs(sourceItem.id, nextSelectedSpecs || null, targetQuantity);
  const updatedItems = response?.data?.items;
  if (Array.isArray(updatedItems)) return updatedItems;
  const snapshotRes = await api.getItems(0);
  if (!Array.isArray(snapshotRes?.data)) throw new Error('Missing cart snapshot');
  return snapshotRes.data;
};

export type CartOptionRollbackApi = {
  getItems: (userId: number) => Promise<{ data: CartItem[] }>;
  removeItem: (id: number) => Promise<unknown>;
  updateQuantity: (id: number, quantity: number) => Promise<unknown>;
};

export const rollbackAuthenticatedOptionSwitch = async (params: {
  api: CartOptionRollbackApi;
  sourceItemId: number;
  productId: number;
  nextSelectedSpecs: string;
  preExistingTargetId: number | null;
  preExistingTargetQty: number | null;
}): Promise<CartItem[] | null> => {
  const {
    api,
    sourceItemId,
    productId,
    nextSelectedSpecs,
    preExistingTargetId,
    preExistingTargetQty,
  } = params;
  const rollbackRes = await api.getItems(0);
  const currentItems = Array.isArray(rollbackRes?.data) ? rollbackRes.data : [];
  const targetLine = (preExistingTargetId !== null
    ? currentItems.find((entry) => entry.id === preExistingTargetId)
    : undefined)
    || currentItems.find(
      (entry) => entry.id !== sourceItemId
        && entry.productId === productId
        && (entry.selectedSpecs || '') === nextSelectedSpecs,
    );
  if (!targetLine) {
    return currentItems;
  }
  if (preExistingTargetQty !== null) {
    if (targetLine.quantity !== preExistingTargetQty) {
      await api.updateQuantity(targetLine.id, preExistingTargetQty);
    }
  } else {
    await api.removeItem(targetLine.id);
  }
  const restoredRes = await api.getItems(0);
  return Array.isArray(restoredRes?.data) ? restoredRes.data : null;
};

export type CartOrderSummaryProps = {
  appliedPromoPreview?: CartPromoPreviewState | null;
  checkoutActionLabel: string;
  checkoutBlocked: boolean;
  checkoutSubmitting: boolean;
  estimatedSavings?: number;
  formatMoney: (amount?: number | null) => string;
  freeShippingPercent: number;
  freeShippingStatusTitle: React.ReactNode;
  freeShippingUnlocked: boolean;
  goCheckout: () => void;
  hasStaleCartData: boolean;
  mxnBillingDisclosure?: string | null;
  onApplyPromoCode?: (codeOverride?: string) => void;
  onPromoCodeInputChange?: (value: string) => void;
  onRemovePromoCode?: () => void;
  originalSubtotal?: number;
  promoApplying?: boolean;
  promoCodeInput?: string;
  promoErrorMessage?: string | null;
  selectedTotal: number;
  selectedUnitCount: number;
  t: Translate;
  walletCouponChips?: CartWalletCouponChip[];
  walletCouponsCount?: number;
};

/** Commercial cart order summary: free-shipping progress, savings breakdown, promo preview, total, checkout CTA, trust bar. */
export const CartOrderSummary: React.FC<CartOrderSummaryProps> = ({
  appliedPromoPreview = null,
  checkoutActionLabel,
  checkoutBlocked,
  checkoutSubmitting,
  estimatedSavings = 0,
  formatMoney,
  freeShippingPercent,
  freeShippingStatusTitle,
  freeShippingUnlocked,
  goCheckout,
  hasStaleCartData,
  mxnBillingDisclosure = null,
  onApplyPromoCode,
  onPromoCodeInputChange,
  onRemovePromoCode,
  originalSubtotal,
  promoApplying = false,
  promoCodeInput = '',
  promoErrorMessage = null,
  selectedTotal,
  selectedUnitCount,
  t,
  walletCouponChips = [],
  walletCouponsCount = 0,
}) => {
  const displayOriginalSubtotal = typeof originalSubtotal === 'number' && originalSubtotal > 0
    ? originalSubtotal
    : selectedTotal;
  const promoDiscount = appliedPromoPreview && appliedPromoPreview.discountAmount > 0
    ? Math.min(selectedTotal, appliedPromoPreview.discountAmount)
    : 0;
  const displayFinalTotal = Math.max(0, selectedTotal - promoDiscount);

  return (
  <section className="cart-page__summary" aria-label={t('pages.cart.orderSummary')}>
    <div
      className="cart-page__summaryProgress"
      role="group"
      aria-label={t('pages.cart.freeShippingProgressLabel')}
    >
      <span className="cart-page__text cart-page__text--strong" id="cart-free-shipping-status">
        {freeShippingStatusTitle}
      </span>
      <ShopProgress
        percent={freeShippingPercent}
        showInfo={false}
        strokeColor="#124734"
        aria-labelledby="cart-free-shipping-status"
        format={() => t('pages.cart.freeShippingProgressValue', { percent: freeShippingPercent })}
      />
      <span className="cart-page__srOnly" aria-live="polite">
        {freeShippingUnlocked
          ? t('pages.cart.freeShippingUnlocked')
          : t('pages.cart.freeShippingProgressValue', { percent: freeShippingPercent })}
      </span>
    </div>
    <div className="cart-page__summaryBreakdown" aria-label={t('pages.cart.savingsBreakdownTitle')}>
      <div className="cart-page__summaryBreakdownRow">
        <span>{t('pages.cart.originalSubtotal')}</span>
        <span className="commerce-money">{formatMoney(displayOriginalSubtotal)}</span>
      </div>
      {estimatedSavings > 0 ? (
        <div className="cart-page__summaryBreakdownRow cart-page__summaryBreakdownRow--saving">
          <span>{t('pages.cart.estimatedSavings')}</span>
          <span className="commerce-money">-{formatMoney(estimatedSavings)}</span>
        </div>
      ) : null}
      {appliedPromoPreview && promoDiscount > 0 ? (
        <div className="cart-page__summaryBreakdownRow cart-page__summaryBreakdownRow--saving" data-cart-promo-discount="true">
          <span>{t('pages.cart.promoPreviewApplied', { code: appliedPromoPreview.code, amount: formatMoney(promoDiscount) })}</span>
          <span className="commerce-money">-{formatMoney(promoDiscount)}</span>
        </div>
      ) : null}
      <div className="cart-page__summaryBreakdownRow">
        <span>{t('pages.checkout.shippingFee')}</span>
        <span>
          {freeShippingUnlocked
            ? t('pages.cart.freeShippingUnlocked')
            : t('pages.cart.shippingCalculatedAtCheckout')}
        </span>
      </div>
      {!onApplyPromoCode ? (
        <div className="cart-page__summaryBreakdownRow cart-page__summaryBreakdownRow--promo">
          <span>{t('pages.cart.promoEligibleHint')}</span>
        </div>
      ) : null}
    </div>
    {onApplyPromoCode ? (
      <div className="cart-page__promoPreview" data-cart-promo-preview="true">
        <div className="cart-page__promoPreviewHead">
          <span className="cart-page__promoPreviewLabel">
            <ShopIcon path={SI.gift} aria-hidden="true" />
            <span>{t('pages.cart.promoPreviewLabel')}</span>
          </span>
          {walletCouponsCount > 0 ? (
            <span className="cart-page__promoWalletBadge" data-cart-wallet-coupons="true">
              {t('pages.cart.walletCouponsReady', { count: walletCouponsCount })}
            </span>
          ) : null}
        </div>
        {appliedPromoPreview ? (
          <div className="cart-page__promoApplied" role="status" aria-live="polite" data-cart-promo-applied={appliedPromoPreview.code}>
            <div className="cart-page__promoAppliedCopy">
              <span className="cart-page__promoAppliedText">
                {t('pages.cart.promoPreviewApplied', {
                  code: appliedPromoPreview.code,
                  amount: formatMoney(promoDiscount),
                })}
              </span>
              <span className="cart-page__promoCheckoutHint">{t('pages.cart.promoPreviewCheckoutHint')}</span>
            </div>
            {onRemovePromoCode ? (
              <ShopButton
                size="small"
                type="link"
                onClick={onRemovePromoCode}
                disabled={hasStaleCartData || checkoutSubmitting}
              >
                {t('pages.cart.promoPreviewRemove')}
              </ShopButton>
            ) : null}
          </div>
        ) : (
          <>
            {walletCouponChips.length > 0 ? (
              <div
                className="cart-page__walletChips"
                role="group"
                aria-label={t('pages.cart.walletCouponsReady', { count: walletCouponsCount || walletCouponChips.length })}
                data-cart-wallet-chips="true"
              >
                {walletCouponChips.map((chip) => {
                  const chipLabel = t('pages.cart.walletChipApply', { code: chip.code });
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      className="cart-page__walletChip"
                      data-cart-wallet-chip={chip.code}
                      aria-label={chipLabel}
                      title={chip.name ? `${chipLabel} — ${chip.name}` : chipLabel}
                      disabled={hasStaleCartData || checkoutBlocked || promoApplying}
                      onClick={() => onApplyPromoCode(chip.code)}
                    >
                      <ShopIcon path={SI.gift} aria-hidden="true" />
                      <span>{chipLabel}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
            <form
              className="cart-page__promoForm"
              onSubmit={(event) => {
                event.preventDefault();
                onApplyPromoCode();
              }}
            >
              <input
                type="text"
                className="cart-page__promoInput"
                value={promoCodeInput}
                maxLength={64}
                disabled={hasStaleCartData || checkoutBlocked || promoApplying}
                placeholder={t('pages.cart.promoPreviewPlaceholder')}
                aria-label={t('pages.cart.promoPreviewLabel')}
                onChange={(event) => onPromoCodeInputChange?.(event.target.value)}
              />
              <ShopButton
                size="small"
                type="primary"
                htmlType="submit"
                loading={promoApplying}
                disabled={hasStaleCartData || checkoutBlocked || promoApplying || !promoCodeInput.trim()}
              >
                {t('pages.cart.promoPreviewApply')}
              </ShopButton>
            </form>
          </>
        )}
        {promoErrorMessage ? (
          <p className="cart-page__promoError" role="alert">
            {promoErrorMessage}
          </p>
        ) : null}
      </div>
    ) : null}
    <div className="cart-page__summaryFooter">
      <div>
        <span className="cart-page__text">{t('pages.cart.selectedSummary', { count: selectedUnitCount })}</span>
        <span className="cart-page__text cart-page__total">
          {t('common.total')}: <span className="cart-page__text cart-page__text--strong cart-page__totalAmount commerce-money">{formatMoney(displayFinalTotal)}</span>
        </span>
      </div>
      <ShopButton type="primary" size="large" aria-label={checkoutActionLabel} title={checkoutActionLabel} onClick={goCheckout} disabled={hasStaleCartData || checkoutBlocked || checkoutSubmitting} loading={checkoutSubmitting}>
        {checkoutSubmitting ? t('pages.cart.checkoutSyncing') : t('pages.cart.checkout')}
      </ShopButton>
    </div>
    {mxnBillingDisclosure ? (
      <p className="cart-page__summaryMxnDisclosure" data-cart-summary-mxn-disclosure="true" role="note">
        <ShopIcon path={SI.global} aria-hidden="true" />
        <span>{mxnBillingDisclosure}</span>
      </p>
    ) : null}
    <div className="cart-page__trustBar" aria-label={t('pages.cart.trustTitle')}>
      <div className="cart-page__trustItem">
        <ShopIcon path={SI.lock} aria-hidden="true" />
        <div>
          <span className="cart-page__text cart-page__text--strong">{t('pages.cart.trustSecureTitle')}</span>
          <span className="cart-page__text cart-page__text--secondary">{t('pages.cart.trustSecureText')}</span>
        </div>
      </div>
      <div className="cart-page__trustItem">
        <ShopIcon path={SI.safety} aria-hidden="true" />
        <div>
          <span className="cart-page__text cart-page__text--strong">{t('pages.cart.trustReturnsTitle')}</span>
          <span className="cart-page__text cart-page__text--secondary">{t('pages.cart.trustReturnsText')}</span>
        </div>
      </div>
      <div className="cart-page__trustItem">
        <ShopIcon path={SI.support} aria-hidden="true" />
        <div>
          <span className="cart-page__text cart-page__text--strong">{t('pages.cart.trustSupportTitle')}</span>
          <span className="cart-page__text cart-page__text--secondary">{t('pages.cart.trustSupportText')}</span>
        </div>
      </div>
    </div>
  </section>
  );
};
