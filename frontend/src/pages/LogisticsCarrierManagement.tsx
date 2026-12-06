import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import ShopInput from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import { createApiAbortController, logisticsCarrierApi } from '../api';
import type { LogisticsCarrier } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import {
  LOGISTICS_CARRIERS_DELETE_PERMISSION,
  LOGISTICS_CARRIERS_WRITE_PERMISSION,
} from '../utils/roles';
import ShopButton from '../components/ShopButton';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopProgress from '../components/ShopProgress';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import './LogisticsCarrierManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;

type LogisticsCarrierFormValues = Pick<LogisticsCarrier, 'name' | 'trackingCode' | 'status' | 'sortOrder'>;

const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const carrierTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

const LogisticsCarrierManagement: React.FC = () => {
  const navigate = useNavigate();
  const [carriers, setCarriers] = useState<LogisticsCarrier[]>([]);
  const [loading, setLoading] = useState(true);
  const [carrierLoadError, setCarrierLoadError] = useState<string | null>(null);
  const [carrierSnapshotLoaded, setCarrierSnapshotLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [editingCarrier, setEditingCarrier] = useState<LogisticsCarrier | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const { hasPermission } = useAdminPermissions();
  const carriersRequestSeqRef = useRef(0);
  const carriersAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const mutationRef = useRef(false);
  const [mutationPending, setMutationPending] = useState(false);
  const [form] = Form.useForm<LogisticsCarrierFormValues>();
  const { t, language } = useLanguage();
  const canWriteCarriers = hasPermission(LOGISTICS_CARRIERS_WRITE_PERMISSION);
  const canDeleteCarriers = hasPermission(LOGISTICS_CARRIERS_DELETE_PERMISSION);
  const carrierActionDisabled = loading || Boolean(carrierLoadError) || !carrierSnapshotLoaded || mutationPending;
  const carrierActionUnavailableMessage = carrierLoadError || (loading ? t('common.loading') : t('pages.logisticsCarriers.fetchFailed'));
  const formatCarrierStatus = useCallback((status?: string) => {
    const rawStatus = String(status || '').trim();
    const normalizedStatus = rawStatus.toUpperCase();
    if (normalizedStatus === 'ACTIVE') return t('pages.logisticsCarriers.active');
    if (normalizedStatus === 'INACTIVE') return t('pages.logisticsCarriers.inactive');
    return rawStatus || '-';
  }, [t]);

  const carrierHealth = useMemo(() => {
    const metrics = {
      active: 0,
      missingCodes: 0,
      duplicateCodes: 0,
      duplicateSortOrders: 0,
      duplicateCodeKeys: {} as Record<string, number>,
      duplicateSortKeys: {} as Record<string, number>,
    };
    carriers.forEach((carrier) => {
      if (carrier.status === 'ACTIVE') metrics.active += 1;
      if (!carrier.trackingCode?.trim()) metrics.missingCodes += 1;
      const key = carrier.trackingCode?.trim().toLowerCase();
      if (key) {
        const nextCount = (metrics.duplicateCodeKeys[key] || 0) + 1;
        metrics.duplicateCodeKeys[key] = nextCount;
        if (nextCount === 2) metrics.duplicateCodes += 1;
      }
      const sortKey = String(carrier.sortOrder ?? 0);
      const nextSortCount = (metrics.duplicateSortKeys[sortKey] || 0) + 1;
      metrics.duplicateSortKeys[sortKey] = nextSortCount;
      if (nextSortCount === 2) metrics.duplicateSortOrders += 1;
    });
    const active = metrics.active;
    const inactive = carriers.length - active;
    const missingCodes = metrics.missingCodes;
    const duplicateCodes = metrics.duplicateCodes;
    const duplicateSortOrders = metrics.duplicateSortOrders;
    const ready = active > 0 && missingCodes === 0 && duplicateCodes === 0;
    const score = Math.max(0, 100 - inactive * 8 - missingCodes * 25 - duplicateCodes * 20 - duplicateSortOrders * 6);

    return {
      active,
      inactive,
      missingCodes,
      duplicateCodes,
      duplicateSortOrders,
      ready,
      score,
    };
  }, [carriers]);

  const getCarrierReadiness = (carrier: LogisticsCarrier) => {
    let readySignals = 0;
    if (carrier.name?.trim()) readySignals += 1;
    if (carrier.trackingCode?.trim()) readySignals += 1;
    if (carrier.status === 'ACTIVE') readySignals += 1;
    if (carrier.sortOrder !== undefined && carrier.sortOrder !== null) readySignals += 1;
    return readySignals;
  };

  const filteredCarriers = useMemo(() => {
    const text = keyword.trim().toLowerCase();
    return carriers.filter((carrier) => {
      if (statusFilter && carrier.status !== statusFilter) return false;
      if (!text) return true;
      return String(carrier.name || '').toLowerCase().includes(text)
        || String(carrier.trackingCode || '').toLowerCase().includes(text)
        || String(carrier.status || '').toLowerCase().includes(text)
        || String(carrier.sortOrder || '').toLowerCase().includes(text);
    });
  }, [carriers, keyword, statusFilter]);
  const carrierEditorLabel = editingCarrier?.name || editingCarrier?.trackingCode || t('pages.logisticsCarriers.addCarrier');
  const saveCarrierActionLabel = `${t('common.save')}: ${carrierEditorLabel}`;
  const cancelCarrierActionLabel = `${t('common.cancel')}: ${carrierEditorLabel}`;
  const activeCarrierStatusLabel = statusFilter ? formatCarrierStatus(statusFilter) : t('common.all');
  const carrierSearchInputLabel = `${t('common.search')}: ${t('pages.logisticsCarriers.title')}, ${keyword.trim() || t('common.all')}`;
  const carrierStatusFilterLabel = `${t('common.status')}: ${t('pages.logisticsCarriers.title')}, ${activeCarrierStatusLabel}`;
  const addCarrierActionLabel = `${t('pages.logisticsCarriers.addCarrier')}: ${t('pages.logisticsCarriers.title')}`;
  const carrierNameInputLabel = `${t('pages.logisticsCarriers.name')}: ${carrierEditorLabel}`;
  const carrierCodeInputLabel = `${t('pages.logisticsCarriers.trackingCode')}: ${carrierEditorLabel}`;
  const carrierModalStatusLabel = `${t('common.status')}: ${carrierEditorLabel}`;
  const carrierSortInputLabel = `${t('pages.logisticsCarriers.sortOrder')}: ${carrierEditorLabel}`;

  const fetchCarriers = useCallback(async () => {
    const requestSeq = carriersRequestSeqRef.current + 1;
    carriersRequestSeqRef.current = requestSeq;
    carriersAbortRef.current?.abort();
    const abortController = createApiAbortController();
    carriersAbortRef.current = abortController;
    setLoading(true);
    try {
      const res = await logisticsCarrierApi.getAll(false, { signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || carriersRequestSeqRef.current !== requestSeq) return;
      setCarrierLoadError(null);
      setCarriers(res.data || []);
      setCarrierSnapshotLoaded(true);
    } catch (err: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || carriersRequestSeqRef.current !== requestSeq) return;
      const errorMessage = getApiErrorMessage(err, t('pages.logisticsCarriers.fetchFailed'), language);
      setCarrierLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (carriersAbortRef.current === abortController) carriersAbortRef.current = null;
      if (mountedRef.current && carriersRequestSeqRef.current === requestSeq) setLoading(false);
    }
  }, [language, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
    mountedRef.current = false;
    carriersRequestSeqRef.current += 1;
    carriersAbortRef.current?.abort();
    carriersAbortRef.current = null;
    mutationRef.current = false;
    };
  }, []);

  useEffect(() => {
    fetchCarriers();
  }, [fetchCarriers]);

  const openModal = (carrier?: LogisticsCarrier) => {
    if (!canWriteCarriers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (carrierActionDisabled) {
      message.warning(carrierActionUnavailableMessage);
      return;
    }
    setEditingCarrier(carrier || null);
    form.resetFields();
    form.setFieldsValue(carrier || { status: 'ACTIVE', sortOrder: 0 });
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving || mutationRef.current) return;
    setModalOpen(false);
    setEditingCarrier(null);
    form.resetFields();
  };

  const handleSave = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canWriteCarriers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (carrierActionDisabled) {
      message.warning(carrierActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      setSaving(true);
      if (editingCarrier) {
        await logisticsCarrierApi.update(editingCarrier.id, values);
      } else {
        await logisticsCarrierApi.create(values);
      }
      if (!mountedRef.current) return;
      message.success(t('pages.logisticsCarriers.saved'));
      setModalOpen(false);
      setEditingCarrier(null);
      form.resetFields();
      if (mountedRef.current) await fetchCarriers();
    } catch (err: unknown) {
      if (isFormValidationError(err)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.logisticsCarriers.saveFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
        setMutationPending(false);
      }
    }
  };

  const handleDelete = async (id: number) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canDeleteCarriers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (carrierActionDisabled) {
      message.warning(carrierActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      await logisticsCarrierApi.delete(id);
      if (!mountedRef.current) return;
      message.success(t('pages.logisticsCarriers.deleted'));
      if (mountedRef.current) await fetchCarriers();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.logisticsCarriers.deleteFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setMutationPending(false);
    }
  };

  const handleToggleCarrierStatus = async (carrier: LogisticsCarrier) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canWriteCarriers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (carrierActionDisabled) {
      message.warning(carrierActionUnavailableMessage);
      return;
    }
    const nextStatus = String(carrier.status || 'ACTIVE').trim().toUpperCase() === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    mutationRef.current = true;
    setMutationPending(true);
    try {
      if (typeof logisticsCarrierApi?.updateStatus === 'function') {
        await logisticsCarrierApi.updateStatus(carrier.id, nextStatus);
      } else {
        await logisticsCarrierApi.update(carrier.id, {
          name: carrier.name,
          trackingCode: carrier.trackingCode,
          status: nextStatus,
          sortOrder: carrier.sortOrder ?? 0,
        });
      }
      if (!mountedRef.current) return;
      message.success(t('pages.logisticsCarriers.saved'));
      if (mountedRef.current) await fetchCarriers();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.logisticsCarriers.saveFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setMutationPending(false);
    }
  };

  const showInitialCarrierLoading = loading && !carrierSnapshotLoaded;
  const carrierSnapshotUnavailable = Boolean(carrierLoadError) && !carrierSnapshotLoaded;
  const canRenderCarrierSnapshot = !showInitialCarrierLoading && !carrierSnapshotUnavailable;

  return (
    <div className="logistics-carrier-page">
      <Title level={4}>{t('pages.logisticsCarriers.title')}</Title>
      {carrierLoadError && carrierSnapshotLoaded ? (
        <ShopAlert
          className="logistics-carrier-page__alert"
          type="warning"
          showIcon
          message={carrierLoadError}
          description={t('pages.logisticsCarriers.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-carriers-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={fetchCarriers}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/system')}>{t('pages.adminDashboard.paymentReturnOps.providerReadinessAction')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {carrierLoadError && !carrierSnapshotLoaded ? (
        <div className="logistics-carrier-page__error" data-admin-carriers-load-recovery="true">
          <PageError
            title={t('pages.logisticsCarriers.fetchFailed')}
            description={carrierLoadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void fetchCarriers(); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
              { key: 'system', label: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'), onClick: () => navigate('/admin/system'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {showInitialCarrierLoading ? (
        <ShopCard
          className="logistics-carrier-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderCarrierSnapshot ? (
        <>
      <ShopCard className="logistics-carrier-page__intro">
        <ShopSpace wrap>
          <Text type="secondary">{t('pages.logisticsCarriers.description')}</Text>
          <ShopInput
            allowClear
            prefix={<ShopIcon path={SI.search}  />}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            disabled={carrierActionDisabled}
            placeholder={t('common.search')}
            className="logistics-carrier-page__keywordInput"
            aria-label={carrierSearchInputLabel}
            title={carrierSearchInputLabel}
          />
          <ShopSelect
            allowClear
            value={statusFilter}
            onChange={(value) => setStatusFilter(value || undefined)}
            disabled={carrierActionDisabled}
            placeholder={t('common.status')}
            className="logistics-carrier-page__statusFilter" popupClassName="shop-mobile-popup-layer"
            ariaLabel={carrierStatusFilterLabel}
            title={carrierStatusFilterLabel}
            options={[
              { value: 'ACTIVE', label: t('pages.logisticsCarriers.active') },
              { value: 'INACTIVE', label: t('pages.logisticsCarriers.inactive') },
            ]}
          />
          {canWriteCarriers ? (
            <ShopButton type="primary" icon={<ShopIcon path={SI.plus}  />} disabled={carrierActionDisabled} aria-label={addCarrierActionLabel} title={addCarrierActionLabel} onClick={() => openModal()}>
              {t('pages.logisticsCarriers.addCarrier')}
            </ShopButton>
          ) : null}
        </ShopSpace>
      </ShopCard>
      <section className="logistics-carrier-page__health" aria-label={t('pages.logisticsCarriers.healthTitle')}>
        <div className="logistics-carrier-page__healthCopy">
          <Text className="logistics-carrier-page__eyebrow">{t('pages.logisticsCarriers.healthEyebrow')}</Text>
          <Title level={5}>{t('pages.logisticsCarriers.healthTitle')}</Title>
          <Text type="secondary">{t('pages.logisticsCarriers.healthSubtitle')}</Text>
        </div>
        <div className="logistics-carrier-page__score">
          <ShopProgress
            type="circle"
            percent={carrierHealth.score}
            width={86}
            strokeColor={carrierHealth.ready ? '#2f855a' : '#d97706'}
            format={(value) => `${value || 0}`}
          />
          <Text type="secondary">{t('pages.logisticsCarriers.healthScore')}</Text>
        </div>
        <div className="logistics-carrier-page__healthGrid">
          <div className="logistics-carrier-page__healthItem is-ok">
            <ShopIcon path={SI.checkCircle}  />
            <strong>{carrierHealth.active}</strong>
            <span>{t('pages.logisticsCarriers.activeCarriers')}</span>
          </div>
          <div className={`logistics-carrier-page__healthItem ${carrierHealth.missingCodes ? 'is-risk' : 'is-ok'}`}>
            <ShopIcon path={SI.alert}  />
            <strong>{carrierHealth.missingCodes}</strong>
            <span>{t('pages.logisticsCarriers.missingCodes')}</span>
          </div>
          <div className={`logistics-carrier-page__healthItem ${carrierHealth.duplicateCodes ? 'is-risk' : 'is-ok'}`}>
            <ShopIcon path={SI.alert}  />
            <strong>{carrierHealth.duplicateCodes}</strong>
            <span>{t('pages.logisticsCarriers.duplicateCodes')}</span>
          </div>
          <div className={`logistics-carrier-page__healthItem ${carrierHealth.duplicateSortOrders ? 'is-risk' : 'is-ok'}`}>
            <ShopIcon path={SI.alert}  />
            <strong>{carrierHealth.duplicateSortOrders}</strong>
            <span>{t('pages.logisticsCarriers.sortConflicts')}</span>
          </div>
        </div>
      </section>
      <Table
        className="logistics-carrier-page__mobileCardTable"
        rowKey="id"
        loading={loading}
        dataSource={filteredCarriers}
        bordered
        scroll={{ x: 920 }}
        pagination={{
          showTotal: (count) => t('common.tableTotal', { count }),
        }}
        locale={{
          emptyText: (keyword.trim() || statusFilter) ? (
            <div className="logistics-carrier-page__filteredEmpty">
              <Text strong>{t('common.filteredEmptyTitle')}</Text>
              <Text type="secondary">{t('common.filteredEmptyDescription')}</Text>
              <ShopButton
                size="small"
                onClick={() => {
                  setKeyword('');
                  setStatusFilter(undefined);
                }}
              >
                {t('common.resetFilters')}
              </ShopButton>
            </div>
          ) : undefined,
        }}
        columns={[
          {
            title: t('pages.logisticsCarriers.name'),
            dataIndex: 'name',
            key: 'name',
            onCell: () => carrierTableCell(t('pages.logisticsCarriers.name')),
          },
          {
            title: t('pages.logisticsCarriers.trackingCode'),
            dataIndex: 'trackingCode',
            key: 'trackingCode',
            width: 180,
            onCell: () => carrierTableCell(t('pages.logisticsCarriers.trackingCode')),
          },
          {
            title: t('common.status'),
            dataIndex: 'status',
            key: 'status',
            width: 120,
            onCell: () => carrierTableCell(t('common.status')),
            render: (status: string) => (
              <ShopTag color={String(status || '').trim().toUpperCase() === 'ACTIVE' ? 'green' : 'default'}>
                {formatCarrierStatus(status)}
              </ShopTag>
            ),
          },
          {
            title: t('pages.logisticsCarriers.readiness'),
            key: 'readiness',
            width: 150,
            onCell: () => carrierTableCell(t('pages.logisticsCarriers.readiness')),
            render: (_: unknown, carrier: LogisticsCarrier) => {
              const readySignals = getCarrierReadiness(carrier);
              return (
                <ShopTag color={readySignals >= 4 ? 'green' : readySignals >= 3 ? 'orange' : 'red'}>
                  {t('pages.logisticsCarriers.readySignals', { count: readySignals })}
                </ShopTag>
              );
            },
          },
          {
            title: t('pages.logisticsCarriers.sortOrder'),
            dataIndex: 'sortOrder',
            key: 'sortOrder',
            width: 100,
            onCell: () => carrierTableCell(t('pages.logisticsCarriers.sortOrder')),
          },
          {
            title: t('common.actions'),
            key: 'actions',
            width: 240,
            onCell: () => carrierTableCell(t('common.actions')),
            render: (_: unknown, carrier: LogisticsCarrier) => {
              const carrierName = carrier.name || `#${carrier.id}`;
              const isActive = String(carrier.status || 'ACTIVE').trim().toUpperCase() === 'ACTIVE';
              const toggleActionLabel = `${t(isActive ? 'pages.brandAdmin.disable' : 'pages.brandAdmin.enable')}: ${carrierName}`;
              const editActionLabel = `${t('common.edit')}: ${carrierName}`;
              const deleteActionLabel = `${t('common.delete')}: ${carrierName}`;
              return (
                <ShopSpace wrap>
                  {canWriteCarriers ? (
                    <ShopButton
                      size="small"
                      disabled={carrierActionDisabled}
                      aria-label={toggleActionLabel}
                      title={toggleActionLabel}
                      data-testid={`carrier-status-toggle-${carrier.id}`}
                      onClick={() => { void handleToggleCarrierStatus(carrier); }}
                    >
                      {t(isActive ? 'pages.brandAdmin.disable' : 'pages.brandAdmin.enable')}
                    </ShopButton>
                  ) : null}
                  {canWriteCarriers ? <ShopButton size="small" disabled={carrierActionDisabled} aria-label={editActionLabel} title={editActionLabel} onClick={() => openModal(carrier)}>{t('common.edit')}</ShopButton> : null}
                  {canDeleteCarriers ? (
                    <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                      title={t('pages.logisticsCarriers.deleteConfirm')}
                      description={carrierName}
                      onConfirm={() => handleDelete(carrier.id)}
                      disabled={carrierActionDisabled}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      okButtonProps={{ danger: true, disabled: carrierActionDisabled, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                      cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
                    >
                      <ShopButton size="small" danger disabled={carrierActionDisabled} aria-label={deleteActionLabel} title={deleteActionLabel}>{t('common.delete')}</ShopButton>
                    </ShopPopconfirm>
                  ) : null}
                </ShopSpace>
              );
            },
          },
        ]}
      />
        </>
      ) : null}

      <ShopModal
        className="profile-mobile-safe-modal logistics-carrier-page__editorModal"
        title={editingCarrier ? t('pages.logisticsCarriers.editTitle') : t('pages.logisticsCarriers.addTitle')}
        open={modalOpen}
        onOk={handleSave}
        confirmLoading={saving}
        onClose={closeModal}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: carrierActionDisabled, 'aria-label': saveCarrierActionLabel, title: saveCarrierActionLabel }}
        cancelButtonProps={{ 'aria-label': cancelCarrierActionLabel, title: cancelCarrierActionLabel }}
      >
        <Form form={form} layout="vertical">
	          <Form.Item name="name" label={t('pages.logisticsCarriers.name')} rules={[{ required: true, message: t('pages.logisticsCarriers.nameRequired') }]}>
	            <ShopInput maxLength={100} showCount placeholder="DHL Express" aria-label={carrierNameInputLabel} title={carrierNameInputLabel} />
	          </Form.Item>
	          <Form.Item name="trackingCode" label={t('pages.logisticsCarriers.trackingCode')} rules={[{ required: true, message: t('pages.logisticsCarriers.codeRequired') }]}>
	            <ShopInput maxLength={64} showCount placeholder="100001" aria-label={carrierCodeInputLabel} title={carrierCodeInputLabel} />
	          </Form.Item>
	          <Form.Item name="status" label={t('common.status')} rules={[{ required: true }]}>
	            <ShopSelect popupClassName="shop-mobile-popup-layer"
	              ariaLabel={carrierModalStatusLabel}
	              title={carrierModalStatusLabel}
	              options={[
	                { value: 'ACTIVE', label: t('pages.logisticsCarriers.active') },
	                { value: 'INACTIVE', label: t('pages.logisticsCarriers.inactive') },
	              ]}
	            />
	          </Form.Item>
	          <Form.Item name="sortOrder" label={t('pages.logisticsCarriers.sortOrder')}>
	            <ShopInputNumber min={0} precision={0} className="logistics-carrier-page__sortInput" aria-label={carrierSortInputLabel} title={carrierSortInputLabel} />
	          </Form.Item>
        </Form>
      </ShopModal>
    </div>
  );
};

export default LogisticsCarrierManagement;
