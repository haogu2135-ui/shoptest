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
import PageError from '../components/PageError';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopCard from '../components/ShopCard';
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

const DockerManagement: React.FC = () => {
  const { t, language } = useLanguage();
  const [status, setStatus] = useState<AdminDockerStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [acting, setActing] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const requestRef = useRef<AbortController | null>(null);
  const permissionRequestRef = useRef<AbortController | null>(null);
  const actionRef = useRef(false);
  const canAction = hasAdminPermission(permissions, role, DOCKER_ACTION_PERMISSION);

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
    permissionRequestRef.current?.abort();
    const controller = createApiAbortController();
    permissionRequestRef.current = controller;
    const current = () => mountedRef.current && permissionRequestRef.current === controller && !controller.signal.aborted;
    adminApi.getMyPermissions({ signal: controller.signal }).then((response) => {
      if (!current()) return;
      setRole(getEffectiveRole(response.data.role, response.data.roleCode));
      setPermissions(response.data.permissions || []);
    }).catch(() => undefined).finally(() => {
      if (permissionRequestRef.current === controller) permissionRequestRef.current = null;
    });
    void loadContainers();
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      permissionRequestRef.current?.abort();
      requestRef.current = null;
      permissionRequestRef.current = null;
      actionRef.current = false;
    };
  }, [loadContainers]);

  const runAction = async (container: AdminDockerContainer, action: DockerAction) => {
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
  };

  const columns = useMemo<ColumnsType<AdminDockerContainer>>(() => [
    { title: t('pages.dockerAdmin.name'), dataIndex: 'name', key: 'name', render: (value: string) => <Text strong>{value}</Text> },
    { title: t('pages.dockerAdmin.image'), dataIndex: 'image', key: 'image', ellipsis: true },
    { title: t('pages.dockerAdmin.state'), dataIndex: 'state', key: 'state', render: (value: string, row) => <ShopTag color={value === 'running' ? 'green' : 'default'}>{row.status || value}</ShopTag> },
    { title: t('pages.dockerAdmin.health'), dataIndex: 'health', key: 'health', render: (value: string) => <ShopTag color={value === 'healthy' ? 'green' : value === 'unhealthy' ? 'red' : 'default'}>{t(`pages.dockerAdmin.healthValues.${value}`, { defaultValue: value })}</ShopTag> },
    { title: t('pages.dockerAdmin.ports'), dataIndex: 'ports', key: 'ports', ellipsis: true, render: (value: string) => value || '-' },
    { title: t('common.actions'), key: 'actions', render: (_: unknown, row) => <ShopSpace wrap size="small">
      <ShopButton size="small" icon={<PlayCircleOutlined />} disabled={!canAction || row.state === 'running'} loading={acting === `start:${row.name}`} onClick={() => runAction(row, 'start')}>{t('pages.dockerAdmin.start')}</ShopButton>
      <ShopButton size="small" icon={<PauseCircleOutlined />} disabled={!canAction || row.state !== 'running'} loading={acting === `stop:${row.name}`} onClick={() => runAction(row, 'stop')}>{t('pages.dockerAdmin.stop')}</ShopButton>
      <ShopButton size="small" icon={<SyncOutlined />} disabled={!canAction || row.state !== 'running'} loading={acting === `restart:${row.name}`} onClick={() => runAction(row, 'restart')}>{t('pages.dockerAdmin.restart')}</ShopButton>
    </ShopSpace> },
  ], [acting, canAction, t]);

  if (loading && !status) return <div className="docker-management"><ShopSpin spinning tip={t('common.loading')}><div className="docker-management__loading" /></ShopSpin></div>;
  if (error && !status) return <PageError title={t('pages.dockerAdmin.loadFailed')} description={error} retryLabel={t('common.retry')} onRetry={loadContainers} />;
  const containers = status?.containers || [];
  return <div className="docker-management">
    <div className="docker-management__hero"><div><Text className="docker-management__eyebrow">{t('pages.dockerAdmin.eyebrow')}</Text><Title level={2}>{t('pages.dockerAdmin.title')}</Title><Text type="secondary">{t('pages.dockerAdmin.description')}</Text></div><ShopButton icon={<ReloadOutlined />} loading={loading} onClick={loadContainers}>{t('common.refresh')}</ShopButton></div>
    {error ? <ShopAlert type="warning" showIcon message={error} action={<ShopButton size="small" onClick={loadContainers}>{t('common.retry')}</ShopButton>} /> : null}
    <div className="docker-management__stats"><ShopCard><ShopStatistic title={t('pages.dockerAdmin.total')} value={containers.length} prefix={<CloudServerOutlined />} /></ShopCard><ShopCard><ShopStatistic title={t('pages.dockerAdmin.running')} value={containers.filter((item) => item.state === 'running').length} /></ShopCard><ShopCard><ShopStatistic title={t('pages.dockerAdmin.unhealthy')} value={containers.filter((item) => item.health === 'unhealthy').length} /></ShopCard></div>
    <ShopCard title={t('pages.dockerAdmin.containerList')} extra={status?.checkedAt ? <Text type="secondary">{new Date(status.checkedAt).toLocaleString(language === 'zh' ? 'zh-CN' : 'en-US')}</Text> : null}>
      {containers.length ? <Table rowKey="id" columns={columns} dataSource={containers} loading={loading} pagination={{ pageSize: 20, hideOnSinglePage: true }} scroll={{ x: 980 }} /> : <ShopEmpty description={t('pages.dockerAdmin.empty')} />}
    </ShopCard>
  </div>;
};

export default DockerManagement;
