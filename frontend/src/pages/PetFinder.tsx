import React, { useEffect, useMemo, useState } from 'react';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopSelect from '../components/ShopSelect';
import ShopRangeSlider from '../components/ShopRangeSlider';
import ShopSkeleton from '../components/ShopSkeleton';
import { useNavigate } from 'react-router-dom';
import { createApiAbortController, productApi } from '../api';
import { cartApi, petProfileApi } from '../api';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { buildBreadcrumbStructuredData } from '../utils/structuredData';
import { useMarket } from '../hooks/useMarket';
import { usePetProfiles } from '../hooks/usePetProfiles';
import type { PetProfile, ProductPublic as Product } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { openCartDrawerWithSnapshot } from '../utils/cartDrawer';
import { hasAuthenticatedCartSession } from '../utils/cartSession';
import { addGuestCartItem, getGuestCartItems } from '../utils/guestCart';
import { localizeProduct } from '../utils/localizedProduct';
import { hasPendingPurchaseChoice } from '../utils/purchaseChoice';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { loadFallbackProductCatalog, loadProductCatalogSnapshot, saveProductCatalogSnapshot } from '../utils/productCatalogSnapshot';
import { getLocalStorageItem, setLocalStorageItem } from '../utils/safeStorage';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import PageError from '../components/PageError';
import PageEmpty from '../components/PageEmpty';
import { dispatchDomEvent } from '../utils/domEvents';
import ShopButton from '../components/ShopButton';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import {
  assessProductForPet,
  derivePetLifeStage,
  estimateConsumableSupply,
  matchesPetCareScenario,
  PET_CARE_SCENARIO_KEYS,
  type PetCareScenarioKey,
  type PetFitAssessment,
} from '../utils/petFit';
import '../styles/pet-domain.css';
import './PetFinder.css';

type PetType = 'all' | 'dog' | 'cat' | 'small';
type NeedType = 'all' | 'play' | 'walk' | 'sleep' | 'smart' | 'groom' | 'food';
type Priority = 'best' | 'rating' | 'deal' | 'budget';

const FINDER_STORAGE_KEY = 'shop-pet-finder-preferences';
const DEFAULT_BUDGET: [number, number] = [0, 500];
const FINDER_CANDIDATE_KEYWORDS = [
  'dog', 'cat', 'small pet', 'toy', 'leash', 'bed', 'smart', 'groom', 'food', 'feeder', 'water', 'litter',
];

const normalizeBudget = (value: unknown, maxBudget = DEFAULT_BUDGET[1]): [number, number] => {
  if (!Array.isArray(value)) {
    return DEFAULT_BUDGET;
  }
  const lower = Math.max(0, Math.min(Number(value[0]) || 0, maxBudget));
  const upper = Math.max(0, Math.min(Number(value[1]) || DEFAULT_BUDGET[1], maxBudget));
  return lower <= upper ? [lower, upper] : [upper, lower];
};

const keywordMap: Record<Exclude<PetType, 'all'> | Exclude<NeedType, 'all'>, string[]> = {
  dog: ['dog', 'puppy', 'canine', 'leash', 'harness', 'collar'],
  cat: ['cat', 'kitten', 'litter', 'scratcher', 'feline'],
  small: ['small pet', 'rabbit', 'hamster', 'guinea', 'bird'],
  play: ['toy', 'play', 'ball', 'chew', 'interactive', 'scratch'],
  walk: ['walk', 'leash', 'harness', 'collar', 'travel', 'carrier'],
  sleep: ['bed', 'blanket', 'sleep', 'mat', 'cushion', 'house'],
  smart: ['smart', 'automatic', 'camera', 'tracker', 'sensor', 'device'],
  groom: ['groom', 'brush', 'clean', 'shampoo', 'nail', 'comb'],
  food: ['food', 'treat', 'bowl', 'feeder', 'water', 'litter'],
};

const canonicalSearchTokenMap: Record<Exclude<PetType, 'all'> | Exclude<NeedType, 'all'>, string> = {
  dog: keywordMap.dog[0],
  cat: keywordMap.cat[0],
  small: keywordMap.small[0],
  play: keywordMap.play[0],
  walk: keywordMap.walk[1],
  sleep: keywordMap.sleep[0],
  smart: keywordMap.smart[0],
  groom: keywordMap.groom[0],
  food: keywordMap.food[0],
};

const multilingualKeywordAliases: Record<Exclude<PetType, 'all'> | Exclude<NeedType, 'all'>, string[]> = {
  dog: ['perro', 'cachorro', 'correa', 'arnés', 'arnes', '狗', '犬', '幼犬', '牵引绳', '项圈', '胸背'],
  cat: ['gato', 'gatito', 'arena', 'rascador', 'felino', '猫', '幼猫', '猫砂', '猫抓板'],
  small: ['mascota pequeña', 'conejo', 'hámster', 'cobayo', 'ave', '小宠', '兔', '仓鼠', '豚鼠', '鸟'],
  play: ['juguete', 'juego', 'pelota', 'morder', 'interactivo', 'puzzle', '玩具', '咬胶', '互动', '球', '磨牙', '益智'],
  walk: ['paseo', 'correa', 'arnés', 'arnes', 'viaje', 'transportadora', '遛', '牵引', '出门', '航空箱', '外出包', '出行'],
  sleep: ['cama', 'manta', 'descanso', 'colchón', 'hamaca', 'sofá', '床', '窝', '毯', '垫', '吊床', '睡眠'],
  smart: ['inteligente', 'automático', 'automatico', 'programable', 'app', '智能', '自动', '定时', '远程', '传感'],
  groom: ['cepillo', 'champú', 'champu', 'limpieza', 'toallitas', 'deslanador', 'piel', '护理', '梳', '洗护', '沐浴', '湿巾', '清洁', '除毛'],
  food: ['alimento', 'premio', 'plato', 'comedero', 'fuente', 'agua', 'salmón', 'atún', '粮', '零食', '碗', '喂食器', '饮水机', '饮水', '主粮'],
};

