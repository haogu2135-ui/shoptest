import en from './locales/en.json';
import esStorefront from './locales/es.json';
import esAdminPages from './locales/es-admin-pages.json';
import zh from './locales/zh.json';
import { syncDocumentLocale, translateForLanguage } from './i18n';
import fs from 'fs';
import path from 'path';

// Commercial shell ships storefront Spanish; admin namespaces are deferred and merged for parity checks.
type LocaleTree = typeof en;
const es = {
  ...esStorefront,
  adminLayout: esAdminPages.adminLayout,
  pages: {
    ...esStorefront.pages,
    ...esAdminPages.pages,
  },
} as LocaleTree;

const flattenKeys = (source: unknown, prefix = ''): string[] => {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return [];

  return Object.entries(source).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? flattenKeys(value, path)
      : [path];
  });
};

const flattenStrings = (source: unknown): string[] => {
  if (typeof source === 'string') return [source];
  if (!source || typeof source !== 'object' || Array.isArray(source)) return [];
  return Object.values(source).flatMap(flattenStrings);
};

const readFrontendSourceFiles = (directory: string): string[] => {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'build' || entry.name === 'coverage') {
        return [];
      }
      return readFrontendSourceFiles(fullPath);
    }
    // Exclude tests so forbidden-key fixtures in this suite cannot self-match.
    if (/\.(test|spec)\.(tsx?|jsx?)$/.test(entry.name)) {
      return [];
    }
    return /\.(tsx?|jsx?)$/.test(entry.name) ? [fs.readFileSync(fullPath, 'utf8')] : [];
  });
};

