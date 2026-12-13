import type { ProductPublic } from '../types';
import { getBundleInfo } from './bundle';
import { needsOptionSelection } from './productOptions';

// A variant selection does not decide between a single item and a bundle.
export const hasPendingPurchaseChoice = (product: ProductPublic, variantSelected = false) =>
  Boolean(getBundleInfo(product)) || (!variantSelected && needsOptionSelection(product));
