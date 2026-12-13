import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import Checkout, { buildCheckoutValidationAnnouncement, estimateCouponDiscount, formatCheckoutDateTime, getCheckoutCouponErrorMessage, getNextCheckoutAddressChoiceId, isValidCheckoutPostalCode, normalizeCheckoutText, toSafeMoney } from './Checkout';
import { addressApi, appConfigApi, cartApi, couponApi, loyaltyApi, orderApi, paymentApi } from '../api';
import { getLocalStorageItem } from '../utils/safeStorage';
import { hasAuthenticatedCartSession, readCheckoutCartItemIds } from '../utils/cartSession';
import { getGuestCartItems } from '../utils/guestCart';

const readCheckoutTestSource = () => require('fs').readFileSync(__filename, 'utf8') as string;
const readCheckoutPageSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'Checkout.tsx'), 'utf8') as string;
const readCheckoutHelpersSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../utils/checkoutHelpers.ts'), 'utf8') as string;
const readCheckoutPaymentLifecycleSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutPaymentLifecycle.ts'), 'utf8') as string;
const readSetupTestsSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../setupTests.ts'), 'utf8') as string;
const readCheckoutCartBootstrapSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutCartBootstrap.ts'), 'utf8') as string;
const readCheckoutCouponQuoteSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutCouponQuote.ts'), 'utf8') as string;
const readCheckoutAddressHydrateSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutAddressHydrate.ts'), 'utf8') as string;
const readCheckoutGuestDraftSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutGuestDraft.ts'), 'utf8') as string;
const readCheckoutPaymentChannelsSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutPaymentChannels.ts'), 'utf8') as string;
const readCheckoutRegionCascaderSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutRegionCascader.ts'), 'utf8') as string;
const readCheckoutOrderActionsSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutOrderActions.ts'), 'utf8') as string;
const readCheckoutConversionCoachSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutConversionCoach.tsx'), 'utf8') as string;
const readCheckoutShellSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../components/checkout/CheckoutShellStates.tsx'), 'utf8') as string;
const readCheckoutMainShellSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../components/checkout/CheckoutMainShell.tsx'), 'utf8') as string;
const readCheckoutFormSectionsSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../components/checkout/CheckoutFormSections.tsx'), 'utf8') as string;
const readCheckoutConversionSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../components/checkout/CheckoutConversionSections.tsx'), 'utf8') as string;
const readCheckoutSurfaceSource = () => `${readCheckoutPageSource()}\n${readCheckoutHelpersSource()}\n${readCheckoutMainShellSource()}\n${readCheckoutShellSource()}\n${readCheckoutFormSectionsSource()}\n${readCheckoutConversionSource()}\n${require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutDerivedTotals.ts'), 'utf8')}`;
const readCheckoutCssSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'Checkout.css'), 'utf8') as string;

const renderCheckout = () => render(
  <MemoryRouter
    future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    initialEntries={['/checkout']}
  >
    <Checkout />
  </MemoryRouter>,
);

const runCheckoutFormEvent = async (event: () => void) => {
  await act(async () => {
    event();
    await Promise.resolve();
  });
};
const readMobileAppCssSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../mobile-app.css'), 'utf8') as string;
const readProfilePageSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'Profile.tsx'), 'utf8') as string;
const readProfileAccountModalsSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'profileAccountModals.tsx'), 'utf8') as string;
const readProfileAddressActionsSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useProfileAddressActions.ts'), 'utf8') as string;
const readProfileHelpersSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../utils/profileHelpers.ts'), 'utf8') as string;
const readRegionDataSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../regionData.ts'), 'utf8') as string;

const expectDescribedByText = (field: HTMLElement, expectedText: string) => {
  const describedBy = field.getAttribute('aria-describedby') || '';
  expect(describedBy).toMatch(/\S/);
  const descriptionText = describedBy
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent || '')
    .join(' ');

  expect(descriptionText).toContain(expectedText);
};

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  addressApi: { getByUser: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), setDefault: jest.fn() },
  appConfigApi: { get: jest.fn() },
  cartApi: { getItems: jest.fn(), addItem: jest.fn() },
  couponApi: { quote: jest.fn(), redeemCode: jest.fn(), quoteGuestPromoCode: jest.fn() },
  loyaltyApi: { getMyLoyalty: jest.fn(), redeemReward: jest.fn() },
  orderApi: { checkout: jest.fn(), guestCheckout: jest.fn(), getById: jest.fn(), cancel: jest.fn(), cancelPending: jest.fn() },
  paymentApi: { getChannels: jest.fn(), create: jest.fn(), simulateCallback: jest.fn(), getLatestByOrder: jest.fn() },
  productApi: { getAddOnCandidates: jest.fn(), getByIds: jest.fn() },
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    currency: 'USD',
    market: { locale: 'en-US', freeShippingThreshold: 899, defaultShippingFee: 30 },
    formatMoney: (value: number | null | undefined = 0) => '$' + Number(value || 0).toFixed(2),
  }),
}));

jest.mock('../hooks/useAppConfig', () => ({
  useAppConfig: () => ({
    config: { runtimeMode: 'production', paymentSimulationEnabled: false, emailCodeEnabled: false },
    loading: false,
  }),
}));

jest.mock('../i18n', () => {
  const labels: Record<string, string> = {
    'pages.checkout.title': 'Checkout',
    'pages.checkout.readinessEyebrow': 'Ready',
    'pages.checkout.savingsCoachSubtitle': 'Keep your order ready.',
    'pages.checkout.paymentUnavailable': 'Payment methods are temporarily unavailable',
    'pages.checkout.paymentLoading': 'Loading payment methods...',
    'pages.checkout.rollbackPaymentAction': 'Cancel payment and restore cart',
    'pages.checkout.rollbackPaymentTitle': 'Cancel this pending payment?',
    'pages.checkout.paymentUnavailableDescription': 'Checkout is paused until a configured payment channel is available. Please try again later or contact support.',
    'messages.retry': 'Retry',
    'pages.checkout.submitWithAmount': 'Submit {amount}',
    'pages.checkout.paymentConfidenceTitle': 'Payment confidence',
    'pages.checkout.paymentConfidenceDefault': 'Choose a payment method',
    'pages.checkout.paymentConfidenceSelected': '{method}',
    'pages.checkout.paymentRequired': 'Select a payment method',
    'pages.checkout.statusAnnouncementLabel': 'Checkout status updates',
    'pages.checkout.orderCreateFailed': 'Failed to create order, try again later',
    'pages.checkout.emptySelected': 'Nothing selected',
    'pages.checkout.backCart': 'Back to cart',
    'pages.checkout.validationErrorAnnouncementLabel': 'Checkout validation errors',
    'pages.checkout.validationErrorSummary': '{count} checkout field(s) need attention.',
    'pages.checkout.coupon': 'Coupon',
    'pages.checkout.couponErrorExpired': 'This coupon has expired. Choose another coupon or continue without it.',
    'pages.checkout.couponErrorMinimum': 'This order does not meet the coupon minimum. Add more items or choose another coupon.',
    'pages.checkout.couponUnavailable': 'The selected coupon is unavailable',
    'pages.checkout.couponOpportunityBuildText': 'Spend {amount} more for {value}.',
    'pages.checkout.couponOpportunityBuildTitle': 'Coupon within reach',
    'pages.checkout.couponOpportunityReview': 'Review coupons',
    'pages.checkout.paymentMethod': 'Payment method',
    'pages.checkout.itemSummary': '{count} item(s)',
    'pages.checkout.payable': 'Payable',
    'pages.checkout.shippingFee': 'Shipping fee',
    'pages.checkout.address': 'Address',
    'pages.checkout.contact': 'Contact',
    'pages.checkout.email': 'Email',
    'pages.checkout.emailRequired': 'Enter email',
    'pages.checkout.emailInvalid': 'Enter a valid email',
    'pages.checkout.guestHint': 'Guest checkout',
    'pages.checkout.recipient': 'Recipient',
    'pages.checkout.recipientRequired': 'Enter recipient',
    'pages.checkout.recipientMin': 'Recipient name must be at least 2 characters',
    'pages.checkout.phoneRequired': 'Enter phone',
    'pages.checkout.phoneInvalid': 'Enter a valid phone',
    'pages.checkout.region': 'Region',
    'pages.checkout.regionRequired': 'Select region',
    'pages.checkout.regionPlaceholder': 'Select region',
    'pages.checkout.detailAddress': 'Detail address',
    'pages.checkout.detailRequired': 'Enter detail address',
    'pages.checkout.detailMin': 'Enter at least 5 characters for the detailed address',
    'pages.checkout.detailPlaceholder': 'Street address',
    'pages.checkout.postalCode': 'Postal code',
    'pages.checkout.postalCodeRequired': 'Enter postal code',
    'pages.checkout.postalCodeInvalid': 'Invalid postal code',
    'pages.checkout.postalCodePlaceholder': 'Postal code',
    'pages.checkout.expressCheckout': 'Express checkout',
    'pages.checkout.itemList': 'Items',
    'pages.checkout.orderSummary': 'Order summary',
    'pages.checkout.defaultAddress': 'Default',
    'pages.profile.setDefault': 'Set default',
    'pages.profile.defaultSet': 'Default address updated',
    'pages.profile.setFailed': 'Failed to update default address',
    'pages.checkout.useNewAddress': 'Use new address',
    'pages.checkout.selectCoupon': 'Select coupon',
    'pages.checkout.stepsLabel': 'Checkout progress',
    'pages.checkout.stepShipping': 'Shipping',
    'pages.checkout.stepPaymentPromo': 'Payment & Promo',
    'pages.checkout.stepConfirm': 'Confirm Order',
    'pages.checkout.promoCodeLabel': 'Promo / Coupon Code',
    'pages.checkout.promoCodePlaceholder': 'Enter promo code',
    'pages.checkout.promoCodeApply': 'Apply',
    'pages.checkout.promoCodeApplying': 'Applying...',
    'pages.checkout.promoCodeApplied': 'Promo code "{code}" applied!',
    'pages.checkout.promoCodeGuestApplied': 'Promo code "{code}" will be applied when you place your order.',
    'pages.checkout.promoCodeChecking': 'Validating promo code...',
    'pages.checkout.promoCodeGuestValid': 'Promo code {code} valid — saves {amount}!',
    'pages.checkout.promoCodeGuestInvalid': 'Promo code is invalid or not eligible for this order.',
    'pages.checkout.promoCodeRemove': 'Remove',
    'pages.checkout.promoCodeGuestDiscount': 'Promo code ({code})',
    'pages.checkout.promoCodeCartChangedNotice': 'Your cart changed — please re-apply your promo code to refresh the discount.',
    'pages.checkout.promoReasonCodes.MIN_SPEND_NOT_MET': 'Your cart subtotal does not meet the minimum spend for this promo code.',
    'pages.checkout.promoReasonCodes.COUPON_EXPIRED': 'This promo code has expired.',
    'pages.checkout.loyaltyRedeemTitle': 'Redeem Loyalty Points',
    'pages.checkout.loyaltyRedeemBalance': 'Available: {points} pts',
    'pages.checkout.loyaltyRedeemButton': 'Redeem {points} pts for {amount} off',
    'pages.checkout.loyaltyRedeemSuccess': 'Voucher redeemed and applied to your checkout!',
    'pages.checkout.loyaltyRedeemFailed': 'Unable to redeem points right now. Please try again.',
    'pages.checkout.loyaltyRedeemInsufficient': 'Earn {needed} more pts to unlock a reward voucher.',
    'pages.checkout.loyaltyRedeemMinSpend': 'Min. spend {amount}',
    'pages.checkout.loyaltyRedeemAddMore': 'Add {amount} more to use on this order',
    'pages.checkout.loyaltyRedeemWalletOnly': 'Voucher saved to your wallet. Add more items to meet the minimum spend for this order.',
    'pages.checkout.loyaltyEarnTitle': 'Paw Rewards',
    'pages.checkout.loyaltyEarnEstimate': 'You will earn ~{points} pts upon order completion',
    'pages.checkout.loyaltyEarnGuestHint': 'Create an account after checkout to earn ~{points} pts on future orders',
    'pages.checkout.promoCodeEmpty': 'Please enter a promo code',
    'pages.checkout.promoCodeLoginRequired': 'Sign in to redeem promo codes',
    'pages.checkout.promoCodeError': 'Could not apply promo code',
    'pages.checkout.zeroPayableConfirmed': 'Order confirmed! Fully covered by your coupon — no payment needed.',
    'pages.checkout.zeroPayableSubmit': 'Place free order ({amount})',
    'pages.checkout.orderNoteLabel': 'Order Note / Delivery Instructions',
    'pages.checkout.orderNotePlaceholder': 'Gate code or delivery window',
    'pages.checkout.orderNoteCounter': '{count}/{max} characters',
    'pages.checkout.saveToAddressBook': 'Save this address to my address book',
    'pages.checkout.setAsDefaultAddress': 'Set as default shipping address',
    'pages.checkout.manageAddresses': 'Manage addresses',
    'pages.checkout.editAddress': 'Edit',
    'pages.checkout.editingAddressTitle': 'Edit saved address',
    'pages.checkout.saveAddressChanges': 'Save address changes',
    'pages.checkout.cancelEditAddress': 'Cancel edit',
    'pages.checkout.addressIncompleteTag': 'Incomplete',
    'pages.checkout.addressIncompleteAlertTitle': 'This saved address needs more details before checkout',
    'pages.checkout.addressIncompleteAlertDescription': 'Update the missing phone, region, postal code, or street details to unlock shipping.',
    'pages.checkout.completeAddressAction': 'Complete address',
    'pages.checkout.deleteAddressConfirm': 'Delete this saved address?',
    'pages.checkout.addressUpdatedSuccess': 'Saved address updated.',
    'pages.checkout.addressUpdateFailed': 'Failed to update saved address.',
    'pages.checkout.addressDeletedSuccess': 'Saved address deleted.',
    'pages.checkout.addressDeleteFailed': 'Failed to delete saved address.',
    'pages.checkout.taxInvoiceToggle': 'I need a Mexico SAT / CFDI tax invoice',
    'pages.orderInvoice.taxSectionTitle': 'Mexico SAT / CFDI Tax Invoice',
    'pages.orderInvoice.taxRfc': 'RFC',
    'pages.orderInvoice.taxRfcPlaceholder': 'e.g. XAXX010101000',
    'pages.orderInvoice.taxLegalName': 'Legal / Business Name',
    'pages.orderInvoice.taxLegalNamePlaceholder': 'Full legal or company name',
    'pages.orderInvoice.taxCfdiUse': 'CFDI Use',
    'pages.orderInvoice.taxPostalCode': 'Fiscal Postal Code',
    'pages.orderInvoice.taxPostalCodePlaceholder': '5-digit postal code (e.g. 06600)',
    'pages.orderInvoice.taxRegime': 'Tax Regime',
    'pages.orderInvoice.taxRegimePlaceholder': '3-digit SAT code (optional, e.g. 601)',
    'pages.orderInvoice.taxRfcInvalid': 'Enter a valid 12- or 13-character Mexican RFC.',
    'pages.orderInvoice.taxLegalNameRequired': 'Enter the legal or business name for invoicing.',
    'pages.orderInvoice.taxPostalCodeInvalid': 'Enter a valid 5-digit Mexican postal code.',
    'pages.orderInvoice.taxRegimeInvalid': 'Tax regime must be a 3-digit SAT code (e.g. 601).',
    'common.delete': 'Delete',
    'common.confirm': 'Confirm',
    'common.cancel': 'Cancel',
    'pages.checkout.mexicoPostalCodeHint': '5-digit Mexico postal code (CP), e.g. 06600',
    'pages.checkout.mexicoPhoneHint': '10-digit Mexico phone number, e.g. 55 1234 5678',
    'pages.checkout.shippingFeeCalculating': 'Calculating shipping with the server',
    'pages.checkout.shippingFeeCalculatingDescription': 'Checkout will unlock after server confirmation.',
    'pages.checkout.shippingFeeCalculatingShort': 'Calculating shipping',
    'pages.checkout.shippingFeeUnavailable': 'Shipping fee is temporarily unavailable',
    'pages.checkout.shippingFeeUnavailableShort': 'Shipping unavailable',
    'pages.checkout.shippingFeeFallbackApplied': 'Coupon verification is unavailable; checkout will continue with estimated shipping of {fee}.',
    'pages.checkout.shippingFeeFallbackDescription': 'We removed unavailable coupon pricing for this attempt. You can place the order without a coupon or retry coupons before submitting.',
    'pages.payment.title': 'Payment',
    'pages.cart.browse': 'Browse products',
    'pages.cart.freeShippingUnlocked': 'Free shipping unlocked',
    'pages.cart.freeShippingRemaining': 'Free shipping in {amount}',
    'common.subtotal': 'Subtotal',
  };
  const t = (key: string, params: Record<string, string | number> = {}) => {
    let label = labels[key] || key.replace(/^\w+\./, '');
    Object.entries(params || {}).forEach(([name, value]) => {
      label = label.replace(`{${name}}`, String(value));
    });
    return label;
  };
  return {
    useLanguage: () => ({
      language: 'en',
      t,
    }),
  };
});

jest.mock('../utils/paymentMethods', () => ({
  filterPaymentChannelsForMarket: (channels: Array<Record<string, unknown>> = []) => (Array.isArray(channels) ? channels : []),
  createPaymentMethodDetails: (channels: Array<Record<'code' | 'displayName' | 'descriptionKey' | 'badgeKey' | 'market', string | undefined>> = []) => (Array.isArray(channels) ? channels : []).map((channel) => ({
    value: channel.code,
    title: channel.displayName || channel.code,
    descriptionKey: channel.descriptionKey || 'pages.checkout.paymentGenericDesc',
    badgeKey: channel.badgeKey || 'pages.checkout.paymentWallet',
    market: channel.market || 'GLOBAL',
  })),
  paymentMethodLabel: (method: string) => method,
}));

