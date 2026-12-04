import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ProductReview } from './ProductReview';
import { reviewApi } from '../api';
import type { PublicReview, ReviewStatsSummary } from '../types';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  reviewApi: {
    toggleHelpful: jest.fn(),
    uploadImage: jest.fn(),
    updateReview: jest.fn(),
    deleteReview: jest.fn(),
    report: jest.fn(),
  },
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, unknown>) => {
      if (typeof params?.defaultValue === 'string') return params.defaultValue;
      let text = key;
      Object.entries(params || {}).forEach(([name, value]) => {
        text += `:${name}=${String(value)}`;
      });
      return text;
    },
  }),
}));

const readProductReviewSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'ProductReview.tsx'), 'utf8') as string;

const makeReviews = (prefix: string, count: number): PublicReview[] =>
  Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    productId: 1,
    userId: index + 10,
    username: `${prefix}-user-${index + 1}`,
    rating: 5,
    comment: `${prefix}-comment-${index + 1}`,
    createdAt: '2026-09-01T10:00:00Z',
  }));

describe('ProductReview source contracts', () => {
  it('keeps review comments aligned to the backend limit', () => {
    const source = readProductReviewSource();
    const textareaStart = source.indexOf('className="product-review__textarea"');
    const textareaSource = source.slice(textareaStart, source.indexOf('/>', textareaStart));

    expect(source).toContain('const MAX_REVIEW_COMMENT_LENGTH = 1000;');
    expect(source).toContain('comment.trim().length > MAX_REVIEW_COMMENT_LENGTH');
    expect(source).toContain("t('pages.review.commentTooLong', { count: MAX_REVIEW_COMMENT_LENGTH })");
    expect(textareaSource).toContain('maxLength={MAX_REVIEW_COMMENT_LENGTH}');
    expect(textareaSource).toContain('showCount');
  });

  it('keeps no-order and auth-gate review composers on multipath commercial recovery exits', () => {
    const source = readProductReviewSource();
    expect(source).toContain('data-review-no-order-recovery');
    expect(source).toContain('data-review-auth-gate');
    expect(source).toContain('pages.review.noReviewableOrderHint');
    expect(source).toContain("navigate('/profile?tab=orders')");
    expect(source).toContain("navigate('/products')");
    expect(source).toContain("navigate('/coupons')");
    expect(source).toContain("navigate('/track-order')");
    expect(source).toContain('getCurrentRelativeUrl');
    expect(source).toContain('/register?redirect=');
    expect(source).toContain('buildLoginUrlFromWindow');
  });

  it('latches review uploads and submits while suppressing post-unmount effects', () => {
    const source = readProductReviewSource();
    expect(source).toContain('const mountedRef = useRef(true);');
    expect(source).toContain('const uploadingRef = useRef(false);');
    expect(source).toContain('const submittingRef = useRef(false);');
    expect(source).toContain('const uploadAbortRef = useRef<AbortController | null>(null);');
    expect(source).toContain('const submitAbortRef = useRef<AbortController | null>(null);');
    expect(source).toContain('if (!mountedRef.current || uploadingRef.current || submittingRef.current) return ShopUpload.LIST_IGNORE;');
    expect(source).toContain('if (!mountedRef.current || submittingRef.current || uploadingRef.current) return;');
    expect(source).toContain('reviewApi.uploadImage(file, { signal: abortController.signal })');
    expect(source).toContain('onAddReview(orderId, rating, comment.trim(), safeImageUrls, { signal: abortController.signal })');
    expect(source).toContain('if (!mountedRef.current || abortController.signal.aborted) return ShopUpload.LIST_IGNORE;');
    expect(source).toContain('if (!mountedRef.current || abortController.signal.aborted) return;');
    expect(source).toContain('if (mountedRef.current) setUploadingImage(false);');
    expect(source).toContain('if (mountedRef.current) setSubmitting(false);');
  });

  it('uses mobile-safe popup z-index, localized rating aria labels, and explicit image dimensions', () => {
    const source = readProductReviewSource();
    expect(source).toContain('popupZIndex={2700}');
    expect(source).not.toContain('popupZIndex={2400}');
    expect(source).toContain('ariaLabel={reviewRatingLabel}');
    expect(source).toContain("ariaLabel={`${t('pages.productDetail.rating')}: ${review.rating}`}");
    expect(source).not.toContain('ariaLabel="review-rating"');
    expect(source.match(/width=\{82\}\s+height=\{82\}\s+loading="lazy"\s+decoding="async"/g)?.length).toBe(2);
  });
});

