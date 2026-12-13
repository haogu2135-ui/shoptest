import type { CartItem, ProductPublic, ProductVariant } from '../types';
import { createGuestLineId } from './localIds';
import { dispatchDomEvent } from './domEvents';
import { getLocalStorageItem, setLocalStorageItem } from './safeStorage';
import { reportNonBlockingError } from './nonBlockingError';
import { normalizePositiveProductId } from './cartUi';
import { getProductOptionGroups, getProductVariants } from './productOptions';
import { parseSelectedSpecs } from './selectedSpecs';
import { getBundleInfo, getBundleStock } from './bundle';
import { getLocalizedProductValue } from './localizedProduct';

const GUEST_CART_KEY = 'shop-guest-cart';
const MAX_GUEST_CART_QUANTITY = 99;
const PRODUCT_RECONCILE_BATCH_SIZE = 40;

const normalizeStockLimit = (stock: unknown) => {
  const numeric = Number(stock);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.floor(numeric) : MAX_GUEST_CART_QUANTITY;
};

const normalizeGuestCartQuantity = (quantity: unknown, stock?: unknown) => {
  const numeric = Number(quantity);
  const requested = Number.isFinite(numeric) ? Math.floor(numeric) : 1;
  const maxByStock = normalizeStockLimit(stock);
  return Math.max(1, Math.min(requested, Math.max(1, Math.min(maxByStock, MAX_GUEST_CART_QUANTITY))));
};

const normalizeSafeId = (value: unknown) => {
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
};

const hasLocalStorage = () => {
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage);
  } catch (error) {
    reportNonBlockingError('guestCart.hasLocalStorage', error);
    return false;
  }
};

const normalizePrice = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
};

const normalizeOptionalNonNegativeMoney = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : undefined;
};

export type GuestCartProductInput = {
  id?: unknown;
  name?: unknown;
  imageUrl?: unknown;
  images?: unknown;
  price?: unknown;
  effectivePrice?: unknown;
  stock?: unknown;
  status?: unknown;
  freeShipping?: unknown;
  freeShippingThreshold?: unknown;
};

const EMPTY_PRODUCT_SNAPSHOT: GuestCartProductInput = {};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const toProductInput = (value: unknown): GuestCartProductInput => (
  isRecord(value) ? (value as GuestCartProductInput) : EMPTY_PRODUCT_SNAPSHOT
);

const normalizeOptionalStock = (stock: unknown) => (stock === undefined ? undefined : normalizeStockLimit(stock));

const normalizeProductStatus = (status: unknown) => {
  const normalized = String(status || '').trim().toUpperCase();
  return normalized || 'ACTIVE';
};

const resolveProductSnapshotImage = (product: GuestCartProductInput) => {
  const primary = String(product.imageUrl || '').trim();
  if (primary) return primary;
  let galleryImage = '';
  if (Array.isArray(product.images)) {
    for (const image of product.images) {
      const candidate = String(image || '').trim();
      if (candidate) {
        galleryImage = candidate;
        break;
      }
    }
  }
  return String(galleryImage || '').trim();
};

export type NormalizedGuestCartItem = CartItem & {
  readonly product?: never;
};

const isNormalizedGuestCartItem = (item: NormalizedGuestCartItem | null): item is NormalizedGuestCartItem => Boolean(item);

