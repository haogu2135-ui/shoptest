import { fireEvent, render, screen } from '@testing-library/react';
import { ProductDetailImagePreviewModal } from './productDetailGallery';

const mockTranslate = (key: string, params?: Record<string, string | number>) => {
  if (!params) return key;
  return `${key}:${JSON.stringify(params)}`;
};

describe('ProductDetailImagePreviewModal', () => {
  const images = ['/uploads/a.jpg', '/uploads/b.jpg', '/uploads/c.jpg'];

  it('toggles zoom and jumps directly between lightbox thumbnails', () => {
    const selectGalleryImage = jest.fn();
    const selectAdjacentGalleryImage = jest.fn();

    const { rerender } = render(
      <ProductDetailImagePreviewModal
        activeMobileImageIndex={0}
        galleryImages={images}
        isModalVisible
        productImages={images}
        productName="Plush Toy"
        selectAdjacentGalleryImage={selectAdjacentGalleryImage}
        selectGalleryImage={selectGalleryImage}
        selectedImage={images[0]}
        setIsModalVisible={jest.fn()}
        t={mockTranslate}
      />,
    );

    const zoomBtn = screen.getByRole('button', { name: 'pages.productDetail.zoomIn' });
    expect(zoomBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(zoomBtn);
    expect(screen.getByRole('button', { name: 'pages.productDetail.zoomOut' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('.product-detail__imageModalImg')).toHaveClass('product-detail__imageModalImg--zoomed');

    const thumbs = screen.getAllByRole('listitem');
    expect(thumbs).toHaveLength(3);
    fireEvent.click(thumbs[2]);
    expect(selectGalleryImage).toHaveBeenCalledWith('/uploads/c.jpg', 2);

    rerender(
      <ProductDetailImagePreviewModal
        activeMobileImageIndex={2}
        galleryImages={images}
        isModalVisible
        productImages={images}
        productName="Plush Toy"
        selectAdjacentGalleryImage={selectAdjacentGalleryImage}
        selectGalleryImage={selectGalleryImage}
        selectedImage={images[2]}
        setIsModalVisible={jest.fn()}
        t={mockTranslate}
      />,
    );

    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(document.querySelector('.product-detail__imageModalImg')).not.toHaveClass('product-detail__imageModalImg--zoomed');
  });
});
