import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { clearStoredAuthSession, userApi } from '../api';
import { adminApi, adminSupportApi } from '../api/admin';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import message from './ShopMessage';
import AdminLayout from './AdminLayout';

const mockSetLanguage = jest.fn();
let mockLanguage: 'en' | 'es' | 'zh' = 'en';

jest.mock('../api', () => ({
  clearStoredAuthSession: jest.fn(),
  createApiAbortController: () => new AbortController(),
  userApi: {
    getProfile: jest.fn(),
    logout: jest.fn().mockResolvedValue({}),
  },
}));

jest.mock('../api/admin', () => ({
  adminApi: {
    getMyPermissions: jest.fn(),
    getAlertSummary: jest.fn().mockResolvedValue({
      data: { openCount: 0, acknowledgedCount: 0, resolvedCount: 0, openBySeverity: {}, checkedAt: '' },
    }),
    getOrdersPage: jest.fn().mockResolvedValue({ data: { items: [] } }),
    getUsersPage: jest.fn().mockResolvedValue({ data: { items: [] } }),
    getUsers: jest.fn().mockResolvedValue({ data: [] }),
    getProducts: jest.fn().mockResolvedValue({ data: { items: [] } }),
  },
  adminSupportApi: {
    getUnreadCount: jest.fn().mockResolvedValue({ data: { count: 0 } }),
  },
}));

jest.mock('./ShopMessage', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
  },
}));

jest.mock('../i18n', () => {
  const map: Record<string, string> = {
    'adminLayout.title': 'Admin',
    'adminLayout.titleShort': 'Admin',
    'adminLayout.dashboard': 'Dashboard',
    'adminLayout.orders': 'Orders',
    'adminLayout.users': 'Users',
    'adminLayout.loyaltyNav': 'Loyalty & VIP',
    'adminLayout.registry': 'Service Registry',
    'adminLayout.docker': 'Docker management',
    'adminLayout.permissions': 'Permissions',
    'adminLayout.system': 'System Monitor',
    'adminLayout.alerts': 'Alerts',
    'adminLayout.openAlertsBadge': '{count} alerts',
    'adminLayout.openAlertsAria': '{count} open system alerts',
    'adminLayout.support': 'Support',
    'adminLayout.backStore': 'Back to store',
    'adminLayout.logout': 'Log out',
    'adminLayout.openMenu': 'Open admin menu',
    'adminLayout.navigation': 'Admin navigation',
    'adminLayout.checking': 'Checking permissions...',
    'adminLayout.noPermission': 'No admin permission',
    'adminLayout.groupDashboard': 'Dashboard',
    'adminLayout.groupCatalog': 'Catalog & Inventory',
    'adminLayout.groupOrders': 'Orders & Promotions',
    'adminLayout.groupCustomers': 'Customers & Support',
    'adminLayout.groupSystem': 'System & Security',
    'adminLayout.commandPaletteTitle': 'Quick Search',
    'adminLayout.commandPalettePlaceholder': 'Search modules, orders, users, or products...',
    'adminLayout.commandPaletteShortcut': '⌘K / Ctrl+K',
    'adminLayout.commandPaletteModules': 'Modules',
    'adminLayout.commandPaletteOrders': 'Orders',
    'adminLayout.commandPaletteUsers': 'Users',
    'adminLayout.commandPaletteProducts': 'Products',
    'adminLayout.commandPaletteEmpty': 'No matching modules or records found.',
    'adminLayout.commandPaletteSearching': 'Searching orders, users, and products...',
    'pages.adminUsers.roleValues.SUPER_ADMIN': 'Super Admin',
    'pages.adminUsers.roleValues.ADMIN': 'Admin',
    'nav.language': 'Language',
    'common.close': 'Close',
  };
  const t = (key: string, params?: Record<string, string | number>) => {
    let resolved = map[key] ?? (params?.defaultValue !== undefined ? String(params.defaultValue) : key);
    if (params) {
      Object.entries(params).forEach(([paramKey, value]) => {
        if (paramKey === 'defaultValue') return;
        resolved = resolved.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
      });
    }
    return resolved;
  };
  return {
    SUPPORTED_LANGUAGES: ['es', 'zh', 'en'],
    LANGUAGE_LABELS: { es: 'Español', zh: '中文', en: 'English' },
    ensureAdminSpanishPack: jest.fn().mockResolvedValue({}),
    useLanguage: () => ({
      language: mockLanguage,
      setLanguage: mockSetLanguage,
      t,
    }),
  };
});