const normalizeCartItem = (item: unknown): NormalizedGuestCartItem | null => {
  const row = isRecord(item) ? item : {};
  const productSnapshot = toProductInput(row.product);
  const id = normalizeSafeId(row.id);
  const productId = normalizeSafeId(row.productId ?? productSnapshot.id);
  if (id === null || productId === null || productId <= 0) return null;
  const stock = row.stock === undefined ? productSnapshot.stock : row.stock;
  const productStatus = row.productStatus || productSnapshot.status;

  return {
    id,
    productId,
    quantity: normalizeGuestCartQuantity(row.quantity, stock),
    productName: String(row.productName || productSnapshot.name || '').trim(),
    imageUrl: row.imageUrl ? String(row.imageUrl).trim() : resolveProductSnapshotImage(productSnapshot),
    price: normalizePrice(row.price ?? productSnapshot.effectivePrice ?? productSnapshot.price),
    stock: normalizeOptionalStock(stock),
    productStatus: normalizeProductStatus(productStatus),
    freeShipping: Boolean(row.freeShipping ?? productSnapshot.freeShipping),
    freeShippingThreshold: normalizeOptionalNonNegativeMoney(row.freeShippingThreshold ?? productSnapshot.freeShippingThreshold),
    selectedSpecs: row.selectedSpecs ? String(row.selectedSpecs).trim() : undefined,
  };
};

const readGuestCart = (): NormalizedGuestCartItem[] => {
  try {
    const raw = getLocalStorageItem(GUEST_CART_KEY) || '[]';
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const normalizedItems: NormalizedGuestCartItem[] = [];
    let hasLegacyNestedProduct = false;
    for (const item of parsed) {
      if (isRecord(item) && Object.prototype.hasOwnProperty.call(item, 'product')) {
        hasLegacyNestedProduct = true;
      }
      const normalized = normalizeCartItem(item);
      if (isNormalizedGuestCartItem(normalized)) normalizedItems.push(normalized);
    }
    if (hasLegacyNestedProduct) {
      setLocalStorageItem(GUEST_CART_KEY, JSON.stringify(normalizedItems));
    }
    return normalizedItems;
  } catch (error) {
    reportNonBlockingError('guestCart.readGuestCart parse failed', error);
    return [];
  }
};

const writeGuestCart = (items: CartItem[]) => {
  const normalizedItems: NormalizedGuestCartItem[] = [];
  for (const item of items) {
    const normalized = normalizeCartItem(item);
    if (isNormalizedGuestCartItem(normalized)) normalizedItems.push(normalized);
  }
  const persisted = setLocalStorageItem(GUEST_CART_KEY, JSON.stringify(normalizedItems));
  if (!persisted && hasLocalStorage()) {
    reportNonBlockingError('guestCart.writeGuestCart persistence failed', new Error('Unable to persist guest cart'));
  }
  if (persisted) dispatchDomEvent('shop:cart-updated');
  return persisted;
};

/**
 * @invariant Returned rows are flat cart items. Legacy nested product snapshots
 * are consumed during normalization and never returned or persisted again.
 */
export const getGuestCartItems = (): NormalizedGuestCartItem[] => readGuestCart();

export const clearGuestCart = () => writeGuestCart([]);

export const replaceGuestCartItems = (items: CartItem[]) => writeGuestCart(items);

