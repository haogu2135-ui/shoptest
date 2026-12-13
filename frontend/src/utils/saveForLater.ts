import type { CartItem, SavedCartItem, SavedCartItemPayload } from '../types';
import { createLocalId } from './localIds';
import { dispatchDomEvent } from './domEvents';
import { addGuestCartItem, getGuestCartItems, replaceGuestCartItems } from './guestCart';
import { reportNonBlockingError } from './nonBlockingError';
import { getLocalStorageItem, setLocalStorageItem } from './safeStorage';

const loadCartApi = async () => (await import('../api')).cartApi;

export const SAVE_FOR_LATER_STORAGE_KEY = 'shop-save-for-later';
export const SAVE_FOR_LATER_UPDATED_EVENT = 'shop:save-for-later-updated';
const MAX_SAVED_ITEM_QUANTITY = 99;
const MAX_SAVED_ITEMS = 40;

export type SaveForLaterUpdateSource = 'local' | 'remote' | 'sync' | 'clear';

export type SaveForLaterUpdatedEventDetail = {
  source: SaveForLaterUpdateSource;
  count: number;
};

export type SavedForLaterItem = CartItem & {
  savedAt: number;
  sourceCartItemId?: number;
};

const normalizeSavedItemQuantity = (quantity: unknown) => {
  const numeric = Number(quantity);
  const requested = Number.isFinite(numeric) ? Math.floor(numeric) : 1;
  return Math.max(1, Math.min(requested, MAX_SAVED_ITEM_QUANTITY));
};

const normalizeSafeInteger = (value: unknown) => {
  if (value === undefined || value === null || value === '') return null;
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) ? numeric : null;
};

const normalizePositiveInteger = (value: unknown) => {
  const numeric = normalizeSafeInteger(value);
  return numeric !== null && numeric > 0 ? numeric : null;
};

const normalizeSavedAt = (value: unknown) => {
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value).getTime();
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : Date.now();
};

const normalizeSavedItem = (item: Partial<SavedForLaterItem>): SavedForLaterItem | null => {
  const id = normalizeSafeInteger(item.id);
  const productId = normalizePositiveInteger(item.productId);
  if (id === null || id === 0 || productId === null) {
    return null;
  }
  return {
    ...(item as SavedForLaterItem),
    id,
    productId,
    quantity: normalizeSavedItemQuantity(item.quantity),
    savedAt: normalizeSavedAt(item.savedAt),
    sourceCartItemId: normalizeSafeInteger(item.sourceCartItemId) ?? undefined,
    selectedSpecs: item.selectedSpecs ? String(item.selectedSpecs).trim().slice(0, 600) : undefined,
  };
};

const normalizeSavedItems = (items: unknown): SavedForLaterItem[] => {
  if (!Array.isArray(items)) return [];
  const normalized: SavedForLaterItem[] = [];
  for (const item of items) {
    const savedItem = normalizeSavedItem(item as Partial<SavedForLaterItem>);
    if (savedItem) normalized.push(savedItem);
  }
  return normalized;
};

export const mapSavedCartItemDto = (
  dto: SavedCartItem,
  fallback?: Partial<CartItem>,
): SavedForLaterItem | null => {
  const id = normalizePositiveInteger(dto?.id);
  const productId = normalizePositiveInteger(dto?.productId ?? fallback?.productId);
  if (id === null || productId === null) return null;
  const rawPrice = dto?.effectivePrice ?? dto?.price ?? fallback?.price ?? 0;
  const price = Number.isFinite(Number(rawPrice)) ? Math.max(0, Number(rawPrice)) : 0;
  const stock = dto?.stock !== undefined && dto?.stock !== null && Number.isFinite(Number(dto.stock))
    ? Math.max(0, Math.floor(Number(dto.stock)))
    : fallback?.stock;
  return {
    id,
    productId,
    quantity: normalizeSavedItemQuantity(dto?.quantity ?? fallback?.quantity ?? 1),
    productName: String(dto?.productName || fallback?.productName || '').trim(),
    imageUrl: String(dto?.imageUrl || fallback?.imageUrl || '').trim(),
    price,
    stock,
    productStatus: dto?.productStatus ?? fallback?.productStatus,
    freeShipping: dto?.freeShipping ?? fallback?.freeShipping,
    freeShippingThreshold: dto?.freeShippingThreshold ?? fallback?.freeShippingThreshold,
    selectedSpecs: dto?.selectedSpecs
      ? String(dto.selectedSpecs).trim().slice(0, 600)
      : (fallback?.selectedSpecs ? String(fallback.selectedSpecs).trim().slice(0, 600) : undefined),
    savedAt: normalizeSavedAt(dto?.updatedAt ?? dto?.createdAt),
    sourceCartItemId: fallback?.id,
  };
};

