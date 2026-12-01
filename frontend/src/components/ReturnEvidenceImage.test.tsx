import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { orderApi } from '../api';
import { clearGuestSupportContext, saveGuestSupportContext } from '../utils/guestSupportContext';
import ReturnEvidenceImage from './ReturnEvidenceImage';

jest.mock('../api', () => ({
  orderApi: {
    fetchReturnImageBlob: jest.fn(),
    fetchGuestReturnImageBlob: jest.fn(),
  },
}));

const mockedOrderApi = orderApi as jest.Mocked<typeof orderApi>;

describe('ReturnEvidenceImage', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    jest.clearAllMocks();
    clearGuestSupportContext();
    URL.createObjectURL = jest.fn(() => 'blob:mock-return-image-1');
    URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => {
    clearGuestSupportContext();
  });

  afterAll(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('renders local blob: and data:image/ previews directly without fetching or revoking', () => {
    const { rerender, unmount } = render(
      <ReturnEvidenceImage src="blob:http://localhost/local-preview" alt="Local preview" />,
    );
    const img = screen.getByRole('img', { name: 'Local preview' });
    expect(img).toHaveAttribute('src', 'blob:http://localhost/local-preview');
    expect(mockedOrderApi.fetchReturnImageBlob).not.toHaveBeenCalled();

    rerender(
      <ReturnEvidenceImage
        src="data:image/png;base64,iVBORw0KGgo="
        alt="Inline preview"
      />,
    );
    expect(screen.getByRole('img', { name: 'Inline preview' })).toHaveAttribute(
      'src',
      'data:image/png;base64,iVBORw0KGgo=',
    );

    unmount();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it('fetches authenticated return evidence images as a Blob, supports click, and revokes object URL on unmount', async () => {
    const blob = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
    mockedOrderApi.fetchReturnImageBlob.mockResolvedValueOnce({ data: blob } as never);
    const onClick = jest.fn();

    const { unmount } = render(
      <ReturnEvidenceImage
        src="/api/orders/42/return-images/550e8400-e29b-41d4-a716-446655440000.jpg"
        alt="Damaged box"
        onClick={onClick}
      />,
    );

    expect(screen.getByRole('img', { name: 'Damaged box' })).toHaveAttribute('aria-busy', 'true');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Damaged box' })).toBeInTheDocument();
    });
    expect(mockedOrderApi.fetchReturnImageBlob).toHaveBeenCalledWith(
      '/api/orders/42/return-images/550e8400-e29b-41d4-a716-446655440000.jpg',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.getByRole('img', { name: 'Damaged box' })).toHaveAttribute('src', 'blob:mock-return-image-1');

    fireEvent.click(screen.getByRole('button', { name: 'Damaged box' }));
    expect(onClick).toHaveBeenCalledWith('blob:mock-return-image-1');

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-return-image-1');
  });

  it('uses fetchGuestReturnImageBlob when guestCredentials are provided', async () => {
    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    mockedOrderApi.fetchGuestReturnImageBlob.mockResolvedValueOnce({ data: blob } as never);

    render(
      <ReturnEvidenceImage
        src="/api/orders/99/return-images/proof.png"
        alt="Guest proof"
        guestCredentials={{ orderNo: 'SO99', email: 'guest@example.com' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Guest proof' })).toHaveAttribute('src', 'blob:mock-return-image-1');
    });
    expect(mockedOrderApi.fetchGuestReturnImageBlob).toHaveBeenCalledWith(
      '/api/orders/99/return-images/proof.png',
      expect.objectContaining({ orderNo: 'SO99', email: 'guest@example.com' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(mockedOrderApi.fetchReturnImageBlob).not.toHaveBeenCalled();
  });

  it('falls back to stored guest support token matching orderNo when email is blank (token-only tracking)', async () => {
    const blob = new Blob(['webp-bytes'], { type: 'image/webp' });
    mockedOrderApi.fetchGuestReturnImageBlob.mockResolvedValueOnce({ data: blob } as never);
    saveGuestSupportContext({
      orderNo: 'SO99',
      email: '',
      accessToken: 'guest-token-so99',
    });

    render(
      <ReturnEvidenceImage
        src="/api/orders/99/return-images/token-proof.webp"
        alt="Token guest proof"
        guestCredentials={{ orderNo: 'so99', email: '' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Token guest proof' })).toHaveAttribute('src', 'blob:mock-return-image-1');
    });
    expect(mockedOrderApi.fetchGuestReturnImageBlob).toHaveBeenCalledWith(
      '/api/orders/99/return-images/token-proof.webp',
      expect.objectContaining({ orderNo: 'so99', guestAccessToken: 'guest-token-so99' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(mockedOrderApi.fetchReturnImageBlob).not.toHaveBeenCalled();
  });

  it('does not reuse a guest support token belonging to a different orderNo', async () => {
    const blob = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
    mockedOrderApi.fetchReturnImageBlob.mockResolvedValueOnce({ data: blob } as never);
    saveGuestSupportContext({
      orderNo: 'SO-OTHER',
      email: '',
      accessToken: 'guest-token-other',
    });

    render(
      <ReturnEvidenceImage
        src="/api/orders/42/return-images/auth-proof.jpg"
        alt="Different order proof"
        guestCredentials={{ orderNo: 'SO42', email: '' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Different order proof' })).toHaveAttribute('src', 'blob:mock-return-image-1');
    });
    expect(mockedOrderApi.fetchGuestReturnImageBlob).not.toHaveBeenCalled();
    expect(mockedOrderApi.fetchReturnImageBlob).toHaveBeenCalledTimes(1);
  });

  it('shows clean error fallback when blob fetch fails or unattached upload path is passed', async () => {
    mockedOrderApi.fetchReturnImageBlob.mockRejectedValueOnce(new Error('403 Forbidden'));

    const { rerender } = render(
      <ReturnEvidenceImage src="/api/orders/42/return-images/missing.jpg" alt="Missing proof" />,
    );

    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Missing proof (Image unavailable)' })).toBeInTheDocument();
    });

    rerender(
      <ReturnEvidenceImage src="/api/orders/return-images/unattached.jpg" alt="Unattached proof" />,
    );
    expect(screen.getByRole('img', { name: 'Unattached proof (Image unavailable)' })).toBeInTheDocument();
    expect(mockedOrderApi.fetchReturnImageBlob).toHaveBeenCalledTimes(1);
  });
});