export const addGuestCartItem = (product: unknown, quantity = 1, selectedSpecs?: string, price?: number, options?: { requireFullQuantity: boolean }): CartItem | null => {
  const productInput = toProductInput(product);
  const items = readGuestCart();
  const productId = normalizePositiveProductId(productInput.id);
  const productName = String(productInput.name || '').trim();
  if (productId === null || !productName) {
    return null;
  }
  const normalizedSpecs = selectedSpecs ? String(selectedSpecs).trim() : undefined;
  const stockLimit = normalizeStockLimit(productInput.stock);
  if (stockLimit === 0) return null;
  const productStock = normalizeOptionalStock(productInput.stock);
  const productPrice = normalizePrice(price ?? productInput.effectivePrice ?? productInput.price);
  const normalizedQuantity = normalizeGuestCartQuantity(quantity, stockLimit);
  if (options?.requireFullQuantity && normalizedQuantity !== quantity) return null;
  let existingIndex = -1;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item.productId === productId && (item.selectedSpecs || '') === (normalizedSpecs || '')) {
      existingIndex = index;
      break;
    }
  }
  if (existingIndex >= 0) {
    const existing = items[existingIndex];
    const nextQuantity = normalizeGuestCartQuantity(existing.quantity + normalizedQuantity, stockLimit);
    if (nextQuantity <= existing.quantity || (options?.requireFullQuantity && nextQuantity - existing.quantity !== quantity)) return null;
    const updatedExisting: CartItem = {
      ...existing,
      productName,
      imageUrl: resolveProductSnapshotImage(productInput) || existing.imageUrl,
      quantity: nextQuantity,
      price: productPrice,
      stock: productStock,
      productStatus: normalizeProductStatus(productInput.status),
      freeShipping: Boolean(productInput.freeShipping),
      freeShippingThreshold: normalizeOptionalNonNegativeMoney(productInput.freeShippingThreshold),
    };
    items[existingIndex] = updatedExisting;
    return writeGuestCart(items) ? updatedExisting : null;
  }

  const existingIds = new Set<number>();
  for (const cartItem of items) existingIds.add(cartItem.id);
  const item: CartItem = {
    id: createGuestLineId(existingIds),
    productId,
    quantity: normalizedQuantity,
    productName,
    imageUrl: resolveProductSnapshotImage(productInput),
    price: productPrice,
    stock: productStock,
    productStatus: normalizeProductStatus(productInput.status),
    freeShipping: Boolean(productInput.freeShipping),
    freeShippingThreshold: normalizeOptionalNonNegativeMoney(productInput.freeShippingThreshold),
    selectedSpecs: normalizedSpecs,
  };
  return writeGuestCart([...items, item]) ? item : null;
};

export const updateGuestCartQuantity = (itemId: number, quantity: number) => {
  const items = readGuestCart();
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item.id === itemId) {
      items[index] = { ...item, quantity: normalizeGuestCartQuantity(quantity, item.stock) };
      return writeGuestCart(items) ? items : null;
    }
  }
  return null;
};

export const removeGuestCartItem = (itemId: number) => {
  const storedItems = readGuestCart();
  const items: NormalizedGuestCartItem[] = [];
  for (const item of storedItems) {
    if (item.id !== itemId) items.push(item);
  }
  return writeGuestCart(items) ? items : null;
};

export const removeGuestCartItems = (itemIds: number[]) => {
  const targetIds = new Set(itemIds);
  const items: NormalizedGuestCartItem[] = [];
  for (const item of readGuestCart()) {
    if (!targetIds.has(item.id)) items.push(item);
  }
  return writeGuestCart(items) ? items : null;
};

export type ReconcileGuestCartOptions = {
  signal?: AbortSignal;
  bypassCache?: boolean;
};

const extractSelectedOptionEntries = (selectedSpecs?: string): Record<string, string> => {
  const parsed = parseSelectedSpecs(selectedSpecs);
  const options: Record<string, string> = {};
  for (const key of Object.keys(parsed)) {
    if (key.startsWith('_')) continue;
    const value = parsed[key];
    if (value) options[key] = value;
  }
  return options;
};

const findMatchingProductVariant = (
  variants: ProductVariant[],
  selectedOptions: Record<string, string>,
): ProductVariant | null => {
  const selectedKeys = Object.keys(selectedOptions);
  if (selectedKeys.length === 0) return null;
  for (const variant of variants) {
    const variantOptions = variant.options || {};
    const variantKeys = Object.keys(variantOptions);
    if (variantKeys.length !== selectedKeys.length) continue;
    let matches = true;
    for (const key of variantKeys) {
      if (variantOptions[key] !== selectedOptions[key]) {
        matches = false;
        break;
      }
    }
    if (matches) return variant;
  }
  return null;
};

