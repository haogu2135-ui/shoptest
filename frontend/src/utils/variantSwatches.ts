import type { ProductPublic, ProductVariant } from '../types';

export const variantDiscountPercent = (original: number | undefined, price: number) =>
  original && original > price ? Math.floor((original - price) * 100 / original) : 0;

export const buildVariantCartProduct = (product: ProductPublic, variant: ProductVariant): ProductPublic => ({
  ...product,
  price: variant.price,
  effectivePrice: variant.price,
  stock: variant.stock ?? product.stock,
  imageUrl: variant.imageUrl || product.imageUrl,
});

export const MAX_CARD_VARIANT_SWATCHES = 4;

export const VARIANT_SWATCH_COLOR_MAP: Record<string, string> = {
  black: '#1f2937',
  negro: '#1f2937',
  黑: '#1f2937',
  黑色: '#1f2937',
  white: '#f8fafc',
  blanco: '#f8fafc',
  白: '#f8fafc',
  白色: '#f8fafc',
  blue: '#2563eb',
  azul: '#2563eb',
  蓝: '#2563eb',
  蓝色: '#2563eb',
  navy: '#1e3a8a',
  red: '#dc2626',
  rojo: '#dc2626',
  红: '#dc2626',
  红色: '#dc2626',
  pink: '#ec4899',
  rosa: '#ec4899',
  粉: '#ec4899',
  粉色: '#ec4899',
  green: '#16a34a',
  verde: '#16a34a',
  绿: '#16a34a',
  绿色: '#16a34a',
  yellow: '#eab308',
  amarillo: '#eab308',
  黄: '#eab308',
  黄色: '#eab308',
  orange: '#ea580c',
  naranja: '#ea580c',
  橙: '#ea580c',
  purple: '#9333ea',
  morado: '#9333ea',
  紫: '#9333ea',
  brown: '#92400e',
  cafe: '#92400e',
  café: '#92400e',
  marron: '#92400e',
  棕: '#92400e',
  beige: '#d6c7b2',
  gray: '#6b7280',
  grey: '#6b7280',
  gris: '#6b7280',
  灰: '#6b7280',
  teal: '#0d9488',
  gold: '#d97706',
  silver: '#9ca3af',
  cream: '#fef3c7',
  coral: '#fb7185',
  mint: '#34d399',
  khaki: '#c2b280',
};

export const resolveVariantSwatchLabel = (variant: ProductVariant, fallbackIndex: number): string => {
  const values = Object.values(variant.options || {})
    .map((item) => String(item || '').trim())
    .filter(Boolean);
  if (values.length > 0) return values.join(' / ');
  if (variant.sku) return variant.sku;
  return `#${fallbackIndex + 1}`;
};

export const resolveVariantSwatchColor = (variant: ProductVariant): string | null => {
  for (const [key, rawValue] of Object.entries(variant.options || {})) {
    const normalizedValue = String(rawValue || '').trim().toLowerCase();
    if (!normalizedValue) continue;
    if (VARIANT_SWATCH_COLOR_MAP[normalizedValue]) {
      return VARIANT_SWATCH_COLOR_MAP[normalizedValue];
    }
    if (/color|colour|颜色|色/i.test(key)) {
      for (const [token, hex] of Object.entries(VARIANT_SWATCH_COLOR_MAP)) {
        if (normalizedValue.includes(token)) return hex;
      }
    }
  }
  return null;
};

export const buildVariantQueryParam = (variant: ProductVariant): string => {
  if (variant.sku && variant.sku.trim()) return variant.sku.trim();
  return Object.entries(variant.options || {})
    .map(([key, value]) => `${key}=${value}`)
    .join(',');
};

export const buildVariantSelectedSpecs = (variant: ProductVariant): Record<string, string> => {
  const specs: Record<string, string> = {};
  for (const [key, value] of Object.entries(variant.options || {})) {
    const normalizedKey = String(key || '').trim();
    const normalizedValue = String(value || '').trim();
    if (normalizedKey && normalizedValue) {
      specs[normalizedKey] = normalizedValue;
    }
  }
  const normalizedSku = String(variant.sku || '').trim();
  if (normalizedSku) {
    specs._variantSku = normalizedSku;
  }
  return specs;
};

export const getVisibleVariantSwatches = (
  variants: readonly ProductVariant[],
  maxCount = MAX_CARD_VARIANT_SWATCHES,
): { visibleVariants: ProductVariant[]; overflowCount: number } => {
  const safeMax = Math.max(0, Math.floor(maxCount));
  const visibleVariants = variants.slice(0, safeMax);
  return {
    visibleVariants,
    overflowCount: Math.max(0, variants.length - visibleVariants.length),
  };
};
