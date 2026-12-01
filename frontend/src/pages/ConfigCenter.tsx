import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopCheckbox from '../components/ShopCheckbox';
import ShopPopconfirm from '../components/ShopPopconfirm';
import { CheckCircleOutlined, CloudSyncOutlined, CodeOutlined, ReloadOutlined, SearchOutlined, SendOutlined } from '@ant-design/icons';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type { AdminConfigCenterSnapshot } from '../types';
import { useLanguage } from '../i18n';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import {
  CONFIG_CENTER_APPLY_PERMISSION,
  CONFIG_CENTER_PUBLISH_PERMISSION,
  getEffectiveRole,
  hasAdminPermission,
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
import ShopDescriptions from '../components/ShopDescriptions';
import './ConfigCenter.css';

const Text = ShopTypography.Text;
const Title = ShopTypography.Title;

type FormValues = {
  dataId: string;
  group: string;
  namespace?: string;
  content: string;
  applyRuntime: boolean;
};

const rowsFromRecord = (record?: Record<string, string>) => {
  const rows: Array<{ key: string; name: string; value: string }> = [];
  for (const [key, value] of Object.entries(record || {})) rows.push({ key, name: key, value });
  return rows;
};

const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const ConfigCenter: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const [form] = Form.useForm<FormValues>();
  const watchedDataId = Form.useWatch('dataId', form);
  const watchedGroup = Form.useWatch('group', form);
  const watchedNamespace = Form.useWatch('namespace', form);
  const [snapshot, setSnapshot] = useState<AdminConfigCenterSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [propertyKeyword, setPropertyKeyword] = useState('');
  const [currentRole, setCurrentRole] = useState('');
  const [adminPermissions, setAdminPermissions] = useState<string[]>([]);
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const mountedRef = useRef(true);
  const snapshotAbortRef = useRef<AbortController | null>(null);
  const permissionsAbortRef = useRef<AbortController | null>(null);
  const publishingRef = useRef(false);
  const applyingRef = useRef(false);
  const canApplyConfig = hasAdminPermission(adminPermissions, currentRole, CONFIG_CENTER_APPLY_PERMISSION);
  const canPublishConfig = hasAdminPermission(adminPermissions, currentRole, CONFIG_CENTER_PUBLISH_PERMISSION);
  const canEditConfig = canApplyConfig || canPublishConfig;
  const actionDisabled = !snapshot || loading || Boolean(loadError);

  const loadSnapshot = useCallback(async (params?: Partial<FormValues>) => {
    snapshotAbortRef.current?.abort();
    const abortController = createApiAbortController();
    snapshotAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && snapshotAbortRef.current === abortController
      && !abortController.signal.aborted;
    setLoading(true);
    try {
      setLoadError(null);
      const response = await adminApi.getConfigCenter({
        dataId: params?.dataId || form.getFieldValue('dataId'),
        group: params?.group || form.getFieldValue('group'),
        namespace: params?.namespace ?? form.getFieldValue('namespace'),
      }, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setSnapshot(response.data);
      form.setFieldsValue({
        dataId: response.data.dataId,
        group: response.data.group,
        namespace: response.data.namespace || '',
        content: response.data.content,
        applyRuntime: true,
      });
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.configCenter.loadFailed'), language);
      setLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (snapshotAbortRef.current === abortController) {
        snapshotAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLoading(false);
      }
    }
  }, [form, language, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      snapshotAbortRef.current?.abort();
      permissionsAbortRef.current?.abort();
      snapshotAbortRef.current = null;
      permissionsAbortRef.current = null;
      publishingRef.current = false;
      applyingRef.current = false;
    };
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    permissionsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    permissionsAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && permissionsAbortRef.current === abortController
      && !abortController.signal.aborted;
    adminApi.getMyPermissions({ signal: abortController.signal })
      .then((response) => {
        if (!isCurrentRequest()) return;
        setCurrentRole(getEffectiveRole(response.data.role, response.data.roleCode));
        setAdminPermissions(response.data.permissions || []);
      })
      .catch(() => {
        if (!isCurrentRequest()) return;
        setCurrentRole('');
        setAdminPermissions([]);
      })
      .finally(() => {
        if (permissionsAbortRef.current === abortController) {
          permissionsAbortRef.current = null;
        }
      });
  }, []);

  const handlePublish = async () => {
    if (!mountedRef.current || publishingRef.current || applyingRef.current) return;
    if (!canPublishConfig) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    publishingRef.current = true;
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      setPublishing(true);
      const response = await adminApi.publishConfigCenter({
        dataId: values.dataId,
        group: values.group,
        namespace: values.namespace || '',
        content: values.content,
        applyRuntime: canApplyConfig && values.applyRuntime,
      });
      if (!mountedRef.current) return;
      setLoadError(null);
      setSnapshot(response.data);
      form.setFieldsValue({
        content: response.data.content,
        dataId: response.data.dataId,
        group: response.data.group,
        namespace: response.data.namespace || '',
      });
      if (response.data.errors?.length) {
        message.warning(t('pages.configCenter.publishedWithErrors'));
      } else {
        message.success(response.data.runtimeApplied ? t('pages.configCenter.publishedAndApplied') : t('pages.configCenter.published'));
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.configCenter.publishFailed'), language));
    } finally {
      publishingRef.current = false;
      if (mountedRef.current) setPublishing(false);
    }
  };

  const handleApplyRuntime = async () => {
    if (!mountedRef.current || applyingRef.current || publishingRef.current) return;
    if (!canApplyConfig) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    applyingRef.current = true;
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      setApplying(true);
      const response = await adminApi.applyConfigCenter({
        dataId: values.dataId,
        group: values.group,
        namespace: values.namespace || '',
        content: values.content,
        applyRuntime: true,
      });
      if (!mountedRef.current) return;
      setLoadError(null);
      setSnapshot(response.data);
      if (response.data.errors?.length) {
        message.warning(t('pages.configCenter.applyWithErrors'));
      } else {
        message.success(t('pages.configCenter.runtimeApplied'));
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.configCenter.runtimeApplyFailed'), language));
    } finally {
      applyingRef.current = false;
      if (mountedRef.current) setApplying(false);
    }
  };

  const propertyRows = useMemo(() => rowsFromRecord(snapshot?.properties), [snapshot]);
  const effectiveRows = useMemo(() => rowsFromRecord(snapshot?.effectiveProperties), [snapshot]);
  const normalizedPropertyKeyword = propertyKeyword.trim().toLowerCase();
  const filteredPropertyRows = useMemo(() => {
    if (!normalizedPropertyKeyword) return propertyRows;
    return propertyRows.filter((row) => (
      row.name.toLowerCase().includes(normalizedPropertyKeyword)
      || String(row.value || '').toLowerCase().includes(normalizedPropertyKeyword)
    ));
  }, [normalizedPropertyKeyword, propertyRows]);
  const filteredEffectiveRows = useMemo(() => {
    if (!normalizedPropertyKeyword) return effectiveRows;
    return effectiveRows.filter((row) => (
      row.name.toLowerCase().includes(normalizedPropertyKeyword)
      || String(row.value || '').toLowerCase().includes(normalizedPropertyKeyword)
    ));
  }, [effectiveRows, normalizedPropertyKeyword]);
  const propertySearchInputLabel = `${t('common.search')}: ${t('pages.configCenter.key')}`;
  const formattedLastSyncedAt = formatSafeDateTime(snapshot?.lastSyncedAt, dateLocale, '-');
  const configTargetDataId = String(watchedDataId || snapshot?.dataId || 'shop-backend.properties');
  const configTargetGroup = String(watchedGroup || snapshot?.group || 'DEFAULT_GROUP');
  const configTargetNamespace = String(watchedNamespace || snapshot?.namespace || '').trim();
  const configTargetLabel = `${t('pages.configCenter.dataId')} ${configTargetDataId}, ${t('pages.configCenter.group')} ${configTargetGroup}`;
  const configTargetLabelWithNamespace = configTargetNamespace
    ? `${configTargetLabel}, ${t('pages.configCenter.namespace')} ${configTargetNamespace}`
    : configTargetLabel;
  const applyRuntimeActionLabel = `${t('pages.configCenter.applyOnly')}: ${configTargetLabelWithNamespace}`;
  const refreshConfigActionLabel = `${t('common.refresh')}: ${configTargetLabelWithNamespace}`;
  const publishConfigActionLabel = `${t('pages.configCenter.publishSync')}: ${configTargetLabelWithNamespace}`;
  const configContentEditorLabel = `${t('pages.configCenter.propertiesContent')}: ${configTargetLabelWithNamespace}`;
  const dataIdInputLabel = `${t('pages.configCenter.dataId')}: ${configTargetLabelWithNamespace}`;
  const groupInputLabel = `${t('pages.configCenter.group')}: ${configTargetLabelWithNamespace}`;
  const namespaceInputLabel = `${t('pages.configCenter.namespace')}: ${configTargetLabelWithNamespace}`;
  const applyRuntimeCheckboxLabel = `${t('pages.configCenter.applyAfterPublish')}: ${configTargetLabelWithNamespace}`;
  const renderConfigActionConfirmDescription = (description: string) => (
    <ShopSpace direction="vertical" size={4}>
      <Text>{description}</Text>
      <Text type="secondary">{configTargetLabelWithNamespace}</Text>
    </ShopSpace>
  );

  return (
    <div className="config-center">
      <div className="config-center__hero">
        <div>
          <Text className="config-center__eyebrow">{t('pages.configCenter.eyebrow')}</Text>
          <Title level={2}>{t('pages.configCenter.title')}</Title>
          <Text type="secondary">{t('pages.configCenter.description')}</Text>
        </div>
        <ShopSpace className="config-center__actions" wrap>
          {canApplyConfig ? (
            <ShopPopconfirm
              title={`${t('pages.configCenter.applyOnly')}?`}
              description={renderConfigActionConfirmDescription(t('pages.configCenter.applyOnlyConfirmDescription'))}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')} rootClassName="shop-mobile-popup-layer"
              okButtonProps={{ 'aria-label': applyRuntimeActionLabel, title: applyRuntimeActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${applyRuntimeActionLabel}`, title: `${t('common.cancel')}: ${applyRuntimeActionLabel}` }}
              onConfirm={handleApplyRuntime}
              disabled={actionDisabled}
            >
              <ShopButton icon={<CheckCircleOutlined />} loading={applying} disabled={actionDisabled} aria-label={applyRuntimeActionLabel} title={applyRuntimeActionLabel}>
                {t('pages.configCenter.applyOnly')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null}
          <ShopButton icon={<ReloadOutlined />} aria-label={refreshConfigActionLabel} title={refreshConfigActionLabel} onClick={() => loadSnapshot()} loading={loading}>
            {t('common.refresh')}
          </ShopButton>
          {canPublishConfig ? (
            <ShopPopconfirm
              title={`${t('pages.configCenter.publishSync')}?`}
              description={renderConfigActionConfirmDescription(t('pages.configCenter.publishSyncConfirmDescription'))}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')} rootClassName="shop-mobile-popup-layer"
              okButtonProps={{ 'aria-label': publishConfigActionLabel, title: publishConfigActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${publishConfigActionLabel}`, title: `${t('common.cancel')}: ${publishConfigActionLabel}` }}
              onConfirm={handlePublish}
              disabled={actionDisabled}
            >
              <ShopButton type="primary" icon={<SendOutlined />} loading={publishing} disabled={actionDisabled} aria-label={publishConfigActionLabel} title={publishConfigActionLabel}>
                {t('pages.configCenter.publishSync')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null}
        </ShopSpace>
      </div>

      {loadError && snapshot ? (
        <ShopAlert
          className="config-center__alert"
          type="warning"
          showIcon
          message={loadError}
          description={t('pages.configCenter.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-config-stale-recovery="true">
              <ShopButton size="small" type="primary" onClick={() => loadSnapshot()} loading={loading}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/system')}>{t('pages.adminDashboard.paymentReturnOps.providerReadinessAction')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {loadError && !snapshot ? (
        <div className="config-center__error" data-admin-config-load-recovery="true">
          <PageError
            title={t('pages.configCenter.loadFailed')}
            description={loadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void loadSnapshot(); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'system', label: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'), onClick: () => navigate('/admin/system'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {loading && !snapshot ? (
        <ShopCard className="config-center__card">
          <ShopSkeleton active paragraph={{ rows: 6 }} aria-label={t('common.loading')} />
        </ShopCard>
      ) : (
        <>
        {loadError && !snapshot ? null : (snapshot?.sensitiveKeys || []).length > 0 ? (
          <ShopAlert
            className="config-center__alert"
            type="info"
            showIcon
            message={t('pages.configCenter.sensitiveKeysMasked', { keys: (snapshot?.sensitiveKeys || []).join(', ') })}
          />
        ) : null}

        {loadError && !snapshot ? null : (
          <details className="config-center__summaryDetails">
            <summary className="config-center__summaryToggle">
              <span>{t('pages.configCenter.nacosAddress')}: {snapshot?.nacosServerAddr || '-'}</span>
              <ShopSpace size={8} wrap>
                <ShopTag color="blue">{t('pages.configCenter.properties')}: {snapshot?.propertyCount || 0}</ShopTag>
                <ShopTag color={snapshot?.runtimeApplied ? 'green' : 'gold'}>
                  {snapshot?.runtimeApplied ? t('pages.configCenter.applied') : t('pages.configCenter.notApplied')}
                </ShopTag>
              </ShopSpace>
            </summary>
            <div className="config-center__stats">
              <ShopCard>
                <ShopStatistic title={t('pages.configCenter.nacosAddress')} value={snapshot?.nacosServerAddr || '-'} prefix={<CloudSyncOutlined />} />
              </ShopCard>
              <ShopCard>
                <ShopStatistic title={t('pages.configCenter.properties')} value={snapshot?.propertyCount || 0} prefix={<CodeOutlined />} />
              </ShopCard>
              <ShopCard>
                <ShopStatistic
                  title={t('pages.configCenter.runtimeApply')}
                  value={snapshot?.runtimeApplied ? t('pages.configCenter.applied') : t('pages.configCenter.notApplied')}
                  valueStyle={{ color: snapshot?.runtimeApplied ? '#1f8a4c' : '#8c6b20' }}
                  prefix={<CheckCircleOutlined />}
                />
              </ShopCard>
            </div>
          </details>
        )}

        {(snapshot?.errors || []).map((error) => (
          <ShopAlert key={error} className="config-center__alert" type="error" showIcon message={error} />
        ))}
        {(snapshot?.warnings || []).map((warning) => (
          <ShopAlert key={warning} className="config-center__alert" type="warning" showIcon message={warning} />
        ))}

        {loadError && !snapshot ? null : <Form<FormValues>
          form={form}
          layout="vertical"
          initialValues={{ applyRuntime: true }}
          className="config-center__grid"
        >
          <ShopCard title={t('pages.configCenter.publishTarget')} className="config-center__card">
            <div className="config-center__form">
              <Form.Item name="dataId" label={t('pages.configCenter.dataId')} rules={[{ required: true, message: t('pages.configCenter.dataIdRequired') }]}>
                <ShopInput maxLength={128} placeholder="shop-backend.properties" aria-label={dataIdInputLabel} title={dataIdInputLabel} />
              </Form.Item>
              <Form.Item name="group" label={t('pages.configCenter.group')} rules={[{ required: true, message: t('pages.configCenter.groupRequired') }]}>
                <ShopInput maxLength={128} placeholder="DEFAULT_GROUP" aria-label={groupInputLabel} title={groupInputLabel} />
              </Form.Item>
              <Form.Item name="namespace" label={t('pages.configCenter.namespace')}>
                <ShopInput maxLength={128} placeholder={t('pages.configCenter.namespacePlaceholder')} aria-label={namespaceInputLabel} title={namespaceInputLabel} />
              </Form.Item>
              {canApplyConfig ? (
                <Form.Item name="applyRuntime" valuePropName="checked">
                  <ShopCheckbox aria-label={applyRuntimeCheckboxLabel} title={applyRuntimeCheckboxLabel}>{t('pages.configCenter.applyAfterPublish')}</ShopCheckbox>
                </Form.Item>
              ) : null}
            </div>
            <ShopDescriptions column={1} size="small" bordered className="config-center__meta">
              <ShopDescriptions.Item label={t('pages.configCenter.lastSynced')}>{formattedLastSyncedAt}</ShopDescriptions.Item>
              <ShopDescriptions.Item label={t('pages.configCenter.publishStatus')}>
                <ShopTag color={snapshot?.nacosPublished ? 'green' : 'default'}>
                  {snapshot?.nacosPublished ? t('pages.configCenter.publishedStatus') : t('pages.configCenter.pendingReadOrPublish')}
                </ShopTag>
              </ShopDescriptions.Item>
              <ShopDescriptions.Item label={t('pages.configCenter.appliedKeys')}>
                {(snapshot?.appliedKeys || []).length ? t('pages.configCenter.keyCount', { count: snapshot?.appliedKeys.length || 0 }) : '-'}
              </ShopDescriptions.Item>
            </ShopDescriptions>
          </ShopCard>

          <ShopCard title={t('pages.configCenter.propertiesContent')} className="config-center__card config-center__editorCard">
            <Form.Item
              name="content"
              rules={[{ required: true, message: t('pages.configCenter.contentRequired') }]}
              className="config-center__contentItem"
            >
              <ShopTextArea maxLength={65536} spellCheck={false} rows={14} readOnly={!canEditConfig} className="config-center__editor" aria-label={configContentEditorLabel} title={configContentEditorLabel} />
            </Form.Item>
          </ShopCard>
        </Form>}

        {loadError && !snapshot ? null : <ShopCard title={t('pages.configCenter.parseResult')}
          className="config-center__card"
          extra={(
            <ShopInput
              allowClear
              prefix={<SearchOutlined />}
              value={propertyKeyword}
              onChange={(event) => setPropertyKeyword(event.target.value)}
              placeholder={t('common.search')}
              aria-label={propertySearchInputLabel}
              title={propertySearchInputLabel}
            />
          )}
        >
          {filteredPropertyRows.length ? (
            <Table
              rowKey="key"
              dataSource={filteredPropertyRows}
              pagination={{ pageSize: 8, hideOnSinglePage: true }}
              scroll={{ x: 620 }}
              columns={[
                { title: t('pages.configCenter.key'), dataIndex: 'name', width: 260, render: (value: string) => <Text copyable>{value}</Text> },
                { title: t('pages.configCenter.value'), dataIndex: 'value', render: (value: string) => <Text>{value}</Text> },
              ]}
            />
          ) : (
            <ShopEmpty description={normalizedPropertyKeyword ? t('common.filteredEmptyTitle') : t('pages.configCenter.noParsedConfig')}>
              {normalizedPropertyKeyword ? (
                <ShopButton onClick={() => setPropertyKeyword('')}>{t('common.resetFilters')}</ShopButton>
              ) : null}
            </ShopEmpty>
          )}
        </ShopCard>}

        {loadError && !snapshot ? null : <ShopCard title={t('pages.configCenter.effectiveRuntimeValues')}
          className="config-center__card"
        >
          {filteredEffectiveRows.length ? (
            <Table
              rowKey="key"
              dataSource={filteredEffectiveRows}
              pagination={false}
              scroll={{ x: 620 }}
              columns={[
                { title: t('pages.configCenter.key'), dataIndex: 'name', width: 260, render: (value: string) => <ShopTag color="blue">{value}</ShopTag> },
                { title: t('pages.configCenter.effectiveValue'), dataIndex: 'value', render: (value: string) => <Text>{value || '-'}</Text> },
              ]}
            />
          ) : (
            <ShopEmpty description={normalizedPropertyKeyword ? t('common.filteredEmptyTitle') : t('pages.configCenter.noEffectiveValues')}>
              {normalizedPropertyKeyword ? (
                <ShopButton onClick={() => setPropertyKeyword('')}>{t('common.resetFilters')}</ShopButton>
              ) : null}
            </ShopEmpty>
          )}
        </ShopCard>}
        </>
      )}
    </div>
  );
};

export default ConfigCenter;
