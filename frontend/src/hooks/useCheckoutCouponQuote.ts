import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { couponApi, createApiAbortController } from '../api';
import type { CartItem, CouponQuote } from '../types';
import { hasAuthenticatedCartSession } from '../utils/cartSession';
import { conversionConfig } from '../utils/conversionConfig';
import {
  findBestCoupon,
  getCheckoutCouponErrorMessage,
  normalizeCouponQuote,
  type CheckoutMessageType,
  type CheckoutTranslationFn,
} from '../utils/checkoutHelpers';
import type { Language } from '../i18n';

type CheckoutLocalization = {
  t: CheckoutTranslationFn;
  language: Language;
};

type UseCheckoutCouponQuoteParams = {
  cartItems: CartItem[];
  cartTotal: number;
  couponManuallyChanged: boolean;
  couponQuoteRefreshKey?: number;
  selectedUserCouponId: number | null;
  appliedCouponCode?: string;
  mountedRef: MutableRefObject<boolean>;
  couponAutoSelectedQuoteRef: MutableRefObject<{ cartKey: string; couponId: number } | null>;
  redeemedLoyaltyTrackingRef?: MutableRefObject<{ couponId: number; resolvedOnce: boolean } | null>;
  checkoutLocalizationRef: MutableRefObject<CheckoutLocalization>;
  setCouponQuote: Dispatch<SetStateAction<CouponQuote | null>>;
  setCouponQuoteStatus: Dispatch<SetStateAction<'idle' | 'loading' | 'ready' | 'error'>>;
  setCouponQuoteErrorMessage: Dispatch<SetStateAction<string | null>>;
  setCouponSelectionErrorMessage: Dispatch<SetStateAction<string | null>>;
  setSelectedUserCouponId: Dispatch<SetStateAction<number | null>>;
  showCheckoutMessage: (type: CheckoutMessageType, messageText: string) => void;
};

/**
 * Commercial coupon quote lifecycle for authenticated checkout carts.
 * Auto-selects best coupon once per cart key; ignores language-only re-runs.
 */
