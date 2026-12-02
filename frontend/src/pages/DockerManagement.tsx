import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CloudServerOutlined, ReloadOutlined, PlayCircleOutlined, PauseCircleOutlined, SyncOutlined } from '@ant-design/icons';
import { adminApi } from '../api/admin';
import { createApiAbortController } from '../api';
import type { AdminDockerContainer, AdminDockerStatus } from '../types';
import { useLanguage } from '../i18n';
import { DOCKER_ACTION_PERMISSION, getEffectiveRole, hasAdminPermission } from '../utils/roles';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import PageError from '../components/PageError';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopCard from '../components/ShopCard';
import ShopConfirm from '../components/ShopConfirm';
import ShopEmpty from '../components/ShopEmpty';
import ShopSpace from '../components/ShopSpace';
import ShopSpin from '../components/ShopSpin';
import ShopStatistic from '../components/ShopStatistic';
import ShopTag from '../components/ShopTag';
import ShopTypography from '../components/ShopTypography';
import message from '../components/ShopMessage';
import './DockerManagement.css';

const Text = ShopTypography.Text;
const Title = ShopTypography.Title;
type DockerAction = 'start' | 'stop' | 'restart';
type DestructiveDockerAction = 'stop' | 'restart';

const resolveDockerDateLocale = (language: string) => (
  language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US'
);

