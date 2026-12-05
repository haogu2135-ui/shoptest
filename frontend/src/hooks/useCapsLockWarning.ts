import { useCallback, useState, type KeyboardEvent } from 'react';

/** Tracks CapsLock modifier state across password input keyboard and blur events. */
export const useCapsLockWarning = () => {
  const [capsLockOn, setCapsLockOn] = useState(false);

  const syncCapsLockState = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (typeof event.getModifierState === 'function') {
      setCapsLockOn(event.getModifierState('CapsLock'));
    }
  }, []);

  const clearCapsLockState = useCallback(() => {
    setCapsLockOn(false);
  }, []);

  return { capsLockOn, syncCapsLockState, clearCapsLockState };
};
