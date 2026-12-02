import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StockAlerts from './StockAlerts';
import { getCachedActiveStockAlerts, readStockAlerts } from '../utils/stockAlerts';

const mockSyncGuestStockAlertsToAccount = jest.fn();
const mockGetProductsByIds = jest.fn();

jest.mock('../api', () => ({
  cartApi: { addItem: jest.fn() },
  createApiAbortController: () => new AbortController(),
  productApi: {
    getByIds: (...args: unknown[]) => mockGetProductsByIds(...args),
  },
}));

jest.mock('../utils/stockAlerts', () => ({
  STOCK_ALERTS_UPDATED_EVENT: 'shop:stock-alerts-updated',
  clearStockAlerts: jest.fn(),
  getCachedActiveStockAlerts: jest.fn(() => null),
  readStockAlerts: jest.fn(() => []),
  setActiveStockAlertCache: jest.fn(),
  syncGuestStockAlertsToAccount: (...args: unknown[]) => mockSyncGuestStockAlertsToAccount(...args),
  unsubscribeStockAlert: jest.fn(),
}));

const mockTranslate = (key: string) => key;
const mockFormatMoney = (value?: number | null) => `$${Number(value || 0).toFixed(2)}`;

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: mockTranslate,
  }),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: mockFormatMoney,
  }),
}));

jest.mock('../hooks/usePageTitle', () => ({
  usePageTitle: jest.fn(),
}));

jest.mock('../hooks/useDocumentMeta', () => ({
  useDocumentMeta: jest.fn(),
}));

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('StockAlerts authenticated loading & error race guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (readStockAlerts as jest.Mock).mockReturnValue([]);
    (getCachedActiveStockAlerts as jest.Mock).mockReturnValue(null);
    localStorage.clear();
    localStorage.setItem('token', 'auth-member-token');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('does not flash Empty State while authenticated alerts are still syncing and does not wipe loadError on sync failure', async () => {
    const pendingSync = deferred<unknown[]>();
    mockSyncGuestStockAlertsToAccount.mockReturnValueOnce(pendingSync.promise);

    render(
      <MemoryRouter>
        <StockAlerts />
      </MemoryRouter>,
    );

    // While account alerts sync is in flight, Empty State MUST NOT flash
    expect(document.querySelector('[data-stock-alerts-empty-actions="true"]')).toBeNull();
    expect(document.querySelector('.stock-alerts__skeletonWrap')).not.toBeNull();
    expect(mockGetProductsByIds).not.toHaveBeenCalled();

    // Reject account alerts sync: loadError must remain intact and render recovery panel
    await act(async () => {
      pendingSync.reject(new Error('Network failure'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(document.querySelector('[data-stock-alerts-load-recovery="true"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-stock-alerts-empty-actions="true"]')).toBeNull();
    expect(screen.getByText('pages.stockAlerts.loadFailed')).toBeInTheDocument();
  });

  it('keeps mountedRef active and hydrates synced account alerts under React.StrictMode', async () => {
    mockSyncGuestStockAlertsToAccount.mockResolvedValue([
      {
        productId: 404,
        productName: 'Strict Mode Cat Tree',
        imageUrl: '/uploads/tree.jpg',
        createdAt: '2026-12-01T00:00:00Z',
        status: 'ACTIVE',
      },
    ]);
    mockGetProductsByIds.mockResolvedValue({
      data: [
        {
          id: 404,
          name: 'Strict Mode Cat Tree',
          price: 199,
          effectivePrice: 199,
          stock: 6,
          imageUrl: '/uploads/tree.jpg',
        },
      ],
    });

    render(
      <React.StrictMode>
        <MemoryRouter>
          <StockAlerts />
        </MemoryRouter>
      </React.StrictMode>,
    );

    await screen.findByText('Strict Mode Cat Tree');
  });
});
