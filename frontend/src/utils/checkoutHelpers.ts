import type { ReactNode } from 'react';
import type { Language } from '../i18n';
import type { CartItem, OrderCustomer, PaymentChannel, PaymentCustomer, ProductPublic as Product, UserAddress, UserCoupon, CouponQuote } from '../types';
import { getApiErrorMessage } from './apiError';
import { isValidRegionalPostalCode, normalizeRegionalPostalCode } from './postalCode';
import { getCouponPayablePercent } from './couponCenter';
import { conversionConfig, getDeliveryPromise } from './conversionConfig';
import { filterPaymentChannelsForMarket } from './paymentMethods';
import { isLikelyPhoneNumber, normalizeLikelyPhoneNumber, normalizePhoneNumber } from './phone';
import { getBundleInfo } from './bundle';
import { getLowStockCount } from './conversionConfig';
import { getGiftThreshold, getNearestCartBenefitTarget } from './cartBenefits';
import { deriveCartShippingSummary, getCartLineAmount, roundCartMoney } from './cartUi';
import { reportNonBlockingError } from './nonBlockingError';
import { getLocalStorageItem, getSessionStorageItem, removeSessionStorageItem, setLocalStorageItem, setSessionStorageItem } from './safeStorage';
import { CHECKOUT_PAYMENT_POLL_LOCK_TTL_MS } from './checkoutPaymentPollLock';

export type CheckoutTranslationFn = (key: string, params?: Record<string, string | number>) => string;

type CheckoutCouponErrorLike = {
  message?: unknown;
  code?: unknown;
  response?: {
    status?: unknown;
    data?: {
      code?: unknown;
      error?: unknown;
      message?: unknown;
    };
  };
};

const couponBusinessErrorStatuses = new Set([400, 404, 409, 422]);

const couponErrorMatchers: Array<[RegExp, string]> = [
  [/\b(expired|expire|expiration|outdated)\b/, 'pages.checkout.couponErrorExpired'],
  [/\b(threshold|minimum|min\.?|order\s+amount|amount\s+does\s+not\s+meet|does\s+not\s+meet|not\s+meet|spend\s+more)\b/, 'pages.checkout.couponErrorMinimum'],
  [/\b(already\s+used|has\s+been\s+used|redeemed|used\s+up|usage\s+limit|limit\s+reached)\b/, 'pages.checkout.couponErrorUsed'],
  [/\b(inactive|not\s+active\s+yet|not\s+active|not\s+started|not\s+yet\s+valid)\b/, 'pages.checkout.couponErrorInactive'],
  [/\b(not\s+found|missing|unknown)\b/, 'pages.checkout.couponErrorNotFound'],
  [/\b(out\s+of\s+stock|sold\s+out|no\s+stock|run\s+out|exhausted)\b/, 'pages.checkout.couponErrorOutOfStock'],
  [/\b(not\s+available|unavailable|disabled)\b/, 'pages.checkout.couponErrorUnavailable'],
  [/\b(cannot\s+be\s+used|can't\s+be\s+used|not\s+eligible|ineligible|not\s+applicable|not\s+usable)\b/, 'pages.checkout.couponErrorNotEligible'],
];

/** Commercial checkout: normalize payment expiry / status timestamps for storefront copy. */
export const formatCheckoutDateTime = (value: unknown, dateLocale: string) => {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date || typeof value === 'number' || typeof value === 'string'
    ? new Date(value)
    : null;
  if (!date) return null;
  return Number.isFinite(date.getTime()) ? date.toLocaleString(dateLocale) : null;
};

/** Commercial checkout: map provider coupon failures to localized conversion copy. */
export const getCheckoutCouponErrorMessage = (
  error: unknown,
  fallback: string,
  t: CheckoutTranslationFn,
  language: Language,
) => {
  const apiMessage = getApiErrorMessage(error, fallback, language);
  const errorLike = error as CheckoutCouponErrorLike;
  const status = Number(errorLike.response?.status);
  const hasStatus = Number.isFinite(status);
  const responseData = errorLike.response?.data;
  const shouldMapBusinessError = Boolean(responseData) && (!hasStatus || couponBusinessErrorStatuses.has(status));
  if (!shouldMapBusinessError) {
    return apiMessage;
  }

  const signalParts: string[] = [];
  for (const value of [
    responseData?.code,
    responseData?.error,
    responseData?.message,
    errorLike.code,
    errorLike.message,
  ]) {
    const normalized = String(value || '').trim().toLowerCase();
    if (normalized) signalParts.push(normalized);
  }
  const signal = signalParts.join(' ');

  if (!signal) {
    return apiMessage;
  }

  for (const [matcher, translationKey] of couponErrorMatchers) {
    if (matcher.test(signal)) return t(translationKey);
  }
  return apiMessage;
};

export const isValidCheckoutPostalCode = isValidRegionalPostalCode;

export const normalizeStatusCode = (status?: string) => String(status || '').trim().toUpperCase();

export const checkoutConfirmationKey = (order?: { status?: string; totalAmount?: number | null } | null) => {
  if (!order || !['PENDING_SHIPMENT', 'PAID'].includes(normalizeStatusCode(order.status))) return null;
  return order.totalAmount === 0 ? 'pages.checkout.zeroPayableConfirmed' : 'pages.checkout.paidTitle';
};

export const checkoutPaymentActions = (
  orderStatus?: string,
  payment?: Pick<PaymentCustomer, 'status' | 'expiresAt' | 'paymentUrl'> | null,
) => {
  const order = normalizeStatusCode(orderStatus);
  const status = normalizeStatusCode(payment?.status);
  const canRetry = order === 'PENDING_PAYMENT' && (!payment || ['PENDING', 'EXPIRED', 'FAILED'].includes(status));
  const validWindow = !payment?.expiresAt || Date.parse(payment.expiresAt) > Date.now();
  const canOpen = canRetry && status === 'PENDING' && validWindow && Boolean(payment?.paymentUrl);
  return { canRetry, canOpen };
};

export const toSafeMoney = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
};

export const estimateCouponDiscount = (coupon: UserCoupon, cartTotal: number) => {
  const safeCartTotal = toSafeMoney(cartTotal);
  const threshold = toSafeMoney(coupon.thresholdAmount);
  if (safeCartTotal <= 0 || safeCartTotal < threshold) {
    return 0;
  }
  if (coupon.couponType === 'FULL_REDUCTION') {
    return Math.min(toSafeMoney(coupon.reductionAmount), safeCartTotal);
  }
  const payablePercent = getCouponPayablePercent(coupon);
  const discount = safeCartTotal * (100 - payablePercent) / 100;
  const maxDiscount = toSafeMoney(coupon.maxDiscountAmount);
  return Math.min(maxDiscount > 0 ? Math.min(discount, maxDiscount) : discount, safeCartTotal);
};

export const findBestCoupon = (coupons: UserCoupon[], cartTotal: number) => {
  let best: { coupon: UserCoupon; discount: number } | null = null;
  for (const coupon of coupons) {
    const discount = estimateCouponDiscount(coupon, cartTotal);
    if (!Number.isFinite(discount) || discount <= 0) continue;
    const threshold = toSafeMoney(coupon.thresholdAmount);
    const bestThreshold = best ? toSafeMoney(best.coupon.thresholdAmount) : Number.POSITIVE_INFINITY;
    if (!best || discount > best.discount || (discount === best.discount && threshold < bestThreshold)) {
      best = { coupon, discount };
    }
  }
  return best;
};

export const normalizeCouponQuote = (quote?: CouponQuote | null): CouponQuote | null => (
  quote ? { ...quote, availableCoupons: Array.isArray(quote.availableCoupons) ? quote.availableCoupons : [] } : null
);

export const sanitizeCheckoutControlChars = (value: string) => {
  let sanitized = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    sanitized += code <= 31 || code === 127 ? ' ' : value[index];
  }
  return sanitized;
};

export const normalizeCheckoutText = (value: unknown, maxLength: number) =>
  sanitizeCheckoutControlChars(String(value || '')).trim().replace(/\s+/g, ' ').slice(0, maxLength);

