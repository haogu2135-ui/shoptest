import type { AppConfig } from '../types';
import { dispatchDomEvent } from './domEvents';
import { getLocalStorageItem, setLocalStorageItem } from './safeStorage';

export type CurrencyCode = 'USD' | 'MXN' | 'EUR' | 'GBP' | 'CAD';

export interface MarketConfig {
  currency: CurrencyCode;
  locale: string;
  label: string;
  freeShippingThreshold: number;
  defaultShippingFee: number;
  rateFromMxn: number;
}

export const BASE_CURRENCY: CurrencyCode = 'MXN';
export const CURRENCY_STORAGE_KEY = 'currency';
export const CURRENCY_CHANGED_EVENT = 'shop:currency-changed';
export const FX_RATES_UPDATED_EVENT = 'shop:fx-rates-updated';

export const DEFAULT_FX_RATES: Readonly<Record<CurrencyCode, number>> = Object.freeze({
  USD: 0.055,
  MXN: 1,
  EUR: 0.051,
  GBP: 0.044,
  CAD: 0.075,
});

const SUPPORTED_CURRENCIES: readonly CurrencyCode[] = ['USD', 'MXN', 'EUR', 'GBP', 'CAD'];
const MAX_SAFE_FX_RATE = 1000;

export const markets: Record<CurrencyCode, MarketConfig> = {
  USD: { currency: 'USD', locale: 'en-US', label: 'USD $', freeShippingThreshold: 899, defaultShippingFee: 30, rateFromMxn: DEFAULT_FX_RATES.USD },
  MXN: { currency: 'MXN', locale: 'es-MX', label: 'MXN $', freeShippingThreshold: 899, defaultShippingFee: 30, rateFromMxn: DEFAULT_FX_RATES.MXN },
  EUR: { currency: 'EUR', locale: 'en-IE', label: 'EUR', freeShippingThreshold: 899, defaultShippingFee: 30, rateFromMxn: DEFAULT_FX_RATES.EUR },
  GBP: { currency: 'GBP', locale: 'en-GB', label: 'GBP', freeShippingThreshold: 899, defaultShippingFee: 30, rateFromMxn: DEFAULT_FX_RATES.GBP },
  CAD: { currency: 'CAD', locale: 'en-CA', label: 'CAD $', freeShippingThreshold: 899, defaultShippingFee: 30, rateFromMxn: DEFAULT_FX_RATES.CAD },
};

let runtimeFxUpdatedAt: string | null = null;

const normalizeFxRate = (value: unknown, fallback: number): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 && numeric <= MAX_SAFE_FX_RATE ? numeric : fallback;
};

const resolveConfigFxRate = (
  fxRates: Record<string, number> | null | undefined,
  code: CurrencyCode,
): number | undefined => {
  if (!fxRates || typeof fxRates !== 'object') return undefined;
  const direct = fxRates[code];
  if (direct !== undefined) return direct;
  const lower = fxRates[code.toLowerCase()];
  return lower;
};

export const isCurrencyCode = (value: string | null): value is CurrencyCode =>
  value === 'USD' || value === 'MXN' || value === 'EUR' || value === 'GBP' || value === 'CAD';

export const isNonBaseCurrency = (currency: CurrencyCode = getCurrency()): boolean =>
  isCurrencyCode(currency) && currency !== BASE_CURRENCY;

export const getRuntimeFxRates = (): Record<CurrencyCode, number> => ({
  USD: markets.USD.rateFromMxn,
  MXN: markets.MXN.rateFromMxn,
  EUR: markets.EUR.rateFromMxn,
  GBP: markets.GBP.rateFromMxn,
  CAD: markets.CAD.rateFromMxn,
});

export const getRuntimeFxUpdatedAt = (): string | null => runtimeFxUpdatedAt;

