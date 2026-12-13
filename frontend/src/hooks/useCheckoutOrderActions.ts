import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { cartApi, clearStoredAuthSession, createApiAbortController, orderApi, paymentApi, productApi } from '../api';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { addressApi } from '../api';
import type { CartItem, CouponQuote, OrderCustomer, OrderInvoicePayload, PaymentCustomer, ProductPublic as Product, UserAddress } from '../types';
import {
  MEXICO_POSTAL_CODE_REGEX,
  MEXICO_RFC_REGEX,
  MEXICO_TAX_REGIME_REGEX,
} from '../utils/orderReceipt';
import type { Language } from '../i18n';
import {
  buildCheckoutRecipientPayload,
  buildCheckoutShippingAddressLine,
  buildGuestCheckoutOrderItems,
  buildGuestRestoreCartLine,
  clearCheckoutIdempotencyKey,
  clearCheckoutPendingOrder,
  checkoutPaymentActions,
  checkoutConfirmationKey,
  getOrCreateCheckoutIdempotencyKey,
  getCheckoutErrorResponse,
  isFinalCheckoutOrderError,
  isPurchasable,
  normalizeCheckoutEmail,
  normalizeCheckoutPhone,
  normalizeCheckoutPostalCode,
  normalizeCheckoutText,
  persistCheckoutPendingOrder,
  resolveCheckoutCartSubmitGuard,
  resolveCheckoutContactSubmitGuard,
  type CheckoutFormFieldName,
  type CheckoutFormValues,
  type CheckoutMessageType,
  type CheckoutTranslationFn,
} from '../utils/checkoutHelpers';
import { getApiErrorMessage, isAuthExpiredError } from '../utils/apiError';
import { clearCheckoutCartItemIds, hasAuthenticatedCartSession, syncCheckoutCartItemIds } from '../utils/cartSession';
import { addGuestCartItem, removeGuestCartItems } from '../utils/guestCart';
import { dispatchDomEvent } from '../utils/domEvents';
import { saveGuestSupportContext } from '../utils/guestSupportContext';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { removeSessionStorageItem } from '../utils/safeStorage';
import { navigateToCommercialPaymentUrl } from '../utils/paymentRecovery';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { CHECKOUT_LINE_LIMIT, DEFAULT_CART_QUANTITY_LIMIT, normalizePositiveProductId } from '../utils/cartUi';
type PaymentMethodDetail = { value: string };

type UseCheckoutOrderActionsParams = {
  expectedTotalAmount: number;
  onTotalChanged: (previous: number, current: number) => void;
  addresses: UserAddress[];
  cartItems: CartItem[];
  checkoutCartItemName: (item: Pick<CartItem, 'productId' | 'productName'>) => string;
  getCheckoutRegionValue: (values?: CheckoutFormValues) => string[] | undefined;
  getCheckoutTextValue: (fieldName: CheckoutFormFieldName, values?: CheckoutFormValues) => string;
  closeCheckoutRegionCascader: () => void;
  createdOrder: OrderCustomer | null;
  customerNote?: string;
  taxInvoice?: OrderInvoicePayload;
  guestPaymentEmail?: string;
  guestPromoCode?: string;
  authPromoCode?: string;
  language: Language;
  mountedRef: MutableRefObject<boolean>;
  navigate: NavigateFunction;
  payment: PaymentCustomer | null;
  paymentCreateRequestSeqRef: MutableRefObject<number>;
  paymentMethodsAvailable: boolean;
  paymentMethodDetails: PaymentMethodDetail[];
  paymentRetryingRef: MutableRefObject<boolean>;
  paymentSimulatingRef: MutableRefObject<boolean>;
  pendingPaymentMethod: string;
  requiresBackendShippingQuote: boolean;
  saveNewAddressToBook?: boolean;
  setNewAddressAsDefault?: boolean;
  selectedAddressId: number | 'new';
  selectedSavedAddress: UserAddress | null;
  selectedSavedAddressDetail: string;
  selectedSavedAddressPostalCode: string;
  selectedSavedAddressRegion: string[];
  selectedUserCouponId: number | null;
  setAddresses: Dispatch<SetStateAction<UserAddress[]>>;
  setCancelingPayment: Dispatch<SetStateAction<boolean>>;
  setCartItems: Dispatch<SetStateAction<CartItem[]>>;
  setCouponQuote: Dispatch<SetStateAction<CouponQuote | null>>;
  setCreatedOrder: Dispatch<SetStateAction<OrderCustomer | null>>;
  setGuestPaymentEmail: Dispatch<SetStateAction<string | undefined>>;
  setPaying: Dispatch<SetStateAction<boolean>>;
  setPayment: Dispatch<SetStateAction<PaymentCustomer | null>>;
  setPaymentCreateError: Dispatch<SetStateAction<string | null>>;
  setPendingPaymentMethod: Dispatch<SetStateAction<string>>;
  setRollbackConfirmOpen: Dispatch<SetStateAction<boolean>>;
  setSelectedAddressId: Dispatch<SetStateAction<number | 'new'>>;
  setSelectedUserCouponId: Dispatch<SetStateAction<number | null>>;
  setSimulatingPayment: Dispatch<SetStateAction<boolean>>;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  submittedCartAuthenticated?: boolean;
  setCheckoutValidationAnnouncement: Dispatch<SetStateAction<string>>;
  shippingQuoteReady: boolean;
  shippingQuoteUnavailable: boolean;
  showCheckoutMessage: (type: CheckoutMessageType, messageText: string) => void;
  submittedCartItemsRef: MutableRefObject<CartItem[]>;
  submittingRef: MutableRefObject<boolean>;
  t: CheckoutTranslationFn;
  readGuestCartSnapshot: () => CartItem[];
};