export const CHECKOUT_RECIPIENT_MIN_LENGTH = 2;
export const CHECKOUT_DETAIL_ADDRESS_MIN_LENGTH = 5;

export const hasMinimumCheckoutTextLength = (value: unknown, maxLength: number, minLength: number) =>
  normalizeCheckoutText(value, maxLength).length >= minLength;

export const hasCompleteCheckoutRecipientName = (value: unknown) =>
  hasMinimumCheckoutTextLength(value, 80, CHECKOUT_RECIPIENT_MIN_LENGTH);

export const hasCompleteCheckoutDetailAddress = (value: unknown) =>
  hasMinimumCheckoutTextLength(value, 260, CHECKOUT_DETAIL_ADDRESS_MIN_LENGTH);

export const normalizeCheckoutEmail = (value: unknown) =>
  normalizeCheckoutText(value, 120).replace(/\s+/g, '').toLowerCase();

const checkoutEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isLikelyCheckoutEmail = (value: unknown) => checkoutEmailPattern.test(normalizeCheckoutEmail(value));

export const checkoutPhoneOptions = { minDigits: 6, maxDigits: 20, maxInputLength: 40, collapseWhitespace: true };
export const isLikelyPhone = (value: unknown) => isLikelyPhoneNumber(value, checkoutPhoneOptions);
export const normalizeCheckoutPhone = (value: unknown) => normalizePhoneNumber(value, checkoutPhoneOptions);
export const normalizeLikelyCheckoutPhone = (value: unknown) =>
  normalizeLikelyPhoneNumber(value, checkoutPhoneOptions);

export const getRecommendedPaymentMethod = (channels: PaymentChannel[], currency: string) => {
  // Always recommend within market-filtered rails so MXN never lands on CN methods.
  const marketChannels = filterPaymentChannelsForMarket(channels, { currency });
  for (const channel of marketChannels) {
    if (channel.recommended) return channel.code;
  }
  if (!conversionConfig.paymentRecommendation.enabled) return null;
  const preferredCodes = conversionConfig.paymentRecommendation.byCurrency[
    currency as keyof typeof conversionConfig.paymentRecommendation.byCurrency
  ] || conversionConfig.paymentRecommendation.fallback;
  const marketCodes = new Set<string>();
  for (const channel of marketChannels) marketCodes.add(channel.code);
  for (const code of preferredCodes) {
    if (marketCodes.has(code)) return code;
  }
  return marketChannels[0]?.code || null;
};

export const resolveCheckoutPaymentMethod = (
  candidate: string | null | undefined,
  channels: PaymentChannel[],
  currency: string,
) => {
  const marketChannels = filterPaymentChannelsForMarket(channels, { currency });
  if (candidate) {
    for (const channel of marketChannels) {
      if (channel.code === candidate) return candidate;
    }
  }
  return getRecommendedPaymentMethod(channels, currency) || marketChannels[0]?.code || '';
};

export const areSameIds = (left: number[], right: number[]) => {
  const leftIds = new Set(left);
  const rightIds = new Set(right);
  if (leftIds.size !== rightIds.size) return false;
  for (const id of left) {
    if (!rightIds.has(id)) return false;
  }
  return true;
};


export const isPurchasable = (item: CartItem) =>
  (item.productStatus || 'ACTIVE') === 'ACTIVE' && (item.stock === undefined || item.stock >= item.quantity);

type CheckoutErrorResponseLike = {
  response?: {
    status?: unknown;
    data?: { code?: unknown; currentTotalAmount?: unknown };
  };
};

export const getCheckoutErrorResponse = (error: unknown) => (
  typeof error === 'object' && error !== null && 'response' in error
    ? (error as CheckoutErrorResponseLike).response
    : undefined
);

const checkoutOrderFinalErrorStatuses = new Set([400, 404, 409, 422]);

export const isFinalCheckoutOrderError = (error: unknown) => {
  const status = getCheckoutErrorResponse(error)?.status;
  return typeof status === 'number' && checkoutOrderFinalErrorStatuses.has(status);
};

export const isCheckoutPaymentPollTerminal = (payment?: PaymentCustomer | null) => {
  const status = normalizeStatusCode(payment?.status);
  return Boolean(status && status !== 'PENDING');
};

export const normalizeCheckoutPostalCode = normalizeRegionalPostalCode;

export const hasHydratableCheckoutValue = (value: unknown) => (
  Array.isArray(value) ? value.length > 0 : Boolean(normalizeCheckoutText(value, 500))
);

export const getSavedAddressRegionPath = (address?: UserAddress | null) => {
  const region = address?.region;
  const normalized: string[] = [];
  for (const item of (Array.isArray(region) ? region : [])) {
    const value = normalizeCheckoutText(item, 120);
    if (value) normalized.push(value);
  }
  return normalized;
};

export const getSavedAddressPostalCode = (address?: UserAddress | null) =>
  normalizeCheckoutPostalCode(address?.postalCode);

export const getSavedAddressDetail = (address?: UserAddress | null) =>
  normalizeCheckoutText(address?.detailAddress, 260);

export const isCompleteSavedAddress = (address?: UserAddress | null) => {
  const regionPath = getSavedAddressRegionPath(address);
  const postalCode = getSavedAddressPostalCode(address);
  return Boolean(
    address
      && hasCompleteCheckoutRecipientName(address.recipientName)
      && isLikelyPhone(address.phone)
      && regionPath.length > 0
      && isValidCheckoutPostalCode(postalCode, regionPath)
      && hasCompleteCheckoutDetailAddress(getSavedAddressDetail(address)),
  );
};

export type CheckoutFormValues = {
  guestEmail?: unknown;
  recipientName?: unknown;
  phone?: unknown;
  region?: unknown;
  shippingAddress?: unknown;
  postalCode?: unknown;
  paymentMethod?: unknown;
};

export type CheckoutFormSnapshot = Partial<CheckoutFormValues>;
export type CheckoutFormFieldName = keyof CheckoutFormValues;
export type CheckoutMessageType = 'error' | 'warning' | 'success' | 'info';

export const mergeDefinedCheckoutFields = (current: CheckoutFormSnapshot, updates: CheckoutFormSnapshot) => {
  const next = { ...current };
  for (const key in updates || {}) {
    if (!Object.prototype.hasOwnProperty.call(updates, key)) continue;
    const value = updates[key as CheckoutFormFieldName];
    if (value !== undefined) {
      next[key as CheckoutFormFieldName] = value;
    }
  }
  return next;
};

export const mergeHydratableCheckoutFields = (current: CheckoutFormSnapshot, updates: CheckoutFormSnapshot) => {
  const next = { ...current };
  for (const key in updates || {}) {
    if (!Object.prototype.hasOwnProperty.call(updates, key)) continue;
    const value = updates[key as CheckoutFormFieldName];
    if (hasHydratableCheckoutValue(value)) {
      next[key as CheckoutFormFieldName] = value;
    }
  }
  return next;
};

export const firstFilledCheckoutText = (...values: unknown[]): string => {
  for (const value of values) {
    const normalized = normalizeCheckoutText(value, 500);
    if (normalized) {
      return normalized;
    }
  }
  return '';
};

export const firstCheckoutRegionPath = (...values: unknown[]): string[] | undefined => {
  for (const value of values) {
    if (!Array.isArray(value) || value.length === 0) continue;
    const path: string[] = [];
    for (const part of value) path.push(String(part));
    return path;
  }
  return undefined;
};

export const normalizeCheckoutIdempotencyKey = (value: unknown) =>
  normalizeCheckoutText(value, 120).replace(/[^a-z0-9._:-]/gi, '').slice(0, 120);

export const normalizeCheckoutGuestDraftFields = (draft: unknown) => {
  if (!draft || typeof draft !== 'object') return null;
  const draftRecord = draft as Record<string, unknown>;
  return {
    guestEmail: normalizeCheckoutText(draftRecord.guestEmail, 120),
    recipientName: normalizeCheckoutText(draftRecord.recipientName, 80),
    phone: normalizeLikelyCheckoutPhone(draftRecord.phone),
    region: Array.isArray(draftRecord.region) ? draftRecord.region : undefined,
    shippingAddress: normalizeCheckoutText(draftRecord.shippingAddress, 260),
    postalCode: normalizeCheckoutPostalCode(draftRecord.postalCode),
  };
};

