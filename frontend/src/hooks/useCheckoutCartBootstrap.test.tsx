import React, { useRef } from 'react';
import { act, render } from '@testing-library/react';
import type { CartItem } from '../types';

jest.mock('../api', () => ({
  addressApi: { getByUser: jest.fn() },
  cartApi: { getItems: jest.fn() },
  clearStoredAuthSession: jest.fn(),
  createApiAbortController: jest.fn(() => new AbortController()),
}));

jest.mock('../utils/guestCart', () => ({
  getGuestCartItems: jest.fn(() => []),
  reconcileGuestCartWithProducts: jest.fn(async () => []),
}));

jest.mock('../utils/cartSession', () => ({
  hasAuthenticatedCartSession: jest.fn(() => false),
  readCheckoutCartItemIds: jest.fn(() => []),
  syncCheckoutCartItemIds: jest.fn(),
}));

jest.mock('../utils/checkoutHelpers', () => ({
  areSameIds: (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]),
  clearCheckoutIdempotencyKey: jest.fn(),
  clearCheckoutPendingOrder: jest.fn(),
  isPurchasable: (item: CartItem) => (item.productStatus || 'ACTIVE') === 'ACTIVE' && (item.stock === undefined || item.stock >= item.quantity),
  readCheckoutGuestDraftFields: jest.fn(() => null),
}));

jest.mock('../utils/apiError', () => ({
  getApiErrorMessage: (_e: unknown, fallback: string) => fallback,
  isAuthExpiredError: () => false,
}));

jest.mock('../utils/authRedirect', () => ({
  buildLoginUrlFromWindow: () => '/login',
}));

jest.mock('../utils/nonBlockingError', () => ({
  reportNonBlockingError: jest.fn(),
}));

const { useCheckoutCartBootstrap } = require('./useCheckoutCartBootstrap') as typeof import('./useCheckoutCartBootstrap');
const { createApiAbortController: mockCreateApiAbortController } = require('../api');
const {
  getGuestCartItems: mockGetGuestCartItems,
  reconcileGuestCartWithProducts: mockReconcileGuestCartWithProducts,
} = require('../utils/guestCart');
const {
  hasAuthenticatedCartSession: mockHasAuthenticatedCartSession,
  readCheckoutCartItemIds: mockReadCheckoutCartItemIds,
  syncCheckoutCartItemIds: mockSyncCheckoutCartItemIds,
} = require('../utils/cartSession');
const { readCheckoutGuestDraftFields: mockReadCheckoutGuestDraftFields } = require('../utils/checkoutHelpers');

const flushMicrotasks = async () => {
  await act(async () => {
    for (let index = 0; index < 6; index += 1) {
      await Promise.resolve();
    }
  });
};

