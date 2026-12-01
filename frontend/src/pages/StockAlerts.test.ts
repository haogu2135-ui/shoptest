import fs from 'fs';
import path from 'path';

const readStockAlertsPage = () => fs.readFileSync(path.resolve(__dirname, 'StockAlerts.tsx'), 'utf8');
const readStockAlertsSource = () => [
  readStockAlertsPage(),
  fs.readFileSync(path.resolve(__dirname, 'stockAlertsHelpers.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'stockAlertsPanels.tsx'), 'utf8'),
].join('\n');
const readStockAlertsCss = () => fs.readFileSync(path.resolve(__dirname, 'StockAlerts.css'), 'utf8');

describe('StockAlerts mobile action layout', () => {
  it('keeps the restock action clear of the shared bottom navigation', () => {
    const source = readStockAlertsSource();
    const css = readStockAlertsCss();
    const fixCss = css.slice(css.indexOf('F3442:'));

    expect(source).toContain('stock-alerts stock-alerts-page');
    expect(source).toContain('stock-alerts__mobileAction');
    expect(fixCss).toContain('--stock-alerts-mobile-action-bottom: calc(var(--shop-mobile-bottom-nav-height, 72px)');
    expect(fixCss).toMatch(/\.stock-alerts\.stock-alerts-page\s*\{[\s\S]*?padding-bottom:\s*calc\([\s\S]*?var\(--stock-alerts-mobile-action-bottom\)[\s\S]*?var\(--stock-alerts-mobile-action-height\)/);
    expect(fixCss).toMatch(/\.stock-alerts__mobileAction\s*\{[\s\S]*?bottom:\s*var\(--stock-alerts-mobile-action-bottom\);[\s\S]*?z-index:\s*1240;/);
    expect(fixCss).toMatch(/body\.shop-mobile-app \.stock-alerts\.stock-alerts-page \.stock-alerts__mobileAction\s*\{[^}]*z-index:\s*8998;/);
    expect(fixCss).toMatch(/@media \(max-width:\s*860px\) and \(max-height:\s*430px\)[\s\S]*?\.stock-alerts\.stock-alerts-page \.stock-alerts__mobileAction\s*\{[\s\S]*?position:\s*static;/);
    expect(fixCss).not.toMatch(/F3442:[\s\S]*?\.stock-alerts__mobileAction\s*\{[^}]*bottom:\s*0\s*!important/);
  });

  it('keeps Android App insight labels at 12px or larger', () => {
    const css = readStockAlertsCss();
    const fixCss = css.slice(css.indexOf('F3517:'));

    expect(fixCss).toMatch(/\.stock-alerts\.stock-alerts-page \.stock-alerts__signal span/);
    expect(fixCss).toMatch(/\.stock-alerts\.stock-alerts-page \.stock-alerts__mobileAction \.ant-btn > span:not\(\.anticon\):not\(\.ant-btn-icon\)/);
    expect(fixCss).toMatch(/font-size:\s*12px\s*!important;/);
  });

  it('lets the narrow App restock CTA wrap its full label', () => {
    const css = readStockAlertsCss();
    const fixCss = css.slice(css.indexOf('F3517:'));

    expect(fixCss).toMatch(/\.stock-alerts\.stock-alerts-page \.stock-alerts__mobileAction \.ant-btn > span:not\(\.anticon\):not\(\.ant-btn-icon\)\s*\{[\s\S]*?overflow:\s*visible !important;[\s\S]*?text-overflow:\s*clip !important;[\s\S]*?white-space:\s*normal !important;/);
  });

  it('keeps stale product data from masquerading as a live stock snapshot', () => {
    const source = readStockAlertsSource();

    expect(source).toContain('const hasStaleProductData = Boolean(loadError && alerts.length > 0);');
    expect(source).toContain("description={hasStaleProductData ? t('pages.stockAlerts.staleDataWarning') : t('common.loadFailedRetry')}");
    expect(source).toContain("title: t('pages.stockAlerts.nextActionStaleTitle')");
    expect(source).toContain("text: t('pages.stockAlerts.nextActionStaleText')");
    expect(source).toContain("const restockNextActionIcon = restockNextAction.tone === 'stale' ? <ShopIcon path={SI.reload} /> : <ShopIcon path={SI.cart} />;");
    expect(source).toContain('disabled={hasStaleProductData || !ready || addingProduct}');
    expect(source).toMatch(/setLoading\(true\);[\s\S]*?const productIds\b/);
    expect(source).not.toMatch(/setLoading\(true\);\s*setLoadError\(''\);/);
  });

  it('prevents rapid add-to-cart actions from submitting duplicate stock-alert items', () => {
    const source = readStockAlertsSource();

    expect(source).toContain('const inFlightCartProductIds = useRef(new Set<number>());');
    expect(source).toContain('if (inFlightCartProductIds.current.has(product.id)) return false;');
    expect(source).toContain('inFlightCartProductIds.current.add(product.id);');
    expect(source).toContain('inFlightCartProductIds.current.delete(product.id);');
    expect(source).toContain('const addingReadyRef = useRef(false);');
    expect(source).toContain('if (addingReadyRef.current) return;');
    expect(source).toContain('loading={addingProduct}');
    expect(source).toContain('loading={isAddingReady}');
    expect(source).toContain('aria-label={t(\'pages.stockAlerts.nextActionEyebrow\')}');
  });

  it('cancels stock-alert cart writes when the page unmounts', () => {
    const source = readStockAlertsSource();
    expect(source).toContain('const stockAlertCartAbortControllersRef = useRef(new Map<number, AbortController>());');
    expect(source).toContain('stockAlertCartAbortControllersRef.current.forEach((controller) => controller.abort());');
    expect(source).toContain('cartApi.addItem(0, product.id, 1, undefined, { signal: abortController.signal })');
    expect(source).toContain('if (mountedRef.current && !abortController.signal.aborted)');
  });
});
describe('StockAlerts modularization', () => {
  it('keeps stock alerts helpers and panels modularized outside the page shell', () => {
    const page = readStockAlertsPage();
    const helpers = fs.readFileSync(path.resolve(__dirname, 'stockAlertsHelpers.ts'), 'utf8');
    const panels = fs.readFileSync(path.resolve(__dirname, 'stockAlertsPanels.tsx'), 'utf8');
    expect(page).toContain("from './stockAlertsHelpers'");
    expect(page).toContain("from './stockAlertsPanels'");
    expect(page).toContain('<StockAlertsMainPanels');
    expect(page).toContain('buildStockAlertsActionLabels({');
    expect(page).toContain('buildStockAlertsPanelProps({');
    expect(page).toContain('resolveStockAlertNextActionDescriptor({');
    expect(page).not.toContain('stock-alerts__mobileAction');
    expect(page).not.toContain('data-stock-alerts-load-recovery');
    expect(helpers).toContain('export const resolveStockAlertNextActionDescriptor');
    expect(helpers).toContain('export const deriveStockAlertInsights');
    expect(helpers).toContain('export const maskStaleStockAlertInsights');
    expect(helpers).toContain('export const buildStockAlertsActionLabels');
    expect(helpers).toContain('export const buildStockAlertsPanelProps');
    expect(helpers).toContain("title: t('pages.stockAlerts.nextActionStaleTitle')");
    expect(panels).toContain('export const StockAlertsMainPanels');
    expect(panels).toContain('stock-alerts__mobileAction');
    expect(panels).toContain('data-stock-alerts-load-recovery');
    expect(panels).toContain('data-stock-alerts-empty-actions');
    expect(panels).toContain("const restockNextActionIcon = restockNextAction.tone === 'stale' ? <ShopIcon path={SI.reload} /> : <ShopIcon path={SI.cart} />;");
    expect(panels).not.toContain('<h4 className="stock-alerts-page__title">');
  });
});

describe('StockAlerts action lifecycle guards', () => {
  it('suppresses cart side effects and state cleanup after unmount', () => {
    const page = readStockAlertsPage();

    expect(page).toContain('if (!mountedRef.current) return false;');
    expect(page).toMatch(/await cartApi\.addItem\(0, product\.id, 1, undefined, \{ signal: abortController\.signal \}\);\s*if \(!mountedRef\.current \|\| abortController\.signal\.aborted\) return false;\s*dispatchDomEvent\('shop:cart-updated'\);/);
    expect(page).toMatch(/if \(!mountedRef\.current \|\| abortController\.signal\.aborted\) return false;\s*if \(!quiet\) \{/);
    expect(page).toMatch(/catch \(error: unknown\) \{\s*if \(mountedRef\.current && !abortController\.signal\.aborted\) \{[\s\S]*?getApiErrorMessage\(error, t\('messages\.addFailed'\), language\)/);
    expect(page).toMatch(/inFlightCartProductIds\.current\.delete\(product\.id\);[\s\S]*?if \(mountedRef\.current\) \{\s*setAddingProductIds/);
    expect(page).toMatch(/if \(mountedRef\.current && added > 0\) \{[\s\S]*?dispatchDomEvent\('shop:open-cart'\);/);
    expect(page).toContain('if (mountedRef.current) setAddingReady(false);');
  });

  it('syncs stock alert changes across tabs via storage events', () => {
    const page = readStockAlertsPage();

    expect(page).toContain("if (event.key === 'shop-stock-alerts') {");
    expect(page).toContain("window.addEventListener('storage', refreshFromStorage);");
    expect(page).toContain("window.removeEventListener('storage', refreshFromStorage);");
  });

  it('syncs stock alerts via auth-aware store, avoids event double-fetch, checks clearAll rejections, and renders SkeletonLoader', () => {
    const page = readStockAlertsPage();
    const panels = fs.readFileSync(path.resolve(__dirname, 'stockAlertsPanels.tsx'), 'utf8');

    expect(page).toContain('syncGuestStockAlertsToAccount');
    expect(page).toContain('unsubscribeStockAlert');
    expect(page).toContain('STOCK_ALERTS_UPDATED_EVENT');
    expect(page).toContain("detail?.source === 'sync' || detail?.source === 'remote' || detail?.source === 'clear'");
    expect(page).toContain('allSettledWithConcurrency');
    expect(page).not.toContain('Promise.allSettled');
    expect(page).toContain("if (result.status === 'rejected')");
    expect(page).toContain('if (failedItems.length > 0)');
    expect(page).toContain("import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';");
    expect(page).toContain("const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => Boolean(getLocalStorageItem('token')));");
    expect(page).toContain('window.addEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);');
    expect(page).toContain('window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);');
    expect(page).toContain('AUTH_SESSION_STORAGE_KEYS.includes(event.key)');
    expect(panels).toContain("t('pages.stockAlerts.syncedToAccount')");
    expect(panels).toContain("t('pages.stockAlerts.guestLocalFallback')");
    expect(panels).toContain("t('pages.stockAlerts.notifiedStatus')");
    expect(panels).toContain("t('pages.stockAlerts.activeStatus')");
    expect(panels).toContain('<SkeletonLoader');
    expect(panels).not.toContain('stock-alerts__spinnerOverlay');
    expect(panels).not.toContain('className="stock-alerts__recovery"');
    expect(panels).not.toContain('stock-alerts__nextAction');
  });
});
