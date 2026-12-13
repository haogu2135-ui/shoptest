import React, { useMemo } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopRate from '../components/ShopRate';
import ShopSwitch from '../components/ShopSwitch';
import ShopPopconfirm from '../components/ShopPopconfirm';
import { Link } from 'react-router-dom';
import type { ProductPublic as Product } from '../types';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { getBundleInfo } from '../utils/bundle';
import { formatProductSpecLabel } from '../utils/productSpecLabels';
import { dispatchDomEvent } from '../utils/domEvents';
import PageError from '../components/PageError';
import PageEmpty from '../components/PageEmpty';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import SkeletonLoader from '../components/SkeletonLoader';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import { usePetProfiles } from '../hooks/usePetProfiles';
import {
  compareImageFallback,
  buildCompareDifferenceSignals,
  buildComparePetFitSummary,
  collectCompareSpecKeys,
  getPrice,
  getSpecValue,
  normalizeSpecValue,
  resolveCompareImage,
  valuesDiffer,
  type CompareDecision,
  type CompareRow,
  type CompareTranslate,
} from './productCompareHelpers';
import '../styles/pet-domain.css';

export type ProductCompareCopy = {
  detailDifferences: string;
  different: string;
  missing: string;
  noDifferences: string;
  onlyDifferent: string;
  summary: (count: number) => string;
};

export type ProductComparePanelsProps = {
  t: CompareTranslate;
  navigate: NavigateFunction;
  formatMoney: (value?: number | null) => string;
  products: Product[];
  loading: boolean;
  compareLoadError: boolean;
  compareLoadAttemptCount: number;
  showOnlyDifferences: boolean;
  setShowOnlyDifferences: React.Dispatch<React.SetStateAction<boolean>>;
  compareCopy: ProductCompareCopy;
  compareProductName: (product: Product) => string;
  compareDecision: CompareDecision;
  compareActionsDisabled: boolean;
  directReadyProducts: Product[];
  comparedIds: number[];
  fetchComparedProducts: () => void;
  removeProduct: (productId: number) => void;
  clearAll: () => void;
  copyCompareLink: () => void;
  linkCopied: boolean;
  addToCart: (product: Product) => void;
  addDirectReadyProductsToCart: () => void;
  addingProductIds: Set<number>;
  addingDirectReady: boolean;
  alertedProductIds: Set<number>;
  togglingAlertProductIds: Set<number>;
  toggleStockAlert: (product: Product) => void;
  compareAddAllActionLabel: string;
  selectedCompareCount: number;
  compareAddMoreActionLabel: string;
  compareClearActionLabel: string;
  compareCopyLinkActionLabel: string;
  compareBrowseActionLabel: string;
  compareAttributeHeader: string;
  tableMinWidth: number;
};

