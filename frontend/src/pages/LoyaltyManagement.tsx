import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table } from 'antd';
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
  AdminLoyaltySummary,
  LoyaltyTier,
} from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { useDebounce } from '../hooks/useDebounce';
import {
  LOYALTY_ADJUST_PERMISSION,
  LOYALTY_PAGE_PERMISSION,
  USERS_PAGE_PERMISSION,
  getEffectiveRole,
  hasAdminPermission,
} from '../utils/roles';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import AdminUserLoyaltyModal from '../components/AdminUserLoyaltyModal';
import PageError from '../components/PageError';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopCard from '../components/ShopCard';
import ShopDivider from '../components/ShopDivider';
import ShopEmpty from '../components/ShopEmpty';
import ShopInput from '../components/ShopInput';
import ShopSelect from '../components/ShopSelect';
import ShopSpace from '../components/ShopSpace';
import ShopTag from '../components/ShopTag';
import ShopTypography from '../components/ShopTypography';
import message from '../components/ShopMessage';
import './LoyaltyManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;

const DEFAULT_LOYALTY_PAGE_SIZE = 20;
const LOYALTY_TIERS: readonly LoyaltyTier[] = ['BRONZE', 'SILVER', 'GOLD', 'PAW_VIP'];
const LOYALTY_TIER_COLORS: Record<string, string> = {
  BRONZE: 'default',
  SILVER: 'cyan',
  GOLD: 'gold',
  PAW_VIP: 'purple',
};

type TierFilterValue = 'ALL' | LoyaltyTier;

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
  const [exportingCsv, setExportingCsv] = useState(false);

  const mountedRef = useRef(true);
  const exportingCsvRef = useRef(false);
  const pageSizeRef = useRef(DEFAULT_LOYALTY_PAGE_SIZE);
  const fetchSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const languageRef = useRef(language);
  const tRef = useRef(t);

  languageRef.current = language;
  tRef.current = t;

  const canViewLoyalty = hasAdminPermission(adminPermissions, currentRole, LOYALTY_PAGE_PERMISSION);
  const canAdjustLoyalty = hasAdminPermission(adminPermissions, currentRole, LOYALTY_ADJUST_PERMISSION);
  const canViewUsers = hasAdminPermission(adminPermissions, currentRole, USERS_PAGE_PERMISSION);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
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
      const errorMessage = getApiErrorMessage(error, tRef.current('pages.adminLoyalty.loadFailed'), languageRef.current);
      setPermissionError(errorMessage);
      setPermissionStatus('error');
    }
  }, []);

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
        const errorMessage = getApiErrorMessage(error, tRef.current('pages.adminLoyalty.loadFailed'), languageRef.current);
        setPermissionError(errorMessage);
        setPermissionStatus('error');
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, []);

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
        setLoadError(getApiErrorMessage(summaryResult.reason, tRef.current('pages.adminLoyalty.loadFailed'), languageRef.current));
      }
      setSnapshotLoaded(true);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, tRef.current('pages.adminLoyalty.loadFailed'), languageRef.current);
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
  }, [debouncedKeyword, tierFilter]);

  useEffect(() => {
    if (permissionStatus !== 'ready' || !canViewLoyalty) return;
    void fetchLoyaltyConsole(1, pageSizeRef.current);
  }, [canViewLoyalty, fetchLoyaltyConsole, permissionStatus]);

  const openAdjustModal = useCallback((account: AdminLoyaltyAccountItem) => {
    setSelectedAccount(account);
  }, []);

  const closeAdjustModal = useCallback(() => {
    setSelectedAccount(null);
  }, []);

  const selectedLoyaltyUser = useMemo(() => (
    selectedAccount
      ? {
          id: selectedAccount.userId,
          username: selectedAccount.username || selectedAccount.email || `#${selectedAccount.userId}`,
        }
      : null
  ), [selectedAccount]);

  const handleLoyaltyAdjusted = useCallback(async () => {
    await fetchLoyaltyConsole(pageState.page, pageState.size);
  }, [fetchLoyaltyConsole, pageState.page, pageState.size]);

  const handleExportCsv = async () => {
    if (!mountedRef.current || exportingCsvRef.current) return;
    if (accounts.length === 0 && pageState.total === 0) {
      message.info(t('pages.adminLoyalty.emptyAccounts'));
      return;
    }
    exportingCsvRef.current = true;
    setExportingCsv(true);
    try {
      const response = await adminApi.exportLoyaltyAccountsCsv({
        tier: tierFilter === 'ALL' ? undefined : tierFilter,
        keyword: keyword.trim() || undefined,
      });
      if (!mountedRef.current) return;
      const blob = response.data instanceof Blob
        ? response.data
        : new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'loyalty-accounts.csv';
      link.click();
      URL.revokeObjectURL(url);
      const exportedCount = response.rowCount > 0 ? response.rowCount : pageState.total;
      if (response.truncated) {
        message.warning(t('pages.adminLoyalty.exportTruncated', { count: exportedCount }));
      } else {
        message.success(t('pages.adminLoyalty.exportSuccess', { count: exportedCount }));
      }
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.adminLoyalty.exportFailed'), language));
    } finally {
      exportingCsvRef.current = false;
      if (mountedRef.current) {
        setExportingCsv(false);
      }
    }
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
            {canViewUsers ? (
              <ShopButton
                size="small"
                icon={<UserOutlined />}
                aria-label={viewUserAriaLabel}
                title={viewUserAriaLabel}
                onClick={() => navigate(`/admin/users?keyword=${encodeURIComponent(userDeepLinkKeyword)}`)}
              >
                {t('pages.adminLoyalty.viewUserButton')}
              </ShopButton>
            ) : null}
          </ShopSpace>
        );
      },
    },
  ], [canViewUsers, formatMoney, navigate, openAdjustModal, t]);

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
            loading={exportingCsv}
            disabled={loading || exportingCsv || (accounts.length === 0 && pageState.total === 0)}
            onClick={() => { void handleExportCsv(); }}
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
              ...(canViewUsers
                ? [{
                    key: 'users',
                    label: t('adminLayout.users'),
                    onClick: () => navigate('/admin/users'),
                    type: 'default' as const,
                  }]
                : []),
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
            className="loyalty-management-page__table admin-shared-card-table"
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

      <AdminUserLoyaltyModal
        open={Boolean(selectedLoyaltyUser)}
        user={selectedLoyaltyUser}
        canAdjust={canAdjustLoyalty}
        onClose={closeAdjustModal}
        onAdjusted={handleLoyaltyAdjusted}
        testIds={{
          body: 'loyalty-console-modal',
          pointsBalance: 'loyalty-console-modal-balance',
          noAdjustPermission: 'loyalty-console-no-adjust-permission',
        }}
        formatPointsWithLocale
      />
    </div>
  );
};

export default LoyaltyManagement;
