import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { FormInstance } from 'antd';
import { Form } from 'antd';
import { ShopIcon, SI } from '../components/ShopIcon';
import ReturnEvidenceImage from '../components/ReturnEvidenceImage';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopCheckbox from '../components/ShopCheckbox';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopConfirm from '../components/ShopConfirm';
import ShopUpload from '../components/ShopUpload';
import PageEmpty from '../components/PageEmpty';
import PageError from '../components/PageError';
import type { OrderMilestoneEvent, OrderCustomer, OrderInvoicePayload, OrderItemCustomer, OrderReceiptResponse, OrderReorderPreviewResponse, OrderReorderResponse, ReturnPreviewResponse } from '../types';
import ReorderSummaryModal from '../components/ReorderSummaryModal';
import { formatSelectedSpecs } from '../utils/selectedSpecs';
import { paymentMethodLabel, type PaymentMethodOption } from '../utils/paymentMethods';
import ShopSelect from '../components/ShopSelect';
import {
  isReturnReasonReady,
  isReturnTrackingReady,
  normalizeReturnReason,
  normalizeReturnTrackingNumber,
  RETURN_REASON_MIN_LENGTH,
  RETURN_REASON_PRESET_KEYS,
  RETURN_TRACKING_MIN_LENGTH,
  returnReasonPresetI18nKey,
  returnFlowStepI18nKeys,
} from '../utils/returnFlow';
import { dispatchDomEvent } from '../utils/domEvents';
import { focusFirstFormError } from '../utils/formValidationFocus';
import InlineCopyButton from '../components/InlineCopyButton';
import { useTransientCopy } from '../hooks/useTransientCopy';
import SeventeenTrackWidget from '../components/SeventeenTrackWidget';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import {
  orderTrackingImageFallback,
  resolveOrderTrackingImage,
} from './orderTrackingHelpers';

const LazyOrderInvoiceModal = lazy(
  () => import(/* webpackChunkName: "order-invoice-modal" */ '../components/OrderInvoiceModal'),
);

const revokeObjectUrlSafe = (url?: string | null) => {
  if (url && url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
};

const parseReturnImageUrls = (raw?: OrderCustomer['returnImageUrls']): string[] => {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
      }
    } catch (error: unknown) {
      void error;
      return raw.split(',').map((item) => item.trim()).filter(Boolean);
    }
  }
  return [];
};

export type OrderTrackingTranslate = (key: string, params?: Record<string, string | number>) => string;

export type OrderTrackingPanelsProps = {
t: OrderTrackingTranslate;
  language: string;
  navigate: NavigateFunction;
  form: FormInstance;
  formatMoney: (value?: number | null) => string;
  formatOrderStatusLabel: (status?: string) => string;
  getOrderStatusColor: (status?: string) => string;
  orderTrackingItemName: (item: Pick<OrderItemCustomer, 'productId' | 'productName'>) => string;
  loading: boolean;
  paying: boolean;
  canceling: boolean;
  confirmingReceipt: boolean;
  reordering?: boolean;
  reorderSummary?: OrderReorderResponse | null;
  reorderPreview?: OrderReorderPreviewResponse | null;
  onConfirmReorderPreview?: () => void;
  onCloseReorderSummary?: () => void;
  returning: boolean;
  cancelingReturn?: boolean;
  cancelReturnConfirmOpen?: boolean;
  setCancelReturnConfirmOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  cancelReturnRequest?: () => void;
  orderTimeline?: OrderMilestoneEvent[];
  returnShipping: boolean;
  order: OrderCustomer | null;
  items: OrderItemCustomer[];
  lookupError: string;
  detailsRestricted: boolean;
  canShowFullTrackingDetails: boolean;
  canOperateTrackedOrder: boolean;
  canUseGuestActions: boolean;
  canUseSignedInActions: boolean;
  trackedEmail: string;
  guestAccessToken?: string;
  trackingStep: number;
  nextAction: { title: string; text: string; tone: string } | null;
  assurancePlan: {
    itemCount: number;
    title: string;
    text: string;
    primaryLabel: string;
    primaryAction: () => void;
  } | null;
  paymentReturnStatus: string;
  paymentReturnEmailGateVisible: boolean;
  paymentReturnEmailInputRef: React.Ref<HTMLInputElement>;
  prefillNoticeVisible: boolean;
  setPrefillNoticeVisible: React.Dispatch<React.SetStateAction<boolean>>;
  dateLocale: string;
  trackActionLabel: (action: string) => string;
  trackedOrderLabel: string;
  returnRequestOpen: boolean;
  setReturnRequestOpen: React.Dispatch<React.SetStateAction<boolean>>;
  returnShipmentOpen: boolean;
  setReturnShipmentOpen: React.Dispatch<React.SetStateAction<boolean>>;
  invoiceModalOpen?: boolean;
  setInvoiceModalOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  loadOrderReceipt?: (signal: AbortSignal) => Promise<OrderReceiptResponse | null | undefined>;
  returnWindowDays?: number;
  returnReason: string;
  setReturnReason: React.Dispatch<React.SetStateAction<string>>;
  returnTrackingNumber: string;
  setReturnTrackingNumber: React.Dispatch<React.SetStateAction<string>>;
  returnReasonInputLabel: string;
  returnTrackingInputLabel: string;
  returnRequestActionLabel: string;
  returnShipmentActionLabel: string;
  rollbackConfirmOpen: boolean;
  setRollbackConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>;
  receiptConfirmOpen: boolean;
  setReceiptConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onFinish: (values: { orderNo: string; email: string }) => void;
  continuePayment: () => void;
  cancelPendingPayment: () => void;
  handleRollbackConfirm: () => void;
  confirmReceipt: () => void;
  confirmReceiptWithReview: () => void;
  submitReturnRequest: () => void;
  submitReturnTracking: () => void;
  returnImageUrls?: string[];
  uploadingReturnImage?: boolean;
  handleUploadReturnImage?: (file: File) => Promise<typeof ShopUpload.LIST_IGNORE | false>;
  handleRemoveReturnImage?: (url: string) => void;
  selectedReturnQuantities?: Record<number, number>;
  setSelectedReturnQuantities?: React.Dispatch<React.SetStateAction<Record<number, number>>>;
  returnPreview?: ReturnPreviewResponse | null;
  returnPreviewLoading?: boolean;
  returnPreviewUnavailable?: boolean;
  cancelPreShipmentOpen?: boolean;
  setCancelPreShipmentOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  cancelPreShipmentReason?: string;
  setCancelPreShipmentReason?: React.Dispatch<React.SetStateAction<string>>;
  cancelPreShipmentManualHint?: boolean;
  cancelingPreShipment?: boolean;
  openPreShipmentCancelModal?: () => void;
  handleConfirmPreShipmentCancel?: () => void;
  editShippingOpen?: boolean;
  setEditShippingOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  editShippingAddress?: string;
  setEditShippingAddress?: React.Dispatch<React.SetStateAction<string>>;
  editRecipientName?: string;
  setEditRecipientName?: React.Dispatch<React.SetStateAction<string>>;
  editRecipientPhone?: string;
  setEditRecipientPhone?: React.Dispatch<React.SetStateAction<string>>;
  editCustomerNote?: string;
  setEditCustomerNote?: React.Dispatch<React.SetStateAction<string>>;
  savingShippingAddress?: boolean;
  openEditShippingModal?: () => void;
  handleSaveShippingAddress?: () => void;
  syncingPayment?: boolean;
  handleSyncOrderPayment?: () => void;
  paymentMethodOptions?: PaymentMethodOption[];
  pendingPaymentMethod?: string;
  setPendingPaymentMethod?: React.Dispatch<React.SetStateAction<string>>;
  switchingPaymentMethod?: boolean;
  handleSwitchPaymentMethod?: () => void | Promise<void>;
  handleSaveTaxInvoice?: (payload: OrderInvoicePayload) => Promise<OrderCustomer | void> | void;
  restoreTrackedItemsToCart: () => void;
  onReorderTrackedItems?: () => void;
  signInForOrder: () => void;
  supportOpen: () => void;
};

