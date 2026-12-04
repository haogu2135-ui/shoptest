import React from 'react';
import { ShopIcon, SI } from '../components/ShopIcon';
import type { ClaimableGuestOrdersResponse, OrderCustomer, OrderItemCustomer, OrderMySummary } from '../types';
import PageEmpty from '../components/PageEmpty';
import PageError from '../components/PageError';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSearchField from '../components/ShopSearchField';
import ShopTag from '../components/ShopTag';
import InlineCopyButton from '../components/InlineCopyButton';
import { useTransientCopy } from '../hooks/useTransientCopy';
import { formatSelectedSpecs } from '../utils/selectedSpecs';
import { dispatchDomEvent } from '../utils/domEvents';
import {
  profileOrderLabel,
  resolveOrderImage,
  useImageFallback,
  type OrderActionHint,
} from '../utils/profileHelpers';

export type ProfileOrdersPanelTab = {
  key: string;
  label: string;
  statuses?: string[];
};

const PROFILE_FULFILLMENT_STEP_INDEX: Record<string, number> = {
  PENDING_PAYMENT: 0,
  PAID: 1,
  PENDING_SHIPMENT: 1,
  SHIPPED: 2,
  PENDING_RECEIPT: 2,
  DELIVERED: 3,
  COMPLETED: 3,
};

