import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { createApiAbortController, orderApi, paymentApi } from '../api';
import type { Language } from '../i18n';
import type { OrderCustomer, PaymentChannel, PaymentCustomer } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { getPaymentRecoveryState } from '../utils/paymentRecovery';
import { checkoutPaymentActions } from '../utils/checkoutHelpers';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  getPreferredPaymentChannel,
  normalizeStatusCode,
} from '../utils/profileHelpers';

type ProfileLocalization = {
  language: Language;
  t: (key: string, params?: Record<string, string | number>) => string;
};

type UseProfilePaymentActionsParams = {
  continuingPaymentRef: MutableRefObject<number | null>;
  fetchOrders: () => void | Promise<void>;
  language: Language;
  mountedRef: MutableRefObject<boolean>;
  paymentChannels: PaymentChannel[];
  profileLocalizationRef: MutableRefObject<ProfileLocalization>;
  selectedOrder: OrderCustomer | null;
  selectedPayment: PaymentCustomer | null;
  selectedPaymentMethod: string;
  setOrderPayments: Dispatch<SetStateAction<PaymentCustomer[]>>;
  setOrders?: Dispatch<SetStateAction<OrderCustomer[]>>;
  setPayingOrderId: Dispatch<SetStateAction<number | null>>;
  setPaymentChannels: Dispatch<SetStateAction<PaymentChannel[]>>;
  setPaymentChannelsError: Dispatch<SetStateAction<string>>;
  setPaymentChannelsLoaded: Dispatch<SetStateAction<boolean>>;
  setPaymentChannelsLoading: Dispatch<SetStateAction<boolean>>;
  setPaymentModalVisible: Dispatch<SetStateAction<boolean>>;
  setRefreshingPayment: Dispatch<SetStateAction<boolean>>;
  setSwitchingPaymentMethod?: Dispatch<SetStateAction<boolean>>;
  setSelectedOrder: Dispatch<SetStateAction<OrderCustomer | null>>;
  setSelectedPayment: Dispatch<SetStateAction<PaymentCustomer | null>>;
  setSelectedPaymentMethod: Dispatch<SetStateAction<string>>;
  t: ProfileLocalization['t'];
};

/**
 * Commercial profile payment actions:
 * continue-pay, channel load, refresh charge, and payment modal state refresh.
 */
