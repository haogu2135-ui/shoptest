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
});
