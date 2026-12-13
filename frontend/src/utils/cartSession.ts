import type { CartItem } from '../types';
import { reportNonBlockingError } from './nonBlockingError';
import { getLocalStorageItem, getSessionStorageItem, removeSessionStorageItem, setSessionStorageItem } from './safeStorage';

const CHECKOUT_CART_ITEM_IDS_KEY = 'checkoutCartItemIds';

const normalizeCheckoutCartItemIds = <T>(
  values: Iterable<T>,
  guest: boolean,
  getId: (value: T) => unknown = (value) => value,
): number[] => {
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const value of Array.from(values)) {
    const id = Number(getId(value));
    // New guest rows have negative local IDs. Older guest snapshots may use positive IDs.
    if (!Number.isSafeInteger(id) || id === 0 || (!guest && id < 0) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
};

const removeLegacyCheckoutCartItemIds = (token: string | null, currentKey: string) => {
  if (!token) return;
  const legacyTokenKey = getTokenScopedCheckoutCartItemIdsKey(token);
  if (legacyTokenKey !== currentKey) {
    removeSessionStorageItem(legacyTokenKey);
  }
};

const getTokenScopedCheckoutCartItemIdsKey = (token: string) => {
  let hash = 0;
  for (let index = 0; index < token.length; index += 1) {
    hash = (hash * 31 + token.charCodeAt(index)) >>> 0;
  }
  return `${CHECKOUT_CART_ITEM_IDS_KEY}:auth:${hash.toString(36)}`;
};

const getCheckoutCartItemIdsKey = (token = getLocalStorageItem('token')) => {
  if (!token) return `${CHECKOUT_CART_ITEM_IDS_KEY}:guest`;
  const userId = Number(getLocalStorageItem('userId'));
  if (Number.isFinite(userId) && userId > 0) {
    return `${CHECKOUT_CART_ITEM_IDS_KEY}:auth:${userId}`;
  }
  return getTokenScopedCheckoutCartItemIdsKey(token);
};

export const getAuthenticatedCartUserId = () => {
  const token = getLocalStorageItem('token');
  const userId = Number(getLocalStorageItem('userId'));
  return token && Number.isFinite(userId) && userId > 0 ? userId : null;
};

export const hasAuthenticatedCartSession = () => Boolean(getLocalStorageItem('token'));

export const readCheckoutCartItemIds = () => {
  try {
    const token = getLocalStorageItem('token');
    const currentKey = getCheckoutCartItemIdsKey(token);
    const legacyTokenKey = token ? getTokenScopedCheckoutCartItemIdsKey(token) : null;
    const raw = getSessionStorageItem(currentKey)
      ?? (legacyTokenKey && legacyTokenKey !== currentKey ? getSessionStorageItem(legacyTokenKey) : null)
      ?? getSessionStorageItem(CHECKOUT_CART_ITEM_IDS_KEY);
    if (raw === null) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const ids = normalizeCheckoutCartItemIds(parsed, !token);
    return parsed.length && !ids.length ? null : ids;
  } catch (error) {
    reportNonBlockingError('cartSession.readCheckoutCartItemIds', error);
    return null;
  }
};

export const syncCheckoutCartItemIds = (items: Pick<CartItem, 'id'>[]) => {
  try {
    const token = getLocalStorageItem('token');
    const currentKey = getCheckoutCartItemIdsKey(token);
    const ids = normalizeCheckoutCartItemIds(items, !token, (item) => item?.id);
    const serialized = JSON.stringify(ids);
    if (!setSessionStorageItem(currentKey, serialized) || getSessionStorageItem(currentKey) !== serialized) return false;
    removeLegacyCheckoutCartItemIds(token, currentKey);
    removeSessionStorageItem(CHECKOUT_CART_ITEM_IDS_KEY);
    return ids.length === items.length;
  } catch (error) {
    reportNonBlockingError('cartSession.saveCheckoutCartItemIds', error);
    return false;
  }
};

export const clearCheckoutCartItemIds = () => {
  try {
    const token = getLocalStorageItem('token');
    const currentKey = getCheckoutCartItemIdsKey(token);
    removeSessionStorageItem(currentKey);
    removeLegacyCheckoutCartItemIds(token, currentKey);
    removeSessionStorageItem(CHECKOUT_CART_ITEM_IDS_KEY);
  } catch (error) {
    reportNonBlockingError('cartSession.clearCheckoutCartItemIds', error);
  }
};
