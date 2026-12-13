import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from './ShopIcon';
import type { ErrorInfo, ReactNode } from 'react';
import { createApiAbortController, productApi } from '../api';
import type { ProductPublic as Product } from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { localizeProduct } from '../utils/localizedProduct';
import { conversionConfig } from '../utils/conversionConfig';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl } from '../utils/mediaAssets';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import ShopButton from './ShopButton';
import ShopAlert from './ShopAlert';
import './AddOnAssistant.css';

const getAddOnPrice = (product: Product) => Number(product.effectivePrice ?? product.price ?? 0);
const ADD_ON_CACHE_TTL_MS = 2 * 60 * 1000;
const addOnCandidateCache = new Map<string, { expiresAt: number; products: Product[] }>();

interface AddOnAssistantProps {
  cartProductIds: number[];
  remainingAmount: number;
  reason: 'shipping' | 'gift';
  onAdd: (product: Product) => Promise<void>;
}

interface AddOnAssistantErrorBoundaryProps {
  children: ReactNode;
  resetKey: string;
}

interface AddOnAssistantErrorBoundaryState {
  hasError: boolean;
}

class AddOnAssistantErrorBoundary extends Component<AddOnAssistantErrorBoundaryProps, AddOnAssistantErrorBoundaryState> {
  state: AddOnAssistantErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AddOnAssistantErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    reportNonBlockingError('AddOnAssistant.render', {
      error,
      componentStack: errorInfo.componentStack,
    });
  }

  componentDidUpdate(prevProps: AddOnAssistantErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

const AddOnAssistantContent: React.FC<AddOnAssistantProps> = ({ cartProductIds, remainingAmount, reason, onAdd }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [addingId, setAddingId] = useState<number | null>(null);
  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const addingRef = useRef(false);
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();
  const shouldLoadProducts = conversionConfig.addOnAssistant.enabled && remainingAmount > 0;
  const excludedProducts = useMemo(() => {
    const ids: number[] = [];
    const seen = new Set<number>();
    cartProductIds.forEach((value) => {
      const id = Number(value);
      if (!id || seen.has(id)) return;
      seen.add(id);
      ids.push(id);
    });
    ids.sort((left, right) => left - right);
    return { ids, key: ids.join(',') };
  }, [cartProductIds]);
  const excludedKey = excludedProducts.key;
  const excludedProductIds = excludedProducts.ids;

  useEffect(() => {
    mountedRef.current = true;
    const clearAddOnCache = () => {
      addOnCandidateCache.clear();
    };
    window.addEventListener('shop:cart-updated', clearAddOnCache);
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
      addingRef.current = false;
      window.removeEventListener('shop:cart-updated', clearAddOnCache);
    };
  }, []);

  useEffect(() => {
    fetchAbortRef.current?.abort();
    fetchAbortRef.current = null;
    if (!shouldLoadProducts) {
      fetchSeqRef.current += 1;
      setLoading(false);
      setLoadError('');
      return;
    }
    const cacheKey = `${language}|${remainingAmount}|${excludedKey}`;
    const cached = addOnCandidateCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      setProducts(cached.products);
      setLoading(false);
      setLoadError('');
      return;
    }
    const requestSeq = fetchSeqRef.current + 1;
    fetchSeqRef.current = requestSeq;
    const abortController = createApiAbortController();
    fetchAbortRef.current = abortController;
    const isCurrentRequest = () => (
      mountedRef.current
      && fetchSeqRef.current === requestSeq
      && !abortController.signal.aborted
    );
    setLoading(true);
    setLoadError('');
    productApi.getAddOnCandidates(
      remainingAmount,
      excludedProductIds,
      conversionConfig.addOnAssistant.maxSuggestions + conversionConfig.addOnAssistant.maxFallbackSuggestions,
      { signal: abortController.signal },
    )
      .then((response) => {
        if (!isCurrentRequest()) return;
        const localizedProducts = response.data
          .map((product) => localizeProduct(product, language))
          .filter((product) => product.status === undefined || product.status === 'ACTIVE')
          .filter((product) => !hasPendingPurchaseChoice(product))
          .filter((product) => product.stock === undefined || product.stock > 0);
        addOnCandidateCache.set(cacheKey, {
          expiresAt: Date.now() + ADD_ON_CACHE_TTL_MS,
          products: localizedProducts,
        });
        setProducts(localizedProducts);
      })
      .catch((error: unknown) => {
        if (!isCurrentRequest()) return;
        setProducts([]);
        setLoadError(getApiErrorMessage(error, t('pages.addOnAssistant.loadFailed'), language));
      })
      .finally(() => {
        if (fetchAbortRef.current === abortController) fetchAbortRef.current = null;
        if (isCurrentRequest()) setLoading(false);
      });
    return () => {
      abortController.abort();
    };
  }, [excludedKey, excludedProductIds, language, remainingAmount, reloadToken, shouldLoadProducts, t]);

  const suggestions = useMemo(() => {
    if (!conversionConfig.addOnAssistant.enabled || remainingAmount <= 0) return [];
    return products.slice(0, conversionConfig.addOnAssistant.maxSuggestions);
  }, [products, remainingAmount]);
  const insightBadges = [
    reason === 'gift' ? t('pages.addOnAssistant.giftBadge') : t('pages.addOnAssistant.shippingBadge'),
    t('pages.addOnAssistant.quickAddBadge'),
  ];

  const handleAdd = async (product: Product) => {
    if (!mountedRef.current || addingRef.current) return;
    if (
      (product.status !== undefined && product.status !== 'ACTIVE')
      || (product.stock !== undefined && product.stock <= 0)
      || hasPendingPurchaseChoice(product)
    ) {
      announceAccessibleMessage(t('messages.addFailed'), 'warning');
      return;
    }
    addingRef.current = true;
    setAddingId(product.id);
    try {
      await onAdd(product);
      addOnCandidateCache.clear();
      if (!mountedRef.current) return;
      setProducts((current) => current.filter((item) => item.id !== product.id));
      announceAccessibleMessage(t('pages.addOnAssistant.added'), 'success');
    } catch (error: unknown) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('messages.addFailed'), language), 'error');
      }
    } finally {
      addingRef.current = false;
      if (mountedRef.current) setAddingId(null);
    }
  };

  if (!conversionConfig.addOnAssistant.enabled || remainingAmount <= 0) return null;
  if (loading) {
    return (
      <section
        className="add-on-assistant"
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={`${t('pages.addOnAssistant.title')}: ${t('common.loading')}`}
      >
        <div className="add-on-assistant__skeleton" aria-hidden="true">
            <span className="add-on-assistant__skeletonLine" />
            <span className="add-on-assistant__skeletonLine" />
          </div>
      </section>
    );
  }
  if (loadError) {
    return (
      <section className="add-on-assistant add-on-assistant--error">
        <ShopAlert
          type="warning"
          showIcon
          message={t('pages.addOnAssistant.loadErrorTitle')}
          description={loadError}
          action={(
            <ShopButton size="small" onClick={() => setReloadToken((current) => current + 1)}>
              {t('common.retry')}
            </ShopButton>
          )}
        />
      </section>
    );
  }
  if (suggestions.length === 0) return null;

  return (
    <section className="add-on-assistant">
      <div className="add-on-assistant__header">
        <div>
          <span className="add-on-assistant__text add-on-assistant__text--strong">{t('pages.addOnAssistant.title')}</span>
          <span className="add-on-assistant__text add-on-assistant__text--secondary">
            {reason === 'gift'
              ? t('pages.addOnAssistant.giftHint', { amount: formatMoney(remainingAmount) })
              : t('pages.addOnAssistant.shippingHint', { amount: formatMoney(remainingAmount) })}
          </span>
        </div>
        <span className="add-on-assistant__target commerce-money">{formatMoney(remainingAmount)}</span>
      </div>
      <div className="add-on-assistant__badges">
        {insightBadges.map((badge) => <span key={badge}>{badge}</span>)}
      </div>
      <div className="add-on-assistant__list">
        {suggestions.map((product) => {
          const productName = (product.name || '').trim() || t('pages.profile.productFallback', { id: product.id });
          return (
            <article key={product.id} className="add-on-assistant__item">
              <Link
                to={`/products/${product.id}`}
                className="add-on-assistant__thumbLink"
                aria-label={productName}
                title={productName}
              >
                <img
                  src={getOptimizedImageUrl(resolveProductImage(product.imageUrl), 112)}
                  srcSet={buildResponsiveImageSrcSet(resolveProductImage(product.imageUrl), [80, 112, 160])}
                  sizes="56px"
                  alt={productName}
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                  onError={(event) => {
                    if (event.currentTarget.src !== productImageFallback) {
                      event.currentTarget.removeAttribute('srcset');
                      event.currentTarget.src = productImageFallback;
                    }
                  }}
                />
              </Link>
              <div className="add-on-assistant__body">
                <Link
                  to={`/products/${product.id}`}
                  className="add-on-assistant__text add-on-assistant__name add-on-assistant__nameLink"
                >
                  {productName}
                </Link>
                <div className="add-on-assistant__meta">
                  <span className="add-on-assistant__text add-on-assistant__text--strong add-on-assistant__price commerce-money">{formatMoney(getAddOnPrice(product))}</span>
                  {getAddOnPrice(product) >= remainingAmount ? (
                    <span className="add-on-assistant__text add-on-assistant__fit">{t('pages.addOnAssistant.coversGap')}</span>
                  ) : null}
                </div>
              </div>
              <ShopButton
                size="small"
                type="primary"
                icon={<ShopIcon path={SI.plus} />}
                loading={addingId === product.id}
                disabled={addingId !== null}
                aria-label={`${t('pages.addOnAssistant.add')}: ${productName}`}
                title={`${t('pages.addOnAssistant.add')}: ${productName}`}
                onClick={() => handleAdd(product)}
              >
                {t('pages.addOnAssistant.add')}
              </ShopButton>
            </article>
          );
        })}
      </div>
    </section>
  );
};

const AddOnAssistant: React.FC<AddOnAssistantProps> = (props) => {
  const cartProductIdKey = Array.isArray(props.cartProductIds) ? props.cartProductIds.join(',') : '';
  const resetKey = `${props.reason}|${props.remainingAmount}|${cartProductIdKey}`;
  return (
    <AddOnAssistantErrorBoundary resetKey={resetKey}>
      <AddOnAssistantContent {...props} />
    </AddOnAssistantErrorBoundary>
  );
};

export default AddOnAssistant;
