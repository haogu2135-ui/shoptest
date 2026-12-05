import { stockAlertApi } from '../api';
import {
  STOCK_ALERTS_UPDATED_EVENT,
  addStockAlert,
  checkProductStockAlert,
  clearStockAlerts,
  getActiveStockAlertCount,
  hasActiveStockAlert,
  loadActiveStockAlertIds,
  readStockAlerts,
  removeStockAlert,
  resetStockAlertCache,
  subscribeStockAlert,
  syncGuestStockAlertsToAccount,
  unsubscribeStockAlert,
  type StockAlertsUpdatedEventDetail,
} from './stockAlerts';

jest.mock('../api', () => ({
  stockAlertApi: {
    list: jest.fn(),
    check: jest.fn(),
    create: jest.fn(),
    remove: jest.fn(),
    sync: jest.fn(),
  },
}));

const mockedStockAlertApi = stockAlertApi as jest.Mocked<typeof stockAlertApi>;

describe('stockAlerts', () => {
  beforeEach(() => {
    localStorage.clear();
    resetStockAlertCache();
    jest.clearAllMocks();
  });

  it('deduplicates and drops malformed stock alerts from storage', () => {
    localStorage.setItem('shop-stock-alerts', JSON.stringify([
      { productId: 1, productName: 'Harness', createdAt: '2026-01-01T00:00:00.000Z' },
      { productId: '1', productName: 'Harness duplicate', createdAt: '2026-01-02T00:00:00.000Z' },
      { productId: 2.5, productName: 'Fractional', createdAt: '2026-01-02T00:00:00.000Z' },
      { productId: -2, productName: 'Invalid', createdAt: '2026-01-03T00:00:00.000Z' },
      { productId: 3, productName: '', createdAt: '2026-01-04T00:00:00.000Z' },
    ]));

    expect(readStockAlerts()).toEqual([
      { productId: 1, productName: 'Harness', createdAt: '2026-01-01T00:00:00.000Z' },
    ]);
  });

  it('does not add duplicate alerts', () => {
    addStockAlert({ id: 5, name: 'Bowl', imageUrl: '' });
    const result = addStockAlert({ id: 5, name: 'Bowl', imageUrl: '' });

    expect(result.status).toBe('exists');
    expect(readStockAlerts()).toHaveLength(1);
  });

  it('rejects malformed products before adding alerts', () => {
    const result = addStockAlert({ id: 0, name: '', imageUrl: '' });

    expect(result.status).toBe('invalid');
    expect(readStockAlerts()).toEqual([]);
  });

  it('normalizes dates and ignores invalid remove ids', () => {
    addStockAlert({ id: 9, name: ' Food ', imageUrl: ' /food.png ' });
    localStorage.setItem('shop-stock-alerts', JSON.stringify([
      { ...readStockAlerts()[0], createdAt: 'not-a-date' },
    ]));

    removeStockAlert(Number.NaN);

    expect(readStockAlerts()).toHaveLength(1);
    expect(Number.isFinite(new Date(readStockAlerts()[0].createdAt).getTime())).toBe(true);
    expect(readStockAlerts()[0].imageUrl).toBe('/food.png');
  });

  it('does not throw when alert storage writes are unavailable', () => {
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });

    expect(() => addStockAlert({ id: 7, name: 'Food', imageUrl: '' })).not.toThrow();

    setItemSpy.mockRestore();
  });

  it('uses localStorage for guest auth-aware helpers and emits structured events', async () => {
    const events: StockAlertsUpdatedEventDetail[] = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<StockAlertsUpdatedEventDetail>).detail);
    };
    window.addEventListener(STOCK_ALERTS_UPDATED_EVENT, listener);

    const sub = await subscribeStockAlert({ id: 12, name: 'Cat Tree', imageUrl: '/tree.jpg' });
    expect(sub).toEqual({ status: 'added', count: 1 });
    expect(mockedStockAlertApi.create).not.toHaveBeenCalled();
    expect(hasActiveStockAlert(12)).toBe(true);
    expect(getActiveStockAlertCount()).toBe(1);
    expect(Array.from(await loadActiveStockAlertIds())).toEqual([12]);

    const unsub = await unsubscribeStockAlert(12);
    expect(unsub).toEqual({ removed: true, count: 0 });
    expect(hasActiveStockAlert(12)).toBe(false);
    expect(events).toEqual([
      { source: 'local', count: 1, productIds: [12] },
      { source: 'local', count: 0, productIds: [] },
    ]);

    window.removeEventListener(STOCK_ALERTS_UPDATED_EVENT, listener);
  });

  it('hydrates, subscribes, unsubscribes, and syncs against stockAlertApi when authenticated without double-emitting on sync', async () => {
    // Seed a guest alert before login
    addStockAlert({ id: 21, name: 'Leash', imageUrl: '' });
    localStorage.setItem('token', 'jwt-user-1');

    const events: StockAlertsUpdatedEventDetail[] = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<StockAlertsUpdatedEventDetail>).detail);
    };
    window.addEventListener(STOCK_ALERTS_UPDATED_EVENT, listener);

    mockedStockAlertApi.sync.mockResolvedValueOnce({
      data: [
        { id: 1, productId: 21, status: 'ACTIVE', productName: 'Leash' },
        { id: 2, productId: 30, status: 'ACTIVE', productName: 'Bed' },
      ],
    } as never);

    const synced = await syncGuestStockAlertsToAccount();
    expect(synced).toHaveLength(2);
    expect(mockedStockAlertApi.sync).toHaveBeenCalledWith([21], undefined);
    // Guest storage was cleared silently without a transient count=0 event
    expect(readStockAlerts()).toEqual([]);
    expect(events).toEqual([{ source: 'sync', count: 2, productIds: [21, 30] }]);
    expect(getActiveStockAlertCount()).toBe(2);
    expect(hasActiveStockAlert(21)).toBe(true);
    expect(hasActiveStockAlert(30)).toBe(true);

    // Cached load does not re-fetch unless force=true
    const cachedIds = await loadActiveStockAlertIds();
    expect(Array.from(cachedIds).sort((a, b) => a - b)).toEqual([21, 30]);
    expect(mockedStockAlertApi.list).not.toHaveBeenCalled();

    // Subscribe adds via API & updates cache
    mockedStockAlertApi.create.mockResolvedValueOnce({
      data: { id: 3, productId: 45, status: 'ACTIVE', productName: 'Crate' },
    } as never);
    const added = await subscribeStockAlert({ id: 45, name: 'Crate', imageUrl: '' });
    expect(added.status).toBe('added');
    expect(added.count).toBe(3);
    expect(hasActiveStockAlert(45)).toBe(true);

    // Unsubscribe removes via API & updates cache
    mockedStockAlertApi.remove.mockResolvedValueOnce({ data: {} } as never);
    const removed = await unsubscribeStockAlert(21);
    expect(removed).toEqual({ removed: true, count: 2 });
    expect(hasActiveStockAlert(21)).toBe(false);

    // Logout cleanup resets cache
    clearStockAlerts();
    localStorage.removeItem('token');
    expect(getActiveStockAlertCount()).toBe(0);
    expect(hasActiveStockAlert(30)).toBe(false);

    window.removeEventListener(STOCK_ALERTS_UPDATED_EVENT, listener);
  });

  it('invalidates cached alert ids automatically when token switches accounts', async () => {
    localStorage.setItem('token', 'jwt-user-a');
    mockedStockAlertApi.list.mockResolvedValueOnce({
      data: [{ id: 1, productId: 99, status: 'ACTIVE' }],
    } as never);
    await loadActiveStockAlertIds();
    expect(hasActiveStockAlert(99)).toBe(true);

    localStorage.setItem('token', 'jwt-user-b');
    expect(hasActiveStockAlert(99)).toBe(false);
    mockedStockAlertApi.list.mockResolvedValueOnce({
      data: [{ id: 2, productId: 77, status: 'ACTIVE' }],
    } as never);
    const idsB = await loadActiveStockAlertIds();
    expect(Array.from(idsB)).toEqual([77]);
  });

  it('uses stockAlertApi.check for O(1) authenticated product alert lookup', async () => {
    localStorage.setItem('token', 'jwt-user-c');
    mockedStockAlertApi.check.mockResolvedValueOnce({
      data: { productId: 88, subscribed: true, status: 'ACTIVE' },
    } as never);
    const result = await checkProductStockAlert(88);
    expect(mockedStockAlertApi.check).toHaveBeenCalledWith(88, undefined);
    expect(result).toEqual({ productId: 88, subscribed: true, status: 'ACTIVE' });
  });
});
