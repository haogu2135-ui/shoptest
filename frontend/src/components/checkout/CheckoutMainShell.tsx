import React, { useMemo } from 'react';
import { Form } from 'antd';
import type { FormInstance } from 'antd/es/form';
import type { NavigateFunction } from 'react-router-dom';
import ShopBreadcrumb from '../ShopBreadcrumb';
import ShopConfirm from '../ShopConfirm';
import {
  normalizeCheckoutPostalCode,
  type CheckoutCouponOpportunity,
  type CheckoutCouponSelectOption,
  type CheckoutFormSnapshot,
  type CheckoutFormValues,
  type CheckoutMoneyFormatter,
  type CheckoutTranslationFn,
  type CheckoutValidationField,
} from '../../utils/checkoutHelpers';
import type { CartBenefitTarget } from '../../utils/cartBenefits';
import type { PaymentMethodDetail } from '../../utils/paymentMethods';
import { productImageFallback as checkoutImageFallback, resolveProductImage as resolveCheckoutImage } from '../../utils/productMedia';
import type { Language } from '../../i18n';
import type { CartItem, CouponQuote, OrderCustomer, ProductPublic as Product, UserAddress, UserCoupon } from '../../types';
import type { ShopCascaderOption } from '../ShopCascader';
import {
  type CheckoutCoachItem,
  type CheckoutDeliveryPromiseView,
  CheckoutHeroSection,
  CheckoutStepProgress,
  type CheckoutHighlightCard,
  type CheckoutReadinessItem,
  CheckoutSummaryStrip,
  CheckoutConfirmationBand,
  CheckoutTrustBar,
  CheckoutBenefitStrip,
  CheckoutSupportCoachPanel,
} from './CheckoutConversionSections';
import {
  CheckoutItemsCard,
  CheckoutExpressPaymentGrid,
  CheckoutSubmitPaymentSection,
  CheckoutGuestContactSection,
  CheckoutAddressSection,
  CheckoutOrderNoteSection,
  CheckoutCouponAndSummarySection,
  type CheckoutBestCouponSuggestion,
} from './CheckoutFormSections';

type CheckoutRequiredNextAction = { key: string; text: string };
type CheckoutStatusAnnouncement = { id: number; text: string };
type CheckoutAutoSelectedQuoteRef = React.MutableRefObject<{ cartKey: string; couponId: number } | null>;

