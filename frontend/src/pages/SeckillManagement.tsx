import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form } from 'antd';
import dayjs, { Dayjs } from 'dayjs';
import { DeleteOutlined, EditOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type { Product, SeckillCampaign, SeckillCampaignSummary, SeckillCampaignWritePayload, SeckillItemWritePayload } from '../types';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopCard from '../components/ShopCard';
import ShopDatePicker from '../components/ShopDatePicker';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopSpace from '../components/ShopSpace';
import ShopSpin from '../components/ShopSpin';
import ShopTag from '../components/ShopTag';
import ShopTypography from '../components/ShopTypography';
import PageError from '../components/PageError';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { useMarket } from '../hooks/useMarket';
import { BASE_CURRENCY } from '../utils/market';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import {
  SECKILL_STATUS_PERMISSION,
  SECKILL_WRITE_PERMISSION,
} from '../utils/roles';
import message from '../components/ShopMessage';
import './SeckillManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;

type CampaignFormValues = {
  title: string;
  subtitle?: string;
  bannerUrl?: string;
  status: 'DRAFT' | 'PUBLISHED' | 'PAUSED';
  startAt: Dayjs | null;
  endAt: Dayjs | null;
};

type ItemDraft = SeckillItemWritePayload & { id: string };

const emptyItem = (): ItemDraft => ({
  id: `new-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  productId: 0,
  seckillPrice: 0,
  quota: 1,
  limitPerUser: 1,
});

const parseDate = (value?: string) => {
  if (!value) return null;
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed : null;
};

const normalizeDate = (value?: Dayjs | null) => value?.isValid() ? value.format('YYYY-MM-DDTHH:mm:ss') : '';

const formatBaseMxn = (value?: number | null) => `${BASE_CURRENCY} ${Number(value || 0).toFixed(2)}`;

type SeckillStateFilter = 'ALL' | 'ONGOING' | 'UPCOMING' | 'PAUSED' | 'DRAFT' | 'ENDED';

const resolveCampaignStateKey = (campaign: SeckillCampaign): Exclude<SeckillStateFilter, 'ALL'> => {
  if (campaign.state === 'ONGOING') return 'ONGOING';
  if (campaign.state === 'UPCOMING') return 'UPCOMING';
  if (campaign.state === 'ENDED') return 'ENDED';
  if (campaign.status === 'PAUSED' || campaign.state === 'PAUSED') return 'PAUSED';
  return 'DRAFT';
};

const isValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const SeckillManagement: React.FC = () => {
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();
  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const [form] = Form.useForm<CampaignFormValues>();
  const [campaigns, setCampaigns] = useState<SeckillCampaign[]>([]);
  const [summary, setSummary] = useState<SeckillCampaignSummary | null>(null);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [stateFilter, setStateFilter] = useState<SeckillStateFilter>('ALL');
  const [products, setProducts] = useState<Product[]>([]);
  const [knownProductsById, setKnownProductsById] = useState<Record<number, Product>>({});
  const [productSearchKeyword, setProductSearchKeyword] = useState('');
  const {
    loaded: permissionsReady,
    error: permissionsError,
    reloadPermissions,
    hasPermission,
  } = useAdminPermissions();
  const [loading, setLoading] = useState(true);
  const [productsLoading, setProductsLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SeckillCampaign | null>(null);
  const [items, setItems] = useState<ItemDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusUpdatingId, setStatusUpdatingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const mountedRef = useRef(true);
  const dataAbortRef = useRef<AbortController | null>(null);
  const defaultProductsRef = useRef<Product[]>([]);
  const productSearchFilteredRef = useRef(false);
  const productSearchSeqRef = useRef(0);
  const productSearchAbortRef = useRef<AbortController | null>(null);
  const productSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);
  const statusUpdatingRef = useRef(false);
  const deletingRef = useRef(false);
  const canWriteSeckill = permissionsReady && hasPermission(SECKILL_WRITE_PERMISSION);
  const canUpdateSeckillStatus = permissionsReady && hasPermission(SECKILL_STATUS_PERMISSION);

  const rememberProducts = useCallback((list: Product[]) => {
    if (!list.length) return;
    setKnownProductsById((prev) => {
      const next = { ...prev };
      for (const product of list) {
        next[product.id] = product;
      }
      return next;
    });
  }, []);

  const searchProductsRemote = useCallback(async (keyword?: string) => {
    if (!mountedRef.current) return;
    const requestSeq = productSearchSeqRef.current + 1;
    productSearchSeqRef.current = requestSeq;
    productSearchAbortRef.current?.abort();
    const abortController = createApiAbortController();
    productSearchAbortRef.current = abortController;
    const isCurrent = () => mountedRef.current
      && productSearchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    setProductsLoading(true);
    try {
      const trimmedKeyword = keyword?.trim() || undefined;
      const response = await adminApi.getProducts(
        { keyword: trimmedKeyword, page: 0, size: 50 },
        { signal: abortController.signal },
      );
      if (!isCurrent()) return;
      const fetched = Array.isArray(response.data?.items) ? response.data.items : [];
      setProducts(fetched);
      if (trimmedKeyword) {
        productSearchFilteredRef.current = true;
      } else {
        productSearchFilteredRef.current = false;
        defaultProductsRef.current = fetched;
      }
      rememberProducts(fetched);
    } catch (requestError: unknown) {
      if (!isCurrent()) return;
      reportNonBlockingError('SeckillManagement.searchProductsRemote', requestError);
    } finally {
      if (productSearchAbortRef.current === abortController) {
        productSearchAbortRef.current = null;
      }
      if (isCurrent()) {
        setProductsLoading(false);
      }
    }
  }, [rememberProducts]);

  const handleProductSearchChange = useCallback((value: string) => {
    setProductSearchKeyword(value);
    if (productSearchTimerRef.current) {
      clearTimeout(productSearchTimerRef.current);
    }
    productSearchTimerRef.current = setTimeout(() => {
      productSearchTimerRef.current = null;
      void searchProductsRemote(value);
    }, 300);
  }, [searchProductsRemote]);

  const loadData = useCallback(async () => {
    if (!mountedRef.current) return;
    dataAbortRef.current?.abort();
    const abortController = createApiAbortController();
    dataAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && dataAbortRef.current === abortController
      && !abortController.signal.aborted;
    setLoading(true);
    setProductsLoading(true);
    try {
      const summaryPromise = typeof adminApi.getSeckillSummary === 'function'
        ? adminApi.getSeckillSummary({ signal: abortController.signal })
        : Promise.resolve(null);
      const [campaignsResult, productsResult, summaryResult] = await Promise.allSettled([
        adminApi.getSeckillCampaigns({ signal: abortController.signal }),
        adminApi.getProducts({ page: 0, size: 50 }, { signal: abortController.signal }),
        summaryPromise,
      ]);
      if (!isCurrentRequest()) return;
      if (campaignsResult.status === 'rejected') {
        throw campaignsResult.reason;
      }
      setCampaigns(Array.isArray(campaignsResult.value.data) ? campaignsResult.value.data : []);
      if (summaryResult.status === 'fulfilled' && summaryResult.value?.data) {
        setSummary(summaryResult.value.data);
      } else {
        if (summaryResult.status === 'rejected') {
          reportNonBlockingError('SeckillManagement.loadSummary', summaryResult.reason);
        }
        setSummary(null);
      }
      if (productsResult.status === 'fulfilled') {
        const fetchedProducts = productsResult.value.data.items || [];
        setProducts(fetchedProducts);
        defaultProductsRef.current = fetchedProducts;
        productSearchFilteredRef.current = false;
        rememberProducts(fetchedProducts);
      } else {
        reportNonBlockingError('SeckillManagement.loadProducts', productsResult.reason);
        setProducts([]);
        setError(getApiErrorMessage(productsResult.reason, t('pages.adminSeckill.loadFailed'), language));
      }
      if (productsResult.status === 'fulfilled') setError('');
    } catch (requestError: unknown) {
      if (!isCurrentRequest()) return;
      setError(getApiErrorMessage(requestError, t('pages.adminSeckill.loadFailed'), language));
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (dataAbortRef.current === abortController) dataAbortRef.current = null;
      if (shouldUpdateLoading) {
        setLoading(false);
        setProductsLoading(false);
      }
    }
  }, [language, rememberProducts, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      dataAbortRef.current?.abort();
      dataAbortRef.current = null;
      productSearchAbortRef.current?.abort();
      productSearchAbortRef.current = null;
      if (productSearchTimerRef.current) {
        clearTimeout(productSearchTimerRef.current);
        productSearchTimerRef.current = null;
      }
      savingRef.current = false;
      statusUpdatingRef.current = false;
      deletingRef.current = false;
    };
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const productById = useMemo(
    () => {
      const result = new Map<number, Product>();
      for (const product of Object.values(knownProductsById)) result.set(product.id, product);
      for (const product of products) result.set(product.id, product);
      return result;
    },
    [knownProductsById, products],
  );
  const productOptions = useMemo(
    () => {
      const result: Array<{ value: string; label: string; disabled: boolean }> = [];
      const seenIds = new Set<number>();
      for (const product of products) {
        seenIds.add(product.id);
        result.push({
          value: String(product.id),
          label: `${product.name} · ${formatBaseMxn(product.price)} (${formatMoney(product.price)})`,
          disabled: product.status != null && product.status.toUpperCase() !== 'ACTIVE',
        });
      }
      for (const item of items) {
        if (!item.productId || seenIds.has(item.productId)) continue;
        const cached = productById.get(item.productId);
        if (!cached) continue;
        seenIds.add(cached.id);
        result.push({
          value: String(cached.id),
          label: `${cached.name} · ${formatBaseMxn(cached.price)} (${formatMoney(cached.price)})`,
          disabled: cached.status != null && cached.status.toUpperCase() !== 'ACTIVE',
        });
      }
      return result;
    },
    [formatMoney, items, productById, products],
  );
  const campaignMetrics = useMemo(() => campaigns.reduce((acc, campaign) => {
    if (campaign.state === 'ONGOING') acc.liveCount += 1;
    if (campaign.state === 'UPCOMING') acc.scheduledCount += 1;
    for (const item of campaign.items) {
      acc.soldUnits += Number(item.sold || 0);
      acc.remainingUnits += Number(item.remaining || 0);
    }
    return acc;
  }, { liveCount: 0, scheduledCount: 0, soldUnits: 0, remainingUnits: 0 }), [campaigns]);
  const liveCount = summary?.activeNowCampaigns ?? campaignMetrics.liveCount;
  const scheduledCount = summary?.upcomingCampaigns ?? campaignMetrics.scheduledCount;
  const soldUnits = summary?.totalReservedStock ?? campaignMetrics.soldUnits;
  const remainingUnits = summary?.totalRemainingStock ?? campaignMetrics.remainingUnits;
  const stateCounts = useMemo(() => {
    const counts: Record<SeckillStateFilter, number> = {
      ALL: campaigns.length,
      ONGOING: 0,
      UPCOMING: 0,
      PAUSED: 0,
      DRAFT: 0,
      ENDED: 0,
    };
    for (const campaign of campaigns) {
      counts[resolveCampaignStateKey(campaign)] += 1;
    }
    return counts;
  }, [campaigns]);
  const normalizedKeyword = searchKeyword.trim().toLowerCase();
  const visibleCampaigns = useMemo(() => campaigns.filter((campaign) => {
    if (stateFilter !== 'ALL' && resolveCampaignStateKey(campaign) !== stateFilter) {
      return false;
    }
    if (!normalizedKeyword) return true;
    if ((campaign.title || '').toLowerCase().includes(normalizedKeyword)) return true;
    if ((campaign.subtitle || '').toLowerCase().includes(normalizedKeyword)) return true;
    return campaign.items.some((item) => (item.productName || '').toLowerCase().includes(normalizedKeyword));
  }), [campaigns, normalizedKeyword, stateFilter]);
  const hasActiveFilter = Boolean(normalizedKeyword) || stateFilter !== 'ALL';

  const statusLabel = (campaign: SeckillCampaign) => {
    if (campaign.state === 'ONGOING') return t('pages.adminSeckill.ongoing');
    if (campaign.state === 'UPCOMING') return t('pages.adminSeckill.upcoming');
    if (campaign.state === 'ENDED') return t('pages.adminSeckill.ended');
    if (campaign.status === 'PAUSED') return t('pages.adminSeckill.paused');
    if (campaign.status === 'PUBLISHED') return t('pages.adminSeckill.published');
    return t('pages.adminSeckill.draft');
  };

  const statusColor = (campaign: SeckillCampaign) => {
    if (campaign.state === 'ONGOING') return 'success';
    if (campaign.state === 'UPCOMING') return 'warning';
    if (campaign.status === 'PUBLISHED') return 'processing';
    return 'default';
  };

  const openEditor = (campaign?: SeckillCampaign) => {
    if (!canWriteSeckill) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    setEditing(campaign || null);
    form.setFieldsValue({
      title: campaign?.title || '',
      subtitle: campaign?.subtitle || '',
      bannerUrl: campaign?.bannerUrl || '',
      status: (campaign?.status as CampaignFormValues['status']) || 'DRAFT',
      startAt: parseDate(campaign?.startAt) || dayjs().add(1, 'hour'),
      endAt: parseDate(campaign?.endAt) || dayjs().add(1, 'day'),
    });
    const editorItems: ItemDraft[] = campaign ? [] : [emptyItem()];
    if (campaign) {
      const fallbackProducts: Product[] = [];
      for (const item of campaign.items) {
        editorItems.push({
          id: `existing-${item.id}`,
          productId: item.productId,
          seckillPrice: Number(item.seckillPrice),
          quota: item.quota,
          limitPerUser: item.limitPerUser,
        });
        if (!productById.has(item.productId)) {
          fallbackProducts.push({
            id: item.productId,
            name: item.productName || `${t('pages.adminSeckill.product')} #${item.productId}`,
            description: '',
            price: Number(item.originalPrice ?? item.seckillPrice ?? 0),
            stock: Number(item.productStock ?? 0),
            categoryId: 0,
            imageUrl: item.imageUrl || '',
            status: 'ACTIVE',
          });
        }
      }
      if (fallbackProducts.length > 0) {
        rememberProducts(fallbackProducts);
      }
    }
    setItems(editorItems);
    setModalOpen(true);
  };

  const closeEditor = () => {
    if (saving) return;
    if (productSearchTimerRef.current) {
      clearTimeout(productSearchTimerRef.current);
      productSearchTimerRef.current = null;
    }
    productSearchAbortRef.current?.abort();
    productSearchAbortRef.current = null;
    const shouldRestoreProducts = productSearchFilteredRef.current || productSearchKeyword.trim().length > 0;
    productSearchFilteredRef.current = false;
    setProductSearchKeyword('');
    if (shouldRestoreProducts) {
      if (defaultProductsRef.current.length > 0) {
        setProducts(defaultProductsRef.current);
      } else {
        void searchProductsRemote('');
      }
    }
    setModalOpen(false);
    setEditing(null);
    setItems([]);
    form.resetFields();
  };

  const updateItem = (index: number, patch: Partial<ItemDraft>) => {
    setItems((current) => {
      const next = current.slice();
      if (index >= 0 && index < next.length) next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const validateItems = () => {
    if (items.length === 0) return t('pages.adminSeckill.itemRequired');
    const productIds = new Set<number>();
    for (const item of items) {
      const product = productById.get(item.productId);
      if (!product) return t('pages.adminSeckill.productRequired');
      if (product.status && product.status.toUpperCase() !== 'ACTIVE') return t('pages.adminSeckill.productInactive');
      if (productIds.has(item.productId)) return t('pages.adminSeckill.productDuplicate');
      productIds.add(item.productId);
      if (!Number.isFinite(item.seckillPrice) || item.seckillPrice <= 0) return t('pages.adminSeckill.priceRequired');
      if (item.seckillPrice > product.price) return t('pages.adminSeckill.priceTooHigh');
      if (!Number.isInteger(item.quota) || item.quota < 1) return t('pages.adminSeckill.quotaRequired');
      if (!Number.isInteger(item.limitPerUser) || item.limitPerUser < 1) return t('pages.adminSeckill.limitRequired');
    }
    return '';
  };

  const handleSave = async () => {
    if (!mountedRef.current || savingRef.current || statusUpdatingRef.current) return;
    if (deletingRef.current) return;
    if (!canWriteSeckill) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      const itemError = validateItems();
      if (!values.startAt || !values.endAt || !values.endAt.isAfter(values.startAt)) {
        message.error(t('pages.adminSeckill.timeInvalid'));
        return;
      }
      if (itemError) {
        message.error(itemError);
        return;
      }
      const payloadItems: SeckillItemWritePayload[] = [];
      for (const item of items) {
        const { id: _id, ...payloadItem } = item;
        payloadItems.push(payloadItem);
      }
      const lockedStatus: CampaignFormValues['status'] = (editing?.status as CampaignFormValues['status']) || 'DRAFT';
      const payload: SeckillCampaignWritePayload = {
        title: values.title.trim(),
        subtitle: values.subtitle?.trim() || undefined,
        bannerUrl: values.bannerUrl?.trim() || undefined,
        status: canUpdateSeckillStatus ? values.status : lockedStatus,
        startAt: normalizeDate(values.startAt),
        endAt: normalizeDate(values.endAt),
        items: payloadItems,
      };
      if (!mountedRef.current) return;
      if (editing?.id) {
        await adminApi.updateSeckillCampaign(editing.id, payload);
      } else {
        await adminApi.createSeckillCampaign(payload);
      }
      if (!mountedRef.current) return;
      message.success(t('pages.adminSeckill.saved'));
      closeEditor();
      if (mountedRef.current) await loadData();
    } catch (requestError) {
      if (!mountedRef.current) return;
      if (!isValidationError(requestError)) {
        message.error(getApiErrorMessage(requestError, t('pages.adminSeckill.saveFailed'), language));
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  const updateStatus = async (campaign: SeckillCampaign, status: CampaignFormValues['status']) => {
    if (!mountedRef.current || !campaign.id || savingRef.current || statusUpdatingRef.current) return;
    if (deletingRef.current) return;
    if (!canUpdateSeckillStatus) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    statusUpdatingRef.current = true;
    setStatusUpdatingId(campaign.id);
    try {
      await adminApi.updateSeckillStatus(campaign.id, status);
      if (!mountedRef.current) return;
      message.success(t('pages.adminSeckill.statusUpdated'));
      if (mountedRef.current) await loadData();
    } catch (requestError) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(requestError, t('pages.adminSeckill.statusFailed'), language));
    } finally {
      statusUpdatingRef.current = false;
      if (mountedRef.current) setStatusUpdatingId(null);
    }
  };

  const deleteCampaign = async (campaign: SeckillCampaign) => {
    if (!mountedRef.current || !campaign.id || savingRef.current || statusUpdatingRef.current || deletingRef.current) return;
    if (!canWriteSeckill) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (campaign.status !== 'DRAFT' || campaign.items.some((item) => Number(item.sold || 0) > 0)) {
      return;
    }
    deletingRef.current = true;
    setDeletingId(campaign.id);
    try {
      await adminApi.deleteSeckillCampaign(campaign.id);
      if (!mountedRef.current) return;
      message.success(t('messages.deleteSuccess'));
      if (mountedRef.current) await loadData();
    } catch (requestError) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(requestError, t('messages.deleteFailed'), language));
    } finally {
      deletingRef.current = false;
      if (mountedRef.current) setDeletingId(null);
    }
  };

  const formatWindow = (value?: string) => formatSafeDateTime(value, dateLocale, '-');
  const actionLabel = (action: string, campaign: SeckillCampaign) => `${action}: ${campaign.title}`;

  return (
    <div className="admin-seckill">
      <section className="admin-seckill__hero">
        <div>
          <Text className="admin-seckill__eyebrow"><ThunderboltOutlined /> {t('pages.adminSeckill.eyebrow')}</Text>
          <Title level={2}>{t('pages.adminSeckill.title')}</Title>
          <Text type="secondary">{t('pages.adminSeckill.description')}</Text>
        </div>
        <ShopSpace wrap>
          <ShopButton
            icon={<ShopIcon path={SI.reload} />}
            loading={loading}
            onClick={() => { void loadData(); }}
            aria-label={t('common.refresh')}
          >
            {t('common.refresh')}
          </ShopButton>
          <ShopButton
            type="primary"
            icon={<ShopIcon path={SI.plus}  />}
            disabled={!canWriteSeckill}
            onClick={() => openEditor()}
            aria-label={t('pages.adminSeckill.add')}
            title={canWriteSeckill ? t('pages.adminSeckill.add') : t('adminLayout.noPermission')}
          >
            {t('pages.adminSeckill.add')}
          </ShopButton>
        </ShopSpace>
      </section>

      <section className="admin-seckill__stats" aria-label={t('pages.adminSeckill.statsLabel')}>
        <div><ShopIcon path={SI.fire} /><strong>{liveCount}</strong><span>{t('pages.adminSeckill.live')}</span></div>
        <div><ShopIcon path={SI.clock}  /><strong>{scheduledCount}</strong><span>{t('pages.adminSeckill.scheduled')}</span></div>
        <div><ThunderboltOutlined /><strong>{soldUnits}</strong><span>{t('pages.adminSeckill.soldUnits')}</span></div>
        <div><ShopIcon path={SI.checkCircle} /><strong>{remainingUnits}</strong><span>{t('pages.adminSeckill.remainingStock')}</span></div>
      </section>

      <section className="admin-seckill__toolbar" aria-label={t('common.search')}>
        <ShopInput
          allowClear
          prefix={<ShopIcon path={SI.search}  />}
          className="admin-seckill__search"
          value={searchKeyword}
          placeholder={t('pages.adminSeckill.searchPlaceholder')}
          aria-label={t('pages.adminSeckill.searchPlaceholder')}
          onChange={(event) => setSearchKeyword(event.target.value)}
        />
        <div className="admin-seckill__filters" role="group" aria-label={t('common.status')}>
          {([
            ['ALL', t('common.all')],
            ['ONGOING', t('pages.adminSeckill.ongoing')],
            ['UPCOMING', t('pages.adminSeckill.upcoming')],
            ['PAUSED', t('pages.adminSeckill.paused')],
            ['DRAFT', t('pages.adminSeckill.draft')],
            ['ENDED', t('pages.adminSeckill.ended')],
          ] as Array<[SeckillStateFilter, string]>).map(([key, label]) => (
            <ShopButton
              key={key}
              size="small"
              type={stateFilter === key ? 'primary' : 'default'}
              aria-pressed={stateFilter === key}
              onClick={() => setStateFilter(key)}
            >
              {`${label} (${stateCounts[key]})`}
            </ShopButton>
          ))}
        </div>
      </section>

      {permissionsError ? (
        <ShopAlert
          type="warning"
          showIcon
          message={t('common.permissionsLoadWarning')}
          description={permissionsError}
          action={(
            <ShopButton size="small" onClick={() => { void reloadPermissions(); }}>
              {t('common.retryPermissions')}
            </ShopButton>
          )}
        />
      ) : null}
      {error && campaigns.length > 0 ? <ShopAlert type="warning" showIcon message={error} action={<ShopButton size="small" onClick={() => { void loadData(); }}>{t('common.retry')}</ShopButton>} /> : null}
      {loading ? (
        <div className="admin-seckill__loading" role="status" aria-live="polite" aria-busy="true" aria-label={t('common.loading')}>
          <ShopSpin size="large" tip={t('common.loading')} />
        </div>
      ) : error && campaigns.length === 0 ? (
        <PageError
          title={t('pages.adminSeckill.loadErrorTitle')}
          description={error}
          retryLabel={t('common.retry')}
          onRetry={() => { void loadData(); }}
        />
      ) : campaigns.length === 0 ? (
        <ShopCard className="admin-seckill__empty">
          <ThunderboltOutlined />
          <Title level={4}>{t('pages.adminSeckill.emptyTitle')}</Title>
          <Text type="secondary">{t('pages.adminSeckill.emptyText')}</Text>
          {canWriteSeckill ? (
            <ShopButton type="primary" icon={<ShopIcon path={SI.plus}  />} onClick={() => openEditor()}>
              {t('pages.adminSeckill.add')}
            </ShopButton>
          ) : null}
        </ShopCard>
      ) : visibleCampaigns.length === 0 && hasActiveFilter ? (
        <ShopCard className="admin-seckill__empty">
          <ShopIcon path={SI.search}  />
          <Title level={4}>{t('pages.adminSeckill.noMatchingTitle')}</Title>
          <Text type="secondary">{t('pages.adminSeckill.noMatchingText')}</Text>
          <ShopButton
            onClick={() => {
              setSearchKeyword('');
              setStateFilter('ALL');
            }}
          >
            {t('common.reset')}
          </ShopButton>
        </ShopCard>
      ) : (
        <div className="admin-seckill__list">
          {visibleCampaigns.map((campaign) => {
            const pauseActionLabel = actionLabel(t('pages.adminSeckill.pause'), campaign);
            const publishActionLabel = actionLabel(t('pages.adminSeckill.publish'), campaign);
            const editActionLabel = actionLabel(t('common.edit'), campaign);
            const deleteActionLabel = actionLabel(t('common.delete'), campaign);
            const canDeleteDraft = campaign.status === 'DRAFT' && !campaign.items.some((item) => Number(item.sold || 0) > 0);
            return (
              <ShopCard key={campaign.id} className="admin-seckill__campaign">
                <div className="admin-seckill__campaignHeader">
                  <div>
                    <ShopTag color={statusColor(campaign)} icon={campaign.state === 'ONGOING' ? <ShopIcon path={SI.fire} /> : <ShopIcon path={SI.clock}  />}>{statusLabel(campaign)}</ShopTag>
                    <Title level={4}>{campaign.title}</Title>
                    {campaign.subtitle ? <Text type="secondary">{campaign.subtitle}</Text> : null}
                  </div>
                  <div className="admin-seckill__window">
                    <span>{t('pages.adminSeckill.startAt')}</span><strong>{formatWindow(campaign.startAt)}</strong>
                    <span>{t('pages.adminSeckill.endAt')}</span><strong>{formatWindow(campaign.endAt)}</strong>
                  </div>
                </div>
                <div className="admin-seckill__items">
                  {campaign.items.map((item) => {
                    const soldPercent = item.quota > 0 ? Math.min(100, Math.round((item.sold / item.quota) * 100)) : 0;
                    const itemProductName = item.productName || `${t('pages.adminSeckill.product')} #${item.productId}`;
                    return (
                      <article className="admin-seckill__item" key={item.id}>
                        <div className="admin-seckill__itemMedia">
                          {item.imageUrl ? (
                            <img
                              src={resolveProductImage(item.imageUrl)}
                              alt={itemProductName}
                              width={72}
                              height={72}
                              loading="lazy"
                              decoding="async"
                              onError={(event) => {
                                if (event.currentTarget.src !== productImageFallback) {
                                  event.currentTarget.src = productImageFallback;
                                }
                              }}
                            />
                          ) : <ThunderboltOutlined />}
                        </div>
                        <div className="admin-seckill__itemBody">
                          <strong>{itemProductName}</strong>
                          <span className="admin-seckill__price commerce-money">
                            {formatMoney(item.seckillPrice)}{' '}
                            {item.originalPrice ? <del className="commerce-money">{formatMoney(item.originalPrice)}</del> : null}
                          </span>
                          <div className="admin-seckill__progress"><span style={{ width: `${soldPercent}%` }} /></div>
                          <span className="admin-seckill__itemMeta">{t('pages.adminSeckill.soldAndQuota', { sold: item.sold, quota: item.quota })} · {t('pages.adminSeckill.perUser', { count: item.limitPerUser })}</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
                <ShopSpace className="admin-seckill__actions" wrap>
                  <ShopButton
                    size="small"
                    icon={<EditOutlined />}
                    disabled={!canWriteSeckill || statusUpdatingId !== null || deletingId !== null}
                    onClick={() => openEditor(campaign)}
                    aria-label={editActionLabel}
                    title={canWriteSeckill ? editActionLabel : t('adminLayout.noPermission')}
                  >
                    {t('common.edit')}
                  </ShopButton>
                  {campaign.status === 'PUBLISHED' ? (
                    <ShopPopconfirm
                      rootClassName="shop-mobile-popup-layer"
                      title={t('pages.adminSeckill.pauseConfirm')}
                      description={campaign.title}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      disabled={!canUpdateSeckillStatus || statusUpdatingId !== null || deletingId !== null}
                      okButtonProps={{
                        danger: true,
                        disabled: !canUpdateSeckillStatus || statusUpdatingId !== null || deletingId !== null,
                        'aria-label': pauseActionLabel,
                        title: pauseActionLabel,
                      }}
                      cancelButtonProps={{
                        'aria-label': `${t('common.cancel')}: ${pauseActionLabel}`,
                        title: `${t('common.cancel')}: ${pauseActionLabel}`,
                      }}
                      onConfirm={() => updateStatus(campaign, 'PAUSED')}
                    >
                      <ShopButton
                        size="small"
                        danger
                        loading={statusUpdatingId === campaign.id}
                        disabled={!canUpdateSeckillStatus || statusUpdatingId !== null || deletingId !== null}
                        aria-label={pauseActionLabel}
                        title={canUpdateSeckillStatus ? pauseActionLabel : t('adminLayout.noPermission')}
                      >
                        {t('pages.adminSeckill.pause')}
                      </ShopButton>
                    </ShopPopconfirm>
                  ) : (
                    <ShopPopconfirm
                      rootClassName="shop-mobile-popup-layer"
                      title={t('pages.adminSeckill.publishConfirm')}
                      description={campaign.title}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      disabled={!canUpdateSeckillStatus || statusUpdatingId !== null || deletingId !== null}
                      okButtonProps={{
                        disabled: !canUpdateSeckillStatus || statusUpdatingId !== null || deletingId !== null,
                        'aria-label': publishActionLabel,
                        title: publishActionLabel,
                      }}
                      cancelButtonProps={{
                        'aria-label': `${t('common.cancel')}: ${publishActionLabel}`,
                        title: `${t('common.cancel')}: ${publishActionLabel}`,
                      }}
                      onConfirm={() => updateStatus(campaign, 'PUBLISHED')}
                    >
                      <ShopButton
                        type="primary"
                        size="small"
                        loading={statusUpdatingId === campaign.id}
                        disabled={!canUpdateSeckillStatus || statusUpdatingId !== null || deletingId !== null}
                        aria-label={publishActionLabel}
                        title={canUpdateSeckillStatus ? publishActionLabel : t('adminLayout.noPermission')}
                      >
                        {t('pages.adminSeckill.publish')}
                      </ShopButton>
                    </ShopPopconfirm>
                  )}
                  {canDeleteDraft ? (
                    <ShopPopconfirm
                      rootClassName="shop-mobile-popup-layer"
                      title={`${t('common.delete')}?`}
                      description={campaign.title}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      disabled={!canWriteSeckill || statusUpdatingId !== null || deletingId !== null}
                      okButtonProps={{
                        danger: true,
                        disabled: !canWriteSeckill || statusUpdatingId !== null || deletingId !== null,
                        'aria-label': deleteActionLabel,
                        title: deleteActionLabel,
                      }}
                      cancelButtonProps={{
                        'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`,
                        title: `${t('common.cancel')}: ${deleteActionLabel}`,
                      }}
                      onConfirm={() => deleteCampaign(campaign)}
                    >
                      <ShopButton
                        size="small"
                        danger
                        icon={<DeleteOutlined />}
                        loading={deletingId === campaign.id}
                        disabled={!canWriteSeckill || statusUpdatingId !== null || deletingId !== null}
                        aria-label={deleteActionLabel}
                        title={canWriteSeckill ? deleteActionLabel : t('adminLayout.noPermission')}
                      >
                        {t('common.delete')}
                      </ShopButton>
                    </ShopPopconfirm>
                  ) : null}
                </ShopSpace>
              </ShopCard>
            );
          })}
        </div>
      )}

      <ShopModal
        open={modalOpen}
        onClose={closeEditor}
        title={editing ? t('pages.adminSeckill.editTitle') : t('pages.adminSeckill.addTitle')}
        closeLabel={t('pages.adminSeckill.closeModal')}
        onOk={() => { void handleSave(); }}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        confirmLoading={saving}
        width={780}
        className="profile-mobile-safe-modal admin-seckill__editor"
        rootClassName="admin-seckill__modal"
        okButtonProps={{ 'aria-label': t('common.save'), title: t('common.save') }}
        cancelButtonProps={{ 'aria-label': t('common.cancel'), title: t('common.cancel') }}
      >
        <Form form={form} layout="vertical">
          <div className="admin-seckill__formGrid">
            <Form.Item name="title" label={t('pages.adminSeckill.titleField')} rules={[{ required: true, message: t('pages.adminSeckill.titleRequired') }, { max: 160, message: t('pages.adminSeckill.titleTooLong') }]}>
              <ShopInput maxLength={160} showCount aria-label={t('pages.adminSeckill.titleField')} />
            </Form.Item>
            <Form.Item
              name="status"
              label={t('common.status')}
              rules={[{ required: true }]}
              extra={!canUpdateSeckillStatus ? t('pages.adminSeckill.statusPermissionHint') : undefined}
            >
              <ShopSelect
                options={[
                  {
                    value: 'DRAFT',
                    label: t('pages.adminSeckill.draft'),
                    disabled: !canUpdateSeckillStatus && Boolean(editing?.status && editing.status !== 'DRAFT'),
                  },
                  {
                    value: 'PUBLISHED',
                    label: t('pages.adminSeckill.published'),
                    disabled: !canUpdateSeckillStatus && editing?.status !== 'PUBLISHED',
                  },
                  {
                    value: 'PAUSED',
                    label: t('pages.adminSeckill.paused'),
                    disabled: !canUpdateSeckillStatus && editing?.status !== 'PAUSED',
                  },
                ]}
                popupClassName="shop-mobile-popup-layer"
                ariaLabel={t('common.status')}
              />
            </Form.Item>
          </div>
          <Form.Item name="subtitle" label={t('pages.adminSeckill.subtitle')}>
            <ShopTextArea rows={2} maxLength={500} showCount aria-label={t('pages.adminSeckill.subtitle')} />
          </Form.Item>
          <Form.Item name="bannerUrl" label={t('pages.adminSeckill.bannerUrl')}>
            <ShopInput maxLength={2000} aria-label={t('pages.adminSeckill.bannerUrl')} />
          </Form.Item>
          <div className="admin-seckill__formGrid">
            <Form.Item name="startAt" label={t('pages.adminSeckill.startAt')} rules={[{ required: true, message: t('pages.adminSeckill.startRequired') }]}>
              <ShopDatePicker showTime ariaLabel={t('pages.adminSeckill.startAt')} />
            </Form.Item>
            <Form.Item
              name="endAt"
              label={t('pages.adminSeckill.endAt')}
              dependencies={['startAt']}
              rules={[
                { required: true, message: t('pages.adminSeckill.endRequired') },
                ({ getFieldValue }) => ({
                  validator(_, value?: Dayjs | null) {
                    const startAt = getFieldValue('startAt') as Dayjs | null | undefined;
                    if (!value || !startAt || !value.isValid() || !startAt.isValid() || value.isAfter(startAt)) {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error(t('pages.adminSeckill.endAfterStart')));
                  },
                }),
              ]}
            >
              <ShopDatePicker showTime ariaLabel={t('pages.adminSeckill.endAt')} />
            </Form.Item>
          </div>

          <div className="admin-seckill__itemsHeader">
            <div>
              <strong>{t('pages.adminSeckill.items')}</strong>
              <Text type="secondary">{t('pages.adminSeckill.itemsHint')}</Text>
              <span className="admin-ops-mxn-hint">{t('pages.adminSeckill.baseMxnInputHint')}</span>
            </div>
            <ShopButton size="small" icon={<ShopIcon path={SI.plus}  />} onClick={() => setItems((current) => [...current, emptyItem()])}>{t('pages.adminSeckill.addItem')}</ShopButton>
          </div>
          <ShopInput
            allowClear
            prefix={<ShopIcon path={SI.search}  />}
            value={productSearchKeyword}
            onChange={(event) => handleProductSearchChange(event.target.value)}
            placeholder={t('common.search')}
            aria-label={`${t('pages.adminSeckill.chooseProduct')}: ${t('common.search')}`}
            title={`${t('pages.adminSeckill.chooseProduct')}: ${t('common.search')}`}
          />
          {productsLoading ? <ShopSpin tip={t('pages.adminSeckill.loadingProducts')} /> : null}
          <div className="admin-seckill__draftItems">
            {items.map((item, index) => {
              const product = productById.get(item.productId);
              return (
                <div className="admin-seckill__draftItem" key={item.id}>
                  <ShopSelect
                    value={item.productId ? String(item.productId) : undefined}
                    options={productOptions}
                    onChange={(value) => updateItem(index, { productId: Number(value) || 0 })}
                    showSearch
                    searchPlaceholder={t('common.search')}
                    popupClassName="shop-mobile-popup-layer"
                    loading={productsLoading}
                    placeholder={t('pages.adminSeckill.chooseProduct')}
                    ariaLabel={t('pages.adminSeckill.chooseProduct')}
                  />
                  <div className="admin-seckill__draftNumbers">
                    <label>{`${t('pages.adminSeckill.price')} (${BASE_CURRENCY})`}<ShopInputNumber prefix={BASE_CURRENCY} value={item.seckillPrice} min={0.01} precision={2} onChange={(value) => updateItem(index, { seckillPrice: value || 0 })} aria-label={t('pages.adminSeckill.price')} /></label>
                    <label>{t('pages.adminSeckill.quota')}<ShopInputNumber value={item.quota} min={1} precision={0} onChange={(value) => updateItem(index, { quota: value || 0 })} aria-label={t('pages.adminSeckill.quota')} /></label>
                    <label>{t('pages.adminSeckill.limit')}<ShopInputNumber value={item.limitPerUser} min={1} precision={0} onChange={(value) => updateItem(index, { limitPerUser: value || 0 })} aria-label={t('pages.adminSeckill.limit')} /></label>
                  </div>
                  <div className="admin-seckill__draftItemFooter">
                    <Text type="secondary">{product ? `${product.name} · ${formatBaseMxn(product.price)} (${formatMoney(product.price)}) · ${t('pages.adminSeckill.stock')}: ${product.stock}` : t('pages.adminSeckill.productRequired')}</Text>
                    <ShopButton type="text" danger disabled={items.length <= 1} onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={t('pages.adminSeckill.removeItem')} title={t('pages.adminSeckill.removeItem')}>{t('pages.adminSeckill.removeItem')}</ShopButton>
                  </div>
                </div>
              );
            })}
          </div>
        </Form>
      </ShopModal>
    </div>
  );
};

export default SeckillManagement;
