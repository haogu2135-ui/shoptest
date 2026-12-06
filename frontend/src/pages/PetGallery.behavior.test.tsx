import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { petGalleryApi } from '../api';
import PetGallery from './PetGallery';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  petGalleryApi: {
    getAll: jest.fn(),
    getQuota: jest.fn(),
    upload: jest.fn(),
    like: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, unknown>) => (
      params && Object.keys(params).length > 0 ? `${key}:${JSON.stringify(params)}` : key
    ),
  }),
}));

describe('PetGallery live vs fallback rendering (#330.7)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
  });

  it('renders only live community photos without merging dummy fallback cards when photos exist', async () => {
    (petGalleryApi.getAll as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 10,
          username: 'real_dog_parent',
          imageUrl: '/uploads/dog1.jpg',
          likeCount: 7,
          likedByMe: false,
          canDelete: false,
        },
        {
          id: 11,
          username: 'real_cat_parent',
          imageUrl: '/uploads/cat1.jpg',
          likeCount: 3,
          likedByMe: false,
          canDelete: false,
        },
      ],
    });

    const { container } = render(
      <MemoryRouter>
        <PetGallery />
      </MemoryRouter>,
    );

    await screen.findByText('@real_dog_parent');
    expect(screen.getByText('@real_cat_parent')).toBeInTheDocument();
    expect(screen.queryByText('@happy_pet_1')).not.toBeInTheDocument();
    expect(screen.queryByText('pages.petGallery.sampleBadge')).not.toBeInTheDocument();
    expect(container.querySelectorAll('.pet-gallery-card')).toHaveLength(2);
    const statValues = Array.from(container.querySelectorAll('.pet-gallery-hero__statValue')).map((el) => el.textContent);
    expect(statValues[0]).toBe('2');
  });

  it('renders the 6 sample fallback photos only when the live gallery returns empty', async () => {
    (petGalleryApi.getAll as jest.Mock).mockResolvedValue({ data: [] });

    const { container } = render(
      <MemoryRouter>
        <PetGallery />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('@happy_pet_1')).toBeInTheDocument());
    expect(container.querySelectorAll('.pet-gallery-card')).toHaveLength(6);
    expect(screen.getAllByText('pages.petGallery.sampleBadge')).toHaveLength(6);
    expect(screen.getByText('pages.petGallery.sampleFallback')).toBeInTheDocument();
  });

  it('keeps mountedRef active and loads live photos cleanly under React.StrictMode', async () => {
    (petGalleryApi.getAll as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 21,
          username: 'strict_mode_pup',
          imageUrl: '/uploads/strict-pup.jpg',
          likeCount: 5,
          likedByMe: false,
          canDelete: false,
        },
      ],
    });

    render(
      <React.StrictMode>
        <MemoryRouter>
          <PetGallery />
        </MemoryRouter>
      </React.StrictMode>,
    );

    await screen.findByText('@strict_mode_pup');
  });

  it('requests server-side mineOnly=true when signed-in user selects the Mine gallery filter', async () => {
    window.localStorage.setItem('token', 'valid-token');
    (petGalleryApi.getQuota as jest.Mock).mockResolvedValue({ data: { limit: 3, remaining: 2, canUpload: true } });
    (petGalleryApi.getAll as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 31,
          username: 'my_corgi',
          imageUrl: '/uploads/corgi.jpg',
          likeCount: 4,
          likedByMe: false,
          canDelete: true,
        },
      ],
    });

    render(
      <MemoryRouter>
        <PetGallery />
      </MemoryRouter>,
    );

    await screen.findByText('@my_corgi');
    expect(petGalleryApi.getAll).toHaveBeenCalledWith(false, expect.objectContaining({ signal: expect.anything() }));

    fireEvent.click(screen.getByRole('button', { name: 'pages.petGallery.filterMine' }));

    await waitFor(() => expect(petGalleryApi.getAll).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ signal: expect.anything() }),
      true,
    ));
  });

  it('renders pet-care scenario discovery links for dog, cat, small-pet, and Pet Finder', async () => {
    (petGalleryApi.getAll as jest.Mock).mockResolvedValue({ data: [] });

    render(
      <MemoryRouter>
        <PetGallery />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('petDomain.scenariosTitle')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'petDomain.galleryShopDog' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'petDomain.galleryShopCat' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'petDomain.galleryShopSmall' })).toBeInTheDocument();
  });
});
