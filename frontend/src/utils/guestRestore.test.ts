import { productApi } from '../api';
import { addGuestCartItem, getGuestCartItems, loadGuestCartProducts } from './guestCart';
import { buildGuestRestoreCartLine, restoreGuestCartLine } from './checkoutHelpers';
import type { ProductPublic } from '../types';

jest.mock('../api', () => ({ productApi: { getByIds: jest.fn() } }));

const selectedSpecs = JSON.stringify({ Size: 'M', _variantSku: 'M1', _purchaseMode: 'bundle' });
const line = { id: 11, productId: 1, quantity: 3, price: 20, imageUrl: '', productName: 'Old', selectedSpecs };
const product: ProductPublic = {
  id: 1, name: 'Current', price: 22, stock: 40,
  description: 'Current product', categoryId: 1, imageUrl: '',
  variants: [{ sku: 'M1', options: { Size: 'M' }, price: 24, stock: 8 }],
  bundle: { enabled: true, price: 42, stockUnits: 3, items: [{ name: 'A', quantity: 3 }] },
};

beforeEach(() => localStorage.clear());

test('reports only new complete packs of the selected variant after merging', () => {
  addGuestCartItem({ ...product, name: 'Old' }, 1, selectedSpecs);
  const result = restoreGuestCartLine(buildGuestRestoreCartLine(line, product, 'Old'));
  expect(result?.addedQty).toBe(1);
  expect(getGuestCartItems()).toMatchObject([{ quantity: 2, stock: 2, price: 42, productName: 'Current' }]);
});

test.each([undefined, { ...product, bundle: undefined }, { ...product, variants: [] },
  { ...product, variants: [{ ...product.variants![0], sku: 'M2' }] },
  { ...product, variants: [{ ...product.variants![0], stock: 2 }] },
])('does not substitute base items for unavailable selections (%#)', live => {
  expect(restoreGuestCartLine(buildGuestRestoreCartLine(line, live, 'Old'))).toBeNull();
  expect(getGuestCartItems()).toEqual([]);
});

test('does not restore plain items using a missing or zero live price', () => {
  const plain = { ...line, selectedSpecs: undefined };
  for (const live of [undefined, { ...product, variants: [], price: 0 }]) {
    expect(restoreGuestCartLine(buildGuestRestoreCartLine(plain, live, 'Old'))).toBeNull();
  }
  expect(getGuestCartItems()).toEqual([]);
});

test('fetches 80 unique products in two fresh batches', async () => {
  const ids = Array.from({ length: 80 }, (_, i) => i + 1);
  (productApi.getByIds as jest.Mock).mockImplementation((batch: number[]) => ({ data: batch.map(id => ({ id, stock: 4, price: 9 })) }));
  const live = await loadGuestCartProducts([...ids, 1], { bypassCache: true });
  expect(live.size).toBe(80);
  expect(productApi.getByIds).toHaveBeenCalledTimes(2);
  expect(productApi.getByIds).toHaveBeenLastCalledWith(ids.slice(40), expect.objectContaining({ bypassCache: true }));
});
