import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table } from 'antd';
import ShopInput from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import type { ColumnsType } from 'antd/es/table';
import type { TablePaginationConfig } from 'antd/es/table';
import { CameraOutlined, CheckOutlined, DeleteOutlined, EyeInvisibleOutlined, ReloadOutlined, SearchOutlined, UserOutlined, WarningOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type { AdminPetGalleryPhoto } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { useDebounce } from '../hooks/useDebounce';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { imageFallbacks, resolveApiAssetUrl } from '../utils/mediaAssets';
import { PET_GALLERY_DELETE_PERMISSION } from '../utils/roles';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import ShopButton from '../components/ShopButton';
import ShopEmpty from '../components/ShopEmpty';
import ShopStatistic from '../components/ShopStatistic';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import ShopImage from '../components/ShopImage';
import message from '../components/ShopMessage';
import './PetGalleryManagement.css';

const Text = ShopTypography.Text;
const Title = ShopTypography.Title;

const STATUS_OPTIONS = ['ALL', 'ACTIVE', 'HIDDEN', 'DELETED'];
const SOURCE_OPTIONS = ['ALL', 'USER_UPLOAD', 'SEED'];
const DEFAULT_PAGE_SIZE = 12;

const statusColor = (status?: string) => {
  const normalized = String(status || '').trim().toUpperCase();
  if (normalized === 'ACTIVE') return 'green';
  if (normalized === 'DELETED') return 'default';
  return 'gold';
};

const sourceColor = (source?: string) => {
  const normalized = String(source || '').trim().toUpperCase();
  if (normalized === 'USER_UPLOAD') return 'blue';
  if (normalized === 'SEED') return 'purple';
  return 'default';
};

const formatFileSize = (value?: number) => {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '-';
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
};

const isRecent = (value?: string) => {
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && Date.now() - timestamp <= 7 * 24 * 60 * 60 * 1000;
};

const PetGalleryManagement: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const [photos, setPhotos] = useState<AdminPetGalleryPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [galleryLoadError, setGalleryLoadError] = useState<string | null>(null);
  const [gallerySnapshotLoaded, setGallerySnapshotLoaded] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<number | null>(null);
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebounce(keyword.trim(), 300);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);
  const {
    error: permissionsError,
    reloadPermissions,
    hasPermission,
  } = useAdminPermissions();
  const [pageState, setPageState] = useState({ page: 1, size: DEFAULT_PAGE_SIZE, total: 0, totalPages: 0 });
  const [gallerySummary, setGallerySummary] = useState<Record<string, number>>({});
  const pageSizeRef = useRef(DEFAULT_PAGE_SIZE);
  const galleryFetchSeqRef = useRef(0);
  const galleryAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const deletingLockRef = useRef(false);
  const canDeletePhotos = hasPermission(PET_GALLERY_DELETE_PERMISSION);
  const galleryActionDisabled = loading || Boolean(galleryLoadError) || !gallerySnapshotLoaded || deletingId !== null || statusUpdatingId !== null;
  const galleryActionUnavailableMessage = galleryLoadError || (loading ? t('common.loading') : t('pages.petGalleryAdmin.fetchFailed'));

  const formatTime = useCallback((value?: string) => {
    if (!value) return '-';
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString(dateLocale) : '-';
  }, [dateLocale]);

  const getStatusLabel = useCallback((value?: string) => {
    const rawValue = String(value || '').trim();
    const normalized = rawValue.toUpperCase();
    if (!normalized) return t('pages.petGalleryAdmin.status.UNKNOWN');
    if (STATUS_OPTIONS.includes(normalized) || normalized === 'UNKNOWN') {
      return t(`pages.petGalleryAdmin.status.${normalized}`);
    }
    return rawValue;
  }, [t]);
  const getSourceLabel = useCallback((value?: string) => {
    const rawValue = String(value || '').trim();
    const normalized = rawValue.toUpperCase();
    if (!normalized) return t('pages.petGalleryAdmin.sources.UNKNOWN');
    if (SOURCE_OPTIONS.includes(normalized) || normalized === 'UNKNOWN') {
      return t(`pages.petGalleryAdmin.sources.${normalized}`);
    }
    return rawValue;
  }, [t]);
  const pageLabel = t('pages.petGalleryAdmin.title');
  const refreshActionLabel = `${t('common.refresh')}: ${pageLabel}`;
  const keywordSearchLabel = `${t('common.search')}: ${pageLabel}`;
  const statusFilterLabel = `${t('common.status')}: ${pageLabel} - ${getStatusLabel(statusFilter)}`;
  const sourceFilterLabel = `${t('pages.petGalleryAdmin.source')}: ${pageLabel} - ${getSourceLabel(sourceFilter)}`;
  const resetFiltersActionLabel = `${t('common.reset')}: ${pageLabel}`;
  const galleryPaginationItemRender = useMemo(() => buildPaginationItemRender(
    `${t('common.previousPage')}: ${pageLabel}`,
    `${t('common.nextPage')}: ${pageLabel}`,
    `${t('common.previousPages')}: ${pageLabel}`,
    `${t('common.nextPages')}: ${pageLabel}`,
  ), [pageLabel, t]);

  const fetchPhotos = useCallback(async (
    nextPage: number,
    nextSize: number,
    nextStatus = statusFilter,
    nextSource = sourceFilter,
    nextKeyword = debouncedKeyword,
  ) => {
    const requestSeq = galleryFetchSeqRef.current + 1;
    galleryFetchSeqRef.current = requestSeq;
    galleryAbortRef.current?.abort();
    const abortController = createApiAbortController();
    galleryAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && galleryFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    setLoading(true);
    try {
      const response = await adminApi.getPetGalleryPhotos({
        page: nextPage,
        size: nextSize,
        status: nextStatus === 'ALL' ? undefined : nextStatus,
        source: nextSource === 'ALL' ? undefined : nextSource,
        keyword: nextKeyword || undefined,
      }, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setGalleryLoadError(null);
      setPhotos(response.data.items || []);
      const resolvedSize = response.data.size || nextSize;
      pageSizeRef.current = resolvedSize;
      setPageState({
        page: response.data.page || nextPage,
        size: resolvedSize,
        total: response.data.total || 0,
        totalPages: response.data.totalPages || 0,
      });
      setGallerySummary(response.data.summary || {});
      setLastLoadedAt(new Date());
      setGallerySnapshotLoaded(true);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.petGalleryAdmin.fetchFailed'), language);
      setGalleryLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (galleryAbortRef.current === abortController) galleryAbortRef.current = null;
      if (isCurrentRequest()) setLoading(false);
    }
  }, [debouncedKeyword, language, sourceFilter, statusFilter, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      galleryFetchSeqRef.current += 1;
      galleryAbortRef.current?.abort();
      galleryAbortRef.current = null;
      deletingLockRef.current = false;
    };
  }, []);

  useEffect(() => {
    fetchPhotos(1, pageSizeRef.current, statusFilter, sourceFilter, debouncedKeyword);
  }, [debouncedKeyword, fetchPhotos, sourceFilter, statusFilter]);

  const galleryStats = useMemo(() => {
    const summaryNumber = (key: string) => Number(gallerySummary[key] ?? 0);
    const pageStats = photos.reduce((stats, photo) => {
      if (isRecent(photo.createdAt)) stats.recentUploads += 1;
      if (Number(photo.fileSize || 0) > 5 * 1024 * 1024) stats.largeFiles += 1;
      return stats;
    }, { recentUploads: 0, largeFiles: 0 });
    return {
      visiblePhotos: summaryNumber('visiblePhotos') || pageState.total,
      userUploads: summaryNumber('userUploads'),
      seedPhotos: summaryNumber('seedPhotos'),
      recentUploads: summaryNumber('recentUploads') || pageStats.recentUploads,
      largeFiles: summaryNumber('largeFiles') || pageStats.largeFiles,
    };
  }, [gallerySummary, pageState.total, photos]);

  const handleDelete = useCallback(async (photo: AdminPetGalleryPhoto) => {
    if (!mountedRef.current || deletingLockRef.current) return;
    if (!canDeletePhotos) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (galleryActionDisabled) {
      message.warning(galleryActionUnavailableMessage);
      return;
    }
    deletingLockRef.current = true;
    setDeletingId(photo.id);
    try {
      await adminApi.deletePetGalleryPhoto(photo.id);
      if (!mountedRef.current) return;
      await fetchPhotos(pageState.page, pageState.size);
      if (!mountedRef.current) return;
      message.success(t('pages.petGalleryAdmin.deleted'));
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.petGalleryAdmin.deleteFailed'), language));
    } finally {
      deletingLockRef.current = false;
      if (mountedRef.current) {
        setDeletingId(null);
      }
    }
  }, [canDeletePhotos, fetchPhotos, galleryActionDisabled, galleryActionUnavailableMessage, language, pageState.page, pageState.size, t]);

  const handleToggleStatus = useCallback(async (photo: AdminPetGalleryPhoto) => {
    if (!mountedRef.current || deletingLockRef.current || typeof adminApi?.updatePetGalleryStatus !== 'function') return;
    if (!canDeletePhotos) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (galleryActionDisabled) {
      message.warning(galleryActionUnavailableMessage);
      return;
    }
    const nextStatus = String(photo.status || '').toUpperCase() === 'HIDDEN' ? 'ACTIVE' : 'HIDDEN';
    deletingLockRef.current = true;
    setStatusUpdatingId(photo.id);
    try {
      await adminApi.updatePetGalleryStatus(photo.id, nextStatus);
      if (!mountedRef.current) return;
      await fetchPhotos(pageState.page, pageState.size);
      if (!mountedRef.current) return;
      message.success(
        nextStatus === 'HIDDEN'
          ? t('pages.petGalleryAdmin.hiddenSuccess')
          : t('pages.petGalleryAdmin.restoredSuccess'),
      );
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.petGalleryAdmin.statusUpdateFailed'), language));
    } finally {
      deletingLockRef.current = false;
      if (mountedRef.current) {
        setStatusUpdatingId(null);
      }
    }
  }, [canDeletePhotos, fetchPhotos, galleryActionDisabled, galleryActionUnavailableMessage, language, pageState.page, pageState.size, t]);

  const handleTableChange = useCallback((pagination: TablePaginationConfig) => {
    const nextPage = pagination.current || 1;
    const nextSize = pagination.pageSize || pageSizeRef.current;
    fetchPhotos(nextPage, nextSize);
  }, [fetchPhotos]);

  const galleryTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
    'data-label': label,
  });

  const columns: ColumnsType<AdminPetGalleryPhoto> = useMemo(() => {
    const baseColumns: ColumnsType<AdminPetGalleryPhoto> = [
    {
      title: t('pages.petGalleryAdmin.photo'),
      dataIndex: 'imageUrl',
      key: 'imageUrl',
      width: 96,
      onCell: () => galleryTableCell(t('pages.petGalleryAdmin.photo')),
      render: (imageUrl: string, record) => (
        <ShopImage
          src={resolveApiAssetUrl(imageUrl, imageFallbacks.media)}
          alt={record.originalFilename || record.username || t('pages.petGalleryAdmin.photoAlt')}
          width={72}
          height={72}
          fallback={imageFallbacks.media}
          className="pet-gallery-management-page__thumb"
        />
      ),
    },
    {
      title: t('pages.petGalleryAdmin.uploader'),
      key: 'uploader',
      width: 190,
      onCell: () => galleryTableCell(t('pages.petGalleryAdmin.uploader')),
      render: (_, record) => (
        <ShopSpace direction="vertical" size={0}>
          <Text strong>{record.username || t('common.unknown')}</Text>
          <Text type="secondary">{t('common.userId')}: {record.userId || '-'}</Text>
        </ShopSpace>
      ),
    },
    {
      title: t('pages.petGalleryAdmin.file'),
      key: 'file',
      width: 260,
      onCell: () => galleryTableCell(t('pages.petGalleryAdmin.file')),
      render: (_, record) => (
        <ShopSpace direction="vertical" size={0} className="pet-gallery-management-page__fileCell">
          <Text ellipsis title={record.originalFilename || ''}>{record.originalFilename || t('pages.petGalleryAdmin.unknownFile')}</Text>
          <Text type="secondary">{record.contentType || '-'} / {formatFileSize(record.fileSize)}</Text>
        </ShopSpace>
      ),
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      width: 120,
      onCell: () => galleryTableCell(t('common.status')),
      render: (status?: string) => <ShopTag color={statusColor(status || 'ACTIVE')}>{getStatusLabel(status || 'ACTIVE')}</ShopTag>,
    },
    {
      title: t('pages.petGalleryAdmin.source'),
      dataIndex: 'source',
      key: 'source',
      width: 130,
      onCell: () => galleryTableCell(t('pages.petGalleryAdmin.source')),
      render: (source?: string) => <ShopTag color={sourceColor(source)}>{getSourceLabel(source || 'UNKNOWN')}</ShopTag>,
    },
    {
      title: t('pages.petGalleryAdmin.likes'),
      dataIndex: 'likeCount',
      key: 'likeCount',
      width: 90,
      onCell: () => galleryTableCell(t('pages.petGalleryAdmin.likes')),
      render: (value?: number) => <span><ShopIcon path={SI.heart} /> {Number(value || 0)}</span>,
    },
    {
      title: t('pages.petGalleryAdmin.ipAddress'),
      dataIndex: 'ipAddress',
      key: 'ipAddress',
      width: 150,
      onCell: () => galleryTableCell(t('pages.petGalleryAdmin.ipAddress')),
      render: (value?: string) => value || t('pages.petGalleryAdmin.unknownIp'),
    },
    {
      title: t('pages.petGalleryAdmin.createdAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      onCell: () => galleryTableCell(t('pages.petGalleryAdmin.createdAt')),
      render: formatTime,
    },
    ];

    if (canDeletePhotos) {
      baseColumns.push({
        title: t('common.actions'),
        key: 'actions',
        width: 210,
        fixed: 'right',
        onCell: () => galleryTableCell(t('common.actions')),
        render: (_, record) => {
          const photoLabel = record.originalFilename || record.username || `#${record.id}`;
          const normalizedStatus = String(record.status || 'ACTIVE').toUpperCase();
          const isHidden = normalizedStatus === 'HIDDEN';
          const isDeleted = normalizedStatus === 'DELETED';
          const statusActionLabel = `${isHidden ? t('pages.petGalleryAdmin.restore') : t('pages.petGalleryAdmin.hide')}: ${photoLabel}`;
          const removeActionLabel = `${t('pages.petGalleryAdmin.remove')}: ${photoLabel}`;
          return (
            <ShopSpace size="small" wrap>
              {!isDeleted ? (
                <ShopButton
                  size="small"
                  icon={isHidden ? <CheckOutlined /> : <EyeInvisibleOutlined />}
                  disabled={galleryActionDisabled}
                  loading={statusUpdatingId === record.id}
                  data-testid={`pet-gallery-status-toggle-${record.id}`}
                  aria-label={statusActionLabel}
                  title={statusActionLabel}
                  onClick={() => { void handleToggleStatus(record); }}
                >
                  {isHidden ? t('pages.petGalleryAdmin.restore') : t('pages.petGalleryAdmin.hide')}
                </ShopButton>
              ) : null}
              <ShopPopconfirm
                title={t('pages.petGalleryAdmin.deleteConfirmTarget', { photo: photoLabel })}
                description={t('pages.petGalleryAdmin.deleteDescriptionTarget', {
                  photo: photoLabel,
                  id: record.id,
                  owner: record.username || t('common.unknown'),
                })}
                okText={t('common.delete')}
                cancelText={t('common.cancel')}
                rootClassName="shop-mobile-popup-layer pet-gallery-management-page__deletePopconfirm"
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${removeActionLabel}`, title: `${t('common.cancel')}: ${removeActionLabel}` }}
                disabled={galleryActionDisabled}
                okButtonProps={{ danger: true, disabled: galleryActionDisabled, 'aria-label': removeActionLabel, title: removeActionLabel }}
                onConfirm={() => handleDelete(record)}
              >
                <ShopButton danger size="small" icon={<DeleteOutlined />} disabled={galleryActionDisabled} aria-label={removeActionLabel} title={removeActionLabel} loading={deletingId === record.id}>
                  {t('pages.petGalleryAdmin.remove')}
                </ShopButton>
              </ShopPopconfirm>
            </ShopSpace>
          );
        },
      });
    }

    return baseColumns;
  }, [canDeletePhotos, deletingId, formatTime, galleryActionDisabled, getSourceLabel, getStatusLabel, handleDelete, handleToggleStatus, statusUpdatingId, t]);

  const showInitialGalleryLoading = loading && !gallerySnapshotLoaded;
  const gallerySnapshotUnavailable = Boolean(galleryLoadError) && !gallerySnapshotLoaded;
  const canRenderGallerySnapshot = !showInitialGalleryLoading && !gallerySnapshotUnavailable;

  return (
    <div className={`pet-gallery-management-page pet-gallery-management-page--${language}`}>
      <div className="pet-gallery-management-page__hero">
        <div>
          <Text className="pet-gallery-management-page__eyebrow">{t('pages.petGalleryAdmin.eyebrow')}</Text>
          <Title level={4}>{t('pages.petGalleryAdmin.title')}</Title>
          <Text type="secondary">{t('pages.petGalleryAdmin.description')}</Text>
        </div>
        <ShopButton icon={<ReloadOutlined />} loading={loading} aria-label={refreshActionLabel} title={refreshActionLabel} onClick={() => fetchPhotos(pageState.page, pageState.size)}>
          {t('common.refresh')}
        </ShopButton>
      </div>

      {permissionsError ? (
        <ShopAlert
          className="pet-gallery-management-page__alert"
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

      {galleryLoadError && gallerySnapshotLoaded ? (
        <ShopAlert
          className="pet-gallery-management-page__alert"
          type="warning"
          showIcon
          message={galleryLoadError}
          description={t('pages.petGalleryAdmin.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-pet-gallery-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={() => fetchPhotos(pageState.page, pageState.size)}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/products')}>{t('pages.adminDashboard.products')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {galleryLoadError && !gallerySnapshotLoaded ? (
        <div className="pet-gallery-management-page__error" data-admin-pet-gallery-load-recovery="true">
          <PageError
            title={t('pages.petGalleryAdmin.fetchFailed')}
            description={galleryLoadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void fetchPhotos(pageState.page, pageState.size); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'products', label: t('pages.adminDashboard.products'), onClick: () => navigate('/admin/products'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {showInitialGalleryLoading ? (
        <ShopCard
          className="pet-gallery-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderGallerySnapshot ? (
        <>
      <section className="pet-gallery-management-page__stats" aria-label={pageLabel}>
        <ShopCard>
          <ShopStatistic title={t('pages.petGalleryAdmin.visiblePhotos')} value={galleryStats.visiblePhotos} prefix={<CameraOutlined />} />
        </ShopCard>
        <ShopCard>
          <ShopStatistic title={t('pages.petGalleryAdmin.userUploads')} value={galleryStats.userUploads} prefix={<UserOutlined />} />
        </ShopCard>
        <ShopCard>
          <ShopStatistic title={t('pages.petGalleryAdmin.seedPhotos')} value={galleryStats.seedPhotos} />
        </ShopCard>
        <ShopCard>
          <ShopStatistic title={t('pages.petGalleryAdmin.recentUploads')} value={galleryStats.recentUploads} />
        </ShopCard>
      </section>

      <ShopCard className="pet-gallery-management-page__card">
        <ShopAlert
          type={galleryStats.largeFiles > 0 ? 'warning' : 'info'}
          showIcon
          icon={galleryStats.largeFiles > 0 ? <WarningOutlined /> : undefined}
          className="pet-gallery-management-page__notice"
          message={galleryStats.largeFiles > 0
            ? t('pages.petGalleryAdmin.largeFileNotice', { count: galleryStats.largeFiles })
            : t('pages.petGalleryAdmin.featureNotice', { count: galleryStats.visiblePhotos })}
        />
        <ShopSpace className="pet-gallery-management-page__filters" wrap>
          <ShopInput
            allowClear
            maxLength={120}
            prefix={<SearchOutlined />}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            disabled={galleryActionDisabled}
            placeholder={t('pages.petGalleryAdmin.keywordPlaceholder')}
            aria-label={keywordSearchLabel}
            title={keywordSearchLabel}
          />
          <ShopSelect
            value={statusFilter}
            onChange={(value) => setStatusFilter(value || 'ALL')}
            disabled={galleryActionDisabled}
            options={STATUS_OPTIONS.map((value) => ({ value, label: getStatusLabel(value) }))}
            ariaLabel={statusFilterLabel}
            title={statusFilterLabel} popupClassName="shop-mobile-popup-layer"
          />
          <ShopSelect
            value={sourceFilter}
            onChange={(value) => setSourceFilter(value || 'ALL')}
            disabled={galleryActionDisabled}
            options={SOURCE_OPTIONS.map((value) => ({ value, label: getSourceLabel(value) }))}
            ariaLabel={sourceFilterLabel}
            title={sourceFilterLabel} popupClassName="shop-mobile-popup-layer"
          />
          <ShopButton disabled={galleryActionDisabled} aria-label={resetFiltersActionLabel} title={resetFiltersActionLabel} onClick={() => { setKeyword(''); setStatusFilter('ALL'); setSourceFilter('ALL'); }}>
            {t('common.reset')}
          </ShopButton>
          {lastLoadedAt ? <Text type="secondary">{t('pages.petGalleryAdmin.loadedAt', { time: lastLoadedAt.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' }) })}</Text> : null}
        </ShopSpace>

        <Table<AdminPetGalleryPhoto>
          className="admin-shared-card-table"
          rowKey="id"
          columns={columns}
          dataSource={photos}
          loading={loading}
          pagination={{
            current: pageState.page,
            pageSize: pageState.size,
            total: pageState.total,
            showSizeChanger: true,
            pageSizeOptions: ['12', '24', '48'],
            showTotal: (total) => `${total} | ${pageState.totalPages ? `${pageState.page}/${pageState.totalPages}` : '0/0'}`,
            itemRender: galleryPaginationItemRender,
          }}
          onChange={handleTableChange}
          scroll={{ x: 1380 }}
          locale={{
            emptyText: (keyword.trim() || statusFilter !== 'ALL' || sourceFilter !== 'ALL') ? (
              <div className="pet-gallery-management-page__filteredEmpty">
                <Text strong>{t('common.filteredEmptyTitle')}</Text>
                <Text type="secondary">{t('common.filteredEmptyDescription')}</Text>
                <ShopButton
                  size="small"
                  onClick={() => {
                    setKeyword('');
                    setStatusFilter('ALL');
                    setSourceFilter('ALL');
                  }}
                >
                  {t('common.resetFilters')}
                </ShopButton>
              </div>
            ) : (
              <ShopEmpty description={t('pages.petGalleryAdmin.empty')} />
            ),
          }}
        />
      </ShopCard>
        </>
      ) : null}
    </div>
  );
};

export default PetGalleryManagement;
