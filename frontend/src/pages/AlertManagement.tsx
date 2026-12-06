import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table } from 'antd';
import ShopInput from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopInputNumber from '../components/ShopInputNumber';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type { AdminEmailDeliveryDetail, AdminEmailDeliveryItem, AdminEmailDeliverySummary, SystemAlert, SystemAlertSummary } from '../types';
import { useLanguage } from '../i18n';
import { useDebounce } from '../hooks/useDebounce';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { labelTableSelectionCheckbox } from '../utils/tableSelectionAccessibility';
import { handleRovingTablistKeyDown } from '../utils/tablistKeyboard';
import {
  ALERTS_ACKNOWLEDGE_PERMISSION,
  ALERTS_PURGE_PERMISSION,
  ALERTS_RESOLVE_PERMISSION,
  ALERTS_SELF_CHECK_PERMISSION,
} from '../utils/roles';
import ShopButton from '../components/ShopButton';
import ShopModal from '../components/ShopModal';
import ShopSkeleton from '../components/ShopSkeleton';
import ShopEmpty from '../components/ShopEmpty';
import ShopStatistic from '../components/ShopStatistic';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import './AlertManagement.css';

const Text = ShopTypography.Text;
const Title = ShopTypography.Title;

const severityColor = (severity: string) => {
  if (severity === 'CRITICAL') return 'magenta';
  if (severity === 'ERROR') return 'red';
  if (severity === 'WARNING') return 'gold';
  return 'blue';
};

const statusColor = (status: string) => {
  if (status === 'OPEN') return 'red';
  if (status === 'ACKNOWLEDGED') return 'gold';
  return 'green';
};

const statusOptions = ['ALL', 'OPEN', 'ACKNOWLEDGED', 'RESOLVED'];
const EMAIL_DELIVERY_PAGE_SIZE = 15;
const EMAIL_DELIVERY_PURGE_DAYS = 30;
const KNOWN_EMAIL_TEMPLATE_TYPES = ['ORDER_STATUS', 'BACK_IN_STOCK', 'ABANDONED_CART', 'GENERAL'] as const;
type AlertAdminTab = 'alerts' | 'emailDeliveries';
type EmailDeliveryStatusFilter = 'ALL' | 'PENDING_RETRY' | 'RETRYING' | 'FAILED' | 'SENT';
const ALERT_ADMIN_TABS: AlertAdminTab[] = ['alerts', 'emailDeliveries'];
const getAlertTabId = (tab: AlertAdminTab) => `alert-admin-tab-${tab}`;
const getAlertPanelId = (tab: AlertAdminTab) => `alert-admin-panel-${tab}`;

const emailDeliveryStatusColor = (status: string) => {
  if (status === 'FAILED') return 'red';
  if (status === 'PENDING_RETRY') return 'gold';
  if (status === 'RETRYING') return 'processing';
  if (status === 'SENT') return 'green';
  return 'default';
};

const emailDeliveryCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