const DockerManagement: React.FC = () => {
  const { t, language } = useLanguage();
  const [status, setStatus] = useState<AdminDockerStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{ container: AdminDockerContainer; action: DestructiveDockerAction } | null>(null);
  const mountedRef = useRef(true);
  const requestRef = useRef<AbortController | null>(null);
  const permissionRequestRef = useRef<AbortController | null>(null);
  const actionRef = useRef(false);
  const languageRef = useRef(language);
  const tRef = useRef(t);
  languageRef.current = language;
  tRef.current = t;
  const canAction = hasAdminPermission(permissions, role, DOCKER_ACTION_PERMISSION);
  const dateLocale = resolveDockerDateLocale(language);

  const loadPermissions = useCallback(() => {
    permissionRequestRef.current?.abort();
    const controller = createApiAbortController();
    permissionRequestRef.current = controller;
    const current = () => mountedRef.current && permissionRequestRef.current === controller && !controller.signal.aborted;
    setPermissionError(null);
    adminApi.getMyPermissions({ signal: controller.signal }).then((response) => {
      if (!current()) return;
      setRole(getEffectiveRole(response.data.role, response.data.roleCode));
      setPermissions(response.data.permissions || []);
      setPermissionError(null);
    }).catch((reason: unknown) => {
      if (!current()) return;
      setRole('');
      setPermissions([]);
      setPermissionError(getApiErrorMessage(reason, tRef.current('pages.dockerAdmin.permissionsLoadFailed'), languageRef.current));
    }).finally(() => {
      if (permissionRequestRef.current === controller) permissionRequestRef.current = null;
    });
  }, []);

  const loadContainers = useCallback(async () => {
    requestRef.current?.abort();
    const controller = createApiAbortController();
    requestRef.current = controller;
    const current = () => mountedRef.current && requestRef.current === controller && !controller.signal.aborted;
    setLoading(true);
    try {
      const response = await adminApi.getDockerContainers({ signal: controller.signal });
      if (!current()) return;
      setStatus(response.data);
      setError(response.data.available ? null : response.data.message || t('pages.dockerAdmin.unavailable'));
    } catch (reason: unknown) {
      if (!current()) return;
      const text = getApiErrorMessage(reason, t('pages.dockerAdmin.loadFailed'), language);
      setError(text);
      message.error(text);
    } finally {
      const shouldUpdate = current();
      if (requestRef.current === controller) requestRef.current = null;
      if (shouldUpdate) setLoading(false);
    }
  }, [language, t]);

  useEffect(() => {
    mountedRef.current = true;
    loadPermissions();
    void loadContainers();
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      permissionRequestRef.current?.abort();
      requestRef.current = null;
      permissionRequestRef.current = null;
      actionRef.current = false;
    };
  }, [loadContainers, loadPermissions]);

  const runAction = useCallback(async (container: AdminDockerContainer, action: DockerAction) => {
    if (actionRef.current || !canAction) {
      if (!canAction) message.error(t('adminLayout.noPermission'));
      return;
    }
    actionRef.current = true;
    setActing(`${action}:${container.name}`);
    try {
      const response = await adminApi.dockerContainerAction(container.name, action);
      if (!mountedRef.current) return;
      if (!response.data.success) throw new Error(response.data.message || t('pages.dockerAdmin.actionFailed'));
      message.success(t('pages.dockerAdmin.actionDone'));
      await loadContainers();
    } catch (reason: unknown) {
      if (mountedRef.current) message.error(getApiErrorMessage(reason, t('pages.dockerAdmin.actionFailed'), language));
    } finally {
      actionRef.current = false;
      if (mountedRef.current) setActing(null);
    }
  }, [canAction, language, loadContainers, t]);

  const requestDestructiveAction = useCallback((container: AdminDockerContainer, action: DestructiveDockerAction) => {
    if (actionRef.current) return;
    if (!canAction) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    setPendingConfirm({ container, action });
  }, [canAction, t]);

  const closeConfirmDialog = useCallback(() => {
    if (actionRef.current) return;
    setPendingConfirm(null);
  }, []);

  const confirmPendingAction = useCallback(async () => {
    if (!pendingConfirm) return;
    const { container, action } = pendingConfirm;
    await runAction(container, action);
    if (mountedRef.current) {
      setPendingConfirm(null);
    }
  }, [pendingConfirm, runAction]);

  const columns = useMemo<ColumnsType<AdminDockerContainer>>(() => [
    { title: t('pages.dockerAdmin.name'), dataIndex: 'name', key: 'name', render: (value: string) => <Text strong>{value}</Text> },
    { title: t('pages.dockerAdmin.image'), dataIndex: 'image', key: 'image', ellipsis: true },
    { title: t('pages.dockerAdmin.state'), dataIndex: 'state', key: 'state', render: (value: string, row) => <ShopTag color={value === 'running' ? 'green' : 'default'}>{row.status || value}</ShopTag> },
    { title: t('pages.dockerAdmin.health'), dataIndex: 'health', key: 'health', render: (value: string) => <ShopTag color={value === 'healthy' ? 'green' : value === 'unhealthy' ? 'red' : 'default'}>{t(`pages.dockerAdmin.healthValues.${value}`, { defaultValue: value })}</ShopTag> },
    { title: t('pages.dockerAdmin.ports'), dataIndex: 'ports', key: 'ports', ellipsis: true, render: (value: string) => value || '-' },
    { title: t('common.actions'), key: 'actions', render: (_: unknown, row) => {
      const startAriaLabel = t('pages.dockerAdmin.startContainerAria', { name: row.name, defaultValue: `Start container ${row.name}` });
      const stopAriaLabel = t('pages.dockerAdmin.stopContainerAria', { name: row.name, defaultValue: `Stop container ${row.name}` });
      const restartAriaLabel = t('pages.dockerAdmin.restartContainerAria', { name: row.name, defaultValue: `Restart container ${row.name}` });
      return <ShopSpace wrap size="small">
        <ShopButton size="small" icon={<PlayCircleOutlined />} aria-label={startAriaLabel} title={startAriaLabel} disabled={!canAction || Boolean(acting) || row.state === 'running'} loading={acting === `start:${row.name}`} onClick={() => { void runAction(row, 'start'); }}>{t('pages.dockerAdmin.start')}</ShopButton>
        <ShopButton size="small" danger icon={<PauseCircleOutlined />} aria-label={stopAriaLabel} title={stopAriaLabel} disabled={!canAction || Boolean(acting) || row.state !== 'running'} loading={acting === `stop:${row.name}`} onClick={() => requestDestructiveAction(row, 'stop')}>{t('pages.dockerAdmin.stop')}</ShopButton>
        <ShopButton size="small" icon={<SyncOutlined />} aria-label={restartAriaLabel} title={restartAriaLabel} disabled={!canAction || Boolean(acting) || row.state !== 'running'} loading={acting === `restart:${row.name}`} onClick={() => requestDestructiveAction(row, 'restart')}>{t('pages.dockerAdmin.restart')}</ShopButton>
      </ShopSpace>;
    } },
  ], [acting, canAction, requestDestructiveAction, runAction, t]);

  if (loading && !status) return <div className="docker-management" role="status" aria-live="polite" aria-busy="true" aria-label={t('common.loading')}><ShopSpin spinning tip={t('common.loading')}><div className="docker-management__loading" /></ShopSpin></div>;
  if (error && !status) return <PageError title={t('pages.dockerAdmin.loadFailed')} description={error} retryLabel={t('common.retry')} onRetry={loadContainers} />;
  const containers = status?.containers || [];
  const confirmTitle = pendingConfirm
    ? pendingConfirm.action === 'stop'
      ? t('pages.dockerAdmin.confirmStopTitle', { name: pendingConfirm.container.name, defaultValue: `Stop container ${pendingConfirm.container.name}?` })
      : t('pages.dockerAdmin.confirmRestartTitle', { name: pendingConfirm.container.name, defaultValue: `Restart container ${pendingConfirm.container.name}?` })
    : '';
  const confirmDescription = pendingConfirm
    ? pendingConfirm.action === 'stop'
      ? t('pages.dockerAdmin.confirmStopDesc', { defaultValue: 'Stopping a running container can interrupt live services.' })
      : t('pages.dockerAdmin.confirmRestartDesc', { defaultValue: 'Restarting this container will briefly disconnect active requests.' })
    : '';
  const confirmOkText = pendingConfirm
    ? (pendingConfirm.action === 'stop' ? t('pages.dockerAdmin.stop') : t('pages.dockerAdmin.restart'))
    : t('common.confirm');
  return <div className="docker-management">
    <div className="docker-management__hero"><div><Text className="docker-management__eyebrow">{t('pages.dockerAdmin.eyebrow')}</Text><Title level={2}>{t('pages.dockerAdmin.title')}</Title><Text type="secondary">{t('pages.dockerAdmin.description')}</Text></div><ShopButton icon={<ReloadOutlined />} loading={loading} onClick={loadContainers}>{t('common.refresh')}</ShopButton></div>
    {permissionError ? <ShopAlert type="warning" showIcon message={t('pages.dockerAdmin.permissionsLoadFailed')} description={permissionError !== t('pages.dockerAdmin.permissionsLoadFailed') ? permissionError : undefined} action={<ShopButton size="small" onClick={loadPermissions}>{t('common.retry')}</ShopButton>} /> : null}
    {error ? <ShopAlert type="warning" showIcon message={error} action={<ShopButton size="small" onClick={loadContainers}>{t('common.retry')}</ShopButton>} /> : null}
    <div className="docker-management__stats"><ShopCard><ShopStatistic title={t('pages.dockerAdmin.total')} value={containers.length} prefix={<CloudServerOutlined />} /></ShopCard><ShopCard><ShopStatistic title={t('pages.dockerAdmin.running')} value={containers.filter((item) => item.state === 'running').length} /></ShopCard><ShopCard><ShopStatistic title={t('pages.dockerAdmin.unhealthy')} value={containers.filter((item) => item.health === 'unhealthy').length} /></ShopCard></div>
    <ShopCard title={t('pages.dockerAdmin.containerList')} extra={status?.checkedAt ? <Text type="secondary">{formatSafeDateTime(status.checkedAt, dateLocale, '-')}</Text> : null}>
      {containers.length ? <Table rowKey="id" columns={columns} dataSource={containers} loading={loading} pagination={{ pageSize: 20, hideOnSinglePage: true }} scroll={{ x: 980 }} /> : <ShopEmpty description={t('pages.dockerAdmin.empty')} />}
    </ShopCard>
    <ShopConfirm
      open={Boolean(pendingConfirm)}
      title={confirmTitle}
      description={confirmDescription}
      okText={confirmOkText}
      cancelText={t('common.cancel')}
      confirmLoading={Boolean(acting)}
      okButtonProps={{ danger: pendingConfirm?.action === 'stop' }}
      closeLabel={t('common.close', { defaultValue: 'Close' })}
      onOk={confirmPendingAction}
      onCancel={closeConfirmDialog}
    />
  </div>;
};

export default DockerManagement;
