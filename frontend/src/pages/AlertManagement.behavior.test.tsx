import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { adminApi } from '../api/admin';
import message from '../components/ShopMessage';
import AlertManagement from './AlertManagement';

jest.mock('../api/admin', () => ({
  adminApi: {
    getMyPermissions: jest.fn(),
    getAlerts: jest.fn(),
    getAlertSummary: jest.fn(),
    getEmailDeliveries: jest.fn(),
    replayEmailDelivery: jest.fn(),
    runAlertSelfCheck: jest.fn(),
    acknowledgeAlert: jest.fn(),
    resolveAlert: jest.fn(),
    acknowledgeAlerts: jest.fn(),
    resolveAlerts: jest.fn(),
    purgeResolvedAlerts: jest.fn(),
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
    'pages.alertAdmin.eyebrow': 'System monitoring',
    'pages.alertAdmin.title': 'Alert management',
    'pages.alertAdmin.description': 'Alerts and notifications',
    'pages.alertAdmin.permissionsLoadFailed': 'Failed to verify alert permissions. Please retry.',
    'pages.alertAdmin.noReadPermission': 'Your role does not include the Alerts page permission.',
    'pages.alertAdmin.tabAlerts': 'System Alerts',
    'pages.alertAdmin.tabEmailDeliveries': 'Email Deliveries',
    'pages.alertAdmin.emailDeliveriesLoadFailed': 'Failed to load email delivery logs',
    'pages.alertAdmin.emailDeliveriesEmpty': 'No email delivery failures recorded.',
    'pages.alertAdmin.emailStatusAll': 'All statuses',
    'pages.alertAdmin.emailStatusPendingRetry': 'Pending Retry',
    'pages.alertAdmin.emailStatusFailed': 'Failed',
    'pages.alertAdmin.emailStatusSent': 'Sent',
    'pages.alertAdmin.emailTemplate': 'Template',
    'pages.alertAdmin.emailRecipient': 'Recipient',
    'pages.alertAdmin.emailSubject': 'Subject',
    'pages.alertAdmin.emailAttempts': 'Attempts',
    'pages.alertAdmin.emailLastError': 'Last Error',
    'pages.alertAdmin.emailReplay': 'Replay',
    'pages.alertAdmin.emailReplaySuccess': 'Email delivery replayed successfully',
    'pages.alertAdmin.emailReplayFailed': 'Email delivery replay failed',
    'pages.alertAdmin.loadFailed': 'Failed to load alerts',
    'pages.alertAdmin.empty': 'No alerts',
    'pages.alertAdmin.emptyFiltered': 'No matching alerts',
    'pages.alertAdmin.open': 'Open',
    'pages.alertAdmin.acknowledgedStat': 'Acknowledged',
    'pages.alertAdmin.resolvedStat': 'Resolved',
    'pages.alertAdmin.criticalErrors': 'Critical & Error',
    'pages.alertAdmin.info': 'Alert info',
    'pages.alertAdmin.selfCheck': 'Self check',
    'pages.alertAdmin.filter': 'Filter',
    'pages.alertAdmin.severity': 'Severity',
    'pages.alertAdmin.category': 'Category',
    'pages.alertAdmin.showAll': 'Show all',
    'pages.alertAdmin.showOpen': 'Show open',
    'pages.alertAdmin.showAcknowledged': 'Show acknowledged',
    'pages.alertAdmin.showResolved': 'Show resolved',
    'pages.adminDashboard.title': 'Dashboard',
    'adminLayout.noPermission': 'No admin permission',
    'common.refresh': 'Refresh',
    'common.retry': 'Retry',
    'common.status': 'Status',
    'common.actions': 'Actions',
    'common.loading': 'Loading',
  };
  const t = (key: string, params?: Record<string, string | number>) => {
    if (map[key]) return map[key];
    if (params?.defaultValue !== undefined) return String(params.defaultValue);
    return key;
  };
  return {
    translateForLanguage: (_language: string, key: string, params?: Record<string, string | number>) => t(key, params),
    useLanguage: () => ({
      language: 'en',
      t,
    }),
  };
});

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

describe('AlertManagement permissions error recovery & Email Deliveries tab', () => {
  jest.setTimeout(25000);

  beforeEach(() => {
    jest.clearAllMocks();
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'SUPER_ADMIN', permissions: ['alerts', 'alerts:self-check'] },
    });
    (adminApi.getAlerts as jest.Mock).mockResolvedValue({ data: [] });
    (adminApi.getAlertSummary as jest.Mock).mockResolvedValue({
      data: { openCount: 0, acknowledgedCount: 0, resolvedCount: 0, openBySeverity: {} },
    });
    (adminApi.getEmailDeliveries as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 77,
            templateType: 'ORDER_PAID',
            recipientEmail: 'buyer@example.com',
            subject: 'Order #1001 Confirmed',
            status: 'FAILED',
            attemptCount: 3,
            maxAttempts: 5,
            lastError: 'SMTP timeout',
            createdAt: '2026-12-01T10:00:00Z',
            updatedAt: '2026-12-01T10:05:00Z',
          },
        ],
        page: 0,
        size: 15,
        total: 1,
        totalPages: 1,
        summary: { total: 1, pendingRetry: 0, failed: 1, sent: 0 },
      },
    });
    (adminApi.replayEmailDelivery as jest.Mock).mockResolvedValue({
      data: {
        id: 77,
        templateType: 'ORDER_PAID',
        recipientEmail: 'buyer@example.com',
        subject: 'Order #1001 Confirmed',
        status: 'SENT',
        attemptCount: 4,
        maxAttempts: 5,
        replayed: true,
        delivery: { id: 77, status: 'SENT' },
      },
    });
  });

  it('shows retryable PageError instead of false no-permission lockout when getMyPermissions fails', async () => {
    (adminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce({
        data: { role: 'SUPER_ADMIN', permissions: ['alerts'] },
      });

    render(
      <MemoryRouter>
        <AlertManagement />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Failed to verify alert permissions. Please retry.' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('No admin permission')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(adminApi.getMyPermissions).toHaveBeenCalledTimes(2);
      expect(adminApi.getAlerts).toHaveBeenCalledTimes(1);
    });
  });

  it('switches to Email Deliveries tab, filters by status, and replays a failed email with refresh', async () => {
    render(
      <MemoryRouter>
        <AlertManagement />
      </MemoryRouter>,
    );

    const emailTab = await screen.findByRole('tab', { name: /Email Deliveries/i });
    fireEvent.click(emailTab);

    await waitFor(() => {
      expect(adminApi.getEmailDeliveries).toHaveBeenCalledWith(
        { status: undefined, page: 0, size: 15 },
        { signal: expect.any(AbortSignal) },
      );
    });

    expect(await screen.findByText('buyer@example.com')).toBeInTheDocument();
    expect(screen.getByText('ORDER_PAID')).toBeInTheDocument();
    expect(screen.getByText('Order #1001 Confirmed')).toBeInTheDocument();
    expect(screen.getByText('3 / 5')).toBeInTheDocument();
    expect(screen.getByText('SMTP timeout')).toBeInTheDocument();

    const replayBtn = screen.getByRole('button', { name: 'Replay: buyer@example.com' });
    fireEvent.click(replayBtn);

    await waitFor(() => {
      expect(adminApi.replayEmailDelivery).toHaveBeenCalledWith(77);
    });
    expect(message.success).toHaveBeenCalledWith('Email delivery replayed successfully');
    await waitFor(() => {
      expect(adminApi.getEmailDeliveries).toHaveBeenCalledTimes(2);
    });
  });
});
