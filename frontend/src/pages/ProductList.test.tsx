import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { LanguageProvider } from '../i18n';
import { brandApi, categoryApi, petProfileApi, productApi, wishlistApi } from '../api';
import { addAppScrollListener, getAppScrollMetrics, scrollAppToTop } from '../utils/nativeScroll';
import {
  getLocalStorageItem,
  getSessionStorageItem,
  hasStoredValue,
  removeLocalStorageItem,
  removeSessionStorageItem,
  setLocalStorageItem,
  setSessionStorageItem,
} from '../utils/safeStorage';
import { clearProductListSessionCaches } from './productListHelpers';
import { clearPetProfilesCache } from '../hooks/usePetProfiles';
import { loadProductCatalogSnapshot } from '../utils/productCatalogSnapshot';
import ProductList from './ProductList';

const readProductListSource = () => fs.readFileSync(path.resolve(__dirname, 'ProductList.tsx'), 'utf8');
const readProductListSurface = () => [
  readProductListSource(),
  fs.readFileSync(path.resolve(__dirname, 'productListHelpers.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'productListCard.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'productListPanels.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'productListModals.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'productListShellPanels.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, '../hooks/useProductListCatalog.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, '../hooks/useProductListProductActions.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, '../hooks/useProductListSessionData.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, '../hooks/useProductListNavigation.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, '../hooks/useProductListDerivedCatalog.ts'), 'utf8'),
].join('\n');
const readProductListActionsSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProductListProductActions.ts'), 'utf8');
const readProductListCatalogSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProductListCatalog.ts'), 'utf8');
const readProductListCss = () => fs.readFileSync(path.resolve(__dirname, 'ProductList.css'), 'utf8');
const readMobileAppCss = () => fs.readFileSync(path.resolve(__dirname, '../mobile-app.css'), 'utf8');
const readMobilePageContrastCss = () => fs.readFileSync(path.resolve(__dirname, '../styles/mobile-page-contrast.css'), 'utf8');

let mockScrollMetrics = { scrollTop: 0, scrollHeight: 900, viewportHeight: 800 };
let mockScrollListener: EventListenerOrEventListenerObject | undefined;
const mockStorage = (jest.requireMock('../utils/safeStorage') as { __mockStore: Map<string, string> }).__mockStore;

jest.mock('../api', () => ({
  brandApi: { getAll: jest.fn(), getById: jest.fn() },
  cartApi: { addItem: jest.fn() },
  categoryApi: { getTopLevel: jest.fn(), getTree: jest.fn() },
  createApiAbortController: () => new AbortController(),
  petProfileApi: { getMine: jest.fn(() => Promise.resolve({ data: [] })) },
  productApi: {
    getAll: jest.fn(),
    getPage: jest.fn(),
    getFacets: jest.fn(),
    getPersonalizedRecommendations: jest.fn(),
    prefetchById: jest.fn(),
  },
  wishlistApi: { getByUser: jest.fn(), toggle: jest.fn() },
}));

let mockMarketCurrency: 'USD' | 'MXN' = 'USD';
let mockMarketRateFromMxn: number | undefined;

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    currency: mockMarketCurrency,
    formatMoney: (value?: number | null) => {
      const rate = mockMarketRateFromMxn ?? 1;
      return `$${(Number(value || 0) * rate).toFixed(2)}`;
    },
    market: {
      freeShippingThreshold: 49,
      ...(mockMarketRateFromMxn !== undefined ? { rateFromMxn: mockMarketRateFromMxn } : {}),
    },
    setCurrency: jest.fn(),
  }),
}));

jest.mock('../utils/safeStorage', () => {
  const store = new Map<string, string>();
  const sessionStore = new Map<string, string>();
  return {
    __esModule: true,
    getLocalStorageItem: jest.fn((key: string) => store.get(key) || null),
    getSessionStorageItem: jest.fn((key: string) => sessionStore.get(key) || null),
    hasStoredValue: jest.fn((key?: string) => (key ? store.has(key) : store.size > 0)),
    removeLocalStorageItem: jest.fn((key: string) => store.delete(key)),
    removeSessionStorageItem: jest.fn((key: string) => sessionStore.delete(key)),
    setLocalStorageItem: jest.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    setSessionStorageItem: jest.fn((key: string, value: string) => {
      sessionStore.set(key, value);
    }),
    __mockStore: store,
    __mockSessionStore: sessionStore,
  };
});

jest.mock('../utils/nativeScroll', () => ({
  addAppScrollListener: jest.fn(),
  getAppScrollMetrics: jest.fn(),
  scrollAppToTop: jest.fn(),
}));

jest.mock('../utils/productCatalogSnapshot', () => ({
  buildProductCatalogFallbackCategories: jest.fn(() => []),
  loadFallbackProductCatalog: jest.fn(() => []),
  loadProductCatalogSnapshot: jest.fn(() => null),
  saveProductCatalogSnapshot: jest.fn(),
}));

jest.mock('../utils/cartDrawer', () => ({
  openCartDrawerWithSnapshot: jest.fn(),
}));

jest.mock('../i18n', () => {
  const actual = jest.requireActual('../i18n');
  const en = require('../locales/en.json');
  const readNested = (source: any, key: string): any => key.split('.').reduce((current: any, part: string) => (
    current && typeof current === 'object' ? current[part] : undefined
  ), source);
  const t = (key: string, params?: Record<string, string | number>) => {
    const translated = readNested(en, key);
    let template = typeof translated === 'string' ? translated : key;
    if (params) {
      Object.entries(params).forEach(([paramKey, value]) => {
        if (paramKey === 'defaultValue') return;
        template = template.replace(new RegExp(`\{${paramKey}\}`, 'g'), String(value));
      });
    }
    return template;
  };
  const setLanguage = jest.fn();
  const value = { language: 'en', setLanguage, t };
  return {
    ...actual,
    LanguageProvider: ({ children }: { children: any }) => children,
    useLanguage: () => value,
  };
});

describe('ProductList session lifecycle contracts', () => {
  it('cancels session-scoped wishlist and recommendation reads', () => {
    const source = readProductListSurface();

    expect(source).toContain("import { categoryApi, createApiAbortController, productApi, wishlistApi } from '../api';");
    expect(source).toContain('categoryApi.getTopLevel({ signal: abortController.signal })');
    expect(source).toContain('wishlistApi.getByUser(0, { signal: abortController.signal })');
    expect(source).toContain('productApi.getPersonalizedRecommendations({ signal: abortController.signal })');
    expect(source).toContain('abortController.abort();');
  });
});

const catalogProduct = {
  id: 101,
  name: 'Smart feeder bowl',
  price: 24,
  effectivePrice: 24,
  originalPrice: 30,
  stock: 8,
  categoryId: 3,
  description: 'Automatic feeder for small pets',
  specifications: {
    size: 'Small',
    material: 'Silicone',
    color: 'Green',
  },
  activeLimitedTimeDiscount: true,
  effectiveDiscountPercent: 20,
  reviewCount: 4,
  positiveRate: 95,
  tag: 'new',
  createdAt: '2026-06-01T12:34:56Z',
  imageUrl: 'https://cdn.example.com/smart-feeder.jpg',
};

const LocationProbe = () => {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}{location.search}</span>;
};

const renderProductList = (initialPath: string) => render(
  <LanguageProvider>
    <MemoryRouter initialEntries={[initialPath]}>
      <ProductList />
      <LocationProbe />
    </MemoryRouter>
  </LanguageProvider>,
);

