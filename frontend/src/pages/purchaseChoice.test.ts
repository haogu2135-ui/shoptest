import type { ProductPublic } from '../types';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { buildCompareDecision } from './productCompareHelpers';
import { deriveHistoryInsights, resolveHistoryNextActionDescriptor } from './browsingHistoryHelpers';
import { deriveStockAlertInsights } from './stockAlertsHelpers';
import { getFbtInlineChoices, resolveSelectedFbtChoice } from './productDetailFbtContext';

const plain: ProductPublic = {
  id: 1, name: 'Bowl', price: 100, stock: 6, categoryId: 3, imageUrl: '', description: '',
};
const bundle = { enabled: true, price: 80, items: [{ name: 'Bowl', quantity: 2 }] };
const set = { ...plain, id: 2, bundle };

describe('purchase choices across shopping surfaces', () => {
  it.each([set, { ...plain, id: 2, specifications: {
    'bundle.enabled': 'true', 'bundle.price': '80', 'bundle.items': JSON.stringify(bundle.items),
  } }])('does not count a bundle as a direct add in comparison, history or stock alerts', product => {
    expect(buildCompareDecision([product, plain])).toMatchObject({ needsSelection: 1, recommendedNeedsSelection: true });
    const historyInsights = deriveHistoryInsights([product, plain], new Map());
    expect(historyInsights.readyToCart).toBe(1);
    expect(resolveHistoryNextActionDescriptor({
      historyInsights, t: key => key, hasHistory: true, loadError: false, historyProductName: item => item.name,
    }).intent).toEqual({ kind: 'resume-product', productId: 2 });
    const alerts = [plain, product].map(item => ({
      productId: item.id, productName: item.name, imageUrl: '', createdAt: new Date().toISOString(),
    }));
    const insights = deriveStockAlertInsights(alerts, { 1: plain, 2: product });
    expect(insights.directAddItems.map(item => item.productId)).toEqual([1]);
    expect(insights.optionItems.map(item => item.productId)).toEqual([2]);
  });

  it('does not allow a companion variant to bypass the bundle choice', () => {
    const variant = { ...plain, coPurchaseCount: 1, source: 'CO_PURCHASE',
      variants: [{ sku: 'BLUE', options: { Color: 'Blue' }, price: 100, stock: 6 }] };
    const [choice] = getFbtInlineChoices(variant);
    expect(choice.sku).toBe('BLUE');
    expect(hasPendingPurchaseChoice(variant, true)).toBe(false);
    const bundled = { ...variant, bundle };
    expect(hasPendingPurchaseChoice(bundled, true)).toBe(true);
    expect(getFbtInlineChoices(bundled)).toEqual([]);
    expect(resolveSelectedFbtChoice(bundled, choice.key)).toBeNull();
  });
});
