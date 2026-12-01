import fs from 'fs';
import path from 'path';

const pageSource = () => fs.readFileSync(path.resolve(__dirname, 'Seckill.tsx'), 'utf8');
const styleSource = () => fs.readFileSync(path.resolve(__dirname, 'Seckill.css'), 'utf8');

describe('Seckill mobile purchase surface', () => {
  it('uses ShopModal with ShopSelect/ShopTextArea and preserves body modal-open class', () => {
    const source = pageSource();

    expect(source).toContain('<ShopModal');
    expect(source).toContain('<ShopSelect');
    expect(source).toContain('<ShopTextArea');
    expect(source).not.toContain('<select');
    expect(source).not.toContain('<textarea');
    expect(source).toContain('submitLoadingRef.current');
    expect(source).toContain('shop-seckill-purchase-open');
    expect(source).toContain('document.body.classList.add(SECKILL_PURCHASE_BODY_CLASS);');
    expect(source).toContain('document.body.classList.remove(SECKILL_PURCHASE_BODY_CLASS);');
    expect(source).toContain('role="progressbar"');
    expect(source).toContain("t('pages.seckill.discountOffBadge'");
    expect(source).toContain("t('pages.seckill.tabAll')");
    expect(source).toContain("t('pages.seckill.tabLive')");
    expect(source).toContain("t('pages.seckill.tabUpcoming')");
  });

  it('keeps the mobile modal scrollable and safe-area aware', () => {
    const css = styleSource();

    expect(css).toContain('overscroll-behavior: contain;');
    expect(css).toContain('touch-action: pan-y;');
    expect(css).toContain('env(safe-area-inset-bottom, 0px)');
    expect(css).toContain('min-height: 100dvh;');
    expect(css).toContain('z-index: 10010;');
    expect(css).toContain('padding-bottom: calc(var(--shop-mobile-bottom-nav-height, 72px) + 24px + env(safe-area-inset-bottom, 0px));');
    expect(css).toContain('scroll-padding-bottom: calc(var(--shop-mobile-bottom-nav-height, 72px) + 32px + env(safe-area-inset-bottom, 0px));');
    expect(css).toContain('body.shop-seckill-purchase-open .cookie-consent-banner');
    expect(css).toContain('display: none !important;');
  });

  it('keeps mobile product names at a 44px touch target', () => {
    const css = styleSource();
    const mobileCss = css.slice(css.indexOf('@media (max-width: 640px)'));

    expect(mobileCss).toMatch(/\.seckill-item__name\s*\{[\s\S]*?min-height:\s*44px;/);
  });

  it('keeps purchase fields aligned with the backend validation contract', () => {
    const source = pageSource();

    expect(source).toContain('aria-required="true" required maxLength={120}');
    expect(source).toContain('aria-required="true" required maxLength={40}');
    expect(source).toContain('maxLength={500}');
    expect(source).not.toContain('maxLength={2000}');
    expect(source).toContain('maxLength={160}');
    expect(source).toContain('pattern="^(?=(?:.*\\d){6,20})');
  });

  it('renders safe campaign banners and resilient product media', () => {
    const source = pageSource();
    const css = styleSource();

    expect(source).toContain('resolveApiAssetUrl(campaign.bannerUrl)');
    expect(source).toContain('className="seckill-campaign__banner"');
    expect(source).toContain('resolveProductImage(item.imageUrl)');
    expect(source).toContain('productImageFallback');
    expect(css).toContain('.seckill-campaign__banner img');
    expect(css).toContain('object-fit: cover;');
  });

  it('keeps payment channel failures recoverable and blocks an invalid submit', () => {
    const source = pageSource();
    const css = styleSource();

    expect(source).toContain('const [paymentChannelsLoading, setPaymentChannelsLoading] = useState(false);');
    expect(source).toContain("const [paymentChannelsError, setPaymentChannelsError] = useState('');");
    expect(source).toContain('const [paymentChannelsReloadKey, setPaymentChannelsReloadKey] = useState(0);');
    expect(source).toContain('setPaymentChannelsLoading(true);');
    expect(source).toContain('Array.isArray(response.data) ? response.data : []');
    expect(source).toContain('getApiErrorMessage(');
    expect(source).toContain('onClick={reloadPaymentChannels}');
    expect(source).toContain('disabled={!paymentMethodsAvailable}');
    expect(source).toContain('paymentChannels.some((channel) => channel.code === form.paymentMethod)');
    expect(css).toContain('.seckill-purchase__paymentState');
    expect(css).toContain('.seckill-purchase__paymentState--alert');
  });

  it('uses SPA navigation, breadcrumb, native back handling, skeletons, and structured error/empty states without nested main', () => {
    const source = pageSource();

    expect(source).not.toContain('<main ');
    expect(source).not.toContain('window.location.assign');
    expect(source).toContain('ShopBreadcrumb');
    expect(source).toContain('ProductCardSkeleton');
    expect(source).toContain('PageError');
    expect(source).toContain('PageEmpty');
    expect(source).toContain('useNativeBackHandler(Boolean(selected)');
    expect(source).toContain('seckill-purchase__error');
    expect(source).toContain('seckill-purchase__shippingNote');
  });
});
