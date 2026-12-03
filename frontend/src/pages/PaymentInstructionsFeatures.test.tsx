import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import PaymentInstructions, { formatPaymentCountdown } from './PaymentInstructions';
import { orderApi, paymentApi } from '../api';
import { getLocalStorageItem } from '../utils/safeStorage';
import { loadGuestSupportContext } from '../utils/guestSupportContext';

jest.mock('../api', () => ({
  createApiAbortController: () => new globalThis.AbortController(),
  orderApi: {
    getMineByOrderNo: jest.fn(),
    getMinePage: jest.fn(),
    track: jest.fn(),
  },
  paymentApi: {
    create: jest.fn(),
    getChannels: jest.fn(),
    getLatestByOrder: jest.fn(),
    sync: jest.fn(),
  },
}));

jest.mock('../i18n', () => {
  const labels: Record<string, string> = {
    'common.loading': 'Loading...',
    'common.siteDescription': 'ShopMX',
    'common.siteTitle': 'ShopMX',
    'nav.ariaHome': 'Home',
    'nav.coupons': 'Coupons',
    'nav.trackOrder': 'Track order',
    'pages.checkout.paymentRecoveryExpired': 'Expired',
    'pages.payment.secureEyebrow': 'Secure checkout',
    'pages.paymentInstructions.amount': 'Amount',
    'pages.paymentInstructions.backToOrders': 'View orders',
    'pages.paymentInstructions.channel': 'Payment channel',
    'pages.paymentInstructions.copyOrderNo': 'Copy order no',
    'pages.paymentInstructions.copyOrderNoFailed': 'Could not copy order number',
    'pages.paymentInstructions.expiredText': 'Create a new payment from your orders.',
    'pages.paymentInstructions.expiredTitle': 'Payment window expired',
    'pages.paymentInstructions.expiresAt': 'Payment window',
    'pages.paymentInstructions.expiringSoonText': 'Complete payment within {minutes} minutes.',
    'pages.paymentInstructions.expiringSoonTitle': 'Payment expiring soon',
    'pages.paymentInstructions.expiryFallback': 'Available for a limited time',
    'pages.paymentInstructions.manualChannel': 'Manual payment',
    'pages.paymentInstructions.nextTitle': 'Next steps',
    'pages.paymentInstructions.notice': 'Only pay using the order number shown here.',
    'pages.paymentInstructions.openPayment': 'Open secure payment',
    'pages.paymentInstructions.orderNo': 'Order number',
    'pages.paymentInstructions.orderNoCopied': 'Copied',
    'pages.paymentInstructions.paidText': 'This order is paid.',
    'pages.paymentInstructions.paidTitle': 'Payment confirmed',
    'pages.paymentInstructions.paymentLink': 'Payment link',
    'pages.paymentInstructions.pendingText': 'Waiting for payment confirmation.',
    'pages.paymentInstructions.pendingTitle': 'Payment pending',
    'pages.paymentInstructions.printVoucher': 'Print Payment Voucher',
    'pages.paymentInstructions.recoveryEyebrow': 'Payment recovery',
    'pages.paymentInstructions.refreshStatus': 'Refresh payment status',
    'pages.paymentInstructions.retryOrSwitchPayment': 'Retry / Switch Payment Method',
    'pages.paymentInstructions.retryVerify': 'Retry verification',
    'pages.paymentInstructions.statusLabel': 'Payment status',
    'pages.paymentInstructions.switchPaymentMethodHint': 'This payment expired or failed. Start a new payment attempt or choose another method.',
    'pages.paymentInstructions.stepOne': 'Complete payment.',
    'pages.paymentInstructions.stepThree': 'Contact support.',
    'pages.paymentInstructions.stepTwo': 'Track order.',
    'pages.paymentInstructions.stickyContinueShopping': 'Keep shopping',
    'pages.paymentInstructions.stickyOpenPayment': 'Open secure payment',
    'pages.paymentInstructions.stickyRecovery': 'Payment recovery actions',
    'pages.paymentInstructions.stickyRefresh': 'Refresh status',
    'pages.paymentInstructions.stickyTrackOrder': 'Track order',
    'pages.paymentInstructions.subtitle': 'Your order is reserved.',
    'pages.paymentInstructions.title': 'Complete your payment',
    'pages.paymentInstructions.trustSecureText': 'Encrypted',
    'pages.paymentInstructions.trustSecureTitle': 'Encrypted gateway',
    'pages.paymentInstructions.trustSupportText': 'Support ready',
    'pages.paymentInstructions.trustSupportTitle': 'Need help',
    'pages.paymentInstructions.trustTitle': 'Payment trust signals',
    'pages.paymentInstructions.trustTrackText': 'Track anytime',
    'pages.paymentInstructions.trustTrackTitle': 'Track anytime',
    'pages.productDetail.limitedTimeCountdown': 'Ends in',
    'pages.profile.contactSupport': 'Contact support',
    'pages.profile.paymentRefundedTitle': 'Payment refunded',
    'pages.profile.paymentRefundedNext': 'Refund completed.',
    'pages.profile.paymentRefundingTitle': 'Refund in progress',
    'pages.profile.paymentRefundingText': 'Refund is processing.',
    'status.DELIVERED': 'Delivered',
    'status.PENDING': 'Pending',
    'status.RETURN_REFUNDING': 'Refund in progress',
    'status.RETURNED': 'Returned',
  };
  const t = (key: string, params?: Record<string, string | number>) => {
    let text = labels[key] || (params && 'defaultValue' in params ? String(params.defaultValue) : key);
    Object.entries(params || {}).forEach(([name, value]) => {
      text = text.replace(`{${name}}`, String(value));
    });
    return text;
  };
  return {
    useLanguage: () => ({ language: 'en', t }),
  };
});

