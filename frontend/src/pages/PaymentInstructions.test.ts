import fs from 'fs';
import path from 'path';

const pageSource = [
  fs.readFileSync(path.join(__dirname, 'PaymentInstructions.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'paymentInstructionsPanels.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'paymentInstructionsStickyBars.tsx'), 'utf8'),
].join('\n');
const pageShellSource = fs.readFileSync(path.join(__dirname, 'PaymentInstructions.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'PaymentInstructions.css'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '../App.tsx'), 'utf8');
const checkoutSource = fs.readFileSync(path.join(__dirname, 'Checkout.tsx'), 'utf8');
const orderTrackingPanelsSource = fs.readFileSync(path.join(__dirname, 'orderTrackingPanels.tsx'), 'utf8');
const mobileAppCssSource = fs.readFileSync(path.join(__dirname, '../mobile-app.css'), 'utf8');

describe('PaymentInstructions step readability guards', () => {
  it('keeps current payment detail loading guarded against stale route responses', () => {
    const effectStart = pageSource.indexOf('let disposed = false;');
    const effectSource = pageSource.slice(effectStart, pageSource.indexOf('const channel =', effectStart));

    expect(effectStart).toBeGreaterThanOrEqual(0);
    expect(appSource).toContain("const PaymentInstructions = lazy(() => import('./pages/PaymentInstructions'));");
    expect(appSource).toContain('<Route path="payment/:orderNo" element={<PaymentInstructions />} />');
    expect(effectSource).toContain('let disposed = false;');
    expect(effectSource).toContain('verifyRequestSeqRef.current');
    expect(effectSource).toContain('if (disposed || verifyRequestSeqRef.current !== requestSeq) return;');
    expect(effectSource).toContain('if (disposed || abortController.signal.aborted || verifyRequestSeqRef.current !== requestSeq) return;');
    expect(effectSource).toContain('setOrder(nextOrder);');
    expect(effectSource).toContain('setPayment(paymentResponse.data)');
    expect(effectSource).toContain('responseStatus === 404');
    expect(effectSource).toContain("nextOrder.status === 'PENDING_PAYMENT'");
    expect(effectSource).toContain('paymentApi.create');
    expect(effectSource).toContain('PaymentInstructions.createPendingPayment');
    expect(effectSource).toContain('setPayment(null)');
    expect(effectSource).toContain('setVerifying(false)');
    expect(effectSource).toContain('disposed = true;');
    expect(pageSource).not.toContain('const Payment: React.FC');
  });

  it('announces payment verification loading as a busy status region', () => {
    // Keep a11y on a native wrapper: Ant Design Spin props are not typed for role/aria-*.
    expect(pageSource).toContain('role="status"');
    expect(pageSource).toContain('aria-live="polite"');
    expect(pageSource).toContain('aria-busy={verifying}');
    expect(pageSource).toContain("aria-label={verifying ? t('common.loading') : undefined}");
    expect(pageSource).toContain('payment-instructions-page__spinnerOverlay');
    expect(pageSource).toContain('payment-instructions-page__spinner');
    const statusRegionStart = pageSource.indexOf('role="status"');
    const spinStart = pageSource.indexOf('payment-instructions-page__spinnerOverlay');
    expect(statusRegionStart).toBeGreaterThan(-1);
    expect(spinStart).toBeGreaterThan(statusRegionStart);
  });



  it('treats RECONCILE_REQUIRED as review-only and hides open-payment actions', () => {
    expect(pageSource).toContain("const isReconcileRequired = paymentStatus === 'RECONCILE_REQUIRED'");
    expect(pageSource).toContain('!isRefunded && !isRefunding && !isReconcileRequired');
    expect(pageSource).toContain('isExpiredOrFailed && !isPaid && !isRefunded && !isRefunding && !isReconcileRequired');
    expect(pageSource).toContain("t('pages.checkout.paymentRecoveryReconcileRequired')");
    expect(pageSource).toContain("t('pages.checkout.paymentRecoveryNextReconcileRequired')");
    expect(pageSource).toContain("announceAccessibleMessage(t('pages.profile.paymentReturnReconcileRequired'), 'warning')");
    expect(pageSource).toContain('!isPaid && !isRefunded && !isRefunding && !isReconcileRequired && !isFailed && payment?.paymentUrl && !recovery.isExpired');
    expect(pageSource).toContain('payment?.paymentUrl && !isReconcileRequired');
    expect(pageSource).toContain('role="alert"');
    expect(pageSource).toContain('aria-live="assertive"');
  });

  it('keeps refunded and refunding payment states distinct from paid recovery', () => {
    expect(pageSource).toContain("paymentStatus === 'REFUNDED'");
    expect(pageSource).toContain("paymentStatus === 'REFUNDING'");
    expect(pageSource).toContain("t('pages.profile.paymentRefundedTitle')");
    expect(pageSource).toContain("t('pages.profile.paymentRefundingTitle')");
    expect(pageSource).not.toContain("paidOrderStatuses = new Set(['PENDING_SHIPMENT', 'SHIPPED', 'COMPLETED', 'RETURN_REQUESTED', 'RETURN_APPROVED', 'RETURN_SHIPPED', 'REFUNDED'])");
    expect(pageSource).toContain("process.env.NODE_ENV !== 'test'");
  });

  it('keeps commercial payment recovery actions and status polling', () => {
    expect(pageSource).toContain("t('pages.paymentInstructions.openPayment')");
    expect(pageSource).toContain("t('pages.paymentInstructions.refreshStatus')");
    expect(pageSource).toContain('getPaymentRecoveryState(payment)');
    expect(pageSource).toContain('paymentApi.sync');
    expect(pageSource).toContain('paymentApi.getLatestByOrder(order.id');
    expect(pageSource).toContain('payment?.id && syncWithProvider');
    expect(pageSource).toContain('const refreshPaymentStatus = useCallback(async (syncWithProvider = false)');
    expect(pageSource).toContain('PAYMENT_STATUS_POLL_MS');
    expect(pageSource).toContain('useVisiblePolling({');
    expect(pageSource).toContain('intervalMs: PAYMENT_STATUS_POLL_MS');
    expect(pageSource).toContain('run: refreshPaymentStatus');
    expect(pageSource).toContain('refreshPaymentStatus(true)');
    expect(pageSource).toContain('runImmediately: false');
    expect(pageSource).toContain('ShopBreadcrumb');
    expect(pageSource).toContain('payment-instructions-page__status--');
  });


  it('scopes the circular badge style to the numeric marker only', () => {
    expect(pageSource).toContain('className="payment-instructions-page__stepNumber"');
    expect(pageSource).not.toContain('<span aria-hidden="true">{index + 1}</span>');

    expect(cssSource).toContain('.payment-instructions-page__stepNumber');
    expect(cssSource).not.toContain('.payment-instructions-page__step > span');
    expect(cssSource).toMatch(/\.payment-instructions-page__stepNumber\s*\{[\s\S]*?width:\s*28px;[\s\S]*?height:\s*28px;[\s\S]*?border-radius:\s*50%;/);
  });

  it('keeps step instruction text in the text column instead of the badge', () => {
    const textRuleMatch = cssSource.match(/\.payment-instructions-page__step \.payment-instructions-page__text\s*\{([\s\S]*?)\}/);

    expect(textRuleMatch).not.toBeNull();
    expect(textRuleMatch?.[1]).toMatch(/display:\s*block;/);
    expect(textRuleMatch?.[1]).toMatch(/width:\s*100%;/);
    expect(textRuleMatch?.[1]).toMatch(/white-space:\s*normal;/);
    expect(textRuleMatch?.[1]).not.toMatch(/width:\s*28px/);
    expect(textRuleMatch?.[1]).not.toMatch(/height:\s*28px/);
    expect(textRuleMatch?.[1]).not.toMatch(/border-radius:\s*50%/);
  });

  it('keeps narrow mobile payment sticky actions inside the viewport', () => {
    const mobileStickyCss = cssSource.slice(cssSource.indexOf('@media (max-width: 780px)'));

    expect(mobileStickyCss).toContain('padding-bottom: calc(168px + env(safe-area-inset-bottom, 0px));');
    expect(mobileStickyCss).toMatch(/\.payment-instructions-page__stickyBar\s*\{[\s\S]*?bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\) \+ 10px\);[\s\S]*?flex-wrap:\s*wrap;[\s\S]*?align-items:\s*stretch;/);
    expect(mobileStickyCss).toMatch(/body\.shop-mobile-app \.payment-instructions-page__stickyBar\s*\{[\s\S]*?bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\)\);/);
    expect(mobileStickyCss).toMatch(/\.payment-instructions-page__stickyMeta\s*\{[\s\S]*?flex:\s*1 1 100%;/);
    expect(mobileStickyCss).toMatch(/\.payment-instructions-page__stickyActions\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/);
    expect(mobileStickyCss).toMatch(/\.payment-instructions-page__stickyActions \.ant-btn,[\s\S]*?\.payment-instructions-page__stickyActions \.ant-btn-primary\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;[\s\S]*?white-space:\s*normal;[\s\S]*?overflow-wrap:\s*anywhere;/);
  });

  it('keeps APP payment instructions next steps content-sized above the native bottom rail', () => {
    const closureStart = mobileAppCssSource.indexOf('UI-20260607-56: PaymentInstructions APP next steps must size to content');
    const closureCss = mobileAppCssSource.slice(closureStart);
    const stepRule = closureCss.match(/\.payment-instructions-page__step,[\s\S]*?\{([\s\S]*?)\}/)?.[1] || '';

    expect(appSource).toContain("location.pathname.startsWith('/payment/') ? 'shop-app-shell--payment-instructions' : ''");
    expect(closureStart).toBeGreaterThanOrEqual(0);
    expect(closureCss).toContain('@media (max-width: 860px)');
    expect(closureCss).toMatch(/\.shop-app-shell--payment-instructions \.payment-instructions-page,[\s\S]*?:has\(\.payment-instructions-page\) \.payment-instructions-page\s*\{[\s\S]*?padding-bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\) \+ 172px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;[\s\S]*?scroll-padding-bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\) \+ 132px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;/);
    expect(closureCss).toMatch(/\.payment-instructions-page__steps\s*\{[\s\S]*?min-height:\s*0\s*!important;[\s\S]*?height:\s*auto\s*!important;[\s\S]*?max-height:\s*none\s*!important;[\s\S]*?overflow:\s*visible\s*!important;/);
    expect(stepRule).toContain('grid-template-columns: 34px minmax(0, 1fr) !important;');
    expect(stepRule).toContain('height: auto !important;');
    expect(stepRule).toContain('overflow: visible !important;');
    expect(closureCss).toMatch(/\.payment-instructions-page__actions\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;[\s\S]*?padding-bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\) \+ 18px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;/);
    expect(closureCss).toMatch(/\.payment-instructions-page__actions \.ant-btn-primary\s*\{[\s\S]*?background:\s*#124734\s*!important;[\s\S]*?color:\s*#ffffff\s*!important;[\s\S]*?-webkit-text-fill-color:\s*#ffffff\s*!important;/);
    expect(closureCss).toMatch(/@media \(max-width:\s*380px\)[\s\S]*?\.payment-instructions-page__actions[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;/);
  });


  it('keeps guest email recovery gate for payment verify without stored context', () => {
    expect(pageSource).toContain('manualGuestEmail');
    expect(pageSource).toContain('applyGuestEmailForVerify');
    expect(pageSource).toContain('data-payment-guest-email-gate="true"');
    expect(pageSource).toContain('payment-instructions-page__guestEmailGate');
    expect(pageSource).toContain("t('pages.paymentInstructions.guestEmailRequiredTitle')");
    expect(pageSource).toContain("t('pages.paymentInstructions.guestEmailRequiredText')");
    expect(pageSource).toContain("t('pages.paymentInstructions.guestEmailInvalid')");
    expect(pageSource).toContain("t('pages.paymentInstructions.guestEmailLabel')");
    expect(pageSource).toContain("t('pages.paymentInstructions.guestEmailSubmit')");
    expect(pageSource).toContain('saveGuestSupportContext');
    expect(pageSource).toContain('setReloadToken((value) => value + 1)');
    expect(cssSource).toContain('.payment-instructions-page__guestEmailGate');
    expect(cssSource).toContain('.payment-instructions-page__guestEmailForm');
    expect(cssSource).toMatch(/payment-instructions-page__guestEmailForm[\s\S]*?min-height:\s*44px/);
  });

  it('keeps guest email controls inside the mobile payment card', () => {
    const mobileGuestEmailCss = cssSource.slice(cssSource.lastIndexOf('@media (max-width: 560px)'));

    expect(mobileGuestEmailCss).toMatch(/\.payment-instructions-page__guestEmailForm\s*\{[\s\S]*?flex-direction:\s*column;[\s\S]*?width:\s*100%\s*!important;/);
    expect(mobileGuestEmailCss).toMatch(/\.payment-instructions-page__guestEmailGate\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;/);
    expect(mobileGuestEmailCss).toMatch(/\.payment-instructions-page__guestEmailForm > \.shop-input,[\s\S]*?\.payment-instructions-page__guestEmailForm > \.ant-btn\s*\{[\s\S]*?min-width:\s*0\s*!important;[\s\S]*?max-width:\s*100%\s*!important;/);
    expect(mobileGuestEmailCss).toMatch(/\.payment-instructions-page__guestEmailForm > \.shop-input,[\s\S]*?\.payment-instructions-page__guestEmailForm > \.ant-btn\s*\{[\s\S]*?width:\s*100%\s*!important;[\s\S]*?flex:\s*0 1 auto\s*!important;/);
    expect(mobileGuestEmailCss).toMatch(/\.payment-instructions-page__guestEmailForm > \.shop-input \.shop-input__shell,[\s\S]*?\.payment-instructions-page__guestEmailForm > \.ant-btn\s*\{[\s\S]*?border-radius:\s*10px\s*!important;/);
  });

  it('keeps guest email out of internal payment-instructions URLs', () => {
    const expectedPath = 'navigate(`/payment/${encodeURIComponent(String(createdOrder.orderNo || createdOrder.id))}`)';
    expect(checkoutSource).toContain(expectedPath);
    expect(orderTrackingPanelsSource).toContain('navigate(`/payment/${encodeURIComponent(String(order.orderNo || order.id))}`)');
    expect(checkoutSource).not.toContain('guestEmail=${encodeURIComponent(guestPaymentEmail)}');
    expect(orderTrackingPanelsSource).not.toContain('const emailQuery =');
    expect(orderTrackingPanelsSource).not.toContain('?guestEmail=');
    // Legacy return links remain readable but are removed from the address bar immediately.
    expect(pageShellSource).toContain('sanitized.delete(\'guestEmail\')');
    expect(pageShellSource).toContain('sanitized.delete(\'email\')');
  });

  it('paginates authenticated order lookups beyond the first 20 orders and avoids nested main landmarks', () => {
    expect(pageShellSource).toContain('orderApi.getMineByOrderNo');
    expect(pageShellSource).toContain('orderApi.getMinePage');
    expect(pageShellSource).toContain('PAYMENT_ORDER_LOOKUP_MAX_PAGES');
    expect(pageShellSource).toContain('<div className="payment-instructions-page">');
    expect(pageShellSource).not.toContain('<main className="payment-instructions-page">');
  });

  it('localizes payment channel and status labels instead of showing raw backend enums', () => {
    expect(pageShellSource).toContain("import { paymentMethodLabel } from '../utils/paymentMethods';");
    expect(pageShellSource).toContain('paymentMethodLabel(normalizedChannel, t)');
    expect(pageShellSource).toContain('findChannelCurrency(paymentChannels, normalizedChannel)');
    expect(pageShellSource).toContain('const paymentStatusLabel = paymentStatus && KNOWN_PAYMENT_STATUS_KEYS.has(paymentStatus)');
    expect(pageShellSource).toContain('paymentStatusLabel={paymentStatusLabel}');
    expect(pageSource).toContain("{paymentStatusLabel || paymentStatus || t('pages.paymentInstructions.pendingTitle')}");
  });

  it('does not reload the global payment channel catalogue when only the order number changes', () => {
    const channelEffectStart = pageShellSource.indexOf('Payment responses already carry the currency');
    const channelEffect = pageShellSource.slice(channelEffectStart, pageShellSource.indexOf('  useEffect(() => {', channelEffectStart + 1));

    expect(channelEffectStart).toBeGreaterThanOrEqual(0);
    expect(channelEffect).not.toContain('normalizedOrderNo');
    expect(channelEffect).toContain('order?.paymentMethod');
    expect(channelEffect).toContain('payment?.currency');
  });

  it('treats CANCELLED orders as terminal, stops polling, hides open-payment CTA, and formats timestamps safely', () => {
    expect(pageShellSource).toContain("const isCancelled = orderStatusCode === 'CANCELLED' || paymentStatus === 'CANCELLED';");
    expect(pageShellSource).toContain('const isExpiredOrFailed = recovery.isExpired || isFailed || isCancelled;');
    expect(pageShellSource).toContain('&& !isCancelled');
    expect(pageShellSource).toContain('if (isCancelled || isExpiredOrFailed) {');
    expect(pageSource).toContain('!recovery.isExpired && !isCancelled');
    expect(pageShellSource).toContain("import { formatSafeDateTime } from '../utils/dateFormat';");
    expect(pageShellSource).toContain("formatSafeDateTime(payment.refundedAt, dateLocale, '')");
    expect(pageShellSource).not.toContain('new Date(payment.refundedAt).toLocaleString');
  });

  it('includes live expiry countdown timer and one-click copy order number button', () => {
    expect(pageShellSource).toContain('export const formatPaymentCountdown');
    expect(pageShellSource).toContain('window.setInterval');
    expect(pageShellSource).toContain('window.clearInterval(timerId)');
    expect(pageShellSource).toContain('copyOrderNo');
    expect(pageShellSource).toContain('navigator.clipboard?.writeText');
    expect(pageSource).toContain('data-payment-copy-order-no="true"');
    expect(pageSource).toContain('data-payment-countdown="active"');
    expect(pageSource).toContain('data-payment-countdown="expired"');
    expect(cssSource).toContain('.payment-instructions-page__countdown');
    expect(cssSource).toContain('.payment-instructions-page__copyBtn');
  });

  it('provides print-friendly voucher CTA and @media print rules', () => {
    expect(pageShellSource).toContain("t('pages.paymentInstructions.printVoucher')");
    expect(pageShellSource).toContain('data-payment-print-voucher="true"');
    expect(pageShellSource).toContain('window.print()');
    expect(cssSource).toContain('@media print');
    expect(cssSource).toContain('.payment-instructions-page__voucherToolbar');
  });

});
