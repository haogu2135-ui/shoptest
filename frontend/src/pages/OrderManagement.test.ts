import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'OrderManagement.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'OrderManagement.css'), 'utf8');

describe('OrderManagement modal evidence guards', () => {
  it('loads order detail items through typed admin API data instead of legacy itemsJson parsing', () => {
    expect(pageSource).not.toContain('itemsJson');
    expect(pageSource).not.toMatch(/JSON\.parse\s*\(/);
    expect(pageSource).toContain('const [orderItems, setOrderItems] = useState<OrderItem[]>([]);');
    expect(pageSource).toContain('const itemsRes = await adminApi.getOrderItems(order.id, { signal: abortController.signal });');
    expect(pageSource).toContain('setOrderItems(itemsRes.data);');
    expect(pageSource).toContain('dataSource={orderItems}');
  });

  it('keeps order admin error handling typed without broad any usage', () => {
    expect(pageSource).toContain('} catch (error: unknown) {');
    expect(pageSource).toContain('} catch (err: unknown) {');
    expect(pageSource).toContain('render: (_: unknown, record: Order)');
    expect(pageSource).toContain('render: (_: unknown, payment: AdminPayment)');
    expect(pageSource).toContain('render: (_: unknown, item: OrderItem)');
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('catch (error: any)');
    expect(pageSource).not.toContain('catch (err: any)');
    expect(pageSource).not.toContain('render: (_: any');
  });

  it('keeps fulfillment carrier dropdowns on a scoped modal-safe popup layer', () => {
    expect(pageSource).toContain('ShopSelect');
    expect(pageSource).toContain('showSearch');
    expect(pageSource).toContain('className="order-management-page__carrierSelect"');
    expect(pageSource).toContain('className="order-management-page__carrierSelect order-management-page__batchCarrierSelect"');
    expect(pageSource.match(/popupClassName="shop-mobile-popup-layer order-management-page__carrierPopup"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(pageSource).not.toMatch(/<Select\b/);
  });

  it('labels refund/detail modal table cells for compact evidence cards', () => {
    expect(pageSource).toContain("Record<'data-label', string>");
    expect(pageSource).toContain("'data-label': label");
    expect(pageSource.match(/className="order-management-page__modalEvidenceSection"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(pageSource.match(/className="order-management-page__modalEvidenceTable"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(pageSource.match(/onCell: \(\) => evidenceCell\(/g)?.length).toBeGreaterThanOrEqual(16);
    expect(pageSource).toContain("onCell: () => evidenceCell(t('pages.adminOrders.paymentMethod'))");
    expect(pageSource).toContain("onCell: () => evidenceCell(t('pages.adminOrders.refundReference'))");
    expect(pageSource).toContain("onCell: () => evidenceCell(t('pages.adminOrders.transactionId'))");
    expect(pageSource).toContain("onCell: () => evidenceCell(t('pages.adminOrders.providerReference'))");
    expect(pageSource).toContain("onCell: () => evidenceCell(t('common.actions'))");
    expect(pageSource).toContain("onCell: () => evidenceCell(t('pages.adminOrders.createdAt'))");
    expect(pageSource).toContain("onCell: () => evidenceCell(t('common.subtotal'))");
  });

  it('localizes the customer user id prefix', () => {
    expect(pageSource).toContain("{t('common.id')} {order.userId}");
    expect(pageSource).not.toContain('>ID {order.userId}<');
  });

  it('stacks modal evidence tables inside their modal container width', () => {
    const f3536Start = cssSource.indexOf('/* F3536');
    const f3536Css = cssSource.slice(f3536Start);

    expect(f3536Start).toBeGreaterThanOrEqual(0);
    expect(cssSource).toMatch(/\.order-management-page__modalEvidenceSection\s*\{[\s\S]*?container-name:\s*order-modal-evidence;[\s\S]*?container-type:\s*inline-size;/);
    expect(f3536Css).toMatch(/@container order-modal-evidence \(max-width:\s*820px\)\s*\{/);
    expect(f3536Css).toMatch(/\.order-management-page__modalEvidenceTable \.ant-table-thead\s*\{[\s\S]*?display:\s*none;/);
    expect(f3536Css).toMatch(/\.order-management-page__modalEvidenceTable \.ant-table-tbody > tr\s*\{[\s\S]*?display:\s*grid;[\s\S]*?border:\s*1px solid #dfe9e4;[\s\S]*?border-radius:\s*12px;/);
    expect(f3536Css).toMatch(/\.order-management-page__modalEvidenceTable \.ant-table-tbody > tr > td\s*\{[\s\S]*?grid-template-columns:\s*minmax\(108px,\s*34%\) minmax\(0,\s*1fr\);[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?overflow-wrap:\s*anywhere;/);
    expect(f3536Css).toMatch(/\.order-management-page__modalEvidenceTable \.ant-table-tbody > tr > td::before\s*\{[\s\S]*?content:\s*attr\(data-label\);/);
    expect(f3536Css).toMatch(/@container order-modal-evidence \(max-width:\s*430px\)\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  });

  it('raises carrier dropdowns above shipping and batch modal chrome on narrow viewports', () => {
    const f3537Start = cssSource.indexOf('/* F3537');
    const f3537Css = cssSource.slice(f3537Start);

    expect(f3537Start).toBeGreaterThanOrEqual(0);
    expect(cssSource).toMatch(/\.order-management-page__carrierSelect\s*\{[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;/);
    expect(f3537Css).toMatch(/@media \(max-width:\s*900px\),\s*\(max-height:\s*640px\)\s*\{/);
    expect(f3537Css).toMatch(/\.order-management-page__shippingModal \.order-management-page__carrierSelect,[\s\S]*?\.order-management-page__batchShipModal \.order-management-page__carrierSelect\s*\{[\s\S]*?width:\s*100%\s*!important;[\s\S]*?min-width:\s*0\s*!important;[\s\S]*?max-width:\s*100%\s*!important;/);
    expect(f3537Css).toMatch(/body \.order-management-page__carrierPopup\.shop-mobile-popup-layer\.ant-select-dropdown\s*\{[\s\S]*?z-index:\s*12000\s*!important;[\s\S]*?left:\s*max\(8px,\s*env\(safe-area-inset-left,\s*0px\)\)\s*!important;[\s\S]*?right:\s*max\(8px,\s*env\(safe-area-inset-right,\s*0px\)\)\s*!important;/);
    expect(f3537Css).toMatch(/body \.order-management-page__carrierPopup\.shop-mobile-popup-layer\.ant-select-dropdown\s*\{[\s\S]*?max-width:\s*calc\(100vw - 16px\)\s*!important;[\s\S]*?max-height:\s*min\(300px,\s*calc\(100dvh - 24px - env\(safe-area-inset-top,\s*0px\) - env\(safe-area-inset-bottom,\s*0px\)\)\)\s*!important;[\s\S]*?pointer-events:\s*auto\s*!important;/);
    expect(f3537Css).toMatch(/body \.order-management-page__carrierPopup\.shop-mobile-popup-layer\.ant-select-dropdown \.ant-select-item-option-content\s*\{[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?overflow-wrap:\s*anywhere\s*!important;[\s\S]*?word-break:\s*break-word\s*!important;/);
  });

  it('requires refund reason confirmation and offers reason presets before issuing refunds', () => {
    const pageSource = require('fs').readFileSync(require('path').resolve(__dirname, 'OrderManagement.tsx'), 'utf8');
    expect(pageSource).toContain('REFUND_REASON_PRESET_KEYS');
    expect(pageSource).toContain('const [refundConfirmed, setRefundConfirmed] = useState(false);');
    expect(pageSource).toContain("t('pages.adminOrders.refundConfirmAcknowledge'");
    expect(pageSource).toContain("t('pages.adminOrders.refundConfirmRequired')");
    expect(pageSource).toContain('!refundReason.trim() || !refundConfirmed');
    expect(pageSource).toContain('order-management-page__refundReasonPresets');
  });

  it('keeps refund reason presets inside narrow modal widths', () => {
    expect(cssSource).toMatch(/\.order-management-page__refundReasonPresets\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/);
    expect(cssSource).toMatch(/\.order-management-page__refundReasonPresets > \.shop-space\s*\{[\s\S]*?display:\s*flex;[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/);
    expect(cssSource).toMatch(/\.order-management-page__refundReasonPresets > \.shop-space > \.shop-space__item\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/);
    expect(cssSource).toMatch(/\.order-management-page__refundReasonPresets \.ant-btn\s*\{[\s\S]*?min-width:\s*0;[\s\S]*?width:\s*100%;/);
  });


  it('prioritizes after-sales queues and exposes one-click next-action CTAs', () => {
    const pageSource = require('fs').readFileSync(require('path').resolve(__dirname, 'OrderManagement.tsx'), 'utf8');
    expect(pageSource).toContain('const displayOrders = prioritizeAfterSalesQueue');
    expect(pageSource).toContain('AFTER_SALES_STATUS_PRIORITY');
    expect(pageSource).toContain('runPrimaryNextAction');
    expect(pageSource).toContain('order-management-page__afterSalesBreakdown');
    expect(pageSource).toContain("t('pages.adminOrders.afterSalesQueuePriorityHint')");
    expect(pageSource).toContain("t('pages.adminOrders.nextActionRefundCta')");
    expect(pageSource).toContain('dataSource={displayOrders}');
  });

  it('formats payment methods consistently, keeps pre-shipment restock enforced, allows toggling restock on completed/return refunds, and exposes optional return rejection reason', () => {
    expect(pageSource).toContain("const REFUND_RESTOCK_REQUIRED_STATUSES = new Set(['PENDING_PAYMENT', 'PENDING_SHIPMENT']);");
    expect(pageSource).toContain("const isRefundRestockBlocked = (status?: string) => normalizeStatusCode(status) === 'CANCELLED';");
    expect(pageSource).toContain('shouldDefaultRefundRestock');
    expect(pageSource).toContain('disabled={refundRestockBlocked || refundRestockRequired || orderActionDisabled}');
    expect(pageSource).toContain('allowRejectionReason');
    expect(pageSource).toContain('rejectionReason: trimmedRejectionReason');
    expect(pageSource).toContain("order.paymentMethod ? paymentMethodLabel(order.paymentMethod, t) : '-'");
    expect(pageSource).toContain("render: (v: string) => (v ? paymentMethodLabel(v, t) : '-')");
    expect(pageSource).toContain("render: (channel: string) => (channel ? paymentMethodLabel(channel, t) : '-')");
  });

  it('displays customerNote in order detail modal and address column', () => {
    expect(pageSource).toContain('detailOrder?.customerNote?.trim()');
    expect(pageSource).toContain('order-management-page__customerNoteCard');
    expect(pageSource).toContain("t('pages.adminOrders.customerNote')");
    expect(pageSource).toContain('order-management-page__addressNote');
    expect(cssSource).toContain('.order-management-page__customerNoteCard');
  });

  it('clears status filter, resets transition select, guards refund payment reads, and sizes desktop table/summary cleanly', () => {
    expect(pageSource).toContain('onChange={(value) => handleStatusFilterChange(value || undefined)}');
    expect(pageSource).toMatch(/className="order-management-page__transitionSelect"[\s\S]{0,120}|value=\{undefined\}\s+className="order-management-page__transitionSelect"/);
    expect(pageSource).toContain('const refundPaymentSeqRef = useRef(0);');
    expect(pageSource).toContain('const refundPaymentAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('adminApi.getOrderPayments(order.id, { signal: abortController.signal })');
    expect(pageSource).toContain('scroll={{ x: 1740 }}');
    expect(cssSource).toContain('grid-template-columns: repeat(5, minmax(0, 1fr));');
  });

  it('wires lazy OrderInvoiceModal alongside thermal shipping label print inside the admin order detail modal', () => {
    expect(pageSource).toContain('webpackChunkName: "order-invoice-modal"');
    expect(pageSource).toContain('data-admin-order-print-invoice="true"');
    expect(pageSource).toContain('data-admin-order-print-label="true"');
    expect(pageSource).toContain('<LazyOrderInvoiceModal');
    expect(pageSource).toContain('payments={orderPayments}');
    expect(pageSource).toContain('setInvoiceModalOpen(false)');
  });

  it('resets manualRefundReference on refund modal open, uses returnRefunding fallback metric, and routes RETURNED transitions through openRefundModal', () => {
    const openRefundStart = pageSource.indexOf('const openRefundModal = async (order: Order) => {');
    const openRefundEnd = pageSource.indexOf('const closeRefundModal = () => {', openRefundStart);
    const openRefundSource = pageSource.slice(openRefundStart, openRefundEnd);

    expect(openRefundStart).toBeGreaterThan(-1);
    expect(openRefundEnd).toBeGreaterThan(openRefundStart);
    expect(openRefundSource).toContain("setManualRefundReference('');");

    expect(pageSource).toContain('value: orderSummary.REFUNDING ?? orderFallbackMetrics.returnRefunding,');
    expect(pageSource).not.toContain('value: orderSummary.REFUNDING ?? 0,');

    const transitionSelectStart = pageSource.indexOf('className="order-management-page__transitionSelect"');
    const transitionSelectEnd = pageSource.indexOf('options={allowedTransitions.map', transitionSelectStart);
    const transitionSelectSource = pageSource.slice(transitionSelectStart, transitionSelectEnd);

    expect(transitionSelectStart).toBeGreaterThan(-1);
    expect(transitionSelectEnd).toBeGreaterThan(transitionSelectStart);
    expect(transitionSelectSource).toContain("if (val === 'RETURNED' && canRefundOrder(record)) {");
    expect(transitionSelectSource).toContain('void openRefundModal(record);');
  });

  it('hides empty return tracking, deadline, and reason rows on non-return orders in profileOrderDetailModal', () => {
    const profileOrderDetailSource = fs.readFileSync(path.join(__dirname, 'profileOrderDetailModal.tsx'), 'utf8');

    expect(profileOrderDetailSource).toContain('{selectedOrder.returnTrackingNumber ? (');
    expect(profileOrderDetailSource).toContain('{selectedOrder.returnDeadline ? (');
    expect(profileOrderDetailSource).toContain('{selectedOrder.returnReason ? (');
    expect(profileOrderDetailSource).not.toContain("{selectedOrder.returnTrackingNumber || '-'}");
    expect(profileOrderDetailSource).not.toContain("{selectedOrder.returnReason || '-'}");
    expect(profileOrderDetailSource).not.toContain("selectedOrder.returnDeadline ? new Date(selectedOrder.returnDeadline).toLocaleString(dateLocale) : '-'");
  });

  it('triggers shipping label printing from the parent window without injecting inline script tags', () => {
    expect(pageSource).not.toContain('<script>');
    expect(pageSource).not.toContain('window.onload');
    expect(pageSource).toContain('printWindow.focus();');
    expect(pageSource).toContain('printWindow.print();');
  });

  it('displays return evidence photos with preview, CFDI/RFC tax invoice details, and optional partial refund amount with cumulative refundedAmount', () => {
    expect(pageSource).toContain('parseReturnImageUrls');
    expect(pageSource).toContain('hasTaxInvoiceDetails');
    expect(pageSource).toContain("t('pages.adminOrders.returnEvidencePhotos')");
    expect(pageSource).toContain("t('pages.adminOrders.taxInvoiceDetails')");
    expect(pageSource).toContain("t('pages.orderInvoice.taxRfc')");
    expect(pageSource).toContain("t('pages.orderInvoice.taxLegalName')");
    expect(pageSource).toContain("t('pages.orderInvoice.taxCfdiUse')");
    expect(pageSource).toContain("t('pages.orderInvoice.taxPostalCode')");
    expect(pageSource).toContain("t('pages.orderInvoice.taxRegime')");
    expect(pageSource).toContain("t('pages.adminOrders.partialRefundAmount')");
    expect(pageSource).toContain("t('pages.adminOrders.refundedAmount')");
    expect(pageSource).toContain('order-management-page__returnPhotoModal');
  });

  it('uses ReturnEvidenceImage inside the return photo preview modal and wires bulk ship CSV templates, severity toasts, and re-apply guards', () => {
    expect(pageSource).toContain('adminApi.downloadBatchShipTemplate(includePending)');
    expect(pageSource).toContain("t('pages.adminOrders.csvShipDownloadBlank')");
    expect(pageSource).toContain("t('pages.adminOrders.csvShipDownloadPending')");
    expect(pageSource).toContain("t('pages.adminOrders.csvShipAllFailed'");
    expect(pageSource).toContain("t('pages.adminOrders.csvShipPartialWarning'");
    expect(pageSource).toContain("t('pages.adminOrders.csvShipAlreadyApplied')");
    expect(pageSource).toContain('Array.isArray(csvShipResult.rowErrors)');
    expect(pageSource).toContain('setPreviewReturnPhoto({ src: imageUrl, alt: photoAlt })');
    expect(pageSource).toContain('imgClassName="order-management-page__returnPhotoPreviewImg"');
  });

  it('latches order status/note/export mutations with synchronous refs and uses downloadBlob + readExportTruncatedMeta', () => {
    expect(pageSource).toContain('const statusUpdatingLockRef = useRef<Set<number>>(new Set());');
    expect(pageSource).toContain('const addingNoteLockRef = useRef(false);');
    expect(pageSource).toContain('const exportingLockRef = useRef(false);');
    expect(pageSource).toContain("import { downloadBlob, readExportTruncatedMeta } from '../utils/adminDownload';");
    expect(pageSource).toContain('downloadBlob(blob, `orders${suffix ? \'-\' + suffix : \'\'}.csv`);');
    expect(pageSource).toContain('const exportMeta = readExportTruncatedMeta(res);');
    expect(pageSource).not.toContain("res.headers?.['x-export-truncated']");
  });

});
