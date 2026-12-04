import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';

jest.mock('../api/admin', () => ({
  adminApi: {
    getUsersPage: jest.fn(),
    getUserSummary: jest.fn(),
    getRoles: jest.fn(),
    getMyPermissions: jest.fn(),
    exportUsers: jest.fn(),
    updateUser: jest.fn(),
    updateUserStatus: jest.fn(),
    deleteUser: jest.fn(),
    assignUserRole: jest.fn(),
    getUserLoyalty: jest.fn(),
    adjustUserLoyalty: jest.fn(),
    getCustomerSegments: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  userApi: {
    getProfile: jest.fn(),
  },
}));

jest.mock('../i18n', () => {
  const t = (key: string, params?: Record<string, string | number>) => {
    let label = key;
    Object.entries(params || {}).forEach(([name, value]) => {
      label = label.replace(`{${name}}`, String(value));
    });
    return label;
  };
  return {
    useLanguage: () => ({ language: 'en', t }),
  };
});

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value?: number | null) => `MX$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../utils/safeStorage', () => ({
  hasStoredValue: () => true,
  getLocalStorageItem: () => null,
  setLocalStorageItem: () => undefined,
}));

const UserManagement = require('./UserManagement').default as typeof import('./UserManagement').default;
const { adminApi: mockAdminApi } = require('../api/admin');
const { userApi: mockUserApi } = require('../api');

// The page debounces keyword input by 300ms before it refetches; waiting past
// that is what lets a queued search actually reach the API mock.
const KEYWORD_DEBOUNCE_WAIT_MS = 400;

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve: Deferred<T>['resolve'] = () => undefined;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
};

const buildUser = (id: number, username: string) => ({
  id,
  username,
  email: `${username}@example.com`,
  phone: '5550000000',
  role: 'USER',
  roleCode: 'USER',
  status: 'ACTIVE',
});

const usersPage = (users: Array<ReturnType<typeof buildUser>>) => ({
  data: { items: users, page: 1, size: 10, total: users.length },
});

const usersPageWithSize = (users: Array<ReturnType<typeof buildUser>>, size: number) => ({
  data: { items: users, page: 1, size, total: 500 },
});

const summaryResponse = { data: { total: 0, active: 0, disabled: 0, admins: 0, missingEmail: 0, missingPhone: 0 } };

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
  (mockUserApi.getProfile as jest.Mock).mockResolvedValue({ data: { id: 1, role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN' } });
  (mockAdminApi.getRoles as jest.Mock).mockResolvedValue({ data: [] });
  (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({ data: [] });
  (mockAdminApi.getUserSummary as jest.Mock).mockResolvedValue(summaryResponse);
});

const renderPage = () => render(
  <MemoryRouter>
    <UserManagement />
  </MemoryRouter>,
);

const flushMicrotasks = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve();
    }
  });
};

describe('UserManagement admin search', () => {
  jest.setTimeout(20000);

  it('keeps user rows visible when the admin summary is temporarily unavailable', async () => {
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([buildUser(1, 'summary-fallback-user')]));
    (mockAdminApi.getUserSummary as jest.Mock).mockRejectedValueOnce(new Error('summary unavailable'));

    renderPage();

    expect(await screen.findByText('summary-fallback-user')).toBeInTheDocument();
    expect(await screen.findByText('pages.adminUsers.staleDataWarning')).toBeInTheDocument();
  });

  it('keeps the newest result set when a superseded search resolves last', async () => {
    // Each call parks its resolver so two searches can be in flight at once and
    // completed out of order.
    const deferreds: Array<Deferred<ReturnType<typeof usersPage>>> = [];
    (mockAdminApi.getUsersPage as jest.Mock).mockImplementation(() => {
      const deferred = createDeferred<ReturnType<typeof usersPage>>();
      deferreds.push(deferred);
      return deferred.promise;
    });

    renderPage();
    await waitFor(() => {
      expect(deferreds.length).toBeGreaterThan(0);
    });

    // Resolve the initial load so the table is on screen and the search input
    // is rendered.
    deferreds[0].resolve(usersPage([buildUser(1, 'initial-user')]));
    await flushMicrotasks();

    const searchInput = await screen.findByLabelText(/searchPlaceholder/i);

    // Type the stale keyword, let the debounce fire, and leave that request
    // parked so the later one can overtake it.
    fireEvent.change(searchInput, { target: { value: 'ana' } });
    await act(async () => {
      await new Promise((resolve) => { setTimeout(resolve, KEYWORD_DEBOUNCE_WAIT_MS); });
    });
    await waitFor(() => {
      expect(deferreds.length).toBe(2);
    });
    const supersededIndex = 1;

    fireEvent.change(searchInput, { target: { value: 'bruno' } });
    await act(async () => {
      await new Promise((resolve) => { setTimeout(resolve, KEYWORD_DEBOUNCE_WAIT_MS); });
    });
    await waitFor(() => {
      expect(deferreds.length).toBe(3);
    });
    const currentIndex = 2;

    // The newer search answers first; the superseded one then answers with a
    // stale page that must not replace it.
    deferreds[currentIndex].resolve(usersPage([buildUser(3, 'bruno-current')]));
    await flushMicrotasks();
    deferreds[supersededIndex].resolve(usersPage([buildUser(2, 'ana-superseded')]));
    await flushMicrotasks();

    expect(screen.getByText('bruno-current')).toBeInTheDocument();
    expect(screen.queryByText('ana-superseded')).not.toBeInTheDocument();
  });

  it('debounces keyword typing into a single request per settled keyword', async () => {
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([buildUser(1, 'initial-user')]));

    renderPage();
    await waitFor(() => {
      expect(mockAdminApi.getUsersPage).toHaveBeenCalledTimes(1);
    });

    const searchInput = await screen.findByLabelText(/searchPlaceholder/i);
    // Five keystrokes inside one debounce window must collapse into one fetch
    // rather than one request per character.
    ['a', 'an', 'ana', 'anab', 'anabel'].forEach((value) => {
      fireEvent.change(searchInput, { target: { value } });
    });
    await act(async () => {
      await new Promise((resolve) => { setTimeout(resolve, KEYWORD_DEBOUNCE_WAIT_MS); });
    });

    await waitFor(() => {
      expect(mockAdminApi.getUsersPage).toHaveBeenCalledTimes(2);
    });
    expect(mockAdminApi.getUsersPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ keyword: 'anabel' }),
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('keeps the operator page size when a filter change refetches', async () => {
    // The server echoes back the size the operator selected (50). A later filter
    // edit must reuse it instead of snapping back to the 20-row default.
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(
      usersPageWithSize([buildUser(1, 'initial-user')], 50),
    );

    renderPage();
    await waitFor(() => {
      expect(mockAdminApi.getUsersPage).toHaveBeenCalledTimes(1);
    });

    const searchInput = await screen.findByLabelText(/searchPlaceholder/i);
    fireEvent.change(searchInput, { target: { value: 'ana' } });
    await act(async () => {
      await new Promise((resolve) => { setTimeout(resolve, KEYWORD_DEBOUNCE_WAIT_MS); });
    });

    await waitFor(() => {
      expect(mockAdminApi.getUsersPage).toHaveBeenCalledTimes(2);
    });
    expect(mockAdminApi.getUsersPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ keyword: 'ana', size: 50 }),
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('displays custom RBAC roleCode instead of masking CUSTOMER_SERVICE as ADMIN', async () => {
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['users'] },
    });
    (mockAdminApi.getRoles as jest.Mock).mockResolvedValue({
      data: [
        { code: 'ADMIN', name: 'Admin' },
        { code: 'CUSTOMER_SERVICE', name: 'Customer service' },
      ],
    });
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([
      {
        ...buildUser(2, 'maria_cs'),
        role: 'ADMIN',
        roleCode: 'CUSTOMER_SERVICE',
      },
    ]));

    renderPage();

    await screen.findByText('maria_cs');
    const roleSelect = await waitFor(() => {
      const trigger = document.querySelector<HTMLElement>('[aria-label="pages.adminUsers.roleCode: maria_cs"]');
      expect(trigger).not.toBeNull();
      expect(trigger).toHaveTextContent('Customer service');
      return trigger as HTMLElement;
    });
    expect(roleSelect).toHaveTextContent('Customer service');
  });

  it('skips adminApi.getRoles for regular ADMIN users and keeps built-in role filter options', async () => {
    (mockUserApi.getProfile as jest.Mock).mockResolvedValue({ data: { id: 2, role: 'ADMIN', roleCode: 'ADMIN' } });
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({ data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['users'] } });
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([
      {
        ...buildUser(3, 'maria_cs'),
        role: 'ADMIN',
        roleCode: 'CUSTOMER_SERVICE',
      },
    ]));

    renderPage();

    await screen.findByText('maria_cs');
    await flushMicrotasks();
    expect(mockAdminApi.getRoles).not.toHaveBeenCalled();
    expect(screen.getByText('pages.adminUsers.roleValues.CUSTOMER_SERVICE')).toBeInTheDocument();
  });

  it('triggers immediate search on Enter in the keyword input and shows the read-only identity note in Edit Profile', async () => {
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['users', 'users:write'] },
    });
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([buildUser(11, 'carlos')]));

    renderPage();
    await screen.findByText('carlos');

    const searchInput = await screen.findByLabelText(/searchPlaceholder/i);
    fireEvent.change(searchInput, { target: { value: 'carlos' } });
    fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter' });

    await waitFor(() => {
      expect(mockAdminApi.getUsersPage).toHaveBeenCalledWith(
        expect.objectContaining({ keyword: 'carlos' }),
        expect.objectContaining({ signal: expect.anything() }),
      );
    });

    const editBtn = await screen.findByRole('button', { name: /common\.edit: carlos/i });
    fireEvent.click(editBtn);

    expect(await screen.findByText('pages.adminUsers.identityReadOnlyNote')).toBeInTheDocument();
  });

  it('opens the Loyalty Console modal for registered users, submits adjustment with loyalty:adjust, and refreshes ledger', async () => {
    (mockUserApi.getProfile as jest.Mock).mockResolvedValue({ data: { id: 1, role: 'ADMIN', roleCode: 'ADMIN' } });
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['users', 'loyalty', 'loyalty:adjust'] },
    });
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([
      buildUser(15, 'sofia'),
      { ...buildUser(16, 'guest_shopper'), status: 'GUEST' },
    ]));
    (mockAdminApi.getUserLoyalty as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          user: { id: 15, username: 'sofia', email: 'sofia@example.com', status: 'ACTIVE' },
          account: {
            userId: 15,
            pointsBalance: 320,
            lifetimePoints: 500,
            lifetimeSpend: 250.5,
            tier: 'SILVER',
            tierMultiplier: 1.25,
            nextTier: 'GOLD',
            spendToNextTier: 249.5,
          },
          ledger: {
            items: [
              {
                id: 901,
                deltaPoints: 320,
                balanceAfter: 320,
                eventType: 'ORDER_EARN',
                description: 'Order #1001',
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
          user: { id: 15, username: 'sofia', email: 'sofia@example.com', status: 'ACTIVE' },
          account: {
            userId: 15,
            pointsBalance: 470,
            lifetimePoints: 650,
            lifetimeSpend: 250.5,
            tier: 'SILVER',
            tierMultiplier: 1.25,
            nextTier: 'GOLD',
            spendToNextTier: 249.5,
          },
          ledger: {
            items: [
              {
                id: 902,
                deltaPoints: 150,
                balanceAfter: 470,
                eventType: 'ADMIN_ADJUST',
                description: 'Delayed shipment credit',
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
          userId: 15,
          pointsBalance: 470,
          lifetimePoints: 650,
          lifetimeSpend: 250.5,
          tier: 'SILVER',
          tierMultiplier: 1.25,
          nextTier: 'GOLD',
          spendToNextTier: 249.5,
        },
        ledgerEntry: {
          id: 902,
          deltaPoints: 150,
          balanceAfter: 470,
          eventType: 'ADMIN_ADJUST',
          description: 'Delayed shipment credit',
          createdAt: '2026-12-01T12:00:00Z',
        },
        idempotentReplay: false,
      },
    });

    renderPage();
    await screen.findByText('sofia');

    // Guest users do not get a Loyalty button
    expect(screen.queryByRole('button', { name: /pages\.adminLoyalty\.manageButton: guest_shopper/i })).not.toBeInTheDocument();

    const loyaltyBtn = await screen.findByRole('button', { name: /pages\.adminLoyalty\.manageButton: sofia/i });
    fireEvent.click(loyaltyBtn);

    expect(await screen.findByTestId('admin-loyalty-modal')).toBeInTheDocument();
    expect(await screen.findByTestId('admin-loyalty-points-balance')).toHaveTextContent('320');
    expect(screen.getByTestId('admin-loyalty-lifetime-spend')).toHaveTextContent('MX$250.50');
    expect(screen.getByText('pages.adminLoyalty.balanceAfterColumn')).toBeInTheDocument();
    expect(screen.getByText('Order #1001')).toBeInTheDocument();

    const deltaInput = screen.getByLabelText(/pages\.adminLoyalty\.pointsDeltaLabel/i);
    const reasonInput = screen.getByLabelText(/pages\.adminLoyalty\.reasonLabel/i);
    fireEvent.change(deltaInput, { target: { value: '150' } });
    fireEvent.change(reasonInput, { target: { value: 'Delayed shipment credit' } });

    const submitBtn = screen.getByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockAdminApi.adjustUserLoyalty).toHaveBeenCalledWith(
        15,
        expect.objectContaining({
          pointsDelta: 150,
          reason: 'Delayed shipment credit',
          idempotencyKey: expect.any(String),
        }),
      );
    });
    expect(await screen.findByText('Delayed shipment credit')).toBeInTheDocument();
    expect(screen.getByTestId('admin-loyalty-points-balance')).toHaveTextContent('470');
  });

  it('shows read-only loyalty notice when operator lacks loyalty:adjust permission', async () => {
    (mockUserApi.getProfile as jest.Mock).mockResolvedValue({ data: { id: 2, role: 'ADMIN', roleCode: 'ADMIN' } });
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['users', 'loyalty'] },
    });
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([buildUser(18, 'diego')]));
    (mockAdminApi.getUserLoyalty as jest.Mock).mockResolvedValueOnce({
      data: {
        user: { id: 18, username: 'diego', status: 'ACTIVE' },
        account: {
          userId: 18,
          pointsBalance: 50,
          lifetimePoints: 50,
          lifetimeSpend: 40,
          tier: 'BRONZE',
          tierMultiplier: 1,
          nextTier: 'SILVER',
          spendToNextTier: 160,
        },
        ledger: { items: [], page: 0, size: 10, total: 0, totalPages: 0 },
      },
    });

    renderPage();
    await screen.findByText('diego');

    const loyaltyBtn = await screen.findByRole('button', { name: /pages\.adminLoyalty\.manageButton: diego/i });
    fireEvent.click(loyaltyBtn);

    expect(await screen.findByTestId('loyalty-no-adjust-permission')).toHaveTextContent('pages.adminLoyalty.noAdjustPermission');
    expect(screen.queryByRole('button', { name: 'pages.adminLoyalty.adjustSubmit' })).not.toBeInTheDocument();
  });

  it('syncs keyword filter from ?keyword= URL searchParams on mount and navigation', async () => {
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([buildUser(21, 'luna_vip')]));

    const DeepLinkHarness: React.FC = () => {
      const navigate = useNavigate();
      return (
        <>
          <button type="button" onClick={() => navigate('/admin/users?keyword=mateo')}>Jump Mateo</button>
          <UserManagement />
        </>
      );
    };

    render(
      <MemoryRouter initialEntries={['/admin/users?keyword=luna_vip']}>
        <DeepLinkHarness />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockAdminApi.getUsersPage).toHaveBeenCalledWith(
        expect.objectContaining({ keyword: 'luna_vip' }),
        expect.objectContaining({ signal: expect.anything() }),
      );
    });
    const searchInput = await screen.findByLabelText(/searchPlaceholder/i);
    expect((searchInput as HTMLInputElement).value).toBe('luna_vip');

    fireEvent.click(screen.getByRole('button', { name: 'Jump Mateo' }));
    expect((searchInput as HTMLInputElement).value).toBe('mateo');

    await act(async () => {
      await new Promise((resolve) => { setTimeout(resolve, KEYWORD_DEBOUNCE_WAIT_MS); });
    });

    await waitFor(() => {
      expect(mockAdminApi.getUsersPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ keyword: 'mateo' }),
        expect.objectContaining({ signal: expect.anything() }),
      );
    });
  });

  it('keeps SUPER_ADMIN role controls intact when userApi.getProfile fails after getMyPermissions succeeds', async () => {
    (mockUserApi.getProfile as jest.Mock).mockRejectedValueOnce(new Error('profile unavailable'));
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['users', 'users:write', 'users:status'] },
    });
    (mockAdminApi.getRoles as jest.Mock).mockResolvedValue({
      data: [{ code: 'ADMIN', name: 'Admin' }],
    });
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([buildUser(31, 'elena')]));

    renderPage();
    await screen.findByText('elena');

    await waitFor(() => {
      const roleSelect = document.querySelector<HTMLElement>('[aria-label="pages.adminUsers.roleCode: elena"]');
      expect(roleSelect).not.toBeNull();
    });
  });

  it('surfaces a retryable warning when admin permissions fail to load', async () => {
    (mockAdminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('permissions unavailable'))
      .mockResolvedValueOnce({
        data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['users', 'users:write'] },
      });
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([buildUser(32, 'hector')]));

    renderPage();
    expect(await screen.findByText('common.permissionsLoadWarning')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common.retryPermissions' }));
    await waitFor(() => {
      expect(screen.queryByText('common.permissionsLoadWarning')).not.toBeInTheDocument();
    });
  });

  it('loads Customer RFM segments, filters cohort table on chip click, and clears segment', async () => {
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([buildUser(41, 'sofia_vip')]));
    (mockAdminApi.getCustomerSegments as jest.Mock).mockResolvedValue({
      data: {
        windowDays: 90,
        totalCustomers: 12,
        segments: [
          { segment: 'CHAMPIONS', userCount: 4, sharePct: 33.3, totalNetSpend: 4800, avgOrderValue: 240, avgOrders: 5 },
          { segment: 'LOYAL', userCount: 3, sharePct: 25.0, totalNetSpend: 1800, avgOrderValue: 150, avgOrders: 4 },
          { segment: 'AT_RISK', userCount: 2, sharePct: 16.7, totalNetSpend: 600, avgOrderValue: 100, avgOrders: 3 },
          { segment: 'NEW_CUSTOMERS', userCount: 2, sharePct: 16.7, totalNetSpend: 220, avgOrderValue: 110, avgOrders: 1 },
          { segment: 'HIBERNATING', userCount: 1, sharePct: 8.3, totalNetSpend: 90, avgOrderValue: 90, avgOrders: 1 },
        ],
        customers: [
          {
            userId: 41,
            username: 'sofia_vip',
            email: 'sofia@example.com',
            tier: 'PAW_VIP',
            pointsBalance: 1200,
            orderCount: 6,
            netSpend: 1440,
            lastOrderAt: '2026-12-01T10:00:00Z',
            daysSinceLastOrder: 2,
            segment: 'CHAMPIONS',
          },
        ],
      },
    });

    renderPage();

    const rfmPanel = await screen.findByTestId('user-management-rfm-panel');
    expect(mockAdminApi.getCustomerSegments).toHaveBeenCalledWith(
      { days: 90, segment: undefined, limit: 50 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    const championsChip = screen.getByRole('button', { name: /pages\.adminUsers\.rfmChampions/i });
    expect(championsChip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(championsChip);

    await waitFor(() => {
      expect(championsChip).toHaveAttribute('aria-pressed', 'true');
      expect(mockAdminApi.getCustomerSegments).toHaveBeenCalledWith(
        { days: 90, segment: 'CHAMPIONS', limit: 50 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(rfmPanel).toHaveTextContent('PAW_VIP');
    expect(rfmPanel).toHaveTextContent('MX$1440.00');
    expect(rfmPanel).toHaveTextContent('2d');

    fireEvent.click(screen.getByRole('button', { name: 'pages.adminUsers.rfmClearSegment' }));
    await waitFor(() => {
      expect(championsChip).toHaveAttribute('aria-pressed', 'false');
    });
  });

  it('toggles user status via dedicated updateUserStatus endpoint', async () => {
    (mockAdminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['users', 'users:status'] },
    });
    const targetUser = buildUser(52, 'carlos_m');
    (mockAdminApi.getUsersPage as jest.Mock).mockResolvedValue(usersPage([targetUser]));
    (mockAdminApi.updateUserStatus as jest.Mock).mockResolvedValue({ data: { ...targetUser, status: 'BANNED' } });

    renderPage();
    await screen.findByText('carlos_m');

    const banButton = screen.getByRole('button', { name: 'pages.adminUsers.ban: carlos_m' });
    await waitFor(() => expect(banButton).not.toBeDisabled());
    fireEvent.click(banButton);
    fireEvent.click(await screen.findByText('common.confirm'));

    await waitFor(() => expect(mockAdminApi.updateUserStatus).toHaveBeenCalledWith(52, 'BANNED'));
  });
});
