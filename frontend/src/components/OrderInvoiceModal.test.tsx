import fs from 'fs';
import path from 'path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { OrderItemCustomer } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import type { OrderReceiptOrder, OrderReceiptPaymentSummary } from '../utils/orderReceipt';
import OrderInvoiceModal from './OrderInvoiceModal';

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

const t = (key: string, params?: Record<string, string | number>) => {
  const labels: Record<string, string> = {
    'common.brand': 'ShopMX',
    'common.close': 'Close',
    'common.quantity': 'Quantity',
    'common.siteTitle': 'ShopMX Pet Store',
    'common.status': 'Status',
    'common.subtotal': 'Subtotal',
    'footer.guaranteeReturnsTitle': '30-Day Returns',
    'footer.guaranteeSupportTitle': '24/7 Pet Care Support',
    'pages.cart.unitPrice': 'Unit price',
    'pages.checkout.address': 'Shipping address',
    'pages.checkout.coupon': 'Coupon',
    'pages.checkout.paymentMethod': 'Payment method',
    'pages.checkout.paymentStatus': 'Payment status',
    'pages.checkout.shippingFee': 'Shipping',
    'pages.checkout.transactionId': 'Transaction ID',
    'pages.orderTracking.carrier': 'Carrier',
    'pages.orderTracking.notShipped': 'Not shipped yet',
    'pages.orderTracking.orderNo': 'Order number',
    'pages.orderTracking.trackingNumber': 'Tracking number',
    'pages.profile.customerNote': 'Order Note',
    'pages.profile.email': 'Email',
    'pages.profile.noOrderItems': 'No order items',
    'pages.profile.orderDetail': 'Order details #{id}',
    'pages.profile.orderItems': 'Order items',
    'pages.profile.phone': 'Phone',
    'pages.profile.recipient': 'Recipient',
    'status.PAID': 'Paid',
  };
  let text = labels[key] || (typeof params?.defaultValue === 'string' ? params.defaultValue : key);
  Object.entries(params || {}).forEach(([name, value]) => {
    if (name === 'defaultValue') return;
    text = text.replace(`{${name}}`, String(value));
  });
  return text;
};

const sampleOrder: OrderReceiptOrder = {
  id: 108,
  orderNo: 'SO202611280108',
  status: 'SHIPPED',
  originalAmount: 95,
  shippingFee: 12,
  discountAmount: 15,
  couponName: 'PET15',
  totalAmount: 92,
  paymentMethod: 'STRIPE',
  recipientName: 'Maria Lopez',
  recipientPhone: '+52 55 1234 5678',
  contactEmail: 'maria@example.com',
  shippingAddress: 'Av. Reforma 222, CDMX',
  customerNote: 'Leave with lobby concierge',
  trackingCarrierName: 'Estafeta',
  trackingCarrierCode: 'ESTAFETA',
  trackingNumber: 'EST99887766MX',
  createdAt: '2026-11-28T10:30:00Z',
};

const sampleItems: OrderItemCustomer[] = [
  {
    id: 1,
    productId: 501,
    productName: 'Orthopedic Pet Bed',
    imageUrl: '/bed.jpg',
    quantity: 1,
    price: 75,
    selectedSpecs: JSON.stringify({ Size: 'L', Color: 'Sage', _variantSku: 'BED-L-SAGE' }),
  },
  {
    id: 2,
    productId: 502,
    productName: 'Chew Rope Toy',
    imageUrl: '/toy.jpg',
    quantity: 2,
    price: 10,
  },
];

const samplePayments: OrderReceiptPaymentSummary[] = [
  {
    status: 'PAID',
    transactionId: 'pi_3QkInvoiceTest99',
    channel: 'STRIPE',
    createdAt: '2026-11-28T10:31:00Z',
  },
];