export const useCheckoutCouponQuote = ({
  cartItems,
  cartTotal,
  couponManuallyChanged,
  couponQuoteRefreshKey = 0,
  selectedUserCouponId,
  appliedCouponCode = '',
  mountedRef,
  couponAutoSelectedQuoteRef,
  redeemedLoyaltyTrackingRef,
  checkoutLocalizationRef,
  setCouponQuote,
  setCouponQuoteStatus,
  setCouponQuoteErrorMessage,
  setCouponSelectionErrorMessage,
  setSelectedUserCouponId,
  showCheckoutMessage,
}: UseCheckoutCouponQuoteParams) => {
  const couponQuoteSeqRef = useRef(0);

  useEffect(() => {
    const hasToken = hasAuthenticatedCartSession();
    const cartItemIds = cartItems.map((item) => item.id);
    const couponQuoteCartKey = `${cartItemIds.join(',')}|${cartTotal}`;
    if (!hasToken || cartItems.length === 0) {
      couponQuoteSeqRef.current += 1;
      couponAutoSelectedQuoteRef.current = null;
      setCouponQuote(null);
      setCouponQuoteStatus('idle');
      setCouponQuoteErrorMessage(null);
      setCouponSelectionErrorMessage(null);
      return;
    }
    const normalizedCouponCode = String(appliedCouponCode || '').trim().toUpperCase();
    const effectiveUserCouponId = normalizedCouponCode ? null : selectedUserCouponId;
    if (
      effectiveUserCouponId
      && !normalizedCouponCode
      && couponAutoSelectedQuoteRef.current?.cartKey === couponQuoteCartKey
      && couponAutoSelectedQuoteRef.current.couponId === effectiveUserCouponId
    ) {
      couponAutoSelectedQuoteRef.current = null;
      setCouponSelectionErrorMessage(null);
      return;
    }
    const requestSeq = couponQuoteSeqRef.current + 1;
    couponQuoteSeqRef.current = requestSeq;
    const abortController = createApiAbortController();
    setCouponQuote(null);
    setCouponQuoteStatus('loading');
    setCouponQuoteErrorMessage(null);
    if (effectiveUserCouponId || normalizedCouponCode) {
      setCouponSelectionErrorMessage(null);
    }
    let disposed = false;
    const autoSelectCoupon = !normalizedCouponCode && !couponManuallyChanged && conversionConfig.checkout.autoSelectBestCoupon;
    couponApi.quote({
      cartItemIds,
      userCouponId: effectiveUserCouponId,
      ...(normalizedCouponCode ? { couponCode: normalizedCouponCode } : {}),
      autoSelectCoupon,
    }, { signal: abortController.signal })
      .then((res) => {
        if (disposed || !mountedRef.current || couponQuoteSeqRef.current !== requestSeq || abortController.signal.aborted) return;
        const nextCouponQuote = normalizeCouponQuote(res.data);
        if (!nextCouponQuote) {
          const { t: latestT } = checkoutLocalizationRef.current;
          setCouponQuote(null);
          setCouponQuoteStatus('error');
          setCouponQuoteErrorMessage(latestT('pages.checkout.couponUnavailable'));
          return;
        }
        const nextAvailableCoupons = nextCouponQuote?.availableCoupons || [];
        setCouponQuote(nextCouponQuote);
        setCouponQuoteStatus('ready');
        setCouponQuoteErrorMessage(null);
        if (effectiveUserCouponId || normalizedCouponCode) {
          setCouponSelectionErrorMessage(null);
        }
        if (!normalizedCouponCode && !selectedUserCouponId && !couponManuallyChanged) {
          const bestCoupon = conversionConfig.checkout.autoSelectBestCoupon
            ? findBestCoupon(nextAvailableCoupons, cartTotal)?.coupon
            : null;
          const nextCouponId = bestCoupon?.id || nextCouponQuote?.selectedUserCouponId;
          if (nextCouponId) {
            if (nextCouponQuote.selectedUserCouponId === nextCouponId) {
              couponAutoSelectedQuoteRef.current = { cartKey: couponQuoteCartKey, couponId: nextCouponId };
            }
            setSelectedUserCouponId(nextCouponId);
          }
        }
      })
      .catch((error) => {
        if (disposed || !mountedRef.current || couponQuoteSeqRef.current !== requestSeq || abortController.signal.aborted) return;
        setCouponQuote(null);
        setCouponQuoteStatus('error');
        const { t: latestT, language: latestLanguage } = checkoutLocalizationRef.current;
        const couponErrorMessage = getCheckoutCouponErrorMessage(error, latestT('pages.checkout.couponUnavailable'), latestT, latestLanguage);
        setCouponQuoteErrorMessage(couponErrorMessage);
        if (effectiveUserCouponId) {
          const isSettlingRedeemedLoyalty = Boolean(
            redeemedLoyaltyTrackingRef?.current
            && !redeemedLoyaltyTrackingRef.current.resolvedOnce
            && redeemedLoyaltyTrackingRef.current.couponId === effectiveUserCouponId,
          );
          setCouponSelectionErrorMessage(couponErrorMessage);
          if (!isSettlingRedeemedLoyalty) {
            showCheckoutMessage('error', couponErrorMessage);
          }
          couponAutoSelectedQuoteRef.current = null;
          setSelectedUserCouponId(null);
        }
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [
    appliedCouponCode,
    cartItems,
    cartTotal,
    checkoutLocalizationRef,
    couponAutoSelectedQuoteRef,
    couponManuallyChanged,
    couponQuoteRefreshKey,
    mountedRef,
    redeemedLoyaltyTrackingRef,
    selectedUserCouponId,
    setCouponQuote,
    setCouponQuoteErrorMessage,
    setCouponQuoteStatus,
    setCouponSelectionErrorMessage,
    setSelectedUserCouponId,
    showCheckoutMessage,
  ]);
};
