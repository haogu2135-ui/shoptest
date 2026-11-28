import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopSegmented from '../components/ShopSegmented';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import { CheckCircleOutlined, LinkOutlined, NotificationOutlined, ReloadOutlined, SendOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import { useLanguage } from '../i18n';
import { stripUnsafeHtml } from '../utils/sanitizeHtml';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { dispatchDomEvent } from '../utils/domEvents';
import { getApiErrorMessage } from '../utils/apiError';
import { NOTIFICATIONS_BROADCAST_PERMISSION, getEffectiveRole, hasAdminPermission } from '../utils/roles';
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

const NotificationManagement: React.FC = () => {
  const [form] = Form.useForm();
  const [sending, setSending] = useState(false);
  const [currentRole, setCurrentRole] = useState('');
  const [adminPermissions, setAdminPermissions] = useState<string[]>([]);
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus>('loading');
  const mountedRef = useRef(true);
  const permissionsAbortRef = useRef<AbortController | null>(null);
  const broadcastRef = useRef(false);
  const [broadcastPending, setBroadcastPending] = useState(false);
  const { t, language } = useLanguage();
  const notificationType = Form.useWatch('type', form) || 'PROMOTION';
  const contentFormat = Form.useWatch('contentFormat', form) || 'HTML';
  const notificationTitle = Form.useWatch('title', form) || '';
  const messageContent = Form.useWatch('message', form) || '';
  const canBroadcastNotifications = permissionStatus === 'ready'
    && hasAdminPermission(adminPermissions, currentRole, NOTIFICATIONS_BROADCAST_PERMISSION);

  const loadPermissions = useCallback(async () => {
    permissionsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    permissionsAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && permissionsAbortRef.current === abortController
      && !abortController.signal.aborted;
    setPermissionStatus('loading');
    try {
      const response = await adminApi.getMyPermissions({ signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setCurrentRole(getEffectiveRole(response.data.role, response.data.roleCode));
      setAdminPermissions(response.data.permissions || []);
      setPermissionStatus('ready');
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      reportNonBlockingError('NotificationManagement.loadPermissions', error);
      setCurrentRole('');
      setAdminPermissions([]);
      setPermissionStatus('error');
    } finally {
      if (permissionsAbortRef.current === abortController) {
        permissionsAbortRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadPermissions();
    return () => {
      mountedRef.current = false;
      permissionsAbortRef.current?.abort();
      permissionsAbortRef.current = null;
      broadcastRef.current = false;
    };
  }, [loadPermissions]);

  const previewHtml = useMemo(() => stripUnsafeHtml(messageContent), [messageContent]);
  const safePreviewHtml = useMemo(
    () => previewHtml || stripUnsafeHtml(`<p>${t('pages.notificationAdmin.richPreview')}</p>`),
    [previewHtml, t],
  );
  const plainContent = useMemo(() => messageContent.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), [messageContent]);
  const notificationTargetLabel = notificationTitle.trim() || t('pages.notificationAdmin.title');
  const templateActionLabel = `${t('pages.notificationAdmin.useTemplate')}: ${t('pages.notificationAdmin.title')}`;
  const broadcastActionLabel = `${t('pages.notificationAdmin.sendAll')}: ${notificationTargetLabel}`;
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
    broadcastRef.current = true;
    setBroadcastPending(true);
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      setSending(true);
      const payload = {
        ...values,
        message: values.contentFormat === 'HTML' ? stripUnsafeHtml(values.message || '') : values.message,
      };
      const res = await adminApi.broadcastNotification(payload);
      if (!mountedRef.current) return;
      message.success(t('pages.notificationAdmin.sent', { count: res.data.sent }));
      dispatchDomEvent('shop:notifications-updated');
      form.resetFields();
      form.setFieldsValue({ type: 'PROMOTION', contentFormat: 'HTML' });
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

  return (
    <div className={`notification-management-page notification-management-page--${language}`}>
      <ShopSpace align="center">
        <NotificationOutlined className="notification-management-page__titleIcon" />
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
          <ShopTag color={readinessSignals.hasContent ? 'green' : 'orange'} icon={<NotificationOutlined />}>
            {t('pages.notificationAdmin.checkContent')}
          </ShopTag>
          <ShopTag color={readinessSignals.hasLink ? 'green' : 'orange'} icon={<LinkOutlined />}>
            {t('pages.notificationAdmin.checkLink')}
          </ShopTag>
          <ShopTag color={readinessSignals.hasConversionHook ? 'green' : 'orange'} icon={<ThunderboltOutlined />}>
            {t('pages.notificationAdmin.checkHook')}
          </ShopTag>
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
                <ShopButton size="small" icon={<ReloadOutlined />} onClick={loadPermissions}>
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
            message={t('pages.notificationAdmin.broadcastHint')}
          />
          <Form
            form={form}
            layout="vertical"
            disabled={permissionGateActive}
            initialValues={{ type: 'PROMOTION', contentFormat: 'HTML' }}
          >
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
              {canBroadcastNotifications ? (
                <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                  disabled={permissionGateActive}
                  title={broadcastActionLabel}
                  description={(
                    <ShopSpace direction="vertical" size={2}>
                      <Text>{notificationBroadcastSummary}</Text>
                      <Text type="secondary">{t('pages.notificationAdmin.sendAllConfirmDescription')}</Text>
                    </ShopSpace>
                  )}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  okButtonProps={{ danger: true, disabled: permissionGateActive, 'aria-label': broadcastActionLabel, title: broadcastActionLabel }}
                  cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${broadcastActionLabel}`, title: `${t('common.cancel')}: ${broadcastActionLabel}` }}
                  onConfirm={handleSend}
                >
                  <ShopButton type="primary" icon={<SendOutlined />} aria-label={broadcastActionLabel} title={broadcastActionLabel} loading={sending} disabled={broadcastPending}>
                    {t('pages.notificationAdmin.sendAll')}
                  </ShopButton>
                </ShopPopconfirm>
              ) : (
                <ShopButton
                  type="primary"
                  icon={<SendOutlined />}
                  aria-label={broadcastActionLabel}
                  title={permissionGateReason}
                  disabled
                >
                  {t('pages.notificationAdmin.sendAll')}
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
