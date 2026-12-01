import fs from 'fs';
import path from 'path';

const readHomeSource = () => fs.readFileSync(path.join(__dirname, 'Home.tsx'), 'utf8');
const readHomeCatalogHook = () => fs.readFileSync(path.join(__dirname, '..', 'hooks', 'useHomeCatalog.ts'), 'utf8');
const readHomeActionsHook = () => fs.readFileSync(path.join(__dirname, '..', 'hooks', 'useHomeProductActions.ts'), 'utf8');
const readHomeSurface = () => [
  readHomeSource(),
  fs.readFileSync(path.join(__dirname, 'homeHelpers.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'homeShellStates.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'homeFirstFoldPanels.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'homeProductPanels.tsx'), 'utf8'),
  readHomeCatalogHook(),
  readHomeActionsHook(),
].join('\n');
const homeSource = readHomeSurface();
const homePageSource = readHomeSource();
const homeCatalogSource = readHomeCatalogHook();

describe('Home render memoization contracts', () => {
  it('keeps Home network loaders cancellable when their lifecycle ends', () => {
    expect(homeCatalogSource).toContain("import { categoryApi, createApiAbortController, productApi, wishlistApi } from '../api';");
    expect(homeCatalogSource).toContain('productApi.getAll(undefined, undefined, undefined, { page: 0, size: HOME_PRODUCT_PAGE_SIZE }, { signal: abortController.signal })');
    expect(homeCatalogSource).toContain('productApi.getFeatured(HOME_FEATURED_LIMIT, { signal: abortController.signal })');
    expect(homeCatalogSource).toContain('productApi.getPersonalizedRecommendations({ signal: abortController.signal })');
    expect(homeCatalogSource).toContain('productApi.getByIds(recentProductIds, { signal: abortController.signal })');
    expect(homeCatalogSource).toContain('abortController.abort();');
  });

  it('cancels Home pet gallery refreshes when idle work is superseded or unmounted', () => {
    expect(homeSource).toContain("import React, { useCallback, useEffect, useRef } from 'react';");
    expect(homeSource).toContain("import { cartApi, createApiAbortController, petGalleryApi, productApi, wishlistApi } from '../api';");
    expect(homeSource).toContain('petGalleryApi.getAll(false, { signal: abortController.signal })');
    expect(homeSource).toContain('petGalleryApi.getQuota(false, { signal: abortController.signal })');
    expect(homeSource).toContain('const isCurrentRequest = () => mountedRef.current');
    expect(homeSource).toContain('petGalleryAbortRef.current?.abort();');
    expect(homeSource).toContain('if (!isCurrentRequest()) return;');
    expect(homeSource).toContain('if (abortController.signal.aborted) throw error;');
  });

  it('filters storage updates to product-view preference changes only', () => {
    const storageEffectStart = homeCatalogSource.indexOf('const handlePreferencesUpdated = (event?: Event) => {');
    const storageEffect = homeCatalogSource.slice(storageEffectStart, homeCatalogSource.indexOf('};', storageEffectStart));

    expect(homeCatalogSource).toContain("import { PRODUCT_VIEW_PREFERENCES_KEY, loadProductViewPreferences } from '../utils/productViewPreferences';");
    expect(homePageSource).toContain("import { clearProductViewHistory, loadProductViewPreferences } from '../utils/productViewPreferences';");
    expect(homePageSource).toContain("from '../hooks/useHomeCatalog'");
    expect(storageEffectStart).toBeGreaterThan(-1);
    expect(storageEffect).toContain('event instanceof StorageEvent && event.key && event.key !== PRODUCT_VIEW_PREFERENCES_KEY');
    expect(storageEffect).toContain('setViewPreferences(loadProductViewPreferences());');
    expect(homeCatalogSource).toContain("window.addEventListener('shop:product-view-preferences-updated', handlePreferencesUpdated);");
    expect(homeCatalogSource).toContain("window.addEventListener('storage', handlePreferencesUpdated);");
  });

  it('keeps expensive and reusable Home derived collections memoized', () => {
    expect(homeSource).not.toContain('EMPTY_OBJECT');
    expect(homeSource).not.toContain('EMPTY_PRODUCT_IDS');
    expect(homeSource).not.toContain('EMPTY_PRODUCT_MAP');
    expect(homeSource).not.toContain('promotionMap');
    expect(homeSource).not.toContain('homeProductIds');

    expect(homeSource).toMatch(/const promoProducts = useMemo\(/);
    expect(homeSource).toMatch(/const bestSellers = useMemo\(/);
    expect(homeSource).toMatch(/const discoveryProducts = useMemo\(/);
    expect(homeSource).toMatch(/const localPersonalizedProducts = useMemo\(/);
    expect(homeSource).toMatch(/const personalizedDisplayProducts = useMemo\(/);
    expect(homeSource).toMatch(/const personalizedDisplayMetrics = useMemo\(/);
    expect(homeSource).toContain('const personalizedReadyProducts = personalizedDisplayMetrics.readyProducts;');
    expect(homeSource).toContain('const personalizedDealCount = personalizedDisplayMetrics.dealCount;');
    expect(homeSource).toMatch(/const visibleDiscoveryProducts = useMemo\(/);
    expect(homeSource).toMatch(/const categoryTiles = useMemo\(/);
    // Dead hero props must not be computed or forwarded to HomeHeroSection.
    expect(homePageSource).not.toContain('heroSpotlights');
    expect(homePageSource).not.toContain('heroCategoryTiles');
    expect(homePageSource).not.toContain('bestSellersCount={');
    expect(homePageSource).not.toContain('displayCategoryRootsCount={');
    expect(homePageSource).not.toContain('promoProductsCount={');
  });

  it('keeps local pet gallery fallback media off third-party image hosts', () => {
    expect(homeSource).toContain('const petGalleryImageFallback = imageFallbacks.media;');
    expect(homeSource).toContain('return petGalleryImageFallback');
    expect(homeSource).toContain("publicAssetUrl('/assets/home/hero-dog.webp')");
    expect(homeSource).toContain('resolvePetGalleryImage');
    expect(homeSource).not.toContain('images.unsplash.com');
    expect(homeSource).not.toContain('unsplash.com');
  });

  it('keeps the Home loading state populated with accessible skeleton content', () => {
    expect(homePageSource).toContain('<HomeLoadingShell');
    expect(homePageSource).toContain("from './homeShellStates'");
    expect(homeSource).toContain("import { HeroSkeleton, ProductCardSkeleton, StatsStripSkeleton } from '../components/SkeletonLoader';");
    expect(homeSource).toContain('export const HomeLoadingShell');
    expect(homeSource).toContain('aria-busy="true"');
    expect(homeSource).toContain('role="status"');
    expect(homeSource).toContain('aria-live="polite"');
    expect(homeSource).toContain("aria-label={t('common.loading')}");
    expect(homeSource).toContain('<HeroSkeleton />');
    expect(homeSource).toContain('<StatsStripSkeleton />');
    expect(homeSource).toContain('<ProductCardSkeleton count={8} />');
    expect(homeSource).toContain('className="shopee-hero__asideSkeleton shimmer"');
    expect(homeSource).toContain('className="shopee-loading-products"');
  });

  it('keeps discovery infinite scroll announced and keyboard reachable', () => {
    expect(homeSource).toContain('home.discoveryShowing');
    expect(homeSource).toContain('home.discoveryLoadMore');
    expect(homeSource).toContain('shopee-discovery__status');
    expect(homeSource).toContain('role="list"');
    expect(homeSource).toContain('role="listitem"');
    expect(homeSource).toContain('shopee-load-more__button');
  });

  it('does not announce the idle discovery load-more control as a busy loading region', () => {
    const panels = fs.readFileSync(path.join(__dirname, 'homeProductPanels.tsx'), 'utf8');
    const loadMoreIndex = panels.indexOf('className="shopee-load-more"');
    const loadMoreRegion = panels.slice(loadMoreIndex, panels.indexOf('</div>', loadMoreIndex));

    expect(loadMoreIndex).toBeGreaterThan(-1);
    // Load-more only slices an already-fetched array, so the wrapper must not
    // claim a permanent busy status or render a perpetual spinner.
    expect(loadMoreRegion).not.toContain('aria-busy');
    expect(loadMoreRegion).not.toContain('role="status"');
    expect(loadMoreRegion).not.toContain('home-spinner');
    expect(loadMoreRegion).not.toContain('home.discoveryLoadingMore');
    expect(panels).not.toContain('home.discoveryLoadingMore');
    // The real count status region above the grid stays the announced surface.
    expect(panels).toContain('className="shopee-discovery__status"');
  });

  it('uses ShopPopconfirm instead of native window.confirm and avoids nested main landmarks on Home', () => {
    const panels = fs.readFileSync(path.join(__dirname, 'homeProductPanels.tsx'), 'utf8');
    const shellStates = fs.readFileSync(path.join(__dirname, 'homeShellStates.tsx'), 'utf8');

    expect(homePageSource).not.toContain('window.confirm');
    expect(homePageSource).not.toContain('<main');
    expect(shellStates).not.toContain('<main');
    expect(panels).toContain('<ShopPopconfirm');
    expect(panels).toContain("title={t('home.clearRecentlyViewedConfirm')}");
  });
});
