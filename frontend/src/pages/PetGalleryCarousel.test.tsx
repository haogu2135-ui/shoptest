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

describe('PetGallery sorting, filtering, and lightbox carousel', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
  });

  const samplePhotos = [
    {
      id: 1,
      username: 'older_popular',
      imageUrl: '/uploads/old-popular.jpg',
      likeCount: 25,
      likedByMe: false,
      canDelete: false,
      createdAt: '2026-05-01T10:00:00Z',
    },
    {
      id: 2,
      username: 'newest_friend',
      imageUrl: '/uploads/newest.jpg',
      likeCount: 3,
      likedByMe: false,
      canDelete: true,
      createdAt: '2026-06-01T10:00:00Z',
    },
  ];

  it('sorts by newest, filters my uploads, and navigates the lightbox carousel', async () => {
    window.localStorage.setItem('token', 'demo-token');
    (petGalleryApi.getAll as jest.Mock).mockResolvedValue({ data: samplePhotos });
    (petGalleryApi.getQuota as jest.Mock).mockResolvedValue({ data: { remaining: 2, limit: 3, canUpload: true } });

    const { container } = render(
      <MemoryRouter>
        <PetGallery />
      </MemoryRouter>,
    );

    await screen.findByText('@older_popular');

    const cardOwnersPopular = () => Array.from(container.querySelectorAll('.pet-gallery-card__owner')).map((el) => el.textContent);
    expect(cardOwnersPopular()).toEqual(['@older_popular', '@newest_friend']);

    // Switch to Newest
    fireEvent.click(screen.getByRole('button', { name: 'pages.petGallery.sortNewest' }));
    expect(cardOwnersPopular()).toEqual(['@newest_friend', '@older_popular']);

    // Open lightbox on first card and navigate to second via Next and ArrowLeft
    const previewButtons = container.querySelectorAll('.pet-gallery-card__imageButton');
    fireEvent.click(previewButtons[0]);
    expect(screen.getByText('1 / 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common.nextPage' }));
    expect(screen.getByText('2 / 2')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('1 / 2')).toBeInTheDocument();

    fireEvent.click(document.querySelector('.shop-modal__close') as HTMLButtonElement);

    // Filter to My uploads (awaits server mineOnly reload)
    (petGalleryApi.getAll as jest.Mock).mockResolvedValueOnce({ data: [samplePhotos[1]] });
    fireEvent.click(screen.getByRole('button', { name: 'pages.petGallery.filterMine' }));
    await waitFor(() => expect(cardOwnersPopular()).toEqual(['@newest_friend']));
    expect(petGalleryApi.getAll).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ signal: expect.anything() }),
      true,
    );
  });
});
