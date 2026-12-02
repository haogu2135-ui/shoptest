import fs from 'fs';
import path from 'path';
import { auditActionOptions, auditResourceTypeOptions } from './SecurityAuditLogManagement';

jest.mock('../api/admin', () => ({
  adminApi: {},
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

const pageSource = fs.readFileSync(path.join(__dirname, 'SecurityAuditLogManagement.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'SecurityAuditLogManagement.css'), 'utf8');
type LocaleNode = string | number | boolean | null | LocaleNode[] | { [key: string]: LocaleNode };
type LocaleObject = { [key: string]: LocaleNode };

const readLocale = (filename: string): LocaleObject => (
  JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', filename), 'utf8')) as LocaleObject
);

const localeString = (locale: LocaleObject, pathParts: string[]): string => {
  const value = pathParts.reduce<LocaleNode | undefined>((current, part) => {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
    return current[part];
  }, locale);
  return typeof value === 'string' ? value : '';
};

const enLocale = readLocale('en.json');
const esLocale = readLocale('es-admin-pages.json');
const zhLocale = readLocale('zh.json');

describe('SecurityAuditLogManagement i18n labels', () => {
  it('centralizes audit labels in locale files while keeping query option values stable', () => {
    expect(auditActionOptions).toContain('PAYMENT_CALLBACK');
    expect(auditActionOptions).toContain('REFUND_COMPLETE');
    expect(auditActionOptions).toContain('SECKILL_CAMPAIGN_CREATE');
    expect(auditActionOptions).toContain('SECKILL_CAMPAIGN_UPDATE');
    expect(auditActionOptions).toContain('SECKILL_CAMPAIGN_STATUS');
    expect(auditActionOptions).toContain('SECKILL_CAMPAIGN_DELETE');
    expect(auditActionOptions).toContain('PRODUCT_BATCH_STOCK_UPDATE');
    expect(auditActionOptions).toContain('PRODUCT_BATCH_UPDATE');
    expect(auditActionOptions).toContain('ORDER_INTERNAL_NOTE_ADD');
    expect(auditActionOptions).toContain('PRODUCT_INVENTORY_EXPORT');
    expect(auditActionOptions).toContain('ORDER_BATCH_SHIP_CSV');
    expect(auditActionOptions).toContain('ORDER_BATCH_SHIP_TEMPLATE');
    expect(auditActionOptions).toContain('DOCKER_START');
    expect(auditActionOptions).toContain('DOCKER_STOP');
    expect(auditActionOptions).toContain('DOCKER_RESTART');
    expect(auditActionOptions).toContain('LOYALTY_POINTS_ADJUST');
    expect(auditActionOptions).toContain('ABANDONED_CART_REMIND');
    expect(auditActionOptions).toContain('BUG_SCAN');
    expect(auditActionOptions).toContain('EMAIL_DELIVERY_REPLAY');
    expect(auditActionOptions).toContain('EMAIL_DELIVERY_BATCH_REPLAY');
    expect(auditActionOptions).toContain('EMAIL_DELIVERY_PURGE');
    expect(auditActionOptions).toContain('INVENTORY_LEDGER_EXPORT');
    expect(auditActionOptions).toContain('LOYALTY_ACCOUNTS_EXPORT');
    expect(auditActionOptions).toContain('PRODUCT_CATALOG_EXPORT');
    expect(auditActionOptions).toContain('REVIEW_BATCH_STATUS');
    for (const actionKey of [
      'EMAIL_DELIVERY_REPLAY',
      'EMAIL_DELIVERY_BATCH_REPLAY',
      'EMAIL_DELIVERY_PURGE',
      'INVENTORY_LEDGER_EXPORT',
      'LOYALTY_ACCOUNTS_EXPORT',
      'PRODUCT_CATALOG_EXPORT',
      'REVIEW_BATCH_STATUS',
    ]) {
      expect(localeString(enLocale, ['pages', 'auditLogs', 'actionLabels', actionKey])).toBeTruthy();
      expect(localeString(zhLocale, ['pages', 'auditLogs', 'actionLabels', actionKey])).toBeTruthy();
      expect(localeString(esLocale, ['pages', 'auditLogs', 'actionLabels', actionKey])).toBeTruthy();
    }
    expect(auditActionOptions).not.toContain('SECKILL_ACTIVITY_CREATE');
    expect(auditActionOptions).not.toContain('INVENTORY_EXPORT');
    expect(auditResourceTypeOptions).toContain('EMAIL_DELIVERY');
    expect(auditResourceTypeOptions).toContain('INVENTORY');
    expect(auditResourceTypeOptions).toContain('DOCKER_CONTAINER');
    expect(auditResourceTypeOptions).toContain('SECKILL_CAMPAIGN');
    expect(auditResourceTypeOptions).toContain('ADMIN_BUG_REPORT');
    expect(auditResourceTypeOptions).not.toContain('DOCKER');
    expect(auditResourceTypeOptions).not.toContain('SECKILL');
    for (const resourceKey of ['EMAIL_DELIVERY', 'INVENTORY', 'DOCKER_CONTAINER', 'SECKILL_CAMPAIGN', 'ADMIN_BUG_REPORT']) {
      expect(localeString(enLocale, ['pages', 'auditLogs', 'resourceTypeLabels', resourceKey])).toBeTruthy();
      expect(localeString(zhLocale, ['pages', 'auditLogs', 'resourceTypeLabels', resourceKey])).toBeTruthy();
      expect(localeString(esLocale, ['pages', 'auditLogs', 'resourceTypeLabels', resourceKey])).toBeTruthy();
    }
    expect(pageSource).toContain("import { useAdminPermissions } from '../hooks/useAdminPermissions';");
    expect(pageSource).toContain("t('common.permissionsLoadWarning')");
    expect(pageSource).toContain("t('common.retryPermissions')");
    expect(pageSource.match(/showSearch/g)?.length).toBeGreaterThanOrEqual(2);
    expect(pageSource).not.toContain('ShopTextArea');
    expect(pageSource).not.toContain(' - start`');
    expect(pageSource).not.toContain(' - end`');
    expect(pageSource).toContain('className="audit-log-page__analyticsDetails"');
    expect(pageSource).toContain('const [logsResult, summaryResult] = await Promise.allSettled([');
    expect(pageSource).toContain("reportNonBlockingError('SecurityAuditLogManagement.fetchSummary', summaryResult.reason);");

    expect(localeString(zhLocale, ['pages', 'auditLogs', 'actionLabels', 'PAYMENT_CALLBACK'])).toBe('支付回调');
    expect(localeString(esLocale, ['pages', 'auditLogs', 'actionLabels', 'REFUND_COMPLETE'])).toBe('Reembolso completado');
    expect(localeString(zhLocale, ['pages', 'auditLogs', 'resourceTypeLabels', 'PAYMENT'])).toBe('支付');
    expect(localeString(zhLocale, ['pages', 'auditLogs', 'messageLabels', 'Payment created'])).toBe('支付单已创建');
    expect(localeString(enLocale, ['pages', 'auditLogs', 'ops', 'paymentFailures'])).toBe('Payment failures');
    expect(localeString(enLocale, ['pages', 'auditLogs', 'admin', 'purgeSuccess'])).toBe('Purged {count} audit logs');
  });

  it('uses locale lookup helpers instead of page-local dictionaries', () => {
    expect(pageSource).not.toContain('export const auditActionLabels');
    expect(pageSource).not.toContain('export const resourceTypeLabels');
    expect(pageSource).not.toContain('export const auditMessageLabels');
    expect(pageSource).not.toContain('export const auditOpsCopy');
    expect(pageSource).not.toContain('export const auditAdminCopy');
    expect(pageSource).not.toContain('localizedMapValue');
    expect(pageSource).toContain("auditLocaleValue(t, 'actionLabels', value)");
    expect(pageSource).toContain("auditLocaleValue(t, 'resourceTypeLabels', value)");
    expect(pageSource).toContain("auditLocaleValue(t, 'messageLabels', value)");
    expect(pageSource).toContain('defaultValue: value');
  });

  it('does not contain stale hardcoded audit trace or admin-description text', () => {
    expect(pageSource).not.toContain('Full link trace');
    expect(pageSource).not.toContain('Top 10 slow requests');
    expect(pageSource).not.toContain('完整链路追踪');
    expect(pageSource).not.toContain('前 10 个慢请求');
    expect(pageSource).not.toContain('Description: by Admin');
    expect(pageSource).toContain("const messageLabel = useCallback((value?: string) => auditLocaleValue(t, 'messageLabels', value), [t]);");
    expect(pageSource).toContain('<span>{messageLabel(value)}</span>');
  });
});

describe('SecurityAuditLogManagement mobile filter layout guards', () => {
  it('keeps the mobile filter card out of the sticky admin header stack', () => {
    const f3517Css = cssSource.slice(cssSource.indexOf('/* F3517'));

    expect(pageSource).toContain('className="audit-log-page__toolbar"');
    expect(f3517Css).toMatch(/\.audit-log-page__toolbar\s*\{[\s\S]*?position:\s*static\s*!important;/);
    expect(f3517Css).toMatch(/\.audit-log-page__toolbar\s*\{[\s\S]*?top:\s*auto\s*!important;/);
    expect(f3517Css).toMatch(/\.audit-log-page__toolbar\s*\{[\s\S]*?z-index:\s*auto\s*!important;/);
    expect(f3517Css).not.toMatch(/position:\s*sticky/);
    expect(f3517Css).not.toMatch(/top:\s*(?:58|64)px/);
  });

  it('keeps the audit date range on ShopRangePicker without ant DatePicker', () => {
    expect(pageSource).toContain('<ShopRangePicker');
    expect(pageSource).toContain('showTime');
    expect(pageSource).toContain('ShopRangeValue');
    expect(pageSource).not.toMatch(/<RangePicker\b/);
    expect(pageSource).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(pageSource).not.toContain('getPopupContainer={() => document.body}');
    expect(cssSource).toMatch(/\.audit-log-page :where\(input, textarea, \.ant-input, \.ant-picker-input > input, \.ant-input-number-input\)\s*\{[\s\S]*?font-size:\s*16px\s*!important/);
    expect(cssSource).not.toMatch(/\.audit-log-page \.ant-picker-input > input\s*\{[\s\S]{0,80}?font-size:\s*(?:1[0-5]|[0-9])px/);
  });

  it('wires actor Enter-to-search, safe date formatting, and localized IP column header', () => {
    expect(pageSource).toContain("import { formatSafeDateTime } from '../utils/dateFormat';");
    expect(pageSource).toContain('onPressEnter={() => { void fetchLogs(); }}');
    expect(pageSource).toContain("formatSafeDateTime(value, dateLocale, t('pages.auditLogs.invalidDate'))");
    expect(pageSource).not.toContain('new Date(value).toLocaleString(dateLocale)');
    expect(pageSource).toContain("title: t('pages.auditLogs.ipLabel')");
    expect(pageSource).not.toContain("title: 'IP'");
  });

  it('latches exportLogs and purgeOldLogs with ref locks + mountedRef and uses downloadBlob + readExportTruncatedMeta', () => {
    expect(pageSource).toContain('const exportingLockRef = useRef(false);');
    expect(pageSource).toContain('const purgingLockRef = useRef(false);');
    expect(pageSource).toContain('if (!mountedRef.current || exportingLockRef.current) return;');
    expect(pageSource).toContain('if (!mountedRef.current || purgingLockRef.current) return;');
    expect(pageSource).toContain("import { downloadBlob, readExportTruncatedMeta } from '../utils/adminDownload';");
    expect(pageSource).toContain("downloadBlob(blob, 'security-audit-logs.csv');");
    expect(pageSource).toContain('const exportMeta = readExportTruncatedMeta(res);');
    expect(pageSource).not.toContain("res.headers?.['x-export-truncated']");
    expect(pageSource).not.toContain('URL.createObjectURL');
  });
});