describe('AdminLayout session preservation & header upgrades', () => {
  jest.setTimeout(20000);
  beforeEach(() => {
    jest.clearAllMocks();
    mockLanguage = 'en';
    window.localStorage.setItem('token', 'valid-token');
    (adminSupportApi.getUnreadCount as jest.Mock).mockResolvedValue({ data: { count: 0 } });
    (adminApi.getAlertSummary as jest.Mock).mockResolvedValue({
      data: { openCount: 0, acknowledgedCount: 0, resolvedCount: 0, openBySeverity: {}, checkedAt: '' },
    });
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('redirects logged-in non-admin customers to / without clearing their storefront session', async () => {
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 42, username: 'shopper1', email: 'shopper@example.com', role: 'USER' },
    });

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <Routes>
          <Route path="/" element={<div data-testid="storefront-home">Storefront Home</div>} />
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="orders" element={<div>Admin Orders</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('storefront-home')).toBeInTheDocument();
    expect(message.error).toHaveBeenCalledWith('No admin permission');
    expect(clearStoredAuthSession).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('token')).toBe('valid-token');
  });

  it('renders visible page title breadcrumb, admin identity & role, language switcher, and quick module search', async () => {
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 1, username: 'ops_lead', email: 'ops@shopmx.com', role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN' },
    });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['dashboard', 'orders', 'docker'] },
    });

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="orders" element={<div data-testid="orders-outlet">Orders Page</div>} />
            <Route path="docker" element={<div data-testid="docker-outlet">Docker Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    // Visible heading in top header
    const heading = await screen.findByRole('heading', { level: 1, name: 'Orders' });
    expect(heading).toHaveClass('admin-layout__pageTitle');

    // Logged-in admin identity & role indicator
    const identity = screen.getByTestId('admin-header-identity');
    expect(identity).toHaveTextContent('ops_lead');
    expect(identity).toHaveTextContent('Super Admin');

    // Language switcher switches to Spanish
    const langTrigger = screen.getByRole('button', { name: 'Language' });
    fireEvent.click(langTrigger);
    const esOption = await screen.findByRole('option', { name: 'Español' });
    fireEvent.click(esOption);
    expect(mockSetLanguage).toHaveBeenCalledWith('es');

    // Quick module jump navigates across admin routes
    const jumpTriggers = screen.getAllByRole('button', { name: 'Quick module search' });
    fireEvent.click(jumpTriggers[0]);
    const dockerOption = await screen.findByRole('option', { name: /Docker management/i });
    fireEvent.click(dockerOption);
    await waitFor(() => {
      expect(screen.getByTestId('docker-outlet')).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Docker management' })).toBeInTheDocument();
  });

  it('gates /admin/system and /admin/permissions to SUPER_ADMIN and /admin/docker to docker:read', async () => {
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 2, username: 'ops_admin', email: 'ops@shopmx.com', role: 'ADMIN', roleCode: 'ADMIN' },
    });
    // Regular ADMIN even with stale system/permissions/docker (missing docker:read) must be redirected away from /admin/system
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['dashboard', 'orders', 'system', 'permissions', 'docker'] },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/admin/system']}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="dashboard" element={<div data-testid="dashboard-outlet">Dashboard Page</div>} />
            <Route path="system" element={<div data-testid="system-outlet">System Page</div>} />
            <Route path="permissions" element={<div data-testid="permissions-outlet">Permissions Page</div>} />
            <Route path="docker" element={<div data-testid="docker-outlet">Docker Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('dashboard-outlet')).toBeInTheDocument();
    expect(screen.queryByTestId('system-outlet')).not.toBeInTheDocument();
    // Module search should not list System Monitor, Permissions, or Docker without docker:read
    const jumpTriggers = screen.getAllByRole('button', { name: 'Quick module search' });
    fireEvent.click(jumpTriggers[0]);
    expect(screen.queryByRole('option', { name: /System Monitor/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Permissions/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Docker management/i })).not.toBeInTheDocument();
    unmount();

    // With docker + docker:read, regular ADMIN can access /admin/docker
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['dashboard', 'docker', 'docker:read'] },
    });
    render(
      <MemoryRouter initialEntries={['/admin/docker']}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="dashboard" element={<div data-testid="dashboard-outlet">Dashboard Page</div>} />
            <Route path="docker" element={<div data-testid="docker-outlet">Docker Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('docker-outlet')).toBeInTheDocument();
  });

  it('displays live open-alerts badge linking to /admin/alerts when admin has alerts permission', async () => {
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 3, username: 'sre_admin', email: 'sre@shopmx.com', role: 'ADMIN', roleCode: 'ADMIN' },
    });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['dashboard', 'alerts'] },
    });
    (adminApi.getAlertSummary as jest.Mock).mockResolvedValue({
      data: {
        openCount: 4,
        acknowledgedCount: 1,
        resolvedCount: 10,
        openBySeverity: { CRITICAL: 1, ERROR: 1, WARNING: 2 },
        checkedAt: '2026-12-01T10:00:00Z',
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="dashboard" element={<div data-testid="dashboard-outlet">Dashboard Page</div>} />
            <Route path="alerts" element={<div data-testid="alerts-outlet">Alerts Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    const badge = await screen.findByTestId('admin-header-alerts-badge');
    expect(badge).toHaveAttribute('href', '/admin/alerts');
    expect(badge).toHaveTextContent('4 alerts');
    expect(badge).toHaveClass('admin-layout__alertsPill--critical');
    expect(adminApi.getAlertSummary).toHaveBeenCalledTimes(1);
  });

  it('gates /admin/registry on registry:status and exposes /admin/loyalty on loyalty permission', async () => {
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 4, username: 'ops_registry', email: 'reg@shopmx.com', role: 'ADMIN', roleCode: 'ADMIN' },
    });
    // Missing registry:status -> redirected away from /admin/registry; has loyalty -> loyalty nav visible
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['dashboard', 'registry', 'loyalty'] },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/admin/registry']}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="dashboard" element={<div data-testid="dashboard-outlet">Dashboard Page</div>} />
            <Route path="registry" element={<div data-testid="registry-outlet">Registry Page</div>} />
            <Route path="loyalty" element={<div data-testid="loyalty-outlet">Loyalty Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('dashboard-outlet')).toBeInTheDocument();
    expect(screen.queryByTestId('registry-outlet')).not.toBeInTheDocument();

    const jumpTriggers = screen.getAllByRole('button', { name: 'Quick module search' });
    fireEvent.click(jumpTriggers[0]);
    expect(screen.queryByRole('option', { name: /Service Registry/i })).not.toBeInTheDocument();
    const loyaltyOption = await screen.findByRole('option', { name: /Loyalty & VIP/i });
    fireEvent.click(loyaltyOption);
    expect(await screen.findByTestId('loyalty-outlet')).toBeInTheDocument();
    unmount();

    // With registry + registry:status, /admin/registry is allowed
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['dashboard', 'registry', 'registry:status'] },
    });
    render(
      <MemoryRouter initialEntries={['/admin/registry']}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="dashboard" element={<div data-testid="dashboard-outlet">Dashboard Page</div>} />
            <Route path="registry" element={<div data-testid="registry-outlet">Registry Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('registry-outlet')).toBeInTheDocument();
  });

  it('opens Global Command Palette on Ctrl+K, runs permission-gated entity search, and navigates on selection', async () => {
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 5, username: 'ops_search', email: 'search@shopmx.com', role: 'ADMIN', roleCode: 'ADMIN' },
    });
    // Has orders + products, does NOT have users -> getUsers must not be called
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['dashboard', 'orders', 'products'] },
    });
    (adminApi.getOrdersPage as jest.Mock).mockResolvedValue({
      data: {
        items: [{ id: 91, orderNo: 'ORD-9001', status: 'PAID', customerDisplayName: 'Ana', totalAmount: 350 }],
      },
    });
    (adminApi.getProducts as jest.Mock).mockResolvedValue({
      data: {
        items: [{ id: 12, name: 'Plush Bone 9001', brand: 'PawCo', status: 'ON_SALE', price: 120, stock: 8, categoryId: 1, description: '', imageUrl: '' }],
      },
    });

    const LocationProbe = () => {
      const loc = useLocation();
      return <span data-testid="admin-location">{loc.pathname}{loc.search}</span>;
    };

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="dashboard" element={<div data-testid="dashboard-outlet">Dashboard Page</div>} />
            <Route path="orders" element={<div data-testid="orders-outlet">Orders Page</div>} />
            <Route path="inventory" element={<div data-testid="inventory-outlet">Inventory Page</div>} />
          </Route>
        </Routes>
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('dashboard-outlet')).toBeInTheDocument();

    // Open with Ctrl+K
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const paletteInput = await screen.findByTestId('admin-command-palette-input');
    expect(paletteInput).toBeInTheDocument();

    // Type search query -> debounced permission-gated entity search
    fireEvent.change(paletteInput, { target: { value: '9001' } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 260));
    });

    expect(adminApi.getOrdersPage).toHaveBeenCalledWith(
      { search: '9001', page: 1, size: 5 },
      expect.objectContaining({ signal: expect.any(Object) }),
    );
    expect(adminApi.getProducts).toHaveBeenCalledWith(
      { keyword: '9001', page: 0, size: 5 },
      expect.objectContaining({ signal: expect.any(Object) }),
    );
    expect(adminApi.getUsersPage).not.toHaveBeenCalled();
    expect(adminApi.getUsers).not.toHaveBeenCalled();

    const orderOption = await screen.findByRole('option', { name: /#ORD-9001/i });
    expect(orderOption).toHaveAttribute('tabindex', '-1');
    const optionGroup = orderOption.closest('[role="group"]');
    expect(optionGroup).not.toBeNull();
    const labelledBy = optionGroup?.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(String(labelledBy))).not.toBeNull();
    fireEvent.click(orderOption);

    await waitFor(() => {
      expect(screen.getByTestId('admin-location')).toHaveTextContent('/admin/orders?keyword=ORD-9001');
    });
    expect(screen.queryByTestId('admin-command-palette')).not.toBeInTheDocument();
  });

  it('uses paginated getUsersPage and wires ARIA combobox + scrollIntoView on the Command Palette', async () => {
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 6, username: 'ops_users', email: 'ops@shopmx.com', role: 'ADMIN', roleCode: 'ADMIN' },
    });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['dashboard', 'users'] },
    });
    (adminApi.getUsersPage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          { id: 101, username: 'sofia_mx', email: 'sofia@shopmx.com', role: 'USER' },
          { id: 102, username: 'sofia_vip', email: 'vip@shopmx.com', role: 'USER' },
        ],
      },
    });

    const scrollSpy = jest.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollSpy;

    try {
      render(
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <Routes>
            <Route path="/admin/*" element={<AdminLayout />}>
              <Route path="dashboard" element={<div data-testid="dashboard-outlet">Dashboard Page</div>} />
              <Route path="users" element={<div data-testid="users-outlet">Users Page</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      expect(await screen.findByTestId('dashboard-outlet')).toBeInTheDocument();

      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
      const paletteInput = await screen.findByTestId('admin-command-palette-input');
      expect(paletteInput).toHaveAttribute('role', 'combobox');
      expect(paletteInput).toHaveAttribute('aria-expanded', 'true');
      const controlsId = paletteInput.getAttribute('aria-controls');
      expect(controlsId).toBeTruthy();
      expect(document.getElementById(controlsId!)).toHaveAttribute('role', 'listbox');

      fireEvent.change(paletteInput, { target: { value: 'sofia' } });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 260));
      });

      expect(adminApi.getUsersPage).toHaveBeenCalledWith(
        { keyword: 'sofia', page: 1, size: 5 },
        expect.objectContaining({ signal: expect.any(Object) }),
      );
      expect(adminApi.getUsers).not.toHaveBeenCalled();

      const firstOption = await screen.findByRole('option', { name: /sofia_mx/i });
      const secondOption = await screen.findByRole('option', { name: /sofia_vip/i });
      expect(firstOption.id).toBeTruthy();
      expect(secondOption.id).toBeTruthy();
      expect(paletteInput).toHaveAttribute('aria-activedescendant', firstOption.id);

      scrollSpy.mockClear();
      fireEvent.keyDown(paletteInput, { key: 'ArrowDown' });
      expect(paletteInput).toHaveAttribute('aria-activedescendant', secondOption.id);
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' });
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it('passes verified role and permissions to child routes through Outlet context', async () => {
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 7, username: 'ops_ctx', email: 'ctx@shopmx.com', role: 'ADMIN', roleCode: 'ADMIN' },
    });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['dashboard', 'alerts', 'alerts:resolve'] },
    });

    const OutletPermissionProbe = () => {
      const { role, permissions, loaded, error, hasPermission } = useAdminPermissions();
      return (
        <div data-testid="outlet-perm-probe">
          {role}|{permissions.join(',')}|{String(loaded)}|{String(error)}|{String(hasPermission('alerts:resolve'))}
        </div>
      );
    };

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />}>
            <Route path="dashboard" element={<OutletPermissionProbe />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('outlet-perm-probe')).toHaveTextContent(
      'ADMIN|dashboard,alerts,alerts:resolve|true|null|true',
    );
    // Only AdminLayout called getMyPermissions; child hook reused Outlet context.
    expect(adminApi.getMyPermissions).toHaveBeenCalledTimes(1);
  });
});
