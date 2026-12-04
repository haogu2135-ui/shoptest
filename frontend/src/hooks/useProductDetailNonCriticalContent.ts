import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import { couponApi, createApiAbortController, productApi, questionApi, reviewApi } from '../api';
import type { Language } from '../i18n';
import type {
  CouponPublic,
  ProductPublic as Product,
  ProductQuestionPublic,
  ProductQuestionSortOption,
  PublicReview,
  ReviewSortOption,
  ReviewStatsSummary,
  ReviewableOrder,
} from '../types';
import { getLocalStorageItem } from '../utils/safeStorage';
import { localizeProduct } from '../utils/localizedProduct';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  cacheProductRecommendations,
  getCachedProductRecommendations,
  normalizeQuestionText,
  type PendingProductQuestion,
} from '../pages/productDetailHelpers';

export const PRODUCT_REVIEW_PAGE_SIZE = 8;

export type ProductReviewQueryFilters = {
  rating: number | null;
  withPhotos: boolean;
  sort: ReviewSortOption;
};

type UseProductDetailNonCriticalContentParams = {
  id: string | undefined;
  language: Language;
  reviewFilters?: ProductReviewQueryFilters;
  setAvailableCoupons?: Dispatch<SetStateAction<CouponPublic[]>>;
  setAverageRating: Dispatch<SetStateAction<number>>;
  setClaimedCouponIds?: Dispatch<SetStateAction<number[]>>;
  setPendingQuestions: Dispatch<SetStateAction<PendingProductQuestion[]>>;
  setQuestions: Dispatch<SetStateAction<ProductQuestionPublic[]>>;
  setRecommendations: Dispatch<SetStateAction<Product[]>>;
  setRecommendationsLoadFailed: Dispatch<SetStateAction<boolean>>;
  setRecommendationsLoading: Dispatch<SetStateAction<boolean>>;
  setReviewFilters?: Dispatch<SetStateAction<ProductReviewQueryFilters>>;
  setReviewPage: Dispatch<SetStateAction<number>>;
  setReviewSummary?: Dispatch<SetStateAction<ReviewStatsSummary | null>>;
  setReviewTotal: Dispatch<SetStateAction<number>>;
  setReviewableOrders: Dispatch<SetStateAction<ReviewableOrder[]>>;
  setReviews: Dispatch<SetStateAction<PublicReview[]>>;
  setReviewsLoading: Dispatch<SetStateAction<boolean>>;
};

