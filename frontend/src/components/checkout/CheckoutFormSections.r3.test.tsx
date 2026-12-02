import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  CheckoutBillingContext,
  CheckoutCouponAndSummarySection,
  CheckoutTaxInvoiceSection,
} from './CheckoutFormSections';

const mockTranslate = (key: string, params?: Record<string, string | number>) => {
  const map: Record<string, string> = {
    'common.subtotal': 'Subtotal',
    'pages.checkout.shippingFee': 'Shipping',
    'pages.checkout.payable': 'Payable',
    'pages.checkout.orderSummary': 'Order summary',
    'pages.checkout.taxInvoiceToggle': 'Request SAT / CFDI invoice',
    'pages.checkout.mxnBillingDisclosure': 'Prices shown in {currency} are estimates. Settled in MXN ({amount}).',
    'pages.checkout.promoCodeLabel': 'Promo / Coupon Code',
    'pages.checkout.promoCodePlaceholder': 'Enter promo code',
    'pages.checkout.promoCodeApply': 'Apply',
    'pages.checkout.promoCodeChecking': 'Validating promo code...',
    'pages.checkout.promoCodeRemove': 'Remove',
    'pages.checkout.promoCodeGuestDiscount': 'Promo code ({code})',
    'pages.checkout.loyaltyEarnTitle': 'Paw Rewards',
    'pages.checkout.loyaltyEarnEstimate': 'You will earn ~{points} pts upon order completion',
    'pages.checkout.loyaltyEarnGuestHint': 'Create an account after checkout to earn ~{points} pts on future orders',
    'pages.checkout.loyaltyRedeemTitle': 'Redeem Loyalty Points',
    'pages.checkout.loyaltyRedeemBalance': 'Available: {points} pts',
    'pages.checkout.loyaltyRedeemButton': 'Redeem {points} pts for {amount} off',
    'pages.checkout.loyaltyRedeemMinSpend': 'Min. spend {amount}',
    'pages.checkout.loyaltyRedeemAddMore': 'Add {amount} more to use on this order',
    'pages.checkout.loyaltyRedeemWalletOnly': 'Voucher saved to your wallet. Add more items to meet the minimum spend for this order.',
    'pages.cart.fxRateNotice': 'Exchange rates are updated periodically.',
    'pages.orderInvoice.taxSectionTitle': 'Mexico SAT / CFDI Tax Invoice',
    'pages.orderInvoice.taxRfc': 'RFC',
    'pages.orderInvoice.taxRfcPlaceholder': 'e.g. XAXX010101000',
    'pages.orderInvoice.taxLegalName': 'Legal / Business Name',
    'pages.orderInvoice.taxLegalNamePlaceholder': 'Full legal name',
    'pages.orderInvoice.taxLegalNameRequired': 'Enter the legal or business name for invoicing.',
    'pages.orderInvoice.taxCfdiUse': 'CFDI Use',
    'pages.orderInvoice.taxPostalCode': 'Fiscal Postal Code',
    'pages.orderInvoice.taxPostalCodePlaceholder': '06600',
    'pages.orderInvoice.taxRegime': 'Tax Regime',
    'pages.orderInvoice.taxRegimePlaceholder': '601',
    'pages.orderInvoice.cfdiUses.G03': 'G03 — General expenses',
    'pages.orderInvoice.cfdiUses.S01': 'S01 — Without tax effects',
  };
  let text = map[key] ?? (params?.defaultValue ? String(params.defaultValue) : key);
  Object.entries(params || {}).forEach(([paramKey, value]) => {
    text = text.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
  });
  return text;
};