jest.mock('../utils/conversionConfig', () => ({
  conversionConfig: {
    paymentRecommendation: { enabled: false, byCurrency: {}, fallback: [] },
    giftAtCheckout: { enabled: false, thresholdsByCurrency: {}, giftNameKey: '' },
    checkout: { autoSelectBestCoupon: false },
    addOnAssistant: { enabled: false, maxSuggestions: 0, maxFallbackSuggestions: 0 },
  },
  getDeliveryPromise: () => ({ enabled: false }),
  getLowStockCount: () => null,
}));

let mockCartBenefitTarget: { remainingAmount: number; reason: string } | null = null;
let latestAddOnHandler: ((product: Record<string, unknown>) => Promise<void> | void) | null = null;

jest.mock('../utils/cartBenefits', () => ({
  getGiftThreshold: () => 0,
  getNearestCartBenefitTarget: () => mockCartBenefitTarget,
}));

jest.mock('../utils/productMedia', () => ({
  productImageFallback: '/fallback.png',
  resolveProductImage: (value: string) => value,
}));

jest.mock('../utils/selectedSpecs', () => ({
  formatSelectedSpecs: () => '',
}));

jest.mock('../components/AddOnAssistant', () => (props: Record<'onAdd', ((product: Record<string, unknown>) => Promise<void> | void) | undefined>) => {
  latestAddOnHandler = props.onAdd || null;
  return null;
});

jest.mock('../utils/cartSession', () => ({
  clearCheckoutCartItemIds: jest.fn(),
  hasAuthenticatedCartSession: jest.fn(() => true),
  readCheckoutCartItemIds: jest.fn(() => [1]),
  syncCheckoutCartItemIds: () => true,
}));

jest.mock('../utils/guestCart', () => {
  const readCart = jest.fn(() => []);
  return {
    addGuestCartItem: jest.fn(),
    getGuestCartItems: readCart,
    reconcileGuestCartWithProducts: async () => readCart(),
    removeGuestCartItems: jest.fn(),
  };
});

jest.mock('../utils/safeStorage', () => ({
  getLocalStorageItem: jest.fn(),
  getSessionStorageItem: jest.fn(),
  removeSessionStorageItem: jest.fn(),
  setSessionStorageItem: jest.fn(),
}));

jest.mock('../utils/domEvents', () => ({
  dispatchDomEvent: jest.fn(),
}));

