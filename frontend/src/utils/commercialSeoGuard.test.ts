import fs from 'fs';
import path from 'path';

const readFrontend = (...segments: string[]) =>
  fs.readFileSync(path.join(__dirname, '..', ...segments), 'utf8');

const readProductDetailSurface = () => [
  readFrontend('pages', 'ProductDetail.tsx'),
  readFrontend('pages', 'productDetailGallery.tsx'),
  readFrontend('pages', 'productDetailSummary.tsx'),
  readFrontend('pages', 'productDetailBuyBar.tsx'),
  readFrontend('pages', 'productDetailContent.tsx'),
  readFrontend('pages', 'productDetailRecommendations.tsx'),
  readFrontend('pages', 'productDetailHelpers.tsx'),
  readFrontend('pages', 'productDetailShell.tsx'),
].join('\n');

const readProductListSurface = () => [
  readFrontend('pages', 'ProductList.tsx'),
  readFrontend('pages', 'productListShellPanels.tsx'),
].join('\n');

const readProfileSurface = () => [
  readFrontend('pages', 'Profile.tsx'),
  readFrontend('pages', 'profileShellPanels.tsx'),
  readFrontend('pages', 'profileOrdersPanel.tsx'),
  readFrontend('pages', 'profileAddressesPanel.tsx'),
  readFrontend('pages', 'profilePetsPanel.tsx'),
  readFrontend('pages', 'profileOrderDetailModal.tsx'),
  readFrontend('pages', 'profileReturnModals.tsx'),
  readFrontend('pages', 'profilePaymentModal.tsx'),
  readFrontend('pages', 'profileInfoPanel.tsx'),
  readFrontend('pages', 'profileAccountModals.tsx'),
].join('\n');

