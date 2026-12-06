import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import ShopInput from '../components/ShopInput';
import ShopModal from '../components/ShopModal';
import ShopConfirm from '../components/ShopConfirm';
import ShopEmpty from '../components/ShopEmpty';
import ShopSelect from '../components/ShopSelect';
import ShopCheckbox, { ShopCheckboxGroup } from '../components/ShopCheckbox';
import { SafetyCertificateOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { useNavigate } from 'react-router-dom';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import type { AdminRole } from '../types';
import {
  ADMIN_NAV_PAGE_PERMISSIONS,
  ADMIN_PAGE_PERMISSIONS,
  ADMIN_PERMISSION_FALLBACK_LABELS,
  AUDIT_LOGS_PURGE_PERMISSION,
  CONFIG_CENTER_APPLY_PERMISSION,
  CONFIG_CENTER_PAGE_PERMISSION,
  CONFIG_CENTER_PUBLISH_PERMISSION,
  DOCKER_ACTION_PERMISSION,
  DOCKER_PAGE_PERMISSION,
  DOCKER_READ_PERMISSION,
  LOGS_DEBUG_PERMISSION,
  LOGS_DOWNLOAD_PERMISSION,
  LOGS_PAGE_PERMISSION,
  PERMISSIONS_PAGE_PERMISSION,
  SYSTEM_PAGE_PERMISSION,
  SYSTEM_STATUS_PERMISSION,
  adminPermissionLabelKey,
} from '../utils/roles';
import { csvRow } from '../utils/csvExport';
import { downloadBlob } from '../utils/adminDownload';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import message from '../components/ShopMessage';
import './PermissionManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;
const RESERVED_ROLE_CODES = new Set(['USER', 'ADMIN', 'SUPER_ADMIN']);
export const CUSTOM_ROLE_EXCLUDED_PERMISSIONS = new Set<string>([
  PERMISSIONS_PAGE_PERMISSION,
  DOCKER_PAGE_PERMISSION,
  DOCKER_READ_PERMISSION,
  DOCKER_ACTION_PERMISSION,
  CONFIG_CENTER_PAGE_PERMISSION,
  CONFIG_CENTER_APPLY_PERMISSION,
  CONFIG_CENTER_PUBLISH_PERMISSION,
  LOGS_PAGE_PERMISSION,
  LOGS_DEBUG_PERMISSION,
  LOGS_DOWNLOAD_PERMISSION,
  SYSTEM_PAGE_PERMISSION,
  SYSTEM_STATUS_PERMISSION,
  AUDIT_LOGS_PURGE_PERMISSION,
]);
const CUSTOM_ROLE_ASSIGNABLE_PERMISSIONS = Array.from(new Set(
  ADMIN_PAGE_PERMISSIONS.filter((permission) => !CUSTOM_ROLE_EXCLUDED_PERMISSIONS.has(permission)),
));
const NAV_PERMISSION_SET = new Set<string>(ADMIN_NAV_PAGE_PERMISSIONS);
const COLLAPSED_PERMISSION_TAG_LIMIT = 8;

type PermissionGroupSpec = {
  key: string;
  labelKey: string;
  prefixes: string[];
};

const PERMISSION_GROUP_SPECS: PermissionGroupSpec[] = [
  { key: 'dashboard', labelKey: 'adminLayout.groupDashboard', prefixes: ['dashboard'] },
  { key: 'catalog', labelKey: 'adminLayout.groupCatalog', prefixes: ['products', 'brands', 'categories', 'pet-gallery'] },
  { key: 'orders', labelKey: 'adminLayout.groupOrders', prefixes: ['orders', 'logistics-carriers', 'coupons', 'seckill', 'announcements'] },
  { key: 'customers', labelKey: 'adminLayout.groupCustomers', prefixes: ['users', 'loyalty', 'support', 'reviews', 'questions', 'notifications'] },
  { key: 'system', labelKey: 'adminLayout.groupSystem', prefixes: ['system', 'docker', 'registry', 'config-center', 'traffic-control', 'alerts', 'bugs', 'audit-logs', 'ip-blacklist', 'logs'] },
];

const matchesPermissionPrefix = (permission: string, prefix: string) => (
  permission === prefix || permission.startsWith(`${prefix}:`)
);

const buildGroupedPermissions = (): Array<{ key: string; labelKey: string; permissions: string[] }> => {
  const assigned = new Set<string>();
  const groups = PERMISSION_GROUP_SPECS.map((spec) => {
    const matched = CUSTOM_ROLE_ASSIGNABLE_PERMISSIONS.filter((permission) => (
      !assigned.has(permission) && spec.prefixes.some((prefix) => matchesPermissionPrefix(permission, prefix))
    ));
    matched.forEach((permission) => assigned.add(permission));
    return { key: spec.key, labelKey: spec.labelKey, permissions: matched };
  });
  const remaining = CUSTOM_ROLE_ASSIGNABLE_PERMISSIONS.filter((permission) => !assigned.has(permission));
  if (remaining.length > 0) {
    const systemGroup = groups.find((group) => group.key === 'system');
    if (systemGroup) {
      systemGroup.permissions = [...systemGroup.permissions, ...remaining];
    }
  }
  return groups.filter((group) => group.permissions.length > 0);
};

export const PERMISSION_GROUPS = buildGroupedPermissions();

const isReservedRole = (role?: AdminRole | null) => RESERVED_ROLE_CODES.has(String(role?.code || '').trim().toUpperCase());
const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const PermissionManagement: React.FC = () => {
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleLoadError, setRoleLoadError] = useState<string | null>(null);
  const [roleSnapshotLoaded, setRoleSnapshotLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [editingRole, setEditingRole] = useState<AdminRole | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [pendingDeactivatePayload, setPendingDeactivatePayload] = useState<Partial<AdminRole> | null>(null);
  const [expandedRoleCodes, setExpandedRoleCodes] = useState<Record<string, boolean>>({});
  const [registryExtraPermissions, setRegistryExtraPermissions] = useState<string[]>([]);
  const {
    loaded: permissionsLoaded,
    error: permissionError,
    isSuperAdmin,
    reloadPermissions,
  } = useAdminPermissions();
  const permissionCheckStatus: 'loading' | 'ready' | 'error' = !permissionsLoaded
    ? 'loading'
    : permissionError
      ? 'error'
      : 'ready';
  const [form] = Form.useForm();
  const selectedPermissions = (Form.useWatch('permissions', form) as string[] | undefined) || [];
  const selectedStatus = Form.useWatch('status', form) as string | undefined;
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const effectiveLoadError = roleLoadError || permissionError;
  const roleActionDisabled = loading || Boolean(effectiveLoadError) || !roleSnapshotLoaded;
  const roleActionUnavailableMessage = effectiveLoadError || (loading ? t('common.loading') : t('pages.permissions.fetchFailed'));

  const mountedRef = useRef(true);
  const roleFetchSeqRef = useRef(0);
  const roleAbortRef = useRef<AbortController | null>(null);
  const savingRef = useRef(false);

  const formatPermissionLabel = useCallback((permission: string) => {
    const labelKey = adminPermissionLabelKey(permission);
    const fallbackLabel = ADMIN_PERMISSION_FALLBACK_LABELS[permission];
    return fallbackLabel ? t(labelKey, { defaultValue: fallbackLabel }) : t(labelKey);
  }, [t]);

  const toggleGroupPermissions = useCallback((groupPermissions: string[], shouldSelectAll: boolean) => {
    const currentSet = new Set<string>((form.getFieldValue('permissions') as string[] | undefined) || []);
    if (shouldSelectAll) {
      groupPermissions.forEach((permission) => currentSet.add(permission));
    } else {
      groupPermissions.forEach((permission) => currentSet.delete(permission));
    }
    form.setFieldValue('permissions', Array.from(currentSet));
  }, [form]);

  const loadRoles = useCallback(async () => {
    roleAbortRef.current?.abort();
    const requestSeq = roleFetchSeqRef.current + 1;
    roleFetchSeqRef.current = requestSeq;
    const abortController = createApiAbortController();
    roleAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && roleFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    try {
      setLoading(true);
      const res = await adminApi.getRoles({ signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setRoleLoadError(null);
      setRoles(res.data || []);
      setRoleSnapshotLoaded(true);
    } catch (err: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(err, t('pages.permissions.fetchFailed'), language);
      setRoleLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (roleAbortRef.current === abortController) {
        roleAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLoading(false);
      }
    }
  }, [language, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      roleFetchSeqRef.current += 1;
      roleAbortRef.current?.abort();
      roleAbortRef.current = null;
      savingRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (permissionCheckStatus === 'error') {
      setLoading(false);
      return;
    }
    if (permissionCheckStatus !== 'ready') return;
    if (!isSuperAdmin) {
      message.error(t('pages.permissions.superAdminOnly'));
      navigate('/admin/users', { replace: true });
      return;
    }
    loadRoles();
  }, [isSuperAdmin, loadRoles, navigate, permissionCheckStatus, t]);

  useEffect(() => {
    if (permissionCheckStatus !== 'ready' || !isSuperAdmin || typeof adminApi?.getRolePermissions !== 'function') return;
    let disposed = false;
    const abortController = createApiAbortController();
    Promise.resolve(adminApi.getRolePermissions({ signal: abortController.signal }))
      .then((res) => {
        if (disposed || abortController.signal.aborted) return;
        const excluded = new Set([
          ...CUSTOM_ROLE_EXCLUDED_PERMISSIONS,
          ...(res?.data?.superAdminOnlyPermissions || []),
          ...CUSTOM_ROLE_ASSIGNABLE_PERMISSIONS,
        ]);
        const extras = (res?.data?.allPermissions || []).filter((perm) => Boolean(perm) && !excluded.has(perm));
        setRegistryExtraPermissions(Array.from(new Set(extras)));
      })
      .catch(() => {
        if (!disposed && !abortController.signal.aborted) setRegistryExtraPermissions([]);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [isSuperAdmin, permissionCheckStatus]);

  const filteredRoles = useMemo(() => {
    const text = keyword.trim().toLowerCase();
    if (!text) return roles;
    return roles.filter((role) => (
      String(role.code || '').toLowerCase().includes(text)
      || String(role.name || '').toLowerCase().includes(text)
      || String(role.description || '').toLowerCase().includes(text)
    ));
  }, [keyword, roles]);

  const openRoleModal = (role?: AdminRole) => {
    if (isReservedRole(role)) {
      message.info(t('pages.permissions.reservedRoleReadonly'));
      return;
    }
    if (roleActionDisabled) {
      message.warning(roleActionUnavailableMessage);
      return;
    }
    setEditingRole(role || null);
    form.resetFields();
    form.setFieldsValue(
      role
        ? {
          ...role,
          status: role.status || 'ACTIVE',
          permissions: (role.permissions || []).filter((permission) => !CUSTOM_ROLE_EXCLUDED_PERMISSIONS.has(permission)),
        }
        : { code: '', name: '', description: '', status: 'ACTIVE', permissions: ['dashboard', 'support'] },
    );
    setModalOpen(true);
  };

  const closeRoleModal = () => {
    if (saving || savingRef.current) return;
    setPendingDeactivatePayload(null);
    setModalOpen(false);
    setEditingRole(null);
    form.resetFields();
  };

  const commitRoleSave = async (payload: Partial<AdminRole>) => {
    if (!mountedRef.current || savingRef.current) return;
    if (roleActionDisabled) {
      message.warning(roleActionUnavailableMessage);
      return;
    }
    savingRef.current = true;
    try {
      setSaving(true);
      await adminApi.saveRole(payload);
      if (!mountedRef.current) return;
      message.success(t('messages.updateSuccess'));
      setPendingDeactivatePayload(null);
      setModalOpen(false);
      setEditingRole(null);
      form.resetFields();
      await loadRoles();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('messages.saveFailed'), language));
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  const saveRole = async () => {
    if (!mountedRef.current || savingRef.current) return;
    if (roleActionDisabled) {
      message.warning(roleActionUnavailableMessage);
      return;
    }
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      const sanitizedPermissions = Array.isArray(values.permissions)
        ? values.permissions.filter((permission: string) => !CUSTOM_ROLE_EXCLUDED_PERMISSIONS.has(permission))
        : [];
      const payload = { ...editingRole, ...values, permissions: sanitizedPermissions };
      const wasActive = Boolean(editingRole) && String(editingRole?.status || 'ACTIVE').trim().toUpperCase() === 'ACTIVE';
      const nextStatus = String(values.status || 'ACTIVE').trim().toUpperCase();
      if (wasActive && nextStatus === 'INACTIVE') {
        setPendingDeactivatePayload(payload);
        return;
      }
      await commitRoleSave(payload);
    } catch (err: unknown) {
      if (isFormValidationError(err)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('messages.saveFailed'), language));
    }
  };

  const exportRoles = () => {
    if (roleActionDisabled) {
      message.warning(roleActionUnavailableMessage);
      return;
    }
    const header = ['code', 'name', 'description', 'status', 'permissions'];
    const rows = filteredRoles.map((role) => [
      role.code,
      role.name,
      role.description || '',
      role.status || '',
      (role.permissions || []).join('|'),
    ]);
    const csv = [header, ...rows]
      .map((row) => csvRow(row))
      .join('\r\n');
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, 'admin-roles.csv');
  };

  const pageLabel = t('pages.permissions.title');
  const roleEditorLabel = editingRole?.name || editingRole?.code || t('pages.permissions.newRole');
  const searchLabel = `${pageLabel}: ${t('pages.permissions.searchPlaceholder')}`;
  const newRoleActionLabel = `${pageLabel}: ${t('pages.permissions.newRole')}`;
  const exportActionLabel = `${pageLabel}: ${t('pages.permissions.export')}`;
  const saveRoleActionLabel = `${t('common.save')}: ${roleEditorLabel}`;
  const cancelRoleActionLabel = `${t('common.cancel')}: ${roleEditorLabel}`;
  const showInitialRoleLoading = (permissionCheckStatus === 'loading' || loading) && !roleSnapshotLoaded && !effectiveLoadError;
  const roleSnapshotUnavailable = Boolean(effectiveLoadError) && !roleSnapshotLoaded;
  const canRenderRoleSnapshot = !showInitialRoleLoading && !roleSnapshotUnavailable;
  const hasKeywordFilter = keyword.trim().length > 0;
  const isDeactivatingActiveRole = Boolean(
    editingRole
    && String(editingRole.status || 'ACTIVE').trim().toUpperCase() === 'ACTIVE'
    && String(selectedStatus || 'ACTIVE').trim().toUpperCase() === 'INACTIVE'
  );

  return (
    <div className="permission-management-page">
      <Title level={4}>{t('pages.permissions.title')}</Title>
      <Text type="secondary">{t('pages.permissions.subtitle')}</Text>

      {roleLoadError && roleSnapshotLoaded ? (
        <ShopAlert
          className="permission-management-page__alert"
          type="warning"
          showIcon
          message={roleLoadError}
          description={t('pages.permissions.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-permissions-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={loadRoles}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/users')}>{t('adminLayout.users')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/system')}>{t('pages.adminDashboard.paymentReturnOps.providerReadinessAction')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {effectiveLoadError && !roleSnapshotLoaded ? (
        <div className="permission-management-page__error" data-admin-permissions-load-recovery="true">
          <PageError
            title={t('pages.permissions.fetchFailed')}
            description={effectiveLoadError}
            actions={[
              {
                key: 'retry',
                label: t('common.retry'),
                onClick: () => {
                  if (permissionError) {
                    void reloadPermissions();
                  } else {
                    void loadRoles();
                  }
                },
                type: 'primary',
              },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'users', label: t('adminLayout.users'), onClick: () => navigate('/admin/users'), type: 'default' },
              { key: 'system', label: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'), onClick: () => navigate('/admin/system'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {showInitialRoleLoading ? (
        <ShopCard
          className="permission-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderRoleSnapshot ? (
        <>
      <ShopCard className="permission-management-page__toolbar">
        <ShopSpace wrap className="permission-management-page__actions">
          <ShopInput
            allowClear
            prefix={<ShopIcon path={SI.search}  />}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            disabled={roleActionDisabled}
            placeholder={t('pages.permissions.searchPlaceholder')}
            aria-label={searchLabel}
            title={searchLabel}
            className="permission-management-page__searchInput"
          />
          <ShopButton type="primary" icon={<ShopIcon path={SI.plus}  />} disabled={roleActionDisabled} onClick={() => openRoleModal()} aria-label={newRoleActionLabel} title={newRoleActionLabel}>
            {t('pages.permissions.newRole')}
          </ShopButton>
          <ShopButton icon={<ShopIcon path={SI.download}  />} disabled={roleActionDisabled} onClick={exportRoles} aria-label={exportActionLabel} title={exportActionLabel}>
            {t('pages.permissions.export')}
          </ShopButton>
        </ShopSpace>
      </ShopCard>

      <ShopAlert
        className="permission-management-page__guard permission-management__toolbarField"
        type="info"
        showIcon
        message={t('pages.permissions.guardTitle')}
        description={t('pages.permissions.guardText')}
      />

      <Table
        className="permission-management-page__table admin-shared-card-table"
        rowKey="code"
        loading={loading}
        dataSource={filteredRoles}
        pagination={{ pageSize: 10, showTotal: (total) => t('common.tableTotal', { count: total }) }}
        bordered
        scroll={{ x: 1080 }}
        locale={hasKeywordFilter ? {
          emptyText: (
            <ShopEmpty
              description={(
                <ShopSpace direction="vertical" size={2}>
                  <Text strong>{t('common.filteredEmptyTitle')}</Text>
                  <Text type="secondary">{t('common.filteredEmptyDescription')}</Text>
                </ShopSpace>
              )}
            >
              <ShopButton onClick={() => setKeyword('')}>
                {t('common.resetFilters')}
              </ShopButton>
            </ShopEmpty>
          ),
        } : undefined}
        columns={[
          {
            title: t('pages.permissions.roleCode'),
            dataIndex: 'code',
            width: 160,
            onCell: () => ({ 'data-label': t('pages.permissions.roleCode') } as React.TdHTMLAttributes<HTMLElement>),
            render: (value) => <ShopTag color="purple">{value}</ShopTag>,
          },
          {
            title: t('pages.permissions.roleName'),
            dataIndex: 'name',
            width: 170,
            onCell: () => ({ 'data-label': t('pages.permissions.roleName') } as React.TdHTMLAttributes<HTMLElement>),
          },
          {
            title: t('common.status'),
            dataIndex: 'status',
            width: 105,
            onCell: () => ({ 'data-label': t('common.status') } as React.TdHTMLAttributes<HTMLElement>),
            render: (value?: string) => {
              const normalized = String(value || 'ACTIVE').trim().toUpperCase();
              return (
                <ShopTag color={normalized === 'ACTIVE' ? 'green' : 'default'}>
                  {normalized === 'ACTIVE' || normalized === 'INACTIVE' ? t(`status.${normalized}`) : normalized}
                </ShopTag>
              );
            },
          },
          {
            title: t('pages.permissions.description'),
            dataIndex: 'description',
            width: 220,
            onCell: () => ({ 'data-label': t('pages.permissions.description') } as React.TdHTMLAttributes<HTMLElement>),
            render: (value) => value || '-',
          },
          {
            title: t('pages.permissions.permissionPages'),
            dataIndex: 'permissions',
            onCell: () => ({ 'data-label': t('pages.permissions.permissionPages') } as React.TdHTMLAttributes<HTMLElement>),
            render: (permissions: string[] | undefined, role: AdminRole) => {
              const list = permissions || [];
              const pageCount = list.filter((perm) => NAV_PERMISSION_SET.has(perm)).length;
              const actionCount = Math.max(0, list.length - pageCount);
              const isExpanded = Boolean(expandedRoleCodes[role.code]);
              const visiblePermissions = isExpanded ? list : list.slice(0, COLLAPSED_PERMISSION_TAG_LIMIT);
              const hiddenCount = Math.max(0, list.length - visiblePermissions.length);
              const roleLabel = role.name || role.code;
              return (
                <div className="permission-management-page__permCell">
                  <div className="permission-management-page__permSummary">
                    <Text type="secondary">
                      {t('pages.permissions.permissionSummary', {
                        pages: pageCount,
                        actions: actionCount,
                        defaultValue: `${pageCount} pages · ${actionCount} actions`,
                      })}
                    </Text>
                  </div>
                  <ShopSpace wrap size={[4, 4]}>
                    {visiblePermissions.map((permission) => (
                      <ShopTag key={permission}>{formatPermissionLabel(permission)}</ShopTag>
                    ))}
                    {list.length > COLLAPSED_PERMISSION_TAG_LIMIT ? (
                      <ShopButton
                        size="small"
                        type="link"
                        className="permission-management-page__expandToggle"
                        aria-expanded={isExpanded}
                        aria-label={`${roleLabel}: ${isExpanded ? t('common.collapse', { defaultValue: 'Show less' }) : `+${hiddenCount} more`}`}
                        onClick={() => setExpandedRoleCodes((prev) => ({ ...prev, [role.code]: !prev[role.code] }))}
                      >
                        {isExpanded
                          ? t('common.collapse', { defaultValue: 'Show less' })
                          : `+${hiddenCount} ${t('common.more', { defaultValue: 'more' })}`}
                      </ShopButton>
                    ) : null}
                  </ShopSpace>
                </div>
              );
            },
          },
          {
            title: t('common.actions'),
            width: 120,
            onCell: () => ({ 'data-label': t('common.actions') } as React.TdHTMLAttributes<HTMLElement>),
            render: (_, role) => {
              if (isReservedRole(role)) return <ShopTag>{t('pages.permissions.systemRole')}</ShopTag>;
              const roleLabel = role.name || role.code;
              const editActionLabel = `${t('common.edit')}: ${roleLabel}`;
              return (
                <ShopButton size="small" icon={<SafetyCertificateOutlined />} disabled={roleActionDisabled} aria-label={editActionLabel} title={editActionLabel} onClick={() => openRoleModal(role)}>
                  {t('common.edit')}
                </ShopButton>
              );
            },
          },
        ]}
      />
        </>
      ) : null}

      <ShopModal
        title={editingRole ? t('pages.permissions.editRole') : t('pages.permissions.newRole')}
        open={modalOpen}
        onOk={saveRole}
        onClose={closeRoleModal}
        confirmLoading={saving}
        maskClosable={!saving}
        closable={!saving}
        closeLabel={t('pages.permissions.closeRoleModal')}
        width={720}
        className="profile-mobile-safe-modal permission-management-page__modal"
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: roleActionDisabled, 'aria-label': saveRoleActionLabel, title: saveRoleActionLabel }}
        cancelButtonProps={{ 'aria-label': cancelRoleActionLabel, title: cancelRoleActionLabel }}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="code" label={t('pages.permissions.roleCode')} rules={[{ required: true }]}>
            <ShopInput disabled={Boolean(editingRole)} maxLength={50} showCount placeholder="CUSTOMER_SERVICE" aria-label={`${roleEditorLabel}: ${t('pages.permissions.roleCode')}`} title={`${roleEditorLabel}: ${t('pages.permissions.roleCode')}`} />
          </Form.Item>
          <Form.Item name="name" label={t('pages.permissions.roleName')} rules={[{ required: true }]}>
            <ShopInput maxLength={100} showCount aria-label={`${roleEditorLabel}: ${t('pages.permissions.roleName')}`} title={`${roleEditorLabel}: ${t('pages.permissions.roleName')}`} />
          </Form.Item>
          <Form.Item name="description" label={t('pages.permissions.description')}>
            <ShopInput maxLength={500} showCount aria-label={`${roleEditorLabel}: ${t('pages.permissions.description')}`} title={`${roleEditorLabel}: ${t('pages.permissions.description')}`} />
          </Form.Item>
          <Form.Item name="status" label={t('common.status')} rules={[{ required: true }]}>
            <ShopSelect
              popupClassName="shop-mobile-popup-layer"
              ariaLabel={`${roleEditorLabel}: ${t('common.status')}`}
              title={`${roleEditorLabel}: ${t('common.status')}`}
              options={[
                { value: 'ACTIVE', label: t('status.ACTIVE') },
                { value: 'INACTIVE', label: t('status.INACTIVE') },
              ]}
            />
          </Form.Item>
          {isDeactivatingActiveRole ? (
            <ShopAlert
              className="permission-management-page__alert"
              type="warning"
              showIcon
              message={t('pages.permissions.deactivateRoleWarningTitle')}
              description={t('pages.permissions.deactivateRoleWarning')}
            />
          ) : null}
          <ShopAlert
            className="permission-management-page__alert"
            type="info"
            showIcon
            message={t('pages.permissions.superAdminOnlyNote')}
          />
          <Form.Item name="permissions" label={t('pages.permissions.permissionPages')} rules={[{ required: true }]}>
            <ShopCheckboxGroup
              className="permission-management-page__checkboxGroup"
              ariaLabel={`${roleEditorLabel}: ${t('pages.permissions.permissionPages')}`}
              title={`${roleEditorLabel}: ${t('pages.permissions.permissionPages')}`}
            >
              <div className="permission-management-page__permissionGroups">
                {PERMISSION_GROUPS.map((group) => {
                  const groupSelectedCount = group.permissions.filter((permission) => selectedPermissions.includes(permission)).length;
                  const allGroupChecked = groupSelectedCount === group.permissions.length && group.permissions.length > 0;
                  const groupIndeterminate = groupSelectedCount > 0 && !allGroupChecked;
                  const groupLabel = t(group.labelKey);
                  return (
                    <section key={group.key} className="permission-management-page__permissionGroup">
                      <div className="permission-management-page__permissionGroupHeader">
                        <ShopCheckbox
                          checked={allGroupChecked}
                          indeterminate={groupIndeterminate}
                          onChange={(event) => toggleGroupPermissions(group.permissions, event.target.checked)}
                          ariaLabel={`${roleEditorLabel}: ${groupLabel} (${t('common.all')})`}
                          title={`${roleEditorLabel}: ${groupLabel} (${t('common.all')})`}
                        >
                          <strong>{groupLabel}</strong>
                        </ShopCheckbox>
                        <ShopTag color={allGroupChecked ? 'green' : groupSelectedCount > 0 ? 'blue' : 'default'}>
                          {groupSelectedCount}/{group.permissions.length}
                        </ShopTag>
                      </div>
                      <div className="permission-management-page__permissionGrid">
                        {group.permissions.map((permission) => {
                          const permissionLabel = formatPermissionLabel(permission);
                          return (
                            <ShopCheckbox
                              key={permission}
                              value={permission}
                              title={`${roleEditorLabel}: ${permissionLabel}`}
                              ariaLabel={`${roleEditorLabel}: ${permissionLabel}`}
                            >
                              {permissionLabel}
                            </ShopCheckbox>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
                {registryExtraPermissions.length > 0 ? (
                  <section key="registry-extra" className="permission-management-page__permissionGroup">
                    <div className="permission-management-page__permissionGroupHeader">
                      <ShopCheckbox
                        checked={registryExtraPermissions.every((permission) => selectedPermissions.includes(permission))}
                        indeterminate={
                          registryExtraPermissions.some((permission) => selectedPermissions.includes(permission))
                          && !registryExtraPermissions.every((permission) => selectedPermissions.includes(permission))
                        }
                        onChange={(event) => toggleGroupPermissions(registryExtraPermissions, event.target.checked)}
                        ariaLabel={`${roleEditorLabel}: ${t('pages.permissions.permissionPages')} (${t('common.all')})`}
                        title={`${roleEditorLabel}: ${t('pages.permissions.permissionPages')} (${t('common.all')})`}
                      >
                        <strong>{t('pages.permissions.permissionPages')}</strong>
                      </ShopCheckbox>
                    </div>
                    <div className="permission-management-page__permissionGrid">
                      {registryExtraPermissions.map((permission) => {
                        const permissionLabel = formatPermissionLabel(permission);
                        return (
                          <ShopCheckbox
                            key={permission}
                            value={permission}
                            title={`${roleEditorLabel}: ${permissionLabel}`}
                            ariaLabel={`${roleEditorLabel}: ${permissionLabel}`}
                          >
                            {permissionLabel}
                          </ShopCheckbox>
                        );
                      })}
                    </div>
                  </section>
                ) : null}
              </div>
            </ShopCheckboxGroup>
          </Form.Item>
        </Form>
      </ShopModal>

      <ShopConfirm
        open={Boolean(pendingDeactivatePayload)}
        title={t('pages.permissions.deactivateRoleWarningTitle')}
        description={t('pages.permissions.deactivateRoleWarning')}
        okText={t('common.confirm')}
        cancelText={t('common.cancel')}
        closeLabel={t('pages.permissions.closeRoleModal')}
        confirmLoading={saving}
        okButtonProps={{ danger: true }}
        onCancel={() => {
          if (!saving) setPendingDeactivatePayload(null);
        }}
        onOk={() => {
          if (pendingDeactivatePayload) {
            return commitRoleSave(pendingDeactivatePayload);
          }
          return undefined;
        }}
      />
    </div>
  );
};

export default PermissionManagement;
