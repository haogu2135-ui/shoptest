import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { adminApi } from '../api/admin';
import {
  ADMIN_PERMISSIONS_UPDATED_EVENT,
  useAdminPermissions,
  type AdminPermissionsContextValue,
} from './useAdminPermissions';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../api/admin', () => ({
  adminApi: {
    getMyPermissions: jest.fn(),
  },
}));

const mockedGetMyPermissions = adminApi.getMyPermissions as jest.Mock;

const PermissionProbe: React.FC = () => {
  const { role, permissions, loaded, error, reloadPermissions, hasPermission, isSuperAdmin } = useAdminPermissions();
  return (
    <div>
      <span data-testid="role">{role}</span>
      <span data-testid="permissions">{permissions.join(',')}</span>
      <span data-testid="loaded">{String(loaded)}</span>
      <span data-testid="error">{error || ''}</span>
      <span data-testid="can-resolve">{String(hasPermission('alerts:resolve'))}</span>
      <span data-testid="is-super-admin">{String(isSuperAdmin)}</span>
      <button type="button" onClick={() => { void reloadPermissions(); }}>Reload</button>
    </div>
  );
};

describe('useAdminPermissions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
  });

  it('reads verified permissions directly from AdminLayout Outlet context without making an extra API call', async () => {
    const reloadPermissions = jest.fn().mockResolvedValue(undefined);
    const contextValue: AdminPermissionsContextValue = {
      role: 'ADMIN',
      permissions: ['alerts', 'alerts:resolve'],
      loaded: true,
      error: null,
      reloadPermissions,
    };

    const LayoutShell = () => <Outlet context={contextValue} />;

    render(
      <MemoryRouter initialEntries={['/admin/alerts']}>
        <Routes>
          <Route path="/admin/*" element={<LayoutShell />}>
            <Route path="alerts" element={<PermissionProbe />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('role')).toHaveTextContent('ADMIN');
    expect(screen.getByTestId('permissions')).toHaveTextContent('alerts,alerts:resolve');
    expect(screen.getByTestId('loaded')).toHaveTextContent('true');
    expect(screen.getByTestId('error')).toHaveTextContent('');
    expect(screen.getByTestId('can-resolve')).toHaveTextContent('true');
    expect(screen.getByTestId('is-super-admin')).toHaveTextContent('false');
    expect(mockedGetMyPermissions).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reloadPermissions).toHaveBeenCalledTimes(1);
  });

  it('falls back to standalone adminApi.getMyPermissions with error recovery and live permission updates', async () => {
    mockedGetMyPermissions
      .mockRejectedValueOnce({ response: { data: { error: 'Temporary gateway outage' } } })
      .mockResolvedValueOnce({
        data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['orders', 'orders:status'] },
      })
      .mockResolvedValueOnce({
        data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['orders', 'alerts:resolve'] },
      });

    render(
      <MemoryRouter>
        <PermissionProbe />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loaded')).toHaveTextContent('true');
      expect(screen.getByTestId('error')).toHaveTextContent('Temporary gateway outage');
    });
    expect(mockedGetMyPermissions).toHaveBeenCalledWith(
      expect.objectContaining({ signal: expect.any(Object) }),
    );

    // Retry via reloadPermissions
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => {
      expect(screen.getByTestId('error')).toHaveTextContent('');
      expect(screen.getByTestId('role')).toHaveTextContent('ADMIN');
      expect(screen.getByTestId('permissions')).toHaveTextContent('orders,orders:status');
    });
    expect(mockedGetMyPermissions).toHaveBeenLastCalledWith(
      expect.objectContaining({ bypassCache: true, signal: expect.any(Object) }),
    );

    // Live update via shop:admin-permissions-updated
    act(() => {
      window.dispatchEvent(new Event(ADMIN_PERMISSIONS_UPDATED_EVENT));
    });
    await waitFor(() => {
      expect(screen.getByTestId('role')).toHaveTextContent('SUPER_ADMIN');
      expect(screen.getByTestId('is-super-admin')).toHaveTextContent('true');
      expect(screen.getByTestId('can-resolve')).toHaveTextContent('true');
    });
  });
});
