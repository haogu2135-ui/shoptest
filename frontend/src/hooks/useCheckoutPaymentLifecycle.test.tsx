import { renderHook } from '@testing-library/react';
import { useCheckoutPaymentLifecycle } from './useCheckoutPaymentLifecycle';
import { clearCheckoutIdempotencyKey, clearCheckoutPendingOrder } from '../utils/checkoutHelpers';
import type { PaymentCustomer } from '../types';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  orderApi: {},
  paymentApi: {},
}));
jest.mock('../utils/checkoutHelpers', () => ({
  ...jest.requireActual('../utils/checkoutHelpers'),
  clearCheckoutIdempotencyKey: jest.fn(),
  clearCheckoutPendingOrder: jest.fn(),
}));

test('keeps order recovery for unresolved payment states and clears it after payment', () => {
  const base = {
    pendingPaymentMethod: 'STRIPE',
    setPayment: jest.fn(),
    setCreatedOrder: jest.fn(),
    setPaymentCreateError: jest.fn(),
    showCheckoutMessage: jest.fn(),
    t: (key: string) => key,
  };
  const { rerender } = renderHook(({ status }: { status: string }) => useCheckoutPaymentLifecycle({
    ...base,
    payment: { id: 7, status } as PaymentCustomer,
    paymentStatus: status,
  }), { initialProps: { status: 'PENDING' } });

  expect(clearCheckoutIdempotencyKey).toHaveBeenCalled();
  expect(clearCheckoutPendingOrder).not.toHaveBeenCalled();
  rerender({ status: 'FAILED' });
  rerender({ status: 'EXPIRED' });
  rerender({ status: 'RECONCILE_REQUIRED' });
  expect(clearCheckoutPendingOrder).not.toHaveBeenCalled();
  rerender({ status: 'PAID' });
  expect(clearCheckoutPendingOrder).toHaveBeenCalledTimes(1);
  rerender({ status: 'REFUNDING' });
  rerender({ status: 'REFUNDED' });
  rerender({ status: 'CANCELLED' });
  expect(clearCheckoutPendingOrder).toHaveBeenCalledTimes(4);
});
