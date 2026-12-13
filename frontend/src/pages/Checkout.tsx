import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from '../components/ShopIcon';
import { Form } from 'antd';
import ShopButton from '../components/ShopButton';
import ShopConfirm from '../components/ShopConfirm';
import type { FormInstance } from 'antd/es/form';
import { useNavigate } from 'react-router-dom';
import { addressApi, couponApi, createApiAbortController, loyaltyApi } from '../api';
import type { CartItem, CouponQuote, GuestPromoQuoteResponse, LoyaltyRewardOption, OrderCustomer, OrderInvoicePayload, PaymentCustomer, PaymentChannel, ProductPublic as Product, UserAddress } from '../types';
import { useLanguage, type Language } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useCheckoutPaymentLifecycle } from '../hooks/useCheckoutPaymentLifecycle';
import { useCheckoutCartBootstrap } from '../hooks/useCheckoutCartBootstrap';
import { useCheckoutCouponQuote } from '../hooks/useCheckoutCouponQuote';
import { useCheckoutAddressHydrate } from '../hooks/useCheckoutAddressHydrate';
import { useCheckoutGuestDraft } from '../hooks/useCheckoutGuestDraft';
import { useCheckoutPaymentChannels } from '../hooks/useCheckoutPaymentChannels';
import { useCheckoutRegionCascader } from '../hooks/useCheckoutRegionCascader';
import { useCheckoutGiftCelebration } from '../hooks/useCheckoutGiftCelebration';
import { useCheckoutOrderActions } from '../hooks/useCheckoutOrderActions';
import { useCheckoutConversionCoach } from '../hooks/useCheckoutConversionCoach';
import { useCheckoutCartTotals, useCheckoutDerivedTotals } from '../hooks/useCheckoutDerivedTotals';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { createPaymentMethodDetails } from '../utils/paymentMethods';
import { useMarket } from '../hooks/useMarket';
import { formatSelectedSpecs } from '../utils/selectedSpecs';
import { getGuestCartItems } from '../utils/guestCart';
import { clearCheckoutCartItemIds, hasAuthenticatedCartSession, readCheckoutCartItemIds, syncCheckoutCartItemIds } from '../utils/cartSession';
import { getApiErrorMessage } from '../utils/apiError';
import { dispatchDomEvent } from '../utils/domEvents';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { saveGuestSupportContext } from '../utils/guestSupportContext';
import { getSessionStorageItem, setSessionStorageItem, removeSessionStorageItem } from '../utils/safeStorage';
import {
  CheckoutCartLoadErrorShell,
  CheckoutEmptyShell,
  CheckoutLoadingShell,
  CheckoutPaymentActiveShell,
  CheckoutPaymentPendingShell,
} from '../components/checkout/CheckoutShellStates';
import { CheckoutMainShell } from '../components/checkout/CheckoutMainShell';
import { CheckoutBillingContext } from '../components/checkout/CheckoutFormSections';
import {
  buildCheckoutAddressGroupLabel,
  checkoutPaymentActions,
  checkoutConfirmationKey,
  buildCheckoutMainShellProps,
  buildCheckoutLoadingShellProps,
  buildCheckoutPaymentPendingShellProps,
  buildCheckoutPaymentActiveShellProps,
  buildCheckoutCartLoadErrorShellProps,
  buildCheckoutEmptyShellProps,
  buildCheckoutPaymentUnavailableRecoveryDescriptors,
  buildCheckoutConfirmationActionLabel,
  buildCheckoutCouponSelectLabel,
  buildCheckoutFieldErrorMap,
  buildCheckoutHeroHighlights,
  buildCheckoutRegionInputLabel,
  buildCheckoutSelectedAddressLabel,
  buildCheckoutSubmitActionLabel,
  buildCheckoutSubmitTooltip,
  buildCheckoutSummaryCards,
  buildCheckoutValidationAnnouncement,
  checkoutGuestDraftFieldNames,
  firstCheckoutRegionPath,
  firstFilledCheckoutText,
  getRecommendedPaymentMethod,
  getCheckoutAddressChoiceIds,
  getCheckoutCouponErrorMessage,
  getNextCheckoutAddressChoiceId,
  getSavedAddressDetail,
  getSavedAddressPostalCode,
  getSavedAddressRegionPath,
  hasHydratableCheckoutValue,
  isCompleteSavedAddress,
  isLikelyCheckoutEmail,
  isLikelyPhone,
  isPurchasable,
  isValidCheckoutPostalCode,
  mergeDefinedCheckoutFields,
  normalizeCheckoutEmail,
  normalizeCheckoutPhone,
  normalizeCheckoutPostalCode,
  normalizeCheckoutText,
  normalizeCouponQuote,
  normalizeLikelyCheckoutPhone,
  resolveCheckoutDeliveryLocale,
  resolveCheckoutNewAddressReady,
  resolveCheckoutSelectedAddressReady,
  resolveCheckoutSubmitState,
  toSafeMoney,
  readCheckoutGuestDraftFields,
  readCheckoutPendingOrder,
  type CheckoutFormFieldName,
  type CheckoutValidationField,
  type CheckoutFormSnapshot,
  type CheckoutFormValues,
  type CheckoutMessageType,
  type CheckoutPendingOrderSnapshot,
} from '../utils/checkoutHelpers';
import {
  focusFirstCheckoutValidationError,
  scrollCheckoutFieldIntoMobileView,
} from '../utils/checkoutDom';
import './Checkout.css';

export {
  buildCheckoutValidationAnnouncement,
  buildCheckoutFieldErrorMap,
  areSameIds,
  CHECKOUT_GUEST_DRAFT_KEY,
  CHECKOUT_IDEMPOTENCY_KEY,
  CHECKOUT_PENDING_ORDER_KEY,
  checkoutPaymentPollResultKey,
  estimateCouponDiscount,
  findBestCoupon,
  formatCheckoutDateTime,
  getCheckoutCouponErrorMessage,
  getCartItemLowStockCount,
  getCheckoutAddressChoiceIds,
  getNextCheckoutAddressChoiceId,
  isCompleteSavedAddress,
  isPurchasable,
  isValidCheckoutPostalCode,
  normalizeCheckoutText,
  parseCartItemSelectedSpecs,
  parseCheckoutPaymentPollResult,
  parseCheckoutPendingOrderSnapshot,
  resolveCheckoutPaymentMethod,
  resolveGuestRestorePrice,
  toSafeMoney,
  createCheckoutIdempotencyKey,
  readCheckoutPendingOrder,
  persistCheckoutPendingOrder,
  readCheckoutGuestDraftFields,
  getOrCreateCheckoutIdempotencyKey,
} from '../utils/checkoutHelpers';

const LOYALTY_UPDATED_EVENT = 'shop:loyalty-updated';
const PENDING_CHECKOUT_PROMO_KEY = 'shop:pending-checkout-promo';

const GUEST_PROMO_REASON_CODES = new Set([
  'CODE_REQUIRED',
  'INVALID_CODE',
  'COUPON_NOT_FOUND',
  'COUPON_INACTIVE',
  'COUPON_NOT_STARTED',
  'COUPON_EXPIRED',
  'COUPON_OUT_OF_STOCK',
  'EMPTY_CART',
  'SCOPE_NOT_APPLICABLE',
  'MIN_SPEND_NOT_MET',
  'COUPON_NOT_APPLICABLE',
]);

const createLoyaltyRedeemIdempotencyKey = (rewardCode: string): string => {
  const randomPart = typeof window !== 'undefined' && window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `loy-chk-${rewardCode}-${randomPart}`.slice(0, 80);
};

const readGuestCartSnapshot = () => {
  const items = getGuestCartItems();
  return Array.isArray(items) ? items : [];
};

const areCheckoutFieldErrorMapsEqual = (current: Record<string, string>, next: Record<string, string>) => {
  const currentKeys = Object.keys(current);
  const nextKeys = Object.keys(next);
  return currentKeys.length === nextKeys.length
    && currentKeys.every((key) => current[key] === next[key]);
};

