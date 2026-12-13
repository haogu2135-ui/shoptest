import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import Navbar from './Navbar';
import { announcementApi, searchApi } from '../api';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { readSearchHistory, recordSearchHistoryTerm } from '../utils/searchHistory';

jest.mock('../api', () => ({
  announcementApi: { getActive: jest.fn() },
  cartApi: { getItems: jest.fn() },
  clearStoredAuthSession: jest.fn(),
  couponApi: { getAvailableByUser: jest.fn() },
  createApiAbortController: () => new AbortController(),
  notificationApi: { getUnreadCount: jest.fn() },
  productApi: { getByIds: jest.fn() },
  searchApi: { suggest: jest.fn(), trending: jest.fn() },
  userApi: { getProfile: jest.fn(), logout: jest.fn() },
  wishlistApi: { getCount: jest.fn() },
}));

jest.mock('../api/admin', () => ({
  adminApi: { getMyPermissions: jest.fn() },
}));

jest.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    user: null,
    token: '',
    login: jest.fn(),
    logout: jest.fn(),
    loading: false,
  }),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    currency: 'USD',
    setCurrency: jest.fn(),
    market: { freeShippingThreshold: 49 },
    formatMoney: (amount: number) => `$${Number(amount || 0).toFixed(2)}`,
  }),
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
    LANGUAGE_LABELS: { en: 'English' },
    SUPPORTED_LANGUAGES: ['en'],
    useLanguage: () => ({ language: mockLanguage, setLanguage: jest.fn(), t }),
  };
});

jest.mock('../utils/mobileUpdate', () => ({
  currentMobileVersionCode: jest.fn(() => 10023),
  fetchLatestMobileRelease: jest.fn(),
  isNativeAndroidApp: jest.fn(() => false),
  isNativeMobileApp: jest.fn(() => false),
  openMobileReleaseDownload: jest.fn(),
  resolveMobileReleaseDownloadUrl: jest.fn(),
}));

jest.mock('../utils/nonBlockingError', () => ({
  reportNonBlockingError: jest.fn(),
}));

jest.mock('../utils/searchHistory', () => ({
  SEARCH_HISTORY_KEY: 'shop-search-history',
  SEARCH_HISTORY_UPDATED_EVENT: 'shop:search-history-updated',
  readSearchHistory: jest.fn(),
  recordSearchHistoryTerm: jest.fn(),
  writeSearchHistory: jest.fn(),
}));

const { fetchLatestMobileRelease, resolveMobileReleaseDownloadUrl } = require('../utils/mobileUpdate');

const LocationProbe = () => {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}{location.search}</span>;
};

let mockLanguage = 'en';
const navbarTree = (initialPath = '/') => (
  <MemoryRouter initialEntries={[initialPath]}>
    <Navbar />
    <LocationProbe />
  </MemoryRouter>
);
const renderNavbar = (initialPath = '/') => render(navbarTree(initialPath));

const flushMicrotasks = async () => {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  });
};

