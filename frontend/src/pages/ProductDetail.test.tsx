import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { cartApi, couponApi, loyaltyApi, petProfileApi, productApi, questionApi, reviewApi, wishlistApi } from '../api';
import * as accessibleMessageModule from '../utils/accessibleMessage';
import * as guestCartModule from '../utils/guestCart';
import {
  getLocalStorageItem,
  getSessionStorageItem,
  hasStoredValue,
  removeLocalStorageItem,
  removeSessionStorageItem,
  setLocalStorageItem,
  setSessionStorageItem,
} from '../utils/safeStorage';
import { loadProductViewPreferences } from '../utils/productViewPreferences';
import { addAppScrollListener } from '../utils/nativeScroll';
import { hasActiveStockAlert, loadActiveStockAlertIds, subscribeStockAlert, unsubscribeStockAlert } from '../utils/stockAlerts';
import ProductDetail from './ProductDetail';
import { ProductDetailRecentlyViewed } from './productDetailRecentlyViewed';
import {
  PRODUCT_RECOMMENDATIONS_CACHE_MAX_ENTRIES,
  cacheProductRecommendations,
  clearProductDetailSessionCaches,
  getCachedProductRecommendations,
  normalizeProductImages,
} from './productDetailHelpers';
import { clearPetProfilesCache } from '../hooks/usePetProfiles';
import { addCompareProduct, isProductCompared, removeCompareProduct } from '../utils/productCompare';

const readProductDetailSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'ProductDetail.tsx'), 'utf8') as string;
const readProductDetailHelpersSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'productDetailHelpers.tsx'), 'utf8') as string;
const readProductDetailNonCriticalSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useProductDetailNonCriticalContent.ts'), 'utf8') as string;
const readProductDetailPurchaseActionSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useProductDetailPurchaseActions.ts'), 'utf8') as string;
const readProductDetailEngagementSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useProductDetailEngagementActions.ts'), 'utf8') as string;
const readProductDetailCommunitySource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useProductDetailCommunityActions.ts'), 'utf8') as string;
const readProductDetailRecommendationSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../hooks/useProductDetailRecommendationActions.ts'), 'utf8') as string;
const readProductDetailRecommendationsPanelSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'productDetailRecommendations.tsx'), 'utf8') as string;
const readProductDetailGallerySource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'productDetailGallery.tsx'), 'utf8') as string;
const readProductDetailSummarySource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'productDetailSummary.tsx'), 'utf8') as string;
const readProductDetailBuyBarSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'productDetailBuyBar.tsx'), 'utf8') as string;
const readProductDetailContentSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'productDetailContent.tsx'), 'utf8') as string;
const readProductDetailShellSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'productDetailShell.tsx'), 'utf8') as string;
const readProductDetailPurchaseSurface = () => `${readProductDetailSource()}\n${readProductDetailShellSource()}\n${readProductDetailSummarySource()}`;
const readProductDetailCss = () => require('fs').readFileSync(require('path').resolve(__dirname, 'ProductDetail.css'), 'utf8') as string;
const readNativeScrollSource = () => require('fs').readFileSync(require('path').resolve(__dirname, '../utils/nativeScroll.ts'), 'utf8') as string;

let mockSuspendLazySubcomponents = false;
const mockLazySubcomponentSuspender = new Promise(() => undefined);

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  cartApi: { addItem: jest.fn(), getItems: jest.fn() },
  couponApi: {
    claim: jest.fn(),
    getByUser: jest.fn(),
    getPublic: jest.fn(),
  },
  loyaltyApi: {
    getMyLoyalty: jest.fn(() => Promise.resolve({ data: { tierMultiplier: 1 } })),
  },
  petProfileApi: {
    getMine: jest.fn(() => Promise.resolve({ data: [] })),
  },
  productApi: {
    getById: jest.fn(),
    getByIds: jest.fn(() => Promise.resolve({ data: [] })),
    getBoughtTogether: jest.fn(() => Promise.resolve({ data: { productId: 101, items: [] } })),
    getRecommendations: jest.fn(),
  },
  questionApi: {
    ask: jest.fn(),
    getByProduct: jest.fn(),
    toggleHelpful: jest.fn(),
  },
  reviewApi: {
    create: jest.fn(),
    getAll: jest.fn(),
    getReviewableOrders: jest.fn(),
    getSummary: jest.fn(),
    toggleHelpful: jest.fn(),
  },
  wishlistApi: {
    check: jest.fn(),
    toggle: jest.fn(),
  },
}));

jest.mock('../components/ProductRichDetail', () => {
  const React = require('react');
  const actual = jest.requireActual('../components/ProductRichDetail');
  return {
    __esModule: true,
    ...actual,
    default: (props: unknown) => {
      if (mockSuspendLazySubcomponents) throw mockLazySubcomponentSuspender;
      return React.createElement(actual.default, props);
    },
  };
});

jest.mock('../components/ProductReview', () => {
  const React = require('react');
  const actual = jest.requireActual('../components/ProductReview');
  return {
    __esModule: true,
    ...actual,
    ProductReview: (props: unknown) => {
      if (mockSuspendLazySubcomponents) throw mockLazySubcomponentSuspender;
      return React.createElement(actual.ProductReview, props);
    },
  };
});

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === 'common.loading') return 'Loading...';
      if (key === 'pages.productDetail.freeShippingOver') return `Free shipping over ${params?.amount}`;
      if (key === 'pages.productDetail.fbtPartialWarning') {
        return `Added ${params?.added} of ${params?.total} items. Skipped: ${params?.skipped}`;
      }
      if (key === 'pages.productDetail.fbtFreeShippingRemaining') {
        return `Add ${params?.amount} more to unlock free shipping`;
      }
      if (key === 'pages.productDetail.fbtVariantSelected') {
        return `Selected: ${params?.variant}`;
      }
      if (key === 'pages.productDetail.loyaltyEarnEstimate') {
        return `Earn ~${params?.points} Paw Points on this item`;
      }
      if (key === 'pages.productDetail.loyaltyEarnSignInHint') {
        return `Sign in to earn ~${params?.points} Paw Points`;
      }
      if (key === 'pages.productDetail.petAutoFitTitle') {
        return `Recommended for ${params?.pet}`;
      }
      if (key === 'pages.productDetail.petAutoFitHint') {
        return `Based on ${params?.pet} (${params?.weight} kg): recommended size ${params?.size}`;
      }
      if (key === 'pages.productDetail.petAutoFitApplySize') {
        return `Select size ${params?.size}`;
      }
      if (key === 'pages.productDetail.petSwitcherLabel') {
        return 'Check fit for another pet';
      }
      if (key === 'pages.productDetail.qaFilterAll') {
        return `All (${params?.count})`;
      }
      if (key === 'pages.productDetail.qaFilterAnswered') {
        return `Answered (${params?.count})`;
      }
      if (key === 'pages.productDetail.qaStartersLabel') {
        return 'Quick question starters';
      }
      if (key === 'pages.productDetail.qaStarterSizing') {
        return "Which size fits my pet's weight and measurements?";
      }
      if (key === 'pages.productDetail.qaStarterMaterials') {
        return 'What materials or ingredients are used, and is it pet-safe?';
      }
      if (key === 'pages.productDetail.qaStarterDelivery') {
        return 'How fast does it ship and how is it packaged?';
      }
      return key;
    },
  }),
}));

let mockMarketCurrency: 'USD' | 'MXN' | 'EUR' | 'GBP' | 'CAD' = 'USD';

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    currency: mockMarketCurrency,
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
    market: { freeShippingThreshold: 49, locale: 'en-US' },
    setCurrency: jest.fn(),
  }),
}));

jest.mock('../utils/safeStorage', () => {
  const sessionStore = new Map<string, string>();
  return {
    getLocalStorageItem: jest.fn(() => null),
    setLocalStorageItem: jest.fn(() => true),
    removeLocalStorageItem: jest.fn(() => true),
    hasStoredValue: jest.fn(() => false),
    getSessionStorageItem: jest.fn((key: string) => sessionStore.get(key) || null),
    setSessionStorageItem: jest.fn((key: string, value: string) => {
      sessionStore.set(key, value);
      return true;
    }),
    removeSessionStorageItem: jest.fn((key: string) => {
      sessionStore.delete(key);
      return true;
    }),
    __mockSessionStore: sessionStore,
  };
});

jest.mock('../utils/productCatalogSnapshot', () => ({
  loadFallbackProductCatalog: jest.fn(() => []),
  loadProductCatalogSnapshot: jest.fn(() => null),
}));

jest.mock('../utils/productViewPreferences', () => ({
  loadProductViewPreferences: jest.fn(() => ({
    categories: {},
    brands: {},
    tags: {},
    recent: [],
    recentEntries: [],
  })),
  recordProductView: jest.fn(),
}));

jest.mock('../utils/stockAlerts', () => ({
  STOCK_ALERTS_UPDATED_EVENT: 'shop:stock-alerts-updated',
  addStockAlert: jest.fn(),
  hasActiveStockAlert: jest.fn(() => false),
  hasStockAlert: jest.fn(() => false),
  loadActiveStockAlertIds: jest.fn(() => Promise.resolve(new Set<number>())),
  removeStockAlert: jest.fn(),
  subscribeStockAlert: jest.fn(() => Promise.resolve({ status: 'added', count: 1 })),
  unsubscribeStockAlert: jest.fn(() => Promise.resolve({ removed: true, count: 0 })),
}));

jest.mock('../utils/productCompare', () => ({
  addCompareProduct: jest.fn(),
  isProductCompared: jest.fn(() => false),
  removeCompareProduct: jest.fn(() => []),
  MAX_COMPARE_ITEMS: 4,
}));

jest.mock('../utils/nativeBack', () => ({
  useNativeBackHandler: jest.fn(),
}));

jest.mock('../utils/nativeScroll', () => ({
  addAppScrollListener: jest.fn(() => jest.fn()),
}));

jest.mock('../utils/nonBlockingError', () => ({
  reportNonBlockingError: jest.fn(),
}));

const renderProductDetail = () => render(
  <MemoryRouter initialEntries={['/products/101']}>
    <Routes>
      <Route path="/products/:id" element={<ProductDetail />} />
    </Routes>
  </MemoryRouter>,
);

const loadedProduct = {
  id: 101,
  name: 'Smart feeder bowl',
  description: 'Automatic feeder',
  price: 24,
  effectivePrice: 24,
  stock: 8,
  categoryId: 3,
  imageUrl: 'https://cdn.example.com/main.jpg',
  images: [
    'https://cdn.example.com/main.jpg',
    'https://cdn.example.com/side.jpg',
    'https://cdn.example.com/detail.jpg',
  ],
  specifications: {},
  variants: [],
  optionGroups: [],
};

type TestTouchPoint = Pick<Touch, 'clientX' | 'clientY'>;

const createTouchList = (points: TestTouchPoint[]) => {
  const touchList = {
    length: points.length,
    item: (index: number) => points[index] || null,
    [Symbol.iterator]: function* iterator() {
      yield* points;
    },
  } as {
    length: number;
    item: (index: number) => TestTouchPoint | null;
    [Symbol.iterator]: () => Generator<TestTouchPoint, void, unknown>;
  } & Record<number, TestTouchPoint>;
  points.forEach((point, index) => {
    touchList[index] = point;
  });
  return touchList;
};

const createNativeTouchMove = (points: Array<Pick<Touch, 'clientX' | 'clientY'>>) => {
  const event = new Event('touchmove', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'touches', {
    configurable: true,
    value: createTouchList(points) as unknown as TouchList,
  });
  return event;
};