describe('Checkout payment availability', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCartBenefitTarget = null;
    latestAddOnHandler = null;
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => {
      if (key === 'token') return 'token';
      if (key === 'userId') return '7';
      return null;
    });
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => true);
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [1]);
    (getGuestCartItems as jest.Mock).mockReturnValue([]);
    (appConfigApi.get as jest.Mock).mockResolvedValue({ data: { runtimeMode: 'production', paymentSimulationEnabled: false, emailCodeEnabled: false } });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: [] });
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({ data: { tierMultiplier: 1 } });
    (cartApi.getItems as jest.Mock).mockResolvedValue({
      data: [{
        id: 1,
        userId: 7,
        productId: 101,
        quantity: 1,
        productName: 'Pet food',
        imageUrl: 'https://cdn.example.com/pet-food.jpg',
        price: 120,
        stock: 5,
        productStatus: 'ACTIVE',
      }],
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({
      data: [{
        id: 1,
        userId: 7,
        recipientName: 'Alex',
        phone: '555-0100',
        region: ['\u4e2d\u56fd', 'Beijing', 'Beijing', 'Chaoyang'],
        postalCode: '100000',
        detailAddress: '100 Pet Commerce St',
        address: '\u4e2d\u56fd Beijing Beijing Chaoyang 100000 100 Pet Commerce St',
        isDefault: true,
      }],
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: {
        subtotal: 120,
        discountAmount: 0,
        shippingFee: 30,
        payableAmount: 150,
        availableCoupons: [],
      },
    });
  });

  it('shows payment unavailable state and does not submit checkout', async () => {
    renderCheckout();

    const paymentUnavailableMessages = await screen.findAllByText('Payment methods are temporarily unavailable');
    expect(paymentUnavailableMessages.length).toBeGreaterThan(0);

    const submitButton = document.querySelector('.checkout-page__submitButton') as HTMLButtonElement | null;
    expect(submitButton).toBeTruthy();
    expect(submitButton).toBeEnabled();
    expect(submitButton).toHaveAttribute('type', 'button');

    const form = document.querySelector('form');
    expect(form).toBeTruthy();
    await runCheckoutFormEvent(() => fireEvent.submit(form!));

    await waitFor(() => {
      expect(orderApi.checkout).not.toHaveBeenCalled();
      expect(orderApi.guestCheckout).not.toHaveBeenCalled();
      expect(paymentApi.create).not.toHaveBeenCalled();
    });
  });

  it('renders payment method radios from configured checkout channels', async () => {
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{
        code: 'STRIPE',
        displayName: 'Stripe',
        descriptionKey: 'pages.checkout.paymentStripeDesc',
        badgeKey: 'pages.checkout.paymentInstant',
        market: 'GLOBAL',
        enabled: true,
      }],
    });

    renderCheckout();

    expect(await screen.findByRole('radio', { name: /Stripe/ }, { timeout: 5000 })).toHaveClass('checkout-page__paymentMethod');
    expect(screen.queryByText('Payment methods are temporarily unavailable')).not.toBeInTheDocument();
  });

  it('keeps saved checkout addresses on one keyboard tab stop and moves selection with radio keys', async () => {
    (addressApi.getByUser as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 1,
          userId: 7,
          recipientName: 'Alex',
          phone: '555-0100',
          region: ['China', 'Beijing'],
          postalCode: '100000',
          detailAddress: '100 Pet Commerce St',
          address: '100 Pet Commerce St',
          isDefault: true,
        },
        {
          id: 2,
          userId: 7,
          recipientName: 'Morgan',
          phone: '555-0101',
          region: ['China', 'Shanghai'],
          postalCode: '200000',
          detailAddress: '200 Pet Commerce St',
          address: '200 Pet Commerce St',
          isDefault: false,
        },
      ],
    });

    renderCheckout();

    const firstAddress = await screen.findByRole('radio', { name: /Alex/ });
    const secondAddress = screen.getByRole('radio', { name: /Morgan/ });
    const newAddress = document.querySelector<HTMLButtonElement>('[data-checkout-address-choice="new"]');
    expect(newAddress).not.toBeNull();
    await waitFor(() => expect(firstAddress).toHaveAttribute('aria-checked', 'true'));
    expect(firstAddress).toHaveAttribute('tabindex', '0');
    expect(secondAddress).toHaveAttribute('tabindex', '-1');
    expect(newAddress).toHaveAttribute('tabindex', '-1');

    await runCheckoutFormEvent(() => fireEvent.keyDown(firstAddress, { key: 'ArrowDown' }));
    await waitFor(() => {
      expect(secondAddress).toHaveAttribute('aria-checked', 'true');
      expect(secondAddress).toHaveFocus();
    });

    await runCheckoutFormEvent(() => fireEvent.keyDown(secondAddress, { key: 'End' }));
    await waitFor(() => {
      expect(newAddress).toHaveAttribute('aria-checked', 'true');
      expect(newAddress).toHaveFocus();
    });
  });

  it('resolves saved-address radio navigation without leaving the group', () => {
    const choices = [1, 2, 'new'] as const;

    expect(getNextCheckoutAddressChoiceId([...choices], 1, 'ArrowDown')).toBe(2);
    expect(getNextCheckoutAddressChoiceId([...choices], 2, 'ArrowDown')).toBe('new');
    expect(getNextCheckoutAddressChoiceId([...choices], 'new', 'ArrowDown')).toBe(1);
    expect(getNextCheckoutAddressChoiceId([...choices], 2, 'Home')).toBe(1);
    expect(getNextCheckoutAddressChoiceId([...choices], 1, 'End')).toBe('new');
    expect(getNextCheckoutAddressChoiceId([...choices], 1, 'Tab')).toBeNull();
  });

  it('keeps both payment controls disabled without showing failure actions until channels settle', async () => {
    (paymentApi.getChannels as jest.Mock).mockReturnValue(new Promise(() => {}));
    renderCheckout();
    await screen.findAllByText('Loading payment methods...');
    expect(screen.queryByText('Payment methods are temporarily unavailable')).not.toBeInTheDocument();
    expect(document.querySelector('[data-checkout-payment-unavailable-recovery]')).toBeNull();
    expect(document.querySelector('.checkout-page__submitButton')).toBeDisabled();
    expect(document.querySelector('.checkout-page__mobilePayBar button')).toBeDisabled();
    expect(orderApi.checkout).not.toHaveBeenCalled();
  });

  it('surfaces checkout payment channel load errors and retries the channel request', async () => {
    (paymentApi.getChannels as jest.Mock).mockRejectedValue({
      response: { data: { error: 'Gateway configuration unavailable' } },
    });

    renderCheckout();

    const gatewayErrors = await screen.findAllByText('Gateway configuration unavailable', {}, { timeout: 5000 });
    expect(gatewayErrors.length).toBeGreaterThan(0);
    expect(paymentApi.getChannels).toHaveBeenCalled();
    const callsBeforeRetry = (paymentApi.getChannels as jest.Mock).mock.calls.length;

    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{
        code: 'STRIPE',
        displayName: 'Stripe',
        descriptionKey: 'pages.checkout.paymentStripeDesc',
        badgeKey: 'pages.checkout.paymentInstant',
        market: 'GLOBAL',
        enabled: true,
      }],
    });

    const retryButtons = await screen.findAllByRole('button', { name: 'Retry' });
    await runCheckoutFormEvent(() => fireEvent.click(retryButtons[0]));

    expect(await screen.findByRole('radio', { name: /Stripe/ }, { timeout: 5000 })).toHaveClass('checkout-page__paymentMethod');
    expect((paymentApi.getChannels as jest.Mock).mock.calls.length).toBeGreaterThan(callsBeforeRetry);
    expect(paymentApi.getChannels).toHaveBeenLastCalledWith(expect.objectContaining({ bypassCache: true }));
    expect(screen.queryAllByText('Gateway configuration unavailable')).toHaveLength(0);
  });

  it('keeps the checkout region Cascader controlled and closes it during scroll-sensitive actions', () => {
    const source = readCheckoutPageSource();
    const regionCascader = readCheckoutRegionCascaderSource();
    const formSections = readCheckoutFormSectionsSource();
    const surface = readCheckoutSurfaceSource();

    expect(source).toContain("from '../hooks/useCheckoutRegionCascader'");
    expect(source).toContain('useCheckoutRegionCascader({');
    expect(source).toContain('checkoutRegionCascaderOpen');
    expect(source).toContain('loadCheckoutRegionOptions');
    expect(regionCascader).toContain('loadRegionData');
    expect(regionCascader).toContain('regionOptionsLanguage === language');
    expect(regionCascader).toContain('loadRegionData(language)');
    expect(regionCascader).toContain('setRegionOptionsLanguage(language)');
    expect(source).not.toContain('regionData }');
    expect(surface).toContain('regionCascaderOpen={checkoutRegionCascaderOpen}');
    expect(surface).toContain('onRegionOpenChange={(open: boolean) => {');
    expect(surface).toContain('setCheckoutRegionCascaderVisibility(open);');
    expect(surface).toContain('if (open) void loadCheckoutRegionOptions();');
    expect(formSections).toContain('open={regionCascaderOpen}');
    expect(formSections).toContain('onOpenChange={onRegionOpenChange}');
    expect(formSections).toContain('<ShopCascader');
    expect(surface).not.toMatch(/import \{[^}]*\bCascader\b[^}]*\} from 'antd'/);
    expect(surface).not.toMatch(/<Cascader\b/);
    expect(source).not.toContain('popupVisible={checkoutRegionCascaderOpen}');
    expect(source).not.toContain('onPopupVisibleChange={setCheckoutRegionCascaderVisibility}');
    expect(regionCascader).toContain('classList.toggle');
    expect(regionCascader).toContain("element.style.setProperty('display', 'none', 'important')");
    expect(regionCascader).toContain('element.remove();');
    expect(surface).toContain('void loadCheckoutRegionOptions();');
    expect(formSections).toContain('options={regionOptions}');
    expect(source).toContain("classList.add('checkout-page-active')");
    expect(source).toContain('handleCheckoutFormFocusCapture');
    expect(regionCascader).not.toContain('closeWhenScrollPositionChanges');
    expect(regionCascader).not.toContain('closeStaleCheckoutCascaderAfterScroll');
    expect(regionCascader).not.toContain('window.requestAnimationFrame(closeWhenScrollPositionChanges)');
    expect(regionCascader).toContain("window.addEventListener('scroll', closeOnViewportMove, true)");
    expect(regionCascader).toContain("document.addEventListener('scroll', closeOnViewportMove, true)");
    expect(regionCascader).toContain("document.addEventListener('keydown', closeOnEscape, true)");
    expect(source).toContain('closeCheckoutRegionCascader();');
  });

  it('keeps address region country labels localized for checkout and profile cascaders', () => {
    const checkoutSource = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();
    const profileSource = readProfilePageSource();
    const regionDataSource = readRegionDataSource();

    expect(regionDataSource).toContain("en: 'China'");
    expect(regionDataSource).toContain("en: 'Mexico'");
    expect(regionDataSource).toContain("es: 'M\\u00e9xico'");
    expect(regionDataSource).toContain('label: localizedCountryLabels[region.value]?.[normalizedLanguage] || region.label');
    expect(regionDataSource).toContain('cachedLocalizedRegionData: Partial<Record<RegionLanguage, RegionOption[]>>');

    const checkoutFormSections = readCheckoutFormSectionsSource();
    const checkoutRegion = readCheckoutRegionCascaderSource();
    const profileAddressActions = readProfileAddressActionsSource();
    const profileAccountModals = readProfileAccountModalsSource();
    for (const source of [checkoutRegion, profileAddressActions]) {
      expect(source).toContain('regionOptionsLanguage === language');
      expect(source).toContain('loadRegionData(language)');
      expect(source).toContain('setRegionOptionsLanguage(language)');
      expect(source).not.toContain('loadRegionData()');
    }
    expect(checkoutFormSections).toContain('options={regionOptions}');
    expect(profileAccountModals).toContain('options={regionOptions}');
  });

  it('requires saved addresses to carry independent region, postal code, and detail fields', () => {
    const checkoutSource = readCheckoutPageSource();
    const addressHydrate = readCheckoutAddressHydrateSource();
    const helpersSource = readCheckoutHelpersSource();
    const profileSource = readProfilePageSource();

    expect(checkoutSource).toContain("from '../utils/checkoutHelpers'");
    expect(checkoutSource).toContain('isValidCheckoutPostalCode');
    expect(checkoutSource).toContain('normalizeCheckoutPostalCode');
    expect(helpersSource).toContain('export const normalizeCheckoutPostalCode = normalizeRegionalPostalCode');
    expect(helpersSource).toContain("from './postalCode'");
    expect(helpersSource).toContain('export const getSavedAddressRegionPath = (address?: UserAddress | null) =>');
    expect(helpersSource).toContain('export const getSavedAddressPostalCode = (address?: UserAddress | null) =>');
    expect(helpersSource).toContain('export const getSavedAddressDetail = (address?: UserAddress | null) =>');
    expect(helpersSource).toContain('export const isCompleteSavedAddress = (address?: UserAddress | null) =>');
    expect(checkoutSource).toContain('getSavedAddressRegionPath');
    expect(checkoutSource).toContain('resolveCheckoutSelectedAddressReady');
    expect(addressHydrate).toContain('const savedPostalCode = getSavedAddressPostalCode(address);');
    expect(addressHydrate).toContain('postalCode: savedPostalCode || undefined,');
    expect(helpersSource).toContain('&& isValidCheckoutPostalCode(postalCode, regionPath)');
    expect(helpersSource).toContain('&& hasCompleteCheckoutRecipientName(address.recipientName)');
    expect(helpersSource).toContain('&& hasCompleteCheckoutDetailAddress(getSavedAddressDetail(address))');
    expect(helpersSource).toContain('export const resolveCheckoutSelectedAddressReady');
    expect(helpersSource).toContain(': isCompleteSavedAddress(params.selectedSavedAddress)');
    expect(helpersSource).toContain('export const buildCheckoutShippingAddressLine');
    expect(helpersSource).toContain('isCompleteSavedAddress(selectedSavedAddress)');
    expect(helpersSource).toContain('throw new Error(addressRequiredMessage)');
    expect(readCheckoutOrderActionsSource()).toContain("addressRequiredMessage: t('pages.checkout.addressRequired')");
    expect(checkoutSource).not.toContain('setPostalCode(address.postalCode || "")');
    expect(checkoutSource).not.toContain('&& normalizeCheckoutText(selectedSavedAddress.address, 260)');

    expect(`${profileSource}\n${readProfileAccountModalsSource()}\n${readProfileAddressActionsSource()}`).toContain("import { isValidRegionalPostalCode, normalizeRegionalPostalCode } from '../utils/postalCode';");
    expect(readProfileHelpersSource()).toContain('export const isCompleteProfileAddress = (address?: UserAddress | null) =>');
    const profileAddressSurface = `${profileSource}\n${readProfileAccountModalsSource()}\n${readProfileAddressActionsSource()}`;
    expect(profileAddressSurface).toContain('region: regionPath,');
    expect(profileAddressSurface).toContain('postalCode,');
    expect(profileAddressSurface).toContain('detailAddress,');
    expect(profileAddressSurface).toContain("name=\"postalCode\"");
    expect(profileAddressSurface).toContain("addressForm.setFields([{ name: 'postalCode', errors: [t('pages.profile.postalCodeInvalid')] }]);");
  });

  it('allows checkout to continue with no-coupon fallback pricing when coupon quote fails', () => {
    const source = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();
    const formSections = readCheckoutFormSectionsSource();
    const localeSources = ['en', 'zh', 'es'].map((locale) => require('fs').readFileSync(require('path').resolve(__dirname, `../locales/${locale}.json`), 'utf8') as string);

    expect(source).toContain("from '../hooks/useCheckoutDerivedTotals'");
    expect(source).toContain('useCheckoutDerivedTotals({');
    expect(source).toContain('useCheckoutCartTotals(cartItems)');
    expect(helpersSource).toContain("const shippingQuoteFailed = requiresBackendShippingQuote && params.couponQuoteStatus === 'error';");
    expect(helpersSource).toContain('const shippingQuoteFallbackActive = shippingQuoteFailed && !params.selectedUserCouponId;');
    expect(helpersSource).toContain('|| shippingQuoteFallbackActive;');
    expect(helpersSource).toContain("params.t('pages.checkout.shippingFeeFallbackApplied', { fee: params.formatMoney(params.shippingFee) })");
    expect(helpersSource).toContain("params.couponQuoteErrorMessage || params.t('pages.checkout.shippingFeeFallbackDescription')");
    expect(formSections).toContain('shippingQuotePending || shippingQuoteUnavailable || shippingQuoteFallbackActive');
    expect(formSections).toContain("type={shippingQuoteUnavailable ? 'error' : shippingQuoteFallbackActive ? 'warning' : 'info'}");

    for (const localeSource of localeSources) {
      expect(localeSource).toContain('shippingFeeFallbackApplied');
      expect(localeSource).toContain('shippingFeeFallbackDescription');
    }
  });

  it('requires meaningful recipient and detailed address lengths before checkout can submit', () => {
    const source = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();
    const localeSources = ['en', 'zh', 'es'].map((locale) => require('fs').readFileSync(require('path').resolve(__dirname, `../locales/${locale}.json`), 'utf8') as string);

    expect(helpersSource).toContain('export const CHECKOUT_RECIPIENT_MIN_LENGTH = 2;');
    expect(helpersSource).toContain('export const CHECKOUT_DETAIL_ADDRESS_MIN_LENGTH = 5;');
    expect(helpersSource).toContain('export const hasCompleteCheckoutRecipientName = (value: unknown) =>');
    expect(helpersSource).toContain('export const hasCompleteCheckoutDetailAddress = (value: unknown) =>');
    expect(source).toContain("from '../utils/checkoutHelpers'");
    expect(helpersSource).toContain('hasCompleteCheckoutRecipientName');
    expect(helpersSource).toContain('hasCompleteCheckoutDetailAddress');
    expect(helpersSource).toContain('&& hasCompleteCheckoutRecipientName(address.recipientName)');
    expect(helpersSource).toContain('&& hasCompleteCheckoutDetailAddress(getSavedAddressDetail(address))');
    expect(helpersSource).toContain('export const resolveCheckoutNewAddressReady');
    expect(helpersSource).toContain('hasCompleteCheckoutRecipientName(params.recipientName)');
    expect(helpersSource).toContain('hasCompleteCheckoutDetailAddress(params.shippingAddress)');
    expect(source).toContain('resolveCheckoutNewAddressReady');
    expect(source).toContain('recipientName: currentRecipientName');
    expect(source).toContain('shippingAddress: currentShippingAddress');
    const formSections = readCheckoutFormSectionsSource();
    expect(formSections).toContain("Promise.reject(new Error(t('pages.checkout.recipientMin')))");
    expect(formSections).toContain("Promise.reject(new Error(t('pages.checkout.detailMin')))");

    for (const localeSource of localeSources) {
      expect(localeSource).toContain('recipientMin');
      expect(localeSource).toContain('detailMin');
    }
  });

  it('resets the mounted guard on effect mount so StrictMode does not drop payment channels', () => {
    const source = readCheckoutPageSource();
    const mountedGuardSource = source.slice(source.indexOf('useEffect(() => {\n    mountedRef.current = true;'));

    expect(mountedGuardSource).toContain('mountedRef.current = true;');
    expect(mountedGuardSource).toContain('mountedRef.current = false;');
  });

  it('loads payment channels from a guarded effect instead of during render', () => {
    const source = readCheckoutPageSource();
    const channelsSource = readCheckoutPaymentChannelsSource();
    const componentStart = source.indexOf('const CheckoutContent: React.FC<CheckoutContentProps> = ({ form }) => {');
    const channelsEffectStart = channelsSource.indexOf('if (!hasCheckoutItems) {');
    const channelsEffect = channelsSource.slice(channelsEffectStart);
    const hookCallStart = source.indexOf('useCheckoutPaymentChannels({', componentStart);

    expect(componentStart).toBeGreaterThan(-1);
    expect(hookCallStart).toBeGreaterThan(componentStart);
    expect(source).toContain("from '../hooks/useCheckoutPaymentChannels'");
    expect(source).toContain('useCheckoutPaymentChannels({');
    expect(source.slice(componentStart, hookCallStart)).not.toContain('paymentApi.getChannels()');
    expect(channelsEffectStart).toBeGreaterThan(-1);
    expect(channelsEffect).toContain('paymentApi.getChannels({ signal: abortController.signal, bypassCache: paymentChannelsReloadKey > 0 })');
    expect(channelsEffect).toContain('let disposed = false;');
    expect(channelsEffect).toContain('const requestSeq = paymentChannelsRequestSeqRef.current + 1;');
    expect(channelsEffect).toContain('const isCurrentPaymentChannelsRequest = () => (');
    expect(channelsEffect).toContain('setSettledChannelKey(null);');
    expect(channelsEffect).toContain('setPaymentChannelsError(null);');
    expect(channelsEffect).toContain('if (!isCurrentPaymentChannelsRequest()) return;');
    expect(channelsEffect).toContain('const finishPaymentChannelsLoading = () => {');
    expect(channelsEffect).toContain('setPaymentChannelsError(getApiErrorMessage(');
    expect(channelsEffect).toContain('setSettledChannelKey(channelRequestKey);');
    expect(channelsEffect).not.toContain('.finally(() =>');
    expect(channelsEffect).toContain('disposed = true;');
    expect(source).toContain('const paymentChannelsRequestSeqRef = React.useRef(0);');
    expect(readCheckoutSurfaceSource()).toContain('role="alert"');
    expect(source).toContain('const [paymentChannelsError, setPaymentChannelsError] = useState<string | null>(null);');
    expect(source).toContain('const [paymentChannelsReloadKey, setPaymentChannelsReloadKey] = useState(0);');
    expect(readCheckoutSurfaceSource()).toContain("description={paymentChannelsError || t('pages.checkout.paymentUnavailableDescription')}");
    expect(source).toContain('const reloadPaymentChannels = useCallback(() => {\n    setPaymentChannelsReloadKey((key) => key + 1);\n  }, []);');
    expect(source).toContain('buildCheckoutPaymentUnavailableRecoveryDescriptors({ t })');
    expect(source).toContain("if (item.intent === 'retry')");
    expect(source).toContain('reloadPaymentChannels();');
    expect(channelsEffect).not.toContain('.catch(() => {');
  });

  it('keeps payment timers lifecycle-bound without delayed location redirects', () => {
    const source = readCheckoutPageSource();
    const lifecycle = readCheckoutPaymentLifecycleSource();
    const refreshEffectStart = lifecycle.indexOf('if (!createdOrderId || payment || !pendingPaymentMethod) return;');
    const pollingStart = lifecycle.indexOf("if (!createdOrderId || paymentStatus !== 'PENDING') return;", refreshEffectStart + 1);
    const refreshEffect = lifecycle.slice(refreshEffectStart, pollingStart);
    const pollingEffect = lifecycle.slice(pollingStart);

    expect(source).not.toContain('window.location.href');
    expect(source).not.toMatch(/setTimeout\s*\([\s\S]{0,400}window\.location/);
    expect(source).toContain("from '../hooks/useCheckoutPaymentLifecycle'");
    expect(source).toContain('useCheckoutPaymentLifecycle({');
    expect(readCheckoutOrderActionsSource()).toContain("import { cartApi, clearStoredAuthSession, createApiAbortController, orderApi, paymentApi, productApi } from '../api';");
    expect(readCheckoutCartBootstrapSource()).toContain("import { addressApi, cartApi, clearStoredAuthSession, createApiAbortController } from '../api';");
    expect(readCheckoutCouponQuoteSource()).toContain("import { couponApi, createApiAbortController } from '../api';");
    expect(lifecycle).toContain("import { createApiAbortController, orderApi, paymentApi } from '../api';");
    expect(refreshEffectStart).toBeGreaterThan(-1);
    expect(pollingStart).toBeGreaterThan(refreshEffectStart);
    expect(refreshEffect).toContain('let disposed = false;');
    expect(refreshEffect).toContain('const abortController = createApiAbortController();');
    expect(refreshEffect).toContain('const timer = window.setTimeout(async () => {');
    expect(refreshEffect).toContain('if (disposed || abortController.signal.aborted) return;');
    expect(refreshEffect).toContain('{ signal: abortController.signal },');
    expect(refreshEffect).toContain('if (!disposed && !abortController.signal.aborted) {');
    expect(refreshEffect).toContain('window.clearTimeout(timer);');
    expect(refreshEffect).toContain('abortController.abort();');
    expect(pollingEffect).toContain('let pollAbortController: AbortController | null = null;');
    expect(pollingEffect).toContain('const abortActivePollRequest = () => {');
    expect(pollingEffect).toContain('pollAbortController?.abort();');
    expect(pollingEffect).toContain('let pollTimer: number | null = null;');
    expect(pollingEffect).toContain('const scheduleNextPoll = () => {');
    expect(pollingEffect).toContain('pollTimer = window.setTimeout(() => {');
    expect(pollingEffect).toContain('const handlePaymentPollVisibility = () => {');
    expect(pollingEffect).toContain("document.addEventListener('visibilitychange', handlePaymentPollVisibility);");
    expect(pollingEffect).toContain('if (disposed) {');
    expect(pollingEffect).toContain('if (disposed || !ownsThisPoll) return;');
    expect(pollingEffect).toContain('const abortController = createApiAbortController();');
    expect(pollingEffect).toContain('pollAbortController = abortController;');
    expect(pollingEffect).toContain('{ signal: abortController.signal },');
    expect(pollingEffect).toContain('orderApi.getById(createdOrderId, undefined, undefined, { signal: abortController.signal })');
    expect(pollingEffect).toContain('orderApi.getById(createdOrderId, guestPaymentEmail, guestOrderNo, { signal: abortController.signal })');
    expect(pollingEffect).toContain('if (disposed || abortController.signal.aborted) return;');
    expect(pollingEffect).toContain("if (disposed || document.visibilityState === 'hidden') {");
    expect(pollingEffect).toContain('window.clearTimeout(pollTimer);');
    expect(pollingEffect).toContain("window.removeEventListener('storage', handlePaymentPollStorage);");
    expect(pollingEffect).toContain('abortActivePollRequest();');
    expect(pollingEffect).not.toContain('window.setInterval');
    expect(pollingEffect).not.toContain('window.clearInterval');
    expect(source).toContain('const paymentStatus = payment?.status;');
    expect(lifecycle).toContain('showCheckoutMessage,');
    expect(lifecycle).toContain('paymentStatus,');
    expect(pollingEffect).not.toMatch(/}, \[[^\]]*\bpayment\b[^\]]*\]\);/);
  });

  it('ignores stale retry payment responses after a newer retry starts', () => {
    const source = readCheckoutPageSource();
    const orderActionsRetry = readCheckoutOrderActionsSource();
    const retryStart = orderActionsRetry.indexOf('const retryCreatePayment = async () => {');
    const retryEnd = orderActionsRetry.indexOf('const openPaymentUrl = () => {', retryStart);
    const retrySource = orderActionsRetry.slice(retryStart, retryEnd);

    expect(source).toContain('const paymentCreateRequestSeqRef = React.useRef(0);');
    expect(retrySource).toContain('const requestSeq = paymentCreateRequestSeqRef.current + 1;');
    expect(retrySource).toContain('paymentCreateRequestSeqRef.current = requestSeq;');
    expect(retrySource).toContain('paymentCreateRequestSeqRef.current !== requestSeq');
    expect(retrySource).toContain('paymentCreateRequestSeqRef.current === requestSeq) {');
    expect(retrySource).toContain('setPaying(false);');
    expect(retrySource.indexOf('paymentCreateRequestSeqRef.current !== requestSeq')).toBeLessThan(retrySource.indexOf('setPayment(paymentRes.data);'));
    expect(retrySource.lastIndexOf('paymentCreateRequestSeqRef.current !== requestSeq')).toBeLessThan(retrySource.indexOf('setPaymentCreateError(localizedError);'));
  });

  it('keeps checkout order submission guarded by a synchronous in-flight latch', () => {
    const source = readCheckoutPageSource();
    const orderActions = readCheckoutOrderActionsSource();
    const handleStart = orderActions.indexOf('const handleSubmit = async (values: CheckoutFormValues) => {');
    const handleEnd = orderActions.indexOf('const retryCreatePayment = async () => {', handleStart);
    const handleSubmitSource = orderActions.slice(handleStart, handleEnd);
    expect(source).toContain('useCheckoutOrderActions({');

    expect(handleStart).toBeGreaterThan(-1);
    expect(handleEnd).toBeGreaterThan(handleStart);
    expect(source).toContain('const submittingRef = React.useRef(false);');
    expect(handleSubmitSource).toContain('submittingRef.current) {\n      return;\n    }\n    submittingRef.current = true;');
    expect(handleSubmitSource).toContain('} finally {\n      submittingRef.current = false;\n    }');
    expect(handleSubmitSource.indexOf('submittingRef.current = true;')).toBeLessThan(handleSubmitSource.indexOf('setSubmitting(true);'));
    expect(handleSubmitSource.lastIndexOf('setSubmitting(false);')).toBeLessThan(handleSubmitSource.lastIndexOf('submittingRef.current = false;'));
  });

  it('keeps production payment simulation opt-in and reconcile recovery guidance', () => {
    const source = readCheckoutPageSource();
    expect(source).toContain("process.env.NODE_ENV !== 'production'");
    expect(source).toContain("process.env.REACT_APP_ENABLE_PAYMENT_SIMULATION === 'true'");
    expect(readCheckoutShellSource()).toContain('const isReconcileRequired = !canRetry && !paid && !closedStatus;');
    expect(readCheckoutSurfaceSource()).toContain("t('pages.checkout.paymentRecoveryReconcileRequired')");
    expect(readCheckoutSurfaceSource()).toContain("t('pages.checkout.paymentRecoveryNextReconcileRequired')");
    expect(readCheckoutShellSource()).toContain('const { canOpen, canRetry } = checkoutPaymentActions(createdOrder.status, payment)');
    expect(readCheckoutShellSource()).toContain("canRetry && paymentStatusCode === 'PENDING' && !expired && paymentSimulationEnabled");
  });

  it('keeps checkout payment actions guarded by synchronous in-flight latches', () => {
    const source = readCheckoutPageSource();
    const orderActions = readCheckoutOrderActionsSource();
    const retryStart = orderActions.indexOf('const retryCreatePayment = async () => {');
    const retryEnd = orderActions.indexOf('const openPaymentUrl = () => {', retryStart);
    const simulateStart = orderActions.indexOf('const simulatePayment = async () => {');
    const simulateEnd = orderActions.indexOf('const restoreSubmittedCartItems = async () => {', simulateStart);
    const retrySource = orderActions.slice(retryStart, retryEnd);
    const simulateSource = orderActions.slice(simulateStart, simulateEnd);

    expect(retryStart).toBeGreaterThan(-1);
    expect(retryEnd).toBeGreaterThan(retryStart);
    expect(simulateStart).toBeGreaterThan(-1);
    expect(simulateEnd).toBeGreaterThan(simulateStart);
    expect(source).toContain('const paymentRetryingRef = React.useRef(false);');
    expect(source).toContain('const paymentSimulatingRef = React.useRef(false);');
    expect(retrySource).toContain('createdOrder || paymentRetryingRef.current) return;\n    paymentRetryingRef.current = true;');
    expect(retrySource).toContain('paymentRetryingRef.current = false;');
    expect(retrySource.indexOf('paymentRetryingRef.current = true;')).toBeLessThan(retrySource.indexOf('setPaying(true);'));
    expect(retrySource.lastIndexOf('setPaying(false);')).toBeLessThan(retrySource.lastIndexOf('paymentRetryingRef.current = false;'));
    expect(simulateSource).toContain('if (!payment || paymentSimulatingRef.current) return;\n    paymentSimulatingRef.current = true;');
    expect(simulateSource).toContain('paymentSimulatingRef.current = false;');
    expect(simulateSource.indexOf('paymentSimulatingRef.current = true;')).toBeLessThan(simulateSource.indexOf('setSimulatingPayment(true);'));
    expect(simulateSource.lastIndexOf('setSimulatingPayment(false);')).toBeLessThan(simulateSource.lastIndexOf('paymentSimulatingRef.current = false;'));
  });

  it('cancels checkout action reads when the page unmounts or a request is superseded', () => {
    const source = readCheckoutPageSource();
    const orderActions = readCheckoutOrderActionsSource();

    expect(orderActions).toContain("import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';");
    expect(orderActions).toContain("import { cartApi, clearStoredAuthSession, createApiAbortController, orderApi, paymentApi, productApi } from '../api';");
    expect(orderActions).toContain('mountedRef: MutableRefObject<boolean>;');
    expect(orderActions).toContain('cartApi.getItems(0, { signal: abortController.signal })');
    expect(orderActions).toContain('paymentApi.simulateCallback(payment.id, { signal: abortController.signal })');
    expect(orderActions).toContain('orderApi.getById(createdOrder.id, undefined, undefined, { signal: abortController.signal })');
    expect(orderActions).toContain('productApi.getByIds(productIds, { bypassCache: true, signal: abortController.signal })');
    expect(orderActions).toContain('if (!mountedRef.current || abortController.signal.aborted) return;');
    expect(orderActions).toContain('suggestedProductCartAbortRef.current?.abort();');
    expect(orderActions).toContain('simulatePaymentAbortRef.current?.abort();');
    expect(orderActions).toContain('restoreProductsAbortRef.current?.abort();');
    expect(orderActions).toMatch(/const restored = await restoreSubmittedCartItems\(\)\.catch[\s\S]*?if \(!mountedRef.current\) return;/);
    expect(source).toContain('mountedRef,\n    navigate,');
  });

  it('keeps guest checkout drafts until guest payment is confirmed paid', () => {
    const source = readCheckoutPageSource();
    const lifecycle = readCheckoutPaymentLifecycleSource();
    const orderActions = readCheckoutOrderActionsSource();
    const submitStart = orderActions.indexOf('const handleSubmit = async (values: CheckoutFormValues) => {');
    const submitEnd = orderActions.indexOf('const retryCreatePayment = async () => {', submitStart);
    const submitSource = orderActions.slice(submitStart, submitEnd);
    const paidCleanup = "if (guestPaymentEmail && normalizeStatusCode(paymentStatus) === 'PAID') {\n      removeSessionStorageItem(CHECKOUT_GUEST_DRAFT_KEY);\n    }";

    expect(submitStart).toBeGreaterThan(-1);
    expect(submitEnd).toBeGreaterThan(submitStart);
    expect(submitSource).not.toContain('removeSessionStorageItem(CHECKOUT_GUEST_DRAFT_KEY);');
    expect(lifecycle).toContain(paidCleanup);
    expect(source).toContain('useCheckoutPaymentLifecycle({');
    expect(source).toContain('const paymentStatus = payment?.status;');
    expect(lifecycle).toContain("['PAID', 'REFUNDING', 'REFUNDED', 'CANCELLED'].includes(recoveryStatus)");
    expect(lifecycle).toContain('clearCheckoutIdempotencyKey();');
  });

  it('keeps checkout bootstrap independent of address and payment field state changes', () => {
    const source = readCheckoutPageSource();
    const bootstrap = readCheckoutCartBootstrapSource();
    const loadEffectStart = bootstrap.indexOf('const selectedCartItemIds = readCheckoutCartItemIds();');
    const loadEffectEnd = bootstrap.indexOf('}, [', loadEffectStart);
    const loadEffect = bootstrap.slice(loadEffectStart, loadEffectEnd);

    expect(loadEffectStart).toBeGreaterThan(-1);
    expect(source).toContain('useCheckoutCartBootstrap({');
    expect(source).not.toContain('useMemo(() => readCheckoutCartItemIds(), [])');
    expect(loadEffect).toContain('const selectedCartItemIds = readCheckoutCartItemIds();');
    expect(loadEffect).toContain('const abortController = createApiAbortController();');
    expect(loadEffect).toContain('cartApi.getItems(0, { signal: abortController.signal })');
    expect(loadEffect).toContain('addressApi.getByUser(0, { signal: abortController.signal })');
    expect(loadEffect).toContain('abortController.abort();');
    expect(bootstrap).toContain('checkoutReloadKey,');
    expect(bootstrap).toContain('mergeCheckoutFormSnapshot,');
    expect(bootstrap).toContain('showCheckoutMessage,');
    expect(source).toContain("const [cartLoadError, setCartLoadError] = useState<string | null>(null);");
    expect(readCheckoutShellSource()).toContain('checkout-page__loadingShell');
    expect(source).toContain("if (cartLoadError && !createdOrder)");

    expect(loadEffect).not.toContain('selectedAddressId');
    expect(loadEffect).not.toContain('watchedPaymentMethod');
    expect(loadEffect).not.toContain('pendingPaymentMethod');
  });

  it('memoizes cart total and item count from cart items', () => {
    const source = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();
    const derivedSource = require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useCheckoutDerivedTotals.ts'), 'utf8');

    expect(source).toContain('useCheckoutCartTotals(cartItems)');
    expect(source).toContain("from '../hooks/useCheckoutDerivedTotals'");
    expect(helpersSource).toContain('export const deriveCheckoutCartTotal');
    expect(helpersSource).toContain('export const deriveCheckoutItemCount');
    expect(derivedSource).toContain('export const useCheckoutCartTotals');
    expect(derivedSource).toContain('deriveCheckoutCartTotal(cartItems)');
    expect(derivedSource).toContain('deriveCheckoutItemCount(cartItems)');
    expect(source).not.toContain('const cartTotal = useMemo(() => roundCartMoney(cartItems.reduce');
    expect(source).not.toContain('const checkoutItemCount = useMemo(');
  });

  it('keeps checkout form submit values typed without broad any escape hatches', () => {
    const source = readCheckoutPageSource();

    const helpersSource = readCheckoutHelpersSource();
    expect(helpersSource).toContain('export type CheckoutFormValues = {');
    expect(helpersSource).toContain('export type CheckoutFormSnapshot = Partial<CheckoutFormValues>;');
    expect(source).toContain('type CheckoutFormValues');
    expect(source).toContain('type CheckoutFormSnapshot');
    expect(source).toContain('type CheckoutFormInstance = FormInstance<CheckoutFormValues>;');
    expect(source).toContain('Form.useForm<CheckoutFormValues>()');
    const orderActions = readCheckoutOrderActionsSource();
    expect(orderActions).toContain('const buildAddress = (values: CheckoutFormValues) => {');
    expect(orderActions).toContain('const buildRecipientPayload = (values: CheckoutFormValues) =>');
    expect(helpersSource).toContain('export const buildCheckoutShippingAddressLine');
    expect(helpersSource).toContain('export const buildCheckoutRecipientPayload');
    expect(helpersSource).toContain('export const describeCheckoutCoupon');
    expect(helpersSource).toContain('export const formatCheckoutPaymentStatusLabel');
    expect(helpersSource).toContain('export const getCheckoutPaymentStatusColor');
    expect(helpersSource).toContain('export const scoreCheckoutReadiness');
    expect(helpersSource).toContain('export const pickCheckoutNextAction');
    expect(helpersSource).toContain('export const findNextCheckoutCouponUnlock');
    expect(helpersSource).toContain('export const buildCheckoutCouponOpportunity');
    expect(helpersSource).toContain('export const resolveCheckoutNextActionLabelKey');
    expect(helpersSource).toContain('export const buildCheckoutOrderActionContext');
    expect(helpersSource).toContain('export const buildCheckoutActionAriaLabel');
    expect(helpersSource).toContain('export const buildGuestCheckoutOrderItems');
    expect(helpersSource).toContain('export const buildGuestRestoreCartLine');
    expect(helpersSource).toContain('export const resolveCheckoutCartSubmitGuard');
    expect(helpersSource).toContain('export const resolveCheckoutContactSubmitGuard');
    expect(helpersSource).toContain('export const buildCheckoutPaymentRecoveryCopy');
    expect(source).toContain('CheckoutPaymentActiveShell');
    expect(source).toContain('CheckoutEmptyShell');
    expect(source).toContain('CheckoutLoadingShell');
    expect(source).toContain('CheckoutMainShell');
    expect(readCheckoutSurfaceSource()).toContain('CheckoutItemsCard');
    expect(readCheckoutSurfaceSource()).toContain('CheckoutExpressPaymentGrid');
    expect(readCheckoutSurfaceSource()).toContain('CheckoutSubmitPaymentSection');
    expect(orderActions).toContain('resolveCheckoutCartSubmitGuard({');
    expect(orderActions).toContain('buildGuestCheckoutOrderItems(cartItems)');
    expect(orderActions).toContain('buildGuestRestoreCartLine(item, latestProduct, checkoutCartItemName(item))');
    expect(readCheckoutSurfaceSource()).toContain('checkout-page__confirmationBand--blocked');
    const conversionCoach = readCheckoutConversionCoachSource();
    expect(conversionCoach).toContain('resolveCheckoutNextActionLabelKey(checkoutNextAction?.key)');
    expect(source).toContain('useCheckoutPaymentLifecycle({');
    expect(readCheckoutSurfaceSource()).toContain('checkout-page__mobilePayBar--coach');
    expect(conversionCoach).toContain('findNextCheckoutCouponUnlock(availableCoupons, cartTotal)');
    expect(conversionCoach).toContain('buildCheckoutCouponOpportunity({');
    expect(conversionCoach).toContain('scoreCheckoutReadiness(checkoutReadinessItems)');
    expect(source).toContain('useCheckoutConversionCoach({');
    // Savings coaching must never block place-order.
    expect(conversionCoach).toContain('blockingOnly: true');

    expect(orderActions).toContain('buildCheckoutShippingAddressLine({');
    expect(source).toContain('useCheckoutOrderActions({');
    expect(orderActions).toContain('const handleSubmit = async (values: CheckoutFormValues) => {');
    expect(source).toContain('React.useRef<CheckoutFormSnapshot | null>(null)');
    expect(source).toContain('useState<CheckoutFormSnapshot>');
    expect(source).toContain('React.useRef<CheckoutFormSnapshot>');
    expect(readCheckoutMainShellSource()).toContain('export type CheckoutMainShellProps = {');
    expect(readCheckoutMainShellSource()).not.toContain('CheckoutMainShellProps = Record<string, any>');
    expect(readCheckoutMainShellSource()).toContain("validateTrigger={['onChange', 'onBlur']}");
    expect(readCheckoutMainShellSource()).toContain('requiredMark');
    expect(orderActions).not.toContain('buildAddress = (values: any)');
    expect(orderActions).not.toContain('buildRecipientPayload = (values: any)');
    expect(orderActions).not.toContain('handleSubmit = async (values: any)');
    expect(source).not.toContain('React.useRef<Record<string, any>');
    expect(source).not.toContain('useState<Record<string, any>>');
  });

  it('keeps a manually dismissed checkout support panel closed across coaching recalculations', () => {
    const conversionCoach = readCheckoutConversionCoachSource();

    expect(conversionCoach).toContain('const supportPanelDismissedRef = React.useRef(false);');
    expect(conversionCoach).toContain('if (supportPanelDismissedRef.current) return;');
    expect(conversionCoach).toContain('supportPanelDismissedRef.current = true;');
    expect(conversionCoach).not.toContain('supportPanelDismissedKeyRef');
    expect(conversionCoach).not.toContain('supportPanelAutoOpenKey');
    expect(conversionCoach).not.toContain('SUPPORT_PANEL_DISMISS_SUPPRESS_MS');
  });

  it('keeps hoisted mock factories free of optional-parameter syntax', () => {
    const source = readCheckoutTestSource();
    const hoistedMocksSource = source.slice(0, source.indexOf('describe('));

    expect(hoistedMocksSource).not.toMatch(/\w+\?:/);
  });

  it('hides the gift incentive when the current currency has no configured threshold', () => {
    const source = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();
    const conversionCoach = readCheckoutConversionCoachSource();

    expect(helpersSource).toContain('const giftEligible = conversionConfig.giftAtCheckout.enabled && giftThreshold > 0;');
    expect(source).toContain('giftEligible,');
    expect(source).toContain('useCheckoutDerivedTotals({');
    expect(conversionCoach).toContain('giftEligible ? {');
    expect(readCheckoutConversionSource()).toContain('{giftEligible ? (');
    expect(source).not.toContain('{conversionConfig.giftAtCheckout.enabled ? (');
    expect(conversionCoach).not.toContain('{conversionConfig.giftAtCheckout.enabled ? (');
  });

  it('does not re-quote immediately after the backend auto-selects a coupon', () => {
    const source = readCheckoutPageSource();
    const quoteSource = readCheckoutCouponQuoteSource();
    const quoteEffectStart = quoteSource.indexOf('const couponQuoteCartKey =');
    const quoteEffect = quoteSource.slice(quoteEffectStart, quoteSource.indexOf('}, [', quoteEffectStart));

    expect(source).toContain('const couponAutoSelectedQuoteRef = React.useRef<{ cartKey: string; couponId: number } | null>(null);');
    expect(source).toContain('useCheckoutCouponQuote({');
    expect(quoteEffect).toContain('couponAutoSelectedQuoteRef.current?.cartKey === couponQuoteCartKey');
    expect(quoteEffect).toContain('couponAutoSelectedQuoteRef.current.couponId === selectedUserCouponId');
    expect(quoteEffect).toContain('couponAutoSelectedQuoteRef.current = null;');
    expect(quoteEffect).toContain('return;');
    expect(quoteEffect).toContain('if (nextCouponQuote.selectedUserCouponId === nextCouponId) {');
    expect(quoteEffect).toContain('couponAutoSelectedQuoteRef.current = { cartKey: couponQuoteCartKey, couponId: nextCouponId };');
  });

  it('keeps coupon quote status updates cleanup-bound', () => {
    const quoteSource = readCheckoutCouponQuoteSource();
    const quoteEffectStart = quoteSource.indexOf('const couponQuoteCartKey =');
    const quoteEffect = quoteSource.slice(quoteEffectStart, quoteSource.indexOf('}, [', quoteEffectStart));

    const firstAsyncGuard = quoteEffect.indexOf('if (disposed || !mountedRef.current || couponQuoteSeqRef.current !== requestSeq || abortController.signal.aborted) return;');
    const readyStatus = quoteEffect.indexOf("setCouponQuoteStatus('ready');");
    const firstErrorStatus = quoteEffect.indexOf("setCouponQuoteStatus('error');");
    const catchGuard = quoteEffect.lastIndexOf('if (disposed || !mountedRef.current || couponQuoteSeqRef.current !== requestSeq || abortController.signal.aborted) return;');
    const catchErrorStatus = quoteEffect.lastIndexOf("setCouponQuoteStatus('error');");

    expect(quoteEffect).toContain('let disposed = false;');
    expect(quoteEffect).toContain('const abortController = createApiAbortController();');
    expect(quoteEffect).toContain('}, { signal: abortController.signal })');
    expect(quoteEffect).toContain('abortController.abort();');
    expect(firstAsyncGuard).toBeGreaterThan(-1);
    expect(firstErrorStatus).toBeGreaterThan(firstAsyncGuard);
    expect(readyStatus).toBeGreaterThan(firstAsyncGuard);
    expect(catchGuard).toBeGreaterThan(firstAsyncGuard);
    expect(catchErrorStatus).toBeGreaterThan(catchGuard);
    expect(quoteEffect).toContain('return () => {\n      disposed = true;\n      abortController.abort();\n    };');
  });

  it('does not refetch coupon quotes for language-only changes', () => {
    const source = readCheckoutPageSource();
    const quoteSource = readCheckoutCouponQuoteSource();
    const quoteEffectStart = quoteSource.indexOf('const couponQuoteCartKey =');
    const quoteEffect = quoteSource.slice(quoteEffectStart);

    expect(source).toContain('const checkoutLocalizationRef = React.useRef({ t, language });');
    expect(source).toContain('checkoutLocalizationRef.current = { t, language };');
    expect(quoteEffect).toContain('const { t: latestT } = checkoutLocalizationRef.current;');
    expect(quoteEffect).toContain('const { t: latestT, language: latestLanguage } = checkoutLocalizationRef.current;');
    expect(quoteEffect).toContain("getCheckoutCouponErrorMessage(error, latestT('pages.checkout.couponUnavailable'), latestT, latestLanguage)");
    expect(quoteSource).toContain('cartItems,');
    expect(quoteSource).toContain('cartTotal,');
    expect(quoteSource).toContain('couponManuallyChanged,');
    expect(quoteSource).toContain('selectedUserCouponId,');
    expect(quoteSource).toContain('showCheckoutMessage,');
    expect(quoteSource).not.toMatch(/showCheckoutMessage,\n    t,/);
    expect(quoteSource).not.toContain('language,\n    mountedRef');
  });

  it('debounces guest checkout draft persistence while typing', () => {
    const source = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();
    const guestDraft = readCheckoutGuestDraftSource();
    const effectStart = guestDraft.indexOf('if (!hasCheckoutItems || !isGuestCheckout) return;');
    const effectSource = guestDraft.slice(effectStart, guestDraft.indexOf('}, [', effectStart));

    expect(helpersSource).toContain('export const CHECKOUT_GUEST_DRAFT_SAVE_DELAY_MS = 500;');
    expect(source).toContain('useCheckoutGuestDraft({');
    expect(guestDraft).toContain('CHECKOUT_GUEST_DRAFT_SAVE_DELAY_MS');
    expect(effectStart).toBeGreaterThan(-1);
    expect(effectSource).toContain('const timer = window.setTimeout(() => {');
    expect(effectSource).toContain('const serializedDraft = JSON.stringify(draft);');
    expect(effectSource).toContain('getSessionStorageItem(CHECKOUT_GUEST_DRAFT_KEY) !== serializedDraft');
    expect(effectSource).toContain('setSessionStorageItem(CHECKOUT_GUEST_DRAFT_KEY, serializedDraft);');
    expect(effectSource).toContain('removeSessionStorageItem(CHECKOUT_GUEST_DRAFT_KEY);');
    expect(effectSource).toContain('}, CHECKOUT_GUEST_DRAFT_SAVE_DELAY_MS);');
    expect(effectSource).toContain('window.clearTimeout(timer);');
    expect(effectSource.indexOf('setSessionStorageItem(CHECKOUT_GUEST_DRAFT_KEY')).toBeGreaterThan(effectSource.indexOf('window.setTimeout'));
  });

  it('hydrates saved address fields through modular checkout address hook', () => {
    const source = readCheckoutPageSource();
    const addressHydrate = readCheckoutAddressHydrateSource();
    expect(source).toContain("from '../hooks/useCheckoutAddressHydrate'");
    expect(source).toContain('useCheckoutAddressHydrate({');
    expect(addressHydrate).toContain("selectedAddressId !== 'new'");
    expect(addressHydrate).toContain('getSavedAddressRegionPath(address)');
    expect(addressHydrate).toContain('setFormHydrationRevision((revision) => revision + 1)');
    expect(addressHydrate).toContain('!isGuestCheckout && addresses.length > 0');
  });

  it('hydrates and clears guest draft through modular checkout guest draft hook', () => {
    const source = readCheckoutPageSource();
    const guestDraft = readCheckoutGuestDraftSource();
    expect(source).toContain("from '../hooks/useCheckoutGuestDraft'");
    expect(source).toContain('useCheckoutGuestDraft({');
    expect(guestDraft).toContain("reportNonBlockingError('Checkout.hydrateGuestDraft', error)");
    expect(guestDraft).toContain('normalizeCheckoutGuestDraftFields(JSON.parse(rawDraft))');
    expect(guestDraft).toContain('mergeHydratableCheckoutFields(');
    expect(guestDraft).toContain('readCheckoutGuestDraftFields()');
  });

  it('builds modular checkout validation announcements for conversion accessibility', () => {
    const source = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();
    const announcement = buildCheckoutValidationAnnouncement([
      { name: ['recipientName'], errors: ['Name too short'] },
      { name: ['phone'], errors: ['Phone invalid', 'Name too short'] },
    ], (key: string, params?: Record<string, string | number>) => (
      key === 'pages.checkout.validationErrorSummary' ? `ERR:${params?.count}` : key
    ));
    expect(announcement).toContain('ERR:2');
    expect(announcement).toContain('Name too short');
    expect(announcement).toContain('Phone invalid');
    expect(helpersSource).toContain('export const buildCheckoutValidationAnnouncement');
    expect(helpersSource).toContain('export const buildCheckoutFieldErrorMap');
    expect(source).toContain('const areCheckoutFieldErrorMapsEqual = (current: Record<string, string>, next: Record<string, string>) => {');
    expect(source).toContain('if (checkoutValidationAnnouncementRef.current !== nextAnnouncement) {');
    expect(source).toContain('setCheckoutValidationAnnouncementState(nextAnnouncement);');
    expect(source).toContain('if (!areCheckoutFieldErrorMapsEqual(checkoutFieldErrorsRef.current, nextFieldErrors)) {');
    expect(source).toContain('setCheckoutFieldErrorsState(nextFieldErrors);');
  });

  it('keeps modular money and text helpers commercially pure for checkout conversion', () => {
    const helpersSource = readCheckoutHelpersSource();
    expect(toSafeMoney(-1)).toBe(0);
    expect(toSafeMoney('12.5')).toBe(12.5);
    expect(normalizeCheckoutText('  Hola\nMundo\t  ', 20)).toBe('Hola Mundo');
    expect(estimateCouponDiscount({
      couponType: 'FULL_REDUCTION',
      reductionAmount: 50,
      thresholdAmount: 100,
    } as any, 80)).toBe(0);
    expect(estimateCouponDiscount({
      couponType: 'FULL_REDUCTION',
      reductionAmount: 50,
      thresholdAmount: 100,
    } as any, 150)).toBe(50);
    expect(helpersSource).toContain('export const estimateCouponDiscount');
    expect(helpersSource).toContain('export const normalizeCheckoutText');
    expect(helpersSource).toContain('export const toSafeMoney');
  });

  it('keeps malformed payment expiry timestamps out of the checkout result UI', () => {
    const source = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();

    expect(formatCheckoutDateTime('not-a-date', 'en-US')).toBeNull();
    expect(formatCheckoutDateTime('', 'en-US')).toBeNull();
    expect(formatCheckoutDateTime('2026-06-14T00:00:00Z', 'en-US')).not.toBeNull();
    expect(source).toContain("from '../utils/checkoutHelpers'");
    expect(source).toContain('formatCheckoutDateTime');
    expect(helpersSource).toContain('export const formatCheckoutDateTime = (value: unknown, dateLocale: string) => {');
    expect(helpersSource).toContain('Number.isFinite(date.getTime()) ? date.toLocaleString(dateLocale) : null;');
    expect(readCheckoutShellSource()).toContain('const paymentExpiresAtText = formatCheckoutDateTime(payment.expiresAt, dateLocale);');
    expect(readCheckoutShellSource()).toContain("paymentExpiresAtText");
    expect(source).not.toContain('new Date(payment.expiresAt).toLocaleString(dateLocale)');
  });

  it('refreshes current product prices before restoring submitted guest cart items', () => {
    const source = readCheckoutPageSource();
    const orderActionsForRestore = readCheckoutOrderActionsSource();
    const restoreStart = orderActionsForRestore.indexOf('const restoreSubmittedCartItems = async () => {');
    const restoreSource = orderActionsForRestore.slice(restoreStart, orderActionsForRestore.indexOf('const rollbackPendingPayment = () => {', restoreStart));

    const helpersSource = readCheckoutHelpersSource();
    expect(restoreStart).toBeGreaterThan(-1);
    expect(source).toContain('resolveGuestRestorePrice');
    expect(helpersSource).toContain('export const resolveGuestRestorePrice = (item: CartItem, product?: Product | null) => {');
    expect(helpersSource).toContain('parseCartItemSelectedSpecs');
    expect(restoreSource).toContain('productApi.getByIds(productIds, { bypassCache: true, signal: abortController.signal })');
    expect(restoreSource).toContain('latestProducts = new Map');
    expect(restoreSource).toContain('buildGuestRestoreCartLine(item, latestProduct, checkoutCartItemName(item))');
    expect(restoreSource).toContain('addGuestCartItem(restoreLine.product, restoreLine.quantity, restoreLine.selectedSpecs, restoreLine.restorePrice)');
    expect(helpersSource).toContain('export const buildGuestRestoreCartLine');
    expect(helpersSource).toContain('resolveGuestRestorePrice(item, latestProduct || null)');
  });

  it('persists submitted checkout cart lines for rollback after payment-create recovery', () => {
    const source = readCheckoutPageSource();
    const helpersSource = readCheckoutHelpersSource();
    const orderActions = readCheckoutOrderActionsSource();
    const submitStart = orderActions.indexOf('const handleSubmit = async (values: CheckoutFormValues) => {');
    const submitSource = orderActions.slice(submitStart, orderActions.indexOf('const retryCreatePayment = async () => {', submitStart));
    const restoreStart = orderActions.indexOf('const restoreSubmittedCartItems = async () => {');
    const restoreSource = orderActions.slice(restoreStart, orderActions.indexOf('const rollbackPendingPayment = () => {', restoreStart));

    expect(submitStart).toBeGreaterThan(-1);
    expect(restoreStart).toBeGreaterThan(-1);
    expect(helpersSource).toContain('cartItems: CartItem[];');
    expect(helpersSource).toContain('export type CheckoutPendingOrderSnapshot');
    expect(source).toContain("const submittedCartItemsRef = React.useRef<CartItem[]>(initialPendingOrder?.cartItems || []);");
    expect(submitSource).toContain('const submittedCartItems = cartItems.map((item) => ({ ...item }));');
    expect(submitSource).toContain('submittedCartItemsRef.current = submittedCartItems;');
    expect(submitSource).toContain('persistCheckoutPendingOrder(orderRes.data, normalizedPaymentMethod, normalizedGuestEmail, submittedCartItems, hasToken);');
    expect(restoreSource).toContain('const submittedCartItems = submittedCartItemsRef.current;');
    expect(restoreSource).toContain('submittedCartItems,');
    expect(restoreSource).toContain('submittedCartItems.map((item) => item.productId)');
    expect(restoreSource).toContain('submittedCartItems.forEach((item) => {');
  });

  it('keys checkout item rows by the current cart item id', () => {
    const formSections = readCheckoutFormSectionsSource();
    const itemListStart = formSections.indexOf('checkout-page__itemsCard');
    const itemListSource = formSections.slice(itemListStart, formSections.indexOf('<hr className="checkout-page__divider"', itemListStart));

    expect(itemListStart).toBeGreaterThan(-1);
    expect(itemListSource).toContain("aria-label={t('pages.checkout.itemList')}");
    expect(itemListSource).toContain('cartItems.map((item) =>');
    expect(itemListSource).toContain('key={item.id}');
  });

  it('keeps narrow mobile checkout pay bar CTA full-width and readable', () => {
    const checkoutCss = readCheckoutCssSource();
    const fixCss = checkoutCss.slice(checkoutCss.indexOf('F3411:'));

    expect(fixCss).toContain('@media (max-width: 430px)');
    expect(fixCss).toMatch(/\.checkout-page__mobilePayBar\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;/);
    expect(fixCss).toMatch(/\.checkout-page__mobilePayBar \.ant-btn\s*\{[^}]*width:\s*100%\s*!important;[^}]*white-space:\s*normal\s*!important;/);
    expect(fixCss).toMatch(/\.checkout-page__mobilePayBar \.ant-btn > span:not\(\.anticon\):not\(\.ant-btn-icon\)\s*\{[^}]*overflow:\s*visible\s*!important;[^}]*text-overflow:\s*clip\s*!important;[^}]*white-space:\s*normal\s*!important;/);
  });

  it('keeps checkout mobile overflow clipping compatible with older WebViews', () => {
    const checkoutCss = readCheckoutCssSource();
    const finalClosureCss = checkoutCss.slice(checkoutCss.indexOf('Final checkout mobile closure:'));

    expect(checkoutCss).not.toContain('overflow-x: clip');
    expect(finalClosureCss).toMatch(/\.checkout-page\s*\{[^}]*overflow-x:\s*hidden;/);
  });

  it('locks mobile checkout pay CTA text fill against App contrast overrides', () => {
    const checkoutCss = readCheckoutCssSource();
    const fixCss = checkoutCss.slice(checkoutCss.indexOf('UI-20260607-06: keep the mobile payment rail clear'));

    expect(fixCss).toContain('@media (max-width: 780px)');
    expect(fixCss).toMatch(/\.checkout-page__mobilePayBar \.ant-btn-primary,[\s\S]*?\.checkout-page__mobilePayBar \.ant-btn-primary \.checkout-page__submitAmountPending\s*\{[\s\S]*?color:\s*#ffffff\s*!important;[\s\S]*?-webkit-text-fill-color:\s*#ffffff\s*!important;[\s\S]*?text-shadow:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.checkout-page__mobilePayBar \.ant-btn-primary:disabled,[\s\S]*?\.checkout-page__mobilePayBar \.ant-btn-primary:disabled :where\(span,\s*strong,\s*b,\s*\.checkout-page__text,\s*\.commerce-money\)\s*\{[\s\S]*?color:\s*rgba\(255,\s*255,\s*255,\s*0\.78\)\s*!important;[\s\S]*?-webkit-text-fill-color:\s*rgba\(255,\s*255,\s*255,\s*0\.78\)\s*!important;/);
  });

  it('keeps jsdom scroll helpers stubbed for mobile validation focus tests', () => {
    const setupTestsSource = readSetupTestsSource();

    expect(setupTestsSource).toContain("Object.defineProperty(window, 'scrollTo'");
    expect(setupTestsSource).toContain('value: jest.fn()');
  });

  it('keeps checkout route tests opted into React Router v7 future flags', () => {
    const source = readCheckoutTestSource();

    expect(source).toContain('const renderCheckout = () => render(');
    expect(source).toContain('future={{ v7_startTransition: true, v7_relativeSplatPath: true }}');
    expect(source).not.toMatch(/<MemoryRouter\s+initialEntries=\{\['\/checkout'\]\}/);
  });

  it('turns checkout submit CTAs into the next required action before submit is ready', () => {
    const source = readCheckoutPageSource();
    const surfaceSource = readCheckoutSurfaceSource();

    expect(surfaceSource.match(/htmlType=\{checkoutBlockingAction \? 'button' : 'submit'\}/g)).toHaveLength(2);
    expect(surfaceSource.match(/onClick=\{checkoutBlockingAction \? onNextAction : undefined\}/g)).toHaveLength(2);
    expect(surfaceSource.match(/disabled=\{!checkoutBlockingAction && checkoutSubmitDisabled\}/g)).toHaveLength(3);
    expect(surfaceSource.match(/aria-label=\{checkoutBlockingAction \? checkoutConfirmationActionLabel : checkoutSubmitActionLabel\}/g)).toHaveLength(3);
    expect(surfaceSource.match(/\{checkoutBlockingAction \? checkoutNextActionLabel : submitButtonContent\}/g)).toHaveLength(2);
  });

  it('orders mobile checkout forms before promotional readiness content', () => {
    const checkoutCss = readCheckoutCssSource();
    const fixCss = checkoutCss.slice(checkoutCss.indexOf('Mobile checkout flow:'));

    expect(fixCss).toContain('@media (max-width: 780px)');
    expect(fixCss).toMatch(/\.checkout-page\s*\{[\s\S]*?display:\s*flex\s*!important;[\s\S]*?flex-direction:\s*column\s*!important;/);
    expect(fixCss).toMatch(/\.checkout-page__heroStats,[\s\S]*?\.checkout-page__summaryStrip,[\s\S]*?\.checkout-page__trustBar,[\s\S]*?\.checkout-page__benefitStrip\s*\{[\s\S]*?display:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.checkout-page > form,[\s\S]*?\.checkout-page > \.ant-form\s*\{[\s\S]*?order:\s*4\s*!important;[\s\S]*?display:\s*flex\s*!important;[\s\S]*?flex-direction:\s*column\s*!important;/);
    expect(fixCss).toMatch(/#checkout-address-card\s*\{[\s\S]*?order:\s*1\s*!important;[\s\S]*?scroll-margin-top:\s*76px\s*!important;/);
    expect(fixCss).toMatch(/#checkout-payment-card\s*\{[\s\S]*?order:\s*3\s*!important;/);
  });

  it('keeps empty checkout trust signals readable at common phone widths', () => {
    const checkoutSource = readCheckoutPageSource();
    const checkoutCss = readCheckoutCssSource();
    const fixCss = checkoutCss.slice(checkoutCss.indexOf('F2723:'));

    expect(readCheckoutSurfaceSource()).toContain('className="checkout-page__emptySignals"');
    expect(readCheckoutSurfaceSource()).toContain('data-checkout-recovery-path="cart"');
    expect(readCheckoutSurfaceSource()).toContain('data-checkout-recovery-path="products"');
    expect(readCheckoutSurfaceSource()).toContain('data-checkout-recovery-path="coupons"');
    expect(readCheckoutSurfaceSource()).toContain("t('pages.checkout.trustSecureTitle')");
    expect(readCheckoutSurfaceSource()).toContain("t('pages.checkout.trustSupportTitle')");
    expect(checkoutCss.indexOf('F2723:')).toBeGreaterThan(checkoutCss.indexOf('Android UI closure: checkout fields, empty state and pay actions.'));
    expect(fixCss).toContain('@media (max-width: 420px)');
    expect(fixCss).toMatch(/\.checkout-page__emptySignals\s*\{[^}]*display:\s*grid\s*!important;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;[^}]*width:\s*min\(100%,\s*360px\)\s*!important;[^}]*justify-content:\s*stretch\s*!important;/);
    expect(fixCss).toMatch(/\.checkout-page__emptySignals span\s*\{[^}]*flex:\s*initial\s*!important;[^}]*justify-content:\s*flex-start\s*!important;[^}]*overflow-wrap:\s*normal\s*!important;[^}]*word-break:\s*normal\s*!important;[^}]*white-space:\s*normal\s*!important;/);
  });

  it('pins Android checkout pay bar to safe-area bottom when the bottom nav is hidden', () => {
    const mobileAppCss = readMobileAppCssSource();
    const checkoutPayBarRules = Array.from(
      mobileAppCss.matchAll(/body\.shop-mobile-app\.shop-mobile-app\.shop-mobile-app \.shop-app-shell--checkout-flow \.checkout-page__mobilePayBar\s*\{([^}]*)\}/g),
    );
    const checkoutPayBarBottomRules = checkoutPayBarRules
      .map((match) => match[1])
      .filter((rule) => rule.includes('bottom:'));
    const finalCheckoutPayBarBottomRule = checkoutPayBarBottomRules[checkoutPayBarBottomRules.length - 1] || '';
    const fixCss = mobileAppCss.slice(mobileAppCss.indexOf('F3412:'));

    expect(fixCss).toContain('@media (max-width: 860px)');
    expect(finalCheckoutPayBarBottomRule).toContain('bottom: max(var(--shop-mobile-floating-action-gap, 10px), env(safe-area-inset-bottom, 0px)) !important;');
    expect(finalCheckoutPayBarBottomRule).not.toContain('--shop-mobile-bottom-nav-height');
  });

  it('keeps Android address Cascader sizing on one safe-area viewport formula', () => {
    const mobileAppCss = readMobileAppCssSource();
    const cascaderCss = mobileAppCss.slice(mobileAppCss.indexOf('Address cascader: keep linked region menus inside phone-width App popups.'));
    const finalCascaderCss = mobileAppCss.slice(mobileAppCss.indexOf('Submitted BUG-14: App address cascader linked levels must stay inside the phone frame.'));

    expect(cascaderCss).toContain('--shop-address-cascader-available-height: calc(100vh - 24px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));');
    expect(cascaderCss).toContain('--shop-address-cascader-available-height: calc(100dvh - 24px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));');
    expect(cascaderCss).toContain('max-height: var(--shop-address-cascader-available-height) !important;');
    expect(cascaderCss).toContain('max-height: var(--shop-address-cascader-level-height) !important;');
    expect(finalCascaderCss).toContain('height: auto !important;');
    expect(finalCascaderCss).toContain('flex-direction: column !important;');
    expect(finalCascaderCss).toContain('max-height: var(--shop-address-cascader-available-height) !important;');
    expect(finalCascaderCss).toContain('height: var(--shop-address-cascader-level-height) !important;');
    expect(cascaderCss).not.toMatch(/\b(?:56|66)dvh\b/);
  });


  it('labels coupon opportunity actions with checkout context', async () => {
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: {
        subtotal: 120,
        discountAmount: 0,
        shippingFee: 30,
        payableAmount: 150,
        availableCoupons: [{
          id: 20,
          couponName: 'Save 10',
          couponType: 'FULL_REDUCTION',
          thresholdAmount: 200,
          reductionAmount: 10,
        }],
      },
    });

    renderCheckout();

    await waitFor(() => {
      expect(couponApi.quote).toHaveBeenCalled();
    });
    const reviewCouponsButton = await screen.findByRole('button', {
      name: 'Review coupons: Coupon within reach',
    }, { timeout: 5000 });
    expect(reviewCouponsButton).toHaveAttribute('title', 'Review coupons: Coupon within reach');
  });

  it('normalizes null coupon arrays from quote responses', async () => {
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: {
        subtotal: 120,
        discountAmount: 0,
        shippingFee: 30,
        payableAmount: 150,
        availableCoupons: null,
      },
    });

    renderCheckout();

    expect(await screen.findByRole('button', { name: 'Coupon: Select coupon' })).toBeInTheDocument();
    expect(screen.getByTitle('Coupon: Select coupon')).toBeInTheDocument();
    expect(screen.queryByRole('button', {
      name: /Review coupons/,
    })).not.toBeInTheDocument();
  });

  it('maps coupon validation errors to specific localized checkout messages', () => {
    const t = (key: string) => ({
      'pages.checkout.couponErrorExpired': '优惠券已过期',
      'pages.checkout.couponErrorMinimum': '订单未达到优惠券门槛',
      'pages.checkout.couponUnavailable': '所选优惠券不可用',
    }[key] || key);

    expect(getCheckoutCouponErrorMessage({
      response: { status: 400, data: { error: 'Order amount does not meet coupon threshold' } },
    }, '所选优惠券不可用', t, 'zh')).toBe('订单未达到优惠券门槛');

    expect(getCheckoutCouponErrorMessage({
      response: { status: 400, data: { error: 'Coupon has expired' } },
    }, '所选优惠券不可用', t, 'zh')).toBe('优惠券已过期');
  });

  it('validates checkout postal codes against the selected region rules', () => {
    expect(isValidCheckoutPostalCode('100000', ['\u4e2d\u56fd', 'Beijing'])).toBe(true);
    expect(isValidCheckoutPostalCode('1000', ['\u4e2d\u56fd', 'Beijing'])).toBe(false);
    expect(isValidCheckoutPostalCode('01000', ['\u58a8\u897f\u54e5', 'Ciudad de M\u00e9xico'])).toBe(true);
    expect(isValidCheckoutPostalCode('0100A', ['\u58a8\u897f\u54e5', 'Ciudad de M\u00e9xico'])).toBe(false);
    expect(isValidCheckoutPostalCode('10001-1234', ['United States'])).toBe(true);
    expect(isValidCheckoutPostalCode('SW1A 1AA', ['United Kingdom'])).toBe(true);
  });

  it('shows specific coupon quote errors instead of the generic unavailable copy', async () => {
    (couponApi.quote as jest.Mock).mockRejectedValue({
      response: {
        status: 400,
        data: { error: 'Order amount does not meet coupon threshold' },
      },
    });

    renderCheckout();

    expect(await screen.findByText('This order does not meet the coupon minimum. Add more items or choose another coupon.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText('The selected coupon is unavailable')).not.toBeInTheDocument();
  });

  it('announces checkout form validation errors in an aria-live region', async () => {
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => false);
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [901]);
    (getGuestCartItems as jest.Mock).mockReturnValue([{
      id: 901,
      userId: 0,
      productId: 101,
      quantity: 1,
      productName: 'Pet food',
      imageUrl: 'https://cdn.example.com/pet-food.jpg',
      price: 120,
      stock: 5,
      productStatus: 'ACTIVE',
    }]);
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });

    renderCheckout();

    const liveRegion = await screen.findByRole('status', { name: 'Checkout validation errors' });
    expect(liveRegion).toHaveAttribute('aria-live', 'polite');
    expect(liveRegion).toHaveAttribute('aria-atomic', 'true');

    const form = document.querySelector('form');
    expect(form).toBeTruthy();
    await runCheckoutFormEvent(() => fireEvent.submit(form!));

    await waitFor(() => {
      expect(liveRegion).toHaveTextContent('checkout field(s) need attention');
      expect(liveRegion).toHaveTextContent('Enter email');
      expect(liveRegion).toHaveTextContent('Enter recipient');
      expect(liveRegion).toHaveTextContent('Enter postal code');
    });
  });

  it('announces checkout status messages in an aria-live region', async () => {
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (orderApi.checkout as jest.Mock).mockRejectedValueOnce({
      response: { status: 500, data: {} },
    });

    renderCheckout();

    const statusRegion = await screen.findByRole('status', { name: 'Checkout status updates' });
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveAttribute('aria-atomic', 'true');

    expect(await screen.findByRole('radio', { name: /Stripe/ }, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => {
      const submitButton = document.querySelector('.checkout-page__submitButton') as HTMLButtonElement | null;
      expect(submitButton).toBeTruthy();
      expect(submitButton).not.toBeDisabled();
    });

    await runCheckoutFormEvent(() => fireEvent.click(document.querySelector('.checkout-page__submitButton') as HTMLButtonElement));

    await waitFor(() => {
      expect(orderApi.checkout).toHaveBeenCalled();
      expect(screen.getByRole('status', { name: 'Checkout status updates' })).toHaveTextContent('Failed to create order, try again later');
    });
  });

  it('associates checkout validation errors with the fields that failed', async () => {
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => false);
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [901]);
    (getGuestCartItems as jest.Mock).mockReturnValue([{
      id: 901,
      userId: 0,
      productId: 101,
      quantity: 1,
      productName: 'Pet food',
      imageUrl: 'https://cdn.example.com/pet-food.jpg',
      price: 120,
      stock: 5,
      productStatus: 'ACTIVE',
    }]);
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });

    renderCheckout();

    expect(document.querySelector('form')).toBeNull();
    await screen.findByLabelText('Email');
    const form = document.querySelector('form');
    expect(form).toBeTruthy();
    await runCheckoutFormEvent(() => fireEvent.submit(form!));

    await waitFor(() => {
      expectDescribedByText(screen.getByLabelText('Email'), 'Enter email');
      expectDescribedByText(screen.getByLabelText('Recipient'), 'Enter recipient');
      expectDescribedByText(screen.getByLabelText('Postal code'), 'Enter postal code');
    });
  });

  it('sends autoSelectCoupon opt-out to quote and checkout when the shopper declines coupons', () => {
    const quoteHookSource = require('fs').readFileSync(
      require('path').resolve(__dirname, '../hooks/useCheckoutCouponQuote.ts'),
      'utf8',
    ) as string;
    const orderActionsSource = require('fs').readFileSync(
      require('path').resolve(__dirname, '../hooks/useCheckoutOrderActions.ts'),
      'utf8',
    ) as string;

    expect(quoteHookSource).toContain('const autoSelectCoupon = !couponManuallyChanged && conversionConfig.checkout.autoSelectBestCoupon;');
    expect(quoteHookSource).toContain('autoSelectCoupon,');
    expect(orderActionsSource).toContain('selectedUserCouponId == null ? { autoSelectCoupon: false } : {}');
  });

  it('elevates checkout region and coupon popups above sticky header and mobile navigation chrome', () => {
    const formSectionsSource = require('fs').readFileSync(
      require('path').resolve(__dirname, '../components/checkout/CheckoutFormSections.tsx'),
      'utf8',
    ) as string;
    const checkoutCssSource = require('fs').readFileSync(
      require('path').resolve(__dirname, 'Checkout.css'),
      'utf8',
    ) as string;

    expect(formSectionsSource.match(/popupZIndex=\{2700\}/g)?.length).toBe(3);
    expect(formSectionsSource).not.toContain('popupZIndex={2400}');
    expect(checkoutCssSource).toMatch(/body \.checkout-region-cascader-popup\.shop-cascader__popup\s*\{\s*z-index:\s*2700;/);
  });

  it('renders checkout step progress, redeems promo code, and submits customerNote', async () => {
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => true);
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'user-jwt' : null));
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [501]);
    (cartApi.getItems as jest.Mock).mockResolvedValue({
      data: [{
        id: 501,
        productId: 101,
        quantity: 1,
        productName: 'Smart Feeder',
        imageUrl: 'https://cdn.example.com/feeder.jpg',
        price: 120,
        stock: 5,
        productStatus: 'ACTIVE',
      }],
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({
      data: [{
        id: 12,
        recipientName: 'Maria Lopez',
        phone: '5512345678',
        region: ['MX', 'CDMX', 'Roma Norte'],
        postalCode: '06700',
        detailAddress: 'Av Alvaro Obregon 120',
        address: 'MX CDMX Roma Norte 06700 Av Alvaro Obregon 120',
        isDefault: true,
      }],
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: {
        subtotal: 120,
        discountAmount: 0,
        shippingFee: 0,
        payableAmount: 120,
        availableCoupons: [],
      },
    });
    (couponApi.redeemCode as jest.Mock).mockResolvedValue({
      data: {
        id: 88,
        couponId: 15,
        code: 'PET10',
        status: 'UNUSED',
        couponName: 'Pet10 Promo',
        couponType: 'FULL_REDUCTION',
        thresholdAmount: 50,
        reductionAmount: 10,
      },
    });
    (orderApi.checkout as jest.Mock).mockResolvedValue({
      data: { id: 901, orderNo: 'SO-901', totalAmount: 110, status: 'PENDING_PAYMENT', customerNote: 'Gate code 4321' },
    });
    (paymentApi.create as jest.Mock).mockResolvedValue({
      data: { id: 701, orderId: 901, orderNo: 'SO-901', amount: 110, channel: 'STRIPE', status: 'PENDING' },
    });

    renderCheckout();

    const stepNav = await screen.findByRole('navigation', { name: 'Checkout progress' });
    expect(stepNav).toHaveTextContent('1. Shipping');
    expect(stepNav).toHaveTextContent('2. Payment & Promo');
    expect(stepNav).toHaveTextContent('3. Confirm Order');

    const promoInput = screen.getByLabelText('Promo / Coupon Code');
    fireEvent.change(promoInput, { target: { value: 'pet10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(couponApi.redeemCode).toHaveBeenCalledWith('PET10');
      expect(screen.getAllByText('Promo code "PET10" applied!').length).toBeGreaterThan(0);
    });

    const noteTextarea = screen.getByRole('textbox', { name: 'Order Note / Delivery Instructions' });
    fireEvent.change(noteTextarea, { target: { value: 'Gate code 4321' } });
    expect(screen.getByText('14/500 characters')).toBeInTheDocument();

    await waitFor(() => {
      const submitBtn = document.querySelector('.checkout-page__submitButton') as HTMLButtonElement | null;
      expect(submitBtn).toBeTruthy();
      expect(submitBtn).not.toBeDisabled();
    });

    await runCheckoutFormEvent(() => fireEvent.click(document.querySelector('.checkout-page__submitButton') as HTMLButtonElement));

    await waitFor(() => {
      expect(orderApi.checkout).toHaveBeenCalledWith(
        expect.objectContaining({
          userCouponId: 88,
          customerNote: 'Gate code 4321',
        }),
        expect.anything(),
      );
    });
  });

  it('saves a new shipping address to address book on signed-in checkout without blocking order placement on save failure', async () => {
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (addressApi.create as jest.Mock).mockRejectedValueOnce(new Error('Address service temporarily unavailable'));
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (orderApi.checkout as jest.Mock).mockResolvedValue({
      data: { id: 902, orderNo: 'SO-902', totalAmount: 150, status: 'PENDING_PAYMENT' },
    });
    (paymentApi.create as jest.Mock).mockResolvedValue({
      data: { id: 702, orderId: 902, orderNo: 'SO-902', amount: 150, channel: 'STRIPE', status: 'PENDING' },
    });

    renderCheckout();

    const saveBox = await screen.findByTestId('checkout-save-address-box');
    expect(saveBox).toBeInTheDocument();
    expect(screen.getByText('5-digit Mexico postal code (CP), e.g. 06600')).toBeInTheDocument();
    expect(screen.getByText('10-digit Mexico phone number, e.g. 55 1234 5678')).toBeInTheDocument();

    const saveCheckbox = screen.getByRole('checkbox', { name: 'Save this address to my address book' });
    fireEvent.click(saveCheckbox);
    const defaultCheckbox = await screen.findByRole('checkbox', { name: 'Set as default shipping address' });
    fireEvent.click(defaultCheckbox);

    fireEvent.change(screen.getByPlaceholderText('Enter recipient'), { target: { value: 'Maria Lopez' } });
    fireEvent.change(screen.getByPlaceholderText('Enter phone'), { target: { value: '5512345678' } });
    fireEvent.change(screen.getByPlaceholderText('Street address'), { target: { value: 'Av Reforma 222 Int 5' } });
    fireEvent.change(screen.getByPlaceholderText('Postal code'), { target: { value: '06600' } });

    const regionTrigger = screen.getByRole('button', { name: /Region/i });
    await runCheckoutFormEvent(() => fireEvent.click(regionTrigger));
    const mexicoOption = await screen.findByRole('option', { name: /Mexico/i });
    await runCheckoutFormEvent(() => fireEvent.click(mexicoOption));
    const cdmxOption = await screen.findByRole('option', { name: /Mexico City|CDMX|Ciudad de/i });
    await runCheckoutFormEvent(() => fireEvent.click(cdmxOption));
    const cuauhtemocOption = await screen.findByRole('option', { name: /Cuauhtémoc/i });
    await runCheckoutFormEvent(() => fireEvent.click(cuauhtemocOption));
    const centroOption = await screen.findByRole('option', { name: 'Centro' });
    await runCheckoutFormEvent(() => fireEvent.click(centroOption));

    await waitFor(() => {
      const submitBtn = document.querySelector('.checkout-page__submitButton') as HTMLButtonElement | null;
      expect(submitBtn).toBeTruthy();
      expect(submitBtn).toHaveAttribute('type', 'submit');
      expect(submitBtn).not.toBeDisabled();
    });

    await runCheckoutFormEvent(() => fireEvent.click(document.querySelector('.checkout-page__submitButton') as HTMLButtonElement));

    await waitFor(() => {
      expect(orderApi.checkout).toHaveBeenCalled();
      expect(addressApi.create).toHaveBeenCalledWith(expect.objectContaining({
        recipientName: 'Maria Lopez',
        postalCode: '06600',
        isDefault: true,
      }));
      expect(paymentApi.create).toHaveBeenCalledWith(902, 'STRIPE', undefined, undefined);
    });
  }, 15000);

  it('replaces the auto-opening gift modal with a non-blocking inline reward banner inside the order summary', () => {
    const mainShellSource = readCheckoutMainShellSource();
    const formSectionsSource = readCheckoutFormSectionsSource();
    const hookSource = require('fs').readFileSync(
      require('path').resolve(__dirname, '../hooks/useCheckoutGiftCelebration.ts'),
      'utf8',
    ) as string;

    expect(hookSource).not.toContain('setGiftCelebrationOpen(true)');
    expect(mainShellSource).not.toContain('checkout-page__giftCelebrationModal');
    expect(mainShellSource).toContain('onDismissGiftBanner={onDismissGiftBanner}');
    expect(formSectionsSource).toContain('data-checkout-gift-reward-banner="true"');
    expect(formSectionsSource).toContain('data-checkout-gift-banner-dismiss="true"');
    expect(formSectionsSource).toContain("t('pages.checkout.giftModalTitle')");
    expect(formSectionsSource).toContain("t('pages.checkout.giftUnlocked'");
  });

  it('passes active UI language locale into checkout derived totals and keeps desktop 2-column layout', () => {
    const checkoutSource = readCheckoutPageSource();
    const checkoutCss = readCheckoutCssSource();

    expect(checkoutSource).toContain('const dateLocale = resolveCheckoutDeliveryLocale(language);');
    expect(checkoutSource).toContain('locale: dateLocale');
    expect(checkoutSource).toContain('market: checkoutMarket');
    expect(checkoutCss).toContain('.checkout-page__giftBanner');
    expect(checkoutCss).toContain('.checkout-page__formPrimary');
    expect(checkoutCss).toContain('.checkout-page__formSummaryAside');
    expect(checkoutCss).toMatch(/@media \(min-width:\s*1024px\)[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*400px/);
    expect(checkoutCss).toMatch(/\.checkout-page__formSummaryAside[\s\S]*?position:\s*sticky;[\s\S]*?top:\s*96px;/);
  });

  it('echoes customerNote in checkout summary and confirmation shells, surfaces coupon quote retry, and offers one-click best coupon apply', () => {
    const formSectionsSource = readCheckoutFormSectionsSource();
    const shellSource = readCheckoutShellSource();
    const mainShellSource = readCheckoutMainShellSource();
    const checkoutSource = readCheckoutPageSource();

    expect(formSectionsSource).toContain('data-testid="checkout-summary-customer-note"');
    expect(shellSource).toContain('data-testid="checkout-pending-customer-note"');
    expect(shellSource).toContain('data-testid="checkout-active-customer-note"');
    expect(formSectionsSource).toContain('data-checkout-coupon-quote-error="true"');
    expect(formSectionsSource).toContain('onRetryCouponQuote');
    expect(formSectionsSource).toContain('data-checkout-best-coupon-suggestion="true"');
    expect(formSectionsSource).toContain('data-checkout-apply-best-coupon="true"');
    expect(mainShellSource).toContain('customerNote={customerNote}');
    expect(mainShellSource).toContain('bestCouponSuggestion={bestCouponSuggestion}');
    expect(checkoutSource).toContain('handleApplyBestCoupon');
    expect(checkoutSource).toContain('handleRetryCouponQuote');
  });

  it('surfaces inline edit recovery for incomplete saved addresses and saves updates via addressApi.update', async () => {
    const incompleteAddress = {
      id: 11,
      userId: 7,
      recipientName: 'Maria',
      phone: '5512345678',
      region: ['Mexico', 'Mexico City', 'Cuauhtémoc', 'Centro'],
      postalCode: '',
      detailAddress: 'Av Reforma 222',
      address: 'Mexico Mexico City Cuauhtémoc Centro Av Reforma 222',
      isDefault: true,
    };
    const updatedAddress = {
      ...incompleteAddress,
      postalCode: '06600',
      address: 'Mexico Mexico City Cuauhtémoc Centro 06600 Av Reforma 222',
    };
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [incompleteAddress] });
    (addressApi.update as jest.Mock).mockResolvedValue({ data: updatedAddress });

    renderCheckout();

    const manageLink = await screen.findByRole('link', { name: 'Manage addresses' });
    expect(manageLink).toHaveAttribute('href', '/profile?tab=addresses');

    const incompleteAlert = await screen.findByText('This saved address needs more details before checkout');
    expect(incompleteAlert).toBeInTheDocument();

    const editTrigger = document.querySelector<HTMLButtonElement>('[data-checkout-complete-selected-address="true"]');
    expect(editTrigger).not.toBeNull();
    expect(editTrigger?.closest('[role="radio"]')).toBeNull();

    await runCheckoutFormEvent(() => fireEvent.click(editTrigger as HTMLButtonElement));
    expect(await screen.findByText('Edit saved address')).toBeInTheDocument();

    const postalInput = screen.getByPlaceholderText('Postal code');
    await runCheckoutFormEvent(() => fireEvent.change(postalInput, { target: { value: '06600' } }));

    const saveBtn = document.querySelector<HTMLButtonElement>('[data-checkout-save-edited-address="true"]');
    expect(saveBtn).not.toBeNull();
    await runCheckoutFormEvent(() => fireEvent.click(saveBtn as HTMLButtonElement));

    await waitFor(() => {
      expect(addressApi.update).toHaveBeenCalledWith(11, expect.objectContaining({
        recipientName: 'Maria',
        postalCode: '06600',
        detailAddress: 'Av Reforma 222',
        isDefault: true,
      }));
    });

    await waitFor(() => {
      expect(document.querySelector('[data-checkout-incomplete-address-alert="true"]')).toBeNull();
    });
  }, 15000);

  it('deletes a saved address from checkout with confirmation and falls back cleanly', async () => {
    const firstAddress = {
      id: 21,
      userId: 7,
      recipientName: 'Alex',
      phone: '5512345678',
      region: ['China', 'Beijing'],
      postalCode: '100000',
      detailAddress: '100 Pet Commerce St',
      address: 'China Beijing 100000 100 Pet Commerce St',
      isDefault: true,
    };
    const secondAddress = {
      id: 22,
      userId: 7,
      recipientName: 'Morgan',
      phone: '5512345679',
      region: ['China', 'Shanghai'],
      postalCode: '200000',
      detailAddress: '200 Pet Commerce St',
      address: 'China Shanghai 200000 200 Pet Commerce St',
      isDefault: false,
    };
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [firstAddress, secondAddress] });
    (addressApi.delete as jest.Mock).mockResolvedValue({ data: { deleted: true } });

    renderCheckout();

    const firstRadio = await screen.findByRole('radio', { name: /Alex/ });
    expect(firstRadio).toHaveAttribute('aria-checked', 'true');

    const deleteTrigger = document.querySelector<HTMLButtonElement>('[data-checkout-delete-address="21"]');
    expect(deleteTrigger).not.toBeNull();
    expect(deleteTrigger?.closest('[role="radio"]')).toBeNull();

    await runCheckoutFormEvent(() => fireEvent.click(deleteTrigger as HTMLButtonElement));
    const confirmDialog = await screen.findByRole('alertdialog');
    const confirmDelete = within(confirmDialog).getByRole('button', { name: /^Delete: Alex/i });
    await runCheckoutFormEvent(() => fireEvent.click(confirmDelete));

    await waitFor(() => {
      expect(addressApi.delete).toHaveBeenCalledWith(21);
    });
    await waitFor(() => {
      expect(screen.queryByRole('radio', { name: /Alex/ })).not.toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /Morgan/ })).toHaveAttribute('aria-checked', 'true');
    });
  });

  it('promotes a non-default saved address to default via 1-click Set default on Checkout', async () => {
    const primaryAddress = {
      id: 31,
      userId: 7,
      recipientName: 'Alex',
      phone: '5512345678',
      region: ['China', 'Shanghai'],
      postalCode: '200000',
      detailAddress: '100 Pet Commerce St',
      address: 'China Shanghai 200000 100 Pet Commerce St',
      isDefault: true,
    };
    const secondaryAddress = {
      id: 32,
      userId: 7,
      recipientName: 'Morgan',
      phone: '5512345679',
      region: ['China', 'Shanghai'],
      postalCode: '200000',
      detailAddress: '200 Pet Commerce St',
      address: 'China Shanghai 200000 200 Pet Commerce St',
      isDefault: false,
    };
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [primaryAddress, secondaryAddress] });
    (addressApi.setDefault as jest.Mock).mockResolvedValue({ data: {} });

    renderCheckout();

    await screen.findByRole('radio', { name: /Alex/ });
    expect(document.querySelector('[data-checkout-set-default-address="31"]')).toBeNull();
    const setDefaultBtn = document.querySelector<HTMLButtonElement>('[data-checkout-set-default-address="32"]');
    expect(setDefaultBtn).not.toBeNull();

    await runCheckoutFormEvent(() => fireEvent.click(setDefaultBtn as HTMLButtonElement));

    await waitFor(() => {
      expect(addressApi.setDefault).toHaveBeenCalledWith(32);
    });
    await waitFor(() => {
      expect(document.querySelector('[data-checkout-set-default-address="32"]')).toBeNull();
      expect(document.querySelector('[data-checkout-set-default-address="31"]')).not.toBeNull();
    });
  });

  it('keeps checkout saved-address management locale keys in 100% parity across en, es, and zh', () => {
    const fs = require('fs');
    const path = require('path');
    const keys = [
      'manageAddresses',
      'editAddress',
      'editingAddressTitle',
      'saveAddressChanges',
      'cancelEditAddress',
      'addressIncompleteTag',
      'addressIncompleteAlertTitle',
      'addressIncompleteAlertDescription',
      'completeAddressAction',
      'deleteAddressConfirm',
      'addressUpdatedSuccess',
      'addressUpdateFailed',
      'addressDeletedSuccess',
      'addressDeleteFailed',
    ];
    for (const locale of ['en', 'es', 'zh']) {
      const data = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, `../locales/${locale}.json`), 'utf8'),
      ) as { pages?: { checkout?: Record<string, string> } };
      for (const key of keys) {
        expect(data.pages?.checkout?.[key]).toBeTruthy();
      }
    }
  });

  it('streamlines above-form checkout chrome and renders the paymentUnavailable alert only once', async () => {
    const mainShell = readCheckoutMainShellSource();
    expect(mainShell).not.toContain('<CheckoutHeroSection');
    expect(mainShell).not.toContain('<CheckoutSummaryStrip');
    expect(mainShell).not.toContain('<CheckoutConfirmationBand');
    expect(mainShell.indexOf('<Form')).toBeLessThan(mainShell.indexOf('<CheckoutItemsCard'));
    expect(mainShell.indexOf('<Form')).toBeLessThan(mainShell.indexOf('<CheckoutBenefitStrip'));
    expect(mainShell.indexOf('<Form')).toBeLessThan(mainShell.indexOf('<CheckoutSupportCoachPanel'));

    renderCheckout();

    await screen.findAllByText('Payment methods are temporarily unavailable');
    expect(document.querySelectorAll('[data-checkout-payment-unavailable="true"]')).toHaveLength(1);
  });

  it.each(['pending', 'active'])('confirms rollback from the %s payment result before restoring cart lines', async (phase) => {
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }] });
    (orderApi.checkout as jest.Mock).mockResolvedValueOnce({ data: { id: 45, orderNo: 'SO-45', totalAmount: 150, status: 'PENDING_PAYMENT' } });
    if (phase === 'pending') (paymentApi.create as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    else (paymentApi.create as jest.Mock).mockResolvedValueOnce({ data: { id: 51, orderId: 45, amount: 150, channel: 'STRIPE', status: 'PENDING' } });
    (orderApi.cancelPending as jest.Mock).mockResolvedValueOnce({ data: { status: 'CANCELLED' } });
    (cartApi.addItem as jest.Mock).mockResolvedValueOnce({ data: [] });
    renderCheckout();
    await screen.findByRole('radio', { name: /Stripe/ });
    await waitFor(() => expect(document.querySelector('.checkout-page__submitButton')).toHaveAttribute('type', 'submit'));
    await runCheckoutFormEvent(() => fireEvent.click(document.querySelector('.checkout-page__submitButton') as HTMLButtonElement));
    const rollback = await screen.findByRole('button', { name: /Cancel payment and restore cart/ });
    await waitFor(() => expect(rollback).toBeEnabled());
    fireEvent.click(rollback);
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this pending payment?' });
    expect(dialog).toHaveTextContent('SO-45');
    expect(orderApi.cancelPending).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel payment and restore cart' }));
    await waitFor(() => expect(cartApi.addItem).toHaveBeenCalledTimes(1));
    expect(orderApi.cancelPending).toHaveBeenCalledWith(45, undefined, undefined);
    expect(orderApi.cancel).not.toHaveBeenCalled();
  });

  it('handles 100%-coupon-covered 0-payable orders cleanly without invoking payment creation', async () => {
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: {
        subtotal: 120,
        discountAmount: 120,
        shippingFee: 0,
        payableAmount: 0,
        selectedUserCouponId: 88,
        availableCoupons: [{
          id: 88,
          couponName: '100% Off Gift',
          couponType: 'FULL_REDUCTION',
          thresholdAmount: 0,
          reductionAmount: 120,
        }],
      },
    });
    (orderApi.checkout as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 777,
        orderNo: 'ORD-FREE-777',
        status: 'PENDING_SHIPMENT',
        totalAmount: 0,
      },
    });

    renderCheckout();

    expect(await screen.findByRole('radio', { name: /Stripe/ }, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => {
      const submitButton = document.querySelector('.checkout-page__submitButton') as HTMLButtonElement | null;
      expect(submitButton).toBeTruthy();
      expect(submitButton).not.toBeDisabled();
    });

    await runCheckoutFormEvent(() => fireEvent.click(document.querySelector('.checkout-page__submitButton') as HTMLButtonElement));

    await waitFor(() => {
      expect(orderApi.checkout).toHaveBeenCalledTimes(1);
    });
    expect(paymentApi.create).not.toHaveBeenCalled();
    expect(await screen.findByText(/ORD-FREE-777/)).toBeInTheDocument();
    expect(document.querySelector('[data-checkout-zero-payable-confirmed="true"]')).toBeTruthy();
  });

  it('accepts guest promo codes cleanly and forwards couponCode to guestCheckout', async () => {
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => false);
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [901]);
    (getGuestCartItems as jest.Mock).mockReturnValue([{
      id: 901,
      userId: 0,
      productId: 101,
      quantity: 1,
      productName: 'Pet food',
      imageUrl: 'https://cdn.example.com/pet-food.jpg',
      price: 120,
      stock: 5,
      productStatus: 'ACTIVE',
    }]);
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quoteGuestPromoCode as jest.Mock).mockResolvedValueOnce({
      data: {
        valid: true,
        code: 'PET10',
        couponName: 'Pet 10 Off',
        subtotal: 120,
        discountAmount: 12,
        finalAmount: 108,
        reason: null,
      },
    });

    renderCheckout();

    const promoInput = await screen.findByLabelText('Promo / Coupon Code');
    await runCheckoutFormEvent(() => fireEvent.change(promoInput, { target: { value: '  pet10 ' } }));
    const applyBtn = screen.getByRole('button', { name: 'Apply' });
    await runCheckoutFormEvent(() => fireEvent.click(applyBtn));

    expect(screen.queryByText('Sign in to redeem promo codes')).not.toBeInTheDocument();
    expect((await screen.findAllByText(/Promo code PET10 valid/)).length).toBeGreaterThan(0);

    const orderActions = readCheckoutOrderActionsSource();
    expect(orderActions).toContain('couponCode: normalizedGuestCouponCode');
  });

  it('toggles optional Mexico SAT/CFDI tax invoice section and forwards validated fields to orderApi.checkout', async () => {
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => true);
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [101]);
    (cartApi.getItems as jest.Mock).mockResolvedValue({
      data: [{
        id: 101,
        userId: 1,
        productId: 501,
        quantity: 1,
        productName: 'Deluxe Cat Tree',
        imageUrl: 'https://cdn.example.com/tree.jpg',
        price: 120,
        stock: 5,
        productStatus: 'ACTIVE',
      }],
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({
      data: [{
        id: 1,
        recipientName: 'Ana Lopez',
        phone: '5512345678',
        region: ['CDMX', 'Cuauhtemoc'],
        postalCode: '06600',
        detailAddress: 'Av Reforma 123',
        address: 'CDMX Cuauhtemoc 06600 Av Reforma 123',
        isDefault: true,
      }],
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: {
        subtotal: 120,
        discountAmount: 0,
        shippingFee: 0,
        payableAmount: 120,
        selectedUserCouponId: null,
        availableCoupons: [],
      },
    });
    (orderApi.checkout as jest.Mock).mockResolvedValue({
      data: {
        id: 88,
        orderNo: 'ORD-CFDI-88',
        totalAmount: 120,
        status: 'PENDING_PAYMENT',
        invoiceRequested: true,
        taxRfc: 'XAXX010101000',
      },
    });
    (paymentApi.create as jest.Mock).mockResolvedValue({
      data: { id: 90, orderId: 88, status: 'PENDING', channel: 'STRIPE' },
    });

    renderCheckout();

    const taxToggle = await screen.findByRole('checkbox', { name: /Mexico SAT \/ CFDI/i });
    expect(taxToggle).not.toBeChecked();
    expect(screen.queryByLabelText('RFC')).not.toBeInTheDocument();

    await runCheckoutFormEvent(() => fireEvent.click(taxToggle));
    expect(taxToggle).toBeChecked();

    await runCheckoutFormEvent(() => fireEvent.change(screen.getByLabelText('RFC'), { target: { value: 'xaxx010101000' } }));
    await runCheckoutFormEvent(() => fireEvent.change(screen.getByLabelText('Legal / Business Name'), { target: { value: 'Mascotas MX SA de CV' } }));
    await runCheckoutFormEvent(() => fireEvent.change(screen.getByLabelText('Fiscal Postal Code'), { target: { value: '06600' } }));
    await runCheckoutFormEvent(() => fireEvent.change(screen.getByLabelText('Tax Regime'), { target: { value: '601' } }));

    await waitFor(() => {
      const submitButton = document.querySelector('.checkout-page__submitButton') as HTMLButtonElement | null;
      expect(submitButton).toBeTruthy();
      expect(submitButton).not.toBeDisabled();
    });

    await runCheckoutFormEvent(() => fireEvent.click(document.querySelector('.checkout-page__submitButton') as HTMLButtonElement));

    await waitFor(() => {
      expect(orderApi.checkout).toHaveBeenCalledWith(
        expect.objectContaining({
          invoiceRequested: true,
          taxRfc: 'XAXX010101000',
          taxLegalName: 'Mascotas MX SA de CV',
          taxCfdiUse: 'G03',
          taxPostalCode: '06600',
          taxRegime: '601',
        }),
        expect.any(Object),
      );
    });
  });

  it('validates guest promo codes via couponApi.quoteGuestPromoCode, applies real discount totals, and supports removal', async () => {
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => false);
    (getLocalStorageItem as jest.Mock).mockReturnValue(null);
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [902]);
    (getGuestCartItems as jest.Mock).mockReturnValue([{
      id: 902,
      userId: 0,
      productId: 501,
      quantity: 2,
      price: 200,
      effectivePrice: 200,
      productName: 'Premium Dog Kibble',
      stock: 10,
      productStatus: 'ACTIVE',
      imageUrl: '/kibble.jpg',
    }]);
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quoteGuestPromoCode as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          valid: false,
          code: 'BADCODE',
          couponName: null,
          subtotal: 400,
          discountAmount: 0,
          finalAmount: 400,
          reason: 'Promo code has expired',
        },
      })
      .mockResolvedValueOnce({
        data: {
          valid: true,
          code: 'SAVE50',
          couponName: 'Save $50',
          subtotal: 400,
          discountAmount: 50,
          finalAmount: 350,
          reason: null,
        },
      });

    renderCheckout();

    const promoInput = await screen.findByLabelText('Promo / Coupon Code');
    const applyBtn = screen.getByRole('button', { name: 'Apply' });

    // Invalid code shows backend rejection reason and applies zero discount
    await runCheckoutFormEvent(() => fireEvent.change(promoInput, { target: { value: 'badcode' } }));
    await runCheckoutFormEvent(() => fireEvent.click(applyBtn));

    await waitFor(() => {
      expect(couponApi.quoteGuestPromoCode).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'BADCODE',
          subtotal: 400,
          shippingFee: 30,
          items: [{ productId: 501, quantity: 2 }],
        }),
        expect.any(Object),
      );
    });
    expect((await screen.findAllByText('Promo code has expired')).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-checkout-discount-line="true"]')).toBeNull();
    expect(document.querySelector('[data-checkout-promo-remove="true"]')).toBeNull();

    // Valid code applies real discount into summary totals and surfaces Remove button
    await runCheckoutFormEvent(() => fireEvent.change(promoInput, { target: { value: 'save50' } }));
    await runCheckoutFormEvent(() => fireEvent.click(applyBtn));

    await waitFor(() => {
      expect(document.querySelector('[data-checkout-discount-line="true"]')).toHaveTextContent('Promo code (SAVE50): -$50.00');
    });
    expect(document.querySelector('[data-checkout-loyalty-points="380"]')).not.toBeNull();

    // Removing the guest promo code clears the discount line
    const removeBtn = document.querySelector('[data-checkout-promo-remove="true"]') as HTMLButtonElement;
    expect(removeBtn).not.toBeNull();
    await runCheckoutFormEvent(() => fireEvent.click(removeBtn));

    expect(document.querySelector('[data-checkout-discount-line="true"]')).toBeNull();
    expect(document.querySelector('[data-checkout-loyalty-points="430"]')).not.toBeNull();
  });

  it('maps guest promo reasonCode to localized copy and shows cart-changed warning when cart subtotal changes', async () => {
    const { addGuestCartItem } = require('../utils/guestCart');
    const initialGuestCart = [{
      id: 905,
      userId: 0,
      productId: 505,
      quantity: 1,
      price: 300,
      effectivePrice: 300,
      productName: 'Deluxe Cat Tree',
      stock: 10,
      productStatus: 'ACTIVE',
      imageUrl: '/tree.jpg',
    }];
    const updatedGuestCart = [
      ...initialGuestCart,
      {
        id: 906,
        userId: 0,
        productId: 610,
        quantity: 1,
        price: 120,
        effectivePrice: 120,
        productName: 'Catnip Toy',
        stock: 8,
        productStatus: 'ACTIVE',
        imageUrl: '/toy.jpg',
      },
    ];
    mockCartBenefitTarget = { remainingAmount: 599, reason: 'shipping' };
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => false);
    (getLocalStorageItem as jest.Mock).mockReturnValue(null);
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [905]);
    (getGuestCartItems as jest.Mock).mockReturnValue(initialGuestCart);
    (addGuestCartItem as jest.Mock).mockImplementation(() => {
      (getGuestCartItems as jest.Mock).mockReturnValue(updatedGuestCart);
      return updatedGuestCart[1];
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quoteGuestPromoCode as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          valid: false,
          code: 'NEEDMORE',
          couponName: null,
          subtotal: 300,
          discountAmount: 0,
          finalAmount: 300,
          reason: 'Raw backend English text',
          reasonCode: 'MIN_SPEND_NOT_MET',
        },
      })
      .mockResolvedValueOnce({
        data: {
          valid: true,
          code: 'SAVE30',
          couponName: 'Save 30',
          subtotal: 300,
          discountAmount: 30,
          finalAmount: 270,
          reason: null,
          reasonCode: null,
        },
      });

    renderCheckout();

    const promoInput = await screen.findByLabelText('Promo / Coupon Code');
    const applyBtn = screen.getByRole('button', { name: 'Apply' });

    await runCheckoutFormEvent(() => fireEvent.change(promoInput, { target: { value: 'needmore' } }));
    await runCheckoutFormEvent(() => fireEvent.click(applyBtn));

    // Localized reasonCode message takes precedence over raw backend English string
    expect((await screen.findAllByText('Your cart subtotal does not meet the minimum spend for this promo code.')).length).toBeGreaterThan(0);

    // Apply valid code
    await runCheckoutFormEvent(() => fireEvent.change(promoInput, { target: { value: 'save30' } }));
    await runCheckoutFormEvent(() => fireEvent.click(applyBtn));
    await waitFor(() => {
      expect(document.querySelector('[data-checkout-discount-line="true"]')).toHaveTextContent('Promo code (SAVE30): -$30.00');
    });

    // Adding an add-on changes subtotal -> clears stale discount and surfaces cart-changed warning notice
    await waitFor(() => expect(latestAddOnHandler).not.toBeNull());
    await act(async () => {
      await latestAddOnHandler?.({
        id: 610,
        name: 'Catnip Toy',
        price: 120,
        stock: 8,
        status: 'ACTIVE',
        imageUrl: '/toy.jpg',
      });
    });

    await waitFor(() => {
      expect(document.querySelector('[data-checkout-discount-line="true"]')).toBeNull();
    });
    expect((await screen.findAllByText('Your cart changed — please re-apply your promo code to refresh the discount.')).length).toBeGreaterThan(0);
  });

  it('supports in-checkout 1-click loyalty points redemption that refreshes coupons, auto-selects issued userCouponId, and dispatches loyalty update', async () => {
    const { dispatchDomEvent } = require('../utils/domEvents');
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => true);
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'member-jwt' : null));
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [701]);
    (cartApi.getItems as jest.Mock).mockResolvedValue({
      data: [{
        id: 701,
        userId: 1,
        productId: 301,
        quantity: 2,
        price: 250,
        effectivePrice: 250,
        productName: 'Organic Pet Food',
        stock: 15,
        productStatus: 'ACTIVE',
        imageUrl: '/food.jpg',
      }],
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quote as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          subtotal: 500,
          discountAmount: 0,
          shippingFee: 30,
          payableAmount: 530,
          availableCoupons: [],
        },
      })
      .mockResolvedValue({
        data: {
          subtotal: 500,
          discountAmount: 50,
          shippingFee: 30,
          payableAmount: 480,
          availableCoupons: [{
            id: 888,
            couponId: 44,
            couponName: 'Loyalty $50 Off',
            couponType: 'FULL_REDUCTION',
            thresholdAmount: 300,
            reductionAmount: 50,
            status: 'UNUSED',
          }],
        },
      });
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({
      data: {
        pointsBalance: 600,
        tierMultiplier: 1.5,
        rewardCatalog: [
          { code: 'REWARD_50', pointsCost: 500, reductionAmount: 50, thresholdAmount: 300, validDays: 30 },
          { code: 'REWARD_120', pointsCost: 1000, reductionAmount: 120, thresholdAmount: 600, validDays: 30 },
        ],
      },
    });
    (loyaltyApi.redeemReward as jest.Mock).mockResolvedValue({
      data: {
        pointsBalance: 100,
        coupon: { id: 44, name: 'Loyalty $50 Off', code: 'LOY50' },
        userCoupon: { id: 888, couponId: 44, couponName: 'Loyalty $50 Off', status: 'UNUSED' },
      },
    });

    renderCheckout();

    const redeemSection = await waitFor(() => {
      const el = document.querySelector('[data-checkout-loyalty-redeem="true"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(redeemSection.querySelector('[data-checkout-loyalty-balance="true"]')).toHaveTextContent('Available: 600 pts');
    const redeemBtn = redeemSection.querySelector('[data-checkout-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement;
    expect(redeemBtn).not.toBeNull();
    expect(redeemSection.querySelector('[data-checkout-loyalty-redeem-btn="REWARD_120"]')).toBeNull();

    await runCheckoutFormEvent(() => fireEvent.click(redeemBtn));

    await waitFor(() => {
      expect(loyaltyApi.redeemReward).toHaveBeenCalledWith(
        'REWARD_50',
        { idempotencyKey: expect.stringMatching(/^loy-chk-REWARD_50-/) },
      );
    });
    await waitFor(() => {
      expect(couponApi.quote).toHaveBeenCalledWith(expect.objectContaining({ userCouponId: 888 }), expect.any(Object));
    });
    expect(dispatchDomEvent).toHaveBeenCalledWith('shop:coupons-updated');
    expect(dispatchDomEvent).toHaveBeenCalledWith('shop:loyalty-updated', { pointsBalance: 100 });
    expect(redeemSection.querySelector('[data-checkout-loyalty-balance="true"]')).toHaveTextContent('Available: 100 pts');
    expect(redeemSection.querySelector('[data-checkout-loyalty-insufficient="true"]')).toHaveTextContent(
      'Earn 400 more pts to unlock a reward voucher.',
    );
    expect((await screen.findAllByText('Voucher redeemed and applied to your checkout!')).length).toBeGreaterThan(0);
  });

  it('guards checkout loyalty redemption when cart subtotal is below thresholdAmount and shows wallet-only notice if quote returns $0 mid-flight', async () => {
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => true);
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'member-jwt' : null));
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [702]);
    (cartApi.getItems as jest.Mock).mockResolvedValue({
      data: [{
        id: 702,
        userId: 1,
        productId: 302,
        quantity: 1,
        price: 200,
        effectivePrice: 200,
        productName: 'Catnip Toy Bundle',
        stock: 15,
        productStatus: 'ACTIVE',
        imageUrl: '/toy.jpg',
      }],
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: {
        subtotal: 200,
        discountAmount: 0,
        shippingFee: 30,
        payableAmount: 230,
        availableCoupons: [],
      },
    });
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({
      data: {
        pointsBalance: 1200,
        tierMultiplier: 1,
        rewardCatalog: [
          { code: 'REWARD_50', pointsCost: 500, reductionAmount: 50, thresholdAmount: 300, validDays: 30 },
          { code: 'REWARD_120', pointsCost: 1000, reductionAmount: 120, thresholdAmount: 600, validDays: 30 },
        ],
      },
    });

    const { unmount } = renderCheckout();

    const redeemSection = await waitFor(() => {
      const el = document.querySelector('[data-checkout-loyalty-redeem="true"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });

    // Both affordable rewards are disabled because cart subtotal ($200) < $300 and $600 thresholds
    const reward50Btn = redeemSection.querySelector('[data-checkout-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement;
    const reward120Btn = redeemSection.querySelector('[data-checkout-loyalty-redeem-btn="REWARD_120"]') as HTMLButtonElement;
    expect(reward50Btn).toBeDisabled();
    expect(reward120Btn).toBeDisabled();
    expect(redeemSection.querySelector('[data-checkout-loyalty-min-spend="REWARD_50"]')).toHaveTextContent('Min. spend $300.00');
    expect(redeemSection.querySelector('[data-checkout-loyalty-add-more="REWARD_50"]')).toHaveTextContent(
      'Add $100.00 more to use on this order',
    );
    expect(redeemSection.querySelector('[data-checkout-loyalty-add-more="REWARD_120"]')).toHaveTextContent(
      'Add $400.00 more to use on this order',
    );
    fireEvent.click(reward50Btn);
    expect(loyaltyApi.redeemReward).not.toHaveBeenCalled();

    unmount();

    // Mid-flight wallet-only fallback: eligible subtotal at click time, but refreshed quote returns $0 discount
    (cartApi.getItems as jest.Mock).mockResolvedValue({
      data: [{
        id: 702,
        userId: 1,
        productId: 302,
        quantity: 2,
        price: 250,
        effectivePrice: 250,
        productName: 'Catnip Toy Bundle',
        stock: 15,
        productStatus: 'ACTIVE',
        imageUrl: '/toy.jpg',
      }],
    });
    (couponApi.quote as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          subtotal: 500,
          discountAmount: 0,
          shippingFee: 30,
          payableAmount: 530,
          availableCoupons: [],
        },
      })
      .mockResolvedValue({
        data: {
          subtotal: 250,
          discountAmount: 0,
          shippingFee: 30,
          payableAmount: 280,
          availableCoupons: [{
            id: 999,
            couponId: 44,
            couponName: 'Loyalty $50 Off',
            couponType: 'FULL_REDUCTION',
            thresholdAmount: 300,
            reductionAmount: 50,
            status: 'UNUSED',
          }],
        },
      });
    (loyaltyApi.redeemReward as jest.Mock).mockResolvedValue({
      data: {
        pointsBalance: 700,
        coupon: { id: 44, name: 'Loyalty $50 Off', code: 'LOY50', thresholdAmount: 300 },
        userCoupon: { id: 999, couponId: 44, couponName: 'Loyalty $50 Off', thresholdAmount: 300, status: 'UNUSED' },
      },
    });

    renderCheckout();

    const eligibleRedeemBtn = await waitFor(() => {
      const btn = document.querySelector('[data-checkout-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      expect(btn).not.toBeDisabled();
      return btn as HTMLButtonElement;
    });

    await runCheckoutFormEvent(() => fireEvent.click(eligibleRedeemBtn));

    await waitFor(() => {
      expect(loyaltyApi.redeemReward).toHaveBeenCalledWith(
        'REWARD_50',
        { idempotencyKey: expect.stringMatching(/^loy-chk-REWARD_50-/) },
      );
    });
    expect(
      (await screen.findAllByText('Voucher saved to your wallet. Add more items to meet the minimum spend for this order.')).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText('Voucher redeemed and applied to your checkout!')).toBeNull();
  });

  it('prevents double loyalty redemption via synchronous ref lock and suppresses contradictory toasts when quote fails while settling', async () => {
    const accessibleMessage = require('../utils/accessibleMessage') as {
      announceAccessibleMessage: (text: string, type?: string) => void;
    };
    const announceSpy = jest.spyOn(accessibleMessage, 'announceAccessibleMessage');
    try {
      (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => true);
      (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'member-jwt' : null));
      (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [703]);
      (cartApi.getItems as jest.Mock).mockResolvedValue({
        data: [{
          id: 703,
          userId: 1,
          productId: 303,
          quantity: 2,
          price: 250,
          effectivePrice: 250,
          productName: 'Deluxe Dog Harness',
          stock: 10,
          productStatus: 'ACTIVE',
          imageUrl: '/harness.jpg',
        }],
      });
      (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
      (paymentApi.getChannels as jest.Mock).mockResolvedValue({
        data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
      });
      (couponApi.quote as jest.Mock)
        .mockResolvedValueOnce({
          data: {
            subtotal: 500,
            discountAmount: 0,
            shippingFee: 30,
            payableAmount: 530,
            availableCoupons: [],
          },
        })
        .mockRejectedValueOnce({
          response: { status: 400, data: { code: 'MIN_SPEND_NOT_MET', message: 'Minimum spend not met' } },
        })
        .mockResolvedValue({
          data: {
            subtotal: 500,
            discountAmount: 0,
            shippingFee: 30,
            payableAmount: 530,
            availableCoupons: [],
          },
        });
      (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({
        data: {
          pointsBalance: 1200,
          tierMultiplier: 1,
          rewardCatalog: [
            { code: 'REWARD_50', pointsCost: 500, reductionAmount: 50, thresholdAmount: 300, validDays: 30 },
          ],
        },
      });

      let resolveRedeem!: (value: unknown) => void;
      (loyaltyApi.redeemReward as jest.Mock).mockImplementation(
        () => new Promise((resolve) => {
          resolveRedeem = resolve;
        }),
      );

      renderCheckout();

      const redeemBtn = await waitFor(() => {
        const btn = document.querySelector('[data-checkout-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement | null;
        expect(btn).not.toBeNull();
        expect(btn).not.toBeDisabled();
        return btn as HTMLButtonElement;
      });

      announceSpy.mockClear();

      // Rapid double-click in the same tick before React disables the button
      fireEvent.click(redeemBtn);
      fireEvent.click(redeemBtn);

      expect(loyaltyApi.redeemReward).toHaveBeenCalledTimes(1);
      expect(loyaltyApi.redeemReward).toHaveBeenCalledWith(
        'REWARD_50',
        { idempotencyKey: expect.stringMatching(/^loy-chk-REWARD_50-/) },
      );

      await act(async () => {
        resolveRedeem({
          data: {
            pointsBalance: 700,
            coupon: { id: 44, name: 'Loyalty $50 Off', code: 'LOY50', thresholdAmount: 300 },
            userCoupon: { id: 901, couponId: 44, couponName: 'Loyalty $50 Off', thresholdAmount: 300, status: 'UNUSED' },
          },
        });
        await Promise.resolve();
      });

      expect(
        (await screen.findAllByText('Voucher saved to your wallet. Add more items to meet the minimum spend for this order.')).length,
      ).toBeGreaterThan(0);
      expect(screen.queryByText('Voucher redeemed and applied to your checkout!')).toBeNull();

      const announcedTypesAndTexts = announceSpy.mock.calls.map(([text, type]) => [type, text]);
      expect(announcedTypesAndTexts).toContainEqual([
        'info',
        'Voucher saved to your wallet. Add more items to meet the minimum spend for this order.',
      ]);
      expect(announcedTypesAndTexts.some(([type]) => type === 'success')).toBe(false);
      expect(announcedTypesAndTexts.some(([type]) => type === 'error')).toBe(false);
    } finally {
      announceSpy.mockRestore();
    }
  });

  it('quotes and submits direct promo couponCode for authenticated checkout without wallet userCouponId', async () => {
    (hasAuthenticatedCartSession as jest.Mock).mockImplementation(() => true);
    (readCheckoutCartItemIds as jest.Mock).mockImplementation(() => [101]);
    (cartApi.getItems as jest.Mock).mockResolvedValue({
      data: [{
        id: 101,
        productId: 501,
        productName: 'Interactive Cat Wand',
        price: 200,
        quantity: 1,
        stock: 8,
      }],
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({
      data: [{
        id: 10,
        recipientName: 'Carlos Mendez',
        phone: '5512345678',
        region: ['Mexico', 'Ciudad de Mexico', 'Cuauhtemoc', 'Roma'],
        postalCode: '06700',
        detailAddress: 'Calle Orizaba 120',
        address: 'Ciudad de Mexico Cuauhtemoc Roma Calle Orizaba 120',
        isDefault: true,
      }],
    });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({
      data: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }],
    });
    (couponApi.quote as jest.Mock).mockImplementation((payload?: { couponCode?: string | null }) => {
      if (payload?.couponCode === 'SAVE20') {
        return Promise.resolve({
          data: {
            subtotal: 200,
            discountAmount: 40,
            shippingFee: 0,
            payableAmount: 160,
            selectedUserCouponId: null,
            appliedCouponCode: 'SAVE20',
            appliedCouponName: 'Save 20% Promo',
            availableCoupons: [],
          },
        });
      }
      return Promise.resolve({
        data: {
          subtotal: 200,
          discountAmount: 0,
          shippingFee: 0,
          payableAmount: 200,
          selectedUserCouponId: null,
          availableCoupons: [],
        },
      });
    });
    (couponApi.redeemCode as jest.Mock).mockRejectedValueOnce({
      response: { status: 400, data: { message: 'Checkout promo code only' } },
    });
    (orderApi.checkout as jest.Mock).mockResolvedValue({
      data: { id: 909, orderNo: 'SO-PROMO-909', status: 'PENDING_PAYMENT', totalAmount: 160 },
    });
    (paymentApi.create as jest.Mock).mockResolvedValue({
      data: { id: 709, orderId: 909, orderNo: 'SO-PROMO-909', amount: 160, channel: 'STRIPE', status: 'PENDING' },
    });

    renderCheckout();

    const promoInput = await screen.findByLabelText('Promo / Coupon Code');
    fireEvent.change(promoInput, { target: { value: 'save20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(couponApi.quote).toHaveBeenCalledWith(expect.objectContaining({
        couponCode: 'SAVE20',
        userCouponId: null,
        autoSelectCoupon: false,
      }));
      const couponCardHtml = document.getElementById('checkout-coupon-card')?.innerHTML || '';
      expect(couponCardHtml).toContain('data-checkout-promo-remove="true"');
    });

    await waitFor(() => {
      const submitBtn = document.querySelector('.checkout-page__submitButton') as HTMLButtonElement | null;
      expect(submitBtn).not.toBeDisabled();
    });

    await runCheckoutFormEvent(() => fireEvent.click(document.querySelector('.checkout-page__submitButton') as HTMLButtonElement));

    await waitFor(() => {
      expect(orderApi.checkout).toHaveBeenCalledWith(
        expect.objectContaining({
          couponCode: 'SAVE20',
          userCouponId: null,
        }),
        expect.anything(),
      );
    });
  });
});