describe('Navbar Live Search Autocomplete', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    jest.clearAllMocks();
    (announcementApi.getActive as jest.Mock).mockResolvedValue({ data: [] });
    (fetchLatestMobileRelease as jest.Mock).mockResolvedValue(null);
    (resolveMobileReleaseDownloadUrl as jest.Mock).mockReturnValue('');
    (readSearchHistory as jest.Mock).mockReturnValue(['cat harness']);
    (recordSearchHistoryTerm as jest.Mock).mockImplementation((term: string) => [term]);
    (searchApi.trending as jest.Mock).mockResolvedValue({
      data: { keywords: [], categories: [] },
    });
    (searchApi.suggest as jest.Mock).mockResolvedValue({
      data: {
        keywords: ['dog leash retractable'],
        categories: [{ id: 12, name: 'Dog Walking', iconUrl: null, productCount: 18 }],
        products: [
          {
            id: 405,
            name: 'Reflective Dog Leash',
            price: 29.99,
            originalPrice: 39.99,
            effectivePrice: 24.99,
            imageUrl: '/assets/products/leash.jpg',
            brand: 'PawTrail',
            rating: 4.8,
            averageRating: 4.8,
            stock: 10,
          },
        ],
      },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows recent search history and popular chips when focused and empty', () => {
    renderNavbar();
    const input = screen.getByRole('combobox');
    expect(input).toHaveAttribute('aria-expanded', 'false');

    fireEvent.focus(input);

    expect(input).toHaveAttribute('aria-expanded', 'true');
    const listbox = screen.getByRole('listbox');
    expect(listbox).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'cat harness' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /dog toys/i })).toBeInTheDocument();
  });

  it('debounces suggest API by 250ms, aborts stale requests, and renders highlighted keywords, categories, and product previews', async () => {
    jest.useFakeTimers('modern');
    const signals: AbortSignal[] = [];
    (searchApi.suggest as jest.Mock).mockImplementation((query: string, _limit: number, options?: { signal?: AbortSignal }) => {
      if (options?.signal) signals.push(options.signal);
      if (query === 'dog') {
        return new Promise(() => {}); // Stale in-flight request
      }
      return Promise.resolve({
        data: {
          keywords: ['dog leash retractable'],
          categories: [{ id: 12, name: 'Dog Walking', iconUrl: null, productCount: 18 }],
          products: [
            {
              id: 405,
              name: 'Reflective Dog Leash',
              price: 29.99,
              originalPrice: 39.99,
              effectivePrice: 24.99,
              imageUrl: '/assets/products/leash.jpg',
              brand: 'PawTrail',
              rating: 4.8,
              averageRating: 4.8,
              stock: 10,
            },
          ],
        },
      });
    });

    renderNavbar();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'dog' } });

    act(() => {
      jest.advanceTimersByTime(249);
    });
    expect(searchApi.suggest).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(searchApi.suggest).toHaveBeenCalledTimes(1);
    expect(searchApi.suggest).toHaveBeenCalledWith('dog', 8, expect.objectContaining({ signal: expect.any(Object) }));
    expect(signals[0].aborted).toBe(false);

    // Typing a newer query aborts the in-flight stale request
    fireEvent.change(input, { target: { value: 'dog leash' } });
    expect(signals[0].aborted).toBe(true);

    act(() => {
      jest.advanceTimersByTime(250);
    });
    await flushMicrotasks();

    expect(searchApi.suggest).toHaveBeenCalledTimes(2);
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getByText('Suggestions')).toBeInTheDocument();
    expect(within(listbox).getByText('Categories')).toBeInTheDocument();
    expect(within(listbox).getByText('Products')).toBeInTheDocument();
    expect(within(listbox).getByText('$24.99')).toBeInTheDocument();
    expect(within(listbox).getByText('In stock')).toBeInTheDocument();
    expect(within(listbox).getByText('18 items')).toBeInTheDocument();

    // Clicking product preview navigates directly to PDP
    fireEvent.click(screen.getByRole('option', { name: /Reflective Dog Leash/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('/products/405');
  });

  it('supports ArrowDown, ArrowUp, Enter, and Escape keyboard navigation with aria-activedescendant', async () => {
    jest.useFakeTimers('modern');
    renderNavbar();

    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'dog' } });

    act(() => {
      jest.advanceTimersByTime(250);
    });
    await flushMicrotasks();

    // Move to first option (keyword), then second (category: Dog Walking)
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const firstActiveId = input.getAttribute('aria-activedescendant');
    expect(firstActiveId).toBeTruthy();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const secondActiveId = input.getAttribute('aria-activedescendant');
    expect(secondActiveId).not.toBe(firstActiveId);

    // ArrowUp returns to first, ArrowDown goes back to category
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.getAttribute('aria-activedescendant')).toBe(firstActiveId);

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByTestId('location')).toHaveTextContent('/products?categoryId=12');

    // Escape closes the dropdown
    fireEvent.focus(input);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-activedescendant');
  });

  it('gracefully falls back without crashing when suggest API fails', async () => {
    jest.useFakeTimers('modern');
    const suggestError = new Error('Suggest service unavailable');
    (searchApi.suggest as jest.Mock).mockRejectedValue(suggestError);

    renderNavbar();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'catnip' } });

    act(() => {
      jest.advanceTimersByTime(250);
    });
    await flushMicrotasks();

    expect(reportNonBlockingError).toHaveBeenCalledWith('Navbar.fetchSearchSuggestions', suggestError);
    expect(screen.getByRole('option', { name: 'Search all for "catnip"' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'cat harness' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: 'Search all for "catnip"' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=catnip');
  });

  it('pins the View-all footer sticky and avoids horizontal padding on search highlight marks', async () => {
    jest.useFakeTimers('modern');
    renderNavbar();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'dog' } });

    act(() => {
      jest.advanceTimersByTime(250);
    });
    await flushMicrotasks();

    const viewAllBtn = screen.getByRole('option', { name: 'Search all for "dog"' });
    expect(viewAllBtn.closest('.shop-nav__suggestSection--footer')).toBeInTheDocument();

    const navbarCss = fs.readFileSync(path.resolve(__dirname, 'Navbar.css'), 'utf8');
    expect(navbarCss).toMatch(/\.shop-nav__suggestSection--footer\s*\{[\s\S]*?position:\s*sticky;[\s\S]*?bottom:\s*0;/);
    expect(navbarCss).toMatch(/\.shop-nav__suggestHighlight\s*\{[\s\S]*?padding:\s*0;/);
  });

  it('focuses search input on global / shortcut and ignores / inside form inputs or with modifiers', () => {
    renderNavbar();
    const input = screen.getByRole('combobox') as HTMLInputElement;
    expect(input).toHaveAttribute('aria-keyshortcuts', '/');
    expect(document.activeElement).not.toBe(input);

    // Modifier held -> ignored
    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    expect(document.activeElement).not.toBe(input);

    // Focus inside another input -> ignored
    const otherInput = document.createElement('input');
    document.body.appendChild(otherInput);
    otherInput.focus();
    fireEvent.keyDown(otherInput, { key: '/' });
    expect(document.activeElement).toBe(otherInput);
    document.body.removeChild(otherInput);

    // Plain '/' outside inputs -> focuses search input and opens suggestions
    fireEvent.keyDown(window, { key: '/' });
    expect(document.activeElement).toBe(input);
    expect(input).toHaveAttribute('aria-expanded', 'true');
  });

  it('routes pet nav buttons using localized nav.petKeywords values', () => {
    renderNavbar();
    const walkingBtn = screen.getByRole('button', { name: 'Walking' });
    fireEvent.click(walkingBtn);
    expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=walking');

    const smallPetsBtn = screen.getByRole('button', { name: 'Small Pets' });
    fireEvent.click(smallPetsBtn);
    expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=small%20pets');
  });

  it('routes popular suggestion chips and quick buttons to canonical search queries', () => {
    renderNavbar();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);

    const popularChip = screen.getByRole('option', { name: /dog toys/i });
    fireEvent.click(popularChip);
    expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=toys');

    const litterButton = screen.getByRole('button', { name: 'cat litter' });
    fireEvent.click(litterButton);
    expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=litter');
  });

  it('refreshes trending and the current query after changing languages', async () => {
    jest.useFakeTimers('modern');
    (searchApi.trending as jest.Mock).mockResolvedValueOnce({ data: { keywords: ['feeders'] } })
      .mockResolvedValueOnce({ data: { keywords: ['comederos'] } });
    const { rerender } = renderNavbar();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    await flushMicrotasks();
    expect(screen.getByRole('option', { name: 'feeders' })).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'dog' } });
    act(() => { jest.advanceTimersByTime(250); });
    await flushMicrotasks();
    mockLanguage = 'es';
    rerender(navbarTree());
    act(() => { jest.advanceTimersByTime(250); });
    await flushMicrotasks();
    expect(searchApi.suggest).toHaveBeenCalledTimes(2);
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByRole('option', { name: 'comederos' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'feeders' })).toBeNull();
  });

  it('fetches and routes live trending keywords and category chips when search opens', async () => {
    (searchApi.trending as jest.Mock).mockResolvedValueOnce({
      data: {
        keywords: ['joint chews', 'grain free kibble'],
        categories: [{ id: 7, name: 'Dental Care', imageUrl: null, productCount: 14 }],
      },
    });

    renderNavbar();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    await flushMicrotasks();

    expect(searchApi.trending).toHaveBeenCalledWith(8, expect.objectContaining({ signal: expect.any(Object) }));
    const keywordChip = screen.getByRole('option', { name: 'joint chews' });
    const categoryChip = screen.getByRole('option', { name: /Dental Care/i });
    expect(keywordChip).toBeInTheDocument();
    expect(categoryChip).toBeInTheDocument();

    fireEvent.click(keywordChip);
    expect(screen.getByTestId('location')).toHaveTextContent('/products?keyword=joint%20chews');

    fireEvent.change(input, { target: { value: '' } });
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole('option', { name: /Dental Care/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('/products?categoryId=7');
  });
});
