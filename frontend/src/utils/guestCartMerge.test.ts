import { cartApi } from '../api';
import type { CartItem, CartMergeResponse } from '../types';
import { subscribeAccessibleMessages, type AccessibleMessageAnnouncement } from './accessibleMessage';
import { clearCheckoutCartItemIds } from './cartSession';
import { dispatchDomEvent } from './domEvents';
import { getGuestCartItems, replaceGuestCartItems } from './guestCart';
import { MAX_CART_MERGE_BATCH_SIZE, mergeGuestCartOnSignIn } from './guestCartMerge';
import { reportNonBlockingError } from './nonBlockingError';

jest.mock('../api', () => ({
  cartApi: {
    merge: jest.fn(),
  },
}));

jest.mock('./cartSession', () => ({
  clearCheckoutCartItemIds: jest.fn(),
}));

jest.mock('./domEvents', () => ({
  dispatchDomEvent: jest.fn(),
}));

jest.mock('./guestCart', () => ({
  getGuestCartItems: jest.fn(() => []),
  replaceGuestCartItems: jest.fn(),
}));

jest.mock('./nonBlockingError', () => ({
  reportNonBlockingError: jest.fn(),
}));

const makeGuestItem = (overrides: Partial<CartItem> = {}): CartItem => ({
  id: 1001,
  productId: 501,
  quantity: 1,
  productName: 'Pet harness',
  imageUrl: '/products/harness.png',
  price: 25,
  ...overrides,
});

const translate = (key: string, params?: Record<string, string | number>) => {
  const templates: Record<string, string> = {
    'pages.auth.cartMerged': 'Moved {count} items from your guest cart',
    'pages.auth.cartMergePartial': 'Moved {count} items; some guest cart items still need review',
    'pages.auth.cartMergePartialWithReason': 'Moved {count} items; {failed} failed ({reason})',
    'pages.auth.cartMergeFailed': 'Could not merge {count} guest cart items',
    'pages.auth.cartMergeFailedWithReason': 'Could not merge {count} guest cart items ({reason})',
  };
  const template = templates[key] || String(params?.defaultValue || key);
  if (!params) return template;
  return Object.entries(params)
    .filter(([paramKey]) => paramKey !== 'defaultValue')
    .reduce((acc, [paramKey, value]) => acc.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), () => String(value)), template);
};