const clearExpiredCheckoutSession = () => {
  clearStoredAuthSession();
};

/**
 * Commercial checkout order/payment action surface:
 * - place order (auth + guest) with idempotency + payment create
 * - retry payment / open payment URL / track order
 * - simulate payment (ops mode)
 * - restore cart + rollback pending payment
 */
export const useCheckoutOrderActions = ({
  expectedTotalAmount,
  onTotalChanged,
  addresses,
  cartItems,
  checkoutCartItemName,
  getCheckoutRegionValue,
  getCheckoutTextValue,
  closeCheckoutRegionCascader,
  createdOrder,
  customerNote = '',
  taxInvoice,
  guestPaymentEmail,
  guestPromoCode = '',
  authPromoCode = '',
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
  saveNewAddressToBook = false,
  setNewAddressAsDefault = false,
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
}: UseCheckoutOrderActionsParams) => {
  const suggestedProductCartAbortRef = useRef<AbortController | null>(null);
  const simulatePaymentAbortRef = useRef<AbortController | null>(null);
  const restoreProductsAbortRef = useRef<AbortController | null>(null);
  const rollbackInFlight = useRef(false);
  const submittedCartAuthenticatedRef = useRef<boolean | null>(null);
  if (submittedCartAuthenticatedRef.current === null && submittedCartAuthenticated !== undefined) {
    submittedCartAuthenticatedRef.current = submittedCartAuthenticated;
  }

  useEffect(() => () => {
    suggestedProductCartAbortRef.current?.abort();
    suggestedProductCartAbortRef.current = null;
    simulatePaymentAbortRef.current?.abort();
    simulatePaymentAbortRef.current = null;
    restoreProductsAbortRef.current?.abort();
    restoreProductsAbortRef.current = null;
  }, []);

  const buildAddress = (values: CheckoutFormValues) => {
    const address = selectedAddressId !== 'new'
      ? addresses.find((item) => String(item.id) === String(selectedAddressId)) || null
      : null;
    return buildCheckoutShippingAddressLine({
      selectedAddressId,
      selectedSavedAddress: address,
      selectedSavedAddressRegion,
      selectedSavedAddressPostalCode,
      selectedSavedAddressDetail,
      recipientName: getCheckoutTextValue('recipientName', values),
      phone: getCheckoutTextValue('phone', values),
      regionPath: getCheckoutRegionValue(values),
      postalCode: getCheckoutTextValue('postalCode', values),
      detailAddress: getCheckoutTextValue('shippingAddress', values),
      addressRequiredMessage: t('pages.checkout.addressRequired'),
    });
  };

  const buildRecipientPayload = (values: CheckoutFormValues) => buildCheckoutRecipientPayload({
    selectedAddressId,
    selectedSavedAddress,
    recipientName: getCheckoutTextValue('recipientName', values),
    phone: getCheckoutTextValue('phone', values),
  });

  const addSuggestedProduct = async (product: Product) => {
    if (hasPendingPurchaseChoice(product)) throw new Error(t('pages.wishlist.selectOptions'));
    if (cartItems.length >= CHECKOUT_LINE_LIMIT) {
      throw new Error(t('pages.cart.checkoutLineLimit', { max: CHECKOUT_LINE_LIMIT }));
    }
    if (submittingRef.current || suggestedProductCartAbortRef.current || createdOrder) throw new Error(t('messages.addFailed'));
    const productId = normalizePositiveProductId(product.id);
    if (productId === null) {
      throw new Error(t('messages.addFailed'));
    }
    const productWithSafeId = { ...product, id: productId };
    const reviewCart = () => {
      showCheckoutMessage('warning', t('pages.cart.reviewAddedItems'));
      navigate('/cart');
      throw new Error(t('pages.cart.reviewAddedItems'));
    };
    const includeAddedLine = (snapshot: CartItem[]) => {
      const selected = new Set(cartItems.map(item => item.id));
      const existing = snapshot.filter(item => selected.has(item.id));
      const unchanged = cartItems.every(item => existing.some(current => current.id === item.id
        && current.productId === item.productId && current.quantity === item.quantity
        && (current.selectedSpecs || '') === (item.selectedSpecs || '')));
      const added = snapshot.filter(item => item.productId === productId && !item.selectedSpecs && !selected.has(item.id));
      if (added.length !== 1 || added[0].quantity !== 1 || !isPurchasable(added[0])
        || !unchanged || existing.length !== selected.size || !existing.every(isPurchasable)) return reviewCart();
      const nextItems = [...existing, added[0]];
      if (!syncCheckoutCartItemIds(nextItems)) return reviewCart();
      setCartItems(nextItems);
    };
    const hasToken = hasAuthenticatedCartSession();
    if (hasToken) {
      const abortController = createApiAbortController();
      suggestedProductCartAbortRef.current = abortController;
      try {
        await cartApi.addItem(0, productId, 1, undefined, { signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted) return;
        dispatchDomEvent('shop:cart-updated');
        const response = await cartApi.getItems(0, { signal: abortController.signal }).catch(() => null);
        if (!mountedRef.current || abortController.signal.aborted) return;
        if (!response) return reviewCart();
        includeAddedLine(response.data);
        return;
      } catch (error: unknown) {
        if (!mountedRef.current || abortController.signal.aborted) return;
        if (isAuthExpiredError(error)) navigate(buildLoginUrlFromWindow(), { replace: true });
        throw error;
      } finally {
        if (suggestedProductCartAbortRef.current === abortController) suggestedProductCartAbortRef.current = null;
      }
    }
    const addedItem = addGuestCartItem(productWithSafeId, 1);
    if (!addedItem) {
      throw new Error(t('messages.addFailed'));
    }
    includeAddedLine(readGuestCartSnapshot());
  };

  const handleSubmit = async (values: CheckoutFormValues) => {
    closeCheckoutRegionCascader();
    if (suggestedProductCartAbortRef.current) {
      showCheckoutMessage('warning', t('pages.cart.checkoutSyncFailed'));
      return;
    }
    if (cartItems.length > CHECKOUT_LINE_LIMIT) {
      showCheckoutMessage('error', t('pages.cart.checkoutLineLimit', { max: CHECKOUT_LINE_LIMIT }));
      return;
    }
    if (!mountedRef.current || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    try {
      setCheckoutValidationAnnouncement('');
      const hasToken = hasAuthenticatedCartSession();
      const cartSubmitGuard = resolveCheckoutCartSubmitGuard({
        cartItemCount: cartItems.length,
        hasUnavailableSelected: cartItems.some((item) => !isPurchasable(item))
          || cartItems.some(item => !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > DEFAULT_CART_QUANTITY_LIMIT),
        paymentMethodsAvailable,
      });
      if (cartSubmitGuard === 'empty_cart') {
        showCheckoutMessage('error', t('pages.checkout.emptyCart'));
        return;
      }
      if (cartSubmitGuard === 'unavailable_selected') {
        showCheckoutMessage('error', t('pages.checkout.unavailableSelected'));
        return;
      }
      if (cartSubmitGuard === 'payment_unavailable') {
        showCheckoutMessage('error', t('pages.checkout.paymentUnavailable'));
        return;
      }
      const normalizedPaymentMethod = normalizeCheckoutText(values.paymentMethod, 40);
      const normalizedGuestEmail = hasToken ? undefined : normalizeCheckoutEmail(values.guestEmail);
      if (!paymentMethodDetails.some((method) => method.value === normalizedPaymentMethod)) {
        showCheckoutMessage('error', t('pages.checkout.paymentRequired'));
        return;
      }
      const contactSubmitGuard = resolveCheckoutContactSubmitGuard({
        hasToken,
        paymentMethod: normalizedPaymentMethod,
        guestEmail: normalizedGuestEmail,
        requiresBackendShippingQuote,
        shippingQuoteReady,
        shippingQuoteUnavailable,
      });
      if (contactSubmitGuard === 'payment_required') {
        showCheckoutMessage('error', t('pages.checkout.paymentRequired'));
        return;
      }
      if (contactSubmitGuard === 'email_invalid') {
        showCheckoutMessage('error', t('pages.checkout.emailInvalid'));
        return;
      }
      if (contactSubmitGuard === 'shipping_unavailable') {
        showCheckoutMessage('error', t('pages.checkout.shippingFeeUnavailable'));
        return;
      }
      if (contactSubmitGuard === 'shipping_calculating') {
        showCheckoutMessage('error', t('pages.checkout.shippingFeeCalculating'));
        return;
      }

      const normalizedTaxInvoicePayload: Partial<OrderInvoicePayload> = {};
      if (taxInvoice?.invoiceRequested) {
        const normalizedRfc = normalizeCheckoutText(taxInvoice.taxRfc, 13).toUpperCase();
        const normalizedLegalName = normalizeCheckoutText(taxInvoice.taxLegalName, 200);
        const normalizedCfdiUse = normalizeCheckoutText(taxInvoice.taxCfdiUse, 10).toUpperCase() || 'G03';
        const normalizedTaxPostalCode = normalizeCheckoutText(taxInvoice.taxPostalCode, 10);
        const normalizedTaxRegime = normalizeCheckoutText(taxInvoice.taxRegime, 10);
        if (!MEXICO_RFC_REGEX.test(normalizedRfc)) {
          showCheckoutMessage('error', t('pages.orderInvoice.taxRfcInvalid'));
          return;
        }
        if (!normalizedLegalName) {
          showCheckoutMessage('error', t('pages.orderInvoice.taxLegalNameRequired'));
          return;
        }
        if (!MEXICO_POSTAL_CODE_REGEX.test(normalizedTaxPostalCode)) {
          showCheckoutMessage('error', t('pages.orderInvoice.taxPostalCodeInvalid'));
          return;
        }
        if (normalizedTaxRegime && !MEXICO_TAX_REGIME_REGEX.test(normalizedTaxRegime)) {
          showCheckoutMessage('error', t('pages.orderInvoice.taxRegimeInvalid'));
          return;
        }
        normalizedTaxInvoicePayload.invoiceRequested = true;
        normalizedTaxInvoicePayload.taxRfc = normalizedRfc;
        normalizedTaxInvoicePayload.taxLegalName = normalizedLegalName;
        normalizedTaxInvoicePayload.taxCfdiUse = normalizedCfdiUse;
        normalizedTaxInvoicePayload.taxPostalCode = normalizedTaxPostalCode;
        if (normalizedTaxRegime) {
          normalizedTaxInvoicePayload.taxRegime = normalizedTaxRegime;
        }
      }

      if (!Number.isFinite(expectedTotalAmount) || expectedTotalAmount < 0) {
        showCheckoutMessage('error', t('pages.checkout.shippingFeeUnavailable'));
        return;
      }
      const confirmedTotal = Number(expectedTotalAmount.toFixed(2));
      const checkoutIdempotencyKey = getOrCreateCheckoutIdempotencyKey();
      setSubmitting(true);
      try {
        const shippingAddress = buildAddress(values);
        const recipientPayload = buildRecipientPayload(values);
        const normalizedCustomerNote = normalizeCheckoutText(customerNote, 500);
        const normalizedGuestCouponCode = normalizeCheckoutText(guestPromoCode, 64).toUpperCase();
        const normalizedAuthCouponCode = hasToken ? normalizeCheckoutText(authPromoCode, 64).toUpperCase() : '';
        const guestCheckoutPayload = {
          expectedTotalAmount: confirmedTotal,
          guestEmail: normalizedGuestEmail as string,
          guestName: normalizeCheckoutText(values.recipientName, 80),
          guestPhone: normalizeCheckoutPhone(values.phone),
          shippingAddress,
          paymentMethod: normalizedPaymentMethod,
          items: buildGuestCheckoutOrderItems(cartItems),
          ...(normalizedCustomerNote ? { customerNote: normalizedCustomerNote } : {}),
          ...(normalizedGuestCouponCode ? { couponCode: normalizedGuestCouponCode } : {}),
          ...normalizedTaxInvoicePayload,
        };
        const orderRes = hasToken
          ? await orderApi.checkout({
              expectedTotalAmount: confirmedTotal,
              cartItemIds: cartItems.map((item) => item.id),
              shippingAddress,
              recipientName: recipientPayload.recipientName,
              recipientPhone: recipientPayload.recipientPhone,
              paymentMethod: normalizedPaymentMethod,
              userCouponId: normalizedAuthCouponCode ? null : selectedUserCouponId,
              ...(selectedUserCouponId == null ? { autoSelectCoupon: false } : {}),
              ...(normalizedAuthCouponCode ? { couponCode: normalizedAuthCouponCode, autoSelectCoupon: false } : {}),
              ...(normalizedCustomerNote ? { customerNote: normalizedCustomerNote } : {}),
              ...normalizedTaxInvoicePayload,
            }, { idempotencyKey: checkoutIdempotencyKey })
          : await orderApi.guestCheckout(guestCheckoutPayload, { idempotencyKey: checkoutIdempotencyKey });
        const submittedCartItems = cartItems.map((item) => ({ ...item }));
        submittedCartItemsRef.current = submittedCartItems;
        submittedCartAuthenticatedRef.current = hasToken;
        if (mountedRef.current && hasToken && selectedAddressId === 'new' && saveNewAddressToBook && typeof addressApi?.create === 'function') {
          const regionPath = (getCheckoutRegionValue(values) || [])
            .map((segment) => normalizeCheckoutText(segment, 120))
            .filter(Boolean);
          const postalCode = normalizeCheckoutPostalCode(getCheckoutTextValue('postalCode', values));
          const detailAddress = normalizeCheckoutText(getCheckoutTextValue('shippingAddress', values), 260);
          const fullAddress = [regionPath.join(' '), postalCode, detailAddress].filter(Boolean).join(' ');
          void Promise.resolve(addressApi.create({
            recipientName: recipientPayload.recipientName,
            phone: recipientPayload.recipientPhone,
            region: regionPath,
            postalCode,
            detailAddress,
            address: fullAddress,
            isDefault: Boolean(setNewAddressAsDefault),
          })).then((savedRes) => {
            if (mountedRef.current && savedRes?.data) {
              setAddresses((current) => [savedRes.data, ...current.filter((item) => item.id !== savedRes.data.id)]);
            }
          }).catch((saveAddressError: unknown) => {
            reportNonBlockingError('Checkout.saveNewAddress', saveAddressError);
          });
        }
        const confirmationKey = checkoutConfirmationKey(orderRes.data);
        if (confirmationKey) {
          clearCheckoutPendingOrder();
          clearCheckoutIdempotencyKey();
        } else {
          persistCheckoutPendingOrder(orderRes.data, normalizedPaymentMethod, normalizedGuestEmail, submittedCartItems, hasToken);
        }
        if (mountedRef.current) {
          setCreatedOrder(orderRes.data);
          setPendingPaymentMethod(normalizedPaymentMethod);
          setGuestPaymentEmail(normalizedGuestEmail);
        }
        if (!hasToken && normalizedGuestEmail && orderRes.data.orderNo) {
          saveGuestSupportContext({ orderNo: orderRes.data.orderNo, email: normalizedGuestEmail });
        }
        clearCheckoutCartItemIds();
        removeSessionStorageItem('checkoutPaymentMethod');
        if (!hasToken) {
          const remaining = removeGuestCartItems(cartItems.map((item) => item.id));
          if (remaining === null && mountedRef.current) {
            showCheckoutMessage('warning', t('messages.guestCartCleanupFailed'));
          }
        } else {
          dispatchDomEvent('shop:cart-updated');
        }
        dispatchDomEvent('shop:coupons-updated');
        // The order may have been committed while the shopper was leaving.
        // Keep the recovery snapshot, but do not create a payment or redirect
        // from a checkout page that is no longer active.
        if (!mountedRef.current) return;
        setPaymentCreateError(null);
        if (confirmationKey) {
          setPayment(null);
          showCheckoutMessage('success', t(confirmationKey));
          return;
        }
        if (orderRes.data.status !== 'PENDING_PAYMENT') return;
        // Older servers and idempotent replays can return an already-created order.
        // Keep the recovery screen, but never open a payment at an unconfirmed price.
        if (orderRes.data.totalAmount !== confirmedTotal) {
          setPayment(null);
          setPaymentCreateError(t('pages.checkout.reviewOrderTotal'));
          return;
        }
        let paymentRes;
        try {
          paymentRes = await paymentApi.create(
            orderRes.data.id,
            normalizedPaymentMethod,
            normalizedGuestEmail,
            hasToken ? undefined : orderRes.data.orderNo,
          );
        } catch (paymentError: unknown) {
          if (!mountedRef.current) return;
          setPayment(null);
          setPaymentCreateError(getApiErrorMessage(paymentError, t('pages.payment.createFailed'), language));
          showCheckoutMessage('warning', t('pages.checkout.orderCreatedPaymentPending'));
          return;
        }
        if (!mountedRef.current) return;
        setPayment(paymentRes.data);
        clearCheckoutIdempotencyKey();
        showCheckoutMessage('success', t('pages.checkout.orderCreated'));
        if (paymentRes.data.paymentUrl && checkoutPaymentActions(orderRes.data.status, paymentRes.data).canOpen) {
          if (!navigateToCommercialPaymentUrl(paymentRes.data.paymentUrl)) {
            showCheckoutMessage('error', t('pages.payment.failed'));
          }
        }
      } catch (error: unknown) {
        if (!mountedRef.current) return;
        if (hasToken && isAuthExpiredError(error)) {
          clearExpiredCheckoutSession();
          clearCheckoutIdempotencyKey();
          clearCheckoutPendingOrder();
          setAddresses([]);
          setSelectedAddressId('new');
          setSelectedUserCouponId(null);
          setCouponQuote(null);
          setGuestPaymentEmail(undefined);
          syncCheckoutCartItemIds([]);
          setCartItems([]);
          showCheckoutMessage('warning', t('pages.checkout.authExpired'));
          navigate(buildLoginUrlFromWindow(), { replace: true });
          return;
        }
        if (isFinalCheckoutOrderError(error)) {
          clearCheckoutIdempotencyKey();
          clearCheckoutPendingOrder();
        }
        const response = getCheckoutErrorResponse(error);
        const current = response?.data?.currentTotalAmount;
        if (response?.status === 409 && response.data?.code === 'CHECKOUT_TOTAL_CHANGED'
          && typeof current === 'number' && Number.isFinite(current) && current >= 0) {
          onTotalChanged(confirmedTotal, current);
          return;
        }
        showCheckoutMessage('error', getApiErrorMessage(error, t('pages.checkout.orderCreateFailed'), language));
      } finally {
        if (mountedRef.current) setSubmitting(false);
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const retryCreatePayment = async () => {
    if (!checkoutPaymentActions(createdOrder?.status, payment).canRetry) return;
    if (submittingRef.current || rollbackInFlight.current || paymentSimulatingRef.current) return;
    if (!mountedRef.current || !createdOrder || paymentRetryingRef.current) return;
    paymentRetryingRef.current = true;
    const requestSeq = paymentCreateRequestSeqRef.current + 1;
    paymentCreateRequestSeqRef.current = requestSeq;
    setPaying(true);
    try {
      const guestOrderNo = guestPaymentEmail ? createdOrder.orderNo : undefined;
      const paymentRes = await paymentApi.create(createdOrder.id, pendingPaymentMethod, guestPaymentEmail, guestOrderNo);
      if (!mountedRef.current || paymentCreateRequestSeqRef.current !== requestSeq) return;
      setPayment(paymentRes.data);
      clearCheckoutIdempotencyKey();
      setPaymentCreateError(null);
      showCheckoutMessage('success', t('pages.checkout.paymentReady'));
      if (paymentRes.data.paymentUrl && checkoutPaymentActions(createdOrder.status, paymentRes.data).canOpen
        && !navigateToCommercialPaymentUrl(paymentRes.data.paymentUrl)) {
        showCheckoutMessage('error', t('pages.payment.failed'));
      }
    } catch (error: unknown) {
      if (!mountedRef.current || paymentCreateRequestSeqRef.current !== requestSeq) return;
      const localizedError = getApiErrorMessage(error, t('pages.payment.createFailed'), language);
      setPaymentCreateError(localizedError);
      showCheckoutMessage('error', localizedError);
    } finally {
      if (mountedRef.current && paymentCreateRequestSeqRef.current === requestSeq) {
        setPaying(false);
      }
      paymentRetryingRef.current = false;
    }
  };

  const openPaymentUrl = () => {
    if (rollbackInFlight.current || paymentRetryingRef.current) return;
    if (!checkoutPaymentActions(createdOrder?.status, payment).canOpen) {
      showCheckoutMessage('warning', t('pages.checkout.paymentRecoveryNextRetry'));
      return;
    }
    if (payment?.paymentUrl && !navigateToCommercialPaymentUrl(payment.paymentUrl)) {
      showCheckoutMessage('error', t('pages.payment.failed'));
    }
  };

  const openTrackedOrder = () => {
    const orderNo = createdOrder?.orderNo || (createdOrder?.id ? String(createdOrder.id) : '');
    if (guestPaymentEmail && orderNo) {
      saveGuestSupportContext({ orderNo, email: guestPaymentEmail });
      navigate(`/track-order?orderNo=${encodeURIComponent(orderNo)}`);
      return;
    }
    navigate('/track-order');
  };

  const simulatePayment = async () => {
    if (rollbackInFlight.current || paymentRetryingRef.current || submittingRef.current) return;
    if (!payment || paymentSimulatingRef.current) return;
    paymentSimulatingRef.current = true;
    const abortController = createApiAbortController();
    simulatePaymentAbortRef.current?.abort();
    simulatePaymentAbortRef.current = abortController;
    setSimulatingPayment(true);
    try {
      const paymentRes = await paymentApi.simulateCallback(payment.id, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted) return;
      setPayment(paymentRes.data);
      if (createdOrder?.id && hasAuthenticatedCartSession()) {
        const orderRes = await orderApi.getById(createdOrder.id, undefined, undefined, { signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted) return;
        setCreatedOrder(orderRes.data);
      } else if (createdOrder) {
        if (!mountedRef.current || abortController.signal.aborted) return;
        setCreatedOrder({ ...createdOrder, status: 'PENDING_SHIPMENT' });
      }
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted) return;
      showCheckoutMessage('error', getApiErrorMessage(error, t('pages.checkout.simulatePaymentFailed'), language));
    } finally {
      if (simulatePaymentAbortRef.current === abortController) {
        simulatePaymentAbortRef.current = null;
        if (mountedRef.current && !abortController.signal.aborted) setSimulatingPayment(false);
        paymentSimulatingRef.current = false;
      }
    }
  };

  const restoreSubmittedCartItems = async () => {
    const submittedWasAuthenticated = submittedCartAuthenticatedRef.current;
    const hasToken = submittedWasAuthenticated === null
      ? hasAuthenticatedCartSession()
      : submittedWasAuthenticated;
    if (hasToken && !hasAuthenticatedCartSession()) return false;
    const submittedCartItems = submittedCartItemsRef.current;
    if (!submittedCartItems.length) return false;
    if (hasToken) {
      const results = await allSettledWithConcurrency(
        submittedCartItems,
        (item) => cartApi.addItem(0, item.productId, item.quantity, item.selectedSpecs),
      );
      if (!mountedRef.current) return false;
      dispatchDomEvent('shop:cart-updated');
      return results.every(result => result.status === 'fulfilled');
    }
    const submittedProductIds = submittedCartItems.map((item) => item.productId);
    const productIds: number[] = [];
    const productIdSet = new Set<number>();
    for (const rawProductId of submittedProductIds) {
      const productId = Number(rawProductId);
      if (Number.isFinite(productId) && productId > 0 && !productIdSet.has(productId)) {
        productIdSet.add(productId);
        productIds.push(productId);
      }
    }
    let latestProducts = new Map<number, Product>();
    if (productIds.length > 0) {
      const abortController = createApiAbortController();
      restoreProductsAbortRef.current?.abort();
      restoreProductsAbortRef.current = abortController;
      try {
        const res = await productApi.getByIds(productIds, { bypassCache: true, signal: abortController.signal });
        if (!mountedRef.current || abortController.signal.aborted) return false;
        latestProducts = new Map<number, Product>();
        for (const product of (Array.isArray(res.data) ? res.data : [])) {
          latestProducts.set(Number(product.id), product);
        }
      } catch (error) {
        if (!mountedRef.current || abortController.signal.aborted) return false;
        reportNonBlockingError('checkout.restoreSubmittedCartItems product refresh failed', error);
      } finally {
        if (restoreProductsAbortRef.current === abortController) restoreProductsAbortRef.current = null;
      }
    }
    if (!mountedRef.current) return false;
    let complete = true;
    const currentLines = new Map(readGuestCartSnapshot().map(line => [line.id, line]));
    submittedCartItems.forEach((item) => {
      // A failed post-order cleanup may have left the submitted row in storage.
      const current = currentLines.get(item.id);
      if (current && current.productId === item.productId && (current.selectedSpecs || '') === (item.selectedSpecs || '')) {
        if (current.quantity < item.quantity) complete = false;
        return;
      }
      const latestProduct = latestProducts.get(item.productId);
      const restoreLine = buildGuestRestoreCartLine(item, latestProduct, checkoutCartItemName(item));
      const added = addGuestCartItem(restoreLine.product, restoreLine.quantity, restoreLine.selectedSpecs, restoreLine.restorePrice);
      if (!added || added.quantity < item.quantity) complete = false;
    });
    return complete;
  };

  const rollbackPendingPayment = () => {
    if (rollbackInFlight.current || submittingRef.current || paymentRetryingRef.current || paymentSimulatingRef.current) return;
    if (!createdOrder || createdOrder.status !== 'PENDING_PAYMENT') return;
    setRollbackConfirmOpen(true);
  };

  const handleRollbackConfirm = async () => {
    if (!mountedRef.current || rollbackInFlight.current || submittingRef.current || paymentRetryingRef.current || paymentSimulatingRef.current) return;
    if (!checkoutPaymentActions(createdOrder?.status, payment).canRetry) return;
    if (!createdOrder || createdOrder.status !== 'PENDING_PAYMENT') return;
    if (submittedCartAuthenticatedRef.current === true && !hasAuthenticatedCartSession()) {
      showCheckoutMessage('error', t('pages.checkout.authExpired'));
      navigate(buildLoginUrlFromWindow());
      return;
    }
    rollbackInFlight.current = true;
    setCancelingPayment(true);
    try {
      await orderApi.cancelPending(createdOrder.id, guestPaymentEmail, guestPaymentEmail ? createdOrder.orderNo : undefined);
      clearCheckoutIdempotencyKey();
      clearCheckoutPendingOrder();
      if (!mountedRef.current) return;
      if (hasAuthenticatedCartSession()) {
        dispatchDomEvent('shop:coupons-updated');
      }
      const restored = await restoreSubmittedCartItems().catch((error: unknown) => {
        reportNonBlockingError('checkout.restoreSubmittedCartItems', error);
        return false;
      });
      if (!mountedRef.current) return;
      submittedCartAuthenticatedRef.current = null;
      submittedCartItemsRef.current = [];
      setPayment(null);
      setCreatedOrder(null);
      setPaymentCreateError(null);
      setRollbackConfirmOpen(false);
      if (restored) showCheckoutMessage('success', t('pages.checkout.rollbackPaymentSuccess'));
      else showCheckoutMessage('warning', t('pages.checkout.rollbackRestoreIncomplete'));
      navigate('/cart', { replace: true });
    } catch (error: unknown) {
      if (mountedRef.current) {
        showCheckoutMessage('error', getApiErrorMessage(error, t('pages.checkout.rollbackPaymentFailed'), language));
      }
    } finally {
      rollbackInFlight.current = false;
      if (mountedRef.current) setCancelingPayment(false);
    }
  };


  return {
    addSuggestedProduct,
    handleRollbackConfirm,
    handleSubmit,
    openPaymentUrl,
    openTrackedOrder,
    retryCreatePayment,
    rollbackPendingPayment,
    simulatePayment,
  };
};