describe('ProductList quick-add mobile overlay contracts', () => {
  it('keeps product title links at a full App touch target height', () => {
    const css = readProductListCss();

    expect(css).toMatch(/body\.shop-mobile-app \.product-list__titleLink[\s\S]*?\{[\s\S]*?min-height:\s*44px\s*!important;[\s\S]*?padding-block:\s*5px\s*!important;/);
  });

  it('keeps App product card links from inheriting browser hyperlink decoration', () => {
    const css = readMobilePageContrastCss();

    expect(css).toMatch(/body\.shop-mobile-app\.shop-mobile-app \.shop-app-shell a\.product-list__imageButton\[href\][\s\S]*?text-decoration:\s*none\s*!important;[\s\S]*?text-underline-offset:\s*initial\s*!important;/);
    expect(css).toMatch(/body\.shop-mobile-app\.shop-mobile-app \.shop-app-shell a\.product-list__imageButton\[href\],[\s\S]*?a\.product-list__imageButton\[href\]:focus-visible\s*\{[\s\S]*?width:\s*100%\s*!important;[\s\S]*?height:\s*100%\s*!important;[\s\S]*?display:\s*block\s*!important;[\s\S]*?text-decoration:\s*none\s*!important;/);
    expect(css).toMatch(/body\.shop-mobile-app\.shop-mobile-app \.shop-app-shell a\.product-list__titleLink\[href\]\s*\{[\s\S]*?min-height:\s*44px\s*!important;[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?-webkit-line-clamp:\s*2\s*!important;/);
  });

  it('keeps native product-list badges above the Android readable type floor', () => {
    const css = readMobileAppCss();
    const fixCss = css.slice(css.indexOf('A-01: native product-list badges'));
    const badgeRule = fixCss.match(/body\.shop-mobile-app\.shop-mobile-app\.shop-mobile-app \.product-list__badges \.ant-tag\s*\{([\s\S]*?)\}/)?.[1] || '';

    expect(badgeRule).toContain('font-size: 12px !important;');
    expect(badgeRule).toContain('min-height: 22px !important;');
    expect(badgeRule).not.toContain('font-size: 9px');
  });

  it('treats option selection as a blocking purchase modal above mobile rails', () => {
    const source = readProductListSurface();
    const css = readProductListCss();
    const fixCss = css.slice(css.indexOf('F3415:'));

    expect(source).toContain('product-list--quickAddOpen');
    expect(source).toContain('rootClassName="product-list__quickAddModalRoot"');
    expect(source).toContain('ShopModal');
    expect(source).toContain('popupClassName="shop-mobile-popup-layer product-list__quickAddPopup"');
    expect(source).toContain('popupZIndex={10020}');
    expect(source).toContain('popupZIndex={2700}');
    expect(source).not.toContain('popupZIndex={1100}');
    expect(fixCss).toMatch(/product-list--quickAddOpen[\s\S]*?\.product-list__mobileConversionBar[\s\S]*?\{[\s\S]*?display:\s*none\s*!important;[\s\S]*?pointer-events:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.product-list__quickAddModalRoot \.shop-modal__mask\s*\{[^}]*z-index:\s*9500\s*!important;[^}]*background:/);
    expect(fixCss).toMatch(/body\.shop-mobile-app \.product-list__quickAddModalRoot \.shop-modal__mask\s*\{[^}]*z-index:\s*9900\s*!important;/);
    expect(fixCss).toMatch(/\.product-list__quickAddPopup\.shop-mobile-popup-layer[\s\S]*?\{[^}]*z-index:\s*9904\s*!important;/);
    expect(css).not.toContain('body .shop-mobile-popup-layer.shop-select__popup');
    expect(css).toMatch(/body \.product-list__quickAddPopup\.shop-select__popup\s*\{[^}]*z-index:\s*10020\s*!important;/);
  });

  it('treats quick preview as a blocking modal above mobile rails', () => {
    const source = readProductListSurface();
    const css = readProductListCss();
    const fixCss = css.slice(css.indexOf('F2754:'));

    expect(source).toContain("previewProduct ? ' product-list--previewOpen' : ''");
    expect(source).toContain('rootClassName="product-list__previewModalRoot"');
    expect(source).toContain('ShopModal');
    expect(fixCss).toMatch(/product-list--previewOpen[\s\S]*?\.product-list__mobileConversionBar[\s\S]*?\{[\s\S]*?display:\s*none\s*!important;[\s\S]*?pointer-events:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.product-list__previewModalRoot \.shop-modal__mask\s*\{[^}]*z-index:\s*9500\s*!important;[^}]*background:/);
    expect(fixCss).toMatch(/\.product-list__previewModalRoot \.shop-modal__wrap\s*\{[^}]*z-index:\s*9501\s*!important;/);
    expect(fixCss).toMatch(/body\.shop-mobile-app \.product-list__previewModalRoot \.shop-modal__mask\s*\{[^}]*z-index:\s*9900\s*!important;/);
    expect(css).toMatch(/\.product-list__previewModal \.shop-modal__close\s*\{[^}]*?width:\s*44px;[^}]*?min-width:\s*44px;[^}]*?height:\s*44px;[^}]*?min-height:\s*44px;/);
    expect(css).not.toMatch(/\.product-list__previewModal \.shop-modal__close\s*\{[^}]*?\n\s*(?:width|height):\s*(?:3[0-9]|4[0-3])px/);
  });

  it('treats the mobile filter drawer as the active overlay above rails', () => {
    const source = readProductListSurface();
    const css = readProductListCss();
    const fixCss = css.slice(css.indexOf('F2755:'));

    expect(source).toContain("filterDrawerOpen ? ' product-list--filterDrawerOpen' : ''");
    expect(source).toContain('rootClassName="product-list__filterDrawerRoot"');
    expect(source).toContain('ShopDrawer');
    expect(fixCss).toMatch(/product-list--filterDrawerOpen[\s\S]*?\.product-list__mobileConversionBar[\s\S]*?\{[\s\S]*?display:\s*none\s*!important;[\s\S]*?pointer-events:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.product-list__filterDrawerRoot\.shop-drawer\s*\{[^}]*z-index:\s*9500\s*!important;/);
    expect(fixCss).toMatch(/\.product-list__filterDrawerRoot \.shop-drawer__mask\s*\{[^}]*z-index:\s*9500\s*!important;[^}]*background:/);
    expect(fixCss).toMatch(/\.product-list__filterDrawerRoot \.shop-drawer__panel\s*\{[^}]*z-index:\s*9501\s*!important;/);
    expect(fixCss).toMatch(/body\.shop-mobile-app \.product-list__filterDrawerRoot\.shop-drawer\s*\{[^}]*z-index:\s*9900\s*!important;/);
  });

  it('keeps the mobile catalog first screen focused on products before the conversion rail appears', () => {
    const css = readProductListCss();
    const fixCss = css.slice(css.indexOf('Mobile catalog first-screen closure'));

    expect(fixCss).toContain('@media (max-width: 780px)');
    expect(fixCss).toMatch(/\.shop-app-shell--product-list:not\(\.shop-app-shell--scrolled\) \.product-list:not\(\.product-list--empty\) \.product-list__mobileConversionBar,[\s\S]*?display:\s*none\s*!important;[\s\S]*?pointer-events:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.shop-app-shell--product-list \.product-list__heroBand,[\s\S]*?padding:\s*12px\s*!important;[\s\S]*?border-radius:\s*8px\s*!important;/);
    expect(fixCss).toMatch(/\.shop-app-shell--product-list \.product-list__heroContent h1,[\s\S]*?font-size:\s*24px\s*!important;/);
    expect(fixCss).toMatch(/\.shop-app-shell--product-list \.product-list__heroCard,[\s\S]*?display:\s*none\s*!important;/);
  });

  it('keeps the filter drawer footer from covering the last scrollable options', () => {
    const css = readProductListCss();
    const fixCss = css.slice(css.indexOf('Mobile filter drawer closure'));

    expect(fixCss).toContain('@media (max-width: 780px)');
    expect(fixCss).toMatch(/\.product-list__filterDrawerRoot \.product-list__drawerPanels,[\s\S]*?padding-bottom:\s*calc\(104px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;[\s\S]*?scroll-padding-bottom:\s*calc\(104px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;/);
    expect(fixCss).toMatch(/\.product-list__filterDrawerRoot \.product-list__drawerFooter,[\s\S]*?position:\s*sticky\s*!important;[\s\S]*?bottom:\s*0\s*!important;[\s\S]*?z-index:\s*4\s*!important;/);
  });
});

describe('ProductList card render performance contracts', () => {
  it('keeps product grid cards behind a memoized list item component', () => {
    const page = readProductListSource();
    const source = readProductListSurface();

    expect(source).toContain('const ProductListCard = React.memo');
    expect(source).toContain("ProductListCard.displayName = 'ProductListCard';");
    expect(source).toContain('<ProductListCard');
    expect(page).toContain("from './productListPanels'");
    expect(page).toContain("from './productListShellPanels'");
    expect(page).toContain('<ProductListMainShell');
    expect(page).not.toContain("from './productListModals'");
    expect(page).not.toContain('<ProductListModals');
    expect(page).not.toContain('<ProductListResultsGrid');
    expect(page).toContain("from './productListHelpers'");
    expect(source).toContain('<ProductListResultsGrid');
    expect(source).toContain('<ProductListModals');
    expect(source).toContain("from './productListCard'");
    expect(source).toContain('export const ProductListMainShell');
    expect(page).toContain('const productListProductName = useCallback');
    expect(page).toContain('const renderSavingsText = useCallback');
    expect(page).toContain("from '../hooks/useProductListProductActions'");
    expect(page).toContain("from '../hooks/useProductListCatalog'");
    expect(page).toContain("from '../hooks/useProductListSessionData'");
    expect(page).toContain("from '../hooks/useProductListNavigation'");
    expect(page).toContain("from '../hooks/useProductListDerivedCatalog'");
    expect(page).toContain('useProductListSessionData({');
    expect(page).toContain('useProductListNavigation({');
    expect(page).toContain('useProductListDerivedCatalog({');
    expect(readProductListActionsSource()).toContain('const handleWishlistToggle = useCallback');
    expect(readProductListActionsSource()).toContain('const openProductPreview = useCallback');
    expect(readProductListCatalogSource()).toContain('const fetchProducts = useCallback');
    expect(source).toContain('export const PRODUCT_LIST_PAGE_SIZE = 12;');
    expect(source).toContain('export const PRODUCT_LIST_FETCH_SIZE = PRODUCT_LIST_PAGE_SIZE * 8;');
    expect(page).toContain('const pageSize = PRODUCT_LIST_PAGE_SIZE;');
    expect(source).toContain('size: pageSize,');
    expect(source).toContain('const paginatedProducts = useMemo');
    expect(source).toContain('resolvePaginatedProducts(sortedProducts,');
    expect(source).toContain('sortedProducts.slice((options.currentPage - 1) * options.pageSize, options.currentPage * options.pageSize)');
    expect(source).toContain('<ShopPagination');
    expect(source).toContain('pageSize={pageSize}');
    expect(source).toContain('ShopPagination');
    expect(source).not.toContain('paginatedProducts.map((product, index) => {');
    expect(source).not.toContain('const renderPrimaryAction = (product: Product)');
  });
});

describe('ProductList active result context', () => {
  beforeEach(() => {
    clearProductListSessionCaches();
    clearPetProfilesCache();
    mockStorage.clear();
    const sessionStore = (jest.requireMock('../utils/safeStorage') as { __mockSessionStore: Map<string, string> }).__mockSessionStore;
    sessionStore.clear();
    mockStorage.set('shop-language', 'en');
    mockScrollMetrics = { scrollTop: 0, scrollHeight: 900, viewportHeight: 800 };
    mockScrollListener = undefined;
    jest.clearAllMocks();
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => mockStorage.get(key) || null);
    (getSessionStorageItem as jest.Mock).mockImplementation((key: string) => sessionStore.get(key) || null);
    (hasStoredValue as jest.Mock).mockImplementation((key?: string) => (key ? mockStorage.has(key) : mockStorage.size > 0));
    (removeLocalStorageItem as jest.Mock).mockImplementation((key: string) => mockStorage.delete(key));
    (removeSessionStorageItem as jest.Mock).mockImplementation((key: string) => sessionStore.delete(key));
    (setLocalStorageItem as jest.Mock).mockImplementation((key: string, value: string) => {
      mockStorage.set(key, value);
    });
    (setSessionStorageItem as jest.Mock).mockImplementation((key: string, value: string) => {
      sessionStore.set(key, value);
    });
    (getAppScrollMetrics as jest.Mock).mockImplementation(() => mockScrollMetrics);
    (addAppScrollListener as jest.Mock).mockImplementation((listener: EventListenerOrEventListenerObject) => {
      mockScrollListener = listener;
      return jest.fn();
    });
    (brandApi.getAll as jest.Mock).mockResolvedValue({
      data: [
        { id: 1, name: 'PawTech' },
        { id: 2, name: 'CozyTail' },
      ],
    });
    (categoryApi.getTopLevel as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [catalogProduct],
        page: 0,
        size: 12,
        total: 1,
      },
    });
    (productApi.getAll as jest.Mock).mockResolvedValue({ data: [catalogProduct] });
  });

  it('shows every active result condition as a removable chip', async () => {
    renderProductList('/products?keyword=feeder&discount=true&sort=positive-rate-desc&petSize=Small');

    await screen.findAllByText('Smart feeder bowl');
    const contextBar = screen.getByLabelText('Selection');

    expect(within(contextBar).getByRole('button', { name: 'Reset: Search: feeder' })).toBeInTheDocument();
    expect(within(contextBar).getByRole('button', { name: 'Reset: Best deals' })).toBeInTheDocument();
    expect(within(contextBar).getByRole('button', { name: 'Reset: Size: Small' })).toBeInTheDocument();
    expect(within(contextBar).getByRole('button', { name: 'Reset: Sort: Highest rating' })).toBeInTheDocument();
  });

  it('renders product card detail entry points as crawlable links', async () => {
    renderProductList('/products?keyword=feeder');

    await screen.findAllByText('Smart feeder bowl');

    const productLinks = screen.getAllByRole('link', { name: 'View details: Smart feeder bowl' });
    expect(productLinks.length).toBeGreaterThanOrEqual(2);
    productLinks.forEach((link) => {
      expect(link).toHaveAttribute('href', '/products/101');
    });
    expect(screen.queryByRole('button', { name: 'View details: Smart feeder bowl' })).not.toBeInTheDocument();
  });

  it('normalizes invalid page query params before requesting products', async () => {
    renderProductList('/products?page=-8&sort=price-desc');

    await screen.findAllByText('Smart feeder bowl');

    expect(productApi.getPage).toHaveBeenCalledWith(
      undefined,
      undefined,
      false,
      expect.objectContaining({ page: 0, size: 12, sort: 'price-desc' }),
      expect.objectContaining({ signal: expect.any(Object) }),
    );
  });

  it('falls back to the last valid server page when a requested page is out of range', async () => {
    (productApi.getPage as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          items: [],
          page: 98,
          size: 12,
          total: 25,
          totalPages: 3,
        },
      })
      .mockResolvedValueOnce({
        data: {
          items: [catalogProduct],
          page: 2,
          size: 12,
          total: 25,
          totalPages: 3,
        },
      });

    renderProductList('/products?page=99&sort=price-desc');

    await screen.findAllByText('Smart feeder bowl');
    await waitFor(() => expect(productApi.getPage).toHaveBeenCalledTimes(2));
    expect((productApi.getPage as jest.Mock).mock.calls[0][3]).toEqual(expect.objectContaining({ page: 98, sort: 'price-desc' }));
    expect((productApi.getPage as jest.Mock).mock.calls[1][3]).toEqual(expect.objectContaining({ page: 2, sort: 'price-desc' }));
  });

  it('preserves sort filters in the URL when moving between pages', async () => {
    (productApi.getPage as jest.Mock).mockImplementation((_keyword, _categoryId, _discount, filters = {}) => Promise.resolve({
      data: {
        items: [catalogProduct],
        page: filters.page ?? 0,
        size: 12,
        total: 25,
        totalPages: 3,
      },
    }));

    renderProductList('/products?sort=price-desc');

    await screen.findAllByText('Smart feeder bowl');
    fireEvent.click(screen.getByTitle('2'));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/products?sort=price-desc&page=2');
    });
    await waitFor(() => expect(productApi.getPage).toHaveBeenCalledTimes(2));
    expect((productApi.getPage as jest.Mock).mock.calls[1][3]).toEqual(expect.objectContaining({ page: 1, sort: 'price-desc' }));
  });

  it('aborts the previous product request when search parameters change quickly', async () => {
    let firstSignal: AbortSignal | undefined;
    let secondSignal: AbortSignal | undefined;
    let resolveFirstRequest: ((value: unknown) => void) | undefined;
    let resolveSecondRequest: ((value: unknown) => void) | undefined;

    (productApi.getPage as jest.Mock)
      .mockImplementationOnce((_keyword, _categoryId, _discount, _filters, options) => {
        firstSignal = options?.signal;
        return new Promise((resolve) => {
          resolveFirstRequest = resolve;
        });
      })
      .mockImplementationOnce((_keyword, _categoryId, _discount, filters = {}, options) => {
        secondSignal = options?.signal;
        return new Promise((resolve) => {
          resolveSecondRequest = () => resolve({
            data: {
              items: [catalogProduct],
              page: filters.page ?? 0,
              size: 12,
              total: 1,
              totalPages: 1,
            },
          });
        });
      });

    renderProductList('/products?keyword=first');

    await waitFor(() => expect(productApi.getPage).toHaveBeenCalledTimes(1));
    expect(firstSignal?.aborted).toBe(false);

    const searchInput = screen.getByRole('searchbox', { name: 'Search: Search products' });
    fireEvent.change(searchInput, { target: { value: 'second' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search: Search products' }));

    await waitFor(() => expect(productApi.getPage).toHaveBeenCalledTimes(2));
    expect(firstSignal?.aborted).toBe(true);
    expect(secondSignal?.aborted).toBe(false);

    await act(async () => {
      resolveFirstRequest?.({
        data: {
          items: [],
          page: 0,
          size: 12,
          total: 0,
          totalPages: 0,
        },
      });
      resolveSecondRequest?.(undefined);
      await Promise.resolve();
      await Promise.resolve();
    });
    await screen.findAllByText('Smart feeder bowl');
  });

  it('shows a back-to-top action after deep scrolling and scrolls the app shell to top', async () => {
    renderProductList('/products');

    await screen.findAllByText('Smart feeder bowl');
    expect(screen.queryByRole('button', { name: 'Back to top' })).not.toBeInTheDocument();

    act(() => {
      mockScrollMetrics = { scrollTop: 820, scrollHeight: 2200, viewportHeight: 720 };
      if (typeof mockScrollListener === 'function') {
        mockScrollListener(new Event('scroll'));
      }
    });

    const backToTopButton = screen.getByRole('button', { name: 'Back to top' });
    fireEvent.click(backToTopButton);

    expect(scrollAppToTop).toHaveBeenCalledWith('smooth');
  });

  it('renders color filters with visible text labels and non-text swatches', async () => {
    renderProductList('/products');

    await screen.findAllByText('Smart feeder bowl');

    const colorGroup = screen.getByLabelText('Color: Filters');
    expect(within(colorGroup).getByLabelText('Black')).toHaveAttribute('type', 'checkbox');
    expect(within(colorGroup).getByLabelText('Blue')).toHaveAttribute('type', 'checkbox');
    expect(within(colorGroup).getByLabelText('Green')).toHaveAttribute('type', 'checkbox');
    expect(within(colorGroup).getByLabelText('Pink')).toHaveAttribute('type', 'checkbox');
    expect(colorGroup).toHaveTextContent('Green');
    expect(colorGroup.querySelector('[data-color-value="Green"]')).toHaveAttribute('aria-hidden', 'true');
  });

  it('uses product names for image alt text and does not render raw ISO new-arrival dates', async () => {
    renderProductList('/products');

    await screen.findAllByText('Smart feeder bowl');

    expect(screen.getByRole('img', { name: 'Smart feeder bowl' })).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.queryByText(/2026-06-01T12:34:56Z/)).not.toBeInTheDocument();
  });

  it('removes only the selected search condition from the URL and context chips', async () => {
    renderProductList('/products?keyword=feeder&discount=true&sort=positive-rate-desc&petSize=Small');

    await screen.findAllByText('Smart feeder bowl');
    fireEvent.click(screen.getByRole('button', { name: 'Reset: Search: feeder' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/products?discount=true&sort=positive-rate-desc&petSize=Small');
    });
    expect(screen.queryByRole('button', { name: 'Reset: Search: feeder' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset: Best deals' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset: Size: Small' })).toBeInTheDocument();
  });

  it('passes includeChildren for category URL queries and keeps 0-result refinement queries on empty state instead of snapshot fallback', async () => {
    (productApi.getPage as jest.Mock).mockResolvedValueOnce({
      data: {
        items: [],
        page: 0,
        size: 12,
        total: 0,
        totalPages: 0,
      },
    });

    renderProductList('/products?categoryId=7&petSize=Large');

    await waitFor(() => expect(productApi.getPage).toHaveBeenCalledWith(
      undefined,
      7,
      false,
      expect.objectContaining({ includeChildren: true, petSizes: ['Large'] }),
      expect.objectContaining({ signal: expect.any(Object) }),
    ));
    expect(screen.queryByText('Smart feeder bowl')).not.toBeInTheDocument();
  });

  it('ignores a failed fallback from an older search after newer results arrive', async () => {
    let rejectOldFallback!: (error: Error) => void;
    (productApi.getPage as jest.Mock)
      .mockRejectedValueOnce(new Error('Old search failed'))
      .mockResolvedValueOnce({
        data: {
          items: [{ ...catalogProduct, id: 202, name: 'Fresh chew toy' }],
          page: 0,
          size: 12,
          total: 1,
        },
      });
    (productApi.getAll as jest.Mock).mockImplementationOnce(() => new Promise((_resolve, reject) => {
      rejectOldFallback = reject;
    }));
    const NavigateToNewSearch = () => {
      const navigate = useNavigate();
      return <button onClick={() => navigate('/products?keyword=chew')}>New search</button>;
    };

    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={['/products?keyword=feeder']}>
          <ProductList />
          <NavigateToNewSearch />
        </MemoryRouter>
      </LanguageProvider>,
    );
    await waitFor(() => expect(productApi.getAll).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'New search' }));
    await screen.findAllByText('Fresh chew toy');

    await act(async () => rejectOldFallback(new Error('Old fallback failed')));

    expect(screen.getAllByText('Fresh chew toy').length).toBeGreaterThan(0);
    expect(screen.queryByText('Smart feeder bowl')).not.toBeInTheDocument();
    expect(loadProductCatalogSnapshot).not.toHaveBeenCalled();
  });

  it('does not fall back to cached snapshot when a price or color refinement returns zero results', async () => {
    (productApi.getPage as jest.Mock).mockResolvedValueOnce({
      data: {
        items: [],
        page: 0,
        size: 12,
        total: 0,
        totalPages: 0,
      },
    });

    renderProductList('/products?color=Pink&maxPrice=10');

    await waitFor(() => expect(productApi.getPage).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Smart feeder bowl')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset: Color: Pink' })).toBeInTheDocument();
  });

  it('does not client double-filter server-paginated results and preserves high-water price slider ceiling', async () => {
    const expensiveProduct = {
      ...catalogProduct,
      id: 202,
      name: 'Deluxe cat condo',
      price: 180,
      effectivePrice: 180,
      specifications: {},
    };
    const cheapServerMatchedProduct = {
      ...catalogProduct,
      id: 203,
      name: 'Mini treat pouch',
      price: 24,
      effectivePrice: 24,
      specifications: {},
    };
    (productApi.getPage as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          items: [expensiveProduct, cheapServerMatchedProduct],
          page: 0,
          size: 12,
          total: 2,
          totalPages: 1,
        },
      })
      .mockResolvedValueOnce({
        data: {
          items: [cheapServerMatchedProduct],
          page: 0,
          size: 12,
          total: 1,
          totalPages: 1,
        },
      });

    renderProductList('/products');
    await screen.findAllByText('Deluxe cat condo');

    const colorGroup = screen.getByLabelText('Color: Filters');
    fireEvent.click(within(colorGroup).getByLabelText('Green'));

    await waitFor(() => expect(productApi.getPage).toHaveBeenCalledTimes(2));
    // Server returned cheapServerMatchedProduct for color=Green even without a local spec string;
    // client must not drop it when usingServerPagination is true.
    expect((await screen.findAllByText('Mini treat pouch')).length).toBeGreaterThan(0);
    // Slider max ceiling should stay at least the unfiltered high-water ceiling (180).
    const maxSliders = screen.getAllByRole('slider');
    expect(Number(maxSliders[maxSliders.length - 1].getAttribute('aria-valuemax'))).toBeGreaterThanOrEqual(180);
  });

  it('syncs Brand, In-Stock Only, and Minimum Rating filters with URL, API params, and removable active filter pills', async () => {
    renderProductList('/products');
    await screen.findAllByText('Smart feeder bowl');

    // Toggle In-Stock Only switch
    const inStockSwitch = screen.getByRole('switch', { name: 'In stock only' });
    fireEvent.click(inStockSwitch);

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/products?inStockOnly=true');
    });
    expect(productApi.getPage).toHaveBeenLastCalledWith(
      undefined,
      undefined,
      false,
      expect.objectContaining({ inStockOnly: true }),
      expect.objectContaining({ signal: expect.any(Object) }),
    );

    // Select Minimum Rating 4★ & up
    fireEvent.click(screen.getByRole('button', { name: '4★ & up' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/products?inStockOnly=true&minRating=4');
    });
    expect(productApi.getPage).toHaveBeenLastCalledWith(
      undefined,
      undefined,
      false,
      expect.objectContaining({ inStockOnly: true, minRating: 4 }),
      expect.objectContaining({ signal: expect.any(Object) }),
    );

    // Verify active filter pills and Clear all filters
    const contextBar = screen.getByLabelText('Selection');
    expect(within(contextBar).getByRole('button', { name: 'Reset: In stock only' })).toBeInTheDocument();
    expect(within(contextBar).getByRole('button', { name: 'Reset: Minimum rating: 4★ & up' })).toBeInTheDocument();

    fireEvent.click(within(contextBar).getByRole('button', { name: /Clear all filters/i }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/products');
    });
  });

  it('hydrates Brand filter from /brands API and URL query param', async () => {
    (brandApi.getAll as jest.Mock).mockResolvedValueOnce({
      data: [
        { id: 1, name: 'PawTech', productCount: 7 },
        { id: 2, name: 'CozyTail', productCount: 3 },
      ],
    });
    renderProductList('/products?brand=PawTech&inStockOnly=true&minRating=3');
    await screen.findAllByText('Smart feeder bowl');

    expect(brandApi.getAll).toHaveBeenCalledWith({ activeOnly: true }, expect.objectContaining({ signal: expect.any(Object) }));
    expect(productApi.getPage).toHaveBeenCalledWith(
      undefined,
      undefined,
      false,
      expect.objectContaining({ brand: 'PawTech', inStockOnly: true, minRating: 3 }),
      expect.objectContaining({ signal: expect.any(Object) }),
    );

    const contextBar = screen.getByLabelText('Selection');
    expect(within(contextBar).getByRole('button', { name: 'Reset: Brand: PawTech' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Brand' }));
    expect(await screen.findByRole('option', { name: 'PawTech (7)' })).toBeInTheDocument();
  });

  it('switches between Grid and List views, persists preference, and renders horizontal list card details', async () => {
    renderProductList('/products');
    await screen.findAllByText('Smart feeder bowl');

    const gridButton = screen.getByRole('button', { name: 'Grid view' });
    const listButton = screen.getByRole('button', { name: 'List view' });
    expect(gridButton).toHaveAttribute('aria-pressed', 'true');
    expect(listButton).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(listButton);

    expect(listButton).toHaveAttribute('aria-pressed', 'true');
    expect(mockStorage.get('shop-product-list-view-mode')).toBe('list');
    expect(document.querySelector('.product-list__grid--list')).not.toBeNull();
    expect(document.querySelector('.product-list__card[data-view-mode="list"]')).not.toBeNull();
    expect(screen.getByText('Automatic feeder for small pets')).toBeInTheDocument();
    expect(screen.getByText('In Stock')).toBeInTheDocument();
  });

  it('declutters first-fold chrome without duplicating hero pick or stats in smart bar and keeps results grid ahead of checkout path', async () => {
    renderProductList('/products');
    await screen.findAllByText('Smart feeder bowl');

    const heroCard = document.querySelector('.product-list__heroCard');
    expect(heroCard).not.toBeNull();
    expect(heroCard?.textContent).toContain('Smart feeder bowl');
    expect(document.querySelector('.product-list__smartPick')).toBeNull();
    expect(document.querySelector('.product-list__smartStats')).toBeNull();
    expect(document.querySelector('.product-list__mobileNextStep')).toBeNull();
    expect(document.querySelector('.product-list__smartBar--compact')).not.toBeNull();

    const shellSource = fs.readFileSync(path.resolve(__dirname, 'productListShellPanels.tsx'), 'utf8');
    expect(shellSource.indexOf('<ProductListResultsGrid')).toBeLessThan(
      shellSource.indexOf('className="product-list__checkoutPath"'),
    );
    const css = readProductListCss();
    expect(css).toMatch(/@media \(min-width: 960px\)[\s\S]*?\.product-list__toolbarSearch\s*\{\s*display:\s*none;/);
  });

  it('deduplicates repeated recovery CTAs in empty and load-failure states', async () => {
    (productApi.getPage as jest.Mock).mockResolvedValueOnce({
      data: {
        items: [],
        page: 0,
        size: 12,
        total: 0,
        totalPages: 0,
      },
    });

    renderProductList('/products?keyword=no-match');
    await waitFor(() => expect(document.querySelector('[data-product-list-empty-actions="true"]')).not.toBeNull());

    const emptyRoot = document.querySelector('[data-product-list-empty-actions="true"]') as HTMLElement;
    expect(within(emptyRoot).getAllByRole('button', { name: /Coupons/i })).toHaveLength(1);
    expect(within(emptyRoot).getAllByRole('button', { name: /Support/i })).toHaveLength(1);
  });

  it('includes active search keyword or selected category in dynamic title and og:title while keeping canonical /products', async () => {
    (categoryApi.getTopLevel as jest.Mock).mockResolvedValue({
      data: [{ id: 3, name: 'Feeding Gear', parentId: null }],
    });

    const keywordView = renderProductList('/products?keyword=feeder');
    await screen.findAllByText('Smart feeder bowl');

    await waitFor(() => {
      expect(document.title).toContain('feeder');
      expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toContain('feeder');
    });
    const keywordCanonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
    expect(keywordCanonical.endsWith('/products')).toBe(true);
    expect(keywordCanonical).not.toContain('keyword=');
    keywordView.unmount();

    const categoryView = renderProductList('/products?categoryId=3');
    await screen.findAllByText('Smart feeder bowl');

    await waitFor(() => {
      expect(document.title).toContain('Feeding Gear');
      expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toContain('Feeding Gear');
    });
    const categoryCanonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
    expect(categoryCanonical.endsWith('/products')).toBe(true);
    expect(categoryCanonical).not.toContain('categoryId=');
    categoryView.unmount();
  });

  it('keeps an explicit ceiling visible on a filtered page and clears only the price', async () => {
    mockMarketCurrency = 'MXN';
    mockMarketRateFromMxn = 1;
    (productApi.getPage as jest.Mock).mockResolvedValue({ data: {
      items: [{ ...catalogProduct, name: 'Budget Toy', price: 150, effectivePrice: 150 }],
      page: 0, size: 12, total: 1, totalPages: 1,
    } });
    try {
      renderProductList('/products?inStockOnly=true&maxPrice=200');
      await screen.findAllByText('Budget Toy');
      expect((screen.getByLabelText('Max') as HTMLInputElement).value).toBe('200');
      fireEvent.click(screen.getByRole('button', { name: 'Clear price range' }));
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/products?inStockOnly=true'));
      expect((screen.getByLabelText('Max') as HTMLInputElement).value).toBe('');
    } finally {
      mockMarketCurrency = 'USD';
      mockMarketRateFromMxn = undefined;
    }
  });

  it('supports quick budget price preset chips and toggles active preset cleanly', async () => {
    mockMarketCurrency = 'MXN';
    mockMarketRateFromMxn = 1;
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          { ...catalogProduct, id: 301, name: 'Budget Toy', price: 150, effectivePrice: 150 },
          { ...catalogProduct, id: 302, name: 'Premium Tower', price: 900, effectivePrice: 900 },
        ],
        page: 0,
        size: 12,
        total: 2,
        totalPages: 1,
      },
    });

    try {
      renderProductList('/products');
      await screen.findAllByText('Budget Toy');

      const presetGroup = screen.getByRole('group', { name: 'Quick budget' });
      const underPreset = within(presetGroup).getByRole('button', { name: /Under \$200\.00/i });
      fireEvent.click(underPreset);

      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products?maxPrice=200');
      });
      expect(underPreset).toHaveAttribute('aria-pressed', 'true');
      expect(productApi.getPage).toHaveBeenLastCalledWith(
        undefined,
        undefined,
        false,
        expect.objectContaining({ maxPrice: 200 }),
        expect.objectContaining({ signal: expect.any(Object) }),
      );

      // Clicking the active preset again clears the price range.
      fireEvent.click(underPreset);
      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products');
        expect(screen.getByTestId('location').textContent).not.toContain('maxPrice=');
      });
    } finally {
      mockMarketCurrency = 'USD';
      mockMarketRateFromMxn = undefined;
    }
  });

  it('validates explicit min/max price inputs and converts cleanly between active display currency and base MXN params', async () => {
    mockMarketCurrency = 'USD';
    mockMarketRateFromMxn = 0.05;
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          { ...catalogProduct, id: 401, name: 'Travel Carrier', price: 1000, effectivePrice: 1000 },
        ],
        page: 0,
        size: 12,
        total: 1,
        totalPages: 1,
      },
    });

    try {
      renderProductList('/products');
      await screen.findAllByText('Travel Carrier');

      const minInput = screen.getByLabelText('Min') as HTMLInputElement;
      const maxInput = screen.getByLabelText('Max') as HTMLInputElement;
      const applyButton = screen.getByRole('button', { name: 'Apply' });

      // Invalid range (min > max) shows alert and does not navigate.
      fireEvent.change(minInput, { target: { value: '30' } });
      fireEvent.change(maxInput, { target: { value: '10' } });
      fireEvent.click(applyButton);

      expect(screen.getByRole('alert')).toHaveTextContent('Min price cannot exceed max price.');
      expect(screen.getByTestId('location')).toHaveTextContent('/products');

      // Valid USD range ($10 – $25 at 0.05 USD/MXN => 200 – 500 MXN).
      fireEvent.change(minInput, { target: { value: '10' } });
      fireEvent.change(maxInput, { target: { value: '25' } });
      fireEvent.click(applyButton);

      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products?minPrice=200&maxPrice=500');
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(productApi.getPage).toHaveBeenLastCalledWith(
        undefined,
        undefined,
        false,
        expect.objectContaining({ minPrice: 200, maxPrice: 500 }),
        expect.objectContaining({ signal: expect.any(Object) }),
      );
      // Inputs remain synced to display currency (200 * 0.05 = 10, 500 * 0.05 = 25).
      expect(minInput.value).toBe('10');
      expect(maxInput.value).toBe('25');
    } finally {
      mockMarketCurrency = 'USD';
      mockMarketRateFromMxn = undefined;
    }
  });

  it('sends open upper-bound minPrice without fabricating maxPrice for Over-X preset and Min-only custom ranges', async () => {
    mockMarketCurrency = 'MXN';
    mockMarketRateFromMxn = 1;
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [
          { ...catalogProduct, id: 501, name: 'Basic Collar', price: 150, effectivePrice: 150 },
          { ...catalogProduct, id: 502, name: 'Pro Feeder', price: 800, effectivePrice: 800 },
        ],
        page: 0,
        size: 12,
        total: 2,
        totalPages: 1,
      },
    });

    try {
      renderProductList('/products');
      await screen.findAllByText('Pro Feeder');

      const presetGroup = screen.getByRole('group', { name: 'Quick budget' });
      const overPreset = within(presetGroup).getByRole('button', { name: /\$500\.00\+/i });
      fireEvent.click(overPreset);

      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products?minPrice=500');
        expect(screen.getByTestId('location').textContent).not.toContain('maxPrice=');
      });
      expect(overPreset).toHaveAttribute('aria-pressed', 'true');
      expect(productApi.getPage).toHaveBeenLastCalledWith(
        undefined,
        undefined,
        false,
        expect.objectContaining({ minPrice: 500, maxPrice: undefined }),
        expect.objectContaining({ signal: expect.any(Object) }),
      );

      // Submitting Min=2000 with blank Max (above current page max of 800) must send only minPrice=2000.
      const minInput = screen.getByLabelText('Min') as HTMLInputElement;
      const maxInput = screen.getByLabelText('Max') as HTMLInputElement;
      const applyButton = screen.getByRole('button', { name: 'Apply' });
      fireEvent.change(minInput, { target: { value: '2000' } });
      fireEvent.change(maxInput, { target: { value: '' } });
      fireEvent.click(applyButton);

      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products?minPrice=2000');
        expect(screen.getByTestId('location').textContent).not.toContain('maxPrice=');
      });
      expect(productApi.getPage).toHaveBeenLastCalledWith(
        undefined,
        undefined,
        false,
        expect.objectContaining({ minPrice: 2000, maxPrice: undefined }),
        expect.objectContaining({ signal: expect.any(Object) }),
      );
      expect(maxInput.value).toBe('');
    } finally {
      mockMarketCurrency = 'USD';
      mockMarketRateFromMxn = undefined;
    }
  });

  it('renders trending and bestseller zero-result recovery chips in ProductListEmptyPanel', async () => {
    (productApi.getPage as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          items: [],
          page: 0,
          size: 12,
          total: 0,
          totalPages: 0,
        },
      })
      .mockResolvedValue({
        data: {
          items: [catalogProduct],
          page: 0,
          size: 12,
          total: 1,
          totalPages: 1,
        },
      });

    renderProductList('/products?keyword=nonexistent-item-xyz');
    await waitFor(() => expect(productApi.getPage).toHaveBeenCalledTimes(1));

    const recoveryGroup = screen.getByRole('group', { name: 'Try popular searches' });
    expect(within(recoveryGroup).getByRole('button', { name: 'Dog food' })).toBeInTheDocument();
    expect(within(recoveryGroup).getByRole('button', { name: 'Cat treats' })).toBeInTheDocument();
    expect(within(recoveryGroup).getByRole('button', { name: 'Pet toys' })).toBeInTheDocument();
    const bestsellersChip = within(recoveryGroup).getByRole('button', { name: 'Bestsellers' });
    expect(bestsellersChip).toBeInTheDocument();

    fireEvent.click(bestsellersChip);
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/products?sort=positive-rate-desc');
    });
  });

  it('renders up to 4 variant swatches with +N overflow, secondary hover preview image, and swaps thumbnail/price/links inline', async () => {
    mockMarketCurrency = 'MXN';
    mockMarketRateFromMxn = 1;
    const variantProduct = {
      ...catalogProduct,
      id: 601,
      name: 'Comfort Harness',
      price: 120,
      effectivePrice: 120,
      originalPrice: 150,
      stock: 15,
      imageUrl: '/uploads/harness-main.jpg',
      images: ['/uploads/harness-main.jpg', '/uploads/harness-angle2.jpg'],
      optionGroups: [{ name: 'Color', values: ['Black', 'Blue', 'Green', 'Pink', 'Red'] }],
      variants: [
        { sku: 'HAR-BLK', options: { Color: 'Black' }, price: 120, stock: 5, imageUrl: '/uploads/harness-black.jpg' },
        { sku: 'HAR-BLU', options: { Color: 'Blue' }, price: 145, stock: 4, imageUrl: '/uploads/harness-blue.jpg' },
        { sku: 'HAR-GRN', options: { Color: 'Green' }, price: 130, stock: 3, imageUrl: '/uploads/harness-green.jpg' },
        { sku: 'HAR-PNK', options: { Color: 'Pink' }, price: 135, stock: 2, imageUrl: '/uploads/harness-pink.jpg' },
        { sku: 'HAR-RED', options: { Color: 'Red' }, price: 150, stock: 1, imageUrl: '/uploads/harness-red.jpg' },
      ],
    };
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [variantProduct],
        page: 0,
        size: 12,
        total: 1,
        totalPages: 1,
      },
    });

    try {
      const { container } = renderProductList('/products');
      await screen.findAllByText('Comfort Harness');

      // Secondary hover preview image rendered from product.images[1].
      const secondaryImg = container.querySelector('.product-list__image--secondary') as HTMLImageElement | null;
      expect(secondaryImg).toBeTruthy();
      expect(secondaryImg?.getAttribute('src')).toContain('harness-angle2.jpg');

      // Up to 4 swatches + "+1" overflow link.
      const swatchButtons = container.querySelectorAll('[data-card-variant-swatch]');
      expect(swatchButtons).toHaveLength(4);
      expect(container.querySelector('[data-card-variant-overflow="true"]')).toHaveTextContent('+1');

      // Clicking "Blue" swatch swaps thumbnail, displayed price, readiness/stock strip, and PDP link.
      const blueSwatch = screen.getByRole('button', { name: 'Select variant Blue' });
      fireEvent.click(blueSwatch);
      expect(blueSwatch).toHaveAttribute('aria-pressed', 'true');

      const card = container.querySelector('.product-list__card') as HTMLElement;
      expect(within(card).getByText('$145.00')).toBeInTheDocument();
      const confidenceStrip = card.querySelector('.product-list__confidenceStrip') as HTMLElement;
      expect(within(confidenceStrip).getByText('Quick add')).toBeInTheDocument();
      expect(within(confidenceStrip).getByText('4 left')).toBeInTheDocument();
      const primaryImg = card.querySelector('.product-list__image--primary') as HTMLImageElement;
      expect(primaryImg.getAttribute('src')).toContain('harness-blue.jpg');
      const titleLink = card.querySelector('.product-list__titleLink') as HTMLAnchorElement;
      expect(titleLink.getAttribute('href')).toBe('/products/601?variant=HAR-BLU');

      // Clicking Quick add carries the selected Blue option into the Quick-Add modal.
      fireEvent.click(within(card).getByRole('button', { name: /Quick add: Comfort Harness/i }));
      const quickAddDialog = await screen.findByRole('dialog');
      expect(within(quickAddDialog).getByRole('button', { name: 'Color: Comfort Harness' })).toHaveTextContent('Blue');
      expect(within(quickAddDialog).getByText('Selection ready.')).toBeInTheDocument();
      expect(within(quickAddDialog).getByText('$145.00')).toBeInTheDocument();
      fireEvent.click(within(quickAddDialog).getByRole('button', { name: /Reset: Comfort Harness/i }));
      expect(within(quickAddDialog).getByText('$120.00')).toBeInTheDocument();
      expect(within(quickAddDialog).getByRole('button', { name: /^Add to cart: Comfort Harness/i })).toBeDisabled();
    } finally {
      mockMarketCurrency = 'USD';
      mockMarketRateFromMxn = undefined;
    }
  });

  it('routes zero-result recovery chips using canonical queries decoupled from display labels', async () => {
    (productApi.getPage as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          items: [],
          page: 0,
          size: 12,
          total: 0,
          totalPages: 0,
        },
      })
      .mockResolvedValue({
        data: {
          items: [catalogProduct],
          page: 0,
          size: 12,
          total: 1,
          totalPages: 1,
        },
      });

    renderProductList('/products?keyword=nonexistent-item-xyz');
    const recoveryGroup = await screen.findByRole('group', { name: 'Try popular searches' });
    fireEvent.click(within(recoveryGroup).getByRole('button', { name: 'Dog food' }));
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=food');
    });
  });

  it('surfaces a Shop for {pet} chip for signed-in shoppers with a saved pet profile and filters by species', async () => {
    mockStorage.set('token', 'signed-in-token');
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getPersonalizedRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (petProfileApi.getMine as jest.Mock).mockResolvedValueOnce({
      data: [{ id: 9, name: 'Luna', petType: 'DOG', breed: 'Beagle', weight: 12, size: 'MEDIUM' }],
    });
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [catalogProduct],
        page: 0,
        size: 12,
        total: 1,
        totalPages: 1,
      },
    });

    try {
      renderProductList('/products');
      const petChip = await screen.findByRole('button', { name: 'Shop for Luna' });
      expect(petChip).toHaveAttribute('data-pet-shop-for-chip', 'true');
      expect(petChip).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(petChip);
      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=dog');
      });
    } finally {
      mockStorage.delete('token');
    }
  });

  it('clears conflicting categoryId and collection when activating the pet shop-for chip and supports switching between 2+ pets', async () => {
    mockStorage.set('token', 'multi-pet-plp-token');
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getPersonalizedRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (petProfileApi.getMine as jest.Mock).mockResolvedValueOnce({
      data: [
        { id: 9, name: 'Luna', petType: 'DOG', breed: 'Beagle', weight: 12, size: 'MEDIUM' },
        { id: 10, name: 'Mochi', petType: 'CAT', breed: 'Siamese', weight: 4, size: 'SMALL' },
      ],
    });
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [catalogProduct],
        page: 0,
        size: 12,
        total: 1,
        totalPages: 1,
      },
    });

    try {
      const { container } = renderProductList('/products?categoryId=2&collection=smart-devices');
      const petChip = await screen.findByRole('button', { name: 'Shop for Luna' });
      const switcher = container.querySelector('[data-pet-switcher="true"]');
      expect(switcher).toBeTruthy();

      fireEvent.click(petChip);
      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=dog');
      });
      expect(screen.getByTestId('location').textContent).not.toContain('categoryId=');
      expect(screen.getByTestId('location').textContent).not.toContain('collection=');

      const mochiPill = within(switcher as HTMLElement).getByRole('button', { name: 'Mochi' });
      fireEvent.click(mochiPill);
      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=cat');
      });
      expect(await screen.findByRole('button', { name: 'Shop for Mochi' })).toBeInTheDocument();
    } finally {
      mockStorage.delete('token');
    }
  });

  it('toggles product compare state in-place on PLP cards without navigating to /compare', async () => {
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [catalogProduct],
        page: 0,
        size: 12,
        total: 1,
        totalPages: 1,
      },
    });

    renderProductList('/products');
    await screen.findAllByText('Smart feeder bowl');
    const compareButton = screen.getByRole('button', { name: /Compare: Smart feeder bowl/i });
    fireEvent.click(compareButton);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Comparing: Smart feeder bowl/i })).toBeInTheDocument();
    });
    expect(screen.getByTestId('location')).toHaveTextContent('/products');

    fireEvent.click(screen.getByRole('button', { name: /Comparing: Smart feeder bowl/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Compare: Smart feeder bowl/i })).toBeInTheDocument();
    });
    expect(screen.getByTestId('location')).toHaveTextContent('/products');
  });

  it('hydrates dynamic catalog facet counts cleanly when productApi.getFacets resolves', async () => {
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [catalogProduct],
        page: 0,
        size: 12,
        total: 1,
        totalPages: 1,
      },
    });
    (productApi.getFacets as jest.Mock).mockResolvedValueOnce({
      data: {
        totalMatching: 12,
        inStockCount: 9,
        discountCount: 4,
        brands: [{ name: 'PawTech', count: 5 }],
        petSizes: [{ value: 'Small', count: 6 }],
        materials: [],
        colors: [],
        ratingThresholds: { '4': 7, '3': 10 },
      },
    });

    renderProductList('/products');
    await screen.findAllByText('Smart feeder bowl');

    await waitFor(() => {
      const stockFacet = document.querySelector('[data-facet-count="inStock"]');
      expect(stockFacet).toHaveTextContent('(9)');
    });
    expect(document.querySelector('[data-facet-count="rating-4"]')).toHaveTextContent('(7)');
  });

  it('renders nested category tree counts and Brand Context banner via categoryApi.getTree and brandApi.getById', async () => {
    (categoryApi.getTree as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 3,
          name: 'Dogs',
          productCount: 14,
          children: [{ id: 31, name: 'Smart Feeders', parentId: 3, productCount: 4, children: [] }],
        },
      ],
    });
    (brandApi.getAll as jest.Mock).mockResolvedValue({
      data: [{ id: 5, name: 'PawTech', productCount: 7 }],
    });
    (brandApi.getById as jest.Mock).mockResolvedValue({
      data: {
        id: 5,
        name: 'PawTech',
        description: 'Connected hydration & feeding essentials',
        websiteUrl: 'https://pawtech.example.com',
        productCount: 7,
      },
    });
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [{ ...catalogProduct, brand: 'PawTech' }],
        page: 0,
        size: 12,
        total: 1,
        totalPages: 1,
      },
    });

    renderProductList('/products?brand=PawTech');
    await screen.findAllByText('Smart feeder bowl');

    expect(await screen.findByTestId('product-list-brand-banner')).toHaveTextContent('Connected hydration & feeding essentials');
    expect(screen.getByTestId('product-list-brand-banner')).toHaveTextContent('7 products');
    expect(screen.getByRole('button', { name: 'Smart Feeders' })).toHaveTextContent('(4)');
    expect(brandApi.getById).toHaveBeenCalledWith(5, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it('filters by Round 11 petType and lifeStage facet pills and shows explainable petFit chips', async () => {
    clearPetProfilesCache();
    mockStorage.set('token', 'round11-plp-token');
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getPersonalizedRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (petProfileApi.getMine as jest.Mock).mockResolvedValueOnce({
      data: [{ id: 15, name: 'Mochi', petType: 'CAT', breed: 'Siamese', birthday: '2016-01-01', weight: 4, size: 'SMALL' }],
    });
    (productApi.getFacets as jest.Mock).mockResolvedValue({
      data: {
        totalMatching: 1,
        inStockCount: 1,
        discountCount: 0,
        brands: [],
        petSizes: [],
        materials: [],
        colors: [],
        petTypes: [{ value: 'CAT', count: 3 }],
        lifeStages: [{ value: 'SENIOR', count: 2 }],
        ratingThresholds: {},
      },
    });
    (productApi.getPage as jest.Mock).mockResolvedValue({
      data: {
        items: [{
          ...catalogProduct,
          id: 202,
          name: 'Grain-Free Senior Cat Salmon Dry Food 2kg',
          specifications: { Species: 'Cat', 'Life Stage': 'Senior', Formula: 'Grain-free', Weight: '2 kg' },
        }],
        page: 0,
        size: 12,
        total: 1,
        totalPages: 1,
      },
    });

    try {
      const { container } = renderProductList('/products');
      await screen.findAllByText('Grain-Free Senior Cat Salmon Dry Food 2kg');

      expect(container.querySelector('[data-fits-pet-badge="true"]')).toBeTruthy();

      const catFilterBtn = container.querySelector('[data-pet-type-filter="CAT"]') as HTMLButtonElement;
      expect(catFilterBtn).toBeTruthy();
      expect(catFilterBtn).toHaveTextContent('(3)');
      fireEvent.click(catFilterBtn);

      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('/products?petType=CAT');
      });

      const seniorFilterBtn = container.querySelector('[data-life-stage-filter="SENIOR"]') as HTMLButtonElement;
      expect(seniorFilterBtn).toBeTruthy();
      fireEvent.click(seniorFilterBtn);

      await waitFor(() => {
        expect(screen.getByTestId('location')).toHaveTextContent('petType=CAT&lifeStage=SENIOR');
        expect(productApi.getPage).toHaveBeenLastCalledWith(
          undefined,
          undefined,
          false,
          expect.objectContaining({ petType: 'CAT', lifeStage: 'SENIOR' }),
          expect.any(Object),
        );
      });
    } finally {
      mockStorage.delete('token');
    }
  });
});
