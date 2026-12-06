import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { petProfileApi, productApi } from '../api';
import { clearPetProfilesCache } from '../hooks/usePetProfiles';
import PetFinder from './PetFinder';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  productApi: {
    getFinderCandidates: jest.fn(),
    getAll: jest.fn(),
  },
  petProfileApi: {
    getMine: jest.fn(),
  },
  cartApi: {
    addItem: jest.fn(),
  },
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string | number>) => {
      if (key === 'pages.petFinder.results') return `Results: ${params?.count ?? 0}`;
      if (key === 'pages.petFinder.matchForPet') return `Match for ${params?.name ?? ''}`;
      if (key === 'pages.petFinder.prefilledForPet') return `Pre-filled for ${params?.name ?? ''}`;
      return key;
    },
  }),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    currency: 'MXN',
    market: { freeShippingThreshold: 500 },
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(0)}`,
  }),
}));

jest.mock('../utils/productCatalogSnapshot', () => ({
  loadFallbackProductCatalog: jest.fn(() => []),
  loadProductCatalogSnapshot: jest.fn(() => null),
  saveProductCatalogSnapshot: jest.fn(),
}));

const STORAGE_KEY = 'shop-pet-finder-preferences';

const catalogProducts = [
  {
    id: 1,
    name: 'Budget Dog Ball',
    description: 'Chew toy for dogs',
    categoryId: 1,
    price: 200,
    effectivePrice: 200,
    stock: 10,
    imageUrl: '/uploads/ball.jpg',
  },
  {
    id: 2,
    name: 'Luxury Dog Condo',
    description: 'Large dog bed house',
    categoryId: 1,
    price: 900,
    effectivePrice: 900,
    stock: 5,
    imageUrl: '/uploads/condo.jpg',
  },
  {
    id: 3,
    name: 'Premium Smart Dog Feeder',
    description: 'Automatic feeder for dogs',
    categoryId: 1,
    price: 1200,
    effectivePrice: 1200,
    stock: 4,
    imageUrl: '/uploads/feeder.jpg',
  },
];

describe('PetFinder repeat-visit budget persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearPetProfilesCache();
    jest.clearAllMocks();
    (productApi.getFinderCandidates as jest.Mock).mockResolvedValue({ data: catalogProducts });
    (productApi.getAll as jest.Mock).mockResolvedValue({ data: catalogProducts });
    (petProfileApi.getMine as jest.Mock).mockResolvedValue({ data: [] });
  });

  it('does not clamp repeat visit to [0, 500] when stored budgetCustomized is false', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        petType: 'all',
        need: 'all',
        priority: 'best',
        budget: [0, 1200],
        budgetCustomized: false,
      }),
    );

    render(
      <MemoryRouter>
        <PetFinder />
      </MemoryRouter>,
    );

    await screen.findByText('Premium Smart Dog Feeder');
    expect(screen.getByText('Luxury Dog Condo')).toBeInTheDocument();
    expect(screen.getByText('$0 - $1200')).toBeInTheDocument();

    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    expect(saved.budgetCustomized).toBe(false);
    expect(saved.budget).toEqual([0, 1200]);
  });

  it('preserves a customized upper bound > 500 while products hydrate instead of clamping to 500', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        petType: 'all',
        need: 'all',
        priority: 'best',
        budget: [100, 950],
        budgetCustomized: true,
      }),
    );

    render(
      <MemoryRouter>
        <PetFinder />
      </MemoryRouter>,
    );

    await screen.findByText('Luxury Dog Condo');
    expect(screen.getByText('$100 - $950')).toBeInTheDocument();
    expect(screen.queryByText('Premium Smart Dog Feeder')).not.toBeInTheDocument();

    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    expect(saved.budgetCustomized).toBe(true);
    expect(saved.budget).toEqual([100, 950]);
  });

  it('falls back to inequality detection for legacy storage entries without budgetCustomized', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        petType: 'all',
        need: 'all',
        priority: 'best',
        budget: [50, 300],
      }),
    );

    render(
      <MemoryRouter>
        <PetFinder />
      </MemoryRouter>,
    );

    await screen.findByText('Budget Dog Ball');
    await waitFor(() => {
      expect(screen.getByText('$50 - $300')).toBeInTheDocument();
    });
    expect(screen.queryByText('Luxury Dog Condo')).not.toBeInTheDocument();

    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    expect(saved.budgetCustomized).toBe(true);
  });

  it('shows saved pet quick-match pills via usePetProfiles and prefills pet preferences in 1 click', async () => {
    window.localStorage.setItem('token', 'demo-jwt');
    (petProfileApi.getMine as jest.Mock).mockResolvedValue({
      data: [
        { id: 7, name: 'Mochi', petType: 'CAT', size: 'SMALL', weight: 4.5 },
        { id: 8, name: 'Max', petType: 'DOG', size: 'LARGE', weight: 28 },
      ],
    });

    render(
      <MemoryRouter>
        <PetFinder />
      </MemoryRouter>,
    );

    const maxPill = await screen.findByRole('button', { name: /Match for Max/i }, { timeout: 5000 });
    expect(screen.getByText('pages.petFinder.savedPetsLabel')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Match for Mochi/i })).toBeInTheDocument();

    fireEvent.click(maxPill);

    await screen.findByText('Pre-filled for Max', undefined, { timeout: 5000 });
    expect(maxPill).toHaveAttribute('aria-pressed', 'true');
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    expect(saved.petType).toBe('dog');
    expect(window.sessionStorage.getItem('shop-active-pet-id')).toBe('8');
  });

  it('maps petType and need to canonical single-term tokens when clicking Search all matching products', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        petType: 'dog',
        need: 'play',
        priority: 'best',
        budget: [0, 1200],
        budgetCustomized: false,
      }),
    );

    const ProductsLocationProbe: React.FC = () => {
      const location = useLocation();
      return <div data-testid="products-search-target">{`${location.pathname}${location.search}`}</div>;
    };

    render(
      <MemoryRouter initialEntries={['/pet-finder']}>
        <Routes>
          <Route path="/pet-finder" element={<PetFinder />} />
          <Route path="/products" element={<ProductsLocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('Budget Dog Ball');
    const searchAllButtons = screen.getAllByRole('button', { name: 'pages.petFinder.searchAll' });
    fireEvent.click(searchAllButtons[0]);

    const probe = await screen.findByTestId('products-search-target');
    expect(probe).toHaveTextContent('/products?keyword=dog+toy');
  });

  it('filters by care scenario chips and surfaces explainable fit reasons and supply cadence for saved pets', async () => {
    window.localStorage.setItem('token', 'demo-jwt');
    (petProfileApi.getMine as jest.Mock).mockResolvedValue({
      data: [
        { id: 9, name: 'Luna', petType: 'CAT', birthday: '2023-02-01', size: 'SMALL', weight: 4 },
      ],
    });
    const domainProducts = [
      {
        id: 101,
        name: 'NutriTail Grain-Free Salmon Cat Food 2kg',
        description: 'Complete dry cat food with salmon for adult cats.',
        categoryId: 9,
        price: 320,
        effectivePrice: 320,
        stock: 15,
        imageUrl: '/uploads/cat-food.jpg',
        specifications: { 'Pet Size': 'Cat', Weight: '2 kg', 'Life Stage': 'Adult' },
      },
      {
        id: 102,
        name: 'Orthopedic Senior Dog Bed',
        description: 'Orthopedic foam bed for senior dogs.',
        categoryId: 4,
        price: 450,
        effectivePrice: 450,
        stock: 8,
        imageUrl: '/uploads/bed.jpg',
        specifications: { 'Pet Size': 'Large', Material: 'Orthopedic foam' },
      },
    ];
    (productApi.getFinderCandidates as jest.Mock).mockResolvedValue({ data: domainProducts });

    render(
      <MemoryRouter>
        <PetFinder />
      </MemoryRouter>,
    );

    const lunaPill = await screen.findByRole('button', { name: /Match for Luna/i }, { timeout: 5000 });
    fireEvent.click(lunaPill);

    await screen.findByText('NutriTail Grain-Free Salmon Cat Food 2kg');
    expect(screen.getByText('petDomain.fitGreat')).toBeInTheDocument();
    expect(screen.getByText('petDomain.reasons.speciesMatch')).toBeInTheDocument();
    expect(screen.getByText('petDomain.supplyFood')).toBeInTheDocument();

    const sensitiveChip = screen.getByRole('button', { name: 'petDomain.scenarios.sensitive_skin' });
    fireEvent.click(sensitiveChip);
    expect(sensitiveChip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('NutriTail Grain-Free Salmon Cat Food 2kg')).toBeInTheDocument();
    expect(screen.queryByText('Orthopedic Senior Dog Bed')).not.toBeInTheDocument();
  });
});
