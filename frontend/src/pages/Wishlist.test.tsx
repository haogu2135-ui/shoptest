import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { cartApi, productApi, wishlistApi } from '../api';
import { dispatchDomEvent } from '../utils/domEvents';
import { hasStoredValue } from '../utils/safeStorage';
import Wishlist from './Wishlist';

const mockTranslate = (key: string, params?: Record<string, unknown>) => (
  params && Object.keys(params).length > 0 ? `${key}:${JSON.stringify(params)}` : key
);

const readWishlistSource = () => [
  fs.readFileSync(path.resolve(__dirname, 'Wishlist.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'wishlistHelpers.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'wishlistPanels.tsx'), 'utf8'),
].join('\n');
const readWishlistPage = () => fs.readFileSync(path.resolve(__dirname, 'Wishlist.tsx'), 'utf8');
const readWishlistCss = () => fs.readFileSync(path.resolve(__dirname, 'Wishlist.css'), 'utf8');

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  cartApi: { addItem: jest.fn() },
  productApi: { getById: jest.fn() },
  wishlistApi: {
    getByUser: jest.fn(),
    getSummary: jest.fn(),
    moveToCart: jest.fn(),
    remove: jest.fn(),
    clear: jest.fn(),
  },
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: mockTranslate,
  }),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../utils/authRedirect', () => ({
  buildLoginUrlFromWindow: jest.fn(() => '/login'),
}));

jest.mock('../utils/domEvents', () => ({
  dispatchDomEvent: jest.fn(),
}));

jest.mock('../utils/productMedia', () => ({
  productImageFallback: '/fallback.png',
  resolveProductImage: (imageUrl?: string | null) => imageUrl || '/fallback.png',
}));

