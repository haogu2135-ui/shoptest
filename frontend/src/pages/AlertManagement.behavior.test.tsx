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
    getEmailDeliveryDetail: jest.fn(),
    replayEmailDelivery: jest.fn(),
    batchReplayEmailDeliveries: jest.fn(),
    purgeEmailDeliveries: jest.fn(),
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
    'pages.alertAdmin.emailStatusRetrying': 'Retrying',
    'pages.alertAdmin.emailStatusFailed': 'Failed',
    'pages.alertAdmin.emailStatusSent': 'Sent',
    'pages.alertAdmin.emailTemplateFilterAll': 'All templates',
    'pages.alertAdmin.emailBatchReplay': 'Replay selected',
    'pages.alertAdmin.emailBatchReplayConfirm': 'Replay {count} selected failed/pending emails now?',
    'pages.alertAdmin.emailBatchReplaySuccess': 'Replayed {count} email deliveries',
    'pages.alertAdmin.emailBatchReplayPartial': 'Replayed {replayed}, skipped {skipped}, failed {failed}',
    'pages.alertAdmin.emailBatchReplayEmpty': 'Select at least one failed or pending-retry email delivery',
    'pages.alertAdmin.emailPurge': 'Purge old logs',
    'pages.alertAdmin.emailPurgeConfirm': 'Purge completed or failed email delivery logs older than {days} days?',
    'pages.alertAdmin.emailPurgeSuccess': 'Purged {count} email delivery logs',
    'pages.alertAdmin.emailDetailTitle': 'Email delivery details',
    'pages.alertAdmin.emailDetailPreview': 'View payload',
    'pages.alertAdmin.emailNoReplayPermission': 'Requires alerts resolve permission to replay email deliveries',
    'pages.alertAdmin.days': 'days',
    'common.confirm': 'Confirm',
    'common.cancel': 'Cancel',
    'common.close': 'Close',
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
    let text = map[key];
    if (text) {
      Object.entries(params || {}).forEach(([name, value]) => {
        text = text.replace(`{${name}}`, String(value));
      });
      return text;
    }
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
    (adminApi.getEmailDeliveryDetail as jest.Mock).mockResolvedValue({
      data: {
        id: 77,
        templateType: 'ORDER_PAID',
        recipientEmail: 'buyer@example.com',
        subject: 'Order #1001 Confirmed',
        status: 'FAILED',
        attemptCount: 3,
        maxAttempts: 5,
        lastError: 'SMTP timeout',
        bodyText: 'Plain text order confirmation payload',
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:05:00Z',
      },
    });
    (adminApi.batchReplayEmailDeliveries as jest.Mock).mockResolvedValue({
      data: { requested: 1, replayed: 1, skipped: 0, failed: 0, results: [] },
    });
    (adminApi.purgeEmailDeliveries as jest.Mock).mockResolvedValue({
      data: { deleted: 4, olderThanDays: 30, status: 'SENT' },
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
      await screen.findByRole('heading', { name: 'Failed to verify alert permissions. Please retry.' }, { timeout: 6000 }),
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

  it('locks single and batch replay for read-only alerts viewers while allowing detail preview', async () => {
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', permissions: ['alerts'] },
    });

    render(
      <MemoryRouter>
        <AlertManagement />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('tab', { name: /Email Deliveries/i }));
    expect(await screen.findByTestId('email-no-replay-permission')).toHaveTextContent(
      'Requires alerts resolve permission to replay email deliveries',
    );
    expect(await screen.findByText('buyer@example.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replay: buyer@example.com' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Replay selected/i })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Purge old logs/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View payload: buyer@example.com' }));
    await waitFor(() => {
      expect(adminApi.getEmailDeliveryDetail).toHaveBeenCalledWith(77, { signal: expect.any(AbortSignal) });
    });
    expect(await screen.findByTestId('email-delivery-detail-body')).toHaveTextContent(
      'Plain text order confirmation payload',
    );
  });

  it('supports batch replay (empty warning + success), RETRYING display, and purge with confirmation', async () => {
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', permissions: ['alerts', 'alerts:resolve', 'alerts:purge'] },
    });
    (adminApi.getEmailDeliveries as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 77,
            templateType: 'ORDER_STATUS',
            recipientEmail: 'buyer@example.com',
            subject: 'Order #1001 Confirmed',
            status: 'FAILED',
            attemptCount: 3,
            maxAttempts: 5,
            lastError: 'SMTP timeout',
            createdAt: '2026-12-01T10:00:00Z',
            updatedAt: '2026-12-01T10:05:00Z',
          },
          {
            id: 78,
            templateType: 'BACK_IN_STOCK',
            recipientEmail: 'waitlist@example.com',
            subject: 'Back in stock',
            status: 'RETRYING',
            attemptCount: 1,
            maxAttempts: 5,
            createdAt: '2026-12-01T10:00:00Z',
            updatedAt: '2026-12-01T10:05:00Z',
          },
        ],
        page: 0,
        size: 15,
        total: 2,
        totalPages: 1,
        summary: { total: 2, pendingRetry: 0, retrying: 1, failed: 1, sent: 0 },
      },
    });

    render(
      <MemoryRouter>
        <AlertManagement />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('tab', { name: /Email Deliveries/i }));
    expect(await screen.findByText('waitlist@example.com')).toBeInTheDocument();
    expect(screen.getAllByText('Retrying').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: 'Replay: waitlist@example.com' })).toBeDisabled();

    // Batch replay button is disabled when no eligible deliveries are selected
    const batchReplayBtn = screen.getByRole('button', { name: /Replay selected/i });
    expect(batchReplayBtn).toBeDisabled();
    expect(adminApi.batchReplayEmailDeliveries).not.toHaveBeenCalled();

    // Select failed row and batch replay via ShopPopconfirm confirmation
    fireEvent.click(screen.getByRole('checkbox', { name: 'Replay: buyer@example.com' }));
    expect(screen.getByRole('button', { name: /Replay selected/i })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Replay selected/i }));
    expect(await screen.findByText('Replay 1 selected failed/pending emails now?')).toBeInTheDocument();
    expect(adminApi.batchReplayEmailDeliveries).not.toHaveBeenCalled();
    const replayConfirmBtn = screen.getByText('Confirm');
    fireEvent.click(replayConfirmBtn.closest('button') || replayConfirmBtn);
    await waitFor(() => {
      expect(adminApi.batchReplayEmailDeliveries).toHaveBeenCalledWith([77]);
    });
    expect(message.success).toHaveBeenCalledWith('Replayed 1 email deliveries');

    // Purge old logs via ShopPopconfirm
    const purgeBtn = screen.getByRole('button', { name: 'Purge old logs: 30 days' });
    await waitFor(() => {
      expect(purgeBtn).not.toBeDisabled();
    });
    fireEvent.click(purgeBtn);
    const confirmLabel = await screen.findByText('Confirm');
    fireEvent.click(confirmLabel.closest('button') || confirmLabel);
    await waitFor(() => {
      expect(adminApi.purgeEmailDeliveries).toHaveBeenCalledWith({ olderThanDays: 30, status: 'SENT' });
    });
    expect(message.success).toHaveBeenCalledWith('Purged 4 email delivery logs');
  });

  it('debounces Alerts category input instead of firing getAlerts on every keystroke', async () => {
    render(
      <MemoryRouter>
        <AlertManagement />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(adminApi.getAlerts).toHaveBeenCalledTimes(1);
    });

    const categoryInput = await screen.findByPlaceholderText('Category');
    expect(adminApi.getAlerts).toHaveBeenCalledTimes(1);
    fireEvent.change(categoryInput, { target: { value: 'D' } });
    fireEvent.change(categoryInput, { target: { value: 'DA' } });
    fireEvent.change(categoryInput, { target: { value: 'DAT' } });
    fireEvent.change(categoryInput, { target: { value: 'DATA' } });

    expect(adminApi.getAlerts).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(adminApi.getAlerts).toHaveBeenCalledTimes(2);
    }, { timeout: 2000 });
    expect(adminApi.getAlerts).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: 'DATA' }),
      { signal: expect.any(AbortSignal) },
    );
  });

  it('supports roving tabindex keyboard navigation on alert tabs and labels Email Deliveries select-all checkbox', async () => {
    render(
      <MemoryRouter>
        <AlertManagement />
      </MemoryRouter>,
    );

    const alertsTab = await screen.findByRole('tab', { name: /System Alerts/i });
    const emailTab = screen.getByRole('tab', { name: /Email Deliveries/i });
    expect(alertsTab).toHaveAttribute('tabindex', '0');
    expect(emailTab).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(alertsTab, { key: 'ArrowRight' });

    await waitFor(() => {
      expect(emailTab).toHaveAttribute('aria-selected', 'true');
      expect(emailTab).toHaveAttribute('tabindex', '0');
      expect(alertsTab).toHaveAttribute('tabindex', '-1');
    });

    expect(await screen.findByText('buyer@example.com')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Email Deliveries: Replay selected' })).toBeInTheDocument();

    fireEvent.keyDown(emailTab, { key: 'Home' });
    await waitFor(() => {
      expect(alertsTab).toHaveAttribute('aria-selected', 'true');
      expect(alertsTab).toHaveAttribute('tabindex', '0');
    });
  });
});
