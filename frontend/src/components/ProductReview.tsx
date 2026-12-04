import React, { useEffect, useMemo, useRef, useState } from 'react';
import ShopRate from './ShopRate';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from './ShopIcon';
import { ShopTextArea } from './ShopInput';
import ShopSelect from './ShopSelect';
import ShopModal from './ShopModal';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../i18n';
import type { PublicReview, ReviewSortOption, ReviewStatsSummary, ReviewableOrder } from '../types';
import { createApiAbortController, reviewApi } from '../api';
import type { ApiRequestOptions } from '../api';
import { buildLoginUrlFromWindow, getCurrentRelativeUrl } from '../utils/authRedirect';
import { formatSafeDate, formatSafeDateTime } from '../utils/dateFormat';
import { getLocalStorageItem } from '../utils/safeStorage';
import { getApiErrorMessage } from '../utils/apiError';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import ShopButton from './ShopButton';
import ShopSearchField from './ShopSearchField';
import ShopPopconfirm from './ShopPopconfirm';
import ShopUpload from './ShopUpload';
import ShopAvatar from './ShopAvatar';
import './ProductReview.css';

const MAX_REVIEW_IMAGES = 4;
const MAX_REVIEW_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_REVIEW_COMMENT_LENGTH = 1000;
const REVIEW_IMAGE_URL_PATTERN = /^\/uploads\/reviews\/[0-9a-fA-F-]{36}\.(?:jpg|jpeg|png|gif|webp)$/i;
const ALLOWED_REVIEW_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const STAR_LEVELS = [5, 4, 3, 2, 1] as const;

export type ProductReviewFilterState = {
    rating: number | null;
    withPhotos: boolean;
    sort: ReviewSortOption;
};

interface ProductReviewProps {
    productId: number;
    reviews: PublicReview[];
    reviewSummary?: ReviewStatsSummary | null;
    totalReviews?: number;
    currentPage?: number;
    pageSize?: number;
    loadingReviews?: boolean;
    activeFilters?: ProductReviewFilterState;
    onFilterChange?: (filters: ProductReviewFilterState) => void | Promise<void>;
    onPageChange?: (page: number) => void | Promise<void>;
    onHelpfulUpdated?: (reviewId: number, helpfulCount: number, voted: boolean) => void;
    onReviewUpdated?: (review: PublicReview) => void;
    onReviewDeleted?: (reviewId: number) => void;
    reviewableOrders: ReviewableOrder[];
    onAddReview: (orderId: number, rating: number, comment: string, imageUrls: string[], options?: ApiRequestOptions) => Promise<void>;
}

type ReviewLightboxPhoto = {
    key: string;
    url: string;
    reviewId: number;
    username?: string;
    rating?: number;
    commentSnippet?: string;
};

type ExtendedPublicReview = PublicReview & {
    verifiedPurchase?: boolean;
    orderId?: number | null;
    specs?: string | null;
    variantLabel?: string | null;
    selectedOptions?: Record<string, string> | null;
};

const isVerifiedPurchaseReview = (review: ExtendedPublicReview): boolean => (
    review.verifiedPurchase !== false
);

const formatSpecRecordValues = (record: Record<string, unknown>): string => {
    const values: string[] = [];
    for (const [key, rawValue] of Object.entries(record)) {
        if (key.startsWith('_')) continue;
        if (rawValue && typeof rawValue === 'object') continue;
        const normalized = String(rawValue || '').trim();
        if (normalized) values.push(normalized);
    }
    return values.join(' / ');
};

const parseSpecStringLabel = (rawSpecs?: string | null): string => {
    if (typeof rawSpecs !== 'string' || !rawSpecs.trim()) return '';
    const trimmed = rawSpecs.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
            const parsed = JSON.parse(trimmed) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return formatSpecRecordValues(parsed as Record<string, unknown>);
            }
        } catch (_error) {
            return trimmed;
        }
    }
    return trimmed;
};

const resolveReviewedVariantLabel = (review: ExtendedPublicReview): string => {
    if (typeof review.variantLabel === 'string' && review.variantLabel.trim()) {
        return review.variantLabel.trim();
    }
    if (review.selectedOptions && typeof review.selectedOptions === 'object') {
        const formatted = formatSpecRecordValues(review.selectedOptions);
        if (formatted) return formatted;
    }
    const fromSelectedSpecs = parseSpecStringLabel(review.selectedSpecs);
    if (fromSelectedSpecs) return fromSelectedSpecs;
    return parseSpecStringLabel(review.specs);
};

const buildFallbackSummary = (productId: number, reviews: PublicReview[]): ReviewStatsSummary => {
    const distribution = { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 };
    let ratingSum = 0;
    let withPhotosCount = 0;
    for (const review of reviews) {
        const clamped = Math.min(5, Math.max(1, Math.round(Number(review.rating) || 0)));
        const key = String(clamped) as '5' | '4' | '3' | '2' | '1';
        distribution[key] += 1;
        ratingSum += clamped;
        if (Array.isArray(review.imageUrls) && review.imageUrls.length > 0) {
            withPhotosCount += 1;
        }
    }
    const totalCount = reviews.length;
    return {
        productId,
        totalCount,
        averageRating: totalCount > 0 ? Number((ratingSum / totalCount).toFixed(2)) : 0,
        withPhotosCount,
        distribution,
    };
};

