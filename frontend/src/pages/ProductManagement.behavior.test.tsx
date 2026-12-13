import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProductManagement from './ProductManagement';
import { adminApi } from '../api/admin';

const mockMessageSuccess = jest.fn();
const mockMessageInfo = jest.fn();
const mockMessageWarning = jest.fn();
const mockMessageError = jest.fn();

jest.mock('../api/admin', () => ({
  adminApi: {
    getProducts: jest.fn(),
    getProductCatalogSummary: jest.fn(),
    getProductCategories: jest.fn(),
    getProductBrands: jest.fn(),
    getMyPermissions: jest.fn(),
    getProductImportHistory: jest.fn(),
    getProductBoughtTogether: jest.fn(),
    updateProduct: jest.fn(),
    createProduct: jest.fn(),
    exportProductsCsv: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value: number) => `MX$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../hooks/useDebounce', () => ({
  useDebounce: <T,>(value: T) => value,
}));

jest.mock('../components/ShopMessage', () => ({
  __esModule: true,
  default: {
    success: (...args: unknown[]) => mockMessageSuccess(...args),
    info: (...args: unknown[]) => mockMessageInfo(...args),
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
    useLanguage: () => ({ language: 'en', t }),
    translateForLanguage: (_language: string, key: string, params?: Record<string, string | number>) => t(key, params),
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

const SAMPLE_PRODUCT = {
  id: 42,
  name: 'Salmon Kibble 5kg',
  description: 'High protein salmon dog kibble with omega fatty acids for shiny coats and digestion.',
  price: 499.5,
  stock: 18,
  categoryId: 1,
  categoryName: 'Dog Food',
  brand: 'PawPrime',
  status: 'ACTIVE',
  imageUrl: 'https://cdn.example.com/salmon-kibble.jpg',
  images: JSON.stringify(['https://cdn.example.com/salmon-kibble.jpg']),
  specifications: JSON.stringify({
    'i18n.fr.name': 'Saumon 5kg',
    'i18n.es.name': 'Croquetas de Salmón 5kg',
    'i18n.es.description': 'Croquetas ricas en proteína de salmón',
    'i18n.es.brand': 'PawPrime MX',
    'i18n.zh.name': '三文鱼犬粮 5kg',
    'i18n.zh.description': '高蛋白深海三文鱼配方犬粮',
    'i18n.zh.brand': '爪优选',
  }),
};

describe('ProductManagement Round 9 i18n, MXN, export & permissions behavior', () => {
  jest.setTimeout(25000);

  beforeEach(() => {
    jest.clearAllMocks();
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: {
        role: 'ADMIN',
        roleCode: 'ADMIN',
        permissions: ['products', 'products:write', 'products:delete', 'products:status', 'products:import'],
      },
    });
    (adminApi.getProducts as jest.Mock).mockResolvedValue({
      data: { items: [SAMPLE_PRODUCT], total: 1, page: 0, size: 50, totalPages: 1 },
    });
    (adminApi.getProductCatalogSummary as jest.Mock).mockResolvedValue({
      data: {
        totalProducts: 12,
        activeProducts: 8,
        inactiveProducts: 2,
        pendingProducts: 2,
        featuredProducts: 3,
        lowStockProducts: 2,
        outOfStockProducts: 1,
      },
    });
    (adminApi.getProductCategories as jest.Mock).mockResolvedValue({
      data: [{ id: 1, name: 'Dog Food', level: 1 }],
    });
    (adminApi.getProductBrands as jest.Mock).mockResolvedValue({
      data: [{ id: 1, name: 'PawPrime' }],
    });
    (adminApi.getProductImportHistory as jest.Mock).mockResolvedValue({
      data: [],
    });
    (adminApi.getProductBoughtTogether as jest.Mock).mockResolvedValue({
      data: [],
    });
    (adminApi.updateProduct as jest.Mock).mockResolvedValue({
      data: SAMPLE_PRODUCT,
    });
    (adminApi.exportProductsCsv as jest.Mock).mockResolvedValue({
      data: new Blob(['id,name\n42,Salmon Kibble 5kg\n'], { type: 'text/csv;charset=utf-8;' }),
      rowCount: 1,
      truncated: false,
    });
  });

  it.each(['4', ''])('previews and saves bundle stock units %j without losing linked products', async (value) => {
    const items = [{ name: 'Pack', quantity: 3, productId: 71 }];
    const bundle = { enabled: true, title: 'Set', price: 40, items, stockUnits: 2, stockUnitsAutomatic: false };
    (adminApi.getProducts as jest.Mock).mockResolvedValue({
      data: { items: [{ ...SAMPLE_PRODUCT, bundle }], total: 1, page: 0, size: 50, totalPages: 1 },
    });
    render(<MemoryRouter><ProductManagement /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: Salmon Kibble 5kg' }));
    const input = await screen.findByLabelText(require('../locales/en.json').bundle.stockUnits);
    const available = document.querySelector('.shopify-bundle-inventory output strong');
    await waitFor(() => expect(available).toHaveTextContent(/^9$/));
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
    await waitFor(() => expect(available).toHaveTextContent(value ? /^4$/ : /^6$/));
    fireEvent.click(screen.getByRole('button', { name: 'Save: Salmon Kibble 5kg' }));
    await waitFor(() => expect(adminApi.updateProduct).toHaveBeenCalledTimes(1));
    const raw = (adminApi.updateProduct as jest.Mock).mock.calls[0][1].specifications;
    const specs = typeof raw === 'string' ? JSON.parse(raw) : raw;
    expect(specs['bundle.stockUnits']).toBe(value || undefined);
    expect(JSON.parse(specs['bundle.items'])).toEqual(items);
  });

  it('keeps duplicate or incomplete specifications editable without submitting a lossy update', async () => {
    const product = { ...SAMPLE_PRODUCT, specifications: { Material: 'Cotton', FitCode: 'M' } };
    (adminApi.getProducts as jest.Mock).mockResolvedValue({
      data: { items: [product], total: 1, page: 0, size: 50, totalPages: 1 },
    });
    render(<MemoryRouter><ProductManagement /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: Salmon Kibble 5kg' }));
    const secondKey = await screen.findByDisplayValue('FitCode');
    const save = screen.getByRole('button', { name: 'Save: Salmon Kibble 5kg' });
    fireEvent.change(secondKey, { target: { value: ' Material ' } });
    fireEvent.click(save);
    expect(await screen.findByText(/Choose a unique name/)).toBeInTheDocument();
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
    fireEvent.change(secondKey, { target: { value: '' } });
    fireEvent.click(save);
    expect(await screen.findByText(/Enter both a name and a value/)).toBeInTheDocument();
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
    fireEvent.change(secondKey, { target: { value: 'Fit' } });
    fireEvent.click(save);
    await waitFor(() => expect(adminApi.updateProduct).toHaveBeenCalledTimes(1));
    expect((adminApi.updateProduct as jest.Mock).mock.calls[0][1].specifications).toMatchObject({ Material: 'Cotton', Fit: 'M' });
  });

  it('preserves inactive Chinese and Spanish locale fields on save and renders MXN prefixes + pricing hints', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/products']}>
        <ProductManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    const editBtn = await screen.findByRole('button', { name: 'Edit: Salmon Kibble 5kg' });
    fireEvent.click(editBtn);

    // Wait for modal form to populate and check MXN hints
    const mxnHints = await screen.findAllByText('All product prices and thresholds are stored and settled in base currency (MXN).');
    expect(mxnHints.length).toBeGreaterThanOrEqual(4);

    // Edit Spanish title on the default active Spanish tab without ever opening the Chinese tab
    const esTitleInput = await screen.findByLabelText(/Spanish title/i);
    fireEvent.change(esTitleInput, { target: { value: 'Croquetas Premium de Salmón 5kg' } });

    const saveBtn = screen.getByRole('button', { name: 'Save: Salmon Kibble 5kg' });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(adminApi.updateProduct).toHaveBeenCalledTimes(1);
    });
    const payload = (adminApi.updateProduct as jest.Mock).mock.calls[0][1] as { specifications?: Record<string, string> | string };
    const savedSpecs = (typeof payload.specifications === 'string'
      ? JSON.parse(payload.specifications)
      : payload.specifications || {}) as Record<string, string>;
    expect(savedSpecs['i18n.es.name']).toBe('Croquetas Premium de Salmón 5kg');
    expect(savedSpecs['i18n.es.description']).toBe('Croquetas ricas en proteína de salmón');
    expect(savedSpecs['i18n.zh.name']).toBe('三文鱼犬粮 5kg');
    expect(savedSpecs['i18n.zh.description']).toBe('高蛋白深海三文鱼配方犬粮');
    expect(savedSpecs['i18n.zh.brand']).toBe('爪优选');
    expect(savedSpecs['i18n.fr.name']).toBe('Saumon 5kg');
  });

  it('surfaces an info notice when exporting CSV while a local listing-quality chip is active', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:products-csv');
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={['/admin/products']}>
        <ProductManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    // Activate local 'ready' quality filter chip
    const readyChip = screen.getByRole('button', { name: /^Ready:/i });
    await waitFor(() => expect(readyChip).not.toBeDisabled());
    fireEvent.click(readyChip);

    const exportBtn = screen.getByRole('button', { name: /Export products/i });
    await waitFor(() => expect(exportBtn).not.toBeDisabled());
    await act(async () => {
      fireEvent.click(exportBtn);
    });

    await waitFor(() => {
      expect(adminApi.exportProductsCsv).toHaveBeenCalledTimes(1);
    });
    expect(mockMessageInfo).toHaveBeenCalledWith(
      'Quality chip filter is client-side only; CSV export uses server catalog filters.',
    );

    clickSpy.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('shows a non-blocking retryable warning when admin permissions fail to load', async () => {
    (adminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('permissions unavailable'))
      .mockResolvedValueOnce({
        data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['products', 'products:write'] },
      });

    render(
      <MemoryRouter initialEntries={['/admin/products']}>
        <ProductManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Could not verify admin permissions. Some actions are temporarily locked.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry permissions' }));

    await waitFor(() => {
      expect(screen.queryByText('Could not verify admin permissions. Some actions are temporarily locked.')).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('button', { name: 'Edit: Salmon Kibble 5kg' })).toBeInTheDocument();
  });

  it('renders catalog health summary KPI strip from adminApi.getProductCatalogSummary and filters by pending review', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/products']}>
        <ProductManagement />
      </MemoryRouter>,
    );

    const summary = await screen.findByTestId('product-catalog-summary');
    expect(summary).toHaveTextContent('8/12');
    const pendingChip = screen.getByRole('button', { name: 'Catalog summary: Pending (2)' });
    fireEvent.click(pendingChip);

    await waitFor(() => {
      expect(adminApi.getProducts).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'PENDING_REVIEW' }),
        expect.anything(),
      );
    });
  });
});