const mapSavedCartItemList = (items: SavedCartItem[] | unknown): SavedForLaterItem[] => {
  if (!Array.isArray(items)) return [];
  const mapped: SavedForLaterItem[] = [];
  for (const dto of items) {
    const item = mapSavedCartItemDto(dto as SavedCartItem);
    if (item) mapped.push(item);
  }
  return mapped;
};

let cachedAuthToken: string | null = null;
let cachedAuthSavedItems: SavedForLaterItem[] | null = null;
let cachedAuthHydrated = false;
let inFlightAuthLoad: Promise<SavedForLaterItem[]> | null = null;
let inFlightAuthToken: string | null = null;

const getAuthToken = () => String(getLocalStorageItem('token') || '').trim();

export const isSaveForLaterAuthenticated = () => Boolean(getAuthToken());

const ensureAuthCacheForCurrentToken = () => {
  const token = getAuthToken();
  if (!token || cachedAuthToken !== token) {
    cachedAuthToken = null;
    cachedAuthSavedItems = null;
    cachedAuthHydrated = false;
    if (inFlightAuthToken !== token) {
      inFlightAuthLoad = null;
      inFlightAuthToken = null;
    }
  }
  return token;
};

export const resetSavedForLaterCache = () => {
  cachedAuthToken = null;
  cachedAuthSavedItems = null;
  cachedAuthHydrated = false;
  inFlightAuthLoad = null;
  inFlightAuthToken = null;
};

const emitSavedItemsUpdated = (source: SaveForLaterUpdateSource, count: number) => {
  dispatchDomEvent(SAVE_FOR_LATER_UPDATED_EVENT, {
    source,
    count,
  } satisfies SaveForLaterUpdatedEventDetail);
};

const readSavedItems = (): SavedForLaterItem[] => {
  try {
    const parsed = JSON.parse(getLocalStorageItem(SAVE_FOR_LATER_STORAGE_KEY) || '[]');
    return normalizeSavedItems(parsed);
  } catch (error) {
    reportNonBlockingError('saveForLater.readSavedItems', error);
    return [];
  }
};

const writeSavedItems = (
  items: SavedForLaterItem[],
  options?: { silent?: boolean; source?: SaveForLaterUpdateSource },
) => {
  const stored = setLocalStorageItem(SAVE_FOR_LATER_STORAGE_KEY, JSON.stringify(normalizeSavedItems(items)));
  if (stored && !options?.silent) {
    if (!options?.source || options.source === 'local') {
      dispatchDomEvent('shop:save-for-later-updated');
    } else {
      emitSavedItemsUpdated(options.source, normalizeSavedItems(items).length);
    }
  }
  return stored;
};

export const getSavedForLaterItems = (): SavedForLaterItem[] => readSavedItems();

export const getActiveSavedForLaterItems = (): SavedForLaterItem[] => {
  const token = ensureAuthCacheForCurrentToken();
  if (token) {
    return cachedAuthSavedItems !== null ? [...cachedAuthSavedItems] : [];
  }
  return readSavedItems();
};

export const replaceSavedForLaterItems = (items: SavedForLaterItem[]) => writeSavedItems(items);

