import { act, renderHook, waitFor } from '@testing-library/react';
import { categoryApi, productApi } from '../api';
import { useHomeCatalog } from './useHomeCatalog';

jest.mock('../api', () => ({
  categoryApi: { getTopLevel: jest.fn(), getTree: jest.fn() },
  productApi: {
    getAll: jest.fn(),
    getFeatured: jest.fn(),
    getPersonalizedRecommendations: jest.fn(),
    getByIds: jest.fn(),
  },
  wishlistApi: { getByUser: jest.fn() },
  createApiAbortController: () => new AbortController(),
}));

const makeArgs = (): Parameters<typeof useHomeCatalog>[0] => ({
  language: 'en',
  t: (key) => key,
  isAuthenticated: false,
  catalogReadyRef: { current: false },
  discoveryProductsLength: 0,
  viewPreferencesRecent: [],
  setWishlistedProductIds: jest.fn(),
  setLoading: jest.fn(),
  setLoadError: jest.fn(),
  setFeatured: jest.fn(),
  setProducts: jest.fn(),
  setCategories: jest.fn(),
  setVisibleCount: jest.fn(),
  setUsingCatalogSnapshot: jest.fn(),
  setPersonalizedProducts: jest.fn(),
  setViewPreferences: jest.fn(),
  setRecentlyViewedDetails: jest.fn(),
  setRecentlyViewedHydrated: jest.fn(),
});

describe('useHomeCatalog resilience', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('keeps the product surface available when featured and category requests fail', async () => {
    const product = { id: 1, name: 'Reliable product', price: 12.5, stock: 4 };
    (productApi.getAll as jest.Mock).mockResolvedValue({ data: [product] });
    (productApi.getFeatured as jest.Mock).mockRejectedValue(new Error('featured unavailable'));
    (categoryApi.getTopLevel as jest.Mock).mockRejectedValue(new Error('categories unavailable'));
    const args = makeArgs();

    renderHook(() => useHomeCatalog(args));

    await act(async () => {
      await waitFor(() => expect(args.setProducts).toHaveBeenCalled());
    });

    expect(args.setProducts).toHaveBeenCalledWith([expect.objectContaining({ id: 1, name: 'Reliable product' })]);
    expect(args.setFeatured).toHaveBeenCalledWith([expect.objectContaining({ id: 1 })]);
    expect(args.setCategories).toHaveBeenCalledWith(expect.any(Array));
    expect(args.setLoadError).toHaveBeenCalledWith(false);
    expect(args.setUsingCatalogSnapshot).toHaveBeenCalledWith(false);
  });

  it('hydrates nested categories from categoryApi.getTree when available', async () => {
    (productApi.getAll as jest.Mock).mockResolvedValue({ data: [{ id: 1, name: 'Smart feeder', price: 24, stock: 5 }] });
    (productApi.getFeatured as jest.Mock).mockResolvedValue({ data: [] });
    (categoryApi.getTree as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 2,
          name: 'Cats',
          children: [{ id: 22, name: 'Litter Boxes', parentId: 2, children: [] }],
        },
      ],
    });
    const args = makeArgs();
    renderHook(() => useHomeCatalog(args));

    await act(async () => {
      await waitFor(() => expect(args.setCategories).toHaveBeenCalled());
    });

    expect(categoryApi.getTree).toHaveBeenCalledTimes(1);
    expect(args.setCategories).toHaveBeenCalledWith([
      expect.objectContaining({ id: 2, name: 'Cats' }),
      expect.objectContaining({ id: 22, name: 'Litter Boxes', parentId: 2 }),
    ]);
  });
});
