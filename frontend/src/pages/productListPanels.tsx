import React, { useEffect, useId, useMemo, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import ShopButton from '../components/ShopButton';
import ShopCheckbox, { ShopCheckboxGroup } from '../components/ShopCheckbox';
import ShopDrawer from '../components/ShopDrawer';
import ShopInput from '../components/ShopInput';
import ShopPagination from '../components/ShopPagination';
import ShopRangeSlider from '../components/ShopRangeSlider';
import ShopSelect from '../components/ShopSelect';
import ShopSwitch from '../components/ShopSwitch';
import ShopTag from '../components/ShopTag';
import { ShopIcon, SI } from '../components/ShopIcon';
import PageEmpty from '../components/PageEmpty';
import PageError from '../components/PageError';
import { ProductCardSkeleton, StatsStripSkeleton } from '../components/SkeletonLoader';
import type { CatalogFacetsResponse, CategoryPublic, ProductPublic as Product } from '../types';
import { ProductListCard } from './productListCard';
import type { ProductListTranslate, ProductListViewMode } from './productListHelpers';
import '../styles/pet-domain.css';

const resolveEffectiveFxRate = (rateFromMxn?: number): number => {
  const numeric = Number(rateFromMxn);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
};

const formatMxnAsDisplayInput = (mxnAmount: number, rateFromMxn: number): string => {
  if (!Number.isFinite(mxnAmount) || mxnAmount <= 0) return '0';
  const converted = mxnAmount * rateFromMxn;
  const rounded = Math.round(converted * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
};

const convertDisplayAmountToMxn = (displayAmount: number, rateFromMxn: number): number => {
  if (!Number.isFinite(displayAmount) || displayAmount <= 0) return 0;
  const mxn = rateFromMxn === 1 ? displayAmount : displayAmount / rateFromMxn;
  return Math.round(mxn * 100) / 100;
};

const buildPricePresetOptions = (
  maxCatalogPrice: number,
  formatMoney: (value?: number | null) => string,
  t: ProductListTranslate,
): Array<{ key: string; label: string; range: [number, number | null] }> => {
  const ceiling = Math.max(10, Math.round(Number(maxCatalogPrice) || 0));
  const rawStops = ceiling >= 1800
    ? [300, 800, 1500]
    : ceiling >= 700
      ? [200, 500]
      : ceiling >= 260
        ? [100, 200]
        : ceiling >= 120
          ? [40, 100]
          : [
              Math.max(10, Math.round((ceiling * 0.4) / 10) * 10),
              Math.max(20, Math.round((ceiling * 0.75) / 10) * 10),
            ];
  const stops = rawStops.filter((stop, index, list) => (
    stop > 0 && stop < ceiling && (index === 0 || stop > list[index - 1])
  ));
  if (stops.length === 0) return [];
  const presets: Array<{ key: string; label: string; range: [number, number | null] }> = [
    {
      key: `under-${stops[0]}`,
      label: t('pages.productList.pricePresetUnder', { max: formatMoney(stops[0]) }),
      range: [0, stops[0]],
    },
  ];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const min = stops[index];
    const max = stops[index + 1];
    presets.push({
      key: `range-${min}-${max}`,
      label: t('pages.productList.pricePresetRange', {
        min: formatMoney(min),
        max: formatMoney(max),
      }),
      range: [min, max],
    });
  }
  const overMin = stops[stops.length - 1];
  presets.push({
    key: `over-${overMin}`,
    label: t('pages.productList.pricePresetOver', { min: formatMoney(overMin) }),
    range: [overMin, null],
  });
  return presets;
};

export type ProductListDiscoveryAction = {
  key: string;
  icon: React.ReactNode;
  title: string;
  text: string;
  ariaLabel: string;
  primary?: boolean;
  onClick: () => void;
};

export type ProductListCategoryRow = {
  id: number;
  title: string;
  productCount?: number;
};

export type ProductListFilterOption = {
  value: string;
  label: string;
  swatch?: string;
};

export type ProductListPetShopForChip = {
  label: string;
  active: boolean;
  onClick: () => void;
};

/** Shared category stack for desktop sidebar and mobile filter drawer. */
export const ProductListCategoryPanel: React.FC<{
  allCategoriesLabel: string;
  categoryDepthById: Map<number, number>;
  categoryId?: number;
  categoryRows: ProductListCategoryRow[];
  onCategoryChange: (categoryId?: number) => void;
  petShopForChip?: ProductListPetShopForChip | null;
  t: ProductListTranslate;
}> = ({
  allCategoriesLabel,
  categoryDepthById,
  categoryId,
  categoryRows,
  onCategoryChange,
  petShopForChip = null,
  t,
}) => (
  <div className="product-list__categoryStack">
    {petShopForChip ? (
      <ShopButton
        type={petShopForChip.active ? 'primary' : 'default'}
        block
        icon={<ShopIcon path={SI.heart} />}
        aria-pressed={petShopForChip.active}
        aria-label={petShopForChip.label}
        title={petShopForChip.label}
        data-pet-shop-for-chip="true"
        onClick={petShopForChip.onClick}
        className="product-list__categoryButton"
      >
        {petShopForChip.label}
      </ShopButton>
    ) : null}
    <ShopButton
      type={!categoryId ? 'primary' : 'text'}
      block
      aria-pressed={!categoryId}
      aria-label={allCategoriesLabel || t('pages.productList.allCategories')}
      title={allCategoriesLabel || t('pages.productList.allCategories')}
      onClick={() => onCategoryChange(undefined)}
      className="product-list__categoryButton"
    >
      {t('pages.productList.allCategories')}
    </ShopButton>
    {categoryRows.map((cat) => {
      const selected = categoryId === cat.id;
      return (
        <ShopButton
          key={cat.id}
          type={selected ? 'primary' : 'text'}
          block
          aria-pressed={selected}
          aria-label={cat.title}
          title={cat.title}
          onClick={() => onCategoryChange(cat.id)}
          className="product-list__categoryButton"
          style={{ paddingLeft: 12 + ((categoryDepthById.get(cat.id) || 1) - 1) * 14 }}
        >
          <span>{cat.title}</span>
          {typeof cat.productCount === 'number' && cat.productCount > 0 ? (
            <span className="product-list__facetCount"> ({cat.productCount})</span>
          ) : null}
        </ShopButton>
      );
    })}
  </div>
);

/** Shared refinement controls for desktop sidebar and mobile filter drawer. */
export const ProductListFilterPanel: React.FC<{
  brand: string;
  brandOptions: ProductListFilterOption[];
  catalogFacets?: CatalogFacetsResponse | null;
  clearPriceRange?: () => void;
  colors: string[];
  colorOptions: ProductListFilterOption[];
  commitPriceRange: (value: [number, number | null]) => void;
  currency?: string;
  displayedPriceRange: [number, number];
  formatMoney: (value?: number | null) => string;
  inStockOnly: boolean;
  materials: string[];
  materialOptions: ProductListFilterOption[];
  maxCatalogPrice: number;
  minRating?: number;
  petSizeOptions: ProductListFilterOption[];
  petSizes: string[];
  petType?: string;
  lifeStage?: string;
  priceFilterActive?: boolean;
  priceMax?: number | null;
  priceStep: number;
  rateFromMxn?: number;
  setCurrentPage: (page: number) => void;
  setPriceFilterTouched: (touched: boolean) => void;
  setPriceRange: (value: [number, number]) => void;
  t: ProductListTranslate;
  updateBrand: (value: string) => void;
  updateColors: (values: string[]) => void;
  updateInStockOnly: (checked: boolean) => void;
  updateMaterials: (values: string[]) => void;
  updateMinRating: (rating?: number) => void;
  updatePetSizes: (values: string[]) => void;
  updatePetType?: (value: string) => void;
  updateLifeStage?: (value: string) => void;
}> = ({
  brand,
  brandOptions,
  catalogFacets,
  clearPriceRange,
  colors,
  colorOptions,
  commitPriceRange,
  currency = 'MXN',
  displayedPriceRange,
  formatMoney,
  inStockOnly,
  materials,
  materialOptions,
  maxCatalogPrice,
  minRating,
  petSizeOptions,
  petSizes,
  petType = '',
  lifeStage = '',
  priceFilterActive,
  priceMax,
  priceStep,
  rateFromMxn,
  setCurrentPage,
  setPriceFilterTouched,
  setPriceRange,
  t,
  updateBrand,
  updateColors,
  updateInStockOnly,
  updateMaterials,
  updateMinRating,
  updatePetSizes,
  updatePetType,
  updateLifeStage,
}) => {
  const inputIdPrefix = useId();
  const minInputId = `${inputIdPrefix}-price-min`;
  const maxInputId = `${inputIdPrefix}-price-max`;
  const effectiveRate = resolveEffectiveFxRate(rateFromMxn);
  const [rangeMin, rangeMax] = displayedPriceRange;
  const isPriceRangeFiltered = priceFilterActive ?? (
    rangeMin > 0 || (priceMax !== undefined ? priceMax !== null : rangeMax < maxCatalogPrice)
  );
  const hasOpenUpperBound = isPriceRangeFiltered && priceMax === null;
  const syncedMinInput = isPriceRangeFiltered && rangeMin > 0
    ? formatMxnAsDisplayInput(rangeMin, effectiveRate)
    : '';
  const syncedMaxInput = isPriceRangeFiltered
    && !hasOpenUpperBound
    && (priceMax !== undefined ? priceMax !== null : rangeMax < maxCatalogPrice)
    ? formatMxnAsDisplayInput(priceMax ?? rangeMax, effectiveRate)
    : '';
  const [minInput, setMinInput] = useState<string>(syncedMinInput);
  const [maxInput, setMaxInput] = useState<string>(syncedMaxInput);
  const [rangeError, setRangeError] = useState<string | null>(null);

  useEffect(() => {
    setMinInput(syncedMinInput);
    setMaxInput(syncedMaxInput);
    setRangeError(null);
  }, [currency, syncedMaxInput, syncedMinInput]);

  const pricePresets = useMemo(
    () => buildPricePresetOptions(maxCatalogPrice, formatMoney, t),
    [formatMoney, maxCatalogPrice, t],
  );
  const maxDisplayPlaceholder = useMemo(
    () => formatMxnAsDisplayInput(maxCatalogPrice, effectiveRate),
    [effectiveRate, maxCatalogPrice],
  );

  const handleApplyRange = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedMin = minInput.trim();
    const trimmedMax = maxInput.trim();
    if (!trimmedMin && !trimmedMax) {
      setRangeError(null);
      if (clearPriceRange) {
        clearPriceRange();
      } else {
        setPriceFilterTouched(false);
        setPriceRange([0, maxCatalogPrice]);
        setCurrentPage(1);
      }
      return;
    }
    const parsedMin = trimmedMin ? Number(trimmedMin) : 0;
    const parsedMax = trimmedMax ? Number(trimmedMax) : null;
    if (!Number.isFinite(parsedMin) || parsedMin < 0) {
      setRangeError(t('pages.productList.priceRangeInvalid'));
      return;
    }
    if (parsedMax !== null && (!Number.isFinite(parsedMax) || parsedMax < 0)) {
      setRangeError(t('pages.productList.priceRangeInvalid'));
      return;
    }
    if (parsedMax !== null && parsedMin > parsedMax) {
      setRangeError(t('pages.productList.priceRangeInvalid'));
      return;
    }
    const nextMinMxn = trimmedMin ? convertDisplayAmountToMxn(parsedMin, effectiveRate) : 0;
    const nextMaxMxn = parsedMax !== null
      ? Math.max(nextMinMxn, convertDisplayAmountToMxn(parsedMax, effectiveRate))
      : null;
    setRangeError(null);
    commitPriceRange([nextMinMxn, nextMaxMxn]);
  };

  const brandFacetMap = new Map((catalogFacets?.brands || []).map((entry) => [entry.name.toLowerCase(), entry.count]));
  const sizeFacetMap = new Map((catalogFacets?.petSizes || []).map((entry) => [entry.value.toLowerCase(), entry.count]));
  const materialFacetMap = new Map((catalogFacets?.materials || []).map((entry) => [entry.value.toLowerCase(), entry.count]));
  const colorFacetMap = new Map((catalogFacets?.colors || []).map((entry) => [entry.value.toLowerCase(), entry.count]));
  const petTypeFacetMap = new Map((catalogFacets?.petTypes || []).map((entry) => [entry.value.toUpperCase(), entry.count]));
  const lifeStageFacetMap = new Map((catalogFacets?.lifeStages || []).map((entry) => [entry.value.toUpperCase(), entry.count]));

  return (
  <div className="product-list__filterStack">
    <div className="product-list__priceFilter" data-price-currency={currency}>
      <div className="product-list__priceHeading">
        <span className="product-list__text product-list__text--strong">{t('pages.productList.price')}</span>
        {isPriceRangeFiltered && clearPriceRange && (
          <ShopButton type="text" icon={<ShopIcon path={SI.close} />} onClick={clearPriceRange}
            aria-label={t('pages.productList.clearPrice')} title={t('pages.productList.clearPrice')} />
        )}
      </div>
      <ShopRangeSlider
        className="product-list__priceSlider"
        min={0}
        max={maxCatalogPrice}
        step={priceStep}
        value={displayedPriceRange}
        ariaLabelForHandle={[
          `${t('pages.productList.price')} ${formatMoney(displayedPriceRange[0])}`,
          `${t('pages.productList.price')} ${formatMoney(displayedPriceRange[1])}`,
        ]}
        onChange={(value) => {
          setPriceFilterTouched(true);
          setPriceRange(value);
          setCurrentPage(1);
        }}
        onChangeComplete={(value) => {
          if (value[0] === 0 && value[1] >= maxCatalogPrice && clearPriceRange) {
            clearPriceRange();
            return;
          }
          commitPriceRange(value[1] >= maxCatalogPrice ? [value[0], null] : value);
        }}
      />
      <span className="product-list__text product-list__text--secondary commerce-atomic">
        {hasOpenUpperBound
          ? t('pages.productList.pricePresetOver', { min: formatMoney(displayedPriceRange[0]) })
          : `${formatMoney(displayedPriceRange[0])} - ${formatMoney(displayedPriceRange[1])}`}
      </span>
      {pricePresets.length > 0 ? (
        <div
          className="product-list__pricePresets"
          role="group"
          aria-label={t('pages.productList.pricePresetsLabel')}
        >
          {pricePresets.map((preset) => {
            const isPresetActive = isPriceRangeFiltered
              && Math.abs(displayedPriceRange[0] - preset.range[0]) < 0.01
              && (
                preset.range[1] === null
                  ? (priceMax === null || (priceMax === undefined && Math.abs(displayedPriceRange[1] - maxCatalogPrice) < 0.01))
                  : (priceMax !== null && Math.abs((priceMax ?? displayedPriceRange[1]) - preset.range[1]) < 0.01)
              );
            return (
              <button
                key={preset.key}
                type="button"
                className={`product-list__pricePresetChip${isPresetActive ? ' product-list__pricePresetChip--active' : ''}`}
                aria-pressed={isPresetActive}
                data-price-preset={preset.key}
                onClick={() => {
                  setRangeError(null);
                  if (isPresetActive && clearPriceRange) {
                    clearPriceRange();
                    return;
                  }
                  commitPriceRange(preset.range);
                }}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      ) : null}
      <form className="product-list__priceInputs" onSubmit={handleApplyRange} noValidate>
        <div className="product-list__priceInputRow">
          <div className="product-list__priceInputField" data-price-min-field="true">
            <label htmlFor={minInputId} className="product-list__priceInputLabel">
              {t('pages.productList.priceMinLabel')}
            </label>
            <ShopInput
              id={minInputId}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={minInput}
              placeholder="0"
              aria-label={t('pages.productList.priceMinLabel')}
              onChange={(event) => {
                setMinInput(event.target.value);
                if (rangeError) setRangeError(null);
              }}
            />
          </div>
          <span className="product-list__priceInputSep" aria-hidden="true">–</span>
          <div className="product-list__priceInputField" data-price-max-field="true">
            <label htmlFor={maxInputId} className="product-list__priceInputLabel">
              {t('pages.productList.priceMaxLabel')}
            </label>
            <ShopInput
              id={maxInputId}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={maxInput}
              placeholder={maxDisplayPlaceholder}
              aria-label={t('pages.productList.priceMaxLabel')}
              onChange={(event) => {
                setMaxInput(event.target.value);
                if (rangeError) setRangeError(null);
              }}
            />
          </div>
        </div>
        {rangeError ? (
          <span
            className="product-list__priceRangeError"
            role="alert"
            data-price-range-error="true"
          >
            {rangeError}
          </span>
        ) : null}
        <ShopButton
          size="small"
          htmlType="submit"
          className="product-list__priceApplyBtn"
          data-price-apply-range="true"
        >
          {t('pages.productList.priceApplyRange')}
        </ShopButton>
      </form>
    </div>
    <div className="product-list__filterGroup">
      <div className="product-list__stockToggleRow">
        <span className="product-list__stockToggleLabel">
          {t('pages.productList.inStockOnly')}
          {catalogFacets ? (
            <span className="product-list__facetCount" data-facet-count="inStock"> ({catalogFacets.inStockCount})</span>
          ) : null}
        </span>
        <ShopSwitch
          checked={inStockOnly}
          onChange={updateInStockOnly}
          ariaLabel={t('pages.productList.inStockOnly')}
          title={t('pages.productList.inStockOnly')}
        />
      </div>
    </div>
    <div className="product-list__filterGroup">
      <span className="product-list__text product-list__text--strong product-list__filterLabel">{t('pages.productList.filterBrand')}</span>
      <ShopSelect
        value={brand}
        onChange={(value) => updateBrand(value || '')}
        className="product-list__brandSelect"
        ariaLabel={t('pages.productList.filterBrand')}
        title={t('pages.productList.filterBrand')}
        options={[
          { value: '', label: t('pages.productList.allBrands') },
          ...brandOptions.map((option) => {
            const count = brandFacetMap.get(option.value.toLowerCase()) ?? option.count;
            return {
              value: option.value,
              label: count !== undefined ? `${option.label} (${count})` : option.label,
            };
          }),
        ]}
        popupClassName="shop-mobile-popup-layer"
        popupZIndex={2700}
      />
    </div>
    <div className="product-list__filterGroup">
      <span className="product-list__text product-list__text--strong product-list__filterLabel">{t('pages.productList.filterMinRating')}</span>
      <div className="product-list__ratingFilterList" role="group" aria-label={t('pages.productList.filterMinRating')}>
        {[
          { value: undefined as number | undefined, label: t('pages.productList.ratingAll') },
          { value: 4, label: t('pages.productList.ratingAndUp', { rating: 4 }) },
          { value: 3, label: t('pages.productList.ratingAndUp', { rating: 3 }) },
        ].map((option) => {
          const isSelected = option.value === undefined ? minRating === undefined : minRating === option.value;
          const thresholdCount = option.value !== undefined ? catalogFacets?.ratingThresholds?.[String(option.value)] : undefined;
          return (
            <button
              key={option.value === undefined ? 'all' : String(option.value)}
              type="button"
              className={`product-list__ratingOption${isSelected ? ' product-list__ratingOption--active' : ''}`}
              aria-pressed={isSelected}
              onClick={() => updateMinRating(option.value)}
            >
              <span>
                {option.label}
                {thresholdCount !== undefined ? (
                  <span className="product-list__facetCount" data-facet-count={`rating-${option.value}`}> ({thresholdCount})</span>
                ) : null}
              </span>
              {option.value !== undefined ? (
                <span className="product-list__ratingStars" aria-hidden="true">
                  <ShopIcon path={SI.star} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
    {updatePetType ? (
      <div>
        <span className="product-list__text product-list__text--strong product-list__filterLabel">{t('petDomain.filterSpecies')}</span>
        <div className="pet-scenario-strip" role="group" aria-label={t('petDomain.filterSpecies')}>
          {(['DOG', 'CAT', 'SMALL_PET'] as const).map((code) => {
            const active = petType === code;
            const count = petTypeFacetMap.get(code);
            return (
              <button
                key={code}
                type="button"
                className="pet-scenario-chip"
                data-pet-type-filter={code}
                aria-pressed={active}
                onClick={() => updatePetType(active ? '' : code)}
              >
                {t(`petDomain.species.${code}`)}
                {count !== undefined ? <span className="product-list__facetCount"> ({count})</span> : null}
              </button>
            );
          })}
        </div>
      </div>
    ) : null}
    {updateLifeStage ? (
      <div>
        <span className="product-list__text product-list__text--strong product-list__filterLabel">{t('petDomain.filterLifeStage')}</span>
        <div className="pet-scenario-strip" role="group" aria-label={t('petDomain.filterLifeStage')}>
          {(['JUNIOR', 'ADULT', 'SENIOR'] as const).map((stage) => {
            const active = lifeStage === stage;
            const count = lifeStageFacetMap.get(stage);
            return (
              <button
                key={stage}
                type="button"
                className="pet-scenario-chip"
                data-life-stage-filter={stage}
                aria-pressed={active}
                onClick={() => updateLifeStage(active ? '' : stage)}
              >
                {t(`petDomain.lifeStages.${stage}`)}
                {count !== undefined ? <span className="product-list__facetCount"> ({count})</span> : null}
              </button>
            );
          })}
        </div>
      </div>
    ) : null}
    <div>
      <span className="product-list__text product-list__text--strong product-list__filterLabel">{t('pages.productList.filterSize')}</span>
      <ShopCheckboxGroup
        value={petSizes}
        aria-label={`${t('pages.productList.filterSize')}: ${t('pages.productList.filters')}`}
        onChange={(value) => updatePetSizes(value.map(String))}
        options={petSizeOptions.map((option) => {
          const count = sizeFacetMap.get(option.value.toLowerCase());
          return {
            value: option.value,
            label: count !== undefined ? (
              <span>{option.label} <span className="product-list__facetCount">({count})</span></span>
            ) : option.label,
          };
        })}
      />
    </div>
    <div>
      <span className="product-list__text product-list__text--strong product-list__filterLabel">{t('pages.productList.filterMaterial')}</span>
      <ShopCheckboxGroup
        value={materials}
        aria-label={`${t('pages.productList.filterMaterial')}: ${t('pages.productList.filters')}`}
        onChange={(value) => updateMaterials(value.map(String))}
        options={materialOptions.map((option) => {
          const count = materialFacetMap.get(option.value.toLowerCase());
          return {
            value: option.value,
            label: count !== undefined ? (
              <span>{option.label} <span className="product-list__facetCount">({count})</span></span>
            ) : option.label,
          };
        })}
      />
    </div>
    <div>
      <span className="product-list__text product-list__text--strong product-list__filterLabel">{t('pages.productList.filterColor')}</span>
      <ShopCheckboxGroup
        value={colors}
        aria-label={`${t('pages.productList.filterColor')}: ${t('pages.productList.filters')}`}
        onChange={(value) => updateColors(value.map(String))}
      >
        {colorOptions.map((option) => {
          const count = colorFacetMap.get(option.value.toLowerCase());
          return (
            <ShopCheckbox key={option.value} value={option.value} aria-label={option.label}>
              <span className="product-list__colorOption">
                <span
                  className="product-list__colorSwatch"
                  style={{ backgroundColor: option.swatch }}
                  aria-hidden="true"
                  data-color-value={option.value}
                />
                <span className="product-list__colorName">
                  {option.label}
                  {count !== undefined ? <span className="product-list__facetCount"> ({count})</span> : null}
                </span>
              </span>
            </ShopCheckbox>
          );
        })}
      </ShopCheckboxGroup>
    </div>
  </div>
  );
};

/** Multipath recovery cards for empty/load-failed catalog states. */
export const ProductListDiscoveryActions: React.FC<{
  actions: ProductListDiscoveryAction[];
  t: ProductListTranslate;
}> = ({ actions, t }) => (
  <div className="product-list__emptyDiscovery" aria-label={t('pages.productList.guideTitle')}>
    {actions.map((action) => (
      <button
        key={action.key}
        type="button"
        className={`product-list__emptyDiscoveryCard${action.primary ? ' product-list__emptyDiscoveryCard--primary' : ''}`}
        aria-label={action.ariaLabel}
        title={action.ariaLabel}
        onClick={action.onClick}
      >
        <span className="product-list__emptyDiscoveryIcon">{action.icon}</span>
        <span>
          <strong>{action.title}</strong>
          <small>{action.text}</small>
        </span>
      </button>
    ))}
  </div>
);

export const ProductListLoadingPanel: React.FC<{ t: ProductListTranslate }> = ({ t }) => (
  <div className="product-list__loading" role="status" aria-live="polite" aria-busy="true" aria-label={t('common.loading')}>
    <StatsStripSkeleton cols={3} />
    <div className="product-list__loadingGrid">
      <ProductCardSkeleton count={12} />
    </div>
  </div>
);

export const ProductListLoadRecoveryPanel: React.FC<{
  allCategoriesRecoveryActionLabel: string;
  couponsRecoveryActionLabel: string;
  discoveryActions: ProductListDiscoveryAction[];
  onRetry: () => void;
  openSupport: () => void;
  refreshCatalogActionLabel: string;
  supportRecoveryActionLabel: string;
  t: ProductListTranslate;
  navigate: NavigateFunction;
}> = ({
  allCategoriesRecoveryActionLabel,
  discoveryActions,
  onRetry,
  refreshCatalogActionLabel,
  t,
  navigate,
}) => {
  const secondaryDiscoveryActions = discoveryActions.filter((action) => action.key !== 'catalog');

  return (
    <div className="product-list__loadFailed" data-product-list-load-recovery="true">
      <PageError
        className="product-list__loadError"
        title={t('pages.productList.fetchFailed')}
        description={(
          <div className="product-list__recovery">
            <span className="product-list__text">{t('pages.productList.loadRecoveryText')}</span>
            <div className="product-list__recoveryTips">
              <span>{t('pages.productList.loadRecoveryTipRefresh')}</span>
              <span>{t('pages.productList.loadRecoveryTipFilters')}</span>
              <span>{t('pages.productList.loadRecoveryTipSupport')}</span>
            </div>
          </div>
        )}
        actions={[
          {
            key: 'retry',
            label: refreshCatalogActionLabel,
            onClick: onRetry,
            type: 'primary',
          },
          {
            key: 'all',
            label: allCategoriesRecoveryActionLabel,
            onClick: () => navigate('/products'),
            type: 'default',
          },
        ]}
      />
      {secondaryDiscoveryActions.length > 0 ? (
        <div className="product-list__recovery product-list__recovery--secondary">
          <ProductListDiscoveryActions actions={secondaryDiscoveryActions} t={t} />
        </div>
      ) : null}
    </div>
  );
};

export const ProductListEmptyPanel: React.FC<{
  activeFilterCount: number;
  categoryId?: number;
  collection?: string;
  discoveryActions: ProductListDiscoveryAction[];
  emptyAllCategoriesActionLabel: string;
  emptyCouponsActionLabel: string;
  emptyPetFinderActionLabel: string;
  emptyResetFiltersActionLabel: string;
  keyword: string;
  openSupport: () => void;
  resetFilters: () => void;
  supportRecoveryActionLabel: string;
  t: ProductListTranslate;
  navigate: NavigateFunction;
}> = ({
  activeFilterCount,
  categoryId,
  collection,
  discoveryActions,
  emptyAllCategoriesActionLabel,
  emptyPetFinderActionLabel,
  emptyResetFiltersActionLabel,
  keyword,
  resetFilters,
  t,
  navigate,
}) => {
  const secondaryDiscoveryActions = discoveryActions.filter((action) => action.key !== 'catalog');
  const dogFoodLabel = t('pages.productList.recoveryChipDogFood');
  const catTreatsLabel = t('pages.productList.recoveryChipCatTreats');
  const toysLabel = t('pages.productList.recoveryChipToys');
  const bestsellersLabel = t('pages.productList.recoveryChipBestsellers');
  const recoverySuggestions = [
    { key: 'dog-food', label: dogFoodLabel, to: '/products?keyword=food' },
    { key: 'cat-treats', label: catTreatsLabel, to: '/products?keyword=treats' },
    { key: 'toys', label: toysLabel, to: '/products?keyword=toys' },
    { key: 'bestsellers', label: bestsellersLabel, to: '/products?sort=positive-rate-desc' },
  ];

  return (
    <PageEmpty
      className="product-list__empty"
      data-product-list-empty-actions="true"
      description={(
        <div className="product-list__emptyContent">
          <div>{t('pages.productList.empty')}</div>
          <div
            className="product-list__recoverySuggestions"
            role="group"
            aria-label={t('pages.productList.recoverySuggestionsTitle')}
            data-product-list-recovery-chips="true"
          >
            <span className="product-list__recoverySuggestionsTitle">
              {t('pages.productList.recoverySuggestionsTitle')}
            </span>
            <div className="product-list__recoveryChips">
              {recoverySuggestions.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="product-list__recoveryChip"
                  data-recovery-chip={chip.key}
                  onClick={() => navigate(chip.to)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
          {secondaryDiscoveryActions.length > 0 ? (
            <ProductListDiscoveryActions actions={secondaryDiscoveryActions} t={t} />
          ) : null}
        </div>
      )}
      actions={[
        (keyword || categoryId || collection || activeFilterCount > 0)
          ? {
              key: 'reset',
              label: emptyResetFiltersActionLabel,
              onClick: resetFilters,
            }
          : {
              key: 'all',
              label: emptyAllCategoriesActionLabel,
              onClick: () => navigate('/products'),
            },
        {
          key: 'pet-finder',
          label: emptyPetFinderActionLabel,
          onClick: () => navigate('/pet-finder'),
          type: 'default',
        },
      ]}
    />
  );
};

export const ProductListResultsGrid: React.FC<{
  alertedStockProductIds: Set<number>;
  currentPage: number;
  formatMoney: (value?: number | null) => string;
  handleCompare: (event: React.MouseEvent, product: Product) => void;
  handleProductPageChange: (page: number) => void;
  handleStockAlert: (event: React.MouseEvent, product: Product, stockAlerted: boolean) => void;
  handleWishlistToggle: (event: React.MouseEvent, product: Product) => void;
  openProductPreview: (event: React.MouseEvent, product: Product) => void;
  openQuickAdd: (event: React.MouseEvent, product: Product, initialOptions?: Record<string, string>) => void;
  pageSize: number;
  paginatedProducts: Product[];
  prefetchProduct: (productId: number) => void;
  productCountForUi: number;
  productListProductName: (product: Product) => string;
  renderSavingsText: (amount: number) => React.ReactNode;
  t: ProductListTranslate;
  viewMode?: ProductListViewMode;
  wishlistedProductIds: Set<number>;
  isProductCompared: (productId: number) => boolean;
}> = ({
  alertedStockProductIds,
  currentPage,
  formatMoney,
  handleCompare,
  handleProductPageChange,
  handleStockAlert,
  handleWishlistToggle,
  openProductPreview,
  openQuickAdd,
  pageSize,
  paginatedProducts,
  prefetchProduct,
  productCountForUi,
  productListProductName,
  renderSavingsText,
  t,
  viewMode = 'grid',
  wishlistedProductIds,
  isProductCompared,
}) => (
  <>
    <div className={`product-list__grid${viewMode === 'list' ? ' product-list__grid--list' : ''}`} data-view-mode={viewMode}>
      {paginatedProducts.map((product, index) => (
        <ProductListCard
          key={product.id}
          product={product}
          index={index}
          currentPage={currentPage}
          productName={productListProductName(product)}
          viewMode={viewMode}
          wishlisted={wishlistedProductIds.has(product.id)}
          stockAlerted={alertedStockProductIds.has(product.id)}
          compared={isProductCompared(product.id)}
          t={t}
          formatMoney={formatMoney}
          renderSavingsText={renderSavingsText}
          onPrefetch={prefetchProduct}
          onPreview={openProductPreview}
          onQuickAdd={openQuickAdd}
          onStockAlert={handleStockAlert}
          onWishlistToggle={handleWishlistToggle}
          onCompare={handleCompare}
        />
      ))}
    </div>
    {productCountForUi > pageSize && (
      <div className="product-list__pagination">
        <ShopPagination
          current={currentPage}
          total={productCountForUi}
          pageSize={pageSize}
          onChange={handleProductPageChange}
          showTotal={(total) => t('pages.productList.count', { count: total })}
          prevLabel={t('common.previousPage')}
          nextLabel={t('common.nextPage')}
          ariaLabel={t('pages.productList.count', { count: productCountForUi })}
        />
      </div>
    )}
  </>
);

export const ProductListFilterDrawer: React.FC<{
  activeRefinementCount: number;
  applyRefinementsActionLabel: string;
  categoryPanel: React.ReactNode;
  filterDrawerOpen: boolean;
  filterPanel: React.ReactNode;
  productCountLabel: string;
  resetMobileRefinements: () => void;
  resetRefinementsActionLabel: string;
  setFilterDrawerOpen: (open: boolean) => void;
  t: ProductListTranslate;
}> = ({
  activeRefinementCount,
  applyRefinementsActionLabel,
  categoryPanel,
  filterDrawerOpen,
  filterPanel,
  productCountLabel,
  resetMobileRefinements,
  resetRefinementsActionLabel,
  setFilterDrawerOpen,
  t,
}) => (
  <ShopDrawer
    open={filterDrawerOpen}
    onClose={() => setFilterDrawerOpen(false)}
    placement="bottom"
    height="82vh"
    rootClassName="product-list__filterDrawerRoot"
    className="profile-mobile-safe-modal product-list__mobileDrawer"
    ariaLabel={t('pages.productList.filters')}
    closeLabel={t('common.close', { defaultValue: 'Close' })}
    title={(
      <div className="product-list__inlineRow">
        <ShopIcon path={SI.filter} />
        <span>{t('pages.productList.filters')}</span>
        {activeRefinementCount > 0 ? <ShopTag color="blue">{t('pages.productList.activeFilters', { count: activeRefinementCount })}</ShopTag> : null}
      </div>
    )}
    extra={(
      <ShopButton type="link" disabled={activeRefinementCount === 0} aria-label={resetRefinementsActionLabel} title={resetRefinementsActionLabel} onClick={resetMobileRefinements}>
        {t('pages.productList.resetFilters')}
      </ShopButton>
    )}
  >
    <div className="product-list__drawerContent">
      <section className="product-list__drawerSummary" aria-live="polite">
        <span>{productCountLabel}</span>
        <strong>
          {activeRefinementCount > 0
            ? t('pages.productList.activeFilters', { count: activeRefinementCount })
            : t('pages.productList.allCategories')}
        </strong>
      </section>
      <div className="product-list__drawerPanels">
        <section className="product-list__panel product-list__drawerPanel" aria-label={t('pages.productList.drawerCategoryTitle')}>
          <div className="product-list__panelHead">
            <h2 className="product-list__panelTitle">{t('pages.productList.drawerCategoryTitle')}</h2>
          </div>
          <div className="product-list__panelBody">
            {categoryPanel}
          </div>
        </section>
        <section className="product-list__panel product-list__drawerPanel" aria-label={t('pages.productList.drawerFilterTitle')}>
          <div className="product-list__panelHead">
            <h2 className="product-list__panelTitle">{t('pages.productList.drawerFilterTitle')}</h2>
          </div>
          <div className="product-list__panelBody">
            {filterPanel}
          </div>
        </section>
      </div>
      <div className="product-list__drawerFooter">
        <ShopButton size="large" disabled={activeRefinementCount === 0} aria-label={resetRefinementsActionLabel} title={resetRefinementsActionLabel} onClick={resetMobileRefinements}>
          {t('pages.productList.resetFilters')}
        </ShopButton>
        <ShopButton type="primary" size="large" aria-label={applyRefinementsActionLabel} title={applyRefinementsActionLabel} onClick={() => setFilterDrawerOpen(false)}>
          {t('pages.productList.applyFilters')}
        </ShopButton>
      </div>
    </div>
  </ShopDrawer>
);