export const PAYMENT_STATUS_LABEL_KEYS = new Set(['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDING', 'REFUNDED', 'RECONCILE_REQUIRED']);

export const paymentStatusColors: Record<string, string> = {
  PENDING: 'orange',
  PAID: 'green',
  FAILED: 'red',
  EXPIRED: 'volcano',
  REFUNDING: 'purple',
  REFUNDED: 'purple',
  RECONCILE_REQUIRED: 'magenta',
};

export const CHECKOUT_IDEMPOTENCY_KEY = 'checkoutIdempotencyKey';
export const CHECKOUT_PENDING_ORDER_KEY = 'checkoutPendingOrder';
export const CHECKOUT_GUEST_DRAFT_KEY = 'checkoutGuestDraft';
export const CHECKOUT_PAYMENT_POLL_MAX_MS = 30 * 60 * 1000;
export const CHECKOUT_GUEST_DRAFT_SAVE_DELAY_MS = 500;

export type CheckoutPaymentPollResult = {
  ownerId: string;
  orderId: number;
  orderNo?: string;
  payment: PaymentCustomer;
  order?: OrderCustomer | null;
  updatedAt: number;
};

export type CheckoutPendingOrderSnapshot = {
  order: OrderCustomer;
  paymentMethod: string;
  guestPaymentEmail?: string;
  cartItems: CartItem[];
  authenticated?: boolean;
  savedAt: number;
};

export const getCartItemLowStockCount = (item: CartItem) => getLowStockCount(item.stock, item.quantity);

export const parseCartItemSelectedSpecs = (value?: string | null): Record<string, string> => {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.entries(parsed).reduce<Record<string, string>>((result, [key, option]) => {
      const normalizedKey = String(key || '').trim();
      if (!normalizedKey || option === undefined || option === null || typeof option === 'object') return result;
      const normalizedOption = String(option).trim();
      if (normalizedOption) result[normalizedKey] = normalizedOption;
      return result;
    }, {});
  } catch (error) {
    reportNonBlockingError('Checkout.parseCartItemSelectedSpecs', error);
    return {};
  }
};

export const resolveGuestRestorePrice = (item: CartItem, product?: Product | null) => {
  const selectedSpecs = parseCartItemSelectedSpecs(item.selectedSpecs);
  const bundlePrice = selectedSpecs._purchaseMode === 'bundle' ? toSafeMoney(getBundleInfo(product)?.price) : 0;
  if (bundlePrice > 0) return bundlePrice;

  const selectedOptions: Array<[string, string]> = [];
  Object.entries(selectedSpecs).forEach(([name, option]) => {
    if (!name.startsWith('_')) selectedOptions.push([name, option]);
  });
  const variants = product && Array.isArray(product.variants) ? product.variants : [];
  const skuMatch = selectedSpecs._variantSku
    ? variants.find((variant) => String(variant.sku || '').trim() === selectedSpecs._variantSku)
    : undefined;
  const optionMatch = selectedOptions.length > 0
    ? variants.find((variant) => selectedOptions.every(([name, option]) => variant.options?.[name] === option))
    : undefined;
  const variantPrice = toSafeMoney((skuMatch || optionMatch)?.price);
  if (variantPrice > 0) return variantPrice;

  const productPrice = toSafeMoney(product?.effectivePrice ?? product?.price);
  return productPrice > 0 ? productPrice : toSafeMoney(item.price);
};

export const checkoutPaymentPollResultKey = (orderId: number) => `checkoutPaymentPollResult:${orderId}`;

export const parseCheckoutPaymentPollResult = (raw: string | null): CheckoutPaymentPollResult | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CheckoutPaymentPollResult> | null;
    const ownerId = normalizeCheckoutText(parsed?.ownerId, 120);
    const orderId = Number(parsed?.orderId);
    const updatedAt = Number(parsed?.updatedAt);
    const payment = parsed?.payment && typeof parsed.payment === 'object'
      ? parsed.payment as PaymentCustomer
      : null;
    if (!ownerId || !Number.isSafeInteger(orderId) || orderId <= 0 || !Number.isFinite(updatedAt) || !payment) {
      return null;
    }
    return {
      ownerId,
      orderId,
      orderNo: normalizeCheckoutText(parsed?.orderNo, 80) || undefined,
      payment,
      order: parsed?.order && typeof parsed.order === 'object' ? parsed.order as OrderCustomer : null,
      updatedAt,
    };
  } catch (error) {
    reportNonBlockingError('Checkout.parsePaymentPollResult', error);
    return null;
  }
};

export const parseCheckoutPendingOrderSnapshot = (
  raw: string | null,
  maxAgeMs: number = CHECKOUT_PAYMENT_POLL_MAX_MS,
): CheckoutPendingOrderSnapshot | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    const order = parsed?.order && typeof parsed.order === 'object' ? parsed.order as OrderCustomer : null;
    const orderId = Number(order?.id);
    const paymentMethod = normalizeCheckoutText(parsed?.paymentMethod, 40);
    const guestPaymentEmail = normalizeCheckoutEmail(parsed?.guestPaymentEmail);
    const cartItems = parsed && Array.isArray(parsed.cartItems)
      ? (parsed.cartItems as CartItem[]).filter((item) => Number(item?.productId) > 0 && Number(item?.quantity) > 0)
      : [];
    const savedAt = Number(parsed?.savedAt);
    if (!order || !Number.isSafeInteger(orderId) || orderId <= 0 || !paymentMethod || !Number.isFinite(savedAt)) {
      return null;
    }
    if (Date.now() - savedAt > maxAgeMs) {
      return null;
    }
    return {
      order,
      paymentMethod,
      guestPaymentEmail: guestPaymentEmail || undefined,
      cartItems,
      authenticated: typeof parsed?.authenticated === 'boolean' ? parsed.authenticated : undefined,
      savedAt,
    };
  } catch (error) {
    reportNonBlockingError('Checkout.parsePendingOrder', error);
    return null;
  }
};

export const checkoutGuestDraftFieldNames: CheckoutFormFieldName[] = [
  'guestEmail',
  'recipientName',
  'phone',
  'region',
  'shippingAddress',
  'postalCode',
];

export type CheckoutValidationField = {
  name?: Array<string | number>;
  errors?: ReactNode[];
};

export const CHECKOUT_VALIDATION_SCROLL_OFFSET = 96;

export const normalizeCheckoutValidationMessage = (message: ReactNode): string => {
  if (typeof message === 'string' || typeof message === 'number') {
    return String(message).trim();
  }
  if (Array.isArray(message)) {
    const parts: string[] = [];
    message.forEach((item) => {
      const normalized = normalizeCheckoutValidationMessage(item);
      if (normalized) parts.push(normalized);
    });
    return parts.join(' ').trim();
  }
  return '';
};

export const buildCheckoutValidationAnnouncement = (
  fields: CheckoutValidationField[],
  t: CheckoutTranslationFn,
) => {
  const messages: string[] = [];
  const seen = new Set<string>();
  fields.forEach((field) => {
    (field.errors || []).forEach((error) => {
      const message = normalizeCheckoutValidationMessage(error);
      if (message && !seen.has(message)) {
        seen.add(message);
        messages.push(message);
      }
    });
  });
  if (messages.length === 0) {
    return '';
  }
  return `${t('pages.checkout.validationErrorSummary', { count: messages.length })} ${messages.join(' ')}`;
};

export const buildCheckoutFieldErrorMap = (fields: CheckoutValidationField[]): Record<string, string> => {
  const next: Record<string, string> = {};
  fields.forEach((field) => {
    const namePath = field.name;
    if (!namePath || namePath.length === 0) {
      return;
    }
    const key = namePath.join('.');
    let message = '';
    for (const error of field.errors || []) {
      message = normalizeCheckoutValidationMessage(error);
      if (message) break;
    }
    if (message) {
      next[key] = message;
    }
  });
  return next;
};

