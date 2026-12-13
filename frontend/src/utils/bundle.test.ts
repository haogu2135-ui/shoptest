import { buildBundleSpecs, getBundleInfo, previewBundleInventory } from './bundle';
import type { Product } from '../types';

const product = (specifications: Record<string, string>): Product => ({
  id: 1,
  name: 'Starter Kit',
  price: 20,
  specifications,
} as Product);

describe('bundle helpers', () => {
  it('previews whole bundles separately for each variant and honors a stock override', () => {
    const items = [{ name: 'A', quantity: 2 }, { name: 'B', quantity: 1 }, { name: '', quantity: 3 }];
    expect(previewBundleInventory(items, null, [5, 4])).toEqual({ automatic: 3, units: 3, available: 2 });
    expect(previewBundleInventory(items, 2, [5, 4])).toEqual({ automatic: 3, units: 2, available: 4 });
    expect(previewBundleInventory([], undefined, [9]).available).toBe(0);
  });

  it('splits text bundle items on common delimiters', () => {
    const bundle = getBundleInfo(product({
      'bundle.enabled': 'true',
      'bundle.price': '19.99',
      'bundle.items': 'Bowl，Leash、Toy+Treats',
    }));

    expect(bundle?.items.map((item) => item.name)).toEqual(['Bowl', 'Leash', 'Toy', 'Treats']);
  });

  it('normalizes malformed bundle item quantities and product ids', () => {
    const bundle = getBundleInfo(product({
      'bundle.enabled': 'true',
      'bundle.price': '19.99',
      'bundle.items': JSON.stringify([
        { name: 'Bowl', quantity: 500, productId: 2 },
        { name: 'Treats', quantity: -3, productId: -1 },
      ]),
    }));

    expect(bundle?.items).toMatchObject([
      { name: 'Bowl', quantity: 99, productId: 2 },
      { name: 'Treats', quantity: 1, productId: undefined },
    ]);
  });

  it('rejects non-finite bundle prices', () => {
    expect(getBundleInfo(product({
      'bundle.enabled': 'true',
      'bundle.price': 'Infinity',
      'bundle.items': 'Bowl',
    }))).toBeNull();
  });

  it('builds stable bundle specs with normalized item quantities', () => {
    const specs = buildBundleSpecs(product({
      'bundle.enabled': 'true',
      'bundle.price': '19.99',
      'bundle.items': JSON.stringify([{ name: 'Bowl', quantity: 2 }]),
    }), { Size: 'S' }, 'SKU-1');

    expect(specs).toContain('"_purchaseMode":"bundle"');
    expect(specs).toContain('Bowl x2');
    expect(specs).toContain('SKU-1');
  });
});
