import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Seckill from './Seckill';
import { addressApi, paymentApi, productApi, seckillApi, userApi } from '../api';
import { useAuth } from '../hooks/useAuth';
import { useNativeBackHandler } from '../utils/nativeBack';

const mockNavigate = jest.fn();
const mockUseDocumentMeta = jest.fn();
const mockUseMarket = jest.fn();
let mockLanguage = 'en';

jest.setTimeout(15000);

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock('../api', () => ({
  addressApi: { getByUser: jest.fn() },
  createApiAbortController: () => new AbortController(),
  paymentApi: { getChannels: jest.fn() },
  productApi: { getById: jest.fn() },
  seckillApi: {
    getCampaigns: jest.fn(),
    purchase: jest.fn(),
  },
  userApi: { getProfile: jest.fn() },
}));

jest.mock('../hooks/useAuth', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../hooks/useDocumentMeta', () => ({
  useDocumentMeta: (...args: unknown[]) => mockUseDocumentMeta(...args),
}));

jest.mock('../hooks/useDocumentVisibility', () => ({
  useDocumentVisibility: () => true,
}));

jest.mock('../hooks/usePageTitle', () => ({
  usePageTitle: () => undefined,
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => mockUseMarket(),
}));

jest.mock('../i18n', () => {
  const labels: Record<string, string> = {
    'common.close': 'Close',
    'common.loading': 'Loading...',
    'common.siteTitle': 'ShopMX',
    'common.subtotal': 'Subtotal',
    'messages.retry': 'Retry',
    'nav.ariaHome': 'Home',
    'nav.coupons': 'Coupons',
    'pages.cart.browse': 'Browse products',
    'pages.cart.shippingCalculatedAtCheckout': 'Shipping calculated at checkout',
    'pages.checkout.address': 'Shipping address',
    'pages.checkout.defaultAddress': 'Default',
    'pages.checkout.shippingPolicyFreeApplied': 'Free shipping applies to this order.',
    'pages.checkout.shippingPolicyStandardWithThreshold': 'Standard shipping is {fee}; free shipping starts at {threshold}.',
    'pages.checkout.useNewAddress': 'Use new address',
    'pages.productDetail.freeShipping': 'Free shipping',
    'pages.profile.addresses': 'Addresses ({count})',
    'pages.seckill.buyNow': 'Buy now',
    'pages.seckill.chooseOption': 'Choose an option',
    'pages.seckill.choosePayment': 'Choose a method',
    'pages.seckill.confirmPurchase': 'Confirm purchase',
    'pages.seckill.contactEmail': 'Contact email',
    'pages.seckill.countdownDayOne': '1d',
    'pages.seckill.countdownDays': '{count}d',
    'pages.seckill.discountBadge': '-{percent}% OFF',
    'pages.seckill.discountOffBadge': '-{percent}% OFF',
    'pages.seckill.tabAll': 'All Campaigns',
    'pages.seckill.tabLive': 'Live Now',
    'pages.seckill.tabUpcoming': 'Upcoming',
    'pages.seckill.emptyText': 'Come back soon for new campaigns.',
    'pages.seckill.emptyTitle': 'No flash sales yet',
    'pages.seckill.ended': 'Ended',
    'pages.seckill.endsIn': 'Ends in',
    'pages.seckill.estimatedShipping': 'Estimated shipping',
    'pages.seckill.eyebrow': 'Limited-time special price',
    'pages.seckill.limit': 'Limit {count}',
    'pages.seckill.liveCount': '{count} active campaigns',
    'pages.seckill.liveNow': 'active now',
    'pages.seckill.loadFailed': 'Could not load flash sales',
    'pages.seckill.notStarted': 'Not started',
    'pages.seckill.ongoing': 'Live',
    'pages.seckill.orderCreated': 'Order created',
    'pages.seckill.paused': 'Unavailable',
    'pages.seckill.paymentLoading': 'Loading payment methods...',
    'pages.seckill.paymentMethod': 'Payment method',
    'pages.seckill.paymentRequired': 'Choose a payment method',
    'pages.seckill.paymentRetry': 'Retry payment methods',
    'pages.seckill.paymentUnavailable': 'Payment methods unavailable',
    'pages.seckill.paymentUnavailableDescription': 'Payment channel unavailable.',
    'pages.seckill.paymentUnavailableEmpty': 'No payment method available.',
    'pages.seckill.product': 'Product',
    'pages.seckill.quotaReached': 'Limit reached',
    'pages.seckill.userQuotaLeft': 'You can buy {count} more',
    'pages.seckill.purchaseEyebrow': 'Confirm flash-sale purchase',
    'pages.seckill.purchaseFailed': 'Could not complete the purchase',
    'pages.seckill.quantity': 'Quantity',
    'pages.seckill.recipientName': 'Recipient name',
    'pages.seckill.recipientPhone': 'Phone',
    'pages.seckill.remaining': '{count} left',
    'pages.seckill.seoDescription': 'Flash sales',
    'pages.seckill.shippingAddress': 'Shipping address',
    'pages.seckill.shippingCalculated': 'Calculated at payment',
    'pages.seckill.soldOut': 'Sold out',
    'pages.seckill.soldProgress': 'Sold {sold} of {quota}',
    'pages.seckill.startsIn': 'Starts in',
    'pages.seckill.subtitle': 'Limited stock',
    'pages.seckill.title': 'Flash sale',
    'pages.seckill.totalPayable': 'Total payable',
    'pages.seckill.upcoming': 'Upcoming',
    'pages.seckill.windowClosed': 'Window closed',
  };
  const t = (key: string, params?: Record<string, string | number>) => {
    let text = labels[key] || key;
    Object.entries(params || {}).forEach(([name, value]) => {
      text = text.replace(`{${name}}`, String(value));
    });
    return text;
  };
  return {
    useLanguage: () => ({ language: mockLanguage, t }),
  };
});

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

