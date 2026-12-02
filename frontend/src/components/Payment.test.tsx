import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Payment } from './Payment';
import { paymentApi } from '../api';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  paymentApi: { getChannels: jest.fn(), create: jest.fn() },
}));

const mockUseMarket = jest.fn(() => ({
  currency: 'MXN' as string | undefined,
  formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => mockUseMarket(),
}));

jest.mock('../i18n', () => {
  const labels: Record<string, string> = {
    'common.loading': 'Loading...',
    'common.retry': 'Retry',
    'nav.currency': 'Currency',
    'pages.adminOrders.orderLabel': 'Order',
    'pages.checkout.paymentConfidenceTitle': 'Payment confidence',
    'pages.checkout.paymentMethod': 'Payment method',
    'pages.checkout.paymentRequired': 'Select payment',
    'pages.checkout.paymentUnavailable': 'Payment methods are temporarily unavailable',
    'pages.checkout.paymentUnavailableDescription': 'Please try again later.',
    'pages.checkout.mxnBillingDisclosure': 'Displayed in {currency}; final payment settles in MXN ({amount}).',
    'pages.cart.fxRateNotice': 'Exchange rates are indicative.',
    'pages.payment.amount': 'Amount {amount}',
    'pages.payment.channelFallback': 'Secure payment channel',
    'pages.payment.confirm': 'Confirm payment',
    'pages.payment.encrypted': 'Encrypted',
    'pages.paymentInstructions.orderNo': 'Order no',
    'pages.payment.localMethods': 'Local methods',
    'pages.payment.secureEyebrow': 'Secure checkout',
    'pages.payment.secureSubtitle': 'Payment protected',
    'pages.payment.title': 'Payment',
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

jest.mock('../utils/paymentMethods', () => ({
  createPaymentMethodOptions: (_t: unknown, channels: Array<{ code: string; displayName?: string }>) =>
    channels.map((channel) => ({
      label: channel.displayName || channel.code,
      value: channel.code,
    })),
  filterPaymentChannelsForMarket: (channels: Array<Record<string, unknown>> = []) => (Array.isArray(channels) ? channels : []),
  paymentMethodLabel: (method: string) => method,
}));

jest.mock('../utils/paymentRecovery', () => ({
  navigateToCommercialPaymentUrl: jest.fn(() => true),
}));

const channel = {
  code: 'STRIPE',
  displayName: 'Stripe',
  recommended: true,
  enabled: true,
  market: 'US',
};

describe('Payment channel loading', () => {
  beforeEach(() => {
    (paymentApi.getChannels as jest.Mock).mockReset();
    (paymentApi.create as jest.Mock).mockReset();
    mockUseMarket.mockReturnValue({
      currency: 'MXN',
      formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    });
  });

  it('loads configured channels and selects the recommended method', async () => {
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: [channel] });

    render(
      <Payment amount={12.5} orderId={9} onSuccess={jest.fn()} onCancel={jest.fn()} />,
    );

    expect(await screen.findByRole('radio', { name: /Stripe/ })).toBeChecked();
    expect(screen.getByRole('status', { name: /Stripe/ })).toHaveTextContent('Secure payment channel');
  });

  it('ignores channel responses after unmount', async () => {
    let resolveChannels: (value: unknown) => void = () => undefined;
    let requestSignal: AbortSignal | undefined;
    (paymentApi.getChannels as jest.Mock).mockImplementation((options?: { signal?: AbortSignal }) => new Promise((resolve) => {
      requestSignal = options?.signal;
      resolveChannels = resolve;
    }));

    const { unmount } = render(
      <Payment amount={12.5} orderId={9} onSuccess={jest.fn()} onCancel={jest.fn()} />,
    );

    await waitFor(() => expect(requestSignal).toBeDefined());
    unmount();
    expect(requestSignal?.aborted).toBe(true);

    await act(async () => {
      resolveChannels({ data: [channel] });
    });

    await waitFor(() => {
      expect(paymentApi.getChannels).toHaveBeenCalledTimes(1);
    });
  });

  it('shows a channel loading failure and retries the current payment channel request', async () => {
    (paymentApi.getChannels as jest.Mock)
      .mockRejectedValueOnce({ response: { data: { error: 'Gateway unavailable' } } })
      .mockResolvedValueOnce({ data: [channel] });

    render(
      <Payment amount={12.5} orderId={9} onSuccess={jest.fn()} onCancel={jest.fn()} />,
    );

    expect(await screen.findByText('Payment methods are temporarily unavailable')).toBeInTheDocument();
    expect(await screen.findByText('Gateway unavailable')).toBeInTheDocument();
    expect(paymentApi.getChannels).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Retry/ })).not.toHaveClass('ant-btn-loading');
    });
    await userEvent.click(screen.getByRole('button', { name: /Retry/ }));

    expect(await screen.findByRole('radio', { name: /Stripe/ })).toBeChecked();
    expect(paymentApi.getChannels).toHaveBeenCalledTimes(2);
  });

  it('shows a loading state instead of flashing an unavailable warning while payment channels load and provides focus-visible outline', async () => {
    let resolveChannels: (value: unknown) => void = () => undefined;
    (paymentApi.getChannels as jest.Mock).mockImplementation(() => new Promise((resolve) => {
      resolveChannels = resolve;
    }));

    render(
      <Payment amount={12.5} orderId={9} onSuccess={jest.fn()} onCancel={jest.fn()} />,
    );

    expect(screen.getByRole('status', { name: 'Loading...' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Payment methods are temporarily unavailable')).not.toBeInTheDocument();

    await act(async () => {
      resolveChannels({ data: [channel] });
    });

    expect(await screen.findByRole('radio', { name: /Stripe/ })).toBeChecked();
    const css = require('fs').readFileSync(require('path').resolve(__dirname, 'Payment.css'), 'utf8') as string;
    expect(css).toMatch(/\.payment-modal__method:focus-visible\s*\{[\s\S]*?outline:\s*2px solid #124734;[\s\S]*?outline-offset:\s*2px;/);
  });

  it('renders MXN billing disclosure for non-MXN currencies and hides it for MXN', async () => {
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: [channel] });
    mockUseMarket.mockReturnValue({
      currency: 'USD',
      formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    });

    const { unmount } = render(
      <Payment amount={250} orderId={12} orderNo="SO-12" onSuccess={jest.fn()} onCancel={jest.fn()} />,
    );

    expect(await screen.findByRole('radio', { name: /Stripe/ })).toBeChecked();
    const disclosure = document.querySelector('[data-payment-mxn-disclosure="true"]');
    expect(disclosure).not.toBeNull();
    expect(disclosure).toHaveTextContent('Displayed in USD; final payment settles in MXN');
    expect(disclosure).toHaveTextContent('Exchange rates are indicative.');
    unmount();

    mockUseMarket.mockReturnValue({
      currency: 'MXN',
      formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    });
    render(
      <Payment amount={250} orderId={12} orderNo="SO-12" onSuccess={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(await screen.findByRole('radio', { name: /Stripe/ })).toBeChecked();
    expect(document.querySelector('[data-payment-mxn-disclosure="true"]')).toBeNull();
  });

  it('supports roving tabIndex and arrow-key selection/focus navigation in the payment radiogroup', async () => {
    const channels = [
      channel,
      { code: 'OXXO', displayName: 'OXXO', recommended: false, enabled: true, market: 'MX' },
      { code: 'SPEI', displayName: 'SPEI', recommended: false, enabled: true, market: 'MX' },
    ];
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: channels });

    render(
      <Payment amount={120} orderId={15} onSuccess={jest.fn()} onCancel={jest.fn()} />,
    );

    const stripeRadio = await screen.findByRole('radio', { name: /Stripe/ });
    const oxxoRadio = screen.getByRole('radio', { name: /OXXO/ });
    const speiRadio = screen.getByRole('radio', { name: /SPEI/ });

    expect(stripeRadio).toHaveAttribute('tabIndex', '0');
    expect(oxxoRadio).toHaveAttribute('tabIndex', '-1');
    expect(speiRadio).toHaveAttribute('tabIndex', '-1');

    stripeRadio.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(oxxoRadio).toBeChecked();
    expect(oxxoRadio).toHaveAttribute('tabIndex', '0');
    expect(stripeRadio).toHaveAttribute('tabIndex', '-1');
    expect(oxxoRadio).toHaveFocus();

    await userEvent.keyboard('{ArrowRight}');
    expect(speiRadio).toBeChecked();
    expect(speiRadio).toHaveFocus();

    await userEvent.keyboard('{ArrowUp}');
    expect(oxxoRadio).toBeChecked();
    expect(oxxoRadio).toHaveFocus();
  });
});
