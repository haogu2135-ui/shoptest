import { act, renderHook } from '@testing-library/react';
import { useCheckoutOrderActions } from './useCheckoutOrderActions';
import { cartApi, orderApi, paymentApi, productApi } from '../api';
import { addGuestCartItem } from '../utils/guestCart';
import { persistCheckoutPendingOrder, clearCheckoutPendingOrder } from '../utils/checkoutHelpers';
import { navigateToCommercialPaymentUrl } from '../utils/paymentRecovery';

jest.mock('../api', () => ({
  cartApi: { addItem: jest.fn(), getItems: jest.fn() },
  orderApi: { checkout: jest.fn(), cancelPending: jest.fn() },
  paymentApi: { create: jest.fn() },
  addressApi: {},
  productApi: { getByIds: jest.fn() },
  clearStoredAuthSession: jest.fn(),
  createApiAbortController: () => new AbortController(),
}));
jest.mock('../utils/cartSession', () => ({
  hasAuthenticatedCartSession: () => true,
  clearCheckoutCartItemIds: jest.fn(),
  syncCheckoutCartItemIds: () => true,
}));
jest.mock('../utils/domEvents', () => ({ dispatchDomEvent: jest.fn() }));
jest.mock('../utils/guestCart', () => ({ ...jest.requireActual('../utils/guestCart'), addGuestCartItem: jest.fn(), removeGuestCartItems: jest.fn() }));
jest.mock('../utils/paymentRecovery', () => ({ navigateToCommercialPaymentUrl: jest.fn() }));
jest.mock('../utils/checkoutHelpers', () => ({
  ...jest.requireActual('../utils/checkoutHelpers'),
  buildCheckoutShippingAddressLine: () => 'Test address',
  buildCheckoutRecipientPayload: () => ({ recipientName: 'Alex', recipientPhone: '5512345678' }),
  getOrCreateCheckoutIdempotencyKey: () => 'test-key',
  resolveCheckoutCartSubmitGuard: () => null,
  resolveCheckoutContactSubmitGuard: () => null,
  persistCheckoutPendingOrder: jest.fn(),
  clearCheckoutPendingOrder: jest.fn(),
  clearCheckoutIdempotencyKey: jest.fn(),
}));

const makeParams = () => ({
  expectedTotalAmount: 10, onTotalChanged: jest.fn(),
  addresses: [], cartItems: [{ id: 1, productId: 2, quantity: 1, productName: 'Food', price: 10, imageUrl: '', stock: 5 }],
  checkoutCartItemName: () => 'Food', getCheckoutRegionValue: () => [], getCheckoutTextValue: () => '',
  closeCheckoutRegionCascader: jest.fn(), createdOrder: null, language: 'en', mountedRef: { current: true },
  navigate: jest.fn(), payment: null, paymentCreateRequestSeqRef: { current: 0 }, paymentMethodsAvailable: true,
  paymentMethodDetails: [{ value: 'STRIPE' }], paymentRetryingRef: { current: false }, paymentSimulatingRef: { current: false },
  pendingPaymentMethod: 'STRIPE', requiresBackendShippingQuote: false, selectedAddressId: 'new', selectedSavedAddress: null,
  selectedSavedAddressDetail: '', selectedSavedAddressPostalCode: '', selectedSavedAddressRegion: [], selectedUserCouponId: null,
  setAddresses: jest.fn(), setCancelingPayment: jest.fn(), setCartItems: jest.fn(), setCouponQuote: jest.fn(),
  setCreatedOrder: jest.fn(), setGuestPaymentEmail: jest.fn(), setPaying: jest.fn(), setPayment: jest.fn(),
  setPaymentCreateError: jest.fn(), setPendingPaymentMethod: jest.fn(), setRollbackConfirmOpen: jest.fn(),
  setSelectedAddressId: jest.fn(), setSelectedUserCouponId: jest.fn(), setSimulatingPayment: jest.fn(),
  setSubmitting: jest.fn(), setCheckoutValidationAnnouncement: jest.fn(), shippingQuoteReady: true,
  shippingQuoteUnavailable: false, showCheckoutMessage: jest.fn(), submittedCartItemsRef: { current: [] },
  submittingRef: { current: false }, t: (key: string) => key, readGuestCartSnapshot: () => [],
} as unknown as Parameters<typeof useCheckoutOrderActions>[0]);

const deferred = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((finish) => { resolve = finish; });
  return { promise, resolve };
};

beforeEach(() => jest.clearAllMocks());

