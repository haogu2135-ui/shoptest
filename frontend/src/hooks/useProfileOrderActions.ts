import { useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useNavigate } from 'react-router-dom';
import { orderApi } from '../api';
import type { Language } from '../i18n';
import type { OrderCustomer, OrderItemCustomer, OrderReorderPreviewResponse, OrderReorderResponse } from '../types';
import { hasReorderSummaryDiffs, normalizeReorderSummary } from '../components/ReorderSummaryModal';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { dispatchDomEvent } from '../utils/domEvents';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  isReturnReasonReady,
  isReturnTrackingReady,
  normalizeReturnReason,
  normalizeReturnTrackingNumber,
} from '../utils/returnFlow';
import { getLocalStorageItem } from '../utils/safeStorage';
import { clearCancelledCheckout } from '../utils/checkoutHelpers';

const LOYALTY_UPDATED_EVENT = 'shop:loyalty-updated';

const normalizeReorderResponse = (data?: Partial<OrderReorderResponse> | null): OrderReorderResponse => (
  normalizeReorderSummary(data)
);

type NavigateFn = ReturnType<typeof useNavigate>;

type UseProfileOrderActionsParams = {
  fetchOrders: () => void | Promise<void>;
  language: Language;
  mountedRef: MutableRefObject<boolean>;
  navigate: NavigateFn;
  orderDetailRequestSeqRef: MutableRefObject<number>;
  orderItems: OrderItemCustomer[];
  returnReason: string;
  returnRequestOrder: OrderCustomer | null;
  returnShipmentOrder: OrderCustomer | null;
  returnTrackingNumber: string;
  selectedOrder?: OrderCustomer | null;
  setConfirmingReceipt: Dispatch<SetStateAction<boolean>>;
  setOrderDetailVisible: Dispatch<SetStateAction<boolean>>;
  setOrderItems: Dispatch<SetStateAction<OrderItemCustomer[]>>;
  setReceiptConfirmOrder: Dispatch<SetStateAction<OrderCustomer | null>>;
  setReorderPreview?: Dispatch<SetStateAction<OrderReorderPreviewResponse | null>>;
  setReorderSummary?: Dispatch<SetStateAction<OrderReorderResponse | null>>;
  setReordering: Dispatch<SetStateAction<boolean>>;
  setReorderingOrderId?: Dispatch<SetStateAction<number | null>>;
  setRequestingReturn: Dispatch<SetStateAction<boolean>>;
  setReturnReason: Dispatch<SetStateAction<string>>;
  setReturnRequestOrder: Dispatch<SetStateAction<OrderCustomer | null>>;
  setReturnShipmentOrder: Dispatch<SetStateAction<OrderCustomer | null>>;
  setReturnTrackingNumber: Dispatch<SetStateAction<string>>;
  setSelectedOrder: Dispatch<SetStateAction<OrderCustomer | null>>;
  setSelectedTrackingCarrierCode: Dispatch<SetStateAction<string | undefined>>;
  setSelectedTrackingNumber: Dispatch<SetStateAction<string>>;
  setSelectedTrackingOrderId: Dispatch<SetStateAction<number | undefined>>;
  setSubmittingReturnShipment: Dispatch<SetStateAction<boolean>>;
  setTrackingVisible: Dispatch<SetStateAction<boolean>>;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Commercial profile order lifecycle:
 * detail, reorder, cancel, confirm receipt, return, and tracking.
 */
export const useProfileOrderActions = ({
  fetchOrders,
  language,
  mountedRef,
  navigate,
  orderDetailRequestSeqRef,
  orderItems,
  returnReason,
  returnRequestOrder,
  returnShipmentOrder,
  returnTrackingNumber,
  selectedOrder = null,
  setConfirmingReceipt,
  setOrderDetailVisible,
  setOrderItems,
  setReceiptConfirmOrder,
  setReorderPreview,
  setReorderSummary,
  setReordering,
  setReorderingOrderId,
  setRequestingReturn,
  setReturnReason,
  setReturnRequestOrder,
  setReturnShipmentOrder,
  setReturnTrackingNumber,
  setSelectedOrder,
  setSelectedTrackingCarrierCode,
  setSelectedTrackingNumber,
  setSelectedTrackingOrderId,
  setSubmittingReturnShipment,
  setTrackingVisible,
  t,
}: UseProfileOrderActionsParams) => {
  const reorderingRef = useRef(false);
  const cancelingOrderIdsRef = useRef(new Set<number>());
  const confirmingReceiptRef = useRef(false);
  const requestingReturnRef = useRef(false);
  const submittingReturnShipmentRef = useRef(false);

  const handleViewOrder = async (order: OrderCustomer) => {
    const requestSeq = orderDetailRequestSeqRef.current + 1;
    orderDetailRequestSeqRef.current = requestSeq;
    setSelectedOrder(order);
    setOrderDetailVisible(true);
    setOrderItems([]);
    try {
      const res = await orderApi.getItems(order.id);
      if (!mountedRef.current || orderDetailRequestSeqRef.current !== requestSeq) return;
      setOrderItems(res.data);
    } catch (error) {
      if (!mountedRef.current || orderDetailRequestSeqRef.current !== requestSeq) return;
      reportNonBlockingError('Profile.loadOrderItems', error);
      setOrderItems([]);
    }
  };

  const openProductDetail = (productId: number) => {
    setOrderDetailVisible(false);
    navigate(`/products/${productId}`);
  };

  const executeReorderOrderById = async (orderId: number, trackOrderId: boolean) => {
    if (!mountedRef.current || reorderingRef.current || !getLocalStorageItem('token') || !orderId) return;
    reorderingRef.current = true;
    setReordering(true);
    if (trackOrderId) {
      setReorderingOrderId?.(orderId);
    }
    try {
      const response = await orderApi.reorder(orderId);
      if (!mountedRef.current) return;
      setReorderPreview?.(null);
      const summary = normalizeReorderResponse(response?.data);
      if (summary.addedCount > 0) {
        dispatchDomEvent('shop:cart-updated');
      }
      const hasDiffs = hasReorderSummaryDiffs(summary);
      if (summary.addedCount === 0) {
        setReorderSummary?.(summary);
        announceAccessibleMessage(t('pages.profile.reorderNothingAdded'), 'warning');
        return;
      }
      if (hasDiffs) {
        setReorderSummary?.(summary);
        announceAccessibleMessage(
          t('pages.profile.reorderAddedCount', { count: summary.addedCount }),
          'warning',
        );
        return;
      }
      setReorderSummary?.(null);
      announceAccessibleMessage(
        t('pages.profile.reorderAddedCount', { count: summary.addedCount }),
        'success',
      );
      dispatchDomEvent('shop:open-cart');
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      reportNonBlockingError('Profile.reorderOrder', err);
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.reorderFailed'), language), 'error');
    } finally {
      reorderingRef.current = false;
      if (mountedRef.current) {
        setReordering(false);
        if (trackOrderId) {
          setReorderingOrderId?.(null);
        }
      }
    }
  };

  const reorderOrderById = async (orderId: number, trackOrderId: boolean) => {
    if (!mountedRef.current || reorderingRef.current || !getLocalStorageItem('token') || !orderId) return;
    if (typeof orderApi?.previewReorder === 'function' && setReorderPreview) {
      reorderingRef.current = true;
      setReordering(true);
      if (trackOrderId) setReorderingOrderId?.(orderId);
      let shouldExecuteReorder = true;
      try {
        const previewRes = await orderApi.previewReorder(orderId);
        if (!mountedRef.current) return;
        const preview = previewRes?.data;
        if (preview && (!preview.canReorder || hasReorderSummaryDiffs(preview))) {
          setReorderSummary?.(null);
          setReorderPreview(preview);
          shouldExecuteReorder = false;
          return;
        }
      } catch (previewError: unknown) {
        void previewError;
        // Fallback to direct reorder when preview is unavailable.
      } finally {
        reorderingRef.current = false;
        if (mountedRef.current) {
          setReordering(false);
          if (trackOrderId) setReorderingOrderId?.(null);
        }
      }
      if (!shouldExecuteReorder) return;
    }
    await executeReorderOrderById(orderId, trackOrderId);
  };

  const handleConfirmReorderPreview = async (orderId?: number | null) => {
    if (!orderId) return;
    await executeReorderOrderById(orderId, true);
  };

  const handleReorder = async () => {
    if (!selectedOrder?.id || orderItems.length === 0) return;
    await reorderOrderById(selectedOrder.id, false);
  };

  const handleBuyAgainOrder = async (order: OrderCustomer, _cachedItems?: OrderItemCustomer[]) => {
    await reorderOrderById(order.id, true);
  };

  const handleCancelOrder = async (orderId: number) => {
    if (!mountedRef.current || cancelingOrderIdsRef.current.has(orderId)) return;
    cancelingOrderIdsRef.current.add(orderId);
    try {
      await orderApi.cancelPending(orderId);
      clearCancelledCheckout(orderId);
      dispatchDomEvent('shop:coupons-updated');
      dispatchDomEvent(LOYALTY_UPDATED_EVENT);
      if (!mountedRef.current) return;
      announceAccessibleMessage(t('pages.profile.orderCancelled'), 'success');
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.cancelFailed'), language), 'error');
    } finally {
      cancelingOrderIdsRef.current.delete(orderId);
      if (mountedRef.current) void fetchOrders();
    }
  };

  const handleConfirmReceipt = async (orderId: number) => {
    if (!mountedRef.current || confirmingReceiptRef.current) return;
    confirmingReceiptRef.current = true;
    setConfirmingReceipt(true);
    try {
      await orderApi.confirm(orderId);
      dispatchDomEvent(LOYALTY_UPDATED_EVENT);
      if (!mountedRef.current) return;
      setReceiptConfirmOrder(null);
      announceAccessibleMessage(t('pages.profile.receiptConfirmed'), 'success');
      void fetchOrders();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.confirmFailed'), language), 'error');
    } finally {
      confirmingReceiptRef.current = false;
      if (mountedRef.current) setConfirmingReceipt(false);
    }
  };

  const confirmReceiptOrder = (order: OrderCustomer) => {
    setReceiptConfirmOrder(order);
  };

  const openReturnModal = (order: OrderCustomer) => {
    setReturnRequestOrder(order);
    setReturnReason(order.returnReason || '');
  };

  const handleReturnOrder = async () => {
    if (!mountedRef.current || requestingReturnRef.current || !returnRequestOrder) return;
    const cleanedReason = normalizeReturnReason(returnReason);
    if (!isReturnReasonReady(cleanedReason)) {
      announceAccessibleMessage(t('pages.profile.returnReasonRequired'), 'warning');
      return;
    }
    requestingReturnRef.current = true;
    try {
      setRequestingReturn(true);
      await orderApi.returnOrder(returnRequestOrder.id, cleanedReason);
      dispatchDomEvent(LOYALTY_UPDATED_EVENT);
      if (!mountedRef.current) return;
      announceAccessibleMessage(t('pages.profile.returnRequested'), 'success');
      setReturnRequestOrder(null);
      setReturnReason('');
      void fetchOrders();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.returnFailed'), language), 'error');
    } finally {
      requestingReturnRef.current = false;
      if (mountedRef.current) setRequestingReturn(false);
    }
  };

  const handleSubmitReturnShipment = async () => {
    if (!mountedRef.current || submittingReturnShipmentRef.current || !returnShipmentOrder) return;
    const cleanedTracking = normalizeReturnTrackingNumber(returnTrackingNumber);
    if (!isReturnTrackingReady(cleanedTracking)) {
      announceAccessibleMessage(t('pages.profile.returnTrackingInvalid'), 'error');
      return;
    }
    submittingReturnShipmentRef.current = true;
    try {
      setSubmittingReturnShipment(true);
      await orderApi.submitReturnShipment(returnShipmentOrder.id, cleanedTracking);
      dispatchDomEvent(LOYALTY_UPDATED_EVENT);
      if (!mountedRef.current) return;
      announceAccessibleMessage(t('pages.profile.returnShipmentSubmitted'), 'success');
      setReturnShipmentOrder(null);
      setReturnTrackingNumber('');
      void fetchOrders();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.returnShipmentFailed'), language), 'error');
    } finally {
      submittingReturnShipmentRef.current = false;
      if (mountedRef.current) setSubmittingReturnShipment(false);
    }
  };

  const handleTrackShipment = (trackingNumber?: string, carrierCode?: string, orderId?: number) => {
    if (!trackingNumber) {
      announceAccessibleMessage(t('pages.adminOrders.noTrackingNumber'), 'warning');
      return;
    }
    setSelectedTrackingNumber(trackingNumber);
    setSelectedTrackingCarrierCode(carrierCode);
    setSelectedTrackingOrderId(orderId);
    setTrackingVisible(true);
  };

  return {
    confirmReceiptOrder,
    handleBuyAgainOrder,
    handleCancelOrder,
    handleConfirmReceipt,
    handleConfirmReorderPreview,
    handleReorder,
    handleReturnOrder,
    handleSubmitReturnShipment,
    handleTrackShipment,
    handleViewOrder,
    openProductDetail,
    openReturnModal,
  };
};
