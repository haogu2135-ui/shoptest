import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { adminApi } from '../api/admin';
import DockerManagement from './DockerManagement';

let mockLanguage: 'en' | 'es' | 'zh' = 'en';

jest.mock('../api/admin', () => ({
  adminApi: {
    getDockerContainers: jest.fn(),
    getMyPermissions: jest.fn(),
    dockerContainerAction: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../components/ShopMessage', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
  },
}));

jest.mock('../i18n', () => {
  const map: Record<string, string> = {
    'pages.dockerAdmin.eyebrow': 'Container operations',
    'pages.dockerAdmin.title': 'Docker management',
    'pages.dockerAdmin.description': 'Inspect and control containers',
    'pages.dockerAdmin.containerList': 'Containers',
    'pages.dockerAdmin.total': 'Total containers',
    'pages.dockerAdmin.running': 'Running',
    'pages.dockerAdmin.unhealthy': 'Unhealthy',
    'pages.dockerAdmin.name': 'Name',
    'pages.dockerAdmin.image': 'Image',
    'pages.dockerAdmin.state': 'State',
    'pages.dockerAdmin.health': 'Health',
    'pages.dockerAdmin.ports': 'Ports',
    'pages.dockerAdmin.start': 'Start',
    'pages.dockerAdmin.stop': 'Stop',
    'pages.dockerAdmin.restart': 'Restart',
    'pages.dockerAdmin.permissionsLoadFailed': 'Failed to verify Docker permissions. Container actions are temporarily disabled.',
    'pages.dockerAdmin.actionDone': 'Docker action completed',
    'pages.dockerAdmin.actionFailed': 'Docker action failed',
    'pages.dockerAdmin.loadFailed': 'Load failed',
    'pages.dockerAdmin.empty': 'No containers',
    'common.actions': 'Actions',
    'common.refresh': 'Refresh',
    'common.retry': 'Retry',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.close': 'Close',
    'common.loading': 'Loading',
  };
  const t = (key: string, params?: Record<string, string | number>) => {
    if (key === 'pages.dockerAdmin.startContainerAria') return `Start container ${params?.name ?? ''}`;
    if (key === 'pages.dockerAdmin.stopContainerAria') return `Stop container ${params?.name ?? ''}`;
    if (key === 'pages.dockerAdmin.restartContainerAria') return `Restart container ${params?.name ?? ''}`;
    if (map[key]) return map[key];
    if (params?.defaultValue !== undefined) return String(params.defaultValue);
    return key;
  };
  return {
    useLanguage: () => ({
      language: mockLanguage,
      t,
    }),
  };
});

