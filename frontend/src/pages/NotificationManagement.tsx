import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Form } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopSegmented from '../components/ShopSegmented';
import ShopMultiSelect from '../components/ShopMultiSelect';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import { CheckCircleOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type { AdminNotificationSummary, User } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { stripUnsafeHtml } from '../utils/sanitizeHtml';
import { dispatchDomEvent } from '../utils/domEvents';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { NOTIFICATIONS_BROADCAST_PERMISSION } from '../utils/roles';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import ShopDivider from '../components/ShopDivider';
import message from '../components/ShopMessage';
import './NotificationManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;

const conversionHookPattern = /(coupon|discount|offer|shipping|birthday|limited|bundle|save|\u4f18\u60e0|\u6298\u6263|\u5238|\u5305\u90ae|\u751f\u65e5|\u9650\u65f6|\u5957\u88c5|ahorro|oferta|cup[o\u00f3]n|env[i\u00ed]o)/i;
const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);
type PermissionStatus = 'loading' | 'ready' | 'error';
type DeliveryMode = 'ALL' | 'TARGETED';

const NotificationManagement: React.FC = () => {
  const [form] = Form.useForm();
  const [sending, setSending] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('ALL');
  const [targetUserIds, setTargetUserIds] = useState<number[]>([]);
  const [userOptions, setUserOptions] = useState<User[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [summary, setSummary] = useState<AdminNotificationSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [cleanupDays, setCleanupDays] = useState<number>(30);
  const [cleaningUp, setCleaningUp] = useState(false);
  const {
    loaded: permissionsLoaded,
    error: permissionsError,
    hasPermission,
    reloadPermissions,
  } = useAdminPermissions();
  const permissionStatus: PermissionStatus = !permissionsLoaded
    ? 'loading'
    : permissionsError
      ? 'error'
      : 'ready';
  const mountedRef = useRef(true);
  const broadcastRef = useRef(false);
  const cleanupRef = useRef(false);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const usersAbortRef = useRef<AbortController | null>(null);
  const usersLoadedRef = useRef(false);
  const userSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [broadcastPending, setBroadcastPending] = useState(false);
  const { t, language } = useLanguage();
  const notificationType = Form.useWatch('type', form) || 'PROMOTION';
  const contentFormat = Form.useWatch('contentFormat', form) || 'HTML';
  const notificationTitle = Form.useWatch('title', form) || '';
  const messageContent = Form.useWatch('message', form) || '';
  const canBroadcastNotifications = permissionStatus === 'ready'
    && hasPermission(NOTIFICATIONS_BROADCAST_PERMISSION);

  const loadSummary = useCallback(async () => {
    if (!mountedRef.current || typeof adminApi.getNotificationSummary !== 'function') return;
    summaryAbortRef.current?.abort();
    const abortController = createApiAbortController();
    summaryAbortRef.current = abortController;
    setSummaryLoading(true);
    try {
      const response = await adminApi.getNotificationSummary({ signal: abortController.signal });
      if (!mountedRef.current || abortController.signal.aborted || summaryAbortRef.current !== abortController) return;
      setSummary(response.data || null);
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || summaryAbortRef.current !== abortController) return;
      reportNonBlockingError('NotificationManagement.loadSummary', error);
    } finally {
      if (summaryAbortRef.current === abortController) summaryAbortRef.current = null;
      if (mountedRef.current) setSummaryLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async (keyword?: string) => {
    if (!mountedRef.current || typeof adminApi.getUsersPage !== 'function') return;
    usersAbortRef.current?.abort();
    const abortController = createApiAbortController();
    usersAbortRef.current = abortController;
    setUsersLoading(true);
    try {
      const response = await adminApi.getUsersPage(
        { keyword: keyword?.trim() || undefined, page: 1, size: 20 },
        { signal: abortController.signal },
      );
      if (!mountedRef.current || abortController.signal.aborted || usersAbortRef.current !== abortController) return;
      const items = Array.isArray(response.data?.items) ? response.data.items : [];
      setUserOptions((prev) => {
        const merged = new Map<number, User>();
        for (const existing of prev) {
          if (targetUserIds.includes(existing.id)) merged.set(existing.id, existing);
        }
        for (const user of items) {
          merged.set(user.id, user);
        }
        return Array.from(merged.values());
      });
      usersLoadedRef.current = true;
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || usersAbortRef.current !== abortController) return;
      reportNonBlockingError('NotificationManagement.loadUsers', error);
    } finally {
      if (usersAbortRef.current === abortController) usersAbortRef.current = null;
      if (mountedRef.current) setUsersLoading(false);
    }
  }, [targetUserIds]);

  const handleUserSearch = useCallback((keyword: string) => {
    if (userSearchTimerRef.current) clearTimeout(userSearchTimerRef.current);
    userSearchTimerRef.current = setTimeout(() => {
      userSearchTimerRef.current = null;
      void loadUsers(keyword);
    }, 280);
  }, [loadUsers]);

  useEffect(() => {
    mountedRef.current = true;
    void loadSummary();
    return () => {
      mountedRef.current = false;
      broadcastRef.current = false;
      cleanupRef.current = false;
      summaryAbortRef.current?.abort();
      summaryAbortRef.current = null;
      usersAbortRef.current?.abort();
      usersAbortRef.current = null;
      if (userSearchTimerRef.current) {
        clearTimeout(userSearchTimerRef.current);
        userSearchTimerRef.current = null;
      }
    };
  }, [loadSummary]);

  useEffect(() => {
    if (deliveryMode === 'TARGETED' && !usersLoadedRef.current) {
      void loadUsers();
    }
  }, [deliveryMode, loadUsers]);

  const previewHtml = useMemo(() => stripUnsafeHtml(messageContent), [messageContent]);
  const safePreviewHtml = useMemo(
    () => previewHtml || stripUnsafeHtml(`<p>${t('pages.notificationAdmin.richPreview')}</p>`),
    [previewHtml, t],
  );
  const plainContent = useMemo(() => messageContent.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), [messageContent]);
  const notificationTargetLabel = notificationTitle.trim() || t('pages.notificationAdmin.title');
  const templateActionLabel = `${t('pages.notificationAdmin.useTemplate')}: ${t('pages.notificationAdmin.title')}`;
  const broadcastActionLabel = deliveryMode === 'TARGETED'
    ? `${t('pages.notificationAdmin.sendTargeted')}: ${notificationTargetLabel}`
    : `${t('pages.notificationAdmin.sendAll')}: ${notificationTargetLabel}`;
  const notificationBroadcastSummary = `${t(`status.${notificationType}`)} / ${t('pages.notificationAdmin.contentFormat')}: ${contentFormat}`;
  const notificationTypeLabel = `${t('pages.notificationAdmin.type')}: ${t(`status.${notificationType}`)}`;
  const notificationTitleInputLabel = `${t('pages.notificationAdmin.notificationTitle')}: ${notificationTargetLabel}`;
  const notificationContentFormatLabel = `${t('pages.notificationAdmin.contentFormat')}: ${contentFormat}`;
  const notificationContentInputLabel = `${t('pages.notificationAdmin.content')}: ${notificationTargetLabel}`;
  const permissionGateActive = permissionStatus !== 'ready' || !canBroadcastNotifications || broadcastPending;
  const permissionGateReason = permissionStatus === 'loading'
    ? t('pages.notificationAdmin.permissionLoading')
    : permissionStatus === 'error'
      ? t('pages.notificationAdmin.permissionLoadFailed')
      : t('pages.notificationAdmin.noBroadcastPermission');
  const readinessSignals = useMemo(() => {
    const normalized = `${notificationTitle} ${plainContent}`.toLowerCase();
    const hasTitle = notificationTitle.trim().length >= 6 && notificationTitle.trim().length <= 80;
    const hasContent = plainContent.length >= 30;
    const hasLink = /href=|https?:\/\/|\/(products|coupons|cart|checkout)/i.test(messageContent);
    const hasConversionHook = conversionHookPattern.test(normalized);
    const readyCount = Number(hasTitle) + Number(hasContent) + Number(hasLink) + Number(hasConversionHook);
    return { hasTitle, hasContent, hasLink, hasConversionHook, readyCount };
  }, [messageContent, notificationTitle, plainContent]);

  const handleSend = async () => {
    if (!mountedRef.current || broadcastRef.current) return;
    if (!canBroadcastNotifications) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (deliveryMode === 'TARGETED' && targetUserIds.length === 0) {
      message.warning(t('pages.notificationAdmin.targetUsersRequired'));
      return;
    }
    broadcastRef.current = true;
    setBroadcastPending(true);
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      setSending(true);
      const formattedMessage = values.contentFormat === 'HTML'
        ? stripUnsafeHtml(values.message || '')
        : values.message;
      const payload = {
        ...values,
        message: formattedMessage,
      };
      if (deliveryMode === 'TARGETED') {
        const res = await adminApi.sendNotification({
          userIds: targetUserIds,
          type: values.type,
          title: values.title,
          message: formattedMessage,
          contentFormat: values.contentFormat,
        });
        if (!mountedRef.current) return;
        const skippedCount = Array.isArray(res.data?.skippedUserIds) ? res.data.skippedUserIds.length : 0;
        message.success(
          skippedCount > 0
            ? t('pages.notificationAdmin.targetedSentPartial', { sent: res.data.sent, skipped: skippedCount })
            : t('pages.notificationAdmin.sent', { count: res.data.sent }),
        );
      } else {
        const res = await adminApi.broadcastNotification(payload);
        if (!mountedRef.current) return;
        message.success(t('pages.notificationAdmin.sent', { count: res.data.sent }));
      }
      dispatchDomEvent('shop:notifications-updated');
      form.resetFields();
      form.setFieldsValue({ type: 'PROMOTION', contentFormat: 'HTML' });
      setTargetUserIds([]);
      void loadSummary();
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.notificationAdmin.sendFailed'), language));
    } finally {
      broadcastRef.current = false;
      if (mountedRef.current) {
        setSending(false);
        setBroadcastPending(false);
      }
    }
  };

  const insertPromotionTemplate = () => {
    form.setFieldsValue({
      type: 'PROMOTION',
      title: t('pages.notificationAdmin.templateTitle'),
      contentFormat: 'HTML',
      message: t('pages.notificationAdmin.templateHtml'),
    });
  };

  const applyPresetTemplate = (preset: 'SYSTEM' | 'DELIVERY') => {
    form.setFieldsValue(preset === 'SYSTEM'
      ? {
          type: 'SYSTEM',
          title: t('pages.notificationAdmin.systemTemplateTitle'),
          contentFormat: 'TEXT',
          message: t('pages.notificationAdmin.systemTemplateText'),
        }
      : {
          type: 'DELIVERY',
          title: t('pages.notificationAdmin.deliveryTemplateTitle'),
          contentFormat: 'TEXT',
          message: t('pages.notificationAdmin.deliveryTemplateText'),
        });
  };

  const clearComposerForm = () => {
    form.resetFields();
    form.setFieldsValue({ type: 'PROMOTION', contentFormat: 'HTML', title: '', message: '' });
    setTargetUserIds([]);
  };

  const handleCleanupReadNotifications = async () => {
    if (!mountedRef.current || cleanupRef.current || !canBroadcastNotifications) return;
    cleanupRef.current = true;
    setCleaningUp(true);
    try {
      const days = Math.max(1, Math.min(365, Math.floor(Number(cleanupDays || 30))));
      const response = await adminApi.cleanupReadNotifications(days);
      if (!mountedRef.current) return;
      message.success(t('pages.notificationAdmin.cleanupSuccess', {
        count: response.data?.deleted ?? 0,
        days: response.data?.olderThanDays ?? days,
      }));
      void loadSummary();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.notificationAdmin.cleanupFailed'), language));
    } finally {
      cleanupRef.current = false;
      if (mountedRef.current) setCleaningUp(false);
    }
  };

  return (
    <div className={`notification-management-page notification-management-page--${language}`}>
      <ShopSpace align="center">
        <ShopIcon path={SI.bell} className="notification-management-page__titleIcon" />
        <Title level={3} className="notification-management-page__title">{t('pages.notificationAdmin.title')}</Title>
      </ShopSpace>
      <ShopDivider />

      <section className="notification-readiness">
        <div className="notification-readiness__copy">
          <span>{t('pages.notificationAdmin.readinessEyebrow')}</span>
          <h2>{t('pages.notificationAdmin.readinessTitle')}</h2>
          <p>{t('pages.notificationAdmin.readinessSubtitle')}</p>
        </div>
        <div className="notification-readiness__score">
          <strong>{readinessSignals.readyCount}/4</strong>
          <span>{t('pages.notificationAdmin.readySignals')}</span>
        </div>
        <div className="notification-readiness__checks">
          <ShopTag color={readinessSignals.hasTitle ? 'green' : 'orange'} icon={<CheckCircleOutlined />}>
            {t('pages.notificationAdmin.checkTitle')}
          </ShopTag>
          <ShopTag color={readinessSignals.hasContent ? 'green' : 'orange'} icon={<ShopIcon path={SI.bell} />}>
            {t('pages.notificationAdmin.checkContent')}
          </ShopTag>
          <ShopTag color={readinessSignals.hasLink ? 'green' : 'orange'} icon={<ShopIcon path={SI.link}  />}>
            {t('pages.notificationAdmin.checkLink')}
          </ShopTag>
          <ShopTag color={readinessSignals.hasConversionHook ? 'green' : 'orange'} icon={<ThunderboltOutlined />}>
            {t('pages.notificationAdmin.checkHook')}
          </ShopTag>
        </div>
      </section>

      <section className="notification-summary-strip" aria-label={t('pages.notificationAdmin.summaryLabel')}>
        <div className="notification-summary-strip__metrics">
          <div>
            <strong>{summary?.totalNotifications ?? '-'}</strong>
            <span>{t('pages.notificationAdmin.totalMetric')}</span>
          </div>
          <div>
            <strong>{summary?.unreadNotifications ?? '-'}</strong>
            <span>{t('pages.notificationAdmin.unreadMetric')}</span>
          </div>
          <div>
            <strong>{summary?.readNotifications ?? '-'}</strong>
            <span>{t('pages.notificationAdmin.readMetric')}</span>
          </div>
        </div>
        <div className="notification-summary-strip__actions">
          <ShopButton
            size="small"
            icon={<ReloadOutlined />}
            loading={summaryLoading}
            onClick={() => { void loadSummary(); }}
          >
            {t('common.refresh')}
          </ShopButton>
          <ShopInputNumber
            size="small"
            min={1}
            max={365}
            precision={0}
            value={cleanupDays}
            aria-label={t('pages.notificationAdmin.cleanupDaysLabel')}
            onChange={(value) => setCleanupDays(typeof value === 'number' ? value : 30)}
          />
          <ShopPopconfirm
            rootClassName="shop-mobile-popup-layer"
            disabled={!canBroadcastNotifications || cleaningUp}
            title={t('pages.notificationAdmin.cleanupConfirm', { days: cleanupDays })}
            okText={t('common.confirm')}
            cancelText={t('common.cancel')}
            okButtonProps={{ danger: true }}
            onConfirm={() => { void handleCleanupReadNotifications(); }}
          >
            <ShopButton
              size="small"
              danger
              loading={cleaningUp}
              disabled={!canBroadcastNotifications || cleaningUp}
            >
              {t('pages.notificationAdmin.cleanupAction', { days: cleanupDays })}
            </ShopButton>
          </ShopPopconfirm>
        </div>
      </section>

      <div className="notification-management-page__grid">
        <ShopCard title={t('pages.notificationAdmin.compose')}>
          {permissionStatus === 'loading' ? (
            <ShopAlert
              type="info"
              showIcon
              className="notification-management__formField"
              message={t('pages.notificationAdmin.permissionLoading')}
            />
          ) : null}
          {permissionStatus === 'error' ? (
            <ShopAlert
              type="error"
              showIcon
              className="notification-management__formField"
              message={t('pages.notificationAdmin.permissionLoadFailed')}
              action={(
                <ShopButton size="small" icon={<ReloadOutlined />} onClick={() => { void reloadPermissions(); }}>
                  {t('pages.notificationAdmin.permissionRetry')}
                </ShopButton>
              )}
            />
          ) : null}
          {permissionStatus === 'ready' && !canBroadcastNotifications ? (
            <ShopAlert
              type="warning"
              showIcon
              className="notification-management__formField"
              message={t('pages.notificationAdmin.noBroadcastPermission')}
            />
          ) : null}
          <ShopAlert
            type="info"
            showIcon
              className="notification-management__formField"
            message={deliveryMode === 'TARGETED'
              ? t('pages.notificationAdmin.targetedHint')
              : t('pages.notificationAdmin.broadcastHint')}
          />
          <Form
            form={form}
            layout="vertical"
            disabled={permissionGateActive}
            initialValues={{ type: 'PROMOTION', contentFormat: 'HTML', title: '', message: '' }}
          >
            <Form.Item label={t('pages.notificationAdmin.deliveryMode')}>
              <ShopSegmented
                ariaLabel={t('pages.notificationAdmin.deliveryMode')}
                value={deliveryMode}
                onChange={(value) => setDeliveryMode(value === 'TARGETED' ? 'TARGETED' : 'ALL')}
                options={[
                  { value: 'ALL', label: t('pages.notificationAdmin.modeAll') },
                  { value: 'TARGETED', label: t('pages.notificationAdmin.modeTargeted') },
                ]}
              />
            </Form.Item>
            {deliveryMode === 'TARGETED' ? (
              <Form.Item label={t('pages.notificationAdmin.targetUsers')} required>
                <ShopMultiSelect
                  mode="multiple"
                  showSearch
                  allowClear
                  filterOption={false}
                  loading={usersLoading}
                  value={targetUserIds.map(String)}
                  onSearch={handleUserSearch}
                  onChange={(values) => setTargetUserIds(values.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))}
                  placeholder={t('pages.notificationAdmin.targetUsersPlaceholder')}
                  ariaLabel={t('pages.notificationAdmin.targetUsers')}
                  popupClassName="shop-mobile-popup-layer"
                  options={userOptions.map((user) => ({
                    value: String(user.id),
                    label: `${user.username} (#${user.id})${user.email ? ` · ${user.email}` : ''}`,
                  }))}
                />
              </Form.Item>
            ) : null}
            <Form.Item name="type" label={t('pages.notificationAdmin.type')} rules={[{ required: true }]}>
              <ShopSelect popupClassName="shop-mobile-popup-layer"
                ariaLabel={notificationTypeLabel}
                title={notificationTypeLabel}
                options={[
                  { value: 'PROMOTION', label: t('status.PROMOTION') },
                  { value: 'SYSTEM', label: t('status.SYSTEM') },
                  { value: 'DELIVERY', label: t('status.DELIVERY') },
                  { value: 'ORDER', label: t('status.ORDER') },
                ]}
              />
            </Form.Item>
            <Form.Item
              name="title"
              label={t('pages.notificationAdmin.notificationTitle')}
              rules={[
                { required: true, message: t('pages.notificationAdmin.titleRequired') },
                { max: 100, message: t('pages.notificationAdmin.titleMaxLength', { count: 100 }) },
              ]}
            >
              <ShopInput maxLength={100} showCount placeholder={t('pages.notificationAdmin.titlePlaceholder')} aria-label={notificationTitleInputLabel} title={notificationTitleInputLabel} />
            </Form.Item>
            <Form.Item name="contentFormat" label={t('pages.notificationAdmin.contentFormat')}>
              <ShopSegmented
                ariaLabel={notificationContentFormatLabel}
                title={notificationContentFormatLabel}
                options={[
                  { value: 'HTML', label: t('pages.notificationAdmin.richText') },
                  { value: 'TEXT', label: t('pages.notificationAdmin.plainText') },
                ]}
              />
            </Form.Item>
            <Form.Item
              name="message"
              label={t('pages.notificationAdmin.content')}
              rules={[
                { required: true, message: t('pages.notificationAdmin.contentRequired') },
                { max: 5000, message: t('pages.notificationAdmin.contentMaxLength', { count: 5000 }) },
              ]}
            >
              <ShopTextArea
                rows={10}
                maxLength={5000}
                showCount
                placeholder={contentFormat === 'HTML' ? t('pages.notificationAdmin.htmlPlaceholder') : t('pages.notificationAdmin.textPlaceholder')}
                aria-label={notificationContentInputLabel}
                title={notificationContentInputLabel}
              />
            </Form.Item>
            <ShopSpace wrap>
              <ShopButton aria-label={templateActionLabel} title={templateActionLabel} onClick={insertPromotionTemplate} disabled={permissionGateActive || sending}>{t('pages.notificationAdmin.useTemplate')}</ShopButton>
              <ShopButton onClick={() => applyPresetTemplate('SYSTEM')} disabled={permissionGateActive || sending}>{t('pages.notificationAdmin.useSystemTemplate')}</ShopButton>
              <ShopButton onClick={() => applyPresetTemplate('DELIVERY')} disabled={permissionGateActive || sending}>{t('pages.notificationAdmin.useDeliveryTemplate')}</ShopButton>
              <ShopButton onClick={clearComposerForm} disabled={permissionGateActive || sending}>{t('common.reset')}</ShopButton>
              {canBroadcastNotifications ? (
                <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                  disabled={permissionGateActive || (deliveryMode === 'TARGETED' && targetUserIds.length === 0)}
                  title={broadcastActionLabel}
                  description={(
                    <ShopSpace direction="vertical" size={2}>
                      <Text>{notificationBroadcastSummary}</Text>
                      <Text type="secondary">
                        {deliveryMode === 'TARGETED'
                          ? t('pages.notificationAdmin.sendTargetedConfirmDescription', { count: targetUserIds.length })
                          : t('pages.notificationAdmin.sendAllConfirmDescription')}
                      </Text>
                    </ShopSpace>
                  )}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  okButtonProps={{ danger: true, disabled: permissionGateActive, 'aria-label': broadcastActionLabel, title: broadcastActionLabel }}
                  cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${broadcastActionLabel}`, title: `${t('common.cancel')}: ${broadcastActionLabel}` }}
                  onConfirm={handleSend}
                >
                  <ShopButton type="primary" icon={<ShopIcon path={SI.send}  />} aria-label={broadcastActionLabel} title={broadcastActionLabel} loading={sending} disabled={broadcastPending || (deliveryMode === 'TARGETED' && targetUserIds.length === 0)}>
                    {deliveryMode === 'TARGETED'
                      ? t('pages.notificationAdmin.sendTargeted')
                      : t('pages.notificationAdmin.sendAll')}
                  </ShopButton>
                </ShopPopconfirm>
              ) : (
                <ShopButton
                  type="primary"
                  icon={<ShopIcon path={SI.send}  />}
                  aria-label={broadcastActionLabel}
                  title={permissionGateReason}
                  disabled
                >
                  {deliveryMode === 'TARGETED'
                    ? t('pages.notificationAdmin.sendTargeted')
                    : t('pages.notificationAdmin.sendAll')}
                </ShopButton>
              )}
            </ShopSpace>
          </Form>
        </ShopCard>

        <ShopCard title={t('pages.notificationAdmin.preview')}>
          <Text strong>{notificationTitle || t('pages.notificationAdmin.previewTitle')}</Text>
          <div className="notification-management-page__preview">
            {contentFormat === 'HTML' ? (
              <div className="notification-rich-content" dangerouslySetInnerHTML={{ __html: safePreviewHtml }} />
            ) : (
              <Text className="notification-management-page__previewText">{messageContent || t('pages.notificationAdmin.textPreview')}</Text>
            )}
          </div>
        </ShopCard>
      </div>
    </div>
  );
};

export default NotificationManagement;
