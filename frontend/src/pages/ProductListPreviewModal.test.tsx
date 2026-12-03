import { fireEvent, render, screen } from '@testing-library/react';
import { ProductListPreviewModal } from './productListModals';
import type { ProductPublic } from '../types';

const mockTranslate = (key: string, params?: Record<string, string | number>) => {
  if (!params) return key;
  return `${key}:${JSON.stringify(params)}`;
};

const sampleProduct: ProductPublic = {
  id: 42,
  name: 'Orthopedic Pet Bed',
  description: 'Supportive memory foam bed.',
  price: 59.99,
  originalPrice: 79.99,
  stock: 15,
  imageUrl: '/uploads/bed-main.jpg',
  images: ['/uploads/bed-main.jpg', '/uploads/bed-side.jpg'],
  brand: 'PawRest',
  averageRating: 4.8,
  reviewCount: 24,
  positiveRate: 96,
  specifications: {
    'options.Size': 'M,L',
    'options.variants': JSON.stringify([
      {
        sku: 'BED-M',
        price: 59.99,
        stock: 8,
        imageUrl: '/uploads/bed-m.jpg',
        options: { Size: 'M' },
      },
      {
        sku: 'BED-L',
        price: 74.99,
        stock: 3,
        imageUrl: '/uploads/bed-l.jpg',
        options: { Size: 'L' },
      },
    ]),
  },
};

describe('ProductListPreviewModal', () => {
  it('switches gallery thumbnails and previews selected variant price, stock, image, and options', () => {
    const onPrimary = jest.fn();

    render(
      <ProductListPreviewModal
        formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
        onClose={jest.fn()}
        onPrimary={onPrimary}
        onStockAlert={jest.fn()}
        onViewDetails={jest.fn()}
        onWishlistToggle={jest.fn()}
        product={sampleProduct}
        productName={sampleProduct.name}
        renderBadges={() => []}
        renderSavingsText={(amount) => `save:${amount.toFixed(2)}`}
        stockAlerted={false}
        t={mockTranslate}
        topCategoryName="Beds"
        wishlisted={false}
      />,
    );

    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    const thumbs = screen.getAllByRole('listitem');
    expect(thumbs).toHaveLength(2);
    fireEvent.click(thumbs[1]);
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByAltText('Orthopedic Pet Bed')).toHaveAttribute('src', expect.stringContaining('bed-side.jpg'));

    const variantBtnL = screen.getByRole('button', { name: /selectVariantAria.*"variant":"L"/i });
    fireEvent.click(variantBtnL);

    expect(variantBtnL).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('$74.99')).toBeInTheDocument();
    expect(screen.getByText(/previewStockReady.*"count":3/)).toBeInTheDocument();
    expect(screen.getByAltText('Orthopedic Pet Bed')).toHaveAttribute('src', expect.stringContaining('bed-l.jpg'));

    const primaryBtn = screen.getByRole('button', { name: /pages\.productList\.quickAdd/i });
    fireEvent.click(primaryBtn);
    expect(onPrimary).toHaveBeenCalledWith(expect.anything(), sampleProduct, { Size: 'L' });
  });
});