const isCheckoutFormValidationError = (error: unknown): error is { errorFields: CheckoutValidationField[] } => (
  typeof error === 'object'
  && error !== null
  && 'errorFields' in error
  && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

type CheckoutFormInstance = FormInstance<CheckoutFormValues>;

type CheckoutContentProps = {
  form: CheckoutFormInstance;
};

const CheckoutContent: React.FC<CheckoutContentProps> = ({ form }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [addressLoadFailed, setAddressLoadFailed] = useState(false);
  const [cartLoadError, setCartLoadError] = useState<string | null>(null);
  const [checkoutReloadKey, setCheckoutReloadKey] = useState(0);
  const [selectedAddressId, setSelectedAddressId] = useState<number | 'new'>('new');
  const [editingAddressId, setEditingAddressId] = useState<number | null>(null);
  const [editingAddressIsDefault, setEditingAddressIsDefault] = useState(false);
  const [savingEditedAddress, setSavingEditedAddress] = useState(false);
  const [deletingAddressId, setDeletingAddressId] = useState<number | null>(null);
  const [settingDefaultAddressId, setSettingDefaultAddressId] = useState<number | null>(null);
  const savingEditedAddressRef = React.useRef(false);
  const deletingAddressIdsRef = React.useRef(new Set<number>());
  const settingDefaultAddressIdsRef = React.useRef(new Set<number>());
  const [saveNewAddressToBook, setSaveNewAddressToBook] = useState(false);
  const [setNewAddressAsDefault, setSetNewAddressAsDefault] = useState(false);
  const initialPendingOrderRef = React.useRef<CheckoutPendingOrderSnapshot | null>(null);
  if (initialPendingOrderRef.current === null) {
    initialPendingOrderRef.current = readCheckoutPendingOrder();
  }
  const initialPendingOrder = initialPendingOrderRef.current;
  const [createdOrder, setCreatedOrder] = useState<OrderCustomer | null>(() => initialPendingOrder?.order || null);
  const [payment, setPayment] = useState<PaymentCustomer | null>(null);
  const [guestPaymentEmail, setGuestPaymentEmail] = useState<string | undefined>(() => initialPendingOrder?.guestPaymentEmail);
  const [pendingPaymentMethod, setPendingPaymentMethod] = useState<string>(() => initialPendingOrder?.paymentMethod || 'STRIPE');
  const submittedCartItemsRef = React.useRef<CartItem[]>(initialPendingOrder?.cartItems || []);
  const submittedCartAuthenticated = initialPendingOrder?.authenticated;
  const [paymentCreateError, setPaymentCreateError] = useState<string | null>(null);
  const paymentCreateRequestSeqRef = React.useRef(0);
  // Commercial: never enable in production builds. Opt-in only for local/dev QA.
  const paymentSimulationEnabled = process.env.NODE_ENV !== 'production'
    && process.env.REACT_APP_ENABLE_PAYMENT_SIMULATION === 'true';
  const [simulatingPayment, setSimulatingPayment] = useState(false);
  const [cancelingPayment, setCancelingPayment] = useState(false);
  const [rollbackConfirmOpen, setRollbackConfirmOpen] = useState(false);
  const [changedTotal, setChangedTotal] = useState<{ previous: number; current: number } | null>(null);
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>([]);
  const [settledChannelKey, setSettledChannelKey] = useState<string | null>(null);
  const [paymentChannelsError, setPaymentChannelsError] = useState<string | null>(null);
  const [paymentChannelsReloadKey, setPaymentChannelsReloadKey] = useState(0);
  const paymentChannelsRequestSeqRef = React.useRef(0);
  const [giftCelebrationOpen, setGiftCelebrationOpen] = useState(false);
  const [giftCelebrated, setGiftCelebrated] = useState(false);
  const [giftBannerDismissed, setGiftBannerDismissed] = useState(false);
  const [couponQuote, setCouponQuote] = useState<CouponQuote | null>(null);
  const [couponQuoteStatus, setCouponQuoteStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [couponQuoteErrorMessage, setCouponQuoteErrorMessage] = useState<string | null>(null);
  const [couponSelectionErrorMessage, setCouponSelectionErrorMessage] = useState<string | null>(null);
  const [selectedUserCouponId, setSelectedUserCouponId] = useState<number | null>(null);
  const [appliedAuthCouponCode, setAppliedAuthCouponCode] = useState('');
  const [couponManuallyChanged, setCouponManuallyChanged] = useState(false);
  const [couponQuoteRefreshKey, setCouponQuoteRefreshKey] = useState(0);
  const [promoCode, setPromoCode] = useState('');
  const [appliedGuestPromoCode, setAppliedGuestPromoCode] = useState('');
  const [appliedGuestPromoQuote, setAppliedGuestPromoQuote] = useState<GuestPromoQuoteResponse | null>(null);
  const [promoCodeApplying, setPromoCodeApplying] = useState(false);
  const [promoCodeFeedback, setPromoCodeFeedback] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const guestPromoAbortRef = React.useRef<AbortController | null>(null);
  const appliedGuestPromoCartKeyRef = React.useRef('');
  const pendingPromoConsumedRef = React.useRef('');
  const [loyaltyTierMultiplier, setLoyaltyTierMultiplier] = useState<number>(1);
  const [loyaltyPointsBalance, setLoyaltyPointsBalance] = useState<number | null>(null);
  const [loyaltyRewardCatalog, setLoyaltyRewardCatalog] = useState<LoyaltyRewardOption[]>([]);
  const [redeemingLoyaltyCode, setRedeemingLoyaltyCode] = useState<string | null>(null);
  const redeemingLoyaltyCodeRef = React.useRef<string | null>(null);
  const [loyaltyRedeemFeedback, setLoyaltyRedeemFeedback] = useState<{ type: 'success' | 'info' | 'warning' | 'error'; text: string } | null>(null);
  const redeemedLoyaltyTrackingRef = React.useRef<{
    couponId: number;
    thresholdMxn: number;
    previousQuote: CouponQuote | null;
    resolvedOnce: boolean;
  } | null>(null);
  const [customerNote, setCustomerNote] = useState('');
  const [taxInvoice, setTaxInvoice] = useState<OrderInvoicePayload>({
    invoiceRequested: false,
    taxRfc: '',
    taxLegalName: '',
    taxCfdiUse: 'G03',
    taxPostalCode: '',
    taxRegime: '',
  });
  const [supportPanelOpen, setSupportPanelOpen] = useState(false);
  const [checkoutValidationAnnouncement, setCheckoutValidationAnnouncementState] = useState('');
  const [checkoutFieldErrors, setCheckoutFieldErrorsState] = useState<Record<string, string>>({});
  const checkoutValidationAnnouncementRef = React.useRef('');
  const checkoutFieldErrorsRef = React.useRef<Record<string, string>>({});
  const [checkoutStatusAnnouncement, setCheckoutStatusAnnouncement] = useState<{ id: number; text: string } | null>(null);
  const initialCheckoutDraftRef = React.useRef<CheckoutFormSnapshot | null>(null);
  if (initialCheckoutDraftRef.current === null) {
    initialCheckoutDraftRef.current = readCheckoutGuestDraftFields() || {};
  }
  const [checkoutFormSnapshot, setCheckoutFormSnapshot] = useState<CheckoutFormSnapshot>(() => initialCheckoutDraftRef.current || {});
  const checkoutFormSnapshotRef = React.useRef<CheckoutFormSnapshot>(initialCheckoutDraftRef.current || {});
  const [, setFormHydrationRevision] = useState(0);
  const submittingRef = React.useRef(false);
  const paymentRetryingRef = React.useRef(false);
  const paymentSimulatingRef = React.useRef(false);
  const couponAutoSelectedQuoteRef = React.useRef<{ cartKey: string; couponId: number } | null>(null);
  const checkoutStatusAnnouncementIdRef = React.useRef(0);
  const mountedRef = React.useRef(true);
  const { t, language } = useLanguage();
  usePageTitle(t('pages.checkout.title'));
  useDocumentMeta({
    title: t('pages.checkout.title'),
    description: t('common.siteDescription'),
    path: '/checkout',
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });
  const checkoutLocalizationRef = React.useRef({ t, language });
  const announceCheckoutStatus = useCallback((messageText: string) => {
    const text = normalizeCheckoutText(messageText, 500);
    if (!text || !mountedRef.current) return;
    checkoutStatusAnnouncementIdRef.current += 1;
    setCheckoutStatusAnnouncement({ id: checkoutStatusAnnouncementIdRef.current, text });
  }, []);
  const showCheckoutMessage = useCallback((type: CheckoutMessageType, messageText: string) => {
    announceCheckoutStatus(messageText);
    announceAccessibleMessage(messageText, type);
  }, [announceCheckoutStatus]);
  const setCheckoutValidationAnnouncement = useCallback((next: React.SetStateAction<string>) => {
    const resolved = typeof next === 'function'
      ? (next as (current: string) => string)(checkoutValidationAnnouncementRef.current)
      : next;
    if (checkoutValidationAnnouncementRef.current === resolved) return;
    checkoutValidationAnnouncementRef.current = resolved;
    setCheckoutValidationAnnouncementState(resolved);
  }, []);
  const updateCheckoutValidationAnnouncement = useCallback((fields: CheckoutValidationField[]) => {
    const nextAnnouncement = buildCheckoutValidationAnnouncement(fields, t);
    const nextFieldErrors = buildCheckoutFieldErrorMap(fields);
    if (checkoutValidationAnnouncementRef.current !== nextAnnouncement) {
      checkoutValidationAnnouncementRef.current = nextAnnouncement;
      setCheckoutValidationAnnouncementState(nextAnnouncement);
    }
    if (!areCheckoutFieldErrorMapsEqual(checkoutFieldErrorsRef.current, nextFieldErrors)) {
      checkoutFieldErrorsRef.current = nextFieldErrors;
      setCheckoutFieldErrorsState(nextFieldErrors);
    }
  }, [t]);
  const renderCheckoutFieldErrorExtra = useCallback((fieldName: string) => {
    const message = checkoutFieldErrors[fieldName];
    if (!message) {
      return undefined;
    }
    return (
      <span className="checkout-page__fieldErrorDescription">
        {message}
      </span>
    );
  }, [checkoutFieldErrors]);
  const checkoutCartItemName = (item: Pick<CartItem, 'productId' | 'productName'>) => (
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId })
  );
  const dateLocale = resolveCheckoutDeliveryLocale(language);
  useEffect(() => {
    checkoutLocalizationRef.current = { t, language };
  }, [language, t]);
  const mergeCheckoutFormSnapshot = useCallback((updates: CheckoutFormSnapshot, preserveHydratedValues = false) => {
    setCheckoutFormSnapshot((current) => {
      const hydrated = preserveHydratedValues
        ? checkoutGuestDraftFieldNames.reduce((next, fieldName) => {
          if (
            Object.prototype.hasOwnProperty.call(updates || {}, fieldName)
            || hasHydratableCheckoutValue(next[fieldName])
          ) {
            return next;
          }
          const hydratedValue = checkoutFormSnapshotRef.current[fieldName]
            ?? initialCheckoutDraftRef.current?.[fieldName];
          return hasHydratableCheckoutValue(hydratedValue)
            ? { ...next, [fieldName]: hydratedValue }
            : next;
        }, { ...current } as CheckoutFormSnapshot)
        : current;
      const next = mergeDefinedCheckoutFields(hydrated, updates);
      checkoutFormSnapshotRef.current = next;
      return next;
    });
  }, []);
  const watchedPaymentMethodRaw = Form.useWatch('paymentMethod', form);
  const watchedPaymentMethod = typeof watchedPaymentMethodRaw === 'string' ? watchedPaymentMethodRaw : undefined;
  const watchedGuestEmail = Form.useWatch('guestEmail', form);
  const watchedRecipientName = Form.useWatch('recipientName', form);
  const watchedPhone = Form.useWatch('phone', form);
  const watchedRegion = Form.useWatch('region', form);
  const watchedShippingAddress = Form.useWatch('shippingAddress', form);
  const watchedPostalCode = Form.useWatch('postalCode', form);
  const { currency, market, formatMoney } = useMarket();
  const channelRequestKey = `${currency}:${paymentChannelsReloadKey}`;
  const paymentChannelsLoading = settledChannelKey !== channelRequestKey;
  const checkoutMarket = useMemo(
    () => ({ ...market, locale: dateLocale }),
    [dateLocale, market],
  );
  const paymentMethodDetails = useMemo(
    () => paymentChannelsLoading ? [] : createPaymentMethodDetails(paymentChannels, { currency }),
    [currency, paymentChannels, paymentChannelsLoading],
  );
  const paymentMethodsAvailable = !paymentChannelsLoading && paymentMethodDetails.length > 0;
  const isGuestCheckout = !hasAuthenticatedCartSession();
  const hasCheckoutItems = cartItems.length > 0;
  const openSupport = useCallback(() => {
    const token = hasAuthenticatedCartSession();
    const guestOrderNo = createdOrder?.orderNo;
    const guestEmail = guestPaymentEmail || normalizeCheckoutEmail(checkoutFormSnapshot.guestEmail ?? watchedGuestEmail);
    if (!token && (!guestOrderNo || !guestEmail)) {
      dispatchDomEvent('shop:open-support');
      return;
    }
    if (!token && guestOrderNo && guestEmail) {
      saveGuestSupportContext({ orderNo: guestOrderNo, email: guestEmail });
    }
    dispatchDomEvent('shop:open-support', token ? undefined : { orderNo: guestOrderNo, email: guestEmail });
  }, [checkoutFormSnapshot.guestEmail, createdOrder?.orderNo, guestPaymentEmail, watchedGuestEmail]);
  const reloadPaymentChannels = useCallback(() => {
    setPaymentChannelsReloadKey((key) => key + 1);
  }, []);
  const paymentUnavailableRecoveryActions = (
    <div className="checkout-page__paymentUnavailableActions" data-checkout-payment-unavailable-recovery="true">
      {buildCheckoutPaymentUnavailableRecoveryDescriptors({ t }).map((item) => {
        const iconPath = item.iconKey === 'support'
          ? SI.support
          : item.iconKey === 'cart'
            ? SI.cart
            : item.iconKey === 'shopping'
              ? SI.shopping
              : item.iconKey === 'gift'
                ? SI.gift
                : undefined;
        const onClick = () => {
          if (item.intent === 'retry') {
            reloadPaymentChannels();
            return;
          }
          if (item.intent === 'support') {
            openSupport();
            return;
          }
          if (item.intent === 'cart') {
            navigate('/cart');
            return;
          }
          if (item.intent === 'browse') {
            navigate('/products');
            return;
          }
          navigate('/coupons');
        };
        return (
          <ShopButton
            key={item.key}
            size="small"
            type={item.primary ? 'primary' : undefined}
            loading={item.intent === 'retry' ? paymentChannelsLoading : undefined}
            icon={iconPath ? <ShopIcon path={iconPath} /> : undefined}
            aria-label={item.label}
            title={item.label}
            onClick={onClick}
          >
            {item.label}
          </ShopButton>
        );
      })}
    </div>
  );
  const recommendedPaymentMethod = useMemo(
    () => getRecommendedPaymentMethod(paymentChannels, currency),
    [currency, paymentChannels],
  );
  const selectCheckoutPaymentMethod = useCallback((methodValue: string) => {
    if (!paymentMethodDetails.some((method) => method.value === methodValue)) {
      return;
    }
    form.setFieldsValue({ paymentMethod: methodValue });
    setSessionStorageItem('checkoutPaymentMethod', methodValue);
  }, [form, paymentMethodDetails]);
  const focusCheckoutPaymentMethod = useCallback((methodValue: string) => {
    window.requestAnimationFrame(() => {
      const target = Array.from(document.querySelectorAll<HTMLButtonElement>('.checkout-page__paymentMethod'))
        .find((button) => button.dataset.paymentMethod === methodValue);
      target?.focus();
    });
  }, []);
  const focusCheckoutAddressChoice = useCallback((addressId: number | 'new') => {
    window.requestAnimationFrame(() => {
      const target = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-checkout-address-choice]'))
        .find((button) => button.dataset.checkoutAddressChoice === String(addressId));
      target?.focus();
    });
  }, []);
  const handleSelectAddress = useCallback((addressId: number | 'new') => {
    setEditingAddressId(null);
    setEditingAddressIsDefault(false);
    setSelectedAddressId(addressId);
  }, []);
  const handleCheckoutAddressKeyDown = useCallback((event: React.KeyboardEvent<HTMLButtonElement>, addressId: number | 'new') => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleSelectAddress(addressId);
      return;
    }

    const nextAddressId = getNextCheckoutAddressChoiceId(
      getCheckoutAddressChoiceIds(addresses),
      addressId,
      event.key,
    );
    if (nextAddressId === null) return;

    event.preventDefault();
    handleSelectAddress(nextAddressId);
    focusCheckoutAddressChoice(nextAddressId);
  }, [addresses, focusCheckoutAddressChoice, handleSelectAddress]);
  const handleCheckoutPhoneBlur = useCallback((event: React.FocusEvent<HTMLInputElement>) => {
    form.setFieldValue('phone', normalizeLikelyCheckoutPhone(event.target.value));
    window.setTimeout(() => {
      form.validateFields(['phone']).catch(() => undefined);
    }, 0);
  }, [form]);
  const {
    checkoutRegionCascaderOpen,
    regionOptions,
    regionOptionsLoading,
    loadCheckoutRegionOptions,
    setCheckoutRegionCascaderVisibility,
    closeCheckoutRegionCascader,
  } = useCheckoutRegionCascader({
    language,
    mountedRef,
    showCheckoutMessage,
    t,
  });

  const isCheckoutRegionCascaderTarget = (target: HTMLElement | null) => Boolean(
    target?.closest('.ant-cascader, .shop-cascader-wrap, .shop-cascader, .shop-cascader__popup'),
  );
  const handleCheckoutFormFocusCapture = useCallback((event: React.FocusEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (!isCheckoutRegionCascaderTarget(target)) {
      closeCheckoutRegionCascader();
    }
    // Commercial mobile: keep focused checkout controls visible above the soft keyboard.
    scrollCheckoutFieldIntoMobileView(target, 'checkout-address-card');
  }, [closeCheckoutRegionCascader]);
  const handleCheckoutFormPointerDownCapture = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (!isCheckoutRegionCascaderTarget(target)) {
      closeCheckoutRegionCascader();
    }
  }, [closeCheckoutRegionCascader]);
  const handlePaymentMethodKeyDown = useCallback((event: React.KeyboardEvent<HTMLButtonElement>, methodValue: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectCheckoutPaymentMethod(methodValue);
      return;
    }

    const directionByKey: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };
    const direction = directionByKey[event.key];
    if (!direction || paymentMethodDetails.length === 0) {
      return;
    }

    event.preventDefault();
    const currentIndex = Math.max(0, paymentMethodDetails.findIndex((method) => method.value === methodValue));
    const nextIndex = (currentIndex + direction + paymentMethodDetails.length) % paymentMethodDetails.length;
    const nextValue = paymentMethodDetails[nextIndex].value;
    selectCheckoutPaymentMethod(nextValue);
    focusCheckoutPaymentMethod(nextValue);
  }, [focusCheckoutPaymentMethod, paymentMethodDetails, selectCheckoutPaymentMethod]);

  useEffect(() => {
    mountedRef.current = true;
    document.body.classList.add('checkout-page-active');
    return () => {
      mountedRef.current = false;
      document.body.classList.remove('checkout-page-active');
      document.body.classList.remove('checkout-region-cascader-open');
    };
  }, []);

  useCheckoutPaymentChannels({
    checkoutLocalizationRef,
    currency,
    form,
    hasCheckoutItems,
    mountedRef,
    paymentChannelsReloadKey,
    paymentChannelsRequestSeqRef,
    setPaymentChannels,
    channelRequestKey,
    setPaymentChannelsError,
    setSettledChannelKey,
  });

  useCheckoutCartBootstrap({
    checkoutReloadKey,
    form,
    language,
    mountedRef,
    mergeCheckoutFormSnapshot,
    navigate,
    setCartItems,
    setAddresses,
    setAddressLoadFailed,
    setCartLoadError,
    setLoading,
    setSelectedAddressId,
    setSelectedUserCouponId,
    setCouponQuote,
    setCouponQuoteErrorMessage,
    setCouponSelectionErrorMessage,
    setFormHydrationRevision,
    showCheckoutMessage,
    t,
  });

  useCheckoutAddressHydrate({
    addresses,
    editingAddressId,
    form,
    hasCheckoutItems,
    isGuestCheckout,
    mergeCheckoutFormSnapshot,
    selectedAddressId,
    setFormHydrationRevision,
  });

  const handleStartEditAddress = useCallback((address: UserAddress) => {
    if (savingEditedAddressRef.current) return;
    setSelectedAddressId(address.id);
    setEditingAddressId(address.id);
    setEditingAddressIsDefault(Boolean(address.isDefault));
    void loadCheckoutRegionOptions();
  }, [loadCheckoutRegionOptions]);

  const handleCancelEditAddress = useCallback(() => {
    if (savingEditedAddressRef.current) return;
    setEditingAddressId(null);
    setEditingAddressIsDefault(false);
  }, []);

  const handleSaveEditedAddress = useCallback(async () => {
    if (!mountedRef.current || editingAddressId === null || savingEditedAddressRef.current) return;
    if (typeof addressApi?.update !== 'function') {
      showCheckoutMessage('error', t('pages.checkout.addressUpdateFailed'));
      return;
    }
    savingEditedAddressRef.current = true;
    try {
      const values = await form.validateFields(['recipientName', 'phone', 'region', 'shippingAddress', 'postalCode']);
      if (!mountedRef.current) return;
      setSavingEditedAddress(true);
      const regionPath = (Array.isArray(values.region) ? values.region : [])
        .map((segment) => normalizeCheckoutText(segment, 120))
        .filter(Boolean);
      const recipientName = normalizeCheckoutText(values.recipientName, 80);
      const phone = normalizeCheckoutPhone(values.phone);
      const postalCode = normalizeCheckoutPostalCode(values.postalCode);
      const detailAddress = normalizeCheckoutText(values.shippingAddress, 260);
      const fullAddress = [regionPath.join(' '), postalCode, detailAddress].filter(Boolean).join(' ');
      const payload = {
        recipientName,
        phone,
        region: regionPath,
        postalCode,
        detailAddress,
        address: fullAddress,
        isDefault: Boolean(editingAddressIsDefault),
      };
      const response = await addressApi.update(editingAddressId, payload);
      if (!mountedRef.current) return;
      const existing = addresses.find((item) => item.id === editingAddressId);
      const updatedAddress: UserAddress = {
        ...(existing || { id: editingAddressId }),
        ...(response?.data || {}),
        ...payload,
        id: response?.data?.id ?? editingAddressId,
      };
      setAddresses((current) => current.map((item) => {
        if (item.id === updatedAddress.id) return updatedAddress;
        return updatedAddress.isDefault ? { ...item, isDefault: false } : item;
      }));
      setSelectedAddressId(updatedAddress.id);
      setEditingAddressId(null);
      setEditingAddressIsDefault(false);
      setCheckoutValidationAnnouncement('');
      showCheckoutMessage('success', t('pages.checkout.addressUpdatedSuccess'));
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      if (isCheckoutFormValidationError(error)) {
        updateCheckoutValidationAnnouncement(error.errorFields);
        focusFirstCheckoutValidationError(error.errorFields);
        return;
      }
      showCheckoutMessage('error', getApiErrorMessage(error, t('pages.checkout.addressUpdateFailed'), language));
    } finally {
      savingEditedAddressRef.current = false;
      if (mountedRef.current) {
        setSavingEditedAddress(false);
      }
    }
  }, [
    addresses,
    editingAddressId,
    editingAddressIsDefault,
    form,
    language,
    setCheckoutValidationAnnouncement,
    showCheckoutMessage,
    t,
    updateCheckoutValidationAnnouncement,
  ]);

  const handleDeleteSavedAddress = useCallback(async (addressId: number) => {
    if (!mountedRef.current || deletingAddressIdsRef.current.has(addressId)) return;
    if (typeof addressApi?.delete !== 'function') {
      showCheckoutMessage('error', t('pages.checkout.addressDeleteFailed'));
      return;
    }
    deletingAddressIdsRef.current.add(addressId);
    setDeletingAddressId(addressId);
    try {
      await addressApi.delete(addressId);
      if (!mountedRef.current) return;
      const remaining = addresses.filter((item) => item.id !== addressId);
      setAddresses(remaining);
      if (editingAddressId === addressId) {
        setEditingAddressId(null);
        setEditingAddressIsDefault(false);
      }
      if (String(selectedAddressId) === String(addressId)) {
        const fallback = remaining.find((item) => item.isDefault && isCompleteSavedAddress(item))
          || remaining.find((item) => isCompleteSavedAddress(item))
          || remaining.find((item) => item.isDefault)
          || remaining[0];
        setSelectedAddressId(fallback ? fallback.id : 'new');
      }
      showCheckoutMessage('success', t('pages.checkout.addressDeletedSuccess'));
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      showCheckoutMessage('error', getApiErrorMessage(error, t('pages.checkout.addressDeleteFailed'), language));
    } finally {
      deletingAddressIdsRef.current.delete(addressId);
      if (mountedRef.current) {
        setDeletingAddressId((current) => (current === addressId ? null : current));
      }
    }
  }, [addresses, editingAddressId, language, selectedAddressId, showCheckoutMessage, t]);

  const handleSetDefaultSavedAddress = useCallback(async (addressId: number) => {
    if (!mountedRef.current || settingDefaultAddressIdsRef.current.has(addressId)) return;
    if (typeof addressApi?.setDefault !== 'function') {
      showCheckoutMessage('error', t('pages.profile.setFailed'));
      return;
    }
    settingDefaultAddressIdsRef.current.add(addressId);
    setSettingDefaultAddressId(addressId);
    try {
      await addressApi.setDefault(addressId);
      if (!mountedRef.current) return;
      setAddresses((current) => current.map((item) => ({
        ...item,
        isDefault: item.id === addressId,
      })));
      if (editingAddressId === addressId) {
        setEditingAddressIsDefault(true);
      }
      showCheckoutMessage('success', t('pages.profile.defaultSet'));
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      showCheckoutMessage('error', getApiErrorMessage(error, t('pages.profile.setFailed'), language));
    } finally {
      settingDefaultAddressIdsRef.current.delete(addressId);
      if (mountedRef.current) {
        setSettingDefaultAddressId((current) => (current === addressId ? null : current));
      }
    }
  }, [editingAddressId, language, showCheckoutMessage, t]);

  useCheckoutGuestDraft({
    checkoutFormSnapshotRef,
    form,
    hasCheckoutItems,
    initialCheckoutDraftRef,
    isGuestCheckout,
    mergeCheckoutFormSnapshot,
    setFormHydrationRevision,
    watchedGuestEmail,
    watchedPhone,
    watchedPostalCode,
    watchedRecipientName,
    watchedRegion,
    watchedShippingAddress,
  });


  const { cartTotal, checkoutItemCount } = useCheckoutCartTotals(cartItems);
  const cartTotalRef = React.useRef(cartTotal);
  cartTotalRef.current = cartTotal;
  const couponQuoteRef = React.useRef<CouponQuote | null>(couponQuote);
  couponQuoteRef.current = couponQuote;

  useCheckoutCouponQuote({
    cartItems,
    cartTotal,
    couponManuallyChanged,
    couponQuoteRefreshKey,
    selectedUserCouponId,
    appliedCouponCode: isGuestCheckout ? '' : appliedAuthCouponCode,
    mountedRef,
    couponAutoSelectedQuoteRef,
    redeemedLoyaltyTrackingRef,
    checkoutLocalizationRef,
    setCouponQuote,
    setCouponQuoteStatus,
    setCouponQuoteErrorMessage,
    setCouponSelectionErrorMessage,
    setSelectedUserCouponId,
    showCheckoutMessage,
  });

  const {
    requiresBackendShippingQuote,
    shippingQuoteFallbackActive,
    shippingQuoteUnavailable,
    shippingQuoteReady,
    shippingQuotePending,
    freeShippingUnlocked,
    shippingFee,
    discountAmount,
    freeShippingRemaining,
    freeShippingPercent,
    availableCoupons,
    shippingPolicyText,
    shippingQuoteAlertDescription,
    shippingFeeText,
    payableAmount,
    payableAmountText,
    selectedCoupon,
    bestCouponCandidate,
    selectedIsBestCoupon,
    deliveryPromise,
    giftEligible,
    giftRemaining,
    giftUnlocked,
    giftProgress,
    giftName,
    giftConfirmActionLabel,
    addOnTarget,
    calculateCouponDiscount,
    checkoutCouponSelectOptions,
  } = useCheckoutDerivedTotals({
    cartItems,
    cartTotal,
    market: checkoutMarket,
    currency,
    isGuestCheckout,
    couponQuote,
    couponQuoteStatus,
    selectedUserCouponId,
    couponQuoteErrorMessage,
    formatMoney,
    t,
  });

  useEffect(() => () => {
    guestPromoAbortRef.current?.abort();
    guestPromoAbortRef.current = null;
  }, []);

  const guestPromoCartFingerprint = useMemo(
    () => `${toSafeMoney(cartTotal)}|${cartItems
      .map((item) => `${item.productId}:${Math.max(1, Math.floor(Number(item.quantity) || 1))}:${toSafeMoney(Number(item.price) || 0)}:${item.selectedSpecs || ''}`)
      .join(',')}`,
    [cartItems, cartTotal],
  );

  useEffect(() => {
    if (!isGuestCheckout || !appliedGuestPromoQuote) return;
    const quotedSubtotal = toSafeMoney(Number(appliedGuestPromoQuote.subtotal) || 0);
    const subtotalChanged = Math.abs(quotedSubtotal - toSafeMoney(cartTotal)) > 0.005;
    const itemsChanged = Boolean(appliedGuestPromoCartKeyRef.current)
      && appliedGuestPromoCartKeyRef.current !== guestPromoCartFingerprint;
    if (subtotalChanged || itemsChanged) {
      appliedGuestPromoCartKeyRef.current = '';
      setAppliedGuestPromoCode('');
      setAppliedGuestPromoQuote(null);
      const notice = t('pages.checkout.promoCodeCartChangedNotice');
      setPromoCodeFeedback({ type: 'warning', text: notice });
      showCheckoutMessage('warning', notice);
    }
  }, [appliedGuestPromoQuote, cartTotal, guestPromoCartFingerprint, isGuestCheckout, showCheckoutMessage, t]);

  useEffect(() => {
    if (isGuestCheckout || typeof loyaltyApi?.getMyLoyalty !== 'function') {
      setLoyaltyTierMultiplier(1);
      setLoyaltyPointsBalance(null);
      setLoyaltyRewardCatalog([]);
      setLoyaltyRedeemFeedback(null);
      return;
    }
    const controller = createApiAbortController();
    let disposed = false;
    const loadLoyaltyTier = async () => {
      try {
        const res = await loyaltyApi.getMyLoyalty({ signal: controller.signal });
        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        const multiplier = Number(res.data?.tierMultiplier);
        setLoyaltyTierMultiplier(Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1);
        const pointsValue = res.data?.pointsBalance;
        const parsedPoints = pointsValue === undefined || pointsValue === null ? Number.NaN : Number(pointsValue);
        setLoyaltyPointsBalance(Number.isFinite(parsedPoints) ? Math.max(0, Math.floor(parsedPoints)) : null);
        setLoyaltyRewardCatalog(Array.isArray(res.data?.rewardCatalog) ? res.data.rewardCatalog : []);
      } catch (err: unknown) {
        if (disposed || !mountedRef.current || controller.signal.aborted) return;
        reportNonBlockingError('Checkout.loadLoyaltyTier', err);
        setLoyaltyTierMultiplier(1);
        setLoyaltyPointsBalance(null);
        setLoyaltyRewardCatalog([]);
      }
    };
    void loadLoyaltyTier();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [isGuestCheckout]);

  const handleRedeemLoyaltyReward = useCallback(async (rewardCode: string) => {
    const normalizedCode = String(rewardCode || '').trim().toUpperCase();
    if (
      isGuestCheckout
      || !normalizedCode
      || redeemingLoyaltyCodeRef.current
      || redeemingLoyaltyCode
      || typeof loyaltyApi?.redeemReward !== 'function'
    ) {
      return;
    }
    const matchedReward = loyaltyRewardCatalog.find(
      (reward) => String(reward.code || '').trim().toUpperCase() === normalizedCode,
    );
    if (
      matchedReward
      && loyaltyPointsBalance !== null
      && Number(matchedReward.pointsCost) > loyaltyPointsBalance
    ) {
      return;
    }
    const catalogThresholdMxn = Number(matchedReward?.thresholdAmount ?? 0);
    const currentSubtotalMxn = toSafeMoney(cartTotalRef.current);
    if (
      matchedReward
      && Number.isFinite(catalogThresholdMxn)
      && catalogThresholdMxn > 0
      && currentSubtotalMxn + 0.0001 < catalogThresholdMxn
    ) {
      const remainingMxn = toSafeMoney(Math.max(0, catalogThresholdMxn - currentSubtotalMxn));
      const minSpendMsg = t('pages.checkout.loyaltyRedeemAddMore', { amount: formatMoney(remainingMxn) });
      setLoyaltyRedeemFeedback({ type: 'warning', text: minSpendMsg });
      showCheckoutMessage('warning', minSpendMsg);
      return;
    }
    redeemingLoyaltyCodeRef.current = normalizedCode;
    setRedeemingLoyaltyCode(normalizedCode);
    setLoyaltyRedeemFeedback(null);
    redeemedLoyaltyTrackingRef.current = null;
    const idempotencyKey = createLoyaltyRedeemIdempotencyKey(normalizedCode);
    try {
      const res = await loyaltyApi.redeemReward(normalizedCode, { idempotencyKey });
      if (!mountedRef.current) return;
      const nextPoints = Number(res.data?.pointsBalance);
      const hasNextPoints = Number.isFinite(nextPoints);
      if (hasNextPoints) {
        setLoyaltyPointsBalance(Math.max(0, Math.floor(nextPoints)));
      }
      const issuedUserCouponId = Number(
        res.data?.userCoupon?.id ?? (res.data as { userCouponId?: number } | undefined)?.userCouponId,
      );
      const effectiveThresholdMxn = Number(
        res.data?.userCoupon?.thresholdAmount
        ?? res.data?.coupon?.thresholdAmount
        ?? matchedReward?.thresholdAmount
        ?? 0,
      );
      const hasThreshold = Number.isFinite(effectiveThresholdMxn) && effectiveThresholdMxn > 0;
      const latestSubtotalMxn = toSafeMoney(cartTotalRef.current);
      const meetsCurrentSubtotal = !(hasThreshold && latestSubtotalMxn + 0.0001 < effectiveThresholdMxn);
      const shouldAwaitCouponQuoteSettlement = meetsCurrentSubtotal
        && hasCheckoutItems
        && Number.isFinite(issuedUserCouponId)
        && issuedUserCouponId > 0;

      couponAutoSelectedQuoteRef.current = null;
      setCouponQuoteErrorMessage(null);
      setCouponSelectionErrorMessage(null);

      if (shouldAwaitCouponQuoteSettlement) {
        setCouponManuallyChanged(true);
        redeemedLoyaltyTrackingRef.current = {
          couponId: issuedUserCouponId,
          thresholdMxn: hasThreshold ? effectiveThresholdMxn : 0,
          previousQuote: couponQuoteRef.current,
          resolvedOnce: false,
        };
        setSelectedUserCouponId(issuedUserCouponId);
      } else {
        redeemedLoyaltyTrackingRef.current = null;
      }

      setCouponQuoteRefreshKey((key) => key + 1);
      dispatchDomEvent('shop:coupons-updated');
      dispatchDomEvent(
        LOYALTY_UPDATED_EVENT,
        hasNextPoints ? { pointsBalance: Math.max(0, Math.floor(nextPoints)) } : undefined,
      );
      if (!meetsCurrentSubtotal) {
        const walletOnlyMsg = t('pages.checkout.loyaltyRedeemWalletOnly');
        setLoyaltyRedeemFeedback({ type: 'info', text: walletOnlyMsg });
        showCheckoutMessage('info', walletOnlyMsg);
      } else if (!shouldAwaitCouponQuoteSettlement) {
        const successMsg = t('pages.checkout.loyaltyRedeemSuccess');
        setLoyaltyRedeemFeedback({ type: 'success', text: successMsg });
        showCheckoutMessage('success', successMsg);
      }
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      reportNonBlockingError('Checkout.redeemLoyaltyReward', error);
      const errorMsg = getApiErrorMessage(error, t('pages.checkout.loyaltyRedeemFailed'), language);
      setLoyaltyRedeemFeedback({ type: 'error', text: errorMsg });
      showCheckoutMessage('error', errorMsg);
    } finally {
      redeemingLoyaltyCodeRef.current = null;
      if (mountedRef.current) {
        setRedeemingLoyaltyCode(null);
      }
    }
  }, [
    formatMoney,
    hasCheckoutItems,
    isGuestCheckout,
    language,
    loyaltyPointsBalance,
    loyaltyRewardCatalog,
    redeemingLoyaltyCode,
    showCheckoutMessage,
    t,
  ]);

  useEffect(() => {
    const pending = redeemedLoyaltyTrackingRef.current;
    if (!pending) return;
    const subtotalDroppedBelowThreshold = pending.thresholdMxn > 0
      && toSafeMoney(cartTotal) + 0.0001 < pending.thresholdMxn;

    if (!pending.resolvedOnce) {
      if (
        (couponSelectionErrorMessage && selectedUserCouponId === null)
        || (couponQuoteStatus === 'error' && (selectedUserCouponId === pending.couponId || selectedUserCouponId === null))
      ) {
        redeemedLoyaltyTrackingRef.current = null;
        const walletOnlyMsg = t('pages.checkout.loyaltyRedeemWalletOnly');
        setLoyaltyRedeemFeedback({ type: 'info', text: walletOnlyMsg });
        showCheckoutMessage('info', walletOnlyMsg);
        setCouponSelectionErrorMessage(null);
        if (selectedUserCouponId === pending.couponId) {
          setSelectedUserCouponId(null);
        }
        return;
      }
      if (selectedUserCouponId !== null && selectedUserCouponId !== pending.couponId) {
        redeemedLoyaltyTrackingRef.current = null;
        return;
      }
      if (couponQuoteStatus === 'ready' && couponQuote && couponQuote !== pending.previousQuote) {
        pending.resolvedOnce = true;
        if (
          subtotalDroppedBelowThreshold
          || (selectedUserCouponId === pending.couponId && discountAmount <= 0)
        ) {
          redeemedLoyaltyTrackingRef.current = null;
          const walletOnlyMsg = t('pages.checkout.loyaltyRedeemWalletOnly');
          setLoyaltyRedeemFeedback({ type: 'info', text: walletOnlyMsg });
          showCheckoutMessage('info', walletOnlyMsg);
          if (selectedUserCouponId === pending.couponId) {
            setSelectedUserCouponId(null);
          }
        } else {
          const successMsg = t('pages.checkout.loyaltyRedeemSuccess');
          setLoyaltyRedeemFeedback({ type: 'success', text: successMsg });
          showCheckoutMessage('success', successMsg);
        }
      }
      return;
    }

    if (selectedUserCouponId !== pending.couponId) {
      redeemedLoyaltyTrackingRef.current = null;
      return;
    }
    if (subtotalDroppedBelowThreshold) {
      redeemedLoyaltyTrackingRef.current = null;
      const walletOnlyMsg = t('pages.checkout.loyaltyRedeemWalletOnly');
      setLoyaltyRedeemFeedback({ type: 'info', text: walletOnlyMsg });
      showCheckoutMessage('info', walletOnlyMsg);
      setSelectedUserCouponId(null);
    }
  }, [
    cartTotal,
    couponQuote,
    couponQuoteStatus,
    couponSelectionErrorMessage,
    discountAmount,
    selectedUserCouponId,
    showCheckoutMessage,
    t,
  ]);

  const handleChangePromoCode = useCallback((value: string) => {
    setPromoCode(value);
    if (isGuestCheckout) {
      appliedGuestPromoCartKeyRef.current = '';
      setAppliedGuestPromoCode('');
      setAppliedGuestPromoQuote(null);
    }
    setPromoCodeFeedback(null);
  }, [isGuestCheckout]);

  const handleRemoveGuestPromoCode = useCallback(() => {
    guestPromoAbortRef.current?.abort();
    guestPromoAbortRef.current = null;
    appliedGuestPromoCartKeyRef.current = '';
    setAppliedGuestPromoCode('');
    setAppliedGuestPromoQuote(null);
    setPromoCode('');
    setPromoCodeFeedback(null);
    removeSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY);
  }, []);

  const handleRemoveAuthPromoCode = useCallback(() => {
    setAppliedAuthCouponCode('');
    setPromoCode('');
    setPromoCodeFeedback(null);
    setCouponQuoteErrorMessage(null);
    setCouponSelectionErrorMessage(null);
    setCouponQuoteRefreshKey((key) => key + 1);
  }, []);

  const handleSelectWalletCoupon = useCallback((value: React.SetStateAction<number | null>) => {
    const next = typeof value === 'function' ? value(selectedUserCouponId) : value;
    if (next != null) {
      setAppliedAuthCouponCode('');
      setPromoCodeFeedback(null);
    }
    setSelectedUserCouponId(value);
  }, [selectedUserCouponId]);

  const applyPromoCodeValue = useCallback(async (rawCode: string) => {
    if (promoCodeApplying) return;
    const trimmed = normalizeCheckoutText(rawCode, 64).toUpperCase();
    if (!trimmed) {
      const msg = t('pages.checkout.promoCodeEmpty');
      setPromoCodeFeedback({ type: 'warning', text: msg });
      showCheckoutMessage('warning', msg);
      return;
    }
    if (isGuestCheckout) {
      if (typeof couponApi?.quoteGuestPromoCode !== 'function') {
        const msg = t('pages.checkout.promoCodeGuestInvalid');
        setAppliedGuestPromoCode('');
        setAppliedGuestPromoQuote(null);
        setPromoCodeFeedback({ type: 'error', text: msg });
        showCheckoutMessage('error', msg);
        return;
      }
      guestPromoAbortRef.current?.abort();
      const abortController = createApiAbortController();
      guestPromoAbortRef.current = abortController;
      setPromoCodeApplying(true);
      setPromoCodeFeedback(null);
      try {
        const guestQuoteItems = cartItems.map((item) => ({
          productId: item.productId,
          quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
          ...(item.selectedSpecs ? { selectedSpecs: item.selectedSpecs } : {}),
        }));
        const res = await couponApi.quoteGuestPromoCode(
          {
            code: trimmed,
            subtotal: toSafeMoney(cartTotal),
            shippingFee: toSafeMoney(shippingFee || 0),
            items: guestQuoteItems,
          },
          { signal: abortController.signal },
        );
        if (!mountedRef.current || abortController.signal.aborted) return;
        const quote = res.data;
        if (quote?.valid) {
          const resolvedCode = String(quote.code || trimmed).trim().toUpperCase();
          const resolvedDiscount = Math.min(
            toSafeMoney(cartTotal),
            Math.max(0, toSafeMoney(Number(quote.discountAmount) || 0)),
          );
          appliedGuestPromoCartKeyRef.current = guestPromoCartFingerprint;
          setAppliedGuestPromoCode(resolvedCode);
          setAppliedGuestPromoQuote({
            ...quote,
            code: resolvedCode,
            subtotal: toSafeMoney(cartTotal),
            discountAmount: resolvedDiscount,
          });
          setPromoCode(resolvedCode);
          const msg = t('pages.checkout.promoCodeGuestValid', {
            code: resolvedCode,
            amount: formatMoney(resolvedDiscount),
          });
          setPromoCodeFeedback({ type: 'success', text: msg });
          showCheckoutMessage('success', msg);
        } else {
          appliedGuestPromoCartKeyRef.current = '';
          setAppliedGuestPromoCode('');
          setAppliedGuestPromoQuote(null);
          const normalizedReasonCode = String(quote?.reasonCode || '').trim().toUpperCase();
          const localizedReason = normalizedReasonCode && GUEST_PROMO_REASON_CODES.has(normalizedReasonCode)
            ? t(`pages.checkout.promoReasonCodes.${normalizedReasonCode}`)
            : '';
          const reasonText = String(quote?.reason || '').trim();
          const msg = localizedReason || reasonText || t('pages.checkout.promoCodeGuestInvalid');
          setPromoCodeFeedback({ type: 'error', text: msg });
          showCheckoutMessage('error', msg);
        }
      } catch (error: unknown) {
        if (!mountedRef.current || abortController.signal.aborted) return;
        appliedGuestPromoCartKeyRef.current = '';
        setAppliedGuestPromoCode('');
        setAppliedGuestPromoQuote(null);
        const errorMsg = getCheckoutCouponErrorMessage(
          error,
          t('pages.checkout.promoCodeGuestInvalid'),
          t,
          language,
        );
        setPromoCodeFeedback({ type: 'error', text: errorMsg });
        showCheckoutMessage('error', errorMsg);
      } finally {
        if (guestPromoAbortRef.current === abortController) {
          guestPromoAbortRef.current = null;
        }
        if (mountedRef.current) {
          setPromoCodeApplying(false);
        }
      }
      return;
    }
    if (typeof couponApi?.redeemCode === 'function') {
      setPromoCodeApplying(true);
      setPromoCodeFeedback(null);
      try {
        const res = await couponApi.redeemCode(trimmed);
        if (!mountedRef.current) return;
        const redeemed = res.data;
        if (redeemed?.id) {
          const appliedCode = (redeemed?.code || trimmed).toUpperCase();
          couponAutoSelectedQuoteRef.current = null;
          setCouponManuallyChanged(true);
          setCouponQuoteErrorMessage(null);
          setCouponSelectionErrorMessage(null);
          setAppliedAuthCouponCode('');
          setSelectedUserCouponId(redeemed.id);
          setCouponQuoteRefreshKey((key) => key + 1);
          setPromoCode('');
          const successMsg = t('pages.checkout.promoCodeApplied', { code: appliedCode });
          setPromoCodeFeedback({ type: 'success', text: successMsg });
          showCheckoutMessage('success', successMsg);
          dispatchDomEvent('shop:coupons-updated');
          return;
        }
      } catch (redeemError: unknown) {
        if (!mountedRef.current) return;
        if (typeof couponApi?.quote === 'function') {
          try {
            const quoteRes = await couponApi.quote({
              cartItemIds: cartItems.map((item) => item.id),
              userCouponId: null,
              couponCode: trimmed,
              autoSelectCoupon: false,
            });
            if (!mountedRef.current) return;
            const quoted = normalizeCouponQuote(quoteRes?.data);
            const quotedDiscount = Math.max(0, toSafeMoney(Number(quoted?.discountAmount) || 0));
            const resolvedCode = String(quoted?.appliedCouponCode || trimmed).trim().toUpperCase();
            if (quoted && (quoted.appliedCouponCode || quotedDiscount > 0)) {
              couponAutoSelectedQuoteRef.current = null;
              setCouponManuallyChanged(true);
              setSelectedUserCouponId(null);
              setAppliedAuthCouponCode(resolvedCode);
              setCouponQuote(quoted);
              setCouponQuoteStatus('ready');
              setCouponQuoteErrorMessage(null);
              setCouponSelectionErrorMessage(null);
              setPromoCode(resolvedCode);
              const successMsg = quotedDiscount > 0
                ? t('pages.checkout.promoCodeGuestValid', { code: resolvedCode, amount: formatMoney(quotedDiscount) })
                : t('pages.checkout.promoCodeApplied', { code: resolvedCode });
              setPromoCodeFeedback({ type: 'success', text: successMsg });
              showCheckoutMessage('success', successMsg);
              return;
            }
            const fallbackMsg = t('pages.checkout.promoCodeError');
            setPromoCodeFeedback({ type: 'error', text: fallbackMsg });
            showCheckoutMessage('error', fallbackMsg);
            return;
          } catch (quoteError: unknown) {
            if (!mountedRef.current) return;
            const quoteErrorMsg = getCheckoutCouponErrorMessage(quoteError, t('pages.checkout.promoCodeError'), t, language);
            setPromoCodeFeedback({ type: 'error', text: quoteErrorMsg });
            showCheckoutMessage('error', quoteErrorMsg);
            return;
          }
        }
        const errorMsg = getCheckoutCouponErrorMessage(redeemError, t('pages.checkout.promoCodeError'), t, language);
        setPromoCodeFeedback({ type: 'error', text: errorMsg });
        showCheckoutMessage('error', errorMsg);
        return;
      } finally {
        if (mountedRef.current) {
          setPromoCodeApplying(false);
        }
      }
    }
    if (typeof couponApi?.quote === 'function') {
      setPromoCodeApplying(true);
      setPromoCodeFeedback(null);
      try {
        const quoteRes = await couponApi.quote({
          cartItemIds: cartItems.map((item) => item.id),
          userCouponId: null,
          couponCode: trimmed,
          autoSelectCoupon: false,
        });
        if (!mountedRef.current) return;
        const quoted = normalizeCouponQuote(quoteRes?.data);
        const quotedDiscount = Math.max(0, toSafeMoney(Number(quoted?.discountAmount) || 0));
        const resolvedCode = String(quoted?.appliedCouponCode || trimmed).trim().toUpperCase();
        if (quoted && (quoted.appliedCouponCode || quotedDiscount > 0)) {
          couponAutoSelectedQuoteRef.current = null;
          setCouponManuallyChanged(true);
          setSelectedUserCouponId(null);
          setAppliedAuthCouponCode(resolvedCode);
          setCouponQuote(quoted);
          setCouponQuoteStatus('ready');
          setCouponQuoteErrorMessage(null);
          setCouponSelectionErrorMessage(null);
          setPromoCode(resolvedCode);
          const successMsg = quotedDiscount > 0
            ? t('pages.checkout.promoCodeGuestValid', { code: resolvedCode, amount: formatMoney(quotedDiscount) })
            : t('pages.checkout.promoCodeApplied', { code: resolvedCode });
          setPromoCodeFeedback({ type: 'success', text: successMsg });
          showCheckoutMessage('success', successMsg);
          return;
        }
        const msg = t('pages.checkout.promoCodeError');
        setPromoCodeFeedback({ type: 'error', text: msg });
        showCheckoutMessage('error', msg);
      } catch (error: unknown) {
        if (!mountedRef.current) return;
        const errorMsg = getCheckoutCouponErrorMessage(error, t('pages.checkout.promoCodeError'), t, language);
        setPromoCodeFeedback({ type: 'error', text: errorMsg });
        showCheckoutMessage('error', errorMsg);
      } finally {
        if (mountedRef.current) {
          setPromoCodeApplying(false);
        }
      }
      return;
    }
    const msg = t('pages.checkout.promoCodeError');
    setPromoCodeFeedback({ type: 'error', text: msg });
    showCheckoutMessage('error', msg);
  }, [cartItems, cartTotal, formatMoney, guestPromoCartFingerprint, isGuestCheckout, language, promoCodeApplying, shippingFee, showCheckoutMessage, t]);

  const handleApplyPromoCode = useCallback(() => applyPromoCodeValue(promoCode), [applyPromoCodeValue, promoCode]);

  useEffect(() => {
    if (loading || cartItems.length === 0 || promoCodeApplying) return;
    const pendingCode = normalizeCheckoutText(getSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY) || '', 64).toUpperCase();
    if (!pendingCode || pendingPromoConsumedRef.current === pendingCode) return;

    if (isGuestCheckout) {
      pendingPromoConsumedRef.current = pendingCode;
      removeSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY);
      setPromoCode(pendingCode);
      void applyPromoCodeValue(pendingCode);
      return;
    }

    if (couponQuoteStatus === 'idle' || couponQuoteStatus === 'loading') return;
    pendingPromoConsumedRef.current = pendingCode;
    removeSessionStorageItem(PENDING_CHECKOUT_PROMO_KEY);
    const matchedWallet = (couponQuote?.availableCoupons || []).find(
      (coupon) => String(coupon.code || '').trim().toUpperCase() === pendingCode,
    );
    if (matchedWallet) {
      couponAutoSelectedQuoteRef.current = null;
      setCouponManuallyChanged(true);
      setCouponQuoteErrorMessage(null);
      setCouponSelectionErrorMessage(null);
      setSelectedUserCouponId(matchedWallet.id);
      const successMsg = t('pages.checkout.promoCodeApplied', { code: pendingCode });
      setPromoCodeFeedback({ type: 'success', text: successMsg });
      showCheckoutMessage('success', successMsg);
      return;
    }
    setPromoCode(pendingCode);
    void applyPromoCodeValue(pendingCode);
  }, [
    applyPromoCodeValue,
    cartItems.length,
    couponQuote?.availableCoupons,
    couponQuoteStatus,
    isGuestCheckout,
    loading,
    promoCodeApplying,
    showCheckoutMessage,
    t,
  ]);

  const guestPromoDiscountAmount = isGuestCheckout && appliedGuestPromoQuote?.valid
    ? Math.min(toSafeMoney(cartTotal), Math.max(0, toSafeMoney(Number(appliedGuestPromoQuote.discountAmount) || 0)))
    : 0;
  const effectiveDiscountAmount = isGuestCheckout ? guestPromoDiscountAmount : discountAmount;
  const effectivePayableAmount = isGuestCheckout
    ? toSafeMoney(Math.max(0, cartTotal - guestPromoDiscountAmount + (shippingFee || 0)))
    : payableAmount;
  const effectivePayableAmountText = isGuestCheckout
    ? (shippingQuoteReady ? formatMoney(effectivePayableAmount) : payableAmountText)
    : payableAmountText;
  const estimatedLoyaltyPoints = Math.max(
    0,
    Math.floor(Math.max(0, toSafeMoney(effectivePayableAmount)) * loyaltyTierMultiplier),
  );

  const billingContextValue = useMemo(
    () => ({
      currency,
      cartSubtotalMxn: toSafeMoney(cartTotal),
      payableAmountMxn: toSafeMoney(effectivePayableAmount),
      appliedGuestPromoCode: isGuestCheckout && appliedGuestPromoQuote?.valid ? appliedGuestPromoCode : '',
      onRemoveGuestPromoCode: isGuestCheckout ? handleRemoveGuestPromoCode : undefined,
      appliedAuthPromoCode: !isGuestCheckout ? appliedAuthCouponCode : '',
      onRemoveAuthPromoCode: !isGuestCheckout ? handleRemoveAuthPromoCode : undefined,
      loyaltyTierMultiplier,
      estimatedLoyaltyPoints,
      loyaltyPointsBalance: isGuestCheckout ? null : loyaltyPointsBalance,
      loyaltyRewardCatalog: isGuestCheckout ? [] : loyaltyRewardCatalog,
      redeemingLoyaltyCode: isGuestCheckout ? null : redeemingLoyaltyCode,
      loyaltyRedeemFeedback: isGuestCheckout ? null : loyaltyRedeemFeedback,
      onRedeemLoyaltyReward: isGuestCheckout ? undefined : handleRedeemLoyaltyReward,
    }),
    [
      appliedAuthCouponCode,
      appliedGuestPromoCode,
      appliedGuestPromoQuote?.valid,
      cartTotal,
      currency,
      effectivePayableAmount,
      estimatedLoyaltyPoints,
      handleRedeemLoyaltyReward,
      handleRemoveAuthPromoCode,
      handleRemoveGuestPromoCode,
      isGuestCheckout,
      loyaltyPointsBalance,
      loyaltyRedeemFeedback,
      loyaltyRewardCatalog,
      loyaltyTierMultiplier,
      redeemingLoyaltyCode,
    ],
  );

  const bestCouponSuggestion = useMemo(() => {
    if (isGuestCheckout || !bestCouponCandidate) return null;
    if (bestCouponCandidate.coupon.id === selectedUserCouponId) return null;
    if (bestCouponCandidate.discount <= discountAmount) return null;
    return {
      id: bestCouponCandidate.coupon.id,
      name: bestCouponCandidate.coupon.couponName,
      discount: bestCouponCandidate.discount,
    };
  }, [bestCouponCandidate, discountAmount, isGuestCheckout, selectedUserCouponId]);

  const handleApplyBestCoupon = useCallback(() => {
    if (!bestCouponCandidate) return;
    couponAutoSelectedQuoteRef.current = null;
    setAppliedAuthCouponCode('');
    setPromoCodeFeedback(null);
    setCouponManuallyChanged(true);
    setCouponQuoteErrorMessage(null);
    setCouponSelectionErrorMessage(null);
    setSelectedUserCouponId(bestCouponCandidate.coupon.id);
  }, [bestCouponCandidate]);

  const handleRetryCouponQuote = useCallback(() => {
    setCouponQuoteErrorMessage(null);
    setCouponQuoteRefreshKey((key) => key + 1);
  }, []);

  const selectedSavedAddress = selectedAddressId === 'new'
    ? null
    : addresses.find((address) => String(address.id) === String(selectedAddressId)) || null;
  const selectedSavedAddressRegion = getSavedAddressRegionPath(selectedSavedAddress);
  const selectedSavedAddressPostalCode = getSavedAddressPostalCode(selectedSavedAddress);
  const selectedSavedAddressDetail = getSavedAddressDetail(selectedSavedAddress);
  const selectedAddressLabel = buildCheckoutSelectedAddressLabel({ t, selectedSavedAddress });
  const checkoutAddressGroupLabel = buildCheckoutAddressGroupLabel({ t, selectedAddressLabel });
  const checkoutRegionInputLabel = buildCheckoutRegionInputLabel(t);
  const getCheckoutTextValue = (fieldName: CheckoutFormFieldName, values?: CheckoutFormValues): string => firstFilledCheckoutText(
    values?.[fieldName],
    form.getFieldValue(fieldName),
    fieldName === 'guestEmail' ? watchedGuestEmail : undefined,
    fieldName === 'recipientName' ? watchedRecipientName : undefined,
    fieldName === 'phone' ? watchedPhone : undefined,
    fieldName === 'shippingAddress' ? watchedShippingAddress : undefined,
    fieldName === 'postalCode' ? watchedPostalCode : undefined,
    checkoutFormSnapshot[fieldName],
    checkoutFormSnapshotRef.current[fieldName],
    initialCheckoutDraftRef.current?.[fieldName],
  );
  const getCheckoutRegionValue = (values?: CheckoutFormValues): string[] | undefined => firstCheckoutRegionPath(
    values?.region,
    form.getFieldValue('region'),
    watchedRegion,
    checkoutFormSnapshot.region,
    checkoutFormSnapshotRef.current.region,
    initialCheckoutDraftRef.current?.region,
  );
  const currentGuestEmail = getCheckoutTextValue('guestEmail');
  const currentRecipientName = getCheckoutTextValue('recipientName');
  const currentPhone = getCheckoutTextValue('phone');
  const currentRegion = getCheckoutRegionValue();
  const currentShippingAddress = getCheckoutTextValue('shippingAddress');
  const currentPostalCode = normalizeCheckoutPostalCode(getCheckoutTextValue('postalCode'));
  const newAddressReady = resolveCheckoutNewAddressReady({
    recipientName: currentRecipientName,
    phone: currentPhone,
    region: currentRegion,
    postalCode: currentPostalCode,
    shippingAddress: currentShippingAddress,
  });
  const selectedAddressReady = editingAddressId !== null
    ? false
    : resolveCheckoutSelectedAddressReady({
      selectedAddressId,
      newAddressReady,
      selectedSavedAddress,
    });
  const shippingStepDone = selectedAddressReady && (!isGuestCheckout || isLikelyCheckoutEmail(currentGuestEmail));
  const paymentStepDone = Boolean(watchedPaymentMethod && paymentMethodsAvailable);

  const {
    checkoutBlockingAction,
    checkoutCoachActionLabel,
    checkoutCouponOpportunityActionLabel,
    checkoutNextAction,
    checkoutNextActionLabel,
    checkoutReadinessActionLabel,
    checkoutReadinessItems,
    checkoutReadinessScore,
    checkoutSavingsAddOnsActionLabel,
    couponOpportunity,
    handleCheckoutNextAction,
    handleCouponOpportunityAction,
    handleSupportPanelToggle,
    nextCouponUnlock,
    savingsCoachItems,
    scrollToAddOns,
    selectedPaymentDetail,
  } = useCheckoutConversionCoach({
    paymentChannelsLoading,
    addOnTarget,
    availableCoupons,
    cartItemCount: cartItems.length,
    cartTotal,
    checkoutItemCount,
    closeCheckoutRegionCascader,
    discountAmount: effectiveDiscountAmount,
    formatMoney,
    freeShippingRemaining,
    freeShippingUnlocked: shippingQuoteReady && freeShippingUnlocked,
    shippingStatus: !shippingQuoteReady ? shippingFeeText : shippingPolicyText,
    giftCelebrationOpen,
    giftEligible,
    giftName,
    giftRemaining,
    giftUnlocked,
    isGuestCheckout,
    navigate,
    openSupport,
    paymentMethodsAvailable,
    paymentMethodDetails,
    recommendedPaymentMethod,
    selectedAddressReady,
    selectedCoupon,
    selectedIsBestCoupon,
    hasBetterCouponAvailable: Boolean(bestCouponSuggestion),
    onApplyBestCoupon: handleApplyBestCoupon,
    setSupportPanelOpen,
    supportPanelOpen,
    t,
    watchedPaymentMethod,
  });

  const selectedPaymentMethodLabel = selectedPaymentDetail?.title || t('pages.checkout.paymentConfidenceDefault');
  const checkoutSubmitActionLabel = buildCheckoutSubmitActionLabel({
    t,
    shippingQuoteReady,
    payableAmountText: effectivePayableAmountText,
    shippingPolicyText,
    selectedPaymentMethodLabel,
  });
  const checkoutConfirmationActionLabel = buildCheckoutConfirmationActionLabel({
    t,
    checkoutBlockingAction,
    checkoutNextActionLabel,
    checkoutSubmitActionLabel,
  });
  const checkoutCouponSelectLabel = buildCheckoutCouponSelectLabel(t);

  const checkoutHeroHighlights = buildCheckoutHeroHighlights({
    freeShippingUnlocked,
    t,
    formatMoney,
    payableAmountText: effectivePayableAmountText,
    shippingQuoteReady,
    shippingFeeText,
    freeShippingRemaining,
    selectedPaymentTitle: selectedPaymentDetail?.title,
  });
  const checkoutSummaryCards = buildCheckoutSummaryCards({
    freeShippingUnlocked,
    t,
    formatMoney,
    payableAmountText: effectivePayableAmountText,
    shippingQuoteReady,
    shippingPolicyText,
    freeShippingRemaining,
    freeShippingPercent,
    shippingFeeText,
    selectedPaymentTitle: selectedPaymentDetail?.title,
  });
  const {
    checkoutSubmitDisabled,
    checkoutSubmitDisabledReason,
  } = resolveCheckoutSubmitState({
    t,
    submitting,
    hasCheckoutItems,
    cartItems,
    selectedAddressReady,
    shippingQuoteReady,
    shippingQuoteUnavailable,
    paymentMethodsAvailable,
    watchedPaymentMethod,
  });
  const checkoutSubmitTooltip = buildCheckoutSubmitTooltip({
    checkoutSubmitDisabled,
    checkoutSubmitDisabledReason,
    checkoutSubmitActionLabel,
  });

  useCheckoutGiftCelebration({
    giftCelebrated,
    giftUnlocked,
    setGiftCelebrated,
    setGiftCelebrationOpen,
  });

  const {
    addSuggestedProduct,
    handleRollbackConfirm,
    handleSubmit,
    openPaymentUrl,
    openTrackedOrder,
    retryCreatePayment,
    rollbackPendingPayment,
    simulatePayment,
  } = useCheckoutOrderActions({
    expectedTotalAmount: effectivePayableAmount,
    onTotalChanged: (previous, current) => setChangedTotal({ previous, current }),
    addresses,
    cartItems,
    checkoutCartItemName,
    getCheckoutRegionValue,
    getCheckoutTextValue,
    closeCheckoutRegionCascader,
    createdOrder,
    customerNote,
    taxInvoice,
    guestPaymentEmail,
    guestPromoCode: isGuestCheckout ? appliedGuestPromoCode : '',
    authPromoCode: !isGuestCheckout ? appliedAuthCouponCode : '',
    language,
    mountedRef,
    navigate,
    payment,
    paymentCreateRequestSeqRef,
    paymentMethodsAvailable,
    paymentMethodDetails,
    paymentRetryingRef,
    paymentSimulatingRef,
    pendingPaymentMethod,
    requiresBackendShippingQuote,
    saveNewAddressToBook,
    setNewAddressAsDefault,
    selectedAddressId,
    selectedSavedAddress,
    selectedSavedAddressDetail,
    selectedSavedAddressPostalCode,
    selectedSavedAddressRegion,
    selectedUserCouponId,
    setAddresses,
    setCancelingPayment,
    setCartItems,
    setCouponQuote,
    setCreatedOrder,
    setGuestPaymentEmail,
    setPaying,
    setPayment,
    setPaymentCreateError,
    setPendingPaymentMethod,
    setRollbackConfirmOpen,
    setSelectedAddressId,
    setSelectedUserCouponId,
    setSimulatingPayment,
    setSubmitting,
    submittedCartAuthenticated,
    setCheckoutValidationAnnouncement,
    shippingQuoteReady,
    shippingQuoteUnavailable,
    showCheckoutMessage,
    submittedCartItemsRef,
    submittingRef,
    t,
    readGuestCartSnapshot,
  });

  const createdOrderId = createdOrder?.status === 'PENDING_PAYMENT' ? createdOrder.id : undefined;
  const createdOrderNo = createdOrder?.orderNo;
  const paymentStatus = payment?.status;

  useCheckoutPaymentLifecycle({
    createdOrderId,
    createdOrderNo,
    guestPaymentEmail,
    payment,
    paymentStatus,
    pendingPaymentMethod,
    setPayment,
    setCreatedOrder,
    setPaymentCreateError,
    showCheckoutMessage,
    t,
  });


  const renderCheckoutStatusLiveRegion = () => (
    <div
      className="checkout-page__statusLiveRegion"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={t('pages.checkout.statusAnnouncementLabel')}
    >
      {checkoutStatusAnnouncement ? (
        <span key={checkoutStatusAnnouncement.id}>{checkoutStatusAnnouncement.text}</span>
      ) : null}
    </div>
  );

  if (loading) {
    return (
      <CheckoutLoadingShell
        {...buildCheckoutLoadingShellProps({
          form,
          language,
          t,
          statusLiveRegion: renderCheckoutStatusLiveRegion(),
        })}
      />
    );
  }

  const rollbackDialog = createdOrder && rollbackConfirmOpen && checkoutPaymentActions(createdOrder.status, payment).canRetry ? (
    <ShopConfirm
      open
      title={t('pages.checkout.rollbackPaymentTitle')}
      description={<>
        <strong>{t('pages.paymentInstructions.orderNo')} {createdOrder.orderNo || createdOrder.id} · {formatMoney(createdOrder.totalAmount)}</strong>
        <p>{t('pages.checkout.rollbackPaymentContent')}</p>
      </>}
      okText={t('pages.checkout.rollbackPaymentAction')}
      cancelText={t('common.cancel')}
      confirmLoading={cancelingPayment}
      okButtonProps={{ danger: true }}
      className="profile-mobile-safe-modal checkout-page__rollbackConfirmModal"
      closeLabel={t('common.close')}
      onOk={handleRollbackConfirm}
      onCancel={() => { if (!cancelingPayment) setRollbackConfirmOpen(false); }}
    />
  ) : null;

  if (createdOrder && !payment) {
    const confirmationKey = checkoutConfirmationKey(createdOrder);
    if (confirmationKey) {
      return (
        <div
          className={`checkout-page checkout-page--${language} checkout-page__zeroPayableConfirmed`}
          data-checkout-zero-payable-confirmed={createdOrder.totalAmount === 0}
        >
          {renderCheckoutStatusLiveRegion()}
          <section className="checkout-page__sectionCard checkout-page__zeroPayableCard" role="status" aria-live="polite">
            <div className="checkout-page__zeroPayableIcon" aria-hidden="true">
              <ShopIcon path={SI.checkCircle} />
            </div>
            <h1 className="checkout-page__title">
              {t(confirmationKey)}
            </h1>
            <p className="checkout-page__text checkout-page__text--secondary">
              {t('pages.paymentInstructions.orderNo')}: <strong>{createdOrder.orderNo || createdOrder.id}</strong>
              {createdOrder.totalAmount != null && <> · <span className="commerce-money">{formatMoney(createdOrder.totalAmount)}</span></>}
            </p>
            <div className="checkout-page__zeroPayableActions">
              <ShopButton type="primary" size="large" onClick={openTrackedOrder}>
                {t('nav.trackOrder')}
              </ShopButton>
              {!guestPaymentEmail ? (
                <ShopButton size="large" onClick={() => navigate('/profile?tab=orders')}>
                  {t('pages.payment.viewOrder', { defaultValue: 'View orders' })}
                </ShopButton>
              ) : null}
              <ShopButton size="large" onClick={() => navigate('/')}>
                {t('common.backHome', { defaultValue: 'Back to home' })}
              </ShopButton>
            </div>
          </section>
        </div>
      );
    }
    return (
      <CheckoutPaymentPendingShell
        {...buildCheckoutPaymentPendingShellProps({
          language,
          t,
          statusLiveRegion: <>{renderCheckoutStatusLiveRegion()}{rollbackDialog}</>,
          createdOrder,
          formatMoney,
          paying: paying || submitting,
          cancelingPayment,
          paymentCreateError,
          guestPaymentEmail,
          onRetryPayment: retryCreatePayment,
          onRollbackPayment: rollbackPendingPayment,
          onViewOrder: () => navigate('/profile?tab=orders'),
          onTrackOrder: openTrackedOrder,
          onBackHome: () => navigate('/'),
        })}
      />
    );
  }

  if (createdOrder && payment) {
    return (
      <CheckoutPaymentActiveShell
        {...buildCheckoutPaymentActiveShellProps({
          language,
          t,
          dateLocale,
          statusLiveRegion: <>{renderCheckoutStatusLiveRegion()}{rollbackDialog}</>,
          createdOrder,
          payment,
          formatMoney,
          paying,
          cancelingPayment,
          simulatingPayment,
          paymentSimulationEnabled,
          guestPaymentEmail,
          onOpenPayment: openPaymentUrl,
          onRetryPayment: retryCreatePayment,
          onRollbackPayment: rollbackPendingPayment,
          onViewOrder: () => navigate('/profile?tab=orders'),
          onTrackOrder: openTrackedOrder,
          onBackHome: () => navigate('/'),
          onSimulatePayment: simulatePayment,
          onOpenSupport: openSupport,
          onOpenPaymentInstructions: () => navigate(`/payment/${encodeURIComponent(String(createdOrder.orderNo || createdOrder.id))}`),
        })}
      />
    );
  }

  if (cartLoadError && !createdOrder) {
    return (
      <CheckoutCartLoadErrorShell
        {...buildCheckoutCartLoadErrorShellProps({
          form,
          language,
          t,
          statusLiveRegion: renderCheckoutStatusLiveRegion(),
          cartLoadError,
          onRetry: () => setCheckoutReloadKey((key) => key + 1),
          onCart: () => navigate('/cart'),
          onBrowse: () => navigate('/products'),
          onCoupons: () => navigate('/coupons'),
        })}
      />
    );
  }

  if (cartItems.length === 0) {
    return (
      <CheckoutEmptyShell
        {...buildCheckoutEmptyShellProps({
          form,
          language,
          t,
          statusLiveRegion: renderCheckoutStatusLiveRegion(),
          freeShippingThreshold: market.freeShippingThreshold,
          formatMoney,
          onCart: () => navigate('/cart'),
          onBrowse: () => navigate('/products'),
          onCoupons: () => navigate('/coupons'),
          onPetFinder: () => navigate('/pet-finder'),
          onHistory: () => navigate('/history'),
        })}
      />
    );
  }

  const shellProps = buildCheckoutMainShellProps({
    language,
    t,
    checkoutHeroHighlights,
    checkoutSummaryCards,
    checkoutBlockingAction,
    checkoutNextAction,
    checkoutReadinessScore,
    checkoutItemCount,
    payableAmountText: effectivePayableAmountText,
    shippingQuoteReady,
    selectedPaymentDetail,
    submitting,
    checkoutSubmitDisabled,
    checkoutConfirmationActionLabel,
    checkoutSubmitActionLabel,
    checkoutSubmitTooltip,
    checkoutNextActionLabel,
    shippingFeeText,
    handleCheckoutNextAction,
    form,
    paymentMethodsAvailable,
    paymentChannelsError,
    paymentUnavailableRecoveryActions,
    paymentMethodDetails,
    watchedPaymentMethod,
    recommendedPaymentMethod,
    selectCheckoutPaymentMethod,
    handlePaymentMethodKeyDown,
    freeShippingUnlocked,
    freeShippingRemaining,
    freeShippingPercent,
    formatMoney,
    deliveryPromise,
    giftEligible,
    giftUnlocked,
    giftRemaining,
    giftProgress,
    giftName,
    giftCelebrationOpen,
    setGiftCelebrationOpen,
    giftConfirmActionLabel,
    giftBannerDismissed,
    onDismissGiftBanner: () => setGiftBannerDismissed(true),
    supportPanelOpen,
    handleSupportPanelToggle,
    savingsCoachItems,
    addOnTarget,
    cartItems,
    checkoutSavingsAddOnsActionLabel,
    scrollToAddOns,
    addSuggestedProduct,
    couponOpportunity,
    couponOpportunityActionLabel: checkoutCouponOpportunityActionLabel,
    handleCouponOpportunityAction,
    checkoutReadinessItems,
    checkoutReadinessActionLabel,
    checkoutCoachActionLabel,
    checkoutCartItemName,
    navigate,
    checkoutFormSnapshot,
    handleSubmit,
    closeCheckoutRegionCascader,
    updateCheckoutValidationAnnouncement,
    focusFirstCheckoutValidationError,
    mergeCheckoutFormSnapshot,
    handleCheckoutFormFocusCapture,
    handleCheckoutFormPointerDownCapture,
    checkoutStatusAnnouncement,
    checkoutValidationAnnouncement,
    isGuestCheckout,
    renderCheckoutFieldErrorExtra,
    addresses,
    addressLoadFailed,
    selectedAddressId,
    editingAddressId,
    editingAddressIsDefault,
    savingEditedAddress,
    deletingAddressId,
    settingDefaultAddressId,
    onStartEditAddress: handleStartEditAddress,
    onCancelEditAddress: handleCancelEditAddress,
    onSaveEditedAddress: handleSaveEditedAddress,
    onToggleEditingAddressIsDefault: setEditingAddressIsDefault,
    onDeleteAddress: handleDeleteSavedAddress,
    onSetDefaultAddress: handleSetDefaultSavedAddress,
    saveNewAddressToBook,
    setNewAddressAsDefault,
    onToggleSaveNewAddressToBook: (checked: boolean) => {
      setSaveNewAddressToBook(checked);
      if (!checked) {
        setSetNewAddressAsDefault(false);
      }
    },
    onToggleSetNewAddressAsDefault: setSetNewAddressAsDefault,
    checkoutAddressGroupLabel,
    regionOptions,
    regionOptionsLoading,
    checkoutRegionInputLabel,
    checkoutRegionCascaderOpen,
    setCheckoutReloadKey,
    setSelectedAddressId: handleSelectAddress,
    handleCheckoutAddressKeyDown,
    loadCheckoutRegionOptions,
    setCheckoutRegionCascaderVisibility,
    handleCheckoutPhoneBlur,
    cartTotal,
    discountAmount: effectiveDiscountAmount,
    checkoutCouponSelectLabel,
    checkoutCouponSelectOptions,
    selectedUserCouponId,
    couponSelectionErrorMessage,
    couponQuoteErrorMessage,
    couponQuoteLoading: couponQuoteStatus === 'loading',
    onRetryCouponQuote: handleRetryCouponQuote,
    bestCouponSuggestion,
    onApplyBestCoupon: handleApplyBestCoupon,
    selectedCoupon: !isGuestCheckout && appliedAuthCouponCode
      ? {
          couponName: couponQuote?.appliedCouponName || appliedAuthCouponCode,
        }
      : selectedCoupon,
    selectedIsBestCoupon: appliedAuthCouponCode ? false : selectedIsBestCoupon,
    couponQuote,
    availableCoupons,
    calculateCouponDiscount,
    shippingPolicyText,
    shippingQuotePending,
    shippingQuoteUnavailable,
    shippingQuoteFallbackActive,
    shippingQuoteAlertDescription,
    couponAutoSelectedQuoteRef,
    setCouponManuallyChanged,
    setCouponQuoteErrorMessage,
    setCouponSelectionErrorMessage,
    setSelectedUserCouponId: handleSelectWalletCoupon,
    paymentChannelsLoading,
    reloadPaymentChannels,
    openSupport,
    shippingStepDone,
    paymentStepDone,
    confirmStepReady: !checkoutSubmitDisabled,
    customerNote,
    onChangeCustomerNote: setCustomerNote,
    taxInvoice,
    onChangeTaxInvoice: setTaxInvoice,
    promoCode,
    promoCodeApplying,
    promoCodeFeedback,
    onChangePromoCode: handleChangePromoCode,
    onApplyPromoCode: handleApplyPromoCode,
  });

  const isZeroPayable = shippingQuoteReady && toSafeMoney(effectivePayableAmount) <= 0;
  const reviewAmount = (amount: number) => currency === 'MXN'
    ? formatMoney(amount) : `${formatMoney(amount)} (MXN ${amount.toFixed(2)})`;

  return (
    <CheckoutBillingContext.Provider value={billingContextValue}>
      {changedTotal && (
        <ShopConfirm
          open
          title={t('pages.checkout.totalChanged')}
          description={<>
            <dl className="checkout-page__amountChange">
              <div><dt>{t('pages.checkout.previousTotal')}</dt><dd>{reviewAmount(changedTotal.previous)}</dd></div>
              <div><dt>{t('pages.checkout.currentTotal')}</dt><dd>{reviewAmount(changedTotal.current)}</dd></div>
            </dl>
            <p>{t('pages.checkout.recheckTotal')}</p>
          </>}
          okText={t('pages.checkout.reviewCart')}
          cancelText={t('common.close')}
          closeLabel={t('common.close')}
          className="profile-mobile-safe-modal checkout-page__rollbackConfirmModal"
          onOk={() => navigate('/cart')}
          onCancel={() => setChangedTotal(null)}
        />
      )}
      <CheckoutMainShell {...shellProps} isZeroPayable={isZeroPayable} />
    </CheckoutBillingContext.Provider>
  );
};

const Checkout: React.FC = () => {
  const [form] = Form.useForm<CheckoutFormValues>();

  return (
    <Form form={form} component={false} validateTrigger={["onChange", "onBlur"]} requiredMark>
      <CheckoutContent form={form} />
    </Form>
  );
};

export default Checkout;
