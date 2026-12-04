import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { adminApi } from '../api/admin';
import InventoryManagement from './InventoryManagement';

const mockMessageSuccess = jest.fn();
const mockMessageWarning = jest.fn();
const mockMessageError = jest.fn();

jest.mock('../api/admin', () => ({
  adminApi: {
    getProducts: jest.fn(),
    getInventorySummary: jest.fn(),
    getMyPermissions: jest.fn(),
    getProductCategories: jest.fn(),
    updateProduct: jest.fn(),
    adjustProductStock: jest.fn(),
    batchAdjustStock: jest.fn(),
    getProductStockLedger: jest.fn(),
    getInventoryLedger: jest.fn(),
    exportInventoryLedgerCsv: jest.fn(),
    getInventoryVelocityForecast: jest.fn(),
    exportInventoryVelocityForecastCsv: jest.fn(),
    exportInventory: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value: number) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../hooks/useDebounce', () => ({
  useDebounce: <T,>(value: T) => value,
}));

jest.mock('../components/ShopMessage', () => ({
  __esModule: true,
  default: {
    success: (...args: unknown[]) => mockMessageSuccess(...args),
    warning: (...args: unknown[]) => mockMessageWarning(...args),
    error: (...args: unknown[]) => mockMessageError(...args),
  },
}));

jest.mock('../i18n', () => {
  const en = require('../locales/en.json');
  const resolveKey = (key: string) => key.split('.').reduce<unknown>(
    (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
    en,
  );
  const t = (key: string, params?: Record<string, string | number>) => {
    const template = resolveKey(key);
    if (typeof template !== 'string') return key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''));
  };
  return {
    useLanguage: () => ({
      language: 'en',
      t,
    }),
    translateForLanguage: (_language: string, key: string, params?: Record<string, string | number>) => t(key, params),
  };
});

const SAMPLE_PRODUCTS = [
  {
    id: 101,
    name: 'Salmon Kibble 5kg',
    categoryId: 1,
    categoryName: 'Dog Food',
    price: 49.99,
    stock: 3,
    updatedAt: '2026-11-20T10:00:00Z',
  },
  {
    id: 102,
    name: 'Cat Scratching Tower',
    categoryId: 2,
    categoryName: 'Cat Trees',
    price: 89.5,
    stock: 8,
    updatedAt: '2026-11-20T10:05:00Z',
  },
  {
    id: 103,
    name: 'Organic Pet Shampoo',
    categoryId: 3,
    categoryName: 'Grooming',
    price: 19.0,
    stock: 25,
    updatedAt: '2026-11-20T10:10:00Z',
  },
];

