import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { logisticsCarrierApi } from '../api';
import { adminApi } from '../api/admin';
import OrderManagement from './OrderManagement';

jest.mock('../api/admin', () => ({
  adminApi: {
    getOrdersPage: jest.fn(),
    getMyPermissions: jest.fn(),
    getOrderItems: jest.fn(),
    getOrderPayments: jest.fn(),
    refundOrder: jest.fn(),
    updateOrderStatus: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  logisticsCarrierApi: {
    getAll: jest.fn().mockResolvedValue({ data: [] }),
  },
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value: number) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../components/SeventeenTrackWidget', () => () => <div data-testid="tracking-widget" />);

jest.mock('../components/ShopMessage', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
  },
}));

jest.mock('../i18n', () => {
  const t = (key: string, params?: Record<string, string | number>) => {
    const map: Record<string, string> = {
      'pages.adminOrders.title': 'Order management',
      'pages.adminOrders.refundNow': 'Refund now',
      'pages.adminOrders.restockRefundItems': 'Return items to inventory',
      'pages.adminOrders.refundReasonPlaceholder': 'Refund reason',
      'pages.adminOrders.refundConfirmAcknowledge': `Confirm refund ${params?.orderNo || ''}`,
      'pages.adminOrders.refundCompletedWithReference': `Refund completed: ${params?.reference || ''}`,
      'pages.adminOrders.changeStatus': 'Change status',
      'pages.adminOrders.rejectReturn': 'Reject return',
      'pages.adminOrders.confirmRejectReturnTitle': 'Reject this return request?',
      'pages.adminOrders.confirmRejectReturnContent': 'Order will return to completed status.',
      'pages.adminOrders.statusUpdated': 'Status updated',
      'pages.adminOrders.items': 'Items',
      'pages.adminOrders.printLabel': 'Print label',
      'common.cancel': 'Cancel',
      'common.confirm': 'Confirm',
      'common.close': 'Close',
      'status.RETURN_SHIPPED': 'Return shipped',
      'status.RETURN_REQUESTED': 'Return requested',
      'status.COMPLETED': 'Completed',
      'status.PAID': 'Paid',
    };
    if (map[key]) return map[key];
    if (params?.defaultValue !== undefined) return String(params.defaultValue);
    return key;
  };
  return {
    useLanguage: () => ({
      language: 'en',
      t,
    }),
  };
});