describe('ProductDetail mobile buybar layout contract', () => {
  it('keeps the mobile purchase bar fixed and reachable in the first viewport', () => {
    const source = readProductDetailPurchaseSurface();
    const page = readProductDetailSource();
    const css = readProductDetailCss();
    const fixStart = css.lastIndexOf('Mobile fixed purchase bar closure');
    const fixCss = css.slice(fixStart);

    expect(readProductDetailShellSource()).toContain('<ProductDetailSummary');
    expect(source.indexOf('className="product-price-panel"')).toBeGreaterThan(-1);
    expect(source.indexOf('<ProductDetailMobileBuyBar')).toBeGreaterThan(source.indexOf('className="product-price-panel"'));
    expect(readProductDetailSummarySource()).toContain("from './productDetailBuyBar'");
    expect(fixStart).toBeGreaterThan(css.indexOf('APP/WebView product detail closure'));
    expect(fixCss).toContain('@media (max-width: 780px)');
    expect(fixCss).toMatch(/\.product-detail-page,[\s\S]*?padding-bottom:\s*calc\(128px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;/);
    expect(fixCss).toMatch(/\.product-detail-page \.product-summary-card \.product-mobile-buybar,[\s\S]*?position:\s*fixed\s*!important;[\s\S]*?bottom:\s*max\(8px,\s*env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;[\s\S]*?z-index:\s*7600\s*!important;/);
    expect(fixCss).toMatch(/max-width:\s*calc\(100vw - 16px - env\(safe-area-inset-left,\s*0px\) - env\(safe-area-inset-right,\s*0px\)\)\s*!important;/);
  });

  it('allows mobile price badges to wrap without splitting money tokens', () => {
    const css = readProductDetailCss();
    const fixStart = css.lastIndexOf('Mobile price-line closure');
    const fixCss = css.slice(fixStart);

    expect(fixStart).toBeGreaterThan(css.indexOf('Final mobile atomic-text pass'));
    expect(fixCss).toContain('@media (max-width: 780px)');
    expect(fixCss).toMatch(/\.product-detail-page \.product-summary-card \.product-price-line[\s\S]*?flex-wrap:\s*wrap\s*!important;[\s\S]*?overflow:\s*visible\s*!important;[\s\S]*?white-space:\s*normal\s*!important;/);
    expect(fixCss).toMatch(/\.product-detail-page \.product-summary-card \.product-price-line__current[\s\S]*?flex:\s*0 0 auto\s*!important;[\s\S]*?white-space:\s*nowrap\s*!important;/);
    expect(fixCss).toMatch(/\.product-detail-page \.product-summary-card \.product-price-line__discount\.ant-tag[\s\S]*?display:\s*inline-flex\s*!important;/);
  });

  it('announces active limited-time countdown changes without making static promo copy live', () => {
    const page = readProductDetailSource();
    const summary = readProductDetailSummarySource();

    expect(page).toContain('const limitedTimePromoActive = limitedTimeRemaining > 0;');
    expect(page).toContain('formatLimitedTimeCountdown(milliseconds, t)');
    expect(readProductDetailHelpersSource()).toContain("t('pages.productDetail.limitedTimeDays', { count: days })");
    expect(page).not.toContain('`${days}d ${time}`');
    expect(readProductDetailHelpersSource()).not.toContain('`${days}d ${time}`');
    expect(summary).toMatch(/className="product-mobile-promo"[\s\S]*?role=\{limitedTimePromoActive \? 'status' : undefined\}[\s\S]*?aria-live=\{limitedTimePromoActive \? 'polite' : undefined\}[\s\S]*?aria-atomic=\{limitedTimePromoActive \? 'true' : undefined\}/);
    expect(summary).toMatch(/<span>\{limitedTimePromoActive \? t\('pages\.productDetail\.limitedTimeCountdown'\) : productFreeShippingText\}<\/span>/);
    expect(summary).toMatch(/<strong>\{limitedTimePromoActive \? formatCountdown\(limitedTimeRemaining\) : t\('pages\.productDetail\.authentic'\)\}<\/strong>/);
  });

  it('keeps the final mobile purchase rail focused on cart and buy actions', () => {
    const css = readProductDetailCss();
    const fixStart = css.lastIndexOf('Mobile purchase action closure');
    const fixEnd = css.indexOf('/* Mobile fixed purchase bar closure', fixStart);
    const fixCss = css.slice(fixStart, fixEnd);

    expect(fixStart).toBeGreaterThan(css.lastIndexOf('Mobile price-line closure'));
    expect(fixCss).toContain('@media (max-width: 780px)');
    expect(fixCss).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;/);
    expect(fixCss).toMatch(/grid-template-areas:[\s\S]*?"meta meta"[\s\S]*?"cart buy"\s*!important;/);
    expect(fixCss).toMatch(/\.product-detail-page \.product-summary-card \.product-mobile-buybar__tool--home,[\s\S]*?\.product-detail-page \.product-summary-card \.product-mobile-buybar__tool--favorite,[\s\S]*?\.product-detail-page \.product-summary-card \.product-mobile-buybar__tool--compare[\s\S]*?display:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.product-detail-page \.product-summary-card \.product-mobile-buybar__cart,[\s\S]*?\.product-detail-page \.product-summary-card \.product-mobile-buybar__buy[\s\S]*?min-height:\s*48px\s*!important;/);
  });

  it('keeps mobile Web buybar final authority above older three-tool grid rules', () => {
    const css = readProductDetailCss();
    const finalStart = css.lastIndexOf('UI audit 2026-06-09: final mobile buybar authority');
    const finalCss = css.slice(finalStart);

    expect(finalStart).toBeGreaterThan(css.lastIndexOf('Mobile fixed purchase bar closure'));
    expect(finalCss).toMatch(/body:not\(\.shop-mobile-app\) \.product-detail-page \.product-summary-card \.product-mobile-buybar,[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\) minmax\(0,\s*1fr\)\s*!important;/);
    expect(finalCss).toMatch(/grid-template-areas:[\s\S]*?"meta meta"[\s\S]*?"cart buy"\s*!important;/);
    expect(finalCss).toMatch(/body:not\(\.shop-mobile-app\) \.product-detail-page \.product-summary-card \.product-mobile-buybar__tool--home,[\s\S]*?product-mobile-buybar__tool--favorite,[\s\S]*?product-mobile-buybar__tool--compare[\s\S]*?display:\s*none\s*!important;/);
    expect(finalCss).toMatch(/product-mobile-buybar__cart[\s\S]*?grid-area:\s*cart\s*!important;/);
    expect(finalCss).toMatch(/product-mobile-buybar__buy[\s\S]*?grid-area:\s*buy\s*!important;/);
    expect(finalCss).toMatch(/product-mobile-buybar__cart,[\s\S]*?product-mobile-buybar__buy[\s\S]*?min-height:\s*52px\s*!important;/);
  });

  it('keeps mobile buybar labels and icons tied to the CTA contrast color', () => {
    const css = readProductDetailCss();
    const finalCss = css.slice(css.lastIndexOf('UI audit 2026-06-09: final mobile buybar authority'));

    expect(finalCss).toContain('.product-mobile-buybar__cart :where(.ant-btn-icon, .anticon, .shop-button__label, svg, svg *)');
    expect(finalCss).toContain('.product-mobile-buybar__buy :where(.ant-btn-icon, .anticon, .shop-button__label, svg, svg *)');
    expect(finalCss).toContain('color: inherit !important;');
    expect(finalCss).toContain('-webkit-text-fill-color: currentColor !important;');
    expect(finalCss).toContain('fill: currentColor !important;');
  });

  it('keeps short landscape purchase actions compact and free of secondary dock meta', () => {
    const css = readProductDetailCss();
    const landscapeStart = css.lastIndexOf('A-23: short landscape cannot afford');
    const landscapeCss = css.slice(landscapeStart);

    expect(landscapeStart).toBeGreaterThan(css.lastIndexOf('UI audit 2026-06-09: final mobile buybar authority'));
    expect(landscapeCss).toContain('@media (max-width: 900px) and (max-height: 430px)');
    expect(landscapeCss).toMatch(/\.product-detail-page \.product-summary-card \.product-mobile-buybar,[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\) minmax\(0,\s*1fr\)\s*!important;[\s\S]*?grid-template-areas:\s*"cart buy"\s*!important;[\s\S]*?height:\s*calc\(62px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;/);
    expect(landscapeCss).toMatch(/\.product-detail-page \.product-summary-card \.product-mobile-buybar__meta,[\s\S]*?display:\s*none\s*!important;/);
  });

  it('disables purchase actions while required options are missing or unavailable', () => {
    const page = readProductDetailSource();
    const summary = readProductDetailSummarySource();

    expect(page).toContain('deriveProductDetailActionBlockState({');
    expect(page).toContain('addToCartBlocked,');
    expect(page).toContain('mobileAddToCartBlocked,');
    expect(page).toContain('buyNowBlocked,');
    const helpers = readProductDetailHelpersSource();
    expect(helpers).toContain('export const deriveProductDetailActionBlockState');
    expect(helpers).toContain('const addToCartBlocked = params.isOutOfStock');
    expect(helpers).toContain('const mobileAddToCartBlocked = !params.isOutOfStock');
    expect(helpers).toContain('const buyNowBlocked = params.isOutOfStock');
    const buyBar = readProductDetailBuyBarSource();
    expect(summary).toContain('<ProductDetailMobileBuyBar');
    expect(summary).toContain("from './productDetailBuyBar'");
    expect(buyBar).toMatch(/className="product-mobile-buybar__cart"[\s\S]*?onClick=\{isOutOfStock \? handleStockAlert : handleAddToCart\}[\s\S]*?disabled=\{mobileAddToCartBlocked\}/);
    expect(buyBar).toMatch(/className="product-mobile-buybar__buy"[\s\S]*?onClick={handleBuyNow}[\s\S]*?disabled={buyNowBlocked}/);
    expect(summary).toMatch(/onClick={handleAddToCart}[\s\S]*?disabled={addToCartBlocked}/);
    expect(summary).toMatch(/aria-label={buyNowBlockedReason}[\s\S]*?onClick={handleBuyNow}[\s\S]*?disabled={buyNowBlocked}[\s\S]*?ghost/);
  });

  it('keeps localized buybar status copy as a wrapping flex item', () => {
    const buyBar = readProductDetailBuyBarSource();
    const css = readProductDetailCss();
    const fixCss = css.slice(css.lastIndexOf('Mobile buybar status copy'));

    expect(buyBar).toContain('className="product-mobile-buybar__statusText"');
    expect(fixCss).toMatch(/\.product-mobile-buybar__statusText[\s\S]*?display:\s*block\s*!important;[\s\S]*?flex:\s*1 1 auto\s*!important;[\s\S]*?word-break:\s*normal\s*!important;/);
    expect(fixCss).toMatch(/\.product-mobile-buybar__meta[\s\S]*?grid-column:\s*1 \/ -1\s*!important;/);
  });

  it('uses centralized size option semantics instead of hardcoded product-detail keywords', () => {
    const source = readProductDetailPurchaseSurface();

    expect(source).toContain('isSizeOptionName(group.name)');
    expect(source).not.toContain("group.name.toLowerCase().includes('size')");
    expect(source).not.toContain("group.name.includes('尺码')");
    ['耗材', '配件', '滤芯', '清洁', '刷', '垫'].forEach((keyword) => {
      expect(source).not.toContain(keyword);
    });
  });

  it('keeps product detail tabs separated instead of rendering as one concatenated label string', () => {
    const source = `${readProductDetailSource()}\n${readProductDetailContentSource()}`;
    const css = readProductDetailCss();
    const fixStart = css.lastIndexOf('F2712: keep product detail tabs visually separated');
    const fixCss = css.slice(fixStart);

    expect(source).toContain('className="product-detail-tabs"');
    expect(source).toContain('product-detail-tabs__nav');
    expect(source).toContain('role="tablist"');
    expect(source).not.toMatch(/<Tabs\b/);
    expect(fixStart).toBeGreaterThan(css.lastIndexOf('Android UI closure: product detail buybar, tabs and compact labels.'));
    expect(fixCss).toMatch(/\.product-detail-tabs \.product-detail-tabs__ink[\s\S]*?display:\s*none;/);
    expect(fixCss).toMatch(/\.product-detail-tabs \.product-detail-tabs__nav[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)\s*!important;[\s\S]*?gap:\s*6px\s*!important;/);
    expect(fixCss).toMatch(/\.product-detail-tabs \.product-detail-tabs__tabLabel[\s\S]*?border:\s*1px solid #d8e5dc\s*!important;[\s\S]*?border-radius:\s*8px\s*!important;[\s\S]*?white-space:\s*normal\s*!important;/);
    expect(fixCss).toMatch(/\.product-detail-tabs \.product-detail-tabs__tab--active \.product-detail-tabs__tabLabel[\s\S]*?border-color:\s*#124734\s*!important;[\s\S]*?box-shadow:\s*0 0 0 2px rgba\(18,\s*71,\s*52,\s*0\.14\)\s*!important;/);
  });

  
  it('keeps product detail conversion low-stock urgency wired', () => {
    const source = readProductDetailSource();
    const surface = readProductDetailPurchaseSurface();
    expect(source).toContain("import { conversionConfig, getDeliveryPromise } from '../utils/conversionConfig'");
    expect(source).toContain('deriveProductDetailSelectionState({');
    expect(source).toContain('lowStockCount,');
    expect(source).toContain('isLowStock,');
    expect(source).toContain('resolveProductDetailLowStockUrgencyLabel({');
    expect(surface).toContain("t('pages.productDetail.lowStockUrgencyText'");
    expect(source).toContain('shouldShowProductDetailDecisionChecklist({');
    const helpers = readProductDetailHelpersSource();
    expect(helpers).toContain("params.t('pages.productDetail.lowStockUrgency'");
    expect(helpers).toContain('export const resolveProductDetailLowStockUrgencyLabel');
    expect(helpers).toContain('export const shouldShowProductDetailDecisionChecklist');
    expect(helpers).toContain('params.isOutOfStock');
    expect(helpers).toContain('params.isLowStock');
    expect(helpers).toContain('getLowStockCount(params.selectedStock, params.quantity)');
    expect(helpers).toContain('const isLowStock = !isOutOfStock && lowStockCount !== null && lowStockCount > 0;');
    expect(helpers).toContain("params.t('pages.productDetail.decisionStockLowTitle')");
    expect(surface).toContain('product-detail__lowStockAlert');
  });

  it('keeps non-critical content scroll warmup fallback cleanup-bound', () => {
    const source = readProductDetailSource();
    const nativeScrollSource = readNativeScrollSource();
    const warmupStart = source.indexOf('let fallbackTimer: number | null = null;');
    const warmupEffect = source.slice(warmupStart, source.indexOf('}, [authSessionVersion, cancelNonCriticalContent, id, language, reloadToken, warmNonCriticalContent]);', warmupStart));

    expect(nativeScrollSource).toContain("window.addEventListener('scroll', listener, options);");
    expect(nativeScrollSource).toContain("window.removeEventListener('scroll', listener, options);");
    expect(nativeScrollSource).toContain('nativeHosts.forEach((host) => host.removeEventListener');
    expect(warmupStart).toBeGreaterThan(-1);
    expect(warmupEffect).toContain('const warmNonCritical = () => {');
    expect(warmupEffect).toContain('fallbackTimer = window.setTimeout(warmNonCritical, 1800);');
    expect(warmupEffect).toContain('warmNonCriticalContent(nonCriticalRequestSeq);');
    expect(warmupEffect).toContain('const scrollWarmupCleanup = addAppScrollListener(scrollWarmup, { passive: true });');
    expect(warmupEffect).toContain("removeScrollWarmup = typeof scrollWarmupCleanup === 'function'");
    expect(warmupEffect).toContain('detachScrollWarmup();');
    expect(warmupEffect).toContain('if (fallbackTimer !== null)');
    expect(warmupEffect).toContain('window.clearTimeout(fallbackTimer);');
  });

  it('distinguishes product load failures from not-found empty state', () => {
    const source = readProductDetailSource();
    expect(source).toContain("const [loadError, setLoadError] = useState<string | null>(null);");
    expect(source).toContain('const [reloadToken, setReloadToken] = useState(0);');
    expect(source).toContain("const status = getApiErrorStatus(error);");
    expect(source).toContain("if (status === 404)");
    expect(source).toContain("productDetailLocalizationRef.current");
    expect(source).toContain("setLoadError(getApiErrorMessage(error, latestT('pages.productDetail.loadFailed'), latestLanguage));");
    expect(readProductDetailShellSource()).toContain("title={t('pages.productDetail.loadFailed')}");
    expect(readProductDetailShellSource()).toContain('data-product-detail-load-recovery');
    expect(source).toContain("setReloadToken((value) => value + 1)");
    expect(source).toContain("navigate('/coupons')");
    expect(source).toContain("navigate('/pet-finder')");
    expect(source).toContain("shop:open-support");
    expect(source).toContain('cancelNonCriticalContent, id, language, reloadToken, warmNonCriticalContent');
  });

it('keeps main product fetch cleanup-bound', () => {
    const source = readProductDetailSource();
    const effectStart = source.indexOf('useEffect(() => {\n    let disposed = false;\n    const abortController = new AbortController();');
    const fetchStart = source.indexOf('const fetchProduct = async () => {', effectStart);
    const fetchSource = source.slice(fetchStart, source.indexOf('fetchProduct();', fetchStart));
    const effectSource = source.slice(effectStart, source.indexOf('useEffect(() => {', effectStart + 1));

    expect(effectStart).toBeGreaterThan(-1);
    expect(fetchStart).toBeGreaterThan(effectStart);
    expect(fetchSource).toMatch(/const res = await productApi\.getById\(Number\(id\), \{ signal: abortController\.signal \}\);\s*if \(disposed \|\| abortController\.signal\.aborted\) return;\s*setProduct/);
    expect(fetchSource).toMatch(/catch \(error\) \{\s*if \(disposed \|\| abortController\.signal\.aborted\) return;\s*reportNonBlockingError\('ProductDetail\.fetchProduct', error\);/);
    expect(fetchSource).toMatch(/finally \{\s*if \(disposed \|\| abortController\.signal\.aborted\) return;\s*setLoading\(false\);/);
    expect(effectSource).toContain('disposed = true;');
  });

  it('keeps engagement and community actions modularized outside the page shell', () => {
    const source = readProductDetailSource();
    const helpers = readProductDetailHelpersSource();
    const engagement = readProductDetailEngagementSource();
    const community = readProductDetailCommunitySource();

    expect(source).toContain('useProductDetailEngagementActions({');
    expect(source).toContain('useProductDetailCommunityActions({');
    expect(source).toContain('findSelectedProductVariant');
    expect(source).toContain('buildSelectedSpecsPayload');
    expect(source).not.toContain('const handleFavorite = async () => {');
    expect(source).not.toContain('const handleAskQuestion = async () => {');
    expect(helpers).toContain('export const findSelectedProductVariant');
    expect(helpers).toContain('export const buildSelectedSpecsPayload');
    expect(engagement).toContain('export const useProductDetailEngagementActions');
    expect(engagement).toContain('const handleFavorite = async () => {');
    expect(engagement).toContain('const handleCompare = () => {');
    expect(community).toContain('export const useProductDetailCommunityActions');
    expect(community).toContain('const handleAddReview = async (orderId: number, rating: number, comment: string, imageUrls: string[] = [], options?: ApiRequestOptions) => {');
    expect(community).toContain('const handleAskQuestion = async () => {');
  });

  it('keeps product detail action feedback scoped to the active page lifecycle', () => {
    const source = readProductDetailSource();
    const purchase = readProductDetailPurchaseActionSource();
    const engagement = readProductDetailEngagementSource();
    const recommendation = readProductDetailRecommendationSource();

    expect(source).toContain('scopeKey: id');
    expect(purchase).toContain('const purchaseRequestSeqRef = useRef(0);');
    expect(purchase).toContain('purchaseReadAbortRef.current?.abort();');
    expect(purchase).toContain('cartApi.getItems(0, { signal: abortController.signal });');
    expect(purchase).toContain('if (!isCurrentRequest()) return;');
    expect(engagement).toContain('const scopeSeqRef = useRef(0);');
    expect(engagement).toContain('if (!mountedRef.current || scopeSeqRef.current !== scopeSeq) return;');
    expect(recommendation).toContain('const scopeSeqRef = useRef(0);');
    expect(recommendation).toContain('const recommendationAbortControllersRef = useRef<Map<number, AbortController>>(new Map());');
    expect(recommendation).toContain('cartApi.addItem(0, recommendationId, 1, undefined, {');
    expect(recommendation).toContain('const abortControllers = recommendationAbortControllersRef.current;');
    expect(recommendation).toContain('abortControllers.forEach((controller) => controller.abort());');
    expect(recommendation).toContain('scopeKey?: string;');
    expect(recommendation).toContain('if (mountedRef.current && scopeSeqRef.current === scopeSeq) setRecommendationAddingId(null);');
  });

  it('guards non-critical product detail requests against stale responses', () => {
    const source = readProductDetailSource();
    const hookSource = readProductDetailNonCriticalSource();
    const reviewsStart = hookSource.indexOf('const fetchReviews = useCallback(async (requestSeq: number');
    const warmupStart = hookSource.indexOf('const warmNonCriticalContent = useCallback((requestSeq: number) => {');
    const effectStart = source.indexOf('const nonCriticalRequestSeq = nonCriticalRequestSeqRef.current + 1;');
    const nonCriticalSource = hookSource.slice(reviewsStart, warmupStart);
    const warmupSource = hookSource.slice(warmupStart);
    const effectSource = source.slice(effectStart, source.indexOf('useEffect(() => {', effectStart + 1));

    expect(source).toContain('useProductDetailNonCriticalContent({');
    expect(hookSource).toContain('const nonCriticalRequestSeqRef = useRef(0);');
    expect(hookSource).toContain('const isCurrentNonCriticalRequest = useCallback((requestSeq: number, signal?: AbortSignal) => (');
    expect(reviewsStart).toBeGreaterThan(-1);
    expect(warmupStart).toBeGreaterThan(reviewsStart);
    expect(effectStart).toBeGreaterThan(-1);
    expect(nonCriticalSource).toContain('if (!isCurrentNonCriticalRequest(requestSeq, signal)) return;');
    expect(nonCriticalSource).toContain('setReviews(res.data.reviews || []);');
    expect(nonCriticalSource).toContain('setRecommendations(cached);');
    expect(nonCriticalSource).toContain('setQuestions(answeredQuestions);');
    expect(nonCriticalSource).toContain('setReviewableOrders(ordersRes.data || []);');
    expect(warmupSource).toContain('fetchReviews(requestSeq, abortController.signal);');
    expect(warmupSource).toContain('fetchQuestions(requestSeq, abortController.signal);');
    expect(warmupSource).toContain('fetchRecommendations(requestSeq, abortController.signal);');
    expect(warmupSource).toContain('fetchReviewableOrders(requestSeq, abortController.signal);');
    expect(effectSource).toContain('nonCriticalRequestSeqRef.current = nonCriticalRequestSeq;');
    expect(effectSource).toContain('warmNonCriticalContent(nonCriticalRequestSeq)');
    expect(effectSource).toContain('cancelNonCriticalContent();');
  });
});

describe('ProductDetail loading state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearProductDetailSessionCaches();
    clearPetProfilesCache();
    const sessionStore = (jest.requireMock('../utils/safeStorage') as { __mockSessionStore: Map<string, string> }).__mockSessionStore;
    sessionStore.clear();
    (getSessionStorageItem as jest.Mock).mockImplementation((key: string) => sessionStore.get(key) || null);
    (setSessionStorageItem as jest.Mock).mockImplementation((key: string, value: string) => {
      sessionStore.set(key, value);
      return true;
    });
    (removeSessionStorageItem as jest.Mock).mockImplementation((key: string) => {
      sessionStore.delete(key);
      return true;
    });
    mockSuspendLazySubcomponents = false;
    window.requestAnimationFrame = window.requestAnimationFrame || ((callback: FrameRequestCallback) => window.setTimeout(callback, 0));
    window.cancelAnimationFrame = window.cancelAnimationFrame || ((handle: number) => window.clearTimeout(handle));
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: jest.fn(),
    });
    (productApi.getById as jest.Mock).mockReturnValue(new Promise(() => undefined));
    (productApi.getBoughtTogether as jest.Mock).mockResolvedValue({ data: { productId: 101, items: [] } });
    (productApi.getRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (questionApi.getByProduct as jest.Mock).mockResolvedValue({ data: [] });
    (reviewApi.getAll as jest.Mock).mockResolvedValue({ data: { reviews: [], averageRating: 0 } });
    (reviewApi.getReviewableOrders as jest.Mock).mockResolvedValue({ data: [] });
    (hasActiveStockAlert as jest.Mock).mockReturnValue(false);
    (loadActiveStockAlertIds as jest.Mock).mockResolvedValue(new Set<number>());
    (subscribeStockAlert as jest.Mock).mockResolvedValue({ status: 'added', count: 1 });
    (unsubscribeStockAlert as jest.Mock).mockResolvedValue({ removed: true, count: 0 });
  });

  afterEach(() => {
    clearProductDetailSessionCaches();
    jest.restoreAllMocks();
  });

  it('renders a structured, accessible product detail skeleton while the product request is pending', async () => {
    renderProductDetail();

    await waitFor(() => expect(productApi.getById).toHaveBeenCalledWith(101, expect.objectContaining({ signal: expect.any(Object) })));

    const skeleton = screen.getByRole('status', { name: 'Loading...' });
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('product-detail-skeleton-gallery')).toBeInTheDocument();
    expect(screen.getByTestId('product-detail-skeleton-summary')).toBeInTheDocument();
    expect(screen.getByTestId('product-detail-skeleton-afterfold')).toBeInTheDocument();
    expect(document.querySelector('.ant-spin')).not.toBeInTheDocument();
  });

  it('reserves structured space while lazy product subcomponents are suspended', async () => {
    mockSuspendLazySubcomponents = true;
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    renderProductDetail();

    await screen.findAllByText('Smart feeder bowl');
    const richFallback = await screen.findByTestId('product-detail-lazy-rich-fallback');
    const reviewFallback = await screen.findByTestId('product-detail-lazy-review-fallback');

    expect(richFallback).toHaveAttribute('aria-busy', 'true');
    expect(richFallback).toHaveClass('product-detail-lazy-skeleton--rich');
    expect(reviewFallback).toHaveAttribute('aria-busy', 'true');
    expect(reviewFallback).toHaveClass('product-detail-lazy-skeleton--review');
    expect(document.querySelector('.ant-spin')).not.toBeInTheDocument();
  });

  it('supports arrow-key navigation across the product image gallery', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    const { container } = renderProductDetail();

    await waitFor(() => expect(productApi.getById).toHaveBeenCalledWith(101, expect.objectContaining({ signal: expect.any(Object) })));
    await screen.findAllByText('Smart feeder bowl');
    const gallery = container.querySelector('.product-detail-main-image') as HTMLElement;
    const heroImage = container.querySelector('.product-detail-main-image__img') as HTMLImageElement;

    expect(gallery).toHaveAttribute('tabindex', '0');
    expect(gallery).toHaveAttribute('role', 'region');
    expect(gallery).toHaveAttribute('aria-roledescription', 'carousel');
    expect(gallery).toHaveAttribute('aria-label', expect.stringContaining('Smart feeder bowl'));
    expect(heroImage).toHaveAttribute('src', expect.stringContaining('main.jpg'));
    const firstMobileSlide = container.querySelector('.product-mobile-gallery__slide') as HTMLElement;
    expect(firstMobileSlide).toHaveAttribute('role', 'group');
    expect(firstMobileSlide).toHaveAttribute('aria-roledescription', 'slide');
    expect(firstMobileSlide).toHaveAttribute('aria-label', 'pages.productDetail.imageThumb');

    fireEvent.keyDown(gallery, { key: 'ArrowRight' });
    await waitFor(() => expect(heroImage).toHaveAttribute('src', expect.stringContaining('side.jpg')));

    fireEvent.keyDown(gallery, { key: 'ArrowLeft' });
    await waitFor(() => expect(heroImage).toHaveAttribute('src', expect.stringContaining('main.jpg')));

    const firstThumb = screen.getAllByRole('button', {
      name: 'pages.productDetail.imageThumb',
    })[0];
    expect(firstThumb.tagName).toBe('BUTTON');
    expect(firstThumb.querySelector('img')).toHaveAttribute('role', 'presentation');
    expect(firstThumb.querySelector('img')).toHaveAttribute('aria-hidden', 'true');
    expect(firstThumb.querySelector('img')).toHaveAttribute('alt', '');

    fireEvent.keyDown(firstThumb, { key: 'ArrowLeft' });

    await waitFor(() => expect(heroImage).toHaveAttribute('src', expect.stringContaining('detail.jpg')));
  });

  it('keeps product image carousel labels tied to product name and slide position', () => {
    const source = readProductDetailSource();
    const gallerySource = readProductDetailGallerySource();

    expect(readProductDetailShellSource()).toContain('<ProductDetailGallery');
    expect(gallerySource).toContain("const galleryRegionLabel = `${productName}: ${t('pages.productDetail.product')} ${t('common.image')}`;");
    expect(gallerySource).toContain("const getGalleryImageLabel = (index: number) => t('pages.productDetail.imageThumb', {");
    expect(gallerySource).toContain('aria-label={galleryRegionLabel}');
    expect(gallerySource).toContain('aria-roledescription="carousel"');
    expect(gallerySource).toContain('role="group"');
    expect(gallerySource).toContain('aria-roledescription="slide"');
    expect(gallerySource).toContain('aria-label={getGalleryImageLabel(index)}');
  });

  it('extracts purchase summary and mobile buybar into a modular panel', () => {
    const source = readProductDetailSource();
    const summarySource = readProductDetailSummarySource();

    expect(readProductDetailShellSource()).toContain('<ProductDetailSummary');
    expect(readProductDetailShellSource()).toContain("from './productDetailSummary'");
    expect(source).not.toContain('className="product-detail__summary"');
    expect(source).not.toContain('className="product-mobile-buybar"');
    expect(summarySource).toContain('export const ProductDetailSummary');
    expect(summarySource).toContain('product-detail__summary');
    expect(summarySource).toContain('<ProductDetailMobileBuyBar');
    expect(summarySource).toContain("from './productDetailBuyBar'");
    expect(readProductDetailBuyBarSource()).toContain('product-mobile-buybar');
    expect(summarySource).toContain('product-purchase-readiness');
    expect(summarySource).toContain('product-options-anchor');
    expect(summarySource).toContain('product-actions');
    expect(summarySource).toContain('export const ProductDetailSizeGuideModal');
    expect(summarySource).toContain('product-detail__sizeGuideModalRoot');
    expect(source).toContain('<ProductDetailSizeGuideModal');
    expect(readProductDetailShellSource()).not.toContain('<ProductDetailSizeGuideModal');
  });

  it('extracts product detail content panels into a modular surface', () => {
    const source = readProductDetailSource();
    const contentSource = readProductDetailContentSource();

    expect(readProductDetailShellSource()).toContain('<ProductDetailContent');
    expect(readProductDetailShellSource()).toContain("from './productDetailContent'");
    expect(source).not.toContain('className="product-tabs-card"');
    expect(source).not.toContain('className="product-qa-card"');
    expect(contentSource).toContain('export const ProductDetailContent');
    expect(contentSource).toContain('product-tabs-card');
    expect(contentSource).toContain('product-review-card');
    expect(contentSource).toContain('product-qa-card');
    expect(contentSource).toContain('product-detail-tabs__nav');
  });

  it('supports mobile pinch zoom with a non-passive touchmove listener', async () => {
    const addEventListenerSpy = jest.spyOn(HTMLElement.prototype, 'addEventListener');
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    const { container } = renderProductDetail();

    await screen.findAllByText('Smart feeder bowl');
    const mobileGallery = container.querySelector('.product-mobile-gallery') as HTMLElement;
    Object.defineProperty(mobileGallery, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 200,
        bottom: 200,
        width: 200,
        height: 200,
        toJSON: () => undefined,
      }),
    });

    await waitFor(() => expect(addEventListenerSpy).toHaveBeenCalledWith(
      'touchmove',
      expect.any(Function),
      { passive: false },
    ));

    const startingTouches = createTouchList([
      { clientX: 40, clientY: 40 },
      { clientX: 140, clientY: 40 },
    ]);
    fireEvent.touchStart(mobileGallery, { touches: startingTouches });

    const touchMove = createNativeTouchMove([
      { clientX: 10, clientY: 40 },
      { clientX: 190, clientY: 40 },
    ]);
    fireEvent(mobileGallery, touchMove);

    expect(touchMove.defaultPrevented).toBe(true);
    const activeMobileImage = container.querySelector('.product-mobile-gallery__img') as HTMLImageElement;
    await waitFor(() => expect(activeMobileImage.style.transform).toBe('scale(1.8)'));
    expect(activeMobileImage.style.transformOrigin).toBe('50% 20%');

    fireEvent.touchEnd(mobileGallery);
    await waitFor(() => expect(activeMobileImage.style.transform).toBe(''));
  });

  it('renders structured rich detail blocks instead of falling back to plain description text', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({
      data: {
        ...loadedProduct,
        description: 'Plain fallback description',
        detailContent: [
          { type: 'text', content: 'Raised feeding angle supports calmer mealtime.' },
          { type: 'image', url: 'https://cdn.example.com/rich-detail.jpg', caption: 'Angled bowl detail' },
        ],
      },
    });

    const { container } = renderProductDetail();

    await screen.findByText('Raised feeding angle supports calmer mealtime.');
    expect(screen.queryByText('Plain fallback description')).not.toBeInTheDocument();
    expect(screen.getByText('Angled bowl detail')).toBeInTheDocument();
    expect(container.querySelector('.product-rich-detail__figure img')).toHaveAttribute(
      'src',
      expect.stringContaining('rich-detail.jpg'),
    );
  });

  it('uses the market threshold for default product detail shipping copy', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    renderProductDetail();

    await screen.findAllByText('Smart feeder bowl');
    const shippingPhrases = Array.from(document.querySelectorAll('.product-detail__amountPhrase'))
      .map((element) => element.textContent);
    expect(shippingPhrases).toContain('Free shipping over $49.00');
  });
});

