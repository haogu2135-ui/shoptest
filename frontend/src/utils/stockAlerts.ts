import type { ProductPublic, StockAlert, StockAlertCheckResponse } from '../types';
import { dispatchDomEvent } from './domEvents';
import { reportNonBlockingError } from './nonBlockingError';
import { getLocalStorageItem, setLocalStorageItem } from './safeStorage';

const loadStockAlertApi = async () => (await import('../api')).stockAlertApi;

const STORAGE_KEY = 'shop-stock-alerts';
const MAX_ALERTS = 50;
const MAX_PRODUCT_NAME_LENGTH = 160;
const MAX_IMAGE_URL_LENGTH = 1000;

export const STOCK_ALERTS_UPDATED_EVENT = 'shop:stock-alerts-updated';

export type StockAlertsUpdateSource = 'local' | 'remote' | 'sync' | 'clear';

export type StockAlertsUpdatedEventDetail = {
  source: StockAlertsUpdateSource;
  count: number;
  productIds: number[];
};

const normalizePositiveId = (value: unknown) => {
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null;
};

const normalizeCreatedAt = (value: unknown) => {
  const text = String(value || '').trim();
  const timestamp = new Date(text).getTime();
  return Number.isFinite(timestamp) ? text : new Date().toISOString();
};

export type StockAlertItem = {
  productId: number;
  productName: string;
  imageUrl?: string;
  createdAt: string;
};

const normalizeProductName = (value: unknown) => String(value || '').trim().slice(0, MAX_PRODUCT_NAME_LENGTH);

const normalizeImageUrl = (value: unknown) => {
  if (!value) return undefined;
  const normalized = String(value).trim().slice(0, MAX_IMAGE_URL_LENGTH);
  return normalized || undefined;
};

const normalizeStoredAlert = (item: Partial<StockAlertItem> | null | undefined): StockAlertItem | null => {
  const productId = normalizePositiveId(item?.productId);
  const productName = normalizeProductName(item?.productName);
  if (productId === null || !productName) return null;
  return {
    productId,
    productName,
    imageUrl: normalizeImageUrl(item?.imageUrl),
    createdAt: normalizeCreatedAt(item?.createdAt),
  };
};

let cachedAuthToken: string | null = null;
let cachedAuthAlertIds: Set<number> | null = null;
let cachedAuthAlerts: StockAlert[] | null = null;
let inFlightAuthLoad: Promise<Set<number>> | null = null;
let inFlightAuthToken: string | null = null;

const getAuthToken = () => String(getLocalStorageItem('token') || '').trim();

export const isStockAlertAuthenticated = () => Boolean(getAuthToken());

const ensureAuthCacheForCurrentToken = () => {
  const token = getAuthToken();
  if (!token || cachedAuthToken !== token) {
    cachedAuthToken = null;
    cachedAuthAlertIds = null;
    cachedAuthAlerts = null;
    if (inFlightAuthToken !== token) {
      inFlightAuthLoad = null;
      inFlightAuthToken = null;
    }
  }
  return token;
};

export const resetStockAlertCache = () => {
  cachedAuthToken = null;
  cachedAuthAlertIds = null;
  cachedAuthAlerts = null;
  inFlightAuthLoad = null;
  inFlightAuthToken = null;
};

const emitStockAlertsUpdated = (source: StockAlertsUpdateSource, productIds: Iterable<number>) => {
  const normalizedIds = Array.from(new Set(
    Array.from(productIds)
      .map((id) => normalizePositiveId(id))
      .filter((id): id is number => id !== null),
  ));
  dispatchDomEvent(STOCK_ALERTS_UPDATED_EVENT, {
    source,
    count: normalizedIds.length,
    productIds: normalizedIds,
  } satisfies StockAlertsUpdatedEventDetail);
};

