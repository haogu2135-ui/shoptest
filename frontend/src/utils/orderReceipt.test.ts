import type { OrderCustomer, OrderItemCustomer } from '../types';
import {
  buildOrderReceiptData,
  buildOrderReceiptHtml,
  DEFAULT_RETURN_WINDOW_DAYS,
  escapeReceiptHtml,
  extractOrderItemVariantSku,
  openPrintableOrderReceipt,
} from './orderReceipt';

const t = (key: string, params?: Record<string, string | number>) => {
  const labels: Record<string, string> = {
    'common.amount': 'Total',
    'common.status': 'Status',
    'common.subtotal': 'Subtotal',
    'pages.cart.unitPrice': 'Unit price',
    'pages.adminOrders.createdAt': 'Created at',
    'pages.adminOrders.tracking': 'Tracking',
    'pages.checkout.address': 'Shipping address',
    'pages.checkout.coupon': 'Coupon',
    'pages.checkout.paymentMethod': 'Payment method',
    'pages.checkout.shippingFee': 'Shipping fee',
    'pages.profile.noOrderItems': 'No order items',
    'pages.profile.customerNote': 'Order Note',
    'pages.profile.orderDetail': 'Order {id}',
    'pages.profile.orderItems': 'Order items',
  };
  let text = labels[key] || key;
  Object.entries(params || {}).forEach(([name, value]) => {
    text = text.replace(`{${name}}`, String(value));
  });
  return text;
};

const baseOrder: OrderCustomer = {
  id: 88,
  orderNo: 'SO20260601000088',
  status: 'COMPLETED',
  originalAmount: 40,
  shippingFee: 5,
  discountAmount: 3,
  couponName: 'VIP <Promo>',
  totalAmount: 42,
  paymentMethod: 'STRIPE',
  shippingAddress: '123 <script>alert(1)</script> Pet St',
  trackingNumber: 'TRK-8899',
  createdAt: '2026-06-01T12:00:00Z',
};

const baseItems: OrderItemCustomer[] = [
  {
    id: 1,
    productId: 501,
    productName: 'Deluxe <b>Cat</b> Tree',
    imageUrl: '/cat-tree.jpg',
    quantity: 2,
    price: 20,
    selectedSpecs: '{"Size":"L"}',
  },
];