describe('commercial SEO contracts', () => {
  it('keeps storefront pages on document meta + structured data utilities', () => {
    const home = readFrontend('pages', 'Home.tsx');
    const productList = readProductListSurface();
    const productDetail = readFrontend('pages', 'ProductDetail.tsx');
    const couponCenter = readFrontend('pages', 'CouponCenter.tsx');
    const indexHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
    const heroPreload = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'home-hero-preload.js'), 'utf8');

    expect(home).toContain("from '../hooks/useDocumentMeta'");
    expect(home).toContain('buildWebsiteStructuredData');
    expect(home).toContain("jsonLdId: 'website-home'");

    expect(productList).toContain("from '../hooks/useDocumentMeta'");
    expect(productList).toContain('pages.productList.seoDescription');
    expect(productList).toContain('buildItemListStructuredData');
    expect(productList).toContain('product-list__checkoutPathThumb');
    expect(productList).toContain('loading="lazy"');

    expect(productDetail).toContain('buildProductStructuredData');
    expect(productDetail).toContain('buildBreadcrumbStructuredData');
    expect(productDetail).toContain("type: product ? 'product' : 'website'");
    expect(productDetail).toContain('enabled: !loading');
    expect(productDetail).toContain('noIndex: Boolean(loadError) || !product');
    expect(productDetail).toContain('sku: selectedVariant?.sku || undefined');

    const petFinder = readFrontend('pages', 'PetFinder.tsx');
    const petGallery = readFrontend('pages', 'PetGallery.tsx');
    expect(petFinder).toContain('buildBreadcrumbStructuredData');
    expect(petFinder).toContain("jsonLdId: 'pet-finder-breadcrumb'");
    expect(petGallery).toContain('buildBreadcrumbStructuredData');
    expect(petGallery).toContain("jsonLdId: 'pet-gallery-breadcrumb'");

    expect(couponCenter).toContain('pages.coupons.seoDescription');
    expect(couponCenter).toContain('useDocumentMeta');

    expect(indexHtml).toContain('property="og:image"');
    expect(indexHtml).toContain('https://petsanything.com/logo512.png');
    expect(indexHtml).toContain('https://petsanything.com/');
    expect(indexHtml).toMatch(/rel="canonical"[^>]*https:\/\/petsanything\.com\//);
    expect(indexHtml).toContain('name="twitter:image"');
    expect(indexHtml).toContain('images.unsplash.com');
    expect(indexHtml).toContain('rel="preconnect"');
    expect(heroPreload).toContain('assets/home/hero-mobile-pet.webp');
    expect(heroPreload).toContain('assets/home/hero-dog.webp');
  });

  it('keeps product offers Mexico-first with areaServed and Spanish language', () => {
    const structured = readFrontend('utils', 'structuredData.ts');
    expect(structured).toContain("availableLanguage: 'es-MX'");
    expect(structured).toMatch(/data\.offers = \{[\s\S]*?areaServed:[\s\S]*?name: 'MX'/);
    expect(structured).toMatch(/data\.offers = \{[\s\S]*?availableLanguage: 'es-MX'/);
  });

  it('keeps website structured data Mexico-first with Organization publisher', () => {
    const structured = readFrontend('utils', 'structuredData.ts');
    expect(structured).toContain("inLanguage: 'es-MX'");
    expect(structured).toContain("'@type': 'Organization'");
    expect(structured).toContain('logo: publisherLogo');
    expect(structured).toContain('areaServed');
    expect(structured).toContain("name: 'MX'");
    expect(structured).toContain('publisher');
    expect(structured).toContain('availability: itemAvailability');
  });

  it('keeps JSON-LD serialization XSS-safe', () => {
    const source = readFrontend('utils', 'documentMeta.ts');
    expect(source).toContain(".replace(/</g, '\\\\u003c')");
  });

  it('keeps public legal pages indexable with document meta', () => {
    const legal = readFrontend('pages', 'LegalPage.tsx');
    expect(legal).toContain('useDocumentMeta');
    expect(legal).toContain("const path = isTerms ? '/terms' : '/privacy'");
    expect(legal).toContain('path,');
    expect(legal).not.toContain('noIndex: true');
  });

  it('keeps private commerce routes noindexed', () => {
    [
      'Cart.tsx',
      'Checkout.tsx',
      'Profile.tsx',
      'PaymentInstructions.tsx',
      'Login.tsx',
      'Register.tsx',
      'ForgotPassword.tsx',
      'Wishlist.tsx',
      'OrderTracking.tsx',
      'NotFound.tsx',
      'Notifications.tsx',
      'BrowsingHistory.tsx',
      'StockAlerts.tsx',
      'ProductCompare.tsx',
    ].forEach((page) => {
      const source = readFrontend('pages', page);
      expect(source).toContain('useDocumentMeta');
      expect(source).toContain('noIndex: true');
    });
  });

  it('keeps private commerce routes out of robots.txt and public sitemap', () => {
    const robots = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'robots.txt'), 'utf8');
    const sitemap = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'sitemap.xml'), 'utf8');
    const sitemapController = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'src', 'main', 'java', 'com', 'example', 'shop', 'controller', 'SitemapController.java'),
      'utf8',
    );

    [
      '/cart',
      '/checkout',
      '/profile',
      '/login',
      '/register',
      '/wishlist',
      '/admin',
      '/payment',
      '/history',
      '/stock-alerts',
      '/compare',
    ].forEach((route) => {
      expect(robots).toContain(`Disallow: ${route}`);
      expect(sitemap).not.toContain(route);
      expect(sitemapController).not.toContain(`"${route}"`);
    });

    // NoIndex routes must never be submitted in either static or dynamic sitemaps.
    ['/track-order', '/notifications', '/forgot-password'].forEach((noIndexRoute) => {
      expect(sitemap).not.toContain(noIndexRoute);
      expect(sitemapController).not.toContain(`"${noIndexRoute}"`);
    });

    expect(robots).toContain('Sitemap:');
    expect(sitemap).toContain('/products');
    expect(sitemap).toContain('/coupons');
    expect(sitemap).toContain('/privacy');
    expect(sitemap).toContain('/terms');
    expect(robots).toContain('Allow: /products/');
    expect(robots).toContain('Allow: /privacy');
    expect(robots).toContain('Allow: /terms');

    const securityTxt = fs.readFileSync(
      path.join(__dirname, '..', '..', 'public', '.well-known', 'security.txt'),
      'utf8',
    );
    expect(securityTxt).toContain('Canonical: https://petsanything.com/.well-known/security.txt');
    expect(securityTxt).toContain('Contact: https://petsanything.com/');
    expect(securityTxt).toContain('Policy: https://petsanything.com/privacy');
    expect(securityTxt).not.toContain('686888666.xyz');
  });

  it('keeps product detail and profile tabs URL-synced for shareable commercial deep links', () => {
    const productDetail = readProductDetailSurface();
    const profile = readProfileSurface();

    expect(productDetail).toContain('useSearchParams');
    expect(productDetail).toContain('normalizeProductDetailTab');
    expect(productDetail).toContain('openProductDetailTab');
    expect(productDetail).toContain('detailActiveTab');
    expect(productDetail).toContain('role="tablist"');
    expect(productDetail).toContain('role="tab"');
    expect(productDetail).toContain('handleRovingTablistKeyDown');
    expect(productDetail).toContain("key: 'details'");
    expect(productDetail).toContain("key: 'specs'");
    expect(productDetail).toContain("key: 'service'");
    expect(productDetail).not.toContain('defaultActiveKey="1"');

    expect(profile).toContain('syncProfileTabToUrl');
    expect(profile).toContain('openProfileTab');
    expect(profile).toContain('role="tablist"');
    expect(profile).toContain('handleRovingTablistKeyDown');
    expect(profile).not.toContain('onChange={setProfileActiveTab}');
  });
});
