import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SeventeenTrackWidget from './SeventeenTrackWidget';
import { logisticsApi } from '../api';
import { dispatchDomEvent } from '../utils/domEvents';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  logisticsApi: {
    track: jest.fn(),
  },
}));

jest.mock('../utils/domEvents', () => ({
  dispatchDomEvent: jest.fn(),
}));

const translate = (key: string) => {
  const labels: Record<string, string> = {
    'common.loading': 'Loading...',
    'common.status': 'Status',
    'pages.adminOrders.noTrackingNumber': 'No tracking number',
    'pages.adminOrders.track': 'Track',
    'pages.orderTracking.noTrackingData': 'No tracking data',
    'pages.orderTracking.trackingUnavailable': 'Live carrier tracking is not configured yet',
    'pages.orderTracking.trackingFailed': 'Failed to query logistics',
    'pages.orderTracking.trackingNumber': 'Tracking number',
    'pages.orderTracking.trackShipment': 'Track shipment',
    'pages.orderTracking.logistics': 'Logistics',
    'pages.orderTracking.title': 'Order tracking',
    'pages.orderTracking.copyTrackingNumber': 'Copy tracking number',
    'pages.orderTracking.trackingNumberCopied': 'Tracking number copied',
    'pages.orderTracking.copyTrackingFailed': 'Could not copy tracking number',
    'pages.orderTracking.emptyRecoveryHint': 'No live events yet. Copy the number, retry tracking, or contact support.',
    'pages.orderTracking.retryTracking': 'Retry tracking',
    'pages.orderTracking.shopAgain': 'Shop again',
    'pages.orderTracking.emptyCoupons': 'Browse coupons',
    'pages.orderTracking.stepInTransit': 'In transit',
    'pages.profile.contactSupport': 'Contact support',
    'status.DELIVERED': 'Delivered',
    'status.SHIPPED': 'Shipped',
    'status.RETURNED': 'Return refunded',
    'status.RETURN_SHIPPED': 'Return shipped',
  };
  return labels[key] || key;
};

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: translate,
  }),
}));

const renderWidget = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('SeventeenTrackWidget', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(navigator, {
      clipboard: {
        writeText: jest.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('keeps the empty state local and does not load the 17TRACK script on mount', () => {
    renderWidget(<SeventeenTrackWidget />);

    expect(logisticsApi.track).not.toHaveBeenCalled();
    expect(document.getElementById('seventeen-track-external-call')).toBeNull();
    expect(document.querySelector('script[src*="17track.net"]')).toBeNull();
    expect(screen.getByText('No tracking data')).toBeInTheDocument();
    expect(screen.getByText(/Copy the number, retry tracking/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /shop again/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /browse coupons/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /contact support/i })).toBeInTheDocument();
    expect(document.querySelector('[data-seventeen-track-recovery="true"]')).toBeTruthy();
  });

  it('queries the backend logistics API when the user searches', async () => {
    (logisticsApi.track as jest.Mock).mockResolvedValue({
      data: {
        trackingNumber: '1Z999',
        carrier: 'UPS',
        status: 'IN_TRANSIT',
        summary: 'Shipment is moving',
        events: [{
          time: '2026-05-27T08:00:00',
          location: 'Sorting center',
          description: 'Departed facility',
        }],
      },
    });

    renderWidget(<SeventeenTrackWidget carrierCode="UPS" />);

    fireEvent.change(screen.getByPlaceholderText('Tracking number'), { target: { value: ' 1Z999 ' } });
    fireEvent.click(screen.getByRole('button', { name: /Track shipment/i }));

    await waitFor(() => expect(logisticsApi.track).toHaveBeenCalledWith('1Z999', 'UPS', undefined, undefined, undefined, expect.objectContaining({ signal: expect.any(AbortSignal) })));
    expect(await screen.findByText('Departed facility')).toBeInTheDocument();
    expect(screen.getByText('In transit')).toBeInTheDocument();
    expect(screen.queryByText('IN_TRANSIT')).not.toBeInTheDocument();
    expect(screen.getByText('Shipment is moving')).toBeInTheDocument();
  });

  it('shows a clean no-data state when production logistics provider is not configured', async () => {
    (logisticsApi.track as jest.Mock).mockRejectedValue({
      response: { data: { error: 'Production logistics tracking provider is not configured' } },
    });

    renderWidget(<SeventeenTrackWidget trackingNumber="NO_PROVIDER" />);

    await waitFor(() => expect(logisticsApi.track).toHaveBeenCalledWith('NO_PROVIDER', undefined, undefined, undefined, undefined, expect.objectContaining({ signal: expect.any(AbortSignal) })));
    expect(await screen.findAllByText('No tracking data')).toBeTruthy();
    expect(screen.queryByText('EXTERNAL_EMPTY')).not.toBeInTheDocument();
    expect(screen.queryByText('Production logistics tracking provider is not configured')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy tracking number/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry tracking/i })).toBeInTheDocument();
  });

  it('explains transparent backend no-provider responses without fake events', async () => {
    (logisticsApi.track as jest.Mock).mockResolvedValue({
      data: {
        trackingNumber: 'NO_PROVIDER',
        carrier: 'STANDARD',
        status: 'TRACKING_UNAVAILABLE',
        summary: 'Real-time logistics tracking is not configured yet.',
        events: [],
      },
    });

    renderWidget(<SeventeenTrackWidget trackingNumber="NO_PROVIDER" />);

    await waitFor(() => expect(logisticsApi.track).toHaveBeenCalledWith('NO_PROVIDER', undefined, undefined, undefined, undefined, expect.objectContaining({ signal: expect.any(AbortSignal) })));
    expect(await screen.findAllByText('Live carrier tracking is not configured yet')).toHaveLength(2);
    expect(screen.queryByText('TRACKING_UNAVAILABLE')).not.toBeInTheDocument();
    expect(screen.getAllByText('Real-time logistics tracking is not configured yet.').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /copy tracking number/i })).toBeInTheDocument();
  });

  it('copies tracking number and opens support from empty recovery actions', async () => {
    renderWidget(<SeventeenTrackWidget trackingNumber="TRACK-42" />);

    fireEvent.click(await screen.findByRole('button', { name: /copy tracking number/i }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('TRACK-42'));

    fireEvent.click(screen.getByRole('button', { name: /contact support/i }));
    expect(dispatchDomEvent).toHaveBeenCalledWith('shop:open-support', expect.objectContaining({
      clearGuestContext: false,
    }));
  });

  it('cancels an in-flight tracking request when the widget unmounts', async () => {
    let resolveRequest: ((value: unknown) => void) | undefined;
    (logisticsApi.track as jest.Mock).mockImplementation((_trackingNumber, _carrier, _orderId, _guestEmail, _orderNo, options) => (
      new Promise((resolve) => {
        resolveRequest = resolve;
        options.signal.addEventListener('abort', () => resolve({ data: { trackingNumber: 'STALE', events: [] } }));
      })
    ));

    const { unmount } = renderWidget(<SeventeenTrackWidget trackingNumber="TRACK-43" />);
    await waitFor(() => expect(logisticsApi.track).toHaveBeenCalled());
    expect(document.querySelector('.seventeen-track-widget__spinner')).toBeTruthy();
    expect(document.querySelector('.seventeen-track-widget__skeleton')).toBeTruthy();
    const signal = (logisticsApi.track as jest.Mock).mock.calls[0][5].signal as AbortSignal;

    unmount();
    expect(signal.aborted).toBe(true);
    resolveRequest?.({ data: { trackingNumber: 'STALE', events: [] } });
  });
});
