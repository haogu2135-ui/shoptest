import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import Home from './Home';
import { HomeSeckillSection } from './homeSeckillPanel';
import { seckillApi } from '../api';
import { addGuestCartItem } from '../utils/guestCart';
import { reportNonBlockingError } from '../utils/nonBlockingError';

jest.mock('../utils/guestCart', () => ({ ...jest.requireActual('../utils/guestCart'), addGuestCartItem: jest.fn() }));

jest.mock('../components/HomePetGallery', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../components/SocialProofToast', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../api', () => ({
  categoryApi: { getTopLevel: jest.fn() },
  createApiAbortController: () => new AbortController(),
  petGalleryApi: {
    getAll: jest.fn(() => Promise.resolve({ data: [] })),
    getQuota: jest.fn(() => Promise.resolve({ data: { canUpload: true, remaining: 3 } })),
  },
  productApi: {
    getAll: jest.fn(),
    getByIds: jest.fn(() => Promise.resolve({ data: [] })),
    getFeatured: jest.fn(),
    getPersonalizedRecommendations: jest.fn(() => Promise.resolve({ data: [] })),
    prefetchById: jest.fn(),
  },
  seckillApi: {
    getCampaigns: jest.fn(),
  },
  wishlistApi: {
    getByUser: jest.fn(() => Promise.resolve({ data: [] })),
  },
  cartApi: {
    addItem: jest.fn(),
  },
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    currency: 'USD',
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    market: { freeShippingThreshold: 49 },
    setCurrency: jest.fn(),
  }),
}));

jest.mock('../hooks/useDocumentVisibility', () => ({
  useDocumentVisibility: () => true,
}));

jest.mock('../utils/nonBlockingError', () => ({
  reportNonBlockingError: jest.fn(),
}));

jest.mock('../utils/productCatalogSnapshot', () => ({
  buildProductCatalogFallbackCategories: jest.fn(() => []),
  loadFallbackProductCatalog: jest.fn(() => []),
  loadProductCatalogSnapshot: jest.fn(() => null),
  saveProductCatalogSnapshot: jest.fn(),
}));

jest.mock('../utils/productViewPreferences', () => ({
  PRODUCT_VIEW_PREFERENCES_KEY: 'shop-product-view-preferences',
  clearProductViewHistory: jest.fn(),
  loadProductViewPreferences: jest.fn(() => ({
    categories: {},
    brands: {},
    tags: {},
    recent: [],
    recentEntries: [],
  })),
}));

jest.mock('../utils/safeStorage', () => ({
  getLocalStorageItem: jest.fn(() => null),
  hasStoredValue: jest.fn(() => false),
  setLocalStorageItem: jest.fn(),
}));

jest.mock('../utils/nativeScroll', () => ({
  addAppScrollListener: jest.fn(() => jest.fn()),
  getAppScrollMetrics: jest.fn(() => ({ scrollTop: 0, scrollHeight: 900, viewportHeight: 800 })),
}));

jest.mock('../i18n', () => {
  const en = require('../locales/en.json');
  const readNested = (source: Record<string, unknown>, key: string): unknown => key.split('.').reduce<unknown>((current, part) => (
    current && typeof current === 'object' ? (current as Record<string, unknown>)[part] : undefined
  ), source);
  const t = (key: string, params?: Record<string, string | number>) => {
    const translated = readNested(en, key);
    let template = typeof translated === 'string' ? translated : key;
    if (params) {
      Object.entries(params).forEach(([paramKey, value]) => {
        if (paramKey === 'defaultValue') return;
        template = template.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
      });
    }
    return template;
  };
  return {
    useLanguage: () => ({ language: 'en', setLanguage: jest.fn(), t }),
  };
});

const { categoryApi, petGalleryApi, productApi, wishlistApi } = require('../api');
const { loadProductViewPreferences } = require('../utils/productViewPreferences');
const { buildProductCatalogFallbackCategories, loadFallbackProductCatalog, loadProductCatalogSnapshot } = require('../utils/productCatalogSnapshot');
const { getLocalStorageItem, hasStoredValue } = require('../utils/safeStorage');
const { addAppScrollListener, getAppScrollMetrics } = require('../utils/nativeScroll');

const sampleProduct = {
  id: 101,
  name: 'Orthopedic Dog Bed',
  description: 'Supportive memory foam bed',
  price: 59.99,
  effectivePrice: 59.99,
  stock: 15,
  categoryId: 1,
  imageUrl: '/assets/products/bed.jpg',
  reviewCount: 12,
  positiveRate: 98,
  isFeatured: true,
};

const LocationProbe = () => {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}{location.search}</span>;
};

