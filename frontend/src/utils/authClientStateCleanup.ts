import { clearCheckoutCartItemIds } from './cartSession';
import { clearGuestSupportContext } from './guestSupportContext';
import { clearCompareProducts } from './productCompare';
import { clearProductViewHistory } from './productViewPreferences';
import { clearSavedForLaterItems } from './saveForLater';
import { removeLocalStorageItem, removeSessionStorageItem } from './safeStorage';
import { clearStockAlerts } from './stockAlerts';
import { reportNonBlockingError } from './nonBlockingError';

const SESSION_STORAGE_KEYS = [
  'checkoutPaymentMethod',
  'checkoutGuestDraft',
  'checkoutIdempotencyKey',
  'checkoutPendingOrder',
];

const LOCAL_STORAGE_KEYS = [
  'shop-pet-gallery-local-likes',
];

const CHECKOUT_PAYMENT_POLL_RESULT_PREFIX = 'checkoutPaymentPollResult:';

const clearCheckoutPaymentPollResults = () => {
  if (typeof window === 'undefined') return;
  try {
    const storage = window.localStorage;
    const keysToRemove: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && key.startsWith(CHECKOUT_PAYMENT_POLL_RESULT_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(removeLocalStorageItem);
  } catch (error) {
    reportNonBlockingError('authClientStateCleanup.clearCheckoutPaymentPollResults', error);
  }
};

export const clearAuthClientState = () => {
  try {
    clearCheckoutCartItemIds();
    SESSION_STORAGE_KEYS.forEach(removeSessionStorageItem);
    LOCAL_STORAGE_KEYS.forEach(removeLocalStorageItem);
    clearCheckoutPaymentPollResults();
    clearProductViewHistory();
    clearCompareProducts();
    clearStockAlerts();
    clearSavedForLaterItems();
    clearGuestSupportContext();
  } catch (error) {
    reportNonBlockingError('authClientStateCleanup.clearAuthClientState', error);
  }
};