describe('ProductDetail recommendation cache', () => {
  const makeRecommendedProduct = (id: number) => ({
    ...loadedProduct,
    id,
    name: `Recommended product ${id}`,
  });

  beforeEach(() => {
    clearProductDetailSessionCaches();
  });

  afterEach(() => {
    clearProductDetailSessionCaches();
  });

  it('evicts the least recently used recommendation entry when capped', () => {
    const now = 1_000_000;

    Array.from({ length: PRODUCT_RECOMMENDATIONS_CACHE_MAX_ENTRIES }).forEach((_, index) => {
      cacheProductRecommendations(`en|${index}`, [makeRecommendedProduct(index)], now + index);
    });

    expect(getCachedProductRecommendations('en|0', now + 1_000)?.[0].id).toBe(0);

    cacheProductRecommendations(
      `en|${PRODUCT_RECOMMENDATIONS_CACHE_MAX_ENTRIES}`,
      [makeRecommendedProduct(PRODUCT_RECOMMENDATIONS_CACHE_MAX_ENTRIES)],
      now + 2_000,
    );

    expect(getCachedProductRecommendations('en|1', now + 2_001)).toBeNull();
    expect(getCachedProductRecommendations('en|0', now + 2_001)?.[0].id).toBe(0);
  });

  it('expires cached recommendations after the detail cache TTL', () => {
    const now = 2_000_000;
    cacheProductRecommendations('en|detail|42', [makeRecommendedProduct(42)], now);

    expect(getCachedProductRecommendations('en|detail|42', now + 119_000)?.[0].id).toBe(42);
    expect(getCachedProductRecommendations('en|detail|42', now + 120_001)).toBeNull();
  });

  it('keeps the ProductDetail recommendation cache bounded outside the page component', () => {
    const productDetailSource = readProductDetailSource();
    const helpersSource = readProductDetailHelpersSource();

    expect(productDetailSource).not.toContain('const productRecommendationsCache =');
    expect(productDetailSource).toContain('clearProductDetailSessionCaches();');
    expect(helpersSource).toContain('const PRODUCT_RECOMMENDATIONS_CACHE_TTL = 2 * 60 * 1000;');
    expect(helpersSource).toContain('PRODUCT_RECOMMENDATIONS_CACHE_MAX_ENTRIES = 50');
    expect(helpersSource).toContain('productRecommendationsCache.clear();');
    expect(helpersSource).toContain('while (productRecommendationsCache.size > PRODUCT_RECOMMENDATIONS_CACHE_MAX_ENTRIES)');
  });

  it('keeps recent product history out of unbounded ProductDetail module caches', () => {
    const productDetailSource = readProductDetailSource();
    const helpersSource = readProductDetailHelpersSource();

    expect(productDetailSource).not.toContain('const recentProductsCache =');
    expect(helpersSource).not.toContain('const recentProductsCache =');
    expect(productDetailSource).toContain("import { recordProductView } from '../utils/productViewPreferences';");
    expect(productDetailSource).toContain('recordProductView(res.data);');
  });

  it('keeps product image fallback selection centralized in the detail helper', () => {
    const productDetailSource = readProductDetailSource();
    const helpersSource = readProductDetailHelpersSource();

    expect(productDetailSource).toContain('normalizeProductImages');
    expect(productDetailSource).toContain('setSelectedImage(normalizeProductImages(res.data)[0]);');
    expect(productDetailSource).not.toContain('[product.mainImage, product.images?.[0]');
    expect(helpersSource).toContain('export const normalizeProductImages =');
    expect(helpersSource).toContain('uniqueImages.concat(fallbackProductImage)');
    expect(helpersSource).toContain('[fallbackProductImage, fallbackProductImage]');
  });

  it('keeps recommendation helpers and state typed without broad any usage', () => {
    const productDetailSource = readProductDetailSource();
    const helpersSource = readProductDetailHelpersSource();

    expect(productDetailSource).toContain('useState<Product[]>([])');
    expect(helpersSource).toContain('new Map<number, T>()');
    expect(helpersSource).toContain('new Map<string, { expiresAt: number; items: Product[] }>');
    expect(productDetailSource).not.toContain('useState<any[]>([])');
    expect(productDetailSource).not.toContain('Product | any');
    expect(productDetailSource).not.toContain('catch (err: any)');
    expect(productDetailSource).not.toContain('new Map<number, Product | any>()');
    expect(productDetailSource).not.toContain('relatedRecommendations.map((rec: any)');
    expect(helpersSource).toContain('export type ProductRecommendationCandidate');
    expect(helpersSource).not.toMatch(/\bany\b/);
  });
});