jest.mock('../utils/safeStorage', () => ({
  hasStoredValue: jest.fn(() => true),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, resolve, reject };
};

const renderWishlist = () => render(
  <MemoryRouter>
    <Wishlist />
  </MemoryRouter>,
);

describe('Wishlist mobile action layout', () => {
  it('keeps wishlist helpers and panels modularized outside the page shell', () => {
    const page = readWishlistPage();
    const helpers = fs.readFileSync(path.resolve(__dirname, 'wishlistHelpers.ts'), 'utf8');
    const panels = fs.readFileSync(path.resolve(__dirname, 'wishlistPanels.tsx'), 'utf8');
    expect(page).toContain("from './wishlistHelpers'");
    expect(page).toContain("from './wishlistPanels'");
    expect(page).toContain('<WishlistMainPanels');
    expect(page).toContain('<WishlistAuthGate');
    expect(page).toContain('<WishlistLoadingShell');
    expect(page).not.toContain('wishlist-page__grid');
    expect(page).not.toContain('wishlist-page__bestPick');
    expect(helpers).toContain('export const isPurchasable');
    expect(helpers).toContain('export const groupWishlistItems');
    expect(helpers).toContain('export const pickFeaturedWishlistItem');
    expect(helpers).toContain('export const buildWishlistActionLabels');
    expect(helpers).toContain('export const resolveWishlistNextActionDescriptor');
    expect(page).toContain('buildWishlistActionLabels({');
    expect(page).toContain('buildWishlistPanelProps({');
    expect(panels).toContain('export const WishlistMainPanels');
    expect(panels).toContain('export const WishlistAuthGate');
    expect(panels).toContain('wishlist-page__grid');
    expect(panels).toContain('wishlist-page__authGate');
  });

  it('keeps single add-to-cart API error handling typed without broad any usage', () => {
    const source = readWishlistSource();

    expect(source).toContain('} catch (err: unknown) {');
    expect(source).toContain("getApiErrorMessage(err, t('messages.addFailed'), language)");
    expect(source).not.toMatch(/\bany\b/);
    expect(source).not.toContain('catch (err: any)');
    expect(source).not.toContain('catch (error: any)');
  });

  it('keeps a commercial multi-path guest auth gate instead of hard-redirect-only login', () => {
    const source = readWishlistSource();
    const css = readWishlistCss();

    expect(source).toContain("const WISHLIST_LOGIN_REQUIRED_MESSAGE_KEY = 'wishlist-login-required';");
    expect(source).toContain('data-auth-gate={WISHLIST_LOGIN_REQUIRED_MESSAGE_KEY}');
    expect(source).toContain('wishlist-page__authGate');
    expect(source).toContain('pages.wishlist.authGateTitle');
    expect(source).toContain('pages.wishlist.authGateLogin');
    expect(source).toContain("buildLoginUrl('/wishlist')");
    expect(source).toContain("navigate('/register?redirect=%2Fwishlist')");
    expect(source).toContain("navigate('/products')");
    expect(source).toContain("navigate('/coupons')");
    expect(source).not.toContain('buildLoginUrlFromWindow');
    expect(source).not.toContain('message.open({');
    expect(css).toContain('Commercial guest wishlist auth gate multi-path conversion');
    expect(css).toMatch(/\.wishlist-page__authGate \.page-feedback__actions \.ant-btn[\s\S]*?min-height:\s*44px/);
  });

  it('keeps the loaded-state conversion action clear of the shared bottom navigation', () => {
    const source = readWishlistSource();
    const css = readWishlistCss();
    const fixCss = css.slice(css.indexOf('F3443:'));

    expect(source).toContain('wishlist-page--withMobileAction');
    expect(source).toContain('wishlist-page__mobileAction');
    expect(fixCss).toContain('--wishlist-mobile-action-bottom: calc(var(--shop-mobile-bottom-nav-height, 72px)');
    expect(fixCss).toMatch(/\.wishlist-page\.wishlist-page--withMobileAction\s*\{[\s\S]*?padding-bottom:\s*calc\([\s\S]*?var\(--wishlist-mobile-action-bottom\)[\s\S]*?var\(--wishlist-mobile-action-height\)[\s\S]*?\)\s*!important;/);
    expect(fixCss).toMatch(/\.wishlist-page\.wishlist-page--withMobileAction \.wishlist-page__mobileAction\s*\{[\s\S]*?bottom:\s*var\(--wishlist-mobile-action-bottom\)\s*!important;[\s\S]*?z-index:\s*1240\s*!important;/);
    expect(fixCss).toMatch(/body\.shop-mobile-app \.wishlist-page\.wishlist-page--withMobileAction \.wishlist-page__mobileAction\s*\{[^}]*z-index:\s*8998\s*!important;/);
    expect(fixCss).toMatch(/@media \(max-width:\s*860px\) and \(max-height:\s*430px\)[\s\S]*?\.wishlist-page\.wishlist-page--withMobileAction \.wishlist-page__mobileAction\s*\{[\s\S]*?position:\s*static\s*!important;/);
    expect(fixCss).not.toMatch(/F3443:[\s\S]*?\.wishlist-page__mobileAction\s*\{[^}]*bottom:\s*0\s*!important/);
  });

  it('keeps compact remove actions on a commercial mobile touch target', () => {
    const css = readWishlistCss();

    expect(css).toMatch(/@media \(max-width:\s*640px\)[\s\S]*?\.wishlist-page__actions\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*44px/);
    expect(css).toMatch(/@media \(max-width:\s*360px\)[\s\S]*?\.wishlist-page__actions\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*44px/);
    expect(css).toMatch(/Final mobile\/App touch-target guard[\s\S]*?\.wishlist-page__removeAction\.ant-btn\s*\{[^}]*width:\s*44px;[^}]*min-width:\s*44px/);
    expect(css).not.toMatch(/\.wishlist-page__removeAction\.ant-btn\s*\{[^}]*?(?:width|min-width):\s*(?:3[0-9]|4[0-3])px/);
    expect(css).not.toMatch(/\.wishlist-page__actions\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*(?:3[0-9]|4[0-3])px/);
  });
});

describe('Wishlist async lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (hasStoredValue as jest.Mock).mockReturnValue(true);
    (wishlistApi.getSummary as jest.Mock).mockResolvedValue({ data: null });
    (wishlistApi.clear as jest.Mock).mockResolvedValue({ data: { deleted: 0 } });
  });

  it('guards wishlist fetches against stale responses and unmount updates', () => {
    const source = readWishlistSource();
    const fetchStart = source.indexOf('const fetchWishlist = useCallback');
    const fetchSource = source.slice(fetchStart, source.indexOf('useEffect(() => {', fetchStart));

    expect(source).toContain('const mountedRef = useRef(true);');
    expect(source).toContain('const wishlistFetchSeqRef = useRef(0);');
    expect(source).toContain('wishlistFetchSeqRef.current += 1;');
    expect(fetchSource).toContain('const requestSeq = wishlistFetchSeqRef.current + 1;');
    expect(fetchSource).toContain('wishlistFetchSeqRef.current = requestSeq;');
    expect(fetchSource).toContain('const isCurrentRequest = () => mountedRef.current && wishlistFetchSeqRef.current === requestSeq;');
    expect(fetchSource).toContain('if (!isCurrentRequest()) return;');
    expect(fetchSource).toContain('setItems(res.data);');
    expect(fetchSource).toContain("const errorMessage = getApiErrorMessage(error, t('pages.wishlist.fetchFailed'), language);");
    expect(fetchSource).toContain('setLoadError(errorMessage);');
    expect(fetchSource).toContain("announceAccessibleMessage(errorMessage, 'error');");
    expect(fetchSource).toContain('setLoading(false);');
  });

  it('guards wishlist removal against duplicate in-flight requests', () => {
    const source = readWishlistSource();
    const removeStart = source.indexOf('const handleRemove = async (productId: number) => {');
    const removeSource = source.slice(removeStart, source.indexOf('const handleAddToCart = async', removeStart));

    expect(source).toContain('const [removingProductIds, setRemovingProductIds] = useState<number[]>([]);');
    expect(source).toContain('const removingProductIdsRef = useRef(new Set<number>());');
    expect(removeSource).toContain('if (removingProductIdsRef.current.has(productId)) return;');
    expect(removeSource).toContain('removingProductIdsRef.current.add(productId);');
    expect(removeSource).toContain('setRemovingProductIds((current) => current.includes(productId) ? current : [...current, productId]);');
    expect(removeSource).toContain('removingProductIdsRef.current.delete(productId);');
    expect(removeSource).toContain('setRemovingProductIds((current) => current.filter((id) => id !== productId));');
    expect(source).toContain('const removing = removingProductIds.includes(item.productId);');
    expect(source).toContain('loading={removing}');
    expect(source).toContain('disabled={removing || actionsDisabledByStaleData}');
  });

  it('cancels cart writes when the wishlist page unmounts', () => {
    const source = readWishlistSource();
    expect(source).toContain('const wishlistCartAbortControllersRef = useRef(new Map<number, AbortController>());');
    expect(source).toContain('wishlistCartAbortControllersRef.current.forEach((controller) => controller.abort());');
    expect(source).toContain('cartApi.addItem(0, productId, 1, undefined, { signal: abortController.signal })');
    expect(source).toContain('if (mountedRef.current && !abortController.signal.aborted)');
  });

  it('marks stale wishlist snapshots and blocks wishlist/cart mutations until refresh succeeds', () => {
    const source = readWishlistSource();
    const addStart = source.indexOf('const handleAddToCart = async (productId: number) => {');
    const addSource = source.slice(addStart, source.indexOf('const handleAddAllToCart = async', addStart));
    const addAllStart = source.indexOf('const handleAddAllToCart = async () => {');
    const addAllSource = source.slice(addAllStart, source.indexOf('const clearUnavailableItems = async', addAllStart));
    const clearStart = source.indexOf('const clearUnavailableItems = async () => {');
    const clearSource = source.slice(clearStart, source.indexOf('const recoveryDescriptor = resolveWishlistRecoveryActionDescriptor', clearStart));

    expect(source).toContain('const actionsDisabledByStaleData = Boolean(loadError);');
    expect(source).toContain("message={t('pages.wishlist.loadErrorTitle')}");
    expect(source).toContain("description={t('pages.wishlist.staleDataWarning')}");
    expect(source).toContain('<ShopButton size="small" onClick={fetchWishlist} loading={loading}>');
    expect(source).toContain("announceAccessibleMessage(t('pages.wishlist.staleActionBlocked'), 'warning')");
    expect(addSource).toContain('if (actionsDisabledByStaleData) {');
    expect(addAllSource).toContain('if (actionsDisabledByStaleData) {');
    expect(clearSource).toContain('if (actionsDisabledByStaleData) {');
    expect(source).toContain('disabled={addingAllToCart || directAddItems.length === 0 || actionsDisabledByStaleData}');
    expect(source).toContain('disabled={removing || actionsDisabledByStaleData}');
  });

  it('does not report an initial load failure after the page unmounts', async () => {
    const wishlistRequest = createDeferred<{ data: [] }>();
    (announceAccessibleMessage as jest.Mock).mockClear();
    (wishlistApi.getByUser as jest.Mock).mockReturnValue(wishlistRequest.promise);

    const { unmount } = renderWishlist();

    await waitFor(() => expect(wishlistApi.getByUser).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ signal: expect.anything() }),
    ));

    unmount();

    await act(async () => {
      wishlistRequest.reject(new Error('wishlist unavailable'));
      await Promise.resolve();
    });

    expect(announceAccessibleMessage).not.toHaveBeenCalled();
  });
});

