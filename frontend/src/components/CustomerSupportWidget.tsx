import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from './ShopIcon';
import { ShopTextArea } from './ShopInput';
import ShopBadge from './ShopBadge';
import ShopModal from './ShopModal';
import ShopPopconfirm from './ShopPopconfirm';
import ShopSelect from './ShopSelect';
import { hasActiveFocusTrap } from '../utils/focusTrap';
import { useNavigate } from 'react-router-dom';
import { createApiAbortController, orderApi, supportApi, supportWebSocketProtocols, supportWebSocketUrl } from '../api';
import type { OrderCustomer, OrderItemCustomer, SupportMessageCustomer, SupportSessionCustomer } from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { paymentMethodLabel } from '../utils/paymentMethods';
import { formatSelectedSpecs } from '../utils/selectedSpecs';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { parseSupportSocketPayload, supportChatConfig } from '../utils/supportChatConfig';
import { buildSupportOrderWorkflowActions, type SupportOrderWorkflowAction } from '../utils/supportWorkflow';
import { getApiErrorMessage } from '../utils/apiError';
import { decodeSupportOrderMessage, encodeSupportOrderMessage, type SupportOrderContext } from '../utils/supportOrderMessage';
import { formatSafeDate, formatSafeDateTime, formatSafeTime, getSafeTime } from '../utils/dateFormat';
import { getLocalStorageItem, setLocalStorageItem } from '../utils/safeStorage';
import { clearGuestSupportContext, loadGuestSupportContext, normalizeGuestSupportContext, saveGuestSupportContext, type GuestSupportContext } from '../utils/guestSupportContext';
import { useReconnectingWebSocket } from '../hooks/useReconnectingWebSocket';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import { useNativeBackHandler } from '../utils/nativeBack';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import ShopButton from './ShopButton';
import ShopAvatar from './ShopAvatar';
import ShopTag from './ShopTag';
import ShopAlert from './ShopAlert';
import './CustomerSupportWidget.css';

const SUPPORT_BUTTON_POSITION_KEY = 'shop-support-button-position';
const SUPPORT_BUTTON_SIZE = 56;
const SUPPORT_BUTTON_MARGIN = 12;
const SUPPORT_BUTTON_MOBILE_BOTTOM_MARGIN = 20;
const SUPPORT_MESSAGE_WINDOW = 80;
const SUPPORT_SESSION_HISTORY_WINDOW = 12;
const SUPPORT_ORDER_OVERLAY_Z_INDEX = 10020;
const SUPPORT_MOBILE_VIEWPORT_MAX_WIDTH = 780;
const SUPPORT_SHORT_LANDSCAPE_MAX_WIDTH = 900;
const SUPPORT_SHORT_LANDSCAPE_MAX_HEIGHT = 430;
const SUPPORT_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');
const supportOrderImageFallback = productImageFallback;
const resolveSupportOrderImage = resolveProductImage;
const SUPPORT_ORDER_STATUS_KEYS = new Set([
  'PENDING_PAYMENT',
  'PENDING_SHIPMENT',
  'SHIPPED',
  'DELIVERED',
  'PENDING_RECEIPT',
  'COMPLETED',
  'CANCELLED',
  'RETURN_REQUESTED',
  'RETURN_APPROVED',
  'RETURN_SHIPPED',
  'RETURN_REFUNDING',
  'RETURNED',
  'REFUNDING',
  'REFUNDED',
]);

type SupportButtonPosition = {
  left: number;
  top: number;
};

type SupportOpenRequest = {
  id: number;
  orderId?: number;
  orderNo?: string;
  guestOrderNo?: string;
  guestEmail?: string;
  clearGuestContext?: boolean;
};

type SupportAuthOrderContext = {
  orderId?: number;
  orderNo?: string;
};

const getAuthOrderContextFromOpenSource = (source?: SupportOpenRequest | Event | null): SupportAuthOrderContext | null => {
  if (!source || typeof source !== 'object') return null;
  const detail = isSupportOpenCustomEvent(source) ? source.detail : source;
  if (!detail || typeof detail !== 'object') return null;
  const record = detail as SupportOpenRequest;
  const orderId = normalizeSupportOrderId(record.orderId) ?? undefined;
  const rawOrderNo = String(record.orderNo || (!record.guestEmail ? record.guestOrderNo || '' : '')).trim();
  if (!orderId && !rawOrderNo) return null;
  return {
    ...(orderId ? { orderId } : {}),
    ...(rawOrderNo ? { orderNo: rawOrderNo } : {}),
  };
};

type SupportOpenSourceDetail = SupportOpenRequest & {
  clearGuestSupportContext?: boolean;
};

type CustomerSupportWidgetProps = {
  initialOpenRequest?: SupportOpenRequest | null;
  onReady?: () => void;
};

type SupportOrderIdentity = {
  id?: unknown;
  orderNo?: unknown;
};

type LegacyAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

const normalizeSupportOrderId = (value: unknown) => {
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null;
};

const getSupportOrderToken = (order?: SupportOrderIdentity | null) => {
  const orderNo = order?.orderNo === undefined || order.orderNo === null ? '' : String(order.orderNo).trim();
  if (orderNo) return orderNo;
  const orderId = normalizeSupportOrderId(order?.id);
  return orderId ? `#${orderId}` : '';
};

const isSupportMobileViewport = () => {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= SUPPORT_MOBILE_VIEWPORT_MAX_WIDTH
    || (window.innerWidth <= SUPPORT_SHORT_LANDSCAPE_MAX_WIDTH && window.innerHeight <= SUPPORT_SHORT_LANDSCAPE_MAX_HEIGHT);
};

const getSupportButtonBottomMargin = () =>
  isSupportMobileViewport() ? SUPPORT_BUTTON_MOBILE_BOTTOM_MARGIN : 24;

const isSupportOpenCustomEvent = (source?: SupportOpenRequest | Event | null): source is CustomEvent =>
  Boolean(typeof Event !== 'undefined' && source && typeof source === 'object' && 'detail' in source && source instanceof Event);

const getGuestContextFromOpenSource = (source?: SupportOpenRequest | Event | null): GuestSupportContext | null => {
  if (!source) return null;
  if (isSupportOpenCustomEvent(source)) {
    return normalizeGuestSupportContext(source.detail);
  }
  return normalizeGuestSupportContext(source);
};

const shouldClearGuestContext = (source?: SupportOpenRequest | Event | null) => {
  const detail = isSupportOpenCustomEvent(source) ? source.detail : source;
  if (!detail || typeof detail !== 'object') return false;
  const request = detail as SupportOpenSourceDetail;
  return request.clearGuestContext === true || request.clearGuestSupportContext === true;
};

const newestSupportMessageId = (items: SupportMessageCustomer[]) =>
  items.reduce((maxId, item) => Math.max(maxId, Number(item.id) || 0), 0) || undefined;

const mergeSupportMessages = (current: SupportMessageCustomer[], incoming: SupportMessageCustomer[]) => {
  const byId = new Map<number, SupportMessageCustomer>();
  [...current, ...incoming].forEach((item) => {
    if (Number.isSafeInteger(item.id) && item.id > 0) {
      byId.set(item.id, item);
    }
  });
  return Array.from(byId.values())
    .sort((left, right) => left.id - right.id)
    .slice(-SUPPORT_MESSAGE_WINDOW);
};

const getFocusableSupportElements = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>(SUPPORT_FOCUSABLE_SELECTOR))
    .filter((element) => element.tabIndex >= 0 && element.getAttribute('aria-hidden') !== 'true');

