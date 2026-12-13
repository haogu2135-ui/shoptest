import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { Form } from 'antd';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cartApi, createApiAbortController, orderApi, paymentApi, productApi } from '../api';
import type { CartItem, OrderMilestoneEvent, OrderCustomer, OrderInvoicePayload, OrderItemCustomer, OrderReorderAdjustedItem, OrderReorderPreviewResponse, OrderReorderPriceChangeItem, OrderReorderResponse, OrderReorderUnavailableItem, PaymentChannel, PaymentCustomer, ProductPublic, ReturnPreviewResponse } from '../types';
import { hasReorderSummaryDiffs, normalizeReorderSummary } from '../components/ReorderSummaryModal';
import ShopUpload from '../components/ShopUpload';
import ShopButton from '../components/ShopButton';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createPaymentMethodOptions, filterPaymentChannelsForMarket } from '../utils/paymentMethods';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useMarket } from '../hooks/useMarket';
import {
  isReturnReasonReady,
  isReturnTrackingReady,
  normalizeReturnReason,
  normalizeReturnTrackingNumber,
} from '../utils/returnFlow';
import { addGuestCartItem } from '../utils/guestCart';
import { buildGuestRestoreCartLine, checkoutPaymentActions, clearCancelledCheckout } from '../utils/checkoutHelpers';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { dispatchDomEvent } from '../utils/domEvents';
import { getLocalStorageItem, hasStoredValue } from '../utils/safeStorage';
import { loadGuestSupportContext, normalizeGuestSupportContext, saveGuestSupportContext } from '../utils/guestSupportContext';
import { getApiErrorMessage } from '../utils/apiError';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { isAdminRole } from '../utils/roles';
import { navigateToCommercialPaymentUrl, getPaymentRecoveryState } from '../utils/paymentRecovery';
import {
  ORDER_TRACKING_AUTO_REFRESH_MS,
  buildOrderTrackingActionLabels,
  buildOrderTrackingPanelProps,
  cleanTrackingParam,
  formatOrderTrackingStatusLabel,
  getTrackingStep,
  isGuestTrackedOrder,
  resolveOrderTrackingAccessFlags,
  resolveOrderTrackingAssurancePlanDescriptor,
  resolveOrderTrackingDateLocale,
  resolveOrderTrackingNextActionDescriptor,
  resolveOrderTrackingOrderLabel,
  resolveOrderTrackingStatusColor,
  shouldAutoRefreshTrackedOrder,
} from './orderTrackingHelpers';
import {
  OrderTrackingDialogs,
  OrderTrackingMainPanels,
  type OrderTrackingPanelsProps,
} from './orderTrackingPanels';
import './OrderTracking.css';

export { ORDER_TRACKING_AUTO_REFRESH_MS, shouldAutoRefreshTrackedOrder } from './orderTrackingHelpers';

const buildGuestOrderRegisterUrl = (orderNo?: string | null, email?: string | null) => {
  const params = new URLSearchParams();
  const cleanOrderNo = String(orderNo || '').trim();
  const redirectTarget = cleanOrderNo
    ? `/track-order?orderNo=${encodeURIComponent(cleanOrderNo)}`
    : '/track-order';
  params.set('redirect', redirectTarget);
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (cleanEmail) {
    params.set('email', cleanEmail);
  }
  return `/register?${params.toString()}`;
};