const readRaw = (): StockAlertItem[] => {
  try {
    const parsed = JSON.parse(getLocalStorageItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const seenProductIds = new Set<number>();
    const items: StockAlertItem[] = [];
    for (const item of parsed) {
      const normalized = normalizeStoredAlert(item);
      if (!normalized || seenProductIds.has(normalized.productId)) continue;
      seenProductIds.add(normalized.productId);
      items.push(normalized);
    }
    return items;
  } catch (error) {
    reportNonBlockingError('stockAlerts.readRaw', error);
    return [];
  }
};

const writeRaw = (
  items: StockAlertItem[],
  options?: { silent?: boolean; source?: StockAlertsUpdateSource },
) => {
  const seenProductIds = new Set<number>();
  const normalizedItems: StockAlertItem[] = [];
  for (const item of items) {
    if (normalizedItems.length >= MAX_ALERTS) break;
    const normalized = normalizeStoredAlert(item);
    if (!normalized || seenProductIds.has(normalized.productId)) continue;
    seenProductIds.add(normalized.productId);
    normalizedItems.push(normalized);
  }
  setLocalStorageItem(STORAGE_KEY, JSON.stringify(normalizedItems));
  if (!options?.silent) {
    emitStockAlertsUpdated(
      options?.source ?? (normalizedItems.length === 0 ? 'clear' : 'local'),
      normalizedItems.map((item) => item.productId),
    );
  }
};

const extractServerAlertIds = (alerts: StockAlert[]): Set<number> => {
  const ids = new Set<number>();
  for (const alert of alerts) {
    const productId = normalizePositiveId(alert?.productId);
    if (productId !== null) ids.add(productId);
  }
  return ids;
};

export const setActiveStockAlertCache = (
  alertsOrIds: StockAlert[] | Iterable<number>,
  options?: { source?: StockAlertsUpdateSource; silent?: boolean },
): Set<number> => {
  const token = getAuthToken();
  const ids = new Set<number>();
  let serverAlerts: StockAlert[] | null = null;
  if (Array.isArray(alertsOrIds) && (alertsOrIds.length === 0 || typeof alertsOrIds[0] === 'object')) {
    serverAlerts = alertsOrIds as StockAlert[];
    for (const alert of serverAlerts) {
      const productId = normalizePositiveId(alert?.productId);
      if (productId !== null) ids.add(productId);
    }
  } else {
    for (const rawId of Array.from(alertsOrIds as Iterable<number>)) {
      const productId = normalizePositiveId(rawId);
      if (productId !== null) ids.add(productId);
    }
  }
  if (token) {
    cachedAuthToken = token;
    cachedAuthAlertIds = ids;
    cachedAuthAlerts = serverAlerts;
  }
  if (!options?.silent) {
    emitStockAlertsUpdated(options?.source ?? 'remote', ids);
  }
  return new Set(ids);
};

export const getCachedActiveStockAlerts = (): StockAlert[] | null => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token || !cachedAuthAlerts) return null;
  return [...cachedAuthAlerts];
};

export const readStockAlerts = () => readRaw();

export const hasStockAlert = (productId: number) => {
  const normalizedProductId = normalizePositiveId(productId);
  return normalizedProductId !== null && readRaw().some((item) => item.productId === normalizedProductId);
};

export const addStockAlert = (product: Pick<ProductPublic, 'id' | 'name' | 'imageUrl'>) => {
  const productId = normalizePositiveId(product.id);
  const productName = normalizeProductName(product.name);
  if (productId === null || !productName) {
    return { status: 'invalid' as const, items: readRaw() };
  }
  const current = readRaw();
  if (current.some((item) => item.productId === productId)) {
    return { status: 'exists' as const, items: current };
  }
  const next = [
    {
      productId,
      productName,
      imageUrl: normalizeImageUrl(product.imageUrl),
      createdAt: new Date().toISOString(),
    },
    ...current,
  ];
  writeRaw(next, { source: 'local' });
  return { status: 'added' as const, items: next };
};

export const removeStockAlert = (productId: number) => {
  const normalizedProductId = normalizePositiveId(productId);
  const current = readRaw();
  const next = normalizedProductId === null ? current : current.filter((item) => item.productId !== normalizedProductId);
  writeRaw(next, { source: 'local' });
  return next;
};

export const clearStockAlerts = () => {
  resetStockAlertCache();
  writeRaw([], { source: 'clear' });
};

export const hasActiveStockAlert = (productId: number): boolean => {
  const normalizedProductId = normalizePositiveId(productId);
  if (normalizedProductId === null) return false;
  const token = ensureAuthCacheForCurrentToken();
  if (token && cachedAuthAlertIds !== null) {
    return cachedAuthAlertIds.has(normalizedProductId);
  }
  return hasStockAlert(normalizedProductId);
};

export const getActiveStockAlertCount = (): number => {
  const token = ensureAuthCacheForCurrentToken();
  if (token && cachedAuthAlertIds !== null) {
    return cachedAuthAlertIds.size;
  }
  return readRaw().length;
};

export const loadActiveStockAlertIds = async (
  options?: { force?: boolean; signal?: AbortSignal },
): Promise<Set<number>> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    return new Set(readRaw().map((item) => item.productId));
  }
  if (!options?.force && cachedAuthAlertIds !== null && cachedAuthToken === token) {
    return new Set(cachedAuthAlertIds);
  }
  if (!options?.force && !options?.signal && inFlightAuthLoad && inFlightAuthToken === token) {
    const ids = await inFlightAuthLoad;
    return new Set(ids);
  }
  const request = loadStockAlertApi()
    .then((stockAlertApi) => stockAlertApi.list(options?.signal ? { signal: options.signal } : undefined))
    .then((response) => {
      const serverAlerts = Array.isArray(response?.data) ? response.data : [];
      const ids = extractServerAlertIds(serverAlerts);
      if (getAuthToken() === token) {
        cachedAuthToken = token;
        cachedAuthAlerts = serverAlerts;
        cachedAuthAlertIds = ids;
        emitStockAlertsUpdated('remote', ids);
      }
      return ids;
    })
    .finally(() => {
      if (inFlightAuthLoad === request) {
        inFlightAuthLoad = null;
        inFlightAuthToken = null;
      }
    });
  if (!options?.signal) {
    inFlightAuthLoad = request;
    inFlightAuthToken = token;
  }
  const resolved = await request;
  return new Set(resolved);
};

