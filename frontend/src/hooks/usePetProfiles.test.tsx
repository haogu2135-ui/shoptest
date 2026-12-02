import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { petProfileApi } from '../api';
import { dispatchAuthSessionChanged } from '../utils/authEvents';
import {
  ACTIVE_PET_STORAGE_KEY,
  clearPetProfilesCache,
  dispatchPetsUpdated,
  usePetProfiles,
} from './usePetProfiles';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  petProfileApi: {
    getMine: jest.fn(),
  },
}));

const mockedGetMine = petProfileApi.getMine as jest.Mock;

const Harness: React.FC<{ label?: string }> = ({ label = 'primary' }) => {
  const { pets, activePet, setActivePetId, loading } = usePetProfiles();
  return (
    <div data-testid={`harness-${label}`}>
      <span data-testid={`loading-${label}`}>{String(loading)}</span>
      <span data-testid={`count-${label}`}>{pets.length}</span>
      <span data-testid={`active-${label}`}>{activePet ? `${activePet.id}:${activePet.name}` : 'none'}</span>
      {pets.map((pet) => (
        <button
          key={pet.id}
          type="button"
          data-testid={`select-${label}-${pet.id}`}
          onClick={() => setActivePetId(pet.id)}
        >
          {pet.name}
        </button>
      ))}
    </div>
  );
};

describe('usePetProfiles', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearPetProfilesCache();
  });

  it('returns empty state without fetching when unauthenticated', () => {
    render(<Harness />);
    expect(mockedGetMine).not.toHaveBeenCalled();
    expect(screen.getByTestId('loading-primary').textContent).toBe('false');
    expect(screen.getByTestId('count-primary').textContent).toBe('0');
    expect(screen.getByTestId('active-primary').textContent).toBe('none');
  });

  it('fetches once per authenticated session and syncs activePetId via sessionStorage across consumers', async () => {
    window.localStorage.setItem('token', 'jwt-user-1');
    mockedGetMine.mockResolvedValue({
      data: [
        { id: 101, name: 'Max', species: 'DOG', breed: 'Beagle', weightKg: 12 },
        { id: 102, name: 'Luna', species: 'CAT', breed: 'Siamese', weightKg: 4 },
      ],
    });

    render(
      <>
        <Harness label="plp" />
        <Harness label="pdp" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('count-plp').textContent).toBe('2');
      expect(screen.getByTestId('count-pdp').textContent).toBe('2');
    });

    expect(mockedGetMine).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('active-plp').textContent).toBe('101:Max');
    expect(screen.getByTestId('active-pdp').textContent).toBe('101:Max');

    fireEvent.click(screen.getByTestId('select-plp-102'));

    await waitFor(() => {
      expect(screen.getByTestId('active-plp').textContent).toBe('102:Luna');
      expect(screen.getByTestId('active-pdp').textContent).toBe('102:Luna');
    });
    expect(window.sessionStorage.getItem(ACTIVE_PET_STORAGE_KEY)).toBe('102');
  });

  it('refreshes on shop:pets-updated and clears cache on auth logout', async () => {
    window.localStorage.setItem('token', 'jwt-user-2');
    mockedGetMine
      .mockResolvedValueOnce({
        data: [{ id: 201, name: 'Milo', species: 'DOG' }],
      })
      .mockResolvedValueOnce({
        data: [
          { id: 201, name: 'Milo', species: 'DOG' },
          { id: 202, name: 'Nala', species: 'CAT' },
        ],
      });

    render(<Harness />);

    await waitFor(() => {
      expect(screen.getByTestId('count-primary').textContent).toBe('1');
    });

    act(() => {
      dispatchPetsUpdated();
    });

    await waitFor(() => {
      expect(screen.getByTestId('count-primary').textContent).toBe('2');
    });
    expect(mockedGetMine).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId('select-primary-202'));
    expect(window.sessionStorage.getItem(ACTIVE_PET_STORAGE_KEY)).toBe('202');

    act(() => {
      window.localStorage.removeItem('token');
      dispatchAuthSessionChanged();
    });

    await waitFor(() => {
      expect(screen.getByTestId('count-primary').textContent).toBe('0');
      expect(screen.getByTestId('active-primary').textContent).toBe('none');
    });
    expect(window.sessionStorage.getItem(ACTIVE_PET_STORAGE_KEY)).toBeNull();
  });
});
