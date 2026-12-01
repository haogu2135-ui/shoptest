import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProfileRewardsPanel } from './profileRewardsPanel';
import {
  PROFILE_MOBILE_ENTRY_TAB_KEYS,
  PROFILE_TAB_KEYS,
  normalizeProfileTab,
  resolveProfileReorderReasonLabel,
} from '../utils/profileHelpers';
import type { LoyaltySummary } from '../types';

const labels: Record<string, string> = {
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.loading': 'Loading...',
  'common.loadFailed': 'Failed to load',
  'common.loadFailedRetry': 'Unable to load data.',
  'common.retry': 'Retry',
  'common.unknown': 'Unknown',
  'pages.profile.emptyOrdersCoupons': 'Browse coupons',
  'pages.profile.rewardsTitle': 'Member Rewards & Points',
  'pages.profile.rewardsSubtitle': 'Earn points on every completed order.',
  'pages.profile.pointsBalance': 'Available Points',
  'pages.profile.lifetimeSpend': 'Lifetime Spend',
  'pages.profile.tierMultiplier': '{multiplier}x points earn rate',
  'pages.profile.nextTierProgress': 'Spend {amount} more to unlock {tier}',
  'pages.profile.maxTierReached': 'You have reached our highest member tier!',
  'pages.profile.tiers.BRONZE': 'Bronze',
  'pages.profile.tiers.SILVER': 'Silver',
  'pages.profile.tiers.GOLD': 'Gold',
  'pages.profile.tiers.PAW_VIP': 'Paw VIP',
  'pages.profile.redeemCatalogTitle': 'Redeem Points for Vouchers',
  'pages.profile.redeemButton': 'Redeem ({points} pts)',
  'pages.profile.redeemConfirmTitle': 'Redeem {amount} voucher?',
  'pages.profile.redeemConfirmDesc': 'Use {points} points for {amount} off orders over {threshold} (valid {days} days).',
  'pages.profile.insufficientPoints': 'Need {points} more points',
  'pages.profile.ledgerTitle': 'Points Activity',
  'pages.profile.ledgerEmpty': 'No points activity yet.',
  'pages.profile.ledgerEvents.ORDER_EARN': 'Order Earned',
  'pages.profile.ledgerEvents.ORDER_CLAWBACK': 'Order Refund Adjustment',
  'pages.profile.ledgerEvents.REDEEM_COUPON': 'Voucher Redeemed',
  'pages.profile.ledgerEvents.ADMIN_ADJUST': 'Account Adjustment',
  'pages.profile.reorderReasons.PRODUCT_NOT_FOUND': 'Product no longer exists',
  'pages.profile.reorderReasons.PRODUCT_UNAVAILABLE': 'Product is currently unavailable',
  'pages.profile.reorderReasons.VARIANT_UNAVAILABLE': 'Selected variant is no longer available',
  'pages.profile.reorderReasons.OUT_OF_STOCK': 'Currently out of stock',
  'pages.profile.reorderReasons.MAX_QUANTITY_REACHED': 'Maximum available quantity is already in your cart',
  'pages.profile.reorderReasons.CART_UNAVAILABLE': 'Could not be added to cart',
};

const t = (key: string, params?: Record<string, string | number>) => {
  let text = labels[key] || (params && 'defaultValue' in params ? String(params.defaultValue) : key);
  Object.entries(params || {}).forEach(([name, value]) => {
    text = text.replace(`{${name}}`, String(value));
  });
  return text;
};

const formatMoney = (amount?: number | null) => `$${Number(amount || 0).toFixed(2)}`;

const sampleLoyalty: LoyaltySummary = {
  pointsBalance: 850,
  lifetimePoints: 1350,
  lifetimeSpend: 3500,
  tier: 'SILVER',
  tierMultiplier: 1.25,
  nextTier: 'GOLD',
  spendToNextTier: 2500,
  rewardCatalog: [
    {
      code: 'REWARD_50',
      pointsCost: 500,
      reductionAmount: 50,
      thresholdAmount: 300,
      validDays: 30,
    },
    {
      code: 'REWARD_120',
      pointsCost: 1000,
      reductionAmount: 120,
      thresholdAmount: 600,
      validDays: 30,
    },
  ],
  recentLedger: [
    {
      id: 11,
      deltaPoints: 450,
      balanceAfter: 1350,
      eventType: 'ORDER_EARN',
      referenceType: 'ORDER',
      referenceId: 901,
      description: 'Order SO-901',
      createdAt: '2026-11-20T10:00:00Z',
    },
    {
      id: 12,
      deltaPoints: -500,
      balanceAfter: 850,
      eventType: 'REDEEM_COUPON',
      referenceType: 'COUPON',
      referenceId: 55,
      description: 'Redeemed REWARD_50',
      createdAt: '2026-11-25T15:30:00Z',
    },
  ],
};