export const reconcileSingleGuestCartItem = (
  item: NormalizedGuestCartItem,
  product: ProductPublic | undefined,
): NormalizedGuestCartItem => {
  if (!product) {
    return {
      ...item,
      productStatus: 'INACTIVE',
      stock: 0,
    };
  }

  const rawStatus = normalizeProductStatus(product.status);
  const language = getLocalStorageItem('shop-language');
  const productName = language === 'zh' || language === 'es' || language === 'en'
    ? getLocalizedProductValue({ ...product, name: product.name || item.productName }, language, 'name')
    : String(product.name || item.productName || '').trim();
  const baseImageUrl = resolveProductSnapshotImage(product) || item.imageUrl;
  const freeShipping = Boolean(product.freeShipping);
  const freeShippingThreshold = normalizeOptionalNonNegativeMoney(product.freeShippingThreshold);
  const basePrice = normalizePrice(product.effectivePrice ?? product.price);
  const baseStock = normalizeOptionalStock(product.stock);

  if (rawStatus !== 'ACTIVE') {
    return {
      ...item,
      productName,
      imageUrl: baseImageUrl,
      price: basePrice,
      stock: 0,
      productStatus: 'INACTIVE',
      freeShipping,
      freeShippingThreshold,
    };
  }

  const parsedSpecs = parseSelectedSpecs(item.selectedSpecs);
  const selectedOptions = extractSelectedOptionEntries(item.selectedSpecs);
  const variants = getProductVariants(product);
  const optionGroups = getProductOptionGroups(product);
  const purchaseMode = parsedSpecs._purchaseMode;

  let resolvedPrice = basePrice;
  let resolvedStock = baseStock;
  let resolvedImageUrl = baseImageUrl;
  let resolvedStatus = 'ACTIVE';

  if (purchaseMode === 'bundle') {
    const bundlePrice = product.bundle?.enabled === false ? 0 : normalizePrice(getBundleInfo(product)?.price);
    if (bundlePrice > 0) {
      resolvedPrice = bundlePrice;
    } else {
      resolvedStatus = 'INACTIVE';
      resolvedStock = 0;
    }
  }

  if (resolvedStatus === 'ACTIVE') {
    for (const group of optionGroups) {
      const chosenValue = selectedOptions[group.name];
      if (!chosenValue || (group.values.length > 0 && !group.values.includes(chosenValue))) {
        resolvedStatus = 'INACTIVE';
        resolvedStock = 0;
        break;
      }
    }
  }

  if (!variants.length && (parsedSpecs._variantSku || Object.keys(selectedOptions).some(
    name => !optionGroups.some(group => group.name === name),
  ))) {
    resolvedStatus = 'INACTIVE';
    resolvedStock = 0;
  }
  if (resolvedStatus === 'ACTIVE' && variants.length > 0) {
    const matchedVariant = findMatchingProductVariant(variants, selectedOptions);
    if (!matchedVariant || (parsedSpecs._variantSku && matchedVariant.sku !== parsedSpecs._variantSku)) {
      resolvedStatus = 'INACTIVE';
      resolvedStock = 0;
    } else {
      if (purchaseMode !== 'bundle') {
        const variantPrice = normalizePrice(matchedVariant.price);
        if (variantPrice > 0) resolvedPrice = variantPrice;
      }
      if (matchedVariant.stock !== undefined) {
        resolvedStock = normalizeStockLimit(matchedVariant.stock);
      }
      if (matchedVariant.imageUrl) {
        resolvedImageUrl = matchedVariant.imageUrl;
      }
    }
  }

  if (purchaseMode === 'bundle' && resolvedStatus === 'ACTIVE') {
    resolvedStock = getBundleStock(product, resolvedStock) ?? 0;
  }
  const nextQuantity = resolvedStatus === 'ACTIVE'
    ? normalizeGuestCartQuantity(item.quantity, resolvedStock)
    : item.quantity;

  return {
    ...item,
    quantity: nextQuantity,
    productName,
    imageUrl: resolvedImageUrl,
    price: resolvedPrice,
    stock: resolvedStock,
    productStatus: resolvedStatus,
    freeShipping,
    freeShippingThreshold,
  };
};

