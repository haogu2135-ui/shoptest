import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { addressApi, createApiAbortController, orderApi, petProfileApi, userApi } from '../api';
import type { Language } from '../i18n';
import type { OrderCustomer, OrderItemCustomer, OrderMySummary, PetProfile, UserAddress, UserProfile } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { allSettledWithConcurrency } from '../utils/asyncBatch';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  PROFILE_ORDER_ITEM_PREVIEW_LIMIT,
  normalizeProfileOrderNo,
  sortOrdersNewestFirst,
  type OrderItemsPreviewResult,
} from '../utils/profileHelpers';
import { getLocalStorageItem } from '../utils/safeStorage';
import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';

type ProfileLocalization = {
  language: Language;
  t: (key: string, params?: Record<string, string | number>) => string;
};

const PROFILE_ORDERS_PAGE_SIZE = 20;

type UseProfileSessionDataParams = {
  getOrderQueryParams?: () => { status?: string; keyword?: string };
  profileLocalizationRef: MutableRefObject<ProfileLocalization>;
  setAddresses: Dispatch<SetStateAction<UserAddress[]>>;
  setAddressesLoadFailed: Dispatch<SetStateAction<boolean>>;
  setAuthRequired: Dispatch<SetStateAction<boolean>>;
  setHasMoreOrders: Dispatch<SetStateAction<boolean>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setLoadingMoreOrders: Dispatch<SetStateAction<boolean>>;
  setOrderItemPreviewFailedByOrderId: Dispatch<SetStateAction<Record<number, boolean>>>;
  setOrderItemsByOrderId: Dispatch<SetStateAction<Record<number, OrderItemCustomer[]>>>;
  setOrderSummary?: Dispatch<SetStateAction<OrderMySummary | null>>;
  setOrders: Dispatch<SetStateAction<OrderCustomer[]>>;
  setOrdersInitialLoadComplete: Dispatch<SetStateAction<boolean>>;
  setOrdersLoadFailed: Dispatch<SetStateAction<boolean>>;
  setOrdersTotal: Dispatch<SetStateAction<number>>;
  setPetProfiles: Dispatch<SetStateAction<PetProfile[]>>;
  setUser: Dispatch<SetStateAction<UserProfile | null>>;
};

/**
 * Commercial profile session bootstrap:
 * auth gate, profile/orders/addresses/pets loaders, and mount lifecycle.
 */
