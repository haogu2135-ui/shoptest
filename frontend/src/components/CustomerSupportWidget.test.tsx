import fs from 'fs';
import path from 'path';

const readWidgetSource = () => fs.readFileSync(path.resolve(__dirname, 'CustomerSupportWidget.tsx'), 'utf8');
const readWidgetCss = () => fs.readFileSync(path.resolve(__dirname, 'CustomerSupportWidget.css'), 'utf8');

describe('CustomerSupportWidget reconnect cleanup source contracts', () => {
  it('keeps a visible loading and empty state while support sessions initialize', () => {
    const source = readWidgetSource();
    const css = readWidgetCss();
    const loadingCss = css.slice(css.indexOf('.customer-support-widget__loading'));
    const loadingStart = source.indexOf('className="customer-support-widget__loading"');
    const loadingTag = source.slice(source.lastIndexOf('<div', loadingStart), source.indexOf('>', loadingStart) + 1);

    expect(source).toContain('const [sessionLoading, setSessionLoading] = useState(false);');
    expect(source).toContain('setSessionLoading(true);');
    expect(source).toContain('setSessionLoading(false);');
    expect(loadingStart).toBeGreaterThan(-1);
    expect(loadingTag).toContain('role="status"');
    expect(loadingTag).toContain('aria-live="polite"');
    expect(loadingTag).toContain('aria-busy="true"');
    expect(loadingTag).toContain("aria-label={t('common.loading')}");
    expect(source).toContain('customer-support-widget__spinner');
    expect(source).toContain("{t('common.loading')}");
    expect(source).toContain('customer-support-widget__text');
    expect(source).toContain('className="customer-support-widget__emptyState"');
    expect(source).toContain('customer-support-widget__emptyDescription');
    expect(source).toContain('className="customer-support-widget__welcomeQuickReplies"');

    expect(loadingCss).toMatch(/\.customer-support-widget__loading\s*\{[\s\S]*?display:\s*inline-flex;[\s\S]*?align-items:\s*center;[\s\S]*?gap:\s*8px;[\s\S]*?font-size:\s*12px;/);
  });

  it('keeps order share dropdown and order detail modal above the open support panel', () => {
    const source = readWidgetSource();
    const css = readWidgetCss();
    const f3540Css = css.slice(css.indexOf('/* F3540'));

    expect(source).toContain('const SUPPORT_ORDER_OVERLAY_Z_INDEX = 10020;');
    expect(source).toContain('ShopSelect');
    expect(source).toContain('popupClassName="shop-mobile-popup-layer support-order-select-popup"');
    expect(source).toContain('popupZIndex={SUPPORT_ORDER_OVERLAY_Z_INDEX + 1}');
    expect(source).toContain('className="customer-support-widget__orderSelect"');
    expect(source).toContain('className="customer-support-widget__orderSelectLoading"');
    expect(source).toContain('emptyContent=');
    expect(source).toContain('rootClassName="customer-support-widget__orderModalRoot"');
    expect(source).toContain('ShopModal');
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).not.toContain('zIndex={SUPPORT_ORDER_OVERLAY_Z_INDEX}');

    expect(f3540Css).toMatch(/body \.support-order-select-popup\.shop-mobile-popup-layer(?:\.shop-select__popup)?[\s\S]*?z-index:\s*10021\s*!important;[\s\S]*?pointer-events:\s*auto\s*!important;/);
    expect(f3540Css).toMatch(/body \.support-order-select-popup(?:\.shop-select__popup)?[\s\S]*?left:\s*max\(8px,\s*env\(safe-area-inset-left,\s*0px\)\)\s*!important;[\s\S]*?right:\s*max\(8px,\s*env\(safe-area-inset-right,\s*0px\)\)\s*!important;/);
    expect(f3540Css).toMatch(/body \.customer-support-widget__orderModalRoot\s*\{[\s\S]*?z-index:\s*10020\s*!important;/);
    expect(f3540Css).toMatch(/body \.customer-support-widget__orderModalRoot \.shop-modal__mask\s*\{[\s\S]*?z-index:\s*10020\s*!important;/);
    expect(f3540Css).toMatch(/body \.customer-support-widget__orderModalRoot \.shop-modal__wrap\s*\{[\s\S]*?z-index:\s*10021\s*!important;/);
    expect(f3540Css).toMatch(/body \.customer-support-widget__orderModalRoot \.customer-support-widget__orderModal\.shop-modal__panel\s*\{[\s\S]*?z-index:\s*10022\s*!important;/);
  });

  it('keeps the mobile support dialog focus trapped without fighting nested overlays', () => {
    const source = readWidgetSource();

    expect(source).toContain('const SUPPORT_FOCUSABLE_SELECTOR = [');
    expect(source).toContain('const getFocusableSupportElements = (container: HTMLElement) =>');
    expect(source).toContain('const supportButtonRef = useRef<HTMLButtonElement | null>(null);');
    expect(source).toContain('const panelRef = useRef<HTMLDivElement | null>(null);');
    expect(source).toContain('const orderSelectOpenRef = useRef(false);');
    expect(source).toContain('const orderDetailOpenRef = useRef(false);');
    expect(source).toContain('if (!open || !isMobileViewport) return;');
    expect(source).toContain('document.addEventListener(\'focusin\', handleFocusIn);');
    expect(source).toContain('window.addEventListener(\'keydown\', handleTabKey);');
    expect(source).toContain('window.removeEventListener(\'keydown\', handleTabKey);');
    expect(source).toContain('if (event.key !== \'Tab\' || orderDetailOpenRef.current || orderSelectOpenRef.current) return;');
    expect(source).toContain('lastElement.focus({ preventScroll: true });');
    expect(source).toContain('firstElement.focus({ preventScroll: true });');
    expect(source).toContain('previousFocus.focus({ preventScroll: true });');
    expect(source).toContain('const supportButtonNode = supportButtonRef.current');
    expect(source).toContain('supportButtonNode?.focus({ preventScroll: true });');
    expect(source).toContain('aria-modal={isMobileViewport ? true : undefined}');
    expect(source).toContain('tabIndex={-1}');
  });

  it('uses the compact support sheet for mobile-nav and short landscape viewports', () => {
    const source = readWidgetSource();
    const css = readWidgetCss();
    const f2859Css = css.slice(css.indexOf('/* F2859'));

    expect(source).toContain('const SUPPORT_MOBILE_VIEWPORT_MAX_WIDTH = 780;');
    expect(source).toContain('const SUPPORT_SHORT_LANDSCAPE_MAX_WIDTH = 900;');
    expect(source).toContain('const SUPPORT_SHORT_LANDSCAPE_MAX_HEIGHT = 430;');
    expect(source).toContain('window.innerWidth <= SUPPORT_MOBILE_VIEWPORT_MAX_WIDTH');
    expect(source).toContain('window.innerWidth <= SUPPORT_SHORT_LANDSCAPE_MAX_WIDTH && window.innerHeight <= SUPPORT_SHORT_LANDSCAPE_MAX_HEIGHT');
    expect(source).toContain('const [isMobileViewport, setIsMobileViewport] = useState(isSupportMobileViewport);');
    expect(source).toContain('setIsMobileViewport(isSupportMobileViewport());');

    expect(f2859Css).toMatch(/@media \(max-width:\s*780px\), \(max-width:\s*900px\) and \(max-height:\s*430px\)\s*\{/);
    expect(f2859Css).toMatch(/\.customer-support-widget__backdrop\s*\{[\s\S]*?z-index:\s*2580\s*!important;[\s\S]*?display:\s*block;/);
    expect(f2859Css).toMatch(/\.customer-support-widget__panel\s*\{[\s\S]*?grid-template-rows:\s*auto auto minmax\(88px,\s*1fr\) minmax\(0,\s*auto\)\s*!important;[\s\S]*?overflow:\s*hidden\s*!important;/);
    expect(f2859Css).toMatch(/@supports \(height:\s*100dvh\)\s*\{[\s\S]*?height:\s*calc\(100dvh - 12px - env\(safe-area-inset-top,\s*0px\) - env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;/);
    expect(f2859Css).toMatch(/\.customer-support-widget__messages\s*\{[\s\S]*?min-height:\s*88px\s*!important;[\s\S]*?overflow-y:\s*auto\s*!important;/);
    expect(f2859Css).toMatch(/\.customer-support-widget__composer\s*\{[\s\S]*?max-height:\s*min\(48vh,\s*220px\);[\s\S]*?overflow-y:\s*auto\s*!important;/);
    expect(f2859Css).toMatch(/@media \(max-width:\s*900px\) and \(max-height:\s*430px\)\s*\{[\s\S]*?\.customer-support-widget__triage,[\s\S]*?\.customer-support-widget__quickReplies\s*\{[\s\S]*?display:\s*none\s*!important;/);
    expect(f2859Css).toMatch(/@media \(max-width:\s*900px\) and \(max-height:\s*360px\)\s*\{[\s\S]*?\.customer-support-widget__mobileStatus,[\s\S]*?\.customer-support-widget__workflowList\s*\{[\s\S]*?display:\s*none\s*!important;/);
    expect(f2859Css).toMatch(/@media \(max-width:\s*900px\) and \(max-height:\s*360px\)\s*\{[\s\S]*?\.customer-support-widget__composer\s*\{[\s\S]*?max-height:\s*min\(44vh,\s*132px\)\s*!important;/);
  });

  it('keeps mobile support panel width out of scrollbar-inclusive viewport units', () => {
    const css = readWidgetCss();
    const panelRules = Array.from(
      css.matchAll(/\.customer-support-widget__panel\s*\{(?<rules>[^}]*)\}/g),
      (match) => match.groups?.rules ?? '',
    );

    expect(panelRules.length).toBeGreaterThan(0);
    panelRules.forEach((rules) => {
      expect(rules).not.toMatch(/(?:width|max-width):\s*100vw\b/);
      expect(rules).not.toMatch(/width:\s*min\([^;]*,\s*100vw\)/);
    });
  });

  it('keeps websocket reconnect timers bounded and cleaned up on effect disposal', () => {
    const source = readWidgetSource();

    expect(source).toContain("import { useReconnectingWebSocket } from '../hooks/useReconnectingWebSocket';");
    expect(source).toContain('const socketRef = useReconnectingWebSocket({');
    expect(source).toContain("enabled: Boolean(open && token) && process.env.NODE_ENV !== 'test',");
    expect(source).toContain('connectionKey: token || \'\',');
    expect(source).toContain('createSocket: async () => {');
    expect(source).toContain('const ticketResponse = await supportApi.createWebSocketTicket();');
    expect(source).toContain('new WebSocket(supportWebSocketUrl(), supportWebSocketProtocols(ticketResponse.data.ticket))');
    expect(source).toContain('onReconnectExhausted: (attempts) => {');
    expect(source).toContain("announceAccessibleMessage(t('pages.support.connectFailed'), 'warning')");
    expect(source).toContain("reportNonBlockingError('CustomerSupportWidget.websocketReconnectExhausted', { attempts });");
    expect(source).not.toContain('supportWebSocketProtocols(token');
    expect(source).not.toContain('reconnectTimerRef');
    expect(source).not.toContain('reconnectAttemptRef');
    expect(source).not.toContain('const scheduleReconnect');
    expect(source).not.toContain('setTimeout(connect, 2500)');
  });

  it('closes the notification audio context on unmount', () => {
    const source = readWidgetSource().replace(/\r\n?/g, '\n');
    const cleanupStart = source.indexOf('useEffect(() => {\n    return () => {\n      const context = audioContextRef.current;');
    const cleanupEnd = source.indexOf('  const playTone = () => {', cleanupStart);
    const cleanupSource = source.slice(cleanupStart, cleanupEnd);

    expect(cleanupStart).toBeGreaterThan(-1);
    expect(cleanupEnd).toBeGreaterThan(cleanupStart);
    expect(cleanupSource).toContain('audioContextRef.current = null;');
    expect(cleanupSource).toContain("if (context && context.state !== 'closed') {");
    expect(cleanupSource).toContain('void context.close()');
    expect(cleanupSource).toContain("reportNonBlockingError('CustomerSupportWidget.closeAudioContext', error)");
    expect(cleanupSource).toContain('  }, []);');
  });

  it('routes websocket payloads through the guarded support parser', () => {
    const source = readWidgetSource();
    const socketStart = source.indexOf('const socketRef = useReconnectingWebSocket({');
    const messageHandlerStart = source.indexOf('onMessage: (event) => {', socketStart);
    const messageHandlerEnd = source.indexOf('    },', messageHandlerStart);
    const messageHandler = source.slice(messageHandlerStart, messageHandlerEnd);

    expect(source).toContain("import { parseSupportSocketPayload, supportChatConfig } from '../utils/supportChatConfig';");
    expect(messageHandlerStart).toBeGreaterThan(socketStart);
    expect(messageHandler).toContain('const payload = parseSupportSocketPayload(event.data);');
    expect(messageHandler).toContain("if (payload.type === 'ERROR') {");
    expect(messageHandler).toContain("announceAccessibleMessage(payload.message || t('pages.support.messageRejected'), 'warning')");
    expect(messageHandler).toContain("if (payload.type === 'MESSAGE') {");
    expect(source).not.toContain('JSON.parse(event.data)');
    expect(source).not.toContain('ws.onmessage');
  });

  it('keeps HTTP polling as a fallback after websocket reconnect exhaustion', () => {
    const source = readWidgetSource();
    const socketStart = source.indexOf('const socketRef = useReconnectingWebSocket({');
    const pollingEffectStart = source.indexOf('const pollSupportMessages = useCallback(async () => {', socketStart);
    const pollingEffectEnd = source.indexOf('useVisiblePolling({', pollingEffectStart);
    const pollingEffect = source.slice(pollingEffectStart, pollingEffectEnd);

    expect(socketStart).toBeGreaterThan(-1);
    expect(pollingEffectStart).toBeGreaterThan(socketStart);
    expect(pollingEffectEnd).toBeGreaterThan(pollingEffectStart);
    expect(source).toContain("if (process.env.NODE_ENV === 'test') return;");
    expect(source).toContain('useVisiblePolling({');
    expect(source).toContain('intervalMs: 10000');
    expect(source).toContain('run: pollSupportMessages');
    expect(source).toContain('runImmediately: false');
    expect(pollingEffect).toContain('const pollSessionId = sessionRef.current?.id;');
    expect(pollingEffect).toContain('const abortController = createApiAbortController();');
    expect(pollingEffect).toContain('supportApi.getMessages(pollSessionId, { afterId, limit: SUPPORT_MESSAGE_WINDOW, signal: abortController.signal })');
    expect(pollingEffect).toContain('supportApi.getGuestMessages(pollSessionId, guestContextForPoll.orderNo, guestContextForPoll.email');
    expect(pollingEffect).toContain("reportNonBlockingError('CustomerSupportWidget.pollMessages', error);");
    expect(pollingEffect).toContain('pollAbortRef.current?.abort();');
    expect(source).not.toContain('window.setInterval');
    expect(source).not.toContain('window.clearInterval');
  });

  it('keeps guest message polling bound to the latest guest context', () => {
    const source = readWidgetSource();
    const pollingEffectStart = source.indexOf('const pollSupportMessages = useCallback(async () => {');
    const pollingEffectEnd = source.indexOf('useVisiblePolling({', pollingEffectStart);
    const pollingEffect = source.slice(pollingEffectStart, pollingEffectEnd);

    expect(source).toContain('const activeGuestContextRef = useRef<GuestSupportContext | null>(null);');
    expect(source).toContain('activeGuestContextRef.current = activeGuestContext;');
    expect(pollingEffectStart).toBeGreaterThan(-1);
    expect(pollingEffectEnd).toBeGreaterThan(pollingEffectStart);
    expect(pollingEffect).toContain('const guestContextForPoll = activeGuestContextRef.current;');
    expect(pollingEffect).toContain('supportApi.getGuestMessages(pollSessionId, guestContextForPoll.orderNo, guestContextForPoll.email');
    expect(pollingEffect).toContain('activeGuestContextRef.current?.orderNo !== guestContextForPoll.orderNo');
    expect(pollingEffect).toContain('activeGuestContextRef.current?.email !== guestContextForPoll.email');
    expect(pollingEffect).toContain('supportApi.markGuestRead(pollSessionId, guestContextForPoll.orderNo, guestContextForPoll.email, { signal: abortController.signal })');
    expect(pollingEffect).toContain('sessionRef.current?.id !== pollSessionId');
  });

  it('guards customer support mutations and read-state requests by lifecycle', () => {
    const source = readWidgetSource();

    expect(source).toContain('const mutationRef = useRef(false);');
    expect(source).toContain('const mutationAbortRef = useRef<AbortController | null>(null);');
    expect(source).toContain('const mountedRef = useRef(true);');
    expect(source).toContain('const beginMutation = useCallback((): { signal: AbortSignal } | null => {');
    expect(source).toContain('mutationAbortRef.current?.abort();');
    expect(source).toContain('supportApi.sendMessage(text, activeSessionId, mutationOptions)');
    expect(source).toContain('supportApi.sendGuestMessage(text, guestContextForAction.orderNo, guestContextForAction.email, activeSessionId, mutationOptions)');
    expect(source).toContain('supportApi.closeSession(closingSession.id, mutationOptions)');
    expect(source).toContain('supportApi.markRead(pollSessionId, { signal: abortController.signal })');
    expect(source).toContain('supportApi.markGuestRead(pollSessionId, guestContextForPoll.orderNo, guestContextForPoll.email, { signal: abortController.signal })');
    expect(source).toContain('disabled={conversationUnavailable || mutationPending');
  });

  it('only scrolls support messages for actual conversation cursor changes', () => {
    const source = readWidgetSource();
    const scrollEffectStart = source.indexOf('useEffect(() => {\n    if (!open) return;\n    listRef.current?.scrollTo');
    const scrollEffectEnd = source.indexOf('  }, [activeSessionId, latestSupportMessageId, open, supportMessageCount]);', scrollEffectStart);
    const scrollEffect = source.slice(scrollEffectStart, scrollEffectEnd);

    expect(source).toContain('const supportMessageCount = messages.length;');
    expect(source).toContain('const latestSupportMessageId = useMemo(() => newestSupportMessageId(messages), [messages]);');
    expect(scrollEffectStart).toBeGreaterThan(-1);
    expect(scrollEffect).toContain('if (!open) return;');
    expect(scrollEffect).toContain("listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });");
    expect(source).not.toContain('}, [messages, open]);');
  });

  it('keeps guest login CTA clickable, closes overlays on navigation, and formats payment methods', () => {
    const source = readWidgetSource();

    expect(source).toContain("import { buildLoginUrlFromWindow } from '../utils/authRedirect';");
    expect(source).toContain("import { paymentMethodLabel } from '../utils/paymentMethods';");
    expect(source).toContain('const routerNavigate = useNavigate();');
    expect(source).toContain('const navigate = useCallback((path: string) => {');
    expect(source).toContain('closeOrderDetail();');
    expect(source).toContain('setOrderSelectOpen(false);');
    expect(source).toContain('setOpen(false);');
    expect(source).toContain('routerNavigate(path);');
    expect(source).toContain('if (!canSendSupportMessage) {\n      navigate(buildLoginUrlFromWindow());');
    expect(source).toContain('disabled={conversationUnavailable || mutationPending || sending || (canSendSupportMessage && (messageTooLong || messageLength === 0))}');
    expect(source).toContain("onClick={() => navigate('/track-order')}");
    expect(source).toContain("onClick={() => navigate('/products')}");
    expect(source).toContain("onClick={() => navigate('/coupons')}");
    expect(source).toContain('paymentMethodLabel(order.paymentMethod, t)');
    expect(source).toContain('paymentMethodLabel(detailOrder.paymentMethod, t)');
    expect(source).not.toContain('<ShopTag>{order.paymentMethod}</ShopTag>');
    expect(source).not.toContain('<ShopTag>{detailOrder.paymentMethod}</ShopTag>');
  });

  it('runs catch-up polling on WebSocket reconnect and falls back to REST if socket.send throws', () => {
    const source = readWidgetSource();

    expect(source).toContain('const hasOpenedSocketRef = useRef(false);');
    expect(source).toContain('const shouldSyncOnSocketOpenRef = useRef(false);');
    expect(source).toContain('const pollSupportMessagesRef = useRef<() => Promise<void>>(async () => undefined);');
    expect(source).toContain('pollSupportMessagesRef.current = pollSupportMessages;');
    expect(source).toContain('if (shouldCatchUp && sessionRef.current?.id) {');
    expect(source).toContain('void pollSupportMessagesRef.current();');
    expect(source.match(/catch \(_wsError\) \{\s*setConnected\(false\);/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('keeps message history spacious, pins textarea + Send below collapsible assist tools, and prevents label clipping', () => {
    const source = readWidgetSource();
    const css = readWidgetCss();

    expect(source).toContain('data-support-assist-drawer="true"');
    expect(source).toContain('data-support-input-dock="true"');
    expect(source.indexOf('data-support-assist-drawer="true"')).toBeLessThan(source.indexOf('data-support-input-dock="true"'));
    expect(css).toMatch(/@media \(min-width:\s*781px\)\s*\{[\s\S]*?\.customer-support-widget__messages\s*\{[\s\S]*?min-height:\s*200px;/);
    expect(css).toMatch(/\.customer-support-widget__assistStatus[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?overflow:\s*visible\s*!important;/);
    expect(css).toMatch(/\.customer-support-widget__welcomeQuickReplies button[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?overflow-wrap:\s*anywhere;/);
  });

  it('guards Close Session with ShopPopconfirm and yields Escape/Tab/focusin to active nested focus traps', () => {
    const source = readWidgetSource();
    const css = readWidgetCss();

    expect(source).toContain("import ShopPopconfirm from './ShopPopconfirm';");
    expect(source).toContain("import { hasActiveFocusTrap } from '../utils/focusTrap';");
    expect(source).toContain('<ShopPopconfirm');
    expect(source).toContain("title={t('pages.support.closeSessionConfirmTitle')}");
    expect(source).toContain("description={t('pages.support.closeSessionConfirmDesc')}");
    expect(source).toContain('rootClassName="customer-support-widget__closeConfirm"');
    expect(source).toContain('onConfirm={closeSession}');
    expect(source).not.toContain('onClick={closeSession}');
    expect(source).toContain('if (event.key !== \'Escape\' || event.defaultPrevented || hasActiveFocusTrap()) return;');
    expect(source).toContain('if (hasActiveFocusTrap()) return;');
    expect(css).toMatch(/body \.customer-support-widget__closeConfirm\.shop-popconfirm\s*\{\s*z-index:\s*10030\s*!important;\s*\}/);
  });

  it('includes DELIVERED in SUPPORT_ORDER_STATUS_KEYS for localized order cards', () => {
    const source = readWidgetSource();
    expect(source).toMatch(/SUPPORT_ORDER_STATUS_KEYS\s*=\s*new Set\(\[[\s\S]*?'DELIVERED'/);
  });
});