export const saveCartItemForLater = (item: CartItem) => {
  const items = readSavedItems();
  const normalizedItem = normalizeSavedItem(item);
  if (!normalizedItem) {
    return null;
  }
  const selectedSpecs = normalizedItem.selectedSpecs || '';
  let existingIndex = -1;
  for (let index = 0; index < items.length; index += 1) {
    const savedItem = items[index];
    if (savedItem.productId === normalizedItem.productId && (savedItem.selectedSpecs || '') === selectedSpecs) {
      existingIndex = index;
      break;
    }
  }
  const existingIds = new Set<number>();
  for (const existing of items) existingIds.add(existing.id);
  const savedItem: SavedForLaterItem = {
    ...normalizedItem,
    id: createLocalId(existingIds),
    quantity: normalizeSavedItemQuantity(normalizedItem.quantity),
    savedAt: Date.now(),
    sourceCartItemId: normalizedItem.id,
  };

  if (existingIndex >= 0) {
    const mergedItem = {
      ...items[existingIndex],
      ...savedItem,
      quantity: normalizeSavedItemQuantity(items[existingIndex].quantity + savedItem.quantity),
    };
    const nextItems = [...items];
    nextItems[existingIndex] = mergedItem;
    return writeSavedItems(nextItems, { source: 'local' }) ? mergedItem : null;
  }

  return writeSavedItems([savedItem, ...items].slice(0, MAX_SAVED_ITEMS), { source: 'local' }) ? savedItem : null;
};

export const removeSavedForLaterItem = (itemId: number) => {
  const normalizedItemId = normalizeSafeInteger(itemId);
  const storedItems = readSavedItems();
  if (normalizedItemId === null) {
    writeSavedItems(storedItems, { source: 'local' });
    return storedItems;
  }
  const items: SavedForLaterItem[] = [];
  for (const item of storedItems) {
    if (item.id !== normalizedItemId) items.push(item);
  }
  return writeSavedItems(items, { source: 'local' }) ? items : storedItems;
};

export const removeSavedForLaterProduct = (productId: number, selectedSpecs?: string | null) => {
  const normalizedProductId = normalizePositiveInteger(productId);
  const normalizedSpecs = selectedSpecs ? String(selectedSpecs).trim().slice(0, 600) : '';
  if (normalizedProductId === null) return readSavedItems();
  const storedItems = readSavedItems();
  const items: SavedForLaterItem[] = [];
  for (const item of storedItems) {
    if (item.productId !== normalizedProductId || (item.selectedSpecs || '') !== normalizedSpecs) items.push(item);
  }
  return writeSavedItems(items, { source: 'local' }) ? items : storedItems;
};

export const moveGuestSavedItemToCart = (itemId: number, fallbackName?: string) => {
  const saved = readSavedItems();
  const item = saved.find(row => row.id === itemId);
  if (!item) return false;
  const previous = getGuestCartItems();
  const added = addGuestCartItem({
    ...item, id: item.productId, name: item.productName || fallbackName, status: item.productStatus,
  }, item.quantity, item.selectedSpecs, item.price, { requireFullQuantity: true });
  if (!added) return false;
  // Commit both local lists before any async product refresh or navigation.
  if (writeSavedItems(saved.filter(row => row.id !== itemId), { source: 'local' })) return true;
  if (!replaceGuestCartItems(previous)) {
    reportNonBlockingError('saveForLater.rollbackGuestCart', new Error('Guest cart rollback failed'));
  }
  return false;
};

export const clearSavedForLaterItems = () => {
  resetSavedForLaterCache();
  return writeSavedItems([], { source: 'clear' });
};

