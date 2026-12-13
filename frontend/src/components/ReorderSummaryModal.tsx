import React from 'react';
import type { OrderReorderPreviewResponse, OrderReorderResponse } from '../types';
import ShopAlert from './ShopAlert';
import ShopButton from './ShopButton';
import { ShopIcon, SI } from './ShopIcon';
import ShopModal from './ShopModal';
import { resolveProfileReorderReasonLabel, type ProfileTranslate } from '../utils/profileHelpers';
import './ReorderSummaryModal.css';

export const normalizeReorderSummary = (data?: Partial<OrderReorderResponse> | null): OrderReorderResponse => {
  const adjustedItems = data?.adjustedItems;
  const unavailableItems = data?.unavailableItems;
  const priceChanges = data?.priceChanges;
  const cartItems = data?.cartItems;
  return {
    addedCount: Math.max(0, Math.floor(Number(data?.addedCount) || 0)),
    adjustedItems: Array.isArray(adjustedItems) ? adjustedItems : [],
    unavailableItems: Array.isArray(unavailableItems) ? unavailableItems : [],
    priceChanges: Array.isArray(priceChanges) ? priceChanges : [],
    cartItems: Array.isArray(cartItems) ? cartItems : [],
  };
};

export const hasReorderSummaryDiffs = (summary?: Partial<OrderReorderResponse> | null): boolean => Boolean(
  summary
  && (
    (Array.isArray(summary.adjustedItems) && summary.adjustedItems.length > 0)
    || (Array.isArray(summary.unavailableItems) && summary.unavailableItems.length > 0)
    || (Array.isArray(summary.priceChanges) && summary.priceChanges.length > 0)
  ),
);

export type ReorderSummaryModalProps = {
  summary: OrderReorderResponse | null;
  preview?: OrderReorderPreviewResponse | null;
  confirmingReorder?: boolean;
  onConfirmReorder?: () => void;
  onClose: () => void;
  onGoToCart: () => void;
  formatMoney: (amount?: number | null) => string;
  t: ProfileTranslate;
  className?: string;
};

export const ReorderSummaryModal: React.FC<ReorderSummaryModalProps> = ({
  summary,
  preview = null,
  confirmingReorder = false,
  onConfirmReorder,
  onClose,
  onGoToCart,
  formatMoney,
  t,
  className = 'profile-mobile-safe-modal profile-reorder-summary-modal',
}) => {
  const displayData = preview ?? summary;
  const reorderHasChanges = hasReorderSummaryDiffs(displayData);

  return (
    <ShopModal
      title={t('pages.profile.reorderSummaryTitle')}
      open={Boolean(displayData)}
      onClose={onClose}
      closeLabel={t('common.close')}
      width={520}
      className={className}
      footer={(
        <div className="profile-reorder-summary__footer">
          <ShopButton onClick={onClose}>
            {t('common.close')}
          </ShopButton>
          {preview ? (
            preview.canReorder && onConfirmReorder ? (
              <ShopButton
                type="primary"
                loading={confirmingReorder}
                icon={<ShopIcon path={SI.cart} />}
                data-profile-reorder-confirm="true"
                onClick={onConfirmReorder}
              >
                {t('pages.profile.reorderConfirmAdd')}
              </ShopButton>
            ) : null
          ) : (summary?.addedCount ?? 0) > 0 ? (
            <ShopButton
              type="primary"
              icon={<ShopIcon path={SI.cart} />}
              data-profile-reorder-go-to-cart="true"
              onClick={onGoToCart}
            >
              {t('pages.profile.reorderGoToCart')}
            </ShopButton>
          ) : null}
        </div>
      )}
    >
      {displayData ? (
        <div
          className="profile-reorder-summary"
          data-profile-reorder-summary="true"
          data-reorder-summary-modal="true"
          data-reorder-preview-mode={preview ? 'true' : 'false'}
        >
          <ShopAlert
            type={preview
              ? (preview.purchasableCount > 0 ? (reorderHasChanges ? 'warning' : 'success') : 'warning')
              : ((summary?.addedCount ?? 0) > 0 ? (reorderHasChanges ? 'warning' : 'success') : 'warning')}
            showIcon
            message={preview
              ? (preview.purchasableCount > 0
                ? t('pages.profile.reorderPreviewReady', {
                  count: preview.purchasableCount,
                  total: preview.totalItems,
                  subtotal: formatMoney(preview.currentSubtotal),
                })
                : t('pages.profile.reorderNothingAdded'))
              : ((summary?.addedCount ?? 0) > 0
                ? t('pages.profile.reorderAddedCount', { count: summary?.addedCount ?? 0 })
                : t('pages.profile.reorderNothingAdded'))}
          />
          {displayData.adjustedItems.length > 0 ? (
            <div className="profile-reorder-summary__section" data-profile-reorder-adjusted="true">
              <h4 className="profile-reorder-summary__sectionTitle">{t('pages.profile.reorderAdjustedTitle')}</h4>
              <ul className="profile-reorder-summary__list">
                {displayData.adjustedItems.map((item, idx) => (
                  <li key={`${item.productId}-${idx}`}>
                    {t(preview ? 'pages.profile.reorderPreviewAdjustedLine' : 'pages.profile.reorderAdjustedLine', {
                      name: item.productName || t('pages.profile.productFallback', { id: item.productId }),
                      addedQty: item.addedQty,
                      requestedQty: item.requestedQty,
                    })}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {displayData.unavailableItems.length > 0 ? (
            <div className="profile-reorder-summary__section" data-profile-reorder-unavailable="true">
              <h4 className="profile-reorder-summary__sectionTitle">{t('pages.profile.reorderUnavailableTitle')}</h4>
              <ul className="profile-reorder-summary__list">
                {displayData.unavailableItems.map((item, idx) => (
                  <li key={`${item.productId}-${idx}`}>
                    {t('pages.profile.reorderUnavailableLine', {
                      name: item.productName || t('pages.profile.productFallback', { id: item.productId }),
                      reason: resolveProfileReorderReasonLabel(item.reason, t),
                    })}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {displayData.priceChanges.length > 0 ? (
            <div className="profile-reorder-summary__section" data-profile-reorder-price-changes="true">
              <h4 className="profile-reorder-summary__sectionTitle">{t('pages.profile.reorderPriceChangesTitle')}</h4>
              <ul className="profile-reorder-summary__list">
                {displayData.priceChanges.map((item, idx) => (
                  <li key={`${item.productId}-${idx}`}>
                    {t('pages.profile.reorderPriceChangeLine', {
                      name: item.productName || t('pages.profile.productFallback', { id: item.productId }),
                      oldPrice: formatMoney(item.oldPrice),
                      currentPrice: formatMoney(item.currentPrice),
                    })}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </ShopModal>
  );
};

export default ReorderSummaryModal;
