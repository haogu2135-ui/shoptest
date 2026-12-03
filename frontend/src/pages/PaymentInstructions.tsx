import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { createApiAbortController, orderApi, paymentApi } from '../api';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import type { OrderCustomer, PaymentChannel, PaymentCustomer } from '../types';
import { dispatchDomEvent } from '../utils/domEvents';
import { formatSafeDateTime } from '../utils/dateFormat';
import { loadGuestSupportContext, normalizeGuestSupportContext, saveGuestSupportContext } from '../utils/guestSupportContext';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { getLocalStorageItem } from '../utils/safeStorage';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopModal from '../components/ShopModal';
import ShopSelect from '../components/ShopSelect';
import ShopButton from '../components/ShopButton';
import { getApiErrorMessage } from '../utils/apiError';
import { paymentMethodLabel } from '../utils/paymentMethods';
import { getPaymentRecoveryState, navigateToCommercialPaymentUrl } from '../utils/paymentRecovery';
import { PaymentInstructionsPanels } from './paymentInstructionsPanels';
import { PaymentInstructionsStickyBars } from './paymentInstructionsStickyBars';
import './PaymentInstructions.css';

const PAYMENT_STATUS_POLL_MS = 12000;
const PAYMENT_ORDER_LOOKUP_PAGE_SIZE = 50;
const PAYMENT_ORDER_LOOKUP_MAX_PAGES = 10;
const FULFILLED_ORDER_STATUSES = new Set([
  'PENDING_SHIPMENT',
  'SHIPPED',
  'DELIVERED',
  'COMPLETED',
  'RETURN_REQUESTED',
  'RETURN_APPROVED',
  'RETURN_SHIPPED',
  'RETURN_REFUNDING',
  'RETURNED',
]);
const KNOWN_PAYMENT_STATUS_KEYS = new Set([
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'REFUNDING',
  'REFUNDED',
  'RECONCILE_REQUIRED',
  'PENDING_PAYMENT',
  'PENDING_SHIPMENT',
  'SHIPPED',
  'DELIVERED',
  'COMPLETED',
  'CANCELLED',
  'RETURN_REQUESTED',
  'RETURN_APPROVED',
  'RETURN_SHIPPED',
  'RETURN_REFUNDING',
  'RETURNED',
]);

const cleanParam = (value: string | null, maxLength = 120) => {
  const raw = String(value || '');
  let cleaned = '';
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    cleaned += code <= 31 || code === 127 ? ' ' : raw[index];
  }
  return cleaned.trim().slice(0, maxLength);
};