test('does not double a submitted guest line that survived a failed storage cleanup', async () => {
  const params = makeParams();
  params.createdOrder = { id: 42, orderNo: 'SO-42', status: 'PENDING_PAYMENT' } as NonNullable<typeof params.createdOrder>;
  params.guestPaymentEmail = 'guest@example.com';
  params.submittedCartAuthenticated = false;
  const line = { ...params.cartItems[0], quantity: 2, selectedSpecs: 'Size=M' };
  params.submittedCartItemsRef.current = [line];
  params.readGuestCartSnapshot = () => [{ ...line }];
  (productApi.getByIds as jest.Mock).mockResolvedValueOnce({ data: [{ id: line.productId, stock: 8, price: 10 }] });
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await act(async () => result.current.handleRollbackConfirm());
  expect(orderApi.cancelPending).toHaveBeenCalledWith(42, 'guest@example.com', 'SO-42');
  expect(addGuestCartItem).not.toHaveBeenCalled();
  expect(cartApi.addItem).not.toHaveBeenCalled();
  expect(params.showCheckoutMessage).toHaveBeenCalledWith('success', 'pages.checkout.rollbackPaymentSuccess');
});

test('does not restore a partial catalog when the second request fails', async () => {
  const params = makeParams();
  params.createdOrder = { id: 42, status: 'PENDING_PAYMENT' } as NonNullable<typeof params.createdOrder>;
  params.submittedCartAuthenticated = false;
  params.submittedCartItemsRef.current = Array.from({ length: 41 }, (_, i) => ({ ...params.cartItems[0], id: i + 1, productId: i + 1 }));
  (productApi.getByIds as jest.Mock).mockResolvedValueOnce({ data: [{ id: 1, stock: 8, price: 10 }] })
    .mockRejectedValueOnce(new Error('catalog offline'));
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await act(async () => result.current.handleRollbackConfirm());
  expect(productApi.getByIds).toHaveBeenLastCalledWith([41], expect.objectContaining({ bypassCache: true }));
  expect(addGuestCartItem).not.toHaveBeenCalled();
  expect(params.showCheckoutMessage).toHaveBeenCalledWith('warning', 'pages.checkout.rollbackRestoreIncomplete');
});

test('never restores unrelated current cart items for an order without a snapshot', async () => {
  const params = makeParams();
  params.createdOrder = { id: 42, status: 'PENDING_PAYMENT' } as NonNullable<typeof params.createdOrder>;
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await act(async () => result.current.handleRollbackConfirm());
  expect(cartApi.addItem).not.toHaveBeenCalled();
  expect(params.showCheckoutMessage).toHaveBeenCalledWith('warning', 'pages.checkout.rollbackRestoreIncomplete');
});

test('does not repeat cancellation or payment during rollback and reports partial restoration correctly', async () => {
  const request = deferred();
  (orderApi.cancelPending as jest.Mock).mockReturnValueOnce(request.promise);
  (cartApi.addItem as jest.Mock).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('stock changed'));
  const params = makeParams();
  params.createdOrder = { id: 42, status: 'PENDING_PAYMENT' } as NonNullable<typeof params.createdOrder>;
  params.submittedCartItemsRef.current = [...params.cartItems, { ...params.cartItems[0], productId: 3 }];
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await act(async () => {
    const first = result.current.handleRollbackConfirm();
    await result.current.handleRollbackConfirm();
    await result.current.retryCreatePayment();
    request.resolve({});
    await first;
  });
  expect(orderApi.cancelPending).toHaveBeenCalledTimes(1);
  expect(paymentApi.create).not.toHaveBeenCalled();
  expect(cartApi.addItem).toHaveBeenCalledTimes(2);
  expect(clearCheckoutPendingOrder).toHaveBeenCalledTimes(1);
  expect(params.showCheckoutMessage).toHaveBeenCalledWith('warning', 'pages.checkout.rollbackRestoreIncomplete');
  expect(params.navigate).toHaveBeenCalledWith('/cart', { replace: true });
});

test('retains an order completed after checkout unmounts without initiating payment', async () => {
  const request = deferred();
  (orderApi.checkout as jest.Mock).mockReturnValueOnce(request.promise);
  const params = makeParams();
  const { result, unmount } = renderHook(() => useCheckoutOrderActions(params));
  let submission!: Promise<void>;
  act(() => { submission = result.current.handleSubmit({ paymentMethod: 'STRIPE' }); });
  params.mountedRef.current = false;
  unmount();
  await act(async () => { request.resolve({ data: { id: 99, orderNo: 'SO-99' } }); await submission; });
  expect(persistCheckoutPendingOrder).toHaveBeenCalledWith(expect.objectContaining({ id: 99 }), 'STRIPE', undefined, expect.any(Array), true);
  expect(paymentApi.create).not.toHaveBeenCalled();
  expect(params.setCreatedOrder).not.toHaveBeenCalled();
});

test('blocks an automatic payment when a replay returns an order at a different price', async () => {
  const order = { id: 99, orderNo: 'SO-99', totalAmount: 11, status: 'PENDING_PAYMENT' };
  (orderApi.checkout as jest.Mock).mockResolvedValueOnce({ data: order });
  const params = makeParams();
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await act(async () => result.current.handleSubmit({ paymentMethod: 'STRIPE' }));
  expect(params.setCreatedOrder).toHaveBeenCalledWith(order);
  expect(params.setPaymentCreateError).toHaveBeenCalledWith('pages.checkout.reviewOrderTotal');
  expect(persistCheckoutPendingOrder).toHaveBeenCalledWith(order, 'STRIPE', undefined, expect.any(Array), true);
  expect(paymentApi.create).not.toHaveBeenCalled();
  expect(params.onTotalChanged).not.toHaveBeenCalled();
});

