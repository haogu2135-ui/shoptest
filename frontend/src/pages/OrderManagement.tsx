import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Table } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopCheckbox from '../components/ShopCheckbox';
import ShopSearchField from '../components/ShopSearchField';
import ShopModal from '../components/ShopModal';
import ShopConfirm from '../components/ShopConfirm';
import { ShopIcon, SI } from '../components/ShopIcon';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { createApiAbortController, logisticsCarrierApi } from '../api';
import { adminApi } from '../api/admin';
import type {
  AdminOrderBatchShipCsvResponse,
  AdminOrderBatchShipCsvRowError,
  AdminOrderInternalNote,
  AdminOrderTimelineEvent,
  AdminPayment,
  LogisticsCarrier,
  Order,
  OrderItem,
  ReturnPreviewResponse,
} from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { BASE_CURRENCY } from '../utils/market';
import { useDebounce } from '../hooks/useDebounce';
import {
  DIRECT_REFUND_ORDER_STATUSES,
  isOrderNeedsAction,
  isOrderPartiallyRefunded,
  isOrderRefunded,
  isOrderShippable,
  getOrderSlaStart,
  getOrderSlaState,
  orderNextActionByStatus,
  orderStatusColors,
  orderValidTransitions,
} from '../utils/orderOperationsConfig';
import { formatSelectedSpecs } from '../utils/selectedSpecs';
import { paymentMethodLabel } from '../utils/paymentMethods';
import { downloadBlob, readExportTruncatedMeta } from '../utils/adminDownload';
import ReturnEvidenceImage from '../components/ReturnEvidenceImage';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import { labelTableSelectionCheckbox } from '../utils/tableSelectionAccessibility';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  ORDER_EXPORT_PERMISSION,
  ORDER_FULFILLMENT_PERMISSION,
  ORDER_PAYMENT_PERMISSION,
  ORDER_REFUND_PERMISSION,
  ORDER_STATUS_PERMISSION,
} from '../utils/roles';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import SeventeenTrackWidget from '../components/SeventeenTrackWidget';
import ShopButton from '../components/ShopButton';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import ShopDivider from '../components/ShopDivider';
import './OrderManagement.css';

const Title = ShopTypography.Title;
const LazyOrderInvoiceModal = lazy(
  () => import(/* webpackChunkName: "order-invoice-modal" */ '../components/OrderInvoiceModal'),
);
const evidenceCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

export const resolveOrderRouteFilters = (params: URLSearchParams) => {
  const quick = params.get('quick') || undefined;
  return {
    status: quick ? undefined : params.get('status') || undefined,
    quick,
  };
};

export const buildOrderFilterSearchParams = (
  params: URLSearchParams,
  filters: { status?: string; quick?: string },
) => {
  const nextParams = new URLSearchParams(params);
  if (filters.quick) {
    nextParams.set('quick', filters.quick);
    nextParams.delete('status');
  } else if (filters.status) {
    nextParams.set('status', filters.status);
    nextParams.delete('quick');
  } else {
    nextParams.delete('status');
    nextParams.delete('quick');
  }
  return nextParams;
};

const orderRecipientLine = (order: Pick<Order, 'recipientName' | 'recipientPhone'>) =>
  [order.recipientName, order.recipientPhone].filter(Boolean).join(' / ');

const orderShipToBlock = (order: Pick<Order, 'recipientName' | 'recipientPhone' | 'shippingAddress'>) =>
  [orderRecipientLine(order), order.shippingAddress].filter(Boolean).join('\n');

const orderDisplayLabel = (order: Pick<Order, 'id' | 'orderNo'>) => order.orderNo || `#${order.id}`;

const orderCustomerLabel = (order: Pick<Order, 'customerDisplayName' | 'customerUsername' | 'username' | 'userId'>) =>
  order.customerDisplayName || order.customerUsername || order.username || (order.userId ? `#${order.userId}` : '-');

const paymentDisplayLabel = (payment: Pick<AdminPayment, 'id' | 'orderId' | 'orderNo'>) =>
  payment.orderNo || (payment.orderId ? `#${payment.orderId}` : `#${payment.id}`);

const ORDER_STATUS_LABEL_KEYS = new Set([...Object.keys(orderStatusColors), 'PENDING_RECEIPT']);
const PAYMENT_STATUS_LABEL_KEYS = new Set(['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDING', 'REFUNDED', 'RECONCILE_REQUIRED']);
const RECONCILIATION_REFUND_ORDER_STATUSES = new Set(['PENDING_PAYMENT', 'CANCELLED']);
const REFUND_RESTOCK_REQUIRED_STATUSES = new Set(['PENDING_PAYMENT', 'PENDING_SHIPMENT']);
type InvoiceFilterValue = 'ALL' | 'REQUESTED' | 'NOT_REQUESTED';

const resolveInvoiceFilterParam = (value: InvoiceFilterValue): boolean | undefined => {
  if (value === 'REQUESTED') return true;
  if (value === 'NOT_REQUESTED') return false;
  return undefined;
};

const parseInitialInvoiceFilter = (raw?: string | null): InvoiceFilterValue => {
  const normalized = String(raw || '').trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'requested') return 'REQUESTED';
  if (normalized === 'false' || normalized === '0' || normalized === 'not_requested') return 'NOT_REQUESTED';
  return 'ALL';
};
const REFUND_RESTOCK_DEFAULT_CHECKED_STATUSES = new Set([
  'PENDING_PAYMENT',
  'PENDING_SHIPMENT',
  'RETURN_REQUESTED',
  'RETURN_APPROVED',
  'RETURN_SHIPPED',
]);

const normalizeStatusCode = (status?: string) => String(status || '').trim().toUpperCase();
const isRefundRestockRequired = (status?: string) => REFUND_RESTOCK_REQUIRED_STATUSES.has(normalizeStatusCode(status));
const isRefundRestockBlocked = (status?: string) => normalizeStatusCode(status) === 'CANCELLED';
const shouldDefaultRefundRestock = (status?: string) => (
  !isRefundRestockBlocked(status) && REFUND_RESTOCK_DEFAULT_CHECKED_STATUSES.has(normalizeStatusCode(status))
);
const AFTER_SALES_STATUS_PRIORITY: Record<string, number> = {
  RETURN_REQUESTED: 10,
  RETURN_SHIPPED: 20,
  RETURN_REFUNDING: 30,
  RETURN_APPROVED: 40,
  REFUNDING: 50,
  RETURNED: 60,
  REFUNDED: 70,
};

const getAfterSalesPriority = (order: Order) => {
  const statusPriority = AFTER_SALES_STATUS_PRIORITY[normalizeStatusCode(order.status)] ?? 100;
  return statusPriority;
};

const REFUND_REASON_PRESET_KEYS = [
  'customerRequest',
  'duplicatePayment',
  'outOfStock',
  'qualityIssue',
  'pricingError',
  'other',
] as const;

