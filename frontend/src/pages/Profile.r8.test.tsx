import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Profile from './Profile';
import { addressApi, loyaltyApi, orderApi, paymentApi, petProfileApi, questionApi, reviewApi, userApi } from '../api';
// Coverage inventory reference: profileActivityPanel

jest.mock('../api', () => ({
  addressApi: { getByUser: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), setDefault: jest.fn() },
  createApiAbortController: () => new AbortController(),
  loyaltyApi: { getMyLoyalty: jest.fn(), redeemReward: jest.fn(), getLedger: jest.fn() },
  orderApi: {
    getMinePage: jest.fn(),
    getMySummary: jest.fn(),
    getItems: jest.fn(),
    getTimeline: jest.fn(),
    getByOrderNo: jest.fn(),
    getById: jest.fn(),
    getClaimableGuestOrders: jest.fn(),
    claimGuestOrder: jest.fn(),
    cancel: jest.fn(),
    cancelPending: jest.fn(),
    cancelReturn: jest.fn(),
    confirm: jest.fn(),
    previewReturn: jest.fn(),
    reorder: jest.fn(),
    requestReturn: jest.fn(),
    updatePaymentMethod: jest.fn(),
  },
  paymentApi: { getChannels: jest.fn(), getByOrder: jest.fn(), create: jest.fn() },
  petProfileApi: { getMine: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  questionApi: { getMine: jest.fn() },
  reviewApi: { getMine: jest.fn() },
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
    'pages.profile.guestClaimBannerTitle': 'You have {count} guest order(s) matching your email',
    'pages.profile.guestClaimBannerSubtitle': 'Link them to your account and earn up to {points} loyalty points.',
    'pages.profile.guestClaimAllAction': 'Claim all',
    'pages.profile.guestClaimSingleAction': 'Claim order',
    'pages.profile.guestClaimSuccess': 'Linked {count} guest order(s) and awarded {points} loyalty points.',
    'pages.profile.guestClaimFailed': 'Could not claim guest order.',
    'pages.profile.guestClaimDismiss': 'Dismiss',
    'status.DELIVERED': 'Delivered',
    'status.COMPLETED': 'Completed',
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
    translateForLanguage: (_lang: string, key: string, params?: Record<string, string | number>) => (
      params && 'defaultValue' in params ? String(params.defaultValue) : translate(key, params)
    ),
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
    (orderApi.getClaimableGuestOrders as jest.Mock).mockReset().mockResolvedValue({
      data: { count: 0, totalEligibleSpend: 0, estimatedLoyaltyPoints: 0, orders: [] },
    });
    (orderApi.claimGuestOrder as jest.Mock).mockReset();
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
            status: 'COMPLETED',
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
          lineBreakdown: [{ orderItemId: 901, productName: 'Ceramic Bowl', requestedQty: 2, maxReturnableQty: 2, estimatedLineRefund: 300 }],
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
      expect(document.querySelector('[data-return-line="901"]')).toHaveTextContent('Ceramic Bowl (x2)');
      expect(document.querySelector('[data-return-line="901"]')).toHaveTextContent('$300.00');
      expect(document.querySelector('[data-return-preview-coupon-released="true"]')).not.toBeNull();
      expect(document.querySelector('[data-return-preview-points-clawback="true"]')).not.toBeNull();
    });

    const itemCheckbox = document.querySelector('[data-profile-return-items="true"] input[type="checkbox"]') as HTMLInputElement;
    expect(itemCheckbox).not.toBeNull();
    fireEvent.click(itemCheckbox);
    expect(document.querySelector('[data-return-preview-estimated="true"]')).toBeNull();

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

  it('shows guest-order claim banner in Profile orders tab, locks double-click Claim All, toasts success, and refreshes orders & loyalty', async () => {
    const { announceAccessibleMessage } = require('../utils/accessibleMessage');
    (orderApi.getMinePage as jest.Mock)
      .mockResolvedValueOnce({
        data: { items: [], total: 0, hasNext: false, page: 0, size: 10 },
      })
      .mockResolvedValue({
        data: {
          items: [
            {
              id: 601,
              orderNo: 'SO-GUEST-1',
              status: 'DELIVERED',
              totalAmount: 500,
              createdAt: '2026-12-01T12:00:00Z',
            },
          ],
          total: 1,
          hasNext: false,
          page: 0,
          size: 10,
        },
      });
    (orderApi.getClaimableGuestOrders as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          count: 2,
          totalEligibleSpend: 800,
          estimatedLoyaltyPoints: 80,
          orders: [
            {
              id: 601,
              orderNo: 'SO-GUEST-1',
              status: 'DELIVERED',
              totalAmount: 500,
              createdAt: '2026-12-01T12:00:00Z',
              itemCount: 2,
              eligibleForLoyalty: true,
              estimatedPoints: 50,
            },
            {
              id: 602,
              orderNo: 'SO-GUEST-2',
              status: 'COMPLETED',
              totalAmount: 300,
              createdAt: '2026-12-02T12:00:00Z',
              itemCount: 1,
              eligibleForLoyalty: true,
              estimatedPoints: 30,
            },
          ],
        },
      })
      .mockResolvedValue({
        data: { count: 0, totalEligibleSpend: 0, estimatedLoyaltyPoints: 0, orders: [] },
      });

    let resolveClaim!: (value: unknown) => void;
    (orderApi.claimGuestOrder as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveClaim = resolve;
      }),
    );

    const { unmount } = render(
      <MemoryRouter initialEntries={['/profile?tab=orders']}>
        <Profile />
      </MemoryRouter>,
    );

    const banner = await waitFor(() => {
      const el = document.querySelector('[data-profile-guest-claim-banner="true"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    }, { timeout: 3000 });
    expect(banner).toHaveTextContent('You have 2 guest order(s) matching your email');
    expect(banner).toHaveTextContent('earn up to 80 loyalty points');
    expect(banner).toHaveTextContent('SO-GUEST-1');
    expect(banner).toHaveTextContent('SO-GUEST-2');

    const claimAllBtn = document.querySelector('[data-guest-claim-all="true"]') as HTMLButtonElement;
    fireEvent.click(claimAllBtn);
    fireEvent.click(claimAllBtn);

    expect(orderApi.claimGuestOrder).toHaveBeenCalledTimes(1);
    expect(orderApi.claimGuestOrder).toHaveBeenCalledWith({ claimAll: true });

    await act(async () => {
      resolveClaim({
        data: {
          claimedCount: 2,
          claimedOrderNos: ['SO-GUEST-1', 'SO-GUEST-2'],
          totalPointsAwarded: 80,
          newPointsBalance: 1280,
          tier: 'BRONZE',
        },
      });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(announceAccessibleMessage).toHaveBeenCalledWith(
        'Linked 2 guest order(s) and awarded 80 loyalty points.',
        'success',
      );
      expect(document.querySelector('[data-profile-guest-claim-banner="true"]')).toBeNull();
    });
    expect(orderApi.getMinePage).toHaveBeenCalledTimes(2);
    expect(loyaltyApi.getMyLoyalty).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('supports single-order guest claim, error feedback, dismiss, and silent fetch fallback', async () => {
    const { announceAccessibleMessage } = require('../utils/accessibleMessage');
    (orderApi.getClaimableGuestOrders as jest.Mock).mockResolvedValueOnce({
      data: {
        count: 1,
        totalEligibleSpend: 250,
        estimatedLoyaltyPoints: 25,
        orders: [
          {
            id: 701,
            orderNo: 'SO-GUEST-SINGLE',
            status: 'DELIVERED',
            totalAmount: 250,
            createdAt: '2026-12-01T12:00:00Z',
            itemCount: 1,
            eligibleForLoyalty: true,
            estimatedPoints: 25,
          },
        ],
      },
    });
    (orderApi.claimGuestOrder as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

    const { unmount } = render(
      <MemoryRouter initialEntries={['/profile?tab=orders']}>
        <Profile />
      </MemoryRouter>,
    );

    const singleBtn = await waitFor(() => {
      const el = document.querySelector('[data-guest-claim-single="SO-GUEST-SINGLE"]') as HTMLButtonElement | null;
      expect(el).not.toBeNull();
      return el as HTMLButtonElement;
    }, { timeout: 3000 });

    fireEvent.click(singleBtn);
    await waitFor(() => {
      expect(orderApi.claimGuestOrder).toHaveBeenCalledWith({ orderNo: 'SO-GUEST-SINGLE' });
      expect(announceAccessibleMessage).toHaveBeenCalledWith('Could not claim guest order.', 'error');
    });

    const dismissBtn = document.querySelector('[data-guest-claim-dismiss="true"]') as HTMLButtonElement;
    fireEvent.click(dismissBtn);
    expect(document.querySelector('[data-profile-guest-claim-banner="true"]')).toBeNull();
    unmount();
  });

  it('loads server order summary counts, re-queries status filters, and lazy-loads My Reviews and My Questions tabs', async () => {
    (orderApi.getMinePage as jest.Mock).mockResolvedValue({
      data: {
        items: [{ id: 101, orderNo: 'SO-2026-101', status: 'SHIPPED', totalAmount: 299, shippingFee: 0 }],
        total: 1,
        hasNext: false,
        page: 0,
        size: 20,
      },
    });
    (orderApi.getMySummary as jest.Mock).mockResolvedValueOnce({
      data: {
        all: 7,
        pendingPayment: 1,
        pendingShipment: 2,
        shipped: 3,
        completed: 1,
        afterSales: 0,
        cancelled: 0,
      },
    });
    (reviewApi.getMine as jest.Mock).mockResolvedValueOnce({
      data: {
        items: [
          {
            id: 501,
            productId: 21,
            productName: 'Grain-Free Salmon Kibble',
            rating: 5,
            comment: 'My dog loves every scoop!',
            status: 'APPROVED',
            adminReply: 'Happy to hear that!',
            helpfulCount: 3,
            createdAt: '2026-12-01T10:00:00Z',
          },
        ],
        total: 1,
        page: 0,
        size: 10,
        totalPages: 1,
        hasNext: false,
      },
    });
    (questionApi.getMine as jest.Mock).mockResolvedValueOnce({
      data: {
        items: [
          {
            id: 601,
            productId: 21,
            productName: 'Grain-Free Salmon Kibble',
            question: 'Is it safe for senior dogs?',
            answer: 'Yes, formulated for all adult and senior life stages.',
            answeredAt: '2026-12-02T12:00:00Z',
            createdAt: '2026-12-02T09:00:00Z',
          },
        ],
        total: 1,
        page: 0,
        size: 10,
        totalPages: 1,
        hasNext: false,
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/profile?tab=orders']}>
        <Profile />
      </MemoryRouter>,
    );

    const shippedTabBtn = await screen.findByRole('button', { name: /Shipped 3/i });
    fireEvent.click(shippedTabBtn);

    await waitFor(() => {
      expect(orderApi.getMinePage).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'SHIPPED', page: 0 }),
        expect.anything(),
      );
    });

    fireEvent.click(document.getElementById('profile-tab-reviews') as HTMLButtonElement);
    expect(await screen.findByText('My dog loves every scoop!')).toBeInTheDocument();
    expect(screen.getByText('Happy to hear that!')).toBeInTheDocument();

    fireEvent.click(document.getElementById('profile-tab-questions') as HTMLButtonElement);
    expect(await screen.findByText('Is it safe for senior dogs?')).toBeInTheDocument();
    expect(screen.getByText('Yes, formulated for all adult and senior life stages.')).toBeInTheDocument();
    unmount();
  });

  it('supports paginated loyalty ledger event filtering, load-more, and return withdrawal', async () => {
    (orderApi.getMinePage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 702,
            orderNo: 'SO-RET-702',
            status: 'RETURN_REQUESTED',
            totalAmount: 210,
            createdAt: '2026-12-01T10:00:00',
            returnReason: 'Ordered wrong color',
            returnable: false,
          },
        ],
        total: 1,
        page: 0,
        size: 20,
        totalPages: 1,
        hasNext: false,
      },
    });
    (orderApi.cancelReturn as jest.Mock).mockResolvedValueOnce({
      data: { id: 702, orderNo: 'SO-RET-702', status: 'COMPLETED', totalAmount: 210, createdAt: '2026-12-01T10:00:00' },
    });
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({
      data: {
        pointsBalance: 850,
        lifetimePoints: 1200,
        lifetimeSpend: 1200,
        tier: 'SILVER',
        tierMultiplier: 1.25,
        nextTier: 'GOLD',
        spendToNextTier: 800,
        rewardCatalog: [],
        recentLedger: [],
      },
    });
    (loyaltyApi.getLedger as jest.Mock).mockImplementation((params?: { page?: number; eventType?: string }) => {
      if (params?.eventType === 'ORDER_EARN') {
        return Promise.resolve({
          data: {
            items: [{ id: 901, deltaPoints: 200, balanceAfter: 850, eventType: 'ORDER_EARN', description: 'Order #SO-1', createdAt: '2026-12-02T10:00:00' }],
            page: 0,
            size: 20,
            total: 1,
            totalPages: 1,
            hasNext: false,
          },
        });
      }
      if (params?.page === 1) {
        return Promise.resolve({
          data: {
            items: [{ id: 902, deltaPoints: -100, balanceAfter: 650, eventType: 'REDEEM_COUPON', description: 'Redeemed voucher', createdAt: '2026-11-30T10:00:00' }],
            page: 1,
            size: 20,
            total: 2,
            totalPages: 2,
            hasNext: false,
          },
        });
      }
      return Promise.resolve({
        data: {
          items: [{ id: 901, deltaPoints: 200, balanceAfter: 850, eventType: 'ORDER_EARN', description: 'Order #SO-1', createdAt: '2026-12-02T10:00:00' }],
          page: 0,
          size: 20,
          total: 2,
          totalPages: 2,
          hasNext: true,
        },
      });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/profile?tab=orders']}>
        <Profile />
      </MemoryRouter>,
    );

    const withdrawBtn = await screen.findByRole('button', { name: /pages\.orderTracking\.withdrawReturn: SO-RET-702/i });
    fireEvent.click(withdrawBtn);
    const confirmBtns = await screen.findAllByRole('button', { name: /pages\.orderTracking\.withdrawReturn/i });
    fireEvent.click(confirmBtns[confirmBtns.length - 1]);

    await waitFor(() => {
      expect(orderApi.cancelReturn).toHaveBeenCalledWith(702);
    });

    fireEvent.click(document.getElementById('profile-tab-rewards') as HTMLButtonElement);
    expect(await screen.findByText('Order #SO-1')).toBeInTheDocument();

    const loadMoreBtn = document.querySelector('[data-loyalty-ledger-load-more="true"]') as HTMLButtonElement;
    expect(loadMoreBtn).not.toBeNull();
    fireEvent.click(loadMoreBtn);

    expect(await screen.findByText('Redeemed voucher')).toBeInTheDocument();

    fireEvent.click(document.querySelector('[data-ledger-filter="ORDER_EARN"]') as HTMLButtonElement);
    await waitFor(() => {
      expect(loyaltyApi.getLedger).toHaveBeenCalledWith(
        expect.objectContaining({ page: 0, eventType: 'ORDER_EARN' }),
        expect.anything(),
      );
    });
    unmount();
  });

  it('switches payment method for a pending-payment order inside ProfilePaymentModal', async () => {
    (orderApi.getMinePage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 710,
            orderNo: 'SO-PAY-710',
            status: 'PENDING_PAYMENT',
            paymentMethod: 'MERCADO_PAGO',
            totalAmount: 500,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ],
        total: 1,
        hasNext: false,
        page: 0,
        size: 10,
      },
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [
        { code: 'MERCADO_PAGO', displayName: 'Mercado Pago', market: 'MX', recommended: true },
        { code: 'SPEI', displayName: 'SPEI', market: 'MX', recommended: false },
      ],
    });
    (paymentApi.getByOrder as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 9101,
          orderId: 710,
          channel: 'MERCADO_PAGO',
          status: 'PENDING',
          amount: 500,
          paymentUrl: 'https://pay.example/9101',
          createdAt: '2026-12-01T12:01:00Z',
        },
      ],
    });
    (orderApi.updatePaymentMethod as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 710,
        orderNo: 'SO-PAY-710',
        status: 'PENDING_PAYMENT',
        paymentMethod: 'SPEI',
        totalAmount: 500,
        createdAt: '2026-12-01T12:00:00Z',
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/profile?tab=orders']}>
        <Profile />
      </MemoryRouter>,
    );

    const continuePayBtn = await screen.findByRole('button', { name: /pages\.profile\.continuePay: SO-PAY-710/i });
    fireEvent.click(continuePayBtn);

    const methodSelect = await waitFor(() => {
      const el = document.querySelector('.profile-payment-modal__methodSelect') as HTMLButtonElement | null;
      expect(el).not.toBeNull();
      expect(el?.disabled).toBe(false);
      return el as HTMLButtonElement;
    });
    fireEvent.click(methodSelect);
    const speiOption = await screen.findByRole('option', { name: /SPEI/i });
    fireEvent.click(speiOption);

    const switchBtn = document.querySelector('[data-profile-switch-payment-method="true"]') as HTMLButtonElement;
    expect(switchBtn).not.toBeNull();
    fireEvent.click(switchBtn);

    await waitFor(() => {
      expect(orderApi.updatePaymentMethod).toHaveBeenCalledWith(710, 'SPEI');
    });
    unmount();
  });
});
