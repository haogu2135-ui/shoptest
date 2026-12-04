import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import BrowsingHistory from './BrowsingHistory';
import { cartApi, productApi, wishlistApi } from '../api';
import { getLocalStorageItem } from '../utils/safeStorage';
import {
  clearProductViewHistory,
  loadProductViewPreferences,
  removeProductViewHistoryItem,
  removeProductViewHistoryItems,
} from '../utils/productViewPreferences';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  cartApi: { addItem: jest.fn() },
  productApi: { getByIds: jest.fn() },
  wishlistApi: { getByUser: jest.fn(), toggle: jest.fn() },
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string | number>) => {
      if (!params) return key;
      return Object.entries(params).reduce(
        (acc, [paramKey, value]) => acc.replace(`{${paramKey}}`, String(value)),
        key,
      );
    },
  }),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../hooks/usePageTitle', () => ({ usePageTitle: jest.fn() }));
jest.mock('../hooks/useDocumentMeta', () => ({ useDocumentMeta: jest.fn() }));
jest.mock('../utils/accessibleMessage', () => ({ announceAccessibleMessage: jest.fn() }));
jest.mock('../utils/safeStorage', () => ({
  getLocalStorageItem: jest.fn((key: string) => (key === 'token' ? 'member-jwt' : null)),
}));

jest.mock('../utils/productViewPreferences', () => ({
  PRODUCT_VIEW_PREFERENCES_KEY: 'shop-product-view-preferences',
  loadProductViewPreferences: jest.fn(),
  clearProductViewHistory: jest.fn(),
  removeProductViewHistoryItem: jest.fn(),
  removeProductViewHistoryItems: jest.fn(),
}));

const sampleProducts = [
  {
    id: 501,
    name: 'Salmon Kibble 5kg',
    price: 49.99,
    effectivePrice: 44.99,
    stock: 12,
    imageUrl: '/salmon.jpg',
    brand: 'PawNutrition',
  },
  {
    id: 502,
    name: 'Interactive Feather Wand',
    price: 15.5,
    effectivePrice: 15.5,
    stock: 20,
    imageUrl: '/wand.jpg',
    brand: 'PurrPlay',
  },
];

describe('BrowsingHistory quick-add feedback, multi-select removal, and wishlist toggle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'member-jwt' : null));
    (loadProductViewPreferences as jest.Mock).mockReturnValue({
      categories: {},
      brands: {},
      tags: {},
      recent: [501, 502],
      recentEntries: [
        { productId: 501, viewedAt: Date.now() },
        { productId: 502, viewedAt: Date.now() - 3600 * 1000 },
      ],
    });
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: sampleProducts });
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: [{ productId: 502 }] });
    (wishlistApi.toggle as jest.Mock).mockResolvedValue({ data: { wishlisted: true } });
    (clearProductViewHistory as jest.Mock).mockImplementation(() => {});
    (removeProductViewHistoryItem as jest.Mock).mockImplementation(() => {});
    (removeProductViewHistoryItems as jest.Mock).mockImplementation(() => {});
  });

  it('shows quick-add loading state, toggles wishlist state, and batch-removes selected history items', async () => {
    let resolveAdd!: () => void;
    (cartApi.addItem as jest.Mock).mockImplementation(
      () => new Promise<void>((resolve) => {
        resolveAdd = resolve;
      }),
    );

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/history']}>
        <BrowsingHistory />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Kibble 5kg')).toBeInTheDocument();

    const addBtn = screen.getByRole('button', { name: /pages\.browsingHistory\.addToCart: Salmon Kibble 5kg/i });
    fireEvent.click(addBtn);
    await waitFor(() => {
      expect(cartApi.addItem).toHaveBeenCalledWith(0, 501, 1, undefined, expect.objectContaining({ signal: expect.any(Object) }));
      expect(screen.getByRole('button', { name: /pages\.browsingHistory\.addToCart: Salmon Kibble 5kg/i })).toBeDisabled();
    });
    await act(async () => {
      resolveAdd();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(addBtn).not.toBeDisabled();
    });

    const saveBtn = screen.getByRole('button', { name: /pages\.browsingHistory\.saveToWishlist: Salmon Kibble 5kg/i });
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(wishlistApi.toggle).toHaveBeenCalledWith(0, 501);
    });

    const selectBox = screen.getAllByRole('checkbox', { name: 'pages.browsingHistory.selectItem' })[0];
    fireEvent.click(selectBox);
    const removeSelectedBtn = container.querySelector('[data-history-remove-selected="true"]') as HTMLButtonElement;
    expect(removeSelectedBtn).not.toBeNull();
    fireEvent.click(removeSelectedBtn);

    const confirmBtns = await screen.findAllByRole('button', { name: 'pages.browsingHistory.removeSelected' });
    fireEvent.click(confirmBtns[confirmBtns.length - 1]);
    expect(removeProductViewHistoryItems).toHaveBeenCalledWith([501]);

    unmount();
  });
});
