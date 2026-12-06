import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useNavigate, useSearchParams } from 'react-router-dom';
import { Form, Table } from 'antd';
import { DatabaseOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { adminApi } from '../api/admin';
import { createApiAbortController } from '../api';
import type {
  AdminInventoryLedgerEntry,
  InventoryStockLedgerEntry,
  InventoryVelocityForecastItem,
  InventoryVelocityForecastSummary,
  InventoryVelocityRiskTier,
  Product,
} from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { useMarket } from '../hooks/useMarket';
import { useDebounce } from '../hooks/useDebounce';
import PageError from '../components/PageError';
import { downloadBlob } from '../utils/adminDownload';
import { isFormValidationError, resolveDateLocale } from '../utils/adminPageHelpers';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import { PRODUCTS_WRITE_PERMISSION } from '../utils/roles';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopCard from '../components/ShopCard';
import ShopConfirm from '../components/ShopConfirm';
import ShopInput from '../components/ShopInput';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopProgress from '../components/ShopProgress';
import ShopRangePicker, { type ShopRangeValue } from '../components/ShopRangePicker';
import ShopSegmented from '../components/ShopSegmented';
import ShopSelect from '../components/ShopSelect';
import ShopSpace from '../components/ShopSpace';
import ShopTabs from '../components/ShopTabs';
import ShopTag from '../components/ShopTag';
import ShopTypography from '../components/ShopTypography';
import message from '../components/ShopMessage';
import {
  EMPTY_INVENTORY_HEALTH,
  LOW_STOCK_THRESHOLD,
  MAX_BATCH_STOCK_AMOUNT,
  MAX_BATCH_STOCK_ITEMS,
  getStockLevel,
  normalizeBatchProductIds,
  normalizeInventorySummary,
  resolveAdjustedStock,
  toBatchStockApiMode,
} from './inventoryManagementHelpers';
import type { InventoryHealth, StockAdjustMode, StockLevel } from './inventoryManagementHelpers';
import './InventoryManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;

const INVENTORY_PAGE_SIZE = 20;
const STOCK_LEDGER_PAGE_SIZE = 15;
const GLOBAL_LEDGER_PAGE_SIZE = 20;
const FORECAST_PAGE_SIZE = 20;
const FORECAST_WINDOW_OPTIONS = [7, 14, 30, 60, 90] as const;
const FORECAST_COVER_OPTIONS = [14, 30, 45, 60] as const;
const FORECAST_RISK_COLORS: Record<string, string> = {
  OUT_OF_STOCK: 'red',
  CRITICAL: 'volcano',
  LOW: 'orange',
  HEALTHY: 'green',
  OVERSTOCK: 'blue',
};
const EMPTY_FORECAST_SUMMARY: InventoryVelocityForecastSummary = {
  outOfStockCount: 0,
  criticalCount: 0,
  lowCount: 0,
  healthyCount: 0,
  overstockCount: 0,
  totalRecommendedUnits: 0,
  totalRecommendedCostEstimate: 0,
};
const GLOBAL_LEDGER_EVENT_OPTIONS = [
  'ORDER_RESERVE',
  'ORDER_RESTORE',
  'RETURN_RESTOCK',
  'SECKILL',
  'ADMIN_EDIT',
  'IMPORT',
] as const;
const STOCK_LEDGER_EVENT_KEYS = new Set([
  'CHECKOUT',
  'ORDER_RESERVE',
  'ORDER_RESTOCK',
  'CANCEL',
  'RETURN',
  'REFUND',
  'SECKILL',
  'ADMIN_EDIT',
  'BATCH_ADJUST',
  'IMPORT',
]);
const STOCK_LEVEL_COLORS: Record<StockLevel, string> = {
  out: 'red',
  critical: 'volcano',
  low: 'orange',
  healthy: 'green',
};

const normalizeStockValue = (stock?: number | null) => Math.max(0, Math.trunc(Number(stock ?? 0) || 0));

type StockAdjustFormValues = {
  mode: StockAdjustMode;
  amount: number;
};

const parsePositiveProductId = (raw: string): number | undefined => {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const numeric = Number(trimmed);
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : undefined;
};

const inventoryTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

const STOCK_LEVEL_FILTER_VALUES = new Set<StockLevel>(['out', 'critical', 'low', 'healthy']);

const parseInitialLevelFilter = (raw?: string | null): StockLevel | 'all' => {
  const normalized = String(raw || '').trim().toLowerCase() as StockLevel;
  return STOCK_LEVEL_FILTER_VALUES.has(normalized) ? normalized : 'all';
};

const parseInitialKeyword = (params: URLSearchParams): string =>
  (params.get('keyword') || params.get('search') || '').trim();

const InventoryManagement: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();
  const [products, setProducts] = useState<Product[]>([]);
  const [health, setHealth] = useState<InventoryHealth>(EMPTY_INVENTORY_HEALTH);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INVENTORY_PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [snapshotLoaded, setSnapshotLoaded] = useState(false);
  const [keyword, setKeyword] = useState(() => parseInitialKeyword(searchParams));
  const [categoryId, setCategoryId] = useState<number | undefined>();
  const [levelFilter, setLevelFilter] = useState<StockLevel | 'all'>(() => parseInitialLevelFilter(searchParams.get('level')));
  const [categories, setCategories] = useState<Array<{ value: string; label: string }>>([]);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);
  const [ledgerTarget, setLedgerTarget] = useState<Product | null>(null);
  const [ledgerItems, setLedgerItems] = useState<InventoryStockLedgerEntry[]>([]);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'levels' | 'ledger' | 'forecast'>('levels');
  const [globalLedgerItems, setGlobalLedgerItems] = useState<AdminInventoryLedgerEntry[]>([]);
  const [globalLedgerPage, setGlobalLedgerPage] = useState(1);
  const [globalLedgerTotal, setGlobalLedgerTotal] = useState(0);
  const [globalLedgerLoading, setGlobalLedgerLoading] = useState(false);
  const [globalLedgerError, setGlobalLedgerError] = useState<string | null>(null);
  const [ledgerEventType, setLedgerEventType] = useState<string>('ALL');
  const [ledgerProductIdInput, setLedgerProductIdInput] = useState<string>('');
  const [immediateLedgerProductId, setImmediateLedgerProductId] = useState<string | null>(null);
  const [ledgerDateRange, setLedgerDateRange] = useState<ShopRangeValue>(null);
  const [exportingGlobalLedger, setExportingGlobalLedger] = useState(false);
  const [forecastItems, setForecastItems] = useState<InventoryVelocityForecastItem[]>([]);
  const [forecastSummary, setForecastSummary] = useState<InventoryVelocityForecastSummary>(EMPTY_FORECAST_SUMMARY);
  const [forecastWindowDays, setForecastWindowDays] = useState<number>(30);
  const [forecastCoverDays, setForecastCoverDays] = useState<number>(30);
  const [forecastRiskTier, setForecastRiskTier] = useState<InventoryVelocityRiskTier | 'ALL'>('ALL');
  const [forecastPage, setForecastPage] = useState(1);
  const [forecastTotal, setForecastTotal] = useState(0);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const [exportingForecast, setExportingForecast] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [zeroStockConfirmOpen, setZeroStockConfirmOpen] = useState(false);
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchPending, setBatchPending] = useState(false);
  const [exporting, setExporting] = useState(false);
  const {
    error: permissionsError,
    hasPermission,
    reloadPermissions,
  } = useAdminPermissions();
  const [form] = Form.useForm<StockAdjustFormValues>();
  const [batchForm] = Form.useForm<StockAdjustFormValues>();
  const inventoryRequestSeqRef = useRef(0);
  const inventoryAbortRef = useRef<AbortController | null>(null);
  const ledgerFetchSeqRef = useRef(0);
  const ledgerAbortRef = useRef<AbortController | null>(null);
  const globalLedgerSeqRef = useRef(0);
  const globalLedgerAbortRef = useRef<AbortController | null>(null);
  const globalLedgerExportLockRef = useRef(false);
  const forecastSeqRef = useRef(0);
  const forecastAbortRef = useRef<AbortController | null>(null);
  const forecastExportLockRef = useRef(false);
  const lastUrlFiltersRef = useRef({
    keyword: parseInitialKeyword(searchParams),
    level: parseInitialLevelFilter(searchParams.get('level')),
  });
  const mountedRef = useRef(true);
  const adjustRef = useRef(false);
  const batchAdjustRef = useRef(false);
  const exportRef = useRef(false);
  const [adjustPending, setAdjustPending] = useState(false);
  const adjustMode = Form.useWatch('mode', form);
  const adjustAmount = Form.useWatch('amount', form);
  const batchMode = Form.useWatch('mode', batchForm);
  const batchAmount = Form.useWatch('amount', batchForm);
  const debouncedKeyword = useDebounce(keyword);
  const debouncedLedgerProductId = useDebounce(ledgerProductIdInput.trim());
  const effectiveLedgerProductIdInput = immediateLedgerProductId !== null
    ? immediateLedgerProductId
    : debouncedLedgerProductId;
  const parsedLedgerProductId = useMemo(
    () => parsePositiveProductId(effectiveLedgerProductIdInput),
    [effectiveLedgerProductIdInput],
  );
  const ledgerStartAt = useMemo(
    () => (ledgerDateRange?.[0]?.isValid() ? ledgerDateRange[0].startOf('day').toISOString() : undefined),
    [ledgerDateRange],
  );
  const ledgerEndAt = useMemo(
    () => (ledgerDateRange?.[1]?.isValid() ? ledgerDateRange[1].endOf('day').toISOString() : undefined),
    [ledgerDateRange],
  );

  const canAdjustStock = hasPermission(PRODUCTS_WRITE_PERMISSION);
  const actionsDisabled = loading || Boolean(loadError) || !snapshotLoaded || adjustPending;
  const batchActionsDisabled = actionsDisabled || batchPending;
  const actionUnavailableMessage = loadError || (loading ? t('common.loading') : t('pages.inventoryAdmin.fetchFailed'));

  const pageLabel = t('pages.inventoryAdmin.title');
  const searchInputLabel = `${t('common.search')}: ${pageLabel}`;
  const categoryFilterLabel = `${t('pages.inventoryAdmin.category')}: ${pageLabel}`;
  const levelFilterLabel = `${t('pages.inventoryAdmin.stockLevel')}: ${pageLabel}`;
  const refreshActionLabel = `${t('common.refresh')}: ${pageLabel}`;

  const fetchInventory = useCallback(async () => {
    const requestSeq = inventoryRequestSeqRef.current + 1;
    inventoryRequestSeqRef.current = requestSeq;
    inventoryAbortRef.current?.abort();
    const abortController = createApiAbortController();
    inventoryAbortRef.current = abortController;
    setLoading(true);
    try {
      const [productsResult, summaryResult] = await Promise.allSettled([
        adminApi.getProducts({
          keyword: debouncedKeyword || undefined,
          categoryId,
          level: levelFilter === 'all' ? undefined : levelFilter,
          page: Math.max(0, page - 1),
          size: pageSize,
          sort: 'lowstock',
        }, { signal: abortController.signal }),
        adminApi.getInventorySummary({ signal: abortController.signal }),
      ]);
      if (!mountedRef.current || abortController.signal.aborted || inventoryRequestSeqRef.current !== requestSeq) return;
      if (productsResult.status === 'rejected' && summaryResult.status === 'rejected') {
        throw productsResult.reason || summaryResult.reason || new Error('Inventory requests failed');
      }
      if (productsResult.status === 'rejected') {
        reportNonBlockingError('Inventory.fetchProducts', productsResult.reason);
        throw productsResult.reason;
      }
      setProducts(productsResult.value.data.items);
      setTotal(productsResult.value.data.total);
      if (summaryResult.status === 'fulfilled') {
        setHealth(normalizeInventorySummary(summaryResult.value.data));
        setLoadError(null);
      } else {
        reportNonBlockingError('Inventory.fetchSummary', summaryResult.reason);
        setLoadError(getApiErrorMessage(summaryResult.reason, t('pages.inventoryAdmin.fetchFailed'), language));
      }
      setSnapshotLoaded(true);
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || inventoryRequestSeqRef.current !== requestSeq) return;
      setLoadError(getApiErrorMessage(error, t('pages.inventoryAdmin.fetchFailed'), language));
    } finally {
      if (inventoryAbortRef.current === abortController) inventoryAbortRef.current = null;
      if (mountedRef.current && inventoryRequestSeqRef.current === requestSeq) setLoading(false);
    }
  }, [categoryId, debouncedKeyword, language, levelFilter, page, pageSize, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      inventoryRequestSeqRef.current += 1;
      inventoryAbortRef.current?.abort();
      inventoryAbortRef.current = null;
      ledgerFetchSeqRef.current += 1;
      ledgerAbortRef.current?.abort();
      ledgerAbortRef.current = null;
      globalLedgerSeqRef.current += 1;
      globalLedgerAbortRef.current?.abort();
      globalLedgerAbortRef.current = null;
      globalLedgerExportLockRef.current = false;
      forecastSeqRef.current += 1;
      forecastAbortRef.current?.abort();
      forecastAbortRef.current = null;
      forecastExportLockRef.current = false;
      adjustRef.current = false;
      batchAdjustRef.current = false;
      exportRef.current = false;
    };
  }, []);

  useEffect(() => {
    const nextKeyword = parseInitialKeyword(searchParams);
    const nextLevel = parseInitialLevelFilter(searchParams.get('level'));
    let changed = false;
    if (nextKeyword !== lastUrlFiltersRef.current.keyword) {
      lastUrlFiltersRef.current.keyword = nextKeyword;
      setKeyword(nextKeyword);
      changed = true;
    }
    if (nextLevel !== lastUrlFiltersRef.current.level) {
      lastUrlFiltersRef.current.level = nextLevel;
      setLevelFilter(nextLevel);
      changed = true;
    }
    if (changed) {
      setPage(1);
    }
  }, [searchParams]);

  useEffect(() => {
    setSelectedRowKeys([]);
  }, [categoryId, debouncedKeyword, levelFilter, page, pageSize]);

  useEffect(() => {
    void fetchInventory();
  }, [fetchInventory]);

  useEffect(() => {
    let disposed = false;
    const abortController = createApiAbortController();
    adminApi.getProductCategories({ signal: abortController.signal })
      .then((response) => {
        if (disposed || abortController.signal.aborted) return;
        const nextCategories: Array<{ value: string; label: string }> = [];
        for (const category of response.data) {
          nextCategories.push({
            value: String(category.id),
            label: String(category.name || '').trim() || `#${category.id}`,
          });
        }
        setCategories(nextCategories);
      })
      .catch(() => {
        if (disposed || abortController.signal.aborted) return;
        setCategories([]);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, []);

  const stockLevelLabels = useMemo<Record<StockLevel, string>>(() => ({
    out: t('pages.inventoryAdmin.outOfStock'),
    critical: t('pages.inventoryAdmin.critical'),
    low: t('pages.inventoryAdmin.low'),
    healthy: t('pages.inventoryAdmin.healthy'),
  }), [t]);

  const productLabel = useCallback((product?: Product | null) => {
    const name = String(product?.name || '').trim();
    if (name) return name;
    return product?.id ? `${t('pages.inventoryAdmin.product')} #${product.id}` : t('pages.inventoryAdmin.product');
  }, [t]);

  const openAdjustModal = (product: Product, preset?: { mode?: StockAdjustMode; amount?: number }) => {
    if (!canAdjustStock) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (actionsDisabled) {
      message.warning(actionUnavailableMessage);
      return;
    }
    setAdjustTarget(product);
    form.resetFields();
    form.setFieldsValue({
      mode: preset?.mode ?? 'set',
      amount: preset?.amount !== undefined ? normalizeStockValue(preset.amount) : normalizeStockValue(product.stock),
    });
  };

  const closeAdjustModal = () => {
    if (saving || adjustRef.current) return;
    setAdjustTarget(null);
    form.resetFields();
  };

  const loadStockLedger = useCallback(async (productId: number, nextPage = 1) => {
    const requestSeq = ledgerFetchSeqRef.current + 1;
    ledgerFetchSeqRef.current = requestSeq;
    ledgerAbortRef.current?.abort();
    const abortController = createApiAbortController();
    ledgerAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && ledgerFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;

    setLedgerLoading(true);
    setLedgerError(null);
    try {
      const response = await adminApi.getProductStockLedger(
        productId,
        { page: Math.max(0, nextPage - 1), size: STOCK_LEDGER_PAGE_SIZE },
        { signal: abortController.signal },
      );
      if (!isCurrentRequest()) return;
      setLedgerItems(Array.isArray(response.data?.items) ? response.data.items : []);
      setLedgerPage(nextPage);
      setLedgerTotal(Number(response.data?.total || 0));
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.inventoryAdmin.fetchFailed'), language);
      setLedgerError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (ledgerAbortRef.current === abortController) {
        ledgerAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLedgerLoading(false);
      }
    }
  }, [language, t]);

  const openLedgerModal = (product: Product) => {
    setLedgerTarget(product);
    setLedgerItems([]);
    setLedgerPage(1);
    setLedgerTotal(0);
    setLedgerError(null);
    void loadStockLedger(product.id, 1);
  };

  const closeLedgerModal = () => {
    ledgerFetchSeqRef.current += 1;
    ledgerAbortRef.current?.abort();
    ledgerAbortRef.current = null;
    setLedgerTarget(null);
    setLedgerItems([]);
    setLedgerPage(1);
    setLedgerTotal(0);
    setLedgerError(null);
    setLedgerLoading(false);
  };

  const formatStockLedgerEventLabel = useCallback((eventType?: string) => {
    const normalized = String(eventType || '').trim().toUpperCase();
    if (STOCK_LEDGER_EVENT_KEYS.has(normalized)) {
      return t(`pages.inventoryAdmin.stockLedgerEventLabels.${normalized}`);
    }
    if (normalized === 'ORDER_RESTORE') {
      return t('pages.inventoryAdmin.stockLedgerEventLabels.ORDER_RESTOCK');
    }
    if (normalized === 'RETURN_RESTOCK') {
      return t('pages.inventoryAdmin.stockLedgerEventLabels.RETURN');
    }
    return normalized || '-';
  }, [t]);

  const fetchGlobalLedger = useCallback(async (
    targetPage = globalLedgerPage,
    overrideProductId?: number | null,
  ) => {
    const requestSeq = globalLedgerSeqRef.current + 1;
    globalLedgerSeqRef.current = requestSeq;
    globalLedgerAbortRef.current?.abort();
    const abortController = createApiAbortController();
    globalLedgerAbortRef.current = abortController;
    const isCurrent = () => mountedRef.current
      && globalLedgerSeqRef.current === requestSeq
      && !abortController.signal.aborted;

    const effectiveProductId = overrideProductId === undefined
      ? parsedLedgerProductId
      : (overrideProductId ?? undefined);

    setGlobalLedgerLoading(true);
    setGlobalLedgerError(null);
    try {
      const response = await adminApi.getInventoryLedger(
        {
          eventType: ledgerEventType && ledgerEventType !== 'ALL' ? ledgerEventType : undefined,
          productId: effectiveProductId,
          ...(ledgerStartAt ? { startAt: ledgerStartAt } : {}),
          ...(ledgerEndAt ? { endAt: ledgerEndAt } : {}),
          page: Math.max(0, targetPage - 1),
          size: GLOBAL_LEDGER_PAGE_SIZE,
        },
        { signal: abortController.signal },
      );
      if (!isCurrent()) return;
      setGlobalLedgerItems(Array.isArray(response.data?.items) ? response.data.items : []);
      setGlobalLedgerTotal(Number(response.data?.total || 0));
    } catch (error: unknown) {
      if (!isCurrent()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.inventoryAdmin.fetchFailed'), language);
      setGlobalLedgerError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrent();
      if (globalLedgerAbortRef.current === abortController) {
        globalLedgerAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setGlobalLedgerLoading(false);
      }
    }
  }, [globalLedgerPage, language, ledgerEndAt, ledgerEventType, ledgerStartAt, parsedLedgerProductId, t]);

  useEffect(() => {
    if (activeTab !== 'ledger') return;
    void fetchGlobalLedger(globalLedgerPage);
  }, [activeTab, fetchGlobalLedger, globalLedgerPage]);

  const fetchVelocityForecast = useCallback(async (targetPage = forecastPage) => {
    if (typeof adminApi.getInventoryVelocityForecast !== 'function') return;
    const requestSeq = forecastSeqRef.current + 1;
    forecastSeqRef.current = requestSeq;
    forecastAbortRef.current?.abort();
    const abortController = createApiAbortController();
    forecastAbortRef.current = abortController;
    const isCurrent = () => mountedRef.current
      && forecastSeqRef.current === requestSeq
      && !abortController.signal.aborted;

    setForecastLoading(true);
    setForecastError(null);
    try {
      const response = await adminApi.getInventoryVelocityForecast(
        {
          windowDays: forecastWindowDays,
          targetCoverDays: forecastCoverDays,
          riskTier: forecastRiskTier,
          page: Math.max(0, targetPage - 1),
          size: FORECAST_PAGE_SIZE,
        },
        { signal: abortController.signal },
      );
      if (!isCurrent()) return;
      const data = response.data;
      setForecastItems(Array.isArray(data?.content) ? data.content : []);
      setForecastSummary(data?.summary ? { ...EMPTY_FORECAST_SUMMARY, ...data.summary } : EMPTY_FORECAST_SUMMARY);
      setForecastTotal(Number(data?.totalElements || 0));
    } catch (error: unknown) {
      if (!isCurrent()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.inventoryAdmin.fetchFailed'), language);
      setForecastError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrent();
      if (forecastAbortRef.current === abortController) {
        forecastAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setForecastLoading(false);
      }
    }
  }, [forecastCoverDays, forecastPage, forecastRiskTier, forecastWindowDays, language, t]);

  useEffect(() => {
    if (activeTab !== 'forecast') return;
    void fetchVelocityForecast(forecastPage);
  }, [activeTab, fetchVelocityForecast, forecastPage]);

  const handleExportVelocityForecastCsv = async () => {
    if (!mountedRef.current || forecastExportLockRef.current) return;
    if (typeof adminApi.exportInventoryVelocityForecastCsv !== 'function') return;
    forecastExportLockRef.current = true;
    setExportingForecast(true);
    try {
      const result = await adminApi.exportInventoryVelocityForecastCsv({
        windowDays: forecastWindowDays,
        targetCoverDays: forecastCoverDays,
        riskTier: forecastRiskTier,
      });
      if (!mountedRef.current) return;
      const blob = result.blob instanceof Blob
        ? result.blob
        : result.data instanceof Blob
          ? result.data
          : new Blob([result.data ?? ''], { type: 'text/csv;charset=utf-8;' });
      downloadBlob(blob, result.filename || 'inventory-velocity-forecast.csv');
      const exportedCount = Number(result.returned ?? result.rowCount ?? forecastTotal ?? 0);
      if (result.truncated) {
        message.warning(t('pages.inventoryAdmin.forecastExportTruncated', { count: exportedCount }));
      } else {
        message.success(t('pages.inventoryAdmin.forecastExportSuccess', { count: exportedCount }));
      }
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.inventoryAdmin.exportFailed'), language));
    } finally {
      forecastExportLockRef.current = false;
      if (mountedRef.current) {
        setExportingForecast(false);
      }
    }
  };

  const handleForecastRestock = (item: InventoryVelocityForecastItem) => {
    const productProxy: Product = {
      id: item.productId,
      name: item.productName,
      description: '',
      price: Number(item.price || 0),
      stock: normalizeStockValue(item.stock),
      categoryId: item.categoryId ?? 0,
      categoryName: item.categoryName || undefined,
      imageUrl: '',
      status: item.status,
    };
    openAdjustModal(productProxy, {
      mode: 'increase',
      amount: normalizeStockValue(item.recommendedReorderQty),
    });
  };

  const handleViewProductInLedger = (product: Product) => {
    const nextInput = String(product.id);
    setLedgerProductIdInput(nextInput);
    setImmediateLedgerProductId(nextInput);
    setGlobalLedgerPage(1);
    setActiveTab('ledger');
  };

  const handleExportGlobalLedgerCsv = async () => {
    if (!mountedRef.current || globalLedgerExportLockRef.current) return;
    globalLedgerExportLockRef.current = true;
    setExportingGlobalLedger(true);
    try {
      const result = await adminApi.exportInventoryLedgerCsv({
        eventType: ledgerEventType && ledgerEventType !== 'ALL' ? ledgerEventType : undefined,
        productId: parsePositiveProductId(ledgerProductIdInput),
        ...(ledgerStartAt ? { startAt: ledgerStartAt } : {}),
        ...(ledgerEndAt ? { endAt: ledgerEndAt } : {}),
      });
      if (!mountedRef.current) return;
      const blob = result.blob instanceof Blob
        ? result.blob
        : result.data instanceof Blob
          ? result.data
          : new Blob([result.data ?? ''], { type: 'text/csv;charset=utf-8;' });
      downloadBlob(blob, result.filename || 'inventory-ledger-export.csv');
      const exportedCount = Number(result.rowCount || globalLedgerTotal || 0);
      if (result.truncated) {
        message.warning(t('pages.inventoryAdmin.ledgerExportTruncated', { count: exportedCount }));
      } else {
        message.success(t('pages.inventoryAdmin.ledgerExportSuccess', { count: exportedCount }));
      }
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.inventoryAdmin.ledgerExportFailed'), language));
    } finally {
      globalLedgerExportLockRef.current = false;
      if (mountedRef.current) {
        setExportingGlobalLedger(false);
      }
    }
  };

  const dateLocale = resolveDateLocale(language);

  const handleAdjust = async () => {
    if (!mountedRef.current || adjustRef.current || !adjustTarget) return;
    if (!canAdjustStock) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (actionsDisabled) {
      message.warning(actionUnavailableMessage);
      return;
    }
    adjustRef.current = true;
    setAdjustPending(true);
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      const nextAmount = normalizeStockValue(values.amount);
      const nextStock = resolveAdjustedStock(adjustTarget.stock, values.mode, nextAmount);
      setSaving(true);
      let resolvedStock = nextStock;
      if (typeof adminApi.adjustProductStock === 'function') {
        const res = await adminApi.adjustProductStock(adjustTarget.id, {
          mode: toBatchStockApiMode(values.mode),
          amount: nextAmount,
        });
        if (!mountedRef.current) return;
        const serverStock = Number(res?.data?.stock);
        if (Number.isFinite(serverStock)) {
          resolvedStock = serverStock;
        }
      } else {
        const res = await adminApi.batchAdjustStock({
          productIds: [adjustTarget.id],
          mode: toBatchStockApiMode(values.mode),
          amount: nextAmount,
        });
        if (!mountedRef.current) return;
        if (Number(res.data?.failed ?? 0) > 0 || Number(res.data?.success ?? 0) < 1) {
          message.error(t('pages.inventoryAdmin.adjustFailed'));
          return;
        }
      }
      message.success(t('pages.inventoryAdmin.adjusted', {
        name: productLabel(adjustTarget),
        stock: resolvedStock,
      }));
      setAdjustTarget(null);
      form.resetFields();
      if (mountedRef.current) await fetchInventory();
      if (mountedRef.current && activeTab === 'forecast') {
        void fetchVelocityForecast(forecastPage);
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.inventoryAdmin.adjustFailed'), language));
    } finally {
      adjustRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
        setAdjustPending(false);
      }
    }
  };

  const paginationItemRender = useMemo(
    () => buildPaginationItemRender(t('common.previousPage'), t('common.nextPage')),
    [t],
  );

  const rawSelectedCount = selectedRowKeys.length;
  const selectedProductIds = useMemo(
    () => normalizeBatchProductIds(selectedRowKeys as Array<number | string>, MAX_BATCH_STOCK_ITEMS),
    [selectedRowKeys],
  );

  const openBatchModal = () => {
    if (!canAdjustStock) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (batchActionsDisabled) {
      message.warning(actionUnavailableMessage);
      return;
    }
    if (rawSelectedCount === 0 || selectedProductIds.length === 0) {
      message.warning(t('pages.inventoryAdmin.batchEmptySelection'));
      return;
    }
    if (rawSelectedCount > MAX_BATCH_STOCK_ITEMS) {
      message.warning(t('pages.inventoryAdmin.batchMaxLimitExceeded', { max: MAX_BATCH_STOCK_ITEMS }));
      return;
    }
    batchForm.resetFields();
    batchForm.setFieldsValue({ mode: 'set', amount: 0 });
    setBatchModalOpen(true);
  };

  const closeBatchModal = () => {
    if (batchSaving || batchAdjustRef.current) return;
    setZeroStockConfirmOpen(false);
    setBatchModalOpen(false);
    batchForm.resetFields();
  };

  const executeBatchAdjust = async (mode: StockAdjustMode, numericAmount: number) => {
    if (!mountedRef.current || batchAdjustRef.current) return;
    batchAdjustRef.current = true;
    setBatchPending(true);
    try {
      setBatchSaving(true);
      const res = await adminApi.batchAdjustStock({
        productIds: selectedProductIds,
        mode: toBatchStockApiMode(mode),
        amount: numericAmount,
      });
      if (!mountedRef.current) return;
      const successCount = Number(res.data?.success ?? 0);
      const failedCount = Number(res.data?.failed ?? 0);
      const requestedCount = Number(res.data?.requested ?? selectedProductIds.length);
      if (failedCount > 0) {
        message.warning(t('pages.inventoryAdmin.batchPartialFailure', {
          success: successCount,
          failed: failedCount,
        }));
      } else {
        message.success(t('pages.inventoryAdmin.batchSuccess', {
          success: successCount,
          requested: requestedCount,
        }));
      }
      setZeroStockConfirmOpen(false);
      setBatchModalOpen(false);
      batchForm.resetFields();
      setSelectedRowKeys([]);
      if (mountedRef.current) await fetchInventory();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.inventoryAdmin.batchFailed'), language));
    } finally {
      batchAdjustRef.current = false;
      if (mountedRef.current) {
        setBatchSaving(false);
        setBatchPending(false);
      }
    }
  };

  const handleBatchAdjust = async () => {
    if (!mountedRef.current || batchAdjustRef.current || !batchModalOpen) return;
    if (!canAdjustStock) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (batchActionsDisabled) {
      message.warning(actionUnavailableMessage);
      return;
    }
    if (selectedProductIds.length === 0) {
      message.warning(t('pages.inventoryAdmin.batchEmptySelection'));
      return;
    }
    if (rawSelectedCount > MAX_BATCH_STOCK_ITEMS) {
      message.warning(t('pages.inventoryAdmin.batchMaxLimitExceeded', { max: MAX_BATCH_STOCK_ITEMS }));
      return;
    }
    try {
      const values = await batchForm.validateFields();
      if (!mountedRef.current) return;
      const numericAmount = Number(values.amount);
      if (!Number.isInteger(numericAmount) || numericAmount < 0 || numericAmount > MAX_BATCH_STOCK_AMOUNT) {
        message.error(t('pages.inventoryAdmin.batchAmountInvalid'));
        return;
      }
      if (values.mode === 'set' && numericAmount === 0) {
        setZeroStockConfirmOpen(true);
        return;
      }
      await executeBatchAdjust(values.mode, numericAmount);
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.inventoryAdmin.batchFailed'), language));
    }
  };

  const handleExportCsv = async () => {
    if (!mountedRef.current || exportRef.current) return;
    if (actionsDisabled) {
      message.warning(actionUnavailableMessage);
      return;
    }
    exportRef.current = true;
    setExporting(true);
    try {
      const res = await adminApi.exportInventory({
        keyword: debouncedKeyword || undefined,
        categoryId,
        level: levelFilter === 'all' ? undefined : levelFilter,
      });
      if (!mountedRef.current) return;
      const blob = res.data instanceof Blob
        ? res.data
        : new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      downloadBlob(blob, 'inventory-export.csv');
      message.success(t('pages.inventoryAdmin.exportSuccess'));
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.inventoryAdmin.exportFailed'), language));
    } finally {
      exportRef.current = false;
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  const effectiveBatchMode: StockAdjustMode = batchMode || 'set';
  const normalizedBatchAmount = normalizeStockValue(batchAmount);
  const batchPreviewText = effectiveBatchMode === 'increase'
    ? t('pages.inventoryAdmin.batchPreviewIncrease', { count: selectedProductIds.length, amount: normalizedBatchAmount })
    : effectiveBatchMode === 'decrease'
      ? t('pages.inventoryAdmin.batchPreviewDecrease', { count: selectedProductIds.length, amount: normalizedBatchAmount })
      : t('pages.inventoryAdmin.batchPreviewSet', { count: selectedProductIds.length, amount: normalizedBatchAmount });
  const batchTitle = t('pages.inventoryAdmin.batchAdjustTitle');
  const batchConfirmLabel = t('pages.inventoryAdmin.batchConfirm', { count: selectedProductIds.length });
  const batchCancelLabel = `${t('common.cancel')}: ${batchTitle}`;

  const previewStock = adjustTarget
    ? resolveAdjustedStock(adjustTarget.stock, adjustMode || 'set', adjustAmount)
    : 0;
  const adjustTargetName = productLabel(adjustTarget);
  const adjustTitle = `${t('pages.inventoryAdmin.adjustTitle')}: ${adjustTargetName}`;
  const saveAdjustLabel = `${t('common.save')}: ${adjustTitle}`;
  const cancelAdjustLabel = `${t('common.cancel')}: ${adjustTitle}`;

  const showInitialLoading = loading && !snapshotLoaded;
  const snapshotUnavailable = Boolean(loadError) && !snapshotLoaded;
  const canRenderSnapshot = !showInitialLoading && !snapshotUnavailable;

  const stockLevelsTabContent = (
    <>
      {loadError && snapshotLoaded ? (
        <ShopAlert
          className="inventory-page__alert"
          type="warning"
          showIcon
          message={loadError}
          description={t('pages.inventoryAdmin.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-inventory-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={() => { void fetchInventory(); }}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/products')}>{t('pages.adminDashboard.products')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {snapshotUnavailable ? (
        <div className="inventory-page__error" data-admin-inventory-load-recovery="true">
          <PageError
            title={t('pages.inventoryAdmin.fetchFailed')}
            description={loadError || undefined}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void fetchInventory(); }, type: 'primary' },
              { key: 'products', label: t('pages.adminDashboard.products'), onClick: () => navigate('/admin/products'), type: 'default' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {showInitialLoading ? (
        <ShopCard
          className="inventory-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderSnapshot ? (
        <>
          <ShopCard className="inventory-page__intro">
            <ShopSpace wrap className="inventory-page__filters">
              <ShopInput
                allowClear
                maxLength={120}
                prefix={<ShopIcon path={SI.search}  />}
                value={keyword}
                onChange={(event) => {
                  setKeyword(event.target.value);
                  setPage(1);
                }}
                onPressEnter={() => {
                  setPage(1);
                  void fetchInventory();
                }}
                disabled={actionsDisabled}
                placeholder={t('common.search')}
                className="inventory-page__keywordInput"
                aria-label={searchInputLabel}
                title={searchInputLabel}
              />
              <ShopSelect
                allowClear
                showSearch
                value={categoryId == null ? undefined : String(categoryId)}
                onChange={(value) => {
                  setCategoryId(value ? Number(value) : undefined);
                  setPage(1);
                }}
                disabled={actionsDisabled}
                placeholder={t('pages.inventoryAdmin.category')}
                className="inventory-page__categoryFilter"
                popupClassName="shop-mobile-popup-layer"
                ariaLabel={categoryFilterLabel}
                title={categoryFilterLabel}
                options={categories}
              />
              <ShopButton
                icon={<ShopIcon path={SI.reload}  />}
                loading={loading}
                onClick={() => { void fetchInventory(); }}
                aria-label={refreshActionLabel}
                title={refreshActionLabel}
              >
                {t('common.refresh')}
              </ShopButton>
            </ShopSpace>
          </ShopCard>

          <section className="inventory-page__health" aria-label={t('pages.inventoryAdmin.healthTitle')}>
            <div className="inventory-page__healthCopy">
              <Text className="inventory-page__eyebrow">{t('pages.inventoryAdmin.healthEyebrow')}</Text>
              <Title level={5}>{t('pages.inventoryAdmin.healthTitle')}</Title>
              <Text type="secondary">{t('pages.inventoryAdmin.healthSubtitle', { threshold: LOW_STOCK_THRESHOLD })}</Text>
              {levelFilter !== 'all' ? (
                <div>
                  <ShopButton
                    size="small"
                    onClick={() => {
                      setLevelFilter('all');
                      setPage(1);
                    }}
                  >
                    {t('pages.inventoryAdmin.healthFilterAll')}
                  </ShopButton>
                </div>
              ) : null}
            </div>
            <div className="inventory-page__score">
              <ShopProgress
                type="circle"
                percent={health.score}
                width={86}
                strokeColor={health.score >= 80 ? '#2f855a' : health.score >= 50 ? '#d97706' : '#c53030'}
                format={(value) => `${value || 0}`}
              />
              <Text type="secondary">{t('pages.inventoryAdmin.healthScore')}</Text>
            </div>
            <div className="inventory-page__healthGrid">
              {([
                {
                  level: 'out' as StockLevel,
                  count: health.outOfStock,
                  label: t('pages.inventoryAdmin.outOfStock'),
                  statusClass: health.outOfStock ? 'is-critical' : 'is-ok',
                  icon: <ShopIcon path={SI.stop}  />,
                },
                {
                  level: 'critical' as StockLevel,
                  count: health.critical,
                  label: t('pages.inventoryAdmin.critical'),
                  statusClass: health.critical ? 'is-critical' : 'is-ok',
                  icon: <ShopIcon path={SI.alert}  />,
                },
                {
                  level: 'low' as StockLevel,
                  count: health.low,
                  label: t('pages.inventoryAdmin.low'),
                  statusClass: health.low ? 'is-warn' : 'is-ok',
                  icon: <ShopIcon path={SI.apps}  />,
                },
                {
                  level: 'healthy' as StockLevel,
                  count: health.healthy,
                  label: t('pages.inventoryAdmin.healthy'),
                  statusClass: 'is-ok',
                  icon: <ShopIcon path={SI.checkCircle}  />,
                },
              ]).map((card) => {
                const isSelected = levelFilter === card.level;
                const toggleLabel = isSelected
                  ? `${card.label} (${card.count}) — ${t('pages.inventoryAdmin.healthFilterAll')}`
                  : `${card.label} (${card.count})`;
                return (
                  <button
                    key={card.level}
                    type="button"
                    className={`inventory-page__healthItem ${card.statusClass}${isSelected ? ' is-active' : ''}`}
                    aria-pressed={isSelected}
                    aria-label={toggleLabel}
                    title={toggleLabel}
                    style={{
                      cursor: 'pointer',
                      textAlign: 'left',
                      ...(isSelected ? { outline: '2px solid #124734', outlineOffset: 1 } : {}),
                    }}
                    onClick={() => {
                      setLevelFilter((prev) => (prev === card.level ? 'all' : card.level));
                      setPage(1);
                    }}
                  >
                    {card.icon}
                    <strong>{card.count}</strong>
                    <span>{card.label}</span>
                  </button>
                );
              })}
              <div className="inventory-page__healthItem is-ok">
                <DatabaseOutlined />
                <strong>{health.totalUnits}</strong>
                <span>{t('pages.inventoryAdmin.totalUnits')}</span>
              </div>
            </div>
          </section>

          <div className="inventory-page__toolbar">
            <ShopSegmented
              className="inventory-page__levelFilter"
              value={levelFilter}
              onChange={(value) => {
                setLevelFilter(value as StockLevel | 'all');
                setPage(1);
              }}
              ariaLabel={levelFilterLabel}
              title={levelFilterLabel}
              options={[
                { value: 'all', label: t('common.all') },
                { value: 'out', label: stockLevelLabels.out },
                { value: 'critical', label: stockLevelLabels.critical },
                { value: 'low', label: stockLevelLabels.low },
                { value: 'healthy', label: stockLevelLabels.healthy },
              ]}
            />
            <div className="inventory-page__toolbarActions">
              {canAdjustStock ? (
                <ShopButton
                  type="primary"
                  icon={<ShopIcon path={SI.settings} />}
                  disabled={batchActionsDisabled || rawSelectedCount === 0}
                  onClick={openBatchModal}
                  data-inventory-batch-trigger="true"
                >
                  {t('pages.inventoryAdmin.batchAdjust')}
                </ShopButton>
              ) : null}
              <ShopButton
                icon={<ShopIcon path={SI.download}  />}
                loading={exporting}
                disabled={actionsDisabled || exporting}
                onClick={() => { void handleExportCsv(); }}
                data-inventory-export-csv="true"
              >
                {exporting ? t('pages.inventoryAdmin.exportingCsv') : t('pages.inventoryAdmin.exportCsv')}
              </ShopButton>
            </div>
          </div>

          {rawSelectedCount > 0 ? (
            <div
              className="inventory-page__selectionBar"
              role="region"
              aria-live="polite"
              aria-label={t('pages.inventoryAdmin.selectedCount', { count: rawSelectedCount })}
              data-inventory-selection-bar="true"
            >
              <div className="inventory-page__selectionInfo">
                <span className="inventory-page__selectionCount">
                  {t('pages.inventoryAdmin.selectedCount', { count: rawSelectedCount })}
                </span>
              </div>
              <div className="inventory-page__selectionActions">
                {canAdjustStock ? (
                  <ShopButton
                    size="small"
                    type="primary"
                    icon={<ShopIcon path={SI.settings} />}
                    disabled={batchActionsDisabled}
                    onClick={openBatchModal}
                  >
                    {t('pages.inventoryAdmin.batchAdjust')}
                  </ShopButton>
                ) : null}
                <ShopButton
                  size="small"
                  disabled={batchSaving}
                  onClick={() => setSelectedRowKeys([])}
                >
                  {t('pages.inventoryAdmin.clearSelection')}
                </ShopButton>
              </div>
            </div>
          ) : null}

          <Table
            rowKey="id"
            loading={loading}
            dataSource={products}
            bordered
            scroll={{ x: 720 }}
            className="inventory-page__table shop-admin-selection-table admin-shared-card-table"
            rowSelection={{
              selectedRowKeys,
              onChange: (keys) => setSelectedRowKeys(keys),
              getCheckboxProps: (record) => ({
                disabled: batchActionsDisabled || !canAdjustStock,
                'aria-label': t('pages.inventoryAdmin.selectProductRow', { name: productLabel(record) }),
              }),
            }}
            columns={[
              {
                title: t('pages.inventoryAdmin.product'),
                dataIndex: 'name',
                key: 'name',
                onCell: () => inventoryTableCell(t('pages.inventoryAdmin.product')),
                render: (_: unknown, product: Product) => (
                  <div className="inventory-page__product">
                    <strong>{productLabel(product)}</strong>
                    <Text type="secondary">{product.categoryName || `#${product.categoryId}`}</Text>
                  </div>
                ),
              },
              {
                title: t('pages.inventoryAdmin.currentStock'),
                dataIndex: 'stock',
                key: 'stock',
                width: 130,
                align: 'right',
                onCell: () => inventoryTableCell(t('pages.inventoryAdmin.currentStock')),
                render: (stock: number) => <strong>{normalizeStockValue(stock)}</strong>,
              },
              {
                title: t('pages.inventoryAdmin.stockLevel'),
                key: 'level',
                width: 140,
                onCell: () => inventoryTableCell(t('pages.inventoryAdmin.stockLevel')),
                render: (_: unknown, product: Product) => {
                  const level = getStockLevel(product.stock);
                  return <ShopTag color={STOCK_LEVEL_COLORS[level]}>{stockLevelLabels[level]}</ShopTag>;
                },
              },
              {
                title: t('pages.inventoryAdmin.stockValue'),
                key: 'value',
                width: 150,
                align: 'right',
                onCell: () => inventoryTableCell(t('pages.inventoryAdmin.stockValue')),
                render: (_: unknown, product: Product) => formatMoney(
                  normalizeStockValue(product.stock) * Number(product.price || 0),
                ),
              },
              {
                title: t('common.actions'),
                key: 'actions',
                width: 230,
                onCell: () => inventoryTableCell(t('common.actions')),
                render: (_: unknown, product: Product) => {
                  const adjustLabel = `${t('pages.inventoryAdmin.adjust')}: ${productLabel(product)}`;
                  const ledgerLabel = `${t('pages.inventoryAdmin.stockLedgerButton')}: ${productLabel(product)}`;
                  const viewInLedgerLabel = `${t('pages.inventoryAdmin.viewInLedger')}: ${productLabel(product)}`;
                  return (
                    <ShopSpace size="small" wrap>
                      {canAdjustStock ? (
                        <ShopButton
                          size="small"
                          type="primary"
                          disabled={actionsDisabled}
                          aria-label={adjustLabel}
                          title={adjustLabel}
                          onClick={() => openAdjustModal(product)}
                        >
                          {t('pages.inventoryAdmin.adjust')}
                        </ShopButton>
                      ) : null}
                      <ShopButton
                        size="small"
                        icon={<ShopIcon path={SI.history} />}
                        aria-label={ledgerLabel}
                        title={ledgerLabel}
                        onClick={() => openLedgerModal(product)}
                      >
                        {t('pages.inventoryAdmin.stockLedgerButton')}
                      </ShopButton>
                      <ShopButton
                        size="small"
                        aria-label={viewInLedgerLabel}
                        title={viewInLedgerLabel}
                        onClick={() => handleViewProductInLedger(product)}
                      >
                        {t('pages.inventoryAdmin.viewInLedger')}
                      </ShopButton>
                    </ShopSpace>
                  );
                },
              },
            ]}
            pagination={{
              current: page,
              pageSize,
              total,
              showSizeChanger: true,
              pageSizeOptions: ['10', '20', '50', '100'],
              showTotal: (count) => t('pages.inventoryAdmin.tableTotal', { count }),
              itemRender: paginationItemRender,
            }}
            onChange={(pagination) => {
              if (actionsDisabled) return;
              const nextPage = Number(pagination.current || 1);
              const nextSize = Number(pagination.pageSize || pageSize);
              setPage(Number.isFinite(nextPage) && nextPage > 0 ? nextPage : 1);
              setPageSize(Number.isFinite(nextSize) && nextSize > 0 ? nextSize : INVENTORY_PAGE_SIZE);
            }}
          />
        </>
      ) : null}
    </>
  );

  const ledgerEventFilterOptions = useMemo(() => ([
    { value: 'ALL', label: t('pages.inventoryAdmin.ledgerEventTypeAll') },
    ...GLOBAL_LEDGER_EVENT_OPTIONS.map((eventKey) => ({
      value: eventKey,
      label: formatStockLedgerEventLabel(eventKey),
    })),
  ]), [formatStockLedgerEventLabel, t]);

  const stockLedgerTabContent = (
    <div className="admin-ops-panel" data-testid="inventory-global-ledger-panel">
      <div className="admin-ops-panel__header">
        <ShopSpace wrap className="inventory-page__filters">
          <ShopSelect
            value={ledgerEventType}
            onChange={(value) => {
              setLedgerEventType(value || 'ALL');
              setGlobalLedgerPage(1);
            }}
            ariaLabel={`${pageLabel}: ${t('pages.inventoryAdmin.ledgerColEvent')}`}
            title={`${pageLabel}: ${t('pages.inventoryAdmin.ledgerColEvent')}`}
            popupClassName="shop-mobile-popup-layer"
            options={ledgerEventFilterOptions}
          />
          <ShopInput
            allowClear
            maxLength={20}
            value={ledgerProductIdInput}
            onChange={(event) => {
              setLedgerProductIdInput(event.target.value);
              setImmediateLedgerProductId(null);
              setGlobalLedgerPage(1);
            }}
            onPressEnter={() => {
              const liveRaw = ledgerProductIdInput.trim();
              const liveProductId = parsePositiveProductId(liveRaw);
              setImmediateLedgerProductId(liveRaw);
              setGlobalLedgerPage(1);
              if (effectiveLedgerProductIdInput === liveRaw && globalLedgerPage === 1) {
                void fetchGlobalLedger(1, liveProductId ?? null);
              }
            }}
            placeholder={t('pages.inventoryAdmin.ledgerProductIdPlaceholder')}
            aria-label={`${pageLabel}: ${t('pages.inventoryAdmin.ledgerProductIdPlaceholder')}`}
            title={`${pageLabel}: ${t('pages.inventoryAdmin.ledgerProductIdPlaceholder')}`}
          />
          <ShopRangePicker
            value={ledgerDateRange}
            onChange={(range) => {
              setLedgerDateRange(range);
              setGlobalLedgerPage(1);
            }}
            placeholder={[
              t('pages.inventoryAdmin.ledgerDateRangeStart'),
              t('pages.inventoryAdmin.ledgerDateRangeEnd'),
            ]}
            startAriaLabel={t('pages.inventoryAdmin.ledgerDateRangeStart')}
            endAriaLabel={t('pages.inventoryAdmin.ledgerDateRangeEnd')}
            ariaLabel={`${pageLabel}: ${t('pages.inventoryAdmin.ledgerDateRangeStart')} - ${t('pages.inventoryAdmin.ledgerDateRangeEnd')}`}
          />
          <ShopButton
            icon={<ShopIcon path={SI.reload}  />}
            loading={globalLedgerLoading}
            onClick={() => { void fetchGlobalLedger(globalLedgerPage); }}
            aria-label={`${t('common.refresh')}: ${t('pages.inventoryAdmin.tabStockLedger')}`}
            title={`${t('common.refresh')}: ${t('pages.inventoryAdmin.tabStockLedger')}`}
          >
            {t('common.refresh')}
          </ShopButton>
        </ShopSpace>
        <ShopButton
          icon={<ShopIcon path={SI.download}  />}
          loading={exportingGlobalLedger}
          disabled={exportingGlobalLedger}
          onClick={() => { void handleExportGlobalLedgerCsv(); }}
          data-inventory-ledger-export-csv="true"
        >
          {t('pages.inventoryAdmin.ledgerExportCsv')}
        </ShopButton>
      </div>

      {globalLedgerError ? (
        <ShopAlert
          type="error"
          showIcon
          message={globalLedgerError}
          action={(
            <ShopButton
              size="small"
              icon={<ShopIcon path={SI.reload}  />}
              onClick={() => { void fetchGlobalLedger(globalLedgerPage); }}
            >
              {t('common.retry')}
            </ShopButton>
          )}
        />
      ) : null}

      <Table
        rowKey="id"
        size="middle"
        bordered
        loading={globalLedgerLoading}
        dataSource={globalLedgerItems}
        className="admin-shared-card-table"
        scroll={{ x: 860 }}
        locale={{ emptyText: t('pages.inventoryAdmin.ledgerEmpty') }}
        pagination={{
          current: globalLedgerPage,
          pageSize: GLOBAL_LEDGER_PAGE_SIZE,
          total: globalLedgerTotal,
          showTotal: (count) => t('pages.inventoryAdmin.tableTotal', { count }),
          itemRender: paginationItemRender,
          onChange: (nextPage) => {
            setGlobalLedgerPage(nextPage);
          },
        }}
        columns={[
          {
            title: t('pages.inventoryAdmin.ledgerColTime'),
            dataIndex: 'createdAt',
            key: 'createdAt',
            width: 160,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.ledgerColTime')),
            render: (value: string) => formatSafeDateTime(value, dateLocale, '-'),
          },
          {
            title: t('pages.inventoryAdmin.ledgerColProduct'),
            key: 'product',
            width: 210,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.ledgerColProduct')),
            render: (_: unknown, entry: AdminInventoryLedgerEntry) => (
              <div className="inventory-page__product">
                <strong>{entry.productName || `${t('pages.inventoryAdmin.product')} #${entry.productId}`}</strong>
                <Text type="secondary">{entry.sku || `SKU-${entry.productId}`}</Text>
              </div>
            ),
          },
          {
            title: t('pages.inventoryAdmin.ledgerColEvent'),
            dataIndex: 'eventType',
            key: 'eventType',
            width: 145,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.ledgerColEvent')),
            render: (value: string) => <ShopTag>{formatStockLedgerEventLabel(value)}</ShopTag>,
          },
          {
            title: t('pages.inventoryAdmin.ledgerColDelta'),
            dataIndex: 'delta',
            key: 'delta',
            width: 90,
            align: 'right' as const,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.ledgerColDelta')),
            render: (delta: number) => (
              <strong className={delta >= 0 ? 'admin-ops-delta--pos' : 'admin-ops-delta--neg'}>
                {delta > 0 ? `+${delta}` : delta}
              </strong>
            ),
          },
          {
            title: t('pages.inventoryAdmin.ledgerColAfter'),
            dataIndex: 'stockAfter',
            key: 'stockAfter',
            width: 110,
            align: 'right' as const,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.ledgerColAfter')),
            render: (stockAfter: number) => <strong>{stockAfter}</strong>,
          },
          {
            title: t('pages.inventoryAdmin.ledgerColReference'),
            key: 'reference',
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.ledgerColReference')),
            render: (_: unknown, entry: AdminInventoryLedgerEntry) => {
              const refText = entry.referenceType
                ? `${entry.referenceType}${entry.referenceId != null ? ` #${entry.referenceId}` : ''}`
                : '';
              if (entry.reason && refText) return `${entry.reason} (${refText})`;
              return entry.reason || refText || '-';
            },
          },
          {
            title: t('pages.inventoryAdmin.ledgerColActor'),
            dataIndex: 'actorName',
            key: 'actorName',
            width: 130,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.ledgerColActor')),
            render: (value?: string | null) => value || '-',
          },
        ]}
      />
    </div>
  );

  const forecastRiskLabels = useMemo<Record<string, string>>(() => ({
    OUT_OF_STOCK: t('pages.inventoryAdmin.forecastRiskOos'),
    CRITICAL: t('pages.inventoryAdmin.forecastRiskCritical'),
    LOW: t('pages.inventoryAdmin.forecastRiskLow'),
    HEALTHY: t('pages.inventoryAdmin.forecastRiskHealthy'),
    OVERSTOCK: t('pages.inventoryAdmin.forecastRiskOverstock'),
  }), [t]);

  const forecastRiskOptions = useMemo(() => ([
    { value: 'ALL', label: t('pages.inventoryAdmin.forecastRiskAll') },
    { value: 'OUT_OF_STOCK', label: forecastRiskLabels.OUT_OF_STOCK },
    { value: 'CRITICAL', label: forecastRiskLabels.CRITICAL },
    { value: 'LOW', label: forecastRiskLabels.LOW },
    { value: 'HEALTHY', label: forecastRiskLabels.HEALTHY },
    { value: 'OVERSTOCK', label: forecastRiskLabels.OVERSTOCK },
  ]), [forecastRiskLabels, t]);

  const forecastWindowOptions = useMemo(
    () => FORECAST_WINDOW_OPTIONS.map((days) => ({ value: String(days), label: `${days}d` })),
    [],
  );

  const forecastCoverOptions = useMemo(
    () => FORECAST_COVER_OPTIONS.map((days) => ({ value: String(days), label: `${days}d` })),
    [],
  );

  const velocityForecastTabContent = (
    <div className="admin-ops-panel" data-testid="inventory-velocity-forecast-panel">
      <div className="admin-ops-panel__header">
        <ShopSpace wrap className="inventory-page__filters">
          <ShopSelect
            value={String(forecastWindowDays)}
            onChange={(value) => {
              const parsed = Number(value);
              setForecastWindowDays(Number.isFinite(parsed) && parsed > 0 ? parsed : 30);
              setForecastPage(1);
            }}
            ariaLabel={t('pages.inventoryAdmin.forecastWindowLabel')}
            title={t('pages.inventoryAdmin.forecastWindowLabel')}
            popupClassName="shop-mobile-popup-layer"
            options={forecastWindowOptions}
          />
          <ShopSelect
            value={String(forecastCoverDays)}
            onChange={(value) => {
              const parsed = Number(value);
              setForecastCoverDays(Number.isFinite(parsed) && parsed > 0 ? parsed : 30);
              setForecastPage(1);
            }}
            ariaLabel={t('pages.inventoryAdmin.forecastCoverLabel')}
            title={t('pages.inventoryAdmin.forecastCoverLabel')}
            popupClassName="shop-mobile-popup-layer"
            options={forecastCoverOptions}
          />
          <ShopSelect
            value={forecastRiskTier}
            onChange={(value) => {
              setForecastRiskTier((value as InventoryVelocityRiskTier | 'ALL') || 'ALL');
              setForecastPage(1);
            }}
            ariaLabel={t('pages.inventoryAdmin.forecastColRisk')}
            title={t('pages.inventoryAdmin.forecastColRisk')}
            popupClassName="shop-mobile-popup-layer"
            options={forecastRiskOptions}
          />
          <ShopButton
            icon={<ShopIcon path={SI.reload}  />}
            loading={forecastLoading}
            onClick={() => { void fetchVelocityForecast(forecastPage); }}
            aria-label={`${t('common.refresh')}: ${t('pages.inventoryAdmin.tabVelocityForecast')}`}
            title={`${t('common.refresh')}: ${t('pages.inventoryAdmin.tabVelocityForecast')}`}
          >
            {t('common.refresh')}
          </ShopButton>
        </ShopSpace>
        <ShopButton
          icon={<ShopIcon path={SI.download}  />}
          loading={exportingForecast}
          disabled={exportingForecast}
          onClick={() => { void handleExportVelocityForecastCsv(); }}
          data-inventory-forecast-export-csv="true"
        >
          {t('pages.inventoryAdmin.forecastExportCsv')}
        </ShopButton>
      </div>

      <div className="admin-ops-stats" data-testid="inventory-forecast-summary">
        <div className="admin-ops-stats__card">
          <span>{forecastRiskLabels.OUT_OF_STOCK}</span>
          <strong>{forecastSummary.outOfStockCount}</strong>
        </div>
        <div className="admin-ops-stats__card">
          <span>{forecastRiskLabels.CRITICAL}</span>
          <strong>{forecastSummary.criticalCount}</strong>
        </div>
        <div className="admin-ops-stats__card">
          <span>{forecastRiskLabels.LOW}</span>
          <strong>{forecastSummary.lowCount}</strong>
        </div>
        <div className="admin-ops-stats__card">
          <span>{forecastRiskLabels.OVERSTOCK}</span>
          <strong>{forecastSummary.overstockCount}</strong>
        </div>
        <div className="admin-ops-stats__card">
          <span>{t('pages.inventoryAdmin.forecastRecommendedUnits')}</span>
          <strong>{forecastSummary.totalRecommendedUnits}</strong>
        </div>
        <div className="admin-ops-stats__card">
          <span>{t('pages.inventoryAdmin.forecastRecommendedValue')}</span>
          <strong>{formatMoney(forecastSummary.totalRecommendedCostEstimate)}</strong>
        </div>
      </div>

      {forecastError ? (
        <ShopAlert
          type="error"
          showIcon
          message={forecastError}
          action={(
            <ShopButton
              size="small"
              icon={<ShopIcon path={SI.reload}  />}
              onClick={() => { void fetchVelocityForecast(forecastPage); }}
            >
              {t('common.retry')}
            </ShopButton>
          )}
        />
      ) : null}

      <Table
        rowKey="productId"
        size="middle"
        bordered
        loading={forecastLoading}
        dataSource={forecastItems}
        className="admin-shared-card-table"
        scroll={{ x: 960 }}
        locale={{ emptyText: t('pages.inventoryAdmin.forecastEmpty') }}
        pagination={{
          current: forecastPage,
          pageSize: FORECAST_PAGE_SIZE,
          total: forecastTotal,
          showTotal: (count) => t('pages.inventoryAdmin.tableTotal', { count }),
          itemRender: paginationItemRender,
          onChange: (nextPage) => {
            setForecastPage(nextPage);
          },
        }}
        columns={[
          {
            title: t('pages.inventoryAdmin.product'),
            key: 'product',
            width: 220,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.product')),
            render: (_: unknown, item: InventoryVelocityForecastItem) => (
              <div className="inventory-page__product">
                <strong>{item.productName || `${t('pages.inventoryAdmin.product')} #${item.productId}`}</strong>
                <Text type="secondary">
                  {[item.categoryName, item.brand].filter(Boolean).join(' · ') || `#${item.productId}`}
                </Text>
              </div>
            ),
          },
          {
            title: t('pages.inventoryAdmin.currentStock'),
            dataIndex: 'stock',
            key: 'stock',
            width: 100,
            align: 'right' as const,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.currentStock')),
            render: (stock: number) => <strong>{normalizeStockValue(stock)}</strong>,
          },
          {
            title: t('pages.inventoryAdmin.forecastColDailyVelocity'),
            dataIndex: 'dailyVelocity',
            key: 'dailyVelocity',
            width: 120,
            align: 'right' as const,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.forecastColDailyVelocity')),
            render: (value: number) => <strong>{`${Number(value || 0).toFixed(2)}/d`}</strong>,
          },
          {
            title: t('pages.inventoryAdmin.forecastColDaysOfSupply'),
            dataIndex: 'daysOfSupply',
            key: 'daysOfSupply',
            width: 130,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.forecastColDaysOfSupply')),
            render: (dos: number | null, item: InventoryVelocityForecastItem) => (
              <ShopTag color={FORECAST_RISK_COLORS[item.riskTier] || 'default'}>
                {dos === null || dos === undefined ? '∞' : `${Number(dos).toFixed(1)}d`}
              </ShopTag>
            ),
          },
          {
            title: t('pages.inventoryAdmin.forecastColAlerts'),
            dataIndex: 'activeStockAlerts',
            key: 'activeStockAlerts',
            width: 100,
            align: 'right' as const,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.forecastColAlerts')),
            render: (alerts: number) => <strong>{Number(alerts || 0)}</strong>,
          },
          {
            title: t('pages.inventoryAdmin.forecastColRisk'),
            dataIndex: 'riskTier',
            key: 'riskTier',
            width: 140,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.forecastColRisk')),
            render: (tier: InventoryVelocityRiskTier) => (
              <ShopTag color={FORECAST_RISK_COLORS[tier] || 'default'}>
                {forecastRiskLabels[tier] || tier}
              </ShopTag>
            ),
          },
          {
            title: t('pages.inventoryAdmin.forecastColReorderQty'),
            dataIndex: 'recommendedReorderQty',
            key: 'recommendedReorderQty',
            width: 150,
            align: 'right' as const,
            onCell: () => inventoryTableCell(t('pages.inventoryAdmin.forecastColReorderQty')),
            render: (qty: number, item: InventoryVelocityForecastItem) => (
              <div className="inventory-page__product">
                <strong>{normalizeStockValue(qty)}</strong>
                {Number(item.estimatedRestockValue || 0) > 0 ? (
                  <Text type="secondary">{formatMoney(item.estimatedRestockValue)}</Text>
                ) : null}
              </div>
            ),
          },
          {
            title: t('common.actions'),
            key: 'actions',
            width: 130,
            onCell: () => inventoryTableCell(t('common.actions')),
            render: (_: unknown, item: InventoryVelocityForecastItem) => {
              const restockLabel = `${t('pages.inventoryAdmin.forecastRestockAction')}: ${item.productName || `#${item.productId}`}`;
              return canAdjustStock ? (
                <ShopButton
                  size="small"
                  type="primary"
                  disabled={actionsDisabled}
                  aria-label={restockLabel}
                  title={restockLabel}
                  onClick={() => handleForecastRestock(item)}
                >
                  {t('pages.inventoryAdmin.forecastRestockAction')}
                </ShopButton>
              ) : null;
            },
          },
        ]}
      />
    </div>
  );

  return (
    <div className="inventory-page">
      <div className="inventory-page__header">
        <Title level={4}>{pageLabel}</Title>
        <Text type="secondary">{t('pages.inventoryAdmin.description')}</Text>
      </div>

      {permissionsError ? (
        <ShopAlert
          className="inventory-page__alert"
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

      <ShopTabs
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key === 'ledger' ? 'ledger' : key === 'forecast' ? 'forecast' : 'levels')}
        items={[
          {
            key: 'levels',
            label: t('pages.inventoryAdmin.tabStockLevels'),
            children: stockLevelsTabContent,
          },
          {
            key: 'ledger',
            label: t('pages.inventoryAdmin.tabStockLedger'),
            children: stockLedgerTabContent,
          },
          {
            key: 'forecast',
            label: t('pages.inventoryAdmin.tabVelocityForecast'),
            children: velocityForecastTabContent,
          },
        ]}
      />

      <ShopModal
        className="profile-mobile-safe-modal inventory-page__adjustModal"
        title={adjustTitle}
        open={Boolean(adjustTarget)}
        onOk={handleAdjust}
        confirmLoading={saving}
        onClose={closeAdjustModal}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: actionsDisabled, 'aria-label': saveAdjustLabel, title: saveAdjustLabel }}
        cancelButtonProps={{ 'aria-label': cancelAdjustLabel, title: cancelAdjustLabel }}
      >
        <Form form={form} layout="vertical" requiredMark validateTrigger={['onChange', 'onBlur']}>
          <Form.Item
            name="mode"
            label={t('pages.inventoryAdmin.mode')}
            rules={[{ required: true }]}
          >
            <ShopSegmented
              block
              ariaLabel={`${adjustTitle} - ${t('pages.inventoryAdmin.mode')}`}
              title={`${adjustTitle} - ${t('pages.inventoryAdmin.mode')}`}
              options={[
                { value: 'set', label: t('pages.inventoryAdmin.modeSet') },
                { value: 'increase', label: t('pages.inventoryAdmin.modeIncrease') },
                { value: 'decrease', label: t('pages.inventoryAdmin.modeDecrease') },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="amount"
            label={t('pages.inventoryAdmin.amount')}
            rules={[{ required: true, message: t('pages.inventoryAdmin.amountRequired') }]}
          >
            <ShopInputNumber
              min={0}
              precision={0}
              className="inventory-page__amountInput"
              aria-label={`${adjustTitle} - ${t('pages.inventoryAdmin.amount')}`}
              title={`${adjustTitle} - ${t('pages.inventoryAdmin.amount')}`}
            />
          </Form.Item>
          <div className="inventory-page__preview" role="status" aria-live="polite">
            <Text type="secondary">{t('pages.inventoryAdmin.currentStock')}</Text>
            <strong>{normalizeStockValue(adjustTarget?.stock)}</strong>
            <Text type="secondary">{t('pages.inventoryAdmin.resultingStock')}</Text>
            <strong className="inventory-page__previewResult">{previewStock}</strong>
          </div>
          <Text type="secondary" className="inventory-page__auditHint">
            {t('pages.inventoryAdmin.auditHint')}
          </Text>
        </Form>
      </ShopModal>

      <ShopModal
        className="profile-mobile-safe-modal inventory-page__batchModal"
        title={batchTitle}
        open={batchModalOpen}
        onOk={handleBatchAdjust}
        confirmLoading={batchSaving}
        onClose={closeBatchModal}
        okText={batchConfirmLabel}
        cancelText={t('common.cancel')}
        okButtonProps={{
          disabled: batchActionsDisabled || selectedProductIds.length === 0,
          'aria-label': batchConfirmLabel,
          title: batchConfirmLabel,
        }}
        cancelButtonProps={{ 'aria-label': batchCancelLabel, title: batchCancelLabel }}
      >
        <Text type="secondary" className="inventory-page__batchSubtitle">
          {t('pages.inventoryAdmin.batchAdjustSubtitle', { count: selectedProductIds.length })}
        </Text>
        <Form form={batchForm} initialValues={{ mode: 'set', amount: 0 }} layout="vertical" requiredMark validateTrigger={['onChange', 'onBlur']}>
          <Form.Item
            name="mode"
            label={t('pages.inventoryAdmin.mode')}
            rules={[{ required: true }]}
          >
            <ShopSegmented
              block
              ariaLabel={`${batchTitle} - ${t('pages.inventoryAdmin.mode')}`}
              title={`${batchTitle} - ${t('pages.inventoryAdmin.mode')}`}
              options={[
                { value: 'set', label: t('pages.inventoryAdmin.batchModeSetLabel') },
                { value: 'increase', label: t('pages.inventoryAdmin.batchModeIncreaseLabel') },
                { value: 'decrease', label: t('pages.inventoryAdmin.batchModeDecreaseLabel') },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="amount"
            label={t('pages.inventoryAdmin.batchAmountLabel')}
            rules={[
              {
                validator: (_, value) => {
                  if (value === null || value === undefined || value === '') {
                    return Promise.reject(new Error(t('pages.inventoryAdmin.batchAmountInvalid')));
                  }
                  const numeric = Number(value);
                  if (!Number.isInteger(numeric) || numeric < 0 || numeric > MAX_BATCH_STOCK_AMOUNT) {
                    return Promise.reject(new Error(t('pages.inventoryAdmin.batchAmountInvalid')));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <ShopInputNumber
              min={0}
              max={MAX_BATCH_STOCK_AMOUNT}
              precision={0}
              placeholder={t('pages.inventoryAdmin.batchAmountPlaceholder')}
              className="inventory-page__amountInput"
              aria-label={`${batchTitle} - ${t('pages.inventoryAdmin.batchAmountLabel')}`}
              title={`${batchTitle} - ${t('pages.inventoryAdmin.batchAmountLabel')}`}
            />
          </Form.Item>
          <div className="inventory-page__batchSummary" role="status" aria-live="polite">
            <Text strong>{batchPreviewText}</Text>
          </div>
          <Text type="secondary" className="inventory-page__auditHint">
            {t('pages.inventoryAdmin.auditHint')}
          </Text>
        </Form>
      </ShopModal>

      <ShopConfirm
        open={zeroStockConfirmOpen}
        title={t('pages.inventoryAdmin.zeroStockConfirmTitle')}
        description={t('pages.inventoryAdmin.zeroStockConfirmDescription', { count: selectedProductIds.length })}
        okText={t('pages.inventoryAdmin.zeroStockConfirmOk')}
        cancelText={t('common.cancel')}
        confirmLoading={batchSaving}
        okButtonProps={{ danger: true }}
        className="profile-mobile-safe-modal inventory-page__zeroStockConfirmModal"
        closeLabel={t('common.close')}
        onOk={() => { void executeBatchAdjust('set', 0); }}
        onCancel={() => {
          if (!batchSaving) {
            setZeroStockConfirmOpen(false);
          }
        }}
      />

      <ShopModal
        className="profile-mobile-safe-modal inventory-page__ledgerModal"
        title={t('pages.inventoryAdmin.stockLedgerTitle', { product: productLabel(ledgerTarget) })}
        open={Boolean(ledgerTarget)}
        onClose={closeLedgerModal}
        footer={null}
        width={820}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="admin-ops-panel" data-testid="inventory-stock-ledger-modal">
          <div className="admin-ops-panel__header">
            <span className="admin-ops-panel__title">{productLabel(ledgerTarget)}</span>
            {ledgerTarget ? (
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.reload}  />}
                loading={ledgerLoading}
                onClick={() => { void loadStockLedger(ledgerTarget.id, ledgerPage); }}
              >
                {t('common.refresh')}
              </ShopButton>
            ) : null}
          </div>
          {ledgerError ? (
            <ShopAlert
              type="error"
              showIcon
              message={ledgerError}
              action={ledgerTarget ? (
                <ShopButton
                  size="small"
                  icon={<ShopIcon path={SI.reload}  />}
                  onClick={() => { void loadStockLedger(ledgerTarget.id, ledgerPage); }}
                >
                  {t('common.retry')}
                </ShopButton>
              ) : undefined}
            />
          ) : null}
          <Table
            rowKey="id"
            size="small"
            bordered
            loading={ledgerLoading}
            dataSource={ledgerItems}
            locale={{ emptyText: t('pages.inventoryAdmin.stockLedgerEmpty') }}
            scroll={{ x: 660 }}
            pagination={{
              current: ledgerPage,
              pageSize: STOCK_LEDGER_PAGE_SIZE,
              total: ledgerTotal,
              hideOnSinglePage: true,
              onChange: (nextPage) => {
                if (ledgerTarget) {
                  void loadStockLedger(ledgerTarget.id, nextPage);
                }
              },
            }}
            columns={[
              {
                title: t('pages.inventoryAdmin.stockLedgerEvent'),
                dataIndex: 'eventType',
                key: 'eventType',
                width: 140,
                render: (value: string) => <ShopTag>{formatStockLedgerEventLabel(value)}</ShopTag>,
              },
              {
                title: t('pages.inventoryAdmin.stockLedgerDelta'),
                dataIndex: 'delta',
                key: 'delta',
                width: 84,
                align: 'right' as const,
                render: (delta: number) => (
                  <strong className={delta >= 0 ? 'admin-ops-delta--pos' : 'admin-ops-delta--neg'}>
                    {delta > 0 ? `+${delta}` : delta}
                  </strong>
                ),
              },
              {
                title: t('pages.inventoryAdmin.stockLedgerBeforeAfter'),
                key: 'beforeAfter',
                width: 120,
                render: (_: unknown, entry: InventoryStockLedgerEntry) => `${entry.stockBefore} → ${entry.stockAfter}`,
              },
              {
                title: t('pages.inventoryAdmin.stockLedgerActor'),
                dataIndex: 'actorName',
                key: 'actorName',
                width: 120,
                render: (value?: string | null) => value || '-',
              },
              {
                title: t('pages.inventoryAdmin.stockLedgerReason'),
                dataIndex: 'reason',
                key: 'reason',
                render: (value: string | null | undefined, entry: InventoryStockLedgerEntry) => {
                  const refText = entry.referenceType
                    ? `${entry.referenceType}${entry.referenceId != null ? ` #${entry.referenceId}` : ''}`
                    : '';
                  if (value && refText) return `${value} (${refText})`;
                  return value || refText || '-';
                },
              },
              {
                title: t('pages.inventoryAdmin.stockLedgerTime'),
                dataIndex: 'createdAt',
                key: 'createdAt',
                width: 150,
                render: (value: string) => formatSafeDateTime(value, dateLocale, '-'),
              },
            ]}
          />
        </div>
      </ShopModal>
    </div>
  );
};

export default InventoryManagement;
