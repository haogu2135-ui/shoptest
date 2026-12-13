import React from 'react';
import { Link } from 'react-router-dom';
import { Form } from 'antd';
import { ShopIcon, SI } from '../ShopIcon';
import ShopButton from '../ShopButton';
import ShopCheckbox from '../ShopCheckbox';
import ShopInput, { ShopTextArea } from '../ShopInput';
import ShopSelect, { type ShopSelectOption } from '../ShopSelect';
import ShopCascader, { type ShopCascaderOption } from '../ShopCascader';
import ShopTag from '../ShopTag';
import ShopAlert from '../ShopAlert';
import ShopPopconfirm from '../ShopPopconfirm';
import type { CartItem, LoyaltyRewardOption, OrderInvoicePayload, UserAddress } from '../../types';
import {
  MEXICO_POSTAL_CODE_REGEX,
  MEXICO_RFC_REGEX,
  MEXICO_TAX_REGIME_REGEX,
  SAT_CFDI_USE_CODES,
} from '../../utils/orderReceipt';
import type { CheckoutTranslationFn } from '../../utils/checkoutHelpers';
import {
  buildCheckoutPaymentUnavailableRecoveryDescriptors,
  getCartItemLowStockCount,
  hasCompleteCheckoutDetailAddress,
  hasCompleteCheckoutRecipientName,
  isCompleteSavedAddress,
  isLikelyPhone,
  isValidCheckoutPostalCode,
  normalizeCheckoutPostalCode,
  normalizeCheckoutText,
  normalizeLikelyCheckoutPhone,
} from '../../utils/checkoutHelpers';
import { getCartLineAmount } from '../../utils/cartUi';
import { formatSelectedSpecs } from '../../utils/selectedSpecs';
import { formatMarketMoney, getCurrency, isNonBaseCurrency, type CurrencyCode } from '../../utils/market';
import type { PaymentMethodDetail } from '../../utils/paymentMethods';

export type CheckoutBillingContextValue = {
  currency?: CurrencyCode;
  cartSubtotalMxn?: number;
  payableAmountMxn?: number;
  appliedGuestPromoCode?: string;
  onRemoveGuestPromoCode?: () => void;
  appliedAuthPromoCode?: string;
  onRemoveAuthPromoCode?: () => void;
  loyaltyTierMultiplier?: number;
  estimatedLoyaltyPoints?: number;
  loyaltyPointsBalance?: number | null;
  loyaltyRewardCatalog?: LoyaltyRewardOption[];
  redeemingLoyaltyCode?: string | null;
  loyaltyRedeemFeedback?: { type: 'success' | 'info' | 'warning' | 'error'; text: string } | null;
  onRedeemLoyaltyReward?: (rewardCode: string) => void | Promise<void>;
};

export const CheckoutBillingContext = React.createContext<CheckoutBillingContextValue>({});
import type { Language } from '../../i18n';

type Translate = CheckoutTranslationFn;
type MoneyFmt = (value: number | null | undefined) => string;

export type CheckoutItemsCardProps = {
  t: Translate;
  language: Language;
  cartItems: CartItem[];
  checkoutItemCount: number;
  cartTotal: number;
  formatMoney: MoneyFmt;
  resolveImage: (imageUrl?: string | null) => string;
  imageFallback: string;
  itemName: (item: Pick<CartItem, 'productId' | 'productName'>) => string;
  onOpenProduct: (productId: number) => void;
};