describe('CheckoutFormSections Round 3 polish & MXN billing disclosure', () => {
  it('renders localized SAT CFDI descriptions, validates required taxLegalName inline, and avoids wrapping ShopSelect in label', () => {
    const onChangeTaxInvoice = jest.fn();
    const { container } = render(
      <CheckoutTaxInvoiceSection
        t={mockTranslate}
        taxInvoice={{
          invoiceRequested: true,
          taxRfc: 'XAXX010101000',
          taxLegalName: '',
          taxCfdiUse: 'G03',
          taxPostalCode: '06600',
          taxRegime: '601',
        }}
        onChangeTaxInvoice={onChangeTaxInvoice}
      />,
    );

    expect(screen.getByText('G03 — General expenses')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the legal or business name for invoicing.');
    const cfdiLabel = container.querySelector('#checkout-tax-cfdi-use-label');
    expect(cfdiLabel?.closest('label')).toBeNull();

    const legalInput = screen.getByLabelText('Legal / Business Name');
    fireEvent.change(legalInput, { target: { value: 'Mascotas MX S.A.' } });
    expect(onChangeTaxInvoice).toHaveBeenCalledWith(expect.objectContaining({
      taxLegalName: 'Mascotas MX S.A.',
    }));
  });

  it('shows transparent MXN settlement disclosure when currency is non-MXN and hides it for MXN', () => {
    const { rerender } = render(
      <CheckoutBillingContext.Provider value={{ currency: 'USD', payableAmountMxn: 1200 }}>
        <CheckoutCouponAndSummarySection
          t={mockTranslate}
          isGuestCheckout
          formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
          cartTotal={1200}
          discountAmount={0}
          couponSelectLabel="Coupon"
          couponOptions={[]}
          selectedUserCouponId={null}
          couponSelectionErrorMessage={null}
          selectedIsBestCoupon={false}
          showCouponRulesNotMet={false}
          shippingQuoteReady
          shippingFeeText="$0.00"
          shippingPolicyText="Free shipping"
          shippingQuotePending={false}
          shippingQuoteUnavailable={false}
          shippingQuoteFallbackActive={false}
          payableAmountText="$66.00"
          onSelectCoupon={jest.fn()}
        />
      </CheckoutBillingContext.Provider>,
    );

    const disclosure = document.querySelector('[data-checkout-mxn-disclosure="true"]');
    expect(disclosure).not.toBeNull();
    expect(disclosure).toHaveTextContent(/USD/);
    expect(disclosure).toHaveTextContent(/1,200\.00/);

    rerender(
      <CheckoutBillingContext.Provider value={{ currency: 'MXN', payableAmountMxn: 1200 }}>
        <CheckoutCouponAndSummarySection
          t={mockTranslate}
          isGuestCheckout
          formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
          cartTotal={1200}
          discountAmount={0}
          couponSelectLabel="Coupon"
          couponOptions={[]}
          selectedUserCouponId={null}
          couponSelectionErrorMessage={null}
          selectedIsBestCoupon={false}
          showCouponRulesNotMet={false}
          shippingQuoteReady
          shippingFeeText="$0.00"
          shippingPolicyText="Free shipping"
          shippingQuotePending={false}
          shippingQuoteUnavailable={false}
          shippingQuoteFallbackActive={false}
          payableAmountText="$1,200.00"
          onSelectCoupon={jest.fn()}
        />
      </CheckoutBillingContext.Provider>,
    );

    expect(document.querySelector('[data-checkout-mxn-disclosure="true"]')).toBeNull();
  });

  it('renders guest promo discount line, remove button, checking state, and loyalty earn preview for guest and signed-in shoppers', () => {
    const onRemoveGuestPromoCode = jest.fn();
    const { rerender } = render(
      <CheckoutBillingContext.Provider
        value={{
          currency: 'MXN',
          payableAmountMxn: 900,
          appliedGuestPromoCode: 'SAVE10',
          onRemoveGuestPromoCode,
          estimatedLoyaltyPoints: 900,
        }}
      >
        <CheckoutCouponAndSummarySection
          t={mockTranslate}
          isGuestCheckout
          formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
          cartTotal={1000}
          discountAmount={100}
          couponSelectLabel="Coupon"
          couponOptions={[]}
          selectedUserCouponId={null}
          couponSelectionErrorMessage={null}
          selectedIsBestCoupon={false}
          showCouponRulesNotMet={false}
          promoCode="SAVE10"
          promoCodeApplying={false}
          onChangePromoCode={jest.fn()}
          onApplyPromoCode={jest.fn()}
          shippingQuoteReady
          shippingFeeText="$0.00"
          shippingPolicyText="Free shipping"
          shippingQuotePending={false}
          shippingQuoteUnavailable={false}
          shippingQuoteFallbackActive={false}
          payableAmountText="$900.00"
          onSelectCoupon={jest.fn()}
        />
      </CheckoutBillingContext.Provider>,
    );

    expect(document.querySelector('[data-checkout-discount-line="true"]')).toHaveTextContent('Promo code (SAVE10): -$100.00');
    const removeBtn = document.querySelector('[data-checkout-promo-remove="true"]') as HTMLButtonElement;
    expect(removeBtn).not.toBeNull();
    fireEvent.click(removeBtn);
    expect(onRemoveGuestPromoCode).toHaveBeenCalledTimes(1);

    const guestLoyalty = document.querySelector('[data-checkout-loyalty-preview="true"]');
    expect(guestLoyalty).toHaveTextContent('Paw Rewards');
    expect(guestLoyalty).toHaveTextContent('Create an account after checkout to earn ~900 pts on future orders');

    rerender(
      <CheckoutBillingContext.Provider
        value={{
          currency: 'MXN',
          payableAmountMxn: 900,
          loyaltyTierMultiplier: 1.5,
          estimatedLoyaltyPoints: 1350,
        }}
      >
        <CheckoutCouponAndSummarySection
          t={mockTranslate}
          isGuestCheckout={false}
          formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
          cartTotal={1000}
          discountAmount={100}
          couponSelectLabel="Coupon"
          couponOptions={[]}
          selectedUserCouponId={null}
          couponSelectionErrorMessage={null}
          selectedIsBestCoupon={false}
          showCouponRulesNotMet={false}
          shippingQuoteReady
          shippingFeeText="$0.00"
          shippingPolicyText="Free shipping"
          shippingQuotePending={false}
          shippingQuoteUnavailable={false}
          shippingQuoteFallbackActive={false}
          payableAmountText="$900.00"
          onSelectCoupon={jest.fn()}
        />
      </CheckoutBillingContext.Provider>,
    );

    const memberLoyalty = document.querySelector('[data-checkout-loyalty-preview="true"]');
    expect(memberLoyalty).toHaveTextContent('You will earn ~1350 pts upon order completion');
  });

  it('partitions affordable loyalty rewards by cartSubtotalMxn min-spend, disables ineligible tiers with add-more prompt, and highlights highest-savings ready reward', () => {
    const onRedeemLoyaltyReward = jest.fn();
    const rewardCatalog = [
      { code: 'REWARD_50', pointsCost: 500, reductionAmount: 50, thresholdAmount: 300, validDays: 30 },
      { code: 'REWARD_120', pointsCost: 1000, reductionAmount: 120, thresholdAmount: 600, validDays: 30 },
    ];
    const baseProps = {
      t: mockTranslate,
      isGuestCheckout: false,
      formatMoney: (value: number | null | undefined) => `$${Number(value || 0).toFixed(2)}`,
      discountAmount: 0,
      couponSelectLabel: 'Coupon',
      couponOptions: [],
      selectedUserCouponId: null,
      couponSelectionErrorMessage: null,
      selectedIsBestCoupon: false,
      showCouponRulesNotMet: false,
      shippingQuoteReady: true,
      shippingFeeText: '$0.00',
      shippingPolicyText: 'Free shipping',
      shippingQuotePending: false,
      shippingQuoteUnavailable: false,
      shippingQuoteFallbackActive: false,
      payableAmountText: '$450.00',
      onSelectCoupon: jest.fn(),
    };

    const { rerender } = render(
      <CheckoutBillingContext.Provider
        value={{
          currency: 'MXN',
          cartSubtotalMxn: 450,
          payableAmountMxn: 450,
          loyaltyPointsBalance: 1500,
          loyaltyRewardCatalog: rewardCatalog,
          onRedeemLoyaltyReward,
        }}
      >
        <CheckoutCouponAndSummarySection {...baseProps} cartTotal={450} />
      </CheckoutBillingContext.Provider>,
    );

    const readyGroup = document.querySelector('[data-checkout-loyalty-ready-group="true"]') as HTMLElement;
    const lockedGroup = document.querySelector('[data-checkout-loyalty-locked-group="true"]') as HTMLElement;
    expect(readyGroup).not.toBeNull();
    expect(lockedGroup).not.toBeNull();

    const reward50Option = readyGroup.querySelector('[data-checkout-loyalty-option="REWARD_50"]') as HTMLElement;
    expect(reward50Option).not.toBeNull();
    expect(reward50Option).toHaveAttribute('data-checkout-loyalty-eligible', 'true');
    expect(reward50Option).toHaveAttribute('data-checkout-loyalty-best', 'true');
    expect(reward50Option.querySelector('[data-checkout-loyalty-min-spend="REWARD_50"]')).toHaveTextContent('Min. spend $300.00');
    const reward50Btn = reward50Option.querySelector('[data-checkout-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement;
    expect(reward50Btn).not.toBeDisabled();

    const reward120Option = lockedGroup.querySelector('[data-checkout-loyalty-option="REWARD_120"]') as HTMLElement;
    expect(reward120Option).not.toBeNull();
    expect(reward120Option).toHaveAttribute('data-checkout-loyalty-eligible', 'false');
    expect(reward120Option.querySelector('[data-checkout-loyalty-min-spend="REWARD_120"]')).toHaveTextContent('Min. spend $600.00');
    expect(reward120Option.querySelector('[data-checkout-loyalty-add-more="REWARD_120"]')).toHaveTextContent(
      'Add $150.00 more to use on this order',
    );
    const reward120Btn = reward120Option.querySelector('[data-checkout-loyalty-redeem-btn="REWARD_120"]') as HTMLButtonElement;
    expect(reward120Btn).toBeDisabled();
    fireEvent.click(reward120Btn);
    expect(onRedeemLoyaltyReward).not.toHaveBeenCalled();

    // When subtotal meets both thresholds, both move to ready group and REWARD_120 (highest savings) is highlighted
    rerender(
      <CheckoutBillingContext.Provider
        value={{
          currency: 'MXN',
          cartSubtotalMxn: 700,
          payableAmountMxn: 700,
          loyaltyPointsBalance: 1500,
          loyaltyRewardCatalog: rewardCatalog,
          onRedeemLoyaltyReward,
        }}
      >
        <CheckoutCouponAndSummarySection {...baseProps} cartTotal={700} payableAmountText="$700.00" />
      </CheckoutBillingContext.Provider>,
    );

    expect(document.querySelector('[data-checkout-loyalty-locked-group="true"]')).toBeNull();
    const updatedReadyGroup = document.querySelector('[data-checkout-loyalty-ready-group="true"]') as HTMLElement;
    expect(updatedReadyGroup.querySelector('[data-checkout-loyalty-option="REWARD_50"]')).not.toHaveAttribute('data-checkout-loyalty-best');
    expect(updatedReadyGroup.querySelector('[data-checkout-loyalty-option="REWARD_120"]')).toHaveAttribute('data-checkout-loyalty-best', 'true');
  });
});