describe('orderReceipt', () => {
  it('escapes HTML special characters safely', () => {
    expect(escapeReceiptHtml('<script>"test" & \'x\'</script>')).toBe(
      '&lt;script&gt;&quot;test&quot; &amp; &#39;x&#39;&lt;/script&gt;',
    );
  });

  it('builds escaped receipt markup with subtotal, shipping fee, discount, and total', () => {
    const html = buildOrderReceiptHtml({
      order: baseOrder,
      items: baseItems,
      dateLocale: 'en-US',
      language: 'en',
      formatMoney: (value) => `$${Number(value || 0).toFixed(2)}`,
      formatOrderStatusLabel: (status) => status || '-',
      formatItemName: (item) => item.productName || `#${item.productId}`,
      t,
    });

    expect(html).toContain('Order SO20260601000088');
    expect(html).toContain('Deluxe &lt;b&gt;Cat&lt;/b&gt; Tree');
    expect(html).toContain('123 &lt;script&gt;alert(1)&lt;/script&gt; Pet St');
    expect(html).not.toContain('<script>');
    expect(html).toContain('VIP &lt;Promo&gt;');
    expect(html).toContain('$40.00');
    expect(html).toContain('$5.00');
    expect(html).toContain('-$3.00');
    expect(html).toContain('$42.00');
  });

  it('returns false when popup is blocked and writes receipt when window opens', () => {
    const blocked = openPrintableOrderReceipt(
      {
        order: baseOrder,
        items: baseItems,
        dateLocale: 'en-US',
        language: 'en',
        formatMoney: (value) => `$${Number(value || 0).toFixed(2)}`,
        formatOrderStatusLabel: (status) => status || '-',
        formatItemName: (item) => item.productName || `#${item.productId}`,
        t,
      },
      () => null,
    );
    expect(blocked).toBe(false);

    const openDoc = jest.fn();
    const writeDoc = jest.fn();
    const closeDoc = jest.fn();
    const focusWin = jest.fn();
    const printWin = jest.fn();
    const opened = openPrintableOrderReceipt(
      {
        order: baseOrder,
        items: baseItems,
        dateLocale: 'en-US',
        language: 'en',
        formatMoney: (value) => `$${Number(value || 0).toFixed(2)}`,
        formatOrderStatusLabel: (status) => status || '-',
        formatItemName: (item) => item.productName || `#${item.productId}`,
        t,
      },
      () => ({
        document: { open: openDoc, write: writeDoc, close: closeDoc },
        focus: focusWin,
        print: printWin,
      } as unknown as Window),
    );
    expect(opened).toBe(true);
    expect(openDoc).toHaveBeenCalledTimes(1);
    expect(writeDoc).toHaveBeenCalledWith(expect.stringContaining('SO20260601000088'));
    expect(writeDoc).not.toHaveBeenCalledWith(expect.stringContaining('<script>'));
    expect(closeDoc).toHaveBeenCalledTimes(1);
    expect(focusWin).toHaveBeenCalledTimes(1);
    expect(printWin).toHaveBeenCalledTimes(1);
  });

  it('renders and HTML-escapes customerNote in the printable receipt when provided', () => {
    const html = buildOrderReceiptHtml({
      order: {
        ...baseOrder,
        customerNote: 'Leave at reception <img src=x onerror="alert(1)"> & ring bell',
      },
      items: baseItems,
      dateLocale: 'en-US',
      language: 'en',
      formatMoney: (value) => `$${Number(value || 0).toFixed(2)}`,
      formatOrderStatusLabel: (status) => status || '-',
      formatItemName: (item) => item.productName || `#${item.productId}`,
      t,
    });

    expect(html).toContain('Order Note');
    expect(html).toContain('Leave at reception &lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; ring bell');
    expect(html).not.toContain('<img src=x onerror="alert(1)">');
  });

  it('extracts _variantSku from selectedSpecs and renders commercial invoice metadata safely', () => {
    expect(extractOrderItemVariantSku('{"Size":"L","_variantSku":"CAT-TREE-L"}')).toBe('CAT-TREE-L');
    expect(extractOrderItemVariantSku('Size: L')).toBe('');
    expect(extractOrderItemVariantSku(undefined)).toBe('');

    const html = buildOrderReceiptHtml({
      order: {
        ...baseOrder,
        recipientName: 'Ana <Admin>',
        recipientPhone: '+52 55 0000 1111',
        contactEmail: 'ana@example.com',
        trackingCarrierName: 'DHL Express',
      },
      items: [
        {
          ...baseItems[0],
          selectedSpecs: '{"Size":"L","_variantSku":"SKU-<CAT>-01"}',
        },
      ],
      payments: [
        {
          status: 'PAID',
          transactionId: 'txn_<b>9988</b>',
          channel: 'STRIPE',
          createdAt: '2026-06-01T12:01:00Z',
        },
      ],
      dateLocale: 'en-US',
      language: 'en',
      formatMoney: (value) => `$${Number(value || 0).toFixed(2)}`,
      formatOrderStatusLabel: (status) => status || '-',
      formatItemName: (item) => item.productName || `#${item.productId}`,
      t,
    });

    expect(html).toContain('Ana &lt;Admin&gt;');
    expect(html).toContain('+52 55 0000 1111');
    expect(html).toContain('ana@example.com');
    expect(html).toContain('DHL Express');
    expect(html).toContain('SKU-&lt;CAT&gt;-01');
    expect(html).toContain('txn_&lt;b&gt;9988&lt;/b&gt;');
    expect(html).toContain('policy-footer');
  });

  it('uses dynamic returnWindowDays (defaulting to 7) and renders escaped Mexico SAT CFDI/RFC tax invoice details', () => {
    const tWithDefault = (key: string, params?: Record<string, string | number>) => {
      let text = typeof params?.defaultValue === 'string' ? params.defaultValue : t(key, params);
      Object.entries(params || {}).forEach(([name, value]) => {
        if (name === 'defaultValue') return;
        text = text.replace(`{${name}}`, String(value));
      });
      return text;
    };

    const defaultData = buildOrderReceiptData({
      order: baseOrder,
      items: baseItems,
      dateLocale: 'en-US',
      language: 'en',
      formatOrderStatusLabel: (status) => status || '-',
      formatItemName: (item) => item.productName || `#${item.productId}`,
      t: tWithDefault,
    });
    expect(defaultData.returnWindowDays).toBe(DEFAULT_RETURN_WINDOW_DAYS);
    expect(defaultData.returnWindowDays).toBe(7);
    expect(defaultData.policyFooter).toContain('7-day hassle-free returns');
    expect(defaultData.policyFooter).not.toContain('30-day');
    expect(defaultData.hasTaxInvoice).toBe(false);

    const disabled = buildOrderReceiptData({
      order: baseOrder,
      items: baseItems,
      returnWindowDays: 0,
      dateLocale: 'en-US',
      language: 'en',
      formatOrderStatusLabel: status => status || '-',
      formatItemName: item => item.productName || `#${item.productId}`,
      t: tWithDefault,
    });
    expect(disabled.returnWindowDays).toBe(0);
    expect(disabled.policyFooter).toBe('Keep this receipt for your records.');

    const html = buildOrderReceiptHtml({
      order: {
        ...baseOrder,
        invoiceRequested: true,
        taxRfc: 'xaXX010101000',
        taxLegalName: 'Mascotas <Felices> S.A. de C.V.',
        taxCfdiUse: 'g03',
        taxPostalCode: '06600',
        taxRegime: '601',
      },
      items: baseItems,
      returnWindowDays: 14,
      dateLocale: 'en-US',
      language: 'en',
      formatMoney: (value) => `$${Number(value || 0).toFixed(2)}`,
      formatOrderStatusLabel: (status) => status || '-',
      formatItemName: (item) => item.productName || `#${item.productId}`,
      t: tWithDefault,
    });

    expect(html).toContain('14-day hassle-free returns');
    expect(html).toContain('tax-invoice');
    expect(html).toContain('XAXX010101000');
    expect(html).toContain('Mascotas &lt;Felices&gt; S.A. de C.V.');
    expect(html).toContain('G03');
    expect(html).toContain('06600');
    expect(html).toContain('601');
  });
});
