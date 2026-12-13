import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { FormInstance } from 'antd/es/form';
import type { NavigateFunction } from 'react-router-dom';
import { addressApi, cartApi, clearStoredAuthSession, createApiAbortController } from '../api';
import type { CartItem, CouponQuote, UserAddress } from '../types';
import { getGuestCartItems, reconcileGuestCartWithProducts } from '../utils/guestCart';
import {
  hasAuthenticatedCartSession,
  readCheckoutCartItemIds,
  syncCheckoutCartItemIds,
} from '../utils/cartSession';
import {
  areSameIds,
  clearCheckoutIdempotencyKey,
  clearCheckoutPendingOrder,
  isCompleteSavedAddress,
  isPurchasable,
  readCheckoutGuestDraftFields,
  type CheckoutFormSnapshot,
  type CheckoutFormValues,
  type CheckoutMessageType,
  type CheckoutTranslationFn,
} from '../utils/checkoutHelpers';
import { getApiErrorMessage, isAuthExpiredError } from '../utils/apiError';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import type { Language } from '../i18n';

type CheckoutFormInstance = FormInstance<CheckoutFormValues>;

const readGuestCartSnapshot = () => {
  const items = getGuestCartItems();
  return Array.isArray(items) ? items : [];
};

const collectCheckoutItems = <T extends CartItem>(items: T[], selectedIds: number[]) => {
  const selectedIdSet = new Set(selectedIds);
  const hasSelection = selectedIds.length > 0;
  const purchasableItems: T[] = [];
  const purchasableIds: number[] = [];
  let selectedItemCount = 0;
  items.forEach((item) => {
    if (hasSelection && !selectedIdSet.has(item.id)) return;
    selectedItemCount += 1;
    if (!isPurchasable(item)) return;
    purchasableItems.push(item);
    purchasableIds.push(item.id);
  });
  return { purchasableItems, purchasableIds, selectedItemCount };
};

const clearExpiredCheckoutSession = () => {
  clearStoredAuthSession();
};

type UseCheckoutCartBootstrapParams = {
  checkoutReloadKey: number;
  form: CheckoutFormInstance;
  language: Language;
  mountedRef: MutableRefObject<boolean>;
  mergeCheckoutFormSnapshot: (updates: CheckoutFormSnapshot, preserveHydratedValues?: boolean) => void;
  navigate: NavigateFunction;
  setCartItems: Dispatch<SetStateAction<CartItem[]>>;
  setAddresses: Dispatch<SetStateAction<UserAddress[]>>;
  setAddressLoadFailed: Dispatch<SetStateAction<boolean>>;
  setCartLoadError: Dispatch<SetStateAction<string | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setSelectedAddressId: Dispatch<SetStateAction<number | 'new'>>;
  setSelectedUserCouponId: Dispatch<SetStateAction<number | null>>;
  setCouponQuote: Dispatch<SetStateAction<CouponQuote | null>>;
  setCouponQuoteErrorMessage: Dispatch<SetStateAction<string | null>>;
  setCouponSelectionErrorMessage: Dispatch<SetStateAction<string | null>>;
  setFormHydrationRevision: Dispatch<SetStateAction<number>>;
  showCheckoutMessage: (type: CheckoutMessageType, messageText: string) => void;
  t: CheckoutTranslationFn;
};

/**
 * Commercial checkout cart/address bootstrap:
 * - guest cart snapshot + draft hydration
 * - authenticated cart+address load with purchasability filter
 * - auth-expired session clear + login redirect
 * - independent of address/payment field watches (reload key only)
 */
