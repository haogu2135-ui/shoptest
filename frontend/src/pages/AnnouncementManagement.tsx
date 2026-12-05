import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopDatePicker from '../components/ShopDatePicker';
import ShopSwitch from '../components/ShopSwitch';
import { ClockCircleOutlined, CopyOutlined, PlusOutlined, SearchOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import dayjs from 'dayjs';
import { adminApi } from '../api/admin';
import { createApiAbortController } from '../api';
import type { SiteAnnouncement, SiteAnnouncementAdminSummary } from '../types';
import { useLanguage } from '../i18n';
import { useDebounce } from '../hooks/useDebounce';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { isSafeAnnouncementLink } from '../utils/announcementLinks';
import { commercialAnnouncementRejectionReason } from '../utils/commercialAnnouncement';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { ANNOUNCEMENTS_DELETE_PERMISSION, ANNOUNCEMENTS_WRITE_PERMISSION } from '../utils/roles';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import message from '../components/ShopMessage';
import './AnnouncementManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;
const DEFAULT_PAGE_SIZE = 20;
const validateCommercialAnnouncementFields = (title: unknown, content: unknown, status: unknown, t: (key: string) => string) => {
  if (String(status || '').toUpperCase() !== 'ACTIVE') {
    return Promise.resolve();
  }
  const reason = commercialAnnouncementRejectionReason(
    typeof title === 'string' ? title : '',
    typeof content === 'string' ? content : '',
  );
  if (reason === 'empty') {
    return Promise.reject(new Error(t('pages.announcementAdmin.titleRequired')));
  }
  if (reason === 'placeholder') {
    return Promise.reject(new Error(t('pages.announcementAdmin.placeholderContentBlocked')));
  }
  return Promise.resolve();
};

type AnnouncementFormValues = Omit<SiteAnnouncement, 'id' | 'createdAt' | 'updatedAt' | 'startsAt' | 'endsAt'> & {
  startsAt?: string | dayjs.Dayjs | null;
  endsAt?: string | dayjs.Dayjs | null;
};

const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const normalizeDateValue = (value?: string | dayjs.Dayjs | null) => {
  if (!value) return undefined;
  if (dayjs.isDayjs(value)) return value.format('YYYY-MM-DDTHH:mm:ss');
  const trimmed = String(value || '').trim();
  return trimmed || undefined;
};

const parseDateValue = (value?: string) => {
  if (!value) return null;
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed : null;
};

type AnnouncementKpiFilter = 'active' | 'scheduled' | 'expired' | 'linked' | null;

const matchesAnnouncementKpiFilter = (announcement: SiteAnnouncement, filter: AnnouncementKpiFilter): boolean => {
  if (!filter) return true;
  const now = Date.now();
  const startsAtMs = announcement.startsAt ? Date.parse(announcement.startsAt) : Number.NaN;
  const endsAtMs = announcement.endsAt ? Date.parse(announcement.endsAt) : Number.NaN;
  const isActiveStatus = String(announcement.status || '').toUpperCase() === 'ACTIVE';
  const hasFutureStart = Number.isFinite(startsAtMs) && startsAtMs > now;
  const isExpired = Number.isFinite(endsAtMs) && endsAtMs < now;

  if (filter === 'active') return isActiveStatus && !hasFutureStart && !isExpired;
  if (filter === 'scheduled') return isActiveStatus && hasFutureStart;
  if (filter === 'expired') return isExpired;
  return Boolean(String(announcement.linkUrl || '').trim());
};

const AnnouncementManagement: React.FC = () => {
  const navigate = useNavigate();
  const [announcements, setAnnouncements] = useState<SiteAnnouncement[]>([]);
  const [summary, setSummary] = useState<SiteAnnouncementAdminSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [announcementLoadError, setAnnouncementLoadError] = useState<string | null>(null);
  const [announcementSnapshotLoaded, setAnnouncementSnapshotLoaded] = useState(false);
  const [summaryLoadError, setSummaryLoadError] = useState<string | null>(null);
  const [summarySnapshotLoaded, setSummarySnapshotLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebounce(keyword.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [kpiFilter, setKpiFilter] = useState<AnnouncementKpiFilter>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<number | null>(null);
  const [selectedAnnouncementIds, setSelectedAnnouncementIds] = useState<React.Key[]>([]);
  const [batchStatusUpdating, setBatchStatusUpdating] = useState<'ACTIVE' | 'INACTIVE' | null>(null);
  const [pageState, setPageState] = useState({
    page: 1,
    size: DEFAULT_PAGE_SIZE,
    total: 0,
    totalPages: 0,
    hasNext: false,
    hasPrevious: false,
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SiteAnnouncement | null>(null);
  const { hasPermission } = useAdminPermissions();
  const pageSizeRef = useRef(DEFAULT_PAGE_SIZE);
  const announcementsRequestSeqRef = useRef(0);
  const announcementsAbortRef = useRef<AbortController | null>(null);
  const summaryRequestSeqRef = useRef(0);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const mutationRef = useRef(false);
  const [mutationPending, setMutationPending] = useState(false);
  const [form] = Form.useForm<AnnouncementFormValues>();
  const watchedTitle = Form.useWatch('title', form);
  const watchedContent = Form.useWatch('content', form);
  const watchedLinkUrl = Form.useWatch('linkUrl', form);
  const watchedStatus = Form.useWatch('status', form);
  const { t, language } = useLanguage();
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const canWriteAnnouncements = hasPermission(ANNOUNCEMENTS_WRITE_PERMISSION);
  const canDeleteAnnouncements = hasPermission(ANNOUNCEMENTS_DELETE_PERMISSION);
  const announcementActionDisabled = loading
    || Boolean(announcementLoadError)
    || !announcementSnapshotLoaded
    || mutationPending;
  const announcementActionUnavailableMessage = announcementLoadError
    || (loading ? t('common.loading') : t('pages.announcementAdmin.fetchFailed'));

  const loadAnnouncements = useCallback(async (
    nextPage: number,
    nextSize: number,
    nextStatus = statusFilter,
    nextKeyword = debouncedKeyword,
  ) => {
    const requestSeq = announcementsRequestSeqRef.current + 1;
    announcementsRequestSeqRef.current = requestSeq;
    announcementsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    announcementsAbortRef.current = abortController;
    setLoading(true);
    try {
      const response = await adminApi.getAnnouncements({
        page: nextPage,
        size: nextSize,
        status: nextStatus,
        keyword: nextKeyword || undefined,
      }, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || announcementsRequestSeqRef.current !== requestSeq) return;
      setAnnouncementLoadError(null);
      setAnnouncements(response.data.items || []);
      const resolvedSize = response.data.size || nextSize;
      pageSizeRef.current = resolvedSize;
      setPageState({
        page: response.data.page || nextPage,
        size: resolvedSize,
        total: response.data.total || 0,
        totalPages: response.data.totalPages || 0,
        hasNext: Boolean(response.data.hasNext),
        hasPrevious: Boolean(response.data.hasPrevious),
      });
      setAnnouncementSnapshotLoaded(true);
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || announcementsRequestSeqRef.current !== requestSeq) return;
      const errorMessage = getApiErrorMessage(error, t('pages.announcementAdmin.fetchFailed'), language);
      setAnnouncementLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (announcementsAbortRef.current === abortController) announcementsAbortRef.current = null;
      if (mountedRef.current && announcementsRequestSeqRef.current === requestSeq) setLoading(false);
    }
  }, [debouncedKeyword, language, statusFilter, t]);

  const loadSummary = useCallback(async (
    nextStatus = statusFilter,
    nextKeyword = debouncedKeyword,
  ) => {
    const requestSeq = summaryRequestSeqRef.current + 1;
    summaryRequestSeqRef.current = requestSeq;
    summaryAbortRef.current?.abort();
    const abortController = createApiAbortController();
    summaryAbortRef.current = abortController;
    try {
      const response = await adminApi.getAnnouncementSummary({
        status: nextStatus,
        keyword: nextKeyword || undefined,
      }, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || summaryRequestSeqRef.current !== requestSeq) return;
      setSummaryLoadError(null);
      setSummary(response.data);
      setSummarySnapshotLoaded(true);
    } catch (error) {
      if (!mountedRef.current || abortController.signal.aborted || summaryRequestSeqRef.current !== requestSeq) return;
      reportNonBlockingError('AnnouncementManagement.loadSummary', error);
      setSummaryLoadError(getApiErrorMessage(error, t('pages.announcementAdmin.fetchFailed'), language));
    } finally {
      if (summaryAbortRef.current === abortController) summaryAbortRef.current = null;
    }
  }, [debouncedKeyword, language, statusFilter, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
    mountedRef.current = false;
    announcementsRequestSeqRef.current += 1;
    summaryRequestSeqRef.current += 1;
    announcementsAbortRef.current?.abort();
    summaryAbortRef.current?.abort();
    announcementsAbortRef.current = null;
    summaryAbortRef.current = null;
    mutationRef.current = false;
    };
  }, []);

  useEffect(() => {
    loadAnnouncements(1, pageSizeRef.current, statusFilter, debouncedKeyword);
    loadSummary(statusFilter, debouncedKeyword);
  }, [debouncedKeyword, loadAnnouncements, loadSummary, statusFilter]);

  const visibleAnnouncements = useMemo(
    () => announcements.filter((item) => matchesAnnouncementKpiFilter(item, kpiFilter)),
    [announcements, kpiFilter],
  );

  const toggleKpiFilter = (nextFilter: Exclude<AnnouncementKpiFilter, null>) => {
    setKpiFilter((prev) => (prev === nextFilter ? null : nextFilter));
  };

  const titleMaxChars = Math.max(1, summary?.titleMaxChars || 120);
  const contentMaxChars = Math.max(1, summary?.contentMaxChars || 500);
  const linkUrlMaxChars = Math.max(1, summary?.linkUrlMaxChars || 500);
  const maxActiveRows = Math.max(1, summary?.maxActiveRows || 10);
  const announcementStats = {
    active: summary?.activeAnnouncements || 0,
    scheduled: summary?.scheduledAnnouncements || 0,
    expired: summary?.expiredAnnouncements || 0,
    inactive: summary?.inactiveAnnouncements || 0,
    linked: summary?.linkedAnnouncements || 0,
  };
  const summaryCheckedAt = useMemo(() => {
    if (!summary?.checkedAt) return '';
    const checkedAt = new Date(summary.checkedAt);
    return Number.isFinite(checkedAt.getTime()) ? checkedAt.toLocaleString(dateLocale) : summary.checkedAt;
  }, [dateLocale, summary]);
  const getAnnouncementLabel = (announcement?: Pick<SiteAnnouncement, 'id' | 'title'> | null) => {
    const title = String(announcement?.title || '').trim();
    if (title) return title;
    return announcement?.id
      ? `${t('pages.announcementAdmin.announcement')} #${announcement.id}`
      : t('pages.announcementAdmin.addTitle');
  };
  const announcementPageLabel = t('pages.announcementAdmin.title');
  const announcementSearchRegionLabel = `${announcementPageLabel} - ${t('common.search')}`;
  const announcementSearchInputLabel = `${t('common.search')}: ${announcementPageLabel}`;
  const selectedStatusLabel = statusFilter === 'ACTIVE'
    ? t('pages.announcementAdmin.enable')
    : statusFilter === 'INACTIVE'
      ? t('pages.announcementAdmin.disable')
      : t('common.all');
  const announcementStatusFilterLabel = `${t('common.status')}: ${announcementPageLabel} - ${selectedStatusLabel}`;
  const addAnnouncementActionLabel = `${t('pages.announcementAdmin.add')}: ${announcementPageLabel}`;
  const editorTitle = editing ? t('pages.announcementAdmin.editTitle') : t('pages.announcementAdmin.addTitle');
  const editorTargetLabel = editing ? `${editorTitle}: ${getAnnouncementLabel(editing)}` : editorTitle;
  const titleFieldLabel = `${editorTargetLabel} - ${t('pages.announcementAdmin.titleField')}`;
  const contentFieldLabel = `${editorTargetLabel} - ${t('pages.announcementAdmin.contentField')}`;
  const linkUrlFieldLabel = `${editorTargetLabel} - ${t('pages.announcementAdmin.linkUrl')}`;
  const editorStatusFieldLabel = `${editorTargetLabel} - ${t('common.status')}`;
  const sortOrderFieldLabel = `${editorTargetLabel} - ${t('pages.announcementAdmin.sortOrder')}`;
  const startsAtFieldLabel = `${editorTargetLabel} - ${t('pages.announcementAdmin.startsAt')}`;
  const endsAtFieldLabel = `${editorTargetLabel} - ${t('pages.announcementAdmin.endsAt')}`;
  const saveEditorActionLabel = `${t('common.save')}: ${editorTargetLabel}`;
  const cancelEditorActionLabel = `${t('common.cancel')}: ${editorTargetLabel}`;

  const openEditor = (announcement?: SiteAnnouncement) => {
    if (!canWriteAnnouncements) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (announcementActionDisabled) {
      message.warning(announcementActionUnavailableMessage);
      return;
    }
    setEditing(announcement || null);
    form.resetFields();
    form.setFieldsValue({
      title: announcement?.title || '',
      content: announcement?.content || '',
      linkUrl: announcement?.linkUrl || '',
      status: announcement?.status || 'ACTIVE',
      sortOrder: announcement?.sortOrder ?? 0,
      startsAt: parseDateValue(announcement?.startsAt),
      endsAt: parseDateValue(announcement?.endsAt),
    });
    setModalOpen(true);
  };

  const duplicateAnnouncement = (announcement: SiteAnnouncement) => {
    if (!canWriteAnnouncements) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (announcementActionDisabled) {
      message.warning(announcementActionUnavailableMessage);
      return;
    }
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({
      title: announcement.title || '',
      content: announcement.content || '',
      linkUrl: announcement.linkUrl || '',
      status: announcement.status || 'ACTIVE',
      sortOrder: announcement.sortOrder ?? 0,
      startsAt: parseDateValue(announcement.startsAt),
      endsAt: parseDateValue(announcement.endsAt),
    });
    setModalOpen(true);
    message.info(t('pages.announcementAdmin.duplicateLoaded'));
  };

  const handleSave = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canWriteAnnouncements) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (announcementActionDisabled) {
      message.warning(announcementActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      setSaving(true);
      const payload: Partial<SiteAnnouncement> = {
        ...values,
        startsAt: normalizeDateValue(values.startsAt),
        endsAt: normalizeDateValue(values.endsAt),
      };
      if (editing?.id) {
        await adminApi.updateAnnouncement(editing.id, payload);
      } else {
        await adminApi.createAnnouncement(payload);
      }
      if (!mountedRef.current) return;
      message.success(t('pages.announcementAdmin.saved'));
      setModalOpen(false);
      if (mountedRef.current) await Promise.all([loadAnnouncements(pageState.page, pageState.size), loadSummary()]);
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.announcementAdmin.saveFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
        setMutationPending(false);
      }
    }
  };

  const toggleStatus = async (announcement: SiteAnnouncement, active: boolean) => {
    if (!mountedRef.current || mutationRef.current || !announcement.id) return;
    if (!canWriteAnnouncements) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (announcementActionDisabled) {
      message.warning(announcementActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    setStatusUpdatingId(announcement.id);
    try {
      if (typeof adminApi?.updateAnnouncementStatus === 'function') {
        await adminApi.updateAnnouncementStatus(announcement.id, active ? 'ACTIVE' : 'INACTIVE');
      } else {
        await adminApi.updateAnnouncement(announcement.id, {
          ...announcement,
          status: active ? 'ACTIVE' : 'INACTIVE',
        });
      }
      if (!mountedRef.current) return;
      message.success(active ? t('pages.announcementAdmin.enabled') : t('pages.announcementAdmin.disabled'));
      if (mountedRef.current) await Promise.all([loadAnnouncements(pageState.page, pageState.size), loadSummary()]);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.announcementAdmin.statusUpdateFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setStatusUpdatingId(null);
        setMutationPending(false);
      }
    }
  };

  const handleBatchStatus = async (status: 'ACTIVE' | 'INACTIVE') => {
    const ids = selectedAnnouncementIds
      .map((item) => Number(item))
      .filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!mountedRef.current || mutationRef.current || ids.length === 0 || typeof adminApi?.batchUpdateAnnouncementStatus !== 'function') return;
    if (!canWriteAnnouncements) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (announcementActionDisabled) {
      message.warning(announcementActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    setBatchStatusUpdating(status);
    try {
      const response = await adminApi.batchUpdateAnnouncementStatus(ids, status);
      if (!mountedRef.current) return;
      const updated = Number(response?.data?.updated ?? ids.length);
      const requested = Number(response?.data?.requested ?? ids.length);
      message.success(t('pages.announcementAdmin.batchStatusResult', { updated, requested }));
      setSelectedAnnouncementIds([]);
      if (mountedRef.current) await Promise.all([loadAnnouncements(pageState.page, pageState.size), loadSummary()]);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.announcementAdmin.statusUpdateFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setBatchStatusUpdating(null);
        setMutationPending(false);
      }
    }
  };

  const closeEditor = () => {
    if (saving || mutationRef.current) return;
    setModalOpen(false);
    setEditing(null);
    form.resetFields();
  };

  const deleteAnnouncement = async (id?: number) => {
    if (!mountedRef.current || mutationRef.current || !id) return;
    if (!canDeleteAnnouncements) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (announcementActionDisabled) {
      message.warning(announcementActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      await adminApi.deleteAnnouncement(id);
      if (!mountedRef.current) return;
      message.success(t('pages.announcementAdmin.deleted'));
      const nextPage = announcements.length <= 1 && pageState.page > 1
        ? pageState.page - 1
        : pageState.page;
      if (mountedRef.current) await Promise.all([loadAnnouncements(nextPage, pageState.size), loadSummary()]);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.announcementAdmin.deleteFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setMutationPending(false);
    }
  };

  const showInitialAnnouncementLoading = loading && !announcementSnapshotLoaded;
  const announcementSnapshotUnavailable = Boolean(announcementLoadError) && !announcementSnapshotLoaded;
  const canRenderAnnouncementSnapshot = !showInitialAnnouncementLoading && !announcementSnapshotUnavailable;
  const canRenderAnnouncementSummary = canRenderAnnouncementSnapshot && summarySnapshotLoaded;

  return (
    <div className="announcement-management">
      <div className="announcement-management__hero">
        <div>
          <Text className="announcement-management__eyebrow">{t('pages.announcementAdmin.eyebrow')}</Text>
          <Title level={2}>{t('pages.announcementAdmin.title')}</Title>
          <Text type="secondary">{t('pages.announcementAdmin.description')}</Text>
          {summarySnapshotLoaded ? (
            <Text type="secondary" className="announcement-management__limitHint">
              {t('pages.announcementAdmin.limitHint', { count: maxActiveRows })}{summaryCheckedAt ? t('pages.announcementAdmin.checkedAt', { time: summaryCheckedAt }) : ''}
            </Text>
          ) : null}
        </div>
        {canWriteAnnouncements ? (
          <ShopButton type="primary" icon={<PlusOutlined />} disabled={announcementActionDisabled} aria-label={addAnnouncementActionLabel} title={addAnnouncementActionLabel} onClick={() => openEditor()}>
            {t('pages.announcementAdmin.add')}
          </ShopButton>
        ) : null}
      </div>

      {announcementLoadError && announcementSnapshotLoaded ? (
        <ShopAlert
          className="announcement-management__alert"
          type="warning"
          showIcon
          message={announcementLoadError}
          description={t('pages.announcementAdmin.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-announcements-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={() => loadAnnouncements(pageState.page, pageState.size)}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/support')}>{t('adminLayout.support')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {announcementLoadError && !announcementSnapshotLoaded ? (
        <div className="announcement-management__error" data-admin-announcements-load-recovery="true">
          <PageError
            title={t('pages.announcementAdmin.fetchFailed')}
            description={announcementLoadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void loadAnnouncements(pageState.page, pageState.size); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
              { key: 'support', label: t('adminLayout.support'), onClick: () => navigate('/admin/support'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {summaryLoadError ? (
        <ShopAlert
          className="announcement-management__alert"
          type="warning"
          showIcon
          message={summaryLoadError}
          description={summarySnapshotLoaded ? t('pages.announcementAdmin.summaryStaleDataWarning') : undefined}
          action={(
            <ShopButton size="small" onClick={() => loadSummary()}>
              {t('common.retry')}
            </ShopButton>
          )}
        />
      ) : null}

      {showInitialAnnouncementLoading ? (
        <ShopCard
          className="announcement-management__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderAnnouncementSummary ? (
        <section className="announcement-management__stats" aria-label={t('pages.announcementAdmin.statsLabel')}>
          <button
            type="button"
            className={`announcement-management__statBtn${kpiFilter === 'active' ? ' is-active' : ''}`}
            aria-pressed={kpiFilter === 'active'}
            onClick={() => toggleKpiFilter('active')}
          >
            <ThunderboltOutlined />
            <strong>{announcementStats.active}</strong>
            <span>{t('pages.announcementAdmin.active')}</span>
          </button>
          <button
            type="button"
            className={`announcement-management__statBtn${kpiFilter === 'scheduled' ? ' is-active' : ''}`}
            aria-pressed={kpiFilter === 'scheduled'}
            onClick={() => toggleKpiFilter('scheduled')}
          >
            <ClockCircleOutlined />
            <strong>{announcementStats.scheduled}</strong>
            <span>{t('pages.announcementAdmin.scheduled')}</span>
          </button>
          <button
            type="button"
            className={`announcement-management__statBtn${kpiFilter === 'expired' ? ' is-active' : ''}`}
            aria-pressed={kpiFilter === 'expired'}
            onClick={() => toggleKpiFilter('expired')}
          >
            <ShopIcon path={SI.sound} />
            <strong>{announcementStats.expired}</strong>
            <span>{t('pages.announcementAdmin.expired')}</span>
          </button>
          <button
            type="button"
            className={`announcement-management__statBtn${kpiFilter === 'linked' ? ' is-active' : ''}`}
            aria-pressed={kpiFilter === 'linked'}
            onClick={() => toggleKpiFilter('linked')}
          >
            <ShopIcon path={SI.link}  />
            <strong>{announcementStats.linked}</strong>
            <span>{t('pages.announcementAdmin.linked')}</span>
          </button>
        </section>
      ) : null}

      {canRenderAnnouncementSnapshot ? (
        <ShopCard className="announcement-management__card">
        <ShopSpace className="announcement-management__toolbar" wrap role="search" aria-label={announcementSearchRegionLabel} title={announcementSearchRegionLabel}>
          <ShopInput
            allowClear
            maxLength={120}
            prefix={<SearchOutlined />}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            disabled={announcementActionDisabled}
            placeholder={t('common.search')}
            aria-label={announcementSearchInputLabel}
            title={announcementSearchInputLabel}
            className="announcement-management__keywordInput"
          />
          <ShopSelect
            allowClear
            value={statusFilter}
            onChange={(value) => setStatusFilter(value || undefined)}
            disabled={announcementActionDisabled}
            placeholder={t('common.status')}
            ariaLabel={announcementStatusFilterLabel}
            title={announcementStatusFilterLabel}
            className="announcement-management__statusFilter" popupClassName="shop-mobile-popup-layer"
            options={[
              { value: 'ACTIVE', label: t('pages.announcementAdmin.enable') },
              { value: 'INACTIVE', label: t('pages.announcementAdmin.disable') },
            ]}
          />
          {canWriteAnnouncements ? (
            <>
              <ShopPopconfirm
                rootClassName="shop-mobile-popup-layer"
                title={t('pages.announcementAdmin.batchEnableConfirm', { count: selectedAnnouncementIds.length })}
                onConfirm={() => { void handleBatchStatus('ACTIVE'); }}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                disabled={announcementActionDisabled || selectedAnnouncementIds.length === 0 || Boolean(batchStatusUpdating)}
              >
                <ShopButton
                  size="small"
                  data-testid="announcement-batch-enable"
                  loading={batchStatusUpdating === 'ACTIVE'}
                  disabled={announcementActionDisabled || selectedAnnouncementIds.length === 0 || Boolean(batchStatusUpdating)}
                >
                  {t('pages.announcementAdmin.batchEnable')}
                </ShopButton>
              </ShopPopconfirm>
              <ShopPopconfirm
                rootClassName="shop-mobile-popup-layer"
                title={t('pages.announcementAdmin.batchDisableConfirm', { count: selectedAnnouncementIds.length })}
                onConfirm={() => { void handleBatchStatus('INACTIVE'); }}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                disabled={announcementActionDisabled || selectedAnnouncementIds.length === 0 || Boolean(batchStatusUpdating)}
                okButtonProps={{ danger: true }}
              >
                <ShopButton
                  size="small"
                  danger
                  data-testid="announcement-batch-disable"
                  loading={batchStatusUpdating === 'INACTIVE'}
                  disabled={announcementActionDisabled || selectedAnnouncementIds.length === 0 || Boolean(batchStatusUpdating)}
                >
                  {t('pages.announcementAdmin.batchDisable')}
                </ShopButton>
              </ShopPopconfirm>
            </>
          ) : null}
        </ShopSpace>
        <Table<SiteAnnouncement>
          className="admin-shared-card-table"
          rowKey={(record) => String(record.id)}
          rowSelection={canWriteAnnouncements ? {
            selectedRowKeys: selectedAnnouncementIds,
            onChange: setSelectedAnnouncementIds,
          } : undefined}
          dataSource={visibleAnnouncements}
          loading={loading}
          locale={{
            emptyText: (keyword.trim() || statusFilter || kpiFilter) ? (
              <div className="announcement-management__filteredEmpty">
                <Text strong>{t('common.filteredEmptyTitle')}</Text>
                <Text type="secondary">{t('common.filteredEmptyDescription')}</Text>
                <ShopButton
                  size="small"
                  onClick={() => {
                    setKeyword('');
                    setStatusFilter(undefined);
                    setKpiFilter(null);
                  }}
                >
                  {t('common.resetFilters')}
                </ShopButton>
              </div>
            ) : undefined,
          }}
          pagination={{
            current: pageState.page,
            pageSize: pageState.size,
            total: kpiFilter ? visibleAnnouncements.length : pageState.total,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (total) => `${t('common.total')}: ${total}${!kpiFilter && pageState.totalPages ? ` | ${pageState.page}/${pageState.totalPages}` : ''}`,
            onChange: (page, pageSize) => loadAnnouncements(page, pageSize),
          }}
          scroll={{ x: 920 }}
          columns={[
            {
              title: t('pages.announcementAdmin.announcement'),
              dataIndex: 'title',
              onCell: () => ({ 'data-label': t('pages.announcementAdmin.announcement') } as React.TdHTMLAttributes<HTMLElement>),
              render: (_, record) => (
                <ShopSpace direction="vertical" size={2}>
                  <Text strong>{record.title}</Text>
                  <Text type="secondary" ellipsis className="announcement-management__contentPreview">{record.content}</Text>
                  {record.linkUrl ? <Text copyable type="secondary">{record.linkUrl}</Text> : null}
                </ShopSpace>
              ),
            },
            {
              title: t('common.status'),
              dataIndex: 'status',
              width: 110,
              onCell: () => ({ 'data-label': t('common.status') } as React.TdHTMLAttributes<HTMLElement>),
              render: (status: string, record) => {
                const announcementTitle = getAnnouncementLabel(record);
                const statusActionLabel = `${status === 'ACTIVE' ? t('pages.announcementAdmin.disable') : t('pages.announcementAdmin.enable')}: ${announcementTitle}`;
                return (
                  <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                    title={statusActionLabel}
                    description={announcementTitle}
                    onConfirm={() => toggleStatus(record, status !== 'ACTIVE')}
                    disabled={!canWriteAnnouncements || announcementActionDisabled || statusUpdatingId === record.id}
                    okText={t('common.confirm')}
                    cancelText={t('common.cancel')}
                    okButtonProps={{ danger: status === 'ACTIVE', disabled: announcementActionDisabled, 'aria-label': statusActionLabel, title: statusActionLabel }}
                    cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${statusActionLabel}`, title: `${t('common.cancel')}: ${statusActionLabel}` }}
                  >
                    <ShopSwitch
                      checked={status === 'ACTIVE'}
                      checkedChildren={t('pages.announcementAdmin.enable')}
                      unCheckedChildren={t('pages.announcementAdmin.disable')}
                      aria-label={statusActionLabel}
                      title={statusActionLabel}
                      loading={statusUpdatingId === record.id}
                      disabled={!canWriteAnnouncements || announcementActionDisabled || statusUpdatingId === record.id}
                    />
                  </ShopPopconfirm>
                );
              },
            },
            {
              title: t('pages.announcementAdmin.sortOrder'),
              dataIndex: 'sortOrder',
              width: 90,
              onCell: () => ({ 'data-label': t('pages.announcementAdmin.sortOrder') } as React.TdHTMLAttributes<HTMLElement>),
              render: (value?: number) => <ShopTag>{value ?? 0}</ShopTag>,
            },
            {
              title: t('pages.announcementAdmin.activeWindow'),
              width: 240,
              onCell: () => ({ 'data-label': t('pages.announcementAdmin.activeWindow') } as React.TdHTMLAttributes<HTMLElement>),
              render: (_, record) => (
                <ShopSpace direction="vertical" size={0}>
                  <Text type="secondary">{t('pages.announcementAdmin.startsAt')}: {formatSafeDateTime(record.startsAt, dateLocale, t('pages.announcementAdmin.immediately'))}</Text>
                  <Text type="secondary">{t('pages.announcementAdmin.endsAt')}: {formatSafeDateTime(record.endsAt, dateLocale, t('pages.announcementAdmin.longTerm'))}</Text>
                </ShopSpace>
              ),
            },
            {
              title: t('common.actions'),
              width: 230,
              onCell: () => ({ 'data-label': t('common.actions') } as React.TdHTMLAttributes<HTMLElement>),
              render: (_, record) => {
                const announcementTitle = getAnnouncementLabel(record);
                const editActionLabel = `${t('common.edit')}: ${announcementTitle}`;
                const duplicateActionLabel = `${t('pages.announcementAdmin.duplicateAnnouncement')}: ${announcementTitle}`;
                const deleteActionLabel = `${t('common.delete')}: ${announcementTitle}`;
                return (
                  <ShopSpace wrap>
                    {canWriteAnnouncements ? <ShopButton size="small" disabled={announcementActionDisabled} aria-label={editActionLabel} title={editActionLabel} onClick={() => openEditor(record)}>{t('common.edit')}</ShopButton> : null}
                    {canWriteAnnouncements ? <ShopButton size="small" icon={<CopyOutlined />} disabled={announcementActionDisabled} aria-label={duplicateActionLabel} title={duplicateActionLabel} onClick={() => duplicateAnnouncement(record)}>{t('pages.announcementAdmin.duplicateAnnouncement')}</ShopButton> : null}
                    {canDeleteAnnouncements ? (
                      <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                        title={t('pages.announcementAdmin.deleteConfirm')}
                        description={announcementTitle}
                        onConfirm={() => deleteAnnouncement(record.id)}
                        disabled={announcementActionDisabled}
                        okText={t('common.confirm')}
                        cancelText={t('common.cancel')}
                        okButtonProps={{ danger: true, disabled: announcementActionDisabled, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
                      >
                        <ShopButton size="small" danger disabled={announcementActionDisabled} aria-label={deleteActionLabel} title={deleteActionLabel}>{t('common.delete')}</ShopButton>
                      </ShopPopconfirm>
                    ) : null}
                  </ShopSpace>
                );
              },
            },
          ]}
        />
      </ShopCard>
      ) : null}

      <ShopModal
        title={editorTitle}
        open={modalOpen}
        onClose={closeEditor}
        onOk={handleSave}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: announcementActionDisabled, 'aria-label': saveEditorActionLabel, title: saveEditorActionLabel }}
        cancelButtonProps={{ 'aria-label': cancelEditorActionLabel, title: cancelEditorActionLabel }}
        confirmLoading={saving}
        width={720}
        className="profile-mobile-safe-modal announcement-management-page__editorModal"
      >
        <div className="announcement-management__livePreview" aria-live="polite">
          <span className="announcement-management__livePreviewLabel">{t('pages.announcementAdmin.livePreviewTitle')}</span>
          <div className={`announcement-management__livePreviewBar${String(watchedStatus || 'ACTIVE').toUpperCase() !== 'ACTIVE' ? ' is-inactive' : ''}`}>
            <ShopIcon path={SI.sound} aria-hidden="true" />
            <span className="announcement-management__livePreviewTitle">
              {String(watchedTitle || '').trim() || t('pages.announcementAdmin.titlePlaceholder')}
            </span>
            <span>
              {String(watchedContent || '').trim() || t('pages.announcementAdmin.contentPlaceholder')}
            </span>
            {String(watchedLinkUrl || '').trim() ? (
              <span className="announcement-management__livePreviewLink">
                <ShopIcon path={SI.link} aria-hidden="true" /> {String(watchedLinkUrl).trim()}
              </span>
            ) : null}
          </div>
        </div>
        <Form form={form} layout="vertical">
          <Form.Item
            name="title"
            label={t('pages.announcementAdmin.titleField')}
            dependencies={['content', 'status']}
            rules={[
              { required: true, message: t('pages.announcementAdmin.titleRequired') },
              { max: titleMaxChars, message: t('pages.announcementAdmin.titleTooLong', { count: titleMaxChars }) },
              {
                validator: async (_, value) => validateCommercialAnnouncementFields(value, form.getFieldValue('content'), form.getFieldValue('status'), t),
              },
            ]}
          >
            <ShopInput maxLength={titleMaxChars} showCount placeholder={t('pages.announcementAdmin.titlePlaceholder')} aria-label={titleFieldLabel} title={titleFieldLabel} />
          </Form.Item>
          <Form.Item
            name="content"
            label={t('pages.announcementAdmin.contentField')}
            dependencies={['title', 'status']}
            rules={[
              { required: true, message: t('pages.announcementAdmin.contentRequired') },
              { max: contentMaxChars, message: t('pages.announcementAdmin.contentTooLong', { count: contentMaxChars }) },
              {
                validator: async (_, value) => validateCommercialAnnouncementFields(form.getFieldValue('title'), value, form.getFieldValue('status'), t),
              },
            ]}
          >
            <ShopTextArea rows={4} maxLength={contentMaxChars} showCount placeholder={t('pages.announcementAdmin.contentPlaceholder')} aria-label={contentFieldLabel} title={contentFieldLabel} />
          </Form.Item>
          <Form.Item
            name="linkUrl"
            label={t('pages.announcementAdmin.linkUrl')}
            rules={[
              { max: linkUrlMaxChars, message: t('pages.announcementAdmin.linkTooLong', { count: linkUrlMaxChars }) },
              {
                validator: (_, value) => isSafeAnnouncementLink(value)
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('pages.announcementAdmin.linkInvalid'))),
              },
            ]}
          >
            <ShopInput maxLength={linkUrlMaxChars} showCount placeholder={t('pages.announcementAdmin.linkPlaceholder')} aria-label={linkUrlFieldLabel} title={linkUrlFieldLabel} />
          </Form.Item>
          <ShopSpace size="large" wrap>
            <Form.Item name="status" label={t('common.status')} className="announcement-management__statusField">
              <ShopSelect
                ariaLabel={editorStatusFieldLabel}
                title={editorStatusFieldLabel} popupClassName="shop-mobile-popup-layer"
                options={[
                  { value: 'ACTIVE', label: t('pages.announcementAdmin.enable') },
                  { value: 'INACTIVE', label: t('pages.announcementAdmin.disable') },
                ]}
              />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('pages.announcementAdmin.sortOrder')} className="announcement-management__sortField">
              <ShopInputNumber min={0} max={9999} aria-label={sortOrderFieldLabel} title={sortOrderFieldLabel} />
            </Form.Item>
          </ShopSpace>
          <ShopSpace size="large" wrap>
            <Form.Item name="startsAt" label={t('pages.announcementAdmin.startsAt')} extra={t('pages.announcementAdmin.startsAtExtra')}>
              <ShopDatePicker
                showTime
                className="announcement-management__datePicker"
                ariaLabel={startsAtFieldLabel}
                title={startsAtFieldLabel}
              />
            </Form.Item>
            <Form.Item
              name="endsAt"
              label={t('pages.announcementAdmin.endsAt')}
              extra={t('pages.announcementAdmin.endsAtExtra')}
              dependencies={['startsAt']}
              rules={[
                {
                  validator: (_, value) => {
                    const startsAt = form.getFieldValue('startsAt');
                    if (!value || !startsAt || !dayjs.isDayjs(value) || !dayjs.isDayjs(startsAt)) {
                      return Promise.resolve();
                    }
                    return value.isAfter(startsAt)
                      ? Promise.resolve()
                      : Promise.reject(new Error(t('pages.announcementAdmin.endsAfterStarts')));
                  },
                },
              ]}
            >
              <ShopDatePicker
                showTime
                className="announcement-management__datePicker"
                ariaLabel={endsAtFieldLabel}
                title={endsAtFieldLabel}
              />
            </Form.Item>
          </ShopSpace>
        </Form>
      </ShopModal>
    </div>
  );
};

export default AnnouncementManagement;