const renderHome = () => render(
  <MemoryRouter initialEntries={['/']}>
    <Home />
    <LocationProbe />
  </MemoryRouter>,
);

describe('Home Seckill Flash-Sale Showcase', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (categoryApi.getTopLevel as jest.Mock).mockResolvedValue({ data: [{ id: 1, name: 'Dogs' }] });
    (productApi.getAll as jest.Mock).mockResolvedValue({ data: [sampleProduct] });
    (productApi.getFeatured as jest.Mock).mockResolvedValue({ data: [sampleProduct] });
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getPersonalizedRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (petGalleryApi.getAll as jest.Mock).mockResolvedValue({ data: [] });
    (petGalleryApi.getQuota as jest.Mock).mockResolvedValue({ data: { canUpload: true, remaining: 3 } });
    (wishlistApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (loadProductViewPreferences as jest.Mock).mockReturnValue({
      categories: {},
      brands: {},
      tags: {},
      recent: [],
      recentEntries: [],
    });
    (buildProductCatalogFallbackCategories as jest.Mock).mockReturnValue([]);
    (loadFallbackProductCatalog as jest.Mock).mockReturnValue([]);
    (loadProductCatalogSnapshot as jest.Mock).mockReturnValue(null);
    (getLocalStorageItem as jest.Mock).mockReturnValue(null);
    (hasStoredValue as jest.Mock).mockReturnValue(false);
    (addAppScrollListener as jest.Mock).mockReturnValue(jest.fn());
    (getAppScrollMetrics as jest.Mock).mockReturnValue({ scrollTop: 0, scrollHeight: 900, viewportHeight: 800 });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('previews discounted products and passes structured variant choices to the guest cart', async () => {
    const options = { Size: 'Large' };
    const product = { ...sampleProduct, originalPrice: 90, variants: [{ sku: 'BED-L', options, stock: 3, price: 62, imageUrl: '/uploads/large.jpg' }] };
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getAll as jest.Mock).mockResolvedValue({ data: [product] });
    (productApi.getFeatured as jest.Mock).mockResolvedValue({ data: [product] });
    renderHome();
    fireEvent.click((await screen.findAllByRole('button', { name: /quick preview/i }))[0]);
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: /select variant.*large/i }));
    fireEvent.click(dialog.getByRole('button', { name: /quick add/i }));
    expect(addGuestCartItem).toHaveBeenCalledWith(expect.objectContaining({
      id: product.id, price: 62, effectivePrice: 62, stock: 3, imageUrl: '/uploads/large.jpg',
    }), 1, JSON.stringify({ ...options, _variantSku: 'BED-L' }));
  });

  it('renders an active ongoing Seckill campaign with live HH:MM:SS countdown, discount badge, progress bar, and CTAs', async () => {
    jest.useFakeTimers('modern');
    const baseNow = new Date('2026-11-25T10:00:00.000Z').getTime();
    jest.setSystemTime(baseNow);

    (seckillApi.getCampaigns as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 77,
          title: 'Midnight Pet Flash Drop',
          subtitle: 'Limited stock on pet favorites',
          status: 'PUBLISHED',
          state: 'ONGOING',
          startAt: new Date(baseNow - 3600_000).toISOString(),
          endAt: new Date(baseNow + (2 * 3600 + 3 * 60 + 5) * 1000).toISOString(),
          items: [
            {
              id: 501,
              productId: 201,
              productName: 'Smart Fountain Pro',
              imageUrl: '/assets/products/fountain.jpg',
              originalPrice: 100,
              seckillPrice: 60,
              quota: 50,
              sold: 20,
              remaining: 30,
              limitPerUser: 2,
            },
          ],
        },
      ],
    });

    renderHome();
    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    const shelfSection = document.querySelector('[data-home-seckill-shelf="true"]') as HTMLElement;
    expect(shelfSection).not.toBeNull();
    const shelfQueries = within(shelfSection);
    expect(shelfQueries.getByRole('heading', { name: 'Midnight Pet Flash Drop' })).toBeInTheDocument();
    expect(shelfQueries.getByText('-40%')).toBeInTheDocument();
    expect(shelfQueries.getByText('$60.00')).toBeInTheDocument();
    expect(shelfQueries.getByText('$100.00')).toBeInTheDocument();
    expect(shelfQueries.getByText('40% claimed')).toBeInTheDocument();

    const timer = shelfQueries.getByRole('timer');
    expect(timer).toHaveAttribute('data-home-seckill-countdown', '02:03:05');

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(shelfQueries.getByRole('timer')).toHaveAttribute('data-home-seckill-countdown', '02:03:04');

    const progressBar = shelfQueries.getByRole('progressbar');
    expect(progressBar).toHaveAttribute('value', '40');

    const productLink = shelfQueries.getByRole('link', { name: 'Smart Fountain Pro' });
    expect(productLink).toHaveAttribute('href', '/products/201');

    fireEvent.click(shelfQueries.getByRole('button', { name: /Grab Deal: Smart Fountain Pro/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('/seckill');
  }, 15000);

  it('hides the Seckill shelf cleanly when no active campaigns exist', async () => {
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 88,
          title: 'Expired Sale',
          status: 'PUBLISHED',
          state: 'ENDED',
          startAt: '2026-01-01T00:00:00.000Z',
          endAt: '2026-01-02T00:00:00.000Z',
          items: [
            {
              id: 502,
              productId: 202,
              productName: 'Old Deal',
              seckillPrice: 10,
              quota: 10,
              sold: 10,
              remaining: 0,
              limitPerUser: 1,
            },
          ],
        },
      ],
    });

    renderHome();
    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    await screen.findAllByText('Orthopedic Dog Bed', {}, { timeout: 5000 });

    expect(screen.queryByText('Expired Sale')).not.toBeInTheDocument();
    expect(document.querySelector('[data-home-seckill-shelf="true"]')).toBeNull();
  });

  it('falls back cleanly without crashing when seckillApi fails', async () => {
    const apiError = new Error('Seckill unavailable');
    (seckillApi.getCampaigns as jest.Mock).mockRejectedValue(apiError);

    renderHome();
    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    await screen.findAllByText('Orthopedic Dog Bed', {}, { timeout: 5000 });

    await waitFor(() => {
      expect(reportNonBlockingError).toHaveBeenCalledWith('Home.fetchSeckillCampaigns', apiError);
    });
    expect(document.querySelector('[data-home-seckill-shelf="true"]')).toBeNull();
  });

  it('renders upcoming and sold-out states directly via HomeSeckillSection', () => {
    const navigate = jest.fn();
    const onPrefetchProduct = jest.fn();
    const { useLanguage } = require('../i18n');
    const { t } = useLanguage();

    render(
      <MemoryRouter>
        <HomeSeckillSection
          campaign={{
            id: 99,
            title: 'Weekend Flash Preview',
            subtitle: 'Starts soon',
            status: 'PUBLISHED',
            state: 'UPCOMING',
            startAt: '2026-11-26T10:00:00.000Z',
            endAt: '2026-11-26T12:00:00.000Z',
            items: [
              {
                id: 601,
                productId: 301,
                productName: 'Luxury Cat Tree',
                imageUrl: '/assets/products/tree.jpg',
                originalPrice: 80,
                seckillPrice: 48,
                quota: 20,
                sold: 20,
                remaining: 0,
                limitPerUser: 1,
              },
            ],
          }}
          campaignState="UPCOMING"
          countdown={{ days: 0, hours: '01', minutes: '15', seconds: '30', formatted: '01:15:30', remainingMs: 4530000 }}
          formatPrice={(value) => `$${Number(value || 0).toFixed(2)}`}
          navigate={navigate}
          onPrefetchProduct={onPrefetchProduct}
          t={t}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Weekend Flash Preview' })).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveAttribute('data-home-seckill-countdown', '01:15:30');
    expect(screen.getByText('-40%')).toBeInTheDocument();
    expect(screen.getByText('100% claimed')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sold out: Luxury Cat Tree/i }));
    expect(navigate).toHaveBeenCalledWith('/products/301');
  });

  it('routes unauthenticated Orders and Wishlist quick actions to explicit login redirect targets', async () => {
    (seckillApi.getCampaigns as jest.Mock).mockResolvedValue({ data: [] });
    const { useLanguage } = require('../i18n');
    const { t } = useLanguage();

    const { unmount } = renderHome();
    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    await screen.findAllByText('Orthopedic Dog Bed', {}, { timeout: 5000 });

    const quickPanel = document.querySelector('.shopee-mobile-quick-panel') as HTMLElement | null;
    expect(quickPanel).not.toBeNull();
    const panelQueries = within(quickPanel!);

    fireEvent.click(panelQueries.getByRole('button', { name: t('home.quick.orders') }));
    expect(screen.getByTestId('location')).toHaveTextContent('/login?redirect=%2Fprofile%3Ftab%3Dorders');

    fireEvent.click(panelQueries.getByRole('button', { name: t('home.quick.favorites') }));
    expect(screen.getByTestId('location')).toHaveTextContent('/login?redirect=%2Fwishlist');
    unmount();
  });
});