describe('Wishlist add-all guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (hasStoredValue as jest.Mock).mockReturnValue(true);
    (wishlistApi.getSummary as jest.Mock).mockResolvedValue({ data: null });
    (wishlistApi.clear as jest.Mock).mockResolvedValue({ data: { deleted: 0 } });
  });

  it('guards Add all to cart with a synchronous pending ref and shared loading state', () => {
    const source = readWishlistSource();

    expect(source).toContain('const [addingAllToCart, setAddingAllToCart] = useState(false);');
    expect(source).toContain('const addingAllToCartRef = useRef(false);');
    expect(source).toContain('if (addingAllToCartRef.current) return;');
    expect(source).toContain('addingAllToCartRef.current = true;');
    expect(source).toContain('addingAllToCartRef.current = false;');
    expect(source).toContain('loading={addingAllToCart}');
    expect(source).toContain('disabled={addingAllToCart || directAddItems.length === 0 || actionsDisabledByStaleData}');
    expect(source).toContain('loading={wishlistNextAction.tone === \'ready\' && addingAllToCart}');
    expect(source).toContain('disabled={wishlistNextAction.disabled}');
  });

  it('does not add all wishlist items twice during the same pending request', async () => {
    const addRequest = createDeferred<{ data: { addedCount: number; skippedItems: [] } }>();
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({
      data: [{
        id: 1,
        userId: 7,
        productId: 101,
        productName: 'Ready food',
        productPrice: 12,
        imageUrl: '/food.jpg',
        stock: 5,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      }],
    });
    (wishlistApi.moveToCart as jest.Mock).mockReturnValue(addRequest.promise);

    renderWishlist();

    const addAllButton = await screen.findByRole('button', { name: 'pages.wishlist.addAllToCart: 1' });
    fireEvent.click(addAllButton);
    fireEvent.click(addAllButton);

    await waitFor(() => expect(wishlistApi.moveToCart).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(addAllButton).toBeDisabled());
  });

  it('refreshes on external shop:wishlist-updated events without self-reloading on local removal', async () => {
    const sampleItem = {
      id: 1,
      userId: 7,
      productId: 101,
      productName: 'Ready food',
      productPrice: 12,
      imageUrl: '/food.jpg',
      stock: 5,
      productStatus: 'ACTIVE',
      requiresSelection: false,
    };
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: [sampleItem] });
    (wishlistApi.remove as jest.Mock).mockResolvedValue({ data: {} });
    (dispatchDomEvent as jest.Mock).mockImplementation((eventName: string) => {
      window.dispatchEvent(new CustomEvent(eventName));
    });

    renderWishlist();
    await waitFor(() => expect(wishlistApi.getByUser).toHaveBeenCalledTimes(1));

    act(() => {
      window.dispatchEvent(new CustomEvent('shop:wishlist-updated'));
    });
    await waitFor(() => expect(wishlistApi.getByUser).toHaveBeenCalledTimes(2));

    const removeButtons = screen.getAllByRole('button', { name: /pages\.wishlist\.remove/i });
    fireEvent.click(removeButtons[0]);
    fireEvent.click(await screen.findByText('common.confirm'));
    await waitFor(() => expect(wishlistApi.remove).toHaveBeenCalledWith(0, 101));
    expect(wishlistApi.getByUser).toHaveBeenCalledTimes(2);
  });

  it('renders a single compact desktop header without duplicate Add all to cart banners', () => {
    const panels = fs.readFileSync(path.resolve(__dirname, 'wishlistPanels.tsx'), 'utf8');
    const css = readWishlistCss();
    expect(panels).toContain('data-wishlist-compact-header="true"');
    expect(panels).not.toContain('className="wishlist-page__recovery"');
    expect(panels).not.toContain('className="wishlist-page__bestPickImageButton"');
    expect(panels).not.toContain('className={`wishlist-page__nextAction');
    expect(css).toContain('.wishlist-page__name');
    expect(css).toContain('.wishlist-page__coverButton');
    expect(css).toContain('.wishlist-page__actions .shop-button');
    expect(panels).toContain('<ProductCardSkeleton');
    expect(panels).not.toContain('<span className="wishlist-page__spinner"');
  });
});