test('a member repricing conflict preserves the cart and supports a new zero total', async () => {
  (orderApi.checkout as jest.Mock).mockRejectedValueOnce({ response: { status: 409,
    data: { code: 'CHECKOUT_TOTAL_CHANGED', currentTotalAmount: 0 } } });
  const params = makeParams();
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await act(async () => result.current.handleSubmit({ paymentMethod: 'STRIPE' }));
  expect(params.onTotalChanged).toHaveBeenCalledWith(10, 0);
  expect(params.setCreatedOrder).not.toHaveBeenCalled();
  expect(params.setCartItems).not.toHaveBeenCalled();
  expect(paymentApi.create).not.toHaveBeenCalled();
});

test('does not redirect or discard recovery when payment returns after unmount', async () => {
  const request = deferred();
  (orderApi.checkout as jest.Mock).mockResolvedValueOnce({ data: { id: 99, orderNo: 'SO-99', totalAmount: 10, status: 'PENDING_PAYMENT' } });
  (paymentApi.create as jest.Mock).mockReturnValueOnce(request.promise);
  const params = makeParams();
  const { result, unmount } = renderHook(() => useCheckoutOrderActions(params));
  let submission!: Promise<void>;
  await act(async () => { submission = result.current.handleSubmit({ paymentMethod: 'STRIPE' }); await Promise.resolve(); });
  expect(paymentApi.create).toHaveBeenCalled();
  params.mountedRef.current = false;
  unmount();
  await act(async () => { request.resolve({ data: { paymentUrl: 'https://pay.example/checkout' } }); await submission; });
  expect(navigateToCommercialPaymentUrl).not.toHaveBeenCalled();
  expect(clearCheckoutPendingOrder).not.toHaveBeenCalled();
  expect(params.setPayment).not.toHaveBeenCalled();
});

test('adds only the suggested line to the prior checkout selection and passes the lifecycle signal', async () => {
  (cartApi.addItem as jest.Mock).mockResolvedValueOnce({});
  const params = makeParams();
  const added = { ...params.cartItems[0], id: 5, productId: 4 };
  const unrelated = { ...params.cartItems[0], id: 8, productId: 9 };
  (cartApi.getItems as jest.Mock).mockResolvedValueOnce({ data: [...params.cartItems, unrelated, added] });
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await act(async () => { await result.current.addSuggestedProduct({ id: 4 } as Parameters<typeof result.current.addSuggestedProduct>[0]); });
  const options = (cartApi.addItem as jest.Mock).mock.calls[0][4];
  expect(options.signal).toBeInstanceOf(AbortSignal);
  expect(cartApi.getItems).toHaveBeenCalledWith(0, { signal: options.signal });
  expect(params.setCartItems).toHaveBeenCalledWith([...params.cartItems, added]);
});

test('expired member add-on sessions never write the guest cart', async () => {
  const params = makeParams();
  const expired = { response: { status: 401 } };
  (cartApi.addItem as jest.Mock).mockRejectedValueOnce(expired);
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await expect(result.current.addSuggestedProduct({ id: 4 } as never)).rejects.toBe(expired);
  expect(addGuestCartItem).not.toHaveBeenCalled();
  expect(params.navigate).toHaveBeenCalledWith(expect.stringContaining('/login'), { replace: true });
});

test('prevents checkout during an add-on request and sends merged lines for review', async () => {
  const params = makeParams();
  const request = deferred();
  (cartApi.addItem as jest.Mock).mockReturnValueOnce(request.promise);
  const merged = { ...params.cartItems[0], id: 5, productId: 4, quantity: 2 };
  (cartApi.getItems as jest.Mock).mockResolvedValueOnce({ data: [...params.cartItems, merged] });
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  const pending = result.current.addSuggestedProduct({ id: 4 } as never);
  await result.current.handleSubmit({ paymentMethod: 'STRIPE' });
  expect(orderApi.checkout).not.toHaveBeenCalled();
  request.resolve({});
  await expect(pending).rejects.toThrow('pages.cart.reviewAddedItems');
  expect(params.navigate).toHaveBeenCalledWith('/cart');
  expect(params.setCartItems).not.toHaveBeenCalled();
});

test('rejects 81 checkout lines before API normalization can trim them', async () => {
  const params = makeParams();
  params.cartItems = Array.from({ length: 81 }, (_, i) => ({ ...params.cartItems[0], id: i + 1 }));
  const { result } = renderHook(() => useCheckoutOrderActions(params));
  await result.current.handleSubmit({ paymentMethod: 'STRIPE' });
  expect(params.showCheckoutMessage).toHaveBeenCalledWith('error', 'pages.cart.checkoutLineLimit');
  expect(orderApi.checkout).not.toHaveBeenCalled();
});
