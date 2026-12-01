import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { clearStoredAuthSession, userApi } from '../api';
import { adminApi, adminSupportApi } from '../api/admin';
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
});
