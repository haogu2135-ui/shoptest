import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  ProductDetailCompleteSet,
  ProductDetailFbtContext,
  ProductDetailRecommendations,
  type ProductDetailFbtContextValue,
} from './productDetailRecommendations';
import type { BoughtTogetherProduct, ProductPublic } from '../types';

const labels: Record<string, string> = {
  'pages.productDetail.boughtTogether': 'Customers also buy accessories',
  'pages.productDetail.recommendations': 'Recommendations',
  'pages.productDetail.fbtTitle': 'Frequently Bought Together',
  'pages.productDetail.fbtSubtitle': 'Bundle essentials other pet parents picked alongside this item.',
  'pages.productDetail.fbtCoPurchasedBadge': 'Bought together {count}x',
  'pages.productDetail.fbtRecommendedBadge': 'Popular pairing',
  'pages.productDetail.fbtSelectedTotal': 'Selected total ({count})',
  'pages.productDetail.fbtAddBundle': 'Add {count} Items to Cart',
  'pages.productDetail.fbtSelectAll': 'Select all',
  'pages.productDetail.fbtThisItem': 'This item',
  'pages.productDetail.recommendationsEmpty': 'No recommendations yet',
  'pages.productDetail.recommendationsEmptyHint': 'Explore more items',
  'pages.cart.browse': 'Browse',
  'nav.coupons': 'Coupons',
  'nav.petFinder': 'Pet Finder',
};

const t = (key: string, params?: Record<string, string | number>) => {
  let text = labels[key] || (params && 'defaultValue' in params ? String(params.defaultValue) : key);
  Object.entries(params || {}).forEach(([name, value]) => {
    text = text.replace(`{${name}}`, String(value));
  });
  return text;
};

const formatMoney = (amount?: number | null) => `$${Number(amount || 0).toFixed(2)}`;

const currentProduct: ProductPublic = {
  id: 101,
  name: 'Orthopedic Dog Bed',
  description: 'Supportive memory foam dog bed',
  categoryId: 1,
  price: 500,
  effectivePrice: 450,
  stock: 10,
  imageUrl: 'https://cdn.example.com/bed.jpg',
};

const fbtItems: BoughtTogetherProduct[] = [
  {
    id: 202,
    name: 'Washable Bed Cover',
    description: 'Machine-washable replacement cover',
    categoryId: 1,
    price: 150,
    effectivePrice: 120,
    stock: 6,
    imageUrl: 'https://cdn.example.com/cover.jpg',
    coPurchaseCount: 14,
    source: 'CO_PURCHASE',
  },
  {
    id: 303,
    name: 'Calming Plush Toy',
    description: 'Soft squeaker plush toy',
    categoryId: 2,
    price: 80,
    effectivePrice: 80,
    stock: 12,
    imageUrl: 'https://cdn.example.com/toy.jpg',
    coPurchaseCount: 0,
    source: 'CATEGORY_FALLBACK',
  },
];

const InteractiveHarness: React.FC<{ onAddBundle: jest.Mock; navigate: jest.Mock }> = ({ onAddBundle, navigate }) => {
  const [selectedIds, setSelectedIds] = useState<number[]>([202, 303]);
  const fbtValue: ProductDetailFbtContextValue = {
    currentProduct,
    currentProductInStock: true,
    currentProductPrice: 450,
    fbtItems,
    selectedIds,
    selectedVariants: {},
    fbtAdding: false,
    onToggleItem: (id) => {
      setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
    },
    onSelectVariant: jest.fn(),
    onSelectAll: () => setSelectedIds(fbtItems.map((item) => item.id)),
    onAddBundle,
  };

  return (
    <ProductDetailFbtContext.Provider value={fbtValue}>
      <ProductDetailRecommendations
        detailProductName={(item) => item.name || `#${item.id}`}
        formatMoney={formatMoney}
        handleAddRecommendationToCart={jest.fn()}
        navigate={navigate}
        recommendationAddingId={null}
        recommendationsLoadFailed={false}
        recommendationsLoading={false}
        relatedRecommendations={[]}
        retryRecommendations={jest.fn()}
        t={t}
      />
    </ProductDetailFbtContext.Provider>
  );
};