const multilingualKeywordsFor = (key: Exclude<PetType, 'all'> | Exclude<NeedType, 'all'>) => [
  ...keywordMap[key],
  ...multilingualKeywordAliases[key],
];

const uniqueFinderKeywords = (keywords: string[]) => {
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const keyword of keywords) {
    const value = keyword.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    normalized.push(value);
    if (normalized.length >= 12) break;
  }
  return normalized;
};

const finderCandidateKeywords = (petType: PetType, need: NeedType) => {
  const selectedKeywords = [
    ...(petType === 'all' ? [] : keywordMap[petType]),
    ...(need === 'all' ? [] : keywordMap[need]),
  ];
  return uniqueFinderKeywords(selectedKeywords.length > 0 ? selectedKeywords : FINDER_CANDIDATE_KEYWORDS);
};

const loadLiveFinderProducts = async (petType: PetType, need: NeedType, signal?: AbortSignal) => {
  try {
    const res = await productApi.getFinderCandidates(finderCandidateKeywords(petType, need), 36, { signal });
    if (res.data.length > 0) {
      return res.data;
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    reportNonBlockingError('PetFinder.loadOptimizedCandidates', error);
  }
  const res = await productApi.getAll(undefined, undefined, undefined, undefined, { signal });
  return res.data;
};

const normalizeStoredBudget = (value: unknown): [number, number] => {
  if (!Array.isArray(value)) {
    return DEFAULT_BUDGET;
  }
  const rawLower = Number(value[0]);
  const rawUpper = Number(value[1]);
  const lower = Number.isFinite(rawLower) && rawLower >= 0 ? rawLower : DEFAULT_BUDGET[0];
  const upper = Number.isFinite(rawUpper) && rawUpper > 0 ? rawUpper : DEFAULT_BUDGET[1];
  return lower <= upper ? [lower, upper] : [upper, lower];
};

const readPreferences = () => {
  try {
    const parsed = JSON.parse(getLocalStorageItem(FINDER_STORAGE_KEY) || '{}');
    const hasExplicitBudgetFlag = typeof parsed.budgetCustomized === 'boolean';
    const hasCustomBudget = hasExplicitBudgetFlag
      ? parsed.budgetCustomized === true
      : (Array.isArray(parsed.budget) && (Number(parsed.budget[0]) !== DEFAULT_BUDGET[0] || Number(parsed.budget[1]) !== DEFAULT_BUDGET[1]));
    return {
      petType: (parsed.petType || 'all') as PetType,
      need: (parsed.need || 'all') as NeedType,
      priority: (parsed.priority || 'best') as Priority,
      budget: normalizeStoredBudget(parsed.budget),
      budgetCustomized: hasCustomBudget,
    };
  } catch (error) {
    reportNonBlockingError('PetFinder.readPreferences', error);
    return {
      petType: 'all' as PetType,
      need: 'all' as NeedType,
      priority: 'best' as Priority,
      budget: DEFAULT_BUDGET,
      budgetCustomized: false,
    };
  }
};

const productText = (product: Product) => [
  product.name,
  product.description,
  product.brand,
  product.tag,
  ...Object.entries(product.specifications || {}).flatMap(([key, value]) => [key, value]),
].join(' ').toLowerCase();

const productPrice = (product: Product) => product.effectivePrice ?? product.price;
const isInStock = (product: Product) => product.stock === undefined || product.stock > 0;
const normalizeMatchPercent = (score: number, maxScore: number): number => {
  if (!Number.isFinite(score) || score <= 0 || !Number.isFinite(maxScore) || maxScore <= 0) {
    return 50;
  }
  const ratio = Math.max(0, Math.min(1, score / maxScore));
  return Math.max(50, Math.min(99, Math.round(50 + ratio * 49)));
};

const mapProfilePetType = (petType: PetProfile['petType']): PetType => {
  if (petType === 'DOG') return 'dog';
  if (petType === 'CAT') return 'cat';
  if (petType === 'SMALL_PET') return 'small';
  return 'all';
};

const resolvePetSizeBucket = (pet: PetProfile): 'small' | 'medium' | 'large' | null => {
  if (pet.size === 'SMALL') return 'small';
  if (pet.size === 'MEDIUM') return 'medium';
  if (pet.size === 'LARGE') return 'large';
  if (typeof pet.weight === 'number' && Number.isFinite(pet.weight) && pet.weight > 0) {
    if (pet.weight <= 8) return 'small';
    if (pet.weight <= 22) return 'medium';
    return 'large';
  }
  return null;
};

const petSizeKeywordTokens: Record<'small' | 'medium' | 'large', string[]> = {
  small: ['small', 'mini', 'pequeñ', 'chico', '小型', '小号'],
  medium: ['medium', 'mediano', '中型', '中号'],
  large: ['large', 'xl', 'grande', '大型', '大号'],
};

const PetFinder: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  usePageTitle(t('pages.petFinder.title'));
  const petFinderJsonLd = useMemo(
    () => buildBreadcrumbStructuredData([
      { name: t('nav.ariaHome'), path: '/' },
      { name: t('pages.petFinder.title'), path: '/pet-finder' },
    ]),
    [t],
  );
  useDocumentMeta({
    title: t('pages.petFinder.title'),
    description: t('pages.petFinder.seoDescription'),
    path: '/pet-finder',
    type: 'website',
    siteName: t('common.siteTitle'),
    jsonLdId: 'pet-finder-breadcrumb',
    jsonLd: petFinderJsonLd,
  });
  const { formatMoney } = useMarket();
  const { pets, activePetId, setActivePetId } = usePetProfiles();
  const stored = useMemo(() => readPreferences(), []);
  const [products, setProducts] = useState<Product[]>([]);
  const [searchTextByProductId, setSearchTextByProductId] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [usingCatalogFallback, setUsingCatalogFallback] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [petType, setPetType] = useState<PetType>(stored.petType);
  const [need, setNeed] = useState<NeedType>(stored.need);
  const [budget, setBudget] = useState<[number, number]>(stored.budget);
  const [budgetCustomized, setBudgetCustomized] = useState<boolean>(stored.budgetCustomized);
  const [priority, setPriority] = useState<Priority>(stored.priority);
  const [scenario, setScenario] = useState<PetCareScenarioKey | null>(null);
  const [prefilledPetId, setPrefilledPetId] = useState<number | null>(null);
  const [quickAddingId, setQuickAddingId] = useState<number | null>(null);
  const prefilledPet = useMemo(
    () => (prefilledPetId !== null ? pets.find((pet) => pet.id === prefilledPetId) || null : null),
    [pets, prefilledPetId],
  );
  const maxBudget = useMemo(() => {
    const highestPrice = products.reduce((max, product) => Math.max(max, productPrice(product)), DEFAULT_BUDGET[1]);
    return Math.max(DEFAULT_BUDGET[1], Math.ceil(highestPrice / 50) * 50);
  }, [products]);
  const finderProductName = (product: Pick<Product, 'id' | 'name'>) => (
    (product.name || '').trim() || t('pages.profile.productFallback', { id: product.id })
  );

  const retryFinderProducts = () => {
    setReloadKey((value) => value + 1);
  };

  useEffect(() => {
    let isCurrent = true;
    const abortController = createApiAbortController();
    const isActive = () => isCurrent && !abortController.signal.aborted;
    const fetchProducts = async () => {
      try {
        setLoading(true);
        const [petMatches, finderCandidates] = await Promise.all([
          prefilledPetId && typeof petProfileApi?.getRecommendations === 'function'
            ? petProfileApi.getRecommendations(prefilledPetId, 12, { signal: abortController.signal })
              .then((res) => (Array.isArray(res?.data) ? res.data : []))
              .catch((error: unknown) => {
                if (abortController.signal.aborted) throw error;
                reportNonBlockingError('PetFinder.loadPetRecommendations', error);
                return [] as Product[];
              })
            : Promise.resolve([] as Product[]),
          loadLiveFinderProducts(petType, need, abortController.signal),
        ]);
        const seenLiveIds = new Set<number>();
        const liveProducts = [...petMatches, ...finderCandidates].filter((product) => {
          if (!product?.id || seenLiveIds.has(product.id)) return false;
          seenLiveIds.add(product.id);
          return true;
        });
        if (!isActive()) return;
        const applyFinderCatalog = (rawProducts: Product[]) => {
          const localizedProducts = rawProducts.map((product) => localizeProduct(product, language));
          const nextSearchIndex: Record<number, string> = {};
          rawProducts.forEach((rawProduct, index) => {
            const localized = localizedProducts[index];
            nextSearchIndex[rawProduct.id] = `${productText(rawProduct)} ${productText(localized)}`;
          });
          setProducts(localizedProducts);
          setSearchTextByProductId(nextSearchIndex);
        };
        if (liveProducts.length > 0) {
          saveProductCatalogSnapshot(liveProducts);
          applyFinderCatalog(liveProducts);
          setUsingCatalogFallback(false);
        } else {
          const snapshot = loadProductCatalogSnapshot();
          const fallbackProducts = snapshot?.products?.length
            ? snapshot.products
            : loadFallbackProductCatalog();
          applyFinderCatalog(fallbackProducts);
          setUsingCatalogFallback(fallbackProducts.length > 0);
        }
        setLoadError(false);
      } catch (error) {
        if (!isActive()) return;
        reportNonBlockingError('PetFinder.loadProducts', error);
        const snapshot = loadProductCatalogSnapshot();
        const fallbackProducts = snapshot?.products?.length
          ? snapshot.products
          : loadFallbackProductCatalog();
        const localizedFallback = fallbackProducts.map((product) => localizeProduct(product, language));
        const fallbackSearchIndex: Record<number, string> = {};
        fallbackProducts.forEach((rawProduct, index) => {
          fallbackSearchIndex[rawProduct.id] = `${productText(rawProduct)} ${productText(localizedFallback[index])}`;
        });
        setProducts(localizedFallback);
        setSearchTextByProductId(fallbackSearchIndex);
        setUsingCatalogFallback(fallbackProducts.length > 0);
        setLoadError(fallbackProducts.length === 0);
      } finally {
        if (isActive()) {
          setLoading(false);
        }
      }
    };
    fetchProducts();
    return () => {
      isCurrent = false;
      abortController.abort();
    };
  }, [language, need, petType, prefilledPetId, reloadKey]);

  useEffect(() => {
    setLocalStorageItem(FINDER_STORAGE_KEY, JSON.stringify({ petType, need, budget, budgetCustomized, priority }));
  }, [budget, budgetCustomized, need, petType, priority]);

  useEffect(() => {
    if (products.length === 0) return;
    setBudget((current) => (budgetCustomized ? normalizeBudget(current, maxBudget) : [0, maxBudget]));
  }, [budgetCustomized, maxBudget, products.length]);

  const matches = useMemo(() => {
    const selectedKeywords = [
      ...(petType === 'all' ? [] : multilingualKeywordsFor(petType)),
      ...(need === 'all' ? [] : multilingualKeywordsFor(need)),
    ];
    const prefilledSizeBucket = prefilledPet ? resolvePetSizeBucket(prefilledPet) : null;
    const prefilledSizeTokens = prefilledSizeBucket ? petSizeKeywordTokens[prefilledSizeBucket] : [];
    const prefilledBreedToken = prefilledPet ? String(prefilledPet.breed || '').trim().toLowerCase() : '';
    const scored = products.reduce<Array<{ product: Product; score: number; keywordHits: number; budgetFit: boolean; fit: PetFitAssessment | null }>>((entries, product) => {
      if (scenario && !matchesPetCareScenario(product, scenario)) {
        return entries;
      }
      const text = searchTextByProductId[product.id] || productText(product);
      const price = productPrice(product);
      const keywordHits = selectedKeywords.reduce((count, keyword) => count + (text.includes(keyword) ? 1 : 0), 0);
      const budgetFit = price >= budget[0] && price <= budget[1];
      const rating = Number(product.averageRating || 0);
      const discount = product.effectiveDiscountPercent || product.discount || 0;
      const stockBonus = isInStock(product) ? 10 : -20;
      let score = keywordHits * 18 + (budgetFit ? 24 : -18) + rating * 4 + Math.min(discount, 40) * 0.6 + stockBonus;
      if (prefilledSizeTokens.length > 0 && prefilledSizeTokens.some((token) => text.includes(token))) {
        score += 12;
      }
      if (prefilledBreedToken && text.includes(prefilledBreedToken)) {
        score += 10;
      }
      const fit = prefilledPet ? assessProductForPet(product, prefilledPet) : null;
      if (fit) {
        score += fit.scoreDelta;
      }
      if (product.isFeatured) score += 8;
      if (priority === 'rating') score += rating * 8;
      if (priority === 'deal') score += discount * 1.2;
      if (priority === 'budget') score += Math.max(0, budget[1] - price) / 12;
      if (budgetFit && (selectedKeywords.length === 0 || keywordHits > 0)) {
        entries.push({ product, score, keywordHits, budgetFit, fit });
      }
      return entries;
    }, []);
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, 12);
  }, [budget, need, petType, prefilledPet, priority, products, scenario, searchTextByProductId]);

  const finderInsights = useMemo(() => {
    const metrics = matches.reduce((acc, match) => {
      if (isInStock(match.product)) acc.readyMatches += 1;
      if ((match.product.effectiveDiscountPercent || match.product.discount || 0) > 0) acc.dealMatches += 1;
      if (Number(match.product.averageRating || 0) >= 4.5) acc.topRatedMatches += 1;
      return acc;
    }, { readyMatches: 0, dealMatches: 0, topRatedMatches: 0 });
    const bestMatch = matches[0]?.product;
    const bestMatchPrice = bestMatch ? productPrice(bestMatch) : 0;
    const nextAction = bestMatch
      ? isInStock(bestMatch)
        ? 'view'
        : 'search'
      : 'search';
    return {
      readyMatches: metrics.readyMatches,
      dealMatches: metrics.dealMatches,
      topRatedMatches: metrics.topRatedMatches,
      bestMatch,
      bestMatchPrice,
      nextAction,
    };
  }, [matches]);

  const maxMatchScore = useMemo(
    () => matches.reduce((best, entry) => Math.max(best, entry.score), 0),
    [matches],
  );

  const applySavedPetProfile = (pet: PetProfile) => {
    const nextPetType = mapProfilePetType(pet.petType);
    setPetType(nextPetType);
    setActivePetId(pet.id);
    setPrefilledPetId(pet.id);
    announceAccessibleMessage(t('pages.petFinder.prefilledForPet', { name: pet.name }), 'success');
  };

  const resetFinderFilters = () => {
    setPetType('all');
    setNeed('all');
    setPriority('best');
    setScenario(null);
    setBudgetCustomized(false);
    setBudget([0, maxBudget]);
    setPrefilledPetId(null);
  };

  const handleQuickAdd = async (product: Product) => {
    if (!isInStock(product) || quickAddingId === product.id) return;
    if (hasPendingPurchaseChoice(product)) {
      navigate(`/products/${product.id}`);
      return;
    }
    setQuickAddingId(product.id);
    try {
      if (hasAuthenticatedCartSession()) {
        await cartApi.addItem(0, product.id, 1);
        const res = await cartApi.getItems(0);
        dispatchDomEvent('shop:cart-updated', { items: res.data });
        void openCartDrawerWithSnapshot({ items: res.data });
      } else {
        const added = addGuestCartItem(product, 1);
        if (!added) {
          announceAccessibleMessage(t('messages.addFailed'), 'error');
          return;
        }
        const nextItems = getGuestCartItems();
        dispatchDomEvent('shop:cart-updated', { items: nextItems });
        void openCartDrawerWithSnapshot({ items: nextItems });
      }
      announceAccessibleMessage(t('messages.addCartSuccess'), 'success');
    } catch (error: unknown) {
      announceAccessibleMessage(getApiErrorMessage(error, t('messages.addFailed'), language), 'error');
    } finally {
      setQuickAddingId((current) => (current === product.id ? null : current));
    }
  };

  const applyAsSearch = () => {
    const params = new URLSearchParams();
    const terms = [
      petType !== 'all' ? canonicalSearchTokenMap[petType] : '',
      need !== 'all' ? canonicalSearchTokenMap[need] : '',
    ].filter(Boolean).join(' ');
    if (terms) params.set('keyword', terms);
    if (budget[0] > 0) params.set('minPrice', String(budget[0]));
    if (budgetCustomized || budget[1] < maxBudget) params.set('maxPrice', String(budget[1]));
    const query = params.toString();
    navigate(`/products${query ? `?${query}` : ''}`);
  };

  return (
    <div className="pet-finder-page">
      <ShopBreadcrumb
        ariaLabel={t('pages.petFinder.title')}
        items={[
          { key: 'home', label: t('nav.ariaHome'), path: '/' },
          { key: 'petFinder', label: t('pages.petFinder.title') },
        ]}
      />
      <div className="pet-finder-page__layout">
        <section className="pet-finder-page__finderCard" aria-label={t('pages.petFinder.title')}>
          <div className="pet-finder-page__finderShell">
            <div className="pet-finder-page__finderIntro">
              <div className="pet-finder-page__introStack">
                <h1 className="pet-finder-page__title">
                  <ShopIcon path={SI.gift} /> {t('pages.petFinder.title')}
                </h1>
                <p className="pet-finder-page__text pet-finder-page__paragraph pet-finder-page__text--secondary pet-finder-page__subtitle">{t('pages.petFinder.subtitle')}</p>
              </div>
            </div>
            {pets.length > 0 ? (
              <div
                className="pet-finder-page__chipRow"
                data-pet-finder-saved-pets="true"
                role="group"
                aria-label={t('pages.petFinder.savedPetsLabel')}
              >
                <span className="pet-finder-page__text pet-finder-page__text--strong">
                  {t('pages.petFinder.savedPetsLabel')}
                </span>
                {pets.map((pet) => {
                  const isMatched = prefilledPet?.id === pet.id;
                  const isCurrentActive = isMatched || (prefilledPet === null && activePetId === pet.id);
                  const sizeBucket = resolvePetSizeBucket(pet);
                  const sizeMeta = [
                    sizeBucket ? sizeBucket.toUpperCase() : '',
                    typeof pet.weight === 'number' && Number.isFinite(pet.weight) && pet.weight > 0 ? `${pet.weight}kg` : '',
                  ].filter(Boolean).join(' · ');
                  const pillLabel = t('pages.petFinder.matchForPet', { name: pet.name });
                  const accessiblePillLabel = sizeMeta ? `${pillLabel} (${sizeMeta})` : pillLabel;
                  return (
                    <ShopButton
                      key={pet.id}
                      type={isMatched ? 'primary' : 'default'}
                      size="small"
                      aria-pressed={isMatched}
                      aria-label={accessiblePillLabel}
                      title={accessiblePillLabel}
                      data-active-pet={isCurrentActive ? 'true' : undefined}
                      onClick={() => applySavedPetProfile(pet)}
                    >
                      {sizeMeta ? `${pillLabel} · ${sizeMeta}` : pillLabel}
                    </ShopButton>
                  );
                })}
                {prefilledPet ? (
                  <ShopTag color="green" data-pet-finder-prefilled-tag="true">
                    {t('pages.petFinder.prefilledForPet', { name: prefilledPet.name })}
                    {(() => {
                      const lifeStage = derivePetLifeStage(prefilledPet.birthday);
                      return lifeStage ? ` · ${t(`petDomain.lifeStages.${lifeStage}`)}` : '';
                    })()}
                  </ShopTag>
                ) : null}
              </div>
            ) : null}
            <div className="pet-scenario-strip" role="group" aria-label={t('petDomain.scenariosTitle')} data-pet-finder-scenarios="true">
              <span className="pet-finder-page__text pet-finder-page__text--strong">{t('petDomain.scenariosTitle')}</span>
              {PET_CARE_SCENARIO_KEYS.map((key) => {
                const active = scenario === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className="pet-scenario-chip"
                    aria-pressed={active}
                    onClick={() => setScenario((current) => (current === key ? null : key))}
                  >
                    {t(`petDomain.scenarios.${key}`)}
                  </button>
                );
              })}
            </div>
            <div className="pet-finder-page__finderControls">
              <div className="pet-finder-page__control">
                <span className="pet-finder-page__text pet-finder-page__text--strong">{t('pages.petFinder.petType')}</span>
                <ShopSelect
                  value={petType}
                  onChange={(value) => {
                    setPetType(value as PetType);
                    setPrefilledPetId(null);
                  }}
                  className="pet-finder-page__fieldControl"
                  ariaLabel={t('pages.petFinder.petType')}
                  title={t('pages.petFinder.petType')}
                  popupClassName="shop-mobile-popup-layer"
                  popupZIndex={2700}
                  options={(['all', 'dog', 'cat', 'small'] as PetType[]).map((value) => ({ value, label: t(`pages.petFinder.petTypes.${value}`) }))}
                />
              </div>
              <div className="pet-finder-page__control">
                <span className="pet-finder-page__text pet-finder-page__text--strong">{t('pages.petFinder.need')}</span>
                <ShopSelect
                  value={need}
                  onChange={(value) => setNeed(value as NeedType)}
                  className="pet-finder-page__fieldControl"
                  ariaLabel={t('pages.petFinder.need')}
                  title={t('pages.petFinder.need')}
                  popupClassName="shop-mobile-popup-layer"
                  popupZIndex={2700}
                  options={(['all', 'play', 'walk', 'sleep', 'smart', 'groom', 'food'] as NeedType[]).map((value) => ({ value, label: t(`pages.petFinder.needs.${value}`) }))}
                />
              </div>
              <div className="pet-finder-page__control pet-finder-page__budgetControl">
                <span className="pet-finder-page__text pet-finder-page__text--strong">{t('pages.petFinder.budget')}</span>
                <ShopRangeSlider
                  className="pet-finder-page__budgetSlider"
                  min={0}
                  max={Math.max(maxBudget, budget[1])}
                  step={Math.max(maxBudget, budget[1]) > 1000 ? 50 : 10}
                  value={budget}
                  ariaLabelForHandle={[
                    `${t('pages.petFinder.budget')} ${formatMoney(budget[0])}`,
                    `${t('pages.petFinder.budget')} ${formatMoney(budget[1])}`,
                  ]}
                  onChange={(value) => {
                    setBudgetCustomized(true);
                    setBudget(normalizeBudget(value, Math.max(maxBudget, budget[1])));
                  }}
                />
                <span className="pet-finder-page__text pet-finder-page__text--secondary commerce-atomic">{formatMoney(budget[0])} - {formatMoney(budget[1])}</span>
              </div>
              <div className="pet-finder-page__control">
                <span className="pet-finder-page__text pet-finder-page__text--strong">{t('pages.petFinder.priority')}</span>
                <ShopSelect
                  value={priority}
                  onChange={(value) => setPriority(value as Priority)}
                  className="pet-finder-page__fieldControl"
                  ariaLabel={t('pages.petFinder.priority')}
                  title={t('pages.petFinder.priority')}
                  popupClassName="shop-mobile-popup-layer"
                  popupZIndex={2700}
                  options={(['best', 'rating', 'deal', 'budget'] as Priority[]).map((value) => ({ value, label: t(`pages.petFinder.priorities.${value}`) }))}
                />
              </div>
            </div>
          </div>
        </section>

        <section
          className="pet-finder-page__resultsCard"
          aria-label={t('pages.petFinder.results', { count: matches.length })}
        >
          <div className="shop-panel__head">
            <h2 className="shop-panel__title">{t('pages.petFinder.results', { count: matches.length })}</h2>
            <div className="shop-panel__extra">
              <ShopButton className="pet-finder-page__searchAllButton" icon={<ShopIcon path={SI.search} />} aria-label={t('pages.petFinder.searchAll')} title={t('pages.petFinder.searchAll')} onClick={applyAsSearch}>{t('pages.petFinder.searchAll')}</ShopButton>
            </div>
          </div>
          {(loadError || usingCatalogFallback) && !loading ? (
            <ShopAlert
              type={loadError ? 'warning' : 'info'}
              showIcon
              message={loadError ? t('pages.petFinder.loadFailed') : t('pages.petFinder.catalogFallback')}
              description={loadError ? t('pages.petFinder.loadFailedDescription') : t('pages.petFinder.catalogFallbackDescription')}
              action={(
                <div className="pet-finder-page__chipRow">
                  <ShopButton size="small" icon={<ShopIcon path={SI.reload} />} onClick={retryFinderProducts}>
                    {t('messages.retry')}
                  </ShopButton>
                  <ShopButton size="small" type="link" icon={<ShopIcon path={SI.search} />} onClick={() => navigate('/products')}>
                    {t('pages.petFinder.browseAll')}
                  </ShopButton>
                </div>
              )}
              className="pet-finder-page__loadAlert"
            />
          ) : null}
          {!loading && matches.length > 0 ? (
            <div className="pet-finder-page__summaryStrip" data-pet-finder-summary-strip="true">
            <section className="pet-finder-page__insights" aria-label={t('pages.petFinder.insightTitle')}>
              <div className="pet-finder-page__insightCopy">
                <span className="pet-finder-page__text pet-finder-page__eyebrow">{t('pages.petFinder.insightEyebrow')}</span>
                <h3 className="pet-finder-page__title" style={{ fontSize: '1rem', lineHeight: 1.25, margin: 0 }}>{t('pages.petFinder.insightTitle')}</h3>
                <span className="pet-finder-page__text pet-finder-page__text--secondary">
                  {finderInsights.bestMatch
                    ? t('pages.petFinder.insightBest', { name: finderProductName(finderInsights.bestMatch) })
                    : t('pages.petFinder.insightSubtitle')}
                </span>
              </div>
              <div className="pet-finder-page__signalGrid">
                <div className="pet-finder-page__signal is-ok">
                  <ShopIcon path={SI.thunder} />
                  <strong>{finderInsights.readyMatches}</strong>
                  <span>{t('pages.petFinder.readyMatches')}</span>
                </div>
                <div className={`pet-finder-page__signal ${finderInsights.dealMatches ? 'is-warm' : 'is-ok'}`}>
                  <ShopIcon path={SI.fire} />
                  <strong>{finderInsights.dealMatches}</strong>
                  <span>{t('pages.petFinder.dealMatches')}</span>
                </div>
                <div className="pet-finder-page__signal is-ok">
                  <ShopIcon path={SI.starOutline} />
                  <strong>{finderInsights.topRatedMatches}</strong>
                  <span>{t('pages.petFinder.topRatedMatches')}</span>
                </div>
              </div>
            </section>
            <section className="pet-finder-page__nextStep" aria-label={t('pages.petFinder.nextStepTitle')}>
              <div className="pet-finder-page__nextStepCopy">
                <span className="pet-finder-page__text pet-finder-page__eyebrow">{t('pages.petFinder.nextStepEyebrow')}</span>
                <h3 className="pet-finder-page__title" style={{ fontSize: '1rem', lineHeight: 1.25, margin: 0 }}>{t('pages.petFinder.nextStepTitle')}</h3>
                <span className="pet-finder-page__text pet-finder-page__text--secondary">
                  {finderInsights.bestMatch
                    ? t('pages.petFinder.nextStepBest', {
                      name: finderProductName(finderInsights.bestMatch),
                      price: formatMoney(finderInsights.bestMatchPrice),
                    })
                    : t('pages.petFinder.nextStepSearch')}
                </span>
              </div>
              <div className="pet-finder-page__nextStepMeta">
                <ShopTag color="blue">{t(`pages.petFinder.petTypes.${petType}`)}</ShopTag>
                <ShopTag color="green">{t(`pages.petFinder.needs.${need}`)}</ShopTag>
                <ShopTag color="orange"><span className="commerce-atomic"><span className="commerce-money">{formatMoney(budget[0])}</span> - <span className="commerce-money">{formatMoney(budget[1])}</span></span></ShopTag>
              </div>
              <div className="pet-finder-page__nextStepActions">
                {finderInsights.bestMatch && finderInsights.nextAction === 'view' ? (
                  <ShopButton
                    type="primary"
                    onClick={() => navigate(`/products/${finderInsights.bestMatch!.id}`)}
                    aria-label={`${t('pages.petFinder.viewBest')}: ${finderProductName(finderInsights.bestMatch)}`}
                    title={`${t('pages.petFinder.viewBest')}: ${finderProductName(finderInsights.bestMatch)}`}
                  >
                    {t('pages.petFinder.viewBest')}
                  </ShopButton>
                ) : null}
                <ShopButton className="pet-finder-page__searchAllButton" icon={<ShopIcon path={SI.search} />} aria-label={t('pages.petFinder.searchAll')} title={t('pages.petFinder.searchAll')} onClick={applyAsSearch}>
                  {t('pages.petFinder.searchAll')}
                </ShopButton>
              </div>
            </section>
            </div>
          ) : null}
          {loading ? (
            <div
              className="pet-finder-page__loading"
              role="status"
              aria-live="polite"
              aria-busy="true"
              aria-label={t('common.loading')}
            >
              <div className="pet-finder-page__spinner" aria-hidden="true" />
              <div className="pet-finder-page__recommendationGrid" aria-hidden="true">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="pet-finder-page__recommendationItem">
                    <div className="pet-finder-page__productCard">
                      <div className="pet-finder-page__productBody">
                        <ShopSkeleton active title={{ width: '75%' }} paragraph={{ rows: 2 }} aria-label={t('common.loading')} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : matches.length === 0 ? (
            loadError ? (
              <PageError
                className="pet-finder-page__empty pet-finder-page__empty--loadFailed" data-pet-finder-load-recovery="true"
                title={t('pages.petFinder.emptyAfterLoadFailure')}
                description={t('pages.petFinder.loadFailedDescription')}
                actions={[
                  {
                    key: 'retry',
                    label: t('messages.retry'),
                    onClick: retryFinderProducts,
                    type: 'primary',
                  },
                  {
                    key: 'browse',
                    label: t('pages.petFinder.browseAll'),
                    onClick: () => navigate('/products'),
                    type: 'default',
                  },
                  {
                    key: 'coupons',
                    label: t('pages.petFinder.emptyCoupons'),
                    onClick: () => navigate('/coupons'),
                    type: 'default',
                  },
                  {
                    key: 'gallery',
                    label: t('nav.petGallery'),
                    onClick: () => navigate('/pet-gallery'),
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
            ) : (
              <PageEmpty
                className="pet-finder-page__empty"
                data-pet-finder-empty-actions="true"
                description={(
                  <div className="pet-finder-page__emptyCopy">
                    <div>{t('pages.petFinder.empty')}</div>
                    <div className="pet-finder-page__emptyHint">{t('pages.petFinder.emptyHint')}</div>
                  </div>
                )}
                actions={[
                  {
                    key: 'reset',
                    label: t('pages.petFinder.resetFilters'),
                    onClick: resetFinderFilters,
                    type: 'primary',
                    icon: <ShopIcon path={SI.reload} />,
                  },
                  {
                    key: 'browse',
                    label: t('pages.petFinder.browseAll'),
                    onClick: () => navigate('/products'),
                    type: 'default',
                    icon: <ShopIcon path={SI.search} />,
                  },
                  {
                    key: 'coupons',
                    label: t('pages.petFinder.emptyCoupons'),
                    onClick: () => navigate('/coupons'),
                    type: 'default',
                  },
                  {
                    key: 'gallery',
                    label: t('nav.petGallery'),
                    onClick: () => navigate('/pet-gallery'),
                    type: 'default',
                  },
                ]}
              />
            )
          ) : (
            <div className="pet-finder-page__recommendationGrid">
              {matches.map(({ product, score, fit }) => {
                const productName = finderProductName(product);
                const viewLabel = `${t('pages.petFinder.view')}: ${productName}`;
                const matchPercent = normalizeMatchPercent(score, maxMatchScore);
                const inStock = isInStock(product);
                const requiresOptions = hasPendingPurchaseChoice(product);
                const quickAddLabel = requiresOptions
                  ? t('pages.productList.chooseOptionsAction')
                  : t('pages.petFinder.quickAdd');
                const supplyEstimate = estimateConsumableSupply(product, prefilledPet, 1);
                const fitReasonCodes = fit ? (fit.cautions.length > 0 ? fit.cautions : fit.reasons) : [];
                return (
                  <div key={product.id} className="pet-finder-page__recommendationItem">
                    <article className="pet-finder-page__productCard" aria-label={viewLabel}>
                      <div className="pet-finder-page__productCover">
                        <button type="button" className="pet-finder-page__productImageButton" aria-label={viewLabel} title={viewLabel} onClick={() => navigate(`/products/${product.id}`)}>
                          <img
                            className="pet-finder-page__productImage"
                            src={resolveProductImage(product.imageUrl)}
                            alt={productName}
                            height={180}
                            loading="lazy"
                            decoding="async"
                            onError={(event) => {
                              if (event.currentTarget.src !== productImageFallback) {
                                event.currentTarget.src = productImageFallback;
                              }
                            }}
                          />
                        </button>
                      </div>
                      <div className="pet-finder-page__productBody">
                        <span className="pet-finder-page__text pet-finder-page__text--strong pet-finder-page__productName" title={productName}>{productName}</span>
                        <span className="pet-finder-page__text pet-finder-page__text--strong commerce-money pet-finder-page__productPrice">{formatMoney(productPrice(product))}</span>
                        <div className="pet-finder-page__productTags">
                          {inStock ? <ShopTag color="green">{t('pages.productDetail.enough')}</ShopTag> : <ShopTag color="red">{t('pages.productList.soldOut')}</ShopTag>}
                          {(product.effectiveDiscountPercent || product.discount || 0) > 0 ? <ShopTag color="volcano">{t('pages.productList.sale')}</ShopTag> : null}
                          <ShopTag color="blue">{t('pages.petFinder.matchScorePercent', { percent: matchPercent })}</ShopTag>
                        </div>
                        {fit && fit.status !== 'neutral' && prefilledPet ? (
                          <div className="pet-fit-reasons" data-pet-finder-fit-reasons="true">
                            <span className={`pet-fit-pill pet-fit-pill--${fit.status}`}>
                              {fit.cautions.length > 0
                                ? t('petDomain.fitCaution', { pet: prefilledPet.name })
                                : t('petDomain.fitGreat', { pet: prefilledPet.name })}
                            </span>
                            {fitReasonCodes.slice(0, 2).map((code) => (
                              <span
                                key={code}
                                className={`pet-fit-reasonChip${fit.cautions.includes(code) ? ' pet-fit-reasonChip--caution' : ''}`}
                              >
                                {t(`petDomain.reasons.${code}`)}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {supplyEstimate ? (
                          <span className="pet-supply-hint__meta" data-pet-finder-supply="true">
                            {supplyEstimate.kind === 'filter'
                              ? t('petDomain.supplyFilter', { days: supplyEstimate.daysPerUnit, total: supplyEstimate.totalDays, qty: 1 })
                              : supplyEstimate.kind === 'food' && supplyEstimate.dailyGrams
                                ? t('petDomain.supplyFood', { daily: supplyEstimate.dailyGrams, days: supplyEstimate.daysPerUnit })
                                : t('petDomain.supplyGeneral', { days: supplyEstimate.daysPerUnit, weeks: supplyEstimate.recommendedIntervalWeeks })}
                          </span>
                        ) : null}
                      </div>
                      <div className="pet-finder-page__productActions">
                        <ShopButton
                          type="primary"
                          size="small"
                          className="pet-finder-page__quickAddButton"
                          icon={<ShopIcon path={SI.cart} />}
                          disabled={!inStock}
                          loading={quickAddingId === product.id}
                          onClick={() => void handleQuickAdd(product)}
                          aria-label={`${quickAddLabel}: ${productName}`}
                          title={`${quickAddLabel}: ${productName}`}
                        >
                          {quickAddLabel}
                        </ShopButton>
                        <ShopButton type="link" onClick={() => navigate(`/products/${product.id}`)} aria-label={viewLabel} title={viewLabel}>
                          {t('pages.petFinder.view')}
                        </ShopButton>
                      </div>
                    </article>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default PetFinder;
