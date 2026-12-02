import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Form, Table } from 'antd';
import {
  AppstoreOutlined,
  CheckCircleOutlined,
  DatabaseOutlined,
  DownloadOutlined,
  HistoryOutlined,
  ReloadOutlined,
  SearchOutlined,
  SlidersOutlined,
  StopOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { adminApi } from '../api/admin';
import { createApiAbortController } from '../api';
import type { InventoryStockLedgerEntry, Product } from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { useDebounce } from '../hooks/useDebounce';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import { getEffectiveRole, hasAdminPermission, PRODUCTS_WRITE_PERMISSION } from '../utils/roles';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopCard from '../components/ShopCard';
import ShopConfirm from '../components/ShopConfirm';
import ShopInput from '../components/ShopInput';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopProgress from '../components/ShopProgress';
import ShopSegmented from '../components/ShopSegmented';
import ShopSelect from '../components/ShopSelect';
import ShopSpace from '../components/ShopSpace';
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

const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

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
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [zeroStockConfirmOpen, setZeroStockConfirmOpen] = useState(false);
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchPending, setBatchPending] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [currentRole, setCurrentRole] = useState('');
  const [adminPermissions, setAdminPermissions] = useState<string[]>([]);
  const [form] = Form.useForm<StockAdjustFormValues>();
  const [batchForm] = Form.useForm<StockAdjustFormValues>();
  const inventoryRequestSeqRef = useRef(0);
  const inventoryAbortRef = useRef<AbortController | null>(null);
  const ledgerFetchSeqRef = useRef(0);
  const ledgerAbortRef = useRef<AbortController | null>(null);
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

  const canAdjustStock = hasAdminPermission(adminPermissions, currentRole, PRODUCTS_WRITE_PERMISSION);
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
    adminApi.getMyPermissions({ signal: abortController.signal })
      .then((response) => {
        if (disposed || abortController.signal.aborted) return;
        setCurrentRole(getEffectiveRole(response.data.role, response.data.roleCode));
        setAdminPermissions(response.data.permissions || []);
      })
      .catch(() => {
        if (disposed || abortController.signal.aborted) return;
        setCurrentRole('');
        setAdminPermissions([]);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, []);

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

  const openAdjustModal = (product: Product) => {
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
    form.setFieldsValue({ mode: 'set', amount: normalizeStockValue(product.stock) });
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
    return normalized || '-';
  }, [t]);

  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';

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
      message.success(t('pages.inventoryAdmin.adjusted', {
        name: productLabel(adjustTarget),
        stock: nextStock,
      }));
      setAdjustTarget(null);
      form.resetFields();
      if (mountedRef.current) await fetchInventory();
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
      const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(blob)
        : '';
      if (url) {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'inventory-export.csv';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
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

  return (
    <div className="inventory-page">
      <div className="inventory-page__header">
        <Title level={4}>{pageLabel}</Title>
        <Text type="secondary">{t('pages.inventoryAdmin.description')}</Text>
      </div>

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
                prefix={<SearchOutlined />}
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
                icon={<ReloadOutlined />}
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
              <div className={`inventory-page__healthItem ${health.outOfStock ? 'is-critical' : 'is-ok'}`}>
                <StopOutlined />
                <strong>{health.outOfStock}</strong>
                <span>{t('pages.inventoryAdmin.outOfStock')}</span>
              </div>
              <div className={`inventory-page__healthItem ${health.critical ? 'is-critical' : 'is-ok'}`}>
                <WarningOutlined />
                <strong>{health.critical}</strong>
                <span>{t('pages.inventoryAdmin.critical')}</span>
              </div>
              <div className={`inventory-page__healthItem ${health.low ? 'is-warn' : 'is-ok'}`}>
                <AppstoreOutlined />
                <strong>{health.low}</strong>
                <span>{t('pages.inventoryAdmin.low')}</span>
              </div>
              <div className="inventory-page__healthItem is-ok">
                <CheckCircleOutlined />
                <strong>{health.healthy}</strong>
                <span>{t('pages.inventoryAdmin.healthy')}</span>
              </div>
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
                  icon={<SlidersOutlined />}
                  disabled={batchActionsDisabled || rawSelectedCount === 0}
                  onClick={openBatchModal}
                  data-inventory-batch-trigger="true"
                >
                  {t('pages.inventoryAdmin.batchAdjust')}
                </ShopButton>
              ) : null}
              <ShopButton
                icon={<DownloadOutlined />}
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
                    icon={<SlidersOutlined />}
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
            className="inventory-page__table shop-admin-selection-table"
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
                        icon={<HistoryOutlined />}
                        aria-label={ledgerLabel}
                        title={ledgerLabel}
                        onClick={() => openLedgerModal(product)}
                      >
                        {t('pages.inventoryAdmin.stockLedgerButton')}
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
                icon={<ReloadOutlined />}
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
                  icon={<ReloadOutlined />}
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
