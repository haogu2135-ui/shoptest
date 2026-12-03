import { useCallback, useEffect, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { copyTextWithFallback } from '../utils/clipboard';

type TransientCopyOptions = {
  key: string;
  value?: string | null;
  successMessage: string;
  errorMessage?: string;
};

/**
 * Provides clipboard copy with temporary copied-key feedback and accessible status announcement.
 */
export function useTransientCopy(resetDelayMs = 2000) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const copyValue = useCallback(
    async ({ key, value, successMessage, errorMessage }: TransientCopyOptions): Promise<boolean> => {
      const normalized = String(value ?? '').trim();
      if (!normalized) return false;

      const copied = await copyTextWithFallback(normalized);
      if (copied) {
        setCopiedKey(key);
        announceAccessibleMessage(successMessage, 'success');
        if (typeof window !== 'undefined') {
          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
          }
          timerRef.current = window.setTimeout(() => {
            setCopiedKey((current) => (current === key ? null : current));
            timerRef.current = null;
          }, resetDelayMs);
        }
        return true;
      }

      if (errorMessage) {
        announceAccessibleMessage(errorMessage, 'error');
      }
      return false;
    },
    [resetDelayMs],
  );

  return { copiedKey, copyValue };
}
