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
    const setLoading = jest.fn();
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
        setLoading,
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

    expect(setCartItems).toHaveBeenLastCalledWith([]);
    expect(setLoading).toHaveBeenLastCalledWith(true);
    expect(mockReconcileGuestCartWithProducts).toHaveBeenCalledWith(expect.objectContaining({ bypassCache: true }));
    expect(mockReconcileGuestCartWithProducts).toHaveBeenCalledTimes(1);

    resolveReconcile(reconciledItems);
    await flushMicrotasks();

    expect(setCartItems).toHaveBeenLastCalledWith([reconciledItems[0]]);
    expect(setLoading).toHaveBeenLastCalledWith(false);
    expect(showCheckoutMessage).toHaveBeenCalledWith('warning', 'pages.checkout.unavailableSelected');
    expect(mockSyncCheckoutCartItemIds).toHaveBeenCalledWith([reconciledItems[0]]);
  });

  it('blocks stale checkout, retries and ignores guest lines added during the refresh', async () => {
    const line = { id: -1, productId: 10, quantity: 3, price: 50, stock: 5, selectedSpecs: '{"_purchaseMode":"bundle"}' };
    const refreshed = { ...line, quantity: 2, price: 60, stock: 2 };
    mockGetGuestCartItems.mockReturnValue([line]);
    mockReconcileGuestCartWithProducts.mockRejectedValueOnce(new Error('503'))
      .mockResolvedValueOnce([refreshed, { ...line, id: -2, productId: 20 }])
      .mockResolvedValueOnce([{ ...line, productId: 99 }])
      .mockResolvedValueOnce([{ ...line, selectedSpecs: undefined }]);
    const noop = jest.fn();
    const setCartItems = jest.fn();
    const setCartLoadError = jest.fn();
    const setLoading = jest.fn();
    const showCheckoutMessage = jest.fn();
    const Harness = ({ attempt }: { attempt: number }) => {
      useCheckoutCartBootstrap({
        checkoutReloadKey: attempt, form: { setFieldsValue: noop } as never, language: 'en',
        mountedRef: useRef(true), mergeCheckoutFormSnapshot: noop, navigate: noop,
        setCartItems, setCartLoadError, setLoading, showCheckoutMessage,
        setAddresses: noop, setAddressLoadFailed: noop, setSelectedAddressId: noop,
        setSelectedUserCouponId: noop, setCouponQuote: noop, setCouponQuoteErrorMessage: noop,
        setCouponSelectionErrorMessage: noop, setFormHydrationRevision: noop, t: key => key,
      });
      return null;
    };
    const view = render(<Harness attempt={0} />);
    await flushMicrotasks();
    expect(setCartItems).toHaveBeenLastCalledWith([]);
    expect(setCartLoadError).toHaveBeenLastCalledWith('pages.checkout.cartVerificationFailed');
    expect(setLoading).toHaveBeenLastCalledWith(false);
    expect(mockSyncCheckoutCartItemIds).not.toHaveBeenCalled();
    view.rerender(<Harness attempt={1} />);
    await flushMicrotasks();
    expect(setCartLoadError).toHaveBeenLastCalledWith(null);
    expect(setCartItems).toHaveBeenLastCalledWith([refreshed]);
    expect(showCheckoutMessage).toHaveBeenCalledWith('warning', 'pages.checkout.cartUpdated');
    for (const attempt of [2, 3]) {
      view.rerender(<Harness attempt={attempt} />);
      await flushMicrotasks();
      expect(setCartLoadError).toHaveBeenLastCalledWith('pages.cart.selectionInvalid');
      expect(setCartItems).toHaveBeenLastCalledWith([]);
    }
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

  it('never replaces a stale checkout selection with unrelated server items, even on reload', async () => {
    const { addressApi, cartApi } = require('../api');
    const serverItems: CartItem[] = [
      { id: 42, productId: 10, quantity: 2, productName: 'Bowl', imageUrl: '', price: 20, stock: 5, productStatus: 'ACTIVE' },
    ];
    (mockHasAuthenticatedCartSession as jest.Mock).mockReturnValue(true);
    (mockReadCheckoutCartItemIds as jest.Mock).mockReturnValue([9001]);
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

    expect(setCartItems).toHaveBeenLastCalledWith([]);
    expect(mockSyncCheckoutCartItemIds).not.toHaveBeenCalled();
    expect(showCheckoutMessage).toHaveBeenCalledWith('warning', 'pages.checkout.unavailableSelected');
  });
});
