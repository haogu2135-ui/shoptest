import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProfileRewardsPanel } from './profileRewardsPanel';
import type { LoyaltySummary } from '../types';

const mockAnnounce = jest.fn();
jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: (...args: unknown[]) => mockAnnounce(...args),
}));

const translate = (key: string, params?: Record<string, string | number>) => {
  const map: Record<string, string> = {
    'common.retry': 'Retry',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.close': 'Close',
    'pages.profile.rewardsTitle': 'Paw Rewards',
    'pages.profile.rewardsSubtitle': 'Earn points on every completed order.',
    'pages.profile.rewardsRefresh': 'Refresh',
    'pages.profile.pointsUnit': 'pts',
    'pages.profile.pointsWithUnit': '{points} pts',
    'pages.profile.emptyOrdersCoupons': 'Browse Coupons',
    'pages.profile.tiers.BRONZE': 'Bronze',
    'pages.profile.tiers.SILVER': 'Silver',
    'pages.profile.tierMultiplier': '{multiplier}x earn',
    'pages.profile.pointsBalance': 'Points Balance',
    'pages.profile.lifetimeSpend': 'Lifetime Spend',
    'pages.profile.nextTierProgress': 'Spend {amount} more to reach {tier}',
    'pages.profile.redeemCatalogTitle': 'Redeem Vouchers',
    'pages.profile.redeemConfirmTitle': 'Redeem {amount} voucher?',
    'pages.profile.redeemConfirmDesc': 'Use {points} points for {amount} off orders over {threshold} ({days}d).',
    'pages.profile.redeemButton': 'Redeem ({points})',
    'pages.profile.ledgerTitle': 'Points History',
    'pages.profile.ledgerEmpty': 'No activity yet.',
    'pages.profile.redeemedVoucherTitle': 'Voucher ready to use!',
    'pages.profile.redeemedVoucherCodeLabel': 'Voucher code',
    'pages.profile.redeemedVoucherCopy': 'Copy code',
    'pages.profile.redeemedVoucherCopied': 'Voucher code copied: {code}',
    'pages.profile.redeemedVoucherUseCart': 'Go to Cart',
    'pages.profile.redeemedVoucherUseCheckout': 'Use at Checkout',
    'pages.profile.redeemedVoucherDismiss': 'Dismiss',
  };
  let text = map[key] ?? key;
  Object.entries(params || {}).forEach(([paramKey, value]) => {
    text = text.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
  });
  return text;
};

const sampleSummary: LoyaltySummary = {
  pointsBalance: 1200,
  lifetimePoints: 1500,
  lifetimeSpend: 1500,
  tier: 'BRONZE',
  tierMultiplier: 1,
  nextTier: 'SILVER',
  spendToNextTier: 500,
  rewardCatalog: [
    {
      code: 'REWARD_50',
      pointsCost: 500,
      reductionAmount: 50,
      thresholdAmount: 300,
      validDays: 30,
    },
  ],
  recentLedger: [],
};

describe('ProfileRewardsPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses localized refresh label and points unit, and renders redeemed voucher card with copy and cart/checkout CTAs', async () => {
    const navigate = jest.fn();
    const fetchLoyalty = jest.fn();
    const handleRedeemReward = jest.fn().mockResolvedValue({
      code: 'LOY-PAW50',
      reductionAmount: 50,
      thresholdAmount: 300,
    });
    const mockWriteText = jest.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: mockWriteText },
    });

    try {
      render(
        <ProfileRewardsPanel
          dateLocale="en-US"
          fetchLoyalty={fetchLoyalty}
          formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
          handleRedeemReward={handleRedeemReward}
          loyaltyLoadFailed={false}
          loyaltyLoading={false}
          loyaltySummary={sampleSummary}
          navigate={navigate}
          redeemingRewardCode={null}
          t={translate}
        />,
      );

      // Healthy refresh button uses pages.profile.rewardsRefresh, not common.retry
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(screen.getByText('500 pts')).toBeInTheDocument();

      // Redeem a voucher
      const redeemBtn = document.querySelector('[data-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement;
      expect(redeemBtn).not.toBeNull();
      fireEvent.click(redeemBtn);

      const confirmBtns = await screen.findAllByRole('button', { name: 'Redeem (500)' });
      fireEvent.click(confirmBtns[confirmBtns.length - 1]);

      await waitFor(() => expect(handleRedeemReward).toHaveBeenCalledWith('REWARD_50'));

      // Post-redemption voucher card with code, copy, /cart, /checkout, dismiss
      const banner = await waitFor(() => {
        const el = document.querySelector('[data-profile-redeemed-voucher="true"]');
        expect(el).not.toBeNull();
        return el as HTMLElement;
      });
      expect(banner).toHaveTextContent('Voucher ready to use!');
      expect(document.querySelector('[data-redeemed-voucher-code="true"]')).toHaveTextContent('LOY-PAW50');

      const copyBtn = document.querySelector('[data-redeemed-voucher-copy="true"]') as HTMLButtonElement;
      fireEvent.click(copyBtn);
      await waitFor(() => expect(mockWriteText).toHaveBeenCalledWith('LOY-PAW50'));

      fireEvent.click(document.querySelector('[data-redeemed-voucher-cart="true"]') as HTMLButtonElement);
      expect(navigate).toHaveBeenCalledWith('/cart');

      fireEvent.click(document.querySelector('[data-redeemed-voucher-checkout="true"]') as HTMLButtonElement);
      expect(navigate).toHaveBeenCalledWith('/checkout');

      fireEvent.click(document.querySelector('[data-redeemed-voucher-dismiss="true"]') as HTMLButtonElement);
      expect(document.querySelector('[data-profile-redeemed-voucher="true"]')).toBeNull();
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
    }
  });

  it('falls back to document.execCommand copy via temporary textarea when navigator.clipboard is unavailable', async () => {
    const navigate = jest.fn();
    const fetchLoyalty = jest.fn();
    const handleRedeemReward = jest.fn().mockResolvedValue({
      code: 'LOY-FALLBACK99',
      reductionAmount: 50,
      thresholdAmount: 300,
    });
    const originalClipboard = navigator.clipboard;
    const originalExecCommand = document.execCommand;
    const mockExecCommand = jest.fn(() => true);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: mockExecCommand,
    });

    try {
      render(
        <ProfileRewardsPanel
          dateLocale="en-US"
          fetchLoyalty={fetchLoyalty}
          formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
          handleRedeemReward={handleRedeemReward}
          loyaltyLoadFailed={false}
          loyaltyLoading={false}
          loyaltySummary={sampleSummary}
          navigate={navigate}
          redeemingRewardCode={null}
          t={translate}
        />,
      );

      fireEvent.click(document.querySelector('[data-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement);
      const confirmBtns = await screen.findAllByRole('button', { name: 'Redeem (500)' });
      fireEvent.click(confirmBtns[confirmBtns.length - 1]);

      await waitFor(() => {
        expect(document.querySelector('[data-redeemed-voucher-copy="true"]')).not.toBeNull();
      });

      fireEvent.click(document.querySelector('[data-redeemed-voucher-copy="true"]') as HTMLButtonElement);
      await waitFor(() => expect(mockExecCommand).toHaveBeenCalledWith('copy'));
      expect(mockAnnounce).toHaveBeenCalledWith('Voucher code copied: LOY-FALLBACK99', 'success');
      expect(document.querySelectorAll('textarea')).toHaveLength(0);
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: originalExecCommand,
      });
    }
  });
});