export const loadSavedForLaterItems = async (
  options?: { force?: boolean; signal?: AbortSignal },
): Promise<SavedForLaterItem[]> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    return readSavedItems();
  }
  if (!options?.force && cachedAuthHydrated && cachedAuthSavedItems !== null && cachedAuthToken === token) {
    return [...cachedAuthSavedItems];
  }
  if (!options?.force && !options?.signal && inFlightAuthLoad && inFlightAuthToken === token) {
    const items = await inFlightAuthLoad;
    return [...items];
  }
  const request = loadCartApi()
    .then((cartApi) => cartApi.listSaved(options?.signal ? { signal: options.signal } : undefined))
    .then((response) => {
      const hasArrayPayload = Array.isArray(response?.data);
      const mapped = mapSavedCartItemList(response?.data);
      if (getAuthToken() === token) {
        if (hasArrayPayload || cachedAuthSavedItems === null) {
          cachedAuthToken = token;
          cachedAuthSavedItems = mapped;
          cachedAuthHydrated = hasArrayPayload;
          emitSavedItemsUpdated('remote', mapped.length);
        }
      }
      return hasArrayPayload || cachedAuthSavedItems === null ? mapped : [...cachedAuthSavedItems];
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
  return [...resolved];
};

export const syncGuestSavedItemsToAccount = async (
  options?: { signal?: AbortSignal },
): Promise<SavedForLaterItem[]> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    return readSavedItems();
  }
  const localItems = readSavedItems();
  const requestOptions = options?.signal ? { signal: options.signal } : undefined;
  const payloads: SavedCartItemPayload[] = localItems.map((item) => ({
    productId: item.productId,
    quantity: item.quantity,
    ...(item.selectedSpecs ? { selectedSpecs: item.selectedSpecs } : {}),
  }));
  const cartApi = await loadCartApi();
  const response = payloads.length > 0
    ? await cartApi.syncSaved(payloads, requestOptions)
    : await cartApi.listSaved(requestOptions);
  const mapped = mapSavedCartItemList(response?.data);
  if (payloads.length > 0) {
    writeSavedItems([], { silent: true });
  }
  if (getAuthToken() === token) {
    cachedAuthToken = token;
    cachedAuthSavedItems = mapped;
    cachedAuthHydrated = true;
    emitSavedItemsUpdated('sync', mapped.length);
  }
  return [...mapped];
};

export const saveItemForLaterAccountAware = async (
  item: CartItem,
  options?: { signal?: AbortSignal },
): Promise<SavedForLaterItem | null> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    return saveCartItemForLater(item);
  }
  const productId = normalizePositiveInteger(item?.productId);
  if (productId === null) {
    return null;
  }
  const cartApi = await loadCartApi();
  const response = await cartApi.saveForLater(
    {
      productId,
      quantity: normalizeSavedItemQuantity(item.quantity),
      selectedSpecs: item.selectedSpecs,
    },
    options?.signal ? { signal: options.signal } : undefined,
  );
  const saved = mapSavedCartItemDto(response?.data, item);
  if (!saved) return null;
  if (getAuthToken() === token) {
    if (cachedAuthSavedItems !== null) {
      const next = [saved, ...cachedAuthSavedItems.filter((entry) => entry.id !== saved.id)];
      cachedAuthToken = token;
      cachedAuthSavedItems = next;
      emitSavedItemsUpdated('remote', next.length);
    } else {
      cachedAuthToken = token;
      cachedAuthSavedItems = [saved];
      cachedAuthHydrated = false;
      emitSavedItemsUpdated('remote', 1);
      void loadSavedForLaterItems({ force: true }).catch((error) => {
        reportNonBlockingError('saveForLater.reconcileAfterSave', error);
      });
    }
  }
  return saved;
};

export const removeSavedItemAccountAware = async (
  itemId: number,
  options?: { signal?: AbortSignal },
): Promise<SavedForLaterItem[]> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    return removeSavedForLaterItem(itemId);
  }
  const normalizedId = normalizePositiveInteger(itemId);
  if (normalizedId === null) {
    return getActiveSavedForLaterItems();
  }
  const cartApi = await loadCartApi();
  await cartApi.removeSaved(
    normalizedId,
    options?.signal ? { signal: options.signal } : undefined,
  );
  if (getAuthToken() === token) {
    if (cachedAuthSavedItems !== null) {
      const next = cachedAuthSavedItems.filter((entry) => entry.id !== normalizedId);
      cachedAuthToken = token;
      cachedAuthSavedItems = next;
      emitSavedItemsUpdated('remote', next.length);
      return [...next];
    }
    cachedAuthToken = null;
    cachedAuthSavedItems = null;
    emitSavedItemsUpdated('remote', 0);
  }
  return [];
};