export const useProductDetailNonCriticalContent = ({
  id,
  language,
  reviewFilters,
  setAvailableCoupons,
  setAverageRating,
  setClaimedCouponIds,
  setPendingQuestions,
  setQuestions,
  setRecommendations,
  setRecommendationsLoadFailed,
  setRecommendationsLoading,
  setReviewFilters,
  setReviewPage,
  setReviewSummary,
  setReviewTotal,
  setReviewableOrders,
  setReviews,
  setReviewsLoading,
}: UseProductDetailNonCriticalContentParams) => {
  const nonCriticalRequestSeqRef = useRef(0);
  const nonCriticalLoadedRef = useRef(false);
  const nonCriticalAbortRef = useRef<AbortController | null>(null);
  const questionAbortRef = useRef<AbortController | null>(null);
  const questionSeqRef = useRef(0);
  const questionQueryRef = useRef<{ sort: ProductQuestionSortOption; search: string }>({
    sort: 'newest',
    search: '',
  });
  const reviewPageAbortRef = useRef<AbortController | null>(null);
  const reviewRequestSeqRef = useRef(0);
  const reviewFiltersRef = useRef<ProductReviewQueryFilters>(
    reviewFilters || { rating: null, withPhotos: false, sort: 'newest' },
  );
  if (reviewFilters) {
    reviewFiltersRef.current = reviewFilters;
  }

  const isCurrentNonCriticalRequest = useCallback((requestSeq: number, signal?: AbortSignal) => (
    nonCriticalRequestSeqRef.current === requestSeq && !signal?.aborted
  ), []);

  const buildReviewRequestOptions = (
    pageZeroBased: number,
    signal: AbortSignal | undefined,
    filters: ProductReviewQueryFilters,
  ) => ({
    ...(signal ? { signal } : {}),
    page: pageZeroBased,
    size: PRODUCT_REVIEW_PAGE_SIZE,
    ...(filters.rating !== null ? { rating: filters.rating } : {}),
    ...(filters.withPhotos ? { withPhotos: true } : {}),
    ...(filters.sort && filters.sort !== 'newest' ? { sort: filters.sort } : {}),
  });

  const loadReviewsPage = useCallback(async (
    requestSeq: number,
    signal: AbortSignal | undefined,
    page: number,
    filtersOverride?: ProductReviewQueryFilters,
  ) => {
    const normalizedPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
    const activeFilters = filtersOverride || reviewFiltersRef.current;
    const reviewSeq = reviewRequestSeqRef.current + 1;
    reviewRequestSeqRef.current = reviewSeq;
    const isCurrentReviewFetch = () => isCurrentNonCriticalRequest(requestSeq, signal) && reviewRequestSeqRef.current === reviewSeq;
    if (isCurrentReviewFetch()) {
      setReviewsLoading(true);
    }
    try {
      const res = await reviewApi.getAll(
        Number(id),
        buildReviewRequestOptions(normalizedPage - 1, signal, activeFilters),
      );
      if (!isCurrentReviewFetch()) return;
      const nextReviews = res.data.reviews || [];
      const rawTotal = Number(res.data?.total);
      const nextTotal = Number.isFinite(rawTotal) && rawTotal >= 0 ? Math.floor(rawTotal) : nextReviews.length;
      setReviews(nextReviews);
      setReviewTotal(Math.max(nextTotal, nextReviews.length));
      setReviewPage(normalizedPage);
      setAverageRating(Number(res.data?.averageRating || 0));
    } catch (error) {
      if (!isCurrentReviewFetch()) return;
      reportNonBlockingError('ProductDetail.fetchReviews', error);
    } finally {
      if (isCurrentReviewFetch()) {
        setReviewsLoading(false);
      }
    }
  }, [id, isCurrentNonCriticalRequest, setAverageRating, setReviewPage, setReviewTotal, setReviews, setReviewsLoading]);

  const fetchReviewSummary = useCallback(async (requestSeq: number, signal = nonCriticalAbortRef.current?.signal) => {
    if (!setReviewSummary || typeof reviewApi?.getSummary !== 'function') return;
    try {
      const res = await reviewApi.getSummary(Number(id), signal ? { signal } : undefined);
      if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
      setReviewSummary(res.data || null);
      if (res.data && Number.isFinite(Number(res.data.averageRating)) && Number(res.data.averageRating) > 0) {
        setAverageRating(Number(res.data.averageRating));
      }
    } catch (error) {
      if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
      reportNonBlockingError('ProductDetail.fetchReviewSummary', error);
    }
  }, [id, isCurrentNonCriticalRequest, setAverageRating, setReviewSummary]);

  const fetchReviews = useCallback(async (requestSeq: number, signal = nonCriticalAbortRef.current?.signal) => {
    const activeFilters = reviewFiltersRef.current;
    const reviewSeq = reviewRequestSeqRef.current + 1;
    reviewRequestSeqRef.current = reviewSeq;
    const isCurrentReviewFetch = () => isCurrentNonCriticalRequest(requestSeq, signal) && reviewRequestSeqRef.current === reviewSeq;
    if (isCurrentReviewFetch()) {
      setReviewsLoading(true);
    }
    try {
      const res = await reviewApi.getAll(
        Number(id),
        buildReviewRequestOptions(0, signal, activeFilters),
      );
      if (!isCurrentReviewFetch()) return;
      const nextReviews = res.data.reviews || [];
      const rawTotal = Number(res.data?.total);
      const nextTotal = Number.isFinite(rawTotal) && rawTotal >= 0 ? Math.floor(rawTotal) : nextReviews.length;
      setReviews(res.data.reviews || []);
      setReviewTotal(Math.max(nextTotal, nextReviews.length));
      setReviewPage(1);
      setAverageRating(Number(res.data?.averageRating || 0));
    } catch (error) {
      if (!isCurrentReviewFetch()) return;
      reportNonBlockingError('ProductDetail.fetchReviews', error);
    } finally {
      if (isCurrentReviewFetch()) {
        setReviewsLoading(false);
      }
    }
    void fetchReviewSummary(requestSeq, signal);
  }, [fetchReviewSummary, id, isCurrentNonCriticalRequest, setAverageRating, setReviewPage, setReviewTotal, setReviews, setReviewsLoading]);

  const handleReviewPageChange = useCallback(async (nextPage: number) => {
    const requestSeq = nonCriticalRequestSeqRef.current;
    reviewPageAbortRef.current?.abort();
    const abortController = createApiAbortController();
    reviewPageAbortRef.current = abortController;
    try {
      await loadReviewsPage(requestSeq, abortController.signal, nextPage);
    } finally {
      if (reviewPageAbortRef.current === abortController) {
        reviewPageAbortRef.current = null;
      }
    }
  }, [loadReviewsPage]);

  const handleReviewFilterChange = useCallback(async (nextFilters: ProductReviewQueryFilters) => {
    reviewFiltersRef.current = nextFilters;
    setReviewFilters?.(nextFilters);
    const requestSeq = nonCriticalRequestSeqRef.current;
    reviewPageAbortRef.current?.abort();
    const abortController = createApiAbortController();
    reviewPageAbortRef.current = abortController;
    try {
      await loadReviewsPage(requestSeq, abortController.signal, 1, nextFilters);
    } finally {
      if (reviewPageAbortRef.current === abortController) {
        reviewPageAbortRef.current = null;
      }
    }
  }, [loadReviewsPage, setReviewFilters]);

  const fetchCoupons = useCallback(async (requestSeq: number, signal = nonCriticalAbortRef.current?.signal) => {
    if (!setAvailableCoupons || typeof couponApi?.getPublic !== 'function') return;
    try {
      const publicRes = await couponApi.getPublic(signal ? { signal } : undefined);
      if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
      setAvailableCoupons(Array.isArray(publicRes.data) ? publicRes.data : []);
    } catch (error) {
      if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
      reportNonBlockingError('ProductDetail.fetchPublicCoupons', error);
      setAvailableCoupons([]);
    }
    const token = getLocalStorageItem('token');
    if (token && setClaimedCouponIds && typeof couponApi?.getByUser === 'function') {
      try {
        const userRes = await couponApi.getByUser(0, signal ? { signal } : undefined);
        if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
        const ownedIds = (Array.isArray(userRes.data) ? userRes.data : [])
          .map((item) => Number(item.couponId))
          .filter((couponId) => Number.isFinite(couponId) && couponId > 0);
        setClaimedCouponIds(Array.from(new Set(ownedIds)));
      } catch (error) {
        if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
        reportNonBlockingError('ProductDetail.fetchUserCoupons', error);
      }
    }
  }, [isCurrentNonCriticalRequest, setAvailableCoupons, setClaimedCouponIds]);

  const fetchRecommendations = useCallback(async (requestSeq: number, signal = nonCriticalAbortRef.current?.signal) => {
    if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
    setRecommendationsLoading(true);
    setRecommendationsLoadFailed(false);
    try {
      const cacheKey = `${language}|${id}`;
      const cached = getCachedProductRecommendations(cacheKey);
      if (cached) {
        if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
        setRecommendations(cached);
        setRecommendationsLoadFailed(false);
        return;
      }
      const res = await productApi.getRecommendations(Number(id), signal ? { signal } : undefined);
      const items = res.data.map((item: Product) => localizeProduct(item, language));
      if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
      cacheProductRecommendations(cacheKey, items);
      setRecommendations(items);
      setRecommendationsLoadFailed(false);
    } catch (error) {
      if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
      reportNonBlockingError('ProductDetail.fetchRecommendations', error);
      setRecommendations([]);
      setRecommendationsLoadFailed(true);
    } finally {
      if (isCurrentNonCriticalRequest(requestSeq, signal)) {
        setRecommendationsLoading(false);
      }
    }
  }, [id, isCurrentNonCriticalRequest, language, setRecommendations, setRecommendationsLoadFailed, setRecommendationsLoading]);

  const fetchQuestions = useCallback(async (
    requestSeq: number,
    signal = nonCriticalAbortRef.current?.signal,
    queryOverride?: { sort?: ProductQuestionSortOption; search?: string },
  ) => {
    const activeQuery = queryOverride
      ? {
          sort: queryOverride.sort === 'helpful' ? ('helpful' as const) : ('newest' as const),
          search: String(queryOverride.search || '').trim(),
        }
      : questionQueryRef.current;
    const questionSeq = questionSeqRef.current + 1;
    questionSeqRef.current = questionSeq;
    const isCurrentQuestionFetch = () => (
      isCurrentNonCriticalRequest(requestSeq, signal) && questionSeqRef.current === questionSeq
    );
    try {
      const hasCustomQuery = activeQuery.sort === 'helpful' || Boolean(activeQuery.search);
      const res = hasCustomQuery
        ? await questionApi.getByProduct(Number(id), {
            sort: activeQuery.sort,
            ...(activeQuery.search ? { search: activeQuery.search } : {}),
            ...(signal ? { signal } : {}),
          })
        : await questionApi.getByProduct(Number(id), signal ? { signal } : undefined);
      if (!isCurrentQuestionFetch()) return;
      const answeredQuestions = res.data || [];
      setQuestions(answeredQuestions);
      setPendingQuestions((current) => current.filter((pendingQuestion) => (
        !answeredQuestions.some((question) => normalizeQuestionText(question.question) === normalizeQuestionText(pendingQuestion.question))
      )));
    } catch (error) {
      if (!isCurrentQuestionFetch()) return;
      reportNonBlockingError('ProductDetail.fetchQuestions', error);
      setQuestions([]);
    }
  }, [id, isCurrentNonCriticalRequest, setPendingQuestions, setQuestions]);

  const handleQuestionQueryChange = useCallback(async (nextQuery: { sort?: ProductQuestionSortOption; search?: string }) => {
    const normalized: { sort: ProductQuestionSortOption; search: string } = {
      sort: nextQuery.sort === 'helpful' ? 'helpful' : 'newest',
      search: String(nextQuery.search || '').trim(),
    };
    questionQueryRef.current = normalized;
    const requestSeq = nonCriticalRequestSeqRef.current;
    questionAbortRef.current?.abort();
    const abortController = createApiAbortController();
    questionAbortRef.current = abortController;
    try {
      await fetchQuestions(requestSeq, abortController.signal, normalized);
    } finally {
      if (questionAbortRef.current === abortController) {
        questionAbortRef.current = null;
      }
    }
  }, [fetchQuestions]);

  const fetchReviewableOrders = useCallback(async (requestSeq: number, signal = nonCriticalAbortRef.current?.signal) => {
    try {
      const ordersRes = await reviewApi.getReviewableOrders(Number(id), signal ? { signal } : undefined);
      if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
      setReviewableOrders(ordersRes.data || []);
    } catch (error) {
      if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;
      reportNonBlockingError('ProductDetail.fetchReviewableOrders', error);
      setReviewableOrders([]);
    }
  }, [id, isCurrentNonCriticalRequest, setReviewableOrders]);

  const warmNonCriticalContent = useCallback((requestSeq: number) => {
    if (!isCurrentNonCriticalRequest(requestSeq)) return;
    if (nonCriticalLoadedRef.current) return;
    nonCriticalLoadedRef.current = true;
    nonCriticalAbortRef.current?.abort();
    const abortController = createApiAbortController();
    nonCriticalAbortRef.current = abortController;
    const token = getLocalStorageItem('token');
    fetchReviews(requestSeq, abortController.signal);
    fetchQuestions(requestSeq, abortController.signal);
    fetchRecommendations(requestSeq, abortController.signal);
    fetchCoupons(requestSeq, abortController.signal);
    if (token) {
      fetchReviewableOrders(requestSeq, abortController.signal);
    }
  }, [fetchCoupons, fetchQuestions, fetchRecommendations, fetchReviewableOrders, fetchReviews, isCurrentNonCriticalRequest]);

  const cancelNonCriticalContent = useCallback(() => {
    nonCriticalRequestSeqRef.current += 1;
    questionSeqRef.current += 1;
    reviewRequestSeqRef.current += 1;
    nonCriticalAbortRef.current?.abort();
    nonCriticalAbortRef.current = null;
    questionAbortRef.current?.abort();
    questionAbortRef.current = null;
    questionQueryRef.current = { sort: 'newest', search: '' };
    reviewPageAbortRef.current?.abort();
    reviewPageAbortRef.current = null;
  }, []);

  return {
    fetchCoupons,
    fetchQuestions,
    fetchReviewSummary,
    fetchReviewableOrders,
    fetchReviews,
    handleQuestionQueryChange,
    handleReviewFilterChange,
    handleReviewPageChange,
    isCurrentNonCriticalRequest,
    cancelNonCriticalContent,
    nonCriticalLoadedRef,
    nonCriticalRequestSeqRef,
    warmNonCriticalContent,
  };
};