export const useProfilePaymentActions = ({
  continuingPaymentRef,
  fetchOrders,
  language,
  mountedRef,
  paymentChannels,
  profileLocalizationRef,
  selectedOrder,
  selectedPayment,
  selectedPaymentMethod,
  setOrderPayments,
  setOrders,
  setPayingOrderId,
  setPaymentChannels,
  setPaymentChannelsError,
  setPaymentChannelsLoaded,
  setPaymentChannelsLoading,
  setPaymentModalVisible,
  setRefreshingPayment,
  setSwitchingPaymentMethod,
  setSelectedOrder,
  setSelectedPayment,
  setSelectedPaymentMethod,
  t,
}: UseProfilePaymentActionsParams) => {
  const refreshStateAbortRef = useRef<AbortController | null>(null);
  const channelsAbortRef = useRef<AbortController | null>(null);
  const continuePaymentAbortRef = useRef<AbortController | null>(null);
  const refreshPaymentAbortRef = useRef<AbortController | null>(null);
  const refreshingPaymentRef = useRef(false);

  useEffect(() => () => {
    refreshStateAbortRef.current?.abort();
    channelsAbortRef.current?.abort();
    continuePaymentAbortRef.current?.abort();
    refreshPaymentAbortRef.current?.abort();
  }, []);

  const refreshPaymentState = useCallback(async (orderId: number, isActive: () => boolean = () => true) => {
    refreshStateAbortRef.current?.abort();
    const abortController = createApiAbortController();
    refreshStateAbortRef.current = abortController;
    const requestIsActive = () => !abortController.signal.aborted && mountedRef.current && isActive();
    try {
      const [orderResult, paymentResult] = await Promise.allSettled([
        orderApi.getById(orderId, undefined, undefined, { signal: abortController.signal }),
        paymentApi.getByOrder(orderId, undefined, undefined, { signal: abortController.signal }),
      ]);
      if (!requestIsActive()) return;
      if (orderResult.status === 'rejected') throw orderResult.reason;
      const paymentList = paymentResult.status === 'fulfilled' ? (paymentResult.value.data || []) : [];
      if (paymentResult.status === 'rejected') {
        reportNonBlockingError('Profile.refreshPaymentStatePayments', paymentResult.reason);
      }
      const latestPayment = paymentList[0] || null;
      setSelectedOrder(orderResult.value.data);
      setOrderPayments(paymentList);
      if (latestPayment) {
        setSelectedPayment(latestPayment);
        setSelectedPaymentMethod(getPreferredPaymentChannel(paymentChannels, latestPayment.channel));
      } else {
        setSelectedPayment(null);
        setSelectedPaymentMethod('');
      }
    } catch (error) {
      if (!abortController.signal.aborted) throw error;
    } finally {
      if (refreshStateAbortRef.current === abortController) refreshStateAbortRef.current = null;
    }
  }, [mountedRef, paymentChannels, setOrderPayments, setSelectedOrder, setSelectedPayment, setSelectedPaymentMethod]);

  const handleContinuePayment = useCallback(async (order: OrderCustomer) => {
    if (order.status !== 'PENDING_PAYMENT') return;
    if (continuingPaymentRef.current !== null) return;
    continuePaymentAbortRef.current?.abort();
    const abortController = createApiAbortController();
    continuePaymentAbortRef.current = abortController;
    continuingPaymentRef.current = order.id;
    if (mountedRef.current) setPayingOrderId(order.id);
    try {
      const paymentListRes = await paymentApi.getByOrder(order.id, undefined, undefined, { signal: abortController.signal });
      if (abortController.signal.aborted || !mountedRef.current) return;
      const paymentList = paymentListRes.data;
      const preferredMethod = getPreferredPaymentChannel(paymentChannels, order.paymentMethod || paymentList[0]?.channel);
      const paidPayment = paymentList.find((item) => normalizeStatusCode(item.status) === 'PAID');
      const reconcilePayment = paymentList.find((item) => normalizeStatusCode(item.status) === 'RECONCILE_REQUIRED');
      const pendingPayment = paymentList.find((item) => normalizeStatusCode(item.status) === 'PENDING' && !getPaymentRecoveryState(item).isExpired);
      // Reconcile payments must surface for review — never open/create a competing gateway charge.
      const refundPayment = paymentList.find((item) => ['REFUNDING', 'REFUNDED'].includes(normalizeStatusCode(item.status)));
      const reusablePayment = refundPayment || paidPayment || reconcilePayment || pendingPayment;
      if (!reusablePayment && !preferredMethod) {
        throw new Error(profileLocalizationRef.current.t('pages.checkout.paymentUnavailable'));
      }
      const latestPayment = reusablePayment || (await paymentApi.create(order.id, preferredMethod, undefined, undefined, { signal: abortController.signal })).data;
      if (abortController.signal.aborted || !mountedRef.current) return;
      setSelectedOrder(order);
      setOrderPayments(paymentList.some((item) => item.id === latestPayment.id) ? paymentList : [latestPayment, ...paymentList]);
      setSelectedPayment(latestPayment);
      setSelectedPaymentMethod(latestPayment.channel || preferredMethod);
      setPaymentModalVisible(true);
    } catch (err: unknown) {
      if (abortController.signal.aborted || !mountedRef.current) return;
      const { t: latestT, language: latestLanguage } = profileLocalizationRef.current;
      announceAccessibleMessage(getApiErrorMessage(err, latestT('pages.profile.continuePayFailed'), latestLanguage, { includeClientMessage: true }), 'error');
      void fetchOrders();
    } finally {
      if (continuingPaymentRef.current === order.id) {
        continuingPaymentRef.current = null;
      }
      if (mountedRef.current) setPayingOrderId(null);
      if (continuePaymentAbortRef.current === abortController) continuePaymentAbortRef.current = null;
    }
  }, [
    continuingPaymentRef,
    fetchOrders,
    paymentChannels,
    profileLocalizationRef,
    setOrderPayments,
    setPayingOrderId,
    setPaymentModalVisible,
    setSelectedOrder,
    setSelectedPayment,
    setSelectedPaymentMethod,
  ]);

  const handleRefreshPayment = useCallback(async () => {
    if (refreshingPaymentRef.current) return;
    if (!selectedOrder) return;
    if (normalizeStatusCode(selectedPayment?.status) === 'RECONCILE_REQUIRED') {
      announceAccessibleMessage(t('pages.profile.paymentReturnReconcileRequired'), 'warning');
      return;
    }
    if (!checkoutPaymentActions(selectedOrder.status, selectedPayment).canRetry) return;
    const method = getPreferredPaymentChannel(paymentChannels, selectedPaymentMethod || selectedPayment?.channel || selectedOrder.paymentMethod);
    if (!method) {
      announceAccessibleMessage(t('pages.checkout.paymentUnavailable'), 'error');
      return;
    }
    refreshingPaymentRef.current = true;
    refreshPaymentAbortRef.current?.abort();
    const abortController = createApiAbortController();
    refreshPaymentAbortRef.current = abortController;
    setRefreshingPayment(true);
    try {
      const paymentRes = await paymentApi.create(selectedOrder.id, method, undefined, undefined, { signal: abortController.signal });
      if (abortController.signal.aborted || !mountedRef.current) return;
      setSelectedPayment(paymentRes.data);
      setSelectedPaymentMethod(paymentRes.data.channel);
      setOrderPayments((items) => [paymentRes.data, ...items.filter((item) => item.id !== paymentRes.data.id)]);
      announceAccessibleMessage(t('pages.profile.paymentRefreshed'), 'success');
      await fetchOrders();
    } catch (err: unknown) {
      if (abortController.signal.aborted || !mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.continuePayFailed'), language, { includeClientMessage: true }), 'error');
      await fetchOrders();
    } finally {
      refreshingPaymentRef.current = false;
      if (refreshPaymentAbortRef.current === abortController) refreshPaymentAbortRef.current = null;
      if (mountedRef.current) setRefreshingPayment(false);
    }
  }, [
    fetchOrders,
    language,
    paymentChannels,
    selectedOrder,
    selectedPayment,
    selectedPaymentMethod,
    setOrderPayments,
    setRefreshingPayment,
    setSelectedPayment,
    setSelectedPaymentMethod,
    t,
  ]);

  const loadPaymentChannels = useCallback(async (isActive: () => boolean = () => mountedRef.current) => {
    const abortController = createApiAbortController();
    const previousRequest = channelsAbortRef.current;
    previousRequest?.abort();
    channelsAbortRef.current = abortController;
    const requestIsActive = () => !abortController.signal.aborted && isActive();
    setPaymentChannelsLoading(true);
    setPaymentChannelsError('');
    try {
      const res = await paymentApi.getChannels({ signal: abortController.signal });
      if (!requestIsActive()) return;
      setPaymentChannels(res.data || []);
      setPaymentChannelsLoaded(true);
    } catch (error: unknown) {
      if (!requestIsActive()) return;
      setPaymentChannels([]);
      setPaymentChannelsLoaded(true);
      const { t: latestT, language: latestLanguage } = profileLocalizationRef.current;
      setPaymentChannelsError(getApiErrorMessage(error, latestT('pages.checkout.paymentUnavailableDescription'), latestLanguage));
    } finally {
      if (channelsAbortRef.current === abortController) channelsAbortRef.current = null;
      if (requestIsActive()) {
        setPaymentChannelsLoading(false);
      }
    }
  }, [
    mountedRef,
    profileLocalizationRef,
    setPaymentChannels,
    setPaymentChannelsError,
    setPaymentChannelsLoaded,
    setPaymentChannelsLoading,
  ]);

  const handleSwitchPaymentMethod = useCallback(async () => {
    if (!selectedOrder || selectedOrder.status !== 'PENDING_PAYMENT') return;
    if (!checkoutPaymentActions(selectedOrder.status, selectedPayment).canRetry) return;
    const method = getPreferredPaymentChannel(paymentChannels, selectedPaymentMethod || selectedOrder.paymentMethod);
    if (!method || method === selectedOrder.paymentMethod || typeof orderApi?.updatePaymentMethod !== 'function') return;
    setSwitchingPaymentMethod?.(true);
    try {
      const response = await orderApi.updatePaymentMethod(selectedOrder.id, method);
      if (!mountedRef.current) return;
      const updatedOrder = response?.data;
      if (updatedOrder) {
        setSelectedOrder(updatedOrder);
        setSelectedPaymentMethod(updatedOrder.paymentMethod || method);
        setOrders?.((prev) => prev.map((item) => (item.id === updatedOrder.id ? { ...item, ...updatedOrder } : item)));
      } else {
        setSelectedPaymentMethod(method);
      }
      announceAccessibleMessage(t('pages.orderTracking.paymentMethodUpdated'), 'success');
      void fetchOrders();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(error, t('pages.orderTracking.paymentMethodUpdateFailed'), language), 'error');
    } finally {
      if (mountedRef.current) {
        setSwitchingPaymentMethod?.(false);
      }
    }
  }, [
    fetchOrders,
    language,
    mountedRef,
    paymentChannels,
    selectedOrder,
    selectedPayment,
    selectedPaymentMethod,
    setOrders,
    setSelectedOrder,
    setSelectedPaymentMethod,
    setSwitchingPaymentMethod,
    t,
  ]);

  return {
    handleContinuePayment,
    handleRefreshPayment,
    handleSwitchPaymentMethod,
    loadPaymentChannels,
    refreshPaymentState,
  };
};
