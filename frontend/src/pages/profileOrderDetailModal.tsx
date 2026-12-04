import React, { Suspense, lazy, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { ShopIcon, SI } from '../components/ShopIcon';
import type { OrderMilestoneEvent, OrderCustomer, OrderInvoicePayload, OrderItemCustomer, OrderReceiptResponse } from '../types';
import ReturnEvidenceImage from '../components/ReturnEvidenceImage';
import ShopButton from '../components/ShopButton';
import ShopModal from '../components/ShopModal';
import ShopTag from '../components/ShopTag';
import { formatSelectedSpecs } from '../utils/selectedSpecs';
import { paymentMethodLabel } from '../utils/paymentMethods';
import {
  resolveOrderImage,
  useImageFallback,
} from '../utils/profileHelpers';

const LazyOrderInvoiceModal = lazy(
  () => import(/* webpackChunkName: "order-invoice-modal" */ '../components/OrderInvoiceModal'),
);

const ProfileOrderItemReviewLink: React.FC<{
  productId: number;
  ariaLabel: string;
  label: string;
  onNavigate?: () => void;
}> = ({ productId, ariaLabel, label, onNavigate }) => {
  const inRouter = useInRouterContext();
  const target = `/products/${productId}#reviews`;
  if (inRouter) {
    return (
      <Link
        to={target}
        className="profile-order-detail__reviewLink"
        data-profile-item-review-link={productId}
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={onNavigate}
      >
        <ShopIcon path={SI.star} />
        <span>{label}</span>
      </Link>
    );
  }
  return (
    <a
      href={target}
      className="profile-order-detail__reviewLink"
      data-profile-item-review-link={productId}
      aria-label={ariaLabel}
      title={ariaLabel}
      onClick={onNavigate}
    >
      <ShopIcon path={SI.star} />
      <span>{label}</span>
    </a>
  );
};

type ProfileOrderDetailModalProps = {
  dateLocale: string;
  formatMoney: (amount?: number | null) => string;
  formatOrderStatusLabel: (status?: string) => string;
  getOrderStatusColor: (status?: string) => string;
  handleReorder: () => void | Promise<void>;
  handleSaveTaxInvoice?: (orderId: number, payload: OrderInvoicePayload) => Promise<OrderCustomer | void> | void;
  loadSelectedOrderReceipt?: (signal: AbortSignal) => Promise<OrderReceiptResponse | null | undefined>;
  handleTrackShipment: (trackingNumber?: string, carrierCode?: string, orderId?: number) => void;
  language: string;
  openEditShippingModal?: (order: OrderCustomer) => void;
  openProductDetail: (productId: number) => void;
  orderDetailVisible: boolean;
  orderItems: OrderItemCustomer[];
  profileOrderItemName: (item: Pick<OrderItemCustomer, 'productId' | 'productName'>) => string;
  reorderSelectedOrderActionLabel: string;
  reordering: boolean;
  returnWindowDays?: number;
  selectedOrder: OrderCustomer | null;
  selectedOrderTimeline?: OrderMilestoneEvent[];
  selectedOrderTimelineLoading?: boolean;
  selectedOrderTrackActionLabel: string;
  setOrderDetailVisible: (visible: boolean) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Commercial profile order detail modal:
 * amounts, logistics, return timeline, and reorderable line items.
 */
export const ProfileOrderDetailModal: React.FC<ProfileOrderDetailModalProps> = ({
  dateLocale,
  formatMoney,
  formatOrderStatusLabel,
  getOrderStatusColor,
  handleReorder,
  handleSaveTaxInvoice,
  loadSelectedOrderReceipt,
  handleTrackShipment,
  language,
  openEditShippingModal,
  openProductDetail,
  orderDetailVisible,
  orderItems,
  profileOrderItemName,
  reorderSelectedOrderActionLabel,
  reordering,
  returnWindowDays,
  selectedOrder,
  selectedOrderTimeline = [],
  selectedOrderTimelineLoading = false,
  selectedOrderTrackActionLabel,
  setOrderDetailVisible,
  t,
}) => {
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);

  const handleCloseDetailModal = () => {
    setInvoiceModalOpen(false);
    setOrderDetailVisible(false);
  };

  const returnEvidenceImages = (() => {
    const raw = selectedOrder?.returnImageUrls;
    if (Array.isArray(raw)) return raw.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
      } catch (error: unknown) {
        void error;
        return raw.split(',').map((item) => item.trim()).filter(Boolean);
      }
    }
    return [] as string[];
  })();
  const canEditSelectedShipping = Boolean(
    selectedOrder && (selectedOrder.status === 'PENDING_PAYMENT' || selectedOrder.status === 'PENDING_SHIPMENT') && openEditShippingModal,
  );
  const canEditSelectedInvoice = Boolean(
    selectedOrder && selectedOrder.status !== 'CANCELLED' && selectedOrder.status !== 'REFUNDED' && handleSaveTaxInvoice,
  );
  const normalizedSelectedOrderStatus = String(selectedOrder?.status || '').trim().toUpperCase();
  const canReviewSelectedOrderItems = normalizedSelectedOrderStatus === 'COMPLETED'
    || normalizedSelectedOrderStatus === 'DELIVERED';

  return (
    <>
      <ShopModal
        title={t('pages.profile.orderDetail', { id: selectedOrder?.orderNo || selectedOrder?.id || '' })}
        open={orderDetailVisible}
        onClose={handleCloseDetailModal}
        footer={null}
        width={640}
        className="profile-mobile-safe-modal profile-order-detail-modal"
        rootClassName="profile-order-detail-modalRoot"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        ariaLabel={t('pages.profile.orderDetail', { id: selectedOrder?.orderNo || selectedOrder?.id || '' })}
      >
        {selectedOrder && (
          <div>
            <dl className="profile-page__descList profile-order-detail__descriptions">
              <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('common.status')}</dt>
                <dd className="profile-page__descValue"><ShopTag color={getOrderStatusColor(selectedOrder.status)}>{formatOrderStatusLabel(selectedOrder.status)}</ShopTag></dd>
              </div>
              <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('common.amount')}</dt>
                <dd className="profile-page__descValue"><span className="profile-page__text profile-page__text--strong profile-price-text commerce-money">{formatMoney(selectedOrder.totalAmount)}</span></dd>
              </div>
              {selectedOrder.originalAmount ? <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('common.subtotal')}</dt>
                <dd className="profile-page__descValue"><span className="commerce-money">{formatMoney(selectedOrder.originalAmount)}</span></dd>
              </div> : null}
              {selectedOrder.shippingFee !== undefined && selectedOrder.shippingFee !== null ? <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.checkout.shippingFee')}</dt>
                <dd className="profile-page__descValue"><span className="commerce-money">{formatMoney(selectedOrder.shippingFee)}</span></dd>
              </div> : null}
              {selectedOrder.discountAmount && selectedOrder.discountAmount > 0 ? (
                <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.checkout.coupon')}</dt>
                <dd className="profile-page__descValue">{selectedOrder.couponName || '-'} / <span className="commerce-money">-{formatMoney(selectedOrder.discountAmount)}</span></dd>
              </div>
              ) : null}
              <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.checkout.address')}</dt>
                <dd className="profile-page__descValue">
                  <div className="profile-page__inlineRow">
                    <span>{selectedOrder.shippingAddress || '-'}</span>
                    {canEditSelectedShipping && openEditShippingModal ? (
                      <ShopButton size="small" onClick={() => openEditShippingModal(selectedOrder)}>
                        {t('pages.orderTracking.editShippingAddress')}
                      </ShopButton>
                    ) : null}
                  </div>
                </dd>
              </div>
              {selectedOrder.customerNote && selectedOrder.customerNote.trim() ? (
                <div className="profile-page__descRow">
                  <dt className="profile-page__descLabel">{t('pages.profile.customerNote')}</dt>
                  <dd className="profile-page__descValue">{selectedOrder.customerNote}</dd>
                </div>
              ) : null}
              <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.checkout.paymentMethod')}</dt>
                <dd className="profile-page__descValue">{selectedOrder.paymentMethod ? paymentMethodLabel(selectedOrder.paymentMethod, t) : '-'}</dd>
              </div>
              <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.adminOrders.tracking')}</dt>
                <dd className="profile-page__descValue">{selectedOrder.trackingNumber ? (
                  <div className="profile-page__inlineRow">
                    <span>{selectedOrder.trackingNumber}</span>
                    {selectedOrder.trackingCarrierName ? <ShopTag>{selectedOrder.trackingCarrierName}</ShopTag> : null}
                    <ShopButton size="small" aria-label={selectedOrderTrackActionLabel} title={selectedOrderTrackActionLabel} onClick={() => handleTrackShipment(selectedOrder.trackingNumber, selectedOrder.trackingCarrierCode, selectedOrder.id)}>{t('pages.adminOrders.track')}</ShopButton>
                  </div>
                ) : '-'}</dd>
              </div>
              {selectedOrder.returnTrackingNumber ? (
                <div className="profile-page__descRow">
                  <dt className="profile-page__descLabel">{t('pages.profile.returnTracking')}</dt>
                  <dd className="profile-page__descValue">{selectedOrder.returnTrackingNumber}</dd>
                </div>
              ) : null}
              {selectedOrder.returnDeadline ? (
                <div className="profile-page__descRow">
                  <dt className="profile-page__descLabel">{t('pages.profile.returnDeadline')}</dt>
                  <dd className="profile-page__descValue">{new Date(selectedOrder.returnDeadline).toLocaleString(dateLocale)}</dd>
                </div>
              ) : null}
              {selectedOrder.returnReason ? (
                <div className="profile-page__descRow">
                  <dt className="profile-page__descLabel">{t('pages.profile.returnReason')}</dt>
                  <dd className="profile-page__descValue">{selectedOrder.returnReason}</dd>
                </div>
              ) : null}
              {selectedOrder.returnRequestedAt ? (
                <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.returnRequestedAt')}</dt>
                <dd className="profile-page__descValue">{new Date(selectedOrder.returnRequestedAt).toLocaleString(dateLocale)}</dd>
              </div>
              ) : null}
              {selectedOrder.returnApprovedAt ? (
                <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.returnApprovedAt')}</dt>
                <dd className="profile-page__descValue">{new Date(selectedOrder.returnApprovedAt).toLocaleString(dateLocale)}</dd>
              </div>
              ) : null}
              {selectedOrder.returnRejectedAt ? (
                <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.returnRejectedAt')}</dt>
                <dd className="profile-page__descValue">{new Date(selectedOrder.returnRejectedAt).toLocaleString(dateLocale)}</dd>
              </div>
              ) : null}
              {selectedOrder.returnRejectionReason && selectedOrder.returnRejectionReason.trim() ? (
                <div className="profile-page__descRow" data-profile-order-detail-rejection-reason="true">
                  <dt className="profile-page__descLabel">{t('pages.orderTracking.returnRejectionReason')}</dt>
                  <dd className="profile-page__descValue">
                    <span className="profile-page__text profile-page__text--danger">{selectedOrder.returnRejectionReason.trim()}</span>
                  </dd>
                </div>
              ) : null}
              {returnEvidenceImages.length > 0 ? (
                <div className="profile-page__descRow" data-profile-order-detail-return-evidence="true">
                  <dt className="profile-page__descLabel">{t('pages.orderTracking.returnEvidencePhotos')}</dt>
                  <dd className="profile-page__descValue">
                    <div className="profile-return-evidence__list">
                      {returnEvidenceImages.map((url, idx) => (
                        <ReturnEvidenceImage
                          key={`${url}-${idx}`}
                          src={url}
                          alt={`${t('pages.orderTracking.returnEvidencePhotos')} ${idx + 1}`}
                          className="profile-return-evidence__thumb"
                          size="sm"
                        />
                      ))}
                    </div>
                  </dd>
                </div>
              ) : null}
              {Number(selectedOrder.refundedAmount || 0) > 0 ? (
                <div className="profile-page__descRow">
                  <dt className="profile-page__descLabel">{t('pages.orderTracking.refundedAmountLabel')}</dt>
                  <dd className="profile-page__descValue">
                    <strong className="commerce-money">{formatMoney(selectedOrder.refundedAmount)}</strong>
                  </dd>
                </div>
              ) : null}
              {selectedOrder.returnShippedAt ? (
                <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.returnShippedAt')}</dt>
                <dd className="profile-page__descValue">{new Date(selectedOrder.returnShippedAt).toLocaleString(dateLocale)}</dd>
              </div>
              ) : null}
              {selectedOrder.returnedAt ? (
                <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.returnedAt')}</dt>
                <dd className="profile-page__descValue">{new Date(selectedOrder.returnedAt).toLocaleString(dateLocale)}</dd>
              </div>
              ) : null}
              {selectedOrder.refundedAt ? (
                <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.refundedAt')}</dt>
                <dd className="profile-page__descValue">{new Date(selectedOrder.refundedAt).toLocaleString(dateLocale)}</dd>
              </div>
              ) : null}
              <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.shippedAt')}</dt>
                <dd className="profile-page__descValue">{selectedOrder.shippedAt ? new Date(selectedOrder.shippedAt).toLocaleString(dateLocale) : '-'}</dd>
              </div>
              <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.completedAt')}</dt>
                <dd className="profile-page__descValue">{selectedOrder.completedAt ? new Date(selectedOrder.completedAt).toLocaleString(dateLocale) : '-'}</dd>
              </div>
              <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.adminOrders.createdAt')}</dt>
                <dd className="profile-page__descValue">{selectedOrder.createdAt ? new Date(selectedOrder.createdAt).toLocaleString(dateLocale) : '-'}</dd>
              </div>
            </dl>
            <div className="profile-order-detail__itemsHeader">
              <h5 className="profile-page__title profile-order-detail__itemsTitle">{t('pages.profile.orderItems')}</h5>
              <div className="profile-page__inlineRow">
                <ShopButton
                  icon={<ShopIcon path={SI.fileSearch} />}
                  data-profile-print-receipt="true"
                  aria-label={`${t('pages.profile.printReceipt', { defaultValue: 'Print receipt' })}: ${selectedOrder.orderNo || selectedOrder.id}`}
                  title={t('pages.profile.printReceipt', { defaultValue: 'Print receipt' })}
                  onClick={() => setInvoiceModalOpen(true)}
                >
                  {t('pages.profile.printReceipt', { defaultValue: 'Print receipt' })}
                </ShopButton>
                <ShopButton icon={<ShopIcon path={SI.cart} />} loading={reordering} disabled={orderItems.length === 0} aria-label={reorderSelectedOrderActionLabel} title={reorderSelectedOrderActionLabel} onClick={handleReorder}>
                  {t('pages.profile.reorder')}
                </ShopButton>
              </div>
            </div>
            {selectedOrderTimeline.length > 0 || selectedOrderTimelineLoading ? (
              <div className="profile-order-detail__timeline" data-profile-order-timeline="true">
                <span className="profile-page__text profile-page__text--strong">
                  {t('pages.orderTracking.timelineTitle')}
                </span>
                {selectedOrderTimelineLoading && selectedOrderTimeline.length === 0 ? (
                  <span className="profile-page__text profile-page__text--secondary">{t('common.loading')}</span>
                ) : (
                  <ol className="profile-order-detail__timelineList">
                    {selectedOrderTimeline.map((eventItem, eventIndex) => {
                      const eventCode = String(eventItem.type || eventItem.eventType || 'EVENT').trim();
                      const eventTitle = String(eventItem.title || eventCode).trim();
                      const formattedAt = eventItem.timestamp
                        ? new Date(eventItem.timestamp).toLocaleString(dateLocale)
                        : '';
                      return (
                        <li
                          key={`${eventCode}-${eventIndex}`}
                          className="profile-order-detail__timelineEvent"
                        >
                          <span className="profile-order-detail__timelineDot" aria-hidden="true" />
                          <div className="profile-order-detail__timelineBody">
                            <div className="profile-order-detail__timelineTop">
                              <strong>{eventTitle}</strong>
                              {formattedAt ? <span>{formattedAt}</span> : null}
                            </div>
                            {eventItem.detail ? <p>{eventItem.detail}</p> : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            ) : null}
            {orderItems.length > 0 ? (
              <ul className="profile-page__itemList profile-order-detail__itemList" role="list">
                {orderItems.map((item, index) => {
                  const itemName = profileOrderItemName(item);
                  const itemActionLabel = `${t('pages.productList.viewDetails')}: ${itemName}`;
                  return (
                    <li key={String(item.id || `${item.productId || 'item'}-${index}`)} className="profile-page__item profile-order-detail__item">
                      <div className="profile-page__itemMeta">
                          <button
                            type="button"
                            aria-label={itemActionLabel}
                            title={itemActionLabel}
                            onClick={() => openProductDetail(item.productId)}
                            className="profile-order-detail__imageButton"
                          >
                            <img
                              src={resolveOrderImage(item.imageUrl)}
                              alt={itemName}
                              className="profile-order-detail__image"
                              loading="lazy"
                              decoding="async"
                              onError={useImageFallback}
                            />
                          </button>
                        <div className="profile-page__itemBody">
                          <button
                            type="button"
                            aria-label={itemActionLabel}
                            title={itemActionLabel}
                            onClick={() => openProductDetail(item.productId)}
                            className="profile-order-detail__productButton"
                          >
                            {itemName}
                          </button>
                          <div className="profile-page__stackTight">
                            {item.selectedSpecs ? <span className="profile-page__text profile-page__text--secondary">{formatSelectedSpecs(item.selectedSpecs, t, language)}</span> : null}
                            <span className="profile-page__text profile-page__text--secondary profile-order-detail__unit commerce-atomic commerce-price-quantity">
                              <span className="commerce-money">{formatMoney(item.price)}</span>
                              <span className="commerce-quantity">x {item.quantity}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="profile-order-detail__itemEnd">
                        <span className="profile-page__text profile-page__text--strong profile-price-text commerce-money">{formatMoney(item.price * item.quantity)}</span>
                        {canReviewSelectedOrderItems && Number(item.productId) > 0 ? (
                          <ProfileOrderItemReviewLink
                            productId={item.productId}
                            ariaLabel={`${t('pages.profile.writeItemReview')}: ${itemName}`}
                            label={t('pages.profile.writeItemReview')}
                            onNavigate={handleCloseDetailModal}
                          />
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <span className="profile-page__text profile-page__text--secondary">{t('pages.profile.noOrderItems')}</span>
            )}
          </div>
        )}
      </ShopModal>
      {invoiceModalOpen && orderDetailVisible && selectedOrder ? (
        <Suspense fallback={null}>
          <LazyOrderInvoiceModal
            open={invoiceModalOpen && orderDetailVisible}
            onClose={() => setInvoiceModalOpen(false)}
            order={selectedOrder}
            items={orderItems}
            returnWindowDays={returnWindowDays}
            canEditTaxInvoice={canEditSelectedInvoice}
            onSaveTaxInvoice={handleSaveTaxInvoice
              ? (payload) => handleSaveTaxInvoice(selectedOrder.id, payload)
              : undefined}
            loadReceipt={loadSelectedOrderReceipt}
            dateLocale={dateLocale}
            language={language}
            formatMoney={formatMoney}
            formatOrderStatusLabel={formatOrderStatusLabel}
            getOrderStatusColor={getOrderStatusColor}
            formatItemName={profileOrderItemName}
            t={t}
          />
        </Suspense>
      ) : null}
    </>
  );
};

export default ProfileOrderDetailModal;