/** Ready-to-pay checkout form shell: hero, rails, items, address/coupon form, sticky pay. */
export type CheckoutMainShellProps = {
  language: Language;
  t: CheckoutTranslationFn;
  checkoutHeroHighlights: CheckoutHighlightCard[];
  checkoutSummaryCards: CheckoutHighlightCard[];
  checkoutBlockingAction: CheckoutRequiredNextAction | null;
  checkoutNextAction: CheckoutRequiredNextAction | null;
  checkoutReadinessScore: number;
  checkoutItemCount: number;
  payableAmountText: string;
  shippingQuoteReady: boolean;
  selectedPaymentDetail?: PaymentMethodDetail;
  submitting: boolean;
  checkoutSubmitDisabled: boolean;
  checkoutConfirmationActionLabel: string;
  checkoutSubmitActionLabel: string;
  checkoutSubmitTooltip: string;
  checkoutNextActionLabel: string;
  shippingFeeText: string;
  handleCheckoutNextAction: () => void;
  form: FormInstance<CheckoutFormValues>;
  paymentMethodsAvailable: boolean;
  paymentChannelsError: string | null;
  paymentUnavailableRecoveryActions: React.ReactNode;
  paymentMethodDetails: PaymentMethodDetail[];
  watchedPaymentMethod?: string;
  recommendedPaymentMethod?: string | null;
  selectCheckoutPaymentMethod: (methodValue: string) => void;
  handlePaymentMethodKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, methodValue: string) => void;
  freeShippingRemaining: number;
  freeShippingPercent: number;
  formatMoney: CheckoutMoneyFormatter;
  deliveryPromise: CheckoutDeliveryPromiseView;
  giftEligible: boolean;
  giftUnlocked: boolean;
  giftRemaining: number;
  giftProgress: number;
  giftName: string;
  giftCelebrationOpen?: boolean;
  setGiftCelebrationOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  giftConfirmActionLabel?: string;
  giftBannerDismissed?: boolean;
  onDismissGiftBanner?: () => void;
  rollbackConfirmOpen: boolean;
  cancelingPayment: boolean;
  createdOrder: OrderCustomer | null;
  handleRollbackConfirm: () => void | Promise<void>;
  setRollbackConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>;
  supportPanelOpen: boolean;
  handleSupportPanelToggle: (event: React.SyntheticEvent<HTMLDetailsElement>) => void;
  savingsCoachItems: CheckoutCoachItem[];
  addOnTarget: CartBenefitTarget | null;
  cartItems: CartItem[];
  checkoutSavingsAddOnsActionLabel: string;
  scrollToAddOns: () => void;
  addSuggestedProduct: (product: Product) => Promise<void>;
  couponOpportunity: CheckoutCouponOpportunity | null;
  couponOpportunityActionLabel: string;
  handleCouponOpportunityAction: () => void;
  checkoutReadinessItems: CheckoutReadinessItem[];
  checkoutReadinessActionLabel: string;
  checkoutCoachActionLabel: string;
  checkoutCartItemName: (item: Pick<CartItem, 'productId' | 'productName'>) => string;
  navigate: NavigateFunction;
  checkoutFormSnapshot: CheckoutFormSnapshot;
  handleSubmit: (values: CheckoutFormValues) => void | Promise<void>;
  closeCheckoutRegionCascader: () => void;
  updateCheckoutValidationAnnouncement: (fields: CheckoutValidationField[]) => void;
  focusFirstCheckoutValidationError: (fields: CheckoutValidationField[]) => void;
  mergeCheckoutFormSnapshot: (updates: CheckoutFormSnapshot, preserveHydratedValues?: boolean) => void;
  handleCheckoutFormFocusCapture: React.FocusEventHandler<HTMLElement>;
  handleCheckoutFormPointerDownCapture: React.PointerEventHandler<HTMLElement>;
  checkoutStatusAnnouncement: CheckoutStatusAnnouncement | null;
  checkoutValidationAnnouncement: string;
  isGuestCheckout: boolean;
  renderCheckoutFieldErrorExtra: (fieldName: string) => React.ReactNode;
  addresses: UserAddress[];
  addressLoadFailed: boolean;
  selectedAddressId: number | 'new';
  editingAddressId?: number | null;
  editingAddressIsDefault?: boolean;
  savingEditedAddress?: boolean;
  deletingAddressId?: number | null;
  onStartEditAddress?: (address: UserAddress) => void;
  onCancelEditAddress?: () => void;
  onSaveEditedAddress?: () => void | Promise<void>;
  onToggleEditingAddressIsDefault?: (checked: boolean) => void;
  onDeleteAddress?: (addressId: number) => void | Promise<void>;
  saveNewAddressToBook?: boolean;
  setNewAddressAsDefault?: boolean;
  onToggleSaveNewAddressToBook?: (checked: boolean) => void;
  onToggleSetNewAddressAsDefault?: (checked: boolean) => void;
  checkoutAddressGroupLabel: string;
  regionOptions: ShopCascaderOption[];
  regionOptionsLoading: boolean;
  checkoutRegionInputLabel: string;
  checkoutRegionCascaderOpen: boolean;
  setCheckoutReloadKey: React.Dispatch<React.SetStateAction<number>>;
  setSelectedAddressId: React.Dispatch<React.SetStateAction<number | 'new'>>;
  handleCheckoutAddressKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, addressId: number | 'new') => void;
  loadCheckoutRegionOptions: () => void | Promise<unknown>;
  setCheckoutRegionCascaderVisibility: (open: boolean) => void;
  handleCheckoutPhoneBlur: React.FocusEventHandler<HTMLInputElement>;
  cartTotal: number;
  discountAmount: number;
  checkoutCouponSelectLabel: string;
  checkoutCouponSelectOptions: CheckoutCouponSelectOption[];
  selectedUserCouponId: number | null;
  couponSelectionErrorMessage: string | null;
  couponQuoteErrorMessage?: string | null;
  couponQuoteLoading?: boolean;
  onRetryCouponQuote?: () => void;
  bestCouponSuggestion?: CheckoutBestCouponSuggestion | null;
  onApplyBestCoupon?: () => void;
  selectedCoupon?: UserCoupon | null;
  selectedIsBestCoupon: boolean;
  couponQuote: CouponQuote | null;
  availableCoupons: UserCoupon[];
  calculateCouponDiscount: (coupon: UserCoupon) => number;
  shippingPolicyText: string;
  shippingQuotePending: boolean;
  shippingQuoteUnavailable: boolean;
  shippingQuoteFallbackActive: boolean;
  shippingQuoteAlertDescription?: string | null;
  couponAutoSelectedQuoteRef: CheckoutAutoSelectedQuoteRef;
  setCouponManuallyChanged: React.Dispatch<React.SetStateAction<boolean>>;
  setCouponQuoteErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
  setCouponSelectionErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedUserCouponId: React.Dispatch<React.SetStateAction<number | null>>;
  paymentChannelsLoading: boolean;
  reloadPaymentChannels: () => void;
  openSupport: () => void;
  shippingStepDone?: boolean;
  paymentStepDone?: boolean;
  confirmStepReady?: boolean;
  customerNote?: string;
  onChangeCustomerNote?: (next: string) => void;
  promoCode?: string;
  promoCodeApplying?: boolean;
  promoCodeFeedback?: { type: 'success' | 'error' | 'warning'; text: string } | null;
  onChangePromoCode?: (value: string) => void;
  onApplyPromoCode?: () => void | Promise<void>;
};

