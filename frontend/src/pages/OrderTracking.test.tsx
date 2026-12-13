import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import OrderTracking, { ORDER_TRACKING_AUTO_REFRESH_MS, shouldAutoRefreshTrackedOrder } from './OrderTracking';
import { getTrackingStep, resolveOrderTrackingAssurancePlanDescriptor, resolveOrderTrackingNextActionDescriptor } from './orderTrackingHelpers';
import type { OrderCustomer } from '../types';
import { orderApi, paymentApi } from '../api';
import { navigateToCommercialPaymentUrl } from '../utils/paymentRecovery';

const readOrderTrackingPage = () => fs.readFileSync(path.resolve(__dirname, 'OrderTracking.tsx'), 'utf8');
const readOrderTrackingSource = () => [
  readOrderTrackingPage(),
  fs.readFileSync(path.resolve(__dirname, 'orderTrackingHelpers.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'orderTrackingPanels.tsx'), 'utf8'),
].join('\n');
const readOrderTrackingCss = () => fs.readFileSync(path.resolve(__dirname, 'OrderTracking.css'), 'utf8');
const readProfileSource = () => [
  fs.readFileSync(path.resolve(__dirname, 'Profile.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'profileReturnModals.tsx'), 'utf8'),
].join('\n');

jest.mock('../api', () => ({
  cartApi: { addItem: jest.fn() },
  createApiAbortController: () => new globalThis.AbortController(),
  orderApi: {
    cancel: jest.fn(),
    cancelPending: jest.fn(),
    cancelOrder: jest.fn(),
    cancelGuestOrder: jest.fn(),
    cancelReturn: jest.fn(),
    claimGuestOrder: jest.fn(),
    confirm: jest.fn(),
    fetchGuestReturnImageBlob: jest.fn(),
    fetchReturnImageBlob: jest.fn(),
    getTimeline: jest.fn(),
    previewGuestReturn: jest.fn(),
    previewReorder: jest.fn(),
    previewReturn: jest.fn(),
    reorder: jest.fn(),
    requestReturn: jest.fn(),
    returnOrder: jest.fn(),
    submitReturnShipment: jest.fn(),
    track: jest.fn(),
    updateGuestInvoice: jest.fn(),
    updateGuestShippingAddress: jest.fn(),
    updateInvoice: jest.fn(),
    updatePaymentMethod: jest.fn(),
    updateShippingAddress: jest.fn(),
    uploadGuestReturnImage: jest.fn(),
    uploadReturnImage: jest.fn(),
  },
  paymentApi: {
    create: jest.fn(),
    getByOrder: jest.fn(),
    getChannels: jest.fn(),
    syncByOrder: jest.fn(),
    syncGuestOrderPayment: jest.fn(),
  },
  productApi: {
    getByIds: jest.fn(),
  },
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    returnWindowDays: 14,
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../i18n', () => {
  const labels: Record<string, string> = {
    'common.amount': 'Amount',
    'common.cancel': 'Cancel',
    'common.close': 'Close',
    'common.login': 'Log in',
    'common.status': 'Status',
    'common.unknown': 'Unknown',
    'pages.auth.emailInvalid': 'Invalid email',
    'pages.checkout.address': 'Address',
    'pages.checkout.paidTitle': 'Paid',
    'pages.checkout.paymentMethod': 'Payment method',
    'pages.checkout.paymentRecoveryNextPaid': 'Payment received.',
    'pages.checkout.paymentRecoveryNextRetry': 'Try payment again.',
    'pages.checkout.paymentRecoveryPending': 'Payment pending',
    'pages.checkout.paymentUnavailable': 'Payment unavailable',
    'pages.orderTracking.accountDetailsText': 'Log in for details.',
    'pages.orderTracking.accountDetailsTitle': 'Log in for full order details',
    'pages.orderTracking.accountOrderText': 'Log in to continue.',
    'pages.orderTracking.accountOrderTitle': 'Account order found',
    'pages.orderTracking.assuranceActiveTitle': 'Keep this order moving',
    'pages.orderTracking.assuranceDeliveredText': '{count} item(s) were delivered.',
    'pages.orderTracking.assuranceDeliveredTitle': 'Ready for reorder or support',
    'pages.orderTracking.assuranceEyebrow': 'Order assurance',
    'pages.orderTracking.assuranceItems': '{count} item(s)',
    'pages.orderTracking.assurancePreparingText': '{count} item(s) are recorded.',
    'pages.orderTracking.assuranceShippedText': '{count} item(s) are on the way.',
    'pages.orderTracking.assuranceSupportReady': 'Support ready',
    'pages.orderTracking.assuranceTitle': 'Next best order action',
    'pages.orderTracking.assuranceTrackingPending': 'Tracking pending',
    'pages.orderTracking.assuranceTrackingReady': 'Tracking ready',
    'pages.orderTracking.carrier': 'Carrier',
    'pages.orderTracking.confidenceDeliveryPreparing': 'Preparing parcel.',
    'pages.orderTracking.confidenceDeliveryTitle': 'Delivery visibility',
    'pages.orderTracking.confidenceDeliveryTracked': 'Tracking available.',
    'pages.orderTracking.confidenceSupportText': 'Support can review this order.',
    'pages.orderTracking.confidenceSupportTitle': 'Support is ready',
    'pages.orderTracking.createdAt': 'Created at',
    'pages.orderTracking.email': 'Checkout email',
    'pages.orderTracking.emailPlaceholder': 'name@example.com',
    'pages.orderTracking.emailRequired': 'Enter the checkout email',
    'pages.orderTracking.empty': 'Enter an order number and checkout email.',
    'pages.orderTracking.journeyEyebrow': 'Delivery confidence',
    'pages.orderTracking.journeyNoTracking': 'Tracking will appear after handoff.',
    'pages.orderTracking.journeyTitle': 'Where your order is now',
    'pages.orderTracking.journeyWithTracking': 'Tracking {number} is available.',
    'pages.orderTracking.logistics': 'Logistics',
    'pages.orderTracking.nextDeliveredText': 'Delivered.',
    'pages.orderTracking.nextDeliveredTitle': 'Delivered',
    'pages.orderTracking.nextPayText': 'Complete payment.',
    'pages.orderTracking.nextPayTitle': 'Payment still needed',
    'pages.orderTracking.nextPrepareText': 'Tracking will appear once the parcel leaves.',
    'pages.orderTracking.nextPrepareTitle': 'Warehouse preparing',
    'pages.orderTracking.nextSupportText': 'Contact support if unusual.',
    'pages.orderTracking.nextSupportTitle': 'Need a status check?',
    'pages.orderTracking.nextTrackText': 'Use tracking number {number}.',
    'pages.orderTracking.nextTrackTitle': 'Track the carrier',
    'pages.orderTracking.notFound': 'Order not found',
    'pages.orderTracking.notShipped': 'Not shipped yet',
    'pages.orderTracking.orderNo': 'Order number',
    'pages.orderTracking.orderNoPlaceholder': 'SO202605',
    'pages.orderTracking.orderNoRequired': 'Enter the order number',
    'pages.orderTracking.search': 'Track order',
    'pages.orderTracking.shopAgain': 'Shop again',
    'pages.orderTracking.stepDelivered': 'Delivered',
    'pages.orderTracking.stepInTransit': 'In transit',
    'pages.orderTracking.stepPaid': 'Order placed',
    'pages.orderTracking.stepPreparing': 'Preparing',
    'pages.orderTracking.submitReturnTracking': 'Submit return tracking',
    'pages.orderTracking.summary': 'Order summary',
    'pages.orderTracking.title': 'Track order',
    'pages.orderTracking.trackingFailed': 'Failed to query logistics',
    'pages.orderTracking.trackingNumber': 'Tracking number',
    'pages.orderTracking.writeItemReview': 'Write item review',
    'pages.orderTracking.writeReviewCta': 'Write a review',
    'pages.payment.failed': 'Payment failed',
    'pages.profile.cancelOrder': 'Cancel order',
    'pages.profile.confirmReceipt': 'Confirm receipt',
    'pages.profile.contactSupport': 'Contact support',
    'pages.profile.continuePay': 'Continue payment',
    'pages.profile.customerNote': 'Order Note',
    'pages.profile.nextCancelledText': 'This order is closed. Browse products to place a new order.',
    'pages.profile.nextCancelledTitle': 'Order cancelled',
    'pages.profile.nextRefundText': 'We will complete the refund after the returned parcel is received.',
    'pages.profile.nextRefundTitle': 'Refund in progress',
    'pages.profile.nextReturnReviewText': 'Customer service is checking your request before approving the return.',
    'pages.profile.nextReturnReviewTitle': 'Return under review',
    'pages.profile.nextReturnShipText': 'Ship the item back and submit the return tracking number here.',
    'pages.profile.nextReturnShipTitle': 'Send the return parcel',
    'pages.profile.nextReturnedText': 'The return has been received. Refund details will appear when completed.',
    'pages.profile.nextReturnedTitle': 'After-sales complete',
    'pages.profile.nextReturnedWithRefundText': 'Refund completed on {date}.',
    'pages.profile.noOrderItems': 'No order items',
    'pages.profile.orderItems': 'Order items',
    'pages.profile.printReceipt': 'Print receipt',
    'pages.orderInvoice.returnWindowBadge': 'Return window: {days} days',
    'pages.profile.productFallback': 'Product #{id}',
    'pages.profile.reorder': 'Buy again',
    'pages.profile.reordered': 'Added {count} items to cart',
    'pages.profile.reorderPartial': 'Added {count} available items to cart',
    'pages.profile.reorderNothingAdded': 'No items from this order could be added to your cart right now.',
    'pages.profile.reorderFailed': 'No order items could be added',
    'pages.profile.refundedAt': 'Refunded at',
    'pages.profile.returnApprovedAt': 'Return approved at',
    'pages.profile.returnDeadline': 'Return deadline',
    'pages.profile.returnOrder': 'Return order',
    'pages.profile.returnReason': 'Return reason',
    'pages.profile.returnReasonPlaceholder': 'Tell us why you are returning this item',
    'pages.profile.returnRejectedAt': 'Return rejected at',
    'pages.profile.returnRequestedAt': 'Return requested at',
    'pages.profile.returnShipmentSubmitted': 'Return shipment submitted',
    'pages.profile.returnShippedAt': 'Return shipped at',
    'pages.profile.returnTracking': 'Return tracking',
    'pages.profile.returnTrackingPlaceholder': 'Enter return tracking number',
    'pages.profile.returnedAt': 'Return received at',
    'pages.profile.submitReturnShipment': 'Submit return shipment',
    'status.CANCELLED': 'Cancelled',
    'status.COMPLETED': 'Completed',
    'status.DELIVERED': 'Delivered',
    'status.PENDING_SHIPMENT': 'Pending shipment',
    'status.REFUNDED': 'Refunded',
    'status.RETURN_APPROVED': 'Return approved',
    'status.RETURN_REFUNDING': 'Refund in progress',
    'status.RETURN_REQUESTED': 'Return requested',
    'status.RETURN_SHIPPED': 'Return shipped',
    'status.RETURNED': 'Returned',
    'status.SHIPPED': 'Shipped',
  };
  const t = (key: string, params?: Record<string, string | number>) => {
    let label = labels[key] || key;
    Object.entries(params || {}).forEach(([name, value]) => {
      label = label.replace(`{${name}}`, String(value));
    });
    return label;
  };
  return {
    useLanguage: () => ({ language: 'en', t }),
  };
});

jest.mock('../utils/safeStorage', () => ({
  getLocalStorageItem: jest.fn(() => null),
  getLocalStorageItemParsed: jest.fn(() => null),
  hasStoredValue: jest.fn(() => false),
}));

jest.mock('../utils/guestSupportContext', () => ({
  loadGuestSupportContext: jest.fn(() => null),
  normalizeGuestSupportContext: jest.fn((value: unknown) => {
    if (!value || typeof value !== 'object') return null;
    const detail = value as { orderNo?: unknown; email?: unknown; guestOrderNo?: unknown; guestEmail?: unknown };
    const orderNo = String(detail.guestOrderNo || detail.orderNo || '').trim();
    const email = String(detail.guestEmail || detail.email || '').trim().toLowerCase();
    return orderNo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { orderNo, email } : null;
  }),
  saveGuestSupportContext: jest.fn(),
}));

jest.mock('../utils/productMedia', () => ({
  productImageFallback: '/fallback.png',
  resolveProductImage: (value: string) => value || '/fallback.png',
}));

jest.mock('../utils/paymentMethods', () => ({
  filterPaymentChannelsForMarket: jest.requireActual('../utils/paymentMethods').filterPaymentChannelsForMarket,
  paymentMethodLabel: (method: string) => method,
  createPaymentMethodOptions: (
    _t: (key: string) => string,
    channels: Array<{ code: string; displayName?: string; name?: string }> = [],
  ) => channels.map((channel) => ({
    value: channel.code,
    label: channel.displayName || channel.name || channel.code,
  })),
}));

jest.mock('../utils/selectedSpecs', () => ({
  formatSelectedSpecs: () => '',
  parseSelectedSpecs: (value?: string | null) => jest.requireActual('../utils/selectedSpecs').parseSelectedSpecs(value),
}));

jest.mock('../utils/paymentRecovery', () => ({
  getPaymentRecoveryState: () => ({ isExpired: false }),
  navigateToCommercialPaymentUrl: jest.fn(() => true),
}));

jest.mock('../utils/guestCart', () => ({
  ...jest.requireActual('../utils/guestCart'),
  addGuestCartItem: jest.fn(() => true),
}));

jest.mock('../utils/domEvents', () => ({
  dispatchDomEvent: jest.fn(),
}));

jest.mock('../utils/authRedirect', () => ({
  buildLoginUrlFromWindow: () => '/login',
}));

jest.mock('../utils/roles', () => ({
  isAdminRole: () => false,
}));

jest.mock('../components/SeventeenTrackWidget', () => () => <div data-testid="carrier-widget" />);

const makeTrackedOrder = (overrides: Record<string, unknown> = {}) => ({
  id: 42,
  orderNo: 'SO202606080001',
  status: 'PENDING_SHIPMENT',
  totalAmount: 125,
  paymentMethod: 'STRIPE',
  shippingAddress: '100 Pet Commerce St',
  createdAt: '2026-06-08T00:00:00Z',
  guestOrder: true,
  ...overrides,
});

const cleanPreview = (orderId: number, quantity: number) => ({ data: {
  orderId, totalItems: 1, purchasableCount: 1, currentSubtotal: quantity * 40, canReorder: true,
  purchasableItems: [{ productId: 501, requestedQty: quantity, addableQty: quantity, unitPrice: 40, lineTotal: quantity * 40 }],
  adjustedItems: [], unavailableItems: [], priceChanges: [],
} });

const makeTrackResponse = (order: Record<string, unknown>) => ({
  data: {
    detailsRestricted: false,
    items: [],
    order,
  },
});

describe('OrderTracking mobile next-action layout', () => {
  it.each(['zh', 'es', 'en'])('distinguishes browsing from adding an old order to the cart in %s', language => {
    const { orderTracking, profile } = require(`../locales/${language}.json`).pages;
    expect(orderTracking.shopAgain.trim()).not.toEqual(profile.reorder.trim());
  });

  it('uses localized return-request modal copy instead of stale ReturnManagement literals', () => {
    const orderTrackingSource = readOrderTrackingSource();
    const profileSource = readProfileSource();

    expect(orderTrackingSource).not.toContain('ReturnManagement');
    expect(profileSource).not.toContain('ReturnManagement');
    expect(orderTrackingSource).not.toContain('Return request for order');
    expect(profileSource).not.toContain('Return request for order');
    expect(orderTrackingSource).toContain("title={t('pages.profile.returnOrder')}");
    expect(orderTrackingSource).toContain("placeholder={t('pages.profile.returnReasonPlaceholder')}");
    expect(profileSource).toContain("title={t('pages.profile.returnOrder')}");
    expect(profileSource).toContain("placeholder={t('pages.profile.returnReasonPlaceholder')}");
  });

  it('keeps shipped return and support actions visible without a hidden horizontal rail', () => {
    const source = readOrderTrackingSource();
    const css = readOrderTrackingCss();
    const fixCss = css.slice(css.indexOf('F3515:'));

    expect(source).toContain('order-tracking-page__nextActionButtons');
    expect(source).toContain("t('pages.profile.returnOrder')");
    expect(source).toContain("t('pages.profile.contactSupport')");
    expect(fixCss).toMatch(/\.order-tracking-page__nextActionButtons\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(fixCss).toContain('-webkit-mask-image: none !important;');
    expect(fixCss).toContain('mask-image: none !important;');
    expect(fixCss).toMatch(/\.order-tracking-page__nextActionButtons \.ant-space-item\s*\{[\s\S]*?width:\s*100%;[\s\S]*?flex:\s*1 1 100%\s*!important;/);
    expect(fixCss).toMatch(/\.order-tracking-page__nextActionButtons \.ant-btn\s*\{[\s\S]*?width:\s*100%;[\s\S]*?max-width:\s*100%\s*!important;[\s\S]*?white-space:\s*normal\s*!important;/);
    expect(fixCss).not.toMatch(/F3515:[\s\S]*?overflow-x:\s*auto/);
  });

  it('uses a readable mobile App tracking grid and keeps return modals above fixed rails', () => {
    const css = readOrderTrackingCss();
    const fixCss = css.slice(css.indexOf('F3516:'));

    expect(fixCss).toMatch(/\.order-tracking-page__steps\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;[\s\S]*?overflow-x:\s*visible\s*!important;[\s\S]*?mask-image:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.order-tracking-page__step span\s*\{[\s\S]*?font-size:\s*12px\s*!important;/);
    expect(fixCss).toMatch(/\.order-tracking-page__returnModal \.shop-modal__content\s*\{[\s\S]*?max-height:\s*calc\(100svh - 92px - env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;/);
    expect(fixCss).toMatch(/\.order-tracking-page__returnModal \.shop-modal__footer\s*\{[\s\S]*?position:\s*static\s*!important;/);
  });

  it('keeps empty recovery actions above first-visit consent on phones', () => {
    const css = readOrderTrackingCss();
    const consentRuleStart = css.indexOf('Keep empty-state recovery actions above the first-visit consent rail');
    const consentRule = css.slice(consentRuleStart);

    expect(consentRuleStart).toBeGreaterThanOrEqual(0);
    expect(consentRule).toMatch(/@media \(max-width:\s*780px\)/);
    expect(consentRule).toMatch(/body\.shop-cookie-consent-visible:has\(\.order-tracking-page\) \.order-tracking-page__emptyPanel \.page-feedback__emptyImage\s*\{[\s\S]*?display:\s*none\s*!important;/);
    expect(consentRule).toMatch(/body\.shop-cookie-consent-visible:has\(\.order-tracking-page\) \.order-tracking-page__emptyPanel \.page-feedback__actions\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
  });
});

describe('OrderTracking auto refresh', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('refreshes an active tracked order without using the cached lookup result', async () => {
    (orderApi.track as jest.Mock)
      .mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder()))
      .mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder({
        status: 'SHIPPED',
        trackingNumber: '1Z999',
      })));

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'USER@Example.COM' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => expect(orderApi.track).toHaveBeenCalledTimes(1));

    await act(async () => {
      jest.advanceTimersByTime(ORDER_TRACKING_AUTO_REFRESH_MS);
    });

    await waitFor(() => expect(orderApi.track).toHaveBeenCalledTimes(2));
    expect(orderApi.track).toHaveBeenLastCalledWith(
      'SO202606080001',
      'user@example.com',
      expect.objectContaining({ bypassCache: true, signal: expect.any(AbortSignal) }),
    );
    expect(await screen.findByText('1Z999')).toBeInTheDocument();

    unmount();
  });

  it('does not leak recursive auto-refresh timers when an in-flight refresh settles after unmount or terminal status', async () => {
    let resolveInFlightRefresh!: (value: unknown) => void;
    (orderApi.track as jest.Mock)
      .mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder({ status: 'PAID' })))
      .mockImplementationOnce(
        () => new Promise((resolve) => {
          resolveInFlightRefresh = resolve;
        }),
      );

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'user@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => expect(orderApi.track).toHaveBeenCalledTimes(1));

    // Fire scheduled auto-refresh so request #2 is in-flight
    await act(async () => {
      jest.advanceTimersByTime(ORDER_TRACKING_AUTO_REFRESH_MS);
    });
    expect(orderApi.track).toHaveBeenCalledTimes(2);

    // Unmount BEFORE request #2 resolves, then resolve it
    unmount();
    await act(async () => {
      resolveInFlightRefresh(makeTrackResponse(makeTrackedOrder({ status: 'SHIPPED' })));
      await Promise.resolve();
    });

    // Advance timers and trigger visibilitychange — no leaked recursive timer may fire
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      jest.advanceTimersByTime(ORDER_TRACKING_AUTO_REFRESH_MS * 3);
      await Promise.resolve();
    });
    expect(orderApi.track).toHaveBeenCalledTimes(2);

    // Also verify stopping after transitioning to terminal status (COMPLETED)
    (orderApi.track as jest.Mock).mockClear();
    (orderApi.track as jest.Mock)
      .mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder({ status: 'SHIPPED' })))
      .mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder({ status: 'COMPLETED' })));

    const secondRender = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'user@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => expect(orderApi.track).toHaveBeenCalledTimes(1));
    await act(async () => {
      jest.advanceTimersByTime(ORDER_TRACKING_AUTO_REFRESH_MS);
      await Promise.resolve();
    });
    await waitFor(() => expect(orderApi.track).toHaveBeenCalledTimes(2));

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      jest.advanceTimersByTime(ORDER_TRACKING_AUTO_REFRESH_MS * 3);
      await Promise.resolve();
    });
    expect(orderApi.track).toHaveBeenCalledTimes(2);
    secondRender.unmount();
  });

  it('does not auto-refresh terminal order statuses', () => {
    expect(shouldAutoRefreshTrackedOrder(makeTrackedOrder({ status: 'PENDING_PAYMENT' }) as any)).toBe(true);
    expect(shouldAutoRefreshTrackedOrder(makeTrackedOrder({ status: 'SHIPPED' }) as any)).toBe(true);
    expect(shouldAutoRefreshTrackedOrder(makeTrackedOrder({ status: 'COMPLETED' }) as any)).toBe(false);
    expect(shouldAutoRefreshTrackedOrder(makeTrackedOrder({ status: 'CANCELLED' }) as any)).toBe(false);
    expect(shouldAutoRefreshTrackedOrder(makeTrackedOrder({ status: 'RETURN_REFUNDING' }) as any)).toBe(false);
    expect(shouldAutoRefreshTrackedOrder(makeTrackedOrder({ status: 'REFUNDED' }) as any)).toBe(false);
  });

  it('does not poll or render lifecycle fields for account-restricted tracking responses', () => {
    const source = readOrderTrackingSource();
    const summaryStart = source.indexOf("aria-label={t('pages.orderTracking.summary')}");
    const summaryEnd = source.indexOf("aria-label={t('pages.profile.orderItems')}", summaryStart);
    const summarySource = source.slice(summaryStart, summaryEnd);

    expect(source).toContain('const autoRefreshEnabled = Boolean(order?.orderNo && trackedEmail && !detailsRestricted && shouldAutoRefreshTrackedOrder(order));');
    expect(summaryStart).toBeGreaterThan(-1);
    expect(summaryEnd).toBeGreaterThan(summaryStart);
    expect(summarySource).toContain("{canShowFullTrackingDetails ? (");
    expect(summarySource).toContain("{t('common.status')}");
    expect(summarySource).toContain('order-tracking-page__descRow');
    expect(summarySource.indexOf("{canShowFullTrackingDetails ? (")).toBeLessThan(summarySource.indexOf("{t('common.status')}"));
    expect(summarySource).toContain("{t('pages.orderTracking.createdAt')}");
    // createdAt and later lifecycle rows stay behind canShowFullTrackingDetails gates.
    expect(summarySource.indexOf("{canShowFullTrackingDetails ? (")).toBeLessThan(summarySource.indexOf("{t('pages.orderTracking.createdAt')}"));
    expect(summarySource).toContain('canShowFullTrackingDetails && order.trackingCarrierName');
    expect(summarySource).toContain('canShowFullTrackingDetails && order.returnDeadline');
    expect(source).toContain('navigate(`/payment/${encodeURIComponent(String(order.orderNo || order.id))}`)');
    expect(source).not.toContain('const emailQuery =');
    expect(source).not.toContain('?guestEmail=');
  });

  it('prefills URL tracking parameters without auto-submitting an order lookup', () => {
    const source = readOrderTrackingSource();
    const prefillStart = source.indexOf("useEffect(() => {\n    const orderNo = cleanTrackingParam(searchParams.get('orderNo') || searchParams.get('order'), 80);");
    const prefillEnd = source.indexOf('const autoTrackKey = `${paymentReturnStatus}:${orderNo}:${email}`;', prefillStart);
    const prefillBoundary = prefillEnd > prefillStart ? prefillEnd : source.indexOf('const refreshTrackedOrder = useCallback', prefillStart);
    const prefillSource = source.slice(prefillStart, prefillBoundary);

    expect(prefillStart).toBeGreaterThan(-1);
    expect(prefillBoundary).toBeGreaterThan(prefillStart);
    expect(prefillSource).toContain('form.setFieldsValue(email ? { orderNo, email } : { orderNo });');
    expect(prefillSource).toContain('setPrefillNoticeVisible(Boolean(email));');
    expect(prefillSource).toContain('if (sanitized.toString() !== searchParams.toString()) {');
    expect(prefillSource).toContain('setSearchParams(sanitized, { replace: true });');
    expect(prefillSource).not.toContain('trackOrder(');
    expect(prefillSource).not.toContain('void trackOrder');
  });

  it('exposes the public order status journey as a semantic step list', () => {
    const source = readOrderTrackingSource();

    expect(source).toContain('className="order-tracking-page__steps" role="list"');
    expect(source).toContain('role="listitem"');
    expect(source).toContain("aria-current={trackingStep === item.step ? 'step' : undefined}");
    expect(source).toContain('aria-label={item.label}');
    expect(source).not.toContain('OrderTimeline');
  });

  it('resets stale lookup errors and action modals before a new order lookup starts', () => {
    const source = readOrderTrackingSource();
    const trackStart = source.indexOf("const trackOrder = useCallback(async (values: { orderNo: string; email: string }, quiet = false) => {");
    const trackEnd = source.indexOf('const onFinish = (values: { orderNo: string; email: string }) => {', trackStart);
    const trackSource = source.slice(trackStart, trackEnd);
    const apiCallIndex = trackSource.indexOf('await orderApi.track');

    expect(trackStart).toBeGreaterThan(-1);
    expect(trackEnd).toBeGreaterThan(trackStart);
    expect(apiCallIndex).toBeGreaterThan(-1);
    [
      "setLookupError('');",
      'setReturnRequestOpen(false);',
      'setReturnShipmentOpen(false);',
      "setReturnReason('');",
      "setReturnTrackingNumber('');",
    ].forEach((resetCall) => {
      const resetIndex = trackSource.indexOf(resetCall);
      expect(resetIndex).toBeGreaterThan(-1);
      expect(resetIndex).toBeLessThan(apiCallIndex);
    });
  });

  it('auto-tracks payment returns when guest order context is available', () => {
    const source = readOrderTrackingSource();
    expect(source).toContain('paymentReturnAutoTrackKeyRef');
    expect(source).toContain("paymentReturnStatus === 'success'");
    expect(source).toContain("paymentReturnStatus === 'failed'");
    expect(source).toContain('void trackOrder({ orderNo, email }, true);');
    expect(source).toContain("t('pages.orderTracking.paymentReturnLookupHint')");
    expect(source).toContain('paymentReturnEmailGateVisible');
    expect(source).toContain('data-order-tracking-payment-return-email-gate');
    expect(source).toContain("t('pages.orderTracking.paymentReturnEmailRequiredTitle')");
    expect(source).toContain("t('pages.orderTracking.paymentReturnEmailRequiredText')");
    expect(source).toContain('setPaymentReturnEmailGateVisible(true)');

    expect(source).toContain("onClick={continuePayment}");
    expect(source).toContain("RECONCILE_REQUIRED");
    expect(source).toContain("pages.profile.paymentReturnReconcileRequired");
    expect(source).toContain("order.status === 'PENDING_PAYMENT' && canOperateTrackedOrder");
    const autoStart = source.indexOf('const autoTrackKey = `${paymentReturnStatus}:${orderNo}:${email}`;');
    expect(autoStart).toBeGreaterThan(-1);
    const prefillStart = source.indexOf("useEffect(() => {\n    const orderNo = cleanTrackingParam(searchParams.get('orderNo') || searchParams.get('order'), 80);");
    const prefillEnd = source.indexOf('const refreshTrackedOrder = useCallback', prefillStart);
    // auto-track effect is between prefill and refreshTrackedOrder now
    const between = source.slice(prefillStart, prefillEnd);
    expect(between).toContain('void trackOrder({ orderNo, email }, true);');
    expect(source).toContain('className="order-tracking-page__paymentReturn"');
    expect(source).toContain('role="alert"');
    expect(source).toContain('aria-live="assertive"');
    expect(source).toContain("t('pages.profile.paymentReturnPending')");

  });

  it('shows inline validation alerts in return modals and keeps sequential section headings', () => {
    const orderTrackingSource = readOrderTrackingSource();
    const profileSource = readProfileSource();

    expect(orderTrackingSource).toContain('order-tracking-return-reason-error');
    expect(orderTrackingSource).toContain('order-tracking-return-tracking-error');
    expect(orderTrackingSource).toContain("t('pages.orderTracking.returnReasonMinLengthHint'");
    expect(orderTrackingSource).toContain("t('pages.orderTracking.returnTrackingFormatHint'");
    expect(orderTrackingSource).not.toContain('<h4 className="order-tracking-page__title">');
    expect(profileSource).toContain('profile-return-reason-error');
    expect(profileSource).toContain('profile-return-tracking-error');
    expect(profileSource).toContain("t('pages.orderTracking.returnReasonMinLengthHint'");
    expect(profileSource).toContain("t('pages.orderTracking.returnTrackingFormatHint'");
    expect(profileSource).toContain("closeLabel={t('common.close')}");
  });

  it('shows shipping/subtotal/discount breakdown, live guest restore reconciliation, and Buy Again on completed orders', () => {
    const orderTrackingSource = readOrderTrackingSource();

    expect(orderTrackingSource).toContain("t('pages.checkout.shippingFee')");
    expect(orderTrackingSource).toContain("t('common.subtotal')");
    expect(orderTrackingSource).toContain("t('pages.checkout.coupon')");
    expect(orderTrackingSource).toContain('buildGuestRestoreCartLine(');
    expect(orderTrackingSource).toContain('await loadGuestCartProducts(items.map(item => item.productId), { bypassCache: true })');
    expect(orderTrackingSource).toContain('onReorderTrackedItems');
    expect(orderTrackingSource).toContain("t('pages.profile.reorder')");
  });

  it('compacts the lookup form into a horizontal desktop bar and promotes order details grid when loaded', async () => {
    const css = readOrderTrackingCss();
    expect(css).toMatch(/@media \(min-width:\s*781px\)[\s\S]*?\.order-tracking-page__lookupForm\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1\.15fr\)\s+auto;/);
    expect(css).toMatch(/\.order-tracking-page__lookupCard--loaded \.order-tracking-page__lookupHeader\s*\{\s*display:\s*none;\s*\}/);
    expect(css).toMatch(/@media \(min-width:\s*781px\)[\s\S]*?\.order-tracking-page__detailsGrid\s*\{[\s\S]*?grid-template-columns:\s*minmax\(320px,\s*0\.92fr\)\s+minmax\(0,\s*1\.18fr\);/);

    (orderApi.track as jest.Mock).mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder({
      status: 'SHIPPED',
      trackingNumber: 'EST994820112MX',
    })));

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    const lookupSection = container.querySelector('.order-tracking-page__lookupCard');
    expect(lookupSection).toHaveAttribute('data-order-tracking-lookup-compact', 'false');
    expect(lookupSection).not.toHaveClass('order-tracking-page__lookupCard--loaded');

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'user@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => expect(orderApi.track).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(lookupSection).toHaveAttribute('data-order-tracking-lookup-compact', 'true'));
    expect(lookupSection).toHaveClass('order-tracking-page__lookupCard--loaded');

    const detailsGrid = container.querySelector('.order-tracking-page__detailsGrid');
    expect(detailsGrid).not.toBeNull();
    expect(detailsGrid?.querySelector('.order-tracking-page__summaryCard')).not.toBeNull();
    expect(detailsGrid?.querySelector('.order-tracking-page__itemsCard')).not.toBeNull();
    expect(detailsGrid?.querySelector('.order-tracking-page__logisticsCard')).not.toBeNull();

    unmount();
  });

});

