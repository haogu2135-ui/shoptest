import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table } from 'antd';
import ShopPopconfirm from '../components/ShopPopconfirm';
import type { ColumnsType } from 'antd/es/table';
import { DashboardOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { adminApi } from '../api/admin';
import { createApiAbortController } from '../api';
import type { AdminTrafficControlStatus } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import {
  TRAFFIC_CONTROL_CIRCUIT_RESET_PERMISSION,
  TRAFFIC_CONTROL_RATE_LIMIT_CLEAR_PERMISSION,
} from '../utils/roles';
import ShopButton from '../components/ShopButton';
import ShopSkeleton from '../components/ShopSkeleton';
import ShopEmpty from '../components/ShopEmpty';
import ShopStatistic from '../components/ShopStatistic';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import './TrafficControl.css';

const Text = ShopTypography.Text;
const Title = ShopTypography.Title;

type CircuitRow = AdminTrafficControlStatus['circuits'][number];

const stateColor = (state: string) => {
  if (state === 'OPEN') return 'red';
  if (state === 'HALF_OPEN') return 'gold';
  return 'green';
};

const TrafficControl: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const [status, setStatus] = useState<AdminTrafficControlStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const { hasPermission } = useAdminPermissions();
  const mountedRef = useRef(true);
  const statusFetchSeqRef = useRef(0);
  const statusAbortRef = useRef<AbortController | null>(null);
  const actionRef = useRef(false);
  const [actionPending, setActionPending] = useState(false);
  const canClearRateLimit = hasPermission(TRAFFIC_CONTROL_RATE_LIMIT_CLEAR_PERMISSION);
  const canResetCircuit = hasPermission(TRAFFIC_CONTROL_CIRCUIT_RESET_PERMISSION);
  const actionDisabled = !status || loading || Boolean(loadError) || actionPending;

  const loadStatus = useCallback(async () => {
    const requestSeq = statusFetchSeqRef.current + 1;
    statusFetchSeqRef.current = requestSeq;
    statusAbortRef.current?.abort();
    const abortController = createApiAbortController();
    statusAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && statusFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    setLoading(true);
    try {
      setLoadError(null);
      const response = await adminApi.getTrafficControlStatus({ signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setStatus(response.data);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.trafficControl.loadFailed'), language);
      setLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (statusAbortRef.current === abortController) statusAbortRef.current = null;
      if (shouldUpdateLoading) setLoading(false);
    }
  }, [language, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      statusFetchSeqRef.current += 1;
      statusAbortRef.current?.abort();
      statusAbortRef.current = null;
      actionRef.current = false;
    };
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const resetCircuit = useCallback(async (name?: string) => {
    if (!mountedRef.current || actionRef.current) return;
    if (!canResetCircuit) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    actionRef.current = true;
    setActionPending(true);
    setActing(name || 'all');
    try {
      const response = await adminApi.resetCircuitBreaker(name);
      if (!mountedRef.current) return;
      setLoadError(null);
      setStatus(response.data);
      message.success(name ? t('pages.trafficControl.circuitReset') : t('pages.trafficControl.allCircuitsReset'));
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.trafficControl.circuitResetFailed'), language));
    } finally {
      actionRef.current = false;
      if (mountedRef.current) {
        setActing(null);
        setActionPending(false);
      }
    }
  }, [canResetCircuit, language, t]);

  const clearRateLimit = async () => {
    if (!mountedRef.current || actionRef.current) return;
    if (!canClearRateLimit) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    actionRef.current = true;
    setActionPending(true);
    setActing('rate-limit');
    try {
      const response = await adminApi.clearRateLimitCounters();
      if (!mountedRef.current) return;
      setLoadError(null);
      setStatus(response.data);
      message.success(t('pages.trafficControl.rateLimitCleared'));
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.trafficControl.rateLimitClearFailed'), language));
    } finally {
      actionRef.current = false;
      if (mountedRef.current) {
        setActing(null);
        setActionPending(false);
      }
    }
  };
  const circuitStateLabels = useMemo(() => ({
    OPEN: t('pages.trafficControl.circuitStates.OPEN'),
    HALF_OPEN: t('pages.trafficControl.circuitStates.HALF_OPEN'),
    CLOSED: t('pages.trafficControl.circuitStates.CLOSED'),
  }), [t]);

  const columns: ColumnsType<CircuitRow> = useMemo(() => {
    const baseColumns: ColumnsType<CircuitRow> = [
      {
        title: t('pages.trafficControl.name'),
        dataIndex: 'name',
        key: 'name',
        onCell: () => ({ 'data-label': t('pages.trafficControl.name') } as React.TdHTMLAttributes<HTMLElement>),
        render: (value: string) => <Text strong>{value}</Text>,
      },
      {
        title: t('common.status'),
        dataIndex: 'state',
        key: 'state',
        width: 120,
        onCell: () => ({ 'data-label': t('common.status') } as React.TdHTMLAttributes<HTMLElement>),
        render: (value: string) => <ShopTag color={stateColor(value)}>{circuitStateLabels[value as keyof typeof circuitStateLabels] || value}</ShopTag>,
      },
      {
        title: t('pages.trafficControl.failures'),
        dataIndex: 'failureCount',
        key: 'failureCount',
        width: 90,
        onCell: () => ({ 'data-label': t('pages.trafficControl.failures') } as React.TdHTMLAttributes<HTMLElement>),
      },
      {
        title: t('pages.trafficControl.halfOpenSuccess'),
        dataIndex: 'halfOpenSuccessCount',
        key: 'halfOpenSuccessCount',
        width: 110,
        onCell: () => ({ 'data-label': t('pages.trafficControl.halfOpenSuccess') } as React.TdHTMLAttributes<HTMLElement>),
      },
      {
        title: t('pages.trafficControl.openedUntil'),
        dataIndex: 'openedUntil',
        key: 'openedUntil',
        onCell: () => ({ 'data-label': t('pages.trafficControl.openedUntil') } as React.TdHTMLAttributes<HTMLElement>),
        render: (value?: string) => formatSafeDateTime(value, dateLocale, '-'),
      },
      {
        title: t('pages.trafficControl.lastFailure'),
        dataIndex: 'lastFailureMessage',
        key: 'lastFailureMessage',
        onCell: () => ({ 'data-label': t('pages.trafficControl.lastFailure') } as React.TdHTMLAttributes<HTMLElement>),
        render: (value?: string) => value || '-',
      },
    ];

    if (canResetCircuit) {
      baseColumns.push({
        title: t('common.actions'),
        key: 'action',
        width: 110,
        onCell: () => ({ 'data-label': t('common.actions') } as React.TdHTMLAttributes<HTMLElement>),
        render: (_, row) => {
          const resetActionLabel = `${t('pages.trafficControl.reset')}: ${row.name}`;
          return (
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              title={`${t('pages.trafficControl.reset')} ${row.name}?`}
              description={t('pages.trafficControl.resetCircuitConfirmDescription')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true, disabled: actionDisabled, 'aria-label': resetActionLabel, title: resetActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${resetActionLabel}`, title: `${t('common.cancel')}: ${resetActionLabel}` }}
              onConfirm={() => resetCircuit(row.name)}
              disabled={actionDisabled}
            >
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.rollback} />}
                aria-label={resetActionLabel}
                title={resetActionLabel}
                loading={acting === row.name}
                disabled={actionDisabled}
              >
                {t('pages.trafficControl.reset')}
              </ShopButton>
            </ShopPopconfirm>
          );
        },
      });
    }

    return baseColumns;
  }, [acting, actionDisabled, canResetCircuit, circuitStateLabels, dateLocale, resetCircuit, t]);

  const rateLimit = status?.rateLimit;
  const circuitConfig = status?.circuitBreakerConfig;
  const refreshTrafficActionLabel = `${t('common.refresh')}: ${t('pages.trafficControl.title')}`;
  const clearRateLimitActionLabel = `${t('pages.trafficControl.clearRateLimit')}: ${t('pages.trafficControl.activeBuckets')} ${rateLimit?.activeBuckets || 0}`;
  const resetAllCircuitsActionLabel = `${t('pages.trafficControl.resetAllCircuits')}: ${t('pages.trafficControl.circuitBreakers')} ${status?.circuits?.length || 0}`;

  return (
    <div className="traffic-control">
      <div className="traffic-control__hero">
        <div>
          <Text className="traffic-control__eyebrow">{t('pages.trafficControl.eyebrow')}</Text>
          <Title level={2}>{t('pages.trafficControl.title')}</Title>
          <Text type="secondary">{t('pages.trafficControl.description')}</Text>
        </div>
        <ShopSpace className="traffic-control__actions" wrap>
          <ShopButton icon={<ReloadOutlined />} loading={loading} disabled={actionPending} aria-label={refreshTrafficActionLabel} title={refreshTrafficActionLabel} onClick={loadStatus}>
            {t('common.refresh')}
          </ShopButton>
          {canClearRateLimit ? (
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              title={`${t('pages.trafficControl.clearRateLimit')}?`}
              description={t('pages.trafficControl.clearRateLimitConfirmDescription')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true, disabled: actionDisabled, 'aria-label': clearRateLimitActionLabel, title: clearRateLimitActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${clearRateLimitActionLabel}`, title: `${t('common.cancel')}: ${clearRateLimitActionLabel}` }}
              onConfirm={clearRateLimit}
              disabled={actionDisabled}
            >
              <ShopButton icon={<ShopIcon path={SI.close} />} loading={acting === 'rate-limit'} disabled={actionDisabled} aria-label={clearRateLimitActionLabel} title={clearRateLimitActionLabel}>
                {t('pages.trafficControl.clearRateLimit')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null}
          {canResetCircuit ? (
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              title={`${t('pages.trafficControl.resetAllCircuits')}?`}
              description={t('pages.trafficControl.resetAllCircuitsConfirmDescription')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true, disabled: actionDisabled, 'aria-label': resetAllCircuitsActionLabel, title: resetAllCircuitsActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${resetAllCircuitsActionLabel}`, title: `${t('common.cancel')}: ${resetAllCircuitsActionLabel}` }}
              onConfirm={() => resetCircuit()}
              disabled={actionDisabled}
            >
              <ShopButton type="primary" icon={<ShopIcon path={SI.rollback} />} loading={acting === 'all'} disabled={actionDisabled} aria-label={resetAllCircuitsActionLabel} title={resetAllCircuitsActionLabel}>
                {t('pages.trafficControl.resetAllCircuits')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null}
        </ShopSpace>
      </div>

      {loadError && status ? (
        <ShopAlert
          className="traffic-control__alert"
          type="warning"
          showIcon
          message={loadError}
          description={t('pages.trafficControl.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-traffic-stale-recovery="true">
              <ShopButton size="small" type="primary" onClick={loadStatus} loading={loading}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/system')}>{t('pages.adminDashboard.paymentReturnOps.providerReadinessAction')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {loadError && !status ? (
        <div className="traffic-control__error" data-admin-traffic-load-recovery="true">
          <PageError
            title={t('pages.trafficControl.loadFailed')}
            description={loadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void loadStatus(); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'system', label: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'), onClick: () => navigate('/admin/system'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {loading && !status ? (
        <ShopCard className="traffic-control__card">
          <ShopSkeleton active paragraph={{ rows: 6 }} aria-label={t('common.loading')} />
        </ShopCard>
      ) : (
        <>
        {loadError && !status ? null : <div className="traffic-control__stats">
          <ShopCard>
            <ShopStatistic title={t('pages.trafficControl.rateLimitStatus')} value={rateLimit?.enabled ? t('pages.trafficControl.enabled') : t('pages.trafficControl.disabled')} prefix={<DashboardOutlined />} />
          </ShopCard>
          <ShopCard>
            <ShopStatistic title={t('pages.trafficControl.accepted')} value={rateLimit?.acceptedRequests || 0} />
          </ShopCard>
          <ShopCard>
            <ShopStatistic title={t('pages.trafficControl.rejected')} value={rateLimit?.rejectedRequests || 0} valueStyle={{ color: (rateLimit?.rejectedRequests || 0) > 0 ? '#c2410c' : '#1f8a4c' }} />
          </ShopCard>
          <ShopCard>
            <ShopStatistic title={t('pages.trafficControl.activeBuckets')} value={rateLimit?.activeBuckets || 0} />
          </ShopCard>
        </div>}

        {loadError && !status ? null : <div className="traffic-control__grid">
          <ShopCard title={t('pages.trafficControl.rateLimitConfig')} className="traffic-control__card">
            <div className="traffic-control__configList">
              <span>{t('pages.trafficControl.publicPerMinute')} <strong>{rateLimit?.publicPerMinute ?? '-'}</strong></span>
              <span>{t('pages.trafficControl.authenticatedPerMinute')} <strong>{rateLimit?.authenticatedPerMinute ?? '-'}</strong></span>
              <span>{t('pages.trafficControl.adminPerMinute')} <strong>{rateLimit?.adminPerMinute ?? '-'}</strong></span>
              <span>{t('pages.trafficControl.windowSeconds')} <strong>{rateLimit?.windowSeconds ?? '-'}</strong></span>
            </div>
          </ShopCard>

          <ShopCard title={t('pages.trafficControl.circuitConfig')} className="traffic-control__card">
            <div className="traffic-control__configList">
              <span>{t('pages.trafficControl.circuitStatus')} <ShopTag color={circuitConfig?.enabled ? 'green' : 'default'}>{circuitConfig?.enabled ? t('pages.trafficControl.enabled') : t('pages.trafficControl.disabled')}</ShopTag></span>
              <span>{t('pages.trafficControl.failureThreshold')} <strong>{circuitConfig?.failureThreshold ?? '-'}</strong></span>
              <span>{t('pages.trafficControl.openSeconds')} <strong>{circuitConfig?.openSeconds ?? '-'}</strong></span>
              <span>{t('pages.trafficControl.halfOpenSuccessThreshold')} <strong>{circuitConfig?.halfOpenSuccessThreshold ?? '-'}</strong></span>
            </div>
          </ShopCard>
        </div>}

        {loadError && !status ? null : <ShopAlert
          className="traffic-control__alert"
          type="info"
          showIcon
          message={t('pages.trafficControl.configHint')}
        />}

        {loadError && !status ? null : <ShopCard title={<span><ThunderboltOutlined /> {t('pages.trafficControl.circuitBreakers')}</span>} className="traffic-control__card">
          {status?.circuits?.length ? (
            <Table
              className="admin-shared-card-table"
              rowKey="name"
              columns={columns}
              dataSource={status.circuits}
              pagination={false}
              scroll={{ x: 860 }}
            />
          ) : (
            <ShopEmpty description={t('pages.trafficControl.emptyCircuits')} />
          )}
        </ShopCard>}
        </>
      )}
    </div>
  );
};

export default TrafficControl;