export const CHECKOUT_PAYMENT_POLL_RESULT_MAX_MS = CHECKOUT_PAYMENT_POLL_MAX_MS + CHECKOUT_PAYMENT_POLL_LOCK_TTL_MS;

export const createCheckoutIdempotencyKey = () => {
  const cryptoApi = typeof window !== 'undefined'
    ? (window.crypto as (Crypto & { randomUUID?: () => string }) | undefined)
    : undefined;
  if (cryptoApi?.randomUUID) {
    return `checkout-${cryptoApi.randomUUID()}`;
  }
  const randomWords = cryptoApi?.getRandomValues
    ? cryptoApi.getRandomValues(new Uint32Array(4))
    : [];
  const random = Array.from(randomWords)
    .map((value) => value.toString(16).padStart(8, '0'))
    .join('');
  return `checkout-${Date.now().toString(36)}-${random || Math.random().toString(36).slice(2, 12)}`;
};

export const getOrCreateCheckoutIdempotencyKey = () => {
  const existing = normalizeCheckoutIdempotencyKey(getSessionStorageItem(CHECKOUT_IDEMPOTENCY_KEY));
  if (existing) return existing;
  const next = normalizeCheckoutIdempotencyKey(createCheckoutIdempotencyKey());
  setSessionStorageItem(CHECKOUT_IDEMPOTENCY_KEY, next);
  return next;
};

export const clearCheckoutIdempotencyKey = () => {
  removeSessionStorageItem(CHECKOUT_IDEMPOTENCY_KEY);
};

export const readCheckoutPendingOrder = () => {
  const snapshot = parseCheckoutPendingOrderSnapshot(getSessionStorageItem(CHECKOUT_PENDING_ORDER_KEY));
  if (!snapshot) {
    removeSessionStorageItem(CHECKOUT_PENDING_ORDER_KEY);
  }
  return snapshot;
};

export const persistCheckoutPendingOrder = (
  order: OrderCustomer,
  paymentMethod: string,
  guestPaymentEmail: string | undefined,
  cartItems: CartItem[],
  authenticated?: boolean,
) => {
  setSessionStorageItem(CHECKOUT_PENDING_ORDER_KEY, JSON.stringify({
    order,
    paymentMethod,
    guestPaymentEmail,
    cartItems,
    authenticated,
    savedAt: Date.now(),
  }));
};

export const clearCheckoutPendingOrder = () => {
  removeSessionStorageItem(CHECKOUT_PENDING_ORDER_KEY);
};

export const clearCancelledCheckout = (orderId: number) => {
  if (readCheckoutPendingOrder()?.order.id !== orderId) return;
  clearCheckoutPendingOrder();
  clearCheckoutIdempotencyKey();
};

export const readCheckoutPaymentPollResult = (orderId: number) => {
  const result = parseCheckoutPaymentPollResult(getLocalStorageItem(checkoutPaymentPollResultKey(orderId)));
  if (!result || result.orderId !== orderId || Date.now() - result.updatedAt > CHECKOUT_PAYMENT_POLL_RESULT_MAX_MS) {
    return null;
  }
  return result;
};

export const writeCheckoutPaymentPollResult = (
  orderId: number,
  ownerId: string,
  payment: PaymentCustomer,
  order?: OrderCustomer | null,
) => {
  const result: CheckoutPaymentPollResult = {
    ownerId,
    orderId,
    orderNo: order?.orderNo || payment.orderNo,
    payment,
    order: order || null,
    updatedAt: Date.now(),
  };
  setLocalStorageItem(checkoutPaymentPollResultKey(orderId), JSON.stringify(result));
};

export const readCheckoutGuestDraftFields = () => {
  const rawDraft = getSessionStorageItem(CHECKOUT_GUEST_DRAFT_KEY);
  if (!rawDraft) return null;
  try {
    return normalizeCheckoutGuestDraftFields(JSON.parse(rawDraft));
  } catch (error) {
    reportNonBlockingError('Checkout.readGuestDraft', error);
    removeSessionStorageItem(CHECKOUT_GUEST_DRAFT_KEY);
    return null;
  }
};

export type CheckoutMoneyFormatter = (value: number | null | undefined) => string;

export const describeCheckoutCoupon = (
  coupon: UserCoupon,
  cartTotal: number,
  formatMoney: CheckoutMoneyFormatter,
  t: CheckoutTranslationFn,
) => {
  const payablePercent = getCouponPayablePercent(coupon);
  const discountPercent = Math.max(0, 100 - payablePercent);
  const rule = coupon.couponType === 'FULL_REDUCTION'
    ? `${formatMoney(coupon.thresholdAmount)} - ${formatMoney(coupon.reductionAmount)}`
    : t('pages.checkout.discountPayable', { percent: discountPercent }) + (coupon.maxDiscountAmount ? `, ${t('pages.checkout.maxDiscount', { amount: formatMoney(coupon.maxDiscountAmount) })}` : '');
  const threshold = Number(coupon.thresholdAmount || 0);
  if (toSafeMoney(cartTotal) < threshold) {
    return `${coupon.couponName}: ${rule} (${t('pages.checkout.needMore', { amount: formatMoney(threshold - toSafeMoney(cartTotal)) })})`;
  }
  return `${coupon.couponName}: ${rule}`;
};

export type CheckoutRecipientPayload = {
  recipientName: string;
  recipientPhone: string;
};

export const buildCheckoutRecipientPayload = (params: {
  selectedAddressId: number | 'new';
  selectedSavedAddress?: UserAddress | null;
  recipientName: unknown;
  phone: unknown;
}): CheckoutRecipientPayload => {
  const { selectedAddressId, selectedSavedAddress, recipientName, phone } = params;
  if (selectedAddressId !== 'new' && selectedSavedAddress) {
    return {
      recipientName: normalizeCheckoutText(selectedSavedAddress.recipientName, 80),
      recipientPhone: normalizeCheckoutPhone(selectedSavedAddress.phone),
    };
  }
  return {
    recipientName: normalizeCheckoutText(recipientName, 80),
    recipientPhone: normalizeCheckoutPhone(phone),
  };
};

export const buildCheckoutShippingAddressLine = (params: {
  selectedAddressId: number | 'new';
  selectedSavedAddress?: UserAddress | null;
  selectedSavedAddressRegion: string[];
  selectedSavedAddressPostalCode: string;
  selectedSavedAddressDetail: string;
  recipientName: unknown;
  phone: unknown;
  regionPath: unknown;
  postalCode: unknown;
  detailAddress: unknown;
  addressRequiredMessage: string;
}): string => {
  const {
    selectedAddressId,
    selectedSavedAddress,
    selectedSavedAddressRegion,
    selectedSavedAddressPostalCode,
    selectedSavedAddressDetail,
    recipientName,
    phone,
    regionPath,
    postalCode,
    detailAddress,
    addressRequiredMessage,
  } = params;

  if (selectedAddressId !== 'new') {
    if (!selectedSavedAddress) {
      throw new Error(addressRequiredMessage);
    }
    const region = selectedSavedAddressRegion.join(' ');
    const addressParts = [region, selectedSavedAddressPostalCode, selectedSavedAddressDetail].filter(Boolean).join(' ');
    if (!isCompleteSavedAddress(selectedSavedAddress) || !addressParts) {
      throw new Error(addressRequiredMessage);
    }
    return normalizeCheckoutText(
      `${selectedSavedAddress.recipientName} / ${normalizeCheckoutPhone(selectedSavedAddress.phone)} / ${addressParts}`,
      500,
    );
  }

  const nextRecipientName = normalizeCheckoutText(recipientName, 80);
  const nextPhone = normalizeCheckoutPhone(phone);
  const region = Array.isArray(regionPath) ? regionPath.join(' ') : '';
  const nextPostalCode = normalizeCheckoutPostalCode(postalCode);
  const detail = normalizeCheckoutText(detailAddress, 260);
  const addressParts = [region, nextPostalCode, detail].filter(Boolean).join(' ');
  return normalizeCheckoutText(`${nextRecipientName} / ${nextPhone} / ${addressParts}`, 500);
};

