import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { cartApi, createApiAbortController } from '../api';
import type { Language } from '../i18n';
import type { ProductPublic as Product } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { dispatchDomEvent } from '../utils/domEvents';
import { addGuestCartItem } from '../utils/guestCart';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { getLocalStorageItem } from '../utils/safeStorage';
import {
  isRecommendationUnavailable,
  type ProductRecommendationCandidate,
} from '../pages/productDetailHelpers';

type UseProductDetailRecommendationActionsParams = {
  language: Language;
  navigate: NavigateFunction;
  scopeKey?: string;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Commercial product-detail recommendation cart actions:
 * in-flight guard, sold-out/option routing, guest + auth add-to-cart.
 */
export const useProductDetailRecommendationActions = ({
  language,
  navigate,
  scopeKey,
  t,
}: UseProductDetailRecommendationActionsParams) => {
  const [recommendationAddingId, setRecommendationAddingId] = useState<number | null>(null);
  const recommendationRequestIdsRef = useRef<Set<number>>(new Set());
  const recommendationAbortControllersRef = useRef<Map<number, AbortController>>(new Map());
  const scopeSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const requestIds = recommendationRequestIdsRef.current;
    const abortControllers = recommendationAbortControllersRef.current;
    return () => {
      mountedRef.current = false;
      scopeSeqRef.current += 1;
      requestIds.clear();
      abortControllers.forEach((controller) => controller.abort());
      abortControllers.clear();
    };
  }, []);

  useEffect(() => {
    if (mountedRef.current) setRecommendationAddingId(null);
    const requestIds = recommendationRequestIdsRef.current;
    const abortControllers = recommendationAbortControllersRef.current;
    return () => {
      scopeSeqRef.current += 1;
      requestIds.clear();
      abortControllers.forEach((controller) => controller.abort());
      abortControllers.clear();
    };
  }, [scopeKey]);

  const handleAddRecommendationToCart = async (
    event: MouseEvent<HTMLElement>,
    item: Product | ProductRecommendationCandidate,
  ) => {
    event.stopPropagation();
    const recommendationId = Number(item.id);
    if (!Number.isFinite(recommendationId) || recommendationRequestIdsRef.current.has(recommendationId)) {
      return;
    }
    if (isRecommendationUnavailable(item)) {
      announceAccessibleMessage(t('pages.productDetail.soldOut'), 'warning');
      return;
    }
    if (hasPendingPurchaseChoice(item as Product)) {
      announceAccessibleMessage(t('pages.wishlist.selectOptions'), 'info');
      navigate(`/products/${item.id}`);
      return;
    }

    const token = getLocalStorageItem('token');
    const scopeSeq = scopeSeqRef.current;
    const abortController = createApiAbortController();
    try {
      recommendationRequestIdsRef.current.add(recommendationId);
      recommendationAbortControllersRef.current.set(recommendationId, abortController);
      setRecommendationAddingId(recommendationId);
      if (token) {
        await cartApi.addItem(0, recommendationId, 1, undefined, {
          signal: abortController.signal,
        });
        if (!mountedRef.current || scopeSeqRef.current !== scopeSeq || abortController.signal.aborted) return;
        dispatchDomEvent('shop:cart-updated');
      } else {
        const addedItem = addGuestCartItem(
          item as Product,
          1,
          undefined,
          item.effectivePrice ?? item.price
        );
        if (!addedItem) throw new Error(t('messages.addFailed'));
      }
      if (!mountedRef.current || scopeSeqRef.current !== scopeSeq || abortController.signal.aborted) return;
      announceAccessibleMessage(t('messages.addCartSuccess'), 'success');
      dispatchDomEvent('shop:open-cart');
    } catch (err: unknown) {
      if (
        !mountedRef.current ||
        scopeSeqRef.current !== scopeSeq ||
        abortController.signal.aborted
      ) return;
      announceAccessibleMessage(getApiErrorMessage(err, t('messages.addFailed'), language), 'error');
    } finally {
      recommendationRequestIdsRef.current.delete(recommendationId);
      if (recommendationAbortControllersRef.current.get(recommendationId) === abortController) {
        recommendationAbortControllersRef.current.delete(recommendationId);
      }
      if (mountedRef.current && scopeSeqRef.current === scopeSeq) setRecommendationAddingId(null);
    }
  };

  const resetRecommendationCartState = useCallback(() => {
    recommendationRequestIdsRef.current.clear();
    recommendationAbortControllersRef.current.forEach((controller) => controller.abort());
    recommendationAbortControllersRef.current.clear();
    if (mountedRef.current) setRecommendationAddingId(null);
  }, []);

  return {
    handleAddRecommendationToCart,
    recommendationAddingId,
    resetRecommendationCartState,
  };
};
