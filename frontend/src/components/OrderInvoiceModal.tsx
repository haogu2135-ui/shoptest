import React, { useEffect, useMemo, useState } from 'react';
import type { OrderInvoicePayload, OrderItemCustomer, OrderReceiptResponse, TaxCfdiUseCode } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import {
  buildOrderReceiptData,
  MEXICO_POSTAL_CODE_REGEX,
  MEXICO_RFC_REGEX,
  MEXICO_TAX_REGIME_REGEX,
  SAT_CFDI_USE_CODES,
  type OrderReceiptOrder,
  type OrderReceiptPaymentSummary,
  type OrderReceiptTranslate,
} from '../utils/orderReceipt';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import ShopButton from './ShopButton';
import { ShopIcon, SI } from './ShopIcon';
import ShopInput from './ShopInput';
import ShopModal from './ShopModal';
import ShopSelect from './ShopSelect';
import ShopTag from './ShopTag';
import './OrderInvoiceModal.css';

const PRINT_ACTIVE_BODY_CLASS = 'shop-invoice-print-active';

export type OrderInvoiceModalProps = {
  open: boolean;
  onClose: () => void;
  order: OrderReceiptOrder | null;
  items: OrderItemCustomer[];
  payments?: OrderReceiptPaymentSummary[];
  contactEmail?: string;
  paymentStatus?: string;
  transactionId?: string;
  returnWindowDays?: number;
  canEditTaxInvoice?: boolean;
  onSaveTaxInvoice?: (payload: OrderInvoicePayload) => Promise<OrderReceiptOrder | void> | void;
  loadReceipt?: (signal: AbortSignal) => Promise<OrderReceiptResponse | null | undefined>;
  dateLocale: string;
  language: string;
  formatMoney: (amount?: number | null) => string;
  formatOrderStatusLabel: (status?: string) => string;
  getOrderStatusColor?: (status?: string) => string;
  formatPaymentStatusLabel?: (status?: string) => string;
  formatItemName: (item: Pick<OrderItemCustomer, 'productId' | 'productName'>) => string;
  t: OrderReceiptTranslate;
  onPrint?: () => void;
};

/**
 * Reusable printable commercial order invoice / receipt modal.
 * Uses in-app ShopModal + @media print rules to print reliably without popup blockers.
 */