export const formatCheckoutPaymentStatusLabel = (
  status: unknown,
  t: CheckoutTranslationFn,
  unknownKey: string = 'common.unknown',
) => {
  const rawStatus = String(status || '').trim();
  const normalizedStatus = normalizeStatusCode(rawStatus);
  if (!normalizedStatus) return t(unknownKey);
  if (PAYMENT_STATUS_LABEL_KEYS.has(normalizedStatus)) {
    return t(`status.${normalizedStatus}`);
  }
  return rawStatus;
};

export const getCheckoutPaymentStatusColor = (status?: string) => {
  const normalizedStatus = normalizeStatusCode(status);
  if (!PAYMENT_STATUS_LABEL_KEYS.has(normalizedStatus)) return 'default';
  return paymentStatusColors[normalizedStatus] || 'default';
};

export const scoreCheckoutReadiness = (items: Array<{ ready: boolean }>) => {
  if (!items.length) return 0;
  let readyCount = 0;
  for (const item of items) {
    if (item.ready) readyCount += 1;
  }
  return Math.round((readyCount / items.length) * 100);
};

export const pickCheckoutNextAction = <T extends { ready: boolean; key: string }>(
  items: T[],
  options?: { blockingOnly?: boolean },
) => {
  if (options?.blockingOnly) {
    return items.find((item) => !item.ready && item.key !== 'savings') || null;
  }
  return items.find((item) => !item.ready) || null;
};

export type CheckoutCouponUnlock = {
  coupon: UserCoupon;
  gap: number;
  estimatedValue: number;
};

export const estimateCheckoutCouponUnlockValue = (coupon: UserCoupon) => {
  const threshold = toSafeMoney(coupon.thresholdAmount);
  if (coupon.couponType === 'FULL_REDUCTION') {
    return toSafeMoney(coupon.reductionAmount);
  }
  return Math.min(
    toSafeMoney(coupon.maxDiscountAmount) || threshold,
    threshold * (100 - getCouponPayablePercent(coupon)) / 100,
  );
};

export const findNextCheckoutCouponUnlock = (
  coupons: UserCoupon[],
  cartTotal: number,
): CheckoutCouponUnlock | null => {
  if (!coupons.length) return null;
  const safeCartTotal = toSafeMoney(cartTotal);
  let best: CheckoutCouponUnlock | null = null;
  for (const coupon of coupons) {
    const threshold = toSafeMoney(coupon.thresholdAmount);
    const gap = Math.max(0, threshold - safeCartTotal);
    const estimatedValue = estimateCheckoutCouponUnlockValue(coupon);
    if (gap <= 0 || estimatedValue <= 0) continue;
    if (!best || gap < best.gap || (gap === best.gap && estimatedValue > best.estimatedValue)) {
      best = { coupon, gap, estimatedValue };
    }
  }
  return best;
};

export type CheckoutCouponOpportunity = {
  type: 'ready' | 'build';
  title: string;
  text: string;
  action: string;
};

export const buildCheckoutCouponOpportunity = (params: {
  isGuestCheckout: boolean;
  availableCoupons: UserCoupon[];
  selectedCoupon?: UserCoupon | null;
  selectedIsBestCoupon: boolean;
  discountAmount: number;
  nextCouponUnlock?: CheckoutCouponUnlock | null;
  formatMoney: CheckoutMoneyFormatter;
  t: CheckoutTranslationFn;
}): CheckoutCouponOpportunity | null => {
  const {
    isGuestCheckout,
    availableCoupons,
    selectedCoupon,
    selectedIsBestCoupon,
    discountAmount,
    nextCouponUnlock,
    formatMoney,
    t,
  } = params;
  if (isGuestCheckout || !availableCoupons.length) return null;
  if (selectedCoupon && toSafeMoney(discountAmount) > 0) {
    return {
      type: 'ready',
      title: selectedIsBestCoupon
        ? t('pages.checkout.couponOpportunityBestTitle')
        : t('pages.checkout.couponOpportunityAppliedTitle'),
      text: t('pages.checkout.couponOpportunityAppliedText', {
        name: selectedCoupon.couponName,
        amount: formatMoney(discountAmount),
      }),
      action: t('pages.checkout.couponOpportunityReview'),
    };
  }
  if (nextCouponUnlock) {
    return {
      type: 'build',
      title: t('pages.checkout.couponOpportunityBuildTitle'),
      text: t('pages.checkout.couponOpportunityBuildText', {
        amount: formatMoney(nextCouponUnlock.gap),
        value: formatMoney(nextCouponUnlock.estimatedValue),
      }),
      action: t('pages.checkout.couponOpportunityReview'),
    };
  }
  return null;
};


export const resolveCheckoutNextActionLabelKey = (actionKey?: string | null) => {
  switch (actionKey) {
    case 'items':
      return 'pages.checkout.nextActionReviewCart';
    case 'address':
      return 'pages.checkout.nextActionAddress';
    case 'payment':
      return 'pages.checkout.nextActionPayment';
    case 'savings':
      return 'pages.checkout.nextActionSavings';
    default:
      return 'pages.checkout.nextActionSupport';
  }
};

/** Commercial a11y: compose order-scoped action labels for post-submit recovery CTAs. */
export const buildCheckoutOrderActionContext = (params: {
  orderNo?: string | number | null;
  orderId?: number | null;
  amountText: string;
  orderNoLabel: string;
}) => {
  const orderDisplayNo = params.orderNo || (params.orderId != null ? String(params.orderId) : '');
  return `${params.orderNoLabel}: ${orderDisplayNo} · ${params.amountText}`;
};

export const buildCheckoutActionAriaLabel = (actionLabel: string, context: string) => (
  `${actionLabel}: ${context}`
);


/** Commercial checkout: guest order line payload for create-order. */
export const buildGuestCheckoutOrderItems = (cartItems: CartItem[]) => (
  cartItems.map((item) => ({
    productId: item.productId,
    quantity: item.quantity,
    selectedSpecs: item.selectedSpecs,
  }))
);

/** Commercial checkout: rebuild guest cart line after payment rollback using latest catalog snapshot. */
export const buildGuestRestoreCartLine = (
  item: CartItem,
  latestProduct: Product | null | undefined,
  fallbackName: string,
) => {
  const restorePrice = resolveGuestRestorePrice(item, latestProduct || null);
  return {
    product: {
      id: item.productId,
      name: (latestProduct?.name || fallbackName || '').trim() || fallbackName,
      imageUrl: latestProduct?.imageUrl || item.imageUrl,
      price: restorePrice,
      effectivePrice: restorePrice,
      stock: latestProduct?.stock ?? item.stock,
      status: latestProduct?.status || item.productStatus || 'ACTIVE',
      freeShipping: latestProduct?.freeShipping ?? item.freeShipping,
      freeShippingThreshold: latestProduct?.freeShippingThreshold ?? item.freeShippingThreshold,
    },
    quantity: item.quantity,
    selectedSpecs: item.selectedSpecs,
    restorePrice,
  };
};

export type CheckoutSubmitGuardCode =
  | 'empty_cart'
  | 'unavailable_selected'
  | 'payment_unavailable'
  | 'payment_required'
  | 'email_invalid'
  | 'shipping_unavailable'
  | 'shipping_calculating';

const checkoutSubmitGuardMessageKeys: Record<CheckoutSubmitGuardCode, string> = {
  empty_cart: 'pages.checkout.emptyCart',
  unavailable_selected: 'pages.checkout.unavailableSelected',
  payment_unavailable: 'pages.checkout.paymentUnavailable',
  payment_required: 'pages.checkout.paymentRequired',
  email_invalid: 'pages.checkout.emailInvalid',
  shipping_unavailable: 'pages.checkout.shippingFeeUnavailable',
  shipping_calculating: 'pages.checkout.shippingFeeCalculating',
};

export const checkoutSubmitGuardMessageKey = (code: CheckoutSubmitGuardCode) => (
  checkoutSubmitGuardMessageKeys[code]
);

/**
 * Commercial pre-submit cart/payment channel guards.
 * Payment method membership (allowed channel list) stays page-side so market-filter rails remain explicit.
 */
