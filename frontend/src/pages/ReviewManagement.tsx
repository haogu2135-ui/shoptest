import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopModal from '../components/ShopModal';
import { DeleteOutlined, DownloadOutlined, MessageOutlined, SearchOutlined, StarOutlined, WarningOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { adminApi } from '../api/admin';
import { createApiAbortController } from '../api';
import type { Review } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { useDebounce } from '../hooks/useDebounce';
import PageError from '../components/PageError';
import { downloadBlob } from '../utils/adminDownload';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import {
  REVIEWS_DELETE_PERMISSION,
  REVIEWS_MODERATE_PERMISSION,
  REVIEWS_REPLY_PERMISSION,
} from '../utils/roles';
import ShopButton from '../components/ShopButton';
import ShopRate from '../components/ShopRate';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopDivider from '../components/ShopDivider';
import './ReviewManagement.css';

const Title = ShopTypography.Title;
const Paragraph = ShopTypography.Paragraph;
const DEFAULT_PAGE_SIZE = 20;
const REVIEW_REPLY_MAX_LENGTH = 1000;
const REVIEW_STATUS_KEYS = new Set(['PENDING', 'APPROVED', 'HIDDEN']);
type ReviewQuickFilter = 'LOW_RATING' | 'NEEDS_REPLY';
type ReviewQuickFilterState = ReviewQuickFilter | 'REPORTED';

const ReviewManagement: React.FC = () => {
  const navigate = useNavigate();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reviewSnapshotLoaded, setReviewSnapshotLoaded] = useState(false);
  const [replyTarget, setReplyTarget] = useState<Review | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<{ src: string; alt: string } | null>(null);
  const [selectedReviewIds, setSelectedReviewIds] = useState<React.Key[]>([]);
  const [batchModerating, setBatchModerating] = useState<'APPROVED' | 'HIDDEN' | null>(null);
  const [exportingReviews, setExportingReviews] = useState(false);
  const exportingReviewsRef = useRef(false);
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [quickFilter, setQuickFilter] = useState<ReviewQuickFilterState | undefined>();
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebounce(keyword.trim(), 300);
  const [pageState, setPageState] = useState({ page: 1, size: DEFAULT_PAGE_SIZE, total: 0, totalPages: 0 });
  const [reviewSummary, setReviewSummary] = useState<Record<string, number>>({});
  const {
    error: permissionsError,
    reloadPermissions,
    hasPermission,
  } = useAdminPermissions();
  const pageSizeRef = useRef(DEFAULT_PAGE_SIZE);
  const reviewFetchSeqRef = useRef(0);
  const reviewAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const mutationRef = useRef(false);
  const [mutationPending, setMutationPending] = useState(false);
  const { t, language } = useLanguage();
  const canModerateReviews = hasPermission(REVIEWS_MODERATE_PERMISSION);
  const canReplyReviews = hasPermission(REVIEWS_REPLY_PERMISSION);
  const canDeleteReviews = hasPermission(REVIEWS_DELETE_PERMISSION);
  const actionsDisabledByStaleData = Boolean(loadError) || mutationPending;
  const adminReviewProductName = (record: Review) => (
    (record.productName || record.product?.name || '').trim()
      || t('pages.profile.productFallback', { id: record.productId || record.product?.id || record.id })
  );

  const statusColors: Record<string, string> = {
    PENDING: 'orange',
    APPROVED: 'green',
    HIDDEN: 'default',
  };
  const formatReviewStatus = useCallback((status?: string) => {
    const rawStatus = String(status || '').trim();
    const normalizedStatus = (rawStatus || 'PENDING').toUpperCase();
    if (REVIEW_STATUS_KEYS.has(normalizedStatus)) {
      return t(`pages.adminReviews.status.${normalizedStatus}`);
    }
    return rawStatus || '-';
  }, [t]);
  const reviewStats = useMemo(() => {
    const summaryNumber = (key: string) => Number(reviewSummary[key] ?? 0);
    const pending = summaryNumber('PENDING');
    const lowRating = summaryNumber('LOW_RATING');
    const needsReply = summaryNumber('NEEDS_REPLY');
    const approved = summaryNumber('APPROVED');
    const reported = summaryNumber('REPORTED') || summaryNumber('reportedReviews');
    const averageRating = summaryNumber('AVERAGE_RATING');
    return { pending, lowRating, needsReply, approved, reported, averageRating };
  }, [reviewSummary]);
  const visibleReviews = reviews;
  const selectedVisibleReviewIds = useMemo(() => {
    const visibleIdSet = new Set(visibleReviews.map((review) => review.id));
    return selectedReviewIds
      .map((key) => Number(key))
      .filter((id) => Number.isInteger(id) && visibleIdSet.has(id));
  }, [selectedReviewIds, visibleReviews]);
  const toggleQuickFilter = useCallback((nextQuickFilter: ReviewQuickFilterState) => {
    setQuickFilter((prev) => (prev === nextQuickFilter ? undefined : nextQuickFilter));
  }, []);
  const toggleApprovedQuickFilter = useCallback(() => {
    setQuickFilter(undefined);
    setStatusFilter((prev) => (prev === 'APPROVED' ? undefined : 'APPROVED'));
  }, []);
  const clearAllQuickFilters = useCallback(() => {
    setQuickFilter(undefined);
    setStatusFilter(undefined);
  }, []);
  const handleMetricKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>, action: () => void) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action();
    }
  }, []);
  const currentReviewStatusLabel = statusFilter ? formatReviewStatus(statusFilter) : t('common.all');
  const currentReviewSearchLabel = keyword.trim() || debouncedKeyword || t('common.search');
  const reviewKeywordInputLabel = `${t('pages.adminReviews.title')} ${t('common.search')}: ${currentReviewSearchLabel}`;
  const reviewStatusFilterLabel = `${t('pages.adminReviews.statusFilter')}: ${currentReviewStatusLabel}`;
  const reviewSearchActionLabel = `${t('common.search')}: ${currentReviewStatusLabel}, ${currentReviewSearchLabel}`;
  const replyTargetLabel = replyTarget ? adminReviewProductName(replyTarget) : t('pages.adminReviews.title');
  const replyInputLabel = `${t('pages.adminReviews.replyAction')}: ${replyTargetLabel}`;
  const replySubmitActionLabel = `${t('pages.adminReviews.replyAction')}: ${replyTargetLabel}`;
  const reviewCellLabel = (label: string) => ({ 'data-label': label } as React.TdHTMLAttributes<HTMLElement>);
  const reviewColumnLabels = {
    id: 'ID',
    product: t('pages.adminReviews.productId'),
    user: t('pages.adminReviews.user'),
    rating: t('pages.adminReviews.rating'),
    status: t('pages.adminReviews.statusFilter'),
    content: t('pages.adminReviews.content'),
    reply: t('pages.adminReviews.reply'),
    createdAt: t('pages.adminReviews.createdAt'),
    actions: t('common.actions'),
  };

  const fetchReviews = useCallback(async (
    nextPage: number,
    nextSize: number,
    nextStatus = statusFilter,
    nextSearch = debouncedKeyword,
    nextQuick = quickFilter,
  ) => {
    const requestSeq = reviewFetchSeqRef.current + 1;
    reviewFetchSeqRef.current = requestSeq;
    reviewAbortRef.current?.abort();
    const abortController = createApiAbortController();
    reviewAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && reviewFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    try {
      setLoading(true);
      const res = await adminApi.getReviews({
        status: nextStatus,
        search: nextSearch || undefined,
        quick: nextQuick,
        page: nextPage,
        size: nextSize,
      }, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setReviews(res.data.items || []);
      const resolvedSize = res.data.size || nextSize;
      pageSizeRef.current = resolvedSize;
      setPageState({
        page: res.data.page || nextPage,
        size: resolvedSize,
        total: res.data.total || 0,
        totalPages: res.data.totalPages || 0,
      });
      setReviewSummary(res.data.summary || {});
      if (typeof adminApi.getReviewSummary === 'function') {
        void Promise.resolve(adminApi.getReviewSummary({ signal: abortController.signal }))
          .then((summaryRes) => {
            if (!isCurrentRequest() || !summaryRes?.data) return;
            setReviewSummary((prev) => ({ ...prev, ...summaryRes.data }));
          })
          .catch(() => null);
      }
      setReviewSnapshotLoaded(true);
      setLoadError(null);
    } catch (err: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(err, t('pages.adminReviews.fetchFailed'), language);
      setLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (reviewAbortRef.current === abortController) reviewAbortRef.current = null;
      if (shouldUpdateLoading) setLoading(false);
    }
  }, [debouncedKeyword, language, quickFilter, statusFilter, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reviewFetchSeqRef.current += 1;
      reviewAbortRef.current?.abort();
      reviewAbortRef.current = null;
      mutationRef.current = false;
    };
  }, []);

  useEffect(() => {
    setSelectedReviewIds([]);
    fetchReviews(1, pageSizeRef.current, statusFilter, debouncedKeyword, quickFilter);
  }, [debouncedKeyword, fetchReviews, quickFilter, statusFilter]);

  const handleDelete = async (id: number) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminReviews.staleActionBlocked'));
      return;
    }
    if (!canDeleteReviews) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      await adminApi.deleteReview(id);
      if (!mountedRef.current) return;
      message.success(t('messages.deleteSuccess'));
      if (mountedRef.current) await fetchReviews(pageState.page, pageState.size);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('messages.deleteFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setMutationPending(false);
    }
  };

  const openReply = (review: Review) => {
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminReviews.staleActionBlocked'));
      return;
    }
    if (!canReplyReviews) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    setReplyTarget(review);
    setReplyText(review.adminReply || '');
  };

  const handleReply = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminReviews.staleActionBlocked'));
      return;
    }
    if (!canReplyReviews) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (!replyTarget) return;
    if (!replyText.trim()) {
      message.warning(t('pages.adminReviews.replyRequired'));
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      setReplying(true);
      await adminApi.replyReview(replyTarget.id, replyText.trim());
      if (!mountedRef.current) return;
      message.success(t('messages.updateSuccess'));
      setReplyTarget(null);
      setReplyText('');
      if (mountedRef.current) await fetchReviews(pageState.page, pageState.size);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('messages.updateFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setReplying(false);
        setMutationPending(false);
      }
    }
  };

  const closeReplyModal = () => {
    if (replying || mutationRef.current) return;
    setReplyTarget(null);
    setReplyText('');
  };

  const handleStatus = async (review: Review, status: string) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminReviews.staleActionBlocked'));
      return;
    }
    if (!canModerateReviews) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      await adminApi.updateReviewStatus(review.id, status);
      if (!mountedRef.current) return;
      message.success(t('messages.updateSuccess'));
      if (mountedRef.current) await fetchReviews(pageState.page, pageState.size);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('messages.updateFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setMutationPending(false);
    }
  };

  const handleBatchStatus = async (status: 'APPROVED' | 'HIDDEN') => {
    if (!mountedRef.current || mutationRef.current) return;
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminReviews.staleActionBlocked'));
      return;
    }
    if (!canModerateReviews) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (selectedVisibleReviewIds.length === 0) return;
    mutationRef.current = true;
    setMutationPending(true);
    setBatchModerating(status);
    try {
      const response = await adminApi.batchUpdateReviewStatus(selectedVisibleReviewIds, status);
      if (!mountedRef.current) return;
      const updated = Number(response.data?.updatedCount ?? selectedVisibleReviewIds.length);
      const requested = Number(response.data?.requestedCount ?? selectedVisibleReviewIds.length);
      message.success(t('pages.adminReviews.batchUpdateSuccess', { updated, requested }));
      setSelectedReviewIds([]);
      if (mountedRef.current) await fetchReviews(pageState.page, pageState.size);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.adminReviews.batchUpdateFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setBatchModerating(null);
        setMutationPending(false);
      }
    }
  };

  const handleExportReviewsCsv = async () => {
    if (!mountedRef.current || exportingReviewsRef.current || typeof adminApi?.exportReviewsCsv !== 'function') return;
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminReviews.staleActionBlocked'));
      return;
    }
    exportingReviewsRef.current = true;
    setExportingReviews(true);
    try {
      const response = await adminApi.exportReviewsCsv({
        status: statusFilter,
        search: keyword.trim() || undefined,
        quick: quickFilter,
      });
      if (!mountedRef.current) return;
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        downloadBlob(response.data, `reviews-export-${new Date().toISOString().slice(0, 10)}.csv`);
      }
      if (response.truncated) {
        message.warning(t('pages.adminReviews.exportTruncated', { count: response.rowCount || 0 }));
      } else {
        message.success(t('pages.adminReviews.exportSuccess'));
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.adminReviews.exportFailed'), language));
    } finally {
      exportingReviewsRef.current = false;
      if (mountedRef.current) setExportingReviews(false);
    }
  };

  const columns = [
    { title: reviewColumnLabels.id, dataIndex: 'id', key: 'id', width: 60, onCell: () => reviewCellLabel(reviewColumnLabels.id) },
    {
      title: reviewColumnLabels.product,
      key: 'productId',
      width: 220,
      onCell: () => reviewCellLabel(reviewColumnLabels.product),
      render: (_: unknown, record: Review) => {
        const productId = record.productId || record.product?.id;
        const productName = adminReviewProductName(record);
        const rawProductImageUrl = record.productImageUrl || record.product?.imageUrl;
        const productImageUrl = rawProductImageUrl ? resolveProductImage(rawProductImageUrl) : '';
        return (
          <div className="review-management-page__productCell">
            {productImageUrl ? (
              <img
                src={productImageUrl}
                alt=""
                loading="lazy"
                onError={(event) => {
                  if (event.currentTarget.src !== productImageFallback) {
                    event.currentTarget.src = productImageFallback;
                  }
                }}
              />
            ) : null}
            <div>
              <strong>{productName}</strong>
              <span>{productId ? `#${productId}` : '-'}</span>
            </div>
          </div>
        );
      },
    },
    {
      title: reviewColumnLabels.user,
      key: 'username',
      width: 100,
      onCell: () => reviewCellLabel(reviewColumnLabels.user),
      render: (_: unknown, record: Review) => record.username || record.user?.username || '-',
    },
    {
      title: reviewColumnLabels.rating,
      dataIndex: 'rating',
      key: 'rating',
      width: 150,
      onCell: () => reviewCellLabel(reviewColumnLabels.rating),
      render: (rating: number, record: Review) => {
        const reviewLabel = adminReviewProductName(record) || record.username || `#${record.id}`;
        const ratingLabel = `${t('pages.adminReviews.rating')}: ${reviewLabel}, ${rating || 0}`;
        return (
          <span role="group" aria-label={ratingLabel} title={ratingLabel}>
            <ShopRate disabled value={rating || 0} ariaLabel={ratingLabel} />
          </span>
        );
      },
    },
    {
      title: reviewColumnLabels.status,
      dataIndex: 'status',
      key: 'status',
      width: 110,
      onCell: () => reviewCellLabel(reviewColumnLabels.status),
      render: (status: string, record: Review) => {
        const value = String(status || 'PENDING').trim().toUpperCase();
        const reportedCount = Number(record.reportedCount || 0);
        return (
          <ShopSpace size={4} wrap>
            <ShopTag color={statusColors[value] || 'default'}>{formatReviewStatus(status)}</ShopTag>
            {reportedCount > 0 ? (
              <ShopTag color="volcano">
                {t('pages.adminReviews.reportedCountTag', { count: reportedCount })}
              </ShopTag>
            ) : null}
          </ShopSpace>
        );
      },
    },
    {
      title: reviewColumnLabels.content,
      dataIndex: 'comment',
      key: 'comment',
      width: 360,
      ellipsis: true,
      onCell: () => reviewCellLabel(reviewColumnLabels.content),
      render: (text: string, record: Review) => (
        <div className="review-management-page__contentCell">
          <Paragraph ellipsis={{ rows: 2 }} className="review-management-page__cellText">{text}</Paragraph>
          {Array.isArray(record.imageUrls) && record.imageUrls.length > 0 ? (
            <div className="review-management-page__reviewImages">
              {record.imageUrls.slice(0, 4).map((imageUrl, index) => {
                const resolvedImageUrl = resolveProductImage(imageUrl);
                const imageAlt = t('pages.review.imageAlt', { index: index + 1 });
                return (
                  <button
                    key={`${record.id}-${imageUrl}`}
                    type="button"
                    className="review-management-page__reviewImageBtn"
                    onClick={() => setPreviewPhoto({ src: resolvedImageUrl, alt: imageAlt })}
                    aria-label={`${t('pages.adminReviews.photoPreviewTitle')}: ${imageAlt}`}
                    title={t('pages.adminReviews.photoPreviewTitle')}
                  >
                    <img
                      src={resolvedImageUrl}
                      alt={imageAlt}
                      loading="lazy"
                      onError={(event) => {
                        if (event.currentTarget.src !== productImageFallback) {
                          event.currentTarget.src = productImageFallback;
                        }
                      }}
                    />
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: reviewColumnLabels.reply,
      dataIndex: 'adminReply',
      key: 'adminReply',
      width: 300,
      ellipsis: true,
      onCell: () => reviewCellLabel(reviewColumnLabels.reply),
      render: (text: string) => text ? <Paragraph ellipsis={{ rows: 2 }} className="review-management-page__cellText">{text}</Paragraph> : '-',
    },
    {
      title: reviewColumnLabels.createdAt,
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 170,
      onCell: () => reviewCellLabel(reviewColumnLabels.createdAt),
      render: (v: string) => formatSafeDateTime(v, language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US', '-'),
    },
    {
      title: reviewColumnLabels.actions,
      key: 'action',
      width: 260,
      onCell: () => reviewCellLabel(reviewColumnLabels.actions),
      render: (_: unknown, record: Review) => {
        const reviewLabel = adminReviewProductName(record) || record.username || `#${record.id}`;
        const approveActionLabel = `${t('pages.adminReviews.approve')}: ${reviewLabel}`;
        const hideActionLabel = `${t('pages.adminReviews.hide')}: ${reviewLabel}`;
        const replyActionLabel = `${t('pages.adminReviews.replyAction')}: ${reviewLabel}`;
        const deleteActionLabel = `${t('common.delete')}: ${reviewLabel}`;
        const actions = [
          canModerateReviews && (record.status || 'PENDING') !== 'APPROVED' ? (
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              key="approve"
              title={t('pages.adminReviews.approveConfirm', { review: reviewLabel })}
              onConfirm={() => handleStatus(record, 'APPROVED')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ disabled: actionsDisabledByStaleData, 'aria-label': approveActionLabel, title: approveActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${approveActionLabel}`, title: `${t('common.cancel')}: ${approveActionLabel}` }}
            >
              <ShopButton size="small" icon={<ShopIcon path={SI.check} />} aria-label={approveActionLabel} title={approveActionLabel} disabled={actionsDisabledByStaleData}>
                {t('pages.adminReviews.approve')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null,
          canModerateReviews && (record.status || 'PENDING') !== 'HIDDEN' ? (
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              key="hide"
              title={t('pages.adminReviews.hideConfirm', { review: reviewLabel })}
              onConfirm={() => handleStatus(record, 'HIDDEN')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true, disabled: actionsDisabledByStaleData, 'aria-label': hideActionLabel, title: hideActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${hideActionLabel}`, title: `${t('common.cancel')}: ${hideActionLabel}` }}
            >
              <ShopButton size="small" icon={<ShopIcon path={SI.eyeOff} />} aria-label={hideActionLabel} title={hideActionLabel} disabled={actionsDisabledByStaleData}>
                {t('pages.adminReviews.hide')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null,
          canReplyReviews ? (
            <ShopButton key="reply" size="small" className="review-management-page__replyBtn" aria-label={replyActionLabel} title={replyActionLabel} onClick={() => openReply(record)} disabled={actionsDisabledByStaleData}>
              {t('pages.adminReviews.replyAction')}
            </ShopButton>
          ) : null,
          canDeleteReviews ? (
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              key="delete"
              title={t('pages.adminReviews.deleteConfirm')}
              description={reviewLabel}
              onConfirm={() => handleDelete(record.id)}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true, disabled: actionsDisabledByStaleData, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
            >
              <ShopButton size="small" danger icon={<DeleteOutlined />} aria-label={deleteActionLabel} title={deleteActionLabel} disabled={actionsDisabledByStaleData}>{t('common.delete')}</ShopButton>
            </ShopPopconfirm>
          ) : null,
        ].filter(Boolean);
        return actions.length ? <ShopSpace size="small" wrap>{actions}</ShopSpace> : '-';
      },
    },
  ];

  return (
    <div className={`review-management-page review-management-page--${language}`}>
      <Title level={4}>{t('pages.adminReviews.title')}</Title>
      <ShopDivider />
      {permissionsError ? (
        <ShopAlert
          type="warning"
          showIcon
          message={t('common.permissionsLoadWarning')}
          description={permissionsError}
          action={(
            <ShopButton size="small" onClick={() => { void reloadPermissions(); }}>
              {t('common.retryPermissions')}
            </ShopButton>
          )}
        />
      ) : null}
      {loadError && !reviewSnapshotLoaded ? (
        <div className="review-management-page__error" data-admin-reviews-load-recovery="true">
          <PageError
            title={t('pages.adminReviews.loadErrorTitle')}
            description={loadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void fetchReviews(pageState.page || 1, pageState.size || pageSizeRef.current); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'products', label: t('pages.adminDashboard.products'), onClick: () => navigate('/admin/products'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
            ]}
          />
        </div>
      ) : (
        <>
      <section className="review-ops-panel">
        <div className="review-ops-panel__copy">
          <span>{t('pages.adminReviews.opsEyebrow')}</span>
          <h2>{t('pages.adminReviews.opsTitle')}</h2>
          <p>{t('pages.adminReviews.opsSubtitle')}</p>
        </div>
        <div className="review-ops-panel__metrics">
          <div
            role="button"
            tabIndex={0}
            className={!quickFilter && !statusFilter ? 'review-ops-panel__metric review-ops-panel__metric--interactive review-ops-panel__metric--active' : 'review-ops-panel__metric review-ops-panel__metric--interactive'}
            aria-pressed={!quickFilter && !statusFilter}
            aria-label={`${t('pages.adminReviews.averageRating')}: ${reviewSnapshotLoaded ? reviewStats.averageRating.toFixed(1) : '-'}`}
            onClick={clearAllQuickFilters}
            onKeyDown={(event) => handleMetricKeyDown(event, clearAllQuickFilters)}
          >
            <StarOutlined />
            <strong>{reviewSnapshotLoaded ? reviewStats.averageRating.toFixed(1) : '-'}</strong>
            <span>{t('pages.adminReviews.averageRating')}</span>
          </div>
          <div
            role="button"
            tabIndex={0}
            className={quickFilter === 'LOW_RATING' ? 'review-ops-panel__metric review-ops-panel__metric--interactive review-ops-panel__metric--active' : 'review-ops-panel__metric review-ops-panel__metric--interactive'}
            aria-pressed={quickFilter === 'LOW_RATING'}
            aria-label={`${t('pages.adminReviews.lowRating')}: ${reviewSnapshotLoaded ? reviewStats.lowRating : '-'}`}
            onClick={() => toggleQuickFilter('LOW_RATING')}
            onKeyDown={(event) => handleMetricKeyDown(event, () => toggleQuickFilter('LOW_RATING'))}
          >
            <WarningOutlined />
            <strong>{reviewSnapshotLoaded ? reviewStats.lowRating : '-'}</strong>
            <span>{t('pages.adminReviews.lowRating')}</span>
          </div>
          <div
            role="button"
            tabIndex={0}
            className={quickFilter === 'NEEDS_REPLY' ? 'review-ops-panel__metric review-ops-panel__metric--interactive review-ops-panel__metric--active' : 'review-ops-panel__metric review-ops-panel__metric--interactive'}
            aria-pressed={quickFilter === 'NEEDS_REPLY'}
            aria-label={`${t('pages.adminReviews.needsReply')}: ${reviewSnapshotLoaded ? reviewStats.needsReply : '-'}`}
            onClick={() => toggleQuickFilter('NEEDS_REPLY')}
            onKeyDown={(event) => handleMetricKeyDown(event, () => toggleQuickFilter('NEEDS_REPLY'))}
          >
            <MessageOutlined />
            <strong>{reviewSnapshotLoaded ? reviewStats.needsReply : '-'}</strong>
            <span>{t('pages.adminReviews.needsReply')}</span>
          </div>
          <div
            role="button"
            tabIndex={0}
            className={quickFilter === 'REPORTED' ? 'review-ops-panel__metric review-ops-panel__metric--interactive review-ops-panel__metric--active' : 'review-ops-panel__metric review-ops-panel__metric--interactive'}
            aria-pressed={quickFilter === 'REPORTED'}
            aria-label={`${t('pages.adminReviews.reportedQueue')}: ${reviewSnapshotLoaded ? reviewStats.reported : '-'}`}
            onClick={() => toggleQuickFilter('REPORTED')}
            onKeyDown={(event) => handleMetricKeyDown(event, () => toggleQuickFilter('REPORTED'))}
          >
            <WarningOutlined />
            <strong>{reviewSnapshotLoaded ? reviewStats.reported : '-'}</strong>
            <span>{t('pages.adminReviews.reportedQueue')}</span>
          </div>
          <div
            role="button"
            tabIndex={0}
            className={statusFilter === 'APPROVED' && !quickFilter ? 'review-ops-panel__metric review-ops-panel__metric--interactive review-ops-panel__metric--active' : 'review-ops-panel__metric review-ops-panel__metric--interactive'}
            aria-pressed={statusFilter === 'APPROVED' && !quickFilter}
            aria-label={`${t('pages.adminReviews.approvedReviews')}: ${reviewSnapshotLoaded ? reviewStats.approved : '-'}`}
            onClick={toggleApprovedQuickFilter}
            onKeyDown={(event) => handleMetricKeyDown(event, toggleApprovedQuickFilter)}
          >
            <ShopIcon path={SI.check} />
            <strong>{reviewSnapshotLoaded ? reviewStats.approved : '-'}</strong>
            <span>{t('pages.adminReviews.approvedReviews')}</span>
          </div>
        </div>
      </section>
      <ShopSpace className="review-management-page__toolbar" wrap>
        <ShopInput
          allowClear
          prefix={<SearchOutlined />}
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              fetchReviews(1, pageSizeRef.current, statusFilter, keyword.trim());
            }
          }}
          placeholder={t('common.search')}
          className="review-management-page__keywordInput"
          aria-label={reviewKeywordInputLabel}
          title={reviewKeywordInputLabel}
        />
        <ShopSelect
          allowClear
          placeholder={t('pages.adminReviews.statusFilter')}
          className="review-management-page__statusFilter"
          value={statusFilter}
          onChange={(value) => setStatusFilter(value || undefined)} popupClassName="shop-mobile-popup-layer"
          ariaLabel={reviewStatusFilterLabel}
          title={reviewStatusFilterLabel}
          options={[
            { value: 'PENDING', label: t('pages.adminReviews.status.PENDING') },
            { value: 'APPROVED', label: t('pages.adminReviews.status.APPROVED') },
            { value: 'HIDDEN', label: t('pages.adminReviews.status.HIDDEN') },
          ]}
        />
        <ShopButton icon={<SearchOutlined />} aria-label={reviewSearchActionLabel} title={reviewSearchActionLabel} onClick={() => fetchReviews(1, pageSizeRef.current, statusFilter, keyword.trim())}>
          {t('common.search')}
        </ShopButton>
        <ShopButton
          icon={<DownloadOutlined />}
          loading={exportingReviews}
          disabled={actionsDisabledByStaleData || loading}
          data-testid="admin-reviews-export-csv"
          aria-label={t('pages.adminReviews.exportCsv')}
          title={t('pages.adminReviews.exportCsv')}
          onClick={() => { void handleExportReviewsCsv(); }}
        >
          {t('pages.adminReviews.exportCsv')}
        </ShopButton>
        {canModerateReviews ? (
          <>
            <ShopPopconfirm
              rootClassName="shop-mobile-popup-layer"
              title={`${t('pages.adminReviews.batchApprove')} (${selectedVisibleReviewIds.length})`}
              onConfirm={() => handleBatchStatus('APPROVED')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              disabled={actionsDisabledByStaleData || selectedVisibleReviewIds.length === 0 || Boolean(batchModerating)}
            >
              <ShopButton
                icon={<ShopIcon path={SI.check} />}
                disabled={actionsDisabledByStaleData || selectedVisibleReviewIds.length === 0 || Boolean(batchModerating)}
                loading={batchModerating === 'APPROVED'}
              >
                {t('pages.adminReviews.batchApprove')}
              </ShopButton>
            </ShopPopconfirm>
            <ShopPopconfirm
              rootClassName="shop-mobile-popup-layer"
              title={`${t('pages.adminReviews.batchHide')} (${selectedVisibleReviewIds.length})`}
              onConfirm={() => handleBatchStatus('HIDDEN')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              disabled={actionsDisabledByStaleData || selectedVisibleReviewIds.length === 0 || Boolean(batchModerating)}
              okButtonProps={{ danger: true }}
            >
              <ShopButton
                icon={<ShopIcon path={SI.eyeOff} />}
                danger
                disabled={actionsDisabledByStaleData || selectedVisibleReviewIds.length === 0 || Boolean(batchModerating)}
                loading={batchModerating === 'HIDDEN'}
              >
                {t('pages.adminReviews.batchHide')}
              </ShopButton>
            </ShopPopconfirm>
          </>
        ) : null}
        {quickFilter ? (
          <ShopTag color="blue" closable onClose={() => setQuickFilter(undefined)}>
            {quickFilter === 'LOW_RATING'
              ? t('pages.adminReviews.lowRating')
              : quickFilter === 'REPORTED'
                ? t('pages.adminReviews.reportedQueue')
                : t('pages.adminReviews.needsReply')}
          </ShopTag>
        ) : null}
      </ShopSpace>
      {loadError && reviewSnapshotLoaded ? (
        <ShopAlert
          className="review-management-page__loadAlert"
          type="warning"
          showIcon
          message={t('pages.adminReviews.loadErrorTitle')}
          description={t('pages.adminReviews.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-reviews-stale-recovery="true">
              <ShopButton size="small" type="primary" onClick={() => fetchReviews(pageState.page || 1, pageState.size || pageSizeRef.current)} loading={loading}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/products')}>{t('pages.adminDashboard.products')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      <Table
        className="review-management-page__table"
        columns={columns}
        dataSource={visibleReviews}
        rowKey="id"
        rowSelection={canModerateReviews ? {
          selectedRowKeys: selectedVisibleReviewIds,
          onChange: (keys) => setSelectedReviewIds(keys),
          getCheckboxProps: (record) => ({
            disabled: actionsDisabledByStaleData,
            'aria-label': `${t('pages.adminReviews.title')} #${record.id}`,
          }),
        } : undefined}
        loading={loading}
        pagination={{
          current: pageState.page,
          pageSize: pageState.size,
          total: pageState.total,
          showSizeChanger: true,
          showTotal: (total) => `${t('pages.adminReviews.total', { count: total })} | ${pageState.totalPages ? `${pageState.page}/${pageState.totalPages}` : '0/0'}`,
          onChange: (page, pageSize) => fetchReviews(page, pageSize),
        }}
        bordered
        size="middle"
        scroll={{ x: 1730 }}
      />
        </>
      )}
      <ShopModal
        className="profile-mobile-safe-modal review-management-page__replyModal"
        open={!!replyTarget}
        onClose={closeReplyModal}
        onOk={handleReply}
        okText={t('pages.adminReviews.replyAction')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: !canReplyReviews || actionsDisabledByStaleData, 'aria-label': replySubmitActionLabel, title: replySubmitActionLabel }}
        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${replySubmitActionLabel}`, title: `${t('common.cancel')}: ${replySubmitActionLabel}` }}
        confirmLoading={replying}
        title={t('pages.adminReviews.replyAction')}
      >
        <ShopTextArea
          rows={5}
          maxLength={REVIEW_REPLY_MAX_LENGTH}
          showCount
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          placeholder={t('pages.adminReviews.replyPlaceholder')}
          aria-label={replyInputLabel}
          title={replyInputLabel}
        />
      </ShopModal>
      <ShopModal
        className="profile-mobile-safe-modal review-management-page__photoPreviewModal"
        open={Boolean(previewPhoto)}
        onClose={() => setPreviewPhoto(null)}
        footer={null}
        title={t('pages.adminReviews.photoPreviewTitle')}
        width={680}
      >
        {previewPhoto ? (
          <div className="review-management-page__photoPreviewBody">
            <img
              src={previewPhoto.src}
              alt={previewPhoto.alt}
              className="review-management-page__photoPreviewImg"
              onError={(event) => {
                if (event.currentTarget.src !== productImageFallback) {
                  event.currentTarget.src = productImageFallback;
                }
              }}
            />
          </div>
        ) : null}
      </ShopModal>
    </div>
  );
};

export default ReviewManagement;