jest.mock('../utils/apiError', () => ({
  getApiErrorMessage: (err: unknown, fallback: string) => (
    err instanceof Error && err.message ? err.message : fallback
  ),
}));

jest.mock('../utils/authRedirect', () => ({
  buildLoginUrlFromWindow: () => '/login?redirect=%2Fseckill',
}));

jest.mock('../utils/mediaAssets', () => ({
  resolveApiAssetUrl: (url?: string) => url || '',
}));

jest.mock('../utils/nativeBack', () => ({
  useNativeBackHandler: jest.fn(),
}));

jest.mock('../utils/nonBlockingError', () => ({
  reportNonBlockingError: jest.fn(),
}));

jest.mock('../utils/productMedia', () => ({
  productImageFallback: '/fallback.png',
  resolveProductImage: (url?: string) => url || '/fallback.png',
}));

const sampleCampaign = {
  id: 1,
  title: 'Weekend Flash Deal',
  subtitle: 'Save while stock lasts',
  status: 'PUBLISHED',
  state: 'ONGOING',
  startAt: new Date(Date.now() - 60_000).toISOString(),
  endAt: new Date(Date.now() + 3_600_000).toISOString(),
  items: [
    {
      id: 10,
      productId: 501,
      productName: 'Deluxe Cat Tree',
      imageUrl: '/tree.png',
      originalPrice: 120,
      seckillPrice: 69,
      quota: 20,
      sold: 15,
      remaining: 5,
      limitPerUser: 2,
    },
  ],
};

const renderSeckill = () => render(
  <MemoryRouter initialEntries={['/seckill']}>
    <Seckill />
  </MemoryRouter>,
);