describe('OrderTracking customerNote and OrderInvoiceModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders customerNote in order summary and opens reusable OrderInvoiceModal for non-restricted tracked orders', async () => {
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [
          {
            id: 9,
            productId: 77,
            productName: 'Interactive Cat Ball',
            imageUrl: '/ball.jpg',
            quantity: 2,
            price: 25,
            selectedSpecs: '{"Color":"Mint","_variantSku":"BALL-MINT"}',
          },
        ],
        order: makeTrackedOrder({
          status: 'SHIPPED',
          totalAmount: 50,
          customerNote: 'Call before delivery at gate 3',
          trackingNumber: 'EST123456',
          trackingCarrierName: 'Estafeta',
        }),
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    expect(await screen.findByText('Call before delivery at gate 3')).toBeInTheDocument();
    expect(document.querySelector('[data-order-tracking-customer-note="true"]')).not.toBeNull();

    const printButton = screen.getByRole('button', { name: /Print receipt/i });
    fireEvent.click(printButton);

    expect(await screen.findByText('BALL-MINT')).toBeInTheDocument();
    expect(screen.getByText('Return window: 14 days')).toBeInTheDocument();
    expect(screen.getByText('guest@example.com')).toBeInTheDocument();
    expect(document.querySelector('[data-order-invoice="true"]')).not.toBeNull();

    unmount();
  });

  it('hides customerNote and commercial invoice action when tracking details are account-restricted', async () => {
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: true,
        items: [],
        order: makeTrackedOrder({
          guestOrder: false,
          customerNote: 'Private account note',
        }),
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'member@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => expect(orderApi.track).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Log in for full order details')).toBeInTheDocument();
    expect(screen.queryByText('Private account note')).not.toBeInTheDocument();
    expect(document.querySelector('[data-order-tracking-print-invoice="true"]')).toBeNull();

    unmount();
  });
});

