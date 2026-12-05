import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ReviewManagement from './ReviewManagement';
import { adminApi } from '../api/admin';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../api/admin', () => ({
  adminApi: {
    getReviews: jest.fn(),
    getReviewSummary: jest.fn(),
    updateReviewStatus: jest.fn(),
    replyReview: jest.fn(),
    deleteReview: jest.fn(),
    batchUpdateReviewStatus: jest.fn(),
    exportReviewsCsv: jest.fn(),
  },
}));

jest.mock('../hooks/useAdminPermissions', () => {
  const reloadPermissions = jest.fn();
  const hasPermission = () => true;
  return {
    useAdminPermissions: () => ({
      error: null,
      reloadPermissions,
      hasPermission,
    }),
  };
});

jest.mock('../i18n', () => {
  const t = (key: string) => key;
  return {
    useLanguage: () => ({
      language: 'en' as const,
      t,
    }),
  };
});

jest.mock('../components/ShopMessage', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

describe('ReviewManagement StrictMode & fatal error recovery behavior', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('loads reviews and executes reply mutations cleanly under React 18 StrictMode double-mount', async () => {
    (adminApi.getReviews as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 101,
            productId: 55,
            productName: 'Deluxe Cat Tree',
            username: 'mia',
            rating: 5,
            status: 'PENDING',
            comment: 'Cats love it!',
            createdAt: '2026-12-01T10:00:00Z',
          },
        ],
        page: 1,
        size: 20,
        total: 1,
        totalPages: 1,
        summary: {
          PENDING: 1,
          LOW_RATING: 0,
          NEEDS_REPLY: 1,
          APPROVED: 0,
          AVERAGE_RATING: 5,
        },
      },
    });
    (adminApi.replyReview as jest.Mock).mockResolvedValue({ data: {} });

    render(
      <React.StrictMode>
        <MemoryRouter>
          <ReviewManagement />
        </MemoryRouter>
      </React.StrictMode>,
    );

    expect(await screen.findByText('Deluxe Cat Tree')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /pages\.adminReviews\.replyAction: Deluxe Cat Tree/i }));
    const dialog = await screen.findByRole('dialog');
    const replyBox = screen.getByPlaceholderText('pages.adminReviews.replyPlaceholder');
    fireEvent.change(replyBox, { target: { value: 'Thank you for your feedback!' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^pages\.adminReviews\.replyAction: Deluxe Cat Tree$/i }));

    await waitFor(() => {
      expect(adminApi.replyReview).toHaveBeenCalledWith(101, 'Thank you for your feedback!');
    });
  });

  it('renders only PageError without metrics, toolbar, or empty table on fatal initial load failure', async () => {
    (adminApi.getReviews as jest.Mock).mockRejectedValue(new Error('Reviews backend down'));

    const { container } = render(
      <MemoryRouter>
        <ReviewManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('pages.adminReviews.loadErrorTitle')).toBeInTheDocument();
    expect(container.querySelector('[data-admin-reviews-load-recovery="true"]')).toBeInTheDocument();
    expect(container.querySelector('.review-ops-panel')).not.toBeInTheDocument();
    expect(container.querySelector('.review-management-page__toolbar')).not.toBeInTheDocument();
    expect(container.querySelector('.review-management-page__table')).not.toBeInTheDocument();
  });

  it('supports filtering by REPORTED quick queue and displaying reportedReviews count', async () => {
    (adminApi.getReviewSummary as jest.Mock).mockResolvedValue({ data: { reportedReviews: 2 } });
    (adminApi.getReviews as jest.Mock).mockResolvedValue({
      data: {
        items: [
          {
            id: 202,
            userId: 88,
            productId: 9,
            productName: 'Chew Toy',
            rating: 1,
            comment: 'Flagged spam',
            status: 'APPROVED',
            reportedCount: 3,
            username: 'spammer',
            createdAt: '2026-12-01T10:00:00Z',
          },
        ],
        total: 1,
        page: 1,
        size: 20,
        totalPages: 1,
        summary: { LOW_RATING: 1, NEEDS_REPLY: 1, APPROVED: 1, REPORTED: 2, AVERAGE_RATING: 1 },
      },
    });

    render(
      <MemoryRouter>
        <ReviewManagement />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Flagged spam')).toBeInTheDocument();
    const reportedMetric = await screen.findByRole('button', { name: /pages\.adminReviews\.reportedQueue/i });
    await waitFor(() => {
      expect(reportedMetric).toHaveTextContent('2');
    });
    expect(screen.getByText('pages.adminReviews.reportedCountTag')).toBeInTheDocument();

    fireEvent.click(reportedMetric);
    await waitFor(() => {
      expect(adminApi.getReviews).toHaveBeenLastCalledWith(
        expect.objectContaining({ quick: 'REPORTED' }),
        expect.anything(),
      );
    });

    (adminApi.exportReviewsCsv as jest.Mock).mockResolvedValueOnce({
      data: new Blob(['id,rating\n202,1\n'], { type: 'text/csv' }),
      truncated: false,
      rowCount: 1,
    });
    const exportBtn = screen.getByTestId('admin-reviews-export-csv');
    await waitFor(() => expect(exportBtn).not.toBeDisabled());
    fireEvent.click(exportBtn);
    await waitFor(() => {
      expect(adminApi.exportReviewsCsv).toHaveBeenCalledWith(expect.objectContaining({
        quick: 'REPORTED',
      }));
    });
  });
});
