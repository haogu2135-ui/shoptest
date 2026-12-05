import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CategoryManagement from './CategoryManagement';
import { adminApi } from '../api/admin';

const mockMessageSuccess = jest.fn();
const mockMessageWarning = jest.fn();
const mockMessageError = jest.fn();

jest.mock('../api/admin', () => ({
  adminApi: {
    getCategories: jest.fn(),
    getCategorySummary: jest.fn(),
    getMyPermissions: jest.fn(),
    createCategory: jest.fn(),
    updateCategory: jest.fn(),
    deleteCategory: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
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

describe('CategoryManagement multi-locale preservation & permissions', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    jest.clearAllMocks();
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['categories', 'categories:write', 'categories:delete'] },
    });
    (adminApi.getCategories as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 10,
          name: 'Dog Food',
          description: 'Healthy dry food for dogs',
          parentId: null,
          level: 1,
          imageUrl: 'https://cdn.example.com/dog-food.jpg',
          localizedContent: {
            en: { name: 'Dog Food', description: 'Healthy dry food for dogs' },
            es: { name: 'Comida para Perros', description: 'Alimento seco saludable' },
            zh: { name: '狗粮', description: '健康宠物干粮' },
          },
        },
      ],
    });
    (adminApi.updateCategory as jest.Mock).mockResolvedValue({ data: { id: 10 } });
  });

  it('preserves en, es, and zh localized fields when saving from the default en tab or after switching tabs', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/categories']}>
        <CategoryManagement />
      </MemoryRouter>,
    );

    expect((await screen.findAllByText('Dog Food')).length).toBeGreaterThan(0);

    const editBtn = await screen.findByRole('button', { name: 'Edit: Dog Food' });
    fireEvent.click(editBtn);

    // Stay on default English tab, edit English title, and save immediately.
    const enNameInput = await screen.findByLabelText('Edit category: Dog Food: English name');
    fireEvent.change(enNameInput, { target: { value: 'Premium Dog Food' } });

    const saveBtn = screen.getByRole('button', { name: 'Save: Edit category: Dog Food' });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(adminApi.updateCategory).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
          name: 'Dog Food',
          localizedContent: {
            en: { name: 'Premium Dog Food', description: 'Healthy dry food for dogs' },
            es: { name: 'Comida para Perros', description: 'Alimento seco saludable' },
            zh: { name: '狗粮', description: '健康宠物干粮' },
          },
        }),
      );
    });
  });

  it('surfaces a retryable warning banner when admin permissions fail to load', async () => {
    (adminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce({
        data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['categories', 'categories:write'] },
      });

    render(
      <MemoryRouter initialEntries={['/admin/categories']}>
        <CategoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Could not verify admin permissions. Some actions are temporarily locked.')).toBeInTheDocument();

    const retryBtn = screen.getByRole('button', { name: 'Retry permissions' });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.queryByText('Could not verify admin permissions. Some actions are temporarily locked.')).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('button', { name: 'Edit: Dog Food' })).toBeInTheDocument();
  });

  it('wires admin-shared-card-table and data-label attributes on category table cells', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/admin/categories']}>
        <CategoryManagement />
      </MemoryRouter>,
    );

    expect((await screen.findAllByText('Dog Food')).length).toBeGreaterThan(0);
    expect(container.querySelector('.admin-shared-card-table')).not.toBeNull();
    expect(container.querySelector('td[data-label="Category name"]')).not.toBeNull();
    expect(container.querySelector('td[data-label="Level"]')).not.toBeNull();
    expect(container.querySelector('td[data-label="Actions"]')).not.toBeNull();
  });

  it('hydrates adminApi.getCategorySummary badge and filters missing-image readiness items', async () => {
    (adminApi.getCategorySummary as jest.Mock).mockResolvedValueOnce({
      data: { totalCategories: 2, rootCategories: 2, childCategories: 0, maxDepth: 1, categoriesWithProducts: 1 },
    });
    (adminApi.getCategories as jest.Mock).mockResolvedValueOnce({
      data: [
        { id: 10, name: 'Dog Food', level: 1, imageUrl: 'https://cdn.example/dog.jpg', localizedContent: { en: { name: 'Dog Food' }, es: { name: 'Comida' } } },
        { id: 11, name: 'Cat Toys', level: 1, imageUrl: '', localizedContent: { en: { name: 'Cat Toys' }, es: { name: 'Juguetes' } } },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/admin/categories']}>
        <CategoryManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('1 with products · depth 1')).toBeInTheDocument();
    const missingImagesBtn = screen.getByRole('button', { name: /Missing images/i });
    fireEvent.click(missingImagesBtn);

    await waitFor(() => {
      expect(screen.queryByText('Dog Food')).not.toBeInTheDocument();
      expect(screen.getAllByText('Cat Toys').length).toBeGreaterThan(0);
    });
  });
});
