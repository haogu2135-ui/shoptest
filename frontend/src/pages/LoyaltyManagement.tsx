import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import {
  CrownOutlined,
  DownloadOutlined,
  GiftOutlined,
  ReloadOutlined,
  SearchOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type {
  AdminLoyaltyAccountItem,
  AdminLoyaltyLedgerEntry,
  AdminLoyaltySummary,
  AdminUserLoyaltyResponse,
  LoyaltyTier,
} from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { useDebounce } from '../hooks/useDebounce';
import {
  LOYALTY_ADJUST_PERMISSION,
  LOYALTY_PAGE_PERMISSION,
  getEffectiveRole,
  hasAdminPermission,
} from '../utils/roles';
import { csvRow } from '../utils/csvExport';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import PageError from '../components/PageError';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopCard from '../components/ShopCard';
import ShopDivider from '../components/ShopDivider';
import ShopEmpty from '../components/ShopEmpty';
import ShopInput from '../components/ShopInput';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopSelect from '../components/ShopSelect';
import ShopSpace from '../components/ShopSpace';
import ShopTag from '../components/ShopTag';
import ShopTypography from '../components/ShopTypography';
import message from '../components/ShopMessage';
import './LoyaltyManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;

const DEFAULT_LOYALTY_PAGE_SIZE = 20;
const LOYALTY_LEDGER_PAGE_SIZE = 10;
const LOYALTY_TIERS: readonly LoyaltyTier[] = ['BRONZE', 'SILVER', 'GOLD', 'PAW_VIP'];
const LOYALTY_TIER_COLORS: Record<string, string> = {
  BRONZE: 'default',
  SILVER: 'cyan',
  GOLD: 'gold',
  PAW_VIP: 'purple',
};
const LOYALTY_EVENT_LABEL_KEYS = new Set(['ORDER_EARN', 'ORDER_CLAWBACK', 'REDEEM_COUPON', 'ADMIN_ADJUST']);

type TierFilterValue = 'ALL' | LoyaltyTier;

type LoyaltyAdjustFormValues = {
  pointsDelta?: number | null;
  reason?: string;
};

const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const loyaltyTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

const LoyaltyManagement: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();

  const [permissionStatus, setPermissionStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [currentRole, setCurrentRole] = useState('');
  const [adminPermissions, setAdminPermissions] = useState<string[]>([]);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  const [summary, setSummary] = useState<AdminLoyaltySummary | null>(null);
  const [accounts, setAccounts] = useState<AdminLoyaltyAccountItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [snapshotLoaded, setSnapshotLoaded] = useState(false);

  const [tierFilter, setTierFilter] = useState<TierFilterValue>('ALL');
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebounce(keyword.trim(), 300);
  const [pageState, setPageState] = useState({ page: 1, size: DEFAULT_LOYALTY_PAGE_SIZE, total: 0 });

  const [selectedAccount, setSelectedAccount] = useState<AdminLoyaltyAccountItem | null>(null);
  const [userLoyalty, setUserLoyalty] = useState<AdminUserLoyaltyResponse | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [adjusting, setAdjusting] = useState(false);
  const [adjustForm] = Form.useForm<LoyaltyAdjustFormValues>();

  const mountedRef = useRef(true);
  const pageSizeRef = useRef(DEFAULT_LOYALTY_PAGE_SIZE);
  const fetchSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const modalFetchSeqRef = useRef(0);
  const modalAbortRef = useRef<AbortController | null>(null);
  const adjustIdempotencyKeyRef = useRef('');

  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const canViewLoyalty = hasAdminPermission(adminPermissions, currentRole, LOYALTY_PAGE_PERMISSION);
  const canAdjustLoyalty = hasAdminPermission(adminPermissions, currentRole, LOYALTY_ADJUST_PERMISSION);

  const formatLoyaltyEventLabel = useCallback((eventType?: string) => {
    const normalized = String(eventType || '').trim().toUpperCase();
    if (LOYALTY_EVENT_LABEL_KEYS.has(normalized)) {
      return t(`pages.adminLoyalty.eventLabels.${normalized}`);
    }
    return normalized || '-';
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
      modalFetchSeqRef.current += 1;
      fetchAbortRef.current?.abort();
      modalAbortRef.current?.abort();
      fetchAbortRef.current = null;
      modalAbortRef.current = null;
    };
  }, []);

  const loadPermissions = useCallback(async () => {
    const abortController = createApiAbortController();
    setPermissionStatus('loading');
    setPermissionError(null);
    try {
      const response = await adminApi.getMyPermissions({ signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted) return;
      setCurrentRole(getEffectiveRole(response.data?.role, response.data?.roleCode));
      setAdminPermissions(response.data?.permissions || []);
      setPermissionStatus('ready');
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted) return;
      const errorMessage = getApiErrorMessage(error, t('pages.adminLoyalty.loadFailed'), language);
      setPermissionError(errorMessage);
      setPermissionStatus('error');
    }
  }, [language, t]);

  useEffect(() => {
    let disposed = false;
    const abortController = createApiAbortController();
    setPermissionStatus('loading');
    setPermissionError(null);
    adminApi.getMyPermissions({ signal: abortController.signal })
      .then((response) => {
        if (disposed || abortController.signal.aborted) return;
        setCurrentRole(getEffectiveRole(response.data?.role, response.data?.roleCode));
        setAdminPermissions(response.data?.permissions || []);
        setPermissionStatus('ready');
      })
      .catch((error: unknown) => {
        if (disposed || abortController.signal.aborted) return;
        const errorMessage = getApiErrorMessage(error, t('pages.adminLoyalty.loadFailed'), language);
        setPermissionError(errorMessage);
        setPermissionStatus('error');
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [language, t]);

  const fetchLoyaltyConsole = useCallback(async (
    page = 1,
    size = pageSizeRef.current,
    keywordOverride?: string,
    tierOverride?: TierFilterValue,
  ) => {
    const requestSeq = fetchSeqRef.current + 1;
    fetchSeqRef.current = requestSeq;
    fetchAbortRef.current?.abort();
    const abortController = createApiAbortController();
    fetchAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && fetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;

    const resolvedKeyword = (keywordOverride !== undefined ? keywordOverride : debouncedKeyword).trim() || undefined;
    const resolvedTier = tierOverride !== undefined ? tierOverride : tierFilter;
    const apiTier = resolvedTier === 'ALL' ? undefined : resolvedTier;

    setLoading(true);
    try {
      const [accountsResult, summaryResult] = await Promise.allSettled([
        adminApi.getLoyaltyAccounts(
          {
            page: Math.max(0, page - 1),
            size,
            tier: apiTier,
            keyword: resolvedKeyword,
          },
          { signal: abortController.signal },
        ),
        adminApi.getLoyaltySummary({ signal: abortController.signal }),
      ]);
      if (!isCurrentRequest()) return;
      if (accountsResult.status === 'rejected') {
        throw accountsResult.reason;
      }
      const accountsData = accountsResult.value.data;
      setAccounts(Array.isArray(accountsData?.items) ? accountsData.items : []);
      const resolvedSize = accountsData?.size || size;
      pageSizeRef.current = resolvedSize;
      setPageState({
        page: (accountsData?.page ?? Math.max(0, page - 1)) + 1,
        size: resolvedSize,
        total: accountsData?.total || 0,
      });
      if (summaryResult.status === 'fulfilled') {
        setSummary(summaryResult.value.data || null);
        setLoadError(null);
      } else {
        reportNonBlockingError('LoyaltyManagement.fetchSummary', summaryResult.reason);
        setLoadError(getApiErrorMessage(summaryResult.reason, t('pages.adminLoyalty.loadFailed'), language));
      }
      setSnapshotLoaded(true);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.adminLoyalty.loadFailed'), language);
      setLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (fetchAbortRef.current === abortController) {
        fetchAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLoading(false);
      }
    }
  }, [debouncedKeyword, language, t, tierFilter]);

  useEffect(() => {
    if (permissionStatus !== 'ready' || !canViewLoyalty) return;
    void fetchLoyaltyConsole(1, pageSizeRef.current);
  }, [canViewLoyalty, fetchLoyaltyConsole, permissionStatus]);

  const loadUserLoyaltyDetail = useCallback(async (userId: number, page = 1) => {
    const requestSeq = modalFetchSeqRef.current + 1;
    modalFetchSeqRef.current = requestSeq;
    modalAbortRef.current?.abort();
    const abortController = createApiAbortController();
    modalAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && modalFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;

    setModalLoading(true);
    setModalError(null);
    try {
      const response = await adminApi.getUserLoyalty(
        userId,
        { page: Math.max(0, page - 1), size: LOYALTY_LEDGER_PAGE_SIZE },
        { signal: abortController.signal },
      );
      if (!isCurrentRequest()) return;
      setUserLoyalty(response.data);
      setLedgerPage(page);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.adminLoyalty.loadFailed'), language);
      setModalError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (modalAbortRef.current === abortController) {
        modalAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setModalLoading(false);
      }
    }
  }, [language, t]);

  const openAdjustModal = useCallback((account: AdminLoyaltyAccountItem) => {
    setSelectedAccount(account);
    setUserLoyalty(null);
    setModalError(null);
    setLedgerPage(1);
    adjustIdempotencyKeyRef.current = '';
    adjustForm.resetFields();
    void loadUserLoyaltyDetail(account.userId, 1);
  }, [adjustForm, loadUserLoyaltyDetail]);

  const closeAdjustModal = useCallback(() => {
    if (adjusting) return;
    modalFetchSeqRef.current += 1;
    modalAbortRef.current?.abort();
    modalAbortRef.current = null;
    adjustIdempotencyKeyRef.current = '';
    setSelectedAccount(null);
    setUserLoyalty(null);
    setModalError(null);
    setModalLoading(false);
    adjustForm.resetFields();
  }, [adjustForm, adjusting]);

  const handleAdjustSubmit = async () => {
    if (!selectedAccount || adjusting) return;
    if (!canAdjustLoyalty) {
      message.error(t('pages.adminLoyalty.noAdjustPermission'));
      return;
    }
    try {
      const values = await adjustForm.validateFields();
      const rawDelta = Number(values.pointsDelta);
      if (!Number.isInteger(rawDelta) || rawDelta === 0) {
        message.error(t('pages.adminLoyalty.pointsDeltaRequired'));
        return;
      }
      const trimmedReason = String(values.reason || '').trim();
      if (!trimmedReason) {
        message.error(t('pages.adminLoyalty.reasonRequired'));
        return;
      }
      if (!adjustIdempotencyKeyRef.current) {
        adjustIdempotencyKeyRef.current = `adm-loyalty-${selectedAccount.userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }
      setAdjusting(true);
      const response = await adminApi.adjustUserLoyalty(selectedAccount.userId, {
        pointsDelta: rawDelta,
        reason: trimmedReason,
        idempotencyKey: adjustIdempotencyKeyRef.current,
      });
      if (!mountedRef.current) return;
      adjustIdempotencyKeyRef.current = '';
      adjustForm.resetFields();
      if (response.data?.idempotentReplay) {
        message.info(t('pages.adminLoyalty.adjustReplayNotice'));
      } else {
        const signedDelta = rawDelta > 0 ? `+${rawDelta}` : String(rawDelta);
        message.success(t('pages.adminLoyalty.adjustSuccess', {
          delta: signedDelta,
          balance: response.data?.account?.pointsBalance ?? 0,
        }));
      }
      await Promise.all([
        loadUserLoyaltyDetail(selectedAccount.userId, 1),
        fetchLoyaltyConsole(pageState.page, pageState.size),
      ]);
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.adminLoyalty.adjustFailed'), language));
    } finally {
      if (mountedRef.current) {
        setAdjusting(false);
      }
    }
  };

  const handleExportCsv = () => {
    if (accounts.length === 0) {
      message.info(t('pages.adminLoyalty.emptyAccounts'));
      return;
    }
    const header = [
      'userId',
      'username',
      'email',
      'tier',
      'tierMultiplier',
      'pointsBalance',
      'lifetimePoints',
      'lifetimeSpend',
      'updatedAt',
    ];
    const rows = accounts.map((item) => [
      item.userId,
      item.username,
      item.email || '',
      item.tier,
      item.tierMultiplier,
      item.pointsBalance,
      item.lifetimePoints,
      Number(item.lifetimeSpend || 0).toFixed(2),
      item.updatedAt || '',
    ]);
    const csv = [header, ...rows].map((row) => csvRow(row)).join('\r\n');
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'loyalty-accounts.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const pageLabel = t('pages.adminLoyalty.title');
  const paginationItemRender = useMemo(() => buildPaginationItemRender(
    `${t('common.previousPage')}: ${pageLabel}`,
    `${t('common.nextPage')}: ${pageLabel}`,
    `${t('common.previousPages')}: ${pageLabel}`,
    `${t('common.nextPages')}: ${pageLabel}`,
  ), [pageLabel, t]);

  const tierOptions = useMemo(() => [
    { value: 'ALL', label: t('pages.adminLoyalty.filterTierAll') },
    ...LOYALTY_TIERS.map((tier) => ({ value: tier, label: tier })),
  ], [t]);

  const hasActiveFilter = tierFilter !== 'ALL' || keyword.trim().length > 0;
  const resetFilters = () => {
    setTierFilter('ALL');
    setKeyword('');
  };

  const selectedLabel = selectedAccount?.username || selectedAccount?.email || (selectedAccount ? `#${selectedAccount.userId}` : '');
  const modalTitle = t('pages.adminLoyalty.modalTitle', { user: selectedLabel });

  const columns = useMemo(() => [
    {
      title: 'ID',
      dataIndex: 'userId',
      key: 'userId',
      width: 72,
      onCell: () => loyaltyTableCell('ID'),
    },
    {
      title: t('pages.adminUsers.username'),
      dataIndex: 'username',
      key: 'username',
      width: 160,
      onCell: () => loyaltyTableCell(t('pages.adminUsers.username')),
      render: (value: string, record: AdminLoyaltyAccountItem) => (
        <Text strong>{value || `#${record.userId}`}</Text>
      ),
    },
    {
      title: t('pages.adminUsers.email'),
      dataIndex: 'email',
      key: 'email',
      width: 210,
      onCell: () => loyaltyTableCell(t('pages.adminUsers.email')),
      render: (value?: string | null) => value || '-',
    },
    {
      title: t('pages.adminLoyalty.tierColumn'),
      dataIndex: 'tier',
      key: 'tier',
      width: 150,
      onCell: () => loyaltyTableCell(t('pages.adminLoyalty.tierColumn')),
      render: (tier: LoyaltyTier, record: AdminLoyaltyAccountItem) => (
        <ShopTag color={LOYALTY_TIER_COLORS[tier] || 'default'}>
          {tier} ({record.tierMultiplier}x)
        </ShopTag>
      ),
    },
    {
      title: t('pages.adminLoyalty.pointsColumn'),
      dataIndex: 'pointsBalance',
      key: 'pointsBalance',
      width: 120,
      align: 'right' as const,
      onCell: () => loyaltyTableCell(t('pages.adminLoyalty.pointsColumn')),
      render: (points: number) => (
        <strong className="loyalty-management-page__pointsValue">
          {Number(points || 0).toLocaleString()}
        </strong>
      ),
    },
    {
      title: t('pages.adminLoyalty.lifetimePointsColumn'),
      dataIndex: 'lifetimePoints',
      key: 'lifetimePoints',
      width: 120,
      align: 'right' as const,
      onCell: () => loyaltyTableCell(t('pages.adminLoyalty.lifetimePointsColumn')),
      render: (points: number) => Number(points || 0).toLocaleString(),
    },
    {
      title: t('pages.adminLoyalty.lifetimeSpend'),
      dataIndex: 'lifetimeSpend',
      key: 'lifetimeSpend',
      width: 140,
      align: 'right' as const,
      onCell: () => loyaltyTableCell(t('pages.adminLoyalty.lifetimeSpend')),
      render: (spend: number) => (
        <span className="commerce-money">{formatMoney(Number(spend || 0))}</span>
      ),
    },
    {
      title: t('common.actions'),
      key: 'actions',
      width: 220,
      onCell: () => loyaltyTableCell(t('common.actions')),
      render: (_: unknown, record: AdminLoyaltyAccountItem) => {
        const memberLabel = record.username || record.email || `#${record.userId}`;
        const userDeepLinkKeyword = record.username || record.email || String(record.userId);
        const adjustAriaLabel = `${t('pages.adminLoyalty.adjustButton')}: ${memberLabel}`;
        const viewUserAriaLabel = `${t('pages.adminLoyalty.viewUserButton')}: ${memberLabel}`;
        return (
          <ShopSpace size="small" wrap className="loyalty-management-page__tableActions">
            <ShopButton
              size="small"
              type="primary"
              icon={<GiftOutlined />}
              aria-label={adjustAriaLabel}
              title={adjustAriaLabel}
              onClick={() => openAdjustModal(record)}
            >
              {t('pages.adminLoyalty.adjustButton')}
            </ShopButton>
            <ShopButton
              size="small"
              icon={<UserOutlined />}
              aria-label={viewUserAriaLabel}
              title={viewUserAriaLabel}
              onClick={() => navigate(`/admin/users?keyword=${encodeURIComponent(userDeepLinkKeyword)}`)}
            >
              {t('pages.adminLoyalty.viewUserButton')}
            </ShopButton>
          </ShopSpace>
        );
      },
    },
  ], [formatMoney, navigate, openAdjustModal, t]);

  if (permissionStatus === 'loading') {
    return (
      <div className="loyalty-management-page">
        <Title level={4}>{t('pages.adminLoyalty.title')}</Title>
        <ShopCard
          className="loyalty-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      </div>
    );
  }

  if (permissionStatus === 'error') {
    return (
      <div className="loyalty-management-page">
        <PageError
          title={t('pages.adminLoyalty.loadFailed')}
          description={permissionError || t('pages.adminLoyalty.loadFailed')}
          actions={[
            { key: 'retry', label: t('common.retry'), onClick: () => { void loadPermissions(); }, type: 'primary' },
            { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
          ]}
        />
      </div>
    );
  }

  if (!canViewLoyalty) {
    return (
      <div className="loyalty-management-page" data-testid="loyalty-no-page-permission">
        <PageError
          title={t('adminLayout.noPermission')}
          description={t('pages.adminLoyalty.subtitle')}
          actions={[
            { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'primary' },
          ]}
        />
      </div>
    );
  }

  const showInitialLoading = loading && !snapshotLoaded;
  const snapshotUnavailable = Boolean(loadError) && !snapshotLoaded;

  return (
    <div className="loyalty-management-page">
      <div className="loyalty-management-page__header">
        <div className="loyalty-management-page__headerCopy">
          <Title level={4} className="loyalty-management-page__title">
            <CrownOutlined className="loyalty-management-page__titleIcon" />
            <span>{t('pages.adminLoyalty.title')}</span>
          </Title>
          <Text type="secondary">{t('pages.adminLoyalty.subtitle')}</Text>
        </div>
        <ShopSpace wrap>
          <ShopButton
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => { void fetchLoyaltyConsole(pageState.page, pageState.size); }}
          >
            {t('common.refresh')}
          </ShopButton>
          <ShopButton
            icon={<DownloadOutlined />}
            disabled={loading || accounts.length === 0}
            onClick={handleExportCsv}
          >
            {t('pages.adminLoyalty.exportCsv')}
          </ShopButton>
        </ShopSpace>
      </div>
      <ShopDivider />

      {loadError && snapshotLoaded ? (
        <ShopAlert
          className="loyalty-management-page__alert"
          type="warning"
          showIcon
          message={loadError}
          action={(
            <ShopButton
              size="small"
              type="primary"
              loading={loading}
              onClick={() => { void fetchLoyaltyConsole(pageState.page, pageState.size); }}
            >
              {t('common.retry')}
            </ShopButton>
          )}
        />
      ) : null}

      {snapshotUnavailable ? (
        <div className="loyalty-management-page__error" data-admin-loyalty-load-recovery="true">
          <PageError
            title={t('pages.adminLoyalty.loadFailed')}
            description={loadError || t('pages.adminLoyalty.loadFailed')}
            actions={[
              {
                key: 'retry',
                label: t('common.retry'),
                onClick: () => { void fetchLoyaltyConsole(pageState.page, pageState.size); },
                type: 'primary',
              },
              {
                key: 'dashboard',
                label: t('pages.adminDashboard.title'),
                onClick: () => navigate('/admin'),
                type: 'default',
              },
              {
                key: 'users',
                label: t('adminLayout.users'),
                onClick: () => navigate('/admin/users'),
                type: 'default',
              },
            ]}
          />
        </div>
      ) : null}

      {showInitialLoading ? (
        <ShopCard
          className="loyalty-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {!showInitialLoading && !snapshotUnavailable ? (
        <>
          <section className="loyalty-management-page__kpiStrip" aria-label={t('pages.adminLoyalty.summaryTitle')}>
            <div className="loyalty-management-page__kpiCard" data-testid="loyalty-kpi-total-accounts">
              <TeamOutlined />
              <strong>{Number(summary?.totalAccounts ?? pageState.total).toLocaleString()}</strong>
              <span>{t('pages.adminLoyalty.totalAccounts')}</span>
            </div>
            <div className="loyalty-management-page__kpiCard" data-testid="loyalty-kpi-active-points">
              <CrownOutlined />
              <strong>{Number(summary?.activePointsTotal ?? 0).toLocaleString()}</strong>
              <span>{t('pages.adminLoyalty.activePoints')}</span>
            </div>
            <div className="loyalty-management-page__kpiCard" data-testid="loyalty-kpi-lifetime-issued">
              <GiftOutlined />
              <strong>{Number(summary?.lifetimeIssuedPoints ?? 0).toLocaleString()}</strong>
              <span>{t('pages.adminLoyalty.lifetimeIssued')}</span>
            </div>
            <div className="loyalty-management-page__kpiCard" data-testid="loyalty-kpi-lifetime-redeemed">
              <GiftOutlined />
              <strong>{Number(summary?.lifetimeRedeemedPoints ?? 0).toLocaleString()}</strong>
              <span>{t('pages.adminLoyalty.lifetimeRedeemed')}</span>
            </div>
            <div className="loyalty-management-page__kpiCard" data-testid="loyalty-kpi-lifetime-spend">
              <CrownOutlined />
              <strong className="commerce-money">{formatMoney(Number(summary?.lifetimeSpendTotal ?? 0))}</strong>
              <span>{t('pages.adminLoyalty.lifetimeSpend')}</span>
            </div>
          </section>

          {summary?.tierCounts ? (
            <div className="loyalty-management-page__tierChips" role="group" aria-label={t('pages.adminLoyalty.tierColumn')}>
              <button
                type="button"
                className={`loyalty-management-page__tierChip ${tierFilter === 'ALL' ? 'is-active' : ''}`}
                aria-pressed={tierFilter === 'ALL'}
                onClick={() => setTierFilter('ALL')}
              >
                <span>{t('pages.adminLoyalty.filterTierAll')}</span>
                <strong>{Number(summary.totalAccounts ?? 0).toLocaleString()}</strong>
              </button>
              {LOYALTY_TIERS.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  className={`loyalty-management-page__tierChip ${tierFilter === tier ? 'is-active' : ''}`}
                  aria-pressed={tierFilter === tier}
                  onClick={() => setTierFilter(tier)}
                >
                  <span>{tier}</span>
                  <strong>{Number(summary.tierCounts?.[tier] ?? 0).toLocaleString()}</strong>
                </button>
              ))}
            </div>
          ) : null}

          <ShopCard className="loyalty-management-page__toolbar">
            <ShopSpace wrap className="loyalty-management-page__filters">
              <ShopInput
                allowClear
                prefix={<SearchOutlined />}
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void fetchLoyaltyConsole(1, pageSizeRef.current, keyword.trim(), tierFilter);
                  }
                }}
                placeholder={t('pages.adminLoyalty.searchPlaceholder')}
                aria-label={`${pageLabel}: ${t('pages.adminLoyalty.searchPlaceholder')}`}
                title={`${pageLabel}: ${t('pages.adminLoyalty.searchPlaceholder')}`}
                className="loyalty-management-page__keywordInput"
              />
              <ShopSelect
                value={tierFilter}
                onChange={(value) => setTierFilter((value as TierFilterValue) || 'ALL')}
                className="loyalty-management-page__tierSelect"
                ariaLabel={`${pageLabel}: ${t('pages.adminLoyalty.tierColumn')}`}
                title={`${pageLabel}: ${t('pages.adminLoyalty.tierColumn')}`}
                popupClassName="shop-mobile-popup-layer"
                options={tierOptions}
              />
              <ShopButton
                type="primary"
                icon={<SearchOutlined />}
                loading={loading}
                onClick={() => { void fetchLoyaltyConsole(1, pageState.size, keyword.trim(), tierFilter); }}
              >
                {t('common.search')}
              </ShopButton>
              {hasActiveFilter ? (
                <ShopButton onClick={resetFilters}>
                  {t('common.resetFilters')}
                </ShopButton>
              ) : null}
            </ShopSpace>
          </ShopCard>

          <Table
            className="loyalty-management-page__table"
            columns={columns}
            dataSource={accounts}
            rowKey="userId"
            loading={loading}
            bordered
            size="middle"
            scroll={{ x: 1120 }}
            locale={{
              emptyText: (
                <ShopEmpty description={t('pages.adminLoyalty.emptyAccounts')}>
                  {hasActiveFilter ? (
                    <ShopButton onClick={resetFilters}>{t('common.resetFilters')}</ShopButton>
                  ) : null}
                </ShopEmpty>
              ),
            }}
            pagination={{
              current: pageState.page,
              pageSize: pageState.size,
              total: pageState.total,
              pageSizeOptions: [10, 20, 50, 100],
              showSizeChanger: true,
              showTotal: (total) => t('common.tableTotal', { count: total }),
              itemRender: paginationItemRender,
              onChange: (nextPage, nextSize) => { void fetchLoyaltyConsole(nextPage, nextSize); },
            }}
          />
        </>
      ) : null}

      <ShopModal
        className="profile-mobile-safe-modal loyalty-management-page__modal"
        title={modalTitle}
        open={Boolean(selectedAccount)}
        onClose={closeAdjustModal}
        footer={null}
        width={760}
        maskClosable={!adjusting}
        closable={!adjusting}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="loyalty-management-page__modalBody" data-testid="loyalty-console-modal">
          {modalError ? (
            <ShopAlert
              type="error"
              showIcon
              message={modalError}
              action={selectedAccount ? (
                <ShopButton
                  size="small"
                  icon={<ReloadOutlined />}
                  onClick={() => { void loadUserLoyaltyDetail(selectedAccount.userId, ledgerPage); }}
                >
                  {t('common.retry')}
                </ShopButton>
              ) : undefined}
            />
          ) : null}

          {userLoyalty?.account ? (
            <div className="loyalty-management-page__modalSummary">
              <div className="loyalty-management-page__modalStat">
                <span>{t('pages.adminLoyalty.tierColumn')}</span>
                <ShopTag color={LOYALTY_TIER_COLORS[userLoyalty.account.tier] || 'default'}>
                  {userLoyalty.account.tier} ({userLoyalty.account.tierMultiplier}x)
                </ShopTag>
              </div>
              <div className="loyalty-management-page__modalStat">
                <span>{t('pages.adminLoyalty.pointsColumn')}</span>
                <strong data-testid="loyalty-console-modal-balance">
                  {Number(userLoyalty.account.pointsBalance || 0).toLocaleString()}
                </strong>
              </div>
              <div className="loyalty-management-page__modalStat">
                <span>{t('pages.adminLoyalty.lifetimePointsColumn')}</span>
                <strong>{Number(userLoyalty.account.lifetimePoints || 0).toLocaleString()}</strong>
              </div>
              <div className="loyalty-management-page__modalStat">
                <span>{t('pages.adminLoyalty.lifetimeSpend')}</span>
                <strong className="commerce-money">{formatMoney(Number(userLoyalty.account.lifetimeSpend || 0))}</strong>
              </div>
            </div>
          ) : null}

          <section className="loyalty-management-page__modalSection">
            <div className="loyalty-management-page__modalSectionHeader">
              <Title level={5}>{t('pages.adminLoyalty.adjustTitle')}</Title>
            </div>
            {canAdjustLoyalty ? (
              <Form
                form={adjustForm}
                layout="vertical"
                className="loyalty-management-page__adjustForm"
                onValuesChange={() => { adjustIdempotencyKeyRef.current = ''; }}
              >
                <div className="loyalty-management-page__adjustGrid">
                  <Form.Item
                    name="pointsDelta"
                    label={t('pages.adminLoyalty.pointsDeltaLabel')}
                    rules={[
                      {
                        validator: async (_, value) => {
                          if (value === null || value === undefined || value === '') {
                            throw new Error(t('pages.adminLoyalty.pointsDeltaRequired'));
                          }
                          const parsed = Number(value);
                          if (!Number.isInteger(parsed) || parsed === 0) {
                            throw new Error(t('pages.adminLoyalty.pointsDeltaRequired'));
                          }
                        },
                      },
                    ]}
                  >
                    <ShopInputNumber
                      precision={0}
                      placeholder="100"
                      aria-label={`${modalTitle}: ${t('pages.adminLoyalty.pointsDeltaLabel')}`}
                      title={`${modalTitle}: ${t('pages.adminLoyalty.pointsDeltaLabel')}`}
                    />
                  </Form.Item>
                  <Form.Item
                    name="reason"
                    label={t('pages.adminLoyalty.reasonLabel')}
                    rules={[
                      {
                        validator: async (_, value) => {
                          if (!String(value || '').trim()) {
                            throw new Error(t('pages.adminLoyalty.reasonRequired'));
                          }
                        },
                      },
                    ]}
                  >
                    <ShopInput
                      maxLength={200}
                      showCount
                      placeholder={t('pages.adminLoyalty.reasonPlaceholder')}
                      aria-label={`${modalTitle}: ${t('pages.adminLoyalty.reasonLabel')}`}
                      title={`${modalTitle}: ${t('pages.adminLoyalty.reasonLabel')}`}
                    />
                  </Form.Item>
                </div>
                <ShopButton
                  type="primary"
                  loading={adjusting}
                  disabled={modalLoading || adjusting}
                  onClick={() => { void handleAdjustSubmit(); }}
                >
                  {t('pages.adminLoyalty.adjustSubmit')}
                </ShopButton>
              </Form>
            ) : (
              <ShopAlert
                type="info"
                showIcon
                data-testid="loyalty-console-no-adjust-permission"
                message={t('pages.adminLoyalty.noAdjustPermission')}
              />
            )}
          </section>

          <section className="loyalty-management-page__modalSection">
            <div className="loyalty-management-page__modalSectionHeader">
              <Title level={5}>{t('pages.adminLoyalty.ledgerTitle')}</Title>
              {selectedAccount ? (
                <ShopButton
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={modalLoading}
                  onClick={() => { void loadUserLoyaltyDetail(selectedAccount.userId, ledgerPage); }}
                >
                  {t('common.refresh')}
                </ShopButton>
              ) : null}
            </div>
            <Table
              rowKey="id"
              size="small"
              bordered
              loading={modalLoading}
              dataSource={userLoyalty?.ledger?.items || []}
              locale={{ emptyText: t('pages.adminLoyalty.ledgerEmpty') }}
              scroll={{ x: 560 }}
              pagination={{
                current: ledgerPage,
                pageSize: LOYALTY_LEDGER_PAGE_SIZE,
                total: userLoyalty?.ledger?.total || 0,
                hideOnSinglePage: true,
                onChange: (nextPage) => {
                  if (selectedAccount) {
                    void loadUserLoyaltyDetail(selectedAccount.userId, nextPage);
                  }
                },
              }}
              columns={[
                {
                  title: t('pages.auditLogs.action'),
                  dataIndex: 'eventType',
                  key: 'eventType',
                  width: 150,
                  render: (value: string) => <ShopTag>{formatLoyaltyEventLabel(value)}</ShopTag>,
                },
                {
                  title: t('pages.adminLoyalty.pointsColumn'),
                  dataIndex: 'deltaPoints',
                  key: 'deltaPoints',
                  width: 96,
                  align: 'right' as const,
                  render: (delta: number) => (
                    <strong className={delta >= 0 ? 'loyalty-management-page__delta--pos' : 'loyalty-management-page__delta--neg'}>
                      {delta > 0 ? `+${delta}` : delta}
                    </strong>
                  ),
                },
                {
                  title: t('pages.adminLoyalty.balanceAfterColumn'),
                  dataIndex: 'balanceAfter',
                  key: 'balanceAfter',
                  width: 108,
                  align: 'right' as const,
                },
                {
                  title: t('pages.adminLoyalty.reasonLabel'),
                  dataIndex: 'description',
                  key: 'description',
                  render: (value: string | null | undefined, entry: AdminLoyaltyLedgerEntry) => value || entry.referenceKey || '-',
                },
                {
                  title: t('common.time'),
                  dataIndex: 'createdAt',
                  key: 'createdAt',
                  width: 150,
                  render: (value: string) => formatSafeDateTime(value, dateLocale, '-'),
                },
              ]}
            />
          </section>
        </div>
      </ShopModal>
    </div>
  );
};

export default LoyaltyManagement;