describe('Wishlist Round 8 concurrent mutations, filters, sort & variant picker', () => {
  jest.setTimeout(15000);

  beforeEach(() => {
    jest.clearAllMocks();
    (hasStoredValue as jest.Mock).mockReturnValue(true);
    (wishlistApi.getSummary as jest.Mock).mockResolvedValue({ data: null });
    (wishlistApi.clear as jest.Mock).mockResolvedValue({ data: { deleted: 0 } });
  });

  it('does not drop UI deletion or Navbar wishlist sync when remove and add-to-cart run concurrently', async () => {
    const removeDeferred = createDeferred<{ data: unknown }>();
    const cartDeferred = createDeferred<{ data: unknown }>();
    const items = [
      {
        id: 1,
        productId: 101,
        productName: 'Dog Bowl',
        productPrice: 20,
        imageUrl: '/bowl.jpg',
        stock: 8,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      },
      {
        id: 2,
        productId: 102,
        productName: 'Cat Toy',
        productPrice: 15,
        imageUrl: '/toy.jpg',
        stock: 6,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      },
    ];
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: items });
    (wishlistApi.remove as jest.Mock).mockReturnValue(removeDeferred.promise);
    (cartApi.addItem as jest.Mock).mockReturnValue(cartDeferred.promise);

    renderWishlist();
    await screen.findByText('Dog Bowl');

    // Start removing item A (101)
    fireEvent.click(screen.getByRole('button', { name: 'pages.wishlist.remove: Dog Bowl' }));
    fireEvent.click(await screen.findByText('common.confirm'));
    await waitFor(() => expect(wishlistApi.remove).toHaveBeenCalledWith(0, 101));

    // Concurrently click add-to-cart on item B (102)
    fireEvent.click(screen.getByRole('button', { name: 'pages.productList.addToCart: Cat Toy' }));
    await waitFor(() => expect(cartApi.addItem).toHaveBeenCalledWith(
      0,
      102,
      1,
      undefined,
      expect.objectContaining({ signal: expect.anything() }),
    ));

    // Settle item B cart add first, then item A remove
    await act(async () => {
      cartDeferred.resolve({ data: {} });
      await Promise.resolve();
    });
    await act(async () => {
      removeDeferred.resolve({ data: {} });
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.queryByText('Dog Bowl')).not.toBeInTheDocument());
    expect(screen.getByText('Cat Toy')).toBeInTheDocument();
    expect(dispatchDomEvent).toHaveBeenCalledWith('shop:wishlist-updated');
    expect(dispatchDomEvent).toHaveBeenCalledWith('shop:cart-updated');
  });

  it('supports interactive status filter pills, price sorting, and empty-filter reset', async () => {
    const items = [
      {
        id: 1,
        productId: 201,
        productName: 'Expensive Ready Collar',
        productPrice: 90,
        imageUrl: '/collar.jpg',
        stock: 10,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      },
      {
        id: 2,
        productId: 202,
        productName: 'Cheap Low Stock Bed',
        productPrice: 30,
        imageUrl: '/bed.jpg',
        stock: 2,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      },
      {
        id: 3,
        productId: 203,
        productName: 'Harness With Sizes',
        productPrice: 55,
        imageUrl: '/harness.jpg',
        stock: 9,
        productStatus: 'ACTIVE',
        requiresSelection: true,
      },
      {
        id: 4,
        productId: 204,
        productName: 'Sold Out Treat',
        productPrice: 12,
        imageUrl: '/treat.jpg',
        stock: 0,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      },
    ];
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: items });
    (wishlistApi.remove as jest.Mock).mockResolvedValue({ data: {} });

    renderWishlist();
    await screen.findByText('Expensive Ready Collar');

    // Filter to Needs options
    const optionsPill = screen.getByRole('button', { name: 'pages.wishlist.filterOptions:{"count":1}' });
    fireEvent.click(optionsPill);
    expect(optionsPill).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Harness With Sizes')).toBeInTheDocument();
    expect(screen.queryByText('Expensive Ready Collar')).not.toBeInTheDocument();

    // Remove the only item in active filter -> empty filter state + resetFilter CTA
    fireEvent.click(screen.getByRole('button', { name: 'pages.wishlist.remove: Harness With Sizes' }));
    fireEvent.click(await screen.findByText('common.confirm'));
    await screen.findByText('pages.wishlist.filteredEmpty');

    // Reset filter -> shows remaining saved items
    fireEvent.click(screen.getByRole('button', { name: 'pages.wishlist.resetFilter' }));
    expect(screen.getByText('Expensive Ready Collar')).toBeInTheDocument();
    expect(screen.getByText('Cheap Low Stock Bed')).toBeInTheDocument();

    // Sort by price ascending via ShopSelect
    const sortTrigger = screen.getByRole('button', { name: 'pages.wishlist.sortLabel' });
    fireEvent.click(sortTrigger);
    fireEvent.click(await screen.findByText('pages.wishlist.sortPriceAsc'));
    const cardNames = screen.getAllByRole('button', { name: /pages\.productList\.viewPick:/i })
      .filter((el) => el.classList.contains('wishlist-page__name'))
      .map((el) => el.textContent);
    expect(cardNames).toEqual(['Sold Out Treat', 'Cheap Low Stock Bed', 'Expensive Ready Collar']);
  });

  it('routes bundles to the full purchase selector even if a variant is available', async () => {
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: [{
      id: 1, productId: 301, productName: 'Walking Set', productPrice: 45,
      stock: 5, productStatus: 'ACTIVE', requiresSelection: true,
    }] });
    (productApi.getById as jest.Mock).mockResolvedValue({ data: {
      id: 301, name: 'Walking Set', price: 45, stock: 5,
      variants: [{ sku: 'S', options: { Size: 'S' }, price: 45, stock: 5 }],
      bundle: { enabled: true, price: 40, items: [{ name: 'Harness', quantity: 2 }] },
    } });
    render(<MemoryRouter><Routes>
      <Route path="/" element={<Wishlist />} />
      <Route path="/products/301" element={<div>Full purchase selector</div>} />
    </Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'pages.wishlist.selectOptions: Walking Set' }));
    expect(await screen.findByText('Full purchase selector')).toBeInTheDocument();
    expect(cartApi.addItem).not.toHaveBeenCalled();
  });

  it('opens compact variant picker modal for requiresSelection items and adds selected variant to cart', async () => {
    const items = [
      {
        id: 1,
        productId: 301,
        productName: 'Cozy Pet Sweater',
        productPrice: 45,
        imageUrl: '/sweater.jpg',
        stock: 5,
        productStatus: 'ACTIVE',
        requiresSelection: true,
      },
    ];
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: items });
    (productApi.getById as jest.Mock).mockResolvedValue({
      data: {
        id: 301,
        name: 'Cozy Pet Sweater',
        price: 45,
        imageUrl: '/sweater.jpg',
        stock: 5,
        optionGroups: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { sku: 'SW-S', options: { Size: 'S' }, price: 45, stock: 2 },
          { sku: 'SW-M', options: { Size: 'M' }, price: 49, stock: 3 },
        ],
      },
    });
    (cartApi.addItem as jest.Mock).mockResolvedValue({ data: {} });

    renderWishlist();
    await screen.findByText('Cozy Pet Sweater');

    fireEvent.click(screen.getByRole('button', { name: 'pages.wishlist.selectOptions: Cozy Pet Sweater' }));
    await waitFor(() => expect(productApi.getById).toHaveBeenCalledWith(
      301,
      expect.objectContaining({ signal: expect.anything() }),
    ));

    // Confirming before selecting option shows required warning
    const confirmBtn = await screen.findByRole('button', { name: 'pages.wishlist.variantPickerConfirm: Cozy Pet Sweater' });
    fireEvent.click(confirmBtn);
    await screen.findByText('pages.wishlist.variantPickerRequired');
    expect(cartApi.addItem).not.toHaveBeenCalled();

    // Select M and confirm
    fireEvent.click(screen.getByRole('button', { name: 'M' }));
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(cartApi.addItem).toHaveBeenCalledWith(
      0,
      301,
      1,
      JSON.stringify({ Size: 'M', _variantSku: 'SW-M' }),
      expect.objectContaining({ signal: expect.anything() }),
    ));
    expect(dispatchDomEvent).toHaveBeenCalledWith('shop:cart-updated');
    expect(dispatchDomEvent).toHaveBeenCalledWith('shop:open-cart');
  });

  it('splits large moves at the service limit and refreshes after a partial failure', async () => {
    const data = Array.from({ length: 101 }, (_, i) => ({
      id: i + 1, productId: i + 1, productName: `Item ${i + 1}`, productPrice: 1, stock: 5,
    }));
    (wishlistApi.getByUser as jest.Mock).mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: data.slice(100) });
    (wishlistApi.moveToCart as jest.Mock)
      .mockResolvedValueOnce({ data: { addedCount: 100, skippedItems: [] } })
      .mockRejectedValueOnce(new Error('offline'));
    renderWishlist();
    await screen.findByText('Item 101', {}, { timeout: 5000 });
    fireEvent.click(screen.getByText('pages.wishlist.addAllToCart: 101'));
    await waitFor(() => expect(wishlistApi.getByUser).toHaveBeenCalledTimes(2));
    expect(wishlistApi.moveToCart).toHaveBeenNthCalledWith(1, data.slice(0, 100).map(item => item.id), expect.anything());
    expect(wishlistApi.moveToCart).toHaveBeenNthCalledWith(2, [101], expect.anything());
    await waitFor(() => expect(screen.queryByText('Item 1')).not.toBeInTheDocument());
    expect(screen.getByText('Item 101')).toBeInTheDocument();
  });

  it('limits batch actions and totals to matching visible items and resets an empty search', async () => {
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: [
      { id: 1, productId: 1, productName: 'Café Rojo', stock: 2, productPrice: 10 },
      { id: 2, productId: 2, productName: 'Café Rojo XL', stock: 9, productPrice: 20 },
      { id: 3, productId: 3, productName: 'Azul', stock: 1, productPrice: 30 },
    ] });
    (wishlistApi.moveToCart as jest.Mock).mockResolvedValue({ data: { addedCount: 1, skippedItems: [] } });
    renderWishlist();
    const input = await screen.findByRole('searchbox');
    fireEvent.change(input, { target: { value: ' rojo  CAFE ' } });
    expect(screen.getByRole('status')).toHaveTextContent('2 / 3');
    fireEvent.click(screen.getByText('pages.wishlist.filterLowStock:{"count":1}'));
    expect(screen.queryByTestId('wishlist-clear-all-btn')).not.toBeInTheDocument();
    expect(screen.getAllByText(/pages.wishlist.readyValue:.*\$10\.00/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'pages.wishlist.moveVisible:{"count":1}' }));
    expect(wishlistApi.moveToCart).toHaveBeenCalledWith([1], expect.anything());
    fireEvent.click(await screen.findByText('pages.wishlist.resetFilter'));
    expect(input).toHaveValue('');
    expect(screen.getByText('Café Rojo XL')).toBeInTheDocument();
    expect(screen.getByText('Azul')).toBeInTheDocument();
  });

  it('shows savings badges, On sale filter pill, and atomic batch move-to-cart partial skip summary', async () => {
    const items = [
      {
        id: 1,
        productId: 401,
        productName: 'Discounted Salmon Kibble',
        productPrice: 50,
        originalPrice: 50,
        effectivePrice: 40,
        discount: 20,
        inStock: true,
        stock: 8,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      },
      {
        id: 2,
        productId: 402,
        productName: 'Regular Collar',
        productPrice: 25,
        originalPrice: 25,
        effectivePrice: 25,
        discount: 0,
        inStock: true,
        stock: 10,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      },
    ];
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: items });
    (wishlistApi.moveToCart as jest.Mock).mockResolvedValue({
      data: {
        addedCount: 1,
        skippedItems: [{ productId: 402, productName: 'Regular Collar', reason: 'OUT_OF_STOCK' }],
      },
    });

    renderWishlist();
    await screen.findByText('Discounted Salmon Kibble');

    expect(screen.getByText('pages.wishlist.discountBadge:{"percent":20}')).toBeInTheDocument();
    expect(screen.getByText('$50.00')).toHaveClass('wishlist-page__originalPrice');

    const onSalePill = screen.getByRole('button', { name: 'pages.wishlist.filterOnSale:{"count":1}' });
    fireEvent.click(onSalePill);
    expect(screen.getByText('Discounted Salmon Kibble')).toBeInTheDocument();
    expect(screen.queryByText('Regular Collar')).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'pages.wishlist.moveVisible:{"count":1}' })).toBeEnabled();
    fireEvent.click(screen.getByText('pages.wishlist.filterAll:{"count":2}'));
    fireEvent.click(screen.getByRole('button', { name: 'pages.wishlist.addAllToCart: 2' }));
    await waitFor(() => expect(wishlistApi.moveToCart).toHaveBeenCalledWith(
      [401, 402],
      expect.objectContaining({ signal: expect.anything() }),
    ));
    await waitFor(() => expect(screen.queryByText('Discounted Salmon Kibble')).not.toBeInTheDocument());
    expect(announceAccessibleMessage).toHaveBeenCalledWith(
      'pages.wishlist.addedAllWithSkipped:{"added":1,"skipped":1}',
      'info',
    );
  });

  it('wires wishlistApi.getSummary metrics and confirms 1-click Clear all via wishlistApi.clear', async () => {
    const items = [
      {
        id: 51,
        productId: 501,
        productName: 'Orthopedic Bed',
        productPrice: 120,
        effectivePrice: 95,
        discount: 21,
        inStock: true,
        stock: 6,
        productStatus: 'ACTIVE',
        requiresSelection: false,
      },
    ];
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: items });
    (wishlistApi.getSummary as jest.Mock).mockResolvedValue({
      data: {
        totalCount: 1,
        inStockCount: 1,
        outOfStockCount: 0,
        onSaleCount: 1,
        totalSavings: 35,
      },
    });
    (wishlistApi.clear as jest.Mock).mockResolvedValue({ data: { deleted: 1 } });

    renderWishlist();
    await screen.findByText('Orthopedic Bed');

    expect(wishlistApi.getSummary).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/pages\.wishlist\.totalSavings:.*\$35\.00/)).toBeInTheDocument();

    const clearAllBtn = screen.getByTestId('wishlist-clear-all-btn');
    fireEvent.click(clearAllBtn);
    fireEvent.click(await screen.findByText('common.confirm'));

    await waitFor(() => expect(wishlistApi.clear).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Orthopedic Bed')).not.toBeInTheDocument());
    expect(announceAccessibleMessage).toHaveBeenCalledWith(
      'pages.wishlist.clearedAll:{"count":1}',
      'success',
    );
  });
});
