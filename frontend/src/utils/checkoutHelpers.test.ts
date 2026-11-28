import {
  deriveCheckoutDeliveryPromise,
  resolveCheckoutDeliveryLocale,
} from './checkoutHelpers';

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
