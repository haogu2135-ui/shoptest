const fs = require('fs');
const path = require('path');

const read = (relativePath: string): string => (
  fs.readFileSync(path.resolve(__dirname, relativePath), 'utf8')
);

const sliceFromLastMarker = (source: string, marker: string): string => {
  const index = source.lastIndexOf(marker);
  expect(index).toBeGreaterThan(-1);
  return source.slice(index);
};

describe('narrow phone storefront closure guards', () => {
  it('keeps app home prices from ellipsizing when no badge competes for the row', () => {
    const homeCss = read('Home.css');
    const block = sliceFromLastMarker(homeCss, '2026-09 App home commerce cards');

    expect(block).toMatch(
      /\.shopee-product__meta\s*>\s*\.shopee-product__price:only-child\s*\{[^}]*max-width:\s*100%\s*!important/
    );
    expect(block).toMatch(
      /@media \(max-width: 390px\)[\s\S]*?\.shopee-product__meta\s*\{[^}]*flex-wrap:\s*wrap\s*!important/
    );
    expect(block).toMatch(
      /@media \(max-width: 390px\)[\s\S]*?\.shopee-product__meta\s*>\s*\.shopee-product__price\s*\{[^}]*max-width:\s*100%\s*!important/
    );
    expect(block).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('lets finder signal chip labels wrap instead of bleeding over the next chip', () => {
    const petFinderCss = read('PetFinder.css');
    const block = sliceFromLastMarker(petFinderCss, '2026-09 Finder signal chips');

    expect(block).toMatch(/@media \(max-width: 430px\)/);
    expect(block).toMatch(/\.pet-finder-page__signal\s*\{[^}]*overflow:\s*hidden/);
    expect(block).toMatch(/\.pet-finder-page__signal\s*>\s*span\s*\{[^}]*white-space:\s*normal/);
    expect(block).not.toMatch(/\.pet-finder-page__signal\s*>\s*span\s*\{[^}]*nowrap/);
    expect(block).not.toMatch(/font-size:\s*(?:[0-9]|1[01])px/);
  });

  it('lets coupon fallback alert buttons wrap their localized labels', () => {
    const couponCss = read('CouponCenter.css');
    const block = sliceFromLastMarker(couponCss, '2026-09 Coupon fallback actions');

    expect(block).toMatch(/@media \(max-width: 560px\)/);
    // The alert guard must outrank the app-shell `:where(...) span` nowrap rule.
    expect(block).toMatch(/\.coupon-center-page__loadAlert\.shop-alert /);
    expect(block).toMatch(/\.coupon-center-page__fallbackActions \.ant-btn[\s\S]*?white-space:\s*normal\s*!important/);
    expect(block).toMatch(/\.coupon-center-page__fallbackActions \.ant-btn\s*\{[^}]*height:\s*auto\s*!important/);
    expect(block).toMatch(/\.coupon-center-page__fallbackActions \.ant-btn\s*\{[^}]*min-height:\s*44px\s*!important/);
    expect(block).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('keeps the catalog primary action word visible on narrow cards', () => {
    const productListCss = read('ProductList.css');
    const block = sliceFromLastMarker(productListCss, '2026-09 Catalog card CTA legibility');

    expect(block).toMatch(
      /@media \(max-width: 390px\)[\s\S]*?\.product-list__actionItem--primary\s*\{[^}]*padding-inline:\s*2px\s*!important/
    );
    expect(block).toMatch(
      /@media \(max-width: 390px\)[\s\S]*?\.product-list__actionLabel\s*\{[^}]*text-overflow:\s*clip\s*!important/
    );
    expect(block).toMatch(
      /@media \(max-width: 360px\)[\s\S]*?\.product-list__actions[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\) 44px\s*!important/
    );
    expect(block).toMatch(
      /@media \(max-width: 360px\)[\s\S]*?\.product-list__actionItem--primary[\s\S]*?grid-row:\s*1 \/ span 2\s*!important/
    );
    expect(block).not.toMatch(/font-size:\s*(?:[0-9]|1[01])px/);
  });

  it('keeps mobile-web bottom navigation labels inside their columns', () => {
    const navbarCss = read('../components/Navbar.css');
    const block = sliceFromLastMarker(navbarCss, '2026-09 Mobile-web bottom nav');

    expect(block).toMatch(/@media \(max-width: 430px\)/);
    expect(block).toMatch(
      /body:not\(\.shop-mobile-app\) \.shop-nav__bottomBar:not\(\.shop-nav__bottomBar--native\)\s*\{[^}]*column-gap:\s*1px/
    );
    expect(block).toMatch(
      /\.shop-nav__bottomBar:not\(\.shop-nav__bottomBar--native\) \.shop-nav__bottomItem\s*\{[^}]*padding-inline:\s*0/
    );
    expect(block).toMatch(
      /@media \(min-width: 381px\) and \(max-width: 430px\)[\s\S]*?grid-template-columns:\s*0\.9fr 1\.2fr 1fr 0\.95fr 0\.8fr 1\.05fr/
    );
    expect(block).not.toMatch(/font-size:\s*(?:[0-9]|1[01])px/);
  });

  it('lets the coupon hero stat labels use their two-line clamp', () => {
    const couponCss = read('CouponCenter.css');
    const block = sliceFromLastMarker(couponCss, '2026-09 Coupon hero stats');

    expect(block).toMatch(/@media \(max-width: 560px\)/);
    expect(block).toMatch(
      /\.coupon-center-page__statGrid\s*>\s*div\s*>\s*span:not\(\.coupon-center-page__statIcon\)\s*\{[^}]*white-space:\s*normal\s*!important/
    );
    // Must outrank the app-shell stat-card `span` nowrap guard (same file order).
    expect(block).toMatch(
      /body\.shop-mobile-app\.shop-mobile-app\.shop-mobile-app \.shop-app-shell--coupon-center \.coupon-center-page__heroStats \.coupon-center-page__statGrid > div > span/
    );
    expect(block).toMatch(/-webkit-line-clamp:\s*2\s*!important/);
    expect(block).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('wraps checkout empty-state action labels on portrait phones', () => {
    const checkoutCss = read('Checkout.css');
    const block = sliceFromLastMarker(checkoutCss, '2026-09 Checkout empty-state actions');

    expect(block).toMatch(/@media \(max-width: 430px\)/);
    expect(block).toMatch(
      /\.checkout-page__emptyActions \.ant-btn\s*>\s*span:not\(\.anticon\):not\(\.ant-btn-icon\)[\s\S]*?white-space:\s*normal\s*!important/
    );
    expect(block).toMatch(
      /\.checkout-page__emptyActions \.ant-btn\s*\{[^}]*height:\s*auto\s*!important/
    );
    expect(block).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('wraps the catalog next-step action label on narrow phones', () => {
    const productListCss = read('ProductList.css');
    const block = sliceFromLastMarker(productListCss, '2026-09 Catalog next-step actions');

    expect(block).toMatch(/@media \(max-width: 430px\)/);
    expect(block).toMatch(
      /\.product-list__mobileNextStepActions \.ant-btn\s*>\s*span:not\(\.anticon\):not\(\.ant-btn-icon\)[\s\S]*?white-space:\s*normal\s*!important/
    );
    expect(block).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('keeps mobile breadcrumb items at their natural width', () => {
    const breadcrumbCss = read('../components/ShopBreadcrumb.css');
    const block = sliceFromLastMarker(breadcrumbCss, '2026-09 Breadcrumbs stay a scrollable rail');

    expect(block).toMatch(/@media \(max-width: 640px\)/);
    expect(block).toMatch(/\.shop-breadcrumb__item\s*\{[^}]*flex:\s*0 0 auto/);
  });
});