describe('OrderInvoiceModal', () => {
  const originalPrint = window.print;

  beforeEach(() => {
    jest.clearAllMocks();
    window.print = jest.fn();
  });

  afterEach(() => {
    window.print = originalPrint;
    document.body.classList.remove('shop-invoice-print-active');
  });

  it('renders commercial invoice details, SKU column, customerNote, totals, and prints via window.print without popups', () => {
    const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
    const onClose = jest.fn();

    const { unmount } = render(
      <OrderInvoiceModal
        open
        onClose={onClose}
        order={sampleOrder}
        items={sampleItems}
        payments={samplePayments}
        dateLocale="en-US"
        language="en"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => status || '-'}
        getOrderStatusColor={() => 'cyan'}
        formatItemName={(item) => item.productName || `#${item.productId}`}
        t={t}
      />,
    );

    expect(document.body).toHaveClass('shop-invoice-print-active');
    expect(screen.getByText('ShopMX')).toBeInTheDocument();
    expect(screen.getByText('Commercial Invoice / Receipt')).toBeInTheDocument();
    expect(screen.getByText('SO202611280108')).toBeInTheDocument();
    expect(screen.getByText('Maria Lopez')).toBeInTheDocument();
    expect(screen.getByText('+52 55 1234 5678')).toBeInTheDocument();
    expect(screen.getByText('maria@example.com')).toBeInTheDocument();
    expect(screen.getByText('Av. Reforma 222, CDMX')).toBeInTheDocument();
    expect(screen.getByText('pi_3QkInvoiceTest99')).toBeInTheDocument();
    expect(screen.getByText('Estafeta')).toBeInTheDocument();
    expect(screen.getByText('EST99887766MX')).toBeInTheDocument();
    expect(screen.getByText('Leave with lobby concierge')).toBeInTheDocument();
    expect(screen.getByText('BED-L-SAGE')).toBeInTheDocument();
    expect(screen.getByText('#502')).toBeInTheDocument();
    expect(screen.getByText('Orthopedic Pet Bed')).toBeInTheDocument();
    expect(screen.getByText('$95.00')).toBeInTheDocument();
    expect(screen.getByText('$12.00')).toBeInTheDocument();
    expect(screen.getByText('-$15.00')).toBeInTheDocument();
    expect(screen.getByText('$92.00')).toBeInTheDocument();

    const invoiceTableCells = Array.from(document.querySelectorAll('.order-invoice__table tbody tr:first-child td'));
    expect(invoiceTableCells).toHaveLength(5);
    invoiceTableCells.forEach((cell) => {
      expect(cell.classList.contains('commerce-money')).toBe(false);
    });

    fireEvent.click(screen.getByRole('button', { name: /Print \/ Save PDF/i }));
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();

    openSpy.mockRestore();
    unmount();
    expect(document.body).not.toHaveClass('shop-invoice-print-active');
  });

  it('omits customerNote block when blank and warns gracefully if window.print fails', () => {
    window.print = jest.fn(() => {
      throw new Error('Print blocked');
    });

    const { unmount } = render(
      <OrderInvoiceModal
        open
        onClose={jest.fn()}
        order={{ ...sampleOrder, customerNote: '   ', shippingFee: 0 }}
        items={[]}
        dateLocale="en-US"
        language="en"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => status || '-'}
        formatItemName={(item) => item.productName || `#${item.productId}`}
        t={t}
      />,
    );

    expect(document.querySelector('[data-order-invoice-note="true"]')).toBeNull();
    expect(screen.getByText('No order items')).toBeInTheDocument();
    expect(screen.getByText('Free ($0.00)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Print \/ Save PDF/i }));
    expect(announceAccessibleMessage).toHaveBeenCalledWith(
      expect.stringContaining('Print dialog could not be opened automatically'),
      'warning',
    );
    unmount();
  });

  it('keeps print CSS hiding app chrome + noPrint controls and font sizes >= 12px', () => {
    const css = fs.readFileSync(path.resolve(__dirname, 'OrderInvoiceModal.css'), 'utf8');
    expect(css).toContain('@media print');
    expect(css).toContain('body.shop-invoice-print-active > *:not(.order-invoice-modal-root)');
    expect(css).toContain('.order-invoice__noPrint');
    expect(css).not.toMatch(/prefers-color-scheme\s*:\s*dark|color-scheme\s*:\s*dark/);

    const fontSizes = Array.from(css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)).map((match) => Number(match[1]));
    expect(fontSizes.length).toBeGreaterThan(0);
    fontSizes.forEach((size) => {
      expect(size).toBeGreaterThanOrEqual(12);
    });
  });

  it('displays Mexico SAT CFDI/RFC details, validates & saves tax invoice updates, and renders dynamic returnWindowDays', async () => {
    const onSaveTaxInvoice = jest.fn(async (payload) => ({
      ...sampleOrder,
      ...payload,
    }));

    render(
      <OrderInvoiceModal
        open
        onClose={jest.fn()}
        order={sampleOrder}
        items={sampleItems}
        returnWindowDays={10}
        onSaveTaxInvoice={onSaveTaxInvoice}
        dateLocale="en-US"
        language="en"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => status || '-'}
        formatItemName={(item) => item.productName || `#${item.productId}`}
        t={t}
      />,
    );

    expect(screen.getByText('10-Day Returns')).toBeInTheDocument();
    expect(screen.getByText(/10-day hassle-free returns/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Request CFDI Tax Invoice/i }));

    // Invalid RFC triggers inline alert and blocks submit.
    fireEvent.change(screen.getByLabelText('RFC'), { target: { value: 'BADRFC' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Tax Details/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid 12- or 13-character Mexican RFC/i);
    expect(onSaveTaxInvoice).not.toHaveBeenCalled();

    // Valid Mexico SAT CFDI payload saves and renders in the printable invoice card.
    fireEvent.change(screen.getByLabelText('RFC'), { target: { value: 'xaxx010101000' } });
    fireEvent.change(screen.getByLabelText('Legal / Business Name'), { target: { value: 'Mascotas MX SA de CV' } });
    fireEvent.change(screen.getByLabelText('Fiscal Postal Code'), { target: { value: '06600' } });
    fireEvent.change(screen.getByLabelText('Tax Regime'), { target: { value: '601' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Tax Details/i }));

    await waitFor(() => {
      expect(onSaveTaxInvoice).toHaveBeenCalledWith({
        invoiceRequested: true,
        taxRfc: 'XAXX010101000',
        taxLegalName: 'Mascotas MX SA de CV',
        taxCfdiUse: 'G03',
        taxPostalCode: '06600',
        taxRegime: '601',
      });
    });

    expect(await screen.findByText('XAXX010101000')).toBeInTheDocument();
    expect(screen.getByText('Mascotas MX SA de CV')).toBeInTheDocument();
    expect(screen.getByText('06600')).toBeInTheDocument();
    expect(screen.getByText('601')).toBeInTheDocument();
  });

  it('hydrates authoritative totals, payment info, and items from loadReceipt on open', async () => {
    const loadReceipt = jest.fn().mockResolvedValue({
      id: 108,
      orderNo: 'SO202611280108',
      status: 'COMPLETED',
      customerName: 'Maria Lopez Official',
      contactEmail: 'receipt@example.com',
      recipientName: 'Maria Lopez',
      recipientPhone: '+52 55 1234 5678',
      shippingAddress: 'Av. Reforma 222, CDMX',
      paymentMethod: 'STRIPE',
      paymentChannel: 'STRIPE',
      paymentStatus: 'PAID',
      transactionId: 'pi_authoritative_777',
      originalAmount: 95,
      discountAmount: 15,
      shippingFee: 12,
      totalAmount: 92,
      couponName: 'PET15',
      invoiceRequested: true,
      taxRfc: 'XAXX010101000',
      taxLegalName: 'Mascotas Official SA',
      taxCfdiUse: 'G03',
      taxPostalCode: '06600',
      taxRegime: '601',
      items: sampleItems,
    });

    render(
      <OrderInvoiceModal
        open
        onClose={jest.fn()}
        order={{ ...sampleOrder, taxRfc: undefined, taxLegalName: undefined }}
        items={[]}
        loadReceipt={loadReceipt}
        dateLocale="en-US"
        language="en"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => status || '-'}
        formatItemName={(item) => item.productName || `#${item.productId}`}
        t={t}
      />,
    );

    await waitFor(() => expect(loadReceipt).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('pi_authoritative_777')).toBeInTheDocument();
    expect(screen.getByText('receipt@example.com')).toBeInTheDocument();
    expect(screen.getByText('Mascotas Official SA')).toBeInTheDocument();
    expect(screen.getByText('Orthopedic Pet Bed')).toBeInTheDocument();
  });
});
