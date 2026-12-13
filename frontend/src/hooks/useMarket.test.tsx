import React from 'react';
import { act, render } from '@testing-library/react';
import { useMarket } from './useMarket';
import {
  applyRuntimeFxRates,
  DEFAULT_FX_RATES,
  resetRuntimeFxRates,
  setCurrency,
} from '../utils/market';

let mockReturnDays: number | undefined;
jest.mock('./useAppConfig', () => ({
  useAppConfig: () => ({
    config: { freeShippingThreshold: 899, defaultShippingFee: 30, returnWindowDays: mockReturnDays },
    loading: false,
  }),
}));

describe('useMarket', () => {
  beforeEach(() => {
    mockReturnDays = undefined;
    window.localStorage.clear();
    resetRuntimeFxRates();
  });

  afterEach(() => {
    resetRuntimeFxRates();
    window.localStorage.clear();
  });

  it('only publishes a valid configured return period', () => {
    const Probe = () => <span>{useMarket().returnWindowDays ?? 'none'}</span>;
    const { container, rerender } = render(<Probe />);
    expect(container.textContent).toBe('none');
    for (const days of [7, 14, 0, -1, 1.5, NaN]) {
      mockReturnDays = days;
      rerender(<Probe />);
      expect(container.textContent).toBe(days === 7 || days === 14 ? String(days) : 'none');
    }
  });

  it('re-renders mounted non-MXN consumers and invalidates formatMoney when live FX rates arrive', () => {
    setCurrency('USD');
    const seenFormatters = new Set<(value?: number | null) => string>();

    const PriceProbe = () => {
      const { currency, market, formatMoney, fxUpdatedAt } = useMarket();
      seenFormatters.add(formatMoney);
      return (
        <div>
          <span data-testid="currency">{currency}</span>
          <span data-testid="rate">{market.rateFromMxn}</span>
          <span data-testid="price">{formatMoney(100)}</span>
          <span data-testid="updated-at">{fxUpdatedAt || 'none'}</span>
        </div>
      );
    };

    const { getByTestId } = render(<PriceProbe />);
    expect(getByTestId('currency').textContent).toBe('USD');
    expect(Number(getByTestId('rate').textContent)).toBe(DEFAULT_FX_RATES.USD);
    expect(getByTestId('price').textContent).toBe('$5.50');
    expect(getByTestId('updated-at').textContent).toBe('none');
    expect(seenFormatters.size).toBe(1);

    act(() => {
      applyRuntimeFxRates({
        baseCurrency: 'MXN',
        fxRates: { USD: 0.08, EUR: 0.07 },
        fxUpdatedAt: '2026-12-01T18:00:00Z',
      });
    });

    expect(Number(getByTestId('rate').textContent)).toBe(0.08);
    expect(getByTestId('price').textContent).toBe('$8.00');
    expect(getByTestId('updated-at').textContent).toBe('2026-12-01T18:00:00Z');
    expect(seenFormatters.size).toBe(2);
  });
});