export const resolveCheckoutCartSubmitGuard = (params: {
  cartItemCount: number;
  hasUnavailableSelected: boolean;
  paymentMethodsAvailable: boolean;
}): CheckoutSubmitGuardCode | null => {
  if (params.cartItemCount <= 0) return 'empty_cart';
  if (params.hasUnavailableSelected) return 'unavailable_selected';
  if (!params.paymentMethodsAvailable) return 'payment_unavailable';
  return null;
};

export const resolveCheckoutContactSubmitGuard = (params: {
  hasToken: boolean;
  paymentMethod: string;
  guestEmail?: string;
  requiresBackendShippingQuote: boolean;
  shippingQuoteReady: boolean;
  shippingQuoteUnavailable: boolean;
}): CheckoutSubmitGuardCode | null => {
  if (!params.paymentMethod) return 'payment_required';
  if (!params.hasToken && !isLikelyCheckoutEmail(params.guestEmail)) return 'email_invalid';
  if (params.requiresBackendShippingQuote && !params.shippingQuoteReady) {
    return params.shippingQuoteUnavailable ? 'shipping_unavailable' : 'shipping_calculating';
  }
  return null;
};


export type CheckoutPaymentRecoveryTone = 'success' | 'warning' | 'error' | 'processing';

export type CheckoutPaymentRecoveryLike = {
  isExpired: boolean;
  isExpiringSoon: boolean;
  minutesLeft: number | null;
};

/** Commercial checkout: localize payment recovery coach copy after order submit. */
export const buildCheckoutPaymentRecoveryCopy = (params: {
  paid: boolean;
  isReconcileRequired: boolean;
  paymentRecovery: CheckoutPaymentRecoveryLike;
  hasPaymentUrl: boolean;
  t: CheckoutTranslationFn;
}) => {
  const { paid, isReconcileRequired, paymentRecovery, hasPaymentUrl, t } = params;
  const tone: CheckoutPaymentRecoveryTone = paid
    ? 'success'
    : isReconcileRequired
      ? 'warning'
      : paymentRecovery.isExpired
        ? 'error'
        : paymentRecovery.isExpiringSoon
          ? 'warning'
          : 'processing';
  const statusText = paid
    ? t('pages.checkout.paymentRecoveryPaid')
    : isReconcileRequired
      ? t('pages.checkout.paymentRecoveryReconcileRequired')
      : paymentRecovery.isExpired
        ? t('pages.checkout.paymentRecoveryExpired')
        : t('pages.checkout.paymentRecoveryPending');
  const windowText = isReconcileRequired
    ? t('pages.checkout.paymentRecoveryWindowUnknown')
    : paymentRecovery.minutesLeft === null
      ? t('pages.checkout.paymentRecoveryWindowUnknown')
      : paymentRecovery.isExpired
        ? t('pages.checkout.paymentRecoveryWindowExpired')
        : t('pages.checkout.paymentRecoveryWindowMinutes', { count: paymentRecovery.minutesLeft });
  const nextText = paid
    ? t('pages.checkout.paymentRecoveryNextPaid')
    : isReconcileRequired
      ? t('pages.checkout.paymentRecoveryNextReconcileRequired')
      : hasPaymentUrl
        ? t('pages.checkout.paymentRecoveryNextOpen')
        : t('pages.checkout.paymentRecoveryNextRetry');
  return { tone, statusText, windowText, nextText };
};

export type CheckoutCouponQuoteStatus = 'idle' | 'loading' | 'ready' | 'error';

export type CheckoutShippingQuoteState = {
  guestShippingFee: number;
  requiresBackendShippingQuote: boolean;
  shippingQuoteFailed: boolean;
  shippingQuoteFallbackActive: boolean;
  shippingQuoteUnavailable: boolean;
  shippingQuoteReady: boolean;
  shippingQuotePending: boolean;
  shippingFee: number;
  freeShippingUnlocked: boolean;
  payableAmount: number;
  discountAmount: number;
  freeShippingRemaining: number;
  freeShippingPercent: number;
};

export type CheckoutGiftMetrics = {
  giftThreshold: number;
  giftEligible: boolean;
  giftRemaining: number;
  giftUnlocked: boolean;
  giftProgress: number;
};

export type CheckoutShippingCopy = {
  shippingPolicyText: string;
  shippingQuoteAlertDescription: string;
  shippingFeeText: string;
  payableAmountText: string;
};

export type CheckoutPresentationCard = {
  key: string;
  title: string;
  text: string;
};

export type CheckoutSubmitState = {
  checkoutSubmitDisabled: boolean;
  checkoutSubmitDisabledReason: string;
};

export type CheckoutCouponSelectOption = {
  value: string;
  label: string;
  disabled: boolean;
};

export const deriveCheckoutCartTotal = (cartItems: CartItem[]) =>
  roundCartMoney(cartItems.reduce((sum, item) => sum + getCartLineAmount(item), 0));

export const deriveCheckoutItemCount = (cartItems: CartItem[]) =>
  cartItems.reduce((sum, item) => sum + item.quantity, 0);

export const deriveCheckoutShippingQuoteState = (params: {
  cartTotal: number;
  freeShippingThreshold: number;
  defaultShippingFee: number;
  isGuestCheckout: boolean;
  cartItemCount: number;
  couponQuote: CouponQuote | null;
  couponQuoteStatus: CheckoutCouponQuoteStatus;
  selectedUserCouponId: number | null;
  estimatedFreeShippingUnlocked: boolean;
  estimatedRemainingAmount: number;
  estimatedProgressPercent: number;
}): CheckoutShippingQuoteState => {
  const guestShippingFee = params.estimatedFreeShippingUnlocked ? 0 : params.defaultShippingFee;
  const requiresBackendShippingQuote = !params.isGuestCheckout && params.cartItemCount > 0;
  const shippingQuoteFailed = requiresBackendShippingQuote && params.couponQuoteStatus === 'error';
  const shippingQuoteFallbackActive = shippingQuoteFailed && !params.selectedUserCouponId;
  const shippingQuoteUnavailable = shippingQuoteFailed && !shippingQuoteFallbackActive;
  const shippingQuoteReady = !requiresBackendShippingQuote
    || (params.couponQuoteStatus === 'ready' && Boolean(params.couponQuote))
    || shippingQuoteFallbackActive;
  const shippingQuotePending = requiresBackendShippingQuote && !shippingQuoteReady && !shippingQuoteUnavailable;
  const shippingFee = shippingQuoteReady
    ? toSafeMoney(params.couponQuote?.shippingFee ?? guestShippingFee)
    : 0;
  const freeShippingUnlocked = shippingQuoteReady
    ? shippingFee <= 0
    : params.estimatedFreeShippingUnlocked;
  const payableAmount = shippingQuoteReady
    ? Math.max(0, toSafeMoney(params.couponQuote?.payableAmount ?? (params.cartTotal + shippingFee)))
    : params.cartTotal;
  const discountAmount = Math.min(params.cartTotal, toSafeMoney(params.couponQuote?.discountAmount ?? 0));
  const freeShippingRemaining = freeShippingUnlocked ? 0 : params.estimatedRemainingAmount;
  const freeShippingPercent = freeShippingUnlocked ? 100 : params.estimatedProgressPercent;
  return {
    guestShippingFee,
    requiresBackendShippingQuote,
    shippingQuoteFailed,
    shippingQuoteFallbackActive,
    shippingQuoteUnavailable,
    shippingQuoteReady,
    shippingQuotePending,
    shippingFee,
    freeShippingUnlocked,
    payableAmount,
    discountAmount,
    freeShippingRemaining,
    freeShippingPercent,
  };
};

export const deriveCheckoutGiftMetrics = (params: {
  cartTotal: number;
  currency: string;
}): CheckoutGiftMetrics => {
  const giftThreshold = getGiftThreshold(params.currency);
  const giftEligible = conversionConfig.giftAtCheckout.enabled && giftThreshold > 0;
  const giftRemaining = Math.max(0, giftThreshold - params.cartTotal);
  const giftUnlocked = giftThreshold > 0 && giftRemaining <= 0;
  const giftProgress = giftThreshold > 0
    ? Math.min(100, Math.round((params.cartTotal / giftThreshold) * 100))
    : 100;
  return {
    giftThreshold,
    giftEligible,
    giftRemaining,
    giftUnlocked,
    giftProgress,
  };
};

