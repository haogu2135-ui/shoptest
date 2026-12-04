import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HomeProductCard from './HomeProductCard';
import type { ProductPublic } from '../types';

const labels: Record<string, string> = {
  'pages.productList.viewDetails': 'View details',
  'pages.productList.addToCart': 'Add to cart',
  'pages.productList.soldOut': 'Sold out',
  'pages.productList.cardOptionsNeeded': 'Select options',
  'pages.productList.cardQuickReady': 'Quick add',
  'pages.productList.moreVariants': '+{count}',
  'pages.productList.selectVariantAria': 'Select variant {variant}',
  'pages.productList.quickPreview': 'Quick preview',
  'pages.productList.compare': 'Compare',
  'pages.productList.viewCompare': 'Comparing',
  'pages.productDetail.favorite': 'Favorite',
  'pages.productDetail.favorited': 'Favorited',
  'pages.profile.productFallback': 'Product #{id}',
  'home.inStock': 'In stock',
  'home.stockAvailable': '{count} left',
  'common.mall': 'Mall',
};

const t = (key: string, params?: Record<string, string | number>) => {
  let template = labels[key] || key;
  Object.entries(params || {}).forEach(([paramKey, value]) => {
    template = template.replace(`{${paramKey}}`, String(value));
  });
  return template;
};