export const moveSavedItemToCartAccountAware = async (
  itemId: number,
  options?: { signal?: AbortSignal },
): Promise<{ moved: boolean; items: SavedForLaterItem[]; cartItems?: CartItem[] }> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    const moved = moveGuestSavedItemToCart(itemId);
    return { moved, items: readSavedItems(), cartItems: getGuestCartItems() };
  }
  const normalizedId = normalizePositiveInteger(itemId);
  if (normalizedId === null) {
    return { moved: false, items: getActiveSavedForLaterItems() };
  }
  const cartApi = await loadCartApi();
  const response = await cartApi.moveSavedToCart(
    normalizedId,
    options?.signal ? { signal: options.signal } : undefined,
  );
  const data = response?.data;
  const hasAuthoritativeSavedItems = Array.isArray(data?.savedItems);
  const nextItems = hasAuthoritativeSavedItems
    ? mapSavedCartItemList(data.savedItems)
    : cachedAuthSavedItems !== null
      ? cachedAuthSavedItems.filter((entry) => entry.id !== normalizedId)
      : [];
  if (getAuthToken() === token) {
    if (hasAuthoritativeSavedItems || cachedAuthSavedItems !== null) {
      cachedAuthToken = token;
      cachedAuthSavedItems = nextItems;
      if (hasAuthoritativeSavedItems) {
        cachedAuthHydrated = true;
      }
    } else {
      cachedAuthToken = null;
      cachedAuthSavedItems = null;
      cachedAuthHydrated = false;
    }
    emitSavedItemsUpdated('remote', nextItems.length);
  }
  return {
    moved: true,
    items: [...nextItems],
    cartItems: Array.isArray(data?.cartItems) ? data.cartItems : undefined,
  };
};

export const clearSavedItemsAccountAware = async (
  options?: { signal?: AbortSignal },
): Promise<SavedForLaterItem[]> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    return clearSavedForLaterItems() ? [] : readSavedItems();
  }
  const cartApi = await loadCartApi();
  await cartApi.clearSaved(options?.signal ? { signal: options.signal } : undefined);
  if (getAuthToken() === token) {
    cachedAuthToken = token;
    cachedAuthSavedItems = [];
    cachedAuthHydrated = true;
    emitSavedItemsUpdated('clear', 0);
  }
  return [];
};

export const moveAllSavedItemsToCartAccountAware = async (
  options?: { signal?: AbortSignal },
): Promise<{
  movedCount: number;
  skippedCount: number;
  skippedItems: Array<{ id: number; productId: number; productName?: string; reason?: string }>;
  items: SavedForLaterItem[];
  cartItems?: CartItem[];
}> => {
  const token = ensureAuthCacheForCurrentToken();
  if (!token) {
    const items = readSavedItems();
    const skippedItems = items.filter(item => !moveGuestSavedItemToCart(item.id))
      .map(({ id, productId, productName }) => ({ id, productId, productName }));
    return { movedCount: items.length - skippedItems.length, skippedCount: skippedItems.length,
      skippedItems, items: readSavedItems(), cartItems: getGuestCartItems() };
  }
  const cartApi = await loadCartApi();
  const response = await cartApi.moveAllSavedToCart(options?.signal ? { signal: options.signal } : undefined);
  const data = response?.data;
  const nextItems = Array.isArray(data?.savedItems) ? mapSavedCartItemList(data.savedItems) : [];
  if (getAuthToken() === token) {
    cachedAuthToken = token;
    cachedAuthSavedItems = nextItems;
    cachedAuthHydrated = true;
    emitSavedItemsUpdated('remote', nextItems.length);
  }
  return {
    movedCount: Number(data?.movedCount ?? 0),
    skippedCount: Number(data?.skippedCount ?? 0),
    skippedItems: Array.isArray(data?.skippedItems) ? data.skippedItems : [],
    items: [...nextItems],
    cartItems: Array.isArray(data?.cartItems) ? data.cartItems : undefined,
  };
};