export const applyRuntimeFxRates = (
  config?: Pick<AppConfig, 'baseCurrency' | 'fxRates' | 'fxUpdatedAt'> | null,
): Record<CurrencyCode, number> => {
  let changed = false;
  for (const code of SUPPORTED_CURRENCIES) {
    const nextRate = code === BASE_CURRENCY
      ? 1
      : normalizeFxRate(resolveConfigFxRate(config?.fxRates, code), DEFAULT_FX_RATES[code]);
    if (markets[code].rateFromMxn !== nextRate) {
      markets[code].rateFromMxn = nextRate;
      changed = true;
    }
  }
  const normalizedUpdatedAt = typeof config?.fxUpdatedAt === 'string' && config.fxUpdatedAt.trim()
    ? config.fxUpdatedAt.trim()
    : null;
  if (runtimeFxUpdatedAt !== normalizedUpdatedAt) {
    runtimeFxUpdatedAt = normalizedUpdatedAt;
    changed = true;
  }
  const snapshot = getRuntimeFxRates();
  if (changed) {
    dispatchDomEvent(FX_RATES_UPDATED_EVENT, {
      fxRates: snapshot,
      fxUpdatedAt: runtimeFxUpdatedAt,
    });
  }
  return snapshot;
};

export const resetRuntimeFxRates = (): void => {
  for (const code of SUPPORTED_CURRENCIES) {
    markets[code].rateFromMxn = DEFAULT_FX_RATES[code];
  }
  runtimeFxUpdatedAt = null;
};

const readStoredCurrency = () => {
  return getLocalStorageItem(CURRENCY_STORAGE_KEY);
};

const writeStoredCurrency = (currency: CurrencyCode) => {
  setLocalStorageItem(CURRENCY_STORAGE_KEY, currency);
};

export const detectDefaultCurrency = (): CurrencyCode => {
  // ShopMX is a Mexico-first storefront (petsanything.com, MXN catalog/shipping).
  // Default to MXN so conversion recommends Mercado/OXXO/SPEI instead of USD/PayPal.
  if (typeof window === 'undefined') return 'MXN';
  const stored = readStoredCurrency();
  if (isCurrencyCode(stored)) return stored;

  // Persist home-market default so checkout, payments, and nav stay aligned across sessions.
  const home: CurrencyCode = 'MXN';
  writeStoredCurrency(home);
  return home;
};

export const getCurrency = (): CurrencyCode => detectDefaultCurrency();

export const setCurrency = (currency: CurrencyCode) => {
  const nextCurrency = isCurrencyCode(currency) ? currency : 'MXN';
  writeStoredCurrency(nextCurrency);
  dispatchDomEvent(CURRENCY_CHANGED_EVENT, { currency: nextCurrency });
};

export const getMarket = (currency: CurrencyCode = getCurrency()) => markets[currency] || markets.USD;

export const withShippingConfig = (
  market: MarketConfig,
  config?: {
    freeShippingThreshold?: number | null;
    defaultShippingFee?: number | null;
    fxRates?: Record<string, number> | null;
  },
): MarketConfig => {
  const threshold = Number(config?.freeShippingThreshold ?? market.freeShippingThreshold);
  const fee = Number(config?.defaultShippingFee ?? market.defaultShippingFee);
  const configuredRate = market.currency === BASE_CURRENCY
    ? 1
    : normalizeFxRate(resolveConfigFxRate(config?.fxRates, market.currency), market.rateFromMxn);
  return {
    ...market,
    freeShippingThreshold: fee === 0 ? 0 : Number.isFinite(threshold) ? threshold : market.freeShippingThreshold,
    defaultShippingFee: Number.isFinite(fee) ? Math.max(0, fee) : market.defaultShippingFee,
    rateFromMxn: configuredRate,
  };
};

export const convertMxnToMarketAmount = (value?: number | null, currency: CurrencyCode = getCurrency()) => {
  const market = getMarket(currency);
  const amount = Number(value);
  return (Number.isFinite(amount) ? amount : 0) * market.rateFromMxn;
};

export const formatMarketMoney = (value?: number | null, currency: CurrencyCode = getCurrency()) => {
  const market = getMarket(currency);
  const displayValue = convertMxnToMarketAmount(value, currency);
  return new Intl.NumberFormat(market.locale, {
    style: 'currency',
    currency: market.currency,
  }).format(displayValue);
};