jest.mock('../utils/safeStorage', () => ({
  getLocalStorageItem: jest.fn((key: string) => (key === 'token' ? 'test-token' : null)),
}));

jest.mock('../utils/guestSupportContext', () => ({
  loadGuestSupportContext: jest.fn(() => null),
  normalizeGuestSupportContext: jest.fn(() => null),
  saveGuestSupportContext: jest.fn(),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

describe('PaymentInstructions countdown and copy order number', () => {
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-28T12:00:00.000Z'));
    jest.clearAllMocks();
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'test-token' : null));
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    jest.useRealTimers();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: originalClipboard,
    });
  });

  it('formats remaining countdown milliseconds cleanly', () => {
    expect(formatPaymentCountdown(0)).toBe('00:00');
    expect(formatPaymentCountdown(-5000)).toBe('00:00');
    expect(formatPaymentCountdown(65_000)).toBe('01:05');
    expect(formatPaymentCountdown(3_661_000)).toBe('01:01:01');
  });

  it('ticks down to expiresAt, transitions gracefully to expired, and clears setInterval on unmount', async () => {
    const clearIntervalSpy = jest.spyOn(window, 'clearInterval');
    (orderApi.getMineByOrderNo as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 101,
        orderNo: 'ORD-20261128-1001',
        status: 'PENDING_PAYMENT',
        totalAmount: 599,
        paymentMethod: 'MERCADO_PAGO',
        currency: 'MXN',
      },
    });
    (paymentApi.getLatestByOrder as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 202,
        orderId: 101,
        status: 'PENDING',
        channel: 'MERCADO_PAGO',
        amount: 599,
        currency: 'MXN',
        paymentUrl: 'https://mercadopago.com.mx/checkout/v1/redirect',
        expiresAt: '2026-11-28T12:00:03.000Z',
      },
    });

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/payment/ORD-20261128-1001']}>
        <Routes>
          <Route path="/payment/:orderNo" element={<PaymentInstructions />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-payment-countdown="active"]')).toHaveTextContent('Ends in 00:03');
    });
    // Modern order/payment responses include currency, so the page should not
    // fetch the global channel catalogue just to render the payment state.
    expect(paymentApi.getChannels).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(container.querySelector('[data-payment-countdown="active"]')).toHaveTextContent('Ends in 00:02');

    act(() => {
      jest.advanceTimersByTime(2000);
    });
    await waitFor(() => {
      expect(container.querySelector('[data-payment-countdown="expired"]')).toHaveTextContent('Expired');
    });

    unmount();
    expect(clearIntervalSpy).toHaveBeenCalled();
    clearIntervalSpy.mockRestore();
  });

  it('copies the order number in one click and shows clear copied feedback', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    (orderApi.getMineByOrderNo as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 102,
        orderNo: 'ORD-20261128-2002',
        status: 'PENDING_PAYMENT',
        totalAmount: 899,
        paymentMethod: 'MERCADO_PAGO',
        currency: 'MXN',
      },
    });
    (paymentApi.getLatestByOrder as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 203,
        orderId: 102,
        status: 'PENDING',
        channel: 'MERCADO_PAGO',
        amount: 899,
        currency: 'MXN',
        expiresAt: '2026-11-28T12:30:00.000Z',
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/payment/ORD-20261128-2002']}>
        <Routes>
          <Route path="/payment/:orderNo" element={<PaymentInstructions />} />
        </Routes>
      </MemoryRouter>,
    );

    const copyBtn = await screen.findByRole('button', { name: /Copy order no: ORD-20261128-2002/i });
    expect(copyBtn).toHaveAttribute('data-copied', 'false');

    await act(async () => {
      fireEvent.click(copyBtn);
      await Promise.resolve();
    });

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('ORD-20261128-2002'));
    await waitFor(() => expect(copyBtn).toHaveAttribute('data-copied', 'true'));
    expect(copyBtn).toHaveTextContent('Copied');

    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(copyBtn).toHaveAttribute('data-copied', 'false');

    unmount();
  });

  it('renders a direct Retry / Switch Payment Method CTA when payment is FAILED and creates a fresh payment attempt', async () => {
    (orderApi.getMineByOrderNo as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 103,
        orderNo: 'ORD-20261128-3003',
        status: 'PENDING_PAYMENT',
        totalAmount: 450,
        paymentMethod: 'OXXO',
        currency: 'MXN',
      },
    });
    (paymentApi.getLatestByOrder as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 204,
        orderId: 103,
        status: 'FAILED',
        channel: 'OXXO',
        amount: 450,
        currency: 'MXN',
      },
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValueOnce({
      data: [
        { code: 'OXXO', displayName: 'OXXO' },
        { code: 'STRIPE', displayName: 'Stripe' },
      ],
    });
    (paymentApi.create as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 205,
        orderId: 103,
        status: 'PENDING',
        channel: 'OXXO',
        amount: 450,
        currency: 'MXN',
        paymentUrl: 'https://checkout.stripe.com/session/new',
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/payment/ORD-20261128-3003']}>
        <Routes>
          <Route path="/payment/:orderNo" element={<PaymentInstructions />} />
        </Routes>
      </MemoryRouter>,
    );

    const retryButtons = await screen.findAllByRole('button', { name: /Retry \/ Switch Payment Method: Order number: ORD-20261128-3003/i });
    const retryBtn = retryButtons[0];
    expect(retryBtn).toBeInTheDocument();
    expect(screen.getByText('This payment expired or failed. Start a new payment attempt or choose another method.')).toBeInTheDocument();

    fireEvent.click(retryBtn);
    await waitFor(() => expect(paymentApi.getChannels).toHaveBeenCalledTimes(1));

    const modal = screen.getByRole('dialog');
    const confirmBtn = Array.from(modal.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Retry / Switch Payment Method'),
    ) as HTMLButtonElement;
    expect(confirmBtn).toBeTruthy();
    await waitFor(() => expect(confirmBtn).not.toBeDisabled());
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(paymentApi.create).toHaveBeenCalledWith(103, 'OXXO', undefined, 'ORD-20261128-3003'));
    unmount();
  });

  it('renders a Print Payment Voucher button that triggers window.print()', async () => {
    const printSpy = jest.fn();
    const originalPrint = window.print;
    Object.defineProperty(window, 'print', {
      configurable: true,
      value: printSpy,
    });

    (orderApi.getMineByOrderNo as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 104,
        orderNo: 'ORD-20261128-4004',
        status: 'PENDING_PAYMENT',
        totalAmount: 750,
        paymentMethod: 'OXXO',
        currency: 'MXN',
      },
    });
    (paymentApi.getLatestByOrder as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 206,
        orderId: 104,
        status: 'PENDING',
        channel: 'OXXO',
        amount: 750,
        currency: 'MXN',
        paymentUrl: 'https://oxxo.example.com/voucher/4004',
      },
    });

    try {
      const { container, unmount } = render(
        <MemoryRouter initialEntries={['/payment/ORD-20261128-4004']}>
          <Routes>
            <Route path="/payment/:orderNo" element={<PaymentInstructions />} />
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(container.querySelector('[data-payment-print-voucher="true"]')).toBeInTheDocument();
      });
      const printBtn = container.querySelector('[data-payment-print-voucher="true"]') as HTMLButtonElement;
      expect(printBtn).toHaveTextContent('Print Payment Voucher');
      fireEvent.click(printBtn);
      expect(printSpy).toHaveBeenCalledTimes(1);
      unmount();
    } finally {
      Object.defineProperty(window, 'print', {
        configurable: true,
        value: originalPrint,
      });
    }
  });

  it('shows Guest-to-Member Loyalty CTA card on paid guest payment page and links to /register with redirect and email', async () => {
    (getLocalStorageItem as jest.Mock).mockImplementation(() => null);
    (loadGuestSupportContext as jest.Mock).mockReturnValue({
      orderNo: 'ORD-20261128-5005',
      email: 'guest@example.com',
    });
    (orderApi.track as jest.Mock).mockResolvedValueOnce({
      data: {
        order: {
          id: 105,
          orderNo: 'ORD-20261128-5005',
          status: 'PENDING_SHIPMENT',
          totalAmount: 420,
          paymentMethod: 'STRIPE',
          currency: 'MXN',
          guestOrder: true,
        },
        items: [],
      },
    });
    (paymentApi.getLatestByOrder as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 207,
        orderId: 105,
        status: 'PAID',
        channel: 'STRIPE',
        amount: 420,
        currency: 'MXN',
      },
    });

    const RegisterLocationProbe: React.FC = () => {
      const location = useLocation();
      return <div data-testid="register-target">{`${location.pathname}${location.search}`}</div>;
    };

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/payment/ORD-20261128-5005']}>
        <Routes>
          <Route path="/payment/:orderNo" element={<PaymentInstructions />} />
          <Route path="/register" element={<RegisterLocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const joinCard = await waitFor(() => {
      const el = container.querySelector('[data-payment-guest-join="true"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const ctaBtn = joinCard.querySelector('button') as HTMLButtonElement;
    fireEvent.click(ctaBtn);

    const registerProbe = await screen.findByTestId('register-target');
    expect(registerProbe).toHaveTextContent('/register?redirect=%2Ftrack-order%3ForderNo%3DORD-20261128-5005&email=guest%40example.com');
    unmount();
  });

  it('treats DELIVERED orders without a separate PAID payment record as fulfilled and localizes DELIVERED status', async () => {
    (orderApi.getMineByOrderNo as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 106,
        orderNo: 'ORD-20261128-6006',
        status: 'DELIVERED',
        totalAmount: 680,
        paymentMethod: 'STRIPE',
        currency: 'MXN',
      },
    });
    (paymentApi.getLatestByOrder as jest.Mock).mockRejectedValueOnce({ response: { status: 404 } });

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/payment/ORD-20261128-6006']}>
        <Routes>
          <Route path="/payment/:orderNo" element={<PaymentInstructions />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Payment confirmed').length).toBeGreaterThan(0);
      expect(screen.getAllByText('This order is paid.').length).toBeGreaterThan(0);
      expect(screen.getByText('Delivered')).toBeInTheDocument();
    });
    expect(screen.queryByText('Payment pending')).not.toBeInTheDocument();
    expect(container.querySelector('[data-payment-countdown="active"]')).toBeNull();
    unmount();
  });
});
