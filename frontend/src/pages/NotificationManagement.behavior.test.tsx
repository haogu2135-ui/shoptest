import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { adminApi } from '../api/admin';
import NotificationManagement from './NotificationManagement';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../api/admin', () => ({
  adminApi: {
    getMyPermissions: jest.fn(),
    getNotificationSummary: jest.fn(),
    getUsersPage: jest.fn(),
    broadcastNotification: jest.fn(),
    sendNotification: jest.fn(),
    cleanupReadNotifications: jest.fn(),
  },
}));

jest.mock('../components/ShopMessage', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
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

describe('NotificationManagement behavior', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', permissions: ['notifications:broadcast'] },
    });
    (adminApi.getNotificationSummary as jest.Mock).mockResolvedValue({
      data: {
        totalNotifications: 120,
        unreadNotifications: 45,
        readNotifications: 75,
        byType: { PROMOTION: 60, SYSTEM: 30, DELIVERY: 30 },
      },
    });
    (adminApi.getUsersPage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          { id: 88, username: 'alice_pet', email: 'alice@example.com', role: 'CUSTOMER' },
        ],
        total: 1,
        page: 1,
        size: 20,
        totalPages: 1,
      },
    });
    (adminApi.sendNotification as jest.Mock).mockResolvedValue({
      data: { requested: 1, sent: 1, skippedUserIds: [] },
    });
    (adminApi.cleanupReadNotifications as jest.Mock).mockResolvedValue({
      data: { deleted: 18, olderThanDays: 30 },
    });
  });

  it('loads notification summary and supports system/delivery presets and reset', async () => {
    render(
      <MemoryRouter>
        <NotificationManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('120')).toBeInTheDocument();
    expect(screen.getByText('45')).toBeInTheDocument();
    expect(screen.getByText('75')).toBeInTheDocument();

    const sysPresetBtn = screen.getByRole('button', { name: 'pages.notificationAdmin.useSystemTemplate' });
    await waitFor(() => expect(sysPresetBtn).not.toBeDisabled());
    fireEvent.click(sysPresetBtn);

    const getTitleInput = () => screen.getByLabelText(/pages\.notificationAdmin\.notificationTitle/) as HTMLInputElement;
    expect(getTitleInput().value).toBe('pages.notificationAdmin.systemTemplateTitle');

    fireEvent.click(screen.getByRole('button', { name: 'common.reset' }));
    await waitFor(() => expect(getTitleInput().value).toBe(''));

    fireEvent.click(screen.getByRole('button', { name: 'pages.notificationAdmin.useDeliveryTemplate' }));
    await waitFor(() => expect(getTitleInput().value).toBe('pages.notificationAdmin.deliveryTemplateTitle'));
  }, 15000);

  it('supports targeted user send and stale-read cleanup confirmation', async () => {
    render(
      <MemoryRouter>
        <NotificationManagement />
      </MemoryRouter>,
    );

    const deliveryPresetBtn = screen.getByRole('button', { name: 'pages.notificationAdmin.useDeliveryTemplate' });
    await waitFor(() => expect(deliveryPresetBtn).not.toBeDisabled());
    fireEvent.click(deliveryPresetBtn);

    fireEvent.click(screen.getByRole('radio', { name: 'pages.notificationAdmin.modeTargeted' }));
    await waitFor(() => {
      expect(adminApi.getUsersPage).toHaveBeenCalledTimes(1);
    });

    const userSelect = screen.getByRole('button', { name: 'pages.notificationAdmin.targetUsers' });
    await waitFor(() => expect(userSelect).not.toBeDisabled());
    fireEvent.click(userSelect);
    const aliceOption = await screen.findByRole('option', { name: /alice_pet \(#88\)/ });
    fireEvent.click(aliceOption);

    const sendTargetedBtn = screen.getByRole('button', { name: /pages\.notificationAdmin\.sendTargeted:/ });
    fireEvent.click(sendTargetedBtn);
    await waitFor(() => {
      const targetedButtons = screen.getAllByRole('button', { name: /pages\.notificationAdmin\.sendTargeted:/ });
      expect(targetedButtons.length).toBeGreaterThan(1);
    });
    const targetedButtons = screen.getAllByRole('button', { name: /pages\.notificationAdmin\.sendTargeted:/ });
    fireEvent.click(targetedButtons[targetedButtons.length - 1]);

    await waitFor(() => {
      expect(adminApi.sendNotification).toHaveBeenCalledWith({
        userIds: [88],
        type: 'DELIVERY',
        title: 'pages.notificationAdmin.deliveryTemplateTitle',
        message: 'pages.notificationAdmin.deliveryTemplateText',
        contentFormat: 'TEXT',
      });
    });

    const cleanupBtn = screen.getByRole('button', { name: 'pages.notificationAdmin.cleanupAction' });
    fireEvent.click(cleanupBtn);
    const confirmCleanupButtons = await screen.findAllByRole('button', { name: 'common.confirm' });
    fireEvent.click(confirmCleanupButtons[confirmCleanupButtons.length - 1]);

    await waitFor(() => {
      expect(adminApi.cleanupReadNotifications).toHaveBeenCalledWith(30);
    });
  }, 15000);
});
