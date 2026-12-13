import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { Form } from 'antd';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type {
  ClaimableGuestOrdersResponse,
  OrderMilestoneEvent,
  CustomerQuestionItem,
  CustomerReviewItem,
  LoyaltyLedgerEntry,
  LoyaltySummary,
  OrderCustomer,
  OrderInvoicePayload,
  OrderItemCustomer,
  OrderMySummary,
  OrderReorderPreviewResponse,
  OrderReorderResponse,
  PaymentCustomer,
  PaymentChannel,
  PetProfile,
  ReturnPreviewResponse,
  UserAddress,
  UserProfile,
} from '../types';
import { createApiAbortController, loyaltyApi, orderApi, questionApi, reviewApi } from '../api';
import { useDebounce } from '../hooks/useDebounce';
import ReorderSummaryModal from '../components/ReorderSummaryModal';
import ShopUpload from '../components/ShopUpload';
import { getApiErrorMessage } from '../utils/apiError';
import { isReturnReasonReady, normalizeReturnReason } from '../utils/returnFlow';
import type { RegionOption } from '../regionData';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useCountdownTicker } from '../hooks/useCountdownTicker';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { createPaymentMethodDetails, createPaymentMethodOptions } from '../utils/paymentMethods';
import { useAppConfig } from '../hooks/useAppConfig';
import { useMarket } from '../hooks/useMarket';
import { dispatchDomEvent } from '../utils/domEvents';
import { LOYALTY_UPDATED_EVENT, type LoyaltyUpdatedEventDetail } from '../components/Navbar';
import type { ProfileRedeemRewardResult } from './profileRewardsPanel';
import { getLocalStorageItem } from '../utils/safeStorage';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { getPaymentRecoveryState } from '../utils/paymentRecovery';
import {
  PROFILE_AFTER_SALE_STATUSES,
  buildProfileActionLabels,
  buildProfileAddressReadinessText,
  buildProfileAfterSaleFocusText,
  buildProfileMainShellProps,
  buildProfileOrderStatusTabs,
  buildProfilePetCompletenessText,
  buildProfilePetFocusText,
  buildProfilePetShoppingPath,
  deriveProfileDashboardMetrics,
  filterProfileOrders,
  formatOrderStatusLabel as formatOrderStatusLabelHelper,
  formatPaymentStatusLabel as formatPaymentStatusLabelHelper,
  getOrderActionHint as getOrderActionHintHelper,
  getOrderStatusColor as getOrderStatusColorHelper,
  getPaymentStatusColor as getPaymentStatusColorHelper,
  isReturnableOrder,
  normalizeProfileEmail,
  normalizeProfileOrderNo,
  normalizeProfileTab,
  normalizeStatusCode,
  profileOrderLabel,
  resolveNextReturnDeadlineLabel,
  resolveProfileDateLocale,
  resolveProfilePetFocus,
  resolveProfilePetShoppingFocus,
  resolveProfilePetSizeLabel,
  resolveProfilePetTypeLabel,
  type OrderActionHint,
} from '../utils/profileHelpers';
import { useProfilePaymentActions } from '../hooks/useProfilePaymentActions';
import { useProfileAddressActions } from '../hooks/useProfileAddressActions';
import { useProfilePetActions } from '../hooks/useProfilePetActions';
import { useProfileAccountActions } from '../hooks/useProfileAccountActions';
import { useProfileOrderActions } from '../hooks/useProfileOrderActions';
import { useProfileSessionData } from '../hooks/useProfileSessionData';
import { useProfilePaymentReturn } from '../hooks/useProfilePaymentReturn';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import {
  ProfileAuthGateShell,
  ProfileLoadingShell,
  ProfileMainShell,
  type ProfileMainShellProps,
} from './profileShellPanels';
import './Profile.css';

const createProfileLoyaltyIdempotencyKey = (rewardCode: string): string => {
  const randomPart = typeof window !== 'undefined' && window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `loy-prf-${rewardCode}-${randomPart}`.slice(0, 80);
};

