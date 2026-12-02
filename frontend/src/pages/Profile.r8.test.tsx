import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Profile from './Profile';
import { addressApi, loyaltyApi, orderApi, petProfileApi, userApi } from '../api';

jest.mock('../api', () => ({
  addressApi: { getByUser: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), setDefault: jest.fn() },
  createApiAbortController: () => new AbortController(),
  loyaltyApi: { getMyLoyalty: jest.fn(), redeemReward: jest.fn() },
  orderApi: {
    getMinePage: jest.fn(),
    getItems: jest.fn(),
    getByOrderNo: jest.fn(),
    getById: jest.fn(),
    cancel: jest.fn(),
    confirm: jest.fn(),
    previewReturn: jest.fn(),
    reorder: jest.fn(),
    requestReturn: jest.fn(),
  },
  paymentApi: { getChannels: jest.fn(), getByOrder: jest.fn(), create: jest.fn() },
  petProfileApi: { getMine: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  userApi: { getProfile: jest.fn(), updateProfile: jest.fn(), changePassword: jest.fn() },
}));

jest.mock('../hooks/useAppConfig', () => ({
  useAppConfig: () => ({
    config: { emailCodeEnabled: false, runtimeMode: 'production' },
    loading: false,
  }),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    currency: 'MXN',
    market: { locale: 'en-US' },
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../hooks/usePageTitle', () => ({
  usePageTitle: () => undefined,
}));

jest.mock('../hooks/useDocumentMeta', () => ({
  useDocumentMeta: () => undefined,
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

jest.mock('../i18n', () => {
  const labels: Record<string, string> = {
    'common.cancel': 'Cancel',
    'common.close': 'Close',
    'common.confirm': 'Confirm',
    'common.loading': 'Loading...',
    'common.siteDescription': 'Pet shop',
    'common.siteTitle': 'ShopMX',
    'pages.profile.title': 'My Account',
    'pages.profile.info': 'Profile Info',
    'pages.profile.addresses': 'Addresses ({count})',
    'pages.profile.orders': 'Orders ({count})',
    'pages.profile.pets': 'Pets ({count})',
    'pages.profile.rewardsTab': 'Rewards',
    'pages.profile.redeemButton': 'Redeem ({points})',
    'pages.profile.redeemConfirmTitle': 'Redeem {amount} voucher?',
    'pages.profile.redeemConfirmDesc': 'Use {points} pts for {amount} off over {threshold} ({days}d).',
    'pages.profile.redeemSuccess': 'Reward redeemed!',
    'pages.profile.rewardsRefresh': 'Refresh',
    'pages.profile.pointsWithUnit': '{points} pts',
  };
  const translate = (key: string, params?: Record<string, string | number>) => {
    let text = labels[key] ?? key;
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      });
    }
    return text;
  };
  return {
    SUPPORTED_LANGUAGES: ['en', 'zh', 'es'],
    LANGUAGE_LABELS: { en: 'English', zh: '中文', es: 'Español' },
    useLanguage: () => ({ t: translate, language: 'en' }),
  };
});