export const useCheckoutCartBootstrap = ({
  checkoutReloadKey,
  form,
  language,
  mountedRef,
  mergeCheckoutFormSnapshot,
  navigate,
  setCartItems,
  setAddresses,
  setAddressLoadFailed,
  setCartLoadError,
  setLoading,
  setSelectedAddressId,
  setSelectedUserCouponId,
  setCouponQuote,
  setCouponQuoteErrorMessage,
  setCouponSelectionErrorMessage,
  setFormHydrationRevision,
  showCheckoutMessage,
  t,
}: UseCheckoutCartBootstrapParams) => {
  useEffect(() => {
    const selectedCartItemIds = readCheckoutCartItemIds();
    if (selectedCartItemIds === null) {
      setCartItems([]);
      setCartLoadError(t('pages.cart.selectionInvalid'));
      setLoading(false);
      return;
    }
    const hasToken = hasAuthenticatedCartSession();
    let disposed = false;
    if (!hasToken) {
      const guestSnapshot = readGuestCartSnapshot();
      setCartItems([]);
      setAddresses([]);
      setAddressLoadFailed(false);
      setCartLoadError(null);
      const draftFields = readCheckoutGuestDraftFields();
      if (draftFields) {
        form.setFieldsValue(draftFields);
        mergeCheckoutFormSnapshot(draftFields);
        setFormHydrationRevision((revision) => revision + 1);
      }
      if (guestSnapshot.length === 0) {
        if (selectedCartItemIds.length) showCheckoutMessage('warning', t('pages.checkout.unavailableSelected'));
        setLoading(false);
        return;
      }
      setLoading(true);
      // Reconciliation rereads storage. Never expand this checkout to lines added in another tab.
      const original = new Map(guestSnapshot.map(item => [item.id, item]));
      const selection = selectedCartItemIds.length ? selectedCartItemIds : Array.from(original.keys());
      const guestAbortController = createApiAbortController();
      const isCurrent = () => !disposed && mountedRef.current && !guestAbortController.signal.aborted;
      void reconcileGuestCartWithProducts({ signal: guestAbortController.signal, bypassCache: true })
        .then((reconciled) => {
          if (!isCurrent()) return;
          if (!Array.isArray(reconciled)) throw new Error('Invalid guest cart refresh');
          const { purchasableItems, purchasableIds } = collectCheckoutItems(reconciled, selection);
          if (purchasableItems.some(item => {
            const before = original.get(item.id);
            return !before || before.productId !== item.productId || (before.selectedSpecs || '') !== (item.selectedSpecs || '');
          })) {
            setCartLoadError(t('pages.cart.selectionInvalid'));
            return;
          }
          if (!areSameIds(selection, purchasableIds)) {
            showCheckoutMessage('warning', t('pages.checkout.unavailableSelected'));
            if (purchasableItems.length) syncCheckoutCartItemIds(purchasableItems);
          } else if (purchasableItems.some(item => {
            const before = original.get(item.id);
            return before?.price !== item.price || before.quantity !== item.quantity;
          })) {
            showCheckoutMessage('warning', t('pages.checkout.cartUpdated'));
          }
          setCartItems(purchasableItems);
        })
        .catch((error: unknown) => {
          if (!isCurrent()) return;
          reportNonBlockingError('Checkout.reconcileGuestCart', error);
          setCartLoadError(t('pages.checkout.cartVerificationFailed'));
        })
        .finally(() => {
          if (isCurrent()) setLoading(false);
        });
      return () => {
        disposed = true;
        guestAbortController.abort();
      };
    }

    const abortController = createApiAbortController();
    const loadCheckout = async () => {
      setLoading(true);
      setAddressLoadFailed(false);
      setCartLoadError(null);
      try {
        const [cartRes, addressRes] = await Promise.all([
          cartApi.getItems(0, { signal: abortController.signal }),
          addressApi.getByUser(0, { signal: abortController.signal }).catch((error) => {
            reportNonBlockingError('Checkout.loadAddresses', error);
            if (!disposed && mountedRef.current && !abortController.signal.aborted) {
              setAddressLoadFailed(true);
              showCheckoutMessage('warning', t('pages.checkout.addressLoadFailed'));
            }
            return { data: [] as UserAddress[] };
          }),
        ]);
        if (disposed || !mountedRef.current || abortController.signal.aborted) return;
        const { purchasableItems, purchasableIds, selectedItemCount } = collectCheckoutItems(cartRes.data, selectedCartItemIds);
        if (purchasableItems.length !== selectedItemCount || (selectedCartItemIds.length > 0 && !areSameIds(selectedCartItemIds, purchasableIds))) {
          showCheckoutMessage('warning', t('pages.checkout.unavailableSelected'));
          // Empty selection means the whole cart on reload. Keep stale IDs until the shopper reselects.
          if (purchasableItems.length) syncCheckoutCartItemIds(purchasableItems);
        }
        setCartItems(purchasableItems);
        setCartLoadError(null);
        setAddresses(addressRes.data);
        const defaultAddress = addressRes.data.find((address) => address.isDefault && isCompleteSavedAddress(address))
          || addressRes.data.find((address) => isCompleteSavedAddress(address))
          || addressRes.data.find((address) => address.isDefault)
          || addressRes.data[0];
        setSelectedAddressId(defaultAddress ? defaultAddress.id : 'new');
      } catch (error: unknown) {
        if (disposed || !mountedRef.current || abortController.signal.aborted) return;
        if (isAuthExpiredError(error)) {
          clearExpiredCheckoutSession();
          clearCheckoutIdempotencyKey();
          clearCheckoutPendingOrder();
          syncCheckoutCartItemIds([]);
          setCartItems([]);
          setAddresses([]);
          setAddressLoadFailed(false);
          setSelectedAddressId('new');
          setSelectedUserCouponId(null);
          setCouponQuote(null);
          setCouponQuoteErrorMessage(null);
          setCouponSelectionErrorMessage(null);
          showCheckoutMessage('warning', t('pages.checkout.authExpired'));
          navigate(buildLoginUrlFromWindow(), { replace: true });
        } else {
          const errorMessage = getApiErrorMessage(error, t('pages.checkout.loadFailed'), language);
          setCartLoadError(errorMessage);
          showCheckoutMessage('error', t('pages.checkout.loadFailed'));
        }
      } finally {
        if (!disposed && mountedRef.current && !abortController.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadCheckout();
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [
    checkoutReloadKey,
    form,
    language,
    mergeCheckoutFormSnapshot,
    mountedRef,
    navigate,
    setAddressLoadFailed,
    setAddresses,
    setCartItems,
    setCartLoadError,
    setCouponQuote,
    setCouponQuoteErrorMessage,
    setCouponSelectionErrorMessage,
    setFormHydrationRevision,
    setLoading,
    setSelectedAddressId,
    setSelectedUserCouponId,
    showCheckoutMessage,
    t,
  ]);
};
