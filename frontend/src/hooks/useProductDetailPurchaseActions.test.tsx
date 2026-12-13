import { renderHook } from '@testing-library/react';
import { cartApi } from '../api';
import { addGuestCartItem, getGuestCartItems } from '../utils/guestCart';
import { readCheckoutCartItemIds } from '../utils/cartSession';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { useProductDetailPurchaseActions } from './useProductDetailPurchaseActions';

jest.mock('../api', () => ({
  cartApi: { addItem: jest.fn(), getItems: jest.fn() },
  createApiAbortController: () => new AbortController(),
}));
jest.mock('../utils/accessibleMessage', () => ({ announceAccessibleMessage: jest.fn() }));

const product = { id: 42, name: 'Carrier', stock: 5, price: 20, imageUrl: '/uploads/carrier.jpg', categoryId: 1, description: '' };
const setup = (overrides: Partial<Parameters<typeof useProductDetailPurchaseActions>[0]> = {}) => {
  const navigate = jest.fn();
  const { result } = renderHook(() => useProductDetailPurchaseActions({
    id: '42', product, quantity: 2, selectedStock: 5, optionGroupsLength: 0, selectedSpecsPayload: '{}',
    selectedVariant: null, bundleInfo: null, purchaseMode: 'once', language: 'en', navigate,
    purchaseSubmitting: null, setPurchaseSubmitting: jest.fn(), t: key => key, validateOptions: () => true,
    ...overrides,
  }));
  return { navigate, actions: result.current };
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  jest.clearAllMocks();
});

it.each(['handleAddToCart', 'handleBuyNow'] as const)('does not partially add guest quantities via %s', async action => {
  addGuestCartItem(product, 4);
  const { actions, navigate } = setup();
  await actions[action]();
  expect(getGuestCartItems()[0].quantity).toBe(4);
  expect(navigate).not.toHaveBeenCalled();
  expect(announceAccessibleMessage).toHaveBeenCalledWith('messages.guestCartAddFailed', 'error');
});

it('persists the newly created guest line alone when there are unrelated cart items', async () => {
  addGuestCartItem({ ...product, id: 41 }, 3);
  const { actions, navigate } = setup();
  await actions.handleBuyNow();
  const line = getGuestCartItems().find(item => item.productId === 42)!;
  expect(line.id).toBeLessThan(0);
  expect(readCheckoutCartItemIds()).toEqual([line.id]);
  expect(navigate).toHaveBeenCalledWith('/checkout');
});

it('requires review instead of buying existing guest quantities', async () => {
  addGuestCartItem(product, 1);
  const { actions, navigate } = setup();
  await actions.handleBuyNow();
  expect(getGuestCartItems()[0].quantity).toBe(3);
  expect(navigate).toHaveBeenCalledWith('/cart');
  expect(readCheckoutCartItemIds()).toEqual([]);
});

it('selects only the matching member bundle after the server canonicalizes its description', async () => {
  localStorage.setItem('token', 'member');
  const specs = { Size: 'M', _variantSku: 'M1', _purchaseMode: 'bundle', _bundleItems: 'Carrier x2' };
  const row = { productId: 42, quantity: 2, id: 12 };
  (cartApi.getItems as jest.Mock).mockResolvedValueOnce({ data: [
    { ...row, selectedSpecs: JSON.stringify({ ...specs, _bundleItems: '[{"name":"Carrier","quantity":2}]' }) },
    { ...row, id: 13, selectedSpecs: JSON.stringify({ ...specs, Size: 'L', _variantSku: 'L1' }) },
  ] });
  const { actions, navigate } = setup({ purchaseMode: 'bundle', bundleInfo: { price: 34 }, selectedSpecsPayload: JSON.stringify(specs) });
  await actions.handleBuyNow();
  expect(readCheckoutCartItemIds()).toEqual([12]);
  expect(navigate).toHaveBeenCalledWith('/checkout');
});

it('does not repeat a successful add when the follow-up read fails', async () => {
  localStorage.setItem('token', 'member');
  (cartApi.getItems as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  const { actions, navigate } = setup();
  await actions.handleBuyNow();
  expect(cartApi.addItem).toHaveBeenCalledTimes(1);
  expect(navigate).toHaveBeenCalledWith('/cart');
});