export const ProductReview: React.FC<ProductReviewProps> = ({
    productId,
    reviews,
    reviewSummary,
    totalReviews,
    currentPage,
    pageSize = 8,
    loadingReviews = false,
    activeFilters,
    onFilterChange,
    onPageChange,
    onHelpfulUpdated,
    onReviewUpdated,
    onReviewDeleted,
    reviewableOrders,
    onAddReview,
}) => {
    const navigate = useNavigate();
    const isLoggedIn = !!getLocalStorageItem('token');
    const [rating, setRating] = useState(5);
    const [comment, setComment] = useState('');
    const [orderId, setOrderId] = useState<number | undefined>(reviewableOrders[0]?.id);
    const [submitting, setSubmitting] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [imageUrls, setImageUrls] = useState<string[]>([]);
    const [reviewPage, setReviewPage] = useState(1);
    const [reviewSearchQuery, setReviewSearchQuery] = useState('');
    const [localFilters, setLocalFilters] = useState<ProductReviewFilterState>({
        rating: null,
        withPhotos: false,
        sort: 'newest',
    });
    const [helpfulOverrides, setHelpfulOverrides] = useState<Record<number, { count: number; voted: boolean }>>({});
    const [helpfulPendingIds, setHelpfulPendingIds] = useState<number[]>([]);
    const [reportedOverrides, setReportedOverrides] = useState<Record<number, boolean>>({});
    const [reportingReview, setReportingReview] = useState<PublicReview | null>(null);
    const [reportReason, setReportReason] = useState('');
    const [reportSubmitting, setReportSubmitting] = useState(false);
    const [lightboxState, setLightboxState] = useState<{ items: ReviewLightboxPhoto[]; index: number } | null>(null);
    const [composerUserToggled, setComposerUserToggled] = useState(false);
    const [composerManualOpen, setComposerManualOpen] = useState(false);
    const [editedReviews, setEditedReviews] = useState<Record<number, PublicReview>>({});
    const [deletedReviewIds, setDeletedReviewIds] = useState<number[]>([]);
    const [editingReview, setEditingReview] = useState<PublicReview | null>(null);
    const [editRating, setEditRating] = useState(5);
    const [editComment, setEditComment] = useState('');
    const [editImageUrls, setEditImageUrls] = useState<string[]>([]);
    const [editUploadingImage, setEditUploadingImage] = useState(false);
    const [editSubmitting, setEditSubmitting] = useState(false);
    const [deletingReviewId, setDeletingReviewId] = useState<number | null>(null);
    const mountedRef = useRef(true);
    const uploadingRef = useRef(false);
    const submittingRef = useRef(false);
    const uploadAbortRef = useRef<AbortController | null>(null);
    const submitAbortRef = useRef<AbortController | null>(null);
    const { t, language } = useLanguage();
    const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
    const selectedReviewOrder = reviewableOrders.find((order) => Number(order.id) === Number(orderId));
    const selectedReviewOrderLabel = selectedReviewOrder?.orderNo || (selectedReviewOrder ? `#${selectedReviewOrder.id}` : t('pages.review.selectOrder'));
    const reviewOrderSelectLabel = `${t('pages.review.selectOrder')}: ${selectedReviewOrderLabel}`;
    const reviewRatingLabel = `${t('pages.productDetail.rating')}: ${rating}, ${selectedReviewOrderLabel}`;
    const reviewCommentLabel = `${t('pages.review.placeholder')}: ${selectedReviewOrderLabel}`;
    const reviewSubmitLabel = `${t('pages.review.submit')}: ${selectedReviewOrderLabel}, ${t('pages.productDetail.rating')} ${rating}`;
    const reviewImageUploadLabel = `${t('pages.review.imageUpload')}: ${selectedReviewOrderLabel}`;

    const isServerFiltered = typeof onFilterChange === 'function';
    const currentFilters = activeFilters || localFilters;

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            uploadAbortRef.current?.abort();
            submitAbortRef.current?.abort();
            uploadAbortRef.current = null;
            submitAbortRef.current = null;
            uploadingRef.current = false;
            submittingRef.current = false;
        };
    }, []);

    useEffect(() => {
        uploadAbortRef.current?.abort();
        submitAbortRef.current?.abort();
        uploadAbortRef.current = null;
        submitAbortRef.current = null;
        uploadingRef.current = false;
        submittingRef.current = false;
        setUploadingImage(false);
        setSubmitting(false);
        setComment('');
        setRating(5);
        setImageUrls([]);
        setReviewPage(1);
        setLocalFilters({ rating: null, withPhotos: false, sort: 'newest' });
        setHelpfulOverrides({});
        setHelpfulPendingIds([]);
        setLightboxState(null);
        setComposerUserToggled(false);
        setComposerManualOpen(false);
        setEditedReviews({});
        setDeletedReviewIds([]);
        setEditingReview(null);
        setEditSubmitting(false);
        setEditUploadingImage(false);
        setDeletingReviewId(null);
    }, [productId]);

    useEffect(() => {
        setOrderId((current) =>
            current && reviewableOrders.some((order) => order.id === current)
                ? current
                : reviewableOrders[0]?.id
        );
    }, [reviewableOrders]);

    useEffect(() => {
        if (!lightboxState) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setLightboxState(null);
            } else if (event.key === 'ArrowLeft' && lightboxState.items.length > 1) {
                event.preventDefault();
                setLightboxState((prev) => (
                    prev
                        ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length }
                        : null
                ));
            } else if (event.key === 'ArrowRight' && lightboxState.items.length > 1) {
                event.preventDefault();
                setLightboxState((prev) => (
                    prev
                        ? { ...prev, index: (prev.index + 1) % prev.items.length }
                        : null
                ));
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [lightboxState]);

    const effectiveReviews = useMemo(() => {
        if (deletedReviewIds.length === 0 && Object.keys(editedReviews).length === 0) {
            return reviews;
        }
        return reviews
            .filter((item) => !deletedReviewIds.includes(item.id))
            .map((item) => editedReviews[item.id] || item);
    }, [deletedReviewIds, editedReviews, reviews]);

    const effectiveSummary = useMemo(
        () => reviewSummary || buildFallbackSummary(productId, effectiveReviews),
        [effectiveReviews, productId, reviewSummary],
    );

    const aggregatedReviewPhotos = useMemo(() => {
        const summaryPhotos = Array.isArray(reviewSummary?.recentPhotos)
            ? reviewSummary?.recentPhotos || []
            : [];
        if (summaryPhotos.length > 0) {
            const items: ReviewLightboxPhoto[] = [];
            summaryPhotos.forEach((photo, photoIndex) => {
                if (!photo || deletedReviewIds.includes(photo.reviewId)) return;
                const trimmed = String(photo.url || '').trim();
                if (!trimmed) return;
                const ratingNum = Number(photo.rating);
                items.push({
                    key: `summary-${photo.reviewId}-${photoIndex}-${trimmed}`,
                    url: trimmed,
                    reviewId: photo.reviewId,
                    username: String(photo.username || '').trim() || undefined,
                    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum : undefined,
                    commentSnippet: String(photo.commentSnippet || '').trim() || undefined,
                });
            });
            if (items.length > 0) return items;
        }
        const items: ReviewLightboxPhoto[] = [];
        for (const review of effectiveReviews) {
            const photos = Array.isArray(review.imageUrls)
                ? review.imageUrls.slice(0, MAX_REVIEW_IMAGES)
                : [];
            const reviewSnippet = String(review.comment || '').trim().slice(0, 140) || undefined;
            const reviewRating = Number(review.rating);
            photos.forEach((rawUrl, photoIndex) => {
                const trimmed = String(rawUrl || '').trim();
                if (!trimmed) return;
                items.push({
                    key: `${review.id}-${photoIndex}-${trimmed}`,
                    url: trimmed,
                    reviewId: review.id,
                    username: String(review.username || '').trim() || undefined,
                    rating: Number.isFinite(reviewRating) && reviewRating > 0 ? reviewRating : undefined,
                    commentSnippet: reviewSnippet,
                });
            });
        }
        return items;
    }, [deletedReviewIds, effectiveReviews, reviewSummary?.recentPhotos]);

    const applyFilterUpdate = (next: ProductReviewFilterState) => {
        setReviewPage(1);
        if (onFilterChange) {
            void onFilterChange(next);
        } else {
            setLocalFilters(next);
        }
    };

    const handleToggleStarFilter = (star: number) => {
        applyFilterUpdate({
            ...currentFilters,
            rating: currentFilters.rating === star ? null : star,
        });
    };

    const handleToggleWithPhotos = () => {
        applyFilterUpdate({
            ...currentFilters,
            withPhotos: !currentFilters.withPhotos,
        });
    };

    const handleClearFilters = () => {
        setReviewSearchQuery('');
        applyFilterUpdate({
            rating: null,
            withPhotos: false,
            sort: currentFilters.sort,
        });
    };

    const handleSortChange = (nextSort: string | undefined) => {
        const normalized: ReviewSortOption = (
            nextSort === 'highest' || nextSort === 'lowest' || nextSort === 'helpful'
                ? nextSort
                : 'newest'
        );
        applyFilterUpdate({
            ...currentFilters,
            sort: normalized,
        });
    };

    const handleHelpfulToggle = async (review: PublicReview) => {
        if (!isLoggedIn) {
            announceAccessibleMessage(t('pages.review.helpfulLoginRequired'), 'warning');
            navigate(buildLoginUrlFromWindow());
            return;
        }
        if (helpfulPendingIds.includes(review.id)) return;
        const currentOverride = helpfulOverrides[review.id];
        const prevCount = currentOverride ? currentOverride.count : Math.max(0, Number(review.helpfulCount || 0));
        const prevVoted = currentOverride ? currentOverride.voted : Boolean(review.userHasVoted);
        const optimisticVoted = !prevVoted;
        const optimisticCount = Math.max(0, prevCount + (optimisticVoted ? 1 : -1));

        setHelpfulPendingIds((ids) => [...ids, review.id]);
        setHelpfulOverrides((prev) => ({
            ...prev,
            [review.id]: { count: optimisticCount, voted: optimisticVoted },
        }));

        try {
            const res = await reviewApi.toggleHelpful(review.id);
            if (!mountedRef.current) return;
            const nextCount = Number.isFinite(Number(res.data?.helpfulCount))
                ? Math.max(0, Math.floor(Number(res.data.helpfulCount)))
                : optimisticCount;
            const nextVoted = typeof res.data?.voted === 'boolean' ? res.data.voted : optimisticVoted;
            setHelpfulOverrides((prev) => ({
                ...prev,
                [review.id]: { count: nextCount, voted: nextVoted },
            }));
            onHelpfulUpdated?.(review.id, nextCount, nextVoted);
        } catch (error: unknown) {
            if (!mountedRef.current) return;
            setHelpfulOverrides((prev) => ({
                ...prev,
                [review.id]: { count: prevCount, voted: prevVoted },
            }));
            announceAccessibleMessage(getApiErrorMessage(error, t('pages.review.helpfulFailed'), language), 'error');
        } finally {
            if (mountedRef.current) {
                setHelpfulPendingIds((ids) => ids.filter((id) => id !== review.id));
            }
        }
    };

    const openReportModal = (review: PublicReview) => {
        if (!isLoggedIn) {
            announceAccessibleMessage(t('pages.review.reportLoginRequired'), 'warning');
            navigate(buildLoginUrlFromWindow());
            return;
        }
        setReportingReview(review);
        setReportReason('');
    };

    const handleSubmitReport = async () => {
        if (!reportingReview || reportSubmitting) return;
        const targetId = reportingReview.id;
        setReportSubmitting(true);
        try {
            const res = await reviewApi.report(targetId, reportReason.trim() || undefined);
            if (!mountedRef.current) return;
            setReportedOverrides((prev) => ({ ...prev, [targetId]: true }));
            setReportingReview(null);
            setReportReason('');
            announceAccessibleMessage(
                res?.data?.alreadyReported ? t('pages.review.alreadyReported') : t('pages.review.reportSuccess'),
                res?.data?.alreadyReported ? 'info' : 'success',
            );
        } catch (error: unknown) {
            if (!mountedRef.current) return;
            announceAccessibleMessage(getApiErrorMessage(error, t('pages.review.reportFailed'), language), 'error');
        } finally {
            if (mountedRef.current) {
                setReportSubmitting(false);
            }
        }
    };

    const handleImageUpload = async (file: File) => {
        if (!mountedRef.current || uploadingRef.current || submittingRef.current) return ShopUpload.LIST_IGNORE;
        if (!file.type || !ALLOWED_REVIEW_IMAGE_TYPES.has(file.type.toLowerCase())) {
            announceAccessibleMessage(t('pages.review.imageInvalidType'), 'warning');
            return ShopUpload.LIST_IGNORE;
        }
        if (file.size > MAX_REVIEW_IMAGE_SIZE_BYTES) {
            announceAccessibleMessage(t('pages.review.imageTooLarge'), 'warning');
            return ShopUpload.LIST_IGNORE;
        }
        if (imageUrls.length >= MAX_REVIEW_IMAGES) {
            announceAccessibleMessage(t('pages.review.imageLimit', { count: MAX_REVIEW_IMAGES }), 'warning');
            return ShopUpload.LIST_IGNORE;
        }
        uploadingRef.current = true;
        const abortController = createApiAbortController();
        uploadAbortRef.current = abortController;
        setUploadingImage(true);
        try {
            const res = await reviewApi.uploadImage(file, { signal: abortController.signal });
            if (!mountedRef.current || abortController.signal.aborted) return ShopUpload.LIST_IGNORE;
            const uploadedUrl = String(res.data.imageUrl || '').trim();
            if (!uploadedUrl) {
                throw new Error('Empty review image URL');
            }
            setImageUrls((current) => [...current, uploadedUrl].slice(0, MAX_REVIEW_IMAGES));
            announceAccessibleMessage(t('pages.review.imageUploadSuccess'), 'success');
        } catch (error: unknown) {
            if (!mountedRef.current || abortController.signal.aborted) return ShopUpload.LIST_IGNORE;
            announceAccessibleMessage(getApiErrorMessage(error, t('pages.review.imageUploadFailed'), language), 'error');
        } finally {
            if (uploadAbortRef.current === abortController) {
                uploadAbortRef.current = null;
                uploadingRef.current = false;
                if (mountedRef.current) setUploadingImage(false);
            }
        }
        return ShopUpload.LIST_IGNORE;
    };

    const removeImage = (imageUrl: string) => {
        setImageUrls((current) => current.filter((item) => item !== imageUrl));
    };

    const handleSubmit = async () => {
        if (!mountedRef.current || submittingRef.current || uploadingRef.current) return;
        if (!isLoggedIn) {
            announceAccessibleMessage(t('messages.loginRequired'), 'warning');
            navigate(buildLoginUrlFromWindow());
            return;
        }
        if (!orderId) {
            announceAccessibleMessage(t('pages.review.selectOrder'), 'warning');
            return;
        }
        if (!comment.trim()) {
            announceAccessibleMessage(t('pages.review.emptyComment'), 'warning');
            return;
        }
        if (comment.trim().length > MAX_REVIEW_COMMENT_LENGTH) {
            announceAccessibleMessage(t('pages.review.commentTooLong', { count: MAX_REVIEW_COMMENT_LENGTH }), 'warning');
            return;
        }
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            announceAccessibleMessage(t('pages.review.invalidRating'), 'warning');
            return;
        }
        const safeImageUrls = imageUrls
            .map((imageUrl) => imageUrl.trim())
            .filter(Boolean);
        if (safeImageUrls.length > MAX_REVIEW_IMAGES || safeImageUrls.some((imageUrl) => !REVIEW_IMAGE_URL_PATTERN.test(imageUrl))) {
            announceAccessibleMessage(t('pages.review.imageInvalid'), 'warning');
            return;
        }

        submittingRef.current = true;
        const abortController = createApiAbortController();
        submitAbortRef.current = abortController;
        setSubmitting(true);
        try {
            await onAddReview(orderId, rating, comment.trim(), safeImageUrls, { signal: abortController.signal });
            if (!mountedRef.current || abortController.signal.aborted) return;
            setComment('');
            setRating(5);
            setImageUrls([]);
            setOrderId(undefined);
            setReviewPage(1);
            setComposerUserToggled(true);
            setComposerManualOpen(false);
            announceAccessibleMessage(t('pages.review.success'), 'success');
        } catch (error: unknown) {
            if (!mountedRef.current || abortController.signal.aborted) return;
            announceAccessibleMessage(getApiErrorMessage(error, t('pages.review.failed'), language), 'error');
        } finally {
            if (submitAbortRef.current === abortController) {
                submitAbortRef.current = null;
                submittingRef.current = false;
                if (mountedRef.current) setSubmitting(false);
            }
        }
    };

    const openEditReviewModal = (review: PublicReview) => {
        setEditingReview(review);
        setEditRating(Math.min(5, Math.max(1, Math.round(Number(review.rating) || 5))));
        setEditComment(String(review.comment || ''));
        setEditImageUrls(Array.isArray(review.imageUrls) ? review.imageUrls.slice(0, MAX_REVIEW_IMAGES) : []);
    };

    const closeEditReviewModal = () => {
        if (editSubmitting || editUploadingImage) return;
        setEditingReview(null);
    };

    const handleEditImageUpload = async (file: File) => {
        if (!mountedRef.current || editUploadingImage || editSubmitting) return ShopUpload.LIST_IGNORE;
        if (!file.type || !ALLOWED_REVIEW_IMAGE_TYPES.has(file.type.toLowerCase())) {
            announceAccessibleMessage(t('pages.review.imageInvalidType'), 'warning');
            return ShopUpload.LIST_IGNORE;
        }
        if (file.size > MAX_REVIEW_IMAGE_SIZE_BYTES) {
            announceAccessibleMessage(t('pages.review.imageTooLarge'), 'warning');
            return ShopUpload.LIST_IGNORE;
        }
        if (editImageUrls.length >= MAX_REVIEW_IMAGES) {
            announceAccessibleMessage(t('pages.review.imageLimit', { count: MAX_REVIEW_IMAGES }), 'warning');
            return ShopUpload.LIST_IGNORE;
        }
        setEditUploadingImage(true);
        try {
            const res = await reviewApi.uploadImage(file);
            if (!mountedRef.current) return ShopUpload.LIST_IGNORE;
            const uploadedUrl = String(res.data?.imageUrl || '').trim();
            if (!uploadedUrl) throw new Error('Empty review image URL');
            setEditImageUrls((current) => [...current, uploadedUrl].slice(0, MAX_REVIEW_IMAGES));
            announceAccessibleMessage(t('pages.review.imageUploadSuccess'), 'success');
        } catch (error: unknown) {
            if (!mountedRef.current) return ShopUpload.LIST_IGNORE;
            announceAccessibleMessage(getApiErrorMessage(error, t('pages.review.imageUploadFailed'), language), 'error');
        } finally {
            if (mountedRef.current) setEditUploadingImage(false);
        }
        return ShopUpload.LIST_IGNORE;
    };

    const handleSaveEditReview = async () => {
        if (!editingReview || editSubmitting || editUploadingImage) return;
        const trimmedComment = editComment.trim();
        if (!trimmedComment) {
            announceAccessibleMessage(t('pages.review.emptyComment'), 'warning');
            return;
        }
        if (trimmedComment.length > MAX_REVIEW_COMMENT_LENGTH) {
            announceAccessibleMessage(t('pages.review.commentTooLong', { count: MAX_REVIEW_COMMENT_LENGTH }), 'warning');
            return;
        }
        if (!Number.isInteger(editRating) || editRating < 1 || editRating > 5) {
            announceAccessibleMessage(t('pages.review.invalidRating'), 'warning');
            return;
        }
        setEditSubmitting(true);
        try {
            const res = await reviewApi.updateReview(editingReview.id, {
                rating: editRating,
                comment: trimmedComment,
                imageUrls: editImageUrls,
            });
            if (!mountedRef.current) return;
            const responseData = res?.data as (PublicReview & { status?: string }) | undefined;
            const updatedReview: PublicReview = {
                ...editingReview,
                ...(responseData || {}),
                rating: responseData?.rating ?? editRating,
                comment: responseData?.comment ?? trimmedComment,
                imageUrls: responseData?.imageUrls ?? editImageUrls,
                editableByCurrentUser: responseData?.editableByCurrentUser ?? editingReview.editableByCurrentUser,
            };
            setEditedReviews((prev) => ({ ...prev, [editingReview.id]: updatedReview }));
            setEditingReview(null);
            onReviewUpdated?.(updatedReview);
            const isPendingModeration = String(responseData?.status || '').toUpperCase() === 'PENDING';
            announceAccessibleMessage(
                isPendingModeration ? t('pages.review.reviewUpdatedPending') : t('pages.review.reviewUpdated'),
                'success',
            );
        } catch (error: unknown) {
            if (!mountedRef.current) return;
            announceAccessibleMessage(getApiErrorMessage(error, t('pages.review.failed'), language), 'error');
        } finally {
            if (mountedRef.current) setEditSubmitting(false);
        }
    };

    const handleDeleteReview = async (reviewId: number) => {
        if (deletingReviewId !== null) return;
        setDeletingReviewId(reviewId);
        try {
            await reviewApi.deleteReview(reviewId);
            if (!mountedRef.current) return;
            setDeletedReviewIds((prev) => (prev.includes(reviewId) ? prev : [...prev, reviewId]));
            onReviewDeleted?.(reviewId);
            announceAccessibleMessage(t('pages.review.reviewDeleted'), 'success');
        } catch (error: unknown) {
            if (!mountedRef.current) return;
            announceAccessibleMessage(getApiErrorMessage(error, t('pages.review.failed'), language), 'error');
        } finally {
            if (mountedRef.current) setDeletingReviewId(null);
        }
    };

    const normalizedReviewQuery = reviewSearchQuery.trim().toLowerCase();

    const filteredAndSortedReviews = useMemo(() => {
        let next = effectiveReviews.slice();
        if (!isServerFiltered) {
            if (currentFilters.rating !== null) {
                next = next.filter((item) => Math.round(Number(item.rating || 0)) === currentFilters.rating);
            }
            if (currentFilters.withPhotos) {
                next = next.filter((item) => Array.isArray(item.imageUrls) && item.imageUrls.length > 0);
            }
            if (currentFilters.sort === 'highest') {
                next.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
            } else if (currentFilters.sort === 'lowest') {
                next.sort((a, b) => Number(a.rating || 0) - Number(b.rating || 0));
            } else if (currentFilters.sort === 'helpful') {
                next.sort((a, b) => {
                    const countA = helpfulOverrides[a.id]?.count ?? Number(a.helpfulCount || 0);
                    const countB = helpfulOverrides[b.id]?.count ?? Number(b.helpfulCount || 0);
                    return countB - countA;
                });
            }
        }
        if (normalizedReviewQuery) {
            next = next.filter((item) => {
                const ext = item as ExtendedPublicReview;
                const haystack = [
                    item.comment,
                    item.reply,
                    item.username,
                    ext.selectedSpecs,
                ].filter(Boolean).join(' ').toLowerCase();
                return haystack.includes(normalizedReviewQuery);
            });
        }
        return next;
    }, [currentFilters.rating, currentFilters.sort, currentFilters.withPhotos, effectiveReviews, helpfulOverrides, isServerFiltered, normalizedReviewQuery]);

    const safePageSize = Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : 8;
    const isServerPaginated = typeof onPageChange === 'function';
    const effectiveTotalReviews = isServerPaginated && typeof totalReviews === 'number' && totalReviews >= 0
        ? Math.max(totalReviews, filteredAndSortedReviews.length)
        : filteredAndSortedReviews.length;
    const totalReviewPages = Math.max(1, Math.ceil(effectiveTotalReviews / safePageSize));
    const activeReviewPage = Math.min(totalReviewPages, Math.max(1, isServerPaginated && currentPage ? currentPage : reviewPage));
    const displayedReviews = isServerPaginated
        ? (filteredAndSortedReviews.length > safePageSize
            ? filteredAndSortedReviews.slice((activeReviewPage - 1) * safePageSize, activeReviewPage * safePageSize)
            : filteredAndSortedReviews)
        : filteredAndSortedReviews.slice((activeReviewPage - 1) * safePageSize, activeReviewPage * safePageSize);
    const goToReviewPage = (nextPage: number) => {
        const clampedPage = Math.min(totalReviewPages, Math.max(1, nextPage));
        if (clampedPage === activeReviewPage || loadingReviews) return;
        setReviewPage(clampedPage);
        if (onPageChange) {
            void onPageChange(clampedPage);
        }
    };

    const hasActiveFilter = currentFilters.rating !== null || currentFilters.withPhotos || Boolean(normalizedReviewQuery);
    const hasAnyReviews = effectiveReviews.length > 0 || Number(effectiveSummary.totalCount || 0) > 0;
    const isComposerOpen = composerUserToggled ? composerManualOpen : !hasAnyReviews;
    const handleToggleComposer = () => {
        setComposerUserToggled(true);
        setComposerManualOpen(!isComposerOpen);
    };
    const showSocialProofHeader = effectiveSummary.totalCount > 0 || hasActiveFilter || currentFilters.sort !== 'newest';

    return (
        <div className="product-review">
            <div className="product-review__headerRow">
                <h3 className="product-review__title">{t('pages.review.title')}</h3>
                <ShopButton
                    type={isComposerOpen ? 'default' : 'primary'}
                    className="product-review__writeToggle"
                    aria-expanded={isComposerOpen}
                    aria-controls="product-review-composer-panel"
                    onClick={handleToggleComposer}
                >
                    {isComposerOpen
                        ? t('pages.review.hideComposer', { defaultValue: 'Close review form' })
                        : t('pages.review.writeReview', { defaultValue: 'Write a review' })}
                </ShopButton>
            </div>
            {showSocialProofHeader ? (
                <>
                    <div className="product-review__socialProof" aria-label={t('pages.review.summaryTitle')}>
                        <div className="product-review__scoreBox">
                            <span className="product-review__scoreValue">{Number(effectiveSummary.averageRating || 0).toFixed(1)}</span>
                            <ShopRate
                                disabled
                                allowHalf
                                value={Number(effectiveSummary.averageRating || 0)}
                                ariaLabel={`${Number(effectiveSummary.averageRating || 0).toFixed(1)} ${t('pages.review.outOfFive')}`}
                            />
                            <span className="product-review__scoreMeta">
                                {t('pages.review.totalReviewsCount', { count: effectiveSummary.totalCount })}
                            </span>
                        </div>
                        <div className="product-review__histogram" role="group" aria-label={t('pages.review.summaryTitle')}>
                            {STAR_LEVELS.map((star) => {
                                const starKey = String(star) as '5' | '4' | '3' | '2' | '1';
                                const count = Number(effectiveSummary.distribution?.[starKey] || 0);
                                const pct = effectiveSummary.totalCount > 0
                                    ? Math.round((count / effectiveSummary.totalCount) * 100)
                                    : 0;
                                const isActive = currentFilters.rating === star;
                                const rowLabel = t('pages.review.filterStarRowLabel', { star, count });
                                return (
                                    <button
                                        key={star}
                                        type="button"
                                        className={`product-review__histRow${isActive ? ' product-review__histRow--active' : ''}`}
                                        aria-pressed={isActive}
                                        aria-label={rowLabel}
                                        title={rowLabel}
                                        onClick={() => handleToggleStarFilter(star)}
                                    >
                                        <span className="product-review__histStar">{t('pages.review.filterStar', { star })}</span>
                                        <span className="product-review__histTrack" aria-hidden="true">
                                            <span className="product-review__histFill" style={{ width: `${pct}%` }} />
                                        </span>
                                        <span className="product-review__histCount">{count}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {aggregatedReviewPhotos.length > 0 ? (
                        <section
                            className="product-review__photoStrip"
                            data-review-photo-strip="true"
                            aria-label={t('components.productReview.customerPhotosTitle', { count: aggregatedReviewPhotos.length })}
                        >
                            <div className="product-review__photoStripHeader">
                                <span className="product-review__photoStripTitle">
                                    {t('components.productReview.customerPhotosTitle', { count: aggregatedReviewPhotos.length })}
                                </span>
                            </div>
                            <ul className="product-review__photoStripTrack" role="list">
                                {aggregatedReviewPhotos.map((photo, index) => (
                                    <li key={photo.key} className="product-review__photoStripCell">
                                        <button
                                            type="button"
                                            className="product-review__photoStripItem"
                                            aria-label={`${t('components.productReview.customerPhotosTitle', { count: aggregatedReviewPhotos.length })} - ${t('pages.review.imageAlt', { index: index + 1 })}`}
                                            title={`${t('components.productReview.customerPhotosTitle', { count: aggregatedReviewPhotos.length })} - ${t('pages.review.imageAlt', { index: index + 1 })}`}
                                            onClick={() => setLightboxState({ items: aggregatedReviewPhotos, index })}
                                        >
                                            <img
                                                src={resolveProductImage(photo.url)}
                                                alt={t('pages.review.imageAlt', { index: index + 1 })}
                                                width={76}
                                                height={76}
                                                loading="lazy"
                                                decoding="async"
                                                onError={(event) => {
                                                    if (event.currentTarget.src !== productImageFallback) {
                                                        event.currentTarget.src = productImageFallback;
                                                    }
                                                }}
                                            />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ) : null}

                    <div className="product-review__controls">
                        <div className="product-review__filterPills" role="group" aria-label={t('pages.review.summaryTitle')}>
                            <button
                                type="button"
                                className={`product-review__filterPill${!hasActiveFilter ? ' product-review__filterPill--active' : ''}`}
                                aria-pressed={!hasActiveFilter}
                                onClick={handleClearFilters}
                            >
                                {t('pages.review.filterAll')}
                            </button>
                            <button
                                type="button"
                                className={`product-review__filterPill${currentFilters.withPhotos ? ' product-review__filterPill--active' : ''}`}
                                aria-pressed={currentFilters.withPhotos}
                                onClick={handleToggleWithPhotos}
                            >
                                {t('pages.review.filterWithPhotos', { count: effectiveSummary.withPhotosCount })}
                            </button>
                            {STAR_LEVELS.map((star) => {
                                const isActive = currentFilters.rating === star;
                                return (
                                    <button
                                        key={`pill-${star}`}
                                        type="button"
                                        className={`product-review__filterPill${isActive ? ' product-review__filterPill--active' : ''}`}
                                        aria-pressed={isActive}
                                        onClick={() => handleToggleStarFilter(star)}
                                    >
                                        {t('pages.review.filterStar', { star })}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="product-review__searchAndSort">
                            <ShopSearchField
                                className="product-review__searchField"
                                allowClear
                                showSubmit={false}
                                value={reviewSearchQuery}
                                onChange={(value) => {
                                    setReviewPage(1);
                                    setReviewSearchQuery(value);
                                }}
                                placeholder={t('pages.review.searchPlaceholder')}
                                ariaLabel={t('pages.review.searchAriaLabel')}
                                title={t('pages.review.searchAriaLabel')}
                            />
                            <div className="product-review__sortWrap">
                                <ShopSelect
                                    className="product-review__sortSelect"
                                    value={currentFilters.sort}
                                    onChange={handleSortChange}
                                    popupClassName="shop-mobile-popup-layer"
                                    popupZIndex={2700}
                                    ariaLabel={t('pages.review.sortLabel')}
                                    title={t('pages.review.sortLabel')}
                                    options={[
                                        { value: 'newest', label: t('pages.review.sortNewest') },
                                        { value: 'highest', label: t('pages.review.sortHighest') },
                                        { value: 'lowest', label: t('pages.review.sortLowest') },
                                        { value: 'helpful', label: t('pages.review.sortHelpful') },
                                    ]}
                                />
                            </div>
                        </div>
                    </div>
                </>
            ) : null}

            {isComposerOpen ? (
            <div id="product-review-composer-panel" data-review-composer-panel="true">
            {isLoggedIn ? (
                <div className="product-review__composer">
                    {reviewableOrders.length > 0 ? (
                        <div className="product-review__form product-review__stack">
                            <ShopSelect
                                value={orderId != null ? String(orderId) : undefined}
                                onChange={(value) => setOrderId(value ? Number(value) : undefined)}
                                placeholder={t('pages.review.selectOrder')}
                                className="product-review__orderSelect"
                                popupClassName="shop-mobile-popup-layer"
                                popupZIndex={2700}
                                ariaLabel={reviewOrderSelectLabel}
                                title={reviewOrderSelectLabel}
                                options={reviewableOrders.map((order) => ({
                                    value: String(order.id),
                                    label: `${order.orderNo || `#${order.id}`}${formatSafeDate(order.createdAt, dateLocale, '') ? ` - ${formatSafeDate(order.createdAt, dateLocale)}` : ''}`,
                                }))}
                            />
                            <div role="group" aria-label={reviewRatingLabel} title={reviewRatingLabel}>
                                <ShopRate className="product-review__rate" value={rating} onChange={setRating} ariaLabel={reviewRatingLabel} />
                            </div>
                            <ShopTextArea
                                className="product-review__textarea"
                                rows={4}
                                value={comment}
                                onChange={(e) => setComment(e.target.value)}
                                placeholder={t('pages.review.placeholder')}
                                maxLength={MAX_REVIEW_COMMENT_LENGTH}
                                showCount
                                aria-label={reviewCommentLabel}
                                title={reviewCommentLabel}
                            />
                            <div className="product-review__imageComposer">
                                <div className="product-review__imageHeader">
                                    <span className="product-review__text product-review__text--strong">{t('pages.review.imageUpload')}</span>
                                    <span className="product-review__text product-review__text--secondary">{t('pages.review.imageHint', { count: MAX_REVIEW_IMAGES })}</span>
                                </div>
                                {imageUrls.length > 0 ? (
                                    <div className="product-review__imagePreviewList">
                                        {imageUrls.map((imageUrl, index) => (
                                            <div className="product-review__imagePreview" key={imageUrl}>
                                                <img
                                                    src={resolveProductImage(imageUrl)}
                                                    alt={t('pages.review.imageAlt', { index: index + 1 })}
                                                    width={82}
                                                    height={82}
                                                    loading="lazy"
                                                    decoding="async"
                                                    onError={(event) => {
                                                        if (event.currentTarget.src !== productImageFallback) {
                                                            event.currentTarget.src = productImageFallback;
                                                        }
                                                    }}
                                                />
                                                <ShopButton
                                                    type="text"
                                                    danger
                                                    icon={<ShopIcon path={SI.delete} />}
                                                    aria-label={t('pages.review.imageRemove', { index: index + 1 })}
                                                    title={t('pages.review.imageRemove', { index: index + 1 })}
                                                    onClick={() => removeImage(imageUrl)}
                                                />
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                                {imageUrls.length < MAX_REVIEW_IMAGES ? (
                                    <ShopUpload
                                        accept="image/jpeg,image/png,image/gif,image/webp"
                                        showUploadList={false}
                                        beforeUpload={handleImageUpload}
                                        disabled={uploadingImage || submitting}
                                    >
                                        <ShopButton
                                            icon={<ShopIcon path={SI.plus} />}
                                            loading={uploadingImage}
                                            aria-label={reviewImageUploadLabel}
                                            title={reviewImageUploadLabel}
                                        >
                                            {t('pages.review.imageAdd')}
                                        </ShopButton>
                                    </ShopUpload>
                                ) : null}
                            </div>
                            <ShopButton
                                type="primary"
                                className="product-review__submit"
                                onClick={handleSubmit}
                                loading={submitting}
                                disabled={uploadingImage || submitting}
                                aria-label={reviewSubmitLabel}
                                title={reviewSubmitLabel}
                            >
                                {t('pages.review.submit')}
                            </ShopButton>
                        </div>
                    ) : (
                        <div className="product-review__composerEmpty" data-review-no-order-recovery="true">
                            <div className="product-review__emptyPanel">
                                <div className="product-review__emptyCopy">
                                    <div>{t('pages.review.noReviewableOrder')}</div>
                                    <div className="product-review__emptyHint">{t('pages.review.noReviewableOrderHint')}</div>
                                </div>
                                <div className="product-review__emptyActions">
                                    <ShopButton
                                        type="primary"
                                        aria-label={t('pages.orderTracking.emptyProfileOrders')}
                                        title={t('pages.orderTracking.emptyProfileOrders')}
                                        onClick={() => navigate('/profile?tab=orders')}
                                    >
                                        {t('pages.orderTracking.emptyProfileOrders')}
                                    </ShopButton>
                                    <ShopButton
                                        aria-label={t('pages.cart.browse')}
                                        title={t('pages.cart.browse')}
                                        onClick={() => navigate('/products')}
                                    >
                                        {t('pages.cart.browse')}
                                    </ShopButton>
                                    <ShopButton
                                        aria-label={t('pages.review.emptyCoupons')}
                                        title={t('pages.review.emptyCoupons')}
                                        onClick={() => navigate('/coupons')}
                                    >
                                        {t('pages.review.emptyCoupons')}
                                    </ShopButton>
                                    <ShopButton
                                        aria-label={t('nav.trackOrder')}
                                        title={t('nav.trackOrder')}
                                        onClick={() => navigate('/track-order')}
                                    >
                                        {t('nav.trackOrder')}
                                    </ShopButton>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                <div
                    className="product-review__composer product-review__composer--login"
                    data-review-auth-gate="true"
                >
                    <span className="product-review__text product-review__text--secondary">{t('messages.loginRequired')}</span>
                    <div className="product-review__emptyActions">
                        <ShopButton
                            type="primary"
                            aria-label={t('nav.login')}
                            title={t('nav.login')}
                            onClick={() => navigate(buildLoginUrlFromWindow())}
                        >
                            {t('nav.login')}
                        </ShopButton>
                        <ShopButton
                            aria-label={t('nav.register')}
                            title={t('nav.register')}
                            onClick={() => navigate(`/register?redirect=${encodeURIComponent(getCurrentRelativeUrl())}`)}
                        >
                            {t('nav.register')}
                        </ShopButton>
                        <ShopButton
                            aria-label={t('pages.cart.browse')}
                            title={t('pages.cart.browse')}
                            onClick={() => navigate('/products')}
                        >
                            {t('pages.cart.browse')}
                        </ShopButton>
                        <ShopButton
                            aria-label={t('pages.review.emptyCoupons')}
                            title={t('pages.review.emptyCoupons')}
                            onClick={() => navigate('/coupons')}
                        >
                            {t('pages.review.emptyCoupons')}
                        </ShopButton>
                    </div>
                </div>
            )}
            </div>
            ) : null}
            {filteredAndSortedReviews.length === 0 ? (
                hasActiveFilter ? (
                    <div className="product-review__emptyPrompt">
                        <strong>{t('pages.review.emptyFiltered')}</strong>
                        <div>
                            <ShopButton size="small" onClick={handleClearFilters}>
                                {t('pages.review.clearFilter')}
                            </ShopButton>
                        </div>
                    </div>
                ) : (
                    <div className="product-review__emptyPrompt">
                        <strong>{t('pages.review.firstReviewTitle', { defaultValue: 'Be the first reviewer' })}</strong>
                        <span>{t('pages.review.firstReviewText', { defaultValue: 'Share a purchase photo after ordering and earn reward points.' })}</span>
                    </div>
                )
            ) : (
                <>
                <ul className="product-review__list product-review__itemList" role="list">
                  {displayedReviews.map((review) => {
                        const extendedReview = review as ExtendedPublicReview;
                        const isVerified = isVerifiedPurchaseReview(extendedReview);
                        const reviewedVariant = resolveReviewedVariantLabel(extendedReview);
                        const reviewPhotos = Array.isArray(review.imageUrls)
                            ? review.imageUrls.slice(0, MAX_REVIEW_IMAGES)
                            : [];
                        const override = helpfulOverrides[review.id];
                        const helpfulCount = override ? override.count : Math.max(0, Number(review.helpfulCount || 0));
                        const userHasVoted = override ? override.voted : Boolean(review.userHasVoted);
                        const helpfulPending = helpfulPendingIds.includes(review.id);
                        const hasReported = reportedOverrides[review.id] ?? Boolean(review.userHasReported);
                        const helpfulLabel = helpfulCount > 0
                            ? t('pages.review.helpfulCount', { count: helpfulCount })
                            : t('pages.review.helpful');
                        return (
                        <li key={review.id} className="product-review__item">
                            <div className="product-review__itemMeta">
                                <ShopAvatar icon={<ShopIcon path={SI.user} />} />
                                <div className="product-review__itemBody">
                                    <div className="product-review__meta">
                                        <span>{review.username}</span>
                                        {isVerified ? (
                                            <span className="product-review__verifiedBadge" data-review-verified="true">
                                                <ShopIcon path={SI.checkCircle} />
                                                <span>{t('components.productReview.verifiedPurchaseBadge')}</span>
                                            </span>
                                        ) : null}
                                        {reviewedVariant ? (
                                            <span className="product-review__variantChip" data-review-variant="true">
                                                {t('components.productReview.reviewedVariantLabel', { variant: reviewedVariant })}
                                            </span>
                                        ) : null}
                                        <span role="group" aria-label={`${t('pages.productDetail.rating')}: ${review.rating}, ${review.username}`} title={`${t('pages.productDetail.rating')}: ${review.rating}, ${review.username}`}>
                                            <ShopRate disabled value={review.rating} ariaLabel={`${t('pages.productDetail.rating')}: ${review.rating}`} />
                                        </span>
                                    </div>
                                        <p>{review.comment}</p>
                                        {reviewPhotos.length > 0 ? (
                                            <div className="product-review__gallery">
                                                {reviewPhotos.map((imageUrl, index) => (
                                                    <button
                                                        key={`${review.id}-${imageUrl}`}
                                                        type="button"
                                                        className="product-review__galleryBtn"
                                                        aria-label={t('pages.review.lightboxTitle', { current: index + 1, total: reviewPhotos.length })}
                                                        title={t('pages.review.lightboxTitle', { current: index + 1, total: reviewPhotos.length })}
                                                        onClick={() => setLightboxState({
                                                            items: reviewPhotos.map((photoUrl, photoIndex) => ({
                                                                key: `${review.id}-${photoIndex}-${photoUrl}`,
                                                                url: photoUrl,
                                                                reviewId: review.id,
                                                                username: String(review.username || '').trim() || undefined,
                                                                rating: Number.isFinite(Number(review.rating)) && Number(review.rating) > 0
                                                                    ? Number(review.rating)
                                                                    : undefined,
                                                                commentSnippet: String(review.comment || '').trim().slice(0, 140) || undefined,
                                                            })),
                                                            index,
                                                        })}
                                                    >
                                                        <img
                                                            src={resolveProductImage(imageUrl)}
                                                            alt={t('pages.review.imageAlt', { index: index + 1 })}
                                                            width={82}
                                                            height={82}
                                                            loading="lazy"
                                                            decoding="async"
                                                            onError={(event) => {
                                                                if (event.currentTarget.src !== productImageFallback) {
                                                                    event.currentTarget.src = productImageFallback;
                                                                }
                                                            }}
                                                        />
                                                    </button>
                                                ))}
                                            </div>
                                        ) : null}
                                        {review.adminReply ? (
                                            <div className="product-review__adminReply">
                                                <span className="product-review__text product-review__text--strong">{t('pages.adminReviews.reply')}: </span>
                                                <span className="product-review__text">{review.adminReply}</span>
                                            </div>
                                        ) : null}
                                        <div className="product-review__footerRow">
                                            <small>{formatSafeDateTime(review.createdAt, dateLocale, '-')}</small>
                                            <div className="product-review__footerActions">
                                                {review.editableByCurrentUser ? (
                                                    <>
                                                        <ShopButton
                                                            type="text"
                                                            size="small"
                                                            className="product-review__ownerBtn"
                                                            icon={<ShopIcon path={SI.edit} />}
                                                            onClick={() => openEditReviewModal(review)}
                                                            aria-label={t('pages.review.editReview')}
                                                            title={t('pages.review.editReview')}
                                                        >
                                                            {t('pages.review.editReview')}
                                                        </ShopButton>
                                                        <ShopPopconfirm
                                                            title={t('pages.review.deleteReviewConfirmTitle')}
                                                            description={t('pages.review.deleteReviewConfirmDesc')}
                                                            okText={t('pages.review.deleteReview')}
                                                            okDanger
                                                            onConfirm={() => handleDeleteReview(review.id)}
                                                        >
                                                            <ShopButton
                                                                type="text"
                                                                size="small"
                                                                danger
                                                                className="product-review__ownerBtn"
                                                                icon={<ShopIcon path={SI.delete} />}
                                                                loading={deletingReviewId === review.id}
                                                                disabled={deletingReviewId !== null}
                                                                aria-label={t('pages.review.deleteReview')}
                                                                title={t('pages.review.deleteReview')}
                                                            >
                                                                {t('pages.review.deleteReview')}
                                                            </ShopButton>
                                                        </ShopPopconfirm>
                                                    </>
                                                ) : null}
                                                <button
                                                    type="button"
                                                    className={`product-review__helpfulBtn${userHasVoted ? ' product-review__helpfulBtn--voted' : ''}`}
                                                    aria-pressed={userHasVoted}
                                                    disabled={helpfulPending}
                                                    onClick={() => void handleHelpfulToggle(review)}
                                                >
                                                    <ShopIcon path={userHasVoted ? SI.checkCircle : SI.arrowUp} />
                                                    <span>{helpfulLabel}</span>
                                                </button>
                                                {!review.editableByCurrentUser ? (
                                                    <button
                                                        type="button"
                                                        className={`product-review__reportBtn${hasReported ? ' product-review__reportBtn--reported' : ''}`}
                                                        disabled={hasReported}
                                                        aria-label={hasReported ? t('pages.review.reportedBadge') : t('pages.review.reportAction')}
                                                        title={hasReported ? t('pages.review.reportedBadge') : t('pages.review.reportAction')}
                                                        onClick={() => openReportModal(review)}
                                                    >
                                                        <ShopIcon path={SI.alert} />
                                                        <span>{hasReported ? t('pages.review.reportedBadge') : t('pages.review.reportAction')}</span>
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                </div>
                            </div>
                        </li>
                        );
                  })}
                </ul>
                {effectiveTotalReviews > safePageSize ? (
                  <div className="product-review__pagination">
                    <ShopButton
                      size="small"
                      disabled={loadingReviews || activeReviewPage <= 1}
                      aria-label={t('common.prev', { defaultValue: 'Previous' })}
                      onClick={() => goToReviewPage(activeReviewPage - 1)}
                    >
                      {t('common.prev', { defaultValue: 'Previous' })}
                    </ShopButton>
                    <span className="product-review__text product-review__text--secondary">
                      {activeReviewPage} / {totalReviewPages}
                    </span>
                    <ShopButton
                      size="small"
                      disabled={loadingReviews || activeReviewPage >= totalReviewPages}
                      aria-label={t('common.next', { defaultValue: 'Next' })}
                      onClick={() => goToReviewPage(activeReviewPage + 1)}
                    >
                      {t('common.next', { defaultValue: 'Next' })}
                    </ShopButton>
                  </div>
                ) : null}
                </>
            )}

            <ShopModal
                open={Boolean(reportingReview)}
                title={t('pages.review.reportModalTitle')}
                onClose={() => {
                    if (reportSubmitting) return;
                    setReportingReview(null);
                    setReportReason('');
                }}
                onOk={handleSubmitReport}
                okText={t('pages.review.reportSubmit')}
                cancelText={t('common.cancel')}
                okButtonProps={{
                    loading: reportSubmitting,
                    disabled: reportSubmitting,
                }}
                cancelButtonProps={{ disabled: reportSubmitting }}
                className="profile-mobile-safe-modal"
            >
                <div className="product-review__reportModalBody">
                    <p className="product-review__text product-review__text--secondary">
                        {t('pages.review.reportModalHint')}
                    </p>
                    <ShopTextArea
                        rows={3}
                        maxLength={300}
                        showCount
                        value={reportReason}
                        onChange={(event) => setReportReason(event.target.value)}
                        placeholder={t('pages.review.reportReasonPlaceholder')}
                        aria-label={t('pages.review.reportReasonLabel')}
                    />
                </div>
            </ShopModal>

            <ShopModal
                open={Boolean(editingReview)}
                title={t('pages.review.editReview')}
                onClose={closeEditReviewModal}
                className="profile-mobile-safe-modal product-review__editModal"
                footer={(
                    <div className="product-review__editModalFooter">
                        <ShopButton onClick={closeEditReviewModal} disabled={editSubmitting || editUploadingImage}>
                            {t('common.cancel')}
                        </ShopButton>
                        <ShopButton
                            type="primary"
                            loading={editSubmitting}
                            disabled={editSubmitting || editUploadingImage}
                            onClick={() => { void handleSaveEditReview(); }}
                        >
                            {t('pages.review.saveReviewChanges')}
                        </ShopButton>
                    </div>
                )}
            >
                <div className="product-review__stack">
                    <div role="group" aria-label={t('pages.productDetail.rating')}>
                        <ShopRate
                            className="product-review__rate"
                            value={editRating}
                            onChange={setEditRating}
                            ariaLabel={`${t('pages.productDetail.rating')}: ${editRating}`}
                        />
                    </div>
                    <ShopTextArea
                        rows={4}
                        value={editComment}
                        onChange={(event) => setEditComment(event.target.value)}
                        placeholder={t('pages.review.placeholder')}
                        maxLength={MAX_REVIEW_COMMENT_LENGTH}
                        showCount
                        aria-label={t('pages.review.editReview')}
                        title={t('pages.review.editReview')}
                    />
                    <div className="product-review__imageComposer">
                        <div className="product-review__imageHeader">
                            <span className="product-review__text product-review__text--strong">{t('pages.review.imageUpload')}</span>
                            <span className="product-review__text product-review__text--secondary">{t('pages.review.imageHint', { count: MAX_REVIEW_IMAGES })}</span>
                        </div>
                        {editImageUrls.length > 0 ? (
                            <div className="product-review__imagePreviewList">
                                {editImageUrls.map((imageUrl, index) => (
                                    <div className="product-review__imagePreview" key={`edit-${imageUrl}`}>
                                        <img
                                            src={resolveProductImage(imageUrl)}
                                            alt={t('pages.review.imageAlt', { index: index + 1 })}
                                            width={72}
                                            height={72}
                                            loading="lazy"
                                            decoding="async"
                                            onError={(event) => {
                                                if (event.currentTarget.src !== productImageFallback) {
                                                    event.currentTarget.src = productImageFallback;
                                                }
                                            }}
                                        />
                                        <ShopButton
                                            type="text"
                                            danger
                                            icon={<ShopIcon path={SI.delete} />}
                                            aria-label={t('pages.review.imageRemove', { index: index + 1 })}
                                            title={t('pages.review.imageRemove', { index: index + 1 })}
                                            onClick={() => setEditImageUrls((prev) => prev.filter((item) => item !== imageUrl))}
                                        />
                                    </div>
                                ))}
                            </div>
                        ) : null}
                        {editImageUrls.length < MAX_REVIEW_IMAGES ? (
                            <ShopUpload
                                accept="image/jpeg,image/png,image/gif,image/webp"
                                showUploadList={false}
                                beforeUpload={handleEditImageUpload}
                                disabled={editUploadingImage || editSubmitting}
                            >
                                <ShopButton icon={<ShopIcon path={SI.plus} />} loading={editUploadingImage}>
                                    {t('pages.review.imageAdd')}
                                </ShopButton>
                            </ShopUpload>
                        ) : null}
                    </div>
                </div>
            </ShopModal>

            <ShopModal
                open={Boolean(lightboxState)}
                footer={null}
                onClose={() => setLightboxState(null)}
                width="min(760px, calc(100vw - 24px))"
                className="profile-mobile-safe-modal product-review__lightboxModal"
                rootClassName="product-review__lightboxModalRoot"
                closeLabel={t('pages.review.lightboxClose')}
                ariaLabel={lightboxState
                    ? t('pages.review.lightboxTitle', { current: lightboxState.index + 1, total: lightboxState.items.length })
                    : t('pages.review.lightboxClose')}
            >
                {lightboxState && lightboxState.items[lightboxState.index] ? (() => {
                    const activePhoto = lightboxState.items[lightboxState.index];
                    const hasPhotoMeta = Boolean(activePhoto.username || activePhoto.rating || activePhoto.commentSnippet);
                    return (
                        <>
                            <div className="product-review__lightboxStage">
                                {lightboxState.items.length > 1 ? (
                                    <button
                                        type="button"
                                        className="product-review__lightboxNav product-review__lightboxNav--prev"
                                        aria-label={t('pages.review.lightboxPrev')}
                                        title={t('pages.review.lightboxPrev')}
                                        onClick={() => setLightboxState((prev) => (
                                            prev
                                                ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length }
                                                : null
                                        ))}
                                    >
                                        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                                            <path fill="currentColor" d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
                                        </svg>
                                    </button>
                                ) : null}
                                <img
                                    className="product-review__lightboxImg"
                                    src={resolveProductImage(activePhoto.url)}
                                    alt={t('pages.review.lightboxTitle', {
                                        current: lightboxState.index + 1,
                                        total: lightboxState.items.length,
                                    })}
                                    decoding="async"
                                    onError={(event) => {
                                        if (event.currentTarget.src !== productImageFallback) {
                                            event.currentTarget.src = productImageFallback;
                                        }
                                    }}
                                />
                                {lightboxState.items.length > 1 ? (
                                    <button
                                        type="button"
                                        className="product-review__lightboxNav product-review__lightboxNav--next"
                                        aria-label={t('pages.review.lightboxNext')}
                                        title={t('pages.review.lightboxNext')}
                                        onClick={() => setLightboxState((prev) => (
                                            prev
                                                ? { ...prev, index: (prev.index + 1) % prev.items.length }
                                                : null
                                        ))}
                                    >
                                        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                                            <path fill="currentColor" d="M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z" />
                                        </svg>
                                    </button>
                                ) : null}
                            </div>
                            <div className="product-review__lightboxCounter" aria-live="polite">
                                {t('pages.review.lightboxTitle', {
                                    current: lightboxState.index + 1,
                                    total: lightboxState.items.length,
                                })}
                            </div>
                            {hasPhotoMeta ? (
                                <div className="product-review__lightboxMeta" data-review-lightbox-meta="true">
                                    <div className="product-review__lightboxMetaRow">
                                        {activePhoto.username ? (
                                            <span className="product-review__lightboxAuthor">
                                                {t('components.productReview.photoLightboxBy', { user: activePhoto.username })}
                                            </span>
                                        ) : null}
                                        {typeof activePhoto.rating === 'number' && activePhoto.rating > 0 ? (
                                            <span className="product-review__lightboxRating">
                                                <ShopRate
                                                    disabled
                                                    value={activePhoto.rating}
                                                    ariaLabel={t('components.productReview.photoLightboxRating', { rating: activePhoto.rating })}
                                                />
                                                <span>{t('components.productReview.photoLightboxRating', { rating: activePhoto.rating })}</span>
                                            </span>
                                        ) : null}
                                    </div>
                                    {activePhoto.commentSnippet ? (
                                        <p className="product-review__lightboxSnippet">{activePhoto.commentSnippet}</p>
                                    ) : null}
                                </div>
                            ) : null}
                        </>
                    );
                })() : null}
            </ShopModal>
        </div>
    );
};
