import type { OrderCustomer, OrderItemCustomer, PaymentCustomer, TaxCfdiUseCode } from '../types';
import { formatSafeDateTime } from './dateFormat';
import { paymentMethodLabel } from './paymentMethods';
import { formatSelectedSpecs, parseSelectedSpecs } from './selectedSpecs';

export const DEFAULT_RETURN_WINDOW_DAYS = 7;

export const SAT_CFDI_USE_CODES: readonly TaxCfdiUseCode[] = [
  'G01',
  'G03',
  'I01',
  'I02',
  'I03',
  'I04',
  'I05',
  'I06',
  'I07',
  'I08',
  'D01',
  'D02',
  'D03',
  'D04',
  'D05',
  'D06',
  'D07',
  'D08',
  'D09',
  'D10',
  'S01',
  'CP01',
  'CN01',
];

export const MEXICO_RFC_REGEX = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;
export const MEXICO_POSTAL_CODE_REGEX = /^\d{5}$/;
export const MEXICO_TAX_REGIME_REGEX = /^\d{3}$/;

export const resolveReturnWindowDays = (days?: number | null): number => {
  if (days == null) return DEFAULT_RETURN_WINDOW_DAYS;
  return Number.isSafeInteger(days) && days > 0 ? days : 0;
};

export type OrderReceiptTranslate = (key: string, params?: Record<string, string | number>) => string;

export type OrderReceiptOrder = OrderCustomer & {
  customerDisplayName?: string;
  customerUsername?: string;
  customerEmail?: string;
  customerPhone?: string;
  username?: string;
};

export type OrderReceiptPaymentSummary = Pick<PaymentCustomer, 'status' | 'transactionId' | 'paidAt'>
  & Partial<Pick<PaymentCustomer, 'channel' | 'createdAt'>> & {
  providerReference?: string;
};

