import fs from 'fs';
import path from 'path';

const readBrowsingHistoryPage = () => fs.readFileSync(path.join(__dirname, 'BrowsingHistory.tsx'), 'utf8');
const readBrowsingHistorySource = () => [
  readBrowsingHistoryPage(),
  fs.readFileSync(path.join(__dirname, 'browsingHistoryHelpers.ts'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'browsingHistoryPanels.tsx'), 'utf8'),
].join('\n');
const pageSource = readBrowsingHistorySource();
const pageOnlySource = readBrowsingHistoryPage();
const cssSource = fs.readFileSync(path.join(__dirname, 'BrowsingHistory.css'), 'utf8');
const preferencesSource = fs.readFileSync(path.join(__dirname, '../utils/productViewPreferences.ts'), 'utf8');

describe('BrowsingHistory mobile action readability guards', () => {
  it('keeps add-to-cart API error handling typed without broad any usage', () => {
    expect(pageOnlySource).toContain('} catch (err: unknown) {');
    expect(pageOnlySource).toContain("getApiErrorMessage(err, t('messages.addFailed'), language)");
    expect(pageOnlySource).not.toMatch(/\bany\b/);
    expect(pageOnlySource).not.toContain('catch (err: any)');
    expect(pageOnlySource).not.toContain('catch (error: any)');
  });

  it('uses native typography densification for page headings and body copy', () => {
    expect(pageSource).not.toMatch(/Typography/);
    expect(pageSource).toContain('browsing-history__title');
    expect(pageSource).toContain('browsing-history__sectionTitle');
    expect(pageSource).toContain('browsing-history__text');
    expect(pageSource).toContain('browsing-history__paragraph');
    expect(pageSource).toContain('browsing-history__subtitle');
    expect(pageSource).toContain('browsing-history__sectionText');
    expect(pageSource).toContain('<h1 className="browsing-history__title">');
    expect(pageSource).toContain('browsing-history__sectionTitle');
    expect(pageSource).not.toMatch(/<Title/);
    expect(pageSource).not.toMatch(/<Paragraph/);
    expect(cssSource).toContain('.browsing-history__title');
    expect(cssSource).toContain('.browsing-history__sectionTitle');
  });


  it('keeps history product load failures visible with a retry action', () => {
    expect(pageSource).toContain('const [loadError, setLoadError] = useState(false);');
    expect(pageSource).toContain('const [reloadToken, setReloadToken] = useState(0);');
    expect(pageSource).toContain('const hasStaleHistoryData = Boolean(loadError && hasHistory);');
    expect(pageSource).toContain('const historyDisplayCount = loadError ? preferences.recent.length : historyProducts.length;');
    expect(pageSource).toContain('setLoadError(true);');
    expect(pageSource).toContain('{loadError ? (');
    expect(pageSource).toContain('data-history-load-recovery');
    expect(pageSource).toContain('message={t(\'messages.loadFailed\')}');
    expect(pageSource).toContain("description={hasStaleHistoryData ? t('pages.browsingHistory.staleDataWarning') : t('messages.loadFailedRetry')}");
    expect(pageSource).toContain("title: t('pages.browsingHistory.nextActionStaleTitle'),");
    expect(pageSource).toContain('disabled={hasStaleHistoryData}');
    expect(pageSource).toContain("icon={hasStaleHistoryData ? <ShopIcon path={SI.reload} /> : historyNextAction.tone === 'ready' ? <ShopIcon path={SI.cart} /> : <ShopIcon path={SI.shopping} />}");
    expect(pageSource).toContain('<ShopButton size="small" type="primary" onClick={() => setReloadToken((current) => current + 1)}>');
    expect(pageSource).toContain("navigate('/coupons')");
    expect(pageSource).toContain("shop:open-support");
    expect(pageSource).toContain('reloadToken]');
  });

  it('keeps cross-tab preference sync scoped to product-view preference storage events', () => {
    expect(pageSource).toContain('PRODUCT_VIEW_PREFERENCES_KEY');
    expect(pageSource).toContain(
      'if (event instanceof StorageEvent && event.key && event.key !== PRODUCT_VIEW_PREFERENCES_KEY) return;',
    );
    expect(pageSource).toContain("window.addEventListener('shop:product-view-preferences-updated', syncPreferences);");
    expect(pageSource).toContain("window.addEventListener('storage', syncPreferences);");
    expect(pageSource).not.toContain("window.addEventListener('storage', () => setPreferences(loadProductViewPreferences()))");
  });

  it('keeps the browsing history cap named in the preferences utility', () => {
    expect(pageSource).toContain('loadProductViewPreferences');
    expect(pageSource).not.toContain('slice(0, 50)');
    expect(preferencesSource).toContain('export const MAX_PRODUCT_VIEW_HISTORY_ITEMS = 30;');
    expect(preferencesSource).toContain('slice(0, MAX_PRODUCT_VIEW_HISTORY_ITEMS)');
  });

  it('renders the fixed mobile recommendation with title and CTA copy', () => {
    expect(pageSource).toContain('className={`browsing-history__mobileAction browsing-history__mobileAction--${historyNextAction.tone}`}');
    expect(pageSource).toContain('<strong>{historyNextAction.title}</strong>');
    expect(pageSource).toContain('{historyNextAction.label}');
    expect(pageSource).toContain('aria-label={historyNextActionLabel}');
  });

  it('overrides the atomic nowrap pass with a two-row mobile action layout', () => {
    const atomicStart = cssSource.indexOf('/* Final browsing history atomic-text pass */');
    const f2715Start = cssSource.indexOf('/* F2715:');
    const f2715Css = cssSource.slice(f2715Start);

    expect(atomicStart).toBeGreaterThanOrEqual(0);
    expect(f2715Start).toBeGreaterThan(atomicStart);
    expect(f2715Css).toMatch(/\.browsing-history__mobileAction\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;[\s\S]*?align-items:\s*stretch\s*!important;/);
    expect(f2715Css).toMatch(/\.browsing-history__mobileAction strong\s*\{[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?overflow-wrap:\s*break-word\s*!important;[\s\S]*?-webkit-line-clamp:\s*2;/);
    expect(f2715Css).toMatch(/\.browsing-history__mobileAction \.ant-btn\s*\{[\s\S]*?width:\s*100%;[\s\S]*?white-space:\s*normal\s*!important;/);
    expect(f2715Css).toMatch(/\.browsing-history__mobileAction \.ant-btn > span:not\(\.anticon\):not\(\.ant-btn-icon\)\s*\{[\s\S]*?text-overflow:\s*clip\s*!important;[\s\S]*?white-space:\s*normal\s*!important;/);
  });

  it('keeps Android App insight labels at 12px or larger', () => {
    const f3518Css = cssSource.slice(cssSource.indexOf('F3518:'));

    expect(f3518Css).toMatch(/\.browsing-history__eyebrow/);
    expect(f3518Css).toMatch(/\.browsing-history__assistant-actions span/);
    expect(f3518Css).toMatch(/\.browsing-history__mobileAction small/);
    expect(f3518Css).toMatch(/font-size:\s*12px\s*!important;/);
  });
});

describe('BrowsingHistory modularization', () => {
  it('keeps browsing history helpers and panels modularized outside the page shell', () => {
    const page = readBrowsingHistoryPage();
    const helpers = fs.readFileSync(path.join(__dirname, 'browsingHistoryHelpers.ts'), 'utf8');
    const panels = fs.readFileSync(path.join(__dirname, 'browsingHistoryPanels.tsx'), 'utf8');
    expect(page).toContain("from './browsingHistoryHelpers'");
    expect(page).toContain("from './browsingHistoryPanels'");
    expect(page).toContain('<BrowsingHistoryMainPanels');
    expect(page).toContain('<BrowsingHistoryLoadingShell');
    expect(page).toContain('buildBrowsingHistoryActionLabels({');
    expect(page).toContain('buildBrowsingHistoryPanelProps({');
    expect(page).toContain('resolveHistoryNextActionDescriptor({');
    expect(page).not.toContain('browsing-history__mobileAction');
    expect(page).not.toContain('data-history-load-recovery');
    expect(helpers).toContain('export const resolveHistoryNextActionDescriptor');
    expect(helpers).toContain('export const deriveHistoryInsights');
    expect(helpers).toContain('export const filterHistoryProducts');
    expect(helpers).toContain('export const buildBrowsingHistoryActionLabels');
    expect(helpers).toContain('export const buildBrowsingHistoryPanelProps');
    expect(helpers).toContain("title: t('pages.browsingHistory.nextActionStaleTitle')");
    expect(panels).toContain('export const BrowsingHistoryMainPanels');
    expect(panels).toContain('export const BrowsingHistoryLoadingShell');
    expect(panels).toContain('browsing-history__mobileAction');
    expect(panels).toContain('data-history-load-recovery');
    expect(panels).toContain('data-history-empty-actions');
    expect(panels).toContain('data-history-stale-recovery');
  });
});

describe('BrowsingHistory request lifecycle', () => {
  it('cancels history product loads and suppresses expected abort failures', () => {
    expect(pageOnlySource).toContain("import { cartApi, createApiAbortController, productApi } from '../api';");
    expect(pageOnlySource).toContain('productApi.getByIds(preferences.recent, { signal: abortController.signal })');
    expect(pageOnlySource).toContain('if (disposed || abortController.signal.aborted) return;');
    expect(pageOnlySource).toContain('abortController.abort();');
  });

  it('configures per-item removal popconfirm with danger styling, mobile popup layer, and item-scoped labels', () => {
    const panels = fs.readFileSync(path.join(__dirname, 'browsingHistoryPanels.tsx'), 'utf8');
    expect(panels).toContain('rootClassName="shop-mobile-popup-layer browsing-history-remove-popconfirm"');
    expect(panels).toContain("okButtonProps={{ danger: true, 'aria-label': deleteActionLabel, title: deleteActionLabel }}");
    expect(panels).toContain("'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`");
  });

  it('guards add-to-cart with mount ref, per-product lock, stale-data check, and single guest cart event', () => {
    expect(pageOnlySource).toContain('const mountedRef = useRef(true);');
    expect(pageOnlySource).toContain('const inFlightCartProductIds = useRef(new Set<number>());');
    expect(pageOnlySource).toContain('const historyCartAbortControllersRef = useRef(new Map<number, AbortController>());');
    expect(pageOnlySource).toContain('historyCartAbortControllersRef.current.forEach((controller) => controller.abort());');
    expect(pageOnlySource).toContain('cartApi.addItem(0, product.id, 1, undefined, { signal: abortController.signal })');
    expect(pageOnlySource).toContain('if (!mountedRef.current || inFlightCartProductIds.current.has(product.id)) return;');
    expect(pageOnlySource).toContain('if (hasStaleHistoryData) {');
    const addStart = pageOnlySource.indexOf('const addHistoryProductToCart = async');
    const addBody = pageOnlySource.slice(addStart, pageOnlySource.indexOf('const nextActionDescriptor', addStart));
    const authCartEvent = addBody.indexOf("dispatchDomEvent('shop:cart-updated')");
    const guestBranch = addBody.indexOf('addGuestCartItem(');
    expect(authCartEvent).toBeGreaterThan(-1);
    expect(guestBranch).toBeGreaterThan(authCartEvent);
  });

  it('uses canonical /history path in useDocumentMeta', () => {
    expect(pageOnlySource).toContain("path: '/history'");
    expect(pageOnlySource).not.toContain("path: '/browsing-history'");
  });

  it('consolidates stacked desktop chrome into a single bar and uses ProductCardSkeleton while loading', () => {
    const panels = fs.readFileSync(path.join(__dirname, 'browsingHistoryPanels.tsx'), 'utf8');
    expect(panels).toContain('<ProductCardSkeleton');
    expect(panels).not.toContain('<span className="browsing-history__spinner"');
    expect(panels).not.toContain('className="browsing-history__recovery"');
    expect(panels).not.toContain('browsing-history__nextAction--');
  });
});
