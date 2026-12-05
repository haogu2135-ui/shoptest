import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { addressApi, createApiAbortController, paymentApi, productApi, seckillApi, userApi } from '../api';
import PageEmpty from '../components/PageEmpty';
import PageError from '../components/PageError';
import ShopAlert from '../components/ShopAlert';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import ShopButton from '../components/ShopButton';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopModal from '../components/ShopModal';
import ShopSelect from '../components/ShopSelect';
import { ProductCardSkeleton } from '../components/SkeletonLoader';
import { useAuth } from '../hooks/useAuth';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useDocumentVisibility } from '../hooks/useDocumentVisibility';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { convertMxnToMarketAmount } from '../utils/market';
import { formatMarketMoney, isNonBaseCurrency } from '../utils/market';
import { usePageTitle } from '../hooks/usePageTitle';
import type { PaymentChannel, ProductVariant, SeckillCampaign, SeckillItem, UserAddress, UserProfile } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { getApiErrorMessage } from '../utils/apiError';
import { resolveApiAssetUrl } from '../utils/mediaAssets';
import { useNativeBackHandler } from '../utils/nativeBack';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { filterPaymentChannelsForMarket, resolvePaymentChannelTitle } from '../utils/paymentMethods';
import { getLocalizedOptionLabel } from '../utils/localizedProductOptions';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { getOptionValueStockState, selectCompatibleProductOption } from '../utils/productOptions';
import { buildBreadcrumbStructuredData, buildItemListStructuredData } from '../utils/structuredData';
import { handleRovingTablistKeyDown } from '../utils/tablistKeyboard';
import { buildVariantSelectedSpecs } from '../utils/variantSwatches';
import './Seckill.css';

type SeckillItemWithVariants = SeckillItem & {
  variants?: ProductVariant[];
};

type PurchaseForm = {
  quantity: number;
  shippingAddress: string;
  recipientName: string;
  recipientPhone: string;
  contactEmail: string;
  paymentMethod: string;
};

const SECKILL_PURCHASE_BODY_CLASS = 'shop-seckill-purchase-open';
const SECKILL_CAMPAIGN_TAB_KEYS = ['ALL', 'LIVE', 'UPCOMING'] as const;
const SECKILL_TABPANEL_ID = 'seckill-campaigns-tabpanel';
const getSeckillTabId = (key: string) => `seckill-tab-${key.toLowerCase()}`;

const createSeckillIdempotencyKey = () => (
  typeof window !== 'undefined' && window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : `seckill-${Date.now()}-${Math.random().toString(36).slice(2)}`
);

const isTerminalSeckillPurchaseError = (error: unknown): boolean => {
  const status = Number((error as { response?: { status?: number } } | null | undefined)?.response?.status);
  return Number.isFinite(status) && status >= 400 && status < 500 && status !== 408 && status !== 429;
};

const canonicalizeSeckillSpecs = (specs: Record<string, string>): Record<string, string> => {
  const entries = Object.entries(specs)
    .map(([key, value]) => [String(key || '').trim(), String(value || '').trim()] as const)
    .filter(([key, value]) => Boolean(key) && Boolean(value))
    .sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
};

const findMatchingSeckillVariant = (
  variants: readonly ProductVariant[] | undefined,
  selectedOptions: Record<string, string>,
): ProductVariant | null => {
  if (!Array.isArray(variants) || variants.length === 0) return null;
  const normalizedSelected = canonicalizeSeckillSpecs(selectedOptions);
  if (Object.keys(normalizedSelected).length === 0) return null;
  for (const variant of variants) {
    const variantOptions = canonicalizeSeckillSpecs(variant.options || {});
    const variantKeys = Object.keys(variantOptions);
    if (variantKeys.length === 0) continue;
    if (variantKeys.every((key) => normalizedSelected[key] === variantOptions[key])) {
      return variant;
    }
  }
  return null;
};

const buildSeckillSelectedSpecsPayload = (
  selectedOptions: Record<string, string>,
  variants?: readonly ProductVariant[],
): string | undefined => {
  const normalizedSelected = canonicalizeSeckillSpecs(selectedOptions);
  if (Object.keys(normalizedSelected).length === 0) return undefined;
  const matchedVariant = findMatchingSeckillVariant(variants, normalizedSelected);
  const merged = matchedVariant
    ? { ...normalizedSelected, ...buildVariantSelectedSpecs(matchedVariant) }
    : normalizedSelected;
  const canonical = canonicalizeSeckillSpecs(merged);
  return Object.keys(canonical).length > 0 ? JSON.stringify(canonical) : undefined;
};

const buildSeckillPurchaseFingerprint = (params: {
  campaignId: number;
  itemId: number;
  quantity: number;
  selectedSpecs?: string;
  addressId: string;
  shippingAddress: string;
  recipientName: string;
  recipientPhone: string;
  contactEmail: string;
  paymentMethod: string;
}): string => JSON.stringify([
  params.campaignId,
  params.itemId,
  params.quantity,
  params.selectedSpecs || '',
  params.addressId,
  params.shippingAddress.trim(),
  params.recipientName.trim(),
  params.recipientPhone.trim(),
  params.contactEmail.trim(),
  params.paymentMethod.trim(),
]);

const initialForm: PurchaseForm = {
  quantity: 1,
  shippingAddress: '',
  recipientName: '',
  recipientPhone: '',
  contactEmail: '',
  paymentMethod: '',
};

const remainingMs = (target?: string, now = Date.now()) => {
  if (!target) return 0;
  const timestamp = new Date(target).getTime();
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - now) : 0;
};

const formatCountdown = (milliseconds: number, formatDays?: (days: number) => string) => {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const dayPrefix = days > 0 ? `${formatDays ? formatDays(days) : `${days}d`} ` : '';
  return `${dayPrefix}${[hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')}`;
};