const OrderTracking: React.FC = () => {
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [paying, setPaying] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const rollbackInFlight = useRef(false);
  const [rollbackConfirmOpen, setRollbackConfirmOpen] = useState(false);
  const [receiptConfirmOpen, setReceiptConfirmOpen] = useState(false);
  const [confirmingReceipt, setConfirmingReceipt] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [reorderPreview, setReorderPreview] = useState<OrderReorderPreviewResponse | null>(null);
  const [reorderSummary, setReorderSummary] = useState<OrderReorderResponse | null>(null);
  const [returning, setReturning] = useState(false);
  const [cancelingReturn, setCancelingReturn] = useState(false);
  const [cancelReturnConfirmOpen, setCancelReturnConfirmOpen] = useState(false);
  const [returnShipping, setReturnShipping] = useState(false);
  const [returnRequestOpen, setReturnRequestOpen] = useState(false);
  const [returnShipmentOpen, setReturnShipmentOpen] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [returnTrackingNumber, setReturnTrackingNumber] = useState('');
  const [returnImageUrls, setReturnImageUrls] = useState<string[]>([]);
  const [uploadingReturnImage, setUploadingReturnImage] = useState(false);
  const [selectedReturnQuantities, setSelectedReturnQuantities] = useState<Record<number, number>>({});
  const [returnPreview, setReturnPreview] = useState<ReturnPreviewResponse | null>(null);
  const [returnPreviewLoading, setReturnPreviewLoading] = useState(false);
  const [returnPreviewUnavailable, setReturnPreviewUnavailable] = useState(false);
  const returnPreviewAbortRef = useRef<AbortController | null>(null);
  const returnPreviewSeqRef = useRef(0);
  const [cancelPreShipmentOpen, setCancelPreShipmentOpen] = useState(false);
  const [cancelPreShipmentReason, setCancelPreShipmentReason] = useState('');
  const [cancelPreShipmentManualHint, setCancelPreShipmentManualHint] = useState(false);
  const [cancelingPreShipment, setCancelingPreShipment] = useState(false);
  const [editShippingOpen, setEditShippingOpen] = useState(false);
  const [editShippingAddress, setEditShippingAddress] = useState('');
  const [editRecipientName, setEditRecipientName] = useState('');
  const [editRecipientPhone, setEditRecipientPhone] = useState('');
  const [editCustomerNote, setEditCustomerNote] = useState('');
  const [savingShippingAddress, setSavingShippingAddress] = useState(false);
  const [syncingPayment, setSyncingPayment] = useState(false);
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>([]);
  const [pendingPaymentMethod, setPendingPaymentMethod] = useState('');
  const [switchingPaymentMethod, setSwitchingPaymentMethod] = useState(false);
  const [claimingGuestOrder, setClaimingGuestOrder] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [trackedEmail, setTrackedEmail] = useState('');
  const [trackedGuestAccessToken, setTrackedGuestAccessToken] = useState('');
  const [order, setOrder] = useState<OrderCustomer | null>(null);
  const [items, setItems] = useState<OrderItemCustomer[]>([]);
  const [orderEvents, setOrderEvents] = useState<OrderMilestoneEvent[]>([]);
  const [timelineRefreshKey, setTimelineRefreshKey] = useState(0);
  const [detailsRestricted, setDetailsRestricted] = useState(false);
  const [prefillNoticeVisible, setPrefillNoticeVisible] = useState(false);
  const [paymentReturnEmailGateVisible, setPaymentReturnEmailGateVisible] = useState(false);
  const paymentReturnEmailInputRef = useRef<HTMLInputElement | null>(null);
  const paymentReturnAutoTrackKeyRef = useRef('');
  const mountedRef = useRef(true);
  const trackRequestSeqRef = useRef(0);
  const trackAbortRef = useRef<AbortController | null>(null);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const paymentAbortRef = useRef<AbortController | null>(null);
  const paymentRequestSeqRef = useRef(0);
  const payingRef = useRef(false);
  const reorderingRef = useRef(false);
  const cancelingReturnRef = useRef(false);
  const timelineAbortRef = useRef<AbortController | null>(null);
  const timelineSeqRef = useRef(0);
  const { t, language } = useLanguage();
  usePageTitle(t('pages.orderTracking.title'));
  useDocumentMeta({
    title: t('pages.orderTracking.title'),
    description: t('common.siteDescription'),
    path: '/track-order',
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });
  const { currency, formatMoney, returnWindowDays } = useMarket();
  const dateLocale = resolveOrderTrackingDateLocale(language);
  const orderTrackingItemName = (item: Pick<OrderItemCustomer, 'productId' | 'productName'>) => (
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId })
  );
  const formatOrderStatusLabel = useCallback(
    (status?: string) => formatOrderTrackingStatusLabel({ t, status }),
    [t],
  );
  const getOrderStatusColor = useCallback(
    (status?: string) => resolveOrderTrackingStatusColor(status),
    [],
  );
  const trackingStep = getTrackingStep(order?.status);
  const paymentReturnStatus = cleanTrackingParam(searchParams.get('payment'), 40).toLowerCase();
  const isSignedIn = hasStoredValue('token');
  const {
    canUseGuestActions,
    canUseSignedInActions,
    canOperateTrackedOrder,
    canShowFullTrackingDetails,
  } = resolveOrderTrackingAccessFlags({
    order,
    trackedEmail,
    isSignedIn,
    detailsRestricted,
    isAdmin: isAdminRole(getLocalStorageItem('role')),
  });
  const trackedOrderLabel = resolveOrderTrackingOrderLabel({ t, order });
  const {
    trackActionLabel,
    returnRequestActionLabel,
    returnShipmentActionLabel,
    returnReasonInputLabel,
    returnTrackingInputLabel,
  } = buildOrderTrackingActionLabels({ t, trackedOrderLabel });
  const signInForOrder = useCallback(() => navigate(buildLoginUrlFromWindow()), [navigate]);
  const supportOpen = useCallback(() => {
    if (isGuestTrackedOrder(order) && order?.orderNo && trackedEmail) {
      saveGuestSupportContext({ orderNo: order.orderNo, email: trackedEmail });
      dispatchDomEvent('shop:open-support', { orderNo: order.orderNo, email: trackedEmail });
      return;
    }
    if (!hasStoredValue('token')) {
      dispatchDomEvent('shop:open-support', { clearGuestContext: true });
      return;
    }
    dispatchDomEvent('shop:open-support', { clearGuestContext: true });
  }, [order, trackedEmail]);
  const nextAction = useMemo(
    () => resolveOrderTrackingNextActionDescriptor({
      t,
      order,
      canOperateTrackedOrder,
      dateLocale,
    }),
    [canOperateTrackedOrder, dateLocale, order, t],
  );
  const assurancePlanDescriptor = useMemo(
    () => resolveOrderTrackingAssurancePlanDescriptor({
      t,
      order,
      detailsRestricted,
      items,
    }),
    [detailsRestricted, items, order, t],
  );
  const assurancePlan = useMemo(() => {
    if (!assurancePlanDescriptor) return null;
    return {
      itemCount: assurancePlanDescriptor.itemCount,
      title: assurancePlanDescriptor.title,
      text: assurancePlanDescriptor.text,
      primaryLabel: assurancePlanDescriptor.primaryLabel,
      primaryAction: assurancePlanDescriptor.intent === 'shop-again'
        ? () => navigate('/products')
        : supportOpen,
    };
  }, [assurancePlanDescriptor, navigate, supportOpen]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      trackRequestSeqRef.current += 1;
      returnPreviewSeqRef.current += 1;
      timelineSeqRef.current += 1;
      trackAbortRef.current?.abort();
      refreshAbortRef.current?.abort();
      paymentAbortRef.current?.abort();
      returnPreviewAbortRef.current?.abort();
      timelineAbortRef.current?.abort();
    };
  }, []);

  const trackOrder = useCallback(async (values: { orderNo: string; email: string }, quiet = false) => {
    trackAbortRef.current?.abort();
    refreshAbortRef.current?.abort();
    paymentAbortRef.current?.abort();
    paymentRequestSeqRef.current += 1;
    const requestSeq = trackRequestSeqRef.current + 1;
    trackRequestSeqRef.current = requestSeq;
    const abortController = createApiAbortController();
    trackAbortRef.current = abortController;
    const isCurrentTrackRequest = () => mountedRef.current && trackRequestSeqRef.current === requestSeq;
    setLoading(true);
    setLookupError('');
    setReturnRequestOpen(false);
    setReturnShipmentOpen(false);
    setCancelReturnConfirmOpen(false);
    setInvoiceModalOpen(false);
    setOrderEvents([]);
    setCancelPreShipmentOpen(false);
    setEditShippingOpen(false);
    setReturnReason('');
    setReturnTrackingNumber('');
    setReturnImageUrls([]);
    setSelectedReturnQuantities({});
    setReturnPreview(null);
    setReturnPreviewLoading(false);
    setReturnPreviewUnavailable(false);
    const normalizedEmail = values.email.trim().toLowerCase();
    try {
      const res = await orderApi.track(values.orderNo.trim(), normalizedEmail, { signal: abortController.signal });
      if (!isCurrentTrackRequest()) {
        return;
      }
      const accessToken = String(res.data.guestAccessToken || '').trim();
      const storedContext = loadGuestSupportContext();
      const knownEmail = normalizedEmail || storedContext?.email || '';
      const resolvedAccessToken = accessToken || (
        storedContext?.orderNo && res.data.order?.orderNo
        && storedContext.orderNo.trim().toUpperCase() === res.data.order.orderNo.trim().toUpperCase()
          ? String(storedContext.accessToken || '').trim()
          : ''
      );
      if (res.data.order?.orderNo && resolvedAccessToken) {
        saveGuestSupportContext({ orderNo: res.data.order.orderNo, email: knownEmail, accessToken: resolvedAccessToken });
      }
      setTrackedEmail(knownEmail);
      setTrackedGuestAccessToken(resolvedAccessToken);
      setOrder(res.data.order);
      setItems(res.data.items || []);
      setDetailsRestricted(res.data.detailsRestricted === true);
      setReturnReason(res.data.order?.returnReason || '');
      setReturnTrackingNumber(res.data.order?.returnTrackingNumber || '');
    } catch (error: unknown) {
      if (!isCurrentTrackRequest()) {
        return;
      }
      if (abortController.signal.aborted) {
        return;
      }
      setTrackedEmail('');
      setTrackedGuestAccessToken('');
      setOrder(null);
      setItems([]);
      setDetailsRestricted(false);
      const errorMessage = getApiErrorMessage(error, t('pages.orderTracking.notFound'), language);
      setLookupError(errorMessage);
      if (!quiet) {
        announceAccessibleMessage(errorMessage, 'error');
      }
    } finally {
      if (trackAbortRef.current === abortController) {
        trackAbortRef.current = null;
      }
      if (isCurrentTrackRequest()) {
        setLoading(false);
      }
    }
  }, [language, t]);

  const onFinish = (values: { orderNo: string; email: string }) => {
    setPrefillNoticeVisible(false);
    setPaymentReturnEmailGateVisible(false);
    void trackOrder(values);
  };

  useEffect(() => {
    const orderNo = cleanTrackingParam(searchParams.get('orderNo') || searchParams.get('order'), 80);
    const queryContext = normalizeGuestSupportContext({
      orderNo,
      email: searchParams.get('guestEmail') || searchParams.get('email'),
    });
    if (queryContext) {
      saveGuestSupportContext(queryContext);
    }
    if (searchParams.has('email') || searchParams.has('guestEmail')) {
      const sanitized = new URLSearchParams(searchParams);
      sanitized.delete('email');
      sanitized.delete('guestEmail');
      if (sanitized.toString() !== searchParams.toString()) {
        setSearchParams(sanitized, { replace: true });
      }
    }
    const storedContext = queryContext || loadGuestSupportContext();
    const storedEmail = storedContext?.orderNo.toUpperCase() === orderNo.toUpperCase() ? storedContext.email : '';
    const email = storedEmail;
    if (!orderNo) {
      setPrefillNoticeVisible(false);
      return;
    }
    form.setFieldsValue(email ? { orderNo, email } : { orderNo });
    setPrefillNoticeVisible(Boolean(email));
  }, [form, searchParams, setSearchParams]);

  useEffect(() => {
    const isPaymentReturn = paymentReturnStatus === 'success'
      || paymentReturnStatus === 'cancelled'
      || paymentReturnStatus === 'canceled'
      || paymentReturnStatus === 'failed';
    if (!isPaymentReturn || order || loading) {
      return;
    }

    const orderNo = cleanTrackingParam(searchParams.get('orderNo') || searchParams.get('order'), 80);
    if (!orderNo) {
      return;
    }

    const queryContext = normalizeGuestSupportContext({
      orderNo,
      email: searchParams.get('guestEmail') || searchParams.get('email'),
    });
    const storedContext = queryContext || loadGuestSupportContext();
    const email = storedContext && storedContext.orderNo.toUpperCase() === orderNo.toUpperCase()
      ? String(storedContext.email || '').trim().toLowerCase()
      : '';
    if (!email) {
      form.setFieldsValue({ orderNo });
      setPaymentReturnEmailGateVisible(true);
      window.requestAnimationFrame(() => {
        paymentReturnEmailInputRef.current?.focus?.();
      });
      return;
    }

    setPaymentReturnEmailGateVisible(false);
    const autoTrackKey = `${paymentReturnStatus}:${orderNo}:${email}`;
    if (paymentReturnAutoTrackKeyRef.current === autoTrackKey) {
      return;
    }
    paymentReturnAutoTrackKeyRef.current = autoTrackKey;
    form.setFieldsValue({ orderNo, email });
    setPrefillNoticeVisible(false);
    void trackOrder({ orderNo, email }, true);
  }, [form, loading, order, paymentReturnStatus, searchParams, trackOrder]);

  const refreshTrackedOrder = useCallback(async (quiet = false) => {
    if (!order?.orderNo || !trackedEmail) return false;
    if (quiet && refreshAbortRef.current) return false;
    refreshAbortRef.current?.abort();
    const abortController = createApiAbortController();
    refreshAbortRef.current = abortController;
    try {
      const refreshed = await orderApi.track(order.orderNo, trackedEmail, { signal: abortController.signal, bypassCache: true });
      if (!mountedRef.current || abortController.signal.aborted) return false;
      const refreshedToken = String(refreshed.data.guestAccessToken || '').trim();
      if (refreshedToken) {
        setTrackedGuestAccessToken(refreshedToken);
        if (refreshed.data.order?.orderNo) {
          saveGuestSupportContext({ orderNo: refreshed.data.order.orderNo, email: trackedEmail, accessToken: refreshedToken });
        }
      }
      setOrder(refreshed.data.order);
      setItems(refreshed.data.items || []);
      setDetailsRestricted(refreshed.data.detailsRestricted === true);
      setReturnReason(refreshed.data.order?.returnReason || '');
      setReturnTrackingNumber(refreshed.data.order?.returnTrackingNumber || '');
      setTimelineRefreshKey((key) => key + 1);
      return true;
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted) return false;
      if (!quiet) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.orderTracking.trackingFailed'), language), 'warning');
      }
      return false;
    } finally {
      if (refreshAbortRef.current === abortController) {
        refreshAbortRef.current = null;
      }
    }
  }, [language, order?.orderNo, t, trackedEmail]);

  const autoRefreshEnabled = Boolean(order?.orderNo && trackedEmail && !detailsRestricted && shouldAutoRefreshTrackedOrder(order));

  useEffect(() => {
    if (!autoRefreshEnabled) return;

    let disposed = false;
    const runAutoRefresh = async () => {
      if (disposed || !mountedRef.current || (typeof document !== 'undefined' && document.hidden)) return;
      await refreshTrackedOrder(true);
    };

    let refreshTimer: number | null = null;
    const scheduleAutoRefresh = () => {
      if (disposed || !mountedRef.current || refreshTimer !== null || (typeof document !== 'undefined' && document.hidden)) return;
      refreshTimer = window.setTimeout(async () => {
        refreshTimer = null;
        if (disposed || !mountedRef.current) return;
        await runAutoRefresh();
        if (disposed || !mountedRef.current) return;
        scheduleAutoRefresh();
      }, ORDER_TRACKING_AUTO_REFRESH_MS);
    };
    const handleVisibilityChange = () => {
      if (disposed || !mountedRef.current) return;
      if (typeof document === 'undefined' || !document.hidden) {
        scheduleAutoRefresh();
      }
    };

    scheduleAutoRefresh();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      disposed = true;
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
        refreshTimer = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [autoRefreshEnabled, refreshTrackedOrder]);

  const continuePayment = async () => {
    if (rollbackInFlight.current) return;
    if (!order || order.status !== 'PENDING_PAYMENT' || !canOperateTrackedOrder) return;
    if (payingRef.current) return;
    payingRef.current = true;
    paymentAbortRef.current?.abort();
    const abortController = createApiAbortController();
    paymentAbortRef.current = abortController;
    const requestSeq = paymentRequestSeqRef.current + 1;
    paymentRequestSeqRef.current = requestSeq;
    const isCurrentPaymentRequest = () => mountedRef.current
      && paymentRequestSeqRef.current === requestSeq
      && paymentAbortRef.current === abortController
      && !abortController.signal.aborted;
    setPaying(true);
    try {
      const paymentsRes = await paymentApi.getByOrder(order.id, canUseGuestActions ? trackedEmail : undefined, canUseGuestActions ? order.orderNo : undefined, { signal: abortController.signal });
      if (!isCurrentPaymentRequest()) return;
      const payments = paymentsRes.data || [];
      let reconcileRequired = false;
      let paidPayment: PaymentCustomer | undefined;
      let pendingPayment: PaymentCustomer | undefined;
      payments.forEach((payment: PaymentCustomer) => {
        const normalizedStatus = String(payment.status || '').trim().toUpperCase();
        if (['RECONCILE_REQUIRED', 'REFUNDING', 'REFUNDED'].includes(normalizedStatus)) reconcileRequired = true;
        if (!paidPayment && normalizedStatus === 'PAID') {
          paidPayment = payment;
        } else if (!pendingPayment && payment.status === 'PENDING' && !getPaymentRecoveryState(payment).isExpired) {
          pendingPayment = payment;
        }
      });
      if (reconcileRequired) {
        announceAccessibleMessage(t('pages.profile.paymentReturnReconcileRequired'), 'warning');
        return;
      }
      const reusablePayment = paidPayment || pendingPayment;
      let payment = reusablePayment;
      if (!payment) {
        const channelsRes = await paymentApi.getChannels({ signal: abortController.signal });
        if (!isCurrentPaymentRequest()) return;
        const channels = filterPaymentChannelsForMarket(channelsRes.data || [], { currency });
        let matchingChannel: string | undefined;
        let recommendedChannel: string | undefined;
        channels.forEach((item) => {
          if (!matchingChannel && item.code === order.paymentMethod) matchingChannel = item.code;
          if (!recommendedChannel && item.recommended) recommendedChannel = item.code;
        });
        const channel = matchingChannel || recommendedChannel || channels[0]?.code;
        if (!channel) {
          announceAccessibleMessage(t('pages.checkout.paymentUnavailable'), 'error');
          return;
        }
        payment = (await paymentApi.create(order.id, channel, canUseGuestActions ? trackedEmail : undefined, canUseGuestActions ? order.orderNo : undefined, { signal: abortController.signal })).data;
      }
      if (!isCurrentPaymentRequest()) return;
      if (String(payment.status).trim().toUpperCase() === 'PAID') {
        announceAccessibleMessage(t('pages.checkout.paidTitle'), 'success');
        await refreshTrackedOrder();
        return;
      }
      if (payment.status === 'RECONCILE_REQUIRED') {
        announceAccessibleMessage(t('pages.profile.paymentReturnReconcileRequired'), 'warning');
        return;
      }
      if (payment.status !== 'PENDING' || getPaymentRecoveryState(payment).isExpired
        || (payment.paymentUrl && (!checkoutPaymentActions(order.status, payment).canOpen || !navigateToCommercialPaymentUrl(payment.paymentUrl)))) {
        announceAccessibleMessage(t('pages.payment.failed'), 'error');
        return;
      }
      announceAccessibleMessage(t('pages.checkout.paymentReady'), 'success');
      if (!payment.paymentUrl) navigate(`/payment/${encodeURIComponent(String(order.orderNo || order.id))}`);
    } catch (error: unknown) {
      if (!isCurrentPaymentRequest()) return;
      announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.continuePayFailed'), language), 'error');
    } finally {
      payingRef.current = false;
      if (paymentAbortRef.current === abortController) paymentAbortRef.current = null;
      if (mountedRef.current && paymentRequestSeqRef.current === requestSeq) setPaying(false);
    }
  };

  const restoreTrackedItemsToCart = async (): Promise<{
    restored: number;
    failed: number;
    summary: OrderReorderResponse;
  }> => {
    const adjustedItems: OrderReorderAdjustedItem[] = [];
    const unavailableItems: OrderReorderUnavailableItem[] = [];
    const priceChanges: OrderReorderPriceChangeItem[] = [];
    const restoredCartItems: CartItem[] = [];

    if (hasStoredValue('token')) {
      const results = await allSettledWithConcurrency(items, item => cartApi.addItem(0, item.productId, item.quantity, item.selectedSpecs));
      let restored = 0;
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          restored += 1;
        } else {
          const item = items[index];
          if (item) {
            unavailableItems.push({
              productId: item.productId,
              productName: orderTrackingItemName(item),
              reason: 'CART_UNAVAILABLE',
            });
          }
        }
      });
      const failed = results.length - restored;
      if (restored > 0) {
        dispatchDomEvent('shop:cart-updated');
      }
      return {
        restored,
        failed,
        summary: normalizeReorderSummary({
          addedCount: restored,
          adjustedItems,
          unavailableItems,
          priceChanges,
          cartItems: restoredCartItems,
        }),
      };
    }
    const latestProducts = new Map<number, ProductPublic>();
    let liveCatalogLoaded = false;
    const uniqueProductIds = Array.from(new Set(
      items
        .map((item) => Number(item.productId))
        .filter((productId) => Number.isFinite(productId) && productId > 0),
    ));
    if (uniqueProductIds.length > 0 && typeof productApi?.getByIds === 'function') {
      try {
        const res = await productApi.getByIds(uniqueProductIds, { bypassCache: true });
        const fetched = Array.isArray(res?.data) ? res.data : [];
        for (const product of fetched) {
          const productId = Number(product?.id);
          if (Number.isFinite(productId) && productId > 0) {
            latestProducts.set(productId, product);
          }
        }
        liveCatalogLoaded = true;
      } catch (error) {
        reportNonBlockingError('OrderTracking.restoreTrackedItemsToCart product refresh failed', error);
      }
    }
    let restored = 0;
    let failed = 0;
    items.forEach((item) => {
      const productName = orderTrackingItemName(item);
      const requestedQty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const latestProduct = latestProducts.get(item.productId);
      if (liveCatalogLoaded) {
        const liveStatus = String(latestProduct?.status || '').trim().toUpperCase();
        const liveStock = latestProduct?.stock;
        if (!latestProduct) {
          failed += 1;
          unavailableItems.push({
            productId: item.productId,
            productName,
            reason: 'PRODUCT_NOT_FOUND',
          });
          return;
        }
        if (liveStatus && liveStatus !== 'ACTIVE') {
          failed += 1;
          unavailableItems.push({
            productId: item.productId,
            productName,
            reason: 'PRODUCT_UNAVAILABLE',
          });
          return;
        }
        if (liveStock !== undefined && liveStock <= 0) {
          failed += 1;
          unavailableItems.push({
            productId: item.productId,
            productName,
            reason: 'OUT_OF_STOCK',
          });
          return;
        }
      }
      const restoreLine = buildGuestRestoreCartLine(
        {
          id: item.id || item.productId,
          productId: item.productId,
          productName,
          imageUrl: item.imageUrl,
          price: item.price,
          quantity: item.quantity,
          selectedSpecs: item.selectedSpecs,
        },
        latestProduct,
        productName,
      );
      const added = addGuestCartItem(
        restoreLine.product,
        restoreLine.quantity,
        restoreLine.selectedSpecs,
        restoreLine.restorePrice,
      );
      if (added) {
        restored += 1;
        restoredCartItems.push(added);
        const liveStock = latestProduct?.stock;
        const availableStock = liveCatalogLoaded && liveStock !== undefined && Number.isFinite(Number(liveStock))
          ? Math.max(0, Math.floor(Number(liveStock)))
          : null;
        const cappedQty = availableStock !== null
          ? Math.min(requestedQty, availableStock, 99)
          : Math.min(requestedQty, 99);
        const effectiveAddedQty = Math.min(cappedQty, Math.max(1, Math.floor(Number(added.quantity) || cappedQty)));
        if (effectiveAddedQty < requestedQty) {
          adjustedItems.push({
            productId: item.productId,
            productName: restoreLine.product.name || productName,
            requestedQty,
            addedQty: effectiveAddedQty,
          });
        }
        const oldPrice = Number(item.price);
        const currentPrice = Number(restoreLine.restorePrice);
        if (
          liveCatalogLoaded
          && Number.isFinite(oldPrice)
          && Number.isFinite(currentPrice)
          && Math.abs(currentPrice - oldPrice) > 0.005
        ) {
          priceChanges.push({
            productId: item.productId,
            productName: restoreLine.product.name || productName,
            oldPrice,
            currentPrice,
          });
        }
      } else {
        failed += 1;
        unavailableItems.push({
          productId: item.productId,
          productName,
          reason: 'CART_UNAVAILABLE',
        });
      }
    });
    return {
      restored,
      failed,
      summary: normalizeReorderSummary({
        addedCount: restored,
        adjustedItems,
        unavailableItems,
        priceChanges,
        cartItems: restoredCartItems,
      }),
    };
  };

  const executeSignedInTrackedReorder = async (orderId: number) => {
    const response = await orderApi.reorder(orderId);
    if (!mountedRef.current) return;
    setReorderPreview(null);
    const summary = normalizeReorderSummary(response?.data);
    if (summary.addedCount > 0) {
      dispatchDomEvent('shop:cart-updated');
    }
    const hasDiffs = hasReorderSummaryDiffs(summary);
    if (summary.addedCount === 0) {
      setReorderSummary(summary);
      announceAccessibleMessage(t('pages.profile.reorderNothingAdded'), 'warning');
      return;
    }
    if (hasDiffs) {
      setReorderSummary(summary);
      announceAccessibleMessage(
        t('pages.profile.reorderAddedCount', { count: summary.addedCount }),
        'warning',
      );
      return;
    }
    setReorderSummary(null);
    announceAccessibleMessage(
      t('pages.profile.reordered', { count: summary.addedCount }),
      'success',
    );
    dispatchDomEvent('shop:open-cart');
  };

  const handleConfirmReorderPreview = async () => {
    if (!mountedRef.current || reorderingRef.current || !order?.id || typeof orderApi?.reorder !== 'function') return;
    reorderingRef.current = true;
    setReordering(true);
    try {
      await executeSignedInTrackedReorder(order.id);
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.reorderFailed'), language), 'error');
      }
    } finally {
      reorderingRef.current = false;
      if (mountedRef.current) setReordering(false);
    }
  };

  const handleReorderTrackedItems = async () => {
    if (!mountedRef.current || reorderingRef.current || items.length === 0) return;
    reorderingRef.current = true;
    setReordering(true);
    const applyReorderOutcome = (summary: OrderReorderResponse) => {
      const hasDiffs = hasReorderSummaryDiffs(summary);
      if (summary.addedCount === 0) {
        setReorderSummary(summary);
        announceAccessibleMessage(t('pages.profile.reorderNothingAdded'), 'warning');
        return;
      }
      if (hasDiffs) {
        setReorderSummary(summary);
        announceAccessibleMessage(
          t('pages.profile.reorderAddedCount', { count: summary.addedCount }),
          'warning',
        );
        return;
      }
      setReorderSummary(null);
      announceAccessibleMessage(
        t('pages.profile.reordered', { count: summary.addedCount }),
        'success',
      );
      dispatchDomEvent('shop:open-cart');
    };
    try {
      if (!canUseGuestActions && isSignedIn && order?.id && typeof orderApi?.reorder === 'function') {
        if (typeof orderApi?.previewReorder === 'function') {
          try {
            const previewRes = await orderApi.previewReorder(order.id);
            if (!mountedRef.current) return;
            const preview = previewRes?.data;
            if (preview && (!preview.canReorder || hasReorderSummaryDiffs(preview))) {
              setReorderSummary(null);
              setReorderPreview(preview);
              return;
            }
          } catch (previewError: unknown) {
            void previewError;
          }
        }
        await executeSignedInTrackedReorder(order.id);
        return;
      }
      const result = await restoreTrackedItemsToCart();
      if (!mountedRef.current) return;
      applyReorderOutcome(result.summary);
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.reorderFailed'), language), 'error');
      }
    } finally {
      reorderingRef.current = false;
      if (mountedRef.current) {
        setReordering(false);
      }
    }
  };

  const cancelPendingPayment = () => {
    if (!order || order.status !== 'PENDING_PAYMENT' || !canOperateTrackedOrder) return;
    setRollbackConfirmOpen(true);
  };

  const handleRollbackConfirm = async () => {
    if (!order || order.status !== 'PENDING_PAYMENT' || !canOperateTrackedOrder) return;
    if (rollbackInFlight.current || payingRef.current || reorderingRef.current) return;
    const requestSeq = trackRequestSeqRef.current;
    const isCurrent = () => mountedRef.current && requestSeq === trackRequestSeqRef.current;
    rollbackInFlight.current = true;
    setCanceling(true);
    try {
      await orderApi.cancelPending(order.id, canUseGuestActions ? trackedEmail : undefined, canUseGuestActions ? order.orderNo : undefined);
      clearCancelledCheckout(order.id);
      if (!isCurrent()) return;
      if (!canUseGuestActions && hasStoredValue('token')) {
        dispatchDomEvent('shop:coupons-updated');
        dispatchDomEvent('shop:loyalty-updated');
      }
      setOrder({ ...order, status: 'CANCELLED' });
      setRollbackConfirmOpen(false);
      const restoreResult = await restoreTrackedItemsToCart().catch((error: unknown) => {
        reportNonBlockingError('OrderTracking.restoreAfterCancel', error);
        return { failed: items.length };
      });
      if (!isCurrent()) return;
      if (restoreResult.failed > 0) {
        announceAccessibleMessage(t('pages.checkout.rollbackPaymentCartRestorePartial', { count: restoreResult.failed }), 'warning');
        return;
      }
      announceAccessibleMessage(t('pages.checkout.rollbackPaymentSuccess'), 'success');
      navigate('/cart');
    } catch (error: unknown) {
      if (isCurrent()) announceAccessibleMessage(getApiErrorMessage(error, t('pages.checkout.rollbackPaymentFailed'), language), 'error');
    } finally {
      rollbackInFlight.current = false;
      if (mountedRef.current) setCanceling(false);
    }
  };

  const confirmReceipt = async () => {
    if (!order || order.status !== 'SHIPPED' || !canOperateTrackedOrder) return;
    setConfirmingReceipt(true);
    try {
      await orderApi.confirm(order.id, canUseGuestActions ? trackedEmail : undefined, canUseGuestActions ? order.orderNo : undefined);
      if (!canUseGuestActions && hasStoredValue('token')) {
        dispatchDomEvent('shop:loyalty-updated');
      }
      await refreshTrackedOrder();
      setReceiptConfirmOpen(false);
      announceAccessibleMessage(t('pages.profile.receiptConfirmed'), 'success');
    } catch (error: unknown) {
      announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.confirmFailed'), language), 'error');
    } finally {
      setConfirmingReceipt(false);
    }
  };

  const confirmReceiptWithReview = () => {
    if (!order || order.status !== 'SHIPPED' || !canOperateTrackedOrder) return;
    setReceiptConfirmOpen(true);
  };

  const submitReturnRequest = async () => {
    if (!order?.returnable || !canOperateTrackedOrder || returning || uploadingReturnImage) return;
    const cleanedReason = normalizeReturnReason(returnReason);
    if (!isReturnReasonReady(cleanedReason)) {
      announceAccessibleMessage(t('pages.profile.returnReasonRequired'), 'warning');
      return;
    }
    const chosenItems = Object.entries(selectedReturnQuantities)
      .map(([idKey, qty]) => ({ orderItemId: Number(idKey), quantity: Math.floor(Number(qty) || 0) }))
      .filter((entry) => entry.orderItemId > 0 && entry.quantity > 0);
    setReturning(true);
    try {
      if ((returnImageUrls.length > 0 || chosenItems.length > 0) && typeof orderApi.requestReturn === 'function') {
        await orderApi.requestReturn(
          order.id,
          {
            reason: cleanedReason,
            ...(returnImageUrls.length > 0 ? { imageUrls: returnImageUrls } : {}),
            ...(chosenItems.length > 0 ? { items: chosenItems } : {}),
          },
          canUseGuestActions ? { email: trackedEmail, orderNo: order.orderNo } : undefined,
        );
      } else {
        await orderApi.returnOrder(order.id, cleanedReason, canUseGuestActions ? trackedEmail : undefined, canUseGuestActions ? order.orderNo : undefined);
      }
      await refreshTrackedOrder();
      if (!canUseGuestActions && hasStoredValue('token')) {
        dispatchDomEvent('shop:loyalty-updated');
      }
      setReturnRequestOpen(false);
      setReturnReason('');
      setReturnImageUrls([]);
      setSelectedReturnQuantities({});
      announceAccessibleMessage(t('pages.profile.returnRequested'), 'success');
    } catch (error: unknown) {
      announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.returnFailed'), language), 'error');
    } finally {
      setReturning(false);
    }
  };

  const handleUploadReturnImage = async (file: File) => {
    if (!order || uploadingReturnImage || returning) return ShopUpload.LIST_IGNORE;
    if (returnImageUrls.length >= 4) {
      announceAccessibleMessage(t('pages.review.imageLimit', { count: 4 }), 'warning');
      return ShopUpload.LIST_IGNORE;
    }
    if (file.size > 5 * 1024 * 1024) {
      announceAccessibleMessage(t('pages.review.imageTooLarge'), 'warning');
      return ShopUpload.LIST_IGNORE;
    }
    setUploadingReturnImage(true);
    try {
      const response = canUseGuestActions
        ? await orderApi.uploadGuestReturnImage(file, { email: trackedEmail, orderNo: order.orderNo })
        : await orderApi.uploadReturnImage(file);
      if (!mountedRef.current) return ShopUpload.LIST_IGNORE;
      const uploadedUrl = String(response.data?.imageUrl || '').trim();
      if (uploadedUrl) {
        setReturnImageUrls((prev) => [...prev, uploadedUrl].slice(0, 4));
      }
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.review.imageUploadFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setUploadingReturnImage(false);
    }
    return ShopUpload.LIST_IGNORE;
  };

  const handleRemoveReturnImage = (url: string) => {
    setReturnImageUrls((prev) => prev.filter((item) => item !== url));
  };

  const handleSetReturnRequestOpen: React.Dispatch<React.SetStateAction<boolean>> = useCallback((next) => {
    if (next === false) {
      setReturnImageUrls([]);
      setSelectedReturnQuantities({});
      setReturnPreview(null);
      setReturnPreviewLoading(false);
      setReturnPreviewUnavailable(false);
    }
    setReturnRequestOpen(next);
  }, []);

  const selectedReturnItems = useMemo(
    () => Object.entries(selectedReturnQuantities)
      .map(([idKey, qty]) => ({ orderItemId: Number(idKey), quantity: Math.floor(Number(qty) || 0) }))
      .filter((entry) => entry.orderItemId > 0 && entry.quantity > 0)
      .sort((a, b) => a.orderItemId - b.orderItemId),
    [selectedReturnQuantities],
  );

  useEffect(() => {
    returnPreviewAbortRef.current?.abort();
    const orderId = order?.id;
    const orderNo = order?.orderNo;
    if (!returnRequestOpen || !orderId || !canOperateTrackedOrder) {
      returnPreviewSeqRef.current += 1;
      setReturnPreview(null);
      setReturnPreviewLoading(false);
      setReturnPreviewUnavailable(false);
      return;
    }
    const canCallGuestPreview = canUseGuestActions && typeof orderApi?.previewGuestReturn === 'function';
    const canCallAuthPreview = !canUseGuestActions && typeof orderApi?.previewReturn === 'function';
    if (!canCallGuestPreview && !canCallAuthPreview) {
      setReturnPreview(null);
      setReturnPreviewLoading(false);
      setReturnPreviewUnavailable(false);
      return;
    }
    const requestSeq = returnPreviewSeqRef.current + 1;
    returnPreviewSeqRef.current = requestSeq;
    setReturnPreviewLoading(true);
    setReturnPreviewUnavailable(false);
    const timer = window.setTimeout(() => {
      const abortController = createApiAbortController();
      returnPreviewAbortRef.current = abortController;
      const itemsParam = selectedReturnItems.length > 0 ? selectedReturnItems : undefined;
      const previewRequest = canUseGuestActions
        ? orderApi.previewGuestReturn(
            orderId,
            {
              ...(itemsParam ? { items: itemsParam } : {}),
              guestEmail: trackedEmail || undefined,
              orderNo: orderNo || undefined,
              guestAccessToken: trackedGuestAccessToken || undefined,
            },
            { signal: abortController.signal },
          )
        : orderApi.previewReturn(orderId, itemsParam, { signal: abortController.signal });
      if (!previewRequest || typeof previewRequest.then !== 'function') {
        if (mountedRef.current && returnPreviewSeqRef.current === requestSeq) {
          setReturnPreviewLoading(false);
        }
        return;
      }
      void previewRequest
        .then((response) => {
          if (!mountedRef.current || abortController.signal.aborted || returnPreviewSeqRef.current !== requestSeq) {
            return;
          }
          if (response?.data) {
            setReturnPreview(response.data);
            setReturnPreviewUnavailable(false);
          } else {
            setReturnPreview(null);
            setReturnPreviewUnavailable(true);
          }
        })
        .catch(() => {
          if (!mountedRef.current || abortController.signal.aborted || returnPreviewSeqRef.current !== requestSeq) {
            return;
          }
          setReturnPreview(null);
          setReturnPreviewUnavailable(true);
        })
        .finally(() => {
          if (returnPreviewAbortRef.current === abortController) {
            returnPreviewAbortRef.current = null;
          }
          if (mountedRef.current && returnPreviewSeqRef.current === requestSeq) {
            setReturnPreviewLoading(false);
          }
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      returnPreviewSeqRef.current += 1;
      returnPreviewAbortRef.current?.abort();
    };
  }, [
    canOperateTrackedOrder,
    canUseGuestActions,
    order?.id,
    order?.orderNo,
    returnRequestOpen,
    selectedReturnItems,
    trackedEmail,
    trackedGuestAccessToken,
  ]);

  const openPreShipmentCancelModal = () => {
    if (!order || order.status !== 'PENDING_SHIPMENT' || !canOperateTrackedOrder) return;
    setCancelPreShipmentReason('');
    setCancelPreShipmentManualHint(false);
    setCancelPreShipmentOpen(true);
  };

  const handleConfirmPreShipmentCancel = async () => {
    if (!order || order.status !== 'PENDING_SHIPMENT' || !canOperateTrackedOrder || cancelingPreShipment) return;
    setCancelingPreShipment(true);
    setCancelPreShipmentManualHint(false);
    try {
      const reason = cancelPreShipmentReason.trim() || undefined;
      const response = canUseGuestActions
        ? await orderApi.cancelGuestOrder(order.id, { email: trackedEmail, orderNo: order.orderNo, reason })
        : await orderApi.cancelOrder(order.id, { reason });
      if (!mountedRef.current) return;
      const wasRefunded = Boolean(response.data?.refunded || response.data?.status === 'REFUNDED');
      if (!canUseGuestActions && hasStoredValue('token')) {
        dispatchDomEvent('shop:coupons-updated');
        dispatchDomEvent('shop:loyalty-updated');
      }
      announceAccessibleMessage(
        wasRefunded ? t('pages.orderTracking.cancelOrderRefunded') : t('pages.orderTracking.cancelOrderSuccess'),
        'success',
      );
      setCancelPreShipmentOpen(false);
      setCancelPreShipmentReason('');
      await refreshTrackedOrder();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      const status = Number((error as { response?: { status?: number } })?.response?.status);
      if (status === 409) {
        setCancelPreShipmentManualHint(true);
        announceAccessibleMessage(t('pages.orderTracking.cancelManualRefundHint'), 'warning');
      } else {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.cancelFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setCancelingPreShipment(false);
    }
  };

  const openEditShippingModal = () => {
    if (!order || (order.status !== 'PENDING_PAYMENT' && order.status !== 'PENDING_SHIPMENT') || !canOperateTrackedOrder) return;
    setEditShippingAddress(String(order.shippingAddress || ''));
    setEditRecipientName(String(order.recipientName || ''));
    setEditRecipientPhone(String(order.recipientPhone || ''));
    setEditCustomerNote(String(order.customerNote || ''));
    setEditShippingOpen(true);
  };

  const handleSaveShippingAddress = async () => {
    if (!order || !canOperateTrackedOrder || savingShippingAddress || !editShippingAddress.trim()) return;
    setSavingShippingAddress(true);
    try {
      const payload = {
        shippingAddress: editShippingAddress.trim(),
        recipientName: editRecipientName.trim() || undefined,
        recipientPhone: editRecipientPhone.trim() || undefined,
        customerNote: editCustomerNote.trim() || null,
      };
      const response = canUseGuestActions
        ? await orderApi.updateGuestShippingAddress(order.id, { ...payload, email: trackedEmail, orderNo: order.orderNo })
        : await orderApi.updateShippingAddress(order.id, payload);
      if (!mountedRef.current) return;
      if (response.data) {
        setOrder(response.data);
      }
      setEditShippingOpen(false);
      announceAccessibleMessage(t('pages.orderTracking.shippingAddressUpdated'), 'success');
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.addressSaveFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setSavingShippingAddress(false);
    }
  };

  const handleSyncOrderPayment = async () => {
    if (!order || !canOperateTrackedOrder || syncingPayment) return;
    setSyncingPayment(true);
    try {
      if (canUseGuestActions) {
        await paymentApi.syncGuestOrderPayment(order.id, { email: trackedEmail, orderNo: order.orderNo });
      } else {
        await paymentApi.syncByOrder(order.id);
      }
      if (!mountedRef.current) return;
      await refreshTrackedOrder();
      announceAccessibleMessage(t('pages.orderTracking.syncPaymentStatus'), 'success');
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.paymentInstructions.verifyFailed'), language), 'warning');
      }
    } finally {
      if (mountedRef.current) setSyncingPayment(false);
    }
  };

  useEffect(() => {
    setPendingPaymentMethod(String(order?.paymentMethod || '').trim().toUpperCase());
  }, [order?.id, order?.paymentMethod]);

  useEffect(() => {
    if (order?.status !== 'PENDING_PAYMENT' || !canOperateTrackedOrder || paymentChannels.length > 0 || typeof paymentApi?.getChannels !== 'function') {
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    Promise.resolve(paymentApi.getChannels({ signal: abortController.signal }))
      .then((res) => {
        if (!mountedRef.current || disposed || abortController.signal.aborted) return;
        setPaymentChannels(Array.isArray(res?.data) ? res.data : []);
      })
      .catch((error: unknown) => {
        if (!mountedRef.current || disposed || abortController.signal.aborted) return;
        reportNonBlockingError('OrderTracking.fetchPaymentChannels', error);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [canOperateTrackedOrder, order?.status, paymentChannels.length]);

  const paymentMethodOptions = useMemo(
    () => (
      typeof createPaymentMethodOptions === 'function'
        ? createPaymentMethodOptions(t, paymentChannels, { currency })
        : paymentChannels.map((channel) => ({
          value: channel.code,
          label: channel.displayName || channel.name || channel.code,
        }))
    ),
    [currency, paymentChannels, t],
  );

  const handleSwitchPaymentMethod = async () => {
    if (!order || order.status !== 'PENDING_PAYMENT' || !canOperateTrackedOrder || switchingPaymentMethod) return;
    const nextMethod = String(pendingPaymentMethod || '').trim().toUpperCase();
    if (!nextMethod || nextMethod === String(order.paymentMethod || '').trim().toUpperCase()) return;
    if (typeof orderApi?.updatePaymentMethod !== 'function') return;
    setSwitchingPaymentMethod(true);
    try {
      const guestCreds = canUseGuestActions
        ? {
          email: trackedEmail || undefined,
          orderNo: order.orderNo,
          guestAccessToken: trackedGuestAccessToken || undefined,
        }
        : undefined;
      const response = await orderApi.updatePaymentMethod(order.id, nextMethod, guestCreds);
      if (!mountedRef.current) return;
      if (response?.data) {
        setOrder(response.data);
        setPendingPaymentMethod(String(response.data.paymentMethod || nextMethod).trim().toUpperCase());
      } else {
        setOrder((current) => (current ? { ...current, paymentMethod: nextMethod } : current));
      }
      announceAccessibleMessage(t('pages.orderTracking.paymentMethodUpdated'), 'success');
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.orderTracking.paymentMethodUpdateFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setSwitchingPaymentMethod(false);
    }
  };

  const handleClaimGuestOrder = async () => {
    if (!order?.orderNo || claimingGuestOrder || typeof orderApi?.claimGuestOrder !== 'function') return;
    setClaimingGuestOrder(true);
    try {
      const response = await orderApi.claimGuestOrder({ orderNo: order.orderNo });
      if (!mountedRef.current) return;
      const claimedCount = Number(response?.data?.claimedCount ?? 0);
      if (claimedCount > 0) {
        setOrder((current) => (current ? { ...current, guestOrder: false } : current));
        announceAccessibleMessage(
          t('pages.profile.guestClaimSuccess', {
            count: claimedCount,
            points: Number(response?.data?.totalPointsAwarded ?? 0),
          }),
          'success',
        );
        dispatchDomEvent('shop:loyalty-updated', {
          pointsBalance: response?.data?.newPointsBalance,
        });
        void refreshTrackedOrder();
      } else {
        announceAccessibleMessage(t('pages.profile.guestClaimFailed'), 'warning');
      }
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.guestClaimFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setClaimingGuestOrder(false);
    }
  };

  useEffect(() => {
    const orderId = Number(order?.id || 0);
    if (!orderId || !canShowFullTrackingDetails || detailsRestricted || typeof orderApi?.getTimeline !== 'function') {
      timelineSeqRef.current += 1;
      timelineAbortRef.current?.abort();
      timelineAbortRef.current = null;
      setOrderEvents([]);
      return;
    }
    timelineAbortRef.current?.abort();
    const abortController = createApiAbortController();
    timelineAbortRef.current = abortController;
    const requestSeq = timelineSeqRef.current + 1;
    timelineSeqRef.current = requestSeq;
    const guestCreds = canUseGuestActions
      ? {
          email: trackedEmail || undefined,
          orderNo: order?.orderNo || undefined,
          guestAccessToken: trackedGuestAccessToken || undefined,
        }
      : undefined;
    Promise.resolve(orderApi.getTimeline(orderId, guestCreds, { signal: abortController.signal }))
      .then((res) => {
        if (!mountedRef.current || abortController.signal.aborted || timelineSeqRef.current !== requestSeq) return;
        setOrderEvents(Array.isArray(res?.data) ? res.data : []);
      })
      .catch((error) => {
        if (!mountedRef.current || abortController.signal.aborted || timelineSeqRef.current !== requestSeq) return;
        reportNonBlockingError('OrderTracking.fetchTimeline', error);
      })
      .finally(() => {
        if (timelineAbortRef.current === abortController) {
          timelineAbortRef.current = null;
        }
      });
    return () => {
      abortController.abort();
    };
  }, [
    canShowFullTrackingDetails,
    canUseGuestActions,
    detailsRestricted,
    order?.id,
    order?.orderNo,
    timelineRefreshKey,
    trackedEmail,
    trackedGuestAccessToken,
  ]);

  const cancelReturnRequest = async () => {
    if (!order || order.status !== 'RETURN_REQUESTED' || !canOperateTrackedOrder || cancelingReturnRef.current) return;
    if (typeof orderApi?.cancelReturn !== 'function') return;
    cancelingReturnRef.current = true;
    setCancelingReturn(true);
    try {
      const guestCreds = canUseGuestActions
        ? {
            email: trackedEmail || undefined,
            orderNo: order.orderNo || undefined,
            guestAccessToken: trackedGuestAccessToken || undefined,
          }
        : undefined;
      const response = await orderApi.cancelReturn(order.id, guestCreds);
      if (!mountedRef.current) return;
      if (response?.data) {
        setOrder(response.data);
      }
      await refreshTrackedOrder();
      if (!canUseGuestActions && hasStoredValue('token')) {
        dispatchDomEvent('shop:loyalty-updated');
      }
      setCancelReturnConfirmOpen(false);
      announceAccessibleMessage(t('pages.orderTracking.returnWithdrawn'), 'success');
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('pages.orderTracking.returnWithdrawFailed'), language), 'error');
      }
    } finally {
      cancelingReturnRef.current = false;
      if (mountedRef.current) setCancelingReturn(false);
    }
  };

  const handleSaveTaxInvoice = async (payload: OrderInvoicePayload) => {
    if (!order) return;
    const response = canUseGuestActions
      ? await orderApi.updateGuestInvoice(order.id, { ...payload, email: trackedEmail, orderNo: order.orderNo })
      : await orderApi.updateInvoice(order.id, payload);
    if (mountedRef.current && response.data) {
      setOrder(response.data);
    }
    return response.data;
  };

  const loadOrderReceipt = useMemo(() => {
    if (!order?.id || typeof orderApi?.getReceipt !== 'function') return undefined;
    const orderId = order.id;
    const guestCreds = canUseGuestActions && order.orderNo
      ? {
          email: trackedEmail || undefined,
          orderNo: order.orderNo,
          guestAccessToken: trackedGuestAccessToken || undefined,
        }
      : undefined;
    return async (signal: AbortSignal) => {
      const response = await orderApi.getReceipt(orderId, guestCreds, { signal });
      return response.data;
    };
  }, [canUseGuestActions, order?.id, order?.orderNo, trackedEmail, trackedGuestAccessToken]);

  const submitReturnTracking = async () => {
    if (!order || order.status !== 'RETURN_APPROVED' || !canOperateTrackedOrder) return;
    const cleanedTracking = normalizeReturnTrackingNumber(returnTrackingNumber);
    if (!isReturnTrackingReady(cleanedTracking)) {
      announceAccessibleMessage(t('pages.profile.returnTrackingInvalid'), 'error');
      return;
    }
    setReturnShipping(true);
    try {
      await orderApi.submitReturnShipment(order.id, cleanedTracking, canUseGuestActions ? trackedEmail : undefined, canUseGuestActions ? order.orderNo : undefined);
      if (!canUseGuestActions && hasStoredValue('token')) {
        dispatchDomEvent('shop:loyalty-updated');
      }
      await refreshTrackedOrder();
      setReturnShipmentOpen(false);
      setReturnTrackingNumber('');
      announceAccessibleMessage(t('pages.profile.returnShipmentSubmitted'), 'success');
    } catch (error: unknown) {
      announceAccessibleMessage(getApiErrorMessage(error, t('pages.profile.returnShipmentFailed'), language), 'error');
    } finally {
      setReturnShipping(false);
    }
  };

  return (
    <div className={`order-tracking-page order-tracking-page--${language}`}>
      {(() => {
        const panelProps: OrderTrackingPanelsProps = buildOrderTrackingPanelProps({
          t,
          language,
          navigate,
          form,
          formatMoney,
          formatOrderStatusLabel,
          getOrderStatusColor,
          orderTrackingItemName,
          loading,
          paying,
          canceling,
          confirmingReceipt,
          reordering,
          returning,
          cancelingReturn,
          cancelReturnConfirmOpen,
          setCancelReturnConfirmOpen,
          cancelReturnRequest,
          orderTimeline: orderEvents,
          returnShipping,
          order,
          items,
          lookupError,
          detailsRestricted,
          canShowFullTrackingDetails,
          canOperateTrackedOrder,
          canUseGuestActions,
          canUseSignedInActions,
          trackedEmail,
          guestAccessToken: trackedGuestAccessToken,
          trackingStep,
          nextAction,
          assurancePlan,
          paymentReturnStatus,
          paymentReturnEmailGateVisible,
          paymentReturnEmailInputRef,
          prefillNoticeVisible,
          setPrefillNoticeVisible,
          dateLocale,
          trackActionLabel,
          trackedOrderLabel,
          returnRequestOpen,
          setReturnRequestOpen: handleSetReturnRequestOpen,
          returnShipmentOpen,
          setReturnShipmentOpen,
          invoiceModalOpen,
          setInvoiceModalOpen,
          loadOrderReceipt,
          returnWindowDays: returnWindowDays ?? 0,
          returnReason,
          setReturnReason,
          returnTrackingNumber,
          setReturnTrackingNumber,
          returnReasonInputLabel,
          returnTrackingInputLabel,
          returnRequestActionLabel,
          returnShipmentActionLabel,
          rollbackConfirmOpen,
          setRollbackConfirmOpen,
          receiptConfirmOpen,
          setReceiptConfirmOpen,
          onFinish,
          continuePayment,
          cancelPendingPayment,
          handleRollbackConfirm,
          confirmReceipt,
          confirmReceiptWithReview,
          submitReturnRequest,
          submitReturnTracking,
          returnImageUrls,
          uploadingReturnImage,
          handleUploadReturnImage,
          handleRemoveReturnImage,
          selectedReturnQuantities,
          setSelectedReturnQuantities,
          returnPreview,
          returnPreviewLoading,
          returnPreviewUnavailable,
          cancelPreShipmentOpen,
          setCancelPreShipmentOpen,
          cancelPreShipmentReason,
          setCancelPreShipmentReason,
          cancelPreShipmentManualHint,
          cancelingPreShipment,
          openPreShipmentCancelModal,
          handleConfirmPreShipmentCancel,
          editShippingOpen,
          setEditShippingOpen,
          editShippingAddress,
          setEditShippingAddress,
          editRecipientName,
          setEditRecipientName,
          editRecipientPhone,
          setEditRecipientPhone,
          editCustomerNote,
          setEditCustomerNote,
          savingShippingAddress,
          openEditShippingModal,
          handleSaveShippingAddress,
          syncingPayment,
          handleSyncOrderPayment,
          paymentMethodOptions,
          pendingPaymentMethod,
          setPendingPaymentMethod,
          switchingPaymentMethod,
          handleSwitchPaymentMethod,
          handleSaveTaxInvoice,
          restoreTrackedItemsToCart,
          onReorderTrackedItems: handleReorderTrackedItems,
          signInForOrder,
          supportOpen,
        });
        const showGuestJoinCard = !isSignedIn
          && Boolean(order)
          && !detailsRestricted
          && isGuestTrackedOrder(order)
          && order?.status !== 'CANCELLED'
          && order?.status !== 'REFUNDED';
        const showSignedInGuestClaimCard = isSignedIn
          && Boolean(order)
          && !detailsRestricted
          && isGuestTrackedOrder(order)
          && Boolean(order?.orderNo)
          && order?.status !== 'CANCELLED'
          && order?.status !== 'REFUNDED';
        return (
          <>
            <OrderTrackingMainPanels {...panelProps} />
            {showGuestJoinCard && order ? (
              <section
                className="order-tracking-page__guestJoinCard"
                data-order-tracking-guest-join="true"
                aria-label={t('pages.orderTracking.guestJoinTitle')}
              >
                <div className="order-tracking-page__guestJoinCopy">
                  <span className="order-tracking-page__guestJoinIcon" aria-hidden="true">
                    <ShopIcon path={SI.gift} />
                  </span>
                  <div className="order-tracking-page__guestJoinText">
                    <h2 className="order-tracking-page__guestJoinTitle">{t('pages.orderTracking.guestJoinTitle')}</h2>
                    <p className="order-tracking-page__guestJoinSubtitle">{t('pages.orderTracking.guestJoinSubtitle')}</p>
                  </div>
                </div>
                <ShopButton
                  type="primary"
                  className="order-tracking-page__guestJoinBtn"
                  onClick={() => navigate(buildGuestOrderRegisterUrl(order.orderNo, trackedEmail))}
                >
                  {t('pages.orderTracking.guestJoinCta')}
                </ShopButton>
              </section>
            ) : null}
            {showSignedInGuestClaimCard && order ? (
              <section
                className="order-tracking-page__guestJoinCard"
                data-order-tracking-guest-claim="true"
                aria-label={t('pages.orderTracking.guestJoinTitle')}
              >
                <div className="order-tracking-page__guestJoinCopy">
                  <span className="order-tracking-page__guestJoinIcon" aria-hidden="true">
                    <ShopIcon path={SI.gift} />
                  </span>
                  <div className="order-tracking-page__guestJoinText">
                    <h2 className="order-tracking-page__guestJoinTitle">{t('pages.orderTracking.guestJoinTitle')}</h2>
                    <p className="order-tracking-page__guestJoinSubtitle">{t('pages.orderTracking.guestJoinSubtitle')}</p>
                  </div>
                </div>
                <ShopButton
                  type="primary"
                  className="order-tracking-page__guestJoinBtn"
                  loading={claimingGuestOrder}
                  disabled={claimingGuestOrder}
                  data-order-tracking-claim-guest-btn="true"
                  onClick={() => { void handleClaimGuestOrder(); }}
                >
                  {t('pages.profile.guestClaimSingleAction')}
                </ShopButton>
              </section>
            ) : null}
            <OrderTrackingDialogs
              {...panelProps}
              reorderSummary={reorderSummary}
              reorderPreview={reorderPreview}
              onConfirmReorderPreview={handleConfirmReorderPreview}
              onCloseReorderSummary={() => {
                setReorderPreview(null);
                setReorderSummary(null);
              }}
            />
          </>
        );
      })()}
    </div>
  );
};

export default OrderTracking;
