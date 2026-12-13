import { cartApi } from '../api';
import { addGuestCartItem, getGuestCartItems } from './guestCart';
import {
  SAVE_FOR_LATER_UPDATED_EVENT,
  clearSavedForLaterItems,
  clearSavedItemsAccountAware,
  getActiveSavedForLaterItems,
  getSavedForLaterItems,
  loadSavedForLaterItems,
  moveAllSavedItemsToCartAccountAware,
  moveSavedItemToCartAccountAware,
  removeSavedForLaterItem,
  removeSavedForLaterProduct,
  removeSavedItemAccountAware,
  resetSavedForLaterCache,
  saveCartItemForLater,
  saveItemForLaterAccountAware,
  syncGuestSavedItemsToAccount,
  type SaveForLaterUpdatedEventDetail,
} from './saveForLater';

jest.mock('../api', () => ({
  cartApi: {
    listSaved: jest.fn(),
    saveForLater: jest.fn(),
    syncSaved: jest.fn(),
    moveSavedToCart: jest.fn(),
    moveAllSavedToCart: jest.fn(),
    removeSaved: jest.fn(),
    clearSaved: jest.fn(),
  },
}));

const mockedCartApi = cartApi as jest.Mocked<typeof cartApi>;

describe('saveForLater', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSavedForLaterCache();
    jest.clearAllMocks();
  });

  it('drops malformed saved items and normalizes quantity', () => {
    localStorage.setItem('shop-save-for-later', JSON.stringify([
      { id: 'bad', productId: 1, quantity: 2, savedAt: 1 },
      { id: 9.5, productId: 1, quantity: 2, savedAt: 1 },
      { id: 10, productId: 2, quantity: 500, productName: 'Toy', price: 12 },
      { id: 12, productId: 4, quantity: 1, productName: 'Bad time', price: 1, savedAt: -10, sourceCartItemId: Infinity },
      { id: 11, productId: -1, quantity: 1, productName: 'Invalid', price: 1 },
    ]));

    const items = getSavedForLaterItems();
    expect(items).toMatchObject([
      { id: 10, productId: 2, quantity: 99, productName: 'Toy' },
      { id: 12, productId: 4, quantity: 1, productName: 'Bad time', sourceCartItemId: undefined },
    ]);
    expect(items[1].savedAt).toBeGreaterThan(0);
  });

  it('returns an empty array for non-array persisted snapshots', () => {
    localStorage.setItem('shop-save-for-later', JSON.stringify({
      id: 10,
      productId: 2,
      quantity: 1,
      productName: 'Legacy object',
      price: 12,
    }));

    expect(getSavedForLaterItems()).toEqual([]);

    localStorage.setItem('shop-save-for-later', 'null');

    expect(getSavedForLaterItems()).toEqual([]);
  });

  it('caps merged saved item quantities', () => {
    const baseItem = {
      id: 1,
      productId: 3,
      quantity: 80,
      productName: 'Treats',
      imageUrl: '',
      price: 8,
      selectedSpecs: 'size=S',
    };

    saveCartItemForLater(baseItem);
    saveCartItemForLater({ ...baseItem, id: 2, quantity: 80 });

    expect(getSavedForLaterItems()[0].quantity).toBe(99);
  });

  it('does not throw when storage writes are unavailable', () => {
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });

    expect(() => saveCartItemForLater({
      id: 1,
      productId: 3,
      quantity: 1,
      productName: 'Treats',
      imageUrl: '',
      price: 8,
    })).not.toThrow();

    setItemSpy.mockRestore();
  });

  it('rejects malformed cart items before saving for later', () => {
    const result = saveCartItemForLater({
      id: 0,
      productId: 0,
      quantity: 1,
      productName: 'Invalid',
      imageUrl: '',
      price: 1,
    });

    expect(result).toBeNull();
    expect(getSavedForLaterItems()).toEqual([]);
  });

  it('normalizes ids and specs when removing saved items', () => {
    saveCartItemForLater({
      id: 1,
      productId: 3,
      quantity: 1,
      productName: 'Treats',
      imageUrl: '',
      price: 8,
      selectedSpecs: ' size=S ',
    });

    removeSavedForLaterItem(Number.NaN);
    expect(getSavedForLaterItems()).toHaveLength(1);

    removeSavedForLaterProduct('3' as unknown as number, 'size=S');
    expect(getSavedForLaterItems()).toEqual([]);
  });

  it('uses localStorage fallback for guest account-aware helpers', async () => {
    const saved = await saveItemForLaterAccountAware({
      id: 10,
      productId: 7,
      quantity: 2,
      productName: 'Brush',
      imageUrl: '/brush.jpg',
      price: 120,
    });
    expect(saved?.productId).toBe(7);
    expect(mockedCartApi.saveForLater).not.toHaveBeenCalled();

    const loaded = await loadSavedForLaterItems();
    expect(loaded).toHaveLength(1);

    const moved = await moveSavedItemToCartAccountAware(saved!.id);
    expect(moved.moved).toBe(true);
    expect(moved.items).toEqual([]);
    expect(moved.cartItems).toMatchObject([{ productId: 7, quantity: 2 }]);
    expect((await moveSavedItemToCartAccountAware(saved!.id)).moved).toBe(false);
    expect(getGuestCartItems()).toMatchObject([{ productId: 7, quantity: 2 }]);
  });

  it('keeps saved guest lines that do not fit instead of losing or partially adding them', async () => {
    const item = { id: 10, productId: 7, quantity: 2, productName: 'Brush', imageUrl: '', price: 120, stock: 3 };
    addGuestCartItem({ id: 7, name: 'Brush', price: 120, stock: 3 }, 2);
    saveCartItemForLater(item);
    saveCartItemForLater({ ...item, id: 11, productId: 8, selectedSpecs: 'color=blue' });
    const moved = await moveAllSavedItemsToCartAccountAware();
    expect(moved).toMatchObject({ movedCount: 1, skippedCount: 1, skippedItems: [{ productId: 7 }] });
    expect(getSavedForLaterItems()).toMatchObject([{ productId: 7, quantity: 2 }]);
    expect(getGuestCartItems()).toMatchObject([{ productId: 7, quantity: 2 }, { productId: 8, quantity: 2, selectedSpecs: 'color=blue' }]);
  });

  it('restores the previous guest cart when the saved-list write fails', async () => {
    const saved = saveCartItemForLater({ id: 10, productId: 7, quantity: 2, productName: 'Brush', imageUrl: '', price: 120 });
    addGuestCartItem({ id: 7, name: 'Brush', price: 120 }, 1);
    const original = Storage.prototype.setItem;
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'shop-save-for-later') throw new Error('quota');
      original.call(this, key, value);
    });
    try {
      const result = await moveSavedItemToCartAccountAware(saved!.id);
      expect(result.moved).toBe(false);
      expect(getSavedForLaterItems()).toMatchObject([{ productId: 7, quantity: 2 }]);
      expect(getGuestCartItems()).toMatchObject([{ productId: 7, quantity: 1 }]);
      expect(removeSavedForLaterItem(saved!.id)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('syncs, loads, saves, moves, and removes saved items via cartApi when authenticated', async () => {
    saveCartItemForLater({
      id: 1,
      productId: 14,
      quantity: 2,
      productName: 'Collar',
      imageUrl: '/collar.jpg',
      price: 99,
      selectedSpecs: 'color=Blue',
    });
    localStorage.setItem('token', 'jwt-shopper-1');

    const events: SaveForLaterUpdatedEventDetail[] = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<SaveForLaterUpdatedEventDetail>).detail);
    };
    window.addEventListener(SAVE_FOR_LATER_UPDATED_EVENT, listener);

    mockedCartApi.syncSaved.mockResolvedValueOnce({
      data: [
        {
          id: 501,
          productId: 14,
          quantity: 2,
          selectedSpecs: 'color=Blue',
          productName: 'Collar',
          imageUrl: '/collar.jpg',
          price: 99,
          effectivePrice: 79,
          stock: 10,
          productStatus: 'ON_SALE',
          updatedAt: '2026-12-01T10:00:00Z',
        },
      ],
    } as never);

    const synced = await syncGuestSavedItemsToAccount();
    expect(mockedCartApi.syncSaved).toHaveBeenCalledWith(
      [{ productId: 14, quantity: 2, selectedSpecs: 'color=Blue' }],
      undefined,
    );
    expect(synced).toHaveLength(1);
    expect(synced[0].price).toBe(79);
    expect(getSavedForLaterItems()).toEqual([]);
    expect(getActiveSavedForLaterItems()).toHaveLength(1);

    // Cached load skips redundant listSaved
    const cached = await loadSavedForLaterItems();
    expect(cached).toHaveLength(1);
    expect(mockedCartApi.listSaved).not.toHaveBeenCalled();

    // Save another item remotely
    mockedCartApi.saveForLater.mockResolvedValueOnce({
      data: {
        id: 502,
        productId: 22,
        quantity: 1,
        productName: 'Bowl',
        imageUrl: '/bowl.jpg',
        effectivePrice: 150,
        stock: 5,
      },
    } as never);
    const added = await saveItemForLaterAccountAware({
      id: 99,
      productId: 22,
      quantity: 1,
      productName: 'Bowl',
      imageUrl: '/bowl.jpg',
      price: 150,
    });
    expect(added?.id).toBe(502);
    expect(getActiveSavedForLaterItems()).toHaveLength(2);

    // Move item to cart atomically
    mockedCartApi.moveSavedToCart.mockResolvedValueOnce({
      data: {
        message: 'Moved to cart',
        cartItems: [{ id: 88, productId: 22, quantity: 1, productName: 'Bowl', imageUrl: '/bowl.jpg', price: 150 }],
        savedItems: [
          {
            id: 501,
            productId: 14,
            quantity: 2,
            selectedSpecs: 'color=Blue',
            productName: 'Collar',
            imageUrl: '/collar.jpg',
            effectivePrice: 79,
            stock: 10,
          },
        ],
      },
    } as never);
    const moved = await moveSavedItemToCartAccountAware(502);
    expect(moved.moved).toBe(true);
    expect(moved.items).toHaveLength(1);
    expect(moved.cartItems).toHaveLength(1);

    // Remove remaining saved item remotely
    mockedCartApi.removeSaved.mockResolvedValueOnce({ data: { message: 'Saved item removed' } } as never);
    const afterRemove = await removeSavedItemAccountAware(501);
    expect(afterRemove).toEqual([]);
    expect(events.map((e) => e.source)).toEqual(['sync', 'remote', 'remote', 'remote']);

    clearSavedForLaterItems();
    localStorage.removeItem('token');
    expect(getActiveSavedForLaterItems()).toEqual([]);

    window.removeEventListener(SAVE_FOR_LATER_UPDATED_EVENT, listener);
  });

  it('does not poison unhydrated auth cache on save or remove so /cart hydrates the full server list', async () => {
    localStorage.setItem('token', 'jwt-unhydrated-user');

    mockedCartApi.saveForLater.mockResolvedValueOnce({
      data: {
        id: 702,
        productId: 42,
        quantity: 1,
        productName: 'Harness',
        imageUrl: '/harness.jpg',
        effectivePrice: 180,
        stock: 9,
      },
    } as never);

    const saved = await saveItemForLaterAccountAware({
      id: 33,
      productId: 42,
      quantity: 1,
      productName: 'Harness',
      imageUrl: '/harness.jpg',
      price: 180,
    });
    expect(saved?.id).toBe(702);

    // Because cache was null before saving, loadSavedForLaterItems must still hydrate full list from server
    mockedCartApi.listSaved.mockResolvedValueOnce({
      data: [
        { id: 701, productId: 11, quantity: 1, productName: 'Pre-existing Bed', imageUrl: '/bed.jpg', effectivePrice: 499, stock: 4 },
        { id: 702, productId: 42, quantity: 1, productName: 'Harness', imageUrl: '/harness.jpg', effectivePrice: 180, stock: 9 },
      ],
    } as never);

    const hydrated = await loadSavedForLaterItems();
    expect(mockedCartApi.listSaved).toHaveBeenCalledTimes(1);
    expect(hydrated.map((item) => item.id)).toEqual([701, 702]);

    // Same regression check for removeSavedItemAccountAware when cache is null
    resetSavedForLaterCache();
    mockedCartApi.removeSaved.mockResolvedValueOnce({ data: { message: 'removed' } } as never);
    const removedResult = await removeSavedItemAccountAware(702);
    expect(removedResult).toEqual([]);

    mockedCartApi.listSaved.mockResolvedValueOnce({
      data: [
        { id: 701, productId: 11, quantity: 1, productName: 'Pre-existing Bed', imageUrl: '/bed.jpg', effectivePrice: 499, stock: 4 },
      ],
    } as never);
    const rehydrated = await loadSavedForLaterItems();
    expect(mockedCartApi.listSaved).toHaveBeenCalledTimes(2);
    expect(rehydrated.map((item) => item.id)).toEqual([701]);
  });

  it('seeds authenticated cache on cache miss, never falls back to guest localStorage, and reconciles full server list', async () => {
    // Seed guest localStorage with an unrelated guest item before login
    saveCartItemForLater({
      id: 9,
      productId: 901,
      quantity: 1,
      productName: 'Guest Only Item',
      imageUrl: '/guest.jpg',
      price: 45,
    });
    expect(getActiveSavedForLaterItems()).toHaveLength(1);

    // Switch to authenticated session with unhydrated cache
    localStorage.setItem('token', 'jwt-cache-miss-user');
    // Must NEVER fall back to guest localStorage when authenticated
    expect(getActiveSavedForLaterItems()).toEqual([]);

    mockedCartApi.saveForLater.mockResolvedValueOnce({
      data: {
        id: 802,
        productId: 55,
        quantity: 1,
        productName: 'Chew Bone',
        imageUrl: '/bone.jpg',
        effectivePrice: 129,
        stock: 12,
      },
    } as never);
    mockedCartApi.listSaved.mockResolvedValueOnce({
      data: [
        { id: 801, productId: 54, quantity: 1, productName: 'Previous Saved Toy', imageUrl: '/toy.jpg', effectivePrice: 99, stock: 5 },
        { id: 802, productId: 55, quantity: 1, productName: 'Chew Bone', imageUrl: '/bone.jpg', effectivePrice: 129, stock: 12 },
      ],
    } as never);

    const events: SaveForLaterUpdatedEventDetail[] = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<SaveForLaterUpdatedEventDetail>).detail);
    };
    window.addEventListener(SAVE_FOR_LATER_UPDATED_EVENT, listener);

    const saved = await saveItemForLaterAccountAware({
      id: 44,
      productId: 55,
      quantity: 1,
      productName: 'Chew Bone',
      imageUrl: '/bone.jpg',
      price: 129,
    });
    expect(saved?.id).toBe(802);

    // Immediately after saving on cache miss, active list must contain the saved item (never 0 or guest items)
    expect(getActiveSavedForLaterItems().map((item) => item.id)).toEqual([802]);
    expect(events[0]).toEqual({ source: 'remote', count: 1 });

    // Background reconciliation completes and hydrates full server list
    const reconciled = await loadSavedForLaterItems();
    expect(mockedCartApi.listSaved).toHaveBeenCalledTimes(1);
    expect(reconciled.map((item) => item.id)).toEqual([801, 802]);
    expect(getActiveSavedForLaterItems().map((item) => item.id)).toEqual([801, 802]);

    window.removeEventListener(SAVE_FOR_LATER_UPDATED_EVENT, listener);
  });

  it('supports atomic batch move-all-to-cart retaining skipped items and clearSaved account-aware cleanup', async () => {
    localStorage.setItem('token', 'jwt-batch-saved');
    const events: SaveForLaterUpdatedEventDetail[] = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<SaveForLaterUpdatedEventDetail>).detail);
    };
    window.addEventListener(SAVE_FOR_LATER_UPDATED_EVENT, listener);

    mockedCartApi.moveAllSavedToCart.mockResolvedValueOnce({
      data: {
        message: 'Moved 1 item; 1 skipped',
        movedCount: 1,
        skippedCount: 1,
        skippedItems: [{ id: 902, productId: 88, productName: 'Out of stock bed', reason: 'Out of stock' }],
        cartItems: [{ id: 101, productId: 87, quantity: 1, productName: 'Cat Toy', imageUrl: '/toy.jpg', price: 49 }],
        savedItems: [{ id: 902, productId: 88, quantity: 1, productName: 'Out of stock bed', imageUrl: '/bed.jpg', effectivePrice: 199, stock: 0 }],
      },
    } as never);

    const movedAll = await moveAllSavedItemsToCartAccountAware();
    expect(mockedCartApi.moveAllSavedToCart).toHaveBeenCalledTimes(1);
    expect(movedAll.movedCount).toBe(1);
    expect(movedAll.skippedCount).toBe(1);
    expect(movedAll.items.map((item) => item.id)).toEqual([902]);
    expect(getActiveSavedForLaterItems().map((item) => item.id)).toEqual([902]);

    mockedCartApi.clearSaved.mockResolvedValueOnce({
      data: { message: 'Saved items cleared', deletedCount: 1, savedItems: [] },
    } as never);
    const cleared = await clearSavedItemsAccountAware();
    expect(mockedCartApi.clearSaved).toHaveBeenCalledTimes(1);
    expect(cleared).toEqual([]);
    expect(getActiveSavedForLaterItems()).toEqual([]);
    expect(events.map((e) => e.source)).toEqual(['remote', 'clear']);

    window.removeEventListener(SAVE_FOR_LATER_UPDATED_EVENT, listener);
  });
});
