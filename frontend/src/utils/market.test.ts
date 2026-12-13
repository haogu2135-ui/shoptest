import fs from 'fs';
import path from 'path';
import {
  applyRuntimeFxRates,
  convertMxnToMarketAmount,
  DEFAULT_FX_RATES,
  detectDefaultCurrency,
  formatMarketMoney,
  FX_RATES_UPDATED_EVENT,
  getCurrency,
  getMarket,
  getRuntimeFxRates,
  getRuntimeFxUpdatedAt,
  isNonBaseCurrency,
  resetRuntimeFxRates,
  setCurrency,
  withShippingConfig,
} from './market';

describe('market currency storage', () => {
  const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');

  const restoreLocalStorage = () => {
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(window, 'localStorage', originalLocalStorageDescriptor);
    }
  };

  const clearLocalStorage = () => {
    try {
      window.localStorage.clear();
    } catch (error) {
      void error;
    }
  };

  beforeEach(() => {
    restoreLocalStorage();
    clearLocalStorage();
    resetRuntimeFxRates();
  });

  afterEach(() => {
    restoreLocalStorage();
    clearLocalStorage();
    resetRuntimeFxRates();
  });

  it('falls back when localStorage cannot be read', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: jest.fn(() => {
          throw new Error('storage unavailable');
        }),
      },
    });

    expect(getCurrency()).toBe(detectDefaultCurrency());
  });

  it('still dispatches currency changes when persistence fails', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: jest.fn(() => null),
        setItem: jest.fn(() => {
          throw new Error('storage unavailable');
        }),
      },
    });
    const listener = jest.fn();
    window.addEventListener('shop:currency-changed', listener);

    setCurrency('MXN');

    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({ currency: 'MXN' });
    window.removeEventListener('shop:currency-changed', listener);
  });

  it('falls back when runtime passes an invalid currency', () => {
    const listener = jest.fn();
    window.addEventListener('shop:currency-changed', listener);

    const setRuntimeCurrency = setCurrency as (currency: string) => void;
    setRuntimeCurrency('DOGE');

    expect(localStorage.getItem('currency')).toBe('MXN');
    expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({ currency: 'MXN' });
    window.removeEventListener('shop:currency-changed', listener);
  });

  it('defaults ShopMX commercial home market to MXN when no currency is stored', () => {
    expect(detectDefaultCurrency()).toBe('MXN');
    expect(getCurrency()).toBe('MXN');
    expect(localStorage.getItem('currency')).toBe('MXN');
  });

  it('keeps shipping config and money formatting finite', () => {
    const market = getMarket('MXN');

    expect(withShippingConfig(market, { freeShippingThreshold: Infinity, defaultShippingFee: Number.NaN })).toEqual(market);
    expect(formatMarketMoney(Infinity, 'USD')).toBe('$0.00');
    expect(withShippingConfig(market, { freeShippingThreshold: -1 }).freeShippingThreshold).toBe(-1);
    expect(withShippingConfig(market, { freeShippingThreshold: -1, defaultShippingFee: 0 }).freeShippingThreshold).toBe(0);
  });

  it('formats money with the selected market currency instead of a hardcoded dollar prefix', () => {
    const mxnMarket = getMarket('MXN');
    const eurMarket = getMarket('EUR');

    expect(formatMarketMoney(100, 'MXN')).toBe(
      new Intl.NumberFormat(mxnMarket.locale, { style: 'currency', currency: mxnMarket.currency }).format(100 * mxnMarket.rateFromMxn),
    );
    expect(formatMarketMoney(100, 'EUR')).toBe(
      new Intl.NumberFormat(eurMarket.locale, { style: 'currency', currency: eurMarket.currency }).format(100 * eurMarket.rateFromMxn),
    );
    expect(formatMarketMoney(100, 'EUR')).not.toContain('$');
  });

  it('converts MXN catalog prices consistently for multi-currency JSON-LD structured data', () => {
    expect(convertMxnToMarketAmount(500, 'MXN')).toBe(500);
    expect(convertMxnToMarketAmount(500, 'USD')).toBeCloseTo(27.5, 4);
    expect(convertMxnToMarketAmount(500, 'EUR')).toBeCloseTo(25.5, 4);
    expect(convertMxnToMarketAmount(Number.NaN, 'USD')).toBe(0);

    const pagesDir = path.resolve(__dirname, '../pages');
    for (const file of ['ProductDetail.tsx', 'ProductList.tsx', 'Seckill.tsx']) {
      const pageSource = fs.readFileSync(path.join(pagesDir, file), 'utf8');
      expect(pageSource).toContain("import { convertMxnToMarketAmount } from '../utils/market';");
      expect(pageSource).toContain('convertMxnToMarketAmount(');
    }
  });

  it('hydrates live FX rates from AppConfig with safe fallback and emits update event', () => {
    const listener = jest.fn();
    window.addEventListener(FX_RATES_UPDATED_EVENT, listener);

    const applied = applyRuntimeFxRates({
      baseCurrency: 'MXN',
      fxRates: { MXN: 5, USD: 0.06, EUR: -1, GBP: Number.NaN, CAD: 0.08 },
      fxUpdatedAt: '2026-12-01T12:00:00Z',
    });

    expect(applied.MXN).toBe(1);
    expect(applied.USD).toBe(0.06);
    expect(applied.EUR).toBe(DEFAULT_FX_RATES.EUR);
    expect(applied.GBP).toBe(DEFAULT_FX_RATES.GBP);
    expect(applied.CAD).toBe(0.08);
    expect(getRuntimeFxUpdatedAt()).toBe('2026-12-01T12:00:00Z');
    expect(convertMxnToMarketAmount(100, 'USD')).toBeCloseTo(6, 4);
    expect(listener).toHaveBeenCalledTimes(1);

    // Calling again with identical values does not re-emit
    applyRuntimeFxRates({
      baseCurrency: 'MXN',
      fxRates: { MXN: 1, USD: 0.06, EUR: DEFAULT_FX_RATES.EUR, GBP: DEFAULT_FX_RATES.GBP, CAD: 0.08 },
      fxUpdatedAt: '2026-12-01T12:00:00Z',
    });
    expect(listener).toHaveBeenCalledTimes(1);

    // Null config safely restores defaults
    applyRuntimeFxRates(null);
    expect(getRuntimeFxRates()).toEqual(DEFAULT_FX_RATES);
    expect(getRuntimeFxUpdatedAt()).toBeNull();
    window.removeEventListener(FX_RATES_UPDATED_EVENT, listener);
  });

  it('detects non-base display currencies for MXN settlement disclosure', () => {
    expect(isNonBaseCurrency('MXN')).toBe(false);
    expect(isNonBaseCurrency('USD')).toBe(true);
    expect(isNonBaseCurrency('EUR')).toBe(true);
    expect(isNonBaseCurrency('GBP')).toBe(true);
    expect(isNonBaseCurrency('CAD')).toBe(true);
  });
});
