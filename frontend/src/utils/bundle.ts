import type { ProductBundleItem, ProductPublic } from '../types';

const MAX_BUNDLE_ITEM_QUANTITY = 99;

export const previewBundleInventory = (
  items: Array<{ name?: unknown; quantity?: unknown }>, override: number | null | undefined, stocks: number[],
) => {
  const automatic = items.reduce((sum, row) => String(row?.name || '').trim()
    ? sum + normalizeBundleQuantity(row.quantity) : sum, 0);
  const units = override ?? automatic;
  const available = units > 0 ? stocks.reduce((sum, stock) => sum + Math.floor(Math.max(0, stock) / units), 0) : 0;
  return { automatic, units, available };
};

export const getBundleStock = (product: ProductPublic, stock?: number) => {
  if (stock == null) return undefined;
  const configured = Number(product.bundle?.stockUnits ?? product.specifications?.['bundle.stockUnits']);
  const units = Number.isSafeInteger(configured) && configured > 0 ? configured
    : getBundleInfo(product)?.items.reduce((sum, item) => sum + (item.quantity || 1), 0) || 1;
  return Math.max(0, Math.floor(stock / units));
};

const normalizeBundleQuantity = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 1;
  return Math.max(1, Math.min(Math.floor(numeric), MAX_BUNDLE_ITEM_QUANTITY));
};

const parseBundleItems = (value?: string): ProductBundleItem[] => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    const items: ProductBundleItem[] = [];
    parsed.forEach((item) => {
      const normalized = {
        name: String(item?.name || '').trim(),
        quantity: normalizeBundleQuantity(item?.quantity),
        productId: Number.isSafeInteger(Number(item?.productId)) && Number(item.productId) > 0 ? Number(item.productId) : undefined,
      };
      if (normalized.name) items.push(normalized);
    });
    return items;
  } catch (_error) {
    const items: ProductBundleItem[] = [];
    value.split(/[+,\n,，、]/).forEach((name) => {
      const normalizedName = name.trim();
      if (normalizedName) items.push({ name: normalizedName, quantity: 1 });
    });
    return items;
  }
};

export const getBundleInfo = (product?: ProductPublic | null) => {
  const directBundle = product?.bundle && typeof product.bundle === 'object' ? product.bundle : null;
  if (directBundle?.enabled) {
    const price = Number(directBundle.price || 0);
    const items: ProductBundleItem[] = [];
    if (Array.isArray(directBundle.items)) {
      directBundle.items.forEach((item) => {
        const normalized = {
          name: String(item?.name || '').trim(),
          quantity: normalizeBundleQuantity(item?.quantity),
          productId: Number.isSafeInteger(Number(item?.productId)) && Number(item.productId) > 0 ? Number(item.productId) : undefined,
        };
        if (normalized.name) items.push(normalized);
      });
    }
    if (Number.isFinite(price) && price > 0 && items.length > 0) {
      return {
        price,
        title: String(directBundle.title || product?.name || 'Bundle').trim() || 'Bundle',
        items,
      };
    }
  }

  const specs = product?.specifications || {};
  const enabled = String(specs['bundle.enabled'] || '').toLowerCase() === 'true';
  const price = Number(specs['bundle.price'] || 0);
  const items = parseBundleItems(specs['bundle.items']);
  if (!enabled || !Number.isFinite(price) || price <= 0 || items.length === 0) {
    return null;
  }
  return {
    price,
    title: String(specs['bundle.title'] || product?.name || 'Bundle').trim() || 'Bundle',
    items,
  };
};

export const bundleItemsLabel = (items: Array<{ name?: string; quantity?: number }>) => items
  .filter(item => typeof item?.name === 'string' && item.name.trim())
  .map(item => `${item.name!.trim()} x${normalizeBundleQuantity(item.quantity)}`)
  .join(', ');

export const formatStoredBundleItems = (value: string) => {
  if (!value.startsWith('[') && !value.startsWith('{')) return value;
  try {
    const items = JSON.parse(value);
    return Array.isArray(items) ? bundleItemsLabel(items) : '';
  } catch (_error) {
    return '';
  }
};

export const buildBundleSpecs = (product: ProductPublic, options: Record<string, string> = {}, variantSku?: string) => {
  const bundle = getBundleInfo(product);
  if (!bundle) return undefined;
  return JSON.stringify({
    ...options,
    ...(variantSku ? { _variantSku: variantSku } : {}),
    _purchaseMode: 'bundle',
    _bundleTitle: bundle.title,
    _bundleItems: bundleItemsLabel(bundle.items),
  });
};