describe('ProductDetail heading style contract', () => {
  // The product name and recommendation headings render as
  // <h1 className="product-detail-page__title"> / <h3 className="...__title">.
  // Sizing rules keyed to the old h2/h3 + __text shape selected nothing, so the
  // headings fell through to the browser default heading size and lost their
  // line clamp. These assertions tie the CSS to the tags the JSX actually emits.
  it('sizes the product name through the tag and class the JSX renders', () => {
    const css = readProductDetailCss();
    const summarySource = readProductDetailSummarySource();

    expect(summarySource).toContain('<h1 className="product-detail-page__title">{productName}</h1>');
    expect(css).toContain('.product-title-block h1.product-detail-page__title');
    expect(css).not.toContain('.product-title-block h2.product-detail-page__text');
    expect(css).not.toContain('.product-title-block h1.product-detail-page__text');
  });

  it('sizes recommendation headings through the tag and class the JSX renders', () => {
    const css = readProductDetailCss();
    const recommendationsSource = readProductDetailRecommendationsPanelSource();

    expect(recommendationsSource).toContain('<h3 className="product-detail-page__title">');
    expect(css).toContain('.product-recommendations h3.product-detail-page__title');
    expect(css).not.toContain('.product-recommendations h3.product-detail-page__text');
  });
});

