import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fs from 'fs';
import path from 'path';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ensureAdminSpanishPack, ensureLanguagePack, LanguageProvider } from '../i18n';

const mockGetSessions = jest.fn();
const mockGetSummary = jest.fn();
const mockGetMessages = jest.fn();
const mockMarkRead = jest.fn();
const mockGetAppConfig = jest.fn();
const mockCreateWebSocketTicket = jest.fn();

const mockGetMyPermissions = jest.fn();
const mockGetOrder = jest.fn();
const mockGetOrderItems = jest.fn();
const mockGetOrdersPage = jest.fn();
const mockGetUserLoyalty = jest.fn();
const mockAdjustUserLoyalty = jest.fn();

jest.mock('../api/admin', () => ({
  adminApi: {
    getMyPermissions: (...args: unknown[]) => mockGetMyPermissions(...args),
    getOrder: (...args: unknown[]) => mockGetOrder(...args),
    getOrderItems: (...args: unknown[]) => mockGetOrderItems(...args),
    getOrdersPage: (...args: unknown[]) => mockGetOrdersPage(...args),
    getUserLoyalty: (...args: unknown[]) => mockGetUserLoyalty(...args),
    adjustUserLoyalty: (...args: unknown[]) => mockAdjustUserLoyalty(...args),
  },
  adminSupportApi: {
    getSessions: (...args: unknown[]) => mockGetSessions(...args),
    getSummary: (...args: unknown[]) => mockGetSummary(...args),
    getMessages: (...args: unknown[]) => mockGetMessages(...args),
    markRead: (...args: unknown[]) => mockMarkRead(...args),
    sendMessage: jest.fn(),
    closeSession: jest.fn(),
    assignSession: jest.fn(),
    reopenSession: jest.fn(),
    reissueBirthdayCoupons: jest.fn(),
  },
}));

const mockGetProfile = jest.fn();
const mockCopyTextWithFallback = jest.fn();

jest.mock('../utils/clipboard', () => ({
  copyTextWithFallback: (...args: unknown[]) => mockCopyTextWithFallback(...args),
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  appConfigApi: {
    get: (...args: unknown[]) => mockGetAppConfig(...args),
  },
  supportApi: {
    createWebSocketTicket: (...args: unknown[]) => mockCreateWebSocketTicket(...args),
  },
  supportWebSocketProtocols: jest.fn(),
  supportWebSocketUrl: jest.fn(),
  userApi: {
    getProfile: (...args: unknown[]) => mockGetProfile(...args),
  },
}));

const SupportManagement = require('./SupportManagement').default as typeof import('./SupportManagement').default;

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve: Deferred<T>['resolve'] = () => undefined;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
};