const Profile: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedProfileTab = normalizeProfileTab(searchParams.get('tab'));
  const paymentReturnStatus = String(searchParams.get('payment') || '').trim().toLowerCase();
  const paymentReturnOrderNo = normalizeProfileOrderNo(searchParams.get('orderNo'));
  const paymentReturnOrderId = Number(searchParams.get('orderId') || '');
  const { t, language } = useLanguage();
  const profileLocalizationRef = useRef({ t, language });
  profileLocalizationRef.current = { t, language };
  usePageTitle(t('pages.profile.title'));
  useDocumentMeta({
    title: t('pages.profile.title'),
    description: t('common.siteDescription'),
    path: '/profile',
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });
  const { config: appConfig } = useAppConfig();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [orders, setOrders] = useState<OrderCustomer[]>([]);
  const [orderSummary, setOrderSummary] = useState<OrderMySummary | null>(null);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [hasMoreOrders, setHasMoreOrders] = useState(false);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);
  const [ordersInitialLoadComplete, setOrdersInitialLoadComplete] = useState(false);
  const [ordersLoadFailed, setOrdersLoadFailed] = useState(false);
  const [claimableGuestOrders, setClaimableGuestOrders] = useState<ClaimableGuestOrdersResponse | null>(null);
  const [guestClaimDismissed, setGuestClaimDismissed] = useState(false);
  const [claimingGuestOrderKey, setClaimingGuestOrderKey] = useState<string | null>(null);
  const claimingGuestOrderRef = useRef(false);
  const claimableGuestOrdersAbortRef = useRef<AbortController | null>(null);
  const claimableGuestOrdersSeqRef = useRef(0);
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [addressesLoadFailed, setAddressesLoadFailed] = useState(false);
  const addressesStale = addressesLoadFailed && addresses.length > 0;
  const [petProfiles, setPetProfiles] = useState<PetProfile[]>([]);
  const [loyaltySummary, setLoyaltySummary] = useState<LoyaltySummary | null>(null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);
  const [loyaltyLoadFailed, setLoyaltyLoadFailed] = useState(false);
  const [redeemingRewardCode, setRedeemingRewardCode] = useState<string | null>(null);
  const [myReviews, setMyReviews] = useState<CustomerReviewItem[]>([]);
  const [myReviewsLoading, setMyReviewsLoading] = useState(false);
  const [myReviewsLoadFailed, setMyReviewsLoadFailed] = useState(false);
  const [myReviewsPage, setMyReviewsPage] = useState(0);
  const [myReviewsTotalPages, setMyReviewsTotalPages] = useState(1);
  const [myReviewsTotal, setMyReviewsTotal] = useState(0);
  const myReviewsLoadedRef = useRef(false);
  const myReviewsAbortRef = useRef<AbortController | null>(null);
  const [myQuestions, setMyQuestions] = useState<CustomerQuestionItem[]>([]);
  const [myQuestionsLoading, setMyQuestionsLoading] = useState(false);
  const [myQuestionsLoadFailed, setMyQuestionsLoadFailed] = useState(false);
  const [myQuestionsPage, setMyQuestionsPage] = useState(0);
  const [myQuestionsTotalPages, setMyQuestionsTotalPages] = useState(1);
  const [myQuestionsTotal, setMyQuestionsTotal] = useState(0);
  const [deletingQuestionId, setDeletingQuestionId] = useState<number | null>(null);
  const [updatingQuestionId, setUpdatingQuestionId] = useState<number | null>(null);
  const myQuestionsLoadedRef = useRef(false);
  const myQuestionsAbortRef = useRef<AbortController | null>(null);
  const deletingQuestionIdRef = useRef<number | null>(null);
  const updatingQuestionIdRef = useRef<number | null>(null);
  const redeemingRewardCodeRef = useRef<string | null>(null);
  const loyaltyAbortRef = useRef<AbortController | null>(null);
  const loyaltyRequestSeqRef = useRef(0);
  const loyaltyLoadedForUserRef = useRef<number | null>(null);
  const [ledgerItems, setLedgerItems] = useState<LoyaltyLedgerEntry[] | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState('ALL');
  const [ledgerPage, setLedgerPage] = useState(0);
  const [ledgerHasMore, setLedgerHasMore] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const ledgerAbortRef = useRef<AbortController | null>(null);
  const ledgerSeqRef = useRef(0);
  const ledgerFilterRef = useRef('ALL');
  ledgerFilterRef.current = ledgerFilter;
  const currentUserIdRef = useRef<number | null>(null);
  currentUserIdRef.current = user?.id ?? null;
  const skipNextLoyaltyEventFetchRef = useRef(false);
  const [loading, setLoading] = useState(() => Boolean(getLocalStorageItem('token')));
  const [authRequired, setAuthRequired] = useState(() => !getLocalStorageItem('token'));
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [passwordModalVisible, setPasswordModalVisible] = useState(false);
  const [addressModalVisible, setAddressModalVisible] = useState(false);
  const [petModalVisible, setPetModalVisible] = useState(false);
  const [editingPet, setEditingPet] = useState<PetProfile | null>(null);
  const [editingAddress, setEditingAddress] = useState<UserAddress | null>(null);
  const [orderDetailVisible, setOrderDetailVisible] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<OrderCustomer | null>(null);
  const [selectedOrderTimeline, setSelectedOrderTimeline] = useState<OrderMilestoneEvent[]>([]);
  const [selectedOrderTimelineLoading, setSelectedOrderTimelineLoading] = useState(false);
  const orderTimelineAbortRef = useRef<AbortController | null>(null);
  const orderTimelineSeqRef = useRef(0);
  const [orderItems, setOrderItems] = useState<OrderItemCustomer[]>([]);
  const [cancelingReturnOrderId, setCancelingReturnOrderId] = useState<number | null>(null);
  const cancelingReturnRef = useRef(false);
  const [orderItemsByOrderId, setOrderItemsByOrderId] = useState<Record<number, OrderItemCustomer[]>>({});
  const [orderItemPreviewFailedByOrderId, setOrderItemPreviewFailedByOrderId] = useState<Record<number, boolean>>({});
  const [reordering, setReordering] = useState(false);
  const [reorderingOrderId, setReorderingOrderId] = useState<number | null>(null);
  const [reorderPreview, setReorderPreview] = useState<OrderReorderPreviewResponse | null>(null);
  const [reorderSummary, setReorderSummary] = useState<OrderReorderResponse | null>(null);
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<PaymentCustomer | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('');
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>([]);
  const [paymentChannelsLoaded, setPaymentChannelsLoaded] = useState(false);
  const [paymentChannelsLoading, setPaymentChannelsLoading] = useState(false);
  const [paymentChannelsError, setPaymentChannelsError] = useState('');
  const [orderPayments, setOrderPayments] = useState<PaymentCustomer[]>([]);
  const [payingOrderId, setPayingOrderId] = useState<number | null>(null);
  const [refreshingPayment, setRefreshingPayment] = useState(false);
  const [switchingPaymentMethod, setSwitchingPaymentMethod] = useState(false);
  const [returnShipmentOrder, setReturnShipmentOrder] = useState<OrderCustomer | null>(null);
  const [returnTrackingNumber, setReturnTrackingNumber] = useState('');
  const [submittingReturnShipment, setSubmittingReturnShipment] = useState(false);
  const [returnRequestOrder, setReturnRequestOrder] = useState<OrderCustomer | null>(null);
  const [receiptConfirmOrder, setReceiptConfirmOrder] = useState<OrderCustomer | null>(null);
  const [confirmingReceipt, setConfirmingReceipt] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [requestingReturn, setRequestingReturn] = useState(false);
  const [returnImageUrls, setReturnImageUrls] = useState<string[]>([]);
  const [uploadingReturnImage, setUploadingReturnImage] = useState(false);
  const [selectedReturnQuantities, setSelectedReturnQuantities] = useState<Record<number, number>>({});
  const [returnPreview, setReturnPreview] = useState<ReturnPreviewResponse | null>(null);
  const [returnPreviewLoading, setReturnPreviewLoading] = useState(false);
  const [returnPreviewUnavailable, setReturnPreviewUnavailable] = useState(false);
  const returnPreviewAbortRef = useRef<AbortController | null>(null);
  const returnPreviewSeqRef = useRef(0);
  const [cancelPreShipmentOrder, setCancelPreShipmentOrder] = useState<OrderCustomer | null>(null);
  const [cancelPreShipmentReason, setCancelPreShipmentReason] = useState('');
  const [cancelPreShipmentManualHint, setCancelPreShipmentManualHint] = useState(false);
  const [cancellingPreShipment, setCancellingPreShipment] = useState(false);
  const [editShippingOrder, setEditShippingOrder] = useState<OrderCustomer | null>(null);
  const [editShippingAddress, setEditShippingAddress] = useState('');
  const [editRecipientName, setEditRecipientName] = useState('');
  const [editRecipientPhone, setEditRecipientPhone] = useState('');
  const [editCustomerNote, setEditCustomerNote] = useState('');
  const [savingShippingAddress, setSavingShippingAddress] = useState(false);
  const [profileSubmitting, setProfileSubmitting] = useState(false);
  const [profileEmailCodeSending, setProfileEmailCodeSending] = useState(false);
  const [profileEmailCodeCountdown, setProfileEmailCodeCountdown] = useState(0);
  const [profileEmailCodeTtlMinutes, setProfileEmailCodeTtlMinutes] = useState(0);
  const [profileEmailCodeSentTo, setProfileEmailCodeSentTo] = useState('');
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const [addressSubmitting, setAddressSubmitting] = useState(false);
  const [regionOptions, setRegionOptions] = useState<RegionOption[]>([]);
  const [regionOptionsLanguage, setRegionOptionsLanguage] = useState('');
  const [regionOptionsLoading, setRegionOptionsLoading] = useState(false);
  const [petSubmitting, setPetSubmitting] = useState(false);
  const [trackingVisible, setTrackingVisible] = useState(false);
  const [selectedTrackingNumber, setSelectedTrackingNumber] = useState('');
  const [selectedTrackingCarrierCode, setSelectedTrackingCarrierCode] = useState<string | undefined>();
  const [selectedTrackingOrderId, setSelectedTrackingOrderId] = useState<number | undefined>();
  const isPaymentReturnSuccess = paymentReturnStatus === 'success';
  const isPaymentReturnIncomplete = paymentReturnStatus === 'cancelled'
    || paymentReturnStatus === 'canceled'
    || paymentReturnStatus === 'failed';
  const [profileActiveTab, setProfileActiveTab] = useState(requestedProfileTab || ((isPaymentReturnSuccess || isPaymentReturnIncomplete) ? 'orders' : 'info'));
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [orderSearchText, setOrderSearchText] = useState('');
  const debouncedOrderSearch = useDebounce(orderSearchText.trim(), 300);
  const mapOrderStatusToApiParam = useCallback((statusFilter: string) => {
    if (statusFilter === 'all') return undefined;
    if (statusFilter === 'RETURNABLE') return 'COMPLETED';
    if (statusFilter === 'AFTER_SALE' || statusFilter === 'RETURN_APPROVED') return 'AFTER_SALES';
    return statusFilter;
  }, []);
  // Notification/order deep-link: open orders tab and prefill search when orderNo is present without payment return status.
  useEffect(() => {
    if (paymentReturnStatus) return;
    const deepLinkOrderNo = paymentReturnOrderNo;
    if (!deepLinkOrderNo) return;
    setProfileActiveTab('orders');
    setOrderSearchText((current) => (current.trim() ? current : deepLinkOrderNo));
  }, [paymentReturnOrderNo, paymentReturnStatus]);

  const orderDetailRequestSeqRef = useRef(0);
  const continuingPaymentRef = useRef<number | null>(null);
  const profileOrderItemName = (item: Pick<OrderItemCustomer, 'productId' | 'productName'>) => (
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId })
  );
  const [editForm] = Form.useForm();
  const [passwordForm] = Form.useForm();
  const [addressForm] = Form.useForm();
  const [petForm] = Form.useForm();
  const watchedProfileEmail = Form.useWatch('email', editForm);
  const emailCodeEnabled = appConfig.emailCodeEnabled === true;
  const profileEmailChanged = normalizeProfileEmail(watchedProfileEmail) !== normalizeProfileEmail(user?.email);
  const formatOrderStatusLabel = useCallback(
    (status?: string) => formatOrderStatusLabelHelper(status, t),
    [t],
  );
  const formatPaymentStatusLabel = useCallback(
    (status?: string) => formatPaymentStatusLabelHelper(status, t),
    [t],
  );
  const getOrderStatusColor = useCallback(
    (status?: string) => getOrderStatusColorHelper(status),
    [],
  );
  const getPaymentStatusColor = useCallback(
    (status?: string) => getPaymentStatusColorHelper(status),
    [],
  );

  const {
    fetchAddresses,
    fetchOrders,
    fetchPetProfiles,
    fetchUserInfo,
    hydrateOrderByOrderNo,
    loadMoreOrders,
    mountedRef,
    ordersRef,
    paymentReturnSyncSeqRef,
  } = useProfileSessionData({
    getOrderQueryParams: () => ({
      status: mapOrderStatusToApiParam(orderStatusFilter),
      keyword: debouncedOrderSearch || undefined,
    }),
    profileLocalizationRef,
    setAddresses,
    setAddressesLoadFailed,
    setAuthRequired,
    setHasMoreOrders,
    setLoading,
    setLoadingMoreOrders,
    setOrderItemPreviewFailedByOrderId,
    setOrderItemsByOrderId,
    setOrderSummary,
    setOrders,
    setOrdersInitialLoadComplete,
    setOrdersLoadFailed,
    setOrdersTotal,
    setPetProfiles,
    setUser,
  });

  const lastOrderQueryKeyRef = useRef('all|');
  useEffect(() => {
    if (authRequired || !user) return;
    const nextKey = `${orderStatusFilter}|${debouncedOrderSearch}`;
    if (lastOrderQueryKeyRef.current === nextKey) return;
    lastOrderQueryKeyRef.current = nextKey;
    void fetchOrders();
  }, [authRequired, debouncedOrderSearch, fetchOrders, orderStatusFilter, user]);

  const attemptedDeepLinkOrderNoRef = useRef('');
  useEffect(() => {
    if (paymentReturnStatus || !ordersInitialLoadComplete || !paymentReturnOrderNo) return;
    if (ordersRef.current.some((order) => normalizeProfileOrderNo(order.orderNo) === paymentReturnOrderNo)) return;
    if (attemptedDeepLinkOrderNoRef.current === paymentReturnOrderNo) return;
    attemptedDeepLinkOrderNoRef.current = paymentReturnOrderNo;
    void hydrateOrderByOrderNo(paymentReturnOrderNo);
  }, [hydrateOrderByOrderNo, ordersInitialLoadComplete, ordersRef, paymentReturnOrderNo, paymentReturnStatus]);

  useEffect(() => {
    if (!addressModalVisible) return;
    const timer = window.setTimeout(() => {
      document.querySelector('.profile-address-modal .shop-modal__body')?.scrollTo({ top: 0, behavior: 'auto' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [addressModalVisible, editingAddress?.id]);

  useEffect(() => {
    if (requestedProfileTab || isPaymentReturnSuccess || isPaymentReturnIncomplete) {
      const nextTab = requestedProfileTab || 'orders';
      setProfileActiveTab((current) => nextTab === current ? current : nextTab);
    }
  }, [isPaymentReturnIncomplete, isPaymentReturnSuccess, requestedProfileTab]);

  const fetchMyReviews = useCallback(async (page = 0) => {
    if (!getLocalStorageItem('token') || typeof reviewApi?.getMine !== 'function') return;
    myReviewsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    myReviewsAbortRef.current = abortController;
    setMyReviewsLoading(true);
    setMyReviewsLoadFailed(false);
    try {
      const response = await reviewApi.getMine({ page, size: 10 }, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || myReviewsAbortRef.current !== abortController) return;
      const pageData = response?.data;
      setMyReviews(Array.isArray(pageData?.items) ? pageData.items : []);
      setMyReviewsPage(typeof pageData?.page === 'number' ? pageData.page : page);
      setMyReviewsTotalPages(Math.max(1, Number(pageData?.totalPages || 1)));
      setMyReviewsTotal(Math.max(0, Number(pageData?.total || 0)));
      myReviewsLoadedRef.current = true;
    } catch (error: unknown) {
      if (abortController.signal.aborted) return;
      reportNonBlockingError('Profile.fetchMyReviews', error);
      if (mountedRef.current) setMyReviewsLoadFailed(true);
    } finally {
      if (myReviewsAbortRef.current === abortController) myReviewsAbortRef.current = null;
      if (mountedRef.current) setMyReviewsLoading(false);
    }
  }, [mountedRef]);

  const fetchMyQuestions = useCallback(async (page = 0) => {
    if (!getLocalStorageItem('token') || typeof questionApi?.getMine !== 'function') return;
    myQuestionsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    myQuestionsAbortRef.current = abortController;
    setMyQuestionsLoading(true);
    setMyQuestionsLoadFailed(false);
    try {
      const response = await questionApi.getMine({ page, size: 10 }, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || myQuestionsAbortRef.current !== abortController) return;
      const pageData = response?.data;
      setMyQuestions(Array.isArray(pageData?.items) ? pageData.items : []);
      setMyQuestionsPage(typeof pageData?.page === 'number' ? pageData.page : page);
      setMyQuestionsTotalPages(Math.max(1, Number(pageData?.totalPages || 1)));
      setMyQuestionsTotal(Math.max(0, Number(pageData?.total || 0)));
      myQuestionsLoadedRef.current = true;
    } catch (error: unknown) {
      if (abortController.signal.aborted) return;
      reportNonBlockingError('Profile.fetchMyQuestions', error);
      if (mountedRef.current) setMyQuestionsLoadFailed(true);
    } finally {
      if (myQuestionsAbortRef.current === abortController) myQuestionsAbortRef.current = null;
      if (mountedRef.current) setMyQuestionsLoading(false);
    }
  }, [mountedRef]);

  useEffect(() => {
    if (authRequired || !user) return;
    if (profileActiveTab === 'reviews' && !myReviewsLoadedRef.current && !myReviewsLoading) {
      void fetchMyReviews(0);
    }
    if (profileActiveTab === 'questions' && !myQuestionsLoadedRef.current && !myQuestionsLoading) {
      void fetchMyQuestions(0);
    }
  }, [authRequired, fetchMyQuestions, fetchMyReviews, myQuestionsLoading, myReviewsLoading, profileActiveTab, user]);

  useEffect(() => () => {
    myReviewsAbortRef.current?.abort();
    myReviewsAbortRef.current = null;
    myQuestionsAbortRef.current?.abort();
    myQuestionsAbortRef.current = null;
  }, []);

  const handleDeleteMyQuestion = useCallback(async (questionId: number) => {
    if (deletingQuestionIdRef.current !== null || typeof questionApi?.deleteMine !== 'function') return;
    deletingQuestionIdRef.current = questionId;
    setDeletingQuestionId(questionId);
    try {
      await questionApi.deleteMine(questionId);
      if (!mountedRef.current) return;
      const remainingOnPage = myQuestions.filter((item) => item.id !== questionId);
      setMyQuestions(remainingOnPage);
      setMyQuestionsTotal((prev) => Math.max(0, prev - 1));
      announceAccessibleMessage(t('pages.profile.questionDeleted'), 'success');
      if (remainingOnPage.length === 0 && myQuestionsPage > 0) {
        void fetchMyQuestions(Math.max(0, myQuestionsPage - 1));
      } else if (myQuestionsTotalPages > 1) {
        void fetchMyQuestions(myQuestionsPage);
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.questionDeleteFailed'), language), 'error');
    } finally {
      if (deletingQuestionIdRef.current === questionId) deletingQuestionIdRef.current = null;
      if (mountedRef.current) setDeletingQuestionId(null);
    }
  }, [fetchMyQuestions, language, myQuestions, myQuestionsPage, myQuestionsTotalPages, t]);

  const handleUpdateMyQuestion = useCallback(async (questionId: number, rawQuestion: string): Promise<boolean> => {
    const trimmed = rawQuestion.trim();
    if (!trimmed) {
      announceAccessibleMessage(t('pages.profile.questionRequired'), 'warning');
      return false;
    }
    if (updatingQuestionIdRef.current !== null || typeof questionApi?.updateMine !== 'function') return false;
    updatingQuestionIdRef.current = questionId;
    setUpdatingQuestionId(questionId);
    try {
      const response = await questionApi.updateMine(questionId, trimmed);
      if (!mountedRef.current) return false;
      const updated = response?.data;
      setMyQuestions((prev) => prev.map((item) => (
        item.id === questionId
          ? {
              ...item,
              ...updated,
              question: updated?.question || trimmed,
              productName: updated?.productName ?? item.productName,
              productImageUrl: updated?.productImageUrl ?? item.productImageUrl,
            }
          : item
      )));
      announceAccessibleMessage(t('pages.profile.questionUpdated'), 'success');
      return true;
    } catch (err: unknown) {
      if (!mountedRef.current) return false;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.questionUpdateFailed'), language), 'error');
      const status = (err as { response?: { status?: number } } | null)?.response?.status;
      if (status === 409) {
        void fetchMyQuestions(myQuestionsPage);
      }
      return false;
    } finally {
      if (updatingQuestionIdRef.current === questionId) updatingQuestionIdRef.current = null;
      if (mountedRef.current) setUpdatingQuestionId(null);
    }
  }, [fetchMyQuestions, language, myQuestionsPage, t]);

  const fetchLoyalty = useCallback(async () => {
    if (!getLocalStorageItem('token') || typeof loyaltyApi?.getMyLoyalty !== 'function') return;
    loyaltyAbortRef.current?.abort();
    const abortController = createApiAbortController();
    loyaltyAbortRef.current = abortController;
    const requestSeq = loyaltyRequestSeqRef.current + 1;
    loyaltyRequestSeqRef.current = requestSeq;
    setLoyaltyLoading(true);
    setLoyaltyLoadFailed(false);
    try {
      const response = await loyaltyApi.getMyLoyalty({ signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || loyaltyRequestSeqRef.current !== requestSeq) {
        return;
      }
      setLoyaltySummary(response.data || null);
      setLoyaltyLoadFailed(false);
      if (currentUserIdRef.current) {
        loyaltyLoadedForUserRef.current = currentUserIdRef.current;
      }
    } catch (err: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || loyaltyRequestSeqRef.current !== requestSeq) {
        return;
      }
      loyaltyLoadedForUserRef.current = null;
      reportNonBlockingError('Profile.fetchLoyalty', err);
      setLoyaltyLoadFailed(true);
    } finally {
      if (loyaltyAbortRef.current === abortController) {
        loyaltyAbortRef.current = null;
      }
      if (mountedRef.current && loyaltyRequestSeqRef.current === requestSeq) {
        setLoyaltyLoading(false);
      }
    }
  }, [mountedRef]);

  const fetchLoyaltyLedger = useCallback(async (page = 0, append = false, eventType = ledgerFilterRef.current) => {
    if (!getLocalStorageItem('token') || typeof loyaltyApi?.getLedger !== 'function') return;
    ledgerAbortRef.current?.abort();
    const abortController = createApiAbortController();
    ledgerAbortRef.current = abortController;
    const requestSeq = ledgerSeqRef.current + 1;
    ledgerSeqRef.current = requestSeq;
    setLedgerLoading(true);
    try {
      const response = await loyaltyApi.getLedger(
        { page, size: 20, eventType },
        { signal: abortController.signal },
      );
      if (!mountedRef.current || abortController.signal.aborted || ledgerSeqRef.current !== requestSeq) {
        return;
      }
      const nextItems = Array.isArray(response?.data?.items) ? response.data.items : [];
      setLedgerItems((current) => (append && Array.isArray(current) ? [...current, ...nextItems] : nextItems));
      setLedgerPage(Number(response?.data?.page ?? page));
      setLedgerHasMore(Boolean(response?.data?.hasNext));
    } catch (err: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || ledgerSeqRef.current !== requestSeq) {
        return;
      }
      reportNonBlockingError('Profile.fetchLoyaltyLedger', err);
    } finally {
      if (ledgerAbortRef.current === abortController) {
        ledgerAbortRef.current = null;
      }
      if (mountedRef.current && ledgerSeqRef.current === requestSeq) {
        setLedgerLoading(false);
      }
    }
  }, [mountedRef]);

  const handleChangeLedgerFilter = useCallback(async (nextFilter: string) => {
    const normalized = String(nextFilter || 'ALL').trim().toUpperCase() || 'ALL';
    ledgerFilterRef.current = normalized;
    setLedgerFilter(normalized);
    setLedgerPage(0);
    await fetchLoyaltyLedger(0, false, normalized);
  }, [fetchLoyaltyLedger]);

  const handleLoadMoreLedger = useCallback(async () => {
    if (ledgerLoading || !ledgerHasMore) return;
    await fetchLoyaltyLedger(ledgerPage + 1, true, ledgerFilterRef.current);
  }, [fetchLoyaltyLedger, ledgerHasMore, ledgerLoading, ledgerPage]);

  useEffect(() => () => {
    loyaltyRequestSeqRef.current += 1;
    ledgerSeqRef.current += 1;
    orderTimelineSeqRef.current += 1;
    loyaltyAbortRef.current?.abort();
    ledgerAbortRef.current?.abort();
    orderTimelineAbortRef.current?.abort();
  }, []);

  const profileActiveTabRef = useRef(profileActiveTab);
  profileActiveTabRef.current = profileActiveTab;

  useEffect(() => {
    const handleLoyaltyUpdated = (event: Event) => {
      if (!mountedRef.current) return;
      if (skipNextLoyaltyEventFetchRef.current) {
        skipNextLoyaltyEventFetchRef.current = false;
        return;
      }
      loyaltyLoadedForUserRef.current = null;
      const detail = (event as CustomEvent<LoyaltyUpdatedEventDetail | undefined>).detail;
      if (detail && typeof detail.pointsBalance === 'number' && Number.isFinite(detail.pointsBalance)) {
        const nextPoints = Math.max(0, Math.floor(detail.pointsBalance));
        setLoyaltySummary((current) => (current ? { ...current, pointsBalance: nextPoints } : current));
      }
      if (profileActiveTabRef.current === 'rewards' && currentUserIdRef.current) {
        loyaltyLoadedForUserRef.current = currentUserIdRef.current;
        void fetchLoyalty();
      }
    };
    window.addEventListener(LOYALTY_UPDATED_EVENT, handleLoyaltyUpdated);
    return () => {
      window.removeEventListener(LOYALTY_UPDATED_EVENT, handleLoyaltyUpdated);
    };
  }, [fetchLoyalty, mountedRef]);

  useEffect(() => {
    const userId = user?.id ?? null;
    if (!userId) {
      loyaltyLoadedForUserRef.current = null;
      setLoyaltySummary(null);
      setLoyaltyLoadFailed(false);
      return;
    }
    if (profileActiveTab !== 'rewards') return;
    if (loyaltyLoadedForUserRef.current === userId) return;
    loyaltyLoadedForUserRef.current = userId;
    void fetchLoyalty();
    void fetchLoyaltyLedger(0, false, ledgerFilterRef.current);
  }, [fetchLoyalty, fetchLoyaltyLedger, profileActiveTab, user?.id]);

  const fetchClaimableGuestOrders = useCallback(async () => {
    if (!getLocalStorageItem('token') || typeof orderApi?.getClaimableGuestOrders !== 'function') {
      return;
    }
    claimableGuestOrdersAbortRef.current?.abort();
    const abortController = createApiAbortController();
    claimableGuestOrdersAbortRef.current = abortController;
    const requestSeq = claimableGuestOrdersSeqRef.current + 1;
    claimableGuestOrdersSeqRef.current = requestSeq;
    try {
      const request = orderApi.getClaimableGuestOrders({ signal: abortController.signal });
      if (!request || typeof request.then !== 'function') {
        return;
      }
      const response = await request;
      if (!mountedRef.current || abortController.signal.aborted || claimableGuestOrdersSeqRef.current !== requestSeq) {
        return;
      }
      const data = response?.data;
      if (data && Number(data.count || 0) > 0 && Array.isArray(data.orders) && data.orders.length > 0) {
        setClaimableGuestOrders(data);
      } else {
        setClaimableGuestOrders(null);
      }
    } catch (err: unknown) {
      if (!abortController.signal.aborted) {
        reportNonBlockingError('Profile.fetchClaimableGuestOrders', err);
      }
    } finally {
      if (claimableGuestOrdersAbortRef.current === abortController) {
        claimableGuestOrdersAbortRef.current = null;
      }
    }
  }, [mountedRef]);

  useEffect(() => {
    const userId = user?.id ?? null;
    if (!userId) {
      claimableGuestOrdersSeqRef.current += 1;
      claimableGuestOrdersAbortRef.current?.abort();
      setClaimableGuestOrders(null);
      setGuestClaimDismissed(false);
      return;
    }
    void fetchClaimableGuestOrders();
    return () => {
      claimableGuestOrdersSeqRef.current += 1;
      claimableGuestOrdersAbortRef.current?.abort();
    };
  }, [fetchClaimableGuestOrders, user?.id]);

  const dismissGuestClaimBanner = useCallback(() => {
    setGuestClaimDismissed(true);
  }, []);

  const handleClaimGuestOrder = useCallback(async (targetOrderNo?: string) => {
    if (claimingGuestOrderRef.current || typeof orderApi?.claimGuestOrder !== 'function') {
      return;
    }
    const normalizedTarget = targetOrderNo ? normalizeProfileOrderNo(targetOrderNo) : '';
    claimingGuestOrderRef.current = true;
    setClaimingGuestOrderKey(normalizedTarget || 'ALL');
    try {
      const payload = normalizedTarget ? { orderNo: normalizedTarget } : { claimAll: true };
      const response = await orderApi.claimGuestOrder(payload);
      if (!mountedRef.current) {
        return;
      }
      const claimedData = response?.data;
      const claimedCount = Number(
        claimedData?.claimedCount
        ?? (normalizedTarget ? 1 : claimableGuestOrders?.count ?? 0),
      );
      const awardedPoints = Number(claimedData?.totalPointsAwarded ?? 0);
      const nextPointsBalance = Number(claimedData?.newPointsBalance);
      const hasNextPoints = Number.isFinite(nextPointsBalance);
      if (hasNextPoints) {
        const clampedBalance = Math.max(0, Math.floor(nextPointsBalance));
        setLoyaltySummary((current) => (current ? { ...current, pointsBalance: clampedBalance } : current));
      }
      loyaltyLoadedForUserRef.current = null;
      skipNextLoyaltyEventFetchRef.current = true;
      dispatchDomEvent(
        LOYALTY_UPDATED_EVENT,
        hasNextPoints ? { pointsBalance: Math.max(0, Math.floor(nextPointsBalance)) } : undefined,
      );
      announceAccessibleMessage(
        profileLocalizationRef.current.t('pages.profile.guestClaimSuccess', {
          count: Math.max(0, claimedCount),
          points: Math.max(0, awardedPoints),
        }),
        'success',
      );
      if (!normalizedTarget) {
        setClaimableGuestOrders(null);
      } else {
        const claimedSet = new Set(
          (Array.isArray(claimedData?.claimedOrderNos) && claimedData.claimedOrderNos.length > 0
            ? claimedData.claimedOrderNos
            : [normalizedTarget]
          ).map((code) => normalizeProfileOrderNo(code)),
        );
        setClaimableGuestOrders((current) => {
          if (!current) return null;
          const remaining = current.orders.filter((item) => !claimedSet.has(normalizeProfileOrderNo(item.orderNo)));
          if (remaining.length === 0) return null;
          const remainingPoints = remaining.reduce((sum, item) => sum + Number(item.estimatedPoints || 0), 0);
          return {
            ...current,
            count: remaining.length,
            estimatedLoyaltyPoints: remainingPoints,
            orders: remaining,
          };
        });
      }
      await Promise.allSettled([
        Promise.resolve(fetchOrders()),
        Promise.resolve(fetchLoyalty()),
        Promise.resolve(fetchClaimableGuestOrders()),
      ]);
    } catch (err: unknown) {
      if (mountedRef.current) {
        reportNonBlockingError('Profile.claimGuestOrder', err);
        const { t: latestT, language: latestLanguage } = profileLocalizationRef.current;
        announceAccessibleMessage(
          getApiErrorMessage(err, latestT('pages.profile.guestClaimFailed'), latestLanguage),
          'error',
        );
      }
    } finally {
      claimingGuestOrderRef.current = false;
      if (mountedRef.current) {
        setClaimingGuestOrderKey(null);
      }
    }
  }, [claimableGuestOrders?.count, fetchClaimableGuestOrders, fetchLoyalty, fetchOrders, mountedRef]);

  const handleRedeemReward = useCallback(async (rewardCode: string): Promise<ProfileRedeemRewardResult> => {
    const normalizedCode = String(rewardCode || '').trim().toUpperCase();
    if (
      !normalizedCode
      || redeemingRewardCodeRef.current
      || redeemingRewardCode
      || typeof loyaltyApi?.redeemReward !== 'function'
    ) {
      return false;
    }
    redeemingRewardCodeRef.current = normalizedCode;
    setRedeemingRewardCode(normalizedCode);
    const idempotencyKey = createProfileLoyaltyIdempotencyKey(normalizedCode);
    try {
      const response = await loyaltyApi.redeemReward(normalizedCode, { idempotencyKey });
      if (!mountedRef.current) return false;
      const nextPoints = Number(response.data?.pointsBalance);
      const hasNextPoints = Number.isFinite(nextPoints);
      if (hasNextPoints) {
        setLoyaltySummary((current) => (current ? { ...current, pointsBalance: nextPoints } : current));
      }
      loyaltyLoadedForUserRef.current = null;
      dispatchDomEvent('shop:coupons-updated');
      skipNextLoyaltyEventFetchRef.current = true;
      dispatchDomEvent(
        LOYALTY_UPDATED_EVENT,
        hasNextPoints ? { pointsBalance: Math.max(0, Math.floor(nextPoints)) } : undefined,
      );
      announceAccessibleMessage(profileLocalizationRef.current.t('pages.profile.redeemSuccess'), 'success');
      await fetchLoyalty();
      const redeemedCode = String(response.data?.coupon?.code || '').trim();
      if (redeemedCode) {
        return {
          code: redeemedCode,
          couponName: response.data?.coupon?.name || undefined,
          reductionAmount: response.data?.coupon?.reductionAmount,
          thresholdAmount: response.data?.coupon?.thresholdAmount,
        };
      }
      return true;
    } catch (err: unknown) {
      if (!mountedRef.current) return false;
      reportNonBlockingError('Profile.redeemReward', err);
      const { t: latestT, language: latestLanguage } = profileLocalizationRef.current;
      announceAccessibleMessage(getApiErrorMessage(err, latestT('common.apiErrorTitle'), latestLanguage), 'error');
      return false;
    } finally {
      redeemingRewardCodeRef.current = null;
      if (mountedRef.current) {
        setRedeemingRewardCode(null);
      }
    }
  }, [fetchLoyalty, mountedRef, redeemingRewardCode]);

  useCountdownTicker(profileEmailCodeCountdown, setProfileEmailCodeCountdown);

  const {
    handleContinuePayment,
    handleRefreshPayment,
    handleSwitchPaymentMethod,
    loadPaymentChannels,
    refreshPaymentState,
  } = useProfilePaymentActions({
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
  });

  const {
    closeAddressModal,
    handleDeleteAddress,
    handleSaveAddress,
    handleSetDefault,
    loadProfileRegionOptions,
    openAddressModal,
  } = useProfileAddressActions({
    addressForm,
    addressSubmitting,
    addressesStale,
    editingAddress,
    fetchAddresses,
    language,
    mountedRef,
    regionOptions,
    regionOptionsLanguage,
    setAddressModalVisible,
    setAddressSubmitting,
    setEditingAddress,
    setRegionOptions,
    setRegionOptionsLanguage,
    setRegionOptionsLoading,
    t,
  });

  const {
    closePetModal,
    handleDeletePet,
    handleSavePet,
    openPetModal,
  } = useProfilePetActions({
    editingPet,
    fetchPetProfiles,
    language,
    mountedRef,
    petForm,
    petSubmitting,
    setEditingPet,
    setPetModalVisible,
    setPetSubmitting,
    t,
  });

  const {
    closePasswordModal,
    handleChangePassword,
    handleEditProfile,
    handleSendProfileEmailCode,
    openEditModal,
  } = useProfileAccountActions({
    editForm,
    emailCodeEnabled,
    fetchUserInfo,
    language,
    mountedRef,
    passwordForm,
    profileEmailCodeSending,
    profileSubmitting,
    passwordSubmitting,
    setEditModalVisible,
    setPasswordModalVisible,
    setPasswordSubmitting,
    setProfileEmailCodeCountdown,
    setProfileEmailCodeSending,
    setProfileEmailCodeSentTo,
    setProfileEmailCodeTtlMinutes,
    setProfileSubmitting,
    t,
    user,
  });

  const {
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
  } = useProfileOrderActions({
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
    selectedOrder,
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
  });

  useProfilePaymentReturn({
    fetchOrders,
    handleContinuePayment,
    hydrateOrderByOrderNo,
    isPaymentReturnIncomplete,
    mountedRef,
    ordersInitialLoadComplete,
    ordersRef,
    paymentChannels,
    paymentChannelsLoaded,
    paymentReturnOrderId,
    paymentReturnOrderNo,
    paymentReturnStatus,
    paymentReturnSyncSeqRef,
    profileLocalizationRef,
    searchParams,
    setOrderPayments,
    setOrderSearchText,
    setOrderStatusFilter,
    setProfileActiveTab,
    setSearchParams,
    setSelectedPayment,
    setSelectedPaymentMethod,
  });

  const selectedPaymentOrderId = selectedOrder?.id;
  const pollPaymentState = useCallback(async () => {
    if (!selectedPaymentOrderId || !mountedRef.current) return;
    const isActive = () => mountedRef.current;
    try {
      await refreshPaymentState(selectedPaymentOrderId, isActive);
    } catch (error) {
      if (isActive()) reportNonBlockingError('Profile.pollPaymentState', error);
    }
  }, [refreshPaymentState, selectedPaymentOrderId]);

  useVisiblePolling({
    enabled: process.env.NODE_ENV !== 'test' && paymentModalVisible && Boolean(selectedPaymentOrderId),
    intervalMs: 5000,
    run: pollPaymentState,
  });

  useEffect(() => {
    let disposed = false;
    void loadPaymentChannels(() => !disposed && mountedRef.current);
    return () => {
      disposed = true;
    };
  }, [loadPaymentChannels]);

  const openSupport = useCallback(() => {
    if (!getLocalStorageItem('token')) {
      announceAccessibleMessage(t('messages.loginRequired'), 'warning');
      navigate(buildLoginUrlFromWindow());
      return;
    }
    dispatchDomEvent('shop:open-support');
  }, [navigate, t]);

  const openEnhancedReturnModal = useCallback((order: OrderCustomer) => {
    setReturnImageUrls([]);
    setSelectedReturnQuantities({});
    setReturnPreview(null);
    setReturnPreviewUnavailable(false);
    openReturnModal(order);
  }, [openReturnModal]);

  const handleSetReturnRequestOrder = useCallback((order: OrderCustomer | null) => {
    if (!order) {
      setReturnImageUrls([]);
      setSelectedReturnQuantities({});
      setReturnPreview(null);
      setReturnPreviewLoading(false);
      setReturnPreviewUnavailable(false);
    }
    setReturnRequestOrder(order);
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
    const orderId = returnRequestOrder?.id;
    if (!orderId || typeof orderApi?.previewReturn !== 'function') {
      returnPreviewSeqRef.current += 1;
      setReturnPreview(null);
      setReturnPreviewLoading(false);
      setReturnPreviewUnavailable(false);
      return;
    }
    const requestSeq = returnPreviewSeqRef.current + 1;
    returnPreviewSeqRef.current = requestSeq;
    setReturnPreview(null);
    setReturnPreviewLoading(true);
    setReturnPreviewUnavailable(false);
    const timer = window.setTimeout(() => {
      const abortController = createApiAbortController();
      returnPreviewAbortRef.current = abortController;
      const previewRequest = orderApi.previewReturn(
        orderId,
        selectedReturnItems.length > 0 ? selectedReturnItems : undefined,
        { signal: abortController.signal },
      );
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
  }, [mountedRef, returnRequestOrder?.id, selectedReturnItems]);

  const handleUploadReturnImage = useCallback(async (file: File) => {
    if (uploadingReturnImage || requestingReturn) return ShopUpload.LIST_IGNORE;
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
      const response = await orderApi.uploadReturnImage(file);
      if (!mountedRef.current) return ShopUpload.LIST_IGNORE;
      const uploadedUrl = String(response.data?.imageUrl || '').trim();
      if (uploadedUrl) {
        setReturnImageUrls((prev) => [...prev, uploadedUrl].slice(0, 4));
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(err, t('pages.review.imageUploadFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setUploadingReturnImage(false);
    }
    return ShopUpload.LIST_IGNORE;
  }, [language, mountedRef, requestingReturn, returnImageUrls.length, t, uploadingReturnImage]);

  const handleRemoveReturnImage = useCallback((url: string) => {
    setReturnImageUrls((prev) => prev.filter((item) => item !== url));
  }, []);

  const submitReturnRequestWithDetails = useCallback(async () => {
    if (!returnRequestOrder || requestingReturn || uploadingReturnImage || returnPreview?.withinReturnWindow === false) return;
    const normalized = normalizeReturnReason(returnReason);
    if (!isReturnReasonReady(normalized)) {
      announceAccessibleMessage(t('pages.profile.returnReasonRequired'), 'warning');
      return;
    }
    const chosenItems = Object.entries(selectedReturnQuantities)
      .map(([idKey, qty]) => ({ orderItemId: Number(idKey), quantity: Math.floor(Number(qty) || 0) }))
      .filter((entry) => entry.orderItemId > 0 && entry.quantity > 0);
    if (returnImageUrls.length === 0 && chosenItems.length === 0) {
      await handleReturnOrder();
      return;
    }
    setRequestingReturn(true);
    try {
      await orderApi.requestReturn(returnRequestOrder.id, {
        reason: normalized,
        ...(returnImageUrls.length > 0 ? { imageUrls: returnImageUrls } : {}),
        ...(chosenItems.length > 0 ? { items: chosenItems } : {}),
      });
      if (!mountedRef.current) return;
      setReturnRequestOrder(null);
      setReturnReason('');
      setReturnImageUrls([]);
      setSelectedReturnQuantities({});
      loyaltyLoadedForUserRef.current = null;
      dispatchDomEvent(LOYALTY_UPDATED_EVENT);
      announceAccessibleMessage(t('pages.profile.returnRequested'), 'success');
      void fetchOrders();
    } catch (err: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.returnFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setRequestingReturn(false);
    }
  }, [
    fetchOrders,
    handleReturnOrder,
    language,
    mountedRef,
    requestingReturn,
    returnImageUrls,
    returnReason,
    returnRequestOrder,
    returnPreview?.withinReturnWindow,
    selectedReturnQuantities,
    t,
    uploadingReturnImage,
  ]);

  const handleCancelReturn = useCallback(async (order: OrderCustomer) => {
    if (!order?.id || order.status !== 'RETURN_REQUESTED' || cancelingReturnRef.current) return;
    if (typeof orderApi?.cancelReturn !== 'function') return;
    cancelingReturnRef.current = true;
    setCancelingReturnOrderId(order.id);
    try {
      const response = await orderApi.cancelReturn(order.id);
      if (!mountedRef.current) return;
      const updated = response?.data;
      if (updated) {
        setSelectedOrder((current) => (current?.id === updated.id ? updated : current));
      }
      announceAccessibleMessage(t('pages.orderTracking.returnWithdrawn'), 'success');
      loyaltyLoadedForUserRef.current = null;
      dispatchDomEvent(LOYALTY_UPDATED_EVENT);
      await fetchOrders();
    } catch (err: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(err, t('pages.orderTracking.returnWithdrawFailed'), language), 'error');
      }
    } finally {
      cancelingReturnRef.current = false;
      if (mountedRef.current) setCancelingReturnOrderId(null);
    }
  }, [fetchOrders, language, mountedRef, t]);

  useEffect(() => {
    const orderId = Number(selectedOrder?.id || 0);
    if (!orderDetailVisible || !orderId || typeof orderApi?.getTimeline !== 'function') {
      orderTimelineSeqRef.current += 1;
      orderTimelineAbortRef.current?.abort();
      orderTimelineAbortRef.current = null;
      setSelectedOrderTimeline([]);
      setSelectedOrderTimelineLoading(false);
      return;
    }
    orderTimelineAbortRef.current?.abort();
    const abortController = createApiAbortController();
    orderTimelineAbortRef.current = abortController;
    const requestSeq = orderTimelineSeqRef.current + 1;
    orderTimelineSeqRef.current = requestSeq;
    setSelectedOrderTimeline([]);
    setSelectedOrderTimelineLoading(true);
    Promise.resolve(orderApi.getTimeline(orderId, undefined, { signal: abortController.signal }))
      .then((res) => {
        if (!mountedRef.current || abortController.signal.aborted || orderTimelineSeqRef.current !== requestSeq) return;
        setSelectedOrderTimeline(Array.isArray(res?.data) ? res.data : []);
      })
      .catch((error) => {
        if (!mountedRef.current || abortController.signal.aborted || orderTimelineSeqRef.current !== requestSeq) return;
        reportNonBlockingError('Profile.fetchOrderTimeline', error);
      })
      .finally(() => {
        if (orderTimelineAbortRef.current === abortController) {
          orderTimelineAbortRef.current = null;
        }
        if (mountedRef.current && orderTimelineSeqRef.current === requestSeq) {
          setSelectedOrderTimelineLoading(false);
        }
      });
    return () => {
      abortController.abort();
    };
  }, [mountedRef, orderDetailVisible, selectedOrder?.id]);

  const openPreShipmentCancelModal = useCallback((order: OrderCustomer) => {
    setCancelPreShipmentOrder(order);
    setCancelPreShipmentReason('');
    setCancelPreShipmentManualHint(false);
  }, []);

  const closePreShipmentCancelModal = useCallback(() => {
    setCancelPreShipmentOrder(null);
    setCancelPreShipmentReason('');
    setCancelPreShipmentManualHint(false);
  }, []);

  const handleConfirmPreShipmentCancel = useCallback(async () => {
    if (!cancelPreShipmentOrder || cancellingPreShipment) return;
    setCancellingPreShipment(true);
    setCancelPreShipmentManualHint(false);
    try {
      const response = await orderApi.cancelOrder(cancelPreShipmentOrder.id, {
        reason: cancelPreShipmentReason.trim() || undefined,
      });
      if (!mountedRef.current) return;
      const wasRefunded = Boolean(response.data?.refunded || response.data?.status === 'REFUNDED');
      announceAccessibleMessage(
        wasRefunded ? t('pages.orderTracking.cancelOrderRefunded') : t('pages.orderTracking.cancelOrderSuccess'),
        'success',
      );
      dispatchDomEvent('shop:coupons-updated');
      loyaltyLoadedForUserRef.current = null;
      dispatchDomEvent(LOYALTY_UPDATED_EVENT);
      closePreShipmentCancelModal();
      void fetchOrders();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const status = Number((err as { response?: { status?: number } })?.response?.status);
      if (status === 409) {
        setCancelPreShipmentManualHint(true);
        announceAccessibleMessage(t('pages.orderTracking.cancelManualRefundHint'), 'warning');
      } else {
        announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.cancelFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setCancellingPreShipment(false);
    }
  }, [cancelPreShipmentOrder, cancelPreShipmentReason, cancellingPreShipment, closePreShipmentCancelModal, fetchOrders, language, mountedRef, t]);

  const openEditShippingModal = useCallback((order: OrderCustomer) => {
    setEditShippingOrder(order);
    setEditShippingAddress(String(order.shippingAddress || ''));
    setEditRecipientName(String(order.recipientName || ''));
    setEditRecipientPhone(String(order.recipientPhone || ''));
    setEditCustomerNote(String(order.customerNote || ''));
  }, []);

  const closeEditShippingModal = useCallback(() => {
    setEditShippingOrder(null);
  }, []);

  const handleSaveShippingAddress = useCallback(async () => {
    if (!editShippingOrder || savingShippingAddress || !editShippingAddress.trim()) return;
    setSavingShippingAddress(true);
    try {
      const response = await orderApi.updateShippingAddress(editShippingOrder.id, {
        shippingAddress: editShippingAddress.trim(),
        recipientName: editRecipientName.trim() || undefined,
        recipientPhone: editRecipientPhone.trim() || undefined,
        customerNote: editCustomerNote.trim() || null,
      });
      if (!mountedRef.current) return;
      const updated = response.data;
      if (updated) {
        setOrders((prev) => prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
        setSelectedOrder((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
      }
      announceAccessibleMessage(t('pages.orderTracking.shippingAddressUpdated'), 'success');
      closeEditShippingModal();
      void fetchOrders();
    } catch (err: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(err, t('pages.profile.addressSaveFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setSavingShippingAddress(false);
    }
  }, [closeEditShippingModal, editCustomerNote, editRecipientName, editRecipientPhone, editShippingAddress, editShippingOrder, fetchOrders, language, mountedRef, savingShippingAddress, t]);

  const handleSaveTaxInvoice = useCallback(async (orderId: number, payload: OrderInvoicePayload) => {
    const response = await orderApi.updateInvoice(orderId, payload);
    const updated = response.data;
    if (mountedRef.current && updated) {
      setOrders((prev) => prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
      setSelectedOrder((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
    }
    return updated;
  }, [mountedRef]);

  const loadSelectedOrderReceipt = useMemo(() => {
    const orderId = selectedOrder?.id;
    if (!orderId || typeof orderApi?.getReceipt !== 'function') return undefined;
    return async (signal: AbortSignal) => {
      const response = await orderApi.getReceipt(orderId, undefined, { signal });
      return response.data;
    };
  }, [selectedOrder?.id]);

  const afterSaleStatuses = [...PROFILE_AFTER_SALE_STATUSES];
  const orderStatusTabs = buildProfileOrderStatusTabs(t);
  const filteredOrders = filterProfileOrders({
    orders,
    orderStatusFilter,
    orderSearchText,
    orderItemsByOrderId,
    resolveItemName: profileOrderItemName,
    serverKeywordApplied: Boolean(debouncedOrderSearch),
  });
  const dateLocale = resolveProfileDateLocale(language);
  const { formatMoney, currency } = useMarket();
  const paymentOptions = createPaymentMethodOptions(t, paymentChannels, { currency });
  const paymentMethodDetails = createPaymentMethodDetails(paymentChannels, { currency });
  const selectedPaymentMethodDetail = paymentMethodDetails.find((method) => method.value === selectedPaymentMethod);
  const selectedPaymentStatus = normalizeStatusCode(selectedPayment?.status);
  const selectedPaymentPaid = selectedPaymentStatus === 'PAID';
  const selectedPaymentFailed = selectedPaymentStatus === 'FAILED';
  const selectedPaymentReconcileRequired = selectedPaymentStatus === 'RECONCILE_REQUIRED';
  const selectedPaymentRecovery = getPaymentRecoveryState(selectedPayment);
  const selectedPaymentExpiredOrFailed = selectedPaymentFailed || selectedPaymentRecovery.isExpired;
  const {
    pendingPaymentCount: rawPendingPaymentCount,
    inTransitCount: rawInTransitCount,
    afterSaleCount: rawAfterSaleCount,
    returnableOrdersCount,
    returnApprovedCount,
    returnShippedCount,
    returnRefundingCount,
    ordersStale,
    defaultAddressReady,
    completedPetProfiles,
    petProfileProgress,
    petsMissingBirthdayCount,
    petsMissingFitCount,
    completeAddressCount,
    addressesMissingPhoneCount,
    addressesMissingDetailCount,
    addressReadinessProgress,
    accountHealthScore,
  } = deriveProfileDashboardMetrics({
    orders,
    ordersLoadFailed,
    addresses,
    petProfiles,
    user,
  });
  const pendingPaymentCount = orderSummary ? Number(orderSummary.pendingPayment ?? rawPendingPaymentCount) : rawPendingPaymentCount;
  const inTransitCount = orderSummary ? Number(orderSummary.shipped ?? rawInTransitCount) : rawInTransitCount;
  const afterSaleCount = orderSummary ? Number(orderSummary.afterSales ?? rawAfterSaleCount) : rawAfterSaleCount;
  const nextReturnDeadline = useMemo(
    () => resolveNextReturnDeadlineLabel(orders, dateLocale),
    [dateLocale, orders],
  );
  const afterSaleFocusText = buildProfileAfterSaleFocusText({
    t,
    ordersStale,
    returnApprovedCount,
    returnShippedCount,
    returnRefundingCount,
    returnableOrdersCount,
    nextReturnDeadline,
  });
  const petCompletenessText = buildProfilePetCompletenessText({
    t,
    petProfilesLength: petProfiles.length,
    petProfileProgress,
    completedPetProfiles,
  });
  const petProfileFocus = resolveProfilePetFocus(petProfiles);
  const petProfileFocusText = buildProfilePetFocusText({ t, petProfiles });
  const addressReadinessText = buildProfileAddressReadinessText({
    t,
    addressesLength: addresses.length,
    addressReadinessProgress,
  });
  const petTypeLabel = (value?: string) => resolveProfilePetTypeLabel(value, t);
  const petSizeLabel = (value?: string) => resolveProfilePetSizeLabel(value, t);
  const profilePetShoppingFocus = resolveProfilePetShoppingFocus(petProfiles);
  const openPetShoppingPath = (pet?: PetProfile | null) => {
    const targetPet = pet || profilePetShoppingFocus;
    navigate(buildProfilePetShoppingPath(targetPet));
  };
  const getOrderActionHint = (order: OrderCustomer): OrderActionHint => getOrderActionHintHelper({
    order,
    ordersStale,
    dateLocale,
    t,
  });
  const syncProfileTabToUrl = useCallback((tabKey: string) => {
    const nextTab = normalizeProfileTab(tabKey) || 'info';
    setProfileActiveTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === 'info') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', nextTab);
    }
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const openProfileTab = (tabKey: string) => {
    syncProfileTabToUrl(tabKey);
    if (tabKey === 'orders') {
      setOrderStatusFilter('all');
    }
  };
  const openAddressSetup = () => {
    syncProfileTabToUrl('addresses');
    openAddressModal();
  };
  const openOrdersWithFilter = (filter: string) => {
    syncProfileTabToUrl('orders');
    setOrderStatusFilter(filter);
  };

  if (authRequired) {
    return <ProfileAuthGateShell language={language} t={t} navigate={navigate} />;
  }

  if (loading || !user) {
    return <ProfileLoadingShell t={t} />;
  }


  const {
    selectedOrderTrackActionLabel,
    editProfileActionLabel,
    changePasswordActionLabel,
    saveAddressActionLabel,
    profilePhoneInputLabel,
    addressPhoneInputLabel,
    addressRegionInputLabel,
    savePetActionLabel,
    submitReturnShipmentActionLabel,
    submitReturnRequestActionLabel,
    openPaymentActionLabel,
    refreshPaymentActionLabel,
    retryPaymentChannelsActionLabel,
    closePaymentActionLabel,
    profilePendingPayActionLabel,
    profileInTransitActionLabel,
    profileAfterSaleActionLabel,
    profileCompletionActionLabel,
    orderListContextLabel,
    orderSearchInputLabel,
    reorderSelectedOrderActionLabel,
    returnTrackingInputLabel,
    returnReasonInputLabel,
    paymentMethodSelectLabel,
    paymentLinkActionLabel,
  } = buildProfileActionLabels({
    t,
    user,
    selectedOrder,
    editingAddress,
    editingPet,
    returnShipmentOrder,
    returnRequestOrder,
    pendingPaymentCount,
    inTransitCount,
    afterSaleCount,
    defaultAddressReady,
    petProfileProgress,
    addressReadinessProgress,
    orderStatusTabs,
    orderStatusFilter,
    orders,
    filteredOrders,
  });

  const shellProps: ProfileMainShellProps = buildProfileMainShellProps({
    language,
    t,
    user,
    defaultAddressReady,
    petProfileFocusText,
    addressReadinessText,
    openProfileTab,
    openAddressSetup,
    orders,
    orderSummary,
    ordersTotal: orderSummary ? Number(orderSummary.all ?? ordersTotal) : ordersTotal,
    hasMoreOrders,
    loadingMoreOrders,
    loadMoreOrders,
    petProfiles,
    addresses,
    accountHealthScore,
    profilePendingPayActionLabel,
    pendingPaymentCount,
    openOrdersWithFilter,
    profileInTransitActionLabel,
    inTransitCount,
    profileAfterSaleActionLabel,
    afterSaleCount,
    profileCompletionActionLabel,
    petProfileProgress,
    profileActiveTab,
    openEditModal,
    setPasswordModalVisible,
    addressReadinessProgress,
    addressesLoadFailed,
    addressesMissingDetailCount,
    addressesMissingPhoneCount,
    addressesStale,
    fetchAddresses,
    handleDeleteAddress,
    handleSetDefault,
    navigate,
    openAddressModal,
    afterSaleFocusText,
    afterSaleStatuses,
    claimableGuestOrders,
    claimingGuestOrderKey,
    confirmReceiptOrder,
    dateLocale,
    dismissGuestClaimBanner,
    fetchOrders,
    filteredOrders,
    formatMoney,
    formatOrderStatusLabel,
    getOrderActionHint,
    getOrderStatusColor,
    guestClaimDismissed,
    handleBuyAgainOrder,
    handleCancelOrder,
    handleCancelReturn,
    cancelingReturnOrderId,
    handleClaimGuestOrder,
    handleContinuePayment,
    handleTrackShipment,
    handleViewOrder,
    isPaymentReturnIncomplete,
    isPaymentReturnSuccess,
    isReturnableOrder,
    openProductDetail,
    openPreShipmentCancelModal,
    openEditShippingModal,
    openReturnModal: openEnhancedReturnModal,
    openSupport,
    orderItemPreviewFailedByOrderId,
    orderItemsByOrderId,
    orderListContextLabel,
    orderSearchInputLabel,
    orderSearchText,
    orderStatusFilter,
    orderStatusTabs,
    ordersLoadFailed,
    ordersStale,
    payingOrderId,
    paymentReturnOrderNo,
    paymentReturnStatus,
    profileOrderItemName,
    returnApprovedCount,
    returnableOrdersCount,
    setOrderSearchText,
    setOrderStatusFilter,
    setReturnShipmentOrder,
    setReturnTrackingNumber,
    handleDeletePet,
    openPetModal,
    openPetShoppingPath,
    petCompletenessText,
    petProfileFocus,
    petSizeLabel,
    petTypeLabel,
    petsMissingBirthdayCount,
    petsMissingFitCount,
    profilePetShoppingFocus,
    addressForm,
    addressModalVisible,
    addressPhoneInputLabel,
    addressRegionInputLabel,
    addressSubmitting,
    changePasswordActionLabel,
    closeAddressModal,
    closePasswordModal,
    closePetModal,
    editForm,
    editModalVisible,
    editProfileActionLabel,
    editingAddress,
    editingPet,
    emailCodeEnabled,
    handleChangePassword,
    handleEditProfile,
    handleSaveAddress,
    handleSavePet,
    handleSendProfileEmailCode,
    loadProfileRegionOptions,
    passwordForm,
    passwordModalVisible,
    passwordSubmitting,
    petForm,
    petModalVisible,
    petSubmitting,
    profileEmailChanged,
    profileEmailCodeCountdown,
    profileEmailCodeSending,
    profileEmailCodeSentTo,
    profileEmailCodeTtlMinutes,
    profilePhoneInputLabel,
    profileSubmitting,
    regionOptions,
    regionOptionsLoading,
    saveAddressActionLabel,
    savePetActionLabel,
    setAddressModalVisible,
    setEditModalVisible,
    setEditingAddress,
    setEditingPet,
    setPetModalVisible,
    setProfileEmailCodeCountdown,
    setProfileEmailCodeSentTo,
    formatPaymentStatusLabel,
    getPaymentStatusColor,
    handleReorder,
    handleSaveTaxInvoice,
    loadSelectedOrderReceipt,
    handleReturnOrder: submitReturnRequestWithDetails,
    handleConfirmPreShipmentCancel,
    handleSaveShippingAddress,
    handleUploadReturnImage,
    handleRemoveReturnImage,
    closePreShipmentCancelModal,
    closeEditShippingModal,
    cancelPreShipmentOrder,
    cancelPreShipmentReason,
    cancelPreShipmentManualHint,
    cancellingPreShipment,
    setCancelPreShipmentReason,
    editShippingOrder,
    editShippingAddress,
    editRecipientName,
    editRecipientPhone,
    editCustomerNote,
    savingShippingAddress,
    setEditShippingAddress,
    setEditRecipientName,
    setEditRecipientPhone,
    setEditCustomerNote,
    returnImageUrls,
    uploadingReturnImage,
    returnOrderItems: returnRequestOrder ? (orderItemsByOrderId[returnRequestOrder.id] || []) : [],
    selectedReturnQuantities,
    setSelectedReturnQuantities,
    returnPreview,
    returnPreviewLoading,
    returnPreviewUnavailable,
    returnWindowDays: appConfig.returnWindowDays ?? 0,
    orderDetailVisible,
    orderItems,
    orderPayments,
    reorderSelectedOrderActionLabel,
    reordering,
    reorderingOrderId,
    selectedOrder,
    selectedOrderTimeline,
    selectedOrderTimelineLoading,
    selectedOrderTrackActionLabel,
    setOrderDetailVisible,
    handleSubmitReturnShipment,
    requestingReturn,
    returnReason,
    returnReasonInputLabel,
    returnRequestOrder,
    returnShipmentOrder,
    returnTrackingInputLabel,
    returnTrackingNumber,
    setReturnReason,
    setReturnRequestOrder: handleSetReturnRequestOrder,
    setTrackingVisible,
    submitReturnRequestActionLabel,
    submitReturnShipmentActionLabel,
    submittingReturnShipment,
    selectedTrackingCarrierCode,
    selectedTrackingNumber,
    selectedTrackingOrderId,
    trackingVisible,
    closePaymentActionLabel,
    handleRefreshPayment,
    handleSwitchPaymentMethod,
    loadPaymentChannels,
    openPaymentActionLabel,
    paymentChannelsError,
    paymentChannelsLoading,
    paymentLinkActionLabel,
    paymentMethodSelectLabel,
    paymentModalVisible,
    paymentOptions,
    refreshPaymentActionLabel,
    refreshingPayment,
    switchingPaymentMethod,
    retryPaymentChannelsActionLabel,
    selectedPayment,
    selectedPaymentExpiredOrFailed,
    selectedPaymentFailed,
    selectedPaymentMethod,
    selectedPaymentMethodDetail,
    selectedPaymentPaid,
    selectedPaymentReconcileRequired,
    selectedPaymentRecovery,
    setPaymentModalVisible,
    setSelectedPaymentMethod,
    confirmingReceipt,
    handleConfirmReceipt,
    receiptConfirmOrder,
    setReceiptConfirmOrder,
    fetchLoyalty,
    handleRedeemReward,
    ledgerFilter,
    ledgerHasMore,
    ledgerItems,
    ledgerLoading,
    loyaltyLoadFailed,
    loyaltyLoading,
    loyaltySummary,
    onChangeLedgerFilter: handleChangeLedgerFilter,
    onLoadMoreLedger: handleLoadMoreLedger,
    redeemingRewardCode,
    myReviews,
    myReviewsLoading,
    myReviewsLoadFailed,
    myReviewsPage,
    myReviewsTotalPages,
    myReviewsTotal,
    fetchMyReviews,
    myQuestions,
    myQuestionsLoading,
    myQuestionsLoadFailed,
    myQuestionsPage,
    myQuestionsTotalPages,
    myQuestionsTotal,
    deletingQuestionId,
    updatingQuestionId,
    fetchMyQuestions,
    onDeleteQuestion: handleDeleteMyQuestion,
    onUpdateQuestion: handleUpdateMyQuestion,
  });

  return (
    <>
      <ProfileMainShell {...shellProps} />
      <ReorderSummaryModal
        summary={reorderSummary}
        preview={reorderPreview}
        confirmingReorder={reordering}
        onConfirmReorder={() => { void handleConfirmReorderPreview(reorderPreview?.orderId); }}
        onClose={() => {
          setReorderPreview(null);
          setReorderSummary(null);
        }}
        onGoToCart={() => {
          setReorderPreview(null);
          setReorderSummary(null);
          setOrderDetailVisible(false);
          navigate('/cart');
        }}
        formatMoney={formatMoney}
        t={t}
      />
    </>
  );
};

export default Profile;
