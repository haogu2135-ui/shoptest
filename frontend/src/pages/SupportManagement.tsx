import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import message from '../components/ShopMessage';
import ShopSearchField from '../components/ShopSearchField';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopModal from '../components/ShopModal';
import { ShopTextArea } from '../components/ShopInput';
import { CheckCircleOutlined, CopyOutlined, GiftOutlined, SearchOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createApiAbortController, supportApi, supportWebSocketProtocols, supportWebSocketUrl, userApi } from '../api';
import type { ApiRequestOptions } from '../api';
import { adminApi, adminSupportApi } from '../api/admin';
import type { AdminUserLoyaltyResponse, Order, OrderItem, SupportAdminSummary, SupportMessage, SupportSession } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { useMarket } from '../hooks/useMarket';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { parseSupportSocketPayload, supportChatConfig } from '../utils/supportChatConfig';
import { buildSupportOrderWorkflowActions } from '../utils/supportWorkflow';
import { getApiErrorMessage } from '../utils/apiError';
import { decodeSupportOrderMessage, type SupportOrderContext } from '../utils/supportOrderMessage';
import { formatSafeDateTime, formatSafeTime, getSafeTime } from '../utils/dateFormat';
import { getLocalStorageItem } from '../utils/safeStorage';
import { useReconnectingWebSocket } from '../hooks/useReconnectingWebSocket';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import { copyTextWithFallback } from '../utils/clipboard';
import { paymentMethodLabel } from '../utils/paymentMethods';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  COUPONS_BIRTHDAY_REISSUE_PERMISSION,
  LOYALTY_ADJUST_PERMISSION,
  LOYALTY_PAGE_PERMISSION,
  SUPPORT_ASSIGN_PERMISSION,
  SUPPORT_CLOSE_PERMISSION,
  SUPPORT_PAGE_PERMISSION,
  SUPPORT_READ_STATE_PERMISSION,
  SUPPORT_REOPEN_PERMISSION,
  SUPPORT_REPLY_PERMISSION,
  USERS_PAGE_PERMISSION,
} from '../utils/roles';
import AdminUserLoyaltyModal from '../components/AdminUserLoyaltyModal';
import ShopButton from '../components/ShopButton';
import ShopSpin from '../components/ShopSpin';
import ShopEmpty from '../components/ShopEmpty';
import ShopBadge from '../components/ShopBadge';
import ShopList from '../components/ShopList';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import './SupportManagement.css';

const Text = ShopTypography.Text;
const Title = ShopTypography.Title;
const SUPPORT_MESSAGE_WINDOW = 80;
const SUPPORT_QUEUE_PAGE_SIZE = 20;
const SUPPORT_POLL_INTERVAL_MS = 10 * 1000;
const SUPPORT_LOYALTY_TIER_COLORS: Record<string, string> = {
  BRONZE: 'default',
  SILVER: 'cyan',
  GOLD: 'gold',
  PAW_VIP: 'purple',
};
type LegacyAudioWindow = Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext };

const resolveOrderTrackingInfo = (order: Order | null) => {
  if (!order) return { trackingNumber: '', carrier: '' };
  const trackingNumber = String(order.trackingNumber || '').trim();
  const carrier = String(
    order.trackingCarrierName
    || order.trackingCarrierCode
    || (order as Order & { trackingCarrier?: string }).trackingCarrier
    || '',
  ).trim();
  return { trackingNumber, carrier };
};
const supportOrderImageFallback = productImageFallback;
const resolveSupportOrderImage = resolveProductImage;
const SUPPORT_MANAGEMENT_STATUS_LABEL_KEYS = new Set([
  'PENDING_PAYMENT',
  'PENDING_SHIPMENT',
  'SHIPPED',
  'PENDING_RECEIPT',
  'COMPLETED',
  'CANCELLED',
  'RETURN_REQUESTED',
  'RETURN_APPROVED',
  'RETURN_SHIPPED',
  'RETURN_REFUNDING',
  'RETURNED',
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'REFUNDING',
  'REFUNDED',
  'DELIVERED',
  'OPEN',
  'CLOSED',
]);

const newestSupportMessageId = (items: SupportMessage[]) => {
  let maxId = 0;
  for (const item of items) maxId = Math.max(maxId, Number(item.id) || 0);
  return maxId || undefined;
};

const mergeSupportMessages = (current: SupportMessage[], incoming: SupportMessage[]) => {
  const byId = new Map<number, SupportMessage>();
  const addMessages = (items: SupportMessage[]) => {
    for (const item of items) {
      if (Number.isSafeInteger(item.id) && item.id > 0) byId.set(item.id, item);
    }
  };
  addMessages(current);
  addMessages(incoming);
  const merged: SupportMessage[] = [];
  byId.forEach((item) => merged.push(item));
  merged.sort((left, right) => left.id - right.id);
  if (merged.length > SUPPORT_MESSAGE_WINDOW) merged.splice(0, merged.length - SUPPORT_MESSAGE_WINDOW);
  return merged;
};

const readAdminSupportToken = () => {
  return getLocalStorageItem('token') || '';
};

const supportSessionMatchesQueue = (session: SupportSession, filter?: string, search?: string) => {
  const normalizedFilter = String(filter || 'ALL').toUpperCase();
  if (normalizedFilter === 'NEEDS_REPLY' && (session.status !== 'OPEN' || Number(session.unreadByAdmin || 0) <= 0)) {
    return false;
  }
  if (normalizedFilter !== 'ALL' && normalizedFilter !== 'NEEDS_REPLY' && session.status !== normalizedFilter) {
    return false;
  }
  const normalizedSearch = String(search || '').trim().toLowerCase();
  if (!normalizedSearch) {
    return true;
  }
  const searchable = `${session.id} ${session.userId} ${session.username || ''} ${session.orderNo || ''} ${session.status || ''} ${session.assignedAdminName || ''} ${session.lastMessage || ''}`.toLowerCase();
  return searchable.includes(normalizedSearch);
};

