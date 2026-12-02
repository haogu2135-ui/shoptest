import fs from 'fs';
import path from 'path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

jest.mock('../api/admin', () => ({
  adminApi: {
    getMyPermissions: jest.fn(),
    getLoyaltySummary: jest.fn(),
    getLoyaltyAccounts: jest.fn(),
    exportLoyaltyAccountsCsv: jest.fn(),
    getUserLoyalty: jest.fn(),
    adjustUserLoyalty: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value?: number | null) => `MX$${Number(value || 0).toFixed(2)}`,
  }),
}));

let mockLanguage = 'en';
let mockTVersion = 0;

jest.mock('../i18n', () => ({
  useLanguage: () => {
    const version = mockTVersion;
    const t = (key: string, params?: Record<string, string | number>) => {
      void version;
      let label = key;
      Object.entries(params || {}).forEach(([name, value]) => {
        label = label.replace(`{${name}}`, String(value));
      });
      return label;
    };
    return { language: mockLanguage, t };
  },
}));

const LoyaltyManagement = require('./LoyaltyManagement').default as typeof import('./LoyaltyManagement').default;
const { adminApi: mockAdminApi } = require('../api/admin');

const summaryFixture = {
  totalAccounts: 42,
  tierCounts: { BRONZE: 20, SILVER: 12, GOLD: 7, PAW_VIP: 3 },
  activePointsTotal: 15800,
  lifetimePointsTotal: 25400,
  lifetimeIssuedPoints: 25400,
  lifetimeRedeemedPoints: 9600,
  lifetimeSpendTotal: 128450.5,
};

const accountFixture = {
  userId: 101,
  username: 'luna_vip',
  email: 'luna@example.com',
  phone: '5551112222',
  userStatus: 'ACTIVE',
  pointsBalance: 1450,
  lifetimePoints: 3200,
  lifetimeSpend: 6850.25,
  tier: 'PAW_VIP' as const,
  tierMultiplier: 2,
  updatedAt: '2026-12-01T10:00:00Z',
};

const LocationEcho: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-echo">{`${location.pathname}${location.search}`}</div>;
};

const renderPage = () => render(
  <MemoryRouter initialEntries={['/admin/loyalty']}>
    <Routes>
      <Route path="/admin/loyalty" element={<LoyaltyManagement />} />
      <Route path="/admin/users" element={<LocationEcho />} />
    </Routes>
  </MemoryRouter>,
);

beforeAll(() => {
  class ResizeObserverMock {
    observe() { return undefined; }

    unobserve() { return undefined; }

    disconnect() { return undefined; }
  }
  (global as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverMock;
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }),
    });
  }
});

beforeEach(() => {
  jest.clearAllMocks();
  mockLanguage = 'en';
  mockTVersion = 0;
  (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
    data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['loyalty', 'loyalty:adjust', 'users'] },
  });
  (mockAdminApi.getLoyaltySummary as jest.Mock).mockResolvedValue({ data: summaryFixture });
  (mockAdminApi.getLoyaltyAccounts as jest.Mock).mockResolvedValue({
    data: {
      items: [accountFixture],
      page: 0,
      size: 20,
      total: 1,
      totalPages: 1,
    },
  });
  (mockAdminApi.exportLoyaltyAccountsCsv as jest.Mock).mockResolvedValue({
    data: new Blob(['\ufeffuserId,username\r\n101,luna_vip\r\n'], { type: 'text/csv;charset=utf-8;' }),
    rowCount: 1,
    truncated: false,
  });
});

