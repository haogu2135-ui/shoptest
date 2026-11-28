import fs from 'fs';
import path from 'path';
import en from './en.json';
import esStorefront from './es.json';
import esAdminPages from './es-admin-pages.json';
import zh from './zh.json';

const flattenLocale = (
  source: unknown,
  prefix = '',
  output: Record<string, string> = {},
): Record<string, string> => {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return output;
  for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flattenLocale(value, fullKey, output);
    } else {
      output[fullKey] = String(value);
    }
  }
  return output;
};

const extractPlaceholders = (text: string): string[] =>
  Array.from(new Set(text.match(/\{[a-zA-Z0-9_]+\}/g) || [])).sort();

const flatEn = flattenLocale(en);
const flatZh = flattenLocale(zh);
const flatEsStorefront = flattenLocale(esStorefront);
const flatEsMerged: Record<string, string> = {
  ...flatEsStorefront,
  ...flattenLocale(esAdminPages),
};

describe('locale parity & storefront key completeness', () => {
  it('maintains 100% bidirectional leaf-key parity across en, zh, and es (+admin)', () => {
    const enKeys = Object.keys(flatEn).sort();
    const zhKeys = Object.keys(flatZh).sort();
    const esKeys = Object.keys(flatEsMerged).sort();

    expect(zhKeys).toEqual(enKeys);
    expect(esKeys).toEqual(enKeys);
  });

  it('maintains identical interpolation placeholder sets across en, zh, and es', () => {
    const mismatches: Array<{ key: string; lang: string; en: string[]; actual: string[] }> = [];

    for (const key of Object.keys(flatEn)) {
      const expected = extractPlaceholders(flatEn[key]);
      const zhActual = extractPlaceholders(flatZh[key] || '');
      const esActual = extractPlaceholders(flatEsMerged[key] || '');

      if (expected.join(',') !== zhActual.join(',')) {
        mismatches.push({ key, lang: 'zh', en: expected, actual: zhActual });
      }
      if (expected.join(',') !== esActual.join(',')) {
        mismatches.push({ key, lang: 'es', en: expected, actual: esActual });
      }
    }

    expect(mismatches).toEqual([]);
  });

  it('ships all critical storefront keys directly in en.json, zh.json, and storefront es.json', () => {
    const storefrontRequiredKeys = [
      'common.clear',
      'common.retry',
      'common.loadFailed',
      'common.loadFailedRetry',
      'common.prev',
      'common.next',
      'pages.addOnAssistant.loadFailed',
      'pages.browsingHistory.assistantSubtitleStale',
      'pages.browsingHistory.emptyLoadFailed',
      'pages.cart.orderSummary',
      'pages.orderTracking.returnReasonMinLengthHint',
      'pages.orderTracking.returnTrackingFormatHint',
      'pages.adminOrders.orderLabel',
      'pages.adminOrders.createdAt',
      'pages.adminOrders.logisticsTracking',
      'pages.adminOrders.noTrackingNumber',
      'pages.adminOrders.track',
      'pages.adminOrders.tracking',
      'pages.adminCoupons.minimumSpend',
      'pages.adminCoupons.reductionAmount',
      'pages.adminReviews.reply',
    ];

    for (const key of storefrontRequiredKeys) {
      expect(flatEn[key]).toBeTruthy();
      expect(flatZh[key]).toBeTruthy();
      expect(flatEsStorefront[key]).toBeTruthy();
    }

    expect(extractPlaceholders(flatEn['pages.orderTracking.returnReasonMinLengthHint'])).toEqual(['{min}']);
    expect(extractPlaceholders(flatZh['pages.orderTracking.returnReasonMinLengthHint'])).toEqual(['{min}']);
    expect(extractPlaceholders(flatEsStorefront['pages.orderTracking.returnReasonMinLengthHint'])).toEqual(['{min}']);
    expect(extractPlaceholders(flatEn['pages.orderTracking.returnTrackingFormatHint'])).toEqual(['{min}']);
    expect(extractPlaceholders(flatZh['pages.orderTracking.returnTrackingFormatHint'])).toEqual(['{min}']);
    expect(extractPlaceholders(flatEsStorefront['pages.orderTracking.returnTrackingFormatHint'])).toEqual(['{min}']);
  });

  it('includes admin question empty state and system monitor status keys in all locales', () => {
    const adminRequiredKeys = [
      'pages.adminQuestions.empty',
      'pages.systemMonitor.degraded',
      'pages.systemMonitor.down',
      'pages.systemMonitor.notReady',
      'pages.systemMonitor.refresh',
    ];

    for (const key of adminRequiredKeys) {
      expect(flatEn[key]).toBeTruthy();
      expect(flatZh[key]).toBeTruthy();
      expect(flatEsMerged[key]).toBeTruthy();
    }
  });

  it('has zero missing static t() keys across all production source files and zero storefront keys trapped in es-admin-pages.json', () => {
    const srcRoot = path.resolve(__dirname, '..');
    const collectProductionTsFiles = (directory: string, files: string[] = []): string[] => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'node_modules' || entry.name === 'build' || entry.name === 'coverage') continue;
          collectProductionTsFiles(fullPath, files);
        } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name) && !entry.name.endsWith('.d.ts')) {
          files.push(fullPath);
        }
      }
      return files;
    };

    const isAdminOnlySource = (relativePath: string) => (
      /(?:AdminLayout|AdminDashboard|Management|SystemMonitor|ConfigCenter|TrafficControl|ProductRichDetailEditor)(?:\.[^/]+)?\.(?:ts|tsx)$/.test(relativePath)
      || /^pages\/admin\//.test(relativePath)
    );

    const staticTranslatePattern = /\b(?:t|translateForLanguage)\s*\(\s*(?:language\s*,\s*)?['"]([a-zA-Z0-9_]+\.[a-zA-Z0-9_.-]+)['"]/g;
    const missingKeys: string[] = [];
    const storefrontKeysMissingFromBaseEs: string[] = [];

    for (const filePath of collectProductionTsFiles(srcRoot)) {
      const relativePath = path.relative(srcRoot, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');
      const adminOnly = isAdminOnlySource(relativePath);
      staticTranslatePattern.lastIndex = 0;

      let match: RegExpExecArray | null;
      while ((match = staticTranslatePattern.exec(source)) !== null) {
        const key = match[1];
        if (!(key in flatEn) || !(key in flatZh) || !(key in flatEsMerged)) {
          missingKeys.push(`${relativePath}: ${key}`);
          continue;
        }
        // App.tsx uses adminLayout.dashboard exclusively inside AdminRouteBoundary for /admin/*.
        const isAdminBoundaryKey = relativePath === 'App.tsx' && key === 'adminLayout.dashboard';
        if (!adminOnly && !isAdminBoundaryKey && !(key in flatEsStorefront)) {
          storefrontKeysMissingFromBaseEs.push(`${relativePath}: ${key}`);
        }
      }
    }

    expect(Array.from(new Set(missingKeys)).sort()).toEqual([]);
    expect(Array.from(new Set(storefrontKeysMissingFromBaseEs)).sort()).toEqual([]);
  });
});