describe('Profile Round 8 loyalty lock and mobile tablist parity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.setItem('token', 'member-jwt');
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: {
        id: 7,
        username: 'luna',
        email: 'luna@example.com',
        phone: '5512345678',
        role: 'USER',
      },
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (petProfileApi.getMine as jest.Mock).mockResolvedValue({ data: [] });
    (orderApi.getMinePage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 501,
            orderNo: 'SO-501',
            status: 'COMPLETED',
            totalAmount: 420,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ],
        total: 14,
        hasNext: true,
        page: 0,
        size: 10,
      },
    });
    (orderApi.getItems as jest.Mock).mockResolvedValue({ data: [] });
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({
      data: {
        pointsBalance: 1200,
        lifetimePoints: 1500,
        lifetimeSpend: 1500,
        tier: 'BRONZE',
        tierMultiplier: 1,
        nextTier: 'SILVER',
        spendToNextTier: 500,
        rewardCatalog: [
          {
            code: 'REWARD_50',
            pointsCost: 500,
            reductionAmount: 50,
            thresholdAmount: 300,
            validDays: 30,
          },
        ],
        recentLedger: [],
      },
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('wires aria-controls and ordersTotal parity on mobile profile tabs and blocks rapid double loyalty redemption', async () => {
    let resolveRedeem!: (value: unknown) => void;
    (loyaltyApi.redeemReward as jest.Mock).mockImplementation(
      () => new Promise((resolve) => {
        resolveRedeem = resolve;
      }),
    );

    render(
      <MemoryRouter initialEntries={['/profile?tab=rewards']}>
        <Profile />
      </MemoryRouter>,
    );

    const mobileOrdersTab = await waitFor(() => {
      const el = document.getElementById('profile-mobile-tab-orders');
      expect(el).not.toBeNull();
      return el as HTMLButtonElement;
    });
    const desktopOrdersTab = document.getElementById('profile-tab-orders') as HTMLButtonElement;

    // Mobile tablist parity: aria-controls + Math.max(ordersTotal, orders.length) === 14
    await waitFor(() => {
      expect(mobileOrdersTab).toHaveTextContent('Orders (14)');
      expect(desktopOrdersTab).toHaveTextContent('Orders (14)');
    });
    expect(mobileOrdersTab).toHaveAttribute('aria-controls', 'profile-panel-orders');
    expect(document.getElementById('profile-mobile-tab-addresses')).toHaveAttribute('aria-controls', 'profile-panel-addresses');
    expect(document.getElementById('profile-mobile-tab-info')).toHaveAttribute('aria-controls', 'profile-panel-info');
    expect(document.getElementById('profile-mobile-tab-pets')).toHaveAttribute('aria-controls', 'profile-panel-pets');
    expect(document.getElementById('profile-mobile-tab-rewards')).toHaveAttribute('aria-controls', 'profile-panel-rewards');

    // Open redeem confirm modal and double-click confirm synchronously
    const redeemBtn = await waitFor(() => {
      const el = document.querySelector('[data-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement | null;
      expect(el).not.toBeNull();
      return el as HTMLButtonElement;
    });
    fireEvent.click(redeemBtn);

    const confirmButtons = await screen.findAllByRole('button', { name: 'Redeem (500)' });
    const confirmBtn = confirmButtons[confirmButtons.length - 1];
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(loyaltyApi.redeemReward).toHaveBeenCalledTimes(1);
    expect(loyaltyApi.redeemReward).toHaveBeenCalledWith(
      'REWARD_50',
      { idempotencyKey: expect.stringMatching(/^loy-prf-REWARD_50-/) },
    );

    await act(async () => {
      resolveRedeem({
        data: {
          pointsBalance: 700,
          coupon: { code: 'LOY50', name: 'Loyalty $50 Off', reductionAmount: 50, thresholdAmount: 300 },
        },
      });
      await Promise.resolve();
    });
  });

  it('fetches debounced live return preview on Profile return modal open, updates on item selection, and degrades gracefully on error', async () => {
    (orderApi.getMinePage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 502,
            orderNo: 'SO-502',
            status: 'DELIVERED',
            returnable: true,
            totalAmount: 300,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ],
        total: 1,
        hasNext: false,
        page: 0,
        size: 10,
      },
    });
    (orderApi.getItems as jest.Mock).mockResolvedValue({
      data: [
        { id: 901, productId: 401, quantity: 2, price: 150, productName: 'Ceramic Bowl' },
      ],
    });
    (orderApi.previewReturn as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          estimatedRefundAmount: 300,
          remainingRefundable: 0,
          isFullReturn: true,
          withinReturnWindow: true,
          returnDeadline: '2026-12-30T00:00:00Z',
          willReleaseCoupon: true,
          estimatedLoyaltyClawbackPoints: 30,
          lineBreakdown: [],
        },
      })
      .mockRejectedValueOnce(new Error('Preview service down'));

    const { unmount } = render(
      <MemoryRouter initialEntries={['/profile?tab=orders']}>
        <Profile />
      </MemoryRouter>,
    );

    const returnBtn = await screen.findByRole('button', { name: /pages\.profile\.returnOrder/i });
    fireEvent.click(returnBtn);

    await waitFor(() => {
      expect(orderApi.previewReturn).toHaveBeenCalledWith(502, undefined, { signal: expect.any(AbortSignal) });
    }, { timeout: 2000 });

    await waitFor(() => {
      expect(document.querySelector('[data-return-preview-estimated="true"]')).toHaveTextContent('$300.00');
      expect(document.querySelector('[data-return-preview-coupon-released="true"]')).not.toBeNull();
      expect(document.querySelector('[data-return-preview-points-clawback="true"]')).not.toBeNull();
    });

    const itemCheckbox = document.querySelector('[data-profile-return-items="true"] input[type="checkbox"]') as HTMLInputElement;
    expect(itemCheckbox).not.toBeNull();
    fireEvent.click(itemCheckbox);

    await waitFor(() => {
      expect(orderApi.previewReturn).toHaveBeenCalledWith(
        502,
        [{ orderItemId: 901, quantity: 2 }],
        { signal: expect.any(AbortSignal) },
      );
    }, { timeout: 2000 });

    await waitFor(() => {
      expect(document.querySelector('[data-return-preview-unavailable="true"]')).not.toBeNull();
    });
    unmount();
  });
});
