import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { productApi } from '../api';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { copyTextWithFallback } from '../utils/clipboard';
import ProductCompare from './ProductCompare';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  cartApi: { addItem: jest.fn() },
  petProfileApi: {
    getMine: jest.fn(),
  },
  productApi: {
    getByIds: jest.fn(),
  },
}));

const mockTranslate = (key: string, params?: Record<string, unknown>) => (
  params && Object.keys(params).length > 0 ? `${key}:${JSON.stringify(params)}` : key
);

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

jest.mock('../utils/clipboard', () => ({
  copyTextWithFallback: jest.fn(),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

const LocationObserver: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
};

const sampleProducts = [
  {
    id: 11,
    name: 'Orthopedic Dog Bed',
    price: 79,
    effectivePrice: 79,
    stock: 6,
    status: 'ACTIVE',
    averageRating: 4.8,
    reviewCount: 22,
    positiveRate: 97,
    imageUrl: '/bed.jpg',
    specifications: { Material: 'Memory Foam' },
  },
  {
    id: 22,
    name: 'Cooling Cat Mat',
    price: 39,
    effectivePrice: 39,
    stock: 10,
    status: 'ACTIVE',
    averageRating: 4.6,
    reviewCount: 14,
    positiveRate: 94,
    imageUrl: '/mat.jpg',
    specifications: { Material: 'Cooling Gel' },
  },
];

describe('ProductCompare shareable URL sync and copy link', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: sampleProducts });
    (copyTextWithFallback as jest.Mock).mockResolvedValue(true);
  });

  it('shows bundle pricing and adds only the directly purchasable item in a mixed comparison', async () => {
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [sampleProducts[0], {
      ...sampleProducts[1], bundle: { enabled: true, price: 32, items: [{ name: 'Mat', quantity: 2 }] },
    }] });
    render(<MemoryRouter initialEntries={['/compare?ids=11,22']}><ProductCompare /></MemoryRouter>);
    expect(await screen.findByText('$32.00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'pages.productList.addToCart: Cooling Cat Mat' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'pages.wishlist.selectOptions: Cooling Cat Mat' }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'pages.compare.addReady:{"count":1}' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('shop-guest-cart') || '[]')).toEqual([
      expect.objectContaining({ productId: 11, quantity: 1 }),
    ]));
  });

  it('hydrates compared products from ?ids= URL query params and syncs storage', async () => {
    render(
      <MemoryRouter initialEntries={['/compare?ids=11,22']}>
        <ProductCompare />
        <LocationObserver />
      </MemoryRouter>,
    );

    await waitFor(() => expect(productApi.getByIds).toHaveBeenCalledWith(
      [11, 22],
      expect.objectContaining({ signal: expect.anything() }),
    ));
    expect((await screen.findAllByText('Orthopedic Dog Bed')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Cooling Cat Mat').length).toBeGreaterThan(0);
    expect(JSON.parse(window.localStorage.getItem('shop-product-compare') || '[]')).toEqual([11, 22]);
    expect(screen.getByTestId('location-search').textContent).toBe('?ids=11,22');
  });

  it('syncs ?ids= URL when loading from localStorage and updates URL on remove', async () => {
    window.localStorage.setItem('shop-product-compare', JSON.stringify([11, 22]));

    render(
      <MemoryRouter initialEntries={['/compare']}>
        <ProductCompare />
        <LocationObserver />
      </MemoryRouter>,
    );

    await screen.findAllByText('Orthopedic Dog Bed');
    await waitFor(() => expect(screen.getByTestId('location-search').textContent).toBe('?ids=11,22'));

    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [sampleProducts[0]] });
    fireEvent.click(screen.getByRole('button', { name: 'pages.compare.remove: Cooling Cat Mat' }));
    await waitFor(() => expect(screen.getByTestId('location-search').textContent).toBe('?ids=11'));
  });

  it('copies shareable compare link via copyTextWithFallback and reports success/failure', async () => {
    render(
      <MemoryRouter initialEntries={['/compare?ids=11,22']}>
        <ProductCompare />
      </MemoryRouter>,
    );

    await screen.findAllByText('Orthopedic Dog Bed');

    const copyBtn = screen.getByRole('button', { name: 'pages.compare.copyLink' });
    fireEvent.click(copyBtn);

    await waitFor(() => expect(copyTextWithFallback).toHaveBeenCalledWith(
      expect.stringMatching(/\/compare\?ids=11,22$/),
    ));
    expect(announceAccessibleMessage).toHaveBeenCalledWith('pages.compare.linkCopied', 'success');

    (copyTextWithFallback as jest.Mock).mockResolvedValueOnce(false);
    fireEvent.click(copyBtn);
    await waitFor(() => expect(announceAccessibleMessage).toHaveBeenCalledWith('pages.compare.linkCopyFailed', 'error'));
  });

  it('highlights best-value price, top-rated product, and recommended header winner badges', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/compare?ids=11,22']}>
        <ProductCompare />
      </MemoryRouter>,
    );

    await screen.findAllByText('Orthopedic Dog Bed');

    expect(container.querySelector('.product-compare__winnerTag--bestValue')).toHaveTextContent('pages.compare.bestValue');
    expect(container.querySelector('.product-compare__winnerTag--topRated')).toHaveTextContent('pages.compare.topRated');
    expect(container.querySelector('.product-compare__winnerTag--recommended')).toHaveTextContent('pages.compare.recommendationEyebrow');
    expect(container.querySelectorAll('.product-compare__tableCell--winner').length).toBe(2);
  });

  it('displays active-pet fit row and best-for-pet badge when signed-in user has an active pet', async () => {
    const { petProfileApi } = require('../api') as { petProfileApi: { getMine: jest.Mock } };
    window.localStorage.setItem('token', 'demo-jwt');
    petProfileApi.getMine.mockResolvedValue({
      data: [{ id: 1, name: 'Max', petType: 'DOG', size: 'LARGE', weight: 28 }],
    });

    render(
      <MemoryRouter initialEntries={['/compare?ids=11,22']}>
        <ProductCompare />
      </MemoryRouter>,
    );

    await screen.findAllByText('Orthopedic Dog Bed');
    expect(await screen.findByText('petDomain.compareActivePetRow:{"pet":"Max"}')).toBeInTheDocument();
    expect(screen.getByText('petDomain.comparePetPick:{"pet":"Max"}')).toBeInTheDocument();
    expect(screen.getByText('petDomain.fitGreat:{"pet":"Max"}')).toBeInTheDocument();
  });
});
