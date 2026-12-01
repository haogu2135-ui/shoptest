import fs from 'fs';
import path from 'path';

const readFrontend = (...segments: string[]) =>
  fs.readFileSync(path.join(__dirname, '..', ...segments), 'utf8');

const readCheckoutPage = () => readFrontend('pages', 'Checkout.tsx');

const readCheckoutSurface = () => [
  readCheckoutPage(),
  readFrontend('utils', 'checkoutHelpers.ts'),
  readFrontend('hooks', 'useCheckoutDerivedTotals.ts'),
  readFrontend('components', 'checkout', 'CheckoutMainShell.tsx'),
  readFrontend('components', 'checkout', 'CheckoutFormSections.tsx'),
  readFrontend('components', 'checkout', 'CheckoutShellStates.tsx'),
  readFrontend('components', 'checkout', 'CheckoutConversionSections.tsx'),
].join('\n');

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
  readFrontend('utils', 'profileHelpers.ts'),
  readFrontend('hooks', 'useProfilePaymentActions.ts'),
  readFrontend('hooks', 'useProfileAddressActions.ts'),
  readFrontend('hooks', 'useProfilePetActions.ts'),
  readFrontend('hooks', 'useProfileAccountActions.ts'),
  readFrontend('hooks', 'useProfileOrderActions.ts'),
  readFrontend('hooks', 'useProfileSessionData.ts'),
  readFrontend('hooks', 'useProfilePaymentReturn.ts'),
].join('\n');

const readCartSurface = () => [
  readFrontend('pages', 'Cart.tsx'),
  readFrontend('pages', 'cartHelpers.ts'),
  readFrontend('pages', 'cartShellStates.tsx'),
  readFrontend('pages', 'cartConversionPanels.tsx'),
  readFrontend('pages', 'cartLineItems.tsx'),
  readFrontend('pages', 'cartSavedPanel.tsx'),
  readFrontend('pages', 'cartOverviewPanels.tsx'),
  readFrontend('hooks', 'useCartSessionData.ts'),
  readFrontend('hooks', 'useCartQuantitySync.ts'),
  readFrontend('hooks', 'useCartItemMutations.ts'),
  readFrontend('hooks', 'useCartQuantityActions.ts'),
  readFrontend('hooks', 'useCartRecoveryAdds.ts'),
  readFrontend('hooks', 'useCartCheckoutSubmit.ts'),
].join('\n');

const readPaymentInstructionsSurface = () => [
  readFrontend('pages', 'PaymentInstructions.tsx'),
  readFrontend('pages', 'paymentInstructionsPanels.tsx'),
  readFrontend('pages', 'paymentInstructionsStickyBars.tsx'),
].join('\n');

const readProductListSurface = () => [
  readFrontend('pages', 'ProductList.tsx'),
  readFrontend('pages', 'productListHelpers.ts'),
  readFrontend('pages', 'productListCard.tsx'),
  readFrontend('pages', 'productListPanels.tsx'),
  readFrontend('pages', 'productListModals.tsx'),
  readFrontend('pages', 'productListShellPanels.tsx'),
  readFrontend('hooks', 'useProductListCatalog.ts'),
  readFrontend('hooks', 'useProductListProductActions.ts'),
  readFrontend('hooks', 'useProductListSessionData.ts'),
  readFrontend('hooks', 'useProductListNavigation.ts'),
  readFrontend('hooks', 'useProductListDerivedCatalog.ts'),
].join('\n');

const readHomeSurface = () => [
  readFrontend('pages', 'Home.tsx'),
  readFrontend('pages', 'homeHelpers.tsx'),
  readFrontend('pages', 'homeShellStates.tsx'),
  readFrontend('pages', 'homeFirstFoldPanels.tsx'),
  readFrontend('pages', 'homeProductPanels.tsx'),
  readFrontend('hooks', 'useHomeCatalog.ts'),
  readFrontend('hooks', 'useHomeProductActions.ts'),
].join('\n');


const readOrderTrackingSurface = () => [
  readFrontend('pages', 'OrderTracking.tsx'),
  readFrontend('pages', 'orderTrackingHelpers.ts'),
  readFrontend('pages', 'orderTrackingPanels.tsx'),
].join('\n');

const readCouponCenterSurface = () => [
  readFrontend('pages', 'CouponCenter.tsx'),
  readFrontend('pages', 'couponCenterPageHelpers.ts'),
  readFrontend('pages', 'couponCenterShellStates.tsx'),
  readFrontend('pages', 'couponCenterPanels.tsx'),
].join('\n');

const readWishlistSurface = () => [
  readFrontend('pages', 'Wishlist.tsx'),
  readFrontend('pages', 'wishlistHelpers.ts'),
  readFrontend('pages', 'wishlistPanels.tsx'),
].join('\n');

const readLoginSurface = () => [
  readFrontend('pages', 'Login.tsx'),
  readFrontend('pages', 'loginHelpers.ts'),
  readFrontend('pages', 'loginPanels.tsx'),
].join('\n');

const readRegisterSurface = () => [
  readFrontend('pages', 'Register.tsx'),
  readFrontend('pages', 'registerHelpers.ts'),
  readFrontend('pages', 'registerPanels.tsx'),
].join('\n');

const readForgotPasswordSurface = () => [
  readFrontend('pages', 'ForgotPassword.tsx'),
  readFrontend('pages', 'forgotPasswordHelpers.ts'),
  readFrontend('pages', 'forgotPasswordPanels.tsx'),
].join('\n');

const readNotificationsSurface = () => [
  readFrontend('pages', 'Notifications.tsx'),
  readFrontend('pages', 'notificationsHelpers.ts'),
  readFrontend('pages', 'notificationsPanels.tsx'),
].join('\n');

const readBrowsingHistorySurface = () => [
  readFrontend('pages', 'BrowsingHistory.tsx'),
  readFrontend('pages', 'browsingHistoryHelpers.ts'),
  readFrontend('pages', 'browsingHistoryPanels.tsx'),
].join('\n');

const readStockAlertsSurface = () => [
  readFrontend('pages', 'StockAlerts.tsx'),
  readFrontend('pages', 'stockAlertsHelpers.ts'),
  readFrontend('pages', 'stockAlertsPanels.tsx'),
].join('\n');

const readProductCompareSurface = () => [
  readFrontend('pages', 'ProductCompare.tsx'),
  readFrontend('pages', 'productCompareHelpers.ts'),
  readFrontend('pages', 'productComparePanels.tsx'),
].join('\n');


const readPageSurface = (dir: string, name: string) => {
  if (name === 'Cart.tsx') return readCartSurface();
  if (name === 'Checkout.tsx') return readCheckoutSurface();
  if (name === 'CouponCenter.tsx') return readCouponCenterSurface();
  if (name === 'OrderTracking.tsx') return readOrderTrackingSurface();
  if (name === 'PaymentInstructions.tsx') return readPaymentInstructionsSurface();
  if (name === 'ProductDetail.tsx') return readProductDetailSurface();
  if (name === 'Home.tsx') return readHomeSurface();
  if (name === 'ProductList.tsx') return readProductListSurface();
  if (name === 'Profile.tsx') return readProfileSurface();
  if (name === 'Wishlist.tsx') return readWishlistSurface();
  if (name === 'Login.tsx') return readLoginSurface();
  if (name === 'Register.tsx') return readRegisterSurface();
  if (name === 'ForgotPassword.tsx') return readForgotPasswordSurface();
  if (name === 'Notifications.tsx') return readNotificationsSurface();
  if (name === 'BrowsingHistory.tsx') return readBrowsingHistorySurface();
  if (name === 'StockAlerts.tsx') return readStockAlertsSurface();
  if (name === 'ProductCompare.tsx') return readProductCompareSurface();
  return readFrontend(dir, name);
};



