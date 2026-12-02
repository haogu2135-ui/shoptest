import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { adminApi } from '../api/admin';
import SeckillManagement from './SeckillManagement';

jest.mock('../api/admin', () => ({
  adminApi: {
    getMyPermissions: jest.fn(),
    getSeckillCampaigns: jest.fn(),
    getProducts: jest.fn(),
    createSeckillCampaign: jest.fn(),
    updateSeckillCampaign: jest.fn(),
    updateSeckillStatus: jest.fn(),
    deleteSeckillCampaign: jest.fn(),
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
  const map: Record<string, string> = {
    'common.status': 'Status',
    'common.search': 'Search',
    'common.edit': 'Edit',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.retry': 'Retry',
    'common.loading': 'Loading',
    'common.permissionsLoadWarning': 'Could not verify admin permissions. Some actions are temporarily locked.',
    'common.retryPermissions': 'Retry permissions',
    'adminLayout.noPermission': 'No admin permission',
    'pages.adminSeckill.title': 'Seckill campaigns',
    'pages.adminSeckill.eyebrow': 'Flash deals',
    'pages.adminSeckill.description': 'Manage flash sales',
    'pages.adminSeckill.add': 'Create campaign',
    'pages.adminSeckill.addTitle': 'Create seckill campaign',
    'pages.adminSeckill.editTitle': 'Edit seckill campaign',
    'pages.adminSeckill.closeModal': 'Close modal',
    'pages.adminSeckill.draft': 'Draft',
    'pages.adminSeckill.published': 'Published',
    'pages.adminSeckill.paused': 'Paused',
    'pages.adminSeckill.ongoing': 'Ongoing',
    'pages.adminSeckill.upcoming': 'Upcoming',
    'pages.adminSeckill.ended': 'Ended',
    'pages.adminSeckill.statusPermissionHint': 'Publishing or pausing campaigns requires the seckill status permission.',
    'pages.adminSeckill.chooseProduct': 'Choose product',
    'pages.adminSeckill.items': 'Campaign items',
    'pages.adminSeckill.itemsHint': 'Select products',
    'pages.adminSeckill.baseMxnInputHint': 'MXN base currency',
    'pages.adminSeckill.addItem': 'Add item',
    'pages.adminSeckill.titleField': 'Title',
    'pages.adminSeckill.subtitle': 'Subtitle',
    'pages.adminSeckill.bannerUrl': 'Banner URL',
    'pages.adminSeckill.startAt': 'Start time',
    'pages.adminSeckill.endAt': 'End time',
    'pages.adminSeckill.publish': 'Publish',
    'pages.adminSeckill.pause': 'Pause',
  };
  const t = (key: string) => map[key] || key;
  return {
    useLanguage: () => ({ language: 'en', t }),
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

describe('SeckillManagement RBAC status lock, product search reset, and permissions warning', () => {
  jest.setTimeout(20000);

  const defaultProducts = [
    { id: 1, name: 'Cat Tower Deluxe', price: 500, stock: 10, status: 'ACTIVE', categoryId: 1, description: '', imageUrl: '' },
    { id: 2, name: 'Dog Harness Pro', price: 300, stock: 12, status: 'ACTIVE', categoryId: 1, description: '', imageUrl: '' },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', permissions: ['seckill', 'seckill:write'] },
    });
    (adminApi.getSeckillCampaigns as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 50,
          title: 'Weekend Flash',
          subtitle: 'Hot deals',
          status: 'PUBLISHED',
          state: 'UPCOMING',
          startAt: '2026-12-20T10:00:00',
          endAt: '2026-12-21T10:00:00',
          items: [
            {
              id: 501,
              productId: 1,
              productName: 'Cat Tower Deluxe',
              originalPrice: 500,
              seckillPrice: 350,
              quota: 10,
              sold: 0,
              limitPerUser: 1,
              productStock: 10,
            },
          ],
        },
      ],
    });
    (adminApi.getProducts as jest.Mock).mockImplementation((params?: { keyword?: string }) => {
      if (params?.keyword) {
        return Promise.resolve({
          data: { items: [defaultProducts[1]], page: 0, size: 50, total: 1, totalPages: 1 },
        });
      }
      return Promise.resolve({
        data: { items: defaultProducts, page: 0, size: 50, total: 2, totalPages: 1 },
      });
    });
  });

  it('locks PUBLISHED and PAUSED status options when operator lacks seckill:status and shows hint', async () => {
    render(
      <MemoryRouter>
        <SeckillManagement />
      </MemoryRouter>,
    );

    const createBtn = await screen.findByRole('button', { name: 'Create campaign' });
    await waitFor(() => expect(createBtn).not.toBeDisabled());
    fireEvent.click(createBtn);

    expect(await screen.findByText('Publishing or pausing campaigns requires the seckill status permission.')).toBeInTheDocument();

    const statusTrigger = screen.getByRole('combobox', { name: 'Status' });
    fireEvent.click(statusTrigger);

    const publishedOption = await screen.findByRole('option', { name: 'Published' });
    const pausedOption = screen.getByRole('option', { name: 'Paused' });
    const draftOption = screen.getByRole('option', { name: 'Draft' });

    expect(publishedOption).toHaveAttribute('aria-disabled', 'true');
    expect(pausedOption).toHaveAttribute('aria-disabled', 'true');
    expect(draftOption).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('restores default product list when closing editor after a filtered product search', async () => {
    render(
      <MemoryRouter>
        <SeckillManagement />
      </MemoryRouter>,
    );

    const createBtn = await screen.findByRole('button', { name: 'Create campaign' });
    await waitFor(() => expect(createBtn).not.toBeDisabled());
    fireEvent.click(createBtn);

    const searchInput = await screen.findByLabelText('Choose product: Search');
    fireEvent.change(searchInput, { target: { value: 'Dog' } });

    await waitFor(() => {
      expect(adminApi.getProducts).toHaveBeenCalledWith(
        { keyword: 'Dog', page: 0, size: 50 },
        { signal: expect.any(AbortSignal) },
      );
    }, { timeout: 2000 });

    // Close modal -> should restore default products (including Cat Tower Deluxe)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Reopen modal and open product select -> Cat Tower Deluxe must be back in options!
    fireEvent.click(createBtn);
    const productSelect = await screen.findByRole('combobox', { name: /Choose product/i });
    fireEvent.click(productSelect);

    expect(await screen.findByRole('option', { name: /Cat Tower Deluxe/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Dog Harness Pro/i })).toBeInTheDocument();
  });

  it('shows non-blocking retryable permissions warning banner when getMyPermissions fails', async () => {
    (adminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('Permission endpoint unavailable'))
      .mockResolvedValueOnce({
        data: { role: 'ADMIN', permissions: ['seckill', 'seckill:write'] },
      });

    render(
      <MemoryRouter>
        <SeckillManagement />
      </MemoryRouter>,
    );

    const retryBtn = await screen.findByRole('button', { name: 'Retry permissions' });
    expect(screen.getByText('Could not verify admin permissions. Some actions are temporarily locked.')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(retryBtn);
    });

    await waitFor(() => {
      expect(adminApi.getMyPermissions).toHaveBeenCalledTimes(2);
    });
  });
});
