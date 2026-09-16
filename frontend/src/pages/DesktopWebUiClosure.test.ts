const fs = require('fs');
const path = require('path');

const read = (relativePath: string): string => (
  fs.readFileSync(path.resolve(__dirname, relativePath), 'utf8')
);

/** Slice a stylesheet from a marker comment, optionally stopping at the next one. */
const blockFrom = (source: string, marker: string, until?: string): string => {
  const index = source.indexOf(marker);
  expect(index).toBeGreaterThan(-1);
  const rest = source.slice(index);
  if (!until) return rest;
  const end = rest.indexOf(until);
  expect(end).toBeGreaterThan(-1);
  return rest.slice(0, end);
};

describe('desktop and tablet storefront closure guards', () => {
  it('keeps the desktop home price at its natural width beside a stock badge', () => {
    const homeCss = read('Home.css');
    const block = blockFrom(
      homeCss,
      '2026-09 Home commerce cards (desktop/web)',
      '2026-09 Home conversion band'
    );

    expect(block).toMatch(/\.shopee-home \.shopee-product__meta\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(block).toMatch(
      /\.shopee-home \.shopee-product__meta\s*>\s*\.shopee-product__price\s*\{[^}]*flex:\s*0 0 auto/
    );
    expect(block).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('lets the home social-proof sentence use its two-line clamp', () => {
    const homeCss = read('Home.css');
    const block = blockFrom(homeCss, '2026-09 Home commerce cards: the social-proof sentence');

    expect(block).toMatch(
      /\.shopee-product__socialProof \.shopee-product__reviewCount\s*\{[^}]*white-space:\s*normal/
    );
    expect(block).toMatch(/-webkit-line-clamp:\s*2/);
    expect(block).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('wraps the home conversion-band copy instead of spilling it', () => {
    const homeCss = read('Home.css');
    const block = blockFrom(homeCss, '2026-09 Home conversion band');

    expect(block).toMatch(
      /\.shopee-conversion-band__body[\s\S]*?white-space:\s*normal\s*!important/
    );
  });

  it('stacks the catalog smart bar while the tablet columns are shared', () => {
    const productCss = read('ProductList.css');
    const block = blockFrom(
      productCss,
      '2026-09 ProductList tablet range',
      '2026-09 The desktop smart pick needs room'
    );

    expect(block).toMatch(/@media \(min-width: 768px\) and \(max-width: 1179px\)/);
    expect(block).toMatch(
      /\.product-list__smartBar\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/
    );
    expect(block).toMatch(/\.product-list__smartActions\s*\{[^}]*width:\s*100%/);
  });

  it('keeps the desktop smart-pick wording inside its label row', () => {
    const productCss = read('ProductList.css');
    const block = blockFrom(
      productCss,
      '2026-09 ProductList desktop polish',
      '2026-09 ProductList tablet range'
    );

    expect(block).toMatch(/@media \(min-width: 781px\)/);
    expect(block).toMatch(
      /\.product-list__smartPick \.shop-button__label > span\s*\{[^}]*flex:\s*0 0 auto/
    );
    expect(block).toMatch(
      /\.product-list--es \.product-list__smartPick \.shop-button__label > strong\s*\{[^}]*white-space:\s*normal\s*!important/
    );
    expect(block).toMatch(/-webkit-line-clamp:\s*2/);
  });

  it('gives the quick-add tag room for its full wording', () => {
    const productCss = read('ProductList.css');
    const block = blockFrom(
      productCss,
      '2026-09 Catalog pills/CTA keep their wording',
      '2026-09 Catalog sidebar categories'
    );

    expect(block).toMatch(/\.product-list__checkoutPathItem \.ant-tag\s*\{[^}]*max-width:\s*140px/);
  });

  it('lets the catalog sidebar category labels wrap over the app-shell nowrap net', () => {
    const productCss = read('ProductList.css');
    const block = blockFrom(
      productCss,
      '2026-09 Catalog sidebar categories',
      '2026-09 Catalog cards: the primary'
    );

    // The app-shell label net lands at (0,5,1); this guard must outrank it.
    expect(block).toMatch(
      /\.shop-app-shell \.product-list__categoryStack \.product-list__categoryButton\.ant-btn > span\.shop-button__label:not\(\.anticon\):not\(\.ant-btn-icon\)/
    );
    expect(block).toMatch(/white-space:\s*normal\s*!important/);
    expect(block).toMatch(/overflow-wrap:\s*anywhere/);
    expect(block).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('keeps the catalog card action strip readable instead of squeezing it', () => {
    const productCss = read('ProductList.css');
    const block = blockFrom(
      productCss,
      '2026-09 Catalog cards: the primary',
      '2026-09 Catalog checkout path'
    );

    expect(block).toMatch(
      /\.product-list__card \.product-list__actionItem--primary\s*\{[^}]*min-width:\s*min-content/
    );
    expect(block).toMatch(
      /@media \(min-width: 768px\)[\s\S]*?\.product-list__card \.product-list__actions\s*\{[^}]*flex-wrap:\s*wrap/
    );
    expect(block).toMatch(
      /@media \(max-width: 767px\)[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\) 44px\s*!important/
    );
  });

  it('stacks the catalog checkout path while the sidebar shares the row', () => {
    const productCss = read('ProductList.css');
    const block = blockFrom(productCss, '2026-09 Catalog checkout path');

    expect(block).toMatch(/@media \(max-width: 899px\)/);
    expect(block).toMatch(
      /\.product-list__checkoutPath\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/
    );
  });

  it('collapses the Spanish tablet auth pills to accessible icon buttons', () => {
    const navbarCss = read('../components/Navbar.css');
    const block = blockFrom(navbarCss, '2026-09 Spanish nav pills');

    expect(block).toMatch(
      /@media \(min-width: 781px\) and \(max-width: 1060px\) and \(min-height: 431px\)/
    );
    expect(block).toMatch(/\.shop-nav--es \.shop-nav__mobile-auth\s*\{[^}]*width:\s*44px/);
    expect(block).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(block).not.toMatch(/font-size:\s*(?:[0-9]|1[01])px/);
  });

  it('keeps the coupon savings path inside its card on tablet widths', () => {
    const couponCss = read('CouponCenter.css');
    const gridBlock = blockFrom(
      couponCss,
      '2026-09 Coupon savings path: the single-column step list',
      '2026-09 Coupon savings path: the walkthrough paragraph'
    );
    const copyBlock = blockFrom(couponCss, '2026-09 Coupon savings path: the walkthrough paragraph');

    expect(gridBlock).toMatch(
      /\.coupon-savings-path,\s*\.coupon-savings-path__steps\s*\{[^}]*min-width:\s*0/
    );
    expect(gridBlock).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(copyBlock).toMatch(/white-space:\s*normal\s*!important/);
  });

  it('gives the web pet-finder card actions a readable row up to the tap-target limit', () => {
    const finderCss = read('PetFinder.css');
    const tapTargetBlock = blockFrom(finderCss, 'Android UI closure: product cards and signal chips');
    const readableBlock = blockFrom(
      finderCss,
      'F2711: mobile Pet Finder recommendation actions need a full readable row',
      'COMMERCIAL_PETFINDER_NEXTSTEP_V1'
    );

    // The 44px icon box and the readable action row must cover the same range,
    // otherwise a text label is locked into a 44px button between them.
    expect(tapTargetBlock).toMatch(/@media \(max-width: 780px\)[\s\S]*?width:\s*44px\s*!important/);
    expect(readableBlock).toMatch(/@media \(max-width: 780px\)/);
    expect(readableBlock).toMatch(/body:not\(\.shop-mobile-app\)/);
    expect(readableBlock).toMatch(
      /\.pet-finder-page__productActions\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important/
    );
    expect(readableBlock).toMatch(
      /__productActions \.ant-btn\s*\{[^}]*width:\s*100%\s*!important/
    );
    expect(readableBlock).not.toMatch(/text-overflow:\s*ellipsis/);
  });
});
