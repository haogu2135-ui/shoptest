import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { petProfileApi, productApi } from '../api';
import { usePetProfiles } from '../hooks/usePetProfiles';
import PetPersonalizedAssistant from './PetPersonalizedAssistant';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  petProfileApi: {
    getRecommendations: jest.fn(),
  },
  productApi: {
    getPersonalizedRecommendations: jest.fn(),
  },
}));

jest.mock('../hooks/usePetProfiles', () => ({
  usePetProfiles: jest.fn(),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string | number>) => {
      if (key === 'pages.profile.petShopPathTitleWithName') return `Picks for ${params?.name}`;
      return key;
    },
  }),
}));

const mockedGetPetRecommendations = petProfileApi.getRecommendations as jest.Mock;
const mockedGetRecommendations = productApi.getPersonalizedRecommendations as jest.Mock;
const mockedUsePetProfiles = usePetProfiles as jest.Mock;

describe('PetPersonalizedAssistant behavior', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.setItem('token', 'valid-token');
    mockedUsePetProfiles.mockReturnValue({
      pets: [
        { id: 1, name: 'Luna', species: 'DOG' },
        { id: 2, name: 'Milo', species: 'CAT' },
      ],
      activePet: { id: 2, name: 'Milo', species: 'CAT' },
      activePetId: 2,
      setActivePetId: jest.fn(),
      loading: false,
      refresh: jest.fn(),
    });
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('uses activePet from usePetProfiles, passes AbortSignal, and guards against rapid double-click add-to-cart', async () => {
    mockedGetPetRecommendations.mockResolvedValue({ data: [] });
    let requestSignal: AbortSignal | undefined;
    mockedGetRecommendations.mockImplementation((options?: { signal?: AbortSignal }) => {
      requestSignal = options?.signal;
      return Promise.resolve({
        data: [
          { id: 101, name: 'Catnip Wand', price: 149, stock: 5, imageUrl: '/uploads/wand.jpg' },
        ],
      });
    });

    let resolveAdd: () => void = () => undefined;
    const onAdd = jest.fn(() => new Promise<void>((resolve) => {
      resolveAdd = resolve;
    }));

    const { unmount } = render(
      <React.StrictMode>
        <MemoryRouter>
          <PetPersonalizedAssistant onAdd={onAdd} />
        </MemoryRouter>
      </React.StrictMode>,
    );

    expect(await screen.findByText('Picks for Milo')).toBeInTheDocument();
    expect(requestSignal).toBeDefined();

    const quickAddButton = screen.getByRole('button', { name: /pages\.productList\.quickAdd/i });
    fireEvent.click(quickAddButton);
    fireEvent.click(quickAddButton);
    expect(onAdd).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveAdd();
    });

    await waitFor(() => {
      expect(screen.queryByText('Catnip Wand')).not.toBeInTheDocument();
    });

    unmount();
    expect(requestSignal?.aborted).toBe(true);
  });

  it('prefers petProfileApi.getRecommendations for activePet before falling back', async () => {
    mockedGetPetRecommendations.mockResolvedValue({
      data: [{ id: 202, name: 'Salmon Freeze-Dried Treats', price: 99, stock: 8, imageUrl: '/uploads/salmon.jpg' }],
    });

    render(
      <MemoryRouter>
        <PetPersonalizedAssistant />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Salmon Freeze-Dried Treats')).toBeInTheDocument();
    expect(mockedGetPetRecommendations).toHaveBeenCalledWith(2, 8, expect.objectContaining({ signal: expect.anything() }));
    expect(mockedGetRecommendations).not.toHaveBeenCalled();
  });

  it('renders pet life-stage tag, fit reasons, and replenishment cadence hint for consumables', async () => {
    mockedUsePetProfiles.mockReturnValue({
      pets: [{ id: 2, name: 'Milo', petType: 'CAT', birthday: '2023-03-01', weight: 4 }],
      activePet: { id: 2, name: 'Milo', petType: 'CAT', birthday: '2023-03-01', weight: 4 },
      activePetId: 2,
      setActivePetId: jest.fn(),
      loading: false,
      refresh: jest.fn(),
    });
    mockedGetPetRecommendations.mockResolvedValue({
      data: [
        {
          id: 203,
          name: 'NutriTail Grain-Free Salmon Cat Food 2kg',
          description: 'Dry cat food for adult cats.',
          categoryId: 9,
          price: 320,
          stock: 10,
          imageUrl: '/uploads/food.jpg',
          specifications: { Weight: '2 kg', 'Life Stage': 'Adult' },
        },
      ],
    });

    render(
      <MemoryRouter>
        <PetPersonalizedAssistant />
      </MemoryRouter>,
    );

    expect(await screen.findByText('petDomain.lifeStages.ADULT')).toBeInTheDocument();
    expect(screen.getByText('petDomain.reasons.speciesMatch')).toBeInTheDocument();
    expect(screen.getByText('petDomain.supplyFood')).toBeInTheDocument();
  });
});