export const CheckoutMainShell: React.FC<CheckoutMainShellProps> = (props) => {
  const {
    language,
    t,
    checkoutHeroHighlights,
    checkoutSummaryCards,
    checkoutBlockingAction,
    checkoutNextAction,
    checkoutReadinessScore,
    checkoutItemCount,
    payableAmountText,
    shippingQuoteReady,
    selectedPaymentDetail,
    submitting,
    checkoutSubmitDisabled,
    checkoutConfirmationActionLabel,
    checkoutSubmitActionLabel,
    checkoutSubmitTooltip,
    checkoutNextActionLabel,
    shippingFeeText,
    handleCheckoutNextAction,
    form,
    paymentMethodsAvailable,
    paymentChannelsError,
    paymentUnavailableRecoveryActions,
    paymentMethodDetails,
    watchedPaymentMethod,
    recommendedPaymentMethod,
    selectCheckoutPaymentMethod,
    handlePaymentMethodKeyDown,
    freeShippingRemaining,
    freeShippingPercent,
    formatMoney,
    deliveryPromise,
    giftEligible,
    giftUnlocked,
    giftRemaining,
    giftProgress,
    giftName,
    giftBannerDismissed = false,
    onDismissGiftBanner,
    rollbackConfirmOpen,
    cancelingPayment,
    createdOrder,
    handleRollbackConfirm,
    setRollbackConfirmOpen,
    supportPanelOpen,
    handleSupportPanelToggle,
    savingsCoachItems,
    addOnTarget,
    cartItems,
    checkoutSavingsAddOnsActionLabel,
    scrollToAddOns,
    addSuggestedProduct,
    couponOpportunity,
    couponOpportunityActionLabel,
    handleCouponOpportunityAction,
    checkoutReadinessItems,
    checkoutReadinessActionLabel,
    checkoutCoachActionLabel,
    checkoutCartItemName,
    navigate,
    checkoutFormSnapshot,
    handleSubmit,
    closeCheckoutRegionCascader,
    updateCheckoutValidationAnnouncement,
    focusFirstCheckoutValidationError,
    mergeCheckoutFormSnapshot,
    handleCheckoutFormFocusCapture,
    handleCheckoutFormPointerDownCapture,
    checkoutStatusAnnouncement,
    checkoutValidationAnnouncement,
    isGuestCheckout,
    renderCheckoutFieldErrorExtra,
    addresses,
    addressLoadFailed,
    selectedAddressId,
    editingAddressId = null,
    editingAddressIsDefault = false,
    savingEditedAddress = false,
    deletingAddressId = null,
    onStartEditAddress,
    onCancelEditAddress,
    onSaveEditedAddress,
    onToggleEditingAddressIsDefault,
    onDeleteAddress,
    saveNewAddressToBook = false,
    setNewAddressAsDefault = false,
    onToggleSaveNewAddressToBook,
    onToggleSetNewAddressAsDefault,
    checkoutAddressGroupLabel,
    regionOptions,
    regionOptionsLoading,
    checkoutRegionInputLabel,
    checkoutRegionCascaderOpen,
    setCheckoutReloadKey,
    setSelectedAddressId,
    handleCheckoutAddressKeyDown,
    loadCheckoutRegionOptions,
    setCheckoutRegionCascaderVisibility,
    handleCheckoutPhoneBlur,
    cartTotal,
    discountAmount,
    checkoutCouponSelectLabel,
    checkoutCouponSelectOptions,
    selectedUserCouponId,
    couponSelectionErrorMessage,
    couponQuoteErrorMessage = null,
    couponQuoteLoading = false,
    onRetryCouponQuote,
    bestCouponSuggestion = null,
    onApplyBestCoupon,
    selectedCoupon,
    selectedIsBestCoupon,
    couponQuote,
    availableCoupons,
    calculateCouponDiscount,
    shippingPolicyText,
    shippingQuotePending,
    shippingQuoteUnavailable,
    shippingQuoteFallbackActive,
    shippingQuoteAlertDescription,
    couponAutoSelectedQuoteRef,
    setCouponManuallyChanged,
    setCouponQuoteErrorMessage,
    setCouponSelectionErrorMessage,
    setSelectedUserCouponId,
    paymentChannelsLoading,
    reloadPaymentChannels,
    openSupport,
    shippingStepDone = false,
    paymentStepDone = false,
    confirmStepReady = false,
    customerNote = '',
    onChangeCustomerNote,
    promoCode = '',
    promoCodeApplying = false,
    promoCodeFeedback = null,
    onChangePromoCode,
    onApplyPromoCode,

  } = props;

  const submitButtonContent = useMemo(() => {
    if (!shippingQuoteReady) {
      return <span className="checkout-page__submitAmountPending">{shippingFeeText}</span>;
    }
    const amountText = payableAmountText;
    const label = t('pages.checkout.submitWithAmount', { amount: amountText });
    const parts = label.split(amountText);
    if (parts.length <= 1) {
      return label;
    }
    return (
      <span className="checkout-page__submitAmountLabel">
        {parts.map((part: string, index: number) => (
          <React.Fragment key={`${part}-${index}`}>
            {part}
            {index < parts.length - 1 ? <span className="commerce-money">{amountText}</span> : null}
          </React.Fragment>
        ))}
      </span>
    );
  }, [payableAmountText, shippingFeeText, shippingQuoteReady, t]);

  return (

    <div className={`checkout-page checkout-page--${language}`}>
      <ShopBreadcrumb
        ariaLabel={t('pages.checkout.title')}
        items={[
          { key: 'home', label: t('nav.ariaHome'), path: '/' },
          { key: 'cart', label: t('pages.cart.title'), path: '/cart' },
          { key: 'checkout', label: t('pages.checkout.title') },
        ]}
      />
      <CheckoutStepProgress
        t={t}
        shippingDone={shippingStepDone}
        paymentDone={paymentStepDone}
        confirmReady={confirmStepReady}
      />
      <CheckoutHeroSection t={t} highlights={checkoutHeroHighlights} />
      <CheckoutSummaryStrip cards={checkoutSummaryCards} />

      <CheckoutConfirmationBand
        t={t}
        checkoutBlockingAction={checkoutBlockingAction}
        checkoutNextAction={checkoutNextAction}
        checkoutReadinessScore={checkoutReadinessScore}
        checkoutItemCount={checkoutItemCount}
        payableAmountText={payableAmountText}
        shippingQuoteReady={shippingQuoteReady}
        selectedPaymentTitle={selectedPaymentDetail?.title}
        submitting={submitting}
        checkoutSubmitDisabled={checkoutSubmitDisabled}
        checkoutConfirmationActionLabel={checkoutConfirmationActionLabel}
        checkoutSubmitActionLabel={checkoutSubmitActionLabel}
        checkoutSubmitTooltip={checkoutSubmitTooltip}
        checkoutNextActionLabel={checkoutNextActionLabel}
        shippingFeeText={shippingFeeText}
        onNextAction={handleCheckoutNextAction}
        onSubmit={() => form.submit()}
      />

      <CheckoutTrustBar t={t} />

      <CheckoutBenefitStrip
        t={t}
        freeShippingRemaining={freeShippingRemaining}
        freeShippingPercent={freeShippingPercent}
        formatMoney={formatMoney}
        deliveryPromise={deliveryPromise}
        giftEligible={giftEligible}
        giftUnlocked={giftUnlocked}
        giftRemaining={giftRemaining}
        giftProgress={giftProgress}
        giftName={giftName}
      />

      <ShopConfirm
        open={rollbackConfirmOpen}
        title={t('pages.checkout.rollbackPaymentTitle')}
        description={t('pages.checkout.rollbackPaymentContent')}
        okText={t('pages.checkout.rollbackPaymentAction')}
        cancelText={t('common.cancel')}
        confirmLoading={cancelingPayment}
        okButtonProps={{
          danger: true,
          'aria-label': createdOrder
            ? `${t('pages.checkout.rollbackPaymentAction')}: ${t('pages.paymentInstructions.orderNo')} ${createdOrder.orderNo || createdOrder.id}, ${formatMoney(createdOrder.totalAmount)}`
            : t('pages.checkout.rollbackPaymentAction'),
          title: createdOrder
            ? `${t('pages.checkout.rollbackPaymentAction')}: ${t('pages.paymentInstructions.orderNo')} ${createdOrder.orderNo || createdOrder.id}, ${formatMoney(createdOrder.totalAmount)}`
            : t('pages.checkout.rollbackPaymentAction'),
        }}
        cancelButtonProps={{
          'aria-label': `${t('common.cancel')}: ${t('pages.checkout.rollbackPaymentAction')}`,
          title: `${t('common.cancel')}: ${t('pages.checkout.rollbackPaymentAction')}`,
        }}
        className="profile-mobile-safe-modal checkout-page__rollbackConfirmModal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onOk={handleRollbackConfirm}
        onCancel={() => { if (!cancelingPayment) setRollbackConfirmOpen(false); }}
      />

      <CheckoutSupportCoachPanel
        t={t}
        supportPanelOpen={supportPanelOpen}
        onSupportPanelToggle={handleSupportPanelToggle}
        checkoutNextAction={checkoutNextAction}
        checkoutReadinessScore={checkoutReadinessScore}
        savingsCoachItems={savingsCoachItems}
        addOnTarget={addOnTarget}
        cartProductIds={cartItems.map((item: { productId: number }) => item.productId)}
        savingsAddOnsActionLabel={checkoutSavingsAddOnsActionLabel}
        onScrollToAddOns={scrollToAddOns}
        onAddSuggestedProduct={addSuggestedProduct}
        couponOpportunity={couponOpportunity}
        couponOpportunityActionLabel={couponOpportunityActionLabel}
        onCouponOpportunityAction={handleCouponOpportunityAction}
        checkoutReadinessItems={checkoutReadinessItems}
        readinessActionLabel={checkoutReadinessActionLabel}
        coachActionLabel={checkoutCoachActionLabel}
        onNextAction={handleCheckoutNextAction}
      />

      <CheckoutItemsCard
        t={t}
        language={language}
        cartItems={cartItems}
        checkoutItemCount={checkoutItemCount}
        cartTotal={cartTotal}
        formatMoney={formatMoney}
        resolveImage={(imageUrl: string | null | undefined) => resolveCheckoutImage(imageUrl || undefined)}
        imageFallback={checkoutImageFallback}
        itemName={checkoutCartItemName}
        onOpenProduct={(productId: number) => navigate(`/products/${productId}`)}
      />

      <Form
        form={form}
        layout="vertical"
        requiredMark
        validateTrigger={['onChange', 'onBlur']}
        initialValues={checkoutFormSnapshot}
        onFinish={handleSubmit}
        onFinishFailed={(info: { errorFields: CheckoutValidationField[] }) => {
          closeCheckoutRegionCascader();
          updateCheckoutValidationAnnouncement(info.errorFields);
          focusFirstCheckoutValidationError(info.errorFields);
        }}
        onFieldsChange={(_: unknown, allFields: CheckoutValidationField[]) => updateCheckoutValidationAnnouncement(allFields)}
        onValuesChange={(changedValues: CheckoutFormSnapshot) => {
          mergeCheckoutFormSnapshot(changedValues, true);
        }}
        onFocusCapture={handleCheckoutFormFocusCapture}
        onPointerDownCapture={handleCheckoutFormPointerDownCapture}
      >
        {/* status live region */}
        <div
          className="checkout-page__statusLiveRegion"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-label={t('pages.checkout.statusAnnouncementLabel')}
        >
          {checkoutStatusAnnouncement ? (
            <span key={checkoutStatusAnnouncement.id}>{checkoutStatusAnnouncement.text}</span>
          ) : null}
        </div>
        <div
          className="checkout-page__validationLiveRegion"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-label={t('pages.checkout.validationErrorAnnouncementLabel')}
        >
          {checkoutValidationAnnouncement}
        </div>
        <div className="checkout-page__formPrimary" data-checkout-desktop-grid="true">
          {isGuestCheckout ? (
            <CheckoutGuestContactSection
              t={t}
              fieldErrorExtra={renderCheckoutFieldErrorExtra}
            />
          ) : null}

          <CheckoutAddressSection
            t={t}
            isGuestCheckout={isGuestCheckout}
            addresses={addresses}
            addressLoadFailed={addressLoadFailed}
            selectedAddressId={selectedAddressId}
            editingAddressId={editingAddressId}
            editingAddressIsDefault={editingAddressIsDefault}
            savingEditedAddress={savingEditedAddress}
            deletingAddressId={deletingAddressId}
            onStartEditAddress={onStartEditAddress}
            onCancelEditAddress={onCancelEditAddress}
            onSaveEditedAddress={onSaveEditedAddress}
            onToggleEditingAddressIsDefault={onToggleEditingAddressIsDefault}
            onDeleteAddress={onDeleteAddress}
            saveNewAddressToBook={saveNewAddressToBook}
            setNewAddressAsDefault={setNewAddressAsDefault}
            onToggleSaveNewAddressToBook={onToggleSaveNewAddressToBook}
            onToggleSetNewAddressAsDefault={onToggleSetNewAddressAsDefault}
            addressGroupLabel={checkoutAddressGroupLabel}
            regionOptions={regionOptions}
            regionOptionsLoading={regionOptionsLoading}
            regionInputLabel={checkoutRegionInputLabel}
            regionCascaderOpen={checkoutRegionCascaderOpen}
            fieldErrorExtra={renderCheckoutFieldErrorExtra}
            onRetryAddressLoad={() => setCheckoutReloadKey((key: number) => key + 1)}
            onSelectAddress={setSelectedAddressId}
            onAddressKeyDown={handleCheckoutAddressKeyDown}
            onRegionOpenChange={(open: boolean) => {
              if (open) void loadCheckoutRegionOptions();
              setCheckoutRegionCascaderVisibility(open);
            }}
            onPhoneBlur={handleCheckoutPhoneBlur}
            onPostalCodeBlur={(event: { target: { value: string } }) => form.setFieldValue('postalCode', normalizeCheckoutPostalCode(event.target.value))}
          />

          <CheckoutExpressPaymentGrid
            t={t}
            paymentMethodsAvailable={paymentMethodsAvailable}
            paymentChannelsError={paymentChannelsError}
            paymentUnavailableRecoveryActions={paymentUnavailableRecoveryActions}
            paymentMethodDetails={paymentMethodDetails}
            watchedPaymentMethod={watchedPaymentMethod}
            recommendedPaymentMethod={recommendedPaymentMethod}
            onSelectMethod={selectCheckoutPaymentMethod}
            onMethodKeyDown={handlePaymentMethodKeyDown}
          />

          {onChangeCustomerNote ? (
            <CheckoutOrderNoteSection
              t={t}
              customerNote={customerNote}
              onChangeCustomerNote={onChangeCustomerNote}
            />
          ) : null}
        </div>

        <aside className="checkout-page__formSummaryAside" aria-label={t('pages.checkout.orderSummary')}>
          <CheckoutCouponAndSummarySection
            t={t}
            isGuestCheckout={isGuestCheckout}
            formatMoney={formatMoney}
            cartTotal={cartTotal}
            discountAmount={discountAmount}
            customerNote={customerNote}
            couponSelectLabel={checkoutCouponSelectLabel}
            couponOptions={checkoutCouponSelectOptions}
            selectedUserCouponId={selectedUserCouponId}
            couponSelectionErrorMessage={couponSelectionErrorMessage}
            couponQuoteErrorMessage={couponQuoteErrorMessage}
            couponQuoteLoading={couponQuoteLoading}
            onRetryCouponQuote={onRetryCouponQuote}
            bestCouponSuggestion={bestCouponSuggestion}
            onApplyBestCoupon={onApplyBestCoupon}
            selectedCouponName={selectedCoupon?.couponName}
            selectedIsBestCoupon={selectedIsBestCoupon}
            showCouponRulesNotMet={Boolean(couponQuote && availableCoupons.length > 0 && !availableCoupons.some((coupon) => calculateCouponDiscount(coupon) > 0))}
            promoCode={promoCode}
            promoCodeApplying={promoCodeApplying}
            promoCodeFeedback={promoCodeFeedback}
            onChangePromoCode={onChangePromoCode}
            onApplyPromoCode={onApplyPromoCode}
            giftEligible={giftEligible}
            giftUnlocked={giftUnlocked}
            giftName={giftName}
            giftBannerDismissed={giftBannerDismissed}
            onDismissGiftBanner={onDismissGiftBanner}
            shippingQuoteReady={shippingQuoteReady}
            shippingFeeText={shippingFeeText}
            shippingPolicyText={shippingPolicyText}
            shippingQuotePending={shippingQuotePending}
            shippingQuoteUnavailable={shippingQuoteUnavailable}
            shippingQuoteFallbackActive={shippingQuoteFallbackActive}
            shippingQuoteAlertDescription={shippingQuoteAlertDescription}
            payableAmountText={payableAmountText}
            onSelectCoupon={(value: string | number | null | undefined) => {
              couponAutoSelectedQuoteRef.current = null;
              setCouponManuallyChanged(true);
              setCouponQuoteErrorMessage(null);
              setCouponSelectionErrorMessage(null);
              setSelectedUserCouponId(value ? Number(value) : null);
            }}
          />

          <CheckoutSubmitPaymentSection
            t={t}
            paymentMethodsAvailable={paymentMethodsAvailable}
            paymentChannelsError={paymentChannelsError}
            paymentUnavailableRecoveryActions={paymentUnavailableRecoveryActions}
            selectedPaymentTitle={selectedPaymentDetail?.title}
            checkoutItemCount={checkoutItemCount}
            payableAmountText={payableAmountText}
            shippingQuoteReady={shippingQuoteReady}
            submitting={submitting}
            checkoutSubmitDisabled={checkoutSubmitDisabled}
            checkoutSubmitActionLabel={checkoutSubmitActionLabel}
            checkoutSubmitTooltip={checkoutSubmitTooltip}
            submitButtonContent={submitButtonContent}
            checkoutBlockingAction={checkoutBlockingAction}
            checkoutNextAction={checkoutNextAction}
            checkoutCoachActionLabel={checkoutCoachActionLabel}
            checkoutNextActionLabel={checkoutNextActionLabel}
            checkoutConfirmationActionLabel={checkoutConfirmationActionLabel}
            paymentChannelsLoading={paymentChannelsLoading}
            onReloadPaymentChannels={reloadPaymentChannels}
            onOpenSupport={openSupport}
            onCart={() => navigate('/cart')}
            onBrowse={() => navigate('/products')}
            onCoupons={() => navigate('/coupons')}
            onNextAction={handleCheckoutNextAction}
          />
        </aside>
      </Form>
    </div>
  
  );
};