const SupportManagement: React.FC = () => {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<SupportSession[]>([]);
  const [summary, setSummary] = useState<SupportAdminSummary | null>(null);
  const [selectedSession, setSelectedSession] = useState<SupportSession | null>(null);

  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [filter, setFilter] = useState<string | undefined>('OPEN');
  const [queueSearch, setQueueSearch] = useState('');
  const [queueSearchInput, setQueueSearchInput] = useState('');
  const [queuePage, setQueuePage] = useState(1);
  const [queuePageSize, setQueuePageSize] = useState(SUPPORT_QUEUE_PAGE_SIZE);
  const [queueTotal, setQueueTotal] = useState(0);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [messageLoading, setMessageLoading] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [connected, setConnected] = useState(false);
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reissueLoading, setReissueLoading] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [detailItems, setDetailItems] = useState<OrderItem[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [customer360Open, setCustomer360Open] = useState(true);
  const [customer360Loading, setCustomer360Loading] = useState(false);
  const [customer360Orders, setCustomer360Orders] = useState<Order[]>([]);
  const [customer360OrdersError, setCustomer360OrdersError] = useState<string | null>(null);
  const [customer360Loyalty, setCustomer360Loyalty] = useState<AdminUserLoyaltyResponse | null>(null);
  const [customer360LoyaltyError, setCustomer360LoyaltyError] = useState<string | null>(null);
  const [customer360ReloadToken, setCustomer360ReloadToken] = useState(0);
  const [loyaltyModalOpen, setLoyaltyModalOpen] = useState(false);
  const [currentAdminId, setCurrentAdminId] = useState(0);
  const {
    error: permissionsError,
    reloadPermissions,
    hasPermission,
  } = useAdminPermissions();
  const listRef = useRef<HTMLDivElement | null>(null);
  const conversationPaneRef = useRef<HTMLDivElement | null>(null);
  const sessionsRef = useRef<SupportSession[]>([]);
  const queueTotalRef = useRef(0);
  const messagesRef = useRef<SupportMessage[]>([]);
  const selectedSessionRef = useRef<SupportSession | null>(null);
  const queueFilterRef = useRef<string | undefined>(filter);
  const queueSearchRef = useRef(queueSearch);
  const audioContextRef = useRef<AudioContext | null>(null);
  const messageRequestSeqRef = useRef(0);
  const messageAbortRef = useRef<AbortController | null>(null);
  const queueRequestSeqRef = useRef(0);
  const queueAbortRef = useRef<AbortController | null>(null);
  const actionRef = useRef(false);
  const actionAbortRef = useRef<AbortController | null>(null);
  const detailRequestSeqRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const customer360SeqRef = useRef(0);
  const customer360AbortRef = useRef<AbortController | null>(null);
  const readStateAbortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();
  const supportOrderItemName = (item: Pick<OrderItem, 'productId' | 'productName'>) => (
    (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId })
  );
  const formatStatusLabel = useCallback((value?: string) => {
    const rawValue = String(value || '').trim();
    const normalized = rawValue.toUpperCase();
    if (!normalized) return '-';
    if (SUPPORT_MANAGEMENT_STATUS_LABEL_KEYS.has(normalized)) {
      return t(`status.${normalized}`);
    }
    return rawValue;
  }, [t]);
  const formatOrderStatus = formatStatusLabel;
  const canReplySupport = hasPermission(SUPPORT_REPLY_PERMISSION);
  const canAssignSupport = hasPermission(SUPPORT_ASSIGN_PERMISSION);
  const canCloseSupport = hasPermission(SUPPORT_CLOSE_PERMISSION);
  const canReopenSupport = hasPermission(SUPPORT_REOPEN_PERMISSION);
  const canUpdateSupportReadState = hasPermission(SUPPORT_READ_STATE_PERMISSION);
  const canReissueBirthdayCoupons = hasPermission(COUPONS_BIRTHDAY_REISSUE_PERMISSION);
  const canViewOrders = hasPermission('orders');
  const canViewLoyalty = hasPermission(LOYALTY_PAGE_PERMISSION)
    || hasPermission(USERS_PAGE_PERMISSION)
    || hasPermission(SUPPORT_PAGE_PERMISSION);
  const canAdjustLoyalty = hasPermission(LOYALTY_ADJUST_PERMISSION);
  const customerUserId = Number(selectedSession?.userId || 0);
  const isRegisteredCustomer = Boolean(selectedSession && customerUserId > 0);
  const customerName = String(selectedSession?.username || '').trim();
  const customerSessionRecord = selectedSession as (SupportSession & { email?: string; userEmail?: string }) | null;
  const customerEmail = String(customerSessionRecord?.email || customerSessionRecord?.userEmail || '').trim();
  const adminSupportToken = readAdminSupportToken();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      queueRequestSeqRef.current += 1;
      messageRequestSeqRef.current += 1;
      customer360SeqRef.current += 1;
      queueAbortRef.current?.abort();
      messageAbortRef.current?.abort();
      actionAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      customer360AbortRef.current?.abort();
      readStateAbortRef.current?.abort();
      pollAbortRef.current?.abort();
      queueAbortRef.current = null;
      messageAbortRef.current = null;
      actionAbortRef.current = null;
      detailAbortRef.current = null;
      customer360AbortRef.current = null;
      readStateAbortRef.current = null;
      pollAbortRef.current = null;
      actionRef.current = false;
    };
  }, []);

  const beginAction = useCallback((): ApiRequestOptions | null => {
    if (!mountedRef.current || actionRef.current) return null;
    actionRef.current = true;
    const abortController = new AbortController();
    actionAbortRef.current = abortController;
    setActionPending(true);
    return { signal: abortController.signal };
  }, []);

  const finishAction = useCallback((options: ApiRequestOptions) => {
    actionRef.current = false;
    if (actionAbortRef.current?.signal === options.signal) actionAbortRef.current = null;
    if (mountedRef.current) setActionPending(false);
  }, []);

  const markSessionRead = useCallback((sessionId: number, signal?: AbortSignal) => {
    if (!mountedRef.current) return;
    if (signal) {
      adminSupportApi.markRead(sessionId, { signal }).catch(() => undefined);
      return;
    }
    readStateAbortRef.current?.abort();
    const abortController = new AbortController();
    readStateAbortRef.current = abortController;
    adminSupportApi.markRead(sessionId, { signal: abortController.signal })
      .catch(() => undefined)
      .finally(() => {
        if (readStateAbortRef.current === abortController) readStateAbortRef.current = null;
      });
  }, []);

  useEffect(() => {
    if (!readAdminSupportToken()) return;
    let disposed = false;
    const abortController = createApiAbortController();
    userApi.getProfile({ signal: abortController.signal })
      .then((res) => {
        if (!disposed && !abortController.signal.aborted) setCurrentAdminId(Number(res.data.id || 0));
      })
      .catch(() => {
        if (!disposed && !abortController.signal.aborted) setCurrentAdminId(0);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, []);

  useEffect(() => {
    setLoyaltyModalOpen(false);
  }, [customerUserId]);

  useEffect(() => {
    return () => {
      const context = audioContextRef.current;
      audioContextRef.current = null;
      if (context && context.state !== 'closed') {
        void context.close()
          .catch((error) => reportNonBlockingError('SupportManagement.closeAudioContext', error));
      }
    };
  }, []);

  const playTone = () => {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const audioWindow = window as LegacyAudioWindow;
      const AudioCtor = audioWindow.AudioContext || audioWindow.webkitAudioContext;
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
      reportNonBlockingError('SupportManagement.playTone', error);
    }

  };

  const decodeOrderMessage = useCallback(decodeSupportOrderMessage, []);

  const displayLastMessage = (content?: string) => {

    if (!content) return t('pages.support.noMessages');

    const order = decodeOrderMessage(content);

    return order ? `${t('pages.support.order')} ${order.orderNo || `#${order.id}`}` : content;
  };

  const latestOrderContext = useMemo<SupportOrderContext | null>(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const order = decodeOrderMessage(messages[index].content);
      if (order?.id && order?.status) return order;
    }
    return null;
  }, [decodeOrderMessage, messages]);

  const workflowActions = useMemo(
    () => latestOrderContext
      ? buildSupportOrderWorkflowActions(latestOrderContext, language, formatOrderStatus(latestOrderContext.status))
      : [],
    [formatOrderStatus, language, latestOrderContext]
  );

  const replyText = content.trim();
  const replyTooLong = replyText.length > supportChatConfig.maxMessageChars;
  const conversationUnavailable = Boolean(messageLoading || messageError);
  const replyReady = Boolean(canReplySupport && selectedSession && selectedSession.status === 'OPEN' && replyText && !replyTooLong && !conversationUnavailable && !actionPending);
  const replyReadinessText = messageLoading
    ? t('common.loading')
    : messageError
    ? messageError
    : !canReplySupport
    ? t('adminLayout.noPermission')
    : !selectedSession
    ? t('pages.adminSupport.replySelectSession')
    : selectedSession.status !== 'OPEN'
      ? t('pages.adminSupport.replyClosedSession')
      : replyTooLong
        ? t('pages.support.messageTooLongInline', { count: supportChatConfig.maxMessageChars })
        : replyText
          ? t('pages.adminSupport.replyReady')
          : latestOrderContext
            ? t('pages.adminSupport.replyUseWorkflow')
            : t('pages.adminSupport.replyNeedsContext');

  const sortSupportSessions = (items: SupportSession[]) => {
    const decorated: Array<{
      item: SupportSession;
      index: number;
      unread: number;
      open: number;
      updatedAt: number;
    }> = [];
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      decorated.push({
        item,
        index,
        unread: Number(item.unreadByAdmin || 0),
        open: item.status === 'OPEN' ? 1 : 0,
        updatedAt: getSafeTime(item.updatedAt),
      });
    }
    decorated.sort((left, right) => (
      right.unread - left.unread
      || right.open - left.open
      || right.updatedAt - left.updatedAt
      || right.item.id - left.item.id
      || left.index - right.index
    ));
    const sorted: SupportSession[] = [];
    for (const entry of decorated) sorted.push(entry.item);
    return sorted;
  };

  useEffect(() => {
    selectedSessionRef.current = selectedSession;
  }, [selectedSession]);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    queueTotalRef.current = queueTotal;
  }, [queueTotal]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    queueFilterRef.current = filter;
  }, [filter]);

  useEffect(() => {
    queueSearchRef.current = queueSearch;
  }, [queueSearch]);

  const mergeSessionIntoCurrentQueue = useCallback((session: SupportSession, options?: { countNewMatch?: boolean }) => {
    if (!mountedRef.current) return;
    const matchesQueue = supportSessionMatchesQueue(session, queueFilterRef.current, queueSearchRef.current);
    const currentItems = sessionsRef.current;
    let existed = false;
    const remaining: SupportSession[] = [];
    for (const item of currentItems) {
      if (item.id === session.id) existed = true;
      else remaining.push(item);
    }
    setSelectedSession((current) => current?.id === session.id ? session : current);
    const nextItems = matchesQueue ? sortSupportSessions([session, ...remaining]) : remaining;
    sessionsRef.current = nextItems;
    setSessions(nextItems);
    if (!matchesQueue && existed) {
      const nextTotal = Math.max(0, queueTotalRef.current - 1);
      queueTotalRef.current = nextTotal;
      setQueueTotal(nextTotal);
    } else if (matchesQueue && !existed && options?.countNewMatch) {
      const nextTotal = queueTotalRef.current + 1;
      queueTotalRef.current = nextTotal;
      setQueueTotal(nextTotal);
    }
  }, []);

  const loadSessions = useCallback(async (options?: { status?: string; page?: number; pageSize?: number; search?: string; isActive?: () => boolean }) => {
    if (!mountedRef.current || options?.isActive?.() === false) return;
    const requestSeq = queueRequestSeqRef.current + 1;
    queueRequestSeqRef.current = requestSeq;
    queueAbortRef.current?.abort();
    const abortController = new AbortController();
    queueAbortRef.current = abortController;
    const shouldApply = () => mountedRef.current
      && queueRequestSeqRef.current === requestSeq
      && options?.isActive?.() !== false
      && !abortController.signal.aborted;
    try {
      setQueueLoading(true);
      setQueueError(null);
      const effectiveStatus = options?.status === undefined ? filter : options.status;
      const effectivePage = options?.page || queuePage;
      const effectivePageSize = options?.pageSize || queuePageSize;
      const effectiveSearch = options?.search === undefined ? queueSearch : options.search;
      const apiStatus = effectiveStatus === 'NEEDS_REPLY' ? 'OPEN' : effectiveStatus;
      const [sessionsRes, summaryRes] = await Promise.all([
        adminSupportApi.getSessions({
          status: apiStatus,
          needsReply: effectiveStatus === 'NEEDS_REPLY',
          search: effectiveSearch,
          page: effectivePage,
          size: effectivePageSize,
        }, { signal: abortController.signal }),
        adminSupportApi.getSummary({ signal: abortController.signal }).catch(() => null),
      ]);
      if (!shouldApply()) return;
      const nextSessions = sortSupportSessions(sessionsRes.data.items);
      sessionsRef.current = nextSessions;
      queueTotalRef.current = sessionsRes.data.total;
      setSessions(nextSessions);
      setQueueTotal(sessionsRes.data.total);
      setQueuePage(sessionsRes.data.page);
      setQueuePageSize(sessionsRes.data.size);

      setSummary(summaryRes?.data || null);
      const currentSession = selectedSessionRef.current;
      if (currentSession) {
        for (const item of sessionsRes.data.items) {
          if (item.id === currentSession.id) {
            setSelectedSession(item);
            break;
          }
        }
      }
    } catch (err: unknown) {
      if (shouldApply()) {
        const errorMessage = getApiErrorMessage(err, t('pages.adminSupport.loadFailed'), language);
        setQueueError(errorMessage);
        message.error(errorMessage);
      }
    } finally {
      if (queueAbortRef.current === abortController) queueAbortRef.current = null;
      if (shouldApply()) {
        setQueueLoading(false);
      }
    }
  }, [filter, language, queuePage, queuePageSize, queueSearch, t]);

  const handoffConversationOnMobile = useCallback(() => {
    const isStackedLayout = window.matchMedia?.('(max-width: 900px)').matches ?? window.innerWidth <= 900;
    if (!isStackedLayout) return;

    window.requestAnimationFrame(() => {
      const pane = conversationPaneRef.current;
      if (!pane) return;
      pane.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      pane.focus({ preventScroll: true });
    });
  }, []);

  const loadMessages = async (session: SupportSession) => {
    if (!mountedRef.current) return;
    const requestSeq = messageRequestSeqRef.current + 1;
    messageRequestSeqRef.current = requestSeq;
    messageAbortRef.current?.abort();
    const abortController = new AbortController();
    messageAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && messageRequestSeqRef.current === requestSeq
      && selectedSessionRef.current?.id === session.id
      && !abortController.signal.aborted;
    setSelectedSession(session);
    selectedSessionRef.current = session;
    setMessageLoading(true);
    setMessageError(null);
    setMessages([]);
    setContent('');
    handoffConversationOnMobile();
    try {
      const res = await adminSupportApi.getMessages(session.id, { limit: SUPPORT_MESSAGE_WINDOW }, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setMessages(mergeSupportMessages([], res.data));
      if (canUpdateSupportReadState) {
        await adminSupportApi.markRead(session.id, { signal: abortController.signal }).catch(() => undefined);
      }
      if (!isCurrentRequest()) return;
      await loadSessions({ isActive: isCurrentRequest });
    } catch (err: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(err, t('pages.adminSupport.loadFailed'), language);
      setMessageError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (messageAbortRef.current === abortController) messageAbortRef.current = null;
      if (shouldUpdateLoading) {
        setMessageLoading(false);
      }
    }
  };

  useEffect(() => {

    loadSessions();

  }, [loadSessions]);

  const hasOpenedSocketRef = useRef(false);
  const shouldSyncOnSocketOpenRef = useRef(false);
  const pollSupportMessagesRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    hasOpenedSocketRef.current = false;
    shouldSyncOnSocketOpenRef.current = false;
  }, [adminSupportToken]);

  const socketRef = useReconnectingWebSocket({
    enabled: Boolean(adminSupportToken) && process.env.NODE_ENV !== 'test',
    pauseWhenHidden: true,
    connectionKey: adminSupportToken,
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
      if (shouldCatchUp) {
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
      message.warning(t('pages.support.connectFailed'));
      reportNonBlockingError('SupportManagement.websocketReconnectExhausted', { attempts });
    },
    onMessage: (event) => {
      const payload = parseSupportSocketPayload(event.data);
      if (payload.type === 'ERROR') {
        message.warning(payload.message || t('pages.support.messageRejected'));
        return;
      }
      if (payload.type === 'MESSAGE') {
        mergeSessionIntoCurrentQueue(payload.session, { countNewMatch: true });
        if (selectedSessionRef.current?.id === payload.message.sessionId) {
          setMessages((items) => {
            for (const item of items) {
              if (item.id === payload.message.id) return items;
            }
            if (payload.message.senderRole === 'USER') {
              playTone();
            }
            return mergeSupportMessages(items, [payload.message]);
          });
          if (canUpdateSupportReadState) {
            markSessionRead(payload.message.sessionId);
          }
        } else if (payload.message.senderRole === 'USER') {
          playTone();
        }
      }
      if (payload.type === 'SESSION_CLOSED' || payload.type === 'SESSION_UPDATED') {
        mergeSessionIntoCurrentQueue(payload.session);
      }
    },
  });

  const pollSupportMessages = useCallback(async () => {
    if (!mountedRef.current) return;
    pollAbortRef.current?.abort();
    const abortController = new AbortController();
    pollAbortRef.current = abortController;
    try {
      await loadSessions({ isActive: () => mountedRef.current });
      if (!mountedRef.current || abortController.signal.aborted) return;
      const activeSession = selectedSessionRef.current;
      if (!activeSession) return;
      const afterId = newestSupportMessageId(messagesRef.current);
      const res = await adminSupportApi.getMessages(activeSession.id, { afterId, limit: SUPPORT_MESSAGE_WINDOW }, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || selectedSessionRef.current?.id !== activeSession.id) return;
      setMessages((items) => mergeSupportMessages(items, res.data));
      if (canUpdateSupportReadState) {
        await adminSupportApi.markRead(activeSession.id, { signal: abortController.signal }).catch(() => undefined);
      }
    } catch (error) {
      if (mountedRef.current && !abortController.signal.aborted) {
        reportNonBlockingError('SupportManagement.pollMessages', error);
      }
    } finally {
      if (pollAbortRef.current === abortController) pollAbortRef.current = null;
    }
  }, [canUpdateSupportReadState, loadSessions]);

  pollSupportMessagesRef.current = pollSupportMessages;

  useVisiblePolling({
    enabled: process.env.NODE_ENV !== 'test',
    intervalMs: SUPPORT_POLL_INTERVAL_MS,
    run: pollSupportMessages,
    runImmediately: false,
  });

  useEffect(() => {
    customer360SeqRef.current += 1;
    customer360AbortRef.current?.abort();
    customer360AbortRef.current = null;
    if (!isRegisteredCustomer) {
      setCustomer360Orders([]);
      setCustomer360OrdersError(null);
      setCustomer360Loyalty(null);
      setCustomer360LoyaltyError(null);
      setCustomer360Loading(false);
      return;
    }
    if (!customer360Open || (!canViewOrders && !canViewLoyalty)) {
      setCustomer360Loading(false);
      return;
    }

    const requestSeq = customer360SeqRef.current;
    const abortController = new AbortController();
    customer360AbortRef.current = abortController;
    const isCurrent = () => mountedRef.current
      && customer360SeqRef.current === requestSeq
      && !abortController.signal.aborted;

    const shouldFetchOrders = canViewOrders && customerUserId > 0 && typeof adminApi.getOrdersPage === 'function';
    const shouldFetchLoyalty = canViewLoyalty && typeof adminApi.getUserLoyalty === 'function';

    if (!shouldFetchOrders && !shouldFetchLoyalty) {
      setCustomer360Orders([]);
      setCustomer360OrdersError(null);
      setCustomer360Loyalty(null);
      setCustomer360LoyaltyError(null);
      setCustomer360Loading(false);
      return;
    }

    setCustomer360Loading(true);
    setCustomer360OrdersError(null);
    setCustomer360LoyaltyError(null);
    const ordersPromise = shouldFetchOrders
      ? adminApi.getOrdersPage({ userId: customerUserId, size: 5 }, { signal: abortController.signal })
      : Promise.resolve(null);
    const loyaltyPromise = shouldFetchLoyalty
      ? adminApi.getUserLoyalty(customerUserId, { page: 0, size: 5 }, { signal: abortController.signal })
      : Promise.resolve(null);

    void Promise.allSettled([ordersPromise, loyaltyPromise])
      .then(([ordersResult, loyaltyResult]) => {
        if (!isCurrent()) return;
        if (ordersResult.status === 'fulfilled') {
          const items = ordersResult.value?.data?.items;
          const ownOrders = Array.isArray(items)
            ? items.filter((order) => Number(order?.userId) === customerUserId).slice(0, 5)
            : [];
          setCustomer360Orders(ownOrders);
          setCustomer360OrdersError(null);
        } else {
          setCustomer360Orders([]);
          setCustomer360OrdersError(getApiErrorMessage(ordersResult.reason, t('pages.supportAdmin.c360OrdersLoadFailed'), language));
          reportNonBlockingError('SupportManagement.loadCustomer360Orders', ordersResult.reason);
        }
        if (loyaltyResult.status === 'fulfilled') {
          setCustomer360Loyalty(loyaltyResult.value?.data || null);
          setCustomer360LoyaltyError(null);
        } else {
          setCustomer360Loyalty(null);
          setCustomer360LoyaltyError(getApiErrorMessage(loyaltyResult.reason, t('pages.supportAdmin.c360LoyaltyLoadFailed'), language));
          reportNonBlockingError('SupportManagement.loadCustomer360Loyalty', loyaltyResult.reason);
        }
      })
      .finally(() => {
        if (customer360AbortRef.current === abortController) {
          customer360AbortRef.current = null;
        }
        if (isCurrent()) {
          setCustomer360Loading(false);
        }
      });

    return () => {
      abortController.abort();
    };
  }, [canViewLoyalty, canViewOrders, customer360Open, customer360ReloadToken, customerUserId, isRegisteredCustomer, language, t]);

  useEffect(() => {

    listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, selectedSession]);

  const send = async () => {
    if (!mountedRef.current || actionRef.current) return;
    const text = content.trim();
    if (sending) return;
    if (!canReplySupport) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (!text || !selectedSession) return;
    if (text.length > supportChatConfig.maxMessageChars) {
      message.warning(t('pages.support.messageTooLong', { count: supportChatConfig.maxMessageChars }));
      return;
    }
    if (selectedSession.status !== 'OPEN') {
      message.warning(t('pages.adminSupport.sessionClosed'));
      return;
    }
    const targetSession = selectedSession;
    const requestOptions = beginAction();
    if (!requestOptions) return;
    setSending(true);
    try {
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        try {
          socketRef.current.send(JSON.stringify({ type: 'SEND', sessionId: targetSession.id, content: text }));
          if (selectedSessionRef.current?.id === targetSession.id) setContent('');
          return;
        } catch (_wsError) {
          setConnected(false);
        }
      }
      const res = await adminSupportApi.sendMessage(targetSession.id, text, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      mergeSessionIntoCurrentQueue(res.data.session);
      if (selectedSessionRef.current?.id === targetSession.id) {
        setMessages((items) => mergeSupportMessages(items, [res.data.message]));
        setContent('');
      }
    } catch (err: unknown) {
      if (mountedRef.current && !requestOptions.signal?.aborted) {
        message.error(getApiErrorMessage(err, t('pages.support.connectFailed'), language));
      }
    } finally {
      if (mountedRef.current) setSending(false);
      finishAction(requestOptions);
    }
  };

  const closeSession = async () => {
    if (!mountedRef.current || actionRef.current || !selectedSession || closing) return;
    if (!canCloseSupport) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    const targetSession = selectedSession;
    const requestOptions = beginAction();
    if (!requestOptions) return;
    setClosing(true);
    try {
      const res = await adminSupportApi.closeSession(targetSession.id, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      mergeSessionIntoCurrentQueue(res.data);
      message.success(t('pages.adminSupport.sessionClosed'));

    } catch (err: unknown) {
      if (mountedRef.current && !requestOptions.signal?.aborted) {
        message.error(getApiErrorMessage(err, t('messages.operationFailed'), language));
      }
    } finally {
      if (mountedRef.current) setClosing(false);
      finishAction(requestOptions);
    }
  };

  const reissueBirthdayCoupons = async () => {
    if (!mountedRef.current || actionRef.current || reissueLoading || !selectedSession) return;
    if (!canReissueBirthdayCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    const targetSession = selectedSession;
    const requestOptions = beginAction();
    if (!requestOptions) return;
    setReissueLoading(true);
    try {
      const res = await adminSupportApi.reissueBirthdayCoupons(targetSession.id, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      if (res.data.granted > 0) {
        message.success(t('pages.adminSupport.reissueBirthdayCouponSuccess', { count: res.data.granted }));
      } else {
        message.warning(t('pages.adminSupport.noBirthdayCouponReissued'));
      }
    } catch (err: unknown) {
      if (mountedRef.current && !requestOptions.signal?.aborted) {
        message.error(getApiErrorMessage(err, t('pages.adminSupport.reissueBirthdayCouponFailed'), language));
      }
    } finally {
      if (mountedRef.current) setReissueLoading(false);
      finishAction(requestOptions);
    }
  };

  const openOrderDetail = async (orderId: number) => {
    if (!mountedRef.current) return;
    if (!canViewOrders) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    detailAbortRef.current?.abort();
    const abortController = new AbortController();
    detailAbortRef.current = abortController;
    const requestId = detailRequestSeqRef.current + 1;
    detailRequestSeqRef.current = requestId;
    const isCurrentRequest = () => mountedRef.current
      && detailRequestSeqRef.current === requestId
      && !abortController.signal.aborted;
    setDetailLoading(true);
    try {

      const [orderRes, itemsRes] = await Promise.all([
        adminApi.getOrder(orderId, { signal: abortController.signal }),
        adminApi.getOrderItems(orderId, { signal: abortController.signal }),
      ]);
      if (!isCurrentRequest()) return;
      setDetailOrder(orderRes.data);

      setDetailItems(itemsRes.data);

    } catch (err: unknown) {
      if (isCurrentRequest()) {
        message.error(getApiErrorMessage(err, t('pages.support.orderLoadFailed'), language));
      }
    } finally {
      if (detailAbortRef.current === abortController) detailAbortRef.current = null;
      if (isCurrentRequest()) setDetailLoading(false);

    }

  };

  const closeOrderDetail = useCallback(() => {
    detailRequestSeqRef.current += 1;
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    if (mountedRef.current) setDetailLoading(false);
    if (mountedRef.current) {
      setDetailOrder(null);
      setDetailItems([]);
    }
  }, []);

  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';

  const localSessionMetrics = useMemo(() => {
    const metrics = { open: 0, closed: 0, unreadSessions: 0, unreadMessages: 0, myOpen: 0, unassignedOpen: 0 };
    for (const item of sessions) {
      if (item.status === 'OPEN') {
        metrics.open += 1;
        if (currentAdminId && Number(item.assignedAdminId) === currentAdminId) metrics.myOpen += 1;
        if (!item.assignedAdminId) metrics.unassignedOpen += 1;
      } else if (item.status === 'CLOSED') {
        metrics.closed += 1;
      }
      const unread = Number(item.unreadByAdmin || 0);
      metrics.unreadMessages += unread;
      if (unread > 0) metrics.unreadSessions += 1;
    }
    return metrics;
  }, [currentAdminId, sessions]);
  const localOpenSessionCount = localSessionMetrics.open;
  const localClosedSessionCount = localSessionMetrics.closed;
  const localUnreadSessionCount = localSessionMetrics.unreadSessions;
  const localUnreadMessageCount = localSessionMetrics.unreadMessages;
  const localMySessionCount = localSessionMetrics.myOpen;
  const openSessionCount = summary?.openSessions ?? localOpenSessionCount;
  const closedSessionCount = summary?.closedSessions ?? localClosedSessionCount;
  const unreadSessionCount = summary?.unreadSessions ?? localUnreadSessionCount;
  const unreadMessageCount = summary?.unreadMessages ?? localUnreadMessageCount;
  const mySessionCount = summary?.myOpenSessions ?? localMySessionCount;
  const totalSessionCount = summary?.totalSessions ?? sessions.length;
  const unassignedOpenSessionCount = summary?.unassignedOpenSessions ?? localSessionMetrics.unassignedOpen;
  const staleOpenSessionCount = summary?.staleOpenSessions ?? 0;
  const staleMinutes = summary?.staleMinutes ?? 30;
  const responseScore = summary?.responseScore ?? null;
  const queueSessions = sessions;
  const activeQueueFilterLabel = filter === 'NEEDS_REPLY'
    ? t('pages.adminSupport.needsReply')
    : filter
      ? formatStatusLabel(filter)
      : t('common.all');
  const activeQueueSearchLabel = queueSearch.trim() || t('pages.adminSupport.queueSearchPlaceholder');
  const queueSearchInputLabel = `${t('pages.adminSupport.queueTitle')} ${t('common.search')}: ${activeQueueSearchLabel}`;
  const queueFilterSelectLabel = `${t('pages.adminSupport.queueTitle')}: ${activeQueueFilterLabel}`;
  const queuePaginationItemRender = useMemo(() => buildPaginationItemRender(
    `${t('common.previousPage')}: ${t('pages.adminSupport.title')}`,
    `${t('common.nextPage')}: ${t('pages.adminSupport.title')}`,
    `${t('common.previousPages')}: ${t('pages.adminSupport.title')}`,
    `${t('common.nextPages')}: ${t('pages.adminSupport.title')}`,
  ), [t]);
  const selectedSessionLabel = selectedSession
    ? `${selectedSession.username || `${t('pages.adminSupport.user')} #${selectedSession.userId}`} #${selectedSession.id}`
    : t('pages.adminSupport.selectSession');
  const assignSessionLabel = `${t('pages.adminSupport.assignToMe')}: ${selectedSessionLabel}`;
  const reopenSessionLabel = `${t('pages.adminSupport.reopenSession')}: ${selectedSessionLabel}`;
  const reissueBirthdayCouponLabel = `${t('pages.adminSupport.reissueBirthdayCoupon')}: ${selectedSessionLabel}`;
  const closeSessionLabel = `${t('pages.adminSupport.closeSession')}: ${selectedSessionLabel}`;
  const composerInputLabel = `${t('pages.adminSupport.messagePlaceholder')}: ${selectedSessionLabel}`;
  const sendReplyLabel = `${t('common.send')}: ${selectedSessionLabel}`;
  const latestOrderLabel = latestOrderContext
    ? latestOrderContext.orderNo || `${t('pages.support.order')} #${latestOrderContext.id}`
    : '';

  const upsertSession = (session: SupportSession) => {
    mergeSessionIntoCurrentQueue(session);
  };

  const resetCurrentQueue = () => {
    sessionsRef.current = [];
    queueTotalRef.current = 0;
    setSessions([]);
    setQueueTotal(0);
    setQueueError(null);
    setQueueLoading(true);
  };

  const assignToMe = async () => {
    if (!mountedRef.current || actionRef.current || assigning || !selectedSession) return;
    if (!canAssignSupport) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    const targetSession = selectedSession;
    const requestOptions = beginAction();
    if (!requestOptions) return;
    setAssigning(true);
    try {
      const res = await adminSupportApi.assignSession(targetSession.id, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      upsertSession(res.data);
      message.success(t('pages.adminSupport.assignedToMe'));
    } catch (err: unknown) {
      if (mountedRef.current && !requestOptions.signal?.aborted) {
        message.error(getApiErrorMessage(err, t('messages.operationFailed'), language));
      }
    } finally {
      if (mountedRef.current) setAssigning(false);
      finishAction(requestOptions);
    }
  };

  const reopenSession = async () => {
    if (!mountedRef.current || actionRef.current || reopening || !selectedSession) return;
    if (!canReopenSupport) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    const targetSession = selectedSession;
    const requestOptions = beginAction();
    if (!requestOptions) return;
    setReopening(true);
    try {
      const res = await adminSupportApi.reopenSession(targetSession.id, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      upsertSession(res.data);
      setFilter('OPEN');
      setQueuePage(1);
      message.success(t('pages.adminSupport.sessionReopened'));
    } catch (err: unknown) {
      if (mountedRef.current && !requestOptions.signal?.aborted) {
        message.error(getApiErrorMessage(err, t('messages.operationFailed'), language));
      }
    } finally {
      if (mountedRef.current) setReopening(false);
      finishAction(requestOptions);
    }
  };

  const applyQuickReply = (text: string) => {
    if (!canReplySupport) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    setContent((current) => current.trim() ? `${current.trim()}\n${text}` : text);
  };

  const insertCustomer360OrderSnippet = (order: Order) => {
    if (!isRegisteredCustomer || Number(order.userId) !== customerUserId) {
      return;
    }
    const orderCode = order.orderNo || `#${order.id}`;
    const statusText = formatOrderStatus(order.status);
    applyQuickReply(`${t('pages.support.order')} ${orderCode} (${statusText})`);
  };

  const detailTracking = useMemo(() => resolveOrderTrackingInfo(detailOrder), [detailOrder]);

  const handleCopyOrderTracking = async () => {
    const textToCopy = detailTracking.trackingNumber || detailTracking.carrier;
    if (!textToCopy) return;
    const copied = await copyTextWithFallback(textToCopy);
    if (!mountedRef.current) return;
    if (copied) {
      message.success(t('pages.supportAdmin.trackingCopied'));
    } else {
      message.error(t('messages.operationFailed'));
    }
  };

  const handleInsertOrderTrackingSnippet = () => {
    if (!detailOrder || (!detailTracking.trackingNumber && !detailTracking.carrier)) return;
    if (!canReplySupport) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    const orderNo = detailOrder.orderNo || `#${detailOrder.id}`;
    const snippet = t('pages.supportAdmin.trackingSnippetTemplate', {
      orderNo,
      carrier: detailTracking.carrier || '-',
      trackingNumber: detailTracking.trackingNumber || '-',
    });
    applyQuickReply(snippet);
    closeOrderDetail();
    message.success(t('pages.supportAdmin.trackingSnippetInserted'));
  };

  const changeQueueFilter = (nextFilter?: string) => {
    queueFilterRef.current = nextFilter;
    resetCurrentQueue();
    setFilter(nextFilter);
    setQueuePage(1);
  };

  const changeQueuePage = (page: number, pageSize: number) => {
    setQueuePage(page);
    setQueuePageSize(pageSize);
  };

  const submitQueueSearch = (value: string) => {
    const nextSearch = value.trim();
    queueSearchRef.current = nextSearch;
    resetCurrentQueue();
    setQueueSearchInput(nextSearch);
    setQueueSearch(nextSearch);
    setQueuePage(1);
  };

  const generalCannedReplies = useMemo(() => {
    if (language === 'zh') {
      return [
        { key: 'investigating', label: '正在核实', text: '您好，我已收到您的问题，正在为您核实详情，请稍候。' },
        { key: 'ask-order', label: '请提供订单号', text: '请提供您的订单号，方便我尽快为您查询最新进度。' },
        { key: 'shipping-update', label: '核对物流进度', text: '我正在为您向承运商核实最新物流动态，确认后第一时间同步给您。' },
        { key: 'resolution-check', label: '确认是否已解决', text: '请问这个问题目前是否已经解决？如需进一步协助，请随时回复。' },
      ];
    }
    if (language === 'es') {
      return [
        { key: 'investigating', label: 'Revisando caso', text: 'Hola, ya recibí tu consulta y estoy revisando los detalles para ayudarte enseguida.' },
        { key: 'ask-order', label: 'Pedir número de pedido', text: 'Por favor compárteme tu número de pedido para revisar el estado más reciente.' },
        { key: 'shipping-update', label: 'Validar envío', text: 'Estoy validando el avance del envío con la paquetería y te comparto la actualización en breve.' },
        { key: 'resolution-check', label: 'Confirmar solución', text: '¿Quedó resuelta tu consulta o necesitas ayuda adicional con algo más?' },
      ];
    }
    return [
      { key: 'investigating', label: 'Checking now', text: 'Hi, thanks for reaching out. I am looking into this for you right now and will follow up shortly.' },
      { key: 'ask-order', label: 'Request order #', text: 'Could you share your order number so I can check the latest status for you?' },
      { key: 'shipping-update', label: 'Carrier check', text: 'I am checking the latest tracking update with the carrier and will share the status shortly.' },
      { key: 'resolution-check', label: 'Confirm resolved', text: 'Please let me know if this resolves your question or if I can help with something else.' },
    ];
  }, [language]);

  return (
    <div className={`support-management support-management--${language}`}>
      <div className="support-management__header">
        <ShopSpace>
          <ShopIcon path={SI.support} className="support-management-page__titleIcon" />
          <Title level={4} className="support-management-page__titleText">{t('pages.adminSupport.title')}</Title>
          <ShopBadge status={connected ? 'success' : 'default'} text={connected ? t('pages.support.online') : t('pages.support.offline')} />
        </ShopSpace>
        <ShopSpace className="support-management__headerControls" wrap>
          <ShopSearchField
            allowClear
            value={queueSearchInput}
            placeholder={t('pages.adminSupport.queueSearchPlaceholder')}
            onSearch={submitQueueSearch}
            onChange={(value) => {
              setQueueSearchInput(value);
              if (!value) submitQueueSearch('');
            }}
            className="support-management__queueSearch"
            ariaLabel={queueSearchInputLabel}
            title={queueSearchInputLabel}
            submitLabel={queueSearchInputLabel}
          />
          <ShopSelect
            value={filter || 'ALL'}
            onChange={(value) => changeQueueFilter(value === 'ALL' ? undefined : value)} popupClassName="shop-mobile-popup-layer"
            ariaLabel={queueFilterSelectLabel}
            title={queueFilterSelectLabel}
            options={[
              { value: 'OPEN', label: t('status.OPEN') },
              { value: 'CLOSED', label: t('status.CLOSED') },
              { value: 'NEEDS_REPLY', label: t('pages.adminSupport.needsReply') },
              { value: 'ALL', label: t('common.all') },
            ]}
          />
        </ShopSpace>
      </div>

      {permissionsError ? (
        <ShopAlert
          className="support-management__queueAlert"
          type="warning"
          showIcon
          message={t('common.permissionsLoadWarning')}
          description={permissionsError}
          action={(
            <ShopButton size="small" onClick={() => { void reloadPermissions(); }}>
              {t('common.retryPermissions')}
            </ShopButton>
          )}
        />
      ) : null}

      <div className="support-management__insightBar" aria-label={t('pages.adminSupport.queueTitle')}>

        <div className="support-management__insightIntro">

          <ThunderboltOutlined />

          <div>

            <Text strong>{t('pages.adminSupport.queueTitle')}</Text>

            <Text type="secondary">{t('pages.adminSupport.queueSubtitle')}</Text>

          </div>

        </div>

        <div className="support-management__insightStats">

          <ShopTag color={unreadMessageCount > 0 ? 'red' : 'default'}>{t('pages.adminSupport.unreadMessages', { count: unreadMessageCount })}</ShopTag>
          <ShopTag color={openSessionCount > 0 ? 'green' : 'default'}>{t('pages.adminSupport.openSessions', { count: openSessionCount })}</ShopTag>
          <ShopTag color={mySessionCount > 0 ? 'blue' : 'default'}>{t('pages.adminSupport.mySessions', { count: mySessionCount })}</ShopTag>
          <ShopTag color={unassignedOpenSessionCount > 0 ? 'orange' : 'default'}>{t('pages.adminSupport.unassignedSessions', { count: unassignedOpenSessionCount })}</ShopTag>
          <ShopTag color={staleOpenSessionCount > 0 ? 'red' : 'default'}>{t('pages.adminSupport.staleSessions', { count: staleOpenSessionCount, minutes: staleMinutes })}</ShopTag>
          {responseScore !== null ? <ShopTag color={responseScore < 70 ? 'volcano' : 'green'}>{t('pages.adminSupport.responseScore', { score: responseScore })}</ShopTag> : null}
          <ShopTag color="default">{t('pages.adminSupport.closedSessions', { count: closedSessionCount })}</ShopTag>
        </div>

        <div className="support-management__insightActions">
          <ShopButton
            size="small"
            type={filter === 'NEEDS_REPLY' ? 'primary' : 'default'}
            icon={<ShopIcon path={SI.alert}  />}
            aria-pressed={filter === 'NEEDS_REPLY'}
            aria-label={`${t('pages.adminSupport.showNeedsReply')}: ${unreadSessionCount}`}
            title={`${t('pages.adminSupport.showNeedsReply')}: ${unreadSessionCount}`}
            onClick={() => changeQueueFilter('NEEDS_REPLY')}
            disabled={unreadSessionCount === 0}
          >
            {t('pages.adminSupport.showNeedsReply')}
          </ShopButton>
          <ShopButton
            size="small"
            type={filter === 'OPEN' ? 'primary' : 'default'}
            icon={<CheckCircleOutlined />}
            aria-pressed={filter === 'OPEN'}
            aria-label={`${t('pages.adminSupport.showOpen')}: ${openSessionCount}`}
            title={`${t('pages.adminSupport.showOpen')}: ${openSessionCount}`}
            onClick={() => changeQueueFilter('OPEN')}
          >
            {t('pages.adminSupport.showOpen')}
          </ShopButton>
          <ShopButton
            size="small"
            type={filter === 'CLOSED' ? 'primary' : 'default'}
            aria-pressed={filter === 'CLOSED'}
            aria-label={`${t('status.CLOSED')}: ${closedSessionCount}`}
            title={`${t('status.CLOSED')}: ${closedSessionCount}`}
            onClick={() => changeQueueFilter('CLOSED')}
            disabled={closedSessionCount === 0}
          >
            {t('status.CLOSED')}
          </ShopButton>
          <ShopButton
            size="small"
            type={!filter ? 'primary' : 'default'}
            aria-pressed={!filter}
            aria-label={`${t('common.all')}: ${totalSessionCount}`}
            title={`${t('common.all')}: ${totalSessionCount}`}
            onClick={() => changeQueueFilter(undefined)}
          >
            {t('common.all')}
          </ShopButton>
        </div>
      </div>

      <div className={`support-management__layout ${isRegisteredCustomer && customer360Open ? 'support-management__layout--with360' : ''}`}>
        <div className="support-management__queuePane">
          {queueError ? (
            <ShopAlert
              className="support-management__queueAlert"
              type="warning"
              showIcon
              message={queueError}
              data-admin-support-queue-recovery="true"
              action={(
                <ShopSpace wrap>
                  <ShopButton size="small" type="primary" onClick={() => loadSessions()}>
                    {t('common.retry')}
                  </ShopButton>
                  <ShopButton size="small" onClick={() => navigate('/admin/orders')}>
                    {t('pages.adminDashboard.orders')}
                  </ShopButton>
                  <ShopButton size="small" onClick={() => navigate('/admin')}>
                    {t('pages.adminDashboard.title')}
                  </ShopButton>
                  <ShopButton size="small" onClick={() => navigate('/admin/system')}>
                    {t('pages.adminDashboard.paymentReturnOps.providerReadinessAction')}
                  </ShopButton>
                </ShopSpace>
              )}
            />
          ) : null}
          {queueLoading && queueSessions.length === 0 ? (
            <div
              className="support-management__queueLoading"
              role="status"
              aria-live="polite"
              aria-busy="true"
              aria-label={t('common.loading')}
            >
              <ShopSpin size="small" />
              <Text>{t('common.loading')}</Text>
            </div>
          ) : queueSessions.length === 0 ? (
            <ShopEmpty className="support-management-page__empty support-management-page__empty--sessions" description={t('pages.adminSupport.noSessions')}>
              <ShopSpace wrap>
                {filter !== 'OPEN' ? (
                  <ShopButton
                    size="small"
                    aria-label={`${t('status.OPEN')}: ${openSessionCount}`}
                    title={`${t('status.OPEN')}: ${openSessionCount}`}
                    onClick={() => changeQueueFilter('OPEN')}
                  >
                    {t('status.OPEN')}
                  </ShopButton>
                ) : null}
                {filter !== 'CLOSED' ? (
                  <ShopButton
                    size="small"
                    aria-label={`${t('status.CLOSED')}: ${closedSessionCount}`}
                    title={`${t('status.CLOSED')}: ${closedSessionCount}`}
                    onClick={() => changeQueueFilter('CLOSED')}
                    disabled={closedSessionCount === 0}
                  >
                    {t('status.CLOSED')}
                  </ShopButton>
                ) : null}
                {filter ? (
                  <ShopButton
                    size="small"
                    aria-label={`${t('common.all')}: ${totalSessionCount}`}
                    title={`${t('common.all')}: ${totalSessionCount}`}
                    onClick={() => changeQueueFilter(undefined)}
                  >
                    {t('common.all')}
                  </ShopButton>
                ) : null}
              </ShopSpace>
            </ShopEmpty>
          ) : (
            <ShopList
              loading={queueLoading}
              dataSource={queueSessions}
              pagination={{
                current: queuePage,
                pageSize: queuePageSize,
                total: queueTotal,
                showSizeChanger: true,
                pageSizeOptions: ['10', '20', '30', '50'],
                size: 'small',
                showTotal: (total) => t('pages.adminSupport.queueTotal', { count: total }),
                itemRender: queuePaginationItemRender,
                onChange: changeQueuePage,
                onShowSizeChange: changeQueuePage,
              }}
              renderItem={(item) => {
                const sessionLabel = item.username || `${t('pages.adminSupport.user')} #${item.userId}`;
                const selected = selectedSession?.id === item.id;
                return (
                  <ShopList.Item
                    onClick={() => loadMessages(item)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        loadMessages(item);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={`${sessionLabel}: ${formatStatusLabel(item.status)}`}
                    className={`support-management__queueItem ${selected ? 'is-active' : ''} ${Number(item.unreadByAdmin || 0) > 0 ? 'support-management__queueItem--high' : ''}`}
                  >
                    <ShopList.Item.Meta
                      title={
                        <ShopSpace>
                          <Text strong>{sessionLabel}</Text>
                          <ShopTag color={item.status === 'OPEN' ? 'green' : 'default'}>{formatStatusLabel(item.status)}</ShopTag>
                          {item.orderNo ? <ShopTag color="blue">{item.orderNo}</ShopTag> : null}
                          {!!item.unreadByAdmin && <ShopBadge count={item.unreadByAdmin} size="small" />}
                        </ShopSpace>
                      }
                      description={
                        <div>
                        <Text type="secondary" ellipsis>{displayLastMessage(item.lastMessage)}</Text>

                        <div className="support-management__queueMeta">
                          <span>{item.assignedAdminName ? `${t('pages.adminSupport.assignedTo')}: ${item.assignedAdminName}` : t('pages.adminSupport.unassigned')}</span>
                          {formatSafeDateTime(item.updatedAt, dateLocale, '') ? <span>{formatSafeDateTime(item.updatedAt, dateLocale)}</span> : null}
                        </div>
                        <div className={`support-management__queueReason ${Number(item.unreadByAdmin || 0) > 0 ? 'is-pending' : 'is-complete'}`}>
                          {Number(item.unreadByAdmin || 0) > 0 ? t('pages.adminSupport.replyCustomerWaiting') : t('pages.adminSupport.replyNoUnread')}
                        </div>
                        </div>
                      }
                    />
                  </ShopList.Item>
                );
              }}
            />
          )}

        </div>

        <div ref={conversationPaneRef} className="support-management__conversationPane" tabIndex={-1}>
          {!selectedSession ? (

            <ShopEmpty className="support-management-page__empty support-management-page__empty--select" description={t('pages.adminSupport.selectSession')} />

          ) : (

            <>

              <div className="support-management__conversationHeader">
                <ShopSpace wrap className="support-management__conversationIdentity">
                  <Text strong className="support-management__conversationUser">{selectedSession.username || `${t('pages.adminSupport.user')} #${selectedSession.userId}`}</Text>
                  <ShopTag color={selectedSession.status === 'OPEN' ? 'green' : 'default'}>{formatStatusLabel(selectedSession.status)}</ShopTag>
                  {selectedSession.orderNo ? <ShopTag color="blue">{selectedSession.orderNo}</ShopTag> : null}
                  <ShopTag color={selectedSession.assignedAdminId ? 'blue' : 'default'}>
                    {selectedSession.assignedAdminName || t('pages.adminSupport.unassigned')}
                  </ShopTag>
                </ShopSpace>
                <ShopSpace wrap className="support-management__conversationActions">
                  {isRegisteredCustomer ? (
                    <ShopButton
                      size="small"
                      type={customer360Open ? 'primary' : 'default'}
                      icon={<ShopIcon path={SI.user}  />}
                      aria-expanded={customer360Open}
                      aria-controls="support-management-customer-360"
                      aria-label={t('pages.supportAdmin.customer360Toggle')}
                      title={t('pages.supportAdmin.customer360Toggle')}
                      onClick={() => setCustomer360Open((open) => !open)}
                    >
                      {t('pages.supportAdmin.customer360Title')}
                    </ShopButton>
                  ) : null}
	                  {selectedSession.status === 'OPEN' && canAssignSupport ? (
		                    <ShopPopconfirm rootClassName="shop-mobile-popup-layer support-management__popconfirm"
		                      title={assignSessionLabel}
		                      description={selectedSessionLabel}
	                      okText={t('common.confirm')}
	                      cancelText={t('common.cancel')}
	                      okButtonProps={{ 'aria-label': assignSessionLabel, title: assignSessionLabel }}
	                      cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${assignSessionLabel}`, title: `${t('common.cancel')}: ${assignSessionLabel}` }}
	                      onConfirm={assignToMe}
	                    >
                      <ShopButton loading={assigning} disabled={actionPending} aria-label={assignSessionLabel} title={assignSessionLabel}>
	                        {t('pages.adminSupport.assignToMe')}
	                      </ShopButton>
	                    </ShopPopconfirm>
	                  ) : selectedSession.status !== 'OPEN' && canReopenSupport ? (
		                    <ShopPopconfirm rootClassName="shop-mobile-popup-layer support-management__popconfirm"
		                      title={reopenSessionLabel}
		                      description={selectedSessionLabel}
	                      okText={t('common.confirm')}
	                      cancelText={t('common.cancel')}
	                      okButtonProps={{ 'aria-label': reopenSessionLabel, title: reopenSessionLabel }}
	                      cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${reopenSessionLabel}`, title: `${t('common.cancel')}: ${reopenSessionLabel}` }}
	                      onConfirm={reopenSession}
	                    >
                      <ShopButton loading={reopening} disabled={actionPending} aria-label={reopenSessionLabel} title={reopenSessionLabel}>
	                        {t('pages.adminSupport.reopenSession')}
	                      </ShopButton>
	                    </ShopPopconfirm>
	                  ) : null}
	                  {canReissueBirthdayCoupons ? (
		                    <ShopPopconfirm rootClassName="shop-mobile-popup-layer support-management__popconfirm"
		                      title={reissueBirthdayCouponLabel}
		                      description={selectedSessionLabel}
	                      okText={t('common.confirm')}
	                      cancelText={t('common.cancel')}
	                      okButtonProps={{ danger: true, 'aria-label': reissueBirthdayCouponLabel, title: reissueBirthdayCouponLabel }}
	                      cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${reissueBirthdayCouponLabel}`, title: `${t('common.cancel')}: ${reissueBirthdayCouponLabel}` }}
	                      onConfirm={reissueBirthdayCoupons}
	                    >
                      <ShopButton icon={<GiftOutlined />} loading={reissueLoading} disabled={actionPending} aria-label={reissueBirthdayCouponLabel} title={reissueBirthdayCouponLabel}>
	                        {t('pages.adminSupport.reissueBirthdayCoupon')}
	                      </ShopButton>
	                    </ShopPopconfirm>
	                  ) : null}
	                  {canCloseSupport ? (
		                    <ShopPopconfirm rootClassName="shop-mobile-popup-layer support-management__popconfirm"
		                      title={closeSessionLabel}
		                      description={selectedSessionLabel}
	                      okText={t('common.confirm')}
	                      cancelText={t('common.cancel')}
	                      disabled={selectedSession.status !== 'OPEN'}
	                      okButtonProps={{ danger: true, 'aria-label': closeSessionLabel, title: closeSessionLabel }}
	                      cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${closeSessionLabel}`, title: `${t('common.cancel')}: ${closeSessionLabel}` }}
	                      onConfirm={closeSession}
	                    >
                      <ShopButton loading={closing} disabled={selectedSession.status !== 'OPEN' || actionPending} aria-label={closeSessionLabel} title={closeSessionLabel}>{t('pages.adminSupport.closeSession')}</ShopButton>
	                    </ShopPopconfirm>
	                  ) : null}
                </ShopSpace>
              </div>
              <div ref={listRef} className="support-management__messagesPane">
                {messageLoading ? (
                  <div
                    className="support-management__messagesLoading"
                    role="status"
                    aria-live="polite"
                    aria-busy="true"
                    aria-label={t('common.loading')}
                  >
                    <ShopSpin size="small" />
                    <Text>{t('common.loading')}</Text>
                  </div>
                ) : messageError ? (
                  <ShopAlert
                    className="support-management__messagesError"
                    type="warning"
                    showIcon
                    message={messageError}
                    data-admin-support-messages-recovery="true"
                    action={(
                      <ShopSpace wrap>
                        <ShopButton size="small" type="primary" onClick={() => loadMessages(selectedSession)}>
                          {t('common.retry')}
                        </ShopButton>
                        <ShopButton size="small" onClick={() => loadSessions()}>
                          {t('common.refresh')}
                        </ShopButton>
                        <ShopButton size="small" onClick={() => navigate('/admin/orders')}>
                          {t('pages.adminDashboard.orders')}
                        </ShopButton>
                        <ShopButton size="small" onClick={() => navigate('/admin')}>
                          {t('pages.adminDashboard.title')}
                        </ShopButton>
                      </ShopSpace>
                    )}
                  />
                ) : messages.length === 0 ? (
                  <ShopEmpty description={t('pages.support.noMessages')} />
                ) : (

                  <ShopList

                    dataSource={messages}

                    renderItem={(item) => {

                      const mine = item.senderRole === 'ADMIN';

                      const order = decodeOrderMessage(item.content);

                      return (

                        <ShopList.Item className={`support-management__messageRow ${mine ? 'is-mine' : ''}`}>
                          <div className="support-management__messageWrap">
                            <div className="support-management__messageMeta">
                              {mine ? t('pages.support.agent') : (item.senderName || t('pages.adminSupport.user'))}

                              {formatSafeTime(item.createdAt, dateLocale, { hour: '2-digit', minute: '2-digit' }, '') ? ` · ${formatSafeTime(item.createdAt, dateLocale, { hour: '2-digit', minute: '2-digit' })}` : ''}
                            </div>

                            {order ? (

                              <ShopCard size="small" className={`support-management__orderCard ${mine ? 'is-mine' : ''}`}>
                                <ShopSpace align="start">

                                  <ShopIcon path={SI.shopping} className="support-management__orderIcon" />
                                  <div>

                                    <div className="support-management__orderTitle">{order.orderNo || `${t('pages.support.order')} #${order.id}`}</div>
                                    <div className="support-management__orderPrice commerce-money">{formatMoney(order.totalAmount)}</div>
                                    <div className="support-management__orderTags">
                                      <ShopTag color="blue">{formatOrderStatus(order.status)}</ShopTag>
                                      {order.paymentMethod ? <ShopTag>{paymentMethodLabel(order.paymentMethod, t)}</ShopTag> : null}

                                    </div>
                                    {canViewOrders ? (
                                      <ShopButton
                                        type="link"
                                        size="small"
                                        className="support-management__orderLink"
                                        aria-label={`${t('pages.support.viewOrder')}: ${order.orderNo || `${t('pages.support.order')} #${order.id}`}`}
                                        title={`${t('pages.support.viewOrder')}: ${order.orderNo || `${t('pages.support.order')} #${order.id}`}`}
                                        onClick={() => openOrderDetail(order.id)}
                                      >
                                        {t('pages.support.viewOrder')}
                                      </ShopButton>
                                    ) : null}
                                  </div>

                                </ShopSpace>

                              </ShopCard>

                            ) : (

                              <div className={`support-management__bubble ${mine ? 'is-mine' : 'is-user'}`}>
                                {item.content}

                              </div>

                            )}

                          </div>

                        </ShopList.Item>

                      );

                    }}

                  />

                )}

              </div>

              {latestOrderContext && canReplySupport ? (
                <div className="support-management__orderWorkflow">
                  <div className="support-management__orderWorkflowHeader">
                    <span>{t('pages.adminSupport.orderWorkflowTitle')}</span>
                    <strong>
                      {latestOrderContext.orderNo || `${t('pages.support.order')} #${latestOrderContext.id}`} · {formatOrderStatus(latestOrderContext.status)}
                    </strong>
                  </div>
                  <div className="support-management__orderWorkflowActions">
                    {workflowActions.map((action) => (
                      <button
                        key={action.key}
                        type="button"
                        className="support-management__orderWorkflowCard"
                        disabled={!canReplySupport || selectedSession.status !== 'OPEN' || conversationUnavailable || actionPending}
                        aria-label={`${action.label}: ${latestOrderLabel}`}
                        title={`${action.label}: ${latestOrderLabel}`}
                        onClick={() => applyQuickReply(action.adminReply)}
                      >
                        <strong>{action.label}</strong>
                        <span>{action.helper}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="support-management__composer">
                <div className="support-management__replyReadiness support-management__replyReadiness--compact">
                  <div className="support-management__replyReadinessSummary">
                    <strong>{replyReadinessText}</strong>
                  </div>
                  <div className="support-management__replyReadinessChips">
                    {!canReplySupport ? (
                      <span className="support-management__replyReadinessChip is-pending">
                        {t('adminLayout.noPermission')}
                      </span>
                    ) : null}
                    <span className={`support-management__replyReadinessChip ${selectedSession.status === 'OPEN' ? 'is-ready' : 'is-pending'}`}>
                      {formatStatusLabel(selectedSession.status)}
                    </span>
                    <span className={`support-management__replyReadinessChip ${latestOrderContext ? 'is-ready' : 'is-pending'}`}>
                      {latestOrderContext ? t('pages.support.orderContextReady') : t('pages.support.orderContextMissing')}
                    </span>
                    <span className={`support-management__replyReadinessChip ${replyText && !replyTooLong && !conversationUnavailable ? 'is-ready' : 'is-pending'}`}>
                      {replyText ? t('pages.adminSupport.draftReady') : t('pages.adminSupport.draftMissing')}
                    </span>
                  </div>
                </div>
                {canReplySupport && selectedSession.status === 'OPEN' ? (
                  <div className="support-management__quickReplies" role="group" aria-label={t('pages.adminSupport.replyReadiness')}>
                    <div className="support-management__quickReplyList">
                      {generalCannedReplies.map((preset) => (
                        <button
                          key={preset.key}
                          type="button"
                          className="support-management__quickReplyChip"
                          disabled={sending || conversationUnavailable || actionPending}
                          aria-label={`${preset.label}: ${selectedSessionLabel}`}
                          title={preset.text}
                          onClick={() => applyQuickReply(preset.text)}
                        >
                          <span>{preset.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <ShopTextArea
                  value={content}
                  disabled={!canReplySupport || selectedSession.status !== 'OPEN' || sending || conversationUnavailable || actionPending}
                  maxLength={supportChatConfig.maxMessageChars}
                  showCount
                  onChange={(event) => setContent(event.target.value)}
                  onPressEnter={(event) => {
                    if (!event.shiftKey) {
                      event.preventDefault();
                      send();
                    }
                  }}
                  placeholder={t('pages.adminSupport.messagePlaceholder')}
                  autoSize={{ minRows: 2, maxRows: 4 }}
                  aria-label={composerInputLabel}
                  title={composerInputLabel}
                />
                <div className="support-management__composerActions">
                  <span className={`support-management__sendReadiness ${replyReady ? 'is-ready' : 'is-pending'}`}>
                    {replyReady ? t('pages.adminSupport.replyReady') : replyReadinessText}
                  </span>
                  <ShopButton type="primary" icon={<ShopIcon path={SI.send}  />} aria-label={sendReplyLabel} title={sendReplyLabel} onClick={send} loading={sending} disabled={!replyReady}>{t('common.send')}</ShopButton>
                </div>
              </div>
            </>

          )}

        </div>

        {isRegisteredCustomer && customer360Open ? (
          <aside
            id="support-management-customer-360"
            className="support-management__customer360"
            aria-label={t('pages.supportAdmin.customer360Title')}
            data-testid="support-customer-360-panel"
          >
            <div className="support-management__customer360Header">
              <ShopSpace size={6}>
                <ShopIcon path={SI.user}  />
                <Title level={5} className="support-management__customer360Title">
                  {t('pages.supportAdmin.customer360Title')}
                </Title>
              </ShopSpace>
              <ShopButton
                size="small"
                type="text"
                aria-label={t('pages.supportAdmin.customer360Toggle')}
                title={t('pages.supportAdmin.customer360Toggle')}
                onClick={() => setCustomer360Open(false)}
              >
                ×
              </ShopButton>
            </div>
            <div className="support-management__customer360Body">
              <div className="support-management__customer360Identity">
                <strong>{customerName || `${t('pages.adminSupport.user')} #${customerUserId}`}</strong>
                <span>{customer360Loyalty?.user?.email || customerEmail || `#${customerUserId}`}</span>
              </div>

              {!canViewOrders && !canViewLoyalty ? (
                <ShopAlert
                  type="info"
                  showIcon
                  data-testid="support-customer360-no-permission"
                  message={t('pages.supportAdmin.customer360NoPermission')}
                />
              ) : customer360Loading ? (
                <div
                  className="support-management__customer360Loading"
                  role="status"
                  aria-live="polite"
                  aria-busy="true"
                  aria-label={t('common.loading')}
                >
                  <ShopSpin size="small" />
                  <Text>{t('common.loading')}</Text>
                </div>
              ) : (
                <>
                  {canViewLoyalty ? (
                    <section className="support-management__customer360Section" data-testid="support-customer360-loyalty">
                      <div className="support-management__customer360SectionTitle">
                        <ShopIcon path={SI.crown}  />
                        <span>{t('pages.supportAdmin.customer360Loyalty')}</span>
                      </div>
                      {customer360LoyaltyError ? (
                        <ShopAlert
                          type="warning"
                          showIcon
                          data-testid="support-customer360-loyalty-error"
                          message={t('pages.supportAdmin.c360LoyaltyLoadFailed')}
                          description={customer360LoyaltyError}
                          action={(
                            <ShopButton
                              size="small"
                              onClick={() => setCustomer360ReloadToken((current) => current + 1)}
                            >
                              {t('pages.supportAdmin.c360Retry')}
                            </ShopButton>
                          )}
                        />
                      ) : customer360Loyalty?.account ? (
                        <div className="support-management__customer360LoyaltyCard">
                          <div className="support-management__customer360LoyaltyRow">
                            <span>{t('pages.adminLoyalty.tierColumn')}</span>
                            <ShopTag color={SUPPORT_LOYALTY_TIER_COLORS[customer360Loyalty.account.tier] || 'default'}>
                              {customer360Loyalty.account.tier} ({customer360Loyalty.account.tierMultiplier}x)
                            </ShopTag>
                          </div>
                          <div className="support-management__customer360LoyaltyRow">
                            <span>{t('pages.adminLoyalty.pointsColumn')}</span>
                            <strong data-testid="support-customer360-points">
                              {Number(customer360Loyalty.account.pointsBalance || 0).toLocaleString()}
                            </strong>
                          </div>
                          <div className="support-management__customer360LoyaltyRow">
                            <span>{t('pages.adminLoyalty.lifetimeSpend')}</span>
                            <strong className="commerce-money">
                              {formatMoney(Number(customer360Loyalty.account.lifetimeSpend || 0))}
                            </strong>
                          </div>
                          {canAdjustLoyalty ? (
                            <ShopButton
                              size="small"
                              type="primary"
                              icon={<GiftOutlined />}
                              aria-label={`${t('pages.supportAdmin.c360AdjustPoints')}: ${customerName || `#${customerUserId}`}`}
                              title={`${t('pages.supportAdmin.c360AdjustPoints')}: ${customerName || `#${customerUserId}`}`}
                              onClick={() => setLoyaltyModalOpen(true)}
                            >
                              {t('pages.supportAdmin.c360AdjustPoints')}
                            </ShopButton>
                          ) : null}
                        </div>
                      ) : (
                        <ShopSpace direction="vertical" size="small">
                          <Text type="secondary">{t('pages.adminLoyalty.ledgerEmpty')}</Text>
                          {canAdjustLoyalty ? (
                            <ShopButton
                              size="small"
                              type="primary"
                              icon={<GiftOutlined />}
                              aria-label={`${t('pages.supportAdmin.c360AdjustPoints')}: ${customerName || `#${customerUserId}`}`}
                              title={`${t('pages.supportAdmin.c360AdjustPoints')}: ${customerName || `#${customerUserId}`}`}
                              onClick={() => setLoyaltyModalOpen(true)}
                            >
                              {t('pages.supportAdmin.c360AdjustPoints')}
                            </ShopButton>
                          ) : null}
                        </ShopSpace>
                      )}
                    </section>
                  ) : null}

                  {canViewOrders ? (
                    <section className="support-management__customer360Section" data-testid="support-customer360-orders">
                      <div className="support-management__customer360SectionTitle">
                        <ShopIcon path={SI.shopping}  />
                        <span>{t('pages.supportAdmin.customer360RecentOrders')}</span>
                      </div>
                      {customer360OrdersError ? (
                        <ShopAlert
                          type="warning"
                          showIcon
                          data-testid="support-customer360-orders-error"
                          message={t('pages.supportAdmin.c360OrdersLoadFailed')}
                          description={customer360OrdersError}
                          action={(
                            <ShopButton
                              size="small"
                              onClick={() => setCustomer360ReloadToken((current) => current + 1)}
                            >
                              {t('pages.supportAdmin.c360Retry')}
                            </ShopButton>
                          )}
                        />
                      ) : customer360Orders.length === 0 ? (
                        <Text type="secondary">{t('pages.supportAdmin.customer360NoOrders')}</Text>
                      ) : (
                        <div className="support-management__customer360OrderList">
                          {customer360Orders.map((order) => {
                            const orderKey = order.orderNo || String(order.id);
                            const orderDisplay = order.orderNo || `#${order.id}`;
                            return (
                              <div key={order.id} className="support-management__customer360OrderItem">
                                <div className="support-management__customer360OrderTop">
                                  <strong>{orderDisplay}</strong>
                                  <ShopTag color="blue">{formatOrderStatus(order.status)}</ShopTag>
                                </div>
                                <div className="support-management__customer360OrderMeta">
                                  <span className="commerce-money">{formatMoney(order.totalAmount)}</span>
                                  {order.createdAt ? (
                                    <span>{formatSafeDateTime(order.createdAt, dateLocale, '')}</span>
                                  ) : null}
                                </div>
                                <div className="support-management__customer360OrderActions">
                                  <ShopButton
                                    size="small"
                                    icon={<ShopIcon path={SI.eye}  />}
                                    aria-label={`${t('pages.supportAdmin.c360InspectOrder')}: ${orderDisplay}`}
                                    title={`${t('pages.supportAdmin.c360InspectOrder')}: ${orderDisplay}`}
                                    onClick={() => { void openOrderDetail(order.id); }}
                                  >
                                    {t('pages.supportAdmin.c360InspectOrder')}
                                  </ShopButton>
                                  <ShopButton
                                    size="small"
                                    type="link"
                                    aria-label={`${t('pages.supportAdmin.customer360ViewOrder')}: ${orderDisplay}`}
                                    title={`${t('pages.supportAdmin.customer360ViewOrder')}: ${orderDisplay}`}
                                    onClick={() => navigate(`/admin/orders?keyword=${encodeURIComponent(orderKey)}`)}
                                  >
                                    {t('pages.supportAdmin.customer360ViewOrder')}
                                  </ShopButton>
                                  <ShopButton
                                    size="small"
                                    disabled={!canReplySupport || selectedSession?.status !== 'OPEN' || conversationUnavailable || actionPending}
                                    aria-label={`${t('pages.supportAdmin.customer360InsertOrderSnippet')}: ${orderDisplay}`}
                                    title={`${t('pages.supportAdmin.customer360InsertOrderSnippet')}: ${orderDisplay}`}
                                    onClick={() => insertCustomer360OrderSnippet(order)}
                                  >
                                    {t('pages.supportAdmin.customer360InsertOrderSnippet')}
                                  </ShopButton>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  ) : null}
                </>
              )}
            </div>
          </aside>
        ) : null}

      </div>

      <ShopModal
        title={detailOrder ? `${t('pages.support.order')} ${detailOrder.orderNo || `#${detailOrder.id}`}` : t('pages.support.order')}
        open={!!detailOrder || detailLoading}
        onClose={closeOrderDetail}
        footer={null}
        className="profile-mobile-safe-modal support-management__orderModal"
      >
        {detailLoading ? (
          <div
            className="support-management__orderLoading support-management-page__centerPanel"
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label={t('common.loading')}
          >
            <ShopSpin />
          </div>
        ) : detailOrder ? (
          <ShopSpace direction="vertical" className="support-management__orderDetailStack" size="middle">

            <ShopSpace wrap className="support-management__orderDetailHeader">

              <ShopTag color="blue">{formatOrderStatus(detailOrder.status)}</ShopTag>
              {detailOrder.paymentMethod ? <ShopTag>{paymentMethodLabel(detailOrder.paymentMethod, t)}</ShopTag> : null}

              <Text strong className="commerce-money commerce-money--accent">{formatMoney(detailOrder.totalAmount)}</Text>
              <ShopButton
                size="small"
                type="link"
                className="support-management__openOrderLink"
                onClick={() => {
                  const targetKeyword = detailOrder.orderNo || String(detailOrder.id);
                  closeOrderDetail();
                  navigate(`/admin/orders?keyword=${encodeURIComponent(targetKeyword)}`);
                }}
              >
                {t('pages.adminSupport.openInOrderManagement')}
              </ShopButton>
            </ShopSpace>

            {detailOrder.shippingAddress ? <Text type="secondary">{detailOrder.shippingAddress}</Text> : null}

            {(detailTracking.trackingNumber || detailTracking.carrier) ? (
              <div className="admin-ops-panel" data-testid="support-order-detail-tracking">
                <div className="admin-ops-panel__header">
                  <ShopSpace wrap size="small">
                    {detailTracking.carrier ? <ShopTag color="cyan">{detailTracking.carrier}</ShopTag> : null}
                    {detailTracking.trackingNumber ? <Text strong>{detailTracking.trackingNumber}</Text> : null}
                  </ShopSpace>
                  <ShopSpace wrap size="small">
                    <ShopButton
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => { void handleCopyOrderTracking(); }}
                    >
                      {t('pages.supportAdmin.copyTracking')}
                    </ShopButton>
                    <ShopButton
                      size="small"
                      type="primary"
                      disabled={!canReplySupport || selectedSession?.status !== 'OPEN' || conversationUnavailable || actionPending}
                      onClick={handleInsertOrderTrackingSnippet}
                    >
                      {t('pages.supportAdmin.insertTrackingSnippet')}
                    </ShopButton>
                  </ShopSpace>
                </div>
              </div>
            ) : null}

            <ShopList

              dataSource={detailItems}
              locale={{ emptyText: t('pages.support.noOrderItems') }}
              renderItem={(item) => {
                const productName = supportOrderItemName(item);
                return (
                  <ShopList.Item>
                    <ShopList.Item.Meta
                      avatar={
                        <img
                          src={resolveSupportOrderImage(item.imageUrl)}
                          alt={productName}
                          className="support-management-page__orderThumb"
                          onError={(event) => {
                            if (event.currentTarget.src !== supportOrderImageFallback) {
                              event.currentTarget.src = supportOrderImageFallback;
                            }
                          }}
                        />
                      }
                      title={productName}
                      description={(
                        <Text type="secondary" className="support-management__orderItemUnit commerce-atomic commerce-price-quantity">
                          <span className="commerce-money">{formatMoney(item.price)}</span>
                          <span className="commerce-quantity">x {item.quantity}</span>
                        </Text>
                      )}
                    />
                    <Text strong className="support-management__orderItemTotal commerce-money">{formatMoney(item.price * item.quantity)}</Text>
                  </ShopList.Item>
                );
              }}
            />
          </ShopSpace>

        ) : null}

      </ShopModal>

      <AdminUserLoyaltyModal
        open={loyaltyModalOpen && isRegisteredCustomer}
        user={isRegisteredCustomer ? {
          id: customerUserId,
          username: customerName || `${t('pages.adminSupport.user')} #${customerUserId}`,
        } : null}
        canAdjust={canAdjustLoyalty}
        onClose={() => setLoyaltyModalOpen(false)}
        onAdjusted={() => {
          setCustomer360ReloadToken((current) => current + 1);
        }}
      />

    </div>

  );

};

export default SupportManagement;