export const buildCheckoutShippingCopy = (params: {
  t: CheckoutTranslationFn;
  formatMoney: CheckoutMoneyFormatter;
  shippingQuotePending: boolean;
  shippingQuoteFallbackActive: boolean;
  shippingQuoteUnavailable: boolean;
  shippingQuoteReady: boolean;
  shippingFee: number;
  payableAmount: number;
  freeShippingThreshold: number;
  defaultShippingFee: number;
  couponQuoteErrorMessage: string | null;
}): CheckoutShippingCopy => {
  const shippingPolicyText = params.shippingQuotePending
    ? params.t('pages.checkout.shippingFeeCalculating')
    : params.shippingQuoteFallbackActive
      ? params.t('pages.checkout.shippingFeeFallbackApplied', { fee: params.formatMoney(params.shippingFee) })
      : params.shippingQuoteUnavailable
        ? params.t('pages.checkout.shippingFeeUnavailable')
        : params.shippingFee <= 0
          ? params.t('pages.checkout.shippingPolicyFreeApplied')
          : params.freeShippingThreshold > 0
            ? params.t('pages.checkout.shippingPolicyStandardWithThreshold', {
              fee: params.formatMoney(params.defaultShippingFee),
              threshold: params.formatMoney(params.freeShippingThreshold),
            })
            : params.t('pages.checkout.shippingPolicyStandardOnly', {
              fee: params.formatMoney(params.defaultShippingFee),
            });
  const shippingQuoteAlertDescription = params.shippingQuoteFallbackActive
    ? (params.couponQuoteErrorMessage || params.t('pages.checkout.shippingFeeFallbackDescription'))
    : params.shippingQuoteUnavailable
      ? (params.couponQuoteErrorMessage || params.t('pages.checkout.shippingFeeUnavailableDescription'))
      : params.t('pages.checkout.shippingFeeCalculatingDescription');
  const shippingFeeText = params.shippingQuotePending
    ? params.t('pages.checkout.shippingFeeCalculatingShort')
    : params.shippingQuoteUnavailable
      ? params.t('pages.checkout.shippingFeeUnavailableShort')
      : params.formatMoney(params.shippingFee);
  const payableAmountText = params.shippingQuoteReady
    ? params.formatMoney(params.payableAmount)
    : shippingFeeText;
  return {
    shippingPolicyText,
    shippingQuoteAlertDescription,
    shippingFeeText,
    payableAmountText,
  };
};

export const buildCheckoutHeroHighlights = (params: {
  freeShippingUnlocked: boolean;
  t: CheckoutTranslationFn;
  formatMoney: CheckoutMoneyFormatter;
  payableAmountText: string;
  shippingQuoteReady: boolean;
  shippingFeeText: string;
  freeShippingRemaining: number;
  selectedPaymentTitle?: string;
}): CheckoutPresentationCard[] => ([
  {
    key: 'payable',
    title: params.t('pages.checkout.payable'),
    text: params.payableAmountText,
  },
  {
    key: 'shipping',
    title: params.t('pages.checkout.shippingFee'),
    text: !params.shippingQuoteReady
      ? params.shippingFeeText
      : params.freeShippingRemaining > 0
        ? params.t('pages.checkout.savingsFreeShippingText', { amount: params.formatMoney(params.freeShippingRemaining) })
        : params.freeShippingUnlocked ? params.t('pages.checkout.savingsFreeShippingUnlocked') : params.shippingFeeText,
  },
  {
    key: 'payment',
    title: params.t('pages.checkout.paymentMethod'),
    text: params.selectedPaymentTitle || params.t('pages.checkout.paymentConfidenceDefault'),
  },
]);

export const buildCheckoutSummaryCards = (params: {
  freeShippingUnlocked: boolean;
  t: CheckoutTranslationFn;
  formatMoney: CheckoutMoneyFormatter;
  payableAmountText: string;
  shippingQuoteReady: boolean;
  shippingPolicyText: string;
  freeShippingRemaining: number;
  freeShippingPercent: number;
  shippingFeeText: string;
  selectedPaymentTitle?: string;
}): CheckoutPresentationCard[] => ([
  {
    key: 'payable',
    title: params.t('pages.checkout.payable'),
    text: params.payableAmountText,
  },
  {
    key: 'shipping',
    title: !params.shippingQuoteReady
      ? params.shippingPolicyText
      : params.freeShippingRemaining > 0
        ? params.t('pages.checkout.readinessFreeShippingGap', { amount: params.formatMoney(params.freeShippingRemaining) })
        : params.freeShippingUnlocked ? params.t('pages.cart.freeShippingUnlocked') : params.t('pages.checkout.shippingFee'),
    text: params.shippingQuoteReady && (params.freeShippingUnlocked || params.freeShippingRemaining > 0)
      ? `${params.freeShippingPercent}%` : params.shippingFeeText,
  },
  {
    key: 'payment',
    title: params.t('pages.checkout.paymentMethod'),
    text: params.selectedPaymentTitle || params.t('pages.checkout.paymentConfidenceDefault'),
  },
]);

export const resolveCheckoutSubmitState = (params: {
  t: CheckoutTranslationFn;
  submitting: boolean;
  hasCheckoutItems: boolean;
  cartItems: CartItem[];
  selectedAddressReady: boolean;
  shippingQuoteReady: boolean;
  shippingQuoteUnavailable: boolean;
  paymentMethodsAvailable: boolean;
  watchedPaymentMethod?: string | null;
}): CheckoutSubmitState => {
  const hasUnavailableItems = params.cartItems.some((item) => !isPurchasable(item));
  const checkoutSubmitDisabled = params.submitting
    || !params.hasCheckoutItems
    || hasUnavailableItems
    || !params.selectedAddressReady
    || !params.shippingQuoteReady
    || !params.paymentMethodsAvailable
    || !params.watchedPaymentMethod;
  const checkoutSubmitDisabledReason = params.submitting
    ? params.t('common.loading')
    : !params.hasCheckoutItems
      ? params.t('pages.checkout.emptyCart')
      : hasUnavailableItems
        ? params.t('pages.checkout.unavailableSelected')
        : !params.selectedAddressReady
          ? params.t('pages.checkout.addressRequired')
          : !params.shippingQuoteReady
            ? (params.shippingQuoteUnavailable
              ? params.t('pages.checkout.shippingFeeUnavailableDescription')
              : params.t('pages.checkout.shippingFeeCalculatingDescription'))
            : !params.paymentMethodsAvailable
              ? params.t('pages.checkout.paymentUnavailableDescription')
              : !params.watchedPaymentMethod
                ? params.t('pages.checkout.paymentRequired')
                : '';
  return { checkoutSubmitDisabled, checkoutSubmitDisabledReason };
};

export const buildCheckoutCouponSelectOptions = (params: {
  availableCoupons: UserCoupon[];
  cartTotal: number;
  bestCouponId?: number;
  formatMoney: CheckoutMoneyFormatter;
  t: CheckoutTranslationFn;
}): CheckoutCouponSelectOption[] => {
  const options: CheckoutCouponSelectOption[] = [];
  for (const coupon of params.availableCoupons) {
    const couponDiscount = estimateCouponDiscount(coupon, params.cartTotal);
    const description = describeCheckoutCoupon(coupon, params.cartTotal, params.formatMoney, params.t);
    options.push({
      value: String(coupon.id),
      label: couponDiscount > 0
        ? `${description} - ${params.t('pages.checkout.couponSaveAmount', { amount: params.formatMoney(couponDiscount) })}${params.bestCouponId === coupon.id ? ` - ${params.t('pages.checkout.bestCoupon')}` : ''}`
        : description,
      disabled: couponDiscount <= 0,
    });
  }
  return options;
};

export const deriveCheckoutEstimatedShippingSummary = (
  cartItems: CartItem[],
  freeShippingThreshold: number,
  cartTotal: number,
) => deriveCartShippingSummary(cartItems, freeShippingThreshold, cartTotal);

