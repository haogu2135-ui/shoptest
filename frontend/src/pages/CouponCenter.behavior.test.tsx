import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CouponCenter from './CouponCenter';
import { cartApi, couponApi } from '../api';
import { announceAccessibleMessage } from '../utils/accessibleMessage';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  cartApi: {
    getItems: jest.fn(),
  },
  couponApi: {
    getPublic: jest.fn(),
    getByUser: jest.fn(),
    claim: jest.fn(),
    redeemCode: jest.fn(),
  },
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string) => key,
  }),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../hooks/usePageTitle', () => ({
  usePageTitle: jest.fn(),
}));

jest.mock('../hooks/useDocumentMeta', () => ({
  useDocumentMeta: jest.fn(),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const sampleCoupons = [
  {
    id: 10,
    name: 'Autumn Pet Savings',
    couponType: 'FULL_REDUCTION',
    thresholdAmount: 100,
    reductionAmount: 20,
    totalCount: 100,
    claimedCount: 10,
    perUserLimit: 1,
    status: 'ACTIVE',
  },
  {
    id: 11,
    name: 'Cat Treats 10% Off',
    couponType: 'DISCOUNT',
    thresholdAmount: 50,
    discountPercent: 90,
    maxDiscountAmount: 15,
    totalCount: 50,
    claimedCount: 5,
    perUserLimit: 1,
    status: 'ACTIVE',
  },
];

describe('CouponCenter synchronous claim guards (#377.7)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    window.localStorage.setItem('token', 'member-jwt');
    (cartApi.getItems as jest.Mock).mockResolvedValue({ data: [] });
    (couponApi.getPublic as jest.Mock).mockResolvedValue({ data: sampleCoupons });
    (couponApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('blocks duplicate single-coupon claims on rapid double-click and suppresses post-unmount updates', async () => {
    const pendingClaim = deferred<{ data: Record<string, never> }>();
    (couponApi.claim as jest.Mock).mockReturnValueOnce(pendingClaim.promise);

    const { unmount } = render(
      <MemoryRouter>
        <CouponCenter />
      </MemoryRouter>,
    );

    const claimButtons = await screen.findAllByRole('button', { name: /pages\.coupons\.claim/i });
    const singleClaimButton = claimButtons.find((btn) => btn.textContent?.trim() === 'pages.coupons.claim') as HTMLButtonElement;
    expect(singleClaimButton).toBeTruthy();

    fireEvent.click(singleClaimButton);
    fireEvent.click(singleClaimButton);

    expect(couponApi.claim).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      pendingClaim.resolve({ data: {} });
      await Promise.resolve();
    });

    expect(announceAccessibleMessage).not.toHaveBeenCalled();
  });

  it('blocks duplicate claim-all batches on rapid double-click', async () => {
    const firstPending = deferred<{ data: Record<string, never> }>();
    const secondPending = deferred<{ data: Record<string, never> }>();
    (couponApi.claim as jest.Mock)
      .mockReturnValueOnce(firstPending.promise)
      .mockReturnValueOnce(secondPending.promise);

    const { unmount } = render(
      <MemoryRouter>
        <CouponCenter />
      </MemoryRouter>,
    );

    const claimAllButtons = await screen.findAllByRole('button', { name: /pages\.coupons\.claimAll/i });
    const claimAllBtn = claimAllButtons[0];

    fireEvent.click(claimAllBtn);
    fireEvent.click(claimAllBtn);

    await waitFor(() => expect(couponApi.claim).toHaveBeenCalledTimes(2));

    await act(async () => {
      firstPending.resolve({ data: {} });
      secondPending.resolve({ data: {} });
      await Promise.resolve();
    });

    await waitFor(() => expect(announceAccessibleMessage).toHaveBeenCalledWith('pages.coupons.claimedAllSuccess', 'success'));
    unmount();
  });

  it('respects server userClaimedCount, claimedByCurrentUser, and canClaim quota metadata', async () => {
    (couponApi.getPublic as jest.Mock).mockResolvedValueOnce({
      data: [
        {
          id: 21,
          name: 'VIP Multi Claim',
          couponType: 'FULL_REDUCTION',
          thresholdAmount: 100,
          reductionAmount: 15,
          remainingQuantity: 25,
          maxClaimsPerUser: 3,
          userClaimedCount: 1,
          claimedByCurrentUser: true,
          canClaim: true,
        },
        {
          id: 22,
          name: 'Already Claimed Limit',
          couponType: 'DISCOUNT',
          thresholdAmount: 50,
          discountPercent: 90,
          remainingQuantity: 10,
          maxClaimsPerUser: 1,
          userClaimedCount: 1,
          claimedByCurrentUser: true,
          canClaim: false,
        },
      ],
    });
    (couponApi.getByUser as jest.Mock).mockResolvedValueOnce({ data: [] });

    const { unmount } = render(
      <MemoryRouter>
        <CouponCenter />
      </MemoryRouter>,
    );

    expect((await screen.findAllByText('VIP Multi Claim')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Already Claimed Limit')).not.toBeInTheDocument();
    expect(screen.getByText('pages.coupons.remainingClaims')).toBeInTheDocument();
    expect(screen.getByText('pages.coupons.claimedQuota')).toBeInTheDocument();
    unmount();
  });
});
