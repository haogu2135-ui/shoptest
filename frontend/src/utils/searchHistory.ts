import { dispatchDomEvent } from './domEvents';
import { reportNonBlockingError } from './nonBlockingError';
import { getLocalStorageItem, setLocalStorageItem } from './safeStorage';

export const SEARCH_HISTORY_KEY = 'shop-product-search-history';
export const SEARCH_HISTORY_UPDATED_EVENT = 'shop:search-history-updated';
export const MAX_SEARCH_HISTORY = 6;
export const MAX_SEARCH_LENGTH = 80;

export const normalizeSearchValue = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, MAX_SEARCH_LENGTH);

export const readSearchHistory = (): string[] => {
  try {
    const parsed = JSON.parse(getLocalStorageItem(SEARCH_HISTORY_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const history: string[] = [];
    parsed.forEach((value: unknown) => {
      if (history.length >= MAX_SEARCH_HISTORY) return;
      const normalized = normalizeSearchValue(String(value ?? ''));
      if (normalized && !history.some((item) => item.toLowerCase() === normalized.toLowerCase())) {
        history.push(normalized);
      }
    });
    return history;
  } catch (error) {
    reportNonBlockingError('searchHistory.readSearchHistory', error);
    return [];
  }
};

export const writeSearchHistory = (history: string[]): void => {
  const sanitized = history
    .map((term) => normalizeSearchValue(term))
    .filter(Boolean)
    .slice(0, MAX_SEARCH_HISTORY);
  setLocalStorageItem(SEARCH_HISTORY_KEY, JSON.stringify(sanitized));
  dispatchDomEvent(SEARCH_HISTORY_UPDATED_EVENT);
};

export const recordSearchHistoryTerm = (term: string): string[] => {
  const normalized = normalizeSearchValue(term);
  if (!normalized) return readSearchHistory();
  const next = [
    normalized,
    ...readSearchHistory().filter((item) => item.toLowerCase() !== normalized.toLowerCase()),
  ].slice(0, MAX_SEARCH_HISTORY);
  writeSearchHistory(next);
  return next;
};
