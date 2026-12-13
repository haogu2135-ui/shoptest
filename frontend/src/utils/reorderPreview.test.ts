import { validReorderPreview } from './reorderPreview';

const line = { productId: 9101, productName: 'Kit', requestedQty: 3, addableQty: 3, unitPrice: 159.9, lineTotal: 479.7 };
const preview = {
  orderId: 42, orderNo: 'SO42', totalItems: 1, purchasableCount: 1, purchasableItems: [line],
  adjustedItems: [], unavailableItems: [], priceChanges: [], currentSubtotal: 479.7, canReorder: true,
};

test('accepts decimal prices in cents and only explicit quantity adjustments', () => {
  expect(validReorderPreview(preview, 42)).toBe(true);
  const capped = { ...preview, currentSubtotal: 159.9, purchasableItems: [{ ...line, addableQty: 1, lineTotal: 159.9 }] };
  expect(validReorderPreview(capped, 42)).toBe(false);
  expect(validReorderPreview({ ...capped, adjustedItems: [{ productId: 9101, productName: 'Kit', requestedQty: 3, addedQty: 1 }] }, 42)).toBe(true);
});

test.each([
  { orderId: 43 }, { currentSubtotal: 479.71 }, { purchasableItems: [{ ...line, unitPrice: 150 }] },
  { canReorder: false }, { purchasableItems: [] }, { totalItems: 2 }, { priceChanges: undefined },
])('rejects an incomplete or inconsistent order preview (%#)', invalid => {
  expect(validReorderPreview({ ...preview, ...invalid } as typeof preview, 42)).toBe(false);
});
