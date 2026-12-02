import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminUserLoyaltyModal from './AdminUserLoyaltyModal';
import { adminApi } from '../api/admin';
import type { AdminLoyaltyAdjustResponse, AdminUserLoyaltyResponse } from '../types';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../api/admin', () => ({
  adminApi: {
    getUserLoyalty: jest.fn(),
    adjustUserLoyalty: jest.fn(),
  },
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en' as const,
    setLanguage: jest.fn(),
    t: (key: string, params?: Record<string, string | number>) => {
      if (params?.user !== undefined) return `${key}:${params.user}`;
      if (params?.delta !== undefined) return `${key}:${params.delta}:${params.balance}`;
      return key;
    },
  }),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    currency: 'MXN' as const,
    formatMoney: (amount: number) => `MX$${Number(amount || 0).toFixed(2)}`,
  }),
}));

jest.mock('./ShopMessage', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

const sampleLoyaltyResponse: AdminUserLoyaltyResponse = {
  user: {
    id: 42,
    username: 'sofia_mx',
    email: 'sofia@shopmx.com',
    status: 'ACTIVE',
  },
  account: {
    userId: 42,
    pointsBalance: 1450,
    lifetimePoints: 2200,
    lifetimeSpend: 3450.5,
    tier: 'GOLD',
    tierMultiplier: 1.5,
    nextTier: 'PAW_VIP',
    spendToNextTier: 1549.5,
  },
  ledger: {
    items: [
      {
        id: 901,
        userId: 42,
        deltaPoints: 200,
        balanceAfter: 1450,
        eventType: 'ORDER_EARN',
        description: 'Order #1001',
        createdAt: '2026-12-01T12:00:00Z',
      },
    ],
    page: 0,
    size: 10,
    total: 1,
    totalPages: 1,
  },
};

describe('AdminUserLoyaltyModal', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    jest.clearAllMocks();
    (adminApi.getUserLoyalty as jest.Mock).mockResolvedValue({ data: sampleLoyaltyResponse });
  });

  it('loads user loyalty account + ledger, submits adjustment when permitted, and invokes onAdjusted', async () => {
    const adjustedResponse: AdminLoyaltyAdjustResponse = {
      account: {
        ...sampleLoyaltyResponse.account,
        pointsBalance: 1600,
        lifetimePoints: 2350,
      },
      ledgerEntry: {
        id: 902,
        userId: 42,
        deltaPoints: 150,
        balanceAfter: 1600,
        eventType: 'ADMIN_ADJUST',
        description: 'VIP goodwill bonus',
        createdAt: '2026-12-02T07:00:00Z',
      },
      idempotentReplay: false,
    };
    const refreshedLoyalty: AdminUserLoyaltyResponse = {
      ...sampleLoyaltyResponse,
      account: adjustedResponse.account,
      ledger: {
        ...sampleLoyaltyResponse.ledger,
        items: [adjustedResponse.ledgerEntry, ...sampleLoyaltyResponse.ledger.items],
        total: 2,
      },
    };
    (adminApi.getUserLoyalty as jest.Mock)
      .mockResolvedValueOnce({ data: sampleLoyaltyResponse })
      .mockResolvedValueOnce({ data: refreshedLoyalty });
    (adminApi.adjustUserLoyalty as jest.Mock).mockResolvedValue({ data: adjustedResponse });

    const onClose = jest.fn();
    const onAdjusted = jest.fn();

    render(
      <AdminUserLoyaltyModal
        open
        user={{ id: 42, username: 'sofia_mx' }}
        canAdjust
        onClose={onClose}
        onAdjusted={onAdjusted}
      />,
    );

    expect(await screen.findByTestId('admin-loyalty-modal')).toBeInTheDocument();
    expect(await screen.findByTestId('admin-loyalty-points-balance')).toHaveTextContent('1,450');
    expect(screen.getByTestId('admin-loyalty-lifetime-spend')).toHaveTextContent('MX$3450.50');
    expect(screen.getByText('Order #1001')).toBeInTheDocument();

    const deltaInput = screen.getByLabelText(/pages\.adminLoyalty\.pointsDeltaLabel/i);
    const reasonInput = screen.getByLabelText(/pages\.adminLoyalty\.reasonLabel/i);
    fireEvent.change(deltaInput, { target: { value: '150' } });
    fireEvent.change(reasonInput, { target: { value: 'VIP goodwill bonus' } });

    fireEvent.click(screen.getByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' }));

    await waitFor(() => {
      expect(adminApi.adjustUserLoyalty).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          pointsDelta: 150,
          reason: 'VIP goodwill bonus',
          idempotencyKey: expect.stringMatching(/^adm-loyalty-42-/),
        }),
      );
    });
    expect(onAdjusted).toHaveBeenCalledWith(adjustedResponse);
    expect(await screen.findByTestId('admin-loyalty-points-balance')).toHaveTextContent('1,600');
  });

  it('shows read-only permission alert when canAdjust is false and supports custom testIds', async () => {
    render(
      <AdminUserLoyaltyModal
        open
        user={{ id: 42, username: 'sofia_mx' }}
        canAdjust={false}
        onClose={jest.fn()}
        testIds={{
          body: 'loyalty-console-modal',
          pointsBalance: 'loyalty-console-modal-balance',
          noAdjustPermission: 'loyalty-console-no-adjust-permission',
        }}
      />,
    );

    expect(await screen.findByTestId('loyalty-console-modal')).toBeInTheDocument();
    expect(await screen.findByTestId('loyalty-console-modal-balance')).toHaveTextContent('1,450');
    expect(screen.getByTestId('loyalty-console-no-adjust-permission')).toHaveTextContent(
      'pages.adminLoyalty.noAdjustPermission',
    );
    expect(screen.queryByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' })).not.toBeInTheDocument();
  });

  it('renders error alert with retry action when loading loyalty data fails', async () => {
    (adminApi.getUserLoyalty as jest.Mock)
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce({ data: sampleLoyaltyResponse });

    render(
      <AdminUserLoyaltyModal
        open
        user={{ id: 42, username: 'sofia_mx' }}
        canAdjust={false}
        onClose={jest.fn()}
      />,
    );

    const retryBtn = await screen.findByRole('button', { name: /common\.retry/i });
    fireEvent.click(retryBtn);

    expect(await screen.findByTestId('admin-loyalty-points-balance')).toHaveTextContent('1,450');
    expect(adminApi.getUserLoyalty).toHaveBeenCalledTimes(2);
  });

  it('disables Adjust Points submit while load failed or loyaltyData is missing and re-enables after retry', async () => {
    (adminApi.getUserLoyalty as jest.Mock)
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce({ data: sampleLoyaltyResponse });

    render(
      <AdminUserLoyaltyModal
        open
        user={{ id: 42, username: 'sofia_mx' }}
        canAdjust
        onClose={jest.fn()}
      />,
    );

    const retryBtn = await screen.findByRole('button', { name: /common\.retry/i });
    const submitBtn = screen.getByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' });
    expect(submitBtn).toBeDisabled();

    fireEvent.click(retryBtn);
    expect(await screen.findByTestId('admin-loyalty-points-balance')).toHaveTextContent('1,450');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' })).not.toBeDisabled();
    });
  });

  it('prevents duplicate loyalty adjustments on rapid synchronous double-click before validation settles', async () => {
    let resolveAdjust: ((value: unknown) => void) | undefined;
    (adminApi.adjustUserLoyalty as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveAdjust = resolve;
      }),
    );

    render(
      <AdminUserLoyaltyModal
        open
        user={{ id: 42, username: 'sofia_mx' }}
        canAdjust
        onClose={jest.fn()}
      />,
    );

    expect(await screen.findByTestId('admin-loyalty-points-balance')).toHaveTextContent('1,450');

    const deltaInput = screen.getByLabelText(/pages\.adminLoyalty\.pointsDeltaLabel/i);
    const reasonInput = screen.getByLabelText(/pages\.adminLoyalty\.reasonLabel/i);
    fireEvent.change(deltaInput, { target: { value: '50' } });
    fireEvent.change(reasonInput, { target: { value: 'Double-click guard test' } });

    const submitBtn = screen.getByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(adminApi.adjustUserLoyalty).toHaveBeenCalledTimes(1);
    });

    resolveAdjust?.({
      data: {
        account: { ...sampleLoyaltyResponse.account, pointsBalance: 1500 },
        ledgerEntry: sampleLoyaltyResponse.ledger.items[0],
        idempotentReplay: false,
      },
    });
    await waitFor(() => {
      expect(submitBtn).not.toBeDisabled();
    });
  });
});