describe('LoyaltyManagement', () => {
  jest.setTimeout(30000);

  it('renders KPI strip with formatted lifetime spend, accounts table, and navigates to user deep link', async () => {
    renderPage();

    expect(await screen.findByText('luna_vip', {}, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.getByTestId('loyalty-kpi-total-accounts')).toHaveTextContent('42');
    expect(screen.getByTestId('loyalty-kpi-active-points')).toHaveTextContent('15,800');
    expect(screen.getByTestId('loyalty-kpi-lifetime-issued')).toHaveTextContent('25,400');
    expect(screen.getByTestId('loyalty-kpi-lifetime-redeemed')).toHaveTextContent('9,600');
    expect(screen.getByTestId('loyalty-kpi-lifetime-spend')).toHaveTextContent('MX$128450.50');
    expect(screen.getByText('MX$6850.25')).toBeInTheDocument();

    const viewUserBtn = screen.getByRole('button', { name: 'pages.adminLoyalty.viewUserButton: luna_vip' });
    fireEvent.click(viewUserBtn);
    expect(await screen.findByTestId('location-echo')).toHaveTextContent('/admin/users?keyword=luna_vip');
  });

  it('filters accounts by tier chip and keyword search, and exports CSV safely', async () => {
    const createObjectUrlMock = jest.fn(() => 'blob:loyalty-csv');
    const revokeObjectUrlMock = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = createObjectUrlMock;
    URL.revokeObjectURL = revokeObjectUrlMock;

    try {
      renderPage();
      await screen.findByText('luna_vip', {}, { timeout: 6000 });

      fireEvent.click(screen.getByRole('button', { name: /PAW_VIP/i }));
      await waitFor(() => {
        expect(mockAdminApi.getLoyaltyAccounts).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 0, size: 20, tier: 'PAW_VIP' }),
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });

      const searchInput = screen.getByLabelText(/pages\.adminLoyalty\.searchPlaceholder/i);
      fireEvent.change(searchInput, { target: { value: 'luna' } });
      fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter' });

      await waitFor(() => {
        expect(mockAdminApi.getLoyaltyAccounts).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 0, tier: 'PAW_VIP', keyword: 'luna' }),
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });

      fireEvent.click(screen.getByRole('button', { name: /pages\.adminLoyalty\.exportCsv/i }));
      await waitFor(() => {
        expect(mockAdminApi.exportLoyaltyAccountsCsv).toHaveBeenCalledWith({
          tier: 'PAW_VIP',
          keyword: 'luna',
        });
        expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:loyalty-csv');
      }, { timeout: 2500 });

      const messageApi = require('../components/ShopMessage').default as { warning: jest.Mock; success: jest.Mock };
      const warningSpy = jest.spyOn(messageApi, 'warning').mockImplementation(() => undefined);
      (mockAdminApi.exportLoyaltyAccountsCsv as jest.Mock).mockResolvedValueOnce({
        data: new Blob(['\ufeffuserId,username\r\n'], { type: 'text/csv;charset=utf-8;' }),
        rowCount: 5000,
        truncated: true,
      });
      fireEvent.click(screen.getByRole('button', { name: /pages\.adminLoyalty\.exportCsv/i }));
      await waitFor(() => {
        expect(warningSpy).toHaveBeenCalledWith('pages.adminLoyalty.exportTruncated');
      });
      await waitFor(() => {
        expect(revokeObjectUrlMock).toHaveBeenCalledTimes(2);
      }, { timeout: 2500 });
      warningSpy.mockRestore();
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it('opens the Ledger & Manual Adjust modal, submits points adjustment, and refreshes ledger', async () => {
    (mockAdminApi.getUserLoyalty as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          user: { id: 101, username: 'luna_vip', email: 'luna@example.com', status: 'ACTIVE' },
          account: {
            userId: 101,
            pointsBalance: 1450,
            lifetimePoints: 3200,
            lifetimeSpend: 6850.25,
            tier: 'PAW_VIP',
            tierMultiplier: 2,
            nextTier: null,
            spendToNextTier: 0,
          },
          ledger: {
            items: [
              {
                id: 501,
                deltaPoints: 450,
                balanceAfter: 1450,
                eventType: 'ORDER_EARN',
                description: 'Order #2042',
                createdAt: '2026-12-01T10:00:00Z',
              },
            ],
            page: 0,
            size: 10,
            total: 1,
            totalPages: 1,
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          user: { id: 101, username: 'luna_vip', email: 'luna@example.com', status: 'ACTIVE' },
          account: {
            userId: 101,
            pointsBalance: 1700,
            lifetimePoints: 3450,
            lifetimeSpend: 6850.25,
            tier: 'PAW_VIP',
            tierMultiplier: 2,
            nextTier: null,
            spendToNextTier: 0,
          },
          ledger: {
            items: [
              {
                id: 502,
                deltaPoints: 250,
                balanceAfter: 1700,
                eventType: 'ADMIN_ADJUST',
                description: 'VIP retention bonus',
                createdAt: '2026-12-01T12:00:00Z',
              },
            ],
            page: 0,
            size: 10,
            total: 2,
            totalPages: 1,
          },
        },
      });
    (mockAdminApi.adjustUserLoyalty as jest.Mock).mockResolvedValueOnce({
      data: {
        account: {
          userId: 101,
          pointsBalance: 1700,
          lifetimePoints: 3450,
          lifetimeSpend: 6850.25,
          tier: 'PAW_VIP',
          tierMultiplier: 2,
          nextTier: null,
          spendToNextTier: 0,
        },
        ledgerEntry: {
          id: 502,
          deltaPoints: 250,
          balanceAfter: 1700,
          eventType: 'ADMIN_ADJUST',
          description: 'VIP retention bonus',
          createdAt: '2026-12-01T12:00:00Z',
        },
        idempotentReplay: false,
      },
    });

    renderPage();
    await screen.findByText('luna_vip', {}, { timeout: 6000 });

    fireEvent.click(screen.getByRole('button', { name: 'pages.adminLoyalty.adjustButton: luna_vip' }));

    expect(await screen.findByTestId('loyalty-console-modal')).toBeInTheDocument();
    expect(await screen.findByTestId('loyalty-console-modal-balance')).toHaveTextContent('1,450');
    expect(screen.getByText('pages.adminLoyalty.balanceAfterColumn')).toBeInTheDocument();
    expect(screen.getByText('Order #2042')).toBeInTheDocument();

    const deltaInput = screen.getByLabelText(/pages\.adminLoyalty\.pointsDeltaLabel/i);
    const reasonInput = screen.getByLabelText(/pages\.adminLoyalty\.reasonLabel/i);
    fireEvent.change(deltaInput, { target: { value: '250' } });
    fireEvent.change(reasonInput, { target: { value: 'VIP retention bonus' } });

    fireEvent.click(screen.getByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' }));

    await waitFor(() => {
      expect(mockAdminApi.adjustUserLoyalty).toHaveBeenCalledWith(
        101,
        expect.objectContaining({
          pointsDelta: 250,
          reason: 'VIP retention bonus',
          idempotencyKey: expect.any(String),
        }),
      );
    });
    expect(await screen.findByText('VIP retention bonus')).toBeInTheDocument();
    expect(screen.getByTestId('loyalty-console-modal-balance')).toHaveTextContent('1,700');
  });

  it('hides manual adjustment form when operator lacks loyalty:adjust permission', async () => {
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['loyalty'] },
    });
    (mockAdminApi.getUserLoyalty as jest.Mock).mockResolvedValueOnce({
      data: {
        user: { id: 101, username: 'luna_vip', email: 'luna@example.com', status: 'ACTIVE' },
        account: {
          userId: 101,
          pointsBalance: 1450,
          lifetimePoints: 3200,
          lifetimeSpend: 6850.25,
          tier: 'PAW_VIP',
          tierMultiplier: 2,
          nextTier: null,
          spendToNextTier: 0,
        },
        ledger: { items: [], page: 0, size: 10, total: 0, totalPages: 0 },
      },
    });

    renderPage();
    await screen.findByText('luna_vip', {}, { timeout: 6000 });

    fireEvent.click(screen.getByRole('button', { name: 'pages.adminLoyalty.adjustButton: luna_vip' }));

    expect(await screen.findByTestId('loyalty-console-no-adjust-permission')).toHaveTextContent('pages.adminLoyalty.noAdjustPermission');
    expect(screen.queryByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' })).not.toBeInTheDocument();
  });

  it('blocks loyalty data fetches when operator lacks loyalty page permission', async () => {
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['users'] },
    });

    renderPage();

    expect(await screen.findByTestId('loyalty-no-page-permission')).toBeInTheDocument();
    expect(mockAdminApi.getLoyaltySummary).not.toHaveBeenCalled();
    expect(mockAdminApi.getLoyaltyAccounts).not.toHaveBeenCalled();
  });

  it('hides row View user button and error-recovery users link when operator lacks users permission', async () => {
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['loyalty', 'loyalty:adjust'] },
    });

    const { unmount } = renderPage();
    expect(await screen.findByText('luna_vip', {}, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'pages.adminLoyalty.viewUserButton: luna_vip' })).not.toBeInTheDocument();
    unmount();

    (mockAdminApi.getLoyaltyAccounts as jest.Mock).mockRejectedValueOnce(new Error('accounts unavailable'));
    renderPage();
    expect(await screen.findByRole('heading', { name: 'pages.adminLoyalty.loadFailed' }, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'adminLayout.users' })).not.toBeInTheDocument();
  });

  it('keeps permission state and open loyalty modal intact when language changes', async () => {
    (mockAdminApi.getUserLoyalty as jest.Mock).mockResolvedValueOnce({
      data: {
        user: { id: 101, username: 'luna_vip', email: 'luna@example.com', status: 'ACTIVE' },
        account: {
          userId: 101,
          pointsBalance: 1450,
          lifetimePoints: 3200,
          lifetimeSpend: 6850.25,
          tier: 'PAW_VIP',
          tierMultiplier: 2,
          nextTier: null,
          spendToNextTier: 0,
        },
        ledger: { items: [], page: 0, size: 10, total: 0, totalPages: 0 },
      },
    });

    const { rerender } = renderPage();
    await screen.findByText('luna_vip', {}, { timeout: 6000 });

    fireEvent.click(screen.getByRole('button', { name: 'pages.adminLoyalty.adjustButton: luna_vip' }));
    expect(await screen.findByTestId('loyalty-console-modal')).toBeInTheDocument();
    expect(mockAdminApi.getMyPermissions).toHaveBeenCalledTimes(1);

    mockLanguage = 'es';
    mockTVersion += 1;
    rerender(
      <MemoryRouter initialEntries={['/admin/loyalty']}>
        <Routes>
          <Route path="/admin/loyalty" element={<LoyaltyManagement />} />
          <Route path="/admin/users" element={<LocationEcho />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('loyalty-console-modal')).toBeInTheDocument();
    expect(screen.getByTestId('loyalty-console-modal-balance')).toHaveTextContent('1,450');
    expect(mockAdminApi.getMyPermissions).toHaveBeenCalledTimes(1);
  });

  it('renders retryable permissions warning UI when getMyPermissions fails and recovers on retry', async () => {
    (mockAdminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('permissions unavailable'))
      .mockResolvedValueOnce({
        data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['loyalty', 'loyalty:adjust', 'users'] },
      });

    renderPage();

    expect(await screen.findByText('common.permissionsLoadWarning')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common.retryPermissions' }));

    expect(await screen.findByText('luna_vip', {}, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.queryByText('common.permissionsLoadWarning')).not.toBeInTheDocument();
  });

  it('keeps CSS font sizes >= 12px, wires admin-shared-card-table, and stays free of broad any types', () => {
    const tsxSource = fs.readFileSync(path.join(__dirname, 'LoyaltyManagement.tsx'), 'utf8');
    const cssSource = fs.readFileSync(path.join(__dirname, 'LoyaltyManagement.css'), 'utf8');

    expect(tsxSource).toContain('loyalty-management-page__table admin-shared-card-table');
    expect(tsxSource).toContain('useAdminPermissions');
    expect(tsxSource).toContain('downloadBlob');
    expect(tsxSource).not.toMatch(/\bany\b/);
    expect(cssSource).not.toMatch(/font-size:\s*(?:[0-9]|1[01])px/);
  });
});