const CustomerSupportWidget: React.FC<CustomerSupportWidgetProps> = ({ initialOpenRequest, onReady }) => {
  const routerNavigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [session, setSession] = useState<SupportSessionCustomer | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionSwitching, setSessionSwitching] = useState(false);
  const [sessionSwitchError, setSessionSwitchError] = useState('');
  const [sessionHistory, setSessionHistory] = useState<SupportSessionCustomer[]>([]);
  const [messages, setMessages] = useState<SupportMessageCustomer[]>([]);
  const [orders, setOrders] = useState<OrderCustomer[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersLoadFailed, setOrdersLoadFailed] = useState(false);
  const [orderSelectOpen, setOrderSelectOpen] = useState(false);
  const [detailOrder, setDetailOrder] = useState<OrderCustomer | null>(null);
  const [detailItems, setDetailItems] = useState<OrderItemCustomer[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [sendingOrderId, setSendingOrderId] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [authOrderContextKey, setAuthOrderContextKey] = useState('');
  const pendingAuthOrderContextRef = useRef<SupportAuthOrderContext | null>(null);
  const [mutationPending, setMutationPending] = useState(false);
  const [content, setContent] = useState('');
  const [unread, setUnread] = useState(0);
  const [guestContext, setGuestContext] = useState<GuestSupportContext | null>(null);
  const [buttonPosition, setButtonPosition] = useState<SupportButtonPosition | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(isSupportMobileViewport);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    left: number;
    top: number;
    moved: boolean;
  } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<SupportSessionCustomer | null>(null);
  const messagesRef = useRef<SupportMessageCustomer[]>([]);
  const activeGuestContextRef = useRef<GuestSupportContext | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const supportButtonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const orderSelectOpenRef = useRef(false);
  const orderDetailOpenRef = useRef(false);
  const handledOpenRequestRef = useRef<number | null>(null);
  const detailRequestSeqRef = useRef(0);
  const sessionSwitchRequestSeqRef = useRef(0);
  const unreadAbortRef = useRef<AbortController | null>(null);
  const ordersAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);
  const sessionSwitchAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const mutationRef = useRef(false);
  const mutationAbortRef = useRef<AbortController | null>(null);
  const readStateAbortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      mutationRef.current = false;
      unreadAbortRef.current?.abort();
      ordersAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      sessionSwitchAbortRef.current?.abort();
      mutationAbortRef.current?.abort();
      readStateAbortRef.current?.abort();
      pollAbortRef.current?.abort();
    };
  }, []);

  const beginMutation = useCallback((): { signal: AbortSignal } | null => {
    if (!mountedRef.current || mutationRef.current) return null;
    mutationRef.current = true;
    const abortController = new AbortController();
    mutationAbortRef.current = abortController;
    setMutationPending(true);
    return { signal: abortController.signal };
  }, []);

  const finishMutation = useCallback((options: { signal: AbortSignal }) => {
    mutationRef.current = false;
    if (mutationAbortRef.current?.signal === options.signal) mutationAbortRef.current = null;
    if (mountedRef.current) setMutationPending(false);
  }, []);

  const markSessionRead = useCallback((sessionId: number) => {
    if (!mountedRef.current) return;
    readStateAbortRef.current?.abort();
    const abortController = new AbortController();
    readStateAbortRef.current = abortController;
    supportApi.markRead(sessionId, { signal: abortController.signal })
      .catch((error) => {
        if (!abortController.signal.aborted) {
          reportNonBlockingError('CustomerSupportWidget.markReadAfterIncomingMessage', error);
        }
      })
      .finally(() => {
        if (readStateAbortRef.current === abortController) readStateAbortRef.current = null;
      });
  }, []);
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const supportOrderItemName = (item: Pick<OrderItemCustomer, 'productId' | 'productName'>) => (
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId })
  );
  const supportOrderLabel = useCallback((order?: SupportOrderIdentity | null) => {
    const token = getSupportOrderToken(order);
    if (!token) return t('pages.support.order');
    return token.startsWith('#') ? `${t('pages.support.order')} ${token}` : token;
  }, [t]);
  const supportOrderTitle = useCallback((order?: SupportOrderIdentity | null) => {
    const token = getSupportOrderToken(order);
    return token ? `${t('pages.support.order')} ${token}` : t('pages.support.order');
  }, [t]);
  const supportSessionLabel = useCallback((item: Pick<SupportSessionCustomer, 'id' | 'status' | 'lastMessageAt' | 'orderNo'>) => {
    const statusLabel = item.status === 'OPEN' ? t('status.OPEN') : t('status.CLOSED');
    const orderPart = item.orderNo ? ` (${item.orderNo})` : '';
    const datePart = formatSafeDateTime(item.lastMessageAt, dateLocale, `#${item.id}`);
    return `${statusLabel}${orderPart} - ${datePart}`;
  }, [dateLocale, t]);
  const formatOrderStatusLabel = useCallback((status?: string) => {
    const rawStatus = String(status || '').trim();
    const normalizedStatus = rawStatus.toUpperCase();
    if (!normalizedStatus) return t('common.unknown');
    if (SUPPORT_ORDER_STATUS_KEYS.has(normalizedStatus)) {
      return t(`status.${normalizedStatus}`);
    }
    return rawStatus;
  }, [t]);
  const token = getLocalStorageItem('token');
  const activeGuestContext = !token ? guestContext : null;
  activeGuestContextRef.current = activeGuestContext;
  const canSendSupportMessage = Boolean(token || activeGuestContext);
  const supportOnline = activeGuestContext ? Boolean(session) : connected;
  const supportPresenceText = !canSendSupportMessage
    ? t('pages.support.loginOrOrderStatus')
    : supportOnline
      ? t('pages.support.online')
      : t('pages.support.offline');
  const supportConnectionHint = !canSendSupportMessage
    ? t('pages.support.loginOrOrderStatus')
    : supportOnline
      ? t('pages.support.connectedHint')
      : t('pages.support.reconnectingHint');
  const activeSessionId = session?.id;
  const supportMessageCount = messages.length;
  const latestSupportMessageId = useMemo(() => newestSupportMessageId(messages), [messages]);
  const orderDetailOpen = Boolean(detailOrder || detailLoading);
  orderSelectOpenRef.current = orderSelectOpen;
  orderDetailOpenRef.current = orderDetailOpen;
  const quickReplies = useMemo(() => [
    t('pages.support.quickShipping'),
    t('pages.support.quickPayment'),
    t('pages.support.quickReturn'),
  ], [t]);
  const trimmedContent = content.trim();
  const messageLength = trimmedContent.length;
  const messageTooLong = messageLength > supportChatConfig.maxMessageChars;
  const sharedOrderContext = useMemo<SupportOrderContext | null>(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const item = messages[index];
      if (item.senderRole !== 'USER') continue;
      const order = decodeSupportOrderMessage(item.content);
      if (order) return order;
    }
    return null;
  }, [messages]);
  const boundOrderNo = (session?.orderNo || sharedOrderContext?.orderNo || '').trim();
  const hasSharedOrder = Boolean(sharedOrderContext || boundOrderNo);
  const supportIntent = useMemo(() => {
    const normalizedContent = trimmedContent.toLowerCase();
    const matchedQuickReplyIndex = quickReplies.findIndex((reply) => normalizedContent.includes(reply.toLowerCase()));
    if (matchedQuickReplyIndex === 0) {
      return {
        label: t('pages.support.triageDelivery'),
        helper: hasSharedOrder ? t('pages.support.triageOrderShared') : t('pages.support.triageDeliveryHint'),
      };
    }
    if (matchedQuickReplyIndex === 1) {
      return {
        label: t('pages.support.triagePayment'),
        helper: hasSharedOrder ? t('pages.support.triageOrderShared') : t('pages.support.triagePaymentHint'),
      };
    }
    if (matchedQuickReplyIndex === 2) {
      return {
        label: t('pages.support.triageReturn'),
        helper: hasSharedOrder ? t('pages.support.triageOrderShared') : t('pages.support.triageReturnHint'),
      };
    }
    return {
      label: t('pages.support.triageGeneral'),
      helper: hasSharedOrder ? t('pages.support.triageOrderShared') : t('pages.support.triageGeneralHint'),
    };
  }, [hasSharedOrder, quickReplies, t, trimmedContent]);
  const messageQualityText = messageTooLong
    ? t('pages.support.messageTooLongInline', { count: supportChatConfig.maxMessageChars })
    : messageLength > 0
      ? t('pages.support.messageReady')
      : t('pages.support.messageDraftHint');

  const latestOrder = orders[0];
  const workflowOrder = sharedOrderContext || latestOrder || null;
  const workflowActions = useMemo(
    () => workflowOrder
      ? buildSupportOrderWorkflowActions(workflowOrder, language, formatOrderStatusLabel(workflowOrder.status))
      : [],
    [formatOrderStatusLabel, language, workflowOrder]
  );
  const conversationUpdatedAt = session?.lastMessageAt || session?.updatedAt || session?.createdAt;
  const assignedAgentText = session?.assignedAdminName || t('pages.support.unassignedAgent');
  const conversationUnavailable = Boolean(sessionLoading || sessionSwitching || sessionSwitchError);

  const sortSupportSessions = useCallback((items: SupportSessionCustomer[]) =>
    [...items].sort((left, right) => {
      const leftOpen = left.status === 'OPEN' ? 1 : 0;
      const rightOpen = right.status === 'OPEN' ? 1 : 0;
      if (leftOpen !== rightOpen) return rightOpen - leftOpen;
      const leftTime = getSafeTime(left.updatedAt);
      const rightTime = getSafeTime(right.updatedAt);
      return rightTime - leftTime || right.id - left.id;
    }), []);

  const upsertSessionHistory = useCallback((nextSession: SupportSessionCustomer) => {
    setSessionHistory((items) => sortSupportSessions([nextSession, ...items.filter((item) => item.id !== nextSession.id)]));
  }, [sortSupportSessions]);

  const getDefaultButtonPosition = useCallback((): SupportButtonPosition => ({
    left: Math.max(SUPPORT_BUTTON_MARGIN, window.innerWidth - SUPPORT_BUTTON_SIZE - 24),
    top: Math.max(SUPPORT_BUTTON_MARGIN, window.innerHeight - SUPPORT_BUTTON_SIZE - getSupportButtonBottomMargin()),
  }), []);

  const clampButtonPosition = useCallback((position: SupportButtonPosition): SupportButtonPosition => ({
    left: Math.min(Math.max(SUPPORT_BUTTON_MARGIN, position.left), Math.max(SUPPORT_BUTTON_MARGIN, window.innerWidth - SUPPORT_BUTTON_SIZE - SUPPORT_BUTTON_MARGIN)),
    top: Math.min(Math.max(SUPPORT_BUTTON_MARGIN, position.top), Math.max(SUPPORT_BUTTON_MARGIN, window.innerHeight - SUPPORT_BUTTON_SIZE - getSupportButtonBottomMargin())),
  }), []);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    try {
      const saved = JSON.parse(getLocalStorageItem(SUPPORT_BUTTON_POSITION_KEY) || 'null');
      if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
        setButtonPosition(clampButtonPosition(saved));
        return;
      }
    } catch (error) {
      reportNonBlockingError('CustomerSupportWidget.restoreButtonPosition', error);
    }
    setButtonPosition(getDefaultButtonPosition());
  }, [clampButtonPosition, getDefaultButtonPosition]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileViewport(isSupportMobileViewport());
      setButtonPosition((position) => {
        const next = clampButtonPosition(position || getDefaultButtonPosition());
        setLocalStorageItem(SUPPORT_BUTTON_POSITION_KEY, JSON.stringify(next));
        return next;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [clampButtonPosition, getDefaultButtonPosition]);

  useEffect(() => {
    if (!open || !isMobileViewport) return;
    const previousOverflow = document.body.style.overflow;
    const previousTouchAction = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.touchAction = previousTouchAction;
    };
  }, [isMobileViewport, open]);

  useEffect(() => {
    if (!token) return;
    let disposed = false;
    const abortController = createApiAbortController();
    unreadAbortRef.current?.abort();
    unreadAbortRef.current = abortController;
    supportApi.getUnreadCount({ signal: abortController.signal })
      .then((res) => {
        if (!disposed && !abortController.signal.aborted) setUnread(res.data.count);
      })
      .catch((error) => {
        if (!disposed && !abortController.signal.aborted) {
          setUnread(0);
          reportNonBlockingError('CustomerSupportWidget.loadUnreadCount', error);
        }
      });
    return () => {
      disposed = true;
      abortController.abort();
      if (unreadAbortRef.current === abortController) unreadAbortRef.current = null;
    };
  }, [token]);

  useEffect(() => {
    if (token && guestContext) {
      setGuestContext(null);
    }
  }, [guestContext, token]);

  const fetchSupportOrders = useCallback(async () => {
    if (!mountedRef.current || !getLocalStorageItem('token')) return;
    ordersAbortRef.current?.abort();
    const abortController = createApiAbortController();
    ordersAbortRef.current = abortController;
    setOrdersLoading(true);
    setOrdersLoadFailed(false);
    try {
      const res = await orderApi.getMine({ signal: abortController.signal });
      const ordersData = res.data || [];

      const sortedOrders = [...ordersData].sort((left, right) => {
        const leftTime = getSafeTime(left.createdAt);
        const rightTime = getSafeTime(right.createdAt);
        return rightTime - leftTime || right.id - left.id;
      });
      if (!mountedRef.current || abortController.signal.aborted) return;
      setOrders(sortedOrders.slice(0, 30));
    } catch (error) {
      if (!mountedRef.current || abortController.signal.aborted) return;
      reportNonBlockingError('CustomerSupportWidget.fetchSupportOrders', error);
      setOrders([]);
      setOrdersLoadFailed(true);
    } finally {
      if (ordersAbortRef.current === abortController) {
        ordersAbortRef.current = null;
        if (mountedRef.current && !abortController.signal.aborted) setOrdersLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open || !token) return;
    fetchSupportOrders();
  }, [open, token, fetchSupportOrders]);

  useEffect(() => {
    return () => {
      const context = audioContextRef.current;
      audioContextRef.current = null;
      if (context && context.state !== 'closed') {
        void context.close()
          .catch((error) => reportNonBlockingError('CustomerSupportWidget.closeAudioContext', error));
      }
    };
  }, []);

  const playTone = () => {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const legacyWindow = window as LegacyAudioWindow;
      const AudioCtor = window.AudioContext || legacyWindow.webkitAudioContext;
      if (!AudioCtor) return;
      const context = audioContextRef.current || new AudioCtor();
      audioContextRef.current = context;
      if (context.state === 'suspended') {
        void context.resume();
      }
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = 880;
      gain.gain.value = 0.0001;
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.18);
      oscillator.stop(context.currentTime + 0.2);
    } catch (error) {
      reportNonBlockingError('CustomerSupportWidget.playTone', error);
    }
  };

  const encodeOrderMessage = encodeSupportOrderMessage;
  const decodeOrderMessage = decodeSupportOrderMessage;

  const orderOptions = useMemo(() => orders.map((order) => ({
    value: String(order.id),
    label: `${formatSafeDate(order.createdAt, dateLocale, '') ? `${formatSafeDate(order.createdAt, dateLocale)} - ` : ''}${supportOrderLabel(order)} - ${formatMoney(order.totalAmount)}`,
  })), [orders, formatMoney, dateLocale, supportOrderLabel]);

  useEffect(() => {
    if (!open || !token) return;
    let disposed = false;
    const abortController = createApiAbortController();

    const load = async () => {
      setSessionLoading(true);
      try {
        const requestedOrderContext = pendingAuthOrderContextRef.current;
        const sessionRes = requestedOrderContext
          ? await supportApi.createSession({ signal: abortController.signal }, requestedOrderContext)
          : await supportApi.createSession({ signal: abortController.signal });
        if (disposed || abortController.signal.aborted) return;
        setSession(sessionRes.data);
        upsertSessionHistory(sessionRes.data);
        const messagesRes = await supportApi.getMessages(sessionRes.data.id, { limit: SUPPORT_MESSAGE_WINDOW, signal: abortController.signal });
        if (disposed || abortController.signal.aborted) return;
        setMessages(mergeSupportMessages([], messagesRes.data));
        supportApi.markRead(sessionRes.data.id, { signal: abortController.signal })
          .catch((error) => {
            if (!abortController.signal.aborted) reportNonBlockingError('CustomerSupportWidget.markReadAfterSessionLoad', error);
          });
        supportApi.getSessions({ limit: SUPPORT_SESSION_HISTORY_WINDOW, signal: abortController.signal })
          .then((res) => {
            if (!disposed && !abortController.signal.aborted) setSessionHistory(sortSupportSessions(res.data || []));
          })
          .catch((error) => {
            if (!disposed && !abortController.signal.aborted) reportNonBlockingError('CustomerSupportWidget.loadSessionHistory', error);
          });
        setUnread(0);
      } catch (error) {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('CustomerSupportWidget.loadSession', error);
        announceAccessibleMessage(t('pages.support.loadFailed'), 'error');
      } finally {
        if (!disposed && !abortController.signal.aborted) {
          setSessionLoading(false);
        }
      }
    };

    load();
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [authOrderContextKey, open, token, t, sortSupportSessions, upsertSessionHistory]);

  const hasOpenedSocketRef = useRef(false);
  const shouldSyncOnSocketOpenRef = useRef(false);
  const pollSupportMessagesRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    if (!open || !token) {
      hasOpenedSocketRef.current = false;
      shouldSyncOnSocketOpenRef.current = false;
    }
  }, [open, token]);

  const socketRef = useReconnectingWebSocket({
    enabled: Boolean(open && token) && process.env.NODE_ENV !== 'test',
    pauseWhenHidden: true,
    connectionKey: token || '',
    createSocket: async () => {
      const ticketResponse = await supportApi.createWebSocketTicket();
      return new WebSocket(supportWebSocketUrl(), supportWebSocketProtocols(ticketResponse.data.ticket));
    },
    onConnectError: () => {
      shouldSyncOnSocketOpenRef.current = true;
      setConnected(false);
    },
    onOpen: () => {
      setConnected(true);
      const shouldCatchUp = hasOpenedSocketRef.current || shouldSyncOnSocketOpenRef.current;
      hasOpenedSocketRef.current = true;
      shouldSyncOnSocketOpenRef.current = false;
      if (shouldCatchUp && sessionRef.current?.id) {
        void pollSupportMessagesRef.current();
      }
    },
    onClose: () => {
      shouldSyncOnSocketOpenRef.current = true;
      setConnected(false);
    },
    onError: () => {
      shouldSyncOnSocketOpenRef.current = true;
      setConnected(false);
    },
    onReconnectExhausted: (attempts) => {
      announceAccessibleMessage(t('pages.support.connectFailed'), 'warning');
      reportNonBlockingError('CustomerSupportWidget.websocketReconnectExhausted', { attempts });
    },
    onMessage: (event) => {
      const payload = parseSupportSocketPayload(event.data);
      if (payload.type === 'ERROR') {
        announceAccessibleMessage(payload.message || t('pages.support.messageRejected'), 'warning');
        return;
      }
      if (payload.type === 'MESSAGE') {
        upsertSessionHistory(payload.session);
        const currentSessionId = sessionRef.current?.id;
        const isActiveSessionMessage = !currentSessionId || payload.message.sessionId === currentSessionId;
        const incomingFromAgent = payload.message.senderRole === 'ADMIN';
        if (!isActiveSessionMessage) {
          if (incomingFromAgent) {
            playTone();
            setUnread((count) => Math.max(count + 1, Number(payload.session.unreadByUser || 0)));
          }
          return;
        }
        setSession(payload.session);
        sessionRef.current = payload.session;
        setMessages((items) => {
          if (items.some((item) => item.id === payload.message.id)) {
            return items;
          }
          if (incomingFromAgent) playTone();
          return mergeSupportMessages(items, [payload.message]);
        });
        if (incomingFromAgent) {
          markSessionRead(payload.message.sessionId);
        }
      }
      if (payload.type === 'SESSION_CLOSED' || payload.type === 'SESSION_UPDATED') {
        upsertSessionHistory(payload.session);
        if (!sessionRef.current || sessionRef.current.id === payload.session.id) {
          setSession(payload.session);
          sessionRef.current = payload.session;
        }
      }
    },
  });

  useEffect(() => {
    if (!open || !activeGuestContext) return;
    let disposed = false;
    const abortController = createApiAbortController();

    const load = async () => {
      setSessionLoading(true);
      try {
        const [sessionRes, orderTrackRes] = await Promise.all([
          supportApi.createGuestSession(activeGuestContext.orderNo, activeGuestContext.email, { signal: abortController.signal }),
          orderApi.track(activeGuestContext.orderNo, activeGuestContext.email, { signal: abortController.signal })
            .catch((error) => {
              if (abortController.signal.aborted) return null;
              reportNonBlockingError('CustomerSupportWidget.trackGuestOrderForContext', error);
              return null;
            }),
        ]);
        if (disposed || abortController.signal.aborted) return;
        setSession(sessionRes.data);
        sessionRef.current = sessionRes.data;
        setSessionHistory([sessionRes.data]);
        if (orderTrackRes?.data?.order) {
          setOrders([orderTrackRes.data.order]);
        }
        const messagesRes = await supportApi.getGuestMessages(sessionRes.data.id, activeGuestContext.orderNo, activeGuestContext.email, { limit: SUPPORT_MESSAGE_WINDOW, signal: abortController.signal });
        if (disposed || abortController.signal.aborted) return;
        setMessages(mergeSupportMessages([], messagesRes.data));
        setUnread(0);
        supportApi.markGuestRead(sessionRes.data.id, activeGuestContext.orderNo, activeGuestContext.email, { signal: abortController.signal })
          .catch((error) => {
            if (!abortController.signal.aborted) reportNonBlockingError('CustomerSupportWidget.markGuestReadAfterSessionLoad', error);
          });
      } catch (err: unknown) {
        if (disposed || abortController.signal.aborted) return;
        announceAccessibleMessage(getApiErrorMessage(err, t('pages.support.loadFailed'), language), 'error');
      } finally {
        if (!disposed && !abortController.signal.aborted) {
          setSessionLoading(false);
        }
      }
    };

    load();
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [activeGuestContext, language, open, t]);

  const pollSupportMessages = useCallback(async () => {
    if (!mountedRef.current) return;
    pollAbortRef.current?.abort();
    const abortController = createApiAbortController();
    pollAbortRef.current = abortController;
    try {
      const pollSessionId = sessionRef.current?.id;
      if (!pollSessionId) return;
      const afterId = newestSupportMessageId(messagesRef.current);
      const guestContextForPoll = activeGuestContextRef.current;
      const [messagesRes, sessionsRes] = guestContextForPoll
        ? await Promise.all([
          supportApi.getGuestMessages(pollSessionId, guestContextForPoll.orderNo, guestContextForPoll.email, { afterId, limit: SUPPORT_MESSAGE_WINDOW, signal: abortController.signal }),
          Promise.resolve({ data: sessionRef.current ? [sessionRef.current] : [] }),
        ])
        : await Promise.all([
          supportApi.getMessages(pollSessionId, { afterId, limit: SUPPORT_MESSAGE_WINDOW, signal: abortController.signal }),
          supportApi.getSessions({ limit: SUPPORT_SESSION_HISTORY_WINDOW, signal: abortController.signal }),
        ]);
      if (
        guestContextForPoll
        && (
          activeGuestContextRef.current?.orderNo !== guestContextForPoll.orderNo
          || activeGuestContextRef.current?.email !== guestContextForPoll.email
        )
      ) return;
      if (!mountedRef.current || abortController.signal.aborted || sessionRef.current?.id !== pollSessionId) return;
      const sortedSessions = sortSupportSessions(sessionsRes.data || []);
      const selectedSession = sortedSessions.find((item) => item.id === pollSessionId);
      if (selectedSession) {
        setSession(selectedSession);
        sessionRef.current = selectedSession;
      }
      setSessionHistory(sortedSessions);
      setMessages((items) => mergeSupportMessages(items, messagesRes.data));
      setUnread(0);
      if (guestContextForPoll) {
        supportApi.markGuestRead(pollSessionId, guestContextForPoll.orderNo, guestContextForPoll.email, { signal: abortController.signal })
          .catch((error) => {
            if (!abortController.signal.aborted) reportNonBlockingError('CustomerSupportWidget.markGuestReadAfterPoll', error);
          });
      } else {
        supportApi.markRead(pollSessionId, { signal: abortController.signal })
          .catch((error) => {
            if (!abortController.signal.aborted) reportNonBlockingError('CustomerSupportWidget.markReadAfterPoll', error);
          });
      }
    } catch (error) {
      if (mountedRef.current && !abortController.signal.aborted) {
        reportNonBlockingError('CustomerSupportWidget.pollMessages', error);
      }
    } finally {
      if (pollAbortRef.current === abortController) pollAbortRef.current = null;
    }
  }, [sortSupportSessions]);

  pollSupportMessagesRef.current = pollSupportMessages;

  useVisiblePolling({
    enabled: process.env.NODE_ENV !== 'test'
      && open
      && Boolean(activeSessionId)
      && (Boolean(activeGuestContext) || !connected),
    intervalMs: 10000,
    run: pollSupportMessages,
    runImmediately: false,
  });

  useEffect(() => {
    if (!open) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [activeSessionId, latestSupportMessageId, open, supportMessageCount]);

  const openPanel = useCallback((source?: SupportOpenRequest | Event | null) => {
    const nextGuestContext = getGuestContextFromOpenSource(source);
    const clearGuestContext = shouldClearGuestContext(source);
    const existingGuestContext = !clearGuestContext && !getLocalStorageItem('token') ? (guestContext || loadGuestSupportContext()) : null;
    if (nextGuestContext) {
      saveGuestSupportContext(nextGuestContext);
      setGuestContext(nextGuestContext);
      setSession(null);
      sessionRef.current = null;
      setSessionHistory([]);
      setMessages([]);
      setOrders([]);
    } else if (clearGuestContext) {
      clearGuestSupportContext();
      setGuestContext(null);
      setSession(null);
      sessionRef.current = null;
      setSessionHistory([]);
      setMessages([]);
      setOrders([]);
    } else if (!getLocalStorageItem('token') && existingGuestContext) {
      setGuestContext(existingGuestContext);
    } else if (getLocalStorageItem('token')) {
      setGuestContext(null);
      const authOrderContext = getAuthOrderContextFromOpenSource(source);
      pendingAuthOrderContextRef.current = authOrderContext;
      if (authOrderContext) {
        setAuthOrderContextKey(`${authOrderContext.orderId || ''}:${authOrderContext.orderNo || ''}`);
      }
    }
    setOpen(true);
  }, [guestContext]);

  const handleSupportButtonPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    const position = buttonPosition || getDefaultButtonPosition();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: position.left,
      top: position.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleSupportButtonPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    setButtonPosition(clampButtonPosition({
      left: drag.left + deltaX,
      top: drag.top + deltaY,
    }));
  };

  const finishSupportButtonPointer = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const moved = drag.moved;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setButtonPosition((position) => {
      const next = clampButtonPosition(position || getDefaultButtonPosition());
      setLocalStorageItem(SUPPORT_BUTTON_POSITION_KEY, JSON.stringify(next));
      return next;
    });
    if (!moved) {
      openPanel();
    }
  };

  const closeOrderDetail = useCallback(() => {
    detailRequestSeqRef.current += 1;
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    setDetailLoading(false);
    setDetailOrder(null);
    setDetailItems([]);
  }, []);

  const navigate = useCallback((path: string) => {
    closeOrderDetail();
    setOrderSelectOpen(false);
    setOpen(false);
    routerNavigate(path);
  }, [closeOrderDetail, routerNavigate]);

  const closeSupportForNativeBack = useCallback(() => {
    if (orderSelectOpen) {
      setOrderSelectOpen(false);
      return true;
    }
    setOpen(false);
    return true;
  }, [orderSelectOpen]);

  useNativeBackHandler(open, closeSupportForNativeBack);
  useNativeBackHandler(Boolean(detailOrder || detailLoading), () => {
    closeOrderDetail();
    return true;
  });

  useEffect(() => {
    if (!open) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || hasActiveFocusTrap()) return;
      event.preventDefault();
      if (orderSelectOpen) {
        setOrderSelectOpen(false);
        return;
      }
      if (detailOrder || detailLoading) {
        closeOrderDetail();
        return;
      }
      setOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [closeOrderDetail, detailLoading, detailOrder, open, orderSelectOpen]);

  useEffect(() => {
    if (!open || !isMobileViewport) return;
    const panel = panelRef.current;
    if (!panel) return;
    const supportButtonNode = supportButtonRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFirstElement = () => {
      if (orderDetailOpenRef.current || orderSelectOpenRef.current || hasActiveFocusTrap()) return;
      const currentPanel = panelRef.current;
      if (!currentPanel) return;
      const [firstElement] = getFocusableSupportElements(currentPanel);
      (firstElement || currentPanel).focus({ preventScroll: true });
    };
    const focusTimer = window.setTimeout(focusFirstElement, 0);
    const handleFocusIn = (event: FocusEvent) => {
      if (orderDetailOpenRef.current || orderSelectOpenRef.current || hasActiveFocusTrap()) return;
      if (event.target instanceof Node && panel.contains(event.target)) return;
      focusFirstElement();
    };
    const handleTabKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || orderDetailOpenRef.current || orderSelectOpenRef.current) return;
      if (hasActiveFocusTrap()) return;
      const focusableElements = getFocusableSupportElements(panel);
      if (focusableElements.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement;
      if (!(activeElement instanceof HTMLElement) || !panel.contains(activeElement)) {
        event.preventDefault();
        firstElement.focus({ preventScroll: true });
        return;
      }
      if (event.shiftKey && activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus({ preventScroll: true });
        return;
      }
      if (!event.shiftKey && activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus({ preventScroll: true });
      }
    };
    document.addEventListener('focusin', handleFocusIn);
    window.addEventListener('keydown', handleTabKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('keydown', handleTabKey);
      if (previousFocus && previousFocus !== document.body && document.contains(previousFocus)) {
        previousFocus.focus({ preventScroll: true });
        return;
      }
      supportButtonNode?.focus({ preventScroll: true });
    };
  }, [isMobileViewport, open]);

  useEffect(() => {
    if (!open) {
      setSessionLoading(false);
    }
  }, [open]);

  useEffect(() => {
    const handleOpenSupport = (event: Event) => openPanel(event);
    window.addEventListener('shop:open-support', handleOpenSupport);
    onReady?.();
    return () => window.removeEventListener('shop:open-support', handleOpenSupport);
  }, [onReady, openPanel]);

  useEffect(() => {
    if (!initialOpenRequest || handledOpenRequestRef.current === initialOpenRequest.id) return;
    handledOpenRequestRef.current = initialOpenRequest.id;
    openPanel(initialOpenRequest);
  }, [initialOpenRequest, openPanel]);

  const send = async () => {
    if (!mountedRef.current || mutationRef.current || sending) return;
    if (conversationUnavailable) return;
    if (!canSendSupportMessage) {
      navigate(buildLoginUrlFromWindow());
      return;
    }
    const text = content.trim();
    if (!text) return;
    if (text.length > supportChatConfig.maxMessageChars) {
      announceAccessibleMessage(t('pages.support.messageTooLong', { count: supportChatConfig.maxMessageChars }), 'warning');
      return;
    }
    const mutationOptions = beginMutation();
    if (!mutationOptions) return;
    const guestContextForAction = activeGuestContext;
    setSending(true);
    try {
      const activeSession = sessionRef.current;
      if (activeSession && activeSession.status !== 'OPEN') {
        setSession(null);
        sessionRef.current = null;
        setMessages([]);
      }
      const activeSessionId = sessionRef.current?.status === 'OPEN' ? sessionRef.current.id : undefined;
      if (!mountedRef.current || mutationOptions.signal.aborted) return;
      if (guestContextForAction) {
        const res = await supportApi.sendGuestMessage(text, guestContextForAction.orderNo, guestContextForAction.email, activeSessionId, mutationOptions);
        if (!mountedRef.current || mutationOptions.signal.aborted) return;
        setSession(res.data.session);
        sessionRef.current = res.data.session;
        setSessionHistory([res.data.session]);
        setMessages((items) => mergeSupportMessages(items, [res.data.message]));
        setContent('');
        return;
      }
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        try {
          socketRef.current.send(JSON.stringify({
            type: 'SEND',
            sessionId: activeSessionId,
            content: text,
          }));
          if (mountedRef.current) setContent('');
          return;
        } catch (_wsError) {
          setConnected(false);
        }
      }
      const res = await supportApi.sendMessage(text, activeSessionId, mutationOptions);
      if (!mountedRef.current || mutationOptions.signal.aborted) return;
      setSession(res.data.session);
      upsertSessionHistory(res.data.session);
      setMessages((items) => mergeSupportMessages(items, [res.data.message]));
      setContent('');
    } catch (err: unknown) {
      if (mountedRef.current && !mutationOptions.signal.aborted) {
        announceAccessibleMessage(getApiErrorMessage(err, t('pages.support.connectFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setSending(false);
      finishMutation(mutationOptions);
    }
  };

  const sendOrder = async (orderId: number) => {
    if (!mountedRef.current || mutationRef.current || !Number.isSafeInteger(orderId) || orderId <= 0) return;
    if (conversationUnavailable) return;
    const order = orders.find((item) => item.id === orderId);
    if (!order) return;
    const mutationOptions = beginMutation();
    if (!mutationOptions) return;
    const guestContextForAction = activeGuestContext;
    setSendingOrderId(orderId);
    try {
      const text = encodeOrderMessage(order);
      const activeSession = sessionRef.current;
      if (activeSession && activeSession.status !== 'OPEN') {
        setSession(null);
        sessionRef.current = null;
        setMessages([]);
      }
      const activeSessionId = sessionRef.current?.status === 'OPEN' ? sessionRef.current.id : undefined;
      if (!mountedRef.current || mutationOptions.signal.aborted) return;
      if (guestContextForAction) {
        const res = await supportApi.sendGuestMessage(text, guestContextForAction.orderNo, guestContextForAction.email, activeSessionId, mutationOptions);
        if (!mountedRef.current || mutationOptions.signal.aborted) return;
        setSession(res.data.session);
        sessionRef.current = res.data.session;
        setSessionHistory([res.data.session]);
        setMessages((items) => mergeSupportMessages(items, [res.data.message]));
      } else {
        let sentOverSocket = false;
        if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
          try {
            socketRef.current.send(JSON.stringify({
              type: 'SEND',
              sessionId: activeSessionId,
              content: text,
            }));
            sentOverSocket = true;
          } catch (_wsError) {
            setConnected(false);
          }
        }
        if (!sentOverSocket) {
          const orderContextPayload = order.orderNo || order.id
            ? { orderId: order.id, ...(order.orderNo ? { orderNo: order.orderNo } : {}) }
            : undefined;
          const res = await supportApi.sendMessage(text, activeSessionId, mutationOptions, orderContextPayload);
          if (!mountedRef.current || mutationOptions.signal.aborted) return;
          setSession(res.data.session);
          upsertSessionHistory(res.data.session);
          setMessages((items) => mergeSupportMessages(items, [res.data.message]));
        }
      }
      if (mountedRef.current && !mutationOptions.signal.aborted) {
        announceAccessibleMessage(t('pages.support.orderSent'), 'success');
      }
    } catch (err: unknown) {
      if (mountedRef.current && !mutationOptions.signal.aborted) {
        announceAccessibleMessage(getApiErrorMessage(err, t('pages.support.connectFailed'), language), 'error');
      }
    } finally {
      if (mountedRef.current) setSendingOrderId(null);
      finishMutation(mutationOptions);
    }
  };

  const applyWorkflowAction = (action: SupportOrderWorkflowAction, order: SupportOrderContext) => {
    if (conversationUnavailable) return;
    const nextText = action.customerPrefill;
    setContent((current) => current.trim() ? `${current.trim()}\n${nextText}` : nextText);
    if (!sharedOrderContext || sharedOrderContext.id !== order.id) {
      void sendOrder(order.id);
    }
  };

  const openOrderDetail = async (orderId: unknown) => {
    const normalizedOrderId = normalizeSupportOrderId(orderId);
    if (!normalizedOrderId) return;
    detailAbortRef.current?.abort();
    const abortController = createApiAbortController();
    detailAbortRef.current = abortController;
    const requestId = detailRequestSeqRef.current + 1;
    detailRequestSeqRef.current = requestId;
    setDetailLoading(true);
    try {
      const guestEmail = activeGuestContext?.email;
      const guestOrderNo = activeGuestContext?.orderNo;
      const [orderRes, itemsRes] = await Promise.all([
        orderApi.getById(normalizedOrderId, guestEmail, guestOrderNo, { signal: abortController.signal }),
        orderApi.getItems(normalizedOrderId, guestEmail, guestOrderNo, { signal: abortController.signal }),
      ]);
      if (abortController.signal.aborted || detailRequestSeqRef.current !== requestId) return;
      setDetailOrder(orderRes.data);
      setDetailItems(itemsRes.data);
    } catch (error) {
      if (abortController.signal.aborted) return;
      if (detailRequestSeqRef.current === requestId) {
        reportNonBlockingError('CustomerSupportWidget.openOrderDetail', error);
        announceAccessibleMessage(t('pages.support.orderLoadFailed'), 'error');
      }
    } finally {
      if (detailRequestSeqRef.current === requestId) {
        if (detailAbortRef.current === abortController) {
          detailAbortRef.current = null;
          if (!abortController.signal.aborted) setDetailLoading(false);
        }
      }
    }
  };

  const closeSession = async () => {
    if (!mountedRef.current || mutationRef.current || !session || activeGuestContext) return;
    const closingSession = session;
    const closedSession = { ...closingSession, status: 'CLOSED' };
    const mutationOptions = beginMutation();
    if (!mutationOptions) return;
    setSession(closedSession);
    sessionRef.current = closedSession;
    try {
      const res = await supportApi.closeSession(closingSession.id, mutationOptions);
      if (!mountedRef.current || mutationOptions.signal.aborted) return;
      setSession(res.data);
      upsertSessionHistory(res.data);
    } catch (error) {
      if (mountedRef.current && !mutationOptions.signal.aborted) {
        reportNonBlockingError('CustomerSupportWidget.closeSession', error);
        setSession(closingSession);
        sessionRef.current = closingSession;
        announceAccessibleMessage(t('messages.operationFailed'), 'error');
      }
    } finally {
      finishMutation(mutationOptions);
    }
  };

  const sessionOptions = sessionHistory.map((item) => ({
    value: String(item.id),
    label: supportSessionLabel(item),
  }));
  const supportPanelCloseLabel = `${t('common.close')}: ${t('pages.support.title')}`;
  const supportSessionSelectLabel = `${t('pages.support.conversationBrief')}: ${assignedAgentText}`;
  const supportOrderSelectLabel = `${t('pages.support.sendOrder')}: ${t('pages.support.title')}`;
  const supportMessageInputLabel = canSendSupportMessage ? t('pages.support.inputPlaceholder') : t('pages.support.loginOrOrderRequired');
  const supportCloseSessionLabel = `${t('pages.support.closeSession')}: ${session ? supportSessionLabel(session) : t('pages.support.title')}`;
  const supportSendLabel = `${canSendSupportMessage ? t('common.send') : t('pages.auth.login')}: ${supportIntent.label}`;
  const supportQuickReplyLabel = (reply: string) => `${reply}: ${t('pages.support.triageTitle')}`;
  const supportWorkflowActionLabel = (action: SupportOrderWorkflowAction, order: SupportOrderContext) => `${action.label}: ${supportOrderLabel(order)}`;
  const supportViewOrderLabel = (order: Pick<SupportOrderContext, 'id' | 'orderNo'>) => `${t('pages.support.viewOrder')}: ${supportOrderLabel(order)}`;
  const supportShareOrderLabel = (order: Pick<SupportOrderContext, 'id' | 'orderNo'>) => `${t('pages.support.shareLatestOrder')}: ${supportOrderLabel(order)}`;

  const switchSession = async (sessionId: number) => {
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return;
    sessionSwitchAbortRef.current?.abort();
    const abortController = createApiAbortController();
    sessionSwitchAbortRef.current = abortController;
    const requestId = sessionSwitchRequestSeqRef.current + 1;
    sessionSwitchRequestSeqRef.current = requestId;
    const target = sessionHistory.find((item) => item.id === sessionId);
    if (target) {
      setSession(target);
      sessionRef.current = target;
    }
    setSessionSwitching(true);
    setSessionSwitchError('');
    setMessages([]);
    try {
      const messagesRes = activeGuestContext
        ? await supportApi.getGuestMessages(sessionId, activeGuestContext.orderNo, activeGuestContext.email, { limit: SUPPORT_MESSAGE_WINDOW, signal: abortController.signal })
        : await supportApi.getMessages(sessionId, { limit: SUPPORT_MESSAGE_WINDOW, signal: abortController.signal });
      if (abortController.signal.aborted || sessionSwitchRequestSeqRef.current !== requestId || sessionRef.current?.id !== sessionId) return;
      setMessages(mergeSupportMessages([], messagesRes.data));
      if (!activeGuestContext) {
        supportApi.getSessions({ limit: SUPPORT_SESSION_HISTORY_WINDOW, signal: abortController.signal })
          .then((res) => {
            if (!abortController.signal.aborted && sessionSwitchRequestSeqRef.current === requestId) {
              setSessionHistory(sortSupportSessions(res.data || []));
            }
          })
          .catch((error) => {
            if (!abortController.signal.aborted) reportNonBlockingError('CustomerSupportWidget.loadSessionHistoryAfterSwitch', error);
          });
        supportApi.markRead(sessionId, { signal: abortController.signal })
          .catch((error) => {
            if (!abortController.signal.aborted) reportNonBlockingError('CustomerSupportWidget.markReadAfterSwitch', error);
          });
      } else {
        supportApi.markGuestRead(sessionId, activeGuestContext.orderNo, activeGuestContext.email, { signal: abortController.signal })
          .catch((error) => {
            if (!abortController.signal.aborted) reportNonBlockingError('CustomerSupportWidget.markGuestReadAfterSwitch', error);
          });
      }
    } catch (error) {
      if (abortController.signal.aborted) return;
      reportNonBlockingError('CustomerSupportWidget.switchSession', error);
      if (sessionSwitchRequestSeqRef.current === requestId && sessionRef.current?.id === sessionId) {
        setSessionSwitchError(t('pages.support.loadFailed'));
      }
      announceAccessibleMessage(t('pages.support.loadFailed'), 'error');
    } finally {
      if (sessionSwitchAbortRef.current === abortController) sessionSwitchAbortRef.current = null;
      if (!abortController.signal.aborted && sessionSwitchRequestSeqRef.current === requestId && sessionRef.current?.id === sessionId) {
        setSessionSwitching(false);
      }
    }
  };
  return (
    <>
      <button
        ref={supportButtonRef}
        type="button"
        className={`customer-support-widget__button customer-support-widget__button--${language}${open ? ' customer-support-widget__button--open' : ''}`}
        onPointerDown={handleSupportButtonPointerDown}
        onPointerMove={handleSupportButtonPointerMove}
        onPointerUp={finishSupportButtonPointer}
        onPointerCancel={finishSupportButtonPointer}
        aria-label={t('pages.support.title')}
        aria-expanded={open}
        style={{
          // Commercial launcher position via CSS vars (desktop drag + mobile rail defaults in CSS).
          ['--support-launcher-left' as string]: isMobileViewport ? 'auto' : (buttonPosition ? `${buttonPosition.left}px` : 'auto'),
          ['--support-launcher-top' as string]: isMobileViewport ? 'auto' : (buttonPosition ? `${buttonPosition.top}px` : 'auto'),
          ['--support-launcher-right' as string]: isMobileViewport ? '16px' : (buttonPosition ? 'auto' : '24px'),
          ['--support-launcher-bottom' as string]: isMobileViewport
            ? 'calc(92px + env(safe-area-inset-bottom))'
            : (buttonPosition ? 'auto' : '24px'),
          ['--support-launcher-size' as string]: isMobileViewport ? '52px' : `${SUPPORT_BUTTON_SIZE}px`,
          ['--support-launcher-font-size' as string]: isMobileViewport ? '22px' : '24px',
        } as React.CSSProperties}
      >
        <ShopBadge count={unread} size="small">
          <ShopIcon path={SI.support} className="customer-support-widget__launcherIcon" />
        </ShopBadge>
      </button>

      {open ? (
        <div
          className="customer-support-widget__backdrop"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      ) : null}

      {open && (
        <div
          ref={panelRef}
          className={`customer-support-widget__panel customer-support-widget__panel--${language}`}
          role="dialog"
          aria-modal={isMobileViewport ? true : undefined}
          aria-label={t('pages.support.title')}
          tabIndex={-1}
        >
          <div className="customer-support-widget__header">
            <div className="customer-support-widget__stack">
              <span className="customer-support-widget__headerIcon" aria-hidden="true">
                <ShopIcon path={SI.support} />
              </span>
              <span className="customer-support-widget__headerCopy">
                <span className="customer-support-widget__headerTitle customer-support-widget__text customer-support-widget__text--strong">{t('pages.support.title')}</span>
                <span className="customer-support-widget__headerSubtitle customer-support-widget__text">
                  {assignedAgentText}
                </span>
              </span>
              <span className={`customer-support-widget__presence customer-support-widget__presence--${supportOnline ? 'online' : 'offline'}`} role="status">
                <span className="customer-support-widget__presenceDot" aria-hidden="true" />
                <span className="customer-support-widget__presenceText">{supportPresenceText}</span>
              </span>
            </div>
            <ShopButton className="customer-support-widget__headerClose" type="text" size="small" icon={<ShopIcon path={SI.close} />} aria-label={supportPanelCloseLabel} title={supportPanelCloseLabel} onClick={() => setOpen(false)} />
          </div>
          <div className="customer-support-widget__mobileStatus" aria-label={t('pages.support.conversationBrief')}>
            <span className={supportOnline ? 'is-online' : ''}>{supportPresenceText}</span>
            <span>{hasSharedOrder ? (boundOrderNo || t('pages.support.orderContextReady')) : t('pages.support.orderContextMissing')}</span>
            {unread > 0 ? <span>{unread}</span> : null}
          </div>
          {!activeGuestContext && sessionHistory.length > 1 ? (
            <div className="customer-support-widget__sessionPicker">
              <ShopSelect
                size="small"
                className="customer-support-widget__sessionSelect"
                value={session?.id != null ? String(session.id) : undefined}
                ariaLabel={supportSessionSelectLabel}
                title={supportSessionSelectLabel}
                disabled={sessionSwitching}
                onChange={(value) => {
                  if (value) void switchSession(Number(value));
                }}
                options={sessionOptions}
                popupClassName="shop-mobile-popup-layer"
                popupZIndex={SUPPORT_ORDER_OVERLAY_Z_INDEX + 1}
              />
            </div>
          ) : null}

          <div className="customer-support-widget__brief">
            <div>
              <span className="customer-support-widget__briefTitle customer-support-widget__text customer-support-widget__text--strong">{t('pages.support.conversationBrief')}</span>
              <span className="customer-support-widget__briefMeta customer-support-widget__text customer-support-widget__text--secondary">
                {t('pages.support.assignedAgent')}: {assignedAgentText}
              </span>
            </div>
            <div className="customer-support-widget__briefSide">
              {boundOrderNo ? (
                <ShopTag color="blue" className="customer-support-widget__flushTag">{boundOrderNo}</ShopTag>
              ) : null}
              <ShopTag color={hasSharedOrder ? 'green' : 'default'}>{hasSharedOrder ? t('pages.support.orderContextReady') : t('pages.support.orderContextMissing')}</ShopTag>
              {conversationUpdatedAt ? (
                <span className="customer-support-widget__briefMeta customer-support-widget__text customer-support-widget__text--secondary">
                  {t('pages.support.lastUpdated')}: {formatSafeDateTime(conversationUpdatedAt, dateLocale, '-')}
                </span>
              ) : null}
            </div>
          </div>

          {sessionLoading || sessionSwitching ? (
            <div
              className="customer-support-widget__loading"
              role="status"
              aria-live="polite"
              aria-busy="true"
              aria-label={t('common.loading')}
            >
              <span className="customer-support-widget__spinner customer-support-widget__spinner--sm" aria-hidden="true" />
              <span className="customer-support-widget__text">{t('common.loading')}</span>
            </div>
          ) : null}

          <div ref={listRef} className="customer-support-widget__messages">
            {sessionSwitching ? (
              <div
                className="customer-support-widget__loading customer-support-widget__loading--messages"
                role="status"
                aria-live="polite"
                aria-busy="true"
                aria-label={t('common.loading')}
              >
                <span className="customer-support-widget__spinner customer-support-widget__spinner--sm" aria-hidden="true" />
                <span className="customer-support-widget__text">{t('common.loading')}</span>
              </div>
            ) : sessionSwitchError ? (
              <ShopAlert
                className="customer-support-widget__sessionError"
                data-support-session-recovery="true"
                type="warning"
                showIcon
                message={sessionSwitchError}
                action={(
                  <div className="customer-support-widget__recoveryActions" data-support-recovery-actions="true">
                    <ShopButton size="small" type="primary" onClick={() => session?.id && switchSession(session.id)} aria-label={t('common.retry')} title={t('common.retry')}>
                      {t('common.retry')}
                    </ShopButton>
                    <ShopButton size="small" icon={<ShopIcon path={SI.fileSearch} />} onClick={() => navigate('/track-order')} aria-label={t('nav.trackOrder')} title={t('nav.trackOrder')}>
                      {t('nav.trackOrder')}
                    </ShopButton>
                    <ShopButton size="small" icon={<ShopIcon path={SI.shopping} />} onClick={() => navigate('/products')} aria-label={t('pages.cart.browse')} title={t('pages.cart.browse')}>
                      {t('pages.cart.browse')}
                    </ShopButton>
                    <ShopButton size="small" icon={<ShopIcon path={SI.gift} />} onClick={() => navigate('/coupons')} aria-label={t('nav.coupons')} title={t('nav.coupons')}>
                      {t('nav.coupons')}
                    </ShopButton>
                  </div>
                )}
              />
            ) : messages.length === 0 ? (
              <div className="customer-support-widget__emptyState" data-support-empty-actions="true">
                <div className="customer-support-widget__welcomeCard">
                  <div className="customer-support-widget__welcomeIcon">
                    <ShopIcon path={SI.support} />
                  </div>
                  <div className="customer-support-widget__emptyDescription">{t('pages.support.welcome')}</div>
                  <div className="customer-support-widget__welcomeQuickReplies">
                    {quickReplies.map((reply) => (
                      <button
                        key={reply}
                        type="button"
                        aria-label={supportQuickReplyLabel(reply)}
                        title={supportQuickReplyLabel(reply)}
                        onClick={() => setContent(reply)}
                        disabled={conversationUnavailable || mutationPending}
                      >
                        {reply}
                      </button>
                    ))}
                  </div>
                  <div className="customer-support-widget__emptyMultipath" data-support-empty-multipath="true">
                    <ShopButton size="small" icon={<ShopIcon path={SI.fileSearch} />} onClick={() => navigate('/track-order')} aria-label={t('nav.trackOrder')} title={t('nav.trackOrder')}>
                      {t('nav.trackOrder')}
                    </ShopButton>
                    <ShopButton size="small" icon={<ShopIcon path={SI.shopping} />} onClick={() => navigate('/products')} aria-label={t('pages.cart.browse')} title={t('pages.cart.browse')}>
                      {t('pages.cart.browse')}
                    </ShopButton>
                    <ShopButton size="small" icon={<ShopIcon path={SI.gift} />} onClick={() => navigate('/coupons')} aria-label={t('nav.coupons')} title={t('nav.coupons')}>
                      {t('nav.coupons')}
                    </ShopButton>
                  </div>
                </div>
              </div>
            ) : (
              <ul className="customer-support-widget__messageList" role="list">
                {messages.map((item) => {
                  const mine = item.senderRole === 'USER';
                  const order = decodeOrderMessage(item.content);
                  const orderId = normalizeSupportOrderId(order?.id);
                  return (
                    <li key={item.id} className={`customer-support-widget__messageRow ${mine ? 'customer-support-widget__messageRow--mine' : ''}`} role="listitem">
                      <div className={`customer-support-widget__messageShell ${mine ? 'customer-support-widget__messageShell--mine' : ''}`}>
                        <ShopAvatar
                          size={30}
                          className={`customer-support-widget__avatar ${mine ? 'customer-support-widget__avatar--mine' : ''}`}
                          icon={mine ? <ShopIcon path={SI.user} /> : <ShopIcon path={SI.support} />}
                        />
                        <div className={`customer-support-widget__message ${mine ? 'customer-support-widget__message--mine' : ''}`}>
                          <div className="customer-support-widget__messageMeta">
                            {mine ? t('pages.support.you') : t('pages.support.agent')}
                            {formatSafeTime(item.createdAt, dateLocale, { hour: '2-digit', minute: '2-digit' }, '') ? ` - ${formatSafeTime(item.createdAt, dateLocale, { hour: '2-digit', minute: '2-digit' })}` : ''}
                          </div>
                          {order ? (
                            <section className={`customer-support-widget__orderCard ${mine ? 'customer-support-widget__orderCard--mine' : ''}`}>
                              <div className="customer-support-widget__stack customer-support-widget__stack--start">
                                <ShopIcon path={SI.shopping} className="customer-support-widget__orderIcon" />
                                <div>
                                  <div className="customer-support-widget__orderTitle">{supportOrderLabel(order)}</div>
                                  <div className="customer-support-widget__orderAmount commerce-money">{formatMoney(order.totalAmount)}</div>
                                  <div className="customer-support-widget__orderTags">
                                    <ShopTag color="blue">{formatOrderStatusLabel(order.status)}</ShopTag>
                                    {order.paymentMethod ? <ShopTag>{paymentMethodLabel(order.paymentMethod, t)}</ShopTag> : null}
                                  </div>
                                  <ShopButton className="customer-support-widget__linkButton" type="link" size="small" aria-label={supportViewOrderLabel(order)} title={supportViewOrderLabel(order)} disabled={!orderId} onClick={() => openOrderDetail(orderId)}>
                                    {t('pages.support.viewOrder')}
                                  </ShopButton>
                                </div>
                              </div>
                            </section>
                          ) : (
                            <div className={`customer-support-widget__bubble ${mine ? 'customer-support-widget__bubble--mine' : ''}`}>
                              {item.content}
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {session?.status === 'CLOSED' && content.trim().length === 0 && (
            <div className="customer-support-widget__closedNotice">
              <span className="customer-support-widget__text customer-support-widget__text--secondary">{canSendSupportMessage ? t('pages.support.closed') : t('pages.support.loginOrOrderRequired')}</span>
            </div>
          )}

          <div className="customer-support-widget__composer">
            <details className="customer-support-widget__assistDrawer" data-support-assist-drawer="true">
              <summary className="customer-support-widget__assistSummary">
                <span className="customer-support-widget__assistSummaryMain">
                  <span className="customer-support-widget__triageTitle customer-support-widget__text customer-support-widget__text--strong">{t('pages.support.triageTitle')}</span>
                  <ShopTag color="blue" className="customer-support-widget__flushTag">{supportIntent.label}</ShopTag>
                </span>
                <ShopTag color={supportOnline ? 'green' : 'default'} className="customer-support-widget__flushTag customer-support-widget__assistStatus">
                  {supportConnectionHint}
                </ShopTag>
              </summary>
              <div className="customer-support-widget__assistBody">
                <div className="customer-support-widget__triage">
                  <div className="customer-support-widget__triageHeader customer-support-widget__stack">
                    <div>
                      <span className="customer-support-widget__triageTitle customer-support-widget__text customer-support-widget__text--strong">{t('pages.support.triageTitle')}</span>
                      <span className="customer-support-widget__triageHelper customer-support-widget__text customer-support-widget__text--secondary">{supportIntent.helper}</span>
                    </div>
                    <ShopTag color={supportOnline ? 'green' : 'default'} className="customer-support-widget__flushTag customer-support-widget__assistStatus">
                      {supportConnectionHint}
                    </ShopTag>
                  </div>
                  <div className="customer-support-widget__triageMeta">
                    <ShopTag color="blue" className="customer-support-widget__flushTag">{supportIntent.label}</ShopTag>
                    <span className={`customer-support-widget__messageQuality customer-support-widget__text ${messageTooLong ? 'customer-support-widget__text--danger' : 'customer-support-widget__text--secondary'}`}>
                      {messageQualityText}
                    </span>
                  </div>
                  {!hasSharedOrder && latestOrder ? (
                    <ShopButton
                      className="customer-support-widget__shareLatest"
                      size="small"
                      type="primary"
                      ghost
                      icon={<ShopIcon path={SI.shopping} />}
                      loading={sendingOrderId === latestOrder.id}
                      disabled={conversationUnavailable || mutationPending || sendingOrderId !== null}
                      aria-label={supportShareOrderLabel(latestOrder)}
                      title={supportShareOrderLabel(latestOrder)}
                      onClick={() => sendOrder(latestOrder.id)}
                    >
                      {t('pages.support.shareLatestOrder')}
                    </ShopButton>
                  ) : null}
                </div>
                {workflowOrder && workflowActions.length > 0 ? (
                  <div className="customer-support-widget__workflowActions">
                    <span className="customer-support-widget__workflowLabel customer-support-widget__text customer-support-widget__text--secondary">
                      {hasSharedOrder ? t('pages.support.recommendedActions') : t('pages.support.recommendedActionsWithOrder')}
                    </span>
                    <div className="customer-support-widget__workflowList">
                      {workflowActions.map((action) => (
                        <button
                          key={action.key}
                          type="button"
                          className="customer-support-widget__workflowChip"
                          disabled={conversationUnavailable || mutationPending || sendingOrderId !== null}
                          aria-label={supportWorkflowActionLabel(action, workflowOrder)}
                          title={supportWorkflowActionLabel(action, workflowOrder)}
                          onClick={() => applyWorkflowAction(action, workflowOrder)}
                        >
                          <strong>{action.label}</strong>
                          <span>{action.helper}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="customer-support-widget__quickReplies">
                  {quickReplies.map((reply) => (
                    <ShopButton
                      key={reply}
                      size="small"
                      aria-label={supportQuickReplyLabel(reply)}
                      title={supportQuickReplyLabel(reply)}
                      onClick={() => setContent((current) => current.trim() ? `${current.trim()}\n${reply}` : reply)}
                      disabled={conversationUnavailable || mutationPending}
                    >
                      {reply}
                    </ShopButton>
                  ))}
                </div>
                <div className="customer-support-widget__orderPicker">
                  <div className="customer-support-widget__orderPickerHeader customer-support-widget__stack">
                    <span className="customer-support-widget__text customer-support-widget__text--secondary">{t('pages.support.sendOrder')}</span>
                    <ShopIcon path={SI.sound} className="customer-support-widget__soundIcon" />
                  </div>
                  {ordersLoadFailed ? (
                    <ShopAlert
                      className="customer-support-widget__orderAlert"
                      data-support-orders-recovery="true"
                      type="warning"
                      showIcon
                      message={t('messages.operationFailed')}
                      action={(
                        <div className="customer-support-widget__recoveryActions" data-support-recovery-actions="true">
                          <ShopButton size="small" type="primary" onClick={fetchSupportOrders} aria-label={t('common.retry')} title={t('common.retry')}>
                            {t('common.retry')}
                          </ShopButton>
                          <ShopButton size="small" icon={<ShopIcon path={SI.fileSearch} />} onClick={() => navigate('/track-order')} aria-label={t('nav.trackOrder')} title={t('nav.trackOrder')}>
                            {t('nav.trackOrder')}
                          </ShopButton>
                          <ShopButton size="small" icon={<ShopIcon path={SI.shopping} />} onClick={() => navigate('/products')} aria-label={t('pages.cart.browse')} title={t('pages.cart.browse')}>
                            {t('pages.cart.browse')}
                          </ShopButton>
                        </div>
                      )}
                    />
                  ) : null}
                  <ShopSelect
                    className="customer-support-widget__orderSelect"
                    placeholder={t('pages.support.pickOrder')}
                    ariaLabel={supportOrderSelectLabel}
                    title={supportOrderSelectLabel}
                    options={orderOptions}
                    open={orderSelectOpen}
                    onChange={(value) => {
                      if (!value) return;
                      setOrderSelectOpen(false);
                      sendOrder(Number(value));
                    }}
                    onOpenChange={(visible) => {
                      setOrderSelectOpen(visible);
                      if (visible) {
                        fetchSupportOrders();
                      }
                    }}
                    popupClassName="shop-mobile-popup-layer support-order-select-popup"
                    popupZIndex={SUPPORT_ORDER_OVERLAY_Z_INDEX + 1}
                    popupMaxHeight={isMobileViewport ? 220 : 280}
                    loading={ordersLoading || sendingOrderId !== null}
                    disabled={conversationUnavailable || mutationPending || sendingOrderId !== null}
                    emptyContent={
                      ordersLoading ? (
                        <span
                          className="customer-support-widget__orderSelectLoading"
                          role="status"
                          aria-live="polite"
                          aria-busy="true"
                          aria-label={t('common.loading')}
                        >
                          <span className="customer-support-widget__spinner customer-support-widget__spinner--sm" aria-hidden="true" />
                          <span className="customer-support-widget__text">{t('common.loading')}</span>
                        </span>
                      ) : ordersLoadFailed ? (
                        t('messages.operationFailed')
                      ) : (
                        <div className="customer-support-widget__orderSelectEmpty" data-support-order-select-empty="true">
                          <span className="customer-support-widget__text customer-support-widget__text--secondary">{t('pages.support.noOrderItems')}</span>
                          <span className="customer-support-widget__orderSelectEmptyHint customer-support-widget__text customer-support-widget__text--secondary">
                            {t('pages.support.noOrderItemsHint')}
                          </span>
                          <div className="customer-support-widget__recoveryActions" data-support-order-select-empty-actions="true">
                            <ShopButton size="small" type="primary" icon={<ShopIcon path={SI.fileSearch} />} onClick={() => navigate('/track-order')} aria-label={t('nav.trackOrder')} title={t('nav.trackOrder')}>
                              {t('nav.trackOrder')}
                            </ShopButton>
                            <ShopButton size="small" icon={<ShopIcon path={SI.shopping} />} onClick={() => navigate('/products')} aria-label={t('pages.cart.browse')} title={t('pages.cart.browse')}>
                              {t('pages.cart.browse')}
                            </ShopButton>
                            <ShopButton size="small" icon={<ShopIcon path={SI.gift} />} onClick={() => navigate('/coupons')} aria-label={t('nav.coupons')} title={t('nav.coupons')}>
                              {t('nav.coupons')}
                            </ShopButton>
                          </div>
                        </div>
                      )
                    }
                  />
                </div>
              </div>
            </details>
            <div className="customer-support-widget__inputDock" data-support-input-dock="true">
              <ShopTextArea
                value={content}
                disabled={conversationUnavailable || mutationPending}
                maxLength={supportChatConfig.maxMessageChars}
                showCount
                onChange={(event) => setContent(event.target.value)}
                onPressEnter={(event) => {
                  if (!event.shiftKey) {
                    event.preventDefault();
                    send();
                  }
                }}
                placeholder={canSendSupportMessage ? t('pages.support.inputPlaceholder') : t('pages.support.loginOrOrderRequired')}
                className="customer-support-widget__messageInput"
                aria-label={supportMessageInputLabel}
                title={supportMessageInputLabel}
                autoSize={{ minRows: 2, maxRows: 4 }}
              />
              <div className="customer-support-widget__actions">
                <ShopPopconfirm
                  title={t('pages.support.closeSessionConfirmTitle')}
                  description={t('pages.support.closeSessionConfirmDesc')}
                  okText={t('pages.support.closeSessionConfirmOk')}
                  cancelText={t('common.cancel')}
                  okDanger
                  rootClassName="customer-support-widget__closeConfirm"
                  disabled={conversationUnavailable || mutationPending || Boolean(activeGuestContext) || !session || session.status !== 'OPEN'}
                  onConfirm={closeSession}
                >
                  <ShopButton className="customer-support-widget__secondaryAction" aria-label={supportCloseSessionLabel} title={supportCloseSessionLabel} disabled={conversationUnavailable || mutationPending || Boolean(activeGuestContext) || !session || session.status !== 'OPEN'}>{t('pages.support.closeSession')}</ShopButton>
                </ShopPopconfirm>
                <ShopButton className="customer-support-widget__primaryAction" type="primary" icon={<ShopIcon path={SI.send} />} aria-label={supportSendLabel} title={supportSendLabel} loading={sending} disabled={conversationUnavailable || mutationPending || sending || (canSendSupportMessage && (messageTooLong || messageLength === 0))} onClick={send}>{canSendSupportMessage ? t('common.send') : t('pages.auth.login')}</ShopButton>
              </div>
            </div>
          </div>
        </div>
      )}
      <ShopModal
        rootClassName="customer-support-widget__orderModalRoot"
        className="profile-mobile-safe-modal customer-support-widget__orderModal"
        width={isMobileViewport ? 'calc(100vw - 20px)' : 520}
        title={supportOrderTitle(detailOrder)}
        open={!!detailOrder || detailLoading}
        onClose={closeOrderDetail}
        footer={null}
        ariaLabel={supportOrderTitle(detailOrder) || t('pages.support.title')}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        {detailLoading ? (
          <div
            className="customer-support-widget__orderLoading"
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label={t('common.loading')}
          >
            <span className="customer-support-widget__spinner" aria-hidden="true" />
          </div>
        ) : detailOrder ? (
          <div className="customer-support-widget__orderDetail customer-support-widget__stack customer-support-widget__stack--vertical">
            <div className="customer-support-widget__stack customer-support-widget__stack--wrap">
              <ShopTag color="blue">{formatOrderStatusLabel(detailOrder.status)}</ShopTag>
              {detailOrder.paymentMethod ? <ShopTag>{paymentMethodLabel(detailOrder.paymentMethod, t)}</ShopTag> : null}
              <span className="customer-support-widget__money customer-support-widget__text customer-support-widget__text--strong commerce-money">{formatMoney(detailOrder.totalAmount)}</span>
            </div>
            {detailOrder.shippingAddress ? <span className="customer-support-widget__text customer-support-widget__text--secondary">{detailOrder.shippingAddress}</span> : null}
            {detailItems.length === 0 ? (
              <div className="customer-support-widget__orderItemsEmpty" data-support-order-items-empty="true">
                <span className="customer-support-widget__text customer-support-widget__text--secondary">{t('pages.support.noOrderItems')}</span>
                <span className="customer-support-widget__orderSelectEmptyHint customer-support-widget__text customer-support-widget__text--secondary">
                  {t('pages.support.noOrderItemsHint')}
                </span>
                <div className="customer-support-widget__recoveryActions" data-support-order-items-empty-actions="true">
                  <ShopButton size="small" type="primary" icon={<ShopIcon path={SI.fileSearch} />} onClick={() => navigate('/track-order')} aria-label={t('nav.trackOrder')} title={t('nav.trackOrder')}>
                    {t('nav.trackOrder')}
                  </ShopButton>
                  <ShopButton size="small" icon={<ShopIcon path={SI.shopping} />} onClick={() => navigate('/products')} aria-label={t('pages.cart.browse')} title={t('pages.cart.browse')}>
                    {t('pages.cart.browse')}
                  </ShopButton>
                  <ShopButton size="small" icon={<ShopIcon path={SI.gift} />} onClick={() => navigate('/coupons')} aria-label={t('nav.coupons')} title={t('nav.coupons')}>
                    {t('nav.coupons')}
                  </ShopButton>
                </div>
              </div>
            ) : (
              <ul className="customer-support-widget__orderItemList" role="list">
                {detailItems.map((item, index) => {
                  const productName = supportOrderItemName(item);
                  return (
                    <li key={`${item.productId}-${index}`} className="customer-support-widget__orderItem" role="listitem">
                      <div className="customer-support-widget__orderItemMeta">
                        <img
                          src={resolveSupportOrderImage(item.imageUrl)}
                          alt={productName}
                          className="customer-support-widget__orderItemImage"
                          onError={(event) => {
                            if (event.currentTarget.src !== supportOrderImageFallback) {
                              event.currentTarget.src = supportOrderImageFallback;
                            }
                          }}
                        />
                        <div className="customer-support-widget__orderItemCopy">
                          <div className="customer-support-widget__orderItemTitle">{productName}</div>
                          {item.selectedSpecs ? (
                            <span className="customer-support-widget__text customer-support-widget__text--secondary">{formatSelectedSpecs(item.selectedSpecs, t, language)}</span>
                          ) : null}
                          <span className="customer-support-widget__itemUnit customer-support-widget__text customer-support-widget__text--secondary commerce-atomic commerce-price-quantity">
                            <span className="commerce-money">{formatMoney(item.price)}</span>
                            <span className="commerce-quantity">x {item.quantity}</span>
                          </span>
                        </div>
                      </div>
                      <span className="customer-support-widget__itemTotal customer-support-widget__text customer-support-widget__text--strong commerce-money">{formatMoney(item.price * item.quantity)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </ShopModal>
    </>
  );
};

export default CustomerSupportWidget;
