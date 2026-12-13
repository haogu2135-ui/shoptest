import { createContext } from 'react';
import type { BoughtTogetherProduct, ProductPublic as Product } from '../types';
import { getLocalizedOptionLabel } from '../utils/localizedProductOptions';
import { getBundleInfo } from '../utils/bundle';
import { getProductOptionGroups, getProductVariants, needsOptionSelection } from '../utils/productOptions';

export type FbtVariantChoice = {
  key: string;
  label: string;
  options: Record<string, string>;
  sku?: string;
  price: number;
  stock?: number;
  imageUrl?: string;
  specsPayload: string;
};

const buildVariantChoiceKey = (options: Record<string, string>, sku?: string): string => {
  const entries = Object.keys(options)
    .sort()
    .map((name) => `${name}=${options[name]}`);
  if (sku) {
    entries.push(`sku=${sku}`);
  }
  return entries.join('|');
};

export const getFbtInlineChoices = (
  item: BoughtTogetherProduct,
  language = 'en',
): FbtVariantChoice[] => {
  if (getBundleInfo(item) || !needsOptionSelection(item)) {
    return [];
  }
  const optionGroups = getProductOptionGroups(item);
  const variants = getProductVariants(item);
  const fallbackPrice = Number(item.effectivePrice ?? item.price ?? 0);

  if (variants.length > 0) {
    const choices: FbtVariantChoice[] = [];
    const seenKeys = new Set<string>();
    for (const variant of variants) {
      if (variant.stock !== undefined && variant.stock <= 0) {
        continue;
      }
      const variantOptions = variant.options || {};
      if (
        optionGroups.length > 0
        && !optionGroups.every((group) => Boolean(String(variantOptions[group.name] || '').trim()))
      ) {
        continue;
      }
      const key = buildVariantChoiceKey(variantOptions, variant.sku);
      if (!key || seenKeys.has(key)) {
        continue;
      }
      seenKeys.add(key);
      const labelParts = optionGroups.length > 0
        ? optionGroups.map((group) => getLocalizedOptionLabel(variantOptions[group.name], language))
        : Object.values(variantOptions).map((value) => getLocalizedOptionLabel(value, language));
      const price = Number.isFinite(Number(variant.price)) && Number(variant.price) > 0
        ? Number(variant.price)
        : fallbackPrice;
      choices.push({
        key,
        label: labelParts.join(' / '),
        options: { ...variantOptions },
        sku: variant.sku,
        price,
        stock: variant.stock,
        imageUrl: variant.imageUrl,
        specsPayload: JSON.stringify({
          ...variantOptions,
          ...(variant.sku ? { _variantSku: variant.sku } : {}),
        }),
      });
    }
    return choices;
  }

  if (optionGroups.length === 1) {
    const [group] = optionGroups;
    return group.values.map((value) => {
      const options = { [group.name]: value };
      return {
        key: buildVariantChoiceKey(options),
        label: getLocalizedOptionLabel(value, language),
        options,
        price: fallbackPrice,
        stock: item.stock,
        specsPayload: JSON.stringify(options),
      };
    });
  }

  return [];
};

export const resolveSelectedFbtChoice = (
  item: BoughtTogetherProduct,
  selectedKey: string | undefined,
  language = 'en',
): FbtVariantChoice | null => {
  if (!selectedKey) {
    return null;
  }
  return getFbtInlineChoices(item, language).find((choice) => choice.key === selectedKey) || null;
};

export type ProductDetailFbtContextValue = {
  currentProduct: Product;
  currentProductInStock: boolean;
  currentProductPrice: number;
  fbtItems: BoughtTogetherProduct[];
  selectedIds: number[];
  selectedVariants: Record<number, string>;
  freeShippingThreshold?: number;
  language?: string;
  fbtAdding: boolean;
  onToggleItem: (productId: number) => void;
  onSelectVariant: (productId: number, choiceKey: string) => void;
  onSelectAll: () => void;
  onAddBundle: () => void | Promise<void>;
};

export const ProductDetailFbtContext = createContext<ProductDetailFbtContextValue | null>(null);