describe('ProductReview pagination behavior', () => {
  it('resets reviewPage to 1 when switching products so short review lists are never blank', () => {
    const productAReviews = makeReviews('prodA', 10);
    const productBReviews = makeReviews('prodB', 2);

    const { rerender } = render(
      <MemoryRouter>
        <ProductReview
          productId={101}
          reviews={productAReviews}
          reviewableOrders={[]}
          onAddReview={jest.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('prodA-comment-9')).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ProductReview
          productId={202}
          reviews={productBReviews}
          reviewableOrders={[]}
          onAddReview={jest.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('prodB-comment-1')).toBeInTheDocument();
    expect(screen.getByText('prodB-comment-2')).toBeInTheDocument();
  });

  it('delegates server-side review pagination via totalReviews and onPageChange', () => {
    const onPageChange = jest.fn();
    render(
      <MemoryRouter>
        <ProductReview
          productId={303}
          reviews={makeReviews('srv', 8)}
          totalReviews={22}
          currentPage={1}
          pageSize={8}
          onPageChange={onPageChange}
          reviewableOrders={[]}
          onAddReview={jest.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it('clears draft comment when navigating to a different product and resets uncontrolled page to 1 after submit', async () => {
    window.localStorage.setItem('token', 'user-token');
    const onAddReview = jest.fn().mockResolvedValue(undefined);
    const reviewableOrders = [{ id: 55, orderNo: 'SO-2026-55' }];
    const productAReviews = makeReviews('prodA', 10);

    try {
      const { rerender } = render(
        <MemoryRouter>
          <ProductReview
            productId={101}
            reviews={productAReviews}
            reviewableOrders={reviewableOrders}
            onAddReview={onAddReview}
          />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByText('prodA-comment-9')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Write a review' }));
      const textarea = screen.getByPlaceholderText('pages.review.placeholder') as HTMLTextAreaElement;
      fireEvent.change(textarea, { target: { value: 'Draft for product 101' } });
      expect(textarea.value).toBe('Draft for product 101');

      rerender(
        <MemoryRouter>
          <ProductReview
            productId={202}
            reviews={productAReviews}
            reviewableOrders={reviewableOrders}
            onAddReview={onAddReview}
          />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Write a review' }));
      expect((screen.getByPlaceholderText('pages.review.placeholder') as HTMLTextAreaElement).value).toBe('');

      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByText('prodA-comment-9')).toBeInTheDocument();

      fireEvent.change(screen.getByPlaceholderText('pages.review.placeholder'), {
        target: { value: 'Great pet carrier for product 202' },
      });
      fireEvent.click(screen.getByRole('button', { name: /pages\.review\.submit/i }));

      await waitFor(() => expect(onAddReview).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByText('prodA-comment-1')).toBeInTheDocument());
    } finally {
      window.localStorage.removeItem('token');
    }
  });
});

describe('ProductReview GIF/WebP image validation and collapsible composer (SF-4)', () => {
  it('accepts jpg, jpeg, png, gif, and webp review image URLs and uploads', async () => {
    const source = readProductReviewSource();
    expect(source).toContain('(?:jpg|jpeg|png|gif|webp)');
    expect(source).toContain("'image/webp'");
    expect(source).toContain('accept="image/jpeg,image/png,image/gif,image/webp"');

    window.localStorage.setItem('token', 'user-token');
    const onAddReview = jest.fn().mockResolvedValue(undefined);
    const gifUrl = '/uploads/reviews/123e4567-e89b-12d3-a456-426614174000.gif';
    const webpUrl = '/uploads/reviews/223e4567-e89b-12d3-a456-426614174000.webp';
    (reviewApi.uploadImage as jest.Mock)
      .mockResolvedValueOnce({ data: { imageUrl: gifUrl } })
      .mockResolvedValueOnce({ data: { imageUrl: webpUrl } });

    try {
      const { container } = render(
        <MemoryRouter>
          <ProductReview
            productId={707}
            reviews={[]}
            reviewableOrders={[{ id: 88, orderNo: 'SO-2026-88' }]}
            onAddReview={onAddReview}
          />
        </MemoryRouter>,
      );

      const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
      expect(fileInput).toBeTruthy();

      const gifFile = new File(['gif-bytes'], 'happy-dog.gif', { type: 'image/gif' });
      fireEvent.change(fileInput, { target: { files: [gifFile] } });
      await waitFor(() => expect(screen.getByAltText('pages.review.imageAlt:index=1')).toBeInTheDocument());
      await waitFor(() => expect(fileInput).not.toBeDisabled());

      const webpFile = new File(['webp-bytes'], 'happy-cat.webp', { type: 'image/webp' });
      fireEvent.change(fileInput, { target: { files: [webpFile] } });
      await waitFor(() => expect(screen.getByAltText('pages.review.imageAlt:index=2')).toBeInTheDocument());
      await waitFor(() => expect(fileInput).not.toBeDisabled());
      expect(reviewApi.uploadImage).toHaveBeenCalledTimes(2);

      fireEvent.change(screen.getByPlaceholderText('pages.review.placeholder'), {
        target: { value: 'GIF and WebP photos work smoothly!' },
      });
      fireEvent.click(screen.getByRole('button', { name: /pages\.review\.submit/i }));

      await waitFor(() => {
        expect(onAddReview).toHaveBeenCalledWith(
          88,
          5,
          'GIF and WebP photos work smoothly!',
          [gifUrl, webpUrl],
          expect.objectContaining({ signal: expect.anything() }),
        );
      });
    } finally {
      window.localStorage.removeItem('token');
    }
  });

  it('collapses the review composer by default when reviews exist and toggles open on click', () => {
    window.localStorage.setItem('token', 'user-token');
    try {
      render(
        <MemoryRouter>
          <ProductReview
            productId={808}
            reviews={makeReviews('existing', 2)}
            reviewableOrders={[{ id: 91, orderNo: 'SO-2026-91' }]}
            onAddReview={jest.fn().mockResolvedValue(undefined)}
          />
        </MemoryRouter>,
      );

      expect(screen.getByText('existing-comment-1')).toBeInTheDocument();
      expect(screen.queryByPlaceholderText('pages.review.placeholder')).not.toBeInTheDocument();

      const toggleBtn = screen.getByRole('button', { name: 'Write a review' });
      expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(toggleBtn);
      expect(screen.getByPlaceholderText('pages.review.placeholder')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close review form' })).toHaveAttribute('aria-expanded', 'true');
    } finally {
      window.localStorage.removeItem('token');
    }
  });

  it('guards unanswered product Q&A items against blank Answer labels', () => {
    const qaSource = require('fs').readFileSync(
      require('path').resolve(__dirname, '../pages/productDetailContent.tsx'),
      'utf8',
    ) as string;
    expect(qaSource).toContain("const trimmedAnswer = String(q.answer || '').trim();");
    expect(qaSource).toContain('trimmedAnswer ? (');
    expect(qaSource).toContain("t('pages.ask.pendingAnswer')");
  });
});

describe('ProductReview social proof, helpful upvote, and lightbox', () => {
  const sampleReviews: PublicReview[] = [
    {
      id: 11,
      productId: 50,
      username: 'alice',
      rating: 5,
      comment: 'Loved the build quality!',
      imageUrls: ['/uploads/reviews/photo-1.jpg', '/uploads/reviews/photo-2.jpg'],
      helpfulCount: 3,
      userHasVoted: false,
      createdAt: '2026-09-01T10:00:00Z',
    },
    {
      id: 12,
      productId: 50,
      username: 'bob',
      rating: 2,
      comment: 'Too small for my retriever.',
      imageUrls: [],
      helpfulCount: 7,
      userHasVoted: false,
      createdAt: '2026-09-02T10:00:00Z',
    },
  ];

  const sampleSummary: ReviewStatsSummary = {
    productId: 50,
    totalCount: 2,
    averageRating: 3.5,
    withPhotosCount: 1,
    distribution: { '5': 1, '4': 0, '3': 0, '2': 1, '1': 0 },
  };

  it('renders 5-to-1 rating histogram, filters by star or photos, and supports sort changes', () => {
    const onFilterChange = jest.fn();
    render(
      <MemoryRouter>
        <ProductReview
          productId={50}
          reviews={sampleReviews}
          reviewSummary={sampleSummary}
          onFilterChange={onFilterChange}
          reviewableOrders={[]}
          onAddReview={jest.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('3.5')).toBeInTheDocument();
    const fiveStarRow = screen.getByRole('button', { name: /filterStarRowLabel:star=5:count=1/i });
    fireEvent.click(fiveStarRow);
    expect(onFilterChange).toHaveBeenCalledWith({ rating: 5, withPhotos: false, sort: 'newest' });

    const withPhotosPill = screen.getByRole('button', { name: /filterWithPhotos:count=1/i });
    fireEvent.click(withPhotosPill);
    expect(onFilterChange).toHaveBeenCalledWith({ rating: null, withPhotos: true, sort: 'newest' });
  });

  it('filters reviews client-side when uncontrolled and allows clearing empty filters', () => {
    render(
      <MemoryRouter>
        <ProductReview
          productId={50}
          reviews={sampleReviews}
          reviewSummary={sampleSummary}
          reviewableOrders={[]}
          onAddReview={jest.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /filterStarRowLabel:star=5:count=1/i }));
    expect(screen.getByText('Loved the build quality!')).toBeInTheDocument();
    expect(screen.queryByText('Too small for my retriever.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /filterStarRowLabel:star=1:count=0/i }));
    expect(screen.getByText('pages.review.emptyFiltered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'pages.review.clearFilter' }));
    expect(screen.getByText('Too small for my retriever.')).toBeInTheDocument();
  });

  it('toggles helpful upvote for logged-in users and updates live count', async () => {
    window.localStorage.setItem('token', 'user-token');
    (reviewApi.toggleHelpful as jest.Mock).mockResolvedValue({
      data: { reviewId: 11, helpfulCount: 4, voted: true },
    });

    try {
      render(
        <MemoryRouter>
          <ProductReview
            productId={50}
            reviews={sampleReviews}
            reviewSummary={sampleSummary}
            reviewableOrders={[]}
            onAddReview={jest.fn().mockResolvedValue(undefined)}
          />
        </MemoryRouter>,
      );

      const helpfulBtn = screen.getByRole('button', { name: /helpfulCount:count=3/i });
      fireEvent.click(helpfulBtn);
      await waitFor(() => expect(reviewApi.toggleHelpful).toHaveBeenCalledWith(11));
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /helpfulCount:count=4/i })).toHaveAttribute('aria-pressed', 'true');
      });
    } finally {
      window.localStorage.removeItem('token');
    }
  });

  it('opens click-to-zoom image lightbox with keyboard navigation and Escape close', () => {
    render(
      <MemoryRouter>
        <ProductReview
          productId={50}
          reviews={sampleReviews}
          reviewSummary={sampleSummary}
          reviewableOrders={[]}
          onAddReview={jest.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    );

    const firstPhotoBtn = screen.getByRole('button', { name: /lightboxTitle:current=1:total=2/i });
    fireEvent.click(firstPhotoBtn);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('pages.review.lightboxTitle:current=1:total=2')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('pages.review.lightboxTitle:current=2:total=2')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('pages.review.lightboxTitle:current=1:total=2')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('allows self-service editing and deleting reviews where editableByCurrentUser is true', async () => {
    window.localStorage.setItem('token', 'user-token');
    const editableReviews: PublicReview[] = [
      {
        id: 21,
        productId: 50,
        username: 'alice',
        rating: 4,
        comment: 'Original review text',
        imageUrls: [],
        createdAt: '2026-09-01T10:00:00Z',
        editableByCurrentUser: true,
      },
      {
        id: 22,
        productId: 50,
        username: 'bob',
        rating: 5,
        comment: 'Other shopper review',
        imageUrls: [],
        createdAt: '2026-09-02T10:00:00Z',
        editableByCurrentUser: false,
      },
    ];
    (reviewApi.updateReview as jest.Mock).mockResolvedValueOnce({
      data: {
        ...editableReviews[0],
        rating: 4,
        comment: 'Updated review text',
      },
    });
    (reviewApi.deleteReview as jest.Mock).mockResolvedValueOnce({ data: {} });

    try {
      render(
        <MemoryRouter>
          <ProductReview
            productId={50}
            reviews={editableReviews}
            reviewableOrders={[]}
            onAddReview={jest.fn().mockResolvedValue(undefined)}
          />
        </MemoryRouter>,
      );

      expect(screen.getAllByRole('button', { name: 'pages.review.editReview' })).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: 'pages.review.deleteReview' })).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: 'pages.review.editReview' }));
      const editDialog = screen.getByRole('dialog');
      const editInput = editDialog.querySelector('textarea') as HTMLTextAreaElement;
      expect(editInput).toBeTruthy();
      expect(editInput.value).toBe('Original review text');
      fireEvent.change(editInput, { target: { value: 'Updated review text' } });
      fireEvent.click(screen.getByRole('button', { name: 'pages.review.saveReviewChanges' }));

      await waitFor(() => expect(reviewApi.updateReview).toHaveBeenCalledWith(21, {
        rating: 4,
        comment: 'Updated review text',
        imageUrls: [],
      }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.getByText('Updated review text')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'pages.review.deleteReview' }));
      const confirmDeleteButtons = await screen.findAllByRole('button', { name: 'pages.review.deleteReview' });
      fireEvent.click(confirmDeleteButtons[confirmDeleteButtons.length - 1]);

      await waitFor(() => expect(reviewApi.deleteReview).toHaveBeenCalledWith(21));
      await waitFor(() => expect(screen.queryByText('Updated review text')).not.toBeInTheDocument());
      expect(screen.getByText('Other shopper review')).toBeInTheDocument();
    } finally {
      window.localStorage.removeItem('token');
    }
  });

  it('aggregates customer photos into a scrollable top gallery strip opening the full-set lightbox and renders Verified Purchase badges and variant chips', () => {
    const reviewsWithPhotos = [
      {
        id: 31,
        productId: 55,
        rating: 5,
        username: 'a***e',
        comment: 'Great quality bowl',
        imageUrls: [
          '/uploads/reviews/11111111-1111-4111-8111-111111111111.jpg',
          '/uploads/reviews/22222222-2222-4222-8222-222222222222.jpg',
        ],
        createdAt: '2026-09-01T10:00:00Z',
        specs: '{"Color":"Blue","Size":"Medium"}',
      },
      {
        id: 32,
        productId: 55,
        rating: 4,
        username: 'b***b',
        comment: 'Nice sturdy strap',
        imageUrls: [
          '/uploads/reviews/33333333-3333-4333-8333-333333333333.jpg',
        ],
        createdAt: '2026-09-02T10:00:00Z',
        verifiedPurchase: false,
      },
    ];

    const { container } = render(
      <MemoryRouter>
        <ProductReview
          productId={55}
          reviews={reviewsWithPhotos}
          reviewableOrders={[]}
          onAddReview={jest.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    );

    // Customer Photos strip aggregates all 3 photos across both reviews.
    const strip = container.querySelector('[data-review-photo-strip="true"]') as HTMLElement;
    expect(strip).toBeInTheDocument();
    expect(strip).toHaveTextContent('components.productReview.customerPhotosTitle');
    const stripButtons = strip.querySelectorAll('button.product-review__photoStripItem');
    expect(stripButtons).toHaveLength(3);

    // Clicking the 3rd thumbnail opens lightbox across all 3 photos at index 2 (3 / 3).
    fireEvent.click(stripButtons[2]);
    const dialog = screen.getByRole('dialog');
    const lightboxImg = dialog.querySelector('.product-review__lightboxImg') as HTMLImageElement;
    expect(lightboxImg.getAttribute('src')).toContain('33333333-3333-4333-8333-333333333333.jpg');

    // Verified Purchase badge appears on review 31 (verified) and is suppressed when verifiedPurchase === false.
    const verifiedBadges = container.querySelectorAll('[data-review-verified="true"]');
    expect(verifiedBadges).toHaveLength(1);
    expect(verifiedBadges[0]).toHaveTextContent('components.productReview.verifiedPurchaseBadge');

    // Reviewed variant chip renders formatted specs on review 31.
    const variantChips = container.querySelectorAll('[data-review-variant="true"]');
    expect(variantChips).toHaveLength(1);
    expect(variantChips[0]).toHaveTextContent('components.productReview.reviewedVariantLabel');
  });

  it('hydrates reviewedVariantLabel from selectedSpecs, populates photo strip from reviewSummary.recentPhotos, and shows reviewer context in lightbox', () => {
    const reviewsWithSelectedSpecs: PublicReview[] = [
      {
        id: 41,
        productId: 55,
        rating: 5,
        username: 'm***a',
        comment: 'Fits our beagle perfectly',
        selectedSpecs: '{"Size":"Large","Color":"Black","_variantSku":"HAR-LG-BLK"}',
        imageUrls: [],
        createdAt: '2026-09-05T10:00:00Z',
      },
    ];
    const summaryWithRecentPhotos: ReviewStatsSummary = {
      productId: 55,
      totalCount: 12,
      averageRating: 4.8,
      withPhotosCount: 2,
      distribution: { '5': 10, '4': 2, '3': 0, '2': 0, '1': 0 },
      recentPhotos: [
        {
          url: '/uploads/reviews/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',
          reviewId: 91,
          username: 'l***a',
          rating: 5,
          commentSnippet: 'Super plush cushion for Luna',
        },
        {
          url: '/uploads/reviews/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg',
          reviewId: 92,
          username: 'c***o',
          rating: 4,
          commentSnippet: 'Easy to wash cover',
        },
      ],
    };

    const { container } = render(
      <MemoryRouter>
        <ProductReview
          productId={55}
          reviews={reviewsWithSelectedSpecs}
          reviewSummary={summaryWithRecentPhotos}
          reviewableOrders={[]}
          onAddReview={jest.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    );

    // selectedSpecs hydrates variant chip without internal _variantSku key.
    const variantChip = container.querySelector('[data-review-variant="true"]') as HTMLElement;
    expect(variantChip).toBeInTheDocument();
    expect(variantChip).toHaveTextContent('components.productReview.reviewedVariantLabel:variant=Large / Black');
    expect(variantChip).not.toHaveTextContent('HAR-LG-BLK');

    // Photo strip stays populated from reviewSummary.recentPhotos even though current-page review has no photos.
    const strip = container.querySelector('[data-review-photo-strip="true"]') as HTMLElement;
    expect(strip).toBeInTheDocument();
    const stripButtons = strip.querySelectorAll('button.product-review__photoStripItem');
    expect(stripButtons).toHaveLength(2);

    fireEvent.click(stripButtons[0]);
    const dialog = screen.getByRole('dialog');
    const lightboxMeta = dialog.querySelector('[data-review-lightbox-meta="true"]') as HTMLElement;
    expect(lightboxMeta).toBeInTheDocument();
    expect(lightboxMeta).toHaveTextContent('components.productReview.photoLightboxBy:user=l***a');
    expect(lightboxMeta).toHaveTextContent('components.productReview.photoLightboxRating:rating=5');
    expect(lightboxMeta).toHaveTextContent('Super plush cushion for Luna');

    // Navigating to next photo updates lightbox reviewer metadata.
    fireEvent.click(screen.getByRole('button', { name: 'pages.review.lightboxNext' }));
    expect(lightboxMeta).toHaveTextContent('components.productReview.photoLightboxBy:user=c***o');
    expect(lightboxMeta).toHaveTextContent('components.productReview.photoLightboxRating:rating=4');
    expect(lightboxMeta).toHaveTextContent('Easy to wash cover');
  });

  it('opens report abuse modal for non-owner reviews and submits via reviewApi.report', async () => {
    window.localStorage.setItem('token', 'token-report');
    (reviewApi.report as jest.Mock).mockResolvedValueOnce({
      data: { reviewId: 101, reportedCount: 1, alreadyReported: false },
    });

    render(
      <MemoryRouter>
        <ProductReview
          productId={55}
          reviews={[
            {
              id: 101,
              productId: 55,
              rating: 2,
              comment: 'Spam link here',
              username: 'u***r',
              createdAt: '2026-12-01T10:00:00Z',
              helpfulCount: 0,
              editableByCurrentUser: false,
            },
          ]}
          reviewableOrders={[]}
          onAddReview={jest.fn()}
        />
      </MemoryRouter>,
    );

    const reportBtn = screen.getByRole('button', { name: 'pages.review.reportAction' });
    fireEvent.click(reportBtn);

    const reasonInput = await screen.findByLabelText('pages.review.reportReasonLabel');
    fireEvent.change(reasonInput, { target: { value: 'Unsolicited spam' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.review.reportSubmit' }));

    await waitFor(() => {
      expect(reviewApi.report).toHaveBeenCalledWith(101, 'Unsolicited spam');
    });
    expect(await screen.findByRole('button', { name: 'pages.review.reportedBadge' })).toBeDisabled();
    window.localStorage.removeItem('token');
  });

  it('filters reviews by keyword search and clears back to all reviews', async () => {
    render(
      <MemoryRouter>
        <ProductReview
          productId={55}
          reviews={[
            {
              id: 201,
              productId: 55,
              rating: 5,
              comment: 'Fits my corgi snugly and very waterproof',
              username: 'alice',
              createdAt: '2026-12-01T10:00:00Z',
              helpfulCount: 3,
            },
            {
              id: 202,
              productId: 55,
              rating: 4,
              comment: 'Quiet motor and bright LED indicator',
              username: 'bob',
              createdAt: '2026-12-02T10:00:00Z',
              helpfulCount: 1,
            },
          ]}
          reviewableOrders={[]}
          onAddReview={jest.fn()}
        />
      </MemoryRouter>,
    );

    const searchInput = screen.getByLabelText('pages.review.searchAriaLabel');
    fireEvent.change(searchInput, { target: { value: 'waterproof' } });

    expect(screen.getByText('Fits my corgi snugly and very waterproof')).toBeInTheDocument();
    expect(screen.queryByText('Quiet motor and bright LED indicator')).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: '' } });
    expect(screen.getByText('Quiet motor and bright LED indicator')).toBeInTheDocument();
  });
});
