import fs from 'fs';
import path from 'path';

const readCouponCenterPage = () => fs.readFileSync(path.resolve(__dirname, 'CouponCenter.tsx'), 'utf8');
const readCouponCenterSource = () => [
  readCouponCenterPage(),
  fs.readFileSync(path.resolve(__dirname, 'couponCenterPageHelpers.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'couponCenterShellStates.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'couponCenterPanels.tsx'), 'utf8'),
].join('\n');
const readCouponCenterCss = () => fs.readFileSync(path.resolve(__dirname, 'CouponCenter.css'), 'utf8');

describe('CouponCenter mobile coupon rail contract', () => {
  it('cancels superseded coupon data loads without treating aborts as errors', () => {
    const source = readCouponCenterPage();

    expect(source).toContain('const loadCouponsAbortRef = useRef<AbortController | null>(null);');
    expect(source).toContain('loadCouponsAbortRef.current?.abort();');
    expect(source).toContain('couponApi.getPublic({ signal: abortController.signal })');
    expect(source).toContain('couponApi.getByUser(0, { signal: abortController.signal })');
    expect(source).toContain('const [publicResult, mineResult, cartResult] = await Promise.allSettled([');
    expect(source).toContain("reportNonBlockingError('CouponCenter.loadWallet', mineResult.reason)");
    expect(source).toContain('if (publicResult.status === \'rejected\')');
    expect(source).toContain('if (abortController.signal.aborted) return;');
  });

  it('keeps coupon claim API error handling typed without broad any usage', () => {
    const source = readCouponCenterPage();

    expect(source).toContain('} catch (error: unknown) {');
    expect(source).toContain("getApiErrorMessage(error, t('pages.coupons.claimFailed'), language)");
    expect(source).not.toMatch(/\bany\b/);
    expect(source).not.toContain('catch (error: any)');
    expect(source).not.toContain('catch (err: any)');
  });

  it('renders the quick navigation and mobile action bar controls', () => {
    const source = readCouponCenterSource();

    expect(source).toContain('className="coupon-center-page__quickNav"');
    expect(source).toContain('coupon-center-page__mobileActionBar');
    expect(source).toContain('coupon-center-page__mobileActionBar--single');
    expect(source).toContain("t('pages.coupons.nextActionEyebrow')");
    expect(source).toContain("t('pages.coupons.claimTitle')");
    expect(source).toContain("t('pages.coupons.myCoupons')");
  });

  it('keeps mobile coupon rails in document flow instead of sticky overlap layers', () => {
    const css = readCouponCenterCss();
    const f2721Start = css.indexOf('F2721:');
    const priorBottomAwareRule = css.indexOf('UI issues pass: loosen mobile coupon density');
    const f2721Css = css.slice(f2721Start, css.indexOf('Android UI closure', f2721Start));
    const finalRailGuardStart = css.indexOf('Final mobile coupon rail guard');
    const finalRailGuard = css.slice(finalRailGuardStart);

    expect(f2721Start).toBeGreaterThan(priorBottomAwareRule);
    expect(f2721Css).toContain('@media (max-width: 560px)');
    expect(f2721Css).toMatch(/\.coupon-center-page\s*\{[^}]*padding-bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\)\s*\+\s*24px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;/);
    expect(f2721Css).toMatch(/\.coupon-center-page__quickNav,\s*\.coupon-center-page__mobileActionBar\s*\{[^}]*position:\s*static\s*!important;[^}]*inset:\s*auto\s*!important;[^}]*z-index:\s*auto\s*!important;[^}]*width:\s*100%\s*!important;[^}]*transform:\s*none\s*!important;/);
    expect(f2721Css).toMatch(/\.coupon-center-page__mobileActionBar\s*\{[^}]*display:\s*grid\s*!important;[^}]*border-radius:\s*8px\s*!important;/);
    expect(finalRailGuardStart).toBeGreaterThan(f2721Start);
    expect(finalRailGuard).toMatch(/\.coupon-center-page__quickNav\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[^}]*overflow:\s*visible;/);
    expect(finalRailGuard).toMatch(/\.coupon-center-page__quickNav button\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;[^}]*min-height:\s*48px\s*!important;/);
  });

  it('does not reintroduce sticky or fixed coupon rails after the F2721 guard', () => {
    const css = readCouponCenterCss();
    const afterF2721Guard = css.slice(css.indexOf('Android UI closure'));

    expect(afterF2721Guard).not.toMatch(/\.coupon-center-page__(quickNav|mobileActionBar)[^{]*\{[^}]*position:\s*(sticky|fixed)/);
    expect(afterF2721Guard).not.toMatch(/\.coupon-center-page__mobileActionBar\s*\{[^}]*bottom:\s*calc/);
  });

  it('keeps claim filters and mobile claim actions readable after final mobile overrides', () => {
    const css = readCouponCenterCss();
    const finalGuardStart = css.indexOf('UI-20260613-01');
    const finalGuard = css.slice(finalGuardStart);

    expect(finalGuardStart).toBeGreaterThan(-1);
    expect(finalGuard).toMatch(/\.coupon-claim-section__filterButton--active,[\s\S]*?\.coupon-claim-section__filterButton--active \.anticon\s*\{[\s\S]*?background:\s*#124734\s*!important;[\s\S]*?color:\s*#ffffff\s*!important;[\s\S]*?-webkit-text-fill-color:\s*#ffffff\s*!important;/);
    expect(finalGuard).toMatch(/\.coupon-claim-section__filterButton--active strong\s*\{[\s\S]*?background:\s*rgba\(255,\s*255,\s*255,\s*0\.16\)\s*!important;[\s\S]*?color:\s*#ffffff\s*!important;/);
    expect(finalGuard).toMatch(/\.coupon-claim-section__filterButton--empty:not\(\.coupon-claim-section__filterButton--active\)\s*\{[\s\S]*?background:\s*#ffffff\s*!important;[\s\S]*?color:\s*#3f4d43\s*!important;/);
    expect(finalGuard).toMatch(/\.coupon-center-page \.ant-btn-primary:not\(:disabled\),[\s\S]*?\.coupon-claim-section__filterEmpty \.ant-btn-primary:not\(:disabled\) > span:not\(\.ant-btn-icon\):not\(\.anticon\)\s*\{[\s\S]*?background:\s*#c43a1d\s*!important;[\s\S]*?color:\s*#ffffff\s*!important;/);
    expect(finalGuard).toMatch(/@media \(max-width:\s*560px\)\s*\{[\s\S]*?\.coupon-center-page__mobileActionBar\s*\{[\s\S]*?position:\s*static\s*!important;[\s\S]*?bottom:\s*auto\s*!important;[\s\S]*?width:\s*100%\s*!important;/);
    expect(finalGuard).toMatch(/\.coupon-claim-section__filterButtons\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;[\s\S]*?overflow:\s*visible\s*!important;/);
  });

  it('keeps mobile coupon card tags and metadata from clipping at narrow widths', () => {
    const source = readCouponCenterSource();
    const css = readCouponCenterCss();
    const f2713Start = css.lastIndexOf('F2713: mobile coupon cards and tags must wrap inside the card width.');
    const f2713Css = css.slice(f2713Start);

    expect(source).toContain('className="coupon-center-page__couponTitle"');
    expect(source).toContain('className="coupon-center-page__couponTags"');
    expect(source).toContain('className="coupon-center-page__couponValueRow"');
    expect(f2713Start).toBeGreaterThan(css.indexOf('UI-20260613-01'));
    expect(f2713Css).toMatch(/@media \(max-width:\s*560px\)\s*\{/);
    expect(f2713Css).toMatch(/\.coupon-center-page__coupon \.ant-card-head-wrapper\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;/);
    expect(f2713Css).toMatch(/\.coupon-center-page__couponTitle,[\s\S]*?\.coupon-center-page__couponTags\s*\{[\s\S]*?flex-wrap:\s*wrap\s*!important;[\s\S]*?overflow:\s*visible\s*!important;[\s\S]*?white-space:\s*normal\s*!important;/);
    expect(f2713Css).toMatch(/\.coupon-center-page__couponTags \.ant-tag,[\s\S]*?\.coupon-center-page__couponTitle \.ant-tag\s*\{[\s\S]*?overflow:\s*visible\s*!important;[\s\S]*?text-overflow:\s*clip\s*!important;[\s\S]*?white-space:\s*normal\s*!important;/);
    expect(f2713Css).toMatch(/\.coupon-center-page__couponValueRow\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;/);
    expect(f2713Css).toMatch(/\.coupon-center-page__couponDetails,[\s\S]*?\.coupon-center-page__couponMicroFacts\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;[\s\S]*?overflow:\s*visible\s*!important;/);
    expect(f2713Css).not.toMatch(/\.coupon-center-page__couponTags \.ant-tag[\s\S]*?text-overflow:\s*ellipsis/);
  });

  it('stacks coupon recovery alert actions below readable alert content', () => {
    const css = readCouponCenterCss();
    const guardStart = css.indexOf('F2732: keep the coupon recovery alert readable in narrow WebViews.');
    const guardCss = css.slice(guardStart);

    expect(guardStart).toBeGreaterThan(-1);
    expect(guardCss).toMatch(/\.coupon-center-page__loadAlert\.shop-alert\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*20px\s+minmax\(0,\s*1fr\)\s*!important;/);
    expect(guardCss).toMatch(/\.coupon-center-page__loadAlert\.shop-alert\s*> \.shop-alert__action\s*\{[\s\S]*?grid-column:\s*1\s*\/\s*-1;[\s\S]*?width:\s*100%;[\s\S]*?display:\s*block;/);
    expect(guardCss).toMatch(/\.coupon-center-page__loadAlert \.coupon-center-page__fallbackActions\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
    expect(guardCss).toMatch(/\.coupon-center-page__loadAlert \.coupon-center-page__fallbackActions \.ant-btn\s*\{[\s\S]*?min-height:\s*44px;/);
  });

  it('keeps coupon panels on their outer layout classes instead of title-only classes', () => {
    const source = readCouponCenterSource();

    expect(source).toContain('className="coupon-claim-section coupon-claim-section__title--list"');
    expect(source).toContain('className={`coupon-center-page__coupon ${couponStateClass}`}');
    expect(source).toContain('className="coupon-wallet" id="coupon-wallet"');
    expect(source).toContain('className="coupon-claim-section__title"');
    expect(source).toContain('className="coupon-center-page__couponTitle"');
    expect(source).toContain('className="coupon-wallet__heading"');
  });

  it('keeps guest coupon claim actions routed through login feedback', () => {
    const source = readCouponCenterPage();
    const singleClaimStart = source.indexOf('const claimCoupon = async');
    const claimAllStart = source.indexOf('const claimAllCoupons = async');
    const claimAllEnd = source.indexOf('const targetThreshold =');
    const singleClaimSource = source.slice(singleClaimStart, claimAllStart);
    const claimAllSource = source.slice(claimAllStart, claimAllEnd);

    expect(singleClaimStart).toBeGreaterThan(-1);
    expect(claimAllStart).toBeGreaterThan(singleClaimStart);
    expect(singleClaimSource).toContain('if (!isAuthenticated)');
    expect(singleClaimSource).toContain("announceAccessibleMessage(t('messages.loginRequired'), 'warning')");
    expect(singleClaimSource).toContain('navigate(buildLoginUrlFromWindow())');
    expect(claimAllSource).toContain('if (!isAuthenticated)');
    expect(claimAllSource).toContain("announceAccessibleMessage(t('messages.loginRequired'), 'warning')");
    expect(claimAllSource).toContain('navigate(buildLoginUrlFromWindow())');
    expect(source).toContain("t('pages.coupons.loginToClaim')");
    expect(source).toContain("primaryClaimLabel");
  });

  it('uses semantic class selectors instead of hardcoded English aria-label touch-target rules', () => {
    const css = readCouponCenterCss();

    expect(css).toContain('.coupon-center-page__heroActions .ant-btn,');
    expect(css).not.toContain('button[aria-label="Log in: 3"]');
    expect(css).not.toContain('button[aria-label="Shop now"]');
  });

  it('elevates the coupon sort popup above mobile navigation chrome', () => {
    const panels = fs.readFileSync(path.resolve(__dirname, 'couponCenterPanels.tsx'), 'utf8');
    expect(panels).toContain('popupZIndex={2700}');
    expect(panels).not.toContain('popupZIndex={2400}');
  });

  it('attaches breadcrumb JSON-LD structured data to useDocumentMeta', () => {
    const source = readCouponCenterSource();
    expect(source).toContain('buildBreadcrumbStructuredData');
    expect(source).toContain("jsonLdId: 'coupons-breadcrumb'");
    expect(source).toContain('jsonLd: couponBreadcrumbJsonLd');
  });

  it('classifies time-expired UNUSED wallet coupons as EXPIRED and syncs live cart and coupon events', () => {
    const page = readCouponCenterPage();
    const panels = fs.readFileSync(path.resolve(__dirname, 'couponCenterPanels.tsx'), 'utf8');

    expect(page).toContain('resolveEffectiveWalletCouponStatus(coupon, now)');
    expect(page).toContain('const effectiveStatus = resolveEffectiveWalletCouponStatus(coupon);');
    expect(page).toContain('if (resolveEffectiveWalletCouponStatus(coupon) === walletFilter) result.push(coupon);');
    expect(page).toContain("if (resolveEffectiveWalletCouponStatus(coupon) !== 'UNUSED') return;");
    expect(panels).toContain('const effectiveStatus = resolveEffectiveWalletCouponStatus(coupon);');
    expect(panels).toContain('formatWalletStatusLabel(effectiveStatus)');

    expect(page).toContain("window.addEventListener('shop:cart-updated', handleCartUpdated);");
    expect(page).toContain('refreshCartSummary(Array.isArray(detail?.items) ? detail.items : undefined)');
    expect(page).toContain('if (Array.isArray(snapshot))');
    expect(page).toContain("window.addEventListener('shop:coupons-updated', handleCouponsUpdated);");
    expect(page).toContain("window.addEventListener('storage', handleStorage);");
    expect(page).toContain("event.key === 'shop-guest-cart'");
    expect(page).toContain('suppressSelfCouponEventRef.current');
  });

  it('wires promo-code redemption bar, above-the-fold Claim+Wallet grid, and clean days pluralization', () => {
    const page = readCouponCenterPage();
    const panels = fs.readFileSync(path.resolve(__dirname, 'couponCenterPanels.tsx'), 'utf8');
    const css = readCouponCenterCss();
    const en = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../locales/en.json'), 'utf8'));
    const es = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../locales/es.json'), 'utf8'));

    expect(page).toContain('couponApi.redeemCode(normalizedCode)');
    expect(page).toContain('await loadCoupons({ silent: true });');
    expect(page).toContain('coupon-center-page__mainGrid');
    expect(panels).toContain('data-coupon-redeem-bar="true"');
    expect(panels).toContain("t('pages.coupons.redeemCodeSubmit')");
    expect(panels).toContain("t('pages.coupons.daysLeftOne')");
    expect(css).toContain('.coupon-center-page__redeemBar');
    expect(css).toContain('.coupon-center-page__mainGrid');
    expect(css).toContain('.coupon-center-page__coupon > .shop-panel__head');
    expect(en.pages.coupons.daysLeft).not.toContain('day(s)');
    expect(en.pages.coupons.daysLeftOne).toBe('1 day left');
    expect(es.pages.coupons.daysLeft).not.toContain('día(s)');
    // Deduplicate above-the-fold Claim all buttons: hero + mobile bar only (not claim panel head/toolbar)
    expect((panels.match(/\{primaryClaimLabel\}/g) || []).length).toBe(0);
    expect((panels.match(/showClaimCta \? primaryClaimLabel/g) || []).length).toBe(2);
  });

  it('consolidates pre-list chrome and renders coupon scope badges and per-user claim quotas', () => {
    const panels = fs.readFileSync(path.resolve(__dirname, 'couponCenterPanels.tsx'), 'utf8');
    const helpers = fs.readFileSync(path.resolve(__dirname, 'couponCenterPageHelpers.ts'), 'utf8');

    expect(panels).not.toContain('coupon-center-page__heroBadges');
    expect(panels).not.toContain('coupon-claim-section__resultSummary');
    expect(helpers).toContain("labelKey: 'pages.coupons.scopeAll'");
    expect(helpers).toContain("labelKey: 'pages.coupons.scopeCategory'");
    expect(helpers).toContain("labelKey: 'pages.coupons.scopeProduct'");
    expect(panels).toContain('resolveCouponScopeBadge(coupon.applicableScope)');
    expect(panels).toContain('getUserCouponClaimQuota(coupon, ownedCountForCoupon)');
    expect(panels).toContain("t('pages.coupons.remainingClaims'");
    expect(panels).toContain("t('pages.coupons.maxClaimsPerUser'");
  });

  it('guards claimCoupon and claimAllCoupons with synchronous refs and mountedRef checks', () => {
    const page = readCouponCenterPage();

    expect(page).toContain('const claimingIdRef = useRef<number | null>(null);');
    expect(page).toContain('const claimingAllRef = useRef(false);');
    expect(page).toContain('if (!mountedRef.current || claimingIdRef.current != null || claimingAllRef.current || claimingId != null || claimingAll) return;');
    expect(page).toContain('claimingIdRef.current = couponId;');
    expect(page).toContain('if (!mountedRef.current || claimingAllRef.current || claimingIdRef.current != null || claimingAll || claimingId != null) return;');
    expect(page).toContain('claimingAllRef.current = true;');
  });
});
