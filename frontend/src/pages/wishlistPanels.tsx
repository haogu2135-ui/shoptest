import React from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopModal from '../components/ShopModal';
import ShopSelect from '../components/ShopSelect';
import ShopSkeleton from '../components/ShopSkeleton';
import type { ProductPublic, ProductVariant, WishlistItem, WishlistSummaryResponse } from '../types';
import { buildLoginUrl } from '../utils/authRedirect';
import { dispatchDomEvent } from '../utils/domEvents';
import { getOptionValueStockState, type ProductOptionGroup } from '../utils/productOptions';
import {
  resolveVariantSwatchColor,
  resolveVariantSwatchLabel,
  VARIANT_SWATCH_COLOR_MAP,
} from '../utils/variantSwatches';
import PageError from '../components/PageError';
import PageEmpty from '../components/PageEmpty';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import { ProductCardSkeleton } from '../components/SkeletonLoader';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import {
  WISHLIST_LOGIN_REQUIRED_MESSAGE_KEY,
  getLowStockCount,
  getWishlistCurrentPrice,
  getWishlistDiscountPercent,
  getWishlistOriginalPrice,
  isPurchasable,
  resolveWishlistImage,
  wishlistImageFallback,
  type WishlistStats,
  type WishlistGroups,
  type WishlistTranslate,
} from './wishlistHelpers';

export type WishlistStatusFilter = 'all' | 'ready' | 'options' | 'lowStock' | 'onSale' | 'unavailable';
export type WishlistSortOption = 'saved' | 'priceAsc' | 'priceDesc' | 'lowStock';

export type WishlistAction = {
  tone?: string;
  title?: string;
  text?: string;
  label: string;
  action: () => void;
  disabled: boolean;
};

export type WishlistPanelsProps = {
  t: WishlistTranslate;
  language: string;
  navigate: NavigateFunction;
  formatMoney: (value?: number | null) => string;
  items: WishlistItem[];
  filteredItems: WishlistItem[];
  query: string;
  setQuery: (value: string) => void;
  matchCount: number;
  facets: WishlistGroups;
  statusFilter: WishlistStatusFilter;
  setStatusFilter: (filter: WishlistStatusFilter) => void;
  sortBy: WishlistSortOption;
  setSortBy: (sort: WishlistSortOption) => void;
  loading: boolean;
  loadError: string | null;
  directAddItems: WishlistItem[];
  wishlistStats: WishlistStats;
  wishlistSummary?: WishlistSummaryResponse | null;
  featuredWishlistItem?: WishlistItem;
  recoveryText: string;
  recoveryAction: WishlistAction;
  wishlistNextAction: WishlistAction;
  addAllToCartActionLabel: string;
  clearUnavailableActionLabel: string;
  clearAllActionLabel: string;
  recoveryActionLabel: string;
  wishlistNextActionLabel: string;
  wishlistBrowseActionLabel: string;
  addingAllToCart: boolean;
  clearingAll: boolean;
  actionsDisabledByStaleData: boolean;
  removingProductIds: number[];
  wishlistProductName: (item: WishlistItem) => string;
  fetchWishlist: () => void;
  handleAddAllToCart: () => void;
  handleAddToCart: (productId: number) => void;
  handleRemove: (productId: number) => void;
  clearUnavailableItems: () => void;
  handleClearWishlist: () => void;
  variantPickerItem: WishlistItem | null;
  variantPickerProduct: ProductPublic | null;
  variantPickerLoading: boolean;
  variantPickerOptionGroups: ProductOptionGroup[];
  variantPickerVariants: ProductVariant[];
  variantPickerSelectedOptions: Record<string, string>;
  variantPickerSelectedIndex: number | null;
  variantPickerMatchedVariant: ProductVariant | null;
  variantPickerError: string | null;
  variantPickerSubmitting: boolean;
  openVariantPicker: (item: WishlistItem) => void;
  closeVariantPicker: () => void;
  handleSelectVariantOption: (groupName: string, value: string) => void;
  handleSelectVariantDirect: (index: number) => void;
  handleConfirmVariantPicker: () => void;
};