const normalizeCurrencyCode = (value?: string | null) => {
  const currency = String(value || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(currency) ? currency : 'MXN';
};

const currencyLocale = (currency: string, language: string) => {
  if (currency === 'CNY') return 'zh-CN';
  if (currency === 'MXN') return 'es-MX';
  return language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
};

const formatPaymentAmount = (amount: number, currency: string, language: string) => {
  const normalizedCurrency = normalizeCurrencyCode(currency);
  try {
    return new Intl.NumberFormat(currencyLocale(normalizedCurrency, language), {
      style: 'currency',
      currency: normalizedCurrency,
    }).format(amount);
  } catch (error) {
    reportNonBlockingError('PaymentInstructions.formatPaymentAmount', error);
    return new Intl.NumberFormat(currencyLocale('MXN', language), {
      style: 'currency',
      currency: 'MXN',
    }).format(amount);
  }
};

const normalizePaymentStatus = (value?: string | null) => String(value || '').trim().toUpperCase();

const buildGuestRegisterUrl = (orderNo?: string | null, email?: string | null) => {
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

export const formatPaymentCountdown = (remainingMs: number): string => {
  const safeMs = Number.isFinite(remainingMs) ? Math.max(0, remainingMs) : 0;
  const totalSeconds = Math.ceil(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
};

const findOrderByNumber = (orders: OrderCustomer[], normalizedOrderNo: string) => {
  const target = normalizedOrderNo.toUpperCase();
  for (const item of orders) {
    if (String(item.orderNo || '').toUpperCase() === target) return item;
  }
  return null;
};

const findChannelCurrency = (channels: PaymentChannel[], code: string) => {
  for (const item of channels) {
    if (item.code === code) return item.currency;
  }
  return undefined;
};

const PaymentInstructions: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { orderNo = '' } = useParams();
  const [searchParams] = useSearchParams();
  const { t, language } = useLanguage();
  usePageTitle(t('pages.paymentInstructions.title'));
  useDocumentMeta({
    title: t('pages.paymentInstructions.title'),
    description: t('common.siteDescription'),
    path: location.pathname,
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });
  const [order, setOrder] = useState<OrderCustomer | null>(null);
  const [payment, setPayment] = useState<PaymentCustomer | null>(null);
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>([]);
  const [verifying, setVerifying] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [orderNoCopied, setOrderNoCopied] = useState(false);
  const [retryModalOpen, setRetryModalOpen] = useState(false);
  const [retryChannel, setRetryChannel] = useState('');
  const [retryingPayment, setRetryingPayment] = useState(false);
  const [loadingRetryChannels, setLoadingRetryChannels] = useState(false);
  const [retryChannels, setRetryChannels] = useState<PaymentChannel[]>([]);
  const copyResetTimerRef = useRef<number | null>(null);
  const verifyRequestSeqRef = useRef(0);
  const refreshRequestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const channelAbortRef = useRef<AbortController | null>(null);
  const verifyAbortRef = useRef<AbortController | null>(null);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const normalizedOrderNo = cleanParam(orderNo, 80);
  const searchQuery = searchParams.toString();
  const guestEmailFromQuery = searchParams.get('guestEmail') || searchParams.get('email') || '';
  const queryGuestContext = useMemo(
    () => normalizeGuestSupportContext({
      orderNo: normalizedOrderNo,
      email: guestEmailFromQuery,
    }),
    [normalizedOrderNo, guestEmailFromQuery],
  );
  const storedGuestContext = useMemo(() => {
    if (queryGuestContext) return queryGuestContext;
    const context = loadGuestSupportContext();
    if (!context || !normalizedOrderNo) return null;
    return context.orderNo.toUpperCase() === normalizedOrderNo.toUpperCase() ? context : null;
  }, [normalizedOrderNo, queryGuestContext]);
  const [manualGuestEmail, setManualGuestEmail] = useState('');
  const [guestEmailInput, setGuestEmailInput] = useState('');
  const guestEmail = storedGuestContext?.email || manualGuestEmail;
  const isAuthenticated = Boolean(getLocalStorageItem('token'));
  const canVerify = Boolean(normalizedOrderNo && (guestEmail || isAuthenticated));
  const normalizeGuestEmailInput = (value: unknown) => cleanParam(String(value || '').toLowerCase(), 120);
  const applyGuestEmailForVerify = () => {
    const email = normalizeGuestEmailInput(guestEmailInput);
    if (!email || !email.includes('@') || email.startsWith('@') || email.endsWith('@')) {
      announceAccessibleMessage(t('pages.paymentInstructions.guestEmailInvalid'), 'warning');
      return;
    }
    if (normalizedOrderNo) {
      saveGuestSupportContext({ orderNo: normalizedOrderNo, email });
    }
    setManualGuestEmail(email);
    setGuestEmailInput(email);
    setVerifyError('');
    setReloadToken((value) => value + 1);
  };
  useEffect(() => {
    if (guestEmail && !guestEmailInput) {
      setGuestEmailInput(guestEmail);
    }
  }, [guestEmail, guestEmailInput]);

  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
      channelAbortRef.current?.abort();
      verifyAbortRef.current?.abort();
      refreshRequestSeqRef.current += 1;
      refreshAbortRef.current?.abort();
    };
  }, []);

  const openTrackOrder = () => {
    if (normalizedOrderNo) {
      if (guestEmail) {
        saveGuestSupportContext({ orderNo: normalizedOrderNo, email: guestEmail });
      }
      navigate(`/track-order?orderNo=${encodeURIComponent(normalizedOrderNo)}`);
      return;
    }
    navigate('/track-order');
  };

  const openSupport = () => {
    if (normalizedOrderNo && guestEmail) {
      saveGuestSupportContext({ orderNo: normalizedOrderNo, email: guestEmail });
      dispatchDomEvent('shop:open-support', { orderNo: normalizedOrderNo, email: guestEmail });
      return;
    }
    dispatchDomEvent('shop:open-support');
  };

  const openOrders = () => {
    if (isAuthenticated) {
      navigate('/profile?tab=orders');
      return;
    }
    openTrackOrder();
  };

  useEffect(() => {
    if (!searchQuery) return;
    const sanitized = new URLSearchParams(searchQuery);
    const hadGuestEmail = sanitized.has('guestEmail') || sanitized.has('email');
    if (!hadGuestEmail) return;
    const nextGuestContext = normalizeGuestSupportContext({
      orderNo: normalizedOrderNo,
      email: sanitized.get('guestEmail') || sanitized.get('email'),
    });
    if (nextGuestContext) {
      saveGuestSupportContext(nextGuestContext);
    }
    sanitized.delete('guestEmail');
    sanitized.delete('email');
    const nextQuery = sanitized.toString();
    navigate(`${location.pathname}${nextQuery ? `?${nextQuery}` : ''}`, { replace: true });
  }, [location.pathname, navigate, normalizedOrderNo, searchQuery]);

  useEffect(() => {
    // Payment responses already carry the currency in normal checkout flows.
    // Defer the channel catalogue request until it is actually needed to
    // resolve a legacy order that omitted currency metadata.
    const rawChannel = String(payment?.channel || order?.paymentMethod || '').trim();
    const hasCurrency = Boolean(String(payment?.currency || order?.currency || '').trim());
    if (!rawChannel || hasCurrency) {
      channelAbortRef.current?.abort();
      channelAbortRef.current = null;
      setPaymentChannels((current) => (current.length === 0 ? current : []));
      return;
    }
    const abortController = createApiAbortController();
    channelAbortRef.current?.abort();
    channelAbortRef.current = abortController;
    let disposed = false;
    paymentApi.getChannels({ signal: abortController.signal })
      .then((response) => {
        if (!disposed) setPaymentChannels(response.data || []);
      })
      .catch((error) => {
        if (abortController.signal.aborted) return;
        reportNonBlockingError('PaymentInstructions.loadChannels', error);
      });
    return () => {
      disposed = true;
      abortController.abort();
      if (channelAbortRef.current === abortController) channelAbortRef.current = null;
    };
  }, [order?.currency, order?.paymentMethod, payment?.channel, payment?.currency]);

  useEffect(() => {
    if (!normalizedOrderNo || (!guestEmail && !isAuthenticated)) {
      setOrder(null);
      setPayment(null);
      setVerifyError('');
      setVerifying(false);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    verifyAbortRef.current?.abort();
    verifyAbortRef.current = abortController;
    const requestSeq = verifyRequestSeqRef.current + 1;
    verifyRequestSeqRef.current = requestSeq;
    const verifyPaymentDetails = async () => {
      setVerifying(true);
      setVerifyError('');
      try {
        let nextOrder: OrderCustomer | null = null;
        if (guestEmail) {
          const response = await orderApi.track(normalizedOrderNo, guestEmail, { signal: abortController.signal });
          nextOrder = response.data.order;
        } else {
          let fallbackToPaginatedLookup = false;
          try {
            const directResponse = await orderApi.getMineByOrderNo(normalizedOrderNo, { signal: abortController.signal });
            nextOrder = directResponse.data || null;
          } catch (directLookupError) {
            if (abortController.signal.aborted) throw directLookupError;
            const lookupStatus = Number((directLookupError as { response?: { status?: number } })?.response?.status);
            if (lookupStatus === 404 || lookupStatus === 405) {
              fallbackToPaginatedLookup = true;
            } else {
              throw directLookupError;
            }
          }
          if (!nextOrder && fallbackToPaginatedLookup) {
            for (let page = 0; page < PAYMENT_ORDER_LOOKUP_MAX_PAGES; page += 1) {
              const response = await orderApi.getMinePage(
                { page, size: PAYMENT_ORDER_LOOKUP_PAGE_SIZE },
                { signal: abortController.signal },
              );
              const pageData = response.data;
              const matchedOrder = findOrderByNumber(pageData.items || [], normalizedOrderNo);
              if (matchedOrder) {
                nextOrder = matchedOrder;
                break;
              }
              if (!pageData.hasNext || (pageData.items || []).length === 0) {
                break;
              }
            }
          }
          if (!nextOrder) {
            throw new Error('Order not found');
          }
        }
        if (disposed || abortController.signal.aborted || verifyRequestSeqRef.current !== requestSeq) return;
        setOrder(nextOrder);
        if (!nextOrder?.id) {
          setPayment(null);
          return;
        }
        if (disposed || abortController.signal.aborted || verifyRequestSeqRef.current !== requestSeq) return;
        let nextPayment: PaymentCustomer | null = null;
        const guestEmailParam = guestEmail || undefined;
        const requestOrderNo = nextOrder.orderNo || normalizedOrderNo;
        try {
          const paymentResponse = await paymentApi.getLatestByOrder(nextOrder.id, guestEmailParam, requestOrderNo, { signal: abortController.signal });
          nextPayment = paymentResponse.data;
        } catch (error) {
          if (disposed || abortController.signal.aborted || verifyRequestSeqRef.current !== requestSeq) return;
          const responseStatus = Number((error as { response?: { status?: number } })?.response?.status);
          const paymentMethod = String(nextOrder.paymentMethod || '').trim();
          const canCreatePendingPayment = responseStatus === 404
            && nextOrder.status === 'PENDING_PAYMENT'
            && Boolean(paymentMethod);
          if (canCreatePendingPayment) {
            try {
              const createdPayment = await paymentApi.create(
                nextOrder.id,
                paymentMethod,
                guestEmailParam,
                requestOrderNo,
                { signal: abortController.signal },
              );
              nextPayment = createdPayment.data;
            } catch (createError) {
              reportNonBlockingError('PaymentInstructions.createPendingPayment', createError);
            }
          } else {
            reportNonBlockingError('PaymentInstructions.loadLatestPayment', error);
          }
        }
        if (!disposed && verifyRequestSeqRef.current === requestSeq) setPayment(nextPayment);
      } catch (error) {
        if (abortController.signal.aborted) return;
        reportNonBlockingError('PaymentInstructions.verifyPaymentDetails', error);
        if (disposed || verifyRequestSeqRef.current !== requestSeq) return;
        setOrder(null);
        setPayment(null);
        setVerifyError(t('pages.paymentInstructions.verifyFailed'));
      } finally {
        if (!disposed && verifyRequestSeqRef.current === requestSeq) setVerifying(false);
      }
    };
    void verifyPaymentDetails();
    return () => {
      disposed = true;
      abortController.abort();
      refreshRequestSeqRef.current += 1;
      refreshAbortRef.current?.abort();
      if (verifyAbortRef.current === abortController) verifyAbortRef.current = null;
    };
  }, [guestEmail, isAuthenticated, normalizedOrderNo, reloadToken, t]);

  const refreshPaymentStatus = useCallback(async (syncWithProvider = false) => {
    if (!order?.id) {
      setReloadToken((value) => value + 1);
      return;
    }
    refreshAbortRef.current?.abort();
    const abortController = createApiAbortController();
    refreshAbortRef.current = abortController;
    const requestSeq = refreshRequestSeqRef.current + 1;
    refreshRequestSeqRef.current = requestSeq;
    const isCurrentRequest = () => mountedRef.current
      && refreshAbortRef.current === abortController
      && refreshRequestSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    setRefreshing(true);
    const guestEmailParam = guestEmail || undefined;
    const requestOrderNo = order.orderNo || normalizedOrderNo;
    try {
      if (payment?.id && syncWithProvider) {
        const response = await paymentApi.sync(payment.id, guestEmailParam, requestOrderNo, { signal: abortController.signal });
        if (!isCurrentRequest()) return;
        setPayment(response.data);
        const nextPaymentStatus = normalizePaymentStatus(response.data?.status);
        if (nextPaymentStatus === 'PAID') {
          announceAccessibleMessage(t('pages.paymentInstructions.paidTitle'), 'success');
        }
      } else {
        const paymentResponse = await paymentApi.getLatestByOrder(order.id, guestEmailParam, requestOrderNo, { signal: abortController.signal });
        if (!isCurrentRequest()) return;
        setPayment(paymentResponse.data);
      }
      if (!isCurrentRequest()) return;
      setVerifyError('');
    } catch (error) {
      if (!isCurrentRequest()) return;
      reportNonBlockingError('PaymentInstructions.refreshPaymentStatus', error);
      announceAccessibleMessage(t('pages.paymentInstructions.verifyFailed'), 'warning');
    } finally {
      if (isCurrentRequest()) setRefreshing(false);
      if (refreshAbortRef.current === abortController) refreshAbortRef.current = null;
    }
  }, [guestEmail, normalizedOrderNo, order, payment?.id, t]);

  const rawChannel = payment?.channel || order?.paymentMethod || '';
  const normalizedChannel = String(rawChannel).trim().toUpperCase();
  const channel = normalizedChannel
    ? paymentMethodLabel(normalizedChannel, t)
    : t('pages.paymentInstructions.manualChannel');
  const channelCurrency = findChannelCurrency(paymentChannels, normalizedChannel);
  const currency = normalizeCurrencyCode(payment?.currency || order?.currency || channelCurrency);
  const verifiedAmount = Number(payment?.amount ?? order?.totalAmount);
  const amountText = order && Number.isFinite(verifiedAmount) ? formatPaymentAmount(verifiedAmount, currency, language) : '-';
  const expiresAt = payment?.expiresAt || '';
  const paymentStatus = normalizePaymentStatus(payment?.status || (order?.status === 'PENDING_PAYMENT' ? 'PENDING' : order?.status));
  const recovery = getPaymentRecoveryState(payment);
  const orderStatusCode = String(order?.status || '').trim().toUpperCase();
  const isRefunded = paymentStatus === 'REFUNDED' || orderStatusCode === 'REFUNDED' || orderStatusCode === 'RETURNED';
  const isRefunding = paymentStatus === 'REFUNDING' || orderStatusCode === 'RETURN_REFUNDING';
  const isReconcileRequired = paymentStatus === 'RECONCILE_REQUIRED';
  const isCancelled = orderStatusCode === 'CANCELLED' || paymentStatus === 'CANCELLED';
  const isFailed = paymentStatus === 'FAILED';
  const isExpiredOrFailed = recovery.isExpired || isFailed || isCancelled;
  const isPaid = !isRefunded && !isRefunding && !isReconcileRequired && !isFailed && !isCancelled && (
    recovery.isPaid
    || paymentStatus === 'PAID'
    || FULFILLED_ORDER_STATUSES.has(orderStatusCode)
  );
  const paymentContextLabel = `${t('pages.paymentInstructions.orderNo')}: ${normalizedOrderNo || '-'} · ${t('pages.paymentInstructions.amount')}: ${amountText}`;
  const trackOrderActionLabel = `${t('nav.trackOrder')}: ${paymentContextLabel}`;
  const supportActionLabel = `${t('pages.profile.contactSupport')}: ${paymentContextLabel}`;
  const openPaymentActionLabel = `${t('pages.paymentInstructions.openPayment')}: ${paymentContextLabel}`;
  const refreshStatusActionLabel = `${t('pages.paymentInstructions.refreshStatus')}: ${paymentContextLabel}`;
  const retryVerifyActionLabel = `${t('pages.paymentInstructions.retryVerify')}: ${paymentContextLabel}`;
  const paymentSteps = [
    t('pages.paymentInstructions.stepOne'),
    t('pages.paymentInstructions.stepTwo'),
    t('pages.paymentInstructions.stepThree'),
  ];
  const expiresText = useMemo(() => {
    if (!expiresAt) return t('pages.paymentInstructions.expiryFallback');
    const parsed = new Date(expiresAt);
    if (Number.isNaN(parsed.getTime())) return expiresAt;
    return parsed.toLocaleString(dateLocale);
  }, [dateLocale, expiresAt, t]);

  const expiresAtMs = useMemo(() => {
    if (!expiresAt) return Number.NaN;
    const parsed = new Date(expiresAt).getTime();
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  }, [expiresAt]);

  const countdownTerminal = isPaid
    || isRefunded
    || isRefunding
    || isReconcileRequired
    || isFailed
    || isCancelled;

  useEffect(() => {
    if (!Number.isFinite(expiresAtMs) || countdownTerminal) {
      return;
    }
    const initialNow = Date.now();
    setNowMs(initialNow);
    if (expiresAtMs <= initialNow) {
      return;
    }
    const timerId = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= expiresAtMs) {
        window.clearInterval(timerId);
      }
    }, 1000);
    return () => {
      window.clearInterval(timerId);
    };
  }, [countdownTerminal, expiresAtMs]);

  const remainingMs = Number.isFinite(expiresAtMs) && !countdownTerminal
    ? Math.max(0, expiresAtMs - nowMs)
    : null;
  const countdownExpired = !countdownTerminal && (
    recovery.isExpired
    || paymentStatus === 'EXPIRED'
    || (remainingMs !== null && remainingMs <= 0)
  );
  const countdownText = remainingMs !== null && remainingMs > 0 && !countdownExpired
    ? formatPaymentCountdown(remainingMs)
    : '';
  const isCountdownUrgent = Boolean(remainingMs !== null && remainingMs > 0 && remainingMs <= 10 * 60 * 1000);

  const copyOrderNoLabel = t('pages.paymentInstructions.copyOrderNo');
  const orderNoCopiedLabel = t('pages.paymentInstructions.orderNoCopied');
  const copyOrderNoFailedLabel = t('pages.paymentInstructions.copyOrderNoFailed');

  const copyOrderNo = useCallback(async () => {
    if (!normalizedOrderNo) return;
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(normalizedOrderNo);
      if (!mountedRef.current) return;
      setOrderNoCopied(true);
      announceAccessibleMessage(`${orderNoCopiedLabel}: ${normalizedOrderNo}`, 'success');
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = window.setTimeout(() => {
        copyResetTimerRef.current = null;
        if (mountedRef.current) {
          setOrderNoCopied(false);
        }
      }, 2000);
    } catch (error) {
      reportNonBlockingError('PaymentInstructions.copyOrderNo', error);
      if (mountedRef.current) {
        announceAccessibleMessage(copyOrderNoFailedLabel, 'error');
      }
    }
  }, [copyOrderNoFailedLabel, normalizedOrderNo, orderNoCopiedLabel]);

  useVisiblePolling({
    enabled: process.env.NODE_ENV !== 'test'
      && canVerify
      && Boolean(order?.id)
      && !isPaid
      && !isRefunded
      && !isRefunding
      && !isReconcileRequired
      && !isFailed
      && !isCancelled
      && !recovery.isExpired
      && !verifying,
    intervalMs: PAYMENT_STATUS_POLL_MS,
    run: refreshPaymentStatus,
    runImmediately: false,
  });

  const refundedAtLabel = payment?.refundedAt
    ? formatSafeDateTime(payment.refundedAt, dateLocale, '')
    : '';
  const statusTone = isRefunded
    ? 'success'
    : isRefunding
      ? 'warning'
      : isReconcileRequired
        ? 'warning'
        : isPaid
          ? 'success'
          : isExpiredOrFailed
            ? 'error'
            : recovery.isExpiringSoon
              ? 'warning'
              : 'pending';
  const statusTitle = isRefunded
    ? t('pages.profile.paymentRefundedTitle')
    : isRefunding
      ? t('pages.profile.paymentRefundingTitle')
      : isReconcileRequired
        ? t('pages.checkout.paymentRecoveryReconcileRequired')
        : isPaid
          ? t('pages.paymentInstructions.paidTitle')
          : isCancelled
            ? t('status.CANCELLED')
            : isFailed
              ? t('pages.paymentInstructions.failedTitle')
              : recovery.isExpired
                ? t('pages.paymentInstructions.expiredTitle')
                : recovery.isExpiringSoon
                  ? t('pages.paymentInstructions.expiringSoonTitle')
                  : t('pages.paymentInstructions.pendingTitle');
  const statusText = isRefunded
    ? (refundedAtLabel
      ? t('pages.profile.paymentRefundedText', { date: refundedAtLabel })
      : t('pages.profile.paymentRefundedNext'))
    : isRefunding
      ? t('pages.profile.paymentRefundingText')
      : isReconcileRequired
        ? t('pages.checkout.paymentRecoveryNextReconcileRequired')
        : isPaid
          ? t('pages.paymentInstructions.paidText')
          : isCancelled
            ? t('pages.paymentInstructions.expiredText')
            : isFailed
              ? t('pages.paymentInstructions.failedText')
              : recovery.isExpired
                ? t('pages.paymentInstructions.expiredText')
                : recovery.isExpiringSoon && recovery.minutesLeft != null
                  ? t('pages.paymentInstructions.expiringSoonText', { minutes: recovery.minutesLeft })
                  : t('pages.paymentInstructions.pendingText');
  const statusTagColor = isRefunded
    ? 'purple'
    : isRefunding
      ? 'magenta'
      : isReconcileRequired
        ? 'magenta'
        : isPaid
          ? 'green'
          : isExpiredOrFailed
            ? 'red'
            : recovery.isExpiringSoon
              ? 'orange'
              : 'gold';
  const effectivePaymentStatus = isCancelled ? 'CANCELLED' : paymentStatus;
  const paymentStatusLabel = paymentStatus && KNOWN_PAYMENT_STATUS_KEYS.has(paymentStatus)
    ? t(`status.${effectivePaymentStatus}`)
    : isCancelled
      ? t('status.CANCELLED')
      : statusTitle;

  const openContinueShopping = () => {
    navigate('/products');
  };

  const handlePrintVoucher = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const availableRetryChannels = retryChannels.length > 0 ? retryChannels : paymentChannels;

  const openRetryOrSwitchPayment = async () => {
    if (!order?.id || isCancelled || orderStatusCode !== 'PENDING_PAYMENT') {
      openOrders();
      return;
    }
    const defaultCode = normalizedChannel || availableRetryChannels[0]?.code || 'STRIPE';
    setRetryChannel(defaultCode);
    setRetryModalOpen(true);
    if (availableRetryChannels.length === 0) {
      setLoadingRetryChannels(true);
      try {
        const res = await paymentApi.getChannels();
        if (!mountedRef.current) return;
        const nextChannels = Array.isArray(res.data) ? res.data : [];
        setRetryChannels(nextChannels);
        if (nextChannels.length > 0 && !nextChannels.some((ch) => ch.code === defaultCode)) {
          setRetryChannel(nextChannels[0].code);
        }
      } catch (error) {
        reportNonBlockingError('PaymentInstructions.loadRetryChannels', error);
      } finally {
        if (mountedRef.current) setLoadingRetryChannels(false);
      }
    }
  };

  const confirmRetryPayment = async () => {
    if (!order?.id || retryingPayment) return;
    const selectedCode = String(retryChannel || normalizedChannel || availableRetryChannels[0]?.code || '').trim().toUpperCase();
    if (!selectedCode) return;
    setRetryingPayment(true);
    try {
      const guestEmailParam = guestEmail || undefined;
      const requestOrderNo = order.orderNo || normalizedOrderNo;
      const res = await paymentApi.create(order.id, selectedCode, guestEmailParam, requestOrderNo);
      if (!mountedRef.current) return;
      setPayment(res.data);
      setVerifyError('');
      setRetryModalOpen(false);
      announceAccessibleMessage(t('pages.paymentInstructions.pendingTitle'), 'success');
    } catch (error) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(error, t('pages.paymentInstructions.verifyFailed'), language), 'error');
    } finally {
      if (mountedRef.current) setRetryingPayment(false);
    }
  };

  const openPaymentUrl = () => {
    if (isReconcileRequired) {
      announceAccessibleMessage(t('pages.profile.paymentReturnReconcileRequired'), 'warning');
      return;
    }
    if (isCancelled || isExpiredOrFailed) {
      announceAccessibleMessage(statusTitle, 'warning');
      return;
    }
    if (!payment?.paymentUrl) {
      announceAccessibleMessage(t('pages.paymentInstructions.verifyFailed'), 'info');
      return;
    }
    if (!navigateToCommercialPaymentUrl(payment.paymentUrl)) {
      announceAccessibleMessage(t('pages.paymentInstructions.verifyFailed'), 'error');
    }
  };

  return (
    <div className="payment-instructions-page">
      <ShopBreadcrumb
        ariaLabel={t('pages.paymentInstructions.title')}
        items={[
          { key: 'home', label: t('nav.ariaHome'), path: '/' },
          { key: 'orders', label: t('pages.paymentInstructions.backToOrders'), path: isAuthenticated ? '/profile?tab=orders' : '/track-order' },
          { key: 'payment', label: t('pages.paymentInstructions.title') },
        ]}
      />
      {normalizedOrderNo ? (
        <div className="payment-instructions-page__voucherToolbar shop-print-hide" data-print-hide="true">
          <ShopButton
            className="payment-instructions-page__printBtn"
            data-payment-print-voucher="true"
            aria-label={`${t('pages.paymentInstructions.printVoucher')}: ${paymentContextLabel}`}
            title={t('pages.paymentInstructions.printVoucher')}
            onClick={handlePrintVoucher}
          >
            {t('pages.paymentInstructions.printVoucher')}
          </ShopButton>
        </div>
      ) : null}
      <PaymentInstructionsPanels
        amountText={amountText}
        applyGuestEmailForVerify={applyGuestEmailForVerify}
        canVerify={canVerify}
        channel={channel}
        copyOrderNo={copyOrderNo}
        copyOrderNoLabel={copyOrderNoLabel}
        countdownExpired={countdownExpired}
        countdownText={countdownText}
        expiresText={expiresText}
        guestEmail={guestEmail}
        guestEmailInput={guestEmailInput}
        isAuthenticated={isAuthenticated}
        isCancelled={isCancelled}
        isCountdownUrgent={isCountdownUrgent}
        isExpiredOrFailed={isExpiredOrFailed}
        isFailed={isFailed}
        isPaid={isPaid}
        isReconcileRequired={isReconcileRequired}
        isRefunded={isRefunded}
        isRefunding={isRefunding}
        navigate={navigate}
        normalizeGuestEmailInput={normalizeGuestEmailInput}
        normalizedOrderNo={normalizedOrderNo}
        openOrders={openOrders}
        openPaymentActionLabel={openPaymentActionLabel}
        openPaymentUrl={openPaymentUrl}
        openRetryOrSwitchPayment={() => { void openRetryOrSwitchPayment(); }}
        openSupport={openSupport}
        openTrackOrder={openTrackOrder}
        orderNoCopied={orderNoCopied}
        orderNoCopiedLabel={orderNoCopiedLabel}
        payment={payment}
        paymentContextLabel={paymentContextLabel}
        paymentStatus={paymentStatus}
        paymentStatusLabel={paymentStatusLabel}
        paymentSteps={paymentSteps}
        recoveryIsExpired={Boolean(recovery.isExpired)}
        refreshStatusActionLabel={refreshStatusActionLabel}
        refreshing={refreshing}
        refreshPaymentStatus={refreshPaymentStatus}
        retryVerifyActionLabel={retryVerifyActionLabel}
        setGuestEmailInput={setGuestEmailInput}
        setReloadToken={setReloadToken}
        statusTagColor={statusTagColor}
        statusText={statusText}
        statusTitle={statusTitle}
        statusTone={statusTone}
        supportActionLabel={supportActionLabel}
        t={t}
        trackOrderActionLabel={trackOrderActionLabel}
        verifying={verifying}
        verifyError={verifyError}
      />
      {!isAuthenticated && isPaid && Boolean(order || normalizedOrderNo) ? (
        <section
          className="payment-instructions-page__hero payment-instructions-page__guestJoinCard shop-print-hide"
          data-payment-guest-join="true"
          data-print-hide="true"
          aria-label={t('pages.paymentInstructions.guestJoinTitle')}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginTop: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0, flex: '1 1 260px' }}>
            <span
              aria-hidden="true"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 36,
                height: 36,
                borderRadius: 10,
                background: '#eef7f1',
                color: '#124734',
                flexShrink: 0,
              }}
            >
              <ShopIcon path={SI.gift} />
            </span>
            <div style={{ display: 'grid', gap: 4, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 16, lineHeight: 1.3, color: '#124734' }}>
                {t('pages.paymentInstructions.guestJoinTitle')}
              </h2>
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: '#4a5b53' }}>
                {t('pages.paymentInstructions.guestJoinSubtitle')}
              </p>
            </div>
          </div>
          <ShopButton
            type="primary"
            style={{ minHeight: 44 }}
            onClick={() => navigate(buildGuestRegisterUrl(order?.orderNo || normalizedOrderNo, guestEmail))}
          >
            {t('pages.paymentInstructions.guestJoinCta')}
          </ShopButton>
        </section>
      ) : null}
      <PaymentInstructionsStickyBars
        amountText={amountText}
        canVerify={canVerify}
        channel={channel}
        isCancelled={isCancelled}
        isExpiredOrFailed={isExpiredOrFailed}
        isFailed={isFailed}
        isPaid={isPaid}
        isReconcileRequired={isReconcileRequired}
        isRefunded={isRefunded}
        isRefunding={isRefunding}
        navigate={navigate}
        openContinueShopping={openContinueShopping}
        openPaymentActionLabel={openPaymentActionLabel}
        openPaymentUrl={openPaymentUrl}
        openRetryOrSwitchPayment={() => { void openRetryOrSwitchPayment(); }}
        openSupport={openSupport}
        openTrackOrder={openTrackOrder}
        payment={payment}
        paymentContextLabel={paymentContextLabel}
        recoveryIsExpired={Boolean(recovery.isExpired)}
        refreshStatusActionLabel={refreshStatusActionLabel}
        refreshing={refreshing}
        refreshPaymentStatus={refreshPaymentStatus}
        statusTitle={statusTitle}
        supportActionLabel={supportActionLabel}
        t={t}
        trackOrderActionLabel={trackOrderActionLabel}
        verifying={verifying}
      />
      <ShopModal
        open={retryModalOpen}
        title={t('pages.paymentInstructions.retryOrSwitchPayment')}
        onClose={() => { if (!retryingPayment) setRetryModalOpen(false); }}
        footer={(
          <div className="payment-instructions-page__retryModalFooter">
            <ShopButton onClick={() => setRetryModalOpen(false)} disabled={retryingPayment}>
              {t('common.cancel')}
            </ShopButton>
            <ShopButton
              type="primary"
              loading={retryingPayment}
              disabled={retryingPayment || loadingRetryChannels || !retryChannel}
              onClick={() => { void confirmRetryPayment(); }}
            >
              {t('pages.paymentInstructions.retryOrSwitchPayment')}
            </ShopButton>
          </div>
        )}
      >
        <div className="payment-instructions-page__retryModalBody">
          <p className="payment-instructions-page__text payment-instructions-page__text--secondary">
            {t('pages.paymentInstructions.switchPaymentMethodHint')}
          </p>
          <ShopSelect
            value={retryChannel || undefined}
            onChange={(value) => setRetryChannel(String(value || ''))}
            disabled={loadingRetryChannels || retryingPayment}
            ariaLabel={t('pages.paymentInstructions.channel')}
            title={t('pages.paymentInstructions.channel')}
            options={(availableRetryChannels.length > 0
              ? availableRetryChannels.map((ch) => ({
                  value: ch.code,
                  label: paymentMethodLabel(ch.code, t),
                }))
              : (normalizedChannel ? [{ value: normalizedChannel, label: paymentMethodLabel(normalizedChannel, t) }] : [])
            )}
          />
        </div>
      </ShopModal>
    </div>

  );
};

export default PaymentInstructions;