describe('DockerManagement confirmation & locale behavior', () => {
  jest.setTimeout(20000);
  beforeEach(() => {
    jest.clearAllMocks();
    mockLanguage = 'en';
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'SUPER_ADMIN', permissions: ['docker', 'docker:action'] },
    });
    (adminApi.getDockerContainers as jest.Mock).mockResolvedValue({
      data: {
        available: true,
        checkedAt: '2026-06-15T14:30:00.000Z',
        containers: [
          {
            id: 'cid-1',
            name: 'shop-api',
            image: 'shop:latest',
            state: 'running',
            status: 'Up 2 hours',
            health: 'healthy',
            ports: '8081/tcp',
          },
          {
            id: 'cid-2',
            name: 'shop-worker',
            image: 'worker:latest',
            state: 'exited',
            status: 'Exited (0)',
            health: 'none',
            ports: '',
          },
        ],
      },
    });
    (adminApi.dockerContainerAction as jest.Mock).mockResolvedValue({
      data: { success: true, message: 'ok' },
    });
  });

  it('requires explicit confirmation before stopping or restarting a container', async () => {
    render(<DockerManagement />);

    expect(await screen.findByText('shop-api')).toBeInTheDocument();

    const apiRow = screen.getByText('shop-api').closest('tr') as HTMLElement;
    const stopBtn = within(apiRow).getByRole('button', { name: /Stop/i });
    fireEvent.click(stopBtn);

    // Must not execute destructive action immediately
    expect(adminApi.dockerContainerAction).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Stop container shop-api?')).toBeInTheDocument();

    // Cancel aborts without calling API
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(adminApi.dockerContainerAction).not.toHaveBeenCalled();

    // Re-open Stop dialog and confirm
    fireEvent.click(stopBtn);
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Stop' }));
    await waitFor(() => {
      expect(adminApi.dockerContainerAction).toHaveBeenCalledWith('shop-api', 'stop');
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Restart also requires confirmation
    const restartBtn = within(apiRow).getByRole('button', { name: /Restart/i });
    fireEvent.click(restartBtn);
    expect(adminApi.dockerContainerAction).toHaveBeenCalledTimes(1);
    const restartDialog = await screen.findByRole('dialog');
    expect(within(restartDialog).getByText('Restart container shop-api?')).toBeInTheDocument();
    fireEvent.click(within(restartDialog).getByRole('button', { name: 'Restart' }));
    await waitFor(() => {
      expect(adminApi.dockerContainerAction).toHaveBeenCalledWith('shop-api', 'restart');
    });
  });

  it('formats checkedAt timestamps using es-MX when Spanish is active', async () => {
    mockLanguage = 'es';
    const localeSpy = jest.spyOn(Date.prototype, 'toLocaleString');

    render(<DockerManagement />);

    expect(await screen.findByText('shop-api')).toBeInTheDocument();
    expect(localeSpy).toHaveBeenCalledWith('es-MX');
    localeSpy.mockRestore();
  });

  it('surfaces retryable permission error notice and adds row-specific aria-labels on container buttons', async () => {
    (adminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('Permissions service unavailable'))
      .mockResolvedValueOnce({
        data: { role: 'SUPER_ADMIN', permissions: ['docker', 'docker:action'] },
      });

    render(<DockerManagement />);

    expect(await screen.findByText('shop-api')).toBeInTheDocument();
    expect(
      await screen.findByText('Failed to verify Docker permissions. Container actions are temporarily disabled.'),
    ).toBeInTheDocument();

    const startWorkerBtn = screen.getByRole('button', { name: 'Start container shop-worker' });
    const stopApiBtn = screen.getByRole('button', { name: 'Stop container shop-api' });
    const restartApiBtn = screen.getByRole('button', { name: 'Restart container shop-api' });
    expect(startWorkerBtn).toBeDisabled();
    expect(stopApiBtn).toBeDisabled();
    expect(restartApiBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(adminApi.getMyPermissions).toHaveBeenCalledTimes(2);
      expect(stopApiBtn).not.toBeDisabled();
      expect(startWorkerBtn).not.toBeDisabled();
    });
  });

  it('announces initial loading as an accessible busy status region and disables all row actions while an action is in flight', async () => {
    let resolveContainers: ((value: unknown) => void) | undefined;
    (adminApi.getDockerContainers as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveContainers = resolve;
      }),
    );

    const { container } = render(<DockerManagement />);

    const statusRegion = container.querySelector('.docker-management[role="status"]');
    expect(statusRegion).toBeInTheDocument();
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveAttribute('aria-busy', 'true');

    resolveContainers?.({
      data: {
        available: true,
        checkedAt: '2026-06-15T14:30:00.000Z',
        containers: [
          {
            id: 'cid-1',
            name: 'shop-api',
            image: 'shop:latest',
            state: 'running',
            status: 'Up 2 hours',
            health: 'healthy',
            ports: '8081/tcp',
          },
          {
            id: 'cid-2',
            name: 'shop-worker',
            image: 'worker:latest',
            state: 'exited',
            status: 'Exited (0)',
            health: 'none',
            ports: '',
          },
        ],
      },
    });

    expect(await screen.findByText('shop-api')).toBeInTheDocument();

    let resolveAction: ((value: unknown) => void) | undefined;
    (adminApi.dockerContainerAction as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveAction = resolve;
      }),
    );

    const startWorkerBtn = screen.getByRole('button', { name: 'Start container shop-worker' });
    const stopApiBtn = screen.getByRole('button', { name: 'Stop container shop-api' });
    const restartApiBtn = screen.getByRole('button', { name: 'Restart container shop-api' });

    fireEvent.click(startWorkerBtn);

    await waitFor(() => {
      expect(adminApi.dockerContainerAction).toHaveBeenCalledWith('shop-worker', 'start');
      expect(stopApiBtn).toBeDisabled();
      expect(restartApiBtn).toBeDisabled();
    });

    // Clicking disabled destructive button while another action is running must not open confirm dialog
    fireEvent.click(stopApiBtn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    resolveAction?.({ data: { success: true, message: 'ok' } });
    await waitFor(() => {
      expect(stopApiBtn).not.toBeDisabled();
    });
  });
});
