import { useCallback, useEffect, useRef } from 'react';
import { cartApi } from '../api';
import type { CartItem } from '../types';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { hasAuthenticatedCartSession } from '../utils/cartSession';
import { normalizeCartQuantity } from '../utils/cartUi';
import { dispatchDomEvent } from '../utils/domEvents';

export const DEFAULT_CART_QUANTITY_SYNC_DELAY_MS = 350;

type UseCartQuantitySyncOptions = {
  getCartItems?: () => CartItem[];
  isMounted: () => boolean;
  onQuantitySyncError: (error: unknown) => void | Promise<void>;
  setQuantityPending: (itemId: number, pending: boolean) => void;
  clearQuantityPending: (itemIds: number[]) => void;
  syncDelayMs?: number;
};

export const useCartQuantitySync = ({
  getCartItems,
  isMounted,
  onQuantitySyncError,
  setQuantityPending,
  clearQuantityPending,
  syncDelayMs = DEFAULT_CART_QUANTITY_SYNC_DELAY_MS,
}: UseCartQuantitySyncOptions) => {
  const quantityTimersRef = useRef<Record<number, number>>({});
  const quantityRequestsRef = useRef<Record<number, { quantity: number; promise: Promise<boolean> } | undefined>>({});
  const quantityRequestVersionRef = useRef<Record<number, number>>({});
  const disposedRef = useRef(false);

  const isActive = useCallback(
    (itemId: number, requestVersion: number) => (
      !disposedRef.current
      && isMounted()
      && quantityRequestVersionRef.current[itemId] === requestVersion
    ),
    [isMounted],
  );
  const isLifecycleActive = useCallback(
    () => !disposedRef.current && isMounted(),
    [isMounted],
  );

  const clearQuantityTimer = useCallback((itemId: number) => {
    const timerId = quantityTimersRef.current[itemId];
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      delete quantityTimersRef.current[itemId];
    }
  }, []);

  const hasPendingQuantityTimer = useCallback(
    (itemId: number) => quantityTimersRef.current[itemId] !== undefined,
    [],
  );

  const cancelQuantitySync = useCallback((itemIds: number[]) => {
    itemIds.forEach((itemId) => {
      clearQuantityTimer(itemId);
      quantityRequestVersionRef.current[itemId] = (quantityRequestVersionRef.current[itemId] || 0) + 1;
      delete quantityRequestsRef.current[itemId];
    });
    if (isLifecycleActive()) clearQuantityPending(itemIds);
  }, [clearQuantityPending, clearQuantityTimer, isLifecycleActive]);

  const scheduleQuantitySync = useCallback((itemId: number, quantity: number) => {
    if (!isLifecycleActive()) return;
    clearQuantityTimer(itemId);
    const requestVersion = (quantityRequestVersionRef.current[itemId] || 0) + 1;
    quantityRequestVersionRef.current[itemId] = requestVersion;
    setQuantityPending(itemId, true);
    quantityTimersRef.current[itemId] = window.setTimeout(() => {
      delete quantityTimersRef.current[itemId];
      const previousRequest = quantityRequestsRef.current[itemId];
      const syncPromise = Promise.resolve(previousRequest?.promise)
        .catch(() => undefined)
        .then(async () => {
          if (!isActive(itemId, requestVersion)) return false;
          await cartApi.updateQuantity(itemId, quantity);
          if (isActive(itemId, requestVersion)) {
            const items = getCartItems?.();
            if (Array.isArray(items)) dispatchDomEvent('shop:cart-updated', { items });
            else dispatchDomEvent('shop:cart-updated');
          }
          return true;
        })
        .catch((error: unknown) => {
          if (!isActive(itemId, requestVersion)) return false;
          void Promise.resolve(onQuantitySyncError(error)).catch(() => undefined);
          return false;
        })
        .finally(() => {
          if (quantityRequestVersionRef.current[itemId] === requestVersion) {
            delete quantityRequestsRef.current[itemId];
          }
          if (isActive(itemId, requestVersion)) {
            setQuantityPending(itemId, false);
          }
        });
      quantityRequestsRef.current[itemId] = { quantity, promise: syncPromise };
      void syncPromise.catch(() => undefined);
    }, syncDelayMs);
  }, [clearQuantityTimer, isActive, isLifecycleActive, onQuantitySyncError, setQuantityPending, syncDelayMs]);

  const flushPendingQuantityUpdates = useCallback(async (checkoutSnapshot: CartItem[]) => {
    if (!isLifecycleActive() || !hasAuthenticatedCartSession()) return;
    const affectedIds = new Set<number>();
    const confirmedIds = new Set<number>();
    const inFlightPromises: Promise<void>[] = [];

    checkoutSnapshot.forEach((item) => {
      const request = quantityRequestsRef.current[item.id];
      if (request) {
        affectedIds.add(item.id);
        inFlightPromises.push(request.promise.then((synced) => {
          if (synced && request.quantity === normalizeCartQuantity(item, item.quantity)) confirmedIds.add(item.id);
        }));
      }
      if (quantityTimersRef.current[item.id] !== undefined) {
        affectedIds.add(item.id);
        clearQuantityTimer(item.id);
      }
    });
    if (affectedIds.size === 0) return;

    if (inFlightPromises.length > 0) {
      await Promise.allSettled(inFlightPromises);
    }
    if (!isLifecycleActive()) return;

    const itemsToSync = checkoutSnapshot.filter((item) => affectedIds.has(item.id) && !confirmedIds.has(item.id));
    if (itemsToSync.length === 0) {
      clearQuantityPending(Array.from(affectedIds));
      return;
    }
    itemsToSync.forEach((item) => {
      quantityRequestVersionRef.current[item.id] = (quantityRequestVersionRef.current[item.id] || 0) + 1;
      delete quantityRequestsRef.current[item.id];
    });

    try {
      const results = await allSettledWithConcurrency(
        itemsToSync,
        (item) => cartApi.updateQuantity(item.id, normalizeCartQuantity(item, item.quantity)),
      );
      if (!isLifecycleActive()) return;
      const failed = results.find((result) => result.status === 'rejected') as PromiseRejectedResult | undefined;
      if (failed) {
        throw failed.reason;
      }
      const items = getCartItems?.();
      if (Array.isArray(items)) dispatchDomEvent('shop:cart-updated', { items });
      else dispatchDomEvent('shop:cart-updated');
    } catch (error: unknown) {
      if (!isLifecycleActive()) return;
      await onQuantitySyncError(error);
      if (!isLifecycleActive()) return;
      throw error;
    } finally {
      if (isLifecycleActive()) clearQuantityPending(Array.from(affectedIds));
    }
  }, [clearQuantityPending, clearQuantityTimer, getCartItems, isLifecycleActive, onQuantitySyncError]);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      Object.values(quantityTimersRef.current).forEach((timerId) => window.clearTimeout(timerId));
      quantityTimersRef.current = {};
      quantityRequestsRef.current = {};
      quantityRequestVersionRef.current = {};
    };
  }, []);

  return {
    cancelQuantitySync,
    flushPendingQuantityUpdates,
    hasPendingQuantityTimer,
    scheduleQuantitySync,
  };
};
