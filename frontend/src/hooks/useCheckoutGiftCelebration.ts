import { useEffect, type Dispatch, type SetStateAction } from 'react';

type UseCheckoutGiftCelebrationParams = {
  giftCelebrated: boolean;
  giftUnlocked: boolean;
  setGiftCelebrated: Dispatch<SetStateAction<boolean>>;
  setGiftCelebrationOpen?: Dispatch<SetStateAction<boolean>>;
};

/**
 * Non-blocking gift unlock celebration tracker for commercial checkout conversion.
 * Marks the unlocked state once without auto-opening a blocking modal over checkout.
 */
export const useCheckoutGiftCelebration = ({
  giftCelebrated,
  giftUnlocked,
  setGiftCelebrated,
  setGiftCelebrationOpen,
}: UseCheckoutGiftCelebrationParams) => {
  useEffect(() => {
    if (!giftUnlocked) return;
    setGiftCelebrationOpen?.(false);
    if (!giftCelebrated) {
      setGiftCelebrated(true);
    }
  }, [giftCelebrated, giftUnlocked, setGiftCelebrated, setGiftCelebrationOpen]);
};
