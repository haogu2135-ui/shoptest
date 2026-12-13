import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppConfig } from './useAppConfig';
import {
  CURRENCY_CHANGED_EVENT,
  CurrencyCode,
  FX_RATES_UPDATED_EVENT,
  formatMarketMoney,
  getCurrency,
  getMarket,
  getRuntimeFxUpdatedAt,
  setCurrency as persistCurrency,
  withShippingConfig,
} from '../utils/market';

export const useMarket = () => {
  const [currency, setCurrencyState] = useState<CurrencyCode>(() => getCurrency());
  const [fxVersion, setFxVersion] = useState(0);
  const { config } = useAppConfig();

  useEffect(() => {
    const syncCurrency = () => setCurrencyState(getCurrency());
    const syncFxRates = () => setFxVersion((prev) => prev + 1);
    window.addEventListener(CURRENCY_CHANGED_EVENT, syncCurrency);
    window.addEventListener(FX_RATES_UPDATED_EVENT, syncFxRates);
    window.addEventListener('storage', syncCurrency);
    return () => {
      window.removeEventListener(CURRENCY_CHANGED_EVENT, syncCurrency);
      window.removeEventListener(FX_RATES_UPDATED_EVENT, syncFxRates);
      window.removeEventListener('storage', syncCurrency);
    };
  }, []);

  const setCurrency = useCallback((nextCurrency: CurrencyCode) => {
    persistCurrency(nextCurrency);
    setCurrencyState(nextCurrency);
  }, []);

  const market = useMemo(() => {
    void fxVersion;
    return withShippingConfig(getMarket(currency), config);
  }, [currency, config, fxVersion]);
  const formatMoney = useCallback((value?: number | null) => {
    void fxVersion;
    return formatMarketMoney(value, currency);
  }, [currency, fxVersion]);
  const fxUpdatedAt = useMemo(() => {
    void fxVersion;
    return getRuntimeFxUpdatedAt() ?? config?.fxUpdatedAt ?? null;
  }, [config?.fxUpdatedAt, fxVersion]);

  const days = config?.returnWindowDays;
  const returnWindowDays = typeof days === 'number' && Number.isSafeInteger(days) && days > 0 ? days : null;
  return { currency, market, setCurrency, formatMoney, fxUpdatedAt, returnWindowDays };
};
