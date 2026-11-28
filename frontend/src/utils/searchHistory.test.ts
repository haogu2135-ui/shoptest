import fs from 'fs';
import path from 'path';
import {
  MAX_SEARCH_HISTORY,
  readSearchHistory,
  recordSearchHistoryTerm,
  SEARCH_HISTORY_KEY,
  SEARCH_HISTORY_UPDATED_EVENT,
  writeSearchHistory,
} from './searchHistory';

describe('searchHistory utility & Wave 5 mobile UX contracts', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('records, deduplicates case-insensitively, caps, and emits sync events for search terms', () => {
    const onUpdated = jest.fn();
    window.addEventListener(SEARCH_HISTORY_UPDATED_EVENT, onUpdated);
    try {
      expect(readSearchHistory()).toEqual([]);

      recordSearchHistoryTerm('  cat litter  ');
      recordSearchHistoryTerm('dog leash');
      recordSearchHistoryTerm('CAT LITTER');

      expect(readSearchHistory()).toEqual(['CAT LITTER', 'dog leash']);
      expect(onUpdated).toHaveBeenCalledTimes(3);

      writeSearchHistory(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
      expect(readSearchHistory()).toHaveLength(MAX_SEARCH_HISTORY);
      expect(JSON.parse(window.localStorage.getItem(SEARCH_HISTORY_KEY) || '[]')).toHaveLength(MAX_SEARCH_HISTORY);
    } finally {
      window.removeEventListener(SEARCH_HISTORY_UPDATED_EVENT, onUpdated);
    }
  });

  it('preserves mobile popup scrim isolation, OOS disabled option styles, and register legal-link 44px touch targets', () => {
    const mobileAppCss = fs.readFileSync(path.resolve(__dirname, '../mobile-app.css'), 'utf8');
    const mobileContrastCss = fs.readFileSync(path.resolve(__dirname, '../styles/mobile-page-contrast.css'), 'utf8');
    const productDetailCss = fs.readFileSync(path.resolve(__dirname, '../pages/ProductDetail.css'), 'utf8');
    const productListCss = fs.readFileSync(path.resolve(__dirname, '../pages/ProductList.css'), 'utf8');

    expect(mobileAppCss).toContain('.shop-mobile-popup-layer:not(.shop-popconfirm)');
    expect(mobileContrastCss).toContain('.shop-mobile-popup-layer:not(.shop-popconfirm)');
    expect(mobileAppCss).toContain('.product-option-radio__option--disabled');
    expect(mobileAppCss).toContain('.register-page__legalNotice a');
    expect(productDetailCss).toMatch(/\.product-option-radio__option--disabled\s*\{[\s\S]*?border-style:\s*dashed;[\s\S]*?text-decoration:\s*line-through;/);
    expect(productListCss).toMatch(/@media \(max-width:\s*780px\)\s*\{\s*\.product-list__recentSearchTag\s*\{[\s\S]*?min-height:\s*44px;/);
  });
});