type ProfileOrdersPanelProps = {
  afterSaleCount: number;
  afterSaleFocusText: string;
  afterSaleStatuses: string[];
  claimableGuestOrders?: ClaimableGuestOrdersResponse | null;
  claimingGuestOrderKey?: string | null;
  confirmReceiptOrder: (order: OrderCustomer) => void;
  dateLocale: string;
  dismissGuestClaimBanner?: () => void;
  fetchOrders: () => void | Promise<void>;
  filteredOrders: OrderCustomer[];
  formatMoney: (amount?: number | null) => string;
  formatOrderStatusLabel: (status?: string) => string;
  getOrderActionHint: (order: OrderCustomer) => OrderActionHint;
  getOrderStatusColor: (status?: string) => string;
  guestClaimDismissed?: boolean;
  handleBuyAgainOrder?: (order: OrderCustomer, cachedItems?: OrderItemCustomer[]) => void | Promise<void>;
  handleCancelOrder: (orderId: number) => void | Promise<void>;
  handleCancelReturn?: (order: OrderCustomer) => void | Promise<void>;
  cancelingReturnOrderId?: number | null;
  handleClaimGuestOrder?: (orderNo?: string) => void | Promise<void>;
  handleContinuePayment: (order: OrderCustomer) => void | Promise<void>;
  handleTrackShipment: (trackingNumber?: string, carrierCode?: string, orderId?: number) => void;
  handleViewOrder: (order: OrderCustomer) => void | Promise<void>;
  isPaymentReturnIncomplete: boolean;
  isPaymentReturnSuccess: boolean;
  isReturnableOrder: (order: OrderCustomer) => boolean;
  language: string;
  navigate: (path: string) => void;
  openProductDetail: (productId: number) => void;
  openPreShipmentCancelModal?: (order: OrderCustomer) => void;
  openEditShippingModal?: (order: OrderCustomer) => void;
  openReturnModal: (order: OrderCustomer) => void;
  openSupport: () => void;
  orderItemPreviewFailedByOrderId: Record<number, boolean>;
  orderItemsByOrderId: Record<number, OrderItemCustomer[]>;
  orderListContextLabel: string;
  orderSearchInputLabel: string;
  orderSearchText: string;
  orderStatusFilter: string;
  orderStatusTabs: ProfileOrdersPanelTab[];
  orders: OrderCustomer[];
  orderSummary?: OrderMySummary | null;
  ordersTotal?: number;
  hasMoreOrders?: boolean;
  loadingMoreOrders?: boolean;
  loadMoreOrders?: () => void | Promise<void>;
  ordersLoadFailed: boolean;
  ordersStale: boolean;
  payingOrderId: number | null;
  paymentReturnOrderNo: string;
  paymentReturnStatus: string;
  profileOrderItemName: (item: Pick<OrderItemCustomer, 'productId' | 'productName'>) => string;
  reorderingOrderId?: number | null;
  returnApprovedCount: number;
  returnableOrdersCount: number;
  setOrderSearchText: (value: string) => void;
  setOrderStatusFilter: (value: string) => void;
  setReturnShipmentOrder: (order: OrderCustomer | null) => void;
  setReturnTrackingNumber: (value: string) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Commercial profile orders tab panel:
 * load/empty recovery, payment-return banners, filters, and order cards.
 */
export const ProfileOrdersPanel: React.FC<ProfileOrdersPanelProps> = ({
  afterSaleCount,
  afterSaleFocusText,
  afterSaleStatuses,
  claimableGuestOrders = null,
  claimingGuestOrderKey = null,
  confirmReceiptOrder,
  dateLocale,
  dismissGuestClaimBanner,
  fetchOrders,
  filteredOrders,
  formatMoney,
  formatOrderStatusLabel,
  getOrderActionHint,
  getOrderStatusColor,
  guestClaimDismissed = false,
  handleBuyAgainOrder,
  handleCancelOrder,
  handleCancelReturn,
  cancelingReturnOrderId = null,
  handleClaimGuestOrder,
  handleContinuePayment,
  handleTrackShipment,
  handleViewOrder,
  isPaymentReturnIncomplete,
  isPaymentReturnSuccess,
  isReturnableOrder,
  language,
  navigate,
  openProductDetail,
  openPreShipmentCancelModal,
  openEditShippingModal,
  openReturnModal,
  openSupport,
  orderItemPreviewFailedByOrderId,
  orderItemsByOrderId,
  orderListContextLabel,
  orderSearchInputLabel,
  orderSearchText,
  orderStatusFilter,
  orderStatusTabs,
  orders,
  orderSummary,
  ordersTotal,
  hasMoreOrders,
  loadingMoreOrders,
  loadMoreOrders,
  ordersLoadFailed,
  ordersStale,
  payingOrderId,
  paymentReturnOrderNo,
  paymentReturnStatus,
  profileOrderItemName,
  reorderingOrderId = null,
  returnApprovedCount,
  returnableOrdersCount,
  setOrderSearchText,
  setOrderStatusFilter,
  setReturnShipmentOrder,
  setReturnTrackingNumber,
  t,
}) => {
  const showGuestClaimBanner = Boolean(
    claimableGuestOrders
    && claimableGuestOrders.count > 0
    && !guestClaimDismissed,
  );
  const claimingAnyGuestOrder = Boolean(claimingGuestOrderKey);
  const { copiedKey, copyValue } = useTransientCopy();
  const hasActiveOrderQuery = orderStatusFilter !== 'all' || orderSearchText.trim().length > 0;
  const resolveOrderTabCount = (tab: ProfileOrdersPanelTab) => {
    if (orderSummary) {
      if (tab.key === 'all') return Number(orderSummary.all ?? 0);
      if (tab.key === 'PENDING_PAYMENT') return Number(orderSummary.pendingPayment ?? 0);
      if (tab.key === 'PENDING_SHIPMENT') return Number(orderSummary.pendingShipment ?? 0);
      if (tab.key === 'SHIPPED') return Number(orderSummary.shipped ?? 0);
      if (tab.key === 'COMPLETED') return Number(orderSummary.completed ?? 0);
      if (tab.key === 'AFTER_SALE') return Number(orderSummary.afterSales ?? 0);
      if (tab.key === 'CANCELLED') return Number(orderSummary.cancelled ?? 0);
    }
    const effectiveOrdersTotal = Math.max(ordersTotal ?? 0, orders.length);
    if (tab.key === 'all') return effectiveOrdersTotal;
    if (tab.key === 'RETURNABLE') return returnableOrdersCount;
    return orders.filter((order) => tab.statuses?.includes(order.status)).length;
  };
  return (
  <>
        {showGuestClaimBanner && claimableGuestOrders ? (
          <section
            className="profile-guest-claim-banner"
            data-profile-guest-claim-banner="true"
            role="region"
            aria-label={t('pages.profile.guestClaimBannerTitle', { count: claimableGuestOrders.count })}
          >
            <div className="profile-guest-claim-banner__header">
              <div className="profile-guest-claim-banner__intro">
                <span className="profile-guest-claim-banner__icon" aria-hidden="true">
                  <ShopIcon path={SI.gift} />
                </span>
                <div className="profile-guest-claim-banner__copy">
                  <strong className="profile-guest-claim-banner__title">
                    {t('pages.profile.guestClaimBannerTitle', { count: claimableGuestOrders.count })}
                  </strong>
                  <span className="profile-guest-claim-banner__subtitle">
                    {t('pages.profile.guestClaimBannerSubtitle', { points: claimableGuestOrders.estimatedLoyaltyPoints })}
                  </span>
                </div>
              </div>
              <div className="profile-guest-claim-banner__actions">
                {handleClaimGuestOrder ? (
                  <ShopButton
                    type="primary"
                    className="profile-guest-claim-banner__claimAllBtn"
                    data-guest-claim-all="true"
                    loading={claimingGuestOrderKey === 'ALL'}
                    disabled={claimingAnyGuestOrder}
                    onClick={() => void handleClaimGuestOrder()}
                  >
                    {t('pages.profile.guestClaimAllAction')}
                  </ShopButton>
                ) : null}
                {dismissGuestClaimBanner ? (
                  <ShopButton
                    className="profile-guest-claim-banner__dismissBtn"
                    data-guest-claim-dismiss="true"
                    disabled={claimingAnyGuestOrder}
                    onClick={dismissGuestClaimBanner}
                  >
                    {t('pages.profile.guestClaimDismiss')}
                  </ShopButton>
                ) : null}
              </div>
            </div>
            {claimableGuestOrders.orders.length > 0 ? (
              <ul className="profile-guest-claim-banner__list" role="list">
                {claimableGuestOrders.orders.map((guestOrder) => (
                  <li key={guestOrder.orderNo} className="profile-guest-claim-banner__item" data-guest-claim-order={guestOrder.orderNo}>
                    <div className="profile-guest-claim-banner__itemMeta">
                      <span className="profile-guest-claim-banner__orderNo">{guestOrder.orderNo}</span>
                      <ShopTag color={getOrderStatusColor(guestOrder.status)}>
                        {formatOrderStatusLabel(guestOrder.status)}
                      </ShopTag>
                      <span className="profile-guest-claim-banner__amount commerce-money">
                        {formatMoney(guestOrder.totalAmount)}
                      </span>
                    </div>
                    {handleClaimGuestOrder ? (
                      <ShopButton
                        size="small"
                        className="profile-guest-claim-banner__claimSingleBtn"
                        data-guest-claim-single={guestOrder.orderNo}
                        loading={claimingGuestOrderKey === guestOrder.orderNo}
                        disabled={claimingAnyGuestOrder}
                        aria-label={`${t('pages.profile.guestClaimSingleAction')}: ${guestOrder.orderNo}`}
                        onClick={() => void handleClaimGuestOrder(guestOrder.orderNo)}
                      >
                        {t('pages.profile.guestClaimSingleAction')}
                      </ShopButton>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
        {ordersLoadFailed && orders.length === 0 ? (
            <div data-profile-orders-load-recovery="true">
              <PageError
                className="profile-section-card profile-load-error"
                title={t('pages.profile.fetchOrdersFailed')}
                description={t('common.loadFailedRetry')}
                actions={[
                  {
                    key: 'retry',
                    label: t('common.retry'),
                    onClick: () => fetchOrders(),
                    type: 'primary',
                  },
                  {
                    key: 'shop',
                    label: t('pages.profile.goShopping'),
                    onClick: () => navigate('/products'),
                    type: 'default',
                  },
                  {
                    key: 'track',
                    label: t('nav.trackOrder'),
                    onClick: () => navigate('/track-order'),
                    type: 'default',
                  },
                  {
                    key: 'coupons',
                    label: t('pages.profile.emptyOrdersCoupons'),
                    onClick: () => navigate('/coupons'),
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
          ) : orders.length === 0 && !hasActiveOrderQuery ? (
            <PageEmpty
              className="profile-empty-orders"
              data-profile-orders-empty-actions="true"
              description={(
                <div className="profile-empty-orders__copy">
                  <div>{t('pages.profile.noOrders')}</div>
                  <div className="profile-empty-orders__hint">{t('pages.profile.noOrdersHint')}</div>
                </div>
              )}
              actions={[
                {
                  key: 'shop',
                  label: t('pages.profile.goShopping'),
                  onClick: () => navigate('/products'),
                },
                {
                  key: 'coupons',
                  label: t('pages.profile.emptyOrdersCoupons'),
                  onClick: () => navigate('/coupons'),
                  type: 'default',
                },
                {
                  key: 'pet-finder',
                  label: t('pages.profile.emptyOrdersPetFinder'),
                  onClick: () => navigate('/pet-finder'),
                  type: 'default',
                },
                {
                  key: 'track',
                  label: t('pages.profile.authGateTrackOrder'),
                  onClick: () => navigate('/track-order'),
                  type: 'default',
                },
              ]}
            />
          ) : (
            <div className="profile-orders">
              {(isPaymentReturnSuccess || isPaymentReturnIncomplete) ? (
                <ShopAlert
                  className="profile-payment-return"
                  data-profile-payment-return={isPaymentReturnSuccess ? 'success' : paymentReturnStatus === 'failed' ? 'failed' : 'cancelled'}
                  type={isPaymentReturnSuccess ? 'success' : paymentReturnStatus === 'failed' ? 'error' : 'warning'}
                  showIcon
                  role="alert"
                  aria-live="assertive"
                  message={isPaymentReturnSuccess
                    ? t('pages.profile.paymentReturnSynced')
                    : paymentReturnStatus === 'failed'
                      ? (paymentReturnOrderNo
                        ? t('pages.profile.paymentReturnFailedOrder', { orderNo: paymentReturnOrderNo })
                        : t('pages.profile.paymentReturnFailed'))
                      : (paymentReturnOrderNo
                        ? t('pages.profile.paymentReturnCancelledOrder', { orderNo: paymentReturnOrderNo })
                        : t('pages.profile.paymentReturnCancelled'))}
                  description={isPaymentReturnSuccess
                    ? t('pages.checkout.paymentRecoveryNextPaid')
                    : t('pages.checkout.paymentRecoveryNextRetry')}
                  action={(
                    <div className="profile-payment-return__actions" data-profile-payment-return-recovery="true">
                      {isPaymentReturnSuccess ? (
                        <>
                          <ShopButton
                            size="small"
                            type="primary"
                            onClick={() => navigate(paymentReturnOrderNo
                              ? `/track-order?orderNo=${encodeURIComponent(paymentReturnOrderNo)}`
                              : '/track-order')}
                          >
                            {t('pages.paymentInstructions.stickyTrackOrder')}
                          </ShopButton>
                          <ShopButton size="small" onClick={() => navigate('/products')}>
                            {t('pages.profile.goShopping')}
                          </ShopButton>
                          <ShopButton size="small" onClick={() => navigate('/coupons')}>
                            {t('pages.profile.emptyOrdersCoupons')}
                          </ShopButton>
                        </>
                      ) : (
                        <>
                          <ShopButton
                            size="small"
                            type="primary"
                            onClick={() => navigate('/products')}
                          >
                            {t('pages.orderTracking.shopAgain')}
                          </ShopButton>
                          <ShopButton size="small" onClick={() => navigate('/coupons')}>
                            {t('pages.profile.emptyOrdersCoupons')}
                          </ShopButton>
                          <ShopButton
                            size="small"
                            onClick={() => navigate(paymentReturnOrderNo
                              ? `/track-order?orderNo=${encodeURIComponent(paymentReturnOrderNo)}`
                              : '/track-order')}
                          >
                            {t('pages.paymentInstructions.stickyTrackOrder')}
                          </ShopButton>
                          <ShopButton
                            size="small"
                            onClick={() => dispatchDomEvent('shop:open-support', paymentReturnOrderNo
                              ? { orderNo: paymentReturnOrderNo }
                              : undefined)}
                          >
                            {t('pages.profile.contactSupport')}
                          </ShopButton>
                        </>
                      )}
                    </div>
                  )}
                />
              ) : null}
              <div className="profile-after-sale-panel">
                <div className="profile-after-sale-panel__main">
                  <span className="profile-page__text profile-page__text--strong">{t('pages.profile.afterSaleAssistantTitle')}</span>
                  <span className="profile-page__text profile-page__text--secondary">{afterSaleFocusText}</span>
                </div>
                <div className="profile-after-sale-panel__metrics">
                  <button
                    type="button"
                    className={orderStatusFilter === 'RETURNABLE' ? 'is-active' : ''}
                    aria-pressed={orderStatusFilter === 'RETURNABLE'}
                    aria-label={`${t('pages.profile.afterSaleReturnable')}: ${returnableOrdersCount}`}
                    onClick={() => setOrderStatusFilter('RETURNABLE')}
                  >
                    <strong>{returnableOrdersCount}</strong>
                    <span>{t('pages.profile.afterSaleReturnable')}</span>
                  </button>
                  <button
                    type="button"
                    className={orderStatusFilter === 'AFTER_SALE' ? 'is-active' : ''}
                    aria-pressed={orderStatusFilter === 'AFTER_SALE'}
                    aria-label={`${t('pages.profile.afterSaleActiveCases')}: ${afterSaleCount}`}
                    onClick={() => setOrderStatusFilter('AFTER_SALE')}
                  >
                    <strong>{afterSaleCount}</strong>
                    <span>{t('pages.profile.afterSaleActiveCases')}</span>
                  </button>
                  <button
                    type="button"
                    className={orderStatusFilter === 'RETURN_APPROVED' ? 'is-active' : ''}
                    aria-pressed={orderStatusFilter === 'RETURN_APPROVED'}
                    aria-label={`${t('pages.profile.afterSaleNeedShipment')}: ${returnApprovedCount}`}
                    onClick={() => setOrderStatusFilter('RETURN_APPROVED')}
                  >
                    <strong>{returnApprovedCount}</strong>
                    <span>{t('pages.profile.afterSaleNeedShipment')}</span>
                  </button>
                </div>
              </div>
              {ordersStale ? (
                <ShopAlert
                  type="warning"
                  showIcon
                  role="alert"
                  aria-live="assertive"
                  message={t('pages.profile.ordersStaleWarning')}
                  action={<ShopButton size="small" onClick={() => fetchOrders()}>{t('common.retry')}</ShopButton>}
                />
              ) : null}
              <div className="profile-orders__tabs">
                {orderStatusTabs.map((tab) => {
                  const effectiveOrdersTotal = orderSummary ? Number(orderSummary.all ?? 0) : Math.max(ordersTotal ?? 0, orders.length);
                  const count = resolveOrderTabCount(tab);
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      className={orderStatusFilter === tab.key ? 'profile-orders__tab profile-orders__tab--active' : 'profile-orders__tab'}
                      aria-pressed={orderStatusFilter === tab.key}
                      onClick={() => setOrderStatusFilter(tab.key)}
                    >
                      {tab.label}{tab.key !== 'all' && count > 0 ? ` ${count}` : tab.key === 'all' && effectiveOrdersTotal > orders.length ? ` (${orders.length}/${effectiveOrdersTotal})` : ''}
                    </button>
                  );
                })}
              </div>
              <div className="profile-orders__toolbar">
                <ShopSearchField
                  className="profile-orders__searchInput"
                  allowClear
                  showSubmit={false}
                  value={orderSearchText}
                  onChange={(value) => setOrderSearchText(value)}
                  placeholder={t('pages.profile.orderSearchPlaceholder')}
                  ariaLabel={orderSearchInputLabel}
                  title={orderSearchInputLabel}
                />
                <ShopButton aria-label={`${t('common.refresh')}: ${orderListContextLabel}`} title={`${t('common.refresh')}: ${orderListContextLabel}`} onClick={() => fetchOrders()}>{t('common.refresh')}</ShopButton>
              </div>
              <div className="profile-orders__header">
                <span>{t('pages.profile.orderInfo')}</span>
                <span>{t('pages.profile.goodsAmount')}</span>
                <span>{t('pages.profile.paidAmount')}</span>
                <span>{t('pages.profile.orderActions')}</span>
              </div>
              {filteredOrders.length === 0 ? (
                <div data-profile-orders-filter-empty="true">
                  <PageEmpty
                    className="profile-empty-orders profile-empty-orders--filtered"
                    description={(
                      <div className="profile-empty-orders__copy">
                        <div>{t('pages.profile.noFilterOrders')}</div>
                        <div className="profile-empty-orders__hint">{t('pages.profile.noFilterOrdersHint')}</div>
                      </div>
                    )}
                    actions={[
                      {
                        key: 'clear-filter',
                        label: t('pages.profile.clearOrderFilter'),
                        onClick: () => {
                          setOrderStatusFilter('all');
                          setOrderSearchText('');
                        },
                        type: 'primary',
                      },
                      {
                        key: 'shop',
                        label: t('pages.profile.goShopping'),
                        onClick: () => navigate('/products'),
                        type: 'default',
                      },
                      {
                        key: 'coupons',
                        label: t('pages.profile.emptyOrdersCoupons'),
                        onClick: () => navigate('/coupons'),
                        type: 'default',
                      },
                      {
                        key: 'track',
                        label: t('pages.profile.authGateTrackOrder'),
                        onClick: () => navigate('/track-order'),
                        type: 'default',
                      },
                    ]}
                  />
                </div>
              ) : (
                filteredOrders.map((order) => {
                  const items = orderItemsByOrderId[order.id] || [];
                  const itemPreviewFailed = Boolean(orderItemPreviewFailedByOrderId[order.id]);
                  const primaryItem = items[0];
                  const primaryItemName = primaryItem ? profileOrderItemName(primaryItem) : '';
                  const primaryItemActionLabel = primaryItem ? `${t('pages.productList.viewDetails')}: ${primaryItemName}` : '';
                  const actionHint = getOrderActionHint(order);
                  const orderLabel = profileOrderLabel(order);
                  const retryOrderItemsActionLabel = `${t('common.retry')}: ${t('pages.profile.orderItems')} ${orderLabel}`;
                  const detailActionLabel = `${t('pages.profile.detail')}: ${orderLabel}`;
                  const continuePayActionLabel = `${t('pages.profile.continuePay')}: ${orderLabel}`;
                  const confirmReceiptActionLabel = `${t('pages.profile.confirmReceipt')}: ${orderLabel}`;
                  const returnActionLabel = `${t('pages.profile.returnOrder')}: ${orderLabel}`;
                  const submitReturnShipmentActionLabel = `${t('pages.profile.submitReturnShipment')}: ${orderLabel}`;
                  const contactSupportActionLabel = `${t('pages.profile.contactSupport')}: ${orderLabel}`;
                  const trackShipmentActionLabel = order.trackingNumber
                    ? `${t('pages.orderTracking.trackShipment')}: ${orderLabel} / ${order.trackingNumber}`
                    : `${t('pages.orderTracking.trackShipment')}: ${orderLabel}`;
                  const cancelOrderActionLabel = `${t('pages.profile.cancelOrder')}: ${orderLabel}`;
                  const buyAgainActionLabel = `${t('pages.profile.buyAgain')}: ${orderLabel}`;
                  const writeReviewActionLabel = t('pages.profile.writeReviewAria', { orderNo: order.orderNo || order.id });
                  const isBuyingAgainThisOrder = reorderingOrderId === order.id;
                  const normalizedOrderStatus = String(order.status || '').trim().toUpperCase();
                  const canWriteReview = (normalizedOrderStatus === 'COMPLETED' || normalizedOrderStatus === 'DELIVERED')
                    && Boolean(primaryItem?.productId);
                  const fulfillmentStepIndex = PROFILE_FULFILLMENT_STEP_INDEX[normalizedOrderStatus];
                  const fulfillmentSteps = fulfillmentStepIndex !== undefined
                    ? [
                        { key: 'ordered', label: t('pages.profile.stepOrdered') },
                        { key: 'paid', label: t('pages.profile.stepPaid') },
                        { key: 'shipped', label: t('pages.profile.stepShipped') },
                        { key: 'delivered', label: t('pages.profile.stepDelivered') },
                      ]
                    : null;
                  return (
                    <div className="profile-order-card" key={order.id}>
                      <div className="profile-order-card__top">
                        <div className="profile-page__chipRow">
                          <span className="profile-page__text">{order.createdAt ? new Date(order.createdAt).toLocaleDateString(dateLocale) : '-'}</span>
                          <span className="profile-page__text profile-page__text--strong">{t('pages.profile.orderNo')}{order.orderNo || order.id}</span>
                          <InlineCopyButton
                            copied={copiedKey === `order-${order.id}`}
                            label={t('pages.profile.copyOrderNo')}
                            copiedLabel={t('pages.profile.copiedBadge')}
                            className="profile-order-card__copyBtn"
                            dataTestAttr={`profile-order-no-${order.id}`}
                            onClick={() => void copyValue({
                              key: `order-${order.id}`,
                              value: String(order.orderNo || order.id),
                              successMessage: t('pages.profile.orderNoCopied'),
                              errorMessage: t('pages.profile.copyOrderNoFailed'),
                            })}
                          />
                          <ShopTag color={getOrderStatusColor(order.status)}>{formatOrderStatusLabel(order.status)}</ShopTag>
                          <button type="button" className="profile-order-card__link" aria-label={detailActionLabel} title={detailActionLabel} onClick={() => handleViewOrder(order)}>
                            {t('pages.profile.detail')}
                          </button>
                        </div>
                        {order.trackingNumber ? (
                          <div className="profile-order-card__trackingRow">
                            <span className="profile-page__text profile-page__text--secondary">{t('pages.profile.trackingNo', { number: order.trackingNumber })}</span>
                            <InlineCopyButton
                              copied={copiedKey === `tracking-${order.id}`}
                              label={t('pages.profile.copyTrackingNumber')}
                              copiedLabel={t('pages.profile.copiedBadge')}
                              className="profile-order-card__copyBtn"
                              dataTestAttr={`profile-tracking-no-${order.id}`}
                              onClick={() => void copyValue({
                                key: `tracking-${order.id}`,
                                value: order.trackingNumber,
                                successMessage: t('pages.profile.trackingNumberCopied'),
                                errorMessage: t('pages.profile.copyTrackingFailed'),
                              })}
                            />
                          </div>
                        ) : (
                          <span className="profile-page__text profile-page__text--secondary" />
                        )}
                      </div>
                      {fulfillmentSteps && fulfillmentStepIndex !== undefined ? (
                        <ol
                          className="profile-order-stepper"
                          data-profile-order-stepper={order.status}
                          aria-label={`${t('pages.profile.orderNo')}${order.orderNo || order.id}: ${formatOrderStatusLabel(order.status)}`}
                        >
                          {fulfillmentSteps.map((step, index) => {
                            const isComplete = index < fulfillmentStepIndex || (fulfillmentStepIndex === 3 && index === 3);
                            const isCurrent = index === fulfillmentStepIndex;
                            const stateClass = isCurrent
                              ? 'profile-order-stepper__step--current'
                              : isComplete
                                ? 'profile-order-stepper__step--done'
                                : 'profile-order-stepper__step--upcoming';
                            return (
                              <li
                                key={step.key}
                                className={`profile-order-stepper__step ${stateClass}`}
                                aria-current={isCurrent ? 'step' : undefined}
                                data-step-state={isCurrent ? 'current' : isComplete ? 'done' : 'upcoming'}
                              >
                                <span className="profile-order-stepper__dot" aria-hidden="true">
                                  {isComplete ? '✓' : index + 1}
                                </span>
                                <span className="profile-order-stepper__label">{step.label}</span>
                              </li>
                            );
                          })}
                        </ol>
                      ) : null}
                      <div className="profile-order-card__body">
                        <div className="profile-order-card__items">
                          {primaryItem ? (
                            <div className="profile-order-item">
                              <button
                                type="button"
                                className="profile-order-item__imageButton"
                                aria-label={primaryItemActionLabel}
                                title={primaryItemActionLabel}
                                onClick={() => openProductDetail(primaryItem.productId)}
                              >
                                <img
                                  src={resolveOrderImage(primaryItem.imageUrl)}
                                  alt={primaryItemName}
                                  loading="lazy"
                                  decoding="async"
                                  onError={useImageFallback}
                                />
                              </button>
                              <div className="profile-order-item__main">
                                <button
                                  type="button"
                                  aria-label={primaryItemActionLabel}
                                  title={primaryItemActionLabel}
                                  onClick={() => openProductDetail(primaryItem.productId)}
                                >
                                  {primaryItemName}
                                </button>
                                <span className="profile-page__text profile-page__text--secondary profile-order-item__unit commerce-atomic commerce-price-quantity">
                                  <span className="commerce-money">{formatMoney(primaryItem.price)}</span>
                                  <span className="commerce-quantity">x {primaryItem.quantity}</span>
                                </span>
                                {primaryItem.selectedSpecs ? <span className="profile-page__text profile-page__text--secondary">{formatSelectedSpecs(primaryItem.selectedSpecs, t, language)}</span> : null}
                                {items.length > 1 ? <span className="profile-page__text profile-page__text--secondary">{t('pages.profile.moreItems', { count: items.length - 1 })}</span> : null}
                                {order.shippingAddress ? <span className="profile-page__text profile-page__text--secondary">{order.shippingAddress}</span> : null}
                                {order.returnRejectionReason && order.returnRejectionReason.trim() ? (
                                  <span className="profile-page__text profile-page__text--danger" data-profile-order-rejection-reason="true">
                                    {t('pages.orderTracking.returnRejectionReason')}: {order.returnRejectionReason.trim()}
                                  </span>
                                ) : null}
                                {Number(order.refundedAmount || 0) > 0 ? (
                                  <span className="profile-page__text profile-page__text--secondary">
                                    {t('pages.orderTracking.refundedAmountLabel')}: <strong className="commerce-money">{formatMoney(order.refundedAmount)}</strong>
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          ) : itemPreviewFailed ? (
                            <div className="profile-order-item__previewError">
                              <span className="profile-page__text profile-page__text--warning">{t('pages.profile.orderItemsPreviewFailed')}</span>
                              <ShopButton
                                type="link"
                                size="small"
                                icon={<ShopIcon path={SI.reload} />}
                                aria-label={retryOrderItemsActionLabel}
                                title={retryOrderItemsActionLabel}
                                onClick={() => fetchOrders()}
                              >
                                {t('common.retry')}
                              </ShopButton>
                            </div>
                          ) : (
                            <span className="profile-page__text profile-page__text--secondary">{t('pages.profile.noOrderItems')}</span>
                          )}
                          {!primaryItem && order.returnRejectionReason && order.returnRejectionReason.trim() ? (
                            <span className="profile-page__text profile-page__text--danger" data-profile-order-rejection-reason="true">
                              {t('pages.orderTracking.returnRejectionReason')}: {order.returnRejectionReason.trim()}
                            </span>
                          ) : null}
                        </div>
                        <div className="profile-order-card__amount">
                          <span className="profile-page__text profile-page__text--secondary profile-order-card__mobileLabel">{t('pages.profile.goodsAmount')}</span>
                          <span className="profile-page__text profile-page__text--strong profile-price-text commerce-money">{formatMoney(order.originalAmount || order.totalAmount)}</span>
                          {order.discountAmount && order.discountAmount > 0 ? <span className="profile-page__text profile-page__text--secondary profile-price-text commerce-money">-{formatMoney(order.discountAmount)}</span> : null}
                          <span className="profile-page__text profile-page__text--secondary profile-quantity-text commerce-quantity">x{items.reduce((sum, item) => sum + item.quantity, 0) || 1}</span>
                        </div>
                        <div className="profile-order-card__paid">
                          <span className="profile-page__text profile-page__text--secondary profile-order-card__mobileLabel">{t('pages.profile.paidAmount')}</span>
                          <span className="profile-page__text profile-page__text--strong profile-price-text commerce-money">{formatMoney(order.totalAmount)}</span>
                          <span className="profile-page__text profile-page__text--secondary profile-order-card__shippingIncluded commerce-atomic">
                            <span>{t('pages.profile.includesShipping', { amount: '' }).trim()}</span>
                            <span className="commerce-money">{formatMoney(order.shippingFee || 0)}</span>
                          </span>
                          <ShopTag>{t('pages.profile.onlineOrder')}</ShopTag>
                        </div>
                        <div className="profile-order-card__actions">
                          <div className={`profile-order-card__next profile-order-card__next--${actionHint.tone}`}>
                            <span className="profile-page__text profile-page__text--strong">{actionHint.title}</span>
                            <span className="profile-page__text profile-page__text--secondary">{actionHint.text}</span>
                          </div>
                          {order.status === 'PENDING_PAYMENT' && (
                            <ShopButton type="primary" aria-label={continuePayActionLabel} title={continuePayActionLabel} loading={payingOrderId === order.id} disabled={ordersStale || payingOrderId !== null} onClick={() => handleContinuePayment(order)}>
                              {t('pages.profile.continuePay')}
                            </ShopButton>
                          )}
                          {order.status === 'SHIPPED' && (
                            <ShopButton type="primary" aria-label={confirmReceiptActionLabel} title={confirmReceiptActionLabel} disabled={ordersStale} onClick={() => confirmReceiptOrder(order)}>{t('pages.profile.confirmReceipt')}</ShopButton>
                          )}
                          {canWriteReview && primaryItem ? (
                            <ShopButton
                              className="profile-order-card__reviewBtn"
                              icon={<ShopIcon path={SI.star} />}
                              aria-label={writeReviewActionLabel}
                              title={writeReviewActionLabel}
                              onClick={() => navigate(`/products/${primaryItem.productId}#reviews`)}
                            >
                              {t('pages.profile.writeReview')}
                            </ShopButton>
                          ) : null}
                          {handleBuyAgainOrder ? (
                            <ShopButton
                              className="profile-order-card__buyAgainBtn"
                              icon={<ShopIcon path={SI.cart} />}
                              aria-label={buyAgainActionLabel}
                              title={buyAgainActionLabel}
                              loading={isBuyingAgainThisOrder}
                              disabled={ordersStale || reorderingOrderId !== null}
                              onClick={() => void handleBuyAgainOrder(order, items)}
                            >
                              {isBuyingAgainThisOrder ? t('pages.profile.buyAgainLoading') : t('pages.profile.buyAgain')}
                            </ShopButton>
                          ) : null}
                          {isReturnableOrder(order) && (
                            <ShopButton danger aria-label={returnActionLabel} title={returnActionLabel} disabled={ordersStale} onClick={() => openReturnModal(order)}>{t('pages.profile.returnOrder')}</ShopButton>
                          )}
                          {order.status === 'RETURN_REQUESTED' && (
                            <>
                              <ShopTag color="gold">{t('status.RETURN_REQUESTED')}</ShopTag>
                              {handleCancelReturn ? (
                                <ShopPopconfirm
                                  rootClassName="shop-mobile-popup-layer"
                                  title={t('pages.orderTracking.withdrawReturnConfirmTitle')}
                                  description={t('pages.orderTracking.withdrawReturnConfirmDesc')}
                                  onConfirm={() => { void handleCancelReturn(order); }}
                                  okText={t('pages.orderTracking.withdrawReturn')}
                                  cancelText={t('common.cancel')}
                                  okButtonProps={{
                                    danger: true,
                                    'aria-label': `${t('pages.orderTracking.withdrawReturn')}: ${orderLabel}`,
                                    title: `${t('pages.orderTracking.withdrawReturn')}: ${orderLabel}`,
                                  }}
                                  cancelButtonProps={{
                                    'aria-label': `${t('common.cancel')}: ${t('pages.orderTracking.withdrawReturn')}`,
                                    title: `${t('common.cancel')}: ${t('pages.orderTracking.withdrawReturn')}`,
                                  }}
                                >
                                  <ShopButton
                                    size="small"
                                    danger
                                    loading={cancelingReturnOrderId === order.id}
                                    disabled={ordersStale || cancelingReturnOrderId !== null}
                                    data-profile-withdraw-return={order.id}
                                    aria-label={`${t('pages.orderTracking.withdrawReturn')}: ${orderLabel}`}
                                    title={t('pages.orderTracking.withdrawReturn')}
                                  >
                                    {t('pages.orderTracking.withdrawReturn')}
                                  </ShopButton>
                                </ShopPopconfirm>
                              ) : null}
                            </>
                          )}
                          {order.status === 'RETURN_APPROVED' && (
                            <ShopButton type="link" aria-label={submitReturnShipmentActionLabel} title={submitReturnShipmentActionLabel} disabled={ordersStale} onClick={() => { setReturnShipmentOrder(order); setReturnTrackingNumber(order.returnTrackingNumber || ''); }}>
                              {t('pages.profile.submitReturnShipment')}
                            </ShopButton>
                          )}
                          {order.status === 'RETURN_SHIPPED' && (
                            <ShopTag color="cyan">{t('status.RETURN_SHIPPED')}</ShopTag>
                          )}
                          {(isReturnableOrder(order) || afterSaleStatuses.includes(order.status)) && (
                            <ShopButton type="link" aria-label={contactSupportActionLabel} title={contactSupportActionLabel} onClick={openSupport}>{t('pages.profile.contactSupport')}</ShopButton>
                          )}
                          <ShopButton type="link" aria-label={detailActionLabel} title={detailActionLabel} onClick={() => handleViewOrder(order)}>{t('pages.profile.detail')}</ShopButton>
                          {order.trackingNumber ? <ShopButton type="link" aria-label={trackShipmentActionLabel} title={trackShipmentActionLabel} onClick={() => handleTrackShipment(order.trackingNumber, order.trackingCarrierCode, order.id)}>{t('pages.orderTracking.trackShipment')}</ShopButton> : null}
                          {(order.status === 'PENDING_PAYMENT' || order.status === 'PENDING_SHIPMENT') && openEditShippingModal ? (
                            <ShopButton
                              type="link"
                              disabled={ordersStale}
                              aria-label={`${t('pages.orderTracking.editShippingAddress')}: ${orderLabel}`}
                              title={t('pages.orderTracking.editShippingAddress')}
                              onClick={() => openEditShippingModal(order)}
                            >
                              {t('pages.orderTracking.editShippingAddress')}
                            </ShopButton>
                          ) : null}
                          {order.status === 'PENDING_SHIPMENT' && openPreShipmentCancelModal ? (
                            <ShopButton
                              type="link"
                              danger
                              disabled={ordersStale}
                              aria-label={`${t('pages.orderTracking.cancelPreShipment')}: ${orderLabel}`}
                              title={t('pages.orderTracking.cancelPreShipment')}
                              onClick={() => openPreShipmentCancelModal(order)}
                            >
                              {t('pages.orderTracking.cancelPreShipment')}
                            </ShopButton>
                          ) : null}
                          {order.status === 'PENDING_PAYMENT' && (
                            <ShopPopconfirm
                              rootClassName='shop-mobile-popup-layer profile-popconfirm'
                              title={t('pages.profile.cancelOrderConfirm')}
                              disabled={ordersStale}
                              onConfirm={() => handleCancelOrder(order.id)}
                              okText={t('common.confirm')}
                              cancelText={t('common.cancel')}
                              okButtonProps={{ danger: true, 'aria-label': cancelOrderActionLabel, title: cancelOrderActionLabel }}
                              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${cancelOrderActionLabel}`, title: `${t('common.cancel')}: ${cancelOrderActionLabel}` }}
                            >
                              <ShopButton type="link" danger aria-label={cancelOrderActionLabel} title={cancelOrderActionLabel} disabled={ordersStale}>{t('pages.profile.cancelOrder')}</ShopButton>
                            </ShopPopconfirm>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {hasMoreOrders && loadMoreOrders ? (
                <div className="profile-orders__loadMore" data-profile-orders-load-more="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 16 }}>
                  <span className="profile-page__text profile-page__text--secondary">
                    {orders.length} / {Math.max(ordersTotal ?? 0, orders.length)}
                  </span>
                  <ShopButton
                    loading={Boolean(loadingMoreOrders)}
                    disabled={Boolean(loadingMoreOrders) || ordersStale}
                    onClick={() => void loadMoreOrders()}
                  >
                    {t('pages.notifications.loadMore', { defaultValue: 'Load more' })}
                  </ShopButton>
                </div>
              ) : null}
            </div>
          )}
  </>
  );
};

export default ProfileOrdersPanel;
