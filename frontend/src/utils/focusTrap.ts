/**
 * Commercial focus-trap helpers for modal/drawer dialogs (WAI-ARIA APG).
 */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export type GetFocusableElementsOptions = {
  /** Extra class names that should never receive trapped focus (e.g. mask buttons). */
  excludeClassNames?: string[];
};

export const getFocusableElements = (
  root: HTMLElement | null,
  options?: GetFocusableElementsOptions,
): HTMLElement[] => {
  if (!root) return [];
  const excluded = new Set(options?.excludeClassNames || []);
  const focusables: HTMLElement[] = [];
  const candidates = root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  for (let index = 0; index < candidates.length; index += 1) {
    const element = candidates[index];
    if (element.getAttribute('aria-hidden') === 'true') continue;
    if (element.hasAttribute('disabled')) continue;
    let isExcluded = false;
    for (let classIndex = 0; classIndex < element.classList.length; classIndex += 1) {
      const className = element.classList[classIndex];
      if (excluded.has(className)) {
        isExcluded = true;
        break;
      }
    }
    if (isExcluded) continue;
    if (typeof window !== 'undefined') {
      const style = window.getComputedStyle(element);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
    }
    focusables.push(element);
  }
  return focusables;
};

let activeScrollLocks = 0;
let savedBodyOverflow: string | null = null;
let savedBodyPaddingRight: string | null = null;

type ActiveFocusTrapEntry = {
  id: symbol;
};

const activeTrapStack: ActiveFocusTrapEntry[] = [];

const isTopFocusTrap = (entry: ActiveFocusTrapEntry): boolean =>
  activeTrapStack.length > 0 && activeTrapStack[activeTrapStack.length - 1] === entry;

export const hasActiveFocusTrap = (): boolean => activeTrapStack.length > 0;

export type ActivateFocusTrapOptions = {
  /** Panel/dialog root that owns the trap. */
  getPanel: () => HTMLElement | null;
  /** Optional preferred first-focus target inside the panel. */
  getInitialFocus?: () => HTMLElement | null;
  /** Optional fallback focus target when previouslyFocused is detached on close. */
  restoreFocusFallback?: () => HTMLElement | null;
  /** Called on Escape when enabled. */
  onEscape?: () => void;
  /** Whether Escape should close. Defaults to true when onEscape is provided. */
  escapeEnabled?: boolean;
  /** Class names excluded from focusable candidates. */
  excludeClassNames?: string[];
  /** Delay before initial focus so mounted content is ready. */
  initialFocusDelayMs?: number;
  /** Lock body scroll while active. Defaults to true. */
  lockBodyScroll?: boolean;
};

/**
 * Activates a focus trap while a dialog is open.
 * Returns a cleanup function that restores body scroll and prior focus.
 */
export const activateFocusTrap = (options: ActivateFocusTrapOptions): (() => void) => {
  if (typeof document === 'undefined') return () => undefined;

  const {
    getPanel,
    getInitialFocus,
    restoreFocusFallback,
    onEscape,
    escapeEnabled = Boolean(onEscape),
    excludeClassNames,
    initialFocusDelayMs = 0,
    lockBodyScroll = true,
  } = options;

  const { body } = document;
  let cleanedUp = false;
  const trapEntry: ActiveFocusTrapEntry = { id: Symbol('focus-trap') };
  activeTrapStack.push(trapEntry);

  if (lockBodyScroll) {
    if (activeScrollLocks === 0) {
      savedBodyOverflow = body.style.overflow;
      savedBodyPaddingRight = body.style.paddingRight;
      const scrollbarWidth = typeof window !== 'undefined' && document.documentElement
        ? Math.max(0, window.innerWidth - document.documentElement.clientWidth)
        : 0;
      if (scrollbarWidth > 0) {
        const computedPaddingRight = Number.parseFloat(window.getComputedStyle(body).paddingRight || '0') || 0;
        body.style.paddingRight = `${computedPaddingRight + scrollbarWidth}px`;
      }
      body.style.overflow = 'hidden';
    }
    activeScrollLocks += 1;
  }
  const previouslyFocused = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;

  const focusInitial = () => {
    if (cleanedUp || !isTopFocusTrap(trapEntry)) return;
    const panel = getPanel();
    if (!panel) return;
    const focusables = getFocusableElements(panel, { excludeClassNames });
    const preferred = getInitialFocus?.();
    let preferredIsFocusable = preferred === panel;
    if (preferred && !preferredIsFocusable) {
      for (const focusable of focusables) {
        if (focusable === preferred) {
          preferredIsFocusable = true;
          break;
        }
      }
    }
    const target = preferred && preferredIsFocusable
      ? preferred
      : focusables[0] || panel;
    target.focus();
  };

  const timerId = window.setTimeout(focusInitial, initialFocusDelayMs);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isTopFocusTrap(trapEntry)) return;
    if (event.key === 'Escape' && escapeEnabled) {
      event.preventDefault();
      onEscape?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const panel = getPanel();
    if (!panel) return;
    const focusables = getFocusableElements(panel, { excludeClassNames });
    if (!focusables.length) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !panel.contains(active)) {
        event.preventDefault();
        last.focus();
      }
      return;
    }
    if (!active || active === last || !panel.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  window.addEventListener('keydown', onKeyDown);

  return () => {
    if (cleanedUp) return;
    cleanedUp = true;
    const wasTop = isTopFocusTrap(trapEntry);
    const stackIndex = activeTrapStack.lastIndexOf(trapEntry);
    if (stackIndex >= 0) {
      activeTrapStack.splice(stackIndex, 1);
    }
    window.clearTimeout(timerId);
    if (lockBodyScroll) {
      activeScrollLocks = Math.max(0, activeScrollLocks - 1);
      if (activeScrollLocks === 0) {
        body.style.overflow = savedBodyOverflow ?? '';
        body.style.paddingRight = savedBodyPaddingRight ?? '';
        savedBodyOverflow = null;
        savedBodyPaddingRight = null;
      }
    }
    window.removeEventListener('keydown', onKeyDown);
    if (!wasTop) {
      return;
    }
    if (previouslyFocused?.isConnected && typeof previouslyFocused.focus === 'function') {
      previouslyFocused.focus();
      return;
    }
    const fallbackTarget = restoreFocusFallback?.() || document.getElementById('shop-main-content');
    if (fallbackTarget?.isConnected && typeof fallbackTarget.focus === 'function') {
      fallbackTarget.focus();
    }
  };
};