describe('HomeProductCard variant swatches and secondary hover preview', () => {
  const variantProduct: ProductPublic = {
    id: 701,
    name: 'Luxury Pet Bed',
    description: 'Plush orthopedic pet bed',
    categoryId: 2,
    price: 300,
    effectivePrice: 300,
    originalPrice: 360,
    stock: 10,
    imageUrl: '/uploads/bed-front.jpg',
    images: ['/uploads/bed-front.jpg', '/uploads/bed-side.jpg'],
    variants: [
      { sku: 'BED-BEIGE', options: { Color: 'Beige' }, price: 300, stock: 4, imageUrl: '/uploads/bed-beige.jpg' },
      { sku: 'BED-BLUE', options: { Color: 'Blue' }, price: 340, stock: 5, imageUrl: '/uploads/bed-blue.jpg' },
      { sku: 'BED-GREEN', options: { Color: 'Green' }, price: 320, stock: 3, imageUrl: '/uploads/bed-green.jpg' },
      { sku: 'BED-PINK', options: { Color: 'Pink' }, price: 310, stock: 2, imageUrl: '/uploads/bed-pink.jpg' },
      { sku: 'BED-BLACK', options: { Color: 'Black' }, price: 350, stock: 1, imageUrl: '/uploads/bed-black.jpg' },
    ],
  };

  it('renders secondary hover image, up to 4 swatches with +N overflow, and updates price/image/PDP link/quick-add target on swatch click', () => {
    const handleQuickAddToCart = jest.fn();
    const { container } = render(
      <MemoryRouter>
        <HomeProductCard
          product={variantProduct}
          index={0}
          sectionLabel="Featured"
          t={t}
          formatPrice={(value) => `$${value.toFixed(2)}`}
          formatViewedAt={() => 'now'}
          prefetchProduct={jest.fn()}
          openProduct={jest.fn()}
          handleQuickAddToCart={handleQuickAddToCart}
          handleQuickWishlist={jest.fn()}
          wishlistedProductIds={new Set()}
        />
      </MemoryRouter>,
    );

    const secondaryImage = container.querySelector('.shopee-product__image--secondary') as HTMLImageElement | null;
    expect(secondaryImage).toBeTruthy();
    expect(secondaryImage?.getAttribute('src')).toContain('bed-side.jpg');

    expect(container.querySelectorAll('[data-home-card-variant-swatch]')).toHaveLength(4);
    expect(container.querySelector('[data-home-card-variant-overflow="true"]')).toHaveTextContent('+1');

    const blueSwatch = screen.getByRole('button', { name: 'Select variant Blue' });
    fireEvent.click(blueSwatch);
    expect(blueSwatch).toHaveAttribute('aria-pressed', 'true');

    expect(container.querySelector('.shopee-product__price')).toHaveTextContent('$340.00');
    const primaryImage = container.querySelector('.shopee-product__image--primary') as HTMLImageElement;
    expect(primaryImage.getAttribute('src')).toContain('bed-blue.jpg');
    const titleLink = container.querySelector('.shopee-product__name') as HTMLAnchorElement;
    expect(titleLink.getAttribute('href')).toBe('/products/701?variant=BED-BLUE');

    fireEvent.click(screen.getByRole('button', { name: 'Add to cart: Luxury Pet Bed' }));
    expect(handleQuickAddToCart).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        id: 701,
        price: 340,
        effectivePrice: 340,
        imageUrl: '/uploads/bed-blue.jpg',
      }),
      {
        selectedSpecs: { Color: 'Blue', _variantSku: 'BED-BLUE' },
        productDetailPath: '/products/701?variant=BED-BLUE',
      },
    );
  });

  it('switches readiness badge from options-needed to quick-add ready when an in-stock swatch is selected', () => {
    const optionsRequiredProduct: ProductPublic = {
      ...variantProduct,
      originalPrice: undefined,
      stock: 20,
      optionGroups: [{ name: 'Color', options: ['Beige', 'Blue'] }],
      variants: [
        { sku: 'BED-BEIGE', options: { Color: 'Beige' }, price: 300, stock: 12, imageUrl: '/uploads/bed-beige.jpg' },
        { sku: 'BED-BLUE', options: { Color: 'Blue' }, price: 340, stock: 12, imageUrl: '/uploads/bed-blue.jpg' },
      ],
    };
    const { container } = render(
      <MemoryRouter>
        <HomeProductCard
          product={optionsRequiredProduct}
          index={0}
          sectionLabel="Featured"
          t={t}
          formatPrice={(value) => `$${value.toFixed(2)}`}
          formatViewedAt={() => 'now'}
          prefetchProduct={jest.fn()}
          openProduct={jest.fn()}
          handleQuickAddToCart={jest.fn()}
          handleQuickWishlist={jest.fn()}
          wishlistedProductIds={new Set()}
        />
      </MemoryRouter>,
    );

    expect(container.querySelector('.shopee-product__signalRow')).toHaveTextContent('Select options');
    fireEvent.click(screen.getByRole('button', { name: 'Select variant Blue' }));
    expect(container.querySelector('.shopee-product__signalRow')).toHaveTextContent('Quick add');
  });

  it('renders optional quick preview and compare toggle quick actions with accessible state', () => {
    const onQuickPreview = jest.fn();
    const onToggleCompare = jest.fn();
    const product: ProductPublic = {
      id: 42,
      name: 'Travel Carrier',
      price: 299,
      stock: 10,
      imageUrl: '/uploads/carrier.jpg',
    };

    render(
      <MemoryRouter>
        <HomeProductCard
          product={product}
          index={0}
          sectionLabel="Featured"
          t={t}
          formatPrice={(value) => `$${value.toFixed(2)}`}
          formatViewedAt={() => 'now'}
          prefetchProduct={jest.fn()}
          openProduct={jest.fn()}
          handleQuickAddToCart={jest.fn()}
          handleQuickWishlist={jest.fn()}
          handleQuickPreview={onQuickPreview}
          handleToggleCompare={onToggleCompare}
          wishlistedProductIds={new Set()}
          comparedProductIds={new Set([42])}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Quick preview: Travel Carrier' }));
    expect(onQuickPreview).toHaveBeenCalledWith(expect.any(Object), product);

    const compareBtn = screen.getByRole('button', { name: 'Comparing: Travel Carrier' });
    expect(compareBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(compareBtn);
    expect(onToggleCompare).toHaveBeenCalledWith(expect.any(Object), product);
  });
});