describe('locale coverage', () => {
  it('keeps admin payment and return operations copy complete in every language', () => {
    const enKeys = Object.keys(en.pages.adminDashboard.paymentReturnOps).sort();

    expect(Object.keys(es.pages.adminDashboard.paymentReturnOps).sort()).toEqual(enKeys);
    expect(Object.keys(zh.pages.adminDashboard.paymentReturnOps).sort()).toEqual(enKeys);
  });

  it('keeps translated locale files aligned with the English key structure', () => {
    const englishKeys = flattenKeys(en).sort();

    [
      ['es', es],
      ['zh', zh],
    ].forEach(([language, locale]) => {
      const translatedKeys = new Set(flattenKeys(locale).sort());
      const missingKeys = englishKeys.filter((key) => !translatedKeys.has(key));

      expect({ language, missingKeys }).toEqual({ language, missingKeys: [] });
    });
  });

  it('keeps Spanish copy free of mojibake and accidental operational text', () => {
    const spanishCopy = flattenStrings(es).join('\n');

    expect(spanishCopy).not.toMatch(/[铆贸帽�]/);
    expect(spanishCopy).not.toContain('公 益 token');
    expect(spanishCopy).not.toContain('公益token');
    expect(spanishCopy).not.toContain('t.me/');
    expect(spanishCopy).not.toContain('通 知 群');
    expect(spanishCopy).not.toContain('通知群');
    expect(spanishCopy).not.toMatch(/\b[Mm]etodos\b/);
  });

  it('keeps known Spanish locale values translated instead of English fallbacks', () => {
    expect(es.pages.productList.materialNylon).toBe('Nailon');
    expect(es.pages.registryAdmin.host).toBe('Servidor');
    expect(es.pages.bugAdmin.totalBugs).toBe('{count} errores');
  });

  it('keeps English customer and operator copy free of internal QA labels', () => {
    const englishCopy = flattenStrings(en).join('\n');

    expect(englishCopy).not.toMatch(/\bQA\b/i);
    expect(en.pages.checkout.readinessEyebrow).not.toMatch(/\bQA\b/i);
  });

  it('keeps English phone placeholders free of Chinese punctuation or copy', () => {
    expect(en.pages.auth.phonePlaceholder).toBe('+52 55 1234 5678');
    expect(en.pages.auth.phonePlaceholder).not.toMatch(/[（）\u3400-\u9fff]/);
  });

  it('keeps Chinese phone placeholders localized instead of pure number examples', () => {
    expect(zh.pages.auth.phonePlaceholder).toContain('手机号示例');
    expect(zh.pages.auth.phonePlaceholder).toMatch(/[\u3400-\u9fff]/);
  });

  it('replaces parameter names and values literally', () => {
    expect(translateForLanguage('en', 'missing.dynamicParamKey', {
      defaultValue: '{a.b} {aXb} {amount}',
      'a.b': 'exact',
      aXb: 'separate',
      amount: '$20 & $30',
    })).toBe('exact separate $20 & $30');
  });

  it('does not reintroduce stale namespace-style translation keys', () => {
    const source = readFrontendSourceFiles(path.join(__dirname)).join('\n');

    [
      'adminCoupons:singleUse',
      'adminCoupons:batchGenerate',
      'adminCoupons:discountPercentage',
      'adminOrders:actions.reviewReturnRequest',
      'checkout:form.saveAddressLabel',
      'checkout:orderSummary.totalPayable',
    ].forEach((staleKey) => {
      expect(source).not.toContain(staleKey);
    });
    expect(fs.existsSync(path.join(__dirname, 'pages', 'CreateCouponModal.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(__dirname, 'pages', 'OrderDetailPage.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(__dirname, 'components', 'CustomerInfoSection.tsx'))).toBe(false);
  });

  it('syncs html[lang] and og:locale metadata across supported languages', () => {
    syncDocumentLocale('es');
    expect(document.documentElement.lang).toBe('es-MX');
    expect(document.head.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('es_MX');

    syncDocumentLocale('en');
    expect(document.documentElement.lang).toBe('en-US');
    expect(document.head.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('en_US');

    syncDocumentLocale('zh');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(document.head.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('zh_CN');
  });

  it('keeps public crawl metadata covering /seckill and manifest icon purposes split cleanly', () => {
    const publicDir = path.resolve(__dirname, '..', 'public');
    const robots = fs.readFileSync(path.join(publicDir, 'robots.txt'), 'utf8');
    const sitemap = fs.readFileSync(path.join(publicDir, 'sitemap.xml'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'manifest.json'), 'utf8')) as {
      icons: Array<{ src: string; purpose?: string }>;
    };

    expect(robots).toContain('Allow: /seckill');
    expect(sitemap).toContain('<loc>https://petsanything.com/seckill</loc>');
    expect(manifest.icons.some((icon) => icon.purpose === 'any maskable')).toBe(false);
    expect(manifest.icons.some((icon) => icon.src === 'logo192.png' && icon.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((icon) => icon.src === 'logo192.png' && icon.purpose === 'maskable')).toBe(true);
    expect(manifest.icons.some((icon) => icon.src === 'logo512.png' && icon.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((icon) => icon.src === 'logo512.png' && icon.purpose === 'maskable')).toBe(true);
  });

  it('preserves deferred Spanish admin translations when English fallback pack loads later', async () => {
    jest.resetModules();
    const freshI18n = await import('./i18n');

    await freshI18n.ensureAdminSpanishPack();
    expect(freshI18n.translateForLanguage('es', 'adminLayout.dashboard')).toBe(esAdminPages.adminLayout.dashboard);
    expect(freshI18n.translateForLanguage('es', 'pages.registryAdmin.host')).toBe(esAdminPages.pages.registryAdmin.host);

    await freshI18n.ensureLanguagePack('en');
    expect(freshI18n.translateForLanguage('es', 'adminLayout.dashboard')).toBe(esAdminPages.adminLayout.dashboard);
    expect(freshI18n.translateForLanguage('es', 'pages.registryAdmin.host')).toBe(esAdminPages.pages.registryAdmin.host);
    expect(freshI18n.translateForLanguage('es', 'pages.registryAdmin.host')).not.toBe(en.pages.registryAdmin.host);
    expect(freshI18n.translateForLanguage('en', 'pages.registryAdmin.host')).toBe(en.pages.registryAdmin.host);
  });
});
