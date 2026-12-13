import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { logisticsCarrierApi, orderApi } from '../api';
import { adminApi } from '../api/admin';
import message from '../components/ShopMessage';
import OrderManagement from './OrderManagement';

jest.mock('../api/admin', () => ({
  adminApi: {
    getOrdersPage: jest.fn(),
    getMyPermissions: jest.fn(),
    getOrderItems: jest.fn(),
    getRequestedReturn: jest.fn(),
    getOrderPayments: jest.fn(),
    getOrderNotes: jest.fn(),
    addOrderNote: jest.fn(),
    getOrderTimeline: jest.fn(),
    refundOrder: jest.fn(),
    updateOrderStatus: jest.fn(),
    batchShipOrdersCsv: jest.fn(),
    downloadBatchShipTemplate: jest.fn(),
    exportOrdersCsv: jest.fn(),
    getOrderSummary: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  logisticsCarrierApi: {
    getAll: jest.fn().mockResolvedValue({ data: [] }),
  },
  orderApi: {
    fetchReturnImageBlob: jest.fn(),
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
      'pages.adminOrders.refundLoadFailed': 'Could not verify refund details.',
      'common.retry': 'Retry',
      'pages.adminOrders.restockRefundItems': 'Return items to inventory',
      'pages.adminOrders.refundReasonPlaceholder': 'Refund reason',
      'pages.adminOrders.refundConfirmAcknowledge': `Confirm refund ${params?.orderNo || ''} for ${params?.amount || ''}`,
      'pages.adminOrders.refundCompletedWithReference': `Refund completed: ${params?.reference || ''}`,
      'pages.adminOrders.returnRejectionReason': 'Return Rejection Reason',
      'pages.adminOrders.returnEvidencePhotos': 'Return Evidence Photos',
      'pages.adminOrders.csvShipButton': 'CSV Bulk Ship',
      'pages.adminOrders.csvShipTitle': 'Bulk Ship Orders via CSV',
      'pages.adminOrders.csvShipSubtitle': 'Upload CSV',
      'pages.adminOrders.csvShipSelectFile': 'Choose CSV file',
      'pages.adminOrders.csvShipPreview': 'Preview CSV',
      'pages.adminOrders.csvShipApply': 'Confirm & Ship Valid Rows',
      'pages.adminOrders.csvShipTotalRows': `Total rows: ${params?.count ?? 0}`,
      'pages.adminOrders.csvShipReadyCount': `Ready to ship: ${params?.count ?? 0}`,
      'pages.adminOrders.csvShipShippedCount': `Shipped: ${params?.count ?? 0}`,
      'pages.adminOrders.csvShipFailedCount': `Errors: ${params?.count ?? 0}`,
      'pages.adminOrders.csvShipRowNumber': 'Row',
      'pages.adminOrders.csvShipOrderNo': 'Order No.',
      'pages.adminOrders.csvShipReason': 'Reason',
      'pages.adminOrders.csvShipPreviewSuccess': `Preview: ${params?.shipped ?? 0} ready, ${params?.failed ?? 0} failed`,
      'pages.adminOrders.csvShipApplySuccess': `Applied: ${params?.shipped ?? 0} shipped, ${params?.failed ?? 0} failed`,
      'pages.adminOrders.csvShipDownloadBlank': 'Download Blank CSV Template',
      'pages.adminOrders.csvShipDownloadPending': 'Download Pending Orders CSV',
      'pages.adminOrders.csvTemplateDownloadedPending': `Downloaded CSV with ${params?.count ?? 0} pending order(s).`,
      'pages.adminOrders.csvTemplateSampleFallback': 'No pending orders found — downloaded sample CSV template instead.',
      'pages.adminOrders.csvTemplateDownloadedBlank': 'Downloaded blank batch-ship CSV template.',
      'pages.adminOrders.partiallyRefundedBadge': 'Partial refund',
      'pages.adminOrders.partiallyRefundedAmount': `Refunded ${params?.refunded ?? ''} / ${params?.total ?? ''}`,
      'pages.adminOrders.invoiceFilterAll': 'All invoices',
      'pages.adminOrders.invoiceFilterRequested': 'CFDI requested',
      'pages.adminOrders.invoiceFilterNotRequested': 'No invoice',
      'pages.adminOrders.detailActionsTitle': 'Quick Actions',
      'pages.adminOrders.detailShipAction': 'Ship Order',
      'pages.adminOrders.detailApproveReturn': 'Approve Return',
      'pages.adminOrders.detailRejectReturn': 'Reject Return',
      'pages.adminOrders.detailRefundAction': 'Issue Refund',
      'pages.adminOrders.exportOrders': 'Export orders',
      'pages.adminOrders.exportVisibleOrders': 'Export filtered orders',
      'pages.adminOrders.enterTracking': 'Ship order',
      'pages.adminOrders.approveReturn': 'Approve return',
      'pages.adminOrders.confirmApproveReturnTitle': 'Approve this return request?',
      'pages.adminOrders.confirmApproveReturnContent': 'Customer can ship items back.',
      'status.PENDING_SHIPMENT': 'Pending shipment',
      'status.RETURN_REFUNDING': 'Return refunding',
      'pages.adminOrders.csvShipPartialWarning': `Partial: ${params?.shipped ?? 0} shipped, ${params?.failed ?? 0} failed`,
      'pages.adminOrders.csvShipAllFailed': `All failed: ${params?.failed ?? 0} failed`,
      'pages.adminOrders.csvShipAlreadyApplied': 'This CSV batch has already been applied. Upload a new file to run another batch.',
      'pages.adminOrders.changeStatus': 'Change status',
      'pages.adminOrders.rejectReturn': 'Reject return',
      'pages.adminOrders.confirmRejectReturnTitle': 'Reject this return request?',
      'pages.adminOrders.confirmRejectReturnContent': 'Order will return to completed status.',
      'pages.adminOrders.statusUpdated': 'Status updated',
      'pages.adminOrders.items': 'Items',
      'pages.adminOrders.printLabel': 'Print label',
      'pages.adminOrders.selectOrderRow': `Select order ${params?.order || ''}`,
      'pages.adminOrders.partialRefundBaseCurrencyLabel': 'Refund Amount (MXN base currency)',
      'pages.adminOrders.partialRefundBaseCurrencyHint': `Remaining: ${params?.remaining ?? ''} MXN. Leave blank to refund the entire balance.`,
      'pages.adminOrders.refundExhausted': 'No refundable balance remains.',
      'pages.adminOrders.printPackingSlips': `Print Packing Slips (${params?.count ?? 0})`,
      'pages.adminOrders.printPackingSlipsTitle': 'Batch Packing Slips',
      'pages.adminOrders.packingSlipOrderLabel': 'Order',
      'pages.adminOrders.packingSlipRecipient': 'Recipient & Shipping Address',
      'pages.adminOrders.packingSlipItems': 'Items',
      'pages.adminOrders.packingSlipQty': 'Qty',
      'pages.adminOrders.packingSlipTotal': 'Total',
      'pages.adminOrders.returnApproved': 'Return Approved',
      'pages.adminOrders.returnRefunding': 'Return Refunding',
      'pages.adminOrders.internalNotesTitle': 'Internal ops notes',
      'pages.adminOrders.internalNotesPlaceholder': 'Add an internal handoff note for warehouse, support, or finance...',
      'pages.adminOrders.internalNotesAdd': 'Add note',
      'pages.adminOrders.internalNotesEmpty': 'No internal notes yet.',
      'pages.adminOrders.internalNotesAdded': 'Internal note added',
      'pages.adminOrders.internalNotesFailed': 'Failed to load or save internal notes',
      'pages.adminOrders.internalNotesReadOnlyHint': 'Read-only access: status or fulfillment permission is required to add internal notes.',
      'pages.adminOrders.timelineTitle': 'Order event timeline',
      'pages.adminOrders.timelineEmpty': 'No timeline events recorded yet.',
      'pages.adminOrders.timelineFailed': 'Failed to load order timeline',
      'common.loading': 'Loading...',
      'common.cancel': 'Cancel',
      'common.confirm': 'Confirm',
      'common.close': 'Close',
      'common.permissionsLoadWarning': 'Could not verify admin permissions. Some actions are temporarily locked.',
      'common.retryPermissions': 'Retry permissions',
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
    translateForLanguage: (_language: string, key: string, params?: Record<string, string | number>) => t(key, params),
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
        permissions: ['orders', 'orders:status', 'orders:fulfillment', 'orders:payment', 'orders:refund', 'orders:export'],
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
    (adminApi.getRequestedReturn as jest.Mock).mockResolvedValue({ data: {
      estimatedRefundAmount: 199.5, isFullReturn: true,
      lineBreakdown: [{ orderItemId: 1, productName: 'Pet Bed', requestedQty: 1, maxReturnableQty: 1, estimatedLineRefund: 199.5 }],
    } });
    (adminApi.getOrderNotes as jest.Mock).mockResolvedValue({ data: [] });
    (adminApi.addOrderNote as jest.Mock).mockResolvedValue({
      data: {
        id: 1,
        orderId: 101,
        authorId: 1,
        authorName: 'OpsAdmin',
        content: 'Default note',
        createdAt: '2026-06-12T12:00:00Z',
      },
    });
    (adminApi.getOrderTimeline as jest.Mock).mockResolvedValue({ data: [] });
    (adminApi.refundOrder as jest.Mock).mockResolvedValue({
      data: { message: 'ok', payment: { id: 501, refundReference: 're_test_123' } },
    });
    (adminApi.updateOrderStatus as jest.Mock).mockResolvedValue({ data: { message: 'ok' } });
    (adminApi.batchShipOrdersCsv as jest.Mock).mockResolvedValue({
      data: {
        totalRows: 2,
        preview: true,
        shipped: 1,
        failed: 1,
        rowErrors: [{ rowNumber: 3, orderNo: 'ORD-999', reason: 'Order not found' }],
      },
    });
    (adminApi.downloadBatchShipTemplate as jest.Mock).mockResolvedValue({
      data: new Blob(['\uFEFForderNo,trackingNumber,carrierCode\n'], { type: 'text/csv;charset=utf-8;' }),
      sampleFallback: false,
      rowCount: 3,
    });
    (adminApi.exportOrdersCsv as jest.Mock).mockResolvedValue({
      data: new Blob(['\uFEFForderNo\nORD-101\n'], { type: 'text/csv;charset=utf-8;' }),
      headers: {},
    });
    (orderApi.fetchReturnImageBlob as jest.Mock).mockResolvedValue({
      data: new Blob(['fake-image'], { type: 'image/jpeg' }),
    });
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

  it('fails closed on missing return details and retries with only the requested items and their refund cap', async () => {
    (adminApi.getRequestedReturn as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: {
      estimatedRefundAmount: 49.88, isFullReturn: false,
      lineBreakdown: [
        { orderItemId: 1, productName: 'Blue bed', requestedQty: 1, maxReturnableQty: 2, estimatedLineRefund: 49.88 },
        { orderItemId: 2, productName: 'Mat', requestedQty: 0, maxReturnableQty: 1, estimatedLineRefund: 0 },
      ],
    } });
    render(<MemoryRouter initialEntries={['/admin/orders']}><OrderManagement /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Refund now: ORD-101' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('Could not verify refund details.')).toBeVisible();
    const ack = dialog.getByRole('checkbox', { name: /Confirm refund ORD-101/ });
    expect(ack).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Retry' }));
    expect(await dialog.findByText('Blue bed (1/2)')).toBeVisible();
    expect(dialog.queryByText(/Mat \(0/)).toBeNull();
    const amount = dialog.getByDisplayValue('49.88');
    for (const value of ['', '49.89']) {
      fireEvent.change(amount, { target: { value } });
      expect(ack).toBeDisabled();
    }
    fireEvent.change(amount, { target: { value: '49.88' } });
    fireEvent.click(ack);
    fireEvent.click(dialog.getByRole('button', { name: 'Refund now: ORD-101' }));
    await waitFor(() => expect(adminApi.refundOrder).toHaveBeenCalledWith(101, expect.objectContaining({ amount: 49.88 })));
  });

  it('never falls back to the order total when payment history exhausts the balance', async () => {
    (adminApi.getOrderPayments as jest.Mock).mockResolvedValueOnce({
      data: [{ id: 501, orderId: 101, channel: 'STRIPE', status: 'PAID', amount: 199.5, refundedAmount: 199.5 }],
    });
    render(<MemoryRouter initialEntries={['/admin/orders']}><OrderManagement /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Refund now: ORD-101' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('No refundable balance remains.')).toBeInTheDocument();
    expect(dialog.getByPlaceholderText('0.00 MXN')).toHaveAttribute('aria-invalid', 'true');
    expect(dialog.getByRole('checkbox', { name: 'Confirm refund ORD-101 for --' })).toBeDisabled();
    expect(dialog.getByRole('button', { name: 'Refund now: ORD-101' })).toBeDisabled();
    expect(adminApi.refundOrder).not.toHaveBeenCalled();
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
    expect(within(refundSection).getByText('MXN 50.00')).toBeInTheDocument();
    expect(within(refundSection).getByText('Refund Amount (MXN base currency)')).toBeInTheDocument();
    expect(within(refundSection).getByText('Remaining: 149.50 MXN. Leave blank to refund the entire balance.')).toBeInTheDocument();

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

  it('shows effective partial refund amount in confirmation checkbox, blocks over-limit refund, renders ReturnEvidenceImage and returnRejectionReason', async () => {
    const createObjectURLSpy = jest.fn(() => 'blob:mock-return-photo');
    const revokeObjectURLSpy = jest.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', { writable: true, value: createObjectURLSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: revokeObjectURLSpy });

    try {
      (adminApi.getOrdersPage as jest.Mock).mockResolvedValue({
        data: {
          items: [
            {
              ...sampleOrders[0],
              totalAmount: 199.5,
              refundedAmount: 50,
              returnImageUrls: ['/orders/101/return-images/evidence1.jpg'],
              returnRejectionReason: 'Item seal was broken',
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

      // Order Detail: verify returnRejectionReason & ReturnEvidenceImage blob fetch
      const itemsBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Items: ORD-101"]');
      fireEvent.click(itemsBtn as HTMLButtonElement);
      expect(await screen.findByTestId('admin-order-return-rejection-reason')).toHaveTextContent('Item seal was broken');
      await waitFor(() => {
        expect(orderApi.fetchReturnImageBlob).toHaveBeenCalledWith(
          '/orders/101/return-images/evidence1.jpg',
          expect.any(Object),
        );
      });
      const photoBtn = await screen.findByRole('button', { name: 'Return Evidence Photos #1' });
      fireEvent.click(photoBtn);
      await waitFor(() => {
        const previewImg = document.querySelector<HTMLImageElement>('.order-management-page__returnPhotoPreviewImg');
        expect(previewImg).not.toBeNull();
        expect(previewImg?.getAttribute('src')).toBe('blob:mock-return-photo');
      });
      // Preview modal must independently resolve via raw image URL rather than reusing the thumbnail's revocable blob URL
      expect((orderApi.fetchReturnImageBlob as jest.Mock).mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(orderApi.fetchReturnImageBlob).toHaveBeenLastCalledWith(
        '/orders/101/return-images/evidence1.jpg',
        expect.any(Object),
      );

      const closeLightboxBtn = document.querySelector<HTMLButtonElement>('.order-management-page__returnPhotoModal button[aria-label="Close"]');
      if (closeLightboxBtn) fireEvent.click(closeLightboxBtn);
      const closeDetailBtn = document.querySelector<HTMLButtonElement>('.order-management-page__detailModal button[aria-label="Close"]');
      if (closeDetailBtn) fireEvent.click(closeDetailBtn);

      // Refund modal: remaining is 149.50 (199.50 - 50.00) in explicit base MXN, NOT 199.50 or converted currency
      const refundTrigger = document.querySelector<HTMLButtonElement>('button[aria-label="Refund now: ORD-101"]');
      fireEvent.click(refundTrigger as HTMLButtonElement);
      const refundModal = (await screen.findByTestId('admin-order-refund-amount-section')).closest('.order-management-page__refundModal') as HTMLElement;
      expect(refundModal).toHaveTextContent('Confirm refund ORD-101 for MXN 149.50');

      const partialInput = document.getElementById('admin-order-partial-refund-amount') as HTMLInputElement;
      expect(partialInput.placeholder).toBe('149.50 MXN');
      fireEvent.change(partialInput, { target: { value: '60' } });
      expect(refundModal).toHaveTextContent('Confirm refund ORD-101 for MXN 60.00');

      const confirmAck = refundModal.querySelector<HTMLInputElement>('input[type="checkbox"][aria-label*="Confirm refund ORD-101"]');
      fireEvent.click(confirmAck as HTMLInputElement);
      const submitRefundBtn = refundModal.querySelector<HTMLButtonElement>('button[aria-label="Refund now: ORD-101"]');
      await waitFor(() => expect(submitRefundBtn).not.toBeDisabled());

      for (const value of ['160', '0', '-1', ' ', '1e2', '2.555', 'abc']) {
        fireEvent.change(partialInput, { target: { value } });
        expect(partialInput).toHaveValue(value);
        expect(partialInput).toHaveAttribute('aria-invalid', 'true');
        expect(confirmAck).not.toBeChecked();
        expect(confirmAck).toBeDisabled();
        expect(submitRefundBtn).toBeDisabled();
        expect(refundModal).not.toHaveTextContent('Confirm refund ORD-101 for MXN 149.50');
      }
      fireEvent.change(partialInput, { target: { value: '75,25' } });
      expect(refundModal).toHaveTextContent('Confirm refund ORD-101 for MXN 75.25');
      expect(submitRefundBtn).toBeDisabled();
      fireEvent.click(confirmAck as HTMLInputElement);
      expect(submitRefundBtn).toBeEnabled();
      fireEvent.change(partialInput, { target: { value: '' } });
      expect(submitRefundBtn).toBeDisabled();
      expect(refundModal).toHaveTextContent('Confirm refund ORD-101 for MXN 149.50');
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { writable: true, value: origCreate });
      Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: origRevoke });
    }
  });

  it('previews and applies bulk shipment CSV import, downloads templates, uses severity toasts, and disables re-apply until a new file is chosen', async () => {
    const createObjectURLSpy = jest.fn(() => 'blob:csv-template');
    const revokeObjectURLSpy = jest.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', { writable: true, value: createObjectURLSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: revokeObjectURLSpy });

    try {
      render(
        <MemoryRouter initialEntries={['/admin/orders']}>
          <OrderManagement />
        </MemoryRouter>,
      );

      expect(await screen.findByText('Damaged bag')).toBeInTheDocument();
      const initialCalls = (adminApi.getOrdersPage as jest.Mock).mock.calls.length;

      fireEvent.click(screen.getByRole('button', { name: 'CSV Bulk Ship' }));
      const csvModal = await screen.findByRole('dialog');

      // Download Blank CSV Template & Download Pending Orders CSV
      const blankTemplateBtn = within(csvModal).getByRole('button', { name: 'Download Blank CSV Template' });
      const pendingTemplateBtn = within(csvModal).getByRole('button', { name: 'Download Pending Orders CSV' });
      fireEvent.click(blankTemplateBtn);
      await waitFor(() => {
        expect(adminApi.downloadBatchShipTemplate).toHaveBeenCalledWith(false);
        expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
        expect(pendingTemplateBtn).not.toBeDisabled();
      });
      expect(message.success).toHaveBeenCalledWith('Downloaded blank batch-ship CSV template.');
      fireEvent.click(pendingTemplateBtn);
      await waitFor(() => {
        expect(adminApi.downloadBatchShipTemplate).toHaveBeenCalledWith(true);
        expect(createObjectURLSpy).toHaveBeenCalledTimes(2);
      });
      expect(message.success).toHaveBeenCalledWith('Downloaded CSV with 3 pending order(s).');
      (adminApi.downloadBatchShipTemplate as jest.Mock).mockResolvedValueOnce({
        data: new Blob(['\uFEFForderNo,trackingNumber,carrierCode\nSAMPLE-1,TRK-1,dhl\n'], { type: 'text/csv;charset=utf-8;' }),
        sampleFallback: true,
        rowCount: 0,
      });
      fireEvent.click(pendingTemplateBtn);
      await waitFor(() => {
        expect(message.warning).toHaveBeenCalledWith('No pending orders found — downloaded sample CSV template instead.');
      });
      await waitFor(() => {
        expect(revokeObjectURLSpy).toHaveBeenCalledTimes(3);
      }, { timeout: 2500 });

      const fileInput = csvModal.querySelector<HTMLInputElement>('#admin-order-csv-ship-file') as HTMLInputElement;
      const csvFile = new File(['orderNo,trackingNumber,carrierCode\nORD-101,TRK-NEW,dhl\nORD-999,TRK-ERR,dhl'], 'shipments.csv', { type: 'text/csv' });
      fireEvent.change(fileInput, { target: { files: [csvFile] } });

      const previewBtn = within(csvModal).getByRole('button', { name: 'Preview CSV' });
      fireEvent.click(previewBtn);

      await waitFor(() => {
        expect(adminApi.batchShipOrdersCsv).toHaveBeenCalledWith(csvFile, true);
      });
      const resultBox = await within(csvModal).findByTestId('admin-order-csv-ship-result');
      expect(resultBox).toHaveTextContent('Total rows: 2');
      expect(resultBox).toHaveTextContent('Ready to ship: 1');
      expect(resultBox).toHaveTextContent('Errors: 1');
      expect(resultBox).toHaveTextContent('ORD-999');
      expect(resultBox).toHaveTextContent('Order not found');

      // Partial success -> warning toast + Apply disabled until new file
      (adminApi.batchShipOrdersCsv as jest.Mock).mockResolvedValueOnce({
        data: { totalRows: 2, preview: false, shipped: 1, failed: 1, rowErrors: [] },
      });
      const applyBtn = within(csvModal).getByRole('button', { name: 'Confirm & Ship Valid Rows' });
      fireEvent.click(applyBtn);

      await waitFor(() => {
        expect(adminApi.batchShipOrdersCsv).toHaveBeenCalledWith(csvFile, false);
      });
      await waitFor(() => {
        expect(message.warning).toHaveBeenCalledWith('Partial: 1 shipped, 1 failed');
      });
      expect(applyBtn).toBeDisabled();
      expect(within(csvModal).getByText('This CSV batch has already been applied. Upload a new file to run another batch.')).toBeInTheDocument();
      await waitFor(() => {
        expect((adminApi.getOrdersPage as jest.Mock).mock.calls.length).toBeGreaterThan(initialCalls);
      });

      // Selecting a new file resets applied state and re-enables Apply; all-failed uses error toast & guards non-array rowErrors
      const csvFile2 = new File(['orderNo,trackingNumber,carrierCode\nORD-999,TRK-ERR,dhl'], 'retry.csv', { type: 'text/csv' });
      fireEvent.change(fileInput, { target: { files: [csvFile2] } });
      expect(applyBtn).not.toBeDisabled();

      (adminApi.batchShipOrdersCsv as jest.Mock).mockResolvedValueOnce({
        data: { totalRows: 1, preview: false, shipped: 0, failed: 1, rowErrors: null },
      });
      fireEvent.click(applyBtn);

      await waitFor(() => {
        expect(message.error).toHaveBeenCalledWith('All failed: 1 failed');
      });
      expect(applyBtn).toBeDisabled();

      // Selecting a third file with 0 failures uses success toast
      const csvFile3 = new File(['orderNo,trackingNumber,carrierCode\nORD-101,TRK-OK,dhl'], 'ok.csv', { type: 'text/csv' });
      fireEvent.change(fileInput, { target: { files: [csvFile3] } });
      (adminApi.batchShipOrdersCsv as jest.Mock).mockResolvedValueOnce({
        data: { totalRows: 1, preview: false, shipped: 1, failed: 0, rowErrors: [] },
      });
      fireEvent.click(applyBtn);
      await waitFor(() => {
        expect(message.success).toHaveBeenCalledWith('Applied: 1 shipped, 0 failed');
      });
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { writable: true, value: origCreate });
      Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: origRevoke });
    }
  });

  it('keeps partially refunded orders & RETURN_REFUNDING orders refundable, renders partial-refund badge/amount hint, and wires invoiceRequested filter to page & export', async () => {
    const createObjectURLSpy = jest.fn(() => 'blob:orders-export');
    const revokeObjectURLSpy = jest.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', { writable: true, value: createObjectURLSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: revokeObjectURLSpy });

    try {
      const richOrders = [
        {
          id: 201,
          orderNo: 'ORD-201',
          userId: 11,
          totalAmount: 200,
          refundedAmount: 50,
          refundedAt: '2026-06-12T10:00:00Z',
          status: 'COMPLETED',
          invoiceRequested: true,
          createdAt: '2026-06-10T10:00:00Z',
        },
        {
          id: 202,
          orderNo: 'ORD-202',
          userId: 12,
          totalAmount: 150,
          status: 'RETURN_REFUNDING',
          returnReason: 'Stuck refund retry',
          createdAt: '2026-06-11T10:00:00Z',
        },
      ];
      (adminApi.getOrdersPage as jest.Mock).mockResolvedValue({
        data: {
          items: richOrders,
          page: 1,
          size: 20,
          total: richOrders.length,
          totalPages: 1,
          summary: {},
        },
      });

      render(
        <MemoryRouter initialEntries={['/admin/orders']}>
          <OrderManagement />
        </MemoryRouter>,
      );

      expect(await screen.findByText('Partial refund')).toBeInTheDocument();
      expect(screen.getByText('Refunded $50.00 / $200.00')).toBeInTheDocument();

      // Partially refunded order (even with refundedAt set) AND stuck RETURN_REFUNDING order both expose Refund CTA
      expect(document.querySelector('button[aria-label="Refund now: ORD-201"]')).not.toBeNull();
      expect(document.querySelector('button[aria-label="Refund now: ORD-202"]')).not.toBeNull();

      // Invoice filter wired to getOrdersPage & exportOrdersCsv
      const invoiceSelect = document.querySelector<HTMLButtonElement>('button[aria-label="All invoices: All invoices"]');
      expect(invoiceSelect).not.toBeNull();
      await waitFor(() => expect(invoiceSelect).not.toBeDisabled());
      fireEvent.click(invoiceSelect as HTMLButtonElement);
      const cfdiOption = await screen.findByRole('option', { name: 'CFDI requested' });
      fireEvent.click(cfdiOption);

      await waitFor(() => {
        expect(adminApi.getOrdersPage).toHaveBeenCalledWith(
          expect.objectContaining({ invoiceRequested: true }),
          expect.any(Object),
        );
      });

      let exportBtn: HTMLButtonElement | null = null;
      await waitFor(() => {
        exportBtn = document.querySelector<HTMLButtonElement>('button[aria-label*="Export filtered orders"]');
        expect(exportBtn).not.toBeNull();
        expect(exportBtn).not.toBeDisabled();
      });
      fireEvent.click(exportBtn as unknown as HTMLButtonElement);
      await waitFor(() => {
        expect(adminApi.exportOrdersCsv).toHaveBeenCalledWith(
          expect.objectContaining({ invoiceRequested: true }),
        );
      });
      await waitFor(() => {
        expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:orders-export');
      }, { timeout: 2500 });
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { writable: true, value: origCreate });
      Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: origRevoke });
    }
  });

  it('renders permission-gated inline primary action bar inside the Order Detail modal for Ship, Approve/Reject Return, and Refund', async () => {
    const actionOrders = [
      {
        id: 203,
        orderNo: 'ORD-203',
        userId: 13,
        totalAmount: 95,
        status: 'PENDING_SHIPMENT',
        createdAt: '2026-06-12T10:00:00Z',
      },
      {
        id: 204,
        orderNo: 'ORD-204',
        userId: 14,
        totalAmount: 120,
        status: 'RETURN_REQUESTED',
        returnReason: 'Wrong size',
        createdAt: '2026-06-13T10:00:00Z',
      },
      {
        id: 202,
        orderNo: 'ORD-202',
        userId: 12,
        totalAmount: 150,
        status: 'RETURN_REFUNDING',
        returnReason: 'Stuck refund retry',
        createdAt: '2026-06-11T10:00:00Z',
      },
    ];
    (adminApi.getOrdersPage as jest.Mock).mockResolvedValue({
      data: {
        items: actionOrders,
        page: 1,
        size: 20,
        total: actionOrders.length,
        totalPages: 1,
        summary: {},
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Wrong size')).toBeInTheDocument();

    // PENDING_SHIPMENT -> Ship Order opens shipping modal
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Items: ORD-203"]') as HTMLButtonElement);
    const shipBar = await screen.findByTestId('admin-order-detail-primary-actions');
    expect(shipBar).toHaveTextContent('Quick Actions');
    const detailShipBtn = shipBar.querySelector<HTMLButtonElement>('button[aria-label="Ship Order: ORD-203"]');
    expect(detailShipBtn).not.toBeNull();
    fireEvent.click(detailShipBtn as HTMLButtonElement);
    await waitFor(() => {
      expect(document.querySelector('.order-management-page__shippingModal button[aria-label="Ship order: ORD-203"]')).not.toBeNull();
    });
    const cancelShipBtn = document.querySelector<HTMLButtonElement>('.order-management-page__shippingModal button[aria-label^="Cancel"]');
    if (cancelShipBtn) fireEvent.click(cancelShipBtn);

    // RETURN_REQUESTED -> Approve Return & Reject Return & Issue Refund
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Items: ORD-204"]') as HTMLButtonElement);
    const returnBar = await screen.findByTestId('admin-order-detail-primary-actions');
    expect(returnBar.querySelector('button[aria-label="Reject Return: ORD-204"]')).not.toBeNull();
    expect(returnBar.querySelector('button[aria-label="Issue Refund: ORD-204"]')).not.toBeNull();
    const approveBtn = returnBar.querySelector<HTMLButtonElement>('button[aria-label="Approve Return: ORD-204"]');
    expect(approveBtn).not.toBeNull();
    fireEvent.click(approveBtn as HTMLButtonElement);
    expect(await screen.findByText('Approve this return request?')).toBeInTheDocument();
    const cancelConfirmBtn = document.querySelector<HTMLButtonElement>('.order-management-page__statusConfirmModal button[aria-label^="Cancel"]');
    if (cancelConfirmBtn) fireEvent.click(cancelConfirmBtn);

    // RETURN_REFUNDING -> Issue Refund opens refund modal
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Items: ORD-202"]') as HTMLButtonElement);
    const refundBar = await screen.findByTestId('admin-order-detail-primary-actions');
    const refundBtn = refundBar.querySelector<HTMLButtonElement>('button[aria-label="Issue Refund: ORD-202"]');
    expect(refundBtn).not.toBeNull();
    fireEvent.click(refundBtn as HTMLButtonElement);
    expect(await screen.findByTestId('admin-order-refund-amount-section')).toBeInTheDocument();
  });

  it('wires RETURN_APPROVED and RETURN_REFUNDING global summary chips, syncs ?keyword= URL updates, and prints batch packing slips for selected orders', async () => {
    const printSpy = jest.spyOn(window, 'print').mockImplementation(() => {});
    const ordersWithRecipients = [
      {
        id: 301,
        orderNo: 'ORD-301',
        userId: 21,
        totalAmount: 350,
        status: 'PENDING_SHIPMENT',
        recipientName: 'Ana Garcia',
        recipientPhone: '5512345678',
        shippingAddress: 'Av. Reforma 123, CDMX',
        createdAt: '2026-06-15T10:00:00Z',
      },
      {
        id: 302,
        orderNo: 'ORD-302',
        userId: 22,
        totalAmount: 180,
        status: 'SHIPPED',
        trackingNumber: 'TRK-302',
        recipientName: 'Carlos Lopez',
        recipientPhone: '5587654321',
        shippingAddress: 'Calle Juarez 45, Monterrey',
        createdAt: '2026-06-15T11:00:00Z',
      },
    ];
    (adminApi.getOrdersPage as jest.Mock).mockResolvedValue({
      data: {
        items: ordersWithRecipients,
        page: 1,
        size: 20,
        total: ordersWithRecipients.length,
        totalPages: 1,
        summary: {
          RETURN_APPROVED: 7,
          RETURN_REFUNDING: 4,
          PENDING_SHIPMENT: 1,
        },
      },
    });
    (adminApi.getOrderItems as jest.Mock).mockImplementation((orderId: number) => Promise.resolve({
      data: orderId === 301
        ? [{ id: 1, productId: 10, productName: 'Deluxe Harness', quantity: 2, price: 175 }]
        : [{ id: 2, productId: 11, productName: 'Catnip Mouse', quantity: 3, price: 60 }],
    }));

    const DeepLinkDriver: React.FC = () => {
      const navigate = useNavigate();
      return (
        <button
          type="button"
          data-testid="simulate-command-palette-jump"
          onClick={() => navigate('/admin/orders?keyword=ORD-302')}
        >
          Jump to ORD-302
        </button>
      );
    };

    try {
      render(
        <MemoryRouter initialEntries={['/admin/orders?keyword=ORD-301']}>
          <DeepLinkDriver />
          <OrderManagement />
        </MemoryRouter>,
      );

      // Initial ?keyword=ORD-301 queries backend immediately
      await waitFor(() => {
        expect(adminApi.getOrdersPage).toHaveBeenCalledWith(
          expect.objectContaining({ search: 'ORD-301' }),
          expect.any(Object),
        );
      });

      // Global backend summary counts for RETURN_APPROVED (7) and RETURN_REFUNDING (4) render on chips
      expect(await screen.findByRole('button', { name: 'Return Approved: 7' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Return Refunding: 4' })).toBeInTheDocument();

      // Select both orders (PENDING_SHIPMENT + SHIPPED) -> Batch Packing Slips button appears with count 2
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select order ORD-301' }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select order ORD-302' }));

      const packingSlipsBtn = await screen.findByTestId('admin-order-print-packing-slips-btn');
      expect(packingSlipsBtn).toHaveTextContent('Print Packing Slips (2)');
      fireEvent.click(packingSlipsBtn);

      const sheet = await screen.findByTestId('admin-order-packing-slips-sheet');
      await waitFor(() => {
        expect(within(sheet).getByText('Deluxe Harness')).toBeInTheDocument();
        expect(within(sheet).getByText('Catnip Mouse')).toBeInTheDocument();
      });
      expect(within(sheet).getByTestId('admin-order-packing-slip-301')).toHaveTextContent('Ana Garcia');
      expect(within(sheet).getByTestId('admin-order-packing-slip-301')).toHaveTextContent('Av. Reforma 123, CDMX');
      expect(within(sheet).getByTestId('admin-order-packing-slip-302')).toHaveTextContent('Carlos Lopez');
      expect(within(sheet).getByTestId('admin-order-packing-slip-302')).toHaveTextContent('Calle Juarez 45, Monterrey');

      const printTrigger = screen.getByTestId('admin-order-packing-slips-print-trigger');
      await waitFor(() => expect(printTrigger).not.toBeDisabled());
      fireEvent.click(printTrigger);
      expect(printSpy).toHaveBeenCalledTimes(1);

      // Simulate Command Palette navigating to ?keyword=ORD-302 while mounted
      fireEvent.click(screen.getByTestId('simulate-command-palette-jump'));
      await waitFor(() => {
        expect(adminApi.getOrdersPage).toHaveBeenCalledWith(
          expect.objectContaining({ search: 'ORD-302' }),
          expect.any(Object),
        );
      });
    } finally {
      printSpy.mockRestore();
    }
  });

  it('syncs invoiceRequested query parameter from URL searchParams on initial load and subsequent navigation', async () => {
    const InvoiceNavDriver: React.FC = () => {
      const navigate = useNavigate();
      return (
        <div>
          <button
            type="button"
            data-testid="nav-invoice-false"
            onClick={() => navigate('/admin/orders?invoiceRequested=false')}
          >
            Nav Invoice False
          </button>
          <button
            type="button"
            data-testid="nav-invoice-clear"
            onClick={() => navigate('/admin/orders')}
          >
            Nav Invoice Clear
          </button>
        </div>
      );
    };

    render(
      <MemoryRouter initialEntries={['/admin/orders?invoiceRequested=true']}>
        <InvoiceNavDriver />
        <OrderManagement />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(adminApi.getOrdersPage).toHaveBeenCalledWith(
        expect.objectContaining({ invoiceRequested: true }),
        expect.any(Object),
      );
      expect(document.querySelector('button[aria-label="All invoices: CFDI requested"]')).not.toBeNull();
    });

    // Navigate to ?invoiceRequested=false while mounted
    fireEvent.click(screen.getByTestId('nav-invoice-false'));
    await waitFor(() => {
      expect(adminApi.getOrdersPage).toHaveBeenCalledWith(
        expect.objectContaining({ invoiceRequested: false }),
        expect.any(Object),
      );
      expect(document.querySelector('button[aria-label="All invoices: No invoice"]')).not.toBeNull();
    });

    // Navigate to /admin/orders (clearing invoiceRequested)
    (adminApi.getOrdersPage as jest.Mock).mockClear();
    fireEvent.click(screen.getByTestId('nav-invoice-clear'));
    await waitFor(() => {
      expect(adminApi.getOrdersPage).toHaveBeenCalled();
    });
    const lastCallParams = (adminApi.getOrdersPage as jest.Mock).mock.calls[
      (adminApi.getOrdersPage as jest.Mock).mock.calls.length - 1
    ][0];
    expect(lastCallParams.invoiceRequested).toBeUndefined();
    expect(document.querySelector('button[aria-label="All invoices: All invoices"]')).not.toBeNull();
  });

  it('loads collapsible Internal Ops Notes & Event Timeline in Order Detail, appends new notes immediately, and refreshes timeline', async () => {
    (adminApi.getOrderNotes as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 11,
          orderId: 101,
          authorId: 2,
          authorName: 'WarehouseLead',
          content: 'Inspect outer carton before issuing refund',
          createdAt: '2026-06-11T09:30:00Z',
        },
      ],
    });
    (adminApi.getOrderTimeline as jest.Mock)
      .mockResolvedValueOnce({
        data: [
          {
            type: 'ORDER_CREATED',
            source: 'ORDER',
            title: 'Order created',
            detail: 'Order ORD-101 placed',
            actor: 'Customer7',
            timestamp: '2026-06-10T10:00:00Z',
          },
        ],
      })
      .mockResolvedValueOnce({
        data: [
          {
            type: 'ORDER_CREATED',
            source: 'ORDER',
            title: 'Order created',
            detail: 'Order ORD-101 placed',
            actor: 'Customer7',
            timestamp: '2026-06-10T10:00:00Z',
          },
          {
            type: 'ORDER_INTERNAL_NOTE_ADD',
            source: 'NOTE',
            title: 'Internal note added',
            detail: 'Finance approved partial credit',
            actor: 'FinanceOps',
            timestamp: '2026-06-12T11:00:00Z',
          },
        ],
      });
    (adminApi.addOrderNote as jest.Mock).mockResolvedValue({
      data: {
        id: 12,
        orderId: 101,
        authorId: 3,
        authorName: 'FinanceOps',
        content: 'Finance approved partial credit',
        createdAt: '2026-06-12T11:00:00Z',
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

    const toggleBtn = await screen.findByTestId('admin-order-ops-toggle');
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(adminApi.getOrderNotes).not.toHaveBeenCalled();
    expect(adminApi.getOrderTimeline).not.toHaveBeenCalled();

    // Expand section -> fetches notes and timeline
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');

    await waitFor(() => {
      expect(adminApi.getOrderNotes).toHaveBeenCalledWith(101, { signal: expect.any(AbortSignal) });
      expect(adminApi.getOrderTimeline).toHaveBeenCalledWith(101, { signal: expect.any(AbortSignal) });
    });

    const notesList = await screen.findByTestId('admin-order-notes-list');
    expect(notesList).toHaveTextContent('WarehouseLead');
    expect(notesList).toHaveTextContent('Inspect outer carton before issuing refund');

    const timelineList = await screen.findByTestId('admin-order-timeline-list');
    expect(timelineList).toHaveTextContent('Order created');
    expect(timelineList).toHaveTextContent('Order ORD-101 placed');

    // Add a new internal note -> appends note and refreshes timeline
    const noteInput = screen.getByRole('textbox', { name: 'Internal ops notes' });
    fireEvent.change(noteInput, { target: { value: 'Finance approved partial credit' } });
    fireEvent.click(screen.getByTestId('admin-order-add-note-btn'));

    await waitFor(() => {
      expect(adminApi.addOrderNote).toHaveBeenCalledWith(101, 'Finance approved partial credit');
    });
    expect(message.success).toHaveBeenCalledWith('Internal note added');

    await waitFor(() => {
      expect(screen.getByTestId('admin-order-notes-list')).toHaveTextContent('FinanceOps');
      expect(screen.getByTestId('admin-order-notes-list')).toHaveTextContent('Finance approved partial credit');
      expect(screen.getByTestId('admin-order-timeline-list')).toHaveTextContent('Internal note added');
    });
    expect(adminApi.getOrderTimeline).toHaveBeenCalledTimes(2);
    expect((noteInput as HTMLTextAreaElement).value).toBe('');
  });

  it('hides internal note composer and shows read-only hint when operator only has read-only orders permission', async () => {
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: {
        role: 'ADMIN',
        roleCode: 'ADMIN',
        permissions: ['orders'],
      },
    });
    (adminApi.getOrderNotes as jest.Mock).mockResolvedValue({ data: [] });
    (adminApi.getOrderTimeline as jest.Mock).mockResolvedValue({ data: [] });

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Damaged bag')).toBeInTheDocument();
    const itemsBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Items: ORD-101"]');
    expect(itemsBtn).not.toBeNull();
    fireEvent.click(itemsBtn as HTMLButtonElement);

    const toggleBtn = await screen.findByTestId('admin-order-ops-toggle');
    fireEvent.click(toggleBtn);

    expect(await screen.findByTestId('admin-order-notes-readonly-hint')).toHaveTextContent(
      'Read-only access: status or fulfillment permission is required to add internal notes.',
    );
    expect(screen.queryByTestId('admin-order-add-note-btn')).not.toBeInTheDocument();
  });

  it('prevents duplicate concurrent refunds when Refund submit is double-clicked', async () => {
    let resolveRefund: (value: unknown) => void = () => undefined;
    (adminApi.refundOrder as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => {
      resolveRefund = resolve;
    }));

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Damaged bag')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refund now: ORD-101' }));

    const dialog = await screen.findByRole('dialog');
    const confirmAck = within(dialog).getByRole('checkbox', { name: /Confirm refund ORD-101/i });
    fireEvent.click(confirmAck);

    const submitRefundBtn = within(dialog).getByRole('button', { name: 'Refund now: ORD-101' });
    await waitFor(() => expect(submitRefundBtn).not.toBeDisabled());

    fireEvent.click(submitRefundBtn);
    fireEvent.click(submitRefundBtn);

    expect(adminApi.refundOrder).toHaveBeenCalledTimes(1);

    resolveRefund({
      data: { message: 'ok', payment: { id: 501, refundReference: 're_single_1' } },
    });
    await waitFor(() => {
      expect(message.success).toHaveBeenCalled();
    });
  });

  it('surfaces a retryable warning banner when admin permissions fail to load', async () => {
    (adminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('permissions timeout'))
      .mockResolvedValueOnce({
        data: {
          role: 'ADMIN',
          roleCode: 'ADMIN',
          permissions: ['orders', 'orders:refund'],
        },
      });

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Could not verify admin permissions. Some actions are temporarily locked.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry permissions' }));

    await waitFor(() => {
      expect(screen.queryByText('Could not verify admin permissions. Some actions are temporarily locked.')).not.toBeInTheDocument();
    });
  });

  it('syncs SLA and after-sales counters via adminApi.getOrderSummary', async () => {
    (adminApi.getOrderSummary as jest.Mock).mockResolvedValueOnce({
      data: {
        NEEDS_ACTION: 7,
        PENDING_SHIPMENT: 4,
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <OrderManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Damaged bag')).toBeInTheDocument();
    await waitFor(() => {
      expect(adminApi.getOrderSummary).toHaveBeenCalledWith('', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    });
  });
});