const AlertManagement: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const [activeTab, setActiveTab] = useState<AlertAdminTab>('alerts');
  const [alerts, setAlerts] = useState<SystemAlert[]>([]);
  const [summary, setSummary] = useState<SystemAlertSummary | null>(null);
  const [status, setStatus] = useState('ALL');
  const [severity, setSeverity] = useState('ALL');
  const [category, setCategory] = useState('');
  const debouncedCategory = useDebounce(category, 300);
  const categoryRef = useRef(category);
  categoryRef.current = category;
  const [selectedAlertIds, setSelectedAlertIds] = useState<number[]>([]);
  const [retentionDays, setRetentionDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const {
    loaded: permissionsLoaded,
    error: permissionsError,
    hasPermission,
    reloadPermissions,
  } = useAdminPermissions();
  const [emailDeliveries, setEmailDeliveries] = useState<AdminEmailDeliveryItem[]>([]);
  const [emailDeliverySummary, setEmailDeliverySummary] = useState<AdminEmailDeliverySummary | null>(null);
  const [emailDeliveryStatus, setEmailDeliveryStatus] = useState<EmailDeliveryStatusFilter>('ALL');
  const [emailDeliveryTemplateType, setEmailDeliveryTemplateType] = useState<string>('ALL');
  const [selectedEmailIds, setSelectedEmailIds] = useState<number[]>([]);
  const [emailDeliveryPage, setEmailDeliveryPage] = useState({ page: 1, size: EMAIL_DELIVERY_PAGE_SIZE, total: 0 });
  const [emailDeliveryLoading, setEmailDeliveryLoading] = useState(false);
  const [emailDeliveryError, setEmailDeliveryError] = useState<string | null>(null);
  const [emailDetailOpen, setEmailDetailOpen] = useState(false);
  const [emailDetailTargetId, setEmailDetailTargetId] = useState<number | null>(null);
  const [emailDetail, setEmailDetail] = useState<AdminEmailDeliveryDetail | null>(null);
  const [emailDetailLoading, setEmailDetailLoading] = useState(false);
  const [emailDetailError, setEmailDetailError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const dataAbortRef = useRef<AbortController | null>(null);
  const emailDeliveriesAbortRef = useRef<AbortController | null>(null);
  const emailDetailAbortRef = useRef<AbortController | null>(null);
  const emailDetailSeqRef = useRef(0);
  const actingRef = useRef<string | null>(null);
  const formatTime = useCallback((value?: string) => value ? new Date(value).toLocaleString(dateLocale) : '-', [dateLocale]);
  const canReadAlerts = !permissionsError && hasPermission('alerts');
  const canPurgeResolved = !permissionsError && hasPermission(ALERTS_PURGE_PERMISSION);
  const canRunSelfCheck = !permissionsError && hasPermission(ALERTS_SELF_CHECK_PERMISSION);
  const canAcknowledgeAlerts = !permissionsError && hasPermission(ALERTS_ACKNOWLEDGE_PERMISSION);
  const canResolveAlerts = !permissionsError && hasPermission(ALERTS_RESOLVE_PERMISSION);
  const alertActionDisabled = loading || Boolean(loadError) || !summary;
  const alertSeverityLabels = useMemo(() => ({
    ALL: t('pages.alertAdmin.severityValues.ALL'),
    CRITICAL: t('pages.alertAdmin.severityValues.CRITICAL'),
    ERROR: t('pages.alertAdmin.severityValues.ERROR'),
    WARNING: t('pages.alertAdmin.severityValues.WARNING'),
    INFO: t('pages.alertAdmin.severityValues.INFO'),
  }), [t]);
  const alertStatusLabels = useMemo(() => ({
    ALL: t('pages.alertAdmin.statusValues.ALL'),
    OPEN: t('pages.alertAdmin.statusValues.OPEN'),
    ACKNOWLEDGED: t('pages.alertAdmin.statusValues.ACKNOWLEDGED'),
    RESOLVED: t('pages.alertAdmin.statusValues.RESOLVED'),
  }), [t]);
  const alertCategoryLabels = useMemo(() => ({
    APPLICATION: t('pages.alertAdmin.categoryValues.APPLICATION'),
    DATABASE: t('pages.alertAdmin.categoryValues.DATABASE'),
    REDIS: t('pages.alertAdmin.categoryValues.REDIS'),
    NETWORK: t('pages.alertAdmin.categoryValues.NETWORK'),
    IO: t('pages.alertAdmin.categoryValues.IO'),
    NULL_POINTER: t('pages.alertAdmin.categoryValues.NULL_POINTER'),
    UPLOAD: t('pages.alertAdmin.categoryValues.UPLOAD'),
    JVM: t('pages.alertAdmin.categoryValues.JVM'),
    DISK: t('pages.alertAdmin.categoryValues.DISK'),
    LOGGING: t('pages.alertAdmin.categoryValues.LOGGING'),
    CONFIG_CENTER: t('pages.alertAdmin.categoryValues.CONFIG_CENTER'),
    CIRCUIT_BREAKER: t('pages.alertAdmin.categoryValues.CIRCUIT_BREAKER'),
    RATE_LIMIT: t('pages.alertAdmin.categoryValues.RATE_LIMIT'),
    SECURITY: t('pages.alertAdmin.categoryValues.SECURITY'),
  }), [t]);
  const alertSourceLabels = useMemo(() => ({
    EXCEPTION: t('pages.alertAdmin.sourceValues.EXCEPTION'),
    SELF_CHECK: t('pages.alertAdmin.sourceValues.SELF_CHECK'),
  }), [t]);
  const alertDisplayLabel = useCallback((alert: Pick<SystemAlert, 'id' | 'title' | 'fingerprint'>) => (
    [alert.title, alert.fingerprint].map((value) => String(value || '').trim()).find(Boolean) || `#${alert.id}`
  ), []);

  const applyStatusFilter = useCallback((nextStatus: string) => {
    setStatus(nextStatus);
    setSelectedAlertIds([]);
  }, []);

  const loadData = useCallback(async () => {
    if (!mountedRef.current) return;
    dataAbortRef.current?.abort();
    if (!permissionsLoaded) {
      return;
    }
    if (!canReadAlerts) {
      setAlerts([]);
      setSummary(null);
      setLoadError(null);
      setSelectedAlertIds([]);
      setLoading(false);
      return;
    }
    const abortController = createApiAbortController();
    dataAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && dataAbortRef.current === abortController
      && !abortController.signal.aborted;
    setLoading(true);
    try {
      setLoadError(null);
      const [alertsResult, summaryResult] = await Promise.allSettled([
        adminApi.getAlerts({
          status: status === 'ALL' ? undefined : status,
          severity: severity === 'ALL' ? undefined : severity,
          category: categoryRef.current.trim() || undefined,
          limit: 300,
        }, { signal: abortController.signal }),
        adminApi.getAlertSummary({ signal: abortController.signal }),
      ]);
      if (!isCurrentRequest()) return;
      if (alertsResult.status === 'rejected') {
        throw alertsResult.reason;
      }
      const alertResponse = alertsResult.value;
      setAlerts(alertResponse.data);
      if (summaryResult.status === 'fulfilled') {
        setSummary(summaryResult.value.data);
        setLoadError(null);
      } else {
        reportNonBlockingError('AlertManagement.fetchSummary', summaryResult.reason);
        setSummary(null);
        setLoadError(getApiErrorMessage(summaryResult.reason, t('pages.alertAdmin.loadFailed'), language));
      }
      const availableAlertIds = new Set<number>();
      for (const alert of alertResponse.data) availableAlertIds.add(alert.id);
      setSelectedAlertIds((ids) => ids.filter((id) => availableAlertIds.has(id)));
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.alertAdmin.loadFailed'), language);
      setLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (dataAbortRef.current === abortController) {
        dataAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLoading(false);
      }
    }
  }, [canReadAlerts, language, permissionsLoaded, severity, status, t]);

  const loadEmailDeliveries = useCallback(async (
    page = 1,
    nextStatus: EmailDeliveryStatusFilter = emailDeliveryStatus,
    nextTemplateType: string = emailDeliveryTemplateType,
  ) => {
    if (!mountedRef.current) return;
    emailDeliveriesAbortRef.current?.abort();
    if (!permissionsLoaded || !canReadAlerts) {
      setEmailDeliveries([]);
      setEmailDeliverySummary(null);
      setEmailDeliveryError(null);
      setSelectedEmailIds([]);
      setEmailDeliveryLoading(false);
      return;
    }
    const abortController = createApiAbortController();
    emailDeliveriesAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && emailDeliveriesAbortRef.current === abortController
      && !abortController.signal.aborted;
    setEmailDeliveryLoading(true);
    try {
      setEmailDeliveryError(null);
      const response = await adminApi.getEmailDeliveries({
        status: nextStatus === 'ALL' ? undefined : nextStatus,
        ...(nextTemplateType !== 'ALL' ? { templateType: nextTemplateType } : {}),
        page: Math.max(0, page - 1),
        size: EMAIL_DELIVERY_PAGE_SIZE,
      }, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      const data = response.data;
      const items = Array.isArray(data?.items) ? data.items : [];
      setEmailDeliveries(items);
      setEmailDeliverySummary(data?.summary || null);
      setEmailDeliveryPage({
        page: (data?.page ?? Math.max(0, page - 1)) + 1,
        size: data?.size || EMAIL_DELIVERY_PAGE_SIZE,
        total: data?.total || 0,
      });
      const eligibleIds = new Set<number>();
      for (const item of items) {
        if (item.status !== 'SENT' && item.status !== 'RETRYING') {
          eligibleIds.add(item.id);
        }
      }
      setSelectedEmailIds((ids) => ids.filter((id) => eligibleIds.has(id)));
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.alertAdmin.emailDeliveriesLoadFailed'), language);
      setEmailDeliveryError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (emailDeliveriesAbortRef.current === abortController) {
        emailDeliveriesAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setEmailDeliveryLoading(false);
      }
    }
  }, [canReadAlerts, emailDeliveryStatus, emailDeliveryTemplateType, language, permissionsLoaded, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      dataAbortRef.current?.abort();
      emailDeliveriesAbortRef.current?.abort();
      emailDetailAbortRef.current?.abort();
      dataAbortRef.current = null;
      emailDeliveriesAbortRef.current = null;
      emailDetailAbortRef.current = null;
      actingRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!permissionsLoaded || permissionsError) {
      return;
    }
    void loadData();
  }, [debouncedCategory, loadData, permissionsError, permissionsLoaded]);

  useEffect(() => {
    if (!permissionsLoaded || permissionsError || !canReadAlerts || activeTab !== 'emailDeliveries') {
      return;
    }
    void loadEmailDeliveries(1, emailDeliveryStatus, emailDeliveryTemplateType);
  }, [activeTab, canReadAlerts, emailDeliveryStatus, emailDeliveryTemplateType, loadEmailDeliveries, permissionsError, permissionsLoaded]);

  const runSelfCheck = async () => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canRunSelfCheck) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (alertActionDisabled) {
      message.warning(loadError || t('pages.alertAdmin.loadFailed'));
      return;
    }
    actingRef.current = 'self-check';
    setActing('self-check');
    try {
      await adminApi.runAlertSelfCheck();
      if (!mountedRef.current) return;
      message.success(t('pages.alertAdmin.selfCheckDone'));
      await loadData();
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.selfCheckFailed'), language));
      }
    } finally {
      if (actingRef.current === 'self-check') {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  };

  const acknowledge = useCallback(async (alert: SystemAlert) => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canAcknowledgeAlerts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (alertActionDisabled) {
      message.warning(loadError || t('pages.alertAdmin.loadFailed'));
      return;
    }
    const actionKey = `ack-${alert.id}`;
    actingRef.current = actionKey;
    setActing(actionKey);
    try {
      const response = await adminApi.acknowledgeAlert(alert.id);
      if (!mountedRef.current) return;
      setAlerts((items) => items.map((item) => item.id === alert.id ? response.data : item));
      message.success(t('pages.alertAdmin.acknowledged'));
      await loadData();
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.ackFailed'), language));
      }
    } finally {
      if (actingRef.current === actionKey) {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  }, [alertActionDisabled, canAcknowledgeAlerts, language, loadData, loadError, t]);

  const resolve = useCallback(async (alert: SystemAlert) => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canResolveAlerts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (alertActionDisabled) {
      message.warning(loadError || t('pages.alertAdmin.loadFailed'));
      return;
    }
    const actionKey = `resolve-${alert.id}`;
    actingRef.current = actionKey;
    setActing(actionKey);
    try {
      const response = await adminApi.resolveAlert(alert.id);
      if (!mountedRef.current) return;
      setAlerts((items) => items.map((item) => item.id === alert.id ? response.data : item));
      message.success(t('pages.alertAdmin.resolved'));
      await loadData();
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.resolveFailed'), language));
      }
    } finally {
      if (actingRef.current === actionKey) {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  }, [alertActionDisabled, canResolveAlerts, language, loadData, loadError, t]);

  const selectedAlerts = useMemo(
    () => {
      const selectedIds = new Set(selectedAlertIds);
      return alerts.filter((alert) => selectedIds.has(alert.id));
    },
    [alerts, selectedAlertIds]
  );
  const selectedAlertActionIds = useMemo(() => selectedAlerts.reduce((ids, alert) => {
    if (alert.status === 'OPEN') ids.open.push(alert.id);
    if (alert.status !== 'RESOLVED') ids.unresolved.push(alert.id);
    return ids;
  }, { open: [] as number[], unresolved: [] as number[] }), [selectedAlerts]);
  const selectedOpenIds = selectedAlertActionIds.open;
  const selectedUnresolvedIds = selectedAlertActionIds.unresolved;

  const batchAcknowledge = async () => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canAcknowledgeAlerts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (alertActionDisabled) {
      message.warning(loadError || t('pages.alertAdmin.loadFailed'));
      return;
    }
    if (!selectedOpenIds.length) {
      message.warning(t('pages.alertAdmin.selectOpenFirst'));
      return;
    }
    actingRef.current = 'batch-ack';
    setActing('batch-ack');
    try {
      const response = await adminApi.acknowledgeAlerts(selectedOpenIds, t('pages.alertAdmin.batchAckReason'));
      if (!mountedRef.current) return;
      message.success(t('pages.alertAdmin.batchAckDone', { count: response.data.updatedCount }));
      setSelectedAlertIds([]);
      await loadData();
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.batchAckFailed'), language));
      }
    } finally {
      if (actingRef.current === 'batch-ack') {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  };

  const batchResolve = async () => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canResolveAlerts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (alertActionDisabled) {
      message.warning(loadError || t('pages.alertAdmin.loadFailed'));
      return;
    }
    if (!selectedUnresolvedIds.length) {
      message.warning(t('pages.alertAdmin.selectUnresolvedFirst'));
      return;
    }
    actingRef.current = 'batch-resolve';
    setActing('batch-resolve');
    try {
      const response = await adminApi.resolveAlerts(selectedUnresolvedIds, t('pages.alertAdmin.batchResolveReason'));
      if (!mountedRef.current) return;
      message.success(t('pages.alertAdmin.batchResolveDone', { count: response.data.updatedCount }));
      setSelectedAlertIds([]);
      await loadData();
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.batchResolveFailed'), language));
      }
    } finally {
      if (actingRef.current === 'batch-resolve') {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  };

  const purgeResolved = async () => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canPurgeResolved) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (alertActionDisabled) {
      message.warning(loadError || t('pages.alertAdmin.loadFailed'));
      return;
    }
    actingRef.current = 'purge-resolved';
    setActing('purge-resolved');
    try {
      const response = await adminApi.purgeResolvedAlerts(retentionDays);
      if (!mountedRef.current) return;
      message.success(t('pages.alertAdmin.purgeDone', { count: response.data.deletedCount }));
      await loadData();
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.purgeFailed'), language));
      }
    } finally {
      if (actingRef.current === 'purge-resolved') {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  };

  const columns: ColumnsType<SystemAlert> = useMemo(() => [
    {
      title: t('pages.alertAdmin.alert'),
      dataIndex: 'title',
      key: 'title',
      width: 320,
      className: 'alert-management__alertColumn',
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.alert')),
      render: (_, record) => (
        <div className="alert-management__titleCell">
          <Text strong>{record.title}</Text>
          <Text type="secondary">{record.message || record.fingerprint}</Text>
        </div>
      ),
    },
    {
      title: t('pages.alertAdmin.severity'),
      dataIndex: 'severity',
      key: 'severity',
      width: 110,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.severity')),
      render: (value: string) => <ShopTag color={severityColor(value)}>{alertSeverityLabels[value as keyof typeof alertSeverityLabels] || value}</ShopTag>,
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      width: 130,
      onCell: () => emailDeliveryCell(t('common.status')),
      render: (value: string) => <ShopTag color={statusColor(value)}>{alertStatusLabels[value as keyof typeof alertStatusLabels] || value}</ShopTag>,
    },
    {
      title: t('pages.alertAdmin.category'),
      dataIndex: 'category',
      key: 'category',
      width: 150,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.category')),
      render: (value: string) => <ShopTag>{alertCategoryLabels[value as keyof typeof alertCategoryLabels] || value}</ShopTag>,
    },
    {
      title: t('pages.alertAdmin.count'),
      dataIndex: 'occurrenceCount',
      key: 'occurrenceCount',
      width: 80,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.count')),
    },
    {
      title: t('pages.alertAdmin.lastSeen'),
      dataIndex: 'lastSeenAt',
      key: 'lastSeenAt',
      width: 190,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.lastSeen')),
      render: formatTime,
    },
    {
      title: t('common.actions'),
      key: 'actions',
      width: 180,
      onCell: () => emailDeliveryCell(t('common.actions')),
      render: (_, record) => {
        const alertLabel = alertDisplayLabel(record);
        const ackActionLabel = `${t('pages.alertAdmin.ack')}: ${alertLabel}`;
        const resolveActionLabel = `${t('pages.alertAdmin.resolve')}: ${alertLabel}`;
        return (
          <ShopSpace wrap>
	            {record.status === 'OPEN' && canAcknowledgeAlerts ? (
              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                title={`${t('pages.alertAdmin.ackConfirm')} ${alertLabel}`}
                description={record.fingerprint && record.fingerprint !== alertLabel ? record.fingerprint : undefined}
                onConfirm={() => acknowledge(record)}
                disabled={alertActionDisabled}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                okButtonProps={{ 'aria-label': ackActionLabel, title: ackActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${ackActionLabel}`, title: `${t('common.cancel')}: ${ackActionLabel}` }}
              >
                <ShopButton size="small" aria-label={ackActionLabel} title={ackActionLabel} loading={acting === `ack-${record.id}`} disabled={alertActionDisabled}>
                  {t('pages.alertAdmin.ack')}
                </ShopButton>
              </ShopPopconfirm>
            ) : null}
	            {record.status !== 'RESOLVED' && canResolveAlerts ? (
              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                title={`${t('pages.alertAdmin.resolveConfirm')} ${alertLabel}`}
                description={record.fingerprint && record.fingerprint !== alertLabel ? record.fingerprint : undefined}
                onConfirm={() => resolve(record)}
                disabled={alertActionDisabled}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                okButtonProps={{ 'aria-label': resolveActionLabel, title: resolveActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${resolveActionLabel}`, title: `${t('common.cancel')}: ${resolveActionLabel}` }}
              >
                <ShopButton size="small" type="primary" aria-label={resolveActionLabel} title={resolveActionLabel} loading={acting === `resolve-${record.id}`} disabled={alertActionDisabled}>
                  {t('pages.alertAdmin.resolve')}
                </ShopButton>
              </ShopPopconfirm>
            ) : null}
          </ShopSpace>
        );
      },
    },
  ], [acknowledge, acting, alertActionDisabled, alertCategoryLabels, alertDisplayLabel, alertSeverityLabels, alertStatusLabels, canAcknowledgeAlerts, canResolveAlerts, formatTime, resolve, t]);

  const replayEmailDelivery = useCallback(async (record: AdminEmailDeliveryItem) => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canResolveAlerts) {
      message.error(t('pages.alertAdmin.emailNoReplayPermission'));
      return;
    }
    if (record.status === 'SENT' || record.status === 'RETRYING') {
      return;
    }
    const actionKey = `replay-email-${record.id}`;
    actingRef.current = actionKey;
    setActing(actionKey);
    try {
      const response = await adminApi.replayEmailDelivery(record.id);
      if (!mountedRef.current) return;
      if (response.data?.replayed === false) {
        message.error(response.data?.lastError || t('pages.alertAdmin.emailReplayFailed'));
      } else {
        message.success(t('pages.alertAdmin.emailReplaySuccess'));
      }
      await loadEmailDeliveries(emailDeliveryPage.page, emailDeliveryStatus, emailDeliveryTemplateType);
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.emailReplayFailed'), language));
      }
    } finally {
      if (actingRef.current === actionKey) {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  }, [canResolveAlerts, emailDeliveryPage.page, emailDeliveryStatus, emailDeliveryTemplateType, language, loadEmailDeliveries, t]);

  const eligibleSelectedEmailIds = useMemo(() => {
    const selectedSet = new Set(selectedEmailIds);
    return emailDeliveries
      .filter((item) => selectedSet.has(item.id) && item.status !== 'SENT' && item.status !== 'RETRYING')
      .map((item) => item.id);
  }, [emailDeliveries, selectedEmailIds]);

  const batchReplayEmailDeliveries = useCallback(async () => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canResolveAlerts) {
      message.error(t('pages.alertAdmin.emailNoReplayPermission'));
      return;
    }
    if (eligibleSelectedEmailIds.length === 0) {
      message.warning(t('pages.alertAdmin.emailBatchReplayEmpty'));
      return;
    }
    actingRef.current = 'batch-replay-email';
    setActing('batch-replay-email');
    try {
      const response = await adminApi.batchReplayEmailDeliveries(eligibleSelectedEmailIds);
      if (!mountedRef.current) return;
      const replayed = Number(response.data?.replayed ?? 0);
      const skipped = Number(response.data?.skipped ?? 0);
      const failed = Number(response.data?.failed ?? 0);
      if (skipped > 0 || failed > 0) {
        message.warning(t('pages.alertAdmin.emailBatchReplayPartial', { replayed, skipped, failed }));
      } else {
        message.success(t('pages.alertAdmin.emailBatchReplaySuccess', { count: replayed }));
      }
      setSelectedEmailIds([]);
      await loadEmailDeliveries(emailDeliveryPage.page, emailDeliveryStatus, emailDeliveryTemplateType);
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.emailReplayFailed'), language));
      }
    } finally {
      if (actingRef.current === 'batch-replay-email') {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  }, [canResolveAlerts, eligibleSelectedEmailIds, emailDeliveryPage.page, emailDeliveryStatus, emailDeliveryTemplateType, language, loadEmailDeliveries, t]);

  const purgeEmailDeliveries = useCallback(async () => {
    if (!mountedRef.current || actingRef.current) return;
    if (!canPurgeResolved) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    actingRef.current = 'purge-email-deliveries';
    setActing('purge-email-deliveries');
    try {
      const response = await adminApi.purgeEmailDeliveries({
        olderThanDays: EMAIL_DELIVERY_PURGE_DAYS,
        status: 'SENT',
      });
      if (!mountedRef.current) return;
      message.success(t('pages.alertAdmin.emailPurgeSuccess', { count: Number(response.data?.deleted ?? 0) }));
      setSelectedEmailIds([]);
      await loadEmailDeliveries(1, emailDeliveryStatus, emailDeliveryTemplateType);
    } catch (error: unknown) {
      if (mountedRef.current) {
        message.error(getApiErrorMessage(error, t('pages.alertAdmin.purgeFailed'), language));
      }
    } finally {
      if (actingRef.current === 'purge-email-deliveries') {
        actingRef.current = null;
        if (mountedRef.current) setActing(null);
      }
    }
  }, [canPurgeResolved, emailDeliveryStatus, emailDeliveryTemplateType, language, loadEmailDeliveries, t]);

  const loadEmailDetail = useCallback(async (id: number) => {
    if (!mountedRef.current || !canReadAlerts) return;
    const requestSeq = emailDetailSeqRef.current + 1;
    emailDetailSeqRef.current = requestSeq;
    emailDetailAbortRef.current?.abort();
    const abortController = createApiAbortController();
    emailDetailAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && emailDetailSeqRef.current === requestSeq
      && emailDetailAbortRef.current === abortController
      && !abortController.signal.aborted;
    setEmailDetailTargetId(id);
    setEmailDetailOpen(true);
    setEmailDetailLoading(true);
    setEmailDetailError(null);
    try {
      const response = await adminApi.getEmailDeliveryDetail(id, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setEmailDetail(response.data || null);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      setEmailDetail(null);
      setEmailDetailError(getApiErrorMessage(error, t('pages.alertAdmin.emailDeliveriesLoadFailed'), language));
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (emailDetailAbortRef.current === abortController) {
        emailDetailAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setEmailDetailLoading(false);
      }
    }
  }, [canReadAlerts, language, t]);

  const closeEmailDetail = useCallback(() => {
    emailDetailSeqRef.current += 1;
    emailDetailAbortRef.current?.abort();
    emailDetailAbortRef.current = null;
    setEmailDetailOpen(false);
    setEmailDetailTargetId(null);
    setEmailDetail(null);
    setEmailDetailError(null);
    setEmailDetailLoading(false);
  }, []);

  const emailDeliveryStatusLabels = useMemo<Record<EmailDeliveryStatusFilter, string>>(() => ({
    ALL: t('pages.alertAdmin.emailStatusAll'),
    PENDING_RETRY: t('pages.alertAdmin.emailStatusPendingRetry'),
    RETRYING: t('pages.alertAdmin.emailStatusRetrying'),
    FAILED: t('pages.alertAdmin.emailStatusFailed'),
    SENT: t('pages.alertAdmin.emailStatusSent'),
  }), [t]);

  const emailTemplateOptions = useMemo(() => {
    const known = new Set<string>(KNOWN_EMAIL_TEMPLATE_TYPES);
    for (const item of emailDeliveries) {
      const normalized = String(item.templateType || '').trim().toUpperCase();
      if (normalized) known.add(normalized);
    }
    return [
      { value: 'ALL', label: t('pages.alertAdmin.emailTemplateFilterAll') },
      ...Array.from(known).map((value) => ({ value, label: value })),
    ];
  }, [emailDeliveries, t]);

  const emailDeliveryColumns: ColumnsType<AdminEmailDeliveryItem> = useMemo(() => [
    {
      title: t('pages.alertAdmin.emailTemplate'),
      dataIndex: 'templateType',
      key: 'templateType',
      width: 150,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.emailTemplate')),
      render: (value: string) => <ShopTag>{value || '-'}</ShopTag>,
    },
    {
      title: t('pages.alertAdmin.emailRecipient'),
      dataIndex: 'recipientEmail',
      key: 'recipientEmail',
      width: 210,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.emailRecipient')),
      render: (value: string) => <Text strong>{value || '-'}</Text>,
    },
    {
      title: t('pages.alertAdmin.emailSubject'),
      dataIndex: 'subject',
      key: 'subject',
      width: 240,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.emailSubject')),
      render: (value: string) => value || '-',
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      width: 130,
      onCell: () => emailDeliveryCell(t('common.status')),
      render: (value: string) => (
        <ShopTag color={emailDeliveryStatusColor(value)}>
          {emailDeliveryStatusLabels[value as EmailDeliveryStatusFilter] || value}
        </ShopTag>
      ),
    },
    {
      title: t('pages.alertAdmin.emailAttempts'),
      dataIndex: 'attemptCount',
      key: 'attemptCount',
      width: 100,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.emailAttempts')),
      render: (_: unknown, record: AdminEmailDeliveryItem) => `${record.attemptCount ?? 0} / ${record.maxAttempts ?? 0}`,
    },
    {
      title: t('pages.alertAdmin.emailLastError'),
      dataIndex: 'lastError',
      key: 'lastError',
      width: 260,
      onCell: () => emailDeliveryCell(t('pages.alertAdmin.emailLastError')),
      render: (value?: string | null) => <Text type="secondary">{value || '-'}</Text>,
    },
    {
      title: t('common.actions'),
      key: 'actions',
      width: 220,
      onCell: () => emailDeliveryCell(t('common.actions')),
      render: (_: unknown, record: AdminEmailDeliveryItem) => {
        const targetLabel = record.recipientEmail || `#${record.id}`;
        const replayLabel = `${t('pages.alertAdmin.emailReplay')}: ${targetLabel}`;
        const previewLabel = `${t('pages.alertAdmin.emailDetailPreview')}: ${targetLabel}`;
        const replayDisabled = !canResolveAlerts || record.status === 'SENT' || record.status === 'RETRYING' || Boolean(acting);
        return (
          <ShopSpace size="small" wrap>
            <ShopButton
              size="small"
              icon={<ShopIcon path={SI.eye}  />}
              aria-label={previewLabel}
              title={previewLabel}
              onClick={() => { void loadEmailDetail(record.id); }}
            >
              {t('pages.alertAdmin.emailDetailPreview')}
            </ShopButton>
            <ShopButton
              size="small"
              type="primary"
              icon={<ShopIcon path={SI.reload}  />}
              aria-label={replayLabel}
              title={canResolveAlerts ? replayLabel : t('pages.alertAdmin.emailNoReplayPermission')}
              loading={acting === `replay-email-${record.id}`}
              disabled={replayDisabled}
              onClick={() => { void replayEmailDelivery(record); }}
            >
              {t('pages.alertAdmin.emailReplay')}
            </ShopButton>
          </ShopSpace>
        );
      },
    },
  ], [acting, canResolveAlerts, emailDeliveryStatusLabels, loadEmailDetail, replayEmailDelivery, t]);

  const emailDeliveryStatusFilterLabel = `${t('pages.alertAdmin.tabEmailDeliveries')}: ${emailDeliveryStatusLabels[emailDeliveryStatus] || emailDeliveryStatus}`;
  const emailDeliveryTemplateFilterLabel = `${t('pages.alertAdmin.emailTemplate')}: ${emailDeliveryTemplateType === 'ALL' ? t('pages.alertAdmin.emailTemplateFilterAll') : emailDeliveryTemplateType}`;
  const emailBatchReplayActionLabel = `${t('pages.alertAdmin.emailBatchReplay')}: ${eligibleSelectedEmailIds.length}`;
  const emailPurgeActionLabel = `${t('pages.alertAdmin.emailPurge')}: ${EMAIL_DELIVERY_PURGE_DAYS} ${t('pages.alertAdmin.days')}`;
  const handleHeroRefresh = () => {
    if (activeTab === 'emailDeliveries') {
      void loadEmailDeliveries(emailDeliveryPage.page, emailDeliveryStatus, emailDeliveryTemplateType);
      return;
    }
    void loadData();
  };

  const openAlertCount = summary?.openCount || 0;
  const acknowledgedAlertCount = summary?.acknowledgedCount || 0;
  const resolvedAlertCount = summary?.resolvedCount || 0;
  const allAlertCount = openAlertCount + acknowledgedAlertCount + resolvedAlertCount;
  const allAlertsFilterLabel = `${t('pages.alertAdmin.showAll')}: ${allAlertCount}`;
  const openAlertsFilterLabel = `${t('pages.alertAdmin.showOpen')}: ${openAlertCount}`;
  const acknowledgedAlertsFilterLabel = `${t('pages.alertAdmin.showAcknowledged')}: ${acknowledgedAlertCount}`;
  const resolvedAlertsFilterLabel = `${t('pages.alertAdmin.showResolved')}: ${resolvedAlertCount}`;
  const currentStatusLabel = alertStatusLabels[status as keyof typeof alertStatusLabels] || status;
  const currentSeverityLabel = alertSeverityLabels[severity as keyof typeof alertSeverityLabels] || severity;
  const currentCategoryLabel = category.trim() || alertStatusLabels.ALL;
  const currentStatusFilterLabel = `${t('common.status')}: ${currentStatusLabel}`;
  const currentSeverityFilterLabel = `${t('pages.alertAdmin.severity')}: ${currentSeverityLabel}`;
  const currentCategoryFilterLabel = `${t('pages.alertAdmin.category')}: ${currentCategoryLabel}`;
  const activeAlertFilterLabel = `${currentStatusFilterLabel}, ${currentSeverityFilterLabel}, ${currentCategoryFilterLabel}`;
  const refreshAlertsActionLabel = `${t('common.refresh')}: ${t('pages.alertAdmin.title')}, ${activeAlertFilterLabel}`;
  const selfCheckActionLabel = `${t('pages.alertAdmin.selfCheck')}: ${t('pages.alertAdmin.title')}`;
  const statusFilterGroupLabel = `${t('common.status')}: ${t('pages.alertAdmin.title')}, ${currentStatusLabel}`;
  const severityFilterGroupLabel = `${t('pages.alertAdmin.severity')}: ${t('pages.alertAdmin.title')}, ${currentSeverityLabel}`;
  const categoryFilterInputLabel = `${t('pages.alertAdmin.category')}: ${t('pages.alertAdmin.title')}, ${currentCategoryLabel}`;
  const applyAlertFilterActionLabel = `${t('pages.alertAdmin.filter')}: ${activeAlertFilterLabel}`;
  const selectAllVisibleAlertsLabel = t('pages.alertAdmin.selectAllVisibleAlerts');
  const selectAllVisibleEmailDeliveriesLabel = `${t('pages.alertAdmin.tabEmailDeliveries')}: ${t('pages.alertAdmin.emailBatchReplay')}`;
  const selectedAlertSummaryLabel = t('pages.alertAdmin.selectedSummary', { selected: selectedAlertIds.length, open: selectedOpenIds.length, unresolved: selectedUnresolvedIds.length });
  const batchAckActionLabel = `${t('pages.alertAdmin.batchAck')}: ${selectedOpenIds.length}`;
  const batchResolveActionLabel = `${t('pages.alertAdmin.batchResolve')}: ${selectedUnresolvedIds.length}`;
  const purgeRetentionInputLabel = `${t('pages.alertAdmin.purgeRetention')}: ${retentionDays} ${t('pages.alertAdmin.days')}`;
  const purgeResolvedActionLabel = `${t('pages.alertAdmin.purge')}: ${retentionDays} ${t('pages.alertAdmin.days')}`;

  return (
    <div className="alert-management">
      <div className="alert-management__hero">
        <div>
          <Text className="alert-management__eyebrow">{t('pages.alertAdmin.eyebrow')}</Text>
          <Title level={2}>{t('pages.alertAdmin.title')}</Title>
          <Text type="secondary">{t('pages.alertAdmin.description')}</Text>
        </div>
        <ShopSpace className="alert-management__actions" wrap>
          <ShopButton icon={<ShopIcon path={SI.reload}  />} loading={activeTab === 'emailDeliveries' ? emailDeliveryLoading : loading} disabled={!permissionsLoaded || !canReadAlerts} aria-label={refreshAlertsActionLabel} title={refreshAlertsActionLabel} onClick={handleHeroRefresh}>
            {t('common.refresh')}
          </ShopButton>
          {canRunSelfCheck && activeTab === 'alerts' ? (
            <ShopButton type="primary" icon={<ShopIcon path={SI.settings} />} loading={acting === 'self-check'} disabled={alertActionDisabled} aria-label={selfCheckActionLabel} title={selfCheckActionLabel} onClick={runSelfCheck}>
              {t('pages.alertAdmin.selfCheck')}
            </ShopButton>
          ) : null}
        </ShopSpace>
      </div>

      {permissionsError ? (
        <div className="alert-management__error" data-admin-alerts-permission-error="true">
          <PageError
            title={t('pages.alertAdmin.permissionsLoadFailed')}
            description={permissionsError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void reloadPermissions(); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
            ]}
          />
        </div>
      ) : permissionsLoaded && !canReadAlerts ? (
        <ShopAlert
          type="warning"
          showIcon
          message={t('adminLayout.noPermission')}
          description={t('pages.alertAdmin.noReadPermission')}
          className="alert-management__permissionNotice"
        />
      ) : (!permissionsLoaded || loading) && !summary && alerts.length === 0 && !loadError ? (
        <ShopCard className="alert-management__card">
          <ShopSkeleton active paragraph={{ rows: 6 }} aria-label={t('common.loading')} />
        </ShopCard>
      ) : (
        <>
          <div className="admin-ops-panel__header" role="tablist" aria-label={t('pages.alertAdmin.title')}>
            <ShopSpace wrap>
              <ShopButton
                id={getAlertTabId('alerts')}
                role="tab"
                aria-selected={activeTab === 'alerts'}
                aria-controls={getAlertPanelId('alerts')}
                tabIndex={activeTab === 'alerts' ? 0 : -1}
                type={activeTab === 'alerts' ? 'primary' : 'default'}
                icon={<ShopIcon path={SI.alert}  />}
                onClick={() => setActiveTab('alerts')}
                onKeyDown={(event) => {
                  handleRovingTablistKeyDown(event, {
                    tabKeys: ALERT_ADMIN_TABS,
                    activeKey: activeTab,
                    onActivate: (nextKey) => setActiveTab(nextKey as AlertAdminTab),
                    getTabElementId: (key) => getAlertTabId(key as AlertAdminTab),
                  });
                }}
              >
                {t('pages.alertAdmin.tabAlerts')}
              </ShopButton>
              <ShopButton
                id={getAlertTabId('emailDeliveries')}
                role="tab"
                aria-selected={activeTab === 'emailDeliveries'}
                aria-controls={getAlertPanelId('emailDeliveries')}
                tabIndex={activeTab === 'emailDeliveries' ? 0 : -1}
                type={activeTab === 'emailDeliveries' ? 'primary' : 'default'}
                icon={<ShopIcon path={SI.mail}  />}
                onClick={() => setActiveTab('emailDeliveries')}
                onKeyDown={(event) => {
                  handleRovingTablistKeyDown(event, {
                    tabKeys: ALERT_ADMIN_TABS,
                    activeKey: activeTab,
                    onActivate: (nextKey) => setActiveTab(nextKey as AlertAdminTab),
                    getTabElementId: (key) => getAlertTabId(key as AlertAdminTab),
                  });
                }}
              >
                {t('pages.alertAdmin.tabEmailDeliveries')}
              </ShopButton>
            </ShopSpace>
          </div>

          {activeTab === 'emailDeliveries' ? (
            <div
              id={getAlertPanelId('emailDeliveries')}
              className="admin-ops-shell"
              role="tabpanel"
              aria-labelledby={getAlertTabId('emailDeliveries')}
            >
              {emailDeliverySummary ? (
                <div className="admin-ops-stats">
                  <div className="admin-ops-stats__card">
                    <span>{t('pages.alertAdmin.emailStatusAll')}</span>
                    <strong>{emailDeliverySummary.total}</strong>
                  </div>
                  <div className="admin-ops-stats__card">
                    <span>{t('pages.alertAdmin.emailStatusPendingRetry')}</span>
                    <strong>{emailDeliverySummary.pendingRetry}</strong>
                  </div>
                  <div className="admin-ops-stats__card">
                    <span>{t('pages.alertAdmin.emailStatusRetrying')}</span>
                    <strong>{emailDeliverySummary.retrying ?? 0}</strong>
                  </div>
                  <div className="admin-ops-stats__card">
                    <span>{t('pages.alertAdmin.emailStatusFailed')}</span>
                    <strong>{emailDeliverySummary.failed}</strong>
                  </div>
                  <div className="admin-ops-stats__card">
                    <span>{t('pages.alertAdmin.emailStatusSent')}</span>
                    <strong>{emailDeliverySummary.sent}</strong>
                  </div>
                </div>
              ) : null}

              {!canResolveAlerts ? (
                <ShopAlert
                  className="alert-management__alert"
                  type="info"
                  showIcon
                  data-testid="email-no-replay-permission"
                  message={t('pages.alertAdmin.emailNoReplayPermission')}
                />
              ) : null}

              {emailDeliveryError ? (
                <ShopAlert
                  className="alert-management__alert"
                  type="warning"
                  showIcon
                  message={emailDeliveryError}
                  action={(
                    <ShopButton size="small" type="primary" loading={emailDeliveryLoading} onClick={() => { void loadEmailDeliveries(emailDeliveryPage.page, emailDeliveryStatus, emailDeliveryTemplateType); }}>
                      {t('common.retry')}
                    </ShopButton>
                  )}
                />
              ) : null}

              <ShopCard className="alert-management__card">
                <ShopSpace className="alert-management__filters" wrap>
                  <div role="group" aria-label={emailDeliveryStatusFilterLabel} title={emailDeliveryStatusFilterLabel}>
                    <ShopSelect
                      value={emailDeliveryStatus}
                      onChange={(value) => setEmailDeliveryStatus((value as EmailDeliveryStatusFilter) || 'ALL')}
                      popupClassName="shop-mobile-popup-layer"
                      ariaLabel={emailDeliveryStatusFilterLabel}
                      title={emailDeliveryStatusFilterLabel}
                      options={(['ALL', 'PENDING_RETRY', 'RETRYING', 'FAILED', 'SENT'] as EmailDeliveryStatusFilter[]).map((value) => ({
                        value,
                        label: emailDeliveryStatusLabels[value],
                      }))}
                    />
                  </div>
                  <div role="group" aria-label={emailDeliveryTemplateFilterLabel} title={emailDeliveryTemplateFilterLabel}>
                    <ShopSelect
                      value={emailDeliveryTemplateType}
                      onChange={(value) => setEmailDeliveryTemplateType(value || 'ALL')}
                      popupClassName="shop-mobile-popup-layer"
                      ariaLabel={emailDeliveryTemplateFilterLabel}
                      title={emailDeliveryTemplateFilterLabel}
                      options={emailTemplateOptions}
                    />
                  </div>
                  <ShopPopconfirm
                    rootClassName="shop-mobile-popup-layer"
                    title={t('pages.alertAdmin.emailBatchReplayConfirm', { count: eligibleSelectedEmailIds.length })}
                    onConfirm={batchReplayEmailDeliveries}
                    disabled={!canResolveAlerts || Boolean(acting) || eligibleSelectedEmailIds.length === 0}
                    okText={t('common.confirm')}
                    cancelText={t('common.cancel')}
                    okButtonProps={{ 'aria-label': emailBatchReplayActionLabel, title: emailBatchReplayActionLabel }}
                    cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${emailBatchReplayActionLabel}`, title: `${t('common.cancel')}: ${emailBatchReplayActionLabel}` }}
                  >
                    <ShopButton
                      type="primary"
                      icon={<ShopIcon path={SI.reload}  />}
                      loading={acting === 'batch-replay-email'}
                      disabled={!canResolveAlerts || Boolean(acting) || eligibleSelectedEmailIds.length === 0}
                      aria-label={emailBatchReplayActionLabel}
                      title={canResolveAlerts ? emailBatchReplayActionLabel : t('pages.alertAdmin.emailNoReplayPermission')}
                    >
                      {t('pages.alertAdmin.emailBatchReplay')}
                    </ShopButton>
                  </ShopPopconfirm>
                  {canPurgeResolved ? (
                    <ShopPopconfirm
                      rootClassName="shop-mobile-popup-layer"
                      title={t('pages.alertAdmin.emailPurgeConfirm', { days: EMAIL_DELIVERY_PURGE_DAYS })}
                      onConfirm={purgeEmailDeliveries}
                      disabled={Boolean(acting) || emailDeliveryLoading}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      okButtonProps={{ danger: true, 'aria-label': emailPurgeActionLabel, title: emailPurgeActionLabel }}
                      cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${emailPurgeActionLabel}`, title: `${t('common.cancel')}: ${emailPurgeActionLabel}` }}
                    >
                      <ShopButton
                        icon={<DeleteOutlined />}
                        loading={acting === 'purge-email-deliveries'}
                        disabled={Boolean(acting) || emailDeliveryLoading}
                        aria-label={emailPurgeActionLabel}
                        title={emailPurgeActionLabel}
                      >
                        {t('pages.alertAdmin.emailPurge')}
                      </ShopButton>
                    </ShopPopconfirm>
                  ) : null}
                </ShopSpace>

                {emailDeliveries.length > 0 || emailDeliveryLoading ? (
                  <Table<AdminEmailDeliveryItem>
                    className="shop-admin-selection-table admin-shared-card-table"
                    rowKey="id"
                    loading={emailDeliveryLoading}
                    columns={emailDeliveryColumns}
                    dataSource={emailDeliveries}
                    rowSelection={canResolveAlerts ? {
                      columnWidth: 52,
                      columnTitle: (checkboxNode) => labelTableSelectionCheckbox(checkboxNode, selectAllVisibleEmailDeliveriesLabel),
                      selectedRowKeys: selectedEmailIds,
                      onChange: (keys) => {
                        const normalizedIds: number[] = [];
                        for (const key of keys) {
                          const id = Number(key);
                          if (Number.isSafeInteger(id) && id > 0) normalizedIds.push(id);
                        }
                        setSelectedEmailIds(normalizedIds);
                      },
                      getCheckboxProps: (record) => {
                        const label = `${t('pages.alertAdmin.emailReplay')}: ${record.recipientEmail || `#${record.id}`}`;
                        return {
                          disabled: record.status === 'SENT' || record.status === 'RETRYING',
                          'aria-label': label,
                          title: label,
                        };
                      },
                    } : undefined}
                    pagination={{
                      current: emailDeliveryPage.page,
                      pageSize: emailDeliveryPage.size,
                      total: emailDeliveryPage.total,
                      hideOnSinglePage: true,
                      onChange: (nextPage) => { void loadEmailDeliveries(nextPage, emailDeliveryStatus, emailDeliveryTemplateType); },
                    }}
                    scroll={{ x: 1080 }}
                  />
                ) : (
                  <ShopEmpty description={t('pages.alertAdmin.emailDeliveriesEmpty')} />
                )}
              </ShopCard>

              <ShopModal
                open={emailDetailOpen}
                onClose={closeEmailDetail}
                title={t('pages.alertAdmin.emailDetailTitle')}
                footer={null}
                width={680}
                className="profile-mobile-safe-modal"
                closeLabel={t('common.close', { defaultValue: 'Close' })}
              >
                {emailDetailLoading ? (
                  <ShopSkeleton active paragraph={{ rows: 4 }} aria-label={t('common.loading')} />
                ) : emailDetailError ? (
                  <ShopAlert
                    type="error"
                    showIcon
                    message={emailDetailError}
                    action={emailDetailTargetId ? (
                      <ShopButton size="small" type="primary" onClick={() => { void loadEmailDetail(emailDetailTargetId); }}>
                        {t('common.retry')}
                      </ShopButton>
                    ) : undefined}
                  />
                ) : emailDetail ? (
                  <ShopSpace direction="vertical" size="middle" style={{ width: '100%' }}>
                    <ShopSpace wrap>
                      <ShopTag>{emailDetail.templateType || '-'}</ShopTag>
                      <ShopTag color={emailDeliveryStatusColor(emailDetail.status)}>
                        {emailDeliveryStatusLabels[emailDetail.status as EmailDeliveryStatusFilter] || emailDetail.status}
                      </ShopTag>
                      <Text strong>{emailDetail.recipientEmail || '-'}</Text>
                      <Text type="secondary">
                        {`${t('pages.alertAdmin.emailAttempts')}: ${emailDetail.attemptCount ?? 0} / ${emailDetail.maxAttempts ?? 0}`}
                      </Text>
                    </ShopSpace>
                    <Text strong>{emailDetail.subject || '-'}</Text>
                    {emailDetail.lastError ? (
                      <ShopAlert type="warning" showIcon message={emailDetail.lastError} />
                    ) : null}
                    <pre
                      data-testid="email-delivery-detail-body"
                      style={{
                        margin: 0,
                        padding: 12,
                        borderRadius: 8,
                        background: '#f7f9f8',
                        border: '1px solid #d9e4de',
                        fontSize: 13,
                        lineHeight: 1.5,
                        whiteSpace: 'pre-wrap',
                        overflowWrap: 'anywhere',
                        maxHeight: 320,
                        overflowY: 'auto',
                      }}
                    >
                      {emailDetail.bodyText || emailDetail.bodyHtml || '-'}
                    </pre>
                  </ShopSpace>
                ) : null}
              </ShopModal>
            </div>
          ) : (
            <div
              id={getAlertPanelId('alerts')}
              className="admin-ops-shell"
              role="tabpanel"
              aria-labelledby={getAlertTabId('alerts')}
            >
        {loadError && (summary || alerts.length > 0) ? (
          <ShopAlert
            className="alert-management__alert"
            type="warning"
            showIcon
            message={loadError}
            description={t('pages.alertAdmin.staleDataWarning')}
            action={(
              <ShopSpace wrap data-admin-alerts-stale-recovery="true">
                <ShopButton size="small" type="primary" onClick={loadData} loading={loading}>
                  {t('common.retry')}
                </ShopButton>
                <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
                <ShopButton size="small" onClick={() => navigate('/admin/system')}>{t('pages.adminDashboard.paymentReturnOps.providerReadinessAction')}</ShopButton>
                <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
              </ShopSpace>
            )}
          />
        ) : null}

        {loadError && !(summary || alerts.length > 0) ? (
          <div className="alert-management__error" data-admin-alerts-load-recovery="true">
            <PageError
              title={t('pages.alertAdmin.loadFailed')}
              description={loadError}
              actions={[
                { key: 'retry', label: t('common.retry'), onClick: () => { void loadData(); }, type: 'primary' },
                { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
                { key: 'system', label: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'), onClick: () => navigate('/admin/system'), type: 'default' },
                { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
              ]}
            />
          </div>
        ) : null}

        {loadError && !summary && alerts.length === 0 ? null : (
          <>
        <div className="alert-management__stats">
          <ShopCard
            className={`alert-management__statCard${status === 'OPEN' ? ' is-active' : ''}`}
            hoverable
            role="button"
            tabIndex={0}
            aria-pressed={status === 'OPEN'}
            aria-label={`${t('pages.alertAdmin.open')}: ${summary?.openCount || 0}`}
            onClick={() => applyStatusFilter('OPEN')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                applyStatusFilter('OPEN');
              }
            }}
          >
            <ShopStatistic title={t('pages.alertAdmin.open')} value={summary?.openCount || 0} prefix={<ShopIcon path={SI.alert}  />} valueStyle={{ color: (summary?.openCount || 0) > 0 ? '#c2410c' : '#1f8a4c' }} />
          </ShopCard>
          <ShopCard
            className={`alert-management__statCard${status === 'ACKNOWLEDGED' ? ' is-active' : ''}`}
            hoverable
            role="button"
            tabIndex={0}
            aria-pressed={status === 'ACKNOWLEDGED'}
            aria-label={`${t('pages.alertAdmin.acknowledgedStat')}: ${summary?.acknowledgedCount || 0}`}
            onClick={() => applyStatusFilter('ACKNOWLEDGED')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                applyStatusFilter('ACKNOWLEDGED');
              }
            }}
          >
            <ShopStatistic title={t('pages.alertAdmin.acknowledgedStat')} value={summary?.acknowledgedCount || 0} />
          </ShopCard>
          <ShopCard
            className={`alert-management__statCard${status === 'RESOLVED' ? ' is-active' : ''}`}
            hoverable
            role="button"
            tabIndex={0}
            aria-pressed={status === 'RESOLVED'}
            aria-label={`${t('pages.alertAdmin.resolvedStat')}: ${summary?.resolvedCount || 0}`}
            onClick={() => applyStatusFilter('RESOLVED')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                applyStatusFilter('RESOLVED');
              }
            }}
          >
            <ShopStatistic title={t('pages.alertAdmin.resolvedStat')} value={summary?.resolvedCount || 0} prefix={<ShopIcon path={SI.checkCircle}  />} />
          </ShopCard>
          <ShopCard>
            <ShopStatistic title={t('pages.alertAdmin.criticalErrors')} value={(summary?.openBySeverity?.CRITICAL || 0) + (summary?.openBySeverity?.ERROR || 0)} />
          </ShopCard>
        </div>

        <ShopAlert
          className="alert-management__alert"
          type="info"
          showIcon
          message={t('pages.alertAdmin.info')}
        />

        <ShopCard className="alert-management__card">
          <ShopSpace className="alert-management__filters" wrap>
            <div role="group" aria-label={statusFilterGroupLabel} title={statusFilterGroupLabel}>
              <ShopSelect
                value={status}
                onChange={(value) => { if (value) applyStatusFilter(value); }} popupClassName="shop-mobile-popup-layer"
                ariaLabel={statusFilterGroupLabel}
                title={statusFilterGroupLabel}
                options={statusOptions.map((value) => ({ value, label: alertStatusLabels[value as keyof typeof alertStatusLabels] || value }))}
              />
            </div>
            <div role="group" aria-label={severityFilterGroupLabel} title={severityFilterGroupLabel}>
              <ShopSelect
                value={severity}
                onChange={(value) => setSeverity(value || 'ALL')} popupClassName="shop-mobile-popup-layer"
                ariaLabel={severityFilterGroupLabel}
                title={severityFilterGroupLabel}
                options={['ALL', 'CRITICAL', 'ERROR', 'WARNING', 'INFO'].map((value) => ({ value, label: alertSeverityLabels[value as keyof typeof alertSeverityLabels] || value }))}
              />
            </div>
            <ShopInput
              allowClear
              prefix={<ShopIcon path={SI.search}  />}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              onPressEnter={() => { void loadData(); }}
              placeholder={t('pages.alertAdmin.category')}
              aria-label={categoryFilterInputLabel}
              title={categoryFilterInputLabel}
            />
            <ShopButton onClick={loadData} aria-label={applyAlertFilterActionLabel} title={applyAlertFilterActionLabel}>{t('pages.alertAdmin.filter')}</ShopButton>
          </ShopSpace>

          <div className="alert-management__bulkBar">
            <ShopSpace wrap>
              <Text type="secondary">
                {selectedAlertSummaryLabel}
              </Text>
              {canAcknowledgeAlerts ? (
                <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                  title={t('pages.alertAdmin.batchAckConfirm', { count: selectedOpenIds.length })}
                  onConfirm={batchAcknowledge}
                  disabled={!selectedOpenIds.length || alertActionDisabled}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  okButtonProps={{ 'aria-label': batchAckActionLabel, title: batchAckActionLabel }}
                  cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${batchAckActionLabel}`, title: `${t('common.cancel')}: ${batchAckActionLabel}` }}
                >
                  <ShopButton
                    disabled={!selectedOpenIds.length || alertActionDisabled}
                    loading={acting === 'batch-ack'}
                    aria-label={batchAckActionLabel}
                    title={batchAckActionLabel}
                  >
                    {t('pages.alertAdmin.batchAck')}
                  </ShopButton>
                </ShopPopconfirm>
              ) : null}
              {canResolveAlerts ? (
                <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                  title={t('pages.alertAdmin.batchResolveConfirm', { count: selectedUnresolvedIds.length })}
                  onConfirm={batchResolve}
                  disabled={!selectedUnresolvedIds.length || alertActionDisabled}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  okButtonProps={{ 'aria-label': batchResolveActionLabel, title: batchResolveActionLabel }}
                  cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${batchResolveActionLabel}`, title: `${t('common.cancel')}: ${batchResolveActionLabel}` }}
                >
                  <ShopButton
                    type="primary"
                    disabled={!selectedUnresolvedIds.length || alertActionDisabled}
                    loading={acting === 'batch-resolve'}
                    aria-label={batchResolveActionLabel}
                    title={batchResolveActionLabel}
                  >
                    {t('pages.alertAdmin.batchResolve')}
                  </ShopButton>
                </ShopPopconfirm>
              ) : null}
            </ShopSpace>
            {canPurgeResolved ? (
              <ShopSpace wrap className="alert-management__purge">
                <Text type="secondary">{t('pages.alertAdmin.purgeRetention')}</Text>
                <ShopInputNumber
                  min={1}
                  max={3650}
                  precision={0}
                  value={retentionDays}
                  onChange={(value) => setRetentionDays(Number(value || 30))}
                  addonAfter={t('pages.alertAdmin.days')}
                  aria-label={purgeRetentionInputLabel}
                  title={purgeRetentionInputLabel}
                />
                <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                  title={t('pages.alertAdmin.purgeConfirm')}
                  description={t('pages.alertAdmin.purgeDescription', { days: retentionDays })}
                  onConfirm={purgeResolved}
                  disabled={alertActionDisabled}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  okButtonProps={{ danger: true, 'aria-label': purgeResolvedActionLabel, title: purgeResolvedActionLabel }}
                  cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${purgeResolvedActionLabel}`, title: `${t('common.cancel')}: ${purgeResolvedActionLabel}` }}
                >
                  <ShopButton icon={<DeleteOutlined />} loading={acting === 'purge-resolved'} disabled={alertActionDisabled} aria-label={purgeResolvedActionLabel} title={purgeResolvedActionLabel}>
                    {t('pages.alertAdmin.purge')}
                  </ShopButton>
                </ShopPopconfirm>
              </ShopSpace>
            ) : null}
          </div>

          {alerts.length ? (
            <Table<SystemAlert>
              className="shop-admin-selection-table alert-management__table admin-shared-card-table"
              rowKey="id"
              loading={loading}
              columns={columns}
              dataSource={alerts}
              rowSelection={canAcknowledgeAlerts || canResolveAlerts ? {
                columnWidth: 56,
                columnTitle: (checkboxNode) => labelTableSelectionCheckbox(checkboxNode, selectAllVisibleAlertsLabel),
                selectedRowKeys: selectedAlertIds,
                onChange: (keys) => {
                  const normalizedIds: number[] = [];
                  for (const key of keys) {
                    const id = Number(key);
                    if (Number.isSafeInteger(id) && id > 0) normalizedIds.push(id);
                  }
                  setSelectedAlertIds(normalizedIds);
                },
                getCheckboxProps: (record) => {
                  const selectionLabel = t('pages.alertAdmin.selectAlertRow', { alert: alertDisplayLabel(record) });
                  return {
                    disabled: record.status === 'RESOLVED' || (!canResolveAlerts && record.status !== 'OPEN'),
                    'aria-label': selectionLabel,
                    title: selectionLabel,
                  };
                },
              } : undefined}
              pagination={{ pageSize: 10 }}
              scroll={{ x: 1280 }}
              expandable={{
                expandedRowRender: (record) => (
                  <div className="alert-management__expanded">
                    <span>{t('pages.alertAdmin.source')}: {alertSourceLabels[record.source as keyof typeof alertSourceLabels] || record.source}</span>
                    <span>{t('pages.alertAdmin.firstSeen')}: {formatTime(record.firstSeenAt)}</span>
                    <span>{t('pages.alertAdmin.acknowledgedBy')}: {record.acknowledgedBy || '-'}</span>
                    <span>{t('pages.alertAdmin.resolvedBy')}: {record.resolvedBy || '-'}</span>
                    <span>{t('pages.alertAdmin.fingerprint')}: {record.fingerprint}</span>
                    <span>{t('pages.alertAdmin.metadata')}: {record.metadata || '-'}</span>
                  </div>
                ),
              }}
            />
          ) : (
            <ShopEmpty
              description={(
                <ShopSpace direction="vertical" size={8}>
                  <Text>{t('pages.alertAdmin.empty')}</Text>
                  <Text type="secondary">{t('pages.alertAdmin.emptyFiltered')}</Text>
                  <ShopSpace wrap>
                    <ShopButton
                      size="small"
                      type={status === 'ALL' ? 'primary' : 'default'}
                      aria-pressed={status === 'ALL'}
                      aria-label={allAlertsFilterLabel}
                      title={allAlertsFilterLabel}
                      onClick={() => applyStatusFilter('ALL')}
                    >
                      {t('pages.alertAdmin.showAll')}
                    </ShopButton>
                    <ShopButton
                      size="small"
                      type={status === 'OPEN' ? 'primary' : 'default'}
                      aria-pressed={status === 'OPEN'}
                      aria-label={openAlertsFilterLabel}
                      title={openAlertsFilterLabel}
                      onClick={() => applyStatusFilter('OPEN')}
                    >
                      {t('pages.alertAdmin.showOpen')}
                    </ShopButton>
                    <ShopButton
                      size="small"
                      type={status === 'ACKNOWLEDGED' ? 'primary' : 'default'}
                      aria-pressed={status === 'ACKNOWLEDGED'}
                      aria-label={acknowledgedAlertsFilterLabel}
                      title={acknowledgedAlertsFilterLabel}
                      onClick={() => applyStatusFilter('ACKNOWLEDGED')}
                    >
                      {t('pages.alertAdmin.showAcknowledged')}
                    </ShopButton>
                    <ShopButton
                      size="small"
                      type={status === 'RESOLVED' ? 'primary' : 'default'}
                      aria-pressed={status === 'RESOLVED'}
                      aria-label={resolvedAlertsFilterLabel}
                      title={resolvedAlertsFilterLabel}
                      onClick={() => applyStatusFilter('RESOLVED')}
                    >
                      {t('pages.alertAdmin.showResolved')}
                    </ShopButton>
                  </ShopSpace>
                </ShopSpace>
              )}
            />
          )}
        </ShopCard>
          </>
        )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default AlertManagement;