describe('commercial performance contracts', () => {
  it('keeps multi-MB China town catalogs out of the client region loader', () => {
    const source = readFrontend('regionData.ts');
    expect(source).not.toContain("province-city-china/dist/town");
    expect(source).not.toContain('region-china-town');
    expect(source).not.toMatch(/webpackChunkName:\s*["']region-china-town["']/);
    expect(source).toContain('region-china-level');
    expect(source).toContain('region-mexico-municipalities');
    // Mexico-first ordering for ShopMX commercial market.
    expect(source).toContain('buildMexicoRegionData(mexicoMunicipalitiesModule.default)');
    expect(source).toContain('buildChinaRegionData(chinaLevelModule.default)');
    expect(source.indexOf('buildMexicoRegionData(mexicoMunicipalitiesModule.default)')).toBeLessThan(
      source.indexOf('buildChinaRegionData(chinaLevelModule.default)'),
    );
    // Spanish/English conversion path never fetches the China catalog.
    expect(source).toContain("normalizedLanguage === 'zh'");
    expect(source).toContain('regions = [mexico];');
    expect(source).not.toContain('warmChinaRegionInBackground');
  });

  it('keeps native mobile shell CSS out of the default App import graph', () => {
    const appSource = readFrontend('App.tsx');
    expect(appSource).not.toMatch(/^import '\.\/mobile-app\.css';/m);
    expect(appSource).toContain("import(/* webpackChunkName: \"mobile-app-css\" */ './mobile-app.css')");
    expect(appSource).toContain('loadMobileAppCss()');
    expect(appSource).toContain("reportNonBlockingError('App.loadMobileAppCss'");
  });

  it('keeps Chinese and English locale packs lazy while bundling Spanish as Mexico-first home pack', () => {
    const source = readFrontend('i18n.tsx');
    const adminLayoutSource = readFrontend('components', 'AdminLayout.tsx');
    const esStorefront = readFrontend('locales', 'es.json');
    const esAdmin = readFrontend('locales', 'es-admin-pages.json');
    // ShopMX commercial home is Spanish: ship storefront es with the shell to avoid EN→ES first-paint flash.
    expect(source).toMatch(/import esLocale from '\.\/locales\/es\.json'/);
    expect(source).toContain('Spanish storefront pack ships with the shell');
    // Admin Spanish namespaces stay out of anonymous LCP and load with the admin shell.
    expect(source).toContain('webpackChunkName: "i18n-es-admin"');
    expect(source).toContain('ensureAdminSpanishPack');
    expect(adminLayoutSource).toContain('ensureAdminSpanishPack');
    expect(adminLayoutSource).toContain('await ensureAdminSpanishPack()');
    // Admin chrome copy stays out of the anonymous Spanish storefront pack.
    expect(esStorefront).not.toContain('"adminLayout"');
    expect(esAdmin).toContain('"adminLayout"');
    // English is commercial fallback but code-split so the shell stays under commercial JS budgets.
    expect(source).not.toMatch(/^import enLocale from '\.\/locales\/en\.json';/m);
    expect(source).not.toMatch(/^import en from '\.\/locales\/en\.json';/m);
    expect(source).toContain('webpackChunkName: "i18n-en"');
    expect(source).not.toMatch(/^import zhLocale from '\.\/locales\/zh\.json';/m);
    expect(source).not.toMatch(/webpackChunkName:\s*["']i18n-es["']/);
    expect(source).toContain('webpackChunkName: "i18n-zh"');
    expect(source).toContain('ensureLanguagePack');
    expect(source).toContain('idleWarmEn');
  });

  it('keeps customer support widget and admin table CSS out of the default App import graph', () => {
    const appSource = readFrontend('App.tsx');
    const adminLayoutSource = readFrontend('components', 'AdminLayout.tsx');
    const indexSource = fs.readFileSync(path.join(__dirname, '..', 'index.tsx'), 'utf8');

    expect(appSource).not.toMatch(/^import CustomerSupportWidget from '\.\/components\/CustomerSupportWidget';/m);
    expect(appSource).toContain("import(/* webpackChunkName: \"customer-support-widget\" */ './components/CustomerSupportWidget')");
    expect(appSource).toContain('loadCustomerSupportWidget()');
    expect(appSource).not.toContain("import './styles/admin-table-selection.css'");
    expect(adminLayoutSource).toContain("import '../styles/admin-table-selection.css'");

    expect(indexSource).not.toMatch(/^import esES from 'antd\/locale\/es_ES';/m);
    expect(indexSource).not.toMatch(/^import zhCN from 'antd\/locale\/zh_CN';/m);
    expect(indexSource).toContain('antd-locale-zh');
    expect(indexSource).toContain('antd-locale-es');
    // ConfigProvider is deferred out of the static main entry graph for anonymous LCP.
    expect(indexSource).not.toMatch(/^import \{[^}]*\bConfigProvider\b[^}]*\} from 'antd';/m);
    expect(indexSource).toContain('webpackChunkName: "antd-config-provider"');
    expect(indexSource).toContain('loadConfigProvider');
    // AntD commercial theme overrides ship with ConfigProvider, not the App shell CSS.
    expect(indexSource).toContain('webpackChunkName: "antd-theme-overrides"');
    expect(indexSource).toContain('loadAntdThemeOverrides');
    expect(indexSource).toContain("import(/* webpackChunkName: \"antd-theme-overrides\" */ './styles/antd-theme-overrides.css')");
  });

  it('keeps admin API surface out of the storefront Navbar static import graph', () => {
    const navbarSource = readFrontend('components', 'Navbar.tsx');
    const apiIndexSource = readFrontend('api', 'index.ts');
    expect(apiIndexSource).toContain("export * from './core'");
    expect(apiIndexSource).not.toContain("from './admin'");
    expect(apiIndexSource).not.toContain('adminApi');
    expect(navbarSource).not.toMatch(/import \{[^}]*\badminApi\b[^}]*\} from '\.\.\/api'/);
    expect(navbarSource).toContain('webpackChunkName: "api-admin"');
    expect(navbarSource).toContain("'../api/admin'");
  });


  it('keeps Navbar and storefront API modules out of the App static import graph', () => {
    const appSource = readFrontend('App.tsx');
    const authSource = readFrontend('hooks', 'useAuth.ts');
    const apiIndexSource = readFrontend('api', 'index.ts');
    expect(appSource).not.toMatch(/^import Navbar from '\.\/components\/Navbar';/m);
    expect(appSource).toContain('webpackChunkName: "navbar"');
    expect(appSource).toContain('LazyNavbar');
    // Auth shell loads api/core asynchronously so anonymous LCP does not pay for axios + API surface.
    expect(authSource).not.toMatch(/^import \{[^}]*\buserApi\b[^}]*\} from '\.\.\/api\/core';/m);
    expect(appSource).not.toMatch(/^import \{[^}]*\buserApi\b[^}]*\} from '\.\/api\/core';/m);
    expect(authSource).toContain('webpackChunkName: "api-core"');
    expect(appSource).toContain('webpackChunkName: "api-core"');
    expect(appSource).toContain('webpackChunkName: "mobile-update-gate"');
    expect(appSource).toContain('LazyNativeMobileUpdateGate');
    expect(appSource).toContain('NativeMobileUpdateGateHost');
    expect(appSource).toContain("currentNativeMobilePlatform() !== 'android'");
    expect(apiIndexSource).toContain("export * from './storefront'");
    expect(apiIndexSource).toContain("export * from './core'");
  });


  it('keeps first-fold home product tiles on eager LCP-friendly loading', () => {
    const card = readFrontend('components', 'HomeProductCard.tsx');
    const home = readHomeSurface();
    expect(card).toContain('priority?: boolean');
    expect(card).toContain("loading={priority ? 'eager' : 'lazy'}");
    expect(card).toContain("fetchpriority: priority ? 'high' : 'auto'");
    expect(home).toContain('priority={index < 2}');
  });


  it('keeps home LCP hero art on WebP-first image-set with JPEG fallback', () => {
    const homePage = readFrontend('pages', 'Home.tsx');
    const home = readHomeSurface();
    const indexHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
    const heroVars = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'home-hero-vars.css'), 'utf8');
    // Public static CSS vars (not webpack-bundled) so hero paint does not wait on React inline styles.
    expect(indexHtml).toContain('home-hero-vars.css');
    expect(heroVars).toContain('Commercial LCP: static hero image-set vars');
    expect(heroVars).toContain('type("image/webp")');
    expect(heroVars).toContain('type("image/jpeg")');
    expect(heroVars).toContain('/assets/home/hero-mobile-pet.webp');
    expect(heroVars).toContain('/assets/home/hero-mobile-pet.jpg');
    expect(home).not.toContain('homeImageVariables');
    // Below-fold pet UGC gallery + social proof toast stay out of the initial Home JS graph.
    expect(homePage).toContain('webpackChunkName: "home-pet-gallery"');
    expect(homePage).toContain('LazyHomePetGallery');
    expect(homePage).toContain('webpackChunkName: "social-proof-toast"');
    expect(homePage).toContain('LazySocialProofToast');
    expect(homePage).not.toContain("import SocialProofToast from '../components/SocialProofToast'");
    // Home route keeps ant-design icons package out of the conversion path.
    expect(home).not.toContain('@ant-design/icons');
    expect(home).toContain('HomeIcon');
    expect(home).toContain('export const HI');
    expect(indexHtml).toContain('home-hero-preload.js');
  });

  it('only injects hero preloads on the home document path', () => {
    const indexHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
    const heroPreload = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'home-hero-preload.js'), 'utf8');

    expect(indexHtml).toContain('<script src="%PUBLIC_URL%/home-hero-preload.js"></script>');
    expect(heroPreload).toContain("var pathname = window.location.pathname.replace(/\\/+$/, '') || '/';");
    expect(heroPreload).toContain("if (pathname !== '/' && pathname !== '/index.html') return;");
    expect(heroPreload).toContain("link.rel = 'preload';");
    expect(heroPreload).toContain("link.as = 'image';");
    expect(heroPreload).toContain("link.setAttribute('fetchpriority', 'high');");
    expect(heroPreload).toContain("/assets/home/hero-mobile-pet.webp");
    expect(heroPreload).toContain("/assets/home/hero-dog.webp");
    expect(indexHtml).not.toMatch(/^\s*<link rel="preload"[^>]+hero-(?:mobile-pet|dog)\.webp/m);
  });


  it('keeps App shell free of static antd component imports', () => {
    const appSource = readFrontend('App.tsx');
    const appCss = readFrontend('App.css');
    const errorBoundarySource = readFrontend('components', 'ErrorBoundary.tsx');
    const accessibleMessageSource = readFrontend('utils', 'accessibleMessage.ts');
    // Shell CSS stays free of AntD class overrides (those load with ConfigProvider).
    expect(appCss).not.toContain('.ant-');
    expect(appSource).toContain("import './App.css'");
    expect(appSource).not.toMatch(/^import \{[^}]*\} from 'antd';/m);
    expect(appSource).not.toContain("from 'antd'");
    expect(appSource).not.toContain('@ant-design/icons');
    expect(appSource).toContain('ShellIcon');
    expect(errorBoundarySource).not.toContain("from 'antd'");
    expect(errorBoundarySource).not.toContain('@ant-design/icons');
    expect(appSource).toContain('shop-shell-btn');
    expect(appSource).toContain('app-route-loading__spinner');
    // accessibleMessage patches antd message via dynamic import only.
    expect(accessibleMessageSource).not.toMatch(/^import \{[^}]*\bmessage\b[^}]*\} from 'antd';/m);
    expect(accessibleMessageSource).toContain('webpackChunkName: "antd-message"');
    expect(accessibleMessageSource).toContain('installAccessibleMessageAnnouncer');
  });


  it('keeps useAuth free of static antd message imports', () => {
    const authSource = readFrontend('hooks', 'useAuth.ts');
    expect(authSource).not.toMatch(/^import \{[^}]*\bmessage\b[^}]*\} from 'antd';/m);
    expect(authSource).not.toContain("from 'antd'");
    expect(authSource).not.toContain('webpackChunkName: "antd-message"');
    expect(authSource).toContain('announceAccessibleMessage');
  });



  it('keeps ProductList and Cart free of static ant-design icons', () => {
    const productList = readFrontend('pages', 'ProductList.tsx');
    const cart = readCartSurface();
    const shopIcon = readFrontend('components', 'ShopIcon.tsx');
    expect(productList).not.toContain('@ant-design/icons');
    expect(cart).not.toContain('@ant-design/icons');
    expect(productList).toContain("from '../components/ShopIcon'");
    expect(cart).toContain("from '../components/ShopIcon'");
    expect(shopIcon).toContain('export const ShopIcon');
    expect(shopIcon).toContain('export const SI');
  });

  it('keeps Navbar and Checkout free of static ant-design icons', () => {
    const navbar = readFrontend('components', 'Navbar.tsx');
    const checkout = readCheckoutSurface();
    const shopIcon = readFrontend('components', 'ShopIcon.tsx');
    expect(navbar).not.toContain('@ant-design/icons');
    expect(checkout).not.toContain('@ant-design/icons');
    expect(navbar).toContain("from './ShopIcon'");
    expect(checkout).toContain("from '../components/ShopIcon'");
    expect(shopIcon).toContain('export const SI');
    expect(shopIcon).toMatch(/\bhome:\s*'/);
    expect(shopIcon).toMatch(/\bdownload:\s*'/);
    expect(shopIcon).toMatch(/\btruck:\s*'/);
  });

  it('keeps conversion funnel components free of static ant-design icons', () => {
    const files: Array<[string, string]> = [
      ['components', 'SearchBar.tsx'],
      ['components', 'HomeProductCard.tsx'],
      ['components', 'CartDrawer.tsx'],
      ['components', 'SocialProofToast.tsx'],
      ['components', 'CookieConsentBanner.tsx'],
      ['components', 'PageEmpty.tsx'],
      ['components', 'PageError.tsx'],
      ['components', 'AddOnAssistant.tsx'],
      ['components', 'Payment.tsx'],
      ['pages', 'ProductDetail.tsx'],
      ['pages', 'productDetailHelpers.tsx'],
      ['pages', 'Login.tsx'],
      ['pages', 'Register.tsx'],
    ];
    for (const [dir, name] of files) {
      const source = dir === 'pages' ? readPageSurface(dir, name) : readFrontend(dir, name);
      expect(source).not.toContain('@ant-design/icons');
      expect(source).toMatch(/from ['\"].*ShopIcon['\"]/);
    }

    const shopIcon = readFrontend('components', 'ShopIcon.tsx');
    expect(shopIcon).toMatch(/\bstar:\s*'/);
    expect(shopIcon).toMatch(/\bthunder:\s*'/);
    expect(shopIcon).toMatch(/\bwallet:\s*'/);
  });

  it('keeps storefront customer routes free of static ant-design icons', () => {
    const storefrontFiles: Array<[string, string]> = [
      ['components', 'CustomerSupportWidget.tsx'],
      ['components', 'HomePetGallery.tsx'],
      ['components', 'SeventeenTrackWidget.tsx'],
      ['components', 'ProductReview.tsx'],
      ['components', 'PetPersonalizedAssistant.tsx'],
      ['pages', 'Wishlist.tsx'],
      ['pages', 'OrderTracking.tsx'],
      ['pages', 'CouponCenter.tsx'],
      ['pages', 'Profile.tsx'],
      ['pages', 'PetFinder.tsx'],
      ['pages', 'PetGallery.tsx'],
      ['pages', 'PaymentInstructions.tsx'],
    ];
    for (const [dir, name] of storefrontFiles) {
      const source = dir === 'pages' ? readPageSurface(dir, name) : readFrontend(dir, name);
      expect(source).not.toContain('@ant-design/icons');
      expect(source).toMatch(/from ['"].*ShopIcon['"]/);
    }
    const paymentMethods = readFrontend('utils', 'paymentMethods.tsx');
    expect(paymentMethods).not.toContain('@ant-design/icons');
    expect(paymentMethods).toContain("from '../components/ShopIcon'");
  });


  it('keeps conversion routes free of static antd message imports', () => {
    const files: Array<[string, string]> = [
      ['pages', 'Home.tsx'],
      ['pages', 'ProductList.tsx'],
      ['pages', 'ProductDetail.tsx'],
      ['pages', 'Cart.tsx'],
      ['components', 'CartDrawer.tsx'],
    ];
    for (const [dir, name] of files) {
      const source = dir === 'pages' ? readPageSurface(dir, name) : readFrontend(dir, name);
      expect(source).not.toMatch(/^import \{[^}]*\bmessage\b[^}]*\} from 'antd';/m);
      expect(source).toContain('announceAccessibleMessage');
      expect(source).not.toMatch(/\bmessage\.(success|error|warning|info)\s*\(/);
    }
    // Checkout uses shell-safe announceAccessibleMessage (no static antd message import).
    const checkout = readCheckoutSurface();
    expect(checkout).toContain('announceAccessibleMessage');
    expect(checkout).toContain('showCheckoutMessage');
    expect(checkout).not.toMatch(/import \{[^}]*\bmessage\b[^}]*\} from 'antd'/);
    expect(checkout).not.toMatch(/\bmessage\.(success|error|warning|info)\s*\(/);
    expect(checkout).not.toMatch(/message\[type\]/);
  });


  it('keeps storefront auth and secondary routes free of static antd message imports', () => {
    const files: Array<[string, string]> = [
      ['pages', 'Login.tsx'],
      ['pages', 'Register.tsx'],
      ['pages', 'ForgotPassword.tsx'],
      ['pages', 'Wishlist.tsx'],
      ['pages', 'Profile.tsx'],
      ['pages', 'CouponCenter.tsx'],
      ['pages', 'OrderTracking.tsx'],
      ['components', 'Navbar.tsx'],
      ['components', 'CustomerSupportWidget.tsx'],
      ['components', 'Payment.tsx'],
    ];
    for (const [dir, name] of files) {
      const source = dir === 'pages' ? readPageSurface(dir, name) : readFrontend(dir, name);
      expect(source).not.toMatch(/^import \{[^}]*\bmessage\b[^}]*\} from 'antd';/m);
      expect(source).toContain('announceAccessibleMessage');
      expect(source).not.toMatch(/\bmessage\.(success|error|warning|info)\s*\(/);
    }
  });


  it('keeps Home free of static antd imports', () => {
    const homePage = readFrontend('pages', 'Home.tsx');
    const home = readHomeSurface();
    expect(homePage).not.toMatch(/^import \{[^}]*\} from 'antd';/m);
    expect(home).not.toContain("@ant-design/icons");
    expect(home).toContain('home-btn');
    expect(home).toContain('home-product-grid');
    expect(home).toContain('announceAccessibleMessage');
    expect(homePage).toContain("from '../hooks/useHomeCatalog'");
    expect(homePage).toContain("from '../hooks/useHomeProductActions'");
  });


  it('keeps ProductList result grid free of ant Row/Col tiles', () => {
    const productList = readProductListSurface();
    expect(productList).toContain('product-list__grid');
    expect(productList).toContain('product-list__gridItem');
    expect(productList).toContain('product-list__layout');
    expect(productList).toContain('product-list__sidebar');
    expect(productList).toContain('product-list__main');
    expect(productList).toContain('product-list__toolbarRow');
    expect(productList).not.toMatch(/gutter=\{\[16, 16\]\} className="product-list__grid"/);
    expect(productList).not.toMatch(/<Col xs=\{12\} sm=\{12\} md=\{8\} lg=\{6\}>/);
    expect(productList).not.toMatch(/\b(Row|Col)\b/);
    expect(productList).not.toMatch(/import \{[^}]*\b(Row|Col)\b[^}]*\} from 'antd'/);
  });

  it('keeps ProductDetail purchase shell free of ant Row/Col', () => {
    const productDetail = readProductDetailSurface();
    expect(productDetail).toContain('product-detail__layout');
    expect(productDetail).toContain('product-detail__gallery');
    expect(productDetail).toContain('product-detail__summary');
    expect(productDetail).not.toMatch(/\b(Row|Col)\b/);
    expect(productDetail).not.toMatch(/import \{[^}]*\b(Row|Col)\b[^}]*\} from 'antd'/);
  });

  it('keeps Wishlist and CouponCenter free of ant Row/Col grids', () => {
    const wishlist = readWishlistSurface();
    const coupons = readCouponCenterSurface();
    expect(wishlist).toContain('wishlist-page__grid');
    expect(wishlist).toContain('wishlist-page__gridItem');
    expect(wishlist).not.toMatch(/\b(Row|Col)\b/);
    expect(coupons).toContain('coupon-center-page__claimGrid');
    expect(coupons).toContain('coupon-center-page__claimItem');
    expect(coupons).not.toMatch(/\b(Row|Col)\b/);
  });

  it('keeps PetFinder free of ant Row/Col layout', () => {
    const petFinder = readFrontend('pages', 'PetFinder.tsx');
    expect(petFinder).toContain('pet-finder-page__finderShell');
    expect(petFinder).toContain('pet-finder-page__finderControls');
    expect(petFinder).toContain('pet-finder-page__recommendationGrid');
    expect(petFinder).toContain('pet-finder-page__recommendationItem');
    expect(petFinder).not.toMatch(/\b(Row|Col)\b/);
    expect(petFinder).not.toMatch(/import \{[^}]*\b(Row|Col)\b[^}]*\} from 'antd'/);
    expect(petFinder).not.toMatch(/import \{[^}]*\bImage\b[^}]*\} from 'antd'/);
    expect(petFinder).toContain('loading="lazy"');
  });

  it('keeps storefront customer pages free of ant Row/Col imports', () => {
    const customerPages = [
      'Home.tsx',
      'ProductList.tsx',
      'ProductDetail.tsx',
      'Cart.tsx',
      'Checkout.tsx',
      'Login.tsx',
      'Register.tsx',
      'Wishlist.tsx',
      'CouponCenter.tsx',
      'PetFinder.tsx',
      'ProductCompare.tsx',
      'BrowsingHistory.tsx',
      'OrderTracking.tsx',
      'Profile.tsx',
      'Notifications.tsx',
      'StockAlerts.tsx',
      'PetGallery.tsx',
      'ForgotPassword.tsx',
      'LegalPage.tsx',
      'NotFound.tsx',
      'PaymentInstructions.tsx',
    ];
    customerPages.forEach((page) => {
      const source = readFrontend('pages', page);
      expect(source).not.toMatch(/import \{[^}]*\b(Row|Col)\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<\s*Row\b|<\s*Col\b/);
    });
  });

  it('keeps secondary storefront media free of ant Image', () => {
    for (const page of ['PetFinder.tsx', 'ProductCompare.tsx', 'StockAlerts.tsx']) {
      const source = page === 'ProductCompare.tsx'
        ? readProductCompareSurface()
        : page === 'StockAlerts.tsx'
          ? readStockAlertsSurface()
          : readFrontend('pages', page);
      expect(source).not.toMatch(/import \{[^}]*\bImage\b[^}]*\} from 'antd'/);
      expect(source).toContain('loading="lazy"');
    }
  });

  it('keeps Cart free of ant Space layout wrappers', () => {
    const cart = readCartSurface();
    expect(cart).toContain('cart-page__productCell');
    expect(cart).toContain('cart-page__tableActions');
    expect(cart).toContain('cart-page__bulkActionsRow');
    expect(cart).toContain('cart-page__savedActions');
    expect(cart).not.toMatch(/\bSpace\b/);
    expect(cart).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
  });

  it('keeps Checkout free of ant Space layout wrappers', () => {
    const checkout = readCheckoutSurface();
    expect(checkout).toContain('checkout-page__paymentUnavailableActions');
    expect(checkout).toContain('checkout-page__paymentRecoveryActions');
    expect(checkout).toContain('checkout-page__stack');
    expect(checkout).toContain('checkout-page__giftBanner');
    expect(checkout).toContain('data-checkout-gift-reward-banner="true"');
    expect(checkout).toContain('ShopConfirm');
    expect(checkout).toContain('checkout-page__addressHeader');
    expect(checkout).not.toMatch(/\bSpace\b/);
    expect(checkout).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
  });

  it('keeps ProductList and Wishlist free of ant Space layout wrappers', () => {
    const productList = readProductListSurface();
    const wishlist = readWishlistSurface();
    expect(productList).toContain('product-list__filterStack');
    expect(productList).toContain('product-list__smartActions');
    expect(productList).not.toMatch(/\bSpace\b/);
    expect(wishlist).toContain('wishlist-page__metaTags');
    expect(wishlist).not.toMatch(/\bSpace\b/);
  });

  it('keeps ProductDetail and CouponCenter free of ant Space layout wrappers', () => {
    const productDetail = readFrontend('pages', 'ProductDetail.tsx');
    const coupons = readCouponCenterSurface();
    expect(productDetail).not.toMatch(/\bSpace\b/);
    expect(productDetail).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
    expect(coupons).not.toMatch(/\bSpace\b/);
    expect(coupons).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
  });

  it('keeps secondary storefront pages free of ant Space layout wrappers', () => {
    const pages = [
      'Register.tsx',
      'Notifications.tsx',
      'PetFinder.tsx',
      'StockAlerts.tsx',
      'ProductCompare.tsx',
      'PaymentInstructions.tsx',
      'OrderTracking.tsx',
      'Profile.tsx',
    ];
    pages.forEach((page) => {
      const source = readFrontend('pages', page);
      expect(source).not.toMatch(/\bSpace\b/);
      expect(source).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
    });
  });

  it('keeps auth pages free of static Typography imports', () => {
    const login = readLoginSurface();
    const register = readRegisterSurface();
    const forgot = readForgotPasswordSurface();
    expect(login).not.toMatch(/\bTypography\b/);
    expect(login).toContain('shopee-login-panel__title');
    expect(login).toContain('shopee-login-panel__subtitle');
    expect(register).not.toMatch(/\bTypography\b/);
    expect(register).toContain('register-page__heroTitle');
    expect(forgot).not.toMatch(/\bTypography\b/);
    expect(forgot).toContain('shopee-login-subtitle--h1');
  });

  it('keeps Checkout free of ant Spin and PetGallery free of ant Space', () => {
    const checkout = readCheckoutSurface();
    const gallery = readFrontend('pages', 'PetGallery.tsx');
    expect(checkout).not.toMatch(/\bSpin\b/);
    expect(checkout).toContain('checkout-page__spinner');
    expect(gallery).not.toMatch(/\bSpace\b/);
  });

  it('keeps Cart free of static Typography imports', () => {
    const cart = readCartSurface();
    expect(cart).not.toMatch(/\bTypography\b/);
    expect(cart).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(cart).toContain('cart-page__title');
    expect(cart).toContain('cart-page__text');
    expect(cart).not.toMatch(/<Title\b/);
    expect(cart).not.toMatch(/<Text\b/);
  });

  it('keeps ProductList free of static Typography imports', () => {
    const productList = readProductListSurface();
    expect(productList).not.toMatch(/\bTypography\b/);
    expect(productList).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(productList).toContain('product-list__text');
    expect(productList).not.toMatch(/<Text\b/);
    expect(productList).not.toMatch(/<Title\b/);
  });

  it('keeps Checkout free of static Typography imports', () => {
    const checkout = readCheckoutSurface();
    expect(checkout).not.toMatch(/\bTypography\b/);
    expect(checkout).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(checkout).toContain('checkout-page__title');
    expect(checkout).toContain('checkout-page__text');
    expect(checkout).not.toMatch(/<Text\b/);
    expect(checkout).not.toMatch(/<Title\b/);
  });

  it('keeps Wishlist free of ant Spin', () => {
    const wishlist = readWishlistSurface();
    expect(wishlist).not.toMatch(/\bSpin\b/);
    expect(wishlist).not.toMatch(/import \{[^}]*\bSpin\b[^}]*\} from 'antd'/);
    expect(wishlist).toContain('wishlist-page__spinner');
  });

  it('keeps Wishlist free of static Typography imports', () => {
    const wishlist = readWishlistSurface();
    expect(wishlist).not.toMatch(/\bTypography\b/);
    expect(wishlist).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(wishlist).toContain('wishlist-page__title');
    expect(wishlist).toContain('wishlist-page__text');
    expect(wishlist).not.toMatch(/<Text\b/);
    expect(wishlist).not.toMatch(/<Title\b/);
  });

  it('keeps CouponCenter free of static Typography imports', () => {
    const coupons = readCouponCenterSurface();
    expect(coupons).not.toMatch(/\bTypography\b/);
    expect(coupons).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(coupons).toContain('coupon-center-page__title');
    expect(coupons).toContain('coupon-center-page__text');
    expect(coupons).not.toMatch(/<Text\b/);
    expect(coupons).not.toMatch(/<Title\b/);
  });

  it('keeps ProductDetail free of static Typography imports', () => {
    const productDetail = readProductDetailSurface();
    expect(productDetail).not.toMatch(/\bTypography\b/);
    expect(productDetail).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(productDetail).toContain('product-detail-page__title');
    expect(productDetail).toContain('product-detail-page__text');
    expect(productDetail).not.toMatch(/<Text\b/);
    expect(productDetail).not.toMatch(/<Title\b/);
  });

  it('keeps OrderTracking free of static Typography imports', () => {
    const orderTracking = readOrderTrackingSurface();
    expect(orderTracking).not.toMatch(/\bTypography\b/);
    expect(orderTracking).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(orderTracking).toContain('order-tracking-page__title');
    expect(orderTracking).toContain('order-tracking-page__text');
    expect(orderTracking).not.toMatch(/<Text\b/);
    expect(orderTracking).not.toMatch(/<Title\b/);
  });

  it('keeps Notifications free of static Typography imports', () => {
    const notifications = readNotificationsSurface();
    expect(notifications).not.toMatch(/\bTypography\b/);
    expect(notifications).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(notifications).toContain('notifications-page__title');
    expect(notifications).toContain('notifications-page__text');
    expect(notifications).not.toMatch(/<Text\b/);
    expect(notifications).not.toMatch(/<Title\b/);
  });

  it('keeps PetFinder free of static Typography imports', () => {
    const petFinder = readFrontend('pages', 'PetFinder.tsx');
    expect(petFinder).not.toMatch(/\bTypography\b/);
    expect(petFinder).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(petFinder).toContain('pet-finder-page__title');
    expect(petFinder).toContain('pet-finder-page__text');
    expect(petFinder).not.toMatch(/<Text\b/);
    expect(petFinder).not.toMatch(/<Title\b/);
    expect(petFinder).not.toMatch(/<Paragraph\b/);
  });

  it('keeps Profile free of static Typography imports', () => {
    const profile = readProfileSurface();
    expect(profile).not.toMatch(/\bTypography\b/);
    expect(profile).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(profile).toContain('profile-page__title');
    expect(profile).toContain('profile-page__text');
    expect(profile).not.toMatch(/<Text\b/);
    expect(profile).not.toMatch(/<Title\b/);
  });

  it('keeps BrowsingHistory free of static Typography imports', () => {
    const page = readBrowsingHistorySurface();
    expect(page).not.toMatch(/\bTypography\b/);
    expect(page).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(page).toContain('browsing-history__title');
    expect(page).toContain('browsing-history__text');
    expect(page).not.toMatch(/<Text\b/);
    expect(page).not.toMatch(/<Title\b/);
    expect(page).not.toMatch(/Typography\.(Text|Title|Paragraph)/);
  });

  it('keeps LegalPage free of static Typography imports', () => {
    const page = readFrontend('pages', 'LegalPage.tsx');
    expect(page).not.toMatch(/\bTypography\b/);
    expect(page).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(page).toContain('legal-page__title');
    expect(page).toContain('legal-page__text');
    expect(page).not.toMatch(/<Text\b/);
    expect(page).not.toMatch(/<Title\b/);
    expect(page).not.toMatch(/Typography\.(Text|Title|Paragraph)/);
  });

  it('keeps StockAlerts free of static Typography imports', () => {
    const page = readStockAlertsSurface();
    expect(page).not.toMatch(/\bTypography\b/);
    expect(page).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(page).toContain('stock-alerts-page__title');
    expect(page).toContain('stock-alerts-page__text');
    expect(page).not.toMatch(/<Text\b/);
    expect(page).not.toMatch(/<Title\b/);
    expect(page).not.toMatch(/Typography\.(Text|Title|Paragraph)/);
  });

  it('keeps PaymentInstructions free of static Typography imports', () => {
    const page = readPaymentInstructionsSurface();
    expect(page).not.toMatch(/\bTypography\b/);
    expect(page).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(page).toContain('payment-instructions-page__title');
    expect(page).toContain('payment-instructions-page__text');
    expect(page).not.toMatch(/<Text\b/);
    expect(page).not.toMatch(/<Title\b/);
    expect(page).not.toMatch(/Typography\.(Text|Title|Paragraph)/);
  });

  it('keeps ProductCompare free of static Typography imports', () => {
    const page = readProductCompareSurface();
    expect(page).not.toMatch(/\bTypography\b/);
    expect(page).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(page).toContain('product-compare-page__title');
    expect(page).toContain('product-compare-page__text');
    expect(page).not.toMatch(/<Text\b/);
    expect(page).not.toMatch(/<Title\b/);
    expect(page).not.toMatch(/Typography\.(Text|Title|Paragraph)/);
  });

  it('keeps PetGallery free of static Typography imports', () => {
    const page = readFrontend('pages', 'PetGallery.tsx');
    expect(page).not.toMatch(/\bTypography\b/);
    expect(page).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(page).toContain('pet-gallery-page__title');
    expect(page).toContain('pet-gallery-page__text');
    expect(page).not.toMatch(/<Text\b/);
    expect(page).not.toMatch(/<Title\b/);
    expect(page).not.toMatch(/Typography\.(Text|Title|Paragraph)/);
  });

  it('keeps Checkout free of ant Result/List/Divider', () => {
    const checkout = readCheckoutSurface();
    expect(checkout).not.toMatch(/import \{[^}]*\bResult\b[^}]*\} from 'antd'/);
    expect(checkout).not.toMatch(/import \{[^}]*\bList\b[^}]*\} from 'antd'/);
    expect(checkout).not.toMatch(/import \{[^}]*\bDivider\b[^}]*\} from 'antd'/);
    expect(checkout).not.toMatch(/<Result\b/);
    expect(checkout).not.toMatch(/<List\b/);
    expect(checkout).not.toMatch(/List\.Item/);
    expect(checkout).not.toMatch(/<Divider\b/);
    expect(checkout).toContain('checkout-page__result');
    expect(checkout).toContain('checkout-page__resultTitle');
    expect(checkout).toContain('checkout-page__itemList');
    expect(checkout).toContain('checkout-page__divider');
  });

  it('keeps secondary storefront recovery pages free of ant Spin', () => {
    for (const [file, spinner] of [
      ['Notifications.tsx', 'notifications-page__spinner'],
      ['PetFinder.tsx', 'pet-finder-page__spinner'],
      ['PaymentInstructions.tsx', 'payment-instructions-page__spinner'],
      ['BrowsingHistory.tsx', 'browsing-history__spinner'],
      ['Profile.tsx', 'profile-page__spinner'],
    ] as const) {
      const source = readPageSurface('pages', file);
      expect(source).not.toMatch(/\bSpin\b/);
      expect(source).not.toMatch(/import \{[^}]*\bSpin\b[^}]*\} from 'antd'/);
      expect(source).toContain(spinner);
    }
  });

  it('keeps customer conversion lists free of ant List', () => {
    for (const [file, marker] of [
      ['ProductDetail.tsx', 'product-detail-page__itemList'],
      ['CouponCenter.tsx', 'coupon-wallet__itemList'],
      ['OrderTracking.tsx', 'order-tracking-page__itemList'],
      ['Profile.tsx', 'profile-page__itemList'],
      ['Notifications.tsx', 'notifications-page__itemList'],
      ['StockAlerts.tsx', 'stock-alerts__itemList'],
    ] as const) {
      const source = file === 'ProductDetail.tsx'
        ? readProductDetailSurface()
        : file === 'Profile.tsx'
          ? readProfileSurface()
          : file === 'CouponCenter.tsx'
            ? readCouponCenterSurface()
            : file === 'OrderTracking.tsx'
              ? readOrderTrackingSurface()
              : file === 'Notifications.tsx'
                ? readNotificationsSurface()
                : file === 'StockAlerts.tsx'
                  ? readStockAlertsSurface()
                  : readFrontend('pages', file);
      expect(source).not.toMatch(/import \{[^}]*\bList\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<List\b/);
      expect(source).not.toMatch(/List\.Item/);
      expect(source).toContain(marker);
    }
  });

  it('keeps NotFound free of ant Result', () => {
    const notFound = readFrontend('pages', 'NotFound.tsx');
    expect(notFound).not.toMatch(/\bResult\b/);
    expect(notFound).not.toMatch(/import \{[^}]*\bResult\b[^}]*\} from 'antd'/);
    expect(notFound).toContain('not-found-page__result');
    expect(notFound).toContain('not-found-page__resultExtra');
  });

  it('keeps conversion assistants free of ant Skeleton/Typography', () => {
    for (const [file, marker] of [
      ['AddOnAssistant.tsx', 'add-on-assistant__skeleton'],
      ['PetPersonalizedAssistant.tsx', 'pet-personalized-assistant__skeleton'],
    ] as const) {
      const source = readFrontend('components', file);
      expect(source).not.toMatch(/\bSkeleton\b/);
      expect(source).not.toMatch(/\bTypography\b/);
      expect(source).toContain(marker);
    }
  });

  it('keeps ProductReview free of ant List/Empty/Space/Typography', () => {
    const source = readFrontend('components', 'ProductReview.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bList\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<List\b/);
    expect(source).not.toMatch(/List\.Item/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).not.toMatch(/\bSpace\b/);
    expect(source).toContain('product-review__itemList');
  });

  it('keeps Payment, SearchBar, CookieConsent free of Space/Typography densify leftovers', () => {
    const payment = readFrontend('components', 'Payment.tsx');
    const search = readFrontend('components', 'SearchBar.tsx');
    const cookie = readFrontend('components', 'CookieConsentBanner.tsx');
    expect(payment).not.toMatch(/\bSpace\b/);
    expect(payment).not.toMatch(/\bTypography\b/);
    expect(payment).toContain('payment-modal__stack');
    expect(payment).toContain('ShopModal');
    expect(search).not.toMatch(/\bSpace\b/);
    expect(search).toContain('shop-search-bar');
    expect(cookie).not.toMatch(/\bTypography\b/);
    expect(cookie).toContain('cookie-consent-banner__text');
  });



  it('keeps Payment free of static ant Modal tags', () => {
    const source = readFrontend('components', 'Payment.tsx');
    expect(source).toContain('ShopModal');
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).not.toContain('Modal.confirm');
    expect(source).not.toMatch(/\bModal\b[^\n]*from 'antd'|from 'antd'[^\n]*\bModal\b/);
  });



  it('keeps HomePetGallery free of static ant Modal tags', () => {
    const source = readFrontend('components', 'HomePetGallery.tsx');
    expect(source).toContain('ShopModal');
    expect(source).toContain('pet-ugc-preview');
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).not.toMatch(/\bModal\b[^\n]*from 'antd'|from 'antd'[^\n]*\bModal\b/);
  });



  it('keeps CustomerSupportWidget free of static ant Modal tags', () => {
    const source = readFrontend('components', 'CustomerSupportWidget.tsx');
    expect(source).toContain('ShopModal');
    expect(source).toContain('customer-support-widget__orderModalRoot');
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
  });



  it('keeps CartDrawer free of static ant Popconfirm tags', () => {
    const source = readFrontend('components', 'CartDrawer.tsx');
    expect(source).toContain('ShopPopconfirm');
    expect(source).toContain('cart-drawer-popconfirm');
    expect(source).not.toMatch(/\bPopconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });



  it('keeps Cart page free of static ant Popconfirm tags', () => {
    const source = readCartSurface();
    expect(source).toContain('ShopPopconfirm');
    expect(source).toContain('cart-page-popconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps HomePetGallery free of static ant Popconfirm tags', () => {
    const source = readFrontend('components', 'HomePetGallery.tsx');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
  });


  it('keeps Profile free of static ant Popconfirm tags', () => {
    const source = readProfileSurface();
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });



  it('keeps core storefront pages free of static ant Popconfirm tags', () => {
    const pages = [
      'Cart.tsx',
      'Wishlist.tsx',
      'BrowsingHistory.tsx',
      'Notifications.tsx',
      'StockAlerts.tsx',
      'ProductCompare.tsx',
      'PetGallery.tsx',
      'Profile.tsx',
    ];
    pages.forEach((page) => {
      const source = page === 'Cart.tsx'
        ? readCartSurface()
        : page === 'Profile.tsx'
          ? readProfileSurface()
          : page === 'Wishlist.tsx'
            ? readWishlistSurface()
            : page === 'Notifications.tsx'
              ? readNotificationsSurface()
              : page === 'BrowsingHistory.tsx'
                ? readBrowsingHistorySurface()
                : page === 'StockAlerts.tsx'
                  ? readStockAlertsSurface()
                  : page === 'ProductCompare.tsx'
                    ? readProductCompareSurface()
                    : readFrontend('pages', page);
      expect(source).toContain('ShopPopconfirm');
      expect(source).not.toMatch(/<Popconfirm\b/);
      expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
    });
  });



  it('keeps Navbar free of static ant Select tags for language/currency', () => {
    const source = readFrontend('components', 'Navbar.tsx');
    expect(source).toContain('ShopSelect');
    expect(source).toContain('shop-nav__language');
    expect(source).toContain('shop-nav__currency');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });



  it('keeps ProductList free of static ant Select for sort/quick-add', () => {
    const source = readProductListSurface();
    expect(source).toContain('ShopSelect');
    expect(source).toContain('product-list__sortSelect');
    expect(source).toContain('product-list__quickAddSelect');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });

  it('keeps PetFinder free of static ant Select tags', () => {
    const source = readFrontend('pages', 'PetFinder.tsx');
    expect(source).toContain('ShopSelect');
    expect(source).toContain('pet-finder-page__fieldControl');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });


  it('keeps Profile free of static ant Select for pet/payment fields', () => {
    const source = readProfileSurface();
    expect(source).toContain('ShopSelect');
    expect(source).toContain('profile-payment-modal__methodSelect');
    expect(source).toContain('allowClear');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });

  it('keeps PetGallery free of static ant Modal tags', () => {
    const source = readFrontend('pages', 'PetGallery.tsx');
    expect(source).toContain('ShopModal');
    expect(source).toContain('pet-gallery-preview-root');
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
  });


  it('keeps OrderTracking free of static ant Modal tags', () => {
    const source = readOrderTrackingSurface();
    expect(source).toContain('ShopModal');
    expect(source).toContain('ShopConfirm');
    expect(source).toContain('order-tracking-page__returnModal');
    expect(source).not.toContain('Modal.confirm');
    expect(source).not.toMatch(/<Modal\b/);
  });

  it('keeps CouponCenter free of static ant Select for sort', () => {
    const source = readCouponCenterSurface();
    expect(source).toContain('ShopSelect');
    expect(source).toContain('coupon-claim-section__sort');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });

  it('keeps Checkout free of static ant Select for coupon', () => {
    const source = readCheckoutSurface();
    expect(source).toContain('ShopSelect');
    expect(source).toContain('checkout-page__couponSelect');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });

  it('keeps ProductReview free of static ant Select', () => {
    const source = readFrontend('components', 'ProductReview.tsx');
    expect(source).toContain('ShopSelect');
    expect(source).toContain('product-review__orderSelect');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });


  it('keeps CustomerSupportWidget session picker on ShopSelect', () => {
    const source = readFrontend('components', 'CustomerSupportWidget.tsx');
    expect(source).toContain('ShopSelect');
    expect(source).toContain('customer-support-widget__sessionSelect');
    expect(source).toContain('customer-support-widget__orderSelect');
  });


  it('keeps CustomerSupportWidget free of static ant Select tags', () => {
    const source = readFrontend('components', 'CustomerSupportWidget.tsx');
    expect(source).toContain('ShopSelect');
    expect(source).toContain('customer-support-widget__orderSelect');
    expect(source).toContain('customer-support-widget__sessionSelect');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });

  it('keeps Checkout free of Modal.confirm', () => {
    const source = readCheckoutSurface();
    expect(source).toContain('ShopConfirm');
    expect(source).toContain('checkout-page__rollbackConfirmModal');
    expect(source).not.toContain('Modal.confirm');
    expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
  });

  it('keeps OrderTracking free of Modal.confirm', () => {
    const source = readOrderTrackingSurface();
    expect(source).toContain('ShopConfirm');
    expect(source).toContain('order-tracking-page__rollbackConfirmModal');
    expect(source).not.toContain('Modal.confirm');
    expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
  });

  it('keeps Profile free of Modal.confirm', () => {
    const source = readProfileSurface();
    expect(source).toContain('ShopConfirm');
    expect(source).toContain('profile-page__receiptConfirmModal');
    expect(source).not.toContain('Modal.confirm');
    expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
  });






  it('keeps PageEmpty and PageError free of ant Empty/Result', () => {
    const pageEmpty = readFrontend('components', 'PageEmpty.tsx');
    const pageError = readFrontend('components', 'PageError.tsx');
    expect(pageEmpty).not.toMatch(/\bEmpty\b/);
    expect(pageEmpty).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(pageEmpty).toContain('page-feedback__empty');
    expect(pageError).not.toMatch(/\bResult\b/);
    expect(pageError).not.toMatch(/import \{[^}]*\bResult\b[^}]*\} from 'antd'/);
    expect(pageError).toContain('page-feedback__result');
  });

  it('keeps CartDrawer free of ant List/Empty/Space/Typography', () => {
    const source = readFrontend('components', 'CartDrawer.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bList\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<List\b/);
    expect(source).not.toMatch(/List\.Item/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).not.toMatch(/\bSpace\b/);
    expect(source).not.toMatch(/\bTypography\b/);
    expect(source).toContain('cart-drawer__itemList');
    expect(source).toContain('cart-drawer__emptyPanel');
  });

  it('keeps Cart free of ant Table/Empty', () => {
    const source = readCartSurface();
    expect(source).not.toMatch(/import \{[^}]*\bTable\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Table\b/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).not.toMatch(/Empty\.PRESENTED/);
    expect(source).toContain('cart-page__tableHead');
    expect(source).toContain('cart-page__tableRow');
    expect(source).toContain('cart-page__productCell');
    expect(source).toContain('cart-page__tableActions');
    expect(source).toContain('cart-page__emptyPanelInner');
    expect(source).toContain('cart-page__savedEmptyInner');
  });


  it('keeps CustomerSupportWidget free of ant List/Empty/Space/Spin/Typography', () => {
    const source = readFrontend('components', 'CustomerSupportWidget.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bList\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bSpin\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<List\b/);
    expect(source).not.toMatch(/List\.Item/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).not.toMatch(/<Space\b/);
    expect(source).not.toMatch(/<Spin\b/);
    expect(source).not.toMatch(/\bTypography\b/);
    expect(source).toContain('customer-support-widget__messageList');
    expect(source).toContain('customer-support-widget__emptyDescription');
    expect(source).toContain('customer-support-widget__spinner');
    expect(source).toContain('customer-support-widget__stack');
    expect(source).toContain('customer-support-widget__text');
  });


  it('keeps OrderTracking free of ant Descriptions/Empty', () => {
    const source = readOrderTrackingSurface();
    expect(source).not.toMatch(/import \{[^}]*\bDescriptions\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Descriptions\b/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).toContain('order-tracking-page__descList');
    expect(source).toContain('order-tracking-page__emptyPanel');
  });

  it('keeps PaymentInstructions free of ant Descriptions', () => {
    const source = readPaymentInstructionsSurface();
    expect(source).not.toMatch(/import \{[^}]*\bDescriptions\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Descriptions\b/);
    expect(source).toContain('payment-instructions-page__descList');
  });

  it('keeps Profile free of ant Descriptions', () => {
    const source = readProfileSurface();
    expect(source).not.toMatch(/import \{[^}]*\bDescriptions\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Descriptions\b/);
    expect(source).toContain('profile-page__descList');
    expect(source).toContain('profile-order-detail__descriptions');
    expect(source).toContain('profile-payment-detail__descriptions');
  });


  it('keeps PetGallery free of ant Statistic', () => {
    const source = readFrontend('pages', 'PetGallery.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bStatistic\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Statistic\b/);
    expect(source).toContain('pet-gallery-hero__stat');
    expect(source).toContain('pet-gallery-hero__statValue');
  });

  it('keeps BrowsingHistory free of ant Empty', () => {
    const source = readBrowsingHistorySurface();
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).toContain('browsing-history__emptyPanel');
    expect(source).toContain('browsing-history__emptyDescription');
  });

  it('keeps ProductRichDetail free of ant Empty/Typography', () => {
    const source = readFrontend('components', 'ProductRichDetail.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).not.toMatch(/\bTypography\b/);
    expect(source).toContain('product-rich-detail__empty');
    expect(source).toContain('product-rich-detail__text');
  });

  it('keeps NativeMobileUpdateGate free of ant Space/Typography', () => {
    const source = readFrontend('components', 'NativeMobileUpdateGate.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Space\b/);
    expect(source).not.toMatch(/\bTypography\b/);
    expect(source).toContain('shop-mobile-update-modal__stack');
    expect(source).toContain('shop-mobile-update-modal__actions');
  });


  it('keeps NativeMobileUpdateGate free of static ant Modal tags', () => {
    const source = readFrontend('components', 'NativeMobileUpdateGate.tsx');
    expect(source).toContain('ShopModal');
    expect(source).toContain('shop-mobile-update-modal-root');
    expect(source).toContain('closable={!updateRequired}');
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
  });




  it('keeps SeventeenTrackWidget free of ant Empty/Space/Typography', () => {
    const source = readFrontend('components', 'SeventeenTrackWidget.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).not.toMatch(/<Space\b/);
    expect(source).not.toMatch(/\bTypography\b/);
    expect(source).toContain('seventeen-track-widget__emptyPanel');
    expect(source).toContain('seventeen-track-widget__recoveryActions');
    expect(source).toContain('seventeen-track-widget__muted');
  });

  it('keeps ProductRichDetailEditor free of ant Empty/Space/Typography', () => {
    const source = readFrontend('components', 'ProductRichDetailEditor.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Empty\b/);
    expect(source).not.toMatch(/<Space\b/);
    expect(source).not.toMatch(/\bTypography\b/);
    expect(source).toContain('product-rich-detail-editor__emptyPanel');
    expect(source).toContain('product-rich-detail-editor__toolbar');
    expect(source).toContain('product-rich-detail-editor__mediaFields');
  });

  it('keeps ProductList product cards free of ant Card shell', () => {
    const source = readProductListSurface();
    expect(source).not.toContain('Card.Meta');
    expect(source).not.toMatch(/className="product-list__card"[\s\S]*?cover=/);
    expect(source).toContain('className="product-list__card"');
    expect(source).toContain('product-list__cover');
    expect(source).toContain('product-list__body');
    expect(source).toContain('product-list__actions');
    expect(source).toContain('product-list__metaTitle');
    expect(source).toContain('product-list__actionItem--primary');
    expect(source).toContain('<article');
  });

  it('keeps Wishlist free of ant Card shell', () => {
    const source = readWishlistSurface();
    expect(source).not.toMatch(/import \{[^}]*\bCard\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Card\b/);
    expect(source).toContain('wishlist-page__cover');
    expect(source).toContain('wishlist-page__body');
    expect(source).toContain('<article');
  });

  it('keeps ProductList free of ant Card shell', () => {
    const source = readProductListSurface();
    expect(source).not.toMatch(/import \{[^}]*\bCard\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Card\b/);
    expect(source).toContain('product-list__panel');
    expect(source).toContain('product-list__panelHead');
    expect(source).toContain('product-list__toolbar');
  });

  it('keeps StockAlerts free of ant Card shell', () => {
    const source = readStockAlertsSurface();
    expect(source).not.toMatch(/import \{[^}]*\bCard\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Card\b/);
    expect(source).toContain('stock-alerts__shell');
  });

  it('keeps ProductDetail free of ant Card shell', () => {
    const source = readProductDetailSurface();
    expect(source).not.toMatch(/import \{[^}]*\bCard\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Card\b/);
    expect(source).toContain('product-gallery-card');
    expect(source).toContain('product-summary-card');
    expect(source).toContain('product-recommendations__cover');
    expect(source).toContain('product-recommendations__body');
  });

  it('keeps conversion path pages free of ant Card shell', () => {
    for (const [dir, name, marker] of [
      ['pages', 'Cart.tsx', 'cart-page__savedCard'],
      ['pages', 'CouponCenter.tsx', 'coupon-claim-section'],
      ['pages', 'OrderTracking.tsx', 'order-tracking-page__lookupCard'],
      ['pages', 'PaymentInstructions.tsx', 'payment-instructions-page__card'],
      ['pages', 'ProductCompare.tsx', 'product-compare-page__shell'],
      ['pages', 'PetFinder.tsx', 'pet-finder-page__finderCard'],
    ] as const) {
      const source = readPageSurface(dir, name);
      expect(source).not.toMatch(/import \{[^}]*\bCard\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Card\b/);
      expect(source).toContain(marker);
    }
    const checkout = readCheckoutSurface();
    expect(checkout).not.toMatch(/import \{[^}]*\bCard\b[^}]*\} from 'antd'/);
    expect(checkout).not.toMatch(/<Card\b/);
    expect(checkout).toContain('checkout-page__sectionCard');
  });

  it('keeps ShopBreadcrumb free of ant Breadcrumb', () => {
    const source = readFrontend('components', 'ShopBreadcrumb.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bBreadcrumb\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Breadcrumb\b/);
    expect(source).toContain('shop-breadcrumb__list');
    expect(source).toContain('shop-breadcrumb__item');
    expect(source).toContain('<ol');
  });

  it('keeps ProductDetail free of static ant Breadcrumb', () => {
    const source = readProductDetailSurface();
    expect(source).not.toMatch(/import \{[^}]*\bBreadcrumb\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Breadcrumb\b/);
    expect(source).toContain('ShopBreadcrumb');
    expect(source).toContain('product-detail-breadcrumb');
  });

  it('keeps ShopSegmented free of ant Segmented', () => {
    const source = readFrontend('components', 'ShopSegmented.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bSegmented\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Segmented\b/);
    expect(source).toContain('shop-segmented__group');
    expect(source).toContain('shop-segmented__item');
    expect(source).toContain('role="radiogroup"');
  });

  it('keeps ProductDetail free of static ant Segmented', () => {
    const source = readProductDetailSurface();
    expect(source).not.toMatch(/import \{[^}]*\bSegmented\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Segmented\b/);
    expect(source).toContain('ShopSegmented');
    expect(source).toContain('product-purchase-mode');
  });

  it('keeps ShopRate free of ant Rate', () => {
    const source = readFrontend('components', 'ShopRate.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bRate\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Rate\b/);
    expect(source).toContain('shop-rate');
    expect(source).toContain('shop-rate__fill');
  });

  it('keeps ProductDetail free of static ant Rate', () => {
    const source = readProductDetailSurface();
    expect(source).not.toMatch(/import \{[^}]*\bRate\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Rate\b/);
    expect(source).toContain('ShopRate');
    expect(source).toContain('product-rating-row');
  });

  it('keeps ProductCompare free of static ant Rate', () => {
    const source = readProductCompareSurface();
    expect(source).not.toMatch(/import \{[^}]*\bRate\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Rate\b/);
    expect(source).toContain('ShopRate');
  });

  it('keeps ProductReview free of ant Rate', () => {
    const source = readFrontend('components', 'ProductReview.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bRate\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Rate\b/);
    expect(source).toContain('ShopRate');
  });

  it('keeps ProductList free of static ant Rate', () => {
    const source = readProductListSurface();
    expect(source).not.toMatch(/import \{[^}]*\bRate\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Rate\b/);
    expect(source).toContain('ShopRate');
  });






  it('keeps ProductCompare free of ant Table', () => {
    const source = readProductCompareSurface();
    expect(source).not.toMatch(/import \{[^}]*\bTable\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Table\b/);
    expect(source).toContain('product-compare__tableMatrix');
    expect(source).toContain('product-compare__tableCell');
    expect(source).toContain('product-compare__tableSticky');
    expect(source).toContain('data-label={compareAttributeHeader}');
  });




  it('keeps ProductCompare free of ant Spin', () => {
    const source = readProductCompareSurface();
    expect(source).not.toMatch(/\bSpin\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSpin\b[^}]*\} from 'antd'/);
    expect(source).toContain('product-compare__spinner');
  });

  it('keeps Checkout free of static antd message import', () => {
    const source = readCheckoutSurface();
    expect(source).not.toMatch(/import \{[^}]*\bmessage\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/message\[type\]/);
    expect(source).toContain('announceAccessibleMessage');
    expect(source).toContain('showCheckoutMessage');
  });

  it('keeps CouponCenter and PetGallery free of ant Skeleton', () => {
    const couponSource = readCouponCenterSurface();
    expect(couponSource).not.toMatch(/\bSkeleton\b/);
    expect(couponSource).not.toMatch(/import \{[^}]*\bSkeleton\b[^}]*\} from 'antd'/);
    expect(couponSource).toContain('coupon-center-page__skeleton');
    const petSource = readFrontend('pages', 'PetGallery.tsx');
    expect(petSource).not.toMatch(/\bSkeleton\b/);
    expect(petSource).not.toMatch(/import \{[^}]*\bSkeleton\b[^}]*\} from 'antd'/);
    expect(petSource).toContain('pet-gallery-skeleton');
  });



  it('keeps Profile free of static ant Cascader/DatePicker', () => {
    const source = readProfileSurface();
    expect(source).toContain('ShopCascader');
    expect(source).toContain('ShopDatePicker');
    expect(source).toContain('profile-pet-modal__field');
    expect(source).not.toMatch(/import \{[^}]*\bCascader\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Cascader\b/);
    expect(source).not.toMatch(/<DatePicker\b/);
  });

  it('keeps Checkout free of static ant Cascader', () => {
    const source = readCheckoutSurface();
    expect(source).toContain('ShopCascader');
    expect(source).toContain('checkoutRegionCascaderOpen');
    expect(source).toContain('checkout-region-cascader-popup');
    expect(source).not.toMatch(/import \{[^}]*\bCascader\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Cascader\b/);
  });

  it('keeps Payment free of static ant Radio', () => {
    const source = readFrontend('components', 'Payment.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bRadio\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Radio\b/);
    expect(source).toContain('role="radiogroup"');
    expect(source).toContain('role="radio"');
    expect(source).toContain('payment-modal__method');
    expect(source).toContain('payment-modal__method--selected');
  });

  it('keeps Profile free of static ant Modal tags', () => {
    const source = readProfileSurface();
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).toContain('ShopModal');
    expect(source).toContain('ShopConfirm');
    expect(source).not.toContain('Modal.confirm');
    expect(source).toContain('profile-order-detail-modalRoot');
  });

  it('keeps Profile free of static ant Tabs', () => {
    const source = readProfileSurface();
    expect(source).not.toMatch(/import \{[^}]*\bTabs\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Tabs\b/);
    expect(source).toContain('profile-tabs__nav');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('profile-panel-orders');
  });

  it('keeps Login free of static ant Tabs', () => {
    const source = readLoginSurface();
    expect(source).not.toMatch(/import \{[^}]*\bTabs\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Tabs\b/);
    expect(source).toContain('shopee-login-tabs__nav');
    expect(source).toContain('role="tablist"');
  });

  it('keeps ProductDetail free of static ant Tabs', () => {
    const source = readProductDetailSurface();
    expect(source).not.toMatch(/import \{[^}]*\bTabs\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Tabs\b/);
    expect(source).toContain('product-detail-tabs__nav');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('product-detail-tabs__tab');
  });

  it('keeps ShopDrawer free of ant Drawer', () => {
    const source = readFrontend('components', 'ShopDrawer.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bDrawer\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Drawer\b/);
    expect(source).toContain('shop-drawer__panel');
    expect(source).toContain('role="dialog"');
  });

  it('keeps Checkout free of static ant Radio', () => {
    const source = readCheckoutSurface();
    expect(source).not.toMatch(/import \{[^}]*\bRadio\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Radio\b/);
    expect(source).toContain('checkout-page__addressGroup');
    expect(source).toContain('checkout-page__addressChoice');
    expect(source).toContain('role="radiogroup"');
  });

  it('keeps ProductDetail free of static ant Carousel', () => {
    const source = readProductDetailSurface();
    expect(source).not.toMatch(/import \{[^}]*\bCarousel\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Carousel\b/);
    expect(source).toContain('product-recommendations__track--strip');
    expect(source).toContain('product-detail-thumbs--strip');
  });

  it('keeps ProductDetail gallery thumbs free of ant Carousel shell', () => {
    const source = readProductDetailSurface();
    expect(source).toContain('product-detail-thumbs--strip');
    expect(source).toMatch(/className="product-detail-thumbs product-detail-thumbs--strip"/);
    expect(source).not.toMatch(/product-detail-thumbs">\s*<Carousel\b/);
  });

  it('keeps ProductDetail free of static ant Radio', () => {
    const source = readProductDetailSurface();
    expect(source).not.toMatch(/import \{[^}]*\bRadio\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Radio\b/);
    expect(source).toContain('product-option-radio');
    expect(source).toContain('product-option-radio__option');
    expect(source).toContain('role="radiogroup"');
  });

  it('keeps ProductDetail free of static ant Modal', () => {
    const source = readProductDetailSurface();
    expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).toContain('ShopModal');
    expect(source).toContain('product-detail__imageModalRoot');
    expect(source).toContain('product-detail__sizeGuideModalRoot');
  });

  it('keeps PetFinder free of static ant Slider', () => {
    const source = readFrontend('pages', 'PetFinder.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bSlider\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Slider\b/);
    expect(source).toContain('ShopRangeSlider');
    expect(source).toContain('pet-finder-page__budgetSlider');
  });

  it('keeps ProductList free of static ant Slider', () => {
    const source = readProductListSurface();
    expect(source).not.toMatch(/import \{[^}]*\bSlider\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Slider\b/);
    expect(source).toContain('ShopRangeSlider');
    expect(source).toContain('product-list__priceSlider');
  });

  it('keeps ProductList free of static ant Pagination', () => {
    const source = readProductListSurface();
    expect(source).not.toMatch(/import \{[^}]*\bPagination\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Pagination\b/);
    expect(source).toContain('ShopPagination');
    expect(source).toContain('product-list__pagination');
  });

  it('keeps ProductList free of static ant Modal', () => {
    const source = readProductListSurface();
    expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Modal\b/);
    expect(source).toContain('ShopModal');
    expect(source).toContain('product-list__quickAddModalRoot');
    expect(source).toContain('product-list__previewModalRoot');
  });

  it('keeps ProductList free of static ant Drawer', () => {
    const source = readProductListSurface();
    expect(source).not.toMatch(/import \{[^}]*\bDrawer\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Drawer\b/);
    expect(source).toContain('ShopDrawer');
    expect(source).toContain('product-list__filterDrawerRoot');
  });

  it('keeps CartDrawer free of static ant Drawer', () => {
    const source = readFrontend('components', 'CartDrawer.tsx');
    expect(source).not.toMatch(/import \{[^}]*\bDrawer\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Drawer\b/);
    expect(source).toContain('ShopDrawer');
    expect(source).toContain('cart-drawer__root');
  });

  it('keeps Navbar free of static ant Dropdown', () => {
    const source = readFrontend('components', 'Navbar.tsx');
    expect(source).toContain('ShopDropdown');
    expect(source).toContain('shop-nav__dropdown-popup');
    expect(source).not.toMatch(/import \{[^}]*\bDropdown\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Dropdown\b/);
  });


  it('keeps Navbar free of static ant Badge', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../components/Navbar.tsx'), 'utf8');
    expect(source).toContain('ShopBadge');
    expect(source).not.toMatch(/import \{[^}]*\bBadge\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Badge\b/);
  });

  it('keeps Navbar free of static ant Input.Search', () => {
    const source = readFrontend('components', 'Navbar.tsx');
    expect(source).toContain('ShopSearchField');
    expect(source).toContain('shop-nav__searchField');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/Input\.Search|<Search\b/);
  });

  it('keeps SearchBar free of static ant Input', () => {
    const source = readFrontend('components', 'SearchBar.tsx');
    expect(source).toContain('ShopSearchField');
    expect(source).toContain('shop-search-bar');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });


  it('keeps ProductReview free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../components/ProductReview.tsx'), 'utf8');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/const \{ TextArea \} = Input|<TextArea\b|<Input\b/);
  });

  it('keeps ProductDetail free of static ant Input', () => {
    const source = readProductDetailSurface();
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea|Input\.Password/);
  });

  it('keeps CustomerSupportWidget free of static ant Input and Badge', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../components/CustomerSupportWidget.tsx'), 'utf8');
    expect(source).toContain('ShopTextArea');
    expect(source).toContain('ShopBadge');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bBadge\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea|<Badge\b/);
  });

  it('keeps CouponCenter free of static ant Input', () => {
    const source = readCouponCenterSurface();
    expect(source).toContain('ShopInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });

  it('keeps PaymentInstructions free of static ant Input', () => {
    const source = readPaymentInstructionsSurface();
    expect(source).toContain('ShopInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });

  it('keeps BrowsingHistory free of static ant Input', () => {
    const source = readBrowsingHistorySurface();
    expect(source).toContain('ShopInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });

  it('keeps SeventeenTrackWidget free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../components/SeventeenTrackWidget.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });

  it('keeps ProductList free of static ant Input.Search', () => {
    const source = readProductListSurface();
    expect(source).toContain('ShopSearchField');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/Input\.Search|<Input\b/);
  });

  it('keeps ConfigCenter free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ConfigCenter.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/const \{ TextArea \} = Input|<TextArea\b|<Input\b/);
  });

  it('keeps ProductRichDetailEditor free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../components/ProductRichDetailEditor.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/const \{ TextArea \} = Input|<TextArea\b|<Input\b/);
  });

  it('keeps OrderManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/OrderManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).toContain('ShopSearchField');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.Search|Input\.TextArea/);
  });

  it('keeps SupportManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/SupportManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSearchField');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.Search|Input\.TextArea/);
  });

  it('keeps ProductQuestionManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ProductQuestionManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSearchField');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.Search|Input\.TextArea/);
  });

  it('keeps BrandManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/BrandManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/const \{ TextArea \} = Input|<TextArea\b|<Input\b/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps NotificationManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/NotificationManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/const \{ TextArea \} = Input|<TextArea\b|<Input\b/);
  });

  it('keeps AnnouncementManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/AnnouncementManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/const \{ TextArea \} = Input|<TextArea\b|<Input\b/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps UserManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/UserManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea/);
  });

  it('keeps CouponManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/CouponManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps ReviewManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ReviewManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea/);
  });

  it('keeps LogisticsCarrierManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/LogisticsCarrierManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps PermissionManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/PermissionManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });

  it('keeps ProductManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ProductManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea|const \{ TextArea \} = Input|<TextArea\b/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps CategoryManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/CategoryManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/const \{ TextArea \} = Input|<TextArea\b|<Input\b/);
  });

  it('keeps BugManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/BugManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/const \{ TextArea \} = Input|<TextArea\b|<Input\b/);
  });

  it('keeps AlertManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/AlertManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps LogManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/LogManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });

  it('keeps SecurityAuditLogManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/SecurityAuditLogManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps IpBlacklistManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/IpBlacklistManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps PetGalleryManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/PetGalleryManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });

  it('keeps RegistryManagement free of static ant Input', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/RegistryManagement.tsx'), 'utf8');
    expect(source).toContain('ShopInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b/);
  });




  it('keeps OrderTracking free of static ant Input', () => {
    const source = readOrderTrackingSurface();
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import type \{ InputRef \} from 'antd\/es\/input'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea|Input\.Password/);
    expect(source).toContain('useRef<HTMLInputElement | null>(null)');
  });

  it('keeps CartDrawer free of static ant InputNumber', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../components/CartDrawer.tsx'), 'utf8');
    expect(source).toContain('ShopInputNumber');
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<InputNumber\b/);
  });

  it('keeps Profile free of static ant Input', () => {
    const source = readProfileSurface();
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopPasswordInput');
    expect(source).toContain('ShopTextArea');
    expect(source).toContain('ShopInputNumber');
    expect(source).toContain('ShopSearchField');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/import \{[^}]*\bInputNumber\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea|Input\.Password|Input\.Search|<InputNumber\b/);
  });

  it('keeps Checkout free of static ant Input', () => {
    const source = readCheckoutSurface();
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopTextArea');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.TextArea|Input\.Password/);
  });

  it('keeps Login free of static ant Input', () => {
    const source = readLoginSurface();
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopPasswordInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.Password/);
  });

  it('keeps Register free of static ant Input', () => {
    const source = readRegisterSurface();
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopPasswordInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.Password/);
  });

  it('keeps ForgotPassword free of static ant Input', () => {
    const source = readForgotPasswordSurface();
    expect(source).toContain('ShopInput');
    expect(source).toContain('ShopPasswordInput');
    expect(source).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Input\b|Input\.Password/);
  });


  it('keeps AlertManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/AlertManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps AnnouncementManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/AnnouncementManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps BrandManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/BrandManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps BugManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/BugManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps IpBlacklistManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/IpBlacklistManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps LogManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/LogManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps LogisticsCarrierManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/LogisticsCarrierManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps NotificationManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/NotificationManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps PetGalleryManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/PetGalleryManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps ProductQuestionManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ProductQuestionManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps ReviewManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ReviewManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps SecurityAuditLogManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/SecurityAuditLogManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps SupportManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/SupportManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });

  it('keeps UserManagement free of static ant Select', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/UserManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Select\b/);
  });


  it('keeps CouponManagement on ShopSelect for non-search filters', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/CouponManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
  });

  it('keeps ProductManagement on ShopSelect for non-search filters', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ProductManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
  });

  it('keeps OrderManagement on ShopSelect for non-search filters', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/OrderManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
  });


  it('keeps AlertManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/AlertManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps AnnouncementManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/AnnouncementManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps BrandManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/BrandManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps CategoryManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/CategoryManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps CouponManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/CouponManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps IpBlacklistManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/IpBlacklistManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps LogManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/LogManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps LogisticsCarrierManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/LogisticsCarrierManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps NotificationManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/NotificationManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps OrderManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/OrderManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps PetGalleryManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/PetGalleryManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps ProductManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ProductManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps ProductQuestionManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ProductQuestionManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps ReviewManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ReviewManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps SecurityAuditLogManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/SecurityAuditLogManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps SupportManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/SupportManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps TrafficControl free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/TrafficControl.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps UserManagement free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/UserManagement.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps ConfigCenter free of static ant Popconfirm', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ConfigCenter.tsx'), 'utf8');
    expect(source).toContain('ShopPopconfirm');
    expect(source).not.toMatch(/<Popconfirm\b/);
    expect(source).not.toMatch(/import \{[^}]*\bPopconfirm\b[^}]*\} from 'antd'/);
  });


  it('keeps admin management pages free of static ant Modal tags', () => {
    const pages = [
      'AnnouncementManagement',
      'BrandManagement',
      'BugManagement',
      'CategoryManagement',
      'CouponManagement',
      'IpBlacklistManagement',
      'LogisticsCarrierManagement',
      'OrderManagement',
      'PermissionManagement',
      'ProductManagement',
      'ProductQuestionManagement',
      'ReviewManagement',
      'SupportManagement',
      'UserManagement',
    ];
    pages.forEach((page) => {
      const source = fs.readFileSync(path.resolve(__dirname, `../pages/${page}.tsx`), 'utf8');
      expect(source).toContain('ShopModal');
      expect(source).not.toMatch(/<Modal\b/);
      expect(source).not.toMatch(/<\/Modal>/);
    });
  });



  it('keeps admin pages free of Modal.confirm and Modal static dialogs', () => {
    const pages = [
      'UserManagement',
      'OrderManagement',
      'CouponManagement',
      'ProductManagement',
    ];
    pages.forEach((page) => {
      const source = fs.readFileSync(path.resolve(__dirname, `../pages/${page}.tsx`), 'utf8');
      expect(source).toContain('ShopConfirm');
      expect(source).not.toContain('Modal.confirm');
      expect(source).not.toContain('Modal.warning');
      expect(source).not.toContain('Modal.success');
      expect(source).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from 'antd'/);
    });
  });



  it('keeps OrderManagement free of static ant Select for carriers', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/OrderManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).toContain('showSearch');
    expect(source).toContain('order-management-page__carrierSelect');
    expect(source).not.toMatch(/<Select\b/);
    expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
  });

  it('keeps ProductManagement brand field on searchable ShopSelect', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ProductManagement.tsx'), 'utf8');
    expect(source).toContain('ShopSelect');
    expect(source).toContain('showSearch');
    expect(source).toContain("name=\"brand\"");
    // residual tags Select may remain until multi densify
    expect(source).toMatch(/name=\"brand\"[\s\S]*?ShopSelect/);
  });



  it('keeps admin multi-selects on ShopMultiSelect without residual ant Select', () => {
    const pages = ['ProductManagement', 'CouponManagement', 'OrderManagement'];
    pages.forEach((page) => {
      const source = fs.readFileSync(path.resolve(__dirname, `../pages/${page}.tsx`), 'utf8');
      expect(source).not.toMatch(/<Select\b/);
      expect(source).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    });
    const product = fs.readFileSync(path.resolve(__dirname, '../pages/ProductManagement.tsx'), 'utf8');
    expect(product).toContain('ShopMultiSelect');
    expect(product).toContain('mode="tags"');
    const coupon = fs.readFileSync(path.resolve(__dirname, '../pages/CouponManagement.tsx'), 'utf8');
    expect(coupon).toContain('ShopMultiSelect');
    expect(coupon).toContain('filterOption={false}');
  });



  it('keeps admin date ranges and tree pickers densified without residual ant pickers', () => {
    const pages = {
      AnnouncementManagement: fs.readFileSync(path.resolve(__dirname, '../pages/AnnouncementManagement.tsx'), 'utf8'),
      CouponManagement: fs.readFileSync(path.resolve(__dirname, '../pages/CouponManagement.tsx'), 'utf8'),
      ProductManagement: fs.readFileSync(path.resolve(__dirname, '../pages/ProductManagement.tsx'), 'utf8'),
      CategoryManagement: fs.readFileSync(path.resolve(__dirname, '../pages/CategoryManagement.tsx'), 'utf8'),
      LogManagement: fs.readFileSync(path.resolve(__dirname, '../pages/LogManagement.tsx'), 'utf8'),
      SecurityAuditLogManagement: fs.readFileSync(path.resolve(__dirname, '../pages/SecurityAuditLogManagement.tsx'), 'utf8'),
    };
    expect(pages.AnnouncementManagement).toContain('ShopDatePicker');
    expect(pages.AnnouncementManagement).toContain('showTime');
    expect(pages.AnnouncementManagement).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(pages.AnnouncementManagement).not.toMatch(/<DatePicker\b/);
    expect(pages.CouponManagement).toContain('ShopRangePicker');
    expect(pages.CouponManagement).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(pages.CouponManagement).not.toMatch(/<DatePicker\b/);
    expect(pages.ProductManagement).toContain('ShopRangePicker');
    expect(pages.ProductManagement).toContain('ShopTreeSelect');
    expect(pages.ProductManagement).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(pages.ProductManagement).not.toMatch(/import \{[^}]*\bTreeSelect\b[^}]*\} from 'antd'/);
    expect(pages.ProductManagement).not.toMatch(/<DatePicker\b/);
    expect(pages.ProductManagement).not.toMatch(/<TreeSelect\b/);
    expect(pages.CategoryManagement).toContain('ShopTreeSelect');
    expect(pages.CategoryManagement).not.toMatch(/import \{[^}]*\bTreeSelect\b[^}]*\} from 'antd'/);
    expect(pages.CategoryManagement).not.toMatch(/<TreeSelect\b/);
    expect(pages.LogManagement).toContain('ShopRangePicker');
    expect(pages.LogManagement).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(pages.LogManagement).not.toMatch(/<RangePicker\b/);
    expect(pages.SecurityAuditLogManagement).toContain('ShopRangePicker');
    expect(pages.SecurityAuditLogManagement).toContain('ShopRangeValue');
    expect(pages.SecurityAuditLogManagement).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(pages.SecurityAuditLogManagement).not.toMatch(/<RangePicker\b/);
  });


  it('keeps residual admin/storefront switches on ShopSwitch', () => {
    const pages = [
      'ProductManagement',
      'CouponManagement',
      'BugManagement',
      'AnnouncementManagement',
      'LogManagement',
      'ProductCompare',
    ];
    pages.forEach((page) => {
      const source = page === 'ProductCompare'
        ? readProductCompareSurface()
        : fs.readFileSync(path.resolve(__dirname, `../pages/${page}.tsx`), 'utf8');
      expect(source).toContain('ShopSwitch');
      expect(source).not.toMatch(/<Switch\b/);
      expect(source).not.toMatch(/import \{[^}]*\bSwitch\b[^}]*\} from 'antd'/);
    });
  });


  it('keeps residual admin/storefront checkboxes densified without ant Checkbox/Radio', () => {
    const checkboxPages = ['Cart', 'OrderManagement', 'Profile', 'ConfigCenter', 'ProductList', 'PermissionManagement'];
    checkboxPages.forEach((page) => {
      const source = page === 'Profile'
        ? readProfileSurface()
        : page === 'Cart'
          ? readCartSurface()
          : page === 'ProductList'
            ? readProductListSurface()
          : fs.readFileSync(path.resolve(__dirname, `../pages/${page}.tsx`), 'utf8');
      expect(source).toContain('ShopCheckbox');
      expect(source).not.toMatch(/<Checkbox\b/);
      expect(source).not.toMatch(/import \{[^}]*\bCheckbox\b[^}]*\} from 'antd'/);
    });
    const productList = readProductListSurface();
    expect(productList).toContain('ShopCheckboxGroup');
    const permission = fs.readFileSync(path.resolve(__dirname, '../pages/PermissionManagement.tsx'), 'utf8');
    expect(permission).toContain('ShopCheckboxGroup');
    const notification = fs.readFileSync(path.resolve(__dirname, '../pages/NotificationManagement.tsx'), 'utf8');
    expect(notification).toContain('ShopSegmented');
    expect(notification).not.toMatch(/import \{[^}]*\bRadio\b[^}]*\} from 'antd'/);
    expect(notification).not.toMatch(/<Radio\b/);
  });


  it('keeps conversion funnel free of residual ant Button', () => {
    const pages = [
      'Cart',
      'Checkout',
      'ProductDetail',
      'Login',
      'Register',
      'Profile',
      'ProductList',
      'CouponCenter',
      'Wishlist',
      'OrderTracking',
      'PaymentInstructions',
      'BrowsingHistory',
      'ProductCompare',
      'ForgotPassword',
    ];
    pages.forEach((page) => {
      const source = page === 'ProductDetail'
        ? readProductDetailSurface()
        : page === 'Profile'
          ? readProfileSurface()
          : page === 'Checkout'
            ? readCheckoutSurface()
            : page === 'Cart'
              ? readCartSurface()
              : page === 'PaymentInstructions'
                ? readPaymentInstructionsSurface()
                : page === 'CouponCenter'
                  ? readCouponCenterSurface()
                  : page === 'OrderTracking'
                    ? readOrderTrackingSurface()
                    : page === 'ProductList'
                      ? readProductListSurface()
                      : page === 'Wishlist'
                        ? readWishlistSurface()
                        : page === 'Login'
                          ? readLoginSurface()
                          : page === 'Register'
                            ? readRegisterSurface()
                            : page === 'ForgotPassword'
                              ? readForgotPasswordSurface()
                              : page === 'Notifications'
                                ? readNotificationsSurface()
                                : page === 'BrowsingHistory'
                                  ? readBrowsingHistorySurface()
                                  : page === 'StockAlerts'
                                    ? readStockAlertsSurface()
                                    : page === 'ProductCompare'
                                      ? readProductCompareSurface()
                                      : fs.readFileSync(path.resolve(__dirname, `../pages/${page}.tsx`), 'utf8');
      expect(source).toContain('ShopButton');
      expect(source).not.toMatch(/<Button\b/);
      expect(source).not.toMatch(/import \{[^}]*\bButton\b[^}]*\} from 'antd'/);
    });
    const cartDrawer = fs.readFileSync(path.resolve(__dirname, '../components/CartDrawer.tsx'), 'utf8');
    expect(cartDrawer).toContain('ShopButton');
    expect(cartDrawer).not.toMatch(/<Button\b/);
    const payment = fs.readFileSync(path.resolve(__dirname, '../components/Payment.tsx'), 'utf8');
    expect(payment).toContain('ShopButton');
    expect(payment).not.toMatch(/<Button\b/);
    const modal = fs.readFileSync(path.resolve(__dirname, '../components/ShopModal.tsx'), 'utf8');
    expect(modal).toContain('ShopButton');
    expect(modal).not.toMatch(/from 'antd'/);
    const popconfirm = fs.readFileSync(path.resolve(__dirname, '../components/ShopPopconfirm.tsx'), 'utf8');
    expect(popconfirm).toContain('ShopButton');
    expect(popconfirm).not.toMatch(/from 'antd'/);
  });



  it('keeps admin/storefront uploads on ShopUpload without residual ant Upload', () => {
    const files = [
      path.resolve(__dirname, '../pages/ProductManagement.tsx'),
      path.resolve(__dirname, '../pages/BugManagement.tsx'),
      path.resolve(__dirname, '../components/ProductReview.tsx'),
    ];
    files.forEach((filePath) => {
      const source = fs.readFileSync(filePath, 'utf8');
      expect(source).toContain('ShopUpload');
      expect(source).not.toMatch(/import \{[^}]*\bUpload\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Upload\b/);
    });
    const rich = fs.readFileSync(path.resolve(__dirname, '../components/ProductRichDetailEditor.tsx'), 'utf8');
    expect(rich).toContain('ShopSelect');
    expect(rich).not.toMatch(/import \{[^}]*\bSelect\b[^}]*\} from 'antd'/);
    expect(rich).not.toMatch(/<Select\b/);
  });



  it('keeps admin mobile navigation on ShopDrawer without residual ant Drawer', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../components/AdminLayout.tsx'), 'utf8');
    expect(source).toContain('ShopDrawer');
    expect(source).toContain('placement="left"');
    expect(source).not.toMatch(/import \{[^}]*\bDrawer\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Drawer\b/);
  });



  it('keeps admin review ratings on ShopRate without residual ant Rate', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../pages/ReviewManagement.tsx'), 'utf8');
    expect(source).toContain('ShopRate');
    expect(source).not.toMatch(/import \{[^}]*\bRate\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Rate\b/);
  });



  it('keeps admin ops loading and empty states on ShopSpin/ShopSkeleton/ShopEmpty without residual ant Spin/Skeleton/Empty', () => {
    const skeletonFiles = new Set([
      'AlertManagement.tsx',
      'TrafficControl.tsx',
      'ConfigCenter.tsx',
      'IpBlacklistManagement.tsx',
      'LogManagement.tsx',
      'RegistryManagement.tsx',
      'SystemMonitor.tsx',
      'AdminDashboard.tsx',
      'BugManagement.tsx',
    ]);
    const files = [
      'AdminLayout.tsx',
      'SupportManagement.tsx',
      'AlertManagement.tsx',
      'TrafficControl.tsx',
      'ConfigCenter.tsx',
      'IpBlacklistManagement.tsx',
      'LogManagement.tsx',
      'RegistryManagement.tsx',
      'SystemMonitor.tsx',
      'AdminDashboard.tsx',
      'SecurityAuditLogManagement.tsx',
      'BugManagement.tsx',
      'PetGalleryManagement.tsx',
    ];
    files.forEach((fileName) => {
      const isComponent = fileName === 'AdminLayout.tsx';
      const source = fs.readFileSync(
        path.resolve(__dirname, isComponent ? `../components/${fileName}` : `../pages/${fileName}`),
        'utf8',
      );
      if (skeletonFiles.has(fileName)) {
        expect(source).toContain('ShopSkeleton');
        expect(source).not.toMatch(/import \{[^}]*\b(?:Spin|Skeleton)\b[^}]*\} from 'antd'/);
        expect(source).not.toMatch(/<(?:Spin|Skeleton)\b/);
      } else if (fileName !== 'PetGalleryManagement.tsx') {
        expect(source).toContain('ShopSpin');
        expect(source).not.toMatch(/import \{[^}]*\bSpin\b[^}]*\} from 'antd'/);
        expect(source).not.toMatch(/<Spin\b/);
      }
      if ([
        'SupportManagement.tsx',
        'AlertManagement.tsx',
        'TrafficControl.tsx',
        'ConfigCenter.tsx',
        'IpBlacklistManagement.tsx',
        'LogManagement.tsx',
        'RegistryManagement.tsx',
        'PetGalleryManagement.tsx',
      ].includes(fileName)) {
        expect(source).toContain('ShopEmpty');
        expect(source).not.toMatch(/import \{[^}]*\bEmpty\b[^}]*\} from 'antd'/);
        expect(source).not.toMatch(/<Empty\b/);
      }
    });
    const support = fs.readFileSync(path.resolve(__dirname, '../pages/SupportManagement.tsx'), 'utf8');
    expect(support).toContain('ShopBadge');
    expect(support).not.toMatch(/import \{[^}]*\bBadge\b[^}]*\} from 'antd'/);
    expect(support).not.toMatch(/<Badge\b/);
    const adminLayout = fs.readFileSync(path.resolve(__dirname, '../components/AdminLayout.tsx'), 'utf8');
    expect(adminLayout).toContain('ShopBadge');
    expect(adminLayout).not.toMatch(/import \{[^}]*\bBadge\b[^}]*\} from 'antd'/);
    expect(adminLayout).not.toMatch(/<Badge\b/);
  });

  it('keeps residual admin Tooltip/Skeleton densified onto ShopTooltip/ShopSkeleton', () => {
    for (const [dir, name] of [
      ['components', 'AdminLayout.tsx'],
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'BugManagement.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).not.toMatch(/import \{[^}]*\bTooltip\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Tooltip\b/);
      expect(source).toContain('ShopTooltip');
    }
    const bugs = readFrontend('pages', 'BugManagement.tsx');
    expect(bugs).toContain('ShopSkeleton');
    expect(bugs).not.toMatch(/import \{[^}]*\bSkeleton\b[^}]*\} from 'antd'/);
    expect(bugs).not.toMatch(/<Skeleton\b/);
  });

  it('keeps conversion and admin Progress densified onto ShopProgress without residual ant Progress', () => {
    for (const [dir, name] of [
      ['pages', 'Cart.tsx'],
      ['pages', 'Checkout.tsx'],
      ['pages', 'Profile.tsx'],
      ['components', 'CartDrawer.tsx'],
      ['pages', 'AdminDashboard.tsx'],
      ['pages', 'SystemMonitor.tsx'],
      ['pages', 'UserManagement.tsx'],
      ['pages', 'BrandManagement.tsx'],
      ['pages', 'CategoryManagement.tsx'],
      ['pages', 'LogisticsCarrierManagement.tsx'],
      ['pages', 'SecurityAuditLogManagement.tsx'],
    ] as const) {
      const source = readPageSurface(dir, name);
      expect(source).toContain('ShopProgress');
      expect(source).not.toMatch(/import \{[^}]*\bProgress\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Progress\b/);
    }
  });

  it('keeps admin Statistic densified onto ShopStatistic without residual ant Statistic', () => {
    for (const [dir, name] of [
      ['pages', 'AdminDashboard.tsx'],
      ['pages', 'SystemMonitor.tsx'],
      ['pages', 'BugManagement.tsx'],
      ['pages', 'AlertManagement.tsx'],
      ['pages', 'ConfigCenter.tsx'],
      ['pages', 'TrafficControl.tsx'],
      ['pages', 'LogManagement.tsx'],
      ['pages', 'IpBlacklistManagement.tsx'],
      ['pages', 'PetGalleryManagement.tsx'],
      ['pages', 'RegistryManagement.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopStatistic');
      expect(source).not.toMatch(/import \{[^}]*\bStatistic\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Statistic\b/);
    }
  });

  it('keeps residual Avatar/List/Tabs densified onto ShopAvatar/ShopList/ShopTabs', () => {
    for (const [dir, name] of [
      ['pages', 'AdminDashboard.tsx'],
      ['components', 'ProductReview.tsx'],
      ['components', 'CustomerSupportWidget.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopAvatar');
      expect(source).not.toMatch(/import \{[^}]*\bAvatar\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Avatar\b/);
    }
    for (const [dir, name] of [
      ['pages', 'AdminDashboard.tsx'],
      ['pages', 'SupportManagement.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopList');
      expect(source).not.toMatch(/import \{[^}]*\bList\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<List\b/);
    }
    for (const [dir, name] of [
      ['pages', 'CategoryManagement.tsx'],
      ['pages', 'ProductManagement.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopTabs');
      expect(source).not.toMatch(/import \{[^}]*\bTabs\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Tabs\b/);
    }
  });







  it('keeps conversion and residual Tag densified onto ShopTag without residual ant Tag', () => {
    for (const [dir, name] of [
      ['pages', 'Cart.tsx'],
      ['pages', 'Checkout.tsx'],
      ['pages', 'Profile.tsx'],
      ['pages', 'ProductList.tsx'],
      ['pages', 'ProductDetail.tsx'],
      ['components', 'CartDrawer.tsx'],
      ['components', 'Payment.tsx'],
      ['pages', 'AdminDashboard.tsx'],
      ['pages', 'OrderManagement.tsx'],
      ['pages', 'SupportManagement.tsx'],
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'SystemMonitor.tsx'],
    ] as const) {
      const source = readPageSurface(dir, name);
      expect(source).toContain('ShopTag');
      expect(source).not.toMatch(/import \{[^}]*\bTag\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Tag\b/);
    }
  });

  it('keeps conversion and residual Alert densified onto ShopAlert without residual ant Alert', () => {
    for (const [dir, name] of [
      ['pages', 'Cart.tsx'],
      ['pages', 'Checkout.tsx'],
      ['pages', 'Profile.tsx'],
      ['pages', 'Login.tsx'],
      ['pages', 'ForgotPassword.tsx'],
      ['components', 'CartDrawer.tsx'],
      ['components', 'Payment.tsx'],
      ['components', 'AdminLayout.tsx'],
      ['pages', 'OrderManagement.tsx'],
      ['pages', 'OrderTracking.tsx'],
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'SupportManagement.tsx'],
    ] as const) {
      const source = readPageSurface(dir, name);
      expect(source).toContain('ShopAlert');
      expect(source).not.toMatch(/import \{[^}]*\bAlert\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Alert\b/);
    }
  });



  it('keeps residual Space densified onto ShopSpace without residual ant Space', () => {
    for (const [dir, name] of [
      ['pages', 'OrderManagement.tsx'],
      ['pages', 'AdminDashboard.tsx'],
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'SupportManagement.tsx'],
      ['pages', 'LogManagement.tsx'],
      ['components', 'AdminLayout.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopSpace');
      expect(source).not.toMatch(/import \{[^}]*\bSpace\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Space\b/);
    }
  });

  it('keeps residual Typography densified onto ShopTypography without residual ant Typography', () => {
    for (const [dir, name] of [
      ['pages', 'OrderManagement.tsx'],
      ['pages', 'AdminDashboard.tsx'],
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'BugManagement.tsx'],
      ['pages', 'LogManagement.tsx'],
      ['components', 'AdminLayout.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopTypography');
      expect(source).not.toMatch(/import \{[^}]*\bTypography\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Typography\b/);
      expect(source).not.toMatch(/(?<!Shop)Typography\.(Text|Title|Paragraph|Link)/);
    }
  });



  it('keeps residual Card densified onto ShopCard without residual ant Card', () => {
    for (const [dir, name] of [
      ['pages', 'AdminDashboard.tsx'],
      ['pages', 'OrderManagement.tsx'],
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'SystemMonitor.tsx'],
      ['pages', 'SupportManagement.tsx'],
      ['pages', 'AlertManagement.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopCard');
      expect(source).not.toMatch(/import \{[^}]*\bCard\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Card\b/);
    }
  });

  it('keeps residual Divider densified onto ShopDivider without residual ant Divider', () => {
    for (const [dir, name] of [
      ['pages', 'OrderManagement.tsx'],
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'CategoryManagement.tsx'],
      ['pages', 'UserManagement.tsx'],
      ['pages', 'BrandManagement.tsx'],
      ['pages', 'ReviewManagement.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopDivider');
      expect(source).not.toMatch(/import \{[^}]*\bDivider\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Divider\b/);
    }
  });



  it('keeps residual Image densified onto ShopImage without residual ant Image', () => {
    for (const [dir, name] of [
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'BrandManagement.tsx'],
      ['pages', 'CategoryManagement.tsx'],
      ['pages', 'PetGalleryManagement.tsx'],
      ['components', 'ProductRichDetailEditor.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopImage');
      expect(source).not.toMatch(/import \{[^}]*\bImage\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Image\b/);
    }
  });

  it('keeps residual Descriptions densified onto ShopDescriptions without residual ant Descriptions', () => {
    for (const [dir, name] of [
      ['pages', 'SystemMonitor.tsx'],
      ['pages', 'LogManagement.tsx'],
      ['pages', 'ConfigCenter.tsx'],
      ['pages', 'RegistryManagement.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopDescriptions');
      expect(source).not.toMatch(/import \{[^}]*\bDescriptions\b[^}]*\} from 'antd'/);
      expect(source).not.toMatch(/<Descriptions\b/);
      expect(source).not.toMatch(/(?<!Shop)Descriptions\.Item/);
    }
  });



  it('keeps residual admin message densified onto ShopMessage without residual antd message', () => {
    for (const [dir, name] of [
      ['pages', 'ProductManagement.tsx'],
      ['pages', 'OrderManagement.tsx'],
      ['pages', 'CouponManagement.tsx'],
      ['pages', 'UserManagement.tsx'],
      ['pages', 'SystemMonitor.tsx'],
      ['pages', 'SupportManagement.tsx'],
      ['pages', 'LogManagement.tsx'],
      ['pages', 'ConfigCenter.tsx'],
      ['components', 'AdminLayout.tsx'],
    ] as const) {
      const source = readFrontend(dir, name);
      expect(source).toContain('ShopMessage');
      expect(source).toMatch(/import message from ['"].*ShopMessage['"]/);
      expect(source).not.toMatch(/import \{[^}]*\bmessage\b[^}]*\} from 'antd'/);
    }
  });

});