/** Lookup form, payment-return recovery, journey, summary, items, logistics. */
export const OrderTrackingMainPanels: React.FC<OrderTrackingPanelsProps> = ({
  t,
  language,
  navigate,
  form,
  formatMoney,
  formatOrderStatusLabel,
  getOrderStatusColor,
  orderTrackingItemName,
  loading,
  paying,
  canceling,
  confirmingReceipt,
  reordering,
  reorderSummary = null,
  reorderPreview = null,
  onConfirmReorderPreview,
  onCloseReorderSummary,
  returning,
  cancelingReturn = false,
  cancelReturnConfirmOpen = false,
  setCancelReturnConfirmOpen,
  cancelReturnRequest,
  orderTimeline = [],
  returnShipping,
  order,
  items,
  lookupError,
  detailsRestricted,
  canShowFullTrackingDetails,
  canOperateTrackedOrder,
  canUseGuestActions,
  canUseSignedInActions,
  trackedEmail,
  guestAccessToken = '',
  trackingStep,
  nextAction,
  assurancePlan,
  paymentReturnStatus,
  paymentReturnEmailGateVisible,
  paymentReturnEmailInputRef,
  prefillNoticeVisible,
  setPrefillNoticeVisible,
  dateLocale,
  trackActionLabel,
  trackedOrderLabel,
  returnRequestOpen,
  setReturnRequestOpen,
  returnShipmentOpen,
  setReturnShipmentOpen,
  invoiceModalOpen,
  setInvoiceModalOpen,
  loadOrderReceipt,
  returnReason,
  setReturnReason,
  returnTrackingNumber,
  setReturnTrackingNumber,
  returnReasonInputLabel,
  returnTrackingInputLabel,
  returnRequestActionLabel,
  returnShipmentActionLabel,
  rollbackConfirmOpen,
  setRollbackConfirmOpen,
  receiptConfirmOpen,
  setReceiptConfirmOpen,
  onFinish,
  continuePayment,
  cancelPendingPayment,
  handleRollbackConfirm,
  confirmReceipt,
  confirmReceiptWithReview,
  submitReturnRequest,
  submitReturnTracking,
  openPreShipmentCancelModal,
  openEditShippingModal,
  syncingPayment = false,
  handleSyncOrderPayment,
  paymentMethodOptions,
  pendingPaymentMethod = '',
  setPendingPaymentMethod,
  switchingPaymentMethod = false,
  handleSwitchPaymentMethod,
  restoreTrackedItemsToCart,
  onReorderTrackedItems,
  signInForOrder,
  supportOpen
}) => {
  const { copiedKey, copyValue } = useTransientCopy();
  const isDeliveredOrder = order?.status === 'COMPLETED' || order?.status === 'DELIVERED';
  const canReviewTrackedOrder = Boolean(canUseSignedInActions && !detailsRestricted && isDeliveredOrder);
  const firstReviewableItem = canReviewTrackedOrder
    ? (items.find((item) => Number(item.productId) > 0) ?? null)
    : null;
  return (
  <>
      <ShopBreadcrumb
        ariaLabel={t('pages.orderTracking.title')}
        items={[
          { key: 'home', label: t('nav.ariaHome'), path: '/' },
          { key: 'orderTracking', label: t('pages.orderTracking.title') },
        ]}
      />
      <h1 className="order-tracking-page__title">{t('pages.orderTracking.title')}</h1>
      {paymentReturnStatus === 'success' ? (
        <ShopAlert
          className="order-tracking-page__paymentReturn"
          data-order-tracking-payment-return="success"
          type={order && order.status === 'PENDING_PAYMENT' ? 'info' : 'success'}
          showIcon
          role="alert"
          aria-live="assertive"
          message={order && order.status === 'PENDING_PAYMENT'
            ? t('pages.profile.paymentReturnPending')
            : t('pages.checkout.paidTitle')}
          description={order && order.status === 'PENDING_PAYMENT'
            ? t('pages.profile.paymentReturnPending')
            : t('pages.checkout.paymentRecoveryNextPaid')}
        />
      ) : paymentReturnStatus === 'cancelled' || paymentReturnStatus === 'canceled' ? (
        <ShopAlert
          className="order-tracking-page__paymentReturn"
          data-order-tracking-payment-return="cancelled"
          type="warning"
          showIcon
          role="alert"
          aria-live="assertive"
          message={t('pages.checkout.paymentRecoveryPending')}
          description={order
            ? t('pages.checkout.paymentRecoveryNextRetry')
            : t('pages.orderTracking.paymentReturnLookupHint')}
          action={(
            <div className="order-tracking-page__paymentReturnActions" data-order-tracking-payment-return-recovery="true">
              {order && order.status === 'PENDING_PAYMENT' && canOperateTrackedOrder ? (
                <ShopButton
                  size="small"
                  type="primary"
                  icon={<ShopIcon path={SI.creditCard} />}
                  loading={paying}
                  aria-label={trackActionLabel(t('pages.profile.continuePay'))}
                  title={trackActionLabel(t('pages.profile.continuePay'))}
                  onClick={continuePayment}
                >
                  {t('pages.profile.continuePay')}
                </ShopButton>
              ) : null}
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.shopping} />}
                aria-label={trackActionLabel(t('pages.orderTracking.shopAgain'))}
                title={trackActionLabel(t('pages.orderTracking.shopAgain'))}
                onClick={() => navigate('/products')}
              >
                {t('pages.orderTracking.shopAgain')}
              </ShopButton>
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.gift} />}
                aria-label={trackActionLabel(t('pages.orderTracking.emptyCoupons'))}
                title={trackActionLabel(t('pages.orderTracking.emptyCoupons'))}
                onClick={() => navigate('/coupons')}
              >
                {t('pages.orderTracking.emptyCoupons')}
              </ShopButton>
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.support} />}
                aria-label={trackActionLabel(t('pages.profile.contactSupport'))}
                title={trackActionLabel(t('pages.profile.contactSupport'))}
                onClick={supportOpen}
              >
                {t('pages.profile.contactSupport')}
              </ShopButton>
            </div>
          )}
        />
      ) : paymentReturnStatus === 'failed' ? (
        <ShopAlert
          className="order-tracking-page__paymentReturn"
          data-order-tracking-payment-return="failed"
          type="error"
          showIcon
          role="alert"
          aria-live="assertive"
          message={t('pages.orderTracking.paymentFailedTitle')}
          description={order
            ? t('pages.orderTracking.paymentFailedText')
            : t('pages.orderTracking.paymentReturnLookupHint')}
          action={(
            <div className="order-tracking-page__paymentReturnActions" data-order-tracking-payment-return-recovery="true">
              {order && order.status === 'PENDING_PAYMENT' && canOperateTrackedOrder ? (
                <ShopButton
                  size="small"
                  type="primary"
                  icon={<ShopIcon path={SI.creditCard} />}
                  loading={paying}
                  aria-label={trackActionLabel(t('pages.profile.continuePay'))}
                  title={trackActionLabel(t('pages.profile.continuePay'))}
                  onClick={continuePayment}
                >
                  {t('pages.profile.continuePay')}
                </ShopButton>
              ) : null}
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.shopping} />}
                aria-label={trackActionLabel(t('pages.orderTracking.shopAgain'))}
                title={trackActionLabel(t('pages.orderTracking.shopAgain'))}
                onClick={() => navigate('/products')}
              >
                {t('pages.orderTracking.shopAgain')}
              </ShopButton>
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.gift} />}
                aria-label={trackActionLabel(t('pages.orderTracking.emptyCoupons'))}
                title={trackActionLabel(t('pages.orderTracking.emptyCoupons'))}
                onClick={() => navigate('/coupons')}
              >
                {t('pages.orderTracking.emptyCoupons')}
              </ShopButton>
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.support} />}
                aria-label={trackActionLabel(t('pages.profile.contactSupport'))}
                title={trackActionLabel(t('pages.profile.contactSupport'))}
                onClick={supportOpen}
              >
                {t('pages.profile.contactSupport')}
              </ShopButton>
            </div>
          )}
        />
      ) : null}
      <section
        className={order ? 'order-tracking-page__lookupCard order-tracking-page__lookupCard--loaded' : 'order-tracking-page__lookupCard'}
        data-order-tracking-lookup-compact={order ? 'true' : 'false'}
        aria-label={t('pages.orderTracking.title')}
      >
        <div className="order-tracking-page__lookupHeader">
          <span className="order-tracking-page__lookupIcon"><ShopIcon path={SI.search} /></span>
          <span>
            <span className="order-tracking-page__text order-tracking-page__text--strong">{t('pages.orderTracking.title')}</span>
            <span className="order-tracking-page__text order-tracking-page__text--secondary">{t('pages.orderTracking.empty')}</span>
          </span>
        </div>
        {paymentReturnEmailGateVisible ? (
          <ShopAlert
            className="order-tracking-page__paymentReturnEmailGate"
            data-order-tracking-payment-return-email-gate="true"
            type="info"
            showIcon
            role="status"
            message={t('pages.orderTracking.paymentReturnEmailRequiredTitle')}
            description={t('pages.orderTracking.paymentReturnEmailRequiredText')}
          />
        ) : null}
        {prefillNoticeVisible ? (
          <ShopAlert
            className="order-tracking-page__prefillNotice"
            type="info"
            showIcon
            message={t('pages.orderTracking.prefillNotice')}
          />
        ) : null}
        <Form
          form={form}
          className="order-tracking-page__lookupForm"
          layout="vertical"
          requiredMark
          validateTrigger={['onChange', 'onBlur']}
          onFinish={onFinish}
          onFinishFailed={() => {
            focusFirstFormError({ rootSelector: '.order-tracking-page__lookupCard' });
          }}
          onValuesChange={() => setPrefillNoticeVisible(false)}
        >
          <Form.Item name="orderNo" label={t('pages.orderTracking.orderNo')} rules={[{ required: true, message: t('pages.orderTracking.orderNoRequired') }]}>
            <ShopInput
              placeholder={t('pages.orderTracking.orderNoPlaceholder')}
              autoComplete="on"
              inputMode="text"
              enterKeyHint="search"
              maxLength={80}
              aria-label={t('pages.orderTracking.orderNo')}
              title={t('pages.orderTracking.orderNo')}
            />
          </Form.Item>
          <Form.Item name="email" label={t('pages.orderTracking.email')} rules={[{ required: true, message: t('pages.orderTracking.emailRequired') }, { type: 'email', message: t('pages.auth.emailInvalid') }]}>
            <ShopInput
              ref={paymentReturnEmailInputRef}
              className={paymentReturnEmailGateVisible ? 'order-tracking-page__emailInput--gate' : undefined}
              placeholder={t('pages.orderTracking.emailPlaceholder')}
              autoComplete="email"
              inputMode="email"
              maxLength={120}
              aria-label={t('pages.orderTracking.email')}
              title={t('pages.orderTracking.email')}
            />
          </Form.Item>
          <ShopButton className="order-tracking-page__lookupButton" type="primary" htmlType="submit" loading={loading} icon={<ShopIcon path={SI.search} />} block>
            {t('pages.orderTracking.search')}
          </ShopButton>
        </Form>
      </section>

      {!order ? (
        <section className="order-tracking-page__emptyState">
          {lookupError ? (
            <div data-order-tracking-lookup-recovery="true">
              <PageError
                className="order-tracking-page__lookupErrorState"
                title={lookupError}
                description={t('pages.orderTracking.empty')}
                actions={[
                  {
                    key: 'retry',
                    label: t('pages.orderTracking.search'),
                    onClick: () => { void form.submit(); },
                    type: 'primary',
                  },
                  {
                    key: 'shop',
                    label: t('pages.orderTracking.shopAgain'),
                    onClick: () => navigate('/products'),
                    type: 'default',
                  },
                  {
                    key: 'coupons',
                    label: t('pages.orderTracking.emptyCoupons'),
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
          ) : (
            <PageEmpty
              className="order-tracking-page__emptyPanel"
              description={(
                <div className="order-tracking-page__emptyCopy">
                  <div>{t('pages.orderTracking.empty')}</div>
                  <div className="order-tracking-page__emptyHint">{t('pages.orderTracking.emptyHint')}</div>
                </div>
              )}
              actions={[
                {
                  key: 'shop',
                  label: t('pages.orderTracking.shopAgain'),
                  onClick: () => navigate('/products'),
                },
                {
                  key: 'coupons',
                  label: t('pages.orderTracking.emptyCoupons'),
                  onClick: () => navigate('/coupons'),
                  type: 'default',
                },
                {
                  key: 'orders',
                  label: t('pages.orderTracking.emptyProfileOrders'),
                  onClick: () => navigate('/profile?tab=orders'),
                  type: 'default',
                },
                {
                  key: 'support',
                  label: t('pages.profile.contactSupport'),
                  onClick: supportOpen,
                  icon: <ShopIcon path={SI.support} />,
                  type: 'default',
                },
              ]}
            />
          )}
        </section>
      ) : (
        <div className="order-tracking-page__stack">
          <section className="order-tracking-page__journey" aria-label={t('pages.orderTracking.journeyTitle')}>
            <div className="order-tracking-page__journeyCopy">
              <span className="order-tracking-page__text order-tracking-page__eyebrow">{t('pages.orderTracking.journeyEyebrow')}</span>
              <h2 className="order-tracking-page__title">{t('pages.orderTracking.journeyTitle')}</h2>
              <span className="order-tracking-page__text order-tracking-page__text--secondary">
                {detailsRestricted
                  ? t('pages.orderTracking.accountDetailsText')
                  : order.trackingNumber
                  ? t('pages.orderTracking.journeyWithTracking', { number: order.trackingNumber })
                  : t('pages.orderTracking.journeyNoTracking')}
              </span>
            </div>
            <div className="order-tracking-page__steps" role="list">
              {[
                { step: 0, label: t('pages.orderTracking.stepPaid'), icon: <ShopIcon path={SI.checkCircle} /> },
                { step: 1, label: t('pages.orderTracking.stepPreparing'), icon: <ShopIcon path={SI.clock} /> },
                { step: 2, label: t('pages.orderTracking.stepInTransit'), icon: <ShopIcon path={SI.truck} /> },
                { step: 3, label: t('pages.orderTracking.stepDelivered'), icon: <ShopIcon path={SI.checkCircle} /> },
              ].map((item) => (
                <div
                  key={item.step}
                  className={`order-tracking-page__step ${trackingStep >= item.step ? 'is-active' : ''}`}
                  role="listitem"
                  aria-current={trackingStep === item.step ? 'step' : undefined}
                  aria-label={item.label}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </section>
          {nextAction ? (
            <section className={`order-tracking-page__nextAction order-tracking-page__nextAction--${nextAction.tone}`}>
              <div>
                <span className="order-tracking-page__text order-tracking-page__text--strong">{nextAction.title}</span>
                <span className="order-tracking-page__text order-tracking-page__text--secondary">{nextAction.text}</span>
              </div>
              {!canOperateTrackedOrder ? (
                <div className="order-tracking-page__nextActionButtons">
                  <ShopButton type="primary" aria-label={trackActionLabel(t('common.login'))} title={trackActionLabel(t('common.login'))} onClick={signInForOrder}>
                    {t('common.login')}
                  </ShopButton>
                  <ShopButton icon={<ShopIcon path={SI.support} />} aria-label={trackActionLabel(t('pages.profile.contactSupport'))} title={trackActionLabel(t('pages.profile.contactSupport'))} onClick={supportOpen}>
                    {t('pages.profile.contactSupport')}
                  </ShopButton>
                </div>
              ) : order.status === 'PENDING_PAYMENT' ? (
                <div className="order-tracking-page__nextActionButtons">
                  <ShopButton type="primary" icon={<ShopIcon path={SI.creditCard} />} loading={paying} aria-label={trackActionLabel(t('pages.profile.continuePay'))} title={trackActionLabel(t('pages.profile.continuePay'))} onClick={continuePayment}>
                    {t('pages.profile.continuePay')}
                  </ShopButton>
                  <ShopButton
                    aria-label={trackActionLabel(t('pages.paymentInstructions.title'))}
                    title={trackActionLabel(t('pages.paymentInstructions.title'))}
                    onClick={() => {
                      navigate(`/payment/${encodeURIComponent(String(order.orderNo || order.id))}`);
                    }}
                  >
                    {t('pages.paymentInstructions.title')}
                  </ShopButton>
                  {handleSyncOrderPayment ? (
                    <ShopButton
                      icon={<ShopIcon path={SI.reload} />}
                      loading={syncingPayment}
                      data-order-tracking-sync-payment="true"
                      aria-label={trackActionLabel(t('pages.orderTracking.syncPaymentStatus'))}
                      title={trackActionLabel(t('pages.orderTracking.syncPaymentStatus'))}
                      onClick={handleSyncOrderPayment}
                    >
                      {t('pages.orderTracking.syncPaymentStatus')}
                    </ShopButton>
                  ) : null}
                  {openEditShippingModal ? (
                    <ShopButton
                      data-order-tracking-edit-address="true"
                      aria-label={trackActionLabel(t('pages.orderTracking.editShippingAddress'))}
                      title={trackActionLabel(t('pages.orderTracking.editShippingAddress'))}
                      onClick={openEditShippingModal}
                    >
                      {t('pages.orderTracking.editShippingAddress')}
                    </ShopButton>
                  ) : null}
                  <ShopButton danger icon={<ShopIcon path={SI.rollback} />} loading={canceling} aria-label={trackActionLabel(t('pages.profile.cancelOrder'))} title={trackActionLabel(t('pages.profile.cancelOrder'))} onClick={cancelPendingPayment}>
                    {t('pages.profile.cancelOrder')}
                  </ShopButton>
                  <ShopButton icon={<ShopIcon path={SI.support} />} aria-label={trackActionLabel(t('pages.profile.contactSupport'))} title={trackActionLabel(t('pages.profile.contactSupport'))} onClick={supportOpen}>
                    {t('pages.profile.contactSupport')}
                  </ShopButton>
                </div>
              ) : (
                <div className="order-tracking-page__nextActionButtons">
                  {order.status === 'PENDING_SHIPMENT' && openEditShippingModal ? (
                    <ShopButton
                      data-order-tracking-edit-address="true"
                      aria-label={trackActionLabel(t('pages.orderTracking.editShippingAddress'))}
                      title={trackActionLabel(t('pages.orderTracking.editShippingAddress'))}
                      onClick={openEditShippingModal}
                    >
                      {t('pages.orderTracking.editShippingAddress')}
                    </ShopButton>
                  ) : null}
                  {order.status === 'PENDING_SHIPMENT' && openPreShipmentCancelModal ? (
                    <ShopButton
                      danger
                      icon={<ShopIcon path={SI.rollback} />}
                      data-order-tracking-cancel-preshipment="true"
                      aria-label={trackActionLabel(t('pages.orderTracking.cancelPreShipment'))}
                      title={trackActionLabel(t('pages.orderTracking.cancelPreShipment'))}
                      onClick={openPreShipmentCancelModal}
                    >
                      {t('pages.orderTracking.cancelPreShipment')}
                    </ShopButton>
                  ) : null}
                  {order.status === 'SHIPPED' ? (
                    <ShopButton type="primary" icon={<ShopIcon path={SI.checkCircle} />} loading={confirmingReceipt} aria-label={trackActionLabel(t('pages.profile.confirmReceipt'))} title={trackActionLabel(t('pages.profile.confirmReceipt'))} onClick={confirmReceiptWithReview}>
                      {t('pages.profile.confirmReceipt')}
                    </ShopButton>
                  ) : null}
                  {firstReviewableItem ? (
                    <ShopButton
                      type="primary"
                      icon={<ShopIcon path={SI.star} />}
                      data-order-tracking-write-review="true"
                      aria-label={trackActionLabel(t('pages.orderTracking.writeReviewCta'))}
                      title={trackActionLabel(t('pages.orderTracking.writeReviewCta'))}
                      onClick={() => navigate(`/products/${firstReviewableItem.productId}#reviews`)}
                    >
                      {t('pages.orderTracking.writeReviewCta')}
                    </ShopButton>
                  ) : null}
                  {order.returnable ? (
                    <ShopButton icon={<ShopIcon path={SI.rollback} />} loading={returning} aria-label={returnRequestActionLabel} title={returnRequestActionLabel} onClick={() => { setReturnReason(order.returnReason || ''); setReturnRequestOpen(true); }}>
                      {t('pages.profile.returnOrder')}
                    </ShopButton>
                  ) : null}
                  {order.status === 'RETURN_REQUESTED' && cancelReturnRequest && setCancelReturnConfirmOpen ? (
                    <ShopButton
                      danger
                      icon={<ShopIcon path={SI.close} />}
                      loading={cancelingReturn}
                      data-order-tracking-withdraw-return="true"
                      aria-label={trackActionLabel(t('pages.orderTracking.withdrawReturn'))}
                      title={trackActionLabel(t('pages.orderTracking.withdrawReturn'))}
                      onClick={() => setCancelReturnConfirmOpen(true)}
                    >
                      {t('pages.orderTracking.withdrawReturn')}
                    </ShopButton>
                  ) : null}
                  {order.status === 'RETURN_APPROVED' ? (
                    <ShopButton type="primary" icon={<ShopIcon path={SI.truck} />} loading={returnShipping} aria-label={returnShipmentActionLabel} title={returnShipmentActionLabel} onClick={() => { setReturnTrackingNumber(order.returnTrackingNumber || ''); setReturnShipmentOpen(true); }}>
                      {t('pages.orderTracking.submitReturnTracking')}
                    </ShopButton>
                  ) : null}
                  <ShopButton icon={<ShopIcon path={SI.support} />} aria-label={trackActionLabel(t('pages.profile.contactSupport'))} title={trackActionLabel(t('pages.profile.contactSupport'))} onClick={supportOpen}>
                    {t('pages.profile.contactSupport')}
                  </ShopButton>
                </div>
              )}
            </section>
          ) : null}
          {detailsRestricted ? (
            <ShopAlert
              type="info"
              showIcon
              className="order-tracking-page__restrictedNotice"
              message={t('pages.orderTracking.accountDetailsTitle')}
              description={t('pages.orderTracking.accountDetailsText')}
              action={(
                <ShopButton type="primary" size="small" aria-label={trackActionLabel(t('common.login'))} title={trackActionLabel(t('common.login'))} onClick={signInForOrder}>
                  {t('common.login')}
                </ShopButton>
              )}
            />
          ) : null}
          <div className={canShowFullTrackingDetails ? 'order-tracking-page__detailsGrid' : 'order-tracking-page__detailsGrid order-tracking-page__detailsGrid--single'}>
          <section className="order-tracking-page__summaryCard" aria-label={t('pages.orderTracking.summary')}>
            <dl className="order-tracking-page__descList">
              <div className="order-tracking-page__descRow">
                <dt className="order-tracking-page__descLabel">{t('pages.orderTracking.orderNo')}</dt>
                <dd className="order-tracking-page__descValue order-tracking-page__descValue--withCopy">
                  <span className="order-tracking-page__descText">{order.orderNo || order.id}</span>
                  <InlineCopyButton
                    copied={copiedKey === 'orderNo'}
                    label={t('pages.orderTracking.copyOrderNo')}
                    copiedLabel={t('pages.orderTracking.copiedBadge')}
                    className="order-tracking-page__copyBtn"
                    dataTestAttr="order-tracking-order-no"
                    onClick={() => void copyValue({
                      key: 'orderNo',
                      value: String(order.orderNo || order.id),
                      successMessage: t('pages.orderTracking.orderNoCopied'),
                      errorMessage: t('pages.orderTracking.copyOrderNoFailed'),
                    })}
                  />
                </dd>
              </div>
              {canShowFullTrackingDetails ? (
                <>
                  <div className="order-tracking-page__descRow">
                    <dt className="order-tracking-page__descLabel">{t('common.status')}</dt>
                    <dd className="order-tracking-page__descValue">
                      <ShopTag color={getOrderStatusColor(order.status)}>{formatOrderStatusLabel(order.status)}</ShopTag>
                    </dd>
                  </div>
                  <div className="order-tracking-page__descRow">
                    <dt className="order-tracking-page__descLabel">{t('common.amount')}</dt>
                    <dd className="order-tracking-page__descValue">
                      <span className="order-tracking-page__text order-tracking-page__text--strong order-tracking-page__amount commerce-money">{formatMoney(order.totalAmount)}</span>
                    </dd>
                  </div>
                  {order.originalAmount && order.originalAmount > 0 ? (
                    <div className="order-tracking-page__descRow">
                      <dt className="order-tracking-page__descLabel">{t('common.subtotal')}</dt>
                      <dd className="order-tracking-page__descValue">
                        <span className="commerce-money">{formatMoney(order.originalAmount)}</span>
                      </dd>
                    </div>
                  ) : null}
                  {order.shippingFee !== undefined && order.shippingFee !== null ? (
                    <div className="order-tracking-page__descRow">
                      <dt className="order-tracking-page__descLabel">{t('pages.checkout.shippingFee')}</dt>
                      <dd className="order-tracking-page__descValue">
                        <span className="commerce-money">{formatMoney(order.shippingFee)}</span>
                      </dd>
                    </div>
                  ) : null}
                  {order.discountAmount && order.discountAmount > 0 ? (
                    <div className="order-tracking-page__descRow">
                      <dt className="order-tracking-page__descLabel">{t('pages.checkout.coupon')}</dt>
                      <dd className="order-tracking-page__descValue">
                        {order.couponName ? `${order.couponName} / ` : ''}<span className="commerce-money">-{formatMoney(order.discountAmount)}</span>
                      </dd>
                    </div>
                  ) : null}
                  <div className="order-tracking-page__descRow">
                    <dt className="order-tracking-page__descLabel">{t('pages.checkout.paymentMethod')}</dt>
                    <dd className="order-tracking-page__descValue">
                      <span>{order.paymentMethod ? paymentMethodLabel(order.paymentMethod, t) : '-'}</span>
                      {order.status === 'PENDING_PAYMENT'
                        && canOperateTrackedOrder
                        && paymentMethodOptions
                        && paymentMethodOptions.length > 0
                        && setPendingPaymentMethod
                        && handleSwitchPaymentMethod ? (
                        <div className="order-tracking-page__paymentSwitch" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                          <ShopSelect
                            size="small"
                            value={pendingPaymentMethod || order.paymentMethod || ''}
                            options={paymentMethodOptions}
                            onChange={(value) => setPendingPaymentMethod(value || '')}
                            disabled={switchingPaymentMethod || paying}
                            ariaLabel={trackActionLabel(t('pages.checkout.paymentMethod'))}
                            title={trackActionLabel(t('pages.checkout.paymentMethod'))}
                          />
                          <ShopButton
                            size="small"
                            loading={switchingPaymentMethod}
                            disabled={paying || !pendingPaymentMethod || pendingPaymentMethod === String(order.paymentMethod || '').trim().toUpperCase()}
                            data-order-tracking-switch-payment-method="true"
                            aria-label={trackActionLabel(t('pages.orderTracking.switchPaymentMethod'))}
                            title={trackActionLabel(t('pages.orderTracking.switchPaymentMethod'))}
                            onClick={() => handleSwitchPaymentMethod()}
                          >
                            {t('pages.orderTracking.switchPaymentMethod')}
                          </ShopButton>
                        </div>
                      ) : null}
                    </dd>
                  </div>
                  <div className="order-tracking-page__descRow">
                    <dt className="order-tracking-page__descLabel">{t('pages.checkout.address')}</dt>
                    <dd className="order-tracking-page__descValue">{order.shippingAddress || '-'}</dd>
                  </div>
                  {order.customerNote && order.customerNote.trim() ? (
                    <div className="order-tracking-page__descRow" data-order-tracking-customer-note="true">
                      <dt className="order-tracking-page__descLabel">{t('pages.profile.customerNote')}</dt>
                      <dd className="order-tracking-page__descValue">{order.customerNote.trim()}</dd>
                    </div>
                  ) : null}
                </>
              ) : null}
              {canShowFullTrackingDetails ? (
                <>
                  <div className="order-tracking-page__descRow">
                    <dt className="order-tracking-page__descLabel">{t('pages.orderTracking.createdAt')}</dt>
                    <dd className="order-tracking-page__descValue">
                      {order.createdAt ? new Date(order.createdAt).toLocaleString(dateLocale) : '-'}
                    </dd>
                  </div>
                  <div className="order-tracking-page__descRow">
                    <dt className="order-tracking-page__descLabel">{t('pages.orderTracking.trackingNumber')}</dt>
                    <dd className="order-tracking-page__descValue order-tracking-page__descValue--withCopy">
                      <span className="order-tracking-page__descText">
                        {order.trackingNumber || t('pages.orderTracking.notShipped')}
                      </span>
                      {order.trackingNumber ? (
                        <InlineCopyButton
                          copied={copiedKey === 'trackingNumber'}
                          label={t('pages.orderTracking.copyTrackingNumber')}
                          copiedLabel={t('pages.orderTracking.copiedBadge')}
                          className="order-tracking-page__copyBtn"
                          dataTestAttr="order-tracking-tracking-no"
                          onClick={() => void copyValue({
                            key: 'trackingNumber',
                            value: order.trackingNumber,
                            successMessage: t('pages.orderTracking.trackingNumberCopied'),
                            errorMessage: t('pages.orderTracking.copyTrackingFailed'),
                          })}
                        />
                      ) : null}
                    </dd>
                  </div>
                </>
              ) : null}
              {canShowFullTrackingDetails && order.trackingCarrierName ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.orderTracking.carrier')}</dt>
                  <dd className="order-tracking-page__descValue">{order.trackingCarrierName}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnDeadline ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.returnDeadline')}</dt>
                  <dd className="order-tracking-page__descValue">{new Date(order.returnDeadline).toLocaleString(dateLocale)}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnReason ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.returnReason')}</dt>
                  <dd className="order-tracking-page__descValue">{order.returnReason}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnTrackingNumber ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.returnTracking')}</dt>
                  <dd className="order-tracking-page__descValue">{order.returnTrackingNumber}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnRequestedAt ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.returnRequestedAt')}</dt>
                  <dd className="order-tracking-page__descValue">{new Date(order.returnRequestedAt).toLocaleString(dateLocale)}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnApprovedAt ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.returnApprovedAt')}</dt>
                  <dd className="order-tracking-page__descValue">{new Date(order.returnApprovedAt).toLocaleString(dateLocale)}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnRejectedAt ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.returnRejectedAt')}</dt>
                  <dd className="order-tracking-page__descValue">{new Date(order.returnRejectedAt).toLocaleString(dateLocale)}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnRejectionReason && order.returnRejectionReason.trim() ? (
                <div className="order-tracking-page__descRow" data-order-tracking-rejection-reason="true">
                  <dt className="order-tracking-page__descLabel">{t('pages.orderTracking.returnRejectionReason')}</dt>
                  <dd className="order-tracking-page__descValue">
                    <span className="order-tracking-page__text order-tracking-page__text--danger">{order.returnRejectionReason.trim()}</span>
                  </dd>
                </div>
              ) : null}
              {(() => {
                const persistedReturnEvidenceImages = canShowFullTrackingDetails ? parseReturnImageUrls(order.returnImageUrls) : [];
                if (persistedReturnEvidenceImages.length === 0) return null;
                const guestEvidenceCredentials = canUseGuestActions && order.orderNo
                  ? {
                    email: trackedEmail,
                    orderNo: order.orderNo,
                    ...(guestAccessToken ? { guestAccessToken } : {}),
                  }
                  : undefined;
                return (
                  <div className="order-tracking-page__descRow" data-order-tracking-return-evidence="true">
                    <dt className="order-tracking-page__descLabel">{t('pages.orderTracking.returnEvidencePhotos')}</dt>
                    <dd className="order-tracking-page__descValue">
                      <div className="order-tracking-page__returnEvidenceList">
                        {persistedReturnEvidenceImages.map((url, idx) => (
                          <ReturnEvidenceImage
                            key={`${url}-${idx}`}
                            src={url}
                            alt={`${t('pages.orderTracking.returnEvidencePhotos')} ${idx + 1}`}
                            guestCredentials={guestEvidenceCredentials}
                            className="order-tracking-page__returnEvidenceThumb"
                            size="sm"
                          />
                        ))}
                      </div>
                    </dd>
                  </div>
                );
              })()}
              {canShowFullTrackingDetails && Number(order.refundedAmount || 0) > 0 ? (
                <div className="order-tracking-page__descRow" data-order-tracking-refunded-amount="true">
                  <dt className="order-tracking-page__descLabel">{t('pages.orderTracking.refundedAmountLabel')}</dt>
                  <dd className="order-tracking-page__descValue">
                    <strong className="commerce-money">{formatMoney(order.refundedAmount)}</strong>
                  </dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnShippedAt ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.returnShippedAt')}</dt>
                  <dd className="order-tracking-page__descValue">{new Date(order.returnShippedAt).toLocaleString(dateLocale)}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.returnedAt ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.returnedAt')}</dt>
                  <dd className="order-tracking-page__descValue">{new Date(order.returnedAt).toLocaleString(dateLocale)}</dd>
                </div>
              ) : null}
              {canShowFullTrackingDetails && order.refundedAt ? (
                <div className="order-tracking-page__descRow">
                  <dt className="order-tracking-page__descLabel">{t('pages.profile.refundedAt')}</dt>
                  <dd className="order-tracking-page__descValue">{new Date(order.refundedAt).toLocaleString(dateLocale)}</dd>
                </div>
              ) : null}
            </dl>
            {canShowFullTrackingDetails && !detailsRestricted && setInvoiceModalOpen ? (
              <div
                className="order-tracking-page__summaryActions"
                data-order-tracking-invoice-actions="true"
                style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}
              >
                <ShopButton
                  icon={<ShopIcon path={SI.fileSearch} />}
                  data-order-tracking-print-invoice="true"
                  aria-label={trackActionLabel(t('pages.profile.printReceipt', { defaultValue: 'Print receipt' }))}
                  title={trackActionLabel(t('pages.profile.printReceipt', { defaultValue: 'Print receipt' }))}
                  onClick={() => setInvoiceModalOpen(true)}
                >
                  {t('pages.profile.printReceipt', { defaultValue: 'Print receipt' })}
                </ShopButton>
              </div>
            ) : null}
          </section>

          {canShowFullTrackingDetails ? (
            <div className="order-tracking-page__detailsAside">
              {orderTimeline.length > 0 ? (
                <section
                  className="order-tracking-page__timelineCard"
                  data-order-tracking-timeline="true"
                  aria-label={t('pages.orderTracking.timelineTitle')}
                >
                  <div className="order-tracking-page__timelineHeader">
                    <h2 className="order-tracking-page__title order-tracking-page__timelineTitle">
                      {t('pages.orderTracking.timelineTitle')}
                    </h2>
                  </div>
                  <ol className="order-tracking-page__timelineList">
                    {orderTimeline.map((eventItem, eventIndex) => {
                      const eventCode = String(eventItem.type || eventItem.eventType || 'EVENT').trim();
                      const eventTitle = String(eventItem.title || eventCode).trim();
                      const formattedAt = eventItem.timestamp
                        ? new Date(eventItem.timestamp).toLocaleString(dateLocale)
                        : '';
                      return (
                        <li
                          key={`${eventCode}-${eventIndex}`}
                          className="order-tracking-page__timelineEvent"
                          data-timeline-event-type={eventCode}
                        >
                          <span className="order-tracking-page__timelineDot" aria-hidden="true" />
                          <div className="order-tracking-page__timelineBody">
                            <div className="order-tracking-page__timelineTop">
                              <strong className="order-tracking-page__timelineEventTitle">{eventTitle}</strong>
                              {formattedAt ? (
                                <span className="order-tracking-page__timelineTime">{formattedAt}</span>
                              ) : null}
                            </div>
                            {eventItem.detail ? (
                              <p className="order-tracking-page__timelineDetail">{eventItem.detail}</p>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ) : null}
              <section className="order-tracking-page__itemsCard" aria-label={t('pages.profile.orderItems')}>
                {(!items || items.length === 0) ? (
                      <div className="order-tracking-page__itemsEmpty" data-order-tracking-items-empty="true">
                        <div className="order-tracking-page__itemsEmptyCopy">
                          <div>{t('pages.profile.noOrderItems')}</div>
                          <div className="order-tracking-page__itemsEmptyHint">{t('pages.orderTracking.noOrderItemsHint')}</div>
                        </div>
                        <div className="order-tracking-page__itemsEmptyActions" data-order-tracking-items-empty-actions="true">
                          <ShopButton
                            type="primary"
                            icon={<ShopIcon path={SI.shopping} />}
                            aria-label={t('pages.orderTracking.shopAgain')}
                            title={t('pages.orderTracking.shopAgain')}
                            onClick={() => navigate('/products')}
                          >
                            {t('pages.orderTracking.shopAgain')}
                          </ShopButton>
                          <ShopButton
                            icon={<ShopIcon path={SI.gift} />}
                            aria-label={t('pages.orderTracking.emptyCoupons')}
                            title={t('pages.orderTracking.emptyCoupons')}
                            onClick={() => navigate('/coupons')}
                          >
                            {t('pages.orderTracking.emptyCoupons')}
                          </ShopButton>
                          <ShopButton
                            icon={<ShopIcon path={SI.support} />}
                            aria-label={t('pages.productList.loadRecoverySupport')}
                            title={t('pages.productList.loadRecoverySupport')}
                            onClick={() => dispatchDomEvent('shop:open-support')}
                          >
                            {t('pages.productList.loadRecoverySupport')}
                          </ShopButton>
                        </div>
                      </div>
                ) : (
                  <ul className="order-tracking-page__itemList" role="list">
                    {items.map((item, index) => {
                    const itemName = orderTrackingItemName(item);
                    return (
                      <li key={String(item.id || `${item.productId || 'item'}-${index}`)} className="order-tracking-page__item">
                        <div className="order-tracking-page__itemMeta">
                            <img
                              src={resolveOrderTrackingImage(item.imageUrl)}
                              alt={itemName}
                              className="order-tracking-page__image order-tracking-page__itemAvatar"
                              onError={(event) => {
                                if (event.currentTarget.src !== orderTrackingImageFallback) {
                                  event.currentTarget.src = orderTrackingImageFallback;
                                }
                              }}
                            />
                          <div className="order-tracking-page__itemBody">
                            <span className="order-tracking-page__text order-tracking-page__text--strong order-tracking-page__itemTitle">{itemName}</span>
                            <div className="order-tracking-page__stack">
                              {item.selectedSpecs ? <span className="order-tracking-page__text order-tracking-page__text--secondary">{formatSelectedSpecs(item.selectedSpecs, t, language)}</span> : null}
                              <span className="order-tracking-page__text order-tracking-page__text--secondary order-tracking-page__itemUnit commerce-atomic commerce-price-quantity">
                                <span className="commerce-money">{formatMoney(item.price)}</span>
                                <span className="commerce-quantity">x {item.quantity}</span>
                              </span>
                              {canReviewTrackedOrder && Number(item.productId) > 0 ? (
                                <ShopButton
                                  size="small"
                                  type="link"
                                  icon={<ShopIcon path={SI.star} />}
                                  data-order-tracking-item-review={item.productId}
                                  aria-label={`${t('pages.orderTracking.writeItemReview')}: ${itemName}`}
                                  title={`${t('pages.orderTracking.writeItemReview')}: ${itemName}`}
                                  onClick={() => navigate(`/products/${item.productId}#reviews`)}
                                >
                                  {t('pages.orderTracking.writeItemReview')}
                                </ShopButton>
                              ) : null}
                            </div>
                          </div>
                        </div>
                        <span className="order-tracking-page__text order-tracking-page__text--strong order-tracking-page__itemTotal commerce-money">{formatMoney(item.price * item.quantity)}</span>
                      </li>
                    );
                  })}
                  </ul>
                )}
              </section>

              <section className="order-tracking-page__logisticsCard" aria-label={t('pages.orderTracking.logistics')}>
                {order.trackingNumber ? (
                  <SeventeenTrackWidget
                    trackingNumber={order.trackingNumber}
                    carrierCode={order.trackingCarrierCode}
                    orderId={order.id}
                    guestEmail={canUseGuestActions ? trackedEmail : undefined}
                    orderNo={canUseGuestActions ? order.orderNo : undefined}
                  />
                ) : (
                  <div className="order-tracking-page__notShipped" data-order-tracking-not-shipped="true" role="status">
                    <div className="order-tracking-page__emptyPanel">
                      <div className="order-tracking-page__emptyCopy">
                        <div>{t('pages.orderTracking.notShipped')}</div>
                        <div className="order-tracking-page__emptyHint">{t('pages.orderTracking.notShippedHint')}</div>
                      </div>
                      <div className="order-tracking-page__notShippedActions">
                        <ShopButton
                          type="primary"
                          icon={<ShopIcon path={SI.support} />}
                          aria-label={trackActionLabel(t('pages.profile.contactSupport'))}
                          title={trackActionLabel(t('pages.profile.contactSupport'))}
                          onClick={supportOpen}
                        >
                          {t('pages.profile.contactSupport')}
                        </ShopButton>
                        <ShopButton
                          aria-label={trackActionLabel(t('pages.orderTracking.emptyProfileOrders'))}
                          title={trackActionLabel(t('pages.orderTracking.emptyProfileOrders'))}
                          onClick={() => navigate('/profile?tab=orders')}
                        >
                          {t('pages.orderTracking.emptyProfileOrders')}
                        </ShopButton>
                        <ShopButton
                          aria-label={trackActionLabel(t('pages.orderTracking.shopAgain'))}
                          title={trackActionLabel(t('pages.orderTracking.shopAgain'))}
                          onClick={() => navigate('/products')}
                        >
                          {t('pages.orderTracking.shopAgain')}
                        </ShopButton>
                        <ShopButton
                          aria-label={trackActionLabel(t('pages.orderTracking.emptyCoupons'))}
                          title={trackActionLabel(t('pages.orderTracking.emptyCoupons'))}
                          onClick={() => navigate('/coupons')}
                        >
                          {t('pages.orderTracking.emptyCoupons')}
                        </ShopButton>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
          ) : null}
          </div>
          {assurancePlan ? (
            <section className="order-tracking-page__assurance" aria-label={t('pages.orderTracking.assuranceTitle')}>
              <div>
                <span className="order-tracking-page__text order-tracking-page__eyebrow">{t('pages.orderTracking.assuranceEyebrow')}</span>
                <h2 className="order-tracking-page__title">{assurancePlan.title}</h2>
                <span className="order-tracking-page__text order-tracking-page__text--secondary">{assurancePlan.text}</span>
              </div>
              {!detailsRestricted ? (
                <div className="order-tracking-page__assuranceSignals">
                  <span><ShopIcon path={SI.checkCircle} /> {t('pages.orderTracking.assuranceItems', { count: assurancePlan.itemCount })}</span>
                  <span><ShopIcon path={SI.truck} /> {order.trackingNumber ? t('pages.orderTracking.assuranceTrackingReady') : t('pages.orderTracking.assuranceTrackingPending')}</span>
                  <span><ShopIcon path={SI.support} /> {t('pages.orderTracking.assuranceSupportReady')}</span>
                </div>
              ) : null}
              <div className="order-tracking-page__assuranceActions">
                <ShopButton type="primary" aria-label={trackActionLabel(assurancePlan.primaryLabel)} title={trackActionLabel(assurancePlan.primaryLabel)} onClick={assurancePlan.primaryAction}>
                  {assurancePlan.primaryLabel}
                </ShopButton>
                {(order.status === 'COMPLETED' || order.status === 'DELIVERED') && items.length > 0 && onReorderTrackedItems ? (
                  <ShopButton
                    icon={<ShopIcon path={SI.cart} />}
                    loading={reordering}
                    aria-label={trackActionLabel(t('pages.profile.reorder'))}
                    title={trackActionLabel(t('pages.profile.reorder'))}
                    onClick={onReorderTrackedItems}
                  >
                    {t('pages.profile.reorder')}
                  </ShopButton>
                ) : null}
                {isDeliveredOrder ? (
                  <ShopButton aria-label={trackActionLabel(t('pages.profile.contactSupport'))} title={trackActionLabel(t('pages.profile.contactSupport'))} onClick={supportOpen} icon={<ShopIcon path={SI.support} />}>
                    {t('pages.profile.contactSupport')}
                  </ShopButton>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
      )}

  </>
  );
};

/** Return request/shipment modals and confirm dialogs. */
export const OrderTrackingDialogs: React.FC<OrderTrackingPanelsProps> = ({
  t,
  language,
  navigate,
  form,
  formatMoney,
  formatOrderStatusLabel,
  getOrderStatusColor,
  orderTrackingItemName,
  loading,
  paying,
  canceling,
  confirmingReceipt,
  reordering,
  reorderSummary = null,
  reorderPreview = null,
  onConfirmReorderPreview,
  onCloseReorderSummary,
  returning,
  cancelingReturn = false,
  cancelReturnConfirmOpen = false,
  setCancelReturnConfirmOpen,
  cancelReturnRequest,
  returnShipping,
  order,
  items,
  lookupError,
  detailsRestricted,
  canShowFullTrackingDetails,
  canOperateTrackedOrder,
  canUseGuestActions,
  canUseSignedInActions,
  trackedEmail,
  guestAccessToken = '',
  trackingStep,
  nextAction,
  assurancePlan,
  paymentReturnStatus,
  paymentReturnEmailGateVisible,
  paymentReturnEmailInputRef,
  prefillNoticeVisible,
  setPrefillNoticeVisible,
  dateLocale,
  trackActionLabel,
  trackedOrderLabel,
  returnRequestOpen,
  setReturnRequestOpen,
  returnShipmentOpen,
  setReturnShipmentOpen,
  invoiceModalOpen,
  setInvoiceModalOpen,
  loadOrderReceipt,
  returnWindowDays,
  returnReason,
  setReturnReason,
  returnTrackingNumber,
  setReturnTrackingNumber,
  returnReasonInputLabel,
  returnTrackingInputLabel,
  returnRequestActionLabel,
  returnShipmentActionLabel,
  rollbackConfirmOpen,
  setRollbackConfirmOpen,
  receiptConfirmOpen,
  setReceiptConfirmOpen,
  onFinish,
  continuePayment,
  cancelPendingPayment,
  handleRollbackConfirm,
  confirmReceipt,
  confirmReceiptWithReview,
  submitReturnRequest,
  submitReturnTracking,
  returnImageUrls = [],
  uploadingReturnImage = false,
  handleUploadReturnImage,
  handleRemoveReturnImage,
  selectedReturnQuantities = {},
  setSelectedReturnQuantities,
  returnPreview = null,
  returnPreviewLoading = false,
  returnPreviewUnavailable = false,
  cancelPreShipmentOpen = false,
  setCancelPreShipmentOpen,
  cancelPreShipmentReason = '',
  setCancelPreShipmentReason,
  cancelPreShipmentManualHint = false,
  cancelingPreShipment = false,
  handleConfirmPreShipmentCancel,
  editShippingOpen = false,
  setEditShippingOpen,
  editShippingAddress = '',
  setEditShippingAddress,
  editRecipientName = '',
  setEditRecipientName,
  editRecipientPhone = '',
  setEditRecipientPhone,
  editCustomerNote = '',
  setEditCustomerNote,
  savingShippingAddress = false,
  handleSaveShippingAddress,
  handleSaveTaxInvoice,
  restoreTrackedItemsToCart,
  onReorderTrackedItems,
  signInForOrder,
  supportOpen
}) => {
  const [localPreviewByUrl, setLocalPreviewByUrl] = useState<Record<string, string>>({});
  const [uploadAttemptSeq, setUploadAttemptSeq] = useState(0);
  const localPreviewByUrlRef = useRef<Record<string, string>>({});
  const pendingPreviewUrlsRef = useRef<string[]>([]);
  const knownReturnUrlsRef = useRef<string[]>(returnImageUrls);

  const revokeAllLocalPreviews = useCallback(() => {
    const existing = localPreviewByUrlRef.current;
    Object.values(existing).forEach(revokeObjectUrlSafe);
    localPreviewByUrlRef.current = {};
    pendingPreviewUrlsRef.current.forEach(revokeObjectUrlSafe);
    pendingPreviewUrlsRef.current = [];
    setLocalPreviewByUrl({});
  }, []);

  useEffect(() => {
    if (!returnRequestOpen) {
      revokeAllLocalPreviews();
      knownReturnUrlsRef.current = [];
    }
  }, [returnRequestOpen, revokeAllLocalPreviews]);

  useEffect(() => {
    const previousKnown = new Set(knownReturnUrlsRef.current);
    const activeUrls = new Set(returnImageUrls);
    let changed = false;
    const nextMap: Record<string, string> = { ...localPreviewByUrlRef.current };

    for (const url of returnImageUrls) {
      if (!nextMap[url] && !previousKnown.has(url) && pendingPreviewUrlsRef.current.length > 0) {
        const previewUrl = pendingPreviewUrlsRef.current.shift();
        if (previewUrl) {
          nextMap[url] = previewUrl;
          changed = true;
        }
      }
    }

    for (const url of Object.keys(nextMap)) {
      if (!activeUrls.has(url)) {
        revokeObjectUrlSafe(nextMap[url]);
        delete nextMap[url];
        changed = true;
      }
    }

    if (!uploadingReturnImage && pendingPreviewUrlsRef.current.length > 0) {
      pendingPreviewUrlsRef.current.forEach(revokeObjectUrlSafe);
      pendingPreviewUrlsRef.current = [];
    }

    knownReturnUrlsRef.current = returnImageUrls;
    if (changed) {
      localPreviewByUrlRef.current = nextMap;
      setLocalPreviewByUrl(nextMap);
    }
  }, [returnImageUrls, uploadingReturnImage, uploadAttemptSeq]);

  useEffect(() => () => {
    Object.values(localPreviewByUrlRef.current).forEach(revokeObjectUrlSafe);
    localPreviewByUrlRef.current = {};
    pendingPreviewUrlsRef.current.forEach(revokeObjectUrlSafe);
    pendingPreviewUrlsRef.current = [];
  }, []);

  const handleBeforeUploadReturnImage = async (file: File) => {
    if (!handleUploadReturnImage || uploadingReturnImage || returning) return ShopUpload.LIST_IGNORE;
    let pendingPreviewUrl: string | null = null;
    if (
      returnImageUrls.length < 4
      && file.size <= 5 * 1024 * 1024
      && typeof URL !== 'undefined'
      && typeof URL.createObjectURL === 'function'
    ) {
      pendingPreviewUrl = URL.createObjectURL(file);
      pendingPreviewUrlsRef.current.push(pendingPreviewUrl);
    }
    try {
      return await handleUploadReturnImage(file);
    } catch (error: unknown) {
      if (pendingPreviewUrl) {
        const idx = pendingPreviewUrlsRef.current.indexOf(pendingPreviewUrl);
        if (idx >= 0) pendingPreviewUrlsRef.current.splice(idx, 1);
        revokeObjectUrlSafe(pendingPreviewUrl);
      }
      throw error;
    } finally {
      setUploadAttemptSeq((seq) => seq + 1);
    }
  };

  const handleRemoveEvidenceImage = (url: string) => {
    const previewUrl = localPreviewByUrlRef.current[url];
    if (previewUrl) {
      revokeObjectUrlSafe(previewUrl);
      const nextMap = { ...localPreviewByUrlRef.current };
      delete nextMap[url];
      localPreviewByUrlRef.current = nextMap;
      setLocalPreviewByUrl(nextMap);
    }
    handleRemoveReturnImage?.(url);
  };

  const handleCloseReturnRequestModal = () => {
    if (returning || uploadingReturnImage) return;
    revokeAllLocalPreviews();
    if (handleRemoveReturnImage) {
      returnImageUrls.forEach((url) => handleRemoveReturnImage(url));
    }
    setSelectedReturnQuantities?.({});
    setReturnRequestOpen(false);
    setReturnReason('');
  };

  const handleCloseReturnShipmentModal = () => {
    if (returnShipping) return;
    setReturnShipmentOpen(false);
    setReturnTrackingNumber('');
  };

  const guestEvidenceCredentials = canUseGuestActions && order?.orderNo
    ? {
      email: trackedEmail,
      orderNo: order.orderNo,
      ...(guestAccessToken ? { guestAccessToken } : {}),
    }
    : undefined;

  return (
  <>
      <ShopModal
        title={t('pages.profile.returnOrder')}
        open={returnRequestOpen}
        onOk={submitReturnRequest}
        onClose={handleCloseReturnRequestModal}
        confirmLoading={returning}
        okText={t('pages.profile.returnOrder')}
        cancelText={t('common.cancel')}
        okButtonProps={{
          'aria-label': returnRequestActionLabel,
          title: returnRequestActionLabel,
          disabled: !isReturnReasonReady(returnReason) || uploadingReturnImage || returning || returnPreview?.withinReturnWindow === false,
        }}
        cancelButtonProps={{
          'aria-label': `${t('common.cancel')}: ${returnRequestActionLabel}`,
          title: `${t('common.cancel')}: ${returnRequestActionLabel}`,
          disabled: returning || uploadingReturnImage,
        }}
        className="profile-mobile-safe-modal order-tracking-page__returnModal profile-return-modal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="order-tracking-page__stack">
          {order ? (
            <div
              className="profile-return-modal__summary"
              aria-label={t('pages.profile.returnOrderSummary', {
                orderNo: order.orderNo || order.id,
                amount: formatMoney(order.totalAmount),
              })}
            >
              <span className="order-tracking-page__text order-tracking-page__text--strong">
                {t('pages.profile.returnOrderSummary', {
                  orderNo: order.orderNo || order.id,
                  amount: formatMoney(order.totalAmount),
                })}
              </span>
            </div>
          ) : null}
          <div className="profile-return-modal__timeline" aria-label={t('pages.profile.returnTimelineTitle')}>
            <span className="order-tracking-page__text profile-return-modal__timelineTitle">{t('pages.profile.returnTimelineTitle')}</span>
            <div className="profile-return-modal__steps" role="list">
              {returnFlowStepI18nKeys.map((stepKey) => (
                <span key={stepKey} className="profile-return-modal__step" role="listitem">{t(stepKey)}</span>
              ))}
            </div>
          </div>
          <span className="order-tracking-page__text order-tracking-page__text--secondary">{t('pages.profile.returnReviewHint')}</span>
          {order?.returnDeadline ? (
            <span className="order-tracking-page__text order-tracking-page__text--secondary">
              {t('pages.profile.returnAvailableUntil', { time: new Date(order.returnDeadline).toLocaleString(dateLocale) })}
            </span>
          ) : null}
          <div className="profile-return-modal__presets" role="group" aria-label={t('pages.profile.returnReasonPresetsLabel')}>
            <span className="order-tracking-page__text profile-return-modal__presetsLabel">{t('pages.profile.returnReasonPresetsLabel')}</span>
            <div className="profile-return-modal__presetGrid">
              {RETURN_REASON_PRESET_KEYS.map((preset) => {
                const label = t(returnReasonPresetI18nKey(preset));
                const selected = normalizeReturnReason(returnReason).toLowerCase() === label.toLowerCase();
                return (
                  <ShopButton
                    key={preset}
                    size="small"
                    type={selected ? 'primary' : 'default'}
                    className="profile-return-modal__preset"
                    aria-label={label}
                    title={label}
                    aria-pressed={selected}
                    onClick={() => setReturnReason(label)}
                  >
                    {label}
                  </ShopButton>
                );
              })}
            </div>
          </div>
          <ShopTextArea
            rows={4}
            value={returnReason}
            status={returnReason && !isReturnReasonReady(returnReason) ? 'error' : ''}
            onChange={(event) => setReturnReason(event.target.value)}
            maxLength={500}
            showCount
            placeholder={t('pages.profile.returnReasonPlaceholder')}
            aria-label={returnReasonInputLabel}
            aria-invalid={Boolean(returnReason && !isReturnReasonReady(returnReason)) || undefined}
            aria-describedby={returnReason && !isReturnReasonReady(returnReason) ? 'order-tracking-return-reason-error' : undefined}
            title={returnReasonInputLabel}
          />
          {returnReason && !isReturnReasonReady(returnReason) ? (
            <div id="order-tracking-return-reason-error" className="order-tracking-page__returnFieldError" role="alert">
              {t('pages.orderTracking.returnReasonMinLengthHint', {
                min: RETURN_REASON_MIN_LENGTH,
                defaultValue: 'Please enter at least {min} characters describing the return reason.',
              })}
            </div>
          ) : null}
          {items.length > 0 && setSelectedReturnQuantities ? (
            <div className="order-tracking-page__returnItems" data-order-tracking-return-items="true">
              <span className="order-tracking-page__text order-tracking-page__text--strong">{t('pages.orderTracking.returnItemsTitle')}</span>
              <span role="status" className="order-tracking-page__text">
                {Object.keys(selectedReturnQuantities).length === 0 ? t('pages.orderTracking.returnAllDefault')
                  : t('pages.orderTracking.returnSelectedCount', { count: Object.values(selectedReturnQuantities).reduce((sum, qty) => sum + qty, 0) })}
              </span>
              {items.map((item) => {
                const selectedQty = selectedReturnQuantities[item.id] || 0;
                const checked = selectedQty > 0;
                const itemName = orderTrackingItemName(item);
                return (
                  <div key={item.id} className="order-tracking-page__returnItemRow">
                    <ShopCheckbox
                      checked={checked}
                      onChange={(event) => {
                        const nextChecked = Boolean(event?.target?.checked);
                        setSelectedReturnQuantities((prev) => {
                          const updated = { ...prev };
                          if (nextChecked) {
                            updated[item.id] = item.quantity;
                          } else {
                            delete updated[item.id];
                          }
                          return updated;
                        });
                      }}
                    >
                      {itemName} (x{item.quantity})
                    </ShopCheckbox>
                    {checked ? (
                      <div className="order-tracking-page__returnItemQty">
                        <span>{t('pages.orderTracking.returnQuantityLabel')}</span>
                        <ShopInputNumber
                          min={1}
                          max={item.quantity}
                          value={selectedQty}
                          aria-label={t('pages.orderTracking.returnQtyAria', { name: itemName })}
                          onChange={(val) => {
                            const nextQty = Math.min(item.quantity, Math.max(1, Math.floor(Number(val) || 1)));
                            setSelectedReturnQuantities((prev) => ({ ...prev, [item.id]: nextQty }));
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          {(returnPreviewLoading || returnPreview || returnPreviewUnavailable) ? (
            <div
              className="order-tracking-page__returnPreview"
              data-order-tracking-return-preview="true"
              aria-live="polite"
            >
              <div className="order-tracking-page__returnPreviewHeader">
                <span className="order-tracking-page__text order-tracking-page__text--strong">
                  {t('pages.orderTracking.returnPreviewTitle')}
                </span>
                {returnPreviewLoading ? (
                  <span
                    className="order-tracking-page__text order-tracking-page__text--secondary order-tracking-page__returnPreviewLoading"
                    data-return-preview-loading="true"
                  >
                    {t('pages.orderTracking.returnPreviewLoading')}
                  </span>
                ) : null}
              </div>
              {returnPreview ? (
                <div className="order-tracking-page__returnPreviewBody">
                  {returnPreview.lineBreakdown?.filter(line => line.requestedQty > 0).map(line => (
                    <div key={line.orderItemId} className="order-tracking-page__returnPreviewRow" data-return-line={line.orderItemId}>
                      <span>{line.productName} (x{line.requestedQty})</span>
                      <span className="commerce-money">{formatMoney(line.estimatedLineRefund)}</span>
                    </div>
                  ))}
                  <div className="order-tracking-page__returnPreviewRow" data-return-preview-estimated="true">
                    <span className="order-tracking-page__text order-tracking-page__text--secondary">
                      {t('pages.orderTracking.returnPreviewEstimatedRefund')}
                    </span>
                    <strong className="order-tracking-page__returnPreviewAmount commerce-money">
                      {formatMoney(returnPreview.estimatedRefundAmount)}
                    </strong>
                  </div>
                  <div className="order-tracking-page__returnPreviewRow" data-return-preview-remaining="true">
                    <span className="order-tracking-page__text order-tracking-page__text--secondary">
                      {t('pages.orderTracking.returnPreviewRemaining')}
                    </span>
                    <span className="order-tracking-page__text commerce-money">
                      {formatMoney(returnPreview.remainingRefundable)}
                    </span>
                  </div>
                  {returnPreview.willReleaseCoupon ? (
                    <div
                      className="order-tracking-page__returnPreviewNote order-tracking-page__returnPreviewNote--positive"
                      data-return-preview-coupon-released="true"
                    >
                      {t('pages.orderTracking.returnPreviewCouponReleased')}
                    </div>
                  ) : null}
                  {Number(returnPreview.estimatedLoyaltyClawbackPoints || 0) > 0 ? (
                    <div
                      className="order-tracking-page__returnPreviewNote order-tracking-page__returnPreviewNote--warning"
                      data-return-preview-points-clawback="true"
                    >
                      {t('pages.orderTracking.returnPreviewPointsClawback', {
                        points: Math.floor(Number(returnPreview.estimatedLoyaltyClawbackPoints)),
                      })}
                    </div>
                  ) : null}
                  {returnPreview.withinReturnWindow === false ? (
                    <ShopAlert
                      type="warning"
                      showIcon
                      role="alert"
                      className="order-tracking-page__returnPreviewAlert"
                      data-return-preview-window-closed="true"
                      message={t('pages.orderTracking.returnPreviewWindowClosed')}
                    />
                  ) : null}
                </div>
              ) : returnPreviewUnavailable && !returnPreviewLoading ? (
                <span
                  className="order-tracking-page__text order-tracking-page__text--secondary order-tracking-page__returnPreviewUnavailable"
                  data-return-preview-unavailable="true"
                >
                  {t('pages.orderTracking.returnPreviewUnavailable')}
                </span>
              ) : null}
            </div>
          ) : null}
          {handleUploadReturnImage ? (
            <div className="order-tracking-page__returnEvidence" data-order-tracking-return-photos="true">
              <span className="order-tracking-page__text order-tracking-page__text--strong">{t('pages.orderTracking.returnEvidencePhotos')}</span>
              {returnImageUrls.length > 0 ? (
                <div className="order-tracking-page__returnEvidenceList">
                  {returnImageUrls.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="order-tracking-page__returnEvidenceItem">
                      <ReturnEvidenceImage
                        src={localPreviewByUrl[url] || url}
                        alt={`${t('pages.orderTracking.returnEvidencePhotos')} ${idx + 1}`}
                        guestCredentials={guestEvidenceCredentials}
                        className="order-tracking-page__returnEvidenceThumb"
                        size="sm"
                      />
                      {handleRemoveReturnImage ? (
                        <ShopButton
                          type="text"
                          danger
                          size="small"
                          disabled={returning || uploadingReturnImage}
                          icon={<ShopIcon path={SI.delete} />}
                          aria-label={t('common.delete')}
                          onClick={() => handleRemoveEvidenceImage(url)}
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {returnImageUrls.length < 4 ? (
                <ShopUpload
                  accept="image/jpeg,image/png,image/gif"
                  showUploadList={false}
                  beforeUpload={handleBeforeUploadReturnImage}
                  disabled={uploadingReturnImage || returning}
                >
                  <ShopButton icon={<ShopIcon path={SI.plus} />} loading={uploadingReturnImage}>
                    {t('pages.orderTracking.uploadReturnPhoto')}
                  </ShopButton>
                </ShopUpload>
              ) : null}
            </div>
          ) : null}
        </div>
      </ShopModal>

      <ShopModal
        title={t('pages.orderTracking.cancelPreShipment')}
        open={cancelPreShipmentOpen}
        onOk={handleConfirmPreShipmentCancel}
        onClose={() => { if (!cancelingPreShipment) setCancelPreShipmentOpen?.(false); }}
        confirmLoading={cancelingPreShipment}
        okText={t('pages.orderTracking.cancelPreShipment')}
        cancelText={t('common.cancel')}
        okButtonProps={{ danger: true, disabled: cancelingPreShipment }}
        className="profile-mobile-safe-modal order-tracking-page__returnModal profile-return-modal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="order-tracking-page__stack">
          {cancelPreShipmentManualHint ? (
            <ShopAlert
              type="warning"
              showIcon
              role="alert"
              message={t('pages.orderTracking.cancelManualRefundHint')}
              action={(
                <ShopButton size="small" type="primary" onClick={supportOpen}>
                  {t('pages.profile.contactSupport')}
                </ShopButton>
              )}
            />
          ) : null}
          <ShopTextArea
            rows={3}
            maxLength={500}
            showCount
            value={cancelPreShipmentReason}
            onChange={(event) => setCancelPreShipmentReason?.(event.target.value)}
            placeholder={t('pages.orderTracking.cancelReasonPlaceholder')}
            aria-label={t('pages.orderTracking.cancelReasonLabel')}
            title={t('pages.orderTracking.cancelReasonLabel')}
          />
        </div>
      </ShopModal>

      <ShopModal
        title={t('pages.orderTracking.editShippingAddressTitle')}
        open={editShippingOpen}
        onOk={handleSaveShippingAddress}
        onClose={() => { if (!savingShippingAddress) setEditShippingOpen?.(false); }}
        confirmLoading={savingShippingAddress}
        okText={t('pages.orderTracking.saveShippingAddress')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: savingShippingAddress || !editShippingAddress.trim() }}
        className="profile-mobile-safe-modal order-tracking-page__returnModal profile-return-modal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="order-tracking-page__stack">
          <ShopInput
            value={editRecipientName}
            maxLength={120}
            onChange={(event) => setEditRecipientName?.(event.target.value)}
            placeholder={t('pages.profile.recipient')}
            aria-label={t('pages.profile.recipient')}
          />
          <ShopInput
            value={editRecipientPhone}
            maxLength={60}
            inputMode="tel"
            onChange={(event) => setEditRecipientPhone?.(event.target.value)}
            placeholder={t('pages.profile.phone')}
            aria-label={t('pages.profile.phone')}
          />
          <ShopTextArea
            rows={3}
            maxLength={500}
            showCount
            value={editShippingAddress}
            onChange={(event) => setEditShippingAddress?.(event.target.value)}
            placeholder={t('pages.checkout.address')}
            aria-label={t('pages.checkout.address')}
          />
          <ShopTextArea
            rows={2}
            maxLength={500}
            showCount
            value={editCustomerNote}
            onChange={(event) => setEditCustomerNote?.(event.target.value)}
            placeholder={t('pages.profile.customerNote')}
            aria-label={t('pages.profile.customerNote')}
          />
        </div>
      </ShopModal>
      <ShopModal
        title={t('pages.profile.submitReturnShipment')}
        open={returnShipmentOpen}
        onOk={submitReturnTracking}
        onClose={handleCloseReturnShipmentModal}
        confirmLoading={returnShipping}
        okText={t('pages.profile.submitReturnShipment')}
        cancelText={t('common.cancel')}
        okButtonProps={{
          'aria-label': returnShipmentActionLabel,
          title: returnShipmentActionLabel,
          disabled: !isReturnTrackingReady(returnTrackingNumber) || returnShipping,
        }}
        cancelButtonProps={{
          'aria-label': `${t('common.cancel')}: ${returnShipmentActionLabel}`,
          title: `${t('common.cancel')}: ${returnShipmentActionLabel}`,
          disabled: returnShipping,
        }}
        className="profile-mobile-safe-modal order-tracking-page__returnModal profile-return-modal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="order-tracking-page__stack">
          {order ? (
            <div className="profile-return-modal__summary">
              <span className="order-tracking-page__text order-tracking-page__text--strong">
                {t('pages.profile.returnOrderSummary', {
                  orderNo: order.orderNo || order.id,
                  amount: formatMoney(order.totalAmount),
                })}
              </span>
            </div>
          ) : null}
          <div className="profile-return-modal__timeline" aria-label={t('pages.profile.returnShipmentStepsTitle')}>
            <span className="order-tracking-page__text profile-return-modal__timelineTitle">{t('pages.profile.returnShipmentStepsTitle')}</span>
            <div className="profile-return-modal__steps" role="list">
              {returnFlowStepI18nKeys.map((stepKey) => (
                <span key={stepKey} className="profile-return-modal__step" role="listitem">{t(stepKey)}</span>
              ))}
            </div>
          </div>
          <span className="order-tracking-page__text order-tracking-page__text--secondary">{t('pages.profile.returnShipmentHint')}</span>
          <ShopInput
            value={returnTrackingNumber}
            onChange={(event) => setReturnTrackingNumber(event.target.value)}
            autoComplete="off"
            inputMode="text"
            maxLength={120}
            status={returnTrackingNumber && !isReturnTrackingReady(returnTrackingNumber) ? 'error' : ''}
            placeholder={t('pages.profile.returnTrackingPlaceholder')}
            aria-label={returnTrackingInputLabel}
            aria-invalid={Boolean(returnTrackingNumber && !isReturnTrackingReady(returnTrackingNumber)) || undefined}
            aria-describedby={returnTrackingNumber && !isReturnTrackingReady(returnTrackingNumber) ? 'order-tracking-return-tracking-error' : undefined}
            title={returnTrackingInputLabel}
            onBlur={() => setReturnTrackingNumber((value) => normalizeReturnTrackingNumber(value))}
          />
          {returnTrackingNumber && !isReturnTrackingReady(returnTrackingNumber) ? (
            <div id="order-tracking-return-tracking-error" className="order-tracking-page__returnFieldError" role="alert">
              {t('pages.orderTracking.returnTrackingFormatHint', {
                min: RETURN_TRACKING_MIN_LENGTH,
                defaultValue: 'Enter a valid tracking number (at least {min} letters, digits, or hyphens).',
              })}
            </div>
          ) : null}
        </div>
      </ShopModal>

      <ShopConfirm
        open={rollbackConfirmOpen}
        title={t('pages.checkout.rollbackPaymentTitle')}
        description={t('pages.checkout.rollbackPaymentContent')}
        okText={t('pages.checkout.rollbackPaymentAction')}
        cancelText={t('common.cancel')}
        confirmLoading={canceling}
        okButtonProps={{
          danger: true,
          'aria-label': order ? `${t('pages.checkout.rollbackPaymentAction')}: ${order.orderNo || `#${order.id}`}` : t('pages.checkout.rollbackPaymentAction'),
          title: order ? `${t('pages.checkout.rollbackPaymentAction')}: ${order.orderNo || `#${order.id}`}` : t('pages.checkout.rollbackPaymentAction'),
        }}
        cancelButtonProps={{
          'aria-label': `${t('common.cancel')}: ${t('pages.checkout.rollbackPaymentAction')}`,
          title: `${t('common.cancel')}: ${t('pages.checkout.rollbackPaymentAction')}`,
        }}
        className="profile-mobile-safe-modal order-tracking-page__rollbackConfirmModal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onOk={handleRollbackConfirm}
        onCancel={() => { if (!canceling) setRollbackConfirmOpen(false); }}
      />
      <ShopConfirm
        open={receiptConfirmOpen}
        title={t('pages.profile.confirmReceiptTitle')}
        description={order ? t('pages.profile.confirmReceiptContent', { orderNo: order.orderNo || order.id }) : t('pages.profile.confirmReceiptTitle')}
        okText={t('pages.profile.confirmReceipt')}
        cancelText={t('common.cancel')}
        confirmLoading={confirmingReceipt}
        okButtonProps={{
          'aria-label': order ? `${t('pages.profile.confirmReceipt')}: ${order.orderNo || `#${order.id}`}` : t('pages.profile.confirmReceipt'),
          title: order ? `${t('pages.profile.confirmReceipt')}: ${order.orderNo || `#${order.id}`}` : t('pages.profile.confirmReceipt'),
        }}
        cancelButtonProps={{
          'aria-label': `${t('common.cancel')}: ${t('pages.profile.confirmReceipt')}`,
          title: `${t('common.cancel')}: ${t('pages.profile.confirmReceipt')}`,
        }}
        className="profile-mobile-safe-modal order-tracking-page__receiptConfirmModal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onOk={confirmReceipt}
        onCancel={() => { if (!confirmingReceipt) setReceiptConfirmOpen(false); }}
      />
      {setCancelReturnConfirmOpen && cancelReturnRequest ? (
        <ShopConfirm
          open={cancelReturnConfirmOpen}
          title={t('pages.orderTracking.withdrawReturnConfirmTitle')}
          description={t('pages.orderTracking.withdrawReturnConfirmDesc')}
          okText={t('pages.orderTracking.withdrawReturn')}
          cancelText={t('common.cancel')}
          confirmLoading={cancelingReturn}
          okButtonProps={{
            danger: true,
            'aria-label': trackActionLabel(t('pages.orderTracking.withdrawReturn')),
            title: trackActionLabel(t('pages.orderTracking.withdrawReturn')),
          }}
          cancelButtonProps={{
            'aria-label': `${t('common.cancel')}: ${t('pages.orderTracking.withdrawReturn')}`,
            title: `${t('common.cancel')}: ${t('pages.orderTracking.withdrawReturn')}`,
          }}
          className="profile-mobile-safe-modal order-tracking-page__withdrawReturnConfirmModal"
          closeLabel={t('common.close', { defaultValue: 'Close' })}
          onOk={cancelReturnRequest}
          onCancel={() => { if (!cancelingReturn) setCancelReturnConfirmOpen(false); }}
        />
      ) : null}
      {onCloseReorderSummary ? (
        <ReorderSummaryModal
          summary={reorderSummary ?? null}
          preview={reorderPreview ?? null}
          confirmingReorder={Boolean(reordering)}
          onConfirmReorder={onConfirmReorderPreview}
          onClose={onCloseReorderSummary}
          onGoToCart={() => {
            onCloseReorderSummary();
            navigate('/cart');
          }}
          formatMoney={formatMoney}
          t={t}
        />
      ) : null}
      {invoiceModalOpen && canShowFullTrackingDetails && !detailsRestricted && order && setInvoiceModalOpen ? (
        <Suspense fallback={null}>
          <LazyOrderInvoiceModal
            open={invoiceModalOpen}
            onClose={() => setInvoiceModalOpen(false)}
            order={order}
            items={items}
            canEditTaxInvoice={Boolean(canOperateTrackedOrder && order.status !== 'CANCELLED' && order.status !== 'REFUNDED' && handleSaveTaxInvoice)}
            onSaveTaxInvoice={handleSaveTaxInvoice}
            loadReceipt={loadOrderReceipt}
            returnWindowDays={returnWindowDays}
            contactEmail={order.contactEmail || trackedEmail || undefined}
            dateLocale={dateLocale}
            language={language}
            formatMoney={formatMoney}
            formatOrderStatusLabel={formatOrderStatusLabel}
            getOrderStatusColor={getOrderStatusColor}
            formatItemName={orderTrackingItemName}
            t={t}
          />
        </Suspense>
      ) : null}
  </>
  );
};