describe('Seckill page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLanguage = 'en';
    mockNavigate.mockReset();
    mockUseMarket.mockReturnValue({
      currency: 'USD',
      market: { locale: 'en-US', freeShippingThreshold: 100, defaultShippingFee: 8 },
      formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    });
    (useAuth as jest.Mock).mockReturnValue({ token: 'jwt-token', loading: false });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe' }],
    });
    (productApi.getById as jest.Mock).mockResolvedValue({
      data: { id: 501, variants: [] },
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 101,
          recipientName: 'Ana Lopez',
          phone: '5512345678',
          address: 'Av. Reforma 123, CDMX',
          isDefault: true,
        },
        {
          id: 102,
          recipientName: 'Carlos Ruiz',
          phone: '5587654321',
          address: 'Calle Norte 45, Monterrey',
          isDefault: false,
        },
      ],
    });
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: {
        id: 7,
        username: 'ana',
        email: 'ana@example.com',
        phone: '5512345678',
        role: 'CUSTOMER',
      },
    });
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValue({ data: [sampleCampaign] });
  });

  it('renders breadcrumb, skeleton loading without nested main, and mutually exclusive PageError with retry', async () => {
    (seckillApi.getCampaigns as jest.Mock)
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({ data: [] });

    const { container } = renderSeckill();

    expect(container.querySelector('main')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Flash sale' })).toBeInTheDocument();
    expect(container.querySelector('.product-skeleton')).toBeInTheDocument();

    expect(await screen.findByText('Could not load flash sales')).toBeInTheDocument();
    expect(screen.queryByText('No flash sales yet')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No flash sales yet')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Browse products' }));
    expect(mockNavigate).toHaveBeenCalledWith('/products');
  });

  it('prefills saved address and profile, shows inline modal error with stock refresh, and navigates via router on purchase', async () => {
    (seckillApi.getCampaigns as jest.Mock)
      .mockResolvedValueOnce({ data: [sampleCampaign] })
      .mockResolvedValueOnce({
        data: [
          {
            ...sampleCampaign,
            items: [{ ...sampleCampaign.items[0], remaining: 2, sold: 18 }],
          },
        ],
      });
    (seckillApi.purchase as jest.Mock)
      .mockRejectedValueOnce(new Error('Insufficient flash-sale stock'))
      .mockResolvedValueOnce({ data: { orderNo: 'SK-2026-001' } });

    renderSeckill();

    const productLinks = await screen.findAllByRole('link', { name: 'Deluxe Cat Tree' });
    expect(productLinks).toHaveLength(2);
    productLinks.forEach((link) => {
      expect(link).toHaveAttribute('href', '/products/501');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));

    const dialog = await screen.findByRole('dialog');
    expect(useNativeBackHandler).toHaveBeenLastCalledWith(true, expect.any(Function));

    // Default address & profile email prefilled
    expect(within(dialog).getByLabelText('Recipient name')).toHaveValue('Ana Lopez');
    expect(within(dialog).getByLabelText('Phone')).toHaveValue('5512345678');
    expect(within(dialog).getByLabelText('Shipping address')).toHaveValue('Av. Reforma 123, CDMX');
    expect(within(dialog).getByLabelText('Contact email')).toHaveValue('ana@example.com');
    expect(within(dialog).getByText('Standard shipping is $8.00; free shipping starts at $100.00.')).toBeInTheDocument();

    // Switch saved address inside modal via ShopSelect
    fireEvent.click(within(dialog).getByRole('button', { name: 'Addresses (2)' }));
    fireEvent.click(screen.getByRole('option', { name: /Carlos Ruiz/ }));
    expect(within(dialog).getByLabelText('Recipient name')).toHaveValue('Carlos Ruiz');
    expect(within(dialog).getByLabelText('Shipping address')).toHaveValue('Calle Norte 45, Monterrey');
    expect(within(dialog).getByLabelText('Shipping address')).toHaveAttribute('maxlength', '500');

    // First submit fails -> inline error inside dialog + campaign stock refreshed to 2 left
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));

    expect(await within(dialog).findByText('Insufficient flash-sale stock')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(dialog).getByText(/2 left/)).toBeInTheDocument();
    });

    // Second submit succeeds -> SPA navigation to /payment/SK-2026-001
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/payment/SK-2026-001');
    });
  });

  it('uses SPA navigation to login when unauthenticated user clicks Buy now', async () => {
    (useAuth as jest.Mock).mockReturnValue({ token: null, loading: false });
    renderSeckill();

    fireEvent.click(await screen.findByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));
    expect(mockNavigate).toHaveBeenCalledWith('/login?redirect=%2Fseckill');
  });

  it('shows free shipping policy when threshold is 0, validates option groups, and attaches Breadcrumb + ItemList JSON-LD', async () => {
    mockUseMarket.mockReturnValue({
      currency: 'USD',
      market: { locale: 'en-US', freeShippingThreshold: 0, defaultShippingFee: 8 },
      formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    });
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValueOnce({
      data: [
        {
          ...sampleCampaign,
          items: [
            {
              ...sampleCampaign.items[0],
              optionGroups: [{ name: 'Size', values: ['S', 'L'] }],
            },
          ],
        },
      ],
    });

    renderSeckill();

    fireEvent.click(await screen.findByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Free shipping applies to this order.')).toBeInTheDocument();

    const lastMeta = mockUseDocumentMeta.mock.calls[mockUseDocumentMeta.mock.calls.length - 1]?.[0];
    expect(lastMeta?.jsonLdId).toBe('seckill-structured-data');
    expect(Array.isArray(lastMeta?.jsonLd)).toBe(true);
    expect(lastMeta.jsonLd.some((node: Record<string, unknown>) => node['@type'] === 'BreadcrumbList')).toBe(true);
    expect(lastMeta.jsonLd.some((node: Record<string, unknown>) => node['@type'] === 'ItemList')).toBe(true);

    // Programmatic form submit without choosing required Size option is blocked client-side.
    const formElement = dialog.querySelector('form');
    expect(formElement).toBeTruthy();
    fireEvent.submit(formElement!);
    expect(await within(dialog).findByText('Size: Choose an option')).toBeInTheDocument();
    expect(seckillApi.purchase).not.toHaveBeenCalled();
  });

  it('renders percent-off savings badge, filters foreign CN rails for MXN, and displays estimated shipping + total payable', async () => {
    mockUseMarket.mockReturnValue({
      currency: 'MXN',
      market: { locale: 'es-MX', freeShippingThreshold: 100, defaultShippingFee: 8 },
      formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [
        { code: 'MERCADO_PAGO', displayName: 'Mercado Pago', market: 'MX' },
        { code: 'ALIPAY', displayName: 'Alipay', market: 'CN' },
      ],
    });

    renderSeckill();

    expect(await screen.findByText('-43% OFF')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Payment method' }));
    expect(screen.getByRole('option', { name: 'Mercado Pago' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Alipay' })).not.toBeInTheDocument();

    expect(within(dialog).getByText('Estimated shipping')).toBeInTheDocument();
    expect(within(dialog).getByText('$8.00')).toBeInTheDocument();
    expect(within(dialog).getByText('Total payable')).toBeInTheDocument();
    expect(within(dialog).getByText('$77.00')).toBeInTheDocument();
  });

  it('exposes progressbar ARIA attributes and filters campaigns with All / Live / Upcoming tabs', async () => {
    const upcomingCampaign = {
      ...sampleCampaign,
      id: 2,
      title: 'Tomorrow Preview Deal',
      state: 'UPCOMING',
      startAt: new Date(Date.now() + 3_600_000).toISOString(),
      endAt: new Date(Date.now() + 7_200_000).toISOString(),
      items: [{ ...sampleCampaign.items[0], id: 20, productName: 'Upcoming Cat Fountain', sold: 0, quota: 10, remaining: 10 }],
    };
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValueOnce({ data: [sampleCampaign, upcomingCampaign] });

    renderSeckill();

    expect(await screen.findByText('Weekend Flash Deal')).toBeInTheDocument();
    expect(screen.getByText('Tomorrow Preview Deal')).toBeInTheDocument();

    const progressBars = screen.getAllByRole('progressbar');
    expect(progressBars[0]).toHaveAttribute('aria-valuenow', '75');
    expect(progressBars[0]).toHaveAttribute('aria-valuemin', '0');
    expect(progressBars[0]).toHaveAttribute('aria-valuemax', '100');

    fireEvent.click(screen.getByRole('tab', { name: /Upcoming/i }));
    expect(screen.queryByText('Weekend Flash Deal')).not.toBeInTheDocument();
    expect(screen.getByText('Tomorrow Preview Deal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Live Now/i }));
    expect(screen.getByText('Weekend Flash Deal')).toBeInTheDocument();
    expect(screen.queryByText('Tomorrow Preview Deal')).not.toBeInTheDocument();
  });

  it('displays MXN billing disclosure in purchase modal for non-MXN currencies and hides it for MXN', async () => {
    mockUseMarket.mockReturnValue({
      currency: 'USD',
      market: { locale: 'en-US', freeShippingThreshold: 100, defaultShippingFee: 8 },
      formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', market: 'GLOBAL' }],
    });

    const { unmount } = renderSeckill();

    expect(await screen.findByText('Weekend Flash Deal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));

    const dialog = await screen.findByRole('dialog');
    const disclosure = dialog.querySelector('[data-seckill-mxn-disclosure="true"]');
    expect(disclosure).not.toBeNull();
    unmount();

    mockUseMarket.mockReturnValue({
      currency: 'MXN',
      market: { locale: 'es-MX', freeShippingThreshold: 100, defaultShippingFee: 8 },
      formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    });
    renderSeckill();
    expect(await screen.findByText('Weekend Flash Deal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));
    const mxnDialog = await screen.findByRole('dialog');
    expect(mxnDialog.querySelector('[data-seckill-mxn-disclosure="true"]')).toBeNull();
  });

  it('wires WCAG roving tabIndex, aria-controls/tabpanel, and Arrow/Home/End keyboard navigation on campaign tabs', async () => {
    const upcomingCampaign = {
      ...sampleCampaign,
      id: 2,
      title: 'Tomorrow Preview Deal',
      state: 'UPCOMING',
      startAt: new Date(Date.now() + 3_600_000).toISOString(),
      endAt: new Date(Date.now() + 7_200_000).toISOString(),
      items: [{ ...sampleCampaign.items[0], id: 20, productName: 'Upcoming Cat Fountain', sold: 0, quota: 10, remaining: 10 }],
    };
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValueOnce({ data: [sampleCampaign, upcomingCampaign] });

    renderSeckill();

    expect(await screen.findByText('Weekend Flash Deal')).toBeInTheDocument();
    const allTab = screen.getByRole('tab', { name: /All Campaigns/i });
    const liveTab = screen.getByRole('tab', { name: /Live Now/i });
    const upcomingTab = screen.getByRole('tab', { name: /Upcoming/i });
    const tabpanel = screen.getByRole('tabpanel');

    expect(allTab).toHaveAttribute('tabindex', '0');
    expect(liveTab).toHaveAttribute('tabindex', '-1');
    expect(upcomingTab).toHaveAttribute('tabindex', '-1');
    expect(allTab).toHaveAttribute('aria-controls', tabpanel.id);
    expect(tabpanel).toHaveAttribute('aria-labelledby', allTab.id);

    fireEvent.keyDown(allTab, { key: 'ArrowRight' });
    expect(liveTab).toHaveAttribute('aria-selected', 'true');
    expect(liveTab).toHaveAttribute('tabindex', '0');
    expect(allTab).toHaveAttribute('tabindex', '-1');
    expect(tabpanel).toHaveAttribute('aria-labelledby', liveTab.id);

    fireEvent.keyDown(liveTab, { key: 'End' });
    expect(upcomingTab).toHaveAttribute('aria-selected', 'true');
    expect(upcomingTab).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('Tomorrow Preview Deal')).toBeInTheDocument();
    expect(screen.queryByText('Weekend Flash Deal')).not.toBeInTheDocument();

    fireEvent.keyDown(upcomingTab, { key: 'Home' });
    expect(allTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Weekend Flash Deal')).toBeInTheDocument();
  });

  it('persists idempotency key across network-timeout retries and rotates after terminal 4xx error', async () => {
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValue({ data: [sampleCampaign] });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', market: 'GLOBAL' }],
    });
    (seckillApi.purchase as jest.Mock)
      .mockRejectedValueOnce(new Error('Network Timeout'))
      .mockRejectedValueOnce({ response: { status: 409, data: { error: 'Limit reached' } } })
      .mockResolvedValueOnce({ data: { orderNo: 'SK-ORDER-1' } });

    renderSeckill();
    expect(await screen.findByText('Weekend Flash Deal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));

    const dialog = await screen.findByRole('dialog');
    const addressInput = within(dialog).getByLabelText('Shipping address');
    fireEvent.change(addressInput, { target: { value: 'Av Reforma 222, CDMX' } });

    const confirmBtn = within(dialog).getByRole('button', { name: 'Confirm purchase' });
    // Attempt 1: network timeout (non-terminal)
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(1));
    const firstKey = (seckillApi.purchase as jest.Mock).mock.calls[0][2];
    expect(typeof firstKey).toBe('string');

    // Attempt 2: retry after network timeout reuses exact same key, then fails with terminal 409
    await waitFor(() => expect(confirmBtn).not.toBeDisabled());
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(2));
    const secondKey = (seckillApi.purchase as jest.Mock).mock.calls[1][2];
    expect(secondKey).toBe(firstKey);

    // Attempt 3: after terminal 409 error, a fresh idempotency key is generated
    await waitFor(() => expect(confirmBtn).not.toBeDisabled());
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(3));
    const thirdKey = (seckillApi.purchase as jest.Mock).mock.calls[2][2];
    expect(thirdKey).not.toBe(firstKey);
    expect(mockNavigate).toHaveBeenCalledWith('/payment/SK-ORDER-1');
  });

  it('rotates idempotency key on payload edits or modal reopen and attaches _variantSku for matched variants', async () => {
    const variantCampaign = {
      ...sampleCampaign,
      items: [
        {
          ...sampleCampaign.items[0],
          optionGroups: [{ name: 'Size', values: ['S', 'L'] }],
          variants: [
            { sku: 'CAT-TREE-S', options: { Size: 'S' }, price: 69, stock: 5 },
            { sku: 'CAT-TREE-L', options: { Size: 'L' }, price: 69, stock: 5 },
          ],
        },
      ],
    };
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValue({ data: [variantCampaign] });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', market: 'GLOBAL' }],
    });
    (seckillApi.purchase as jest.Mock)
      .mockRejectedValueOnce(new Error('Gateway Timeout'))
      .mockRejectedValueOnce(new Error('Gateway Timeout'))
      .mockRejectedValueOnce(new Error('Gateway Timeout'))
      .mockResolvedValueOnce({ data: { orderNo: 'SK-VARIANT-OK' } });

    renderSeckill();
    expect(await screen.findByText('Weekend Flash Deal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));

    let dialog = await screen.findByRole('dialog');
    // Pick Size = L
    fireEvent.click(within(dialog).getByRole('button', { name: 'Size' }));
    fireEvent.click(screen.getByRole('option', { name: 'L' }));

    // Attempt 1: submits with _variantSku = CAT-TREE-L
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));
    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(1));
    const call1Payload = (seckillApi.purchase as jest.Mock).mock.calls[0][1];
    const call1Key = (seckillApi.purchase as jest.Mock).mock.calls[0][2];
    expect(JSON.parse(call1Payload.selectedSpecs)).toEqual({ Size: 'L', _variantSku: 'CAT-TREE-L' });

    // Edit quantity (1 -> 2): mutated retry MUST NOT reuse call1Key
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Confirm purchase' })).not.toBeDisabled());
    fireEvent.change(within(dialog).getByLabelText('Quantity'), { target: { value: '2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));
    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(2));
    const call2Key = (seckillApi.purchase as jest.Mock).mock.calls[1][2];
    expect(call2Key).not.toBe(call1Key);

    // Edit variant option (L -> S): mutated retry rotates key & sends CAT-TREE-S
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Confirm purchase' })).not.toBeDisabled());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Size' }));
    fireEvent.click(screen.getByRole('option', { name: 'S' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));
    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(3));
    const call3Payload = (seckillApi.purchase as jest.Mock).mock.calls[2][1];
    const call3Key = (seckillApi.purchase as jest.Mock).mock.calls[2][2];
    expect(call3Key).not.toBe(call2Key);
    expect(JSON.parse(call3Payload.selectedSpecs)).toEqual({ Size: 'S', _variantSku: 'CAT-TREE-S' });

    // Close modal and reopen with identical inputs: slot was cleared so a fresh key is generated
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Confirm purchase' })).not.toBeDisabled());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Size' }));
    fireEvent.click(screen.getByRole('option', { name: 'S' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));
    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(4));
    const call4Key = (seckillApi.purchase as jest.Mock).mock.calls[3][2];
    expect(call4Key).not.toBe(call3Key);
    expect(mockNavigate).toHaveBeenCalledWith('/payment/SK-VARIANT-OK');
    expect(productApi.getById).not.toHaveBeenCalled();
  });

  it('awaits in-flight fallback productApi.getById before fingerprinting so _variantSku and idempotency key never drift on retry', async () => {
    const fallbackVariantCampaign = {
      ...sampleCampaign,
      items: [
        {
          ...sampleCampaign.items[0],
          productId: 777,
          optionGroups: [{ name: 'Size', values: ['S', 'L'] }],
        },
      ],
    };
    let resolveProductFetch!: (value: unknown) => void;
    (productApi.getById as jest.Mock).mockImplementation(
      () => new Promise((resolve) => {
        resolveProductFetch = resolve;
      }),
    );
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValue({ data: [fallbackVariantCampaign] });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', market: 'GLOBAL' }],
    });
    (seckillApi.purchase as jest.Mock)
      .mockRejectedValueOnce(new Error('Gateway Timeout'))
      .mockResolvedValueOnce({ data: { orderNo: 'SK-ASYNC-VAR-OK' } });

    renderSeckill();
    expect(await screen.findByText('Weekend Flash Deal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));

    const dialog = await screen.findByRole('dialog');
    expect(productApi.getById).toHaveBeenCalledTimes(1);
    expect(productApi.getById).toHaveBeenCalledWith(777, expect.objectContaining({ signal: expect.any(AbortSignal) }));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Size' }));
    fireEvent.click(screen.getByRole('option', { name: 'L' }));

    // Submit BEFORE productApi.getById resolves -> must await variant fetch before calling purchase
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));
    await Promise.resolve();
    expect(seckillApi.purchase).not.toHaveBeenCalled();

    // Resolve variant fetch -> attempt 1 runs with _variantSku included
    resolveProductFetch({
      data: {
        id: 777,
        variants: [
          { sku: 'TREE-777-L', options: { Size: 'L' }, price: 69, stock: 5 },
        ],
      },
    });

    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(1));
    const call1Payload = (seckillApi.purchase as jest.Mock).mock.calls[0][1];
    const call1Key = (seckillApi.purchase as jest.Mock).mock.calls[0][2];
    expect(JSON.parse(call1Payload.selectedSpecs)).toEqual({ Size: 'L', _variantSku: 'TREE-777-L' });

    // Retry after timeout -> exact same payload and exact same idempotency key
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Confirm purchase' })).not.toBeDisabled());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));
    await waitFor(() => expect(seckillApi.purchase).toHaveBeenCalledTimes(2));
    const call2Payload = (seckillApi.purchase as jest.Mock).mock.calls[1][1];
    const call2Key = (seckillApi.purchase as jest.Mock).mock.calls[1][2];
    expect(JSON.parse(call2Payload.selectedSpecs)).toEqual({ Size: 'L', _variantSku: 'TREE-777-L' });
    expect(call2Key).toBe(call1Key);
    expect(mockNavigate).toHaveBeenCalledWith('/payment/SK-ASYNC-VAR-OK');
  });

  it('satisfies WCAG 2.5.3 Label-in-Name on Seckill item action buttons across ongoing, upcoming, ended, and sold-out states', async () => {
    const campaignsFixture = [
      {
        ...sampleCampaign,
        id: 1,
        state: 'ONGOING',
        items: [
          { ...sampleCampaign.items[0], id: 10, productName: 'Deluxe Cat Tree', remaining: 5 },
          { ...sampleCampaign.items[0], id: 11, productId: 502, productName: 'Sold Out Bed', remaining: 0, sold: 20 },
        ],
      },
      {
        ...sampleCampaign,
        id: 2,
        title: 'Upcoming Drop',
        state: 'UPCOMING',
        startAt: new Date(Date.now() + 3_600_000).toISOString(),
        endAt: new Date(Date.now() + 7_200_000).toISOString(),
        items: [{ ...sampleCampaign.items[0], id: 20, productId: 503, productName: 'Smart Feeder', remaining: 10, sold: 0 }],
      },
      {
        ...sampleCampaign,
        id: 3,
        title: 'Ended Drop',
        state: 'ENDED',
        startAt: new Date(Date.now() - 7_200_000).toISOString(),
        endAt: new Date(Date.now() - 3_600_000).toISOString(),
        items: [{ ...sampleCampaign.items[0], id: 30, productId: 504, productName: 'Retro Collar', remaining: 4, sold: 16 }],
      },
    ];
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValueOnce({ data: campaignsFixture });

    renderSeckill();

    const buyBtn = await screen.findByRole('button', { name: 'Buy now: Deluxe Cat Tree' });
    expect(buyBtn).toHaveTextContent('Buy now');
    expect(buyBtn).not.toBeDisabled();

    const soldOutBtn = screen.getByRole('button', { name: 'Sold out: Sold Out Bed' });
    expect(soldOutBtn).toHaveTextContent('Sold out');
    expect(soldOutBtn).toBeDisabled();

    const upcomingBtn = screen.getByRole('button', { name: 'Not started: Smart Feeder' });
    expect(upcomingBtn).toHaveTextContent('Not started');
    expect(upcomingBtn).toBeDisabled();

    const endedBtn = screen.getByRole('button', { name: 'Ended: Retro Collar' });
    expect(endedBtn).toHaveTextContent('Ended');
    expect(endedBtn).toBeDisabled();
  });

  it('allows clearing and editing the purchase modal quantity smoothly and clamps on blur', async () => {
    renderSeckill();

    fireEvent.click(await screen.findByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));
    const dialog = await screen.findByRole('dialog');
    const qtyInput = within(dialog).getByLabelText('Quantity') as HTMLInputElement;
    expect(qtyInput.value).toBe('1');

    // Clearing to empty string must NOT immediately coerce back to "1"
    fireEvent.change(qtyInput, { target: { value: '' } });
    expect(qtyInput.value).toBe('');

    // Typing "2" updates cleanly to "2"
    fireEvent.change(qtyInput, { target: { value: '2' } });
    expect(qtyInput.value).toBe('2');

    // Over-limit value clamps to maxPurchaseQuantity (2) on blur
    fireEvent.change(qtyInput, { target: { value: '9' } });
    expect(qtyInput.value).toBe('9');
    fireEvent.blur(qtyInput);
    expect(qtyInput.value).toBe('2');

    // Empty value clamps back to "1" on blur
    fireEvent.change(qtyInput, { target: { value: '' } });
    expect(qtyInput.value).toBe('');
    fireEvent.blur(qtyInput);
    expect(qtyInput.value).toBe('1');
  });

  it('localizes variant option group labels and values and disables out-of-stock or unavailable combinations', async () => {
    mockLanguage = 'es';
    const localizedVariantCampaign = {
      ...sampleCampaign,
      items: [
        {
          ...sampleCampaign.items[0],
          optionGroups: [
            { name: 'Size', values: ['Small', 'Large'] },
            { name: 'Color', values: ['Red', 'Blue'] },
          ],
          variants: [
            { sku: 'TREE-SM-RD', options: { Size: 'Small', Color: 'Red' }, price: 69, stock: 4 },
            { sku: 'TREE-LG-RD', options: { Size: 'Large', Color: 'Red' }, price: 69, stock: 0 },
            // Small + Blue does not exist (unavailable), Large + Blue has stock 3
            { sku: 'TREE-LG-BL', options: { Size: 'Large', Color: 'Blue' }, price: 69, stock: 3 },
          ],
        },
      ],
    };
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValueOnce({ data: [localizedVariantCampaign] });

    renderSeckill();

    fireEvent.click(await screen.findByRole('button', { name: 'Buy now: Deluxe Cat Tree' }));
    const dialog = await screen.findByRole('dialog');

    // Group labels localized to Spanish ("Size" -> "Talla")
    const sizeSelectTrigger = within(dialog).getByRole('button', { name: 'Talla' });
    fireEvent.click(sizeSelectTrigger);
    expect(screen.getByRole('option', { name: 'Pequeña' })).not.toBeDisabled();
    expect(screen.getByRole('option', { name: 'Grande' })).not.toBeDisabled();

    // Select Small ("Pequeña") -> Blue ("Azul") has no matching variant and must be disabled
    fireEvent.click(screen.getByRole('option', { name: 'Pequeña' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Color' }));
    expect(screen.getByRole('option', { name: 'Rojo' })).not.toBeDisabled();
    expect(screen.getByRole('option', { name: 'Azul' })).toBeDisabled();

    // Select Red ("Rojo"), then reopen Talla -> Large + Red has stock 0 so "Grande (Sold out)" must be disabled
    fireEvent.click(screen.getByRole('option', { name: 'Rojo' }));
    fireEvent.click(sizeSelectTrigger);
    expect(screen.getByRole('option', { name: 'Grande (Sold out)' })).toBeDisabled();
  });

  it('shows a regular product fallback link when a flash-sale item is sold out', async () => {
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValueOnce({
      data: [
        {
          id: 99,
          title: 'Sold Out Drop',
          state: 'ONGOING',
          startAt: '2026-01-01T00:00:00Z',
          endAt: '2099-01-01T00:00:00Z',
          items: [
            {
              id: 501,
              productId: 888,
              productName: 'Interactive Cat Fountain',
              seckillPrice: 199,
              originalPrice: 299,
              quota: 10,
              sold: 10,
              remaining: 0,
              limitPerUser: 1,
            },
          ],
        },
      ],
    });

    renderSeckill();

    const soldOutBtn = await screen.findByRole('button', { name: 'Sold out: Interactive Cat Fountain' });
    expect(soldOutBtn).toBeDisabled();
    const regularLink = document.querySelector('[data-seckill-regular-link="888"]') as HTMLAnchorElement | null;
    expect(regularLink).not.toBeNull();
    expect(regularLink?.getAttribute('href')).toBe('/products/888');
  });

  it('displays per-user remaining quota and disables purchase when user quota is reached', async () => {
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValueOnce({
      data: [
        {
          id: 100,
          title: 'Quota Drop',
          state: 'ONGOING',
          startAt: '2026-01-01T00:00:00Z',
          endAt: '2099-01-01T00:00:00Z',
          items: [
            {
              id: 502,
              productId: 889,
              productName: 'Smart Feeder Mini',
              seckillPrice: 299,
              originalPrice: 399,
              quota: 20,
              sold: 5,
              remaining: 15,
              limitPerUser: 2,
              userClaimedQuantity: 2,
              remainingUserQuota: 0,
              canPurchase: false,
            },
          ],
        },
      ],
    });

    renderSeckill();

    const limitReachedBtn = await screen.findByRole('button', { name: 'Limit reached: Smart Feeder Mini' });
    expect(limitReachedBtn).toBeDisabled();
    expect(document.querySelector('[data-seckill-user-quota="0"]')).toHaveTextContent('Limit reached');
  });
});