export const CheckoutItemsCard: React.FC<CheckoutItemsCardProps> = ({
  t,
  language,
  cartItems,
  checkoutItemCount,
  cartTotal,
  formatMoney,
  resolveImage,
  imageFallback,
  itemName,
  onOpenProduct,
}) => (
  <section className="checkout-page__itemsCard checkout-page__sectionCard" aria-label={t('pages.checkout.itemList')}>
    <div className="shop-panel__head">
      <div className="shop-panel__title">{t('pages.checkout.itemList')}</div>
    </div>
    <ul className="checkout-page__itemList" role="list">
      {cartItems.map((item) => {
        const name = itemName(item);
        const itemActionLabel = `${t('pages.productList.viewDetails')}: ${name}`;
        return (
          <li key={item.id} className="checkout-page__item">
            <div className="checkout-page__itemMeta">
              <img
                src={resolveImage(item.imageUrl)}
                alt={name}
                width={64}
                height={64}
                className="checkout-page__itemImage"
                loading="lazy"
                decoding="async"
                onError={(event) => {
                  if (event.currentTarget.src !== imageFallback) {
                    event.currentTarget.src = imageFallback;
                  }
                }}
              />
              <div className="checkout-page__itemBody">
                <button
                  type="button"
                  className="checkout-page__itemLink"
                  aria-label={itemActionLabel}
                  title={itemActionLabel}
                  onClick={() => onOpenProduct(item.productId)}
                >
                  {name}
                </button>
                <div className="checkout-page__itemDescription">
                  {item.selectedSpecs ? (
                    <span className="checkout-page__text checkout-page__text--secondary">
                      {formatSelectedSpecs(item.selectedSpecs, t, language)}
                    </span>
                  ) : null}
                  {getCartItemLowStockCount(item) !== null ? (
                    <span className="checkout-page__text checkout-page__text--warning checkout-page__urgency">
                      {t('pages.cart.lowStockLeft', { count: getCartItemLowStockCount(item) ?? 0 })}
                    </span>
                  ) : null}
                  <div className="checkout-page__itemCommerce">
                    <span className="checkout-page__text checkout-page__text--secondary checkout-page__itemUnit commerce-atomic commerce-price-quantity">
                      <span className="commerce-money">{formatMoney(item.price)}</span>
                      <span className="commerce-quantity">x {item.quantity}</span>
                    </span>
                    <span className="checkout-page__text checkout-page__text--strong checkout-page__itemTotal commerce-money">
                      {formatMoney(getCartLineAmount(item))}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
    <hr className="checkout-page__divider" />
    <div className="checkout-page__summaryLine">
      <span className="checkout-page__text">{t('pages.checkout.itemSummary', { count: checkoutItemCount })}</span>
      <span className="checkout-page__text checkout-page__text--strong checkout-page__summaryTotal commerce-money">
        {' '}{formatMoney(cartTotal)}
      </span>
    </div>
  </section>
);

export type CheckoutExpressPaymentGridProps = {
  t: Translate;
  paymentChannelsLoading: boolean;
  paymentMethodsAvailable: boolean;
  paymentChannelsError: string | null;
  paymentUnavailableRecoveryActions: React.ReactNode;
  paymentMethodDetails: PaymentMethodDetail[];
  watchedPaymentMethod?: string;
  recommendedPaymentMethod?: string | null;
  onSelectMethod: (methodValue: string) => void;
  onMethodKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, methodValue: string) => void;
};

export const CheckoutExpressPaymentGrid: React.FC<CheckoutExpressPaymentGridProps> = ({
  t,
  paymentChannelsLoading,
  paymentMethodsAvailable,
  paymentChannelsError,
  paymentUnavailableRecoveryActions,
  paymentMethodDetails,
  watchedPaymentMethod,
  recommendedPaymentMethod,
  onSelectMethod,
  onMethodKeyDown,
}) => (
  <section className="checkout-page__expressCard" aria-label={t('pages.checkout.expressCheckout')}>
    <div className="shop-panel__head">
      <div className="shop-panel__title">{t('pages.checkout.expressCheckout')}</div>
    </div>
    {paymentMethodsAvailable && !watchedPaymentMethod && (
      <ShopAlert id="checkout-reselect-payment" role="alert" type="warning" showIcon
        message={t('pages.checkout.paymentReselect')} />
    )}
    <div className="checkout-page__paymentGrid" role="radiogroup" aria-label={t('pages.payment.title')} aria-required="true" aria-busy={paymentChannelsLoading}
      aria-describedby={paymentMethodsAvailable && !watchedPaymentMethod ? 'checkout-reselect-payment' : undefined}>
      {paymentChannelsLoading ? (
        <div className="checkout-page__channelLoading" role="status">
          <ShopIcon path={SI.safety} aria-hidden="true" />
          {t('pages.checkout.paymentLoading')}
        </div>
      ) : !paymentMethodsAvailable ? (
        <ShopAlert
          className="checkout-page__paymentUnavailable"
          data-checkout-payment-unavailable="true"
          type="warning"
          showIcon
          role="alert"
          aria-live="polite"
          message={t('pages.checkout.paymentUnavailable')}
          description={paymentChannelsError || t('pages.checkout.paymentUnavailableDescription')}
          action={paymentUnavailableRecoveryActions}
        />
      ) : null}
      {!paymentChannelsLoading && paymentMethodDetails.map((method, index) => {
        const checked = watchedPaymentMethod === method.value;
        const defaultTabStop = !watchedPaymentMethod
          && method.value === (recommendedPaymentMethod || paymentMethodDetails[0]?.value);
        const methodActionLabel = `${method.title}: ${t(method.descriptionKey)}`;
        return (
          <button
            type="button"
            key={method.value}
            role="radio"
            aria-checked={checked}
            aria-label={methodActionLabel}
            title={methodActionLabel}
            tabIndex={checked || defaultTabStop || (!watchedPaymentMethod && !recommendedPaymentMethod && index === 0) ? 0 : -1}
            data-payment-method={method.value}
            className={`checkout-page__paymentMethod${checked ? ' checkout-page__paymentMethod--selected' : ''}`}
            onClick={() => onSelectMethod(method.value)}
            onKeyDown={(event) => onMethodKeyDown(event, method.value)}
          >
            <span className="checkout-page__paymentMethodTop">
              <strong className="checkout-page__paymentMethodTitle">{method.title}</strong>
              <span className="checkout-page__paymentBadges">
                {recommendedPaymentMethod === method.value ? (
                  <ShopTag color="gold">{t('pages.checkout.recommendedPayment')}</ShopTag>
                ) : null}
                <ShopTag color={method.market === 'CN' ? 'red' : method.value === 'OXXO' ? 'orange' : method.value === 'SPEI' ? 'blue' : 'green'}>
                  {t(method.badgeKey)}
                </ShopTag>
              </span>
            </span>
            <span className="checkout-page__paymentMethodDescription">{t(method.descriptionKey)}</span>
          </button>
        );
      })}
    </div>
    <span className="checkout-page__text checkout-page__text--secondary checkout-page__expressHint">
      {t('pages.checkout.expressHint')}
    </span>
  </section>
);

export type CheckoutSubmitPaymentSectionProps = {
  t: Translate;
  paymentMethodsAvailable: boolean;
  paymentChannelsError?: string | null;
  paymentUnavailableRecoveryActions?: React.ReactNode;
  selectedPaymentTitle?: string;
  checkoutItemCount: number;
  payableAmountText: string;
  shippingQuoteReady: boolean;
  submitting: boolean;
  checkoutSubmitDisabled: boolean;
  checkoutSubmitActionLabel: string;
  checkoutSubmitTooltip?: string;
  submitButtonContent: React.ReactNode;
  checkoutBlockingAction: { key: string } | null;
  checkoutNextAction: { key: string; text: string } | null;
  checkoutCoachActionLabel: string;
  checkoutNextActionLabel: string;
  checkoutConfirmationActionLabel: string;
  paymentChannelsLoading: boolean;
  onReloadPaymentChannels: () => void;
  onOpenSupport: () => void;
  onCart: () => void;
  onBrowse: () => void;
  onCoupons: () => void;
  onNextAction: () => void;
};

export const CheckoutSubmitPaymentSection: React.FC<CheckoutSubmitPaymentSectionProps> = ({
  t,
  paymentMethodsAvailable,
  selectedPaymentTitle,
  checkoutItemCount,
  payableAmountText,
  shippingQuoteReady,
  submitting,
  checkoutSubmitDisabled,
  checkoutSubmitActionLabel,
  checkoutSubmitTooltip,
  submitButtonContent,
  checkoutBlockingAction,
  checkoutNextAction,
  checkoutCoachActionLabel,
  checkoutNextActionLabel,
  checkoutConfirmationActionLabel,
  paymentChannelsLoading,
  onReloadPaymentChannels,
  onOpenSupport,
  onCart,
  onBrowse,
  onCoupons,
  onNextAction,
}) => (
  <section id="checkout-payment-card" aria-label={t('pages.payment.title')}>
    <div className="shop-panel__head">
      <div className="shop-panel__title">{t('pages.payment.title')}</div>
    </div>
    <div className="checkout-page__paymentConfidence">
      <ShopIcon path={SI.safety} />
      <span>
        <span className="checkout-page__text checkout-page__text--strong">{t('pages.checkout.paymentConfidenceTitle')}</span>
        <span className="checkout-page__text checkout-page__text--secondary">
          {paymentChannelsLoading ? t('pages.checkout.paymentLoading') : !paymentMethodsAvailable
            ? t('pages.checkout.paymentUnavailable')
            : selectedPaymentTitle
              ? t('pages.checkout.paymentConfidenceSelected', { method: selectedPaymentTitle })
              : t('pages.checkout.paymentConfidenceDefault')}
        </span>
      </span>
    </div>
    <Form.Item name="paymentMethod" rules={[{ required: true, message: t('pages.checkout.paymentRequired') }]} hidden>
      <ShopInput />
    </Form.Item>
    <div className="checkout-page__submitReview">
      <div className="checkout-page__submitMetric">
        <span className="checkout-page__text checkout-page__text--secondary">
          {t('pages.checkout.itemSummary', { count: checkoutItemCount })}
        </span>
        <span className={`checkout-page__text checkout-page__text--strong ${shippingQuoteReady ? 'commerce-money' : ''}`}>
          {payableAmountText}
        </span>
      </div>
      <div className="checkout-page__submitMetric checkout-page__submitMetric--method">
        <span className="checkout-page__text checkout-page__text--secondary">{t('pages.checkout.paymentMethod')}</span>
        <span className="checkout-page__text checkout-page__text--strong">
          {paymentChannelsLoading ? t('pages.checkout.paymentLoading') : selectedPaymentTitle || t('pages.checkout.paymentConfidenceDefault')}
        </span>
      </div>
      <Form.Item className="checkout-page__submitAction">
        {paymentChannelsLoading ? (
          <ShopButton className="checkout-page__submitButton" disabled loading type="primary" block size="large">
            {t('pages.checkout.paymentLoading')}
          </ShopButton>
        ) : <ShopButton
          className="checkout-page__submitButton"
          type="primary"
          htmlType={checkoutBlockingAction ? 'button' : 'submit'}
          onClick={checkoutBlockingAction ? onNextAction : undefined}
          loading={submitting}
          disabled={!checkoutBlockingAction && checkoutSubmitDisabled}
          block
          size="large"
          aria-label={checkoutBlockingAction ? checkoutConfirmationActionLabel : checkoutSubmitActionLabel}
          title={checkoutBlockingAction ? checkoutConfirmationActionLabel : checkoutSubmitTooltip}
        >
          {checkoutBlockingAction ? checkoutNextActionLabel : submitButtonContent}
        </ShopButton>}
      </Form.Item>
      <p className="checkout-page__legalNotice" role="note">
        {t('pages.checkout.orderAgreementPrefix')}{' '}
        <Link to="/terms">{t('footer.terms')}</Link>
        {' '}{t('pages.checkout.orderAgreementAnd')}{' '}
        <Link to="/privacy">{t('footer.privacy')}</Link>
        {t('pages.checkout.orderAgreementSuffix')}
      </p>
    </div>
    <div
      className={checkoutBlockingAction ? 'checkout-page__mobilePayBar checkout-page__mobilePayBar--coach' : 'checkout-page__mobilePayBar'}
      role="region"
      aria-label={t('pages.checkout.paymentConfidenceTitle')}
      data-checkout-mobile-coach={checkoutBlockingAction ? 'true' : 'false'}
    >
      <span className="checkout-page__mobilePayBarMeta">
        <span className="checkout-page__text checkout-page__text--secondary">{t('pages.checkout.payable')}</span>
        <span className={`checkout-page__text checkout-page__text--strong ${shippingQuoteReady ? 'commerce-money' : ''}`}>
          {payableAmountText}
        </span>
        <span
          className={checkoutBlockingAction
            ? 'checkout-page__text checkout-page__text--secondary checkout-page__mobilePayBarTrust checkout-page__mobilePayBarCoach'
            : 'checkout-page__text checkout-page__text--secondary checkout-page__mobilePayBarTrust'}
        >
          {checkoutBlockingAction
            ? (checkoutNextAction?.text || checkoutCoachActionLabel)
            : selectedPaymentTitle
              ? t('pages.checkout.mobilePayBarTrust', { method: selectedPaymentTitle })
              : t('pages.checkout.mobilePayBarTrustDefault')}
        </span>
      </span>
      {paymentChannelsLoading ? (
        <ShopButton disabled loading type="primary">{t('pages.checkout.paymentLoading')}</ShopButton>
      ) : !paymentMethodsAvailable ? (
        <div
          className="checkout-page__paymentUnavailableActions checkout-page__paymentUnavailableActions--mobile"
          data-checkout-payment-unavailable-recovery="true"
        >
          {buildCheckoutPaymentUnavailableRecoveryDescriptors({ t }).map((item) => {
            const iconPath = item.iconKey === 'support'
              ? SI.support
              : item.iconKey === 'cart'
                ? SI.cart
                : item.iconKey === 'shopping'
                  ? SI.shopping
                  : item.iconKey === 'gift'
                    ? SI.gift
                    : undefined;
            const onClick = item.intent === 'retry'
              ? onReloadPaymentChannels
              : item.intent === 'support'
                ? onOpenSupport
                : item.intent === 'cart'
                  ? onCart
                  : item.intent === 'browse'
                    ? onBrowse
                    : onCoupons;
            return (
              <ShopButton
                key={item.key}
                type={item.primary ? 'primary' : undefined}
                size="large"
                loading={item.intent === 'retry' ? paymentChannelsLoading : undefined}
                icon={iconPath ? <ShopIcon path={iconPath} /> : undefined}
                aria-label={item.label}
                title={item.label}
                onClick={onClick}
              >
                {item.label}
              </ShopButton>
            );
          })}
        </div>
      ) : (
        <ShopButton
          type="primary"
          htmlType={checkoutBlockingAction ? 'button' : 'submit'}
          onClick={checkoutBlockingAction ? onNextAction : undefined}
          loading={submitting}
          disabled={!checkoutBlockingAction && checkoutSubmitDisabled}
          aria-label={checkoutBlockingAction ? checkoutConfirmationActionLabel : checkoutSubmitActionLabel}
          title={checkoutBlockingAction ? checkoutConfirmationActionLabel : checkoutSubmitTooltip}
        >
          {checkoutBlockingAction ? checkoutNextActionLabel : submitButtonContent}
        </ShopButton>
      )}
    </div>
  </section>
);


export type CheckoutGuestContactSectionProps = {
  t: Translate;
  fieldErrorExtra: (fieldName: string) => React.ReactNode;
};

export const CheckoutGuestContactSection: React.FC<CheckoutGuestContactSectionProps> = ({
  t,
  fieldErrorExtra,
}) => (
  <section className="checkout-page__sectionCard" id="checkout-contact-card" aria-label={t('pages.checkout.contact')}>
    <div className="shop-panel__head">
      <div className="shop-panel__title">{t('pages.checkout.contact')}</div>
    </div>
    <Form.Item
      name="guestEmail"
      label={t('pages.checkout.email')}
      rules={[
        { required: true, message: t('pages.checkout.emailRequired') },
        { type: 'email', message: t('pages.checkout.emailInvalid') },
      ]}
      extra={fieldErrorExtra('guestEmail')}
    >
      <ShopInput
        placeholder={t('pages.checkout.guestEmailPlaceholder')}
        autoComplete="email"
        inputMode="email"
        maxLength={120}
      />
    </Form.Item>
    <span className="checkout-page__text checkout-page__text--secondary">{t('pages.checkout.guestHint')}</span>
  </section>
);

export type CheckoutAddressSectionProps = {
  t: Translate;
  isGuestCheckout?: boolean;
  addresses: UserAddress[];
  addressLoadFailed: boolean;
  selectedAddressId: number | 'new';
  editingAddressId?: number | null;
  editingAddressIsDefault?: boolean;
  savingEditedAddress?: boolean;
  deletingAddressId?: number | null;
  settingDefaultAddressId?: number | null;
  onStartEditAddress?: (address: UserAddress) => void;
  onCancelEditAddress?: () => void;
  onSaveEditedAddress?: () => void | Promise<void>;
  onToggleEditingAddressIsDefault?: (checked: boolean) => void;
  onDeleteAddress?: (addressId: number) => void | Promise<void>;
  onSetDefaultAddress?: (addressId: number) => void | Promise<void>;
  saveNewAddressToBook?: boolean;
  setNewAddressAsDefault?: boolean;
  onToggleSaveNewAddressToBook?: (checked: boolean) => void;
  onToggleSetNewAddressAsDefault?: (checked: boolean) => void;
  addressGroupLabel: string;
  regionOptions: ShopCascaderOption[];
  regionOptionsLoading: boolean;
  regionInputLabel: string;
  regionCascaderOpen: boolean;
  fieldErrorExtra: (fieldName: string) => React.ReactNode;
  onRetryAddressLoad: () => void;
  onSelectAddress: (id: number | 'new') => void;
  onAddressKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, id: number | 'new') => void;
  onRegionOpenChange: (open: boolean) => void;
  onPhoneBlur: (event: React.FocusEvent<HTMLInputElement>) => void;
  onPostalCodeBlur: (event: React.FocusEvent<HTMLInputElement>) => void;
};

export const CheckoutAddressSection: React.FC<CheckoutAddressSectionProps> = ({
  t,
  isGuestCheckout = false,
  addresses,
  addressLoadFailed,
  selectedAddressId,
  editingAddressId = null,
  editingAddressIsDefault = false,
  savingEditedAddress = false,
  deletingAddressId = null,
  settingDefaultAddressId = null,
  onStartEditAddress,
  onCancelEditAddress,
  onSaveEditedAddress,
  onToggleEditingAddressIsDefault,
  onDeleteAddress,
  onSetDefaultAddress,
  saveNewAddressToBook = false,
  setNewAddressAsDefault = false,
  onToggleSaveNewAddressToBook,
  onToggleSetNewAddressAsDefault,
  addressGroupLabel,
  regionOptions,
  regionOptionsLoading,
  regionInputLabel,
  regionCascaderOpen,
  fieldErrorExtra,
  onRetryAddressLoad,
  onSelectAddress,
  onAddressKeyDown,
  onRegionOpenChange,
  onPhoneBlur,
  onPostalCodeBlur,
}) => {
  const selectedSavedAddress = selectedAddressId !== 'new'
    ? addresses.find((address) => String(address.id) === String(selectedAddressId)) || null
    : null;
  const selectedSavedAddressIncomplete = Boolean(
    selectedSavedAddress && !isCompleteSavedAddress(selectedSavedAddress),
  );
  const isEditingSavedAddress = editingAddressId !== null;
  const showAddressFormFields = selectedAddressId === 'new' || addresses.length === 0 || isEditingSavedAddress;
  const canManageSavedAddresses = !isGuestCheckout && Boolean(onStartEditAddress || onDeleteAddress || onSetDefaultAddress);

  return (
  <section className="checkout-page__sectionCard" id="checkout-address-card" aria-label={t('pages.checkout.address')}>
    <div className="shop-panel__head checkout-page__addressPanelHead">
      <div className="shop-panel__title">{t('pages.checkout.address')}</div>
      {!isGuestCheckout ? (
        <Link
          to="/profile?tab=addresses"
          className="checkout-page__manageAddressesLink"
          data-checkout-manage-addresses="true"
        >
          {t('pages.checkout.manageAddresses')}
        </Link>
      ) : null}
    </div>
    {addressLoadFailed ? (
      <ShopAlert
        type="warning"
        showIcon
        className="checkout-page__addressLoadAlert"
        message={t('pages.checkout.addressLoadFailed')}
        description={t('pages.checkout.addressLoadFailedDescription')}
        action={<ShopButton size="small" onClick={onRetryAddressLoad}>{t('messages.retry')}</ShopButton>}
      />
    ) : null}
    {selectedSavedAddress && selectedSavedAddressIncomplete && !isEditingSavedAddress ? (
      <ShopAlert
        type="warning"
        showIcon
        className="checkout-page__incompleteAddressAlert"
        data-checkout-incomplete-address-alert="true"
        role="alert"
        aria-live="polite"
        message={t('pages.checkout.addressIncompleteAlertTitle')}
        description={t('pages.checkout.addressIncompleteAlertDescription')}
        action={onStartEditAddress ? (
          <ShopButton
            size="small"
            type="primary"
            icon={<ShopIcon path={SI.edit} />}
            data-checkout-complete-selected-address="true"
            onClick={() => onStartEditAddress(selectedSavedAddress)}
          >
            {t('pages.checkout.completeAddressAction')}
          </ShopButton>
        ) : undefined}
      />
    ) : null}
    {addresses.length > 0 && (
      <div
        className="checkout-page__addressGroup"
        role="radiogroup"
        aria-label={addressGroupLabel}
        title={addressGroupLabel}
      >
        {addresses.map((address) => {
          const incomplete = !isCompleteSavedAddress(address);
          const addressChoiceLabel = [
            normalizeCheckoutText(address.recipientName, 80),
            normalizeLikelyCheckoutPhone(address.phone),
            normalizeCheckoutText(address.address, 260),
            address.isDefault ? t('pages.checkout.defaultAddress') : null,
            incomplete ? t('pages.checkout.addressIncompleteTag') : null,
          ].filter(Boolean).join(', ');
          const selected = String(selectedAddressId) === String(address.id);
          const isEditingThis = editingAddressId === address.id;
          const isDeletingThis = deletingAddressId === address.id;
          const isSettingDefaultThis = settingDefaultAddressId === address.id;
          const actionsBusy = Boolean(deletingAddressId) || Boolean(settingDefaultAddressId) || savingEditedAddress;
          const setDefaultLabel = `${t('pages.profile.setDefault')}: ${addressChoiceLabel}`;
          const editLabel = `${incomplete ? t('pages.checkout.completeAddressAction') : t('pages.checkout.editAddress')}: ${addressChoiceLabel}`;
          const deleteLabel = `${t('common.delete')}: ${addressChoiceLabel}`;
          return (
            <div
              key={address.id}
              className={`checkout-page__addressCard${selected ? ' checkout-page__addressCard--selected' : ''}${incomplete ? ' checkout-page__addressCard--incomplete' : ''}`}
              data-checkout-address-card={String(address.id)}
            >
              <button
                type="button"
                role="radio"
                className={selected ? 'checkout-page__addressChoice checkout-page__addressChoice--selected' : 'checkout-page__addressChoice'}
                aria-checked={selected}
                aria-label={addressChoiceLabel}
                title={addressChoiceLabel}
                tabIndex={selected ? 0 : -1}
                data-checkout-address-choice={String(address.id)}
                onClick={() => onSelectAddress(address.id)}
                onKeyDown={(event) => onAddressKeyDown(event, address.id)}
              >
                <div className="checkout-page__addressHeader">
                  <span className="checkout-page__text checkout-page__text--strong">{address.recipientName}</span>
                  <span className="checkout-page__text checkout-page__text--secondary">{address.phone}</span>
                  {address.isDefault && <ShopTag color="orange">{t('pages.checkout.defaultAddress')}</ShopTag>}
                  {incomplete && <ShopTag color="warning">{t('pages.checkout.addressIncompleteTag')}</ShopTag>}
                </div>
                <div className="checkout-page__addressText">{address.address}</div>
              </button>
              {canManageSavedAddresses ? (
                <div className="checkout-page__addressCardActions" data-checkout-address-actions={String(address.id)}>
                  {!address.isDefault && onSetDefaultAddress ? (
                    <ShopButton
                      size="small"
                      aria-label={setDefaultLabel}
                      title={setDefaultLabel}
                      loading={isSettingDefaultThis}
                      disabled={actionsBusy}
                      data-checkout-set-default-address={String(address.id)}
                      onClick={() => onSetDefaultAddress(address.id)}
                    >
                      {t('pages.profile.setDefault')}
                    </ShopButton>
                  ) : null}
                  {onStartEditAddress ? (
                    <ShopButton
                      size="small"
                      type={incomplete && !isEditingThis ? 'primary' : 'default'}
                      icon={<ShopIcon path={SI.edit} />}
                      aria-label={editLabel}
                      title={editLabel}
                      disabled={actionsBusy}
                      data-checkout-edit-address={String(address.id)}
                      onClick={() => onStartEditAddress(address)}
                    >
                      {incomplete ? t('pages.checkout.completeAddressAction') : t('pages.checkout.editAddress')}
                    </ShopButton>
                  ) : null}
                  {onDeleteAddress ? (
                    <ShopPopconfirm
                      rootClassName="shop-mobile-popup-layer checkout-address-popconfirm"
                      title={t('pages.checkout.deleteAddressConfirm')}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      okButtonProps={{
                        danger: true,
                        'aria-label': deleteLabel,
                        title: deleteLabel,
                      }}
                      cancelButtonProps={{
                        'aria-label': `${t('common.cancel')}: ${deleteLabel}`,
                        title: `${t('common.cancel')}: ${deleteLabel}`,
                      }}
                      disabled={actionsBusy}
                      onConfirm={() => onDeleteAddress(address.id)}
                    >
                      <ShopButton
                        size="small"
                        danger
                        icon={<ShopIcon path={SI.delete} />}
                        aria-label={deleteLabel}
                        title={deleteLabel}
                        loading={isDeletingThis}
                        disabled={(Boolean(deletingAddressId) && !isDeletingThis) || savingEditedAddress}
                        data-checkout-delete-address={String(address.id)}
                      >
                        {t('common.delete')}
                      </ShopButton>
                    </ShopPopconfirm>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
        <button
          type="button"
          role="radio"
          className={selectedAddressId === 'new' ? 'checkout-page__addressChoice checkout-page__addressChoice--selected' : 'checkout-page__addressChoice'}
          aria-checked={selectedAddressId === 'new'}
          aria-label={t('pages.checkout.useNewAddress')}
          title={t('pages.checkout.useNewAddress')}
          tabIndex={selectedAddressId === 'new' ? 0 : -1}
          data-checkout-address-choice="new"
          onClick={() => onSelectAddress('new')}
          onKeyDown={(event) => onAddressKeyDown(event, 'new')}
        >
          <span className="checkout-page__text checkout-page__text--strong">{t('pages.checkout.useNewAddress')}</span>
        </button>
      </div>
    )}

    {showAddressFormFields && (
      <div
        className={isEditingSavedAddress ? 'checkout-page__editAddressForm' : undefined}
        data-checkout-edit-address-form={isEditingSavedAddress ? 'true' : undefined}
      >
        {isEditingSavedAddress ? (
          <div className="checkout-page__editAddressHeader">
            <span className="checkout-page__text checkout-page__text--strong">
              {t('pages.checkout.editingAddressTitle')}
            </span>
          </div>
        ) : null}
        <Form.Item
          name="recipientName"
          label={t('pages.checkout.recipient')}
          rules={[
            { required: true, message: t('pages.checkout.recipientRequired') },
            {
              validator: (_, value) => (
                !value || hasCompleteCheckoutRecipientName(value)
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('pages.checkout.recipientMin')))
              ),
            },
          ]}
          extra={fieldErrorExtra('recipientName')}
        >
          <ShopInput placeholder={t('pages.checkout.recipientRequired')} maxLength={80} autoComplete="name" />
        </Form.Item>
        <Form.Item
          name="phone"
          label={t('pages.profile.phone')}
          rules={[
            { required: true, message: t('pages.checkout.phoneRequired') },
            { validator: (_, value) => (!value || isLikelyPhone(value) ? Promise.resolve() : Promise.reject(new Error(t('pages.checkout.phoneInvalid')))) },
          ]}
          extra={(
            <>
              {fieldErrorExtra('phone')}
              <span className="checkout-page__fieldHelperHint">{t('pages.checkout.mexicoPhoneHint')}</span>
            </>
          )}
        >
          <ShopInput
            placeholder={t('pages.checkout.phoneRequired')}
            maxLength={30}
            autoComplete="tel"
            inputMode="tel"
            onBlur={onPhoneBlur}
          />
        </Form.Item>
        <Form.Item
          name="region"
          label={t('pages.checkout.region')}
          rules={[{ required: true, message: t('pages.checkout.regionRequired') }]}
          extra={fieldErrorExtra('region')}
        >
          <ShopCascader
            options={regionOptions}
            placeholder={regionOptionsLoading ? t('common.loading') : t('pages.checkout.regionPlaceholder')}
            ariaLabel={regionInputLabel}
            title={regionInputLabel}
            open={regionCascaderOpen}
            onOpenChange={onRegionOpenChange}
            popupClassName="shop-mobile-popup-layer checkout-region-cascader-popup"
            popupZIndex={2700}
          />
        </Form.Item>
        <Form.Item
          name="shippingAddress"
          label={t('pages.checkout.detailAddress')}
          rules={[
            { required: true, message: t('pages.checkout.detailRequired') },
            {
              validator: (_, value) => (
                !value || hasCompleteCheckoutDetailAddress(value)
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('pages.checkout.detailMin')))
              ),
            },
          ]}
          extra={fieldErrorExtra('shippingAddress')}
        >
          <ShopTextArea rows={3} placeholder={t('pages.checkout.detailPlaceholder')} maxLength={260} showCount autoComplete="street-address" />
        </Form.Item>
        <Form.Item
          name="postalCode"
          label={t('pages.checkout.postalCode')}
          dependencies={['region']}
          rules={[
            { required: true, message: t('pages.checkout.postalCodeRequired') },
            ({ getFieldValue }) => ({
              validator: (_, value) => (
                !value || isValidCheckoutPostalCode(value, getFieldValue('region'))
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('pages.checkout.postalCodeInvalid')))
              ),
            }),
          ]}
          extra={(
            <>
              {fieldErrorExtra('postalCode')}
              <span className="checkout-page__fieldHelperHint">{t('pages.checkout.mexicoPostalCodeHint')}</span>
            </>
          )}
        >
          <ShopInput
            placeholder={t('pages.checkout.postalCodePlaceholder')}
            maxLength={20}
            autoComplete="postal-code"
            inputMode="text"
            onBlur={onPostalCodeBlur}
          />
        </Form.Item>
        {isEditingSavedAddress ? (
          <div className="checkout-page__editAddressFooter">
            {onToggleEditingAddressIsDefault ? (
              <ShopCheckbox
                checked={editingAddressIsDefault}
                disabled={savingEditedAddress}
                onChange={(event) => onToggleEditingAddressIsDefault(Boolean(event.target.checked))}
              >
                {t('pages.checkout.setAsDefaultAddress')}
              </ShopCheckbox>
            ) : null}
            <div className="checkout-page__editAddressActions">
              <ShopButton
                type="primary"
                loading={savingEditedAddress}
                data-checkout-save-edited-address="true"
                onClick={() => { void onSaveEditedAddress?.(); }}
              >
                {t('pages.checkout.saveAddressChanges')}
              </ShopButton>
              <ShopButton
                disabled={savingEditedAddress}
                data-checkout-cancel-edit-address="true"
                onClick={() => onCancelEditAddress?.()}
              >
                {t('pages.checkout.cancelEditAddress')}
              </ShopButton>
            </div>
          </div>
        ) : !isGuestCheckout && onToggleSaveNewAddressToBook ? (
          <div className="checkout-page__saveAddressBox" data-testid="checkout-save-address-box">
            <ShopCheckbox
              checked={saveNewAddressToBook}
              onChange={(event) => onToggleSaveNewAddressToBook(Boolean(event.target.checked))}
            >
              {t('pages.checkout.saveToAddressBook')}
            </ShopCheckbox>
            {saveNewAddressToBook && onToggleSetNewAddressAsDefault ? (
              <div className="checkout-page__saveAddressDefault">
                <ShopCheckbox
                  checked={setNewAddressAsDefault}
                  onChange={(event) => onToggleSetNewAddressAsDefault(Boolean(event.target.checked))}
                >
                  {t('pages.checkout.setAsDefaultAddress')}
                </ShopCheckbox>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    )}
  </section>
  );
};

type CheckoutOrderSummaryLinesProps = {
  t: Translate;
  isGuestCheckout?: boolean;
  cartTotal: number;
  discountAmount?: number;
  showDiscount?: boolean;
  guestPromoCode?: string;
  customerNote?: string;
  formatMoney: MoneyFmt;
  shippingQuoteReady: boolean;
  shippingFeeText: string;
  shippingPolicyText: string;
  shippingQuotePending: boolean;
  shippingQuoteUnavailable: boolean;
  shippingQuoteFallbackActive: boolean;
  shippingQuoteAlertDescription?: string | null;
  couponQuoteLoading?: boolean;
  onRetryCouponQuote?: () => void;
  payableAmountText: string;
};

const CheckoutOrderSummaryLines: React.FC<CheckoutOrderSummaryLinesProps> = ({
  t,
  isGuestCheckout = false,
  cartTotal,
  discountAmount = 0,
  showDiscount = false,
  guestPromoCode = '',
  customerNote = '',
  formatMoney,
  shippingQuoteReady,
  shippingFeeText,
  shippingPolicyText,
  shippingQuotePending,
  shippingQuoteUnavailable,
  shippingQuoteFallbackActive,
  shippingQuoteAlertDescription,
  couponQuoteLoading = false,
  onRetryCouponQuote,
  payableAmountText,
}) => {
  const billingContext = React.useContext(CheckoutBillingContext);
  const effectiveCurrency = billingContext.currency ?? getCurrency();
  const showMxnDisclosure = isNonBaseCurrency(effectiveCurrency);
  const mxnPayableAmount = typeof billingContext.payableAmountMxn === 'number'
    ? billingContext.payableAmountMxn
    : Math.max(0, Number(cartTotal || 0) - Number(discountAmount || 0));
  const estimatedLoyaltyPoints = typeof billingContext.estimatedLoyaltyPoints === 'number'
    ? Math.max(0, Math.floor(billingContext.estimatedLoyaltyPoints))
    : Math.max(0, Math.floor(Math.max(0, mxnPayableAmount) * (billingContext.loyaltyTierMultiplier ?? 1)));

  return (
  <div className="checkout-page__couponSummary">
    <div>
      <span className="checkout-page__text">
        {t('common.subtotal')}: <span className="commerce-money">{formatMoney(cartTotal)}</span>
      </span>
    </div>
    {showDiscount && discountAmount > 0 ? (
      <div data-checkout-discount-line="true">
        <span className="checkout-page__text checkout-page__text--success">
          {guestPromoCode
            ? t('pages.checkout.promoCodeGuestDiscount', { code: guestPromoCode })
            : t('pages.checkout.couponDiscount')}:{' '}
          <span className="commerce-money">-{formatMoney(discountAmount)}</span>
        </span>
      </div>
    ) : null}
    <div>
      <span className="checkout-page__text">
        {t('pages.checkout.shippingFee')}:{' '}
        <span className={shippingQuoteReady ? 'commerce-money' : 'checkout-page__pendingAmount'}>{shippingFeeText}</span>
      </span>
    </div>
    <span className="checkout-page__text checkout-page__text--secondary checkout-page__shippingPolicy">{shippingPolicyText}</span>
    {shippingQuotePending || shippingQuoteUnavailable || shippingQuoteFallbackActive ? (
      <ShopAlert
        type={shippingQuoteUnavailable ? 'error' : shippingQuoteFallbackActive ? 'warning' : 'info'}
        showIcon
        data-checkout-coupon-quote-error={(shippingQuoteUnavailable || shippingQuoteFallbackActive) ? 'true' : undefined}
        message={shippingPolicyText}
        description={shippingQuoteAlertDescription || undefined}
        action={(shippingQuoteUnavailable || shippingQuoteFallbackActive) && onRetryCouponQuote ? (
          <ShopButton
            size="small"
            loading={couponQuoteLoading}
            onClick={onRetryCouponQuote}
            aria-label={t('messages.retry')}
            title={t('messages.retry')}
          >
            {t('messages.retry')}
          </ShopButton>
        ) : undefined}
      />
    ) : null}
    {customerNote && customerNote.trim() ? (
      <div className="checkout-page__summaryNote" data-testid="checkout-summary-customer-note">
        <span className="checkout-page__text checkout-page__text--secondary">
          {t('pages.checkout.orderNoteLabel')}:{' '}
        </span>
        <span className="checkout-page__text">
          {customerNote.trim()}
        </span>
      </div>
    ) : null}
    <div>
      <span className="checkout-page__text checkout-page__text--strong checkout-page__payableTotal">
        {t('pages.checkout.payable')}:{' '}
        <span className={shippingQuoteReady ? 'commerce-money' : 'checkout-page__pendingAmount'}>{payableAmountText}</span>
      </span>
    </div>
    {estimatedLoyaltyPoints > 0 ? (
      <div
        className="checkout-page__loyaltyPreview"
        data-checkout-loyalty-preview="true"
      >
        <ShopIcon path={SI.star} className="checkout-page__loyaltyPreviewIcon" />
        <div className="checkout-page__loyaltyPreviewBody">
          <span className="checkout-page__loyaltyPreviewTitle">
            {t('pages.checkout.loyaltyEarnTitle')}
          </span>
          <span className="checkout-page__loyaltyPreviewText" data-checkout-loyalty-points={estimatedLoyaltyPoints}>
            {isGuestCheckout
              ? t('pages.checkout.loyaltyEarnGuestHint', { points: estimatedLoyaltyPoints })
              : t('pages.checkout.loyaltyEarnEstimate', { points: estimatedLoyaltyPoints })}
          </span>
        </div>
      </div>
    ) : null}
    {showMxnDisclosure ? (
      <ShopAlert
        type="info"
        showIcon
        className="checkout-page__mxnDisclosure"
        data-checkout-mxn-disclosure="true"
        message={t('pages.checkout.mxnBillingDisclosure', {
          currency: effectiveCurrency,
          amount: formatMarketMoney(mxnPayableAmount, 'MXN'),
        })}
        description={t('pages.cart.fxRateNotice')}
      />
    ) : null}
  </div>
  );
};

export const CHECKOUT_CUSTOMER_NOTE_MAX_LENGTH = 500;

export type CheckoutOrderNoteSectionProps = {
  t: Translate;
  customerNote: string;
  onChangeCustomerNote: (next: string) => void;
};

export const CheckoutOrderNoteSection: React.FC<CheckoutOrderNoteSectionProps> = ({
  t,
  customerNote,
  onChangeCustomerNote,
}) => (
  <section className="checkout-page__sectionCard" id="checkout-note-card" aria-label={t('pages.checkout.orderNoteLabel')}>
    <div className="shop-panel__head">
      <div className="shop-panel__title">{t('pages.checkout.orderNoteLabel')}</div>
    </div>
    <div className="checkout-page__noteSection">
      <ShopTextArea
        rows={3}
        value={customerNote}
        maxLength={CHECKOUT_CUSTOMER_NOTE_MAX_LENGTH}
        placeholder={t('pages.checkout.orderNotePlaceholder')}
        aria-label={t('pages.checkout.orderNoteLabel')}
        title={t('pages.checkout.orderNoteLabel')}
        onChange={(event) => onChangeCustomerNote(event.target.value.slice(0, CHECKOUT_CUSTOMER_NOTE_MAX_LENGTH))}
      />
      <div className="checkout-page__noteHint">
        <span>{t('pages.checkout.orderNotePlaceholder')}</span>
        <span className="checkout-page__noteCounter" aria-live="polite">
          {t('pages.checkout.orderNoteCounter', {
            count: customerNote.length,
            max: CHECKOUT_CUSTOMER_NOTE_MAX_LENGTH,
          })}
        </span>
      </div>
    </div>
  </section>
);

export type CheckoutTaxInvoiceSectionProps = {
  t: Translate;
  taxInvoice: OrderInvoicePayload;
  onChangeTaxInvoice: (next: OrderInvoicePayload) => void;
};

export const CheckoutTaxInvoiceSection: React.FC<CheckoutTaxInvoiceSectionProps> = ({
  t,
  taxInvoice,
  onChangeTaxInvoice,
}) => {
  const [legalNameTouched, setLegalNameTouched] = React.useState(false);
  const invoiceRequested = Boolean(taxInvoice.invoiceRequested);
  const rfcValue = String(taxInvoice.taxRfc || '');
  const legalNameValue = String(taxInvoice.taxLegalName || '');
  const cfdiUseValue = String(taxInvoice.taxCfdiUse || 'G03');
  const postalCodeValue = String(taxInvoice.taxPostalCode || '');
  const regimeValue = String(taxInvoice.taxRegime || '');

  const rfcInvalid = Boolean(rfcValue.trim()) && !MEXICO_RFC_REGEX.test(rfcValue.trim().toUpperCase());
  const legalNameInvalid = Boolean(
    invoiceRequested
    && (legalNameTouched || Boolean(rfcValue.trim()) || Boolean(postalCodeValue.trim()))
    && !legalNameValue.trim(),
  );
  const postalInvalid = Boolean(postalCodeValue.trim()) && !MEXICO_POSTAL_CODE_REGEX.test(postalCodeValue.trim());
  const regimeInvalid = Boolean(regimeValue.trim()) && !MEXICO_TAX_REGIME_REGEX.test(regimeValue.trim());

  const cfdiOptions = React.useMemo(
    () => SAT_CFDI_USE_CODES.map((code) => ({
      value: code,
      label: t(`pages.orderInvoice.cfdiUses.${code}`, { defaultValue: code }),
    })),
    [t],
  );

  const updateField = <K extends keyof OrderInvoicePayload>(field: K, value: OrderInvoicePayload[K]) => {
    onChangeTaxInvoice({
      ...taxInvoice,
      [field]: value,
    });
  };

  return (
    <section
      className="checkout-page__sectionCard checkout-page__taxInvoiceCard"
      id="checkout-tax-invoice-card"
      data-checkout-tax-invoice="true"
      aria-label={t('pages.orderInvoice.taxSectionTitle')}
    >
      <div className="checkout-page__taxInvoiceToggleRow">
        <ShopCheckbox
          checked={invoiceRequested}
          ariaLabel={t('pages.checkout.taxInvoiceToggle')}
          onChange={(event) => {
            if (!event.target.checked) {
              setLegalNameTouched(false);
            }
            onChangeTaxInvoice({
              ...taxInvoice,
              invoiceRequested: event.target.checked,
              taxCfdiUse: taxInvoice.taxCfdiUse || 'G03',
            });
          }}
        >
          <span className="checkout-page__taxInvoiceToggleLabel">{t('pages.checkout.taxInvoiceToggle')}</span>
        </ShopCheckbox>
      </div>
      {invoiceRequested ? (
        <div className="checkout-page__taxInvoiceFields" data-checkout-tax-invoice-fields="true">
          <div className="checkout-page__taxInvoiceGrid">
            <label className="checkout-page__taxField">
              <span className="checkout-page__taxFieldLabel">{t('pages.orderInvoice.taxRfc')} *</span>
              <ShopInput
                value={rfcValue}
                maxLength={13}
                status={rfcInvalid ? 'error' : ''}
                placeholder={t('pages.orderInvoice.taxRfcPlaceholder')}
                aria-label={t('pages.orderInvoice.taxRfc')}
                aria-invalid={rfcInvalid || undefined}
                onChange={(event) => updateField('taxRfc', event.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 13))}
              />
              {rfcInvalid ? (
                <span className="checkout-page__taxFieldError" role="alert">{t('pages.orderInvoice.taxRfcInvalid')}</span>
              ) : null}
            </label>
            <label className="checkout-page__taxField">
              <span className="checkout-page__taxFieldLabel">{t('pages.orderInvoice.taxLegalName')} *</span>
              <ShopInput
                value={legalNameValue}
                maxLength={200}
                required
                status={legalNameInvalid ? 'error' : ''}
                placeholder={t('pages.orderInvoice.taxLegalNamePlaceholder')}
                aria-label={t('pages.orderInvoice.taxLegalName')}
                aria-invalid={legalNameInvalid || undefined}
                onBlur={() => setLegalNameTouched(true)}
                onChange={(event) => {
                  setLegalNameTouched(true);
                  updateField('taxLegalName', event.target.value.slice(0, 200));
                }}
              />
              {legalNameInvalid ? (
                <span className="checkout-page__taxFieldError" role="alert">{t('pages.orderInvoice.taxLegalNameRequired')}</span>
              ) : null}
            </label>
            <div className="checkout-page__taxField">
              <span className="checkout-page__taxFieldLabel" id="checkout-tax-cfdi-use-label">
                {t('pages.orderInvoice.taxCfdiUse')} *
              </span>
              <ShopSelect
                value={cfdiUseValue}
                ariaLabel={t('pages.orderInvoice.taxCfdiUse')}
                popupClassName="shop-mobile-popup-layer"
                popupZIndex={2700}
                options={cfdiOptions}
                onChange={(value) => updateField('taxCfdiUse', value || 'G03')}
              />
            </div>
            <label className="checkout-page__taxField">
              <span className="checkout-page__taxFieldLabel">{t('pages.orderInvoice.taxPostalCode')} *</span>
              <ShopInput
                value={postalCodeValue}
                maxLength={5}
                inputMode="numeric"
                status={postalInvalid ? 'error' : ''}
                placeholder={t('pages.orderInvoice.taxPostalCodePlaceholder')}
                aria-label={t('pages.orderInvoice.taxPostalCode')}
                aria-invalid={postalInvalid || undefined}
                onChange={(event) => updateField('taxPostalCode', event.target.value.replace(/\D+/g, '').slice(0, 5))}
              />
              {postalInvalid ? (
                <span className="checkout-page__taxFieldError" role="alert">{t('pages.orderInvoice.taxPostalCodeInvalid')}</span>
              ) : null}
            </label>
            <label className="checkout-page__taxField">
              <span className="checkout-page__taxFieldLabel">{t('pages.orderInvoice.taxRegime')}</span>
              <ShopInput
                value={regimeValue}
                maxLength={3}
                inputMode="numeric"
                status={regimeInvalid ? 'error' : ''}
                placeholder={t('pages.orderInvoice.taxRegimePlaceholder')}
                aria-label={t('pages.orderInvoice.taxRegime')}
                aria-invalid={regimeInvalid || undefined}
                onChange={(event) => updateField('taxRegime', event.target.value.replace(/\D+/g, '').slice(0, 3))}
              />
              {regimeInvalid ? (
                <span className="checkout-page__taxFieldError" role="alert">{t('pages.orderInvoice.taxRegimeInvalid')}</span>
              ) : null}
            </label>
          </div>
        </div>
      ) : null}
    </section>
  );
};

export type CheckoutBestCouponSuggestion = {
  id: number;
  name: string;
  discount: number;
};

export type CheckoutCouponAndSummarySectionProps = {
  t: Translate;
  isGuestCheckout: boolean;
  formatMoney: MoneyFmt;
  cartTotal: number;
  discountAmount: number;
  customerNote?: string;
  couponSelectLabel: string;
  couponOptions: ShopSelectOption[];
  selectedUserCouponId: number | null;
  couponSelectionErrorMessage: string | null;
  couponQuoteErrorMessage?: string | null;
  couponQuoteLoading?: boolean;
  onRetryCouponQuote?: () => void;
  bestCouponSuggestion?: CheckoutBestCouponSuggestion | null;
  onApplyBestCoupon?: () => void;
  selectedCouponName?: string | null;
  selectedIsBestCoupon: boolean;
  showCouponRulesNotMet: boolean;
  promoCode?: string;
  promoCodeApplying?: boolean;
  promoCodeFeedback?: { type: 'success' | 'error' | 'warning'; text: string } | null;
  onChangePromoCode?: (value: string) => void;
  onApplyPromoCode?: () => void | Promise<void>;
  giftEligible?: boolean;
  giftUnlocked?: boolean;
  giftName?: string;
  giftBannerDismissed?: boolean;
  onDismissGiftBanner?: () => void;
  shippingQuoteReady: boolean;
  shippingFeeText: string;
  shippingPolicyText: string;
  shippingQuotePending: boolean;
  shippingQuoteUnavailable: boolean;
  shippingQuoteFallbackActive: boolean;
  shippingQuoteAlertDescription?: string | null;
  payableAmountText: string;
  onSelectCoupon: (value: string | undefined) => void;
};

export const CheckoutCouponAndSummarySection: React.FC<CheckoutCouponAndSummarySectionProps> = ({
  t,
  isGuestCheckout,
  formatMoney,
  cartTotal,
  discountAmount,
  customerNote = '',
  couponSelectLabel,
  couponOptions,
  selectedUserCouponId,
  couponSelectionErrorMessage,
  couponQuoteErrorMessage = null,
  couponQuoteLoading = false,
  onRetryCouponQuote,
  bestCouponSuggestion = null,
  onApplyBestCoupon,
  selectedCouponName,
  selectedIsBestCoupon,
  showCouponRulesNotMet,
  promoCode = '',
  promoCodeApplying = false,
  promoCodeFeedback = null,
  onChangePromoCode,
  onApplyPromoCode,
  giftEligible = false,
  giftUnlocked = false,
  giftName = '',
  giftBannerDismissed = false,
  onDismissGiftBanner,
  shippingQuoteReady,
  shippingFeeText,
  shippingPolicyText,
  shippingQuotePending,
  shippingQuoteUnavailable,
  shippingQuoteFallbackActive,
  shippingQuoteAlertDescription,
  payableAmountText,
  onSelectCoupon,
}) => {
  const billingContext = React.useContext(CheckoutBillingContext);
  const appliedGuestPromoCode = isGuestCheckout ? String(billingContext.appliedGuestPromoCode || '').trim() : '';
  const appliedAuthPromoCode = !isGuestCheckout ? String(billingContext.appliedAuthPromoCode || '').trim() : '';
  const appliedPromoCode = isGuestCheckout ? appliedGuestPromoCode : appliedAuthPromoCode;
  const onRemoveGuestPromoCode = isGuestCheckout ? billingContext.onRemoveGuestPromoCode : undefined;
  const onRemovePromoCode = isGuestCheckout ? billingContext.onRemoveGuestPromoCode : billingContext.onRemoveAuthPromoCode;
  const loyaltyPointsBalance = !isGuestCheckout && typeof billingContext.loyaltyPointsBalance === 'number'
    ? Math.max(0, Math.floor(billingContext.loyaltyPointsBalance))
    : null;
  const loyaltyRewardCatalog = !isGuestCheckout && Array.isArray(billingContext.loyaltyRewardCatalog)
    ? billingContext.loyaltyRewardCatalog
    : [];
  const redeemingLoyaltyCode = !isGuestCheckout ? (billingContext.redeemingLoyaltyCode || null) : null;
  const loyaltyRedeemFeedback = !isGuestCheckout ? (billingContext.loyaltyRedeemFeedback || null) : null;
  const onRedeemLoyaltyReward = !isGuestCheckout ? billingContext.onRedeemLoyaltyReward : undefined;
  const cartSubtotalMxn = typeof billingContext.cartSubtotalMxn === 'number' && Number.isFinite(billingContext.cartSubtotalMxn)
    ? Math.max(0, billingContext.cartSubtotalMxn)
    : Math.max(0, Number.isFinite(cartTotal) ? cartTotal : 0);
  const sortedLoyaltyRewards = React.useMemo(
    () => [...loyaltyRewardCatalog].sort((a, b) => a.pointsCost - b.pointsCost),
    [loyaltyRewardCatalog],
  );
  const affordableLoyaltyRewards = React.useMemo(
    () => (loyaltyPointsBalance === null
      ? []
      : sortedLoyaltyRewards.filter((reward) => reward.pointsCost <= loyaltyPointsBalance)),
    [loyaltyPointsBalance, sortedLoyaltyRewards],
  );
  const {
    readyLoyaltyRewards,
    needsMoreSpendLoyaltyRewards,
    bestReadyLoyaltyRewardCode,
  } = React.useMemo(() => {
    const ready: LoyaltyRewardOption[] = [];
    const needsMore: Array<{ reward: LoyaltyRewardOption; remainingMxn: number }> = [];
    for (const reward of affordableLoyaltyRewards) {
      const thresholdMxn = Number(reward.thresholdAmount ?? 0);
      const hasThreshold = Number.isFinite(thresholdMxn) && thresholdMxn > 0;
      if (hasThreshold && cartSubtotalMxn + 0.0001 < thresholdMxn) {
        needsMore.push({
          reward,
          remainingMxn: Math.max(0, Math.round((thresholdMxn - cartSubtotalMxn) * 100) / 100),
        });
      } else {
        ready.push(reward);
      }
    }
    let bestCode: string | null = null;
    let bestReduction = -1;
    for (const reward of ready) {
      const reduction = Number(reward.reductionAmount ?? 0);
      if (reduction > bestReduction) {
        bestReduction = reduction;
        bestCode = reward.code;
      }
    }
    return {
      readyLoyaltyRewards: ready,
      needsMoreSpendLoyaltyRewards: needsMore,
      bestReadyLoyaltyRewardCode: bestCode,
    };
  }, [affordableLoyaltyRewards, cartSubtotalMxn]);
  const cheapestLoyaltyReward = sortedLoyaltyRewards[0] || null;
  const loyaltyRedeemBox = !isGuestCheckout
    && loyaltyPointsBalance !== null
    && sortedLoyaltyRewards.length > 0
    && onRedeemLoyaltyReward ? (
      <div className="checkout-page__loyaltyRedeem" data-checkout-loyalty-redeem="true">
        <div className="checkout-page__loyaltyRedeemHead">
          <span className="checkout-page__loyaltyRedeemTitle">
            <ShopIcon path={SI.star} className="checkout-page__loyaltyRedeemIcon" />
            <span>{t('pages.checkout.loyaltyRedeemTitle')}</span>
          </span>
          <span data-checkout-loyalty-balance="true">
            <ShopTag color="green">
              {t('pages.checkout.loyaltyRedeemBalance', { points: loyaltyPointsBalance })}
            </ShopTag>
          </span>
        </div>
        {affordableLoyaltyRewards.length > 0 ? (
          <div className="checkout-page__loyaltyRedeemGroups">
            {readyLoyaltyRewards.length > 0 ? (
              <div
                className="checkout-page__loyaltyRedeemActions"
                data-checkout-loyalty-ready-group="true"
              >
                {readyLoyaltyRewards.map((reward) => {
                  const isBestReady = reward.code === bestReadyLoyaltyRewardCode;
                  const thresholdMxn = Number(reward.thresholdAmount ?? 0);
                  const hasMinSpend = Number.isFinite(thresholdMxn) && thresholdMxn > 0;
                  return (
                    <div
                      key={reward.code}
                      className={`checkout-page__loyaltyRedeemOption${isBestReady ? ' checkout-page__loyaltyRedeemOption--best' : ''}`}
                      data-checkout-loyalty-option={reward.code}
                      data-checkout-loyalty-eligible="true"
                      data-checkout-loyalty-best={isBestReady ? 'true' : undefined}
                    >
                      <ShopButton
                        size="small"
                        type={isBestReady ? 'primary' : 'default'}
                        className={`checkout-page__loyaltyRedeemBtn${isBestReady ? ' checkout-page__loyaltyRedeemBtn--best' : ''}`}
                        data-checkout-loyalty-redeem-btn={reward.code}
                        loading={redeemingLoyaltyCode === reward.code}
                        disabled={Boolean(redeemingLoyaltyCode)}
                        onClick={() => { void onRedeemLoyaltyReward(reward.code); }}
                      >
                        {t('pages.checkout.loyaltyRedeemButton', {
                          points: reward.pointsCost,
                          amount: formatMoney(reward.reductionAmount),
                        })}
                      </ShopButton>
                      {hasMinSpend ? (
                        <span
                          className="checkout-page__loyaltyRedeemMeta"
                          data-checkout-loyalty-min-spend={reward.code}
                        >
                          {t('pages.checkout.loyaltyRedeemMinSpend', {
                            amount: formatMoney(thresholdMxn),
                          })}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
            {needsMoreSpendLoyaltyRewards.length > 0 ? (
              <div
                className="checkout-page__loyaltyRedeemActions checkout-page__loyaltyRedeemActions--locked"
                data-checkout-loyalty-locked-group="true"
              >
                {needsMoreSpendLoyaltyRewards.map(({ reward, remainingMxn }) => {
                  const thresholdMxn = Number(reward.thresholdAmount ?? 0);
                  const hasMinSpend = Number.isFinite(thresholdMxn) && thresholdMxn > 0;
                  return (
                    <div
                      key={reward.code}
                      className="checkout-page__loyaltyRedeemOption checkout-page__loyaltyRedeemOption--locked"
                      data-checkout-loyalty-option={reward.code}
                      data-checkout-loyalty-eligible="false"
                    >
                      <ShopButton
                        size="small"
                        type="default"
                        className="checkout-page__loyaltyRedeemBtn checkout-page__loyaltyRedeemBtn--locked"
                        data-checkout-loyalty-redeem-btn={reward.code}
                        disabled
                        aria-disabled="true"
                      >
                        {t('pages.checkout.loyaltyRedeemButton', {
                          points: reward.pointsCost,
                          amount: formatMoney(reward.reductionAmount),
                        })}
                      </ShopButton>
                      <div className="checkout-page__loyaltyRedeemMetaRow">
                        {hasMinSpend ? (
                          <span
                            className="checkout-page__loyaltyRedeemMeta"
                            data-checkout-loyalty-min-spend={reward.code}
                          >
                            {t('pages.checkout.loyaltyRedeemMinSpend', {
                              amount: formatMoney(thresholdMxn),
                            })}
                          </span>
                        ) : null}
                        <span
                          className="checkout-page__loyaltyRedeemAddMore"
                          data-checkout-loyalty-add-more={reward.code}
                        >
                          {t('pages.checkout.loyaltyRedeemAddMore', {
                            amount: formatMoney(remainingMxn),
                          })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : cheapestLoyaltyReward ? (
          <span className="checkout-page__loyaltyRedeemInsufficient" data-checkout-loyalty-insufficient="true">
            {t('pages.checkout.loyaltyRedeemInsufficient', {
              needed: Math.max(1, cheapestLoyaltyReward.pointsCost - loyaltyPointsBalance),
            })}
          </span>
        ) : null}
        {loyaltyRedeemFeedback ? (
          <ShopAlert
            type={loyaltyRedeemFeedback.type}
            showIcon
            role={loyaltyRedeemFeedback.type === 'error' || loyaltyRedeemFeedback.type === 'warning' ? 'alert' : 'status'}
            message={loyaltyRedeemFeedback.text}
          />
        ) : null}
      </div>
    ) : null;
  const showGiftRewardBanner = Boolean(giftEligible && giftUnlocked && !giftBannerDismissed);
  const giftCloseLabel = t('common.close', { defaultValue: 'Close' });
  const giftRewardBanner = showGiftRewardBanner ? (
    <div
      className="checkout-page__giftBanner"
      data-checkout-gift-reward-banner="true"
      role="status"
      aria-live="polite"
    >
      <span className="checkout-page__giftBannerIcon" aria-hidden="true">
        <ShopIcon path={SI.gift} />
      </span>
      <div className="checkout-page__giftBannerBody">
        <div className="checkout-page__giftBannerHeader">
          <span className="checkout-page__text checkout-page__text--strong">
            {t('pages.checkout.giftModalTitle')}
          </span>
          <ShopTag color="green">{t('pages.checkout.giftUnlocked', { gift: giftName })}</ShopTag>
        </div>
        <span className="checkout-page__text checkout-page__text--secondary">
          {t('pages.checkout.giftModalText', { gift: giftName })}
        </span>
      </div>
      {onDismissGiftBanner ? (
        <ShopButton
          type="text"
          size="small"
          className="checkout-page__giftBannerDismiss"
          data-checkout-gift-banner-dismiss="true"
          icon={<ShopIcon path={SI.close} />}
          aria-label={giftCloseLabel}
          title={giftCloseLabel}
          onClick={onDismissGiftBanner}
        />
      ) : null}
    </div>
  ) : null;

  const promoCodeBox = onChangePromoCode && onApplyPromoCode ? (
    <div className="checkout-page__promoCodeBox">
      <label className="checkout-page__promoCodeLabel" htmlFor="checkout-promo-code-input">
        {t('pages.checkout.promoCodeLabel')}
      </label>
      <div className="checkout-page__promoCodeRow">
        <ShopInput
          id="checkout-promo-code-input"
          className="checkout-page__promoCodeInput"
          value={promoCode}
          maxLength={64}
          placeholder={t('pages.checkout.promoCodePlaceholder')}
          aria-label={t('pages.checkout.promoCodeLabel')}
          title={t('pages.checkout.promoCodeLabel')}
          disabled={promoCodeApplying}
          onChange={(event) => onChangePromoCode(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void onApplyPromoCode();
            }
          }}
        />
        <ShopButton
          type="primary"
          className="checkout-page__promoCodeBtn"
          loading={promoCodeApplying}
          disabled={promoCodeApplying}
          onClick={() => void onApplyPromoCode()}
        >
          {promoCodeApplying
            ? (isGuestCheckout ? t('pages.checkout.promoCodeChecking') : t('pages.checkout.promoCodeApplying'))
            : t('pages.checkout.promoCodeApply')}
        </ShopButton>
        {appliedPromoCode && onRemovePromoCode ? (
          <ShopButton
            type="default"
            className="checkout-page__promoCodeRemoveBtn"
            data-checkout-promo-remove="true"
            disabled={promoCodeApplying}
            onClick={onRemovePromoCode}
          >
            {t('pages.checkout.promoCodeRemove')}
          </ShopButton>
        ) : null}
      </div>
      {promoCodeFeedback ? (
        <ShopAlert
          type={promoCodeFeedback.type}
          showIcon
          role={promoCodeFeedback.type === 'error' ? 'alert' : 'status'}
          message={promoCodeFeedback.text}
        />
      ) : null}
    </div>
  ) : null;

  if (!isGuestCheckout) {
    return (
      <section className="checkout-page__sectionCard" id="checkout-coupon-card" aria-label={t('pages.checkout.coupon')}>
        <div className="shop-panel__head">
          <div className="shop-panel__title">{t('pages.checkout.coupon')}</div>
        </div>
        {giftRewardBanner}
        {promoCodeBox}
        {loyaltyRedeemBox}
        <ShopSelect
          allowClear
          className="checkout-page__couponSelect"
          placeholder={t('pages.checkout.selectCoupon')}
          value={selectedUserCouponId != null ? String(selectedUserCouponId) : undefined}
          popupClassName="shop-mobile-popup-layer"
          popupZIndex={2700}
          ariaLabel={couponSelectLabel}
          title={couponSelectLabel}
          onChange={onSelectCoupon}
          options={couponOptions}
        />
        {couponSelectionErrorMessage ? (
          <ShopAlert
            type="warning"
            showIcon
            className="checkout-page__couponAlert"
            message={couponSelectionErrorMessage}
          />
        ) : null}
        {couponQuoteErrorMessage
          && !couponSelectionErrorMessage
          && couponQuoteErrorMessage !== shippingQuoteAlertDescription ? (
          <ShopAlert
            type="warning"
            showIcon
            className="checkout-page__couponAlert"
            data-checkout-coupon-quote-error="true"
            message={couponQuoteErrorMessage}
            action={onRetryCouponQuote ? (
              <ShopButton
                size="small"
                loading={couponQuoteLoading}
                onClick={onRetryCouponQuote}
                aria-label={t('messages.retry')}
                title={t('messages.retry')}
              >
                {t('messages.retry')}
              </ShopButton>
            ) : undefined}
          />
        ) : null}
        {bestCouponSuggestion && onApplyBestCoupon ? (
          <ShopAlert
            type="info"
            showIcon
            className="checkout-page__couponAlert"
            data-checkout-best-coupon-suggestion="true"
            message={t('pages.checkout.bestCouponAvailableTitle', {
              name: bestCouponSuggestion.name,
              defaultValue: 'Better coupon available: {name}',
            })}
            description={t('pages.checkout.bestCouponAvailableDesc', {
              amount: formatMoney(bestCouponSuggestion.discount),
              defaultValue: 'Apply this coupon to save {amount} on this order.',
            })}
            action={(
              <ShopButton
                size="small"
                type="primary"
                data-checkout-apply-best-coupon="true"
                onClick={onApplyBestCoupon}
                aria-label={t('pages.checkout.applyBestCoupon', {
                  amount: formatMoney(bestCouponSuggestion.discount),
                  defaultValue: 'Apply best coupon (save {amount})',
                })}
                title={t('pages.checkout.applyBestCoupon', {
                  amount: formatMoney(bestCouponSuggestion.discount),
                  defaultValue: 'Apply best coupon (save {amount})',
                })}
              >
                {t('pages.checkout.applyBestCoupon', {
                  amount: formatMoney(bestCouponSuggestion.discount),
                  defaultValue: 'Apply best coupon (save {amount})',
                })}
              </ShopButton>
            )}
          />
        ) : null}
        {selectedCouponName && discountAmount > 0 ? (
          <ShopAlert
            type="success"
            showIcon
            className="checkout-page__couponAlert"
            message={selectedIsBestCoupon
              ? t('pages.checkout.bestCouponApplied', { name: selectedCouponName })
              : t('pages.checkout.couponAutoApplied', { name: selectedCouponName })}
            description={t('pages.checkout.couponSavings', { amount: formatMoney(discountAmount) })}
          />
        ) : null}
        {showCouponRulesNotMet ? (
          <div className="checkout-page__couponRules">
            <span className="checkout-page__text checkout-page__text--secondary">{t('pages.checkout.couponRulesNotMet')}</span>
          </div>
        ) : null}
        <CheckoutOrderSummaryLines
          t={t}
          isGuestCheckout={false}
          cartTotal={cartTotal}
          discountAmount={discountAmount}
          showDiscount
          guestPromoCode={appliedAuthPromoCode}
          customerNote={customerNote}
          formatMoney={formatMoney}
          shippingQuoteReady={shippingQuoteReady}
          shippingFeeText={shippingFeeText}
          shippingPolicyText={shippingPolicyText}
          shippingQuotePending={shippingQuotePending}
          shippingQuoteUnavailable={shippingQuoteUnavailable}
          shippingQuoteFallbackActive={shippingQuoteFallbackActive}
          shippingQuoteAlertDescription={shippingQuoteAlertDescription}
          couponQuoteLoading={couponQuoteLoading}
          onRetryCouponQuote={onRetryCouponQuote}
          payableAmountText={payableAmountText}
        />
      </section>
    );
  }

  return (
    <section className="checkout-page__sectionCard" id="checkout-coupon-card" aria-label={t('pages.checkout.orderSummary')}>
      <div className="shop-panel__head">
        <div className="shop-panel__title">{t('pages.checkout.orderSummary')}</div>
      </div>
      {giftRewardBanner}
      {promoCodeBox}
      <CheckoutOrderSummaryLines
        t={t}
        isGuestCheckout
        cartTotal={cartTotal}
        discountAmount={discountAmount}
        showDiscount={discountAmount > 0}
        guestPromoCode={appliedGuestPromoCode}
        customerNote={customerNote}
        formatMoney={formatMoney}
        shippingQuoteReady={shippingQuoteReady}
        shippingFeeText={shippingFeeText}
        shippingPolicyText={shippingPolicyText}
        shippingQuotePending={shippingQuotePending}
        shippingQuoteUnavailable={shippingQuoteUnavailable}
        shippingQuoteFallbackActive={shippingQuoteFallbackActive}
        shippingQuoteAlertDescription={shippingQuoteAlertDescription}
        payableAmountText={payableAmountText}
      />
    </section>
  );
};
