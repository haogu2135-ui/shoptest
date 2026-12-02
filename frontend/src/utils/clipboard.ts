import { reportNonBlockingError } from './nonBlockingError';

const copyWithTextareaFallback = (text: string): boolean => {
  if (typeof document === 'undefined' || !document.body || typeof document.execCommand !== 'function') {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    if (typeof textarea.setSelectionRange === 'function') {
      textarea.setSelectionRange(0, text.length);
    }
    return Boolean(document.execCommand('copy'));
  } finally {
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
  }
};

export const copyTextWithFallback = async (text: string): Promise<boolean> => {
  const normalized = String(text ?? '');
  if (!normalized) return false;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(normalized);
      return true;
    }
  } catch (error: unknown) {
    reportNonBlockingError('clipboard.writeText', error);
  }

  try {
    return copyWithTextareaFallback(normalized);
  } catch (fallbackError: unknown) {
    reportNonBlockingError('clipboard.textareaFallback', fallbackError);
    return false;
  }
};