describe('InventoryManagement batch stock adjust & CSV export', () => {
  jest.setTimeout(35000);

  beforeEach(() => {
    jest.clearAllMocks();
    (adminApi.getProducts as jest.Mock).mockResolvedValue({
      data: { items: SAMPLE_PRODUCTS, total: SAMPLE_PRODUCTS.length },
    });
    (adminApi.getInventorySummary as jest.Mock).mockResolvedValue({
      data: { outOfStock: 0, critical: 1, low: 1, healthy: 1, totalUnits: 36, score: 67 },
    });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['products', 'products:write'] },
    });
    (adminApi.getProductCategories as jest.Mock).mockResolvedValue({
      data: [
        { id: 1, name: 'Dog Food' },
        { id: 2, name: 'Cat Trees' },
      ],
    });
  });

  it('keeps inventory rows visible when the catalog summary is temporarily unavailable', async () => {
    (adminApi.getInventorySummary as jest.Mock).mockRejectedValueOnce(new Error('summary unavailable'));

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();
    expect(await screen.findByText('Showing the last successful inventory snapshot. Stock adjustments are paused until refresh succeeds.')).toBeInTheDocument();
  });

  it('supports multi-row selection, clear selection, and batch stock adjust submission', async () => {
    (adminApi.batchAdjustStock as jest.Mock).mockResolvedValueOnce({
      data: {
        success: 2,
        failed: 0,
        requested: 2,
        max: 100,
        updatedIds: [101, 102],
        failedIds: [],
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    const row1Checkbox = screen.getByRole('checkbox', { name: 'Select Salmon Kibble 5kg' });
    const row2Checkbox = screen.getByRole('checkbox', { name: 'Select Cat Scratching Tower' });
    fireEvent.click(row1Checkbox);
    fireEvent.click(row2Checkbox);

    const selectionBar = await screen.findByRole('region', { name: '2 selected' });
    expect(selectionBar).toBeInTheDocument();

    // Clear selection removes the bar, then re-select to test modal flow
    fireEvent.click(within(selectionBar).getByRole('button', { name: 'Clear selection' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: '2 selected' })).not.toBeInTheDocument();
    });

    fireEvent.click(row1Checkbox);
    fireEvent.click(row2Checkbox);
    const activeSelectionBar = await screen.findByRole('region', { name: '2 selected' });
    fireEvent.click(within(activeSelectionBar).getByRole('button', { name: /Batch adjust stock/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Batch adjust inventory stock')).toBeInTheDocument();
    expect(within(dialog).getByText('2 selected products will be set to 0 units.')).toBeInTheDocument();

    // Switch mode to Decrease by and enter 5
    fireEvent.click(within(dialog).getByText('Decrease by'));
    const amountInput = within(dialog).getByLabelText(/Batch adjust inventory stock - Units/i);
    fireEvent.change(amountInput, { target: { value: '5' } });
    fireEvent.blur(amountInput);

    expect(await within(dialog).findByText('2 selected products will decrease by 5 units (minimum 0).')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply to 2 products' }));

    await waitFor(() => {
      expect(adminApi.batchAdjustStock).toHaveBeenCalledWith({
        productIds: [101, 102],
        mode: 'DECREASE',
        amount: 5,
      });
    });

    await waitFor(() => {
      expect(mockMessageSuccess).toHaveBeenCalledWith('Updated stock for 2 of 2 products.');
    });
    // Inventory refreshes after batch adjust
    expect(adminApi.getProducts).toHaveBeenCalledTimes(2);
  });

  it('shows partial-failure warning toast when some batch stock updates fail', async () => {
    (adminApi.batchAdjustStock as jest.Mock).mockResolvedValueOnce({
      data: {
        success: 1,
        failed: 1,
        requested: 2,
        max: 100,
        updatedIds: [101],
        failedIds: [102],
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Salmon Kibble 5kg' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cat Scratching Tower' }));

    const bar = await screen.findByRole('region', { name: '2 selected' });
    fireEvent.click(within(bar).getByRole('button', { name: /Batch adjust stock/i }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('Increase by'));
    const amountInput = within(dialog).getByLabelText(/Batch adjust inventory stock - Units/i);
    fireEvent.change(amountInput, { target: { value: '12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply to 2 products' }));

    await waitFor(() => {
      expect(adminApi.batchAdjustStock).toHaveBeenCalledWith({
        productIds: [101, 102],
        mode: 'INCREASE',
        amount: 12,
      });
    });
    await waitFor(() => {
      expect(mockMessageWarning).toHaveBeenCalledWith('Updated 1 products; 1 failed.');
    });
  });

  it('exports server-side inventory CSV respecting active keyword and stock level filters', async () => {
    (adminApi.exportInventory as jest.Mock).mockResolvedValueOnce({
      data: new Blob(['\uFEFFID,Name\r\n101,Salmon Kibble 5kg\r\n'], { type: 'text/csv;charset=utf-8;' }),
    });

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:inventory-csv');
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    // Enter search keyword and select "Critical" level
    const searchInput = screen.getByLabelText('Search: Inventory management');
    fireEvent.change(searchInput, { target: { value: 'Salmon' } });
    await waitFor(() => {
      expect(adminApi.getProducts).toHaveBeenCalledTimes(2);
    });
    const levelGroup = screen.getByRole('radiogroup', { name: 'Stock level: Inventory management' });
    fireEvent.click(within(levelGroup).getByText('Critical'));

    const exportBtn = screen.getByRole('button', { name: /Export CSV/i });
    await waitFor(() => {
      expect(exportBtn).not.toBeDisabled();
    });
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(adminApi.exportInventory).toHaveBeenCalledWith({
        keyword: 'Salmon',
        categoryId: undefined,
        level: 'critical',
      });
    });
    await waitFor(() => {
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:inventory-csv');
      expect(mockMessageSuccess).toHaveBeenCalledWith('Inventory CSV downloaded.');
    }, { timeout: 2500 });

    clickSpy.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('rejects empty batch stock amount and surfaces export API errors cleanly', async () => {
    (adminApi.exportInventory as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    // Validation in batch adjust modal
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Salmon Kibble 5kg' }));
    const bar = await screen.findByRole('region', { name: '1 selected' });
    fireEvent.click(within(bar).getByRole('button', { name: /Batch adjust stock/i }));

    const dialog = await screen.findByRole('dialog');
    const amountInput = within(dialog).getByLabelText(/Batch adjust inventory stock - Units/i);
    fireEvent.change(amountInput, { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply to 1 products' }));

    expect(await within(dialog).findByText('Enter a whole number between 0 and 1,000,000.')).toBeInTheDocument();
    expect(adminApi.batchAdjustStock).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: /Cancel/i }));

    // CSV export error handling
    const exportBtn = screen.getByRole('button', { name: /Export CSV/i });
    fireEvent.click(exportBtn);
    await waitFor(() => {
      expect(mockMessageError).toHaveBeenCalled();
    });
  });

  it('initializes stock level filter from URL query param and queries server-side with severity health cards', async () => {
    (adminApi.getProducts as jest.Mock).mockResolvedValueOnce({
      data: { items: [SAMPLE_PRODUCTS[1]], total: 1 },
    });

    render(
      <MemoryRouter initialEntries={['/admin/inventory?level=low']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Cat Scratching Tower')).toBeInTheDocument();
    expect(screen.queryByText('Salmon Kibble 5kg')).not.toBeInTheDocument();
    expect(screen.queryByText('Organic Pet Shampoo')).not.toBeInTheDocument();
    expect(adminApi.getProducts).toHaveBeenCalledWith(
      expect.objectContaining({ level: 'low', page: 0, size: 20, sort: 'lowstock' }),
      expect.any(Object),
    );

    const healthSection = screen.getByRole('region', { name: 'Inventory health' });
    expect(healthSection.querySelectorAll('.inventory-page__healthItem.is-critical').length).toBe(1);
    expect(healthSection.querySelectorAll('.inventory-page__healthItem.is-warn').length).toBe(1);
    expect(screen.queryByTestId('inventory-page-filter-notice')).not.toBeInTheDocument();
  });

  it('routes single-product stock adjustment through dedicated adjustProductStock instead of partial updateProduct', async () => {
    (adminApi.adjustProductStock as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 101,
        mode: 'INCREASE',
        amount: 7,
        stock: 10,
        status: 'ON_SALE',
        product: { id: 101, name: 'Salmon Kibble 5kg', stock: 10, status: 'ON_SALE' },
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Adjust stock: Salmon Kibble 5kg' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('Increase'));
    const amountInput = within(dialog).getByLabelText(/Adjust stock: Salmon Kibble 5kg - Quantity/i);
    fireEvent.change(amountInput, { target: { value: '7' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Save: Adjust stock: Salmon Kibble 5kg/i }));

    await waitFor(() => {
      expect(adminApi.adjustProductStock).toHaveBeenCalledWith(101, {
        mode: 'INCREASE',
        amount: 7,
      });
    });
    expect(adminApi.batchAdjustStock).not.toHaveBeenCalled();
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
    expect(mockMessageSuccess).toHaveBeenCalledWith('Stock for Salmon Kibble 5kg was adjusted to 10');
  });

  it('requires danger confirmation before batch-setting stock to 0 and supports Enter-to-search', async () => {
    (adminApi.batchAdjustStock as jest.Mock).mockResolvedValueOnce({
      data: { success: 1, failed: 0, requested: 1, max: 100, updatedIds: [101], failedIds: [] },
    });

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();
    const initialGetCalls = (adminApi.getProducts as jest.Mock).mock.calls.length;

    const searchInput = screen.getByLabelText('Search: Inventory management');
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    await waitFor(() => {
      expect((adminApi.getProducts as jest.Mock).mock.calls.length).toBeGreaterThan(initialGetCalls);
      expect(screen.getByRole('checkbox', { name: 'Select Salmon Kibble 5kg' })).not.toBeDisabled();
    }, { timeout: 4000 });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Salmon Kibble 5kg' }));
    const bar = await screen.findByRole('region', { name: '1 selected' }, { timeout: 4000 });
    fireEvent.click(within(bar).getByRole('button', { name: /Batch adjust stock/i }));

    const batchDialog = await screen.findByRole('dialog');
    // Default is mode=set, amount=0 -> clicking Apply must open zero-stock danger confirmation
    const applyBtn = within(batchDialog).getByRole('button', { name: 'Apply to 1 products' });
    await waitFor(() => {
      expect(applyBtn).not.toBeDisabled();
    });
    fireEvent.click(applyBtn);
    expect(adminApi.batchAdjustStock).not.toHaveBeenCalled();

    const confirmBtn = await screen.findByText('Yes, set stock to 0', {}, { timeout: 5000 });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(adminApi.batchAdjustStock).toHaveBeenCalledWith({
        productIds: [101],
        mode: 'SET',
        amount: 0,
      });
    });
  });

  it('initializes keyword from URL ?keyword= and syncs both keyword and level when searchParams update', async () => {
    const DrilldownDriver = () => {
      const navigate = useNavigate();
      return (
        <button
          type="button"
          data-testid="inventory-drilldown-jump"
          onClick={() => navigate('/admin/inventory?keyword=Salmon&level=critical')}
        >
          Jump to Salmon critical
        </button>
      );
    };

    render(
      <MemoryRouter initialEntries={['/admin/inventory?keyword=SKU-WAND-91']}>
        <DrilldownDriver />
        <InventoryManagement />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(adminApi.getProducts).toHaveBeenCalledWith(
        expect.objectContaining({ keyword: 'SKU-WAND-91', page: 0, size: 20, sort: 'lowstock' }),
        expect.any(Object),
      );
    });
    const searchInput = await screen.findByLabelText('Search: Inventory management');
    expect((searchInput as HTMLInputElement).value).toBe('SKU-WAND-91');

    fireEvent.click(screen.getByTestId('inventory-drilldown-jump'));

    await waitFor(() => {
      expect(adminApi.getProducts).toHaveBeenCalledWith(
        expect.objectContaining({ keyword: 'Salmon', level: 'critical', page: 0, size: 20, sort: 'lowstock' }),
        expect.any(Object),
      );
    });
    expect((screen.getByLabelText('Search: Inventory management') as HTMLInputElement).value).toBe('Salmon');
  });

  it('opens the per-SKU Stock Ledger modal, formats ORDER_RESERVE/ORDER_RESTOCK/BATCH_ADJUST/ADMIN_EDIT events, and paginates', async () => {
    (adminApi.getProductStockLedger as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          items: [
            {
              id: 1,
              productId: 101,
              eventType: 'ORDER_RESERVE',
              delta: -2,
              stockBefore: 5,
              stockAfter: 3,
              referenceType: 'ORDER',
              referenceId: 9001,
              actorName: 'checkout-bot',
              reason: 'Order reserved',
              createdAt: '2026-12-01T10:00:00Z',
            },
            {
              id: 2,
              productId: 101,
              eventType: 'ORDER_RESTOCK',
              delta: 2,
              stockBefore: 3,
              stockAfter: 5,
              referenceType: 'ORDER',
              referenceId: 9001,
              actorName: 'refund-bot',
              reason: 'Order cancelled',
              createdAt: '2026-12-01T10:30:00Z',
            },
            {
              id: 3,
              productId: 101,
              eventType: 'BATCH_ADJUST',
              delta: 10,
              stockBefore: 5,
              stockAfter: 15,
              actorName: 'admin',
              reason: 'Restock pallet',
              createdAt: '2026-12-01T11:00:00Z',
            },
          ],
          page: 0,
          size: 15,
          total: 20,
          totalPages: 2,
        },
      })
      .mockResolvedValueOnce({
        data: {
          items: [
            {
              id: 16,
              productId: 101,
              eventType: 'ADMIN_EDIT',
              delta: -1,
              stockBefore: 6,
              stockAfter: 5,
              actorName: 'ops_lead',
              reason: 'Manual recount',
              createdAt: '2026-11-30T09:00:00Z',
            },
          ],
          page: 1,
          size: 15,
          total: 20,
          totalPages: 2,
        },
      });

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stock ledger: Salmon Kibble 5kg' }));

    const ledgerModal = await screen.findByTestId('inventory-stock-ledger-modal');
    await waitFor(() => {
      expect(adminApi.getProductStockLedger).toHaveBeenCalledWith(
        101,
        { page: 0, size: 15 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    expect(await within(ledgerModal).findByText('Order reserve')).toBeInTheDocument();
    expect(within(ledgerModal).getByText('Order restock')).toBeInTheDocument();
    expect(within(ledgerModal).getByText('Batch adjust')).toBeInTheDocument();
    expect(within(ledgerModal).getByText('5 → 3')).toBeInTheDocument();
    expect(within(ledgerModal).getByText('Order reserved (ORDER #9001)')).toBeInTheDocument();

    const page2Item = ledgerModal.querySelector<HTMLElement>('.ant-pagination-item-2');
    expect(page2Item).not.toBeNull();
    fireEvent.click(page2Item as HTMLElement);

    await waitFor(() => {
      expect(adminApi.getProductStockLedger).toHaveBeenLastCalledWith(
        101,
        { page: 1, size: 15 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(await within(ledgerModal).findByText('Admin edit')).toBeInTheDocument();
    expect(within(ledgerModal).getByText('Manual recount')).toBeInTheDocument();
  });

  it('switches to Cross-SKU Stock Movement Ledger tab, filters by eventType & productId, and streams CSV export with truncation notice', async () => {
    (adminApi.getInventoryLedger as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          items: [
            {
              id: 501,
              productId: 101,
              productName: 'Salmon Kibble 5kg',
              sku: 'SKU-101',
              eventType: 'ORDER_RESTORE',
              delta: 4,
              stockBefore: 3,
              stockAfter: 7,
              referenceType: 'ORDER',
              referenceId: 7788,
              actorName: 'refund-worker',
              reason: 'Order cancelled',
              createdAt: '2026-12-02T14:00:00Z',
            },
          ],
          page: 0,
          size: 20,
          total: 1,
          totalPages: 1,
        },
      })
      .mockResolvedValueOnce({
        data: {
          items: [
            {
              id: 502,
              productId: 101,
              productName: 'Salmon Kibble 5kg',
              sku: 'SKU-101',
              eventType: 'RETURN_RESTOCK',
              delta: 2,
              stockBefore: 7,
              stockAfter: 9,
              referenceType: 'RETURN',
              referenceId: 8899,
              actorName: 'warehouse_ops',
              reason: 'Return received',
              createdAt: '2026-12-02T15:00:00Z',
            },
          ],
          page: 0,
          size: 20,
          total: 1,
          totalPages: 1,
        },
      });
    (adminApi.exportInventoryLedgerCsv as jest.Mock).mockResolvedValueOnce({
      blob: new Blob(['time,sku,delta\n'], { type: 'text/csv;charset=utf-8;' }),
      data: new Blob(['time,sku,delta\n'], { type: 'text/csv;charset=utf-8;' }),
      filename: 'inventory-ledger-export.csv',
      rowCount: 5000,
      truncated: true,
      headers: {},
    });

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:ledger-csv');
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Stock movement ledger' }));

    const ledgerPanel = await screen.findByTestId('inventory-global-ledger-panel');
    await waitFor(() => {
      expect(adminApi.getInventoryLedger).toHaveBeenCalledWith(
        { eventType: undefined, productId: undefined, page: 0, size: 20 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(await within(ledgerPanel).findByText('SKU-101')).toBeInTheDocument();
    expect(within(ledgerPanel).getByText('Order cancelled (ORDER #7788)')).toBeInTheDocument();
    expect(ledgerPanel.querySelector('.admin-shared-card-table')).not.toBeNull();
    expect(ledgerPanel.querySelector('td[data-label="Product / SKU"]')).not.toBeNull();

    // Filter by productId
    const productIdInput = within(ledgerPanel).getByPlaceholderText('Product ID');
    fireEvent.change(productIdInput, { target: { value: '101' } });
    await waitFor(() => {
      expect(adminApi.getInventoryLedger).toHaveBeenCalledWith(
        { eventType: undefined, productId: 101, page: 0, size: 20 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(await within(ledgerPanel).findByText('Return received (RETURN #8899)')).toBeInTheDocument();

    // Streaming CSV export with truncation warning
    fireEvent.click(within(ledgerPanel).getByRole('button', { name: /Export ledger CSV/i }));
    await waitFor(() => {
      expect(adminApi.exportInventoryLedgerCsv).toHaveBeenCalledWith({
        eventType: undefined,
        productId: 101,
      });
    });
    expect(mockMessageWarning).toHaveBeenCalledWith(
      'Exported 5000 rows (capped at export limit; narrow filters for complete history)',
    );
    await waitFor(() => {
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:ledger-csv');
    }, { timeout: 2500 });

    clickSpy.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('toggles stock level via interactive health cards, wires admin-shared-card-table on Stock Levels, and supports View in Ledger + date range', async () => {
    (adminApi.getInventoryLedger as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 601,
            productId: 101,
            productName: 'Salmon Kibble 5kg',
            sku: 'SKU-101',
            eventType: 'ADMIN_EDIT',
            delta: 5,
            stockBefore: 3,
            stockAfter: 8,
            actorName: 'ops_admin',
            reason: 'Cycle count',
            createdAt: '2026-12-01T12:00:00Z',
          },
        ],
        page: 0,
        size: 20,
        total: 1,
        totalPages: 1,
      },
    });
    (adminApi.exportInventoryLedgerCsv as jest.Mock).mockResolvedValueOnce({
      blob: new Blob(['time,sku,delta\n'], { type: 'text/csv;charset=utf-8;' }),
      data: new Blob(['time,sku,delta\n'], { type: 'text/csv;charset=utf-8;' }),
      filename: 'inventory-ledger-range.csv',
      rowCount: 1,
      truncated: false,
      headers: {},
    });

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:ledger-range');
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const { container } = render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    // Stock Levels table uses admin-shared-card-table
    expect(container.querySelector('.inventory-page__table.admin-shared-card-table')).not.toBeNull();

    // Interactive health card filter toggle
    const criticalCard = screen.getByRole('button', { name: /Critical \(1\)/i });
    expect(criticalCard).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(criticalCard);

    await waitFor(() => {
      expect(criticalCard).toHaveAttribute('aria-pressed', 'true');
      expect(adminApi.getProducts).toHaveBeenCalledWith(
        expect.objectContaining({ level: 'critical' }),
        expect.any(Object),
      );
    });

    // Reset via All stock levels button
    fireEvent.click(screen.getByRole('button', { name: 'All stock levels' }));
    await waitFor(() => {
      expect(criticalCard).toHaveAttribute('aria-pressed', 'false');
    });

    // View in Ledger shortcut pre-fills productId and opens Ledger tab
    fireEvent.click(screen.getByRole('button', { name: 'View in Ledger: Salmon Kibble 5kg' }));
    const ledgerPanel = await screen.findByTestId('inventory-global-ledger-panel');
    await waitFor(() => {
      expect(adminApi.getInventoryLedger).toHaveBeenCalledWith(
        { eventType: undefined, productId: 101, page: 0, size: 20 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    const productIdInput = within(ledgerPanel).getByPlaceholderText('Product ID') as HTMLInputElement;
    expect(productIdInput.value).toBe('101');

    // Enter-key immediately triggers live query
    fireEvent.change(productIdInput, { target: { value: '102' } });
    fireEvent.keyDown(productIdInput, { key: 'Enter' });
    await waitFor(() => {
      expect(adminApi.getInventoryLedger).toHaveBeenCalledWith(
        { eventType: undefined, productId: 102, page: 0, size: 20 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    // ShopRangePicker forwards ISO startAt/endAt to both ledger fetch and CSV export
    const startInput = within(ledgerPanel).getByLabelText('Start date');
    const endInput = within(ledgerPanel).getByLabelText('End date');
    fireEvent.change(startInput, { target: { value: '2026-12-01' } });
    fireEvent.change(endInput, { target: { value: '2026-12-02' } });

    await waitFor(() => {
      expect(adminApi.getInventoryLedger).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 102,
          startAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
          endAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    fireEvent.click(within(ledgerPanel).getByRole('button', { name: /Export ledger CSV/i }));
    await waitFor(() => {
      expect(adminApi.exportInventoryLedgerCsv).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 102,
          startAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
          endAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        }),
      );
    });
    await waitFor(() => {
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:ledger-range');
    }, { timeout: 2500 });

    clickSpy.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('shows retryable permissions warning when useAdminPermissions fails and recovers on retry', async () => {
    (adminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('Permissions service down'))
      .mockResolvedValueOnce({
        data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['products', 'products:write'] },
      });

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Could not verify admin permissions. Some actions are temporarily locked.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry permissions' }));

    await waitFor(() => {
      expect(screen.queryByText('Could not verify admin permissions. Some actions are temporarily locked.')).not.toBeInTheDocument();
    });
  });

  it('loads Velocity Forecast tab, supports 1-click Restock prefill, and exports forecast CSV with truncation warning', async () => {
    (adminApi.getInventoryVelocityForecast as jest.Mock).mockResolvedValue({
      data: {
        windowDays: 30,
        targetCoverDays: 30,
        summary: {
          outOfStockCount: 1,
          criticalCount: 2,
          lowCount: 3,
          healthyCount: 10,
          overstockCount: 4,
          totalRecommendedUnits: 145,
          totalRecommendedCostEstimate: 2450.5,
        },
        content: [
          {
            productId: 101,
            productName: 'Salmon Kibble 5kg',
            brand: 'PawPure',
            categoryId: 1,
            categoryName: 'Dog Food',
            price: 49.99,
            stock: 3,
            status: 'ACTIVE',
            unitsSoldWindow: 90,
            dailyVelocity: 3.0,
            daysOfSupply: 1.0,
            activeStockAlerts: 5,
            riskTier: 'CRITICAL',
            recommendedReorderQty: 92,
            estimatedRestockValue: 4599.08,
          },
        ],
        totalElements: 1,
        totalPages: 1,
        page: 0,
        size: 20,
      },
    });
    (adminApi.exportInventoryVelocityForecastCsv as jest.Mock).mockResolvedValueOnce({
      blob: new Blob(['productId,reorderQty\n101,92\n'], { type: 'text/csv;charset=utf-8;' }),
      data: new Blob(['productId,reorderQty\n101,92\n'], { type: 'text/csv;charset=utf-8;' }),
      filename: 'inventory-velocity-forecast.csv',
      rowCount: 1,
      returned: 1,
      truncated: true,
      headers: {},
    });

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:forecast-csv');
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={['/admin/inventory']}>
        <InventoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Velocity Forecast' }));
    const panel = await screen.findByTestId('inventory-velocity-forecast-panel');
    expect(await within(panel).findByText('145', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(within(panel).getByText('$2450.50')).toBeInTheDocument();
    expect(within(panel).getByText('3.00/d')).toBeInTheDocument();
    expect(within(panel).getByText('1.0d')).toBeInTheDocument();

    expect(adminApi.getInventoryVelocityForecast).toHaveBeenCalledWith(
      { windowDays: 30, targetCoverDays: 30, riskTier: 'ALL', page: 0, size: 20 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    // 1-click Restock opens existing adjust modal pre-filled with recommendedReorderQty (92) in Increase mode
    fireEvent.click(within(panel).getByRole('button', { name: 'Restock: Salmon Kibble 5kg' }));
    const dialog = await screen.findByRole('dialog');
    const amountInput = within(dialog).getByLabelText(/Adjust stock: Salmon Kibble 5kg - Quantity/i) as HTMLInputElement;
    expect(amountInput.value).toBe('92');
    expect(within(dialog).getByText('95')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Cancel/i }));

    // Export PO CSV via downloadBlob with truncated warning toast
    fireEvent.click(within(panel).getByRole('button', { name: /Export Forecast CSV/i }));
    await waitFor(() => {
      expect(adminApi.exportInventoryVelocityForecastCsv).toHaveBeenCalledWith({
        windowDays: 30,
        targetCoverDays: 30,
        riskTier: 'ALL',
      });
      expect(mockMessageWarning).toHaveBeenCalledWith(
        'Exported the first 1 forecast rows (export limit reached).',
      );
    });
    await waitFor(() => {
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:forecast-csv');
    }, { timeout: 2500 });

    clickSpy.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });
});
