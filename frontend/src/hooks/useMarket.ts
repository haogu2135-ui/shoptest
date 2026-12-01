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

  const market = useMemo(
    () => withShippingConfig(getMarket(currency), config),
    // fxVersion ensures mounted non-MXN consumers re-render when runtime FX rates update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currency, config, fxVersion],
  );
  const formatMoney = useCallback(
    (value?: number | null) => formatMarketMoney(value, currency),
    // fxVersion invalidates memoized money formatters when runtime FX rates update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currency, fxVersion],
  );
  const fxUpdatedAt = useMemo(
    () => getRuntimeFxUpdatedAt() ?? config?.fxUpdatedAt ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config?.fxUpdatedAt, fxVersion],
  );

  return { currency, market, setCurrency, formatMoney, fxUpdatedAt };
};
