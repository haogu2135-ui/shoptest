import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { couponApi, wishlistApi } from '../api';
import type { Language } from '../i18n';
import type { CouponPublic, ProductPublic as Product } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { dispatchDomEvent } from '../utils/domEvents';
import { COMPARE_UPDATED_EVENT } from '../components/CompareTray';
import { addCompareProduct, isProductCompared, MAX_COMPARE_ITEMS, removeCompareProduct } from '../utils/productCompare';
import { getLocalStorageItem } from '../utils/safeStorage';
import { subscribeStockAlert, unsubscribeStockAlert } from '../utils/stockAlerts';

type UseProductDetailEngagementActionsParams = {
  id: string | undefined;
  isAlerted: boolean;
  language: Language;
  navigate: NavigateFunction;
  product: Product | null;
  setClaimedCouponIds?: Dispatch<SetStateAction<number[]>>;
  setIsAlerted: Dispatch<SetStateAction<boolean>>;
  setIsCompared: Dispatch<SetStateAction<boolean>>;
  setIsWishlisted: Dispatch<SetStateAction<boolean>>;
  t: (key: string, params?: Record<string, string | number>) => string;
};

const isShareAbortError = (err: unknown): boolean => (
  typeof err === 'object'
  && err !== null
  && 'name' in err
  && String((err as { name?: unknown }).name) === 'AbortError'
);

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return true;
  }
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } finally {
    textarea.remove();
  }
  return copied;
};

/**
 * Commercial product-detail engagement actions:
 * wishlist toggle, stock alerts, compare, share, and direct coupon claiming.
 */
export const useProductDetailEngagementActions = ({
  id,
  isAlerted,
  language,
  navigate,
  product,
  setClaimedCouponIds,
  setIsAlerted,
  setIsCompared,
  setIsWishlisted,
  t,
}: UseProductDetailEngagementActionsParams) => {
  const mountedRef = useRef(true);
  const scopeSeqRef = useRef(0);
  const stockAlertSubmittingRef = useRef(false);
  const [claimingCouponId, setClaimingCouponId] = useState<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      scopeSeqRef.current += 1;
      stockAlertSubmittingRef.current = false;
    };
  }, []);

  useEffect(() => () => {
    scopeSeqRef.current += 1;
    stockAlertSubmittingRef.current = false;
  }, [id]);

  const handleFavorite = async () => {
    const token = getLocalStorageItem('token');
    if (!token) {
      announceAccessibleMessage(t('messages.loginRequired'), 'warning');
      navigate(buildLoginUrlFromWindow());
      return;
    }
    const scopeSeq = scopeSeqRef.current;
    try {
      const res = await wishlistApi.toggle(0, Number(id));
      if (!mountedRef.current || scopeSeqRef.current !== scopeSeq) return;
      setIsWishlisted(res.data.wishlisted);
      dispatchDomEvent('shop:wishlist-updated');
      announceAccessibleMessage(res.data.wishlisted ? t('pages.productDetail.favoritedMsg') : t('pages.productDetail.unfavoritedMsg'), 'success');
    } catch (err: unknown) {
      if (!mountedRef.current || scopeSeqRef.current !== scopeSeq) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    }
  };

  const handleStockAlert = async () => {
    const currentProduct = product;
    if (!currentProduct || stockAlertSubmittingRef.current) {
      return;
    }
    const productId = Number(id) || currentProduct.id;
    const scopeSeq = scopeSeqRef.current;
    stockAlertSubmittingRef.current = true;
    try {
      if (isAlerted) {
        await unsubscribeStockAlert(productId);
        if (!mountedRef.current || scopeSeqRef.current !== scopeSeq) return;
        setIsAlerted(false);
        announceAccessibleMessage(t('pages.stockAlerts.removed'), 'success');
        return;
      }
      const result = await subscribeStockAlert(currentProduct);
      if (!mountedRef.current || scopeSeqRef.current !== scopeSeq) return;
      if (result.status !== 'invalid') {
        setIsAlerted(true);
        announceAccessibleMessage(
          result.status === 'exists' ? t('pages.stockAlerts.exists') : t('pages.stockAlerts.added'),
          'success',
        );
      }
    } catch (err: unknown) {
      if (!mountedRef.current || scopeSeqRef.current !== scopeSeq) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.operationFailed'), language), 'error');
    } finally {
      stockAlertSubmittingRef.current = false;
    }
  };

  const handleCompare = () => {
    const currentProduct = product;
    if (!currentProduct) {
      return;
    }
    if (isProductCompared(currentProduct.id)) {
      removeCompareProduct(currentProduct.id);
      setIsCompared(false);
      dispatchDomEvent(COMPARE_UPDATED_EVENT);
      announceAccessibleMessage(
        t('pages.compare.trayRemoveItem', { name: currentProduct.name || `#${currentProduct.id}` }),
        'info',
      );
      return;
    }
    const result = addCompareProduct(currentProduct);
    if (result.status === 'full') {
      announceAccessibleMessage(t('pages.productList.compareFull', { count: MAX_COMPARE_ITEMS }), 'warning');
      return;
    }
    setIsCompared(true);
    dispatchDomEvent(COMPARE_UPDATED_EVENT);
    announceAccessibleMessage(
      result.status === 'exists' ? t('pages.productList.compareExists') : t('pages.productList.compareAdded'),
      'success',
    );
  };

  const handleShare = async () => {
    const currentProduct = product;
    if (!currentProduct) {
      return;
    }
    const shareUrl = typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : `/products/${currentProduct.id}`;
    const shareTitle = (currentProduct.name || '').trim() || t('pages.productDetail.product');
    const shareText = (currentProduct.description || '').trim().slice(0, 140) || shareTitle;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        if (!mountedRef.current) return;
        announceAccessibleMessage(t('pages.productDetail.shareSuccess'), 'success');
        return;
      } catch (err: unknown) {
        if (isShareAbortError(err)) {
          return;
        }
      }
    }

    try {
      const copied = await copyTextToClipboard(shareUrl);
      if (!mountedRef.current) return;
      if (copied) {
        announceAccessibleMessage(t('pages.productDetail.shareCopied'), 'success');
      } else {
        announceAccessibleMessage(t('pages.productDetail.shareFailed'), 'warning');
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.productDetail.shareFailed'), language), 'error');
    }
  };

  const handleClaimCoupon = async (coupon: CouponPublic) => {
    if (claimingCouponId !== null) return;
    const token = getLocalStorageItem('token');
    if (!token) {
      announceAccessibleMessage(t('pages.productDetail.couponLoginToClaim'), 'warning');
      navigate(buildLoginUrlFromWindow());
      return;
    }
    const scopeSeq = scopeSeqRef.current;
    setClaimingCouponId(coupon.id);
    try {
      await couponApi.claim(coupon.id, 0);
      if (!mountedRef.current || scopeSeqRef.current !== scopeSeq) return;
      setClaimedCouponIds?.((current) => (current.includes(coupon.id) ? current : [...current, coupon.id]));
      dispatchDomEvent('shop:coupons-updated');
      announceAccessibleMessage(t('pages.productDetail.couponClaimSuccess'), 'success');
    } catch (err: unknown) {
      if (!mountedRef.current || scopeSeqRef.current !== scopeSeq) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('pages.productDetail.couponClaimFailed'), language), 'error');
    } finally {
      if (mountedRef.current && scopeSeqRef.current === scopeSeq) {
        setClaimingCouponId(null);
      }
    }
  };

  return {
    claimingCouponId,
    handleClaimCoupon,
    handleCompare,
    handleFavorite,
    handleShare,
    handleStockAlert,
  };
};
