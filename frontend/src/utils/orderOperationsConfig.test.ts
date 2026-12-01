import type { Order } from '../types';
import {
  DIRECT_REFUND_ORDER_STATUSES,
  isOrderPartiallyRefunded,
  isOrderRefunded,
  orderSlaHours,
} from './orderOperationsConfig';

const makeOrder = (overrides: Partial<Order> = {}): Order => ({
  id: 1,
  orderNo: 'ORD-2026-0001',
  userId: 10,
  totalAmount: 200,
  status: 'COMPLETED',
  shippingAddress: 'CDMX',
  createdAt: '2026-12-01T00:00:00Z',
  ...overrides,
});

describe('orderOperationsConfig', () => {
  it('keeps return-shipped refund SLA aligned with backend quick filters', () => {
    expect(orderSlaHours.RETURN_SHIPPED).toBe(24);
  });

  it('includes RETURN_REFUNDING in direct refund statuses so stuck return refunds remain actionable', () => {
    expect(DIRECT_REFUND_ORDER_STATUSES.has('RETURN_REFUNDING')).toBe(true);
    expect(DIRECT_REFUND_ORDER_STATUSES.has('RETURN_SHIPPED')).toBe(true);
    expect(DIRECT_REFUND_ORDER_STATUSES.has('COMPLETED')).toBe(true);
    expect(DIRECT_REFUND_ORDER_STATUSES.has('CANCELLED')).toBe(false);
  });

  it('treats partially refunded orders with refundedAt as NOT fully refunded', () => {
    const partialOrder = makeOrder({
      status: 'COMPLETED',
      totalAmount: 200,
      refundedAmount: 50,
      refundedAt: '2026-12-01T12:00:00Z',
    });

    expect(isOrderRefunded(partialOrder)).toBe(false);
    expect(isOrderPartiallyRefunded(partialOrder)).toBe(true);
  });

  it('treats terminal refund statuses and full refundedAmount >= totalAmount as fully refunded', () => {
    expect(isOrderRefunded(makeOrder({ status: 'REFUNDED', refundedAmount: 0 }))).toBe(true);
    expect(isOrderPartiallyRefunded(makeOrder({ status: 'REFUNDED', refundedAmount: 50 }))).toBe(false);

    expect(isOrderRefunded(makeOrder({ status: 'RETURNED', refundedAmount: 0 }))).toBe(true);
    expect(isOrderPartiallyRefunded(makeOrder({ status: 'RETURNED', refundedAmount: 50 }))).toBe(false);

    const fullByAmount = makeOrder({
      status: 'COMPLETED',
      totalAmount: 199.99,
      refundedAmount: 199.99,
      refundedAt: '2026-12-01T12:00:00Z',
    });
    expect(isOrderRefunded(fullByAmount)).toBe(true);
    expect(isOrderPartiallyRefunded(fullByAmount)).toBe(false);
  });

  it('returns false for both refund flags when no amount has been refunded', () => {
    const unrefunded = makeOrder({
      status: 'RETURN_REFUNDING',
      totalAmount: 250,
      refundedAmount: 0,
      refundedAt: undefined,
    });
    expect(isOrderRefunded(unrefunded)).toBe(false);
    expect(isOrderPartiallyRefunded(unrefunded)).toBe(false);
  });
});
