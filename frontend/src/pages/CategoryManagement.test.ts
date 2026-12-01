import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'CategoryManagement.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'CategoryManagement.css'), 'utf8');
const appCssSource = fs.readFileSync(path.join(__dirname, '../styles/antd-theme-overrides.css'), 'utf8');

describe('CategoryManagement readiness panel guards', () => {
  it('keeps category admin API error handling typed without broad any usage', () => {
    expect(pageSource).toContain('const isFormValidationError = (error: unknown)');
    expect(pageSource).toContain('} catch (error: unknown) {');
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.categoryAdmin.fetchFailed'), language)");
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.categoryAdmin.deleteChildFirst'), language)");
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.categoryAdmin.saveFailed'), language)");
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('catch (error: any)');
    expect(pageSource).not.toContain('catch (err: any)');
    expect(pageSource).not.toContain('error?.errorFields');
  });

  it('renders all category readiness metrics before the table', () => {
    expect(pageSource).toContain('className="category-management-page__health"');
    expect(pageSource).toContain('className="category-management-page__healthGrid"');
    expect(pageSource).toContain("t('pages.categoryAdmin.rootCount')");
    expect(pageSource).toContain("t('pages.categoryAdmin.leafCount')");
    expect(pageSource).toContain("t('pages.categoryAdmin.missingImages')");
    expect(pageSource).toContain("t('pages.categoryAdmin.localizationGaps')");
    expect(pageSource).toContain('categoryHealth.missingImages');
    expect(pageSource).toContain('categoryHealth.localizationGaps');
  });

  it('keeps category readiness metrics visible at tablet and landscape widths', () => {
    const f3526Start = cssSource.indexOf('/* F3526');
    const f3526Css = cssSource.slice(f3526Start);

    expect(f3526Start).toBeGreaterThanOrEqual(0);
    expect(f3526Css).toMatch(/@media \(max-width:\s*900px\)\s*\{[\s\S]*?\.category-management-page__health\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;/);
    expect(f3526Css).toMatch(/\.category-management-page__health\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;[\s\S]*?overflow:\s*visible;/);
    expect(f3526Css).toMatch(/\.category-management-page__score\s*\{[\s\S]*?align-items:\s*flex-start;/);
    expect(f3526Css).toMatch(/\.category-management-page__healthGrid,[\s\S]*?\.category-management-page--es \.category-management-page__healthGrid\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;/);
    expect(f3526Css).toMatch(/\.category-management-page__healthGrid,[\s\S]*?\.category-management-page--es \.category-management-page__healthGrid\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;/);
    expect(f3526Css).toMatch(/\.category-management-page__healthGrid,[\s\S]*?\.category-management-page--es \.category-management-page__healthGrid\s*\{[\s\S]*?margin-inline:\s*0\s*!important;[\s\S]*?padding:\s*0\s*!important;[\s\S]*?overflow:\s*visible\s*!important;/);
    expect(f3526Css).toMatch(/\.category-management-page__healthGrid,[\s\S]*?\.category-management-page--es \.category-management-page__healthGrid\s*\{[\s\S]*?scroll-snap-type:\s*none\s*!important;[\s\S]*?-webkit-mask-image:\s*none\s*!important;[\s\S]*?mask-image:\s*none\s*!important;[\s\S]*?scrollbar-width:\s*auto;/);
    expect(f3526Css).toMatch(/\.category-management-page__healthItem,[\s\S]*?\.category-management-page--es \.category-management-page__healthItem\s*\{[\s\S]*?flex:\s*initial\s*!important;[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;[\s\S]*?scroll-snap-align:\s*none;/);
    expect(f3526Css).not.toMatch(/minmax\(320px/);
    expect(f3526Css).not.toMatch(/overflow-x:\s*auto/);
    expect(f3526Css).not.toMatch(/scrollbar-width:\s*none/);
  });

  it('keeps the parent category field on ShopTreeSelect with body-mounted popup layer', () => {
    expect(pageSource).toContain('<ShopTreeSelect');
    expect(pageSource).toContain('popupClassName="shop-mobile-popup-layer"');
    expect(pageSource).toContain("name=\"parentId\"");
    expect(pageSource).not.toMatch(/<TreeSelect\b/);
    expect(pageSource).not.toMatch(/import \{[^}]*\bTreeSelect\b[^}]*\} from 'antd'/);
  });

  it('latches category writes and suppresses post-unmount feedback and refreshes', () => {
    expect(pageSource).toContain('const mutationRef = useRef(false);');
    expect(pageSource).toContain('const [mutationPending, setMutationPending] = useState(false);');
    expect(pageSource).toContain('if (!mountedRef.current || mutationRef.current) return;');
    expect(pageSource).toContain('mutationRef.current = true;');
    expect(pageSource).toContain('if (!mountedRef.current) return;');
    expect(pageSource).toContain('mutationRef.current = false;');
    expect(pageSource).toContain('const categoryActionDisabled = loading || Boolean(categoryLoadError) || !categorySnapshotLoaded || mutationPending;');
    expect(pageSource).toContain('if (mountedRef.current) await fetchCategories();');
    expect(pageSource).toContain('if (mountedRef.current) setMutationPending(false);');
    expect(pageSource).toContain("if (!mountedRef.current) return;\n      message.success(editingCategory ? t('pages.categoryAdmin.updated') : t('pages.categoryAdmin.created'));");
  });

  it('provides explicit horizontal table scroll width to prevent column clipping', () => {
    expect(pageSource).toContain('scroll={{ x: 1240 }}');
    expect(pageSource).toContain("t('common.resetFilters')");
    expect(pageSource.match(/maxLength=\{(?:100|500)\} showCount/g)?.length).toBeGreaterThanOrEqual(9);
  });
});