describe('useCheckoutCartBootstrap guest cart reconciliation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockCreateApiAbortController as jest.Mock).mockImplementation(() => new AbortController());
    (mockHasAuthenticatedCartSession as jest.Mock).mockReturnValue(false);
    (mockReadCheckoutCartItemIds as jest.Mock).mockReturnValue([]);
    (mockReadCheckoutGuestDraftFields as jest.Mock).mockReturnValue(null);
  });

  it('reconciles guest cart items asynchronously and filters newly unavailable items', async () => {
    const initialItems: CartItem[] = [
      { id: -1, productId: 10, quantity: 1, productName: 'Bowl', imageUrl: '', price: 20, stock: 5, productStatus: 'ACTIVE' },
      { id: -2, productId: 11, quantity: 1, productName: 'Toy', imageUrl: '', price: 15, stock: 3, productStatus: 'ACTIVE' },
    ];
    const reconciledItems: CartItem[] = [
      { ...initialItems[0], price: 22, stock: 4 },
      { ...initialItems[1], productStatus: 'INACTIVE', stock: 0 },
    ];
    let resolveReconcile: (items: CartItem[]) => void = () => undefined;
    (mockGetGuestCartItems as jest.Mock).mockReturnValue(initialItems);
    (mockReconcileGuestCartWithProducts as jest.Mock).mockImplementation(() => new Promise<CartItem[]>((resolve) => {
      resolveReconcile = resolve;
    }));

    const setCartItems = jest.fn();
    const showCheckoutMessage = jest.fn();
    const noop = jest.fn();

    const Harness: React.FC = () => {
      const mountedRef = useRef(true);
      useCheckoutCartBootstrap({
        checkoutReloadKey: 0,
        form: { setFieldsValue: noop } as never,
        language: 'en',
        mountedRef,
        mergeCheckoutFormSnapshot: noop,
        navigate: noop,
        setCartItems,
        setAddresses: noop,
        setAddressLoadFailed: noop,
        setCartLoadError: noop,
        setLoading: noop,
        setSelectedAddressId: noop,
        setSelectedUserCouponId: noop,
        setCouponQuote: noop,
        setCouponQuoteErrorMessage: noop,
        setCouponSelectionErrorMessage: noop,
        setFormHydrationRevision: noop,
        showCheckoutMessage,
        t: ((key: string) => key) as never,
      });
      return null;
    };

    render(<Harness />);
    await flushMicrotasks();

    expect(setCartItems).toHaveBeenCalledWith(initialItems);
    expect(mockReconcileGuestCartWithProducts).toHaveBeenCalledTimes(1);

    resolveReconcile(reconciledItems);
    await flushMicrotasks();

    expect(setCartItems).toHaveBeenLastCalledWith([reconciledItems[0]]);
    expect(showCheckoutMessage).toHaveBeenCalledWith('warning', 'pages.checkout.unavailableSelected');
    expect(mockSyncCheckoutCartItemIds).toHaveBeenCalledWith([reconciledItems[0]]);
  });

  it('aborts guest reconciliation on unmount without updating state', async () => {
    const initialItems: CartItem[] = [
      { id: -1, productId: 10, quantity: 1, productName: 'Bowl', imageUrl: '', price: 20, stock: 5, productStatus: 'ACTIVE' },
    ];
    let capturedSignal: AbortSignal | undefined;
    let resolveReconcile: (items: CartItem[]) => void = () => undefined;
    (mockGetGuestCartItems as jest.Mock).mockReturnValue(initialItems);
    (mockReconcileGuestCartWithProducts as jest.Mock).mockImplementation((opts?: { signal?: AbortSignal }) => {
      capturedSignal = opts?.signal;
      return new Promise<CartItem[]>((resolve) => {
        resolveReconcile = resolve;
      });
    });

    const setCartItems = jest.fn();
    const noop = jest.fn();
    const Harness: React.FC = () => {
      const mountedRef = useRef(true);
      useCheckoutCartBootstrap({
        checkoutReloadKey: 0,
        form: { setFieldsValue: noop } as never,
        language: 'en',
        mountedRef,
        mergeCheckoutFormSnapshot: noop,
        navigate: noop,
        setCartItems,
        setAddresses: noop,
        setAddressLoadFailed: noop,
        setCartLoadError: noop,
        setLoading: noop,
        setSelectedAddressId: noop,
        setSelectedUserCouponId: noop,
        setCouponQuote: noop,
        setCouponQuoteErrorMessage: noop,
        setCouponSelectionErrorMessage: noop,
        setFormHydrationRevision: noop,
        showCheckoutMessage: noop,
        t: ((key: string) => key) as never,
      });
      return null;
    };

    const view = render(<Harness />);
    await flushMicrotasks();
    setCartItems.mockClear();

    view.unmount();
    expect(capturedSignal?.aborted).toBe(true);

    resolveReconcile([{ ...initialItems[0], price: 99 }]);
    await flushMicrotasks();
    expect(setCartItems).not.toHaveBeenCalled();
  });

  it('recovers authenticated checkout when stale pre-login guest selection ids match zero server items', async () => {
    const { addressApi, cartApi } = require('../api');
    const serverItems: CartItem[] = [
      { id: 42, productId: 10, quantity: 2, productName: 'Bowl', imageUrl: '', price: 20, stock: 5, productStatus: 'ACTIVE' },
    ];
    (mockHasAuthenticatedCartSession as jest.Mock).mockReturnValue(true);
    (mockReadCheckoutCartItemIds as jest.Mock).mockReturnValue([-9001]);
    (cartApi.getItems as jest.Mock).mockResolvedValue({ data: serverItems });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });

    const setCartItems = jest.fn();
    const showCheckoutMessage = jest.fn();
    const noop = jest.fn();

    const Harness: React.FC = () => {
      const mountedRef = useRef(true);
      useCheckoutCartBootstrap({
        checkoutReloadKey: 0,
        form: { setFieldsValue: noop } as never,
        language: 'en',
        mountedRef,
        mergeCheckoutFormSnapshot: noop,
        navigate: noop,
        setCartItems,
        setAddresses: noop,
        setAddressLoadFailed: noop,
        setCartLoadError: noop,
        setLoading: noop,
        setSelectedAddressId: noop,
        setSelectedUserCouponId: noop,
        setCouponQuote: noop,
        setCouponQuoteErrorMessage: noop,
        setCouponSelectionErrorMessage: noop,
        setFormHydrationRevision: noop,
        showCheckoutMessage,
        t: ((key: string) => key) as never,
      });
      return null;
    };

    render(<Harness />);
    await flushMicrotasks();

    expect(setCartItems).toHaveBeenCalledWith(serverItems);
    expect(mockSyncCheckoutCartItemIds).toHaveBeenCalledWith(serverItems);
    expect(showCheckoutMessage).not.toHaveBeenCalledWith('warning', 'pages.checkout.unavailableSelected');
  });
});
