import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { useCheckoutGiftCelebration } from './useCheckoutGiftCelebration';
import { CheckoutCouponAndSummarySection } from '../components/checkout/CheckoutFormSections';

type HarnessProps = {
  giftCelebrated: boolean;
  giftUnlocked: boolean;
  setGiftCelebrated: React.Dispatch<React.SetStateAction<boolean>>;
  setGiftCelebrationOpen?: React.Dispatch<React.SetStateAction<boolean>>;
};

const GiftCelebrationHarness: React.FC<HarnessProps> = (props) => {
  useCheckoutGiftCelebration(props);
  return null;
};

describe('useCheckoutGiftCelebration', () => {
  it('marks gift as celebrated without auto-opening a blocking modal when unlocked', () => {
    const setGiftCelebrated = jest.fn();
    const setGiftCelebrationOpen = jest.fn();

    render(
      <GiftCelebrationHarness
        giftCelebrated={false}
        giftUnlocked
        setGiftCelebrated={setGiftCelebrated}
        setGiftCelebrationOpen={setGiftCelebrationOpen}
      />,
    );

    expect(setGiftCelebrated).toHaveBeenCalledTimes(1);
    expect(setGiftCelebrated).toHaveBeenCalledWith(true);
    expect(setGiftCelebrationOpen).not.toHaveBeenCalledWith(true);
    expect(setGiftCelebrationOpen).toHaveBeenCalledWith(false);
  });

  it('stays idle when gift is not unlocked yet', () => {
    const setGiftCelebrated = jest.fn();
    const setGiftCelebrationOpen = jest.fn();

    render(
      <GiftCelebrationHarness
        giftCelebrated={false}
        giftUnlocked={false}
        setGiftCelebrated={setGiftCelebrated}
        setGiftCelebrationOpen={setGiftCelebrationOpen}
      />,
    );

    expect(setGiftCelebrated).not.toHaveBeenCalled();
    expect(setGiftCelebrationOpen).not.toHaveBeenCalled();
  });

  it('renders a non-blocking inline gift reward banner inside Checkout summary and supports dismiss', () => {
    const onDismissGiftBanner = jest.fn();
    const t = (key: string, params?: Record<string, string | number>) => {
      if (key === 'pages.checkout.giftModalTitle') return 'A little extra for your pet';
      if (key === 'pages.checkout.giftUnlocked') return `Free ${params?.gift} unlocked`;
      if (key === 'pages.checkout.giftModalText') return `Your order qualifies for a free ${params?.gift}.`;
      if (key === 'common.close') return 'Close';
      return key;
    };

    render(
      <CheckoutCouponAndSummarySection
        t={t}
        isGuestCheckout
        formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
        cartTotal={1889}
        discountAmount={0}
        couponSelectLabel="Coupon"
        couponOptions={[]}
        selectedUserCouponId={null}
        couponSelectionErrorMessage={null}
        selectedIsBestCoupon={false}
        showCouponRulesNotMet={false}
        giftEligible
        giftUnlocked
        giftName="surprise play toy"
        giftBannerDismissed={false}
        onDismissGiftBanner={onDismissGiftBanner}
        shippingQuoteReady
        shippingFeeText="$0.00"
        shippingPolicyText="Free shipping unlocked"
        shippingQuotePending={false}
        shippingQuoteUnavailable={false}
        shippingQuoteFallbackActive={false}
        payableAmountText="$1889.00"
        onSelectCoupon={jest.fn()}
      />,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('A little extra for your pet')).toBeInTheDocument();
    expect(screen.getByText('Free surprise play toy unlocked')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onDismissGiftBanner).toHaveBeenCalledTimes(1);
  });
});
