import { createContext } from 'react';
import type { BoughtTogetherProduct, ProductPublic as Product } from '../types';

export type ProductDetailFbtContextValue = {
  currentProduct: Product;
  currentProductInStock: boolean;
  currentProductPrice: number;
  fbtItems: BoughtTogetherProduct[];
  selectedIds: number[];
  fbtAdding: boolean;
  onToggleItem: (productId: number) => void;
  onSelectAll: () => void;
  onAddBundle: () => void | Promise<void>;
};

export const ProductDetailFbtContext = createContext<ProductDetailFbtContextValue | null>(null);