describe('OrderManagement refund restock toggle & return rejection reason', () => {
  jest.setTimeout(35000);
  const sampleOrders = [
    {
      id: 101,
      orderNo: 'ORD-101',
      userId: 7,
      totalAmount: 199.5,
      status: 'RETURN_SHIPPED',
      returnReason: 'Damaged bag',
      trackingNumber: 'TRK-101',
      createdAt: '2026-06-10T10:00:00Z',
    },
    {
      id: 102,
      orderNo: 'ORD-102',
      userId: 8,
      totalAmount: 89.0,
      status: 'RETURN_REQUESTED',
      returnReason: 'Changed mind',
      createdAt: '2026-06-11T10:00:00Z',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    (logisticsCarrierApi.getAll as jest.Mock).mockResolvedValue({ data: [] });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: {
        role: 'SUPER_ADMIN',
        permissions: ['orders', 'orders:status', 'orders:fulfillment', 'orders:payment', 'orders:refund'],
      },
    });
    (adminApi.getOrdersPage as jest.Mock).mockResolvedValue({
      data: {
        items: sampleOrders,
        page: 1,
        size: 20,
        total: sampleOrders.length,
        totalPages: 1,
        summary: {},
      },
    });
    (adminApi.getOrderItems as jest.Mock).mockResolvedValue({
      data: [{ id: 1, productId: 10, productName: 'Pet Bed', quantity: 1, price: 199.5 }],
    });
    (adminApi.getOrderPayments as jest.Mock).mockResolvedValue({
      data: [{ id: 501, orderId: 101, orderNo: 'ORD-101', channel: 'STRIPE', status: 'PAID', amount: 199.5 }],
    });
    (adminApi.refundOrder as jest.Mock).mockResolvedValue({
      data: { message: 'ok', payment: { id: 501, refundReference: 're_test_123' } },
    });
    (adminApi.updateOrderStatus as jest.Mock).mockResolvedValue({ data: { message: 'ok' } });
  });

  it('allows unchecking restock on RETURN_SHIPPED refunds and sends restock: false', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Damaged bag')).toBeInTheDocument();

    const refundBtn = screen.getByRole('button', { name: 'Refund now: ORD-101' });
    fireEvent.click(refundBtn);

    const dialog = await screen.findByRole('dialog');
    const restockCheckbox = within(dialog).getByRole('checkbox', { name: 'Return items to inventory: ORD-101' });
    // Defaults to checked for RETURN_SHIPPED, and must be enabled so admin can opt out for damaged goods
    expect(restockCheckbox).toBeChecked();
    expect(restockCheckbox).not.toBeDisabled();

    fireEvent.click(restockCheckbox);
    expect(restockCheckbox).not.toBeChecked();

    const confirmAck = within(dialog).getByRole('checkbox', { name: /Confirm refund ORD-101/i });
    fireEvent.click(confirmAck);

    const submitRefundBtn = within(dialog).getByRole('button', { name: 'Refund now: ORD-101' });
    await waitFor(() => expect(submitRefundBtn).not.toBeDisabled());
    fireEvent.click(submitRefundBtn);

    await waitFor(() => {
      expect(adminApi.refundOrder).toHaveBeenCalledWith(101, {
        reason: 'Damaged bag',
        restock: false,
        manualRefundReference: '',
      });
    });
  });

  it('allows entering an optional rejection reason when rejecting a return request', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Changed mind')).toBeInTheDocument();

    const statusSelect = screen.getByRole('button', { name: 'Change status: ORD-102' });
    fireEvent.click(statusSelect);
    const rejectOption = await screen.findByRole('option', { name: 'Reject return' });
    fireEvent.click(rejectOption);

    const dialog = await screen.findByRole('dialog');
    const reasonInput = within(dialog).getByRole('textbox', { name: 'Rejection reason (optional)' });
    fireEvent.change(reasonInput, { target: { value: 'Opened perishable food bag outside return policy' } });

    const confirmRejectBtn = within(dialog).getByRole('button', { name: 'Reject return: ORD-102' });
    fireEvent.click(confirmRejectBtn);

    await waitFor(() => {
      expect(adminApi.updateOrderStatus).toHaveBeenCalledWith(
        102,
        'COMPLETED',
        undefined,
        undefined,
        { rejectionReason: 'Opened perishable food bag outside return policy' },
      );
    });
  });

  it('prints shipping label via parent focus/print without injecting inline script tags', async () => {
    const writtenChunks: string[] = [];
    const mockPrintWindow = {
      document: {
        open: jest.fn(),
        write: jest.fn((html: string) => { writtenChunks.push(html); }),
        close: jest.fn(),
      },
      focus: jest.fn(),
      print: jest.fn(),
      close: jest.fn(),
    };
    const openSpy = jest.spyOn(window, 'open').mockReturnValue(mockPrintWindow as unknown as Window);

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('TRK-101')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Print label: ORD-101' }));

    await waitFor(() => {
      expect(mockPrintWindow.print).toHaveBeenCalledTimes(1);
    });
    expect(mockPrintWindow.focus).toHaveBeenCalledTimes(1);
    expect(writtenChunks.join('')).not.toContain('<script');
    openSpy.mockRestore();
  });

  it('submits partial refund amount when specified and renders return evidence photos & CFDI details in order detail', async () => {
    (adminApi.getOrdersPage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            ...sampleOrders[0],
            refundedAmount: 50,
            returnImageUrls: ['/orders/101/return-images/evidence1.jpg'],
            invoiceRequested: true,
            taxRfc: 'XAXX010101000',
            taxLegalName: 'Mascotas SA de CV',
            taxCfdiUse: 'G03',
            taxPostalCode: '06600',
            taxRegime: '601',
          },
        ],
        page: 1,
        size: 20,
        total: 1,
        totalPages: 1,
        summary: {},
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Damaged bag')).toBeInTheDocument();

    const itemsBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Items: ORD-101"]');
    expect(itemsBtn).not.toBeNull();
    fireEvent.click(itemsBtn as HTMLButtonElement);
    expect(await screen.findByTestId('admin-order-return-photos')).toBeInTheDocument();
    expect(screen.getByTestId('admin-order-tax-invoice')).toBeInTheDocument();
    expect(screen.getByText('XAXX010101000')).toBeInTheDocument();
    expect(screen.getByText('Mascotas SA de CV')).toBeInTheDocument();
    expect(screen.getByText('G03')).toBeInTheDocument();
    expect(screen.getByText('06600')).toBeInTheDocument();
    expect(screen.getByText('601')).toBeInTheDocument();
    const closeBtn = document.querySelector<HTMLButtonElement>('.order-management-page__detailModal button[aria-label="Close"]');
    expect(closeBtn).not.toBeNull();
    fireEvent.click(closeBtn as HTMLButtonElement);

    const refundTrigger = document.querySelector<HTMLButtonElement>('button[aria-label="Refund now: ORD-101"]');
    expect(refundTrigger).not.toBeNull();
    fireEvent.click(refundTrigger as HTMLButtonElement);
    const refundSection = await screen.findByTestId('admin-order-refund-amount-section');
    expect(within(refundSection).getByText('$50.00')).toBeInTheDocument();

    const partialInput = document.getElementById('admin-order-partial-refund-amount') as HTMLInputElement;
    expect(partialInput).not.toBeNull();
    fireEvent.change(partialInput, { target: { value: '75.25' } });

    const refundModal = document.querySelector<HTMLElement>('.order-management-page__refundModal');
    expect(refundModal).not.toBeNull();
    const confirmAck = (refundModal as HTMLElement).querySelector<HTMLInputElement>('input[type="checkbox"][aria-label*="Confirm refund ORD-101"]');
    expect(confirmAck).not.toBeNull();
    fireEvent.click(confirmAck as HTMLInputElement);
    const submitRefundBtn = (refundModal as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="Refund now: ORD-101"]');
    expect(submitRefundBtn).not.toBeNull();
    await waitFor(() => expect(submitRefundBtn).not.toBeDisabled());
    fireEvent.click(submitRefundBtn as HTMLButtonElement);

    await waitFor(() => {
      expect(adminApi.refundOrder).toHaveBeenCalledWith(101, {
        reason: 'Damaged bag',
        restock: true,
        manualRefundReference: '',
        amount: 75.25,
      });
    });
  });
});
