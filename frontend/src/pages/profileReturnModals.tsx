import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { OrderCustomer, OrderItemCustomer, ReturnPreviewResponse } from '../types';
import { ShopIcon, SI } from '../components/ShopIcon';
import ReturnEvidenceImage from '../components/ReturnEvidenceImage';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopCheckbox from '../components/ShopCheckbox';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopUpload from '../components/ShopUpload';
import SeventeenTrackWidget from '../components/SeventeenTrackWidget';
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

const revokeObjectUrlSafe = (url?: string | null) => {
  if (url && url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
};

type ProfileReturnModalsProps = {
  cancelPreShipmentManualHint?: boolean;
  cancelPreShipmentOrder?: OrderCustomer | null;
  cancelPreShipmentReason?: string;
  cancellingPreShipment?: boolean;
  closeEditShippingModal?: () => void;
  closePreShipmentCancelModal?: () => void;
  dateLocale: string;
  editCustomerNote?: string;
  editRecipientName?: string;
  editRecipientPhone?: string;
  editShippingAddress?: string;
  editShippingOrder?: OrderCustomer | null;
  formatMoney: (amount?: number | null) => string;
  handleConfirmPreShipmentCancel?: () => void | Promise<void>;
  handleRemoveReturnImage?: (url: string) => void;
  handleReturnOrder: () => void | Promise<void>;
  handleSaveShippingAddress?: () => void | Promise<void>;
  handleSubmitReturnShipment: () => void | Promise<void>;
  handleUploadReturnImage?: (file: File) => Promise<typeof ShopUpload.LIST_IGNORE | false>;
  openSupport?: () => void;
  requestingReturn: boolean;
  returnImageUrls?: string[];
  returnOrderItems?: OrderItemCustomer[];
  returnPreview?: ReturnPreviewResponse | null;
  returnPreviewLoading?: boolean;
  returnPreviewUnavailable?: boolean;
  returnReason: string;
  returnReasonInputLabel: string;
  returnRequestOrder: OrderCustomer | null;
  returnShipmentOrder: OrderCustomer | null;
  returnTrackingInputLabel: string;
  returnTrackingNumber: string;
  savingShippingAddress?: boolean;
  selectedReturnQuantities?: Record<number, number>;
  selectedTrackingCarrierCode?: string;
  selectedTrackingNumber?: string;
  selectedTrackingOrderId?: number;
  setCancelPreShipmentReason?: (value: string) => void;
  setEditCustomerNote?: (value: string) => void;
  setEditRecipientName?: (value: string) => void;
  setEditRecipientPhone?: (value: string) => void;
  setEditShippingAddress?: (value: string) => void;
  setReturnReason: (value: string) => void;
  setReturnRequestOrder: (order: OrderCustomer | null) => void;
  setReturnShipmentOrder: (order: OrderCustomer | null) => void;
  setReturnTrackingNumber: (value: string | ((prev: string) => string)) => void;
  setSelectedReturnQuantities?: React.Dispatch<React.SetStateAction<Record<number, number>>>;
  setTrackingVisible: (visible: boolean) => void;
  submitReturnRequestActionLabel: string;
  submitReturnShipmentActionLabel: string;
  submittingReturnShipment: boolean;
  t: (key: string, params?: Record<string, string | number>) => string;
  trackingVisible: boolean;
  uploadingReturnImage?: boolean;
};

/**
 * Commercial profile return + post-purchase + tracking modals:
 * return shipment, return request (photos + item selection), pre-shipment cancel,
 * pre-shipment shipping address editor, and logistics tracking widget.
 */
export const ProfileReturnModals: React.FC<ProfileReturnModalsProps> = ({
  cancelPreShipmentManualHint = false,
  cancelPreShipmentOrder = null,
  cancelPreShipmentReason = '',
  cancellingPreShipment = false,
  closeEditShippingModal,
  closePreShipmentCancelModal,
  dateLocale,
  editCustomerNote = '',
  editRecipientName = '',
  editRecipientPhone = '',
  editShippingAddress = '',
  editShippingOrder = null,
  formatMoney,
  handleConfirmPreShipmentCancel,
  handleRemoveReturnImage,
  handleReturnOrder,
  handleSaveShippingAddress,
  handleSubmitReturnShipment,
  handleUploadReturnImage,
  openSupport,
  requestingReturn,
  returnImageUrls = [],
  returnOrderItems = [],
  returnPreview = null,
  returnPreviewLoading = false,
  returnPreviewUnavailable = false,
  returnReason,
  returnReasonInputLabel,
  returnRequestOrder,
  returnShipmentOrder,
  returnTrackingInputLabel,
  returnTrackingNumber,
  savingShippingAddress = false,
  selectedReturnQuantities = {},
  selectedTrackingCarrierCode,
  selectedTrackingNumber,
  selectedTrackingOrderId,
  setCancelPreShipmentReason,
  setEditCustomerNote,
  setEditRecipientName,
  setEditRecipientPhone,
  setEditShippingAddress,
  setReturnReason,
  setReturnRequestOrder,
  setReturnShipmentOrder,
  setReturnTrackingNumber,
  setSelectedReturnQuantities,
  setTrackingVisible,
  submitReturnRequestActionLabel,
  submitReturnShipmentActionLabel,
  submittingReturnShipment,
  t,
  trackingVisible,
  uploadingReturnImage = false,
}) => {
  const returnTrackingInvalid = Boolean(returnTrackingNumber && !isReturnTrackingReady(returnTrackingNumber));
  const returnReasonInvalid = Boolean(returnReason && !isReturnReasonReady(returnReason));
  const returnTrackingErrorId = 'profile-return-tracking-error';
  const returnReasonErrorId = 'profile-return-reason-error';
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
    if (!returnRequestOrder) {
      revokeAllLocalPreviews();
      knownReturnUrlsRef.current = [];
    }
  }, [returnRequestOrder, revokeAllLocalPreviews]);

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
    if (!handleUploadReturnImage || uploadingReturnImage || requestingReturn) return ShopUpload.LIST_IGNORE;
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
    } catch (err: unknown) {
      if (pendingPreviewUrl) {
        const idx = pendingPreviewUrlsRef.current.indexOf(pendingPreviewUrl);
        if (idx >= 0) pendingPreviewUrlsRef.current.splice(idx, 1);
        revokeObjectUrlSafe(pendingPreviewUrl);
      }
      throw err;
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

  const handleCloseReturnShipmentModal = () => {
    if (submittingReturnShipment) return;
    setReturnShipmentOrder(null);
    setReturnTrackingNumber('');
  };

  const handleCloseReturnRequestModal = () => {
    if (requestingReturn || uploadingReturnImage) return;
    revokeAllLocalPreviews();
    if (handleRemoveReturnImage) {
      returnImageUrls.forEach((url) => handleRemoveReturnImage(url));
    }
    setSelectedReturnQuantities?.({});
    setReturnRequestOrder(null);
    setReturnReason('');
  };

  return (
  <>
      <ShopModal
        title={t('pages.profile.submitReturnShipment')}
        open={!!returnShipmentOrder}
        confirmLoading={submittingReturnShipment}
        okText={t('pages.profile.submitReturnShipment')}
        cancelText={t('common.cancel')}
        closeLabel={t('common.close')}
        okButtonProps={{
          'aria-label': submitReturnShipmentActionLabel,
          title: submitReturnShipmentActionLabel,
          disabled: !isReturnTrackingReady(returnTrackingNumber) || submittingReturnShipment,
        }}
        cancelButtonProps={{
          'aria-label': `${t('common.cancel')}: ${submitReturnShipmentActionLabel}`,
          title: `${t('common.cancel')}: ${submitReturnShipmentActionLabel}`,
          disabled: submittingReturnShipment,
        }}
        onOk={handleSubmitReturnShipment}
        onClose={handleCloseReturnShipmentModal}
        className="profile-mobile-safe-modal profile-return-modal"
      >
        <div className="profile-return-modal__content">
          {returnShipmentOrder ? (
            <div className="profile-return-modal__summary">
              <span className="profile-page__text profile-page__text--strong">
                {t('pages.profile.returnOrderSummary', {
                  orderNo: returnShipmentOrder.orderNo || returnShipmentOrder.id,
                  amount: formatMoney(returnShipmentOrder.totalAmount),
                })}
              </span>
            </div>
          ) : null}
          <div className="profile-return-modal__timeline" aria-label={t('pages.profile.returnShipmentStepsTitle')}>
            <span className="profile-page__text profile-return-modal__timelineTitle">{t('pages.profile.returnShipmentStepsTitle')}</span>
            <div className="profile-return-modal__steps" role="list">
              {returnFlowStepI18nKeys.map((stepKey) => (
                <span key={stepKey} className="profile-return-modal__step" role="listitem">{t(stepKey)}</span>
              ))}
            </div>
          </div>
          <span className="profile-page__text profile-page__text--secondary">{t('pages.profile.returnShipmentHint')}</span>
          <ShopInput
            value={returnTrackingNumber}
            onChange={(e) => setReturnTrackingNumber(e.target.value)}
            placeholder={t('pages.profile.returnTrackingPlaceholder')}
            autoComplete="off"
            inputMode="text"
            maxLength={120}
            status={returnTrackingInvalid ? 'error' : ''}
            aria-label={returnTrackingInputLabel}
            aria-invalid={returnTrackingInvalid || undefined}
            aria-describedby={returnTrackingInvalid ? returnTrackingErrorId : undefined}
            title={returnTrackingInputLabel}
            onBlur={() => setReturnTrackingNumber((value) => normalizeReturnTrackingNumber(value))}
          />
          {returnTrackingInvalid ? (
            <div id={returnTrackingErrorId} className="profile-return-modal__fieldError" role="alert">
              {t('pages.orderTracking.returnTrackingFormatHint', {
                min: RETURN_TRACKING_MIN_LENGTH,
                defaultValue: 'Enter a valid tracking number (at least {min} letters, digits, or hyphens).',
              })}
            </div>
          ) : null}
        </div>
      </ShopModal>

      <ShopModal
        title={t('pages.profile.returnOrder')}
        open={!!returnRequestOrder}
        confirmLoading={requestingReturn}
        okText={t('pages.profile.returnOrder')}
        cancelText={t('common.cancel')}
        closeLabel={t('common.close')}
        okButtonProps={{
          'aria-label': submitReturnRequestActionLabel,
          title: submitReturnRequestActionLabel,
          disabled: !isReturnReasonReady(returnReason) || uploadingReturnImage || requestingReturn || returnPreview?.withinReturnWindow === false,
        }}
        cancelButtonProps={{
          'aria-label': `${t('common.cancel')}: ${submitReturnRequestActionLabel}`,
          title: `${t('common.cancel')}: ${submitReturnRequestActionLabel}`,
          disabled: requestingReturn || uploadingReturnImage,
        }}
        onOk={handleReturnOrder}
        onClose={handleCloseReturnRequestModal}
        className="profile-mobile-safe-modal profile-return-modal"
      >
        <div className="profile-return-modal__content">
          {returnRequestOrder ? (
            <div className="profile-return-modal__summary" aria-label={t('pages.profile.returnOrderSummary', {
              orderNo: returnRequestOrder.orderNo || returnRequestOrder.id,
              amount: formatMoney(returnRequestOrder.totalAmount),
            })}>
              <span className="profile-page__text profile-page__text--strong">
                {t('pages.profile.returnOrderSummary', {
                  orderNo: returnRequestOrder.orderNo || returnRequestOrder.id,
                  amount: formatMoney(returnRequestOrder.totalAmount),
                })}
              </span>
            </div>
          ) : null}
          <div className="profile-return-modal__timeline" aria-label={t('pages.profile.returnTimelineTitle')}>
            <span className="profile-page__text profile-return-modal__timelineTitle">{t('pages.profile.returnTimelineTitle')}</span>
            <div className="profile-return-modal__steps" role="list">
              {returnFlowStepI18nKeys.map((stepKey) => (
                <span key={stepKey} className="profile-return-modal__step" role="listitem">{t(stepKey)}</span>
              ))}
            </div>
          </div>
          <span className="profile-page__text profile-page__text--secondary">{t('pages.profile.returnReviewHint')}</span>
          {returnRequestOrder?.returnDeadline ? (
            <span className="profile-page__text profile-page__text--secondary">
              {t('pages.profile.returnAvailableUntil', { time: new Date(returnRequestOrder.returnDeadline).toLocaleString(dateLocale) })}
            </span>
          ) : null}
          <div className="profile-return-modal__presets" role="group" aria-label={t('pages.profile.returnReasonPresetsLabel')}>
            <span className="profile-page__text profile-return-modal__presetsLabel">{t('pages.profile.returnReasonPresetsLabel')}</span>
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
            maxLength={500}
            showCount
            value={returnReason}
            status={returnReasonInvalid ? 'error' : ''}
            onChange={(event) => setReturnReason(event.target.value)}
            placeholder={t('pages.profile.returnReasonPlaceholder')}
            aria-label={returnReasonInputLabel}
            aria-invalid={returnReasonInvalid || undefined}
            aria-describedby={returnReasonInvalid ? returnReasonErrorId : undefined}
            title={returnReasonInputLabel}
          />
          {returnReasonInvalid ? (
            <div id={returnReasonErrorId} className="profile-return-modal__fieldError" role="alert">
              {t('pages.orderTracking.returnReasonMinLengthHint', {
                min: RETURN_REASON_MIN_LENGTH,
                defaultValue: 'Please enter at least {min} characters describing the return reason.',
              })}
            </div>
          ) : null}
          {returnOrderItems.length > 0 && setSelectedReturnQuantities ? (
            <div className="profile-return-modal__items" data-profile-return-items="true">
              <span className="profile-page__text profile-page__text--strong">{t('pages.orderTracking.returnItemsTitle')}</span>
              <span role="status" className="profile-page__text">
                {Object.keys(selectedReturnQuantities).length === 0 ? t('pages.orderTracking.returnAllDefault')
                  : t('pages.orderTracking.returnSelectedCount', { count: Object.values(selectedReturnQuantities).reduce((sum, qty) => sum + qty, 0) })}
              </span>
              <div className="profile-return-modal__itemsList">
                {returnOrderItems.map((item) => {
                  const selectedQty = selectedReturnQuantities[item.id] || 0;
                  const checked = selectedQty > 0;
                  const itemName = item.productName || `#${item.productId}`;
                  return (
                    <div key={item.id} className="profile-return-modal__itemRow">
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
                        <div className="profile-return-modal__itemQty">
                          <span>{t('pages.orderTracking.returnQuantityLabel')}</span>
                          <ShopInputNumber
                            min={1}
                            max={item.quantity}
                            value={selectedQty}
                            aria-label={t('pages.profile.returnQtyAria', { name: itemName })}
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
            </div>
          ) : null}
          {(returnPreviewLoading || returnPreview || returnPreviewUnavailable) ? (
            <div
              className="profile-return-modal__preview"
              data-profile-return-preview="true"
              aria-live="polite"
            >
              <div className="profile-return-modal__previewHeader">
                <span className="profile-page__text profile-page__text--strong">
                  {t('pages.profile.returnPreviewTitle')}
                </span>
                {returnPreviewLoading ? (
                  <span
                    className="profile-page__text profile-page__text--secondary profile-return-modal__previewLoading"
                    data-return-preview-loading="true"
                  >
                    {t('pages.profile.returnPreviewLoading')}
                  </span>
                ) : null}
              </div>
              {returnPreview ? (
                <div className="profile-return-modal__previewBody">
                  {returnPreview.lineBreakdown?.filter(line => line.requestedQty > 0).map(line => (
                    <div key={line.orderItemId} className="profile-return-modal__previewRow" data-return-line={line.orderItemId}>
                      <span>{line.productName} (x{line.requestedQty})</span>
                      <span className="commerce-money">{formatMoney(line.estimatedLineRefund)}</span>
                    </div>
                  ))}
                  <div className="profile-return-modal__previewRow" data-return-preview-estimated="true">
                    <span className="profile-page__text profile-page__text--secondary">
                      {t('pages.profile.returnPreviewEstimatedRefund')}
                    </span>
                    <strong className="profile-return-modal__previewAmount commerce-money">
                      {formatMoney(returnPreview.estimatedRefundAmount)}
                    </strong>
                  </div>
                  <div className="profile-return-modal__previewRow" data-return-preview-remaining="true">
                    <span className="profile-page__text profile-page__text--secondary">
                      {t('pages.profile.returnPreviewRemaining')}
                    </span>
                    <span className="profile-page__text commerce-money">
                      {formatMoney(returnPreview.remainingRefundable)}
                    </span>
                  </div>
                  {returnPreview.willReleaseCoupon ? (
                    <div
                      className="profile-return-modal__previewNote profile-return-modal__previewNote--positive"
                      data-return-preview-coupon-released="true"
                    >
                      {t('pages.profile.returnPreviewCouponReleased')}
                    </div>
                  ) : null}
                  {Number(returnPreview.estimatedLoyaltyClawbackPoints || 0) > 0 ? (
                    <div
                      className="profile-return-modal__previewNote profile-return-modal__previewNote--warning"
                      data-return-preview-points-clawback="true"
                    >
                      {t('pages.profile.returnPreviewPointsClawback', {
                        points: Math.floor(Number(returnPreview.estimatedLoyaltyClawbackPoints)),
                      })}
                    </div>
                  ) : null}
                  {returnPreview.withinReturnWindow === false ? (
                    <ShopAlert
                      type="warning"
                      showIcon
                      role="alert"
                      className="profile-return-modal__previewAlert"
                      data-return-preview-window-closed="true"
                      message={t('pages.profile.returnPreviewWindowClosed')}
                    />
                  ) : null}
                </div>
              ) : returnPreviewUnavailable && !returnPreviewLoading ? (
                <span
                  className="profile-page__text profile-page__text--secondary profile-return-modal__previewUnavailable"
                  data-return-preview-unavailable="true"
                >
                  {t('pages.profile.returnPreviewUnavailable')}
                </span>
              ) : null}
            </div>
          ) : null}
          {handleUploadReturnImage ? (
            <div className="profile-return-modal__evidence" data-profile-return-photos="true">
              <span className="profile-page__text profile-page__text--strong">{t('pages.orderTracking.returnEvidencePhotos')}</span>
              {returnImageUrls.length > 0 ? (
                <div className="profile-return-evidence__list">
                  {returnImageUrls.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="profile-return-evidence__item">
                      <ReturnEvidenceImage
                        src={localPreviewByUrl[url] || url}
                        alt={`${t('pages.orderTracking.returnEvidencePhotos')} ${idx + 1}`}
                        className="profile-return-evidence__thumb"
                        size="sm"
                      />
                      {handleRemoveReturnImage ? (
                        <ShopButton
                          type="text"
                          danger
                          size="small"
                          disabled={requestingReturn || uploadingReturnImage}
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
                  disabled={uploadingReturnImage || requestingReturn}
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
        open={Boolean(cancelPreShipmentOrder)}
        confirmLoading={cancellingPreShipment}
        okText={t('pages.orderTracking.cancelPreShipment')}
        cancelText={t('common.cancel')}
        closeLabel={t('common.close')}
        okButtonProps={{ danger: true, disabled: cancellingPreShipment }}
        onOk={handleConfirmPreShipmentCancel}
        onClose={() => { if (!cancellingPreShipment) closePreShipmentCancelModal?.(); }}
        className="profile-mobile-safe-modal profile-return-modal"
      >
        <div className="profile-return-modal__content">
          {cancelPreShipmentOrder ? (
            <div className="profile-return-modal__summary">
              <span className="profile-page__text profile-page__text--strong">
                {t('pages.profile.returnOrderSummary', {
                  orderNo: cancelPreShipmentOrder.orderNo || cancelPreShipmentOrder.id,
                  amount: formatMoney(cancelPreShipmentOrder.totalAmount),
                })}
              </span>
            </div>
          ) : null}
          {cancelPreShipmentManualHint ? (
            <ShopAlert
              type="warning"
              showIcon
              role="alert"
              message={t('pages.orderTracking.cancelManualRefundHint')}
              action={openSupport ? (
                <ShopButton size="small" type="primary" onClick={openSupport}>
                  {t('pages.profile.contactSupport')}
                </ShopButton>
              ) : undefined}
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
        open={Boolean(editShippingOrder)}
        confirmLoading={savingShippingAddress}
        okText={t('pages.orderTracking.saveShippingAddress')}
        cancelText={t('common.cancel')}
        closeLabel={t('common.close')}
        okButtonProps={{ disabled: savingShippingAddress || !editShippingAddress.trim() }}
        onOk={handleSaveShippingAddress}
        onClose={() => { if (!savingShippingAddress) closeEditShippingModal?.(); }}
        className="profile-mobile-safe-modal profile-return-modal"
      >
        <div className="profile-return-modal__content">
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
        title={t('pages.adminOrders.logisticsTracking')}
        open={trackingVisible}
        onClose={() => setTrackingVisible(false)}
        closeLabel={t('common.close')}
        footer={null}
        width={720}
        className="profile-mobile-safe-modal profile-tracking-modal"
      >
        <SeventeenTrackWidget trackingNumber={selectedTrackingNumber} carrierCode={selectedTrackingCarrierCode} orderId={selectedTrackingOrderId} />
      </ShopModal>

  </>
  );
};

export default ProfileReturnModals;