export const ProductCompareMainPanels: React.FC<ProductComparePanelsProps> = ({
  t,
  navigate,
  formatMoney,
  products,
  loading,
  compareLoadError,
  compareLoadAttemptCount,
  showOnlyDifferences,
  setShowOnlyDifferences,
  compareCopy,
  compareProductName,
  compareDecision,
  compareActionsDisabled,
  directReadyProducts,
  comparedIds,
  fetchComparedProducts,
  removeProduct,
  clearAll,
  copyCompareLink,
  linkCopied,
  addToCart,
  addDirectReadyProductsToCart,
  addingProductIds,
  addingDirectReady,
  alertedProductIds,
  togglingAlertProductIds,
  toggleStockAlert,
  compareAddAllActionLabel,
  selectedCompareCount,
  compareAddMoreActionLabel,
  compareClearActionLabel,
  compareCopyLinkActionLabel,
  compareBrowseActionLabel,
  compareAttributeHeader,
  tableMinWidth,
}) => {
  const { activePet } = usePetProfiles();
  const activePetName = String(activePet?.name || '').trim();
  const petFitSummary = useMemo(
    () => buildComparePetFitSummary(products, activePet),
    [activePet, products],
  );
  const specKeys = useMemo(() => collectCompareSpecKeys(products), [products]);

  const specRows = useMemo<CompareRow[]>(() => specKeys.map((specKey) => {
    const valuesByProductId = new Map<number, string>();
    let firstNormalizedValue: string | undefined;
    let isDifferent = false;
    products.forEach((product) => {
      const value = getSpecValue(product, specKey);
      const normalizedValue = normalizeSpecValue(value);
      valuesByProductId.set(product.id, value);
      if (firstNormalizedValue === undefined) {
        firstNormalizedValue = normalizedValue;
      } else if (normalizedValue !== firstNormalizedValue) {
        isDifferent = true;
      }
    });
    isDifferent = products.length > 1 && isDifferent;
    const specLabel = formatProductSpecLabel(specKey, t);
    return {
      key: `spec-${specKey}`,
      rawLabel: specLabel,
      label: (
        <div className="product-compare__chipRow">
          <span>{specLabel}</span>
          {isDifferent ? <ShopTag color="red">{compareCopy.different}</ShopTag> : null}
        </div>
      ),
      isDifferent,
      render: (product: Product) => {
        const value = valuesByProductId.get(product.id) || '';
        const hasValue = normalizeSpecValue(value).length > 0;
        return (
          <span
            className={[
              'product-compare__spec-value',
              isDifferent ? 'product-compare__spec-value--different' : '',
              !hasValue ? 'product-compare__spec-value--missing' : '',
            ].filter(Boolean).join(' ')}
          >
            {hasValue ? value : compareCopy.missing}
          </span>
        );
      },
    };
  }), [compareCopy.different, compareCopy.missing, products, specKeys, t]);

  const renderAttributeLabel = (label: React.ReactNode, isDifferent?: boolean) => (
    <div className="product-compare__chipRow">
      <span>{label}</span>
      {isDifferent ? <ShopTag color="red">{compareCopy.different}</ShopTag> : null}
    </div>
  );

  const differenceSignals = buildCompareDifferenceSignals(products);
  const priceDifferent = differenceSignals.price;
  const bundlePrices = new Map(products.map(product => [product.id, getBundleInfo(product)?.price]));
  const hasBundles = products.some(product => bundlePrices.has(product.id) && bundlePrices.get(product.id) !== undefined);
  const bundlePriceDifferent = valuesDiffer(products, product => bundlePrices.get(product.id));
  const ratingDifferent = differenceSignals.rating;
  const brandDifferent = differenceSignals.brand;
  const stockDifferent = differenceSignals.stock;
  const shippingDifferent = differenceSignals.shipping;
  const petFitDifferent = Boolean(activePetName) && products.length > 1 && new Set(
    products.map((product) => petFitSummary.assessmentsById[product.id]?.status || 'neutral'),
  ).size > 1;

  const rows: CompareRow[] = [
    ...(activePetName ? [{
      key: 'pet-fit',
      label: renderAttributeLabel(t('petDomain.compareActivePetRow', { pet: activePetName }), petFitDifferent),
      isDifferent: petFitDifferent,
      alwaysVisible: true,
      render: (product: Product) => {
        const assessment = petFitSummary.assessmentsById[product.id];
        if (!assessment || assessment.status === 'neutral') {
          return <span className="product-compare__spec-value product-compare__spec-value--missing">{compareCopy.missing}</span>;
        }
        const isBestForPet = petFitSummary.bestForPetId === product.id && products.length > 1;
        const reasonKeys = assessment.cautions.length > 0 ? assessment.cautions : assessment.reasons;
        return (
          <div className="product-compare__stackTight">
            <span className={`pet-fit-pill pet-fit-pill--${assessment.status}`}>
              {assessment.cautions.length > 0
                ? t('petDomain.fitCaution', { pet: activePetName })
                : t('petDomain.fitGreat', { pet: activePetName })}
            </span>
            {isBestForPet ? (
              <ShopTag color="green">{t('petDomain.comparePetPick', { pet: activePetName })}</ShopTag>
            ) : null}
            {reasonKeys.length > 0 ? (
              <div className="pet-fit-reasons">
                {reasonKeys.slice(0, 2).map((code) => (
                  <span
                    key={code}
                    className={`pet-fit-reasonChip${assessment.cautions.includes(code) ? ' pet-fit-reasonChip--caution' : ''}`}
                  >
                    {t(`petDomain.reasons.${code}`)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        );
      },
    }] : []),
    {
      key: 'image',
      label: t('common.image'),
      alwaysVisible: true,
      render: (product: Product) => (
        <Link to={`/products/${product.id}`}>
          <img
            className="product-compare__image"
            src={resolveCompareImage(product.imageUrl)}
            alt={compareProductName(product)}
            width={120}
            height={120}
            loading="lazy"
            decoding="async"
            onError={(event) => {
              if (event.currentTarget.src !== compareImageFallback) {
                event.currentTarget.src = compareImageFallback;
              }
            }}
          />
        </Link>
      ),
    },
    {
      key: 'name',
      label: t('pages.compare.product'),
      alwaysVisible: true,
      render: (product: Product) => {
        const productName = compareProductName(product);
        return <Link className="product-compare__productLink" to={`/products/${product.id}`}>{productName}</Link>;
      },
    },
    {
      key: 'price',
      label: renderAttributeLabel(t('pages.compare.price'), priceDifferent),
      isDifferent: priceDifferent,
      render: (product: Product) => {
        const isBestValue = priceDifferent && compareDecision.bestValue?.id === product.id;
        return (
          <div className="product-compare__stackTight">
            <span className="product-compare-page__text product-compare-page__text--strong commerce-money commerce-money--accent">{formatMoney(getPrice(product))}</span>
            {product.originalPrice && product.originalPrice > getPrice(product) ? (
              <span className="product-compare-page__text product-compare-page__text--delete product-compare-page__text--secondary commerce-money">{formatMoney(product.originalPrice)}</span>
            ) : null}
            {isBestValue ? (
              <ShopTag color="green" className="product-compare__winnerTag product-compare__winnerTag--bestValue">
                {t('pages.compare.bestValue')}
              </ShopTag>
            ) : null}
          </div>
        );
      },
    },
    ...(hasBundles ? [{
      key: 'bundle-price',
      label: renderAttributeLabel(t('bundle.bundlePrice'), bundlePriceDifferent),
      isDifferent: bundlePriceDifferent,
      render: (product: Product) => {
        const price = bundlePrices.get(product.id);
        return price === undefined ? compareCopy.missing : <span className="commerce-money">{formatMoney(price)}</span>;
      },
    }] : []),
    {
      key: 'rating',
      label: renderAttributeLabel(t('pages.compare.rating'), ratingDifferent),
      isDifferent: ratingDifferent,
      render: (product: Product) => {
        const isTopRated = ratingDifferent && compareDecision.topRated?.id === product.id;
        return (
          <div className="product-compare__stackTight">
            <ShopRate
              disabled
              allowHalf
              value={Number(product.averageRating || 0)}
              ariaLabel={`${Number(product.averageRating || 0).toFixed(1)}`}
            />
            <span className="product-compare-page__text product-compare-page__text--secondary">{t('pages.productList.positiveRate', { rate: (product.positiveRate || 0).toFixed(1), count: product.reviewCount || 0 })}</span>
            {isTopRated ? (
              <ShopTag color="gold" className="product-compare__winnerTag product-compare__winnerTag--topRated">
                {t('pages.compare.topRated')}
              </ShopTag>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'brand',
      label: renderAttributeLabel(t('pages.productDetail.brand'), brandDifferent),
      isDifferent: brandDifferent,
      render: (product: Product) => product.brand || t('common.unset'),
    },
    {
      key: 'stock',
      label: renderAttributeLabel(t('pages.productDetail.stock'), stockDifferent),
      isDifferent: stockDifferent,
      render: (product: Product) => product.stock === undefined ? t('pages.productDetail.enough') : product.stock > 0 ? product.stock : <ShopTag color="red">{t('pages.productList.soldOut')}</ShopTag>,
    },
    {
      key: 'shipping',
      label: renderAttributeLabel(t('pages.productDetail.shipping'), shippingDifferent),
      isDifferent: shippingDifferent,
      render: (product: Product) => product.freeShipping ? t('pages.productDetail.freeShipping') : product.shipping || t('pages.productDetail.defaultShipping'),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      alwaysVisible: true,
      render: (product: Product) => {
        const isSoldOut = product.stock !== undefined && product.stock <= 0;
        const needsSelection = hasPendingPurchaseChoice(product);
        const productName = compareProductName(product);
        const selectActionLabel = `${t('pages.wishlist.selectOptions')}: ${productName}`;
        const isAddingProduct = addingProductIds.has(product.id);
        const isAlerted = alertedProductIds.has(product.id);
        const isTogglingAlert = togglingAlertProductIds.has(product.id);
        const addActionText = isAddingProduct
          ? t('pages.compare.addingToCart')
          : isSoldOut
            ? t('pages.productList.soldOut')
            : t('pages.productList.addToCart');
        const addActionLabel = `${addActionText}: ${productName}`;
        const notifyActionText = isAlerted ? t('pages.compare.notifySubscribed') : t('pages.compare.notifyMe');
        const notifyActionLabel = `${notifyActionText}: ${productName}`;
        const removeActionLabel = `${t('pages.compare.remove')}: ${productName}`;
        return (
          <div className="product-compare__stack">
            {isSoldOut ? (
              <ShopButton
                type={isAlerted ? 'default' : 'primary'}
                icon={<ShopIcon path={SI.alert} />}
                className="product-compare__notifyButton"
                loading={isTogglingAlert}
                aria-label={notifyActionLabel}
                title={notifyActionLabel}
                onClick={() => toggleStockAlert(product)}
                disabled={compareActionsDisabled || isTogglingAlert}
              >
                {notifyActionText}
              </ShopButton>
            ) : needsSelection ? (
              <ShopButton
                type="primary"
                icon={<ShopIcon path={SI.settings} />}
                aria-label={selectActionLabel}
                title={selectActionLabel}
                disabled={compareActionsDisabled}
                onClick={() => navigate(`/products/${product.id}`)}
              >
                {t('pages.wishlist.selectOptions')}
              </ShopButton>
            ) : (
              <ShopButton
                type="primary"
                icon={<ShopIcon path={SI.cart} />}
                loading={isAddingProduct}
                aria-label={addActionLabel}
                title={addActionLabel}
                onClick={() => addToCart(product)}
                disabled={isSoldOut || compareActionsDisabled || isAddingProduct}
              >
                {addActionText}
              </ShopButton>
            )}
            <ShopButton icon={<ShopIcon path={SI.delete} />} aria-label={removeActionLabel} title={removeActionLabel} onClick={() => removeProduct(product.id)}>
              {t('pages.compare.remove')}
            </ShopButton>
          </div>
        );
      },
    },
    ...specRows,
  ];

  const rowMetrics = rows.reduce((metrics, row) => {
    if (row.isDifferent) metrics.differentRows.push(row);
    if (row.isDifferent && row.rawLabel) metrics.differentSpecNames.push(row.rawLabel);
    if (!showOnlyDifferences || row.alwaysVisible || row.isDifferent) metrics.visibleRows.push(row);
    return metrics;
  }, { visibleRows: [] as CompareRow[], differentRows: [] as CompareRow[], differentSpecNames: [] as string[] });
  const visibleRows = rowMetrics.visibleRows;
  const differentRows = rowMetrics.differentRows;
  const differentSpecNames = rowMetrics.differentSpecNames;
  const compareDifferenceToggleLabel = `${compareCopy.onlyDifferent}: ${differentRows.length}`;

  return (
    <div className="product-compare-page">
      <ShopBreadcrumb
        ariaLabel={t('pages.compare.title')}
        items={[
          { key: 'home', label: t('nav.ariaHome'), path: '/' },
          { key: 'products', label: t('pages.productList.title'), path: '/products' },
          { key: 'compare', label: t('pages.compare.title') },
        ]}
      />
      <section className="product-compare-page__shell" aria-label={t('pages.compare.title')}>
        <div className="product-compare__header">
          <div>
            <h1 className="product-compare-page__title">{t('pages.compare.title')}</h1>
            <span className="product-compare-page__text product-compare-page__text--secondary">{t('pages.compare.subtitle', { count: selectedCompareCount })}</span>
          </div>
          <div className="product-compare__headerActions">
            <ShopButton
              type="primary"
              icon={<ShopIcon path={SI.cart} />}
              loading={addingDirectReady}
              disabled={directReadyProducts.length === 0 || compareActionsDisabled || addingDirectReady}
              aria-label={compareAddAllActionLabel}
              title={compareAddAllActionLabel}
              onClick={addDirectReadyProductsToCart}
            >
              {addingDirectReady ? t('pages.compare.addingAll') : compareAddAllActionLabel}
            </ShopButton>
            <ShopButton
              className="product-compare__copyLinkButton"
              icon={<ShopIcon path={linkCopied ? SI.check : SI.copy} />}
              disabled={comparedIds.length === 0 || compareActionsDisabled}
              aria-label={compareCopyLinkActionLabel}
              title={compareCopyLinkActionLabel}
              onClick={copyCompareLink}
            >
              {linkCopied ? t('pages.compare.linkCopied') : t('pages.compare.copyLink')}
            </ShopButton>
            <ShopButton aria-label={compareAddMoreActionLabel} title={compareAddMoreActionLabel} onClick={() => navigate('/products')}>{t('pages.compare.addMore')}</ShopButton>
            <ShopPopconfirm
              rootClassName='shop-mobile-popup-layer product-compare-clear-popconfirm'
              title={t('pages.compare.clearConfirm')}
              onConfirm={clearAll}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true, 'aria-label': compareClearActionLabel, title: compareClearActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${compareClearActionLabel}`, title: `${t('common.cancel')}: ${compareClearActionLabel}` }}
            >
              <ShopButton danger disabled={products.length === 0 && compareLoadAttemptCount === 0} aria-label={compareClearActionLabel} title={compareClearActionLabel}>{t('pages.compare.clear')}</ShopButton>
            </ShopPopconfirm>
          </div>
        </div>
        {loading ? (
          <div
            className="product-compare__loading product-compare__spinnerSkeleton"
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label={t('common.loading')}
          >
            <SkeletonLoader type="card" rows={4} height={96} />
          </div>
        ) : compareLoadError && products.length === 0 ? (
          <PageError
            className="product-compare__loadError" data-compare-load-recovery="true"
            title={t('pages.compare.loadErrorTitle')}
            description={t('pages.compare.loadErrorDescription', { count: compareLoadAttemptCount })}
            actions={[
              {
                key: 'retry',
                label: t('common.retry'),
                onClick: fetchComparedProducts,
                type: 'primary',
              },
              {
                key: 'browse',
                label: compareBrowseActionLabel,
                onClick: () => navigate('/products'),
                type: 'default',
              },
              {
                key: 'wishlist',
                label: t('pages.compare.emptyWishlist'),
                onClick: () => navigate('/wishlist'),
                type: 'default',
              },
              {
                key: 'coupons',
                label: t('pages.compare.emptyCoupons'),
                onClick: () => navigate('/coupons'),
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
        ) : products.length === 0 ? (
          <PageEmpty
            className="product-compare__emptyPanel"
            data-compare-empty-actions="true"
            description={(
              <div className="product-compare__emptyCopy">
                <div>{t('pages.compare.empty')}</div>
                <div className="product-compare__emptyHint">{t('pages.compare.emptyHint')}</div>
              </div>
            )}
            actions={[
              {
                key: 'browse',
                label: compareBrowseActionLabel,
                onClick: () => navigate('/products'),
              },
              {
                key: 'wishlist',
                label: t('pages.compare.emptyWishlist'),
                onClick: () => navigate('/wishlist'),
                type: 'default',
              },
              {
                key: 'coupons',
                label: t('pages.compare.emptyCoupons'),
                onClick: () => navigate('/coupons'),
                type: 'default',
              },
              {
                key: 'pet-finder',
                label: t('nav.petFinder'),
                onClick: () => navigate('/pet-finder'),
                type: 'default',
              },
            ]}
          />
        ) : (
          <>
            {compareLoadError ? (
              <ShopAlert
                className="product-compare__loadError"
                type="warning"
                showIcon
                data-compare-stale-recovery="true"
                message={t('pages.compare.loadErrorTitle')}
                description={t('pages.compare.staleDataWarning')}
                action={(
                  <div className="product-compare__staleActions" data-compare-stale-actions="true">
                    <ShopButton size="small" type="primary" onClick={fetchComparedProducts} loading={loading}>
                      {t('common.retry')}
                    </ShopButton>
                    <ShopButton size="small" onClick={() => navigate('/products')}>
                      {compareBrowseActionLabel}
                    </ShopButton>
                    <ShopButton size="small" onClick={() => navigate('/wishlist')}>
                      {t('pages.compare.emptyWishlist')}
                    </ShopButton>
                    <ShopButton size="small" onClick={() => navigate('/coupons')}>
                      {t('pages.compare.emptyCoupons')}
                    </ShopButton>
                  </div>
                )}
              />
            ) : null}
            <section
              className="product-compare__decision product-compare__decisionStrip"
              data-compare-decision-strip="true"
              aria-label={t('pages.compare.decisionTitle')}
            >
              <div className="product-compare__stripTop">
                <div className="product-compare__stripMeta">
                  <div className="product-compare__decisionCopy">
                    <span className="product-compare-page__text product-compare__eyebrow">
                      {compareDecision.recommended
                        ? t('pages.compare.recommendationEyebrow')
                        : t('pages.compare.decisionEyebrow')}
                    </span>
                    <h2 className="product-compare-page__title product-compare-page__title--section">
                      {compareDecision.recommended
                        ? t('pages.compare.recommendationTitleWithName', { name: compareProductName(compareDecision.recommended) })
                        : t('pages.compare.decisionTitle')}
                    </h2>
                    <span className="product-compare-page__text product-compare-page__text--secondary">
                      {compareDecision.recommended
                        ? t('pages.compare.recommendationSubtitle', {
                          price: formatMoney(getPrice(compareDecision.recommended)),
                          rating: Number(compareDecision.recommended.averageRating || 0).toFixed(1),
                        })
                        : compareDecision.bestValue
                          ? t('pages.compare.decisionSubtitleBest', { name: compareProductName(compareDecision.bestValue) })
                          : t('pages.compare.decisionSubtitle')}
                    </span>
                  </div>
                  <div className="product-compare__stripDiff">
                    <ShopTag color={differentRows.length > 0 ? 'volcano' : 'default'}>
                      {differentRows.length > 0
                        ? compareCopy.summary(differentRows.length)
                        : compareCopy.noDifferences}
                    </ShopTag>
                    {differentSpecNames.length > 0 ? (
                      <div className="product-compare__diff-tags">
                        {differentSpecNames.slice(0, 4).map((name) => <ShopTag key={name} color="red">{name}</ShopTag>)}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="product-compare__stripActions">
                  <div className="product-compare__difference-toggle">
                    <span className="product-compare-page__text">{compareCopy.onlyDifferent}</span>
                    <ShopSwitch
                      checked={showOnlyDifferences}
                      aria-label={compareDifferenceToggleLabel}
                      title={compareDifferenceToggleLabel}
                      onChange={setShowOnlyDifferences}
                    />
                  </div>
                  <div className="product-compare__chipRow">
                    {compareDecision.recommended ? (
                      (() => {
                        const recommended = compareDecision.recommended!;
                        const productName = compareProductName(recommended);
                        const selectActionLabel = `${t('pages.wishlist.selectOptions')}: ${productName}`;
                        const addActionLabel = `${t('pages.compare.addRecommended')}: ${productName}`;
                        const addingRecommended = addingProductIds.has(recommended.id);
                        return hasPendingPurchaseChoice(recommended) ? (
                          <ShopButton type="primary" icon={<ShopIcon path={SI.settings} />} aria-label={selectActionLabel} title={selectActionLabel} disabled={compareActionsDisabled} onClick={() => navigate(`/products/${recommended.id}`)}>
                            {t('pages.wishlist.selectOptions')}
                          </ShopButton>
                        ) : (
                          <ShopButton type="primary" icon={<ShopIcon path={SI.cart} />} loading={addingRecommended} aria-label={addActionLabel} title={addActionLabel} disabled={compareActionsDisabled || addingRecommended} onClick={() => addToCart(recommended)}>
                            {addingRecommended ? t('pages.compare.addingToCart') : t('pages.compare.addRecommended')}
                          </ShopButton>
                        );
                      })()
                    ) : null}
                    {directReadyProducts.length > 1 ? (
                      <ShopButton
                        icon={<ShopIcon path={SI.cart} />}
                        loading={addingDirectReady}
                        aria-label={compareAddAllActionLabel}
                        title={compareAddAllActionLabel}
                        disabled={compareActionsDisabled || addingDirectReady}
                        onClick={addDirectReadyProductsToCart}
                      >
                        {addingDirectReady ? t('pages.compare.addingAll') : compareAddAllActionLabel}
                      </ShopButton>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="product-compare__decisionGrid">
                <div className="product-compare__decisionItem is-ok">
                  <ShopIcon path={SI.checkCircle} />
                  <strong>{directReadyProducts.length}</strong>
                  <span>{t('pages.compare.readyToBuy')}</span>
                </div>
                <div className="product-compare__decisionItem is-warm">
                  <ShopIcon path={SI.fire} />
                  <strong className="commerce-money">{compareDecision.bestValue ? formatMoney(getPrice(compareDecision.bestValue)) : '-'}</strong>
                  <span>{t('pages.compare.bestValue')}</span>
                </div>
                <div className="product-compare__decisionItem is-ok">
                  <ShopIcon path={SI.starOutline} />
                  <strong>{compareDecision.topRated ? Number(compareDecision.topRated.averageRating || 0).toFixed(1) : '-'}</strong>
                  <span>{t('pages.compare.topRated')}</span>
                </div>
                <div className={`product-compare__decisionItem ${compareDecision.lowStock ? 'is-risk' : 'is-ok'}`}>
                  <ShopIcon path={SI.fire} />
                  <strong>{compareDecision.lowStock}</strong>
                  <span>{t('pages.compare.lowStock')}</span>
                </div>
              </div>
            </section>
            <div
              className="product-compare__table"
              role="region"
              aria-label={t('pages.compare.title')}
            >
              <div className="product-compare__tableContainer product-compare__tableScroll">
                <table
                  className="product-compare__tableMatrix"
                  style={{ minWidth: tableMinWidth }}
                >
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        className="product-compare__tableCell product-compare__tableSticky"
                        data-label={compareAttributeHeader}
                      >
                        <span className="product-compare-page__text product-compare-page__text--strong product-compare__attribute">
                          {compareAttributeHeader}
                        </span>
                      </th>
                      {products.map((product) => {
                        const productName = compareProductName(product);
                        const isRecommended = products.length > 1 && compareDecision.recommended?.id === product.id;
                        return (
                          <th
                            key={product.id}
                            scope="col"
                            className={`product-compare__tableCell${isRecommended ? ' product-compare__tableCell--recommended' : ''}`}
                            data-label={productName}
                          >
                            <div className="product-compare__headerCol">
                              <span className="product-compare__headerColTitle">{productName}</span>
                              {isRecommended ? (
                                <ShopTag color="volcano" className="product-compare__winnerTag product-compare__winnerTag--recommended">
                                  {t('pages.compare.recommendationEyebrow')}
                                </ShopTag>
                              ) : null}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => (
                      <tr
                        key={row.key}
                        className={row.isDifferent ? 'product-compare__row--different' : undefined}
                      >
                        <th
                          scope="row"
                          className="product-compare__tableCell product-compare__tableSticky"
                          data-label={compareAttributeHeader}
                        >
                          <span className="product-compare-page__text product-compare-page__text--strong product-compare__attribute">
                            {row.label}
                          </span>
                        </th>
                        {products.map((product) => {
                          const isWinnerCell =
                            (row.key === 'price' && priceDifferent && compareDecision.bestValue?.id === product.id)
                            || (row.key === 'rating' && ratingDifferent && compareDecision.topRated?.id === product.id);
                          return (
                            <td
                              key={product.id}
                              className={`product-compare__tableCell${isWinnerCell ? ' product-compare__tableCell--winner' : ''}`}
                              data-label={compareProductName(product)}
                            >
                              {row.render(product)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
