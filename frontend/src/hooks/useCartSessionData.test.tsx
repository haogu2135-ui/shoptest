import { act, render } from '@testing-library/react';
import React from 'react';

jest.mock('../api', () => ({
  createApiAbortController: jest.fn(() => new AbortController()),
  cartApi: {
    getItems: jest.fn(),
  },
  productApi: {
    getByIds: jest.fn(),
  },
}));

jest.mock('../utils/cartSession', () => ({
  clearCheckoutCartItemIds: jest.fn(),
  hasAuthenticatedCartSession: jest.fn(() => false),
}));

jest.mock('../utils/productViewPreferences', () => ({
  loadProductViewPreferences: jest.fn(),
}));

jest.mock('../utils/guestCart', () => ({
  getGuestCartItems: jest.fn(() => []),
  reconcileGuestCartWithProducts: jest.fn(async () => []),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

jest.mock('../utils/nonBlockingError', () => ({
  reportNonBlockingError: jest.fn(),
}));

jest.mock('../utils/saveForLater', () => ({
  SAVE_FOR_LATER_STORAGE_KEY: 'shop-save-for-later',
  getActiveSavedForLaterItems: jest.fn(() => []),
}));

jest.mock('../pages/cartHelpers', () => ({
  clearRecentProductsCache: jest.fn(),
  // Caching is bypassed so every load reaches the API and the ordering of the
  // in-flight responses is what the test actually exercises.
  getCachedRecentProducts: jest.fn(() => null),
  getSavedForLaterItemsSnapshot: jest.fn(() => []),
  normalizeCartItems: jest.fn((items: unknown[]) => items),
  setCachedRecentProducts: jest.fn(),
}));

const { useCartSessionData } = require('./useCartSessionData') as typeof import('./useCartSessionData');
const { createApiAbortController: mockCreateApiAbortController, productApi: mockProductApi } = require('../api');
const { loadProductViewPreferences: mockLoadPreferences } = require('../utils/productViewPreferences');
const {
  getGuestCartItems: mockGetGuestCartItems,
  reconcileGuestCartWithProducts: mockReconcileGuestCartWithProducts,
} = require('../utils/guestCart');
const { hasAuthenticatedCartSession: mockHasAuthenticatedCartSession } = require('../utils/cartSession');
const { getActiveSavedForLaterItems: mockGetActiveSavedForLaterItems } = require('../utils/saveForLater');
const {
  getCachedRecentProducts: mockGetCachedRecentProducts,
  getSavedForLaterItemsSnapshot: mockGetSavedForLaterItemsSnapshot,
  normalizeCartItems: mockNormalizeCartItems,
} = require('../pages/cartHelpers');

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve: Deferred<T>['resolve'] = () => undefined;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
};

const buildProduct = (id: number, name: string) => ({
  id,
  name,
  price: 10,
  stock: 5,
});

const flushMicrotasks = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve();
    }
  });
};

/** Minimal host that exposes only the recently-viewed products the hook resolves. */
const Harness: React.FC<{ onRecent: (products: Array<{ id: number; name: string }>) => void }> = ({ onRecent }) => {
  const [recentProducts, setRecentProducts] = React.useState<Array<{ id: number; name: string }>>([]);
  const noop = React.useCallback(() => undefined, []);

  React.useEffect(() => {
    onRecent(recentProducts);
  }, [onRecent, recentProducts]);

  useCartSessionData({
    cartItems: [],
    language: 'en',
    setCartItems: noop as never,
    setLoadError: noop as never,
    setLoadErrorMessage: noop as never,
    setLoading: noop as never,
    setQuantityDrafts: noop as never,
    setRecentProducts: setRecentProducts as never,
    setSavedItems: noop as never,
    setSelectedIds: noop as never,
    t: ((key: string) => key) as never,
  } as never);

  return null;
};