export const OrderInvoiceModal: React.FC<OrderInvoiceModalProps> = ({
  open,
  onClose,
  order,
  items,
  payments,
  contactEmail,
  paymentStatus,
  transactionId,
  returnWindowDays,
  canEditTaxInvoice,
  onSaveTaxInvoice,
  loadReceipt,
  dateLocale,
  language,
  formatMoney,
  formatOrderStatusLabel,
  getOrderStatusColor,
  formatPaymentStatusLabel,
  formatItemName,
  t,
  onPrint,
}) => {
  const [orderOverride, setOrderOverride] = useState<OrderReceiptOrder | null>(null);
  const [serverReceipt, setServerReceipt] = useState<OrderReceiptResponse | null>(null);
  const [editingTax, setEditingTax] = useState(false);
  const [savingTax, setSavingTax] = useState(false);
  const [taxError, setTaxError] = useState('');
  const [taxRfc, setTaxRfc] = useState('');
  const [taxLegalName, setTaxLegalName] = useState('');
  const [taxCfdiUse, setTaxCfdiUse] = useState<string>('G03');
  const [taxPostalCode, setTaxPostalCode] = useState('');
  const [taxRegime, setTaxRegime] = useState('');

  const effectiveOrder = useMemo(() => {
    if (!order) return null;
    const receiptPatch: Partial<OrderReceiptOrder> = serverReceipt && serverReceipt.id === order.id
      ? {
          orderNo: serverReceipt.orderNo || order.orderNo,
          status: serverReceipt.status || order.status,
          guestOrder: serverReceipt.guestOrder ?? order.guestOrder,
          customerDisplayName: serverReceipt.customerName ?? order.customerDisplayName,
          contactEmail: serverReceipt.contactEmail ?? order.contactEmail,
          recipientName: serverReceipt.recipientName ?? order.recipientName,
          recipientPhone: serverReceipt.recipientPhone ?? order.recipientPhone,
          shippingAddress: serverReceipt.shippingAddress ?? order.shippingAddress,
          paymentMethod: serverReceipt.paymentMethod ?? order.paymentMethod,
          originalAmount: serverReceipt.originalAmount ?? order.originalAmount,
          discountAmount: serverReceipt.discountAmount ?? order.discountAmount,
          shippingFee: serverReceipt.shippingFee ?? order.shippingFee,
          refundedAmount: serverReceipt.refundedAmount ?? order.refundedAmount,
          totalAmount: serverReceipt.totalAmount ?? order.totalAmount,
          couponName: serverReceipt.couponName ?? order.couponName,
          invoiceRequested: serverReceipt.invoiceRequested ?? order.invoiceRequested,
          taxRfc: serverReceipt.taxRfc ?? order.taxRfc,
          taxLegalName: serverReceipt.taxLegalName ?? order.taxLegalName,
          taxCfdiUse: (serverReceipt.taxCfdiUse ?? order.taxCfdiUse) as TaxCfdiUseCode | undefined,
          taxPostalCode: serverReceipt.taxPostalCode ?? order.taxPostalCode,
          taxRegime: serverReceipt.taxRegime ?? order.taxRegime,
          trackingNumber: serverReceipt.trackingNumber ?? order.trackingNumber,
          trackingCarrierName: serverReceipt.trackingCarrierName ?? order.trackingCarrierName,
          shippedAt: serverReceipt.shippedAt ?? order.shippedAt,
          completedAt: serverReceipt.completedAt ?? order.completedAt,
          createdAt: serverReceipt.createdAt ?? order.createdAt,
        }
      : {};
    if (orderOverride && orderOverride.id === order.id) {
      return { ...order, ...receiptPatch, ...orderOverride };
    }
    return { ...order, ...receiptPatch };
  }, [order, orderOverride, serverReceipt]);

  const effectiveItems = useMemo(
    () => (serverReceipt && serverReceipt.id === order?.id && Array.isArray(serverReceipt.items) && serverReceipt.items.length > 0
      ? serverReceipt.items
      : items),
    [items, order?.id, serverReceipt],
  );
  const effectiveContactEmail = (serverReceipt && serverReceipt.id === order?.id ? serverReceipt.contactEmail : undefined) || contactEmail;
  const effectivePaymentStatus = (serverReceipt && serverReceipt.id === order?.id ? serverReceipt.paymentStatus : undefined) || paymentStatus;
  const effectiveTransactionId = (serverReceipt && serverReceipt.id === order?.id ? serverReceipt.transactionId : undefined) || transactionId;
  const effectivePayments = useMemo<OrderReceiptPaymentSummary[] | undefined>(() => {
    if (payments && payments.length > 0) return payments;
    if (serverReceipt && serverReceipt.id === order?.id && (serverReceipt.paymentStatus || serverReceipt.transactionId || serverReceipt.paymentChannel)) {
      return [{
        status: serverReceipt.paymentStatus || '',
        transactionId: serverReceipt.transactionId || undefined,
        channel: serverReceipt.paymentChannel || undefined,
        paidAt: serverReceipt.paidAt || undefined,
      }];
    }
    return payments;
  }, [order?.id, payments, serverReceipt]);

  useEffect(() => {
    setOrderOverride(null);
    setServerReceipt(null);
    setEditingTax(false);
    setSavingTax(false);
    setTaxError('');
  }, [open, order?.id]);

  useEffect(() => {
    if (!open || !order?.id || typeof loadReceipt !== 'function') {
      return;
    }
    let cancelled = false;
    const abortController = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const signal = abortController ? abortController.signal : (new AbortController().signal);
    Promise.resolve(loadReceipt(signal))
      .then((receipt) => {
        if (!cancelled && !signal.aborted && receipt && receipt.id === order.id) {
          setServerReceipt(receipt);
        }
      })
      .catch((error: unknown) => {
        if (cancelled || signal.aborted) return;
        reportNonBlockingError('OrderInvoiceModal.loadReceipt', error);
      });
    return () => {
      cancelled = true;
      abortController?.abort();
    };
  }, [loadReceipt, open, order?.id]);

  useEffect(() => {
    if (!open || !effectiveOrder || typeof document === 'undefined') {
      return;
    }
    document.body.classList.add(PRINT_ACTIVE_BODY_CLASS);
    return () => {
      document.body.classList.remove(PRINT_ACTIVE_BODY_CLASS);
    };
  }, [open, effectiveOrder]);

  const data = useMemo(() => {
    if (!effectiveOrder) return null;
    return buildOrderReceiptData({
      order: effectiveOrder,
      items: effectiveItems,
      payments: effectivePayments,
      contactEmail: effectiveContactEmail,
      paymentStatus: effectivePaymentStatus,
      transactionId: effectiveTransactionId,
      returnWindowDays,
      dateLocale,
      language,
      formatOrderStatusLabel,
      formatPaymentStatusLabel,
      formatItemName,
      t,
    });
  }, [
    dateLocale,
    effectiveContactEmail,
    effectiveItems,
    effectiveOrder,
    effectivePaymentStatus,
    effectivePayments,
    effectiveTransactionId,
    formatItemName,
    formatOrderStatusLabel,
    formatPaymentStatusLabel,
    language,
    returnWindowDays,
    t,
  ]);

  const cfdiOptions = useMemo(
    () => SAT_CFDI_USE_CODES.map((code) => ({ label: code, value: code })),
    [],
  );

  if (!effectiveOrder || !data) {
    return null;
  }

  const normalizedOrderStatus = String(effectiveOrder.status || '').trim().toUpperCase();
  const taxEditable = Boolean(onSaveTaxInvoice)
    && (canEditTaxInvoice ?? (normalizedOrderStatus !== 'CANCELLED' && normalizedOrderStatus !== 'REFUNDED'));

  const openTaxEditor = () => {
    setTaxRfc(data.taxRfc || '');
    setTaxLegalName(data.taxLegalName || '');
    setTaxCfdiUse(
      SAT_CFDI_USE_CODES.includes(data.taxCfdiUse as TaxCfdiUseCode) ? data.taxCfdiUse : 'G03',
    );
    setTaxPostalCode(data.taxPostalCode || '');
    setTaxRegime(data.taxRegime || '');
    setTaxError('');
    setEditingTax(true);
  };

  const handleSaveTax = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!onSaveTaxInvoice || savingTax) return;
    const normalizedRfc = taxRfc.trim().toUpperCase();
    const normalizedLegalName = taxLegalName.trim();
    const normalizedCfdiUse = taxCfdiUse.trim().toUpperCase() || 'G03';
    const normalizedPostalCode = taxPostalCode.trim();
    const normalizedRegime = taxRegime.trim();

    if (!MEXICO_RFC_REGEX.test(normalizedRfc)) {
      setTaxError(t('pages.orderInvoice.taxRfcInvalid', { defaultValue: 'Enter a valid 12- or 13-character Mexican RFC.' }));
      return;
    }
    if (!normalizedLegalName || normalizedLegalName.length > 200) {
      setTaxError(t('pages.orderInvoice.taxLegalNameRequired', { defaultValue: 'Enter the legal or business name for invoicing.' }));
      return;
    }
    if (!MEXICO_POSTAL_CODE_REGEX.test(normalizedPostalCode)) {
      setTaxError(t('pages.orderInvoice.taxPostalCodeInvalid', { defaultValue: 'Enter a valid 5-digit Mexican postal code.' }));
      return;
    }
    if (normalizedRegime && !MEXICO_TAX_REGIME_REGEX.test(normalizedRegime)) {
      setTaxError(t('pages.orderInvoice.taxRegimeInvalid', { defaultValue: 'Tax regime must be a 3-digit SAT code (e.g. 601).' }));
      return;
    }

    const payload: OrderInvoicePayload = {
      invoiceRequested: true,
      taxRfc: normalizedRfc,
      taxLegalName: normalizedLegalName,
      taxCfdiUse: SAT_CFDI_USE_CODES.includes(normalizedCfdiUse as TaxCfdiUseCode) ? normalizedCfdiUse : 'G03',
      taxPostalCode: normalizedPostalCode,
      taxRegime: normalizedRegime || null,
    };

    setSavingTax(true);
    setTaxError('');
    try {
      const updated = await onSaveTaxInvoice(payload);
      setOrderOverride({
        ...effectiveOrder,
        ...(updated || {}),
        ...payload,
      });
      setEditingTax(false);
      announceAccessibleMessage(
        t('pages.orderInvoice.taxInvoiceSaved', { defaultValue: 'Tax invoice details saved.' }),
        'success',
      );
    } catch (error: unknown) {
      const fallback = t('pages.orderInvoice.taxInvoiceSaveFailed', {
        defaultValue: 'Could not save tax invoice details. Please try again.',
      });
      setTaxError(getApiErrorMessage(error, fallback));
      reportNonBlockingError('OrderInvoiceModal.saveTaxInvoice', error);
    } finally {
      setSavingTax(false);
    }
  };

  const modalTitle = t('pages.orderInvoice.modalTitle', {
    id: data.orderIdentifier,
    defaultValue: 'Invoice / Receipt #{id}',
  });
  const printActionLabel = t('pages.orderInvoice.printAction', {
    defaultValue: 'Print / Save PDF',
  });
  const closeLabel = t('common.close', { defaultValue: 'Close' });
  const statusColor = getOrderStatusColor ? getOrderStatusColor(effectiveOrder.status) : 'default';

  const handlePrint = () => {
    if (onPrint) {
      onPrint();
      return;
    }
    if (typeof window === 'undefined' || typeof window.print !== 'function') {
      announceAccessibleMessage(
        t('pages.orderInvoice.printFallbackBlocked', {
          defaultValue: 'Print dialog could not be opened automatically. Please use your browser print menu (Ctrl/Cmd + P).',
        }),
        'warning',
      );
      return;
    }
    try {
      window.print();
    } catch (error: unknown) {
      reportNonBlockingError('OrderInvoiceModal.windowPrint', error);
      announceAccessibleMessage(
        t('pages.orderInvoice.printFallbackBlocked', {
          defaultValue: 'Print dialog could not be opened automatically. Please use your browser print menu (Ctrl/Cmd + P).',
        }),
        'warning',
      );
    }
  };

  return (
    <ShopModal
      open={open}
      onClose={onClose}
      title={modalTitle}
      width={760}
      rootClassName="order-invoice-modal-root"
      className="profile-mobile-safe-modal order-invoice-modal"
      closeLabel={closeLabel}
      ariaLabel={modalTitle}
      footer={(
        <div className="order-invoice__actions order-invoice__noPrint">
          <ShopButton
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            {closeLabel}
          </ShopButton>
          <ShopButton
            type="primary"
            icon={<ShopIcon path={SI.fileSearch} />}
            data-order-invoice-print="true"
            aria-label={`${printActionLabel}: ${data.orderIdentifier}`}
            title={printActionLabel}
            onClick={handlePrint}
          >
            {printActionLabel}
          </ShopButton>
        </div>
      )}
    >
      <article className="order-invoice" data-order-invoice="true">
        <header className="order-invoice__header">
          <div className="order-invoice__brandBlock">
            <div className="order-invoice__brandRow">
              <span className="order-invoice__brandMark" aria-hidden="true">
                <ShopIcon path={SI.shop} />
              </span>
              <span>{data.brandName}</span>
            </div>
            <span className="order-invoice__siteTitle">{data.siteTitle}</span>
          </div>
          <div className="order-invoice__docBlock">
            <h2 className="order-invoice__docTitle">{data.documentTitle}</h2>
            <span className="order-invoice__orderNo" data-order-invoice-no="true">{data.orderIdentifier}</span>
            <span className="order-invoice__orderDate">{data.createdAtLabel}</span>
            <div className="order-invoice__statusBadge">
              <ShopTag color={statusColor}>{data.statusLabel}</ShopTag>
            </div>
          </div>
        </header>

        <section className="order-invoice__metaGrid">
          <div className="order-invoice__metaCard">
            <h3 className="order-invoice__sectionTitle">
              {t('pages.orderInvoice.billShipTo', { defaultValue: 'Recipient & Shipping' })}
            </h3>
            <dl className="order-invoice__dl">
              {data.recipientName ? (
                <div className="order-invoice__dlRow">
                  <dt>{t('pages.profile.recipient', { defaultValue: 'Recipient' })}</dt>
                  <dd>{data.recipientName}</dd>
                </div>
              ) : null}
              {data.recipientPhone ? (
                <div className="order-invoice__dlRow">
                  <dt>{t('pages.profile.phone', { defaultValue: 'Phone' })}</dt>
                  <dd>{data.recipientPhone}</dd>
                </div>
              ) : null}
              {data.recipientEmail ? (
                <div className="order-invoice__dlRow">
                  <dt>{t('pages.profile.email', { defaultValue: 'Email' })}</dt>
                  <dd>{data.recipientEmail}</dd>
                </div>
              ) : null}
              <div className="order-invoice__dlRow">
                <dt>{t('pages.checkout.address', { defaultValue: 'Shipping address' })}</dt>
                <dd>{data.shippingAddress}</dd>
              </div>
            </dl>
          </div>

          <div className="order-invoice__metaCard">
            <h3 className="order-invoice__sectionTitle">
              {t('pages.orderInvoice.paymentDelivery', { defaultValue: 'Payment & Fulfillment' })}
            </h3>
            <dl className="order-invoice__dl">
              <div className="order-invoice__dlRow">
                <dt>{t('pages.checkout.paymentMethod', { defaultValue: 'Payment method' })}</dt>
                <dd>{data.paymentMethodText}</dd>
              </div>
              {data.paymentStatusLabel ? (
                <div className="order-invoice__dlRow">
                  <dt>{t('pages.checkout.paymentStatus', { defaultValue: 'Payment status' })}</dt>
                  <dd>{data.paymentStatusLabel}</dd>
                </div>
              ) : null}
              {data.transactionId ? (
                <div className="order-invoice__dlRow">
                  <dt>{t('pages.checkout.transactionId', { defaultValue: 'Transaction ID' })}</dt>
                  <dd className="order-invoice__mono" data-order-invoice-txn="true">{data.transactionId}</dd>
                </div>
              ) : null}
              {data.carrierLabel ? (
                <div className="order-invoice__dlRow">
                  <dt>{t('pages.orderTracking.carrier', { defaultValue: 'Carrier' })}</dt>
                  <dd>{data.carrierLabel}</dd>
                </div>
              ) : null}
              <div className="order-invoice__dlRow">
                <dt>{t('pages.orderTracking.trackingNumber', { defaultValue: 'Tracking number' })}</dt>
                <dd className="order-invoice__mono">
                  {data.trackingNumber || t('pages.orderTracking.notShipped', { defaultValue: 'Not shipped yet' })}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {data.customerNote ? (
          <section className="order-invoice__note" data-order-invoice-note="true">
            <span className="order-invoice__noteLabel">
              {t('pages.profile.customerNote', { defaultValue: 'Order Note' })}
            </span>
            <div className="order-invoice__noteBody">{data.customerNote}</div>
          </section>
        ) : null}

        {(data.hasTaxInvoice || taxEditable) ? (
          <section
            className={`order-invoice__taxCard ${data.hasTaxInvoice ? '' : 'order-invoice__noPrint'}`}
            data-order-invoice-tax="true"
          >
            <div className="order-invoice__taxHeader">
              <h3 className="order-invoice__sectionTitle">
                {t('pages.orderInvoice.taxSectionTitle', { defaultValue: 'Mexico SAT / CFDI Tax Invoice' })}
              </h3>
              {taxEditable && !editingTax ? (
                <ShopButton
                  size="small"
                  className="order-invoice__noPrint"
                  data-order-invoice-tax-edit="true"
                  onClick={openTaxEditor}
                >
                  {data.hasTaxInvoice
                    ? t('pages.orderInvoice.editTaxInvoice', { defaultValue: 'Edit CFDI Tax Invoice' })
                    : t('pages.orderInvoice.requestTaxInvoice', { defaultValue: 'Request CFDI Tax Invoice' })}
                </ShopButton>
              ) : null}
            </div>

            {data.hasTaxInvoice && !editingTax ? (
              <dl className="order-invoice__dl order-invoice__taxGrid">
                {data.taxRfc ? (
                  <div className="order-invoice__dlRow">
                    <dt>{t('pages.orderInvoice.taxRfc', { defaultValue: 'RFC' })}</dt>
                    <dd className="order-invoice__mono" data-order-invoice-rfc="true">{data.taxRfc}</dd>
                  </div>
                ) : null}
                {data.taxLegalName ? (
                  <div className="order-invoice__dlRow">
                    <dt>{t('pages.orderInvoice.taxLegalName', { defaultValue: 'Legal / Business Name' })}</dt>
                    <dd>{data.taxLegalName}</dd>
                  </div>
                ) : null}
                {data.taxCfdiUse ? (
                  <div className="order-invoice__dlRow">
                    <dt>{t('pages.orderInvoice.taxCfdiUse', { defaultValue: 'CFDI Use' })}</dt>
                    <dd className="order-invoice__mono">{data.taxCfdiUse}</dd>
                  </div>
                ) : null}
                {data.taxPostalCode ? (
                  <div className="order-invoice__dlRow">
                    <dt>{t('pages.orderInvoice.taxPostalCode', { defaultValue: 'Fiscal Postal Code' })}</dt>
                    <dd className="order-invoice__mono">{data.taxPostalCode}</dd>
                  </div>
                ) : null}
                {data.taxRegime ? (
                  <div className="order-invoice__dlRow">
                    <dt>{t('pages.orderInvoice.taxRegime', { defaultValue: 'Tax Regime' })}</dt>
                    <dd className="order-invoice__mono">{data.taxRegime}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}

            {editingTax && taxEditable ? (
              <form className="order-invoice__taxForm order-invoice__noPrint" onSubmit={handleSaveTax} noValidate>
                <div className="order-invoice__taxFields">
                  <label className="order-invoice__taxField">
                    <span>{t('pages.orderInvoice.taxRfc', { defaultValue: 'RFC' })}</span>
                    <ShopInput
                      value={taxRfc}
                      maxLength={13}
                      required
                      aria-label={t('pages.orderInvoice.taxRfc', { defaultValue: 'RFC' })}
                      placeholder={t('pages.orderInvoice.taxRfcPlaceholder', { defaultValue: 'e.g. XAXX010101000' })}
                      onChange={(event) => setTaxRfc(event.target.value.toUpperCase())}
                    />
                  </label>
                  <label className="order-invoice__taxField">
                    <span>{t('pages.orderInvoice.taxLegalName', { defaultValue: 'Legal / Business Name' })}</span>
                    <ShopInput
                      value={taxLegalName}
                      maxLength={200}
                      required
                      aria-label={t('pages.orderInvoice.taxLegalName', { defaultValue: 'Legal / Business Name' })}
                      placeholder={t('pages.orderInvoice.taxLegalNamePlaceholder', { defaultValue: 'Full legal or company name' })}
                      onChange={(event) => setTaxLegalName(event.target.value)}
                    />
                  </label>
                  <label className="order-invoice__taxField">
                    <span>{t('pages.orderInvoice.taxCfdiUse', { defaultValue: 'CFDI Use' })}</span>
                    <ShopSelect
                      value={taxCfdiUse}
                      options={cfdiOptions}
                      ariaLabel={t('pages.orderInvoice.taxCfdiUse', { defaultValue: 'CFDI Use' })}
                      onChange={(value) => setTaxCfdiUse(String(value || 'G03'))}
                    />
                  </label>
                  <label className="order-invoice__taxField">
                    <span>{t('pages.orderInvoice.taxPostalCode', { defaultValue: 'Fiscal Postal Code' })}</span>
                    <ShopInput
                      value={taxPostalCode}
                      maxLength={5}
                      inputMode="numeric"
                      required
                      aria-label={t('pages.orderInvoice.taxPostalCode', { defaultValue: 'Fiscal Postal Code' })}
                      placeholder={t('pages.orderInvoice.taxPostalCodePlaceholder', { defaultValue: '5-digit postal code (e.g. 06600)' })}
                      onChange={(event) => setTaxPostalCode(event.target.value.replace(/\D/g, '').slice(0, 5))}
                    />
                  </label>
                  <label className="order-invoice__taxField">
                    <span>{t('pages.orderInvoice.taxRegime', { defaultValue: 'Tax Regime' })}</span>
                    <ShopInput
                      value={taxRegime}
                      maxLength={3}
                      inputMode="numeric"
                      aria-label={t('pages.orderInvoice.taxRegime', { defaultValue: 'Tax Regime' })}
                      placeholder={t('pages.orderInvoice.taxRegimePlaceholder', { defaultValue: '3-digit SAT code (optional, e.g. 601)' })}
                      onChange={(event) => setTaxRegime(event.target.value.replace(/\D/g, '').slice(0, 3))}
                    />
                  </label>
                </div>
                {taxError ? (
                  <div className="order-invoice__taxError" role="alert">
                    {taxError}
                  </div>
                ) : null}
                <div className="order-invoice__taxFormActions">
                  <ShopButton
                    size="small"
                    disabled={savingTax}
                    onClick={() => {
                      setEditingTax(false);
                      setTaxError('');
                    }}
                  >
                    {t('common.cancel', { defaultValue: 'Cancel' })}
                  </ShopButton>
                  <ShopButton
                    size="small"
                    type="primary"
                    htmlType="submit"
                    loading={savingTax}
                    data-order-invoice-tax-save="true"
                  >
                    {t('pages.orderInvoice.saveTaxInvoice', { defaultValue: 'Save Tax Details' })}
                  </ShopButton>
                </div>
              </form>
            ) : null}
          </section>
        ) : null}

        <section className="order-invoice__tableWrap" aria-label={t('pages.profile.orderItems', { defaultValue: 'Order items' })}>
          <table className="order-invoice__table">
            <thead>
              <tr>
                <th scope="col">{t('pages.orderInvoice.sku', { defaultValue: 'SKU' })}</th>
                <th scope="col">{t('pages.profile.orderItems', { defaultValue: 'Order items' })}</th>
                <th scope="col" className="order-invoice__numCol">{t('common.quantity', { defaultValue: 'Quantity' })}</th>
                <th scope="col" className="order-invoice__numCol">{t('pages.cart.unitPrice', { defaultValue: 'Unit price' })}</th>
                <th scope="col" className="order-invoice__numCol">{t('pages.orderInvoice.lineTotal', { defaultValue: 'Line total' })}</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.length > 0 ? data.lines.map((line) => (
                <tr key={line.key}>
                  <td className="order-invoice__skuCell">{line.sku}</td>
                  <td>
                    <div className="order-invoice__itemName">{line.name}</div>
                    {line.specs ? <div className="order-invoice__itemSpecs">{line.specs}</div> : null}
                  </td>
                  <td className="order-invoice__numCol">{line.quantity}</td>
                  <td className="order-invoice__numCol"><span className="commerce-money">{formatMoney(line.unitPrice)}</span></td>
                  <td className="order-invoice__numCol"><span className="commerce-money">{formatMoney(line.lineTotal)}</span></td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={5} className="order-invoice__emptyRow">
                    {t('pages.profile.noOrderItems', { defaultValue: 'No order items' })}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="order-invoice__totals" aria-label={t('pages.orderInvoice.grandTotal', { defaultValue: 'Grand total' })}>
          <div className="order-invoice__totalRow">
            <span>{t('common.subtotal', { defaultValue: 'Subtotal' })}</span>
            <span className="commerce-money">{formatMoney(data.subtotalAmount)}</span>
          </div>
          {data.shippingFeeValue !== null ? (
            <div className="order-invoice__totalRow">
              <span>{t('pages.checkout.shippingFee', { defaultValue: 'Shipping' })}</span>
              <span className="commerce-money">
                {data.shippingFeeValue === 0
                  ? `${t('pages.orderInvoice.freeShipping', { defaultValue: 'Free' })} (${formatMoney(0)})`
                  : formatMoney(data.shippingFeeValue)}
              </span>
            </div>
          ) : null}
          {data.hasDiscount ? (
            <div className="order-invoice__totalRow order-invoice__totalRow--discount">
              <span>{data.couponLabel}</span>
              <span className="commerce-money">-{formatMoney(data.discountAmount)}</span>
            </div>
          ) : null}
          <div className="order-invoice__totalRow order-invoice__totalRow--grand">
            <span>{t('pages.orderInvoice.grandTotal', { defaultValue: 'Grand total' })}</span>
            <span className="commerce-money">{formatMoney(data.grandTotal)}</span>
          </div>
        </section>

        <footer className="order-invoice__footer">
          <div className="order-invoice__trustRow">
            {data.returnWindowDays > 0 && <span>{t('pages.orderInvoice.returnWindowBadge', { days: data.returnWindowDays, defaultValue: '{days}-Day Returns' })}</span>}
            <span>{t('footer.guaranteeSupportTitle', { defaultValue: 'Order support' })}</span>
          </div>
          <p className="order-invoice__policyText">{data.policyFooter}</p>
        </footer>
      </article>
    </ShopModal>
  );
};

export default OrderInvoiceModal;