describe('SupportManagement', () => {
  jest.setTimeout(25000);

  beforeAll(async () => {
    await Promise.all([ensureLanguagePack('en'), ensureAdminSpanishPack()]);
  });

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem('shop-language', 'en');
    jest.clearAllMocks();
    mockGetSessions.mockResolvedValue({
      data: {
        items: [
          {
            id: 42,
            userId: 7,
            username: 'Customer A',
            status: 'OPEN',
            assignedAdminName: '',
            lastMessage: 'Need help',
            updatedAt: '2026-06-06T07:00:00Z',
            unreadByAdmin: 1,
          },
        ],
        total: 1,
        page: 1,
        size: 20,
        totalPages: 1,
      },
    });
    mockGetSummary.mockResolvedValue({
      data: {
        totalSessions: 1,
        openSessions: 1,
        closedSessions: 0,
        unreadSessions: 1,
        unreadMessages: 1,
        unassignedOpenSessions: 1,
        myOpenSessions: 0,
        staleOpenSessions: 0,
        staleMinutes: 30,
        responseScore: 100,
      },
    });
    mockGetMessages.mockResolvedValue({
      data: [
        {
          id: 100,
          sessionId: 42,
          senderRole: 'USER',
          senderName: 'Customer A',
          content: 'Need help',
          createdAt: '2026-06-06T07:00:00Z',
          isReadByAdmin: false,
        },
      ],
    });
    mockMarkRead.mockResolvedValue({ data: {} });
    mockGetAppConfig.mockResolvedValue({ data: { runtimeMode: 'production' } });
    mockCreateWebSocketTicket.mockResolvedValue({ data: { ticket: 'ws-ticket-1', expiresInMillis: 60000 } });
    mockGetMyPermissions.mockResolvedValue({ data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: [] } });
    mockGetProfile.mockResolvedValue({ data: { id: 99 } });
    mockGetOrdersPage.mockResolvedValue({ data: { items: [], page: 1, size: 5, total: 0, totalPages: 0 } });
    mockGetUserLoyalty.mockResolvedValue({ data: null });
  });

  it('keeps the reply input visible after an admin selects a conversation without loaded reply permissions', async () => {
    jest.setTimeout(15000);
    render(
      <MemoryRouter>
        <LanguageProvider>
          <SupportManagement />
        </LanguageProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(mockGetSessions).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: /Customer A/i }, { timeout: 6000 }));

    const replyInput = await screen.findByRole('textbox', { name: /Customer A/i }, { timeout: 6000 });
    expect(replyInput).toBeInTheDocument();
    expect(replyInput).toBeDisabled();
    expect(screen.getAllByText(/^(No admin permission|Sin permiso de administrador)$/).length).toBeGreaterThan(0);

    await waitFor(() => expect(mockGetMessages).toHaveBeenCalledWith(42, { limit: 80 }, { signal: expect.any(AbortSignal) }));
  });

  it('aborts queue requests after unmount', async () => {
    const sessionsRequest = createDeferred<unknown>();
    const summaryRequest = createDeferred<unknown>();
    mockGetSessions.mockReturnValue(sessionsRequest.promise);
    mockGetSummary.mockReturnValue(summaryRequest.promise);

    const { unmount } = render(
      <MemoryRouter>
        <LanguageProvider>
          <SupportManagement />
        </LanguageProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(mockGetSessions).toHaveBeenCalled());
    const queueSignal = mockGetSessions.mock.calls[0][1].signal as AbortSignal;
    const summarySignal = mockGetSummary.mock.calls[0][0].signal as AbortSignal;
    unmount();

    expect(queueSignal.aborted).toBe(true);
    expect(summarySignal.aborted).toBe(true);

    sessionsRequest.resolve({ data: { items: [], total: 0, page: 1, size: 20, totalPages: 0 } });
    summaryRequest.resolve({ data: {} });
    await act(async () => {
      await Promise.resolve();
    });
  });

  it('keeps polling interval callbacks gated after cleanup', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');

    expect(source).toContain("if (process.env.NODE_ENV === 'test') return;");
    expect(source).toContain('const SUPPORT_POLL_INTERVAL_MS = 10 * 1000;');
    expect(source).toContain('const pollSupportMessages = useCallback(async () => {');
    expect(source).toContain('await loadSessions({ isActive: () => mountedRef.current });');
    expect(source).toContain('if (!mountedRef.current || abortController.signal.aborted || selectedSessionRef.current?.id !== activeSession.id) return;');
    expect(source).toContain('useVisiblePolling({');
    expect(source).toContain('intervalMs: SUPPORT_POLL_INTERVAL_MS');
    expect(source).toContain('run: pollSupportMessages');
    expect(source).toContain('runImmediately: false');
    expect(source).not.toContain('window.setInterval');
    expect(source).not.toContain('window.clearInterval');
  });

  it('keeps reconnect exhaustion visible while HTTP polling continues', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');
    const socketStart = source.indexOf('const socketRef = useReconnectingWebSocket({');
    const pollingEffectStart = source.indexOf('const pollSupportMessages = useCallback(async () => {', socketStart);
    const pollingEffectEnd = source.indexOf('useVisiblePolling({', pollingEffectStart);
    const pollingEffect = source.slice(pollingEffectStart, pollingEffectEnd);

    expect(socketStart).toBeGreaterThan(-1);
    expect(source).toContain('onReconnectExhausted: (attempts) => {');
    expect(source).toContain("message.warning(t('pages.support.connectFailed'));");
    expect(source).toContain("reportNonBlockingError('SupportManagement.websocketReconnectExhausted', { attempts });");
    expect(pollingEffectStart).toBeGreaterThan(socketStart);
    expect(pollingEffect).toContain('await loadSessions({ isActive: () => mountedRef.current });');
    expect(pollingEffect).toContain('adminSupportApi.getMessages(activeSession.id, { afterId, limit: SUPPORT_MESSAGE_WINDOW }, { signal: abortController.signal })');
    expect(pollingEffect).toContain("reportNonBlockingError('SupportManagement.pollMessages', error);");
  });

  it('routes websocket payloads through the guarded support parser', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');
    const socketStart = source.indexOf('const socketRef = useReconnectingWebSocket({');
    const messageHandlerStart = source.indexOf('onMessage: (event) => {', socketStart);
    const messageHandlerEnd = source.indexOf('    },', messageHandlerStart);
    const messageHandler = source.slice(messageHandlerStart, messageHandlerEnd);

    expect(source).toContain("import { parseSupportSocketPayload, supportChatConfig } from '../utils/supportChatConfig';");
    expect(messageHandlerStart).toBeGreaterThan(socketStart);
    expect(messageHandler).toContain('const payload = parseSupportSocketPayload(event.data);');
    expect(messageHandler).toContain("if (payload.type === 'ERROR') {");
    expect(messageHandler).toContain("message.warning(payload.message || t('pages.support.messageRejected'));");
    expect(messageHandler).toContain("if (payload.type === 'MESSAGE') {");
    expect(source).not.toContain('JSON.parse(event.data)');
    expect(source).not.toContain('ws.onmessage');
  });

  it('keeps support admin error handling typed without broad any usage', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');

    expect(source).toContain('type LegacyAudioWindow = Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext };');
    expect(source).toContain('const audioWindow = window as LegacyAudioWindow;');
    expect(source).toContain('} catch (err: unknown) {');
    expect(source).not.toMatch(/\bany\b/);
    expect(source).not.toContain('window as any');
    expect(source).not.toContain('catch (err: any)');
  });

  it('gates reply actions while the selected conversation is loading or failed', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');

    expect(source).toContain('const conversationUnavailable = Boolean(messageLoading || messageError);');
    expect(source).toContain("messageLoading\n    ? t('common.loading')");
    expect(source).toContain('const replyReady = Boolean(canReplySupport && selectedSession && selectedSession.status === \'OPEN\' && replyText && !replyTooLong && !conversationUnavailable && !actionPending);');
    expect(source).toContain('disabled={!canReplySupport || selectedSession.status !== \'OPEN\' || conversationUnavailable || actionPending}');
    expect(source).toContain('disabled={!canReplySupport || selectedSession.status !== \'OPEN\' || sending || conversationUnavailable || actionPending}');
    expect(source).toContain('disabled={!replyReady}');
    expect(source).toContain('replyText && !replyTooLong && !conversationUnavailable');
  });

  it('closes the notification audio context on unmount', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8').replace(/\r\n?/g, '\n');
    const cleanupStart = source.indexOf('useEffect(() => {\n    return () => {\n      const context = audioContextRef.current;');
    const cleanupEnd = source.indexOf('  const playTone = () => {', cleanupStart);
    const cleanupSource = source.slice(cleanupStart, cleanupEnd);

    expect(cleanupStart).toBeGreaterThan(-1);
    expect(cleanupEnd).toBeGreaterThan(cleanupStart);
    expect(cleanupSource).toContain('audioContextRef.current = null;');
    expect(cleanupSource).toContain("if (context && context.state !== 'closed') {");
    expect(cleanupSource).toContain('void context.close()');
    expect(cleanupSource).toContain("reportNonBlockingError('SupportManagement.closeAudioContext', error)");
    expect(cleanupSource).toContain('  }, []);');
  });

  it('guards support mutations and order detail requests by lifecycle and operation state', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');

    expect(source).toContain('const actionRef = useRef(false);');
    expect(source).toContain('const actionAbortRef = useRef<AbortController | null>(null);');
    expect(source).toContain('const detailAbortRef = useRef<AbortController | null>(null);');
    expect(source).toContain('const beginAction = useCallback((): ApiRequestOptions | null => {');
    expect(source).toContain('actionAbortRef.current?.abort();');
    expect(source).toContain('adminSupportApi.sendMessage(targetSession.id, text, requestOptions)');
    expect(source).toContain('adminSupportApi.closeSession(targetSession.id, requestOptions)');
    expect(source).toContain('adminSupportApi.assignSession(targetSession.id, requestOptions)');
    expect(source).toContain('adminSupportApi.reopenSession(targetSession.id, requestOptions)');
    expect(source).toContain('adminSupportApi.reissueBirthdayCoupons(targetSession.id, requestOptions)');
    expect(source).toContain('adminApi.getOrder(orderId, { signal: abortController.signal })');
    expect(source).toContain('adminApi.getOrderItems(orderId, { signal: abortController.signal })');
    expect(source).toContain('const closeOrderDetail = useCallback(() => {');
  });

  it('keeps queue merge callbacks on current refs without stale memoizedRef dependencies', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');
    const mergeStart = source.indexOf('const mergeSessionIntoCurrentQueue = useCallback');
    const mergeSource = source.slice(mergeStart, source.indexOf('const loadSessions = useCallback', mergeStart));

    expect(source).not.toContain('memoizedRef');
    expect(mergeStart).toBeGreaterThan(-1);
    expect(mergeSource).toContain('supportSessionMatchesQueue(session, queueFilterRef.current, queueSearchRef.current)');
    expect(mergeSource).toContain('const currentItems = sessionsRef.current;');
    expect(mergeSource).toContain('queueTotalRef.current');
    expect(mergeSource).toContain('}, []);');
  });

  it('hands mobile queue selection off to the selected conversation pane', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');
    const css = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.css'), 'utf8');

    expect(source).toContain('const conversationPaneRef = useRef<HTMLDivElement | null>(null);');
    expect(source).toContain('const handoffConversationOnMobile = useCallback(() => {');
    expect(source).toContain("window.matchMedia?.('(max-width: 900px)').matches");
    expect(source).toContain('pane.scrollIntoView?.({ block: \'start\', behavior: \'smooth\' });');
    expect(source).toContain('pane.focus({ preventScroll: true });');
    expect(source).toContain('setSelectedSession(session);');
    expect(source).toContain('handoffConversationOnMobile();');
    expect(source).toContain('<div ref={conversationPaneRef} className="support-management__conversationPane" tabIndex={-1}>');
    expect(css).toMatch(/@media \(max-width:\s*900px\)\s*\{[\s\S]*?\.support-management__conversationPane\s*\{[\s\S]*?scroll-margin-top:\s*calc\(14px \+ env\(safe-area-inset-top,\s*0px\)\);/);
    expect(css).toMatch(/\.support-management__conversationPane:focus\s*\{[\s\S]*?outline:\s*2px solid rgba\(18,\s*71,\s*52,\s*0\.18\);[\s\S]*?outline-offset:\s*3px;/);
  });

  it('wraps long support confirmation identities inside mobile Popconfirms', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');
    const css = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.css'), 'utf8');

    expect(source).toContain('ShopPopconfirm');
    expect(source).toContain('rootClassName="shop-mobile-popup-layer support-management__popconfirm"');
    expect(source).toContain('title={assignSessionLabel}');
    expect(source).toContain('title={reopenSessionLabel}');
    expect(source).toContain('title={reissueBirthdayCouponLabel}');
    expect(source).toContain('title={closeSessionLabel}');
    expect(source.match(/description=\{selectedSessionLabel\}/g)?.length).toBeGreaterThanOrEqual(4);

    const f3535Start = css.indexOf('/* F3535');
    const f3535Css = css.slice(f3535Start);

    expect(f3535Start).toBeGreaterThanOrEqual(0);
    expect(f3535Css).toMatch(/@media \(max-width:\s*900px\)\s*\{[\s\S]*?body \.support-management__popconfirm\.shop-mobile-popup-layer\s*\{[\s\S]*?left:\s*max\(8px,\s*env\(safe-area-inset-left,\s*0px\)\)\s*!important;[\s\S]*?right:\s*max\(8px,\s*env\(safe-area-inset-right,\s*0px\)\)\s*!important;[\s\S]*?max-width:\s*calc\(100vw - 16px\)\s*!important;/);
    expect(f3535Css).toMatch(/body \.support-management__popconfirm\.shop-mobile-popup-layer \.ant-popover-content,[\s\S]*?body \.support-management__popconfirm\.shop-mobile-popup-layer \.ant-popconfirm-message-text\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;/);
    expect(f3535Css).toMatch(/body \.support-management__popconfirm\.shop-mobile-popup-layer \.ant-popconfirm-title,[\s\S]*?body \.support-management__popconfirm\.shop-mobile-popup-layer \.ant-popconfirm-description\s*\{[\s\S]*?white-space:\s*normal;[\s\S]*?overflow-wrap:\s*anywhere;[\s\S]*?word-break:\s*break-word;/);
    expect(f3535Css).toMatch(/body \.support-management__popconfirm\.shop-mobile-popup-layer \.ant-popconfirm-buttons\s*\{[\s\S]*?display:\s*flex;[\s\S]*?flex-wrap:\s*wrap;[\s\S]*?gap:\s*8px;/);
  });

  it('keeps mobile readiness chips and order detail rows inside their columns', () => {
    const css = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.css'), 'utf8');

    expect(css).toMatch(/@media \(max-width:\s*560px\)\s*\{[\s\S]*?\.support-management__replyReadinessChips\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?flex-wrap:\s*wrap;[\s\S]*?overflow:\s*visible;[\s\S]*?mask-image:\s*none;/);
    expect(css).toMatch(/\.support-management__replyReadinessChip\s*\{[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;[\s\S]*?white-space:\s*normal;[\s\S]*?overflow-wrap:\s*anywhere;/);
    expect(css).toMatch(/\.support-management__orderModal \.ant-list-item-meta\s*\{[\s\S]*?flex:\s*1 1 auto;/);
    expect(css).toContain('.support-management__orderModal .shop-list__itemMain,');
    expect(css).toMatch(/\.support-management__orderModal \.shop-list__metaContent\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;/);
    expect(css).toMatch(/\.support-management__orderModal \.support-management__orderItemTotal\s*\{[\s\S]*?flex:\s*0 1 auto;[\s\S]*?min-width:\s*0;/);
  });

  it('formats payment method tags through paymentMethodLabel in order cards and detail modal', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');

    expect(source).toContain("import { paymentMethodLabel } from '../utils/paymentMethods';");
    expect(source).toContain('{order.paymentMethod ? <ShopTag>{paymentMethodLabel(order.paymentMethod, t)}</ShopTag> : null}');
    expect(source).toContain('{detailOrder.paymentMethod ? <ShopTag>{paymentMethodLabel(detailOrder.paymentMethod, t)}</ShopTag> : null}');
  });

  it('runs catch-up sync on WebSocket reconnect and falls back to REST if socket.send throws', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');

    expect(source).toContain('const hasOpenedSocketRef = useRef(false);');
    expect(source).toContain('const shouldSyncOnSocketOpenRef = useRef(false);');
    expect(source).toContain('const pollSupportMessagesRef = useRef<() => Promise<void>>(async () => undefined);');
    expect(source).toContain('pollSupportMessagesRef.current = pollSupportMessages;');
    expect(source).toContain('if (shouldCatchUp) {');
    expect(source).toContain('void pollSupportMessagesRef.current();');
    expect(source).toMatch(/catch \(_wsError\) \{\s*setConnected\(false\);/);
  });

  it('keeps conversation header unclipped on desktop, controls queue search, and offers general canned replies', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');
    const css = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.css'), 'utf8');

    expect(source).toContain('className="support-management__conversationIdentity"');
    expect(source).toContain('className="support-management__conversationActions"');
    expect(source).toContain('value={queueSearchInput}');
    expect(source).not.toContain('defaultValue={queueSearch}');
    expect(source).toContain('generalCannedReplies');
    expect(css).toContain('.support-management .support-management__conversationHeader');
    expect(css).toContain('.support-management .support-management__conversationActions .ant-btn');
  });

  it('compacts the reply readiness strip and provides a direct link to Order Management from the Order Detail modal', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.tsx'), 'utf8');
    const css = fs.readFileSync(path.resolve(__dirname, 'SupportManagement.css'), 'utf8');

    expect(source).toContain('support-management__replyReadiness--compact');
    expect(source).toContain('support-management__openOrderLink');
    expect(source).toContain("t('pages.adminSupport.openInOrderManagement')");
    expect(source).toContain('navigate(`/admin/orders?keyword=${encodeURIComponent(targetKeyword)}`)');
    expect(css).toContain('.support-management__replyReadiness--compact');
  });

  it('loads Customer 360 orders and loyalty for registered customers, inserts order snippet, links to orders, and toggles panel', async () => {
    jest.setTimeout(15000);
    window.localStorage.setItem('token', 'test-admin-token');
    mockGetMyPermissions.mockResolvedValue({
      data: {
        role: 'ADMIN',
        roleCode: 'ADMIN',
        permissions: ['support', 'support:reply', 'orders', 'loyalty'],
      },
    });
    mockGetOrdersPage.mockResolvedValue({
      data: {
        items: [
          {
            id: 9001,
            orderNo: 'ORD-9001',
            userId: 7,
            status: 'SHIPPED',
            totalAmount: 420.5,
            createdAt: '2026-06-05T10:00:00Z',
          },
        ],
        page: 1,
        size: 5,
        total: 1,
        totalPages: 1,
      },
    });
    mockGetUserLoyalty.mockResolvedValue({
      data: {
        user: { id: 7, username: 'Customer A', email: 'customera@example.com', status: 'ACTIVE' },
        account: {
          userId: 7,
          pointsBalance: 880,
          lifetimePoints: 1200,
          lifetimeSpend: 1540.0,
          tier: 'GOLD',
          tierMultiplier: 1.5,
          nextTier: 'PAW_VIP',
          spendToNextTier: 460,
        },
        ledger: { items: [], page: 0, size: 5, total: 0, totalPages: 0 },
      },
    });

    const LocationEcho: React.FC = () => {
      const location = useLocation();
      return <div data-testid="support-location-echo">{`${location.pathname}${location.search}`}</div>;
    };

    render(
      <MemoryRouter initialEntries={['/admin/support']}>
        <LanguageProvider>
          <Routes>
            <Route path="/admin/support" element={<SupportManagement />} />
            <Route path="/admin/orders" element={<LocationEcho />} />
          </Routes>
        </LanguageProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(mockGetSessions).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: /Customer A/i }, { timeout: 6000 }));

    expect(await screen.findByTestId('support-customer-360-panel')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockGetOrdersPage).toHaveBeenCalledWith(
        { userId: 7, size: 5 },
        { signal: expect.any(AbortSignal) },
      );
      expect(mockGetUserLoyalty).toHaveBeenCalledWith(
        7,
        { page: 0, size: 5 },
        { signal: expect.any(AbortSignal) },
      );
    });

    expect(await screen.findByText('ORD-9001')).toBeInTheDocument();
    expect(screen.getByTestId('support-customer360-points')).toHaveTextContent('880');
    expect(screen.getByText(/GOLD \(1\.5x\)/)).toBeInTheDocument();

    const insertSnippetBtn = screen.getByRole('button', { name: /Insert Status: ORD-9001/i });
    await userEvent.click(insertSnippetBtn);

    const replyInput = await screen.findByRole('textbox', { name: /Customer A/i });
    expect((replyInput as HTMLTextAreaElement).value).toContain('ORD-9001');

    const toggleButtons = screen.getAllByRole('button', { name: /Toggle Customer 360° panel/i });
    await userEvent.click(toggleButtons[0]);
    expect(screen.queryByTestId('support-customer-360-panel')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Toggle Customer 360° panel/i }));
    expect(await screen.findByTestId('support-customer-360-panel')).toBeInTheDocument();

    const viewOrderBtn = await screen.findByRole('button', { name: /View Order: ORD-9001/i });
    await userEvent.click(viewOrderBtn);
    expect(await screen.findByTestId('support-location-echo')).toHaveTextContent('/admin/orders?keyword=ORD-9001');
  });

  it('allows support role read-only Customer 360 loyalty lookup without orders permission', async () => {
    jest.setTimeout(15000);
    window.localStorage.setItem('token', 'test-admin-token');
    mockGetMyPermissions.mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['support'] },
    });
    mockGetUserLoyalty.mockResolvedValue({
      data: {
        user: { id: 7, username: 'Customer A', email: 'customera@example.com', status: 'ACTIVE' },
        account: {
          userId: 7,
          pointsBalance: 520,
          lifetimePoints: 900,
          lifetimeSpend: 1200,
          tier: 'SILVER',
          tierMultiplier: 1.25,
          nextTier: 'GOLD',
          spendToNextTier: 300,
        },
        ledger: { items: [], page: 0, size: 5, total: 0, totalPages: 0 },
      },
    });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <SupportManagement />
        </LanguageProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(mockGetSessions).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: /Customer A/i }, { timeout: 6000 }));

    await waitFor(() => {
      expect(mockGetUserLoyalty).toHaveBeenCalledWith(
        7,
        { page: 0, size: 5 },
        { signal: expect.any(AbortSignal) },
      );
    });
    expect(mockGetOrdersPage).not.toHaveBeenCalled();
    expect(await screen.findByTestId('support-customer360-points')).toHaveTextContent('520');
  });

  it('shows Customer 360 permission notice and skips order/loyalty fetches when operator lacks permissions', async () => {
    jest.setTimeout(15000);
    window.localStorage.setItem('token', 'test-admin-token');
    mockGetMyPermissions.mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: [] },
    });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <SupportManagement />
        </LanguageProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(mockGetSessions).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: /Customer A/i }, { timeout: 6000 }));

    expect(await screen.findByTestId('support-customer360-no-permission')).toBeInTheDocument();
    expect(mockGetOrdersPage).not.toHaveBeenCalled();
    expect(mockGetUserLoyalty).not.toHaveBeenCalled();
  });

  it('queries Customer 360 orders by exact userId and defensively filters out other customers orders to prevent PII leaks', async () => {
    jest.setTimeout(15000);
    window.localStorage.setItem('token', 'test-admin-token');
    mockGetSessions.mockResolvedValue({
      data: {
        items: [
          {
            id: 42,
            userId: 7,
            username: 'ana',
            status: 'OPEN',
            assignedAdminName: '',
            lastMessage: 'Where is my order?',
            updatedAt: '2026-06-06T07:00:00Z',
            unreadByAdmin: 1,
          },
        ],
        total: 1,
        page: 1,
        size: 20,
        totalPages: 1,
      },
    });
    mockGetMyPermissions.mockResolvedValue({
      data: {
        role: 'ADMIN',
        roleCode: 'ADMIN',
        permissions: ['support', 'support:reply', 'orders'],
      },
    });
    mockGetOrdersPage.mockResolvedValue({
      data: {
        items: [
          {
            id: 9001,
            orderNo: 'ORD-OWN-7',
            userId: 7,
            status: 'SHIPPED',
            totalAmount: 310.0,
            createdAt: '2026-06-05T10:00:00Z',
          },
          {
            id: 9002,
            orderNo: 'ORD-OTHER-99',
            userId: 99,
            status: 'COMPLETED',
            totalAmount: 999.0,
            createdAt: '2026-06-06T10:00:00Z',
          },
          {
            id: 9003,
            orderNo: 'ORD-NO-USER',
            status: 'PENDING_SHIPMENT',
            totalAmount: 120.0,
            createdAt: '2026-06-04T10:00:00Z',
          },
        ],
        page: 1,
        size: 5,
        total: 3,
        totalPages: 1,
      },
    });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <SupportManagement />
        </LanguageProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(mockGetSessions).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: /ana/i }, { timeout: 6000 }));

    await waitFor(() => {
      expect(mockGetOrdersPage).toHaveBeenCalledWith(
        { userId: 7, size: 5 },
        { signal: expect.any(AbortSignal) },
      );
    });
    expect(mockGetOrdersPage).not.toHaveBeenCalledWith(
      expect.objectContaining({ search: expect.anything() }),
      expect.anything(),
    );

    expect(await screen.findByText('ORD-OWN-7')).toBeInTheDocument();
    expect(screen.queryByText('ORD-OTHER-99')).not.toBeInTheDocument();
    expect(screen.queryByText('ORD-NO-USER')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Insert Status: ORD-OWN-7/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Insert Status: ORD-OTHER-99/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Insert Status: ORD-NO-USER/i })).not.toBeInTheDocument();
  });

  it('shows retryable Customer 360 error alerts on order/loyalty failure, supports inline Inspect Order and Adjust Points modal', async () => {
    jest.setTimeout(20000);
    window.localStorage.setItem('token', 'test-admin-token');
    mockGetMyPermissions.mockResolvedValue({
      data: {
        role: 'ADMIN',
        roleCode: 'ADMIN',
        permissions: ['support', 'support:reply', 'orders', 'loyalty', 'loyalty:adjust'],
      },
    });
    mockGetOrdersPage
      .mockRejectedValueOnce(new Error('Orders service down'))
      .mockResolvedValueOnce({
        data: {
          items: [
            {
              id: 9001,
              orderNo: 'ORD-9001',
              userId: 7,
              status: 'SHIPPED',
              totalAmount: 420.5,
              createdAt: '2026-06-05T10:00:00Z',
            },
          ],
          page: 1,
          size: 5,
          total: 1,
          totalPages: 1,
        },
      });
    mockGetUserLoyalty
      .mockRejectedValueOnce(new Error('Loyalty service down'))
      .mockResolvedValue({
        data: {
          user: { id: 7, username: 'Customer A', email: 'customera@example.com', status: 'ACTIVE' },
          account: {
            userId: 7,
            pointsBalance: 880,
            lifetimePoints: 1200,
            lifetimeSpend: 1540.0,
            tier: 'GOLD',
            tierMultiplier: 1.5,
            nextTier: 'PAW_VIP',
            spendToNextTier: 460,
          },
          ledger: { items: [], page: 0, size: 5, total: 0, totalPages: 0 },
        },
      });
    mockGetOrder.mockResolvedValue({
      data: {
        id: 9001,
        orderNo: 'ORD-9001',
        userId: 7,
        status: 'SHIPPED',
        totalAmount: 420.5,
        shippingAddress: 'Av. Reforma 123',
      },
    });
    mockGetOrderItems.mockResolvedValue({ data: [] });

    render(
      <MemoryRouter initialEntries={['/admin/support']}>
        <LanguageProvider>
          <SupportManagement />
        </LanguageProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(mockGetSessions).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: /Customer A/i }, { timeout: 6000 }));

    expect(await screen.findByTestId('support-customer360-orders-error')).toBeInTheDocument();
    expect(await screen.findByTestId('support-customer360-loyalty-error')).toBeInTheDocument();

    const retryButtons = screen.getAllByRole('button', { name: /^Retry$/i });
    await userEvent.click(retryButtons[0]);

    expect(await screen.findByText('ORD-9001')).toBeInTheDocument();
    expect(await screen.findByTestId('support-customer360-points')).toHaveTextContent('880');

    // Inline Inspect Order modal
    await userEvent.click(screen.getByRole('button', { name: /Inspect order: ORD-9001/i }));
    await waitFor(() => {
      expect(mockGetOrder).toHaveBeenCalledWith(9001, { signal: expect.any(AbortSignal) });
      expect(mockGetOrderItems).toHaveBeenCalledWith(9001, { signal: expect.any(AbortSignal) });
    });
    expect(await screen.findByText('Av. Reforma 123')).toBeInTheDocument();

    // Open Adjust Points modal
    await userEvent.click(screen.getByRole('button', { name: /Adjust points: Customer A/i }));
    expect(await screen.findByTestId('admin-loyalty-modal')).toBeInTheDocument();
  });

  it('surfaces a non-blocking retryable warning banner when admin permissions fail to load', async () => {
    jest.setTimeout(15000);
    mockGetMyPermissions
      .mockRejectedValueOnce(new Error('Permissions timeout'))
      .mockResolvedValueOnce({
        data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['support'] },
      });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <SupportManagement />
        </LanguageProvider>
      </MemoryRouter>
    );

    const retryPermBtn = await screen.findByRole('button', { name: /Retry permissions/i }, { timeout: 6000 });
    expect(retryPermBtn).toBeInTheDocument();
    await userEvent.click(retryPermBtn);
    await waitFor(() => {
      expect(mockGetMyPermissions).toHaveBeenCalledTimes(2);
    });
  });

  it('displays tracking info in inline Customer 360 Order Detail modal with 1-click copy and reply snippet insertion', async () => {
    jest.setTimeout(20000);
    window.localStorage.setItem('token', 'test-admin-token');
    mockCopyTextWithFallback.mockResolvedValueOnce(true);
    mockGetMyPermissions.mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['support', 'support:reply', 'orders', 'users', 'loyalty'] },
    });
    mockGetOrdersPage.mockResolvedValue({
      data: {
        items: [
          {
            id: 9001,
            orderNo: 'ORD-9001',
            userId: 7,
            status: 'SHIPPED',
            totalAmount: 420.5,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ],
        page: 1,
        size: 5,
        total: 1,
        totalPages: 1,
      },
    });
    mockGetUserLoyalty.mockResolvedValue({
      data: {
        user: { id: 7, username: 'Customer A', email: 'customera@example.com', status: 'ACTIVE' },
        account: {
          userId: 7,
          pointsBalance: 880,
          lifetimePoints: 1200,
          lifetimeSpend: 1540.0,
          tier: 'GOLD',
          tierMultiplier: 1.5,
          nextTier: 'PAW_VIP',
          spendToNextTier: 460,
        },
        ledger: { items: [], page: 0, size: 5, total: 0, totalPages: 0 },
      },
    });
    mockGetOrder.mockResolvedValue({
      data: {
        id: 9001,
        orderNo: 'ORD-9001',
        userId: 7,
        status: 'SHIPPED',
        totalAmount: 420.5,
        shippingAddress: 'Av. Reforma 123',
        trackingCarrierName: 'DHL Express',
        trackingNumber: 'DHL-99887766',
      },
    });
    mockGetOrderItems.mockResolvedValue({ data: [] });

    const messageApi = require('../components/ShopMessage').default as { success: jest.Mock };
    const successSpy = jest.spyOn(messageApi, 'success').mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={['/admin/support']}>
        <LanguageProvider>
          <SupportManagement />
        </LanguageProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(mockGetSessions).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: /Customer A/i }, { timeout: 6000 }));
    expect(await screen.findByText('ORD-9001')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Inspect order: ORD-9001/i }));
    const trackingPanel = await screen.findByTestId('support-order-detail-tracking');
    expect(trackingPanel).toHaveTextContent('DHL Express');
    expect(trackingPanel).toHaveTextContent('DHL-99887766');

    await userEvent.click(screen.getByRole('button', { name: /Copy Tracking/i }));
    await waitFor(() => {
      expect(mockCopyTextWithFallback).toHaveBeenCalledWith('DHL-99887766');
    });
    expect(successSpy).toHaveBeenCalledWith('Tracking number copied');

    await userEvent.click(screen.getByRole('button', { name: /Insert Tracking Update/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('support-order-detail-tracking')).not.toBeInTheDocument();
    });
    expect(successSpy).toHaveBeenCalledWith('Tracking update inserted into reply');

    const replyBox = screen.getByRole('textbox', { name: /Reply|Send|message/i }) as HTMLTextAreaElement;
    expect(replyBox.value).toContain('Order ORD-9001 shipped via DHL Express. Tracking number: DHL-99887766.');

    successSpy.mockRestore();
  });
});