const areGuestCartItemsEqual = (left: NormalizedGuestCartItem, right: NormalizedGuestCartItem) => (
  left.id === right.id
  && left.productId === right.productId
  && left.quantity === right.quantity
  && left.productName === right.productName
  && left.imageUrl === right.imageUrl
  && left.price === right.price
  && left.stock === right.stock
  && left.productStatus === right.productStatus
  && left.freeShipping === right.freeShipping
  && left.freeShippingThreshold === right.freeShippingThreshold
  && left.selectedSpecs === right.selectedSpecs
);

export const reconcileGuestCartWithProducts = async (
  options?: ReconcileGuestCartOptions,
): Promise<NormalizedGuestCartItem[]> => {
  const initialItems = readGuestCart();
  if (initialItems.length === 0 || options?.signal?.aborted) {
    return initialItems;
  }

  const requestedIds = new Set<number>();
  for (const item of initialItems) {
    const productId = normalizePositiveProductId(item.productId);
    if (productId !== null) requestedIds.add(productId);
  }
  if (requestedIds.size === 0) {
    return initialItems;
  }
  const productById = await loadGuestCartProducts(Array.from(requestedIds), options);
  return applyGuestCartProducts(requestedIds, productById, options);
};

export const loadGuestCartProducts = async (productIds: number[], options?: ReconcileGuestCartOptions) => {
  const uniqueProductIds = Array.from(new Set(productIds.filter(id => Number.isSafeInteger(id) && id > 0)));
  // Local cart operations also run during auth cleanup, before the API is initialized.
  const { productApi } = await import('../api');
  const productById = new Map<number, ProductPublic>();
  for (let start = 0; start < uniqueProductIds.length; start += PRODUCT_RECONCILE_BATCH_SIZE) {
    if (options?.signal?.aborted) {
      break;
    }
    const batch = uniqueProductIds.slice(start, start + PRODUCT_RECONCILE_BATCH_SIZE);
    const response = await productApi.getByIds(batch, {
      signal: options?.signal,
      bypassCache: options?.bypassCache,
    });
    if (options?.signal?.aborted) {
      break;
    }
    const fetchedProducts = response?.data;
    if (!Array.isArray(fetchedProducts)) throw new Error('Invalid guest cart product response');
    for (const product of fetchedProducts) {
      const productId = normalizePositiveProductId(product?.id);
      const price = product?.effectivePrice ?? product?.price;
      if (productId === null || !batch.includes(productId) || productById.has(productId)
        || !Number.isSafeInteger(product.stock) || product.stock < 0
        || !Number.isFinite(price) || price < 0) {
        throw new Error('Invalid guest cart stock or price');
      }
      productById.set(productId, product);
    }
  }

  return productById;
};

const applyGuestCartProducts = (
  requestedIds: Set<number>, productById: Map<number, ProductPublic>, options?: ReconcileGuestCartOptions,
) => {
  const latestItems = readGuestCart();
  if (latestItems.length === 0 || options?.signal?.aborted) {
    return latestItems;
  }

  let changed = false;
  const reconciledItems: NormalizedGuestCartItem[] = [];
  for (const item of latestItems) {
    if (!requestedIds.has(item.productId)) {
      reconciledItems.push(item);
      continue;
    }
    const nextItem = reconcileSingleGuestCartItem(item, productById.get(item.productId));
    if (!areGuestCartItemsEqual(item, nextItem)) {
      changed = true;
    }
    reconciledItems.push(nextItem);
  }

  if (changed) {
    const persisted = setLocalStorageItem(GUEST_CART_KEY, JSON.stringify(reconciledItems));
    if (!persisted && hasLocalStorage()) {
      reportNonBlockingError('guestCart.reconcileGuestCartWithProducts persistence failed', new Error('Unable to persist guest cart'));
    }
    dispatchDomEvent('shop:cart-updated', { items: reconciledItems });
  }

  return reconciledItems;
};
