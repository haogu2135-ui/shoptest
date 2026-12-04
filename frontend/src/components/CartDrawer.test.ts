import fs from 'fs';
import path from 'path';

const readCartDrawerSource = () => fs.readFileSync(path.resolve(__dirname, 'CartDrawer.tsx'), 'utf8');
const readCartDrawerCss = () => fs.readFileSync(path.resolve(__dirname, 'CartDrawer.css'), 'utf8');

describe('CartDrawer mobile overlay and trust-row contracts', () => {
  it('scopes the drawer root for mobile overlay stacking', () => {
    const source = readCartDrawerSource();
    const css = readCartDrawerCss();
    const f2756Css = css.slice(css.indexOf('F2756:'));

    expect(source).toMatch(/rootClassName=\{`cart-drawer__root\$\{open \? ' cart-drawer__root--open' : ''\}`\}|rootClassName="cart-drawer__root"/);
    expect(source).toContain('width="min(420px, 100%)"');
    expect(source).toContain('ShopDrawer');
    expect(source).not.toContain('width="min(420px, 100vw)"');
    expect(f2756Css).toMatch(/\.cart-drawer__root\.shop-drawer\s*\{[^}]*z-index:\s*9500\s*!important;/);
    expect(f2756Css).toMatch(/\.cart-drawer__root \.shop-drawer__mask\s*\{[^}]*z-index:\s*9500\s*!important;[^}]*background:/);
    expect(f2756Css).toMatch(/\.cart-drawer__root \.shop-drawer__panel\s*\{[^}]*z-index:\s*9501\s*!important;/);
    expect(f2756Css).toMatch(/body\.shop-mobile-app \.cart-drawer__root\.shop-drawer\s*\{[^}]*z-index:\s*9900\s*!important;/);
  });

  it('keeps compact trust labels as readable full-width rows', () => {
    const css = readCartDrawerCss();
    const f2756Css = css.slice(css.indexOf('F2756:'));

    expect(f2756Css).toContain('@media (max-width: 380px)');
    expect(f2756Css).toMatch(/\.cart-drawer__root \.cart-drawer__trustRow\s*\{[^}]*grid-template-columns:\s*1fr;[^}]*overflow:\s*visible;[^}]*mask-image:\s*none;/);
    expect(f2756Css).toMatch(/\.cart-drawer__root \.cart-drawer__trustRow span\s*\{[^}]*justify-content:\s*flex-start;[^}]*white-space:\s*normal;[^}]*word-break:\s*normal;/);
  });

  it('keeps the desktop drawer capped at 420px and mobile full-width without scrollbar-inclusive viewport units', () => {
    const css = readCartDrawerCss();
    const drawerWrapperRules = Array.from(
      css.matchAll(/\.cart-drawer\.shop-drawer__panel\s*\{(?<rules>[^}]*)\}/g),
      (match) => match.groups?.rules ?? '',
    ).filter((rules) => /width\s*:/.test(rules));

    expect(drawerWrapperRules.length).toBeGreaterThanOrEqual(2);
    expect(drawerWrapperRules.some((rules) => (
      rules.includes('width: min(420px, 100%) !important;')
      && rules.includes('max-width: min(420px, 100%);')
    ))).toBe(true);
    expect(css).toMatch(/@media \(max-width:\s*520px\)\s*\{\s*\.cart-drawer\.shop-drawer__panel\s*\{[^}]*width:\s*100%\s*!important;[^}]*max-width:\s*100%;/);
    drawerWrapperRules.forEach((rules) => {
      expect(rules).not.toContain('100vw');
    });
  });

  it('renders cart line items ahead of secondary conversion panels so items stay visible above the fold', () => {
    const source = readCartDrawerSource();
    const listIndex = source.indexOf('cart-drawer__listWrap');
    const addOnIndex = source.indexOf('<AddOnAssistant');
    const boostIndex = source.indexOf('cart-drawer__boostPanel');

    expect(listIndex).toBeGreaterThan(-1);
    expect(addOnIndex).toBeGreaterThan(listIndex);
    expect(boostIndex).toBeGreaterThan(listIndex);
  });

  it('keeps compact mobile delete actions on a commercial touch target', () => {
    const css = readCartDrawerCss();
    const deleteButtonRules = Array.from(
      css.matchAll(/\.cart-drawer__itemAction--delete\.ant-btn\s*\{(?<rules>[^}]*)\}/g),
      (match) => match.groups?.rules ?? '',
    ).filter((rules) => /width\s*:/.test(rules));

    expect(css).toMatch(/@media \(max-width:\s*520px\)[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*44px/);
    expect(css).toMatch(/@media \(max-width:\s*360px\)[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*44px/);
    expect(deleteButtonRules.length).toBeGreaterThanOrEqual(2);
    deleteButtonRules.forEach((rules) => {
      expect(rules).toMatch(/width:\s*44px(?:\s*!important)?;/);
      expect(rules).toMatch(/min-width:\s*44px(?:\s*!important)?;/);
      expect(rules).not.toMatch(/(?:width|min-width):\s*(?:3[0-9]|4[0-3])px/);
    });
  });

  it('keeps stale authenticated cart snapshots non-mutating until refresh succeeds', () => {
    const source = readCartDrawerSource();

    expect(source).toContain('const hasStaleCartData = Boolean(loadError && items.length > 0);');
    expect(source).toContain("announceAccessibleMessage(t('pages.cart.staleDataWarning'), 'warning')");
    expect(source).toContain("title: t('pages.cart.nextActionRefreshTitle')");
    expect(source).toContain("label: t('common.retry')");
    expect(source).toContain('!hasStaleCartData ? (');
    expect(source).toContain('disabled={savingForLaterIds[item.id] || hasStaleCartData}');
    expect(source).toContain('disabled={hasStaleCartData}');
    expect(source).toContain('disabled={!isAvailable(item) || hasStaleCartData}');
    expect(source).toContain('disabled={checkoutItems.length === 0 || checkoutSubmitting || hasStaleCartData}');
    expect(source).toContain('disabled={!drawerReady || checkoutSubmitting}');
    expect(source).toContain('if (hasStaleCartData) {');
    expect(source).toContain('open && items.length > 0 && !hasStaleCartData');
  });

  it('guards suggested products before authenticated or guest add-to-cart paths', () => {
    const source = readCartDrawerSource();
    const start = source.indexOf('const addSuggestedProduct = async (product: Product) => {');
    const end = source.indexOf('const drawerNextAction', start);
    const addSource = source.slice(start, end);

    expect(addSource).toContain('const productId = normalizePositiveProductId(product.id);');
    expect(addSource).toContain("throw new Error(t('messages.addFailed'));");
    expect(addSource).toContain('cartApi.addItem(0, productId, 1);');
    expect(addSource).toContain('const addedItem = addGuestCartItem(productWithSafeId, 1);');
    expect(addSource).toContain('if (!addedItem) {');
  });

  it('publishes complete authenticated cart snapshots after drawer mutations', () => {
    const source = readCartDrawerSource();

    expect(source).toContain('const itemsRef = useRef<CartItem[]>([]);');
    expect(source).toContain('itemsRef.current = nextItems;');
    expect(source).toContain("dispatchDomEvent('shop:cart-updated', { items: nextItems || [] });");
    expect(source).toContain("dispatchDomEvent('shop:cart-updated', { items: nextItems });");
  });

  it('layers desktop/tablet CartDrawer above floating controls, scrolls to inline add-ons, hides empty hero, surfaces saved-for-later count, and reconciles guest cart', () => {
    const source = readCartDrawerSource();
    const css = readCartDrawerCss();
    const gate100Css = css.slice(css.indexOf('Gate100:'));

    expect(gate100Css).toMatch(/\.cart-drawer__root\.shop-drawer\s*\{[^}]*z-index:\s*var\(--shop-z-modal,\s*9400\);/);
    expect(gate100Css).toMatch(/body \.cart-drawer-popconfirm\.shop-popconfirm\s*\{[^}]*z-index:\s*10050\s*!important;/);
    expect(source).toContain("label: t('pages.cart.viewAddOnsBelow'),");
    expect(source).toContain('onClick: scrollToAddOns,');
    expect(source).toContain("addOnSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });");
    expect(source).not.toContain("onClick: () => navigate('/products'),");
    expect(source).toContain('reconcileGuestCartWithProducts({ signal: abortController.signal })');
    expect(source).toContain('{items.length > 0 ? (\n          <section className="cart-drawer__hero">');
    expect(source).not.toContain("key: 'subtotal'");
    expect(source).toContain("t('pages.cart.savedForLaterLink', { count: savedForLaterCount })");
    expect(source).toContain("window.addEventListener('shop:save-for-later-updated', refreshSavedForLaterCount);");
  });

  it('prevents flex-shrink overlap on cart items and wraps boostPanel/nextAction amount phrases cleanly', () => {
    const css = readCartDrawerCss();
    const r2Css = css.slice(css.indexOf('Round 2 visual QA:'));

    expect(r2Css).toMatch(/\.cart-drawer__content > \*\s*\{[^}]*flex-shrink:\s*0;/);
    expect(r2Css).toMatch(/\.cart-drawer__listWrap\s*\{[^}]*flex:\s*0 0 auto;[^}]*min-height:\s*0;/);
    expect(r2Css).toMatch(/\.cart-drawer__item\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(r2Css).toMatch(/\.cart-drawer__boostPanel > summary \.cart-drawer__amountPhrase\s*\{[^}]*display:\s*inline\s*!important;[^}]*white-space:\s*normal\s*!important;/);
    expect(r2Css).toMatch(/\.cart-drawer__boostPanel > summary \.shop-tag\s*\{[^}]*flex-shrink:\s*0;[^}]*white-space:\s*nowrap;/);
  });

  it('syncs saved-for-later state on auth session transitions and guards pre-existing saved rows on removeItem rollback', () => {
    const source = readCartDrawerSource();

    expect(source).toContain("import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';");
    expect(source).toContain('window.addEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);');
    expect(source).toContain('window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, onAuthSessionChanged);');
    expect(source).toContain('AUTH_SESSION_STORAGE_KEYS.includes(event.key)');
    expect(source).toContain('savedForLaterAbortRef.current?.abort();');
    expect(source).toContain('shouldRollbackSavedItem = authenticated');
    expect(source).toContain('if (savedItemId !== null && shouldRollbackSavedItem)');
  });

  it('derives express payment rails from paymentApi.getChannels and shows MXN billing disclosure for non-MXN currencies', () => {
    const source = readCartDrawerSource();

    expect(source).toContain('paymentApi.getChannels({ signal: controller.signal })');
    expect(source).toContain('filterPaymentChannelsForMarket(paymentChannels, { currency })');
    expect(source).not.toContain('expressPaymentCodesByCurrency');
    expect(source).not.toContain("'SHOP_PAY'");
    expect(source).toContain('data-cart-drawer-mxn-disclosure="true"');
    expect(source).toContain("t('pages.cart.mxnBillingDisclosure'");
    expect(source).toContain('isNonBaseCurrency(currency)');
  });

  it('provides inline collapsible saved-for-later preview and 1-tap move-to-cart action', () => {
    const source = readCartDrawerSource();
    const css = readCartDrawerCss();

    expect(source).toContain('data-cart-drawer-saved-preview="true"');
    expect(source).toContain('moveSavedItemToCartAccountAware');
    expect(source).toContain("t('pages.cart.moveToCart')");
    expect(source).toContain("t('home.viewAll')");
    expect(css).toContain('.cart-drawer__savedPreviewList');
    expect(css).toContain('.cart-drawer__savedRestoreBtn');
  });
});