const resolveOptionColorDot = (groupName: string, value: string): string | null => {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return null;
  if (VARIANT_SWATCH_COLOR_MAP[normalized]) return VARIANT_SWATCH_COLOR_MAP[normalized];
  if (/color|colour|颜色|色/i.test(groupName)) {
    for (const [token, hex] of Object.entries(VARIANT_SWATCH_COLOR_MAP)) {
      if (normalized.includes(token)) return hex;
    }
  }
  return null;
};

const renderReadiness = (item: WishlistItem, t: WishlistTranslate) => {
  const purchasable = isPurchasable(item);
  const lowStockCount = purchasable ? getLowStockCount(item) : undefined;
  const ready = purchasable && !item.requiresSelection;
  return (
    <div className="wishlist-page__readiness">
      <span className={ready ? 'wishlist-page__readinessPill wishlist-page__readinessPill--ready' : 'wishlist-page__readinessPill'}>
        <ShopIcon path={ready ? SI.checkCircle : purchasable ? SI.settings : SI.alert} />
        {ready ? t('pages.wishlist.cardReady') : purchasable ? t('pages.wishlist.cardNeedsOptions') : t('pages.wishlist.cardUnavailable')}
      </span>
      {lowStockCount !== undefined ? (
        <span className="wishlist-page__readinessPill wishlist-page__readinessPill--alert">
          <ShopIcon path={SI.thunder} />
          {t('pages.wishlist.lowStockLeft', { count: lowStockCount })}
        </span>
      ) : null}
    </div>
  );
};

const primaryAction = (
  item: WishlistItem,
  t: WishlistTranslate,
  openVariantPicker: (item: WishlistItem) => void,
  actionsDisabledByStaleData: boolean,
  handleAddToCart: (productId: number) => void,
  wishlistProductName: (item: WishlistItem) => string,
) => {
  const productName = wishlistProductName(item);
  if (item.requiresSelection) {
    const selectActionLabel = `${t('pages.wishlist.selectOptions')}: ${productName}`;
    return (
      <ShopButton
        type="primary"
        icon={<ShopIcon path={SI.settings} />}
        className="wishlist-page__primaryAction"
        block
        disabled={!isPurchasable(item) || actionsDisabledByStaleData}
        aria-label={selectActionLabel}
        title={selectActionLabel}
        onClick={() => openVariantPicker(item)}
      >
        {t('pages.wishlist.selectOptions')}
      </ShopButton>
    );
  }
  const addActionLabel = `${t('pages.productList.addToCart')}: ${productName}`;
  return (
    <ShopButton
      type="primary"
      icon={<ShopIcon path={SI.cart} />}
      className="wishlist-page__primaryAction"
      block
      disabled={!isPurchasable(item) || actionsDisabledByStaleData}
      aria-label={addActionLabel}
      title={addActionLabel}
      onClick={() => handleAddToCart(item.productId)}
    >
      {t('pages.productList.addToCart')}
    </ShopButton>
  );
};

export const WishlistAuthGate: React.FC<{
  t: WishlistTranslate;
  language: string;
  navigate: NavigateFunction;
  wishlistBrowseActionLabel: string;
}> = ({ t, language, navigate, wishlistBrowseActionLabel }) => {
  const loginLabel = t('pages.wishlist.authGateLogin');
  const registerLabel = t('pages.wishlist.authGateRegister');
  return (
    <div
      className={`wishlist-page wishlist-page--${language} wishlist-page--empty wishlist-page--authGate`}
      data-auth-gate={WISHLIST_LOGIN_REQUIRED_MESSAGE_KEY}
    >
      <PageEmpty
        className="wishlist-page__authGate"
        description={(
          <div className="wishlist-page__emptyCopy">
            <h1 className="wishlist-page__title">{t('pages.wishlist.authGateTitle')}</h1>
            <div className="wishlist-page__emptyHint">{t('pages.wishlist.authGateHint')}</div>
          </div>
        )}
        actions={[
          {
            key: 'login',
            label: loginLabel,
            onClick: () => navigate(buildLoginUrl('/wishlist')),
          },
          {
            key: 'register',
            label: registerLabel,
            onClick: () => navigate('/register?redirect=%2Fwishlist'),
            type: 'default',
          },
          {
            key: 'browse',
            label: wishlistBrowseActionLabel,
            onClick: () => navigate('/products'),
            type: 'default',
          },
          {
            key: 'coupons',
            label: t('pages.wishlist.emptyCoupons'),
            onClick: () => navigate('/coupons'),
            type: 'default',
          },
        ]}
      />
    </div>
  );
};

