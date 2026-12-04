import React from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopPopconfirm from '../components/ShopPopconfirm';
import type { AppNotification } from '../types';
import { buildLoginUrl } from '../utils/authRedirect';
import { stripUnsafeHtml } from '../utils/sanitizeHtml';
import { dispatchDomEvent } from '../utils/domEvents';
import PageError from '../components/PageError';
import PageEmpty from '../components/PageEmpty';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import SkeletonLoader from '../components/SkeletonLoader';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import {
  buildNotificationItemActionLabels,
  extractOrderNoFromNotification,
  formatNotificationType,
  typeColors,
  type NotificationInsights,
  type NotificationQuickFilter,
  type NotificationsTranslate,
} from './notificationsHelpers';

export type NotificationsActionPlan = {
  title: string;
  text: string;
  label: string;
  onClick: () => void;
};

export type NotificationsPanelsProps = {
  t: NotificationsTranslate;
  language: string;
  navigate: NavigateFunction;
  notifications: AppNotification[];
  filteredNotifications: AppNotification[];
  notificationInsights: NotificationInsights;
  quickFilter: NotificationQuickFilter;
  setQuickFilter: React.Dispatch<React.SetStateAction<NotificationQuickFilter>>;
  actionPlan: NotificationsActionPlan;
  fetchError: string;
  fetchNotifications: (nextPage?: number, append?: boolean) => void;
  handleMarkAllAsRead: () => void;
  handleMarkAsRead: (id: number) => void;
  handleDelete: (id: number) => void;
  handleClearRead?: () => void;
  hasReadNotifications?: boolean;
  clearingRead?: boolean;
  openRelatedNotification: (item: AppNotification) => void;
  markAllActionLabel: string;
  clearFilterActionLabel: string;
  notificationActionPlanLabel: string;
  loadMoreActionLabel: string;
  notificationActionsDisabled: boolean;
  hasMoreNotifications: boolean;
  notificationPage: number;
  loadingMore: boolean;
};

const renderMessage = (item: AppNotification) => {
  if (item.contentFormat === 'HTML') {
    return (
      <div
        className="notification-rich-content"
        dangerouslySetInnerHTML={{ __html: stripUnsafeHtml(item.message || '') }}
      />
    );
  }
  return <div className="notifications-page__plainText">{item.message}</div>;
};

export const NotificationsAuthGateShell: React.FC<{
  t: NotificationsTranslate;
  language: string;
  navigate: NavigateFunction;
  authGateLoginLabel: string;
  authGateRegisterLabel: string;
}> = ({ t, language, navigate, authGateLoginLabel, authGateRegisterLabel }) => (
  <div
    className={`notifications-page notifications-page--${language} notifications-page--empty notifications-page--authGate`}
    data-auth-gate="notifications-login-required"
  >
    <PageEmpty
      className="notifications-page__authGate"
      description={(
        <div className="notifications-page__emptyCopy">
          <h1 className="notifications-page__title">{t('pages.notifications.authGateTitle')}</h1>
          <div className="notifications-page__emptyHint">{t('pages.notifications.authGateHint')}</div>
        </div>
      )}
      actions={[
        {
          key: 'login',
          label: authGateLoginLabel,
          onClick: () => navigate(buildLoginUrl('/notifications')),
        },
        {
          key: 'register',
          label: authGateRegisterLabel,
          onClick: () => navigate('/register?redirect=%2Fnotifications'),
          type: 'default',
        },
        {
          key: 'browse',
          label: t('pages.cart.browse'),
          onClick: () => navigate('/products'),
          type: 'default',
        },
        {
          key: 'track',
          label: t('pages.notifications.emptyTrackOrder'),
          onClick: () => navigate('/track-order'),
          type: 'default',
        },
        {
          key: 'coupons',
          label: t('pages.notifications.emptyCoupons'),
          onClick: () => navigate('/coupons'),
          type: 'default',
        },
      ]}
    />
  </div>
);

export const NotificationsLoadingShell: React.FC<{
  t: NotificationsTranslate;
}> = ({ t }) => (
  <div
    className="notifications-page notifications-page--loading"
    role="status"
    aria-live="polite"
    aria-busy="true"
    aria-label={t('common.loading')}
  >
    <h1 className="notifications-page__title">{t('pages.notifications.title')}</h1>
    <div className="notifications-page__spinner--skeleton">
      <SkeletonLoader rows={4} type="list" />
    </div>
  </div>
);

