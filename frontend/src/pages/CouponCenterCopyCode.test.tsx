import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CouponCenter from './CouponCenter';
import { cartApi, couponApi } from '../api';
import { copyTextWithFallback } from '../utils/clipboard';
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
    t: (key: string, params?: Record<string, string | number>) => {
      if (!params) return key;
      return `${key}:${JSON.stringify(params)}`;
    },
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

jest.mock('../utils/clipboard', () => ({
  copyTextWithFallback: jest.fn(),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

const publicCouponsWithCodes = [
  {
    id: 10,
    code: 'PET20',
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
    code: '',
    name: 'No Code Public Offer',
    couponType: 'FULL_REDUCTION',
    thresholdAmount: 50,
    reductionAmount: 10,
    totalCount: 50,
    claimedCount: 5,
    perUserLimit: 1,
    status: 'ACTIVE',
  },
];

const walletCouponsWithCodes = [
  {
    userCouponId: 901,
    id: 21,
    code: 'VIP15',
    name: 'Wallet VIP 15',
    couponType: 'FULL_REDUCTION',
    thresholdAmount: 80,
    reductionAmount: 15,
    status: 'UNUSED',
  },
];

describe('CouponCenter promo code badges & copy controls', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    window.localStorage.setItem('token', 'member-jwt');
    (cartApi.getItems as jest.Mock).mockResolvedValue({ data: [] });
    (couponApi.getPublic as jest.Mock).mockResolvedValue({ data: publicCouponsWithCodes });
    (couponApi.getByUser as jest.Mock).mockResolvedValue({ data: walletCouponsWithCodes });
    (copyTextWithFallback as jest.Mock).mockResolvedValue(true);
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('renders promo code pills for coded coupons and copies code cleanly on claim & wallet cards', async () => {
    const { container } = render(
      <MemoryRouter>
        <CouponCenter />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('PET20')).toBeInTheDocument();
      expect(screen.getByText('VIP15')).toBeInTheDocument();
    });

    expect(container.querySelectorAll('[data-coupon-code-pill="true"]')).toHaveLength(2);

    const claimCopyBtn = container.querySelector('[data-copy-control="claim-code-10"]') as HTMLButtonElement;
    const walletCopyBtn = container.querySelector('[data-copy-control="wallet-code-901"]') as HTMLButtonElement;
    expect(claimCopyBtn).toBeTruthy();
    expect(walletCopyBtn).toBeTruthy();

    await act(async () => {
      fireEvent.click(claimCopyBtn);
    });

    await waitFor(() => {
      expect(copyTextWithFallback).toHaveBeenCalledWith('PET20');
      expect(announceAccessibleMessage).toHaveBeenCalledWith(
        'pages.coupons.codeCopied:{"code":"PET20"}',
        'success',
      );
      expect(claimCopyBtn.getAttribute('data-copied')).toBe('true');
    });

    await act(async () => {
      fireEvent.click(walletCopyBtn);
    });

    await waitFor(() => {
      expect(copyTextWithFallback).toHaveBeenCalledWith('VIP15');
      expect(announceAccessibleMessage).toHaveBeenCalledWith(
        'pages.coupons.codeCopied:{"code":"VIP15"}',
        'success',
      );
      expect(walletCopyBtn.getAttribute('data-copied')).toBe('true');
    });
  });
});