describe('ProductDetail polish and server review pagination', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({ data: { tierMultiplier: 1 } });
    (productApi.getBoughtTogether as jest.Mock).mockResolvedValue({ data: { productId: 101, items: [] } });
    (wishlistApi.check as jest.Mock).mockResolvedValue({ data: { wishlisted: false } });
    clearProductDetailSessionCaches();
    clearPetProfilesCache();
    const sessionStore = (jest.requireMock('../utils/safeStorage') as { __mockSessionStore: Map<string, string> }).__mockSessionStore;
    sessionStore.clear();
    (getSessionStorageItem as jest.Mock).mockImplementation((key: string) => sessionStore.get(key) || null);
    (setSessionStorageItem as jest.Mock).mockImplementation((key: string, value: string) => {
      sessionStore.set(key, value);
      return true;
    });
    (removeSessionStorageItem as jest.Mock).mockImplementation((key: string) => {
      sessionStore.delete(key);
      return true;
    });
    mockSuspendLazySubcomponents = false;
    (productApi.getRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (questionApi.getByProduct as jest.Mock).mockResolvedValue({ data: [] });
    (reviewApi.getAll as jest.Mock).mockResolvedValue({ data: { reviews: [], averageRating: 0, total: 0, page: 0, size: 8 } });
    (reviewApi.getReviewableOrders as jest.Mock).mockResolvedValue({ data: [] });
    (hasActiveStockAlert as jest.Mock).mockReturnValue(false);
    (loadActiveStockAlertIds as jest.Mock).mockResolvedValue(new Set<number>());
    (subscribeStockAlert as jest.Mock).mockResolvedValue({ status: 'added', count: 1 });
    (unsubscribeStockAlert as jest.Mock).mockResolvedValue({ removed: true, count: 0 });
  });

  afterEach(() => {
    clearProductDetailSessionCaches();
  });

  it('renders a single desktop out-of-stock notify button and empty specs fallback message', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({
      data: { ...loadedProduct, stock: 0, specifications: {} },
    });

    const { container } = renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });

    expect(container.querySelectorAll('.product-detail__chipRow button')).toHaveLength(0);
    const actionNotifyButtons = Array.from(container.querySelectorAll('.product-actions button'))
      .filter((button) => button.textContent?.includes('pages.stockAlerts.notifyMe'));
    expect(actionNotifyButtons).toHaveLength(1);
    expect(container.querySelector('[data-product-specs-empty="true"]')).not.toBeNull();
  });

  it('supports prev/next buttons, counter, and arrow keys in the image lightbox', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });

    fireEvent.click(screen.getByRole('button', { name: /quickPreview/i }));
    expect(screen.getByText('1 / 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common.nextPage' }));
    expect(screen.getByText('2 / 3')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('3 / 3')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
  });

  it('wires server-side pagination for product reviews', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    (reviewApi.getAll as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          reviews: Array.from({ length: 8 }, (_, index) => ({
            id: index + 1,
            productId: 101,
            userId: index + 1,
            username: `user-${index + 1}`,
            rating: 5,
            comment: `Page1 review ${index + 1}`,
            createdAt: '2026-09-01T10:00:00Z',
          })),
          averageRating: 5,
          total: 20,
          page: 0,
          size: 8,
        },
      })
      .mockResolvedValueOnce({
        data: {
          reviews: [{
            id: 9,
            productId: 101,
            userId: 9,
            username: 'user-9',
            rating: 4,
            comment: 'Page2 review 9',
            createdAt: '2026-09-02T10:00:00Z',
          }],
          averageRating: 5,
          total: 20,
          page: 1,
          size: 8,
        },
      });

    renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const scrollWarmupListener = (addAppScrollListener as jest.Mock).mock.calls[0]?.[0] as (() => void) | undefined;
    if (scrollWarmupListener) {
      act(() => {
        scrollWarmupListener();
      });
    }

    await screen.findByText('Page1 review 1');
    expect(screen.getByText('1 / 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common.next' }));
    await waitFor(() => {
      expect(screen.getByText('Page2 review 9')).toBeInTheDocument();
    });
    expect(reviewApi.getAll).toHaveBeenLastCalledWith(
      101,
      expect.objectContaining({ page: 1, size: 8 }),
    );
  });

  it('shares product via navigator.share when available and falls back to clipboard copy', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    const mockShare = jest.fn().mockResolvedValue(undefined);
    const mockWriteText = jest.fn().mockResolvedValue(undefined);
    const originalShare = navigator.share;
    const originalClipboard = navigator.clipboard;

    Object.defineProperty(navigator, 'share', { configurable: true, value: mockShare });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mockWriteText } });

    try {
      renderProductDetail();
      await screen.findByRole('heading', { name: 'Smart feeder bowl' });

      const shareBtn = screen.getByRole('button', { name: /pages\.productDetail\.shareTitle/i });
      fireEvent.click(shareBtn);
      await waitFor(() => expect(mockShare).toHaveBeenCalledWith(expect.objectContaining({
        title: 'Smart feeder bowl',
      })));

      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      fireEvent.click(shareBtn);
      await waitFor(() => expect(mockWriteText).toHaveBeenCalledWith(expect.stringContaining('http')));
    } finally {
      Object.defineProperty(navigator, 'share', { configurable: true, value: originalShare });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: originalClipboard });
    }
  });

  it('displays available store coupons strip on PDP and lets logged-in shoppers claim directly', async () => {
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'user-jwt' : null));
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    (wishlistApi.check as jest.Mock).mockResolvedValue({ data: { wishlisted: false } });
    (couponApi.getPublic as jest.Mock).mockResolvedValue({
      data: [{
        id: 77,
        name: 'Pet Welcome $10 Off',
        code: 'PET10',
        couponType: 'FULL_REDUCTION',
        thresholdAmount: 50,
        reductionAmount: 10,
        remainingQuantity: 100,
      }],
    });
    (couponApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (couponApi.claim as jest.Mock).mockResolvedValue({ data: { id: 501, couponId: 77 } });

    try {
      renderProductDetail();
      await screen.findByRole('heading', { name: 'Smart feeder bowl' });
      const scrollWarmupListener = (addAppScrollListener as jest.Mock).mock.calls[0]?.[0] as (() => void) | undefined;
      if (scrollWarmupListener) {
        act(() => {
          scrollWarmupListener();
        });
      }

      const claimBtn = await screen.findByRole('button', { name: /pages\.productDetail\.claimCoupon: Pet Welcome \$10 Off/i });
      expect(screen.getByText('PET10')).toBeInTheDocument();

      fireEvent.click(claimBtn);
      await waitFor(() => expect(couponApi.claim).toHaveBeenCalledWith(77, 0));
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /pages\.productDetail\.couponClaimed: Pet Welcome \$10 Off/i })).toBeDisabled();
      });
    } finally {
      (getLocalStorageItem as jest.Mock).mockImplementation(() => null);
    }
  });

  it('enforces WCAG AA contrast colors on PDP gallery and price discount badges in CSS', () => {
    const css = readProductDetailCss();
    const contrastBlockStart = css.lastIndexOf('Wave-2 P0: PDP discount badges WCAG AA contrast');
    expect(contrastBlockStart).toBeGreaterThan(-1);
    const contrastCss = css.slice(contrastBlockStart);
    expect(contrastCss).toContain('.product-gallery-discount.ant-tag');
    expect(contrastCss).toContain('.product-price-line__discount.ant-tag');
    expect(contrastCss).toContain('background: #b91c1c !important;');
    expect(contrastCss).toContain('color: #ffffff !important;');
    expect(contrastCss).toContain('-webkit-text-fill-color: #ffffff !important;');
  });

  it('reveals desktop sticky Add-to-Cart bar when main purchase actions scroll above the viewport', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    const observers: Array<{ callback: IntersectionObserverCallback; observed: Element[] }> = [];
    const originalIO = window.IntersectionObserver;

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = '';
      readonly thresholds = [0];
      private record: { callback: IntersectionObserverCallback; observed: Element[] };

      constructor(callback: IntersectionObserverCallback) {
        this.record = { callback, observed: [] };
        observers.push(this.record);
      }

      observe(target: Element) {
        this.record.observed.push(target);
      }

      unobserve() {}
      disconnect() {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    }

    Object.defineProperty(window, 'IntersectionObserver', {
      configurable: true,
      writable: true,
      value: MockIntersectionObserver,
    });

    try {
      renderProductDetail();
      await screen.findByRole('heading', { name: 'Smart feeder bowl' });
      expect(screen.queryByTestId('product-desktop-sticky-bar')).not.toBeInTheDocument();

      const ctaObserver = observers.find((item) => item.observed.some((el) => el.classList.contains('product-actions')));
      expect(ctaObserver).toBeDefined();

      act(() => {
        ctaObserver?.callback(
          [{
            isIntersecting: false,
            boundingClientRect: { top: -80, bottom: -20 } as DOMRectReadOnly,
          } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });

      const stickyBar = await screen.findByTestId('product-desktop-sticky-bar');
      expect(stickyBar).toHaveTextContent('Smart feeder bowl');
      expect(stickyBar).toHaveTextContent('$24.00');

      act(() => {
        ctaObserver?.callback(
          [{
            isIntersecting: true,
            boundingClientRect: { top: 120, bottom: 180 } as DOMRectReadOnly,
          } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });

      expect(screen.queryByTestId('product-desktop-sticky-bar')).not.toBeInTheDocument();
    } finally {
      if (originalIO === undefined) {
        delete (window as { IntersectionObserver?: unknown }).IntersectionObserver;
      } else {
        Object.defineProperty(window, 'IntersectionObserver', {
          configurable: true,
          writable: true,
          value: originalIO,
        });
      }
    }
  });

  it('validates and calculates Mexico 5-digit CP delivery ETA and persists valid CP', async () => {
    mockMarketCurrency = 'MXN';
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });

    const estimator = screen.getByTestId('product-cp-estimator');
    const cpInput = screen.getByRole('textbox', { name: 'pages.productDetail.deliveryEtaLabel' });
    const submitBtn = screen.getByRole('button', { name: 'pages.productDetail.deliveryEtaButton' });

    expect(cpInput).toHaveAttribute('inputmode', 'numeric');
    expect(cpInput).toHaveAttribute('maxlength', '5');

    fireEvent.change(cpInput, { target: { value: '00099' } });
    fireEvent.click(submitBtn);
    expect(estimator).toHaveTextContent('pages.productDetail.deliveryEtaInvalid');

    fireEvent.change(cpInput, { target: { value: '06600' } });
    fireEvent.click(submitBtn);
    expect(await screen.findByTestId('product-cp-estimator-result')).toHaveTextContent('pages.productDetail.deliveryEtaResult');
    expect(setLocalStorageItem).toHaveBeenCalledWith('shop_mexico_delivery_cp', '06600');

    fireEvent.click(screen.getByRole('button', { name: 'pages.productDetail.deliveryEtaClear' }));
    expect(screen.queryByTestId('product-cp-estimator-result')).not.toBeInTheDocument();
    expect(removeLocalStorageItem).toHaveBeenCalledWith('shop_mexico_delivery_cp');
    mockMarketCurrency = 'USD';
  });

  it('adapts Delivery ETA postal code inputMode, maxLength, and validation for CAD, GBP, and USD markets', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    // CAD alphanumeric postal code
    mockMarketCurrency = 'CAD';
    const cadRender = renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const cadInput = screen.getByRole('textbox', { name: 'pages.productDetail.deliveryEtaMarketLabel' });
    expect(cadInput).toHaveAttribute('inputmode', 'text');
    expect(cadInput).toHaveAttribute('maxlength', '7');
    fireEvent.change(cadInput, { target: { value: 'm5v3l9' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.productDetail.deliveryEtaButton' }));
    expect(await screen.findByTestId('product-cp-estimator-result')).toHaveTextContent('pages.productDetail.deliveryEtaMarketResult');
    expect(setLocalStorageItem).toHaveBeenCalledWith('shop_delivery_postal_cad', 'M5V 3L9');
    cadRender.unmount();

    // GBP alphanumeric postcode
    mockMarketCurrency = 'GBP';
    const gbpRender = renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const gbpInput = screen.getByRole('textbox', { name: 'pages.productDetail.deliveryEtaMarketLabel' });
    expect(gbpInput).toHaveAttribute('inputmode', 'text');
    expect(gbpInput).toHaveAttribute('maxlength', '8');
    fireEvent.change(gbpInput, { target: { value: 'sw1a 1aa' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.productDetail.deliveryEtaButton' }));
    expect(await screen.findByTestId('product-cp-estimator-result')).toHaveTextContent('pages.productDetail.deliveryEtaMarketResult');
    expect(setLocalStorageItem).toHaveBeenCalledWith('shop_delivery_postal_gbp', 'SW1A 1AA');
    gbpRender.unmount();

    // USD ZIP / ZIP+4
    mockMarketCurrency = 'USD';
    const usdRender = renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const usdInput = screen.getByRole('textbox', { name: 'pages.productDetail.deliveryEtaMarketLabel' });
    expect(usdInput).toHaveAttribute('inputmode', 'numeric');
    expect(usdInput).toHaveAttribute('maxlength', '10');
    fireEvent.change(usdInput, { target: { value: '10001-1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.productDetail.deliveryEtaButton' }));
    expect(await screen.findByTestId('product-cp-estimator-result')).toHaveTextContent('pages.productDetail.deliveryEtaMarketResult');
    expect(setLocalStorageItem).toHaveBeenCalledWith('shop_delivery_postal_usd', '10001-1234');
    usdRender.unmount();
  });

  it('deduplicates repeated price/subtotal and low-stock sub-blocks inside product-summary-card', async () => {
    mockMarketCurrency = 'USD';
    (productApi.getById as jest.Mock).mockResolvedValue({
      data: {
        ...loadedProduct,
        stock: 3,
      },
    });
    renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });

    // Quantity = 1 without bundle should not render the redundant 4-row subtotal card
    expect(document.querySelector('.product-purchase-summary')).toBeNull();
    // Low stock should appear once in product-detail__lowStockAlert and not duplicate an orange tag inside product-compact-signals
    expect(document.querySelectorAll('.product-detail__lowStockAlert')).toHaveLength(1);
    expect(document.querySelector('.product-compact-signals .shop-tag')).toBeNull();

    // Increasing quantity to 2 reveals the multi-unit purchase summary breakdown
    fireEvent.click(screen.getByRole('button', { name: /pages\.productDetail\.increaseQuantity/i }));
    await waitFor(() => {
      expect(document.querySelector('.product-purchase-summary')).not.toBeNull();
    });
  });

  it('filters storefront Q&A questions live and displays answered count', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    (questionApi.getByProduct as jest.Mock).mockResolvedValue({
      data: [
        { id: 1, productId: 101, question: 'Is it dishwasher safe?', answer: 'Yes, top rack only.', createdAt: '2026-11-01T10:00:00Z' },
        { id: 2, productId: 101, question: 'Does it support 5GHz WiFi?', answer: 'Supports 2.4GHz WiFi.', createdAt: '2026-11-02T10:00:00Z' },
      ],
    });

    renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const scrollWarmupListener = (addAppScrollListener as jest.Mock).mock.calls[0]?.[0] as (() => void) | undefined;
    if (scrollWarmupListener) {
      act(() => {
        scrollWarmupListener();
      });
    }

    await screen.findByText('Is it dishwasher safe?');
    expect(screen.getByTestId('product-qa-answered-count')).toBeInTheDocument();

    const searchInput = screen.getByRole('searchbox', { name: 'pages.ask.searchAriaLabel' });
    fireEvent.change(searchInput, { target: { value: 'dishwasher' } });
    expect(screen.getByText('Is it dishwasher safe?')).toBeInTheDocument();
    expect(screen.queryByText('Does it support 5GHz WiFi?')).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'nonexistent-topic' } });
    expect(screen.getByTestId('product-qa-search-empty')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'pages.ask.clearSearch' }));
    expect(screen.getByText('Does it support 5GHz WiFi?')).toBeInTheDocument();
  });

  it('hydrates and renders ProductDetailRecentlyViewed shelf excluding the current product', async () => {
    (loadProductViewPreferences as jest.Mock).mockReturnValue({
      categories: {},
      brands: {},
      tags: {},
      recent: [101, 202, 203],
      recentEntries: [],
    });
    (productApi.getByIds as jest.Mock).mockResolvedValueOnce({
      data: [
        { id: 202, name: 'Quiet Pet Fountain', price: 35, effectivePrice: 35, stock: 6, imageUrl: '/fountain.jpg' },
        { id: 203, name: 'Plush Calming Bed', price: 48, effectivePrice: 48, stock: 4, imageUrl: '/bed.jpg' },
      ],
    });
    const mockQuickAdd = jest.fn();
    const mockNavigate = jest.fn();

    render(
      <ProductDetailRecentlyViewed
        currentProductId={101}
        detailProductName={(item) => item.name || `Product ${item.id}`}
        formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
        handleAddRecommendationToCart={mockQuickAdd}
        language="en"
        navigate={mockNavigate}
        recommendationAddingId={null}
        t={(key) => key}
      />,
    );

    const shelf = await screen.findByTestId('product-recently-viewed');
    expect(productApi.getByIds).toHaveBeenCalledWith([202, 203], expect.objectContaining({ signal: expect.anything() }));
    expect(shelf).toHaveTextContent('Quiet Pet Fountain');
    expect(shelf).toHaveTextContent('Plush Calming Bed');

    fireEvent.click(screen.getByRole('button', { name: /pages\.productDetail\.recentlyViewedQuickAdd: Quiet Pet Fountain/i }));
    expect(mockQuickAdd).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 202 }));
  });

  it('uses UI language locale instead of market.locale for delivery promise dates and places primary actions before secondary panels', () => {
    const pageSource = readProductDetailSource();
    const summarySource = readProductDetailSummarySource();

    expect(pageSource).toContain("const deliveryLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';");
    expect(pageSource).toContain('getDeliveryPromise({ currency, locale: deliveryLocale })');
    expect(pageSource).not.toContain('getDeliveryPromise({ currency, locale: market.locale })');

    expect(summarySource.indexOf('className="product-actions"')).toBeLessThan(
      summarySource.indexOf('className="product-cp-estimator"'),
    );
    expect(summarySource.indexOf('className="product-actions"')).toBeLessThan(
      summarySource.indexOf('className="product-purchase-readiness"'),
    );
  });

  it('marks sold-out variants distinctly while keeping them selectable and resets variant image when clearing options', async () => {
    (productApi.getById as jest.Mock).mockResolvedValueOnce({
      data: {
        ...loadedProduct,
        optionGroups: [
          { name: 'Size', values: ['S', 'M'] },
          { name: 'Color', values: ['Blue', 'Red'] },
        ],
        variants: [
          { sku: 'SKU-S-BLUE', options: { Size: 'S', Color: 'Blue' }, price: 24, stock: 5, imageUrl: 'https://cdn.example.com/side.jpg' },
          { sku: 'SKU-M-BLUE', options: { Size: 'M', Color: 'Blue' }, price: 26, stock: 0, imageUrl: 'https://cdn.example.com/detail.jpg' },
        ],
      },
    });
    (productApi.getRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (reviewApi.getAll as jest.Mock).mockResolvedValue({ data: { content: [], totalElements: 0 } });
    (reviewApi.getSummary as jest.Mock).mockResolvedValue({ data: null });
    (questionApi.getByProduct as jest.Mock).mockResolvedValue({ data: [] });
    (couponApi.getPublic as jest.Mock).mockResolvedValue({ data: [] });

    renderProductDetail();

    const sizeM = await screen.findByRole('radio', { name: /M \(pages\.productDetail\.soldOut\)/i });
    expect(sizeM).not.toBeDisabled();
    expect(sizeM).toHaveAttribute('data-option-stock-state', 'out-of-stock');
    expect(sizeM.className).toContain('product-option-radio__option--out-of-stock');

    const colorRed = screen.getByRole('radio', { name: /Red \(pages\.cart\.unavailable\)/i });
    expect(colorRed).toBeDisabled();
    expect(colorRed).toHaveAttribute('data-option-stock-state', 'unavailable');

    const sizeS = screen.getByRole('radio', { name: 'S' });
    fireEvent.click(sizeS);
    const colorBlue = screen.getByRole('radio', { name: 'Blue' });
    fireEvent.click(colorBlue);

    await waitFor(() => {
      const heroImg = document.querySelector('.product-detail-main-image__img') as HTMLImageElement | null;
      expect(heroImg?.getAttribute('src')).toContain('side.jpg');
    });

    const resetBtn = screen.getByRole('button', { name: /pages\.productList\.resetFilters/i });
    fireEvent.click(resetBtn);

    await waitFor(() => {
      const heroImg = document.querySelector('.product-detail-main-image__img') as HTMLImageElement | null;
      expect(heroImg?.getAttribute('src')).toContain('main.jpg');
    });
  });

  it('keeps mobile buybar metadata full-width with compact non-oval status pill', () => {
    const css = readProductDetailCss();
    const r3Start = css.lastIndexOf('Round 3 P0 #3');
    const r3Css = css.slice(r3Start);

    expect(r3Start).toBeGreaterThan(-1);
    expect(r3Css).toContain('grid-column: 1 / -1 !important;');
    expect(r3Css).toContain('border-radius: 10px !important;');
    expect(r3Css).toContain('overflow-wrap: break-word !important;');
    expect(r3Css).toContain('word-break: normal !important;');
  });

  it('opens the fullscreen lightbox on mobile slide tap, suppresses accidental swipe clicks, and supports Home/End lightbox keys', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    const { container } = renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });

    const mobileGallery = container.querySelector('.product-mobile-gallery') as HTMLElement;
    const firstMobileTrigger = container.querySelector('.product-mobile-gallery__trigger') as HTMLButtonElement;
    expect(firstMobileTrigger).not.toBeNull();
    expect(firstMobileTrigger).toHaveAttribute('tabindex', '0');

    // Horizontal touch swipe should suppress synthetic tap-to-open.
    fireEvent.touchStart(mobileGallery, { touches: createTouchList([{ clientX: 20, clientY: 100 }]) });
    fireEvent.touchMove(mobileGallery, { touches: createTouchList([{ clientX: 90, clientY: 100 }]) });
    fireEvent.touchEnd(mobileGallery);
    fireEvent.click(firstMobileTrigger);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Clean tap opens the fullscreen lightbox.
    fireEvent.click(firstMobileTrigger);
    expect(await screen.findByText('1 / 3')).toBeInTheDocument();

    // Lightbox supports End and Home keys in addition to ArrowLeft/ArrowRight.
    fireEvent.keyDown(window, { key: 'End' });
    expect(screen.getByText('3 / 3')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Home' });
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
  });

  it('keeps active thumbnail highlight synced on hero image error and remounts lightbox img cleanly across slides', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    const { container } = renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });

    const heroImg = container.querySelector('.product-detail-main-image__img') as HTMLImageElement;
    const desktopThumbs = Array.from(container.querySelectorAll('.product-detail-thumbs__button'));
    expect(desktopThumbs[0]).toHaveAttribute('aria-pressed', 'true');
    expect(desktopThumbs[0]).toHaveClass('product-detail-thumbs__button--active');

    fireEvent.error(heroImg);
    expect(desktopThumbs[0]).toHaveAttribute('aria-pressed', 'true');
    expect(desktopThumbs[0]).toHaveClass('product-detail-thumbs__button--active');

    // Open lightbox, trigger error (which strips srcset), then navigate next and verify fresh img element mounts.
    fireEvent.click(screen.getByRole('button', { name: /quickPreview/i }));
    const firstModalImg = document.querySelector('.product-detail__imageModalImg') as HTMLImageElement;
    expect(firstModalImg).not.toBeNull();
    fireEvent.error(firstModalImg);
    expect(firstModalImg.getAttribute('srcset')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'common.nextPage' }));
    const secondModalImg = document.querySelector('.product-detail__imageModalImg') as HTMLImageElement;
    expect(secondModalImg).not.toBe(firstModalImg);
    expect(secondModalImg.getAttribute('src')).toContain('side.jpg');
  });

  it('supports ArrowLeft, ArrowRight, Home, and End keyboard navigation on mobile thumbnails', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });

    const { container } = renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });

    const mobileThumbs = Array.from(container.querySelectorAll('.product-mobile-thumbs__button')) as HTMLButtonElement[];
    expect(mobileThumbs).toHaveLength(3);
    expect(mobileThumbs[0]).toHaveAttribute('aria-pressed', 'true');

    fireEvent.keyDown(mobileThumbs[0], { key: 'ArrowRight' });
    await waitFor(() => expect(mobileThumbs[1]).toHaveAttribute('aria-pressed', 'true'));

    fireEvent.keyDown(mobileThumbs[1], { key: 'End' });
    await waitFor(() => expect(mobileThumbs[2]).toHaveAttribute('aria-pressed', 'true'));

    fireEvent.keyDown(mobileThumbs[2], { key: 'Home' });
    await waitFor(() => expect(mobileThumbs[0]).toHaveAttribute('aria-pressed', 'true'));

    fireEvent.keyDown(mobileThumbs[0], { key: 'ArrowLeft' });
    await waitFor(() => expect(mobileThumbs[2]).toHaveAttribute('aria-pressed', 'true'));
  });

  it('keeps 320px mobile buybar price untruncated and prevents 768px tablet variant-pill clipping', () => {
    const css = readProductDetailCss();
    const addendumStart = css.lastIndexOf('Round 4 P0 addendum (#190 #4)');
    expect(addendumStart).toBeGreaterThan(-1);
    const addendumCss = css.slice(addendumStart);

    expect(css).toMatch(/@media \(min-width: 900px\)\s*\{\s*\.product-detail__layout\s*\{/);
    expect(addendumCss).toContain('.product-mobile-buybar__meta strong');
    expect(addendumCss).toContain('flex: 0 0 auto !important;');
    expect(addendumCss).toContain('max-width: none !important;');
    expect(addendumCss).toContain('overflow: visible !important;');
    expect(addendumCss).toContain('text-overflow: clip !important;');
    expect(addendumCss).toContain('flex: 1 1 0 !important;');
    expect(addendumCss).toContain('.product-detail-page .product-option-radio');
    expect(addendumCss).toContain('flex-wrap: wrap !important;');
  });

  it('uses setInterval for limited-time countdown, wires review edit/delete callbacks, and uses auth-aware stock alerts', () => {
    const page = readProductDetailSource();
    const content = readProductDetailContentSource();
    const engagement = readProductDetailEngagementSource();

    expect(page).toContain('window.setInterval(() => setNow(Date.now()), 1000)');
    expect(page).toContain('window.clearInterval(timer)');
    expect(page).toContain('handleReviewUpdated');
    expect(page).toContain('handleReviewDeleted');
    expect(page).toContain('loadActiveStockAlertIds');
    expect(content).toContain('onReviewUpdated={handleReviewUpdated}');
    expect(content).toContain('onReviewDeleted={handleReviewDeleted}');
    expect(engagement).toContain('subscribeStockAlert');
    expect(engagement).toContain('unsubscribeStockAlert');
  });

  it('guards variant-required FBT companions, supports inline variant selection, normalizes simple specs, and updates free-shipping hint live', async () => {
    const addGuestSpy = jest.spyOn(guestCartModule, 'addGuestCartItem').mockReturnValue({
      id: 1,
      productId: 101,
      quantity: 1,
      price: 24,
    } as never);
    const announceSpy = jest.spyOn(accessibleMessageModule, 'announceAccessibleMessage').mockImplementation(() => undefined);
    (getLocalStorageItem as jest.Mock).mockReturnValue(null);
    (hasStoredValue as jest.Mock).mockReturnValue(false);
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    (productApi.getBoughtTogether as jest.Mock).mockResolvedValue({
      data: {
        productId: 101,
        items: [
          {
            id: 201,
            name: 'Simple Food Mat',
            price: 15,
            effectivePrice: 15,
            stock: 6,
            coPurchaseCount: 12,
            source: 'CO_PURCHASE',
            specifications: {},
            variants: [],
            optionGroups: [],
          },
          {
            id: 202,
            name: 'Adjustable Collar',
            price: 20,
            effectivePrice: 20,
            stock: 5,
            coPurchaseCount: 8,
            source: 'CO_PURCHASE',
            optionGroups: [{ name: 'Size', values: ['S', 'L'] }],
            variants: [
              { sku: 'COL-S', options: { Size: 'S' }, price: 20, stock: 3 },
              { sku: 'COL-L', options: { Size: 'L' }, price: 28, stock: 4 },
            ],
          },
          {
            id: 203,
            name: 'Custom Harness',
            price: 35,
            effectivePrice: 35,
            stock: 4,
            coPurchaseCount: 3,
            source: 'CATEGORY_FALLBACK',
            optionGroups: [
              { name: 'Size', values: ['S', 'M'] },
              { name: 'Color', values: ['Red', 'Blue'] },
            ],
            variants: [],
          },
        ],
      },
    });

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="pdp-location">{`${loc.pathname}${loc.search}`}</div>;
    };

    const { container } = render(
      <MemoryRouter initialEntries={['/products/101']}>
        <LocationProbe />
        <Routes>
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/login" element={<div>Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    await waitFor(() => expect(container.querySelector('[data-product-detail-fbt="true"]')).not.toBeNull());

    const simpleCheckbox = container.querySelector('[data-fbt-checkbox="201"]') as HTMLInputElement;
    const variantCheckbox = container.querySelector('[data-fbt-checkbox="202"]') as HTMLInputElement;
    const multiGroupCheckbox = container.querySelector('[data-fbt-checkbox="203"]') as HTMLInputElement;

    // Simple companion auto-selected; option-bearing companions NOT auto-selected.
    expect(simpleCheckbox.checked).toBe(true);
    expect(variantCheckbox.checked).toBe(false);
    expect(variantCheckbox.disabled).toBe(true);
    expect(multiGroupCheckbox.checked).toBe(false);
    expect(multiGroupCheckbox.disabled).toBe(true);

    // Total = 24 + 15 = 39 (< 49 threshold -> remaining 10).
    expect(container.querySelector('[data-fbt-selected-total="true"]')?.textContent).toBe('$39.00');
    const shippingHint = container.querySelector('[data-fbt-free-shipping="remaining"]');
    expect(shippingHint?.textContent).toContain('Add $10.00 more to unlock free shipping');

    // Multi-group item without variant matrix shows Select options link fallback.
    const fallbackLink = container.querySelector('[data-fbt-select-options-link="203"]') as HTMLButtonElement;
    expect(fallbackLink).not.toBeNull();

    // Select variant L ($28) inline for Adjustable Collar -> auto-selects item & unlocks free shipping (39 + 28 = 67 >= 49).
    const variantSelect = container.querySelector('[data-fbt-variant-select="202"]') as HTMLSelectElement;
    expect(variantSelect).not.toBeNull();
    const largeOption = Array.from(variantSelect.options).find((opt) => opt.textContent?.includes('L'));
    expect(largeOption).toBeDefined();
    fireEvent.change(variantSelect, { target: { value: largeOption!.value } });

    await waitFor(() => expect(variantCheckbox.checked).toBe(true));
    expect(container.querySelector('[data-fbt-variant-selected="202"]')?.textContent).toContain('Selected:');
    expect(container.querySelector('[data-fbt-selected-total="true"]')?.textContent).toBe('$67.00');
    expect(container.querySelector('[data-fbt-free-shipping="unlocked"]')).not.toBeNull();

    // Add bundle as guest: current simple product must pass specs=undefined (not '{}'), variant companion passes variant JSON specs + price 28.
    const addBundleBtn = container.querySelector('[data-fbt-add-bundle="true"]') as HTMLButtonElement;
    fireEvent.click(addBundleBtn);

    await waitFor(() => expect(addGuestSpy).toHaveBeenCalledTimes(3));
    expect(addGuestSpy).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 101 }), 1, undefined, 24);
    expect(addGuestSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: 201 }), 1, undefined, 15);
    expect(addGuestSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ id: 202, price: 28 }),
      1,
      JSON.stringify({ Size: 'L', _variantSku: 'COL-L' }),
      28,
    );
    expect(announceSpy).toHaveBeenCalledWith('pages.productDetail.fbtAddedBundle', 'success');

    // Clicking the fallback Select options link navigates to companion PDP.
    fireEvent.click(fallbackLink);
    await waitFor(() => expect(screen.getByTestId('pdp-location')).toHaveTextContent('/products/203'));
    addGuestSpy.mockRestore();
    announceSpy.mockRestore();
  });

  it('uses bundle displayPrice in FBT and surfaces partial warning or error toasts when items fail to add', async () => {
    const announceSpy = jest.spyOn(accessibleMessageModule, 'announceAccessibleMessage').mockImplementation(() => undefined);
    try {
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'user-jwt' : null));
    (hasStoredValue as jest.Mock).mockImplementation((key?: string) => key === 'token');

    const bundleProduct = {
      ...loadedProduct,
      price: 50,
      effectivePrice: 50,
      specifications: {
        'bundle.enabled': 'true',
        'bundle.title': 'Starter Duo',
        'bundle.price': '40',
        'bundle.items': JSON.stringify([{ name: 'Feeder', quantity: 1 }, { name: 'Scoop', quantity: 1 }]),
      },
    };
    (productApi.getById as jest.Mock).mockResolvedValue({ data: bundleProduct });
    (productApi.getBoughtTogether as jest.Mock).mockResolvedValue({
      data: {
        productId: 101,
        items: [
          {
            id: 301,
            name: 'Carbon Filter Pack',
            price: 12,
            effectivePrice: 12,
            stock: 10,
            coPurchaseCount: 5,
            source: 'CO_PURCHASE',
            specifications: {},
            variants: [],
            optionGroups: [],
          },
        ],
      },
    });

    const { container } = renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    await waitFor(() => expect(container.querySelector('[data-product-detail-fbt="true"]')).not.toBeNull());

    // Switch purchase mode to bundle -> FBT total updates from 50 + 12 = 62 to 40 + 12 = 52.
    expect(container.querySelector('[data-fbt-selected-total="true"]')?.textContent).toBe('$62.00');
    fireEvent.click(screen.getByRole('radio', { name: 'bundle.bundleDeal' }));
    await waitFor(() => expect(container.querySelector('[data-fbt-selected-total="true"]')?.textContent).toBe('$52.00'));

    // Partial failure: anchor succeeds, companion rejects -> warning toast listing skipped item.
    (cartApi.addItem as jest.Mock)
      .mockResolvedValueOnce({ data: {} })
      .mockRejectedValueOnce(new Error('Companion unavailable'));

    fireEvent.click(container.querySelector('[data-fbt-add-bundle="true"]') as HTMLButtonElement);
    await waitFor(() => expect(announceSpy).toHaveBeenCalledWith(
      'Added 1 of 2 items. Skipped: Carbon Filter Pack',
      'warning',
    ));

    // Total failure: both reject -> fbtNoneAdded error toast.
    announceSpy.mockClear();
    (cartApi.addItem as jest.Mock)
      .mockRejectedValueOnce(new Error('Failed 1'))
      .mockRejectedValueOnce(new Error('Failed 2'));

    fireEvent.click(container.querySelector('[data-fbt-add-bundle="true"]') as HTMLButtonElement);
    await waitFor(() => expect(announceSpy).toHaveBeenCalledWith(
      'pages.productDetail.fbtNoneAdded',
      'error',
    ));
    } finally {
      announceSpy.mockRestore();
    }
  });

  it('displays PDP loyalty earn preview for guests and signed-in shoppers matching LoyaltyService base rate', async () => {
    const pricedProduct = {
      ...loadedProduct,
      price: 149.9,
      effectivePrice: 149.9,
      stock: 5,
    };
    (productApi.getById as jest.Mock).mockResolvedValue({ data: pricedProduct });
    (getLocalStorageItem as jest.Mock).mockReturnValue(null);
    (hasStoredValue as jest.Mock).mockReturnValue(false);

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="loyalty-location">{`${loc.pathname}${loc.search}`}</div>;
    };

    const guestView = render(
      <MemoryRouter initialEntries={['/products/101']}>
        <LocationProbe />
        <Routes>
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/login" element={<div>Login Page</div>} />
          <Route path="/profile" element={<div>Profile Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const guestCallout = screen.getByTestId('product-loyalty-earn');
    expect(guestCallout).toHaveTextContent('Sign in to earn ~149 Paw Points');
    fireEvent.click(guestCallout);
    await waitFor(() => expect(screen.getByTestId('loyalty-location')).toHaveTextContent('/login'));
    guestView.unmount();

    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'user-jwt' : null));
    (hasStoredValue as jest.Mock).mockImplementation((key?: string) => key === 'token');

    render(
      <MemoryRouter initialEntries={['/products/101']}>
        <LocationProbe />
        <Routes>
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/profile" element={<div>Profile Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const authCallout = screen.getByTestId('product-loyalty-earn');
    expect(authCallout).toHaveTextContent('Earn ~149 Paw Points on this item');
    fireEvent.click(authCallout);
    await waitFor(() => expect(screen.getByTestId('loyalty-location')).toHaveTextContent('/profile?tab=rewards'));
  });

  it('fetches signed-in member tierMultiplier for multiplied PDP earn points and routes guest pill via buildLoginUrlFromWindow', async () => {
    const pricedProduct = {
      ...loadedProduct,
      price: 200,
      effectivePrice: 200,
      stock: 5,
    };
    (productApi.getById as jest.Mock).mockResolvedValue({ data: pricedProduct });
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({
      data: { tier: 'GOLD', tierMultiplier: 1.5, pointsBalance: 800 },
    });

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="loyalty-tier-location">{`${loc.pathname}${loc.search}`}</div>;
    };

    // 1. Signed-in Gold member sees 200 * 1.5 = 300 points.
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'gold-jwt' : null));
    (hasStoredValue as jest.Mock).mockImplementation((key?: string) => key === 'token');

    const goldView = render(
      <MemoryRouter initialEntries={['/products/101']}>
        <LocationProbe />
        <Routes>
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/profile" element={<div>Profile Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    await waitFor(() => {
      expect(screen.getByTestId('product-loyalty-earn')).toHaveTextContent('Earn ~300 Paw Points on this item');
    });
    expect(screen.getByTestId('product-loyalty-earn')).toHaveAttribute('data-loyalty-multiplier', '1.5');
    goldView.unmount();

    // 2. Guest clicking loyalty pill returns to current PDP via buildLoginUrlFromWindow().
    (getLocalStorageItem as jest.Mock).mockReturnValue(null);
    (hasStoredValue as jest.Mock).mockReturnValue(false);
    const previousUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.history.pushState({}, '', '/products/101');
    try {
      render(
        <MemoryRouter initialEntries={['/products/101']}>
          <LocationProbe />
          <Routes>
            <Route path="/products/:id" element={<ProductDetail />} />
            <Route path="/login" element={<div>Login Page</div>} />
          </Routes>
        </MemoryRouter>,
      );

      await screen.findByRole('heading', { name: 'Smart feeder bowl' });
      const guestPill = screen.getByTestId('product-loyalty-earn');
      expect(guestPill).toHaveTextContent('Sign in to earn ~200 Paw Points');
      fireEvent.click(guestPill);
      await waitFor(() => {
        expect(screen.getByTestId('loyalty-tier-location')).toHaveTextContent('/login?redirect=%2Fproducts%2F101');
      });
    } finally {
      window.history.pushState({}, '', previousUrl || '/');
    }
  });

  it('hydrates ?variant= deep links with resolved asset URLs and syncs mobile gallery index', async () => {
    const multiImageVariantProduct = {
      ...loadedProduct,
      imageUrl: '/uploads/bowl-main.jpg',
      images: ['/uploads/bowl-main.jpg', '/uploads/bowl-blue.jpg', '/uploads/bowl-green.jpg'],
      optionGroups: [{ name: 'Color', options: ['White', 'Blue', 'Green'] }],
      variants: [
        { sku: 'BOWL-WHT', options: { Color: 'White' }, price: 120, stock: 5, imageUrl: '/uploads/bowl-main.jpg' },
        { sku: 'BOWL-BLU', options: { Color: 'Blue' }, price: 135, stock: 4, imageUrl: '/uploads/bowl-blue.jpg' },
        { sku: 'BOWL-GRN', options: { Color: 'Green' }, price: 130, stock: 3, imageUrl: '/uploads/bowl-green.jpg' },
      ],
    };
    (productApi.getById as jest.Mock).mockResolvedValue({ data: multiImageVariantProduct });

    const { container } = render(
      <MemoryRouter initialEntries={['/products/101?variant=BOWL-BLU']}>
        <Routes>
          <Route path="/products/:id" element={<ProductDetail />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Blue' })).toHaveAttribute('aria-checked', 'true');
    });

    const activeDot = container.querySelector('.product-mobile-gallery__dot--active');
    const allDots = Array.from(container.querySelectorAll('.product-mobile-gallery__dot'));
    if (allDots.length >= 2) {
      expect(activeDot).toBe(allDots[1]);
    }
    const activeThumb = container.querySelector('.product-thumb--active');
    const allThumbs = Array.from(container.querySelectorAll('.product-thumb'));
    if (allThumbs.length >= 2) {
      expect(activeThumb).toBe(allThumbs[1]);
    }
  });

  it('auto-seeds size calculator from signed-in pet profile and applies recommended size in 1 click', async () => {
    const sizedProduct = {
      ...loadedProduct,
      optionGroups: [{ name: 'Size', options: ['S', 'M', 'L'] }],
      variants: [
        { sku: 'HAR-S', options: { Size: 'S' }, price: 110, stock: 5 },
        { sku: 'HAR-M', options: { Size: 'M' }, price: 120, stock: 6 },
        { sku: 'HAR-L', options: { Size: 'L' }, price: 130, stock: 4 },
      ],
    };
    (productApi.getById as jest.Mock).mockResolvedValue({ data: sizedProduct });
    (petProfileApi.getMine as jest.Mock).mockResolvedValueOnce({
      data: [{ id: 12, name: 'Luna', petType: 'DOG', breed: 'Beagle', weight: 12, size: 'MEDIUM' }],
    });
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'pet-jwt' : null));
    (hasStoredValue as jest.Mock).mockImplementation((key?: string) => key === 'token');

    try {
      const { container } = render(
        <MemoryRouter initialEntries={['/products/101']}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetail />} />
          </Routes>
        </MemoryRouter>,
      );

      await screen.findByRole('heading', { name: 'Smart feeder bowl' });
      const callout = await waitFor(() => {
        const node = container.querySelector('[data-pet-auto-fit="true"]');
        expect(node).toBeTruthy();
        return node as HTMLElement;
      });
      expect(callout).toHaveTextContent('Recommended for Luna');
      expect(callout).toHaveTextContent('Based on Luna (12 kg): recommended size M');

      const breedInput = screen.getByLabelText('pages.productDetail.sizeCalculatorBreed: Smart feeder bowl') as HTMLInputElement;
      const weightInput = screen.getByLabelText('pages.productDetail.sizeCalculatorWeight: Smart feeder bowl') as HTMLInputElement;
      expect(breedInput.value).toBe('Beagle');
      expect(weightInput.value).toBe('12');

      const applyButton = screen.getByRole('button', { name: 'Select size M: Smart feeder bowl' });
      fireEvent.click(applyButton);
      expect(screen.getByRole('radio', { name: 'M' })).toHaveAttribute('aria-checked', 'true');
    } finally {
      (getLocalStorageItem as jest.Mock).mockReturnValue(null);
      (hasStoredValue as jest.Mock).mockReturnValue(false);
    }
  });

  it('appends unique variant-only photos in normalizeProductImages and pauses rotation on variant selection', async () => {
    const variantOnlyUrl = 'https://cdn.example.com/variant-teal.jpg';
    const variantProduct = {
      ...loadedProduct,
      images: ['https://cdn.example.com/main.jpg'],
      optionGroups: [{ name: 'Color', options: ['Sand', 'Teal'] }],
      variants: [
        { sku: 'CLR-SAND', options: { Color: 'Sand' }, price: 24, stock: 5, imageUrl: 'https://cdn.example.com/main.jpg' },
        { sku: 'CLR-TEAL', options: { Color: 'Teal' }, price: 26, stock: 4, imageUrl: variantOnlyUrl },
      ],
    };

    const normalized = normalizeProductImages(variantProduct);
    expect(normalized).toContain(variantOnlyUrl);
    expect(normalized.filter((url) => url === 'https://cdn.example.com/main.jpg')).toHaveLength(1);

    (productApi.getById as jest.Mock).mockResolvedValue({ data: variantProduct });

    const { container } = render(
      <MemoryRouter initialEntries={['/products/101?variant=CLR-TEAL']}>
        <Routes>
          <Route path="/products/:id" element={<ProductDetail />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Teal' })).toHaveAttribute('aria-checked', 'true');
    });
    const mobileSlides = container.querySelectorAll('.product-mobile-gallery__slide');
    expect(mobileSlides.length).toBeGreaterThanOrEqual(2);
    const pauseButton = container.querySelector('.product-gallery-controls__pause');
    expect(pauseButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders multi-pet switcher when 2+ pets exist and updates fit guidance and calculator on switch', async () => {
    const sizedProduct = {
      ...loadedProduct,
      optionGroups: [{ name: 'Size', options: ['S', 'M', 'L'] }],
      variants: [
        { sku: 'HAR-S', options: { Size: 'S' }, price: 110, stock: 5 },
        { sku: 'HAR-M', options: { Size: 'M' }, price: 120, stock: 6 },
        { sku: 'HAR-L', options: { Size: 'L' }, price: 130, stock: 4 },
      ],
    };
    (productApi.getById as jest.Mock).mockResolvedValue({ data: sizedProduct });
    (petProfileApi.getMine as jest.Mock).mockResolvedValueOnce({
      data: [
        { id: 12, name: 'Luna', petType: 'DOG', breed: 'Beagle', weight: 12, size: 'MEDIUM' },
        { id: 13, name: 'Max', petType: 'DOG', breed: 'Labrador', weight: 28, size: 'LARGE' },
      ],
    });
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'multi-pet-jwt' : null));
    (hasStoredValue as jest.Mock).mockImplementation((key?: string) => key === 'token');

    try {
      const { container } = render(
        <MemoryRouter initialEntries={['/products/101']}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetail />} />
          </Routes>
        </MemoryRouter>,
      );

      await screen.findByRole('heading', { name: 'Smart feeder bowl' });
      const switcher = await waitFor(() => {
        const node = container.querySelector('[data-pet-switcher="true"]');
        expect(node).toBeTruthy();
        return node as HTMLElement;
      });
      expect(switcher).toHaveAttribute('aria-label', 'Check fit for another pet');
      expect(container.querySelector('[data-pet-auto-fit="true"]')).toHaveTextContent('Recommended for Luna');

      fireEvent.click(screen.getByRole('button', { name: 'Max' }));
      await waitFor(() => {
        expect(container.querySelector('[data-pet-auto-fit="true"]')).toHaveTextContent('Recommended for Max');
      });
      const breedInput = screen.getByLabelText('pages.productDetail.sizeCalculatorBreed: Smart feeder bowl') as HTMLInputElement;
      const weightInput = screen.getByLabelText('pages.productDetail.sizeCalculatorWeight: Smart feeder bowl') as HTMLInputElement;
      expect(breedInput.value).toBe('Labrador');
      expect(weightInput.value).toBe('28');
    } finally {
      (getLocalStorageItem as jest.Mock).mockReturnValue(null);
      (hasStoredValue as jest.Mock).mockReturnValue(false);
    }
  });

  it('toggles compare in-place on PDP without navigating away to /compare', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    let compared = false;
    (isProductCompared as jest.Mock).mockImplementation(() => compared);
    (addCompareProduct as jest.Mock).mockImplementation(() => {
      compared = true;
      return { status: 'added', ids: [101] };
    });
    (removeCompareProduct as jest.Mock).mockImplementation(() => {
      compared = false;
      return [];
    });
    const LocationProbe = () => {
      const loc = useLocation();
      return <span data-testid="pdp-location">{loc.pathname}</span>;
    };

    render(
      <MemoryRouter initialEntries={['/products/101']}>
        <LocationProbe />
        <Routes>
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/compare" element={<div>Compare Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const compareButtons = screen.getAllByRole('button', { name: /pages\.productList\.compare: Smart feeder bowl/i });
    fireEvent.click(compareButtons[0]);

    expect(addCompareProduct).toHaveBeenCalledWith(expect.objectContaining({ id: 101 }));
    expect(screen.getByTestId('pdp-location')).toHaveTextContent('/products/101');

    const activeCompareButtons = await screen.findAllByRole('button', { name: /pages\.productList\.viewCompare: Smart feeder bowl/i });
    fireEvent.click(activeCompareButtons[0]);
    expect(removeCompareProduct).toHaveBeenCalledWith(101);
    expect(screen.getByTestId('pdp-location')).toHaveTextContent('/products/101');
  });

  it('supports Q&A All/Answered filter pills, one-click starter chips, and semantic h2 heading', async () => {
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    (questionApi.getByProduct as jest.Mock).mockResolvedValue({
      data: [
        { id: 1, productId: 101, question: 'Is it dishwasher safe?', answer: 'Yes, top rack safe.', createdAt: '2026-05-01T10:00:00Z' },
        { id: 2, productId: 101, question: 'Does it include a battery backup?', answer: '', createdAt: '2026-05-02T10:00:00Z' },
      ],
    });

    renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const scrollWarmupListener = (addAppScrollListener as jest.Mock).mock.calls[0]?.[0] as (() => void) | undefined;
    if (scrollWarmupListener) {
      act(() => {
        scrollWarmupListener();
      });
    }

    await screen.findByText('Is it dishwasher safe?');
    expect(screen.getByRole('heading', { level: 2, name: 'pages.ask.title' })).toBeInTheDocument();

    const answeredFilter = screen.getByRole('button', { name: 'Answered (1)' });
    fireEvent.click(answeredFilter);
    expect(answeredFilter).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Is it dishwasher safe?')).toBeInTheDocument();
    expect(screen.queryByText('Does it include a battery backup?')).not.toBeInTheDocument();

    const allFilter = screen.getByRole('button', { name: 'All (2)' });
    fireEvent.click(allFilter);
    expect(screen.getByText('Does it include a battery backup?')).toBeInTheDocument();

    const startersGroup = screen.getByTestId('product-qa-starters');
    expect(startersGroup.querySelectorAll('[data-qa-starter]')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: "Which size fits my pet's weight and measurements?" }));
    const textarea = screen.getByLabelText('pages.ask.title: Smart feeder bowl') as HTMLTextAreaElement;
    expect(textarea.value).toBe("Which size fits my pet's weight and measurements?");
  });

  it('supports Q&A helpful upvote toggling and sorting by most helpful', async () => {
    (hasStoredValue as jest.Mock).mockReturnValue(true);
    (productApi.getById as jest.Mock).mockResolvedValue({ data: loadedProduct });
    (questionApi.getByProduct as jest.Mock).mockImplementation((_id: number, params?: { sort?: string }) => {
      if (params?.sort === 'helpful') {
        return Promise.resolve({
          data: [
            { id: 12, productId: 101, question: 'Does it fit giant breeds?', answer: 'Yes, up to 40kg.', createdAt: '2026-05-02T10:00:00Z', helpfulCount: 9, userHasVotedHelpful: false },
            { id: 11, productId: 101, question: 'Is it loud?', answer: 'Very quiet.', createdAt: '2026-05-01T10:00:00Z', helpfulCount: 1, userHasVotedHelpful: false },
          ],
        });
      }
      return Promise.resolve({
        data: [
          { id: 11, productId: 101, question: 'Is it loud?', answer: 'Very quiet.', createdAt: '2026-05-01T10:00:00Z', helpfulCount: 1, userHasVotedHelpful: false },
          { id: 12, productId: 101, question: 'Does it fit giant breeds?', answer: 'Yes, up to 40kg.', createdAt: '2026-05-02T10:00:00Z', helpfulCount: 9, userHasVotedHelpful: false },
        ],
      });
    });
    (questionApi.toggleHelpful as jest.Mock).mockResolvedValueOnce({
      data: { questionId: 11, helpfulCount: 2, helpful: true },
    });

    renderProductDetail();
    await screen.findByRole('heading', { name: 'Smart feeder bowl' });
    const scrollWarmupListener = (addAppScrollListener as jest.Mock).mock.calls[0]?.[0] as (() => void) | undefined;
    if (scrollWarmupListener) {
      act(() => {
        scrollWarmupListener();
      });
    }

    await screen.findByText('Is it loud?');
    const voteBtn = screen.getByRole('button', { name: /pages\.review\.helpfulCount: Is it loud\?/i });
    fireEvent.click(voteBtn);

    await waitFor(() => {
      expect(questionApi.toggleHelpful).toHaveBeenCalledWith(11);
    });
    await screen.findByRole('button', { name: /pages\.review\.helpfulCount: Is it loud\?/i });

    const sortTrigger = screen.getByRole('button', { name: /pages\.productDetail\.qaSortLabel/i });
    fireEvent.click(sortTrigger);
    fireEvent.click(await screen.findByRole('option', { name: 'pages.productDetail.qaSortHelpful' }));

    await waitFor(() => {
      expect(questionApi.getByProduct).toHaveBeenCalledWith(
        101,
        expect.objectContaining({ sort: 'helpful' }),
      );
    });
    (hasStoredValue as jest.Mock).mockReturnValue(false);
  });

  it('renders Round 11 pet nutrition callout, pet fit assessment, supply estimate, and nutrition Q&A starters for consumable food products', async () => {
    clearPetProfilesCache();
    const foodProduct = {
      ...loadedProduct,
      id: 303,
      name: 'Grain-Free Salmon Adult Cat Kibble 2kg',
      description: 'Complete adult cat nutrition with salmon protein and omega support',
      categoryId: 1,
      specifications: {
        Species: 'Cat',
        'Life Stage': 'Adult',
        Protein: '36% Salmon',
        Allergens: 'Grain-Free',
        Weight: '2 kg',
      },
      optionGroups: [],
      variants: [],
    };
    (productApi.getById as jest.Mock).mockResolvedValue({ data: foodProduct });
    (petProfileApi.getMine as jest.Mock).mockResolvedValueOnce({
      data: [{ id: 18, name: 'Mochi', petType: 'CAT', breed: 'Siamese', birthday: '2022-05-01', weight: 4.5, size: 'SMALL' }],
    });
    (getLocalStorageItem as jest.Mock).mockImplementation((key: string) => (key === 'token' ? 'pet-food-jwt' : null));
    (hasStoredValue as jest.Mock).mockImplementation((key?: string) => key === 'token');

    try {
      const { container } = render(
        <MemoryRouter initialEntries={['/products/303']}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetail />} />
          </Routes>
        </MemoryRouter>,
      );

      await screen.findByRole('heading', { name: 'Grain-Free Salmon Adult Cat Kibble 2kg' });
      const specCallout = await screen.findByTestId('pdp-pet-spec-callout');
      expect(specCallout).toHaveTextContent('36% Salmon');
      expect(specCallout).toHaveTextContent('petDomain.grainFreeTag');

      const fitSummary = await screen.findByTestId('pdp-pet-fit-summary');
      expect(fitSummary).toHaveTextContent('petDomain.fitGreat');
      expect(fitSummary).toHaveTextContent('petDomain.reasons.speciesMatch');

      const supplyHint = await screen.findByTestId('pdp-pet-supply-hint');
      expect(supplyHint).toHaveTextContent('petDomain.supplyFood');

      expect(container.querySelector('[data-qa-starter="nutrition"]')).toBeTruthy();
      expect(container.querySelector('[data-qa-starter="feeding"]')).toBeTruthy();
    } finally {
      (getLocalStorageItem as jest.Mock).mockReset();
      (hasStoredValue as jest.Mock).mockReturnValue(false);
    }
  });
});