export const useProfileSessionData = ({
  getOrderQueryParams,
  profileLocalizationRef,
  setAddresses,
  setAddressesLoadFailed,
  setAuthRequired,
  setHasMoreOrders,
  setLoading,
  setLoadingMoreOrders,
  setOrderItemPreviewFailedByOrderId,
  setOrderItemsByOrderId,
  setOrderSummary,
  setOrders,
  setOrdersInitialLoadComplete,
  setOrdersLoadFailed,
  setOrdersTotal,
  setPetProfiles,
  setUser,
}: UseProfileSessionDataParams) => {
  const orderQueryGetterRef = useRef(getOrderQueryParams);
  orderQueryGetterRef.current = getOrderQueryParams;
  const mountedRef = useRef(false);
  const ordersRef = useRef<OrderCustomer[]>([]);
  const ordersPageRef = useRef(0);
  const hasMoreOrdersRef = useRef(false);
  const loadingMoreOrdersRef = useRef(false);
  const ordersRequestSeqRef = useRef(0);
  const paymentReturnSyncSeqRef = useRef(0);
  const userAbortRef = useRef<AbortController | null>(null);
  const ordersAbortRef = useRef<AbortController | null>(null);
  const loadMoreOrdersAbortRef = useRef<AbortController | null>(null);
  const deepLinkOrderAbortRef = useRef<AbortController | null>(null);
  const addressesAbortRef = useRef<AbortController | null>(null);
  const petsAbortRef = useRef<AbortController | null>(null);
  const activeSessionKeyRef = useRef('');

  const clearProfileSessionState = useCallback(() => {
    ordersRequestSeqRef.current += 1;
    paymentReturnSyncSeqRef.current += 1;
    userAbortRef.current?.abort();
    userAbortRef.current = null;
    ordersAbortRef.current?.abort();
    ordersAbortRef.current = null;
    loadMoreOrdersAbortRef.current?.abort();
    loadMoreOrdersAbortRef.current = null;
    deepLinkOrderAbortRef.current?.abort();
    deepLinkOrderAbortRef.current = null;
    addressesAbortRef.current?.abort();
    addressesAbortRef.current = null;
    petsAbortRef.current?.abort();
    petsAbortRef.current = null;
    ordersRef.current = [];
    ordersPageRef.current = 0;
    hasMoreOrdersRef.current = false;
    loadingMoreOrdersRef.current = false;
    setUser(null);
    setOrders([]);
    setOrdersTotal(0);
    setHasMoreOrders(false);
    setLoadingMoreOrders(false);
    setOrdersLoadFailed(false);
    setOrdersInitialLoadComplete(false);
    setOrderItemsByOrderId({});
    setOrderItemPreviewFailedByOrderId({});
    setAddresses([]);
    setAddressesLoadFailed(false);
    setPetProfiles([]);
  }, [
    setAddresses,
    setAddressesLoadFailed,
    setHasMoreOrders,
    setLoadingMoreOrders,
    setOrderItemPreviewFailedByOrderId,
    setOrderItemsByOrderId,
    setOrders,
    setOrdersInitialLoadComplete,
    setOrdersLoadFailed,
    setOrdersTotal,
    setPetProfiles,
    setUser,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      ordersRequestSeqRef.current += 1;
      paymentReturnSyncSeqRef.current += 1;
      userAbortRef.current?.abort();
      ordersAbortRef.current?.abort();
      loadMoreOrdersAbortRef.current?.abort();
      deepLinkOrderAbortRef.current?.abort();
      addressesAbortRef.current?.abort();
      petsAbortRef.current?.abort();
    };
  }, []);

  const fetchUserInfo = useCallback(async () => {
    userAbortRef.current?.abort();
    const abortController = createApiAbortController();
    userAbortRef.current = abortController;
    try {
      const response = await userApi.getProfile({ signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || userAbortRef.current !== abortController) return;
      setUser(response.data);
    } catch (error) {
      if (abortController.signal.aborted) return;
      reportNonBlockingError('Profile.fetchUserInfo', error);
      if (mountedRef.current && userAbortRef.current === abortController) {
        announceAccessibleMessage(profileLocalizationRef.current.t('pages.profile.fetchUserFailed'), 'error');
      }
    } finally {
      if (userAbortRef.current === abortController && mountedRef.current) {
        setLoading(false);
      }
      if (userAbortRef.current === abortController) userAbortRef.current = null;
    }
  }, [profileLocalizationRef, setLoading, setUser]);

  const fetchOrders = useCallback(async () => {
    ordersAbortRef.current?.abort();
    loadMoreOrdersAbortRef.current?.abort();
    loadMoreOrdersAbortRef.current = null;
    loadingMoreOrdersRef.current = false;
    setLoadingMoreOrders(false);
    const abortController = createApiAbortController();
    ordersAbortRef.current = abortController;
    const requestSeq = ordersRequestSeqRef.current + 1;
    ordersRequestSeqRef.current = requestSeq;
    try {
      const rawQuery = orderQueryGetterRef.current?.();
      const queryStatus = String(rawQuery?.status || '').trim().toUpperCase();
      const queryKeyword = String(rawQuery?.keyword || '').trim();
      const response = await orderApi.getMinePage(
        {
          page: 0,
          size: PROFILE_ORDERS_PAGE_SIZE,
          ...(queryStatus ? { status: queryStatus } : {}),
          ...(queryKeyword ? { keyword: queryKeyword } : {}),
        },
        { signal: abortController.signal },
      );
      if (setOrderSummary && typeof orderApi.getMySummary === 'function') {
        void Promise.resolve(orderApi.getMySummary({ signal: abortController.signal }))
          .then((summaryRes) => {
            if (!mountedRef.current || ordersRequestSeqRef.current !== requestSeq || abortController.signal.aborted) return;
            if (summaryRes?.data) {
              setOrderSummary(summaryRes.data);
            }
          })
          .catch(() => null);
      }
      const pageData = response.data;
      const sortedOrders = sortOrdersNewestFirst(pageData.items || []);
      if (!mountedRef.current || ordersRequestSeqRef.current !== requestSeq) return;
      ordersRef.current = sortedOrders;
      ordersPageRef.current = pageData.page;
      hasMoreOrdersRef.current = Boolean(pageData.hasNext);
      setOrders(sortedOrders);
      setOrdersTotal(Math.max(pageData.total, sortedOrders.length));
      setHasMoreOrders(Boolean(pageData.hasNext));
      setOrdersLoadFailed(false);
      setOrdersInitialLoadComplete(true);
      const itemResults = await allSettledWithConcurrency(
        sortedOrders.slice(0, PROFILE_ORDER_ITEM_PREVIEW_LIMIT),
        async (order) => {
          try {
            const res = await orderApi.getItems(order.id, undefined, undefined, { signal: abortController.signal });
            return { orderId: order.id, items: res.data || [], failed: false } as OrderItemsPreviewResult;
          } catch (error) {
            reportNonBlockingError('Profile.fetchOrderItemsPreview', error);
            return { orderId: order.id, items: [], failed: true } as OrderItemsPreviewResult;
          }
        },
      );
      const previewResults = itemResults
        .filter((result): result is PromiseFulfilledResult<OrderItemsPreviewResult> => result.status === 'fulfilled')
        .map((result) => result.value);
      if (!mountedRef.current || ordersRequestSeqRef.current !== requestSeq) return;
      setOrderItemsByOrderId(Object.fromEntries(previewResults.map((result) => [result.orderId, result.items] as const)));
      setOrderItemPreviewFailedByOrderId(Object.fromEntries(
        previewResults
          .filter((result) => result.failed)
          .map((result) => [result.orderId, true] as const),
      ));
    } catch (error) {
      if (abortController.signal.aborted) return;
      reportNonBlockingError('Profile.fetchOrders', error);
      if (mountedRef.current && ordersRequestSeqRef.current === requestSeq) {
        setOrdersLoadFailed(true);
        setOrdersInitialLoadComplete(true);
        announceAccessibleMessage(profileLocalizationRef.current.t('pages.profile.fetchOrdersFailed'), 'error');
      }
    } finally {
      if (ordersAbortRef.current === abortController) ordersAbortRef.current = null;
    }
  }, [
    profileLocalizationRef,
    setHasMoreOrders,
    setLoadingMoreOrders,
    setOrderItemPreviewFailedByOrderId,
    setOrderItemsByOrderId,
    setOrderSummary,
    setOrders,
    setOrdersInitialLoadComplete,
    setOrdersLoadFailed,
    setOrdersTotal,
  ]);

  const fetchAddresses = useCallback(async () => {
    addressesAbortRef.current?.abort();
    const abortController = createApiAbortController();
    addressesAbortRef.current = abortController;
    try {
      const response = await addressApi.getByUser(0, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || addressesAbortRef.current !== abortController) return;
      setAddresses(response.data);
      setAddressesLoadFailed(false);
    } catch (error) {
      if (abortController.signal.aborted) return;
      reportNonBlockingError('Profile.fetchAddresses', error);
      if (mountedRef.current && addressesAbortRef.current === abortController) {
        setAddressesLoadFailed(true);
      }
    } finally {
      if (addressesAbortRef.current === abortController) addressesAbortRef.current = null;
    }
  }, [setAddresses, setAddressesLoadFailed]);

  const fetchPetProfiles = useCallback(async () => {
    petsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    petsAbortRef.current = abortController;
    try {
      const response = await petProfileApi.getMine({ signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || petsAbortRef.current !== abortController) return;
      setPetProfiles(response.data || []);
    } catch (error) {
      if (abortController.signal.aborted) return;
      reportNonBlockingError('Profile.fetchPetProfiles', error);
      if (mountedRef.current && petsAbortRef.current === abortController) {
        setPetProfiles([]);
        announceAccessibleMessage(profileLocalizationRef.current.t('pages.profile.fetchPetProfilesFailed'), 'error');
      }
    } finally {
      if (petsAbortRef.current === abortController) petsAbortRef.current = null;
    }
  }, [profileLocalizationRef, setPetProfiles]);

  const loadMoreOrders = useCallback(async () => {
    if (!mountedRef.current || !hasMoreOrdersRef.current || loadingMoreOrdersRef.current) return;
    loadingMoreOrdersRef.current = true;
    setLoadingMoreOrders(true);
    const requestSeq = ordersRequestSeqRef.current;
    const nextPage = ordersPageRef.current + 1;
    loadMoreOrdersAbortRef.current?.abort();
    const abortController = createApiAbortController();
    loadMoreOrdersAbortRef.current = abortController;
    try {
      const rawQuery = orderQueryGetterRef.current?.();
      const queryStatus = String(rawQuery?.status || '').trim().toUpperCase();
      const queryKeyword = String(rawQuery?.keyword || '').trim();
      const response = await orderApi.getMinePage(
        {
          page: nextPage,
          size: PROFILE_ORDERS_PAGE_SIZE,
          ...(queryStatus ? { status: queryStatus } : {}),
          ...(queryKeyword ? { keyword: queryKeyword } : {}),
        },
        { signal: abortController.signal },
      );
      if (!mountedRef.current || ordersRequestSeqRef.current !== requestSeq || abortController.signal.aborted) return;
      const pageData = response.data;
      const incoming = pageData.items || [];
      const mergedById = new Map<number, OrderCustomer>();
      ordersRef.current.forEach((order) => mergedById.set(order.id, order));
      const newlyAdded: OrderCustomer[] = [];
      incoming.forEach((order) => {
        if (!mergedById.has(order.id)) {
          newlyAdded.push(order);
        }
        mergedById.set(order.id, order);
      });
      const mergedSorted = sortOrdersNewestFirst(Array.from(mergedById.values()));
      ordersRef.current = mergedSorted;
      ordersPageRef.current = pageData.page;
      const nextHasMore = Boolean(pageData.hasNext) && incoming.length > 0;
      hasMoreOrdersRef.current = nextHasMore;
      setOrders(mergedSorted);
      setOrdersTotal(Math.max(pageData.total, mergedSorted.length));
      setHasMoreOrders(nextHasMore);
      if (newlyAdded.length > 0) {
        const itemResults = await allSettledWithConcurrency(
          newlyAdded.slice(0, PROFILE_ORDER_ITEM_PREVIEW_LIMIT),
          async (order) => {
            try {
              const res = await orderApi.getItems(order.id, undefined, undefined, { signal: abortController.signal });
              return { orderId: order.id, items: res.data || [], failed: false } as OrderItemsPreviewResult;
            } catch (error) {
              reportNonBlockingError('Profile.loadMoreOrderItemsPreview', error);
              return { orderId: order.id, items: [], failed: true } as OrderItemsPreviewResult;
            }
          },
        );
        const previewResults = itemResults
          .filter((result): result is PromiseFulfilledResult<OrderItemsPreviewResult> => result.status === 'fulfilled')
          .map((result) => result.value);
        if (!mountedRef.current || ordersRequestSeqRef.current !== requestSeq || abortController.signal.aborted) return;
        setOrderItemsByOrderId((current) => ({
          ...current,
          ...Object.fromEntries(previewResults.map((result) => [result.orderId, result.items] as const)),
        }));
        setOrderItemPreviewFailedByOrderId((current) => {
          const next = { ...current };
          previewResults.forEach((result) => {
            if (result.failed) {
              next[result.orderId] = true;
            } else {
              delete next[result.orderId];
            }
          });
          return next;
        });
      }
    } catch (error) {
      if (abortController.signal.aborted) return;
      reportNonBlockingError('Profile.loadMoreOrders', error);
      if (mountedRef.current && ordersRequestSeqRef.current === requestSeq) {
        announceAccessibleMessage(profileLocalizationRef.current.t('pages.profile.fetchOrdersFailed'), 'error');
      }
    } finally {
      if (loadMoreOrdersAbortRef.current === abortController) {
        loadMoreOrdersAbortRef.current = null;
      }
      loadingMoreOrdersRef.current = false;
      if (mountedRef.current) {
        setLoadingMoreOrders(false);
      }
    }
  }, [
    profileLocalizationRef,
    setHasMoreOrders,
    setLoadingMoreOrders,
    setOrderItemPreviewFailedByOrderId,
    setOrderItemsByOrderId,
    setOrders,
    setOrdersTotal,
  ]);

  const hydrateOrderByOrderNo = useCallback(async (orderNo: string): Promise<OrderCustomer | null> => {
    const normalizedOrderNo = normalizeProfileOrderNo(orderNo);
    if (!mountedRef.current || !normalizedOrderNo) return null;
    const existing = ordersRef.current.find((order) => normalizeProfileOrderNo(order.orderNo) === normalizedOrderNo);
    if (existing) return existing;
    deepLinkOrderAbortRef.current?.abort();
    const abortController = createApiAbortController();
    deepLinkOrderAbortRef.current = abortController;
    const requestSeq = ordersRequestSeqRef.current;
    try {
      const response = await orderApi.getMineByOrderNo(normalizedOrderNo, { signal: abortController.signal });
      if (!mountedRef.current || ordersRequestSeqRef.current !== requestSeq || abortController.signal.aborted) {
        return null;
      }
      const hydratedOrder = response.data;
      if (!hydratedOrder || !hydratedOrder.id) {
        return null;
      }
      const mergedById = new Map<number, OrderCustomer>();
      ordersRef.current.forEach((order) => mergedById.set(order.id, order));
      mergedById.set(hydratedOrder.id, hydratedOrder);
      const mergedSorted = sortOrdersNewestFirst(Array.from(mergedById.values()));
      ordersRef.current = mergedSorted;
      setOrders(mergedSorted);
      setOrdersTotal((current) => Math.max(current, mergedSorted.length));
      try {
        const itemsRes = await orderApi.getItems(hydratedOrder.id, undefined, undefined, { signal: abortController.signal });
        if (mountedRef.current && ordersRequestSeqRef.current === requestSeq && !abortController.signal.aborted) {
          setOrderItemsByOrderId((current) => ({ ...current, [hydratedOrder.id]: itemsRes.data || [] }));
          setOrderItemPreviewFailedByOrderId((current) => {
            if (!current[hydratedOrder.id]) return current;
            const next = { ...current };
            delete next[hydratedOrder.id];
            return next;
          });
        }
      } catch (itemError) {
        if (!abortController.signal.aborted) {
          reportNonBlockingError('Profile.hydrateOrderItemsPreview', itemError);
          if (mountedRef.current && ordersRequestSeqRef.current === requestSeq) {
            setOrderItemPreviewFailedByOrderId((current) => ({ ...current, [hydratedOrder.id]: true }));
          }
        }
      }
      return hydratedOrder;
    } catch (error) {
      if (!abortController.signal.aborted) {
        reportNonBlockingError('Profile.hydrateOrderByOrderNo', error);
      }
      return null;
    } finally {
      if (deepLinkOrderAbortRef.current === abortController) {
        deepLinkOrderAbortRef.current = null;
      }
    }
  }, [
    setOrderItemPreviewFailedByOrderId,
    setOrderItemsByOrderId,
    setOrders,
    setOrdersTotal,
  ]);

  useEffect(() => {
    const syncSessionFromStorage = (forceBootstrap = false) => {
      if (!mountedRef.current) return;
      const token = getLocalStorageItem('token') || '';
      const userId = getLocalStorageItem('userId') || '';
      const nextSessionKey = token ? `${token}|${userId}` : '';
      if (!token) {
        activeSessionKeyRef.current = '';
        clearProfileSessionState();
        setAuthRequired(true);
        setLoading(false);
        return;
      }
      if (!forceBootstrap && activeSessionKeyRef.current === nextSessionKey) {
        return;
      }
      if (activeSessionKeyRef.current && activeSessionKeyRef.current !== nextSessionKey) {
        clearProfileSessionState();
      }
      activeSessionKeyRef.current = nextSessionKey;
      setAuthRequired(false);
      setLoading(true);
      fetchUserInfo();
      fetchOrders();
      fetchAddresses();
      fetchPetProfiles();
    };
    const handleAuthSessionChanged = () => {
      syncSessionFromStorage(false);
    };
    const handleStorageChanged = (event: StorageEvent) => {
      if (event.key === null || AUTH_SESSION_STORAGE_KEYS.includes(event.key)) {
        syncSessionFromStorage(false);
      }
    };
    syncSessionFromStorage(true);
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);
    window.addEventListener('storage', handleStorageChanged);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);
      window.removeEventListener('storage', handleStorageChanged);
    };
  }, [
    clearProfileSessionState,
    fetchAddresses,
    fetchOrders,
    fetchPetProfiles,
    fetchUserInfo,
    setAuthRequired,
    setLoading,
  ]);

  return {
    fetchAddresses,
    fetchOrders,
    fetchPetProfiles,
    fetchUserInfo,
    hydrateOrderByOrderNo,
    loadMoreOrders,
    mountedRef,
    ordersRef,
    paymentReturnSyncSeqRef,
  };
};
