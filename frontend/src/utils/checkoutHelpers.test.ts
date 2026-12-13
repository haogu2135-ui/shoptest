import {
  buildCheckoutHeroHighlights,
  buildCheckoutShippingCopy,
  buildCheckoutSummaryCards,
  deriveCheckoutEstimatedShippingSummary,
  deriveCheckoutShippingQuoteState,
  checkoutPaymentActions,
  checkoutConfirmationKey,
  deriveCheckoutDeliveryPromise,
  resolveCheckoutDeliveryLocale,
  resolveCheckoutPaymentMethod,
} from './checkoutHelpers';

test('checkout only defaults a payment method when there is no prior choice', () => {
  const channels = [
    { code: 'SPEI', displayName: 'SPEI', market: 'MX', recommended: true },
    { code: 'OXXO', displayName: 'OXXO', market: 'MX' },
    { code: 'ALIPAY', displayName: 'Alipay', market: 'CN' },
  ];
  expect(resolveCheckoutPaymentMethod(null, channels, 'MXN')).toBe('SPEI');
  expect(resolveCheckoutPaymentMethod('OXXO', channels, 'MXN')).toBe('OXXO');
  expect(resolveCheckoutPaymentMethod('STRIPE', channels, 'MXN')).toBe('');
  expect(resolveCheckoutPaymentMethod('ALIPAY', channels, 'MXN')).toBe('');
  expect(resolveCheckoutPaymentMethod('SPEI', [], 'MXN')).toBe('');
});

test.each([-1, 899])('shipping policy matches the quoted fee at threshold %i', freeShippingThreshold => {
  const copy = buildCheckoutShippingCopy({
    t: (_, values) => String(values?.fee), formatMoney: String, shippingFee: 45, payableAmount: 245,
    freeShippingThreshold, shippingQuoteReady: true, shippingQuotePending: false,
    shippingQuoteFallbackActive: false, shippingQuoteUnavailable: false, couponQuoteErrorMessage: null,
  });
  expect(copy.shippingPolicyText).toBe('45');
  expect(copy.shippingFeeText).toBe('45');
});

test('disabled global shipping promotion shows a real fee, not a zero gap or free shipping', () => {
  const items = [{ id: 1, productId: 2, quantity: 1, price: 1100, productName: 'Travel kit', imageUrl: '' }];
  const estimate = deriveCheckoutEstimatedShippingSummary(items, -1, 1100);
  const result = deriveCheckoutShippingQuoteState({ cartTotal: 1100, cartItemCount: 1, freeShippingThreshold: -1,
    defaultShippingFee: 30, isGuestCheckout: true, couponQuote: null, couponQuoteStatus: 'idle', selectedUserCouponId: null,
    estimatedFreeShippingUnlocked: estimate.freeShippingUnlocked, estimatedRemainingAmount: estimate.remainingAmount,
    estimatedProgressPercent: estimate.progressPercent });
  expect(result.payableAmount).toBe(1130);
  expect(result.freeShippingUnlocked).toBe(false);
  const copy = { ...result, t: (key: string) => key, formatMoney: String, shippingPolicyText: 'Standard',
    shippingFeeText: '$30', payableAmountText: '$1130' };
  expect(buildCheckoutHeroHighlights(copy)[1].text).toBe('$30');
  expect(buildCheckoutSummaryCards(copy)[1]).toMatchObject({ title: 'pages.checkout.shippingFee', text: '$30' });
  expect(deriveCheckoutEstimatedShippingSummary([{ ...items[0], freeShipping: true }], -1, 1100).freeShippingUnlocked).toBe(true);
});

describe('checkout payment eligibility', () => {
  const payment = { status: 'PENDING', paymentUrl: 'https://pay.example/checkout' };
  it.each(['PAID', 'REFUNDING', 'REFUNDED', 'RECONCILE_REQUIRED', 'CANCELLED', 'UNKNOWN'])('blocks stale actions for %s', status => {
    expect(checkoutPaymentActions('PENDING_PAYMENT', { ...payment, status })).toEqual({ canOpen: false, canRetry: false });
  });
  it.each(['CANCELLED', 'PAID', 'PENDING_SHIPMENT', 'COMPLETED'])('checks the order even when payment still says pending: %s', status => {
    expect(checkoutPaymentActions(status, payment)).toEqual({ canOpen: false, canRetry: false });
  });
  it('separates a fresh payment attempt from opening an invalid link', () => {
    expect(checkoutPaymentActions('PENDING_PAYMENT', payment)).toEqual({ canOpen: true, canRetry: true });
    for (const change of [{ status: 'EXPIRED' }, { status: 'FAILED' }, { expiresAt: '2000-01-01' }, { expiresAt: 'broken' }]) {
      expect(checkoutPaymentActions('PENDING_PAYMENT', { ...payment, ...change })).toEqual({ canOpen: false, canRetry: true });
    }
  });
});

test('only confirms a free order after the server confirms its payment state', () => {
  expect(checkoutConfirmationKey({ status: 'PENDING_SHIPMENT', totalAmount: 0 })).toBe('pages.checkout.zeroPayableConfirmed');
  for (const totalAmount of [null, undefined, 120]) {
    expect(checkoutConfirmationKey({ status: 'PAID', totalAmount })).toBe('pages.checkout.paidTitle');
  }
  expect(checkoutConfirmationKey({ status: 'PENDING_PAYMENT', totalAmount: 0 })).toBeNull();
  expect(checkoutConfirmationKey({ status: 'CANCELLED', totalAmount: 0 })).toBeNull();
});

describe('checkoutHelpers delivery locale formatting', () => {
  it('maps active UI language to the matching delivery date locale', () => {
    expect(resolveCheckoutDeliveryLocale('en')).toBe('en-US');
    expect(resolveCheckoutDeliveryLocale('zh')).toBe('zh-CN');
    expect(resolveCheckoutDeliveryLocale('es')).toBe('es-MX');
    expect(resolveCheckoutDeliveryLocale(undefined, 'en-US')).toBe('en-US');
  });

  it('formats MXN delivery windows in the active UI language rather than defaulting to es-MX', () => {
    const fixedNow = new Date(2026, 10, 27, 10, 0, 0);

    const enPromise = deriveCheckoutDeliveryPromise({
      currency: 'MXN',
      locale: 'es-MX',
      language: 'en',
      now: fixedNow,
    });
    const zhPromise = deriveCheckoutDeliveryPromise({
      currency: 'MXN',
      locale: 'es-MX',
      language: 'zh',
      now: fixedNow,
    });
    const esPromise = deriveCheckoutDeliveryPromise({
      currency: 'MXN',
      locale: 'en-US',
      language: 'es',
      now: fixedNow,
    });

    expect(enPromise.windowText).toMatch(/Nov|Dec/);
    expect(enPromise.windowText).not.toMatch(/\bdic\b/i);
    expect(zhPromise.windowText).toMatch(/月/);
    expect(esPromise.windowText).toMatch(/nov|dic/i);
  });
});