export const resolveCheckoutDeliveryLocale = (
  language?: Language | string | null,
  fallbackLocale = 'en-US',
): string => {
  if (language === 'zh') return 'zh-CN';
  if (language === 'es') return 'es-MX';
  if (language === 'en') return 'en-US';
  return fallbackLocale;
};

export const deriveCheckoutDeliveryPromise = (params: {
  currency: string;
  locale?: string;
  language?: Language;
  now?: Date;
}) => getDeliveryPromise({
  currency: params.currency,
  locale: params.language
    ? resolveCheckoutDeliveryLocale(params.language, params.locale || 'en-US')
    : (params.locale || 'en-US'),
  now: params.now,
});

export const deriveCheckoutAddOnTarget = (params: {
  cartTotal: number;
  freeShippingUnlocked: boolean;
  freeShippingThreshold: number;
  currency: string;
}) => getNearestCartBenefitTarget(
  params.cartTotal,
  params.freeShippingUnlocked ? 0 : params.freeShippingThreshold,
  params.currency,
);

export const resolveAvailableCheckoutCoupons = (couponQuote: CouponQuote | null) =>
  (couponQuote && Array.isArray(couponQuote.availableCoupons) ? couponQuote.availableCoupons : []);

export const buildCheckoutSelectedAddressLabel = (params: {
  t: CheckoutTranslationFn;
  selectedSavedAddress?: Pick<UserAddress, 'recipientName' | 'address'> | null;
}): string => (
  params.selectedSavedAddress
    ? `${params.selectedSavedAddress.recipientName || params.t('pages.checkout.address')}: ${params.selectedSavedAddress.address}`
    : params.t('pages.checkout.useNewAddress')
);

export const buildCheckoutAddressGroupLabel = (params: {
  t: CheckoutTranslationFn;
  selectedAddressLabel: string;
}): string => `${params.t('pages.checkout.address')}: ${params.selectedAddressLabel}`;

export const buildCheckoutRegionInputLabel = (t: CheckoutTranslationFn): string => (
  `${t('pages.checkout.region')}: ${t('pages.checkout.regionRequired')}`
);

export const buildCheckoutCouponSelectLabel = (t: CheckoutTranslationFn): string => (
  `${t('pages.checkout.coupon')}: ${t('pages.checkout.selectCoupon')}`
);

export const buildCheckoutSubmitActionLabel = (params: {
  t: CheckoutTranslationFn;
  shippingQuoteReady: boolean;
  payableAmountText: string;
  shippingPolicyText: string;
  selectedPaymentMethodLabel: string;
}): string => (
  params.shippingQuoteReady
    ? `${params.t('pages.checkout.submitWithAmount', { amount: params.payableAmountText })}: ${params.t('pages.checkout.paymentMethod')} ${params.selectedPaymentMethodLabel}`
    : `${params.shippingPolicyText}: ${params.t('pages.checkout.paymentMethod')} ${params.selectedPaymentMethodLabel}`
);

export const buildCheckoutConfirmationActionLabel = (params: {
  t: CheckoutTranslationFn;
  checkoutBlockingAction: unknown;
  checkoutNextActionLabel: string;
  checkoutSubmitActionLabel: string;
}): string => (
  params.checkoutBlockingAction
    ? `${params.t('pages.checkout.nextActionTitle')}: ${params.checkoutNextActionLabel}`
    : `${params.t('pages.checkout.nextActionReadyTitle')}: ${params.checkoutSubmitActionLabel}`
);

export const buildCheckoutSubmitTooltip = (params: {
  checkoutSubmitDisabled: boolean;
  checkoutSubmitDisabledReason?: string | null;
  checkoutSubmitActionLabel: string;
}): string => (
  params.checkoutSubmitDisabled && params.checkoutSubmitDisabledReason
    ? params.checkoutSubmitDisabledReason
    : params.checkoutSubmitActionLabel
);

export const resolveCheckoutNewAddressReady = (params: {
  recipientName?: string | null;
  phone?: string | null;
  region?: string[] | null;
  postalCode?: string | null;
  shippingAddress?: string | null;
}): boolean => Boolean(
  hasCompleteCheckoutRecipientName(params.recipientName)
    && isLikelyPhone(params.phone)
    && Array.isArray(params.region)
    && params.region.length > 0
    && isValidCheckoutPostalCode(params.postalCode, params.region)
    && hasCompleteCheckoutDetailAddress(params.shippingAddress),
);

export const resolveCheckoutSelectedAddressReady = (params: {
  selectedAddressId: string | number | null | undefined;
  newAddressReady: boolean;
  selectedSavedAddress?: UserAddress | null;
}): boolean => (
  params.selectedAddressId === 'new'
    ? params.newAddressReady
    : isCompleteSavedAddress(params.selectedSavedAddress)
);

export type CheckoutAddressChoiceId = number | 'new';

/** Ordered values for the saved-address radiogroup, including its new-address exit. */
export const getCheckoutAddressChoiceIds = (
  addresses: Array<Pick<UserAddress, 'id'>>,
): CheckoutAddressChoiceId[] => {
  const choices: CheckoutAddressChoiceId[] = [];
  for (const address of addresses) choices.push(address.id);
  choices.push('new');
  return choices;
};

/** Native radio-style navigation for saved checkout addresses. */
export const getNextCheckoutAddressChoiceId = (
  choices: CheckoutAddressChoiceId[],
  currentChoiceId: CheckoutAddressChoiceId,
  key: string,
): CheckoutAddressChoiceId | null => {
  if (choices.length === 0) return null;

  if (key === 'Home') return choices[0];
  if (key === 'End') return choices[choices.length - 1];

  const direction = key === 'ArrowRight' || key === 'ArrowDown'
    ? 1
    : key === 'ArrowLeft' || key === 'ArrowUp'
      ? -1
      : 0;
  if (!direction) return null;

  const currentIndex = Math.max(0, choices.findIndex((choiceId) => choiceId === currentChoiceId));
  return choices[(currentIndex + direction + choices.length) % choices.length];
};

/** Assemble CheckoutMainShell prop bag in one pure surface for residual modularization. */
export const buildCheckoutMainShellProps = <T extends Record<string, unknown>>(props: T): T => props;

/** Early-return shell prop bags — keep Checkout page free of inline shell object literals. */
export const buildCheckoutLoadingShellProps = <T extends Record<string, unknown>>(props: T): T => props;

export const buildCheckoutPaymentPendingShellProps = <T extends Record<string, unknown>>(props: T): T => props;

export const buildCheckoutPaymentActiveShellProps = <T extends Record<string, unknown>>(props: T): T => props;

export const buildCheckoutCartLoadErrorShellProps = <T extends Record<string, unknown>>(props: T): T => props;

export const buildCheckoutEmptyShellProps = <T extends Record<string, unknown>>(props: T): T => props;


export type CheckoutPaymentUnavailableRecoveryIntent =
  | 'retry'
  | 'support'
  | 'cart'
  | 'browse'
  | 'coupons';

export type CheckoutPaymentUnavailableRecoveryDescriptor = {
  key: string;
  label: string;
  iconKey?: 'support' | 'cart' | 'shopping' | 'gift';
  intent: CheckoutPaymentUnavailableRecoveryIntent;
  primary?: boolean;
};

export const buildCheckoutPaymentUnavailableRecoveryDescriptors = (params: {
  t: CheckoutTranslationFn;
}): CheckoutPaymentUnavailableRecoveryDescriptor[] => [
  {
    key: 'retry',
    label: params.t('messages.retry'),
    intent: 'retry',
    primary: true,
  },
  {
    key: 'support',
    label: params.t('pages.profile.contactSupport'),
    iconKey: 'support',
    intent: 'support',
  },
  {
    key: 'cart',
    label: params.t('pages.cart.title'),
    iconKey: 'cart',
    intent: 'cart',
  },
  {
    key: 'browse',
    label: params.t('pages.cart.browse'),
    iconKey: 'shopping',
    intent: 'browse',
  },
  {
    key: 'coupons',
    label: params.t('nav.coupons'),
    iconKey: 'gift',
    intent: 'coupons',
  },
];