describe('useCartSessionData recently-viewed loads', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // CRA's jest preset sets resetMocks: true, which strips the implementations
    // given in the jest.mock factories, so they are restored per test here.
    (mockLoadPreferences as jest.Mock).mockReturnValue({ recent: [1, 2], categories: [], brands: [] });
    (mockGetGuestCartItems as jest.Mock).mockReturnValue([]);
    (mockReconcileGuestCartWithProducts as jest.Mock).mockResolvedValue([]);
    (mockHasAuthenticatedCartSession as jest.Mock).mockReturnValue(false);
    (mockGetActiveSavedForLaterItems as jest.Mock).mockReturnValue([]);
    (mockGetCachedRecentProducts as jest.Mock).mockReturnValue(null);
    (mockGetSavedForLaterItemsSnapshot as jest.Mock).mockReturnValue([]);
    (mockNormalizeCartItems as jest.Mock).mockImplementation((items: unknown[]) => items);
    (mockCreateApiAbortController as jest.Mock).mockImplementation(() => new AbortController());
  });

  it('keeps the newest recently-viewed products when a superseded load resolves last', async () => {
    // Each call parks its resolver so two loads can be in flight at once and be
    // completed out of order.
    const deferreds: Array<Deferred<{ data: Array<{ id: number; name: string }> }>> = [];
    const signals: Array<AbortSignal | undefined> = [];
    (mockProductApi.getByIds as jest.Mock).mockImplementation((_ids: number[], options?: { signal?: AbortSignal }) => {
      const deferred = createDeferred<{ data: Array<{ id: number; name: string }> }>();
      deferreds.push(deferred);
      signals.push(options?.signal);
      return deferred.promise;
    });

    let latestRecent: Array<{ id: number; name: string }> = [];
    const view = render(<Harness onRecent={(products) => { latestRecent = products; }} />);

    await act(async () => {
      await Promise.resolve();
    });
    expect(deferreds).toHaveLength(1);

    // The listener re-invokes the loader inside the same effect run, so this second
    // load shares the first one's `disposed` flag - the exact case a boolean cannot
    // separate.
    await act(async () => {
      window.dispatchEvent(new Event('shop:product-view-preferences-updated'));
      await Promise.resolve();
    });
    expect(deferreds).toHaveLength(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    // Newer load answers first; the superseded one then answers with stale history
    // that must not replace it.
    deferreds[1].resolve({ data: [buildProduct(2, 'current-product')] });
    await flushMicrotasks();
    deferreds[0].resolve({ data: [buildProduct(1, 'superseded-product')] });
    await flushMicrotasks();

    expect(latestRecent.map((product) => product.name)).toEqual(['current-product']);

    view.unmount();
    expect(signals[1]?.aborted).toBe(true);
  });

  it('reconciles guest cart items asynchronously and ignores stale responses after unmount', async () => {
    const initialGuestItems = [
      { id: -1, productId: 10, quantity: 1, productName: 'Leash', imageUrl: '', price: 20, stock: 5, productStatus: 'ACTIVE' },
      { id: -2, productId: 11, quantity: 1, productName: 'Old Toy', imageUrl: '', price: 15, stock: 5, productStatus: 'ACTIVE' },
    ];
    const reconciledGuestItems = [
      { ...initialGuestItems[0], price: 24, stock: 3 },
      { ...initialGuestItems[1], productStatus: 'INACTIVE', stock: 0 },
    ];
    const deferred = createDeferred<typeof reconciledGuestItems>();
    let capturedSignal: AbortSignal | undefined;
    (mockLoadPreferences as jest.Mock).mockReturnValue({ recent: [], categories: [], brands: [] });
    (mockGetGuestCartItems as jest.Mock).mockReturnValue(initialGuestItems);
    (mockReconcileGuestCartWithProducts as jest.Mock).mockImplementation((opts?: { signal?: AbortSignal }) => {
      capturedSignal = opts?.signal;
      return deferred.promise;
    });

    const setCartItems = jest.fn();
    const setSelectedIds = jest.fn();
    const noop = jest.fn();
    const GuestHarness: React.FC = () => {
      useCartSessionData({
        cartItems: initialGuestItems as never,
        language: 'en',
        setCartItems: setCartItems as never,
        setLoadError: noop as never,
        setLoadErrorMessage: noop as never,
        setLoading: noop as never,
        setQuantityDrafts: noop as never,
        setRecentProducts: noop as never,
        setSavedItems: noop as never,
        setSelectedIds: setSelectedIds as never,
        t: ((key: string) => key) as never,
      });
      return null;
    };

    const view = render(<GuestHarness />);
    await flushMicrotasks();

    expect(setCartItems).toHaveBeenCalledWith(initialGuestItems);
    expect(mockReconcileGuestCartWithProducts).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);

    deferred.resolve(reconciledGuestItems);
    await flushMicrotasks();

    expect(setCartItems).toHaveBeenLastCalledWith(reconciledGuestItems);
    expect(setSelectedIds).toHaveBeenCalledWith([-1]);

    // Unmounting aborts in-flight guest cart reconciliation without further updates.
    const secondDeferred = createDeferred<typeof reconciledGuestItems>();
    let secondSignal: AbortSignal | undefined;
    (mockReconcileGuestCartWithProducts as jest.Mock).mockImplementation((opts?: { signal?: AbortSignal }) => {
      secondSignal = opts?.signal;
      return secondDeferred.promise;
    });

    view.unmount();
    setCartItems.mockClear();
    const secondView = render(<GuestHarness />);
    await flushMicrotasks();
    setCartItems.mockClear();
    secondView.unmount();
    expect(secondSignal?.aborted).toBe(true);

    secondDeferred.resolve(reconciledGuestItems);
    await flushMicrotasks();
    expect(setCartItems).not.toHaveBeenCalled();
  });

  it('reads active authenticated saved-for-later items instead of wiping them with guest localStorage snapshot on save-for-later events', async () => {
    const authSavedItems = [
      { id: 901, productId: 55, quantity: 2, productName: 'Auth Saved Bed', imageUrl: '', price: 45, savedAt: Date.now() },
    ];
    (mockLoadPreferences as jest.Mock).mockReturnValue({ recent: [], categories: [], brands: [] });
    (mockHasAuthenticatedCartSession as jest.Mock).mockReturnValue(true);
    (mockGetActiveSavedForLaterItems as jest.Mock).mockReturnValue(authSavedItems);
    (mockGetSavedForLaterItemsSnapshot as jest.Mock).mockReturnValue([]);
    const { cartApi: mockCartApi } = require('../api');
    (mockCartApi.getItems as jest.Mock).mockResolvedValue({ data: [] });

    const setSavedItems = jest.fn();
    const noop = jest.fn();
    const AuthHarness: React.FC = () => {
      useCartSessionData({
        cartItems: [],
        language: 'en',
        setCartItems: noop as never,
        setLoadError: noop as never,
        setLoadErrorMessage: noop as never,
        setLoading: noop as never,
        setQuantityDrafts: noop as never,
        setRecentProducts: noop as never,
        setSavedItems: setSavedItems as never,
        setSelectedIds: noop as never,
        t: ((key: string) => key) as never,
      });
      return null;
    };

    const view = render(<AuthHarness />);
    await flushMicrotasks();

    await act(async () => {
      window.dispatchEvent(new CustomEvent('shop:save-for-later-updated', { detail: { source: 'remote', count: 1 } }));
    });
    expect(setSavedItems).toHaveBeenLastCalledWith(authSavedItems);
    expect(mockGetSavedForLaterItemsSnapshot).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'shop-save-for-later', newValue: '[]' }));
    });
    expect(setSavedItems).toHaveBeenLastCalledWith(authSavedItems);
    expect(mockGetSavedForLaterItemsSnapshot).not.toHaveBeenCalled();

    view.unmount();
  });

  it('syncs authenticated cart state on shop:cart-updated events with detail.items hydration, self-event suppression, and fetch fallback', async () => {
    const initialAuthItems = [
      { id: 101, productId: 10, quantity: 1, productName: 'Dog Bowl', imageUrl: '', price: 25, stock: 5, productStatus: 'ACTIVE' },
      { id: 102, productId: 11, quantity: 1, productName: 'Cat Toy', imageUrl: '', price: 12, stock: 4, productStatus: 'ACTIVE' },
    ];
    const drawerUpdatedItems = [
      { id: 101, productId: 10, quantity: 1, productName: 'Dog Bowl', imageUrl: '', price: 25, stock: 5, productStatus: 'ACTIVE' },
      { id: 103, productId: 12, quantity: 2, productName: 'Add-On Treats', imageUrl: '', price: 15, stock: 8, productStatus: 'ACTIVE' },
    ];
    const refetchedItems = [
      { id: 103, productId: 12, quantity: 2, productName: 'Add-On Treats', imageUrl: '', price: 15, stock: 8, productStatus: 'ACTIVE' },
    ];
    (mockLoadPreferences as jest.Mock).mockReturnValue({ recent: [], categories: [], brands: [] });
    (mockHasAuthenticatedCartSession as jest.Mock).mockReturnValue(true);
    const { cartApi: mockCartApi } = require('../api');
    (mockCartApi.getItems as jest.Mock)
      .mockResolvedValueOnce({ data: initialAuthItems })
      .mockResolvedValueOnce({ data: refetchedItems });

    let latestCart: Array<{ id: number; productName?: string }> = [];
    let latestSelected: number[] = [];
    const noop = jest.fn();
    const AuthCartSyncHarness: React.FC = () => {
      const [cartItems, setCartItems] = React.useState<Array<{ id: number; productName?: string }>>([]);
      const [selectedIds, setSelectedIds] = React.useState<number[]>([]);
      latestCart = cartItems;
      latestSelected = selectedIds;
      useCartSessionData({
        cartItems: cartItems as never,
        language: 'en',
        setCartItems: setCartItems as never,
        setLoadError: noop as never,
        setLoadErrorMessage: noop as never,
        setLoading: noop as never,
        setQuantityDrafts: noop as never,
        setRecentProducts: noop as never,
        setSavedItems: noop as never,
        setSelectedIds: setSelectedIds as never,
        t: ((key: string) => key) as never,
      });
      return null;
    };

    const view = render(<AuthCartSyncHarness />);
    await flushMicrotasks();

    expect(mockCartApi.getItems).toHaveBeenCalledTimes(1);
    expect(latestCart.map((item) => item.id)).toEqual([101, 102]);
    expect(latestSelected).toEqual([101, 102]);

    // External CartDrawer mutation hydrates cart items directly without re-fetching
    await act(async () => {
      window.dispatchEvent(new CustomEvent('shop:cart-updated', { detail: { items: drawerUpdatedItems } }));
    });
    expect(mockCartApi.getItems).toHaveBeenCalledTimes(1);
    expect(latestCart.map((item) => item.id)).toEqual([101, 103]);
    expect(latestSelected).toEqual([101, 103]);

    // Duplicate self-event with identical snapshot is suppressed cleanly
    await act(async () => {
      window.dispatchEvent(new CustomEvent('shop:cart-updated', { detail: { items: drawerUpdatedItems } }));
    });
    expect(mockCartApi.getItems).toHaveBeenCalledTimes(1);
    expect(latestCart.map((item) => item.id)).toEqual([101, 103]);

    // Event without detail.items triggers fetchCartItems()
    await act(async () => {
      window.dispatchEvent(new CustomEvent('shop:cart-updated'));
    });
    await flushMicrotasks();
    expect(mockCartApi.getItems).toHaveBeenCalledTimes(2);
    expect(latestCart.map((item) => item.id)).toEqual([103]);

    view.unmount();
  });

  it('keeps cart snapshot hydration alive under React.StrictMode double mount', async () => {
    const { cartApi: mockCartApi } = require('../api');
    (mockHasAuthenticatedCartSession as jest.Mock).mockReturnValue(true);
    const items = [
      { id: 201, productId: 9, quantity: 1, price: 30, stock: 4, productStatus: 'ACTIVE', productName: 'Strict Harness' },
    ];
    (mockCartApi.getItems as jest.Mock).mockResolvedValue({ data: items });
    (mockLoadPreferences as jest.Mock).mockReturnValue({ recent: [], categories: [], brands: [] });

    let latestCart: Array<{ id: number }> = [];
    const mountedRefProbe: { fn: (() => boolean) | null } = { fn: null };
    const StrictHarness: React.FC = () => {
      const [cartItems, setCartItems] = React.useState<Array<{ id: number }>>([]);
      const noop = React.useCallback(() => undefined, []);
      latestCart = cartItems;
      const api = useCartSessionData({
        cartItems: cartItems as never,
        language: 'en',
        setCartItems: setCartItems as never,
        setLoadError: noop as never,
        setLoadErrorMessage: noop as never,
        setLoading: noop as never,
        setQuantityDrafts: noop as never,
        setRecentProducts: noop as never,
        setSavedItems: noop as never,
        setSelectedIds: noop as never,
        t: ((key: string) => key) as never,
      });
      mountedRefProbe.fn = api.isCartMounted;
      return null;
    };

    const view = render(
      <React.StrictMode>
        <StrictHarness />
      </React.StrictMode>,
    );
    await flushMicrotasks();

    expect(mountedRefProbe.fn?.()).toBe(true);
    expect(latestCart.map((item) => item.id)).toEqual([201]);

    view.unmount();
    expect(mountedRefProbe.fn?.()).toBe(false);
  });
});
