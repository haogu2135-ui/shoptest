import {
  addGuestCartItem,
  clearGuestCart,
  getGuestCartItems,
  reconcileGuestCartWithProducts,
  removeGuestCartItem,
  removeGuestCartItems,
  updateGuestCartQuantity,
} from './guestCart';
import { productApi } from '../api';
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../api', () => ({
  productApi: {
    getByIds: jest.fn(),
  },
}));

describe('guestCart', () => {
  const originalSetItem = Storage.prototype.setItem;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    Storage.prototype.setItem = originalSetItem;
    jest.restoreAllMocks();
  });

  it('clamps added guest cart quantities to available stock', () => {
    addGuestCartItem({ id: 1, name: 'Harness', price: 20, stock: 3 }, 2);
    addGuestCartItem({ id: 1, name: 'Harness', price: 20, stock: 3 }, 5);

    expect(getGuestCartItems()[0].quantity).toBe(3);
  });

  it('updates existing guest cart rows by replacing rather than mutating them in place', () => {
    const source = readFileSync(join(__dirname, 'guestCart.ts'), 'utf8');

    expect(source).toContain('const updatedExisting: CartItem = {');
    expect(source).not.toContain('existing.quantity =');
    expect(source).not.toContain('existing.price =');
    expect(source).not.toContain('existing.stock =');
  });

  it('keeps guest cart product inputs typed without broad any escapes', () => {
    const source = readFileSync(join(__dirname, 'guestCart.ts'), 'utf8');

    expect(source).toContain('type GuestCartProductInput =');
    expect(source).toContain('const isRecord = (value: unknown)');
    expect(source).not.toContain('ProductPublic | any');
    expect(source).not.toContain('Partial<ProductPublic> | any');
    expect(source).not.toContain(': any');
    expect(source).not.toContain('as any');
  });

  it('does not mutate the source product when creating guest cart rows', () => {
    const sourceProduct = Object.freeze({
      id: 8,
      name: 'Stable Bowl',
      price: 16,
      effectivePrice: 14,
      stock: 5,
      freeShipping: true,
      freeShippingThreshold: 20,
    });

    const addedItem = addGuestCartItem(sourceProduct, 2);

    expect(addedItem).toEqual(expect.objectContaining({
      productId: 8,
      quantity: 2,
      price: 14,
      freeShipping: true,
      freeShippingThreshold: 20,
    }));
    expect(sourceProduct).toStrictEqual({
      id: 8,
      name: 'Stable Bowl',
      price: 16,
      effectivePrice: 14,
      stock: 5,
      freeShipping: true,
      freeShippingThreshold: 20,
    });
  });

  it('normalizes invalid quantity updates', () => {
    const item = addGuestCartItem({ id: 2, name: 'Treats', price: 8, stock: 10 }, 1);
    if (!item) {
      throw new Error('Expected guest cart item to be created');
    }

    updateGuestCartQuantity(item.id, Number.NaN);
    expect(getGuestCartItems()[0].quantity).toBe(1);

    updateGuestCartQuantity(item.id, -4);
    expect(getGuestCartItems()[0].quantity).toBe(1);
  });

  it('caps guest cart quantities without a stock snapshot', () => {
    addGuestCartItem({ id: 3, name: 'Toy', price: 12 }, 500);

    expect(getGuestCartItems()[0].quantity).toBe(99);
  });

  it('persists product free-shipping policy snapshots for guest cart pricing hints', () => {
    addGuestCartItem({ id: 7, name: 'Free Mat', price: 28, stock: 6, freeShipping: true, freeShippingThreshold: 25 }, 1);

    expect(getGuestCartItems()[0]).toEqual(expect.objectContaining({
      freeShipping: true,
      freeShippingThreshold: 25,
    }));
  });

  it('clears guest cart data', () => {
    addGuestCartItem({ id: 4, name: 'Bowl', price: 10, stock: 2 }, 1);
    clearGuestCart();

    expect(getGuestCartItems()).toEqual([]);
  });

  it('does not crash when guest cart persistence is unavailable', () => {
    Storage.prototype.setItem = jest.fn(() => {
      throw new Error('storage unavailable');
    });
    const listener = jest.fn();
    window.addEventListener('shop:cart-updated', listener);

    expect(addGuestCartItem({ id: 5, name: 'Mat', price: 18, stock: 1 }, 1)).toBeNull();
    expect(getGuestCartItems()).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    window.removeEventListener('shop:cart-updated', listener);
  });

  it('never reports an uncommitted quantity or removal as the new snapshot', () => {
    const product = { id: 5, name: 'Mat', price: 18, stock: 4 };
    const item = addGuestCartItem(product, 2)!;
    Storage.prototype.setItem = jest.fn(() => { throw new Error('quota'); });
    expect(updateGuestCartQuantity(item.id, 4)).toBeNull();
    expect(removeGuestCartItem(item.id)).toBeNull();
    expect(removeGuestCartItems([item.id])).toBeNull();
    expect(addGuestCartItem(product, 1)).toBeNull();
    expect(getGuestCartItems()).toMatchObject([{ id: item.id, quantity: 2 }]);
    Storage.prototype.setItem = originalSetItem;
    expect(updateGuestCartQuantity(item.id, 4)).toMatchObject([{ quantity: 4 }]);
    expect(removeGuestCartItem(item.id)).toEqual([]);
  });

  it('rejects sold-out and no-op adds and never partially moves saved quantities', () => {
    const product = { id: 5, name: 'Mat', price: 18, stock: 4 };
    expect(addGuestCartItem({ ...product, stock: 0 })).toBeNull();
    expect(addGuestCartItem(product, 3)).toMatchObject({ quantity: 3 });
    expect(addGuestCartItem(product, 2, undefined, 18, { requireFullQuantity: true })).toBeNull();
    expect(getGuestCartItems()[0].quantity).toBe(3);
    expect(addGuestCartItem(product)).toMatchObject({ quantity: 4 });
    expect(addGuestCartItem(product)).toBeNull();
    expect(addGuestCartItem({ ...product, stock: 1 })).toBeNull();
    expect(getGuestCartItems()[0].quantity).toBe(4);
  });

  it('drops corrupt stored cart rows and normalizes money fields', () => {
    localStorage.setItem('shop-guest-cart', JSON.stringify([
      { id: -1, productId: 10, quantity: 1.8, productName: ' Bowl ', price: 'Infinity', stock: 2.9 },
      { id: 'bad', productId: 11, quantity: 1, productName: 'Bad id', price: 5 },
      { id: -2, productId: 0, quantity: 1, productName: 'Bad product', price: 5 },
    ]));

    expect(getGuestCartItems()).toEqual([
      expect.objectContaining({
        id: -1,
        productId: 10,
        quantity: 1,
        productName: 'Bowl',
        price: 0,
        stock: 2,
      }),
    ]);
  });

  it('normalizes legacy nested product snapshots', () => {
    localStorage.setItem('shop-guest-cart', JSON.stringify([
      {
        id: 91,
        quantity: 2,
        product: {
          id: 501,
          name: ' Guest Bowl ',
          imageUrl: '/guest-bowl.png',
          price: 25,
          stock: 10,
          status: 'active',
          freeShipping: true,
          freeShippingThreshold: 20,
        },
      },
      {
        id: 92,
        quantity: 1,
        product: {
          id: 502,
          price: 12,
        },
      },
    ]));

    const normalizedItems = getGuestCartItems();
    expect(normalizedItems.some((item) => Object.prototype.hasOwnProperty.call(item, 'product'))).toBe(false);
    expect(normalizedItems).toEqual([
      expect.objectContaining({
        id: 91,
        productId: 501,
        quantity: 2,
        productName: 'Guest Bowl',
        imageUrl: '/guest-bowl.png',
        price: 25,
        stock: 10,
        productStatus: 'ACTIVE',
        freeShipping: true,
        freeShippingThreshold: 20,
      }),
      expect.objectContaining({
        id: 92,
        productId: 502,
        quantity: 1,
        productName: '',
        price: 12,
      }),
    ]);
    expect(JSON.parse(localStorage.getItem('shop-guest-cart') || '[]')).toEqual(normalizedItems);
    expect(localStorage.getItem('shop-guest-cart')).not.toContain('"product"');
  });

  it('removes only normalized numeric guest cart ids', () => {
    addGuestCartItem({ id: 6, name: 'Leash', price: 15, stock: 4 }, 1);

    removeGuestCartItems([Number.NaN, -123456]);

    expect(getGuestCartItems()).toHaveLength(1);
  });

  it('preserves complete long bundle specs when persisting a guest line', () => {
    const specs = JSON.stringify({ _purchaseMode: 'bundle', _bundleItems: 'Product x1, '.repeat(60) });
    addGuestCartItem({ id: 7, name: 'Kit', price: 50, stock: 2 }, 1, specs);
    expect(getGuestCartItems()[0].selectedSpecs).toBe(specs);
  });

  it('rejects malformed products before creating guest cart items', () => {
    const result = addGuestCartItem({ id: 1.5, name: 'Bad product', price: 12 }, 1);

    expect(result).toBeNull();
    expect(getGuestCartItems()).toEqual([]);
  });

  describe('reconcileGuestCartWithProducts', () => {
    beforeEach(() => {
      (productApi.getByIds as jest.Mock).mockReset();
    });

    it('keeps the selected language when refreshing prices and persisting guest items', async () => {
      addGuestCartItem({ id: 101, name: 'Set', price: 30, stock: 5 }, 1);
      (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [{
        id: 101, name: 'Set', price: 25, stock: 4, status: 'ACTIVE',
        localizedContent: { es: { name: 'Paquete' }, zh: { name: '\u5957\u88c5' } },
      }] });
      for (const [language, productName] of [['es', 'Paquete'], ['zh', '\u5957\u88c5'], ['en', 'Set']]) {
        localStorage.setItem('shop-language', language);
        await reconcileGuestCartWithProducts();
        expect(getGuestCartItems()).toMatchObject([{ productName, price: 25, stock: 4 }]);
      }
    });

    it('preserves stored lines if the catalog omits stock or price', async () => {
      addGuestCartItem({ id: 101, name: 'Set', price: 30, stock: 5 }, 2);
      const previous = getGuestCartItems();
      for (const product of [{ id: 101, price: 24 }, { id: 101, stock: 1 }, { id: 101, price: 24, stock: -1 }]) {
        (productApi.getByIds as jest.Mock).mockResolvedValueOnce({ data: [product] });
        await expect(reconcileGuestCartWithProducts()).rejects.toThrow('Invalid guest cart stock or price');
        expect(getGuestCartItems()).toEqual(previous);
      }
    });

    it('uses bundle pricing and counts only complete packs of the selected variant', async () => {
      addGuestCartItem({ id: 101, name: 'Set', price: 30, stock: 5 }, 2, '{"Size":"M","_purchaseMode":"bundle"}');
      (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [{
        id: 101, name: 'Set', price: 20, stock: 40, status: 'ACTIVE',
        bundle: { enabled: true, price: 42, stockUnits: 3, items: [{ name: 'A', quantity: 2 }] },
        variants: [{ options: { Size: 'M' }, price: 25, stock: 8 }],
      }] });
      expect(await reconcileGuestCartWithProducts()).toMatchObject([{ price: 42, stock: 2, quantity: 2 }]);
    });

    it('reconciles live base price, stock, free shipping, variant options, and missing/inactive products', async () => {
      addGuestCartItem({ id: 101, name: 'Old Kibble', price: 30, stock: 10 }, 4);
      addGuestCartItem(
        { id: 102, name: 'Dog Harness', price: 25, stock: 8 },
        2,
        JSON.stringify({ Size: 'M', Color: 'Red' }),
      );
      addGuestCartItem({ id: 103, name: 'Discontinued Toy', price: 15, stock: 5 }, 1);
      addGuestCartItem({ id: 104, name: 'Paused Bed', price: 45, stock: 5 }, 1);

      (productApi.getByIds as jest.Mock).mockResolvedValue({
        data: [
          {
            id: 101,
            name: 'Fresh Kibble',
            price: 35,
            effectivePrice: 28,
            stock: 3,
            status: 'ACTIVE',
            imageUrl: '/kibble-live.png',
            freeShipping: true,
            freeShippingThreshold: 20,
          },
          {
            id: 102,
            name: 'Dog Harness',
            price: 25,
            stock: 20,
            status: 'ACTIVE',
            imageUrl: '/harness-base.png',
            optionGroups: [
              { name: 'Size', values: ['S', 'M'] },
              { name: 'Color', values: ['Red', 'Blue'] },
            ],
            variants: [
              {
                sku: 'HRN-M-RED',
                options: { Size: 'M', Color: 'Red' },
                price: 32,
                stock: 5,
                imageUrl: '/uploads/harness-red.png',
              },
            ],
            freeShipping: false,
            freeShippingThreshold: 50,
          },
          {
            id: 104,
            name: 'Paused Bed',
            price: 45,
            stock: 5,
            status: 'INACTIVE',
            imageUrl: '/bed.png',
          },
        ],
      });

      const updatedEvents: CustomEvent[] = [];
      const listener = (event: Event) => {
        updatedEvents.push(event as CustomEvent);
      };
      window.addEventListener('shop:cart-updated', listener);

      const reconciled = await reconcileGuestCartWithProducts();
      window.removeEventListener('shop:cart-updated', listener);

      expect(productApi.getByIds).toHaveBeenCalledWith([101, 102, 103, 104], {
        signal: undefined,
        bypassCache: undefined,
      });
      expect(reconciled).toEqual([
        expect.objectContaining({
          productId: 101,
          productName: 'Fresh Kibble',
          imageUrl: '/kibble-live.png',
          price: 28,
          stock: 3,
          quantity: 3,
          productStatus: 'ACTIVE',
          freeShipping: true,
          freeShippingThreshold: 20,
        }),
        expect.objectContaining({
          productId: 102,
          imageUrl: '/uploads/harness-red.png',
          price: 32,
          stock: 5,
          quantity: 2,
          productStatus: 'ACTIVE',
          freeShipping: false,
          freeShippingThreshold: 50,
        }),
        expect.objectContaining({
          productId: 103,
          productStatus: 'INACTIVE',
          stock: 0,
        }),
        expect.objectContaining({
          productId: 104,
          productStatus: 'INACTIVE',
          stock: 0,
        }),
      ]);
      expect(getGuestCartItems()).toEqual(reconciled);
      expect(updatedEvents).toHaveLength(1);
      expect(updatedEvents[0].detail?.items).toEqual(reconciled);
    });

    it('marks items inactive when selected variant is no longer valid', async () => {
      addGuestCartItem(
        { id: 201, name: 'Collar', price: 18, stock: 5 },
        1,
        JSON.stringify({ Size: 'XL' }),
      );

      (productApi.getByIds as jest.Mock).mockResolvedValue({
        data: [
          {
            id: 201,
            name: 'Collar',
            price: 18,
            stock: 5,
            status: 'ACTIVE',
            optionGroups: [{ name: 'Size', values: ['S', 'M'] }],
            variants: [{ options: { Size: 'M' }, price: 18, stock: 5 }],
          },
        ],
      });

      const reconciled = await reconcileGuestCartWithProducts();
      expect(reconciled[0]).toEqual(expect.objectContaining({
        productId: 201,
        productStatus: 'INACTIVE',
        stock: 0,
      }));
    });

    it('does not rewrite storage or dispatch update events when catalog snapshots are already current', async () => {
      addGuestCartItem(
        { id: 301, name: 'Bowl', price: 20, stock: 5, imageUrl: '/bowl.png', freeShipping: true, freeShippingThreshold: 15 },
        2,
      );
      (productApi.getByIds as jest.Mock).mockResolvedValue({
        data: [
          {
            id: 301,
            name: 'Bowl',
            price: 20,
            effectivePrice: 20,
            stock: 5,
            status: 'ACTIVE',
            imageUrl: '/bowl.png',
            freeShipping: true,
            freeShippingThreshold: 15,
          },
        ],
      });

      const listener = jest.fn();
      window.addEventListener('shop:cart-updated', listener);
      await reconcileGuestCartWithProducts();
      window.removeEventListener('shop:cart-updated', listener);

      expect(listener).not.toHaveBeenCalled();
    });

    it('respects abort signal and preserves concurrent item removals while in flight', async () => {
      const first = addGuestCartItem({ id: 401, name: 'Toy A', price: 10, stock: 5 }, 1);
      const second = addGuestCartItem({ id: 402, name: 'Toy B', price: 12, stock: 5 }, 1);
      if (!first || !second) throw new Error('Expected guest cart items');

      let resolveFetch!: (value: { data: unknown[] }) => void;
      let markStarted!: () => void;
      const started = new Promise<void>(resolve => { markStarted = resolve; });
      (productApi.getByIds as jest.Mock).mockImplementationOnce(() => new Promise<{ data: unknown[] }>((resolve) => {
        resolveFetch = resolve;
        markStarted();
      }));

      const promise = reconcileGuestCartWithProducts();
      await started;
      removeGuestCartItem(first.id);
      resolveFetch({
        data: [
          { id: 401, name: 'Toy A', price: 11, stock: 5, status: 'ACTIVE' },
          { id: 402, name: 'Toy B', price: 14, stock: 4, status: 'ACTIVE' },
        ],
      });

      const reconciled = await promise;
      expect(reconciled.map((item) => item.productId)).toEqual([402]);
      expect(reconciled[0].price).toBe(14);

      const abortController = new AbortController();
      abortController.abort();
      const abortedResult = await reconcileGuestCartWithProducts({ signal: abortController.signal });
      expect(abortedResult.map((item) => item.productId)).toEqual([402]);
      expect(productApi.getByIds).toHaveBeenCalledTimes(1);
    });
  });
});