export const WishlistLoadingShell: React.FC<{ t: WishlistTranslate }> = ({ t }) => (
  <div
    className="wishlist-page__loading"
    role="status"
    aria-live="polite"
    aria-busy="true"
    aria-label={t('common.loading')}
  >
    <h1 className="wishlist-page__title">{t('pages.wishlist.pageTitle')}</h1>
    <div className="wishlist-page__spinner--skeleton">
      <ProductCardSkeleton count={6} />
    </div>
  </div>
);

export const WishlistLoadErrorShell: React.FC<{
  t: WishlistTranslate;
  language: string;
  loadError: string;
  wishlistBrowseActionLabel: string;
  fetchWishlist: () => void;
  navigate: NavigateFunction;
}> = ({ t, language, loadError, wishlistBrowseActionLabel, fetchWishlist, navigate }) => (
  <div className={`wishlist-page wishlist-page--${language} wishlist-page--empty`}>
    <h1 className="wishlist-page__title">{t('pages.wishlist.pageTitle')}</h1>
    <div data-wishlist-load-recovery="true">
      <PageError
        className="wishlist-page__loadAlert"
        title={t('pages.wishlist.loadErrorTitle')}
        description={loadError}
        actions={[
          {
            key: 'retry',
            label: t('common.retry'),
            onClick: fetchWishlist,
            type: 'primary',
          },
          {
            key: 'browse',
            label: wishlistBrowseActionLabel,
            onClick: () => navigate('/products'),
            type: 'default',
          },
          {
            key: 'coupons',
            label: t('pages.productList.loadRecoveryCoupons'),
            onClick: () => navigate('/coupons'),
            type: 'default',
          },
          {
            key: 'pet-finder',
            label: t('pages.productDetail.notFoundPetFinder'),
            onClick: () => navigate('/pet-finder'),
            type: 'default',
          },
          {
            key: 'support',
            label: t('pages.productList.loadRecoverySupport'),
            onClick: () => dispatchDomEvent('shop:open-support'),
            type: 'default',
          },
        ]}
      />
    </div>
  </div>
);

export const WishlistEmptyShell: React.FC<{
  t: WishlistTranslate;
  language: string;
  wishlistBrowseActionLabel: string;
  navigate: NavigateFunction;
}> = ({ t, language, wishlistBrowseActionLabel, navigate }) => (
  <div className={`wishlist-page wishlist-page--${language} wishlist-page--empty`}>
    <PageEmpty
      className="wishlist-page__emptyPanel"
      description={(
        <div className="wishlist-page__emptyCopy">
          <h1 className="wishlist-page__title">{t('pages.wishlist.empty')}</h1>
          <div className="wishlist-page__emptyHint">{t('pages.wishlist.emptyHint')}</div>
        </div>
      )}
      actions={[
        {
          key: 'browse',
          label: wishlistBrowseActionLabel,
          onClick: () => navigate('/products'),
        },
        {
          key: 'coupons',
          label: t('pages.wishlist.emptyCoupons'),
          onClick: () => navigate('/coupons'),
          type: 'default',
        },
        {
          key: 'pet-finder',
          label: t('pages.wishlist.emptyPetFinder'),
          onClick: () => navigate('/pet-finder'),
          type: 'default',
        },
      ]}
    />
  </div>
);