describe('ProductDetail FBT bundle card', () => {
  it('renders current item + co-purchase and fallback badges, updates combined total on toggle, and triggers bundle add', () => {
    const onAddBundle = jest.fn();
    const navigate = jest.fn();
    const { container } = render(<InteractiveHarness onAddBundle={onAddBundle} navigate={navigate} />);

    expect(container.querySelector('[data-product-detail-fbt="true"]')).toBeInTheDocument();
    expect(screen.getByText('This item')).toBeInTheDocument();
    expect(screen.getByText('Bought together 14x')).toBeInTheDocument();
    expect(screen.getByText('Popular pairing')).toBeInTheDocument();

    // 450 + 120 + 80 = 650 (3 items)
    expect(container.querySelector('[data-fbt-selected-total="true"]')).toHaveTextContent('$650.00');
    expect(container.querySelector('[data-fbt-add-bundle="true"]')).toHaveTextContent('Add 3 Items to Cart');

    // Uncheck item 303 ($80) -> total $570 (2 items), Select all appears
    const checkbox303 = container.querySelector('[data-fbt-checkbox="303"]') as HTMLInputElement;
    fireEvent.click(checkbox303);
    expect(container.querySelector('[data-fbt-selected-total="true"]')).toHaveTextContent('$570.00');
    expect(container.querySelector('[data-fbt-add-bundle="true"]')).toHaveTextContent('Add 2 Items to Cart');

    // Click Select all -> restores 3 items / $650
    fireEvent.click(container.querySelector('[data-fbt-select-all="true"]') as HTMLButtonElement);
    expect(container.querySelector('[data-fbt-selected-total="true"]')).toHaveTextContent('$650.00');

    // Click Add Bundle CTA
    fireEvent.click(container.querySelector('[data-fbt-add-bundle="true"]') as HTMLButtonElement);
    expect(onAddBundle).toHaveBeenCalledTimes(1);

    // Clicking companion title navigates to product page
    fireEvent.click(screen.getByRole('button', { name: 'Washable Bed Cover' }));
    expect(navigate).toHaveBeenCalledWith('/products/202');
  });

  it('hides gracefully when FBT items are empty', () => {
    const emptyFbt: ProductDetailFbtContextValue = {
      currentProduct,
      currentProductInStock: true,
      currentProductPrice: 450,
      fbtItems: [],
      selectedIds: [],
      selectedVariants: {},
      fbtAdding: false,
      onToggleItem: jest.fn(),
      onSelectVariant: jest.fn(),
      onSelectAll: jest.fn(),
      onAddBundle: jest.fn(),
    };

    const { container } = render(
      <ProductDetailFbtContext.Provider value={emptyFbt}>
        <ProductDetailRecommendations
          detailProductName={(item) => item.name || `#${item.id}`}
          formatMoney={formatMoney}
          handleAddRecommendationToCart={jest.fn()}
          navigate={jest.fn()}
          recommendationAddingId={null}
          recommendationsLoadFailed={false}
          recommendationsLoading={false}
          relatedRecommendations={[]}
          retryRecommendations={jest.fn()}
          t={t}
        />
      </ProductDetailFbtContext.Provider>,
    );

    expect(container.querySelector('[data-product-detail-fbt="true"]')).toBeNull();
  });

  it('uses semantic article + link cards without nested interactive controls and adds role="listitem" on recommendation slides', () => {
    const navigate = jest.fn();
    const handleAddRecommendationToCart = jest.fn();
    const recommendations: ProductPublic[] = [
      {
        id: 401,
        name: 'Travel Water Bottle',
        description: 'Leakproof bottle',
        categoryId: 2,
        price: 180,
        effectivePrice: 180,
        stock: 9,
        imageUrl: 'https://cdn.example.com/bottle.jpg',
        reviewCount: 4,
      },
      {
        id: 402,
        name: 'Reflective Leash',
        description: 'Nylon leash',
        categoryId: 2,
        price: 220,
        effectivePrice: 220,
        stock: 6,
        imageUrl: 'https://cdn.example.com/leash.jpg',
      },
    ];

    const { container } = render(
      <>
        <ProductDetailCompleteSet
          completeSetItems={recommendations}
          detailProductName={(item) => item.name || `#${item.id}`}
          formatMoney={formatMoney}
          handleAddRecommendationToCart={handleAddRecommendationToCart}
          navigate={navigate}
          recommendationAddingId={null}
          t={t}
        />
        <ProductDetailRecommendations
          detailProductName={(item) => item.name || `#${item.id}`}
          formatMoney={formatMoney}
          handleAddRecommendationToCart={handleAddRecommendationToCart}
          navigate={navigate}
          recommendationAddingId={null}
          recommendationsLoadFailed={false}
          recommendationsLoading={false}
          relatedRecommendations={recommendations}
          retryRecommendations={jest.fn()}
          t={t}
        />
      </>,
    );

    // Zero outer role="button" wrappers on complete-set items or recommendation cards.
    expect(container.querySelector('.product-complete-set__item[role="button"]')).toBeNull();
    expect(container.querySelector('.product-recommendations__card[role="button"]')).toBeNull();
    expect(container.querySelectorAll('article.product-complete-set__item')).toHaveLength(2);
    expect(container.querySelectorAll('article.product-recommendations__card')).toHaveLength(2);

    // Every direct .product-recommendations__slide under role="list" has role="listitem".
    const list = container.querySelector('[role="list"]') as HTMLElement;
    expect(list).toBeTruthy();
    const slides = list.querySelectorAll(':scope > .product-recommendations__slide');
    expect(slides).toHaveLength(2);
    slides.forEach((slide) => {
      expect(slide).toHaveAttribute('role', 'listitem');
    });

    // No nested interactive controls inside any link or button.
    container.querySelectorAll('a, button').forEach((interactive) => {
      expect(interactive.querySelector('a, button')).toBeNull();
    });

    // Semantic links navigate properly and sibling cart buttons trigger add-to-cart.
    const completeSetLink = container.querySelector('a.product-complete-set__link') as HTMLAnchorElement;
    expect(completeSetLink).toHaveAttribute('href', '/products/401');
    fireEvent.click(completeSetLink);
    expect(navigate).toHaveBeenCalledWith('/products/401');

    const recAddBtn = container.querySelector('.product-recommendations__card button') as HTMLButtonElement;
    fireEvent.click(recAddBtn);
    expect(handleAddRecommendationToCart).toHaveBeenCalledWith(expect.anything(), recommendations[0]);
  });
});