const Seckill: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { token, loading: authLoading } = useAuth();
  const { currency, market, formatMoney } = useMarket();
  const [campaigns, setCampaigns] = useState<SeckillCampaign[]>([]);
  const [campaignsReloadKey, setCampaignsReloadKey] = useState(0);
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>([]);
  const [paymentChannelsLoading, setPaymentChannelsLoading] = useState(false);
  const [paymentChannelsError, setPaymentChannelsError] = useState('');
  const [paymentChannelsReloadKey, setPaymentChannelsReloadKey] = useState(0);
  const [savedAddresses, setSavedAddresses] = useState<UserAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('custom');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [purchaseError, setPurchaseError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [campaignTab, setCampaignTab] = useState<'ALL' | 'LIVE' | 'UPCOMING'>('ALL');
  const [selected, setSelected] = useState<{ campaign: SeckillCampaign; item: SeckillItem } | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [productVariantsById, setProductVariantsById] = useState<Record<number, ProductVariant[]>>({});
  const productVariantsByIdRef = useRef<Record<number, ProductVariant[]>>({});
  const productVariantsPromiseRef = useRef<{ productId: number; promise: Promise<ProductVariant[]> } | null>(null);
  const [form, setForm] = useState<PurchaseForm>(initialForm);
  const [quantityDraft, setQuantityDraft] = useState(String(initialForm.quantity));
  const documentVisible = useDocumentVisibility();
  const [submitLoading, setSubmitLoading] = useState(false);
  const submitLoadingRef = useRef(false);
  const mountedRef = useRef(true);
  const paymentChannelsRequestSeqRef = useRef(0);
  const accountPrefillRequestSeqRef = useRef(0);
  const campaignsAbortRef = useRef<AbortController | null>(null);
  const paymentChannelsAbortRef = useRef<AbortController | null>(null);
  const accountPrefillAbortRef = useRef<AbortController | null>(null);
  const productVariantsAbortRef = useRef<AbortController | null>(null);
  const purchaseAbortRef = useRef<AbortController | null>(null);
  const purchaseIdempotencyKeysRef = useRef<Map<string, string>>(new Map());

  submitLoadingRef.current = submitLoading;

  const closePurchase = useCallback(() => {
    if (submitLoadingRef.current) return;
    purchaseIdempotencyKeysRef.current.clear();
    setPurchaseError('');
    setSelected(null);
  }, []);

  useNativeBackHandler(Boolean(selected), () => {
    if (submitLoadingRef.current) return true;
    closePurchase();
    return true;
  });

  const seckillJsonLd = useMemo(() => {
    const nodes: Array<Record<string, unknown>> = [];
    const breadcrumb = buildBreadcrumbStructuredData([
      { name: t('nav.ariaHome'), path: '/' },
      { name: t('pages.seckill.title'), path: '/seckill' },
    ]);
    if (breadcrumb) nodes.push(breadcrumb);
    const listItems: Array<{
      id: number;
      name: string;
      path: string;
      imageUrl?: string;
      price?: number;
      currency?: string;
      stock?: number;
    }> = [];
    for (const campaign of campaigns) {
      for (const item of campaign.items || []) {
        if (listItems.length >= 24) break;
        const effectiveStock = item.productStock != null
          ? Math.min(item.remaining, item.productStock)
          : item.remaining;
        listItems.push({
          id: item.productId,
          name: item.productName || t('pages.seckill.product'),
          path: `/products/${item.productId}`,
          imageUrl: item.imageUrl,
          price: item.seckillPrice != null ? convertMxnToMarketAmount(item.seckillPrice, currency) : undefined,
          currency,
          stock: effectiveStock,
        });
      }
      if (listItems.length >= 24) break;
    }
    const itemList = buildItemListStructuredData({
      name: t('pages.seckill.title'),
      description: t('pages.seckill.seoDescription'),
      path: '/seckill',
      items: listItems,
    });
    if (itemList) nodes.push(itemList);
    return nodes.length > 0 ? nodes : null;
  }, [campaigns, currency, t]);

  usePageTitle(t('pages.seckill.title'));
  useDocumentMeta({
    title: t('pages.seckill.title'),
    description: t('pages.seckill.seoDescription'),
    path: '/seckill',
    type: 'website',
    siteName: t('common.siteTitle'),
    jsonLdId: 'seckill-structured-data',
    jsonLd: seckillJsonLd,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      campaignsAbortRef.current?.abort();
      paymentChannelsAbortRef.current?.abort();
      accountPrefillAbortRef.current?.abort();
      productVariantsAbortRef.current?.abort();
      purchaseAbortRef.current?.abort();
    };
  }, []);

  const selectedProductId = selected?.item.productId ?? null;
  const selectedItemHasInlineVariants = Array.isArray((selected?.item as SeckillItemWithVariants | undefined)?.variants);
  const selectedItemHasOptionGroups = Boolean(selected?.item.optionGroups && selected.item.optionGroups.length > 0);

  useEffect(() => {
    if (
      !selectedProductId
      || selectedItemHasInlineVariants
      || !selectedItemHasOptionGroups
      || productVariantsByIdRef.current[selectedProductId]
      || typeof productApi?.getById !== 'function'
    ) {
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    productVariantsAbortRef.current?.abort();
    productVariantsAbortRef.current = abortController;
    const productId = selectedProductId;
    const rawRequest = productApi.getById(productId, { signal: abortController.signal });
    const fetchPromise: Promise<ProductVariant[]> = Promise.resolve(rawRequest)
      .then((response) => {
        if (disposed || !mountedRef.current || abortController.signal.aborted) {
          return productVariantsByIdRef.current[productId] || [];
        }
        const variants = Array.isArray(response?.data?.variants) ? response.data.variants : [];
        productVariantsByIdRef.current = {
          ...productVariantsByIdRef.current,
          [productId]: variants,
        };
        setProductVariantsById((current) => (
          current[productId] ? current : { ...current, [productId]: variants }
        ));
        return variants;
      })
      .catch((requestError: unknown) => {
        if (!abortController.signal.aborted) {
          reportNonBlockingError('Seckill.loadProductVariants', requestError);
        }
        return productVariantsByIdRef.current[productId] || [];
      })
      .finally(() => {
        if (productVariantsAbortRef.current === abortController) {
          productVariantsAbortRef.current = null;
        }
        if (productVariantsPromiseRef.current?.promise === fetchPromise) {
          productVariantsPromiseRef.current = null;
        }
      });
    productVariantsPromiseRef.current = { productId, promise: fetchPromise };
    return () => {
      disposed = true;
      abortController.abort();
      if (productVariantsAbortRef.current === abortController) {
        productVariantsAbortRef.current = null;
      }
      if (productVariantsPromiseRef.current?.promise === fetchPromise) {
        productVariantsPromiseRef.current = null;
      }
    };
  }, [selectedItemHasInlineVariants, selectedItemHasOptionGroups, selectedProductId]);

  useEffect(() => {
    if (process.env.NODE_ENV === 'test' || campaigns.length === 0 || !documentVisible) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [campaigns.length, documentVisible, now]);

  useEffect(() => {
    let disposed = false;
    const abortController = createApiAbortController();
    campaignsAbortRef.current?.abort();
    campaignsAbortRef.current = abortController;
    setLoading(true);
    seckillApi.getCampaigns({ signal: abortController.signal })
      .then((response) => {
        if (!disposed) {
          setCampaigns(Array.isArray(response.data) ? response.data : []);
          setError('');
        }
      })
      .catch((requestError) => {
        if (abortController.signal.aborted) return;
        if (!disposed) {
          const message = getApiErrorMessage(requestError, t('pages.seckill.loadFailed'), language);
          setError(message);
          announceAccessibleMessage(message, 'error');
        }
      })
      .finally(() => {
        if (!disposed && !abortController.signal.aborted) setLoading(false);
      });
    return () => {
      disposed = true;
      abortController.abort();
      if (campaignsAbortRef.current === abortController) campaignsAbortRef.current = null;
    };
  }, [campaignsReloadKey, language, t]);

  useEffect(() => {
    if (!token) {
      accountPrefillRequestSeqRef.current += 1;
      accountPrefillAbortRef.current?.abort();
      setSavedAddresses([]);
      setSelectedAddressId('custom');
      setProfile(null);
      setForm((current) => ({
        ...current,
        shippingAddress: '',
        recipientName: '',
        recipientPhone: '',
        contactEmail: '',
      }));
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    accountPrefillAbortRef.current?.abort();
    accountPrefillAbortRef.current = abortController;
    const requestSeq = accountPrefillRequestSeqRef.current + 1;
    accountPrefillRequestSeqRef.current = requestSeq;
    const isCurrentRequest = () => !disposed
      && mountedRef.current
      && accountPrefillRequestSeqRef.current === requestSeq
      && !abortController.signal.aborted;

    const loadAddresses = typeof addressApi?.getByUser === 'function'
      ? addressApi.getByUser(0, { signal: abortController.signal })
        .then((response) => (Array.isArray(response?.data) ? response.data : []))
        .catch((requestError: unknown) => {
          if (!abortController.signal.aborted) {
            reportNonBlockingError('Seckill.loadAddresses', requestError);
          }
          return [] as UserAddress[];
        })
      : Promise.resolve([] as UserAddress[]);

    const loadProfile = typeof userApi?.getProfile === 'function'
      ? userApi.getProfile({ signal: abortController.signal })
        .then((response) => response?.data || null)
        .catch((requestError: unknown) => {
          if (!abortController.signal.aborted) {
            reportNonBlockingError('Seckill.loadProfile', requestError);
          }
          return null as UserProfile | null;
        })
      : Promise.resolve(null as UserProfile | null);

    void Promise.all([loadAddresses, loadProfile]).then(([addresses, userProfile]) => {
      if (!isCurrentRequest()) return;
      setSavedAddresses(addresses);
      setProfile(userProfile);
      const defaultAddress = addresses.find((address) => address.isDefault) || addresses[0] || null;
      if (defaultAddress) {
        setSelectedAddressId((current) => (current === 'custom' ? String(defaultAddress.id) : current));
      } else {
        setSelectedAddressId('custom');
      }
      setForm((current) => {
        const hasAddressInput = Boolean(
          current.recipientName.trim()
          || current.recipientPhone.trim()
          || current.shippingAddress.trim(),
        );
        return {
          ...current,
          recipientName: hasAddressInput
            ? current.recipientName
            : (defaultAddress?.recipientName || current.recipientName),
          recipientPhone: hasAddressInput
            ? current.recipientPhone
            : (defaultAddress?.phone || userProfile?.phone || current.recipientPhone),
          shippingAddress: hasAddressInput
            ? current.shippingAddress
            : (defaultAddress?.address || current.shippingAddress),
          contactEmail: current.contactEmail.trim()
            ? current.contactEmail
            : (userProfile?.email || current.contactEmail),
        };
      });
    });

    return () => {
      disposed = true;
      abortController.abort();
      if (accountPrefillAbortRef.current === abortController) accountPrefillAbortRef.current = null;
    };
  }, [token]);

  useEffect(() => {
    if (!token) {
      paymentChannelsRequestSeqRef.current += 1;
      setPaymentChannels([]);
      setPaymentChannelsLoading(false);
      setPaymentChannelsError('');
      setForm((current) => ({ ...current, paymentMethod: '' }));
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    paymentChannelsAbortRef.current?.abort();
    paymentChannelsAbortRef.current = abortController;
    const requestSeq = paymentChannelsRequestSeqRef.current + 1;
    paymentChannelsRequestSeqRef.current = requestSeq;
    const isCurrentRequest = () => !disposed
      && mountedRef.current
      && paymentChannelsRequestSeqRef.current === requestSeq;
    setPaymentChannelsLoading(true);
    setPaymentChannelsError('');
    setPaymentChannels([]);
    setForm((current) => ({ ...current, paymentMethod: '' }));
    paymentApi.getChannels({ signal: abortController.signal })
      .then((response) => {
        if (!isCurrentRequest()) return;
        const channels = Array.isArray(response.data) ? response.data : [];
        const marketChannels = filterPaymentChannelsForMarket(channels, { currency });
        setPaymentChannels(channels);
        setPaymentChannelsError('');
        setForm((current) => ({
          ...current,
          paymentMethod: marketChannels.some((channel) => channel.code === current.paymentMethod)
            ? current.paymentMethod
            : marketChannels[0]?.code || '',
        }));
        setPaymentChannelsLoading(false);
      })
      .catch((requestError) => {
        if (abortController.signal.aborted) return;
        if (!isCurrentRequest()) return;
        const message = getApiErrorMessage(
          requestError,
          t('pages.seckill.paymentUnavailableDescription'),
          language,
        );
        setPaymentChannels([]);
        setForm((current) => ({ ...current, paymentMethod: '' }));
        setPaymentChannelsError(message);
        setPaymentChannelsLoading(false);
        announceAccessibleMessage(message, 'error');
        reportNonBlockingError('Seckill.loadPaymentChannels', requestError);
      });
    return () => {
      disposed = true;
      abortController.abort();
      if (paymentChannelsAbortRef.current === abortController) paymentChannelsAbortRef.current = null;
    };
  }, [currency, language, paymentChannelsReloadKey, t, token]);

  const marketPaymentChannels = useMemo(
    () => filterPaymentChannelsForMarket(paymentChannels, { currency }),
    [currency, paymentChannels],
  );

  useEffect(() => {
    if (!marketPaymentChannels.length) {
      setForm((current) => (current.paymentMethod ? { ...current, paymentMethod: '' } : current));
      return;
    }
    setForm((current) => (
      marketPaymentChannels.some((channel) => channel.code === current.paymentMethod)
        ? current
        : { ...current, paymentMethod: marketPaymentChannels[0].code }
    ));
  }, [marketPaymentChannels]);

  const resolveSeckillPaymentLabel = useCallback((channel: PaymentChannel) => {
    const translatedLabel = channel.labelKey ? t(channel.labelKey)?.trim() : '';
    if (translatedLabel && translatedLabel !== channel.labelKey) return translatedLabel;
    return resolvePaymentChannelTitle(channel, t);
  }, [t]);

  const selectedModalActive = Boolean(selected);

  useEffect(() => {
    if (!selectedModalActive) return;
    document.body.classList.add(SECKILL_PURCHASE_BODY_CLASS);
    return () => {
      document.body.classList.remove(SECKILL_PURCHASE_BODY_CLASS);
    };
  }, [selectedModalActive]);

  const resolveCampaignState = useCallback((campaign: SeckillCampaign) => {
    if (campaign.state === 'UPCOMING' && remainingMs(campaign.startAt, now) === 0) return 'ONGOING';
    if (campaign.state === 'ONGOING' && remainingMs(campaign.endAt, now) === 0) return 'ENDED';
    return campaign.state;
  }, [now]);

  const activeCampaignCount = useMemo(
    () => campaigns.reduce((count, campaign) => count + (resolveCampaignState(campaign) === 'ONGOING' ? 1 : 0), 0),
    [campaigns, resolveCampaignState],
  );

  const upcomingCampaignCount = useMemo(
    () => campaigns.reduce((count, campaign) => count + (resolveCampaignState(campaign) === 'UPCOMING' ? 1 : 0), 0),
    [campaigns, resolveCampaignState],
  );

  const visibleCampaigns = useMemo(() => {
    if (campaignTab === 'LIVE') {
      return campaigns.filter((campaign) => resolveCampaignState(campaign) === 'ONGOING');
    }
    if (campaignTab === 'UPCOMING') {
      return campaigns.filter((campaign) => resolveCampaignState(campaign) === 'UPCOMING');
    }
    return campaigns;
  }, [campaignTab, campaigns, resolveCampaignState]);

  const stateLabel = useCallback((state: string) => {
    switch (state) {
      case 'ONGOING': return t('pages.seckill.ongoing');
      case 'UPCOMING': return t('pages.seckill.upcoming');
      case 'ENDED': return t('pages.seckill.ended');
      default: return t('pages.seckill.paused');
    }
  }, [t]);

  const formatCountdownDays = useCallback((days: number) => {
    const key = days === 1 ? 'pages.seckill.countdownDayOne' : 'pages.seckill.countdownDays';
    const translated = t(key, { count: days });
    if (translated && translated !== key) return translated;
    if (language === 'zh') return `${days}天`;
    if (language === 'es') return days === 1 ? '1 día' : `${days} días`;
    return `${days}d`;
  }, [language, t]);

  const countdownLabel = useCallback((campaign: SeckillCampaign) => {
    const state = resolveCampaignState(campaign);
    if (state === 'UPCOMING') {
      return t('pages.seckill.startsIn', { time: formatCountdown(remainingMs(campaign.startAt, now), formatCountdownDays) });
    }
    if (state === 'ONGOING') {
      return t('pages.seckill.endsIn', { time: formatCountdown(remainingMs(campaign.endAt, now), formatCountdownDays) });
    }
    return t('pages.seckill.windowClosed');
  }, [formatCountdownDays, now, resolveCampaignState, t]);

  const getEffectiveUserQuotaLimit = (item: SeckillItem): number => {
    if (!token || item.remainingUserQuota === undefined || item.remainingUserQuota === null) {
      return item.limitPerUser;
    }
    return Math.max(0, Math.min(item.limitPerUser, Number(item.remainingUserQuota)));
  };

  const isUserQuotaExhausted = (item: SeckillItem): boolean => Boolean(
    token && (
      (item.remainingUserQuota !== undefined && item.remainingUserQuota !== null && Number(item.remainingUserQuota) <= 0)
      || item.canPurchase === false
    ),
  );

  const maxPurchaseQuantity = selected
    ? Math.max(1, Math.min(getEffectiveUserQuotaLimit(selected.item), selected.item.remaining))
    : 1;

  const reloadCampaigns = useCallback(() => {
    setError('');
    setCampaignsReloadKey((key) => key + 1);
  }, []);

  const refreshCampaignStockAfterFailure = useCallback(async (campaignId: number, itemId: number) => {
    const abortController = createApiAbortController();
    campaignsAbortRef.current?.abort();
    campaignsAbortRef.current = abortController;
    try {
      const response = await seckillApi.getCampaigns({ signal: abortController.signal });
      if (abortController.signal.aborted || !mountedRef.current) return;
      const nextCampaigns = Array.isArray(response.data) ? response.data : [];
      setCampaigns(nextCampaigns);
      const refreshedCampaign = nextCampaigns.find((campaign) => campaign.id === campaignId);
      const refreshedItem = refreshedCampaign?.items.find((item) => item.id === itemId);
      if (refreshedCampaign && refreshedItem) {
        setSelected((current) => (
          current && current.campaign.id === campaignId && current.item.id === itemId
            ? { campaign: refreshedCampaign, item: refreshedItem }
            : current
        ));
        const refreshedUserLimit = token && refreshedItem.remainingUserQuota !== undefined && refreshedItem.remainingUserQuota !== null
          ? Math.max(0, Math.min(refreshedItem.limitPerUser, Number(refreshedItem.remainingUserQuota)))
          : refreshedItem.limitPerUser;
        const refreshedMax = Math.max(1, Math.min(refreshedUserLimit, Math.max(1, refreshedItem.remaining)));
        setForm((current) => ({
          ...current,
          quantity: Math.min(refreshedMax, Math.max(1, current.quantity)),
        }));
        setQuantityDraft((currentDraft) => {
          const parsed = Number.parseInt(currentDraft.trim(), 10);
          if (!Number.isFinite(parsed)) return currentDraft;
          return String(Math.min(refreshedMax, Math.max(1, parsed)));
        });
      }
    } catch (refreshError: unknown) {
      if (!abortController.signal.aborted) {
        reportNonBlockingError('Seckill.refreshCampaignStock', refreshError);
      }
    } finally {
      if (campaignsAbortRef.current === abortController) campaignsAbortRef.current = null;
    }
  }, []);

  const openPurchase = (campaign: SeckillCampaign, item: SeckillItem) => {
    if (!token) {
      navigate(buildLoginUrlFromWindow());
      return;
    }
    if (resolveCampaignState(campaign) !== 'ONGOING' || item.remaining <= 0 || isUserQuotaExhausted(item)) return;
    purchaseIdempotencyKeysRef.current.clear();
    setPurchaseError('');
    setSelected({ campaign, item });
    setSelectedOptions({});
    const defaultAddress = savedAddresses.find((address) => address.isDefault) || savedAddresses[0] || null;
    const hasAddressInput = Boolean(
      form.recipientName.trim()
      || form.recipientPhone.trim()
      || form.shippingAddress.trim(),
    );
    if (!hasAddressInput && defaultAddress) {
      setSelectedAddressId(String(defaultAddress.id));
    }
    const nextQuantity = Math.max(1, Math.min(Math.max(1, form.quantity), getEffectiveUserQuotaLimit(item), item.remaining));
    setQuantityDraft(String(nextQuantity));
    setForm((current) => ({
      ...current,
      quantity: nextQuantity,
      recipientName: hasAddressInput
        ? current.recipientName
        : (defaultAddress?.recipientName || current.recipientName),
      recipientPhone: hasAddressInput
        ? current.recipientPhone
        : (defaultAddress?.phone || profile?.phone || current.recipientPhone),
      shippingAddress: hasAddressInput
        ? current.shippingAddress
        : (defaultAddress?.address || current.shippingAddress),
      contactEmail: current.contactEmail.trim()
        ? current.contactEmail
        : (profile?.email || current.contactEmail),
    }));
  };

  const handleSavedAddressChange = (value: string) => {
    purchaseIdempotencyKeysRef.current.clear();
    setPurchaseError('');
    setSelectedAddressId(value);
    if (value === 'custom') {
      setForm((current) => ({
        ...current,
        recipientName: '',
        recipientPhone: profile?.phone || '',
        shippingAddress: '',
      }));
      return;
    }
    const matched = savedAddresses.find((address) => String(address.id) === value);
    if (!matched) return;
    setForm((current) => ({
      ...current,
      recipientName: matched.recipientName || '',
      recipientPhone: matched.phone || '',
      shippingAddress: matched.address || '',
    }));
  };

  const handleQuantityChange = (rawValue: string) => {
    purchaseIdempotencyKeysRef.current.clear();
    setPurchaseError('');
    const trimmed = String(rawValue || '').trim();
    if (!trimmed) {
      setQuantityDraft('');
      return;
    }
    const digitsOnly = trimmed.replace(/\D+/g, '');
    if (!digitsOnly) {
      setQuantityDraft('');
      return;
    }
    setQuantityDraft(digitsOnly);
    const parsed = Number.parseInt(digitsOnly, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      const clamped = Math.min(maxPurchaseQuantity, Math.max(1, parsed));
      setForm((current) => (current.quantity === clamped ? current : { ...current, quantity: clamped }));
    }
  };

  const commitQuantityDraft = (rawValue: string = quantityDraft) => {
    const parsed = Number.parseInt(String(rawValue || '').trim(), 10);
    const clamped = Number.isFinite(parsed)
      ? Math.min(maxPurchaseQuantity, Math.max(1, parsed))
      : 1;
    setQuantityDraft(String(clamped));
    setForm((current) => (current.quantity === clamped ? current : { ...current, quantity: clamped }));
    return clamped;
  };

  const updateForm = (field: keyof PurchaseForm, value: string) => {
    if (field === 'quantity') {
      handleQuantityChange(value);
      return;
    }
    purchaseIdempotencyKeysRef.current.clear();
    setPurchaseError('');
    if (field === 'recipientName' || field === 'recipientPhone' || field === 'shippingAddress') {
      setSelectedAddressId('custom');
    }
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const selectedItemVariants = useMemo<ProductVariant[]>(() => {
    if (!selected) return [];
    const inlineVariants = (selected.item as SeckillItemWithVariants).variants;
    if (Array.isArray(inlineVariants)) return inlineVariants;
    const fetchedVariants = productVariantsById[selected.item.productId];
    return Array.isArray(fetchedVariants) ? fetchedVariants : [];
  }, [productVariantsById, selected]);

  const selectedNormalizedOptionGroups = useMemo(
    () => (selected && Array.isArray(selected.item.optionGroups) ? selected.item.optionGroups : []).map((group) => ({
      name: group.name,
      values: group.values || group.options || [],
    })),
    [selected],
  );

  const reloadPaymentChannels = useCallback(() => {
    setPaymentChannelsReloadKey((key) => key + 1);
  }, []);

  const paymentMethodsAvailable = !paymentChannelsLoading
    && !paymentChannelsError
    && marketPaymentChannels.length > 0;

  const purchaseQuantity = selected ? Math.min(form.quantity, maxPurchaseQuantity) : 1;
  const purchaseSubtotal = selected ? selected.item.seckillPrice * purchaseQuantity : 0;

  const estimatedShipping = useMemo(() => {
    const rawShippingFee = market?.defaultShippingFee;
    const rawThreshold = market?.freeShippingThreshold;
    if (rawShippingFee === undefined && rawThreshold === undefined) return null;
    const defaultShippingFee = Math.max(0, Number(rawShippingFee ?? 0));
    const freeShippingThreshold = Number(rawThreshold ?? 0);
    if (!Number.isFinite(defaultShippingFee)) return null;
    if (defaultShippingFee <= 0) return 0;
    if (Number.isFinite(freeShippingThreshold) && freeShippingThreshold <= 0) return 0;
    if (Number.isFinite(freeShippingThreshold) && freeShippingThreshold > 0 && purchaseSubtotal >= freeShippingThreshold) {
      return 0;
    }
    return defaultShippingFee;
  }, [market?.defaultShippingFee, market?.freeShippingThreshold, purchaseSubtotal]);

  const estimatedTotal = purchaseSubtotal + (estimatedShipping ?? 0);

  const shippingFeeNote = useMemo(() => {
    const rawShippingFee = market?.defaultShippingFee;
    const rawThreshold = market?.freeShippingThreshold;
    if (rawShippingFee === undefined && rawThreshold === undefined) {
      return t('pages.cart.shippingCalculatedAtCheckout');
    }
    const defaultShippingFee = Number(rawShippingFee ?? 0);
    const freeShippingThreshold = Number(rawThreshold ?? 0);
    if ((Number.isFinite(freeShippingThreshold) && freeShippingThreshold <= 0) || defaultShippingFee <= 0) {
      return t('pages.checkout.shippingPolicyFreeApplied');
    }
    if (defaultShippingFee > 0 && freeShippingThreshold > 0) {
      return t('pages.checkout.shippingPolicyStandardWithThreshold', {
        fee: formatMoney(defaultShippingFee),
        threshold: formatMoney(freeShippingThreshold),
      });
    }
    if (defaultShippingFee > 0) {
      return t('pages.checkout.shippingPolicyStandardOnly', {
        fee: formatMoney(defaultShippingFee),
      });
    }
    return t('pages.cart.shippingCalculatedAtCheckout');
  }, [formatMoney, market?.defaultShippingFee, market?.freeShippingThreshold, t]);

  const submitPurchase = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || submitLoading || submitLoadingRef.current) return;
    setPurchaseError('');
    const optionGroups = Array.isArray(selected.item.optionGroups) ? selected.item.optionGroups : [];
    const missingOptionGroup = optionGroups.find((group) => {
      const values = group.values || group.options || [];
      if (values.length === 0) return false;
      const chosen = String(selectedOptions[group.name] || '').trim();
      return !chosen || !values.includes(chosen);
    });
    if (missingOptionGroup) {
      const message = `${getLocalizedOptionLabel(missingOptionGroup.name, language)}: ${t('pages.seckill.chooseOption')}`;
      setPurchaseError(message);
      announceAccessibleMessage(message, 'error');
      return;
    }
    if (!form.shippingAddress.trim()) {
      const message = t('pages.seckill.shippingAddress');
      setPurchaseError(message);
      announceAccessibleMessage(message, 'error');
      return;
    }
    if (!paymentMethodsAvailable) {
      const message = paymentChannelsError || t('pages.seckill.paymentUnavailable');
      setPurchaseError(message);
      announceAccessibleMessage(message, 'error');
      return;
    }
    if (!paymentChannels.some((channel) => channel.code === form.paymentMethod)
      || !marketPaymentChannels.some((channel) => channel.code === form.paymentMethod)) {
      const message = t('pages.seckill.paymentRequired');
      setPurchaseError(message);
      announceAccessibleMessage(message, 'error');
      return;
    }
    if (!form.paymentMethod) {
      const message = t('pages.seckill.paymentRequired');
      setPurchaseError(message);
      announceAccessibleMessage(message, 'error');
      return;
    }
    const committedQuantity = commitQuantityDraft(quantityDraft);
    const quantity = Math.min(committedQuantity, getEffectiveUserQuotaLimit(selected.item), selected.item.remaining);
    if (quantity < 1) {
      const message = t('pages.seckill.soldOut');
      setPurchaseError(message);
      announceAccessibleMessage(message, 'error');
      return;
    }
    submitLoadingRef.current = true;
    setSubmitLoading(true);
    purchaseAbortRef.current?.abort();
    const abortController = createApiAbortController();
    purchaseAbortRef.current = abortController;
    let purchaseKeySlot = '';
    try {
      const productId = selected.item.productId;
      const inlineVariants = (selected.item as SeckillItemWithVariants).variants;
      let itemVariants: ProductVariant[] | undefined = Array.isArray(inlineVariants)
        ? inlineVariants
        : (productVariantsByIdRef.current[productId] ?? productVariantsById[productId]);
      if (
        !Array.isArray(inlineVariants)
        && itemVariants === undefined
        && optionGroups.length > 0
        && productVariantsPromiseRef.current?.productId === productId
      ) {
        itemVariants = await productVariantsPromiseRef.current.promise;
        if (abortController.signal.aborted || !mountedRef.current) return;
      }
      if (optionGroups.length > 0 && Array.isArray(itemVariants) && itemVariants.length > 0) {
        const matchedVariant = findMatchingSeckillVariant(itemVariants, selectedOptions);
        if (!matchedVariant || (matchedVariant.stock !== undefined && matchedVariant.stock <= 0)) {
          const message = t('pages.seckill.soldOut');
          setPurchaseError(message);
          announceAccessibleMessage(message, 'error');
          return;
        }
      }
      const selectedSpecsPayload = buildSeckillSelectedSpecsPayload(selectedOptions, itemVariants);
      purchaseKeySlot = buildSeckillPurchaseFingerprint({
        campaignId: selected.campaign.id,
        itemId: selected.item.id,
        quantity,
        selectedSpecs: selectedSpecsPayload,
        addressId: selectedAddressId,
        shippingAddress: form.shippingAddress,
        recipientName: form.recipientName,
        recipientPhone: form.recipientPhone,
        contactEmail: form.contactEmail,
        paymentMethod: form.paymentMethod,
      });
      let key = purchaseIdempotencyKeysRef.current.get(purchaseKeySlot);
      if (!key) {
        key = createSeckillIdempotencyKey();
        purchaseIdempotencyKeysRef.current.set(purchaseKeySlot, key);
      }
      const response = await seckillApi.purchase(selected.campaign.id, {
        itemId: selected.item.id,
        ...form,
        quantity,
        selectedSpecs: selectedSpecsPayload,
      }, key, { signal: abortController.signal });
      if (abortController.signal.aborted || !mountedRef.current) return;
      purchaseIdempotencyKeysRef.current.delete(purchaseKeySlot);
      const message = t('pages.seckill.orderCreated');
      announceAccessibleMessage(message, 'success');
      if (response.data.orderNo) {
        setSelected(null);
        navigate(`/payment/${encodeURIComponent(response.data.orderNo)}`);
      }
    } catch (requestError) {
      if (abortController.signal.aborted || !mountedRef.current) return;
      if (purchaseKeySlot && isTerminalSeckillPurchaseError(requestError)) {
        purchaseIdempotencyKeysRef.current.delete(purchaseKeySlot);
      }
      const message = getApiErrorMessage(requestError, t('pages.seckill.purchaseFailed'), language);
      announceAccessibleMessage(message, 'error');
      setPurchaseError(message);
      void refreshCampaignStockAfterFailure(selected.campaign.id, selected.item.id);
    } finally {
      submitLoadingRef.current = false;
      if (purchaseAbortRef.current === abortController) purchaseAbortRef.current = null;
      if (mountedRef.current) setSubmitLoading(false);
    }
  };

  return (
    <div className="seckill-page">
      <ShopBreadcrumb
        ariaLabel={t('pages.seckill.title')}
        items={[
          { key: 'home', label: t('nav.ariaHome'), path: '/' },
          { key: 'seckill', label: t('pages.seckill.title') },
        ]}
      />
      <section className="seckill-page__hero" aria-labelledby="seckill-title">
        <div>
          <p className="seckill-page__eyebrow"><ShopIcon path={SI.thunder} /> {t('pages.seckill.eyebrow')}</p>
          <h1 id="seckill-title">{t('pages.seckill.title')}</h1>
          <p>{t('pages.seckill.subtitle')}</p>
        </div>
        <div className="seckill-page__heroStat" aria-label={t('pages.seckill.liveCount', { count: activeCampaignCount })}>
          <strong>{activeCampaignCount}</strong>
          <span>{t('pages.seckill.liveNow')}</span>
        </div>
      </section>

      {error && campaigns.length > 0 ? (
        <ShopAlert
          className="seckill-page__errorAlert"
          type="error"
          showIcon
          role="alert"
          message={t('pages.seckill.loadFailed')}
          description={error}
          action={(
            <ShopButton
              size="small"
              type="primary"
              icon={<ShopIcon path={SI.reload} />}
              aria-label={t('messages.retry')}
              title={t('messages.retry')}
              onClick={reloadCampaigns}
            >
              {t('messages.retry')}
            </ShopButton>
          )}
        />
      ) : null}

      {loading || authLoading ? (
        <section className="seckill-page__loading" role="status" aria-live="polite" aria-label={t('common.loading')}>
          <ProductCardSkeleton count={6} />
        </section>
      ) : error && campaigns.length === 0 ? (
        <PageError
          className="seckill-page__errorState"
          title={t('pages.seckill.loadFailed')}
          description={error}
          actions={[
            {
              key: 'retry',
              label: t('messages.retry'),
              onClick: reloadCampaigns,
              type: 'primary',
              icon: <ShopIcon path={SI.reload} />,
            },
            {
              key: 'products',
              label: t('pages.cart.browse'),
              onClick: () => navigate('/products'),
              type: 'default',
              icon: <ShopIcon path={SI.shopping} />,
            },
            {
              key: 'coupons',
              label: t('nav.coupons'),
              onClick: () => navigate('/coupons'),
              type: 'default',
              icon: <ShopIcon path={SI.gift} />,
            },
          ]}
        />
      ) : campaigns.length === 0 ? (
        <PageEmpty
          className="seckill-page__emptyState"
          image={<ShopIcon path={SI.clock} className="seckill-page__emptyIcon" />}
          description={(
            <div className="seckill-page__emptyCopy">
              <h2>{t('pages.seckill.emptyTitle')}</h2>
              <p>{t('pages.seckill.emptyText')}</p>
            </div>
          )}
          actions={[
            {
              key: 'products',
              label: t('pages.cart.browse'),
              onClick: () => navigate('/products'),
              type: 'primary',
              icon: <ShopIcon path={SI.shopping} />,
            },
            {
              key: 'coupons',
              label: t('nav.coupons'),
              onClick: () => navigate('/coupons'),
              type: 'default',
              icon: <ShopIcon path={SI.gift} />,
            },
            {
              key: 'home',
              label: t('nav.ariaHome'),
              onClick: () => navigate('/'),
              type: 'default',
              icon: <ShopIcon path={SI.home} />,
            },
          ]}
        />
      ) : (
        <>
          <div className="seckill-page__tabs" role="tablist" aria-label={t('pages.seckill.title')}>
            {([
              { key: 'ALL', label: t('pages.seckill.tabAll'), count: campaigns.length },
              { key: 'LIVE', label: t('pages.seckill.tabLive'), count: activeCampaignCount },
              { key: 'UPCOMING', label: t('pages.seckill.tabUpcoming'), count: upcomingCampaignCount },
            ] as const).map((tab) => {
              const active = campaignTab === tab.key;
              return (
                <button
                  key={tab.key}
                  id={getSeckillTabId(tab.key)}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={SECKILL_TABPANEL_ID}
                  tabIndex={active ? 0 : -1}
                  className={`seckill-page__tab${active ? ' seckill-page__tab--active' : ''}`}
                  onClick={() => setCampaignTab(tab.key)}
                  onKeyDown={(event) => {
                    handleRovingTablistKeyDown(event, {
                      tabKeys: [...SECKILL_CAMPAIGN_TAB_KEYS],
                      activeKey: campaignTab,
                      onActivate: (nextKey) => setCampaignTab(nextKey as 'ALL' | 'LIVE' | 'UPCOMING'),
                      getTabElementId: getSeckillTabId,
                    });
                  }}
                >
                  <span>{tab.label}</span>
                  <span className="seckill-page__tabCount">{tab.count}</span>
                </button>
              );
            })}
          </div>
          <div
            id={SECKILL_TABPANEL_ID}
            role="tabpanel"
            aria-labelledby={getSeckillTabId(campaignTab)}
          >
          {visibleCampaigns.length === 0 ? (
            <PageEmpty
              className="seckill-page__emptyState seckill-page__emptyTabState"
              image={<ShopIcon path={SI.clock} className="seckill-page__emptyIcon" />}
              description={(
                <div className="seckill-page__emptyCopy">
                  <h2>{t('pages.seckill.emptyTitle')}</h2>
                  <p>{t('pages.seckill.emptyText')}</p>
                </div>
              )}
              actions={[
                {
                  key: 'show-all',
                  label: t('pages.seckill.tabAll'),
                  onClick: () => setCampaignTab('ALL'),
                  type: 'primary',
                },
              ]}
            />
          ) : (
        <div className="seckill-page__campaigns">
          {visibleCampaigns.map((campaign) => {
            const state = resolveCampaignState(campaign);
            const campaignBanner = resolveApiAssetUrl(campaign.bannerUrl);
            return (
            <section className="seckill-campaign" key={campaign.id} aria-labelledby={`seckill-campaign-${campaign.id}`}>
              {campaignBanner ? (
                <div className="seckill-campaign__banner">
                  <img
                    src={campaignBanner}
                    alt={campaign.title}
                    loading="lazy"
                    decoding="async"
                    onError={(event) => { event.currentTarget.style.display = 'none'; }}
                  />
                </div>
              ) : null}
              <div className="seckill-campaign__header">
                <div>
                  <span className={`seckill-campaign__status seckill-campaign__status--${state.toLowerCase()}`}>
                    <ShopIcon path={state === 'ONGOING' ? SI.fire : SI.clock} /> {stateLabel(state)}
                  </span>
                  <h2 id={`seckill-campaign-${campaign.id}`}>{campaign.title}</h2>
                  {campaign.subtitle ? <p>{campaign.subtitle}</p> : null}
                </div>
                <div className="seckill-campaign__countdown">
                  <span>{countdownLabel(campaign)}</span>
                  <strong>{state === 'ONGOING' ? formatCountdown(remainingMs(campaign.endAt, now), formatCountdownDays) : formatCountdown(remainingMs(campaign.startAt, now), formatCountdownDays)}</strong>
                </div>
              </div>
              <div className="seckill-campaign__items">
                {campaign.items.map((item) => {
                  const soldOut = item.remaining <= 0;
                  const quotaExhausted = !soldOut && isUserQuotaExhausted(item);
                  const progress = item.quota > 0 ? Math.min(100, Math.round((item.sold / item.quota) * 100)) : 100;
                  const discountPercent = item.originalPrice && item.originalPrice > item.seckillPrice
                    ? Math.round(((item.originalPrice - item.seckillPrice) / item.originalPrice) * 100)
                    : 0;
                  const rawDiscountBadge = discountPercent > 0
                    ? t('pages.seckill.discountBadge', { percent: discountPercent })
                    : '';
                  const discountBadgeText = rawDiscountBadge && rawDiscountBadge !== 'pages.seckill.discountBadge'
                    ? rawDiscountBadge
                    : discountPercent > 0
                      ? t('pages.seckill.discountOffBadge', { percent: discountPercent })
                      : '';
                  const itemProductName = item.productName || t('pages.seckill.product');
                  const itemActionLabel = soldOut
                    ? t('pages.seckill.soldOut')
                    : quotaExhausted
                      ? t('pages.seckill.quotaReached')
                      : state === 'UPCOMING'
                        ? t('pages.seckill.notStarted')
                        : state === 'ENDED'
                          ? t('pages.seckill.ended')
                          : t('pages.seckill.buyNow');
                  const itemActionAriaLabel = `${itemActionLabel}: ${itemProductName}`;
                  return (
                    <article className={`seckill-item${soldOut ? ' seckill-item--soldOut' : ''}`} key={item.id}>
                      <Link className="seckill-item__media" to={`/products/${item.productId}`} aria-label={itemProductName}>
                        <img
                          src={resolveProductImage(item.imageUrl)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          onError={(event) => {
                            if (event.currentTarget.src !== productImageFallback) event.currentTarget.src = productImageFallback;
                          }}
                        />
                      </Link>
                      <div className="seckill-item__body">
                        <Link className="seckill-item__name" to={`/products/${item.productId}`}>{itemProductName}</Link>
                        <div className="seckill-item__priceRow">
                          <strong>{formatMoney(item.seckillPrice)}</strong>
                          {item.originalPrice && item.originalPrice > item.seckillPrice ? <del>{formatMoney(item.originalPrice)}</del> : null}
                          {discountBadgeText ? (
                            <span className="seckill-item__discountBadge" data-seckill-discount-badge="true">
                              {discountBadgeText}
                            </span>
                          ) : null}
                        </div>
                        <div
                          className="seckill-item__progress"
                          role="progressbar"
                          aria-valuenow={progress}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={t('pages.seckill.soldProgress', { sold: item.sold, quota: item.quota })}
                        >
                          <span style={{ width: `${progress}%` }} />
                        </div>
                        <div className="seckill-item__meta">
                          <span>{t('pages.seckill.remaining', { count: item.remaining })}</span>
                          <span>{t('pages.seckill.limit', { count: item.limitPerUser })}</span>
                          {token && item.remainingUserQuota !== undefined && item.remainingUserQuota !== null ? (
                            <span data-seckill-user-quota={item.remainingUserQuota}>
                              {item.remainingUserQuota > 0
                                ? t('pages.seckill.userQuotaLeft', { count: item.remainingUserQuota })
                                : t('pages.seckill.quotaReached')}
                            </span>
                          ) : null}
                        </div>
                        <ShopButton
                          type="primary"
                          block
                          icon={<ShopIcon path={SI.thunder} />}
                          aria-label={itemActionAriaLabel}
                          title={itemActionAriaLabel}
                          disabled={soldOut || quotaExhausted || state !== 'ONGOING'}
                          onClick={() => openPurchase(campaign, item)}
                        >
                          {itemActionLabel}
                        </ShopButton>
                        {soldOut ? (
                          <Link
                            className="seckill-item__regularLink"
                            data-seckill-regular-link={item.productId}
                            to={`/products/${item.productId}`}
                            aria-label={`${t('pages.seckill.viewRegularItem')}: ${itemProductName}`}
                            title={`${t('pages.seckill.viewRegularItem')}: ${itemProductName}`}
                          >
                            {t('pages.seckill.viewRegularItem')}
                          </Link>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
            );
          })}
        </div>
          )}
          </div>
        </>
      )}

      <ShopModal
        open={Boolean(selected)}
        onClose={closePurchase}
        footer={null}
        width={520}
        rootClassName="seckill-purchaseBackdrop seckill-purchaseModalRoot"
        className="seckill-purchase seckill-purchaseModal"
        closeLabel={t('common.close')}
        titleAriaLabel={selected ? (selected.item.productName || t('pages.seckill.product')) : t('pages.seckill.purchaseEyebrow')}
        title={selected ? (
          <div className="seckill-purchase__headerCopy">
            <span className="seckill-purchase__eyebrow">{t('pages.seckill.purchaseEyebrow')}</span>
            <h2 id="seckill-purchase-title" className="seckill-purchase__title">{selected.item.productName || t('pages.seckill.product')}</h2>
          </div>
        ) : undefined}
      >
        {selected ? (
          <>
            <div className="seckill-purchase__summary">
              <strong>{formatMoney(selected.item.seckillPrice)}</strong>
              <span>{t('pages.seckill.remaining', { count: selected.item.remaining })} · {t('pages.seckill.limit', { count: getEffectiveUserQuotaLimit(selected.item) })}</span>
            </div>
            {purchaseError ? (
              <ShopAlert
                className="seckill-purchase__error"
                type="error"
                showIcon
                role="alert"
                message={purchaseError}
              />
            ) : null}
            <form onSubmit={submitPurchase} className="seckill-purchase__form">
              <label>{t('pages.seckill.quantity')}
                <ShopInput
                  type="number"
                  min={1}
                  max={maxPurchaseQuantity}
                  value={quantityDraft}
                  onChange={(event) => handleQuantityChange(event.target.value)}
                  onBlur={() => commitQuantityDraft()}
                  inputMode="numeric"
                  aria-label={t('pages.seckill.quantity')}
                  aria-required="true"
                  required
                />
              </label>
              {selected.item.optionGroups?.map((group) => {
                const values = group.values || group.options || [];
                const localizedGroupName = getLocalizedOptionLabel(group.name, language);
                return (
                  <label key={group.name}>{localizedGroupName}
                    <ShopSelect
                      value={selectedOptions[group.name] || ''}
                      onChange={(value) => {
                        purchaseIdempotencyKeysRef.current.clear();
                        setPurchaseError('');
                        setSelectedOptions((current) => (
                          value
                            ? selectCompatibleProductOption(
                                selectedNormalizedOptionGroups,
                                selectedItemVariants,
                                current,
                                group.name,
                                value,
                              )
                            : { ...current, [group.name]: '' }
                        ));
                      }}
                      ariaLabel={localizedGroupName}
                      placeholder={t('pages.seckill.chooseOption')}
                      popupClassName="shop-mobile-popup-layer seckill-purchase__selectPopup"
                      popupZIndex={10020}
                      options={values.map((value) => {
                        const stockState = getOptionValueStockState(selectedItemVariants, selectedOptions, group.name, value);
                        const localizedValue = getLocalizedOptionLabel(value, language);
                        const disabled = stockState === 'unavailable' || stockState === 'out-of-stock';
                        const label = stockState === 'out-of-stock'
                          ? `${localizedValue} (${t('pages.seckill.soldOut')})`
                          : localizedValue;
                        return { value, label, disabled };
                      })}
                    />
                  </label>
                );
              })}
              {savedAddresses.length > 0 ? (
                <label>{t('pages.profile.addresses', { count: savedAddresses.length })}
                  <ShopSelect
                    value={selectedAddressId}
                    onChange={(value) => handleSavedAddressChange(value || 'custom')}
                    ariaLabel={t('pages.profile.addresses', { count: savedAddresses.length })}
                    popupClassName="shop-mobile-popup-layer seckill-purchase__selectPopup"
                    popupZIndex={10020}
                    options={[
                      ...savedAddresses.map((address) => ({
                        value: String(address.id),
                        label: `${address.recipientName} · ${address.phone} — ${address.address}${address.isDefault ? ` (${t('pages.checkout.defaultAddress')})` : ''}`,
                      })),
                      { value: 'custom', label: t('pages.checkout.useNewAddress') },
                    ]}
                  />
                </label>
              ) : null}
              <label>{t('pages.seckill.recipientName')}
                <ShopInput value={form.recipientName} onChange={(event) => updateForm('recipientName', event.target.value)} autoComplete="name" aria-label={t('pages.seckill.recipientName')} aria-required="true" required maxLength={80} />
              </label>
              <label>{t('pages.seckill.recipientPhone')}
                <ShopInput value={form.recipientPhone} onChange={(event) => updateForm('recipientPhone', event.target.value)} autoComplete="tel" inputMode="tel" aria-label={t('pages.seckill.recipientPhone')} aria-required="true" required maxLength={30} pattern="^(?=(?:.*\d){6,20})\+?[\d\s().-]{6,30}$" />
              </label>
              <label>{t('pages.seckill.shippingAddress')}
                <ShopTextArea
                  value={form.shippingAddress}
                  onChange={(event) => updateForm('shippingAddress', event.target.value)}
                  rows={3}
                  autoComplete="street-address"
                  aria-label={t('pages.seckill.shippingAddress')}
                  aria-required="true"
                  maxLength={500}
                  showCount
                />
              </label>
              <label>{t('pages.seckill.contactEmail')}
                <ShopInput type="email" value={form.contactEmail} onChange={(event) => updateForm('contactEmail', event.target.value)} autoComplete="email" aria-label={t('pages.seckill.contactEmail')} maxLength={160} />
              </label>
              {paymentChannelsLoading ? (
                <div className="seckill-purchase__paymentState" role="status" aria-live="polite">
                  <ShopIcon path={SI.wallet} />
                  <span>{t('pages.seckill.paymentLoading')}</span>
                </div>
              ) : paymentChannelsError ? (
                <ShopAlert
                  className="seckill-purchase__paymentState seckill-purchase__paymentState--alert"
                  type="warning"
                  showIcon
                  role="alert"
                  aria-live="polite"
                  message={t('pages.seckill.paymentUnavailable')}
                  description={paymentChannelsError}
                  action={(
                    <ShopButton
                      type="primary"
                      size="small"
                      loading={paymentChannelsLoading}
                      icon={<ShopIcon path={SI.reload} />}
                      aria-label={t('pages.seckill.paymentRetry')}
                      title={t('pages.seckill.paymentRetry')}
                      onClick={reloadPaymentChannels}
                    >
                      {t('pages.seckill.paymentRetry')}
                    </ShopButton>
                  )}
                />
              ) : !paymentMethodsAvailable ? (
                <ShopAlert
                  className="seckill-purchase__paymentState seckill-purchase__paymentState--alert"
                  type="warning"
                  showIcon
                  role="alert"
                  aria-live="polite"
                  message={t('pages.seckill.paymentUnavailable')}
                  description={t('pages.seckill.paymentUnavailableEmpty')}
                  action={(
                    <ShopButton
                      type="primary"
                      size="small"
                      icon={<ShopIcon path={SI.reload} />}
                      aria-label={t('pages.seckill.paymentRetry')}
                      title={t('pages.seckill.paymentRetry')}
                      onClick={reloadPaymentChannels}
                    >
                      {t('pages.seckill.paymentRetry')}
                    </ShopButton>
                  )}
                />
              ) : (
                <label>{t('pages.seckill.paymentMethod')}
                  <ShopSelect
                    value={form.paymentMethod}
                    onChange={(value) => updateForm('paymentMethod', value || '')}
                    ariaLabel={t('pages.seckill.paymentMethod')}
                    placeholder={t('pages.seckill.choosePayment')}
                    popupClassName="shop-mobile-popup-layer seckill-purchase__selectPopup"
                    popupZIndex={10020}
                    options={marketPaymentChannels.map((channel) => ({
                      value: channel.code,
                      label: resolveSeckillPaymentLabel(channel),
                    }))}
                  />
                </label>
              )}
              <div className="seckill-purchase__costBreakdown" data-seckill-cost-breakdown="true">
                <div className="seckill-purchase__total">
                  <span>{t('common.subtotal')}</span>
                  <strong>{formatMoney(purchaseSubtotal)}</strong>
                </div>
                <div className="seckill-purchase__costRow">
                  <span>{t('pages.seckill.estimatedShipping')}</span>
                  <strong>
                    {estimatedShipping === null
                      ? t('pages.seckill.shippingCalculated')
                      : estimatedShipping === 0
                        ? t('pages.productDetail.freeShipping')
                        : formatMoney(estimatedShipping)}
                  </strong>
                </div>
                <div className="seckill-purchase__total seckill-purchase__total--payable">
                  <span>{t('pages.seckill.totalPayable')}</span>
                  <strong>{formatMoney(estimatedTotal)}</strong>
                </div>
                {isNonBaseCurrency(currency) ? (
                  <p className="seckill-purchase__mxnDisclosure" data-seckill-mxn-disclosure="true" role="note">
                    <ShopIcon path={SI.global} aria-hidden="true" />
                    <span>
                      {t('pages.checkout.mxnBillingDisclosure', {
                        currency,
                        amount: formatMarketMoney(estimatedTotal, 'MXN'),
                      })}
                    </span>
                  </p>
                ) : null}
              </div>
              <p className="seckill-purchase__shippingNote">{shippingFeeNote}</p>
              {selected.item.remaining <= 0 ? (
                <ShopButton type="primary" block disabled icon={<ShopIcon path={SI.thunder} />} aria-label={t('pages.seckill.soldOut')}>
                  {t('pages.seckill.soldOut')}
                </ShopButton>
              ) : (
                <ShopButton type="primary" htmlType="submit" block loading={submitLoading} disabled={!paymentMethodsAvailable} icon={<ShopIcon path={SI.thunder} />} aria-label={t('pages.seckill.confirmPurchase')}>
                  {t('pages.seckill.confirmPurchase')}
                </ShopButton>
              )}
            </form>
          </>
        ) : null}
      </ShopModal>
    </div>
  );
};

export default Seckill;