export type OrderReceiptLineItem = {
  key: string;
  sku: string;
  name: string;
  specs: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export type OrderReceiptDocumentData = {
  orderIdentifier: string;
  titleText: string;
  documentTitle: string;
  brandName: string;
  siteTitle: string;
  createdAtLabel: string;
  statusLabel: string;
  recipientName: string;
  recipientPhone: string;
  recipientEmail: string;
  shippingAddress: string;
  customerNote: string;
  paymentMethodText: string;
  paymentStatusCode: string;
  paymentStatusLabel: string;
  transactionId: string;
  carrierLabel: string;
  trackingNumber: string;
  lines: OrderReceiptLineItem[];
  subtotalAmount: number;
  shippingFeeValue: number | null;
  hasDiscount: boolean;
  discountAmount: number;
  couponLabel: string;
  grandTotal: number;
  returnWindowDays: number;
  policyFooter: string;
  invoiceRequested: boolean;
  hasTaxInvoice: boolean;
  taxRfc: string;
  taxLegalName: string;
  taxCfdiUse: string;
  taxPostalCode: string;
  taxRegime: string;
};

export type BuildOrderReceiptHtmlParams = {
  order: OrderReceiptOrder;
  items: OrderItemCustomer[];
  payments?: OrderReceiptPaymentSummary[];
  contactEmail?: string;
  paymentStatus?: string;
  transactionId?: string;
  returnWindowDays?: number;
  dateLocale: string;
  language: string;
  formatMoney: (amount?: number | null) => string;
  formatOrderStatusLabel: (status?: string) => string;
  formatPaymentStatusLabel?: (status?: string) => string;
  formatItemName: (item: Pick<OrderItemCustomer, 'productId' | 'productName'>) => string;
  t: OrderReceiptTranslate;
};

const KNOWN_PAYMENT_STATUS_KEYS = new Set([
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'REFUNDING',
  'REFUNDED',
  'RECONCILE_REQUIRED',
]);

export const escapeReceiptHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const extractOrderItemVariantSku = (selectedSpecs?: string | null): string => {
  if (!selectedSpecs) return '';
  const parsed = parseSelectedSpecs(selectedSpecs);
  return String(parsed._variantSku || '').trim();
};

const normalizeStatusCode = (status?: string): string => String(status || '').trim().toUpperCase();

const pickPrimaryPayment = (
  payments?: OrderReceiptPaymentSummary[],
): OrderReceiptPaymentSummary | undefined => {
  if (!payments || payments.length === 0) return undefined;
  const preferred = payments.find((payment) => {
    const code = normalizeStatusCode(payment.status);
    return code === 'PAID' || code === 'REFUNDED' || code === 'REFUNDING';
  });
  return preferred || payments[0];
};

const derivePaymentStatusFromOrder = (orderStatus?: string): string => {
  const code = normalizeStatusCode(orderStatus);
  if (code === 'PENDING_PAYMENT') return 'PENDING';
  if (
    code === 'PENDING_SHIPMENT'
    || code === 'SHIPPED'
    || code === 'PENDING_RECEIPT'
    || code === 'DELIVERED'
    || code === 'COMPLETED'
    || code === 'RETURN_REQUESTED'
    || code === 'RETURN_APPROVED'
    || code === 'RETURN_SHIPPED'
  ) {
    return 'PAID';
  }
  if (code === 'RETURN_REFUNDING' || code === 'REFUNDING') return 'REFUNDING';
  if (code === 'RETURNED' || code === 'REFUNDED') return 'REFUNDED';
  return '';
};

const formatDefaultPaymentStatusLabel = (
  statusCode: string,
  t: OrderReceiptTranslate,
): string => {
  if (!statusCode) return '';
  if (KNOWN_PAYMENT_STATUS_KEYS.has(statusCode)) {
    return t(`status.${statusCode}`);
  }
  return statusCode;
};

export const buildOrderReceiptData = ({
  order,
  items,
  payments,
  contactEmail,
  paymentStatus,
  transactionId,
  returnWindowDays,
  dateLocale,
  language,
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  formatItemName,
  t,
}: Omit<BuildOrderReceiptHtmlParams, 'formatMoney'>): OrderReceiptDocumentData => {
  const orderIdentifier = String(order.orderNo || order.id || '-');
  const titleText = t('pages.profile.orderDetail', { id: orderIdentifier });
  const documentTitle = t('pages.orderInvoice.title', { defaultValue: 'Commercial Invoice / Receipt' });
  const brandName = t('common.brand', { defaultValue: 'ShopMX' });
  const siteTitle = t('common.siteTitle', { defaultValue: 'ShopMX Pet Store' });
  const createdAtLabel = formatSafeDateTime(order.createdAt, dateLocale, '-');
  const statusLabel = formatOrderStatusLabel(order.status);

  const primaryPayment = pickPrimaryPayment(payments);
  const resolvedPaymentMethod = order.paymentMethod || primaryPayment?.channel;
  const paymentMethodText = resolvedPaymentMethod ? paymentMethodLabel(resolvedPaymentMethod, t) : '-';

  const resolvedPaymentStatusCode = normalizeStatusCode(
    paymentStatus || primaryPayment?.status || derivePaymentStatusFromOrder(order.status),
  );
  const resolvedPaymentStatusLabel = resolvedPaymentStatusCode
    ? (formatPaymentStatusLabel
      ? formatPaymentStatusLabel(resolvedPaymentStatusCode)
      : formatDefaultPaymentStatusLabel(resolvedPaymentStatusCode, t))
    : '';

  const resolvedTransactionId = String(
    transactionId
      || primaryPayment?.transactionId
      || primaryPayment?.providerReference
      || '',
  ).trim();

  const recipientName = String(
    order.recipientName
      || order.customerDisplayName
      || order.customerUsername
      || order.username
      || '',
  ).trim();
  const recipientPhone = String(order.recipientPhone || order.customerPhone || '').trim();
  const recipientEmail = String(contactEmail || order.contactEmail || order.customerEmail || '').trim();
  const shippingAddress = String(order.shippingAddress || '').trim() || '-';
  const customerNote = String(order.customerNote || '').trim();

  const carrierParts = [order.trackingCarrierName, order.trackingCarrierCode]
    .map((part) => String(part || '').trim())
    .filter(Boolean);
  const seenCarrierKeys = new Set<string>();
  const carrierLabel = carrierParts.filter((part) => {
    const key = part.toLowerCase();
    if (seenCarrierKeys.has(key)) return false;
    seenCarrierKeys.add(key);
    return true;
  }).join(' / ');
  const trackingNumber = String(order.trackingNumber || '').trim();

  const lines: OrderReceiptLineItem[] = items.map((item, index) => {
    const sku = extractOrderItemVariantSku(item.selectedSpecs)
      || (Number(item.productId) > 0 ? `#${item.productId}` : '-');
    const quantity = Number(item.quantity || 0);
    const unitPrice = Number(item.price || 0);
    return {
      key: String(item.id || `${item.productId || 'item'}-${index}`),
      sku,
      name: formatItemName(item),
      specs: item.selectedSpecs ? formatSelectedSpecs(item.selectedSpecs, t, language) : '',
      quantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
    };
  });

  const subtotalAmount = order.originalAmount && order.originalAmount > 0
    ? Number(order.originalAmount)
    : lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const hasShippingFee = order.shippingFee !== undefined
    && order.shippingFee !== null
    && Number.isFinite(Number(order.shippingFee));
  const shippingFeeValue = hasShippingFee ? Math.max(0, Number(order.shippingFee)) : null;
  const discountAmount = order.discountAmount && order.discountAmount > 0
    ? Number(order.discountAmount)
    : 0;
  const hasDiscount = discountAmount > 0;
  const couponLabel = order.couponName
    ? `${t('pages.checkout.coupon')} (${order.couponName})`
    : t('pages.checkout.coupon');
  const resolvedReturnWindowDays = resolveReturnWindowDays(returnWindowDays);
  const policyFooter = resolvedReturnWindowDays ? t('pages.orderInvoice.policyFooter', {
    days: resolvedReturnWindowDays,
    defaultValue: `Thank you for shopping with ShopMX. ${resolvedReturnWindowDays}-day hassle-free returns apply to eligible items. Keep this receipt for your records.`,
  }) : t('pages.orderInvoice.keepReceipt', { defaultValue: 'Keep this receipt for your records.' });

  const taxRfc = String(order.taxRfc || '').trim().toUpperCase();
  const taxLegalName = String(order.taxLegalName || '').trim();
  const taxCfdiUse = String(order.taxCfdiUse || '').trim().toUpperCase();
  const taxPostalCode = String(order.taxPostalCode || '').trim();
  const taxRegime = String(order.taxRegime || '').trim();
  const invoiceRequested = Boolean(
    order.invoiceRequested || taxRfc || taxLegalName || taxCfdiUse || taxPostalCode || taxRegime,
  );
  const hasTaxInvoice = Boolean(
    invoiceRequested && (taxRfc || taxLegalName || taxCfdiUse || taxPostalCode || taxRegime),
  );

  return {
    orderIdentifier,
    titleText,
    documentTitle,
    brandName,
    siteTitle,
    createdAtLabel,
    statusLabel,
    recipientName,
    recipientPhone,
    recipientEmail,
    shippingAddress,
    customerNote,
    paymentMethodText,
    paymentStatusCode: resolvedPaymentStatusCode,
    paymentStatusLabel: resolvedPaymentStatusLabel,
    transactionId: resolvedTransactionId,
    carrierLabel,
    trackingNumber,
    lines,
    subtotalAmount,
    shippingFeeValue,
    hasDiscount,
    discountAmount,
    couponLabel,
    grandTotal: Number(order.totalAmount || 0),
    returnWindowDays: resolvedReturnWindowDays,
    policyFooter,
    invoiceRequested,
    hasTaxInvoice,
    taxRfc,
    taxLegalName,
    taxCfdiUse,
    taxPostalCode,
    taxRegime,
  };
};

export const buildOrderReceiptHtml = ({
  formatMoney,
  t,
  ...rest
}: BuildOrderReceiptHtmlParams): string => {
  const data = buildOrderReceiptData({ ...rest, t });
  const skuHeader = t('pages.orderInvoice.sku', { defaultValue: 'SKU' });
  const qtyHeader = t('common.quantity', { defaultValue: 'Quantity' });
  const lineTotalHeader = t('pages.orderInvoice.lineTotal', { defaultValue: 'Line total' });
  const grandTotalLabel = t('pages.orderInvoice.grandTotal', { defaultValue: 'Grand total' });
  const freeShippingLabel = t('pages.orderInvoice.freeShipping', { defaultValue: 'Free' });

  const rowsHtml = data.lines.length > 0
    ? data.lines.map((line) => `<tr>
        <td class="sku">${escapeReceiptHtml(line.sku)}</td>
        <td>${escapeReceiptHtml(line.name)}${line.specs ? `<div class="specs">${escapeReceiptHtml(line.specs)}</div>` : ''}</td>
        <td class="num">${escapeReceiptHtml(line.quantity)}</td>
        <td class="num">${escapeReceiptHtml(formatMoney(line.unitPrice))}</td>
        <td class="num">${escapeReceiptHtml(formatMoney(line.lineTotal))}</td>
      </tr>`).join('')
    : `<tr><td colspan="5" class="muted">${escapeReceiptHtml(t('pages.profile.noOrderItems'))}</td></tr>`;

  const shippingDisplay = data.shippingFeeValue === null
    ? ''
    : data.shippingFeeValue === 0
      ? `${escapeReceiptHtml(freeShippingLabel)} (${escapeReceiptHtml(formatMoney(0))})`
      : escapeReceiptHtml(formatMoney(data.shippingFeeValue));

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeReceiptHtml(data.titleText)}</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #16221c; margin: 24px; font-size: 13px; }
      .receipt { max-width: 740px; margin: 0 auto; border: 1px solid #d9e2dc; border-radius: 10px; padding: 24px; }
      .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #124734; padding-bottom: 14px; margin-bottom: 18px; }
      .brand { font-size: 20px; font-weight: 800; color: #124734; }
      .site-title { font-size: 12px; color: #4b5d53; margin-top: 2px; }
      .doc-meta { text-align: right; }
      h1 { font-size: 18px; margin: 0 0 4px; color: #16221c; }
      .order-subtitle { font-size: 13px; color: #4b5d53; margin: 0; }
      .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 18px; margin-bottom: 18px; font-size: 13px; }
      .meta-label { color: #4b5d53; display: block; font-size: 12px; margin-bottom: 2px; }
      .tax-invoice { border: 1px solid #d9e2dc; border-radius: 8px; padding: 12px 14px; margin-bottom: 16px; background: #f8fbf9; }
      .tax-invoice-title { font-size: 13px; font-weight: 700; color: #124734; margin: 0 0 8px; }
      .tax-invoice-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; font-size: 13px; }
      .sku { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: nowrap; color: #35473d; }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
      th, td { border-bottom: 1px solid #e6ece8; padding: 8px 6px; text-align: left; vertical-align: top; }
      th { background: #f6f8f6; font-weight: 600; font-size: 12px; color: #173f2b; }
      .num { text-align: right; white-space: nowrap; }
      .specs { color: #4b5d53; font-size: 12px; margin-top: 2px; }
      .muted { color: #4b5d53; text-align: center; }
      .totals { margin-top: 16px; margin-left: auto; max-width: 300px; font-size: 14px; }
      .totals-row { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; }
      .totals-row--grand { border-top: 2px solid #124734; margin-top: 6px; padding-top: 8px; font-weight: 700; font-size: 16px; color: #124734; }
      .policy-footer { margin-top: 20px; padding-top: 12px; border-top: 1px solid #e6ece8; font-size: 12px; color: #4b5d53; line-height: 1.5; }
      @media print { body { margin: 0; } .receipt { border: 0; padding: 0; } }
    </style>
  </head>
  <body>
    <main class="receipt">
      <header class="header">
        <div>
          <div class="brand">${escapeReceiptHtml(data.brandName)}</div>
          <div class="site-title">${escapeReceiptHtml(data.siteTitle)}</div>
        </div>
        <div class="doc-meta">
          <h1>${escapeReceiptHtml(data.documentTitle)}</h1>
          <p class="order-subtitle">${escapeReceiptHtml(data.titleText)}</p>
        </div>
      </header>
      <section class="meta">
        <div><span class="meta-label">${escapeReceiptHtml(t('pages.orderTracking.orderNo', { defaultValue: 'Order number' }))}</span>${escapeReceiptHtml(data.orderIdentifier)}</div>
        <div><span class="meta-label">${escapeReceiptHtml(t('common.status'))}</span>${escapeReceiptHtml(data.statusLabel)}</div>
        <div><span class="meta-label">${escapeReceiptHtml(t('pages.adminOrders.createdAt'))}</span>${escapeReceiptHtml(data.createdAtLabel)}</div>
        <div><span class="meta-label">${escapeReceiptHtml(t('pages.checkout.paymentMethod'))}</span>${escapeReceiptHtml(data.paymentMethodText)}</div>
        ${data.paymentStatusLabel ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.checkout.paymentStatus', { defaultValue: 'Payment status' }))}</span>${escapeReceiptHtml(data.paymentStatusLabel)}</div>` : ''}
        ${data.transactionId ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.checkout.transactionId', { defaultValue: 'Transaction ID' }))}</span>${escapeReceiptHtml(data.transactionId)}</div>` : ''}
        ${data.recipientName ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.profile.recipient', { defaultValue: 'Recipient' }))}</span>${escapeReceiptHtml(data.recipientName)}</div>` : ''}
        ${data.recipientPhone ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.profile.phone', { defaultValue: 'Phone' }))}</span>${escapeReceiptHtml(data.recipientPhone)}</div>` : ''}
        ${data.recipientEmail ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.profile.email', { defaultValue: 'Email' }))}</span>${escapeReceiptHtml(data.recipientEmail)}</div>` : ''}
        ${data.carrierLabel ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.orderTracking.carrier', { defaultValue: 'Carrier' }))}</span>${escapeReceiptHtml(data.carrierLabel)}</div>` : ''}
        <div><span class="meta-label">${escapeReceiptHtml(t('pages.adminOrders.tracking'))}</span>${escapeReceiptHtml(data.trackingNumber || '-')}</div>
        <div style="grid-column: 1 / -1;"><span class="meta-label">${escapeReceiptHtml(t('pages.checkout.address'))}</span>${escapeReceiptHtml(data.shippingAddress)}</div>
        ${data.customerNote ? `<div style="grid-column: 1 / -1;"><span class="meta-label">${escapeReceiptHtml(t('pages.profile.customerNote'))}</span>${escapeReceiptHtml(data.customerNote)}</div>` : ''}
      </section>
      ${data.hasTaxInvoice ? `<section class="tax-invoice">
        <h2 class="tax-invoice-title">${escapeReceiptHtml(t('pages.orderInvoice.taxSectionTitle', { defaultValue: 'Mexico SAT / CFDI Tax Invoice' }))}</h2>
        <div class="tax-invoice-grid">
          ${data.taxRfc ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.orderInvoice.taxRfc', { defaultValue: 'RFC' }))}</span>${escapeReceiptHtml(data.taxRfc)}</div>` : ''}
          ${data.taxLegalName ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.orderInvoice.taxLegalName', { defaultValue: 'Legal Name / Business Name' }))}</span>${escapeReceiptHtml(data.taxLegalName)}</div>` : ''}
          ${data.taxCfdiUse ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.orderInvoice.taxCfdiUse', { defaultValue: 'CFDI Use' }))}</span>${escapeReceiptHtml(data.taxCfdiUse)}</div>` : ''}
          ${data.taxPostalCode ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.orderInvoice.taxPostalCode', { defaultValue: 'Fiscal Postal Code' }))}</span>${escapeReceiptHtml(data.taxPostalCode)}</div>` : ''}
          ${data.taxRegime ? `<div><span class="meta-label">${escapeReceiptHtml(t('pages.orderInvoice.taxRegime', { defaultValue: 'Tax Regime' }))}</span>${escapeReceiptHtml(data.taxRegime)}</div>` : ''}
        </div>
      </section>` : ''}
      <table>
        <thead>
          <tr>
            <th>${escapeReceiptHtml(skuHeader)}</th>
            <th>${escapeReceiptHtml(t('pages.profile.orderItems'))}</th>
            <th class="num">${escapeReceiptHtml(qtyHeader)}</th>
            <th class="num">${escapeReceiptHtml(t('pages.cart.unitPrice'))}</th>
            <th class="num">${escapeReceiptHtml(lineTotalHeader)}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <section class="totals">
        <div class="totals-row">
          <span>${escapeReceiptHtml(t('common.subtotal'))}</span>
          <span>${escapeReceiptHtml(formatMoney(data.subtotalAmount))}</span>
        </div>
        ${data.shippingFeeValue !== null ? `<div class="totals-row">
          <span>${escapeReceiptHtml(t('pages.checkout.shippingFee'))}</span>
          <span>${shippingDisplay}</span>
        </div>` : ''}
        ${data.hasDiscount ? `<div class="totals-row">
          <span>${escapeReceiptHtml(data.couponLabel)}</span>
          <span>-${escapeReceiptHtml(formatMoney(data.discountAmount))}</span>
        </div>` : ''}
        <div class="totals-row totals-row--grand">
          <span>${escapeReceiptHtml(grandTotalLabel)}</span>
          <span>${escapeReceiptHtml(formatMoney(data.grandTotal))}</span>
        </div>
      </section>
      <footer class="policy-footer">${escapeReceiptHtml(data.policyFooter)}</footer>
    </main>
  </body>
</html>`;
};

export const openPrintableOrderReceipt = (
  params: BuildOrderReceiptHtmlParams,
  opener: (url?: string, target?: string, features?: string) => Window | null = window.open,
): boolean => {
  const printWindow = opener('', '_blank', 'width=760,height=860');
  if (!printWindow) {
    return false;
  }
  try {
    printWindow.document.open();
    printWindow.document.write(buildOrderReceiptHtml(params));
    printWindow.document.close();
    if (typeof printWindow.focus === 'function') {
      printWindow.focus();
    }
    if (typeof printWindow.print === 'function') {
      printWindow.print();
    }
    return true;
  } catch (_error: unknown) {
    try {
      printWindow.close();
    } catch (_closeError: unknown) {
      // Ignore secondary close failures on restricted popup windows.
    }
    return false;
  }
};
