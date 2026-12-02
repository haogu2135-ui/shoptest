import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createApiAbortController, productApi } from '../api';
import { useLanguage } from '../i18n';
import type { ProductPublic as Product } from '../types';
import { localizeProduct } from '../utils/localizedProduct';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  clearCompareProducts,
  MAX_COMPARE_ITEMS,
  readCompareProductIds,
  removeCompareProduct,
} from '../utils/productCompare';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';

export const COMPARE_UPDATED_EVENT = 'shop:compare-updated';
const COMPARE_STORAGE_KEY = 'shop-product-compare';

const COMPARE_TRAY_HIDDEN_PREFIXES = [
  '/compare',
  '/admin',
  '/checkout',
  '/payment',
  '/cart',
  '/login',
  '/register',
  '/forgot-password',
  '/track-order',
] as const;

export const isCompareTrayHiddenPath = (pathname: string): boolean => {
  const normalized = pathname.toLowerCase();
  return COMPARE_TRAY_HIDDEN_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
};

const isProductDetailPath = (pathname: string): boolean => /^\/products\/\d+(?:\/|$)/i.test(pathname);

export const CompareTray: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const [compareIds, setCompareIds] = useState<number[]>(() => readCompareProductIds());
  const [productsById, setProductsById] = useState<Record<number, Product>>({});
  const productsCacheRef = useRef<Map<number, Product>>(new Map());

  const hidden = isCompareTrayHiddenPath(location.pathname);
  const isProductDetail = isProductDetailPath(location.pathname);

  useEffect(() => {
    const syncCompareIds = () => {
      setCompareIds(readCompareProductIds());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === COMPARE_STORAGE_KEY) {
        syncCompareIds();
      }
    };
    window.addEventListener(COMPARE_UPDATED_EVENT, syncCompareIds);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(COMPARE_UPDATED_EVENT, syncCompareIds);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const compareIdsKey = compareIds.join(',');

  useEffect(() => {
    if (hidden || compareIds.length === 0) return;
    const missingIds = compareIds.filter((id) => !productsCacheRef.current.has(id));
    if (missingIds.length === 0) {
      const snapshot: Record<number, Product> = {};
      compareIds.forEach((id) => {
        const cached = productsCacheRef.current.get(id);
        if (cached) snapshot[id] = cached;
      });
      setProductsById(snapshot);
      return;
    }
    if (typeof productApi?.getByIds !== 'function') return;

    let active = true;
    const abortController = createApiAbortController();
    Promise.resolve(productApi.getByIds(missingIds, { signal: abortController.signal }))
      .then((response) => {
        if (!active || abortController.signal.aborted) return;
        const rows = Array.isArray(response?.data) ? response.data : [];
        rows.forEach((item) => {
          if (item && Number(item.id) > 0) {
            productsCacheRef.current.set(Number(item.id), item);
          }
        });
        const snapshot: Record<number, Product> = {};
        compareIds.forEach((id) => {
          const cached = productsCacheRef.current.get(id);
          if (cached) snapshot[id] = cached;
        });
        setProductsById(snapshot);
      })
      .catch((error: unknown) => {
        if (!active || abortController.signal.aborted) return;
        reportNonBlockingError('CompareTray.loadProducts', error);
      });

    return () => {
      active = false;
      abortController.abort();
    };
  }, [compareIds, compareIdsKey, hidden]);

  const trayItems = useMemo(() => (
    compareIds.slice(0, MAX_COMPARE_ITEMS).map((id) => {
      const product = productsById[id];
      const localized = product ? localizeProduct(product, language) : null;
      const title = localized?.name?.trim() || `#${id}`;
      const imageUrl = resolveProductImage(product?.imageUrl);
      return { id, title, imageUrl };
    })
  ), [compareIds, language, productsById]);

  if (hidden || compareIds.length === 0) {
    return null;
  }

  return (
    <aside
      className={isProductDetail ? 'shop-compare-tray shop-compare-tray--pdp' : 'shop-compare-tray'}
      role="region"
      aria-label={t('pages.compare.trayRegionLabel')}
      data-compare-tray="true"
      data-compare-tray-pdp={isProductDetail ? 'true' : undefined}
    >
      <div className="shop-compare-tray__header">
        <span className="shop-compare-tray__count">
          {t('pages.compare.trayCount', { count: compareIds.length, max: MAX_COMPARE_ITEMS })}
        </span>
      </div>
      <div className="shop-compare-tray__items" role="list">
        {trayItems.map((item) => (
          <div key={item.id} className="shop-compare-tray__item" role="listitem">
            <Link to={`/products/${item.id}`} className="shop-compare-tray__itemLink" title={item.title}>
              <img
                src={item.imageUrl}
                alt=""
                aria-hidden="true"
                className="shop-compare-tray__thumb"
                loading="lazy"
                onError={(event) => {
                  const target = event.currentTarget;
                  if (target.dataset.fallbackApplied === '1') return;
                  target.dataset.fallbackApplied = '1';
                  target.src = productImageFallback;
                }}
              />
              <span className="shop-compare-tray__title">{item.title}</span>
            </Link>
            <button
              type="button"
              className="shop-compare-tray__remove"
              aria-label={t('pages.compare.trayRemoveItem', { name: item.title })}
              onClick={() => removeCompareProduct(item.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="shop-compare-tray__actions">
        <button
          type="button"
          className="shop-compare-tray__btn shop-compare-tray__btn--primary"
          onClick={() => navigate('/compare')}
        >
          {t('pages.compare.trayCompareNow')}
        </button>
        <button
          type="button"
          className="shop-compare-tray__btn shop-compare-tray__btn--ghost"
          onClick={() => clearCompareProducts()}
        >
          {t('pages.compare.trayClear')}
        </button>
      </div>
    </aside>
  );
};

export default CompareTray;