describe('mergeGuestCartOnSignIn', () => {
  const announcements: AccessibleMessageAnnouncement[] = [];
  let unsubscribe: (() => void) | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    announcements.length = 0;
    unsubscribe = subscribeAccessibleMessages((announcement) => {
      announcements.push(announcement);
    });
    (getGuestCartItems as jest.Mock).mockReturnValue([]);
    (replaceGuestCartItems as jest.Mock).mockReturnValue(true);
  });

  afterEach(() => {
    unsubscribe?.();
    unsubscribe = null;
  });

  it('returns empty without calling cartApi.merge when the guest cart has no items', async () => {
    const result = await mergeGuestCartOnSignIn({ t: translate });

    expect(result.outcome).toBe('empty');
    expect(cartApi.merge).not.toHaveBeenCalled();
    expect(replaceGuestCartItems).not.toHaveBeenCalled();
    expect(clearCheckoutCartItemIds).not.toHaveBeenCalled();
    expect(announcements).toHaveLength(0);
  });

  it.each([
    {},
    { requested: 2, merged: 2, failed: 0, failures: [], addedQuantity: 3 },
    { requested: 2, merged: 2, failed: 0, failures: [], addedQuantity: -1 },
    { requested: 2, merged: 1, failed: 1, failures: [] },
    { requested: 2, merged: 1, failed: 1, failures: [{ index: 0, productId: 999 }] },
    { requested: 2, merged: 0, failed: 2, failures: [{ index: 0, productId: 501 }, { index: 0, productId: 501 }] },
  ])('retains an entire batch when the server response cannot identify successful rows: %j', async data => {
    const items = [makeGuestItem(), makeGuestItem({ id: 1002, productId: 502 })];
    (getGuestCartItems as jest.Mock).mockReturnValue(items);
    (cartApi.merge as jest.Mock).mockResolvedValueOnce({ data });
    const result = await mergeGuestCartOnSignIn({ t: translate });
    expect(result.failedItems).toEqual(items);
    expect(result.outcome).toBe('failed');
    expect(replaceGuestCartItems).not.toHaveBeenCalled();
    expect(clearCheckoutCartItemIds).not.toHaveBeenCalled();
  });

  it('warns when the server committed the merge but local cleanup failed', async () => {
    (getGuestCartItems as jest.Mock).mockReturnValue([makeGuestItem()]);
    (cartApi.merge as jest.Mock).mockResolvedValueOnce({ data: { requested: 1, merged: 1, failed: 0, failures: [] } });
    (replaceGuestCartItems as jest.Mock).mockReturnValueOnce(false);
    const result = await mergeGuestCartOnSignIn({ t: translate });
    expect(result).toMatchObject({ outcome: 'partial', cleanupFailed: true, mergedQuantity: 1 });
    expect(announcements[0]).toMatchObject({ type: 'warning', text: 'pages.auth.cartMergeCleanupFailed' });
    expect(cartApi.merge).toHaveBeenCalledTimes(1);
    (cartApi.merge as jest.Mock).mockResolvedValueOnce({ data: {
      requested: 1, merged: 1, failed: 0, failures: [], addedQuantity: 0,
    } });
    const retry = await mergeGuestCartOnSignIn({ t: translate });
    expect(retry).toMatchObject({ outcome: 'merged', cleanupFailed: false, addedQuantity: 0 });
    expect((cartApi.merge as jest.Mock).mock.calls[1]).toEqual((cartApi.merge as jest.Mock).mock.calls[0]);
    expect(announcements[1]).toMatchObject({ type: 'success', text: 'pages.auth.cartMergeReplay' });
    expect(replaceGuestCartItems).toHaveBeenLastCalledWith([]);
  });

  it('merges all guest items in one atomic request and clears local guest cart', async () => {
    const first = makeGuestItem({ id: 1, productId: 501, quantity: 2, selectedSpecs: '{"Size":"M"}' });
    const second = makeGuestItem({ id: 2, productId: 502, quantity: 3 });
    const serverItems: CartItem[] = [
      makeGuestItem({ id: 901, productId: 501, quantity: 2, selectedSpecs: '{"Size":"M"}' }),
      makeGuestItem({ id: 902, productId: 502, quantity: 3 }),
    ];
    (getGuestCartItems as jest.Mock).mockReturnValue([first, second]);
    const mergeData: CartMergeResponse = {
      requested: 2,
      merged: 2,
      failed: 0,
      failures: [],
      items: serverItems,
    };
    (cartApi.merge as jest.Mock).mockResolvedValueOnce({
      data: mergeData,
    });

    const result = await mergeGuestCartOnSignIn({ t: translate });

    expect(cartApi.merge).toHaveBeenCalledTimes(1);
    expect(cartApi.merge).toHaveBeenCalledWith([
      { sourceLineId: 1, productId: 501, quantity: 2, selectedSpecs: '{"Size":"M"}' },
      { sourceLineId: 2, productId: 502, quantity: 3 },
    ]);
    expect(replaceGuestCartItems).toHaveBeenCalledWith([]);
    expect(clearCheckoutCartItemIds).toHaveBeenCalledTimes(1);
    expect(dispatchDomEvent).toHaveBeenCalledWith('shop:cart-updated', { items: serverItems });
    expect(result).toMatchObject({
      outcome: 'merged',
      requestedLines: 2,
      requestedQuantity: 5,
      mergedLines: 2,
      mergedQuantity: 5,
      failedItems: [],
      failureReasons: [],
      items: serverItems,
    });
    expect(announcements).toHaveLength(1);
    expect(announcements[0]).toMatchObject({
      type: 'success',
      text: 'Moved 5 items from your guest cart',
    });
  });

  it('retains only index-matched failed items and announces reason on partial merge failure', async () => {
    const first = makeGuestItem({ id: 1, productId: 501, quantity: 2, selectedSpecs: 'size=m' });
    const failed = makeGuestItem({ id: 2, productId: 502, quantity: 1, selectedSpecs: 'color=red' });
    const third = makeGuestItem({ id: 3, productId: 503, quantity: 3 });
    (getGuestCartItems as jest.Mock).mockReturnValue([first, failed, third]);
    const partialData: CartMergeResponse = {
      requested: 3,
      merged: 2,
      failed: 1,
      failures: [
        { index: 1, productId: 502, selectedSpecs: 'color=red', error: 'Insufficient stock' },
      ],
      items: [first, third],
    };
    (cartApi.merge as jest.Mock).mockResolvedValueOnce({
      data: partialData,
    });

    const result = await mergeGuestCartOnSignIn({ t: translate });

    expect(cartApi.merge).toHaveBeenCalledTimes(1);
    expect(replaceGuestCartItems).toHaveBeenCalledWith([failed]);
    expect(clearCheckoutCartItemIds).toHaveBeenCalledTimes(1);
    expect(result.outcome).toBe('partial');
    expect(result.mergedQuantity).toBe(5);
    expect(result.failedItems).toEqual([failed]);
    expect(result.failureReasons).toEqual(['Insufficient stock']);
    expect(announcements).toHaveLength(1);
    expect(announcements[0]).toMatchObject({
      type: 'warning',
      text: 'Moved 5 items; 1 failed (Insufficient stock)',
    });
  });

  it('preserves all guest items and announces a warning on total merge failure', async () => {
    const onlyItem = makeGuestItem({ id: 1, productId: 501, quantity: 2 });
    const networkError = new Error('Gateway timeout');
    (getGuestCartItems as jest.Mock).mockReturnValue([onlyItem]);
    (cartApi.merge as jest.Mock).mockRejectedValueOnce(networkError);

    const result = await mergeGuestCartOnSignIn({ t: translate, reportContext: 'Test.merge' });

    expect(reportNonBlockingError).toHaveBeenCalledWith('Test.merge', networkError);
    expect(replaceGuestCartItems).not.toHaveBeenCalled();
    expect(clearCheckoutCartItemIds).not.toHaveBeenCalled();
    expect(result.outcome).toBe('failed');
    expect(result.failedItems).toEqual([onlyItem]);
    expect(announcements).toHaveLength(1);
    expect(announcements[0]).toMatchObject({
      type: 'warning',
      text: 'Could not merge 1 guest cart items',
    });
  });

  it('chunks guest carts larger than MAX_CART_MERGE_BATCH_SIZE into sequential batches of 50', async () => {
    const total = MAX_CART_MERGE_BATCH_SIZE + 5;
    const guestItems = Array.from({ length: total }, (_, idx) => makeGuestItem({
      id: idx + 1,
      productId: 1000 + idx,
      quantity: 1,
    }));
    (getGuestCartItems as jest.Mock).mockReturnValue(guestItems);
    (cartApi.merge as jest.Mock)
      .mockResolvedValueOnce({
        data: { requested: 50, merged: 50, failed: 0, failures: [], items: [] },
      })
      .mockResolvedValueOnce({
        data: {
          requested: 5,
          merged: 4,
          failed: 1,
          failures: [{ index: 2, productId: 1052, selectedSpecs: null, error: 'Product is not available' }],
          items: [],
        },
      });

    const result = await mergeGuestCartOnSignIn({ t: translate });

    expect(cartApi.merge).toHaveBeenCalledTimes(2);
    expect((cartApi.merge as jest.Mock).mock.calls[0][0]).toHaveLength(50);
    expect((cartApi.merge as jest.Mock).mock.calls[1][0]).toHaveLength(5);
    expect(result.outcome).toBe('partial');
    expect(result.mergedLines).toBe(54);
    expect(result.failedItems).toEqual([guestItems[52]]);
    expect(replaceGuestCartItems).toHaveBeenCalledWith([guestItems[52]]);
  });

  it('coalesces concurrent merge calls so guest items are never double-merged', async () => {
    const item = makeGuestItem({ id: 1, productId: 501, quantity: 2 });
    let resolveMerge: (value: { data: CartMergeResponse }) => void = () => undefined;
    (getGuestCartItems as jest.Mock).mockReturnValue([item]);
    (cartApi.merge as jest.Mock).mockReturnValueOnce(new Promise((resolve) => {
      resolveMerge = resolve;
    }));

    const firstCall = mergeGuestCartOnSignIn({ t: translate });
    const secondCall = mergeGuestCartOnSignIn({ t: translate });

    expect(cartApi.merge).toHaveBeenCalledTimes(1);
    resolveMerge({
      data: { requested: 1, merged: 1, failed: 0, failures: [], items: [item] },
    });

    const [firstResult, secondResult] = await Promise.all([firstCall, secondCall]);
    expect(firstResult).toEqual(secondResult);
    expect(firstResult.outcome).toBe('merged');
    expect(announcements).toHaveLength(1);
  });

  it('does not overwrite storage when the cleanup read unexpectedly returns nothing', async () => {
    (getGuestCartItems as jest.Mock).mockReturnValueOnce([makeGuestItem()]).mockReturnValueOnce([]);
    (cartApi.merge as jest.Mock).mockResolvedValueOnce({ data: {
      requested: 1, merged: 1, failed: 0, failures: [], addedQuantity: 1,
    } });
    expect(await mergeGuestCartOnSignIn()).toMatchObject({ cleanupFailed: true });
    expect(replaceGuestCartItems).not.toHaveBeenCalled();
  });

  it('preserves a newer local line added while merge is in flight', async () => {
    const original = makeGuestItem({ id: 1, productId: 501, quantity: 2 });
    const newer = makeGuestItem({ id: 2, productId: 502, quantity: 1 });
    let resolveMerge: (value: { data: CartMergeResponse }) => void = () => undefined;
    let currentItems = [original];
    (getGuestCartItems as jest.Mock).mockImplementation(() => currentItems);
    (cartApi.merge as jest.Mock).mockReturnValueOnce(new Promise((resolve) => { resolveMerge = resolve; }));

    const mergePromise = mergeGuestCartOnSignIn();
    currentItems = [original, newer];
    resolveMerge({ data: { requested: 1, merged: 1, failed: 0, failures: [], items: [] } });
    await mergePromise;

    expect(replaceGuestCartItems).toHaveBeenCalledWith([newer]);
  });

  it('keeps only the quantity added locally after the merge request started', async () => {
    const original = makeGuestItem({ id: 1, productId: 501, quantity: 2 });
    let currentItems = [original];
    (getGuestCartItems as jest.Mock).mockImplementation(() => currentItems);
    (cartApi.merge as jest.Mock).mockResolvedValueOnce({
      data: { requested: 1, merged: 1, failed: 0, failures: [], items: [] },
    });

    const mergePromise = mergeGuestCartOnSignIn();
    currentItems = [{ ...original, quantity: 5 }];
    await mergePromise;

    expect(replaceGuestCartItems).toHaveBeenCalledWith([{ ...original, id: expect.any(Number), quantity: 3 }]);
    expect((replaceGuestCartItems as jest.Mock).mock.calls[0][0][0].id).not.toBe(original.id);
  });
});
