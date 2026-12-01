import fs from 'fs';
import path from 'path';

const readNotFoundSource = () => fs.readFileSync(path.resolve(__dirname, 'NotFound.tsx'), 'utf8');
const readNotFoundCss = () => fs.readFileSync(path.resolve(__dirname, 'NotFound.css'), 'utf8');

describe('NotFound mobile recovery layout contract', () => {
  it('renders primary home and product-search recovery actions', () => {
    const source = readNotFoundSource();

    expect(source).toContain('<div');
    expect(source).not.toContain('<main');
    expect(source).toContain('className="not-found-page"');
    expect(source).toContain('not-found-page__result--404');
    expect(source).not.toMatch(/\bResult\b/);
    expect(source).toContain("t('notFound.backHome')");
    expect(source).toContain("t('notFound.searchProducts')");
    expect(source).toContain("t('notFound.browseCoupons')");
    expect(source).toContain("t('notFound.trackOrder')");
    expect(source).toContain("t('notFound.hint')");
    expect(source).toContain("navigate('/')");
    expect(source).toContain("navigate('/products')");
    expect(source).toContain("navigate('/coupons')");
    expect(source).toContain("navigate('/track-order')");
  });

  it('exposes the 404 result as a named and described status region without aria conflicts or nested status roles', () => {
    const source = readNotFoundSource();

    expect(source).toContain("const titleId = 'not-found-title';");
    expect(source).toContain("const subtitleId = 'not-found-subtitle';");
    expect(source).not.toContain('aria-label={title}');
    expect(source).toContain('aria-labelledby={titleId}');
    expect(source).toContain('aria-describedby={subtitleId}');
    expect(source).toContain('id={titleId}');
    expect(source).toContain('id={subtitleId}');
    expect(source.match(/role="status"/g)).toHaveLength(1);
    expect(source).toContain('aria-live="polite"');
    expect(source).toContain('not-found-page__status');
    expect(source).toContain('not-found-page__hint');
    expect(source).toContain('not-found-page__resultExtra');
    expect(source).toContain("location.pathname.startsWith('/admin')");
    expect(source).toContain("t('notFound.backToAdmin')");
    expect(source).toContain("navigate('/admin/dashboard')");
    expect(source).toContain('not-found-page__search');
    expect(source).toContain("t('notFound.searchPlaceholder')");
  });

  it('reserves fixed bottom-nav clearance for mobile recovery buttons', () => {
    const css = readNotFoundCss();
    const mobileCss = css.slice(
      css.indexOf('@media (max-width: 640px) {'),
      css.indexOf('@media (max-width: 640px) and (max-height: 760px)'),
    );

    expect(mobileCss).toMatch(/\.not-found-page\s*\{[^}]*min-height:\s*calc\(100svh - var\(--shop-mobile-bottom-nav-height,\s*72px\)\);[^}]*padding:\s*18px 12px calc\(104px \+ env\(safe-area-inset-bottom,\s*0px\)\);/);
    expect(mobileCss).toMatch(/\.not-found-page \.not-found-page__resultExtra\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);[^}]*gap:\s*10px;/);
    expect(mobileCss).toMatch(/\.not-found-page \.not-found-page__resultExtra \.ant-btn\s*\{[^}]*width:\s*100%;[^}]*min-height:\s*44px;[^}]*touch-action:\s*manipulation;/);
  });

  it('compresses vertical spacing on short mobile viewports before the buttons hit the nav', () => {
    const css = readNotFoundCss();
    const shortViewportCss = css.slice(css.indexOf('@media (max-width: 640px) and (max-height: 760px)'));

    expect(shortViewportCss).toMatch(/\.not-found-page\s*\{[^}]*padding-top:\s*10px;/);
    expect(shortViewportCss).toMatch(/\.not-found-page \.not-found-page__result\s*\{[^}]*padding-top:\s*8px;/);
    expect(shortViewportCss).toMatch(/\.not-found-page \.not-found-page__resultIcon\s*\{[^}]*width:\s*min\(210px,\s*62vw\);/);
    expect(shortViewportCss).toMatch(/\.not-found-page \.not-found-page__title\s*\{[^}]*font-size:\s*26px;/);
    expect(shortViewportCss).toMatch(/\.not-found-page \.not-found-page__resultExtra\s*\{[^}]*margin-top:\s*14px;/);
  });
});
