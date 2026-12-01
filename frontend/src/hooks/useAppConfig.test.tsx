import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { appConfigApi } from '../api';
import { useAppConfig } from './useAppConfig';
import { getRuntimeFxRates, getRuntimeFxUpdatedAt, resetRuntimeFxRates } from '../utils/market';

jest.mock('../api', () => ({
  appConfigApi: {
    get: jest.fn(),
  },
}));

describe('useAppConfig', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetRuntimeFxRates();
  });

  afterEach(() => {
    resetRuntimeFxRates();
  });

  it('applies runtime FX rates and updated timestamp when /app/config resolves', async () => {
    (appConfigApi.get as jest.Mock).mockResolvedValueOnce({
      data: {
        emailCodeEnabled: true,
        freeShippingThreshold: 999,
        defaultShippingFee: 49,
        baseCurrency: 'MXN',
        fxRates: { USD: 0.062, EUR: 0.058 },
        fxUpdatedAt: '2026-12-01T15:30:00Z',
      },
    });

    const Probe = () => {
      const { config, loading } = useAppConfig();
      return (
        <div>
          <span data-testid="loading">{loading ? 'yes' : 'no'}</span>
          <span data-testid="threshold">{config.freeShippingThreshold ?? ''}</span>
        </div>
      );
    };

    const { getByTestId } = render(<Probe />);

    await waitFor(() => expect(getByTestId('loading').textContent).toBe('no'));
    expect(getByTestId('threshold').textContent).toBe('999');
    expect(getRuntimeFxRates().USD).toBe(0.062);
    expect(getRuntimeFxRates().EUR).toBe(0.058);
    expect(getRuntimeFxUpdatedAt()).toBe('2026-12-01T15:30:00Z');
  });
});
