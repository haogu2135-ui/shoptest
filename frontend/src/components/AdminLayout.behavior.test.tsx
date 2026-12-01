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

jest.mock('../i18n', () => ({
  SUPPORTED_LANGUAGES: ['es', 'zh', 'en'],
  LANGUAGE_LABELS: { es: 'Español', zh: '中文', en: 'English' },
  ensureAdminSpanishPack: jest.fn().mockResolvedValue({}),
  useLanguage: () => ({
    language: mockLanguage,
    setLanguage: mockSetLanguage,
    t: (key: string, params?: Record<string, string | number>) => {
      const map: Record<string, string> = {
        'adminLayout.title': 'Admin',
        'adminLayout.titleShort': 'Admin',
        'adminLayout.dashboard': 'Dashboard',
        'adminLayout.orders': 'Orders',
        'adminLayout.docker': 'Docker management',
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
      if (map[key]) return map[key];
      if (params?.defaultValue !== undefined) return String(params.defaultValue);
      return key;
    },
  }),
}));

describe('AdminLayout session preservation & header upgrades', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLanguage = 'en';
    window.localStorage.setItem('token', 'valid-token');
    (adminSupportApi.getUnreadCount as jest.Mock).mockResolvedValue({ data: { count: 0 } });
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
});
