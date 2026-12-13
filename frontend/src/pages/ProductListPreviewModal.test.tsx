import { fireEvent, render, screen } from '@testing-library/react';
import { ProductListPreviewModal, ProductListQuickAddModal, deriveProductListQuickAddState } from './productListModals';
import type { ProductPublic } from '../types';

const mockTranslate = (key: string, params?: Record<string, string | number>) => {
  if (!params) return key;
  return `${key}:${JSON.stringify(params)}`;
};

const sampleProduct: ProductPublic = {
  id: 42,
  categoryId: 1,
  name: 'Orthopedic Pet Bed',
  description: 'Supportive memory foam bed.',
  price: 59.99,
  originalPrice: 79.99,
  discount: 25,
  stock: 15,
  imageUrl: '/uploads/bed-main.jpg',
  images: ['/uploads/bed-main.jpg', '/uploads/bed-side.jpg'],
  brand: 'PawRest',
  averageRating: 4.8,
  reviewCount: 24,
  positiveRate: 96,
  specifications: {
    'options.Size': 'M,L',
  },
  variants: [
    { sku: 'BED-XL', price: 89, stock: 2, options: { Size: 'XL' } },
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
  ],
};

describe('ProductListPreviewModal', () => {
  it.each([1, 5])('keeps single and bundle prices and availability separate with %i units', stock => {
    const product = { ...sampleProduct, variants: [], specifications: {}, stock,
      bundle: { enabled: true, title: 'Pair', price: 90, stockUnits: 2, items: [{ name: 'Bed', quantity: 2 }] } };
    const onOk = jest.fn();
    render(<ProductListQuickAddModal {...deriveProductListQuickAddState(product, {})}
      formatMoney={String} language="en" onClose={jest.fn()} onOk={onOk} onResetOptions={jest.fn()}
      onSelectOption={jest.fn()} options={{}} product={product} productName={product.name} submitting={false} t={mockTranslate} />);
    const submit = screen.getByRole('button', { name: /^pages.productList.addToCart/ });
    expect(screen.getByRole('status')).toHaveTextContent('59.99');
    expect(submit).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: 'bundle.bundleDeal' }));
    expect(screen.getByRole('status')).toHaveTextContent('90');
    expect(screen.getByRole('status')).toHaveTextContent(`pages.productDetail.stock: ${Math.floor(stock / 2)}`);
    fireEvent.click(submit);
    if (stock < 2) {
      expect(submit).toBeDisabled();
      expect(onOk).not.toHaveBeenCalled();
    } else {
      expect(onOk).toHaveBeenCalledWith('bundle');
    }
    fireEvent.click(screen.getByRole('radio', { name: 'pages.productDetail.oneTimePurchase' }));
    expect(screen.getByRole('status')).toHaveTextContent(`pages.productDetail.stock: ${stock}`);
    fireEvent.click(submit);
    expect(onOk).toHaveBeenLastCalledWith('once');
  });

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

    expect(screen.getByText('-25%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /selectVariantAria.*"variant":"XL"/i }));
    expect(screen.queryByText('-25%')).not.toBeInTheDocument();
    expect(screen.queryByText(/save:/)).not.toBeInTheDocument();
    const variantBtnL = screen.getByRole('button', { name: /selectVariantAria.*"variant":"L"/i });
    fireEvent.click(variantBtnL);

    expect(variantBtnL).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('$74.99')).toBeInTheDocument();
    expect(screen.getByText(/previewStockReady.*"count":3/)).toBeInTheDocument();
    expect(screen.getByAltText('Orthopedic Pet Bed')).toHaveAttribute('src', expect.stringContaining('bed-l.jpg'));

    const primaryBtn = screen.getByRole('button', { name: /pages\.productList\.quickAdd/i });
    fireEvent.click(primaryBtn);
    expect(onPrimary).toHaveBeenCalledWith(expect.anything(), sampleProduct, sampleProduct.variants![2]);
  });
});