const parseReturnImageUrls = (value?: string[] | string | null): string[] => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 4);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    return trimmed
      .replace(/^\[/, '')
      .replace(/\]$/, '')
      .split(',')
      .map((item) => item.trim().replace(/^["']|["']$/g, '').trim())
      .filter((item) => item.startsWith('/') || /^https?:\/\//i.test(item))
      .slice(0, 4);
  }
  return [];
};

const hasTaxInvoiceDetails = (order?: Order | null): boolean => Boolean(
  order && (
    order.invoiceRequested
    || order.taxRfc
    || order.taxLegalName
    || order.taxCfdiUse
    || order.taxPostalCode
    || order.taxRegime
  ),
);

const PACKING_SLIPS_PRINT_BODY_CLASS = 'shop-packing-slips-print-active';

type PackingSlipEntry = {
  order: Order;
  items: OrderItem[];
  loadFailed?: boolean;
};

const formatBaseMxnAmount = (value?: number | null): string => {
  const numeric = Number(value ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return `${BASE_CURRENCY} ${safe.toFixed(2)}`;
};

const needsReturnPreview = (status?: string) => ['RETURN_REQUESTED', 'RETURN_APPROVED', 'RETURN_SHIPPED', 'RETURN_REFUNDING'].includes(normalizeStatusCode(status));

const OrderManagement: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [orderLoadError, setOrderLoadError] = useState<string | null>(null);
  const [orderSnapshotLoaded, setOrderSnapshotLoaded] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string | undefined>(() => resolveOrderRouteFilters(searchParams).status);
  const [quickFilter, setQuickFilter] = useState<string | undefined>(() => resolveOrderRouteFilters(searchParams).quick);
  const [invoiceFilter, setInvoiceFilter] = useState<InvoiceFilterValue>(() => parseInitialInvoiceFilter(searchParams.get('invoiceRequested')));
  const invoiceRequestedParam = resolveInvoiceFilterParam(invoiceFilter);
  const [orderPage, setOrderPage] = useState({ page: 1, size: 20, total: 0, totalPages: 0 });
  const [orderSummary, setOrderSummary] = useState<Record<string, number>>({});
  const [shippingOrder, setShippingOrder] = useState<Order | null>(null);
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingCarrierCode, setTrackingCarrierCode] = useState<string | undefined>();
  const [autoPrintLabel, setAutoPrintLabel] = useState(true);
  const [shipping, setShipping] = useState(false);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<React.Key[]>([]);
  const [searchText, setSearchText] = useState(() => (searchParams.get('keyword') || searchParams.get('search') || '').trim());
  const debouncedSearchText = useDebounce(searchText.trim(), 300);
  const [packingSlipsOpen, setPackingSlipsOpen] = useState(false);
  const [packingSlipsLoading, setPackingSlipsLoading] = useState(false);
  const [packingSlipEntries, setPackingSlipEntries] = useState<PackingSlipEntry[]>([]);
  const [batchShipOpen, setBatchShipOpen] = useState(false);
  const [batchTrackingPrefix, setBatchTrackingPrefix] = useState('BATCH');
  const [batchTrackingCarrierCode, setBatchTrackingCarrierCode] = useState<string | undefined>();
  const [batchShipping, setBatchShipping] = useState(false);
  const [csvShipOpen, setCsvShipOpen] = useState(false);
  const [csvShipFile, setCsvShipFile] = useState<File | null>(null);
  const [csvShipLoading, setCsvShipLoading] = useState(false);
  const [csvShipMode, setCsvShipMode] = useState<'preview' | 'apply' | null>(null);
  const [csvShipResult, setCsvShipResult] = useState<AdminOrderBatchShipCsvResponse | null>(null);
  const [csvTemplateDownloading, setCsvTemplateDownloading] = useState<'blank' | 'pending' | null>(null);
  const csvShipFileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [selectedTrackingNumber, setSelectedTrackingNumber] = useState('');
  const [selectedTrackingCarrierCode, setSelectedTrackingCarrierCode] = useState<string | undefined>();
  const [selectedTrackingOrderId, setSelectedTrackingOrderId] = useState<number | undefined>();
  const [refundOrder, setRefundOrder] = useState<Order | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundAmountText, setRefundAmountText] = useState('');
  const [manualRefundReference, setManualRefundReference] = useState('');
  const [refundRestock, setRefundRestock] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [refundPayments, setRefundPayments] = useState<AdminPayment[]>([]);
  const [requestedReturn, setRequestedReturn] = useState<ReturnPreviewResponse | null>(null);
  const [refundLoadFailed, setRefundLoadFailed] = useState(false);
  const [refundPaymentsLoading, setRefundPaymentsLoading] = useState(false);
  const [previewReturnPhoto, setPreviewReturnPhoto] = useState<{ src: string; alt: string } | null>(null);
  const [statusConfirm, setStatusConfirm] = useState<{
    orderId: number;
    nextStatus: string;
    title: string;
    description: string;
    okText: string;
    actionLabel: string;
    danger?: boolean;
    allowRejectionReason?: boolean;
  } | null>(null);
  const [statusConfirmReason, setStatusConfirmReason] = useState('');
  const [statusConfirmLoading, setStatusConfirmLoading] = useState(false);
  const [refundConfirmed, setRefundConfirmed] = useState(false);
  const [orderPayments, setOrderPayments] = useState<AdminPayment[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [opsPanelOpen, setOpsPanelOpen] = useState(false);
  const [orderNotes, setOrderNotes] = useState<AdminOrderInternalNote[]>([]);
  const [orderTimeline, setOrderTimeline] = useState<AdminOrderTimelineEvent[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const [newNoteContent, setNewNoteContent] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  const [syncingPaymentIds, setSyncingPaymentIds] = useState<React.Key[]>([]);
  const [carriers, setCarriers] = useState<LogisticsCarrier[]>([]);
  const [statusUpdatingIds, setStatusUpdatingIds] = useState<React.Key[]>([]);
  const {
    error: permissionsError,
    reloadPermissions,
    hasPermission,
  } = useAdminPermissions();
  const { t, language } = useLanguage();
  const orderPaginationItemRender = buildPaginationItemRender(
    `${t('common.previousPage')}: ${t('adminLayout.orders')}`,
    `${t('common.nextPage')}: ${t('adminLayout.orders')}`,
    `${t('common.previousPages')}: ${t('adminLayout.orders')}`,
    `${t('common.nextPages')}: ${t('adminLayout.orders')}`,
  );
  const orderItemProductName = (item: Pick<OrderItem, 'productId' | 'productName'>) => (
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId })
  );
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const { formatMoney } = useMarket();
  const pageSizeRef = useRef(20);
  const detailRequestSeqRef = useRef(0);
  const detailRequestAbortRef = useRef<AbortController | null>(null);
  const detailOrderIdRef = useRef<number | null>(null);
  const opsRequestSeqRef = useRef(0);
  const opsRequestAbortRef = useRef<AbortController | null>(null);
  const opsLoadedOrderIdRef = useRef<number | null>(null);
  const refundPaymentSeqRef = useRef(0);
  const refundPaymentAbortRef = useRef<AbortController | null>(null);
  const fetchOrdersRequestSeqRef = useRef(0);
  const fetchOrdersAbortRef = useRef<AbortController | null>(null);
  const summaryRequestSeqRef = useRef(0);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const packingSlipsSeqRef = useRef(0);
  const packingSlipsAbortRef = useRef<AbortController | null>(null);
  const lastUrlKeywordRef = useRef((searchParams.get('keyword') || searchParams.get('search') || '').trim());
  const mountedRef = useRef(true);
  const shippingLockRef = useRef(false);
  const refundingLockRef = useRef(false);
  const batchShippingLockRef = useRef(false);
  const csvShipLockRef = useRef(false);
  const csvTemplateDownloadingRef = useRef(false);
  const statusUpdatingLockRef = useRef<Set<number>>(new Set());
  const addingNoteLockRef = useRef(false);
  const exportingLockRef = useRef(false);
  const canExportOrders = hasPermission(ORDER_EXPORT_PERMISSION);
  const canUpdateOrderStatus = hasPermission(ORDER_STATUS_PERMISSION);
  const canFulfillOrders = hasPermission(ORDER_FULFILLMENT_PERMISSION);
  const canAddOrderNotes = canUpdateOrderStatus || canFulfillOrders;
  const canSyncOrderPayments = hasPermission(ORDER_PAYMENT_PERMISSION);
  const canRefundOrders = hasPermission(ORDER_REFUND_PERMISSION);
  const canReadCarriers = hasPermission('logistics-carriers') || canFulfillOrders;
  const orderActionDisabled = loading || Boolean(orderLoadError) || !orderSnapshotLoaded;
  const orderActionUnavailableMessage = orderLoadError || (loading ? t('common.loading') : t('pages.adminOrders.fetchFailed'));
  const formatKnownStatusLabel = useCallback((status: string | undefined, knownStatuses: Set<string>) => {
    const rawStatus = String(status || '').trim();
    const normalizedStatus = normalizeStatusCode(rawStatus);
    if (!normalizedStatus) return t('common.unknown');
    if (knownStatuses.has(normalizedStatus)) return t(`status.${normalizedStatus}`);
    return rawStatus;
  }, [t]);
  const formatOrderStatusLabel = useCallback(
    (status?: string) => formatKnownStatusLabel(status, ORDER_STATUS_LABEL_KEYS),
    [formatKnownStatusLabel],
  );
  const formatPaymentStatusLabel = useCallback(
    (status?: string) => formatKnownStatusLabel(status, PAYMENT_STATUS_LABEL_KEYS),
    [formatKnownStatusLabel],
  );
  const getOrderStatusColor = useCallback((status?: string) => {
    const normalizedStatus = normalizeStatusCode(status);
    if (!ORDER_STATUS_LABEL_KEYS.has(normalizedStatus)) return 'default';
    return orderStatusColors[normalizedStatus] || 'default';
  }, []);
  const getPaymentStatusColor = useCallback((status?: string) => {
    const normalizedStatus = normalizeStatusCode(status);
    if (!PAYMENT_STATUS_LABEL_KEYS.has(normalizedStatus)) return 'default';
    return orderStatusColors[normalizedStatus] || 'default';
  }, []);
  const syncRouteFilters = useCallback((filters: { status?: string; quick?: string }) => {
    const nextParams = buildOrderFilterSearchParams(searchParams, filters);
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleInvoiceFilterChange = useCallback((nextValue: InvoiceFilterValue) => {
    setInvoiceFilter(nextValue);
    const nextParams = new URLSearchParams(searchParams);
    if (nextValue === 'REQUESTED') {
      nextParams.set('invoiceRequested', 'true');
    } else if (nextValue === 'NOT_REQUESTED') {
      nextParams.set('invoiceRequested', 'false');
    } else {
      nextParams.delete('invoiceRequested');
    }
    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const fetchOrders = useCallback(async (params: {
    status?: string;
    quick?: string;
    search?: string;
    invoiceRequested?: boolean;
    page?: number;
    size?: number;
  } = {}) => {
    const requestSeq = fetchOrdersRequestSeqRef.current + 1;
    fetchOrdersRequestSeqRef.current = requestSeq;
    fetchOrdersAbortRef.current?.abort();
    const abortController = createApiAbortController();
    fetchOrdersAbortRef.current = abortController;
    try {
      setLoading(true);
      const res = await adminApi.getOrdersPage({
        status: params.status,
        quick: params.quick,
        search: params.search,
        ...(params.invoiceRequested !== undefined ? { invoiceRequested: params.invoiceRequested } : {}),
        page: params.page || 1,
        size: params.size || 20,
      }, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || fetchOrdersRequestSeqRef.current !== requestSeq) return;
      setOrderLoadError(null);
      setOrders(res.data.items || []);
      setOrderPage({
        page: res.data.page || 1,
        size: res.data.size || params.size || 20,
        total: res.data.total || 0,
        totalPages: res.data.totalPages || 0,
      });
      pageSizeRef.current = res.data.size || params.size || pageSizeRef.current;
      setOrderSummary(res.data.summary || {});
      setOrderSnapshotLoaded(true);
    } catch (error: unknown) {
      if (abortController.signal.aborted || !mountedRef.current || fetchOrdersRequestSeqRef.current !== requestSeq) return;
      const errorMessage = getApiErrorMessage(error, t('pages.adminOrders.fetchFailed'), language);
      setOrderLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (fetchOrdersAbortRef.current === abortController) fetchOrdersAbortRef.current = null;
      if (mountedRef.current && fetchOrdersRequestSeqRef.current === requestSeq) setLoading(false);
    }
  }, [language, t]);

  const refreshOrderSummary = useCallback(async (searchValue?: string) => {
    if (typeof adminApi?.getOrderSummary !== 'function') return;
    const requestSeq = summaryRequestSeqRef.current + 1;
    summaryRequestSeqRef.current = requestSeq;
    summaryAbortRef.current?.abort();
    const abortController = createApiAbortController();
    summaryAbortRef.current = abortController;
    try {
      const res = await adminApi.getOrderSummary(searchValue, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || summaryRequestSeqRef.current !== requestSeq) return;
      if (res?.data && typeof res.data === 'object') {
        setOrderSummary((prev) => ({ ...prev, ...res.data }));
      }
    } catch (error: unknown) {
      if (abortController.signal.aborted || !mountedRef.current) return;
    } finally {
      if (summaryAbortRef.current === abortController) summaryAbortRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
    mountedRef.current = false;
    fetchOrdersRequestSeqRef.current += 1;
    fetchOrdersAbortRef.current?.abort();
    fetchOrdersAbortRef.current = null;
    summaryRequestSeqRef.current += 1;
    summaryAbortRef.current?.abort();
    summaryAbortRef.current = null;
    detailRequestSeqRef.current += 1;
    detailRequestAbortRef.current?.abort();
    detailRequestAbortRef.current = null;
    detailOrderIdRef.current = null;
    opsRequestSeqRef.current += 1;
    opsRequestAbortRef.current?.abort();
    opsRequestAbortRef.current = null;
    opsLoadedOrderIdRef.current = null;
    refundPaymentSeqRef.current += 1;
    refundPaymentAbortRef.current?.abort();
    refundPaymentAbortRef.current = null;
    packingSlipsSeqRef.current += 1;
    packingSlipsAbortRef.current?.abort();
    packingSlipsAbortRef.current = null;
    shippingLockRef.current = false;
    refundingLockRef.current = false;
    batchShippingLockRef.current = false;
    csvShipLockRef.current = false;
    csvTemplateDownloadingRef.current = false;
    statusUpdatingLockRef.current.clear();
    addingNoteLockRef.current = false;
    exportingLockRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!packingSlipsOpen || typeof document === 'undefined') {
      return;
    }
    document.body.classList.add(PACKING_SLIPS_PRINT_BODY_CLASS);
    return () => {
      document.body.classList.remove(PACKING_SLIPS_PRINT_BODY_CLASS);
    };
  }, [packingSlipsOpen]);

  useEffect(() => {
    fetchOrders({
      status: filterStatus,
      quick: quickFilter,
      search: debouncedSearchText,
      invoiceRequested: invoiceRequestedParam,
      page: 1,
      size: pageSizeRef.current,
    });
    void refreshOrderSummary(debouncedSearchText);
  }, [debouncedSearchText, fetchOrders, filterStatus, invoiceRequestedParam, quickFilter, refreshOrderSummary]);

  useEffect(() => {
    const { status: nextStatus, quick: nextQuick } = resolveOrderRouteFilters(searchParams);
    const canonicalParams = buildOrderFilterSearchParams(searchParams, { status: nextStatus, quick: nextQuick });
    if (canonicalParams.toString() !== searchParams.toString()) {
      setSearchParams(canonicalParams, { replace: true });
    }
    setFilterStatus((current) => current === nextStatus ? current : nextStatus);
    setQuickFilter((current) => current === nextQuick ? current : nextQuick);
    const nextInvoiceFilter = parseInitialInvoiceFilter(searchParams.get('invoiceRequested'));
    setInvoiceFilter((current) => (current === nextInvoiceFilter ? current : nextInvoiceFilter));
    const nextUrlKeyword = (searchParams.get('keyword') || searchParams.get('search') || '').trim();
    if (nextUrlKeyword !== lastUrlKeywordRef.current) {
      lastUrlKeywordRef.current = nextUrlKeyword;
      setSearchText((current) => (current.trim() === nextUrlKeyword ? current : nextUrlKeyword));
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    setSelectedOrderIds([]);
  }, [filterStatus, quickFilter, invoiceFilter, debouncedSearchText]);

  useEffect(() => {
    if (!canReadCarriers) {
      setCarriers([]);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    logisticsCarrierApi.getAll(true, { signal: abortController.signal })
      .then((res) => {
        if (disposed || abortController.signal.aborted) return;
        setCarriers(res.data || []);
      })
      .catch((error: unknown) => {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('OrderManagement carriers load failed', error);
        setCarriers([]);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [canReadCarriers]);

  useEffect(() => {
    const visibleIds = new Set<number>(orders.map((order) => order.id));
    setSelectedOrderIds((current) => current.filter((id) => visibleIds.has(Number(id))));
  }, [orders]);

  const permissionForOrderTransition = (currentStatus: string, nextStatus: string) => {
    if (nextStatus === 'PENDING_SHIPMENT') {
      return currentStatus === 'PENDING_PAYMENT' ? ORDER_PAYMENT_PERMISSION : ORDER_FULFILLMENT_PERMISSION;
    }
    if (nextStatus === 'SHIPPED' || nextStatus === 'RETURN_APPROVED'
      || (nextStatus === 'COMPLETED' && currentStatus === 'RETURN_REQUESTED')) {
      return ORDER_FULFILLMENT_PERMISSION;
    }
    if (nextStatus === 'RETURNED') {
      return ORDER_REFUND_PERMISSION;
    }
    return ORDER_STATUS_PERMISSION;
  };

  const canApplyOrderTransition = (order: Order, nextStatus: string) => {
    const permission = permissionForOrderTransition(order.status, nextStatus);
    if (permission === ORDER_PAYMENT_PERMISSION) return canSyncOrderPayments;
    if (permission === ORDER_FULFILLMENT_PERMISSION) return canFulfillOrders;
    if (permission === ORDER_REFUND_PERMISSION) return canRefundOrders;
    return canUpdateOrderStatus;
  };

  const handleStatusChange = async (orderId: number, newStatus: string, rejectionReason?: string) => {
    if (!mountedRef.current || statusUpdatingLockRef.current.has(orderId)) {
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    const order = orders.find((item) => item.id === orderId);
    if (order && !canApplyOrderTransition(order, newStatus)) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (statusUpdatingIds.includes(orderId)) {
      return;
    }
    statusUpdatingLockRef.current.add(orderId);
    try {
      setStatusUpdatingIds((current) => [...current, orderId]);
      const trimmedRejectionReason = rejectionReason?.trim();
      if (trimmedRejectionReason) {
        await adminApi.updateOrderStatus(orderId, newStatus, undefined, undefined, { rejectionReason: trimmedRejectionReason });
      } else {
        await adminApi.updateOrderStatus(orderId, newStatus);
      }
      if (!mountedRef.current) return;
      message.success(t('pages.adminOrders.statusUpdated'));
      fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page: orderPage.page, size: orderPage.size });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const msg = getApiErrorMessage(err, t('messages.updateFailed'), language);
      message.error(msg);
    } finally {
      statusUpdatingLockRef.current.delete(orderId);
      if (mountedRef.current) {
        setStatusUpdatingIds((current) => current.filter((id) => id !== orderId));
      }
    }
  };

  const escapeHtml = (value: unknown) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const getCarrierName = (carrierCode?: string) =>
    carriers.find((carrier) => carrier.trackingCode === carrierCode)?.name;

  const formatLabelSpecs = (selectedSpecs?: string | null) => {
    try {
      return selectedSpecs ? formatSelectedSpecs(selectedSpecs, t, language) : '';
    } catch (error) {
      reportNonBlockingError('OrderManagement.formatLabelSpecs', error);
      return selectedSpecs || '';
    }
  };

  const buildShippingLabelHtml = (order: Order, items: OrderItem[]) => {
    const labelCopy = {
      shippingLabel: t('pages.adminOrders.shippingLabel'),
      order: t('pages.adminOrders.orderLabel'),
      carrierAuto: t('pages.adminOrders.carrierAuto'),
      trackingNumber: t('pages.adminOrders.trackingNumberLabel'),
      shipTo: t('pages.adminOrders.shipTo'),
      payment: t('pages.adminOrders.paymentLabel'),
      created: t('pages.adminOrders.createdLabel'),
      items: t('pages.adminOrders.items'),
      product: t('pages.adminOrders.product'),
      specs: t('pages.adminOrders.specs'),
      qty: t('pages.adminOrders.qty'),
      noItemData: t('pages.adminOrders.noItemData'),
      generatedBy: t('pages.adminOrders.generatedBy'),
    };
    const itemRows = items.length
      ? items.map((item) => `
          <tr>
            <td>${escapeHtml(orderItemProductName(item))}</td>
            <td>${escapeHtml(formatLabelSpecs(item.selectedSpecs))}</td>
            <td class="qty">${escapeHtml(item.quantity)}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="3" class="muted">${escapeHtml(labelCopy.noItemData)}</td></tr>`;

    return `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(labelCopy.shippingLabel)} ${escapeHtml(order.orderNo || order.id)}</title>
          <style>
            @page { size: 100mm 150mm; margin: 6mm; }
            * { box-sizing: border-box; }
            body { margin: 0; font-family: Arial, "Microsoft YaHei", sans-serif; color: #111; }
            .label { width: 100%; border: 2px solid #111; padding: 10px; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 8px; }
            .title { font-size: 22px; font-weight: 800; }
            .carrier { text-align: right; font-size: 13px; }
            .tracking { margin: 12px 0; text-align: center; border: 2px solid #111; padding: 10px 6px; }
            .tracking-number { font-size: 24px; font-weight: 800; letter-spacing: 1px; word-break: break-all; }
            .barcode { margin-top: 8px; font-family: "Libre Barcode 39", "Courier New", monospace; font-size: 34px; letter-spacing: 2px; }
            .section { border-top: 1px solid #111; padding: 8px 0; }
            .label-text { font-size: 12px; color: #555; text-transform: uppercase; margin-bottom: 3px; }
            .address { font-size: 17px; font-weight: 700; line-height: 1.35; word-break: break-word; }
            .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 12px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th, td { border: 1px solid #bbb; padding: 4px; text-align: left; vertical-align: top; }
            th { background: #f2f2f2; }
            .qty { text-align: center; width: 42px; }
            .muted { color: #777; text-align: center; }
            .footer { margin-top: 8px; font-size: 12px; color: #555; text-align: center; }
            @media print { .no-print { display: none; } }
          </style>
        </head>
        <body>
          <div class="label">
            <div class="header">
              <div>
                <div class="title">${escapeHtml(labelCopy.shippingLabel)}</div>
                <div>${escapeHtml(labelCopy.order)}: ${escapeHtml(order.orderNo || order.id)}</div>
              </div>
              <div class="carrier">
                <strong>${escapeHtml(order.trackingCarrierName || labelCopy.carrierAuto)}</strong><br />
                ${escapeHtml(order.trackingCarrierCode || '')}
              </div>
            </div>
            <div class="tracking">
              <div class="label-text">${escapeHtml(labelCopy.trackingNumber)}</div>
              <div class="tracking-number">${escapeHtml(order.trackingNumber || '-')}</div>
              <div class="barcode">*${escapeHtml(order.trackingNumber || order.orderNo || order.id)}*</div>
            </div>
            <div class="section">
              <div class="label-text">${escapeHtml(labelCopy.shipTo)}</div>
              <div class="address">${escapeHtml(orderShipToBlock(order) || '-')}</div>
            </div>
            <div class="section meta">
              <div><div class="label-text">${escapeHtml(labelCopy.payment)}</div>${escapeHtml(order.paymentMethod ? paymentMethodLabel(order.paymentMethod, t) : '-')}</div>
              <div><div class="label-text">${escapeHtml(labelCopy.created)}</div>${escapeHtml(order.createdAt ? new Date(order.createdAt).toLocaleString(dateLocale) : '-')}</div>
            </div>
            <div class="section">
              <div class="label-text">${escapeHtml(labelCopy.items)}</div>
              <table>
                <thead><tr><th>${escapeHtml(labelCopy.product)}</th><th>${escapeHtml(labelCopy.specs)}</th><th class="qty">${escapeHtml(labelCopy.qty)}</th></tr></thead>
                <tbody>${itemRows}</tbody>
              </table>
            </div>
            <div class="footer">${escapeHtml(labelCopy.generatedBy)}</div>
          </div>
        </body>
      </html>`;
  };

  const printShippingLabel = async (order: Order, existingWindow?: Window | null) => {
    const printWindow = existingWindow || window.open('', '_blank', 'width=480,height=760');
    if (!printWindow) {
      message.warning(t('pages.adminOrders.printBlocked'));
      return;
    }

    let items: OrderItem[] = [];
    try {
      const res = await adminApi.getOrderItems(order.id);
      items = res.data || [];
    } catch (error) {
      reportNonBlockingError('OrderManagement.loadLabelItems', error);
      items = [];
    }

    try {
      printWindow.document.open();
      printWindow.document.write(buildShippingLabelHtml(order, items));
      printWindow.document.close();
      printWindow.focus();
      printWindow.print();
    } catch (error) {
      reportNonBlockingError('OrderManagement.printShippingLabel', error);
      printWindow.close();
      message.error(t('pages.adminOrders.printFailed'));
    }
  };

  const handleShip = async () => {
    if (!mountedRef.current || shippingLockRef.current) return;
    if (!shippingOrder) {
      return;
    }
    if (!canFulfillOrders) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    if (!trackingNumber.trim()) {
      message.error(t('pages.adminOrders.trackingRequired'));
      return;
    }
    shippingLockRef.current = true;
    const printWindow = autoPrintLabel ? window.open('', '_blank', 'width=480,height=760') : null;
    try {
      setShipping(true);
      await adminApi.updateOrderStatus(shippingOrder.id, 'SHIPPED', trackingNumber.trim(), trackingCarrierCode);
      if (!mountedRef.current) {
        printWindow?.close();
        return;
      }
      message.success(t('pages.adminOrders.statusUpdated'));
      if (autoPrintLabel) {
        await printShippingLabel({
          ...shippingOrder,
          status: 'SHIPPED',
          trackingNumber: trackingNumber.trim(),
          trackingCarrierCode,
          trackingCarrierName: getCarrierName(trackingCarrierCode) || shippingOrder.trackingCarrierName,
        }, printWindow);
      }
      if (!mountedRef.current) return;
      setShippingOrder(null);
      setTrackingNumber('');
      setTrackingCarrierCode(undefined);
      fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page: orderPage.page, size: orderPage.size });
    } catch (err: unknown) {
      printWindow?.close();
      if (!mountedRef.current) return;
      const msg = getApiErrorMessage(err, t('messages.updateFailed'), language);
      message.error(msg);
    } finally {
      shippingLockRef.current = false;
      if (mountedRef.current) {
        setShipping(false);
      }
    }
  };

  const closeShippingModal = () => {
    if (shipping || shippingLockRef.current) return;
    setShippingOrder(null);
    setTrackingNumber('');
    setTrackingCarrierCode(undefined);
  };

  const resetOrderOpsState = useCallback(() => {
    opsRequestSeqRef.current += 1;
    opsRequestAbortRef.current?.abort();
    opsRequestAbortRef.current = null;
    opsLoadedOrderIdRef.current = null;
    setOpsPanelOpen(false);
    setOrderNotes([]);
    setOrderTimeline([]);
    setNotesLoading(false);
    setTimelineLoading(false);
    setNotesError(null);
    setTimelineError(null);
    setNewNoteContent('');
    setAddingNote(false);
  }, []);

  const loadOrderOpsData = useCallback(async (orderId: number) => {
    const requestSeq = opsRequestSeqRef.current + 1;
    opsRequestSeqRef.current = requestSeq;
    opsRequestAbortRef.current?.abort();
    const abortController = createApiAbortController();
    opsRequestAbortRef.current = abortController;
    setNotesLoading(true);
    setTimelineLoading(true);
    setNotesError(null);
    setTimelineError(null);
    const notesPromise = typeof adminApi.getOrderNotes === 'function'
      ? adminApi.getOrderNotes(orderId, { signal: abortController.signal })
      : Promise.resolve({ data: [] as AdminOrderInternalNote[] });
    const timelinePromise = typeof adminApi.getOrderTimeline === 'function'
      ? adminApi.getOrderTimeline(orderId, { signal: abortController.signal })
      : Promise.resolve({ data: [] as AdminOrderTimelineEvent[] });
    try {
      const [notesResult, timelineResult] = await Promise.allSettled([notesPromise, timelinePromise]);
      if (!mountedRef.current || opsRequestSeqRef.current !== requestSeq || abortController.signal.aborted) return;
      if (notesResult.status === 'fulfilled') {
        setOrderNotes(Array.isArray(notesResult.value.data) ? notesResult.value.data : []);
        setNotesError(null);
      } else {
        setOrderNotes([]);
        setNotesError(getApiErrorMessage(notesResult.reason, t('pages.adminOrders.internalNotesFailed'), language));
      }
      if (timelineResult.status === 'fulfilled') {
        setOrderTimeline(Array.isArray(timelineResult.value.data) ? timelineResult.value.data : []);
        setTimelineError(null);
      } else {
        setOrderTimeline([]);
        setTimelineError(getApiErrorMessage(timelineResult.reason, t('pages.adminOrders.timelineFailed'), language));
      }
      if (notesResult.status === 'fulfilled' && timelineResult.status === 'fulfilled') {
        opsLoadedOrderIdRef.current = orderId;
      }
    } finally {
      if (opsRequestAbortRef.current === abortController) {
        opsRequestAbortRef.current = null;
      }
      if (mountedRef.current && opsRequestSeqRef.current === requestSeq && !abortController.signal.aborted) {
        setNotesLoading(false);
        setTimelineLoading(false);
      }
    }
  }, [language, t]);

  const handleToggleOpsPanel = (orderId: number) => {
    const nextOpen = !opsPanelOpen;
    setOpsPanelOpen(nextOpen);
    if (nextOpen && opsLoadedOrderIdRef.current !== orderId) {
      void loadOrderOpsData(orderId);
    }
  };

  const handleAddOrderNote = async () => {
    if (!mountedRef.current || addingNoteLockRef.current || !detailOrder || addingNote || orderActionDisabled) return;
    if (!canAddOrderNotes) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    const trimmed = newNoteContent.trim();
    if (!trimmed) return;
    const targetOrderId = detailOrder.id;
    addingNoteLockRef.current = true;
    setAddingNote(true);
    try {
      const res = await adminApi.addOrderNote(targetOrderId, trimmed);
      if (!mountedRef.current || detailOrderIdRef.current !== targetOrderId) return;
      if (res.data) {
        setOrderNotes((current) => [...current, res.data]);
      }
      setNewNoteContent('');
      setNotesError(null);
      message.success(t('pages.adminOrders.internalNotesAdded'));
      if (typeof adminApi.getOrderTimeline === 'function') {
        const refreshSeq = opsRequestSeqRef.current + 1;
        opsRequestSeqRef.current = refreshSeq;
        opsRequestAbortRef.current?.abort();
        const abortController = createApiAbortController();
        opsRequestAbortRef.current = abortController;
        setTimelineLoading(true);
        try {
          const timelineRes = await adminApi.getOrderTimeline(targetOrderId, { signal: abortController.signal });
          if (!mountedRef.current || opsRequestSeqRef.current !== refreshSeq || abortController.signal.aborted) return;
          setOrderTimeline(Array.isArray(timelineRes.data) ? timelineRes.data : []);
          setTimelineError(null);
        } catch (timelineErr: unknown) {
          if (!mountedRef.current || opsRequestSeqRef.current !== refreshSeq || abortController.signal.aborted) return;
          reportNonBlockingError('OrderManagement.refreshOrderTimeline', timelineErr);
          setTimelineError(getApiErrorMessage(timelineErr, t('pages.adminOrders.timelineFailed'), language));
        } finally {
          if (opsRequestAbortRef.current === abortController) {
            opsRequestAbortRef.current = null;
          }
          if (mountedRef.current && opsRequestSeqRef.current === refreshSeq && !abortController.signal.aborted) {
            setTimelineLoading(false);
          }
        }
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.adminOrders.internalNotesFailed'), language));
    } finally {
      addingNoteLockRef.current = false;
      if (mountedRef.current) {
        setAddingNote(false);
      }
    }
  };

  const handleViewItems = async (order: Order) => {
    const requestSeq = detailRequestSeqRef.current + 1;
    detailRequestSeqRef.current = requestSeq;
    detailRequestAbortRef.current?.abort();
    const abortController = createApiAbortController();
    detailRequestAbortRef.current = abortController;
    detailOrderIdRef.current = order.id;
    resetOrderOpsState();
    setInvoiceModalOpen(false);
    setDetailOrder(order);
    setItemsLoading(true);
    setPaymentsLoading(canSyncOrderPayments);
    setOrderPayments([]);
    try {
      const itemsRes = await adminApi.getOrderItems(order.id, { signal: abortController.signal });
      if (detailRequestSeqRef.current !== requestSeq || abortController.signal.aborted) return;
      setOrderItems(itemsRes.data);
    } catch (error: unknown) {
      if (detailRequestSeqRef.current !== requestSeq || abortController.signal.aborted) return;
      setOrderItems([]);
      message.error(getApiErrorMessage(error, t('messages.operationFailed'), language));
    } finally {
      if (detailRequestSeqRef.current === requestSeq && !abortController.signal.aborted) {
        setItemsLoading(false);
      }
    }
    if (!canSyncOrderPayments) {
      if (detailRequestSeqRef.current === requestSeq) {
        setPaymentsLoading(false);
      }
      if (detailRequestAbortRef.current === abortController) detailRequestAbortRef.current = null;
      return;
    }
    try {
      const paymentsRes = await adminApi.getOrderPayments(order.id, { signal: abortController.signal });
      if (detailRequestSeqRef.current !== requestSeq || abortController.signal.aborted) return;
      setOrderPayments(paymentsRes.data || []);
    } catch (error: unknown) {
      if (detailRequestSeqRef.current !== requestSeq || abortController.signal.aborted) return;
      setOrderPayments([]);
      message.error(getApiErrorMessage(error, t('messages.operationFailed'), language));
    } finally {
      if (detailRequestSeqRef.current === requestSeq && !abortController.signal.aborted) {
        setPaymentsLoading(false);
      }
    }
    if (detailRequestAbortRef.current === abortController) detailRequestAbortRef.current = null;
  };

  const canRefundOrder = (order: Order) => {
    const status = normalizeStatusCode(order.status);
    return (DIRECT_REFUND_ORDER_STATUSES.has(status) || RECONCILIATION_REFUND_ORDER_STATUSES.has(status))
      && !isOrderRefunded(order);
  };

  const openRefundModal = async (order: Order) => {
    if (!canRefundOrders) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    const requestSeq = refundPaymentSeqRef.current + 1;
    refundPaymentSeqRef.current = requestSeq;
    refundPaymentAbortRef.current?.abort();
    setRefundOrder(order);
    setRefundReason(order.returnReason || '');
    setRefundAmountText('');
    setManualRefundReference('');
    setRefundRestock(shouldDefaultRefundRestock(order.status));
    setRefundConfirmed(false);
    setRefundPayments([]);
    const checkReturn = needsReturnPreview(order.status);
    setRequestedReturn(null);
    setRefundLoadFailed(false);
    setRefundPaymentsLoading(canSyncOrderPayments || checkReturn);
    if (!canSyncOrderPayments && !checkReturn) {
      refundPaymentAbortRef.current = null;
      return;
    }
    const abortController = createApiAbortController();
    refundPaymentAbortRef.current = abortController;
    try {
      const options = { signal: abortController.signal };
      const [res, preview] = await Promise.all([
        canSyncOrderPayments ? adminApi.getOrderPayments(order.id, options) : null,
        checkReturn ? adminApi.getRequestedReturn(order.id, options) : null,
      ]);
      if (!mountedRef.current || refundPaymentSeqRef.current !== requestSeq || abortController.signal.aborted) return;
      if (checkReturn) {
        const data = preview?.data;
        if (!data || typeof data.isFullReturn !== 'boolean' || !Number.isFinite(data.estimatedRefundAmount)
          || !Array.isArray(data.lineBreakdown) || !data.lineBreakdown.some(line => line.requestedQty > 0)) {
          throw new Error('Incomplete return preview');
        }
        setRequestedReturn(data);
        if (!data.isFullReturn) setRefundAmountText(data.estimatedRefundAmount.toFixed(2));
      }
      setRefundPayments(res?.data || []);
    } catch (error: unknown) {
      if (!mountedRef.current || refundPaymentSeqRef.current !== requestSeq || abortController.signal.aborted) return;
      reportNonBlockingError('OrderManagement.openRefundModal.payments', error);
      setRefundLoadFailed(true);
      setRefundPayments([]);
    } finally {
      if (refundPaymentAbortRef.current === abortController) {
        refundPaymentAbortRef.current = null;
      }
      if (mountedRef.current && refundPaymentSeqRef.current === requestSeq && !abortController.signal.aborted) {
        setRefundPaymentsLoading(false);
      }
    }
  };

  const closeRefundModal = () => {
    if (refunding) return;
    refundPaymentSeqRef.current += 1;
    refundPaymentAbortRef.current?.abort();
    refundPaymentAbortRef.current = null;
    setRefundOrder(null);
    setRefundReason('');
    setRefundAmountText('');
    setManualRefundReference('');
    setRefundRestock(false);
    setRefundConfirmed(false);
    setRefundPayments([]);
    setRefundPaymentsLoading(false);
  };

  const handleRefundOrder = async () => {
    if (!mountedRef.current || refundingLockRef.current) return;
    if (!refundOrder) return;
    if (!canRefundOrders) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    if (!refundReason.trim()) {
      message.warning(t('pages.adminOrders.refundReasonRequired'));
      return;
    }
    if (!refundConfirmed) {
      message.warning(t('pages.adminOrders.refundConfirmRequired'));
      return;
    }
    if (refundBlocked) {
      message.warning(t('pages.adminOrders.refundFailed'));
      return;
    }
    refundingLockRef.current = true;
    try {
      setRefunding(true);
      const effectiveRestock = isRefundRestockBlocked(refundOrder.status)
        ? false
        : (isRefundRestockRequired(refundOrder.status) ? true : refundRestock);
      const refundPayload: { reason: string; restock: boolean; manualRefundReference: string; amount?: number } = {
        reason: refundReason.trim(),
        restock: effectiveRestock,
        manualRefundReference: manualRefundReference.trim(),
      };
      if (refundAmountText !== '' || reconciliationOrder) {
        refundPayload.amount = effectiveRefundAmount;
      }
      const res = await adminApi.refundOrder(refundOrder.id, refundPayload);
      if (!mountedRef.current) return;
      message.success(t('pages.adminOrders.refundCompletedWithReference', { reference: res.data.payment.refundReference || res.data.payment.id }));
      setRefundOrder(null);
      setRefundReason('');
      setRefundAmountText('');
      setManualRefundReference('');
      setRefundRestock(false);
      setRefundConfirmed(false);
      setRefundPayments([]);
      fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page: orderPage.page, size: orderPage.size });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.adminOrders.refundFailed'), language));
    } finally {
      refundingLockRef.current = false;
      if (mountedRef.current) {
        setRefunding(false);
      }
    }
  };

  const hasLoadedRefundPayments = Boolean(refundOrder) && canSyncOrderPayments && !refundPaymentsLoading && !refundLoadFailed;
  const hasPaidRefundPayment = refundPayments.some((payment) => normalizeStatusCode(payment.status) === 'PAID');
  const hasReconcileRequiredRefundPayment = refundPayments.some((payment) => normalizeStatusCode(payment.status) === 'RECONCILE_REQUIRED');
  const refundAlreadyProcessing = refundPayments.some((payment) => normalizeStatusCode(payment.status) === 'REFUNDING');
  const hasRefundablePayment = hasPaidRefundPayment || hasReconcileRequiredRefundPayment || refundAlreadyProcessing;
  const reconciliationOrder = RECONCILIATION_REFUND_ORDER_STATUSES.has(normalizeStatusCode(refundOrder?.status));
  const candidates = refundPayments.filter(payment => ['PAID', 'RECONCILE_REQUIRED', 'REFUNDING'].includes(normalizeStatusCode(payment.status)));
  const settlement = reconciliationOrder && candidates.length === 1 ? candidates[0] : undefined;
  const verifiedSettlement = settlement && settlement.orderId === refundOrder?.id
    && settlement.orderNo === refundOrder?.orderNo && (!settlement.currency || settlement.currency === BASE_CURRENCY)
    && ['RECONCILE_REQUIRED', 'REFUNDING'].includes(normalizeStatusCode(settlement.status))
    && Number.isFinite(settlement.amount) && settlement.amount > 0
    && Number.isFinite(settlement.refundedAmount) && Number(settlement.refundedAmount) >= 0
    && Number(settlement.refundedAmount) <= settlement.amount ? settlement : null;
  const missingSettlement = reconciliationOrder && !verifiedSettlement;
  const refundOrderCumulativeRefunded = (() => {
    if (!refundOrder) return 0;
    if (reconciliationOrder) return verifiedSettlement?.refundedAmount ?? 0;
    const fromOrder = Number(refundOrder.refundedAmount ?? 0);
    const fromPayments = refundPayments.reduce((sum, payment) => sum + Number(payment.refundedAmount ?? 0), 0);
    return Math.max(Number.isFinite(fromOrder) ? fromOrder : 0, Number.isFinite(fromPayments) ? fromPayments : 0);
  })();
  const refundBase = reconciliationOrder ? verifiedSettlement?.amount : refundOrder?.totalAmount;
  const refundOrderRemainingAmount = Math.max(0, Math.round((Number(refundBase || 0) - refundOrderCumulativeRefunded) * 100) / 100);
  const partialReturn = requestedReturn && !requestedReturn.isFullReturn ? requestedReturn : null;
  const refundLimit = partialReturn ? Math.min(refundOrderRemainingAmount, partialReturn.estimatedRefundAmount) : refundOrderRemainingAmount;
  const effectiveRefundAmount = refundAmountText === '' && !partialReturn ? refundOrderRemainingAmount : Number(refundAmountText.replace(',', '.'));
  const refundCents = Math.round(effectiveRefundAmount * 100);
  const invalidRefundAmount = (refundAmountText !== '' && !/^\d+(?:[.,]\d{1,2})?$/.test(refundAmountText))
    || !Number.isSafeInteger(refundCents) || refundCents / 100 !== effectiveRefundAmount
    || effectiveRefundAmount <= 0 || effectiveRefundAmount > refundLimit;
  const manualReference = manualRefundReference.trim();
  const invalidManualReference = manualReference.includes(',') || (manualReference !== '' && refundPayments.some(payment =>
    payment.refundReference?.split(',').some(reference => reference.trim() === manualReference),
  ));
  const refundSyncing = refundPayments.some(payment => syncingPaymentIds.includes(payment.id));
  const refundBlocked = missingSettlement || invalidRefundAmount || invalidManualReference || refundPaymentsLoading || refundLoadFailed || refundSyncing || (hasLoadedRefundPayments && !hasRefundablePayment);
  const refundDisplayAmount = invalidRefundAmount || refundPaymentsLoading || refundLoadFailed ? '--' : formatBaseMxnAmount(effectiveRefundAmount);
  const refundOrderReturnImages = parseReturnImageUrls(refundOrder?.returnImageUrls);
  const detailOrderReturnImages = parseReturnImageUrls(detailOrder?.returnImageUrls);

  const mergePayment = (payments: AdminPayment[], syncedPayment: AdminPayment) =>
    payments.map((payment) => payment.id === syncedPayment.id ? syncedPayment : payment);

  const handleSyncPayment = async (payment: AdminPayment, scope: 'detail' | 'refund') => {
    if (!canSyncOrderPayments) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    if (syncingPaymentIds.includes(payment.id)) {
      return;
    }
    try {
      if (scope === 'refund') setRefundConfirmed(false);
      setSyncingPaymentIds((current) => [...current, payment.id]);
      const res = await adminApi.syncOrderPayment(payment.id);
      if (scope === 'refund') {
        setRefundPayments((current) => mergePayment(current, res.data));
      } else {
        setOrderPayments((current) => mergePayment(current, res.data));
      }
      message.success(t('pages.adminOrders.paymentSynced'));
      fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page: orderPage.page, size: orderPage.size });
    } catch (err: unknown) {
      message.error(getApiErrorMessage(err, t('pages.adminOrders.paymentSyncFailed'), language));
    } finally {
      setSyncingPaymentIds((current) => current.filter((id) => id !== payment.id));
    }
  };

  const handleBatchShip = async () => {
    if (!mountedRef.current || batchShippingLockRef.current) return;
    if (!canFulfillOrders) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    if (selectedVisibleShippableIds.length === 0) {
      message.error(t('pages.adminOrders.selectPendingShipment'));
      return;
    }
    batchShippingLockRef.current = true;
    try {
      setBatchShipping(true);
      const res = await adminApi.batchShipOrders(selectedVisibleShippableIds, batchTrackingPrefix.trim() || 'BATCH', batchTrackingCarrierCode);
      if (!mountedRef.current) return;
      message.success(t('pages.adminOrders.batchShipResult', { success: res.data.success, failed: res.data.failed }));
      setBatchShipOpen(false);
      setBatchTrackingPrefix('BATCH');
      setBatchTrackingCarrierCode(undefined);
      setSelectedOrderIds([]);
      fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page: orderPage.page, size: orderPage.size });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('messages.operationFailed'), language));
    } finally {
      batchShippingLockRef.current = false;
      if (mountedRef.current) {
        setBatchShipping(false);
      }
    }
  };

  const closeBatchShipModal = () => {
    if (batchShipping || batchShippingLockRef.current) return;
    setBatchShipOpen(false);
    setBatchTrackingPrefix('BATCH');
    setBatchTrackingCarrierCode(undefined);
  };

  const openPackingSlipsModal = async () => {
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    if (selectedVisibleOrders.length === 0) {
      return;
    }
    const targetOrders = [...selectedVisibleOrders];
    const requestSeq = packingSlipsSeqRef.current + 1;
    packingSlipsSeqRef.current = requestSeq;
    packingSlipsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    packingSlipsAbortRef.current = abortController;
    setPackingSlipEntries(targetOrders.map((order) => ({ order, items: [] })));
    setPackingSlipsOpen(true);
    setPackingSlipsLoading(true);
    try {
      const results = await Promise.allSettled(
        targetOrders.map((order) => adminApi.getOrderItems(order.id, { signal: abortController.signal })),
      );
      if (!mountedRef.current || abortController.signal.aborted || packingSlipsSeqRef.current !== requestSeq) return;
      const resolvedEntries: PackingSlipEntry[] = targetOrders.map((order, index) => {
        const result = results[index];
        if (result.status === 'fulfilled') {
          return { order, items: result.value.data || [] };
        }
        reportNonBlockingError('OrderManagement.loadPackingSlipItems', result.reason);
        return { order, items: [], loadFailed: true };
      });
      setPackingSlipEntries(resolvedEntries);
    } finally {
      if (packingSlipsAbortRef.current === abortController) {
        packingSlipsAbortRef.current = null;
      }
      if (mountedRef.current && packingSlipsSeqRef.current === requestSeq && !abortController.signal.aborted) {
        setPackingSlipsLoading(false);
      }
    }
  };

  const closePackingSlipsModal = () => {
    packingSlipsSeqRef.current += 1;
    packingSlipsAbortRef.current?.abort();
    packingSlipsAbortRef.current = null;
    setPackingSlipsOpen(false);
    setPackingSlipsLoading(false);
    setPackingSlipEntries([]);
  };

  const handlePrintPackingSlips = () => {
    if (packingSlipsLoading || packingSlipEntries.length === 0) return;
    window.print();
  };

  const openCsvShipModal = () => {
    setCsvShipFile(null);
    setCsvShipResult(null);
    setCsvShipMode(null);
    if (csvShipFileInputRef.current) {
      csvShipFileInputRef.current.value = '';
    }
    setCsvShipOpen(true);
  };

  const closeCsvShipModal = () => {
    if (csvShipLoading || csvTemplateDownloading !== null) return;
    setCsvShipOpen(false);
    setCsvShipFile(null);
    setCsvShipResult(null);
    setCsvShipMode(null);
    if (csvShipFileInputRef.current) {
      csvShipFileInputRef.current.value = '';
    }
  };

  const handleCsvShipFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null;
    setCsvShipFile(file);
    setCsvShipResult(null);
  };

  const handleDownloadCsvShipTemplate = async (includePending: boolean) => {
    if (!mountedRef.current || csvTemplateDownloadingRef.current) return;
    if (!canFulfillOrders) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    csvTemplateDownloadingRef.current = true;
    setCsvTemplateDownloading(includePending ? 'pending' : 'blank');
    try {
      const res = await adminApi.downloadBatchShipTemplate(includePending);
      if (!mountedRef.current) return;
      const sampleFallback = Boolean(res?.sampleFallback);
      const rowCount = typeof res?.rowCount === 'number' && Number.isFinite(res.rowCount) ? res.rowCount : 0;
      const blob = res.data instanceof Blob
        ? res.data
        : new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        downloadBlob(
          blob,
          includePending && !sampleFallback
            ? 'batch-ship-pending-orders.csv'
            : 'batch-ship-template.csv',
        );
      }
      if (!includePending) {
        message.success(t('pages.adminOrders.csvTemplateDownloadedBlank'));
      } else if (sampleFallback) {
        message.warning(t('pages.adminOrders.csvTemplateSampleFallback'));
      } else {
        message.success(t('pages.adminOrders.csvTemplateDownloadedPending', { count: rowCount }));
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.adminOrders.exportFailed'), language));
    } finally {
      csvTemplateDownloadingRef.current = false;
      if (mountedRef.current) {
        setCsvTemplateDownloading(null);
      }
    }
  };

  const handleCsvShipRun = async (preview: boolean) => {
    if (!mountedRef.current || csvShipLockRef.current) return;
    if (!canFulfillOrders) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    if (!csvShipFile) {
      message.warning(t('pages.adminOrders.csvShipFileRequired'));
      return;
    }
    if (!preview && csvShipResult && !csvShipResult.preview) {
      message.warning(t('pages.adminOrders.csvShipAlreadyApplied'));
      return;
    }
    csvShipLockRef.current = true;
    try {
      setCsvShipLoading(true);
      setCsvShipMode(preview ? 'preview' : 'apply');
      const res = await adminApi.batchShipOrdersCsv(csvShipFile, preview);
      if (!mountedRef.current) return;
      const normalizedResult: AdminOrderBatchShipCsvResponse = {
        ...res.data,
        rowErrors: Array.isArray(res.data?.rowErrors) ? res.data.rowErrors : [],
      };
      setCsvShipResult(normalizedResult);
      if (preview) {
        message.success(t('pages.adminOrders.csvShipPreviewSuccess', {
          shipped: normalizedResult.shipped,
          failed: normalizedResult.failed,
        }));
      } else {
        if (normalizedResult.shipped === 0 && normalizedResult.failed > 0) {
          message.error(t('pages.adminOrders.csvShipAllFailed', {
            failed: normalizedResult.failed,
          }));
        } else if (normalizedResult.shipped > 0 && normalizedResult.failed > 0) {
          message.warning(t('pages.adminOrders.csvShipPartialWarning', {
            shipped: normalizedResult.shipped,
            failed: normalizedResult.failed,
          }));
        } else {
          message.success(t('pages.adminOrders.csvShipApplySuccess', {
            shipped: normalizedResult.shipped,
            failed: normalizedResult.failed,
          }));
        }
        fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page: orderPage.page, size: orderPage.size });
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.adminOrders.csvShipFailed'), language));
    } finally {
      csvShipLockRef.current = false;
      if (mountedRef.current) {
        setCsvShipLoading(false);
        setCsvShipMode(null);
      }
    }
  };

  const closeTrackingModal = () => {
    setTrackingOpen(false);
    setSelectedTrackingNumber('');
    setSelectedTrackingCarrierCode(undefined);
    setSelectedTrackingOrderId(undefined);
  };

  const closeDetailModal = () => {
    detailRequestSeqRef.current += 1;
    detailRequestAbortRef.current?.abort();
    detailRequestAbortRef.current = null;
    detailOrderIdRef.current = null;
    resetOrderOpsState();
    setInvoiceModalOpen(false);
    setDetailOrder(null);
    setOrderItems([]);
    setOrderPayments([]);
    setItemsLoading(false);
    setPaymentsLoading(false);
  };

  const handleExport = async () => {
    if (!mountedRef.current || exportingLockRef.current) return;
    if (!canExportOrders) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    exportingLockRef.current = true;
    setExporting(true);
    try {
      const res = await adminApi.exportOrdersCsv({
        status: filterStatus,
        search: debouncedSearchText,
        quick: quickFilter,
        invoiceRequested: invoiceRequestedParam,
      });
      if (!mountedRef.current) return;
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const invoiceSuffix = invoiceRequestedParam === true
        ? 'cfdi'
        : invoiceRequestedParam === false
          ? 'no-invoice'
          : '';
      const suffix = [filterStatus, quickFilter, invoiceSuffix, debouncedSearchText ? 'search' : ''].filter(Boolean).join('-');
      downloadBlob(blob, `orders${suffix ? '-' + suffix : ''}.csv`);
      const exportMeta = readExportTruncatedMeta(res);
      if (exportMeta.truncated) {
        message.warning(t('pages.adminOrders.exportTruncated', {
          returned: exportMeta.returned ?? '',
          total: exportMeta.total ?? '',
        }));
      }
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.adminOrders.exportFailed'), language));
    } finally {
      exportingLockRef.current = false;
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  const handleTrackShipment = (trackingNo?: string, carrierCode?: string, orderId?: number) => {
    if (!trackingNo) {
      message.warning(t('pages.adminOrders.noTrackingNumber'));
      return;
    }
    setSelectedTrackingNumber(trackingNo);
    setSelectedTrackingCarrierCode(carrierCode);
    setSelectedTrackingOrderId(orderId);
    setTrackingOpen(true);
  };
  const handleStatusFilterChange = (value?: string) => {
    const nextStatus = value || undefined;
    setFilterStatus(nextStatus);
    setQuickFilter(undefined);
    syncRouteFilters({ status: nextStatus });
  };
  const handleQuickFilterChange = (value?: string) => {
    const nextQuick = value && quickFilter !== value ? value : undefined;
    setQuickFilter(nextQuick);
    setFilterStatus(undefined);
    syncRouteFilters({ quick: nextQuick });
  };

  const carrierOptions = carriers.map((carrier) => ({
    value: String(carrier.trackingCode || ''),
    label: `${carrier.name} (${carrier.trackingCode})`,
  }));
  const formatHours = (hours: number) => {
    if (hours < 24) {
      return t('pages.adminOrders.slaHours', { count: Math.max(1, Math.ceil(hours)) });
    }
    return t('pages.adminOrders.slaDays', { count: Math.max(1, Math.ceil(hours / 24)) });
  };

  const getOrderSla = (order: Order) => {
    const sla = getOrderSlaState(order);
    if (!sla) return null;
    return {
      ...sla,
      label: sla.overdue
        ? t('pages.adminOrders.slaOverdue', { time: formatHours(sla.diffHours) })
        : t('pages.adminOrders.slaRemaining', { time: formatHours(sla.diffHours) }),
    };
  };

  const normalizedSearchText = debouncedSearchText.trim().toLowerCase();
  const selectedVisibleOrders = orders.filter((order) => selectedOrderIds.includes(order.id));
  const selectedVisibleShippableIds = canFulfillOrders
    ? selectedVisibleOrders
      .filter((order) => isOrderShippable(order))
      .map((order) => order.id)
    : [];
  const orderFallbackMetrics = orders.reduce((metrics, order) => {
    const status = normalizeStatusCode(order.status);
    const sla = getOrderSlaState(order);
    if (isOrderNeedsAction(order)) metrics.needsAction += 1;
    if (sla?.overdue) metrics.slaOverdue += 1;
    if (sla?.dueSoon) metrics.slaDueSoon += 1;
    if (order.status === 'SHIPPED' && !String(order.trackingNumber || '').trim()) metrics.missingTracking += 1;
    if (isOrderShippable(order)) metrics.pendingShipment += 1;
    if (['RETURN_REQUESTED', 'RETURN_APPROVED', 'RETURN_SHIPPED', 'RETURN_REFUNDING'].includes(order.status)) metrics.afterSales += 1;
    if (status === 'RETURN_REQUESTED') metrics.returnRequested += 1;
    if (status === 'RETURN_APPROVED') metrics.returnApproved += 1;
    if (status === 'RETURN_SHIPPED') metrics.returnShipped += 1;
    if (status === 'RETURN_REFUNDING') metrics.returnRefunding += 1;
    if (isOrderRefunded(order)) metrics.refunded += 1;
    return metrics;
  }, {
    needsAction: 0,
    slaOverdue: 0,
    slaDueSoon: 0,
    missingTracking: 0,
    pendingShipment: 0,
    afterSales: 0,
    returnRequested: 0,
    returnApproved: 0,
    returnShipped: 0,
    returnRefunding: 0,
    refunded: 0,
  });
  const orderSummaryCards = [
    {
      key: 'needsAction',
      label: t('pages.adminOrders.needsAction'),
      value: orderSummary.NEEDS_ACTION ?? orderFallbackMetrics.needsAction,
      color: '#cf1322',
      filter: 'NEEDS_ACTION',
    },
    {
      key: 'slaOverdue',
      label: t('pages.adminOrders.slaOverdueCard'),
      value: orderSummary.SLA_OVERDUE ?? orderFallbackMetrics.slaOverdue,
      color: '#a8071a',
      filter: 'SLA_OVERDUE',
    },
    {
      key: 'slaDueSoon',
      label: t('pages.adminOrders.slaDueSoonCard'),
      value: orderSummary.SLA_DUE_SOON ?? orderFallbackMetrics.slaDueSoon,
      color: '#fa8c16',
      filter: 'SLA_DUE_SOON',
    },
    {
      key: 'missingTracking',
      label: t('pages.adminOrders.missingTrackingCard'),
      value: orderSummary.MISSING_TRACKING ?? orderFallbackMetrics.missingTracking,
      color: '#ad4e00',
      filter: 'MISSING_TRACKING',
    },
    {
      key: 'pendingShipment',
      label: t('status.PENDING_SHIPMENT'),
      value: orderSummary.PENDING_SHIPMENT ?? orderFallbackMetrics.pendingShipment,
      color: '#1677ff',
      filter: 'PENDING_SHIPMENT',
    },
    {
      key: 'afterSales',
      label: t('pages.adminDashboard.commercialReadiness.afterSales'),
      value: orderSummary.AFTER_SALES ?? orderFallbackMetrics.afterSales,
      color: '#cf1322',
      filter: 'AFTER_SALES',
    },
    {
      key: 'returnRequested',
      label: t('status.RETURN_REQUESTED'),
      value: orderSummary.RETURN_REQUESTED ?? orderFallbackMetrics.returnRequested,
      color: '#d48806',
      filter: 'RETURN_REQUESTED',
    },
    {
      key: 'returnApproved',
      label: t('pages.adminOrders.returnApproved'),
      value: orderSummary.RETURN_APPROVED ?? orderFallbackMetrics.returnApproved,
      color: '#1d39c4',
      filter: 'RETURN_APPROVED',
    },
    {
      key: 'returnShipped',
      label: t('status.RETURN_SHIPPED'),
      value: orderSummary.RETURN_SHIPPED ?? orderFallbackMetrics.returnShipped,
      color: '#08979c',
      filter: 'RETURN_SHIPPED',
    },
    {
      key: 'returnRefunding',
      label: t('pages.adminOrders.returnRefunding'),
      value: orderSummary.RETURN_REFUNDING ?? orderFallbackMetrics.returnRefunding,
      color: '#eb2f96',
      filter: 'RETURN_REFUNDING',
    },
    {
      key: 'refunding',
      label: t('status.REFUNDING'),
      value: orderSummary.REFUNDING ?? orderFallbackMetrics.returnRefunding,
      color: '#c41d7f',
      filter: 'REFUNDING',
    },
    {
      key: 'refunded',
      label: t('status.REFUNDED'),
      value: orderSummary.REFUNDED ?? orderFallbackMetrics.refunded,
      color: '#722ed1',
      filter: 'REFUNDED',
    },
  ];
  const specificQuickFilterLabels: Record<string, string> = {
    SLA_OVERDUE_PAYMENT: `${t('status.PENDING_PAYMENT')} · ${t('pages.adminOrders.slaOverdueCard')}`,
    SLA_OVERDUE_SHIPMENT: `${t('status.PENDING_SHIPMENT')} · ${t('pages.adminOrders.slaOverdueCard')}`,
    SLA_OVERDUE_RETURN_APPROVED: `${t('status.RETURN_APPROVED')} · ${t('pages.adminOrders.slaOverdueCard')}`,
    SLA_OVERDUE_RETURN_SHIPPED: `${t('status.RETURN_SHIPPED')} · ${t('pages.adminOrders.slaOverdueCard')}`,
  };
  const activeQuickFilterLabel = orderSummaryCards.find((item) => item.filter === quickFilter)?.label
    || (quickFilter ? specificQuickFilterLabels[quickFilter] : undefined);
  const afterSalesStatuses = ['AFTER_SALES', 'RETURN_REQUESTED', 'RETURN_APPROVED', 'RETURN_SHIPPED', 'RETURN_REFUNDING', 'RETURNED', 'REFUNDED', 'REFUNDING', 'SLA_OVERDUE_RETURN_APPROVED', 'SLA_OVERDUE_RETURN_SHIPPED'];
  const showAfterSalesQueueHint = afterSalesStatuses.includes(String(quickFilter || ''))
    || afterSalesStatuses.includes(String(filterStatus || ''));
  const afterSalesBreakdown = [
    {
      key: 'RETURN_REQUESTED',
      filter: 'RETURN_REQUESTED',
      label: t('status.RETURN_REQUESTED'),
      value: orderSummary.RETURN_REQUESTED ?? orderFallbackMetrics.returnRequested,
    },
    {
      key: 'RETURN_APPROVED',
      filter: 'RETURN_APPROVED',
      label: t('pages.adminOrders.returnApproved'),
      value: orderSummary.RETURN_APPROVED ?? orderFallbackMetrics.returnApproved,
    },
    {
      key: 'RETURN_SHIPPED',
      filter: 'RETURN_SHIPPED',
      label: t('status.RETURN_SHIPPED'),
      value: orderSummary.RETURN_SHIPPED ?? orderFallbackMetrics.returnShipped,
    },
    {
      key: 'RETURN_REFUNDING',
      filter: 'RETURN_REFUNDING',
      label: t('pages.adminOrders.returnRefunding'),
      value: orderSummary.RETURN_REFUNDING ?? orderFallbackMetrics.returnRefunding,
    },
  ];
  const prioritizeAfterSalesQueue = showAfterSalesQueueHint
    || String(quickFilter || '') === 'SLA_OVERDUE'
    || String(quickFilter || '') === 'SLA_DUE_SOON';
  const displayOrders = prioritizeAfterSalesQueue
    ? [...orders].sort((left, right) => {
      const leftSla = getOrderSla(left);
      const rightSla = getOrderSla(right);
      const leftUrgency = leftSla?.overdue ? 0 : leftSla?.dueSoon ? 1 : 2;
      const rightUrgency = rightSla?.overdue ? 0 : rightSla?.dueSoon ? 1 : 2;
      if (leftUrgency !== rightUrgency) return leftUrgency - rightUrgency;
      const statusDiff = getAfterSalesPriority(left) - getAfterSalesPriority(right);
      if (statusDiff !== 0) return statusDiff;
      const leftStart = Date.parse(String(getOrderSlaStart(left) || left.createdAt || '')) || 0;
      const rightStart = Date.parse(String(getOrderSlaStart(right) || right.createdAt || '')) || 0;
      return leftStart - rightStart;
    })
    : orders;
  const currentOrderStatusLabel = filterStatus ? formatOrderStatusLabel(filterStatus) : t('pages.adminOrders.allStatus');
  const currentOrderSearchLabel = searchText.trim() || normalizedSearchText || t('pages.adminOrders.searchPlaceholder');
  const currentInvoiceFilterLabel = invoiceFilter === 'REQUESTED'
    ? t('pages.adminOrders.invoiceFilterRequested')
    : invoiceFilter === 'NOT_REQUESTED'
      ? t('pages.adminOrders.invoiceFilterNotRequested')
      : t('pages.adminOrders.invoiceFilterAll');
  const activeOrderFilterLabel = [
    `${t('pages.adminOrders.filter')} ${currentOrderStatusLabel}`,
    invoiceFilter !== 'ALL' ? currentInvoiceFilterLabel : '',
    activeQuickFilterLabel ? t('pages.adminOrders.quickFilterActive', { filter: activeQuickFilterLabel }) : '',
    normalizedSearchText ? `${t('pages.adminOrders.searchPlaceholder')}: ${normalizedSearchText}` : '',
  ].filter(Boolean).join(', ');
  const orderStatusFilterLabel = `${t('pages.adminOrders.allStatus')}: ${currentOrderStatusLabel}`;
  const orderInvoiceFilterLabel = `${t('pages.adminOrders.invoiceFilterAll')}: ${currentInvoiceFilterLabel}`;
  const orderSearchInputLabel = `${t('pages.adminOrders.searchPlaceholder')}: ${currentOrderSearchLabel}`;
  const exportOrdersActionLabel = `${quickFilter || normalizedSearchText || invoiceFilter !== 'ALL' ? t('pages.adminOrders.exportVisibleOrders') : t('pages.adminOrders.exportOrders')}: ${activeOrderFilterLabel}`;
  const batchShipActionLabel = `${t('pages.adminOrders.batchShip')}: ${selectedVisibleShippableIds.length}`;
  const selectAllVisibleOrdersLabel = t('pages.adminOrders.selectAllVisibleOrders');
  const shippingOrderLabel = shippingOrder ? orderDisplayLabel(shippingOrder) : t('pages.adminOrders.title');
  const shippingSubmitActionLabel = `${t('pages.adminOrders.enterTracking')}: ${shippingOrderLabel}`;
  const shippingCarrierSelectLabel = `${t('pages.adminOrders.selectCarrier')}: ${shippingOrderLabel}`;
  const shippingTrackingInputLabel = `${t('pages.adminOrders.tracking')}: ${shippingOrderLabel}`;
  const autoPrintLabelActionLabel = `${t('pages.adminOrders.autoPrintLabel')}: ${shippingOrderLabel}`;
  const refundOrderLabel = refundOrder ? orderDisplayLabel(refundOrder) : t('pages.adminOrders.title');
  const refundSubmitActionLabel = `${t('pages.adminOrders.refundNow')}: ${refundOrderLabel}`;
  const refundReasonInputLabel = `${t('pages.adminOrders.refundReasonPlaceholder')}: ${refundOrderLabel}`;
  const manualRefundReferenceInputLabel = `${t('pages.adminOrders.manualRefundReferencePlaceholder')}: ${refundOrderLabel}`;
  const refundRestockActionLabel = `${t('pages.adminOrders.restockRefundItems')}: ${refundOrderLabel}`;
  const refundRestockBlocked = isRefundRestockBlocked(refundOrder?.status);
  const refundRestockRequired = !refundRestockBlocked && isRefundRestockRequired(refundOrder?.status);
  const refundRestockChecked = !refundRestockBlocked && (refundRestockRequired || refundRestock);
  const refundRestockStatusLabel = formatKnownStatusLabel(refundOrder?.status, ORDER_STATUS_LABEL_KEYS);
  const batchShipSubmitActionLabel = `${t('pages.adminOrders.batchShip')}: ${selectedVisibleShippableIds.length}`;
  const batchTrackingPrefixInputLabel = `${t('pages.adminOrders.trackingPrefix')}: ${selectedVisibleShippableIds.length}`;
  const batchCarrierSelectLabel = `${t('pages.adminOrders.selectCarrier')}: ${t('pages.adminOrders.batchShipOrders')}, ${selectedVisibleShippableIds.length}`;
  const transitionLabel = (currentStatus: string, nextStatus: string) => {
    if (currentStatus === 'PENDING_PAYMENT' && nextStatus === 'PENDING_SHIPMENT') {
      return t('pages.adminOrders.confirmPayment');
    }
    if (currentStatus === 'RETURN_REQUESTED' && nextStatus === 'RETURN_APPROVED') {
      return t('pages.adminOrders.approveReturn');
    }
    if (currentStatus === 'RETURN_REQUESTED' && nextStatus === 'COMPLETED') {
      return t('pages.adminOrders.rejectReturn');
    }
    if (currentStatus === 'RETURN_SHIPPED' && nextStatus === 'RETURNED') {
      return t('pages.adminOrders.confirmReturnReceivedAndRefund');
    }
    return formatOrderStatusLabel(nextStatus);
  };
  const showInitialOrderLoading = loading && !orderSnapshotLoaded;
  const orderSnapshotUnavailable = Boolean(orderLoadError) && !orderSnapshotLoaded;
  const canRenderOrderSnapshot = !showInitialOrderLoading && !orderSnapshotUnavailable;

  const openStatusConfirm = (
    record: Order,
    nextStatus: string,
    title: string,
    description: string,
    okText: string,
    actionLabel: string,
    danger?: boolean,
    allowRejectionReason?: boolean,
  ) => {
    setStatusConfirmReason('');
    setStatusConfirm({
      orderId: record.id,
      nextStatus,
      title,
      description,
      okText,
      actionLabel,
      danger,
      allowRejectionReason,
    });
  };

  const closeStatusConfirm = () => {
    if (statusConfirmLoading) return;
    setStatusConfirm(null);
    setStatusConfirmReason('');
  };

  const submitStatusConfirm = async () => {
    if (!statusConfirm) return;
    setStatusConfirmLoading(true);
    try {
      const rejectionReason = statusConfirm.allowRejectionReason ? statusConfirmReason.trim() : undefined;
      await handleStatusChange(statusConfirm.orderId, statusConfirm.nextStatus, rejectionReason);
      setStatusConfirm(null);
      setStatusConfirmReason('');
    } finally {
      setStatusConfirmLoading(false);
    }
  };

  const confirmStatusChange = (record: Order, nextStatus: string) => {
    if (orderActionDisabled) {
      message.warning(orderActionUnavailableMessage);
      return;
    }
    if (!canApplyOrderTransition(record, nextStatus)) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    const orderStatusActionLabel = `${transitionLabel(record.status, nextStatus)}: ${orderDisplayLabel(record)}`;
    if (record.status === 'PENDING_PAYMENT' && nextStatus === 'PENDING_SHIPMENT') {
      openStatusConfirm(
        record,
        nextStatus,
        t('pages.adminOrders.confirmPaymentTitle'),
        t('pages.adminOrders.confirmPaymentContent'),
        t('pages.adminOrders.confirmPayment'),
        orderStatusActionLabel,
      );
      return;
    }
    if (record.status === 'RETURN_REQUESTED' && nextStatus === 'RETURN_APPROVED') {
      openStatusConfirm(
        record,
        nextStatus,
        t('pages.adminOrders.confirmApproveReturnTitle'),
        t('pages.adminOrders.confirmApproveReturnContent'),
        t('pages.adminOrders.approveReturn'),
        orderStatusActionLabel,
      );
      return;
    }
    if (record.status === 'RETURN_REQUESTED' && nextStatus === 'COMPLETED') {
      openStatusConfirm(
        record,
        nextStatus,
        t('pages.adminOrders.confirmRejectReturnTitle'),
        t('pages.adminOrders.confirmRejectReturnContent'),
        t('pages.adminOrders.rejectReturn'),
        orderStatusActionLabel,
        true,
        true,
      );
      return;
    }
    if (record.status === 'RETURN_SHIPPED' && nextStatus === 'RETURNED') {
      openStatusConfirm(
        record,
        nextStatus,
        t('pages.adminOrders.confirmReturnRefundTitle'),
        t('pages.adminOrders.confirmReturnRefundContent'),
        t('pages.adminOrders.confirmReturnReceivedAndRefund'),
        orderStatusActionLabel,
      );
      return;
    }
    openStatusConfirm(
      record,
      nextStatus,
      t('pages.adminOrders.statusChangeConfirmTitle'),
      t('pages.adminOrders.statusChangeConfirmContent', {
        order: orderDisplayLabel(record),
        customer: orderCustomerLabel(record),
        amount: formatMoney(record.totalAmount),
        from: formatOrderStatusLabel(record.status),
        to: formatOrderStatusLabel(nextStatus),
      }),
      transitionLabel(record.status, nextStatus),
      orderStatusActionLabel,
      nextStatus === 'CANCELLED',
    );
  };
  const runPrimaryNextAction = (order: Order) => {
    const status = normalizeStatusCode(order.status);
    if (status === 'PENDING_SHIPMENT' && canFulfillOrders) {
      setShippingOrder(order);
      setTrackingNumber(order.trackingNumber || '');
      setTrackingCarrierCode(order.trackingCarrierCode);
      return;
    }
    if (status === 'RETURN_REQUESTED') {
      const transitions = (orderValidTransitions[order.status] || []).filter((next) => canApplyOrderTransition(order, next));
      const approveStatus = transitions.find((next) => normalizeStatusCode(next) === 'RETURN_APPROVED');
      if (approveStatus) {
        confirmStatusChange(order, approveStatus);
        return;
      }
    }
    if ((status === 'RETURN_SHIPPED' || status === 'RETURN_REFUNDING') && canRefundOrders && canRefundOrder(order)) {
      void openRefundModal(order);
      return;
    }
    if (status === 'RETURN_REFUNDING' || status === 'REFUNDED' || status === 'RETURN_APPROVED' || status === 'SHIPPED' || status === 'PENDING_PAYMENT') {
      void handleViewItems(order);
      return;
    }
    void handleViewItems(order);
  };

  const primaryNextActionLabel = (order: Order) => {
    const status = normalizeStatusCode(order.status);
    if (status === 'PENDING_SHIPMENT') return t('pages.adminOrders.nextActionShipCta');
    if (status === 'RETURN_REQUESTED') return t('pages.adminOrders.nextActionReviewCta');
    if (status === 'RETURN_SHIPPED') return t('pages.adminOrders.nextActionRefundCta');
    if (status === 'RETURN_REFUNDING') return t('pages.adminOrders.nextActionRefundFollowCta');
    if (status === 'RETURN_APPROVED') return t('pages.adminOrders.nextActionInspectCta');
    return t('pages.adminOrders.items');
  };

  const canRunPrimaryNextAction = (order: Order) => {
    const status = normalizeStatusCode(order.status);
    if (orderActionDisabled) return false;
    if (status === 'PENDING_SHIPMENT') return canFulfillOrders;
    if (status === 'RETURN_REQUESTED') {
      return (orderValidTransitions[order.status] || []).some((next) => canApplyOrderTransition(order, next) && normalizeStatusCode(next) === 'RETURN_APPROVED');
    }
    if (status === 'RETURN_SHIPPED') return canRefundOrders && canRefundOrder(order);
    return true;
  };

  const renderNextAction = (order: Order) => {
    const action = orderNextActionByStatus[order.status] || orderNextActionByStatus.COMPLETED;
    const sla = getOrderSla(order);
    const ctaLabel = `${primaryNextActionLabel(order)}: ${orderDisplayLabel(order)}`;
    return (
      <div className={`order-management-page__nextAction order-management-page__nextAction--${action.tone}`}>
        <ShopTypography.Text strong>{t(action.titleKey)}</ShopTypography.Text>
        <ShopTypography.Text type="secondary">{t(action.textKey)}</ShopTypography.Text>
        {sla ? (
          <ShopTag color={sla.overdue ? 'red' : sla.dueSoon ? 'orange' : 'green'} className="order-management-page__slaTag">
            {sla.label}
          </ShopTag>
        ) : null}
        {canRunPrimaryNextAction(order) ? (
          <ShopButton
            size="small"
            type={action.tone === 'urgent' || action.tone === 'warning' ? 'primary' : 'default'}
            danger={normalizeStatusCode(order.status) === 'RETURN_SHIPPED'}
            className="order-management-page__nextActionCta"
            aria-label={ctaLabel}
            title={ctaLabel}
            onClick={() => runPrimaryNextAction(order)}
          >
            {primaryNextActionLabel(order)}
          </ShopButton>
        ) : null}
      </div>
    );
  };

  const renderCustomer = (order: Order) => {
    const isGuest = order.customerType === 'GUEST' || order.guestOrder;
    const displayName = orderCustomerLabel(order);
    return (
      <ShopSpace direction="vertical" size={2} className="order-management-page__compactStack order-management-page__customerStack">
        <ShopSpace size={4} wrap>
          <ShopTypography.Text strong>{displayName}</ShopTypography.Text>
          <ShopTag color={isGuest ? 'purple' : 'blue'}>
            {isGuest ? t('pages.adminOrders.guestCustomer') : t('pages.adminOrders.registeredCustomer')}
          </ShopTag>
        </ShopSpace>
        {order.customerEmail ? <ShopTypography.Text type="secondary">{order.customerEmail}</ShopTypography.Text> : null}
        {order.customerPhone ? <ShopTypography.Text type="secondary">{order.customerPhone}</ShopTypography.Text> : null}
        {order.userId ? <ShopTypography.Text type="secondary">{t('common.id')} {order.userId}</ShopTypography.Text> : null}
      </ShopSpace>
    );
  };

  const columns = [
    { title: t('pages.adminOrders.orderId'), dataIndex: 'id', key: 'id', width: 76, onCell: () => evidenceCell(t('pages.adminOrders.orderId')) },
    {
      title: t('pages.adminOrders.customer'),
      key: 'customer',
      width: 190,
      onCell: () => evidenceCell(t('pages.adminOrders.customer')),
      render: (_: unknown, record: Order) => renderCustomer(record),
    },
    {
      title: t('common.amount'),
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      width: 136,
      onCell: () => evidenceCell(t('common.amount')),
      render: (v: number, record: Order) => (
        <ShopSpace direction="vertical" size={2} className="order-management-page__compactStack">
          <span className="order-management-page__amount commerce-money">{formatMoney(v)}</span>
          {isOrderPartiallyRefunded(record) ? (
            <>
              <ShopTag color="orange" className="order-management-page__partialRefundTag">
                {t('pages.adminOrders.partiallyRefundedBadge')}
              </ShopTag>
              <ShopTypography.Text type="secondary" className="order-management-page__partialRefundHint">
                {t('pages.adminOrders.partiallyRefundedAmount', {
                  refunded: formatMoney(Number(record.refundedAmount || 0)),
                  total: formatMoney(Number(record.totalAmount || 0)),
                })}
              </ShopTypography.Text>
            </>
          ) : null}
        </ShopSpace>
      ),
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      width: 112,
      onCell: () => evidenceCell(t('common.status')),
      render: (s: string) => <ShopTag color={getOrderStatusColor(s)}>{formatOrderStatusLabel(s)}</ShopTag>,
    },
    {
      title: t('pages.adminOrders.nextAction'),
      key: 'nextAction',
      width: 170,
      onCell: () => evidenceCell(t('pages.adminOrders.nextAction')),
      render: (_: unknown, record: Order) => renderNextAction(record),
    },
    {
      title: t('pages.adminOrders.returnInfo'),
      key: 'returnInfo',
      width: 180,
      onCell: () => evidenceCell(t('pages.adminOrders.returnInfo')),
      render: (_: unknown, record: Order) => (
        <ShopSpace direction="vertical" size={2} className="order-management-page__compactStack">
          <ShopTypography.Text>{record.returnReason || '-'}</ShopTypography.Text>
          {record.returnTrackingNumber ? (
            <ShopTypography.Text type="secondary">{record.returnTrackingNumber}</ShopTypography.Text>
          ) : null}
          {record.refundedAt ? (
            <ShopTypography.Text type="secondary">{new Date(record.refundedAt).toLocaleString(dateLocale)}</ShopTypography.Text>
          ) : null}
        </ShopSpace>
      ),
    },
    {
      title: t('pages.adminOrders.address'),
      dataIndex: 'shippingAddress',
      key: 'shippingAddress',
      width: 220,
      onCell: () => evidenceCell(t('pages.adminOrders.address')),
      render: (_: string, record: Order) => (
        <ShopSpace direction="vertical" size={0} className="order-management-page__compactStack">
          {orderRecipientLine(record) ? <ShopTypography.Text strong>{orderRecipientLine(record)}</ShopTypography.Text> : null}
          <span className="order-management-page__addressText">{record.shippingAddress || '-'}</span>
          {record.customerNote?.trim() ? (
            <span className="order-management-page__addressNote" title={record.customerNote.trim()}>
              <strong>{t('pages.adminOrders.customerNote')}:</strong> {record.customerNote.trim()}
            </span>
          ) : null}
          {record.contactEmail ? <ShopTypography.Text type="secondary">{record.contactEmail}</ShopTypography.Text> : null}
        </ShopSpace>
      ),
    },
    {
      title: t('pages.adminOrders.paymentMethod'),
      dataIndex: 'paymentMethod',
      key: 'paymentMethod',
      width: 92,
      onCell: () => evidenceCell(t('pages.adminOrders.paymentMethod')),
      render: (v: string) => (v ? paymentMethodLabel(v, t) : '-'),
    },
    {
      title: t('pages.adminOrders.tracking'),
      dataIndex: 'trackingNumber',
      key: 'trackingNumber',
      width: 150,
      onCell: () => evidenceCell(t('pages.adminOrders.tracking')),
      render: (v: string, record: Order) => {
        if (!v) return '-';
        const orderLabel = orderDisplayLabel(record);
        const trackActionLabel = `${t('pages.adminOrders.track')}: ${orderLabel} / ${v}`;
        const printActionLabel = `${t('pages.adminOrders.printLabel')}: ${orderLabel}`;
        return (
          <ShopSpace direction="vertical" size={0} className="order-management-page__compactStack">
            <span className="order-management-page__trackingText">{v}</span>
            {record.trackingCarrierName ? <ShopTypography.Text type="secondary">{record.trackingCarrierName}</ShopTypography.Text> : null}
            <ShopSpace size={8}>
              <ShopButton size="small" type="link" className="order-management-page__linkButton" aria-label={trackActionLabel} title={trackActionLabel} onClick={() => handleTrackShipment(v, record.trackingCarrierCode, record.id)}>{t('pages.adminOrders.track')}</ShopButton>
              <ShopButton size="small" type="link" className="order-management-page__linkButton" aria-label={printActionLabel} title={printActionLabel} onClick={() => printShippingLabel(record)}>{t('pages.adminOrders.printLabel')}</ShopButton>
            </ShopSpace>
          </ShopSpace>
        );
      },
    },
    {
      title: t('pages.adminOrders.createdAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 145,
      onCell: () => evidenceCell(t('pages.adminOrders.createdAt')),
      render: (v: string) => v ? new Date(v).toLocaleString(dateLocale) : '-',
    },
    {
      title: t('common.actions'),
      key: 'action',
      width: 180,
      onCell: () => evidenceCell(t('common.actions')),
      render: (_: unknown, record: Order) => {
        const orderLabel = orderDisplayLabel(record);
        const transitions = orderValidTransitions[record.status] || [];
        const allowedTransitions = transitions.filter((status) => canApplyOrderTransition(record, status));
        const statusUpdating = statusUpdatingIds.includes(record.id);
        const itemsActionLabel = `${t('pages.adminOrders.items')}: ${orderLabel}`;
        const changeStatusActionLabel = `${t('pages.adminOrders.changeStatus')}: ${orderLabel}`;
        const refundActionLabel = `${t('pages.adminOrders.refundNow')}: ${orderLabel}`;
        return (
          <ShopSpace wrap size={[6, 6]} className="order-management-page__actions">
            <ShopButton size="small" aria-label={itemsActionLabel} title={itemsActionLabel} onClick={() => handleViewItems(record)}>
              {t('pages.adminOrders.items')}
            </ShopButton>
            {transitions.length === 0 ? (
              <span className="order-management-page__completed">{t('common.completed')}</span>
            ) : allowedTransitions.length > 0 ? (
              <ShopSelect
                size="small"
                value={undefined}
                className="order-management-page__transitionSelect" popupClassName="shop-mobile-popup-layer"
                loading={statusUpdating}
                disabled={statusUpdating || orderActionDisabled}
                placeholder={t('pages.adminOrders.changeStatus')}
                ariaLabel={changeStatusActionLabel}
                title={changeStatusActionLabel}
                onChange={(val) => {
                  if (!val) return;
                  if (val === 'SHIPPED') {
                    setShippingOrder(record);
                    setTrackingNumber(record.trackingNumber || '');
                    setTrackingCarrierCode(record.trackingCarrierCode);
                    return;
                  }
                  if (val === 'RETURNED' && canRefundOrder(record)) {
                    void openRefundModal(record);
                    return;
                  }
                  confirmStatusChange(record, val);
                }}
                options={allowedTransitions.map((s) => ({
                  value: s,
                  label: transitionLabel(record.status, s),
                }))}
              />
            ) : null}
            {canRefundOrders && canRefundOrder(record) ? (
              <ShopButton size="small" danger disabled={orderActionDisabled} aria-label={refundActionLabel} title={refundActionLabel} onClick={() => openRefundModal(record)}>
                {t('pages.adminOrders.refundNow')}
              </ShopButton>
            ) : null}
          </ShopSpace>
        );
      },
    },
  ];

  return (
    <div className="order-management-page">
      <Title level={4}>{t('pages.adminOrders.title')}</Title>
      {permissionsError ? (
        <ShopAlert
          className="order-management-page__alert"
          type="warning"
          showIcon
          message={t('common.permissionsLoadWarning')}
          action={(
            <ShopButton size="small" onClick={() => { void reloadPermissions(); }}>
              {t('common.retryPermissions')}
            </ShopButton>
          )}
        />
      ) : null}
      <ShopDivider />
      {orderLoadError && orderSnapshotLoaded ? (
        <ShopAlert
          className="order-management-page__alert"
          type="warning"
          showIcon
          message={orderLoadError}
          description={t('pages.adminOrders.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-orders-stale-recovery="true">
              <ShopButton
                size="small"
                type="primary"
                onClick={() => fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page: orderPage.page, size: orderPage.size })}
                loading={loading}
              >
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>
                {t('pages.adminDashboard.title')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/system')}>
                {t('pages.adminDashboard.paymentReturnOps.providerReadinessAction')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/support')}>
                {t('adminLayout.support')}
              </ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {orderLoadError && !orderSnapshotLoaded ? (
        <div className="order-management-page__error" data-admin-orders-load-recovery="true">
          <PageError
            title={t('pages.adminOrders.fetchFailed')}
            description={orderLoadError}
            actions={[
              {
                key: 'retry',
                label: t('common.retry'),
                onClick: () => {
                  void fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page: orderPage.page, size: orderPage.size });
                },
                type: 'primary',
              },
              {
                key: 'dashboard',
                label: t('pages.adminDashboard.title'),
                onClick: () => navigate('/admin'),
                type: 'default',
              },
              {
                key: 'system',
                label: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'),
                onClick: () => navigate('/admin/system'),
                type: 'default',
              },
              {
                key: 'support',
                label: t('adminLayout.support'),
                onClick: () => navigate('/admin/support'),
                type: 'default',
              },
            ]}
          />
        </div>
      ) : null}

      {showInitialOrderLoading ? (
        <ShopCard
          className="order-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderOrderSnapshot ? (
        <>
          <div className="order-management-page__summaryGrid">
            {orderSummaryCards.map((item) => (
              <button
                key={item.key}
                type="button"
                className={quickFilter === item.filter ? 'order-management-page__summaryCard order-management-page__summaryCard--active' : 'order-management-page__summaryCard'}
                aria-pressed={quickFilter === item.filter}
                aria-label={`${item.label}: ${item.value}`}
                title={`${item.label}: ${item.value}`}
                disabled={orderActionDisabled}
                onClick={() => handleQuickFilterChange(item.filter)}
              >
                <span>{item.label}</span>
                <strong style={{ color: item.color }}>{item.value}</strong>
              </button>
            ))}
          </div>
          {showAfterSalesQueueHint ? (
            <div className="order-management-page__afterSalesPanel">
              <ShopAlert
                className="order-management-page__alert order-management-page__afterSalesHint"
                type="info"
                showIcon
                message={t('pages.adminOrders.afterSalesQueueHint')}
                description={t('pages.adminOrders.afterSalesQueuePriorityHint')}
              />
              <div className="order-management-page__afterSalesBreakdown" role="group" aria-label={t('pages.adminOrders.afterSalesBreakdownLabel')}>
                {afterSalesBreakdown.map((item) => {
                  const active = quickFilter === item.filter || filterStatus === item.filter;
                  const label = `${item.label}: ${item.value}`;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={active
                        ? 'order-management-page__afterSalesChip order-management-page__afterSalesChip--active'
                        : 'order-management-page__afterSalesChip'}
                      aria-pressed={active}
                      aria-label={label}
                      title={label}
                      disabled={orderActionDisabled}
                      onClick={() => handleQuickFilterChange(item.filter)}
                    >
                      <span>{item.label}</span>
                      <strong>{item.value}</strong>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <ShopCard className="order-management-page__toolbar">
            <ShopSpace wrap>
              <span>{t('pages.adminOrders.filter')}</span>
              <div role="group" aria-label={orderStatusFilterLabel} title={orderStatusFilterLabel}>
                <ShopSelect
                  allowClear
                  placeholder={t('pages.adminOrders.allStatus')}
                  className="order-management-page__statusFilter" popupClassName="shop-mobile-popup-layer"
                  value={filterStatus}
                  onChange={(value) => handleStatusFilterChange(value || undefined)}
                  disabled={orderActionDisabled}
                  options={[
                    { value: 'PENDING_PAYMENT', label: t('status.PENDING_PAYMENT') },
                    { value: 'PENDING_SHIPMENT', label: t('status.PENDING_SHIPMENT') },
                    { value: 'SHIPPED', label: t('status.SHIPPED') },
                    { value: 'COMPLETED', label: t('status.COMPLETED') },
                    { value: 'RETURN_REQUESTED', label: t('status.RETURN_REQUESTED') },
                    { value: 'RETURN_APPROVED', label: t('status.RETURN_APPROVED') },
                    { value: 'RETURN_SHIPPED', label: t('status.RETURN_SHIPPED') },
                    { value: 'RETURN_REFUNDING', label: t('status.RETURN_REFUNDING') },
                    { value: 'RETURNED', label: t('status.RETURNED') },
                    { value: 'REFUNDED', label: t('status.REFUNDED') },
                    { value: 'CANCELLED', label: t('status.CANCELLED') },
                  ]}
                />
              </div>
              <div role="group" aria-label={orderInvoiceFilterLabel} title={orderInvoiceFilterLabel}>
                <ShopSelect
                  className="order-management-page__invoiceFilter"
                  popupClassName="shop-mobile-popup-layer"
                  value={invoiceFilter}
                  ariaLabel={orderInvoiceFilterLabel}
                  title={orderInvoiceFilterLabel}
                  onChange={(value) => {
                    const nextValue: InvoiceFilterValue = value === 'REQUESTED' || value === 'NOT_REQUESTED' ? value : 'ALL';
                    handleInvoiceFilterChange(nextValue);
                  }}
                  disabled={orderActionDisabled}
                  options={[
                    { value: 'ALL', label: t('pages.adminOrders.invoiceFilterAll') },
                    { value: 'REQUESTED', label: t('pages.adminOrders.invoiceFilterRequested') },
                    { value: 'NOT_REQUESTED', label: t('pages.adminOrders.invoiceFilterNotRequested') },
                  ]}
                />
              </div>
              <ShopSearchField
                allowClear
                value={searchText}
                maxLength={120}
                onChange={(value) => setSearchText(value.slice(0, 120))}
                onSearch={(value) => setSearchText(value.slice(0, 120))}
                placeholder={t('pages.adminOrders.searchPlaceholder')}
                className="order-management-page__searchInput"
                disabled={orderActionDisabled}
                ariaLabel={orderSearchInputLabel}
                title={orderSearchInputLabel}
                submitLabel={orderSearchInputLabel}
              />
              {canExportOrders ? (
                <ShopButton icon={<ShopIcon path={SI.download}  />} loading={exporting} disabled={orderActionDisabled} aria-label={exportOrdersActionLabel} title={exportOrdersActionLabel} onClick={handleExport}>
                  {quickFilter || normalizedSearchText || invoiceFilter !== 'ALL' ? t('pages.adminOrders.exportVisibleOrders') : t('pages.adminOrders.exportOrders')}
                </ShopButton>
              ) : null}
              {selectedVisibleOrders.length > 0 ? (
                <ShopButton
                  icon={<ShopIcon path={SI.printer} />}
                  disabled={orderActionDisabled}
                  data-testid="admin-order-print-packing-slips-btn"
                  aria-label={t('pages.adminOrders.printPackingSlips', { count: selectedVisibleOrders.length })}
                  title={t('pages.adminOrders.printPackingSlips', { count: selectedVisibleOrders.length })}
                  onClick={() => { void openPackingSlipsModal(); }}
                >
                  {t('pages.adminOrders.printPackingSlips', { count: selectedVisibleOrders.length })}
                </ShopButton>
              ) : null}
              {canFulfillOrders ? (
                <>
                  <ShopButton
                    type="primary"
                    disabled={orderActionDisabled || selectedVisibleShippableIds.length === 0}
                    aria-label={batchShipActionLabel}
                    title={batchShipActionLabel}
                    onClick={() => setBatchShipOpen(true)}
                  >
                    {t('pages.adminOrders.batchShip')}
                  </ShopButton>
                  <ShopButton
                    icon={<ShopIcon path={SI.upload} />}
                    disabled={orderActionDisabled}
                    aria-label={t('pages.adminOrders.csvShipButton')}
                    title={t('pages.adminOrders.csvShipButton')}
                    onClick={openCsvShipModal}
                  >
                    {t('pages.adminOrders.csvShipButton')}
                  </ShopButton>
                </>
              ) : null}
              {activeQuickFilterLabel ? (
                <ShopTag
                  closable={!orderActionDisabled}
                  color="orange"
                  onClose={(event) => {
                    event.preventDefault();
                    if (!orderActionDisabled) {
                      handleQuickFilterChange();
                    }
                  }}
                >
                  {t('pages.adminOrders.quickFilterActive', { filter: activeQuickFilterLabel })}
                </ShopTag>
              ) : null}
              <ShopTag color="blue">
                {t('pages.adminOrders.total', { count: orderPage.total })} | {orderPage.totalPages ? `${orderPage.page}/${orderPage.totalPages}` : '0/0'}
              </ShopTag>
            </ShopSpace>
          </ShopCard>
          <div className="order-management-page__table">
            <Table
              className="shop-admin-selection-table order-management-page__mobileCardTable"
              columns={columns}
              dataSource={displayOrders}
              rowKey="id"
              rowSelection={{
                columnWidth: 56,
                columnTitle: (checkboxNode) => labelTableSelectionCheckbox(checkboxNode, selectAllVisibleOrdersLabel),
                selectedRowKeys: selectedOrderIds,
                onChange: setSelectedOrderIds,
                getCheckboxProps: (record) => ({
                  disabled: orderActionDisabled,
                  'aria-label': t('pages.adminOrders.selectOrderRow', { order: orderDisplayLabel(record) }),
                  title: t('pages.adminOrders.selectOrderRow', { order: orderDisplayLabel(record) }),
                }),
              }}
              loading={loading}
              pagination={{
                current: orderPage.page,
                pageSize: orderPage.size,
                total: orderPage.total,
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50, 100],
                showTotal: (total) => t('pages.adminOrders.total', { count: total }),
                itemRender: orderPaginationItemRender,
                onChange: (page, size) => fetchOrders({ status: filterStatus, quick: quickFilter, search: debouncedSearchText, invoiceRequested: invoiceRequestedParam, page, size }),
              }}
              bordered
              size="middle"
              scroll={{ x: 1740 }}
              tableLayout="fixed"
            />
          </div>
        </>
      ) : null}
      <ShopModal
        title={t('pages.adminOrders.enterTracking')}
        open={!!shippingOrder}
        className="profile-mobile-safe-modal order-management-page__shippingModal"
        confirmLoading={shipping}
        okText={t('pages.adminOrders.enterTracking')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: !canFulfillOrders || orderActionDisabled, 'aria-label': shippingSubmitActionLabel, title: shippingSubmitActionLabel }}
        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${shippingSubmitActionLabel}`, title: `${t('common.cancel')}: ${shippingSubmitActionLabel}` }}
        onOk={handleShip}
        onClose={closeShippingModal}
      >
        <ShopSpace direction="vertical" className="order-management-page__modalStack">
          <ShopSelect
            allowClear
            showSearch
            value={trackingCarrierCode}
            onChange={setTrackingCarrierCode}
            disabled={orderActionDisabled}
            placeholder={t('pages.adminOrders.selectCarrier')}
            options={carrierOptions}
            className="order-management-page__carrierSelect"
            popupClassName="shop-mobile-popup-layer order-management-page__carrierPopup"
            ariaLabel={shippingCarrierSelectLabel}
            title={shippingCarrierSelectLabel}
          />
          <ShopInput
            value={trackingNumber}
            onChange={(e) => setTrackingNumber(e.target.value)}
            disabled={orderActionDisabled}
            placeholder={t('pages.adminOrders.tracking')}
            maxLength={100}
            aria-label={shippingTrackingInputLabel}
            title={shippingTrackingInputLabel}
          />
          <ShopCheckbox checked={autoPrintLabel} disabled={orderActionDisabled} aria-label={autoPrintLabelActionLabel} title={autoPrintLabelActionLabel} onChange={(e) => setAutoPrintLabel(e.target.checked)}>
            {t('pages.adminOrders.autoPrintLabel')}
          </ShopCheckbox>
        </ShopSpace>
      </ShopModal>
      <ShopModal
        title={t('pages.adminOrders.refundNow')}
        open={!!refundOrder}
        className="profile-mobile-safe-modal order-management-page__refundModal"
        confirmLoading={refunding}
        okText={t('pages.adminOrders.refundNow')}
        okButtonProps={{
          danger: true,
          disabled: !canRefundOrders || orderActionDisabled || !refundReason.trim() || !refundConfirmed || refundBlocked,
          'aria-label': refundSubmitActionLabel,
          title: refundSubmitActionLabel,
        }}
        cancelText={t('common.cancel')}
        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${refundSubmitActionLabel}`, title: `${t('common.cancel')}: ${refundSubmitActionLabel}` }}
        onOk={handleRefundOrder}
        onClose={closeRefundModal}
      >
        <ShopSpace direction="vertical" className="order-management-page__modalStack">
          <ShopTypography.Text type="secondary">
            {t('pages.adminOrders.refundConfirmHint', {
              orderNo: refundOrder?.orderNo || refundOrder?.id || '',
              amount: refundDisplayAmount,
            })}
          </ShopTypography.Text>
          {refundOrder ? (
            <div className="order-management-page__refundAmountBar" data-testid="admin-order-refund-amount-section">
              {refundLoadFailed ? (
                <div role="alert">
                  <ShopTypography.Text type="danger">{t('pages.adminOrders.refundLoadFailed')}</ShopTypography.Text>
                  <ShopButton size="small" onClick={() => openRefundModal(refundOrder)}>{t('common.retry')}</ShopButton>
                </div>
              ) : null}
              {requestedReturn ? (
                <div className="order-management-page__returnLines">
                  <strong>{t('pages.adminOrders.requestedReturnItems')}</strong>
                  {requestedReturn.lineBreakdown.filter(line => line.requestedQty > 0).map(line => (
                    <div key={line.orderItemId}>
                      <span>{line.productName} ({line.requestedQty}/{line.maxReturnableQty})</span>
                      <span className="commerce-money">{formatBaseMxnAmount(line.estimatedLineRefund)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {missingSettlement && !refundPaymentsLoading && !refundLoadFailed ? (
                <ShopAlert type="warning" role="alert" showIcon message={t('pages.adminOrders.refundVerifySettlement')} />
              ) : null}
              {verifiedSettlement ? (
                <div className="order-management-page__returnLines" data-refund-settlement>
                  <div><span>{t('pages.adminOrders.refundOrderTotal')}</span><strong>{formatBaseMxnAmount(refundOrder.totalAmount)}</strong></div>
                  <div><span>{t('pages.adminOrders.refundCollected')}</span><strong>{formatBaseMxnAmount(verifiedSettlement.amount)}</strong></div>
                </div>
              ) : null}
              {!missingSettlement && <div className="order-management-page__refundCumulative">
                <span>{t('pages.adminOrders.refundedAmount')}:</span>
                <strong className="commerce-money">{formatBaseMxnAmount(refundOrderCumulativeRefunded)}</strong>
              </div>}
              {!missingSettlement && <div className="order-management-page__partialRefundField">
                <label className="order-management-page__partialRefundLabel" htmlFor="admin-order-partial-refund-amount">
                  {t('pages.adminOrders.partialRefundBaseCurrencyLabel')}
                </label>
                <ShopInput
                  id="admin-order-partial-refund-amount"
                  value={refundAmountText}
                  onChange={(event) => {
                    setRefundAmountText(event.target.value);
                    setRefundConfirmed(false);
                  }}
                  disabled={orderActionDisabled || refundPaymentsLoading || refundLoadFailed}
                  inputMode="decimal"
                  aria-invalid={invalidRefundAmount}
                  aria-describedby="refund-amount-guidance"
                  status={invalidRefundAmount ? 'error' : ''}
                  prefix={BASE_CURRENCY}
                  placeholder={`${refundLimit.toFixed(2)} ${BASE_CURRENCY}`}
                  aria-label={partialReturn ? t('pages.adminOrders.partialRefundBaseCurrencyLabel') : t('pages.adminOrders.partialRefundAmount')}
                />
                <div id="refund-amount-guidance">
                  <ShopTypography.Text type="secondary" className="order-management-page__partialRefundCurrencyHint">
                    {refundPaymentsLoading ? t('common.loading') : refundLoadFailed ? null : (
                      partialReturn ? t('pages.adminOrders.returnRefundLimit', { remaining: refundLimit.toFixed(2) })
                        : t('pages.adminOrders.partialRefundBaseCurrencyHint', { remaining: refundOrderRemainingAmount.toFixed(2) })
                    )}
                  </ShopTypography.Text>
                  {invalidRefundAmount ? <div role="alert"><ShopTypography.Text type="danger">
                    {t(refundOrderRemainingAmount === 0 ? 'pages.adminOrders.refundExhausted' : 'pages.adminOrders.invalidRefundAmount')}
                  </ShopTypography.Text></div> : null}
                </div>
              </div>}
            </div>
          ) : null}
          {refundOrderReturnImages.length > 0 ? (
            <div className="order-management-page__returnEvidenceCard">
              <ShopTypography.Text strong className="order-management-page__returnEvidenceLabel">
                {t('pages.adminOrders.returnEvidencePhotos')}
              </ShopTypography.Text>
              <div className="order-management-page__returnEvidenceGrid">
                {refundOrderReturnImages.map((imageUrl, index) => {
                  const photoAlt = `${t('pages.adminOrders.returnEvidencePhotos')} #${index + 1}`;
                  return (
                    <ReturnEvidenceImage
                      key={`refund-return-photo-${index}`}
                      src={imageUrl}
                      alt={photoAlt}
                      size="sm"
                      className="order-management-page__returnPhotoBtn"
                      onClick={() => {
                        if (imageUrl) {
                          setPreviewReturnPhoto({ src: imageUrl, alt: photoAlt });
                        }
                      }}
                    />
                  );
                })}
              </div>
            </div>
          ) : null}
          <ShopTextArea
            value={refundReason}
            onChange={(event) => setRefundReason(event.target.value)}
            disabled={orderActionDisabled}
            placeholder={t('pages.adminOrders.refundReasonPlaceholder')}
            maxLength={500}
            showCount
            rows={4}
            status={!refundReason.trim() ? 'error' : ''}
            aria-label={refundReasonInputLabel}
            title={refundReasonInputLabel}
          />
          <div className="order-management-page__refundReasonPresets" role="group" aria-label={t('pages.adminOrders.refundReasonPresetsLabel')}>
            <ShopTypography.Text type="secondary">{t('pages.adminOrders.refundReasonPresetsLabel')}</ShopTypography.Text>
            <ShopSpace wrap size={[8, 8]}>
              {REFUND_REASON_PRESET_KEYS.map((presetKey) => {
                const presetLabel = t(`pages.adminOrders.refundReasonPresets.${presetKey}`);
                const selected = refundReason.trim() === presetLabel;
                const presetActionLabel = `${t('pages.adminOrders.refundReasonPresetsLabel')}: ${presetLabel}`;
                return (
                  <ShopButton
                    key={presetKey}
                    size="small"
                    type={selected ? 'primary' : 'default'}
                    disabled={orderActionDisabled}
                    aria-label={presetActionLabel}
                    title={presetActionLabel}
                    aria-pressed={selected}
                    onClick={() => setRefundReason(presetLabel)}
                  >
                    {presetLabel}
                  </ShopButton>
                );
              })}
            </ShopSpace>
          </div>
          <ShopCheckbox
            checked={refundConfirmed}
            disabled={orderActionDisabled || refundBlocked}
            aria-label={t('pages.adminOrders.refundConfirmAcknowledge', {
              orderNo: refundOrder?.orderNo || refundOrder?.id || '',
              amount: refundDisplayAmount,
            })}
            onChange={(event) => setRefundConfirmed(event.target.checked)}
          >
            {t('pages.adminOrders.refundConfirmAcknowledge', {
              orderNo: refundOrder?.orderNo || refundOrder?.id || '',
              amount: refundDisplayAmount,
            })}
          </ShopCheckbox>
          <ShopInput
            value={manualRefundReference}
            onChange={(event) => {
              setManualRefundReference(event.target.value);
              setRefundConfirmed(false);
            }}
            disabled={orderActionDisabled}
            placeholder={t('pages.adminOrders.manualRefundReferencePlaceholder')}
            maxLength={128}
            allowClear
            aria-label={manualRefundReferenceInputLabel}
            status={invalidManualReference ? 'error' : ''}
            aria-invalid={invalidManualReference}
            aria-describedby={invalidManualReference ? 'refund-reference-error' : undefined}
            title={manualRefundReferenceInputLabel}
          />
          {invalidManualReference && <div id="refund-reference-error" role="alert">
            <ShopTypography.Text type="danger">{t('pages.adminOrders.invalidRefundReference')}</ShopTypography.Text>
          </div>}
          <ShopCheckbox checked={refundRestockChecked} disabled={refundRestockBlocked || refundRestockRequired || orderActionDisabled} aria-label={refundRestockActionLabel} title={refundRestockActionLabel} onChange={(event) => {
            setRefundRestock(event.target.checked);
            setRefundConfirmed(false);
          }}>
            {t('pages.adminOrders.restockRefundItems')}
          </ShopCheckbox>
          {!refundRestockBlocked && !refundRestockRequired ? (
            <ShopTypography.Text type="secondary" className="order-management-page__restockHint">
              {t('pages.adminOrders.restockRefundHint', {
                defaultValue: 'Uncheck if items are damaged, perishable, or not returned to sellable inventory.',
              })}
            </ShopTypography.Text>
          ) : null}
          {refundRestockRequired ? (
            <ShopAlert
              type="info"
              showIcon
              message={`${refundRestockStatusLabel}: ${t('pages.adminOrders.restockRefundItems')}`}
            />
          ) : null}
          {hasLoadedRefundPayments && refundAlreadyProcessing ? (
            <ShopAlert
              type="warning"
              showIcon
              role="alert"
              aria-live="assertive"
              message={t('pages.adminOrders.refundProcessingHint')}
            />
          ) : null}
          {hasLoadedRefundPayments && !refundAlreadyProcessing && hasReconcileRequiredRefundPayment ? (
            <ShopAlert
              type="warning"
              showIcon
              role="alert"
              aria-live="assertive"
              message={t('pages.adminOrders.refundReconcileRequiredHint')}
            />
          ) : null}
          {hasLoadedRefundPayments && !refundAlreadyProcessing && !hasPaidRefundPayment && !hasReconcileRequiredRefundPayment ? (
            <ShopAlert
              type="error"
              showIcon
              role="alert"
              aria-live="assertive"
              message={t('pages.adminOrders.noPaidPaymentForRefund')}
            />
          ) : null}
          {!canSyncOrderPayments && !reconciliationOrder ? (
            <ShopAlert
              type="warning"
              showIcon
              message={t('pages.adminOrders.refundPaymentPermissionHint')}
            />
          ) : null}
          {canSyncOrderPayments ? (
            <div className="order-management-page__modalEvidenceSection">
              <ShopTypography.Text strong>{t('pages.adminOrders.refundPaymentEvidence')}</ShopTypography.Text>
              <Table
                className="order-management-page__modalEvidenceTable"
                rowKey="id"
                loading={refundPaymentsLoading}
                dataSource={refundPayments}
                pagination={false}
                size="small"
                columns={[
                  {
                    title: t('pages.adminOrders.paymentMethod'),
                    dataIndex: 'channel',
                    key: 'channel',
                    onCell: () => evidenceCell(t('pages.adminOrders.paymentMethod')),
                    render: (channel: string) => paymentMethodLabel(channel, t),
                  },
                  {
                    title: t('common.status'),
                    dataIndex: 'status',
                    key: 'status',
                    width: 104,
                    onCell: () => evidenceCell(t('common.status')),
                    render: (status: string) => <ShopTag color={getPaymentStatusColor(status)}>{formatPaymentStatusLabel(status)}</ShopTag>,
                  },
                  {
                    title: t('common.amount'),
                    dataIndex: 'amount',
                    key: 'amount',
                    width: 112,
                    onCell: () => evidenceCell(t('common.amount')),
                    render: (value: number) => <span className="commerce-money">{formatMoney(value)}</span>,
                  },
                  {
                    title: t('pages.adminOrders.transactionId'),
                    dataIndex: 'transactionId',
                    key: 'transactionId',
                    onCell: () => evidenceCell(t('pages.adminOrders.transactionId')),
                    render: (value: string) => value || '-',
                  },
                  {
                    title: t('pages.adminOrders.providerReference'),
                    dataIndex: 'providerReference',
                    key: 'providerReference',
                    onCell: () => evidenceCell(t('pages.adminOrders.providerReference')),
                    render: (value: string) => value || '-',
                  },
                  {
                    title: t('pages.adminOrders.refundReference'),
                    dataIndex: 'refundReference',
                    key: 'refundReference',
                    onCell: () => evidenceCell(t('pages.adminOrders.refundReference')),
                    render: (value: string) => value || '-',
                  },
                  {
                    title: t('common.actions'),
                    key: 'actions',
                    width: 120,
                    onCell: () => evidenceCell(t('common.actions')),
                    render: (_: unknown, payment: AdminPayment) => {
                      const syncActionLabel = `${t('pages.adminOrders.syncPayment')}: ${paymentDisplayLabel(payment)}`;
                      return (
                        <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                          title={t('pages.adminOrders.syncPaymentConfirm', { id: payment.id })}
                          onConfirm={() => handleSyncPayment(payment, 'refund')}
                          okText={t('pages.adminOrders.syncPayment')}
                          cancelText={t('common.cancel')}
                          okButtonProps={{ disabled: orderActionDisabled, 'aria-label': syncActionLabel, title: syncActionLabel }}
                          cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${syncActionLabel}`, title: `${t('common.cancel')}: ${syncActionLabel}` }}
                          disabled={orderActionDisabled || payment.status !== 'PENDING' || syncingPaymentIds.includes(payment.id)}
                        >
                          <ShopButton
                            size="small"
                            type="link"
                            aria-label={syncActionLabel}
                            title={syncActionLabel}
                            loading={syncingPaymentIds.includes(payment.id)}
                            disabled={orderActionDisabled || payment.status !== 'PENDING'}
                          >
                            {t('pages.adminOrders.syncPayment')}
                          </ShopButton>
                        </ShopPopconfirm>
                      );
                    },
                  },
                ]}
              />
            </div>
          ) : null}
        </ShopSpace>
      </ShopModal>
      <ShopModal
        title={t('pages.adminOrders.batchShipOrders')}
        open={batchShipOpen}
        className="profile-mobile-safe-modal order-management-page__batchShipModal"
        confirmLoading={batchShipping}
        okText={t('pages.adminOrders.batchShip')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: !canFulfillOrders || orderActionDisabled || selectedVisibleShippableIds.length === 0, 'aria-label': batchShipSubmitActionLabel, title: batchShipSubmitActionLabel }}
        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${batchShipSubmitActionLabel}`, title: `${t('common.cancel')}: ${batchShipSubmitActionLabel}` }}
        onOk={handleBatchShip}
        onClose={closeBatchShipModal}
      >
        <p>{t('pages.adminOrders.batchShipHint')}</p>
        <ShopInput
          value={batchTrackingPrefix}
          onChange={(e) => setBatchTrackingPrefix(e.target.value)}
          disabled={orderActionDisabled}
          placeholder={t('pages.adminOrders.trackingPrefix')}
          maxLength={40}
          aria-label={batchTrackingPrefixInputLabel}
          title={batchTrackingPrefixInputLabel}
        />
        <ShopSelect
          allowClear
          showSearch
          value={batchTrackingCarrierCode}
          onChange={setBatchTrackingCarrierCode}
          disabled={orderActionDisabled}
          placeholder={t('pages.adminOrders.selectCarrier')}
          options={carrierOptions}
          className="order-management-page__carrierSelect order-management-page__batchCarrierSelect"
          popupClassName="shop-mobile-popup-layer order-management-page__carrierPopup"
          ariaLabel={batchCarrierSelectLabel}
          title={batchCarrierSelectLabel}
        />
      </ShopModal>
      <ShopModal
        title={t('pages.adminOrders.csvShipTitle')}
        open={csvShipOpen}
        className="profile-mobile-safe-modal order-management-page__csvShipModal"
        width={680}
        closeLabel={t('common.close')}
        onClose={closeCsvShipModal}
        footer={(
          <ShopSpace wrap className="order-management-page__csvShipFooter">
            <ShopButton disabled={csvShipLoading || csvTemplateDownloading !== null} onClick={closeCsvShipModal}>
              {t('common.cancel')}
            </ShopButton>
            <ShopButton
              disabled={!canFulfillOrders || orderActionDisabled || !csvShipFile || csvShipLoading}
              loading={csvShipLoading && csvShipMode === 'preview'}
              onClick={() => handleCsvShipRun(true)}
            >
              {t('pages.adminOrders.csvShipPreview')}
            </ShopButton>
            <ShopButton
              type="primary"
              disabled={
                !canFulfillOrders
                || orderActionDisabled
                || !csvShipFile
                || csvShipLoading
                || Boolean(csvShipResult && !csvShipResult.preview)
                || Boolean(csvShipResult?.preview && csvShipResult.shipped === 0)
              }
              loading={csvShipLoading && csvShipMode === 'apply'}
              onClick={() => handleCsvShipRun(false)}
            >
              {t('pages.adminOrders.csvShipApply')}
            </ShopButton>
          </ShopSpace>
        )}
      >
        <ShopSpace direction="vertical" className="order-management-page__modalStack" size="middle">
          <ShopTypography.Text type="secondary">
            {t('pages.adminOrders.csvShipSubtitle')}
          </ShopTypography.Text>
          <div className="order-management-page__csvShipTemplates">
            <ShopButton
              icon={<ShopIcon path={SI.download}  />}
              aria-label={t('pages.adminOrders.csvShipDownloadBlank')}
              disabled={!canFulfillOrders || orderActionDisabled || csvShipLoading || csvTemplateDownloading !== null}
              loading={csvTemplateDownloading === 'blank'}
              onClick={() => handleDownloadCsvShipTemplate(false)}
            >
              {t('pages.adminOrders.csvShipDownloadBlank')}
            </ShopButton>
            <ShopButton
              icon={<ShopIcon path={SI.download}  />}
              aria-label={t('pages.adminOrders.csvShipDownloadPending')}
              disabled={!canFulfillOrders || orderActionDisabled || csvShipLoading || csvTemplateDownloading !== null}
              loading={csvTemplateDownloading === 'pending'}
              onClick={() => handleDownloadCsvShipTemplate(true)}
            >
              {t('pages.adminOrders.csvShipDownloadPending')}
            </ShopButton>
          </div>
          <div className="order-management-page__csvShipPicker">
            <input
              ref={csvShipFileInputRef}
              id="admin-order-csv-ship-file"
              type="file"
              accept=".csv,text/csv"
              disabled={csvShipLoading || orderActionDisabled}
              aria-label={t('pages.adminOrders.csvShipSelectFile')}
              className="order-management-page__csvShipFileInput"
              onChange={handleCsvShipFileChange}
            />
            <ShopButton
              icon={<ShopIcon path={SI.upload} />}
              disabled={csvShipLoading || orderActionDisabled}
              onClick={() => csvShipFileInputRef.current?.click()}
            >
              {t('pages.adminOrders.csvShipSelectFile')}
            </ShopButton>
            {csvShipFile ? (
              <ShopTag color="blue">{csvShipFile.name}</ShopTag>
            ) : null}
          </div>
          {csvShipResult ? (() => {
            const csvShipRowErrors = Array.isArray(csvShipResult.rowErrors) ? csvShipResult.rowErrors : [];
            return (
              <div className="order-management-page__csvShipSummary" data-testid="admin-order-csv-ship-result">
                <ShopSpace wrap>
                  <ShopTag color="default">
                    {t('pages.adminOrders.csvShipTotalRows', { count: csvShipResult.totalRows })}
                  </ShopTag>
                  <ShopTag color="green">
                    {csvShipResult.preview
                      ? t('pages.adminOrders.csvShipReadyCount', { count: csvShipResult.shipped })
                      : t('pages.adminOrders.csvShipShippedCount', { count: csvShipResult.shipped })}
                  </ShopTag>
                  <ShopTag color={csvShipResult.failed > 0 ? 'red' : 'default'}>
                    {t('pages.adminOrders.csvShipFailedCount', { count: csvShipResult.failed })}
                  </ShopTag>
                </ShopSpace>
                {!csvShipResult.preview ? (
                  <ShopTypography.Text type="secondary" className="order-management-page__csvShipAppliedHint">
                    {t('pages.adminOrders.csvShipAlreadyApplied')}
                  </ShopTypography.Text>
                ) : null}
                {csvShipRowErrors.length > 0 ? (
                  <div className="order-management-page__modalEvidenceSection">
                    <Table
                      className="order-management-page__modalEvidenceTable"
                      rowKey={(row: AdminOrderBatchShipCsvRowError) => `${row.rowNumber}-${row.orderNo || 'row'}-${row.reason}`}
                      dataSource={csvShipRowErrors}
                      pagination={false}
                      size="small"
                      columns={[
                        {
                          title: t('pages.adminOrders.csvShipRowNumber'),
                          dataIndex: 'rowNumber',
                          key: 'rowNumber',
                          width: 80,
                          onCell: () => evidenceCell(t('pages.adminOrders.csvShipRowNumber')),
                        },
                        {
                          title: t('pages.adminOrders.csvShipOrderNo'),
                          dataIndex: 'orderNo',
                          key: 'orderNo',
                          width: 160,
                          onCell: () => evidenceCell(t('pages.adminOrders.csvShipOrderNo')),
                          render: (value: string) => value || '-',
                        },
                        {
                          title: t('pages.adminOrders.csvShipReason'),
                          dataIndex: 'reason',
                          key: 'reason',
                          onCell: () => evidenceCell(t('pages.adminOrders.csvShipReason')),
                        },
                      ]}
                    />
                  </div>
                ) : null}
              </div>
            );
          })() : null}
        </ShopSpace>
      </ShopModal>
      <ShopModal
        title={t('pages.adminOrders.logisticsTracking')}
        open={trackingOpen}
        onClose={closeTrackingModal}
        footer={null}
        width={720}
        className="profile-mobile-safe-modal order-management-page__trackingModal"
      >
        <SeventeenTrackWidget trackingNumber={selectedTrackingNumber} carrierCode={selectedTrackingCarrierCode} orderId={selectedTrackingOrderId} />
      </ShopModal>
      <ShopModal
        title={t('pages.adminOrders.orderItemsTitle', { id: detailOrder?.orderNo || detailOrder?.id || '' })}
        open={!!detailOrder}
        onClose={closeDetailModal}
        footer={null}
        width={720}
        className="profile-mobile-safe-modal order-management-page__detailModal"
      >
        <ShopSpace direction="vertical" className="order-management-page__detailStack" size="middle">
          {detailOrder ? (
            <>
              <ShopSpace wrap className="order-management-page__detailActions" data-admin-order-detail-actions="true">
                <ShopButton
                  type="primary"
                  icon={<ShopIcon path={SI.fileSearch} />}
                  data-admin-order-print-invoice="true"
                  aria-label={`${t('pages.orderInvoice.viewInvoice', { defaultValue: 'Invoice / Receipt' })}: ${orderDisplayLabel(detailOrder)}`}
                  title={t('pages.orderInvoice.viewInvoice', { defaultValue: 'Invoice / Receipt' })}
                  onClick={() => setInvoiceModalOpen(true)}
                >
                  {t('pages.orderInvoice.viewInvoice', { defaultValue: 'Invoice / Receipt' })}
                </ShopButton>
                <ShopButton
                  icon={<ShopIcon path={SI.truck} />}
                  data-admin-order-print-label="true"
                  aria-label={`${t('pages.adminOrders.printLabel')}: ${orderDisplayLabel(detailOrder)}`}
                  title={t('pages.adminOrders.printLabel')}
                  onClick={() => { void printShippingLabel(detailOrder); }}
                >
                  {t('pages.adminOrders.printLabel')}
                </ShopButton>
              </ShopSpace>
              {(() => {
                const detailStatus = normalizeStatusCode(detailOrder.status);
                const detailAllowedTransitions = (orderValidTransitions[detailOrder.status] || [])
                  .filter((next) => canApplyOrderTransition(detailOrder, next));
                const canDetailShip = canFulfillOrders && isOrderShippable(detailOrder);
                const canDetailApproveReturn = detailStatus === 'RETURN_REQUESTED' && detailAllowedTransitions.includes('RETURN_APPROVED');
                const canDetailRejectReturn = detailStatus === 'RETURN_REQUESTED' && detailAllowedTransitions.includes('COMPLETED');
                const canDetailRefund = canRefundOrders && canRefundOrder(detailOrder);
                if (!canDetailShip && !canDetailApproveReturn && !canDetailRejectReturn && !canDetailRefund) {
                  return null;
                }
                const detailOrderLabel = orderDisplayLabel(detailOrder);
                return (
                  <div className="order-management-page__detailPrimaryActions" data-testid="admin-order-detail-primary-actions">
                    <ShopTypography.Text strong className="order-management-page__detailPrimaryActionsTitle">
                      {t('pages.adminOrders.detailActionsTitle')}
                    </ShopTypography.Text>
                    <ShopSpace wrap size={[8, 8]}>
                      {canDetailShip ? (
                        <ShopButton
                          type="primary"
                          size="small"
                          disabled={orderActionDisabled}
                          aria-label={`${t('pages.adminOrders.detailShipAction')}: ${detailOrderLabel}`}
                          title={`${t('pages.adminOrders.detailShipAction')}: ${detailOrderLabel}`}
                          onClick={() => {
                            const targetOrder = detailOrder;
                            closeDetailModal();
                            setShippingOrder(targetOrder);
                            setTrackingNumber(targetOrder.trackingNumber || '');
                            setTrackingCarrierCode(targetOrder.trackingCarrierCode);
                          }}
                        >
                          {t('pages.adminOrders.detailShipAction')}
                        </ShopButton>
                      ) : null}
                      {canDetailApproveReturn ? (
                        <ShopButton
                          type="primary"
                          size="small"
                          disabled={orderActionDisabled}
                          aria-label={`${t('pages.adminOrders.detailApproveReturn')}: ${detailOrderLabel}`}
                          title={`${t('pages.adminOrders.detailApproveReturn')}: ${detailOrderLabel}`}
                          onClick={() => {
                            const targetOrder = detailOrder;
                            closeDetailModal();
                            confirmStatusChange(targetOrder, 'RETURN_APPROVED');
                          }}
                        >
                          {t('pages.adminOrders.detailApproveReturn')}
                        </ShopButton>
                      ) : null}
                      {canDetailRejectReturn ? (
                        <ShopButton
                          danger
                          size="small"
                          disabled={orderActionDisabled}
                          aria-label={`${t('pages.adminOrders.detailRejectReturn')}: ${detailOrderLabel}`}
                          title={`${t('pages.adminOrders.detailRejectReturn')}: ${detailOrderLabel}`}
                          onClick={() => {
                            const targetOrder = detailOrder;
                            closeDetailModal();
                            confirmStatusChange(targetOrder, 'COMPLETED');
                          }}
                        >
                          {t('pages.adminOrders.detailRejectReturn')}
                        </ShopButton>
                      ) : null}
                      {canDetailRefund ? (
                        <ShopButton
                          danger
                          size="small"
                          disabled={orderActionDisabled}
                          aria-label={`${t('pages.adminOrders.detailRefundAction')}: ${detailOrderLabel}`}
                          title={`${t('pages.adminOrders.detailRefundAction')}: ${detailOrderLabel}`}
                          onClick={() => {
                            const targetOrder = detailOrder;
                            closeDetailModal();
                            void openRefundModal(targetOrder);
                          }}
                        >
                          {t('pages.adminOrders.detailRefundAction')}
                        </ShopButton>
                      ) : null}
                    </ShopSpace>
                  </div>
                );
              })()}
            </>
          ) : null}
          {detailOrder?.customerNote?.trim() ? (
            <div className="order-management-page__customerNoteCard" data-testid="admin-order-customer-note">
              <ShopTypography.Text strong className="order-management-page__customerNoteLabel">
                {t('pages.adminOrders.customerNote')}
              </ShopTypography.Text>
              <ShopTypography.Text className="order-management-page__customerNoteBody">
                {detailOrder.customerNote.trim()}
              </ShopTypography.Text>
            </div>
          ) : null}
          {detailOrder && Number(detailOrder.refundedAmount || 0) > 0 ? (
            <div className="order-management-page__refundedSummary" data-testid="admin-order-detail-refunded">
              <span>{t('pages.adminOrders.refundedAmount')}:</span>
              <strong className="commerce-money">{formatMoney(Number(detailOrder.refundedAmount || 0))}</strong>
            </div>
          ) : null}
          {detailOrder?.returnRejectionReason?.trim() ? (
            <div className="order-management-page__returnRejectionCard" data-testid="admin-order-return-rejection-reason">
              <ShopTypography.Text strong className="order-management-page__returnRejectionLabel">
                {t('pages.adminOrders.returnRejectionReason')}
              </ShopTypography.Text>
              <ShopTypography.Text className="order-management-page__returnRejectionBody">
                {detailOrder.returnRejectionReason.trim()}
              </ShopTypography.Text>
            </div>
          ) : null}
          {detailOrderReturnImages.length > 0 ? (
            <div className="order-management-page__returnEvidenceCard" data-testid="admin-order-return-photos">
              <ShopTypography.Text strong className="order-management-page__returnEvidenceLabel">
                {t('pages.adminOrders.returnEvidencePhotos')}
              </ShopTypography.Text>
              <div className="order-management-page__returnEvidenceGrid">
                {detailOrderReturnImages.map((imageUrl, index) => {
                  const photoAlt = `${t('pages.adminOrders.returnEvidencePhotos')} #${index + 1}`;
                  return (
                    <ReturnEvidenceImage
                      key={`detail-return-photo-${index}`}
                      src={imageUrl}
                      alt={photoAlt}
                      size="sm"
                      className="order-management-page__returnPhotoBtn"
                      onClick={() => {
                        if (imageUrl) {
                          setPreviewReturnPhoto({ src: imageUrl, alt: photoAlt });
                        }
                      }}
                    />
                  );
                })}
              </div>
            </div>
          ) : null}
          {hasTaxInvoiceDetails(detailOrder) && detailOrder ? (
            <div className="order-management-page__taxInvoiceCard" data-testid="admin-order-tax-invoice">
              <ShopTypography.Text strong className="order-management-page__taxInvoiceTitle">
                {t('pages.adminOrders.taxInvoiceDetails')}
              </ShopTypography.Text>
              <dl className="order-management-page__taxInvoiceGrid">
                <div>
                  <dt>{t('pages.orderInvoice.taxRfc')}</dt>
                  <dd>{detailOrder.taxRfc || '-'}</dd>
                </div>
                <div>
                  <dt>{t('pages.orderInvoice.taxLegalName')}</dt>
                  <dd>{detailOrder.taxLegalName || '-'}</dd>
                </div>
                <div>
                  <dt>{t('pages.orderInvoice.taxCfdiUse')}</dt>
                  <dd>{detailOrder.taxCfdiUse || '-'}</dd>
                </div>
                <div>
                  <dt>{t('pages.orderInvoice.taxPostalCode')}</dt>
                  <dd>{detailOrder.taxPostalCode || '-'}</dd>
                </div>
                <div>
                  <dt>{t('pages.orderInvoice.taxRegime')}</dt>
                  <dd>{detailOrder.taxRegime || '-'}</dd>
                </div>
              </dl>
            </div>
          ) : null}
          <div className="order-management-page__modalEvidenceSection">
            <Table
              className="order-management-page__modalEvidenceTable"
              rowKey="id"
              loading={itemsLoading}
              dataSource={orderItems}
              pagination={false}
              size="small"
              columns={[
                { title: t('common.id'), dataIndex: 'productId', key: 'productId', width: 90, onCell: () => evidenceCell(t('common.id')) },
                {
                  title: t('pages.adminOrders.product'),
                  dataIndex: 'productName',
                  key: 'productName',
                  onCell: () => evidenceCell(t('pages.adminOrders.product')),
                  render: (v: string, item: OrderItem) => (
                    <ShopSpace direction="vertical" size={0}>
                      <span>{v || `#${item.productId}`}</span>
                      {item.selectedSpecs ? <ShopTypography.Text type="secondary">{formatSelectedSpecs(item.selectedSpecs, t, language)}</ShopTypography.Text> : null}
                    </ShopSpace>
                  ),
                },
                { title: t('common.quantity'), dataIndex: 'quantity', key: 'quantity', width: 100, onCell: () => evidenceCell(t('common.quantity')) },
                {
                  title: t('common.amount'),
                  dataIndex: 'price',
                  key: 'price',
                  width: 120,
                  onCell: () => evidenceCell(t('common.amount')),
                  render: (v: number) => <span className="commerce-money">{formatMoney(v)}</span>,
                },
                {
                  title: t('common.subtotal'),
                  key: 'subtotal',
                  width: 120,
                  onCell: () => evidenceCell(t('common.subtotal')),
                  render: (_: unknown, item: OrderItem) => <span className="commerce-money">{formatMoney(item.price * item.quantity)}</span>,
                },
              ]}
            />
          </div>
          {canSyncOrderPayments ? (
            <div className="order-management-page__modalEvidenceSection">
              <ShopTypography.Text strong>{t('pages.adminOrders.paymentHistory')}</ShopTypography.Text>
              <Table
                className="order-management-page__modalEvidenceTable"
                rowKey="id"
                loading={paymentsLoading}
                dataSource={orderPayments}
                pagination={false}
                size="small"
                columns={[
                  {
                    title: t('pages.adminOrders.paymentMethod'),
                    dataIndex: 'channel',
                    key: 'channel',
                    width: 120,
                    onCell: () => evidenceCell(t('pages.adminOrders.paymentMethod')),
                    render: (channel: string) => (channel ? paymentMethodLabel(channel, t) : '-'),
                  },
                  {
                    title: t('common.status'),
                    dataIndex: 'status',
                    key: 'status',
                    width: 110,
                    onCell: () => evidenceCell(t('common.status')),
                    render: (status: string) => <ShopTag color={getPaymentStatusColor(status)}>{formatPaymentStatusLabel(status)}</ShopTag>,
                  },
                  {
                    title: t('common.amount'),
                    dataIndex: 'amount',
                    key: 'amount',
                    width: 120,
                    onCell: () => evidenceCell(t('common.amount')),
                    render: (value: number) => <span className="commerce-money">{formatMoney(value)}</span>,
                  },
                  {
                    title: t('pages.adminOrders.transactionId'),
                    dataIndex: 'transactionId',
                    key: 'transactionId',
                    onCell: () => evidenceCell(t('pages.adminOrders.transactionId')),
                    render: (value: string) => value || '-',
                  },
                  {
                    title: t('pages.adminOrders.providerReference'),
                    dataIndex: 'providerReference',
                    key: 'providerReference',
                    onCell: () => evidenceCell(t('pages.adminOrders.providerReference')),
                    render: (value: string) => value || '-',
                  },
                  {
                    title: t('pages.adminOrders.refundReference'),
                    dataIndex: 'refundReference',
                    key: 'refundReference',
                    onCell: () => evidenceCell(t('pages.adminOrders.refundReference')),
                    render: (value: string) => value || '-',
                  },
                  {
                    title: t('pages.adminOrders.createdAt'),
                    dataIndex: 'createdAt',
                    key: 'createdAt',
                    width: 145,
                    onCell: () => evidenceCell(t('pages.adminOrders.createdAt')),
                    render: (value: string) => value ? new Date(value).toLocaleString(dateLocale) : '-',
                  },
                  {
                    title: t('common.actions'),
                    key: 'actions',
                    width: 120,
                    onCell: () => evidenceCell(t('common.actions')),
                    render: (_: unknown, payment: AdminPayment) => {
                      const syncActionLabel = `${t('pages.adminOrders.syncPayment')}: ${paymentDisplayLabel(payment)}`;
                      return (
                        <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                          title={t('pages.adminOrders.syncPaymentConfirm', { id: payment.id })}
                          onConfirm={() => handleSyncPayment(payment, 'detail')}
                          okText={t('pages.adminOrders.syncPayment')}
                          cancelText={t('common.cancel')}
                          okButtonProps={{ disabled: orderActionDisabled, 'aria-label': syncActionLabel, title: syncActionLabel }}
                          cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${syncActionLabel}`, title: `${t('common.cancel')}: ${syncActionLabel}` }}
                          disabled={orderActionDisabled || payment.status !== 'PENDING' || syncingPaymentIds.includes(payment.id)}
                        >
                          <ShopButton
                            size="small"
                            type="link"
                            aria-label={syncActionLabel}
                            title={syncActionLabel}
                            loading={syncingPaymentIds.includes(payment.id)}
                            disabled={orderActionDisabled || payment.status !== 'PENDING'}
                          >
                            {t('pages.adminOrders.syncPayment')}
                          </ShopButton>
                        </ShopPopconfirm>
                      );
                    },
                  },
                ]}
              />
            </div>
          ) : null}
          {detailOrder ? (
            <section
              className="admin-ops-panel order-management-page__opsPanel"
              data-testid="admin-order-ops-panel"
            >
              <div className="admin-ops-panel__header">
                <button
                  type="button"
                  className="order-management-page__opsToggle"
                  data-testid="admin-order-ops-toggle"
                  aria-expanded={opsPanelOpen}
                  aria-controls="admin-order-ops-panel-body"
                  onClick={() => handleToggleOpsPanel(detailOrder.id)}
                >
                  <span className="admin-ops-panel__title">
                    {t('pages.adminOrders.internalNotesTitle')} · {t('pages.adminOrders.timelineTitle')}
                  </span>
                  <span className="order-management-page__opsToggleIndicator" aria-hidden="true">
                    {opsPanelOpen ? '−' : '+'}
                  </span>
                </button>
              </div>
              {opsPanelOpen ? (
                <div
                  id="admin-order-ops-panel-body"
                  className="order-management-page__opsBody"
                  data-testid="admin-order-ops-body"
                >
                  <div className="order-management-page__opsSubsection" data-testid="admin-order-notes-section">
                    <div className="admin-ops-panel__header">
                      <h5 className="admin-ops-panel__title">{t('pages.adminOrders.internalNotesTitle')}</h5>
                    </div>
                    {notesError ? (
                      <ShopAlert type="error" showIcon message={notesError} />
                    ) : null}
                    {notesLoading ? (
                      <ShopTypography.Text type="secondary">{t('common.loading')}</ShopTypography.Text>
                    ) : orderNotes.length === 0 ? (
                      <ShopTypography.Text type="secondary">{t('pages.adminOrders.internalNotesEmpty')}</ShopTypography.Text>
                    ) : (
                      <ul className="admin-ops-list" data-testid="admin-order-notes-list">
                        {orderNotes.map((note) => (
                          <li key={note.id} className="admin-ops-item">
                            <div className="admin-ops-item__meta">
                              <strong>{note.authorName || '-'}</strong>
                              <span>{note.createdAt ? new Date(note.createdAt).toLocaleString(dateLocale) : '-'}</span>
                            </div>
                            <div className="admin-ops-item__body">{note.content}</div>
                          </li>
                        ))}
                      </ul>
                    )}
                    {canAddOrderNotes ? (
                      <div className="order-management-page__noteComposer">
                        <ShopTextArea
                          value={newNoteContent}
                          onChange={(event) => setNewNoteContent(event.target.value)}
                          disabled={addingNote || orderActionDisabled}
                          placeholder={t('pages.adminOrders.internalNotesPlaceholder')}
                          maxLength={1000}
                          showCount
                          rows={2}
                          aria-label={t('pages.adminOrders.internalNotesTitle')}
                        />
                        <div className="order-management-page__noteComposerActions">
                          <ShopButton
                            type="primary"
                            size="small"
                            loading={addingNote}
                            disabled={addingNote || orderActionDisabled || !newNoteContent.trim()}
                            data-testid="admin-order-add-note-btn"
                            onClick={() => { void handleAddOrderNote(); }}
                          >
                            {t('pages.adminOrders.internalNotesAdd')}
                          </ShopButton>
                        </div>
                      </div>
                    ) : (
                      <ShopTypography.Text type="secondary" data-testid="admin-order-notes-readonly-hint">
                        {t('pages.adminOrders.internalNotesReadOnlyHint')}
                      </ShopTypography.Text>
                    )}
                  </div>
                  <div className="order-management-page__opsSubsection" data-testid="admin-order-timeline-section">
                    <div className="admin-ops-panel__header">
                      <h5 className="admin-ops-panel__title">{t('pages.adminOrders.timelineTitle')}</h5>
                    </div>
                    {timelineError ? (
                      <ShopAlert type="error" showIcon message={timelineError} />
                    ) : null}
                    {timelineLoading ? (
                      <ShopTypography.Text type="secondary">{t('common.loading')}</ShopTypography.Text>
                    ) : orderTimeline.length === 0 ? (
                      <ShopTypography.Text type="secondary">{t('pages.adminOrders.timelineEmpty')}</ShopTypography.Text>
                    ) : (
                      <ol className="admin-ops-list" data-testid="admin-order-timeline-list">
                        {orderTimeline.map((event, index) => (
                          <li
                            key={`${event.type}-${event.timestamp || index}-${index}`}
                            className="admin-ops-item"
                          >
                            <div className="admin-ops-item__meta">
                              <span>
                                <strong>{event.title || event.type}</strong>
                                {event.actor ? ` · ${event.actor}` : ''}
                              </span>
                              <span>{event.timestamp ? new Date(event.timestamp).toLocaleString(dateLocale) : '-'}</span>
                            </div>
                            {event.detail ? (
                              <div className="admin-ops-item__body">{event.detail}</div>
                            ) : null}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}
        </ShopSpace>
      </ShopModal>
      {invoiceModalOpen && detailOrder ? (
        <Suspense fallback={null}>
          <LazyOrderInvoiceModal
            open={invoiceModalOpen}
            onClose={() => setInvoiceModalOpen(false)}
            order={detailOrder}
            items={orderItems}
            payments={orderPayments}
            dateLocale={dateLocale}
            language={language}
            formatMoney={formatMoney}
            formatOrderStatusLabel={formatOrderStatusLabel}
            getOrderStatusColor={getOrderStatusColor}
            formatPaymentStatusLabel={formatPaymentStatusLabel}
            formatItemName={orderItemProductName}
            t={t}
          />
        </Suspense>
      ) : null}
      <ShopModal
        open={Boolean(previewReturnPhoto)}
        onClose={() => setPreviewReturnPhoto(null)}
        footer={null}
        title={t('pages.adminOrders.returnEvidencePhotos')}
        width={680}
        className="profile-mobile-safe-modal order-management-page__returnPhotoModal"
      >
        {previewReturnPhoto ? (
          <div className="order-management-page__returnPhotoPreviewBody">
            <ReturnEvidenceImage
              src={previewReturnPhoto.src}
              alt={previewReturnPhoto.alt}
              size="lg"
              loading="eager"
              className="order-management-page__returnPhotoPreviewFrame"
              imgClassName="order-management-page__returnPhotoPreviewImg"
            />
          </div>
        ) : null}
      </ShopModal>
      <ShopConfirm
        open={Boolean(statusConfirm)}
        title={statusConfirm?.title || ''}
        description={statusConfirm ? (
          statusConfirm.allowRejectionReason ? (
            <div className="order-management-page__rejectReasonBlock">
              <p>{statusConfirm.description}</p>
              <label className="order-management-page__rejectReasonLabel" htmlFor="admin-order-reject-return-reason">
                {t('pages.adminOrders.rejectReturnReasonLabel', { defaultValue: 'Rejection reason (optional)' })}
              </label>
              <ShopTextArea
                id="admin-order-reject-return-reason"
                value={statusConfirmReason}
                onChange={(event) => setStatusConfirmReason(event.target.value)}
                disabled={statusConfirmLoading}
                placeholder={t('pages.adminOrders.rejectReturnReasonPlaceholder', {
                  defaultValue: 'Optional rejection reason for the customer and audit log',
                })}
                maxLength={500}
                showCount
                rows={3}
                aria-label={t('pages.adminOrders.rejectReturnReasonLabel', { defaultValue: 'Rejection reason (optional)' })}
              />
            </div>
          ) : statusConfirm.description
        ) : undefined}
        okText={statusConfirm?.okText || t('common.confirm')}
        cancelText={t('common.cancel')}
        confirmLoading={statusConfirmLoading}
        okButtonProps={{
          danger: statusConfirm?.danger,
          'aria-label': statusConfirm?.actionLabel,
          title: statusConfirm?.actionLabel,
        }}
        cancelButtonProps={{
          'aria-label': statusConfirm ? `${t('common.cancel')}: ${statusConfirm.actionLabel}` : t('common.cancel'),
          title: statusConfirm ? `${t('common.cancel')}: ${statusConfirm.actionLabel}` : t('common.cancel'),
        }}
        className="profile-mobile-safe-modal order-management-page__statusConfirmModal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onOk={submitStatusConfirm}
        onCancel={closeStatusConfirm}
      />
      <ShopModal
        title={t('pages.adminOrders.printPackingSlipsTitle')}
        open={packingSlipsOpen}
        rootClassName="order-packing-slips-modal-root"
        className="profile-mobile-safe-modal order-management-page__packingSlipsModal"
        width={820}
        closeLabel={t('common.close')}
        onClose={closePackingSlipsModal}
        footer={(
          <ShopSpace wrap className="order-management-page__packingSlipsFooter order-management-page__noPrint">
            <ShopButton onClick={closePackingSlipsModal}>
              {t('common.close')}
            </ShopButton>
            <ShopButton
              type="primary"
              icon={<ShopIcon path={SI.printer} />}
              disabled={packingSlipsLoading || packingSlipEntries.length === 0}
              loading={packingSlipsLoading}
              data-testid="admin-order-packing-slips-print-trigger"
              onClick={handlePrintPackingSlips}
            >
              {t('pages.adminOrders.printPackingSlips', { count: packingSlipEntries.length })}
            </ShopButton>
          </ShopSpace>
        )}
      >
        <div
          className="order-management-page__packingSlipsSheet"
          data-testid="admin-order-packing-slips-sheet"
          aria-busy={packingSlipsLoading}
        >
          {packingSlipEntries.map((entry) => {
            const totalUnits = entry.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
            return (
              <article
                key={entry.order.id}
                className="order-management-page__packingSlipCard"
                data-testid={`admin-order-packing-slip-${entry.order.id}`}
              >
                <header className="order-management-page__packingSlipHeader">
                  <div className="order-management-page__packingSlipOrderMeta">
                    <span className="order-management-page__packingSlipEyebrow">
                      {t('pages.adminOrders.packingSlipOrderLabel')}
                    </span>
                    <strong className="order-management-page__packingSlipOrderNo">
                      {orderDisplayLabel(entry.order)}
                    </strong>
                  </div>
                  <div className="order-management-page__packingSlipHeaderRight">
                    <ShopTag color={getOrderStatusColor(entry.order.status)}>
                      {formatOrderStatusLabel(entry.order.status)}
                    </ShopTag>
                    {entry.order.trackingNumber ? (
                      <span className="order-management-page__packingSlipTracking">
                        {entry.order.trackingNumber}
                      </span>
                    ) : null}
                    <span className="order-management-page__packingSlipDate">
                      {entry.order.createdAt ? new Date(entry.order.createdAt).toLocaleString(dateLocale) : '-'}
                    </span>
                  </div>
                </header>
                <section className="order-management-page__packingSlipSection">
                  <div className="order-management-page__packingSlipSectionTitle">
                    {t('pages.adminOrders.packingSlipRecipient')}
                  </div>
                  <div className="order-management-page__packingSlipRecipient">
                    {orderRecipientLine(entry.order) ? (
                      <strong>{orderRecipientLine(entry.order)}</strong>
                    ) : (
                      <strong>{orderCustomerLabel(entry.order)}</strong>
                    )}
                    <p>{entry.order.shippingAddress || '-'}</p>
                    {entry.order.customerNote?.trim() ? (
                      <p className="order-management-page__packingSlipNote">
                        <strong>{t('pages.adminOrders.customerNote')}:</strong> {entry.order.customerNote.trim()}
                      </p>
                    ) : null}
                  </div>
                </section>
                <section className="order-management-page__packingSlipSection">
                  <div className="order-management-page__packingSlipSectionTitle">
                    {t('pages.adminOrders.packingSlipItems')}
                  </div>
                  <table className="order-management-page__packingSlipTable">
                    <thead>
                      <tr>
                        <th>{t('pages.adminOrders.product')}</th>
                        <th>{t('pages.adminOrders.specs')}</th>
                        <th className="order-management-page__packingSlipQtyCol">{t('pages.adminOrders.packingSlipQty')}</th>
                        <th className="order-management-page__packingSlipAmountCol">{t('common.subtotal')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {packingSlipsLoading && entry.items.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="order-management-page__packingSlipMuted">
                            {t('common.loading')}
                          </td>
                        </tr>
                      ) : entry.items.length > 0 ? (
                        entry.items.map((item) => (
                          <tr key={item.id}>
                            <td>{orderItemProductName(item)}</td>
                            <td>{formatLabelSpecs(item.selectedSpecs) || '-'}</td>
                            <td className="order-management-page__packingSlipQtyCol">{item.quantity}</td>
                            <td className="order-management-page__packingSlipAmountCol commerce-money">
                              {formatMoney(Number(item.price || 0) * Number(item.quantity || 0))}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={4} className="order-management-page__packingSlipMuted">
                            {t('pages.adminOrders.noItemData')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </section>
                <footer className="order-management-page__packingSlipSummary">
                  <span>
                    {t('pages.adminOrders.packingSlipTotal')}
                    {totalUnits > 0 ? ` (${totalUnits})` : ''}
                  </span>
                  <strong className="commerce-money">{formatMoney(entry.order.totalAmount)}</strong>
                </footer>
              </article>
            );
          })}
        </div>
      </ShopModal>
    </div>
  );
};

export default OrderManagement;