describe('OrderTracking after-sales return and refund polish', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const translateHelper = (key: string, params?: Record<string, string | number>) => {
    let text = key;
    Object.entries(params || {}).forEach(([name, value]) => {
      text += `|${name}=${String(value)}`;
    });
    return text;
  };

  it('keeps post-delivery return and refund statuses at the delivered milestone instead of regressing', () => {
    expect(getTrackingStep('PENDING_PAYMENT')).toBe(0);
    expect(getTrackingStep('PENDING_SHIPMENT')).toBe(1);
    expect(getTrackingStep('SHIPPED')).toBe(2);
    expect(getTrackingStep('COMPLETED')).toBe(3);
    expect(getTrackingStep('DELIVERED')).toBe(3);
    expect(getTrackingStep('RETURN_REQUESTED')).toBe(3);
    expect(getTrackingStep('RETURN_APPROVED')).toBe(3);
    expect(getTrackingStep('RETURN_SHIPPED')).toBe(3);
    expect(getTrackingStep('RETURN_REFUNDING')).toBe(3);
    expect(getTrackingStep('RETURNED')).toBe(3);
    expect(getTrackingStep('REFUNDED')).toBe(3);
  });

  it('resolves dedicated next-action guidance for every return, refund, and cancelled status even with outbound trackingNumber', () => {
    const withCarrier = (status: string, extra: Partial<OrderCustomer> = {}): OrderCustomer => ({
      ...makeTrackedOrder({ status, trackingNumber: 'EST994820112MX' }),
      ...extra,
    } as OrderCustomer);

    expect(resolveOrderTrackingNextActionDescriptor({
      t: translateHelper,
      order: withCarrier('RETURN_REQUESTED'),
      canOperateTrackedOrder: true,
    })).toEqual({
      title: 'pages.profile.nextReturnReviewTitle',
      text: 'pages.profile.nextReturnReviewText',
      tone: 'info',
    });

    expect(resolveOrderTrackingNextActionDescriptor({
      t: translateHelper,
      order: withCarrier('RETURN_APPROVED'),
      canOperateTrackedOrder: true,
    })).toEqual({
      title: 'pages.profile.nextReturnShipTitle',
      text: 'pages.profile.nextReturnShipText',
      tone: 'warning',
    });

    expect(resolveOrderTrackingNextActionDescriptor({
      t: translateHelper,
      order: withCarrier('RETURN_SHIPPED'),
      canOperateTrackedOrder: true,
    })).toEqual({
      title: 'pages.profile.nextRefundTitle',
      text: 'pages.profile.nextRefundText',
      tone: 'info',
    });

    expect(resolveOrderTrackingNextActionDescriptor({
      t: translateHelper,
      order: withCarrier('RETURN_REFUNDING'),
      canOperateTrackedOrder: true,
    })).toEqual({
      title: 'pages.profile.nextRefundTitle',
      text: 'pages.profile.nextRefundText',
      tone: 'info',
    });

    expect(resolveOrderTrackingNextActionDescriptor({
      t: translateHelper,
      order: withCarrier('RETURNED'),
      canOperateTrackedOrder: true,
    })).toEqual({
      title: 'pages.profile.nextReturnedTitle',
      text: 'pages.profile.nextReturnedText',
      tone: 'success',
    });

    const refundedDescriptor = resolveOrderTrackingNextActionDescriptor({
      t: translateHelper,
      order: withCarrier('REFUNDED', { refundedAt: '2026-06-12T15:30:00Z' }),
      canOperateTrackedOrder: true,
      dateLocale: 'en-US',
    });
    expect(refundedDescriptor?.title).toBe('pages.profile.nextReturnedTitle');
    expect(refundedDescriptor?.text).toContain('pages.profile.nextReturnedWithRefundText|date=');
    expect(refundedDescriptor?.tone).toBe('success');

    expect(resolveOrderTrackingNextActionDescriptor({
      t: translateHelper,
      order: withCarrier('CANCELLED'),
      canOperateTrackedOrder: true,
    })).toEqual({
      title: 'pages.profile.nextCancelledTitle',
      text: 'pages.profile.nextCancelledText',
      tone: 'info',
    });

    expect(resolveOrderTrackingNextActionDescriptor({
      t: translateHelper,
      order: withCarrier('SHIPPED'),
      canOperateTrackedOrder: true,
    })).toEqual({
      title: 'pages.orderTracking.nextTrackTitle',
      text: 'pages.orderTracking.nextTrackText|number=EST994820112MX',
      tone: 'success',
    });
  });

  it('shows return lifecycle timestamps, warning guidance on RETURN_APPROVED, and re-seeds return tracking on modal reopen', async () => {
    (orderApi.track as jest.Mock).mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder({
      status: 'RETURN_APPROVED',
      trackingNumber: 'OUTBOUND-7788',
      returnReason: 'Damaged outer box',
      returnTrackingNumber: 'RET-TRACK-99',
      returnRequestedAt: '2026-06-09T10:00:00Z',
      returnApprovedAt: '2026-06-10T11:00:00Z',
      returnRejectedAt: '2026-06-10T12:00:00Z',
      returnShippedAt: '2026-06-11T13:00:00Z',
      returnedAt: '2026-06-12T14:00:00Z',
      refundedAt: '2026-06-13T15:00:00Z',
    })));

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    expect(await screen.findByText('Send the return parcel')).toBeInTheDocument();
    expect(screen.queryByText('Track the carrier')).not.toBeInTheDocument();
    expect(container.querySelector('.order-tracking-page__nextAction--warning')).not.toBeNull();
    expect(screen.getByText('Return requested at')).toBeInTheDocument();
    expect(screen.getByText('Return approved at')).toBeInTheDocument();
    expect(screen.getByText('Return rejected at')).toBeInTheDocument();
    expect(screen.getByText('Return shipped at')).toBeInTheDocument();
    expect(screen.getByText('Return received at')).toBeInTheDocument();
    expect(screen.getByText('Refunded at')).toBeInTheDocument();

    const openReturnShipmentButton = screen.getByRole('button', { name: /Submit return shipment: SO202606080001/i });
    fireEvent.click(openReturnShipmentButton);

    const trackingInput = screen.getByLabelText('Return tracking: SO202606080001') as HTMLInputElement;
    expect(trackingInput.value).toBe('RET-TRACK-99');

    fireEvent.change(trackingInput, { target: { value: 'TEMP-EDIT' } });
    fireEvent.click(screen.getByRole('button', { name: /Cancel: Submit return shipment: SO202606080001/i }));

    fireEvent.click(openReturnShipmentButton);
    const reopenedTrackingInput = screen.getByLabelText('Return tracking: SO202606080001') as HTMLInputElement;
    expect(reopenedTrackingInput.value).toBe('RET-TRACK-99');

    unmount();
  });

  it('re-seeds order.returnReason when reopening the return request modal after close', async () => {
    (orderApi.track as jest.Mock).mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder({
      status: 'COMPLETED',
      returnable: true,
      returnReason: 'Wrong size ordered',
    })));

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    const openReturnRequestButton = await screen.findByRole('button', { name: /Return order: SO202606080001/i });
    fireEvent.click(openReturnRequestButton);

    const reasonInput = screen.getByLabelText('Return reason: SO202606080001') as HTMLTextAreaElement;
    expect(reasonInput.value).toBe('Wrong size ordered');

    fireEvent.change(reasonInput, { target: { value: 'Temporary draft' } });
    fireEvent.click(screen.getByRole('button', { name: /Cancel: Return order: SO202606080001/i }));

    fireEvent.click(openReturnRequestButton);
    const reopenedReasonInput = screen.getByLabelText('Return reason: SO202606080001') as HTMLTextAreaElement;
    expect(reopenedReasonInput.value).toBe('Wrong size ordered');

    unmount();
  });

  it('gates all return lifecycle timestamp rows behind canShowFullTrackingDetails', () => {
    const source = readOrderTrackingSource();
    [
      'canShowFullTrackingDetails && order.returnRequestedAt',
      'canShowFullTrackingDetails && order.returnApprovedAt',
      'canShowFullTrackingDetails && order.returnRejectedAt',
      'canShowFullTrackingDetails && order.returnShippedAt',
      'canShowFullTrackingDetails && order.returnedAt',
      'canShowFullTrackingDetails && order.refundedAt',
    ].forEach((gate) => {
      expect(source).toContain(gate);
    });
  });

  it('supports pre-shipment cancel with 409 manual-refund guidance, shipping address edit, guest payment sync, rejection reason, refunded amount, and collapses duplicate confidence banner', async () => {
    const source = readOrderTrackingSource();
    expect(source).not.toContain('className="order-tracking-page__confidence"');

    const { paymentApi } = require('../api') as { paymentApi: { syncGuestOrderPayment: jest.Mock } };
    (orderApi.track as jest.Mock).mockResolvedValueOnce(makeTrackResponse(makeTrackedOrder({
      status: 'PENDING_SHIPMENT',
      returnRejectionReason: 'Item seal opened',
      refundedAmount: 45,
    })));
    (orderApi.cancelGuestOrder as jest.Mock).mockRejectedValueOnce({ response: { status: 409 } });
    (orderApi.updateGuestShippingAddress as jest.Mock).mockResolvedValueOnce({
      data: makeTrackedOrder({
        status: 'PENDING_SHIPMENT',
        shippingAddress: '200 Updated Pet Ave',
      }),
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    expect(await screen.findByText('Item seal opened')).toBeInTheDocument();
    expect(screen.getByText('$45.00')).toBeInTheDocument();

    const cancelPreShipmentBtn = document.querySelector('[data-order-tracking-cancel-preshipment="true"]') as HTMLButtonElement;
    expect(cancelPreShipmentBtn).toBeTruthy();
    fireEvent.click(cancelPreShipmentBtn);

    const dialog = screen.getByRole('dialog');
    const confirmCancelBtn = Array.from(dialog.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('pages.orderTracking.cancelPreShipment'),
    );
    expect(confirmCancelBtn).toBeTruthy();
    fireEvent.click(confirmCancelBtn!);

    await waitFor(() => expect(orderApi.cancelGuestOrder).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('pages.orderTracking.cancelManualRefundHint')).toBeInTheDocument();

    const closeBtn = Array.from(dialog.querySelectorAll('button')).find((btn) => btn.textContent === 'Cancel');
    if (closeBtn) fireEvent.click(closeBtn);

    const editAddrBtn = document.querySelector('[data-order-tracking-edit-address="true"]') as HTMLButtonElement;
    expect(editAddrBtn).toBeTruthy();
    fireEvent.click(editAddrBtn);

    const addrInput = screen.getByLabelText('Address') as HTMLTextAreaElement;
    fireEvent.change(addrInput, { target: { value: '200 Updated Pet Ave' } });
    const saveAddrBtn = screen.getByRole('button', { name: 'pages.orderTracking.saveShippingAddress' });
    fireEvent.click(saveAddrBtn);

    await waitFor(() => expect(orderApi.updateGuestShippingAddress).toHaveBeenCalledWith(42, expect.objectContaining({
      shippingAddress: '200 Updated Pet Ave',
      email: 'guest@example.com',
      orderNo: 'SO202606080001',
    })));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('200 Updated Pet Ave')).toBeInTheDocument();

    expect(paymentApi.syncGuestOrderPayment).toBeDefined();
    expect(source).toContain('paymentApi.syncGuestOrderPayment');
    unmount();
  });

  it('renders persisted guest returnImageUrls via ReturnEvidenceImage and uses local ObjectURL preview without webp in return modal', async () => {
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    let blobSeq = 0;
    URL.createObjectURL = jest.fn(() => `blob:guest-preview-${++blobSeq}`);
    URL.revokeObjectURL = jest.fn();

    try {
      (orderApi.fetchGuestReturnImageBlob as jest.Mock).mockResolvedValueOnce({
        data: new Blob(['img'], { type: 'image/png' }),
      });
      (orderApi.uploadGuestReturnImage as jest.Mock).mockResolvedValueOnce({
        data: { imageUrl: '/api/orders/guest/return-images/pre-1.png' },
      });
      (orderApi.track as jest.Mock).mockResolvedValueOnce({
        data: {
          detailsRestricted: false,
          items: [{ id: 10, productId: 501, quantity: 3, price: 40, productName: 'Orthopedic Bed' }],
          order: makeTrackedOrder({
            status: 'COMPLETED',
            returnable: true,
            returnImageUrls: ['/api/orders/42/return-images/persisted-1.png'],
          }),
        },
      });

      const { unmount } = render(
        <MemoryRouter initialEntries={['/track-order']}>
          <OrderTracking />
        </MemoryRouter>,
      );

      fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
      fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
      fireEvent.submit(document.querySelector('form')!);

      await waitFor(() => expect(orderApi.fetchGuestReturnImageBlob).toHaveBeenCalledWith(
        '/api/orders/42/return-images/persisted-1.png',
        expect.objectContaining({ email: 'guest@example.com', orderNo: 'SO202606080001' }),
        expect.any(Object),
      ));
      const persistedImg = await screen.findByAltText('pages.orderTracking.returnEvidencePhotos 1');
      expect(persistedImg).toHaveAttribute('src', 'blob:guest-preview-1');

      // Open return request modal and verify accept, qty aria-label, and local preview on upload
      fireEvent.click(screen.getByRole('button', { name: /Return order: SO202606080001/i }));
      const dialog = screen.getByRole('dialog');
      const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
      expect(fileInput.getAttribute('accept')).toBe('image/jpeg,image/png,image/gif');

      // Select item checkbox and check qty input aria-label
      const checkbox = dialog.querySelector('input[type="checkbox"]') as HTMLInputElement;
      fireEvent.click(checkbox);
      const qtyInput = dialog.querySelector('input[type="number"]') as HTMLInputElement;
      expect(qtyInput.getAttribute('aria-label')).toContain('pages.orderTracking.returnQtyAria');

      // Upload photo and confirm local preview ObjectURL is used
      const file = new File(['png-bytes'], 'photo.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [file] } });

      await waitFor(() => {
        const imgs = Array.from(dialog.querySelectorAll('img'));
        expect(imgs.some((img) => img.getAttribute('src') === 'blob:guest-preview-2')).toBe(true);
      });

      // Close modal -> revokes pre-submit local preview ObjectURL
      fireEvent.click(screen.getByRole('button', { name: /Cancel: Return order: SO202606080001/i }));
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:guest-preview-2');

      unmount();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:guest-preview-1');
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('passes guestAccessToken through to ReturnEvidenceImage when tracking returns a guest token', async () => {
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:guest-token-preview');
    URL.revokeObjectURL = jest.fn();

    try {
      (orderApi.fetchGuestReturnImageBlob as jest.Mock).mockResolvedValueOnce({
        data: new Blob(['img'], { type: 'image/png' }),
      });
      (orderApi.track as jest.Mock).mockResolvedValueOnce({
        data: {
          detailsRestricted: false,
          guestAccessToken: 'guest-tok-999',
          items: [{ id: 10, productId: 501, quantity: 1, price: 40, productName: 'Orthopedic Bed' }],
          order: makeTrackedOrder({
            status: 'COMPLETED',
            returnable: true,
            returnImageUrls: ['/api/orders/42/return-images/token-evidence.png'],
          }),
        },
      });

      const { unmount } = render(
        <MemoryRouter initialEntries={['/track-order']}>
          <OrderTracking />
        </MemoryRouter>,
      );

      fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080001' } });
      fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
      fireEvent.submit(document.querySelector('form')!);

      await waitFor(() => expect(orderApi.fetchGuestReturnImageBlob).toHaveBeenCalledWith(
        '/api/orders/42/return-images/token-evidence.png',
        expect.objectContaining({
          email: 'guest@example.com',
          orderNo: 'SO202606080001',
          guestAccessToken: 'guest-tok-999',
        }),
        expect.any(Object),
      ));
      unmount();
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('uses server orderApi.reorder for signed-in order owners and syncs cart state', async () => {
    (orderApi.previewReorder as jest.Mock).mockResolvedValueOnce(cleanPreview(88, 2));
    const { hasStoredValue } = require('../utils/safeStorage');
    const { dispatchDomEvent } = require('../utils/domEvents');
    (hasStoredValue as jest.Mock).mockImplementation((key: string) => key === 'token');
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [{ id: 10, productId: 501, quantity: 2, price: 40, productName: 'Orthopedic Bed' }],
        order: makeTrackedOrder({
          id: 88,
          orderNo: 'SO202606080088',
          status: 'COMPLETED',
          guestOrder: false,
        }),
      },
    });
    (orderApi.reorder as jest.Mock).mockResolvedValueOnce({
      data: {
        addedCount: 2,
        adjustedItems: [],
        unavailableItems: [],
        priceChanges: [],
        cartItems: [],
      },
    });

    try {
      const { unmount } = render(
        <MemoryRouter initialEntries={['/track-order']}>
          <OrderTracking />
        </MemoryRouter>,
      );

      fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080088' } });
      fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'member@example.com' } });
      fireEvent.submit(document.querySelector('form')!);

      const reorderBtn = await screen.findByRole('button', { name: /Buy again/i });
      fireEvent.click(reorderBtn);

      await waitFor(() => expect(orderApi.reorder).toHaveBeenCalledWith(88));
      expect(dispatchDomEvent).toHaveBeenCalledWith('shop:cart-updated');
      expect(dispatchDomEvent).toHaveBeenCalledWith('shop:open-cart');
      unmount();
    } finally {
      (hasStoredValue as jest.Mock).mockImplementation(() => false);
    }
  });

  it('surfaces adjustedItems, unavailableItems, and priceChanges in shared ReorderSummaryModal', async () => {
    (orderApi.previewReorder as jest.Mock).mockResolvedValueOnce(cleanPreview(89, 3));
    const { hasStoredValue } = require('../utils/safeStorage');
    const { dispatchDomEvent } = require('../utils/domEvents');
    (hasStoredValue as jest.Mock).mockImplementation((key: string) => key === 'token');
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [{ id: 10, productId: 501, quantity: 3, price: 40, productName: 'Orthopedic Bed' }],
        order: makeTrackedOrder({
          id: 89,
          orderNo: 'SO202606080089',
          status: 'COMPLETED',
          guestOrder: false,
        }),
      },
    });
    (orderApi.reorder as jest.Mock).mockResolvedValueOnce({
      data: {
        addedCount: 1,
        adjustedItems: [{ productId: 501, productName: 'Orthopedic Bed', requestedQty: 3, addedQty: 1, reason: 'STOCK_CAPPED' }],
        unavailableItems: [{ productId: 502, productName: 'Catnip Mouse', reason: 'OUT_OF_STOCK' }],
        priceChanges: [{ productId: 501, productName: 'Orthopedic Bed', oldPrice: 40, currentPrice: 45 }],
        cartItems: [],
      },
    });

    try {
      const { unmount } = render(
        <MemoryRouter initialEntries={['/track-order']}>
          <OrderTracking />
        </MemoryRouter>,
      );

      fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080089' } });
      fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'member@example.com' } });
      fireEvent.submit(document.querySelector('form')!);

      const reorderBtn = await screen.findByRole('button', { name: /Buy again/i });
      fireEvent.click(reorderBtn);

      await waitFor(() => expect(orderApi.reorder).toHaveBeenCalledWith(89));
      expect(dispatchDomEvent).toHaveBeenCalledWith('shop:cart-updated');
      expect(dispatchDomEvent).not.toHaveBeenCalledWith('shop:open-cart');

      await waitFor(() => {
        expect(document.querySelector('[data-reorder-summary-modal="true"]')).not.toBeNull();
      });
      expect(document.querySelector('[data-profile-reorder-adjusted="true"]')).not.toBeNull();
      expect(document.querySelector('[data-profile-reorder-unavailable="true"]')).not.toBeNull();
      expect(document.querySelector('[data-profile-reorder-price-changes="true"]')).not.toBeNull();
      expect(document.querySelector('[data-profile-reorder-go-to-cart="true"]')).not.toBeNull();
      unmount();
    } finally {
      (hasStoredValue as jest.Mock).mockImplementation(() => false);
    }
  });

  it('previews stock and price diffs via orderApi.previewReorder before mutating the cart', async () => {
    (orderApi.previewReorder as jest.Mock).mockResolvedValueOnce(cleanPreview(999, 3));
    const { hasStoredValue } = require('../utils/safeStorage');
    (hasStoredValue as jest.Mock).mockImplementation((key: string) => key === 'token');
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [{ id: 10, productId: 501, quantity: 3, price: 40, productName: 'Orthopedic Bed' }],
        order: makeTrackedOrder({
          id: 90,
          orderNo: 'SO202606080090',
          status: 'COMPLETED',
          guestOrder: false,
        }),
      },
    });
    (orderApi.previewReorder as jest.Mock).mockResolvedValueOnce({
      data: {
        orderId: 90,
        orderNo: 'SO202606080090',
        totalItems: 2,
        purchasableCount: 1,
        purchasableItems: [{ productId: 501, productName: 'Orthopedic Bed', requestedQty: 3, addableQty: 2, unitPrice: 45, lineTotal: 90, adjusted: true }],
        adjustedItems: [{ productId: 501, productName: 'Orthopedic Bed', requestedQty: 3, addedQty: 2 }],
        unavailableItems: [{ productId: 502, productName: 'Catnip Mouse', reason: 'OUT_OF_STOCK' }],
        priceChanges: [{ productId: 501, productName: 'Orthopedic Bed', oldPrice: 40, currentPrice: 45 }],
        currentSubtotal: 90,
        canReorder: true,
      },
    });
    (orderApi.reorder as jest.Mock).mockResolvedValueOnce({
      data: {
        addedCount: 1,
        adjustedItems: [{ productId: 501, productName: 'Orthopedic Bed', requestedQty: 3, addedQty: 2 }],
        unavailableItems: [{ productId: 502, productName: 'Catnip Mouse', reason: 'OUT_OF_STOCK' }],
        priceChanges: [{ productId: 501, productName: 'Orthopedic Bed', oldPrice: 40, currentPrice: 45 }],
        cartItems: [],
      },
    });

    try {
      const { unmount } = render(
        <MemoryRouter initialEntries={['/track-order']}>
          <OrderTracking />
        </MemoryRouter>,
      );

      fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080090' } });
      fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'member@example.com' } });
      fireEvent.submit(document.querySelector('form')!);

      const reorderBtn = await screen.findByRole('button', { name: /Buy again/i });
      fireEvent.click(reorderBtn);

      await waitFor(() => expect(orderApi.previewReorder).toHaveBeenCalledWith(90));
      expect(orderApi.reorder).not.toHaveBeenCalled();
      expect(document.querySelector('[data-profile-reorder-confirm]')).toBeNull();
      fireEvent.click(reorderBtn);

      const confirmBtn = await waitFor(() => {
        const el = document.querySelector('[data-profile-reorder-confirm="true"]') as HTMLButtonElement | null;
        if (!el) throw new Error('preview confirm not rendered');
        return el;
      });
      expect(orderApi.reorder).not.toHaveBeenCalled();
      fireEvent.click(confirmBtn);
      await waitFor(() => expect(orderApi.reorder).toHaveBeenCalledWith(90));
      unmount();
    } finally {
      (hasStoredValue as jest.Mock).mockImplementation(() => false);
    }
  });

  it('builds structured OrderReorderResponse diff for guest reorders and opens ReorderSummaryModal on stock/price/unavailability changes', async () => {
    const { hasStoredValue } = require('../utils/safeStorage');
    const { dispatchDomEvent } = require('../utils/domEvents');
    const { productApi } = require('../api');
    const { addGuestCartItem } = require('../utils/guestCart');
    (hasStoredValue as jest.Mock).mockImplementation(() => false);
    (addGuestCartItem as jest.Mock).mockImplementation(
      (product: { id: number; name?: string; price?: number; stock?: number }, qty: number, selectedSpecs?: string, price?: number) => ({
        id: -product.id,
        productId: product.id,
        productName: product.name,
        quantity: product.stock !== undefined ? Math.min(qty, product.stock) : qty,
        price: price ?? product.price ?? 0,
        selectedSpecs,
      }),
    );
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [
          { id: 21, productId: 601, quantity: 4, price: 100, productName: 'Deluxe Carrier' },
          { id: 22, productId: 602, quantity: 1, price: 35, productName: 'Sold Out Collar' },
        ],
        order: makeTrackedOrder({
          id: 95,
          orderNo: 'SO202606080095',
          status: 'COMPLETED',
          guestOrder: true,
        }),
      },
    });
    (productApi.getByIds as jest.Mock).mockResolvedValueOnce({
      data: [
        { id: 601, name: 'Deluxe Carrier', price: 120, effectivePrice: 120, stock: 2, status: 'ACTIVE' },
        { id: 602, name: 'Sold Out Collar', price: 35, effectivePrice: 35, stock: 0, status: 'ACTIVE' },
      ],
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080095' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    const reorderBtn = await screen.findByRole('button', { name: /Buy again/i });
    fireEvent.click(reorderBtn);

    await waitFor(() => {
      expect(document.querySelector('[data-reorder-summary-modal="true"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-profile-reorder-adjusted="true"]')).not.toBeNull();
    expect(document.querySelector('[data-profile-reorder-unavailable="true"]')).not.toBeNull();
    expect(document.querySelector('[data-profile-reorder-price-changes="true"]')).not.toBeNull();
    expect(dispatchDomEvent).not.toHaveBeenCalledWith('shop:open-cart');
    unmount();
  });

  it('opens CartDrawer directly without ReorderSummaryModal when guest reorder has zero diffs', async () => {
    const { hasStoredValue } = require('../utils/safeStorage');
    const { dispatchDomEvent } = require('../utils/domEvents');
    const { productApi } = require('../api');
    const { addGuestCartItem } = require('../utils/guestCart');
    (hasStoredValue as jest.Mock).mockImplementation(() => false);
    (addGuestCartItem as jest.Mock).mockImplementation(
      (product: { id: number; name?: string; price?: number; stock?: number }, qty: number, selectedSpecs?: string, price?: number) => ({
        id: -product.id,
        productId: product.id,
        productName: product.name,
        quantity: product.stock !== undefined ? Math.min(qty, product.stock) : qty,
        price: price ?? product.price ?? 0,
        selectedSpecs,
      }),
    );
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [
          { id: 31, productId: 701, quantity: 2, price: 80, productName: 'Clean Reorder Bed' },
        ],
        order: makeTrackedOrder({
          id: 96,
          orderNo: 'SO202606080096',
          status: 'COMPLETED',
          guestOrder: true,
        }),
      },
    });
    (productApi.getByIds as jest.Mock).mockResolvedValueOnce({
      data: [
        { id: 701, name: 'Clean Reorder Bed', price: 80, effectivePrice: 80, stock: 10, status: 'ACTIVE' },
      ],
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080096' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    const reorderBtn = await screen.findByRole('button', { name: /Buy again/i });
    fireEvent.click(reorderBtn);

    await waitFor(() => {
      expect(dispatchDomEvent).toHaveBeenCalledWith('shop:open-cart');
    });
    expect(document.querySelector('[data-reorder-summary-modal="true"]')).toBeNull();
    unmount();
  });

  it('shows Guest-to-Member Loyalty CTA card for unauthenticated guest tracked orders and routes to /register with redirect and email', async () => {
    const { hasStoredValue } = require('../utils/safeStorage');
    const { Route, Routes, useLocation } = require('react-router-dom');
    (hasStoredValue as jest.Mock).mockImplementation(() => false);
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [],
        order: makeTrackedOrder({
          id: 97,
          orderNo: 'SO202606080097',
          status: 'PENDING_SHIPMENT',
          guestOrder: true,
        }),
      },
    });

    const RegisterProbe: React.FC = () => {
      const location = useLocation();
      return <div data-testid="tracking-register-target">{`${location.pathname}${location.search}`}</div>;
    };

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <Routes>
          <Route path="/track-order" element={<OrderTracking />} />
          <Route path="/register" element={<RegisterProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080097' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    const joinCard = await waitFor(() => {
      const el = document.querySelector('[data-order-tracking-guest-join="true"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const ctaBtn = joinCard.querySelector('button') as HTMLButtonElement;
    fireEvent.click(ctaBtn);

    const probe = await screen.findByTestId('tracking-register-target');
    expect(probe).toHaveTextContent('/register?redirect=%2Ftrack-order%3ForderNo%3DSO202606080097&email=guest%40example.com');
    unmount();
  });

  it('fetches live guest return preview on modal open, recalculates on quantity change, and degrades gracefully without blocking submit', async () => {
    const { hasStoredValue } = require('../utils/safeStorage');
    (hasStoredValue as jest.Mock).mockImplementation(() => false);
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        guestAccessToken: 'guest-tok-98',
        items: [
          { id: 41, productId: 801, quantity: 3, price: 100, productName: 'Orthopedic Mat' },
        ],
        order: makeTrackedOrder({
          id: 98,
          orderNo: 'SO202606080098',
          status: 'DELIVERED',
          totalAmount: 300,
          guestOrder: true,
          returnable: true,
        }),
      },
    });
    (orderApi.previewGuestReturn as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          estimatedRefundAmount: 300,
          remainingRefundable: 0,
          isFullReturn: true,
          withinReturnWindow: false,
          returnDeadline: '2026-05-01T00:00:00Z',
          willReleaseCoupon: true,
          estimatedLoyaltyClawbackPoints: 15,
          lineBreakdown: [],
        },
      })
      .mockRejectedValueOnce(new Error('Preview temporarily down'));

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080098' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    const openReturnBtn = await screen.findByRole('button', { name: /Return order/i });
    fireEvent.click(openReturnBtn);

    await waitFor(() => {
      expect(orderApi.previewGuestReturn).toHaveBeenCalledWith(
        98,
        expect.objectContaining({
          guestEmail: 'guest@example.com',
          orderNo: 'SO202606080098',
          guestAccessToken: 'guest-tok-98',
        }),
        { signal: expect.any(AbortSignal) },
      );
    }, { timeout: 2000 });

    await waitFor(() => {
      expect(document.querySelector('[data-order-tracking-return-preview="true"]')).not.toBeNull();
      expect(document.querySelector('[data-return-preview-estimated="true"]')).toHaveTextContent('$300.00');
      expect(document.querySelector('[data-return-preview-remaining="true"]')).toHaveTextContent('$0.00');
      expect(document.querySelector('[data-return-preview-coupon-released="true"]')).not.toBeNull();
      expect(document.querySelector('[data-return-preview-points-clawback="true"]')).not.toBeNull();
      expect(document.querySelector('[data-return-preview-window-closed="true"]')).not.toBeNull();
    });

    const itemCheckbox = document.querySelector('[data-order-tracking-return-items="true"] input[type="checkbox"]') as HTMLInputElement;
    expect(itemCheckbox).not.toBeNull();
    fireEvent.click(itemCheckbox);
    expect(document.querySelector('[data-return-preview-estimated="true"]')).toBeNull();

    await waitFor(() => {
      expect(orderApi.previewGuestReturn).toHaveBeenCalledWith(
        98,
        expect.objectContaining({
          items: [{ orderItemId: 41, quantity: 3 }],
          guestEmail: 'guest@example.com',
          orderNo: 'SO202606080098',
          guestAccessToken: 'guest-tok-98',
        }),
        { signal: expect.any(AbortSignal) },
      );
    }, { timeout: 2000 });

    await waitFor(() => {
      expect(document.querySelector('[data-return-preview-unavailable="true"]')).not.toBeNull();
    });

    // Degraded preview must not block form submission once reason is valid
    const reasonInput = document.querySelector('.order-tracking-page__returnModal textarea') as HTMLTextAreaElement;
    expect(reasonInput).not.toBeNull();
    fireEvent.change(reasonInput, { target: { value: 'Received damaged item on delivery' } });
    const modalButtons = Array.from(document.querySelectorAll('.order-tracking-page__returnModal button'));
    const submitReturnBtn = modalButtons.find((btn) => btn.textContent?.includes('Return order') && !btn.textContent?.includes('Cancel')) as HTMLButtonElement | undefined;
    expect(submitReturnBtn).toBeTruthy();
    expect(submitReturnBtn).not.toBeDisabled();
    unmount();
  });

  it('calls authenticated orderApi.previewReturn when signed-in owner opens OrderTracking return modal', async () => {
    const { hasStoredValue } = require('../utils/safeStorage');
    (hasStoredValue as jest.Mock).mockImplementation(() => true);
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [
          { id: 51, productId: 901, quantity: 2, price: 75, productName: 'Travel Carrier' },
        ],
        order: makeTrackedOrder({
          id: 99,
          orderNo: 'SO202606080099',
          status: 'COMPLETED',
          totalAmount: 150,
          guestOrder: false,
          returnable: true,
        }),
      },
    });
    (orderApi.previewReturn as jest.Mock).mockResolvedValueOnce({
      data: {
        estimatedRefundAmount: 150,
        remainingRefundable: 0,
        isFullReturn: true,
        withinReturnWindow: true,
        returnDeadline: '2026-12-30T00:00:00Z',
        willReleaseCoupon: false,
        estimatedLoyaltyClawbackPoints: 0,
        lineBreakdown: [],
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080099' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'member@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    const openReturnBtn = await screen.findByRole('button', { name: /Return order/i });
    fireEvent.click(openReturnBtn);

    await waitFor(() => {
      expect(orderApi.previewReturn).toHaveBeenCalledWith(99, undefined, { signal: expect.any(AbortSignal) });
    }, { timeout: 2000 });
    await waitFor(() => {
      expect(document.querySelector('[data-return-preview-estimated="true"]')).toHaveTextContent('$150.00');
    });
    unmount();
  });

  it('gives DELIVERED orders full post-delivery assurance parity and renders Write a Review CTA for signed-in owners', async () => {
    const deliveredDescriptor = resolveOrderTrackingAssurancePlanDescriptor({
      t: (key, params) => (params && 'count' in params ? `${key}:${params.count}` : key),
      order: makeTrackedOrder({ status: 'DELIVERED' }) as OrderCustomer,
      detailsRestricted: false,
      items: [{ quantity: 2 }],
    });
    expect(deliveredDescriptor).toEqual({
      itemCount: 2,
      title: 'pages.orderTracking.assuranceDeliveredTitle',
      text: 'pages.orderTracking.assuranceDeliveredText:2',
      primaryLabel: 'pages.orderTracking.shopAgain',
      intent: 'shop-again',
    });

    const { hasStoredValue } = require('../utils/safeStorage');
    (hasStoredValue as jest.Mock).mockImplementation(() => true);
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [
          { id: 61, productId: 801, quantity: 1, price: 120, productName: 'Orthopedic Mat' },
          { id: 62, productId: 802, quantity: 1, price: 80, productName: 'Plush Blanket' },
        ],
        order: makeTrackedOrder({
          id: 100,
          orderNo: 'SO202606080100',
          status: 'DELIVERED',
          totalAmount: 200,
          guestOrder: false,
          returnable: true,
        }),
      },
    });

    const ProductLocationProbe: React.FC = () => {
      const loc = useLocation();
      return <div data-testid="review-target">{`${loc.pathname}${loc.hash}`}</div>;
    };

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <Routes>
          <Route path="/track-order" element={<OrderTracking />} />
          <Route path="/products/:id" element={<ProductLocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080100' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'member@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    const writeReviewBtn = await waitFor(() => {
      const el = container.querySelector('[data-order-tracking-write-review="true"]') as HTMLButtonElement | null;
      expect(el).not.toBeNull();
      return el as HTMLButtonElement;
    });
    expect(writeReviewBtn).toHaveTextContent('Write a review');

    // DELIVERED assurance parity: post-delivery copy, Shop again primary CTA, and secondary Contact support button
    const assuranceSection = container.querySelector('.order-tracking-page__assurance') as HTMLElement;
    expect(assuranceSection).toHaveTextContent('Ready for reorder or support');
    expect(assuranceSection).toHaveTextContent('2 item(s) were delivered.');
    expect(assuranceSection).toHaveTextContent('Shop again');
    expect(assuranceSection).toHaveTextContent('Contact support');

    // Per-item review link also renders for multi-item orders
    expect(container.querySelector('[data-order-tracking-item-review="801"]')).toHaveTextContent('Write item review');
    expect(container.querySelector('[data-order-tracking-item-review="802"]')).toHaveTextContent('Write item review');

    fireEvent.click(writeReviewBtn);
    const probe = await screen.findByTestId('review-target');
    expect(probe).toHaveTextContent('/products/801#reviews');
    unmount();
  });

  it('hides Write a Review CTA for guest viewers on DELIVERED orders', async () => {
    const { hasStoredValue } = require('../utils/safeStorage');
    (hasStoredValue as jest.Mock).mockImplementation(() => false);
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        detailsRestricted: false,
        items: [
          { id: 71, productId: 905, quantity: 1, price: 99, productName: 'Guest Toy' },
        ],
        order: makeTrackedOrder({
          id: 101,
          orderNo: 'SO202606080101',
          status: 'DELIVERED',
          totalAmount: 99,
          guestOrder: true,
        }),
      },
    });

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080101' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => {
      expect(container.querySelector('.order-tracking-page__assurance')).toHaveTextContent('Ready for reorder or support');
    });
    expect(container.querySelector('[data-order-tracking-write-review="true"]')).toBeNull();
    expect(container.querySelector('[data-order-tracking-item-review="905"]')).toBeNull();
    unmount();
  });

  it('renders customer-safe milestone timeline and withdraws RETURN_REQUESTED orders back to COMPLETED', async () => {
    const { hasStoredValue } = require('../utils/safeStorage');
    (hasStoredValue as jest.Mock).mockImplementation(() => true);
    (orderApi.track as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          detailsRestricted: false,
          items: [{ id: 81, productId: 901, quantity: 1, price: 150, productName: 'Orthopedic Bed' }],
          order: makeTrackedOrder({
            id: 220,
            orderNo: 'SO202606080220',
            status: 'RETURN_REQUESTED',
            totalAmount: 150,
            guestOrder: false,
            returnReason: 'Too small for pet',
          }),
        },
      })
      .mockResolvedValueOnce({
        data: {
          detailsRestricted: false,
          items: [{ id: 81, productId: 901, quantity: 1, price: 150, productName: 'Orthopedic Bed' }],
          order: makeTrackedOrder({
            id: 220,
            orderNo: 'SO202606080220',
            status: 'COMPLETED',
            totalAmount: 150,
            guestOrder: false,
          }),
        },
      });
    (orderApi.getTimeline as jest.Mock).mockResolvedValue({
      data: [
        { type: 'ORDER_CREATED', source: 'ORDER', title: 'Order placed', detail: 'Paid via Stripe', timestamp: '2026-12-01T10:00:00Z' },
        { type: 'RETURN_REQUESTED', source: 'RETURN', title: 'Return requested', detail: 'Too small for pet', timestamp: '2026-12-02T12:00:00Z' },
      ],
    });
    (orderApi.cancelReturn as jest.Mock).mockResolvedValueOnce({
      data: makeTrackedOrder({
        id: 220,
        orderNo: 'SO202606080220',
        status: 'COMPLETED',
        totalAmount: 150,
        guestOrder: false,
      }),
    });

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080220' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'buyer@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => {
      expect(container.querySelector('[data-order-tracking-timeline="true"]')).toHaveTextContent('Order placed');
    });
    const withdrawBtn = container.querySelector('[data-order-tracking-withdraw-return="true"]') as HTMLButtonElement;
    expect(withdrawBtn).not.toBeNull();
    fireEvent.click(withdrawBtn);

    const confirmWithdrawBtns = await screen.findAllByRole('button', { name: /pages\.orderTracking\.withdrawReturn/i });
    fireEvent.click(confirmWithdrawBtns[confirmWithdrawBtns.length - 1]);

    await waitFor(() => {
      expect(orderApi.cancelReturn).toHaveBeenCalledWith(220, undefined);
    });
    unmount();
  });

  it('does not redirect to an expired payment link returned by the provider', async () => {
    const orderNo = 'SO202606080231';
    (orderApi.track as jest.Mock).mockResolvedValueOnce({ data: {
      restricted: false,
      order: makeTrackedOrder({ id: 231, orderNo, status: 'PENDING_PAYMENT', paymentMethod: 'STRIPE', guestOrder: true }),
      items: [],
    } });
    (paymentApi.getByOrder as jest.Mock).mockResolvedValueOnce({ data: [] });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: [{ code: 'STRIPE', market: 'GLOBAL' }] });
    (paymentApi.create as jest.Mock).mockResolvedValueOnce({ data: {
      status: 'PENDING', paymentUrl: 'https://pay.example/old', expiresAt: '2001-01-01T00:00:00Z',
    } });
    render(<MemoryRouter initialEntries={['/track-order']}><OrderTracking /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: orderNo } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);
    fireEvent.click(await screen.findByRole('button', { name: /^Continue payment/ }));
    await waitFor(() => expect(paymentApi.create).toHaveBeenCalledTimes(1));
    expect(navigateToCommercialPaymentUrl).not.toHaveBeenCalled();
  });

  it('only cancels unpaid guest orders after confirmation and never uses the refund route', async () => {
    const orderNo = 'SO202606080230';
    (orderApi.track as jest.Mock).mockResolvedValueOnce({ data: {
      restricted: false,
      order: makeTrackedOrder({ id: 230, orderNo, status: 'PENDING_PAYMENT', paymentMethod: 'STRIPE', guestOrder: true }),
      items: [{ id: 1, productId: 10, productName: 'Bed', price: 150, quantity: 1 }],
    } });
    (orderApi.cancelPending as jest.Mock).mockRejectedValueOnce(new Error('Order already paid'));
    render(<MemoryRouter initialEntries={['/track-order']}><OrderTracking /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: orderNo } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);
    fireEvent.click(await screen.findByRole('button', { name: /^Cancel order/ }));
    expect(orderApi.cancelPending).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: /^pages.checkout.rollbackPaymentAction:/ }));
    await waitFor(() => expect(orderApi.cancelPending).toHaveBeenCalledWith(230, 'guest@example.com', orderNo));
    expect(orderApi.cancel).not.toHaveBeenCalled();
  });

  it('switches payment method on a pending guest order via orderApi.updatePaymentMethod', async () => {
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        restricted: false,
        order: makeTrackedOrder({
          id: 230,
          orderNo: 'SO202606080230',
          status: 'PENDING_PAYMENT',
          paymentMethod: 'STRIPE',
          guestOrder: true,
        }),
        items: [{ id: 1, productId: 10, productName: 'Orthopedic Bed', price: 150, quantity: 1 }],
      },
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValueOnce({
      data: [
        { code: 'STRIPE', displayName: 'Stripe', market: 'GLOBAL', recommended: true },
        { code: 'SPEI', displayName: 'SPEI', market: 'MX', recommended: false },
      ],
    });
    (orderApi.updatePaymentMethod as jest.Mock).mockResolvedValueOnce({
      data: makeTrackedOrder({
        id: 230,
        orderNo: 'SO202606080230',
        status: 'PENDING_PAYMENT',
        paymentMethod: 'SPEI',
        guestOrder: true,
      }),
    });

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080230' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'guest@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => {
      expect(paymentApi.getChannels).toHaveBeenCalledTimes(1);
    });

    const selectTrigger = await waitFor(() => {
      const btn = container.querySelector('.order-tracking-page__paymentSwitch .shop-select') as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      return btn as HTMLButtonElement;
    });
    fireEvent.click(selectTrigger);
    const speiOption = await screen.findByRole('option', { name: /SPEI/i });
    fireEvent.click(speiOption);

    const switchBtn = container.querySelector('[data-order-tracking-switch-payment-method="true"]') as HTMLButtonElement;
    expect(switchBtn).not.toBeNull();
    expect(switchBtn.disabled).toBe(false);
    fireEvent.click(switchBtn);

    await waitFor(() => {
      expect(orderApi.updatePaymentMethod).toHaveBeenCalledWith(230, 'SPEI', {
        email: 'guest@example.com',
        orderNo: 'SO202606080230',
        guestAccessToken: undefined,
      });
    });
    unmount();
  });

  it('lets a signed-in shopper claim a tracked guest order directly from OrderTracking', async () => {
    const { hasStoredValue } = require('../utils/safeStorage');
    (hasStoredValue as jest.Mock).mockImplementation((key: string) => key === 'token');
    (orderApi.track as jest.Mock).mockResolvedValue({
      data: {
        restricted: false,
        order: makeTrackedOrder({
          id: 240,
          orderNo: 'SO202606080240',
          status: 'PAID',
          totalAmount: 199,
          guestOrder: true,
        }),
        items: [{ id: 1, productId: 10, productName: 'Cat Tree', price: 199, quantity: 1 }],
      },
    });
    (orderApi.claimGuestOrder as jest.Mock).mockResolvedValueOnce({
      data: {
        claimedCount: 1,
        claimedOrderNos: ['SO202606080240'],
        totalPointsAwarded: 199,
        newPointsBalance: 499,
        tier: 'SILVER',
      },
    });

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/track-order']}>
        <OrderTracking />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: 'SO202606080240' } });
    fireEvent.change(screen.getByLabelText('Checkout email'), { target: { value: 'member@example.com' } });
    fireEvent.submit(document.querySelector('form')!);

    const claimBtn = await waitFor(() => {
      const btn = container.querySelector('[data-order-tracking-claim-guest-btn="true"]') as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      return btn as HTMLButtonElement;
    });
    fireEvent.click(claimBtn);

    await waitFor(() => {
      expect(orderApi.claimGuestOrder).toHaveBeenCalledWith({ orderNo: 'SO202606080240' });
    });
    (hasStoredValue as jest.Mock).mockImplementation(() => false);
    unmount();
  });
});
