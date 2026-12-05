import { act, renderHook } from '@testing-library/react';
import { brandApi, categoryApi } from '../api';
import {
  clearProductListSessionCaches,
  getBrandCache,
  getBrandCacheRequest,
  getCategoryCache,
  getCategoryCacheRequest,
} from '../pages/productListHelpers';
import { useProductListSessionData } from './useProductListSessionData';

jest.mock('../api', () => ({
  brandApi: { getAll: jest.fn(), getById: jest.fn() },
  categoryApi: { getTopLevel: jest.fn(), getTree: jest.fn() },
  createApiAbortController: () => new AbortController(),
  productApi: {},
  wishlistApi: {},
}));

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};

const makeArgs = (): Parameters<typeof useProductListSessionData>[0] => ({
  language: 'en',
  t: (key) => key,
  isAuthenticated: false,
  authSessionVersion: 0,
  setAuthSessionVersion: jest.fn(),
  setCategories: jest.fn(),
  setBrands: jest.fn(),
  setWishlistedProductIds: jest.fn(),
  setPersonalizedProducts: jest.fn(),
  setAlertedStockProductIds: jest.fn(),
  setViewPreferences: jest.fn(),
});

describe('product list shared session data', () => {
  beforeEach(() => {
    clearProductListSessionCaches();
    jest.resetAllMocks();
  });

  it('keeps shared category and brand requests alive for remaining consumers', async () => {
    const categories = deferred<{ data: any[] }>();
    const brands = deferred<{ data: any[] }>();
    (categoryApi.getTree as jest.Mock).mockReturnValue(categories.promise);
    (brandApi.getAll as jest.Mock).mockReturnValue(brands.promise);
    const first = makeArgs();
    const second = makeArgs();
    const firstHook = renderHook(() => useProductListSessionData(first));
    renderHook(() => useProductListSessionData(second));

    expect(categoryApi.getTree).toHaveBeenCalledTimes(1);
    expect(brandApi.getAll).toHaveBeenCalledTimes(1);
    const categorySignal = (categoryApi.getTree as jest.Mock).mock.calls[0][0].signal as AbortSignal;
    const brandSignal = (brandApi.getAll as jest.Mock).mock.calls[0][1].signal as AbortSignal;
    firstHook.unmount();
    expect(categorySignal.aborted).toBe(false);
    expect(brandSignal.aborted).toBe(false);

    await act(async () => {
      categories.resolve({ data: [{ id: 1, name: 'Cats' }] });
      brands.resolve({ data: [{ id: 2, name: 'Paw' }] });
      await Promise.all([categories.promise, brands.promise]);
    });
    expect(second.setCategories).toHaveBeenCalledWith([{ id: 1, name: 'Cats' }]);
    expect(second.setBrands).toHaveBeenCalledWith([{ id: 2, name: 'Paw' }]);
    expect(first.setCategories).not.toHaveBeenCalled();
    expect(first.setBrands).not.toHaveBeenCalled();
  });

  it('does not let old session responses refill caches or clear newer requests', async () => {
    const oldCategories = deferred<{ data: any[] }>();
    const oldBrands = deferred<{ data: any[] }>();
    const newCategories = deferred<{ data: any[] }>();
    const newBrands = deferred<{ data: any[] }>();
    (categoryApi.getTree as jest.Mock).mockReturnValueOnce(oldCategories.promise).mockReturnValueOnce(newCategories.promise);
    (brandApi.getAll as jest.Mock).mockReturnValueOnce(oldBrands.promise).mockReturnValueOnce(newBrands.promise);
    const args = makeArgs();
    const { rerender } = renderHook(({ version }) => useProductListSessionData({ ...args, authSessionVersion: version }), {
      initialProps: { version: 0 },
    });

    clearProductListSessionCaches();
    rerender({ version: 1 });
    const currentCategoryRequest = getCategoryCacheRequest();
    const currentBrandRequest = getBrandCacheRequest();
    await act(async () => {
      oldCategories.resolve({ data: [{ id: 1, name: 'Old category' }] });
      oldBrands.resolve({ data: [{ id: 1, name: 'Old brand' }] });
      await Promise.all([oldCategories.promise, oldBrands.promise]);
    });
    expect(getCategoryCache()).toBeNull();
    expect(getBrandCache()).toBeNull();
    expect(getCategoryCacheRequest()).toBe(currentCategoryRequest);
    expect(getBrandCacheRequest()).toBe(currentBrandRequest);
    expect(args.setCategories).not.toHaveBeenCalled();
    expect(args.setBrands).not.toHaveBeenCalled();

    await act(async () => {
      newCategories.resolve({ data: [{ id: 2, name: 'New category' }] });
      newBrands.resolve({ data: [{ id: 2, name: 'New brand' }] });
      await Promise.all([newCategories.promise, newBrands.promise]);
    });
    expect(args.setCategories).toHaveBeenCalledWith([{ id: 2, name: 'New category' }]);
    expect(args.setBrands).toHaveBeenCalledWith([{ id: 2, name: 'New brand' }]);
    expect(getCategoryCache()?.items).toEqual([{ id: 2, name: 'New category' }]);
    expect(getBrandCache()?.items).toEqual([{ id: 2, name: 'New brand' }]);
  });

  it('prefers categoryApi.getTree and hydrates brand detail via brandApi.getById when activeBrandId is set', async () => {
    (categoryApi.getTree as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 1,
          name: 'Dogs',
          productCount: 15,
          children: [{ id: 11, name: 'Treats', parentId: 1, productCount: 6, children: [] }],
        },
      ],
    });
    (brandApi.getAll as jest.Mock).mockResolvedValue({ data: [{ id: 5, name: 'PawTech' }] });
    (brandApi.getById as jest.Mock).mockResolvedValue({
      data: { id: 5, name: 'PawTech', description: 'Smart pet gear', productCount: 8 },
    });
    const args = { ...makeArgs(), activeBrandId: 5, setActiveBrandDetail: jest.fn() };
    renderHook(() => useProductListSessionData(args));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(categoryApi.getTree).toHaveBeenCalledTimes(1);
    expect(categoryApi.getTopLevel).not.toHaveBeenCalled();
    expect(args.setCategories).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ id: 1, name: 'Dogs', productCount: 15 }),
      expect.objectContaining({ id: 11, name: 'Treats', parentId: 1, productCount: 6 }),
    ]));
    expect(brandApi.getById).toHaveBeenCalledWith(5, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(args.setActiveBrandDetail).toHaveBeenCalledWith(expect.objectContaining({ id: 5, name: 'PawTech', productCount: 8 }));
  });
});