export const WishlistMainPanels: React.FC<WishlistPanelsProps> = ({
  t,
  language,
  navigate,
  formatMoney,
  items,
  filteredItems,
  query,
  setQuery,
  matchCount,
  facets,
  statusFilter,
  setStatusFilter,
  sortBy,
  setSortBy,
  loading,
  loadError,
  directAddItems,
  wishlistStats,
  wishlistSummary = null,
  featuredWishlistItem,
  wishlistNextAction,
  addAllToCartActionLabel,
  clearUnavailableActionLabel,
  clearAllActionLabel,
  wishlistNextActionLabel,
  addingAllToCart,
  clearingAll,
  actionsDisabledByStaleData,
  removingProductIds,
  wishlistProductName,
  fetchWishlist,
  handleAddAllToCart,
  handleAddToCart,
  handleRemove,
  clearUnavailableItems,
  handleClearWishlist,
  variantPickerItem,
  variantPickerProduct,
  variantPickerLoading,
  variantPickerOptionGroups,
  variantPickerVariants,
  variantPickerSelectedOptions,
  variantPickerSelectedIndex,
  variantPickerMatchedVariant,
  variantPickerError,
  variantPickerSubmitting,
  openVariantPicker,
  closeVariantPicker,
  handleSelectVariantOption,
  handleSelectVariantDirect,
  handleConfirmVariantPicker,
}) => {
  const displaySavings = wishlistSummary && Number.isFinite(Number(wishlistSummary.totalSavings)) && Number(wishlistSummary.totalSavings) > 0
    ? Number(wishlistSummary.totalSavings)
    : wishlistStats.totalSavings;
  const scoped = Boolean(query.trim()) || statusFilter !== 'all';
  const batchLabel = scoped ? t('pages.wishlist.moveVisible', { count: directAddItems.length }) : addAllToCartActionLabel;
  const mobileLabel = wishlistNextAction.tone === 'ready'
    ? t('pages.wishlist.moveVisible', { count: directAddItems.length })
    : wishlistNextAction.label;
  const onSaleDisplayCount = facets.onSaleItems.length;
  const filterPills: Array<{
    key: WishlistStatusFilter;
    label: string;
    tone: 'default' | 'green' | 'blue' | 'orange' | 'red';
    visible: boolean;
  }> = [
    {
      key: 'all',
      label: t('pages.wishlist.filterAll', { count: matchCount }),
      tone: 'default',
      visible: true,
    },
    {
      key: 'ready',
      label: t('pages.wishlist.filterReady', { count: facets.directAddItems.length }),
      tone: 'green',
      visible: true,
    },
    {
      key: 'options',
      label: t('pages.wishlist.filterOptions', { count: facets.optionItems.length }),
      tone: 'blue',
      visible: facets.optionItems.length > 0 || statusFilter === 'options',
    },
    {
      key: 'lowStock',
      label: t('pages.wishlist.filterLowStock', { count: facets.lowStockItems.length }),
      tone: 'orange',
      visible: facets.lowStockItems.length > 0 || statusFilter === 'lowStock',
    },
    {
      key: 'onSale',
      label: t('pages.wishlist.filterOnSale', { count: onSaleDisplayCount }),
      tone: 'orange',
      visible: onSaleDisplayCount > 0 || statusFilter === 'onSale',
    },
    {
      key: 'unavailable',
      label: t('pages.wishlist.filterUnavailable', { count: facets.unavailableItems.length }),
      tone: 'red',
      visible: facets.unavailableItems.length > 0 || statusFilter === 'unavailable',
    },
  ];

  const variantPickerName = variantPickerItem ? wishlistProductName(variantPickerItem) : '';
  const variantPickerPrice = variantPickerMatchedVariant
    ? variantPickerMatchedVariant.price
    : (variantPickerProduct?.effectivePrice ?? variantPickerProduct?.price ?? variantPickerItem?.productPrice ?? 0);
  const variantPickerImage = resolveWishlistImage(
    variantPickerMatchedVariant?.imageUrl || variantPickerProduct?.imageUrl || variantPickerItem?.imageUrl,
  );
  const variantPickerOutOfStock = Boolean(
    variantPickerMatchedVariant
    && variantPickerMatchedVariant.stock !== undefined
    && variantPickerMatchedVariant.stock <= 0,
  );

  return (
  <div className={`wishlist-page wishlist-page--${language} wishlist-page--withMobileAction`}>
    <ShopBreadcrumb
      ariaLabel={t('pages.wishlist.pageTitle')}
      items={[
        { key: 'home', label: t('nav.ariaHome'), path: '/' },
        { key: 'products', label: t('pages.productList.title'), path: '/products' },
        { key: 'wishlist', label: t('pages.wishlist.pageTitle') },
      ]}
    />
    {loadError ? (
      <ShopAlert
        className="wishlist-page__loadAlert"
        type="warning"
        showIcon
        message={t('pages.wishlist.loadErrorTitle')}
        description={t('pages.wishlist.staleDataWarning')}
        action={(
          <ShopButton size="small" onClick={fetchWishlist} loading={loading}>
            {t('common.retry')}
          </ShopButton>
        )}
      />
    ) : null}
    <div className="wishlist-page__header" data-wishlist-compact-header="true">
      <div className="wishlist-page__headerIntro">
        <div className="wishlist-page__headerActions">
          <ShopIcon path={SI.heartFill} className="wishlist-page__headerIcon" aria-hidden="true" />
          <h1 className="wishlist-page__title">{t('pages.wishlist.title', { count: items.length })}</h1>
          <div className="wishlist-page__search">
            <ShopIcon path={SI.search} aria-hidden="true" />
            <input type="search" value={query} maxLength={100}
              aria-label={t('pages.wishlist.search')} placeholder={t('pages.wishlist.search')}
              onChange={event => setQuery(event.target.value)} />
            <span role="status" aria-live="polite">{filteredItems.length} / {items.length}</span>
          </div>
        </div>
        <div
          className="wishlist-page__insightStats"
          role="group"
          aria-label={t('pages.wishlist.insightTitle')}
          data-wishlist-server-summary={wishlistSummary ? 'true' : 'false'}
        >
          {filterPills.filter((pill) => pill.visible).map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                className={`wishlist-page__filterPill wishlist-page__filterPill--${pill.tone}${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setStatusFilter(pill.key)}
              >
                {pill.label}
              </button>
            );
          })}
          <ShopTag color="green"><span className="commerce-atomic">{t('pages.wishlist.readyValue', { amount: formatMoney(wishlistStats.readyValue) })}</span></ShopTag>
          {displaySavings > 0 ? (
            <ShopTag color="volcano" data-testid="wishlist-total-savings"><span className="commerce-atomic">{t('pages.wishlist.totalSavings', { amount: formatMoney(displaySavings) })}</span></ShopTag>
          ) : null}
        </div>
      </div>
      <div className="wishlist-page__headerCtas">
        <div className="wishlist-page__sortControl">
          <ShopSelect
            value={sortBy}
            onChange={(value) => setSortBy(value as WishlistSortOption)}
            className="wishlist-page__sortSelect"
            ariaLabel={t('pages.wishlist.sortLabel')}
            title={t('pages.wishlist.sortLabel')}
            popupClassName="shop-mobile-popup-layer"
            popupZIndex={2700}
            options={[
              { value: 'saved', label: t('pages.wishlist.sortSaved') },
              { value: 'priceAsc', label: t('pages.wishlist.sortPriceAsc') },
              { value: 'priceDesc', label: t('pages.wishlist.sortPriceDesc') },
              { value: 'lowStock', label: t('pages.wishlist.sortLowStock') },
            ]}
          />
        </div>
        <ShopButton
          type="primary"
          icon={<ShopIcon path={SI.cart} />}
          loading={addingAllToCart}
          disabled={addingAllToCart || directAddItems.length === 0 || actionsDisabledByStaleData}
          aria-label={batchLabel}
          title={batchLabel}
          onClick={handleAddAllToCart}
        >
          {batchLabel}
        </ShopButton>
        {wishlistStats.unavailableCount > 0 ? (
          <ShopPopconfirm
            rootClassName='shop-mobile-popup-layer wishlist-clear-unavailable-popconfirm'
            title={t('pages.cart.clearUnavailableConfirm', { count: wishlistStats.unavailableCount })}
            onConfirm={clearUnavailableItems}
            okText={t('common.confirm')}
            cancelText={t('common.cancel')}
            okButtonProps={{ danger: true, disabled: actionsDisabledByStaleData, 'aria-label': clearUnavailableActionLabel, title: clearUnavailableActionLabel }}
            cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${clearUnavailableActionLabel}`, title: `${t('common.cancel')}: ${clearUnavailableActionLabel}` }}
          >
            <ShopButton danger icon={<ShopIcon path={SI.delete} />} aria-label={clearUnavailableActionLabel} title={clearUnavailableActionLabel} disabled={actionsDisabledByStaleData}>
              {t('pages.cart.clearUnavailable')}
            </ShopButton>
          </ShopPopconfirm>
        ) : null}
        {!scoped && <ShopPopconfirm
          rootClassName="shop-mobile-popup-layer wishlist-clear-all-popconfirm"
          title={t('pages.wishlist.clearAllConfirm', { count: items.length })}
          onConfirm={handleClearWishlist}
          okText={t('common.confirm')}
          cancelText={t('common.cancel')}
          okButtonProps={{ danger: true, disabled: actionsDisabledByStaleData || clearingAll, 'aria-label': clearAllActionLabel, title: clearAllActionLabel }}
          cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${clearAllActionLabel}`, title: `${t('common.cancel')}: ${clearAllActionLabel}` }}
        >
          <ShopButton
            danger
            icon={<ShopIcon path={SI.delete} />}
            loading={clearingAll}
            data-testid="wishlist-clear-all-btn"
            aria-label={clearAllActionLabel}
            title={clearAllActionLabel}
            disabled={actionsDisabledByStaleData || items.length === 0 || clearingAll}
          >
            {t('pages.wishlist.clearAll')}
          </ShopButton>
        </ShopPopconfirm>}
      </div>
    </div>
    {filteredItems.length === 0 ? (
      <div className="wishlist-page__filteredEmpty" data-wishlist-filtered-empty="true">
        <p className="wishlist-page__text wishlist-page__text--secondary">{t('pages.wishlist.filteredEmpty')}</p>
        <ShopButton type="primary" onClick={() => { setQuery(''); setStatusFilter('all'); }}>
          {t('pages.wishlist.resetFilter')}
        </ShopButton>
      </div>
    ) : (
      <div className="wishlist-page__grid">
        {filteredItems.map((item) => {
          const removing = removingProductIds.includes(item.productId);
          const productName = wishlistProductName(item);
          const viewActionLabel = `${t('pages.productList.viewPick')}: ${productName}`;
          const removeActionLabel = `${t('pages.wishlist.remove')}: ${productName}`;
          return (
            <div key={item.id} className="wishlist-page__gridItem">
              <article className="wishlist-page__card">
                <button
                  type="button"
                  className="wishlist-page__coverButton"
                  onClick={() => navigate(`/products/${item.productId}`)}
                  aria-label={viewActionLabel}
                  title={viewActionLabel}
                >
                  <img
                    alt={productName}
                    src={resolveWishlistImage(item.imageUrl)}
                    width={240}
                    height={240}
                    loading="lazy"
                    decoding="async"
                    className="wishlist-page__cover"
                    onError={(event) => {
                      if (event.currentTarget.src !== wishlistImageFallback) {
                        event.currentTarget.src = wishlistImageFallback;
                      }
                    }}
                  />
                </button>
                <div className="wishlist-page__body">
                  <button
                    type="button"
                    className="wishlist-page__name"
                    onClick={() => navigate(`/products/${item.productId}`)}
                    aria-label={viewActionLabel}
                    title={productName}
                  >
                    {productName}
                  </button>
                  <div className="wishlist-page__meta">
                    <div className="wishlist-page__priceGroup">
                      <span className="wishlist-page__text wishlist-page__price commerce-money">{formatMoney(getWishlistCurrentPrice(item))}</span>
                      {getWishlistOriginalPrice(item) !== undefined ? (
                        <span className="wishlist-page__originalPrice commerce-money">{formatMoney(getWishlistOriginalPrice(item))}</span>
                      ) : null}
                    </div>
                    <div className="wishlist-page__metaTags">
                      {getWishlistDiscountPercent(item) > 0 ? (
                        <ShopTag color="volcano" className="wishlist-page__discountTag">
                          {t('pages.wishlist.discountBadge', { percent: getWishlistDiscountPercent(item) })}
                        </ShopTag>
                      ) : null}
                      {featuredWishlistItem?.productId === item.productId ? (
                        <ShopTag color="volcano" className="wishlist-page__bestPickTag wishlist-page__bestPick">
                          <ShopIcon path={SI.fire} /> {t('pages.wishlist.bestPickEyebrow')}
                        </ShopTag>
                      ) : null}
                    </div>
                  </div>
                  {renderReadiness(item, t)}
                  <div className="wishlist-page__actions">
                    {primaryAction(item, t, openVariantPicker, actionsDisabledByStaleData, handleAddToCart, wishlistProductName)}
                    <ShopPopconfirm
                      rootClassName='shop-mobile-popup-layer wishlist-remove-popconfirm'
                      title={t('pages.wishlist.removeConfirm')}
                      onConfirm={() => handleRemove(item.productId)}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      okButtonProps={{ danger: true, disabled: actionsDisabledByStaleData, 'aria-label': removeActionLabel, title: removeActionLabel }}
                      cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${removeActionLabel}`, title: `${t('common.cancel')}: ${removeActionLabel}` }}
                    >
                      <ShopButton
                        danger
                        icon={<ShopIcon path={SI.delete} />}
                        className="wishlist-page__removeAction"
                        block
                        loading={removing}
                        disabled={removing || actionsDisabledByStaleData}
                        aria-label={removeActionLabel}
                        title={removeActionLabel}
                      >
                        {t('pages.wishlist.remove')}
                      </ShopButton>
                    </ShopPopconfirm>
                  </div>
                </div>
              </article>
            </div>
          );
        })}
      </div>
    )}
    <div className={`wishlist-page__mobileAction wishlist-page__mobileAction--${wishlistNextAction.tone}`} aria-label={t('pages.wishlist.nextActionEyebrow')}>
      <span>
        {directAddItems.length > 0 ? (
          <strong className="wishlist-page__text wishlist-page__mobileTotal">
            {t('pages.wishlist.readyValue', { amount: formatMoney(wishlistStats.readyValue) })}
          </strong>
        ) : (
          <span className="wishlist-page__text wishlist-page__text--strong">{wishlistNextAction.title}</span>
        )}
      </span>
      <ShopButton
        type={wishlistNextAction.tone === 'ready' ? 'primary' : 'default'}
        icon={wishlistNextAction.tone === 'options' ? <ShopIcon path={SI.settings} /> : <ShopIcon path={SI.cart} />}
        loading={wishlistNextAction.tone === 'ready' && addingAllToCart}
        disabled={wishlistNextAction.disabled}
        aria-label={`${mobileLabel}: ${wishlistNextAction.title}`}
        title={wishlistNextActionLabel}
        onClick={wishlistNextAction.action}
      >
        {mobileLabel}
      </ShopButton>
    </div>
    <ShopModal
      open={Boolean(variantPickerItem)}
      onClose={closeVariantPicker}
      title={t('pages.wishlist.variantPickerTitle', { name: variantPickerName })}
      width={480}
      className="wishlist-page__variantModal"
      rootClassName="wishlist-page__variantModalRoot"
      okText={t('pages.wishlist.variantPickerConfirm')}
      cancelText={t('common.cancel')}
      onOk={handleConfirmVariantPicker}
      confirmLoading={variantPickerSubmitting}
      okButtonProps={{
        disabled: variantPickerLoading || variantPickerSubmitting || variantPickerOutOfStock || actionsDisabledByStaleData,
        'aria-label': `${t('pages.wishlist.variantPickerConfirm')}: ${variantPickerName}`,
        title: `${t('pages.wishlist.variantPickerConfirm')}: ${variantPickerName}`,
      }}
    >
      {variantPickerItem ? (
        <div className="wishlist-page__variantPicker" data-wishlist-variant-picker="true">
          <div className="wishlist-page__variantSummary">
            <img
              src={variantPickerImage}
              alt={variantPickerName}
              width={64}
              height={64}
              className="wishlist-page__variantThumb"
              onError={(event) => {
                if (event.currentTarget.src !== wishlistImageFallback) {
                  event.currentTarget.src = wishlistImageFallback;
                }
              }}
            />
            <div className="wishlist-page__variantMeta">
              <strong className="wishlist-page__variantName">{variantPickerName}</strong>
              <span className="wishlist-page__variantPrice commerce-money">{formatMoney(variantPickerPrice)}</span>
            </div>
          </div>
          {variantPickerLoading ? (
            <ShopSkeleton active title={{ width: '60%' }} paragraph={{ rows: 2 }} aria-label={t('common.loading')} />
          ) : (
            <div className="wishlist-page__variantGroups">
              {variantPickerOptionGroups.length > 0 ? (
                variantPickerOptionGroups.map((group) => (
                  <div key={group.name} className="wishlist-page__variantGroup" role="group" aria-label={group.name}>
                    <span className="wishlist-page__variantGroupLabel">{group.name}</span>
                    <div className="wishlist-page__variantOptions">
                      {group.values.map((value) => {
                        const selected = variantPickerSelectedOptions[group.name] === value;
                        const stockState = getOptionValueStockState(
                          variantPickerVariants,
                          variantPickerSelectedOptions,
                          group.name,
                          value,
                        );
                        const disabled = stockState === 'out-of-stock';
                        const swatchHex = resolveOptionColorDot(group.name, value);
                        return (
                          <button
                            key={value}
                            type="button"
                            className={`wishlist-page__variantOption${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
                            aria-pressed={selected}
                            disabled={disabled}
                            onClick={() => handleSelectVariantOption(group.name, value)}
                          >
                            {swatchHex ? (
                              <span
                                className="wishlist-page__variantSwatchDot"
                                style={{ backgroundColor: swatchHex }}
                                aria-hidden="true"
                              />
                            ) : null}
                            <span>{value}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              ) : variantPickerVariants.length > 0 ? (
                <div className="wishlist-page__variantGroup" role="group" aria-label={t('pages.wishlist.selectOptions')}>
                  <div className="wishlist-page__variantOptions">
                    {variantPickerVariants.map((variant, index) => {
                      const selected = variantPickerSelectedIndex === index;
                      const disabled = variant.stock !== undefined && variant.stock <= 0;
                      const label = resolveVariantSwatchLabel(variant, index);
                      const swatchHex = resolveVariantSwatchColor(variant);
                      return (
                        <button
                          key={variant.sku || `${index}-${label}`}
                          type="button"
                          className={`wishlist-page__variantOption${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
                          aria-pressed={selected}
                          disabled={disabled}
                          onClick={() => handleSelectVariantDirect(index)}
                        >
                          {swatchHex ? (
                            <span
                              className="wishlist-page__variantSwatchDot"
                              style={{ backgroundColor: swatchHex }}
                              aria-hidden="true"
                            />
                          ) : null}
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          )}
          {variantPickerError ? (
            <ShopAlert type="warning" showIcon message={variantPickerError} className="wishlist-page__variantError" />
          ) : null}
        </div>
      ) : null}
    </ShopModal>
  </div>
  );
};
