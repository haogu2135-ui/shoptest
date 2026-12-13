import type { OrderReorderPreviewResponse } from '../types';

const cents = (amount: number) => Math.round(amount * 100);
const validMoney = (amount: number) => Number.isFinite(amount) && amount >= 0
  && Number.isSafeInteger(cents(amount)) && cents(amount) / 100 === amount;

// Only a complete preview of this exact order may lead to a one-click cart write.
export const validReorderPreview = (
  preview: OrderReorderPreviewResponse | null | undefined, orderId: number,
): preview is OrderReorderPreviewResponse => Boolean(
  preview && preview.orderId === orderId
  && Array.isArray(preview.purchasableItems) && Array.isArray(preview.unavailableItems)
  && Array.isArray(preview.adjustedItems) && Array.isArray(preview.priceChanges)
  && preview.purchasableCount === preview.purchasableItems.length
  && preview.totalItems === preview.purchasableCount + preview.unavailableItems.length
  && preview.canReorder === (preview.purchasableCount > 0)
  && validMoney(preview.currentSubtotal)
  && preview.purchasableItems.every(item => Number.isSafeInteger(item?.productId) && item.productId > 0
    && Number.isSafeInteger(item.requestedQty) && Number.isSafeInteger(item.addableQty)
    && item.addableQty > 0 && item.addableQty <= item.requestedQty
    && validMoney(item.unitPrice) && validMoney(item.lineTotal)
    && cents(item.unitPrice) * item.addableQty === cents(item.lineTotal)
    && (item.addableQty === item.requestedQty || preview.adjustedItems.some(change =>
      change?.productId === item.productId && change.addedQty === item.addableQty && change.requestedQty === item.requestedQty)))
  && preview.purchasableItems.reduce((sum, item) => sum + cents(item.lineTotal), 0) === cents(preview.currentSubtotal)
  && [...preview.adjustedItems, ...preview.unavailableItems, ...preview.priceChanges]
    .every(item => Number.isSafeInteger(item?.productId) && item.productId > 0 && typeof item.productName === 'string')
  && preview.priceChanges.every(item => validMoney(item.oldPrice) && validMoney(item.currentPrice))
  && preview.unavailableItems.every(item => typeof item.reason === 'string')
  && preview.adjustedItems.every(item => Number.isSafeInteger(item.addedQty) && item.addedQty > 0
    && Number.isSafeInteger(item.requestedQty) && item.requestedQty > item.addedQty),
);
