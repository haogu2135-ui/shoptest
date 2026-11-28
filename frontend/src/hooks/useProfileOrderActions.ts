import { useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useNavigate } from 'react-router-dom';
import { cartApi, orderApi, productApi } from '../api';
import type { Language } from '../i18n';
import type { OrderCustomer, OrderItemCustomer, ProductPublic } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { dispatchDomEvent } from '../utils/domEvents';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { getProductVariants } from '../utils/productOptions';
import {
  isReturnReasonReady,
  isReturnTrackingReady,
  normalizeReturnReason,
  normalizeReturnTrackingNumber,
} from '../utils/returnFlow';
import { getLocalStorageItem } from '../utils/safeStorage';
import { parseSelectedSpecs } from '../utils/selectedSpecs';

const resolveLiveReorderQuantity = (
  item: Pick<OrderItemCustomer, 'quantity' | 'selectedSpecs'>,
  product: ProductPublic | undefined,
): number => {
  const requested = Math.max(1, Math.floor(Number(item.quantity) || 1));
  if (!product) return 0;
  const status = String(product.status || 'ACTIVE').trim().toUpperCase();
  if (status !== 'ACTIVE') return 0;

  let availableStock: number | undefined;
  if (product.stock !== undefined && product.stock !== null && Number.isFinite(Number(product.stock))) {
    availableStock = Math.max(0, Math.floor(Number(product.stock)));
  }

  const parsedSpecs = parseSelectedSpecs(item.selectedSpecs);
  const selectedOptions: Record<string, string> = {};
  for (const key of Object.keys(parsedSpecs)) {
    if (!key.startsWith('_') && parsedSpecs[key]) {
      selectedOptions[key] = parsedSpecs[key];
    }
  }
  const selectedKeys = Object.keys(selectedOptions);
  const variants = getProductVariants(product);
  if (selectedKeys.length > 0 && variants.length > 0) {
    const matchedVariant = variants.find((variant) => {
      const variantOptions = variant.options || {};
      const variantKeys = Object.keys(variantOptions);
      if (variantKeys.length !== selectedKeys.length) return false;
      return variantKeys.every((key) => variantOptions[key] === selectedOptions[key]);
    });
    if (!matchedVariant) return 0;
    if (matchedVariant.stock !== undefined && matchedVariant.stock !== null && Number.isFinite(Number(matchedVariant.stock))) {
      availableStock = Math.max(0, Math.floor(Number(matchedVariant.stock)));
    }
  }

  if (availableStock === undefined) return requested;
  if (availableStock <= 0) return 0;
  return Math.min(requested, availableStock);
};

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
  setConfirmingReceipt: Dispatch<SetStateAction<boolean>>;
  setOrderDetailVisible: Dispatch<SetStateAction<boolean>>;
  setOrderItems: Dispatch<SetStateAction<OrderItemCustomer[]>>;
  setReceiptConfirmOrder: Dispatch<SetStateAction<OrderCustomer | null>>;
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
  setConfirmingReceipt,
  setOrderDetailVisible,
  setOrderItems,
  setReceiptConfirmOrder,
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

  const reorderItems = async (itemsToReorder: OrderItemCustomer[], orderId?: number) => {
    if (!mountedRef.current || reorderingRef.current || !getLocalStorageItem('token') || itemsToReorder.length === 0) return;
    reorderingRef.current = true;
    setReordering(true);
    if (orderId !== undefined) {
      setReorderingOrderId?.(orderId);
    }
    let added = 0;
    const expectedQuantity = itemsToReorder.reduce((sum, item) => sum + item.quantity, 0);
    const liveProductById = new Map<number, ProductPublic>();
    let liveCatalogLoaded = false;
    try {
      const uniqueProductIds = Array.from(new Set(
        itemsToReorder
          .map((item) => Number(item.productId))
          .filter((productId) => Number.isFinite(productId) && productId > 0),
      ));
      if (uniqueProductIds.length > 0 && typeof productApi?.getByIds === 'function') {
        try {
          const liveResponse = await productApi.getByIds(uniqueProductIds, { bypassCache: true });
          const liveProducts = Array.isArray(liveResponse?.data) ? liveResponse.data : [];
          for (const product of liveProducts) {
            const productId = Number(product?.id);
            if (Number.isFinite(productId) && productId > 0) {
              liveProductById.set(productId, product);
            }
          }
          liveCatalogLoaded = true;
        } catch (catalogError) {
          if (mountedRef.current) {
            reportNonBlockingError('Profile.reorderCatalogLookup', catalogError);
          }
        }
      }
      for (const item of itemsToReorder) {
        const targetQuantity = liveCatalogLoaded
          ? resolveLiveReorderQuantity(item, liveProductById.get(item.productId))
          : item.quantity;
        if (targetQuantity <= 0) {
          continue;
        }
        try {
          await cartApi.addItem(0, item.productId, targetQuantity, item.selectedSpecs);
          added += targetQuantity;
        } catch (error) {
          if (mountedRef.current) {
            reportNonBlockingError('Profile.reorderItem', error);
          }
        }
      }
      if (!mountedRef.current) return;
      if (added === 0) {
        announceAccessibleMessage(t('pages.profile.reorderFailed'), 'error');
        return;
      }
      announceAccessibleMessage(
        added === expectedQuantity
          ? t('pages.profile.reordered', { count: added })
          : t('pages.profile.reorderPartial', { count: added }), 'success');
      dispatchDomEvent('shop:cart-updated');
      dispatchDomEvent('shop:open-cart');
    } finally {
      reorderingRef.current = false;
      if (mountedRef.current) {
        setReordering(false);
        if (orderId !== undefined) {
          setReorderingOrderId?.(null);
        }
      }
    }
  };

  const handleReorder = async () => {
    await reorderItems(orderItems);
  };

  const handleBuyAgainOrder = async (order: OrderCustomer, cachedItems?: OrderItemCustomer[]) => {
    if (!mountedRef.current || reorderingRef.current || !getLocalStorageItem('token')) return;
    let itemsToReorder = Array.isArray(cachedItems) && cachedItems.length > 0 ? cachedItems : [];
    if (itemsToReorder.length === 0) {
      reorderingRef.current = true;
      setReorderingOrderId?.(order.id);
      try {
        const res = await orderApi.getItems(order.id);
        if (!mountedRef.current) return;
        itemsToReorder = Array.isArray(res.data) ? res.data : [];
      } catch (err: unknown) {
        if (mountedRef.current) {
          reportNonBlockingError('Profile.buyAgainLoadItems', err);
          announceAccessibleMessage(t('pages.profile.reorderFailed'), 'error');
          setReorderingOrderId?.(null);
        }
        return;
      } finally {
        reorderingRef.current = false;
      }
      if (itemsToReorder.length === 0) {
        if (mountedRef.current) {
          announceAccessibleMessage(t('pages.profile.reorderFailed'), 'error');
          setReorderingOrderId?.(null);
        }
        return;
      }
    }
    await reorderItems(itemsToReorder, order.id);
  };

  const handleCancelOrder = async (orderId: number) => {
    if (!mountedRef.current || cancelingOrderIdsRef.current.has(orderId)) return;
    cancelingOrderIdsRef.current.add(orderId);
    try {
      await orderApi.cancel(orderId);
      dispatchDomEvent('shop:coupons-updated');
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
    handleReorder,
    handleReturnOrder,
    handleSubmitReturnShipment,
    handleTrackShipment,
    handleViewOrder,
    openProductDetail,
    openReturnModal,
  };
};