export const syncGuestStockAlertsToAccount = async (
  options?: { signal?: AbortSignal },
): Promise<StockAlert[]> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    return [];
  }
  const localAlerts = readRaw();
  const localIds = localAlerts.map((item) => item.productId);
  const requestOptions = options?.signal ? { signal: options.signal } : undefined;
  const stockAlertApi = await loadStockAlertApi();
  const response = localIds.length > 0
    ? await stockAlertApi.sync(localIds, requestOptions)
    : await stockAlertApi.list(requestOptions);
  const serverAlerts = Array.isArray(response?.data) ? response.data : [];
  if (localIds.length > 0) {
    // Clear guest localStorage silently so Navbar/StockAlerts never see a transient 0 or double-fetch.
    writeRaw([], { silent: true });
  }
  const ids = extractServerAlertIds(serverAlerts);
  if (getAuthToken() === token) {
    cachedAuthToken = token;
    cachedAuthAlerts = serverAlerts;
    cachedAuthAlertIds = ids;
    emitStockAlertsUpdated('sync', ids);
  }
  return serverAlerts;
};

export const subscribeStockAlert = async (
  product: Pick<ProductPublic, 'id' | 'name' | 'imageUrl'>,
  options?: { signal?: AbortSignal },
): Promise<{ status: 'added' | 'exists' | 'invalid'; alert?: StockAlert; count: number }> => {
  const productId = normalizePositiveId(product?.id);
  if (productId === null) {
    return { status: 'invalid', count: getActiveStockAlertCount() };
  }
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    const result = addStockAlert(product);
    return { status: result.status, count: result.items.length };
  }
  const existedBefore = Boolean(cachedAuthAlertIds?.has(productId));
  const stockAlertApi = await loadStockAlertApi();
  const response = await stockAlertApi.create(
    productId,
    options?.signal ? { signal: options.signal } : undefined,
  );
  const createdAlert = response?.data;
  if (getAuthToken() === token) {
    const nextIds = new Set(cachedAuthAlertIds ?? []);
    nextIds.add(productId);
    cachedAuthToken = token;
    cachedAuthAlertIds = nextIds;
    if (createdAlert) {
      const existingList = cachedAuthAlerts ?? [];
      cachedAuthAlerts = [createdAlert, ...existingList.filter((item) => item.productId !== productId)];
    }
    emitStockAlertsUpdated('remote', nextIds);
    return {
      status: existedBefore ? 'exists' : 'added',
      alert: createdAlert,
      count: nextIds.size,
    };
  }
  return { status: existedBefore ? 'exists' : 'added', alert: createdAlert, count: getActiveStockAlertCount() };
};

export const unsubscribeStockAlert = async (
  productId: number,
  options?: { signal?: AbortSignal },
): Promise<{ removed: boolean; count: number }> => {
  const normalizedProductId = normalizePositiveId(productId);
  if (normalizedProductId === null) {
    return { removed: false, count: getActiveStockAlertCount() };
  }
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    const next = removeStockAlert(normalizedProductId);
    return { removed: true, count: next.length };
  }
  const stockAlertApi = await loadStockAlertApi();
  await stockAlertApi.remove(
    normalizedProductId,
    options?.signal ? { signal: options.signal } : undefined,
  );
  // Clean any leftover guest copy without firing a duplicate event.
  const guestCurrent = readRaw();
  if (guestCurrent.some((item) => item.productId === normalizedProductId)) {
    writeRaw(
      guestCurrent.filter((item) => item.productId !== normalizedProductId),
      { silent: true },
    );
  }
  if (getAuthToken() === token) {
    const nextIds = new Set(cachedAuthAlertIds ?? []);
    nextIds.delete(normalizedProductId);
    cachedAuthToken = token;
    cachedAuthAlertIds = nextIds;
    if (cachedAuthAlerts) {
      cachedAuthAlerts = cachedAuthAlerts.filter((item) => item.productId !== normalizedProductId);
    }
    emitStockAlertsUpdated('remote', nextIds);
    return { removed: true, count: nextIds.size };
  }
  return { removed: true, count: getActiveStockAlertCount() };
};

export const checkProductStockAlert = async (
  productId: number,
  options?: { signal?: AbortSignal },
): Promise<StockAlertCheckResponse> => {
  const normalizedProductId = normalizePositiveId(productId);
  if (normalizedProductId === null) {
    return { productId: 0, subscribed: false, status: null };
  }
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    const subscribed = hasStockAlert(normalizedProductId);
    return { productId: normalizedProductId, subscribed, status: subscribed ? 'ACTIVE' : null };
  }
  const stockAlertApi = await loadStockAlertApi();
  if (typeof stockAlertApi?.check !== 'function') {
    const subscribed = hasActiveStockAlert(normalizedProductId);
    return { productId: normalizedProductId, subscribed, status: subscribed ? 'ACTIVE' : null };
  }
  const response = await stockAlertApi.check(
    normalizedProductId,
    options?.signal ? { signal: options.signal } : undefined,
  );
  return response?.data ?? { productId: normalizedProductId, subscribed: false, status: null };
};