export const NotificationsMainPanels: React.FC<NotificationsPanelsProps> = ({
  t,
  language,
  navigate,
  notifications,
  filteredNotifications,
  notificationInsights,
  quickFilter,
  setQuickFilter,
  actionPlan,
  fetchError,
  fetchNotifications,
  handleMarkAllAsRead,
  handleMarkAsRead,
  handleDelete,
  handleClearRead,
  hasReadNotifications = false,
  clearingRead = false,
  openRelatedNotification,
  markAllActionLabel,
  clearFilterActionLabel,
  notificationActionPlanLabel,
  loadMoreActionLabel,
  notificationActionsDisabled,
  hasMoreNotifications,
  notificationPage,
  loadingMore,
}) => {
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const hasUnreadNotifications = notificationInsights.unread > 0;
  return (
  <div className="notifications-page">
    <ShopBreadcrumb
      ariaLabel={t('pages.notifications.title')}
      items={[
        { key: 'home', label: t('nav.ariaHome'), path: '/' },
        { key: 'profile', label: t('pages.profile.title'), path: '/profile' },
        { key: 'notifications', label: t('pages.notifications.title') },
      ]}
    />
    <div className="notifications-page__header">
      <div className="notifications-page__headerTitle">
        <ShopIcon path={SI.bell} />
        <h1 className="notifications-page__title">{t('pages.notifications.title')}</h1>
      </div>
      <div className="notifications-page__headerActions">
        {hasUnreadNotifications && (
          <ShopButton
            icon={<ShopIcon path={SI.check} />}
            aria-label={markAllActionLabel}
            title={markAllActionLabel}
            onClick={handleMarkAllAsRead}
            disabled={notificationActionsDisabled}
          >
            {t('pages.notifications.markAll')}
          </ShopButton>
        )}
        {hasReadNotifications && handleClearRead ? (
          <ShopPopconfirm
            rootClassName="shop-mobile-popup-layer"
            title={t('pages.notifications.clearReadConfirm')}
            onConfirm={handleClearRead}
            disabled={notificationActionsDisabled}
            okText={t('common.confirm')}
            cancelText={t('common.cancel')}
            okButtonProps={{
              danger: true,
              disabled: notificationActionsDisabled,
              'aria-label': t('pages.notifications.clearRead'),
              title: t('pages.notifications.clearRead'),
            }}
            cancelButtonProps={{
              'aria-label': `${t('common.cancel')}: ${t('pages.notifications.clearRead')}`,
              title: `${t('common.cancel')}: ${t('pages.notifications.clearRead')}`,
            }}
          >
            <ShopButton
              icon={<ShopIcon path={SI.delete} />}
              loading={clearingRead}
              disabled={notificationActionsDisabled}
              data-notifications-clear-read="true"
              aria-label={t('pages.notifications.clearRead')}
              title={t('pages.notifications.clearRead')}
            >
              {t('pages.notifications.clearRead')}
            </ShopButton>
          </ShopPopconfirm>
        ) : null}
      </div>
    </div>
    {(notifications.length > 0 || quickFilter !== 'ALL' || (notificationInsights.total || 0) > 0) ? (
      <section className="notifications-page__actionPlan" aria-label={t('pages.notifications.actionPlanTitle')}>
        <div className="notifications-page__assistantCopy">
          <span className="notifications-page__text notifications-page__eyebrow">{t('pages.notifications.actionPlanEyebrow')}</span>
          <h2 className="notifications-page__sectionTitle">{actionPlan.title}</h2>
          <span className="notifications-page__text notifications-page__text--secondary">{actionPlan.text}</span>
        </div>
        <div className="notifications-page__actionSignals">
        <div className="notifications-page__signalGrid">
          <button
            type="button"
            className={`notifications-page__signal ${quickFilter === 'UNREAD' ? 'is-active' : ''}`}
            aria-pressed={quickFilter === 'UNREAD'}
            aria-label={`${t('pages.notifications.unreadCount')}: ${notificationInsights.unread}`}
            title={`${t('pages.notifications.unreadCount')}: ${notificationInsights.unread}`}
            onClick={() => setQuickFilter((current) => (current === 'UNREAD' ? 'ALL' : 'UNREAD'))}
          >
            <ShopIcon path={SI.bell} />
            <strong>{notificationInsights.unread}</strong>
            <span>{t('pages.notifications.unreadCount')}</span>
          </button>
          <button
            type="button"
            className={`notifications-page__signal ${quickFilter === 'PROMOTION' ? 'is-active' : ''}`}
            aria-pressed={quickFilter === 'PROMOTION'}
            aria-label={`${t('pages.notifications.promotionCount')}: ${notificationInsights.promotions}`}
            title={`${t('pages.notifications.promotionCount')}: ${notificationInsights.promotions}`}
            onClick={() => setQuickFilter((current) => (current === 'PROMOTION' ? 'ALL' : 'PROMOTION'))}
          >
            <ShopIcon path={SI.gift} />
            <strong>{notificationInsights.promotions}</strong>
            <span>{t('pages.notifications.promotionCount')}</span>
          </button>
          <button
            type="button"
            className={`notifications-page__signal ${quickFilter === 'ORDER' ? 'is-active' : ''}`}
            aria-pressed={quickFilter === 'ORDER'}
            aria-label={`${t('pages.notifications.orderCount')}: ${notificationInsights.orders}`}
            title={`${t('pages.notifications.orderCount')}: ${notificationInsights.orders}`}
            onClick={() => setQuickFilter((current) => (current === 'ORDER' ? 'ALL' : 'ORDER'))}
          >
            <ShopIcon path={SI.shopping} />
            <strong>{notificationInsights.orders}</strong>
            <span>{t('pages.notifications.orderCount')}</span>
          </button>
          <button
            type="button"
            className={`notifications-page__signal ${quickFilter === 'DELIVERY' ? 'is-active' : ''}`}
            aria-pressed={quickFilter === 'DELIVERY'}
            aria-label={`${t('pages.notifications.deliveryCount')}: ${notificationInsights.deliveries}`}
            title={`${t('pages.notifications.deliveryCount')}: ${notificationInsights.deliveries}`}
            onClick={() => setQuickFilter((current) => (current === 'DELIVERY' ? 'ALL' : 'DELIVERY'))}
          >
            <ShopIcon path={SI.truck} />
            <strong>{notificationInsights.deliveries}</strong>
            <span>{t('pages.notifications.deliveryCount')}</span>
          </button>
          {(Number(notificationInsights.stockAlerts || 0) > 0 || quickFilter === 'STOCK_ALERT') ? (
            <button
              type="button"
              className={`notifications-page__signal ${quickFilter === 'STOCK_ALERT' ? 'is-active' : ''}`}
              aria-pressed={quickFilter === 'STOCK_ALERT'}
              aria-label={`${t('pages.notifications.typeValues.STOCK_ALERT')}: ${Number(notificationInsights.stockAlerts || 0)}`}
              title={`${t('pages.notifications.typeValues.STOCK_ALERT')}: ${Number(notificationInsights.stockAlerts || 0)}`}
              onClick={() => setQuickFilter((current) => (current === 'STOCK_ALERT' ? 'ALL' : 'STOCK_ALERT'))}
            >
              <ShopIcon path={SI.bell} />
              <strong>{Number(notificationInsights.stockAlerts || 0)}</strong>
              <span>{t('pages.notifications.typeValues.STOCK_ALERT')}</span>
            </button>
          ) : null}
          {(Number(notificationInsights.system || 0) > 0 || quickFilter === 'SYSTEM') ? (
            <button
              type="button"
              className={`notifications-page__signal ${quickFilter === 'SYSTEM' ? 'is-active' : ''}`}
              aria-pressed={quickFilter === 'SYSTEM'}
              aria-label={`${t('pages.notifications.typeValues.SYSTEM')}: ${Number(notificationInsights.system || 0)}`}
              title={`${t('pages.notifications.typeValues.SYSTEM')}: ${Number(notificationInsights.system || 0)}`}
              onClick={() => setQuickFilter((current) => (current === 'SYSTEM' ? 'ALL' : 'SYSTEM'))}
            >
              <ShopIcon path={SI.info} />
              <strong>{Number(notificationInsights.system || 0)}</strong>
              <span>{t('pages.notifications.typeValues.SYSTEM')}</span>
            </button>
          ) : null}
        </div>
        </div>
        <div className="notifications-page__planCtas">
          {quickFilter !== 'ALL' ? (
            <ShopButton size="small" aria-label={clearFilterActionLabel} title={clearFilterActionLabel} onClick={() => setQuickFilter('ALL')}>
              {t('pages.notifications.clearFilter')}
            </ShopButton>
          ) : null}
          <ShopButton type="primary" aria-label={notificationActionPlanLabel} title={notificationActionPlanLabel} onClick={actionPlan.onClick}>
            {actionPlan.label}
          </ShopButton>
        </div>
      </section>
    ) : null}
    {fetchError && notifications.length === 0 ? (
      <div data-notifications-load-recovery="true">
        <PageError
          className="notifications-page__loadError"
          title={t('common.loadFailed')}
          description={t('common.loadFailedRetry')}
          actions={[
            {
              key: 'retry',
              label: t('common.retry'),
              onClick: () => fetchNotifications(),
              type: 'primary',
            },
            {
              key: 'browse',
              label: t('pages.cart.browse'),
              onClick: () => navigate('/products'),
              type: 'default',
            },
            {
              key: 'coupons',
              label: t('pages.notifications.emptyCoupons'),
              onClick: () => navigate('/coupons'),
              type: 'default',
            },
            {
              key: 'track',
              label: t('pages.notifications.emptyTrackOrder'),
              onClick: () => navigate('/track-order'),
              type: 'default',
            },
            {
              key: 'support',
              label: t('pages.productList.loadRecoverySupport'),
              onClick: () => dispatchDomEvent('shop:open-support'),
              type: 'default',
            },
          ]}
        />
      </div>
    ) : (notifications.length === 0 && quickFilter === 'ALL') ? (
      <PageEmpty
        className="notifications-page__emptyPanel"
        description={(
          <div className="notifications-page__emptyCopy">
            <h2 className="notifications-page__title">{t('pages.notifications.empty')}</h2>
            <div className="notifications-page__emptyHint">{t('pages.notifications.emptyHint')}</div>
          </div>
        )}
        actions={[
          {
            key: 'browse',
            label: t('pages.cart.browse'),
            onClick: () => navigate('/products'),
          },
          {
            key: 'coupons',
            label: t('pages.notifications.emptyCoupons'),
            onClick: () => navigate('/coupons'),
            type: 'default',
          },
          {
            key: 'track',
            label: t('pages.notifications.emptyTrackOrder'),
            onClick: () => navigate('/track-order'),
            type: 'default',
          },
        ]}
      />
    ) : (
      <>
        {fetchError ? (
          <ShopAlert
            className="notifications-page__staleAlert"
            type="warning"
            showIcon
            message={t('pages.notifications.fetchFailed')}
            description={t('pages.notifications.staleDataWarning')}
            action={<ShopButton size="small" onClick={() => fetchNotifications()}>{t('common.retry')}</ShopButton>}
          />
        ) : null}
        {filteredNotifications.length === 0 ? (
          <div className="notifications-page__filterEmpty" data-notifications-filter-empty="true">
            <div className="notifications-page__emptyCopy">
              <div>{t('pages.notifications.noFilterResults')}</div>
              <div className="notifications-page__emptyHint">{t('pages.notifications.noFilterResultsHint')}</div>
            </div>
            <div className="notifications-page__filterEmptyActions" data-notifications-filter-empty-actions="true">
              <ShopButton
                type="primary"
                aria-label={t('pages.notifications.clearFilter')}
                title={t('pages.notifications.clearFilter')}
                onClick={() => setQuickFilter('ALL')}
              >
                {t('pages.notifications.clearFilter')}
              </ShopButton>
              <ShopButton
                icon={<ShopIcon path={SI.shopping} />}
                aria-label={t('pages.cart.browse')}
                title={t('pages.cart.browse')}
                onClick={() => navigate('/products')}
              >
                {t('pages.cart.browse')}
              </ShopButton>
              <ShopButton
                icon={<ShopIcon path={SI.gift} />}
                aria-label={t('pages.notifications.emptyCoupons')}
                title={t('pages.notifications.emptyCoupons')}
                onClick={() => navigate('/coupons')}
              >
                {t('pages.notifications.emptyCoupons')}
              </ShopButton>
              <ShopButton
                icon={<ShopIcon path={SI.truck} />}
                aria-label={t('pages.notifications.emptyTrackOrder')}
                title={t('pages.notifications.emptyTrackOrder')}
                onClick={() => navigate('/track-order')}
              >
                {t('pages.notifications.emptyTrackOrder')}
              </ShopButton>
            </div>
          </div>
        ) : (
          <>
            <ul className="notifications-page__itemList" role="list">
              {filteredNotifications.map((item) => {
                const notificationType = formatNotificationType(item.type, t);
                const notificationName = item.title || notificationType || `#${item.id}`;
                const relatedOrderNo = extractOrderNoFromNotification(item);
                const relatedType = String(item.type || '').trim().toUpperCase();
                const {
                  openRelatedLabel,
                  markReadActionLabel,
                  deleteActionLabel,
                  cancelDeleteActionLabel,
                } = buildNotificationItemActionLabels({
                  t,
                  notificationName,
                  relatedOrderNo,
                  relatedType,
                });
                const showOpenRelated = Boolean(relatedOrderNo || relatedType === 'DELIVERY' || relatedType === 'ORDER' || relatedType === 'PROMOTION');
                return (
                  <li
                    key={item.id}
                    className={item.isRead ? 'notifications-page__item' : 'notifications-page__item notifications-page__item--unread'}
                  >
                    <div className="notifications-page__itemMeta">
                      <div className="notifications-page__itemBody">
                        <div className="notifications-page__itemActions">
                          <ShopTag color={typeColors[relatedType] || 'default'}>
                            {notificationType}
                          </ShopTag>
                          <button
                            type="button"
                            className="notifications-page__titleButton"
                            onClick={() => openRelatedNotification(item)}
                            aria-label={openRelatedLabel}
                            title={openRelatedLabel}
                          >
                            <span className={`notifications-page__text${!item.isRead ? ' notifications-page__text--strong' : ''}`}>{item.title}</span>
                          </button>
                          {item.isRead && <ShopIcon path={SI.checkCircle} className="notifications-page__readIcon" aria-hidden="true" />}
                        </div>
                        <div>
                          {renderMessage(item)}
                          <span className="notifications-page__text notifications-page__text--secondary notifications-page__timestamp">
                            {item.createdAt ? new Date(item.createdAt).toLocaleString(dateLocale) : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="notifications-page__itemSideActions">
                      {showOpenRelated ? (
                        <ShopButton
                          size="small"
                          type="link"
                          aria-label={openRelatedLabel}
                          title={openRelatedLabel}
                          onClick={() => openRelatedNotification(item)}
                          disabled={notificationActionsDisabled}
                        >
                          {relatedOrderNo
                            ? (relatedType === 'DELIVERY' ? t('pages.notifications.actionTrackOrder') : t('pages.notifications.actionOpenOrders'))
                            : openRelatedLabel}
                        </ShopButton>
                      ) : null}
                      {!item.isRead ? (
                        <ShopButton
                          size="small"
                          type="link"
                          aria-label={markReadActionLabel}
                          title={markReadActionLabel}
                          onClick={() => handleMarkAsRead(item.id)}
                          disabled={notificationActionsDisabled}
                        >
                          {t('pages.notifications.markRead')}
                        </ShopButton>
                      ) : null}
                      <ShopPopconfirm
                        rootClassName='shop-mobile-popup-layer notifications-delete-popconfirm'
                        title={t('pages.notifications.deleteConfirm')}
                        onConfirm={() => handleDelete(item.id)}
                        okText={t('common.confirm')}
                        cancelText={t('common.cancel')}
                        okButtonProps={{ danger: true, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                        cancelButtonProps={{ 'aria-label': cancelDeleteActionLabel, title: cancelDeleteActionLabel }}
                        disabled={notificationActionsDisabled}
                      >
                        <ShopButton
                          className="notifications-page__deleteButton"
                          size="small"
                          type="link"
                          danger
                          icon={<ShopIcon path={SI.delete} />}
                          aria-label={deleteActionLabel}
                          title={deleteActionLabel}
                          disabled={notificationActionsDisabled}
                        />
                      </ShopPopconfirm>
                    </div>
                  </li>
                );
              })}
            </ul>
            {hasMoreNotifications ? (
              <div className="notifications-page__loadMore">
                <span className="notifications-page__text notifications-page__text--secondary">{t('pages.notifications.loadedCount', { count: notifications.length })}</span>
                <ShopButton
                  onClick={() => fetchNotifications(notificationPage + 1, true)}
                  loading={loadingMore}
                  disabled={loadingMore}
                  aria-label={loadMoreActionLabel}
                  title={loadMoreActionLabel}
                >
                  {loadingMore ? t('pages.notifications.loadingMore') : t('pages.notifications.loadMore')}
                </ShopButton>
              </div>
            ) : null}
          </>
        )}
      </>
    )}
  </div>
  );
};