describe('ProfileRewardsPanel & profileHelpers Round 4', () => {
  it('supports rewards tab normalization and localized reorder reason mapping', () => {
    expect(PROFILE_TAB_KEYS).toContain('rewards');
    expect(PROFILE_MOBILE_ENTRY_TAB_KEYS).toContain('rewards');
    expect(normalizeProfileTab('rewards')).toBe('rewards');
    expect(normalizeProfileTab('unknown')).toBeNull();

    expect(resolveProfileReorderReasonLabel('PRODUCT_NOT_FOUND', t)).toBe('Product no longer exists');
    expect(resolveProfileReorderReasonLabel('PRODUCT_UNAVAILABLE', t)).toBe('Product is currently unavailable');
    expect(resolveProfileReorderReasonLabel('VARIANT_UNAVAILABLE', t)).toBe('Selected variant is no longer available');
    expect(resolveProfileReorderReasonLabel('OUT_OF_STOCK', t)).toBe('Currently out of stock');
    expect(resolveProfileReorderReasonLabel('MAX_QUANTITY_REACHED', t)).toBe('Maximum available quantity is already in your cart');
    expect(resolveProfileReorderReasonLabel('CART_UNAVAILABLE', t)).toBe('Could not be added to cart');
    expect(resolveProfileReorderReasonLabel('', t)).toBe('Unknown');
  });

  it('renders tier card, disabled insufficient-points voucher, ShopConfirm redemption, and localized ledger', async () => {
    const fetchLoyalty = jest.fn();
    const handleRedeemReward = jest.fn().mockResolvedValue(true);
    const navigate = jest.fn();

    const { container } = render(
      <ProfileRewardsPanel
        dateLocale="en-US"
        fetchLoyalty={fetchLoyalty}
        formatMoney={formatMoney}
        handleRedeemReward={handleRedeemReward}
        loyaltyLoadFailed={false}
        loyaltyLoading={false}
        loyaltySummary={sampleLoyalty}
        navigate={navigate}
        redeemingRewardCode={null}
        t={t}
      />,
    );

    expect(screen.getByText('Silver')).toBeInTheDocument();
    expect(screen.getByText('1.25x points earn rate')).toBeInTheDocument();
    expect(container.querySelector('[data-loyalty-points-balance="true"]')).toHaveTextContent('850');
    expect(container.querySelector('[data-loyalty-lifetime-spend="true"]')).toHaveTextContent('$3500.00');
    expect(screen.getByText('Spend $2500.00 more to unlock Gold')).toBeInTheDocument();

    const affordableBtn = container.querySelector('[data-loyalty-redeem-btn="REWARD_50"]') as HTMLButtonElement;
    const lockedBtn = container.querySelector('[data-loyalty-redeem-btn="REWARD_120"]') as HTMLButtonElement;
    expect(affordableBtn).not.toBeDisabled();
    expect(lockedBtn).toBeDisabled();
    expect(screen.getByText('Need 150 more points')).toBeInTheDocument();

    expect(screen.getByText('Order Earned')).toBeInTheDocument();
    expect(screen.getByText('Voucher Redeemed')).toBeInTheDocument();
    expect(screen.getByText('+450')).toBeInTheDocument();
    expect(screen.getByText('-500')).toBeInTheDocument();

    fireEvent.click(affordableBtn);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Redeem $50.00 voucher?');
    const confirmBtn = Array.from(dialog.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Redeem (500 pts)'),
    ) as HTMLButtonElement;
    expect(confirmBtn).toBeTruthy();
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(handleRedeemReward).toHaveBeenCalledWith('REWARD_50'));
  });

  it('renders max-tier Paw VIP state and empty ledger cleanly', () => {
    const vipSummary: LoyaltySummary = {
      ...sampleLoyalty,
      tier: 'PAW_VIP',
      tierMultiplier: 2,
      nextTier: null,
      spendToNextTier: 0,
      recentLedger: [],
    };

    render(
      <ProfileRewardsPanel
        dateLocale="en-US"
        fetchLoyalty={jest.fn()}
        formatMoney={formatMoney}
        handleRedeemReward={jest.fn().mockResolvedValue(true)}
        loyaltyLoadFailed={false}
        loyaltyLoading={false}
        loyaltySummary={vipSummary}
        navigate={jest.fn()}
        redeemingRewardCode={null}
        t={t}
      />,
    );

    expect(screen.getByText('Paw VIP')).toBeInTheDocument();
    expect(screen.getByText('You have reached our highest member tier!')).toBeInTheDocument();
    expect(screen.getByText('No points activity yet.')).toBeInTheDocument();
  });

  it('renders error retry state when loyalty summary fails to load', () => {
    const fetchLoyalty = jest.fn();
    render(
      <ProfileRewardsPanel
        dateLocale="en-US"
        fetchLoyalty={fetchLoyalty}
        formatMoney={formatMoney}
        handleRedeemReward={jest.fn().mockResolvedValue(false)}
        loyaltyLoadFailed
        loyaltyLoading={false}
        loyaltySummary={null}
        navigate={jest.fn()}
        redeemingRewardCode={null}
        t={t}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(fetchLoyalty).toHaveBeenCalledTimes(1);
  });
});
